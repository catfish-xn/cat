import { createLazyChunk, LazyWidget, type LazyChunkOptions } from '../../presentation/lazy-chunk';
import type { EliminationCard, RankingOverlay } from './ranking';
import type { SeatPublic } from './protocol';

/**
 * The final standings and the placement card are their own chunk (assets/ui/, 2D bundle budget 12-01): first shown when a
 * seat of mine is eliminated or the match ends, prefetched once the first screen is idle.
 */
export function createRankingChunk(options?: LazyChunkOptions) {
  return createLazyChunk(() => import('./ranking'), '排名', options);
}
export type RankingChunk = ReturnType<typeof createRankingChunk>;
type RankingModule = typeof import('./ranking');
let shared: RankingChunk | undefined;
/** One chunk per page: a new online application reuses what the first one loaded. */
export const rankingChunk = (): RankingChunk => (shared ??= createRankingChunk());

/** Its root, built in a holder, put where its place was kept. */
function settle<W extends { root: HTMLElement }>(place: HTMLElement | undefined, widget: W): W { place!.replaceWith(widget.root); return widget; }
const holder = () => document.createElement('div');

/** RankingOverlay until its chunk arrives: the latest standings (or fault) asked for show on arrival; hiding drops them. */
export class LazyRankingOverlay extends LazyWidget<RankingModule, RankingOverlay> {
  constructor(host: HTMLElement, onAgain: () => void, chunk: RankingChunk = rankingChunk()) {
    super(chunk, [host], (module, [place]) => settle(place, new module.RankingOverlay(holder(), onAgain)));
  }
  render(ranking: readonly SeatPublic[], mySeatId: string): void { this.call(overlay => overlay.render(ranking, mySeatId)); }
  renderFault(detail: string): void { this.call(overlay => overlay.renderFault(detail)); }
  hide(): void { this.drop(overlay => overlay.hide()); }
}

/** EliminationCard until its chunk arrives: the latest card asked for shows on arrival; hiding drops it. Not showing until then. */
export class LazyEliminationCard extends LazyWidget<RankingModule, EliminationCard> {
  constructor(host: HTMLElement, onLeave: () => void, chunk: RankingChunk = rankingChunk()) {
    super(chunk, [host], (module, [place]) => settle(place, new module.EliminationCard(holder(), onLeave)));
  }
  show(rank: number | null): void { this.call(card => card.show(rank)); }
  get showing(): boolean { return this.widget?.showing ?? false; }
  hide(): void { this.drop(card => card.hide()); }
}
