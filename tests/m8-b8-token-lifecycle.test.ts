import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Unit } from '../src/simulation/units';
import type { CombatState, CombatUnit } from '../src/simulation/combat-types';
import { createMatch, type MatchCommandResult, type MatchState } from '../src/simulation/match';
import { MatchSession } from '../src/rendering/match-session';
import { RemoteSession } from '../src/rendering/online/remote-session';
import { sionPreparation } from './fixtures/sion-preparation';
import type { BoardControls } from '../src/rendering/board-feed';
import type { UnitAnomaly } from '../src/presentation/anomaly-display';
// Temporarily 20 s for slow CI runners (user-approved 2026-10-20 04:22: "Ci 超时可以放宽时限，或者直接验收").
vi.setConfig({ testTimeout: 20_000 });

/** Display-only substitutes. No Match state, reward, phase or command is mocked. */
const display = vi.hoisted(() => {
  class Token {
    active = true;
    visible = true;
    alpha = 1;
    scaleX = 1;
    scaleY = 1;
    depth = 0;
    input: { enabled: boolean; draggable: boolean } | undefined;
    destroyCount = 0;
    private data = new Map<string, unknown>();
    private handlers = new Map<string, () => void>();
    constructor(readonly name: string, public x: number, public y: number) {}
    setData(key: string, value: unknown) { this.data.set(key, value); return this; }
    getData(key: string) { return this.data.get(key); }
    setInteractive() { this.input = { enabled: true, draggable: false }; return this; }
    disableInteractive() { if (this.input) this.input.enabled = false; return this; }
    on(event: string, callback: () => void) { this.handlers.set(event, callback); return this; }
    click() { if (this.active && this.visible && this.input?.enabled) this.handlers.get('pointerdown')?.(); }
    setPosition(x: number, y: number) { this.x = x; this.y = y; return this; }
    setVisible(value: boolean) { this.visible = value; return this; }
    setAlpha(value: number) { this.alpha = value; return this; }
    setScale(value: number) { this.scaleX = value; this.scaleY = value; return this; }
    setDepth(value: number) { this.depth = value; return this; }
    destroy() { this.destroyCount++; this.active = false; this.visible = false; }
  }
  class View {
    readonly token: Token;
    lastUnit: Unit;
    lastCombatUnit: CombatUnit | undefined;
    ring = 'normal';
    equipped: readonly string[] = [];
    extras = { temporary: [] as readonly string[] };
    hp = { visible: false };
    shield = { visible: false };
    meter() { return { value: 0, maxValue: 0 }; }
    destroyCount = 0;
    resetCount = 0;
    anomalies: readonly UnitAnomaly[] = [];
    constructor(_scene: unknown, unit: Unit, x: number, y: number) {
      this.token = new Token(`unit:${unit.id}`, x, y).setData('unitId', unit.id)
        .setData('definitionId', unit.definitionId).setData('team', unit.team).setData('starLevel', unit.starLevel);
      this.lastUnit = unit;
      created.push(this);
    }
    update(unit: Unit, _equipped: readonly string[]) { this.lastUnit = unit; }
    setAnomalies(anomalies: readonly UnitAnomaly[]) { this.anomalies = anomalies; }
    setOverflow() {}
    setRing(ring: string) { this.ring = ring; }
    drawCombat(unit: CombatUnit, _combat: CombatState) { this.lastCombatUnit = unit; }
    resetMeters() { this.resetCount++; }
    destroy() { this.destroyCount++; this.token.destroy(); }
  }
  const created: View[] = [];
  return { Token, View, created };
});
vi.mock('phaser', () => ({ default: { Scene: class {} } }));
vi.mock('../src/presentation/unit-view', () => ({ UnitView: display.View, PIECE_RADIUS: 27 }));
import { OnlineApplication } from '../src/rendering/online/online-application';
import { subscribeBoardFeed, type BoardFrame } from '../src/rendering/board-feed';
import { BoardScene } from '../src/rendering/BoardScene';

