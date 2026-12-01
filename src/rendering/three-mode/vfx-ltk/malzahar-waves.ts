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
  /** Share of a wave's life it takes to reach the middle; it then waits there and fades out (TimelineCue.arriveShare). */
  arrive: 0.6,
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

/** The extra skill (cue-overrides.ts CUE_EXTRA_SKILLS) that draws one row. */
export function malzaharWaveSkill(row: WaveRow): string {
  return row.wall ? 'malzahar-wave' : 'malzahar-wave-only';
}
