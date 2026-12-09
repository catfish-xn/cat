import { describe, expect, it } from 'vitest';
import type { DisplayCombatEvent } from '../src/presentation/combat-display';
import { CAITLYN_FIRE_EVENT, caitlynShotCentre, caitlynShotPlays, createBatch1VfxEvents, playBatch1Visual } from '../src/rendering/three-mode/vfx-ltk/batch1-events';
import { CAITLYN_COMET, CAITLYN_SHOT, CUE_EXTRA_SKILLS as ALL_EXTRA_SKILLS, CUE_OVERRIDES } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { parseIndex, withCueOverrides } from '../src/rendering/three-mode/vfx-ltk/loader';
import { effectImportance } from '../src/rendering/three-mode/effect-budget';
import { createCombatReplayRecorder } from '../src/simulation/combat-replay-view';
import { stepCombat } from '../src/simulation/combat';
import { createMatch, startMatchCombat } from '../src/simulation/match';
import type { CombatState } from '../src/simulation/combat-types';
import { CAITLYN_SHOT_FLIGHT_TICKS } from '../src/simulation/cast-windup';
// Caitlyn's shot branches only (the table also holds other champions' display branches).
const CUE_EXTRA_SKILLS = Object.fromEntries(Object.entries(ALL_EXTRA_SKILLS).filter(([key]) => key.startsWith('caitlyn-')));
// The branches a shot's damage draws (the comet falls after it); line and land are drawn from the shot's fire instead.
const FROM_FIRE = ['caitlyn-shot-line', 'caitlyn-shot-land'];
const ON_DAMAGE = Object.fromEntries(Object.entries(CUE_EXTRA_SKILLS).filter(([key]) => !FROM_FIRE.includes(key)));
/** What a shot below 3 stars draws from its damage when the rules did not announce it (a record from before its fire event). */
const unannounced = (centre: string) => [{ champion: 'caitlyn', sourceId: 'cait', targets: [centre], action: 'passive', skill: 'caitlyn-shot', snapshotTargets: true }];

// Event shapes as the combat view sends them (combat-replay-view.ts packetDamage: sourceKind and delivery tags).
const cast = (sourceId: string, eventSeq: number, tick = eventSeq): DisplayCombatEvent => ({ type: 'cast', sourceId, eventSeq, tick,
  actionSeq: eventSeq, completed: true, actualManaSpent: 50, refundedMana: 0, targetIds: ['a'], completionCell: { col: 0, row: 0 } });
const packet = (sourceId: string, targetId: string, eventSeq: number, tick: number,
  delivery = 'ability-direct', sourceKind = 'ability'): DisplayCombatEvent => ({ type: 'packetDamage', sourceId, targetId, eventSeq, tick,
  damageType: 'physical', hit: true, hpDamage: 1, absorbed: 0, critical: false, killingPacket: false, sourceKind, definitionId: 'caitlyn', delivery } as DisplayCombatEvent);
/** One Air Raid shot as executeTask 'caitlyn' sends it: an area packet to each enemy within a cell, then the headshot to the centre. */
const shot = (seq: number, tick: number, centre: string, around: string[] = []) =>
  [...[centre, ...around].map((id, i) => packet('cait', id, seq + i, tick)), packet('cait', centre, seq + around.length + 1, tick)];
const definitions: Record<string, string> = { cait: 'caitlyn', jinx: 'jinx' };
/** A shot announced when it is fired, as the planner reads it (CAITLYN_FIRE_EVENT). */
const fire = (tick: number, centreId: string, landTick = tick + 20, sourceId = 'cait', shot = 0) =>
  ({ type: CAITLYN_FIRE_EVENT, tick, sourceId, centreId, centreCell: { col: 1, row: 2 }, landTick, shot }) as unknown as DisplayCombatEvent;

