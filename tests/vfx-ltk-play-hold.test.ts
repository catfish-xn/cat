import { Camera, Group, Scene, Texture } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { TimelineCue } from '../src/rendering/three-mode/vfx-ltk/timeline';

// Each particle set the runtime builds, with the options it was built with.
const built: { prepared: any; options: any }[] = [];
vi.mock('../src/rendering/three-mode/vfx-ltk/particles', async importOriginal => {
  const real: any = await importOriginal();
  return { ...real, createLtkParticles: (prepared: unknown, options: unknown) => { built.push({ prepared, options }); return real.createLtkParticles(prepared, options); } };
});
import { createVfxLibrary } from '../src/rendering/three-mode/vfx-ltk/loader';
import { createLtkRuntime, withLifeTo } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { constant, num, syntheticSystem } from './vfx-ltk-synthetic';

const index = (cues: readonly TimelineCue[]) => ({ version: 1, systems: { sample: 'systems/sample.json' }, assets: { 'synthetic.tex': 'texture.png' }, skills: { vi: cues } });
const cue: TimelineCue = { system: 'sample', event: 'cast-start', location: 'board', delay: 0.2, duration: 0.5 };

async function durations(extra: Record<string, unknown>) {
  built.length = 0;
  const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json') ? index([cue]) : syntheticSystem(), readTexture: async () => new Texture() });
  const runtime = createLtkRuntime(library, new Scene(), id => (id === 'c' ? { root: new Group(), body: null, alive: true } : undefined), {});
  await runtime.warm('vi');
  const ok = runtime.play('vi', 'c', [], 'cast', { board: [0, 0, 0], ...extra });
  for (let f = 0; f < 12; f++) runtime.update(1 / 30, new Camera());
  runtime.dispose();
  return { ok, options: built[0]?.options };
}

describe('vfx-ltk play hold (LtkPlayOptions.hold) and lifeTo', () => {
  it('without a hold a cue plays as listed', async () => {
    const { ok, options } = await durations({});
    expect(ok).toBe(true);
    expect(options.duration).toBeCloseTo(0.5, 9);
    expect(options.stopAfter).toBeUndefined();
  });
  it('a hold ends the cue `until` after the play, fading over its last `fade` seconds', async () => {
    const { ok, options } = await durations({ hold: { until: 1.2, fade: 0.15 } });
    expect(ok).toBe(true);
    expect(options.duration).toBeCloseTo(1.0, 9); // 1.2 − the cue's own 0.2 s delay
    expect(options.stopAfter).toBeCloseTo(0.85, 9);
    expect(options.fadeOut).toBe(true);
  });
  it('refuses a malformed hold', async () => {
    expect((await durations({ hold: { until: 0.1, fade: 0.2 } })).ok).toBe(false);
    expect((await durations({ hold: { until: 11, fade: 0.2 } })).ok).toBe(false);
  });
  it('lifeTo lengthens each one-shot to end then, streams untouched; none is the very same system', async () => {
    const one = (fields: Record<string, unknown>) => createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json') ? index([cue])
      : syntheticSystem(fields as any), readTexture: async () => new Texture() }).load('sample');
    const shot = await one({ isSingleParticle: { type: 'bool', value: true }, rate: constant(num(1)), particleLifetime: constant(num(0.5)) });
    const late = await one({ isSingleParticle: { type: 'bool', value: true }, rate: constant(num(1)), particleLifetime: constant(num(0.5)), timeBeforeFirstEmission: num(0.3) });
    const stream = await one({});
    expect(withLifeTo(shot, undefined)).toBe(shot);
    expect(withLifeTo(shot, 1.2).model.emitters[0]!.particleLifetime.constant[0]).toBeCloseTo(1.2, 9);
    expect(withLifeTo(late, 1.2).model.emitters[0]!.particleLifetime.constant[0]).toBeCloseTo(0.9, 9); // born at 0.3, ends at 1.2
    expect(withLifeTo(shot, 0.3).model.emitters[0]!.particleLifetime.constant[0]).toBeCloseTo(0.5, 9); // never shorter
    expect(withLifeTo(shot, 9).model.emitters[0]!.particleLifetime.constant[0]).toBeCloseTo(2, 9);    // at most four times
    expect(withLifeTo(stream, 2).model.emitters).toEqual(stream.model.emitters);
  });

  it('through the runtime: a held play stretches one-shot lives by end / duration and flies its projectile for the whole end', async () => {
    built.length = 0;
    const shot = () => syntheticSystem({ isSingleParticle: { type: 'bool', value: true }, rate: constant(num(1)), particleLifetime: constant(num(0.5)) });
    const flight: TimelineCue = { system: 'sample', event: 'projectile', location: 'board', delay: 0.1, duration: 0.8, travelSeconds: 0.8, rowSide: 1, rowCells: 2 };
    const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json') ? index([flight]) : shot(), readTexture: async () => new Texture() });
    const runtime = createLtkRuntime(library, new Scene(), id => (id === 'c' ? { root: new Group(), body: null, alive: true } : undefined), {});
    await runtime.warm('vi');
    const until = 1.3, end = until - flight.delay;
    expect(runtime.play('vi', 'c', [], 'cast', { board: [0, 0, 0], hold: { until, fade: 0.1 } })).toBe(true);
    for (let f = 0; f < 8; f++) runtime.update(1 / 30, new Camera());
    expect(built).toHaveLength(1);
    const [{ prepared, options }] = built;
    // The projectile flies the whole held length (so arriveShare times its arrival against it), and the run lasts to it.
    expect(options.projectileSeconds).toBeCloseTo(end, 9);
    expect(options.duration).toBeCloseTo(end, 9);
    // Its one-shot, authored to end at 0.5 s (born at 0), now lasts to the held end, whatever the cue's own duration was.
    expect(prepared.model.emitters[0].particleLifetime.constant[0]).toBeCloseTo(end, 6);
    runtime.dispose();
  });
});
