import { Camera, Group, PerspectiveCamera, Scene, Texture, Vector3 } from 'three';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { mapSkillTimeline, type StrikePlan, type TimelineCue } from '../src/rendering/three-mode/vfx-ltk/timeline';

// Every particle set the runtime builds, with the options it was built with.
const built: { options: any; fx?: any }[] = [];
vi.mock('../src/rendering/three-mode/vfx-ltk/particles', async importOriginal => {
  const real: any = await importOriginal();
  return { ...real, createLtkParticles: (prepared: unknown, options: any) => { const fx = real.createLtkParticles(prepared, options); built.push({ options, fx }); return fx; } };
});
import { createVfxLibrary } from '../src/rendering/three-mode/vfx-ltk/loader';
import { createLtkRuntime, LTK_RUN_STATS, MAX_LTK_SYSTEMS } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { cameraPitchAt, pointAnchor, type CameraView } from '../src/rendering/three-mode/vfx-ltk/particles';
import { createBatch2VfxBridge } from '../src/rendering/three-mode/vfx-ltk/batch2-bridge';
import { JAYCE_RING_SKILL, JAYCE_RING_GATE, jayceCrystalLandTick as renderLandTick, jayceSkills, jayceTogetherBlastTick } from '../src/rendering/three-mode/vfx-ltk/champions/jayce';
import { JAYCE_RING_TIMING, gateRing, jayceRingPlan } from '../src/rendering/three-mode/vfx-ltk/jayce-ring';
import { CUE_EXTRA_SKILLS } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { withCueOverrides } from '../src/rendering/three-mode/vfx-ltk/loader';
import { jayceCrystalBlastTick, jayceCrystalChainPlace, jayceCrystalLandTick } from '../src/simulation/cast-windup';
import { syntheticSystem } from './vfx-ltk-synthetic';

// Synthetic boards, units and systems (made-up places and ids), not any original data.
const BOARD = { columns: 7, rows: 8, hexRadius: 34, origin: { x: 50, y: 50 } };
const land = (k: number) => renderLandTick(k) * 0.05;
/** n made-up landing points on the board, one a crystal. */
const cells = (n: number): [number, number, number][] => Array.from({ length: n }, (_, k) => [100 + (k % 5) * 40, 0, 120 + Math.floor(k / 5) * 40]);

