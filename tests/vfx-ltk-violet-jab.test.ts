import { describe, expect, it } from 'vitest';
import type { DisplayCombatEvent } from '../src/presentation/combat-display';
import { createBatch2VfxBridge } from '../src/rendering/three-mode/vfx-ltk/batch2-bridge';
import { CUE_EXTRA_SKILLS, VIOLET_JABS } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { VIOLET_JAB_TICKS } from '../src/simulation/cast-windup';
import { realUnits, runRealCombat } from '../dev/castcmp/real-combat';

// Violet's pink hit on her target as each jab of her cast lands (the rules' jab packets), besides the one her uppercut plays.
type Played = { skill: string; targets: readonly string[]; snapshot: boolean };
function harness() {
  const played: Played[] = [];
  const bridge = createBatch2VfxBridge({
    unit: id => ({ definitionId: id === 'v' ? 'violet' : 'amumu', form: 'front', starLevel: 1, alive: true }),
    board: () => null,
    play: (_c, _s, targets, _a, context) => { played.push({ skill: context.skill!, targets, snapshot: !!context.snapshotTargets }); return true; },
  });
  return { bridge, played };
}
const cast = (tick: number) => ({ type: 'cast', sourceId: 'v', eventSeq: tick, tick, actionSeq: tick, completed: true, actualManaSpent: 65,
  refundedMana: 0, targetIds: ['f'], completionCell: { col: 2, row: 5 } }) as unknown as DisplayCombatEvent;
const packet = (tick: number, extra: Record<string, unknown> = {}) => ({ type: 'packetDamage', tick, eventSeq: tick, sourceId: 'v', targetId: 'f',
  damageType: 'physical', sourceKind: 'ability', definitionId: 'violet-ability', delivery: 'ability-direct', hit: true, hpDamage: 30, ...extra }) as unknown as DisplayCombatEvent;

describe("Violet's jab hits", () => {
  it('mirror the rules\' jab count, and play her own pink hit on the target', () => {
    expect(VIOLET_JABS).toBe(VIOLET_JAB_TICKS.length);
    expect(CUE_EXTRA_SKILLS['violet-jab']).toEqual([expect.objectContaining({ system: '31193cf8', event: 'hit', delay: 0 })]);
  });
  it('one per jab packet of each cast, never on the uppercut, an attack or a missed jab', () => {
    const { bridge, played } = harness();
    const events = [cast(70), packet(71), packet(75), packet(91), packet(95, { sourceKind: 'attack', delivery: 'basic-attack' }),
      cast(150), packet(151, { hit: false }), packet(155), packet(171)];
    for (const event of events) bridge.event(event, true);
    expect(played.map(p => [p.skill, ...p.targets])).toEqual([['violet-jab', 'f'], ['violet-jab', 'f'], ['violet-jab', 'f']]);
    expect(played.every(p => p.snapshot)).toBe(true);
  });
  it('counts jabs in catch-up without drawing them, and nothing before her first cast', () => {
    const { bridge, played } = harness();
    bridge.event(packet(10), true);
    bridge.event(cast(70), false); bridge.event(packet(71), false); bridge.event(packet(75), true); bridge.event(packet(91), true);
    expect(played.map(p => p.skill)).toEqual(['violet-jab']);
    bridge.clear(); bridge.event(packet(171), true);
    expect(played).toHaveLength(1);
  });
  it('the real rules: her cast\'s two jab packets come before the uppercut, each drawing one hit', () => {
    const units = realUnits({ unit: 'violet', star: 1, form: null, foe: 'amumu', dist: 1, nfoes: 2, foestar: 2 } as never);
    const { bridge, played } = harness();
    const ids = new Map([['me', 'v']]), at: number[] = [];
    runRealCombat(units, 30, (_state, shown) => { for (const e of shown as DisplayCombatEvent[]) {
      const event = { ...e, ...('sourceId' in e ? { sourceId: ids.get(e.sourceId as string) ?? e.sourceId } : {}) } as DisplayCombatEvent;
      const before = played.length; bridge.event(event, true); if (played.length > before) at.push((e as { tick: number }).tick);
    } });
    expect(at.length).toBeGreaterThanOrEqual(VIOLET_JABS);
    expect(at[1]! - at[0]!).toBe(VIOLET_JAB_TICKS[1]! - VIOLET_JAB_TICKS[0]!);
  });
});
