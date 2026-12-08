import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { BoxGeometry, PerspectiveCamera, Texture } from 'three';
import { describe, expect, it } from 'vitest';
import type { SystemModel, ValueCurve } from '../src/rendering/three-mode/vfx-ltk/engine/model/model';
import { readVfxSystem } from '../src/rendering/three-mode/vfx-ltk/engine/parsing/readVfxSystem';
import { createDriver } from '../src/rendering/three-mode/vfx-ltk/engine/simulation/driver';
import { constant, num, syntheticSystem, vec } from './vfx-ltk-synthetic';
import { createVfxLibrary } from '../src/rendering/three-mode/vfx-ltk/loader';
import { createLtkParticles, MESH_BONE_CHILDREN, MESH_BONE_CHILDREN_EXCLUDED, meshJointsOf, pointAnchor, poseJoints } from '../src/rendering/three-mode/vfx-ltk/particles';
import { FX_SCALE } from '../src/rendering/three-mode/vfx-ltk/particles';
const FX_SCALE_OF_TEST = FX_SCALE;

// Children spawned on the bones of a mesh particle's own skeleton ride that particle's joints (particles.ts poseJoints).
// Synthetic pose below; the asset check runs only with VFX_LTK_ROOT (CI has no assets).
describe("children on a mesh particle's own bones", () => {
  // A made-up two-joint pose: 'Wing' stands 10 units along x and 5 up, turning a quarter about y over one second.
  const pose = {
    skeleton: {}, duration: 1, parents: new Int32Array([-1, 0]),
    jointNamed: (name: string) => name.toLowerCase() === 'wing' ? 1 : name.toLowerCase() === 'root' ? 0 : -1,
    localsInto: (_t: number, out: Float32Array) => out,
    worldInto: (slot: number, time: number, out: Float32Array) => {
      const angle = slot === 1 ? time * Math.PI / 2 : 0, c = Math.cos(angle), s = Math.sin(angle);
      out.set([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, slot === 1 ? 10 : 0, slot === 1 ? 5 : 0, 0, 1]);
      return out;
    },
  } as never;
  it("a joint is read in the particle's frame at its age (the skeleton's space is the engine's), scaled with the particle; an unknown bone is none", () => {
    const joints = poseJoints(pose);
    expect(joints('NoSuchBone')).toBeNull();
    const wing = joints('Wing')!;
    expect(wing.originAt(0)).toEqual([10, 5, 0]);
    expect(wing.inParticle).toBe(true);
    const basis = wing.basisInto(1, new Float32Array(9));
    // A quarter turn about y at age 1: the local x column points along -z.
    expect(basis[6]!).toBeCloseTo(-1, 6);
    expect(joints('Wing')).toBe(wing); // one anchor a name
  });
  it('only a mesh emitter whose child set names bones and whose mesh has a pose gets joints, under the key the engine looks up', () => {
    const emitter = (bones: string[]) => ({ childSet: { bones } });
    const prepared = { drawn: [
      { key: '1', emitter: emitter(['Root', 'Wing']) }, { key: '2', emitter: emitter([]) }, { key: '0.0:3', emitter: emitter(['Wing']) }, { key: '4', emitter: emitter(['Wing']) },
    ], poses: new Map([['1', pose], ['2', pose], ['0.0:3', pose]]) } as never;
    expect([...meshJointsOf(prepared).keys()]).toEqual(MESH_BONE_CHILDREN ? ['1', '0.0:3'] : []);
  });
  it('an excluded system (Renata\'s cast, ownership doubtful) gets no joints and stays as before', () => {
    const prepared = { model: { entry: '0xcff69d8a' }, drawn: [{ key: '1', emitter: { childSet: { bones: ['Wing'] } } }], poses: new Map([['1', pose]]) } as never;
    expect(MESH_BONE_CHILDREN_EXCLUDED.has('0xcff69d8a')).toBe(true);
    expect(meshJointsOf(prepared).size).toBe(0);
  });
});

