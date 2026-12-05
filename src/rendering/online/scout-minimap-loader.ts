import { createLazyChunk, LazyWidget, type LazyChunkOptions } from '../../presentation/lazy-chunk';
import type { PlayerView } from './protocol';
import type { ScoutMinimap } from './scout-minimap';

/**
 * The scouting minimap is its own chunk (assets/ui/, 2D bundle budget 12-01): drawn only in a match, never on the lobby,
 * prefetched once the first screen is idle.
 */
export function createScoutMinimapChunk(options?: LazyChunkOptions) {
  return createLazyChunk(() => import('./scout-minimap'), '小地图', options);
}
export type ScoutMinimapChunk = ReturnType<typeof createScoutMinimapChunk>;
let shared: ScoutMinimapChunk | undefined;
/** One chunk per page: a new online application reuses what the first one loaded. */
export const scoutMinimapChunk = (): ScoutMinimapChunk => (shared ??= createScoutMinimapChunk());

/**
 * ScoutMinimap until its chunk arrives: the latest board drawn before then is drawn on arrival (the chunk loads at once
 * when one is asked for), and the map takes the latest hidden state; until then its place is an empty hidden element.
 */
export class LazyScoutMinimap extends LazyWidget<typeof import('./scout-minimap'), ScoutMinimap> {
  private hiddenNow = false;
  constructor(host: HTMLElement, onSelect: (seatId: string) => void, chunk: ScoutMinimapChunk = scoutMinimapChunk()) {
    super(chunk, [host], (module, [place]) => {
      const map = new module.ScoutMinimap(document.createElement('div'), onSelect);
      map.root.hidden = this.hiddenNow === true; place!.replaceWith(map.root); return map;
    });
  }
  render(view: PlayerView | null, viewing: string | null): void { this.call(map => map.render(view, viewing)); }
  get hidden(): boolean { return this.hiddenNow; }
  set hidden(value: boolean) { this.hiddenNow = value; if (this.widget) this.widget.root.hidden = value; }
}
