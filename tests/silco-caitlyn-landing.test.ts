import { describe, expect, it } from 'vitest';
import { stepCombat, type CombatEvent, type CombatState, type CombatUnit } from '../src/simulation/combat';
import { resolveAbility } from '../src/simulation/combat-abilities';
import { EMPTY_RUNTIME, applyStatus, origin, type S13Unit } from '../src/simulation/combat-s13-state';
import { CAITLYN_SHOT_FLIGHT_TICKS, CAITLYN_SHOT_LAND_TICKS, SILCO_JAR_LAND_TICKS } from '../src/simulation/cast-windup';
import { hexDistance } from '../src/simulation/board';
import { S13_COMBAT_RULES } from '../src/simulation/s13-rules';
import { CONTENT_DIGEST } from '../src/simulation/content';
import { readCompatibility, routeSaveFile } from '../src/persistence/compatibility';
import { admitArchives } from '../src/replay';
import { restoreMatch, serializeMatch } from '../src/simulation/serialization';
import { M8_VERSION } from '../src/simulation/m8/version';
import { battle, unit } from './combat-helpers';
import { packets } from './helpers/replay2-views';
import { readyMatch } from './match-helpers';

// Silco's jar and Caitlyn's Air Raid bombs settle where they land (12-08, timing only; docs/S13_RULES_GAP.md 希尔科罐子、凯特琳炸弹落地结算).
function hero(name: string, patch: Partial<CombatUnit> = {}): CombatUnit {
  return unit('p', 'player', 3, 7, { definitionId: name, starLevel: 1, ability: resolveAbility(name + '-ability', 1), hp: 5000, maxHp: 5000,
    armor: 0, magicResist: 0, mana: 100, maxMana: 100, attackDamage: 100, attackRange: 6, abilityPower: 100, baseAttackSpeedBps: 1,
    cooldownTicks: 1000, moveCooldownTicks: 1000, runtime: { ...EMPTY_RUNTIME }, statuses: [], shieldLayers: [], tasks: [], mechanics: [], ...patch });
}
function dummy(id: string, col: number, row: number, patch: Partial<CombatUnit> = {}): CombatUnit {
  return unit(id, 'enemy', col, row, { definitionId: 'neutral-stage-2', ability: resolveAbility('neutral-attack', 1), hp: 100000, maxHp: 100000,
    armor: 0, magicResist: 0, mana: 0, maxMana: 1, attackDamage: 0, cooldownTicks: 1000, moveCooldownTicks: 1000,
    runtime: { ...EMPTY_RUNTIME }, statuses: [], shieldLayers: [], tasks: [], ...patch });
}
type Step = { tick: number; events: readonly CombatEvent[] };
function run(state: CombatState, count: number, each?: (state: CombatState) => CombatState) {
  const out: Step[] = [];
  for (let n = 0; n < count && state.status === 'running'; n++) { const r = stepCombat(state); state = each ? each(r.state) : r.state; out.push({ tick: state.tick, events: r.events }); }
  return { state, out };
}
const abilityHits = (out: Step[]) => out.flatMap(s => packets(s.events).filter(x => x.source.ownerId === 'p' && x.source.sourceKind === 'ability')
  .map(x => ({ tick: s.tick, target: x.unitId, raw: x.raw })));
const fired = (out: Step[]) => out.flatMap(s => s.events.filter((e): e is Extract<CombatEvent, { type: 'caitlynShotFired' }> => e.type === 'caitlynShotFired'));