describe("Jayce's 3-star gate ring", () => {
  it("lands each crystal on the rules' own landing tick (render copy pinned to the rules)", () => {
    for (let i = 0; i < 30; i++) expect(renderLandTick(i)).toBe(jayceCrystalLandTick(i));
  });

  it('puts one gate a crystal around the board, outside every hex, facing its centre, the first nearest the caster', () => {
    const caster: [number, number, number] = [60, 0, 300];
    const gates = gateRing(BOARD, 20, caster);
    expect(gates).toHaveLength(20);
    const step = Math.sqrt(3) * BOARD.hexRadius, cx = BOARD.origin.x + step * (BOARD.columns - 0.5) / 2, cz = BOARD.origin.y + 1.5 * BOARD.hexRadius * (BOARD.rows - 1) / 2;
    for (const { point, facing } of gates) {
      expect(point[0] < BOARD.origin.x || point[0] > BOARD.origin.x + step * (BOARD.columns - 0.5) || point[2] < BOARD.origin.y || point[2] > BOARD.origin.y + 1.5 * BOARD.hexRadius * (BOARD.rows - 1)).toBe(true);
      expect(facing[0]).toBeCloseTo(cx, 6); expect(facing[2]).toBeCloseTo(cz, 6);
    }
    const distance = (p: readonly number[]) => Math.hypot(p[0]! - caster[0], p[2]! - caster[2]);
    expect(Math.min(...gates.map(g => distance(g.point)))).toBeCloseTo(distance(gates[0]!.point), 6);
  });

  it("times each gate and crystal to that crystal's landing (open, fly, land on the tick), and the whole ring closes together after the last", () => {
    expect(JAYCE_RING_TIMING.openBefore).toBe(0.4);
    const plan = jayceRingPlan(BOARD, cells(20), land);
    plan.forEach((entry, k) => {
      expect(entry.launch + entry.flight).toBeCloseTo(land(k), 9);
      expect(entry.flight).toBeCloseTo(JAYCE_RING_TIMING.flight, 9);
      expect(entry.open).toBeLessThanOrEqual(entry.launch);
      // Each gate opens its measured lead before its crystal leaves (never before the cast).
      expect(entry.open).toBeCloseTo(Math.max(0, entry.launch - JAYCE_RING_TIMING.openBefore), 9);
      // Every gate stands until the volley is over: all close at once, past the last landing.
      expect(entry.open + entry.gate).toBeCloseTo(Math.max(...plan.map((_, i) => land(i))) + JAYCE_RING_TIMING.closeAfterLast, 9);
    });
  });

  it("mirrors the rules' explosions: the round goes off together when the rules' last listed explosion does", () => {
    for (const count of [1, 2, 3, 5, 20, 40]) {
      expect(jayceTogetherBlastTick(count), String(count)).toBe(Math.max(...Array.from({ length: count }, (_, i) => jayceCrystalBlastTick(jayceCrystalChainPlace(i, count)))));
    }
  });
  it('given when the round goes off together, the gates are let go from the near side\'s middle out along both sides, never before their crystal lands', () => {
    const blast = 2.0, { closeAfterBlast, closeSweep, letGo } = JAYCE_RING_TIMING;
    expect([closeAfterBlast, closeSweep]).toEqual([0.8, 1.2]);
    const from: [number, number, number] = [200, 0, 600];
    const plan = jayceRingPlan(BOARD, cells(20), land, from, blast), ring = gateRing(BOARD, 20, from);
    plan.forEach((entry, k) => {
      expect(entry.open + entry.release!).toBeCloseTo(Math.max(blast + closeAfterBlast + ring[k]!.share * closeSweep, land(k)), 9);
      expect(entry.gate).toBeCloseTo(entry.release! + letGo, 9);
    });
    // The near side's middle first (largest z: the camera's side), the far side's middle last, both sides together.
    const at = (entry: StrikePlan) => entry.open + entry.release!;
    const sorted = [...plan].sort((a, b) => at(a) - at(b)), cx = (sorted[0]!.point[0] + sorted[sorted.length - 1]!.point[0]) / 2;
    expect(sorted[0]!.point[2]).toBe(Math.max(...plan.map(e => e.point[2])));
    expect(sorted[sorted.length - 1]!.point[2]).toBe(Math.min(...plan.map(e => e.point[2])));
    expect(at(sorted[0]!)).toBeCloseTo(blast + closeAfterBlast, 1);
    expect(at(sorted[sorted.length - 1]!)).toBeCloseTo(blast + closeAfterBlast + closeSweep, 1);
    // Mirror gates across the middle line go at the same moment, whatever gate the ring started from.
    for (const entry of plan) {
      const twin = plan.find(other => Math.abs(other.point[0] - (2 * cx - entry.point[0])) < 1 && Math.abs(other.point[2] - entry.point[2]) < 1);
      if (twin) expect(at(twin)).toBeCloseTo(at(entry), 1);
    }
    // A crystal landing late keeps its gate up until it lands.
    const late = jayceRingPlan(BOARD, cells(3), () => 5, from, blast);
    for (const entry of late) expect(entry.open + entry.release!).toBeGreaterThanOrEqual(5 - 1e-9);
  });
  it('maps a let-go time onto the gate row, with no stop, the row running on as a stop leaves it', () => {
    const plan = jayceRingPlan(BOARD, cells(3), land, undefined, 2.0);
    const gates = mapSkillTimeline(jayceSkills[JAYCE_RING_SKILL]!, 'jayce', ['a'], [0, 0, 0], plan).spawns.filter(s => s.system === JAYCE_RING_GATE);
    expect(gates.map(g => [g.letGo, g.duration])).toEqual(plan.map(p => [p.release, p.gate]));
    expect(gates.every(g => g.stopAfter === undefined)).toBe(true);
    expect(gates.every(g => !g.fadeOut)).toBe(true);
    // Without the round's moment nothing is let go early: the rows run their whole length.
    const plain = mapSkillTimeline(jayceSkills[JAYCE_RING_SKILL]!, 'jayce', ['a'], [0, 0, 0], jayceRingPlan(BOARD, cells(3), land)).spawns.filter(s => s.system === JAYCE_RING_GATE);
    expect(plain.every(g => g.letGo === undefined)).toBe(true);
  });

  it('maps a plan cue to one gate row and one crystal row a plan entry, the crystal flying from its gate onto its cell', () => {
    const plan: StrikePlan[] = jayceRingPlan(BOARD, cells(3), land);
    const mapped = mapSkillTimeline(jayceSkills[JAYCE_RING_SKILL]!, 'jayce', ['a', 'b', 'a'], [0, 0, 0], plan);
    const gates = mapped.spawns.filter(s => s.system === 'f7fa1af5'), crystals = mapped.spawns.filter(s => s.system === 'ee2e840c');
    expect(gates.map(g => g.point)).toEqual(plan.map(p => p.point));
    expect(gates.map(g => g.delay)).toEqual(plan.map(p => p.open));
    // A crystal lands on its cell, not on a unit: the receipt's targets play no part.
    expect(crystals.map(c => c.point)).toEqual(cells(3));
    expect(crystals.every(c => c.targetId === undefined)).toBe(true);
    expect(crystals.map(c => c.fromPoint)).toEqual(plan.map(p => p.point));
    expect(crystals.map(c => c.delay + c.travelSeconds!)).toEqual(plan.map((_, k) => expect.closeTo(land(k), 9)));
    // Without a plan nothing of the ring plays; the rest of the cast still maps.
    const bare = mapSkillTimeline(jayceSkills[JAYCE_RING_SKILL]!, 'jayce', ['a'], [0, 0, 0]);
    expect(bare.spawns.some(s => s.system === 'f7fa1af5' || s.system === 'ee2e840c')).toBe(false);
  });

  it("joins the asset index's Jayce lists as a repository branch, so the page has it (the index has no such list)", () => {
    expect(CUE_EXTRA_SKILLS[JAYCE_RING_SKILL]).toBe(jayceSkills[JAYCE_RING_SKILL]);
    const systems = Object.fromEntries([...new Set(Object.values(jayceSkills).flat().map(cue => cue.system))].map(id => [id, `systems/${id}.json`]));
    const index = withCueOverrides({ version: 1, systems, assets: {}, skills: { 'jayce-front': jayceSkills['jayce-front']!, 'jayce-back': jayceSkills['jayce-back']! } } as never);
    expect(index.skills[JAYCE_RING_SKILL]).toEqual(jayceSkills[JAYCE_RING_SKILL]);
  });

  it("the bridge builds the ring from the crystals the rules threw on his 3-star back-row cast, one gate a crystal", () => {
    const plays: { skill: string; plan?: readonly StrikePlan[] }[] = [], log: string[] = [];
    let star = 3, form: 'front' | 'back' = 'back';
    const bridge = createBatch2VfxBridge({
      unit: id => id === 'jy' ? { definitionId: 'jayce', form, starLevel: star, alive: true, root: { position: { x: 60, y: 0, z: 300 } } } : { definitionId: 'amumu', form: 'front', starLevel: 2, alive: true },
      board: () => BOARD as never, play: (_c, _s, _targets, _a, context) => { plays.push({ skill: context.skill!, plan: context.strikePlan }); log.push(`play ${context.skill}`); return true; },
      letGoSystems: (source, systems) => log.push(`let go ${source} ${systems.join(',')}`) });
    // The receipt names only the nearest enemy, as the rules' does; the crystals come as their own events on the cast's tick.
    const cast = { type: 'cast', sourceId: 'jy', tick: 1, eventSeq: 1, actionSeq: 7, completed: true, actualManaSpent: 60, refundedMana: 0, targetIds: ['e0'], completionCell: { col: 3, row: 6 } } as never;
    const thrown = (n: number, total = n) => Array.from({ length: n }, (_, k) => ({ type: 'jayceCrystal', tick: 1, unitId: 'jy', phase: 'thrown', crystal: k, count: total, cell: { col: k % 7, row: 4 + (k % 4) } })) as never[];
    const run = (events: never[]) => { plays.length = 0; log.length = 0; bridge.begin([cast, ...events]); bridge.action('cast', 'jy', ['e0'], cast); };
    run(thrown(20));
    expect(plays[0]).toMatchObject({ skill: JAYCE_RING_SKILL });
    expect(plays[0]!.plan).toHaveLength(20);
    // Crystal k lands on its own cell's centre.
    plays[0]!.plan!.forEach((entry, k) => expect(entry.to).toEqual([BOARD.origin.x + Math.sqrt(3) * BOARD.hexRadius * (k % 7 + ((4 + k % 4) % 2) / 2), 0, BOARD.origin.y + 1.5 * BOARD.hexRadius * (4 + k % 4)]));
    // The gates are let go from when the round goes off together (the rules', mirrored), and the last ring's standing
    // gates are let go first, as this ring's first gate opens at once.
    expect(plays[0]!.plan).toEqual(jayceRingPlan(BOARD, plays[0]!.plan!.map(e => e.to), land, [60, 0, 300], jayceTogetherBlastTick(20) * 0.05));
    expect(plays[0]!.plan!.every(e => e.release !== undefined)).toBe(true);
    expect(Math.min(...plays[0]!.plan!.map(e => e.open))).toBe(0);
    expect(log).toEqual([`let go jy ${JAYCE_RING_GATE}`, `play ${JAYCE_RING_SKILL}`]);
    // A part of the throw (or none) is no ring: his cast plays as at other stars.
    run(thrown(19, 20)); expect(plays[0]).toMatchObject({ skill: 'jayce-back' }); expect(plays[0]!.plan).toBeUndefined();
    expect(log.some(line => line.startsWith('let go'))).toBe(false);
    run([]); expect(plays[0]).toMatchObject({ skill: 'jayce-back' });
    star = 2; run(thrown(3)); expect(plays[0]).toMatchObject({ skill: 'jayce-back' }); expect(plays[0]!.plan).toBeUndefined();
    star = 3; form = 'front'; run(thrown(3)); expect(plays[0]).toMatchObject({ skill: 'jayce-front' });
  });
});

