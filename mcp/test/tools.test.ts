import { describe, expect, it } from 'vitest';
import { ShellClient, VoiceClient, type Fetch } from '../src/clients.js';
import { createHandlers } from '../src/tools.js';

const synth = (text: string) => ({
  backend: 'dummy', voice: 'v', sample_rate: 24000, duration: text.length / 20,
  audio_wav_base64: 'UklGRg==', tracks: { fps: 50, frames: 2, channels: { jawOpen: [0, 0.3] } },
});

function fakeFetch(opts: { voiceDown?: boolean; shellDown?: boolean; shellStatus?: number } = {}) {
  const log: { url: string; body: any }[] = [];
  const f: Fetch = async (input, init) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    log.push({ url, body });
    const isVoice = url.startsWith('http://voice');
    if ((isVoice && opts.voiceDown) || (!isVoice && opts.shellDown)) throw new TypeError('fetch failed');
    if (isVoice) return new Response(JSON.stringify(synth(body.text)), { status: 200 });
    if (opts.shellStatus) return new Response(JSON.stringify({ error: 'nope' }), { status: opts.shellStatus });
    return new Response(JSON.stringify({ id: 1, duration: 1, completed: true }), { status: 200 });
  };
  return { f, log };
}

const make = (o?: Parameters<typeof fakeFetch>[0]) => {
  const { f, log } = fakeFetch(o);
  return { h: createHandlers(new VoiceClient('http://voice', f), new ShellClient('http://shell', f), { voice: 'am_michael' }), log };
};

describe('speak', () => {
  it('synthesises then plays, with emotion and gesture on the first piece only', async () => {
    const { h, log } = make();
    const long = 'First sentence is here. '.repeat(20);
    const r = await h.speak({ text: long, emotion: 'happy', gesture: 'nod' });
    expect(r.isError).toBeFalsy();
    const plays = log.filter((l) => l.url === 'http://shell/speak').map((l) => l.body);
    expect(plays.length).toBeGreaterThan(1);
    expect(plays[0]).toMatchObject({ emotion: 'happy', gesture: 'nod', wait: false });
    expect(plays.at(-1)).toMatchObject({ wait: true });
    expect(plays.at(-1).emotion).toBeUndefined();
    const synths = log.filter((l) => l.url === 'http://voice/synthesize').map((l) => l.body);
    expect(synths.every((s) => s.voice === 'am_michael')).toBe(true);
  });

  it('says clearly when the voice service is down', async () => {
    const r = await make({ voiceDown: true }).h.speak({ text: 'hi' });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/voice is not running/);
  });

  it('still succeeds without the window, and says so', async () => {
    const r = await make({ shellDown: true }).h.speak({ text: 'hi there' });
    expect(r.isError).toBeFalsy();
    expect(r.content[0].text).toMatch(/window not running/);
  });

  it('reports a window that rejects the request', async () => {
    const r = await make({ shellStatus: 400 }).h.speak({ text: 'hi' });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/400: nope/);
  });
});

describe('other tools', () => {
  it('forward to the window', async () => {
    const { h, log } = make();
    await h.emote({ emotion: 'sad', duration: 2 });
    await h.gesture({ gesture: 'shake' });
    await h.look_at({ target: 'cursor' });
    await h.stop_speaking();
    expect(log.map((l) => l.url)).toEqual(['http://shell/emote', 'http://shell/gesture', 'http://shell/look', 'http://shell/stop']);
  });
  it('look_at needs a target or both coordinates', async () => {
    expect((await make().h.look_at({ x: 0.5 })).isError).toBe(true);
  });
});
