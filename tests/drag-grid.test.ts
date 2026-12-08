import { describe, expect, it } from 'vitest';
import { DRAG_GRID_FADE, dragGridAlpha, polygonBand } from '../src/rendering/three-mode/drag-grid';

describe('drag grid strength and cell shapes', () => {
  it('is full at once while dragging and falls to zero over the fade after it', () => {
    expect(dragGridAlpha(0, true, 0.016)).toBe(1);
    expect(dragGridAlpha(1, false, DRAG_GRID_FADE / 2)).toBeCloseTo(0.5);
    expect(dragGridAlpha(0.5, false, DRAG_GRID_FADE)).toBe(0);
    expect(dragGridAlpha(0.5, false, -1)).toBe(0.5);
    expect(dragGridAlpha(0.5, false, Number.NaN)).toBe(0.5);
  });

  it('builds a flat band with its corners where the board tiles have theirs', () => {
    const hex = polygonBand(6, 30, 3), position = hex.getAttribute('position');
    expect(position.count).toBe(12); expect(hex.getIndex()!.count).toBe(36);
    // Corner 0 points along +z (pointy-top, as CylinderGeometry's first segment), the inner corner keeps an edge 3 wide.
    expect([position.getX(0), position.getY(0), position.getZ(0)].map(v => +v.toFixed(6))).toEqual([0, 0, 30]);
    expect(30 * Math.cos(Math.PI / 6) - position.getZ(1) * Math.cos(Math.PI / 6)).toBeCloseTo(3);
    for (let i = 0; i < position.count; i++) expect(position.getY(i)).toBe(0);
    const square = polygonBand(4, 10 * Math.SQRT2, 2, Math.PI / 4).getAttribute('position');
    expect([square.getX(0), square.getZ(0)].map(v => +v.toFixed(6))).toEqual([10, 10]);
    const filled = polygonBand(6, 30, 30).getAttribute('position');
    expect(filled.getX(1)).toBe(0); expect(filled.getZ(1)).toBe(0);
  });
});