describe("Silco's jar settles where it breaks", () => {
  it('is thrown on the cast and breaks SILCO_JAR_LAND_TICKS later; its damage comes then, not on the cast', () => {
    const start = battle([hero('silco'), dummy('e', 3, 5)], { rngState: 42 }), cast = start.tick + 1;
    const r = run(start, SILCO_JAR_LAND_TICKS + 2);
    expect(r.out.flatMap(s => s.events.filter(e => e.type === 'abilityProjectileLaunched')))
      .toMatchObject([{ tick: cast, sourceId: 'p', targetId: 'e', skill: 'silco-jar', arrivalTick: cast + SILCO_JAR_LAND_TICKS }]);
    expect(r.out.flatMap(s => s.events.filter(e => e.type === 'abilityProjectileLanded')))
      .toMatchObject([{ tick: cast + SILCO_JAR_LAND_TICKS, skill: 'silco-jar', hit: true }]);
    expect(abilityHits(r.out)).toEqual([{ tick: cast + SILCO_JAR_LAND_TICKS, target: 'e', raw: 100 }]);
  });
  it('a target dead before it breaks takes nothing, nobody else is hit instead, and the monstrosities still come', () => {
    const start = battle([hero('silco'), dummy('e', 3, 5), dummy('f', 4, 5)], { rngState: 42 });
    const thrown = run(start, 1).state;
    const aimed = thrown.units.find(u => u.id === 'p')!.tasks!.find(t => t.kind === 'skillShot')!.targetId!;
    const dead = structuredClone(thrown);
    Object.assign(dead.units.find(u => u.id === aimed)!, { hp: 0, alive: false });
    const r = run(dead, SILCO_JAR_LAND_TICKS + 1);
    expect(r.out.flatMap(s => s.events.filter(e => e.type === 'abilityProjectileLanded'))).toMatchObject([{ targetId: aimed, skill: 'silco-jar', hit: false }]);
    expect(abilityHits(r.out)).toEqual([]);
    // The monstrosities' strikes are still waiting.
    expect(dead.units.find(u => u.id === 'p')!.tasks!.filter(t => t.kind === 'g23Magic').length).toBeGreaterThan(0);
  });
  it('no monstrosity strikes before the jar breaks, and all their strikes still come', () => {
    const start = battle([hero('silco'), dummy('e', 3, 5)], { rngState: 42 }), cast = start.tick + 1;
    const r = run(start, 250);
    const hits = abilityHits(r.out), jar = hits.find(h => h.raw === 100)!;
    expect(jar.tick).toBe(cast + SILCO_JAR_LAND_TICKS);
    const strikes = hits.filter(h => h !== jar);
    expect(strikes.length).toBe(20);
    expect(strikes.every(h => h.tick >= jar.tick)).toBe(true);
  });
  it('a monstrosity that would strike sooner waits for the jar to break', () => {
    // With the real values the first strike is long after the jar; a short monstrosity life shows the guard itself.
    const real = resolveAbility('silco-ability', 1);
    if (real.kind !== 's13') throw new Error('silco is an s13 ability');
    const ability = { ...real, variables: { ...real.variables, MinionDuration: 4000 } };
    const start = battle([hero('silco', { ability }), dummy('e', 3, 5)], { rngState: 42 }), cast = start.tick + 1;
    const r = run(start, 60);
    const hits = abilityHits(r.out), jar = hits.find(h => h.raw === 100)!;
    expect(jar.tick).toBe(cast + SILCO_JAR_LAND_TICKS);
    const strikes = hits.filter(h => h !== jar);
    expect(strikes.length).toBe(20);
    expect(Math.min(...strikes.map(h => h.tick))).toBe(jar.tick);
  });
});

describe("Caitlyn's Air Raid bombs are fired late and settle where they land", () => {
  // A second unit on her side keeps the fight going once she falls.
  const raid = () => battle([hero('caitlyn'), { ...dummy('q', 6, 7), team: 'player' }, dummy('e', 3, 3), dummy('f', 4, 3), dummy('g', 0, 0)], { rngState: 42 });
  it('each shot is fired CAITLYN_SHOT_FLIGHT_TICKS before it lands, CAITLYN_SHOT_LAND_TICKS after its old moment; spacing unchanged', () => {
    const start = raid(), cast = start.tick + 1;
    const r = run(start, 75 + CAITLYN_SHOT_LAND_TICKS + 2);
    const shots = fired(r.out);
    expect(shots.map(e => e.shot)).toEqual([0, 1, 2, 3]);
    // Old moments: the cast tick and every quarter of the five-second raid after it.
    expect(shots.map(e => e.tick)).toEqual([0, 25, 50, 75].map(t => cast + t + CAITLYN_SHOT_LAND_TICKS - CAITLYN_SHOT_FLIGHT_TICKS));
    for (const shot of shots) expect(shot.landTick).toBe(shot.tick + CAITLYN_SHOT_FLIGHT_TICKS);
    // Nothing of the raid lands before the first landing; every landing tick carries damage.
    const hits = abilityHits(r.out);
    expect(hits.length).toBeGreaterThan(0);
    expect(new Set(hits.map(h => h.tick))).toEqual(new Set(shots.map(s => s.landTick)));
  });
  it('the fire event names the centre and its cell; the bomb strikes that cell even if the centre walked off', () => {
    const start = raid();
    const r1 = run(start, CAITLYN_SHOT_LAND_TICKS - CAITLYN_SHOT_FLIGHT_TICKS + 1);
    const shot = fired(r1.out)[0]!;
    const centre = r1.state.units.find(u => u.id === shot.centreId)!;
    expect(shot.centreCell).toEqual(centre.cell);
    // The centre leaves for a cell more than a hex from the bomb's cell before it lands.
    const moved = structuredClone(r1.state);
    const away = [{ col: 6, row: 0 }, { col: 0, row: 3 }].find(c => hexDistance(c, shot.centreCell) > 1 && !moved.units.some(u => u.cell.col === c.col && u.cell.row === c.row))!;
    const centre2 = moved.units.find(u => u.id === shot.centreId)!;
    Object.assign(centre2, { cell: away });
    const r2 = run(moved, CAITLYN_SHOT_FLIGHT_TICKS + 1);
    const landing = abilityHits(r2.out).filter(h => h.tick === shot.landTick);
    expect(landing.map(h => h.target)).not.toContain(shot.centreId);
  });
  it('the centre, still within a hex when the bomb lands, takes the bomb and the headshot', () => {
    const start = raid();
    const r = run(start, CAITLYN_SHOT_LAND_TICKS + 1);
    const shot = fired(r.out)[0]!;
    const atLanding = abilityHits(r.out).filter(h => h.tick === shot.landTick && h.target === shot.centreId);
    expect(atLanding.length).toBe(2);
  });
  // Only the timing moved (12-08 review): a stun or her death still cancels exactly the shots whose old moment in the raid has
  // not come; a shot past its old moment is committed and is fired and lands as scheduled.
  const kill = (state: CombatState) => { const next = structuredClone(state); Object.assign(next.units.find(u => u.id === 'p')!, { hp: 0, alive: false }); return next; };
  const stun = (state: CombatState) => {
    const next = structuredClone(state);
    const p = next.units.find(u => u.id === 'p')! as S13Unit, e = next.units.find(u => u.id === 'e')! as S13Unit;
    applyStatus(p, origin(e), 'stun', 0, 40, next.tick, [], true);
    return next;
  };
  const landTick = (start: CombatState, shot: number) => start.tick + 1 + shot * 25 + CAITLYN_SHOT_LAND_TICKS;
  it('stunned after the raid is over, every shot still comes', () => {
    const start = raid(), cast = start.tick + 1;
    const r1 = run(start, 101);
    expect(r1.state.tick).toBe(cast + 100);
    expect(fired(r1.out).map(e => e.shot)).toEqual([0, 1, 2]);
    const r2 = run(stun(r1.state), 60);
    expect(fired(r2.out).map(e => e.shot)).toEqual([3]);
    expect(abilityHits(r2.out).some(h => h.tick === landTick(start, 3))).toBe(true);
  });
  it('stunned mid-raid, the shots past their old moment come and the later ones do not', () => {
    const start = raid(), cast = start.tick + 1;
    const r1 = run(start, 31);
    expect(r1.state.tick).toBe(cast + 30);
    expect(fired(r1.out)).toEqual([]);
    const r2 = run(stun(r1.state), 100);
    expect(fired(r2.out).map(e => e.shot)).toEqual([0, 1]);
    expect(new Set(abilityHits(r2.out).map(h => h.tick))).toEqual(new Set([landTick(start, 0), landTick(start, 1)]));
  });
  it("dead after a shot's old moment but before it is fired, that shot is still fired and lands; the later ones never come", () => {
    const start = raid(), cast = start.tick + 1;
    const r1 = run(start, 6);
    expect(r1.state.tick).toBe(cast + 5);
    const r2 = run(kill(r1.state), 100);
    expect(fired(r2.out).map(e => e.shot)).toEqual([0]);
    expect(new Set(abilityHits(r2.out).map(h => h.tick))).toEqual(new Set([landTick(start, 0)]));
  });
  it('dead after the first shot is fired: it and the next shot (already past its old moment) land; the last two never come', () => {
    const start = raid();
    const r1 = run(start, CAITLYN_SHOT_LAND_TICKS - CAITLYN_SHOT_FLIGHT_TICKS + 1);
    expect(fired(r1.out).map(e => e.shot)).toEqual([0]);
    const r2 = run(kill(r1.state), 100);
    expect(fired(r2.out).map(e => e.shot)).toEqual([1]);
    expect(new Set(abilityHits(r2.out).map(h => h.tick))).toEqual(new Set([landTick(start, 0), landTick(start, 1)]));
  });
});

