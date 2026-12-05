// Sett's grab on an enemy beside him through the real mountRenderer3d: built on the harness of rendering3d-jinx-rocket-facing.test.ts
// (only the GPU/DOM and asset I/O substituted; the LTK runtime's play is observed). Synthetic board and events.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PerspectiveCamera, Scene } from 'three';
import type { BoardControls, BoardFeedListener, BoardFrame, BoardPiece } from '../src/rendering/board-feed';
import type { Renderer3d } from '../src/rendering/three-mode/contract';
import type { ModelLease } from '../src/rendering3d';
import type { DisplayCombatEvent } from '../src/presentation/combat-display';
import type { MockInstance } from 'vitest';
import { SETT_YANK } from '../src/rendering/three-mode/cast-lunge';
import { SETT_SLAM_SECONDS } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';

/** Only the GPU/DOM and asset I/O are substituted. Mounting, actions, mixers and ray picking are production code. */
class Canvas {
  className = '';
  style = { cursor: '' };
  private listeners = new Map<string, EventListener>();
  private captured = new Set<number>();
  addEventListener(type: string, listener: EventListener): void { this.listeners.set(type, listener); }
  removeEventListener(type: string, listener: EventListener): void {
    if (this.listeners.get(type) === listener) this.listeners.delete(type);
  }
  getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 600 }; }
  setPointerCapture(id: number): void { this.captured.add(id); }
  hasPointerCapture(id: number): boolean { return this.captured.has(id); }
  releasePointerCapture(id: number): void { this.captured.delete(id); }
  remove(): void {}
  pointer(type: string, point: { x: number; y: number }, button = 0): void {
    this.listeners.get(type)?.({ clientX: point.x, clientY: point.y, button, pointerId: 1,
      preventDefault() {} } as PointerEvent);
  }
  has(type: string): boolean { return this.listeners.has(type); }
  fire(type: string, event: Event): void { this.listeners.get(type)?.(event); }
}

const piece = (changes: Partial<BoardPiece> = {}): BoardPiece => ({
  id: 'unit', definitionId: 'model', team: 'player', starLevel: 1, x: 150, y: 130,
  alive: true, visible: true, ...changes,
});
const frame = (pieces: readonly BoardPiece[], fighting = true): BoardFrame => ({
  rows: 8, columns: 7, hexRadius: 34, origin: { x: 50, y: 50 }, bench: [], pieces, fighting, dragging: null,
});

