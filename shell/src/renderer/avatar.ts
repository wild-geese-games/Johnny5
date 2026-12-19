/**
 * Avatar state: turns speech tracks, emotions, gestures, gaze, blinking and
 * idle motion into one set of ARKit blendshape weights plus a head rotation.
 * No DOM or Three.js here, so it is unit tested and shared by every renderer.
 */
import type { Emotion, Gesture, LookCommand, LookTarget, Tracks } from '../shared/protocol';

export type Weights = Record<string, number>;
export interface HeadPose { yaw: number; pitch: number; roll: number }
export interface Frame { weights: Weights; head: HeadPose; gaze: { x: number; y: number } }

export const EMOTION_POSES: Record<Emotion, Weights> = {
  neutral: {},
  happy: { mouthSmileLeft: 0.7, mouthSmileRight: 0.7, cheekSquintLeft: 0.4, cheekSquintRight: 0.4,
    eyeSquintLeft: 0.2, eyeSquintRight: 0.2, browInnerUp: 0.1 },
  sad: { browInnerUp: 0.7, mouthFrownLeft: 0.5, mouthFrownRight: 0.5, mouthPucker: 0.1,
    eyeSquintLeft: 0.1, eyeSquintRight: 0.1 },
  angry: { browDownLeft: 0.8, browDownRight: 0.8, eyeSquintLeft: 0.4, eyeSquintRight: 0.4,
    noseSneerLeft: 0.3, noseSneerRight: 0.3, mouthPressLeft: 0.3, mouthPressRight: 0.3 },
  relaxed: { mouthSmileLeft: 0.3, mouthSmileRight: 0.3, eyeBlinkLeft: 0.2, eyeBlinkRight: 0.2 },
  surprised: { browInnerUp: 0.8, browOuterUpLeft: 0.8, browOuterUpRight: 0.8, eyeWideLeft: 0.7,
    eyeWideRight: 0.7, jawOpen: 0.25, mouthFunnel: 0.1 },
  thinking: { browDownLeft: 0.3, browOuterUpRight: 0.4, mouthPressLeft: 0.3, mouthRollLower: 0.2,
    eyeSquintLeft: 0.1, eyeSquintRight: 0.1 },
};

const EMOTION_GAZE: Partial<Record<Emotion, { x: number; y: number }>> = {
  thinking: { x: -0.4, y: 0.45 },
  sad: { x: 0, y: -0.3 },
};

export const LOOK_POINTS: Record<Exclude<LookTarget, 'cursor'>, { x: number; y: number }> = {
  user: { x: 0, y: 0 },
  left: { x: -0.8, y: 0 },
  right: { x: 0.8, y: 0 },
  up: { x: 0, y: 0.7 },
  down: { x: 0, y: -0.7 },
  away: { x: 0.6, y: -0.25 },
};

interface GestureDef {
  duration: number;
  at(u: number): { head?: Partial<HeadPose>; weights?: Weights; gaze?: { x: number; y: number } };
}
const bump = (u: number) => Math.sin(Math.PI * Math.min(1, Math.max(0, u)));

export const GESTURE_DEFS: Record<Gesture, GestureDef> = {
  nod: { duration: 0.9, at: (u) => ({ head: { pitch: 0.22 * Math.sin(4 * Math.PI * u) * bump(u) } }) },
  shake: { duration: 1.1, at: (u) => ({ head: { yaw: 0.34 * Math.sin(4 * Math.PI * u) * bump(u) } }) },
  tilt: { duration: 1.6, at: (u) => ({ head: { roll: 0.14 * bump(u) }, weights: { browInnerUp: 0.25 * bump(u) } }) },
  think: {
    duration: 2.4,
    at: (u) => {
      const b = bump(u);
      return { head: { roll: -0.08 * b, pitch: 0.05 * b }, gaze: { x: -0.45 * b, y: 0.5 * b },
        weights: { browDownLeft: 0.3 * b, mouthPressLeft: 0.35 * b, mouthRollLower: 0.2 * b } };
    },
  },
  wink: { duration: 0.45, at: (u) => ({ weights: { eyeBlinkLeft: bump(u), mouthSmileLeft: 0.35 * bump(u), cheekSquintLeft: 0.3 * bump(u) } }) },
  raise_brows: { duration: 0.9, at: (u) => ({ weights: { browInnerUp: 0.8 * bump(u), browOuterUpLeft: 0.7 * bump(u), browOuterUpRight: 0.7 * bump(u) } }) },
  shrug: {
    duration: 1.3,
    at: (u) => ({ head: { roll: 0.06 * bump(u), pitch: -0.04 * bump(u) },
      weights: { browInnerUp: 0.6 * bump(u), mouthFrownLeft: 0.3 * bump(u), mouthFrownRight: 0.3 * bump(u), mouthPucker: 0.2 * bump(u) } }),
  },
};

