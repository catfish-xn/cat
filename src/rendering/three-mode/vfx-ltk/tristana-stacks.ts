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
 * Within a fight her count never goes down (a report that reads fewer keeps the most seen), so her cannonball never shrinks.
 */
export function createTristanaStacks(plainStepBps = 125) {
  const known = new Map<string, { step: number; most: number }>();
  return {
    growth(unitId: string, amountBps: number, totalBps: number) {
      const seen = known.get(unitId), step = amountBps > 0 ? amountBps : seen?.step ?? plainStepBps;
      const stacks = step > 0 ? Math.max(0, Math.round(totalBps / step)) : 0;
      known.set(unitId, { step, most: Math.max(seen?.most ?? 0, stacks) });
    },
    stacks(unitId: string): number { return Math.max(10, known.get(unitId)?.most ?? 0); }, // REC ONLY: as if she brought 10 stacks into the fight
    clear() { known.clear(); },
  };
}
