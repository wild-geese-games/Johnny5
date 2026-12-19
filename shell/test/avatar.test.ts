import { describe, expect, it } from 'vitest';
import { Avatar, gazeWeights, sampleTracks } from '../src/renderer/avatar';

const seq = (vals: number[]) => { let i = 0; return () => vals[i++ % vals.length]; };

describe('sampleTracks', () => {
  it('interpolates between frames and clamps at the ends', () => {
    const tr = { fps: 10, frames: 3, channels: { jawOpen: [0, 1, 0] } };
    expect(sampleTracks(tr, 0.05).jawOpen).toBeCloseTo(0.5);
    expect(sampleTracks(tr, 0.1).jawOpen).toBeCloseTo(1);
    expect(sampleTracks(tr, 5).jawOpen).toBe(0);
    expect(sampleTracks(tr, -1).jawOpen).toBe(0);
  });
});

describe('gazeWeights', () => {
  it('turns both eyes towards the screen side asked for', () => {
    // Screen right is the character's own left.
    const w = gazeWeights(0.5, -0.2);
    expect(w.eyeLookOutLeft).toBe(0.5);
    expect(w.eyeLookInRight).toBe(0.5);
    expect(w.eyeLookOutRight).toBe(0);
    expect(w.eyeLookDownLeft).toBe(0.2);
  });
});

describe('Avatar', () => {
  const run = (a: Avatar, seconds: number) => { let f; for (let t = 0; t < seconds; t += 1 / 60) f = a.update(1 / 60); return f!; };

  it('lip-syncs to the speech clock', () => {
    const a = new Avatar(seq([0.5]));
    let clock = 0;
    a.startSpeech({ fps: 50, frames: 51, channels: { jawOpen: Array.from({ length: 51 }, (_, i) => (i === 25 ? 0.8 : 0)) } }, () => clock);
    clock = 0.5;
    expect(a.update(1 / 60).weights.jawOpen).toBeCloseTo(0.8);
    clock = 0.9;
    expect(a.update(1 / 60).weights.jawOpen ?? 0).toBeCloseTo(0);
  });

  it('eases into an emotion and back out after its duration', () => {
    const a = new Avatar(seq([0.5]));
    a.setEmotion('happy', 1, 1);
    const mid = run(a, 0.8);
    expect(mid.weights.mouthSmileLeft).toBeGreaterThan(0.5);
    const after = run(a, 2);
    expect(after.weights.mouthSmileLeft ?? 0).toBeLessThan(0.05);
  });

  it('damps emotional mouth shapes while speaking', () => {
    const calm = new Avatar(seq([0.5]));
    calm.setEmotion('happy', 1);
    const talking = new Avatar(seq([0.5]));
    talking.setEmotion('happy', 1);
    talking.startSpeech({ fps: 50, frames: 1, channels: {} }, () => 0);
    expect(run(talking, 1).weights.mouthSmileLeft).toBeLessThan(run(calm, 1).weights.mouthSmileLeft);
  });

  it('blinks on its own', () => {
    const a = new Avatar(seq([0.1, 0.9]));
    let maxBlink = 0;
    for (let t = 0; t < 8; t += 1 / 60) maxBlink = Math.max(maxBlink, a.update(1 / 60).weights.eyeBlinkLeft ?? 0);
    expect(maxBlink).toBeGreaterThan(0.9);
  });

  it('nods with the head and returns to rest', () => {
    const a = new Avatar(seq([0.5]));
    a.gesture('nod');
    let peak = 0;
    for (let t = 0; t < 0.9; t += 1 / 60) peak = Math.max(peak, Math.abs(a.update(1 / 60).head.pitch));
    expect(peak).toBeGreaterThan(0.08);
    expect(Math.abs(run(a, 1.5).head.pitch)).toBeLessThan(0.05);
  });

  it('looks where it is told and comes back', () => {
    const a = new Avatar(seq([0.5]));
    a.look({ target: 'left', duration: 1 });
    expect(run(a, 0.5).gaze.x).toBeLessThan(-0.6);
    expect(Math.abs(run(a, 1.5).gaze.x)).toBeLessThan(0.15);
  });

  it('keeps every weight in 0..1', () => {
    const a = new Avatar();
    a.setEmotion('surprised', 1);
    a.gesture('raise_brows');
    a.gesture('wink');
    for (let i = 0; i < 300; i++) for (const v of Object.values(a.update(1 / 60).weights)) expect(v >= 0 && v <= 1).toBe(true);
  });
});
