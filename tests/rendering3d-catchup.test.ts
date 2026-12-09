import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { BoardFeedListener, BoardFrame } from '../src/rendering/board-feed';
import type { Renderer3d } from '../src/rendering/three-mode/contract';
import type { EffectLibrary } from '../src/rendering/three-mode/effect-library';
import type { CombatReplay, CombatReplayTick, CombatViewEvent, CombatViewState, DisplayCombatEvent } from '../src/presentation/combat-display';
import type { ModelLease, UnitActionState, UnitAnimationMixer } from '../src/rendering3d';
import type { GameClient } from '../src/rendering/online/protocol';
import { RemoteSession, REPLAY_OPENING_MS } from '../src/rendering/online/remote-session';
import { createMatch, startMatchCombat, stepMatch } from '../src/simulation/match';
import { BattleHistory, PlaybackSession } from '../src/replay';
import { toDisplayEvents } from '../src/presentation/combat-display';
import type { LedgerCombatEvent } from '../src/simulation/combat-types';
import { readyMatch } from './match-helpers';
import { syntheticSystem } from './vfx-ltk-synthetic';
import type { TimelineCue } from '../src/rendering/three-mode/vfx-ltk/timeline';
import type { createLtkRuntime } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { BATCH1_TIMELINES } from '../src/rendering/three-mode/vfx-ltk/batch1-timelines';
import { CUE_END_STOPS, CUE_OVERRIDES } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { mordekaiserAnimationReplay } from './fixtures/mordekaiser-animation-replay';

