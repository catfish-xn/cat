import { describe, expect, it } from 'vitest';
import { stepCombat, type CombatEvent, type CombatState, type CombatUnit } from '../src/simulation/combat';
import { resolveAbility } from '../src/simulation/combat-abilities';
import { EMPTY_RUNTIME } from '../src/simulation/combat-s13-state';
import { hexDistance } from '../src/simulation/board';
import { SWAIN_CROW_BOUNCE, SWAIN_CROW_TICKS, swainCrowOnwardTicks } from '../src/simulation/cast-windup';
import { CUE_OVERRIDES, SWAIN_CROW_BOUNCE as RENDER_SWAIN_CROW_BOUNCE } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { flightTicksFor } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { S13_COMBAT_RULES } from '../src/simulation/s13-rules';
import { CONTENT_DIGEST } from '../src/simulation/content';
import { readCompatibility, routeSaveFile } from '../src/persistence/compatibility';
import { admitArchives } from '../src/replay';
import { restoreMatch, serializeMatch } from '../src/simulation/serialization';
import { M8_VERSION } from '../src/simulation/m8/version';
import { battle, unit } from './combat-helpers';
import { packets } from './helpers/replay2-views';
import { readyMatch } from './match-helpers';

// Swain's back-row crows (12-01, Fable; the 11-19 approved reading that skill projectiles settle where they land): who is hit and
// how much are taken on the cast as before; his target's damage settles where its crows land and each nearby enemy's where its
// onward crow lands. Provisional display timing (no qualified official back-row footage yet), not original data.
const swain = () => unit('p', 'player', 3, 7, { definitionId: 'swain', starLevel: 2, ability: resolveAbility('swain-ranged-ability', 2), hp: 100000, maxHp: 100000,
  armor: 0, magicResist: 0, mana: 100, maxMana: 100, attackDamage: 100, attackRange: 20, abilityPower: 100, baseAttackSpeedBps: 1, cooldownTicks: 2000,
  moveCooldownTicks: 2000, runtime: { ...EMPTY_RUNTIME }, statuses: [], shieldLayers: [], tasks: [], mechanics: [] } as unknown as CombatUnit);
const foe = (id: string, col: number, row: number, hp = 1000000) => unit(id, 'enemy', col, row, { definitionId: 'neutral-stage-2', ability: resolveAbility('neutral-attack', 1),
  hp, maxHp: hp, mana: 0, maxMana: 1, attackDamage: 0, armor: 0, magicResist: 0, cooldownTicks: 100000, moveCooldownTicks: 100000, runtime: { ...EMPTY_RUNTIME },
  statuses: [], shieldLayers: [], tasks: [] } as unknown as CombatUnit);
function run(state: CombatState, n: number) {
  const out: { tick: number; events: readonly CombatEvent[] }[] = [];
  for (let i = 0; i < n && state.status === 'running'; i++) { const r = stepCombat(state); state = r.state; out.push({ tick: r.state.tick, events: r.events }); }
  return out;
}
// His target a (nearest him), then nearby enemies one, two and three hexes from it, and one farther that is not taken.
const scene = () => battle([swain(), foe('a', 3, 4), foe('b', 3, 3), foe('c', 3, 2), foe('d', 2, 1), foe('z', 6, 0)],
  { strategy: { traits: [], units: [] }, combatId: 'swain-crows', rngState: 42 } as any);

