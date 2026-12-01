/**
 * Nami's wave on the board (display only): the rules (L2, 12-01) launch it NAMI_WAVE_TICKS.launch ticks after her cast, it
 * hits her target at NAMI_WAVE_TICKS.hit, then bounces on to the next enemy every NAMI_WAVE_TICKS.bounce ticks, and it bounces
 * on to the end even once she is dead. Her cast draws the first wave (cue-overrides.ts nami); each bounce after it is a wave
 * from the enemy it just hit to the next (CUE_EXTRA_SKILLS 'nami-bounce'), and its splash when it lands ('nami-bounce-hit').
 * The ticks are copied from the rules' change until its shared constant is pushed; then this imports it.
 */
export const NAMI_WAVE_TICKS = { launch: 8, hit: 16, bounce: 8 } as const;

const TICK = 1 / 20;

export interface NamiHop {
  /** Seconds after her cast it plays. */
  readonly at: number;
  readonly skill: 'nami-bounce' | 'nami-bounce-hit';
  /** The bounce: the enemy it leaves, then the one it flies to; the splash: the enemy it lands on. */
  readonly targets: readonly string[];
}

/** The bounces of one cast at `targets` (the enemies its wave hits, in order: her target first), each from the last one hit. */
export function namiBounces(targets: readonly string[]): NamiHop[] {
  const hops: NamiHop[] = [];
  for (let k = 1; k < targets.length; k++) {
    const leaves = (NAMI_WAVE_TICKS.hit + (k - 1) * NAMI_WAVE_TICKS.bounce) * TICK, lands = (NAMI_WAVE_TICKS.hit + k * NAMI_WAVE_TICKS.bounce) * TICK;
    hops.push({ at: leaves, skill: 'nami-bounce', targets: [targets[k - 1]!, targets[k]!] });
    hops.push({ at: lands, skill: 'nami-bounce-hit', targets: [targets[k]!] });
  }
  return hops;
}
