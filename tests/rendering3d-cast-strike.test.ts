import { describe, expect, it } from 'vitest';
import { AnimationClip, Bone, Group, NumberKeyframeTrack } from 'three';
import { UnitAnimationMixer } from '../src/rendering3d/animation-mixer';
import { UnitActionState } from '../src/rendering3d/animation-state';
import { CAMILLE_KICK_TICKS as RENDER_KICK_TICKS, CAST_STRIKE } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { CAMILLE_KICK_TICKS } from '../src/simulation/combat-g2-2';

// Synthetic values only (not any champion's data): a 0.6 s wind-up clip whose foot is farthest forward at 0.4 s, then a 1 s
// clip after it; the rules settle the strike 4 ticks (0.2 s) after the cast.
function fixture(ticks = 4) {
  const root = new Group(), foot = new Bone(); foot.name = 'Foot'; root.add(foot);
  const clips = [
    new AnimationClip('rest', 1, [new NumberKeyframeTrack('Foot.position[z]', [0, 1], [0, 0])]),
    new AnimationClip('kick', 0.6, [new NumberKeyframeTrack('Foot.position[z]', [0, 0.4, 0.6], [0, 10, 4])]),
    new AnimationClip('land', 1, [new NumberKeyframeTrack('Foot.position[z]', [0, 1], [4, 0])]),
  ];
  const metadata = { castSequence: { in: 'kick', main: 'land' }, castStrike: { bone: 'Foot', ticks } };
  const mixer = new UnitAnimationMixer(root, clips, { idle: 'rest', cast: 'land' }, metadata);
  const state = new UnitActionState('a', { blendSeconds: 0, resolvePlayback: action => mixer.resolvePlayback(action, 0) });
  mixer.apply(state.output);
  const action = (name: string) => mixer.mixer.clipAction(clips.find(c => c.name === name)!);
  return { root, foot, clips, mixer, state, action };
}
const cast = { type: 'cast', sourceId: 'a' } as const;

describe('a cast strike lands on the rules tick (CastStrike)', () => {
  it('finds the clip frame where the named part reaches farthest forward', () => {
    expect(fixture().mixer.farthestSeconds('kick', 'Foot')).toBeCloseTo(0.4);
    expect(fixture().mixer.farthestSeconds('kick', 'NoSuchBone')).toBeUndefined();
  });

  it('plays the strike frame on the rules tick: the head sped up to it, everything after it at 1x', () => {
    const f = fixture();
    const output = f.state.consume(cast);
    expect(output.playback!.clips).toEqual(['kick', 'land']);
    expect(output.playback!.release!.atSeconds).toBeCloseTo(4 / 20);
    expect(output.playback!.release!.headSpeed).toBeCloseTo(2);
    expect(output.playback!.release!.tailSpeed).toBe(1);
    expect(output.playback!.durationSeconds).toBeCloseTo(0.2 + (1.6 - 0.4));
    f.mixer.apply(output);
    f.mixer.update(0.1); expect(f.action('kick').time).toBeCloseTo(0.2);
    // The rules' strike tick: the clip stands on its strike frame, the foot farthest forward.
    f.mixer.update(0.1); expect(f.action('kick').time).toBeCloseTo(0.4); expect(f.foot.position.z).toBeCloseTo(10);
    f.mixer.update(0.1); expect(f.action('kick').time).toBeCloseTo(0.5);
    // The rest of the wind-up clip, then the next clip, at 1x.
    f.mixer.update(0.15); expect(f.action('land').isRunning()).toBe(true); expect(f.action('land').time).toBeCloseTo(0.05);
    expect(f.action('land').getEffectiveTimeScale()).toBe(1);
    f.mixer.update(0.5); expect(f.action('land').time).toBeCloseTo(0.55);
  });

  it('from the strike to the end of the cast takes the clips\' own time: the time the head saves moves the landing earlier', () => {
    const f = fixture(), plain = fixture(10); // 10 ticks: no speed-up, the clips at 1x
    const sped = f.state.consume(cast).playback!, slow = plain.state.consume(cast).playback!;
    expect(sped.durationSeconds - sped.release!.atSeconds).toBeCloseTo((0.6 + 1) - 0.4, 9);
    expect(slow.durationSeconds - sped.durationSeconds).toBeCloseTo(0.4 - 4 / 20, 9);
    // The second clip starts the saved time earlier than at 1x, and plays at 1x.
    f.mixer.apply(f.state.output); plain.mixer.apply(plain.state.output);
    f.mixer.update(0.4); plain.mixer.update(0.4);
    expect(f.action('land').time).toBeCloseTo(0, 9); // 0.2 s head + 0.2 s rest of the wind-up: the second clip just starts
    f.mixer.update(0.3); plain.mixer.update(0.3);
    expect(f.action('land').time - plain.action('land').time).toBeCloseTo(0.2, 9);
  });

  it('one update across the strike frame splits at it', () => {
    const f = fixture();
    f.mixer.apply(f.state.consume(cast));
    f.mixer.update(0.25); expect(f.action('kick').time).toBeCloseTo(0.45);
  });

  it('a strike frame already on or before its tick plays as before', () => {
    const f = fixture(10); // 0.5 s: the clip's strike frame comes first
    expect(f.state.consume(cast).playback).toEqual({ clips: ['kick', 'land'], durationSeconds: 1.6 });
  });

  it("Camille's kick is played on the rules' kick tick, wherever the rules move it", () => {
    expect(CAST_STRIKE.camille!.ticks).toBe(CAMILLE_KICK_TICKS);
    expect(RENDER_KICK_TICKS).toBe(CAMILLE_KICK_TICKS);
  });

  it('while the wind-up reaches the strike no later than its tick, the cast plays exactly as without a strike', () => {
    const f = fixture(8), plain = fixture(8);
    (plain.mixer as unknown as { metadata: object }).metadata = { castSequence: { in: 'kick', main: 'land' } };
    expect(f.state.consume(cast).playback).toEqual(plain.state.consume(cast).playback);
    f.mixer.apply(f.state.output);
    f.mixer.update(0.3); expect(f.action('kick').time).toBeCloseTo(0.3); expect(f.action('kick').getEffectiveTimeScale()).toBe(1);
  });
});