type Token = InstanceType<typeof display.Token>;
type View = InstanceType<typeof display.View>;
/** Narrow test bridge to the actual private methods; never an alternative renderer. */
interface SceneBridge {
  session: MatchSession;
  application: unknown;
  position(location: Unit['location']): { x: number; y: number };
  boardFrame(): BoardFrame;
  boardControls(): BoardControls;
  dropAt(token: Token, point: { x: number; y: number } | null): void;
  sell(id: string): void;
  overlay: { clear(): void };
  dropZones: { clear(): void };
  tokens: Map<string, Token>;
  views: Map<string, View>;
  namedObjects: Map<string, Token>;
  renderedCells: Map<string, string>;
  selectedId: string | null;
  input: { setDraggable(token: Token, draggable?: boolean): void };
  tweens: { killTweensOf(token: Token): void; add(config: { targets: Token; x: number; y: number }): void };
  timer: { setText(value: string): void };
  selectionLabel: { setText(value: string): void };
  sellButton: { setText(value: string): void; setAlpha(value: number): void };
  sync(): void;
  reconcileTokens(): void;
  syncCombat(): void;
  syncSelection(): void;
  syncHud(): void;
  renderFeedback(): void;
  syncLoadoutTip(): void;
  renderActiveStats(): void;
  showEvents(): void;
  showUpgrades(events: readonly import('../src/simulation/match-types').MatchEvent[]): readonly unknown[];
  mergeFx: { play: ReturnType<typeof vi.fn> };
  scale: { gameSize: { width: number; height: number } };
  setStatus(): void;
  clearCombatEffects(): void;
  command(result: MatchCommandResult, message: string): void;
  update(time: number, delta: number): void;
}
const sessions: MatchSession[] = [];
afterEach(() => { for (const session of sessions.splice(0)) session.dispose(); display.created.length = 0; vi.restoreAllMocks(); });

function makeScene(initial: MatchState = createMatch(42)) {
  const scene = new BoardScene() as unknown as SceneBridge;
  scene.session.dispose();
  scene.session = new MatchSession(initial);
  sessions.push(scene.session);
  scene.input = { setDraggable(token, draggable = true) {
    if (!token.input) throw Error(`setDraggable requires an interactive token: ${token.name}`);
    token.input.draggable = draggable;
  } };
  scene.tweens = { killTweensOf: vi.fn(), add: ({ targets, x, y }) => { targets.setPosition(x, y); } };
  scene.timer = { setText: vi.fn() };
  scene.selectionLabel = { setText: vi.fn() };
  scene.sellButton = { setText: vi.fn(), setAlpha: vi.fn() };
  // DOM panels, numeric feedback and cosmetic effects are outside this regression.
  // Selection and every method that creates, reconciles or synchronizes tokens remain real.
  scene.syncHud = () => scene.syncSelection();
  scene.renderFeedback = vi.fn(); scene.renderActiveStats = vi.fn();
  // C18 hover tooltip is cosmetic; token reconciliation and selection stay real.
  scene.syncLoadoutTip = vi.fn();
  scene.showEvents = vi.fn(); scene.setStatus = vi.fn(); scene.clearCombatEffects = vi.fn();
  scene.sync();
  return scene;
}
function command(scene: SceneBridge, result: MatchCommandResult) {
  expect(result.ok).toBe(true);
  if (!result.ok) throw Error(result.reason);
  scene.command(result, 'test command');
}
function finish(scene: SceneBridge) {
  command(scene, scene.session.start());
  expect(scene.session.phase).toBe('combat');
  for (let tick = 0; scene.session.phase === 'combat' && tick < 1201; tick++) scene.update(tick * 50, 50);
  expect(scene.session.phase).not.toBe('combat');
}
function token(scene: SceneBridge, id: string): Token {
  const found = scene.tokens.get(id);
  expect(found, `rendered token ${id}`).toBeDefined();
  return found!;
}
function creations(id: string) { return display.created.filter(view => view.token.getData('unitId') === id); }
function prepareConsumedCombatUnit() {
  const scene = makeScene(createMatch(1186));
  finish(scene);
  command(scene, scene.session.continue(1));
  // Independent shop/loot tables pin seed1186: Lux in slots 1 and 4, then a 1-3
  // Lux reward. The 1-2 win pays the full 2G; both copies are actual purchases.
  for (const slot of [2, 3]) command(scene, scene.session.buy(slot, scene.session.state.shop.generation));
  command(scene, scene.session.deploy('unit-1', { kind: 'bench', slot: 3 }));
  command(scene, scene.session.deploy('unit-3', { kind: 'board', cell: { col: 2, row: 4 } }));
  command(scene, scene.session.deploy('unit-4', { kind: 'board', cell: { col: 3, row: 4 } }));
  return scene;
}
function resolveRewardAndContinue(scene: SceneBridge, beforeContinue?: () => void) {
  expect(scene.session.state.pendingChoice).toBeNull(); // §18: PvE grants automatically.
  expect(scene.session.phase).toBe('settlement');
  beforeContinue?.();
  command(scene, scene.session.continue(scene.session.state.round));
  expect(scene.session.phase).toBe('preparation');
  expect(scene.session.combat).toBeNull();
}

