// 2D bundle split (11-19): the stats panel, the carousel panel and the G2-3 item tables load after the first screen.
// A failed request is retried with one notice line, a view drawn before a panel arrives is kept and drawn on arrival,
// and nothing rejects or blocks. Injected importers, timers and idle hooks stand in for the network.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLazyChunk, showChunkNotice } from '../src/presentation/lazy-chunk';

const flush = () => new Promise(resolve => setTimeout(resolve, 0));
function scheduler() {
  const timers: { callback: () => void; ms: number }[] = [], idles: (() => void)[] = [];
  return {
    timers, idles,
    options: { setTimer: (callback: () => void, ms: number) => { timers.push({ callback, ms }); }, idle: (callback: () => void) => { idles.push(callback); } },
    fire() { timers.splice(0).forEach(timer => timer.callback()); },
  };
}

describe('lazy UI chunks', () => {
  it('a failed request is retried after a delay and then succeeds; load() resolves once, never rejects', async () => {
    const clock = scheduler(), notices: [string, boolean][] = [];
    let calls = 0;
    const importChunk = vi.fn(async () => { calls++; if (calls <= 2) throw new Error('offline'); return { value: 42 }; });
    const chunk = createLazyChunk(importChunk, '统计面板', { ...clock.options, retryDelaysMs: [1000, 2000], notice: (label, waiting) => notices.push([label, waiting]) });
    const ready = vi.fn();
    chunk.onReady(ready);
    const loaded = chunk.load(), settled = vi.fn();
    void loaded.then(settled, settled);
    await flush();
    expect(chunk.failures).toBe(1); expect(clock.timers.map(timer => timer.ms)).toEqual([1000]);
    expect(notices).toEqual([['统计面板', true]]);
    clock.fire(); await flush();
    expect(chunk.failures).toBe(2); expect(clock.timers.map(timer => timer.ms)).toEqual([2000]);
    expect(settled).not.toHaveBeenCalled(); expect(chunk.peek()).toBeUndefined();
    clock.fire(); await flush();
    await expect(loaded).resolves.toEqual({ value: 42 });
    expect(chunk.peek()).toEqual({ value: 42 }); expect(ready).toHaveBeenCalledTimes(1);
    expect(notices.at(-1)).toEqual(['统计面板', false]);
    expect(importChunk).toHaveBeenCalledTimes(3);
    // Later loads reuse the module; a late listener is called at once.
    await chunk.load(); expect(importChunk).toHaveBeenCalledTimes(3);
    const late = vi.fn(); chunk.onReady(late); expect(late).toHaveBeenCalledTimes(1);
  });
  it('the last retry delay repeats until the chunk arrives', async () => {
    const clock = scheduler();
    let calls = 0;
    const chunk = createLazyChunk(async () => { if (++calls < 5) throw new Error('404'); return 'ok'; }, '选秀面板', { ...clock.options, retryDelaysMs: [10, 20], notice: () => {} });
    const loaded = chunk.load();
    for (let i = 0; i < 4; i++) { await flush(); clock.fire(); }
    await expect(loaded).resolves.toBe('ok');
    expect(chunk.failures).toBe(4);
  });
  it('prefetch waits for the page to be idle and then loads once; a load before that does not start a second request', async () => {
    const clock = scheduler(), importChunk = vi.fn(async () => 'module');
    const chunk = createLazyChunk(importChunk, '物品名表', { ...clock.options, notice: () => {} });
    chunk.prefetch();
    expect(importChunk).not.toHaveBeenCalled(); expect(clock.idles).toHaveLength(1);
    await chunk.load(); expect(importChunk).toHaveBeenCalledTimes(1);
    clock.idles[0]!(); await flush();
    expect(importChunk).toHaveBeenCalledTimes(1);
  });
});

describe('the retry notice', () => {
  afterEach(() => { vi.unstubAllGlobals(); showChunkNotice('统计面板', false); showChunkNotice('选秀面板', false); });
  it('one line names every chunk still waiting for a retry and goes once all arrived', () => {
    const nodes = new Map<string, { id: string; textContent: string; style: { cssText: string }; dataset: Record<string, string>; setAttribute(): void; remove(): void }>();
    vi.stubGlobal('document', {
      getElementById: (id: string) => nodes.get(id) ?? null,
      createElement: () => { const node = { id: '', textContent: '', style: { cssText: '' }, dataset: {}, setAttribute() {}, remove: () => nodes.delete(node.id) }; return node; },
      body: { append: (node: { id: string }) => nodes.set(node.id, node as never) },
    });
    showChunkNotice('统计面板', true);
    expect(nodes.get('ui-chunk-notice')?.textContent).toBe('统计面板加载失败，正在重试…');
    showChunkNotice('选秀面板', true);
    expect(nodes.get('ui-chunk-notice')?.textContent).toBe('统计面板、选秀面板加载失败，正在重试…');
    showChunkNotice('统计面板', false);
    expect(nodes.get('ui-chunk-notice')?.textContent).toBe('选秀面板加载失败，正在重试…');
    showChunkNotice('选秀面板', false);
    expect(nodes.has('ui-chunk-notice')).toBe(false);
  });
});

