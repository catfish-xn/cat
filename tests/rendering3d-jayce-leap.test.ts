import { describe, expect, it } from 'vitest';
import { AnimationClip, Bone, Group, NumberKeyframeTrack } from 'three';
import { vi } from 'vitest';
import { UnitAnimationMixer } from '../src/rendering3d/animation-mixer';
import { UnitActionState } from '../src/rendering3d/animation-state';
import { ModelCache, type AssetManifest } from '../src/rendering3d';
import { JAYCE_JUMP, JAYCE_JUMP_TOUCHDOWN } from '../src/rendering3d/in-place-clips';
import { CODE_CLIP_SEGMENTS } from '../src/rendering3d/in-place-clips';
import { JAYCE_LEAP, JAYCE_LEAP_BELOW_STAR, JAYCE_LEAP_STANDOFF, JAYCE_LEAP_TIMELINE, JAYCE_MAIN_HIT_TICKS as RENDER_MAIN_HIT, JayceLeap, leapGhosted, leapOffset, leapReach } from '../src/rendering/three-mode/jayce-leap';
import { JAYCE_MAIN_HIT_TICKS } from '../src/simulation/cast-windup';

// Synthetic clips and bones (made-up lengths and frames), not any champion's data.
function fixture(strikeAt = 0.5) {
  const root = new Group(), weapon = new Bone(); weapon.name = 'Weapon'; root.add(weapon);
  const knock = 'tft13_jayce_spell2_knockhexcrystals';
  const clips = [
    new AnimationClip('rest', 1, [new NumberKeyframeTrack('Weapon.position[z]', [0, 1], [0, 0])]),
    new AnimationClip('tft13_jayce_idle1_ranged', 3, [new NumberKeyframeTrack('Weapon.position[z]', [0, 3], [0, 0])]),
    new AnimationClip('jayce-leap-flight', 1.6, [new NumberKeyframeTrack('Weapon.position[z]', [0, 1.6], [0, 0])]),
    new AnimationClip(knock, 1.5, [new NumberKeyframeTrack('Weapon.position[z]', [0, strikeAt, 1.5], [0, 10, 0])]),
    new AnimationClip('hammer', 1.2, [new NumberKeyframeTrack('Weapon.position[z]', [0, 1.2], [0, 0])]),
  ];
  const metadata = { castVariants: { back: { main: knock, out: 'jayce-leap-flight' }, front: { main: 'hammer' } }, castTimeline: JAYCE_LEAP_TIMELINE };
  const mixer = new UnitAnimationMixer(root, clips, { idle: 'rest', cast: knock }, metadata);
  return { mixer };
}

