import { describe, expect, it } from 'vitest';
import { hexDistance, type HexCell } from '../src/simulation/board';
import { resolveAbility } from '../src/simulation/combat-abilities';
import { stepCombat, type CombatEvent, type CombatState, type CombatUnit } from '../src/simulation/combat';
import { EMPTY_RUNTIME } from '../src/simulation/combat-s13-state';
import { CAST_WINDUP_TICKS } from '../src/simulation/cast-windup';
import { settLeftRight } from '../src/simulation/combat-g2-2';
import { SETT_SLAM_SECONDS } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { S13_COMBAT_RULES } from '../src/simulation/s13-rules';
import { CONTENT_DIGEST } from '../src/simulation/content';
import { readCompatibility, routeSaveFile } from '../src/persistence/compatibility';
import { admitArchives } from '../src/replay';
import { restoreMatch, serializeMatch } from '../src/simulation/serialization';
import { M8_VERSION } from '../src/simulation/m8/version';
import { battle, freeze, unit } from './combat-helpers';
import { packets } from './helpers/replay2-views';
import { readyMatch } from './match-helpers';

// Sett's grab (12-08): one enemy on either side (user-approved, as the 14.24 text reads; numbers unchanged), and the slam's
// damage lands CAST_WINDUP_TICKS.sett after the cast (timing only); the pull and the stun stay on the cast.
const c = (col: number, row: number): HexCell => ({ col, row });
const sett = () => unit('p', 'player', 3, 6, { definitionId: 'sett', ability: resolveAbility('sett-ability', 1), hp: 5000, maxHp: 5000,
  mana: 100, maxMana: 100, attackDamage: 100, attackRange: 8, moveCooldownTicks: 1000, baseAttackSpeedBps: 10000, abilityPower: 100,
  runtime: { ...EMPTY_RUNTIME }, tasks: [], statuses: [], shieldLayers: [], mechanics: [] } as unknown as CombatUnit);
const dummy = (id: string, cell: HexCell) => unit(id, 'enemy', cell.col, cell.row, { definitionId: 'neutral-stage-2',
  ability: resolveAbility('neutral-attack', 1), hp: 10000, maxHp: 10000, attackDamage: 0, cooldownTicks: 1000, moveCooldownTicks: 1000 });
const start = (foes: CombatUnit[]) => freeze(battle([sett(), ...foes], { strategy: { traits: [], units: [] }, combatId: 'sett-sides', rngState: 42 } as any));
function run(state: CombatState, n: number) {
  const out: { tick: number; events: readonly CombatEvent[] }[] = [];
  for (let i = 0; i < n && state.status === 'running'; i++) { const r = stepCombat(state); state = r.state; out.push({ tick: r.state.tick, events: r.events }); }
  return { out, state };
}
const grabbed = (out: { events: readonly CombatEvent[] }[]) => out.flatMap(s => s.events).filter(e => e.type === 'cast').flatMap(e => (e as any).receipt.targetIds as string[]);
// His first cast comes within the first few ticks (he starts with full mana).
const OPEN = 4;
const hits = (out: { tick: number; events: readonly CombatEvent[] }[]) => out.flatMap(s => packets(s.events)
  .filter(p => p.source.ownerId === 'p' && p.source.sourceKind === 'ability').map(p => ({ tick: s.tick, id: p.unitId, raw: p.raw })));
const stuns = (out: { tick: number; events: readonly CombatEvent[] }[]) => out.flatMap(s => s.events
  .filter(e => e.type === 'statusChanged' && (e as any).reason === 'applied' && (e as any).group.kind === 'stun').map(e => ({ tick: s.tick, id: (e as any).group.targetId, until: Math.max(...(e as any).group.contributions.map((x: any) => x.expiresAtTick)) })));

