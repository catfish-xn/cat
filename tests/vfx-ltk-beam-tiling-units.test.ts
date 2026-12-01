import { BoxGeometry, Group, Mesh, PerspectiveCamera, Scene, Texture } from 'three';
import { describe, expect, it } from 'vitest';
import type { VfxSystem, VfxValue } from '../src/rendering/three-mode/vfx-ltk/bindings';
import { nameHash } from '../src/rendering/three-mode/vfx-ltk/binHash';
import { createVfxLibrary } from '../src/rendering/three-mode/vfx-ltk/loader';
import { createLtkRuntime } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { SKILL_FX_SIZE } from '../src/rendering/three-mode/vfx-ltk/fx-size';
import { constant, num, struct, vec } from './vfx-ltk-synthetic';

// A beam's texture repeats every tiling of the system's own units along it, as a trail's does (systemScale.ts inDrawnUnits,
// vfx-ltk-drawn-units.test.ts): at a cue scale the beam is as long as it draws, so the repeat is tiling × scale there.
// Synthetic emitter and units, not exported game data.
const TILING = 50, WIDE = 6;
const beam = (name: string): VfxValue => struct('VfxEmitterDefinitionData', {
  emitterName: { type: 'string', value: name }, rate: constant(num(30)), particleLifetime: constant(num(2)),
  birthScale0: constant(vec(WIDE, 0, 0)), texture: { type: 'asset', path: 'synthetic.tex', asset: null },
  primitive: struct('VfxPrimitiveBeam', { mBeam: struct('VfxBeamDefinitionData', {
    mBirthTilingSize: struct('ValueVector3', { constantValue: vec(0, TILING, 0), dynamics: { type: 'null' } }) }) }),
});
const system = (emitter: VfxValue): VfxSystem => ({ entry: nameHash('synthetic'), name: 'synthetic-only', classHash: nameHash('VfxSystemDefinitionData'),
  class: 'VfxSystemDefinitionData', materials: [], root: struct('VfxSystemDefinitionData', { complexEmitterDefinitionData: { type: 'container', items: [emitter] } }) });

/** The beam linked between two units 4 cells apart at cue scale `scale`: its texture's v per drawn unit of length. */
async function linked(scale: number) {
  const library = createVfxLibrary('/root/', { readJson: async (url: string) => url.endsWith('index.json')
    ? { version: 1, systems: { ribbon: 'systems/ribbon.json' }, assets: { 'synthetic.tex': 'texture.png' },
      skills: { probe: [{ system: 'ribbon', event: 'link', delay: 0, duration: 1, scale }] } }
    : system(beam('probe-beam')), readTexture: async () => new Texture(), readMesh: async () => new BoxGeometry(1, 1, 1) } as never);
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
  const position = ribbon!.geometry.getAttribute('position'), uv = ribbon!.geometry.getAttribute('uv');
  // One quad: corners 0 and 1 at one end, 2 and 3 at the other; v runs along the beam.
  const mid = (a: number, b: number) => [0, 1, 2].map(axis => (position.getComponent(a, axis) + position.getComponent(b, axis)) / 2);
  const [from, to] = [mid(0, 1), mid(2, 3)];
  const length = Math.hypot(...from.map((n, axis) => n - to[axis]!));
  const v = [0, 1, 2, 3].map(i => uv.getY(i));
  return { length, vPerUnit: (Math.max(...v) - Math.min(...v)) / length };
}

describe("a beam's tiling is in the system's own units", () => {
  it('its texture repeats every tiling × cue scale where it draws, at any cue scale', async () => {
    for (const scale of [1, 0.5]) {
      const { length, vPerUnit } = await linked(scale);
      expect(length).toBeGreaterThan(TILING);
      expect(vPerUnit * TILING * scale * SKILL_FX_SIZE).toBeCloseTo(1, 2);
    }
  });
});