// Vander is left out: the tests below play him from this index's own synthetic cues.
const RULE_END_CHAMPIONS = ['warwick', 'blitzcrank', 'vi', 'malzahar', 'drmundo'];
// Persistent layers held until a rule event (cue-overrides.ts SUSTAIN_CAPS): each played from its index cue (short, as the
// export gives it) or its champion's override, then held by its cap until the event or a death ends it.
const SUSTAIN_INDEX: Record<string, TimelineCue[]> = {
  leona: [{ system: '8d9a4ccc', event: 'cast-start', delay: 0, duration: 2.8 }],
  loris: [{ system: 'e22b48b0', event: 'cast-start', delay: 0, duration: 0.8 }],
  draven: [{ system: 'd86cc9bc', event: 'cast-start', delay: 0, duration: 1, stopAfter: 0.5 }],
  amumu: [{ system: '56e6971e', event: 'cast-start', delay: 0, duration: 0.9, stopAfter: 0.7 }],
  ekko: [{ system: '5af49b76', event: 'hit', delay: 0, duration: 0.5 }],
};
const SUSTAIN_OVERRIDDEN = ['twitch', 'garen', 'mordekaiser'];
const SINGED_BUFF = 'singed_tft13_singed_base_w_ally_buf';
describe('real 3D renderer catch-up and effect cleanup', () => {
  let core: typeof import('../src/rendering3d'), three: typeof import('three');
  let mounted: Renderer3d | undefined, listener: BoardFeedListener, library: EffectLibrary;
  let callbacks: Map<number, FrameRequestCallback>, now: number, nextId: number;
  let loads: MockInstance<EffectLibrary['load']>, consumes: MockInstance<UnitActionState['consume']>;
  let textureDisposed: ReturnType<typeof vi.fn<() => void>>;
  type DebugPiece = { root: import('three').Object3D; state: UnitActionState; mixer: UnitAnimationMixer; lease: ModelLease; disposed: boolean; form: 'front' | 'back' };
  const debug = () => (window as unknown as { __render3d: { pieces: Map<string, DebugPiece>; scene: import('three').Scene;
    ltk: ReturnType<typeof createLtkRuntime> } }).__render3d;
  const frame: BoardFrame = { rows: 4, columns: 4, hexRadius: 34, origin: { x: 50, y: 50 }, bench: [], dragging: null, fighting: true,
    pieces: [{ id: 'a', definitionId: 'toy', team: 'player', starLevel: 1, x: 150, y: 130, alive: true, visible: true }] };
  const attack = (tick: number): CombatViewEvent => ({ type: 'attack', tick, eventSeq: tick, attackerId: 'a', targetId: 'a' });
  const cast = (tick: number): CombatViewEvent => ({ type: 'cast', tick, eventSeq: tick, sourceId: 'a', targetIds: ['a'], actionSeq: tick,
    completed: true, actualManaSpent: 0, refundedMana: 0, completionCell: { col: 0, row: 0 } });
  async function flush() { for (let i = 0; i < 12; i++) await Promise.resolve(); }
  async function advance(ms = 16) {
    now += ms; const pending = [...callbacks.values()]; callbacks.clear(); pending.forEach(callback => callback(now)); await flush();
  }
  beforeEach(async () => {
    vi.resetModules(); now = 0; nextId = 0; callbacks = new Map(); textureDisposed = vi.fn();
    vi.stubGlobal('window', { devicePixelRatio: 1 }); vi.spyOn(performance, 'now').mockReturnValue(0);
    vi.stubGlobal('location', { search: '?debug3d' });
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callbacks.set(++nextId, callback); return nextId; });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => callbacks.delete(id));
    const manifest = { schemaVersion: 1, models: { ...Object.fromEntries(['toy', 'vander', 'selfcast', 'mordekaiser', 'renata', 'singed', 'ambessa', 'jumper', 'leblanc', 'jinx', ...RULE_END_CHAMPIONS, ...Object.keys(SUSTAIN_INDEX), ...SUSTAIN_OVERRIDDEN, ...Object.keys(BATCH1_TIMELINES)].map(id => [id, { path: `${id}.glb` }])),
      // Listed cast clips (overhead-follow.ts CAST_TRAVEL_CLIPS): Ambessa's chain strike, Smeech's leap on the jumper's skeleton.
      ambessa: { path: 'ambessa.glb', animations: { idle: 'idle', attack: 'attack', cast: 'tft13_ambessa_spellchain_strike', death: 'death' } },
      smeech: { path: 'smeech.glb', animations: { idle: 'idle', attack: 'attack', cast: 'spell', death: 'death' } } },
      effects: { flash: { path: 'flash.json' }, [SINGED_BUFF]: { path: 'buff.json' } },
      actionEffects: { ...Object.fromEntries(['toy', 'vander', 'selfcast', 'kogmaw'].map(id => [id, { attack: ['flash'], cast: ['flash'] }])), singed: { attack: ['flash'], cast: [SINGED_BUFF] } } };
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('manifest.json')) return Response.json(manifest);
      if (url.endsWith('precache.json')) return Response.json({ schemaVersion: 1, files: [] });
      if (url.endsWith('action-bindings.json')) return Response.json({ playback: { flash: { anchor: 'source', delay: 0, maxDuration: 1 }, [SINGED_BUFF]: { anchor: 'target', delay: 0, maxDuration: 1.5 } } });
      return new Response('', { status: 404 });
    }));
    vi.doMock('three', async original => ({ ...await original<typeof import('three')>(), WebGLRenderer: class {
      domElement = { className: '', style: {}, addEventListener() {}, removeEventListener() {}, remove() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) };
      setPixelRatio() {} setSize() {} render() {} clearDepth() {} dispose() {} forceContextLoss() {} initTexture() {} async compileAsync() {}
      getRenderTarget() { return null; } setRenderTarget() {}
    } }));
    three = await import('three'); core = await import('../src/rendering3d');
    const start: TimelineCue = { system: 'start', event: 'cast-start', delay: 0, duration: 1 };
    const hit: TimelineCue = { system: 'hit', event: 'hit', delay: .1, duration: 1 };
    const flight: TimelineCue = { system: 'flight', event: 'projectile', delay: .05, duration: .3, travelSeconds: .3 };
    const ltkIndex = { version: 1, systems: { ...Object.fromEntries(Object.values(BATCH1_TIMELINES).flatMap(cues => cues.map(c => [c.system, c.system + '.json']))),
      // The systems a rule's end stops, LeBlanc's and the status champions' (their cues come from cue-overrides.ts, which wins over this index).
      ...Object.fromEntries([...Object.values(CUE_END_STOPS).flat(), ...['leblanc', ...RULE_END_CHAMPIONS, ...SUSTAIN_OVERRIDDEN].flatMap(id => CUE_OVERRIDES[id]!.map(cue => cue.system)),
        ...Object.values(SUSTAIN_INDEX).flat().map(cue => cue.system)].map(system => [system, system + '.json'])), start: 'start.json', hit: 'hit.json', flight: 'flight.json' },
      assets: { 'synthetic.tex': 'texture.png' }, skills: { ...BATCH1_TIMELINES, selfcast: [start, hit], kogmaw: [start, flight, hit], leblanc: [start], ...Object.fromEntries(RULE_END_CHAMPIONS.map(id => [id, [start]])), ...SUSTAIN_INDEX, ...Object.fromEntries(SUSTAIN_OVERRIDDEN.map(id => [id, [start]])) } };
    vi.doMock('../src/rendering/three-mode/asset-reader', () => ({ createAssetReader: () => ({
      readJson: async (url: string) => url.includes('/vfx-ltk/') ? url.endsWith('/index.json') ? ltkIndex : syntheticSystem()
        : ({ schemaVersion: 2, limits: { maxParticles: 5, maxDuration: 1 }, emitters: [{ kind: 'quad', texture: 'shared.png', emission: { mode: 'burst', count: 1 }, lifetime: 1 }] }),
      readTexture: async () => { const texture = new three.Texture(); texture.addEventListener('dispose', textureDisposed); return texture; },
      readModel: async (url: string) => { const scene = new three.Group(); scene.add(new three.Mesh(new three.BoxGeometry(20, 40, 20), new three.MeshBasicMaterial()));
        const castName = url.endsWith('ambessa.glb') ? 'tft13_ambessa_spellchain_strike' : url.endsWith('smeech.glb') ? 'spell' : 'cast';
        if (!url.endsWith('jumper.glb') && !url.endsWith('smeech.glb')) return { scene, animations: ['idle', 'attack', castName, 'death'].map(name => new three.AnimationClip(name, 1, [])) };
        // Synthetic League-like skeleton: its cast carries the Root bone forward and up (made-up integers).
        const bone = new three.Bone(); bone.name = 'Root'; bone.position.set(0, 10, 0); scene.add(bone);
        const travel = new three.VectorKeyframeTrack('Root.position', [0, 0.5, 1], [0, 10, 0, 0, 60, -40, 0, 10, 0]);
        return { scene, animations: [...['idle', 'attack', 'death'].map(name => new three.AnimationClip(name, 1, [])), new three.AnimationClip(castName, 1, [travel])] }; },
      dispose() {},
    }) }));
    const libraries = await import('../src/rendering/three-mode/effect-library'), create = libraries.createEffectLibrary;
    vi.spyOn(libraries, 'createEffectLibrary').mockImplementation((...args) => { library = create(...args); loads = vi.spyOn(library, 'load'); return library; });
    consumes = vi.spyOn(core.UnitActionState.prototype, 'consume');
    const renderer = await import('../src/rendering/three-mode/placeholder-renderer');
    renderer.useBoardFeed({ subscribe(next) { listener = next; return () => {}; }, controls: () => null as never });
    mounted = await renderer.mountRenderer3d({ clientWidth: 800, clientHeight: 600, append() {} } as unknown as HTMLElement, { assetBase: '/synthetic/' });
    listener.frame(frame); await flush(); await advance();
  });
  afterEach(() => {
    mounted?.dispose(); mounted = undefined; vi.restoreAllMocks(); vi.unstubAllGlobals();
    vi.doUnmock('three'); vi.doUnmock('../src/rendering/three-mode/asset-reader'); vi.resetModules();
  });

  it('a melee swing sped up to fit its attack interval hands the runtime its sped-up cue times; a ranged attack the rules land keeps its own (12-09)', async () => {
    const board: BoardFrame = { ...frame, pieces: [{ ...frame.pieces[0], definitionId: 'selfcast' }, { ...frame.pieces[0], id: 'b', team: 'enemy', x: 250 }] };
    listener.frame(board); await flush(); await advance();
    const plays = vi.spyOn(debug().ltk, 'play');
    const attackOptions = () => plays.mock.calls.filter(call => call[3] === 'attack').map(call => call[4] as { release?: { atSeconds: number; clipSeconds: number; tailSpeed: number; paced?: true } } | undefined);
    // Attacks 0.5 s apart: the 1 s synthetic swing plays in 0.9 of that, so its cues come 0.45 / 1 as early.
    for (const tick of [10, 20, 30]) { listener.events([{ type: 'attack', tick, eventSeq: tick, attackerId: 'a', targetId: 'b' }]); await advance(500); }
    const melee = attackOptions().at(-1)?.release;
    expect(melee).toMatchObject({ clipSeconds: 1, paced: true });
    expect(melee!.atSeconds).toBeCloseTo(0.45, 6); expect(melee!.tailSpeed).toBeCloseTo(1 / 0.45, 6);
    // The same swing with the rules' landing (a ranged hero's attackLaunched): no sped-up times, its landing times it.
    plays.mockClear();
    listener.events([{ type: 'attack', tick: 40, eventSeq: 40, attackerId: 'a', targetId: 'b' },
      { type: 'attackLaunched', tick: 40, eventSeq: 41, attackerId: 'a', targetId: 'b', arrivalTick: 44, projectile: 'flight', critical: false } as unknown as CombatViewEvent]);
    await advance(500);
    const ranged = attackOptions().at(-1) as { release?: unknown; landing?: unknown } | undefined;
    expect(ranged?.landing).toBeDefined(); expect(ranged?.release).toBeUndefined();
  });

  it('a batch 2 ranged hero (Jinx): a sped-up plain swing reaches the runtime through the bridge with its sped-up times; one the rules land does not (12-09)', async () => {
    const board: BoardFrame = { ...frame, pieces: [{ ...frame.pieces[0], definitionId: 'jinx' }, { ...frame.pieces[0], id: 'b', team: 'enemy', x: 250 }] };
    listener.frame(board); await flush(); await advance();
    const plays = vi.spyOn(debug().ltk, 'play');
    const last = () => plays.mock.calls.filter(call => call[3] === 'attack').at(-1)?.[4] as { skill?: string; release?: { atSeconds: number; paced?: true }; landing?: unknown } | undefined;
    for (const tick of [10, 20, 30]) { listener.events([{ type: 'attack', tick, eventSeq: tick, attackerId: 'a', targetId: 'b' }]); await advance(500); }
    // The bridge's own play (skill 'jinx') carries the sped-up times: the path reaches the runtime.
    expect(last()).toMatchObject({ skill: 'jinx', release: { paced: true } }); expect(last()!.release!.atSeconds).toBeCloseTo(0.45, 6);
    plays.mockClear();
    listener.events([{ type: 'attack', tick: 40, eventSeq: 40, attackerId: 'a', targetId: 'b' },
      { type: 'attackLaunched', tick: 40, eventSeq: 41, attackerId: 'a', targetId: 'b', arrivalTick: 44, projectile: 'flight', critical: false } as unknown as CombatViewEvent]);
    await advance(500);
    expect(last()?.skill).toBe('jinx'); expect(last()?.landing).toBeDefined(); expect(last()?.release).toBeUndefined();
  });

  it('batch 1: catches up Zeri attack forms, plays only her third-attack beam and resets at the round boundary', async () => {
    const board: BoardFrame = { ...frame, pieces: [{ ...frame.pieces[0], definitionId: 'zeri' },
      { ...frame.pieces[0], id: 'b', team: 'enemy', x: 250 }] };
    listener.frame({ ...board, fighting: false }); await debug().ltk.warm('zeri'); await flush(); listener.frame(board); loads.mockClear();
    const events = [1, 2, 10].map((tick, i) => ({ type: 'attack', tick, eventSeq: i, attackerId: 'a', targetId: 'b' } as const));
    const before = structuredClone(events); listener.events(events);
    expect(debug().ltk.queued).toBe(2); expect(loads).not.toHaveBeenCalled();
    await advance(250); await advance(30);
    expect(debug().scene.children.filter(o => o.name === 'ltk-vfx').map(o => o.userData.ltkSystem)).toEqual(['d160dfa9']);
    expect(events).toEqual(before);
    listener.frame({ ...board, fighting: false }); expect(debug().ltk.queued).toBe(0); expect(debug().ltk.active).toBe(0);
    listener.frame(board); listener.events([{ ...events[0], eventSeq: 0 }]); await advance(250); await advance(30);
    expect(debug().scene.children.filter(o => o.name === 'ltk-vfx').map(o => o.userData.ltkSystem)).toEqual(['215abe6e']);
  });

  it('shows Renata\'s shield as her rocket reaches the ally, not with the cast (11-07 field: a frame before the cast)', async () => {
    const board: BoardFrame = { ...frame, pieces: [{ ...frame.pieces[0], id: 'r', definitionId: 'renata' },
      { ...frame.pieces[0], id: 's', x: 200 }, { ...frame.pieces[0], id: 'f', team: 'enemy', x: 250 }] };
    listener.frame(board); await flush();
    const play = vi.spyOn(debug().ltk, 'play');
    const shield = (targetId: string) => ({ type: 'shieldLayerChanged', tick: 1, eventSeq: 2, reason: 'granted', remaining: 10, targetId,
      key: JSON.stringify(['combat', 'r', 'ability', 'renata-ability', 'r', 0, null, targetId, 'source']) }) as unknown as DisplayCombatEvent;
    const renataCast = { ...cast(1), sourceId: 'r', targetIds: ['f'] } as DisplayCombatEvent;
    const delays = () => play.mock.calls.filter(args => args[0] === 'renata' && args[3] === 'passive').map(args => (args[4] as { delay: number }).delay);
    // The ally stands halfway along the flight: launch (0.3 s) plus half the 0.6 s flight.
    listener.events([shield('s'), renataCast]);
    expect(delays()).toHaveLength(1); expect(delays()[0]).toBeCloseTo(0.6);
    // Renata herself is where the rocket starts; a shield with no cast in its batch keeps the old timing.
    play.mockClear(); listener.events([renataCast, shield('r')]); expect(delays()).toEqual([0.3]);
    play.mockClear(); listener.events([shield('s')]); expect(delays()).toEqual([0]);
  });

  it.each(Object.keys(BATCH1_TIMELINES))('batch 1: sequence rollback preserves animation and death cleanup for %s', async champion => {
    const board: BoardFrame = { ...frame, pieces: [{ ...frame.pieces[0], definitionId: champion }] };
    listener.frame({ ...board, fighting: false }); await debug().ltk.warm(champion); await flush(); listener.frame(board);
    listener.events([cast(100)]);
    const piece = debug().pieces.get('a')!, consume = vi.spyOn(piece.state, 'consume').mockClear();
    const play = vi.spyOn(debug().ltk, 'play'), stop = vi.spyOn(debug().ltk, 'stopUnit');
    const events = [attack(100), attack(1), cast(2), { type: 'death', unitId: 'a', tick: 3, eventSeq: 3 }] as DisplayCombatEvent[];
    const before = structuredClone(events);
    // Deliver separately so every rollback event is current for ordinary effect playback.
    for (const event of events) listener.events([event]);
    expect(consume.mock.calls.map(([event]) => event)).toEqual(events);
    expect(piece.state.output.state).toBe('death');
    expect(stop).toHaveBeenCalledExactlyOnceWith('a');
    expect(play).not.toHaveBeenCalled();
    expect(debug().ltk.queued).toBe(0); expect(debug().ltk.active).toBe(0);
    expect(events).toEqual(before);
  });

  it('batch 1: interrupted casts suppress only batch 1 effects and still play other champions\' casts', async () => {
    const board: BoardFrame = { ...frame, pieces: [{ ...frame.pieces[0], definitionId: 'vander' }] };
    listener.frame({ ...board, fighting: false }); await debug().ltk.warm('vander'); await flush(); listener.frame(board);
    const play = vi.spyOn(debug().ltk, 'play');
    listener.events([{ ...cast(1), completed: false, castIndex: 1 } as DisplayCombatEvent]);
    listener.events([{ ...cast(2), castIndex: 2 } as DisplayCombatEvent]);
    expect(play.mock.calls.map(args => [args[0], args[3]])).toEqual([['vander', 'cast'], ['vander', 'cast']]);
    listener.frame({ ...board, fighting: false, pieces: [{ ...board.pieces[0], definitionId: 'twitch' }] });
    await debug().ltk.warm('twitch'); await flush();
    listener.frame({ ...board, pieces: [{ ...board.pieces[0], definitionId: 'twitch' }] }); play.mockClear();
    const piece = debug().pieces.get('a')!, consume = vi.spyOn(piece.state, 'consume').mockClear();
    const interrupted = { ...cast(1), completed: false } as DisplayCombatEvent;
    listener.events([interrupted]);
    expect(consume).toHaveBeenCalledExactlyOnceWith(interrupted);
    expect(play).not.toHaveBeenCalled(); expect(debug().ltk.queued).toBe(0);
    listener.events([attack(2)]);
    expect(play).toHaveBeenCalledWith('twitch', 'a', ['a'], 'attack', undefined);
  });

  it('a cast fed tick by tick starts at once, as before; one from long before in a catch-up batch starts nothing now', async () => {
    const board: BoardFrame = { ...frame, pieces: [{ ...frame.pieces[0], definitionId: 'mordekaiser' }] };
    listener.frame(board); await flush();
    const piece = debug().pieces.get('a')!;
    // Fed on its own tick: the cast starts now.
    listener.events([cast(5)]);
    expect(piece.state.output.state).toBe('cast');
    for (let i = 0; i < 40; i++) await advance(100);
    expect(piece.state.output.state).toBe('idle');
    // A batch catching up from long before (a view joining mid-combat, a slow frame): its old cast starts no cast now,
    // while an attack on its last tick does.
    listener.events([cast(20), { type: 'attack', tick: 60, eventSeq: 60, attackerId: 'a', targetId: 'b' } as unknown as DisplayCombatEvent]);
    expect(piece.state.output.state).toBe('attack');
    for (let i = 0; i < 40; i++) await advance(100);
    expect(piece.state.output.state).toBe('idle');
    listener.events([cast(100), { type: 'effectTriggered', tick: 140, eventSeq: 140, ownerId: '', sourceKind: 'item', sourceDefinitionId: '', targetId: '' } as unknown as DisplayCombatEvent]);
    expect(piece.state.output.state).toBe('idle');
    // An old wind-up likewise.
    listener.events([{ type: 'attackWindup', tick: 150, eventSeq: 150, attackerId: 'a', targetId: 'b', launchTick: 155 } as unknown as DisplayCombatEvent,
      { type: 'effectTriggered', tick: 190, eventSeq: 190, ownerId: '', sourceKind: 'item', sourceDefinitionId: '', targetId: '' } as unknown as DisplayCombatEvent]);
    expect(piece.state.output.state).toBe('idle');
  });

  it('a few ticks released at once (a slow frame, a watched board\'s buffer) still start the cast on their first tick', async () => {
    const board: BoardFrame = { ...frame, pieces: [{ ...frame.pieces[0], definitionId: 'mordekaiser' }] };
    listener.frame(board); await flush();
    const piece = debug().pieces.get('a')!;
    listener.events([cast(10), { type: 'effectTriggered', tick: 13, eventSeq: 13, ownerId: '', sourceKind: 'item', sourceDefinitionId: '', targetId: '' } as unknown as DisplayCombatEvent]);
    expect(piece.state.output.state).toBe('cast');
  });

  it('cast index and branch come from the cast event: joining mid-combat and a cast landing on a held stun stay in step', async () => {
    const board: BoardFrame = { ...frame, pieces: [{ ...frame.pieces[0], definitionId: 'vander' }] };
    listener.frame({ ...board, fighting: false }); await debug().ltk.warm('vander'); await flush(); listener.frame(board);
    const play = vi.spyOn(debug().ltk, 'play'), piece = debug().pieces.get('a')! as DebugPiece & { castIndex: number };
    const ruled = (tick: number, castIndex: number, branch: string) => ({ ...cast(tick), castIndex, branch: { castIndex, branch } }) as DisplayCombatEvent;
    // Joined after two casts: the first cast seen is the rule's third, and that is what both the vfx and the pose read.
    listener.events([ruled(3, 3, 'rocket')]);
    expect(play.mock.calls.at(-1)?.slice(3, 5)).toEqual(['cast', { variant: undefined, branch: 'rocket' }]);
    expect(piece.castIndex).toBe(3);
    // A cast that arrives while the stun pose is still held plays no clip, and nothing is counted, so the next cast is
    // still the rule's own number and branch (11-12 table: a skipped cast used to leave the pose one step behind).
    piece.state.stun(); listener.events([ruled(4, 4, 'zap')]); piece.state.recover();
    listener.events([ruled(5, 5, 'chompers')]);
    expect(play.mock.calls.at(-1)?.slice(3, 5)).toEqual(['cast', { variant: undefined, branch: 'chompers' }]);
    expect(piece.castIndex).toBe(5);
    // An older replay without the fields: index 0 (no rotation guess) and no branch.
    listener.events([cast(6)]);
    expect(play.mock.calls.at(-1)?.slice(3, 5)).toEqual(['cast', undefined]); expect(piece.castIndex).toBe(0);
  });

  it('batch 1: Leona self buff releases its slots and explodes from status expiration before the animation filter', async () => {
    const board: BoardFrame = { ...frame, pieces: [{ ...frame.pieces[0], definitionId: 'leona' },
      { ...frame.pieces[0], id: 'b', team: 'enemy', x: 250 }] };
    listener.frame({ ...board, fighting: false }); await debug().ltk.warm('leona'); await flush(); listener.frame(board); loads.mockClear();
    listener.events([{ ...cast(1), targetIds: [] } as DisplayCombatEvent]); await advance();
    // Her burst (dda108d2) also plays at the cast now, as at the end (batch1-timelines.ts leona; fitted, not original data).
    expect(debug().scene.children.filter(o => o.name === 'ltk-vfx').map(o => o.userData.ltkSystem)).toEqual(['8d9a4ccc', 'dda108d2']);
    const castBurst = debug().scene.children.find(o => o.name === 'ltk-vfx' && o.userData.ltkSystem === 'dda108d2')!;
    listener.events([
      { type: 'statusChanged', eventSeq: 2, tick: 61, targetId: 'a', kind: 'damage-reduction', effectiveMagnitudeBps: 0, reason: 'expired' },
      { type: 'packetDamage', eventSeq: 3, tick: 61, sourceId: 'a', targetId: 'b', damageType: 'magic', hit: true, hpDamage: 10, absorbed: 0, critical: false, killingPacket: false },
    ]);
    // The cast's burst has released its slot by now (nothing active), so the end burst is a new run, not a leftover.
    expect(debug().ltk.active).toBe(0); expect(debug().ltk.queued).toBe(2); await advance();
    expect(debug().scene.children.filter(o => o.name === 'ltk-vfx').map(o => o.userData.ltkSystem)).toEqual(['dda108d2', '6f29051a']);
    expect(debug().scene.children.includes(castBurst)).toBe(false);
    expect(loads).not.toHaveBeenCalled();
  });

  // Through the real event loop (not the handler alone): the end signal passes the animation-event gate and stops the
  // listed visuals, which otherwise play their own life (11-15: written after the gate, these stops never ran).
  it.each([
    ['twitch', 'twitch-volley', ['900dd2d2'], []],
    // Her chain (29d01632) runs from her primary target 'b' to the other bound enemy 'c' (11-25), and ends on them.
    ['leblanc', 'leblanc-chain', ['29d01632', '4ea54e59', 'ed58bcfc', '898ab758', '1b624dee'], ['b', 'c']],
  ] as const)('%s: abilityEffectEnded %s stops its visuals through the event loop', async (champion, effect, stopped, targetIds) => {
    const board: BoardFrame = { ...frame, pieces: [{ ...frame.pieces[0], definitionId: champion },
      { ...frame.pieces[0], id: 'b', team: 'enemy', x: 250 }, { ...frame.pieces[0], id: 'c', team: 'enemy', x: 350 }] };
    listener.frame({ ...board, fighting: false }); await debug().ltk.warm(champion); await flush(); listener.frame(board);
    const shown = () => debug().scene.children.filter(o => o.name === 'ltk-vfx').map(o => o.userData.ltkSystem as string);
    listener.events([{ ...cast(1), targetIds: champion === 'twitch' ? ['a'] : ['b', 'c'] } as DisplayCombatEvent]);
    for (let i = 0; i < 80; i++) await advance(25);
    const before = shown();
    for (const system of stopped) expect(before).toContain(system);
    listener.events([{ type: 'abilityEffectEnded', tick: 41, eventSeq: 9, unitId: 'a', effect, targetIds: [...targetIds] } as unknown as DisplayCombatEvent]);
    // A stopped run lingers at most half a second for its particles to die.
    for (let i = 0; i < 30; i++) await advance(25);
    const after = shown();
    for (const system of stopped) expect(after).not.toContain(system);
  });

  // Through the real event loop (not the handler alone): each rule's end passes the animation-event gate and stops the
  // visuals listed for it (cue-overrides.ts CUE_RULE_STOPS / CUE_END_STOPS), which otherwise play their own life
  // (11-15: written after the gate, these stops never ran).
  const shieldEnd = (ability: string): DisplayCombatEvent => ({ type: 'shieldLayerChanged', tick: 41, eventSeq: 9, reason: 'expired', remaining: 0,
    targetId: 'a', key: JSON.stringify(['standalone', 'a', 'ability', ability, 'a', 0, null, 'a', 'source']) }) as unknown as DisplayCombatEvent;
  it.each([
    ['warwick', '8c054bed', { type: 'bloodFrenzyChanged', tick: 41, eventSeq: 9, unitId: 'a', active: false, permanent: false }],
    ['blitzcrank', 'fc783cba', shieldEnd('blitzcrank-ability')],
    ['vi', '9614ffb4', shieldEnd('vi-ability')],
    ['malzahar', '88a717e0', { type: 'statusChanged', tick: 41, eventSeq: 9, targetId: 'b', kind: 'shred', effectiveMagnitudeBps: 0, reason: 'expired' }],
  ] as const)('%s: the rule\'s end stops %s through the event loop', async (champion, system, end) => {
    const board: BoardFrame = { ...frame, pieces: [{ ...frame.pieces[0], definitionId: champion },
      { ...frame.pieces[0], id: 'b', team: 'enemy', x: 250 }] };
    listener.frame({ ...board, fighting: false }); await debug().ltk.warm(champion); await flush(); listener.frame(board);
    const shown = () => debug().scene.children.filter(o => o.name === 'ltk-vfx').map(o => o.userData.ltkSystem as string);
    listener.events([{ ...cast(1), targetIds: ['b'] } as DisplayCombatEvent]);
    for (let i = 0; i < 40; i++) await advance(25);
    expect(shown()).toContain(system);
    listener.events([end as unknown as DisplayCombatEvent]);
    // A stopped run lingers at most half a second for its particles to die.
    for (let i = 0; i < 30; i++) await advance(25);
    expect(shown()).not.toContain(system);
  });

  // Every persistent layer of SUSTAIN_CAPS played through the real loop: held past its export's short cue, ended by its rule
  // event (within the stop's half second), and gone at once when the unit carrying it dies.
  const shield = (ability: string, tick: number): DisplayCombatEvent => ({ type: 'shieldLayerChanged', tick, eventSeq: tick, reason: 'expired', remaining: 0,
    targetId: 'a', key: JSON.stringify(['standalone', 'a', 'ability', ability, 'a', 0, null, 'a', 'source']) }) as unknown as DisplayCombatEvent;
  const SUSTAIN_CASES: { champion: string; system: string; on: 'a' | 'b'; end?: (tick: number) => DisplayCombatEvent; held?: number }[] = [
    { champion: 'leona', system: '8d9a4ccc', on: 'a', end: tick => ({ type: 'statusChanged', tick, eventSeq: tick, targetId: 'a', kind: 'damage-reduction', effectiveMagnitudeBps: 0, reason: 'expired' }) as unknown as DisplayCombatEvent },
    { champion: 'loris', system: 'e22b48b0', on: 'a', end: tick => shield('loris-ability', tick) },
    { champion: 'garen', system: 'ea21ae27', on: 'a', end: tick => shield('garen-ability', tick) },
    { champion: 'twitch', system: '2beb0657', on: 'a', end: tick => ({ type: 'abilityEffectEnded', tick, eventSeq: tick, unitId: 'a', effect: 'twitch-volley', targetIds: [] }) as unknown as DisplayCombatEvent },
    { champion: 'leblanc', system: 'acd84091', on: 'a', end: tick => ({ type: 'abilityEffectEnded', tick, eventSeq: tick, unitId: 'a', effect: 'leblanc-chain', targetIds: ['b'] }) as unknown as DisplayCombatEvent },
    { champion: 'draven', system: 'd86cc9bc', on: 'a' },
    { champion: 'amumu', system: '56e6971e', on: 'a' },
  ];
  const sustainBoard = async (champion: string, held = 3.5) => {
    const board: BoardFrame = { ...frame, pieces: [{ ...frame.pieces[0], definitionId: champion }, { ...frame.pieces[0], id: 'b', team: 'enemy', x: 250 }] };
    listener.frame({ ...board, fighting: false }); await debug().ltk.warm(champion); await flush(); listener.frame(board);
    listener.events([{ ...cast(1), targetIds: ['b'] } as DisplayCombatEvent]);
    // Past every short cue the export gives these layers (the longest, Leona's, is 2.8 s).
    for (let i = 0; i < held * 40; i++) await advance(25);
  };
  const sustainShown = () => debug().scene.children.filter(o => o.name === 'ltk-vfx').map(o => o.userData.ltkSystem as string);
  it.each(SUSTAIN_CASES.filter(c => c.end))('$champion $system: held past its short cue until its rule event ends it', async ({ champion, system, end }) => {
    await sustainBoard(champion);
    expect(sustainShown()).toContain(system);
    listener.events([end!(80)]);
    for (let i = 0; i < 30; i++) await advance(25);
    expect(sustainShown()).not.toContain(system);
  });
  it.each(SUSTAIN_CASES)('$champion $system: gone at once when the unit carrying it dies', async ({ champion, system, on, held }) => {
    await sustainBoard(champion, held);
    expect(sustainShown()).toContain(system);
    listener.events([{ type: 'death', tick: 80, eventSeq: 80, unitId: on } as unknown as DisplayCombatEvent]);
    await advance(25);
    expect(sustainShown()).not.toContain(system);
  });

  it('drmundo: his cast and buff systems end with his timed form (at his closing blast\'s tick), not at his heal\'s end', async () => {
    const board: BoardFrame = { ...frame, pieces: [{ ...frame.pieces[0], definitionId: 'drmundo' },
      { ...frame.pieces[0], id: 'b', team: 'enemy', x: 250 }] };
    listener.frame({ ...board, fighting: false }); await debug().ltk.warm('drmundo'); await flush(); listener.frame(board);
    const stop = vi.spyOn(debug().ltk, 'stopSystems');
    const heal = (tick: number, eventSeq: number) => ({ type: 'heal', tick, eventSeq, targetId: 'a', actual: 10,
      shares: [{ sourceId: 'a', sourceKind: 'ability', definitionId: 'drmundo', delivery: 'ability', actual: 10 }] }) as unknown as DisplayCombatEvent;
    listener.events([{ ...cast(1), targetIds: ['b'] } as DisplayCombatEvent]);
    listener.events([heal(11, 2)]);
    listener.events([{ type: 'abilityEffectEnded', tick: 51, eventSeq: 3, unitId: 'a', effect: 'drmundo-heal', targetIds: [] } as unknown as DisplayCombatEvent]);
    expect(stop).not.toHaveBeenCalledWith('a', ['5443cd9f', '4caada37']);
    listener.events([{ type: 'manaChanged', tick: 56, eventSeq: 4, targetId: 'b', before: 0, after: 10 } as unknown as DisplayCombatEvent]);
    expect(stop).toHaveBeenCalledWith('a', ['5443cd9f', '4caada37']);
  });

  it('vander: the brace\'s end reaches the runtime through the event loop', async () => {
    const stop = vi.spyOn(debug().ltk, 'stopSystems');
    listener.events([{ type: 'abilityEffectEnded', tick: 41, eventSeq: 9, unitId: 'a', effect: 'vander-brace', targetIds: [] } as unknown as DisplayCombatEvent]);
    expect(stop).toHaveBeenCalledExactlyOnceWith('a', ['68e8ca37']);
  });

  it('warwick: a frenzied attack whose swing is squeezed into its interval plays its claws at the swing\'s speed', async () => {
    const board: BoardFrame = { ...frame, pieces: [{ ...frame.pieces[0], definitionId: 'warwick' }, { ...frame.pieces[0], id: 'b', team: 'enemy', x: 250 }] };
    listener.frame({ ...board, fighting: false }); await debug().ltk.warm('warwick'); await flush(); listener.frame(board); await flush();
    const play = vi.spyOn(debug().ltk, 'play');
    const attack = (tick: number) => ({ type: 'attack', tick, eventSeq: tick, attackerId: 'a', targetId: 'b' }) as unknown as DisplayCombatEvent;
    listener.events([{ type: 'bloodFrenzyChanged', tick: 1, eventSeq: 1, unitId: 'a', active: true, permanent: false } as unknown as DisplayCombatEvent]);
    listener.events([attack(10)]); await advance(600);
    listener.events([attack(20)]);
    const attacks = play.mock.calls.filter(call => call[3] === 'attack').map(call => (call[4] as { speed?: number; variant?: string } | undefined));
    expect(attacks).toHaveLength(2);
    // The first has no observed interval yet: its 1 s clip plays at its own length. The second: 1 s squeezed into 0.9 of 0.5 s.
    expect(attacks[0]!.speed).toBeUndefined();
    expect(attacks[1]!.speed).toBeCloseTo(1 / (0.5 * 0.9), 6);
    expect(attacks.map(options => options!.variant)).toEqual(['empowered', 'empowered-alt']);
  });

  it('a squeezed swing the model retimes by its release hands no swing speed to its cues (the release times them)', async () => {
    // Warwick's plain attacks (no frenzy) go through the effect bridge that hands swing speeds on.
    const board: BoardFrame = { ...frame, pieces: [{ ...frame.pieces[0], definitionId: 'warwick' }, { ...frame.pieces[0], id: 'b', team: 'enemy', x: 250 }] };
    listener.frame({ ...board, fighting: false }); await debug().ltk.warm('warwick'); await flush(); listener.frame(board); await flush();
    // A model with an attack release: a squeezed swing plays its head and tail at their own speeds (release), not one speed.
    (debug().pieces.get('a')!.mixer as unknown as { metadata: Record<string, unknown> }).metadata.attackRelease = { clipSeconds: 0.4, windupRatio: 0.4, baseIntervalSeconds: 1 };
    const swing = vi.spyOn(debug().ltk, 'play');
    const attack = (tick: number) => ({ type: 'attack', tick, eventSeq: tick, attackerId: 'a', targetId: 'b' }) as unknown as DisplayCombatEvent;
    listener.events([attack(10)]); await advance(600);
    listener.events([attack(20)]);
    const piece = debug().pieces.get('a')!;
    expect(piece.state.output.state).toBe('attack');
    expect(piece.state.output.playback?.release).toBeDefined(); // squeezed, and retimed by its release
    const speeds = swing.mock.calls.filter(call => call[3] === 'attack').map(call => (call[4] as { speed?: number } | undefined)?.speed);
    expect(speeds.length).toBeGreaterThan(0);
    for (const speed of speeds) expect(speed ?? 1).toBe(1);
  });

  it('vander: his strike\'s hit plays on his first attack after his cast, not with the cast, and only once', async () => {
    const board: BoardFrame = { ...frame, pieces: [{ ...frame.pieces[0], definitionId: 'vander' }, { ...frame.pieces[0], id: 'b', team: 'enemy', x: 250 }] };
    listener.frame({ ...board, fighting: false }); await debug().ltk.warm('vander'); await flush(); listener.frame(board);
    const play = vi.spyOn(debug().ltk, 'play');
    const strikes = () => play.mock.calls.filter(call => (call[4] as { skill?: string } | undefined)?.skill === 'vander-strike');
    const attack = (tick: number) => ({ type: 'attack', tick, eventSeq: tick, attackerId: 'a', targetId: 'b' }) as unknown as DisplayCombatEvent;
    listener.events([{ ...cast(1), targetIds: ['a'] } as DisplayCombatEvent]);
    expect(strikes()).toEqual([]);
    listener.events([{ type: 'abilityEffectEnded', tick: 51, eventSeq: 2, unitId: 'a', effect: 'vander-brace', targetIds: [] } as unknown as DisplayCombatEvent]);
    listener.events([attack(52)]);
    expect(strikes()).toEqual([['vander', 'a', ['b'], 'cast', { skill: 'vander-strike' }]]);
    listener.events([attack(80)]);
    expect(strikes()).toHaveLength(1);
    // A wound-up strike: nothing on its wind-up, its hit on the launch.
    listener.events([{ ...cast(90), targetIds: ['a'] } as DisplayCombatEvent]);
    listener.events([{ type: 'attackWindup', tick: 140, eventSeq: 140, attackerId: 'a', targetId: 'b', launchTick: 151 } as unknown as DisplayCombatEvent]);
    expect(strikes()).toHaveLength(1);
    listener.events([attack(151)]);
    expect(strikes()).toHaveLength(2);
  });

  it.each([false, true])('batch 1: Lux self/ally shield uses one form and no self projectile (self=%s)', async self => {
    const board: BoardFrame = { ...frame, pieces: [{ ...frame.pieces[0], definitionId: 'lux' },
      { ...frame.pieces[0], id: 'b', x: 250 }] };
    listener.frame({ ...board, fighting: false }); await debug().ltk.warm('lux'); await flush(); listener.frame(board); loads.mockClear();
    listener.events([{ ...cast(1), targetIds: [self ? 'a' : 'b'] } as DisplayCombatEvent]);
    expect(debug().ltk.queued).toBe(self ? 1 : 2); await advance();
    expect(debug().scene.children.filter(o => o.name === 'ltk-vfx').map(o => o.userData.ltkSystem)).toEqual([self ? '44c9516a' : 'f2d605de']);
    expect(loads).not.toHaveBeenCalled();
  });

  it('keeps the authoritative form while movement crosses deployment rows', async () => {
    listener.frame({ ...frame, pieces: [{ ...frame.pieces[0], form: 'melee', y: -1000 }] }); await advance();
    expect(debug().pieces.get('a')!.form).toBe('front');
    listener.frame({ ...frame, pieces: [{ ...frame.pieces[0], form: 'melee', y: 2000 }] }); await advance();
    expect(debug().pieces.get('a')!.form).toBe('front');
    listener.frame({ ...frame, pieces: [{ ...frame.pieces[0], form: 'ranged', y: 130 }] }); await advance();
    expect(debug().pieces.get('a')!.form).toBe('back');
  });

  it.each([false, true])('uses attack spacing through Mordekaiser cast endings (skill feel=%s)', async skillFeel => {
    vi.stubGlobal('location', { search: skillFeel ? '?debug3d' : '?debug3d&skillfx=off' });
    listener.frame({ ...frame, pieces: [{ ...frame.pieces[0], definitionId: 'mordekaiser' }] });
    await flush();
    const piece = debug().pieces.get('a')!;
    expect(piece.lease.placeholder).toBe(false);
    // Synthetic clips on the real renderer's mixer; no model files or WebGL context are required.
    const swingClip = piece.lease.animations.find(c => c.name === 'attack')!;
    swingClip.duration = 3;
    piece.lease.animations.find(c => c.name === 'cast')!.duration = 2.6;
    const completed: number[] = [];
    const swing = piece.mixer.mixer.clipAction(swingClip);
    for (const tick of mordekaiserAnimationReplay()) {
      const previous = piece.state.output.state;
      listener.events!(tick.events);
      await advance(50);
      // His cast holds off his swings only until his claw lands (CAST_PROTECT_SECONDS): the attack 1.85 s after it swings.
      if (tick.tick === 38) expect(piece.state.output.state).toBe('attack');
      if (tick.tick === 75) {
        expect(piece.state.output.playback?.clips).toEqual(['attack']);
        expect(piece.state.output.playback!.durationSeconds).toBeLessThan(1.85);
      }
      if (previous === 'attack' && piece.state.output.state === 'idle') {
        expect(swing.paused).toBe(true); expect(swing.time).toBeCloseTo(3);
        completed.push(tick.tick);
      }
    }
    expect(completed.length).toBeGreaterThanOrEqual(4);
  });

  // Fable 11-13: a cue the timeline cannot map is played without, not the whole cast (before, the last two fell back whole):
  // with no target only the start plays; a flight from the caster to itself is left out and its landing hit plays at launch.
  it.each([
    { champion: 'selfcast', targets: ['a'], converted: true, shown: ['start', 'hit'] },
    { champion: 'selfcast', targets: [], converted: true, shown: ['start'] },
    { champion: 'kogmaw', targets: ['a'], converted: true, shown: ['start', 'hit'] },
  ])('online replay keeps self targets and plays what it can map: $champion / $targets', async ({ champion, targets, converted, shown }) => {
    // Synthetic legacy IDs have no champion-specific skill-feel trimming entries.
    vi.stubGlobal('location', { search: '?debug3d&skillfx=off' });
    const board = { ...frame, pieces: [{ ...frame.pieces[0], definitionId: champion }] };
    listener.frame({ ...board, fighting: false }); await debug().ltk.warm(champion); await flush();
    listener.frame(board); loads.mockClear();
    const initial = { combatId: 'self-cast', tick: 0, maxTicks: 20, status: 'running', result: null, board: { rows: 4, columns: 4 },
      units: [{ id: 'a', definitionId: champion, team: 'player', starLevel: 1, hp: 100, maxHp: 100, mana: 0, maxMana: 100,
        alive: true, shield: 0, targetId: null, cell: { col: 0, row: 0 }, attackRange: 1 }] } as CombatViewState;
    const event = { ...cast(1), targetIds: targets } as CombatViewEvent;
    const replay: CombatReplay = { initial, ticks: [{ tick: 1, events: [event] }], terminal: { ...initial, tick: 1 } };
    const before = structuredClone(replay), client = { send: vi.fn() } as unknown as GameClient;
    const session = new RemoteSession(client, createMatch(), () => 0); session.receiveReplay(replay);
    const authoritative = session.state;
    const events = session.advanceDisplay(REPLAY_OPENING_MS); // Advance the opening transition using synthetic time.
    expect(events).toContainEqual(event);
    listener.events!(events);
    expect(debug().ltk.queued).toBe(converted ? shown.length : 0);
    await advance(16); await advance(100);
    if (converted) {
      expect(loads).not.toHaveBeenCalled();
      expect(debug().scene.children.filter(o => o.name === 'ltk-vfx').map(o => o.userData.ltkSystem)).toEqual(shown);
    } else {
      expect(loads).toHaveBeenCalledExactlyOnceWith('flash', 1, undefined, { quadReach: 2 });
      expect(debug().ltk.active).toBe(0); expect(debug().ltk.queued).toBe(0);
      expect(debug().scene.children.filter(o => o.name === 'ltk-vfx')).toEqual([]);
    }
    expect(session.displayLog).toContainEqual(event); expect(session.state).toBe(authoritative);
    expect(client.send).not.toHaveBeenCalled(); expect(replay).toEqual(before);
  });

  it.each([false, true])('Singed\'s ally buff plays without its fixed-axis rays, on the ally\'s feet (skill feel=%s)', async skillFeel => {
    vi.stubGlobal('location', { search: skillFeel ? '?debug3d' : '?debug3d&skillfx=off' });
    const board: BoardFrame = { ...frame, pieces: [{ ...frame.pieces[0], definitionId: 'singed' }, { ...frame.pieces[0], id: 'b', x: 250 }] };
    listener.frame({ ...board, fighting: false }); await flush(); listener.frame(board); loads.mockClear();
    listener.events([{ ...cast(1), targetIds: ['b'] } as DisplayCombatEvent]);
    for (let i = 0; i < 6; i++) await advance(100);
    expect(loads).toHaveBeenCalledWith(SINGED_BUFF, 1.5, 120, { quadReach: 2, omitKinds: ['ray'] });
    expect(loads.mock.calls.filter(([id]) => id === SINGED_BUFF).every(call => call[3]?.omitKinds?.includes('ray'))).toBe(true);
  });

  // User 11-11: the bar stayed put while the model moved. Bars, star row and stun ring follow the drawn body.
  type Over = { overhead: { object: import('three').Object3D }; root: import('three').Object3D };
  const over = (id: string) => debug().pieces.get(id) as unknown as Over;
  // Fable 11-13: the bars follow a cast's lunge and its clip's own travel only for a listed cast clip (overhead-follow.ts
  // CAST_TRAVEL_CLIPS: the body leaves its cell whole); any other cast leaves them over the piece's spot (its root, which
  // slides when the rules move it) plus the knock-up lift. #620 read `expect(farthest).toBeGreaterThan(20)` (a cast
  // lunge) and `expect(rise).toBeGreaterThan(5); expect(shift).toBeGreaterThan(5)` (a jumping clip) for every cast; the
  // listed clips below keep those assertions, the unlisted jumping clip now stays within 0.5 of its spot.
  const moved = (tick: number, to = { col: 0, row: 0 }) => ({ type: 'movement', tick, eventSeq: tick + 1, unitId: 'a', from: { col: 0, row: 0 }, to }) as unknown as DisplayCombatEvent;
  it.each([{ moving: true }, { moving: false }])('a listed cast clip\'s lunge moves the bar out and back (move in the same tick: $moving)', async ({ moving }) => {
    const board: BoardFrame = { ...frame, pieces: [{ ...frame.pieces[0], definitionId: 'ambessa' }, { ...frame.pieces[0], id: 'b', team: 'enemy', x: 350 }] };
    listener.frame({ ...board, fighting: false }); await flush(); listener.frame(board); await advance();
    const spot = over('a').overhead.object.position.clone(), root = over('a').root.position.clone();
    listener.events([...(moving ? [moved(1)] : []), { ...cast(1), targetIds: ['b'] } as DisplayCombatEvent]);
    let farthest = 0;
    for (let i = 0; i < 20; i++) { await advance(30); farthest = Math.max(farthest, over('a').overhead.object.position.distanceTo(spot)); }
    expect(over('a').root.position.distanceTo(root)).toBe(0); // the frame keeps the piece on its cell
    expect(farthest).toBeGreaterThan(20); // as #620
    for (let i = 0; i < 20; i++) await advance(50);
    expect(over('a').overhead.object.position.distanceTo(spot)).toBeLessThan(1);
  });

  it.each([{ model: 'smeech', listed: true }, { model: 'jumper', listed: false }])('a jumping cast clip moves the bar only when listed, and it comes back after ($model)', async ({ model, listed }) => {
    const board: BoardFrame = { ...frame, pieces: [{ ...frame.pieces[0], definitionId: model }] };
    listener.frame({ ...board, fighting: false }); await flush(); listener.frame(board); await advance();
    const spot = over('a').overhead.object.position.clone();
    listener.events([{ ...cast(1), targetIds: [] } as DisplayCombatEvent]);
    let rise = 0, shift = 0;
    for (let i = 0; i < 20; i++) {
      await advance(40); const at = over('a').overhead.object.position;
      rise = Math.max(rise, at.y - spot.y); shift = Math.max(shift, Math.hypot(at.x - spot.x, at.z - spot.z));
    }
    if (listed) { expect(rise).toBeGreaterThan(5); expect(shift).toBeGreaterThan(5); } // as #620
    else { expect(rise).toBeLessThan(0.5); expect(shift).toBeLessThan(0.5); } // #620: rise > 5 and shift > 5
    for (let i = 0; i < 30; i++) await advance(50);
    expect(over('a').overhead.object.position.distanceTo(spot)).toBeLessThan(1);
  });

  // The two cases the #657 review raised, on an unlisted cast clip: (a) the piece walks on while its cast clip still
  // plays, (b) it steps and casts in one tick. Either way the bar stays over the piece's root as it slides, with no clip
  // travel on top.
  it.each([{ order: 'cast, then a step while the clip plays' }, { order: 'a step, then the cast in the same tick' }])('the bar rides the root only: $order', async ({ order }) => {
    const board: BoardFrame = { ...frame, pieces: [{ ...frame.pieces[0], definitionId: 'jumper' }] };
    listener.frame({ ...board, fighting: false }); await flush(); listener.frame(board); await advance();
    const step = { ...board, pieces: [{ ...board.pieces[0], x: board.pieces[0].x + 60 }] };
    const offset = () => { const o = over('a'); return Math.hypot(o.overhead.object.position.x - o.root.position.x, o.overhead.object.position.z - o.root.position.z); };
    const base = offset();
    if (order.startsWith('cast')) { listener.events([{ ...cast(1), targetIds: [] } as DisplayCombatEvent]); await advance(40); listener.frame(step); listener.events([moved(2, { col: 1, row: 0 })]); }
    else { listener.frame(step); listener.events([moved(1, { col: 1, row: 0 }), { ...cast(1), targetIds: [] } as DisplayCombatEvent]); }
    expect(debug().pieces.get('a')!.state.output.state).toBe('cast'); // the clip keeps playing through the step
    let worst = 0;
    for (let i = 0; i < 20; i++) { await advance(40); worst = Math.max(worst, Math.abs(offset() - base)); }
    expect(worst).toBeLessThan(0.5);
  });

  it('the bar rises with a knock-up and comes back down', async () => {
    listener.frame(frame); await advance();
    const spot = over('a').overhead.object.position.clone();
    listener.frame({ ...frame, pieces: [{ ...frame.pieces[0], control: 'airborne' }] });
    let rise = 0;
    for (let i = 0; i < 10; i++) { await advance(30); rise = Math.max(rise, over('a').overhead.object.position.y - spot.y); }
    expect(rise).toBeGreaterThan(5);
    listener.frame(frame);
    for (let i = 0; i < 40; i++) await advance(50);
    expect(over('a').overhead.object.position.distanceTo(spot)).toBeLessThan(1);
  });

  it('a knock-up fed with its length lands on its last tick: the scene\'s seconds left reach the 3D lift', async () => {
    listener.frame(frame); await advance();
    const spot = over('a').overhead.object.position.clone();
    // The rules keep it airborne 0.8 s; the scene hands over the seconds left each 50 ms tick, as BoardScene does.
    let rise = 0;
    for (let tick = 0; tick < 16; tick++) {
      listener.frame({ ...frame, pieces: [{ ...frame.pieces[0], control: 'airborne', controlSeconds: 0.8 - tick * 0.05 }] });
      await advance(50); rise = Math.max(rise, over('a').overhead.object.position.y - spot.y);
    }
    expect(rise).toBeGreaterThan(5);
    // The rules end it: by the next tick the body is down (without the length it would only start falling now).
    listener.frame(frame); await advance(50);
    expect(over('a').overhead.object.position.distanceTo(spot)).toBeLessThan(1);
  });

  it.each([1, 2])('viktor %i-star: his storm\'s knock-ups fly lower, and his field goes up a moment after the cast, held to their end', async star => {
    const { VIKTOR_FIELD_DELAY, VIKTOR_FIELD_OWN_SECONDS } = await import('../src/rendering/three-mode/vfx-ltk/cue-overrides');
    const { VIKTOR_STORM_FLIGHT } = await import('../src/rendering/three-mode/unit-control');
    const viktor = { ...frame.pieces[0], definitionId: 'viktor', starLevel: star }, enemy = { ...frame.pieces[0], id: 'b', team: 'enemy' as const, x: 250 };
    const board: BoardFrame = { ...frame, pieces: [viktor, enemy] };
    listener.frame({ ...board, fighting: false }); await flush(); listener.frame(board); await flush();
    const play = vi.spyOn(debug().ltk, 'play');
    const lift = () => (debug().pieces.get('b') as unknown as { control: { lift: number } }).control.lift;
    // A knock-up the rules keep on from 0.65 s to `settle` (fed with its seconds left each 50 ms tick, as BoardScene does).
    const formAt = .65, settle = formAt + star + 1; // 2 s and 3 s in the air, as his storms hold
    const flyTo = async (to: number) => {
      let peak = 0;
      for (let t = 0; t < to - 1e-9; t += .05) {
        const up = t >= formAt - 1e-9 && t < settle - 1e-9;
        listener.frame({ ...board, pieces: [viktor, up ? { ...enemy, control: 'airborne', controlSeconds: settle - t } : enemy] });
        await advance(50); peak = Math.max(peak, lift());
      }
      return peak;
    };
    // The same knock-up with no storm: its full height.
    const normal = await flyTo(settle + .3);
    for (let i = 0; i < 10; i++) { listener.frame(board); await advance(50); }
    listener.events([{ ...cast(200), targetIds: ['b'] } as DisplayCombatEvent]);
    expect(play.mock.calls.some(call => call[4] && (call[4] as { skill?: string }).skill === 'viktor-field')).toBe(false); // not on the cast
    let fieldAt: number | undefined, held: unknown, elapsed = 0;
    const clockNow = () => elapsed;
    play.mockImplementation((...args) => { const options = args[4] as { skill?: string; channelSeconds?: number } | undefined;
      if (options?.skill === 'viktor-field' && fieldAt === undefined) { fieldAt = clockNow(); held = options.channelSeconds; } return true; });
    let peak = 0; const lifts: [number, number][] = [];
    for (let t = 0; t < settle + .3 - 1e-9; t += .05) {
      const up = t >= formAt - 1e-9 && t < settle - 1e-9;
      listener.frame({ ...board, pieces: [viktor, up ? { ...enemy, control: 'airborne', controlSeconds: settle - t } : enemy] });
      elapsed = t + .05; await advance(50); peak = Math.max(peak, lift()); lifts.push([elapsed, lift()]);
    }
    // It rises slowly (VIKTOR_STORM_FLIGHT.riseSeconds): half a second after it leaves the floor it is still short of the top.
    const left = lifts.find(([, l]) => l > 0)![0];
    expect(lifts.find(([at]) => at >= left + .3 - 1e-9)![1]).toBeLessThan(.8 * peak);
    expect(lifts.find(([at]) => at >= left + 1 - 1e-9)![1]).toBeGreaterThan(.97 * peak);
    expect(normal).toBeGreaterThan(.9);
    expect(peak / normal).toBeCloseTo(VIKTOR_STORM_FLIGHT.peakShare, 1);
    expect(lift()).toBe(0); // landed on the storm's end
    expect(fieldAt).toBeGreaterThanOrEqual(VIKTOR_FIELD_DELAY - 1e-9); expect(fieldAt).toBeLessThan(VIKTOR_FIELD_DELAY + .06);
    const endsIn = settle - fieldAt!;
    if (endsIn > VIKTOR_FIELD_OWN_SECONDS) expect(held).toBeCloseTo(endsIn, 1); else expect(held).toBeUndefined();
  });

  it('viktor 3-star: with no strike (his enemy died in the air), his field comes off on the knock-up\'s end it read', async () => {
    const { VIKTOR_FIELD_DELAY, VIKTOR_FIELD_SYSTEMS } = await import('../src/rendering/three-mode/vfx-ltk/cue-overrides');
    const viktor = { ...frame.pieces[0], definitionId: 'viktor', starLevel: 3 }, enemy = { ...frame.pieces[0], id: 'b', team: 'enemy' as const, x: 250 };
    const board: BoardFrame = { ...frame, pieces: [viktor, enemy] };
    listener.frame({ ...board, fighting: false }); await flush(); listener.frame(board); await flush();
    const ltk = debug().ltk;
    let elapsed = 0; const fields: number[] = [], stops: [number, string, readonly string[]][] = [];
    vi.spyOn(ltk, 'play').mockImplementation((...args) => { if ((args[4] as { skill?: string } | undefined)?.skill === 'viktor-field-3star') fields.push(elapsed); return true; });
    vi.spyOn(ltk, 'stopSystems').mockImplementation((source, systems) => { stops.push([elapsed, source, systems]); });
    listener.events([{ ...cast(300), targetIds: ['b'] } as DisplayCombatEvent]);
    // Knocked up from 0.65 s until 6 s by the rules; it dies in the air at 2 s, so no strike ever comes.
    const formAt = .65, end = 6, diesAt = 2;
    for (let t = 0; t < end + .5 - 1e-9; t += .05) {
      const dead = t >= diesAt - 1e-9, up = !dead && t >= formAt - 1e-9 && t < end - 1e-9;
      listener.frame({ ...board, pieces: [viktor, dead ? { ...enemy, alive: false } : up ? { ...enemy, control: 'airborne', controlSeconds: end - t } : enemy] });
      elapsed = t + .05; await advance(50);
    }
    expect(fields).toHaveLength(1); expect(fields[0]).toBeGreaterThanOrEqual(VIKTOR_FIELD_DELAY - 1e-9);
    const off = stops.filter(([, source, systems]) => source === 'a' && systems === VIKTOR_FIELD_SYSTEMS);
    expect(off).toHaveLength(1);
    expect(off[0]![0]).toBeGreaterThanOrEqual(end - 1e-9); expect(off[0]![0]).toBeLessThan(end + .11);
  });

  it('viktor: a new combat clears his storms, so no field plays and a later knock-up on his old target flies at full height', async () => {
    const viktor = { ...frame.pieces[0], definitionId: 'viktor', starLevel: 2 }, enemy = { ...frame.pieces[0], id: 'b', team: 'enemy' as const, x: 250 };
    const board: BoardFrame = { ...frame, pieces: [viktor, enemy] };
    listener.frame({ ...board, fighting: false }); await flush(); listener.frame(board); await flush();
    const play = vi.spyOn(debug().ltk, 'play').mockImplementation(() => true);
    const lift = () => (debug().pieces.get('b') as unknown as { control: { lift: number } }).control.lift;
    listener.events([{ ...cast(300), targetIds: ['b'] } as DisplayCombatEvent]);
    await advance(300);
    listener.frame({ ...board, fighting: false }); await advance(50); listener.frame(board); await advance(50);
    // The next combat: someone else knocks 'b' up for 2 s before Viktor casts again.
    let peak = 0;
    for (let t = 0; t < 2.3 - 1e-9; t += .05) {
      listener.frame({ ...board, pieces: [viktor, t < 2 - 1e-9 ? { ...enemy, control: 'airborne', controlSeconds: 2 - t } : enemy] });
      await advance(50); peak = Math.max(peak, lift());
    }
    expect(play.mock.calls.some(call => (call[4] as { skill?: string } | undefined)?.skill === 'viktor-field')).toBe(false);
    expect(peak).toBeGreaterThan(.95); // not his storm's lower flight
  });

  it('a cast begun after 1.2 seconds hidden starts at its own time on the first visible frame', async () => {
    const piece = debug().pieces.get('a')!, mixer = piece.mixer;
    const updates = vi.spyOn(mixer, 'update');
    listener.scout!({ seatId: 'other', name: 'other' });
    for (let i = 0; i < 6; i++) await advance(200);
    expect(updates).not.toHaveBeenCalled();
    listener.events!([cast(30)]);
    expect(piece.state.output.state).toBe('cast');
    const clip = piece.lease.animations.find(clip => clip.name === 'cast')!, action = mixer.mixer.clipAction(clip);
    expect(action.time).toBe(0); expect(clip.duration).toBe(1);
    listener.scout!(null); await advance(16);
    expect(updates).toHaveBeenCalledExactlyOnceWith(.016);
    expect(action.time).toBeCloseTo(.016); expect(action.paused).toBe(false);
  });

  it.each([
    { restart: false, hiddenMs: 0 },
    { restart: true, hiddenMs: 0 },
    { restart: false, hiddenMs: 400 },
    { restart: true, hiddenMs: 400 },
  ])('dance uses only its own elapsed time (restart=$restart, hiddenMs=$hiddenMs)', async ({ restart, hiddenMs }) => {
    const planning: BoardFrame = { ...frame, fighting: false };
    const dancing: BoardFrame = { ...planning, mechanics: { reunion: ['a'] } };
    listener.frame(planning);
    const piece = debug().pieces.get('a')!;
    // Synthetic asset through the existing debug hook; drive dance via the public board feed.
    const clip = new three.AnimationClip('dance', 10, []);
    piece.lease.animations.push(clip); piece.lease.animationNames.celebrate = clip.name;
    const action = piece.mixer.mixer.clipAction(clip), updates = vi.spyOn(piece.mixer, 'update');
    listener.scout!({ seatId: 'other', name: 'other' });
    for (let i = 0; i < 6; i++) await advance(200);
    expect(updates).not.toHaveBeenCalled();
    listener.frame(dancing);
    expect(action.isRunning()).toBe(true); expect(action.time).toBe(0);
    if (restart) {
      for (let i = 0; i < 3; i++) await advance(200);
      // Simulate an action stopped on the same mixer: setDance must really restart it.
      action.stop(); listener.frame(dancing);
      expect(action.isRunning()).toBe(true); expect(action.time).toBe(0);
    }
    for (let elapsed = 0; elapsed < hiddenMs; elapsed += 200) {
      await advance(200);
      listener.frame(dancing); // Repeated board snapshots must preserve the running dance's held time.
    }
    expect(updates).not.toHaveBeenCalled();
    listener.scout!(null); await advance(16);
    expect(updates).toHaveBeenCalledTimes(1);
    expect(updates.mock.calls[0][0]).toBeCloseTo(hiddenMs / 1000 + .016);
    expect(action.time).toBeCloseTo(hiddenMs / 1000 + .016);
  });

  it.each([false, true])('discards hidden dance time when dance ends (combatStarts=%s)', async combatStarts => {
    const planning: BoardFrame = { ...frame, fighting: false };
    listener.frame(planning);
    const piece = debug().pieces.get('a')!, original = piece.mixer;
    const clip = new three.AnimationClip('dance', 10, []);
    piece.lease.animations.push(clip); piece.lease.animationNames.celebrate = clip.name;
    listener.frame({ ...planning, mechanics: { reunion: ['a'] } });
    const dance = original.mixer.clipAction(clip);
    expect(dance.isRunning()).toBe(true);
    listener.scout!({ seatId: 'other', name: 'other' });
    for (let i = 0; i < 6; i++) await advance(200);
    listener.frame(combatStarts ? frame : planning);
    expect(dance.isRunning()).toBe(false); expect(piece.mixer).not.toBe(original);
    const updates = vi.spyOn(piece.mixer, 'update');
    listener.scout!(null); await advance(16);
    expect(updates).toHaveBeenCalledExactlyOnceWith(.016);
    expect(piece.state.output.state).toBe('idle');
  });

  it('catches up the same hidden action, but discards held time when a phase creates a new mixer', async () => {
    const piece = debug().pieces.get('a')!, original = piece.mixer;
    const updates = vi.spyOn(original, 'update');
    listener.scout!({ seatId: 'other', name: 'other' });
    for (let i = 0; i < 6; i++) await advance(200);
    listener.scout!(null); await advance(16);
    expect(updates).toHaveBeenCalledTimes(1); expect(updates.mock.calls[0][0]).toBeCloseTo(1.216);
    listener.scout!({ seatId: 'other', name: 'other' });
    for (let i = 0; i < 6; i++) await advance(200);
    listener.frame({ ...frame, fighting: false });
    expect(piece.mixer).not.toBe(original);
    const replacement = vi.spyOn(piece.mixer, 'update');
    listener.scout!(null); await advance(16);
    expect(replacement).toHaveBeenCalledExactlyOnceWith(.016);
  });

  it.each(['phase', 'visibility', 'revival', 'recreate'] as const)('keeps the movement window after a %s action reset', async reason => {
    let piece = debug().pieces.get('a')!;
    const original = piece.mixer;
    listener.events!([attack(1)]); await advance(80);
    const oldAttack = original.mixer.clipAction(piece.lease.animations.find(clip => clip.name === 'attack')!);
    expect(oldAttack.isRunning()).toBe(true);
    listener.events!([attack(11)]);
    expect(piece.state.output.playback?.durationSeconds).toBe(0.45);
    if (reason === 'phase') { listener.frame({ ...frame, fighting: false }); listener.frame(frame); }
    if (reason === 'visibility') {
      listener.frame({ ...frame, pieces: [{ ...frame.pieces[0], visible: false }] }); listener.frame(frame);
    }
    if (reason === 'revival') {
      listener.frame({ ...frame, pieces: [{ ...frame.pieces[0], alive: false }] }); listener.frame(frame);
    }
    if (reason === 'recreate') {
      listener.frame({ ...frame, pieces: [] }); listener.frame(frame); await flush();
      piece = debug().pieces.get('a')!;
    }
    expect(piece.mixer).not.toBe(original); expect(oldAttack.isRunning()).toBe(false);
    expect(piece.state.output.state).toBe('idle'); expect(piece.state.output.revision).toBe(0);
    expect(piece.mixer.mixer.clipAction(piece.lease.animations[0]).isRunning()).toBe(true);
    listener.events!([attack(1)]);
    expect(piece.state.output.playback?.durationSeconds).toBe(1); // no cadence inherited from the old action
    const step = (tick: number): CombatViewEvent => ({ type: 'movement', tick, eventSeq: tick, unitId: 'a',
      from: { row: 0, col: 0 }, to: { row: 0, col: 1 } });
    listener.events!([step(2)]); const moving = piece.state.output;
    await advance(250); expect(piece.state.output).toEqual(moving);
    listener.events!([step(3)]); expect(piece.state.output).toEqual(moving);
    await advance(250); expect(piece.state.output).toEqual(moving);
    await advance(60); expect(piece.state.output.state).toBe('idle');
    // A reset also reinstalls playback resolution on the new state/mixer.
    listener.events!([cast(4)]); expect(piece.state.output.playback?.durationSeconds).toBe(1);
  });

  it('removing a hidden piece deletes its weak held entry, releases its lease and stops all updates', async () => {
    const piece = debug().pieces.get('a')!, mixer = piece.mixer;
    // Observe the native WeakMap without retaining pieces in a production-facing test hook.
    const sets = vi.spyOn(WeakMap.prototype, 'set'), deletes = vi.spyOn(WeakMap.prototype, 'delete');
    listener.scout!({ seatId: 'other', name: 'other' }); await advance(200); await advance(200);
    const index = sets.mock.calls.findIndex(([key]) => key === piece);
    expect(index).toBeGreaterThanOrEqual(0);
    const held = sets.mock.contexts[index] as WeakMap<object, unknown>; expect(held).toBeInstanceOf(WeakMap); expect(held.has(piece)).toBe(true);
    const update = vi.spyOn(piece.state, 'update'), animation = vi.spyOn(mixer, 'update');
    const dispose = vi.spyOn(mixer, 'dispose'), release = vi.spyOn(piece.lease, 'release');
    listener.frame({ ...frame, pieces: [] });
    expect(deletes).toHaveBeenCalledWith(piece); expect(held.has(piece)).toBe(false);
    expect(debug().pieces.has('a')).toBe(false); expect(piece.disposed).toBe(true); expect(piece.root.parent).toBeNull();
    expect(dispose).toHaveBeenCalledTimes(1); expect(release).toHaveBeenCalledTimes(1);
    sets.mockClear(); listener.scout!(null); listener.events!([cast(40)]); await advance(200);
    expect(update).not.toHaveBeenCalled(); expect(animation).not.toHaveBeenCalled();
    expect(sets.mock.calls.some(([key]) => key === piece)).toBe(false);
  });

  it('keeps only the last two ticks of visual starts while every action fact of a short catch-up is consumed', async () => {
    const events = [attack(1), cast(2), { type: 'death', unitId: 'a', tick: 3, eventSeq: 3 },
      { type: 'unitRevived', unitId: 'a', sourceId: 'a', hp: 10, tick: 4, eventSeq: 4 }, attack(9), cast(10)] as DisplayCombatEvent[];
    const before = structuredClone(events); consumes.mockClear();
    listener.events!(events); await advance();
    // Under a second of catch-up: every cast and swing still starts its action (only effects keep to the last ticks).
    const consumed = events;
    expect(consumes.mock.calls.map(call => call[0])).toEqual(consumed);
    expect(loads).toHaveBeenCalledTimes(2); // tick 9/10 only; old attack/cast are discarded
    const state = consumes.mock.contexts[0] as InstanceType<typeof core.UnitActionState>;
    const reference = new core.UnitActionState('a'); consumed.forEach(event => reference.consume(event as Parameters<typeof reference.consume>[0]));
    expect(state.output.state).toBe(reference.output.state); expect(state.output.revision).toBe(reference.output.revision);
    expect(events).toEqual(before);
  });

  it('caps starts per frame, drops stale queued jobs, and accepts later effects', async () => {
    listener.events!(Array.from({ length: 80 }, () => attack(1)));
    await advance(); expect(loads).toHaveBeenCalledTimes(6);
    await advance(); expect(loads).toHaveBeenCalledTimes(12);
    // Renderer caps a single frame at 250ms: after two frames the waiting jobs exceed 300ms.
    await advance(250); expect(loads).toHaveBeenCalledTimes(18);
    await advance(100); expect(loads).toHaveBeenCalledTimes(18);
    listener.events!([attack(2)]); await advance(); expect(loads).toHaveBeenCalledTimes(19);
  });

  it('starts at most 64 queued jobs and cancels pending/live effects when combat switches', async () => {
    // Short effects isolate the queue cap from the separate 48-live-effect cap.
    // Capture the production method rather than recursively invoking the spy.
    loads.mockRestore(); const original = library.load.bind(library);
    loads = vi.spyOn(library, 'load').mockImplementation((id) => original(id, .001));
    listener.events!(Array.from({ length: 80 }, () => attack(1)));
    for (let i = 0; i < 12; i++) await advance(16);
    expect(loads).toHaveBeenCalledTimes(64);
    expect(library.budget.live).toBeLessThanOrEqual(48);
    listener.events!([attack(2)]); listener.frame({ ...frame, fighting: false }); await advance();
    expect(loads).toHaveBeenCalledTimes(64); expect(library.budget.live).toBe(0);
    expect(textureDisposed).not.toHaveBeenCalled(); // renderer lifetime cache survives battle transitions
    listener.frame(frame); listener.events!([attack(3)]); await advance(); expect(loads).toHaveBeenCalledTimes(65);
    mounted!.dispose(); mounted = undefined; await flush();
    expect(library.budget.live).toBe(0); expect(library.pool.idle).toBe(0); expect(textureDisposed).toHaveBeenCalledTimes(1);
  });

  it('catch-up and one-tick playback leave identical authoritative state and complete replay logs', async () => {
    const unit = { id: 'a', definitionId: 'toy', team: 'player', starLevel: 1, hp: 100, maxHp: 100, mana: 0, maxMana: 100,
      alive: true, shield: 0, targetId: null, cell: { col: 0, row: 0 }, attackRange: 1 };
    const initial = { combatId: 'synthetic', tick: 0, maxTicks: 20, status: 'running', result: null, board: { rows: 4, columns: 4 }, units: [unit] } as unknown as CombatViewState;
    const ticks: CombatReplayTick[] = Array.from({ length: 10 }, (_, i) => ({ tick: i + 1, events: [attack(i + 1), cast(i + 1),
      { type: 'unitUpdated', unitId: 'a', changes: { hp: 100 - (i + 1) * 3, mana: i + 1 } }] }));
    const replay: CombatReplay = { initial, ticks, terminal: { ...initial, tick: 10, units: [{ ...initial.units[0], hp: 70, mana: 10 }] } };
    const match = createMatch(), client = { send: vi.fn() } as unknown as GameClient;
    let wall = 0; const slow = new RemoteSession(client, match, () => wall), fast = new RemoteSession(client, match, () => wall);
    slow.receiveReplay(replay); fast.receiveReplay(replay);
    let emitted = 0;
    for (let i = 0; i < 18; i++) { wall += 50; const events = slow.advanceDisplay(50); emitted += events.length; listener.events!(events); await advance(1); }
    const regularStarts = loads.mock.calls.length; expect(regularStarts).toBeGreaterThan(2);
    const before = structuredClone(replay); loads.mockClear(); consumes.mockClear();
    const events = fast.advanceDisplay(16); listener.events!(events); await advance(1);
    expect(loads).toHaveBeenCalledTimes(4); // attack+cast from each of the final two ticks
    expect(events).toHaveLength(30); expect(emitted).toBe(30);
    expect(fast.displayLog).toEqual(slow.displayLog); expect(fast.displayLog).toHaveLength(30);
    expect(fast.combatView).toEqual(slow.combatView); expect(fast.state).toEqual(slow.state);
    expect(fast.combatView!.units[0].hp).toBe(70); expect(fast.combatView!.units[0].mana).toBe(10);
    expect(replay).toEqual(before);
  });

  it('visual catch-up preserves the full domain ledger and final combat state of a real deterministic battle', async () => {
    const initial = readyMatch(42), start = startMatchCombat(initial);
    if (!start.ok) throw new Error(start.reason);
    const history = new BattleHistory('catchup-regression');
    const combatEvents = (events: readonly { domain?: string }[]) => events.filter((e): e is LedgerCombatEvent => e.domain === 'combat');
    history.observe({ before: initial, after: start.state, events: combatEvents(start.events), reason: 'command' });
    let match = start.state;
    while (match.phase === 'combat') {
      const next = stepMatch(match); history.observe({ before: match, after: next.state, events: combatEvents(next.events), reason: 'tick' }); match = next.state;
    }
    const record = history.completedRecords[0]; expect(record).toBeDefined();
    const before = structuredClone(record);
    const board: BoardFrame = { ...frame, pieces: record.initial.units.map((unit, i) => ({ ...frame.pieces[0], id: unit.id, team: unit.team, x: 130 + i * 50 })) };
    listener.frame({ ...board, fighting: false }); listener.frame(board); await flush();
    const regular = new PlaybackSession(record), catchingUp = new PlaybackSession(record);
    try {
      regular.play(); catchingUp.play(); loads.mockClear();
      let consumed = regular.read().events.length;
      while (regular.read().tick < record.endTick) {
        const snapshot = regular.advance(50);
        listener.events!(toDisplayEvents(snapshot.events.slice(consumed))); consumed = snapshot.events.length;
        await advance(1);
      }
      const regularStarts = loads.mock.calls.length; expect(regularStarts).toBeGreaterThan(0);
      listener.frame({ ...board, fighting: false }); listener.frame(board); loads.mockClear();
      const snapshot = catchingUp.advance(record.endTick * 50);
      const fullLedger = structuredClone(snapshot.events), display = toDisplayEvents(snapshot.events);
      listener.events!(display); await advance(1);
      expect(loads.mock.calls.length).toBeLessThan(regularStarts);
      expect(snapshot.combat).toEqual(regular.read().combat); expect(snapshot.combat).toEqual(match.combat);
      expect(snapshot.events).toHaveLength(record.events.length); expect(snapshot.events).toEqual(regular.read().events);
      expect(snapshot.events).toEqual(fullLedger); expect(record).toEqual(before);
    } finally { regular.dispose(); catchingUp.dispose(); }
  });
});
