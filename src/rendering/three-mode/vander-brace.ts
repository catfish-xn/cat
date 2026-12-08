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
/** The part of his body whose farthest-forward frame in the strike clips is the strike's impact (its fist). */
export const VANDER_STRIKE_BONE = 'R_Hand';
/**
 * Seconds to wait after the rules start his strike's wind-up before the strike clips start, so the impact frame (`impactSeconds`
 * into the clips at 1x) lands on the rules' hit, `hitSeconds` after the wind-up starts; 0 when the clips cannot get there in time.
 */
export const vanderStrikeWait = (hitSeconds: number, impactSeconds: number | undefined): number =>
  impactSeconds === undefined || !Number.isFinite(impactSeconds) ? 0 : Math.max(0, hitSeconds - impactSeconds);

/** Vander's cast metadata: the brace clip held as his cast, the model's cast clips as the strike branch. Unchanged without either. */
export function vanderCastMetadata<T extends CastMetadata & { readonly animationNames: AnimationNames }>(meta: T): T {
  const strike = meta.castSequence, brace = meta.animationNames.cast;
  if (!strike || !brace) return meta;
  return { ...meta, castSequence: { main: brace, holdSeconds: VANDER_BRACE_HOLD_SECONDS }, castVariants: { branch: { [VANDER_STRIKE_BRANCH]: strike } } };
}

/**
 * Which Vander pieces are bracing, which owe their strike and which are winding it up, from the display events: a cast starts
 * the brace and makes the next attack the strike; the rules wind that attack up (attackWindup) and land it on its launch
 * (attack); a cancelled wind-up leaves the strike owed; the brace ends at the rules' brace-end event or at the strike; a death
 * clears all.
 */
export class VanderStrikes {
  private readonly bracing = new Set<string>();
  private readonly owed = new Set<string>();
  private readonly winding = new Set<string>();
  cast(unitId: string): void { this.bracing.add(unitId); this.owed.add(unitId); this.winding.delete(unitId); }
  /** True when this wind-up is the strike's (it starts now and the brace is over). */
  windup(unitId: string): boolean {
    if (!this.owed.delete(unitId)) return false;
    this.bracing.delete(unitId); this.winding.add(unitId); return true;
  }
  /** A cancelled wind-up: the strike is owed again. */
  cancel(unitId: string): void { if (this.winding.delete(unitId)) this.owed.add(unitId); }
  /** 'strike' when this attack is the strike with no wind-up seen (it starts and lands now); 'land' when it is the launch of the
   * strike's wind-up (it lands now); undefined for any other attack. */
  attack(unitId: string): 'strike' | 'land' | undefined {
    if (this.winding.delete(unitId)) return 'land';
    if (!this.owed.delete(unitId)) return undefined;
    this.bracing.delete(unitId); return 'strike';
  }
  /** True when the piece was still bracing (its brace pose should end now). */
  braceEnded(unitId: string): boolean { return this.bracing.delete(unitId); }
  death(unitId: string): void { this.bracing.delete(unitId); this.owed.delete(unitId); this.winding.delete(unitId); }
  clear(): void { this.bracing.clear(); this.owed.clear(); this.winding.clear(); }
}
