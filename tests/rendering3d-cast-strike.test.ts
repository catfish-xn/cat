import { describe, expect, it } from 'vitest';
import { AnimationClip, Bone, Group, NumberKeyframeTrack } from 'three';
import { UnitAnimationMixer } from '../src/rendering3d/animation-mixer';
import { UnitActionState } from '../src/rendering3d/animation-state';
import { CAMILLE_KICK_TICKS as RENDER_KICK_TICKS, CAMILLE_LANDING_SECONDS, CAST_STRIKE } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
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

describe('a cast strike lands on the rules tick (CastStrike), without a landing', () => {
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


  it('while the wind-up reaches the strike no later than its tick, the cast plays exactly as without a strike', () => {
    const f = fixture(8), plain = fixture(8);
    (plain.mixer as unknown as { metadata: object }).metadata = { castSequence: { in: 'kick', main: 'land' } };
    expect(f.state.consume(cast).playback).toEqual(plain.state.consume(cast).playback);
    f.mixer.apply(f.state.output);
    f.mixer.update(0.3); expect(f.action('kick').time).toBeCloseTo(0.3); expect(f.action('kick').getEffectiveTimeScale()).toBe(1);
  });
});

// Synthetic values only: the same wind-up, a hip that rises during it and comes back down 0.4 s into the second clip (1.0 s
// into the cast at 1x), and a landing time of 0.6 s.
function leap(ticks = 4, landSeconds = 0.6, withOut = false) {
  const root = new Group(), foot = new Bone(), hip = new Bone(); foot.name = 'Foot'; hip.name = 'Hip'; root.add(foot, hip);
  const clips = [
    new AnimationClip('rest', 1, [new NumberKeyframeTrack('Foot.position[z]', [0, 1], [0, 0]), new NumberKeyframeTrack('Hip.position[y]', [0, 1], [0, 0])]),
    new AnimationClip('kick', 0.6, [new NumberKeyframeTrack('Foot.position[z]', [0, 0.4, 0.6], [0, 10, 4]), new NumberKeyframeTrack('Hip.position[y]', [0, 0.5, 0.6], [0, 10, 10])]),
    new AnimationClip('land', 1, [new NumberKeyframeTrack('Foot.position[z]', [0, 1], [4, 0]), new NumberKeyframeTrack('Hip.position[y]', [0, 0.4, 1], [10, 0, 0])]),
    new AnimationClip('end', 0.5, [new NumberKeyframeTrack('Hip.position[y]', [0, 0.5], [0, 0])]),
  ];
  const metadata = { castSequence: withOut ? { in: 'kick', main: 'land', out: 'end' } : { in: 'kick', main: 'land' },
    castStrike: { bone: 'Foot', ticks, land: { bone: 'Hip', seconds: landSeconds } } };
  const mixer = new UnitAnimationMixer(root, clips, { idle: 'rest', cast: 'land' }, metadata);
  const state = new UnitActionState('a', { blendSeconds: 0, resolvePlayback: action => mixer.resolvePlayback(action, 0) });
  mixer.apply(state.output);
  const action = (name: string) => mixer.mixer.clipAction(clips.find(c => c.name === name)!);
  return { root, hip, foot, clips, mixer, state, action };
}

