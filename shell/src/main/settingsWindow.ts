import { BrowserWindow, ipcMain, type WebContents } from 'electron';
import { join } from 'node:path';
import type { SavedAnimation } from './animations';
import type { SavedCharacter } from './characters';
import type { UserSettings } from './settings';
import type { ServiceStatus } from './supervisor';

export type SettingsPage = 'setup' | 'character' | 'look' | 'voice' | 'claude';

export interface SettingsBackend {
  getSettings: () => UserSettings;
  updateSettings: (patch: Partial<UserSettings>) => UserSettings;
  statuses: () => ServiceStatus[];
  characters: () => (SavedCharacter & { active: boolean })[];
  openStudio: () => void;
  restartHelpers: () => Promise<unknown>;
  copyClaudeSetup: () => void;
  useCharacterFromStudio: () => Promise<unknown>;
  importCharacter: () => Promise<unknown>;
  helperLog: (name: string) => string;
  testVoice: (voice?: string) => Promise<void>;
  animations: () => SavedAnimation[];
  importAnimations: () => Promise<unknown>;
  playAnimation: (id: string) => void;
  removeAnimation: (id: string) => void;
}

export interface SettingsSnapshot {
  settings: UserSettings;
  statuses: ServiceStatus[];
  characters: (SavedCharacter & { active: boolean })[];
  animations: SavedAnimation[];
}

const ACTIONS = ['openStudio', 'restartHelpers', 'copyClaudeSetup', 'useCharacterFromStudio', 'importCharacter', 'helperLog', 'useCharacter', 'useDefaultFace', 'testVoice', 'importAnimations', 'playAnimation', 'removeAnimation'] as const;
export type SettingsAction = (typeof ACTIONS)[number];

export class SettingsWindow {
  private win: BrowserWindow | null = null;
  private page: SettingsPage = 'character';

  constructor(private readonly distDir: string, private readonly b: SettingsBackend) {
    ipcMain.handle('j5u:get', (e) => {
      this.check(e.sender);
      return { ...this.snapshot(), page: this.page };
    });
    ipcMain.handle('j5u:update', (e, patch: Partial<UserSettings>) => {
      this.check(e.sender);
      return b.updateSettings(patch);
    });
    ipcMain.handle('j5u:action', async (e, name: SettingsAction, arg?: string) => {
      this.check(e.sender);
      if (!ACTIONS.includes(name)) throw new Error('Unknown action');
      switch (name) {
        case 'useCharacter': {
          const c = b.characters().find((x) => x.file === arg);
          if (!c) throw new Error('That character is no longer there.');
          return b.updateSettings({ character: c.file });
        }
        case 'useDefaultFace':
          return b.updateSettings({ character: '' });
        case 'helperLog':
          return b.helperLog(String(arg));
        case 'testVoice':
          return b.testVoice(arg);
        case 'playAnimation':
          return b.playAnimation(String(arg));
        case 'removeAnimation':
          return b.removeAnimation(String(arg));
        default:
          return b[name]();
      }
    });
  }

  private check(wc: WebContents) {
    if (!this.win || wc !== this.win.webContents) throw new Error('Not allowed');
  }

  snapshot(): SettingsSnapshot {
    return { settings: this.b.getSettings(), statuses: this.b.statuses(), characters: this.b.characters(), animations: this.b.animations() };
  }

  /** Tell an open settings window that something changed. */
  push() {
    this.win?.webContents.send('j5u:changed', this.snapshot());
  }

  open(page: SettingsPage = 'character') {
    this.page = page;
    if (this.win) {
      this.win.webContents.send('j5u:page', page);
      this.win.show();
      this.win.focus();
      return;
    }
    const win = new BrowserWindow({
      width: 900,
      height: 680,
      minWidth: 720,
      minHeight: 520,
      title: 'Johnny 5',
      backgroundColor: '#0c0e12',
      autoHideMenuBar: true,
      // Modern frameless look with the system's own window buttons.
      titleBarStyle: 'hidden',
      titleBarOverlay: { color: '#0c0e12', symbolColor: '#cfd5df', height: 40 },
      icon: join(this.distDir, '..', 'assets', 'icon.png'),
      show: false,
      webPreferences: {
        preload: join(this.distDir, 'settingsPreload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    this.win = win;
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.once('ready-to-show', () => win.show());
    win.on('closed', () => (this.win = null));
    void win.loadFile(join(this.distDir, 'renderer', 'settings.html'));
  }
}