describe('Caitlyn Air Raid: one comet and burst per shot, where its damage lands', () => {
  it('a shot\'s centre is the enemy its headshot struck again, else the last one struck', () => {
    expect(caitlynShotCentre(shot(1, 10, 'b', ['a', 'c']), 10, 'cait')).toBe('b');
    expect(caitlynShotCentre([packet('cait', 'x', 1, 10)], 10, 'cait')).toBe('x');
    expect(caitlynShotCentre(shot(1, 10, 'b'), 11, 'cait')).toBeUndefined();
  });

  it('plans one shot per tick of her ability-direct packets, on that shot\'s centre, from the real event stream only', () => {
    const events = createBatch1VfxEvents(id => definitions[id], () => 1);
    const batch = [cast('cait', 1, 5), ...shot(2, 5, 'b', ['a']), ...shot(10, 30, 'c'),
      packet('cait', 'a', 20, 31, 'basic-attack', 'attack'), packet('cait', 'a', 21, 32, 'equipment-proc', 'item'), packet('jinx', 'a', 22, 33)];
    const extras = events.batch(batch).flatMap(plan => plan.extra);
    expect(extras).toEqual([...unannounced('b'), ...unannounced('c')]);
  });

  it('3 stars: every shot bursts, shorter, and every other shot (from her cast) also shows its comet', () => {
    const events = createBatch1VfxEvents(id => definitions[id], () => 3);
    const skills = (batch: DisplayCombatEvent[]) => events.batch(batch).flatMap(plan => plan.extra.map(fx => fx.skill));
    expect(skills([cast('cait', 1, 1), ...shot(2, 2, 'a'), ...shot(5, 3, 'b'), ...shot(8, 4, 'a')]))
      .toEqual(['caitlyn-shot-3-comet', 'caitlyn-shot-3', 'caitlyn-shot-3-comet']);
    // A new cast starts the alternation over.
    expect(skills([cast('cait', 20, 50), ...shot(21, 51, 'b')])).toEqual(['caitlyn-shot-3-comet']);
  });

  it('a replayed (catch-up) batch plans no shot', () => {
    const events = createBatch1VfxEvents(id => definitions[id], () => 1);
    events.batch([cast('cait', 50, 50), ...shot(51, 51, 'a')]);
    expect(events.batch(shot(3, 3, 'a')).flatMap(plan => plan.extra)).toEqual([]);
  });

  it('the comet lands as its burst starts, its trail fades, and neither outranks an ordinary skill hit', () => {
    for (const [key, cues] of Object.entries(ON_DAMAGE)) {
      const comet = cues.find(cue => cue.system === '92bbeaf7'), burst = cues.find(cue => cue.system === '8d6e1c2e')!;
      expect(burst.delay, key).toBeCloseTo(CAITLYN_COMET.fall, 9);
      if (comet) {
        expect(comet, key).toMatchObject({ event: 'projectile', fromAbove: CAITLYN_COMET.from, travelSeconds: CAITLYN_COMET.fall, stopAfter: CAITLYN_COMET.fall, fadeOut: true });
        expect(comet.delay + comet.travelSeconds!, key).toBeCloseTo(burst.delay, 9);
      }
      for (const cue of cues) expect(effectImportance(cue), `${key} ${cue.system}`).toBe(effectImportance({ event: cue.event, action: 'cast' }));
    }
    expect(CUE_EXTRA_SKILLS['caitlyn-shot-3'].map(cue => cue.system)).toEqual(['8d6e1c2e']);
    // The cast itself no longer plays a comet or a burst of its own: every one comes from a shot.
    expect(CUE_OVERRIDES.caitlyn.filter(cue => ['92bbeaf7', '8d6e1c2e'].includes(cue.system))).toEqual([]);
  });

  it('a shot lands when it did: the comet starts at the shot\'s event and lands as its burst starts, the fall unchanged', () => {
    // Its start may move (CAITLYN_COMET.from); the landing, relative to the shot's damage, may not.
    expect(CAITLYN_COMET.fall).toBe(0.15);
    for (const [key, cues] of Object.entries(ON_DAMAGE)) {
      const burst = cues.find(cue => cue.system === '8d6e1c2e')!, comet = cues.find(cue => cue.system === '92bbeaf7');
      expect(burst.delay, key).toBe(0.15);
      if (comet) { expect(comet.delay, key).toBe(0); expect(comet.travelSeconds, key).toBe(0.15); }
    }
  });

  it('a shot the rules announce is drawn from its fire on the centre it names, timed by its own landing, and its damage draws nothing more', () => {
    const events = createBatch1VfxEvents(id => definitions[id], () => 2);
    const plans = events.batch([cast('cait', 1, 5), fire(5, 'b', 25), ...shot(2, 25, 'b', ['a']), fire(30, 'c', 46), ...shot(10, 46, 'c')]);
    const line = (centre: string, flight: number) => ({ champion: 'caitlyn', sourceId: 'cait', targets: [centre], action: 'passive', snapshotTargets: true, afterCaster: true, skill: 'caitlyn-shot-line', flightSeconds: flight });
    const extras = plans.flatMap(plan => plan.extra);
    // Twenty ticks from fire to landing: the line is lit a second, the landing's last half second plays half a second in.
    expect(extras).toHaveLength(4);
    expect(extras[0]).toEqual(line('b', 1)); expect(extras[1]).toMatchObject({ skill: 'caitlyn-shot-land', targets: ['b'] });
    expect(extras[1]!.delay).toBeCloseTo(1 - CAITLYN_SHOT.bullet, 9);
    // Sixteen ticks: everything comes in with it, the landing still at its end.
    expect(extras[2]).toMatchObject(line('c', 0.8)); expect(extras[2]!.flightSeconds).toBeCloseTo(0.8, 9);
    expect(extras[3]).toMatchObject({ skill: 'caitlyn-shot-land', targets: ['c'] }); expect(extras[3]!.delay).toBeCloseTo(0.8 - CAITLYN_SHOT.bullet, 9);
    // Another unit's event of that type, or one without a centre or landing, draws nothing.
    expect(events.batch([fire(60, 'b', 80, 'jinx'), { type: CAITLYN_FIRE_EVENT, tick: 61, sourceId: 'cait', landTick: 81 } as unknown as DisplayCombatEvent,
      { type: CAITLYN_FIRE_EVENT, tick: 62, sourceId: 'cait', centreId: 'b' } as unknown as DisplayCombatEvent]).flatMap(plan => plan.extra)).toEqual([]);
  });

  it('a flight shorter than the landing\'s lead starts the landing at the fire; one past two seconds waits at most two', () => {
    expect(caitlynShotPlays('cait', 'b', 0.2)[1]!.delay).toBe(0);
    expect(caitlynShotPlays('cait', 'b', 3)[1]!.delay).toBe(2);
  });

  it('playing a planned visual passes its wait on to the effects runtime', () => {
    const calls: unknown[] = [];
    const ltk = { play: (...args: unknown[]) => { calls.push(args); return true; }, playing: () => false };
    for (const fx of caitlynShotPlays('cait', 'b', 1)) playBatch1Visual(ltk, fx);
    expect(calls[0]).toEqual(['caitlyn', 'cait', ['b'], 'passive', { variant: undefined, skill: 'caitlyn-shot-line', snapshotTargets: true, flightSeconds: 1, afterCaster: true }]);
    expect(calls[1]).toEqual(['caitlyn', 'cait', ['b'], 'passive', { variant: undefined, skill: 'caitlyn-shot-land', snapshotTargets: true, delay: 1 - CAITLYN_SHOT.bullet, afterCaster: true }]);
  });

  it('3 stars draw every announced shot from its fire too: comet and burst alternate from her cast and land on its landing', () => {
    const events = createBatch1VfxEvents(id => definitions[id], () => 3);
    // The second shot is fired before the first lands: two in the air at once.
    const extras = events.batch([cast('cait', 1, 1), fire(1, 'a', 8), fire(6, 'b', 13), ...shot(2, 8, 'a'), fire(11, 'a', 18), ...shot(5, 13, 'b')])
      .flatMap(plan => plan.extra);
    expect(extras.map(fx => [fx.skill, fx.targets[0]])).toEqual([['caitlyn-shot-3-comet', 'a'], ['caitlyn-shot-3', 'b'], ['caitlyn-shot-3-comet', 'a']]);
    // Seven ticks from fire to landing: each waits so its burst (CAITLYN_COMET.fall into its play) comes on the landing.
    for (const fx of extras) { expect(fx.delay! + CAITLYN_COMET.fall).toBeCloseTo(0.35, 9); expect(fx.snapshotTargets).toBe(true); }
    // A new cast starts the alternation over; her damage draws nothing more once her shots are announced, after it too.
    expect(events.batch([cast('cait', 20, 50), ...shot(21, 50, 'b'), fire(51, 'b', 58)]).flatMap(plan => plan.extra.map(fx => fx.skill)))
      .toEqual(['caitlyn-shot-3-comet']);
  });

  it('the line is lit only for the rules\' flight, mirrored from them', () => {
    expect(CAITLYN_SHOT.flight).toBeCloseTo(CAITLYN_SHOT_FLIGHT_TICKS * 0.05, 9);
    const line = CUE_EXTRA_SKILLS['caitlyn-shot-line']![0]!;
    expect(line.duration).toBe(CAITLYN_SHOT.flight); expect(line.travelSeconds).toBe(CAITLYN_SHOT.flight);
    // At the rules' flight the landing part starts with the fire: nothing of a shot shows before it is fired.
    expect(caitlynShotPlays('cait', 'b', CAITLYN_SHOT.flight)[1]!.delay).toBe(0);
  });

  it('one fired shot plays out in order up to its landing: line, bullet along it, pillar, comet, burst (暂定 showcase leads, scaled)', () => {
    const line = CUE_EXTRA_SKILLS['caitlyn-shot-line']!, land = CUE_EXTRA_SKILLS['caitlyn-shot-land']!;
    const by = (system: string) => land.find(cue => cue.system === system)!;
    const bullet = by('480f2392'), pillar = by('247720fe'), comet = by('92bbeaf7'), burst = by('8d6e1c2e');
    expect(CAITLYN_SHOT).toEqual({ flight: 0.35, bullet: 0.35, pillar: 0.21, comet: 0.16 });
    // The showcase's leads (0.5, 0.3, 0.23) scaled by one factor into the flight: their proportions kept.
    expect(CAITLYN_SHOT.pillar / CAITLYN_SHOT.bullet).toBeCloseTo(0.3 / 0.5, 2); expect(CAITLYN_SHOT.comet / CAITLYN_SHOT.bullet).toBeCloseTo(0.23 / 0.5, 1);
    // The line goes up with the fire, from her rifle to the centre; it spans the flight it is played with.
    expect(line).toHaveLength(1);
    expect(line[0]).toMatchObject({ system: '07ddb05a', event: 'projectile', stationary: true, delay: 0 });
    expect(line[0]!.duration).toBe(line[0]!.travelSeconds);
    expect(line[0]!.bone).toBe(bullet.bone);
    // The landing part, played CAITLYN_SHOT.bullet before the landing: the bullet leaves her rifle along the same line and
    // reaches the centre as the pillar flashes there; the comet lands with the burst, on the landing.
    expect(bullet).toMatchObject({ event: 'projectile', targetBone: line[0]!.targetBone, delay: 0 });
    expect(bullet.stationary).toBeUndefined();
    expect(bullet.delay + bullet.travelSeconds!).toBeCloseTo(pillar.delay, 9);
    expect(pillar).toMatchObject({ event: 'hit' }); expect(pillar.delay).toBeCloseTo(CAITLYN_SHOT.bullet - CAITLYN_SHOT.pillar, 9);
    expect(comet).toMatchObject({ event: 'projectile', fromAbove: CAITLYN_COMET.from, fadeOut: true });
    expect(comet.delay).toBeCloseTo(CAITLYN_SHOT.bullet - CAITLYN_SHOT.comet, 9);
    expect(comet.delay + comet.travelSeconds!).toBeCloseTo(CAITLYN_SHOT.bullet, 9);
    expect(burst).toMatchObject({ event: 'hit', delay: CAITLYN_SHOT.bullet });
    const order = [bullet, pillar, comet, burst].map(cue => cue.delay);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    for (const cue of [...line, ...land]) expect(effectImportance(cue), cue.system).toBe(effectImportance({ event: cue.event, action: 'cast' }));
  });

  it('the shot branches join a loaded index that has Caitlyn and their systems, and only then', () => {
    const cues = [...CUE_OVERRIDES.caitlyn, ...Object.values(CUE_EXTRA_SKILLS).flat()];
    const systems = Object.fromEntries(cues.map(cue => [cue.system, `systems/${cue.system}.json`]));
    const loaded = withCueOverrides(parseIndex({ version: 1, systems, assets: {}, skills: { caitlyn: CUE_OVERRIDES.caitlyn } }));
    for (const [key, branch] of Object.entries(CUE_EXTRA_SKILLS)) expect(loaded.skills[key], key).toEqual(branch);
    expect(() => parseIndex({ version: 1, systems, assets: {}, skills: loaded.skills })).not.toThrow();
    // No Caitlyn list, or a system missing: no branch.
    expect(withCueOverrides(parseIndex({ version: 1, systems, assets: {}, skills: { vex: [{ system: '92bbeaf7', event: 'hit', delay: 0, duration: 1 }] } })).skills['caitlyn-shot']).toBeUndefined();
    const { ['92bbeaf7']: _, ...without } = systems;
    expect(withCueOverrides(parseIndex({ version: 1, systems: without, assets: {}, skills: { caitlyn: CUE_OVERRIDES.caitlyn } })).skills['caitlyn-shot']).toBeUndefined();
  });
});

