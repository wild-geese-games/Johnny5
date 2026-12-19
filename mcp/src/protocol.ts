/**
 * Messages between johnny5-mcp and the johnny5-shell window.
 * The shell listens on http://127.0.0.1:3939 (JOHNNY5_SHELL_PORT).
 * Copy of shell/src/shared/protocol.ts: keep the two in sync.
 */

export const EMOTIONS = ['neutral', 'happy', 'sad', 'angry', 'relaxed', 'surprised', 'thinking'] as const;
export type Emotion = (typeof EMOTIONS)[number];

export const GESTURES = ['nod', 'shake', 'tilt', 'think', 'wink', 'raise_brows', 'shrug'] as const;
export type Gesture = (typeof GESTURES)[number];

export const LOOK_TARGETS = ['user', 'left', 'right', 'up', 'down', 'away', 'cursor'] as const;
export type LookTarget = (typeof LOOK_TARGETS)[number];

/** ARKit blendshape tracks sampled at a fixed rate (johnny5-voice output). */
export interface Tracks {
  fps: number;
  frames: number;
  channels: Record<string, number[]>;
}

export interface SpeakCommand {
  /** Mono WAV, base64. */
  audio_wav_base64: string;
  tracks: Tracks;
  text?: string;
  emotion?: Emotion;
  /** 0..1, default 0.7 */
  intensity?: number;
  gesture?: Gesture;
  /** Hold the HTTP response until playback ends. Default true. */
  wait?: boolean;
}

export interface EmoteCommand {
  emotion: Emotion;
  intensity?: number;
  /** Seconds before easing back to neutral. 0 or omitted = hold. */
  duration?: number;
}

export interface GestureCommand {
  gesture: Gesture;
}

export interface LookCommand {
  target?: LookTarget;
  /** -1 (screen left) .. 1 (screen right), from the viewer's side; used when target is omitted. */
  x?: number;
  /** -1 (down) .. 1 (up), used when target is omitted. */
  y?: number;
  /** Seconds to hold before returning to the user. 0 or omitted = hold. */
  duration?: number;
}

export interface SpeakResult {
  id: number;
  duration: number;
  completed: boolean;
}
