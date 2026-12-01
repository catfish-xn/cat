import { describe, expect, it } from 'vitest';
import { stepCombat, type CombatEvent } from '../src/simulation/combat';
import { resolveAbility } from '../src/simulation/combat-abilities';
import { EMPTY_RUNTIME } from '../src/simulation/combat-s13-state';
import { JINX_ROCKET_FLIGHT_TICKS_BY_HEX, jinxRocketFlightTicks } from '../src/simulation/cast-windup';
import { jinxRocketEpicenter } from '../src/simulation/ability-projectile';
import { DEFAULT_BOARD, hexDistance } from '../src/simulation/board';
import { S13_COMBAT_RULES } from '../src/simulation/s13-rules';
import { CONTENT_DIGEST } from '../src/simulation/content';
import { readCompatibility, routeSaveFile } from '../src/persistence/compatibility';
import { admitArchives } from '../src/replay';
import { restoreMatch, serializeMatch } from '../src/simulation/serialization';
import { M8_VERSION } from '../src/simulation/m8/version';
import { JINX_ROCKET_FLOWN, jinxRocketTimes } from '../src/rendering/three-mode/vfx-ltk/champions/jinx';
import { battle, unit } from './combat-helpers';
import { readyMatch } from './match-helpers';

// Jinx's rocket flight by distance (12-01, user decision, timing only; docs/S13_RULES_GAP.md 金克丝大火箭落地拍数): from her
// cell at the launch to the epicenter, the table's ticks (the last entry for that many hexes and more). Who is hit, the amount,
// the falloff and the epicenter are unchanged.
describe('Jinx rocket flight by distance', () => {
  it('the table, hex by hex from 0 to past the board\'s farthest: near keeps the earlier flight, farther lands later', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map(jinxRocketFlightTicks)).toEqual([10, 10, 13, 17, 20, 24, 24, 24]);
    expect(JINX_ROCKET_FLIGHT_TICKS_BY_HEX.every(Number.isInteger)).toBe(true);
  });
  it('the farthest a Jinx can stand from her epicenter on our board is the table\'s last entry (either side)', () => {
    const far = (team: 'player' | 'enemy') => Math.max(...Array.from({ length: DEFAULT_BOARD.rows }, (_, row) => Array.from({ length: DEFAULT_BOARD.columns },
      (_, col) => hexDistance({ col, row }, jinxRocketEpicenter(DEFAULT_BOARD, team)))).flat());
    expect(far('player')).toBe(JINX_ROCKET_FLIGHT_TICKS_BY_HEX.length - 1);
    expect(far('enemy')).toBe(JINX_ROCKET_FLIGHT_TICKS_BY_HEX.length - 1);
  });
  const mirror = (team: 'player' | 'enemy', col: number, row: number) => team === 'player' ? { col, row } : { col: DEFAULT_BOARD.columns - 1 - col, row: DEFAULT_BOARD.rows - 1 - row };
  const rocket = (team: 'player' | 'enemy', col: number, row: number) => {
    const other = team === 'player' ? 'enemy' : 'player', at = mirror(team, col, row);
    const jinx = unit('j', team, at.col, at.row, { definitionId: 'jinx', starLevel: 2, ability: resolveAbility('jinx-ability', 2), hp: 100000, maxHp: 100000, mana: 0, maxMana: 60,
      attackDamage: 100, abilityPower: 100, attackRange: 20, baseAttackSpeedBps: 10000, cooldownTicks: 0, moveCooldownTicks: 100000,
      runtime: { ...EMPTY_RUNTIME }, statuses: [], tasks: [], shieldLayers: [], mechanics: [] } as any);
    const foe = (id: string, c: number, r: number) => { const p = mirror(other, c, r); return unit(id, other, p.col, p.row, { definitionId: 'neutral-stage-2',
      ability: resolveAbility('neutral-attack', 1), hp: 10000000, maxHp: 10000000, mana: 0, maxMana: 0, attackDamage: 0, cooldownTicks: 100000, moveCooldownTicks: 100000,
      runtime: { ...EMPTY_RUNTIME }, statuses: [], tasks: [], shieldLayers: [] } as any); };
    let state = battle([jinx, foe('a', 3, 3), foe('b', 0, 0)], { strategy: { traits: [], units: [] }, combatId: 'jinx-flight', rngState: 42 } as any);
    const events: CombatEvent[] = [];
    for (let i = 0; i < 420 && state.status === 'running'; i++) { const r = stepCombat(state); state = r.state; events.push(...r.events); }
    const launched = events.find(e => e.type === 'abilityProjectileLaunched' && e.skill === 'jinx-rocket')!;
    const landed = events.find(e => e.type === 'abilityProjectileLanded' && e.skill === 'jinx-rocket')!;
    return { at, launched, landed };
  };
  it('a far Jinx lands later than a near one, by the table; the landing is the launch event\'s arrival', () => {
    for (const row of [4, 7]) {
      const { at, launched, landed } = rocket('player', 3, row);
      if (launched.type !== 'abilityProjectileLaunched') throw Error('launch');
      expect(launched.arrivalTick - launched.tick).toBe(jinxRocketFlightTicks(hexDistance(at, jinxRocketEpicenter(DEFAULT_BOARD, 'player'))));
      expect(landed.tick).toBe(launched.arrivalTick);
    }
  });
  it('mirrored boards: an enemy-side Jinx lands on the same tick after her launch as a player-side one', () => {
    for (const row of [4, 6, 7]) {
      const p = rocket('player', 3, row), e = rocket('enemy', 3, row);
      if (p.launched.type !== 'abilityProjectileLaunched' || e.launched.type !== 'abilityProjectileLaunched') throw Error('launch');
      expect(e.launched.arrivalTick - e.launched.tick).toBe(p.launched.arrivalTick - p.launched.tick);
    }
  });
  it('drawn (renderer): from two hexes to the farthest the rocket is never compressed and still waits at the landing point', () => {
    for (let hexes = 2; hexes <= JINX_ROCKET_FLIGHT_TICKS_BY_HEX.length - 1; hexes++) for (const star of [1, 2, 3]) {
      const total = jinxRocketFlightTicks(hexes) * 0.05, t = jinxRocketTimes(star, hexes, total);
      const lead = star >= 3 ? JINX_ROCKET_FLOWN.leaveAfterFlash.threeStar : JINX_ROCKET_FLOWN.leaveAfterFlash.belowThree;
      expect(t.flashAt, `${hexes} hexes`).toBeGreaterThanOrEqual(0);
      expect(t.leaves - t.flashAt).toBeCloseTo(lead, 9); // the flash-to-barrel lead is kept
      expect(t.flight * t.arriveShare).toBeCloseTo(Math.max(JINX_ROCKET_FLOWN.leastFlying, hexes / JINX_ROCKET_FLOWN.cellsPerSecond), 9); // at its pace
      expect(t.flight - t.flight * t.arriveShare).toBeGreaterThanOrEqual(JINX_ROCKET_FLOWN.wait - 1e-9); // it still waits
    }
  });
});

