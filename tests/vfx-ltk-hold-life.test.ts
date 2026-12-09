// Lives held still (EmitterModel.holdLifeAt, cue-overrides.ts LIFE_HELD_LAYERS): a layer's over-life curves and its end stand
// at one age while its run goes on and what runs on its age in seconds goes on, then it ends as authored once its run stops,
// a child system's layers with the root's stop. Synthetic systems, no assets; the wired layers are named as in the list for
// Jayce's ring gate so the loader holds them.
import { Camera, Group, Scene, Texture } from 'three';
import { describe, expect, it, vi } from 'vitest';
const built: any[] = [];
vi.mock('../src/rendering/three-mode/vfx-ltk/particles', async importOriginal => {
  const real: any = await importOriginal();
  return { ...real, createLtkParticles: (p: unknown, o: unknown) => { const fx = real.createLtkParticles(p, o); built.push(fx); return fx; } };
});
import type { SystemModel } from '../src/rendering/three-mode/vfx-ltk/engine/model/model';
import { readVfxSystem } from '../src/rendering/three-mode/vfx-ltk/engine/parsing/readVfxSystem';
import { createDriver } from '../src/rendering/three-mode/vfx-ltk/engine/simulation/driver';
import { age01 } from '../src/rendering/three-mode/vfx-ltk/engine/simulation/particleRead';
import { createVfxLibrary, lifeHoldAge, lifeHoldLead } from '../src/rendering/three-mode/vfx-ltk/loader';
import { createLtkRuntime } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { CUE_EXTRA_SKILLS, LIFE_HELD_LAYERS } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { JAYCE_RING_GATE, JAYCE_RING_SKILL, jayceSkills } from '../src/rendering/three-mode/vfx-ltk/champions/jayce';
import { jayceRingPlan } from '../src/rendering/three-mode/vfx-ltk/jayce-ring';
import { constant, num, struct, syntheticSystem, vec } from './vfx-ltk-synthetic';

const LIFE = 1.5, GOES_FROM = 0.6; // each particle lives 1.5 s on its own; its size runs out over its last 40%
const list = (items: unknown[]) => ({ type: 'container', items }) as never;
const shrinking = struct('ValueVector3', { constantValue: vec(1, 1, 1), dynamics: struct('VfxAnimatedVector3fVariableData', {
  times: list([num(0), num(GOES_FROM), num(1)]), values: list([vec(1, 1, 1), vec(1, 1, 1), vec(0, 0, 0)]) }) });
const layer = (name: string, extra: Record<string, unknown> = {}) => syntheticSystem({ emitterName: { type: 'string', value: name },
  particleLifetime: constant(num(LIFE)), birthVelocity: constant(vec(0, 0, 0)), scale0: shrinking, ...extra } as never);
const [PARENT, CHILD] = LIFE_HELD_LAYERS[JAYCE_RING_GATE]!;
const FADES_FROM = 0.8; // a layer that also fades out, from later than its size starts to go
const fading = { color: struct('ValueColor', { constantValue: vec(1, 1, 1, 1), dynamics: struct('VfxAnimatedColorVariableData', {
  times: list([num(0), num(FADES_FROM), num(1)]), values: list([vec(1, 1, 1, 1), vec(1, 1, 1, 1), vec(1, 1, 1, 0)]) }) }) };
const LEAD = (FADES_FROM - GOES_FROM) * LIFE;
const flat = (...values: number[]) => ({ constant: values, keys: [], tables: [] });
const anchor = { originAt: () => [0, 0, 0] as [number, number, number], basisInto: (_t: number, out: Float32Array) => { out.set([1, 0, 0, 0, 1, 0, 0, 0, 1]); return out; } };

/**
 * A root layer riding one child system a particle, both as `hold` sets them, driven at 60 fps, let go at `letGoAt` (the run
 * going on) or stopped at `stopAt`.
 */
