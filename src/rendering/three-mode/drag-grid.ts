/**
 * The cell grid over the original arena, drawn only while a piece is dragged (as TFT shows it): my half of the board
 * and my bench cells, each an outline with a soft inner band and a faint darkening inside. It comes on at once when a
 * drag starts and fades out over DRAG_GRID_FADE seconds after the drop. The cell under the pointer keeps its own
 * allowed/refused drop marker (placeholder-renderer). Over the procedural board (no arena) the tiles stay the board.
 */
import { BufferAttribute, BufferGeometry } from 'three';

/** Outline, inner band and fill colours and their full opacities (自定 values fitted to original footage by eye). */
export const DRAG_GRID_LOOK = {
  line: { color: '#62c4d6', opacity: 0.85 },
  band: { color: '#4fb0c6', opacity: 0.22 },
  fill: { color: '#000000', opacity: 0.08 },
} as const;
/** Seconds the grid takes to fade out after the drop (original: gone about 0.2 s after release). */
export const DRAG_GRID_FADE = 0.2;
/** A cell outline's outer radius as a share of hexRadius: neighbours keep a thin gap between their outlines. */
export const DRAG_CELL_FILL = 0.96;
/** Outline and inner band widths as shares of hexRadius. */
export const DRAG_LINE_WIDTH = 0.05;
export const DRAG_BAND_WIDTH = 0.16;

/**
 * The grid's strength (0–1) for this frame: full at once while dragging, else falling to 0 over DRAG_GRID_FADE.
 * `seconds` is the frame step; a negative or non-finite step changes nothing while fading.
 */
export function dragGridAlpha(previous: number, dragging: boolean, seconds: number): number {
  if (dragging) return 1;
  const step = Number.isFinite(seconds) && seconds > 0 ? seconds / DRAG_GRID_FADE : 0;
  return Math.max(0, Math.min(1, previous) - step);
}

/**
 * A flat regular polygon band on the floor (y = 0, facing up): `sides` corners at `outer` (corner radius), the edges
 * `width` thick inward. Corner k sits at angle start + k·2π/sides from +z toward +x, as CylinderGeometry places its
 * segments, so six sides from 0 match the board's pointy-top tiles and four from π/4 make an axis-aligned square.
 * A width of `outer` or more fills the polygon.
 */
export function polygonBand(sides: number, outer: number, width: number, start = 0): BufferGeometry {
  const inner = Math.max(0, outer - width / Math.cos(Math.PI / sides));
  const positions: number[] = [], index: number[] = [];
  for (let k = 0; k < sides; k++) {
    const angle = start + k * 2 * Math.PI / sides, sin = Math.sin(angle), cos = Math.cos(angle);
    positions.push(outer * sin, 0, outer * cos, inner * sin, 0, inner * cos);
  }
  for (let k = 0; k < sides; k++) {
    const a = 2 * k, b = 2 * ((k + 1) % sides);
    // Two triangles per edge (its materials draw both sides).
    index.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(positions.map((_, i) => i % 3 === 1 ? 1 : 0)), 3));
  geometry.setIndex(index);
  return geometry;
}
