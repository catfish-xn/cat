import { VIKTOR_STORM_FLIGHT } from './unit-control';

/** What a storm watcher needs from a piece's control motion (unit-control.ts ControlMotion). */
export interface StormFlight {
  readonly flightNow: { readonly at: number; readonly left: number } | null;
  shapeFlight(shape: { readonly peakShare: number; readonly riseSeconds?: number }): void;
}

/**
 * Viktor's storms between his cast and the moment his field goes up (display only). The rules give no storm length to the
 * display: it is read from the knock-ups the storm gives the enemies it took (each flight carries the rules' end, where the
 * feed knows it), so nothing here copies a rules number.
 * - Each such knock-up flies lower and rises slower (VIKTOR_STORM_FLIGHT).
 * - The storm's end is the latest end among them, kept once read: an enemy that dies in the air does not take it back.
 * - `take` hands it to the field as seconds from now; with none read (every enemy fell before the storm formed, or a feed
 *   without knock-up lengths) the field plays its own length.
 */
export class ViktorStorms {
  private readonly storms = new Map<string, { castAt: number; star: number; targets: ReadonlySet<string>; end: number | null }>();

  /** Viktor `caster` cast at clock `now`, taking `targets`. A later cast of his replaces an untaken one. */
  cast(caster: string, star: number, targets: readonly string[], now: number): void {
    this.storms.set(caster, { castAt: now, star, targets: new Set(targets), end: null });
  }

  /** A piece's control this frame: a knock-up on an enemy a storm took, begun since that cast, is the storm's. */
  seen(id: string, control: StormFlight, now: number): void {
    for (const storm of this.storms.values()) {
      if (!storm.targets.has(id)) continue;
      const flight = control.flightNow;
      if (!flight || now - flight.at < storm.castAt - 1e-6) continue;
      control.shapeFlight(VIKTOR_STORM_FLIGHT);
      storm.end = Math.max(storm.end ?? -Infinity, now + flight.left);
    }
  }

  /** The storm's field goes up now: its star and the seconds from now to the storm's end (undefined when unread). */
  take(caster: string, now: number): { star: number; endsIn?: number } | null {
    const storm = this.storms.get(caster);
    if (!storm) return null;
    this.storms.delete(caster);
    return storm.end !== null && storm.end > now ? { star: storm.star, endsIn: storm.end - now } : { star: storm.star };
  }

  clear(): void { this.storms.clear(); }
}