function drive(hold: { life?: number; age?: number }, letGoAt: number, stopAt?: number) {
  const child = readVfxSystem(layer(CHILD!)), parent = readVfxSystem(layer(PARENT!));
  const held = (m: SystemModel) => m.emitters.map(e => ({ ...e, ...(hold.life !== undefined ? { holdLifeAt: hold.life } : {}), ...(hold.age !== undefined ? { holdAgeAt: hold.age } : {}) }));
  const model = { ...parent, emitters: held(parent).map(e => ({ ...e, childSet: { children: [{ ...child, emitters: held(child) }], bones: [], probability: flat(0), onDeath: false, inheritance: null } })) };
  const driver = createDriver(3, { capacity: 50, seekable: false, childBudget: 400, maxChildren: 16 });
  driver.swap(model as never);
  driver.steer({ life: 'once', height: 0, joints: null, stopAt, letGoAt, motion: { kind: 'bone', anchor, target: null } } as never);
  let time = 0;
  const pools = () => [driver.pool, ...[...new Set(driver.births().map(b => b.path))].flatMap(path => driver.sources(path).map(s => s.pool))];
  const heldEver = { any: false };
  const to = (seconds: number) => { while (time < seconds - 1e-9) { driver.advance(1 / 60); time += 1 / 60;
    for (const pool of pools()) for (let at = 0; at < pool.count; at++) if (pool.heldFor[at] !== 0) heldEver.any = true; } };
  const live = () => ({ root: driver.pool.count, children: pools().slice(1).reduce((sum, pool) => sum + pool.count, 0) });
  const through = () => pools().flatMap(pool => Array.from({ length: pool.count }, (_, at) => age01(pool, at, driver.time)));
  const lived = () => Array.from({ length: driver.pool.count }, (_, at) => driver.time - driver.pool.birthTime[at]!);
  return { to, live, through, lived, heldEver };
}

describe('lives held still until their run stops', () => {
  it('a held layer, its child too, stands at its hold past its own life, its age in seconds running on, and ends as authored from the root\'s stop', () => {
    const hold = GOES_FROM * LIFE, run = drive({ life: hold }, 2.5);
    run.to(2.2);
    expect(run.live().root).toBeGreaterThan(0); expect(run.live().children).toBeGreaterThan(0);
    for (const at of run.through()) expect(at).toBeCloseTo(GOES_FROM, 2);
    for (const seconds of run.lived()) expect(seconds).toBeGreaterThan(2); // a spin or a scroll read on it goes on
    run.to(2.5 + 0.3); // let go at 2.5 (the run going on): every layer, the child's with the root's, runs its last stretch
    expect(run.live().children).toBeGreaterThan(0);
    for (const at of run.through()) { expect(at).toBeGreaterThan(GOES_FROM + 0.1); expect(at).toBeLessThan(1); }
    run.to(2.5 + (1 - GOES_FROM) * LIFE + 0.05);
    expect(run.live()).toEqual({ root: 0, children: 0 });
  });
  it('a stop lets go too, the child\'s layers with the root\'s (a stop takes away at once what has no linger, as it always has)', () => {
    const run = drive({ life: GOES_FROM * LIFE }, 99, 2.5);
    run.to(2.4); expect(run.live().children).toBeGreaterThan(0);
    run.to(2.5 + (1 - GOES_FROM) * LIFE + 0.05); expect(run.live()).toEqual({ root: 0, children: 0 });
  });
  it('a layer not held lives its own life, and one held at an age (the existing hold, Viktor\'s field) is untouched by the new one', () => {
    const plain = drive({}, 2.5);
    plain.to(1.0); for (const [at, through] of plain.through().entries()) expect(through, String(at)).toBeLessThan(1);
    plain.to(LIFE + 0.25 + 1 / 30); expect(plain.live().root).toBe(0);
    expect(plain.heldEver.any).toBe(false);
    const aged = drive({ age: 1 }, 2.5);
    aged.to(2.2); expect(aged.live().root).toBeGreaterThan(0);
    for (const seconds of aged.lived()) expect(seconds).toBeCloseTo(1, 1); // the age hold moves the birth, as it always has
    aged.to(3.5); expect(aged.heldEver.any).toBe(false);
  });
  it('reads the hold off the listed layers themselves: the earliest age any of them starts to go', () => {
    const model = readVfxSystem(layer(PARENT!));
    expect(lifeHoldAge(model, [PARENT!])).toBeCloseTo(GOES_FROM * LIFE, 9);
    expect(lifeHoldAge(model, ['not-listed'])).toBeUndefined();
    const steady = readVfxSystem(syntheticSystem({ emitterName: { type: 'string', value: PARENT }, particleLifetime: constant(num(LIFE)) } as never));
    expect(lifeHoldAge(steady, [PARENT!])).toBeUndefined();
  });
  it('reads off them too how long past the hold every one of them takes to be on its way out', () => {
    const one = readVfxSystem(layer(PARENT!)), late = readVfxSystem(layer(CHILD!, fading));
    const both = { emitters: [...one.emitters, ...late.emitters] };
    expect(lifeHoldAge(both, [PARENT!, CHILD!])).toBeCloseTo(GOES_FROM * LIFE, 9);
    expect(lifeHoldLead(both, [PARENT!, CHILD!], GOES_FROM * LIFE)).toBeCloseTo(LEAD, 9);
    expect(lifeHoldLead(one, [PARENT!], GOES_FROM * LIFE)).toBe(0);
    expect(lifeHoldLead(both, [PARENT!], GOES_FROM * LIFE)).toBe(0); // the fading layer not listed
  });
});

