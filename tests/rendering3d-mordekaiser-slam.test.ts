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


const SLAM = 'empowered_attack_new', SLAM_SECONDS = 2.6;
const cast = (tick: number) => [{ type: 'cast', tick, eventSeq: tick, actionSeq: tick, sourceId: 'mk', targetIds: ['foe'], completed: true }] as unknown as DisplayCombatEvent[];
const attack = (tick: number) => [{ type: 'attack', tick, eventSeq: tick, attackerId: 'mk', targetId: 'foe' }] as unknown as DisplayCombatEvent[];
const windup = (tick: number, launchTick: number) => [{ type: 'attackWindup', tick, eventSeq: tick, attackerId: 'mk', targetId: 'foe', launchTick }] as unknown as DisplayCombatEvent[];
const abilityHit = (tick: number) => [{ type: 'packetDamage', tick, eventSeq: tick, sourceId: 'foe', targetId: 'mk', hit: true, hpDamage: 50, absorbed: 0,
  sourceKind: 'ability', delivery: 'ability-periodic' }] as unknown as DisplayCombatEvent[];
const empowerEnds = (tick: number) => [{ type: 'abilityEffectEnded', tick, eventSeq: tick, effect: 'mordekaiser-empower', unitId: 'mk' }] as unknown as DisplayCombatEvent[];

