/**
 * Johnny 5: one app. The avatar window, a tray icon, the Studio (character
 * editor) and every background helper are started and stopped from here, so
 * the user never runs anything else by hand.
 */
import { app, BrowserWindow, clipboard, dialog, ipcMain, Notification, screen } from 'electron';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { SpeakCommand } from '../shared/protocol';
import { CharacterStore } from './characters';
import { loadConfig } from './config';
import { startHttpServer } from './httpServer';
import { claudeMcpConfig, companionSpec, resolveLayout, studioSpec, VOICE_PORT, voiceSpec } from './runtime';
import { SettingsStore, settingsFile, type UserSettings } from './settings';
import { SettingsWindow } from './settingsWindow';
import { SpeechRegistry } from './speechQueue';
import { Studio } from './studio';
import { Supervisor, type ServiceStatus } from './supervisor';
import { AppTray } from './tray';
import { createWindow, getWindow, isRecreating } from './window';

// Use the discrete GPU on laptops and desktops with two (the avatar and Studio are 3D).
app.commandLine.appendSwitch('force_high_performance_gpu');

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

const VOICE_SAMPLE = "Hi, I'm Johnny 5. This is how I sound.";
const distDir = __dirname;
const assetsDir = join(distDir, '..', 'assets');
const config = loadConfig(app.getAppPath());
const settings = new SettingsStore(settingsFile(app.getPath('userData')));
const characters = new CharacterStore(join(app.getPath('userData'), 'characters'));
const layout = resolveLayout({ packaged: app.isPackaged, resourcesPath: process.resourcesPath, distDir, execPath: process.execPath });

const supervisor = new Supervisor();
supervisor.add(voiceSpec(layout));
supervisor.add(studioSpec(layout));
supervisor.add(companionSpec(layout));

/** Settings chosen in the app win; a developer config file or env var only fills in the character. */
function effective() {
  const s = settings.get();
  const envCharacter = process.env.JOHNNY5_CHARACTER;
  return {
    character: envCharacter !== undefined ? envCharacter : s.character || config.character,
    morphMap: config.morphMap,
    followCursor: s.followCursor,
    lipSyncGain: s.lipSyncGain,
  };
}

const sendToAvatar = (channel: string, ...args: unknown[]) => getWindow()?.webContents.send(channel, ...args);
const speech = new SpeechRegistry((id, cmd: SpeakCommand) => sendToAvatar('j5:speak', id, cmd));
let cursorTimer: ReturnType<typeof setInterval> | null = null;
let tray: AppTray | null = null;
let quitting = false;

function followCursor(on: boolean) {
  if (cursorTimer) clearInterval(cursorTimer);
  cursorTimer = null;
  if (!on) return;
  cursorTimer = setInterval(() => {
    const w = getWindow();
    if (!w || !w.isVisible()) return;
    const p = screen.getCursorScreenPoint();
    const b = w.getBounds();
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height * 0.4;
    const dx = Math.max(-1, Math.min(1, (p.x - cx) / 900));
    const dy = Math.max(-1, Math.min(1, (cy - p.y) / 700));
    sendToAvatar('j5:cursor', dx, dy);
  }, 100);
}

function notify(body: string) {
  if (Notification.isSupported()) new Notification({ title: 'Johnny 5', body, silent: true }).show();
}

async function saveCharacter(bytes: Uint8Array, name: string) {
  const current = settings.get().character;
  const saved = characters.save(bytes, name, current ? [current] : []);
  settings.update({ character: saved.file });
  return { file: saved.name, bytes: saved.bytes };
}

const studio = new Studio(distDir, saveCharacter);

function openStudio() {
  const st = supervisor.get('studio')!.current;
  if (st.state === 'missing') {
    settingsWindow.open('setup');
    return;
  }
  // Start the editor's helpers first; the window shows the editor as soon as it answers.
  void Promise.all([supervisor.get('studio')!.start(), supervisor.get('companion')!.start()]).then(([s]) => {
    if (s.state === 'running' || s.state === 'external') studio.open();
    else settingsWindow.open('setup');
  });
}

function toggleAvatar() {
  const w = getWindow();
  if (!w) createWindow(config);
  else if (w.isVisible()) w.hide();
  else w.show();
  tray?.render();
}

function copyClaudeSetup() {
  clipboard.writeText(JSON.stringify(claudeMcpConfig(layout, config.port), null, 2));
  notify('Claude setup copied. Paste it into Claude’s MCP settings.');
}

async function restartHelpers() {
  await Promise.all([...supervisor.services.values()].map((s) => (s.current.state === 'external' ? s.current : s.restart())));
}

