import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Camera, Group, Scene, Texture } from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { readVfxSystem } from '../src/rendering/three-mode/vfx-ltk/engine/parsing/readVfxSystem';
import { createDriver } from '../src/rendering/three-mode/vfx-ltk/engine/simulation/driver';
import { pointAnchor, ROOT_PARTICLES } from '../src/rendering/three-mode/vfx-ltk/particles';
import { createLtkRuntime, landsOnPull, layerWait, ownSeconds } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { createVfxLibrary, withCueOverrides, type VfxIndex } from '../src/rendering/three-mode/vfx-ltk/loader';
import type { TimelineCue } from '../src/rendering/three-mode/vfx-ltk/timeline';
import { SEVIKA_FLAME_FIRST_TICKS, SEVIKA_SLOT_SECONDS, sevikaSkills } from '../src/rendering/three-mode/vfx-ltk/champions/sevika';
import type { SystemModel } from '../src/rendering/three-mode/vfx-ltk/engine/model/model';
import { CUE_PATCHES } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { constant, num, syntheticSystem } from './vfx-ltk-synthetic';

// Every system the runtime starts, with the clock it started on and the options it was given (the stop among them).
const started = vi.hoisted(() => [] as { stopAfter?: number }[]);
vi.mock('../src/rendering/three-mode/vfx-ltk/particles', async importOriginal => {
  const real = await importOriginal<typeof import('../src/rendering/three-mode/vfx-ltk/particles')>();
  return { ...real, createLtkParticles: (prepared: Parameters<typeof real.createLtkParticles>[0], options: Parameters<typeof real.createLtkParticles>[1]) => {
    started.push({ stopAfter: options.stopAfter }); return real.createLtkParticles(prepared, options);
  } };
});

// Synthetic: a system whose layer `late` waits `wait` seconds before it first emits.
const model = (wait: number) => ({ model: { emitters: [{ name: 'early', disabled: false, timeBeforeFirstEmission: 0 }, { name: 'late', disabled: false, timeBeforeFirstEmission: wait }] } }) as never;

describe('a play pulled forward so a layer lands when its delay ends (TimelineCue.landsOn)', () => {
  it('pulls by the layer\'s own wait', () => {
    expect(landsOnPull([{ system: 's', landsOn: 'late' }], () => model(0.25), 1)).toBeCloseTo(0.25, 9);
    expect(layerWait(model(0.25), 'late')).toBeCloseTo(0.25, 9);
  });
  it('never before `earliest`, never before the start', () => {
    expect(landsOnPull([{ system: 's', landsOn: 'late' }], () => model(0.5), 1, 0.8)).toBeCloseTo(0.2, 9);
    expect(landsOnPull([{ system: 's', landsOn: 'late' }], () => model(3), 1)).toBeCloseTo(1, 9);
    expect(landsOnPull([{ system: 's', landsOn: 'late' }], () => model(0.5), 1, 1.5)).toBe(0);
  });
  it('pulls nothing without such a cue, or while the system or the layer is not loaded', () => {
    expect(landsOnPull([{ system: 's' }], () => model(0.5), 1)).toBe(0);
    expect(landsOnPull([{ system: 's', landsOn: 'late' }], () => undefined, 1)).toBe(0);
    expect(landsOnPull([{ system: 's', landsOn: 'missing' }], () => model(0.5), 1)).toBe(0);
  });
});

describe('the runtime pulls a whole play forward and keeps its channel\'s end (createLtkRuntime, synthetic system)', () => {
  // One synthetic layer `late` that first emits WAIT s after its system starts; a channelled cue that lands on it.
  const WAIT = 0.3, DELAY = 1, CHANNEL = 2, STEP = 1 / 120;
  const system = syntheticSystem({ emitterName: { type: 'string', value: 'late' }, timeBeforeFirstEmission: num(WAIT),
    lifetime: num(5), particleLifetime: constant(num(0.5)) });
  const skills = { probe: [{ system: 'flame', event: 'cast-start', delay: 0, duration: 3, stopAfter: 2.5, landsOn: 'late' }] };
  /** Plays once with `earliest`; returns when the system started (runtime clock) and when its stop falls (same clock). */
  async function play(earliest?: number) {
    const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json')
      ? { version: 1, systems: { flame: 'a.json' }, assets: { 'synthetic.tex': 'a.png' }, skills } : system, readTexture: async () => new Texture() });
    const unit = { root: new Group(), body: null, alive: true, disposed: false, definitionId: 'probe', form: 'front' as const, starLevel: 1 as const };
    const runtime = createLtkRuntime(library, new Scene(), () => unit);
    await runtime.warm('probe'); started.length = 0;
    expect(runtime.play('probe', 'u', [], 'cast', { delay: DELAY, channelSeconds: CHANNEL, ...(earliest !== undefined ? { earliest } : {}) })).toBe(true);
    let clock = 0;
    while (!started.length && clock < 3) { runtime.update(STEP, new Camera()); clock += STEP; }
    runtime.dispose();
    expect(started).toHaveLength(1);
    // The update that started it ran the clock to `clock`; the start itself fell within that step.
    return { start: clock, stop: clock + started[0]!.stopAfter! };
  }
  it('starts the play the layer\'s wait early, so the layer first shows when the delay ends', async () => {
    const { start } = await play();
    expect(start).toBeGreaterThan(DELAY - WAIT - 1e-9); expect(start).toBeLessThanOrEqual(DELAY - WAIT + STEP + 1e-9);
  });
  it('never starts before `earliest`', async () => {
    const { start } = await play(0.8);
    expect(start).toBeGreaterThan(0.8 - 1e-9); expect(start).toBeLessThanOrEqual(0.8 + STEP + 1e-9);
  });
  it('still ends the channel at its own moment (delay + channel), however far it was pulled', async () => {
    for (const earliest of [undefined, 0.8]) {
      const { stop } = await play(earliest);
      expect(Math.abs(stop - (DELAY + CHANNEL))).toBeLessThanOrEqual(STEP + 1e-9);
    }
  });
});

