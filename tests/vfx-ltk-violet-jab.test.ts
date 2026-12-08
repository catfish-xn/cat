import { describe, expect, it } from 'vitest';
import type { DisplayCombatEvent } from '../src/presentation/combat-display';
import { createBatch2VfxBridge } from '../src/rendering/three-mode/vfx-ltk/batch2-bridge';
import { createBatch1VfxEvents } from '../src/rendering/three-mode/vfx-ltk/batch1-events';
import { CUE_EXTRA_SKILLS, CUE_OVERRIDES, VIOLET_JABS, VIOLET_UPPERCUT_HIT_BONE } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { VIOLET_JAB_TICKS, VIOLET_UPPERCUT_TICKS } from '../src/simulation/cast-windup';
import { realUnits, runRealCombat } from '../dev/castcmp/real-combat';

// Violet's pink hit on her target as each jab of her cast lands, and her uppercut's two hits as it lands (the rules' packets).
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
  it('her cast plays nothing at a fixed time: the uppercut\'s two hits are their own branch, played on the target', () => {
    expect(CUE_OVERRIDES.violet!.filter(cue => (cue.action ?? 'cast') === 'cast')).toEqual([]);
    expect(CUE_EXTRA_SKILLS['violet-uppercut']!.map(cue => [cue.system, cue.event, cue.delay])).toEqual([['31193cf8', 'hit', 0], ['1bcbe1b7', 'hit', 0]]);
  });
  it('hangs both of her uppercut\'s hits from the middle of the target\'s body', () => {
    // On the target's feet part of the uppercut's burst drew under the board (12-05).
    expect(VIOLET_UPPERCUT_HIT_BONE).toBe('C_Buffbone_Glb_Center_Loc');
    expect(CUE_EXTRA_SKILLS['violet-uppercut']!.map(cue => cue.bone)).toEqual([VIOLET_UPPERCUT_HIT_BONE, VIOLET_UPPERCUT_HIT_BONE]);
  });
  it('her cast itself plays nothing: with no cast cues left it must not fall back to the old placeholder cast effect', () => {
    // 12-01 Windows probe: without this her cast fell back to the placeholder cast effect, whose charge ring drew at her feet.
    const plans = createBatch1VfxEvents(id => (id === 'v' ? 'violet' : 'amumu')).batch([cast(70)]);
    expect(plans[0]!.noCastEffect).toBe(true);
  });
  it('one per jab packet of each cast and the uppercut on the next, never on an attack, a missed hit or a later packet', () => {
    const { bridge, played } = harness();
    const events = [cast(70), packet(71), packet(75), packet(91), packet(95, { sourceKind: 'attack', delivery: 'basic-attack' }), packet(99),
      cast(150), packet(151, { hit: false }), packet(155), packet(171)];
    for (const event of events) bridge.event(event, true);
    expect(played.map(p => [p.skill, ...p.targets])).toEqual([['violet-jab', 'f'], ['violet-jab', 'f'], ['violet-uppercut', 'f'],
      ['violet-jab', 'f'], ['violet-uppercut', 'f']]);
    expect(played.every(p => p.snapshot)).toBe(true);
  });
  it('counts jabs in catch-up without drawing them, and nothing before her first cast', () => {
    const { bridge, played } = harness();
    bridge.event(packet(10), true);
    bridge.event(cast(70), false); bridge.event(packet(71), false); bridge.event(packet(75), true); bridge.event(packet(91), true);
    expect(played.map(p => p.skill)).toEqual(['violet-jab', 'violet-uppercut']);
    bridge.clear(); bridge.event(packet(171), true);
    expect(played).toHaveLength(2);
  });
  it('a new combat (the renderer clears between them) forgets a cast cut short: its packets before her next cast draw nothing', () => {
    const { bridge, played } = harness();
    bridge.event(cast(70), true); bridge.event(packet(71), true);
    bridge.clear();
    bridge.event(packet(75), true); bridge.event(packet(91), true);
    expect(played.map(p => p.skill)).toEqual(['violet-jab']);
    bridge.event(cast(150), true); bridge.event(packet(151), true);
    expect(played.map(p => p.skill)).toEqual(['violet-jab', 'violet-jab']);
  });
  it('the real rules: two jabs, then the uppercut at the rules\' tick after the cast, not the export\'s fixed 0.8 s', () => {
    const units = realUnits({ unit: 'violet', star: 1, form: null, foe: 'amumu', dist: 1, nfoes: 2, foestar: 2 } as never);
    const { bridge, played } = harness();
    const ids = new Map([['me', 'v']]), at: { skill: string; tick: number }[] = [];
    let castTick: number | undefined;
    runRealCombat(units, 30, (_state, shown) => { for (const e of shown as DisplayCombatEvent[]) {
      const event = { ...e, ...('sourceId' in e ? { sourceId: ids.get(e.sourceId as string) ?? e.sourceId } : {}) } as DisplayCombatEvent;
      if (e.type === 'cast' && e.sourceId === 'me') castTick ??= e.tick;
      const before = played.length; bridge.event(event, true);
      for (const p of played.slice(before)) at.push({ skill: p.skill, tick: (e as { tick: number }).tick });
    } });
    const first = at.slice(0, VIOLET_JABS + 1);
    expect(first.map(p => p.skill)).toEqual(['violet-jab', 'violet-jab', 'violet-uppercut']);
    expect(first.map(p => p.tick - castTick!)).toEqual([...VIOLET_JAB_TICKS, VIOLET_UPPERCUT_TICKS]);
    // The export's fixed time was 0.8 s (16 ticks): a fixed delay would not land on the rules' uppercut.
    expect(VIOLET_UPPERCUT_TICKS).not.toBe(16);
  });
});