describe('a cast strike with a landing (CastStrike land)', () => {
  it('finds the frame where the named part comes back down from the leap, after the strike', () => {
    expect(leap().mixer.landedSeconds(['kick', 'land'], 'Hip', 0.4)).toBeCloseTo(1.0);
    expect(leap().mixer.landedSeconds(['kick', 'land'], 'NoSuchBone', 0.4)).toBeUndefined();
  });

  it('plays the strike on the rules tick, the landing at its time, and only the recovery after it at 1x', () => {
    const f = leap();
    const output = f.state.consume(cast), playback = output.playback!;
    expect(playback.release!.atSeconds).toBeCloseTo(0.2, 9);
    expect(playback.release!.headSpeed).toBeCloseTo(2, 9);
    expect(playback.release!.settle!.seconds).toBeCloseTo(0.4, 9);
    expect(playback.release!.settle!.speed).toBeCloseTo((1.0 - 0.4) / (0.6 - 0.2), 9);
    expect(playback.release!.tailSpeed).toBe(1);
    // The recovery after the landing takes the clip's own time.
    expect(playback.durationSeconds - 0.6).toBeCloseTo(1.6 - 1.0, 9);
    f.mixer.apply(output);
    f.mixer.update(0.2); expect(f.action('kick').time).toBeCloseTo(0.4); expect(f.foot.position.z).toBeCloseTo(10);
    f.mixer.update(0.4); expect(f.action('land').time).toBeCloseTo(0.4); expect(f.hip.position.y).toBeCloseTo(0);
    f.mixer.update(0.2); expect(f.action('land').time).toBeCloseTo(0.6); expect(f.action('land').getEffectiveTimeScale()).toBe(1);
  });

  it('one update across the strike, the clip change and the landing splits at each', () => {
    const f = leap();
    f.mixer.apply(f.state.consume(cast));
    f.mixer.update(0.7); expect(f.action('land').time).toBeCloseTo(0.5);
  });

  it('a strike frame already before its tick plays at 1x up to it, and the leap after it still lands on time', () => {
    const f = leap(10);
    const output = f.state.consume(cast), playback = output.playback!;
    expect(playback.release!.headSpeed).toBe(1);
    expect(playback.release!.atSeconds).toBeCloseTo(0.4, 9);
    f.mixer.apply(output);
    f.mixer.update(0.4); expect(f.action('kick').time).toBeCloseTo(0.4);
    f.mixer.update(0.2); expect(f.action('land').time).toBeCloseTo(0.4); expect(f.hip.position.y).toBeCloseTo(0);
  });

  // Frame-sized updates (as the renderer gives), and a speed-up that runs past a clip that is not the cast's last: the review's
  // two gaps (#884): without the settle counting down on each update, or with a later clip timed at the old single speed,
  // these turn red while the larger steps above stay green.
  const frames = (f: ReturnType<typeof leap>, seconds: number) => { for (let i = 0, n = Math.round(seconds * 60); i < n; i++) f.mixer.update(1 / 60); };
  it('frame-sized updates: the strike on its tick, the landing on its time, 1x after it', () => {
    const f = leap(); f.mixer.apply(f.state.consume(cast));
    frames(f, 0.2); expect(f.action('kick').time).toBeCloseTo(0.4, 2);
    frames(f, 0.4); expect(f.action('land').time).toBeCloseTo(0.4, 2);
    frames(f, 0.2); expect(f.action('land').time).toBeCloseTo(0.6, 2); expect(f.action('land').getEffectiveTimeScale()).toBe(1);
  });

  it('three clips: the last one starts when the sped-up middle one really ends', () => {
    const f = leap(4, 0.6, true); f.mixer.apply(f.state.consume(cast));
    f.mixer.update(1.1); expect(f.action('land').time).toBeCloseTo(0.9, 5);
    f.mixer.update(0.2); expect(f.action('end').time).toBeCloseTo(0.1, 5);
  });

  it('three clips, frame-sized updates', () => {
    const f = leap(4, 0.6, true); f.mixer.apply(f.state.consume(cast));
    frames(f, 1.1); expect(f.action('land').time).toBeCloseTo(0.9, 2);
    frames(f, 0.2); expect(f.action('end').time).toBeCloseTo(0.1, 2);
  });

  it('a landing already on or before its time plays at 1x after the strike', () => {
    const f = leap(4, 2);
    const output = f.state.consume(cast), playback = output.playback!;
    expect(playback.release!.settle).toBeUndefined();
    expect(playback.durationSeconds).toBeCloseTo(0.2 + (1.6 - 0.4), 9);
  });

  it("Camille: her kick on the rules' kick tick wherever the rules move it, and her landing at the footage's time", () => {
    expect(CAST_STRIKE.camille!.ticks).toBe(CAMILLE_KICK_TICKS);
    expect(RENDER_KICK_TICKS).toBe(CAMILLE_KICK_TICKS);
    expect(CAST_STRIKE.camille!.land!.seconds).toBe(CAMILLE_LANDING_SECONDS);
    expect(CAMILLE_LANDING_SECONDS).toBeGreaterThan(CAMILLE_KICK_TICKS / 20);
  });
});
