import { describe, expect, it } from 'vitest';
import type { DisplayCombatEvent } from '../src/presentation/combat-display';
import { createBatch1VfxEvents } from '../src/rendering/three-mode/vfx-ltk/batch1-events';
import { CUE_EXTRA_SKILLS, CUE_OVERRIDES } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';

// Zoe's star flies hop by hop as the rules launch it ('zoe-star', one abilityProjectileLaunched per hop).
const definitions: Record<string, string> = { zoe: 'zoe', a: 'amumu', b: 'amumu', c: 'amumu' };
const launch = (tick: number, targetId: string, arrivalTick: number, ordinal: number, actionSeq = 7, count = 5) =>
  ({ type: 'abilityProjectileLaunched', tick, eventSeq: tick * 100 + actionSeq * 10 + ordinal, sourceId: 'zoe', targetId, arrivalTick, skill: 'zoe-star', ordinal, actionSeq, count } as unknown as DisplayCombatEvent);
const extras = (events: DisplayCombatEvent[]) => {
  const plans = createBatch1VfxEvents(id => definitions[id]).batch(events);
  return plans.flatMap(plan => plan.extra);
};

describe('Zoe: her star flies hop by hop from the rules\' launches', () => {
  it('the first hop leaves her hand for her target; each later hop leaves the enemy the last one struck; each hit lands on arrival', () => {
    const all = extras([launch(13, 'a', 18, 0), launch(18, 'b', 24, 1), launch(24, 'a', 34, 2), launch(34, 'c', 40, 3), launch(40, 'a', 50, 4)]);
    expect(all.filter(e => e.skill !== 'zoe-star-hit').map(e => [e.skill, e.targets, e.flightSeconds])).toEqual([
      ['zoe-star-first', ['a'], 0.25],
      ['zoe-star-hop', ['a', 'b'], 0.3],
      ['zoe-star-hop', ['b', 'a'], 0.5],
      ['zoe-star-hop', ['a', 'c'], 0.3],
      ['zoe-star-hop', ['c', 'a'], 0.5],
    ]);
    expect(all.filter(e => e.skill === 'zoe-star-hit').map(e => [e.targets, e.delay, e.snapshotTargets])).toEqual([
      [['a'], 0.25, true], [['b'], 0.3, true], [['a'], 0.5, true], [['c'], 0.3, true], [['a'], 0.5, true],
    ]);
    expect(all.every(e => e.champion === 'zoe' && e.sourceId === 'zoe' && e.action === 'passive')).toBe(true);
  });
  it('keeps each cast\'s hops apart, and plays nothing for another unit\'s launch or another skill', () => {
    const all = extras([launch(13, 'a', 18, 0, 7), launch(13, 'c', 18, 0, 8), launch(18, 'b', 24, 1, 7), launch(18, 'a', 24, 1, 8)]);
    expect(all.filter(e => e.skill === 'zoe-star-hop').map(e => e.targets)).toEqual([['a', 'b'], ['c', 'a']]);
    const other = { ...launch(13, 'a', 18, 0), skill: 'mel-bolt' } as unknown as DisplayCombatEvent;
    const notZoe = { ...launch(13, 'a', 18, 0), sourceId: 'a' } as unknown as DisplayCombatEvent;
    expect(extras([other, notZoe])).toEqual([]);
  });
  it('her cast keeps only its hand flash; the star and its hit are the hop skills', () => {
    expect(CUE_OVERRIDES.zoe!.filter(c => c.action === 'cast').map(c => c.system)).toEqual(['8de271f2']);
    expect(CUE_EXTRA_SKILLS['zoe-star-first']!.map(c => [c.system, c.event, c.fromPrimary ?? false])).toEqual([['9ea5538e', 'projectile', false]]);
    expect(CUE_EXTRA_SKILLS['zoe-star-hop']!.map(c => [c.system, c.event, c.fromPrimary, c.others])).toEqual([['9ea5538e', 'projectile', true, true]]);
    expect(CUE_EXTRA_SKILLS['zoe-star-hit']!.map(c => [c.system, c.event, c.delay])).toEqual([['0d265d98', 'hit', 0]]);
  });
});
