import { itemPrograms } from './m8/item-program';
import { MAX_COMBAT_TICKS } from './combat-types';
import { isPresent, isSelectable } from './anomalies/availability';
import { installBattleEquipmentBatch, validateBattleEquipmentLog } from './battle-equipment';
import { d11CombatDisplay } from './d11-display';
import { sampleD11CombatGold, validateD11BankSamples } from './d11-fill';
import { freezeCombatDeclarations } from './combat-static';
import type { CombatState, CombatUnit, LedgerCombatEvent } from './combat-types';
import { stepCombat } from './combat';
import { toLedgerEvents } from './combat-ledger';
import { readCombatStats } from './combat-s13';
import { canonicalContent } from './content';
import { createScopedContentFreezer, freezeTransientContent } from './content/freeze';
import { boardView, cellView, pick } from './view-fields';
import { alignReplayUnits, applyReplayMembership, replayOrderFollowsMembership } from './seat-mechanics/replay-units';
// combat-status is pure (its other presentation imports are type-only). Reuse the
// single-player snapshot reader so pending/suppressed/filter/legacy semantics cannot drift.
import { readUnitStatusRows } from '../presentation/combat-status';
import type { StatusKind } from './m8/contracts';

export interface CombatViewStatus {
  readonly kind: StatusKind | 'channel' | 'redirect';
  readonly harmful: boolean;
  /** Stun only: at least one stun in effect is a knock-up (击飞). */
  readonly knockup?: true;
  /** Display only (12-02, authorization ①): with knockup, the latest expiry tick among the knock-ups in effect (the first tick
   * it no longer holds), so a streaming client can keep the body up for the rules' length. Nothing in the rules reads it. */
  readonly knockupEndsTick?: number;
}
function statusView(state: CombatState, unitId: string): { readonly statuses?: readonly CombatViewStatus[] } {
  const statuses = new Map<string, CombatViewStatus>();
  for (const row of readUnitStatusRows(state, unitId)) {
    if (row.state === 'pending' || row.state === 'suppressed') continue;
    const key = JSON.stringify([row.kind, row.harmful]), before = statuses.get(key), knockup = row.knockup || before?.knockup;
    const ends = Math.max(before?.knockupEndsTick ?? -1, row.knockup && row.expiresAtTick !== null && row.expiresAtTick !== undefined ? row.expiresAtTick : -1);
    statuses.set(key, { kind: row.kind, harmful: row.harmful, ...(knockup ? { knockup: true as const } : {}), ...(knockup && ends >= 0 ? { knockupEndsTick: ends } : {}) });
  }
  // ASCII kind order, then beneficial (false) before harmful (true); no locale dependence.
  // Always emit [], including when the last status ends, so unitUpdated clears old icons.
  return { statuses: [...statuses.values()].sort((a, b) => (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0)
    || Number(a.harmful) - Number(b.harmful)) };
}

