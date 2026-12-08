/**
 * Presentation-only cast lunges (10-23 playtest: 安蓓萨的技能没有冲出去打). The rules keep the caster on its cell; in the
 * 3D view its model dashes most of the way to the cast's first target, holds a moment and comes back, all within
 * `seconds`. Only the drawn body moves (placeholder-renderer.ts offsets it under the root): the root, facing and
 * grounding stay on the authoritative cell; the bars follow the body (overhead-follow.ts, user 11-11). Kept apart from the renderer so the curve is testable on numbers.
 */

export interface CastLungeSpec {
  /** Share of the caster→target distance the model travels (stopping short of the target's body). */
  readonly ratio: number;
  /** Seconds from leaving the cell to standing on it again. */
  readonly seconds: number;
}

/** Champions whose cast is drawn as a lunge, by definitionId. */
export const CAST_LUNGE: Readonly<Record<string, CastLungeSpec>> = {
  ambessa: { ratio: 0.7, seconds: 0.55 },
};

export const castLungeFor = (definitionId: string): CastLungeSpec | undefined => CAST_LUNGE[definitionId];

/** Shares of the duration spent going out and coming back; the rest is the hold at the far point. */
const OUT = 0.3, BACK = 0.4;
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const easeInOut = (t: number) => t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;

/** How far along its offset (0 at the cell, 1 at the far point) a lunge is `elapsed` seconds in; 0 once it is over. */
export function lungeReach(elapsed: number, seconds: number): number {
  if (!(seconds > 0) || elapsed <= 0 || elapsed >= seconds) return 0;
  const t = elapsed / seconds;
  if (t < OUT) return easeOut(t / OUT);
  if (t < 1 - BACK) return 1;
  return 1 - easeInOut((t - (1 - BACK)) / BACK);
}

/** One lunge in flight: a fixed board-plane offset (x, z) to the far point, scaled by lungeReach over time. */
export class CastLunge {
  private elapsed = 0;
  constructor(readonly dx: number, readonly dz: number, readonly seconds: number) {}
  /** Advances the lunge; returns the current world offset, or null once it has finished (offset back to zero). */
  update(seconds: number): { x: number; z: number } | null {
    this.elapsed += seconds;
    if (this.elapsed >= this.seconds) return null;
    const reach = lungeReach(this.elapsed, this.seconds);
    return { x: this.dx * reach, z: this.dz * reach };
  }
}

/**
 * Sett's grab on the enemies already beside him (display only): the rules pull a farther enemy to his side (a movement the
 * board draws as a hop) but leave one already beside him where it stands, so nothing showed his "drag them together". Their
 * bodies are drawn dragged off their cells to a spot just in front of him, meeting each other (or his slam, when he holds
 * one) on his slam, held a moment and let back to their cells (cells, roots and bars' spots are unchanged). Sizes and
 * timing in cells and seconds are our own choice (自定，非原版).
 */
export const SETT_YANK = {
  /** Cells in front of him where they meet. */
  front: 0.5,
  /** Cells between the two bodies' spots where they meet (they touch). */
  apart: 0.45,
  /** Cells each body is dragged at the least. */
  least: 0.5,
  /** Seconds before his slam the drag starts; held after it; back to the cell. */
  lead: 0.3, hold: 0.15, back: 0.35,
  /** Board cells within which an enemy counts as beside him (one cell apart, with room for its drawn spot). */
  beside: 1.25,
} as const;

/** Share of the way to the meeting spot `elapsed` seconds after the cast, the slam `slam` seconds in; 0 before and after. */
export function yankReach(elapsed: number, slam: number): number {
  const start = Math.max(0, slam - SETT_YANK.lead), held = slam + SETT_YANK.hold, end = held + SETT_YANK.back;
  if (elapsed <= start || elapsed >= end) return 0;
  // Dragged: slow off the cell, fastest into the meet (being pulled), then let back eased.
  if (elapsed < slam) { const t = (elapsed - start) / (slam - start || 1); return t * t; }
  if (elapsed < held) return 1;
  const t = (elapsed - held) / SETT_YANK.back;
  return 1 - (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
}

/** One drag in flight: a board-plane offset (x, z) to the meeting spot, scaled by yankReach. */
export class SettYank {
  private elapsed = 0;
  constructor(readonly dx: number, readonly dz: number, readonly slam: number) {}
  update(seconds: number): { x: number; z: number } | null {
    this.elapsed += seconds;
    if (this.elapsed >= this.slam + SETT_YANK.hold + SETT_YANK.back) return null;
    const reach = yankReach(this.elapsed, this.slam);
    return { x: this.dx * reach, z: this.dz * reach };
  }
}

/**
 * Where each of `targets` (board-plane points beside him at `sett`) is dragged to, as offsets from its own spot: to the
 * spot `front` cells in front of him (toward their middle), side by side `apart` cells, each at least `least` cells.
 */
export function yankOffsets(sett: { x: number; z: number }, targets: readonly { x: number; z: number }[], cell: number): { x: number; z: number }[] {
  if (!targets.length) return [];
  const mx = targets.reduce((a, t) => a + t.x, 0) / targets.length - sett.x, mz = targets.reduce((a, t) => a + t.z, 0) / targets.length - sett.z;
  const len = Math.hypot(mx, mz) || 1, ux = mx / len, uz = mz / len, px = -uz, pz = ux;
  const fx = sett.x + ux * SETT_YANK.front * cell, fz = sett.z + uz * SETT_YANK.front * cell;
  const side = (t: { x: number; z: number }) => Math.sign((t.x - sett.x) * px + (t.z - sett.z) * pz) || 1;
  return targets.map(t => {
    const half = targets.length > 1 ? side(t) * SETT_YANK.apart * cell / 2 : 0;
    let dx = fx + px * half - t.x, dz = fz + pz * half - t.z;
    const d = Math.hypot(dx, dz), least = SETT_YANK.least * cell;
    if (d > 0 && d < least) { dx *= least / d; dz *= least / d; }
    return { x: dx, z: dz };
  });
}
