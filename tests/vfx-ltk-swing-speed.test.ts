// Synthetic systems and cues (made-up names, delays and lives), except one check, which reads which of Warwick's cues are marked.
import { warwickSkills } from '../src/rendering/three-mode/vfx-ltk/champions/warwick';
import { Camera, Group, Scene, Texture } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createVfxLibrary, parseIndex } from '../src/rendering/three-mode/vfx-ltk/loader';
import type { TimelineCue } from '../src/rendering/three-mode/vfx-ltk/timeline';
import { createLtkRuntime, swingSpeed, SWING_SPEED_RANGE, type VfxUnit } from '../src/rendering/three-mode/vfx-ltk/runtime';
import * as particles from '../src/rendering/three-mode/vfx-ltk/particles';
import { syntheticSystem } from './vfx-ltk-synthetic';

const marked: TimelineCue = { system: 'slash', action: 'attack', event: 'hit', delay: .2, duration: 1, swingSpeed: true };
const plain: TimelineCue = { system: 'slash', action: 'attack', event: 'hit', delay: .2, duration: 1 };
const runtimes: ReturnType<typeof createLtkRuntime>[] = [];
afterEach(() => { runtimes.splice(0).forEach(runtime => runtime.dispose()); vi.restoreAllMocks(); });

async function setup(cue: TimelineCue) {
  const library = createVfxLibrary('/synthetic/', {
    readJson: async url => url.endsWith('index.json') ? { version: 1, systems: { slash: 'slash.json' }, assets: { 'synthetic.tex': 'texture.png' },
      skills: { swinger: [cue] } } : syntheticSystem(),
    readTexture: async () => new Texture(),
  });
  const units = new Map<string, VfxUnit>(['self', 'foe'].map((id, i) => {
    const root = new Group(); root.position.set(i * 100, 0, 0); root.updateMatrixWorld(true);
    return [id, { root, body: null, alive: true }];
  }));
  const scene = new Scene();
  const runtime = createLtkRuntime(library, scene, id => units.get(id), { budget: { live: 0, max: 1500 } }); runtimes.push(runtime);
  await runtime.warm('swinger');
  return { runtime, scene };
}
/** Frame by frame: which systems are on the scene and how many particles each run has live. */
async function frames(cue: TimelineCue, speed: number | undefined, step: number, count: number) {
  vi.restoreAllMocks();
  const made: particles.LtkParticles[] = [];
  const create = particles.createLtkParticles;
  vi.spyOn(particles, 'createLtkParticles').mockImplementation((...args) => { const fx = create(...args); made.push(fx); return fx; });
  const { runtime, scene } = await setup(cue), camera = new Camera();
  expect(runtime.play('swinger', 'self', ['foe'], 'attack', speed === undefined ? undefined : { speed })).toBe(true);
  const log: string[] = [];
  for (let i = 0; i < count; i++) {
    runtime.update(step, camera);
    log.push(`${scene.children.filter(o => o.userData.ltkSystem).length}:${made.map(fx => fx.driver.pool.count).join(',')}`);
  }
  return log;
}

describe('a play\'s swing speed (LtkPlayOptions.speed) on cues marked swingSpeed', () => {
  it('without it, at 1, or on a cue not marked, a play runs frame by frame as an unmarked cue always did', async () => {
    const before = await frames(plain, undefined, 1 / 60, 90);
    expect(before.some(f => f.startsWith('1:'))).toBe(true);
    expect(await frames(marked, undefined, 1 / 60, 90)).toEqual(before);
    expect(await frames(marked, 1, 1 / 60, 90)).toEqual(before);
    expect(await frames(plain, 3, 1 / 60, 90)).toEqual(before);
  });

  it('at 2, a marked cue starts at its own delay (the swing times that), lasts half its life, and its particles run twice as fast', async () => {
    const fast = await frames(marked, 2, .05, 20), slow = await frames(marked, undefined, .1, 16);
    expect(fast[2]).toMatch(/^0:/); expect(fast[3]).toMatch(/^1:/); // on at 0.2 s, its own delay
    expect(slow[0]).toMatch(/^0:/); expect(slow[1]).toMatch(/^1:/); // the same at 1x
    // From its start, each 0.05 s at 2x moves its particles as 0.1 s at 1x does.
    for (let k = 0; k < 8; k++) expect(fast[3 + k], `${k}`).toEqual(slow[1 + k]);
    expect(fast[12]).toMatch(/^1:/); expect(fast[13]).toMatch(/^0:/); // off at 0.7 s: started at 0.2 s, half its 1 s life
  });

  it('a marked cue that starts late in a long frame catches up its particles at its swing speed', async () => {
    const run = async (cue: TimelineCue, speed: number) => {
      vi.restoreAllMocks();
      const firsts: number[] = [], create = particles.createLtkParticles;
      vi.spyOn(particles, 'createLtkParticles').mockImplementation((...args) => {
        const fx = create(...args), update = fx.update.bind(fx); let seen = false;
        fx.update = (seconds, camera) => { if (!seen) { seen = true; firsts.push(seconds); } return update(seconds, camera); };
        return fx;
      });
      const { runtime } = await setup(cue);
      expect(runtime.play('swinger', 'self', ['foe'], 'attack', { speed })).toBe(true);
      runtime.update(0.5, new Camera()); // due at 0.2 s, started 0.3 s late in one long frame
      return firsts[0];
    };
    expect(await run(marked, 2)).toBeCloseTo(0.6, 6); // 0.3 s late at twice the speed
    expect(await run(plain, 2)).toBeCloseTo(0.3, 6); // an unmarked cue catches up at its own pace
  });

  it('the index takes swingSpeed only as true or false, and only on an attack cue', async () => {
    const index = (cue: Record<string, unknown>) => ({ version: 1, systems: { slash: 'slash.json' }, assets: {}, skills: { swinger: [{ system: 'slash', event: 'hit', delay: 0, duration: 1, ...cue }] } });
    expect(() => parseIndex(index({ action: 'attack', swingSpeed: true }))).not.toThrow();
    expect(() => parseIndex(index({ action: 'attack', swingSpeed: 'yes' }))).toThrow();
    expect(() => parseIndex(index({ action: 'cast', swingSpeed: true }))).toThrow();
  });

  it('both of Warwick\'s frenzied claw-mark hits keep pace with his swing, and nothing else of his does', () => {
    const marked = warwickSkills.warwick!.filter(cue => cue.swingSpeed);
    expect(marked.map(cue => cue.variant).sort()).toEqual(['empowered', 'empowered-alt']);
    expect(marked.every(cue => cue.action === 'attack' && cue.event === 'hit')).toBe(true);
  });
  it('holds the speed to its range and plays anything that is not a positive number at 1', () => {
    expect(swingSpeed(undefined)).toBe(1); expect(swingSpeed(0)).toBe(1); expect(swingSpeed(-2)).toBe(1); expect(swingSpeed(Number.NaN)).toBe(1);
    expect(swingSpeed(2.5)).toBe(2.5);
    expect(swingSpeed(100)).toBe(SWING_SPEED_RANGE.max); expect(swingSpeed(0.01)).toBe(SWING_SPEED_RANGE.min);
  });
});
