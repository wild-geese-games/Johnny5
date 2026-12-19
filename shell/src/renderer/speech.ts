import type { SpeakCommand } from '../shared/protocol';
import type { Avatar } from './avatar';

export function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

/**
 * Plays utterances one after another through Web Audio and drives the
 * avatar's lip-sync from the audio clock, so mouth and sound never drift.
 */
export class SpeechPlayer {
  private ctx = new AudioContext();
  private queue: { id: number; cmd: SpeakCommand }[] = [];
  private current: { id: number; source: AudioBufferSourceNode } | null = null;
  private running = false;

  constructor(private readonly avatar: Avatar, private readonly done: (id: number) => void) {}

  enqueue(id: number, cmd: SpeakCommand) {
    this.queue.push({ id, cmd });
    if (!this.running) void this.drain();
  }

  stop() {
    const pending = this.queue.splice(0);
    for (const p of pending) this.done(p.id);
    if (this.current) {
      try { this.current.source.stop(); } catch { /* already stopped */ }
    }
  }

  private async drain() {
    this.running = true;
    while (this.queue.length) {
      const { id, cmd } = this.queue.shift()!;
      try {
        await this.play(id, cmd);
      } catch (e) {
        console.error('[johnny5] playback failed', e);
      }
      this.done(id);
    }
    this.avatar.stopSpeech();
    this.running = false;
  }

  private async play(id: number, cmd: SpeakCommand) {
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    const buffer = await this.ctx.decodeAudioData(base64ToArrayBuffer(cmd.audio_wav_base64));
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.ctx.destination);
    const startAt = this.ctx.currentTime + 0.05;
    if (cmd.emotion) this.avatar.setEmotion(cmd.emotion, cmd.intensity ?? 0.7);
    if (cmd.gesture) this.avatar.gesture(cmd.gesture);
    // outputLatency keeps the mouth in step with what the speakers play.
    const latency = (this.ctx as AudioContext & { outputLatency?: number }).outputLatency ?? 0;
    this.avatar.startSpeech(cmd.tracks, () => this.ctx.currentTime - startAt - latency);
    this.current = { id, source };
    await new Promise<void>((resolve) => {
      source.onended = () => resolve();
      source.start(startAt);
    });
    this.current = null;
    if (cmd.emotion && cmd.emotion !== 'neutral' && this.queue.length === 0) this.avatar.setEmotion('neutral');
    if (this.queue.length === 0) this.avatar.stopSpeech();
  }
}
