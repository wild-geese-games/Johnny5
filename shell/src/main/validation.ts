import {
  EMOTIONS, GESTURES, LOOK_TARGETS,
  type EmoteCommand, type GestureCommand, type LookCommand, type SpeakCommand, type Tracks,
} from '../shared/protocol';

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const optNum = (v: unknown, lo: number, hi: number) => v === undefined || num(v, lo, hi);
const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === 'string' && (list as readonly string[]).includes(v);

const MAX_FRAMES = 120 * 60 * 10; // ten minutes at 120 fps

export function validateTracks(v: unknown): Result<Tracks> {
  if (!isObj(v)) return { ok: false, error: 'tracks must be an object' };
  const { fps, frames, channels } = v;
  if (!num(fps, 1, 120)) return { ok: false, error: 'tracks.fps must be 1..120' };
  if (!Number.isInteger(frames) || !num(frames, 1, MAX_FRAMES)) return { ok: false, error: 'tracks.frames out of range' };
  if (!isObj(channels)) return { ok: false, error: 'tracks.channels must be an object' };
  for (const [name, arr] of Object.entries(channels)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name)) return { ok: false, error: `bad channel name ${name}` };
    if (!Array.isArray(arr) || arr.length !== frames || !arr.every((x) => num(x, 0, 1)))
      return { ok: false, error: `channel ${name} must have ${frames} values in 0..1` };
  }
  return { ok: true, value: { fps: fps as number, frames: frames as number, channels: channels as Record<string, number[]> } };
}

export function validateSpeak(v: unknown): Result<SpeakCommand> {
  if (!isObj(v)) return { ok: false, error: 'body must be an object' };
  if (typeof v.audio_wav_base64 !== 'string' || v.audio_wav_base64.length < 8 || !/^[A-Za-z0-9+/=]+$/.test(v.audio_wav_base64))
    return { ok: false, error: 'audio_wav_base64 must be base64' };
  const tracks = validateTracks(v.tracks);
  if (!tracks.ok) return tracks;
  if (v.text !== undefined && typeof v.text !== 'string') return { ok: false, error: 'text must be a string' };
  if (v.emotion !== undefined && !oneOf(EMOTIONS, v.emotion)) return { ok: false, error: 'unknown emotion' };
  if (v.gesture !== undefined && !oneOf(GESTURES, v.gesture)) return { ok: false, error: 'unknown gesture' };
  if (!optNum(v.intensity, 0, 1)) return { ok: false, error: 'intensity must be 0..1' };
  if (v.wait !== undefined && typeof v.wait !== 'boolean') return { ok: false, error: 'wait must be boolean' };
  return { ok: true, value: { ...(v as unknown as SpeakCommand), tracks: tracks.value } };
}

export function validateEmote(v: unknown): Result<EmoteCommand> {
  if (!isObj(v) || !oneOf(EMOTIONS, v.emotion)) return { ok: false, error: `emotion must be one of ${EMOTIONS.join(', ')}` };
  if (!optNum(v.intensity, 0, 1)) return { ok: false, error: 'intensity must be 0..1' };
  if (!optNum(v.duration, 0, 600)) return { ok: false, error: 'duration must be 0..600 seconds' };
  return { ok: true, value: { emotion: v.emotion, intensity: v.intensity as number | undefined, duration: v.duration as number | undefined } };
}

export function validateGesture(v: unknown): Result<GestureCommand> {
  if (!isObj(v) || !oneOf(GESTURES, v.gesture)) return { ok: false, error: `gesture must be one of ${GESTURES.join(', ')}` };
  return { ok: true, value: { gesture: v.gesture } };
}

export function validateLook(v: unknown): Result<LookCommand> {
  if (!isObj(v)) return { ok: false, error: 'body must be an object' };
  if (v.target !== undefined && !oneOf(LOOK_TARGETS, v.target)) return { ok: false, error: `target must be one of ${LOOK_TARGETS.join(', ')}` };
  if (v.target === undefined && (!num(v.x, -1, 1) || !num(v.y, -1, 1))) return { ok: false, error: 'give a target, or x and y in -1..1' };
  if (!optNum(v.duration, 0, 600)) return { ok: false, error: 'duration must be 0..600 seconds' };
  return { ok: true, value: v as LookCommand };
}
