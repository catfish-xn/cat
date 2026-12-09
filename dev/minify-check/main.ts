// Scratch harness (not committed): runs fixed rule work through whatever minifier the build used, so two builds can be
// compared item by item. Board fights: hrA / hrB lineups with several seeds. Rooms: eight bots, a whole match per seed.
import { createCombatWithEvents, stepCombat } from '../../src/simulation/combat';
import { buildStrategySnapshot } from '../../src/simulation/strategy-snapshot';
import { DEFAULT_BOARD } from '../../src/simulation/board';
import { toDisplayEvents } from '../../src/presentation/combat-display';
import { ManualClock } from '../../src/server/room/clock';
import { Room, ROOM_TIMING_DEFAULTS } from '../../src/server/room/room';
import { BotDriver } from '../../src/server/room/bot-driver';
import { TwoSidedBattleResolver } from '../../src/server/room/two-sided-resolver';
import { CAROUSEL_RULES_BINDING } from '../../src/server/room/carousel';

const COLS = [1, 3, 5, 2, 4, 0, 6];
function board(mine: string[], theirs: string[], star: number, seed: number) {
  const place = (ids: string[], team: string, rows: [number, number]) => ids.slice(0, 8).map((definitionId, i) =>
    ({ id: `${team === 'player' ? 'p' : 'e'}${i}-${definitionId}`, definitionId, team, starLevel: star,
      location: { kind: 'board', cell: { col: COLS[i % 4]!, row: rows[i < 4 ? 0 : 1] } } }));
  const preparation: any = { board: DEFAULT_BOARD, benchSize: 7, units: [...place(mine, 'player', [4, 6]), ...place(theirs, 'enemy', [3, 1])] };
  const started: any = createCombatWithEvents(preparation, buildStrategySnapshot({ round: 1, preparation, items: [], temporaryEquipment: [],
    augments: [], persistentGrowth: [], augmentProgress: [] } as any), 'minify-check', seed);
  let state = started.state; const raw: string[] = [JSON.stringify(started.events)], shown: string[] = [JSON.stringify(toDisplayEvents(started.events))];
  let ticks = 0;
  while (state.status !== 'finished' && ticks < 2400) {
    const stepped: any = stepCombat(state); state = stepped.state; ticks++;
    raw.push(JSON.stringify(stepped.events)); shown.push(JSON.stringify(toDisplayEvents(stepped.events)));
  }
  return { status: state.status, result: JSON.stringify(state.result ?? null), endTick: state.tick ?? ticks, steps: ticks,
    events: raw.join('\n'), display: shown.join('\n'), finalUnits: JSON.stringify(state.units.map((u: any) => [u.id, u.hp, u.alive ?? null])) };
}
function room(seed: number) {
  const clock = new ManualClock();
  const seats = Array.from({ length: 8 }, (_, i) => ({ seatId: `bot-${i}`, name: `s${i}`, kind: 'bot' as const }));
  const r = new Room(seats, { ...ROOM_TIMING_DEFAULTS, roomId: 'room-1', seed, clock, resolver: new TwoSidedBattleResolver(),
    combatStreaming: true, sliceTicks: 100, sliceMs: 20, sliceNow: () => 0, assertPoolConservation: true, carousel: CAROUSEL_RULES_BINDING } as any);
  const bots = new BotDriver(r, seed);
  const rounds: string[] = []; let lastRound = -1, n = 0;
  try {
    r.start();
    for (; r.state.phase !== 'ended' && !r.state.fault && n < 2_000_000; n++) {
      if (r.state.round !== lastRound) { lastRound = r.state.round;
        rounds.push(JSON.stringify(r.state.seats.map((s: any) => [s.seatId, s.hp, s.alive, s.match.level, s.match.gold, s.rank ?? null,
          s.match.preparation.units.map((u: any) => `${u.definitionId}${u.starLevel}`).sort().join('.')]))); }
      if (!clock.fireNext()) break;
    }
    return { phase: r.state.phase, fault: JSON.stringify(r.state.fault ?? null), round: r.state.round, fires: n,
      ranks: JSON.stringify(r.state.seats.map((s: any) => [s.seatId, s.rank ?? null, s.hp])), rounds: rounds.join('\n'), final: JSON.stringify(r.state) };
  } finally { bots.dispose(); r.dispose(); }
}
(window as any).__minify = { board, room, ready: true };
