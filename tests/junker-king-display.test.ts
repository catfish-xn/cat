import { describe, expect, it } from 'vitest';
import { stepCombat, type CombatEvent, type CombatState, type CombatUnit } from '../src/simulation/combat';
import { resolveAbility } from '../src/simulation/combat-abilities';
import { EMPTY_RUNTIME } from '../src/simulation/combat-s13-state';
import { S13_COMBAT_RULES } from '../src/simulation/s13-rules';
import { CONTENT_DIGEST } from '../src/simulation/content';
import { readCompatibility, routeSaveFile } from '../src/persistence/compatibility';
import { admitArchives } from '../src/replay';
import { restoreMatch, serializeMatch } from '../src/simulation/serialization';
import { M8_VERSION } from '../src/simulation/m8/version';
import { battle, freeze, unit } from './combat-helpers';
import { packets } from './helpers/replay2-views';
import { readyMatch } from './match-helpers';

// Junker King (12-09, display only): Rumble's upgrades held at the start and each one going off are events for the renderer;
// nothing else in the fight changes (docs/S13_RULES_GAP.md 机械公敌升级的显示事件).
type Upgrade = Extract<CombatEvent, { type: 'junkerUpgrade' }>;
const VALUES = { flame: 0, rod: 0, repair: 0, death: 0, tank: 0, titan: 0 };
function rumble(values: Partial<typeof VALUES>, patch: Partial<CombatUnit> = {}): CombatUnit {
  return unit('p', 'player', 1, 3, { definitionId: 'rumble', starLevel: 2, ability: resolveAbility('rumble-ability', 2), hp: 4000, maxHp: 5000,
    armor: 40, magicResist: 60, mana: 0, maxMana: 150, attackDamage: 100, attackRange: 1, abilityPower: 100, baseAttackSpeedBps: 1, cooldownTicks: 1000,
    moveCooldownTicks: 1000, runtime: { ...EMPTY_RUNTIME }, statuses: [], shieldLayers: [], tasks: [],
    mechanics: [{ source: { ownerId: 'p', sourceKind: 'trait', definitionId: 'junker-king', instanceId: 'test', effectIndex: 0 }, mechanic: 'g23Junker',
      values: { ...VALUES, ...values } }], ...patch });
}
function dummy(id = 'e', patch: Partial<CombatUnit> = {}): CombatUnit {
  return unit(id, 'enemy', 2, 3, { definitionId: 'neutral-stage-2', ability: resolveAbility('neutral-attack', 1), hp: 100000, maxHp: 100000, mana: 0,
    maxMana: 1, attackDamage: 0, cooldownTicks: 1000, moveCooldownTicks: 1000, runtime: { ...EMPTY_RUNTIME }, statuses: [], shieldLayers: [], tasks: [], ...patch });
}
function run(state: CombatState, steps: number): CombatEvent[] {
  const out: CombatEvent[] = [];
  for (let i = 0; i < steps && state.status === 'running'; i++) { const step = stepCombat(freeze(state)); state = step.state; out.push(...step.events); }
  return out;
}
const upgrades = (events: readonly CombatEvent[]) => events.filter((e): e is Upgrade => e.type === 'junkerUpgrade');
const fired = (events: readonly CombatEvent[], id: string) => upgrades(events).filter(e => e.phase === 'fired' && e.upgrades[0] === id);
const junkerPackets = (events: readonly CombatEvent[]) => packets(events).filter(p => p.source.definitionId === 'junker-king');

