import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PerspectiveCamera, Scene } from 'three';
import type { BoardControls, BoardFeedListener, BoardFrame, BoardPiece } from '../src/rendering/board-feed';
import type { DisplayCombatEvent } from '../src/presentation/combat-display';
import type { Renderer3d } from '../src/rendering/three-mode/contract';
import type { ModelLease } from '../src/rendering3d';

/** Only the GPU/DOM and asset I/O are substituted. Mounting, events, actions and mixers are production code. */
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


const SPELL = 'tft13_irelia_spell', STRIKE = 'tft13_irelia_spellaction_attack', SETTLE = 'tft13_irelia_spellaction_toidle';
const shieldKey = JSON.stringify(['c', 'ire', 'ability', 'irelia-ability', 'ire', 0, null, 'ire', 'source']);
const cast = (tick: number) => [
  { type: 'cast', tick, eventSeq: tick, actionSeq: tick, sourceId: 'ire', targetIds: ['foe'], completed: true },
  { type: 'shieldLayerChanged', tick, eventSeq: tick + 0.5, reason: 'granted', key: shieldKey, targetId: 'ire', remaining: 400 },
] as unknown as DisplayCombatEvent[];
const shieldEnd = (tick: number, reason: 'depleted' | 'expired') =>
  [{ type: 'shieldLayerChanged', tick, eventSeq: tick, reason, key: shieldKey, targetId: 'ire', remaining: 0 }] as unknown as DisplayCombatEvent[];

