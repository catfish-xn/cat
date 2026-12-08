import { describe, expect, it } from 'vitest';
import { stepCombat, type CombatEvent, type CombatState } from '../src/simulation/combat';
import { createCombat } from '../src/simulation/combat';
import { DEFAULT_BOARD } from '../src/simulation/board';
import { VIKTOR_STORM_FORM_TICKS } from '../src/simulation/cast-windup';
import { S13_COMBAT_RULES } from '../src/simulation/s13-rules';
import { resolveAbility } from '../src/simulation/combat-abilities';

// Viktor's storm (12-01, Fable, authorization ②, timing only; docs/S13_RULES_GAP.md 维克托风暴成形): it forms
// VIKTOR_STORM_FORM_TICKS after his cast, knocks every enemy up from then for StunSeconds, and settles when that ends. Fitted to
// one official-server sample, 量自正式服画面，非原版数据. Amounts, targets and the knock-up's length are unchanged.
function storm(star: 1 | 2) {
  let state = createCombat({ board: DEFAULT_BOARD, benchSize: 7, units: [
    { id: 'v', definitionId: 'viktor', team: 'player', starLevel: star, location: { kind: 'board', cell: { col: 3, row: 7 } } },
    { id: 'e', definitionId: 'garen', team: 'enemy', starLevel: 3, location: { kind: 'board', cell: { col: 3, row: 0 } } },
    { id: 'f', definitionId: 'garen', team: 'enemy', starLevel: 3, location: { kind: 'board', cell: { col: 5, row: 0 } } }] } as never) as CombatState;
  state = { ...state, units: state.units.map(u => u.id === 'v' ? { ...u, mana: 8, maxMana: 8, sixCost: { energy: 8, convertedMana: 0, frenzyUntil: 0, permanentFrenzy: false, nextFrenzyPulse: 0, kills: 0, devoured: [], pendingDevour: null, storedEnergy: 0, absorbedRemainder: 0, storm: null } } : u) } as CombatState;
  const steps: { tick: number; events: readonly CombatEvent[] }[] = [];
  for (let n = 0; n < 120 && state.status === 'running'; n++) { const r = stepCombat(state); state = r.state; steps.push({ tick: r.state.tick, events: r.events }); }
  // His cast is the step where his chaos energy drops to 0.
  const cast = steps.find(s => s.events.some(e => e.type === 'chaosEnergyChanged' && (e as any).unitId === 'v' && (e as any).after === 0))!.tick;
  const stuns = steps.flatMap(s => s.events.filter(e => e.type === 'statusChanged' && (e as any).reason === 'applied' && (e as any).group.kind === 'stun').map(e => [s.tick - cast, (e as any).group.targetId]));
  const storms = steps.flatMap(s => s.events.filter(e => e.type === 'packetDamage' && (e as any).outcome.context.source.ownerId === 'v' && (e as any).outcome.context.packetOrdinal === 2 && (e as any).outcome.context.damageType === 'magic').map(e => [s.tick - cast, (e as any).outcome.context.targetId]));
  return { stuns, storms, seconds: resolveAbility('viktor-ability', star).kind === 's13' ? (resolveAbility('viktor-ability', star) as any).variables.StunSeconds / 10000 : 0 };
}