// The runtime: a plan's rows take no system slot past each cue's first, and still need particle room.
const ringSkills: Record<string, TimelineCue[]> = {
  ring: [
    { system: 'gate', action: 'cast', event: 'hit', location: 'board', delay: 0, duration: 1, cameraPitch: true, perStrike: { staggerTicks: 0, spreadTicks: 0, plan: true } },
    { system: 'crystal', action: 'cast', event: 'projectile', delay: 0, duration: 0.3, travelSeconds: 0.3, perStrike: { staggerTicks: 0, spreadTicks: 0, plan: true } },
  ],
  other: [{ system: 'spark', action: 'cast', event: 'hit', delay: 0, duration: 2 }],
};
async function setup() {
  built.length = 0;
  const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json')
    ? { version: 1, systems: { gate: 'systems/gate.json', crystal: 'systems/crystal.json', spark: 'systems/spark.json' }, assets: { 'synthetic.tex': 'texture.png' }, skills: ringSkills }
    : syntheticSystem(), readTexture: async () => new Texture() });
  const scene = new Scene(), units = new Map<string, { root: Group; body: null; alive: boolean }>();
  ['jy', 'c2', ...Array.from({ length: 80 }, (_, i) => `t${i}`)].forEach((id, i) => { const root = new Group(); root.position.set(10 + i * 30, 0, 20); scene.add(root); root.updateMatrixWorld(); units.set(id, { root, body: null, alive: true }); });
  const runtime = createLtkRuntime(library, scene, id => units.get(id), {});
  for (const skill of Object.keys(ringSkills)) await runtime.warm(skill);
  const camera = new Camera(), step = (seconds: number) => { for (let t = 0; t < seconds - 1e-9; t += 1 / 60) runtime.update(1 / 60, camera); };
  return { runtime, step, units };
}