describe('B8 real BoardScene reward-token lifecycle (display mocks, no browser claim)', () => {
  it.each([false, true])('keeps consumed-token origins through repeated syncs and plays each receipt once (3D=%s)', use3d => {
    const initial = createMatch(42), base = initial.preparation.units.find(unit => unit.team === 'player')!;
    const a: Unit = { ...base, id: 'a', location: { kind: 'board', cell: { col: 2, row: 4 } } };
    const b: Unit = { ...base, id: 'b', location: { kind: 'bench', slot: 0 } };
    const c: Unit = { ...base, id: 'c', location: { kind: 'bench', slot: 1 } };
    const before = { ...initial, preparation: { ...initial.preparation, units: [a, b, c] } };
    const scene = makeScene(before), play = vi.fn(), merges = vi.fn();
    scene.mergeFx = { play }; scene.scale = { gameSize: { width: 900, height: 600 } };
    const expected = [b, c].map(unit => ({ id: unit.id, x: token(scene, unit.id).x, y: token(scene, unit.id).y,
      benchSlot: unit.location.kind === 'bench' ? unit.location.slot : undefined }));
    scene.session = new MatchSession({ ...before, preparation: { ...before.preparation, units: [{ ...a, starLevel: 2 }] } });
    sessions.push(scene.session);
    scene.reconcileTokens(); scene.reconcileTokens();
    const event = { type: 'unitUpgraded', survivorId: 'a', consumedIds: ['b', 'c'], definitionId: base.definitionId,
      fromStar: 1, toStar: 2, location: a.location } as const;
    const off = use3d ? subscribeBoardFeed({ frame() {}, events() {}, merges }) : () => {};
    try {
      expect(scene.showUpgrades([event])).toHaveLength(1);
      expect((use3d ? merges : play).mock.calls[0][0][0].from).toEqual(expected);
      expect((use3d ? play : merges)).not.toHaveBeenCalled();
      expect(scene.showUpgrades([event])).toHaveLength(0);
      expect((use3d ? merges : play)).toHaveBeenCalledTimes(1);
      expect(scene.session.preparation.units).toHaveLength(1);
      expect(scene.session.preparation.units[0].starLevel).toBe(2);
    } finally { off(); }
  });

  it('still animates a synchronous local-online command result through RemoteSession', () => {
    const scene = makeScene(), initial = scene.session.state, unit = initial.preparation.units.find(unit => unit.team === 'player')!;
    const event = { type: 'unitUpgraded', survivorId: unit.id, consumedIds: ['b', 'c'], definitionId: unit.definitionId,
      fromStar: 1, toStar: 2, location: unit.location } as const;
    const state = { ...initial, preparation: { ...initial.preparation, units: initial.preparation.units.map(entry => entry.id === unit.id ? { ...entry, starLevel: 2 as const } : entry) } };
    const result = { ok: true, state, events: [event] } as const;
    const client = { send: vi.fn(() => result) } as unknown as import('../src/rendering/online/protocol').GameClient;
    scene.session = new RemoteSession(client, initial); sessions.push(scene.session);
    const play = vi.fn(); scene.mergeFx = { play }; scene.scale = { gameSize: { width: 900, height: 600 } };
    scene.command(scene.session.buy(0, initial.shop.generation), 'local');
    expect(client.send).toHaveBeenCalledTimes(1); expect(play).toHaveBeenCalledTimes(1);
    expect(play.mock.calls[0][0][0].toStar).toBe(2); expect(scene.session.state).toBe(state);
  });

  it('P4 reads native and portable holders across board/bench moves and clears removed effects', () => {
    // Isolated display fixture: this is not a naturally progressed or restore-valid 4-6 save.
    const base = createMatch(42), unit = base.preparation.units.find(unit => unit.team === 'player')!;
    const copy = { ...unit, id: 'copy-holder', location: { kind: 'bench' as const, slot: 1 } };
    const initial: MatchState = { ...base, anomalyBinding: { definitionId: 'the-finisher', unitId: unit.id, choiceId: 'display-fixture', boundRound: 1 },
      preparation: { ...base.preparation, units: [...base.preparation.units, copy] },
      items: [{ id: 'portable-fixture', definitionId: 'TFT13_AnotherAnomaly_Item:the-finisher', location: { kind: 'unit', unitId: copy.id, slot: 0 } }] };
    const scene = makeScene(initial), view = scene.views.get(unit.id)!, original = token(scene, unit.id), copied = scene.views.get(copy.id)!;
    const effects = [{ id: 'the-finisher', source: 'native' }], copiedEffects = [{ id: 'the-finisher', source: 'portable' }];
    expect(view.anomalies).toEqual(effects); expect(copied.anomalies).toEqual(copiedEffects);
    command(scene, scene.session.deploy(unit.id, { kind: 'bench', slot: 0 }));
    expect(view.anomalies).toEqual(effects); expect(copied.anomalies).toEqual(copiedEffects); expect(token(scene, unit.id)).toBe(original);
    command(scene, scene.session.deploy(unit.id, { kind: 'board', cell: { col: 0, row: 4 } }));
    expect(view.anomalies).toEqual(effects); expect(copied.anomalies).toEqual(copiedEffects); expect(token(scene, unit.id)).toBe(original);
    scene.session = new MatchSession({ ...scene.session.state, items: [], anomalyBinding: null }); sessions.push(scene.session);
    scene.sync();
    expect(view.anomalies).toEqual([]); expect(copied.anomalies).toEqual([]); expect(token(scene, unit.id)).toBe(original);
  });

  it('creates the actual seed-42 Tristana before final-frame syncCombat and keeps one selectable, non-draggable bench token', () => {
    const scene = makeScene();
    const initialIds = [...scene.tokens.keys()];
    const calls: string[] = [];
    const reconcile = scene.reconcileTokens.bind(scene), syncCombat = scene.syncCombat.bind(scene);
    vi.spyOn(scene, 'reconcileTokens').mockImplementation(() => { calls.push('reconcile'); reconcile(); });
    vi.spyOn(scene, 'syncCombat').mockImplementation(() => {
      calls.push('syncCombat');
      // Check at method entry, before the real syncCombat reads token.input.
      for (const unit of [...scene.session.preparation.units, ...(scene.session.combat?.units ?? [])]) {
        expect(scene.tokens.has(unit.id), `token must precede combat sync: ${unit.id}`).toBe(true);
      }
      syncCombat();
    });
    command(scene, scene.session.start());
    expect(scene.session.phase).toBe('combat');
    expect(scene.tokens.has('unit-2')).toBe(false);
    for (let tick = 0; scene.session.phase === 'combat' && tick < 1201; tick++) {
      calls.length = 0;
      scene.update(tick * 50, 50);
    }
    expect(scene.session.phase).toBe('settlement');
    expect(calls).toEqual(['reconcile', 'syncCombat']);
    expect(scene.session.state.roundResults[0].result).toBe('playerWin');
    expect(scene.session.state.m8.loot.receipts).toHaveLength(2);
    expect(scene.session.state.m8.loot.receipts.find(r=>r.payload.kind==='unit')).toMatchObject({
      payload: { kind: 'unit', definitionId: 'tristana', quantity: 1 }, grantedUnitIds: ['unit-2'],
    });
    expect(scene.session.preparation.units.find(unit => unit.id === 'unit-2')).toMatchObject({ definitionId: 'tristana', location: { kind: 'bench', slot: 0 } });
    expect(scene.session.combat!.units.some(unit => unit.id === 'unit-2')).toBe(false);
    expect([...scene.tokens.keys()]).toEqual([...initialIds, 'unit-2']);
    const reward = token(scene, 'unit-2'), view = scene.views.get('unit-2')!;
    expect(reward).toMatchObject({ x: 27, y: 480, active: true, visible: true, alpha: 0.35, input: { enabled: true, draggable: false } });
    expect(view.lastUnit.definitionId).toBe('tristana');
    expect(view.lastCombatUnit).toBeUndefined();
    reward.click();
    expect(scene.selectedId).toBe('unit-2');
    expect(view.ring).toBe('selected');
    const finishedState = scene.session.state, created = display.created.length;
    for (let repeat = 0; repeat < 3; repeat++) { scene.sync(); scene.update(repeat * 50, 50); }
    expect(scene.session.state).toBe(finishedState);
    expect(display.created).toHaveLength(created);
    expect(creations('unit-2')).toHaveLength(1);
    expect(token(scene, 'unit-2')).toBe(reward);
    expect(scene.views.get('unit-2')).toBe(view);
    expect(reward.input).toEqual({ enabled: true, draggable: false });
    command(scene, scene.session.continue(1));
    expect(scene.session.phase).toBe('preparation');
    expect(scene.session.combat).toBeNull();
    expect(token(scene, 'unit-2')).toBe(reward);
    expect(reward).toMatchObject({ alpha: 1, visible: true, input: { enabled: true, draggable: true } });
    expect(view.resetCount).toBeGreaterThan(0);
    reward.click(); expect(scene.selectedId).toBe('unit-2');
    for (const id of initialIds.filter(id => id !== 'unit-1')) {
      expect(scene.tokens.has(id)).toBe(false);
      expect(scene.views.has(id)).toBe(false);
      expect(scene.namedObjects.has(`unit:${id}`)).toBe(false);
      expect(scene.renderedCells.has(id)).toBe(false);
    }
  });

  it('retains an actually consumed Combat Lux through automatic reward settlement, then destroys every cached reference on Continue', () => {
    const scene = prepareConsumedCombatUnit();
    const consumed = token(scene, 'unit-4'), consumedView = scene.views.get('unit-4')!;
    finish(scene);
    expect(scene.session.phase).toBe('settlement');
    expect(scene.session.state.roundResults[1].result).toBe('playerWin');
    expect(scene.session.state.m8.loot.receipts.find(r=>r.grantedUnitIds.includes('unit-5'))).toMatchObject({ payload: { kind: 'unit', definitionId: 'lux', quantity: 1 }, grantedUnitIds: ['unit-5'] });
    expect(scene.session.state.resourceProvenance.entries.find(entry => entry.kind === 'unit-upgraded')).toMatchObject({
      event: { survivorId: 'unit-3', consumedIds: ['unit-4', 'unit-5'], fromStar: 1, toStar: 2 },
    });
    expect(scene.session.preparation.units.some(unit => unit.id === 'unit-4' || unit.id === 'unit-5')).toBe(false);
    const oldCombatUnit = scene.session.combat!.units.find(unit => unit.id === 'unit-4')!;
    expect(oldCombatUnit).toMatchObject({ definitionId: 'lux', starLevel: 1 });
    expect(token(scene, 'unit-4')).toBe(consumed);
    expect(scene.views.get('unit-4')).toBe(consumedView);
    expect(consumedView.lastCombatUnit).toBe(oldCombatUnit);
    expect(consumedView.lastUnit).toMatchObject({ id: 'unit-4', definitionId: 'lux', starLevel: 1 });
    expect(scene.views.get('unit-3')!.lastUnit.starLevel).toBe(2);
    expect(consumed.input?.draggable).toBe(false);
    expect(consumed.active).toBe(true);
    expect(consumed.visible).toBe(oldCombatUnit.alive);
    expect(scene.namedObjects.get('unit:unit-4')).toBe(consumed);
    expect(scene.renderedCells.has('unit-4')).toBe(true);
    expect(scene.tokens.has('unit-5')).toBe(false);
    expect(creations('unit-5')).toHaveLength(0);
    consumed.click(); expect(scene.selectedId).toBeNull();
    token(scene, 'unit-2').click(); expect(scene.selectedId).toBe('unit-2');
    const created = display.created.length;
    for (let repeat = 0; repeat < 3; repeat++) { scene.sync(); scene.update(repeat * 50, 50); }
    expect(display.created).toHaveLength(created);
    expect(creations('unit-4')).toHaveLength(1);
    expect(consumed.input?.draggable).toBe(false);
    expect(consumedView.destroyCount).toBe(0);
    // Stale presentation-only selection must be purged with the retired view.
    resolveRewardAndContinue(scene, () => { scene.selectedId = 'unit-4'; });
    expect(consumedView.destroyCount).toBe(1);
    expect(consumed.destroyCount).toBe(1);
    expect(consumed.active).toBe(false);
    expect(scene.tokens.has('unit-4')).toBe(false);
    expect(scene.views.has('unit-4')).toBe(false);
    expect(scene.namedObjects.has('unit:unit-4')).toBe(false);
    expect(scene.renderedCells.has('unit-4')).toBe(false);
    expect(scene.selectedId).toBeNull();
    expect(token(scene, 'unit-3').input).toEqual({ enabled: true, draggable: true });
    consumed.click(); expect(scene.selectedId).toBeNull();
    scene.sync();
    expect(consumed.destroyCount).toBe(1);
    expect(creations('unit-4')).toHaveLength(1);
  });

  it('reconstructs the consumed Combat view from an authentic finished session without reviving it in preparation', () => {
    const original = prepareConsumedCombatUnit();
    finish(original);
    const finished = original.session.state;
    const scene = makeScene(finished), consumed = token(scene, 'unit-4');
    expect(scene.session.state).toEqual(finished);
    expect(scene.session.state).not.toBe(finished);
    expect(scene.session.preparation.units.some(unit => unit.id === 'unit-4')).toBe(false);
    expect(scene.views.get('unit-4')!.lastUnit).toMatchObject({ id: 'unit-4', definitionId: 'lux', starLevel: 1 });
    expect(scene.views.get('unit-4')!.lastCombatUnit?.id).toBe('unit-4');
    expect(consumed.input).toEqual({ enabled: false, draggable: false });
    consumed.click(); expect(scene.selectedId).toBeNull();
    const beforeSale = scene.session.state;
    expect(scene.session.sell('unit-4')).toEqual({ ok: false, state: beforeSale, reason: 'wrong-phase' });
    expect(scene.session.state).toBe(beforeSale);
    expect(scene.tokens.has('unit-5')).toBe(false);
    const created = display.created.length;
    scene.sync(); scene.update(0, 50);
    expect(display.created).toHaveLength(created);
    expect(token(scene, 'unit-4')).toBe(consumed);
    resolveRewardAndContinue(scene);
    expect(consumed.destroyCount).toBe(1);
    expect(scene.tokens.has('unit-4')).toBe(false);
    expect(scene.views.has('unit-4')).toBe(false);
    expect(scene.namedObjects.has('unit:unit-4')).toBe(false);
    expect(scene.renderedCells.has('unit-4')).toBe(false);
    expect(scene.session.preparation.units.some(unit => unit.id === 'unit-4')).toBe(false);
  });
});


