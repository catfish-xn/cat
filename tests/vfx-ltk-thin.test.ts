import { Camera, Group, Scene, Texture } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { VfxSystem, VfxValue } from '../src/rendering/three-mode/vfx-ltk/bindings';
import { nameHash } from '../src/rendering/three-mode/vfx-ltk/binHash';
import { constant, num, struct, vec } from './vfx-ltk-synthetic';

// TimelineCue.thin: only the named emitters, at any depth, emit fewer particles, and the cue reserves less. Synthetic only.
const made: { prepared: any; fx: any }[] = [];
vi.mock('../src/rendering/three-mode/vfx-ltk/particles', async importOriginal => {
  const real: any = await importOriginal();
  return { ...real, createLtkParticles: (prepared: unknown, options: unknown) => { const fx = real.createLtkParticles(prepared, options); made.push({ prepared, fx }); return fx; } };
});
import { createVfxLibrary } from '../src/rendering/three-mode/vfx-ltk/loader';
import { createLtkRuntime, needKey, withThin } from '../src/rendering/three-mode/vfx-ltk/runtime';

const emitter = (name: string): VfxValue => struct('VfxEmitterDefinitionData', {
  emitterName: { type: 'string', value: name }, rate: constant(num(60)), particleLifetime: constant(num(1)),
  birthScale0: constant(vec(4, 4, 4)), texture: { type: 'asset', path: 'synthetic.tex', asset: null } });
const SYSTEM: VfxSystem = { entry: nameHash('synthetic'), name: 'synthetic-only', classHash: nameHash('VfxSystemDefinitionData'),
  class: 'VfxSystemDefinitionData', materials: [], root: struct('VfxSystemDefinitionData', { complexEmitterDefinitionData: { type: 'container', items: [emitter('keep'), emitter('spray')] } }) };

async function run(skill: 'thin' | 'plain') {
  made.length = 0;
  const skills = {
    thin: [{ system: 'sample', event: 'cast-start', delay: 0, duration: 1, thin: { spray: 0.25 } }],
    plain: [{ system: 'sample', event: 'cast-start', delay: 0, duration: 1 }],
  };
  const library = createVfxLibrary('/root/', { readJson: async (url: string) => url.endsWith('index.json')
    ? { version: 1, systems: { sample: 'systems/sample.json' }, assets: { 'synthetic.tex': 'texture.png' }, skills } : SYSTEM, readTexture: async () => new Texture() });
  const scene = new Scene(), root = new Group(); scene.add(root);
  const budget = { live: 0, max: 2000 };
  const runtime = createLtkRuntime(library, scene, () => ({ root, body: null, alive: true }) as never, { budget });
  await runtime.warm(skill);
  expect(runtime.play(skill, 'u', [], 'cast')).toBe(true);
  for (let f = 0; f < 30; f++) runtime.update(1 / 60, new Camera());
  const { prepared, fx } = made[0]!;
  const names = Array.from({ length: fx.driver.pool.count }, (_, i) => prepared.model.emitters[fx.driver.pool.emitter[i]].name as string);
  return { keep: names.filter(n => n === 'keep').length, spray: names.filter(n => n === 'spray').length, reserved: budget.live };
}

describe('thin', () => {
  it('only the named emitter thins out, and the run reserves less of the shared budget', async () => {
    const plain = await run('plain'), thin = await run('thin');
    expect(plain.spray).toBeGreaterThan(12);
    expect(thin.spray).toBeLessThanOrEqual(Math.ceil(plain.spray / 2));
    expect(thin.spray).toBeGreaterThan(0);
    expect(thin.keep).toBe(plain.keep);
    expect(thin.reserved).toBeLessThan(plain.reserved);
  });
  it("reaches an emitter inside a child system, leaving the others' rates", () => {
    const child = { emitters: [{ name: 'spray', rateScale: 1, childSet: null }, { name: 'other', rateScale: 1, childSet: null }] };
    const prepared = { model: { emitters: [{ name: 'parent', rateScale: 1, childSet: { children: [child, null] } }] } } as never;
    const view: any = withThin(prepared, { spray: 0.5 });
    expect(view.model.emitters[0].rateScale).toBe(1);
    expect(view.model.emitters[0].childSet.children[0].emitters.map((e: any) => e.rateScale)).toEqual([0.5, 1]);
    expect(view.model.emitters[0].childSet.children[1]).toBeNull();
    expect(withThin(prepared, { spray: 0.5 })).toBe(view); // one view a list
    expect(withThin(prepared, undefined)).toBe(prepared);
  });
  it('is measured and reserved apart from the same system drawn whole', () => {
    expect(needKey({ system: 'sample', thin: { spray: 0.5 } })).not.toBe(needKey({ system: 'sample' }));
    expect(needKey({ system: 'sample', thin: { spray: 0.5 } })).not.toBe(needKey({ system: 'sample', thin: { spray: 0.75 } }));
    expect(needKey({ system: 'sample' })).toBe('sample');
  });
});