describe('a shot\'s packets reach the planner in one batch (the premise of caitlynShotCentre)', () => {
  it('the replay holds one record per tick with all of that tick\'s events, so a whole tick is always in one batch', () => {
    const base = createMatch(42);
    const started = startMatchCombat({ ...base, preparation: { ...base.preparation, units: [{ id: 'cait', definitionId: 'caitlyn', team: 'player', starLevel: 1,
      location: { kind: 'board', cell: { col: 3, row: 6 } } }, ...base.preparation.units.filter(u => u.team === 'enemy')] } });
    if (!started.ok || !started.state.combat) throw Error('no combat');
    let state: CombatState = { ...started.state.combat, units: started.state.combat.units.map(u => u.team === 'player' ? { ...u, mana: u.maxMana }
      : { ...u, hp: 100000, maxHp: 100000, attackDamage: 1 }) };
    const recorder = createCombatReplayRecorder(state, []), records = [recorder.initialFrame];
    const isShot = (event: { type: string; sourceId?: string; delivery?: string }) => event.type === 'packetDamage' && event.sourceId === 'cait' && event.delivery === 'ability-direct';
    let seen = 0;
    for (let i = 0; i < 120 && state.status === 'running' && seen < 2; i++) {
      const next = stepCombat(state), record = recorder.record(state, next);
      records.push(record); state = next.state; if (record.events.some(e => isShot(e as never))) seen++;
    }
    const shotTicks = new Set<number>();
    for (const record of records) for (const event of record.events) {
      // Every event of a record is of that record's tick, and no tick has two records.
      if ('tick' in event) expect(event.tick, event.type).toBe(record.tick);
      if (isShot(event as never) && 'tick' in event) shotTicks.add(event.tick);
    }
    expect(new Set(records.map(r => r.tick)).size).toBe(records.length);
    expect(shotTicks.size).toBeGreaterThanOrEqual(2);
    // Batched one record at a time, as the online session plays them back (remote-session.ts advanceDisplay): one shot per tick.
    const events = createBatch1VfxEvents(id => id === 'cait' ? 'caitlyn' : 'enemy', () => 1);
    // (A shot drawn from its fire plays its line and its landing: count each shot once, by its first play.)
    const shots = records.flatMap(record => events.batch(record.events as DisplayCombatEvent[]).flatMap(plan => plan.extra))
      .filter(fx => fx.skill !== 'caitlyn-shot-land');
    expect(shots).toHaveLength(shotTicks.size);
  });
});

