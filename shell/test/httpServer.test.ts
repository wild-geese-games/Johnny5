import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startHttpServer, type ShellHandlers } from '../src/main/httpServer';
import { SpeechRegistry } from '../src/main/speechQueue';

const calls: string[] = [];
let sent: number[] = [];
const registry = new SpeechRegistry((id) => sent.push(id), 50);
const handlers: ShellHandlers = {
  speak: (c) => registry.speak(c),
  emote: (c) => calls.push('emote:' + c.emotion),
  gesture: (c) => calls.push('gesture:' + c.gesture),
  look: (c) => calls.push('look:' + (c.target ?? `${c.x},${c.y}`)),
  stop: () => registry.cancelAll(),
  status: () => ({ app: 'test' }),
};
let base = '';
let server: Awaited<ReturnType<typeof startHttpServer>>;

beforeAll(async () => {
  server = await startHttpServer(handlers, 0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

const post = (path: string, body: unknown, type = 'application/json') =>
  fetch(base + path, { method: 'POST', headers: { 'Content-Type': type }, body: JSON.stringify(body) });
const tracks = { fps: 50, frames: 2, channels: { jawOpen: [0, 0.4] } };

describe('shell http api', () => {
  it('reports health', async () => {
    const r = await fetch(base + '/health');
    expect(await r.json()).toMatchObject({ status: 'ok', app: 'test' });
  });
  it('routes emote, gesture and look', async () => {
    expect((await post('/emote', { emotion: 'happy' })).status).toBe(200);
    expect((await post('/gesture', { gesture: 'nod' })).status).toBe(200);
    expect((await post('/look', { target: 'left' })).status).toBe(200);
    expect(calls).toEqual(['emote:happy', 'gesture:nod', 'look:left']);
  });
  it('rejects non-JSON requests so web pages cannot drive the avatar', async () => {
    expect((await post('/emote', { emotion: 'happy' }, 'text/plain')).status).toBe(415);
  });
  it('rejects bad payloads and unknown routes', async () => {
    expect((await post('/emote', { emotion: 'smug' })).status).toBe(400);
    expect((await post('/nope', {})).status).toBe(404);
  });
  it('holds /speak until the renderer reports playback finished', async () => {
    sent = [];
    const pending = post('/speak', { audio_wav_base64: 'UklGRiQAAABXQVZF', tracks });
    await new Promise((r) => setTimeout(r, 20));
    expect(sent).toHaveLength(1);
    registry.finish(sent[0]);
    const body = await (await pending).json();
    expect(body).toMatchObject({ id: sent[0], completed: true, duration: 0.04 });
  });
  it('returns at once when wait is false, and times out if the window never answers', async () => {
    const quick = await (await post('/speak', { audio_wav_base64: 'UklGRiQAAABXQVZF', tracks, wait: false })).json();
    expect(quick.completed).toBe(false);
    const slow = await (await post('/speak', { audio_wav_base64: 'UklGRiQAAABXQVZF', tracks })).json();
    expect(slow.completed).toBe(false);
  });
});
