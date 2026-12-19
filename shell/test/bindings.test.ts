import { describe, expect, it } from 'vitest';
import { normalize, resolveBindings } from '../src/renderer/renderers/bindings';

describe('morph bindings', () => {
  it('matches exact ARKit names, as in a Humanoit export', () => {
    const b = resolveBindings(['jawOpen', 'mouthFunnel', 'tongueOut'], ['jawOpen', 'mouthFunnel', 'eyeBlinkLeft']);
    expect([...b]).toEqual([['jawOpen', 0], ['mouthFunnel', 1]]);
  });
  it('matches prefixed and differently cased names', () => {
    expect(normalize('blendShape1.JawOpen')).toBe('jawopen');
    expect(normalize('ARKit_mouth_Smile_Left')).toBe('mouthsmileleft');
    const b = resolveBindings(['jawOpen', 'mouthSmileLeft'], ['Face_JawOpen', 'blendShape1.mouthSmile_Left']);
    expect(b.get('jawOpen')).toBe(0);
    expect(b.get('mouthSmileLeft')).toBe(1);
  });
  it('uses config overrides first', () => {
    const b = resolveBindings(['jawOpen'], ['jawOpen', 'CTRL_jaw_open'], { jawOpen: 'CTRL_jaw_open' });
    expect(b.get('jawOpen')).toBe(1);
  });
});
