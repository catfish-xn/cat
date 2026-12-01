import { BoxGeometry, Group, Mesh, PerspectiveCamera, Scene, Texture } from 'three';
import { describe, expect, it } from 'vitest';
import type { VfxSystem, VfxValue } from '../src/rendering/three-mode/vfx-ltk/bindings';
import { nameHash } from '../src/rendering/three-mode/vfx-ltk/binHash';
import { createVfxLibrary } from '../src/rendering/three-mode/vfx-ltk/loader';
import { createLtkRuntime } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { SKILL_FX_SIZE } from '../src/rendering/three-mode/vfx-ltk/fx-size';
import { authoredSpeedOf, stretchOf } from '../src/rendering/three-mode/vfx-ltk/engine/simulation/particleRead';
import { colorLookupInto } from '../src/rendering/three-mode/vfx-ltk/rendering/utils/colorLookup';
import { COLOR_LOOKUP, QUAD_TYPE } from '../src/rendering/three-mode/vfx-ltk/engine/model/enums';
import { constant, num, struct, vec } from './vfx-ltk-synthetic';

// A length the engine measures where it draws (a walked ribbon, a speed) is held against an authored length (a ribbon's
// tiling and cutoff, a quad's stretch per unit of speed, a velocity colour lookup) in the system's own units at its cue
// scale (systemScale.ts inAuthoredUnits), as emit.ts rateOf reads its speed since 11-19. Synthetic emitters and units,
// not exported game data.
const TILING = 50, CUTOFF = 120;
const trail = (name: string, cutoff = 0): VfxValue => struct('VfxEmitterDefinitionData', {
  emitterName: { type: 'string', value: name }, rate: constant(num(240)), particleLifetime: constant(num(2)),
  birthScale0: constant(vec(4, 4, 4)), texture: { type: 'asset', path: 'synthetic.tex', asset: null },
  primitive: struct('VfxPrimitiveArbitraryTrail', { mTrail: struct('VfxTrailDefinitionData', {
    mBirthTilingSize: struct('ValueVector3', { constantValue: vec(TILING, 0, 0), dynamics: { type: 'null' } }), ...(cutoff ? { mCutoff: num(cutoff) } : {}) }) }),
});
const system = (emitter: VfxValue): VfxSystem => ({ entry: nameHash('synthetic'), name: 'synthetic-only', classHash: nameHash('VfxSystemDefinitionData'),
  class: 'VfxSystemDefinitionData', materials: [], root: struct('VfxSystemDefinitionData', { complexEmitterDefinitionData: { type: 'container', items: [emitter] } }) });

/** A ribbon flown 4 cells as a projectile at cue scale `scale` (times the arena's SKILL_FX_SIZE); its drawn geometry. */
async function played(emitter: VfxValue, scale: number, event: 'projectile' | 'cast-start') {
  const library = createVfxLibrary('/root/', { readJson: async (url: string) => url.endsWith('index.json')
    ? { version: 1, systems: { ribbon: 'systems/ribbon.json' }, assets: { 'synthetic.tex': 'texture.png', 'synthetic.scb': 'mesh.scb' },
      skills: { probe: [event === 'projectile' ? { system: 'ribbon', event, delay: 0, duration: 0.5, travelSeconds: 0.5, scale } : { system: 'ribbon', event, delay: 0, duration: 1, scale }] } }
    : system(emitter), readTexture: async () => new Texture(), readMesh: async () => new BoxGeometry(1, 1, 1) } as never);
  const scene = new Scene(), units = new Map<string, { root: Group; body: null; alive: boolean }>();
  [['a', 100, 500], ['b', 100, 500 - 4 * 59]].forEach(([id, x, z]) => {
    const root = new Group(); root.position.set(x as number, 0, z as number); scene.add(root); root.updateMatrixWorld(); units.set(id as string, { root, body: null, alive: true });
  });
  const runtime = createLtkRuntime(library, scene, id => units.get(id), {});
  await runtime.warm('probe');
  expect(runtime.play('probe', 'a', ['b'], 'cast')).toBe(true);
  const camera = new PerspectiveCamera(30, 1.6, 1, 5000); camera.position.set(100, 900, 900); camera.lookAt(100, 0, 400); camera.updateMatrixWorld();
  for (let f = 0; f < 24; f++) runtime.update(1 / 60, camera);
  return scene;
}
/** The first drawn object of the emitter named `name`. */
function drawnOf(scene: Scene, name: string): Mesh {
  let found: Mesh | undefined;
  scene.traverse(o => { if ((o as Mesh).isMesh && o.name.startsWith(`${name}#`) && o.visible) found ??= o as Mesh; });
  expect(found, name).toBeDefined();
  return found!;
}
async function flown(emitter: VfxValue, scale: number) {
  const scene = await played(emitter, scale, 'projectile');
  let ribbon: Mesh | undefined;
  scene.traverse(o => { if ((o as Mesh).isMesh && o.name.startsWith('probe-') && ((o as Mesh).geometry.index?.count ?? 0) > 0 && (o as Mesh).geometry.drawRange.count > 0) ribbon ??= o as Mesh; });
  expect(ribbon).toBeDefined();
  const geometry = ribbon!.geometry, position = geometry.getAttribute('position'), uv = geometry.getAttribute('uv');
  // One strand: its drawn triangles are two a segment, so the points it strings are one more than the segments.
  const pairs = geometry.drawRange.count / 6 + 1;
  expect(Number.isInteger(pairs) && 2 * pairs <= position.count).toBe(true);
  // The ribbon's centre line and u, pair by pair (each pair is one point's two sides), in drawn (engine) units.
  const centre = (k: number) => [0, 1, 2].map(axis => (position.getComponent(2 * k, axis) + position.getComponent(2 * k + 1, axis)) / 2);
  const points = Array.from({ length: pairs }, (_, k) => ({ at: centre(k), u: uv.getX(2 * k) })).filter(p => p.at.every(Number.isFinite));
  let length = 0;
  for (let k = 1; k < points.length; k++) length += Math.hypot(...points[k]!.at.map((n, axis) => n - points[k - 1]!.at[axis]!));
  return { points, length, uPerUnit: Math.abs(points.at(-1)!.u - points[0]!.u) / length, ribbon: ribbon!, pairs };
}

