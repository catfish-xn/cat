// Ekko's afterimages through the real mountRenderer3d: built on the harness of rendering3d-jinx-rocket-facing.test.ts
// (only the GPU/DOM and asset I/O substituted; the LTK runtime's play is observed). Synthetic board and events.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PerspectiveCamera, Scene } from 'three';
import type { BoardControls, BoardFeedListener, BoardFrame, BoardPiece } from '../src/rendering/board-feed';
import type { Renderer3d } from '../src/rendering/three-mode/contract';
import type { ModelLease } from '../src/rendering3d';
import type { DisplayCombatEvent } from '../src/presentation/combat-display';
import type { MockInstance } from 'vitest';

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

describe("Ekko's cast in the real mountRenderer3d: his afterimages dash in and each plays a hit where it lands", () => {
  let three: typeof import('three'), core: typeof import('../src/rendering3d');
  let mounted: Renderer3d | undefined, listener: BoardFeedListener, canvas: Canvas;
  let scene: Scene, camera: PerspectiveCamera, controls: BoardControls;
  let now: number, nextId: number, callbacks: Map<number, FrameRequestCallback>;
  let play: MockInstance | undefined;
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
    renderer.useBoardFeed({ subscribe(next) { listener = next; return () => {}; }, controls: () => controls, legendControls: () => null });
    mounted = await renderer.mountRenderer3d({ clientWidth: 800, clientHeight: 600, append() {} } as unknown as HTMLElement, { assetBase: '/memory/' });
    advance(1);
  }
  // Board cells as the renderer lays them out (hex-layout.ts): odd rows half a cell to the right.
  const cellWidth = Math.sqrt(3) * 34, at = (col: number, row: number) => ({ x: 50 + cellWidth * (col + (row % 2) / 2), y: 50 + 34 * 1.5 * row });
  async function setUp() {
    const models = new Map([['ekko', model('ekko')], ['zeri', model('zeri')]]);
    vi.spyOn(core.ModelCache.prototype, 'load').mockImplementation(async id => models.get(id)!);
    await mount();
    const pieces = [piece({ id: 'ek', definitionId: 'ekko', ...at(3, 4) }), piece({ id: 'f1', definitionId: 'zeri', team: 'enemy', ...at(3, 3) }), piece({ id: 'f2', definitionId: 'zeri', team: 'enemy', ...at(4, 3) })];
    listener.frame(frame(pieces, true)); await Promise.resolve(); await Promise.resolve(); advance(1);
    await vi.waitFor(() => { advance(1); expect(scene.getObjectByName('model-ekko')).toBeDefined(); });
  }
  const cast = (tick: number, targetIds: string[]) => ({ type: 'cast', sourceId: 'ek', eventSeq: tick, tick, actionSeq: tick, completed: true, actualManaSpent: 60,
    refundedMana: 0, targetIds, completionCell: { col: 3, row: 4 } });
  const hits = () => (play?.mock.calls ?? []).filter(call => call[0] === 'ekko' && call[4]?.skill === 'ekko-afterimage-hit');
  const shown = () => { const out: unknown[] = []; scene.traverse(node => { if (node.name === 'ekko-afterimage' && node.visible) out.push(node); }); return out; };

  it('his cast draws afterimages, each landing with a hit on the enemy it strikes, and none are left after', async () => {
    await setUp();
    listener.events([cast(10, ['f1', 'f2'])] as unknown as DisplayCombatEvent[]); await Promise.resolve(); advance(1);
    let seen = 0;
    for (let k = 0; k < 150; k++) { advance(10); seen = Math.max(seen, shown().length); }
    expect(seen).toBeGreaterThan(0);
    expect(hits().map(call => call[2][0]).sort()).toEqual(['f1', 'f1', 'f1', 'f1', 'f2']);
    for (const call of hits()) { expect(call[3]).toBe('passive'); expect(call[4].snapshotTargets).toBe(true); }
    expect(shown()).toHaveLength(0);
  }, 30000);
  it('a new combat (or leaving one) clears his afterimages at once', async () => {
    await setUp();
    listener.events([cast(10, ['f1', 'f2'])] as unknown as DisplayCombatEvent[]); await Promise.resolve();
    let seen = 0;
    for (let k = 0; k < 30 && !seen; k++) { advance(20); seen = shown().length; }
    expect(seen).toBeGreaterThan(0);
    listener.frame(frame([piece({ id: 'ek', definitionId: 'ekko', ...at(3, 4) }), piece({ id: 'f1', definitionId: 'zeri', team: 'enemy', ...at(3, 3) }), piece({ id: 'f2', definitionId: 'zeri', team: 'enemy', ...at(4, 3) })], false));
    advance(20);
    const left: unknown[] = []; scene.traverse(node => { if (node.name === 'ekko-afterimage') left.push(node); });
    expect(left).toHaveLength(0);
    const before = hits().length;
    advance(1500);
    expect(hits().length).toBe(before);
  }, 30000);
});
