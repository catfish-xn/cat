import { Camera, Group, Scene, Texture } from 'three';
import { describe, expect, it, vi } from 'vitest';

// Each particle set the runtime builds, with whether it was stopped (a run tied to its caster is stopped when the caster dies).
const built: { fx: any; stopped: boolean }[] = [];
vi.mock('../src/rendering/three-mode/vfx-ltk/particles', async importOriginal => {
  const real: any = await importOriginal();
  return { ...real, createLtkParticles: (prepared: unknown, options: any) => {
    const fx = real.createLtkParticles(prepared, options), entry = { fx, stopped: false };
    const stop = fx.stop.bind(fx); fx.stop = () => { entry.stopped = true; return stop(); };
    built.push(entry); return fx;
  } };
});
import { createVfxLibrary } from '../src/rendering/three-mode/vfx-ltk/loader';
import { createLtkRuntime } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { CUE_EXTRA_SKILLS, CUE_OVERRIDES } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { NAMI_WAVE } from '../src/rendering/three-mode/vfx-ltk/nami-bounce';
import { syntheticSystem } from './vfx-ltk-synthetic';

// Projectiles the rules still land after their caster dies (12-09): Silco's jar, Maddie's shots, Cassiopeia's comet and
// Nami's wave once released. Each is played from the repository's own lists, so dropping its flight flag fails here.
const JAR = '2b0232bc', SHOT = 'f0aa0d95', COMET = '9f19f946', WAVE = 'a64f66ee';
const lists = [CUE_OVERRIDES.silco!, CUE_OVERRIDES.nami!, CUE_OVERRIDES.maddie!, CUE_OVERRIDES.cassiopeia!, CUE_EXTRA_SKILLS['maddie-shot']!, CUE_EXTRA_SKILLS['cassiopeia-bolt']!];
const systems = Object.fromEntries(lists.flat().map(cue => [cue.system, `systems/${cue.system}.json`]));

async function setup() {
  built.length = 0;
  const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json')
    ? { version: 1, systems, assets: { 'synthetic.tex': 'texture.png' },
      skills: { silco: [...CUE_OVERRIDES.silco!], nami: [...CUE_OVERRIDES.nami!], maddie: [...CUE_OVERRIDES.maddie!], cassiopeia: [...CUE_OVERRIDES.cassiopeia!] } }
    : syntheticSystem(), readTexture: async () => new Texture() });
  const scene = new Scene(), units = new Map<string, { root: Group; body: null; alive: boolean; disposed?: boolean }>();
  ['caster', 'a'].forEach((id, i) => { const root = new Group(); root.position.set(10 + i * 120, 0, 20 + i * 60); scene.add(root); root.updateMatrixWorld(); units.set(id, { root, body: null, alive: true }); });
  const runtime = createLtkRuntime(library, scene, id => units.get(id), {});
  for (const champion of ['silco', 'nami', 'maddie', 'cassiopeia']) await runtime.warm(champion);
  const camera = new Camera(), step = (seconds: number) => { for (let t = 0; t < seconds - 1e-9; t += 1 / 60) runtime.update(1 / 60, camera); };
  const dies = (id: string) => { units.get(id)!.alive = false; runtime.stopUnit(id); };
  const runs = (system: string) => built.filter(entry => String(entry.fx.object.userData.poolKey).split('\n')[0] === system);
  return { runtime, step, dies, runs };
}

describe('a projectile the rules land after its caster dies flies on to its landing (12-09)', () => {
  it("Silco's jar, thrown, flies on when he dies", async () => {
    const { runtime, step, dies, runs } = await setup();
    expect(runtime.play('silco', 'caster', ['a'], 'cast')).toBe(true);
    step(0.3); expect(runs(JAR)).toHaveLength(1);
    dies('caster'); step(0.2);
    expect(runs(JAR)[0]!.stopped).toBe(false);
  });
  it("Maddie's shot in flight flies on when she dies", async () => {
    const { runtime, step, dies, runs } = await setup();
    expect(runtime.play('maddie', 'caster', ['a'], 'passive', { skill: 'maddie-shot', flightSeconds: 0.4 })).toBe(true);
    step(0.1); expect(runs(SHOT)).toHaveLength(1);
    dies('caster'); step(0.2);
    expect(runs(SHOT)[0]!.stopped).toBe(false);
  });
  it("Cassiopeia's comet in flight flies on when she dies", async () => {
    const { runtime, step, dies, runs } = await setup();
    expect(runtime.play('cassiopeia', 'caster', ['a'], 'passive', { skill: 'cassiopeia-bolt', flightSeconds: 0.5 })).toBe(true);
    step(0.1); expect(runs(COMET)).toHaveLength(1);
    dies('caster'); step(0.3);
    expect(runs(COMET)[0]!.stopped).toBe(false);
  });
  it("Nami's wave, once released, flies on to her target when she dies; one not yet released goes with her, as the rules cancel it", async () => {
    const released = await setup();
    expect(released.runtime.play('nami', 'caster', ['a'], 'cast')).toBe(true);
    released.step(NAMI_WAVE.releaseTicks / 20 + 0.1); expect(released.runs(WAVE)).toHaveLength(1);
    released.dies('caster'); released.step(0.2);
    expect(released.runs(WAVE)[0]!.stopped).toBe(false);
    const held = await setup();
    expect(held.runtime.play('nami', 'caster', ['a'], 'cast')).toBe(true);
    held.step(NAMI_WAVE.releaseTicks / 20 - 0.1); held.dies('caster'); held.step(0.5);
    expect(held.runs(WAVE)).toHaveLength(0);
  });
});
