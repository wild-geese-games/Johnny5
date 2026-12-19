/**
 * Match ARKit channel names to a character's morph target names.
 *
 * Humanoit's rigged export names its morph targets after the ARKit poses
 * (jawOpen, mouthFunnel, ...), so the identity mapping usually works. Other
 * exporters add prefixes ("blendShape1.jawOpen", "Face_jawOpen") or change
 * case; we match those too, and a config map can override anything.
 */
export function normalize(name: string) {
  const base = name.split(/[.:|/]/).pop()!; // drop "mesh." style prefixes
  return base.replace(/^(arkit|blendshape\d*|bs|face|head|shape)_?/i, '').replace(/[_\s-]/g, '').toLowerCase();
}

export function resolveBindings(
  channels: Iterable<string>,
  morphNames: string[],
  overrides: Record<string, string> = {},
): Map<string, number> {
  const exact = new Map(morphNames.map((n, i) => [n, i] as const));
  const loose = new Map<string, number>();
  morphNames.forEach((n, i) => {
    const k = normalize(n);
    if (!loose.has(k)) loose.set(k, i);
  });
  const out = new Map<string, number>();
  for (const ch of channels) {
    const wanted = overrides[ch] ?? ch;
    const idx = exact.get(wanted) ?? loose.get(normalize(wanted));
    if (idx !== undefined) out.set(ch, idx);
  }
  return out;
}

/** Every channel Johnny 5 can drive: the 52 ARKit blendshapes. */
export const ARKIT_52 = [
  'eyeBlinkLeft', 'eyeLookDownLeft', 'eyeLookInLeft', 'eyeLookOutLeft', 'eyeLookUpLeft', 'eyeSquintLeft', 'eyeWideLeft',
  'eyeBlinkRight', 'eyeLookDownRight', 'eyeLookInRight', 'eyeLookOutRight', 'eyeLookUpRight', 'eyeSquintRight', 'eyeWideRight',
  'jawForward', 'jawLeft', 'jawRight', 'jawOpen', 'mouthClose', 'mouthFunnel', 'mouthPucker', 'mouthLeft', 'mouthRight',
  'mouthSmileLeft', 'mouthSmileRight', 'mouthFrownLeft', 'mouthFrownRight', 'mouthDimpleLeft', 'mouthDimpleRight',
  'mouthStretchLeft', 'mouthStretchRight', 'mouthRollLower', 'mouthRollUpper', 'mouthShrugLower', 'mouthShrugUpper',
  'mouthPressLeft', 'mouthPressRight', 'mouthLowerDownLeft', 'mouthLowerDownRight', 'mouthUpperUpLeft', 'mouthUpperUpRight',
  'browDownLeft', 'browDownRight', 'browInnerUp', 'browOuterUpLeft', 'browOuterUpRight', 'cheekPuff', 'cheekSquintLeft',
  'cheekSquintRight', 'noseSneerLeft', 'noseSneerRight', 'tongueOut',
] as const;

/**
 * Bone names vary by exporter: MetaHuman uses "head" and "neck_01", Mixamo
 * (Humanoit's game-ready GLB) uses "mixamorigHead", "mixamorigNeck" and
 * "Left eye". Names arrive lower-cased.
 */
export const isHeadBone = (n: string) => /(^|[^a-z])head$|mixamorig\d*:?head$/.test(n);
export const isNeckBone = (n: string) => /(^|[^a-z])neck(_?0?1)?$|mixamorig\d*:?neck$/.test(n);
export const isEyeBone = (n: string) =>
  /^(.*[^a-z])?(facial_)?((l|r|left|right)[ _]?)?eye(ball)?([ _]?(l|r|left|right))?$/.test(n) && !/(brow|lid|lash)/.test(n);