/** Display facts only: each source instance keeps its own authoritative counter and declared cap. */
export interface CombatViewItemStack {
  readonly instanceId: string;
  readonly definitionId: string;
  readonly stacks: number;
  /** null: uncapped growth (鬼索的狂暴之刃 per attack, 大天使之杖 per pulse); the client shows the count without 满. */
  readonly maxStacks: number | null;
  /** Supplied by the online equipment projection when the held slot is known. */
  readonly slot?: number;
  readonly temporary?: boolean;
}
function itemStackView(unit: CombatUnit): { readonly itemStacks?: readonly CombatViewItemStack[] } {
  const itemStacks: CombatViewItemStack[] = [];
  for (const { source, program } of itemPrograms(unit)) {
    if (source.sourceKind !== 'item' || source.definitionId !== 'titans-resolve') continue;
    const counter = program.triggers?.flatMap(t => t.counters).find(c => c.id === 'stacks');
    if (!counter || counter.cap === null) continue;
    const runtime = unit.triggerLedger?.runtimes.find(r => r.source.sourceKind === source.sourceKind
      && r.source.instanceId === source.instanceId && r.source.definitionId === source.definitionId
      && r.source.parentItemInstanceId === source.parentItemInstanceId && r.counters[counter.id] !== undefined);
    itemStacks.push({ instanceId: source.instanceId, definitionId: source.definitionId,
      stacks: runtime?.counters[counter.id] ?? 0, maxStacks: counter.cap });
  }
  // Uncapped growth items read the runtime that already applies the stat: one rageblade stack per counted
  // attack-growth trigger, one archangel stack per completed periodic pulse. Same source instance, no recount.
  const same = (a: { readonly sourceKind: string; readonly definitionId: string; readonly instanceId: string; readonly effectIndex: number },
    b: typeof a) => a.sourceKind === b.sourceKind && a.definitionId === b.definitionId && a.instanceId === b.instanceId && a.effectIndex === b.effectIndex;
  for (const m of unit.mechanics ?? []) {
    if (m.source.sourceKind !== 'item') continue;
    if (m.mechanic === 'rageblade') itemStacks.push({ instanceId: m.source.instanceId, definitionId: m.source.definitionId,
      stacks: unit.triggerLedger?.runtimes.find(r => same(r.source, m.source))?.triggerCount ?? 0, maxStacks: null });
    if (m.mechanic === 'archangel') itemStacks.push({ instanceId: m.source.instanceId, definitionId: m.source.definitionId,
      stacks: unit.mechanismState?.periodicTasks.find(t => same(t.source, m.source))?.pulseOrdinal ?? 0, maxStacks: null });
  }
  // Explicit [] clears removed equipment; optional in the wire type for legacy replays.
  return { itemStacks };
}
function wantedView(unit: CombatUnit, state: CombatState): { readonly enforcerWanted?: boolean } {
  // Wanted lists survive their owners' deaths. Never reselect targets in the display layer.
  return { enforcerWanted: unit.alive && state.units.some(owner => owner.team !== unit.team
    && owner.g22?.wanted.includes(unit.id)) };
}

export const COMBAT_REPLAY_KEYFRAME_INTERVAL = 20;
const scalarKeys = ['id', 'definitionId', 'team', 'starLevel', 'effectiveStarLevel', 'hp', 'maxHp', 'mana', 'maxMana', 'shield',
  'alive', 'targetId', 'attackDamage', 'attackRange', 'attackIntervalTicks', 'armor', 'magicResist',
  'abilityPower', 'baseAttackSpeedBps', 'attackSpeedBonusBps', 'form'] as const;
function unitView(unit: CombatUnit, state: CombatState) {
  const choiceEffects=d11CombatDisplay(unit);
  return { ...pick(unit, scalarKeys), ...readCombatStats(unit, state), ...statusView(state, unit.id), ...itemStackView(unit), ...wantedView(unit, state), cell: cellView(unit.cell),
    ...(unit.equipment ? { equipment: unit.equipment.map(i => ({ ...i })) } : {}),
    ...(choiceEffects.length?{choiceEffects}:{}),
    ...(unit.itemBanish || unit.anomalyState?.absentUntilTick !== undefined || unit.g23Sion ? {banished:unit.alive && !isPresent(unit,state.tick)} : {}),
    ...(unit.anomalyState || unit.anomalySummon || unit.v20Traits?.minion ? {untargetable:unit.alive && !isSelectable(unit,state.tick)} : {}),
    ...(unit.startingCell ? { startingCell: cellView(unit.startingCell) } : {}) };
}
function combatViewState(state: CombatState) {
  return { ...pick(state, ['combatId', 'tick', 'maxTicks', 'status', 'result']),
    board: boardView(state.board), units: state.units.map(unit => unitView(unit, state)) };
}
export function toCombatViewState(state: CombatState) { return freezeTransientContent(combatViewState(state)); }
export type CombatViewState = ReturnType<typeof toCombatViewState>;
export type CombatViewUnit = CombatViewState['units'][number];

