import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BoardFeedListener, BoardFrame } from '../src/rendering/board-feed';
import type { Renderer3d } from '../src/rendering/three-mode/contract';
import type { DisplayCombatEvent } from '../src/presentation/combat-display';
import { hexCenter } from '../src/rendering3d/picking';

// The real renderer (mountRenderer3d): Smeech's re-leap after a kill. The rules keep him on his old hex until the landing tick
// and only then report the move, so a piece that followed its token alone stood still through the flight and glided over
// after the landing. With the rules' take-off marker it flies to the landing cell and lands on the landing tick.
describe('a rule-timed leap lands on the rules\' landing tick (mountRenderer3d)', () => {
  let three: typeof import('three'), mounted: Renderer3d | undefined, listener: BoardFeedListener;
  let callbacks: Map<number, FrameRequestCallback>, now: number, nextId: number;
  type Piece = { root: import('three').Object3D };
  const debug = () => (window as unknown as { __render3d: { pieces: Map<string, Piece> } }).__render3d;
  const grid = { rows: 8, columns: 7, radius: 34, origin: { x: 50, y: 50 } };
  const at = (col: number, row: number) => hexCenter({ col, row }, grid);
  const piece = (id: string, team: 'player' | 'enemy', col: number, row: number) => ({ id, definitionId: 'toy', team, starLevel: 2, x: at(col, row).x, y: at(col, row).z, alive: true, visible: true });
  const board = (smeech: [number, number]): BoardFrame => ({ rows: grid.rows, columns: grid.columns, hexRadius: grid.radius, origin: grid.origin, bench: [], dragging: null, fighting: true,
    pieces: [{ ...piece('s', 'player', ...smeech), definitionId: 'smeech' }, piece('f', 'enemy', 3, 1)] } as BoardFrame);
  async function flush() { for (let i = 0; i < 12; i++) await Promise.resolve(); }
  async function advance(ms = 16) { now += ms; const pending = [...callbacks.values()]; callbacks.clear(); pending.forEach(callback => callback(now)); await flush(); }
  beforeEach(async () => {
    vi.resetModules(); now = 0; nextId = 0; callbacks = new Map();
    vi.stubGlobal('window', { devicePixelRatio: 1 }); vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('location', { search: '?debug3d' });
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callbacks.set(++nextId, callback); return nextId; });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => callbacks.delete(id));
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('manifest.json')) return Response.json({ schemaVersion: 1, models: { toy: { path: 'toy.glb' }, smeech: { path: 'smeech.glb' } } });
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
    vi.doMock('../src/rendering/three-mode/asset-reader', () => ({ createAssetReader: () => ({
      readJson: async () => ({ version: 1, systems: {}, assets: {}, skills: {} }),
      readTexture: async () => new three.Texture(),
      readModel: async () => { const scene = new three.Group(); scene.add(new three.Mesh(new three.BoxGeometry(20, 40, 20), new three.MeshBasicMaterial()));
        return { scene, animations: ['idle', 'attack', 'spell', 'death'].map(name => new three.AnimationClip(name, 1, [])) }; },
      dispose() {},
    }) }));
    const renderer = await import('../src/rendering/three-mode/placeholder-renderer');
    renderer.useBoardFeed({ subscribe(next) { listener = next; return () => {}; }, controls: () => null as never });
    mounted = await renderer.mountRenderer3d({ clientWidth: 800, clientHeight: 600, append() {} } as unknown as HTMLElement, { assetBase: '/synthetic/' });
    listener.frame(board([3, 5])); await flush();
    for (let i = 0; i < 60; i++) await advance(16); // settled on its hex
  });
  afterEach(() => {
    mounted?.dispose(); mounted = undefined; vi.restoreAllMocks(); vi.unstubAllGlobals();
    vi.doUnmock('three'); vi.doUnmock('../src/rendering/three-mode/asset-reader'); vi.resetModules();
  });
  const marker = (tick: number, arrivalTick: number, marker = 'smeech-leap-again') =>
    ({ type: 'abilityMarker', tick, eventSeq: tick, unitId: 's', marker, arrivalTick, cell: { col: 3, row: 2 } }) as unknown as DisplayCombatEvent;
  const distance = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

  it('flies to the landing cell over the rules\' flight while its token stays on the old hex, lands on time and stays', async () => {
    const from = at(3, 5), to = at(3, 2), root = debug().pieces.get('s')!.root;
    expect(distance(root.position, from)).toBeLessThan(1);
    listener.events([marker(123, 129)]); // six ticks: 0.3 s
    for (let i = 0; i < 9; i++) await advance(16); // ~0.15 s: halfway, off the floor
    const halfway = distance(root.position, from) / distance(to, from);
    expect(halfway).toBeGreaterThan(0.35); expect(halfway).toBeLessThan(0.65);
    expect(root.position.y).toBeGreaterThan(5);
    for (let i = 0; i < 10; i++) await advance(16); // past 0.3 s: landed, though the token is still on the old hex
    expect(distance(root.position, to)).toBeLessThan(1); expect(root.position.y).toBeLessThan(1);
    // The landing's movement moves the token; the piece stays on the landing cell instead of gliding back with the tween.
    listener.frame(board([3, 4])); await advance(16); expect(distance(root.position, to)).toBeLessThan(1);
    listener.frame(board([3, 2])); for (let i = 0; i < 10; i++) await advance(16);
    expect(distance(root.position, to)).toBeLessThan(1);
  });
  it('lets go once its token has reached the landing cell: a later move is followed at once, not after the hold', async () => {
    const to = at(3, 2), next = at(4, 2), root = debug().pieces.get('s')!.root;
    listener.events([marker(123, 129)]);
    for (let i = 0; i < 20; i++) await advance(16); // landed
    listener.frame(board([3, 2])); await advance(16); // the token arrives: the leap lets go
    listener.frame(board([4, 2])); for (let i = 0; i < 8; i++) await advance(16); // ~0.13 s, well inside the 0.6 s hold
    expect(distance(root.position, to)).toBeGreaterThan(distance(next, to) * 0.5);
  });
  it('lets go after its hold when its token never comes, and follows the token again', async () => {
    const from = at(3, 5), to = at(3, 2), root = debug().pieces.get('s')!.root;
    listener.events([marker(123, 129)]);
    for (let i = 0; i < 20; i++) await advance(16); // landed at ~0.32 s; the token stays on the old hex
    for (let i = 0; i < 20; i++) await advance(16); // ~0.32 s after landing: still held
    expect(distance(root.position, to)).toBeLessThan(1);
    for (let i = 0; i < 40; i++) await advance(16); // past the 0.6 s hold: back with its token
    expect(distance(root.position, from)).toBeLessThan(distance(to, from) * 0.2);
  });
  it('without a marker the piece follows its token as before (no leap from other markers)', async () => {
    const from = at(3, 5), root = debug().pieces.get('s')!.root;
    listener.events([marker(123, 129, 'powder-monkey-sent')]);
    for (let i = 0; i < 19; i++) await advance(16);
    expect(distance(root.position, from)).toBeLessThan(1);
  });
});
