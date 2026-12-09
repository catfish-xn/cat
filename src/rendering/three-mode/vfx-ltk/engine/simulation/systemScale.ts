/**
 * Cue scale about a system's rig anchor.
 *
 * A scale of 1 is the authored system. Any other finite scale multiplies lengths that
 * belong to the system (offsets from the anchor, particle size, velocity and acceleration)
 * and does not multiply the anchor itself or the rig's travel, so a hit stays on its
 * point and a missile still flies from its start to its end.
 */

/** `scale` from a cue or a step, treating a missing value as 1. */
export function cueScale(scale: number | undefined): number {
  return scale === undefined ? 1 : scale;
}

/**
 * A length the engine measures where it draws (the viewport's space: a walked ribbon, the odometer, a speed) in the
 * system's own authored units, so it can be held against a length the asset authors (a ribbon's tiling or cutoff, a
 * quad's stretch per unit of speed, a colour lookup's scale). The rig's travel is the board's and not scaled by the
 * cue (see the top), while the scale draws the system that many times its authored size: a system at 0.64 of its size
 * that crosses a cell has crossed 1/0.64 cells of its own (as emit.ts rateOf already reads its speed). One place for it.
 */
export function inAuthoredUnits(drawnLength: number, scale: number | undefined): number {
  const cue = cueScale(scale);
  return cue > 0 && cue !== 1 ? drawnLength / cue : drawnLength;
}

/** An authored length (a ribbon's tiling or cutoff) where the engine draws: inAuthoredUnits the other way. */
export function inDrawnUnits(authoredLength: number, scale: number | undefined): number {
  const cue = cueScale(scale);
  return cue > 0 && cue !== 1 ? authoredLength * cue : authoredLength;
}

/**
 * Multiplies the three components of `out` at `at` by `scale`.
 * Scale 1 does not write, so an unscaled run keeps the values the integrator stored.
 */
export function scaleAxes(out: Float32Array | number[], at: number, scale: number): void {
  if (scale === 1) return;
  out[at] *= scale;
  out[at + 1] *= scale;
  out[at + 2] *= scale;
}