describe('the played list carries the single-cue patches (withCueOverrides, CUE_PATCHES; synthetic index)', () => {
  it('sets only the patched fields on the patched cue and leaves the rest of the list as it came', () => {
    const [[key, bySystem]] = Object.entries(CUE_PATCHES), [[system, fields]] = Object.entries(bySystem!);
    const other = { system: 'other', event: 'cast-start', delay: 0.1, duration: 1 } as const;
    const cue = { system, event: 'cast-start', delay: 0, duration: 1, scale: 2 } as const;
    const index = { version: 1, systems: { [system]: 'a.json', other: 'b.json' }, assets: {}, skills: { [key]: [other, cue] } } as unknown as VfxIndex;
    const list = withCueOverrides(index).skills[key]!.map(({ rank: _r, ...rest }) => rest);
    expect(list).toEqual([other, { ...cue, ...fields }]);
  });
});

// With the assets (VFX_LTK_ROOT = an asset root's vfx-ltk folder).
const root = process.env.VFX_LTK_ROOT;
describe.skipIf(!root)("Sevika's flamethrower against its assets (VFX_LTK_ROOT)", () => {
  // The list as the game plays it: the shipped index with the repository's fixes (withCueOverrides), not the code list.
  // Read when the block runs, not when it is collected: without the root the block is skipped and nothing here is read.
  let dir: string, index: VfxIndex, shipped: TimelineCue[], played: readonly TimelineCue[], burst: TimelineCue;
  beforeAll(() => {
    dir = join(root!, 'batch2/tft13_lieutenant'); index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8')) as VfxIndex;
    shipped = index.skills['sevika-flamethrower'] as TimelineCue[];
    played = withCueOverrides(index).skills['sevika-flamethrower']!;
    burst = played.find(cue => cue.landsOn !== undefined)!;
  });
  const load = (): SystemModel => readVfxSystem(JSON.parse(readFileSync(join(dir, index.systems[burst.system]!), 'utf8')));
  it('the played list is the shipped one with only the claw burst\'s two fields set, as in the code list', () => {
    // (rank is the draw order other fixes set on every list.)
    expect(played.map(({ ownLife: _o, landsOn: _l, rank: _r, ...rest }) => rest)).toEqual(shipped);
    const code = sevikaSkills['sevika-flamethrower']!.find(cue => cue.system === burst.system)!;
    expect({ ownLife: burst.ownLife, landsOn: burst.landsOn }).toEqual({ ownLife: code.ownLife, landsOn: code.landsOn });
  });
  /** Each frame (1/30 s) of the burst's own run from its start: which layers have particles. */
  const run = (system: SystemModel, seconds: number) => {
    const anchor = pointAnchor([0, 0, 0]);
    const driver = createDriver(1, { capacity: ROOT_PARTICLES, seekable: false, childBudget: 100, maxChildren: 8 });
    driver.swap(system);
    driver.steer({ life: 'once', height: 0, joints: () => anchor, motion: { kind: 'still', target: [0, 0, 400] } } as never);
    const frames: Set<string>[] = [];
    for (let f = 1; f <= Math.round(seconds * 30); f++) {
      driver.advance(1 / 30);
      const live = new Set<string>();
      for (let i = 0; i < driver.pool.count; i++) live.add(system.emitters[driver.pool.emitter[i]]!.name);
      frames.push(live);
    }
    return frames;
  };
  it("the claw's big flash first shows on the rules' first burst, and the flame starts no earlier than the slot machine's stop", () => {
    const system = load(), lands = SEVIKA_SLOT_SECONDS + SEVIKA_FLAME_FIRST_TICKS * 0.05;
    const pull = landsOnPull([burst], () => ({ model: system }), lands, SEVIKA_SLOT_SECONDS);
    expect(pull).toBeGreaterThan(0);
    expect(lands - pull).toBeGreaterThanOrEqual(SEVIKA_SLOT_SECONDS);
    const first = run(system, 2).findIndex(live => live.has(burst.landsOn!));
    expect(first).toBeGreaterThanOrEqual(0);
    expect(Math.abs(lands - pull + (first + 1) / 30 - lands)).toBeLessThanOrEqual(1 / 30 + 1e-9);
  });
  it("the claw's burst plays its whole own life: nothing of it is cut off before its last particle", () => {
    const system = load(), frames = run(system, 5);
    const last = frames.reduce((at, live, f) => (live.size ? f : at), -1);
    expect(burst.ownLife).toBe(true);
    expect(ownSeconds({ model: system })!).toBeGreaterThanOrEqual((last + 1) / 30);
    expect((last + 1) / 30).toBeGreaterThan(burst.duration);
  });
});
