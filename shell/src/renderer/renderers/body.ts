/**
 * Body helpers for the GLB renderer that need no WebGL: camera framing,
 * what part of the body a bone is, animation retargeting and the spring
 * that makes a poked limb swing and settle.
 */

export const FRAMINGS = ['face', 'bust', 'half', 'full'] as const;
export type Framing = (typeof FRAMINGS)[number];

export const FRAMING_LABELS: Record<Framing, string> = {
  face: 'Face',
  bust: 'Head and shoulders',
  half: 'Half body',
  full: 'Full body',
};

/** Avatar window size for each framing, in screen points. */
export const FRAMING_WINDOW: Record<Framing, { width: number; height: number }> = {
  face: { width: 420, height: 520 },
  bust: { width: 460, height: 600 },
  half: { width: 460, height: 800 },
  full: { width: 440, height: 980 },
};

export interface FrameInput {
  framing: Framing;
  /** Character height (top of head to feet) in metres. */
  height: number;
  /** Lowest point of the character. */
  floorY: number;
  /** Head bone height, if found. */
  headY: number | null;
}

/**
 * Where the camera looks (height) and how much it shows (vertical span),
 * for a character standing on floorY. Face framing matches the original.
 */
export function framingView({ framing, height, floorY, headY }: FrameInput): { targetY: number; span: number } {
  const head = headY ?? floorY + height * 0.87;
  switch (framing) {
    case 'face': {
      const span = Math.max(0.45, height / 4.2);
      return { targetY: head - span * 0.04, span };
    }
    // Wider framings hang from the top of the head (not the head bone, which
    // sits at the base of the skull), with a little headroom.
    case 'bust':
      return { targetY: floorY + height - height * 0.15, span: height * 0.36 };
    case 'half':
      return { targetY: floorY + height - height * 0.28, span: height * 0.62 };
    case 'full':
    default:
      return { targetY: floorY + height * 0.5, span: height * 1.08 };
  }
}

export type BodyPart = 'head' | 'neck' | 'eye' | 'arm' | 'hand' | 'spine' | 'leg' | 'other';

/** Bone names are compared lower-case with any "mixamorig:" style prefix removed. */
export function boneKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/^.*mixamorig\d*[:_]?/, '')
    .replace(/[^a-z0-9]/g, '');
}

export function bodyPart(name: string): BodyPart {
  const k = boneKey(name);
  if (/eye/.test(k) && !/brow|lid|lash/.test(k)) return 'eye';
  if (/head/.test(k)) return 'head';
  if (/neck/.test(k)) return 'neck';
  if (/hand|thumb|index|middle|ring|pinky/.test(k)) return 'hand';
  if (/shoulder|arm|clavicle/.test(k)) return 'arm';
  if (/spine|hips|pelvis|chest/.test(k)) return 'spine';
  if (/leg|thigh|calf|foot|toe/.test(k)) return 'leg';
  return 'other';
}

/** How hard a poke swings each part (radians per second of initial spin). */
export const POKE_STRENGTH: Record<BodyPart, number> = {
  arm: 3.6,
  hand: 3.6,
  spine: 0.8,
  leg: 1.2,
  neck: 0,
  head: 0,
  eye: 0,
  other: 1.5,
};

/** A damped spring on an angle: kicked by a poke, it swings and settles. */
export interface Spring { angle: number; velocity: number }

export function stepSpring(s: Spring, dt: number, stiffness = 40, damping = 5): Spring {
  // Semi-implicit Euler in small steps stays stable at low frame rates.
  let { angle, velocity } = s;
  const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    velocity += (-stiffness * angle - damping * velocity) * h;
    angle += velocity * h;
  }
  return { angle, velocity };
}

export const springAtRest = (s: Spring) => Math.abs(s.angle) < 1e-4 && Math.abs(s.velocity) < 1e-3;

/**
 * Maps an animation's track names onto the character's bones. Mixamo files
 * name bones "mixamorig:LeftArm", the GLB export "mixamorigLeftArm"; both
 * become "leftarm". Only rotations are kept: positions are in the source
 * file's units and would move the character off its spot.
 */
export function retargetTracks<T extends { name: string }>(tracks: T[], boneNames: string[]): T[] {
  const byKey = new Map(boneNames.map((n) => [boneKey(n), n]));
  const out: T[] = [];
  for (const t of tracks) {
    const dot = t.name.lastIndexOf('.');
    if (dot < 0) continue;
    const node = t.name.slice(0, dot);
    const prop = t.name.slice(dot + 1);
    if (prop !== 'quaternion') continue;
    const bone = byKey.get(boneKey(node));
    if (!bone) continue;
    t.name = `${bone}.${prop}`;
    out.push(t);
  }
  return out;
}