// A chunk the test releases by hand, with a stand-in module.
function heldChunk<T>() {
  let release: ((module: T) => void) | undefined; const listeners: ((module: T) => void)[] = [];
  let module: T | undefined; const loads = vi.fn(), prefetches = vi.fn();
  const pending = new Promise<T>(resolve => { release = resolve; });
  return {
    chunk: { peek: () => module, load: () => { loads(); return pending; }, prefetch: prefetches, failures: 0,
      onReady: (listener: (module: T) => void) => { if (module) listener(module); else listeners.push(listener); return () => { listeners.splice(listeners.indexOf(listener), 1); }; } },
    loads, prefetches,
    arrive(value: T) { module = value; release!(value); for (const listener of listeners.splice(0)) listener(value); },
  };
}
function fakeDom() {
  const made: { className: string; textContent: string; dataset: Record<string, string>; removed: boolean; remove(): void }[] = [];
  vi.stubGlobal('document', { createElement: () => { const node = { className: '', textContent: '', dataset: {}, removed: false, remove() { node.removed = true; } }; made.push(node); return node; } });
  const host = { appended: [] as unknown[], append(node: unknown) { this.appended.push(node); } };
  return { made, host };
}

describe('the stats panel before and after its chunk', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('prefetches, keeps the latest view with one loading line, and renders it on arrival; later views go straight through', async () => {
    const { lazyStatsPanel, STATS_LOADING_TEXT } = await import('../src/stats/stats-panel-loader');
    const { made, host } = fakeDom(), held = heldChunk<{ createStatsPanel: () => { render: (view: unknown) => void; dispose: () => void } }>();
    const panel = lazyStatsPanel(host as never, () => {}, held.chunk as never);
    expect(held.prefetches).toHaveBeenCalledTimes(1);
    panel.render({ stats: null, runId: 'a' } as never); panel.render({ stats: null, runId: 'b' } as never);
    expect(made.filter(node => node.textContent === STATS_LOADING_TEXT)).toHaveLength(1);
    expect(held.loads).toHaveBeenCalled();
    const rendered: unknown[] = [];
    held.arrive({ createStatsPanel: () => ({ render: view => rendered.push(view), dispose() {} }) });
    expect(rendered).toEqual([{ stats: null, runId: 'b' }]);
    expect(made[0]!.removed).toBe(true);
    panel.render({ stats: null, runId: 'c' } as never);
    expect(rendered).toEqual([{ stats: null, runId: 'b' }, { stats: null, runId: 'c' }]);
  });
  it('a panel disposed before its chunk arrives never builds', async () => {
    const { lazyStatsPanel } = await import('../src/stats/stats-panel-loader');
    const { host } = fakeDom(), held = heldChunk<{ createStatsPanel: () => never }>(), create = vi.fn();
    const panel = lazyStatsPanel(host as never, () => {}, held.chunk as never);
    panel.dispose(); held.arrive({ createStatsPanel: create as never });
    expect(create).not.toHaveBeenCalled();
  });
});

