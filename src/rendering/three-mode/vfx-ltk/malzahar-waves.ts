/**
 * Malzahar's 3-star cast on the board (display only; the rules' hits are unchanged): on every row of the board a wave sets
 * out from each side edge and runs to the middle, and crystals rise along both edges. The rows nearest his own side go first
 * and each next row a little later. Timings and sizes are fitted to live-server footage (量自正式服画面，非原版数据).
 */
export const MALZAHAR_WAVE = {
  /** Seconds after the cast that the first row's waves set out. */
  start: 0.35,
  /** Seconds between one row's waves and the next row's. */
  rowGap: 0.065,
  /** Cells outside the edge cell's centre a wave starts from (the board's rim). */
  outside: 0.5,
} as const;

export interface WaveStart {
  readonly row: number;
  /** The edge it starts from: −1 the left edge (it runs right), +1 the right edge. */
  readonly side: -1 | 1;
  readonly delay: number;
  /**
   * Whether this row also raises the edge's crystals. Every other row does (decided 12-01): all 16 waves
   * with crystals on every row did not fit the shared particle budget in a 3-star fight against four, and half of the waves
   * were dropped; with crystals on every other row every wave plays and the crystals still read as one wall.
   */
  readonly wall: boolean;
}

/**
 * The waves of one cast: two per row, rows ordered from the caster's own back edge across the board. `casterRow` is the row
 * he stands on; rows from rows/2 on are the bottom team's.
 */
export function malzaharWaves(casterRow: number, rows: number): WaveStart[] {
  const fromBottom = casterRow >= rows / 2, out: WaveStart[] = [];
  for (let k = 0; k < rows; k++) {
    const row = fromBottom ? rows - 1 - k : k, delay = MALZAHAR_WAVE.start + k * MALZAHAR_WAVE.rowGap, wall = k % 2 === 0;
    out.push({ row, side: -1, delay, wall }, { row, side: 1, delay, wall });
  }
  return out;
}

/** The extra skill (cue-overrides.ts CUE_EXTRA_SKILLS) that draws one wave. */
export function malzaharWaveSkill(wave: WaveStart): string {
  return `malzahar-wave-${wave.side < 0 ? 'left' : 'right'}${wave.wall ? '' : '-only'}`;
}
