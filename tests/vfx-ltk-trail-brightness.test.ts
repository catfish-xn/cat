import { Camera, Group, Scene, Texture } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { TimelineCue } from '../src/rendering/three-mode/vfx-ltk/timeline';

// Every draw's gain (withDrawFade's third argument), as the particle sets ask for it.
const gains: number[] = [];
vi.mock('../src/rendering/three-mode/vfx-ltk/engine/simulation/particleRead', async importOriginal => {
  const real: any = await importOriginal();
  return { ...real, withDrawFade: (fade: number, draw: () => void, gain = 1) => { gains.push(gain); return real.withDrawFade(fade, draw, gain); } };
});
const reusedHook: { calls: unknown[] | null } = { calls: null };
vi.mock('../src/rendering/three-mode/vfx-ltk/particles', async importOriginal => {
  const real: any = await importOriginal();
  return { ...real, createLtkParticles: (prepared: unknown, options: unknown) => {
    const fx = real.createLtkParticles(prepared, options), reuse = fx.reuse.bind(fx);
    fx.reuse = (next: unknown) => { reusedHook.calls?.push(next); return reuse(next); };
    return fx;
  } };
});
import { createVfxLibrary, parseIndex } from '../src/rendering/three-mode/vfx-ltk/loader';
import { createLtkRuntime } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { nameHash } from '../src/rendering/three-mode/vfx-ltk/binHash';
import type { VfxSystem } from '../src/rendering/three-mode/vfx-ltk/bindings';
import { CUE_EXTRA_SKILLS, MALZAHAR_WAVE_DENSITY, MALZAHAR_WAVE_TRAIL_BRIGHTNESS } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { constant, num, struct, vec } from './vfx-ltk-synthetic';

// Synthetic: one emitter whose emission follows the system's travel (a trail) and one that does not.
const emitter = (name: string, fields: Record<string, any>) => struct('VfxEmitterDefinitionData', {
  emitterName: { type: 'string', value: name }, rate: constant(num(30)), lifetime: num(1), particleLifetime: constant(num(0.5)),
  birthScale0: constant(vec(4, 4, 4)), birthColor: constant(vec(0.5, 0.75, 1, 1)), texture: { type: 'asset', path: 'synthetic.tex', asset: null }, ...fields });
const system = (): VfxSystem => ({ entry: nameHash('synthetic'), name: 'synthetic-only', classHash: nameHash('VfxSystemDefinitionData'),
  class: 'VfxSystemDefinitionData', materials: [], root: struct('VfxSystemDefinitionData', { complexEmitterDefinitionData: { type: 'container', items: [
    emitter('plain', {}),
    emitter('trail', { rateByVelocityFunction: struct('ValueVector2', { constantValue: { type: 'vector', values: [1, 0] } }), MaximumRateByVelocity: num(200) }),
  ] } }) });
const flight = (extra: Partial<TimelineCue>): TimelineCue => ({ system: 'sample', event: 'projectile', delay: 0, duration: 0.6, travelSeconds: 0.5, bone: 'ground', targetBone: 'ground', ...extra });
const index = (cues: readonly TimelineCue[]) => ({ version: 1, systems: { sample: 'systems/sample.json' }, assets: { 'synthetic.tex': 'texture.png' }, skills: { vi: cues } });

async function gainsOf(cue: TimelineCue): Promise<number[]> {
  const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json') ? index([cue]) : system(), readTexture: async () => new Texture() });
  const units = new Map(['caster', 'target'].map((id, i) => { const root = new Group(); root.position.set(i * 300, 0, 0); return [id, { root, body: null, alive: true }]; }));
  const runtime = createLtkRuntime(library, new Scene(), id => units.get(id), {});
  await runtime.warm('vi');
  expect(runtime.play('vi', 'caster', ['target'])).toBe(true);
  gains.length = 0;
  for (let f = 0; f < 6; f++) runtime.update(1 / 30, new Camera());
  runtime.dispose();
  return [...gains];
}

describe('vfx-ltk trailBrightness: brighter trails, nothing else', () => {
  it('without it every draw keeps the cue brightness, as before', async () => {
    expect(new Set(await gainsOf(flight({})))).toEqual(new Set([1]));
    expect(new Set(await gainsOf(flight({ brightness: 1.5 })))).toEqual(new Set([1.5]));
  });

  it('with it only the trail draws are brighter, times the cue brightness', async () => {
    expect(new Set(await gainsOf(flight({ trailBrightness: 2 })))).toEqual(new Set([1, 2]));
    expect(new Set(await gainsOf(flight({ brightness: 1.5, trailBrightness: 2 })))).toEqual(new Set([1.5, 3]));
  });

  it('a reused particle set takes the new play\'s trail brightness, not the last one\'s', async () => {
    const bright = flight({ trailBrightness: 2 }), plain = flight({});
    const index2 = { version: 1, systems: { sample: 'systems/sample.json' }, assets: { 'synthetic.tex': 'texture.png' }, skills: { vi: [bright], 'vi-plain': [plain] } };
    const reused: unknown[] = [];
    const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json') ? index2 : system(), readTexture: async () => new Texture() });
    const units = new Map(['caster', 'target'].map((id, i) => { const root = new Group(); root.position.set(i * 300, 0, 0); return [id, { root, body: null, alive: true }]; }));
    const runtime = createLtkRuntime(library, new Scene(), id => units.get(id), {});
    await runtime.warm('vi');
    expect(runtime.play('vi', 'caster', ['target'])).toBe(true);
    for (let f = 0; f < 40; f++) runtime.update(1 / 30, new Camera()); // runs to its end and goes back to the pool
    reusedHook.calls = reused;
    expect(runtime.play('vi', 'caster', ['target'], 'cast', { skill: 'vi-plain' })).toBe(true);
    gains.length = 0;
    for (let f = 0; f < 6; f++) runtime.update(1 / 30, new Camera());
    reusedHook.calls = null;
    expect(reused.length).toBeGreaterThan(0); // the pooled set was reused
    expect(new Set(gains)).toEqual(new Set([1]));
    runtime.dispose();
  });

  it('parses only a positive value up to 4', () => {
    expect(() => parseIndex(index([flight({ trailBrightness: 2.5 })]))).not.toThrow();
    expect(() => parseIndex(index([flight({ trailBrightness: 0 })]))).toThrow();
    expect(() => parseIndex(index([flight({ trailBrightness: 5 })]))).toThrow();
  });

  it("Malzahar's 3-star waves give their thinned trail back the light the thinning took", () => {
    expect(MALZAHAR_WAVE_TRAIL_BRIGHTNESS).toBeCloseTo(1 / MALZAHAR_WAVE_DENSITY.missile, 9);
    for (const cue of CUE_EXTRA_SKILLS['malzahar-wave']!.filter(c => c.system === '7d0f4b1e')) expect(cue.trailBrightness).toBe(MALZAHAR_WAVE_TRAIL_BRIGHTNESS);
    for (const cue of CUE_EXTRA_SKILLS['malzahar-wall']!) expect(cue.trailBrightness).toBeUndefined();
  });
});