describe('the carousel panel before and after its chunk', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('reads as closed with a loading line until it arrives, then draws the latest view and asks the client to resync', async () => {
    const { LazyCarouselPanel, CAROUSEL_LOADING_TEXT } = await import('../src/rendering/online/carousel-panel-loader');
    const { made, host } = fakeDom(), held = heldChunk<{ CarouselPanel: new (...args: unknown[]) => unknown }>(), loaded = vi.fn();
    const panel = new LazyCarouselPanel(host as never, () => {}, () => {}, loaded, held.chunk as never);
    expect(held.prefetches).toHaveBeenCalledTimes(1);
    const view = { id: 'c1' };
    panel.render(view as never, [], 'me', 5); panel.drawnIn3d = true;
    expect(panel.showing).toBeNull(); expect(panel.pickSlot(2)).toBe(false); expect(panel.elapsedNow()).toBeNull();
    expect(made.filter(node => node.textContent === CAROUSEL_LOADING_TEXT)).toHaveLength(1); expect(held.loads).toHaveBeenCalled();
    const calls: unknown[][] = [];
    class Panel { showing = 'carousel'; drawn = false; set drawnIn3d(on: boolean) { this.drawn = on; } render(...args: unknown[]) { calls.push(args); } pickSlot() { return true; } }
    held.arrive({ CarouselPanel: Panel as never });
    expect(calls).toEqual([[view, [], 'me', 5]]); expect(loaded).toHaveBeenCalledTimes(1);
    expect(panel.showing).toBe('carousel'); expect(panel.pickSlot(2)).toBe(true); expect(made[0]!.removed).toBe(true);
  });
  it('a carousel that ended before the chunk arrived is not drawn', async () => {
    const { LazyCarouselPanel } = await import('../src/rendering/online/carousel-panel-loader');
    const { host } = fakeDom(), held = heldChunk<{ CarouselPanel: new (...args: unknown[]) => unknown }>();
    const panel = new LazyCarouselPanel(host as never, () => {}, () => {}, () => {}, held.chunk as never);
    panel.render({ id: 'c1' } as never, [], 'me', 5); panel.hide();
    const render = vi.fn();
    held.arrive({ CarouselPanel: class { render = render; set drawnIn3d(_on: boolean) {} } as never });
    expect(render).not.toHaveBeenCalled();
  });
});

describe('G2-3 item names before and after their chunk', () => {
  afterEach(() => { vi.doUnmock('../src/presentation/s13-g23-items'); vi.resetModules(); });
  it('a content name and no icon until the tables arrive, then the client name and icon, with one change call', async () => {
    vi.resetModules();
    let release: (() => void) | undefined;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const real = await vi.importActual<typeof import('../src/presentation/s13-g23-items')>('../src/presentation/s13-g23-items');
    vi.doMock('../src/presentation/s13-g23-items', async () => { await gate; return real; });
    const display = await import('../src/presentation/g23-display');
    const { ITEM_DEFINITIONS } = await import('../src/simulation/content/g2-3-item-registry');
    const radiant = Object.entries(ITEM_DEFINITIONS).find(([, item]) => item.apiName === 'TFT5_Item_TrapClawRadiant');
    expect(radiant, 'a radiant content item').toBeDefined();
    const [id, definition] = radiant!;
    const changed = vi.fn(); display.onG23ItemsChanged(changed);
    expect(display.g23ItemsReady()).toBe(false);
    expect(display.itemDisplayName(id)).toBe(definition.name);
    expect(display.g23IconUrl('item', id)).toBeNull();
    const loaded = display.loadG23Items();
    release!(); await loaded;
    expect(display.g23ItemsReady()).toBe(true); expect(changed).toHaveBeenCalledTimes(1);
    expect(display.itemDisplayName(id)).toBe('意志破坏者');
    expect(display.g23IconUrl('item', id)).toMatch(/assets\/s13\/g23\/items\/tft5_item_trapclawradiant\.png$/);
  });
});

describe('the online battle stats before and after their chunk (2D bundle budget 11-28)', () => {
  afterEach(() => vi.unstubAllGlobals());
  type Place = { hidden: boolean; removed: boolean; replacedWith?: unknown; remove(): void; replaceWith(node: unknown): void };
  function placeDom() {
    const places: Place[] = [];
    vi.stubGlobal('document', { createElement: () => {
      const holder: { firstElementChild: unknown; append(node: unknown): void } & Partial<Place> = { firstElementChild: null, append(node) { this.firstElementChild = node; } };
      const place: Place = Object.assign(holder, { hidden: false, removed: false, remove() { place.removed = true; }, replaceWith(node: unknown) { place.replacedWith = node; } }) as never;
      places.push(place); return place;
    } });
    const host = { appended: [] as unknown[], append(node: unknown) { this.appended.push(node); } };
    return { places, host };
  }
  it('keeps a hidden place in the column, reads null, and shows only the latest call once the panel arrives, where the place was', async () => {
    const { LazyBattleSummary } = await import('../src/rendering/online/battle-summary-loader');
    const { places, host } = placeDom();
    type Panel = { live: (battle: unknown, round: string) => void; show: (last: unknown, visible: boolean) => void; debug: () => unknown; dispose: () => void };
    const held = heldChunk<{ BattleSummaryPanel: new (host: { append(node: unknown): void }) => Panel }>();
    const summary = new LazyBattleSummary(host as never, held.chunk as never);
    expect(held.prefetches).toHaveBeenCalledTimes(1);
    expect(host.appended).toEqual([places[0]]); expect(places[0]!.hidden).toBe(true);
    expect(summary.debug()).toBeNull();
    summary.live({ played: 1 } as never, '2-1'); summary.show(null, false);
    expect(held.loads).toHaveBeenCalled();
    const calls: unknown[][] = [], root = { id: 'battle-summary' };
    held.arrive({ BattleSummaryPanel: class { constructor(holder: { append(node: unknown): void }) { holder.append(root); }
      live(...args: unknown[]) { calls.push(['live', ...args]); } show(...args: unknown[]) { calls.push(['show', ...args]); }
      debug() { return { shown: true }; } dispose() { calls.push(['dispose']); } } });
    expect(calls).toEqual([['show', null, false]]);
    expect(places[0]!.replacedWith).toBe(root);
    summary.live({ played: 2 } as never, '2-1');
    expect(calls).toEqual([['show', null, false], ['live', { played: 2 }, '2-1']]);
    expect(summary.debug()).toEqual({ shown: true });
    summary.dispose(); expect(calls.at(-1)).toEqual(['dispose']);
  });
  it('a summary disposed before its chunk arrives never builds and leaves no place behind', async () => {
    const { LazyBattleSummary } = await import('../src/rendering/online/battle-summary-loader');
    const { places, host } = placeDom(), held = heldChunk<{ BattleSummaryPanel: never }>(), build = vi.fn();
    const summary = new LazyBattleSummary(host as never, held.chunk as never);
    summary.dispose(); held.arrive({ BattleSummaryPanel: build as never });
    expect(build).not.toHaveBeenCalled(); expect(places[0]!.removed).toBe(true);
  });
});

