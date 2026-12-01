// The real rules and the real mountRenderer3d: only the GPU/DOM and asset I/O are substituted (harness of
// rendering3d-jayce-forge.test.ts), and the vfx runtime's play is recorded instead of drawn. No champion's asset data.
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { PerspectiveCamera, Scene } from 'three';
import type { BoardControls, BoardFeedListener, BoardFrame, BoardPiece } from '../src/rendering/board-feed';
import type { DisplayCombatEvent } from '../src/presentation/combat-display';
import type { Renderer3d } from '../src/rendering/three-mode/contract';
import type { LtkPlayOptions } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { mapSkillTimeline } from '../src/rendering/three-mode/vfx-ltk/timeline';
import { JAYCE_RING_SKILL, jayceSkills } from '../src/rendering/three-mode/vfx-ltk/champions/jayce';
import { realUnits, runRealCombat } from '../dev/castcmp/real-combat';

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

const BOARD = { rows: 8, columns: 7, hexRadius: 34, origin: { x: 50, y: 50 } };
/** A cell's centre in board pixels (HexLayout: odd rows shifted half a hex). */
const centre = (cell: { col: number; row: number }) => ({ x: BOARD.origin.x + Math.sqrt(3) * BOARD.hexRadius * (cell.col + (cell.row % 2) / 2), y: BOARD.origin.y + 1.5 * BOARD.hexRadius * cell.row });

describe("Jayce's 3-star gate ring from a real cast, through the real mountRenderer3d", () => {
  let mounted: Renderer3d | undefined, listener: BoardFeedListener, canvas: Canvas;
  let controls: BoardControls, now: number, nextId: number, callbacks: Map<number, FrameRequestCallback>;
  let play: MockInstance<(champion: string, source: string, targets: readonly string[], action: string, extra?: LtkPlayOptions) => boolean> | undefined;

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
    controls = { hover: vi.fn(), select: vi.fn(), dragStart: vi.fn(() => false), dragMove: vi.fn(() => ({ allowed: false })), dragEnd: vi.fn(), dragCancel: vi.fn() };
    const runtimeModule = await import('../src/rendering/three-mode/vfx-ltk/runtime');
    const createRuntime = runtimeModule.createLtkRuntime;
    vi.spyOn(runtimeModule, 'createLtkRuntime').mockImplementation((...args) => {
      const runtime = createRuntime(...args);
      play = vi.spyOn(runtime, 'play').mockReturnValue(true) as never;
      return runtime;
    });
  });
  afterEach(() => {
    mounted?.dispose(); mounted = undefined; play = undefined;
    vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.doUnmock('three'); vi.resetModules();
  });

  function advance(milliseconds: number): void {
    while (milliseconds > 0) {
      const step = Math.min(milliseconds, 100); now += step; milliseconds -= step;
      const pending = [...callbacks.values()]; callbacks.clear();
      for (const callback of pending) callback(now);
    }
  }

  it('opens one gate a crystal the rules threw (20 at 3 stars) and throws each crystal from its gate onto its landing cell', async () => {
    // A real 3-star ranged Jayce against four enemies: the rules' own event batches, tick by tick.
    const units = realUnits({ unit: 'jayce', star: 3, form: 'ranged', meCell: { row: 6, col: 3 }, foe: 'amumu', dist: 4, nfoes: 4, foestar: 3 } as never);
    const batches: DisplayCombatEvent[][] = [];
    runRealCombat(units, 60, (_state, shown) => { batches.push(shown as DisplayCombatEvent[]); });
    const castAt = batches.findIndex(batch => batch.some(e => e.type === 'cast' && e.sourceId === 'me'));
    expect(castAt).toBeGreaterThanOrEqual(0);
    const cast = batches[castAt]!.find(e => e.type === 'cast' && e.sourceId === 'me')! as Extract<DisplayCombatEvent, { type: 'cast' }>;
    // The receipt names the nearest enemy only; the crystals are announced on their own.
    expect(cast.targetIds.filter(id => id !== 'me')).toHaveLength(1);
    const crystal = (phase: string) => batches.slice(castAt).flat().filter(e => e.type === 'jayceCrystal' && e.unitId === 'me' && (e.phase as string) === phase) as Extract<DisplayCombatEvent, { type: 'jayceCrystal' }>[];
    const thrown = crystal('thrown'), landed = crystal('landed').filter(e => e.count === thrown[0]?.count);
    expect(thrown).toHaveLength(20);
    expect(batches[castAt]!.filter(e => e.type === 'jayceCrystal')).toHaveLength(20);
    expect(landed).toHaveLength(20);

    const renderer = await import('../src/rendering/three-mode/placeholder-renderer');
    renderer.useBoardFeed({ subscribe(next) { listener = next; return () => {}; }, controls: () => controls, legendControls: () => null });
    mounted = await renderer.mountRenderer3d({ clientWidth: 800, clientHeight: 600, append() {} } as unknown as HTMLElement, { assetBase: '/memory/' });
    advance(1);
    const pieces: BoardPiece[] = units.map((unit: any) => ({ id: unit.id, definitionId: unit.definitionId, team: unit.team, starLevel: unit.starLevel,
      ...centre(unit.location.cell), alive: true, visible: true, ...(unit.form ? { form: unit.form } : {}) }));
    listener.frame({ ...BOARD, bench: [], pieces, fighting: true, dragging: null } as BoardFrame);
    await Promise.resolve(); advance(1);
    expect(play).toBeDefined();
    for (const batch of batches.slice(0, castAt + 1)) listener.events(batch);

    const rings = play!.mock.calls.filter(call => call[0] === 'jayce' && call[1] === 'me' && call[4]?.skill === JAYCE_RING_SKILL);
    expect(rings).toHaveLength(1);
    const [, , targets, , options] = rings[0]!;
    const rows = mapSkillTimeline(jayceSkills[JAYCE_RING_SKILL]!, 'me', targets, options!.board, options!.strikePlan).spawns;
    const gates = rows.filter(row => row.system === 'f7fa1af5'), crystals = rows.filter(row => row.system === 'ee2e840c');
    expect(gates).toHaveLength(20);
    expect(crystals).toHaveLength(20);
    // Twenty different gates, each crystal leaving from its own.
    expect(new Set(gates.map(gate => gate.point!.map(n => n.toFixed(3)).join())).size).toBe(20);
    expect(crystals.map(c => c.fromPoint)).toEqual(gates.map(g => g.point));
    // The whole ring stands at once: 0.3 s after the last gate opens, every gate is still up.
    const allOpen = Math.max(...gates.map(g => g.delay)) + 0.3;
    for (const gate of gates) { expect(gate.delay).toBeLessThanOrEqual(allOpen); expect(gate.delay + gate.duration).toBeGreaterThan(allOpen); }
    // Crystal k lands where the rules land crystal k.
    for (const event of landed) {
      const at = centre(event.cell);
      expect(crystals[event.crystal]!.point![0]).toBeCloseTo(at.x, 6);
      expect(crystals[event.crystal]!.point![2]).toBeCloseTo(at.y, 6);
    }
  });
});
