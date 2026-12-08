import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { BoardFeedListener, BoardFrame } from '../src/rendering/board-feed';
import type { Renderer3d } from '../src/rendering/three-mode/contract';
import type { DisplayCombatEvent } from '../src/presentation/combat-display';
import type { TimelineCue } from '../src/rendering/three-mode/vfx-ltk/timeline';
import type { createLtkRuntime } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { CRIT_ATTACK_HIT } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { syntheticSystem } from './vfx-ltk-synthetic';

// The real renderer (mountRenderer3d) wired to its attack crits (attack-crits.ts, 11-21): a ranged shot that crits shows it at
// its launch, whose packet lands ticks later, so the batch with its launch holds no crit packet. Its attack must still play
// as a crit (CRIT_ATTACK_HIT: the shared hit swapped for the crit flash). Synthetic champion and cues, not any champion's data.
describe('the 3D renderer plays a ranged shot that crits as a crit (mountRenderer3d)', () => {
  let three: typeof import('three'), mounted: Renderer3d | undefined, listener: BoardFeedListener;
  let callbacks: Map<number, FrameRequestCallback>, now: number, nextId: number;
  const debug = () => (window as unknown as { __render3d: { scene: import('three').Scene; ltk: ReturnType<typeof createLtkRuntime> } }).__render3d;
  const board: BoardFrame = { rows: 4, columns: 4, hexRadius: 34, origin: { x: 50, y: 50 }, bench: [], dragging: null, fighting: true, pieces: [
    { id: 'a', definitionId: 'toy', team: 'player', starLevel: 1, x: 150, y: 130, alive: true, visible: true },
    { id: 'b', definitionId: 'toy', team: 'enemy', starLevel: 1, x: 350, y: 130, alive: true, visible: true }] };
  async function flush() { for (let i = 0; i < 12; i++) await Promise.resolve(); }
  async function advance(ms = 16) { now += ms; const pending = [...callbacks.values()]; callbacks.clear(); pending.forEach(callback => callback(now)); await flush(); }
  beforeEach(async () => {
    vi.resetModules(); now = 0; nextId = 0; callbacks = new Map();
    vi.stubGlobal('window', { devicePixelRatio: 1 }); vi.spyOn(performance, 'now').mockReturnValue(0);
    vi.stubGlobal('location', { search: '?debug3d' });
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callbacks.set(++nextId, callback); return nextId; });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => callbacks.delete(id));
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('manifest.json')) return Response.json({ schemaVersion: 1, models: { toy: { path: 'toy.glb' } } });
      if (url.endsWith('precache.json')) return Response.json({ schemaVersion: 1, files: [] });
      if (url.endsWith('action-bindings.json')) return Response.json({ playback: {} });
      return new Response('', { status: 404 });
    }));
    vi.doMock('three', async original => ({ ...await original<typeof import('three')>(), WebGLRenderer: class {
      domElement = { className: '', style: {}, addEventListener() {}, removeEventListener() {}, remove() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) };
      setPixelRatio() {} setSize() {} render() {} clearDepth() {} dispose() {} forceContextLoss() {} initTexture() {} async compileAsync() {}
      getRenderTarget() { return null; } setRenderTarget() {}
    } }));
    three = await import('three');
    // The toy's attack: a shot, then the shared hit (the system a crit swaps for the crit flash).
    const shot: TimelineCue = { system: 'shot', action: 'attack', event: 'projectile', delay: 0, duration: .3, travelSeconds: .2 };
    const hit: TimelineCue = { system: CRIT_ATTACK_HIT.hit, action: 'attack', event: 'hit', delay: 0, duration: .5 };
    const ltkIndex = { version: 1, systems: { shot: 'shot.json', [CRIT_ATTACK_HIT.hit]: 'hit.json', [CRIT_ATTACK_HIT.crit]: 'crit.json' },
      assets: { 'synthetic.tex': 'texture.png' }, skills: { toy: [shot, hit] } };
    vi.doMock('../src/rendering/three-mode/asset-reader', () => ({ createAssetReader: () => ({
      readJson: async (url: string) => url.endsWith('/index.json') ? ltkIndex : syntheticSystem(),
      readTexture: async () => new three.Texture(),
      readModel: async () => { const scene = new three.Group(); scene.add(new three.Mesh(new three.BoxGeometry(20, 40, 20), new three.MeshBasicMaterial()));
        return { scene, animations: ['idle', 'attack', 'cast', 'death'].map(name => new three.AnimationClip(name, 1, [])) }; },
      dispose() {},
    }) }));
    const renderer = await import('../src/rendering/three-mode/placeholder-renderer');
    renderer.useBoardFeed({ subscribe(next) { listener = next; return () => {}; }, controls: () => null as never });
    mounted = await renderer.mountRenderer3d({ clientWidth: 800, clientHeight: 600, append() {} } as unknown as HTMLElement, { assetBase: '/synthetic/' });
    listener.frame({ ...board, fighting: false }); await flush(); await advance();
    await debug().ltk.warm('toy'); await flush(); listener.frame(board); await advance();
  });
  afterEach(() => {
    mounted?.dispose(); mounted = undefined; vi.restoreAllMocks(); vi.unstubAllGlobals();
    vi.doUnmock('three'); vi.doUnmock('../src/rendering/three-mode/asset-reader'); vi.resetModules();
  });
  // One shot leaving at tick 10, landing at tick 14 (its packet comes then, in a later batch).
  const shotEvents = (critical: boolean): DisplayCombatEvent[] => [
    { type: 'attack', tick: 10, eventSeq: 1, attackerId: 'a', targetId: 'b' },
    { type: 'attackLaunched', tick: 10, eventSeq: 2, attackerId: 'a', targetId: 'b', arrivalTick: 14, projectile: 'flight', critical },
  ] as unknown as DisplayCombatEvent[];
  async function systemsStarted(events: DisplayCombatEvent[]) {
    const play: MockInstance = vi.spyOn(debug().ltk, 'play');
    listener.events(events);
    const started = new Set<string>();
    for (let i = 0; i < 40; i++) { await advance(30); for (const o of debug().scene.children) if (o.name === 'ltk-vfx') started.add(o.userData.ltkSystem as string); }
    const attackPlays = play.mock.calls.filter(args => args[0] === 'toy' && args[3] === 'attack');
    return { started, attackPlays };
  }

  it('a shot whose launch crits plays the crit flash in place of the shared hit, with no crit packet in its batch', async () => {
    const { started, attackPlays } = await systemsStarted(shotEvents(true));
    expect(attackPlays).toHaveLength(1);
    expect((attackPlays[0]![4] as { crit?: boolean }).crit).toBe(true);
    expect(started.has('shot')).toBe(true);
    expect(started.has(CRIT_ATTACK_HIT.crit)).toBe(true);
    expect(started.has(CRIT_ATTACK_HIT.hit)).toBe(false);
  });
  it('a shot whose launch does not crit plays the shared hit', async () => {
    const { started, attackPlays } = await systemsStarted(shotEvents(false));
    expect(attackPlays).toHaveLength(1);
    expect((attackPlays[0]![4] as { crit?: boolean } | string | undefined)).not.toMatchObject({ crit: true });
    expect(started.has(CRIT_ATTACK_HIT.hit)).toBe(true);
    expect(started.has(CRIT_ATTACK_HIT.crit)).toBe(false);
  });
});
