import { app, BrowserWindow, ipcMain, screen } from 'electron';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import type { SpeakCommand } from '../shared/protocol';
import { loadConfig } from './config';
import { startHttpServer } from './httpServer';
import { SpeechRegistry } from './speechQueue';
import { createWindow, getWindow, isRecreating } from './window';

const config = loadConfig(app.getAppPath());
const sendToRenderer = (channel: string, ...args: unknown[]) => getWindow()?.webContents.send(channel, ...args);
const speech = new SpeechRegistry((id, cmd: SpeakCommand) => sendToRenderer('j5:speak', id, cmd));
let cursorTimer: ReturnType<typeof setInterval> | null = null;

function followCursor(on: boolean) {
  if (cursorTimer) clearInterval(cursorTimer);
  cursorTimer = null;
  if (!on) return;
  cursorTimer = setInterval(() => {
    const w = getWindow();
    if (!w) return;
    const p = screen.getCursorScreenPoint();
    const b = w.getBounds();
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height * 0.4;
    const dx = Math.max(-1, Math.min(1, (p.x - cx) / 900));
    const dy = Math.max(-1, Math.min(1, (cy - p.y) / 700));
    sendToRenderer('j5:cursor', dx, dy);
  }, 100);
}

ipcMain.on('j5:speech-done', (_e, id: number) => speech.finish(id, true));
ipcMain.on('j5:follow-cursor', (_e, on: boolean) => followCursor(!!on));
ipcMain.handle('j5:config', () => ({ character: config.character, morphMap: config.morphMap, followCursor: config.followCursor, lipSyncGain: config.lipSyncGain }));
ipcMain.handle('j5:load-character', async () => {
  if (!config.character) return null;
  if (extname(config.character).toLowerCase() !== '.glb') throw new Error('character must be a .glb file');
  const buf = await readFile(config.character);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
});

app.on('window-all-closed', () => {
  if (isRecreating()) return;
  app.quit();
});

app.whenReady().then(async () => {
  createWindow(config);
  try {
    await startHttpServer(
      {
        speak: (cmd) => speech.speak(cmd),
        emote: (cmd) => sendToRenderer('j5:emote', cmd),
        gesture: (cmd) => sendToRenderer('j5:gesture', cmd),
        look: (cmd) => sendToRenderer('j5:look', cmd),
        stop: () => {
          sendToRenderer('j5:stop');
          speech.cancelAll();
        },
        status: () => ({ app: 'johnny5-shell', window: !!getWindow(), speaking: speech.size, character: config.character ? 'glb' : 'placeholder' }),
      },
      config.port,
    );
    console.error(`[johnny5-shell] listening on http://127.0.0.1:${config.port}`);
  } catch (e) {
    console.error(`[johnny5-shell] could not listen on port ${config.port}. Is another copy running?`, e);
    app.quit();
  }
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(config);
  });
});
