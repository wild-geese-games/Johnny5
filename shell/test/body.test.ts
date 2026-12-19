import { describe, expect, it } from 'vitest';
import { bodyPart, boneKey, framingView, retargetTracks, springAtRest, stepSpring } from '../src/renderer/renderers/body';

describe('framing', () => {
  const base = { height: 1.75, floorY: 0, headY: 1.6 };
  it('keeps the original face framing', () => {
    const v = framingView({ ...base, framing: 'face' });
    expect(v.span).toBeCloseTo(0.45, 2);
    expect(v.targetY).toBeCloseTo(1.6 - 0.45 * 0.04, 3);
  });
  it('shows more of the body at each step', () => {
    const spans = (['face', 'bust', 'half', 'full'] as const).map((framing) => framingView({ ...base, framing }).span);
    for (let i = 1; i < spans.length; i++) expect(spans[i]).toBeGreaterThan(spans[i - 1]);
  });
  it('fits the whole body when full', () => {
    const v = framingView({ ...base, framing: 'full' });
    expect(v.targetY - v.span / 2).toBeLessThan(0);
    expect(v.targetY + v.span / 2).toBeGreaterThan(1.75);
  });
});

describe('bones', () => {
  it('normalises Mixamo names from GLB and FBX', () => {
    expect(boneKey('mixamorig:LeftArm')).toBe('leftarm');
    expect(boneKey('mixamorigLeftArm')).toBe('leftarm');
    expect(boneKey('mixamorig1:LeftArm')).toBe('leftarm');
  });
  it('knows body parts', () => {
    expect(bodyPart('mixamorigLeftForeArm')).toBe('arm');
    expect(bodyPart('mixamorigRightHandIndex2')).toBe('hand');
    expect(bodyPart('mixamorigLeftEye')).toBe('eye');
    expect(bodyPart('mixamorigHead')).toBe('head');
    expect(bodyPart('mixamorigSpine1')).toBe('spine');
    expect(bodyPart('mixamorigLeftUpLeg')).toBe('leg');
  });
});

describe('animation retargeting', () => {
  it('keeps rotations of known bones and renames them to ours', () => {
    const tracks = [
      { name: 'mixamorigLeftArm.quaternion' },
      { name: 'mixamorigHips.position' },
      { name: 'mixamorigTail.quaternion' },
      { name: 'mixamorigHead.scale' },
    ];
    const out = retargetTracks(tracks, ['mixamorig:LeftArm', 'mixamorig:Hips', 'mixamorig:Head']);
    expect(out.map((t) => t.name)).toEqual(['mixamorig:LeftArm.quaternion']);
  });
});

describe('poke spring', () => {
  it('swings out and settles back', () => {
    let s = { angle: 0, velocity: 3 };
    let peak = 0;
    for (let i = 0; i < 300; i++) {
      s = stepSpring(s, 1 / 60);
      peak = Math.max(peak, Math.abs(s.angle));
    }
    expect(peak).toBeGreaterThan(0.2);
    expect(peak).toBeLessThan(0.6);
    expect(springAtRest(s)).toBe(true);
  });
  it('stays stable at low frame rates', () => {
    const s = stepSpring({ angle: 0, velocity: 3 }, 0.1);
    expect(Math.abs(s.angle)).toBeLessThan(1);
  });
});

describe('wider framings', () => {
  it('keep the top of the head in view', () => {
    for (const framing of ['bust', 'half', 'full'] as const) {
      const v = framingView({ framing, height: 1.75, floorY: 0, headY: 1.55 });
      expect(v.targetY + v.span / 2).toBeGreaterThan(1.75);
    }
  });
});