describe('Mordekaiser: his empowered attacks slam the mace down (real mountRenderer3d)', { timeout: 20000 }, () => {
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
  /**
   * His model with the clip names it carries. A marker tells which clip the body shows: idle at x 0, his sideways swing at x 5,
   * his cast at x 9, his slam at x 100 + its clip time in hundredths (so the slam's playback time can be read back). The
   * slam raises the mace to its top at 0.5 s and brings it down to the ground by 1.0 s (its downstroke near 0.95 s).
   */
  function mordeModel(withSlam: boolean): ModelLease {
    const body = new three.Group(); body.name = 'model-mordekaiser';
    const material = new three.MeshStandardMaterial(); material.name = 'Body';
    const mesh = new three.Mesh(new three.BoxGeometry(20, 46, 20), material); body.add(mesh);
    const marker = new three.Object3D(); marker.name = 'marker'; body.add(marker);
    const mace = new three.Object3D(); mace.name = 'Buffbone_Glb_Mace_Loc'; body.add(mace);
    const clip = (name: string, seconds: number, from: number, to = from) =>
      new three.AnimationClip(name, seconds, [new three.VectorKeyframeTrack('marker.position', [0, seconds], [from, 0, 0, to, 0, 0])]);
    const slam = new three.AnimationClip(SLAM, SLAM_SECONDS, [
      new three.VectorKeyframeTrack('marker.position', [0, SLAM_SECONDS], [100, 0, 0, 100 + SLAM_SECONDS * 100, 0, 0]),
      new three.VectorKeyframeTrack('Buffbone_Glb_Mace_Loc.position', [0, 0.5, 1.0, SLAM_SECONDS], [0, 10, 0, 0, 40, 0, 0, 0, 0, 0, 0, 0]),
    ]);
    const lease: ModelLease = { scene: body, placeholder: false,
      animations: [clip('tft13_mordekaiser_idle1', 4, 0), clip('tft13_mordekaiser_attack1', 2.9, 5), clip('tft13_mordekaiser_spell', 2.6, 9), ...(withSlam ? [slam] : [])],
      animationNames: { idle: 'tft13_mordekaiser_idle1', attack: 'tft13_mordekaiser_attack1', cast: 'tft13_mordekaiser_spell' },
      release: vi.fn(() => { body.removeFromParent(); mesh.geometry.dispose(); material.dispose(); }),
    };
    leases.push(lease); return lease;
  }
  const shown = (lease: ModelLease) => lease.scene.getObjectByName('marker')!.position.x;
  async function mount(lease: ModelLease, definitionId = 'mordekaiser'): Promise<void> {
    vi.spyOn(core.ModelCache.prototype, 'load').mockResolvedValue(lease);
    const renderer = await import('../src/rendering/three-mode/placeholder-renderer');
    renderer.useBoardFeed({ subscribe(next) { listener = next; return () => {}; }, controls: () => controls, legendControls: () => null });
    mounted = await renderer.mountRenderer3d({ clientWidth: 800, clientHeight: 600, append() {} } as unknown as HTMLElement, { assetBase: '/memory/' });
    advance(1);
    listener.frame(frame([piece({ id: 'mk', definitionId, starLevel: 2 })]));
    for (let i = 0; i < 20 && !lease.scene.parent; i++) { await Promise.resolve(); advance(1); }
    expect(lease.scene.parent).not.toBeNull();
  }

  it('swings sideways, slams the mace down while his cast\'s empowered time runs, and swings sideways again after it', async () => {
    const lease = mordeModel(true); await mount(lease);
    listener.events(attack(10)); advance(300);
    expect(shown(lease)).toBeCloseTo(5, 5); // a plain attack: the sideways swing
    advance(3000);
    listener.events(cast(80)); advance(2000);
    listener.events(attack(130)); advance(300);
    expect(shown(lease)).toBeGreaterThanOrEqual(100); // the slam
    listener.events(empowerEnds(200)); advance(3000);
    listener.events(attack(270)); advance(300);
    expect(shown(lease)).toBeCloseTo(5, 5); // the empowered time is over: the sideways swing again
  });

  it('a slam seen without its wind-up (its damage already dealt) shows the mace coming down at once', async () => {
    const lease = mordeModel(true); await mount(lease);
    listener.events(cast(10)); advance(2000);
    listener.events(attack(60)); advance(150); // past the crossfade from his cast
    // Clip time (hundredths past 100): at or just past the downstroke (near 0.95 s in this clip), not its start.
    const clipSeconds = (shown(lease) - 100) / 100;
    expect(clipSeconds).toBeGreaterThan(0.9); expect(clipSeconds).toBeLessThan(1.2);
  });

  it('a model without the slam clip keeps his sideways swing through his empowered time, and says so for the recording gate', async () => {
    const lease = mordeModel(false); await mount(lease);
    const { MISSING_SWING_CLIPS } = await import('../src/rendering3d/animation-mixer');
    MISSING_SWING_CLIPS.clear();
    listener.events(cast(10)); advance(2000);
    listener.events(attack(60)); advance(300);
    expect(shown(lease)).toBeCloseTo(5, 5);
    expect([...MISSING_SWING_CLIPS]).toEqual(['model-mordekaiser empowered_attack_new']);
  });
  it('his cast holds off his swings only until his claw lands: an empowered attack soon after it slams', async () => {
    const lease = mordeModel(true); await mount(lease);
    listener.events(cast(10)); advance(1000); // inside his claw's time: an attack now does not cut the cast
    listener.events(attack(30)); advance(200);
    expect(shown(lease)).toBeCloseTo(9, 5);
    advance(650); // 1.85 s after his cast, as the rules' first empowered attack comes: past the claw, it cuts the cast
    listener.events(attack(47)); advance(300);
    expect(shown(lease)).toBeGreaterThanOrEqual(100);
  });
  it('a slam on a full wind-up lands on its launch tick, the clip at its own speed', async () => {
    const lease = mordeModel(true); await mount(lease);
    listener.events(cast(10)); advance(2000);
    listener.events(windup(60, 76)); advance(200); // past the crossfade from his cast
    const early = (shown(lease) - 100) / 100; advance(100);
    expect((shown(lease) - 100) / 100 - early).toBeCloseTo(0.1, 2); // 1x: 0.1 s of clip in 0.1 s
    advance(500); // the launch tick, 16 ticks after the wind-up started
    const clipSeconds = (shown(lease) - 100) / 100;
    expect(clipSeconds).toBeGreaterThan(0.9); expect(clipSeconds).toBeLessThan(1.0);
  });
  it('a shorter wind-up (high attack speed, his empower ending) starts the slam partway in, never faster, landing on its launch', async () => {
    const lease = mordeModel(true); await mount(lease);
    listener.events(cast(10)); advance(2000);
    listener.events(windup(60, 66)); advance(150); // past the crossfade from his cast
    const first = (shown(lease) - 100) / 100;
    expect(first).toBeGreaterThan(0.75); // started into the clip (about 0.65 s in), not from its start
    advance(100);
    expect((shown(lease) - 100) / 100 - first).toBeCloseTo(0.1, 2); // still 1x
    advance(50); // the launch tick, 6 ticks after the wind-up started
    const clipSeconds = (shown(lease) - 100) / 100;
    expect(clipSeconds).toBeGreaterThan(0.9); expect(clipSeconds).toBeLessThan(1.0);
  });
  it('an ability\'s hit does not cut the slam before the mace lands; after it lands it does', async () => {
    const lease = mordeModel(true); await mount(lease);
    listener.events(cast(10)); advance(2000);
    listener.events(windup(60, 76)); advance(250); // the rules' wind-up: the mace lands on its launch
    listener.events(abilityHit(65)); advance(300);
    expect(shown(lease)).toBeGreaterThanOrEqual(150); // still the slam, well into its clip
    advance(400); // past the landing
    listener.events(abilityHit(80)); advance(400);
    expect(shown(lease)).toBeLessThan(100); // flinched, then back to idle
  });
  it('his plain swing is cut by an ability\'s hit once past its impact, as any unit\'s is', async () => {
    const lease = mordeModel(true); await mount(lease);
    listener.events(attack(10)); advance(1600); // past half of his 2.9 s swing (no known impact: half, attackProtected)
    listener.events(abilityHit(42)); advance(400);
    expect(shown(lease)).toBeLessThan(5);
  });
  it('a stun or death still stops the slam before it lands (the action state)', () => {
    const playback = { clips: [SLAM], durationSeconds: 1.6, protectSeconds: 0.8, release: { atSeconds: 0.8, headSpeed: 1, tailSpeed: 2 } };
    const make = () => { const state = new core.UnitActionState('mk', { resolvePlayback: () => playback }); state.consume({ type: 'attack', attackerId: 'mk' } as never); state.update(0.3); return state; };
    const hit = { type: 'packetDamage', sourceId: 'foe', targetId: 'mk', hit: true, hpDamage: 50, absorbed: 0, sourceKind: 'ability' } as never;
    const kept = make(); expect(kept.consume(hit).state).toBe('attack');
    const stunned = make(); expect(stunned.stun().state).toBe('hit');
    const killed = make(); expect(killed.consume({ type: 'death', unitId: 'mk' } as never).state).toBe('death');
    const late = make(); late.update(0.6); expect(late.consume(hit).state).toBe('hit');
  });
  it('after the board leaves combat and a new one starts (each piece rebuilt), his cast still holds off his swings until his claw lands', async () => {
    const lease = mordeModel(true); await mount(lease);
    listener.frame(frame([piece({ id: 'mk', definitionId: 'mordekaiser', starLevel: 2 })], false)); advance(100);
    listener.frame(frame([piece({ id: 'mk', definitionId: 'mordekaiser', starLevel: 2 })], true)); advance(100);
    listener.events(cast(10)); advance(1000);
    listener.events(attack(30)); advance(200);
    expect(shown(lease)).toBeCloseTo(9, 5); // inside his claw's time: still his cast
    advance(650);
    listener.events(attack(47)); advance(300);
    expect(shown(lease)).toBeGreaterThanOrEqual(100); // past the claw: the slam
  });
  it('another hero\'s cast still holds off its swings for the whole cast', async () => {
    const lease = mordeModel(true); await mount(lease, 'sett');
    listener.events([{ type: 'cast', tick: 10, eventSeq: 10, actionSeq: 10, sourceId: 'mk', targetIds: ['foe'], completed: true }] as unknown as DisplayCombatEvent[]);
    advance(1300);
    listener.events(attack(47)); advance(300);
    expect(shown(lease)).toBeCloseTo(9, 5);
  });
});
