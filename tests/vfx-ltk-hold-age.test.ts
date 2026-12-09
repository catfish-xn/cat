// Particles held at an age (EmitterModel.holdAgeAt, cue-overrides.ts EMITTER_AGES_HELD) stay alive past their own life while
// their run goes on, and age on and go once it stops. Synthetic systems, no assets: the held layer is named as in the list
// for Viktor's storm field, so the loader holds it.
import { Camera, Group, Scene, Texture } from 'three';
import { describe, expect, it, vi } from 'vitest';
const built: any[] = [];
vi.mock('../src/rendering/three-mode/vfx-ltk/particles', async importOriginal => {
  const real: any = await importOriginal();
  return { ...real, createLtkParticles: (p: unknown, o: unknown) => { const fx = real.createLtkParticles(p, o); built.push(fx); return fx; } };
});
import { createVfxLibrary } from '../src/rendering/three-mode/vfx-ltk/loader';
import { createLtkRuntime } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { EMITTER_AGES_HELD } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { constant, num, syntheticSystem } from './vfx-ltk-synthetic';

const FIELD = 'c4ef93f3';
const heldName = Object.keys(EMITTER_AGES_HELD[FIELD]!)[0]!;

async function play(emitterName: string) {
  built.length = 0;
  // Emits for its first 0.2 s; each particle lives 1.5 s on its own.
  const system = syntheticSystem({ emitterName: { type: 'string', value: emitterName }, particleLifetime: constant(num(1.5)) });
  const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json')
    ? { version: 1, systems: { [FIELD]: 'systems/field.json' }, assets: { 'synthetic.tex': 'a.png' },
      skills: { field: [{ system: FIELD, event: 'cast-start', delay: 0, duration: 4, stopAfter: 3 }] } }
    : system, readTexture: async () => new Texture() });
  const units = new Map([['v', { root: new Group(), body: null, alive: true, disposed: false }]]);
  const runtime = createLtkRuntime(library, new Scene(), id => units.get(id) as never);
  await runtime.warm('field');
  expect(runtime.play('field', 'v', [])).toBe(true);
  const camera = new Camera();
  const live = () => { const fx = built.find(f => f.object.userData.ltkSystem === FIELD); return fx ? fx.driver.pool.count as number : 0; };
  const run = (seconds: number) => { for (let t = 0; t < seconds - 1e-9; t += 1 / 60) runtime.update(1 / 60, camera); };
  return { runtime, live, run };
}

describe('particles held at an age until their run stops', () => {
  it('a held layer outlives its particles\' own life while the run goes on, then ages on and goes after it stops', async () => {
    const { runtime, live, run } = await play(heldName);
    run(0.5); const first = live(); expect(first).toBeGreaterThan(0);
    run(2); expect(live()).toBe(first); // 2.5 s in: past their own 1.5 s life, all still there
    run(1); // the run stops at 3 s
    run(1.2); expect(live()).toBe(0); // aged on from 1 s: gone half a second after the stop
    runtime.dispose();
  });
  it('a layer not on the list lives its own life', async () => {
    const { runtime, live, run } = await play('not-held');
    run(0.5); expect(live()).toBeGreaterThan(0);
    run(1.5); expect(live()).toBe(0); // 2 s in: past every particle's 1.5 s life
    runtime.dispose();
  });
});
