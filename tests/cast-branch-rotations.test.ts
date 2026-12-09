import { describe, expect, it } from 'vitest';
import { createCombatWithEvents, stepCombat, type CombatEvent } from '../src/simulation/combat';
import { buildStrategySnapshot } from '../src/simulation/strategy-snapshot';
import { DEFAULT_BOARD } from '../src/simulation/board';
import { createHash } from 'node:crypto';

// Jinx, Cassiopeia and Mel already pick a branch from their cast count; the cast receipt now reports it (display output
// only). Amumu never casts, so only the caster's casts are in play. Each case runs a real combat (combat-start hooks applied) and checks every cast against what resolved.
function run(unit: string, star: number, foes: number, foeStar: number, casts: number) {
  const units: any[] = [{ id: 'me', definitionId: unit, team: 'player', starLevel: star, location: { kind: 'board', cell: { col: 3, row: 5 } } },
    ...[[3, 2], [2, 2], [4, 2], [3, 1]].slice(0, foes).map(([col, row], i) =>
      ({ id: `foe${i}`, definitionId: 'amumu', team: 'enemy', starLevel: foeStar, location: { kind: 'board', cell: { col, row } } }))];
  const preparation: any = { board: DEFAULT_BOARD, benchSize: 7, units };
  let { state } = createCombatWithEvents(preparation, buildStrategySnapshot({ round: 1, preparation, items: [], temporaryEquipment: [],
    augments: [], persistentGrowth: [], augmentProgress: [] } as any), 'branch', 42) as { state: any };
  const out: { castIndex: number; branch?: string; castCount: number; events: readonly CombatEvent[] }[] = [];
  for (let t = 0; t < 1200 && state.status !== 'finished' && out.length < casts; t++) {
    const step = stepCombat(state); state = step.state;
    for (const e of step.events) if (e.type === 'cast' && 'receipt' in e && e.receipt.source.ownerId === 'me') {
      const me = state.units.find((u: any) => u.id === 'me');
      out.push({ castIndex: e.receipt.branch?.castIndex ?? -1, branch: e.receipt.branch?.branch, castCount: me.runtime.castCount, events: step.events });
    }
  }
  return out;
}
// #739 (ranged basic attacks settle when the shot lands) re-pin, was 49e1d29a…: from #739 on this baseline includes ranged
// landing. With landing on, the attackLaunched/attackLanded display events removed and eventSeq ignored, the first 17 events
// are identical; the first difference is Jinx's first attack at tick 1 (its damage now lands at tick 9, four hexes at two
// ticks per hex; the attack mana stays at tick 1), and the fight runs 294 -> 303 ticks. With landing switched off the digest
// is 49e1d29a… again, so nothing but the landing rule moved.
    // Mel's barrage timing (11-20: her dash lands, bolts leave and settle later) changes this mixed combat (was 66c3a9e4…).
// Mel dashes on every normal cast and never on the third (11-21), which changes this mixed combat (was a50c5309…).
// Mel's normal cast fires a volley of bolts per target, each settling on arrival (11-21), which changes this mixed combat (was
// 8491e0a6…, Vi's slam; 67e0c368… Mel's dash away from foes).
// Ranged attack wind-up (#791): the ranged heroes' shots launch after their wind-up, which moves this combat again (was
// db0a5dbf…, Mel's bolt volley).
// Cassiopeia's main bolt settles where it lands (11-24), which moves this combat again (was 2685a486…, the ranged attack wind-up).
// Display only (11-21, #828): attacks carry critical, which moves these bytes again (was 46f145c0…, Cassiopeia's bolt; 7ce0f7da… on #828 before it).
// 12-01: Ekko's afterimages strike after a wind-up, which moves this combat again (was 7225f116…, the critical display field).
// 12-09: Sett grabs one enemy on either side and his slam's damage lands when the two meet, which moves this combat again
// (was c62855c1…, Ekko's afterimages).
const MIXED_DIGEST = '71a06533c3e8ece65dd8e10681bff822ddc7e2c429ab602f2c814398d70aa1bb';
const hitTargets = (events: readonly CombatEvent[]) => new Set(events.flatMap(e => e.type === 'packetDamage'
  && e.outcome.context.source.ownerId === 'me' && e.outcome.context.delivery !== 'basic-attack' ? [e.outcome.context.targetId] : []));