describe('the help dialog chunk (2D bundle budget 11-28)', () => {
  it('loads the help dialog module on demand, once per page', async () => {
    const { createHelpPanelChunk, helpPanelChunk } = await import('../src/presentation/help-panel-loader');
    const module = await createHelpPanelChunk().load();
    expect(typeof module.HelpPanel).toBe('function');
    expect(helpPanelChunk()).toBe(helpPanelChunk());
  });
});

describe('the help button (2D bundle budget 11-28)', () => {
  it('first click loads the dialog and opens it; a later click opens the same dialog at once; one arriving after the scene closed builds nothing', async () => {
    const { openHelpOnDemand } = await import('../src/presentation/help-panel-loader');
    let made = 0; const shown: number[] = [];
    class HelpPanel { readonly id = ++made; show() { shown.push(this.id); } }
    const held = heldChunk<{ HelpPanel: typeof HelpPanel }>(), slot = { help: null as never };
    openHelpOnDemand(slot, () => true, held.chunk as never);
    expect(held.loads).toHaveBeenCalledTimes(1); expect(shown).toEqual([]);
    held.arrive({ HelpPanel }); await flush();
    expect(made).toBe(1); expect(shown).toEqual([1]);
    held.loads.mockClear();
    openHelpOnDemand(slot, () => true, held.chunk as never);
    expect(shown).toEqual([1, 1]); expect(held.loads).not.toHaveBeenCalled(); expect(made).toBe(1);
    // The scene closed before the chunk arrived: nothing is built or shown.
    const late = heldChunk<{ HelpPanel: typeof HelpPanel }>(), slot2 = { help: null as never };
    let alive = true;
    openHelpOnDemand(slot2, () => alive, late.chunk as never);
    alive = false; late.arrive({ HelpPanel }); await flush();
    expect(made).toBe(1); expect(slot2.help).toBeNull();
  });
  it('the board scene prefetches the help chunk on creation and wires its help button through openHelpOnDemand', async () => {
    const { readFileSync } = await import('node:fs');
    const scene = readFileSync(new URL('../src/rendering/BoardScene.ts', import.meta.url), 'utf8');
    expect(scene).toMatch(/const helpChunk = helpPanelChunk\(\); helpChunk\.prefetch\(\);/);
    expect(scene).toMatch(/help: \(\) => openHelpOnDemand\(helpSlot, \(\) => !!this\.strategyPanel, helpChunk\)/);
  });
});

// 2D bundle budget 12-01: panels shown only at certain moments stand in for themselves until their chunk arrives.
type Place = { hidden: boolean; removed: boolean; replacedWith?: unknown[]; firstElementChild: unknown; remove(): void; replaceWith(...nodes: unknown[]): void; append(node: unknown): void };
function stubPlaces() {
  const made: Place[] = [];
  vi.stubGlobal('document', { createElement: () => {
    const node: Place = { hidden: false, removed: false, firstElementChild: null, remove() { node.removed = true; },
      replaceWith(...nodes: unknown[]) { node.replacedWith = nodes; }, append(child: unknown) { node.firstElementChild ??= child; } };
    made.push(node); return node;
  } });
  const host = () => ({ appended: [] as unknown[], append(node: unknown) { this.appended.push(node); } });
  return { made, host };
}