describe("Swain's back-row crows settle where they land", () => {
  const out = run(scene(), 40), cast = out.find(s => s.events.some(e => e.type === 'cast'))!.tick;
  const hits = out.flatMap(s => packets(s.events).filter(p => p.source.ownerId === 'p' && p.source.sourceKind === 'ability').map(p => ({ at: s.tick - cast, target: p.unitId, raw: p.raw })));
  const landed = cast + SWAIN_CROW_TICKS.launch + SWAIN_CROW_TICKS.flight;
  it('nothing lands on the cast; his target takes its damage when the crows land', () => {
    expect(hits.filter(h => h.at === 0)).toEqual([]);
    expect(hits.filter(h => h.target === 'a')).toEqual([{ at: landed - cast, target: 'a', raw: 465 }]);
  });
  it('each nearby enemy takes its damage when its onward crow lands, flown on from his target by hexes', () => {
    const from = { col: 3, row: 4 };
    for (const [id, cell] of [['b', { col: 3, row: 3 }], ['c', { col: 3, row: 2 }], ['d', { col: 2, row: 1 }]] as const)
      expect(hits.filter(h => h.target === id), id).toEqual([{ at: landed - cast + swainCrowOnwardTicks(hexDistance(from, cell)), target: id, raw: 60 }]);
    expect(hits.some(h => h.target === 'z')).toBe(false);
  });
  it('launch and landing events carry the crows; the receipt keeps the target first, then the nearby enemies', () => {
    const launched = out.flatMap(s => s.events.filter(e => e.type === 'abilityProjectileLaunched')) as any[];
    expect(launched.map(l => [l.skill, l.targetId, l.tick - cast, l.arrivalTick - l.tick])).toEqual([
      ['swain-crow', 'a', SWAIN_CROW_TICKS.launch, SWAIN_CROW_TICKS.flight],
      ...['b', 'c', 'd'].map(id => ['swain-crow-onward', id, landed - cast, swainCrowOnwardTicks(hexDistance({ col: 3, row: 4 }, ({ b: { col: 3, row: 3 }, c: { col: 3, row: 2 }, d: { col: 2, row: 1 } } as const)[id as 'b' | 'c' | 'd']))]),
    ]);
    const receipt = (out.find(s => s.tick === cast)!.events.find(e => e.type === 'cast') as any).receipt;
    expect(receipt.targetIds).toEqual(['a', 'b', 'c', 'd']);
  });
  it('a state saved with the onward crows waiting to leave replays identically', () => {
    const start = scene(); let mid = start;
    for (let n = 0; n < cast - start.tick + SWAIN_CROW_TICKS.launch + 1; n++) mid = stepCombat(mid).state;
    expect(mid.units.some(u => (u as any).tasks?.some((t: any) => t.kind === 'skillShot' && t.shot?.fromId === 'a'))).toBe(true);
    let x = mid, y = JSON.parse(JSON.stringify(mid)) as CombatState;
    for (let n = 0; n < 30; n++) { const p = stepCombat(x), q = stepCombat(y); expect(q).toEqual(p); x = p.state; y = q.state; }
  });
  it('a target that dies before its crows land takes nothing; the onward crows still fly on from where it fell and land', () => {
    // His target is removed after the crows leave and before they land (as a death by another hand would).
    const start = scene(); let mid = start;
    for (let n = 0; n < cast - start.tick + SWAIN_CROW_TICKS.launch + 1; n++) mid = stepCombat(mid).state;
    mid = structuredClone(mid); Object.assign(mid.units.find(u => u.id === 'a')!, { hp: 0, alive: false });
    const after = run(mid, 30);
    const landedEvents = after.flatMap(s => s.events.filter(e => e.type === 'abilityProjectileLanded')) as any[];
    expect(landedEvents.find(l => l.skill === 'swain-crow')).toMatchObject({ targetId: 'a', hit: false, tick: landed });
    expect(landedEvents.filter(l => l.skill === 'swain-crow-onward').map(l => [l.targetId, l.hit])).toEqual([['b', true], ['c', true], ['d', true]]);
    const struck = after.flatMap(s => packets(s.events).filter(p => p.source.ownerId === 'p' && p.source.sourceKind === 'ability').map(p => [s.tick, p.unitId, p.raw]));
    expect(struck.filter(([, id]) => id === 'a')).toEqual([]);
    const from = { col: 3, row: 4 };
    expect(struck).toEqual([['b', { col: 3, row: 3 }], ['c', { col: 3, row: 2 }], ['d', { col: 2, row: 1 }]].map(([id, cell]) => [landed + swainCrowOnwardTicks(hexDistance(from, cell as { col: number; row: number })), id, 60]));
  });
});

describe("Swain's crow timing: the rules and the render agree", () => {
  it('the onward flight by hexes is the render one, and the flock leaves and lands as the render does', () => {
    expect(SWAIN_CROW_BOUNCE).toEqual(RENDER_SWAIN_CROW_BOUNCE);
    for (let d = 0; d <= 12; d++) expect(swainCrowOnwardTicks(d), `${d} hexes`).toBe(flightTicksFor(d, RENDER_SWAIN_CROW_BOUNCE.perCell, RENDER_SWAIN_CROW_BOUNCE.minTicks, RENDER_SWAIN_CROW_BOUNCE.maxTicks));
    const flock = CUE_OVERRIDES['swain-back']!.filter(c => c.system === '3d2697ac' && c.event === 'projectile' && c.together === 'crows');
    expect(flock.length).toBeGreaterThan(0);
    for (const crow of flock) {
      expect(crow.delay).toBeCloseTo(SWAIN_CROW_TICKS.launch * 0.05, 9);
      expect(crow.travelSeconds).toBeCloseTo(SWAIN_CROW_TICKS.flight * 0.05, 9);
    }
  });
});

const BEFORE_DIGEST = 'fnv1a32-utf16:758165f7';
describe("Swain's crows and Jayce's thrown crystals: files written before them", () => {
  it('the rules have their identifiers and the digest moved', () => {
    expect(S13_COMBAT_RULES.swainCrowLanding).toBe('swain-back-row-crows-settle-on-landing-v1');
    expect(S13_COMBAT_RULES.jayceCrystals).toBe('jayce-crystals-thrown-land-then-chain-explode-v2');
    expect(CONTENT_DIGEST).not.toBe(BEFORE_DIGEST);
  });
  it('a save carrying the earlier digest is rejected as another version, cannot resume or replay, and its archive is quarantined', () => {
    const file = { kind: 'hex-autobattler-save', saveFormatVersion: M8_VERSION.saveFormatVersion, replayFormatVersion: M8_VERSION.replayFormatVersion,
      runId: 'before-swain-crows', createdAt: '2026-12-01T00:00:00Z', match: { ...readyMatch(42), contentDigest: BEFORE_DIGEST }, battles: [], currentBattle: null };
    expect(readCompatibility(file)).toEqual({ status: 'rejected', currentRulesVersion: M8_VERSION.rulesVersion, fileRulesVersion: M8_VERSION.rulesVersion,
      canResume: false, canReplay: false, canExportOriginal: false, reason: 'digest-mismatch' });
    expect(routeSaveFile(file).envelope).toBeNull();
    const admission = admitArchives([file], routeSaveFile);
    expect(admission.records).toEqual([]);
    expect(admission.quarantined.map(q => q.runId)).toEqual(['before-swain-crows']);
    const state = JSON.parse(serializeMatch(readyMatch(42)));
    expect(() => restoreMatch(JSON.stringify({ ...state, contentDigest: BEFORE_DIGEST }))).toThrow('content-digest');
  });
});
