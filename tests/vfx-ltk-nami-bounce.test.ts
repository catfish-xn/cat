import { describe, expect, it } from 'vitest';
import type { DisplayCombatEvent } from '../src/presentation/combat-display';
import { createBatch1VfxEvents } from '../src/rendering/three-mode/vfx-ltk/batch1-events';
import { CUE_EXTRA_SKILLS, CUE_OVERRIDES } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { NAMI_WAVE } from '../src/rendering/three-mode/vfx-ltk/nami-bounce';
import { NAMI_WAVE as RULES_NAMI_WAVE } from '../src/simulation/cast-windup';

// Nami's wave (rules 12-01): leaves 8 ticks after her cast, hits her target at 16, bounces on every 8, each leg a launch of
// its own. Synthetic events, made-up ids and ticks.
const defs: Record<string, string> = { n: 'nami', a: 'amumu', b: 'amumu', c: 'amumu', m: 'maddie' };
const plans = (events: unknown[]) => createBatch1VfxEvents(id => defs[id]).batch(events as DisplayCombatEvent[]).flatMap(plan => plan.extra);
const leg = (ordinal: number, targetId: string, tick: number, rest: Record<string, unknown> = {}) => ({ type: 'abilityProjectileLaunched', tick, sourceId: 'n', targetId,
  arrivalTick: tick + (ordinal ? NAMI_WAVE.bounceTicks : NAMI_WAVE.firstHitTicks - NAMI_WAVE.releaseTicks), skill: 'nami-wave', ordinal, count: 3, actionSeq: 7, ...rest });

describe("Nami's bouncing wave", () => {
  it('its ticks are the rules\' own (a copy, so neither side changes alone)', () => {
    expect(NAMI_WAVE).toEqual({ ...RULES_NAMI_WAVE });
  });
  it('her cast\'s wave leaves and lands on the rules\' ticks, and splashes on her target only', () => {
    const cast = CUE_OVERRIDES.nami!.filter(cue => cue.action === 'cast');
    const wave = cast.find(cue => cue.event === 'projectile')!;
    expect(wave.delay).toBeCloseTo(NAMI_WAVE.releaseTicks / 20, 9);
    expect(wave.delay + wave.travelSeconds!).toBeCloseTo(NAMI_WAVE.firstHitTicks / 20, 9);
    const hits = cast.filter(cue => cue.event === 'hit');
    expect(hits.length).toBeGreaterThan(0);
    for (const hit of hits) { expect(hit.delay).toBeCloseTo(NAMI_WAVE.firstHitTicks / 20, 9); expect(hit.primary).toBe(true); }
  });

  it('a bounce flies her own wave from the enemy just hit to the next and splashes her own splash there as it lands', () => {
    const cast = CUE_OVERRIDES.nami!.filter(cue => cue.action === 'cast');
    const bounce = CUE_EXTRA_SKILLS['nami-bounce']!;
    expect(bounce[0]).toMatchObject({ system: cast.find(cue => cue.event === 'projectile')!.system, event: 'projectile', everyReceipt: true, fromPrimary: true, delay: 0,
      travelSeconds: NAMI_WAVE.bounceTicks / 20 });
    const hits = bounce.filter(cue => cue.event === 'hit');
    expect(hits.map(cue => cue.system)).toEqual(cast.filter(cue => cue.event === 'hit').map(cue => cue.system));
    for (const hit of hits) { expect(hit.everyReceipt).toBe(true); expect(hit.delay).toBeCloseTo(NAMI_WAVE.bounceTicks / 20, 9); }
  });

  it('plays each bounce on its launch, from where the last leg went, flying the rules\' flight; the first leg is her cast\'s', () => {
    expect(plans([leg(0, 'a', 108)])).toEqual([]);
    expect(plans([leg(0, 'a', 108), leg(1, 'b', 116), leg(2, 'c', 124)])).toEqual([
      { champion: 'nami', sourceId: 'n', targets: ['a', 'b'], action: 'passive', skill: 'nami-bounce', snapshotTargets: true, flightSeconds: expect.closeTo(0.4, 9) },
      { champion: 'nami', sourceId: 'n', targets: ['b', 'c'], action: 'passive', skill: 'nami-bounce', snapshotTargets: true, flightSeconds: expect.closeTo(0.4, 9) },
    ]);
  });

  it('keeps two casts apart, and a bounce whose first leg it never saw plays nothing', () => {
    const out = plans([leg(0, 'a', 108), leg(0, 'c', 109, { actionSeq: 8 }), leg(1, 'b', 116), leg(1, 'a', 117, { actionSeq: 8 }), leg(1, 'b', 130, { actionSeq: 9 })]);
    expect(out.map(fx => fx.targets)).toEqual([['a', 'b'], ['c', 'a']]);
    expect(plans([{ ...leg(1, 'b', 116), sourceId: 'm', skill: 'maddie-shot' }]).every(fx => fx.skill !== 'nami-bounce')).toBe(true);
  });
  it('after a clear (a new combat) a later bounce never picks up a wave from before it', () => {
    const vfx = createBatch1VfxEvents(id => defs[id]);
    const extras = (events: unknown[]) => vfx.batch(events as DisplayCombatEvent[]).flatMap(plan => plan.extra);
    expect(extras([leg(0, 'a', 108)])).toEqual([]);
    vfx.clear();
    expect(extras([leg(1, 'b', 116)])).toEqual([]);
    // Without the clear, the same bounce does play from where the first leg went.
    const fresh = createBatch1VfxEvents(id => defs[id]);
    fresh.batch([leg(0, 'a', 108)] as unknown as DisplayCombatEvent[]);
    expect(fresh.batch([leg(1, 'b', 116)] as unknown as DisplayCombatEvent[]).flatMap(plan => plan.extra).map(fx => fx.targets)).toEqual([['a', 'b']]);
  });
});