describe('BoardScene online interest feed', () => {
  it('hands the 3D view each unit\'s control as computed for the shown combat: a knock-up with its seconds left, a stun without', () => {
    const scene = makeScene();
    scene.tokens.clear(); scene.views.clear();
    for (const id of ['up', 'stunned']) scene.tokens.set(id, new display.Token(`unit:${id}`, 100, 200).setData('definitionId', 'unit').setData('team', 'enemy').setData('starLevel', 2));
    Object.defineProperty(scene.session, 'combatView', { configurable: true, get: () => ({ combatId: 'c1', units: [] }) });
    (scene as unknown as { controls: Map<string, object> }).controls.set('up', { control: 'airborne', controlSeconds: 0.4 });
    (scene as unknown as { controls: Map<string, object> }).controls.set('stunned', { control: 'stun' });
    const frame = scene.boardFrame();
    const piece = (id: string) => frame.pieces.find(entry => entry.id === id)!;
    expect(piece('up')).toMatchObject({ control: 'airborne', controlSeconds: 0.4 });
    expect(piece('stunned').control).toBe('stun'); expect(piece('stunned').controlSeconds).toBeUndefined();
  });
  it('publishes the real selection and keeps optional piece metadata unchanged for the 3D view', () => {
    const scene = makeScene();
    scene.tokens.clear(); scene.views.clear();
    const token = new display.Token('unit:chosen', 100, 200)
      .setData('definitionId', 'unit').setData('team', 'player').setData('starLevel', 3)
      .setData('effectiveStarLevel', 4).setData('neutral', true);
    scene.tokens.set('chosen', token); scene.selectedId = 'chosen';
    const frame = scene.boardFrame();
    expect(frame.selectedId).toBe('chosen'); expect(frame.dragging).toBeNull();
    expect(frame.pieces).toHaveLength(1);
    expect(frame.pieces[0]).toMatchObject({ id: 'chosen', effectiveStarLevel: 4, neutral: true, x: 100, y: 200 });
    expect(frame.pieces[0].control).toBeUndefined();
    token.setData('effectiveStarLevel', 3).setData('neutral', false); scene.selectedId = null;
    const cleared = scene.boardFrame();
    expect(cleared.selectedId).toBeNull(); expect(cleared.pieces[0].effectiveStarLevel).toBeUndefined();
    expect(cleared.pieces[0].neutral).toBeUndefined(); expect(cleared.pieces[0].control).toBeUndefined();
  });

  it('omits mines offline/before the private view, caps banked gold, and keys only income already paid on next entry', () => {
    const scene = makeScene();
    // No unit meters are needed for this frame-only check.
    scene.tokens.clear();
    expect(scene.boardFrame().goldMines).toBeUndefined();
    scene.application = Object.create(OnlineApplication.prototype);
    const active = vi.spyOn(OnlineApplication.prototype, 'isActive', 'get').mockReturnValue(false);
    expect(scene.boardFrame().goldMines).toBeUndefined();
    active.mockReturnValue(true);
    const initial = scene.session.state;
    const result = { round: 1, roundId: 'one', hpLost: 0 } as MatchState['roundResults'][number];
    for (const [gold, expected] of [[0, 0], [9, 0], [10, 1], [29, 2], [30, 3], [50, 5], [99, 5]]) {
      scene.session = new MatchSession({ ...initial, gold, round: 1, roundResults: [result] });
      expect(scene.boardFrame()).toMatchObject({ goldMines: expected, goldMineIncomeKey: null });
    }
    scene.session = new MatchSession({ ...initial, gold: 30, round: 2, roundResults: [result] });
    expect(scene.boardFrame().goldMineIncomeKey).toBe('round:1:one');
    scene.session = new MatchSession({ ...initial, gold: 29, round: 2, roundResults: [result] });
    expect(scene.boardFrame()).toMatchObject({ goldMines: 2, goldMineIncomeKey: 'round:1:one' });
  });
});