describe("Jayce's back-row leap (jayce-leap.ts)", () => {
  it("strikes on the rules' main hit (render copy pinned to the rules); whitens, rises, then a visible flight to the enemy", () => {
    expect(RENDER_MAIN_HIT).toBe(JAYCE_MAIN_HIT_TICKS);
    expect(JAYCE_LEAP.strike).toBeCloseTo(JAYCE_MAIN_HIT_TICKS * 0.05, 9);
    expect(JAYCE_LEAP.ghost).toBeLessThan(JAYCE_LEAP.rise);
    expect(JAYCE_LEAP.arrive - JAYCE_LEAP.rise).toBeGreaterThan(0.15); // seen flying, not a jump cut
    expect(leapGhosted(JAYCE_LEAP.ghost)).toBe(true);
    expect(leapGhosted(JAYCE_LEAP.ghost - 0.01)).toBe(false);
  });
  it('stands on his hex until rise, then leap out, knock with its strike on the main hit, leap back, ending on his hex at home time', () => {
    const { mixer } = fixture();
    const playback = mixer.resolvePlayback('cast', 0, { form: 'back', starLevel: 2 })!;
    expect(playback.clips).toEqual(['tft13_jayce_idle1_ranged', 'jayce-leap-flight', 'tft13_jayce_spell2_knockhexcrystals', 'jayce-leap-flight']);
    expect(playback.durationSeconds).toBeCloseTo(JAYCE_LEAP.home, 9);
    const [stand, out, knock, back] = playback.stages!;
    // Each stage's start: standing (his idle, cut at rise: he never leaves his hex before it), out at rise, the knock where
    // its farthest frame (0.5 s in) meets the strike, back at leave.
    expect(stand!.speed).toBe(1);
    const starts = [0, 3 / stand!.speed + stand!.pad];
    starts.push(starts[1]! + 1.6 / out!.speed + out!.pad, 0);
    starts[3] = starts[2]! + 1.5 / knock!.speed + knock!.pad;
    expect(starts[1]).toBeCloseTo(JAYCE_LEAP.rise, 9);
    expect(starts[2]! + 0.5 / knock!.speed).toBeCloseTo(JAYCE_LEAP.strike, 1);
    expect(knock!.speed).toBe(1);
    expect(starts[3]).toBeCloseTo(JAYCE_LEAP.leave, 9);
    expect(starts[3]! + 1.6 / back!.speed + back!.pad).toBeCloseTo(JAYCE_LEAP.home, 9);
    // He lands before the knock starts (the out leap holds its touch-down pose), and is cut before the knock ends.
    expect(out!.pad).toBeGreaterThanOrEqual(0);
    expect(knock!.pad).toBeLessThan(0);
  });
  it('his 3-star cast (the gate ring) and his front-row cast play as before', () => {
    const { mixer } = fixture();
    expect(mixer.resolvePlayback('cast', 0, { form: 'back', starLevel: JAYCE_LEAP_BELOW_STAR })!.clips).toEqual(['tft13_jayce_spell2_knockhexcrystals', 'jayce-leap-flight']);
    expect(mixer.resolvePlayback('cast', 0, { form: 'back', starLevel: JAYCE_LEAP_BELOW_STAR })!.stages).toBeUndefined();
    expect(mixer.resolvePlayback('cast', 0, { form: 'front', starLevel: 2 })!.clips).toEqual(['hammer']);
  });
  it('the leap clips are halves of his jump the code adds to his model', () => {
    for (const stage of JAYCE_LEAP_TIMELINE.stages) if (stage.clip.startsWith('jayce-leap')) expect(CODE_CLIP_SEGMENTS.jayce![stage.clip]).toBeDefined();
  });
  it('his body leaves at rise, stands beside the enemy from arrive to leave, and is home at home; faded only while away', () => {
    expect(leapReach(0)).toBe(0);
    expect(leapReach(JAYCE_LEAP.rise)).toBe(0);
    expect(leapReach(JAYCE_LEAP.arrive)).toBe(1);
    // The flight out goes at an even pace: halfway through it he is halfway there.
    expect(leapReach((JAYCE_LEAP.rise + JAYCE_LEAP.arrive) / 2)).toBeCloseTo(0.5, 9);
    expect(leapReach((JAYCE_LEAP.arrive + JAYCE_LEAP.leave) / 2)).toBe(1);
    expect(leapReach(JAYCE_LEAP.home)).toBe(0);
    expect(leapGhosted(0.1)).toBe(false); expect(leapGhosted(1.2)).toBe(true); expect(leapGhosted(JAYCE_LEAP.home)).toBe(false);
    const leap = new JayceLeap(100, 0, 1);
    expect(leap.update(1.2)).toMatchObject({ x: 100, z: 0, ghosted: true });
    expect(leap.update(2)).toBeNull();
  });
  it('lands on his own side of the enemy, short of its body; next to it he knocks where he stands', () => {
    const off = leapOffset({ x: 0, z: 0 }, { x: 0, z: -200 })!;
    expect(off.x).toBeCloseTo(0, 9); expect(off.z).toBeCloseTo(-(200 - JAYCE_LEAP_STANDOFF), 9);
    expect(leapOffset({ x: 0, z: 0 }, { x: 10, z: 10 })).toBeNull();
  });
  it('the mixer plays each stage at its time: idle until rise, flight to the enemy, the knock striking on the main hit, flight back, idle at home', () => {
    const { mixer } = fixture();
    const state = new UnitActionState('j', { blendSeconds: 0, resolvePlayback: action => mixer.resolvePlayback(action, 0, { form: 'back', starLevel: 2 }) });
    mixer.apply(state.output);
    mixer.apply(state.consume({ type: 'cast', sourceId: 'j' }));
    const active = () => (mixer as unknown as { active?: { getClip(): AnimationClip; time: number } }).active!;
    let now = 0;
    const until = (at: number) => { while (now < at - 1e-9) { const step = Math.min(1 / 120, at - now); state.update(step); mixer.apply(state.output); mixer.update(step); now += step; } };
    until(JAYCE_LEAP.rise - 0.02); expect(active().getClip().name).toBe('tft13_jayce_idle1_ranged');
    until(JAYCE_LEAP.rise + 0.02); expect(active().getClip().name).toBe('jayce-leap-flight');
    until(JAYCE_LEAP.arrive + 0.02); expect(active().getClip().name).toBe('jayce-leap-flight'); // landed, holding until the knock
    until(JAYCE_LEAP.strike); expect(active().getClip().name).toBe('tft13_jayce_spell2_knockhexcrystals');
    expect(active().time).toBeCloseTo(0.5, 1); // its farthest frame on the main hit
    until(JAYCE_LEAP.leave + 0.02); expect(active().getClip().name).toBe('jayce-leap-flight');
    until(JAYCE_LEAP.home + 0.05); expect(state.output.state).toBe('idle');
  });
  it('the model loads with the leap flight cut from his jump (ModelCache, CODE_CLIP_SEGMENTS)', async () => {
    const jump = new AnimationClip(JAYCE_JUMP, 3, [new NumberKeyframeTrack('.position[x]', [0, 3], [0, 3])]);
    const idle = new AnimationClip('idle', 2, [new NumberKeyframeTrack('.position[y]', [0, 2], [0, 2])]);
    const read = vi.fn(async () => ({ scene: new Group(), animations: [idle, jump] }));
    const manifest: AssetManifest = { schemaVersion: 1, models: { jayce: { path: 'units/jayce.glb', animations: { idle: 'idle' } } } };
    const cache = new ModelCache(manifest, '/cdn/', read);
    const lease = await cache.load('jayce');
    const flight = lease.animations.find(clip => clip.name === 'jayce-leap-flight');
    expect(flight).toBeDefined();
    expect(flight!.duration).toBeCloseTo(JAYCE_JUMP_TOUCHDOWN, 6);
    expect(lease.animations.find(clip => clip.name === JAYCE_JUMP)).toBe(jump);
    lease.release(); cache.dispose();
  });
});
