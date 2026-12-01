import { describe, expect, it } from 'vitest';
import { CUE_OVERRIDES, SWAIN_CROW_CURVES } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { swain } from '../src/rendering/three-mode/vfx-ltk/batch3/swain';
import { mapSkillTimeline } from '../src/rendering/three-mode/vfx-ltk/timeline';

// Fable 11-21: Swain's back-row crow flies as the whole crow system (smoke and red flash with the trail it carries).
// Fable 12-01: a flock of them, one crow on each of the original's curved flights, all to the primary target; every other
// cue of the exported cast stays as it was.
const TRAIL = '9ad716c2', WHOLE = '3d2697ac';

describe('Swain back-row crows', () => {
  it('fly the whole crow system once per curve, to the primary target, each with the exported timing', () => {
    const exported = swain['swain-back']!, cues = CUE_OVERRIDES['swain-back']!;
    expect(cues.some(cue => cue.system === TRAIL)).toBe(false);
    const crows = cues.filter(cue => cue.system === WHOLE), bare = exported.find(cue => cue.system === TRAIL)!;
    expect(crows).toHaveLength(SWAIN_CROW_CURVES.length);
    expect(crows.map(cue => cue.curve)).toEqual(SWAIN_CROW_CURVES);
    for (const crow of crows) expect(crow).toEqual({ ...bare, system: WHOLE, primary: true, curve: crow.curve, together: 'crows' });
    expect(cues.filter(cue => cue.system !== WHOLE)).toEqual(exported.filter(cue => cue.system !== TRAIL));
    expect(cues.length).toBeLessThanOrEqual(12);
  });
  it('fan out: no two curves alike, some leaving to each side', () => {
    expect(SWAIN_CROW_CURVES.length).toBeGreaterThan(1);
    expect(new Set(SWAIN_CROW_CURVES.map(c => JSON.stringify(c))).size).toBe(SWAIN_CROW_CURVES.length);
    expect(SWAIN_CROW_CURVES.some(c => c.control1[0] < 0) && SWAIN_CROW_CURVES.some(c => c.control1[0] > 0)).toBe(true);
    // Level flights: the curves bend sideways, never up or down.
    for (const c of SWAIN_CROW_CURVES) expect([c.control1[1], c.control2[1]]).toEqual([0, 0]);
  });
  it('a cast on four targets sends every crow to the primary, each on its own curve', () => {
    const { spawns, unsupported } = mapSkillTimeline(CUE_OVERRIDES['swain-back']!, 'swain', ['p', 'a', 'b', 'c']);
    expect(unsupported).toEqual([]);
    const crows = spawns.filter(s => s.system === WHOLE);
    expect(crows.map(s => s.targetId)).toEqual(SWAIN_CROW_CURVES.map(() => 'p'));
    expect(crows.map(s => s.curve)).toEqual(SWAIN_CROW_CURVES);
  });
});