describe('the battle outcome before and after its chunk (2D bundle budget 12-01)', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
  type Outcome = { showResult: (...args: unknown[]) => void; hit: (...args: unknown[]) => void; debug: () => unknown; clear: () => void; dispose: () => void };
  const outcomeModule = (calls: unknown[][], banner: unknown) => ({ BattleOutcome: class {
    constructor(holder: { append(node: unknown): void }) { holder.append(banner); }
    showResult(...args: unknown[]) { calls.push(['showResult', ...args]); } hit(...args: unknown[]) { calls.push(['hit', ...args]); }
    debug() { return { banner: '胜利' }; } clear() { calls.push(['clear']); } dispose() { calls.push(['dispose']); } } as unknown as new (frame: unknown) => Outcome });
  it('keeps a hidden place in the frame, reads as never shown, and shows only the latest banner once it arrives, where the place was', async () => {
    const { LazyBattleOutcome } = await import('../src/rendering/online/battle-outcome-loader');
    const { made, host } = stubPlaces(), frame = host(), held = heldChunk<{ BattleOutcome: new (frame: unknown) => Outcome }>();
    const outcome = new LazyBattleOutcome(frame as never, held.chunk as never);
    expect(held.prefetches).toHaveBeenCalledTimes(1);
    expect(frame.appended).toEqual([made[0]]); expect(made[0]!.hidden).toBe(true);
    expect(outcome.debug()).toEqual({ banner: null, last: null, flying: 0 });
    outcome.showResult('enemyWin', 'A'); outcome.showResult('playerWin', 'B');
    expect(held.loads).toHaveBeenCalled();
    const calls: unknown[][] = [], banner = { id: 'battle-outcome' };
    held.arrive(outcomeModule(calls, banner));
    expect(calls).toEqual([['showResult', 'playerWin', 'B']]);
    expect(made[0]!.replacedWith).toEqual([banner]);
    const onDone = () => undefined;
    outcome.hit('source' as never, 'target' as never, 3, 5, onDone);
    expect(calls.at(-1)).toEqual(['hit', 'source', 'target', 3, 5, onDone]);
    expect(outcome.debug()).toEqual({ banner: '胜利' });
    outcome.dispose(); expect(calls.at(-1)).toEqual(['dispose']);
  });
  it('a hit before the chunk arrives draws nothing and still runs onDone when the hit would have ended, loading the chunk', async () => {
    vi.useFakeTimers();
    const { LazyBattleOutcome, hitDuration } = await import('../src/rendering/online/battle-outcome-loader');
    const { host } = stubPlaces(), held = heldChunk<{ BattleOutcome: new (frame: unknown) => Outcome }>();
    const outcome = new LazyBattleOutcome(host() as never, held.chunk as never), done = vi.fn();
    outcome.hit({} as never, {} as never, 4, 7, done);
    expect(held.loads).toHaveBeenCalled();
    vi.advanceTimersByTime(hitDuration(4) - 1); expect(done).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1); expect(done).toHaveBeenCalledTimes(1);
    // The chunk arriving later does not play that hit again.
    const calls: unknown[][] = []; held.arrive(outcomeModule(calls, {}));
    expect(calls).toEqual([]);
    expect(hitDuration(1)).toBe(620); expect(hitDuration(4)).toBe(620 + 3 * 90); expect(hitDuration(20)).toBe(620 + 7 * 90);
  });
  it('clearing before the chunk arrives drops the kept banner; disposing before it arrives never builds and leaves no place', async () => {
    const { LazyBattleOutcome } = await import('../src/rendering/online/battle-outcome-loader');
    const { made, host } = stubPlaces(), held = heldChunk<{ BattleOutcome: new (frame: unknown) => Outcome }>();
    const outcome = new LazyBattleOutcome(host() as never, held.chunk as never);
    outcome.showResult('draw', null); outcome.clear();
    const calls: unknown[][] = []; held.arrive(outcomeModule(calls, {}));
    expect(calls).toEqual([]);
    const later = heldChunk<{ BattleOutcome: new (frame: unknown) => Outcome }>(), build = vi.fn();
    const gone = new LazyBattleOutcome(host() as never, later.chunk as never);
    gone.dispose(); later.arrive({ BattleOutcome: build as never });
    expect(build).not.toHaveBeenCalled(); expect(made.at(-1)!.removed).toBe(true);
  });
  it('loads the battle outcome module on demand, once per page', async () => {
    const { createBattleOutcomeChunk, battleOutcomeChunk } = await import('../src/rendering/online/battle-outcome-loader');
    expect(typeof (await createBattleOutcomeChunk().load()).BattleOutcome).toBe('function');
    expect(battleOutcomeChunk()).toBe(battleOutcomeChunk());
  });
});

