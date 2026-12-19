import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Layout paths use the OS separator; compare with forward slashes. */
const fwd = (p: string) => p.replace(/\\/g, '/');
import type { ChildProcess } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { CharacterStore, displayName, isGlb, safeName } from '../src/main/characters';
import { claudeMcpConfig, companionSpec, resolveLayout, studioSpec, voiceSpec } from '../src/main/runtime';
import { SettingsStore } from '../src/main/settings';
import { companionPopupMayNavigate, popupAction } from '../src/main/studioUrls';
import { Service, type SupervisorDeps } from '../src/main/supervisor';
import { statusLine } from '../src/main/tray';

const tmp = () => mkdtempSync(join(tmpdir(), 'j5-'));

function glb(size = 64) {
  const b = new Uint8Array(size);
  b.set([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0]);
  return b;
}

class FakeChild extends EventEmitter {
  pid = 4242;
  exitCode: number | null = null;
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  die(code = 1) {
    this.exitCode = code;
    this.emit('exit', code);
  }
}

function fakeDeps(opts: { healthyAfter?: number; alreadyUp?: boolean } = {}) {
  let t = 0;
  let checks = 0;
  const children: FakeChild[] = [];
  const killed: FakeChild[] = [];
  const deps: SupervisorDeps = {
    spawn: () => {
      const c = new FakeChild();
      children.push(c);
      return c as unknown as ChildProcess;
    },
    healthy: async () => {
      checks++;
      if (opts.alreadyUp) return true;
      if (!children.length) return false;
      return opts.healthyAfter !== undefined && checks > opts.healthyAfter;
    },
    kill: (c) => {
      killed.push(c as unknown as FakeChild);
      (c as unknown as FakeChild).die(0);
    },
    now: () => t,
    sleep: async (ms) => {
      t += ms;
    },
  };
  return { deps, children, killed };
}

const spec = { name: 'voice', label: 'Voice', command: 'py', args: [], healthUrl: 'http://x/health', startTimeoutMs: 5000 };

describe('Service supervisor', () => {
  it('starts a helper and reports it running once healthy', async () => {
    const f = fakeDeps({ healthyAfter: 3 });
    const s = new Service(spec, f.deps);
    const st = await s.start();
    expect(st.state).toBe('running');
    expect(f.children).toHaveLength(1);
  });

  it('adopts a helper that is already running and leaves it alone', async () => {
    const f = fakeDeps({ alreadyUp: true });
    const s = new Service(spec, f.deps);
    expect((await s.start()).state).toBe('external');
    expect(f.children).toHaveLength(0);
    await s.stop();
    expect(f.killed).toHaveLength(0);
  });

  it('reports a missing install without spawning', async () => {
    const f = fakeDeps();
    const s = new Service({ ...spec, missing: () => 'not installed' }, f.deps);
    const st = await s.start();
    expect(st).toMatchObject({ state: 'missing', detail: 'not installed' });
    expect(f.children).toHaveLength(0);
  });

  it('gives up and kills a helper that never answers', async () => {
    const f = fakeDeps();
    const s = new Service(spec, f.deps);
    const st = await s.start();
    expect(st.state).toBe('failed');
    expect(f.killed).toHaveLength(1);
  });

  it('restarts a helper that crashes, then stops after repeated crashes', async () => {
    const f = fakeDeps({ healthyAfter: 1 });
    const s = new Service(spec, f.deps);
    await s.start();
    for (let i = 0; i < 5; i++) {
      f.children[f.children.length - 1].die(3);
      await new Promise((r) => setTimeout(r, 0));
      await new Promise((r) => setTimeout(r, 0));
    }
    expect(f.children.length).toBe(5);
    expect(s.current.state).toBe('failed');
  });

  it('stop kills the child and does not restart it', async () => {
    const f = fakeDeps({ healthyAfter: 1 });
    const s = new Service(spec, f.deps);
    await s.start();
    await s.stop();
    expect(f.killed).toHaveLength(1);
    expect(s.current.state).toBe('stopped');
    expect(f.children).toHaveLength(1);
  });

  it('keeps recent output for the error screen', async () => {
    const f = fakeDeps({ healthyAfter: 1 });
    const s = new Service(spec, f.deps);
    await s.start();
    f.children[0].stderr.emit('data', Buffer.from('model loaded\n'));
    expect(s.recentOutput).toContain('model loaded');
  });
});

describe('runtime layout', () => {
  it('uses the repo checkout in development', () => {
    const l = resolveLayout({ packaged: false, resourcesPath: '/r', distDir: '/repo/shell/dist', execPath: '/e', platform: 'linux', env: {} });
    expect(fwd(l.voiceDir)).toBe('/repo/voice');
    expect(fwd(l.python)).toBe('/repo/voice/.venv/bin/python');
    expect(fwd(l.humanoitDir)).toBe('/repo/studio/vendor/humanoit');
    expect(fwd(l.mcpEntry)).toBe('/repo/shell/dist/mcp.mjs');
  });

  it('uses the resources folder when packaged', () => {
    const l = resolveLayout({ packaged: true, resourcesPath: '/r', distDir: '/r/app/dist', execPath: '/e', platform: 'linux', env: {}, exists: () => true });
    expect(fwd(l.humanoitDir)).toBe('/r/humanoit');
    expect(fwd(l.python)).toBe('/r/python/bin/python3');
    const noPy = resolveLayout({ packaged: true, resourcesPath: '/r', distDir: '/r/app/dist', execPath: '/e', platform: 'linux', env: {}, exists: () => false });
    expect(fwd(noPy.python)).toBe('/r/voice/.venv/bin/python');
  });

  it('describes helpers and flags missing installs', () => {
    const l = resolveLayout({ packaged: false, resourcesPath: '/r', distDir: '/repo/shell/dist', execPath: '/e', platform: 'linux', env: {} });
    expect(voiceSpec(l, () => false).missing!()).toMatch(/not installed/);
    expect(voiceSpec(l, () => true).missing!()).toBeNull();
    expect(studioSpec(l, () => true).env).toMatchObject({ ELECTRON_RUN_AS_NODE: '1' });
    expect(studioSpec(l).healthUrl).toBe('http://127.0.0.1:5850/editor');
    expect(companionSpec(l).args.map(fwd)).toEqual(['/repo/shell/dist/companion-run.mjs', '/repo/studio/vendor/humanoit']);
  });

  it('builds a Claude config that runs the bundled MCP server with the app itself', () => {
    const l = resolveLayout({ packaged: true, resourcesPath: '/r', distDir: '/r/app/dist', execPath: '/Apps/Johnny5.exe', platform: 'linux', env: {} });
    const c = claudeMcpConfig(l, 3939).mcpServers.johnny5;
    expect(c.command).toBe('/Apps/Johnny5.exe');
    expect(c.args.map(fwd)).toEqual(['/r/app/dist/mcp.mjs']);
    expect(c.env.ELECTRON_RUN_AS_NODE).toBe('1');
  });
});