describe("the ring's plan rows in the runtime", () => {
  it('twenty gates and twenty crystals run on two system slots, leaving the rest to everyone else, and none is dropped', async () => {
    const { runtime, step } = await setup();
    const dropped = () => Object.values(LTK_RUN_STATS.dropped).reduce((a, b) => a + b, 0), before = dropped();
    const targets = Array.from({ length: 20 }, (_, i) => `t${i % 6}`);
    const plan = jayceRingPlan(BOARD, cells(20), k => 0.2 + k * 0.01);
    expect(runtime.play('ring', 'jy', targets, 'cast', { strikePlan: plan })).toBe(true);
    step(0.25);
    // Every gate and crystal is out by now, on one slot each cue.
    expect(built.filter(b => b.options.projectileSeconds !== undefined)).toHaveLength(20);
    expect(runtime.slots).toBe(2);
    for (let i = 0; i < MAX_LTK_SYSTEMS - 2; i++) expect(runtime.play('other', 'c2', [`t${20 + i}`])).toBe(true);
    step(0.15); // a few starts a frame
    // Every other cast started beside the ring, none waiting or dropped.
    expect(built.filter(b => b.options.projectileSeconds === undefined)).toHaveLength(20 + MAX_LTK_SYSTEMS - 2);
    step(0.3);
    expect(dropped() - before).toBe(0);
  });

  it('the gates open and the crystals fly though Jayce dies before they leave (the rules threw them on his cast)', async () => {
    const { runtime, step, units } = await setup();
    const plan = jayceRingPlan(BOARD, cells(2), k => 0.6 + k * 0.05);
    expect(runtime.play('ring', 'jy', ['t0', 't1'], 'cast', { strikePlan: plan })).toBe(true);
    units.get('jy')!.alive = false;
    step(0.8);
    expect(built.filter(b => b.options.projectileSeconds !== undefined)).toHaveLength(2);
    expect(built.filter(b => b.options.projectileSeconds === undefined)).toHaveLength(2);
  });

  it('each crystal flies from its own gate, not from Jayce, onto its own cell', async () => {
    const { runtime, step } = await setup();
    const plan = jayceRingPlan(BOARD, cells(2), k => 0.4 + k * 0.05);
    expect(runtime.play('ring', 'jy', ['t0', 't1'], 'cast', { strikePlan: plan })).toBe(true);
    step(0.5);
    const flights = built.filter(b => b.options.projectileSeconds !== undefined);
    expect(flights).toHaveLength(2);
    // Each crystal leaves from its own gate, not from Jayce.
    const { FX_SCALE } = await import('../src/rendering/three-mode/vfx-ltk/particles'), { AXIS_SIGN } = await import('../src/rendering/three-mode/vfx-ltk/space');
    flights.forEach((b, k) => {
      const at = b.options.anchor.originAt(0), gate = plan[k]!.point;
      expect([at[0] * FX_SCALE * AXIS_SIGN[0], at[1] * FX_SCALE, at[2] * FX_SCALE].map(n => Math.round(n))).toEqual(gate.map(n => Math.round(n)));
      const end = b.options.target.originAt(0);
      expect([end[0] * FX_SCALE * AXIS_SIGN[0], end[1] * FX_SCALE, end[2] * FX_SCALE].map(n => Math.round(n))).toEqual(plan[k]!.to.map(n => Math.round(n)));
    });
  });
});

