import { describe, expect, it } from 'vitest';
import { HEIMER_ROCKET_TIMING } from '../src/simulation/cast-windup';
import { HEIMER_ROCKETS } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { S13_COMBAT_RULES } from '../src/simulation/s13-rules';
import { CONTENT_DIGEST } from '../src/simulation/content';
import { readCompatibility, routeSaveFile } from '../src/persistence/compatibility';
import { admitArchives } from '../src/replay';
import { restoreMatch, serializeMatch } from '../src/simulation/serialization';
import { M8_VERSION } from '../src/simulation/m8/version';
import { readyMatch } from './match-helpers';

// Heimerdinger's rockets (12-01, Fable, timing only; docs/S13_RULES_GAP.md 黑默丁格火箭时刻): launch, stagger and flight
// re-fitted to one official-server sample (720p30, crowded fight, single rockets not trackable), 量自正式服画面，非原版数据.
// Rocket count, damage, targets and settling on landing are unchanged; the renderer's HEIMER_ROCKETS follows
// (tests/landing-settle.test.ts checks the two equal for every volley size).
describe('Heimerdinger rocket timing', () => {
  it('launch, stagger and flight are the re-fitted values, and the renderer agrees', () => {
    expect(HEIMER_ROCKET_TIMING).toEqual({ launchTicks: 2, flightTicks: 17, staggerTicks: 2.5, spreadTicks: 10 });
    expect(HEIMER_ROCKETS.launchTicks).toBe(HEIMER_ROCKET_TIMING.launchTicks);
    expect(HEIMER_ROCKETS.flightTicks).toBe(HEIMER_ROCKET_TIMING.flightTicks);
  });
});

// The re-fit changes battle results, so its rule identifier is part of the content digest: a save written under the digest
// just before it (Camille's kick) is turned away as another version, never replayed under the new rule.
const BEFORE_DIGEST = 'fnv1a32-utf16:260eba41';
describe('Heimerdinger rocket timing: files written before it', () => {
  it('the rule has its own identifier and the digest moved', () => {
    expect(S13_COMBAT_RULES.heimerRocketTiming).toBe('heimer-rockets-launch-stagger-flight-fitted-to-official-footage-v1');
    expect(CONTENT_DIGEST).not.toBe(BEFORE_DIGEST);
  });
  it('a save carrying the earlier digest is rejected as another version, cannot resume or replay, and its archive is quarantined', () => {
    const file = { kind: 'hex-autobattler-save', saveFormatVersion: M8_VERSION.saveFormatVersion, replayFormatVersion: M8_VERSION.replayFormatVersion,
      runId: 'before-heimer-rocket-timing', createdAt: '2026-12-01T00:00:00Z', match: { ...readyMatch(42), contentDigest: BEFORE_DIGEST }, battles: [], currentBattle: null };
    expect(readCompatibility(file)).toEqual({ status: 'rejected', currentRulesVersion: M8_VERSION.rulesVersion, fileRulesVersion: M8_VERSION.rulesVersion,
      canResume: false, canReplay: false, canExportOriginal: false, reason: 'digest-mismatch' });
    expect(routeSaveFile(file).envelope).toBeNull();
    const admission = admitArchives([file], routeSaveFile);
    expect(admission.records).toEqual([]);
    expect(admission.quarantined.map(q => q.runId)).toEqual(['before-heimer-rocket-timing']);
    const state = JSON.parse(serializeMatch(readyMatch(42)));
    expect(() => restoreMatch(JSON.stringify({ ...state, contentDigest: BEFORE_DIGEST }))).toThrow('content-digest');
  });
});