// The engine's side (childBearing, children): a child on a mesh particle's own joint stands at the joint's origin scaled by
// the particle's drawn size on each axis, turned by the particle, read at the particle's age. Synthetic systems only.
describe("a child on a mesh particle's own joint, in the engine", () => {
  const flat = (...values: number[]): ValueCurve => ({ constant: values, keys: [], tables: [] });
  // One parent particle a run, standing still, drawn 2 × 3 × 4; its child set spawns one child on the bone 'Wing'.
  function boneParent(): SystemModel {
    const child = readVfxSystem(syntheticSystem({ lifetime: num(5), birthVelocity: constant(vec(0, 0, 0)) }));
    const parsed = readVfxSystem(syntheticSystem({ birthVelocity: constant(vec(0, 0, 0)), birthScale0: constant(vec(2, 3, 4)) }));
    return { ...parsed, emitters: parsed.emitters.map(e => ({ ...e, rate: flat(1), lifetime: 0.1,
      childSet: { children: [child], bones: ['Wing'], probability: flat(0), onDeath: false, inheritance: null } })) };
  }
  const c = Math.SQRT1_2;
  // The run stands at (7, 0, 0), turned an eighth about y (row-major basis), so the particle is turned with it.
  const turned = { originAt: () => [7, 0, 0] as [number, number, number], basisInto: (_t: number, out: Float32Array) => { out.set([c, 0, c, 0, 1, 0, -c, 0, c]); return out; } };
  const identity = (_t: number, out: Float32Array) => { out.set([1, 0, 0, 0, 1, 0, 0, 0, 1]); return out; };
  function run(wing: { originAt(time: number): [number, number, number]; basisInto(time: number, out: Float32Array): Float32Array; inParticle?: boolean }, frames: number) {
    const driver = createDriver(3, { capacity: 50, seekable: false, childBudget: 100, maxChildren: 8 });
    driver.swap(boneParent());
    driver.steer({ life: 'once', height: 0, joints: null, motion: { kind: 'bone', anchor: turned, target: null } } as never);
    // Keyed as the engine looks a root emitter's mesh joints up (meshJointsOf): its index.
    driver.setMeshJoints(new Map([['0', (name: string) => name === 'Wing' ? wing : null]]));
    for (let frame = 0; frame < frames; frame++) driver.advance(1 / 60);
    const [birth] = driver.births();
    const [child] = driver.sources(birth!.path) as unknown as { origin: Float32Array }[];
    return { driver, origin: [...child!.origin] };
  }
  // Where the child should stand: the run's place plus the turn applied to the joint scaled by the particle's size.
  const expected = (joint: readonly number[]) => {
    const local = [joint[0]! * 2, joint[1]! * 3, joint[2]! * 4];
    return [7 + c * local[0]! + c * local[2]!, local[1]!, -c * local[0]! + c * local[2]!];
  };
  it("stands at the joint scaled by the particle's drawn size on each axis, then turned by the particle", () => {
    const { origin } = run({ originAt: () => [10, 5, 1], basisInto: identity, inParticle: true }, 3);
    expected([10, 5, 1]).forEach((value, axis) => expect(origin[axis]).toBeCloseTo(value, 3));
  });
  it('a joint not marked as in the particle (a host bone) is not scaled by the particle', () => {
    const { origin } = run({ originAt: () => [10, 5, 1], basisInto: identity }, 3);
    [7 + c * 10 + c * 1, 5, -c * 10 + c * 1].forEach((value, axis) => expect(origin[axis]).toBeCloseTo(value, 3));
  });
  it("follows the joint at the particle's age as it moves", () => {
    // The joint walks along z, 60 units a second of the particle's age.
    const { driver, origin } = run({ originAt: time => [10, 5, 1 + 60 * time], basisInto: identity, inParticle: true }, 20);
    const age = driver.time - driver.pool.birthTime[0]!;
    expect(age).toBeGreaterThan(0.2);
    expected([10, 5, 1 + 60 * age]).forEach((value, axis) => expect(origin[axis]).toBeCloseTo(value, 2));
  });
});