// The gates' camera pitch (TimelineCue.cameraPitch): each gate is seen at the angle the camera's forward sees, wherever it
// stands, following the camera. Made-up cameras and places.
describe('the ring under a crowded board', () => {
  it('its gates are not ranked decorative: a decorative gate gave way to a crowd, the earliest opened first (Fable 12-01)', () => {
    // Under a full particle budget, newcomers end running decorative runs from the earliest: the first gates (the near
    // edge) went at about 1.15 s while the rest stood. A gate of the default rank stands until the ring closes.
    const ring = jayceSkills[JAYCE_RING_SKILL]!;
    expect(ring.find(cue => cue.system === 'f7fa1af5')!.rank).toBeUndefined();
    // The crystals' hidden layers are off, so they hold no particle room either (TimelineCue.hideSilent).
    expect(ring.find(cue => cue.system === 'ee2e840c')).toMatchObject({ hide: ['Add_Motes', 'Trail_Alpha'], hideSilent: true });
    // One layer of each gate thins to three quarters, so twenty gates reserve less of the shared budget (TimelineCue.thin).
    expect(ring.find(cue => cue.system === 'f7fa1af5')!.thin).toEqual({ Embers: 0.75 });
    // The crystal's flight trail thins to three quarters too.
    expect(ring.find(cue => cue.system === 'ee2e840c')!.thin).toEqual({ Trail_Add: 0.75 });
  });
});