/** Animation facts only. Numerical state updates come from end-of-tick unitUpdated events. */
function animationEvent(event: LedgerCombatEvent) {
  const envelope = pick(event, ['tick', 'eventSeq']);
  switch (event.type) {
    case 'chaosEnergyChanged':case 'melEnergyChanged':return {...envelope,...pick(event,['type','unitId','before','after'])};
    case 'bloodFrenzyChanged':return {...envelope,...pick(event,['type','unitId','active','permanent'])};
    case 'devoured':return {...envelope,...pick(event,['type','unitId','targetId'])};
    case 'movement': return { ...envelope, type: event.type, unitId: event.unitId, from: cellView(event.from), to: cellView(event.to), ...(event.reason ? { reason: event.reason } : {}) };
    case 'attack': return { ...envelope, ...pick(event, ['type', 'attackerId', 'targetId', 'critical']) };
    case 'targetChanged': return { ...envelope, ...pick(event, ['type', 'unitId', 'before', 'after']) };
    case 'unitRevived': return { ...envelope, ...pick(event, ['type','unitId','hp']), sourceId:event.source.ownerId };
    case 'death': return { ...envelope, ...pick(event, ['type', 'unitId']) };
    case 'kill': return { ...envelope, type: event.type, unitId: event.unitId, sourceId: event.source.ownerId };
    case 'growth': return { ...envelope, ...pick(event, ['type', 'unitId', 'amountBps', 'totalBps']) };
    case 'combatFinished': return { ...envelope, ...pick(event, ['type', 'result', 'reason']) };
    case 'packetDamage': return { ...envelope, type: event.type, sourceId: event.outcome.context.source.ownerId,
      targetId: event.outcome.context.targetId, damageType: event.outcome.context.damageType,
      // Display provenance only: skill vs equipment, not the source object or packet id.
      sourceKind: event.outcome.context.source.sourceKind,
      definitionId: event.outcome.context.source.definitionId,
      delivery: event.outcome.context.delivery,
      ...pick(event.outcome, ['hit', 'hpDamage', 'absorbed', 'critical', 'killingPacket']),
      // The killing packet's part past the target's remaining HP (display only: the killing blow's number shows the whole
      // hit). Present only on a killing packet that has some, so every other packet reads as before.
      ...(event.outcome.killingPacket && event.outcome.overkill > 0 ? { overkill: event.outcome.overkill } : {}) };
    case 'heal': return { ...envelope, type: event.type, ...pick(event.outcome, ['targetId', 'actual']),
      shares: event.outcome.shares.map(share => ({ sourceId: share.source.ownerId,
        sourceKind: share.source.sourceKind, definitionId: share.source.definitionId,
        // The heal ledger has no damage delivery. This only fills PacketOrigin so a share
        // can be told from an ability heal; it is not a damage context and does not settle.
        delivery: healShareDelivery(share.source.sourceKind), actual: share.actual })) };
    case 'manaChanged': return { ...envelope, type: event.type, ...pick(event.outcome, ['targetId', 'before', 'after']) };
    case 'cast': return { ...envelope, type: event.type, sourceId: event.receipt.source.ownerId,
      ...pick(event.receipt, ['actionSeq', 'completed', 'actualManaSpent', 'refundedMana']),
      targetIds: [...event.receipt.targetIds], completionCell: cellView(event.receipt.completionCell),
      ...(event.receipt.castIndex !== undefined ? { castIndex: event.receipt.castIndex } : {}),
      ...(event.receipt.branch ? { branch: pick(event.receipt.branch, ['castIndex', 'branch']) } : {}),
      ...(event.receipt.area ? { area: { cells: event.receipt.area.cells.map(c => pick(c, ['col', 'row'])) } } : {}) };
    case 'shieldLayerChanged': return { ...envelope, type: event.type, reason: event.reason,
      ...pick(event.layer, ['key', 'targetId', 'remaining']) };
    case 'statusChanged': return { ...envelope, type: event.type, reason: event.reason,
      ...pick(event.group, ['targetId', 'kind', 'effectiveMagnitudeBps']) };
    case 'statChanged': return { ...envelope, ...pick(event, ['type', 'unitId', 'stat', 'before', 'after']) };
    case 'maxHpChanged': return { ...envelope, ...pick(event, ['type', 'unitId', 'beforeMax', 'afterMax', 'beforeHp', 'afterHp']) };
    // Activities/effect programs contain execution plans. Only their visible consequences are sent.
    case 'activityChanged': case 'effectTriggered': return null;
    // G2-3: membership changes also produce unitEntered/unitLeft state events (seat-mechanics/replay-units.ts).
    case 'unitSpawned': return { ...envelope, type: event.type, sourceId: event.source.ownerId,
      ...pick(event, ['unitId', 'definitionId', 'team']), cell: cellView(event.cell) };
    case 'unitRemoved': return { ...envelope, ...pick(event, ['type', 'unitId', 'reason']) };
    case 'castOutcome': return { ...envelope, ...pick(event, ['type', 'unitId', 'abilityKey', 'outcome']), subOutcomes: [...event.subOutcomes],
      ...(event.castVariant?{castVariant:{...pick(event.castVariant,['actionSeq','move','channelTicks','enhanced']),heroAugmentIds:[...event.castVariant.heroAugmentIds]}}:{}) };
    case 'bindingChanged': return { ...envelope, ...pick(event, ['type', 'unitId', 'bound', 'reason']) };
    case 'combatItemGranted': return { ...envelope, ...pick(event, ['type', 'unitId', 'definitionId']), sourceId: event.source.ownerId };
    case 'abilityMarker': return { ...envelope, ...pick(event, ['type', 'unitId', 'marker', 'arrivalTick']), cell: cellView(event.cell) };
    case 'carryChanged': return { ...envelope, ...pick(event, ['type', 'holderId', 'targetId', 'carried']) };
    case 'attackLaunched': return { ...envelope, ...pick(event, ['type', 'attackerId', 'targetId', 'arrivalTick', 'projectile', 'critical']) };
    case 'attackWindup': return { ...envelope, ...pick(event, ['type', 'attackerId', 'targetId', 'launchTick']) };
    case 'attackWindupCancelled': return { ...envelope, ...pick(event, ['type', 'attackerId', 'targetId']) };
    case 'attackLanded': return { ...envelope, ...pick(event, ['type', 'attackerId', 'targetId', 'hit']) };
    case 'jayceCrystal': return { ...envelope, ...pick(event, ['type', 'unitId', 'phase', 'crystal', 'count', 'cell']) };
    case 'swainAscensionExtended': return { ...envelope, ...pick(event, ['type', 'unitId', 'victimId', 'beforeUntilTick', 'untilTick']) };
    case 'caitlynShotFired': return { ...envelope, ...pick(event, ['type', 'sourceId', 'centreId', 'landTick', 'shot']), centreCell: cellView(event.centreCell) };
    case 'abilityProjectileLaunched': return { ...envelope, ...pick(event, ['type', 'sourceId', 'targetId', 'arrivalTick', 'skill', 'ordinal', 'actionSeq', 'count']), ...(event.fromCell ? { fromCell: cellView(event.fromCell) } : {}), ...(event.fromId ? { fromId: event.fromId } : {}) };
    case 'abilityProjectileLanded': return { ...envelope, ...pick(event, ['type', 'sourceId', 'targetId', 'skill', 'ordinal', 'actionSeq', 'count', 'hit']) };
    case 'abilityEffectEnded': return { ...envelope, ...pick(event, ['type', 'unitId', 'effect']), targetIds: [...event.targetIds] };
    case 'junkerUpgrade': return { ...envelope, ...pick(event, ['type', 'unitId', 'phase', 'actionSeq']), upgrades: [...event.upgrades], targetIds: [...event.targetIds] };
  }
}
type PacketOrigin = {
  readonly sourceKind: 'attack' | 'ability' | 'trait' | 'item' | 'augment' | 'anomaly' | 'enemyGrowth';
  readonly definitionId: string;
  readonly delivery: 'basic-attack' | 'ability-direct' | 'ability-periodic' | 'attack-extra' | 'equipment-proc' | 'item-burn';
};
/** Older replays omit these. New projections always send them; callers must not treat a missing tag as ability damage. */
type RelaxPacketOrigin<T> = T extends { readonly type: 'packetDamage' }
  ? Omit<T, keyof PacketOrigin> & { readonly [K in keyof PacketOrigin]?: PacketOrigin[K] }
  : T extends { readonly type: 'heal'; readonly shares: readonly (infer Share)[] }
    ? Omit<T, 'shares'> & { readonly shares: readonly (Omit<Share, keyof PacketOrigin> & { readonly [K in keyof PacketOrigin]?: PacketOrigin[K] })[] }
    : T;