/** Mouth channels that speech owns; emotions are damped on these while talking. */
const MOUTH = /^(jaw|mouth|tongue)/;

/** Linear interpolation of every channel at time t (seconds). */
export function sampleTracks(tracks: Tracks, t: number, out: Weights = {}): Weights {
  const pos = Math.max(0, Math.min(tracks.frames - 1, t * tracks.fps));
  const i = Math.floor(pos);
  const f = pos - i;
  const j = Math.min(i + 1, tracks.frames - 1);
  for (const [k, arr] of Object.entries(tracks.channels)) out[k] = arr[i] + (arr[j] - arr[i]) * f;
  return out;
}

/**
 * Convert a gaze direction into the eight ARKit eye-look channels.
 * x is from the viewer's point of view: x > 0 looks towards the screen's
 * right, which is the character's own left (its left eye looks out).
 */
export function gazeWeights(x: number, y: number, out: Weights = {}): Weights {
  const screenRight = Math.max(0, x), screenLeft = Math.max(0, -x), up = Math.max(0, y), down = Math.max(0, -y);
  out.eyeLookOutLeft = screenRight; out.eyeLookInRight = screenRight;
  out.eyeLookOutRight = screenLeft; out.eyeLookInLeft = screenLeft;
  out.eyeLookUpLeft = up; out.eyeLookUpRight = up;
  out.eyeLookDownLeft = down; out.eyeLookDownRight = down;
  return out;
}

const approach = (cur: number, target: number, dt: number, tau: number) => cur + (target - cur) * (1 - Math.exp(-dt / tau));

export class Avatar {
  private emotion: Emotion = 'neutral';
  private emotionAmount = 0;
  private emotionTarget = 0;
  private emotionUntil = Infinity;
  private shownEmotion: Emotion = 'neutral';

  private speech: { tracks: Tracks; clock: () => number } | null = null;
  private gestures: { def: GestureDef; start: number }[] = [];

  private lookTarget = { x: 0, y: 0 };
  private lookUntil = Infinity;
  private followCursor = false;
  private cursor = { x: 0, y: 0 };
  private gaze = { x: 0, y: 0 };
  private saccade = { x: 0, y: 0 };
  private nextSaccade = 0;

  private nextBlink = 2;
  private blinkStart = -1;
  private doubleBlink = false;
  private time = 0;
  private head: HeadPose = { yaw: 0, pitch: 0, roll: 0 };

  /** Scales speech mouth movement; 1 = as johnny5-voice produced it. */
  lipSyncGain = 1;

  constructor(private readonly random: () => number = Math.random) {
    this.nextBlink = 1.5 + 3 * random();
  }

  get now() { return this.time; }

  setEmotion(emotion: Emotion, intensity = 0.7, duration = 0) {
    if (emotion === 'neutral') {
      this.emotionTarget = 0;
    } else {
      // Fade out the old emotion first if it is different and still visible.
      if (emotion !== this.shownEmotion && this.emotionAmount > 0.05) this.emotionAmount *= 0.5;
      this.emotion = emotion;
      this.shownEmotion = emotion;
      this.emotionTarget = Math.max(0, Math.min(1, intensity));
    }
    this.emotionUntil = duration > 0 ? this.time + duration : Infinity;
  }

  startSpeech(tracks: Tracks, clock: () => number) { this.speech = { tracks, clock }; }
  stopSpeech() { this.speech = null; }
  get speaking() { return this.speech !== null; }

  gesture(name: Gesture) { this.gestures.push({ def: GESTURE_DEFS[name], start: this.time }); }

  look(cmd: LookCommand) {
    this.followCursor = cmd.target === 'cursor';
    if (cmd.target && cmd.target !== 'cursor') this.lookTarget = { ...LOOK_POINTS[cmd.target] };
    else if (!cmd.target) this.lookTarget = { x: cmd.x ?? 0, y: cmd.y ?? 0 };
    this.lookUntil = cmd.duration && cmd.duration > 0 ? this.time + cmd.duration : Infinity;
  }
  setFollowCursor(on: boolean) { this.followCursor = on; }
  /** Blink right now, e.g. when an eye is clicked. */
  blinkNow() { this.blinkStart = -1; this.nextBlink = this.time; }
  setCursor(x: number, y: number) { this.cursor = { x, y }; }

