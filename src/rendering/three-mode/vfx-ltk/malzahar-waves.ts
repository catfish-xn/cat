/**
 * Malzahar's 3-star cast on the board (display only; the rules' hits are unchanged): on every row of the board a wave sets
 * out from each side edge and runs to the middle, and crystals rise along both edges. The rows nearest his own side go first
 * and each next row a little later. Timings and sizes are fitted to live-server footage (量自正式服画面，非原版数据).
 */
export const MALZAHAR_WAVE = {
  /** Seconds after the cast that the first row's crystals rise. */
  start: 0.35,
  /** Seconds between one row and the next. */
  rowGap: 0.071,
  /** Seconds from a row's crystals rising to its waves setting out. */
  waveLead: 0.27,
  /** Seconds a wave takes from its edge to the middle; it then waits there (TimelineCue.arriveShare). */
  arrive: 0.48,
  /** Seconds after the first crystals that every row's waves are gone, and the fade before it. */
  wavesEnd: 1.45, waveFade: 0.12,
  /** Seconds after the first crystals that both walls are gone, after the waves, and the fade before it: solid to about 1.4. */
  wallsEnd: 1.7, wallFade: 0.3,
  /** Cells outside the edge cell's centre a wave starts from (the board's rim). */
  outside: 0.5,
  /** Cells from a row's left start to its right start: the board's seven columns, edge cell to edge cell, plus both rims. */
  span: 7,
} as const;

export interface WaveRow {
  readonly row: number;
  readonly delay: number;
  /**
   * Whether this row also raises the edges' crystals. Every other row does (decided 12-01): all sixteen waves with crystals
   * on every row did not fit the shared particle budget in a 3-star fight against four, and half of the waves were dropped;
   * with crystals on every other row every wave plays and the crystals still read as one wall.
   */
  readonly wall: boolean;
}

/**
 * The rows of one cast, each played once from its left edge (its right edge's cues shifted MALZAHAR_WAVE.span cells), from
 * the caster's own back edge across the board. `casterRow` is the row he stands on; rows from rows/2 on are the bottom team's.
 */
export function malzaharWaves(casterRow: number, rows: number): WaveRow[] {
  const fromBottom = casterRow >= rows / 2, out: WaveRow[] = [];
  for (let k = 0; k < rows; k++) {
    out.push({ row: fromBottom ? rows - 1 - k : k, delay: MALZAHAR_WAVE.start + k * MALZAHAR_WAVE.rowGap, wall: k % 2 === 0 });
  }
  return out;
}

/**
 * The plays of one row (CUE_EXTRA_SKILLS): its two waves and, on a wall row, its two edge walls, each held so that every
 * row ends together (LtkPlayOptions.hold): the waves wait at the middle to MALZAHAR_WAVE.wavesEnd, the walls stand to
 * wallsEnd, both counted from the first row's crystals. Fitted to live-server footage (量自正式服画面，非原版数据).
 */
export function malzaharRowPlays(row: WaveRow): { skill: string; delay: number; hold: { until: number; fade: number }; arriveShare?: number }[] {
  const since = row.delay - MALZAHAR_WAVE.start, waves = MALZAHAR_WAVE.wavesEnd - since;
  const plays: { skill: string; delay: number; hold: { until: number; fade: number }; arriveShare?: number }[] = [{
    skill: 'malzahar-wave', delay: row.delay, hold: { until: waves, fade: MALZAHAR_WAVE.waveFade },
    arriveShare: MALZAHAR_WAVE.arrive / (waves - MALZAHAR_WAVE.waveLead) }];
  if (row.wall) plays.push({ skill: 'malzahar-wall', delay: row.delay, hold: { until: MALZAHAR_WAVE.wallsEnd - since, fade: MALZAHAR_WAVE.wallFade } });
  return plays;
}
