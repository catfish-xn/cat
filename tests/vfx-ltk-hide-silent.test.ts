import { Camera, Group, Scene, Texture } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { VfxSystem, VfxValue } from '../src/rendering/three-mode/vfx-ltk/bindings';
import { nameHash } from '../src/rendering/three-mode/vfx-ltk/binHash';
import { constant, num, struct, vec } from './vfx-ltk-synthetic';

// TimelineCue.hideSilent: the emitters `hide` names neither emit nor hold particle room. Synthetic values only.
const made: { prepared: any; fx: any }[] = [];
vi.mock('../src/rendering/three-mode/vfx-ltk/particles', async importOriginal => {
  const real: any = await importOriginal();
  return { ...real, createLtkParticles: (prepared: unknown, options: unknown) => { const fx = real.createLtkParticles(prepared, options); made.push({ prepared, fx }); return fx; } };
});
import { createVfxLibrary } from '../src/rendering/three-mode/vfx-ltk/loader';
import { createLtkRuntime, needKey } from '../src/rendering/three-mode/vfx-ltk/runtime';

const emitter = (name: string): VfxValue => struct('VfxEmitterDefinitionData', {
  emitterName: { type: 'string', value: name }, rate: constant(num(60)), particleLifetime: constant(num(1)),
  birthScale0: constant(vec(4, 4, 4)), texture: { type: 'asset', path: 'synthetic.tex', asset: null } });
const SYSTEM: VfxSystem = { entry: nameHash('synthetic'), name: 'synthetic-only', classHash: nameHash('VfxSystemDefinitionData'),
  class: 'VfxSystemDefinitionData', materials: [], root: struct('VfxSystemDefinitionData', { complexEmitterDefinitionData: { type: 'container', items: [emitter('keep'), emitter('gone')] } }) };

async function particlesOf(skill: 'silent' | 'plain') {
  made.length = 0;
  const skills = {
    silent: [{ system: 'sample', event: 'cast-start', delay: 0, duration: 1, hide: ['gone'], hideSilent: true }],
    plain: [{ system: 'sample', event: 'cast-start', delay: 0, duration: 1, hide: ['gone'] }],
  };
  const library = createVfxLibrary('/root/', { readJson: async (url: string) => url.endsWith('index.json')
    ? { version: 1, systems: { sample: 'systems/sample.json' }, assets: { 'synthetic.tex': 'texture.png' }, skills } : SYSTEM, readTexture: async () => new Texture() });
  const scene = new Scene(), root = new Group(); scene.add(root);
  const runtime = createLtkRuntime(library, scene, () => ({ root, body: null, alive: true }) as never, {});
  await runtime.warm(skill);
  expect(runtime.play(skill, 'u', [], 'cast')).toBe(true);
  for (let f = 0; f < 20; f++) runtime.update(1 / 60, new Camera());
  const { prepared, fx } = made[0]!;
  const names = Array.from({ length: fx.driver.pool.count }, (_, i) => prepared.model.emitters[fx.driver.pool.emitter[i]].name as string);
  return { keep: names.filter(n => n === 'keep').length, gone: names.filter(n => n === 'gone').length };
}

describe('hideSilent', () => {
  it('a hidden emitter still emits undrawn by default; with hideSilent it emits nothing', async () => {
    const plain = await particlesOf('plain'), silent = await particlesOf('silent');
    expect(plain.gone).toBeGreaterThan(0);
    expect(silent.gone).toBe(0);
    expect(silent.keep).toBe(plain.keep);
  });
  it('is measured and reserved apart from the same system drawn whole', () => {
    expect(needKey({ system: 'sample', hide: ['gone'], hideSilent: true })).not.toBe(needKey({ system: 'sample', hide: ['gone'] }));
    expect(needKey({ system: 'sample', hide: ['gone'] })).toBe('sample');
  });
});