describe('lengths drawn against authored lengths, in the system\'s own units', () => {
  it("a ribbon's texture repeats every tiling of its own units: at a cue scale that is tiling × scale where it draws", async () => {
    for (const scale of [1, 0.5]) {
      const { uPerUnit, length } = await flown(trail('probe-trail'), scale);
      expect(length).toBeGreaterThan(2 * TILING);
      expect(uPerUnit * TILING * scale * SKILL_FX_SIZE).toBeCloseTo(1, 2);
    }
  });
  it("a ribbon's cutoff is in its own units: at a cue scale it ends at cutoff × scale where it draws", async () => {
    for (const scale of [1, 0.5]) {
      const { length } = await flown(trail('probe-cut', CUTOFF), scale);
      const drawn = CUTOFF * scale * SKILL_FX_SIZE;
      expect(length).toBeLessThanOrEqual(drawn + 1e-6);
      // No longer than its cutoff, and not much shorter: points stand closer than a tenth of it.
      expect(length).toBeGreaterThan(drawn * 0.9);
    }
  });

  // One particle moving at 300 drawn units a second, at cue scales 1 and 0.5.
  const pool = { travel: new Float32Array([300, 0, 0]) } as never;
  it("a quad stretches by its speed in its own units: at half the cue scale it stretches twice as far for the same drawn speed", () => {
    const quad = { directionVelocityScale: 0.01, directionVelocityMinScale: 1, legacySimple: null, quadType: QUAD_TYPE.cameraQuad } as never;
    expect(authoredSpeedOf(pool, 0, 1)).toBe(300);
    expect(authoredSpeedOf(pool, 0, 0.5)).toBe(600);
    expect(stretchOf(pool, 0, quad, 1)).toBeCloseTo(3, 9);
    expect(stretchOf(pool, 0, quad, 0.5)).toBeCloseTo(6, 9);
    expect(stretchOf(pool, 0, quad, SKILL_FX_SIZE)).toBeCloseTo(3 / SKILL_FX_SIZE, 9);
  });
  it('a velocity colour lookup reads the speed in its own units too', () => {
    const emitter = { lookupX: COLOR_LOOKUP.velocity, lookupY: COLOR_LOOKUP.velocity, lookupScales: [0.001, 0.002], lookupOffsets: [0, 0.1] } as never;
    const out = new Float32Array(2);
    colorLookupInto(emitter, pool, 0, 0, out, 0, 0.5);
    expect(out[0]).toBeCloseTo(0.6, 6);
    expect(out[1]).toBeCloseTo(1.3, 6);
  });
});

// Through the real draws: each draw that holds a speed or a width against an authored factor, at cue scales 1 and 0.5.
// The particles fly at their own authored velocity, which a cue scale draws that many times as fast; held in the system's
// own units, every reading below is the same at any scale.
const SPEED = 300, LOOKUP_SCALE = 0.001, STRETCH = 0.01, WIDE = 4, ACROSS = 16;
const velocityLookup = { colorLookUpTypeX: num(2), colorLookUpTypeY: num(2), colorLookUpScales: vec(LOOKUP_SCALE, LOOKUP_SCALE), colorLookUpOffsets: vec(0, 0) };
const mover = (name: string, fields: Record<string, VfxValue>): VfxValue => struct('VfxEmitterDefinitionData', {
  emitterName: { type: 'string', value: name }, rate: constant(num(60)), particleLifetime: constant(num(1)),
  birthScale0: constant(vec(WIDE, WIDE, WIDE)), birthVelocity: constant(vec(SPEED, 0, 0)), texture: { type: 'asset', path: 'synthetic.tex', asset: null },
  ...velocityLookup, ...fields });
