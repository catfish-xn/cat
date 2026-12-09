import { Camera, Group, Scene, Texture } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { TimelineCue } from '../src/rendering/three-mode/vfx-ltk/timeline';

const built: { options: any }[] = [];
vi.mock('../src/rendering/three-mode/vfx-ltk/particles', async importOriginal => {
  const real: any = await importOriginal();
  return { ...real, createLtkParticles: (prepared: unknown, options: unknown) => { built.push({ options }); return real.createLtkParticles(prepared, options); } };
});
import { createVfxLibrary } from '../src/rendering/three-mode/vfx-ltk/loader';
import { createLtkRuntime } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { syntheticSystem } from './vfx-ltk-synthetic';

// LtkPlayOptions.projectileScale: a play draws its projectile and hit cues that many times their size, its other cues as listed.
const cues: TimelineCue[] = [
  { system: 'sample', event: 'projectile', delay: 0, duration: 0.6, travelSeconds: 0.3, bone: 'ground', targetBone: 'ground', scale: 1.5 },
  { system: 'other', event: 'cast-start', delay: 0, duration: 0.6, main: true },
  { system: 'blast', event: 'hit', delay: 0, duration: 0.6, bone: 'ground', scale: 0.8 },
];
async function scales(extra?: Record<string, unknown>) {
  built.length = 0;
  const index = { version: 1, systems: { sample: 'systems/sample.json', other: 'systems/other.json', blast: 'systems/blast.json' }, assets: { 'synthetic.tex': 'texture.png' }, skills: { vi: cues } };
  const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json') ? index : syntheticSystem(), readTexture: async () => new Texture() });
  const units = new Map(['caster', 'target'].map((id, i) => { const root = new Group(); root.position.set(i * 200, 0, 0); return [id, { root, body: null, alive: true }]; }));
  const runtime = createLtkRuntime(library, new Scene(), id => units.get(id), {});
  await runtime.warm('vi');
  const ok = runtime.play('vi', 'caster', ['target'], 'cast', extra);
  for (let k = 0; k < 30; k++) runtime.update(1 / 30, new Camera());
  runtime.dispose();
  return { ok, scales: built.map(b => [b.options.projectileSeconds !== undefined, b.options.scale]) as [boolean, number][] };
}
describe('vfx-ltk projectileScale', () => {
  it('grows the projectile and the hit, keeps the rest; without it every cue keeps its own size', async () => {
    const plain = await scales();
    expect(plain.ok).toBe(true);
    const grown = await scales({ projectileScale: 1.2 });
    // Built in cue order: the projectile, the cast-start cue, the hit.
    expect(plain.scales.map(([flies]) => flies)).toEqual([true, false, false]);
    expect(grown.scales[0]![1] / plain.scales[0]![1]).toBeCloseTo(1.2, 9);
    expect(grown.scales[1]![1]).toBe(plain.scales[1]![1]);
    expect(grown.scales[2]![1] / plain.scales[2]![1]).toBeCloseTo(1.2, 9);
  });
  it('refuses a scale out of range', async () => {
    expect((await scales({ projectileScale: 0.1 })).ok).toBe(false);
    expect((await scales({ projectileScale: 4 })).ok).toBe(false);
  });
});
