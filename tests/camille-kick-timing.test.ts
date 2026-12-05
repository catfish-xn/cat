import { describe, expect, it } from 'vitest';
import { CAMILLE_KICK_TICKS } from '../src/simulation/combat-g2-2';
import { CAMILLE_KICK_TICKS as RENDER_CAMILLE_KICK_TICKS } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { S13_COMBAT_RULES } from '../src/simulation/s13-rules';
import { CONTENT_DIGEST } from '../src/simulation/content';
import { readCompatibility, routeSaveFile } from '../src/persistence/compatibility';
import { admitArchives } from '../src/replay';
import { restoreMatch, serializeMatch } from '../src/simulation/serialization';
import { M8_VERSION } from '../src/simulation/m8/version';
import { readyMatch } from './match-helpers';

// Camille's kick (12-01, user decision, timing only; docs/S13_RULES_GAP.md 卡蜜尔踢中时刻): it lands CAMILLE_KICK_TICKS after
// her cast, 量自正式服画面（两条样本，其中一条版本未核实），非原版数据. Its damage, heal, hit effect and numbers follow it
// (tests/camille-blitz-timing.test.ts reads the constant); the renderer's mirror for her heal effect follows too.
describe('Camille kick timing', () => {
  it('the kick tick is the one measured on official footage, and the renderer\'s mirror agrees', () => {
    expect(CAMILLE_KICK_TICKS).toBe(3);
    expect(RENDER_CAMILLE_KICK_TICKS).toBe(CAMILLE_KICK_TICKS);
  });
});

// The kick timing changes battle results, so its rule identifier is part of the content digest: a save written under the digest
// just before it (Jinx's rocket flight by distance) is turned away as another version, never replayed under the new rule.
const BEFORE_DIGEST = 'fnv1a32-utf16:c5c7e7d4';
describe('Camille kick timing: files written before it', () => {
  it('the rule has its own identifier and the digest moved', () => {
    expect(S13_COMBAT_RULES.camilleKick).toBe('camille-kick-lands-on-official-footage-timing-v1');
    expect(CONTENT_DIGEST).not.toBe(BEFORE_DIGEST);
  });
  it('a save carrying the earlier digest is rejected as another version, cannot resume or replay, and its archive is quarantined', () => {
    const file = { kind: 'hex-autobattler-save', saveFormatVersion: M8_VERSION.saveFormatVersion, replayFormatVersion: M8_VERSION.replayFormatVersion,
      runId: 'before-camille-kick', createdAt: '2026-12-01T00:00:00Z', match: { ...readyMatch(42), contentDigest: BEFORE_DIGEST }, battles: [], currentBattle: null };
    expect(readCompatibility(file)).toEqual({ status: 'rejected', currentRulesVersion: M8_VERSION.rulesVersion, fileRulesVersion: M8_VERSION.rulesVersion,
      canResume: false, canReplay: false, canExportOriginal: false, reason: 'digest-mismatch' });
    expect(routeSaveFile(file).envelope).toBeNull();
    const admission = admitArchives([file], routeSaveFile);
    expect(admission.records).toEqual([]);
    expect(admission.quarantined.map(q => q.runId)).toEqual(['before-camille-kick']);
    const state = JSON.parse(serializeMatch(readyMatch(42)));
    expect(() => restoreMatch(JSON.stringify({ ...state, contentDigest: BEFORE_DIGEST }))).toThrow('content-digest');
  });
});
