import { describe, expect, it } from 'vitest';
import { CUE_OVERRIDES, SWAIN_CROW_BOUNCE, SWAIN_CROW_CURVES } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { swain } from '../src/rendering/three-mode/vfx-ltk/batch3/swain';
import { mapSkillTimeline } from '../src/rendering/three-mode/vfx-ltk/timeline';
import { flightTicksFor, withFlight } from '../src/rendering/three-mode/vfx-ltk/runtime';

// Fable 11-21: Swain's back-row crow flies as the whole crow system (smoke and red flash with the trail it carries).
// Fable 12-01: a flock of them, one crow on each of the original's curved flights, all to the primary target; every other
// cue of the exported cast stays as it was.
const TRAIL = '9ad716c2', WHOLE = '3d2697ac', HIT = '7d6cdec7';

describe('Swain back-row crows', () => {
  it('fly the whole crow system once per curve, to the primary target, each with the exported timing', () => {
    const exported = swain['swain-back']!, cues = CUE_OVERRIDES['swain-back']!;
    expect(cues.some(cue => cue.system === TRAIL)).toBe(false);
    const crows = cues.filter(cue => cue.system === WHOLE && cue.primary), bare = exported.find(cue => cue.system === TRAIL)!;
    expect(crows).toHaveLength(SWAIN_CROW_CURVES.length);
    expect(crows.map(cue => cue.curve)).toEqual(SWAIN_CROW_CURVES);
    for (const crow of crows) expect(crow).toEqual({ ...bare, system: WHOLE, primary: true, curve: crow.curve, together: 'crows' });
    expect(cues.filter(cue => cue.system !== WHOLE && cue.system !== HIT)).toEqual(exported.filter(cue => cue.system !== TRAIL && cue.system !== HIT));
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
    const crows = spawns.filter(s => s.system === WHOLE && s.curve);
    expect(crows.map(s => s.targetId)).toEqual(SWAIN_CROW_CURVES.map(() => 'p'));
    expect(crows.filter(s => s.curve).map(s => s.curve)).toEqual(SWAIN_CROW_CURVES);
  });
  it('fly on from the primary target to each nearby enemy when the flock lands; those hits land with them', () => {
    const exported = swain['swain-back']!, bare = exported.find(cue => cue.system === TRAIL)!, struck = exported.find(cue => cue.system === HIT)!;
    const r = (x: number) => Math.round(x * 1e9) / 1e9, lands = r(bare.delay + bare.travelSeconds!), bounce = { perCell: SWAIN_CROW_BOUNCE.perCell, min: SWAIN_CROW_BOUNCE.minTicks, max: SWAIN_CROW_BOUNCE.maxTicks };
    const { spawns } = mapSkillTimeline(CUE_OVERRIDES['swain-back']!, 'swain', ['p', 'a', 'b', 'c']);
    const on = spawns.filter(s => s.system === WHOLE && !s.curve);
    expect(on.map(s => [s.targetId, s.fromId, r(s.delay)])).toEqual([['a', 'p', lands], ['b', 'p', lands], ['c', 'p', lands]]);
    for (const s of on) expect(s.flightTicks).toEqual(bounce);
    const hits = spawns.filter(s => s.system === HIT);
    // The primary's hit where it was; the others' from the flock's landing, after their own flight (runtime withFlight).
    expect(hits.map(s => [s.targetId, r(s.delay), s.flightTicks ?? null])).toEqual([['p', struck.delay, null], ['a', lands, bounce], ['b', lands, bounce], ['c', lands, bounce]]);
    expect(r(struck.delay)).toBe(lands);
    // A cast on its primary target alone plays the flock and that hit, nothing more and nothing refused.
    const alone = mapSkillTimeline(CUE_OVERRIDES['swain-back']!, 'swain', ['p']);
    expect(alone.unsupported).toEqual([]);
    expect(alone.spawns.filter(s => s.system === WHOLE)).toHaveLength(SWAIN_CROW_CURVES.length);
    expect(alone.spawns.filter(s => s.system === HIT).map(s => s.targetId)).toEqual(['p']);
  });
  it('the late part stays short: one cell 0.15 s, two 0.3 s, three cells and more capped at 0.4 s', () => {
    const { perCell, minTicks, maxTicks } = SWAIN_CROW_BOUNCE;
    expect([0, 1, 2, 3, 4, 6].map(cells => flightTicksFor(cells, perCell, minTicks, maxTicks))).toEqual([2, 3, 6, 8, 8, 8]);
    const flown = (cells: number) => withFlight(CUE_OVERRIDES['swain-back']!.find(c => c.system === HIT && c.everyReceipt)!, cells).delay;
    expect(flown(6) - flown(0)).toBeCloseTo((maxTicks - minTicks) * 0.05, 9);
  });
});
