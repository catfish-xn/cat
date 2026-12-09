import { afterEach, describe, expect, it } from 'vitest';
import { ADDRESS_MODE } from '../src/rendering/three-mode/vfx-ltk/engine/model/enums';
import {
  BEAM_UV,
  type BeamParticle,
  ribbonBuffers,
  type RibbonLayer,
  UV_STRIDE,
  writeBeam,
} from '../src/rendering/three-mode/vfx-ltk/rendering/utils/ribbon';

// Synthetic values only: a beam 40 wide whose base texture repeats every 300 units along it, its own transform scaling
// the texture's second axis by 5 and scrolling its first by 0.3, part of it (`birth`) a birth offset.
const LAYER: RibbonLayer = { center: [0.5, 0.5], flipU: false, flipV: false, addressMode: ADDRESS_MODE.wrap };
function draw(length: number, birth = 0, layer: 'uv' | 'multUv' = 'uv') {
  const uv = new Float32Array(UV_STRIDE); uv.set([0, 1, 5, 0.3, 0, 0, 0]);
  // The multiply texture, when drawn, carries the same transform and the same birth share.
  const particle: BeamParticle = { scale: new Float32Array([40, 0, 0]), color: new Float32Array([1, 1, 1, 1]), tiling: new Float32Array([0, 300]),
    tilingAt: 0, turn: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]), local: [0, 0, 0], uv, uvAt: 0, multUv: uv.slice(),
    birthOffsets: new Float32Array([birth, 0, birth, 0]), lookup: new Float32Array(2), erode: 1 };
  const buffers = ribbonBuffers(4);
  writeBeam({ source: [0, 0, 0], target: [0, 0, length], eye: [0, 1000, -600] }, particle,
    { base: LAYER, mult: layer === 'multUv' ? LAYER : null }, buffers.arrays, { vertex: 0, index: 0 });
  return buffers.arrays[layer];
}
/** The texture's [u, v] spans over the four corners: [low, high] of each. */
const spans = (uv: Float32Array) => [0, 1].map(k => { const v = [0, 1, 2, 3].map(i => uv[i * 2 + k]); return [Math.min(...v), Math.max(...v)]; });

const SHIPPED = BEAM_UV.axes;
afterEach(() => { BEAM_UV.axes = SHIPPED; });
describe('which axes a beam layer\'s own texture transform acts on (BEAM_UV)', () => {
  it('the default is the texture\'s own axes for scale and birth offset', () => { expect(SHIPPED).toBe('texture-scale'); });
  it('beam (the convention before): the transform\'s first axis runs along the beam, so its second scales across', () => {
    BEAM_UV.axes = 'beam';
    const [u, v] = spans(draw(900));
    expect(u[1] - u[0]).toBeCloseTo(5, 6); // across: 5 repeats over the width
    expect(v[1] - v[0]).toBeCloseTo(3, 6); // along: 900 / 300
    expect(v[0]).toBeCloseTo(0.3, 6); // the scroll moves it along
  });
  it('texture-scale: the scale and the birth offset on the texture\'s own axes; the scroll still moves along the beam', () => {
    BEAM_UV.axes = 'texture-scale';
    const [u, v] = spans(draw(900));
    expect(u[1] - u[0]).toBeCloseTo(1, 6);
    expect(v[1] - v[0]).toBeCloseTo(15, 6);
    expect(v[0]).toBeCloseTo((0 - 0.5) * 5 + 0.5 + 0.3, 6); // scaled about the centre, then the scroll along
    const [bu, bv] = spans(draw(900, 0.2)); // 0.2 of the 0.3 is a birth offset: it moves across, the rest stays along
    expect(bu[0]).toBeCloseTo(0.2, 6);
    expect(bv[0]).toBeCloseTo((0 - 0.5) * 5 + 0.5 + 0.1, 6);
  });
  it('the multiply texture takes the same axes as the base under each rule', () => {
    BEAM_UV.axes = 'beam';
    const [u, v] = spans(draw(900, 0, 'multUv'));
    expect(u[1] - u[0]).toBeCloseTo(5, 6);
    expect(v[1] - v[0]).toBeCloseTo(3, 6);
    BEAM_UV.axes = 'texture-scale';
    const [mu, mv] = spans(draw(900, 0, 'multUv'));
    expect(mu[1] - mu[0]).toBeCloseTo(1, 6);
    expect(mv[1] - mv[0]).toBeCloseTo(15, 6);
    const [bu, bv] = spans(draw(900, 0.2, 'multUv'));
    expect(bu[0]).toBeCloseTo(0.2, 6);
    expect(bv[0]).toBeCloseTo((0 - 0.5) * 5 + 0.5 + 0.1, 6);
  });
});
