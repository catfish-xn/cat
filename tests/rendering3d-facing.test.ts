import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Group, PerspectiveCamera, Scene } from 'three';
import type { BoardControls, BoardFeedListener, BoardFrame, BoardPiece } from '../src/rendering/board-feed';
import type { DisplayCombatEvent } from '../src/presentation/combat-display';
import type { Renderer3d } from '../src/rendering/three-mode/contract';
import type { ModelLease } from '../src/rendering3d';
import { HeadingTurn, TURN_SECONDS, desiredHeading, headingToward, restHeading } from '../src/rendering/three-mode/unit-facing';

const near = (angle: number, expected: number) => {
  const gap = Math.atan2(Math.sin(angle - expected), Math.cos(angle - expected));
  expect(Math.abs(gap)).toBeLessThan(0.02);
};

describe('unit facing rule', () => {
  const base = { team: 'player' as const, alive: true, fighting: true, position: { x: 0, z: 0 }, destination: { x: 0, z: 0 }, target: null };

  it('looks where it moves, then at its target, and keeps its heading with neither', () => {
    near(desiredHeading({ ...base, destination: { x: 10, z: 0 }, target: { x: 0, z: -10 } })!, Math.PI / 2);
    near(desiredHeading({ ...base, target: { x: 0, z: -10 } })!, Math.PI);
    near(desiredHeading({ ...base, target: { x: -10, z: 0 } })!, -Math.PI / 2);
    expect(desiredHeading(base)).toBeNull();
    expect(desiredHeading({ ...base, target: { x: 0.1, z: 0 } })).toBeNull(); // standing on it: no heading
  });

  it('in combat, a piece that has attacked or cast since its last step looks at its target through the rest of its glide', () => {
    const gliding = { ...base, destination: { x: 10, z: 0 }, target: { x: 0, z: -10 } };
    near(desiredHeading({ ...gliding, settled: true })!, Math.PI); // its target, not where it glides
    expect(desiredHeading({ ...gliding, settled: true, target: null })).toBeNull(); // no target: it keeps its heading
    near(desiredHeading({ ...gliding, settled: false })!, Math.PI / 2); // a step since: it looks where it walks
    near(desiredHeading({ ...gliding, settled: true, fighting: false })!, Math.PI / 2); // outside combat nothing changes
  });

  it('a dead piece never turns; outside combat a standing piece rests facing the camera, on either side', () => {
    expect(desiredHeading({ ...base, alive: false, destination: { x: 10, z: 0 }, target: { x: 0, z: 10 } })).toBeNull();
    near(desiredHeading({ ...base, fighting: false, target: { x: 10, z: 0 } })!, restHeading('player'));
    near(desiredHeading({ ...base, team: 'enemy', fighting: false })!, restHeading('enemy'));
    expect(restHeading('player')).toBe(0); expect(restHeading('enemy')).toBe(0);
    expect(headingToward({ x: 0, z: 0 }, { x: 0.2, z: 0.2 })).toBeNull();
  });

  it('a piece on the bench never turns: not to where it slides after a drop or a swap, not in combat', () => {
    const bench = { ...base, onBench: true };
    near(desiredHeading({ ...bench, fighting: false, destination: { x: 40, z: 0 } })!, restHeading('player'));
    near(desiredHeading({ ...bench, fighting: false, destination: { x: 0, z: 40 } })!, restHeading('player'));
    near(desiredHeading({ ...bench, destination: { x: -40, z: 0 }, target: { x: 0, z: 10 } })!, restHeading('player'));
    near(desiredHeading({ ...bench, team: 'enemy', fighting: false, destination: { x: 40, z: 0 } })!, restHeading('enemy'));
    // Leaving the bench for the board: it looks where it goes, as any board piece.
    near(desiredHeading({ ...base, fighting: false, destination: { x: 40, z: 0 } })!, Math.PI / 2);
  });

  const frames = (turn: HeadingTurn, desired: number | null, seconds: number, step = 1 / 60) => {
    const seen: number[] = [];
    for (let left = seconds; left > 1e-9; left -= step) seen.push(turn.update(desired, Math.min(step, left)));
    return seen;
  };

  it('turns 180 degrees in TURN_SECONDS, without a jump, landing exactly on the heading', () => {
    const turn = new HeadingTurn(0), seen = frames(turn, Math.PI, TURN_SECONDS);
    expect(Math.abs(seen[0])).toBeGreaterThan(0); expect(Math.abs(seen[0])).toBeLessThan(Math.PI / 4); // no jump in one frame
    expect(Math.abs(Math.abs(seen.at(-1)!) - Math.PI)).toBeLessThan(1e-9); // there at 0.24 s, not 95% of the way
    expect(frames(turn, Math.PI, 0.5).every(angle => Math.abs(Math.abs(angle) - Math.PI) < 1e-9)).toBe(true); // and stays
  });

  it('a turn asked to take less time lands there in that time, and the next turn takes the usual time again', () => {
    const quick = new HeadingTurn(0), stepQuick = (seconds: number) => { const seen: number[] = []; for (let left = seconds; left > 1e-9; left -= 1 / 60) seen.push(quick.update(Math.PI / 2, Math.min(1 / 60, left), 0.1)); return seen; };
    const seen = stepQuick(0.1);
    expect(seen[0]).toBeGreaterThan(0); expect(seen[0]).toBeLessThan(Math.PI / 2);
    expect(seen.at(-1)!).toBeCloseTo(Math.PI / 2, 9);
    const after = frames(quick, 0, TURN_SECONDS / 2);
    expect(after.at(-1)!).toBeGreaterThan(0); // the usual turn back is only half done
  });

  it('crosses the ±π seam the short way, and finishes the turn in progress when nothing new is asked', () => {
    const turn = new HeadingTurn(Math.PI - 0.2), seen = frames(turn, -Math.PI + 0.2, TURN_SECONDS);
    expect(seen.every(angle => Math.abs(angle) > Math.PI - 0.2 - 1e-9)).toBe(true); // never sweeps back through 0
    near(seen.at(-1)!, -Math.PI + 0.2); expect(Math.abs(seen.at(-1)! - (-Math.PI + 0.2))).toBeLessThan(1e-9);
    const halfway = new HeadingTurn(0);
    frames(halfway, 2, TURN_SECONDS / 2);
    frames(halfway, null, TURN_SECONDS / 2);
    expect(Math.abs(halfway.heading - 2)).toBeLessThan(1e-9);
    // A desired heading that drifts a little (a target walking) keeps the turn's schedule.
    const drifting = new HeadingTurn(0);
    for (let frame = 0; frame < TURN_SECONDS * 60; frame++) drifting.update(1 + frame * 0.002, 1 / 60);
    near(drifting.heading, 1 + (TURN_SECONDS * 60 - 1) * 0.002);
  });
});

