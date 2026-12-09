import { describe, expect, it } from 'vitest';
import { attackPlayOptions, pacedAttackRelease } from '../src/rendering/three-mode/vfx-ltk/attack-landing';
import { releaseCueDelay } from '../src/rendering/three-mode/vfx-ltk/runtime';

// 12-09: a melee swing whose clip is longer than 0.9 of the attack interval plays sped up to fit it; its cues, which count
// from the clip at 1×, now come as much sooner, so the hit spark lands on the blow instead of after it.
const clips: Record<string, number> = { swing: 2, short: 0.9 };
const seconds = (name: string) => clips[name];

describe('attack cues follow a swing sped up to fit the interval (pacedAttackRelease)', () => {
  it('a swing played in 1.2 s of a 2 s clip brings every cue 1.2 / 2 as early', () => {
    const release = pacedAttackRelease({ clips: ['swing'], durationSeconds: 1.2 }, seconds, undefined)!;
    expect(release).toEqual({ atSeconds: 1.2, clipSeconds: 2, tailSpeed: 2 / 1.2, paced: true });
    for (const [event, delay] of [['hit', 0.333], ['cast-start', 0.3], ['hit', 0], ['cast-start', 1.5]] as const)
      expect(releaseCueDelay({ event, delay }, release)).toBeCloseTo(delay * 0.6, 9);
  });
  it('a hit cue set after the clip\'s end only moves with it; others keep the sped-up pace', () => {
    const release = pacedAttackRelease({ clips: ['swing'], durationSeconds: 1 }, seconds, undefined)!;
    expect(releaseCueDelay({ event: 'hit', delay: 2.5 }, release)).toBeCloseTo(1.5, 9);
    expect(releaseCueDelay({ event: 'cast-start', delay: 2.5 }, release)).toBeCloseTo(1.25, 9);
  });
  it('leaves alone a swing at 1×, one the rules land (ranged), one the mixer retimed itself or holds, a sequence, and an unknown clip', () => {
    expect(pacedAttackRelease({ clips: ['short'], durationSeconds: 0.9 }, seconds, undefined)).toBeUndefined();
    expect(pacedAttackRelease({ clips: ['swing'], durationSeconds: 1.2 }, seconds, { seconds: 0.3 })).toBeUndefined();
    expect(pacedAttackRelease({ clips: ['swing'], durationSeconds: 1.2, release: { atSeconds: 0.3, headSpeed: 1, tailSpeed: 2 } }, seconds, undefined)).toBeUndefined();
    expect(pacedAttackRelease({ clips: ['swing'], durationSeconds: 1.2, startSeconds: 0.2 }, seconds, undefined)).toBeUndefined();
    expect(pacedAttackRelease({ clips: ['swing', 'short'], durationSeconds: 1.2 }, seconds, undefined)).toBeUndefined();
    expect(pacedAttackRelease({ clips: ['swing'], durationSeconds: 1.2, holdSeconds: 1 }, seconds, undefined)).toBeUndefined();
    expect(pacedAttackRelease({ clips: ['other'], durationSeconds: 1.2 }, seconds, undefined)).toBeUndefined();
    expect(pacedAttackRelease(undefined, seconds, undefined)).toBeUndefined();
  });
  it('reaches the attack\'s play options', () => {
    const release = pacedAttackRelease({ clips: ['swing'], durationSeconds: 1.2 }, seconds, undefined);
    expect(attackPlayOptions(undefined, release, undefined, false)).toEqual({ variant: undefined, release });
  });
});
