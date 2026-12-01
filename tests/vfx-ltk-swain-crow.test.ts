import { describe, expect, it, vi } from 'vitest';
import { CUE_EXTRA_SKILLS, CUE_OVERRIDES, SWAIN_CROW_CURVES } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { swain } from '../src/rendering/three-mode/vfx-ltk/batch3/swain';
import { createBatch2VfxBridge } from '../src/rendering/three-mode/vfx-ltk/batch2-bridge';
import { mapSkillTimeline } from '../src/rendering/three-mode/vfx-ltk/timeline';
import type { LtkPlayOptions } from '../src/rendering/three-mode/vfx-ltk/runtime';

// Swain's back-row crows (Fable 11-21, 12-01): the whole crow system, a flock of them on the original's curved flights to his
// target, then one onward crow from his target to each nearby enemy, all drawn from the rules' crows (abilityProjectileLaunched
// / Landed 'swain-crow' and 'swain-crow-onward'), each hit as its crow lands. His cast itself plays only its own effect.
const TRAIL = '9ad716c2', WHOLE = '3d2697ac', HIT = '7d6cdec7';
function bridge() {
  const play = vi.fn((_c: string, _s: string, _t: readonly string[], _a: string, _o: LtkPlayOptions) => true);
  const host = { unit: (_id: string) => ({ definitionId: 'swain', form: 'back', alive: true, starLevel: 2 }), board: () => null, play };
  return { bridge: createBatch2VfxBridge(host as never), play };
}
const launched = (skill: string, targetId: string, tick: number, arrivalTick: number, ordinal: number) =>
  ({ type: 'abilityProjectileLaunched', tick, sourceId: 'sw', targetId, arrivalTick, skill, ordinal, actionSeq: 9, count: 4 }) as never;
const landed = (skill: string, targetId: string, tick: number, ordinal: number, hit = true) =>
  ({ type: 'abilityProjectileLanded', tick, sourceId: 'sw', targetId, skill, ordinal, actionSeq: 9, count: 4, hit }) as never;

describe("Swain's back-row crows", () => {
  it('his cast plays its own effect only: no crow and no hit of its own', () => {
    const exported = swain['swain-back']!, cues = CUE_OVERRIDES['swain-back']!;
    expect(cues).toEqual(exported.filter(c => c.system !== TRAIL && c.system !== HIT));
    expect(cues.length).toBeGreaterThan(0);
  });
  it('the flock: the whole crow system once per curve, starting together, to the one target it is played at', () => {
    const flock = CUE_EXTRA_SKILLS['swain-crow']!;
    expect(flock.map(c => c.curve)).toEqual(SWAIN_CROW_CURVES);
    for (const c of flock) expect(c).toMatchObject({ system: WHOLE, event: 'projectile', together: 'crows', delay: 0 });
    const { spawns, unsupported } = mapSkillTimeline(flock, 'sw', ['p']);
    expect(unsupported).toEqual([]);
    expect(spawns.map(s => s.targetId)).toEqual(SWAIN_CROW_CURVES.map(() => 'p'));
  });
  it('the curves fan out: none alike, some to each side, all level', () => {
    expect(new Set(SWAIN_CROW_CURVES.map(c => JSON.stringify(c))).size).toBe(SWAIN_CROW_CURVES.length);
    expect(SWAIN_CROW_CURVES.some(c => c.control1[0] < 0) && SWAIN_CROW_CURVES.some(c => c.control1[0] > 0)).toBe(true);
    for (const c of SWAIN_CROW_CURVES) expect([c.control1[1], c.control2[1]]).toEqual([0, 0]);
  });
  it('an onward crow flies from his target to its own enemy', () => {
    const { spawns, unsupported } = mapSkillTimeline(CUE_EXTRA_SKILLS['swain-crow-onward']!, 'sw', ['p', 'x']);
    expect(unsupported).toEqual([]);
    expect(spawns.map(s => [s.system, s.targetId, s.fromId])).toEqual([[WHOLE, 'x', 'p']]);
  });
  it("plays from the rules' crows: the flock and each onward crow on their launch with the rules' flight, each hit as it lands", () => {
    const { bridge: b, play } = bridge();
    b.event(launched('swain-crow', 'p', 104, 112, 0), true);
    b.event(launched('swain-crow-onward', 'x', 112, 118, 1), true);
    b.event(landed('swain-crow', 'p', 112, 0), true);
    b.event(landed('swain-crow-onward', 'x', 118, 1), true);
    b.event(landed('swain-crow-onward', 'y', 120, 2, false), true);
    expect(play.mock.calls.map(c => [c[2], c[4].skill])).toEqual([[['p'], 'swain-crow'], [['p', 'x'], 'swain-crow-onward'], [['p'], 'swain-crow-hit'], [['x'], 'swain-crow-hit']]);
    expect(play.mock.calls[0]![4].flightSeconds).toBeCloseTo(8 * 0.05, 9);
    expect(play.mock.calls[1]![4].flightSeconds).toBeCloseTo(6 * 0.05, 9);
    expect(play.mock.calls[0]![4].outlivesSource).toBe(true);
  });
  it('catch-up plays nothing but still learns his target; an onward crow of an unknown cast is not drawn, its hit still is', () => {
    const { bridge: b, play } = bridge();
    b.event(launched('swain-crow', 'p', 104, 112, 0), false);
    expect(play).not.toHaveBeenCalled();
    b.event(launched('swain-crow-onward', 'x', 112, 118, 1), true);
    expect(play.mock.calls.map(c => c[2])).toEqual([['p', 'x']]);
    const other = bridge();
    other.bridge.event(launched('swain-crow-onward', 'x', 112, 118, 1), true);
    other.bridge.event(landed('swain-crow-onward', 'x', 118, 1), true);
    expect(other.play.mock.calls.map(c => c[4].skill)).toEqual(['swain-crow-hit']);
  });
});