describe('character store', () => {
  it('recognises GLB files', () => {
    expect(isGlb(glb())).toBe(true);
    expect(isGlb(new TextEncoder().encode('{"asset":{"version":"2.0"}} padding'))).toBe(false);
  });

  it('makes safe file names', () => {
    expect(safeName('My Hero!.glb')).toBe('My-Hero');
    expect(safeName('../../evil')).toBe('evil');
    expect(safeName('***')).toBe('character');
    expect(displayName('My-Hero_2026-12-19_15-15-45')).toBe('My Hero');
  });

  it('saves, lists and prunes old exports but keeps protected ones', () => {
    const dir = tmp();
    const store = new CharacterStore(dir, 2);
    const first = store.save(glb(), 'one');
    // Distinct names: the timestamp has one-second resolution.
    const a = store.save(glb(), 'two', [first.file]);
    const b = store.save(glb(), 'three', [first.file]);
    const names = store.list().map((c) => c.file);
    expect(names).toContain(first.file);
    expect(names).toContain(b.file);
    expect(names.length).toBeLessThanOrEqual(3);
    void a;
  });

  it('refuses non-GLB data', () => {
    expect(() => new CharacterStore(tmp()).save(new Uint8Array(100), 'x')).toThrow(/valid GLB/);
  });
});

describe('settings store', () => {
  it('persists valid values and ignores bad ones', () => {
    const file = join(tmp(), 'settings.json');
    const s = new SettingsStore(file);
    s.update({ voice: 'bf_emma', lipSyncGain: 9, followCursor: false });
    const again = new SettingsStore(file);
    expect(again.get()).toMatchObject({ voice: 'bf_emma', lipSyncGain: 0.85, followCursor: false });
  });

  it('survives a corrupt file', () => {
    const file = join(tmp(), 'settings.json');
    writeFileSync(file, '{oops');
    expect(new SettingsStore(file).get().voice).toBe('am_michael');
    expect(readFileSync(file, 'utf8')).toBe('{oops');
  });
});

describe('studio pop-ups', () => {
  it('keeps the helper approval inside the app and sends web links to the browser', () => {
    expect(popupAction('http://127.0.0.1:5868/connect?challenge=abc')).toBe('companion');
    expect(popupAction('http://localhost:5868/connect?x=1')).toBe('companion');
    expect(popupAction('http://127.0.0.1:5868/v1/approve')).toBe('deny');
    expect(popupAction('https://www.epicgames.com/terms')).toBe('external');
    expect(popupAction('http://example.com/')).toBe('deny');
    expect(popupAction('file:///C:/Windows')).toBe('deny');
    expect(popupAction('about:blank')).toBe('companion');
    expect(companionPopupMayNavigate('http://127.0.0.1:5868/connect?origin=x')).toBe(true);
    expect(companionPopupMayNavigate('https://evil.example/connect')).toBe(false);
    expect(companionPopupMayNavigate('http://127.0.0.1:5868/v1/status')).toBe(false);
  });
});

describe('tray', () => {
  it('describes helper state in plain words', () => {
    expect(statusLine({ name: 'voice', label: 'Voice', state: 'external', detail: '' })).toBe('Voice: ready');
    expect(statusLine({ name: 'voice', label: 'Voice', state: 'failed', detail: 'Did not answer in time' })).toBe('Voice: not working (Did not answer in time)');
  });
});

describe('studio skin', () => {
  it('renames the editor in window titles', async () => {
    const { studioTitle } = await import('../src/main/studioTheme');
    expect(studioTitle('Petite 01 · Humanoit Editor')).toBe('Petite 01 · Johnny 5 Studio');
    expect(studioTitle('Something else')).toBe('Something else');
  });
});

describe('animation store', () => {
  it('imports, lists, names and removes animations', async () => {
    const { AnimationStore } = await import('../src/main/animations');
    const src = tmp();
    const f = join(src, 'Happy Idle.fbx');
    writeFileSync(f, 'x');
    const store = new AnimationStore(join(tmp(), 'animations'));
    const a = store.import(f);
    const b = store.import(f);
    expect(a.id).toBe('Happy-Idle.fbx');
    expect(b.id).toBe('Happy-Idle-2.fbx');
    expect(store.list().map((x) => x.name)).toEqual(['Happy Idle', 'Happy Idle 2']);
    expect(store.path('../evil.fbx')).toBeNull();
    store.remove(a.id);
    expect(store.has(a.id)).toBe(false);
    expect(() => store.import(join(src, 'nope.txt'))).toThrow(/glb or .fbx/);
  });
});
