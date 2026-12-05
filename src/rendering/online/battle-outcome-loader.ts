import { createLazyChunk, LazyWidget, type LazyChunkOptions } from '../../presentation/lazy-chunk';
import type { BattleOutcome } from './battle-outcome';

/** Flight of one bolt, the gap between two bolts and the most bolts drawn for one loss. */
export const BOLT_MS = 620;
export const BOLT_GAP_MS = 90;
export const MAX_BOLTS = 8;
/** Total time of a hit with `count` bolts, so a follow-up (the placement card) can wait for the last impact. */
export const hitDuration = (count: number): number => BOLT_MS + (Math.max(1, Math.min(MAX_BOLTS, count)) - 1) * BOLT_GAP_MS;

/**
 * The end-of-battle banner and HP bolts are their own chunk (assets/ui/, 2D bundle budget 12-01): first shown when my first
 * battle ends, prefetched once the first screen is idle.
 */
export function createBattleOutcomeChunk(options?: LazyChunkOptions) {
  return createLazyChunk(() => import('./battle-outcome'), '战斗结果', options);
}
export type BattleOutcomeChunk = ReturnType<typeof createBattleOutcomeChunk>;
let shared: BattleOutcomeChunk | undefined;
/** One chunk per page: a new online application reuses what the first one loaded. */
export const battleOutcomeChunk = (): BattleOutcomeChunk => (shared ??= createBattleOutcomeChunk());

/**
 * BattleOutcome until its chunk arrives: a banner asked for before then shows on arrival (the latest one). A hit asked for
 * before then draws no bolts, and its `onDone` still runs when the hit would have ended, so what waits on it (the
 * placement card, the next hit) never stalls. Before arrival `debug()` reads as a banner never shown.
 */
export class LazyBattleOutcome extends LazyWidget<typeof import('./battle-outcome'), BattleOutcome> {
  constructor(frame: HTMLElement, chunk: BattleOutcomeChunk = battleOutcomeChunk()) {
    super(chunk, [frame], (module, [place]) => {
      const holder = document.createElement('div'), outcome = new module.BattleOutcome(holder);
      const banner = holder.firstElementChild; if (banner) place!.replaceWith(banner);
      return outcome;
    });
  }
  showResult(result: string | null, opponent: string | null): void { this.call(outcome => outcome.showResult(result, opponent)); }
  hit(source: HTMLElement, target: HTMLElement, count: number, damage: number, onDone?: () => void): void {
    if (this.widget) { this.widget.hit(source, target, count, damage, onDone); return; }
    void this.chunk.load();
    setTimeout(() => onDone?.(), hitDuration(count));
  }
  debug(): ReturnType<BattleOutcome['debug']> { return this.widget ? this.widget.debug() : { banner: null, last: null, flying: 0 }; }
  clear(): void { this.drop(outcome => outcome.clear()); }
}
