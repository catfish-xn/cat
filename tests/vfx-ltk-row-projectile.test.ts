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
import { createVfxLibrary, parseIndex } from '../src/rendering/three-mode/vfx-ltk/loader';
import { createLtkRuntime, MIN_RESERVE, needKey, PLAY_OUT_CAP, rowPath, rowReach, standingPoint, withDensity } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { FX_SCALE, measurePeak, ROOT_PARTICLES } from '../src/rendering/three-mode/vfx-ltk/particles';
import { BOARD_CELL } from '../src/rendering/three-mode/vfx-ltk/fx-size';
import { BOARD_LAYOUT } from '../src/rendering/layout-config';
import { AXIS_SIGN } from '../src/rendering/three-mode/vfx-ltk/space';
import { S13_TIMELINES, VI_ROW_SHOCKWAVE } from '../src/rendering/three-mode/vfx-ltk/s13-timelines';
import { constant, num, struct, syntheticSystem } from './vfx-ltk-synthetic';

const cell = BOARD_CELL;
const row = (rowSide: -1 | 1, rowCells = 2): TimelineCue =>
  ({ system: 'sample', event: 'projectile', delay: 0, duration: 0.6, travelSeconds: 0.3, bone: 'ground', targetBone: 'ground', primary: true, rowSide, rowCells });
const index = (cues: readonly TimelineCue[]) => ({ version: 1, systems: { sample: 'systems/sample.json' }, assets: { 'synthetic.tex': 'texture.png' }, skills: { vi: cues } });