describe('the final standings and the placement card before and after their chunk (2D bundle budget 12-01)', () => {
  afterEach(() => vi.unstubAllGlobals());
  type Shown = { root: unknown; showing?: boolean };
  const rankingModule = (calls: unknown[][]) => {
    const widget = (name: string) => class {
      root = { id: name }; showing = false;
      constructor(holder: { append(node: unknown): void }, readonly done: () => void) { holder.append(this.root); }
      render(...args: unknown[]) { calls.push([name, 'render', ...args]); } renderFault(...args: unknown[]) { calls.push([name, 'renderFault', ...args]); }
      show(...args: unknown[]) { this.showing = true; calls.push([name, 'show', ...args]); } hide() { this.showing = false; calls.push([name, 'hide']); }
      dispose() { calls.push([name, 'dispose']); }
    };
    return { RankingOverlay: widget('ranking'), EliminationCard: widget('elimination') } as unknown as { RankingOverlay: new (...args: unknown[]) => Shown; EliminationCard: new (...args: unknown[]) => Shown };
  };
  it('keeps a hidden place for each, shows only the latest call once they arrive, where the places were, and loads at once when asked', async () => {
    const { LazyRankingOverlay, LazyEliminationCard } = await import('../src/rendering/online/ranking-loader');
    const { made, host } = stubPlaces(), body = host(), held = heldChunk<ReturnType<typeof rankingModule>>(), again = vi.fn();
    const ranking = new LazyRankingOverlay(body as never, again, held.chunk as never), card = new LazyEliminationCard(body as never, again, held.chunk as never);
    expect(held.prefetches).toHaveBeenCalledTimes(2);
    expect(body.appended).toEqual([made[0], made[1]]); expect(made.slice(0, 2).every(place => place.hidden)).toBe(true);
    expect(card.showing).toBe(false); expect(held.loads).not.toHaveBeenCalled();
    card.show(6); card.show(5); ranking.renderFault('stuck'); ranking.render([{ seatId: 'me' }] as never, 'me');
    expect(held.loads).toHaveBeenCalled();
    const calls: unknown[][] = []; held.arrive(rankingModule(calls));
    expect(calls).toEqual([['ranking', 'render', [{ seatId: 'me' }], 'me'], ['elimination', 'show', 5]]);
    expect(made[0]!.replacedWith).toEqual([{ id: 'ranking' }]); expect(made[1]!.replacedWith).toEqual([{ id: 'elimination' }]);
    expect(card.showing).toBe(true);
    card.hide(); expect(card.showing).toBe(false); expect(calls.at(-1)).toEqual(['elimination', 'hide']);
    ranking.dispose(); card.dispose(); expect(calls.slice(-2)).toEqual([['ranking', 'dispose'], ['elimination', 'dispose']]);
  });
  it('hiding before the chunk arrives drops the kept call; disposing first never builds and leaves no place', async () => {
    const { LazyRankingOverlay, LazyEliminationCard } = await import('../src/rendering/online/ranking-loader');
    const { made, host } = stubPlaces(), held = heldChunk<ReturnType<typeof rankingModule>>();
    const ranking = new LazyRankingOverlay(host() as never, () => undefined, held.chunk as never), card = new LazyEliminationCard(host() as never, () => undefined, held.chunk as never);
    ranking.render([] as never, 'me'); ranking.hide(); card.show(3); card.dispose();
    const calls: unknown[][] = []; held.arrive(rankingModule(calls));
    expect(calls).toEqual([]); expect(made[1]!.removed).toBe(true); expect(made[1]!.replacedWith).toBeUndefined();
  });
  it('loads the ranking module on demand, once per page', async () => {
    const { createRankingChunk, rankingChunk } = await import('../src/rendering/online/ranking-loader');
    const module = await createRankingChunk().load();
    expect([typeof module.RankingOverlay, typeof module.EliminationCard]).toEqual(['function', 'function']);
    expect(rankingChunk()).toBe(rankingChunk());
  });
});

