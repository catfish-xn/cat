import { describe, expect, it } from 'vitest';
import type { DisplayCombatEvent } from '../src/presentation/combat-display';
import { createBatch1VfxEvents, playBatch1Visual } from '../src/rendering/three-mode/vfx-ltk/batch1-events';
import { CUE_EXTRA_SKILLS, CUE_OVERRIDES, TRISTANA_RICOCHET_FLIGHT } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { createTristanaStacks, TRISTANA_SHELL_GROWTH, tristanaShellScale } from '../src/rendering/three-mode/vfx-ltk/tristana-stacks';
import { mapSkillTimeline } from '../src/rendering/three-mode/vfx-ltk/timeline';

// Tristana's stacks (12-02, 自定 growth): her skill's cannonball and its blast grow with the stacks the rules report; no
// level-up pulse; her ricochet's cannonball from the enemy it killed to the next. Synthetic events, made-up ids and ticks.
const defs: Record<string, string> = { t: 'tristana', a: 'amumu', b: 'amumu', x: 'jinx' };
const plans = (events: unknown[]) => createBatch1VfxEvents(id => defs[id]).batch(events as DisplayCombatEvent[]).flatMap(plan => plan.extra);

describe('Tristana stacks', () => {
  it('grows her skill cannonball with her stacks, plainly by ten or so, at most 1.5 times', () => {
    expect(tristanaShellScale(0)).toBe(1);
    expect(tristanaShellScale(5)).toBeCloseTo(1.25, 9);
    expect(tristanaShellScale(10)).toBeCloseTo(TRISTANA_SHELL_GROWTH.most, 9);
    expect(tristanaShellScale(100)).toBe(TRISTANA_SHELL_GROWTH.most);
  });
  it('reads her stacks from the rules\' growth totals, not by counting; a start-of-fight total with no step keeps the last step', () => {
    const s = createTristanaStacks();
    expect(s.stacks('t')).toBe(0);
    s.growth('t', 125, 375); expect(s.stacks('t')).toBe(3);
    s.growth('t', 0, 1000); expect(s.stacks('t')).toBe(8); // the total she brings into the next fight
    s.growth('h', 250, 500); expect(s.stacks('h')).toBe(2); // a larger step (Hyper Roll)
    s.clear(); expect(s.stacks('t')).toBe(0);
  });
  it('her cannonball only grows with her stacks, and stays at the cap past it (自定 cap)', () => {
    const sizes = Array.from({ length: 41 }, (_, k) => tristanaShellScale(k));
    for (let k = 1; k < sizes.length; k++) expect(sizes[k]).toBeGreaterThanOrEqual(sizes[k - 1]!);
    const capped = sizes.findIndex(size => size === TRISTANA_SHELL_GROWTH.most);
    expect(capped).toBeGreaterThan(0);
    expect(new Set(sizes.slice(capped))).toEqual(new Set([TRISTANA_SHELL_GROWTH.most]));
  });
  it('within a fight her count never goes down; a new fight starts again from the rules\' total', () => {
    const s = createTristanaStacks();
    s.growth('t', 125, 1000); expect(s.stacks('t')).toBe(8);
    s.growth('t', 250, 1000); expect(s.stacks('t')).toBe(8); // reads 4 with the larger step: kept at 8
    s.growth('t', 0, 0); expect(s.stacks('t')).toBe(8);
    s.clear(); s.growth('t', 0, 500); expect(s.stacks('t')).toBe(4); // the plain step again
  });
  it('plays no level-up pulse when her stacks grow (its use is not known)', () => {
    expect(plans([{ type: 'growth', tick: 5, unitId: 't', amountBps: 125, totalBps: 125 }])).toEqual([]);
    expect(CUE_EXTRA_SKILLS['tristana-levelup']).toBeUndefined();
  });
  it('shoots the ricochet from the enemy it killed to the next on the rules\' launch: a quick shot and its blast as it lands', () => {
    const launched = { type: 'abilityProjectileLaunched', tick: 40, sourceId: 't', targetId: 'b', fromId: 'a', arrivalTick: 40, skill: 'tristana-ricochet', ordinal: 0, actionSeq: 3, count: 1 };
    expect(plans([launched])).toEqual([{ champion: 'tristana', sourceId: 't', targets: ['a', 'b'], action: 'passive', skill: 'tristana-ricochet', snapshotTargets: true }]);
    expect(plans([{ ...launched, fromId: undefined }])).toEqual([]);
    const { spawns } = mapSkillTimeline(CUE_EXTRA_SKILLS['tristana-ricochet']!, 't', ['a', 'b']);
    expect(spawns.map(s => [s.event, s.targetId, s.fromId ?? null, s.delay])).toEqual([
      ['projectile', 'b', 'a', 0], ['hit', 'b', null, TRISTANA_RICOCHET_FLIGHT], ['hit', 'b', null, TRISTANA_RICOCHET_FLIGHT]]);
    expect(CUE_EXTRA_SKILLS['tristana-ricochet']![0]!.travelSeconds).toBe(TRISTANA_RICOCHET_FLIGHT);
    // Quick enough that its blast and the kill's damage number read as one moment.
    expect(TRISTANA_RICOCHET_FLIGHT).toBeLessThanOrEqual(0.2);
    // Its blast is her skill's own.
    expect(CUE_EXTRA_SKILLS['tristana-ricochet']!.filter(c => c.event === 'hit').map(c => c.system))
      .toEqual(CUE_OVERRIDES.tristana!.filter(c => c.action === 'cast' && c.event === 'hit').map(c => c.system));
  });
  it('passes a grown ricochet on to the play: its cannonball and blast drawn at her stacks\' size', () => {
    const calls: unknown[] = [];
    const ltk = { play: (...args: unknown[]) => { calls.push(args[4]); return true; }, playing: () => false };
    playBatch1Visual(ltk, { champion: 'tristana', sourceId: 't', targets: ['a', 'b'], action: 'passive', skill: 'tristana-ricochet', projectileScale: 1.5 });
    playBatch1Visual(ltk, { champion: 'tristana', sourceId: 't', targets: ['a', 'b'], action: 'passive', skill: 'tristana-ricochet' });
    expect(calls[0]).toMatchObject({ skill: 'tristana-ricochet', projectileScale: 1.5 });
    expect(calls[1]).not.toHaveProperty('projectileScale');
  });
  it('the growth only touches her skill cannonball and its blast; the ricochet reuses her own cannonball', () => {
    const shell = CUE_OVERRIDES.tristana!.find(c => c.action === 'cast' && c.event === 'projectile')!;
    expect(CUE_EXTRA_SKILLS['tristana-ricochet']![0]!.system).toBe(shell.system);
    expect(CUE_OVERRIDES.tristana!.find(c => c.action === 'attack' && c.event === 'projectile')!.system).not.toBe(shell.system);
  });
});
