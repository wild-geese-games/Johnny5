import type { SpeakCommand, SpeakResult } from '../shared/protocol';

/**
 * Tracks utterances sent to the renderer and resolves each /speak request
 * when the renderer reports that playback finished (or was stopped).
 */
export class SpeechRegistry {
  private nextId = 1;
  private pending = new Map<number, { resolve: (r: SpeakResult) => void; duration: number; timer: ReturnType<typeof setTimeout> }>();

  constructor(private readonly send: (id: number, cmd: SpeakCommand) => void, private readonly slackMs = 15000) {}

  speak(cmd: SpeakCommand): Promise<SpeakResult> {
    const id = this.nextId++;
    const duration = cmd.tracks.frames / cmd.tracks.fps;
    this.send(id, cmd);
    if (cmd.wait === false) return Promise.resolve({ id, duration, completed: false });
    return new Promise((resolve) => {
      // Never hang the caller: queued speech ahead of us is bounded by the
      // total of everything still pending.
      const ahead = [...this.pending.values()].reduce((s, p) => s + p.duration, 0);
      const timer = setTimeout(() => this.finish(id, false), (ahead + duration) * 1000 + this.slackMs);
      this.pending.set(id, { resolve, duration, timer });
    });
  }

  finish(id: number, completed = true) {
    const p = this.pending.get(id);
    if (!p) return;
    clearTimeout(p.timer);
    this.pending.delete(id);
    p.resolve({ id, duration: p.duration, completed });
  }

  cancelAll() {
    for (const id of [...this.pending.keys()]) this.finish(id, false);
  }

  get size() {
    return this.pending.size;
  }
}