describe("Sett grabs one enemy on either side", () => {
  it('takes the nearest on his left and the nearest on his right, not the two nearest', () => {
    // a and b are both on his left and nearer than r, the only one on his right.
    const cells = { a: c(2, 5), b: c(1, 5), r: c(6, 3) };
    expect([settLeftRight(cells.a), settLeftRight(cells.b), settLeftRight(c(3, 6)), settLeftRight(cells.r)]).toEqual([2.5, 1.5, 3, 6.5]);
    expect([hexDistance(c(3, 6), cells.a), hexDistance(c(3, 6), cells.b), hexDistance(c(3, 6), cells.r)]).toEqual([1, 2, 5]);
    const { out } = run(start([dummy('a', cells.a), dummy('b', cells.b), dummy('r', cells.r)]), OPEN);
    expect(grabbed(out)).toEqual(['a', 'r']);
  });
  it('an enemy in his own column may be taken for either side, the left first', () => {
    // As his left: the nearer one in his column is his left, the one on his right his right.
    const { out } = run(start([dummy('col', c(3, 4)), dummy('r', c(5, 4))]), OPEN);
    expect(grabbed(out)).toEqual(['col', 'r']);
    // As his right: one on his left is nearer, so the one in his column is his right.
    const right = run(start([dummy('l', c(2, 5)), dummy('col', c(3, 4))]), OPEN);
    expect(grabbed(right.out)).toEqual(['l', 'col']);
    // The left picks first: the one in his column is nearer, so it is his left; the farther one on the left is not taken and
    // his right is empty (only one grabbed).
    const first = run(start([dummy('l', c(1, 4)), dummy('col', c(3, 4))]), OPEN);
    expect(grabbed(first.out)).toEqual(['col']);
  });
  it('one side empty: only one is grabbed, with the solo bonus on damage and stun', () => {
    const pair = run(start([dummy('a', c(2, 4)), dummy('r', c(5, 4))]), OPEN + CAST_WINDUP_TICKS.sett);
    const solo = run(start([dummy('a', c(2, 4)), dummy('b', c(1, 4))]), OPEN + CAST_WINDUP_TICKS.sett);
    expect(grabbed(solo.out)).toEqual(['a']);
    const base = hits(pair.out).find(h => h.id === 'a')!.raw;
    expect(hits(solo.out)).toEqual([{ tick: hits(pair.out)[0]!.tick, id: 'a', raw: Math.floor(base * 1.5) }]);
    const pairStun = stuns(pair.out).find(s => s.id === 'a')!, soloStun = stuns(solo.out).find(s => s.id === 'a')!;
    const ability = resolveAbility('sett-ability', 1) as any, stun = ability.variables.StunDuration / 10000, bonus = ability.variables.SoloBonus / 10000;
    expect((soloStun.until - soloStun.tick) - (pairStun.until - pairStun.tick)).toBe(Math.round(stun * (1 + bonus) * 20) - Math.round(stun * 20));
  });
});

describe("Sett's slam lands when the two meet", () => {
  it('the pull and the stun stay on the cast; the damage lands CAST_WINDUP_TICKS.sett later, nothing before', () => {
    const { out } = run(start([dummy('a', c(2, 4)), dummy('r', c(5, 4))]), OPEN + CAST_WINDUP_TICKS.sett);
    const cast = out.find(s => s.events.some(e => e.type === 'cast'))!.tick;
    expect(out.find(s => s.tick === cast)!.events.filter(e => e.type === 'movement' && (e as any).reason === 'sett-grab').map(e => (e as any).unitId)).toEqual(['a', 'r']);
    expect(stuns(out).map(s => [s.tick, s.id])).toEqual([[cast, 'a'], [cast, 'r']]);
    expect(hits(out).map(h => [h.tick - cast, h.id])).toEqual([[CAST_WINDUP_TICKS.sett, 'a'], [CAST_WINDUP_TICKS.sett, 'r']]);
  });
  it('the render\'s slam plays on the rules\' slam tick', () => {
    expect(SETT_SLAM_SECONDS * 20).toBe(CAST_WINDUP_TICKS.sett);
  });
  it('one dead before the slam takes nothing; the solo bonus stays as counted on the cast', () => {
    const first = run(start([dummy('a', c(2, 4)), dummy('r', c(5, 4))]), OPEN);
    const mid = structuredClone(first.state); Object.assign(mid.units.find(u => u.id === 'r')!, { hp: 0, alive: false });
    const after = run(mid, CAST_WINDUP_TICKS.sett);
    const full = run(start([dummy('a', c(2, 4)), dummy('r', c(5, 4))]), OPEN + CAST_WINDUP_TICKS.sett);
    expect(hits(after.out)).toEqual(hits(full.out).filter(h => h.id === 'a'));
  });
});

const BEFORE_DIGEST = 'fnv1a32-utf16:aec833e6';
describe("Sett's grab: files written before it", () => {
  it('the rule has its identifier and the digest moved', () => {
    expect(S13_COMBAT_RULES.settEitherSide).toBe('sett-grabs-one-enemy-either-side-damage-on-slam-v1');
    expect(CONTENT_DIGEST).not.toBe(BEFORE_DIGEST);
  });
  it('a save carrying the earlier digest is rejected as another version, cannot resume or replay, and its archive is quarantined', () => {
    const file = { kind: 'hex-autobattler-save', saveFormatVersion: M8_VERSION.saveFormatVersion, replayFormatVersion: M8_VERSION.replayFormatVersion,
      runId: 'before-sett-sides', createdAt: '2026-12-08T00:00:00Z', match: { ...readyMatch(42), contentDigest: BEFORE_DIGEST }, battles: [], currentBattle: null };
    expect(readCompatibility(file)).toEqual({ status: 'rejected', currentRulesVersion: M8_VERSION.rulesVersion, fileRulesVersion: M8_VERSION.rulesVersion,
      canResume: false, canReplay: false, canExportOriginal: false, reason: 'digest-mismatch' });
    expect(routeSaveFile(file).envelope).toBeNull();
    const admission = admitArchives([file], routeSaveFile);
    expect(admission.records).toEqual([]);
    expect(admission.quarantined.map(q => q.runId)).toEqual(['before-sett-sides']);
    const state = JSON.parse(serializeMatch(readyMatch(42)));
    expect(() => restoreMatch(JSON.stringify({ ...state, contentDigest: BEFORE_DIGEST }))).toThrow('content-digest');
  });
});
