// Malzahar's 3-star waves through the real mountRenderer3d: built on the harness of rendering3d-jinx-rocket-facing.test.ts
// (only the GPU/DOM and asset I/O substituted; the LTK runtime's play is observed). Synthetic board and events.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PerspectiveCamera, Scene } from 'three';
import type { BoardControls, BoardFeedListener, BoardFrame, BoardPiece } from '../src/rendering/board-feed';
import type { Renderer3d } from '../src/rendering/three-mode/contract';
import type { ModelLease } from '../src/rendering3d';
import type { DisplayCombatEvent } from '../src/presentation/combat-display';
import type { MockInstance } from 'vitest';
import { MALZAHAR_WAVE } from '../src/rendering/three-mode/vfx-ltk/malzahar-waves';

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

describe("Malzahar's cast in the real mountRenderer3d: waves from both edges of every row at 3 stars, the gate otherwise", () => {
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
  async function setUp(starLevel: number, row: number) {
    const models = new Map([['malzahar', model('malzahar')], ['zeri', model('zeri')]]);
    vi.spyOn(core.ModelCache.prototype, 'load').mockImplementation(async id => models.get(id)!);
    await mount();
    const pieces = [piece({ id: 'mz', definitionId: 'malzahar', starLevel, ...at(3, row) }), piece({ id: 'f1', definitionId: 'zeri', team: 'enemy', ...at(3, 7 - row) })];
    listener.frame(frame(pieces, true)); await Promise.resolve(); await Promise.resolve(); advance(1);
    await vi.waitFor(() => { advance(1); expect(scene.getObjectByName('model-malzahar')).toBeDefined(); });
  }
  const cast = (tick: number) => ({ type: 'cast', sourceId: 'mz', eventSeq: tick, tick, actionSeq: tick, completed: true, actualManaSpent: 95,
    refundedMana: 0, targetIds: ['f1'], completionCell: { col: 3, row: 6 },
    area: { cells: [{ col: 1, row: 1 }, { col: 2, row: 1 }, { col: 3, row: 1 }, { col: 4, row: 1 }, { col: 5, row: 1 }] } });
  const plays = () => (play?.mock.calls ?? []).filter(call => call[0] === 'malzahar' && call[4]?.skill?.startsWith('malzahar-'));

  it('at 3 stars: per row its waves, and on every other row its walls, from his own side across, all ending together', async () => {
    await setUp(3, 6);
    listener.events([cast(10)] as unknown as DisplayCombatEvent[]); await Promise.resolve(); advance(1);
    const waves = plays().filter(call => call[4].skill === 'malzahar-wave'), walls = plays().filter(call => call[4].skill === 'malzahar-wall');
    expect(waves).toHaveLength(8);
    expect(walls).toHaveLength(4);
    waves.forEach((call, k) => {
      expect(call.slice(0, 4)).toEqual(['malzahar', 'mz', [], 'cast']);
      const since = k * MALZAHAR_WAVE.rowGap;
      expect(call[4].delay).toBeCloseTo(MALZAHAR_WAVE.start + since, 9);
      expect(since + call[4].hold.until).toBeCloseTo(MALZAHAR_WAVE.wavesEnd, 9);
      expect(call[4].arriveShare * (call[4].hold.until - MALZAHAR_WAVE.waveLead)).toBeCloseTo(MALZAHAR_WAVE.arrive, 9);
      const row = 7 - k, edge = at(0, row);
      expect(call[4].board[0]).toBeCloseTo(edge.x - MALZAHAR_WAVE.outside * cellWidth, 6);
      expect(call[4].board[2]).toBeCloseTo(edge.y, 6);
    });
    expect(walls.map(call => call[4].board[2])).toEqual([7, 5, 3, 1].map(row => expect.closeTo(at(0, row).y, 6)));
    for (const call of walls) expect(call[4].delay - MALZAHAR_WAVE.start + call[4].hold.until).toBeCloseTo(MALZAHAR_WAVE.wallsEnd, 9);
  }, 30000);

  it('at 3 stars on the top half the rows go from the top edge down', async () => {
    await setUp(3, 1);
    listener.events([cast(10)] as unknown as DisplayCombatEvent[]); await Promise.resolve(); advance(1);
    expect(plays().filter(call => call[4].skill === 'malzahar-wave').map(call => call[4].board[2])).toEqual([0, 1, 2, 3, 4, 5, 6, 7].map(row => expect.closeTo(at(0, row).y, 6)));
  }, 30000);

  it('at 2 stars: the gate at both ends of the cast\'s line, no waves', async () => {
    await setUp(2, 6);
    listener.events([cast(10)] as unknown as DisplayCombatEvent[]); await Promise.resolve(); advance(1);
    expect(plays().map(call => call[4].skill)).toEqual(['malzahar-gate', 'malzahar-gate']);
  }, 30000);
});
