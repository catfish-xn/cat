import { describe, expect, it } from 'vitest';
import { AKALI_DASH_HIT_TICKS, CAST_WINDUP_TICKS, meleeStrikeWindupTicks, MORDEKAISER_SLAM_HIT_TICKS, NAMI_WAVE, VANDER_STRIKE_HIT_TICKS, ZOE_STAR } from '../src/simulation/cast-windup';
import { S13_COMBAT_RULES } from '../src/simulation/s13-rules';
import { CONTENT_DIGEST } from '../src/simulation/content';
import { readCompatibility, routeSaveFile } from '../src/persistence/compatibility';
import { admitArchives } from '../src/replay';
import { restoreMatch, serializeMatch } from '../src/simulation/serialization';
import { M8_VERSION } from '../src/simulation/m8/version';
import { readyMatch } from './match-helpers';

// The 12-01 card-acceptance rules (docs/S13_RULES_GAP.md): each tick count is pinned, so a change to any of them is seen here.
describe('card-acceptance timings', () => {
  it('the read or fitted tick counts', () => {
    expect(NAMI_WAVE).toEqual({ releaseTicks: 8, firstHitTicks: 16, bounceTicks: 8 });
    // 12-02 re-fit to the frame-by-frame official reading (was { releaseTicks: 13, firstHitTicks: 18, outTicks: 6, backTicks: 10 }).
    expect(ZOE_STAR).toEqual({ releaseTicks: 9, firstHitTicks: 13, outTicks: 7, backTicks: 5 });
    expect(AKALI_DASH_HIT_TICKS).toBe(17);
    expect(CAST_WINDUP_TICKS.ekko).toBe(16);
    expect([VANDER_STRIKE_HIT_TICKS, MORDEKAISER_SLAM_HIT_TICKS]).toEqual([11, 16]);
  });
  it('a melee strike winds up for its ticks, never more than half the attack interval, so the attack rate is unchanged', () => {
    expect(meleeStrikeWindupTicks(MORDEKAISER_SLAM_HIT_TICKS, 40)).toBe(16);
    expect(meleeStrikeWindupTicks(MORDEKAISER_SLAM_HIT_TICKS, 20)).toBe(10);
    expect(meleeStrikeWindupTicks(VANDER_STRIKE_HIT_TICKS, 21)).toBe(10);
  });
});

const BEFORE_DIGEST = 'fnv1a32-utf16:0d91e0c5';
describe('card-acceptance rules: files written before them', () => {
  it('the rules have their identifiers and the digest moved', () => {
    expect([S13_COMBAT_RULES.namiWaveLanding, S13_COMBAT_RULES.zoeStarLanding, S13_COMBAT_RULES.akaliDashLanding, S13_COMBAT_RULES.ekkoAfterimageWindup,
      S13_COMBAT_RULES.meleeStrikeWindup, S13_COMBAT_RULES.tristanaDisplay].every(id => typeof id === 'string' && id.endsWith('-v1'))).toBe(true);
    expect(CONTENT_DIGEST).not.toBe(BEFORE_DIGEST);
  });
  it('a save carrying the earlier digest is rejected as another version, cannot resume or replay, and its archive is quarantined', () => {
    const file = { kind: 'hex-autobattler-save', saveFormatVersion: M8_VERSION.saveFormatVersion, replayFormatVersion: M8_VERSION.replayFormatVersion,
      runId: 'before-card-rules', createdAt: '2026-12-01T00:00:00Z', match: { ...readyMatch(42), contentDigest: BEFORE_DIGEST }, battles: [], currentBattle: null };
    expect(readCompatibility(file)).toEqual({ status: 'rejected', currentRulesVersion: M8_VERSION.rulesVersion, fileRulesVersion: M8_VERSION.rulesVersion,
      canResume: false, canReplay: false, canExportOriginal: false, reason: 'digest-mismatch' });
    expect(routeSaveFile(file).envelope).toBeNull();
    const admission = admitArchives([file], routeSaveFile);
    expect(admission.records).toEqual([]);
    expect(admission.quarantined.map(q => q.runId)).toEqual(['before-card-rules']);
    const state = JSON.parse(serializeMatch(readyMatch(42)));
    expect(() => restoreMatch(JSON.stringify({ ...state, contentDigest: BEFORE_DIGEST }))).toThrow('content-digest');
  });
});

