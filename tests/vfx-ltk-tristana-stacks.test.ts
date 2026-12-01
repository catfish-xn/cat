import { describe, expect, it } from 'vitest';
import type { DisplayCombatEvent } from '../src/presentation/combat-display';
import { createBatch1VfxEvents } from '../src/rendering/three-mode/vfx-ltk/batch1-events';
import { CUE_EXTRA_SKILLS, CUE_OVERRIDES } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { createTristanaStacks, TRISTANA_SHELL_GROWTH, tristanaShellScale } from '../src/rendering/three-mode/vfx-ltk/tristana-stacks';
import { mapSkillTimeline } from '../src/rendering/three-mode/vfx-ltk/timeline';

// Tristana's stacks (12-02, 自定 growth): her skill's cannonball grows with the stacks the rules report; her level-up pulse
// when they grow; her ricochet's cannonball from the enemy it killed to the next. Synthetic events, made-up ids and ticks.
const defs: Record<string, string> = { t: 'tristana', a: 'amumu', b: 'amumu', x: 'jinx' };
const plans = (events: unknown[]) => createBatch1VfxEvents(id => defs[id]).batch(events as DisplayCombatEvent[]).flatMap(plan => plan.extra);

describe('Tristana stacks', () => {
  it('grows her skill cannonball 2% a stack, at most 1.4 times', () => {
    expect(tristanaShellScale(0)).toBe(1);
    expect(tristanaShellScale(5)).toBeCloseTo(1.1, 9);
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
  it('plays her level-up pulse when the rules grow her stacks, not on a 0-step total, not for others', () => {
    expect(plans([{ type: 'growth', tick: 5, unitId: 't', amountBps: 125, totalBps: 125 }]))
      .toEqual([{ champion: 'tristana', sourceId: 't', targets: ['t'], action: 'passive', skill: 'tristana-levelup' }]);
    expect(plans([{ type: 'growth', tick: 0, unitId: 't', amountBps: 0, totalBps: 500 }])).toEqual([]);
    expect(plans([{ type: 'growth', tick: 5, unitId: 'x', amountBps: 125, totalBps: 125 }])).toEqual([]);
  });
  it('flies the ricochet from the enemy it killed to the next on the rules\' launch, and hits on landing', () => {
    const launched = { type: 'abilityProjectileLaunched', tick: 40, sourceId: 't', targetId: 'b', fromId: 'a', arrivalTick: 46, skill: 'tristana-ricochet', ordinal: 0, actionSeq: 3, count: 1 };
    expect(plans([launched])).toEqual([{ champion: 'tristana', sourceId: 't', targets: ['a', 'b'], action: 'passive', skill: 'tristana-ricochet', snapshotTargets: true, flightSeconds: expect.closeTo(0.3, 9) }]);
    expect(plans([{ ...launched, type: 'abilityProjectileLanded', tick: 46 }]).map(fx => fx.skill)).toEqual(['tristana-ricochet-hit']);
    const { spawns } = mapSkillTimeline(CUE_EXTRA_SKILLS['tristana-ricochet']!, 't', ['a', 'b']);
    expect(spawns.map(s => [s.event, s.targetId, s.fromId])).toEqual([['projectile', 'b', 'a']]);
  });
  it('the growth only touches her skill cannonball: the ricochet and the level-up reuse her own systems', () => {
    const shell = CUE_OVERRIDES.tristana!.find(c => c.action === 'cast' && c.event === 'projectile')!;
    expect(CUE_EXTRA_SKILLS['tristana-ricochet']![0]!.system).toBe(shell.system);
    expect(CUE_OVERRIDES.tristana!.find(c => c.action === 'attack' && c.event === 'projectile')!.system).not.toBe(shell.system);
  });
});
