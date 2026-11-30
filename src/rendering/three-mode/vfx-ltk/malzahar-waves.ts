/**
 * Malzahar's 3-star cast on the board (display only; the rules' hits are unchanged): on every row of the board a wave sets
 * out from each side edge and runs to the middle, leaving its crystals at the edge. The rows nearest his own side go first
 * and each next row a little later. All timings are fitted to live-server footage (量自正式服画面，非原版数据).
 */
export const MALZAHAR_WAVE = {
  /** Seconds after the cast that the first row's waves set out. */
  start: 0.35,
  /** Seconds between one row's waves and the next row's. */
  rowGap: 0.065,
  /** Cells outside the edge cell's centre a wave starts from (the board's rim). */
  outside: 0.5,
} as const;

export interface WaveStart { readonly row: number; readonly side: -1 | 1; readonly delay: number }

/**
 * The waves of one cast: two per row (side −1 starts on the left edge and runs right, +1 the other way), rows ordered from
 * the caster's own back edge across the board. `casterRow` is the row he stands on; rows below the middle are the
 * bottom team's (rows rows/2 … rows−1).
 */
export function malzaharWaves(casterRow: number, rows: number): WaveStart[] {
  const fromBottom = casterRow >= rows / 2, out: WaveStart[] = [];
  for (let k = 0; k < rows; k++) {
    const row = fromBottom ? rows - 1 - k : k, delay = MALZAHAR_WAVE.start + k * MALZAHAR_WAVE.rowGap;
    out.push({ row, side: -1, delay }, { row, side: 1, delay });
  }
  return out;
}
