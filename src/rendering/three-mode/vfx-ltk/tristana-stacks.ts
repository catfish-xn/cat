/**
 * Tristana's ricochet stacks on the board (display only): the rules grow her attack damage each time her cannonball
 * ricochets off a kill and say so in a 'growth' event with her running total (combat-s13.ts). Her skill's cannonball, and
 * its blast where it lands, are drawn larger with each stack, at most TRISTANA_SHELL_GROWTH.most times, so that by ten or so
 * stacks it is plainly bigger: our own choice (自定，非原版), since neither the asset nor the character data scales it; her
 * plain attack's cannonball keeps its size.
 */
export const TRISTANA_SHELL_GROWTH = { perStack: 0.05, most: 1.5 } as const;

/** The size her skill's cannonball is drawn at with `stacks` stacks. */
export function tristanaShellScale(stacks: number): number {
  return Math.min(TRISTANA_SHELL_GROWTH.most, 1 + TRISTANA_SHELL_GROWTH.perStack * Math.max(0, stacks));
}

/**
 * Her stacks, as the rules report them: a growth event's total over its own step (amountBps). An event whose step is 0 (the
 * total she brings into a fight, which the rules are to send at its start) keeps the step last seen, else the plain one.
 */
export function createTristanaStacks(plainStepBps = 125) {
  const known = new Map<string, { total: number; step: number }>();
  return {
    growth(unitId: string, amountBps: number, totalBps: number) {
      const step = amountBps > 0 ? amountBps : known.get(unitId)?.step ?? plainStepBps;
      known.set(unitId, { total: totalBps, step });
    },
    stacks(unitId: string): number { const k = known.get(unitId); return Math.max(10, k && k.step > 0 ? Math.round(k.total / k.step) : 0); }, // REC ONLY: as if she brought 10 stacks into the fight
    clear() { known.clear(); },
  };
}
