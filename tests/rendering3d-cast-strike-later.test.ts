import { describe, expect, it } from 'vitest';
import { AnimationClip, Bone, Group, NumberKeyframeTrack } from 'three';
import { UnitAnimationMixer } from '../src/rendering3d/animation-mixer';
import { UnitActionState } from '../src/rendering3d/animation-state';
import { CAST_STRIKE } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { SEVIKA_PUNCH_LAND_TICKS, SEVIKA_SLOT_SECONDS, sevikaSkills } from '../src/rendering/three-mode/vfx-ltk/champions/sevika';
import { SEVIKA_PUNCH_HIT_TICKS } from '../src/simulation/cast-windup';
import { G23_POLICY } from '../src/simulation/content/g2-3-policy';
import type { CastStrike } from '../src/rendering3d/contracts';

// Synthetic values only (not any champion's data): an idle clip, a 0.5 s dash, then a 1 s punch whose glove is farthest
// forward 0.3 s into it, then a 0.4 s slam. Played straight, the glove is out 0.8 s after the cast.
function fixture(strike: CastStrike | undefined, sequence: Record<string, string> = { in: 'dash', main: 'punch', out: 'slam' }) {
  const root = new Group(), glove = new Bone(); glove.name = 'Glove'; root.add(glove);
  const clips = [
    new AnimationClip('rest', 1, [new NumberKeyframeTrack('Glove.position[z]', [0, 1], [0, 0])]),
    new AnimationClip('dash', 0.5, [new NumberKeyframeTrack('Glove.position[z]', [0, 0.5], [0, 1])]),
    new AnimationClip('punch', 1, [new NumberKeyframeTrack('Glove.position[z]', [0, 0.3, 1], [1, 10, 1])]),
    new AnimationClip('slam', 0.4, [new NumberKeyframeTrack('Glove.position[z]', [0, 0.4], [1, 0])]),
    new AnimationClip('flame', 0.6, [new NumberKeyframeTrack('Glove.position[z]', [0, 0.6], [0, 2])]),
    new AnimationClip('flinch', 0.3, [new NumberKeyframeTrack('Glove.position[z]', [0, 0.3], [0, -1])]),
    new AnimationClip('fall', 0.8, [new NumberKeyframeTrack('Glove.position[z]', [0, 0.8], [0, -2])]),
  ];
  const metadata = { castSequence: sequence, ...(strike ? { castStrike: strike } : {}) };
  const mixer = new UnitAnimationMixer(root, clips, { idle: 'rest', cast: 'punch', hit: 'flinch', death: 'fall' }, metadata as never);
  const state = new UnitActionState('a', { blendSeconds: 0, resolvePlayback: action => mixer.resolvePlayback(action, 0) });
  mixer.apply(state.output);
  const action = (name: string) => mixer.mixer.clipAction(clips.find(c => c.name === name)!);
  return { glove, mixer, state, action };
}
const cast = { type: 'cast', sourceId: 'a' } as const;

