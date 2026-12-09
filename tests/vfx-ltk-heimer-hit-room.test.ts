// Heimerdinger's real cast cues (CUE_OVERRIDES.heimerdinger: rockets, their hits) on synthetic systems, no assets: on a board
// whose slots are all taken, another unit's attack missile that comes while his rocket hits play ends those hits and
// plays; with his rockets still in the air and no hit playing, the probe says what the missile meets.
import { Camera, Group, Scene, Texture } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { TimelineCue } from '../src/rendering/three-mode/vfx-ltk/timeline';
const built: any[] = [];
vi.mock('../src/rendering/three-mode/vfx-ltk/particles', async importOriginal => {
  const real: any = await importOriginal();
  return { ...real, createLtkParticles: (p: unknown, o: unknown) => { const fx = real.createLtkParticles(p, o); built.push(fx); return fx; } };
});
import { createVfxLibrary } from '../src/rendering/three-mode/vfx-ltk/loader';
import { createLtkRuntime, LTK_RUN_STATS, LTK_WARMING, MAX_LTK_SYSTEMS } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { CUE_OVERRIDES, RESERVE_MARGIN } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { constant, num, struct, syntheticSystem, vec } from './vfx-ltk-synthetic';

/** The synthetic rocket's particles per unit of flight, and how far its target stands (several times the measured flight). */
const K = 0.2, FAR = 2400;

const ROCKET = 'c8d6ee2e', HIT = '07c9833a';
const heimerCast = CUE_OVERRIDES.heimerdinger!.filter(cue => (cue.action ?? 'cast') === 'cast' && cue.system !== 'c44d51d0');
const skills: Record<string, TimelineCue[]> = {
  heimer: heimerCast,
  // A long-held skill body elsewhere on the board (a critical rank: an attack never ends it).
  long: [{ system: 'filler', event: 'hit', delay: 0, duration: 8 }],
  // Another unit's plain attack: its missile.
  missile: [{ system: 'missile', event: 'projectile', delay: 0, duration: 0.6, action: 'attack', travelSeconds: 0.5 }],
};

async function setup() {
  built.length = 0;
  for (const key of ['started', 'dropped', 'gaveWay', 'yielded'] as const) for (const id of Object.keys(LTK_RUN_STATS[key])) delete (LTK_RUN_STATS[key] as Record<string, number>)[id];
  const systems = { [ROCKET]: 'systems/r.json', [HIT]: 'systems/h.json', filler: 'systems/f.json', missile: 'systems/m.json' };
  const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json')
    ? { version: 1, systems, assets: { 'synthetic.tex': 'a.png' }, skills } : syntheticSystem(), readTexture: async () => new Texture() });
  const scene = new Scene(), units = new Map<string, { root: Group; body: null; alive: boolean; disposed: boolean }>();
  const find = (id: string) => { let unit = units.get(id); if (!unit) { unit = { root: new Group(), body: null, alive: true, disposed: false }; units.set(id, unit); scene.add(unit.root); } return unit; };
  const runtime = createLtkRuntime(library, scene, find);
  for (const champion of Object.keys(skills)) await runtime.warm(champion);
  const camera = new Camera(), step = (seconds: number) => { for (let t = 0; t < seconds - 1e-9; t += 1 / 60) runtime.update(1 / 60, camera); };
  const live = (system: string) => built.filter(fx => fx.object.userData.ltkSystem === system && fx.object.parent === scene).length;
  return { runtime, step, live };
}

describe('Heimerdinger\'s rocket hits and another unit\'s attack missile on a full board', () => {
  it('with his hits playing and every slot taken, the missile ends his hits and plays', async () => {
    const { runtime, step, live } = await setup();
    // His 8-rocket cast first (rockets and hits hold one slot each while two or more of a kind play), then the board fills.
    runtime.play('heimer', 'heimer', ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
    step(1.2); // all rockets have landed; their hits play
    expect(live(HIT)).toBeGreaterThan(1);
    for (let i = 0; runtime.active < MAX_LTK_SYSTEMS + live(HIT) - 1 && i < 40; i++) runtime.play('long', `c${i}`, [`t${i}`]), step(1 / 60);
    const hitsBefore = live(HIT);
    expect(runtime.play('missile', 'jinx', ['victim'], 'attack')).toBe(true);
    step(1 / 60);
    expect(live('missile')).toBe(1); expect(LTK_RUN_STATS.dropped.missile).toBeUndefined();
    expect(live(HIT)).toBeLessThan(hitsBefore);
    runtime.dispose();
  });
  it('his rocket in flight reserves less particle room than the usual margin (bookkeeping only), the same system otherwise', async () => {
    expect(RESERVE_MARGIN[ROCKET]).toBeLessThan(1.25); expect(RESERVE_MARGIN[ROCKET]).toBeGreaterThanOrEqual(1);
    const reserve = async (system: string) => {
      const cue = { ...heimerCast.find(c => c.system === ROCKET)!, system, perStrike: undefined };
      const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json')
        ? { version: 1, systems: { [system]: 'systems/s.json' }, assets: { 'synthetic.tex': 'a.png' }, skills: { heimer: [cue] } }
        // Emits by the distance it flies, so a flight longer than the warm-up's measured one holds more at once than measured.
        : syntheticSystem({ rateByVelocityFunction: struct('ValueVector2', { constantValue: vec(K, 0), dynamics: { type: 'null' } }), lifetime: num(2), particleLifetime: constant(num(1)) }),
        readTexture: async () => new Texture() });
      const budget = { live: 0, max: 100000 }, scene = new Scene(), unit = () => ({ root: new Group(), body: null, alive: true, disposed: false });
      const units = new Map([['h', unit()], ['t', unit()]]); units.get('t')!.root.position.set(0, 0, FAR);
      const runtime = createLtkRuntime(library, scene, id => units.get(id) as never, { budget });
      await runtime.warm('heimer');
      for (let i = 0; i < 100 && LTK_WARMING.pending > 0; i++) await new Promise(r => setTimeout(r, 20));
      runtime.play('heimer', 'h', ['t']);
      for (let t = 0; t < 0.4; t += 1 / 60) runtime.update(1 / 60, new Camera());
      const first = budget.live;
      // Played to its end, the run's own peak updates the reserve: at the same margin.
      for (let t = 0; t < 3; t += 1 / 60) runtime.update(1 / 60, new Camera());
      runtime.play('heimer', 'h', ['t']);
      for (let t = 0; t < 0.4; t += 1 / 60) runtime.update(1 / 60, new Camera());
      const again = budget.live; runtime.dispose(); return { first, again };
    };
    const rocket = await reserve(ROCKET), plain = await reserve('other');
    expect(plain.first).toBeGreaterThan(0);
    // The flight played is longer than the measured one: what a finished run held raised the reserve (as in a real combat).
    expect(plain.again).toBeGreaterThan(plain.first * 1.5);
    for (const when of ['first', 'again'] as const) {
      expect(rocket[when], when).toBeLessThan(plain[when]);
      expect(rocket[when] / plain[when], when).toBeCloseTo(RESERVE_MARGIN[ROCKET]! / 1.25, 1);
    }
  });
});
