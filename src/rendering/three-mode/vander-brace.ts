import type { AnimationNames, CastMetadata } from '../../rendering3d/contracts';

/**
 * Vander's cast is a brace, and his strike is the first attack after it (the rules: the cast stops his attacks for the brace,
 * and the next attack is replaced by the strike). The model's cast clip list plays the strike, so it was drawn at the cast,
 * well before the strike's damage. Display only: the cast now holds his brace clip, and the strike clips play on the attack
 * that is the strike (placeholder-renderer.ts), as the cast branch VANDER_STRIKE_BRANCH.
 */
export const VANDER_STRIKE_BRANCH = 'strike';
/**
 * Longest the brace pose is held, in seconds: the rules' brace length. The rules' brace-end event (abilityEffectEnded
 * 'vander-brace') lets go of it sooner when the brace is shorter or cut.
 */
export const VANDER_BRACE_HOLD_SECONDS = 2.5;

/** Vander's cast metadata: the brace clip held as his cast, the model's cast clips as the strike branch. Unchanged without either. */
export function vanderCastMetadata<T extends CastMetadata & { readonly animationNames: AnimationNames }>(meta: T): T {
  const strike = meta.castSequence, brace = meta.animationNames.cast;
  if (!strike || !brace) return meta;
  return { ...meta, castSequence: { main: brace, holdSeconds: VANDER_BRACE_HOLD_SECONDS }, castVariants: { branch: { [VANDER_STRIKE_BRANCH]: strike } } };
}

/**
 * Which Vander pieces are bracing and which owe their strike, from the display events: a cast starts the brace and makes
 * the next attack the strike; the brace ends at the rules' brace-end event or at the strike; a death clears both.
 */
export class VanderStrikes {
  private readonly bracing = new Set<string>();
  private readonly owed = new Set<string>();
  cast(unitId: string): void { this.bracing.add(unitId); this.owed.add(unitId); }
  /** True when this attack is the strike (it is then no longer owed and the brace is over). */
  attack(unitId: string): boolean {
    if (!this.owed.delete(unitId)) return false;
    this.bracing.delete(unitId); return true;
  }
  /** True when the piece was still bracing (its brace pose should end now). */
  braceEnded(unitId: string): boolean { return this.bracing.delete(unitId); }
  death(unitId: string): void { this.bracing.delete(unitId); this.owed.delete(unitId); }
  clear(): void { this.bracing.clear(); this.owed.clear(); }
}
