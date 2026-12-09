import type { StrikePlan, WorldPoint } from './timeline';

/**
 * Jayce's 3-star back-row cast as the original shows it: a ring of Hexgates opens around the board, one a crystal, and each
 * throws its crystal onto that crystal's cell (presentation only, Fable 11-11 option A). The crystals' number and cells are
 * the rules' own, announced on the cast's tick (jayceCrystal 'thrown', one a crystal, the cell its landing will use); each
 * lands on the rules' landing tick for its crystal (jayceCrystalLandTick, mirrored as JAYCE_CRYSTAL_LANDS in
 * champions/jayce.ts). The gate places come from the board's geometry, not from original coordinates. Designed display
 * values, not original data.
 */
export const JAYCE_RING_STAR = 3;
/**
 * Seconds a crystal flies from its gate, and how long before it leaves its gate opens. Every gate then stands until the
 * volley is over and they all close together, `closeAfterLast` past the last crystal's landing: in the original the gates
 * open one by one and the whole ring stands at once (Fable 12-01). That closing time is provisional (收门时刻暂定): the
 * live footage on hand is sampled about 0.6 s apart and only bounds it, roughly 0.7 to 1.3 s past the last landing.
 * `openBefore` is measured off the live footage (量自正式服画面, Fable 12-08): with 0.2 s our gates started standing about
 * 0.2 s after the original's. The gates are no rule tick; the crystals' landings are.
 */
export const JAYCE_RING_TIMING = Object.freeze({ flight: 0.3, openBefore: 0.4, closeAfterLast: 1.0, closeAfterBlast: 0.8, closeSweep: 1.2, letGo: 0.5 } as const);
/*
 * With the moment the round goes off together known (jayceRingPlan's `blastSeconds`), the gates are let go one by one
 * instead, each then playing its own closing (cue-overrides.ts LIFE_HELD_LAYERS holds them standing until then): the gate
 * at the middle of the board's near side (the bottom of the screen) `closeAfterBlast` past it, measured off the live
 * footage (量自正式服画面, Fable 12-09), then the rest outward along both sides at once, the one at the middle of the far
 * side last, `closeSweep` after the first (暂定, provisional: the footage on hand ends before the original's last gate
 * closes). A gate is never let go before its crystal lands. `letGo` is how long a gate's row runs on once let go, as a stop
 * leaves a run (runtime.ts stopSystems).
 */
/** Gates stand this far outside the outermost hex centres (in hex widths), and their centre this high (in hex widths). */
const GATE_MARGIN_HEXES = 1.1, GATE_HEIGHT_HEXES = 0.55;

export interface RingBoard { readonly columns: number; readonly rows: number; readonly hexRadius: number; readonly origin: { readonly x: number; readonly y: number } }

/**
 * `count` points evenly spaced by arc length on an ellipse just outside the board's hexes, every side covered, with the
 * board's centre for each to face. The first stands nearest `from` (the caster) and the rest go round from there.
 */
export function gateRing(board: RingBoard, count: number, from?: WorldPoint): { point: WorldPoint; facing: WorldPoint; share: number }[] {
  if (!(count > 0)) return [];
  const step = Math.sqrt(3) * board.hexRadius, rowStep = 1.5 * board.hexRadius;
  const left = board.origin.x, right = board.origin.x + step * (board.columns - 0.5);
  const top = board.origin.y, bottom = board.origin.y + rowStep * (board.rows - 1);
  const cx = (left + right) / 2, cz = (top + bottom) / 2;
  const a = (right - left) / 2 + GATE_MARGIN_HEXES * step, b = (bottom - top) / 2 + GATE_MARGIN_HEXES * step;
  // Arc length along the ellipse, sampled finely, so the gates sit evenly however long or short the sides are.
  const samples = 720, lengths = [0];
  const at = (t: number) => [cx + a * Math.sin(t), cz + b * Math.cos(t)] as const;
  for (let index = 1; index <= samples; index++) {
    const [x0, z0] = at(2 * Math.PI * (index - 1) / samples), [x1, z1] = at(2 * Math.PI * index / samples);
    lengths.push(lengths[index - 1]! + Math.hypot(x1 - x0, z1 - z0));
  }
  const total = lengths[samples]!;
  const angleAt = (distance: number) => {
    const wanted = ((distance % total) + total) % total;
    let index = 1; while (index < samples && lengths[index]! < wanted) index++;
    const before = lengths[index - 1]!, after = lengths[index]!;
    return 2 * Math.PI * (index - 1 + (after > before ? (wanted - before) / (after - before) : 0)) / samples;
  };
  const start = from ? Math.atan2(from[0] - cx, from[2] - cz) : 0;
  const startAngle = ((start % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const startDistance = lengths[Math.round(startAngle / (2 * Math.PI) * samples)]!;
  return Array.from({ length: count }, (_, index) => {
    const distance = (startDistance + total * index / count) % total;
    const [x, z] = at(angleAt(distance));
    // How far round from the middle of the near side (the ellipse's start, the camera's side) to the far side's middle, 0 to 1.
    const share = Math.min(distance, total - distance) / (total / 2);
    return { point: [x, GATE_HEIGHT_HEXES * step, z] as WorldPoint, facing: [cx, GATE_HEIGHT_HEXES * step, cz] as WorldPoint, share };
  });
}

/**
 * The ring's strike plan for one cast whose crystal k lands on `cells[k]` (a board point): crystal k's gate opens
 * `openBefore` before it leaves, it flies `flight` and lands on `landSeconds(k)` after the cast (never leaving before the
 * cast), and its gate stands until every gate closes together, `closeAfterLast` past the last crystal's landing.
 */
export function jayceRingPlan(board: RingBoard, cells: readonly WorldPoint[], landSeconds: (k: number) => number, from?: WorldPoint,
  blastSeconds?: number): StrikePlan[] {
  const { flight, openBefore, closeAfterLast, closeAfterBlast, closeSweep, letGo } = JAYCE_RING_TIMING;
  const lands = cells.map((_, k) => landSeconds(k)), together = Math.max(...lands) + closeAfterLast;
  return gateRing(board, cells.length, from).map(({ point, facing, share }, k) => {
    const land = lands[k]!, launch = Math.max(0, land - flight), open = Math.max(0, launch - openBefore);
    const base = { point, facing, to: cells[k]!, open, launch, flight: land - launch };
    if (blastSeconds === undefined) return { ...base, gate: together - open };
    const release = Math.max(blastSeconds + closeAfterBlast + share * closeSweep, land) - open;
    return { ...base, gate: release + letGo, release };
  });
}
