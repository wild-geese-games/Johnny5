import { describe, expect, it } from 'vitest';
import { validateEmote, validateGesture, validateLook, validateSpeak, validateTracks } from '../src/main/validation';

const tracks = { fps: 50, frames: 3, channels: { jawOpen: [0, 0.5, 0] } };

describe('validation', () => {
  it('accepts a speak command', () => {
    const r = validateSpeak({ audio_wav_base64: 'UklGRiQAAABXQVZF', tracks, emotion: 'happy', gesture: 'nod' });
    expect(r.ok).toBe(true);
  });
  it('rejects mismatched track lengths and bad values', () => {
    expect(validateTracks({ ...tracks, channels: { jawOpen: [0, 1] } }).ok).toBe(false);
    expect(validateTracks({ ...tracks, channels: { jawOpen: [0, 2, 0] } }).ok).toBe(false);
    expect(validateTracks({ ...tracks, channels: { 'bad name': [0, 0, 0] } }).ok).toBe(false);
    expect(validateTracks({ ...tracks, fps: 0 }).ok).toBe(false);
  });
  it('rejects unknown emotions, gestures and audio that is not base64', () => {
    expect(validateSpeak({ audio_wav_base64: 'not base64!!', tracks }).ok).toBe(false);
    expect(validateEmote({ emotion: 'smug' }).ok).toBe(false);
    expect(validateEmote({ emotion: 'sad', intensity: 2 }).ok).toBe(false);
    expect(validateGesture({ gesture: 'dab' }).ok).toBe(false);
  });
  it('look needs a target or coordinates', () => {
    expect(validateLook({ target: 'left' }).ok).toBe(true);
    expect(validateLook({ x: 0.2, y: -0.1 }).ok).toBe(true);
    expect(validateLook({ x: 3, y: 0 }).ok).toBe(false);
    expect(validateLook({}).ok).toBe(false);
  });
});
