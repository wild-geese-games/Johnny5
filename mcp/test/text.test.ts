import { describe, expect, it } from 'vitest';
import { splitForSpeech } from '../src/text.js';

describe('splitForSpeech', () => {
  it('keeps short text whole', () => {
    expect(splitForSpeech('Hello there. How are you?')).toEqual(['Hello there. How are you?']);
  });
  it('breaks long text at sentence ends with a short first piece', () => {
    const s = 'This is a sentence that has a fair few words in it. '.repeat(10);
    const parts = splitForSpeech(s, 300, 160);
    expect(parts[0].length).toBeLessThanOrEqual(160);
    expect(parts.every((p) => p.length <= 300)).toBe(true);
    expect(parts.every((p) => p.endsWith('.'))).toBe(true);
    expect(parts.join(' ').replace(/\s+/g, ' ')).toBe(s.trim().replace(/\s+/g, ' '));
  });
  it('breaks a run-on sentence at commas or spaces', () => {
    const s = 'and then, '.repeat(60);
    const parts = splitForSpeech(s, 100, 100);
    expect(parts.length).toBeGreaterThan(5);
    expect(parts.every((p) => p.length <= 101)).toBe(true);
  });
  it('ignores empty input', () => {
    expect(splitForSpeech('   ')).toEqual([]);
  });
});
