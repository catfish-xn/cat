import { existsSync, readFileSync } from 'node:fs';
import { Camera, Group, Scene, Texture } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { CUE_EXTRA_SKILLS, CUE_OVERRIDES } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { swain } from '../src/rendering/three-mode/vfx-ltk/batch3/swain';
import { createBatch2VfxBridge } from '../src/rendering/three-mode/vfx-ltk/batch2-bridge';
import type { LtkPlayOptions } from '../src/rendering/three-mode/vfx-ltk/runtime';
import type { TimelineCue } from '../src/rendering/three-mode/vfx-ltk/timeline';

// Each particle set the runtime builds, with the options it was built with.
const built: { options: any }[] = [];
vi.mock('../src/rendering/three-mode/vfx-ltk/particles', async importOriginal => {
  const real: any = await importOriginal();
  return { ...real, createLtkParticles: (prepared: unknown, options: any) => { built.push({ options }); return real.createLtkParticles(prepared, options); } };
});
import { createVfxLibrary, withCueOverrides, type VfxIndex } from '../src/rendering/three-mode/vfx-ltk/loader';
import { createLtkRuntime } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { FX_SCALE } from '../src/rendering/three-mode/vfx-ltk/particles';
import { AXIS_SIGN } from '../src/rendering/three-mode/vfx-ltk/space';
import { syntheticSystem } from './vfx-ltk-synthetic';
// @ts-expect-error Pure Node utility.
import { missileCurves } from '../scripts/assets3d/vfx-missile-curves.mjs';
// @ts-expect-error Pure Node utility.
import { parseBin } from '../scripts/assets3d/bin.mjs';

// Swain's back-row crows (Fable 11-21, 12-01): the whole crow system; a flock on the curved flights the game's own data gives
// his crows (read from the loaded index, never kept here), then one onward crow from the cell his target stood on to each
// nearby enemy, all from the rules' crows, each hit as its crow lands. His cast itself plays only its own effect.
const TRAIL = '9ad716c2', WHOLE = '3d2697ac', HIT = '7d6cdec7';
// Made-up curves for these tests (any two will do): not the game's.
const CURVES = [{ control1: [-1, 0, 0.5], control2: [0, 0, 1] }, { control1: [1, 0, 0.5], control2: [0, 0, 1] }] as const;
const index = (curves?: unknown): VfxIndex => ({ version: 1, systems: { [WHOLE]: 's.json', [HIT]: 'h.json', '2a51ddb9': 'c.json' }, assets: {},
  skills: { swain: [] }, ...(curves ? { missileCurves: curves as VfxIndex['missileCurves'] } : {}) });

describe("Swain's back-row cast and crow cues", () => {
  it('his cast plays its own effect only: no crow and no hit of its own', () => {
    const exported = swain['swain-back']!;
    expect(CUE_OVERRIDES['swain-back']).toEqual(exported.filter(c => c.system !== TRAIL && c.system !== HIT));
    expect(CUE_OVERRIDES['swain-back']!.length).toBeGreaterThan(0);
  });
  it('the flock flies once per curve the loaded index holds for the crow, starting together; no curve is kept in the repository', () => {
    const flock = withCueOverrides(index({ [WHOLE]: CURVES })).skills['swain-crow']!;
    expect(flock.map(c => c.curve)).toEqual(CURVES);
    for (const c of flock) { expect(c).toMatchObject({ system: WHOLE, event: 'projectile', together: 'crows', delay: 0 }); expect(c.assetCurves).toBeUndefined(); }
    for (const c of ['swain-crow', 'swain-crow-onward', 'swain-crow-hit'].flatMap(k => CUE_EXTRA_SKILLS[k]!)) expect(c.curve).toBeUndefined();
  });
  it('without curves in the index the flock is one straight crow, and the loader says so once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const flock = withCueOverrides(index()).skills['swain-crow']!;
    withCueOverrides(index());
    expect(flock).toHaveLength(1); expect(flock[0]!.curve).toBeUndefined();
    expect(warn.mock.calls.filter(c => String(c[0]).includes('swain-crow'))).toHaveLength(1);
    warn.mockRestore();
  });
});

