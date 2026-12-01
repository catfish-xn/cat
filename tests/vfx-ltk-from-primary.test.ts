import { Camera, Group, Scene, Texture } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { TimelineCue } from '../src/rendering/three-mode/vfx-ltk/timeline';

// Each particle set the runtime builds, with the options it was built with (anchor, target, attachment, flight).
const built: { options: any; fx: any }[] = [];
vi.mock('../src/rendering/three-mode/vfx-ltk/particles', async importOriginal => {
  const real: any = await importOriginal();
  return { ...real, createLtkParticles: (prepared: unknown, options: unknown) => {
    const fx = real.createLtkParticles(prepared, options), entry = { options, fx };
    built.push(entry); const reuse = fx.reuse.bind(fx); fx.reuse = (next: unknown) => { entry.options = next; return reuse(next); };
    return fx;
  } };
});
import { createVfxLibrary } from '../src/rendering/three-mode/vfx-ltk/loader';
import { createLtkRuntime } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { FX_SCALE } from '../src/rendering/three-mode/vfx-ltk/particles';
import { AXIS_SIGN } from '../src/rendering/three-mode/vfx-ltk/space';
import { syntheticSystem } from './vfx-ltk-synthetic';

const toSystem = (x: number, y: number, z: number) => [x * AXIS_SIGN[0] / FX_SCALE, y / FX_SCALE, z / FX_SCALE];
const split: TimelineCue = { system: 'sample', action: 'cast', event: 'projectile', everyReceipt: true, fromPrimary: true, delay: 0, duration: 0.5, travelSeconds: 0.5, targetBone: 'ground' };
const index = (cues: readonly TimelineCue[]) => ({ version: 1, systems: { sample: 'systems/sample.json' }, assets: { 'synthetic.tex': 'texture.png' }, skills: { caitlyn: cues } });
async function setup(cues: readonly TimelineCue[]) {
  built.length = 0;
  const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json') ? index(cues) : syntheticSystem(), readTexture: async () => new Texture() });
  const scene = new Scene(), units = new Map(['caster', 'primary', 'other'].map((id, i) => {
    const root = new Group(); root.position.set(i * 200 + 5, 0, i * 90); scene.add(root); root.updateMatrixWorld();
    return [id, { root, body: null, alive: true, disposed: false }];
  }));
  const runtime = createLtkRuntime(library, scene, id => units.get(id), {});
  await runtime.warm('caitlyn');
  return { runtime, units };
}

describe('vfx-ltk projectile from the primary target (TimelineCue.fromPrimary, C71 split bombs)', () => {
  it('starts where the primary target stood when the play came, flies to each later receipt target, unattached', async () => {
    const { runtime, units } = await setup([split]);
    const at = units.get('primary')!.root.position.clone();
    expect(runtime.play('caitlyn', 'caster', ['primary', 'other'])).toBe(true);
    // The main bomb kills the primary target and the caster dies too: the split bomb still leaves the crater.
    units.get('primary')!.alive = false; units.get('caster')!.alive = false;
    runtime.update(1 / 30, new Camera());
    expect(built).toHaveLength(1);
    const { options } = built[0], to = units.get('other')!.root.position;
    expect(options.attachment).toBeUndefined();
    expect(options.anchor.originAt(0)).toEqual(toSystem(at.x, at.y, at.z));
    expect(options.target.originAt(0)).toEqual(toSystem(to.x, to.y, to.z));
    runtime.dispose();
  });
  it('a bomb striking the primary target again flies from its place to it; without that unit nothing plays', async () => {
    let { runtime } = await setup([split]);
    expect(runtime.play('caitlyn', 'caster', ['primary', 'other', 'primary'])).toBe(true);
    runtime.update(1 / 30, new Camera());
    expect(built).toHaveLength(2);
    runtime.dispose();
    ({ runtime } = await setup([split]));
    runtime.play('caitlyn', 'caster', ['gone', 'other']);
    runtime.update(1 / 30, new Camera());
    expect(built).toHaveLength(0);
    runtime.dispose();
  });
});