// The flight changes battle results, so the rule identifier moved with the content digest: a save written under the digest
// just before it (the rule chain's last) is turned away as another version, never replayed under the new rule.
const BEFORE_DIGEST = 'fnv1a32-utf16:02b6424a';
describe('Jinx rocket flight by distance: files written before it', () => {
  it('the rule has its own identifier and the digest moved', () => {
    expect(S13_COMBAT_RULES.jinxRocket).toBe('jinx-rocket-settle-on-explosion-flight-by-distance-v2');
    expect(CONTENT_DIGEST).not.toBe(BEFORE_DIGEST);
  });
  it('a save carrying the earlier digest is rejected as another version, cannot resume or replay, and its archive is quarantined', () => {
    const file = { kind: 'hex-autobattler-save', saveFormatVersion: M8_VERSION.saveFormatVersion, replayFormatVersion: M8_VERSION.replayFormatVersion,
      runId: 'before-jinx-flight', createdAt: '2026-12-01T00:00:00Z', match: { ...readyMatch(42), contentDigest: BEFORE_DIGEST }, battles: [], currentBattle: null };
    expect(readCompatibility(file)).toEqual({ status: 'rejected', currentRulesVersion: M8_VERSION.rulesVersion, fileRulesVersion: M8_VERSION.rulesVersion,
      canResume: false, canReplay: false, canExportOriginal: false, reason: 'digest-mismatch' });
    expect(routeSaveFile(file).envelope).toBeNull();
    const admission = admitArchives([file], routeSaveFile);
    expect(admission.records).toEqual([]);
    expect(admission.quarantined.map(q => q.runId)).toEqual(['before-jinx-flight']);
    const state = JSON.parse(serializeMatch(readyMatch(42)));
    expect(() => restoreMatch(JSON.stringify({ ...state, contentDigest: BEFORE_DIGEST }))).toThrow('content-digest');
  });
});
