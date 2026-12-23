import { describe, expect, it } from 'vitest';
import { outdatedPasses, shouldRefresh } from './outdated';

describe('refreshing old reviews', () => {
  it('finds passes made by another version', () => {
    const passes = [{ id: 'engine', version: 2 }, { id: 'phase', version: 1 }];
    expect(outdatedPasses(passes, [{ passId: 'engine', passVersion: 1 }, { passId: 'phase', passVersion: 1 }, { passId: 'gone', passVersion: 9 }])).toEqual(['engine']);
  });
  it('never replaces a review with a shallower one', () => {
    const by = (analysedWith: string) => ({ analysedAt: 1, analysedWith });
    expect(shouldRefresh(by('balanced'), ['engine'], 'fast')).toBe(false);
    expect(shouldRefresh(by('balanced'), ['engine'], 'balanced')).toBe(true);
    expect(shouldRefresh(by('fast'), ['engine'], 'balanced')).toBe(true);
    // With the engine's results still good, only the same preset can reuse them.
    expect(shouldRefresh(by('fast'), ['explain'], 'balanced')).toBe(false);
    expect(shouldRefresh(by('fast'), ['explain'], 'fast')).toBe(true);
    expect(shouldRefresh(by('fast'), [], 'fast')).toBe(false);
    expect(shouldRefresh({}, ['engine'], 'deep')).toBe(false);
  });
});
