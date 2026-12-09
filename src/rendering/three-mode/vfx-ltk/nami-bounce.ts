/**
 * Nami's wave on the board (display only): the rules (L2, 12-01) launch it NAMI_WAVE.releaseTicks ticks after her cast, it
 * hits her target at NAMI_WAVE.firstHitTicks, then bounces on to the next enemy every NAMI_WAVE.bounceTicks ticks, and it bounces
 * on to the end even once she is dead, each bounce a launch of its own (abilityProjectileLaunched 'nami-wave'). Her cast draws
 * the first leg (cue-overrides.ts nami); each bounce after it is a wave from the enemy the last leg went to, and its splash
 * when it lands (CUE_EXTRA_SKILLS 'nami-bounce', batch1-events.ts). The ticks mirror the rules' NAMI_WAVE
 * (src/simulation/cast-windup.ts): importing that module from the 3D code would pull the rules into the render chunk, so it
 * is copied here like CAST_WINDUP_TICKS, and tests/vfx-ltk-nami-bounce.test.ts checks the two stay equal.
 */
export const NAMI_WAVE = { releaseTicks: 8, firstHitTicks: 16, bounceTicks: 8 } as const;