describe('a cast strike that may come later (CastStrike `later`)', () => {
  it('stands idle for the difference, then plays the clips at 1x: the strike frame lands on the rules tick', () => {
    const f = fixture({ bone: 'Glove', ticks: 30, clip: 'punch', later: true }); // 1.5 s: 0.7 s after the straight strike
    const out = f.state.consume(cast);
    expect(out.playback!.leadSeconds).toBeCloseTo(0.7, 9);
    expect(out.playback!.release).toBeUndefined();
    expect(out.playback!.durationSeconds).toBeCloseTo(0.7 + 1.9, 9);
    f.mixer.apply(out);
    f.mixer.update(0.5);
    expect(f.action('rest').isRunning()).toBe(true); expect(f.action('dash').isRunning()).toBe(false);
    f.mixer.update(0.3); // 0.8 s: 0.1 s into the dash
    expect(f.action('dash').time).toBeCloseTo(0.1, 6); expect(f.action('dash').getEffectiveTimeScale()).toBe(1);
    f.mixer.update(0.7); // 1.5 s: the rules' tick
    expect(f.action('punch').time).toBeCloseTo(0.3, 6); expect(f.glove.position.z).toBeCloseTo(10, 6);
    f.mixer.update(0.8); // the rest of the punch, then the slam, at 1x
    expect(f.action('slam').time).toBeCloseTo(0.1, 6);
  });
  it.each(['stunned', 'killed'] as const)('%s while standing idle before the strike: the strike never plays afterwards', how => {
    const f = fixture({ bone: 'Glove', ticks: 30, clip: 'punch', later: true });
    f.mixer.apply(f.state.consume(cast));
    f.mixer.update(0.4); // still standing: 0.3 s of the lead left
    expect(f.action('rest').isRunning()).toBe(true);
    f.mixer.apply(how === 'stunned' ? f.state.stun() : f.state.consume({ type: 'death', unitId: 'a' }));
    expect(f.action(how === 'stunned' ? 'flinch' : 'fall').isRunning()).toBe(true);
    for (let k = 0; k < 90; k++) {
      f.mixer.update(1 / 30); // well past where the lead would have run out and the punch landed
      for (const name of ['dash', 'punch', 'slam']) expect(f.action(name).isRunning()).toBe(false);
    }
    expect(f.glove.position.z).toBeLessThanOrEqual(0);
  });
  it('a strike clip without `later` plays as without a strike: it never stands idle first', () => {
    const only = fixture({ bone: 'Glove', ticks: 30, clip: 'punch' }).state.consume(cast).playback!;
    expect(only.leadSeconds).toBeUndefined();
    expect(only).toEqual(fixture(undefined).state.consume(cast).playback!);
  });
  it('a strike already on or after its tick plays as without one; so does a sequence without the strike clip', () => {
    const late = fixture({ bone: 'Glove', ticks: 10, clip: 'punch', later: true }).state.consume(cast).playback!; // 0.5 s < 0.8 s
    const none = fixture(undefined).state.consume(cast).playback!;
    expect(late).toEqual(none);
    const other = fixture({ bone: 'Glove', ticks: 30, clip: 'punch', later: true }, { main: 'flame' }).state.consume(cast).playback!;
    expect(other).toEqual(fixture(undefined, { main: 'flame' }).state.consume(cast).playback!);
  });
  it('off (no clip, no later): the strike plays exactly as before, frame for frame', () => {
    const kick = { bone: 'Glove', ticks: 4 };
    const a = fixture(kick, { in: 'punch', main: 'slam' }), b = fixture({ ...kick, later: false }, { in: 'punch', main: 'slam' });
    const pa = a.state.consume(cast).playback!, pb = b.state.consume(cast).playback!;
    expect(pb).toEqual(pa);
    expect(pa.release).toBeDefined(); expect(pa.leadSeconds).toBeUndefined();
    a.mixer.apply(a.state.output); b.mixer.apply(b.state.output);
    for (let k = 0; k < 40; k++) { a.mixer.update(1 / 30); b.mixer.update(1 / 30); expect(b.glove.position.z).toBe(a.glove.position.z); }
  });
});

describe("Sevika's punch strike", () => {
  it("lands on the rules' fist: her slot machine's stop, then the punch's own ticks (mirrors kept equal)", () => {
    expect(SEVIKA_PUNCH_LAND_TICKS).toBe(SEVIKA_PUNCH_HIT_TICKS);
    expect(Math.round(SEVIKA_SLOT_SECONDS * 20)).toBe(G23_POLICY.highRoller.slotTicks);
    expect(CAST_STRIKE.sevika).toEqual({ bone: 'BoxingGlove', ticks: G23_POLICY.highRoller.slotTicks + SEVIKA_PUNCH_HIT_TICKS, clip: 'spell2_punch', later: true });
    expect(CAST_STRIKE.camille!.later).toBeUndefined(); expect(CAST_STRIKE.camille!.clip).toBeUndefined();
  });
  it('her glove layers come a little before the fist lands, after the slot machine stops', () => {
    const [woosh, spring] = sevikaSkills['sevika-punch']!;
    const lands = SEVIKA_PUNCH_HIT_TICKS * 0.05;
    expect(woosh!.delay).toBeLessThan(lands); expect(spring!.delay).toBeLessThan(lands);
    expect(woosh!.delay).toBeLessThan(spring!.delay);
  });
});