// createLtkParticles binds a prepared system's mesh joints to its driver (bindMeshJoints); a synthetic pose and system.
describe("a run's mesh joints are bound when it is made", () => {
  it("a bone child is born on the particle's own pose, not on the host's bones far away", () => {
    const flat = (...values: number[]): ValueCurve => ({ constant: values, keys: [], tables: [] });
    const child = readVfxSystem(syntheticSystem({ lifetime: num(5), birthVelocity: constant(vec(0, 0, 0)) }));
    const parsed = readVfxSystem(syntheticSystem({ birthVelocity: constant(vec(0, 0, 0)) }));
    const model: SystemModel = { ...parsed, emitters: parsed.emitters.map(e => ({ ...e, rate: flat(1), lifetime: 0.1,
      childSet: { children: [child], bones: ['Wing'], probability: flat(0), onDeath: false, inheritance: null } })) };
    const pose = { skeleton: {}, duration: 1, parents: new Int32Array([-1]), jointNamed: (name: string) => name === 'Wing' ? 0 : -1,
      localsInto: (_t: number, out: Float32Array) => out,
      worldInto: (_slot: number, _time: number, out: Float32Array) => { out.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10, 5, 0, 1]); return out; } };
    // The emitter is not drawn here (disabled for drawing only): the run simulates it from the model all the same.
    const prepared = { model, drawn: [{ key: '0', emitter: { ...model.emitters[0]!, disabled: true }, path: '', root: 0, rank: 0 }],
      samplers: new Map(), meshes: new Map(), poses: new Map([['0', pose]]) } as never;
    const fx = createLtkParticles(prepared, { anchor: pointAnchor([0, 0, 0]), target: null, joints: () => pointAnchor([3000, 0, 0]), duration: 1, seed: 1 } as never);
    const camera = new PerspectiveCamera();
    for (let frame = 0; frame < 3; frame++) fx.update(1 / 60, camera);
    const [birth] = fx.driver.births();
    const [born] = fx.driver.sources(birth!.path) as unknown as { origin: Float32Array }[];
    // On its own pose: 10 along x from the particle times its size; the host's bone stands thousands of units off.
    expect(Math.abs(born!.origin[0]!)).toBeLessThan(200);
    expect(Math.abs(born!.origin[0]!)).toBeGreaterThan(1);
  });
});

const root = process.env.VFX_LTK_ROOT;
describe.skipIf(!root)("children on a mesh particle's own bones in the exported assets (VFX_LTK_ROOT)", () => {
  it("Swain's crows carry their trails; Renata's cast is left as before", async () => {
    const assets = dirname(root!.replace(/\/$/, '')) + '/';
    const library = createVfxLibrary('/root/', { readJson: async (url: string) => JSON.parse(readFileSync(assets + url.replace(/^\/root\//, ''), 'utf8')),
      readTexture: async () => new Texture(), readMesh: async () => new BoxGeometry(1, 1, 1),
      readBinary: async (url: string) => { const b = readFileSync(assets + url.replace(/^\/root\//, '')); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } } as never);
    expect(meshJointsOf(await (await library.champion('renata'))!.load('cff69d8a')).size).toBe(0);
    for (const [champion, system] of [['swain', '3d2697ac']] as const) {
      const one = await library.champion(champion);
      const prepared = await one!.load(system);
      expect(meshJointsOf(prepared).size, system).toBeGreaterThan(0);
      // The run stands at the origin; its host's bones (which share the crows' bone names) stand far off, at 3000 on x.
      const here = pointAnchor([0, 0, 0]), host = pointAnchor([3000, 0, 0]);
      const fx = createLtkParticles(prepared, { anchor: here, target: null, joints: () => host, duration: 2, seed: 1, childRoom: { budget: 4096, most: 64 } } as never);
      const driver = fx.driver, camera = new PerspectiveCamera();
      const origins: number[] = [];
      for (let at = 0; at < 1; at += 1 / 60) {
        fx.update(1 / 60, camera);
        for (const birth of driver.births()) for (const source of driver.sources(birth.path)) origins.push(source.origin[0]!);
      }
      // Children were born, every one on the particles' own bones near the run, none on the host's far bones.
      expect(origins.length, system).toBeGreaterThan(0);
      expect(Math.max(...origins.map(Math.abs)), system).toBeLessThan(3000 / FX_SCALE_OF_TEST / 2);
    }
  });
});