export type CombatAnimationEvent = RelaxPacketOrigin<NonNullable<ReturnType<typeof animationEvent>>>;
function healShareDelivery(kind: PacketOrigin['sourceKind']): PacketOrigin['delivery'] {
  if (kind === 'ability') return 'ability-direct';
  if (kind === 'item') return 'equipment-proc';
  if (kind === 'attack') return 'basic-attack';
  return 'attack-extra';
}
export type CombatViewEvent = CombatAnimationEvent
  | { readonly type: 'unitUpdated'; readonly unitId: string; readonly changes: Partial<Omit<CombatViewUnit, 'id'>> }
  | import('./seat-mechanics/replay-units').ReplayMembershipEvent;
export interface CombatReplayTick {
  readonly tick: number;
  readonly events: readonly CombatViewEvent[];
  readonly keyframe?: CombatViewState;
}
export interface CombatReplay {
  /** Ephemeral NET6 display buffer; absent from completed recordings and domain saves. */
  readonly stream?: { readonly revision: number; readonly fromTick: number; readonly ended: boolean };
  readonly initial: CombatViewState;
  readonly ticks: readonly CombatReplayTick[];
  readonly terminal: CombatViewState;
}
export type CombatReplayInput = Pick<import('./two-sided-types').BattleResult, 'initial' | 'terminal' | 'events' | 'bankSamples' | 'inputLog'>
  & Partial<Pick<import('./two-sided-types').BattleResult, 'mirrorOfSeatId'>>;
