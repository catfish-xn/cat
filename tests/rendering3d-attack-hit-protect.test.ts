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



const ev = (event: Record<string, unknown>) => [{ eventSeq: event.tick, ...event }] as unknown as DisplayCombatEvent[];
const attack = (tick: number) => ev({ type: 'attack', tick, attackerId: 'unit', targetId: 'foe' });
const windup = (tick: number, launchTick: number) => ev({ type: 'attackWindup', tick, attackerId: 'unit', targetId: 'foe', launchTick });
const cancelled = (tick: number) => ev({ type: 'attackWindupCancelled', tick, attackerId: 'unit', targetId: 'foe' });
/** An ability's hit on the swinging unit: the kind of packet that flinches a unit (isForcefulPacket), here an on-attack rider. */
const abilityHit = (tick: number) => ev({ type: 'packetDamage', tick, sourceId: 'foe', targetId: 'unit', hit: true, hpDamage: 14, absorbed: 0,
  sourceKind: 'ability', delivery: 'attack-extra' });

describe('a swing plays on to its impact through a decorative flinch (real mountRenderer3d)', { timeout: 20000 }, () => {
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
      const step = Math.min(milliseconds, 50); now += step; milliseconds -= step;
      const pending = [...callbacks.values()]; callbacks.clear();
      for (const callback of pending) callback(now);
    }
  }
  /** A model whose marker tells the clip shown: idle at x 0, its swing at x 5 (2 s long). It has no flinch clip. */
  function model(): ModelLease {
    const body = new three.Group(); body.name = 'model-unit';
    const material = new three.MeshStandardMaterial(); material.name = 'Body';
    const mesh = new three.Mesh(new three.BoxGeometry(20, 46, 20), material); body.add(mesh);
    const marker = new three.Object3D(); marker.name = 'marker'; body.add(marker);
    const clip = (name: string, seconds: number, at: number) =>
      new three.AnimationClip(name, seconds, [new three.VectorKeyframeTrack('marker.position', [0, seconds], [at, 0, 0, at, 0, 0])]);
    const lease: ModelLease = { scene: body, placeholder: false,
      animations: [clip('idle', 4, 0), clip('attack', 2, 5)], animationNames: { idle: 'idle', attack: 'attack' },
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
    listener.frame(frame([piece({ id: 'unit', definitionId: 'model' })]));
    for (let i = 0; i < 20 && !lease.scene.parent; i++) { await Promise.resolve(); advance(1); }
    expect(lease.scene.parent).not.toBeNull();
  }

  it('a swing with no known impact keeps its first half through an ability hit, and flinches after it', async () => {
    const lease = model(); await mount(lease);
    listener.events(attack(10)); advance(300);
    listener.events(abilityHit(16)); advance(400);
    expect(shown(lease)).toBeCloseTo(5, 5); // still swinging
    advance(500); // past half the swing (1 s)
    listener.events(abilityHit(34)); advance(400);
    expect(shown(lease)).toBeLessThan(1); // flinched, then back to idle
  });
  it('a wound-up swing plays on to its launch through an ability hit, and flinches after it', async () => {
    const lease = model(); await mount(lease);
    listener.events(windup(10, 22)); advance(200);
    listener.events(abilityHit(14)); advance(300);
    expect(shown(lease)).toBeCloseTo(5, 5);
    advance(100); listener.events(attack(22)); advance(200); // the launch: the swing goes on
    listener.events(abilityHit(26)); advance(400);
    expect(shown(lease)).toBeLessThan(1);
  });
  it('after the board leaves combat and a new one starts (each piece rebuilt), an ability hit still does not cut the swing', async () => {
    const lease = model(); await mount(lease);
    listener.frame(frame([piece({ id: 'unit', definitionId: 'model' })], false)); advance(100);
    listener.frame(frame([piece({ id: 'unit', definitionId: 'model' })], true)); advance(100);
    listener.events(attack(10)); advance(300);
    listener.events(abilityHit(16)); advance(400);
    expect(shown(lease)).toBeCloseTo(5, 5); // still swinging
    advance(500);
    listener.events(abilityHit(34)); advance(400);
    expect(shown(lease)).toBeLessThan(1);
  });
  it('the rules cancelling a wind-up stops the swing at once', async () => {
    const lease = model(); await mount(lease);
    listener.events(windup(10, 17)); advance(150);
    expect(shown(lease)).toBeGreaterThan(1);
    listener.events(cancelled(13)); advance(400);
    expect(shown(lease)).toBeLessThan(1);
  });
});