// Each case runs a few seconds of frames through the real renderer: a loaded machine needs more than the default timeout.
describe('Irelia: her strike and her return to rest play where her shield ends (real mountRenderer3d)', { timeout: 20000 }, () => {
  let three: typeof import('three'), core: typeof import('../src/rendering3d');
  let mounted: Renderer3d | undefined, listener: BoardFeedListener, canvas: Canvas;
  let controls: BoardControls;
  let now: number, nextId: number, callbacks: Map<number, FrameRequestCallback>;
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
        render(scene: Scene, camera: PerspectiveCamera): void { scene.updateMatrixWorld(true); camera.updateMatrixWorld(true); }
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
    while (milliseconds > 0) {
      const step = Math.min(milliseconds, 100); now += step; milliseconds -= step;
      const pending = [...callbacks.values()]; callbacks.clear();
      for (const callback of pending) callback(now);
    }
  }
  /**
   * Her model with the clip names it carries. Each clip moves one marker to its own x, so the marker tells which clip the
   * body shows and how much of it: idle 0, attack 5, guard 1 → 1.5 over its length, strike 2, return to rest 3.
   */
  function ireliaModel(): ModelLease {
    const body = new three.Group(); body.name = 'model-irelia';
    const material = new three.MeshStandardMaterial(); material.name = 'Body';
    const mesh = new three.Mesh(new three.BoxGeometry(20, 46, 20), material); body.add(mesh);
    const marker = new three.Object3D(); marker.name = 'marker'; body.add(marker);
    const clip = (name: string, seconds: number, from: number, to = from) =>
      new three.AnimationClip(name, seconds, [new three.VectorKeyframeTrack('marker.position', [0, seconds], [from, 0, 0, to, 0, 0])]);
    const lease: ModelLease = { scene: body, placeholder: false,
      animations: [clip('tft13_irelia_idle1', 3.93, 0), clip('tft13_irelia_attack1', 2.17, 5), clip(SPELL, 2.77, 1, 1.5), clip(STRIKE, 0.67, 2), clip(SETTLE, 0.83, 3)],
      animationNames: { idle: 'tft13_irelia_idle1', attack: 'tft13_irelia_attack1', cast: SPELL }, castSequence: { main: SPELL },
      release: vi.fn(() => { body.removeFromParent(); mesh.geometry.dispose(); material.dispose(); }),
    };
    leases.push(lease); return lease;
  }
  const shown = (lease: ModelLease) => lease.scene.getObjectByName('marker')!.position.x;
  async function mount(lease: ModelLease): Promise<void> {
    vi.spyOn(core.ModelCache.prototype, 'load').mockResolvedValue(lease);
    const renderer = await import('../src/rendering/three-mode/placeholder-renderer');
    renderer.useBoardFeed({ subscribe(next) { listener = next; return () => {}; }, controls: () => controls, legendControls: () => null });
    mounted = await renderer.mountRenderer3d({ clientWidth: 800, clientHeight: 600, append() {} } as unknown as HTMLElement, { assetBase: '/memory/' });
    advance(1);
    listener.frame(frame([piece({ id: 'ire', definitionId: 'irelia', starLevel: 2 })]));
    // The lease resolves at once; let the renderer attach it, however busy the machine is.
    for (let i = 0; i < 20 && !lease.scene.parent; i++) { await Promise.resolve(); advance(1); }
    expect(lease.scene.parent).not.toBeNull();
  }

  it('her shield emptied early: the guard is cut there, the strike shows at once, then her return to rest, then idle', async () => {
    const lease = ireliaModel(); await mount(lease);
    listener.events(cast(10)); advance(1900);
    expect(shown(lease)).toBeGreaterThan(1); expect(shown(lease)).toBeLessThan(1.5);
    listener.events(shieldEnd(48, 'depleted'));
    advance(50);
    expect(shown(lease)).toBeCloseTo(2, 5); // the strike, with nothing of the guard blended in
    advance(500);
    expect(shown(lease)).toBeCloseTo(2, 5);
    advance(500); // 1.05 s after the shield's end: the return to rest
    expect(shown(lease)).toBeCloseTo(3, 5);
    advance(1000); // the finish took 1.5 s: idle
    expect(shown(lease)).toBeCloseTo(0, 5);
  });

  it('her shield running its whole time: the guard holds its last pose past its clip until the shield ends, then the strike', async () => {
    const lease = ireliaModel(); await mount(lease);
    listener.events(cast(10)); advance(2950);
    // Past the clip's own 2.77 s (and the 2.5 s other casts are held to): the guard's last pose, not idle.
    expect(shown(lease)).toBeCloseTo(1.5, 5);
    listener.events(shieldEnd(70, 'expired'));
    advance(50);
    expect(shown(lease)).toBeCloseTo(2, 5);
    advance(1000);
    expect(shown(lease)).toBeCloseTo(3, 5);
    advance(1000);
    expect(shown(lease)).toBeCloseTo(0, 5);
  });

  it('an attack during her strike does not cut it; one during her return to rest does', async () => {
    const lease = ireliaModel(); await mount(lease);
    listener.events(cast(10)); advance(1000);
    listener.events(shieldEnd(30, 'depleted')); advance(300);
    listener.events([{ type: 'attack', tick: 36, eventSeq: 36, attackerId: 'ire', targetId: 'foe' } as unknown as DisplayCombatEvent]);
    advance(50);
    expect(shown(lease)).toBeCloseTo(2, 5);
    advance(600); // in her return to rest
    listener.events([{ type: 'attack', tick: 55, eventSeq: 55, attackerId: 'ire', targetId: 'foe' } as unknown as DisplayCombatEvent]);
    advance(400);
    expect(shown(lease)).toBeCloseTo(5, 5);
  });
});

describe('a cast finish never moves a controlled or dead unit', () => {
  it('a stunned unit keeps its flinch, a dead one stays down; a free one plays the finish', async () => {
    const { UnitActionState } = await import('../src/rendering3d/animation-state');
    const finish = { clips: [STRIKE, SETTLE], durationSeconds: 1.5, holdSeconds: 0.67 };
    const resolve = (action: string) => action === 'finish' ? finish : null;
    const stunned = new UnitActionState('ire', { resolvePlayback: resolve });
    stunned.stun();
    const held = stunned.output;
    expect(stunned.finishCast()).toEqual(held);
    expect(stunned.output.state).toBe('hit');
    const dead = new UnitActionState('ire', { resolvePlayback: resolve });
    dead.consume({ type: 'death', unitId: 'ire' });
    expect(dead.finishCast().state).toBe('death');
    const free = new UnitActionState('ire', { resolvePlayback: resolve });
    expect(free.finishCast()).toMatchObject({ state: 'cast', playback: finish });
  });
});
