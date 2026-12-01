import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { BoxGeometry, PerspectiveCamera, Texture } from 'three';
import { describe, expect, it } from 'vitest';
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