describe("Jayce's ring holds its gates up until it lets them go (loader, timeline and runtime as wired)", () => {
  const BOARD = { columns: 7, rows: 8, hexRadius: 34, origin: { x: 50, y: 50 } };
  async function setup(late = false) {
    built.length = 0;
    const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json')
      ? { version: 1, systems: Object.fromEntries([...new Set([...Object.values(jayceSkills), ...Object.entries(CUE_EXTRA_SKILLS).filter(([key]) => key.startsWith('jayce')).map(([, cues]) => cues)].flat().map(cue => cue.system))].map(id => [id, `systems/${id}.json`])),
        assets: { 'synthetic.tex': 'a.png' },
        skills: { [JAYCE_RING_SKILL]: jayceSkills[JAYCE_RING_SKILL]!,
          'jayce-back': [{ system: JAYCE_RING_GATE, event: 'hit', primary: true, delay: 0, duration: 1, stopAfter: .3, fadeOut: true }] } }
      : layer(PARENT!, late ? fading : {}), readTexture: async () => new Texture() });
    const units = new Map([['jy', { root: new Group(), body: null, alive: true, disposed: false }], ['e0', { root: new Group(), body: null, alive: true, disposed: false }]]);
    const budget = { live: 0, max: 100000 };
    const runtime = createLtkRuntime(library, new Scene(), id => units.get(id) as never, { budget });
    for (const skill of [JAYCE_RING_SKILL, 'jayce-back']) await runtime.warm(skill);
    const camera = new Camera();
    let clock = 0;
    const to = (seconds: number) => { while (clock < seconds - 1e-9) { runtime.update(1 / 60, camera); clock += 1 / 60; } };
    const gates = () => built.filter(f => f.object.userData.ltkSystem === JAYCE_RING_GATE);
    const cells = (n: number) => Array.from({ length: n }, (_, k) => [BOARD.origin.x + 59 * (k % 7), 0, BOARD.origin.y + 51 * (3 + k % 3)] as [number, number, number]);
    return { runtime, to, gates, cells, budget, at: () => clock, clockOf: () => clock };
  }
  it('every gate stands past its own life until its let-go, then plays its end; a new fight carries none of it', async () => {
    const { runtime, to, gates, cells, clockOf } = await setup();
    const blast = 1.0, plan = jayceRingPlan(BOARD, cells(4), () => 0.55, [200, 0, 400], blast);
    expect(runtime.play('jayce', 'jy', ['e0'], 'cast', { skill: JAYCE_RING_SKILL, board: [200, 0, 250], strikePlan: plan })).toBe(true);
    const lets = plan.map(e => e.open + e.release!), first = Math.min(...lets), last = Math.max(...lets);
    expect(first).toBeGreaterThan(LIFE + 0.2); // past the gates' own life
    to(first - 0.05);
    expect(gates()).toHaveLength(4);
    for (const fx of gates()) { expect(fx.driver.pool.count).toBeGreaterThan(0); for (let at = 0; at < fx.driver.pool.count; at++) expect(age01(fx.driver.pool, at, fx.driver.time)).toBeCloseTo(GOES_FROM, 2); }
    to(last + 0.3); // each gate let go at its time runs its last stretch
    for (const fx of gates()) for (let at = 0; at < fx.driver.pool.count; at++) expect(age01(fx.driver.pool, at, fx.driver.time)).toBeGreaterThan(GOES_FROM + 0.1);
    to(last + (1 - GOES_FROM) * LIFE + 0.1); // each runs out on its own curves, no later
    expect(gates().every(fx => fx.driver.pool.count === 0)).toBe(true);
    // The next ring, on the same gates (parked and reused), is not let go at the last ring's times.
    const later = jayceRingPlan(BOARD, cells(4), () => 0.55, [200, 0, 400], 3.0);
    const live = () => gates().filter(fx => fx.object.parent);
    let restart = clockOf();
    expect(runtime.play('jayce', 'jy', ['e0'], 'cast', { skill: JAYCE_RING_SKILL, board: [200, 0, 250], strikePlan: later })).toBe(true);
    to(restart + 0.05);
    expect(live()).toHaveLength(4); expect(gates()).toHaveLength(4); // reused, none built anew
    for (const fx of live()) for (let k = 0; k < fx.driver.pool.count; k++) expect(fx.driver.pool.heldFor[k]).toBe(0);
    to(restart + last + 0.2); // past every let-go of the last ring, before any of this one's
    for (const fx of live()) for (let k = 0; k < fx.driver.pool.count; k++) expect(age01(fx.driver.pool, k, fx.driver.time)).toBeCloseTo(GOES_FROM, 2);
    // Switching fights with a ring standing: its gates go with the fight, and the next fight's start afresh.
    runtime.clear();
    expect(live()).toHaveLength(0);
    restart = clockOf();
    expect(runtime.play('jayce', 'jy', ['e0'], 'cast', { skill: JAYCE_RING_SKILL, board: [200, 0, 250], strikePlan: later })).toBe(true);
    to(restart + 0.05);
    expect(live()).toHaveLength(4);
    for (const fx of live()) for (let k = 0; k < fx.driver.pool.count; k++) { expect(fx.driver.pool.heldFor[k]).toBe(0); expect(age01(fx.driver.pool, k, fx.driver.time)).toBeLessThan(0.1); }
    runtime.dispose();
  });
  it('a gate whose layers take a while to all be going is let go that much sooner, so its closing shows at its time', async () => {
    const { runtime, to, gates, cells } = await setup(true);
    const plan = jayceRingPlan(BOARD, cells(1), () => 0.55, [200, 0, 400], 1.0);
    expect(runtime.play('jayce', 'jy', ['e0'], 'cast', { skill: JAYCE_RING_SKILL, board: [200, 0, 250], strikePlan: plan })).toBe(true);
    const shows = plan[0]!.open + plan[0]!.release!;
    to(shows - LEAD - 0.05);
    const [gate] = gates();
    for (let at = 0; at < gate!.driver.pool.count; at++) expect(age01(gate!.driver.pool, at, gate!.driver.time)).toBeCloseTo(GOES_FROM, 2);
    to(shows - LEAD + 0.1);
    expect(gate!.driver.pool.count).toBeGreaterThan(0);
    for (let at = 0; at < gate!.driver.pool.count; at++) expect(age01(gate!.driver.pool, at, gate!.driver.time)).toBeGreaterThan(GOES_FROM + 0.03);
    to(shows); // at its time every layer is going: the fade has begun
    for (let at = 0; at < gate!.driver.pool.count; at++) expect(age01(gate!.driver.pool, at, gate!.driver.time)).toBeGreaterThanOrEqual(FADES_FROM - 0.02);
    runtime.dispose();
  });
  it('a standing gate holds in the particle budget what it has live, not its whole reserve; a row not held keeps its reserve', async () => {
    const { runtime, to, gates, cells, budget, clockOf } = await setup();
    const liveOf = (fx: (typeof built)[number]) => fx.driver.pool.count + (fx.children ? fx.driver.childRoom().particles : 0);
    const plan = jayceRingPlan(BOARD, cells(4), () => 0.55, [200, 0, 400], 1.0);
    expect(runtime.play('jayce', 'jy', ['e0'], 'cast', { skill: JAYCE_RING_SKILL, board: [200, 0, 250], strikePlan: plan })).toBe(true);
    to(0.2);
    const admitted = budget.live;
    to(LIFE + 0.2); // standing, held
    const standing = gates().filter(fx => fx.object.parent);
    expect(standing).toHaveLength(4);
    const held = standing.reduce((sum, fx) => sum + liveOf(fx), 0);
    expect(held).toBeGreaterThan(0);
    expect(budget.live).toBe(held);
    expect(budget.live).toBeLessThan(admitted);
    runtime.clear();
    expect(budget.live).toBe(0);
    // A row of his not held (no let-go) reserves as before.
    expect(runtime.play('jayce', 'jy', ['e0'], 'cast', { skill: 'jayce-back' })).toBe(true);
    to(clockOf() + 0.25);
    const one = built.filter(fx => fx.object.parent);
    expect(one).toHaveLength(1);
    expect(budget.live).toBeGreaterThan(liveOf(one[0]!));
    runtime.dispose();
  });
  it('a new ring\'s first gate opening lets the last ring\'s standing gates go at once, each playing its end', async () => {
    const { runtime, to, gates, cells, at } = await setup();
    const plan = jayceRingPlan(BOARD, cells(4), () => 0.55, [200, 0, 400], 1.0);
    runtime.play('jayce', 'jy', ['e0'], 'cast', { skill: JAYCE_RING_SKILL, board: [200, 0, 250], strikePlan: plan });
    to(LIFE + 0.3);
    const old = gates().slice(); expect(old.every(fx => fx.driver.pool.count > 0)).toBe(true);
    const stoppedAt = at();
    runtime.letGoSystems('jy', [JAYCE_RING_GATE]); // as the bridge does right before the new ring plays
    to(stoppedAt + 0.1);
    for (const fx of old) { expect(fx.driver.pool.count).toBeGreaterThan(0); for (let k = 0; k < fx.driver.pool.count; k++) expect(age01(fx.driver.pool, k, fx.driver.time)).toBeGreaterThan(GOES_FROM); }
    to(stoppedAt + (1 - GOES_FROM) * LIFE + 0.1);
    expect(old.every(fx => fx.driver.pool.count === 0)).toBe(true);
    runtime.dispose();
  });
});
