import type { EmoteCommand, GestureCommand, LookCommand, SpeakCommand, SpeakResult, Tracks } from './protocol.js';

export type Fetch = typeof fetch;

export interface Synthesis {
  backend: string;
  voice: string;
  sample_rate: number;
  duration: number;
  audio_wav_base64: string;
  tracks: Tracks;
}

export class ServiceError extends Error {
  constructor(readonly service: 'voice' | 'shell', message: string, readonly unreachable = false) {
    super(message);
  }
}

async function call<T>(f: Fetch, service: 'voice' | 'shell', url: string, body: unknown, timeoutMs: number): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await f(url, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      let detail = text;
      try {
        const j = JSON.parse(text);
        detail = typeof j.detail === 'string' ? j.detail : j.error ?? JSON.stringify(j.detail ?? j);
      } catch { /* not JSON */ }
      throw new ServiceError(service, `${service} returned ${res.status}: ${detail}`);
    }
    return JSON.parse(text) as T;
  } catch (e) {
    if (e instanceof ServiceError) throw e;
    const aborted = e instanceof Error && e.name === 'AbortError';
    throw new ServiceError(service, aborted ? `${service} timed out` : `${service} is not running at ${new URL(url).origin}`, !aborted);
  } finally {
    clearTimeout(timer);
  }
}

export class VoiceClient {
  constructor(readonly baseUrl: string, private readonly f: Fetch = fetch) {}

  synthesize(text: string, voice?: string, speed?: number): Promise<Synthesis> {
    return call(this.f, 'voice', `${this.baseUrl}/synthesize`, { text, voice, speed }, 120_000);
  }

  health(): Promise<{ backend: string; voices: string[] }> {
    return call(this.f, 'voice', `${this.baseUrl}/health`, undefined, 3000);
  }
}

export class ShellClient {
  constructor(readonly baseUrl: string, private readonly f: Fetch = fetch) {}

  speak(cmd: SpeakCommand): Promise<SpeakResult> {
    const seconds = cmd.tracks.frames / cmd.tracks.fps;
    // Waiting speech may sit behind other queued speech; allow generously.
    return call(this.f, 'shell', `${this.baseUrl}/speak`, cmd, cmd.wait === false ? 10_000 : (seconds + 120) * 1000);
  }
  emote(cmd: EmoteCommand) { return call(this.f, 'shell', `${this.baseUrl}/emote`, cmd, 5000); }
  gesture(cmd: GestureCommand) { return call(this.f, 'shell', `${this.baseUrl}/gesture`, cmd, 5000); }
  look(cmd: LookCommand) { return call(this.f, 'shell', `${this.baseUrl}/look`, cmd, 5000); }
  stop() { return call(this.f, 'shell', `${this.baseUrl}/stop`, {}, 5000); }
  health(): Promise<Record<string, unknown>> { return call(this.f, 'shell', `${this.baseUrl}/health`, undefined, 3000); }
}