function bridge(units: Record<string, unknown> = { sw: { definitionId: 'swain', form: 'back', alive: true, starLevel: 2 } }) {
  const play = vi.fn((_c: string, _s: string, _t: readonly string[], _a: string, _o: LtkPlayOptions) => true);
  const board = { columns: 7, rows: 8, radius: 34, origin: { x: 0, y: 0 } };
  const host = { unit: (id: string) => units[id], board: () => board, play };
  return { bridge: createBatch2VfxBridge(host as never), play };
}
const launched = (skill: string, targetId: string, tick: number, arrivalTick: number, ordinal: number, fromCell?: { col: number; row: number }) =>
  ({ type: 'abilityProjectileLaunched', tick, sourceId: 'sw', targetId, arrivalTick, skill, ordinal, actionSeq: 9, count: 4, ...(fromCell ? { fromCell } : {}) }) as never;
const landed = (skill: string, targetId: string, tick: number, ordinal: number, hit = true) =>
  ({ type: 'abilityProjectileLanded', tick, sourceId: 'sw', targetId, skill, ordinal, actionSeq: 9, count: 4, hit }) as never;

describe("Swain's crows play from the rules' crows", () => {
  it("the flock and each onward crow on their launch with the rules' flight, the onward one from its cell; each hit as it lands", () => {
    const { bridge: b, play } = bridge();
    b.event(launched('swain-crow', 'p', 104, 112, 0), true);
    b.event(launched('swain-crow-onward', 'x', 112, 118, 1, { col: 3, row: 2 }), true);
    b.event(landed('swain-crow', 'p', 112, 0), true);
    b.event(landed('swain-crow-onward', 'x', 118, 1), true);
    b.event(landed('swain-crow-onward', 'y', 120, 2, false), true);
    expect(play.mock.calls.map(c => [c[2], c[4].skill])).toEqual([[['p'], 'swain-crow'], [['x'], 'swain-crow-onward'], [['p'], 'swain-crow-hit'], [['x'], 'swain-crow-hit']]);
    expect(play.mock.calls[0]![4].flightSeconds).toBeCloseTo(8 * 0.05, 9);
    expect(play.mock.calls[1]![4].flightSeconds).toBeCloseTo(6 * 0.05, 9);
    expect(play.mock.calls[1]![4].fromPoint).toBeDefined();
    expect(play.mock.calls[0]![4].fromPoint).toBeUndefined();
    expect(play.mock.calls[0]![4].outlivesSource).toBe(true);
  });
  it('catch-up plays nothing; an onward crow without its cell is not drawn, its hit still is', () => {
    const { bridge: b, play } = bridge();
    b.event(launched('swain-crow', 'p', 104, 112, 0), false);
    b.event(launched('swain-crow-onward', 'x', 112, 118, 1), true);
    b.event(landed('swain-crow-onward', 'x', 118, 1), true);
    expect(play.mock.calls.map(c => c[4].skill)).toEqual(['swain-crow-hit']);
  });
  it('his target dead in flight: the onward crows still leave its cell, fly and hit on their landing', () => {
    // Only Swain and the nearby enemies are known to the host: his target is gone.
    const { bridge: b, play } = bridge({ sw: { definitionId: 'swain', form: 'back', alive: true, starLevel: 2 }, x: { alive: true }, y: { alive: true } });
    b.event(launched('swain-crow-onward', 'x', 112, 118, 1, { col: 3, row: 2 }), true);
    b.event(launched('swain-crow-onward', 'y', 112, 121, 2, { col: 3, row: 2 }), true);
    b.event(landed('swain-crow-onward', 'x', 118, 1), true);
    b.event(landed('swain-crow-onward', 'y', 121, 2), true);
    expect(play.mock.calls.map(c => [c[2][0], c[4].skill, c[4].fromPoint !== undefined])).toEqual([['x', 'swain-crow-onward', true], ['y', 'swain-crow-onward', true],
      ['x', 'swain-crow-hit', false], ['y', 'swain-crow-hit', false]]);
  });
});

