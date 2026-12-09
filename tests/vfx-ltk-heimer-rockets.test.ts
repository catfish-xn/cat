import { describe, expect, it } from 'vitest';
import { CUE_OVERRIDES, HEIMER_ROCKET_FAN, HEIMER_ROCKETS, heimerRocketLandTick } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { mapSkillTimeline, strikeCurve, strikeOffsetTicks, STRIKE_TICK_SECONDS } from '../src/rendering/three-mode/vfx-ltk/timeline';

// Heimerdinger's cast: one rocket and one hit a rule strike (the cast's targets keep one entry a strike, repeats included),
// staggered and curving out before they turn in. Curve sizes are designed; launch, stagger and flight were fitted to one
// official-server sample on 12-01 (HEIMER_ROCKET_TIMING), not original data.
const cast = CUE_OVERRIDES.heimerdinger!.filter(cue => (cue.action ?? 'cast') === 'cast');
const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 9);

describe('Heimerdinger rockets (perStrike)', () => {
  // 12-01 re-pin (timing re-fit, launch 4->2, flight 10->17, stagger 1->2.5, spread 9->10): 5 rockets [14,15,16,17,18] ->
  // [19,22,24,27,29]; 10th of 10 23 -> 29; first of 12 and of 1 14 -> 19.
  it('lands the k-th of n rockets after launch and flight plus its rounded stagger, the volley squeezed into spreadTicks', () => {
    expect([0, 1, 2, 3, 4].map(k => heimerRocketLandTick(k, 5))).toEqual([19, 22, 24, 27, 29]);
    expect(heimerRocketLandTick(9, 10)).toBe(29);
    const twelve = Array.from({ length: 12 }, (_, k) => heimerRocketLandTick(k, 12));
    expect(twelve[0]).toBe(19); expect(twelve[11]).toBe(19 + HEIMER_ROCKETS.spreadTicks);
    for (let k = 1; k < 12; k++) expect(twelve[k]!).toBeGreaterThanOrEqual(twelve[k - 1]!);
    expect(heimerRocketLandTick(0, 1)).toBe(19);
  });

  it('plays one rocket a strike on its own target, and a hit when it lands, merged when the same target was hit just before', () => {
    // 12-01 scene change: the rockets now land 3, 2, 3, 2 ticks apart, so the merged pair moved from strikes 0-1 on 'a' (3
    // apart now, no longer under hitMergeTicks) to strikes 1-2 on 'b' (2 apart). Searched: every 5-target list over a, b, c
    // whose only repeat pair is consecutive; kept the old list's shape (one merged pair, 'a' first and last).
    const targets = ['a', 'b', 'b', 'c', 'a'];
    const { spawns, unsupported } = mapSkillTimeline(cast, 'heimer', targets);
    expect(unsupported).toEqual([]);
    const rockets = spawns.filter(s => s.system === 'c8d6ee2e'), hits = spawns.filter(s => s.system === '07c9833a');
    expect(rockets.map(s => s.targetId)).toEqual(targets);
    rockets.forEach((rocket, k) => {
      expect(rocket.strike).toBe(k);
      close(rocket.delay, (HEIMER_ROCKETS.launchTicks + strikeOffsetTicks(k, 5, 2.5, 10)) * STRIKE_TICK_SECONDS);
      close(rocket.delay + rocket.travelSeconds!, heimerRocketLandTick(k, 5) * STRIKE_TICK_SECONDS);
    });
    // Strike 2 lands on 'b' two ticks after strike 1 did (under hitMergeTicks): merged. Strike 4 lands on 'a' ten ticks after
    // strike 0: its own hit.
    expect(hits.map(s => [s.targetId, s.strike])).toEqual([['a', 0], ['b', 1], ['c', 3], ['a', 4]]);
    hits.forEach(hit => { close(hit.delay, heimerRocketLandTick(hit.strike!, 5) * STRIKE_TICK_SECONDS); expect(hit.curve).toBeUndefined(); expect(hit.rank).toBe('decorative'); expect(hit.giveWay).toBe(true); });
    expect(rockets.every(rocket => !rocket.giveWay)).toBe(true); // the rockets keep their rank: only the hits give way
    expect(rockets[0]!.rank).toBe('body');
    expect(spawns.filter(s => s.system === 'c44d51d0')).toHaveLength(1);
  });

  it('sends consecutive rockets out on opposite sides, each climbing, and brings them down onto the target', () => {
    const curves = [0, 1, 2, 3, 4].map(k => strikeCurve(k, 5, { side: 0.9, lift: 0.6 }));
    const sides = curves.map(c => c.control1[0]);
    expect(new Set(sides).size).toBe(5);
    for (let k = 1; k < 5; k++) expect(Math.sign(sides[k]!) * Math.sign(sides[k - 1]!)).toBeLessThanOrEqual(0);
    for (const c of curves) { expect(c.control1[1]).toBeGreaterThan(0); expect(c.control2[1]).toBeLessThan(0); expect(c.control2[2]).toBe(1); }
    expect(strikeCurve(0, 1, { side: 0.9, lift: 0.6 }).control1[0]).toBe(0);
  });

  it.each([7, 8, 12])('draws every rocket of a %i-rocket cast, each to its own target, and a hit for each', n => {
    const targets = Array.from({ length: n }, (_, k) => 'abcdefghijkl'[k]!);
    const { spawns } = mapSkillTimeline(cast, 'heimer', targets);
    const rockets = spawns.filter(s => s.system === 'c8d6ee2e'), hits = spawns.filter(s => s.system === '07c9833a');
    expect(rockets.map(s => s.strike)).toEqual(targets.map((_, k) => k));
    expect(rockets.map(s => s.targetId)).toEqual(targets);
    expect(hits.map(s => s.targetId)).toEqual(targets);
    hits.forEach(hit => close(hit.delay, heimerRocketLandTick(hit.strike!, n) * STRIKE_TICK_SECONDS));
    rockets.forEach(rocket => close(rocket.delay, (HEIMER_ROCKETS.launchTicks + strikeOffsetTicks(rocket.strike!, n, HEIMER_ROCKETS.staggerTicks, HEIMER_ROCKETS.spreadTicks)) * STRIKE_TICK_SECONDS));
    expect(rockets[0]!.perStrike?.tickCap).toBe(HEIMER_ROCKETS.tickCap); expect(hits[0]!.perStrike?.tickCap).toBe(HEIMER_ROCKETS.hitTickCap);
    expect(rockets[0]!.scale).toBe(HEIMER_ROCKETS.rocketScale); expect(rockets[0]!.brightness).toBe(HEIMER_ROCKETS.rocketBrightness);
    expect(hits[0]!.brightness).toBeUndefined();
  });

  it('fans a volley of eight out so each rocket keeps clear of the others on its way (self-chosen fan, 12-01)', () => {
    // Hermite flight in shares of the caster-target distance (engine fixedTimeSpline): start at 0, end at (0, 0, 1).
    const at = (k: number, n: number, t: number) => { const { control1: a, control2: b } = strikeCurve(k, n, HEIMER_ROCKET_FAN), t2 = t * t, t3 = t2 * t;
      const w = [t3 - 2 * t2 + t, 3 * t2 - 2 * t3, t3 - t2]; return [0, 1, 2].map(i => w[0]! * a[i]! + w[1]! * (i === 2 ? 1 : 0) + w[2]! * b[i]!); };
    const n = 8, wide = { side: 0, high: 0 };
    let closest = Infinity;
    for (const t of [0.2, 0.35, 0.5]) for (let i = 0; i < n; i++) {
      const p = at(i, n, t); wide.side = Math.max(wide.side, Math.abs(p[0]!)); wide.high = Math.max(wide.high, p[1]!);
      for (let j = i + 1; j < n; j++) { const q = at(j, n, t); closest = Math.min(closest, Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!, p[2]! - q[2]!)); }
    }
    // Before (side 0.9, lift 0.6) the eight flew within about an eighth of the distance of the line, 0.03 apart at closest.
    expect(wide.side).toBeGreaterThan(0.3); expect(wide.high).toBeGreaterThan(0.3); expect(closest).toBeGreaterThan(0.09);
    expect(at(0, n, 1).map(v => Math.round(v * 1e9) / 1e9)).toEqual([0, 0, 1]);
  });

  it('each rocket of a cast first heads back past him and swings well out to the side before it curves in (the fan, 12-01)', () => {
    const targets = 'abcdefgh'.split('');
    const rockets = mapSkillTimeline(cast, 'heimer', targets).spawns.filter(s => s.system === 'c8d6ee2e');
    // Hermite flight in shares of the caster-target distance (engine fixedTimeSpline), from the curve the cast's rockets carry.
    const at = (curve: { control1: readonly number[]; control2: readonly number[] }, t: number) => { const t2 = t * t, t3 = t2 * t;
      const w = [t3 - 2 * t2 + t, 3 * t2 - 2 * t3, t3 - t2]; return [0, 1, 2].map(i => w[0]! * curve.control1[i]! + w[1]! * (i === 2 ? 1 : 0) + w[2]! * curve.control2[i]!); };
    expect(rockets).toHaveLength(8);
    for (const rocket of rockets) {
      const curve = rocket.curve!;
      expect(curve).toBeDefined();
      expect(at(curve, 0.05)[2]).toBeLessThan(0); // first back, past him
      expect(at(curve, 1).map(v => Math.round(v * 1e9) / 1e9)).toEqual([0, 0, 1]); // and onto its target
    }
    // The outermost rockets swing out about a third of the distance to the side a third of the way in (the earlier, narrower
    // fan reached about an eighth).
    const side = Math.max(...rockets.map(r => Math.abs(at(r.curve!, 1 / 3)[0]!)));
    expect(side).toBeGreaterThan(0.3);
  });

  it('leaves out strike entries that name the caster and keeps other cues per distinct target', () => {
    const { spawns } = mapSkillTimeline(cast, 'heimer', ['heimer', 'a', 'a']);
    expect(spawns.filter(s => s.system === 'c8d6ee2e').map(s => s.targetId)).toEqual(['a', 'a']);
    const plain = mapSkillTimeline([{ system: 'x', action: 'cast', event: 'hit', delay: 0, duration: 1 }], 'heimer', ['a', 'a', 'b']);
    expect(plain.spawns.map(s => s.targetId)).toEqual(['a', 'b']);
  });
});
