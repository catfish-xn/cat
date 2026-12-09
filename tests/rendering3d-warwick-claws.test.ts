// Built on the harness of rendering3d-cast-strike-mount.test.ts (only the GPU/DOM and asset I/O substituted). Synthetic
// models, board and events (made-up clips, places and ticks): no champion's data.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PerspectiveCamera, Scene } from 'three';
import type { BoardControls, BoardFeedListener, BoardFrame, BoardPiece } from '../src/rendering/board-feed';
import type { Renderer3d } from '../src/rendering/three-mode/contract';
import type { ModelLease } from '../src/rendering3d';
import type { DisplayCombatEvent } from '../src/presentation/combat-display';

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
  rows: 4, columns: 4, hexRadius: 34, origin: { x: 50, y: 50 }, bench: [], pieces, fighting, dragging: null,
});

describe('Warwick swings his claws where the rules strike without an attack, in the real mountRenderer3d', () => {
  let three: typeof import('three'), core: typeof import('../src/rendering3d');
  let mounted: Renderer3d | undefined, listener: BoardFeedListener, canvas: Canvas;
  let scene: Scene, camera: PerspectiveCamera, controls: BoardControls;
  let now: number, nextId: number, callbacks: Map<number, FrameRequestCallback>;
  const leases: ModelLease[] = [];

  beforeEach(async () => {
    vi.resetModules();
    now = 0; nextId = 0; callbacks = new Map(); canvas = new Canvas();
    vi.stubGlobal('window', { devicePixelRatio: 1 });
    vi.spyOn(performance, 'now').mockReturnValue(0);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callbacks.set(++nextId, callback); return nextId;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => callbacks.delete(id));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ schemaVersion: 1, models: {} })));
    vi.doMock('three', async importOriginal => ({
      ...await importOriginal<typeof import('three')>(),
      WebGLRenderer: class {
        domElement = canvas;
        setPixelRatio(): void {}
        setSize(): void {}
        render(nextScene: Scene, nextCamera: PerspectiveCamera): void {
          scene = nextScene; camera = nextCamera;
          // A real WebGLRenderer updates these before drawing; ray picking uses their world transforms.
          scene.updateMatrixWorld(true); camera.updateMatrixWorld(true);
        }
        dispose(): void {}
        forceContextLoss(): void {}
      },
    }));
    three = await import('three'); core = await import('../src/rendering3d');
    controls = { hover: vi.fn(), select: vi.fn(), dragStart: vi.fn(() => false),
      dragMove: vi.fn(() => ({ allowed: false })), dragEnd: vi.fn(), dragCancel: vi.fn() };
  });
  afterEach(() => {
    mounted?.dispose(); mounted = undefined;
    for (const lease of leases.splice(0)) lease.release();
    vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.doUnmock('three'); vi.resetModules();
  });

  function advance(milliseconds: number): void {
    // Respect the renderer's 250 ms delta cap without real sleeps or per-test timeouts.
    while (milliseconds > 0) {
      const step = Math.min(milliseconds, 100); now += step; milliseconds -= step;
      const pending = [...callbacks.values()]; callbacks.clear();
      for (const callback of pending) callback(now);
    }
  }
  const BONE = 'part';
  function model(id: string): ModelLease {
    const body = new three.Group(); body.name = `model-${id}`;
    const geometry = new three.BoxGeometry(20, 46, 20), material = new three.MeshStandardMaterial();
    body.add(new three.Mesh(geometry, material));
    const part = new three.Bone(); part.name = BONE; body.add(part);
    const track = (times: number[], values: number[]) => [new three.NumberKeyframeTrack(`${BONE}.position[z]`, times, values)];
    const lease = { scene: body, placeholder: false,
      animations: [new three.AnimationClip('rest', 2, track([0, 2], [0, 0])), new three.AnimationClip('swing', 1, track([0, 1], [0, 8])),
        new three.AnimationClip('spell', 1.2, track([0, 1.2], [0, 3]))],
      animationNames: { idle: 'rest', cast: 'spell', attack: 'swing' },
      release: vi.fn(() => { body.removeFromParent(); geometry.dispose(); material.dispose(); }),
    } as unknown as ModelLease;
    leases.push(lease); return lease;
  }
  async function mount(): Promise<void> {
    const renderer = await import('../src/rendering/three-mode/placeholder-renderer');
    renderer.useBoardFeed({ subscribe(next) { listener = next; return () => {}; }, controls: () => controls, legendControls: () => null });
    mounted = await renderer.mountRenderer3d({ clientWidth: 800, clientHeight: 600, append() {} } as unknown as HTMLElement, { assetBase: '/memory/' });
    advance(1);
  }
  const warwick = piece({ id: 'ww', definitionId: 'warwick', x: 200, y: 260 }), other = piece({ id: 'ot', definitionId: 'zeri', x: 280, y: 260 }),
    foe = piece({ id: 'f1', definitionId: 'amumu', team: 'enemy', x: 240, y: 200 }), foe2 = piece({ id: 'f2', definitionId: 'amumu', team: 'enemy', x: 160, y: 200 });
  const send = async (events: readonly unknown[]) => { listener.events(events as DisplayCombatEvent[]); await Promise.resolve(); advance(1); };
  const strike = (sourceId: string, targetId: string, tick: number, sourceKind = 'ability', delivery = 'ability-periodic') => ({ type: 'packetDamage', tick, eventSeq: tick,
    sourceId, targetId, damageType: 'physical', sourceKind, delivery, hit: true, hpDamage: 30, absorbed: 0 });
  let resolved: { id: string; state: string }[];
  async function setUp() {
    const byId = new Map([['warwick', model('warwick')], ['zeri', model('zeri')], ['amumu', model('amumu')]]);
    vi.spyOn(core.ModelCache.prototype, 'load').mockImplementation(async id => byId.get(id)!);
    const mixers = await import('../src/rendering3d/animation-mixer');
    resolved = [];
    const original = mixers.UnitAnimationMixer.prototype.resolvePlayback;
    vi.spyOn(mixers.UnitAnimationMixer.prototype, 'resolvePlayback').mockImplementation(function (this: InstanceType<typeof mixers.UnitAnimationMixer>, ...args) {
      resolved.push({ id: String((this as unknown as { root: { name: string } }).root.name), state: args[0] });
      return original.apply(this, args);
    });
    await mount();
    listener.frame(frame([warwick, other, foe, foe2], true)); await Promise.resolve(); await Promise.resolve(); advance(1);
    await vi.waitFor(() => { advance(1); expect(scene.getObjectByName('model-warwick')).toBeDefined(); expect(scene.getObjectByName('model-zeri')).toBeDefined(); });
    advance(500);
    resolved.length = 0;
  }
  const swings = (id: string) => resolved.filter(r => r.id === `model-${id}` && r.state === 'attack').length;

  it('his devour swings his claws', async () => {
    await setUp();
    await send([{ type: 'devoured', tick: 40, eventSeq: 40, unitId: 'ww', targetId: 'f1' }]);
    expect(swings('warwick')).toBe(1);
  }, 30000);

  it('a frenzy strike on two enemies swings once; one while he is mid-swing does not restart it; the next one at rest swings again', async () => {
    await setUp();
    await send([strike('ww', 'f1', 20), strike('ww', 'f2', 20)]);
    expect(swings('warwick')).toBe(1);
    advance(300);
    await send([strike('ww', 'f1', 26)]);
    expect(swings('warwick')).toBe(1);
    advance(1500);
    await send([strike('ww', 'f1', 60)]);
    expect(swings('warwick')).toBe(2);
  }, 30000);

  it('his howl gives way to an attack after its opening (CAST_PROTECT_SECONDS); another unit\'s cast still owns its whole window', async () => {
    await setUp();
    const { CAST_PROTECT_SECONDS } = await import('../src/rendering/three-mode/vfx-ltk/cue-overrides');
    const cast = (id: string, tick: number) => ({ type: 'cast', sourceId: id, eventSeq: tick, tick, actionSeq: tick, completed: true, actualManaSpent: 60,
      refundedMana: 0, targetIds: ['f1'], completionCell: { col: 2, row: 3 } });
    const attack = (id: string, tick: number) => ({ type: 'attack', tick, eventSeq: tick, attackerId: id, targetId: 'f1' });
    await send([cast('ww', 10), cast('ot', 10)]);
    advance(Math.round(CAST_PROTECT_SECONDS.warwick!(1) * 1000) - 150);
    await send([attack('ww', 18), attack('ot', 18)]);
    expect(swings('warwick')).toBe(0); expect(swings('zeri')).toBe(0);
    advance(250);
    await send([attack('ww', 23), attack('ot', 23)]);
    expect(swings('warwick')).toBe(1); expect(swings('zeri')).toBe(0);
  }, 30000);

  it('an item\'s periodic damage from him, or another unit\'s periodic ability damage, swings nothing', async () => {
    await setUp();
    await send([strike('ww', 'f1', 20, 'item'), strike('ot', 'f1', 20)]);
    expect(swings('warwick')).toBe(0);
    expect(swings('zeri')).toBe(0);
  }, 30000);
});