describe('the scouting minimap before and after its chunk (2D bundle budget 12-01)', () => {
  afterEach(() => vi.unstubAllGlobals());
  type Map = { root: { hidden: boolean }; render: (...args: unknown[]) => void; dispose: () => void };
  const minimapModule = (calls: unknown[][], made: { onSelect?: unknown }) => ({ ScoutMinimap: class {
    root = { hidden: false };
    constructor(_holder: unknown, onSelect: unknown) { made.onSelect = onSelect; }
    render(...args: unknown[]) { calls.push(['render', ...args]); } dispose() { calls.push(['dispose']); } } as unknown as new (...args: unknown[]) => Map });
  it('keeps a hidden place, draws only the latest board once it arrives with the latest hidden state, where the place was', async () => {
    const { LazyScoutMinimap } = await import('../src/rendering/online/scout-minimap-loader');
    const { made, host } = stubPlaces(), app = host(), held = heldChunk<ReturnType<typeof minimapModule>>(), onSelect = vi.fn();
    const map = new LazyScoutMinimap(app as never, onSelect, held.chunk as never);
    expect(held.prefetches).toHaveBeenCalledTimes(1);
    expect(app.appended).toEqual([made[0]]); expect(made[0]!.hidden).toBe(true);
    map.hidden = true; expect(held.loads).not.toHaveBeenCalled();
    map.render({ seats: [1] } as never, null); map.render({ seats: [2] } as never, 's2'); map.hidden = false;
    expect(held.loads).toHaveBeenCalled();
    const calls: unknown[][] = [], built: { onSelect?: unknown } = {};
    held.arrive(minimapModule(calls, built));
    expect(calls).toEqual([['render', { seats: [2] }, 's2']]); expect(built.onSelect).toBe(onSelect);
    const root = (made[0]!.replacedWith as { hidden: boolean }[])[0]!;
    expect(root.hidden).toBe(false);
    map.hidden = true; expect(root.hidden).toBe(true); expect(map.hidden).toBe(true);
    map.render(null, null); expect(calls.at(-1)).toEqual(['render', null, null]);
    map.dispose(); expect(calls.at(-1)).toEqual(['dispose']);
  });
  it('a map hidden before its chunk arrives is built hidden; one disposed first never builds and leaves no place', async () => {
    const { LazyScoutMinimap } = await import('../src/rendering/online/scout-minimap-loader');
    const { made, host } = stubPlaces(), held = heldChunk<ReturnType<typeof minimapModule>>();
    const map = new LazyScoutMinimap(host() as never, () => undefined, held.chunk as never);
    map.render(null, null); map.hidden = true;
    const gone = new LazyScoutMinimap(host() as never, () => undefined, held.chunk as never); gone.dispose();
    const calls: unknown[][] = []; held.arrive(minimapModule(calls, {}));
    expect((made[0]!.replacedWith as { hidden: boolean }[])[0]!.hidden).toBe(true);
    expect(calls).toEqual([['render', null, null]]); expect(made[1]!.removed).toBe(true); expect(made[1]!.replacedWith).toBeUndefined();
  });
  it('loads the minimap module on demand, once per page', async () => {
    const { createScoutMinimapChunk, scoutMinimapChunk } = await import('../src/rendering/online/scout-minimap-loader');
    expect(typeof (await createScoutMinimapChunk().load()).ScoutMinimap).toBe('function');
    expect(scoutMinimapChunk()).toBe(scoutMinimapChunk());
  });
});

