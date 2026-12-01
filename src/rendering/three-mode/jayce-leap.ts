import type { CastTimeline } from '../../rendering3d/contracts';

/**
 * Jayce's back-row cast below 3 stars, drawn as the live server shows it (Fable 12-01): he leaps from his hex to beside the
 * nearest enemy, knocks his crystals there with the strike on the rules' main hit, and leaps back, standing on his own hex
 * again as the cast ends. Presentation only: the rules keep him on his hex; only the drawn body moves (placeholder-renderer.ts),
 * while his bars and selection ring stay on the hex. His 3-star cast (the gate ring) is drawn as before.
 *
 * Times are seconds after the cast. He lands (`arrive`) on the rules' landing impact (JAYCE_LEAP_LAND_TICKS, a crystal's
 * landing tick mirrored) and rises LEAP_FLIGHT_SECONDS before it; he strikes on `strike` (the rules' main hit,
 * JAYCE_MAIN_HIT_TICKS mirrored). The flight time, `leave` and `home` are measured from live-server footage
 * (量自正式服画面，非原版数据).
 */
/** The rules' main hit on the nearest enemy, in ticks after the cast (src/simulation/cast-windup.ts; a test keeps them equal). */
export const JAYCE_MAIN_HIT_TICKS = 33;
/**
 * The rules' landing impact he lands on: the second crystal's landing tick (cast-windup.ts jayceCrystalLandTick(1), whose
 * ring shows where he lands in the recordings; a test keeps them equal). Fable 12-01: read the rules' tick, not a fit.
 */
export const JAYCE_LEAP_LAND_TICKS = 14;
/** Seconds from leaving the ground to landing beside the enemy (量自正式服画面，非原版数据: about 0.18 s in the original). */
export const LEAP_FLIGHT_SECONDS = 0.18;
/** He whitens this long before he leaves the ground (just before, as in the original). */
export const LEAP_GHOST_LEAD = 0.03;
const ARRIVE = JAYCE_LEAP_LAND_TICKS * 0.05;
export const JAYCE_LEAP = Object.freeze({ rise: ARRIVE - LEAP_FLIGHT_SECONDS, arrive: ARRIVE, strike: JAYCE_MAIN_HIT_TICKS * 0.05, leave: 2.2, home: 2.5 });
/** Below this star his back-row cast leaps (the 3-star cast opens the gate ring instead). */
export const JAYCE_LEAP_BELOW_STAR = 3;
/** How far short of the enemy he lands, in board units (about half a hex), on his own side of it: never inside its body. */
export const JAYCE_LEAP_STANDOFF = 32;
/**
 * How he is drawn while out of his hex (自定: a restrained custom look; the assets carry no cast-time material change for
 * it): his body at this opacity with this much white light added. Nothing is left on his hex but his bars (Fable 12-01).
 */
export const LEAP_GHOST_OPACITY = 0.55, LEAP_GHOST_WHITE = 0.35;
/** The knock clip the leap plays beside the enemy, and the bone whose farthest frame is its strike. */
const KNOCK = 'tft13_jayce_spell2_knockhexcrystals', STRIKE_BONE = 'Weapon';

/**
 * His back-row cast as a timeline (rendering3d CastTimeline): standing on his hex in his ranged idle until he rises (the jump's
 * own frames leave the ground from its start: played from the cast it lifted him at once, 12-01 recording), leap out, knock
 * (strike on the rules' main hit), leap back.
 */
const RANGED_IDLE = 'tft13_jayce_idle1_ranged';
export const JAYCE_LEAP_TIMELINE: CastTimeline = {
  form: 'back', belowStar: JAYCE_LEAP_BELOW_STAR,
  stages: [
    { clip: RANGED_IDLE, at: 0, until: JAYCE_LEAP.rise, speed: 1 },
    { clip: 'jayce-leap-flight', at: JAYCE_LEAP.rise, until: JAYCE_LEAP.arrive },
    { clip: KNOCK, at: JAYCE_LEAP.arrive, until: JAYCE_LEAP.leave, speed: 1, strike: { bone: STRIKE_BONE, at: JAYCE_LEAP.strike } },
    { clip: 'jayce-leap-flight', at: JAYCE_LEAP.leave, until: JAYCE_LEAP.home },
  ],
};

const easeInOut = (t: number) => t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
/** How far along the way to the enemy (0 on his hex, 1 beside it) his body is `elapsed` seconds into the cast. */
export function leapReach(elapsed: number): number {
  const { rise, arrive, leave, home } = JAYCE_LEAP;
  if (!(elapsed > rise) || elapsed >= home) return 0;
  if (elapsed < arrive) return easeInOut((elapsed - rise) / (arrive - rise));
  if (elapsed <= leave) return 1;
  return 1 - easeInOut((elapsed - leave) / (home - leave));
}
/** Drawn faded from just before he rises to standing home again. */
export const leapGhosted = (elapsed: number): boolean => elapsed > JAYCE_LEAP.rise - LEAP_GHOST_LEAD && elapsed < JAYCE_LEAP.home;

/**
 * The world (x, z) offset from his hex to where he lands: toward the enemy, stopping JAYCE_LEAP_STANDOFF short of it.
 * Null when the enemy is no farther than that (he knocks where he stands).
 */
export function leapOffset(from: { x: number; z: number }, to: { x: number; z: number }): { x: number; z: number } | null {
  const dx = to.x - from.x, dz = to.z - from.z, distance = Math.hypot(dx, dz);
  if (!(distance > JAYCE_LEAP_STANDOFF + 1)) return null;
  const travel = (distance - JAYCE_LEAP_STANDOFF) / distance;
  return { x: dx * travel, z: dz * travel };
}

/** One leap in flight: its offset at full reach, the cast it belongs to (the action's revision) and its clock. */
export class JayceLeap {
  private elapsed = 0;
  constructor(readonly dx: number, readonly dz: number, readonly revision: number) {}
  /** Advances it; the current world offset and whether he is drawn faded, or null once he is home. */
  update(seconds: number): { x: number; z: number; ghosted: boolean } | null {
    this.elapsed += seconds;
    if (this.elapsed >= JAYCE_LEAP.home) return null;
    const reach = leapReach(this.elapsed);
    return { x: this.dx * reach, z: this.dz * reach, ghosted: leapGhosted(this.elapsed) };
  }
}
