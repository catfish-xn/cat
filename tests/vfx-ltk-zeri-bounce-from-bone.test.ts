import { Camera, Group, Object3D, Scene, Texture } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { TimelineCue } from '../src/rendering/three-mode/vfx-ltk/timeline';

// Each particle set the runtime builds, with the options it was built with (as in vfx-ltk-row-projectile.test.ts).
const built: { options: any }[] = [];
vi.mock('../src/rendering/three-mode/vfx-ltk/particles', async importOriginal => {
  const real: any = await importOriginal();
  return { ...real, createLtkParticles: (prepared: unknown, options: unknown) => { built.push({ options }); return real.createLtkParticles(prepared, options); } };
});
import { createVfxLibrary } from '../src/rendering/three-mode/vfx-ltk/loader';
import { createLtkRuntime } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { FX_SCALE } from '../src/rendering/three-mode/vfx-ltk/particles';
import { AXIS_SIGN } from '../src/rendering/three-mode/vfx-ltk/space';
import { CUE_EXTRA_SKILLS } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { syntheticSystem } from './vfx-ltk-synthetic';

// Zeri's bounce arc (CUE_EXTRA_SKILLS zeri-bounce) through the real runtime: it leaves her main target's chest bone, not the
// spot that target stands on. Synthetic system and units (made-up places).
const CHEST = 'C_BUFFBONE_GLB_CHEST_LOC';
const arc = CUE_EXTRA_SKILLS['zeri-bounce']!.find(cue => cue.event === 'projectile')!;

describe('Zeri spark bounce: its arc leaves the main target\'s chest', () => {
  it('starts at the chest bone, above where that target stands', async () => {
    built.length = 0;
    // The shipped cues (the loader lays CUE_EXTRA_SKILLS over the index), drawn with a synthetic system.

    const systems = Object.fromEntries(CUE_EXTRA_SKILLS['zeri-bounce']!.map(cue => [cue.system, 'systems/sample.json']));
    const index = { version: 1, systems, assets: { 'synthetic.tex': 'texture.png' }, skills: { zeri: [{ system: arc.system, event: 'cast-start', delay: 0, duration: 1 }] as TimelineCue[] } };
    const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json') ? index : syntheticSystem(), readTexture: async () => new Texture() });
    const scene = new Scene();
    const unit = (x: number, chestHeight?: number) => {
      const root = new Group(), body = new Object3D(); root.position.set(x, 0, 40); root.add(body);
      if (chestHeight !== undefined) { const chest = new Object3D(); chest.name = CHEST; chest.position.set(0, chestHeight, 0); body.add(chest); }
      scene.add(root); root.updateMatrixWorld(true);
      return { root, body, alive: true };
    };
    const units = new Map([['z', unit(0)], ['a', unit(100, 60)], ['b', unit(220, 60)]]);
    const runtime = createLtkRuntime(library, scene, id => units.get(id), {});
    await runtime.warm('zeri');
    expect(runtime.play('zeri', 'z', ['a', 'b'], 'passive', { skill: 'zeri-bounce', snapshotTargets: true })).toBe(true);
    for (let f = 0; f < 10; f++) runtime.update(1 / 30, new Camera());
    const flights = built.filter(entry => entry.options.projectileSeconds !== undefined);
    expect(flights).toHaveLength(1);
    expect(arc.fromBone).toBe(CHEST);
    const start = flights[0]!.options.anchor.originAt(0) as number[];
    const toSystem = (x: number, y: number, z: number) => [x * AXIS_SIGN[0] / FX_SCALE, y / FX_SCALE, z / FX_SCALE];
    const [cx, cy, cz] = toSystem(100, 60, 40), [sx, sy, sz] = toSystem(100, 0, 40);
    expect(start[0]).toBeCloseTo(cx, 6); expect(start[1]).toBeCloseTo(cy, 6); expect(start[2]).toBeCloseTo(cz, 6);
    // Not the spot it stands on.
    expect(Math.hypot(start[0]! - sx, start[1]! - sy, start[2]! - sz)).toBeGreaterThan(1e-3);
    runtime.dispose();
  });
});