/** Trusted ledger -> detached animation whitelist, in input order; never creates unitUpdated. */
export function toCombatViewEvents(events: readonly LedgerCombatEvent[]): CombatAnimationEvent[] {
  return events.flatMap(event => {
    const view = animationEvent(event); return view ? [view] : [];
  });
}

export interface CombatReplayTask {
  advance(maxTicks: number): CombatReplay | null;
}

// Scalar view fields need no serialization. Objects and non-finite numbers keep
// the original JSON comparison, including its getter and null coercion behavior.
function equalViewField(a: unknown, b: unknown): boolean {
  if (typeof a === typeof b && (typeof a === 'string' || typeof a === 'boolean'
    || typeof a === 'number' && Number.isFinite(a) && Number.isFinite(b))) return a === b;
  return JSON.stringify(a) === JSON.stringify(b);
}

export interface CombatReplayRecorder {
  /** Independent writer over the same immutable frames, for speculative sliced settlement. */
  fork(): CombatReplayRecorder;
  readonly initial: CombatViewState;
  readonly initialFrame: CombatReplayTick;
  record(previousState: CombatState, step: import('./combat').CombatStep): CombatReplayTick;
  finish(terminalState: CombatState): CombatReplay;
}

/** Trusted first-pass states/events only; no combat stepping or ledger authentication. */
export function createCombatReplayRecorder(initialState: CombatState,
  initialEvents: readonly LedgerCombatEvent[]): CombatReplayRecorder {
  if (initialState.tick !== 0) throw new RangeError('invalid-replay-input');
  const freezeReplay = createScopedContentFreezer();
  const initial = freezeReplay(combatViewState(initialState));
  const firstStepEventSeq = initialState.nextEventSeq ?? 0;
  const ticks: CombatReplayTick[] = [freezeReplay({ tick: 0,
    events: toCombatViewEvents(initialEvents.filter(event => event.eventSeq < firstStepEventSeq)) })];
  return branch(initial, ticks, null);
  function branch(previous: CombatViewState, ticks: CombatReplayTick[], result: CombatReplay | null): CombatReplayRecorder {
    return {
      fork: () => branch(previous, [...ticks], result),
      initial, initialFrame: ticks[0],
      record(previousState, next) {
        if (result || previous.status !== 'running' || previousState.combatId !== initial.combatId
          || next.state.combatId !== initial.combatId || previousState.tick !== previous.tick
          || next.state.tick !== previous.tick + 1 || next.state.tick > MAX_COMBAT_TICKS) throw new RangeError('replay-divergence');
        // Whitelists detach nested mutable fields before freezing this tick.
        const view = freezeReplay(combatViewState(next.state));
        const events: CombatViewEvent[] = toCombatViewEvents(toLedgerEvents(next.events));
        const sameMembers = view.units.length === previous.units.length && view.units.every((u, i) => u.id === previous.units[i].id);
        // Align by identity; a keyframe below carries the exact order when the membership events cannot.
        const before = sameMembers ? previous.units : alignReplayUnits(previous.units, view.units, events);
        const ordered = sameMembers || replayOrderFollowsMembership(previous.units, view.units);
        for (let i = 0; i < view.units.length; i++) {
          const unit = view.units[i], prior = before[i];
          if (!prior) continue;
          const changes = Object.fromEntries(Object.entries(unit).filter(([key, value]) => key !== 'id'
            && !equalViewField(value, prior[key as keyof CombatViewUnit])));
          if (Object.keys(changes).length) events.push({ type: 'unitUpdated', unitId: unit.id, changes });
        }
        ticks.push(freezeReplay({ tick: next.state.tick, events,
          ...(!ordered || next.state.tick % COMBAT_REPLAY_KEYFRAME_INTERVAL === 0 || next.state.status === 'finished' ? { keyframe: view } : {}) }));
        previous = view;
        return ticks[ticks.length - 1];
      },
      finish(terminalState) {
        if (terminalState.status !== 'finished' || terminalState.tick < 0 || terminalState.tick > MAX_COMBAT_TICKS)
          throw new RangeError('invalid-replay-input');
        const terminal = freezeReplay(combatViewState(terminalState));
        if (canonicalContent(previous) !== canonicalContent(terminal)) throw new RangeError('replay-divergence');
        return result ??= freezeReplay({ initial, ticks, terminal });
      },
    };
  }
}