describe("Sett's cast in the real mountRenderer3d: enemies he grabs that already stand beside him are drawn dragged together on his slam and let back", () => {
  let three: typeof import('three'), core: typeof import('../src/rendering3d');
  let mounted: Renderer3d | undefined, listener: BoardFeedListener, canvas: Canvas;
  let scene: Scene, camera: PerspectiveCamera, controls: BoardControls;
  let now: number, nextId: number, callbacks: Map<number, FrameRequestCallback>;
  let play: MockInstance | undefined;
  let reducedMotionOn = false;
  const leases: ModelLease[] = [];

  beforeEach(async () => {
    vi.resetModules();
    now = 0; nextId = 0; callbacks = new Map(); canvas = new Canvas();
    vi.stubGlobal('window', { devicePixelRatio: 1 });
    vi.spyOn(performance, 'now').mockReturnValue(0);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callbacks.set(++nextId, callback); return nextId; });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => callbacks.delete(id));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ schemaVersion: 1, models: {} })));
    vi.doMock('three', async importOriginal => ({
      ...await importOriginal<typeof import('three')>(),
      WebGLRenderer: class {
        domElement = canvas;
        setPixelRatio(): void {}
        setSize(): void {}
        render(nextScene: Scene, nextCamera: PerspectiveCamera): void {
          scene = nextScene; camera = nextCamera; scene.updateMatrixWorld(true); camera.updateMatrixWorld(true);
        }
        dispose(): void {}
        forceContextLoss(): void {}
      },
    }));
    three = await import('three'); core = await import('../src/rendering3d');
    controls = { hover: vi.fn(), select: vi.fn(), dragStart: vi.fn(() => false),
      dragMove: vi.fn(() => ({ allowed: false })), dragEnd: vi.fn(), dragCancel: vi.fn() };
    const runtimeModule = await import('../src/rendering/three-mode/vfx-ltk/runtime');
    const createRuntime = runtimeModule.createLtkRuntime;
    play = undefined;
    vi.spyOn(runtimeModule, 'createLtkRuntime').mockImplementation((...args) => {
      const runtime = createRuntime(...args);
      play = vi.spyOn(runtime, 'play').mockReturnValue(true);
      return runtime;
    });
  });
  afterEach(() => {
    mounted?.dispose(); mounted = undefined;
    for (const lease of leases.splice(0)) lease.release();
    vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.doUnmock('three'); vi.resetModules();
  });

  function advance(milliseconds: number): void {
    while (milliseconds > 0) {
      const step = Math.min(milliseconds, 100); now += step; milliseconds -= step;
      const pending = [...callbacks.values()]; callbacks.clear();
      for (const callback of pending) callback(now);
    }
  }
  function model(id: string): ModelLease {
    const body = new three.Group(); body.name = `model-${id}`;
    const geometry = new three.BoxGeometry(20, 46, 20), material = new three.MeshStandardMaterial();
    body.add(new three.Mesh(geometry, material));
    const lease: ModelLease = { scene: body, placeholder: false, animations: [new three.AnimationClip('idle', 2, [])], animationNames: { idle: 'idle' },
      release: vi.fn(() => { body.removeFromParent(); geometry.dispose(); material.dispose(); }) };
    leases.push(lease); return lease;
  }
  async function mount(): Promise<void> {
    const renderer = await import('../src/rendering/three-mode/placeholder-renderer');
    renderer.useReducedMotion(() => reducedMotionOn);
    renderer.useBoardFeed({ subscribe(next) { listener = next; return () => {}; }, controls: () => controls, legendControls: () => null });
    mounted = await renderer.mountRenderer3d({ clientWidth: 800, clientHeight: 600, append() {} } as unknown as HTMLElement, { assetBase: '/memory/' });
    advance(1);
  }
  // Board cells as the renderer lays them out (hex-layout.ts): odd rows half a cell to the right.
  const cellWidth = Math.sqrt(3) * 34, at = (col: number, row: number) => ({ x: 50 + cellWidth * (col + (row % 2) / 2), y: 50 + 34 * 1.5 * row });
  async function setUp(foes: { id: string; model: string; col: number; row: number }[], reduced = false) {
    const models = new Map([['sett', model('sett')], ...foes.map(f => [f.model, model(f.model)] as const)]);
    vi.spyOn(core.ModelCache.prototype, 'load').mockImplementation(async id => models.get(id)!);
    reducedMotionOn = reduced;
    await mount();
    const pieces = [piece({ id: 'st', definitionId: 'sett', ...at(2, 5) }), ...foes.map(f => piece({ id: f.id, definitionId: f.model, team: 'enemy', ...at(f.col, f.row) }))];
    listener.frame(frame(pieces, true)); await Promise.resolve(); await Promise.resolve(); advance(1);
    await vi.waitFor(() => { advance(1); for (const name of ['sett', ...foes.map(f => f.model)]) expect(scene.getObjectByName(`model-${name}`)).toBeDefined(); });
    for (let k = 0; k < 30; k++) advance(16);
  }
  const cast = (tick: number, targetIds: string[]) => ({ type: 'cast', sourceId: 'st', eventSeq: tick, tick, actionSeq: tick, completed: true, actualManaSpent: 60,
    refundedMana: 0, targetIds, completionCell: { col: 2, row: 5 } });
  const worldOf = (name: string) => { const body = scene.getObjectByName(name)!; body.updateWorldMatrix(true, false); return new three.Vector3().setFromMatrixPosition(body.matrixWorld); };
  const flat = (v: { x: number; z: number }) => new three.Vector2(v.x, v.z);

  it('two beside him: each dragged at least half a cell, meeting in front of him on his slam, then back on its spot', async () => {
    // The 12-05 Windows scene: both on the row in front of him, beside him (row 4 cols 2 and 3, he on row 5 col 2).
    await setUp([{ id: 'f1', model: 'zeri', col: 3, row: 4 }, { id: 'f2', model: 'vi', col: 2, row: 4 }]);
    const a0 = flat(worldOf('model-zeri')), b0 = flat(worldOf('model-vi')), s = flat(worldOf('model-sett'));
    expect(play).toBeDefined();
    listener.events([cast(10, ['f1', 'f2'])] as unknown as DisplayCombatEvent[]); await Promise.resolve();
    const track: { t: number; a: any; b: any }[] = [];
    for (let t = 0; t <= 1400; t += 20) { advance(20); track.push({ t, a: flat(worldOf('model-zeri')), b: flat(worldOf('model-vi')) }); }
    const at = (ms: number) => track.reduce((best, x) => Math.abs(x.t - ms) < Math.abs(best.t - ms) ? x : best);
    const slam = at(SETT_SLAM_SECONDS * 1000 + 40);
    expect(slam.a.distanceTo(a0)).toBeGreaterThanOrEqual(cellWidth * SETT_YANK.least * 0.95);
    expect(slam.b.distanceTo(b0)).toBeGreaterThanOrEqual(cellWidth * SETT_YANK.least * 0.95);
    // They touch: about SETT_YANK.apart cells between their spots, far nearer than their cells (one cell apart).
    expect(slam.a.distanceTo(slam.b)).toBeLessThan(cellWidth * (SETT_YANK.apart + 0.1));
    // ... but not run into one another: their spots stay about SETT_YANK.apart cells apart.
    expect(slam.a.distanceTo(slam.b)).toBeGreaterThan(cellWidth * (SETT_YANK.apart - 0.1));
    // In front of him, nearer him than their cells.
    expect(slam.a.clone().add(slam.b).multiplyScalar(0.5).distanceTo(s)).toBeLessThan(a0.clone().add(b0).multiplyScalar(0.5).distanceTo(s));
    // Before the drag starts they stand on their cells; after it they are back.
    expect(at(100).a.distanceTo(a0)).toBeLessThan(1);
    expect(track[track.length - 1]!.a.distanceTo(a0)).toBeLessThan(1);
    expect(track[track.length - 1]!.b.distanceTo(b0)).toBeLessThan(1);
  }, 30000);

  it('one beside him: dragged at least half a cell into his slam; one far off is left to the rules\' hop', async () => {
    await setUp([{ id: 'f1', model: 'zeri', col: 3, row: 4 }, { id: 'f2', model: 'vi', col: 2, row: 1 }]);
    const a0 = flat(worldOf('model-zeri')), far0 = flat(worldOf('model-vi')), s = flat(worldOf('model-sett'));
    listener.events([cast(10, ['f1', 'f2'])] as unknown as DisplayCombatEvent[]); await Promise.resolve();
    advance(SETT_SLAM_SECONDS * 1000 + 40);
    const a = flat(worldOf('model-zeri'));
    expect(a.distanceTo(a0)).toBeGreaterThanOrEqual(cellWidth * SETT_YANK.least * 0.95);
    expect(a.distanceTo(s)).toBeLessThan(a0.distanceTo(s));
    expect(flat(worldOf('model-vi')).distanceTo(far0)).toBeLessThan(1);
    advance(1000);
    expect(flat(worldOf('model-zeri')).distanceTo(a0)).toBeLessThan(1);
  }, 30000);
  it('with reduced motion nobody is dragged', async () => {
    await setUp([{ id: 'f1', model: 'zeri', col: 3, row: 4 }, { id: 'f2', model: 'vi', col: 2, row: 4 }], true);
    const a0 = flat(worldOf('model-zeri')), b0 = flat(worldOf('model-vi'));
    listener.events([cast(10, ['f1', 'f2'])] as unknown as DisplayCombatEvent[]); await Promise.resolve();
    for (let t = 0; t <= 1400; t += 20) {
      advance(20);
      expect(flat(worldOf('model-zeri')).distanceTo(a0)).toBeLessThan(1);
      expect(flat(worldOf('model-vi')).distanceTo(b0)).toBeLessThan(1);
    }
  }, 30000);
});
