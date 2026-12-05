import type { DisplayCombatEvent } from '../../../presentation/combat-display';
import type { LtkPlayOptions } from './runtime';
import type { TimelineVariant } from './timeline';

type Cast = Extract<DisplayCombatEvent, { type: 'cast' }>;
/** The three effect players an action goes through, in the renderer's order (placeholder-renderer.ts playAction). */
export interface ActionPlayers {
  readonly batch3?: { cast(id: string, targets: readonly string[]): boolean | undefined } | null;
  readonly batch2: { action(action: 'cast' | 'attack', source: string, targets: readonly string[], cast?: Cast,
    release?: LtkPlayOptions['release'], landing?: LtkPlayOptions['landing'], critical?: boolean, swing?: number): boolean | undefined };
  readonly ltk?: { play(champion: string, source: string, targets: readonly string[], action: 'cast' | 'attack', extra?: TimelineVariant | LtkPlayOptions): boolean } | null;
}
export interface ActionPlay {
  readonly action: 'cast' | 'attack';
  readonly champion: string;
  readonly source: string;
  readonly targets: readonly string[];
  readonly cast?: Cast;
  /** An attack's release timing and the rules' landing, and whether it crits (batch2). */
  readonly release?: LtkPlayOptions['release'];
  readonly landing?: LtkPlayOptions['landing'];
  readonly critical?: boolean;
  /** An attack's swing speed (LtkPlayOptions.speed): its clip's natural length over the length it plays in (batch2). */
  readonly swing?: number;
  /** What the LTK runtime plays it with (a variant, or the attack's timing / the cast's branch). */
  readonly ltkExtra?: TimelineVariant | LtkPlayOptions;
}

/**
 * Whether one of the effect players took the action: batch 3 first (casts of its champions), then batch 2, then the LTK
 * runtime. False means none did, and the renderer falls back to its old placeholder effect (for a cast: the charge ring at
 * the caster's feet). tests/vfx-ltk-cast-fallback.test.ts runs every champion's casts through this.
 */
export function playActionEffects(players: ActionPlayers, play: ActionPlay): boolean {
  const handled = play.action === 'cast' ? players.batch3?.cast(play.source, play.targets) : undefined;
  if (handled !== undefined) return handled;
  return !!(players.batch2.action(play.action, play.source, play.targets, play.cast, play.release, play.landing, play.critical, play.swing)
    ?? players.ltk?.play(play.champion, play.source, play.targets, play.action, play.ltkExtra));
}
