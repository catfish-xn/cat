import { Camera, Group, Scene, Texture } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { TimelineCue } from '../src/rendering/three-mode/vfx-ltk/timeline';
import { createVfxLibrary } from '../src/rendering/three-mode/vfx-ltk/loader';
import { cueAdditions, TF_BLUE_LEAD_SECONDS, TF_CARD_LANES } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { movementOf } from '../src/rendering/three-mode/vfx-ltk/engine/model/missileSteps';
import { projectileFlight } from '../src/rendering/three-mode/vfx-ltk/particles';
import { BOARD_CELL } from '../src/rendering/three-mode/vfx-ltk/fx-size';
import { FX_SCALE } from '../src/rendering/three-mode/vfx-ltk/particles';
import { createLtkRuntime, LTK_RUN_STATS } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { syntheticSystem } from './vfx-ltk-synthetic';

const made: { fx: any; options: { lane?: unknown; projectileSeconds?: number } }[] = [];
vi.mock('../src/rendering/three-mode/vfx-ltk/particles', async importOriginal => {
  const real: any = await importOriginal();
  return { ...real, createLtkParticles: (prepared: unknown, options: any) => { const fx = real.createLtkParticles(prepared, options); made.push({ fx, options }); return fx; } };
});

// Twisted Fate's cast throws three cards: the exported red card's flight, and the yellow and blue ones added beside it
// (cue-overrides.ts CUE_ADDITIONS), leaving and landing with it. Synthetic systems; the cue list is the export's.
const RED = '5c6b6f6a', YELLOW = 'c1ee471b', BLUE = 'e49f834b';
const exported: TimelineCue[] = [
  { system: '8740c168', action: 'cast', event: 'cast-start', delay: 0, duration: 0.3, bone: 'R_Hand' },
  { system: RED, action: 'cast', event: 'projectile', delay: 0.2, duration: 0.4, bone: 'R_Hand', travelSeconds: 0.4 },
  { system: 'e6795c96', action: 'cast', event: 'hit', delay: 0.6, duration: 1 },
];
const ids = ['8740c168', RED, YELLOW, BLUE, 'e6795c96'];

describe("Twisted Fate's three cards", () => {
  it('a cast flies the red, yellow and blue cards together', async () => {
    const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json')
      ? { version: 1, systems: Object.fromEntries(ids.map(id => [id, `systems/${id}.json`])), assets: { 'synthetic.tex': 'texture.png' }, skills: { twistedfate: exported } }
      : syntheticSystem(), readTexture: async () => new Texture() });
    const units = new Map<string, { root: Group; body: null; alive: boolean }>();
    const find = (id: string) => { let unit = units.get(id); if (!unit) { unit = { root: new Group(), body: null, alive: true }; unit.root.position.set(0, 0, id === 't' ? 177 : 0); units.set(id, unit); } return unit; };
    const runtime = createLtkRuntime(library, new Scene(), find, { budget: { live: 0, max: 100000 } });
    await runtime.warm('twistedfate');
    for (const id of Object.keys(LTK_RUN_STATS.started)) delete LTK_RUN_STATS.started[id];
    made.length = 0;
    expect(runtime.play('twistedfate', 'tf', ['t'], 'cast')).toBe(true);
    const camera = new Camera();
    for (let t = 0; t < 0.3; t += 1 / 60) runtime.update(1 / 60, camera);
    // Mid-flight the side cards fly off the red card's line (the line runs along z here), on either side of it.
    for (let t = 0; t < 0.12; t += 1 / 60) runtime.update(1 / 60, camera);
    const sideOf = (lane: unknown) => made.find(m => m.options.lane === lane)!.fx.driver.origin[0] as number;
    const straight = made.find(m => m.options.projectileSeconds && !m.options.lane)!.fx.driver.origin[0] as number;
    expect(Math.abs(sideOf(TF_CARD_LANES[0]) - straight)).toBeGreaterThan(20);
    expect(Math.sign(sideOf(TF_CARD_LANES[0]) - straight)).toBe(-Math.sign(sideOf(TF_CARD_LANES[1]) - straight));
    expect([RED, YELLOW, BLUE].map(id => LTK_RUN_STATS.started[id] ?? 0)).toEqual([1, 1, 1]);
    // Each side card's run is made with its lane; the red card flies its straight line.
    const lanes = made.map(m => m.options.lane).filter(Boolean);
    expect(lanes).toEqual(expect.arrayContaining([TF_CARD_LANES[0], TF_CARD_LANES[1]]));
    expect(lanes).toHaveLength(2);
  });
  it('the added cards land with the red one, each in a lane half a cell to one side; the blue one leaves sooner', () => {
    const systems = Object.fromEntries(ids.map(id => [id, id]));
    const added = cueAdditions('twistedfate', systems).filter(cue => cue.action === 'cast');
    expect(added.map(cue => cue.system)).toEqual([YELLOW, BLUE]);
    for (const cue of added) {
      expect(cue).toMatchObject({ event: 'projectile', bone: 'R_Hand' });
      expect(cue.delay + cue.travelSeconds!).toBeCloseTo(0.6, 9); // lands with the red card (0.2 + 0.4)
    }
    expect(added[1]!.delay).toBeCloseTo(0.2 - TF_BLUE_LEAD_SECONDS, 9);
    expect(TF_BLUE_LEAD_SECONDS).toBeGreaterThan(0);
    expect(added.map(cue => cue.lane)).toEqual([TF_CARD_LANES[0], TF_CARD_LANES[1]]);
    expect(TF_CARD_LANES.map(lane => lane.cells)).toEqual([-0.5, 0.5]);
    // A loaded index without them adds nothing (as for every addition).
    expect(cueAdditions('twistedfate', { [RED]: RED })).toEqual([]);
  });
  it('a lane flight spreads out, flies level half a cell beside the line, closes back and lands on its target in time', () => {
    const flight = projectileFlight(0.4, undefined, undefined, undefined, TF_CARD_LANES[1]);
    expect(flight.movement.kind).toBe('fixedTimeLane');
    const start: [number, number, number] = [0, 50, 0], target: [number, number, number] = [0, 50, 600];
    const movement = movementOf(flight.movement, start, target);
    const position: [number, number, number] = [...start];
    const side: number[] = [];
    let landed = false;
    for (let frame = 1; frame <= 24; frame++) { const now = frame / 60;
      const tick = movement.step(position, now, 1 / 60);
      for (let axis = 0; axis < 3; axis++) position[axis] += tick.displacement[axis]!;
      side.push(Math.abs(position[0]));
      landed = tick.arrived;
    }
    const lane = (0.5 * BOARD_CELL) / FX_SCALE;
    // Level with the line through the middle of the flight, half a cell aside.
    for (const share of [0.4, 0.5, 0.6]) expect(side[Math.round(share * 24) - 1]!).toBeCloseTo(lane, 3);
    // Off the lane near both ends, and on the target when the flight runs out.
    expect(side[0]!).toBeLessThan(lane / 2);
    expect(landed).toBe(true);
    expect(position.map(v => Math.round(v * 1000) / 1000)).toEqual(target);
  });
});
