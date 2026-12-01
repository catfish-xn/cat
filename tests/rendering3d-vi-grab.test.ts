import { describe, expect, it } from 'vitest';
import { CONTROL_3D, ControlMotion, GRAB_3D, VIKTOR_STORM_HOLD } from '../src/rendering/three-mode/unit-control';
import { VI_SLAM_TICKS } from '../src/simulation/combat-g2-2';

// Vi holds her target up until her slam and slams it down to land on the slam tick (rules: VI_SLAM_TICKS).
const SLAM = GRAB_3D.viSlamTicks / 20;
const frames = (m: ControlMotion, seconds: number, dt = 1 / 60) => { const out: number[] = []; for (let t = 0; t < seconds - 1e-9; t += dt) out.push(m.update(dt)); return out; };

describe('3D: Vi grab (held up, slammed down on the slam tick)', () => {
  it('the renderer and the rules time the slam on one constant', () => {
    expect(GRAB_3D.viSlamTicks).toBe(VI_SLAM_TICKS);
  });
  it('rises, holds at the peak and lands exactly as the slam tick comes', () => {
    const m = new ControlMotion(CONTROL_3D);
    m.set('airborne'); m.grab(SLAM);
    const lift = frames(m, SLAM);
    expect(Math.max(...lift)).toBeCloseTo(GRAB_3D.peakShare, 5);
    expect(lift[Math.round((GRAB_3D.riseSeconds + 0.05) * 60)]).toBeCloseTo(GRAB_3D.peakShare, 5);
    expect(lift.at(-2)!).toBeGreaterThan(0);
    expect(m.update(1 / 60)).toBe(0); // landed on the slam tick, and stays down
    expect(m.update(0.2)).toBe(0);
  });
  it('a knock-up shown with the grab starts no arc of its own, in either order', () => {
    const first = new ControlMotion(CONTROL_3D);
    first.set('airborne'); first.update(0.1); first.grab(SLAM);
    const after = frames(first, SLAM + 0.3);
    expect(after.findIndex(x => x === 0)).toBeGreaterThan(Math.round((SLAM - 0.1) * 60) - 2);
    const second = new ControlMotion(CONTROL_3D);
    second.grab(SLAM); second.set('airborne');
    frames(second, SLAM); expect(second.update(0.05)).toBe(0);
  });
  it('the lean never passes the knock-up lean while held higher', () => {
    const m = new ControlMotion(CONTROL_3D);
    m.grab(SLAM); frames(m, 0.3);
    expect(m.lift).toBeCloseTo(GRAB_3D.peakShare, 5);
    expect(m.lean).toBeCloseTo(CONTROL_3D.leanRadians, 5);
  });
  it.each([2, 3, 30])('Viktor\'s storm (%i s): rises, stays low, and lands exactly at its end; an arc shown with it starts none', seconds => {
    const m = new ControlMotion(CONTROL_3D);
    m.grab(seconds, VIKTOR_STORM_HOLD); m.set('airborne');
    const lift = frames(m, seconds);
    expect(Math.max(...lift)).toBeCloseTo(VIKTOR_STORM_HOLD.peakShare, 5);
    expect(VIKTOR_STORM_HOLD.peakShare).toBeLessThan(1); // lower than a plain knock-up's top
    expect(lift[Math.round(seconds / 2 * 60)]).toBeCloseTo(VIKTOR_STORM_HOLD.peakShare, 5); // still up mid-storm
    expect(lift.at(-2)!).toBeGreaterThan(0);
    expect(m.update(1 / 60)).toBe(0); expect(m.update(0.2)).toBe(0);
  });
  it('a unit that dies held up by Viktor\'s storm comes down in the slam time, not at the storm\'s end; a Vi grab is not touched', () => {
    const m = new ControlMotion(CONTROL_3D);
    m.grab(30, VIKTOR_STORM_HOLD); frames(m, 1);
    expect(m.lift).toBeGreaterThan(0);
    m.dropHold(VIKTOR_STORM_HOLD);
    frames(m, VIKTOR_STORM_HOLD.slamSeconds + 0.02);
    expect(m.lift).toBe(0);
    const vi = new ControlMotion(CONTROL_3D);
    vi.grab(SLAM); frames(vi, 0.4); vi.dropHold(VIKTOR_STORM_HOLD); frames(vi, 0.2);
    expect(vi.lift).toBeGreaterThan(0);
  });
});
