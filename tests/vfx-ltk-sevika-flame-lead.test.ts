import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readVfxSystem } from '../src/rendering/three-mode/vfx-ltk/engine/parsing/readVfxSystem';
import { createDriver } from '../src/rendering/three-mode/vfx-ltk/engine/simulation/driver';
import { pointAnchor, ROOT_PARTICLES } from '../src/rendering/three-mode/vfx-ltk/particles';
import { landsOnPull, layerWait, ownSeconds } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { withCueOverrides } from '../src/rendering/three-mode/vfx-ltk/loader';
import type { TimelineCue } from '../src/rendering/three-mode/vfx-ltk/timeline';
import { SEVIKA_FLAME_FIRST_TICKS, SEVIKA_SLOT_SECONDS, sevikaSkills } from '../src/rendering/three-mode/vfx-ltk/champions/sevika';
import type { SystemModel } from '../src/rendering/three-mode/vfx-ltk/engine/model/model';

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

// With the assets (VFX_LTK_ROOT = an asset root's vfx-ltk folder).
const root = process.env.VFX_LTK_ROOT;
describe.skipIf(!root)("Sevika's flamethrower against its assets (VFX_LTK_ROOT)", () => {
  // The list as the game plays it: the shipped index with the repository's fixes (withCueOverrides), not the code list.
  const dir = join(root!, 'batch2/tft13_lieutenant'), index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
  const shipped = index.skills['sevika-flamethrower'] as TimelineCue[];
  const played = withCueOverrides(index).skills['sevika-flamethrower']!;
  const burst = played.find(cue => cue.landsOn !== undefined)!;
  const load = (): SystemModel => readVfxSystem(JSON.parse(readFileSync(join(dir, index.systems[burst.system]), 'utf8')));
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
