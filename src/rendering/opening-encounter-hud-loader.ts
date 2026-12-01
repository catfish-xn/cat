import { createLazyChunk, LazyWidget, type LazyChunkOptions } from '../presentation/lazy-chunk';
import type { OpeningEncounterHud, OpeningHudInput } from './opening-encounter-hud';

/** sessionStorage key prefix of the intros already shown (once per match, across a reload of the same match). */
export const OPENING_INTRO_STORAGE = 'cat:opening-intro:';
/** Forgets every intro shown: the next match, even with the same seats, shows its intro again. */
export function forgetOpeningIntros(): void {
  try {
    const storage = window.sessionStorage;
    for (let index = storage.length - 1; index >= 0; index--) { const key = storage.key(index); if (key?.startsWith(OPENING_INTRO_STORAGE)) storage.removeItem(key); }
  } catch { /* storage unavailable */ }
}

/**
 * The opening encounter's banner, chip, card and toast are their own chunk (assets/ui/, 2D bundle budget 12-01),
 * prefetched once the first screen is idle. They are the earliest of the split panels (the first view of a match), so a
 * view with an encounter loads the chunk at once if the prefetch has not brought it yet.
 */
export function createOpeningHudChunk(options?: LazyChunkOptions) {
  return createLazyChunk(() => import('./opening-encounter-hud'), '本局奇遇', options);
}
export type OpeningHudChunk = ReturnType<typeof createOpeningHudChunk>;
let shared: OpeningHudChunk | undefined;
/** One chunk per page: a scene restart or a new online application reuses what the first one loaded. */
export const openingHudChunk = (): OpeningHudChunk => (shared ??= createOpeningHudChunk());

/**
 * OpeningEncounterHud until its chunk arrives. Its places: one in the frame (banner, chip and toast; the chip goes to
 * `chipHost`'s own place when there is one) and one in the page body (tooltip and card), so every part lands where it
 * always stood. A view with an encounter is kept (the latest) and shown on arrival, the intro card included; a view
 * without one, and hideAll, drop it, as nothing is shown yet. forgetMatch forgets the intros shown at once (the panel
 * has no match of its own yet). Until then debug() reads as nothing shown.
 */
export class LazyOpeningEncounterHud extends LazyWidget<typeof import('./opening-encounter-hud'), OpeningEncounterHud> {
  constructor(frame: HTMLElement, online = false, chipHost: HTMLElement | null = null, chunk: OpeningHudChunk = openingHudChunk()) {
    super(chunk, chipHost ? [frame, chipHost, document.body] : [frame, document.body], (module, places) => {
      const hud = new module.OpeningEncounterHud(frame, online, chipHost), [inFrame, chipPlace] = places, inBody = places.at(-1)!;
      if (chipHost) { inFrame!.replaceWith(hud.banner, hud.toast); chipPlace!.replaceWith(hud.chip); } else inFrame!.replaceWith(hud.banner, hud.chip, hud.toast);
      inBody.replaceWith(...(online ? [hud.tooltip, hud.card] : [hud.card]));
      return hud;
    });
  }
  update(input: OpeningHudInput): void {
    if (input.encounter) this.call(hud => hud.update(input)); else this.drop(hud => hud.update(input));
  }
  hideAll(): void { this.drop(hud => hud.hideAll()); }
  forgetMatch(): void { if (this.widget) this.widget.forgetMatch(); else forgetOpeningIntros(); }
  debug(): ReturnType<OpeningEncounterHud['debug']> {
    return this.widget ? this.widget.debug() : { banner: null, chip: null, card: null, toast: null };
  }
}
