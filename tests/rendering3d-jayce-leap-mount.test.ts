import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { PerspectiveCamera, Scene } from 'three';
import type { BoardControls, BoardFeedListener, BoardFrame, BoardPiece, LegendControls } from '../src/rendering/board-feed';
import type { DisplayCombatEvent } from '../src/presentation/combat-display';
import { JAYCE_LEAP, JAYCE_LEAP_STANDOFF } from '../src/rendering/three-mode/jayce-leap';
import { impactFeel } from '../src/rendering/three-mode/skill-feel';
import type { Renderer3d } from '../src/rendering/three-mode/contract';
import type { ModelLease, UnitAnimationMixer } from '../src/rendering3d';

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

describe("Jayce's back-row leap in the real mountRenderer3d", () => {
  let three: typeof import('three'), core: typeof import('../src/rendering3d');
  let mounted: Renderer3d | undefined, listener: BoardFeedListener, canvas: Canvas;
  let apply: MockInstance<UnitAnimationMixer['apply']>;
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
    apply = vi.spyOn(core.UnitAnimationMixer.prototype, 'apply'); // call through, including the real AnimationMixer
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
  function model(id: string, names: ModelLease['animationNames'], clips: readonly [string, number][]): ModelLease {
    const body = new three.Group(); body.name = `model-${id}`;
    const geometry = new three.BoxGeometry(20, 46, 20), material = new three.MeshStandardMaterial();
    body.add(new three.Mesh(geometry, material));
    const lease: ModelLease = { scene: body, placeholder: false,
      animations: clips.map(([name, seconds]) => new three.AnimationClip(name, seconds, [])), animationNames: names,
      release: vi.fn(() => { body.removeFromParent(); geometry.dispose(); material.dispose(); }),
    };
    leases.push(lease); return lease;
  }
  async function mount(assetBase: string | null = '/memory/', legendControls: LegendControls | null = null): Promise<void> {
    const renderer = await import('../src/rendering/three-mode/placeholder-renderer');
    renderer.useBoardFeed({ subscribe(next) { listener = next; return () => {}; }, controls: () => controls, legendControls: () => legendControls });
    mounted = await renderer.mountRenderer3d({ clientWidth: 800, clientHeight: 600,
      append() {} } as unknown as HTMLElement, { assetBase });
    advance(1);
  }
  async function publish(pieces: readonly BoardPiece[], fighting = true): Promise<void> {
    listener.frame(frame(pieces, fighting));
    await Promise.resolve(); // resolve an immediately available model lease
    advance(1);
  }

  // Synthetic clips and bones (made-up lengths and frames), not Jayce's data: his ranged idle, the knock with a weapon
  // bone that strikes 0.3 s in, and a jump the code halves (in-place-clips.ts CODE_CLIP_SEGMENTS).
  function jayceLease(): ModelLease {
    const body = new three.Group(); body.name = 'model-jayce';
    const weapon = new three.Bone(); weapon.name = 'Weapon'; body.add(weapon);
    const geometry = new three.BoxGeometry(20, 46, 20), material = new three.MeshStandardMaterial();
    body.add(new three.Mesh(geometry, material));
    const track = (times: number[], values: number[]) => new three.NumberKeyframeTrack('Weapon.position[z]', times, values);
    const animations = [
      new three.AnimationClip('j_idle', 2, [track([0, 2], [0, 0])]),
      new three.AnimationClip('tft13_jayce_idle1_ranged', 3, [track([0, 3], [0, 0])]),
      new three.AnimationClip('tft13_jayce_spell2_knockhexcrystals', 1.47, [track([0, 0.3, 1.47], [0, 10, 0])]),
      new three.AnimationClip('tft13_jayce_spell2_ranged_jump', 2.07, [track([0, 2.07], [0, 0])]),
      new three.AnimationClip('jayce-leap-flight', 1.63, [track([0, 1.63], [0, 0])]),
      new three.AnimationClip('j_hammer', 1, [track([0, 1], [0, 0])]),
    ];
    const lease: ModelLease = { scene: body, placeholder: false, animations,
      animationNames: { idle: 'j_idle', cast: 'tft13_jayce_spell2_knockhexcrystals' },
      castVariants: { back: { main: 'tft13_jayce_spell2_knockhexcrystals', out: 'tft13_jayce_spell2_ranged_jump' }, front: { main: 'j_hammer' } },
      formAnimations: { back: { idle: 'j_idle' }, front: { idle: 'j_idle' } },
      release: vi.fn(() => { body.removeFromParent(); geometry.dispose(); material.dispose(); }) } as unknown as ModelLease;
    leases.push(lease); return lease;
  }
  const FOE = { x: 150, y: 50 };
  async function setup(star = 2) {
    const lease = jayceLease(), dummy = model('dummy', { idle: 'd_idle' }, [['d_idle', 2]]);
    vi.spyOn(core.ModelCache.prototype, 'load').mockImplementation(async id => id === 'jayce' ? lease : dummy);
    await mount();
    await publish([piece({ id: 'j', definitionId: 'jayce', starLevel: star, form: 'ranged', x: 150, y: 230 } as never),
      piece({ id: 'foe', definitionId: 'dummy', team: 'enemy', x: FOE.x, y: FOE.y })]);
    advance(1600);
    return lease;
  }
  const cast = (tick = 10) => listener.events([{ type: 'cast', tick, eventSeq: tick, sourceId: 'j', targetIds: ['foe'], actionSeq: tick,
    completed: true, actualManaSpent: 0, refundedMana: 0, completionCell: { col: 0, row: 0 } } as unknown as DisplayCombatEvent]);
  const bodyAt = (lease: ModelLease) => lease.scene.getWorldPosition(new three.Vector3());
  const rootOf = (lease: ModelLease) => lease.scene.parent!.getWorldPosition(new three.Vector3());

  it('leaps to beside the enemy (short of it, on his side), stands there, and is back on his hex as the cast ends', async () => {
    const lease = await setup();
    const home = bodyAt(lease), root = rootOf(lease);
    cast();
    advance(Math.floor((JAYCE_LEAP.rise - 0.05) * 1000)); // before he rises he stands on his hex
    expect(bodyAt(lease).distanceTo(home)).toBeLessThan(1e-6);
    advance(1200 - Math.floor((JAYCE_LEAP.rise - 0.05) * 1000)); // standing beside the enemy
    const away = bodyAt(lease);
    expect(Math.hypot(away.x - FOE.x, away.z - FOE.y)).toBeCloseTo(JAYCE_LEAP_STANDOFF, 0);
    expect(away.z).toBeGreaterThan(FOE.y); // on his own side of it
    // His bars and ring stay on his hex: the root does not move.
    expect(rootOf(lease).distanceTo(root)).toBeLessThan(1e-6);
    advance(Math.ceil((JAYCE_LEAP.home - 1.2) * 1000) + 200);
    expect(bodyAt(lease).distanceTo(home)).toBeLessThan(1e-6);
  });
  it("plays his leap timeline from the renderer's cast metadata: the flight after rise, the knock striking on the main hit", async () => {
    const lease = await setup();
    const mixerOf = () => apply.mock.contexts.find(context => (context as unknown as { root: unknown }).root === lease.scene) as unknown as { active?: { getClip(): { name: string }; time: number } };
    cast();
    advance(Math.round((JAYCE_LEAP.rise + 0.05) * 1000));
    expect(mixerOf().active!.getClip().name).toBe('jayce-leap-flight');
    advance(Math.round((JAYCE_LEAP.strike - JAYCE_LEAP.rise - 0.05) * 1000));
    expect(mixerOf().active!.getClip().name).toBe('tft13_jayce_spell2_knockhexcrystals');
    expect(mixerOf().active!.time).toBeCloseTo(0.3, 1); // its farthest frame on the main hit
  });
  it('is drawn faded while away, leaves nothing on his hex but his bars, and is whole again at home', async () => {
    const lease = await setup();
    const mesh = lease.scene.children.find(child => (child as never as { isMesh: boolean }).isMesh) as unknown as { material: { opacity: number; transparent: boolean } };
    const original = mesh.material, onHex = lease.scene.parent!.children.length;
    cast(); advance(1200);
    expect(mesh.material).not.toBe(original);
    expect(mesh.material.transparent).toBe(true);
    expect(mesh.material.opacity).toBeLessThan(1);
    expect(lease.scene.parent!.children.length).toBe(onHex);
    advance(2000);
    expect(mesh.material).toBe(original);
  });
  it.each(['death', 'control', 'cast'] as const)('%s while away: back on his hex at once, no faded copy left among the enemies', async interrupt => {
    {
      const lease = await setup();
      const home = bodyAt(lease), mesh = lease.scene.children.find(child => (child as never as { isMesh: boolean }).isMesh) as unknown as { material: unknown };
      const original = mesh.material;
      cast(); advance(1200);
      expect(bodyAt(lease).distanceTo(home)).toBeGreaterThan(50);
      if (interrupt === 'death') listener.events([{ type: 'death', tick: 30, eventSeq: 30, unitId: 'j' } as unknown as DisplayCombatEvent]);
      else if (interrupt === 'control') await publish([piece({ id: 'j', definitionId: 'jayce', starLevel: 2, form: 'ranged', x: 150, y: 230, control: 'stun' } as never),
        piece({ id: 'foe', definitionId: 'dummy', team: 'enemy', x: FOE.x, y: FOE.y })]);
      else cast(30); // his next cast starts from his hex
      advance(1);
      expect(bodyAt(lease).distanceTo(home), interrupt).toBeLessThan(1e-6);
      expect(mesh.material, interrupt).toBe(original);
    }
  });
  it('a new cast that does not leap (no enemy to leap to) still ends the leap at once: the leap belongs to its own cast', async () => {
    const lease = await setup();
    const home = bodyAt(lease);
    cast(); advance(1200);
    expect(bodyAt(lease).distanceTo(home)).toBeGreaterThan(50);
    listener.events([{ type: 'cast', tick: 30, eventSeq: 30, sourceId: 'j', targetIds: ['j'], actionSeq: 30,
      completed: true, actualManaSpent: 0, refundedMana: 0, completionCell: { col: 0, row: 0 } } as unknown as DisplayCombatEvent]);
    advance(1);
    expect(bodyAt(lease).distanceTo(home)).toBeLessThan(1e-6);
  });
  it('after the leap his idle runs on at once: the impact pause his timeline skipped is not left to freeze what follows', async () => {
    const lease = await setup();
    const mixerOf = () => apply.mock.contexts.find(context => (context as unknown as { root: unknown }).root === lease.scene) as unknown as { active?: { getClip(): { name: string }; time: number } };
    cast();
    advance(Math.round((JAYCE_LEAP.home - 0.1) * 1000));
    // Frame by frame across his return: once his idle plays, every frame moves it on (nothing freezes it).
    let last: number | undefined, idleFrames = 0;
    for (let frame = 0; frame < 20; frame++) {
      advance(16);
      const active = mixerOf().active!;
      if (active.getClip().name !== 'j_idle') { last = undefined; continue; }
      if (last !== undefined) { expect(active.time).toBeGreaterThan(last + 0.01); idleFrames++; }
      last = active.time;
    }
    expect(idleFrames).toBeGreaterThan(5);
  });
  it("another champion's cast keeps its impact hold: its clip still stops for the hold, as before", async () => {
    const lease = model('renata', { idle: 'r_idle', cast: 'r_cast' }, [['r_idle', 2], ['r_cast', 2]]), dummy = model('dummy', { idle: 'd_idle' }, [['d_idle', 2]]);
    vi.spyOn(core.ModelCache.prototype, 'load').mockImplementation(async id => id === 'renata' ? lease : dummy);
    await mount();
    await publish([piece({ id: 'r', definitionId: 'renata', starLevel: 2, x: 150, y: 230 }), piece({ id: 'foe', definitionId: 'dummy', team: 'enemy', x: FOE.x, y: FOE.y })]);
    advance(1600);
    const mixerOf = () => apply.mock.contexts.find(context => (context as unknown as { root: unknown }).root === lease.scene) as unknown as { active?: { getClip(): { name: string }; time: number } };
    listener.events([{ type: 'cast', tick: 10, eventSeq: 10, sourceId: 'r', targetIds: ['foe'], actionSeq: 10,
      completed: true, actualManaSpent: 0, refundedMana: 0, completionCell: { col: 0, row: 0 } } as unknown as DisplayCombatEvent]);
    advance(1000);
    expect(mixerOf().active!.getClip().name).toBe('r_cast');
    const hold = impactFeel('renata').hold;
    expect(hold).toBeGreaterThan(0);
    // A second of the cast, less the hold the impact froze it for.
    expect(mixerOf().active!.time).toBeCloseTo(1 - hold, 1);
  });
  it('his 3-star cast (the gate ring) does not leap', async () => {
    const lease = await setup(3);
    const home = bodyAt(lease);
    cast(); advance(1200);
    expect(bodyAt(lease).distanceTo(home)).toBeLessThan(1e-6);
  });
});