describe('the action state: a protected swing', () => {
  it('ignores an ability hit before its impact; a stun, a death or an interrupt still stop it', async () => {
    const core = await import('../src/rendering3d');
    const playback = { clips: ['attack'], durationSeconds: 1.6, protectSeconds: 0.8 };
    const make = () => { const state = new core.UnitActionState('u', { resolvePlayback: () => playback }); state.consume({ type: 'attack', attackerId: 'u' } as never); state.update(0.3); return state; };
    const hit = { type: 'packetDamage', sourceId: 'foe', targetId: 'u', hit: true, hpDamage: 50, absorbed: 0, sourceKind: 'ability' } as never;
    expect(make().consume(hit).state).toBe('attack');
    expect(make().stun().state).toBe('hit');
    expect(make().consume({ type: 'death', unitId: 'u' } as never).state).toBe('death');
    expect(make().interrupt().state).toBe('idle');
    const late = make(); late.update(0.6); expect(late.consume(hit).state).toBe('hit');
    // Without protectSeconds (a cast's packet rules are unchanged; a plain playback object) an ability hit flinches at once.
    const plain = new core.UnitActionState('u', { resolvePlayback: () => ({ clips: ['attack'], durationSeconds: 1.6 }) });
    plain.consume({ type: 'attack', attackerId: 'u' } as never); plain.update(0.1);
    expect(plain.consume(hit).state).toBe('hit');
  });
});

describe('where an attack shows its impact in its effects (attackImpactSeconds)', () => {
  it('is its first flying shot\'s departure, else its first hit, by variant; nothing without either', async () => {
    const { Scene, Texture } = await import('three');
    const { createVfxLibrary } = await import('../src/rendering/three-mode/vfx-ltk/loader');
    const { createLtkRuntime } = await import('../src/rendering/three-mode/vfx-ltk/runtime');
    const { syntheticSystem } = await import('./vfx-ltk-synthetic');
    const skills = {
      shooter: [{ system: 'shot', action: 'attack' as const, event: 'hit' as const, delay: 0.6, duration: 1 },
        { system: 'shot', action: 'attack' as const, event: 'projectile' as const, delay: 0.3, duration: 1 },
        { system: 'shot', action: 'attack' as const, variant: 'empowered' as const, event: 'projectile' as const, delay: 0.2, duration: 1 }],
      fighter: [{ system: 'shot', action: 'cast' as const, event: 'hit' as const, delay: 0.1, duration: 1 },
        { system: 'shot', action: 'attack' as const, event: 'hit' as const, delay: 0.45, duration: 1 }],
      caster: [{ system: 'shot', action: 'cast' as const, event: 'cast-start' as const, delay: 0, duration: 1 }],
    };
    const library = createVfxLibrary('/root/', {
      readJson: async url => url.endsWith('index.json')
        ? { version: 1, systems: { shot: 'systems/shot.json' }, assets: { 'synthetic.tex': 'texture.png' }, skills } : syntheticSystem(),
      readTexture: async () => new Texture(),
    });
    await library.load('shot');
    const runtime = createLtkRuntime(library, new Scene(), () => undefined as never, { budget: { live: 0, max: 100000 } });
    expect(runtime.attackImpactSeconds('shooter')).toBeCloseTo(0.3, 5);
    expect(runtime.attackImpactSeconds('shooter', 'empowered')).toBeCloseTo(0.2, 5);
    expect(runtime.attackImpactSeconds('fighter')).toBeCloseTo(0.45, 5);
    expect(runtime.attackImpactSeconds('caster')).toBeUndefined();
    expect(runtime.attackImpactSeconds('nobody')).toBeUndefined();
  });
});
