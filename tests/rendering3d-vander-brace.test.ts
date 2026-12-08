// Built on the harness of rendering3d-cast-strike-mount.test.ts (only the GPU/DOM and asset I/O substituted). Synthetic
// models, board and events (made-up clips, places and ticks): no champion's data.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PerspectiveCamera, Scene } from 'three';
import type { BoardControls, BoardFeedListener, BoardFrame, BoardPiece } from '../src/rendering/board-feed';
import type { Renderer3d } from '../src/rendering/three-mode/contract';
import type { ModelLease } from '../src/rendering3d';
import type { DisplayCombatEvent } from '../src/presentation/combat-display';
import { VANDER_BRACE_HOLD_SECONDS, VANDER_STRIKE_BONE } from '../src/rendering/three-mode/vander-brace';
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

describe('Vander braces through his cast and strikes on his next attack, in the real mountRenderer3d', () => {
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
  // A body whose one part stands at a different place in each clip's last pose: rest 0, brace 5, the strike's end 2, a swing 8.
  // The fist: its farthest-forward frame in the strike clips is the strike's impact (the end of strikeIn here, 0.3 s in).
  const BONE = VANDER_STRIKE_BONE;
  function model(id: string): ModelLease {
    const body = new three.Group(); body.name = `model-${id}`;
    const geometry = new three.BoxGeometry(20, 46, 20), material = new three.MeshStandardMaterial();
    body.add(new three.Mesh(geometry, material));
    const part = new three.Bone(); part.name = BONE; body.add(part);
    const track = (times: number[], values: number[]) => [new three.NumberKeyframeTrack(`${BONE}.position[z]`, times, values)];
    const lease = { scene: body, placeholder: false, castSequence: { in: 'strikeIn', main: 'strikeOut' },
      animations: [new three.AnimationClip('rest', 2, track([0, 2], [0, 0])), new three.AnimationClip('brace', 0.8, track([0, 0.8], [0, 5])),
        new three.AnimationClip('strikeIn', 0.3, track([0, 0.3], [5, 10])), new three.AnimationClip('strikeOut', 1, track([0, 1], [10, 2])),
        new three.AnimationClip('swing', 1, track([0, 1], [0, 8]))],
      animationNames: { idle: 'rest', cast: 'brace', attack: 'swing' },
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
  const vander = piece({ id: 'vd', definitionId: 'vander', x: 200, y: 260 }), other = piece({ id: 'ot', definitionId: 'zeri', x: 280, y: 260 }),
    foe = piece({ id: 'f1', definitionId: 'amumu', team: 'enemy', x: 340, y: 200 });
  const send = async (events: readonly unknown[]) => { listener.events(events as DisplayCombatEvent[]); await Promise.resolve(); advance(1); };
  const cast = (id: string, tick: number) => ({ type: 'cast', sourceId: id, eventSeq: tick, tick, actionSeq: tick, completed: true, actualManaSpent: 60,
    refundedMana: 0, targetIds: ['f1'], completionCell: { col: 2, row: 3 } });
  const attack = (id: string, tick: number) => ({ type: 'attack', tick, eventSeq: tick, attackerId: id, targetId: 'f1' });
  const braceEnded = (id: string, tick: number) => ({ type: 'abilityEffectEnded', tick, eventSeq: tick, unitId: id, effect: 'vander-brace', targetIds: [] });
  const partZ = (id: string) => scene.getObjectByName(`model-${id}`)!.getObjectByName(BONE)!.position.z;
  let resolved: { id: string; state: string; playback: ActionPlayback | null }[];
  async function setUp() {
    const byId = new Map([['vander', model('vander')], ['zeri', model('zeri')], ['amumu', model('amumu')]]);
    vi.spyOn(core.ModelCache.prototype, 'load').mockImplementation(async id => byId.get(id)!);
    const mixers = await import('../src/rendering3d/animation-mixer');
    resolved = [];
    const original = mixers.UnitAnimationMixer.prototype.resolvePlayback;
    vi.spyOn(mixers.UnitAnimationMixer.prototype, 'resolvePlayback').mockImplementation(function (this: InstanceType<typeof mixers.UnitAnimationMixer>, ...args) {
      const playback = original.apply(this, args);
      resolved.push({ id: String((this as unknown as { root: { name: string } }).root.name), state: args[0], playback });
      return playback;
    });
    await mount();
    listener.frame(frame([vander, other, foe], true)); await Promise.resolve(); await Promise.resolve(); advance(1);
    await vi.waitFor(() => { advance(1); expect(scene.getObjectByName('model-vander')).toBeDefined(); expect(scene.getObjectByName('model-zeri')).toBeDefined(); });
    advance(500);
    resolved.length = 0;
  }
  const last = (id: string) => resolved.filter(r => r.id === `model-${id}`).at(-1);

  it('his cast holds the brace for the whole brace; the brace end lets go; his next attack plays the strike clips, the one after a swing', async () => {
    await setUp();
    await send([cast('vd', 10), cast('ot', 10)]);
    expect(last('vander')).toMatchObject({ state: 'cast', playback: { clips: ['brace'], holdSeconds: VANDER_BRACE_HOLD_SECONDS } });
    // Another unit's cast is untouched: the model's cast clips.
    expect(last('zeri')!.playback!.clips).toEqual(['strikeIn', 'strikeOut']);
    advance(2000);
    expect(partZ('vander')).toBeCloseTo(5, 3);
    await send([braceEnded('vd', 60)]); advance(600);
    expect(partZ('vander')).toBeLessThan(1);
    resolved.length = 0;
    await send([attack('vd', 61)]);
    expect(last('vander')).toMatchObject({ state: 'cast', playback: { clips: ['strikeIn', 'strikeOut'] } });
    expect(resolved.some(r => r.id === 'model-vander' && r.state === 'attack')).toBe(false);
    advance(1400);
    resolved.length = 0;
    await send([attack('vd', 90)]);
    expect(last('vander')).toMatchObject({ state: 'attack', playback: { clips: ['swing'] } });
  }, 30000);

  it('a wound-up strike: its clips start so their impact comes on the rules\' hit, the launch adds no second swing', async () => {
    await setUp();
    await send([cast('vd', 10)]); advance(2600);
    await send([braceEnded('vd', 60)]); advance(300);
    resolved.length = 0;
    // The rules wind the strike up for 11 ticks (0.55 s); the clips reach their impact 0.3 s in, so they start 0.25 s later.
    await send([{ type: 'attackWindup', tick: 61, eventSeq: 61, attackerId: 'vd', targetId: 'f1', launchTick: 72 }]);
    expect(resolved.some(r => r.id === 'model-vander')).toBe(false);
    advance(200);
    expect(resolved.some(r => r.id === 'model-vander')).toBe(false);
    advance(100);
    expect(last('vander')).toMatchObject({ state: 'cast', playback: { clips: ['strikeIn', 'strikeOut'] } });
    resolved.length = 0;
    advance(250);
    await send([attack('vd', 72)]);
    expect(resolved.some(r => r.id === 'model-vander')).toBe(false);
  }, 30000);

  it('a cancelled wind-up leaves the strike owed: the next wind-up is the strike', async () => {
    await setUp();
    await send([cast('vd', 10)]); advance(2600);
    await send([braceEnded('vd', 60)]); advance(300);
    await send([{ type: 'attackWindup', tick: 61, eventSeq: 61, attackerId: 'vd', targetId: 'f1', launchTick: 72 },
      { type: 'attackWindupCancelled', tick: 62, eventSeq: 62, attackerId: 'vd', targetId: 'f1' }]);
    advance(1000); resolved.length = 0;
    await send([{ type: 'attackWindup', tick: 90, eventSeq: 90, attackerId: 'vd', targetId: 'f1', launchTick: 101 }]);
    advance(400);
    expect(last('vander')).toMatchObject({ state: 'cast', playback: { clips: ['strikeIn', 'strikeOut'] } });
  }, 30000);

  it('a short brace (its end event comes early) lets go at once, and the strike still waits for his attack', async () => {
    await setUp();
    await send([cast('vd', 10)]);
    advance(300);
    await send([braceEnded('vd', 20)]); advance(600);
    expect(partZ('vander')).toBeLessThan(1);
    resolved.length = 0;
    await send([attack('vd', 30)]);
    expect(last('vander')).toMatchObject({ state: 'cast', playback: { clips: ['strikeIn', 'strikeOut'] } });
  }, 30000);

  it('a brace end after the strike already started does not cut the strike', async () => {
    await setUp();
    await send([cast('vd', 10)]);
    advance(2600);
    resolved.length = 0;
    await send([attack('vd', 62), braceEnded('vd', 62)]);
    advance(250);
    expect(partZ('vander')).toBeGreaterThan(5);
  }, 30000);

  it('a death clears the owed strike: after he comes back, his first attack is a swing', async () => {
    await setUp();
    await send([cast('vd', 10)]);
    await send([{ type: 'death', tick: 20, eventSeq: 20, unitId: 'vd' }]);
    await send([{ type: 'unitRevived', tick: 30, eventSeq: 30, unitId: 'vd' }]);
    advance(2000);
    resolved.length = 0;
    await send([attack('vd', 70)]);
    expect(resolved.some(r => r.id === 'model-vander' && r.state === 'cast')).toBe(false);
  }, 30000);

  it('a new combat clears an owed strike: his first attack in it is a swing', async () => {
    await setUp();
    await send([cast('vd', 10)]);
    await send([braceEnded('vd', 60)]); advance(600);
    // The combat ends with his strike still owed; the next combat starts.
    listener.frame(frame([vander, other, foe], false)); await Promise.resolve(); advance(50);
    listener.frame(frame([vander, other, foe], true)); await Promise.resolve(); advance(500);
    resolved.length = 0;
    await send([attack('vd', 20)]);
    expect(last('vander')).toMatchObject({ state: 'attack', playback: { clips: ['swing'] } });
    expect(resolved.some(r => r.id === 'model-vander' && r.state === 'cast')).toBe(false);
  }, 30000);
});