describe("the gates' camera pitch", () => {
  const camera = (at: [number, number, number], look: [number, number, number]) => {
    const c = new PerspectiveCamera(36, 1, 1, 5000); c.position.set(...at); c.lookAt(...look); c.updateMatrixWorld(); return c;
  };
  const viewOf = (c: PerspectiveCamera): CameraView => {
    const p = c.getWorldPosition(new Vector3()), f = c.getWorldDirection(new Vector3());
    return { position: [p.x, p.y, p.z], forward: [f.x, f.y, f.z] };
  };
  /** The world facing (local +Z) of an anchor's basis (engine space, AXIS_SIGN mirrored back). */
  const facingOf = (basis: Float32Array, sign: readonly number[]) => new Vector3(basis[2]! * sign[0]! * sign[2]!, basis[5]! * sign[1]! * sign[2]!, basis[8]! * sign[2]! * sign[2]!).normalize();
  it('tips the sight line as steep as the camera forward onto the one at the place; none on the forward line itself', () => {
    const c = camera([0, 500, 400], [0, 0, 0]), view = viewOf(c);
    expect(cameraPitchAt([0, 0, 0], view)).toBeNull();
    const near: [number, number, number] = [60, 0, 250], sight = new Vector3(...near).sub(c.position).normalize();
    const forward = new Vector3(...view.forward), middle = Math.asin(-forward.y);
    const across = Math.hypot(sight.x, sight.z), level = new Vector3(sight.x / across, 0, sight.z / across);
    const asSteep = level.clone().multiplyScalar(Math.cos(middle)).add(new Vector3(0, -Math.sin(middle), 0));
    const turned = asSteep.applyMatrix4(cameraPitchAt(near, view)!);
    expect(turned.distanceTo(sight)).toBeLessThan(1e-9);
  });
  it('a gate is met by its sight line as a gate on the forward line is met by the forward, and follows the camera', async () => {
    const { AXIS_SIGN } = await import('../src/rendering/three-mode/vfx-ltk/space');
    let c = camera([0, 500, 400], [0, 0, 0]);
    const facing: [number, number, number] = [0, 0, -1000];
    const angleAt = (point: [number, number, number]) => {
      const basis = pointAnchor(point, [point[0] + facing[0], point[1], point[2] + facing[2]], () => viewOf(c)).basisInto(0, new Float32Array(9));
      return facingOf(basis, AXIS_SIGN).angleTo(new Vector3(...point).sub(c.position).normalize());
    };
    const middle = angleAt([0, 0, 0]);
    for (const near of [[0, 0, 300], [0, 0, -300], [0, 30, 380]] as [number, number, number][]) expect(angleAt(near)).toBeCloseTo(middle, 6);
    // The camera moves: the same gate takes the new camera's angle.
    c = camera([0, 300, 700], [0, 0, 0]);
    expect(angleAt([0, 0, 300])).toBeCloseTo(angleAt([0, 0, 0]), 6);
    // Without the switch nothing tilts.
    const plain = Array.from(pointAnchor([0, 0, 300], [0, 0, -700]).basisInto(0, new Float32Array(9)));
    expect(Array.from(pointAnchor([0, 0, 300], [0, 0, -700], () => null).basisInto(0, new Float32Array(9)))).toEqual(plain);
    expect(Array.from(pointAnchor([0, 0, 300], [0, 0, -700], () => viewOf(c)).basisInto(0, new Float32Array(9)))).not.toEqual(plain);
  });
  it('in the runtime the ring gates follow the camera they are drawn with', async () => {
    const { runtime, step } = await setup();
    const plan = jayceRingPlan(BOARD, cells(2), k => 0.4 + k * 0.05);
    expect(runtime.play('ring', 'jy', ['t0'], 'cast', { strikePlan: plan })).toBe(true);
    const near = camera([200, 400, 600], [200, 0, 200]);
    for (let t = 0; t < 0.3; t += 1 / 60) runtime.update(1 / 60, near);
    const gates = built.filter(b => b.options.projectileSeconds === undefined);
    expect(gates.length).toBeGreaterThan(0);
    const first = Array.from(gates[0]!.options.anchor.basisInto(0, new Float32Array(9)) as Float32Array);
    runtime.update(1 / 60, camera([200, 900, 300], [200, 0, 200]));
    const moved = Array.from(gates[0]!.options.anchor.basisInto(0, new Float32Array(9)) as Float32Array);
    expect(moved).not.toEqual(first);
    void step;
  });
  it('only Jayce\'s gate ring sets it (any other cue needs Fable\'s agreement first)', () => {
    const files: string[] = [];
    const walk = (dir: string) => { for (const name of readdirSync(dir)) { const path = join(dir, name); if (statSync(path).isDirectory()) walk(path); else if (path.endsWith('.ts')) files.push(path); } };
    walk('src');
    const users = files.flatMap(path => (readFileSync(path, 'utf8').match(/cameraPitch:\s*true/g) ?? []).map(() => path));
    expect(users).toEqual([join('src', 'rendering', 'three-mode', 'vfx-ltk', 'champions', 'jayce.ts')]);
    expect(jayceSkills[JAYCE_RING_SKILL]!.filter(cue => cue.cameraPitch).map(cue => cue.system)).toEqual(['f7fa1af5']);
  });
});