describe('cast branch output for count-driven abilities', () => {
  it('Jinx: zap, chompers, rocket in turn, matching the rule phase', () => {
    const casts = run('jinx', 2, 1, 3, 4);
    expect(casts.length).toBe(4);
    casts.forEach((c, i) => {
      expect(c.castIndex).toBe(i + 1); expect(c.castIndex).toBe(c.castCount);
      expect(c.branch).toBe(['zap', 'chompers', 'rocket'][i % 3]);
    });
  });

  it('Cassiopeia: every third cast splashes, the others are single', () => {
    const casts = run('cassiopeia', 2, 3, 1, 3);
    expect(casts.map(c => c.branch)).toEqual(['single', 'single', 'splash']);
    casts.forEach((c, i) => expect(c.castIndex).toBe(i + 1));
    expect(hitTargets(casts[2].events).size).toBeGreaterThan(hitTargets(casts[0].events).size);
  });

  it('Mel: the third cast spends the stored energy, the others are normal', () => {
    const casts = run('mel', 2, 2, 3, 3);
    expect(casts.map(c => c.branch)).toEqual(['normal', 'normal', 'third']);
    const spent = (events: readonly CombatEvent[]) => events.some(e => (e as any).type === 'melEnergyChanged' && (e as any).after === 0);
    expect(casts.map(c => spent(c.events))).toEqual([false, false, true]);
  });

  it('castIndex: per unit, 1 on its first cast, counts every cast, restarts each combat', () => {
    const board = (units: any[]) => { const preparation: any = { board: DEFAULT_BOARD, benchSize: 7, units };
      return (createCombatWithEvents(preparation, buildStrategySnapshot({ round: 1, preparation, items: [], temporaryEquipment: [],
        augments: [], persistentGrowth: [], augmentProgress: [] } as any), 'index', 7) as { state: any }).state; };
    const units = [['a', 'jinx', 2, 5], ['b', 'cassiopeia', 4, 5]].map(([id, definitionId, col, row]) =>
      ({ id, definitionId, team: 'player', starLevel: 2, location: { kind: 'board', cell: { col, row } } }))
      .concat([[3, 2], [2, 2]].map(([col, row], i) => ({ id: `foe${i}`, definitionId: 'amumu', team: 'enemy', starLevel: 3, location: { kind: 'board', cell: { col, row } } }) as any));
    for (let combat = 0; combat < 2; combat++) {
      let state = board(units); const seen: Record<string, number[]> = { a: [], b: [] };
      for (let t = 0; t < 400 && state.status !== 'finished'; t++) {
        const step = stepCombat(state); state = step.state;
        for (const e of step.events) if (e.type === 'cast' && 'receipt' in e) {
          seen[e.receipt.source.ownerId].push(e.receipt.castIndex!);
          expect(e.receipt.castIndex).toBe(state.units.find((u: any) => u.id === e.receipt.source.ownerId).runtime.castCount);
        }
      }
      for (const id of ['a', 'b']) { expect(seen[id].length).toBeGreaterThan(1); expect(seen[id]).toEqual(seen[id].map((_, i) => i + 1)); }
    }
  });

  it('output only: with the two display fields removed, a mixed combat is byte-identical to the pre-change run', () => {
    // Pinned digest of the events and the final state with castIndex/branch stripped. The same test at b590df74 (this PR's
    // base, before the change) gives the same digest, so nothing but the two fields moved.
    const units: any[] = [['jinx', 1, 5], ['cassiopeia', 2, 5], ['mel', 3, 5], ['ambessa', 4, 5], ['ekko', 5, 5]]
      .map(([definitionId, col, row], i) => ({ id: `p${i}`, definitionId, team: 'player', starLevel: 2, location: { kind: 'board', cell: { col, row } } }))
      .concat(['garen', 'amumu', 'vi', 'sett'].map((definitionId, i) => ({ id: `e${i}`, definitionId, team: 'enemy', starLevel: 2, location: { kind: 'board', cell: { col: 2 + i, row: 1 } } })));
    const preparation: any = { board: DEFAULT_BOARD, benchSize: 7, units };
    let { state } = createCombatWithEvents(preparation, buildStrategySnapshot({ round: 1, preparation, items: [], temporaryEquipment: [],
      augments: [], persistentGrowth: [], augmentProgress: [] } as any), 'digest', 1234) as { state: any };
    const log: unknown[] = [];
    for (let t = 0; t < 1200 && state.status !== 'finished'; t++) { const step = stepCombat(state); state = step.state; log.push(...step.events); }
    const strip = (_k: string, v: any) => v && typeof v === 'object' && !Array.isArray(v) && 'actionSeq' in v && 'targetIds' in v
      ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'castIndex' && k !== 'branch')) : v;
    const digest = createHash('sha256').update(JSON.stringify({ log, state }, strip)).digest('hex');
    expect(log.filter((e: any) => e.type === 'cast').length).toBeGreaterThan(5);
    if (process.env.DIGEST_OUT) require('node:fs').writeFileSync(process.env.DIGEST_OUT, digest);
    expect(digest).toBe(MIXED_DIGEST);
  });
});
