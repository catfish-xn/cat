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
    expect(ZOE_STAR).toEqual({ releaseTicks: 13, firstHitTicks: 18, outTicks: 6, backTicks: 10 });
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
