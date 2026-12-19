/**
 * Transparent, always-on-top avatar window.
 * Adapted from desktop-mascot-mcp's src/main/window.ts (MIT, (c) 2025 rennosuke-haresu):
 * Ctrl+, still toggles between the clean overlay and a framed "settings" window
 * you can move and resize.
 */
import { BrowserWindow } from 'electron';
import { join } from 'node:path';

let win: BrowserWindow | null = null;
let overlay = true;
let recreating = false;

export const getWindow = () => win;
export const isRecreating = () => recreating;

export function createWindow(size: { width: number; height: number }, onReady?: (w: BrowserWindow) => void) {
  win = new BrowserWindow({
    width: size.width,
    height: size.height,
    transparent: overlay,
    backgroundColor: overlay ? '#00000000' : '#202020',
    frame: !overlay,
    resizable: true,
    alwaysOnTop: overlay,
    skipTaskbar: overlay,
    hasShadow: !overlay,
    title: 'Johnny 5',
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Speech should start without a click in the window.
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === ',' && (input.control || input.meta)) {
      event.preventDefault();
      toggleMode(size, onReady);
    }
  });
  // Never navigate away from the avatar page or open new windows.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.loadFile(join(__dirname, 'renderer', 'index.html'));
  win.on('closed', () => (win = null));
  onReady?.(win);
}

function toggleMode(size: { width: number; height: number }, onReady?: (w: BrowserWindow) => void) {
  if (!win) return;
  overlay = !overlay;
  const [x, y] = win.getPosition();
  const [width, height] = win.getSize();
  recreating = true;
  win.once('closed', () => {
    createWindow(size, onReady);
    win!.setBounds({ x, y, width, height });
    recreating = false;
  });
  win.close();
}