describe('Caitlyn\'s shots through the real rules', () => {
  for (const starLevel of [2, 3] as const) it(`${starLevel} stars: every fired shot is drawn once, from its fire, landing on its landing`, () => {
    const base = createMatch(42);
    const started = startMatchCombat({ ...base, preparation: { ...base.preparation, units: [{ id: 'cait', definitionId: 'caitlyn', team: 'player', starLevel,
      location: { kind: 'board', cell: { col: 3, row: 6 } } }, ...base.preparation.units.filter(u => u.team === 'enemy')] } });
    if (!started.ok || !started.state.combat) throw Error('no combat');
    let state: CombatState = { ...started.state.combat, units: started.state.combat.units.map(u => u.team === 'player' ? { ...u, mana: u.maxMana }
      : { ...u, hp: 100000, maxHp: 100000, attackDamage: 1 }) };
    const recorder = createCombatReplayRecorder(state, []), events = createBatch1VfxEvents(id => id === 'cait' ? 'caitlyn' : 'enemy', () => starLevel);
    const fired: { tick: number; landTick: number }[] = [], plays: { skill?: string; delay?: number; flightSeconds?: number }[] = [];
    for (let i = 0; i < 160 && state.status === 'running'; i++) {
      const next = stepCombat(state), record = recorder.record(state, next); state = next.state;
      for (const event of record.events) if (event.type === CAITLYN_FIRE_EVENT) fired.push(event as unknown as { tick: number; landTick: number });
      plays.push(...events.batch(record.events as DisplayCombatEvent[]).flatMap(plan => plan.extra));
    }
    expect(fired.length).toBe(starLevel === 3 ? 20 : 4);
    for (const shot of fired) expect(shot.landTick - shot.tick).toBe(CAITLYN_SHOT_FLIGHT_TICKS);
    // 3 stars: the next shot is fired before the last one lands, so two are in the air at once.
    const overlapping = fired.some((shot, i) => i > 0 && shot.tick < fired[i - 1]!.landTick);
    expect(overlapping).toBe(starLevel === 3);
    if (starLevel === 3) {
      expect(plays).toHaveLength(fired.length);
      for (const fx of plays) expect(fx.delay! + CAITLYN_COMET.fall).toBeCloseTo(CAITLYN_SHOT.flight, 9);
    } else {
      expect(plays.map(fx => fx.skill)).toEqual(fired.flatMap(() => ['caitlyn-shot-line', 'caitlyn-shot-land']));
      for (const fx of plays.filter(fx => fx.skill === 'caitlyn-shot-line')) expect(fx.flightSeconds).toBeCloseTo(CAITLYN_SHOT.flight, 9);
    }
  });
});
