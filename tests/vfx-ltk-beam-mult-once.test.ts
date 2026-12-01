import { describe, expect, it } from 'vitest';
import {
  type BeamParticle,
  ribbonBuffers,
  type RibbonLayers,
  UV_STRIDE,
  writeBeam,
} from '../src/rendering/three-mode/vfx-ltk/rendering/utils/ribbon';

const LAYER = { center: [0.5, 0.5] as const, flipU: false, flipV: false };
const LAYERS: RibbonLayers = { base: LAYER, mult: LAYER };

/** A beam particle 40 wide whose base texture repeats every `repeat` units along the beam. */
function particle(repeat: number, multScaleAlong = 1): BeamParticle {
  const plain = () => {
    const uv = new Float32Array(UV_STRIDE);
    uv.set([0, 1, 1, 0, 0, 0, 0]);
    return uv;
  };
  const multUv = plain();
  multUv[1] = multScaleAlong;
  return {
    scale: new Float32Array([40, 0, 0]),
    color: new Float32Array([1, 1, 1, 1]),
    tiling: new Float32Array([0, repeat]),
    tilingAt: 0,
    turn: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]),
    local: [0, 0, 0],
    uv: plain(),
    uvAt: 0,
    multUv,
    lookup: new Float32Array(2),
    erode: 1,
  };
}

/** The lowest and highest second coordinate of the four corners, the one that runs along the beam. */
function alongRange(pairs: Float32Array): [number, number] {
  const values = [pairs[1], pairs[3], pairs[5], pairs[7]];
  return [Math.min(...values), Math.max(...values)];
}

function draw(length: number, repeat: number, multScaleAlong = 1) {
  const buffers = ribbonBuffers(4);
  writeBeam(
    { source: [0, 0, 0], target: [0, 0, length], eye: [0, 1000, -600] },
    particle(repeat, multScaleAlong),
    LAYERS,
    buffers.arrays,
    { vertex: 0, index: 0 },
  );
  return buffers.arrays;
}

describe('a beam\'s multiply texture spans the beam once', () => {
  it('the base texture still repeats along a long beam', () => {
    const [low, high] = alongRange(draw(900, 300).uv);
    expect(high - low).toBeCloseTo(3, 5);
  });

  it('the multiply texture runs from one end to the other once, however long the beam', () => {
    for (const length of [150, 900, 2000]) {
      const [low, high] = alongRange(draw(length, 300).multUv);
      expect(low).toBeCloseTo(0, 5);
      expect(high).toBeCloseTo(1, 5);
    }
  });

  it('the multiply texture\'s own scale still applies', () => {
    const [low, high] = alongRange(draw(900, 300, 2).multUv);
    expect(high - low).toBeCloseTo(2, 5);
  });
});
