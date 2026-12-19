import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** What the user chose in the app. Stored in the app's own data folder. */
export interface UserSettings {
  /** Path of the active character (.glb), usually inside the app's characters folder. Empty = placeholder face. */
  character: string;
  voice: string;
  speed: number;
  followCursor: boolean;
  lipSyncGain: number;
  /** Set once the first-run setup has been completed. */
  setupDone: boolean;
  /** How much of the character the avatar window shows. */
  framing: 'face' | 'bust' | 'half' | 'full';
  /** Imported animation that loops while idle ('' = stand still). */
  idleAnimation: string;
}

export const SETTINGS_DEFAULTS: UserSettings = {
  character: '',
  voice: 'am_michael',
  speed: 1,
  followCursor: true,
  lipSyncGain: 0.85,
  setupDone: false,
  framing: 'face',
  idleAnimation: '',
};

function clean(raw: unknown): Partial<UserSettings> {
  if (!raw || typeof raw !== 'object') return {};
  const r = raw as Record<string, unknown>;
  const out: Partial<UserSettings> = {};
  if (typeof r.character === 'string') out.character = r.character;
  if (typeof r.voice === 'string' && /^[a-z]{2}_[a-z]+$/.test(r.voice)) out.voice = r.voice;
  if (typeof r.speed === 'number' && r.speed >= 0.5 && r.speed <= 2) out.speed = r.speed;
  if (typeof r.followCursor === 'boolean') out.followCursor = r.followCursor;
  if (typeof r.lipSyncGain === 'number' && r.lipSyncGain >= 0 && r.lipSyncGain <= 3) out.lipSyncGain = r.lipSyncGain;
  if (typeof r.setupDone === 'boolean') out.setupDone = r.setupDone;
  if (r.framing === 'face' || r.framing === 'bust' || r.framing === 'half' || r.framing === 'full') out.framing = r.framing;
  if (typeof r.idleAnimation === 'string' && !/[\\/]/.test(r.idleAnimation)) out.idleAnimation = r.idleAnimation;
  return out;
}

export class SettingsStore {
  private value: UserSettings;
  private listeners = new Set<(s: UserSettings) => void>();

  constructor(readonly file: string) {
    let stored: Partial<UserSettings> = {};
    if (existsSync(file)) {
      try {
        stored = clean(JSON.parse(readFileSync(file, 'utf8')));
      } catch (e) {
        console.error(`[johnny5] ignoring unreadable settings ${file}:`, e);
      }
    }
    this.value = { ...SETTINGS_DEFAULTS, ...stored };
  }

  get(): UserSettings {
    return { ...this.value };
  }

  update(patch: Partial<UserSettings>): UserSettings {
    this.value = { ...this.value, ...clean(patch) };
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    writeFileSync(tmp, JSON.stringify(this.value, null, 2));
    renameSync(tmp, this.file);
    for (const l of this.listeners) l(this.get());
    return this.get();
  }

  onChange(cb: (s: UserSettings) => void) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
}

export const settingsFile = (userData: string) => join(userData, 'settings.json');