/** Only the GPU/DOM and asset I/O are substituted, as in rendering3d-death.test.ts. */
class Canvas {
  className = ''; style = { cursor: '' };
  addEventListener(): void {} removeEventListener(): void {}
  getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 600 }; }
  hasPointerCapture(): boolean { return false; }
  remove(): void {}
}
const piece = (changes: Partial<BoardPiece>): BoardPiece => ({
  id: 'unit', definitionId: 'model', team: 'player', starLevel: 1, x: 150, y: 130, alive: true, visible: true, ...changes,
});
const frame = (pieces: readonly BoardPiece[], fighting: boolean): BoardFrame => ({
  rows: 4, columns: 4, hexRadius: 34, origin: { x: 50, y: 50 }, bench: [], pieces, fighting, dragging: null,
});

describe('mounted 3D pieces turn toward their combat target', () => {
  let three: typeof import('three'), core: typeof import('../src/rendering3d');
  let mounted: Renderer3d | undefined, listener: BoardFeedListener, now: number, nextId: number;
  let callbacks: Map<number, FrameRequestCallback>;

  beforeEach(async () => {
    vi.resetModules();
    now = 0; nextId = 0; callbacks = new Map();
    const canvas = new Canvas();
    vi.stubGlobal('window', { devicePixelRatio: 1 });
    vi.spyOn(performance, 'now').mockReturnValue(0);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callbacks.set(++nextId, callback); return nextId; });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => callbacks.delete(id));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ schemaVersion: 1, models: {} })));
    vi.doMock('three', async importOriginal => ({
      ...await importOriginal<typeof import('three')>(),
      WebGLRenderer: class {
        domElement = canvas;
        setPixelRatio(): void {} setSize(): void {}
        render(scene: Scene, camera: PerspectiveCamera): void { scene.updateMatrixWorld(true); camera.updateMatrixWorld(true); }
        dispose(): void {} forceContextLoss(): void {}
      },
    }));
    three = await import('three'); core = await import('../src/rendering3d');
    vi.spyOn(core.ModelCache.prototype, 'load').mockImplementation(async () => {
      const body = new three.Group(); body.add(new three.Mesh(new three.BoxGeometry(20, 46, 20)));
      const lease: ModelLease = { scene: body, placeholder: false, animations: [new three.AnimationClip('idle', 1, [])], animationNames: {}, release: () => body.removeFromParent() };
      return lease;
    });
    const renderer = await import('../src/rendering/three-mode/placeholder-renderer');
    const controls = { hover: vi.fn(), select: vi.fn(), dragStart: vi.fn(() => false), dragMove: vi.fn(() => ({ allowed: false })), dragEnd: vi.fn(), dragCancel: vi.fn() } satisfies BoardControls;
    renderer.useBoardFeed({ subscribe(next) { listener = next; return () => {}; }, controls: () => controls });
    mounted = await renderer.mountRenderer3d({ clientWidth: 800, clientHeight: 600, append() {} } as unknown as HTMLElement, { assetBase: '/memory/' });
    advance(1);
  });
  afterEach(() => {
    mounted?.dispose(); mounted = undefined;
    vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.doUnmock('three'); vi.resetModules();
  });

  function advance(milliseconds: number): void {
    while (milliseconds > 0) {
      const step = Math.min(milliseconds, 16); now += step; milliseconds -= step;
      const pending = [...callbacks.values()]; callbacks.clear();
      for (const callback of pending) callback(now);
    }
  }
  async function publish(pieces: readonly BoardPiece[], fighting = true): Promise<void> {
    listener.frame(frame(pieces, fighting));
    await Promise.resolve(); await Promise.resolve();
    advance(1);
  }

  it('faces the unit it attacks with a gradual turn, keeps that heading once the target dies, and rests after combat', async () => {
    const me = piece({ id: 'me', x: 150, y: 200 }), foe = piece({ id: 'foe', team: 'enemy', x: 250, y: 200 });
    await publish([me, foe]);
    const loads = vi.mocked(core.ModelCache.prototype.load).mock.results;
    const [mine] = await Promise.all(loads.map(result => result.value as Promise<ModelLease>));
    const root = () => mine.scene.parent as Group;
    near(root().rotation.y, restHeading('player')); // created already resting, no spin-in

    listener.events([{ type: 'attack', tick: 1, eventSeq: 0, attackerId: 'me', targetId: 'foe' } as unknown as DisplayCombatEvent]);
    advance(16);
    const partway = root().rotation.y;
    expect(Math.abs(Math.atan2(Math.sin(partway - Math.PI / 2), Math.cos(partway - Math.PI / 2)))).toBeGreaterThan(0.3); // not a jump
    advance(400);
    near(root().rotation.y, Math.PI / 2); // foe is at +x

    await publish([me, { ...foe, alive: false }]);
    advance(400);
    near(root().rotation.y, Math.PI / 2); // no target left: keep the heading

    await publish([me, { ...foe, alive: false }], false);
    advance(600);
    near(root().rotation.y, restHeading('player'));
  });

  it('a cast that fires on its own first tick (Maddie) faces its target at once; other casts still turn', async () => {
    for (const [definitionId, atOnce] of [['maddie', true], ['lux', false]] as const) {
      const me = piece({ id: 'me', x: 150, y: 200, definitionId }), foe = piece({ id: 'foe', team: 'enemy', x: 250, y: 200 });
      await publish([me, foe]);
      const loads = vi.mocked(core.ModelCache.prototype.load).mock.results;
      const [mine] = await Promise.all(loads.slice(-2).map(result => result.value as Promise<ModelLease>));
      const root = () => mine.scene.parent as Group;
      listener.events([{ type: 'cast', tick: 1, eventSeq: 0, sourceId: 'me', targetIds: ['foe'], completed: true, actionSeq: 1 } as unknown as DisplayCombatEvent]);
      advance(16);
      const gap = Math.abs(Math.atan2(Math.sin(root().rotation.y - Math.PI / 2), Math.cos(root().rotation.y - Math.PI / 2)));
      if (atOnce) expect(gap, definitionId).toBeLessThan(0.02); else expect(gap, definitionId).toBeGreaterThan(0.3);
      advance(400); near(root().rotation.y, Math.PI / 2);
      await publish([], false); await publish([], true);
    }
  });
  it('through the renderer: a Maddie cast crossfades in no time, a Lux cast at the usual blend, on mounting and after a rebuild', async () => {
    // Models with a cast clip, so the cast is entered and its output reaches the mixer.
    vi.mocked(core.ModelCache.prototype.load).mockImplementation(async () => {
      const body = new three.Group(); body.add(new three.Mesh(new three.BoxGeometry(20, 46, 20)));
      return { scene: body, placeholder: false, animations: [new three.AnimationClip('idle', 1, []), new three.AnimationClip('spell1', 1, [])],
        animationNames: { idle: 'idle', cast: 'spell1' }, release: () => body.removeFromParent() } as ModelLease;
    });
    const applied: { state: string; blend: number }[] = [];
    const apply = core.UnitAnimationMixer.prototype.apply;
    vi.spyOn(core.UnitAnimationMixer.prototype, 'apply').mockImplementation(function (this: InstanceType<typeof core.UnitAnimationMixer>, output) {
      applied.push({ state: output.state, blend: output.blendSeconds }); return apply.call(this, output);
    });
    const castBlend = async (definitionId: string, rebuild: boolean) => {
      const me = piece({ id: 'me', x: 150, y: 200, definitionId }), foe = piece({ id: 'foe', team: 'enemy', x: 250, y: 200 });
      await publish([me, foe]);
      await Promise.all(vi.mocked(core.ModelCache.prototype.load).mock.results.map(result => result.value)); await publish([me, foe]);
      // A rebuild: out of combat and back in, which makes each piece a new action state and mixer.
      if (rebuild) { await publish([me, foe], false); await publish([me, foe], true); }
      applied.length = 0;
      listener.events([{ type: 'cast', tick: 1, eventSeq: 0, sourceId: 'me', targetIds: ['foe'], completed: true, actionSeq: 1 } as unknown as DisplayCombatEvent]);
      advance(16);
      const cast = applied.find(entry => entry.state === 'cast');
      await publish([], false); await publish([], true);
      return cast?.blend;
    };
    for (const rebuild of [false, true]) {
      expect(await castBlend('maddie', rebuild), `maddie rebuild=${rebuild}`).toBe(0);
      expect(await castBlend('lux', rebuild), `lux rebuild=${rebuild}`).toBe(0.12);
    }
  });
  it('a cast-aimed unit (Maddie) crossfades into its cast in no time; other units keep the usual blend', async () => {
    const { UnitActionState } = await import('../src/rendering3d/animation-state');
    const { CAST_AIMED_UNITS } = await import('../src/rendering/three-mode/unit-facing');
    expect([...CAST_AIMED_UNITS]).toEqual(['maddie']);
    const state = new UnitActionState('me', { resolvePlayback: () => ({ clips: ['spell1'], durationSeconds: 1 }) });
    state.setCastBlend(0);
    expect(state.consume({ type: 'cast', sourceId: 'me' } as never).blendSeconds).toBe(0);
    const usual = new UnitActionState('me', { resolvePlayback: () => ({ clips: ['spell1'], durationSeconds: 1 }) });
    expect(usual.consume({ type: 'cast', sourceId: 'me' } as never).blendSeconds).toBe(0.12);
    // Only the cast: an attack keeps the usual blend.
    const attack = new UnitActionState('me', { resolvePlayback: () => ({ clips: ['auto1'], durationSeconds: 1 }) }); attack.setCastBlend(0);
    expect(attack.consume({ type: 'attack', attackerId: 'me' } as never).blendSeconds).toBe(0.12);
    expect(() => state.setCastBlend(-1)).toThrow('invalid-action-config');
  });
  it('a unit that steps and then swings faces its target at once, not where it walked, while its body still glides in', async () => {
    const me = piece({ id: 'me', x: 150, y: 200 }), foe = piece({ id: 'foe', team: 'enemy', x: 250, y: 200 });
    await publish([me, foe]);
    const [mine] = await Promise.all(vi.mocked(core.ModelCache.prototype.load).mock.results.map(result => result.value as Promise<ModelLease>));
    const root = () => mine.scene.parent as Group;
    const towardFoe = () => Math.atan2(250 - root().position.x, 200 - root().position.z);
    listener.events([{ type: 'attack', tick: 1, eventSeq: 0, attackerId: 'me', targetId: 'foe' } as unknown as DisplayCombatEvent]);
    advance(400); near(root().rotation.y, Math.PI / 2);
    // A step two cells toward the camera (+z): it looks where it walks.
    listener.events([{ type: 'movement', tick: 2, eventSeq: 1, unitId: 'me', from: { col: 1, row: 2 }, to: { col: 1, row: 4 } } as unknown as DisplayCombatEvent]);
    await publish([{ ...me, y: 400 }, foe]);
    advance(300); near(root().rotation.y, 0);
    // It swings on arrival: it turns to its target while its body still glides the last bit to its cell.
    listener.events([{ type: 'attack', tick: 3, eventSeq: 2, attackerId: 'me', targetId: 'foe' } as unknown as DisplayCombatEvent]);
    advance(300);
    expect(400 - root().position.z).toBeGreaterThan(0.5); // still gliding in
    near(root().rotation.y, towardFoe());
    // Its next step: it looks where it walks again.
    listener.events([{ type: 'movement', tick: 4, eventSeq: 3, unitId: 'me', from: { col: 1, row: 4 }, to: { col: 1, row: 2 } } as unknown as DisplayCombatEvent]);
    await publish([{ ...me, y: 200 }, foe]);
    advance(300); near(root().rotation.y, Math.atan2(150 - root().position.x, 200 - root().position.z)); // toward -z, where it walks
    expect(Math.abs(Math.atan2(Math.sin(root().rotation.y - Math.PI), Math.cos(root().rotation.y - Math.PI)))).toBeLessThan(0.3);
  });

  it('a unit knocked back or pulled after its swing keeps looking at its target while it slides, not where it slides', async () => {
    const me = piece({ id: 'me', x: 150, y: 200 }), foe = piece({ id: 'foe', team: 'enemy', x: 250, y: 200 });
    await publish([me, foe]);
    const [mine] = await Promise.all(vi.mocked(core.ModelCache.prototype.load).mock.results.map(result => result.value as Promise<ModelLease>));
    const root = () => mine.scene.parent as Group;
    const towardFoe = () => Math.atan2(250 - root().position.x, 200 - root().position.z);
    listener.events([{ type: 'attack', tick: 1, eventSeq: 0, attackerId: 'me', targetId: 'foe' } as unknown as DisplayCombatEvent]);
    advance(400); near(root().rotation.y, Math.PI / 2);
    let seq = 1;
    // Knocked two cells toward the camera (+z), then pulled two cells to the left (-x): each slide at right angles to its target.
    const gap = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
    for (const [reason, to, at, slide] of [['vander-knockback', { col: 1, row: 4 }, { x: 150, y: 400 }, 0], ['mordekaiser-pull', { col: 0, row: 4 }, { x: -50, y: 400 }, -Math.PI / 2]] as const) {
      listener.events([{ type: 'movement', tick: 1 + seq, eventSeq: seq++, unitId: 'me', from: { col: 1, row: 2 }, to, reason } as unknown as DisplayCombatEvent]);
      await publish([{ ...me, ...at }, foe]);
      // Frame after frame through the slide: it follows its target (a little behind while the angle to it sweeps) and never
      // swings round toward where it slides.
      for (let i = 0; i < 8; i++) { advance(50); expect(gap(root().rotation.y, towardFoe())).toBeLessThan(0.6); expect(gap(root().rotation.y, slide)).toBeGreaterThan(1.2); }
      expect(Math.hypot(at.x - root().position.x, at.y - root().position.z)).toBeGreaterThan(0.5); // still sliding
      advance(1000); near(root().rotation.y, towardFoe());
    }
  });

  it('stops following its old target once an attack or cast has no other unit to look at', async () => {
    const me = piece({ id: 'me', x: 150, y: 200 }), foe = piece({ id: 'foe', team: 'enemy', x: 250, y: 200 });
    await publish([me, foe]);
    const [mine] = await Promise.all(vi.mocked(core.ModelCache.prototype.load).mock.results.map(result => result.value as Promise<ModelLease>));
    const root = () => mine.scene.parent as Group;
    const after = [
      { type: 'cast', sourceId: 'me', targetIds: ['me'] }, // a shield on itself
      { type: 'cast', sourceId: 'me', targetIds: [] },
      { type: 'attack', attackerId: 'me', targetId: 'gone' }, // not on the board
    ];
    for (const next of after) {
      await publish([me, foe]); advance(1000); // the target back in place
      listener.events([{ type: 'attack', tick: 1, eventSeq: 0, attackerId: 'me', targetId: 'foe' } as unknown as DisplayCombatEvent]);
      advance(400); near(root().rotation.y, Math.PI / 2);
      listener.events([{ tick: 2, eventSeq: 1, ...next } as unknown as DisplayCombatEvent]);
      await publish([me, { ...foe, x: 150, y: 300 }]); // the old target walks round to my back (+z)
      advance(600);
      near(root().rotation.y, Math.PI / 2);
    }
  });
});
