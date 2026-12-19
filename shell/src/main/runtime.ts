import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { ServiceSpec } from './supervisor';

export const VOICE_PORT = 5577;
/** Humanoit's Companion only accepts editors served from 5850, 5848 or 5872 on loopback. */
export const STUDIO_PORT = 5850;
export const COMPANION_PORT = 5868;

export interface RuntimeLayout {
  /** Folder holding the voice package (dev: repo/voice). */
  voiceDir: string;
  /** Python that has johnny5_voice installed. */
  python: string;
  /** Built Humanoit snapshot (with output/web), or '' when the Studio is not installed. */
  humanoitDir: string;
  /** Our tiny static-server runner for the Studio. */
  studioServe: string;
  /** Starts Humanoit's Companion and stops it when the app goes away. */
  companionRun: string;
  /** Bundled MCP server, run by Claude with this app's executable in Node mode. */
  mcpEntry: string;
  /** Electron's own executable, used as Node for the Studio helpers and MCP. */
  node: string;
}

function venvPython(dir: string, platform: NodeJS.Platform) {
  return platform === 'win32' ? join(dir, 'Scripts', 'python.exe') : join(dir, 'bin', 'python');
}

/**
 * Where everything lives. In a packaged build it is all under the app's
 * resources folder; during development it is the repository checkout.
 */
export function resolveLayout(opts: {
  packaged: boolean;
  resourcesPath: string;
  /** dist/ folder of the shell (holds main.cjs). */
  distDir: string;
  execPath: string;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  exists?: (p: string) => boolean;
}): RuntimeLayout {
  const platform = opts.platform ?? process.platform;
  const env = opts.env ?? process.env;
  const repo = join(opts.distDir, '..', '..');
  const base = opts.packaged ? opts.resourcesPath : repo;
  const voiceDir = join(base, 'voice');
  // A packaged build prefers its own bundled Python; a build made from a
  // checkout carries the voice's virtual environment instead.
  const bundled = platform === 'win32' ? join(base, 'python', 'python.exe') : join(base, 'python', 'bin', 'python3');
  const python =
    env.JOHNNY5_PYTHON ||
    (opts.packaged && (opts.exists ?? existsSync)(bundled) ? bundled : venvPython(join(voiceDir, '.venv'), platform));
  const humanoitDir = env.JOHNNY5_HUMANOIT_DIR || join(base, opts.packaged ? 'humanoit' : join('studio', 'vendor', 'humanoit'));
  return {
    voiceDir,
    python,
    humanoitDir,
    studioServe: join(opts.distDir, 'studio-serve.mjs'),
    companionRun: join(opts.distDir, 'companion-run.mjs'),
    mcpEntry: join(opts.distDir, 'mcp.mjs'),
    node: opts.execPath,
  };
}

const asNode = { ELECTRON_RUN_AS_NODE: '1' };

export function voiceSpec(l: RuntimeLayout, exists = existsSync): ServiceSpec {
  return {
    name: 'voice',
    label: 'Voice',
    command: l.python,
    args: ['-m', 'johnny5_voice', '--port', String(VOICE_PORT)],
    cwd: l.voiceDir,
    env: { JOHNNY5_VOICE_BACKEND: 'kokoro', PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8' },
    healthUrl: `http://127.0.0.1:${VOICE_PORT}/health`,
    // The first start downloads and loads the voice model.
    startTimeoutMs: 10 * 60_000,
    missing: () => (exists(l.python) ? null : 'The voice runtime is not installed yet'),
  };
}

export function studioSpec(l: RuntimeLayout, exists = existsSync): ServiceSpec {
  return {
    name: 'studio',
    label: 'Studio',
    command: l.node,
    args: [l.studioServe, l.humanoitDir, String(STUDIO_PORT)],
    cwd: l.humanoitDir || undefined,
    env: asNode,
    healthUrl: `http://127.0.0.1:${STUDIO_PORT}/editor`,
    startTimeoutMs: 60_000,
    missing: () => (l.humanoitDir && exists(join(l.humanoitDir, 'output', 'web', 'editor.html')) ? null : 'The Studio is not installed yet'),
  };
}

export function companionSpec(l: RuntimeLayout, exists = existsSync): ServiceSpec {
  return {
    name: 'companion',
    label: 'Studio helper',
    command: l.node,
    args: [l.companionRun, l.humanoitDir],
    cwd: l.humanoitDir || undefined,
    env: asNode,
    healthUrl: `http://127.0.0.1:${COMPANION_PORT}/`,
    startTimeoutMs: 60_000,
    missing: () => (l.humanoitDir && exists(join(l.humanoitDir, 'companion', 'main.mjs')) ? null : 'The Studio is not installed yet'),
  };
}

/** The block a user pastes into Claude's MCP settings, pointing at this app. */
export function claudeMcpConfig(l: RuntimeLayout, shellPort: number) {
  return {
    mcpServers: {
      johnny5: {
        command: l.node,
        args: [l.mcpEntry],
        env: {
          ELECTRON_RUN_AS_NODE: '1',
          JOHNNY5_VOICE_URL: `http://127.0.0.1:${VOICE_PORT}`,
          JOHNNY5_SHELL_URL: `http://127.0.0.1:${shellPort}`,
        },
      },
    },
  };
}