describe('vfx-ltk row projectile (TimelineCue.rowSide)', () => {
  it('a board cell is the cell of the board layout: √3 × its hex radius', () => {
    expect(BOARD_CELL).toBeCloseTo(Math.sqrt(3) * BOARD_LAYOUT.hexRadius, 12);
  });

  it('runs from a point along the board row (world X), rowCells cells to either side', () => {
    expect(rowPath([12, 3, -40], 1, 2.5)).toEqual([[12, 3, -40], [12 + 2.5 * cell, 3, -40]]);
    expect(rowPath([12, 3, -40], -1, 1)).toEqual([[12, 3, -40], [12 - cell, 3, -40]]);
  });

  it('measures to the last cell centre of the row on each side, odd rows half a cell over, never below 0', () => {
    const board = { columns: 7, radius: BOARD_LAYOUT.hexRadius, origin: BOARD_LAYOUT.origin }, at = (col: number, row: number) =>
      [board.origin.x + cell * (col + (row % 2) / 2), 0, board.origin.y + 1.5 * board.radius * row] as const;
    for (const row of [0, 1, 2, 5]) for (const col of [0, 3, 6]) {
      expect(rowReach(at(col, row), -1, board)).toBeCloseTo(col, 9);
      expect(rowReach(at(col, row), 1, board)).toBeCloseTo(6 - col, 9);
    }
    expect(rowReach([board.origin.x - cell, 0, board.origin.y], -1, board)).toBe(0);
  });

  it('runs to the end of its row on each side at rowSpeed, so a landing by the edge runs further one way', async () => {
    built.length = 0;
    const board = { columns: 7, radius: BOARD_LAYOUT.hexRadius, origin: BOARD_LAYOUT.origin };
    const cues = [-1, 1].map(side => ({ ...row(side as -1 | 1, 7), rowToEnd: true, rowBeyond: 0.5, rowSpeed: 10, travelSeconds: 0.7, duration: 1, together: 'pair' }));
    const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json') ? index(cues) : syntheticSystem(), readTexture: async () => new Texture() });
    const scene = new Scene(), target = new Group(); target.position.set(board.origin.x + cell * 5, 0, board.origin.y + 1.5 * board.radius * 2);
    const units = new Map([['caster', { root: new Group(), body: null, alive: true }], ['target', { root: target, body: null, alive: true }]]);
    const runtime = createLtkRuntime(library, scene, id => units.get(id), { board: () => board });
    await runtime.warm('vi');
    expect(runtime.play('vi', 'caster', ['target'])).toBe(true);
    runtime.update(1 / 30, new Camera());
    expect(built).toHaveLength(2);
    const [left, right] = built.map(entry => entry.options);
    const toSystem = (x: number) => x * AXIS_SIGN[0] / FX_SCALE;
    expect(left.target.originAt(0)[0]).toBeCloseTo(toSystem(target.position.x - 5.5 * cell), 6);
    expect(right.target.originAt(0)[0]).toBeCloseTo(toSystem(target.position.x + 1.5 * cell), 6);
    expect(left.projectileSeconds).toBeCloseTo(0.55, 9); expect(right.projectileSeconds).toBeCloseTo(0.15, 9);
    expect(left.duration).toBeCloseTo(0.55 + 0.3, 9); expect(right.duration).toBeCloseTo(0.15 + 0.3, 9);
    runtime.dispose();
  });

  it('a board-placed row projectile starts at its board point, with no target (Malzahar 3-star waves)', async () => {
    built.length = 0;
    const cue: TimelineCue = { system: 'sample', action: 'cast', event: 'projectile', location: 'board', delay: 0, duration: 0.6, travelSeconds: 0.3, rowSide: 1, rowCells: 3 };
    const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json') ? index([cue]) : syntheticSystem(), readTexture: async () => new Texture() });
    const units = new Map([['caster', { root: new Group(), body: null, alive: true }]]);
    const runtime = createLtkRuntime(library, new Scene(), id => units.get(id), {});
    await runtime.warm('vi');
    expect(runtime.play('vi', 'caster', [], 'cast', { board: [40, 0, 70] })).toBe(true);
    runtime.update(1 / 30, new Camera());
    expect(built).toHaveLength(1);
    const toSystem = (x: number, y: number, z: number) => [x * AXIS_SIGN[0] / FX_SCALE, y / FX_SCALE, z / FX_SCALE];
    expect(built[0]!.options.anchor.originAt(0)).toEqual(toSystem(40, 0, 70));
    expect(built[0]!.options.target.originAt(0)).toEqual(toSystem(40 + 3 * cell, 0, 70));
    runtime.dispose();
  });

  it('a board cue with boardShift plays that many cells along the row from the board point; density thins its emission', async () => {
    built.length = 0;
    const board = { columns: 7, radius: BOARD_LAYOUT.hexRadius, origin: BOARD_LAYOUT.origin };
    const cue: TimelineCue = { system: 'sample', action: 'cast', event: 'projectile', location: 'board', delay: 0, duration: 0.6, travelSeconds: 0.3, rowSide: -1, rowCells: 2, boardShift: 5, density: 0.5 };
    const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json') ? index([cue]) : syntheticSystem(), readTexture: async () => new Texture() });
    const units = new Map([['caster', { root: new Group(), body: null, alive: true }]]);
    const runtime = createLtkRuntime(library, new Scene(), id => units.get(id), { board: () => board });
    await runtime.warm('vi');
    expect(runtime.play('vi', 'caster', [], 'cast', { board: [40, 0, 70] })).toBe(true);
    runtime.update(1 / 30, new Camera());
    expect(built).toHaveLength(1);
    const toSystem = (x: number, y: number, z: number) => [x * AXIS_SIGN[0] / FX_SCALE, y / FX_SCALE, z / FX_SCALE];
    const start = 40 + 5 * cell;
    expect(built[0]!.options.anchor.originAt(0)).toEqual(toSystem(start, 0, 70));
    expect(built[0]!.options.target.originAt(0)).toEqual(toSystem(start - 2 * cell, 0, 70));
    runtime.dispose();
    expect(needKey(cue)).toBe('sample@0.5');
    expect(needKey({ system: 'sample' })).toBe('sample');
    expect(() => parseIndex(index([{ ...cue, density: 0 }]))).toThrow();
    expect(() => parseIndex(index([{ ...cue, boardShift: 9 }]))).toThrow();
    expect(() => parseIndex(index([{ ...row(1), boardShift: 1 }]))).toThrow(); // board cues only
  });

  it('density: a cue without it plays its system exactly as before; with it, the emission thins and one-shots keep one', async () => {
    const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json') ? index([row(1)]) : syntheticSystem(), readTexture: async () => new Texture() });
    await library.ready;
    const prepared = await library.load('sample');
    // Omitted (or 1): the very same loaded system, so nothing about its emission can differ.
    expect(withDensity(prepared, undefined)).toBe(prepared);
    expect(withDensity(prepared, 1)).toBe(prepared);
    expect(measurePeak(withDensity(prepared, undefined), 0.6)).toBe(measurePeak(prepared, 0.6));
    // Halved: only the rate scale changes, and fewer particles live at the peak.
    const half = withDensity(prepared, 0.5);
    expect(half.model.emitters.map(e => e.rateScale)).toEqual(prepared.model.emitters.map(e => e.rateScale * 0.5));
    expect(half.model.emitters.map(({ rateScale, ...rest }) => rest)).toEqual(prepared.model.emitters.map(({ rateScale, ...rest }) => rest));
    expect(measurePeak(half, 0.6)).toBeLessThan(measurePeak(prepared, 0.6));
    expect(withDensity(prepared, 0.5)).toBe(half);
    // A one-shot of one particle keeps it.
    const shot = await createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json') ? index([row(1)])
      : syntheticSystem({ isSingleParticle: { type: 'bool', value: true }, rate: constant(num(1)) }), readTexture: async () => new Texture() }).load('sample');
    expect(measurePeak(withDensity(shot, 0.1), 0.6)).toBe(measurePeak(shot, 0.6));
    library.dispose();
  });

  it('starts where its target stands: a knocked-up body under the root does not lift the start', () => {
    const root = new Group(), body = new Group(); root.add(body); root.position.set(5, 0, 7);
    body.position.y = 40; // the renderer lifts the body, never the root (placeholder-renderer setLiftOffset)
    expect(standingPoint(root)).toEqual([5, 0, 7]);
  });

  it('parses only on a projectile, with a side of -1 or 1 and 0.5-8 cells', () => {
    expect(() => parseIndex(index([row(1)]))).not.toThrow();
    expect(() => parseIndex(index([row(-1, 0.5)]))).not.toThrow();
    expect(() => parseIndex(index([{ ...row(1), event: 'hit' }]))).toThrow();
    expect(() => parseIndex(index([{ ...row(1), rowSide: 2 as unknown as 1 }]))).toThrow();
    expect(() => parseIndex(index([{ ...row(1), rowCells: 0.2 }]))).toThrow();
    expect(() => parseIndex(index([{ ...row(1), rowCells: 9 }]))).toThrow();
    expect(() => parseIndex(index([{ ...row(1), rowCells: undefined }]))).toThrow();
    expect(() => parseIndex(index([{ ...row(1), rowToEnd: true, rowBeyond: 0.5, rowSpeed: 8 }]))).not.toThrow();
    expect(() => parseIndex(index([{ ...row(1), rowSpeed: 0.5 }]))).toThrow();
    expect(() => parseIndex(index([{ ...row(1), rowBeyond: 0.5 }]))).toThrow(); // only with rowToEnd
    expect(() => parseIndex(index([{ ...row(1), rowToEnd: true, rowBeyond: 2 }]))).toThrow();
    expect(() => parseIndex(index([{ system: 'sample', event: 'hit', delay: 0, duration: 1, rowToEnd: true }]))).toThrow();
  });

  it('builds each run between two fixed board points taken at the spawn, unattached, flying its travelSeconds', async () => {
    built.length = 0;
    const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json') ? index([row(-1), row(1)]) : syntheticSystem(), readTexture: async () => new Texture() });
    const scene = new Scene(), units = new Map(['caster', 'target'].map((id, i) => {
      const root = new Group(); root.position.set(i * 20 + 5, 0, i * 30); scene.add(root); root.updateMatrixWorld();
      return [id, { root, body: null, alive: true }];
    }));
    const runtime = createLtkRuntime(library, scene, id => units.get(id), {});
    await runtime.warm('vi');
    expect(runtime.play('vi', 'caster', ['target'])).toBe(true);
    runtime.update(1 / 30, new Camera());
    expect(built).toHaveLength(2);
    const at = units.get('target')!.root.position, toSystem = (x: number, y: number, z: number) => [x * AXIS_SIGN[0] / FX_SCALE, y / FX_SCALE, z / FX_SCALE];
    for (const [entry, side] of built.map((entry, i) => [entry, i === 0 ? -1 : 1] as const)) {
      expect(entry.options.attachment).toBeUndefined();
      expect(entry.options.projectileSeconds).toBe(0.3);
      expect(entry.options.anchor.originAt(0)).toEqual(toSystem(at.x, at.y, at.z));
      expect(entry.options.target.originAt(0)).toEqual(toSystem(at.x + side * 2 * cell, at.y, at.z));
    }
    // Taken at the spawn: the target moving afterwards leaves both runs where they were.
    units.get('target')!.root.position.x += 50; units.get('target')!.root.updateMatrixWorld();
    expect(built[1].options.target.originAt(0)).toEqual(toSystem(at.x - 50 + 2 * cell, at.y, at.z));
    runtime.dispose();
  });

  it('at its end a row run stops emitting and stays until it has played out, PLAY_OUT_CAP at most; a plain projectile still ends', async () => {
    built.length = 0;
    const plain: TimelineCue = { system: 'sample', event: 'projectile', delay: 0, duration: 0.6, travelSeconds: 0.3, bone: 'ground', targetBone: 'ground' };
    const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json') ? index([row(-1), row(1), plain]) : syntheticSystem(), readTexture: async () => new Texture() });
    const scene = new Scene(), units = new Map(['caster', 'target'].map((id, i) => {
      const root = new Group(); root.position.set(i * 20 + 5, 0, i * 30); scene.add(root); root.updateMatrixWorld();
      return [id, { root, body: null, alive: true }];
    }));
    const runtime = createLtkRuntime(library, scene, id => units.get(id), {});
    await runtime.warm('vi');
    expect(runtime.play('vi', 'caster', ['target'])).toBe(true);
    runtime.update(1 / 30, new Camera());
    expect(built).toHaveLength(3);
    const [left, right, flown] = built.map(entry => entry.fx);
    // Never played out on its own here: the left run is held by its particles, the right one empties after its end.
    Object.defineProperty(left, 'playedOut', { get: () => false });
    let rightOut = false; Object.defineProperty(right, 'playedOut', { get: () => rightOut });
    const stop = vi.spyOn(left, 'stop');
    for (let t = 1 / 30; t < 0.6 + 1 / 30; t += 1 / 30) runtime.update(1 / 30, new Camera());
    expect(flown.object.parent).toBeNull();
    expect(left.object.parent).toBe(scene);
    expect(right.object.parent).toBe(scene);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(runtime.playing('caster')).toBe(false);
    rightOut = true; runtime.update(1 / 30, new Camera());
    expect(right.object.parent).toBeNull();
    for (let t = 0; t < PLAY_OUT_CAP - 0.1; t += 1 / 30) runtime.update(1 / 30, new Camera());
    expect(left.object.parent).toBe(scene);
    for (let t = 0; t < 0.2; t += 1 / 30) runtime.update(1 / 30, new Camera());
    expect(left.object.parent).toBeNull();
    runtime.dispose();
  });

  it('a run playing out gives way: its reserve shrinks to what it still holds, and a new run lacking room takes it first', async () => {
    built.length = 0;
    const later: TimelineCue = { system: 'sample', event: 'cast-start', delay: 0.7, duration: 0.5, bone: 'ground' };
    const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json') ? index([row(-1), row(1), later]) : syntheticSystem(), readTexture: async () => new Texture() });
    const scene = new Scene(), units = new Map(['caster', 'target'].map((id, i) => {
      const root = new Group(); root.position.set(i * 20 + 5, 0, i * 30); scene.add(root); root.updateMatrixWorld();
      return [id, { root, body: null, alive: true }];
    }));
    // Room for the two rows and nothing else.
    const budget = { live: 0, max: 2 * MIN_RESERVE }, runtime = createLtkRuntime(library, scene, id => units.get(id), { budget });
    await runtime.warm('vi');
    expect(runtime.play('vi', 'caster', ['target'])).toBe(true);
    runtime.update(1 / 30, new Camera());
    expect(built).toHaveLength(2);
    const [left, right] = built.map(entry => entry.fx);
    // Both still hold particles past their end, so neither plays out on its own before the later cue.
    for (const fx of [left, right]) Object.defineProperty(fx, 'playedOut', { get: () => false });
    let most = 0;
    for (let t = 1 / 30; t < 0.8; t += 1 / 30) { runtime.update(1 / 30, new Camera()); most = Math.max(most, budget.live); }
    expect(most).toBeLessThanOrEqual(budget.max);
    expect(built).toHaveLength(3);
    expect(built[2].fx.object.parent).toBe(scene);
    runtime.dispose();
  });

  it('a row run whose caster dies stops emitting and keeps its planned end: it does not play out past it', async () => {
    built.length = 0;
    const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json') ? index([row(-1)]) : syntheticSystem(), readTexture: async () => new Texture() });
    const scene = new Scene(), units = new Map(['caster', 'target'].map((id, i) => {
      const root = new Group(); root.position.set(i * 20 + 5, 0, i * 30); scene.add(root); root.updateMatrixWorld();
      return [id, { root, body: null, alive: true }];
    }));
    const runtime = createLtkRuntime(library, scene, id => units.get(id), {});
    await runtime.warm('vi');
    expect(runtime.play('vi', 'caster', ['target'])).toBe(true);
    runtime.update(1 / 30, new Camera());
    expect(built).toHaveLength(1);
    const fx = built[0]!.fx;
    // Its particles never play out on their own here: only its planned end can remove it.
    Object.defineProperty(fx, 'playedOut', { get: () => false });
    const stop = vi.spyOn(fx, 'stop');
    for (let t = 0; t < 0.1; t += 1 / 30) runtime.update(1 / 30, new Camera());
    units.get('caster')!.alive = false; runtime.stopUnit('caster');
    expect(stop).toHaveBeenCalledTimes(1);
    for (let t = 0.1; t < 0.5; t += 1 / 30) runtime.update(1 / 30, new Camera());
    expect(fx.object.parent).toBe(scene);
    for (let t = 0.5; t < 0.7; t += 1 / 30) runtime.update(1 / 30, new Camera());
    expect(fx.object.parent).toBeNull();
    expect(stop).toHaveBeenCalledTimes(1);
    runtime.dispose();
  });

  it('a dead target: from its snapshot point, or from where it stood when the cast played; never from the caster', async () => {
    const setup = async (delay: number) => {
      built.length = 0;
      const cues = [row(-1), row(1)].map(cue => ({ ...cue, delay }));
      const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json') ? index(cues) : syntheticSystem(), readTexture: async () => new Texture() });
      const scene = new Scene(), units = new Map(['caster', 'target'].map((id, i) => { const root = new Group(); root.position.set(i * 40, 0, i * 10); return [id, { root, body: null, alive: true }]; }));
      const runtime = createLtkRuntime(library, scene, id => units.get(id), {});
      await runtime.warm('vi');
      return { runtime, units };
    };
    const toSystem = (x: number, y: number, z: number) => [x * AXIS_SIGN[0] / FX_SCALE, y / FX_SCALE, z / FX_SCALE];
    // Killed by this very cast, its place kept (snapshotTargets): both runs start at that place.
    let { runtime, units } = await setup(0);
    units.get('target')!.alive = false;
    expect(runtime.play('vi', 'caster', ['target'], 'cast', { snapshotTargets: true })).toBe(true);
    runtime.update(1 / 30, new Camera());
    expect(built).toHaveLength(2);
    for (const entry of built) expect(entry.options.anchor.originAt(0)).toEqual(toSystem(40, 0, 10));
    runtime.dispose();
    // Dead before it starts (its body moved after the cast): both runs start where it stood when the cast played (Fable 11-13;
    // before, neither played).
    ({ runtime, units } = await setup(0.1));
    expect(runtime.play('vi', 'caster', ['target'])).toBe(true);
    units.get('target')!.alive = false; units.get('target')!.root.position.set(80, 0, 10);
    for (let f = 0; f < 10; f++) runtime.update(1 / 30, new Camera());
    expect(built).toHaveLength(2);
    for (const entry of built) expect(entry.options.anchor.originAt(0)).toEqual(toSystem(40, 0, 10));
    runtime.dispose();
  });

  it('a pair (together) waits for room for both and starts in one frame, or is dropped whole once overdue', async () => {
    const pair = [{ ...row(-1), together: 'pair' }, { ...row(1), together: 'pair' }];
    const make = async () => {
      built.length = 0;
      const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json') ? { ...index(pair), systems: { sample: 'systems/sample.json', other: 'systems/other.json' },
        skills: { vi: pair, 'vi-filler': [{ system: 'other', event: 'cast-start', delay: 0, duration: 0.2, main: true }],
        'vi-long': [{ system: 'other', event: 'cast-start', delay: 0, duration: 1, main: true }] } } : syntheticSystem(), readTexture: async () => new Texture() });
      const scene = new Scene(), units = new Map(['caster', 'target'].map((id, i) => { const root = new Group(); root.position.set(i * 20, 0, 0); scene.add(root); return [id, { root, body: null, alive: true }]; }));
      // Room for one run beside the filler, not two: warm measured each synthetic system below the floor (MIN_RESERVE).
      const budget = { live: 0, max: 2.5 * MIN_RESERVE }, runtime = createLtkRuntime(library, scene, id => units.get(id), { budget });
      await runtime.warm('vi');
      return { runtime, scene, budget };
    };
    const live = (scene: Scene) => scene.children.filter(o => o.userData.ltkSystem === 'sample').length;
    // The filler holds its room until it ends at 0.2 s: the pair waits, then both start in the same frame.
    let { runtime, scene } = await make();
    expect(runtime.play('vi', 'caster', ['target'], 'cast', { skill: 'vi-filler' })).toBe(true);
    runtime.update(1 / 30, new Camera());
    expect(runtime.play('vi', 'caster', ['target'])).toBe(true);
    runtime.update(1 / 30, new Camera());
    expect(live(scene)).toBe(0); expect(runtime.queued).toBe(2);
    for (let f = 0; f < 6 && !live(scene); f++) { runtime.update(1 / 30, new Camera()); expect([0, 2]).toContain(live(scene)); }
    expect(live(scene)).toBe(2);
    runtime.dispose();
    // A filler that outlasts the pair's 0.3 s window: neither half ever starts.
    ({ runtime, scene } = await make());
    expect(runtime.play('vi', 'caster', ['target'], 'cast', { skill: 'vi-long' })).toBe(true);
    runtime.update(1 / 30, new Camera());
    expect(runtime.play('vi', 'caster', ['target'])).toBe(true);
    for (let f = 0; f < 30; f++) { runtime.update(1 / 30, new Camera()); expect(live(scene)).toBe(0); }
    expect(runtime.queued).toBe(0);
    runtime.dispose();
  });

  // 11-16: warm measures a projectile cue's system in flight (MEASURE_FLIGHT), so a rate the flight drives is reserved on
  // the first play. It measured nothing standing still before, and the first play ran over its reservation.
  it('a first play of a system whose rate the flight drives reserves what its flight holds', async () => {
    built.length = 0;
    // Its rate comes from its own speed: standing still it emits next to nothing; flying, it emits up to its pool.
    const flying = syntheticSystem({ rateByVelocityFunction: struct('ValueVector2', { constantValue: { type: 'vector', values: [4, 0] } }),
      MaximumRateByVelocity: num(600), lifetime: num(1), particleLifetime: constant(num(0.5)) });
    const cues: TimelineCue[] = [{ system: 'flying', event: 'projectile', delay: 0, duration: 0.6, travelSeconds: 0.5, bone: 'ground', targetBone: 'ground' },
      { system: 'other', event: 'cast-start', delay: 0, duration: 0.6, main: true }];
    const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json')
      ? { version: 1, systems: { flying: 'systems/flying.json', other: 'systems/other.json' }, assets: { 'synthetic.tex': 'texture.png' }, skills: { vi: cues } }
      : url.includes('flying') ? flying : syntheticSystem(), readTexture: async () => new Texture() });
    const scene = new Scene(), units = new Map(['caster', 'target'].map((id, i) => { const root = new Group(); root.position.set(i * 300, 0, 0); return [id, { root, body: null, alive: true }]; }));
    const budget = { live: 0, max: 1500 }, runtime = createLtkRuntime(library, scene, id => units.get(id), { budget });
    await runtime.warm('vi');
    expect(runtime.play('vi', 'caster', ['target'])).toBe(true);
    runtime.update(1 / 30, new Camera());
    expect(scene.children.map(o => o.userData.ltkSystem).sort()).toEqual(['flying', 'other']);
    const reserved = budget.live - MIN_RESERVE;
    expect(reserved).toBeGreaterThan(MIN_RESERVE);
    const entry = built.find(entry => entry.fx.object.userData.ltkSystem === 'flying')!, run = entry.fx;
    let peak = 0; for (let f = 0; f < 20; f++) { runtime.update(1 / 30, new Camera()); peak = Math.max(peak, run.peak); }
    // The flight it was measured on is longer than this one: the run's room holds all it emits, and the reservation is at
    // least what it holds or the reserve cap.
    expect(peak).toBeGreaterThan(MIN_RESERVE); expect(peak).toBeLessThanOrEqual(entry.options.rootRoom);
    expect(reserved).toBeGreaterThanOrEqual(Math.min(250, peak));
    runtime.dispose();
  });

  it('a first play its warm measured too low (a flight far past the measured one) keeps every particle, then reserves what it held', async () => {
    built.length = 0;
    // Its rate comes from its own speed: the measured flight (MEASURE_FLIGHT over the cue's travel) holds less than the
    // floor, while this flight covers many times that distance in the same time and emits well past it.
    const flying = syntheticSystem({ rateByVelocityFunction: struct('ValueVector2', { constantValue: { type: 'vector', values: [0.03, 0] } }),
      MaximumRateByVelocity: num(600), lifetime: num(1), particleLifetime: constant(num(0.5)) });
    const cues: TimelineCue[] = [{ system: 'flying', event: 'projectile', delay: 0, duration: 0.6, travelSeconds: 0.5, bone: 'ground', targetBone: 'ground' },
      { system: 'other', event: 'cast-start', delay: 0, duration: 0.6, main: true }];
    const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json')
      ? { version: 1, systems: { flying: 'systems/flying.json', other: 'systems/other.json' }, assets: { 'synthetic.tex': 'texture.png' }, skills: { vi: cues } }
      : url.includes('flying') ? flying : syntheticSystem(), readTexture: async () => new Texture() });
    // The target stands about five times the measured flight away (MEASURE_FLIGHT is four cells).
    const FAR = 1200;
    const scene = new Scene(), units = new Map(['caster', 'target'].map((id, i) => { const root = new Group(); root.position.set(i * FAR, 0, 0); return [id, { root, body: null, alive: true }]; }));
    // Room for exactly what the two were measured to need: an underestimate does not stop the other from playing.
    const budget = { live: 0, max: 2 * MIN_RESERVE }, runtime = createLtkRuntime(library, scene, id => units.get(id), { budget });
    await runtime.warm('vi');
    expect(runtime.play('vi', 'caster', ['target'])).toBe(true);
    runtime.update(1 / 30, new Camera());
    expect(scene.children.map(o => o.userData.ltkSystem).sort()).toEqual(['flying', 'other']);
    expect(budget.live).toBe(2 * MIN_RESERVE);
    const run = built.find(entry => entry.fx.object.userData.ltkSystem === 'flying')!.fx;
    let peak = 0; for (let f = 0; f < 20; f++) { runtime.update(1 / 30, new Camera()); peak = Math.max(peak, run.peak); }
    // Over its reservation, nothing is cut (its peak stays under the run's room): the accounting runs short (by peak −
    // reservation) until the play ends.
    expect(peak).toBeGreaterThan(MIN_RESERVE); expect(peak).toBeLessThan(ROOT_PARTICLES); expect(budget.live).toBeLessThanOrEqual(budget.max);
    for (let f = 0; f < 10; f++) runtime.update(1 / 30, new Camera());
    expect(runtime.active).toBe(0);
    // The finished play raised its need: the next one reserves what it held.
    budget.max = 1500;
    expect(runtime.play('vi', 'caster', ['target'])).toBe(true);
    runtime.update(1 / 30, new Camera());
    expect(budget.live).toBe(Math.min(250, Math.ceil(peak * 1.25)) + MIN_RESERVE);
    runtime.dispose();
  });

  it('a first cast under a tight budget: a heavy landing keeps its room, the pair waits whole and starts or drops whole', async () => {
    // Heavy systems (high rate) measure high in place, so even measured first plays can fill the budget.
    const heavy = syntheticSystem({ rate: constant(num(200)), lifetime: num(1), particleLifetime: constant(num(0.6)) });
    const rowSystem = syntheticSystem({ rate: constant(num(60)), lifetime: num(1), particleLifetime: constant(num(0.5)) });
    const setup = async (landing: number, rowsDelay: number) => {
      built.length = 0;
      const cues: TimelineCue[] = [{ system: 'heavy', event: 'cast-start', delay: 0, duration: landing, main: true },
        ...[-1, 1].map(side => ({ ...row(side as -1 | 1), system: 'rows', delay: rowsDelay, together: 'pair' }))];
      const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json')
        ? { version: 1, systems: { heavy: 'systems/heavy.json', rows: 'systems/rows.json' }, assets: { 'synthetic.tex': 'texture.png' }, skills: { vi: cues } }
        : url.includes('heavy') ? heavy : rowSystem, readTexture: async () => new Texture() });
      const scene = new Scene(), units = new Map(['caster', 'target'].map((id, i) => { const root = new Group(); root.position.set(i * 60, 0, 0); return [id, { root, body: null, alive: true }]; }));
      const reserve = (id: string, seconds: number) => Math.min(250, Math.max(MIN_RESERVE, Math.ceil(measurePeak(library.get(id)!, seconds) * 1.25)));
      const budget = { live: 0, max: 0 }, runtime = createLtkRuntime(library, scene, id => units.get(id), { budget });
      await runtime.warm('vi');
      const heavyRoom = reserve('heavy', landing), rowRoom = reserve('rows', 0.6);
      budget.max = heavyRoom + 1.5 * rowRoom; // room for the heavy landing and one row run, never both rows beside it
      const rows = () => scene.children.filter(o => o.userData.ltkSystem === 'rows').length;
      return { runtime, scene, budget, rows, heavyRoom, rowRoom };
    };
    // The heavy landing ends at 0.2 s, inside the pair's 0.3 s: both rows start in one frame, after it.
    let { runtime, budget, rows, heavyRoom, rowRoom } = await setup(0.2, 0);
    expect(heavyRoom).toBeGreaterThan(rowRoom); expect(rowRoom).toBeGreaterThan(MIN_RESERVE);
    expect(runtime.play('vi', 'caster', ['target'])).toBe(true);
    let started = -1;
    for (let f = 0; f < 15; f++) { runtime.update(1 / 30, new Camera()); expect([0, 2]).toContain(rows()); if (rows() && started < 0) started = f; }
    expect(started).toBeGreaterThan(0); expect(budget.live).toBeLessThanOrEqual(budget.max);
    runtime.dispose();
    // The heavy landing outlasts the pair's window: neither row ever starts, and the landing plays on.
    ({ runtime, budget, rows } = await setup(1, 0));
    expect(runtime.play('vi', 'caster', ['target'])).toBe(true);
    for (let f = 0; f < 20; f++) { runtime.update(1 / 30, new Camera()); expect(rows()).toBe(0); }
    expect(runtime.queued).toBe(0); expect(runtime.active).toBe(1); expect(budget.live).toBeLessThanOrEqual(budget.max);
    runtime.dispose();
  });

  it('Vi: Landing_Mis is her row shockwave, both ways from the landing, and nothing else of hers flies it', () => {
    const cues = S13_TIMELINES.vi.filter(cue => cue.system === '84b969e0');
    expect(cues.map(cue => cue.rowSide)).toEqual([-1, 1]);
    for (const cue of cues) {
      expect(cue).toMatchObject({ event: 'projectile', delay: VI_ROW_SHOCKWAVE.delay, rowCells: VI_ROW_SHOCKWAVE.cells, rowToEnd: true,
        rowBeyond: VI_ROW_SHOCKWAVE.beyond, rowSpeed: VI_ROW_SHOCKWAVE.speed, primary: true, together: 'row' });
      expect(cue.travelSeconds).toBeCloseTo(VI_ROW_SHOCKWAVE.cells / VI_ROW_SHOCKWAVE.speed, 12);
      expect(cue.duration).toBeCloseTo(cue.travelSeconds! + VI_ROW_SHOCKWAVE.linger, 12);
    }
  });
});