// Both timings change battle results, so their rule identifiers are part of the content digest: a save written under the
// digest just before them is turned away as another version, never replayed under the new rules.
const BEFORE_DIGEST = 'fnv1a32-utf16:0d91e0c5';
describe('Silco jar and Caitlyn bombs: files written before them', () => {
  it('the rules have their own identifiers and the digest moved', () => {
    expect(S13_COMBAT_RULES.silcoJarLanding).toBe('silco-jar-settles-on-landing-v1');
    expect(S13_COMBAT_RULES.caitlynBombLanding).toBe('caitlyn-bombs-fire-late-settle-on-landing-cell-v1');
    expect(CONTENT_DIGEST).not.toBe(BEFORE_DIGEST);
  });
  it('a save carrying the earlier digest is rejected as another version, cannot resume or replay, and its archive is quarantined', () => {
    const file = { kind: 'hex-autobattler-save', saveFormatVersion: M8_VERSION.saveFormatVersion, replayFormatVersion: M8_VERSION.replayFormatVersion,
      runId: 'before-silco-caitlyn-landing', createdAt: '2026-12-08T00:00:00Z', match: { ...readyMatch(42), contentDigest: BEFORE_DIGEST }, battles: [], currentBattle: null };
    expect(readCompatibility(file)).toEqual({ status: 'rejected', currentRulesVersion: M8_VERSION.rulesVersion, fileRulesVersion: M8_VERSION.rulesVersion,
      canResume: false, canReplay: false, canExportOriginal: false, reason: 'digest-mismatch' });
    expect(routeSaveFile(file).envelope).toBeNull();
    const admission = admitArchives([file], routeSaveFile);
    expect(admission.records).toEqual([]);
    expect(admission.quarantined.map(q => q.runId)).toEqual(['before-silco-caitlyn-landing']);
    const state = JSON.parse(serializeMatch(readyMatch(42)));
    expect(() => restoreMatch(JSON.stringify({ ...state, contentDigest: BEFORE_DIGEST }))).toThrow('content-digest');
  });
});
