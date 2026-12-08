/**
 * The cell grid over the original arena, drawn only while a piece is dragged (as TFT shows it): my half of the board
 * and my bench cells, each an outline with a soft glow and a faint darkening inside (DRAG_GRID_LAYERS). It comes on at once when a
 * drag starts and fades out over DRAG_GRID_FADE seconds after the drop. The cell under the pointer keeps its own
 * allowed/refused drop marker (placeholder-renderer). Over the procedural board (no arena) the tiles stay the board.
 */
import { BufferAttribute, BufferGeometry } from 'three';

/**
 * The cell's layers, drawn bottom to top: a faint darkening inside, a soft band along the inside of the edge, a faint
 * glow around the line (reaching `out` past the cell edge) and the line itself, half see-through so the floor shows.
 * Widths and `out` are shares of hexRadius (bench squares use the same widths); `width: null` fills the cell.
 * 量自正式服画面，非原版数据: colours, opacities and widths are fitted by eye to live-game close-ups (a thin, half
 * see-through teal line with a faint glow), not read from the original game's data.
 */
export const DRAG_GRID_LAYERS = [
  { name: 'fill', color: '#000000', opacity: 0.08, width: null, out: 0 },
  { name: 'band', color: '#3f9e9c', opacity: 0.12, width: 0.22, out: 0 },
  { name: 'glow', color: '#4fb5ad', opacity: 0.16, width: 0.13, out: 0.025 },
  { name: 'line', color: '#4fb5ad', opacity: 0.65, width: 0.07, out: 0 },
] as const;
/** Seconds the grid takes to fade out after the drop (量自正式服画面: gone about 0.2 s after release). */
export const DRAG_GRID_FADE = 0.2;
/** A cell outline's outer radius as a share of hexRadius: neighbours keep a thin gap between their outlines and glows. */
export const DRAG_CELL_FILL = 0.96;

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
