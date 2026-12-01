import { describe, expect, it } from 'vitest';
import { CUE_EXTRA_SKILLS, CUE_OVERRIDES } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { NAMI_WAVE_TICKS, namiBounces } from '../src/rendering/three-mode/vfx-ltk/nami-bounce';

// Nami's wave (rules 12-01): leaves 8 ticks after her cast, hits her target at 16, bounces on every 8. Made-up ids.
describe("Nami's bouncing wave", () => {
  it('her cast\'s wave leaves and lands on the rules\' ticks, and splashes on her target only', () => {
    const cast = CUE_OVERRIDES.nami!.filter(cue => cue.action === 'cast');
    const wave = cast.find(cue => cue.event === 'projectile')!;
    expect(wave.delay).toBeCloseTo(NAMI_WAVE_TICKS.launch / 20, 9);
    expect(wave.delay + wave.travelSeconds!).toBeCloseTo(NAMI_WAVE_TICKS.hit / 20, 9);
    const hits = cast.filter(cue => cue.event === 'hit');
    expect(hits.length).toBeGreaterThan(0);
    for (const hit of hits) { expect(hit.delay).toBeCloseTo(NAMI_WAVE_TICKS.hit / 20, 9); expect(hit.primary).toBe(true); }
  });

  it('each bounce flies from the enemy just hit to the next over one bounce, with her own wave, and splashes there with her own splash', () => {
    const wave = CUE_OVERRIDES.nami!.find(cue => cue.action === 'cast' && cue.event === 'projectile')!;
    const [bounce] = CUE_EXTRA_SKILLS['nami-bounce']!;
    expect(bounce).toMatchObject({ system: wave.system, event: 'projectile', everyReceipt: true, fromPrimary: true, delay: 0, travelSeconds: NAMI_WAVE_TICKS.bounce / 20 });
    expect(CUE_EXTRA_SKILLS['nami-bounce-hit']!.map(cue => cue.system))
      .toEqual(CUE_OVERRIDES.nami!.filter(cue => cue.action === 'cast' && cue.event === 'hit').map(cue => cue.system));
  });

  it('plans each bounce when the wave lands on the enemy before, and its splash a bounce later', () => {
    expect(namiBounces(['a'])).toEqual([]);
    expect(namiBounces(['a', 'b', 'c'])).toEqual([
      { at: 0.8, skill: 'nami-bounce', targets: ['a', 'b'] }, { at: 1.2, skill: 'nami-bounce-hit', targets: ['b'] },
      { at: 1.2, skill: 'nami-bounce', targets: ['b', 'c'] }, { at: 1.6, skill: 'nami-bounce-hit', targets: ['c'] },
    ].map(hop => ({ ...hop, at: expect.closeTo(hop.at, 9) })));
  });
});