  /** Advance by dt seconds and return the frame to render. */
  update(dt: number): Frame {
    this.time += dt;
    const t = this.time;
    const w: Weights = {};
    const add = (k: string, v: number) => (w[k] = (w[k] ?? 0) + v);

    // Speech
    let talk = 0;
    if (this.speech) {
      const st = this.speech.clock();
      if (st >= 0) {
        sampleTracks(this.speech.tracks, st, w);
        if (this.lipSyncGain !== 1) for (const k of Object.keys(w)) w[k] *= this.lipSyncGain;
        talk = Math.min(1, (w.jawOpen ?? 0) * 3);
      }
    }

    // Emotion
    if (t >= this.emotionUntil) { this.emotionTarget = 0; this.emotionUntil = Infinity; }
    this.emotionAmount = approach(this.emotionAmount, this.emotionTarget, dt, 0.25);
    if (this.emotionAmount > 0.001) {
      const damp = this.speech ? 0.45 : 1;
      for (const [k, v] of Object.entries(EMOTION_POSES[this.emotion])) {
        add(k, v * this.emotionAmount * (MOUTH.test(k) ? damp : 1));
      }
    } else if (this.emotionTarget === 0) {
      this.shownEmotion = 'neutral';
    }

    // Gestures
    const head: HeadPose = { yaw: 0, pitch: 0, roll: 0 };
    let gestureGaze: { x: number; y: number } | null = null;
    this.gestures = this.gestures.filter((g) => t - g.start < g.def.duration);
    for (const g of this.gestures) {
      const r = g.def.at((t - g.start) / g.def.duration);
      if (r.head) for (const k of ['yaw', 'pitch', 'roll'] as const) head[k] += r.head[k] ?? 0;
      if (r.weights) for (const [k, v] of Object.entries(r.weights)) add(k, v);
      if (r.gaze) gestureGaze = r.gaze;
    }

    // Gaze: explicit target, else cursor, else emotion bias; plus micro-saccades.
    if (t >= this.lookUntil) { this.lookTarget = { x: 0, y: 0 }; this.lookUntil = Infinity; }
    let target = this.followCursor && !this.speech ? this.cursor : this.lookTarget;
    const bias = EMOTION_GAZE[this.emotion];
    if (bias && this.emotionAmount > 0.05 && target.x === 0 && target.y === 0)
      target = { x: bias.x * this.emotionAmount, y: bias.y * this.emotionAmount };
    if (gestureGaze) target = { x: target.x + gestureGaze.x, y: target.y + gestureGaze.y };
    if (t >= this.nextSaccade) {
      const amp = this.speech ? 0.05 : 0.08;
      this.saccade = { x: (this.random() * 2 - 1) * amp, y: (this.random() * 2 - 1) * amp * 0.6 };
      this.nextSaccade = t + 0.4 + this.random() * 1.8;
    }
    const gx = Math.max(-1, Math.min(1, target.x + this.saccade.x));
    const gy = Math.max(-1, Math.min(1, target.y + this.saccade.y));
    // Eyes are fast (saccades), the head follows slowly and only part way.
    this.gaze.x = approach(this.gaze.x, gx, dt, 0.04);
    this.gaze.y = approach(this.gaze.y, gy, dt, 0.04);
    gazeWeights(this.gaze.x * 0.8, this.gaze.y * 0.8, w);

    // Blinks (suppressed while a wink is running on the same eye is fine: we take the max).
    if (this.blinkStart < 0 && t >= this.nextBlink) {
      this.blinkStart = t;
      this.doubleBlink = this.random() < 0.15;
    }
    if (this.blinkStart >= 0) {
      const u = (t - this.blinkStart) / 0.16;
      if (u >= 1) {
        this.blinkStart = -1;
        this.nextBlink = this.doubleBlink ? t + 0.12 : t + 2 + this.random() * 4;
        this.doubleBlink = false;
      } else {
        const b = bump(u);
        w.eyeBlinkLeft = Math.max(w.eyeBlinkLeft ?? 0, b);
        w.eyeBlinkRight = Math.max(w.eyeBlinkRight ?? 0, b);
      }
    }

    // Head: follow gaze a little, breathe, and move with the voice.
    const breath = Math.sin(t * 2 * Math.PI * 0.22);
    const sway = Math.sin(t * 2 * Math.PI * 0.07 + 1.3);
    const targetHead: HeadPose = {
      yaw: this.gaze.x * 0.28 + sway * 0.02 + head.yaw,
      pitch: this.gaze.y * 0.18 + breath * 0.012 + talk * 0.03 * Math.sin(t * 7.1) + head.pitch,
      roll: sway * 0.015 + talk * 0.02 * Math.sin(t * 4.3) + head.roll,
    };
    // Gestures must stay crisp, so only smooth the slow parts lightly.
    this.head.yaw = approach(this.head.yaw, targetHead.yaw, dt, 0.08);
    this.head.pitch = approach(this.head.pitch, targetHead.pitch, dt, 0.08);
    this.head.roll = approach(this.head.roll, targetHead.roll, dt, 0.08);

    for (const k of Object.keys(w)) w[k] = Math.max(0, Math.min(1, w[k]));
    return { weights: w, head: { ...this.head }, gaze: { ...this.gaze } };
  }
}