describe("Viktor's storm forms after his cast", () => {
  for (const star of [1, 2] as const) it(`${star}★: knock-up from the forming tick for StunSeconds, then the storm settles`, () => {
    const { stuns, storms, seconds } = storm(star);
    expect(stuns.filter(([at]) => (at as number) < VIKTOR_STORM_FORM_TICKS)).toEqual([]);
    // The storm's knock-up: every enemy, on the forming tick (later stuns, if any, are other effects).
    expect(stuns.filter(([at]) => at === VIKTOR_STORM_FORM_TICKS).map(([, id]) => id).sort()).toEqual(['e', 'f']);
    expect(storms.map(([at]) => at)).toEqual([VIKTOR_STORM_FORM_TICKS + seconds * 20, VIKTOR_STORM_FORM_TICKS + seconds * 20]);
  });
  it('the rule has its own identifier and its forming lead is the fitted one', () => {
    expect(S13_COMBAT_RULES.viktorStormForm).toBe('viktor-storm-forms-before-knock-up-v1');
    expect(VIKTOR_STORM_FORM_TICKS).toBe(13);
  });
  for (const star of [1, 2] as const) it(`${star}★: the knock-up lasts StunSeconds and ends on the tick the storm settles`, () => {
    let state = createCombat({ board: DEFAULT_BOARD, benchSize: 7, units: [
      { id: 'v', definitionId: 'viktor', team: 'player', starLevel: star, location: { kind: 'board', cell: { col: 3, row: 7 } } },
      { id: 'e', definitionId: 'garen', team: 'enemy', starLevel: 3, location: { kind: 'board', cell: { col: 3, row: 0 } } }] } as never) as CombatState;
    state = { ...state, units: state.units.map(u => u.id === 'v' ? { ...u, mana: 8, maxMana: 8, sixCost: { energy: 8, convertedMana: 0, frenzyUntil: 0, permanentFrenzy: false, nextFrenzyPulse: 0, kills: 0, devoured: [], pendingDevour: null, storedEnergy: 0, absorbedRemainder: 0, storm: null } } : u) } as CombatState;
    const seconds = (resolveAbility('viktor-ability', star) as any).variables.StunSeconds / 10000;
    let formed: any; let settledAt: number | undefined;
    for (let n = 0; n < 120 && state.status === 'running' && settledAt === undefined; n++) {
      const r = stepCombat(state); state = r.state;
      const stun = (state.units.find(u => u.id === 'e') as any)?.statuses?.find((x: any) => x.kind === 'stun' && x.source.definitionId === 'viktor-ability');
      if (stun && !formed) formed = stun;
      if (r.events.some(e => e.type === 'packetDamage' && (e as any).outcome.context.source.ownerId === 'v' && (e as any).outcome.context.packetOrdinal === 2)) settledAt = r.state.tick;
    }
    expect(formed).toBeDefined(); expect(settledAt).toBeDefined();
    expect(formed.expiresAtTick - formed.startsAtTick).toBe(seconds * 20);
    // expiresAtTick is the first tick without the status (it starts the tick after it is applied, as on the cast before): the
    // knock-up holds through the settle tick and ends there.
    expect(formed.expiresAtTick - 1).toBe(settledAt);
  });
});

// Viktor's storm and Sevika's first flame burst move the content digest together; a save written under the digest just before
// them (Swain's crows) is turned away as another version.
import { CONTENT_DIGEST } from '../src/simulation/content';
import { readCompatibility, routeSaveFile } from '../src/persistence/compatibility';
import { admitArchives } from '../src/replay';
import { restoreMatch, serializeMatch } from '../src/simulation/serialization';
import { M8_VERSION } from '../src/simulation/m8/version';
import { readyMatch } from './match-helpers';
const BEFORE_DIGEST = 'fnv1a32-utf16:2bbe3f6b';
describe("Viktor's storm and Sevika's flame: files written before them", () => {
  it('both rules have their identifiers and the digest moved', () => {
    expect(S13_COMBAT_RULES.sevikaFlameFirst).toBe('sevika-flame-first-burst-after-slot-stop-v1');
    expect(CONTENT_DIGEST).not.toBe(BEFORE_DIGEST);
  });
  it('a save carrying the earlier digest is rejected as another version, cannot resume or replay, and its archive is quarantined', () => {
    const file = { kind: 'hex-autobattler-save', saveFormatVersion: M8_VERSION.saveFormatVersion, replayFormatVersion: M8_VERSION.replayFormatVersion,
      runId: 'before-viktor-storm', createdAt: '2026-12-01T00:00:00Z', match: { ...readyMatch(42), contentDigest: BEFORE_DIGEST }, battles: [], currentBattle: null };
    expect(readCompatibility(file)).toEqual({ status: 'rejected', currentRulesVersion: M8_VERSION.rulesVersion, fileRulesVersion: M8_VERSION.rulesVersion,
      canResume: false, canReplay: false, canExportOriginal: false, reason: 'digest-mismatch' });
    expect(routeSaveFile(file).envelope).toBeNull();
    const admission = admitArchives([file], routeSaveFile);
    expect(admission.records).toEqual([]);
    expect(admission.quarantined.map(q => q.runId)).toEqual(['before-viktor-storm']);
    const state = JSON.parse(serializeMatch(readyMatch(42)));
    expect(() => restoreMatch(JSON.stringify({ ...state, contentDigest: BEFORE_DIGEST }))).toThrow('content-digest');
  });
});
