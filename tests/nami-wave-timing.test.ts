import { describe, expect, it } from 'vitest';
import { stepCombat, type CombatEvent, type CombatState, type CombatUnit } from '../src/simulation/combat';
import { resolveAbility } from '../src/simulation/combat-abilities';
import { EMPTY_RUNTIME } from '../src/simulation/combat-s13-state';
import { NAMI_WAVE, releasedLanding } from '../src/simulation/cast-windup';
import { battle, unit } from './combat-helpers';
import { packets } from './helpers/replay2-views';

// Nami's wave (12-01; docs/S13_RULES_GAP.md 娜美波浪逐跳结算): it bounces one enemy after another, each enemy's damage where the
// wave lands on it; once it has left it lands even if she dies. 量自正式服画面，非原版数据. Amounts and the chain are unchanged.
const nami = (patch: Partial<CombatUnit> = {}) => unit('p', 'player', 1, 3, { definitionId: 'nami', ability: resolveAbility('nami-ability', 1), hp: 4000, maxHp: 5000,
  armor: 0, magicResist: 0, mana: 100, maxMana: 100, attackDamage: 100, attackRange: 6, abilityPower: 100, baseAttackSpeedBps: 1, cooldownTicks: 2000,
  moveCooldownTicks: 2000, runtime: { ...EMPTY_RUNTIME }, statuses: [], shieldLayers: [], tasks: [], mechanics: [], ...patch });
const foe = (id: string, col: number, row: number) => unit(id, 'enemy', col, row, { definitionId: 'neutral-stage-2', ability: resolveAbility('neutral-attack', 1),
  hp: 100000, maxHp: 100000, mana: 0, maxMana: 1, attackDamage: 0, cooldownTicks: 100000, moveCooldownTicks: 100000, runtime: { ...EMPTY_RUNTIME }, statuses: [], shieldLayers: [], tasks: [] });
// A passive ally far back keeps the fight running after her death.
const scene = () => battle([nami(), { ...foe('ally', 6, 7), team: 'player' }, foe('a', 2, 3), foe('b', 3, 3), foe('c', 4, 3), foe('d', 5, 3)], { rngState: 42 });
function run(state: CombatState, n: number) {
  const out: { tick: number; events: readonly CombatEvent[] }[] = [];
  for (let i = 0; i < n && state.status === 'running'; i++) { const r = stepCombat(state); state = r.state; out.push({ tick: r.state.tick, events: r.events }); }
  return { state, out };
}
const waveHits = (out: { tick: number; events: readonly CombatEvent[] }[]) => out.flatMap(s => packets(s.events).filter(p => p.source.ownerId === 'p' && p.source.sourceKind === 'ability').map(p => [s.tick, p.unitId]));

describe("Nami's wave bounces one enemy after another", () => {
  it('her target first, then each next enemy a bounce later; nothing on the cast', () => {
    const { out } = run(scene(), 60), cast = out.find(s => s.events.some(e => e.type === 'cast'))!.tick;
    expect(waveHits(out).map(([t, id]) => [(t as number) - cast, id])).toEqual(['a', 'b', 'c', 'd'].map((id, n) => [NAMI_WAVE.firstHitTicks + n * NAMI_WAVE.bounceTicks, id]));
  });
  it('each hop is announced as it leaves (display only): from the enemy before it, landing on its own tick', () => {
    const { out } = run(scene(), 80), cast = out.find(s => s.events.some(e => e.type === 'cast'))!.tick;
    const hops = out.flatMap(s => s.events.filter(e => e.type === 'abilityProjectileLaunched' && (e as any).skill === 'nami-wave').map(e => e as any));
    const landings = waveHits(out).map(([t]) => t as number);
    expect(hops.map(h => h.targetId)).toEqual(['a', 'b', 'c', 'd']);
    expect(hops.map(h => h.arrivalTick)).toEqual(landings);
    expect(hops.map(h => h.tick)).toEqual([cast, ...landings.slice(0, -1)]);
    expect(hops[0].fromCell).toBeUndefined(); expect(hops.slice(1).every(h => h.fromCell)).toBe(true);
  });
  it('once the wave has left, it lands on every enemy even if she dies; before it leaves, her death stops it', () => {
    const first = run(scene(), 60), cast = first.out.find(s => s.events.some(e => e.type === 'cast'))!.tick, start = scene();
    for (const [dieAfter, lands] of [[NAMI_WAVE.releaseTicks, 4], [NAMI_WAVE.releaseTicks - 2, 0]] as const) {
      let mid = run(start, cast - start.tick + dieAfter).state;
      mid = structuredClone(mid);
      // Her death as the rules settle it (combat-s13.ts): she drops every task not yet released.
      const her = mid.units.find(u => u.id === 'p')! as any, at = mid.tick;
      Object.assign(her, { hp: 0, alive: false, tasks: her.tasks.filter((t: any) => !t.cancellable && (t.attachedDot || releasedLanding(t, at))) });
      expect(waveHits(run(mid, 60).out), `dies ${dieAfter} ticks after the cast`).toHaveLength(lands);
    }
  });
});