/** Trusted complete PvP/PvE battle. Own the input across scheduling pauses. */
export function startCombatReplay(input: CombatReplayInput): CombatReplayTask {
  validateBattleEquipmentLog(input.inputLog, input.terminal.equipmentReceipts, input.terminal.tick);
  if (input.initial.equipmentReceipts || input.initial.pendingEquipment || input.terminal.pendingEquipment
    || input.terminal.units.some(u => u.equipment && !input.initial.strategy?.units.find(s => s.unitId === u.id)?.augmentEquipment) && !input.inputLog?.length) throw new RangeError('battle-input-invalid');
  const freezeReplay = createScopedContentFreezer();
  const battle = structuredClone(input);
  battle.initial.units.forEach(unit => freezeCombatDeclarations(unit));
  if (battle.initial.tick !== 0 || battle.terminal.status !== 'finished'
    || battle.terminal.tick > MAX_COMBAT_TICKS || battle.terminal.tick < 0) throw new RangeError('invalid-replay-input');
  const terminal = freezeReplay(combatViewState(battle.terminal));
  const recorder = createCombatReplayRecorder(battle.initial, battle.events);
  const firstStepEventSeq = battle.initial.nextEventSeq ?? 0;
  let state = battle.initial;
  const bankSamples = battle.bankSamples ?? battle.terminal.bankSamples;
  validateD11BankSamples(bankSamples,battle.terminal.tick);
  // Holder eligibility is authenticated at each sample, after earlier equipment
  // receipts have been replayed. A portable Avarice need not exist at tick zero.
  if (bankSamples?.some(sample => sample.team === 'enemy' && battle.mirrorOfSeatId != null))
    throw new RangeError('invalid-replay-input');
  if (battle.bankSamples && battle.terminal.bankSamples
    && canonicalContent(battle.bankSamples) !== canonicalContent(battle.terminal.bankSamples)) throw new RangeError('replay-divergence');
  let bankCursor=0;
  // Compare the same ordered animation whitelist incrementally. Comparing each
  // canonical element is equivalent to comparing the complete canonical arrays,
  // but leaves no whole-battle serialization work in the final scheduling slice.
  let expectedIndex = 0, divergent = false;
  let comparisonError: unknown;
  let comparisonFailed = false;
  const nextExpected = (): CombatAnimationEvent | undefined => {
    while (expectedIndex < battle.events.length) {
      const event = battle.events[expectedIndex++];
      if (event.eventSeq >= firstStepEventSeq) {
        const visible = animationEvent(event);
        if (visible) return visible;
      }
    }
    return undefined;
  };
  let result: CombatReplay | null = null;
  return { advance(maxTicks) {
    if (!Number.isSafeInteger(maxTicks) || maxTicks < 1) throw new RangeError('invalid-budget');
    if (result) return result;
    let steps = 0;
    while (steps < maxTicks && state.status === 'running' && state.tick < battle.terminal.tick) {
      while(bankSamples?.[bankCursor]?.tick===state.tick){
        const sample=bankSamples[bankCursor++];
        const sampled=sampleD11CombatGold(state,sample.team,sample.liveGold);
        if(sampled===state)throw new RangeError('replay-divergence');
        state=sampled;
      }
      state = installBattleEquipmentBatch(state, battle.terminal.equipmentReceipts?.filter(r => r.input.effectiveTick === state.tick + 1) ?? []);
      const next = stepCombat(state);
      const frame = recorder.record(state, next);
      state = next.state;
      const events = frame.events.filter((event): event is CombatAnimationEvent => 'eventSeq' in event);
      for (const event of events) {
        try {
          const expected = nextExpected();
          if (!expected || canonicalContent(event) !== canonicalContent(expected)) divergent = true;
        } catch (error) {
          if (!comparisonFailed) comparisonError = error;
          comparisonFailed = true;
        }
      }
      steps++;
    }
    if (state.status === 'running' && state.tick < battle.terminal.tick) return null;
    if (canonicalContent(toCombatViewState(state)) !== canonicalContent(terminal)) throw new RangeError('replay-divergence');
    if (bankSamples || battle.inputLog?.length) {
      // PvE carries the private transcript on terminal; it is metadata, not a rule input to stepCombat.
      const { bankSamples: _actualSamples, ...actual } = state;
      const { bankSamples: _expectedSamples, ...expected } = battle.terminal;
      if (bankCursor !== (bankSamples?.length ?? 0) || canonicalContent(actual) !== canonicalContent(expected))
        throw new RangeError('replay-divergence');
    }
    if (comparisonFailed) throw comparisonError;
    if (divergent || nextExpected() !== undefined) {
      throw new RangeError('replay-divergence');
    }
    result = recorder.finish(state);
    return result;
  } };
}

/** Synchronous compatibility wrapper over the bounded replay task. */
export function toCombatReplay(battle: CombatReplayInput): CombatReplay {
  return startCombatReplay(battle).advance(1201)!;
}

/** Display reducer: animation facts never apply damage/mana twice. Keyframes replace after events. */
export function applyCombatReplayTick(view: CombatViewState, frame: CombatReplayTick): CombatViewState {
  if (frame.keyframe) return frame.keyframe;
  let units = view.units;
  for (const event of frame.events) if (event.type === 'unitUpdated') {
    units = units.map(unit => unit.id === event.unitId ? { ...unit, ...event.changes } : unit);
  } else if (event.type === 'unitEntered' || event.type === 'unitLeft') units = applyReplayMembership(units, event);
  return freezeTransientContent({ ...view, tick: frame.tick, units });
}
