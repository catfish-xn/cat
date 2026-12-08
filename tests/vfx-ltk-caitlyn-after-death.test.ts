import { Camera, Group, Scene, Texture } from 'three';
import { describe, expect, it } from 'vitest';
import { caitlynShotPlays, playBatch1Visual } from '../src/rendering/three-mode/vfx-ltk/batch1-events';
import { CUE_EXTRA_SKILLS } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { createVfxLibrary } from '../src/rendering/three-mode/vfx-ltk/loader';
import { LTK_RUN_STATS, createLtkRuntime, type VfxUnit } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { syntheticSystem } from './vfx-ltk-synthetic';

// The rules fire a committed Air Raid shot even once Caitlyn is dead, and it lands (指挥线 12-09). Its line and bullet ride on
// her and are left out then; the pillar, comet and burst at the centre still play. Shot branches as cue-overrides.ts has
// them; synthetic systems stand in for theirs.
const SHOT_SKILLS = ['caitlyn-shot-line', 'caitlyn-shot-land', 'caitlyn-shot-3', 'caitlyn-shot-3-comet'] as const;
const skills = Object.fromEntries(SHOT_SKILLS.map(key => [key, CUE_EXTRA_SKILLS[key]!]));
const systems = [...new Set(SHOT_SKILLS.flatMap(key => skills[key]!.map(cue => cue.system)))];
const [LINE] = skills['caitlyn-shot-line']!.map(cue => cue.system);
const [BULLET, PILLAR, COMET, BURST] = skills['caitlyn-shot-land']!.map(cue => cue.system);

async function stage() {
  const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json')
    ? { version: 1, systems: Object.fromEntries(systems.map(id => [id, `systems/${id}.json`])), assets: { 'synthetic.tex': 'texture.png' },
      // Her own list (any one cue) lets the shot branches join the index (withCueOverrides).
      skills: { caitlyn: [{ system: BURST!, action: 'cast', event: 'hit', delay: 0, duration: 1 }] } }
    : syntheticSystem(), readTexture: async () => new Texture() });
  const scene = new Scene();
  const unit = (x: number): VfxUnit => { const root = new Group(); root.position.set(x, 0, 0); scene.add(root); return { root, body: null, alive: true }; };
  const units: Record<string, VfxUnit> = { cait: unit(0), b: unit(6) };
  const runtime = createLtkRuntime(library, scene, id => units[id]);
  await runtime.warm('caitlyn');
  const camera = new Camera();
  const run = (seconds: number) => { for (let t = 0; t < seconds; t += 1 / 60) runtime.update(1 / 60, camera); };
  return { runtime, units, run };
}
const counts = () => ({ started: { ...LTK_RUN_STATS.started }, skipped: { ...LTK_RUN_STATS.skipped }, refused: { ...LTK_RUN_STATS.refused } });
const delta = (before: Record<string, number>, after: Record<string, number>) =>
  Object.fromEntries(Object.entries(after).map(([k, v]) => [k, v - (before[k] ?? 0)]).filter(([, v]) => v !== 0));
const kill = (unit: VfxUnit) => { unit.alive = false; };

describe('Caitlyn\'s shots after she fell', () => {
  it('fired while she lives, landing after she died: the centre\'s rows still start, those on her do not', async () => {
    const { runtime, units, run } = await stage();
    const before = counts();
    // A one-second flight, so the bullet is still to leave when she falls (at the rules' 0.35 s it leaves at the fire).
    for (const fx of caitlynShotPlays('cait', 'b', 1)) expect(playBatch1Visual(runtime, fx)).toBe(true);
    run(0.02);
    kill(units.cait!); runtime.stopUnit('cait');
    run(2);
    const started = delta(before.started, LTK_RUN_STATS.started);
    // The line was already lit; the bullet would leave her rifle after she fell.
    expect(started[LINE!]).toBe(1);
    expect(started[BULLET!]).toBeUndefined();
    expect([PILLAR, COMET, BURST].map(id => started[id!])).toEqual([1, 1, 1]);
    runtime.dispose();
  });

  it('fired after she died: the line and bullet are left out (counted), the pillar, comet and burst play', async () => {
    const { runtime, units, run } = await stage();
    kill(units.cait!);
    const before = counts();
    const [line, land] = caitlynShotPlays('cait', 'b', 0.35);
    // The line is all on her: nothing is left of it.
    expect(playBatch1Visual(runtime, line!)).toBe(false);
    expect(playBatch1Visual(runtime, land!)).toBe(true);
    run(2);
    const started = delta(before.started, LTK_RUN_STATS.started);
    expect(started[LINE!]).toBeUndefined();
    expect(started[BULLET!]).toBeUndefined();
    expect([PILLAR, COMET, BURST].map(id => started[id!])).toEqual([1, 1, 1]);
    expect(delta(before.skipped, LTK_RUN_STATS.skipped)).toEqual({ [`${LINE} caster-dead`]: 1, [`${BULLET} caster-dead`]: 1 });
    expect(delta(before.refused, LTK_RUN_STATS.refused)).toEqual({ 'caster-dead': 1 });
    runtime.dispose();
  });

  it('3 stars, fired after she died: comet and burst play', async () => {
    const { runtime, units, run } = await stage();
    kill(units.cait!);
    const before = counts();
    for (const form of ['caitlyn-shot-3-comet', 'caitlyn-shot-3'] as const)
      for (const fx of caitlynShotPlays('cait', 'b', 0.35, form)) expect(playBatch1Visual(runtime, fx)).toBe(true);
    run(2);
    const started = delta(before.started, LTK_RUN_STATS.started);
    expect(started[COMET!]).toBe(1);
    expect(started[BURST!]).toBe(2);
    expect(delta(before.refused, LTK_RUN_STATS.refused)).toEqual({});
    runtime.dispose();
  });

  it('any other play with a row on its dead caster is still refused whole', async () => {
    const { runtime, units } = await stage();
    kill(units.cait!);
    const before = counts();
    expect(runtime.play('caitlyn', 'cait', ['b'], 'passive', { skill: 'caitlyn-shot-3-comet', snapshotTargets: true })).toBe(false);
    expect(delta(before.refused, LTK_RUN_STATS.refused)).toEqual({ 'caster-dead': 1 });
    runtime.dispose();
  });
});
