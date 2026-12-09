import { BoxGeometry, Group, Mesh, PerspectiveCamera, Scene, Texture } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import type { VfxSystem, VfxValue } from '../src/rendering/three-mode/vfx-ltk/bindings';
import { nameHash } from '../src/rendering/three-mode/vfx-ltk/binHash';
import { createVfxLibrary } from '../src/rendering/three-mode/vfx-ltk/loader';
import { BEAM_UV, type BeamTextureAxes } from '../src/rendering/three-mode/vfx-ltk/rendering/utils/ribbon';
import { createLtkRuntime } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { constant, num, struct, vec } from './vfx-ltk-synthetic';

// A beam layer's birth offset, read from the emitter through the real emit and draw (Beams.ts hands each particle's birth
// offsets to the beam write), lands on the axis BEAM_UV names, for the base texture and the multiply texture alike.
// Synthetic emitter and values, not exported game data.
const BASE_BIRTH = 0.2, MULT_BIRTH = 0.25;
const pair = (u: number, v: number): VfxValue => struct('ValueVector2', { constantValue: vec(u, v), dynamics: { type: 'null' } });
const beam = (birth: boolean): VfxValue => struct('VfxEmitterDefinitionData', {
  emitterName: { type: 'string', value: 'probe-beam' }, rate: constant(num(30)), particleLifetime: constant(num(2)),
  birthScale0: constant(vec(6, 0, 0)), texture: { type: 'asset', path: 'synthetic.tex', asset: null },
  ...(birth ? { birthUVOffset: pair(BASE_BIRTH, 0) } : {}),
  textureMult: struct('VfxTextureMultDefinitionData', {
    textureMult: { type: 'asset', path: 'synthetic-mult.tex', asset: null },
    ...(birth ? { birthUVOffsetMult: pair(MULT_BIRTH, 0) } : {}),
  }),
  primitive: struct('VfxPrimitiveBeam', { mBeam: struct('VfxBeamDefinitionData', {
    mBirthTilingSize: struct('ValueVector3', { constantValue: vec(0, 50, 0), dynamics: { type: 'null' } }) }) }),
});
const system = (emitter: VfxValue): VfxSystem => ({ entry: nameHash('synthetic'), name: 'synthetic-only', classHash: nameHash('VfxSystemDefinitionData'),
  class: 'VfxSystemDefinitionData', materials: [], root: struct('VfxSystemDefinitionData', { complexEmitterDefinitionData: { type: 'container', items: [emitter] } }) });

/** The first drawn quad's base and multiply texture coordinates, [u, v] per corner, for a beam linked 4 cells long. */
async function drawn(birth: boolean) {
  const library = createVfxLibrary('/root/', { readJson: async (url: string) => url.endsWith('index.json')
    ? { version: 1, systems: { ribbon: 'systems/ribbon.json' }, assets: { 'synthetic.tex': 'texture.png', 'synthetic-mult.tex': 'mult.png' },
      skills: { probe: [{ system: 'ribbon', event: 'link', delay: 0, duration: 1, scale: 1 }] } }
    : system(beam(birth)), readTexture: async () => new Texture(), readMesh: async () => new BoxGeometry(1, 1, 1) } as never);
  const scene = new Scene(), units = new Map<string, { root: Group; body: null; alive: boolean }>();
  [['a', 100, 500], ['b', 100, 500 - 4 * 59]].forEach(([id, x, z]) => {
    const root = new Group(); root.position.set(x as number, 0, z as number); scene.add(root); root.updateMatrixWorld(); units.set(id as string, { root, body: null, alive: true });
  });
  const runtime = createLtkRuntime(library, scene, id => units.get(id), {});
  await runtime.warm('probe');
  expect(runtime.play('probe', 'a', ['b'], 'cast')).toBe(true);
  const camera = new PerspectiveCamera(30, 1.6, 1, 5000); camera.position.set(100, 900, 900); camera.lookAt(100, 0, 400); camera.updateMatrixWorld();
  for (let f = 0; f < 12; f++) runtime.update(1 / 60, camera);
  let ribbon: Mesh | undefined;
  scene.traverse(o => { if ((o as Mesh).isMesh && o.name.startsWith('probe-') && ((o as Mesh).geometry.index?.count ?? 0) > 0 && (o as Mesh).geometry.drawRange.count > 0) ribbon ??= o as Mesh; });
  expect(ribbon).toBeDefined();
  const read = (name: string) => { const a = ribbon!.geometry.getAttribute(name); return [0, 1, 2, 3].map(i => [a.getX(i), a.getY(i)]); };
  return { uv: read('uv'), mult: read('multUv') };
}

/** How far a birth offset moved the four corners, [across (u), along (v)], averaged. */
const moved = (withBirth: number[][], without: number[][]) =>
  [0, 1].map(k => withBirth.reduce((sum, corner, i) => sum + corner[k]! - without[i]![k]!, 0) / 4);

async function shifts(axes: BeamTextureAxes) {
  BEAM_UV.axes = axes;
  const [on, off] = [await drawn(true), await drawn(false)];
  return { base: moved(on.uv, off.uv), mult: moved(on.mult, off.mult) };
}

const SHIPPED = BEAM_UV.axes;
afterEach(() => { BEAM_UV.axes = SHIPPED; });
describe("a beam layer's birth offset through the real draw", () => {
  it('beam (the convention before): a birth offset on the first axis moves both textures along the beam', async () => {
    const { base, mult } = await shifts('beam');
    expect(base[0]).toBeCloseTo(0, 5);
    expect(Math.abs(base[1]!)).toBeCloseTo(BASE_BIRTH, 5);
    expect(mult[0]).toBeCloseTo(0, 5);
    expect(Math.abs(mult[1]!)).toBeCloseTo(MULT_BIRTH, 5);
  });
  it("texture-scale: the same birth offset moves each texture along its own first axis, across the beam", async () => {
    const { base, mult } = await shifts('texture-scale');
    expect(Math.abs(base[0]!)).toBeCloseTo(BASE_BIRTH, 5);
    expect(base[1]).toBeCloseTo(0, 5);
    expect(Math.abs(mult[0]!)).toBeCloseTo(MULT_BIRTH, 5);
    expect(mult[1]).toBeCloseTo(0, 5);
  });
});
