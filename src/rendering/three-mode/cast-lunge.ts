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

/**
 * A cast drawn as a dash away from its target and back (the body only, as a lunge): it leaves `leave` seconds after the
 * cast, is `cells` away from its cell at `away`, holds there, starts back at `back` and stands on its cell again at
 * `arrive`. Times in seconds after the cast.
 */
export interface CastRetreatSpec { readonly cells: number; readonly leave: number; readonly away: number; readonly back: number; readonly arrive: number }
/**
 * Akali's second strike lands this many rule ticks after her cast (20 a second), as she dashes back to her target: the
 * rules' tick for her second hit (L2, 12-01). A copy of the rules' value (cast-windup.ts): importing it would pull the rules
 * into the 3D chunk; vfx-ltk-windup-hits checks the two stay equal.
 */
export const AKALI_DASH_HIT_TICKS = 17;
/**
 * Akali throws her shuriken, dashes away from her target and dashes back to strike again (user 12-01: the dash must show).
 * Live footage (1★, 12-01): she leaves 0.1 s after her cast, is about 1.5 cells away by 0.267 s, holds, starts back at
 * 0.7 s, and the return is a little quicker than the way out; she is back beside her target on her second strike, the
 * rules' AKALI_DASH_HIT_TICKS. Fitted from footage, not original data. The rules keep her on her cell throughout.
 */
export const CAST_RETREAT: Readonly<Record<string, CastRetreatSpec>> = {
  akali: { cells: 1.5, leave: 0.1, away: 0.267, back: 0.7, arrive: AKALI_DASH_HIT_TICKS / 20 },
};
export const castRetreatFor = (definitionId: string): CastRetreatSpec | undefined =>
  Object.hasOwn(CAST_RETREAT, definitionId) ? CAST_RETREAT[definitionId] : undefined;

/** How far along a retreat's offset (0 on the cell, 1 at the far point) the body is `elapsed` seconds after the cast. */
export function retreatReach(elapsed: number, spec: CastRetreatSpec): number {
  if (elapsed <= spec.leave || elapsed >= spec.arrive) return 0;
  if (elapsed < spec.away) return easeOut((elapsed - spec.leave) / (spec.away - spec.leave));
  if (elapsed < spec.back) return 1;
  // The return at an even pace from `back` to `arrive` (footage: she is seen on the way back, not only arriving).
  return 1 - (elapsed - spec.back) / (spec.arrive - spec.back);
}

/**
 * Where a retreat goes, as a board-plane offset from the caster: straight away from its target by `cells` × `step`; when
 * another unit stands within `clearance` cells of that spot, the direction turns by 30° steps (alternating sides, up to
 * 90°) to the first clear spot, else the farthest-from-everyone of those tried. `others` are the other units' positions.
 */
export function retreatOffset(caster: { x: number; z: number }, target: { x: number; z: number }, others: readonly { x: number; z: number }[],
  cells: number, step: number, clearance = 0.6): { x: number; z: number } | null {
  const dx = caster.x - target.x, dz = caster.z - target.z, length = Math.hypot(dx, dz);
  if (!(length > 1e-6) || !(step > 0)) return null;
  const base = Math.atan2(dz, dx), reach = cells * step;
  let best: { x: number; z: number; room: number } | null = null;
  for (const turn of [0, 30, -30, 60, -60, 90, -90]) {
    const angle = base + turn * Math.PI / 180, x = Math.cos(angle) * reach, z = Math.sin(angle) * reach;
    const room = Math.min(Infinity, ...others.map(o => Math.hypot(caster.x + x - o.x, caster.z + z - o.z) / step));
    if (room >= clearance) return { x, z };
    if (!best || room > best.room) best = { x, z, room };
  }
  return best && { x: best.x, z: best.z };
}

/** One retreat in flight: a fixed board-plane offset to the far point, scaled by retreatReach over time. */
export class CastRetreat {
  private elapsed = 0;
  constructor(readonly dx: number, readonly dz: number, readonly spec: CastRetreatSpec) {}
  update(seconds: number): { x: number; z: number } | null {
    this.elapsed += seconds;
    if (this.elapsed >= this.spec.arrive) return null;
    const reach = retreatReach(this.elapsed, this.spec);
    return { x: this.dx * reach, z: this.dz * reach };
  }
}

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