describe('Junker King display events', () => {
  it('on the first tick, each Rumble shows the upgrades he fights with, once', () => {
    const events = run(battle([rumble({ flame: 1, repair: 1, death: 1 }), dummy()], { rngState: 42 }), 3);
    expect(upgrades(events).filter(e => e.phase === 'held')).toEqual([
      expect.objectContaining({ tick: 1, unitId: 'p', upgrades: ['flame', 'repair', 'death'], targetIds: [], actionSeq: -1 })]);
    const titan = run(battle([rumble({ flame: 1, rod: 1, repair: 1, death: 1, tank: 1, titan: 1 }), dummy()], { rngState: 42 }), 1);
    expect(upgrades(titan).find(e => e.phase === 'held')?.upgrades)
      .toEqual(['flame', 'rod', 'repair', 'death', 'tank', 'titan']);
    expect(upgrades(run(battle([rumble({}, { mechanics: [] }), dummy()], { rngState: 42 }), 3))).toEqual([]);
  });

  it('the flamethrower and the tankbuster name their targets and share their damage\'s actionSeq and tick', () => {
    const events = run(battle([rumble({ flame: 1, tank: 1 }), dummy(), dummy('far', { cell: { col: 5, row: 0 } })], { rngState: 42 }), 125);
    const flames = fired(events, 'flame'), tanks = fired(events, 'tank'), hits = junkerPackets(events);
    expect(flames.length).toBeGreaterThan(3);
    expect(tanks.length).toBeGreaterThan(0);
    for (const e of [...flames, ...tanks]) {
      const mine = hits.filter(p => p.actionSeq === e.actionSeq);
      expect(mine.length).toBe(e.targetIds.length);
      expect(mine.every(p => p.tick === e.tick && e.targetIds.includes(p.unitId))).toBe(true);
    }
    // The flamethrower reaches only the enemy next to him; the far one is never in its targets.
    expect(flames.every(e => e.targetIds.join() === 'e')).toBe(true);
    expect(tanks.every(e => e.targetIds.length === 1)).toBe(true);
  });

  it('the rod names its target on launch; its burn settles later under the same actionSeq', () => {
    const events = run(battle([rumble({ rod: 1 }), dummy()], { rngState: 42 }), 145);
    const [launch] = fired(events, 'rod');
    expect(launch).toEqual(expect.objectContaining({ unitId: 'p', targetIds: ['e'] }));
    const burn = packets(events).filter(p => p.actionSeq === launch!.actionSeq);
    expect(burn.length).toBeGreaterThan(0);
    expect(burn.every(p => p.tick > launch!.tick && p.unitId === 'e')).toBe(true);
  });

  it('the microbots show on Rumble when they heal him, with actionSeq -1 (no damage)', () => {
    const events = run(battle([rumble({ repair: 1 }), dummy()], { rngState: 42 }), 125);
    const repairs = fired(events, 'repair');
    expect(repairs.length).toBeGreaterThan(0);
    for (const e of repairs) {
      expect(e.targetIds).toEqual(['p']);
      expect(e.actionSeq).toBe(-1);
      expect(events.some(h => h.type === 'heal' && h.tick === e.tick)).toBe(true);
    }
  });

  it('self-destruct goes off on his death at the enemies its blast hits', () => {
    const player = rumble({ death: 1 }, { starLevel: 3, hp: 1, maxHp: 1 });
    const events = run(battle([player, dummy('e', { hp: 10000, maxHp: 10000, attackDamage: 1000, cooldownTicks: 0 })], { rngState: 42 }), 1);
    const [blast] = fired(events, 'death');
    expect(blast).toEqual(expect.objectContaining({ unitId: 'p', targetIds: ['e'] }));
    expect(junkerPackets(events).map(p => p.actionSeq)).toEqual([blast!.actionSeq]);
  });
});

// Display events change replays, so the rule identifier is part of the content digest: a save written under the digest just
// before it is turned away as another version, never replayed with the events missing.
const BEFORE_DIGEST = 'fnv1a32-utf16:47049bed';
describe('Junker King display events: files written before them', () => {
  it('the rule has its own identifier and the digest moved', () => {
    expect(S13_COMBAT_RULES.junkerKingDisplay).toBe('junker-king-display-v1');
    expect(CONTENT_DIGEST).not.toBe(BEFORE_DIGEST);
  });
  it('a save carrying the earlier digest is rejected as another version, cannot resume or replay, and its archive is quarantined', () => {
    const file = { kind: 'hex-autobattler-save', saveFormatVersion: M8_VERSION.saveFormatVersion, replayFormatVersion: M8_VERSION.replayFormatVersion,
      runId: 'before-junker-king-display', createdAt: '2026-12-09T00:00:00Z', match: { ...readyMatch(42), contentDigest: BEFORE_DIGEST }, battles: [], currentBattle: null };
    expect(readCompatibility(file)).toEqual({ status: 'rejected', currentRulesVersion: M8_VERSION.rulesVersion, fileRulesVersion: M8_VERSION.rulesVersion,
      canResume: false, canReplay: false, canExportOriginal: false, reason: 'digest-mismatch' });
    expect(routeSaveFile(file).envelope).toBeNull();
    const admission = admitArchives([file], routeSaveFile);
    expect(admission.records).toEqual([]);
    expect(admission.quarantined.map(q => q.runId)).toEqual(['before-junker-king-display']);
    const state = JSON.parse(serializeMatch(readyMatch(42)));
    expect(() => restoreMatch(JSON.stringify({ ...state, contentDigest: BEFORE_DIGEST }))).toThrow('content-digest');
  });
});
