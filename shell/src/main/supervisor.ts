import { spawn as nodeSpawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { EventEmitter } from 'node:events';

export type ServiceState = 'stopped' | 'starting' | 'running' | 'external' | 'failed' | 'missing';

export interface ServiceSpec {
  /** Short id, e.g. "voice". */
  name: string;
  /** Human label for menus and the setup screen. */
  label: string;
  command: string;
  args: string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  /** GET this URL; any 2xx means the service is up. */
  healthUrl: string;
  /** How long a fresh start may take before it counts as failed (model loads are slow). */
  startTimeoutMs?: number;
  /** Returns a reason when the service cannot be started on this machine (e.g. not installed). */
  missing?: () => string | null;
}

export interface ServiceStatus {
  name: string;
  label: string;
  state: ServiceState;
  detail: string;
  pid?: number;
}

export interface SupervisorDeps {
  spawn: (command: string, args: string[], options: SpawnOptions) => ChildProcess;
  healthy: (url: string) => Promise<boolean>;
  kill: (child: ChildProcess) => void;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

export async function httpHealthy(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}

/** Ends the whole process tree. Python and Node helpers start children of their own on Windows. */
export function killTree(child: ChildProcess) {
  if (child.exitCode !== null || child.pid === undefined) return;
  if (process.platform === 'win32') {
    nodeSpawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' }).on('error', () => child.kill());
  } else {
    child.kill('SIGTERM');
  }
}

const defaultDeps: SupervisorDeps = {
  spawn: (c, a, o) => nodeSpawn(c, a, o),
  healthy: httpHealthy,
  kill: killTree,
  now: () => Date.now(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
};

const MAX_RESTARTS = 4;
const STABLE_MS = 2 * 60_000;

/**
 * Starts one background helper, waits until it answers its health URL, and
 * restarts it with backoff if it dies. If something healthy already answers
 * on the port (for example a Companion the user started), it is adopted and
 * left alone on quit.
 */
export class Service extends EventEmitter {
  private child: ChildProcess | null = null;
  private status: ServiceStatus;
  private wanted = false;
  private restarts = 0;
  private upSince = 0;
  private log: string[] = [];

  constructor(readonly spec: ServiceSpec, private readonly deps: SupervisorDeps = defaultDeps) {
    super();
    this.status = { name: spec.name, label: spec.label, state: 'stopped', detail: '' };
  }

  get current(): ServiceStatus {
    return { ...this.status };
  }

  /** Last lines the helper printed, for the error screen. */
  get recentOutput(): string {
    return this.log.join('');
  }

  private set(state: ServiceState, detail = '', pid?: number) {
    this.status = { name: this.spec.name, label: this.spec.label, state, detail, pid };
    this.emit('status', this.current);
  }

  async start(): Promise<ServiceStatus> {
    this.wanted = true;
    if (this.child || this.status.state === 'starting') return this.current;
    if (await this.deps.healthy(this.spec.healthUrl)) {
      this.set('external', 'Already running');
      return this.current;
    }
    const missing = this.spec.missing?.();
    if (missing) {
      this.set('missing', missing);
      return this.current;
    }
    return this.launch();
  }

  private async launch(): Promise<ServiceStatus> {
    this.set('starting', 'Starting…');
    let child: ChildProcess;
    try {
      child = this.deps.spawn(this.spec.command, this.spec.args, {
        cwd: this.spec.cwd,
        // Helpers exit when this pipe closes, so they never outlive the app,
        // even if it is killed without a chance to stop them.
        env: { ...process.env, JOHNNY5_WATCH_STDIN: '1', ...this.spec.env },
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (e) {
      this.set('failed', `Could not start: ${(e as Error).message}`);
      return this.current;
    }
    this.child = child;
    const keep = (buf: Buffer) => {
      this.log.push(buf.toString());
      while (this.log.join('').length > 8000) this.log.shift();
    };
    child.stdout?.on('data', keep);
    child.stderr?.on('data', keep);
    let exited = false;
    child.once('error', (e) => {
      exited = true;
      this.log.push(String(e) + '\n');
    });
    child.once('exit', (code) => {
      exited = true;
      if (this.child === child) this.child = null;
      if (!this.wanted) return this.set('stopped');
      this.onCrash(code);
    });

    const deadline = this.deps.now() + (this.spec.startTimeoutMs ?? 60000);
    while (!exited && this.deps.now() < deadline) {
      if (await this.deps.healthy(this.spec.healthUrl)) {
        if (this.child !== child) break;
        this.upSince = this.deps.now();
        this.set('running', '', child.pid);
        return this.current;
      }
      await this.deps.sleep(500);
    }
    if (!exited && this.child === child) {
      this.wanted = false;
      this.deps.kill(child);
      this.set('failed', 'Did not answer in time');
    }
    return this.current;
  }

  private onCrash(code: number | null) {
    // A helper that ran fine for a while gets a fresh set of retries.
    if (this.upSince && this.deps.now() - this.upSince > STABLE_MS) this.restarts = 0;
    this.upSince = 0;
    if (this.restarts >= MAX_RESTARTS) {
      this.wanted = false;
      this.set('failed', `Stopped working (exit code ${code ?? 'unknown'})`);
      return;
    }
    const wait = 1000 * 2 ** this.restarts++;
    this.set('starting', `Restarting in ${Math.round(wait / 1000)} s…`);
    void this.deps.sleep(wait).then(() => {
      if (this.wanted && !this.child) void this.launch();
    });
  }

  async stop(): Promise<void> {
    this.wanted = false;
    const child = this.child;
    this.child = null;
    if (child) this.deps.kill(child);
    this.set('stopped');
  }

  async restart(): Promise<ServiceStatus> {
    await this.stop();
    this.restarts = 0;
    return this.start();
  }
}

export class Supervisor extends EventEmitter {
  readonly services = new Map<string, Service>();

  add(spec: ServiceSpec, deps?: SupervisorDeps): Service {
    const s = new Service(spec, deps);
    s.on('status', (st: ServiceStatus) => this.emit('status', st));
    this.services.set(spec.name, s);
    return s;
  }

  get(name: string) {
    return this.services.get(name);
  }

  statuses(): ServiceStatus[] {
    return [...this.services.values()].map((s) => s.current);
  }

  startAll() {
    return Promise.all([...this.services.values()].map((s) => s.start()));
  }

  stopAll() {
    return Promise.all([...this.services.values()].map((s) => s.stop()));
  }
}