describe('a projectile from a point (LtkPlayOptions.fromPoint)', () => {
  const toSystem = (x: number, y: number, z: number) => [x * AXIS_SIGN[0] / FX_SCALE, y / FX_SCALE, z / FX_SCALE];
  const shot: TimelineCue = { system: 'sample', action: 'cast', event: 'projectile', delay: 0, duration: 0.6, travelSeconds: 0.4, targetBone: 'ground' };
  it('leaves that point, with no unit standing there, and flies to its target', async () => {
    built.length = 0;
    const idx = { version: 1, systems: { sample: 'systems/sample.json' }, assets: { 'synthetic.tex': 'texture.png' }, skills: { caitlyn: [shot] } };
    const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json') ? idx : syntheticSystem(), readTexture: async () => new Texture() });
    const scene = new Scene(), units = new Map(['caster', 'other'].map((id, i) => {
      const root = new Group(); root.position.set(i * 200 + 5, 0, i * 90); scene.add(root); root.updateMatrixWorld();
      return [id, { root, body: null, alive: true, disposed: false }];
    }));
    const runtime = createLtkRuntime(library, scene, id => units.get(id), {});
    await runtime.warm('caitlyn');
    expect(runtime.play('caitlyn', 'caster', ['other'], 'cast', { fromPoint: [60, 0, 30], flightSeconds: 0.3 })).toBe(true);
    runtime.update(1 / 30, new Camera());
    expect(built).toHaveLength(1);
    const { options } = built[0]!, to = units.get('other')!.root.position;
    expect(options.anchor.originAt(0)).toEqual(toSystem(60, 0, 30));
    expect(options.target.originAt(0)).toEqual(toSystem(to.x, to.y, to.z));
    expect(options.projectileSeconds).toBeCloseTo(0.3, 9);
    runtime.dispose();
  });
});

describe('missile curves in an index (VfxIndex.missileCurves)', () => {
  it('are read for systems the index holds, two finite tangents each; anything else is refused', async () => {
    const { parseIndex } = await import('../src/rendering/three-mode/vfx-ltk/loader');
    const raw = (curves: unknown) => ({ version: 1, systems: { [WHOLE]: 's.json' }, assets: {}, skills: {}, missileCurves: curves });
    expect(parseIndex(raw({ [WHOLE]: CURVES })).missileCurves).toEqual({ [WHOLE]: CURVES });
    for (const bad of [{ other: CURVES }, { [WHOLE]: [] }, { [WHOLE]: [{ control1: [0, 0], control2: [0, 0, 1] }] }, { [WHOLE]: [{ control1: [0, 0, NaN], control2: [0, 0, 1] }] }, []])
      expect(() => parseIndex(raw(bad)), JSON.stringify(bad)).toThrow();
  });
});

// The export step reads the curves from the character's own bin (asset-gated: skipped where the extraction is absent).
const SWAIN_BIN = process.env.SWAIN_BIN ?? '/home/aiapps/workspace/set13-worktrees/assets3d/assets3d-local/trial/local/extracted/characters/tft13_swain';
describe.runIf(existsSync(SWAIN_BIN))('scripts/assets3d/vfx-missile-curves.mjs on the extracted character', () => {
  it("finds several spline flights for his crow, each two tangents, and none for a system no spell flies", () => {
    const big = 1e9, doc = parseBin(readFileSync(SWAIN_BIN), { maxBytes: big, maxCount: big, maxValues: big, maxStringBytes: big, maxDepth: 64 });
    const curves = missileCurves(doc, [WHOLE, HIT]);
    expect(curves[WHOLE]!.length).toBeGreaterThan(1);
    for (const c of curves[WHOLE]!) { expect(c.control1).toHaveLength(3); expect(c.control2).toHaveLength(3); }
    expect(curves[HIT]).toBeUndefined();
  });
});
