import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface ShellConfig {
  /** Path to the user's own exported character (.glb). Empty = placeholder face. */
  character: string;
  /** Optional ARKit-name -> morph-target-name overrides for the character. */
  morphMap: Record<string, string>;
  port: number;
  width: number;
  height: number;
  /** Follow the mouse pointer with the eyes when idle. */
  followCursor: boolean;
  /** Multiplies lip-sync movement. Raise it if the mouth looks timid on your character. */
  lipSyncGain: number;
}

export const DEFAULTS: ShellConfig = { character: '', morphMap: {}, port: 3939, width: 420, height: 520, followCursor: true, lipSyncGain: 0.85 };

/** Config file (johnny5.config.json next to the app, or JOHNNY5_CONFIG), then env vars. */
export function loadConfig(appDir: string, env: NodeJS.ProcessEnv = process.env): ShellConfig {
  const file = env.JOHNNY5_CONFIG || join(appDir, 'johnny5.config.json');
  let fromFile: Partial<ShellConfig> = {};
  if (existsSync(file)) {
    try {
      fromFile = JSON.parse(readFileSync(file, 'utf8'));
    } catch (e) {
      console.error(`[johnny5-shell] ignoring unreadable config ${file}:`, e);
    }
  }
  const cfg: ShellConfig = { ...DEFAULTS, ...fromFile };
  if (env.JOHNNY5_CHARACTER !== undefined) cfg.character = env.JOHNNY5_CHARACTER;
  if (env.JOHNNY5_SHELL_PORT) cfg.port = Number(env.JOHNNY5_SHELL_PORT);
  if (!(typeof cfg.lipSyncGain === 'number' && cfg.lipSyncGain >= 0 && cfg.lipSyncGain <= 3)) cfg.lipSyncGain = DEFAULTS.lipSyncGain;
  if (!Number.isInteger(cfg.port) || cfg.port < 1 || cfg.port > 65535) cfg.port = DEFAULTS.port;
  return cfg;
}
