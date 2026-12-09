/**
 * Which way a 3D piece looks (its root's rotation.y), kept apart from placeholder-renderer.ts so the rule is testable
 * on plain numbers. Models face +z at rotation 0; board x→x, y→z.
 *
 * A piece that moves looks where it goes; standing in combat it looks at the unit it last attacked or cast on while
 * that unit is alive and drawn; with no such target (or dead itself) it keeps the way it already looks. In combat, a piece
 * that has attacked or cast since its last step (`settled`) has arrived: the bit its body still glides to its cell is the
 * board catching up, so it looks at its target through that glide instead of where it last walked. Outside combat it
 * rests facing the camera, as the client shows pieces in planning (both sides: the far side's rest heading is toward us
 * too). A piece on the bench (or gliding into a bench cell after a drop or a swap) always rests that way: it never turns
 * to where it slides. Every change is a TURN_SECONDS turn the short way round, never a jump.
 */

/**
 * Units whose cast fires on its own first tick (the rules' first shot leaves on the cast tick: Maddie's volley): on the cast
 * they face its target at once instead of turning over TURN_SECONDS, and their cast clip shows its first pose with no
 * crossfade, so the first shot leaves an aimed, levelled weapon (coordinator 11-28; a display choice, not original data).
 */
export const CAST_AIMED_UNITS: ReadonlySet<string> = new Set(['maddie']);
/** Board units a piece must still have to go this frame to count as moving (the renderer's glide step). */
export const MOVE_EPSILON = 0.5;
/** Seconds a turn takes, whatever its angle: it lands exactly on the heading at the end. */
export const TURN_SECONDS = 0.24;
/** A heading this close to the one being turned to keeps the turn's schedule (a target walking a little); a larger change starts a new turn. */
const RETARGET = 0.05;

export interface PlanarPoint { readonly x: number; readonly z: number }

/** Rest heading: every piece faces the camera (+z) outside combat, whichever side it stands on. */
export const restHeading = (_team: 'player' | 'enemy'): number => 0;

/** The heading that looks from `from` to `to`, or null when the two points are (nearly) the same. */
export function headingToward(from: PlanarPoint, to: PlanarPoint): number | null {
  const dx = to.x - from.x, dz = to.z - from.z;
  return dx * dx + dz * dz > MOVE_EPSILON * MOVE_EPSILON ? Math.atan2(dx, dz) : null;
}

/** `angle` wrapped into (-π, π]. */
const wrap = (angle: number): number => {
  const turns = angle - 2 * Math.PI * Math.floor((angle + Math.PI) / (2 * Math.PI));
  return turns === -Math.PI ? Math.PI : turns;
};

/**
 * A piece's heading turning toward a desired one the short way round, over TURN_SECONDS with an ease-out, ending
 * exactly on it. A small change of the desired heading mid-turn moves the end point without restarting the clock.
 */
export class HeadingTurn {
  private from: number; private gap = 0; private elapsed = 0; private span = TURN_SECONDS;
  constructor(public heading: number) { this.from = heading; }
  /**
   * One frame: turn toward `desired` (null: finish the turn in progress) by `seconds` and return the heading. A turn that
   * starts here takes `turnSeconds` (TURN_SECONDS unless given): a quick turn asked for by a look at a point.
   */
  update(desired: number | null, seconds: number, turnSeconds = TURN_SECONDS): number {
    if (desired !== null) {
      if (Math.abs(wrap(desired - (this.from + this.gap))) > RETARGET) { this.from = this.heading; this.elapsed = 0; this.span = turnSeconds; }
      this.gap = wrap(desired - this.from);
    }
    if (seconds > 0) this.elapsed += seconds;
    const t = Math.min(1, this.elapsed / this.span);
    this.heading = wrap(this.from + this.gap * (1 - (1 - t) * (1 - t)));
    return this.heading;
  }
  /** Jump to `heading` with no turn (a new piece, a team change). */
  set(heading: number): void { this.heading = this.from = heading; this.gap = 0; this.elapsed = 0; this.span = TURN_SECONDS; }
}

export interface FacingInput {
  readonly team: 'player' | 'enemy';
  readonly alive: boolean;
  /** The combat being shown (BoardFrame.fighting). */
  readonly fighting: boolean;
  /** It stands in, or glides to, a bench cell: it keeps the rest heading and never looks where it slides. */
  readonly onBench?: boolean;
  /** Where the piece stands now and where it is gliding to. */
  readonly position: PlanarPoint;
  readonly destination: PlanarPoint;
  /** The live, drawn unit it last attacked or cast on, if any. */
  readonly target: PlanarPoint | null;
  /** It has attacked or cast since its last step in this combat (a forced move such as a knockback is no step). */
  readonly settled?: boolean;
}

/** The heading a piece should turn toward this frame; null keeps the one it has (or is already turning to). */
export function desiredHeading(input: FacingInput): number | null {
  if (!input.alive) return null;
  if (input.onBench) return restHeading(input.team);
  if (input.fighting && input.settled) return input.target && headingToward(input.position, input.target);
  const moving = headingToward(input.position, input.destination);
  if (moving !== null) return moving;
  if (!input.fighting) return restHeading(input.team);
  return input.target && headingToward(input.position, input.target);
}
