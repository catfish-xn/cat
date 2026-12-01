// Built on the harness of rendering3d-jinx-rocket-facing.test.ts (only the GPU/DOM and asset I/O substituted). Synthetic
// models, board and events (made-up clips, places and ticks): no champion's data.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PerspectiveCamera, Scene } from 'three';
import type { BoardControls, BoardFeedListener, BoardFrame, BoardPiece } from '../src/rendering/board-feed';
import type { Renderer3d } from '../src/rendering/three-mode/contract';
import type { ModelLease } from '../src/rendering3d';
import type { DisplayCombatEvent } from '../src/presentation/combat-display';
import { CAMILLE_KICK_TICKS, CAST_STRIKE } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import type { ActionPlayback } from '../src/rendering3d/animation-state';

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

describe("a cast's strike frame reaches the mixer through the real mountRenderer3d (CAST_STRIKE)", () => {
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
  // A body with the striking part, a 0.6 s wind-up whose part reaches farthest forward at 0.4 s, then a 1 s clip: slower
  // than the rules' strike tick, so a unit on the CAST_STRIKE list plays its head sped up.
  function model(id: string, bone: string): ModelLease {
    const body = new three.Group(); body.name = `model-${id}`;
    const geometry = new three.BoxGeometry(20, 46, 20), material = new three.MeshStandardMaterial();
    body.add(new three.Mesh(geometry, material));
    const part = new three.Bone(); part.name = bone; body.add(part);
    const track = (times: number[], values: number[]) => [new three.NumberKeyframeTrack(`${bone}.position[z]`, times, values)];
    const lease = { scene: body, placeholder: false, castSequence: { in: 'windup', main: 'follow' },
      animations: [new three.AnimationClip('rest', 2, track([0, 2], [0, 0])), new three.AnimationClip('windup', 0.6, track([0, 0.4, 0.6], [0, 10, 4])),
        new three.AnimationClip('follow', 1, track([0, 1], [4, 0]))],
      animationNames: { idle: 'rest', cast: 'follow' },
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
  const BONE = CAST_STRIKE.camille!.bone, AT = CAMILLE_KICK_TICKS / 20;
  const camille = piece({ id: 'cm', definitionId: 'camille', x: 200, y: 260 }), other = piece({ id: 'ot', definitionId: 'zeri', x: 280, y: 260 }),
    foe = piece({ id: 'f1', definitionId: 'amumu', team: 'enemy', x: 340, y: 200 });
  const send = async (events: readonly unknown[]) => { listener.events(events as DisplayCombatEvent[]); await Promise.resolve(); advance(1); };
  const cast = (id: string, tick: number) => ({ type: 'cast', sourceId: id, eventSeq: tick, tick, actionSeq: tick, completed: true, actualManaSpent: 60,
    refundedMana: 0, targetIds: ['f1'], completionCell: { col: 2, row: 3 } });
  const partZ = (id: string) => scene.getObjectByName(`model-${id}`)!.getObjectByName(BONE)!.position.z;
  let resolved: { id: string; playback: ActionPlayback | null }[];
  async function setUp() {
    const byId = new Map([['camille', model('camille', BONE)], ['zeri', model('zeri', BONE)], ['amumu', model('amumu', BONE)]]);
    vi.spyOn(core.ModelCache.prototype, 'load').mockImplementation(async id => byId.get(id)!);
    const mixers = await import('../src/rendering3d/animation-mixer');
    resolved = [];
    const original = mixers.UnitAnimationMixer.prototype.resolvePlayback;
    vi.spyOn(mixers.UnitAnimationMixer.prototype, 'resolvePlayback').mockImplementation(function (this: InstanceType<typeof mixers.UnitAnimationMixer>, ...args) {
      const playback = original.apply(this, args);
      if (args[0] === 'cast') resolved.push({ id: this === undefined ? '' : String((this as unknown as { root: { name: string } }).root.name), playback });
      return playback;
    });
    await mount();
    listener.frame(frame([camille, other, foe], true)); await Promise.resolve(); await Promise.resolve(); advance(1);
    await vi.waitFor(() => { advance(1); expect(scene.getObjectByName('model-camille')).toBeDefined(); expect(scene.getObjectByName('model-zeri')).toBeDefined(); });
    advance(500);
  }
  // Both cast at once: on the rules' strike tick the listed unit stands on its strike frame, the other one has not got there.
  async function castBoth(tick: number) {
    resolved.length = 0;
    await send([cast('cm', tick), cast('ot', tick)]);
    const strike = resolved.find(r => r.id === 'model-camille')!.playback!, plain = resolved.find(r => r.id === 'model-zeri')!.playback!;
    expect(strike.release!.atSeconds).toBeCloseTo(AT, 9);
    expect(strike.release!.headSpeed).toBeCloseTo(0.4 / AT, 9);
    expect(plain.release).toBeUndefined();
    advance(Math.round(AT * 1000));
    expect(partZ('camille')).toBeCloseTo(10, 0);
    expect(partZ('zeri')).toBeLessThan(9);
  }

  it('the mounted mixer gets the strike: the strike frame plays on the rules tick', async () => {
    await setUp();
    await castBoth(10);
  }, 30000);

  it('the mixer rebuilt for a new fight keeps it', async () => {
    await setUp();
    listener.frame(frame([camille, other, foe], false)); advance(100);
    listener.frame(frame([camille, other, foe], true)); advance(500);
    await castBoth(1);
  }, 30000);
});