describe('the opening encounter HUD before and after its chunk (2D bundle budget 12-01)', () => {
  afterEach(() => vi.unstubAllGlobals());
  type Hud = { banner: unknown; chip: unknown; toast: unknown; card: unknown; tooltip: unknown; update: (input: unknown) => void; hideAll: () => void;
    forgetMatch: () => void; debug: () => unknown; dispose: () => void };
  const hudModule = (calls: unknown[][]) => ({ OpeningEncounterHud: class {
    banner = 'banner'; chip = 'chip'; toast = 'toast'; card = 'card'; tooltip = 'tooltip';
    constructor(...args: unknown[]) { calls.push(['new', ...args.slice(1)]); }
    update(input: unknown) { calls.push(['update', input]); } hideAll() { calls.push(['hideAll']); } forgetMatch() { calls.push(['forgetMatch']); }
    debug() { return { banner: 'shown' }; } dispose() { calls.push(['dispose']); } } as unknown as new (...args: unknown[]) => Hud });
  const view = (round: number) => ({ encounter: { encounterId: 'e' }, matchKey: 'm', round });
  function stubBody() {
    const places = stubPlaces(), body = places.host();
    vi.stubGlobal('document', { ...(globalThis as unknown as { document: object }).document, body });
    return { ...places, body };
  }
  it('online: keeps places in the frame, the stage slot and the page; a view with an encounter loads at once and only the latest shows on arrival', async () => {
    const { LazyOpeningEncounterHud } = await import('../src/rendering/opening-encounter-hud-loader');
    const { made, host, body } = stubBody(), frame = host(), slot = host(), held = heldChunk<ReturnType<typeof hudModule>>();
    const hud = new LazyOpeningEncounterHud(frame as never, true, slot as never, held.chunk as never);
    expect(held.prefetches).toHaveBeenCalledTimes(1);
    expect([frame.appended, slot.appended, body.appended]).toEqual([[made[0]], [made[1]], [made[2]]]);
    expect(made.slice(0, 3).every(place => place.hidden)).toBe(true);
    expect(hud.debug()).toEqual({ banner: null, chip: null, card: null, toast: null });
    hud.update(view(1) as never);
    expect(held.loads).toHaveBeenCalledTimes(1); // at once, not on the idle prefetch
    hud.update(view(2) as never);
    const calls: unknown[][] = []; held.arrive(hudModule(calls));
    expect(calls).toEqual([['new', true, slot], ['update', view(2)]]);
    expect([made[0]!.replacedWith, made[1]!.replacedWith, made[2]!.replacedWith]).toEqual([['banner', 'toast'], ['chip'], ['tooltip', 'card']]);
    expect(hud.debug()).toEqual({ banner: 'shown' });
    hud.update({ encounter: null, matchKey: 'm', round: 3 } as never); hud.hideAll(); hud.forgetMatch();
    expect(calls.slice(2)).toEqual([['update', { encounter: null, matchKey: 'm', round: 3 }], ['hideAll'], ['forgetMatch']]);
    hud.dispose(); expect(calls.at(-1)).toEqual(['dispose']);
  });
  it('solo: banner, chip and toast in the frame, the card in the page', async () => {
    const { LazyOpeningEncounterHud } = await import('../src/rendering/opening-encounter-hud-loader');
    const { made, host } = stubBody(), held = heldChunk<ReturnType<typeof hudModule>>();
    new LazyOpeningEncounterHud(host() as never, false, null, held.chunk as never);
    const calls: unknown[][] = []; held.arrive(hudModule(calls));
    expect(calls).toEqual([['new', false, null]]);
    expect([made[0]!.replacedWith, made[1]!.replacedWith]).toEqual([['banner', 'chip', 'toast'], ['card']]);
  });
  it('a view without an encounter and hideAll drop the kept view without loading; forgetMatch forgets the intros shown at once', async () => {
    const { LazyOpeningEncounterHud } = await import('../src/rendering/opening-encounter-hud-loader');
    const { host } = stubBody(), held = heldChunk<ReturnType<typeof hudModule>>();
    const stored = new Map([['cat:opening-intro:m|e', '1'], ['other', 'x']]);
    vi.stubGlobal('window', { sessionStorage: { get length() { return stored.size; }, key: (index: number) => [...stored.keys()][index] ?? null,
      removeItem: (key: string) => { stored.delete(key); } } });
    const hud = new LazyOpeningEncounterHud(host() as never, false, null, held.chunk as never);
    hud.update({ encounter: null, matchKey: 'm', round: 1 } as never); hud.hideAll(); hud.forgetMatch();
    expect(held.loads).not.toHaveBeenCalled();
    expect([...stored.keys()]).toEqual(['other']);
    hud.update(view(1) as never); hud.hideAll(); hud.update(view(4) as never);
    const calls: unknown[][] = []; held.arrive(hudModule(calls));
    expect(calls).toEqual([['new', false, null], ['update', view(4)]]);
    const later = heldChunk<ReturnType<typeof hudModule>>(), gone = new LazyOpeningEncounterHud(host() as never, false, null, later.chunk as never);
    gone.update(view(1) as never); gone.dispose();
    const none: unknown[][] = []; later.arrive(hudModule(none));
    expect(none).toEqual([]);
  });
  it('the solo board scene and the online application build the stand-ins, not the panels', async () => {
    const { readFileSync } = await import('node:fs');
    const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
    expect(read('../src/rendering/BoardScene.ts')).toMatch(/this\.soloOpening = client \? null : new LazyOpeningEncounterHud\(boardFrame\);/);
    const online = read('../src/rendering/online/online-application.ts');
    for (const made of [/new LazyScoutMinimap\(app,/, /new LazyRankingOverlay\(document\.body,/, /new LazyBattleOutcome\(frame\)/, /new LazyEliminationCard\(document\.body,/,
      /new LazyOpeningEncounterHud\(frame, true, this\.sidebar\.encounterSlot\)/]) expect(online).toMatch(made);
    expect(online).not.toMatch(/from '\.\/(?:battle-outcome|ranking|scout-minimap)'|from '\.\.\/opening-encounter-hud'/);
  });
  it('loads the opening encounter HUD module on demand, once per page', async () => {
    const { createOpeningHudChunk, openingHudChunk } = await import('../src/rendering/opening-encounter-hud-loader');
    expect(typeof (await createOpeningHudChunk().load()).OpeningEncounterHud).toBe('function');
    expect(openingHudChunk()).toBe(openingHudChunk());
  });
});