/** The largest first channel of `attribute` over the drawn instances (a particle born this step reads no speed yet). */
const most = (mesh: Mesh, attribute: string, count: number, channel = 0) => {
  const at = mesh.geometry.getAttribute(attribute)!;
  return Math.max(...Array.from({ length: count }, (_, i) => at.getComponent(i, channel)));
};
const instances = (mesh: Mesh) => (mesh.geometry as { instanceCount?: number }).instanceCount ?? 0;

describe('the draws read speeds and widths in the system\'s own units', () => {
  it('a camera quad: its velocity colour lookup and its stretch along its speed', async () => {
    for (const scale of [1, 0.5]) {
      const quad = drawnOf(await played(mover('probe-quad', { directionVelocityScale: num(STRETCH), directionVelocityMinScale: num(1) }), scale, 'cast-start'), 'probe-quad');
      const n = instances(quad);
      expect(n).toBeGreaterThan(5);
      expect(most(quad, 'lookup', n)).toBeCloseTo(LOOKUP_SCALE * SPEED, 3);
      // A camera quad stretches its up: drawn up over drawn across is the stretch.
      const size = quad.geometry.getAttribute('size')!;
      const stretch = Math.max(...Array.from({ length: n }, (_, i) => size.getComponent(i, 1) / size.getComponent(i, 0)));
      expect(stretch).toBeCloseTo(STRETCH * SPEED, 3);
    }
  });
  it('a mesh: its velocity colour lookup', async () => {
    for (const scale of [1, 0.5]) {
      const mesh = drawnOf(await played(mover('probe-mesh', { primitive: struct('VfxPrimitiveMesh', { mMesh: struct('VfxMeshDefinitionData', {
        mSimpleMeshName: { type: 'asset', path: 'synthetic.scb', asset: {} } as never }) }) }), scale, 'cast-start'), 'probe-mesh');
      expect(most(mesh, 'lookup', mesh.count)).toBeCloseTo(LOOKUP_SCALE * SPEED, 3);
    }
  });
  it('a beam, plain and segmented: its velocity colour lookup', async () => {
    for (const [kind, scale] of [['VfxPrimitiveBeam', 1], ['VfxPrimitiveBeam', 0.5], ['VfxPrimitiveCameraSegmentBeam', 1], ['VfxPrimitiveCameraSegmentBeam', 0.5]] as const) {
      const beam = drawnOf(await played(mover('probe-beam', { rate: constant(num(30)), primitive: struct(kind, { mBeam: struct('VfxBeamDefinitionData', { mSegments: num(4) }) }) }), scale, 'projectile'), 'probe-beam');
      const lookup = beam.geometry.getAttribute('lookup')!;
      const count = Math.min(lookup.count, beam.geometry.drawRange.count === Infinity ? lookup.count : beam.geometry.drawRange.count);
      expect(count).toBeGreaterThan(0);
      expect(Math.max(...Array.from({ length: count }, (_, i) => lookup.getX(i)))).toBeCloseTo(LOOKUP_SCALE * SPEED, 3);
    }
  });
  it('a planar projection: its velocity colour lookup', async () => {
    for (const scale of [1, 0.5]) {
      const decal = drawnOf(await played(mover('probe-decal', { primitive: struct('VfxPrimitivePlanarProjection', { mProjection: struct('VfxProjectionDefinitionData', {}) }) }), scale, 'cast-start'), 'probe-decal');
      const n = instances(decal);
      expect(n).toBeGreaterThan(5);
      expect(most(decal, 'lookup', n)).toBeCloseTo(LOOKUP_SCALE * SPEED, 3);
    }
  });
  it("a ribbon: its velocity colour lookup, and its texture across its width (tiling's second channel)", async () => {
    const ribbonWith = (name: string) => mover(name, { rate: constant(num(240)),
      primitive: struct('VfxPrimitiveArbitraryTrail', { mTrail: struct('VfxTrailDefinitionData', {
        mBirthTilingSize: struct('ValueVector3', { constantValue: vec(TILING, ACROSS, 0), dynamics: { type: 'null' } }) }) }) });
    for (const scale of [1, 0.5]) {
      const ribbon = drawnOf(await played(ribbonWith('probe-ribbon'), scale, 'cast-start'), 'probe-ribbon');
      const pairs = ribbon.geometry.drawRange.count / 6 + 1;
      expect(pairs).toBeGreaterThan(5);
      const lookup = ribbon.geometry.getAttribute('lookup')!, uv = ribbon.geometry.getAttribute('uv')!;
      expect(Math.max(...Array.from({ length: 2 * pairs }, (_, i) => lookup.getX(i)))).toBeCloseTo(LOOKUP_SCALE * SPEED, 3);
      // Across: the two sides of a point span the width over the tiling's second channel of the texture, at any scale.
      for (let k = 0; k < pairs; k++) expect(Math.abs(uv.getY(2 * k + 1) - uv.getY(2 * k))).toBeCloseTo(WIDE / ACROSS, 4);
    }
  });
});