// The caster's death (12-01): what has left (Nami's wave, Zoe's star) still lands, as skill projectiles do; a strike still winding
// up (Akali's dash back, Ekko's afterimages) is stopped by the caster's death, as every wind-up landing is.
import { stepCombat, type CombatState } from '../src/simulation/combat';
import { resolveAbility } from '../src/simulation/combat-abilities';
import { EMPTY_RUNTIME } from '../src/simulation/combat-s13-state';
import { releasedLanding } from '../src/simulation/cast-windup';
import { battle, unit } from './combat-helpers';
import { packets } from './helpers/replay2-views';
describe('a caster who dies before a wind-up strike lands', () => {
  for (const [name, ticks] of [['akali', AKALI_DASH_HIT_TICKS], ['ekko', CAST_WINDUP_TICKS.ekko]] as const) it(`${name}: no strike lands after the death`, () => {
    const scene = () => battle([unit('p', 'player', 1, 3, { definitionId: name, ability: resolveAbility(`${name}-ability`, 1), hp: 4000, maxHp: 5000, armor: 0, magicResist: 0,
      mana: 100, maxMana: 100, attackDamage: 100, attackRange: 6, abilityPower: 100, baseAttackSpeedBps: 1, cooldownTicks: 2000, moveCooldownTicks: 2000,
      runtime: { ...EMPTY_RUNTIME }, statuses: [], shieldLayers: [], tasks: [], mechanics: [] }),
      { ...unit('ally', 'player', 6, 7, { definitionId: 'neutral-stage-2', ability: resolveAbility('neutral-attack', 1), hp: 100000, maxHp: 100000, mana: 0, maxMana: 1, attackDamage: 0, cooldownTicks: 100000, moveCooldownTicks: 100000, runtime: { ...EMPTY_RUNTIME }, statuses: [], shieldLayers: [], tasks: [] }) },
      unit('e', 'enemy', 2, 3, { definitionId: 'neutral-stage-2', ability: resolveAbility('neutral-attack', 1), hp: 100000, maxHp: 100000, mana: 0, maxMana: 1,
        attackDamage: 0, cooldownTicks: 100000, moveCooldownTicks: 100000, runtime: { ...EMPTY_RUNTIME }, statuses: [], shieldLayers: [], tasks: [] })], { rngState: 42 });
    let state: CombatState = scene(); state = stepCombat(state).state; // the cast
    state = structuredClone(state);
    const her = state.units.find(u => u.id === 'p')! as any, at = state.tick;
    Object.assign(her, { hp: 0, alive: false, tasks: her.tasks.filter((t: any) => !t.cancellable && (t.attachedDot || releasedLanding(t, at))) });
    let hits = 0;
    for (let i = 0; i < ticks + 5; i++) { const r = stepCombat(state); state = r.state; hits += packets(r.events).filter(p => p.source.ownerId === 'p' && p.source.sourceKind === 'ability').length; }
    expect(hits).toBe(0);
  });
});

// Mordekaiser's last slam (12-01 review): a slam that starts with fewer ticks of empower left than its wind-up lands before the
// empower ends, so it is still a slam (target and splash) with its lifesteal; only its wind-up is shorter.
describe("Mordekaiser's slam near the empower's end", () => {
  it('lands as a slam with lifesteal on its last empowered tick at the latest', () => {
    const morde = unit('p', 'player', 1, 3, { definitionId: 'mordekaiser', ability: resolveAbility('mordekaiser-ability', 1), hp: 1000, maxHp: 5000, armor: 0, magicResist: 0,
      mana: 0, maxMana: 100000, attackDamage: 100, attackRange: 1, abilityPower: 100, baseAttackSpeedBps: 10000, cooldownTicks: 0, moveCooldownTicks: 2000,
      runtime: { ...EMPTY_RUNTIME }, statuses: [], shieldLayers: [], tasks: [], mechanics: [], g22: { initialized: true, rebelTriggered: false, wanted: [], wantedDeaths: 0, mordeUntilTick: 6, reaveUntilTick: 0, reaveBps: 0, exposureFromTick: 0, exposureUntilTick: 0, exposureBps: 0 } } as never);
    const foe = (id: string, col: number) => unit(id, 'enemy', col, 3, { definitionId: 'neutral-stage-2', ability: resolveAbility('neutral-attack', 1), hp: 100000, maxHp: 100000, mana: 0, maxMana: 1,
      attackDamage: 0, cooldownTicks: 100000, moveCooldownTicks: 100000, runtime: { ...EMPTY_RUNTIME }, statuses: [], shieldLayers: [], tasks: [] });
    let state: CombatState = battle([morde, foe('e', 2), foe('f', 3)], { rngState: 42 });
    const slams: [number, string][] = []; let healed = 0;
    for (let i = 0; i < 10; i++) { const r = stepCombat(state); state = r.state;
      for (const p of packets(r.events).filter(p => p.source.ownerId === 'p' && p.damageType === 'magic')) slams.push([r.state.tick, p.unitId]);
      healed += r.events.filter(e => e.type === 'heal' && (e as any).outcome?.targetId === 'p' && (e as any).outcome?.contributions?.some((c: any) => c.source?.definitionId === 'mordekaiser-ability')).length; }
    expect(slams.length).toBeGreaterThanOrEqual(2); expect(new Set(slams.map(([, id]) => id))).toEqual(new Set(['e', 'f']));
    expect(slams.every(([t]) => t < 6)).toBe(true);
    expect(healed).toBeGreaterThan(0);
  });
});
