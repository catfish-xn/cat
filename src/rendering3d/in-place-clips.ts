/**
 * Clips whose authored root travel is not the unit's own movement, played in place (root x/z held at the idle stance,
 * height kept). Display only; the combat rules never move these units for the action.
 *
 * Jayce's back-row cast: both clips carry the root forward and the jump range ends while it is still forward, so the
 * blend back to idle slid him back across his hex. In the original he jumps and lands on his own hex.
 */
export const IN_PLACE_CLIPS: Readonly<Record<string, readonly string[]>> = {
  jayce: ['tft13_jayce_spell2_knockhexcrystals', 'tft13_jayce_spell2_ranged_jump'],
};
/** The skeleton bone that carries a League model's root travel. */
export const ROOT_BONE = 'Root';
/**
 * Clip segments the code adds to a model, by alias: [source clip, start seconds, end seconds] on the clip as the model
 * loads it (after the manifest's clipRanges and IN_PLACE_CLIPS). Jayce's back-row leap (three-mode/jayce-leap.ts) plays his
 * jump in two halves around his crystal knock: the crouch before take-off, and the flight from take-off to touch-down, once
 * to leap out and once to leap back. The frames are picked on the clip (fitted), not original data.
 */
export const JAYCE_JUMP = 'tft13_jayce_spell2_ranged_jump';
export const JAYCE_JUMP_TAKEOFF = 0.27, JAYCE_JUMP_TOUCHDOWN = 1.9;
export const CODE_CLIP_SEGMENTS: Readonly<Record<string, Readonly<Record<string, readonly [string, number, number]>>>> = {
  jayce: {
    'jayce-leap-crouch': [JAYCE_JUMP, 0, JAYCE_JUMP_TAKEOFF],
    'jayce-leap-flight': [JAYCE_JUMP, JAYCE_JUMP_TAKEOFF, JAYCE_JUMP_TOUCHDOWN],
  },
};
