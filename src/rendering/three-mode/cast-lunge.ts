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
 * rules' tick for her second hit (L2, 12-01), here until the rules export it.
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
