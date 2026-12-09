import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ADDRESS_MODE } from '../src/rendering/three-mode/vfx-ltk/engine/model/enums';
import {
  BEAM_UV,
  type BeamParticle,
  ribbonBuffers,
  type RibbonLayer,
  UV_STRIDE,
  writeBeam,
} from '../src/rendering/three-mode/vfx-ltk/rendering/utils/ribbon';

const BASE: RibbonLayer = { center: [0.5, 0.5], flipU: false, flipV: false, addressMode: ADDRESS_MODE.wrap };
const layer = (addressMode: number): RibbonLayer => ({ ...BASE, addressMode: addressMode as RibbonLayer['addressMode'] });

/** A beam particle 40 wide whose base texture repeats every `repeat` units along the beam; `scroll` offsets the multiply texture. */
function particle(repeat: number, multScaleAlong = 1, scroll = 0): BeamParticle {
  const plain = () => {
    const uv = new Float32Array(UV_STRIDE);
    uv.set([0, 1, 1, 0, 0, 0, 0]);
    return uv;
  };
  const multUv = plain();
  multUv[1] = multScaleAlong;
  multUv[3] = scroll;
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

function draw(length: number, repeat: number, mult: RibbonLayer, multScaleAlong = 1, scroll = 0) {
  const buffers = ribbonBuffers(4);
  writeBeam(
    { source: [0, 0, 0], target: [0, 0, length], eye: [0, 1000, -600] },
    particle(repeat, multScaleAlong, scroll),
    { base: BASE, mult },
    buffers.arrays,
    { vertex: 0, index: 0 },
  );
  return buffers.arrays;
}

describe('a beam\'s clamped multiply texture spans the beam once', () => {
  // These hold the multiply texture's span under the beam's own axes (BEAM_UV 'beam'); vfx-ltk-beam-uv-axes.test.ts
  // covers which axes the transform takes.
  const shipped = BEAM_UV.axes;
  beforeEach(() => { BEAM_UV.axes = 'beam'; });
  afterEach(() => { BEAM_UV.axes = shipped; });
  it('the base texture still repeats along a long beam', () => {
    const [low, high] = alongRange(draw(900, 300, layer(ADDRESS_MODE.clamp)).uv);
    expect(high - low).toBeCloseTo(3, 5);
  });

  it('a clamped or bordered multiply texture runs from one end to the other once, however long the beam', () => {
    for (const mode of [ADDRESS_MODE.clamp, ADDRESS_MODE.border]) {
      for (const length of [150, 900, 2000]) {
        const [low, high] = alongRange(draw(length, 300, layer(mode)).multUv);
        expect(low).toBeCloseTo(0, 5);
        expect(high).toBeCloseTo(1, 5);
      }
    }
  });

  it('the clamped multiply texture\'s own scale still applies', () => {
    const [low, high] = alongRange(draw(900, 300, layer(ADDRESS_MODE.clamp), 2).multUv);
    expect(high - low).toBeCloseTo(2, 5);
  });

  it('a repeating or mirrored multiply texture is written as before on every frame: it repeats with the base texture', () => {
    // Before this change every multiply layer took the base texture's repeat counts: corner by corner, the second
    // coordinate is (along - 0.5) * scale + 0.5 + scroll and the first is the across count placed the same way.
    for (const mode of [ADDRESS_MODE.wrap, ADDRESS_MODE.mirror]) {
      for (const length of [150, 900, 2000]) {
        for (let frame = 0; frame < 30; frame += 1) {
          const scroll = frame / 30;
          const arrays = draw(length, 300, layer(mode), 1.5, scroll);
          const along = length / 300;
          const corners: [number, number][] = [[0, 0], [1, 0], [1, along], [0, along]];
          corners.forEach(([across, at], vertex) => {
            expect(arrays.multUv[vertex * 2]).toBeCloseTo(across, 5);
            expect(arrays.multUv[vertex * 2 + 1]).toBeCloseTo((at - 0.5) * 1.5 + 0.5 + scroll, 5);
          });
        }
      }
    }
  });
});