describe('hits of one play on one target merge (TimelineCue.mergeTicks)', () => {
  const burst: TimelineCue = { system: 'sample', action: 'cast', event: 'hit', everyReceipt: true, delay: 0.8, duration: 1 };
  it('a receipt cue keeps one row per target with mergeTicks, every receipt without it', async () => {
    const { mapSkillTimeline } = await import('../src/rendering/three-mode/vfx-ltk/timeline');
    // The rules' targets: the primary, then one entry a split bomb, repeats kept (two bombs on "a").
    const targets = ['primary', 'a', 'a', 'b'];
    expect(mapSkillTimeline([burst], 'caster', targets).spawns.map(s => s.targetId)).toEqual(['a', 'a', 'b']);
    expect(mapSkillTimeline([{ ...burst, mergeTicks: 1 }], 'caster', targets).spawns.map(s => s.targetId)).toEqual(['a', 'b']);
  });
  it("Ziggs: every split bomb still flies, but bombs landing on one enemy together burst once there", async () => {
    const { CUE_OVERRIDES } = await import('../src/rendering/three-mode/vfx-ltk/cue-overrides');
    const { mapSkillTimeline } = await import('../src/rendering/three-mode/vfx-ltk/timeline');
    const split = CUE_OVERRIDES.ziggs!.filter(c => c.everyReceipt);
    expect(split.find(c => c.event === 'projectile')!.mergeTicks).toBeUndefined();
    expect(split.find(c => c.event === 'hit')!.mergeTicks).toBe(1);
    const rows = mapSkillTimeline(split, 'caster', ['foe3', 'foe3', 'foe3', 'foe2']).spawns;
    expect(rows.filter(r => r.event === 'projectile').map(r => r.targetId)).toEqual(['foe3', 'foe3', 'foe2']);
    expect(rows.filter(r => r.event === 'hit').map(r => r.targetId)).toEqual(['foe3', 'foe2']);
  });
});

describe('a flight by distance from the primary target (TimelineCue.fromPrimary with flightTicks)', () => {
  // Synthetic units stand on a slant (caster, primary, other): the primary is about half as far from "other" as the caster.
  const bounce = { perCell: 1, min: 1 };
  const shot: TimelineCue = { ...split, flightTicks: bounce, travelSeconds: 0.1, duration: 0.3 };
  const hit: TimelineCue = { system: 'sample', action: 'cast', event: 'hit', everyReceipt: true, fromPrimary: true, flightTicks: bounce, delay: 0.5, duration: 1 };
  const cells = (a: any, b: any) => Math.hypot(b.x - a.x, b.z - a.z) / (Math.sqrt(3) * 34);
  it('the projectile flies as long as the distance from the primary target, not from the caster', async () => {
    const { runtime, units } = await setup([shot]);
    const p = units.get('primary')!.root.position, o = units.get('other')!.root.position, c = units.get('caster')!.root.position;
    expect(cells(c, o)).toBeGreaterThan(cells(p, o) * 1.5);
    runtime.play('caitlyn', 'caster', ['primary', 'other']);
    runtime.update(1 / 30, new Camera());
    expect(built).toHaveLength(1);
    expect(built[0].options.projectileSeconds).toBeCloseTo(Math.ceil(cells(p, o)) * 0.05, 6);
    runtime.dispose();
  });
  it('the hit plays on its own target once that flight has passed, and still plays when the primary target is gone', async () => {
    let { runtime, units } = await setup([hit]);
    const p = units.get('primary')!.root.position, o = units.get('other')!.root.position;
    const lands = 0.5 + Math.ceil(cells(p, o)) * 0.05;
    runtime.play('caitlyn', 'caster', ['primary', 'other']);
    for (let t = 0; t < lands - 0.05; t += 1 / 60) runtime.update(1 / 60, new Camera());
    expect(built).toHaveLength(0);
    for (let t = 0; t < 0.1; t += 1 / 60) runtime.update(1 / 60, new Camera());
    expect(built).toHaveLength(1);
    expect(built[0].options.anchor.originAt(0)).not.toEqual(toSystem(p.x, p.y, p.z));
    runtime.dispose();
    ({ runtime, units } = await setup([hit]));
    runtime.play('caitlyn', 'caster', ['gone', 'other']);
    for (let t = 0; t < 0.5 + 0.05 + 0.1; t += 1 / 60) runtime.update(1 / 60, new Camera());
    expect(built).toHaveLength(1);
    runtime.dispose();
  });
});