const settingsWindow = new SettingsWindow(distDir, {
  getSettings: () => settings.get(),
  updateSettings: (patch: Partial<UserSettings>) => settings.update(patch),
  statuses: () => supervisor.statuses(),
  characters: () => characters.list().map((c) => ({ ...c, active: c.file === settings.get().character })),
  openStudio,
  restartHelpers,
  copyClaudeSetup,
  useCharacterFromStudio: () => studio.request('use-character'),
  importCharacter: async () => {
    const r = await dialog.showOpenDialog({ title: 'Import a character', filters: [{ name: 'Character (GLB)', extensions: ['glb'] }], properties: ['openFile'] });
    if (r.canceled || !r.filePaths[0]) return null;
    const bytes = new Uint8Array(await readFile(r.filePaths[0]));
    return saveCharacter(bytes, r.filePaths[0].split(/[\\/]/).pop() || 'character');
  },
  helperLog: (name: string) => supervisor.get(name)?.recentOutput ?? '',
  testVoice: async (voice?: string) => {
    const s = settings.get();
    const v = voice && /^[a-z]{2}_[a-z]+$/.test(voice) ? voice : s.voice;
    const res = await fetch(`http://127.0.0.1:${VOICE_PORT}/synthesize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: VOICE_SAMPLE, voice: v, speed: s.speed }),
      signal: AbortSignal.timeout(60_000),
    }).catch(() => null);
    if (!res) throw new Error('The voice is not running yet. Check Setup and helpers.');
    if (!res.ok) throw new Error(`The voice could not speak (${res.status}).`);
    const synth = (await res.json()) as { audio_wav_base64: string; tracks: SpeakCommand['tracks'] };
    const w = getWindow();
    if (!w) createWindow(config);
    else w.show();
    await speech.speak({ audio_wav_base64: synth.audio_wav_base64, tracks: synth.tracks, text: VOICE_SAMPLE, emotion: 'happy', intensity: 0.5, wait: false });
  },
});

// Avatar window IPC
ipcMain.on('j5:speech-done', (_e, id: number) => speech.finish(id, true));
ipcMain.on('j5:follow-cursor', (_e, on: boolean) => followCursor(!!on));
ipcMain.handle('j5:config', () => effective());
ipcMain.handle('j5:load-character', async () => {
  const { character } = effective();
  if (!character) return null;
  if (extname(character).toLowerCase() !== '.glb') throw new Error('character must be a .glb file');
  const buf = await readFile(character);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
});

// A new character or new look settings: reload the avatar page so it picks them up.
let lastCharacter = effective().character;
settings.onChange(() => {
  const e = effective();
  const w = getWindow();
  if (e.character !== lastCharacter) {
    lastCharacter = e.character;
    if (w) {
      w.webContents.reload();
      w.show();
    } else createWindow(config);
    notify('Johnny 5 is using your new character.');
  } else {
    w?.webContents.send('j5:settings', { followCursor: e.followCursor, lipSyncGain: e.lipSyncGain });
  }
  settingsWindow.push();
});

supervisor.on('status', (s: ServiceStatus) => {
  tray?.setStatuses(supervisor.statuses());
  settingsWindow.push();
  if (s.state === 'failed') notify(`${s.label} stopped working. Open Settings to restart it.`);
});

// Starting Johnny 5 again (e.g. from the Start menu) brings back the avatar and Settings.
app.on('second-instance', () => {
  const w = getWindow();
  if (w) w.show();
  else createWindow(config);
  settingsWindow.open();
});

// Closing windows never quits: Johnny 5 lives in the tray.
app.on('window-all-closed', () => {
  if (isRecreating() || quitting) return;
});

// Ctrl+C or a terminal closing should still stop the helpers.
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(sig, () => app.quit());

app.on('before-quit', (e) => {
  if (quitting) return;
  e.preventDefault();
  quitting = true;
  void supervisor.stopAll().finally(() => {
    tray?.destroy();
    app.exit(0);
  });
});

app.whenReady().then(async () => {
  tray = new AppTray(assetsDir, {
    avatarVisible: () => !!getWindow()?.isVisible(),
    toggleAvatar,
    openStudio,
    openSettings: () => settingsWindow.open(),
    restartHelpers: () => void restartHelpers(),
    copyClaudeSetup,
    quit: () => app.quit(),
  });
  tray.setStatuses(supervisor.statuses());
  createWindow(config);
  try {
    await startHttpServer(
      {
        speak: (cmd) => speech.speak(cmd),
        emote: (cmd) => sendToAvatar('j5:emote', cmd),
        gesture: (cmd) => sendToAvatar('j5:gesture', cmd),
        look: (cmd) => sendToAvatar('j5:look', cmd),
        stop: () => {
          sendToAvatar('j5:stop');
          speech.cancelAll();
        },
        status: () => ({
          app: 'johnny5-shell',
          window: !!getWindow(),
          speaking: speech.size,
          character: effective().character ? 'glb' : 'placeholder',
          voice: settings.get().voice,
          speed: settings.get().speed,
          helpers: supervisor.statuses().map(({ name, state }) => ({ name, state })),
        }),
      },
      config.port,
    );
    console.error(`[johnny5] listening on http://127.0.0.1:${config.port}`);
  } catch (e) {
    console.error(`[johnny5] could not listen on port ${config.port}. Is another copy running?`, e);
    quitting = true;
    app.exit(1);
    return;
  }
  // The voice starts with the app. The Studio's helpers start when the Studio is opened.
  void supervisor.get('voice')!.start();
  if (!settings.get().setupDone) settingsWindow.open('setup');
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(config);
  });
});
