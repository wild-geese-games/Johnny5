import { BrowserWindow, dialog, ipcMain, session, shell, type WebContents } from 'electron';
import { join } from 'node:path';
import { companionPopupMayNavigate, popupAction, STUDIO_ORIGIN } from './studioUrls';
import { STUDIO_NAME, studioTitle } from './studioTheme';

const PARTITION = 'persist:studio';

/** Permissions the editor may use. Everything else is refused. */
const ALLOWED_PERMISSIONS = new Set(['clipboard-sanitized-write', 'clipboard-read', 'fullscreen', 'media', 'fileSystem', 'pointerLock']);

export class Studio {
  private win: BrowserWindow | null = null;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  private bridgeReady = false;

  constructor(
    private readonly distDir: string,
    private readonly saveCharacter: (bytes: Uint8Array, name: string) => Promise<unknown>,
  ) {
    ipcMain.on('j5s:ready', (e) => {
      if (this.isStudio(e.sender)) this.bridgeReady = true;
    });
    ipcMain.on('j5s:reply', (e, id: number, res: { result?: unknown; error?: string }) => {
      if (!this.isStudio(e.sender)) return;
      const p = this.pending.get(id);
      if (!p) return;
      this.pending.delete(id);
      clearTimeout(p.timer);
      if (res?.error) p.reject(new Error(String(res.error)));
      else p.resolve(res?.result);
    });
    ipcMain.handle('j5s:save-character', (e, bytes: Uint8Array, name: string) => {
      if (!this.isStudio(e.sender)) throw new Error('Not allowed');
      if (!(bytes instanceof Uint8Array)) throw new Error('Expected GLB bytes');
      return this.saveCharacter(bytes, name);
    });
  }

  get window() {
    return this.win;
  }

  get ready() {
    return !!this.win && this.bridgeReady;
  }

  private isStudio(wc: WebContents) {
    return !!this.win && wc === this.win.webContents && wc.getURL().startsWith(STUDIO_ORIGIN + '/');
  }

  open(): BrowserWindow {
    if (this.win) {
      if (this.win.isMinimized()) this.win.restore();
      this.win.show();
      this.win.focus();
      return this.win;
    }
    const ses = session.fromPartition(PARTITION);
    ses.setPermissionRequestHandler((wc, permission, cb) => {
      cb(wc.getURL().startsWith(STUDIO_ORIGIN + '/') && ALLOWED_PERMISSIONS.has(permission));
    });
    ses.setPermissionCheckHandler((_wc, permission, origin) => origin === STUDIO_ORIGIN && ALLOWED_PERMISSIONS.has(permission));

    const win = new BrowserWindow({
      width: 1440,
      height: 900,
      minWidth: 960,
      minHeight: 600,
      show: false,
      title: STUDIO_NAME,
      icon: join(this.distDir, '..', 'assets', 'icon.png'),
      backgroundColor: '#111318',
      autoHideMenuBar: true,
      webPreferences: {
        partition: PARTITION,
        preload: join(this.distDir, 'studioPreload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    this.win = win;
    this.bridgeReady = false;

    // The editor asks its helper for permission in a small pop-up. Keep it
    // inside the app as a child window instead of a blocked browser pop-up.
    win.webContents.setWindowOpenHandler(({ url }) => {
      const action = popupAction(url);
      if (action === 'companion') {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            parent: win,
            modal: true,
            width: 520,
            height: 640,
            autoHideMenuBar: true,
            title: 'Connect the Studio helper',
            webPreferences: { partition: PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true },
          },
        };
      }
      if (action === 'external') void shell.openExternal(url);
      return { action: 'deny' };
    });
    win.webContents.on('did-create-window', (child) => {
      const guard = (e: Electron.Event, url: string) => {
        if (!companionPopupMayNavigate(url)) e.preventDefault();
      };
      child.webContents.on('will-navigate', guard);
      child.webContents.on('will-redirect', guard);
      child.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    });
    win.webContents.on('will-navigate', (e, url) => {
      if (url.startsWith(STUDIO_ORIGIN + '/')) return;
      e.preventDefault();
      if (popupAction(url) === 'external') void shell.openExternal(url);
    });
    win.webContents.on('did-start-navigation', (d) => {
      if (d.isMainFrame && !d.isSameDocument) this.bridgeReady = false;
    });
    // The editor guards unsaved work with beforeunload. Electron would
    // silently refuse to close; ask the user like a browser does instead.
    win.webContents.on('will-prevent-unload', (e) => {
      const choice = dialog.showMessageBoxSync(win, {
        type: 'question',
        buttons: ['Keep editing', 'Close the Studio'],
        defaultId: 0,
        cancelId: 0,
        title: 'Close the Studio?',
        message: 'This character has changes that are not saved in the Studio.',
        detail: 'Johnny 5 keeps the character you already chose. Unsaved edits in the Studio will be lost.',
      });
      if (choice === 1) e.preventDefault();
    });
    win.on('page-title-updated', (e, title) => {
      e.preventDefault();
      win.setTitle(studioTitle(title));
    });
    win.once('ready-to-show', () => win.show());
    win.on('closed', () => {
      this.win = null;
      this.bridgeReady = false;
      for (const [id, p] of this.pending) {
        clearTimeout(p.timer);
        p.reject(new Error('The Studio was closed.'));
        this.pending.delete(id);
      }
    });
    // The editor's files are local; always load the current build, never a cached older one.
    void ses.clearCache().finally(() => win.loadURL(`${STUDIO_ORIGIN}/editor`));
    return win;
  }

  /** Shows a local page in place of the editor, e.g. while it is still being installed. */
  openNotice(file: string) {
    const win = this.open();
    void win.loadFile(file);
  }

  /** Asks the editor to do something through its own automation API. */
  request(op: 'use-character' | 'command' | 'state', args?: unknown, timeoutMs = 10 * 60_000): Promise<unknown> {
    if (!this.win || !this.bridgeReady) return Promise.reject(new Error('Open the Studio first.'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('The Studio did not answer in time.'));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.win!.webContents.send('j5s:request', { id, op, args });
    });
  }

  close() {
    this.win?.close();
  }
}