describe('Sion preparation in the real BoardScene and its 3D controls', () => {
  it('keeps its token visible and draggable inside the preparation augment window', () => {
    const state = sionPreparation();
    const scene = makeScene({ ...state, phase: 'choice', combat: null, pendingChoice: { kind: 'augment', choiceId: 'prep-window',
      eventId: 'prep-window', generation: 0, offers: [], returnPhase: 'preparation', step: 'offer', targetId: null, rerollCount: 0 } });
    const summon = scene.session.itemSummons.find(s => s.kind === 'sion')!;
    expect(token(scene, summon.unit.id)).toMatchObject({ visible: true, input: { enabled: true, draggable: true } });
    const before = scene.session.state;
    scene.dropAt(token(scene, summon.unit.id), scene.position({ kind: 'board', cell: { col: 6, row: 7 } }));
    expect(scene.session.state).not.toBe(before);
    expect(scene.session.itemSummons.find(s => s.kind === 'sion')!.unit.location).toEqual({ kind: 'board', cell: { col: 6, row: 7 } });
  });

  it('creates a draggable 2D token and 3D feed piece, submits the shared drop command, and refuses bench/sale', () => {
    const scene = makeScene(sionPreparation());
    const summon = scene.session.itemSummons.find(s => s.kind === 'sion')!;
    const body = token(scene, summon.unit.id);
    expect(body.input).toEqual({ enabled: true, draggable: true });
    expect(scene.boardFrame().pieces.filter(p => p.id === summon.unit.id)).toMatchObject([
      { definitionId: 'g23-sion', visible: true, alive: true, benchSlot: null },
    ]);
    const at = (col: number, row: number) => scene.position({ kind: 'board', cell: { col, row } });
    const move = vi.spyOn(scene.session, 'moveItemSummon');
    scene.dropAt(body, at(6, 7)); scene.sync();
    expect(move).toHaveBeenLastCalledWith('g23-sion', { col: 6, row: 7 });
    expect(scene.session.itemSummons.find(s => s.kind === 'sion')!.unit.location).toEqual({ kind: 'board', cell: { col: 6, row: 7 } });
    const before = scene.session.state;
    scene.dropAt(body, scene.position({ kind: 'bench', slot: 0 }));
    scene.sell(summon.unit.id);
    expect(scene.session.state).toBe(before);
    expect(scene.setStatus).toHaveBeenLastCalledWith('赛恩由黑色玫瑰召唤 · 不能出售');
    // Only pointer/GPU surfaces are substituted. The production 3D control callbacks and rule command run unchanged.
    Object.assign(scene.input, { manager: { pointers: [] }, setDragState() {} });
    scene.overlay = { clear() {} }; scene.dropZones = { clear() {} };
    const controls = scene.boardControls();
    expect(controls.dragStart(summon.unit.id)).toBe(true);
    controls.dragEnd(at(5, 7), { x: 10, y: 10 });
    expect(move).toHaveBeenLastCalledWith('g23-sion', { col: 5, row: 7 });
    expect(scene.session.itemSummons.find(s => s.kind === 'sion')!.unit.location).toEqual({ kind: 'board', cell: { col: 5, row: 7 } });
    expect(scene.boardFrame().pieces.filter(p => p.definitionId === 'g23-sion')).toHaveLength(1);
  });
});
