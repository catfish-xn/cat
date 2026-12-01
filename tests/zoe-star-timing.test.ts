import { describe, expect, it } from 'vitest';
import { stepCombat, type CombatEvent, type CombatState } from '../src/simulation/combat';
import { resolveAbility } from '../src/simulation/combat-abilities';
import { EMPTY_RUNTIME } from '../src/simulation/combat-s13-state';
import { releasedLanding, ZOE_STAR, zoeStarHitTicks } from '../src/simulation/cast-windup';
import { battle, unit } from './combat-helpers';
import { packets } from './helpers/replay2-views';

// Zoe's star (12-01; docs/S13_RULES_GAP.md 佐伊星星逐段结算): out to the farthest enemy and back to her target, each hit where the
// star lands; once thrown it lands every hit even if she dies. 量自正式服画面，非原版数据. Amounts and who is hit are unchanged.
const zoe = () => unit('p', 'player', 1, 4, { definitionId: 'zoe', ability: resolveAbility('zoe-ability', 1), hp: 4000, maxHp: 5000,
  armor: 0, magicResist: 0, mana: 100, maxMana: 100, attackDamage: 100, attackRange: 6, abilityPower: 100, baseAttackSpeedBps: 1, cooldownTicks: 2000,
  moveCooldownTicks: 2000, runtime: { ...EMPTY_RUNTIME }, statuses: [], shieldLayers: [], tasks: [], mechanics: [] });
const foe = (id: string, col: number, row: number, team: 'enemy' | 'player' = 'enemy') => unit(id, team, col, row, { definitionId: 'neutral-stage-2', ability: resolveAbility('neutral-attack', 1),
  hp: 100000, maxHp: 100000, mana: 0, maxMana: 1, attackDamage: 0, cooldownTicks: 100000, moveCooldownTicks: 100000, runtime: { ...EMPTY_RUNTIME }, statuses: [], shieldLayers: [], tasks: [] });
// Her target t next to her; far enemies f1 (farthest) and f2 within four hexes of it; a passive ally keeps the fight running.
const scene = () => battle([zoe(), foe('ally', 6, 7, 'player'), foe('t', 1, 3), foe('f1', 4, 3), foe('f2', 3, 3)], { rngState: 42 });
function run(state: CombatState, n: number) {
  const out: { tick: number; events: readonly CombatEvent[] }[] = [];
  for (let i = 0; i < n && state.status === 'running'; i++) { const r = stepCombat(state); state = r.state; out.push({ tick: r.state.tick, events: r.events }); }
  return { state, out };
}
const starHits = (out: { tick: number; events: readonly CombatEvent[] }[]) => out.flatMap(s => packets(s.events).filter(p => p.source.ownerId === 'p' && p.source.sourceKind === 'ability').map(p => [s.tick, p.unitId]));

describe("Zoe's star goes out and back", () => {
  it('her target, the farthest enemy, her target, the next farthest, her target, each where the star lands', () => {
    const { out } = run(scene(), 80), cast = out.find(s => s.events.some(e => e.type === 'cast'))!.tick;
    expect(starHits(out).map(([t, id]) => [(t as number) - cast, id])).toEqual(['t', 'f1', 't', 'f2', 't'].map((id, n) => [zoeStarHitTicks(n), id]));
    expect([0, 1, 2, 3, 4].map(zoeStarHitTicks)).toEqual([ZOE_STAR.firstHitTicks, ZOE_STAR.firstHitTicks + ZOE_STAR.outTicks, ZOE_STAR.firstHitTicks + ZOE_STAR.outTicks + ZOE_STAR.backTicks,
      ZOE_STAR.firstHitTicks + 2 * ZOE_STAR.outTicks + ZOE_STAR.backTicks, ZOE_STAR.firstHitTicks + 2 * (ZOE_STAR.outTicks + ZOE_STAR.backTicks)]);
  });
  it('each hop is announced as it leaves (display only): from the enemy before it, landing on its own tick', () => {
    const { out } = run(scene(), 80), cast = out.find(s => s.events.some(e => e.type === 'cast'))!.tick;
    const hops = out.flatMap(s => s.events.filter(e => e.type === 'abilityProjectileLaunched' && (e as any).skill === 'zoe-star').map(e => e as any));
    const landings = starHits(out).map(([t]) => t as number);
    expect(hops.map(h => h.targetId)).toEqual(['t', 'f1', 't', 'f2', 't']);
    expect(hops.map(h => h.arrivalTick)).toEqual(landings);
    expect(hops.map(h => h.tick)).toEqual([cast, ...landings.slice(0, -1)]);
    expect(hops[0].fromCell).toBeUndefined(); expect(hops.slice(1).every(h => h.fromCell)).toBe(true);
  });
  it('once thrown it lands every hit even if she dies; before that, her death stops it', () => {
    const cast = run(scene(), 80).out.find(s => s.events.some(e => e.type === 'cast'))!.tick, start = scene();
    for (const [dieAfter, lands] of [[ZOE_STAR.releaseTicks, 5], [ZOE_STAR.releaseTicks - 2, 0]] as const) {
      let mid = structuredClone(run(start, cast - start.tick + dieAfter).state);
      const her = mid.units.find(u => u.id === 'p')! as any, at = mid.tick;
      Object.assign(her, { hp: 0, alive: false, tasks: her.tasks.filter((t: any) => !t.cancellable && (t.attachedDot || releasedLanding(t, at))) });
      expect(starHits(run(mid, 80).out), `dies ${dieAfter} ticks after the cast`).toHaveLength(lands);
    }
  });
});
