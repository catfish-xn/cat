import { describe, expect, it } from 'vitest';
import { stepCombat, type CombatUnit, type CombatEvent } from '../src/simulation/combat';
import { resolveAbility } from '../src/simulation/combat-abilities';
import { EMPTY_RUNTIME } from '../src/simulation/combat-s13-state';
import { appliedStatusFloat, readUnitStatusRows } from '../src/presentation/combat-status';
import { unitControl } from '../src/presentation/control-display';
import { toCombatViewState } from '../src/simulation/combat-replay-view';
import { battle, unit } from './combat-helpers';
import { VI_SLAM_TICKS } from '../src/simulation/combat-g2-2';
import { VIKTOR_STORM_FORM_TICKS, VIOLET_UPPERCUT_TICKS } from '../src/simulation/cast-windup';

function hero(name: string): CombatUnit {
  return unit('p', 'player', 1, 3, { definitionId: name, ability: resolveAbility(name + '-ability', 1), hp: 4000, maxHp: 5000, armor: 0, magicResist: 0, mana: 100, maxMana: 100,
    attackDamage: 100, attackRange: 6, abilityPower: 100, baseAttackSpeedBps: 10000, runtime: { ...EMPTY_RUNTIME }, statuses: [], shieldLayers: [], tasks: [], mechanics: [] });
}
function dummy(id: string, col: number): CombatUnit {
  return unit(id, 'enemy', col, 3, { definitionId: 'neutral-stage-2', ability: resolveAbility('neutral-attack', 1), hp: 100000, maxHp: 100000, mana: 0, maxMana: 1, attackDamage: 0,
    cooldownTicks: 1000, moveCooldownTicks: 1000, runtime: { ...EMPTY_RUNTIME }, statuses: [], shieldLayers: [], tasks: [] });
}
/** Per stunned unit: whether the stun the cast applied is marked as a knock-up. */
function stunsOf(name: string, cols: readonly [number, number] = [2, 3]) {
  const { state, events } = stepCombat(battle([hero(name), dummy('e', cols[0]), dummy('f', cols[1])], { rngState: 42 }));
  const applied = events.filter((e): e is Extract<CombatEvent, { type: 'statusChanged' }> => e.type === 'statusChanged' && e.reason === 'applied' && e.group.kind === 'stun');
  return { state, marks: Object.fromEntries(applied.map(e => [e.group.targetId, e.group.contributions.some(c => c.application.knockup === true)])) };
}

/** Viktor's storm forms VIKTOR_STORM_FORM_TICKS after the cast (12-01): the stuns applied up to then. */
function viktorStorm() {
  let state = battle([hero('viktor'), dummy('e', 2), dummy('f', 3)], { rngState: 42 }); const events: CombatEvent[] = [];
  for (let n = 0; n <= VIKTOR_STORM_FORM_TICKS; n++) { const r = stepCombat(state); state = r.state; events.push(...r.events); }
  const applied = events.filter((e): e is Extract<CombatEvent, { type: 'statusChanged' }> => e.type === 'statusChanged' && e.reason === 'applied' && e.group.kind === 'stun');
  return Object.fromEntries(applied.map(e => [e.group.targetId, e.group.contributions.some(c => c.application.knockup === true)]));
}
/** Violet's uppercut lands VIOLET_UPPERCUT_TICKS after the cast (11-21): the stuns applied by that step. */
function violetUppercut() {
  let { state } = stepCombat(battle([hero('violet'), dummy('e', 2), dummy('f', 3)], { rngState: 42 }));
  for (let n = 1; n < VIOLET_UPPERCUT_TICKS; n++) state = stepCombat(state).state;
  const hit = stepCombat(state);
  const applied = hit.events.filter((e): e is Extract<CombatEvent, { type: 'statusChanged' }> => e.type === 'statusChanged' && e.reason === 'applied' && e.group.kind === 'stun');
  return { marks: Object.fromEntries(applied.map(e => [e.group.targetId, e.group.contributions.some(c => c.application.knockup === true)])) };
}

/** Vi grabs on the cast tick and slams VI_SLAM_TICKS later (user 2026-11-11): the stuns applied by the slam step. */
function viSlam() {
  let { state } = stepCombat(battle([hero('vi'), dummy('e', 2), dummy('f', 3)], { rngState: 42 }));
  for (let n = 1; n < VI_SLAM_TICKS; n++) state = stepCombat(state).state;
  const slam = stepCombat(state);
  const applied = slam.events.filter((e): e is Extract<CombatEvent, { type: 'statusChanged' }> => e.type === 'statusChanged' && e.reason === 'applied' && e.group.kind === 'stun');
  return { state: slam.state, applied, marks: Object.fromEntries(applied.map(e => [e.group.targetId, e.group.contributions.some(c => c.application.knockup === true)])) };
}
describe('knock-up stuns carry the rules mark', () => {
  it('维奥莱特 knocks up her target (with her uppercut, VIOLET_UPPERCUT_TICKS after the cast; 11-21)', () => expect(violetUppercut().marks).toEqual({ e: true }));
  it('蔚 grabs her target on the cast (a knock-up hold) and nothing else yet', () => expect(stunsOf('vi').marks).toEqual({ e: true }));
  it('蔚 stuns the slammed target and knocks up the rest of its row at the slam', () => expect(viSlam().marks).toEqual({ e: false, f: true }));
  it('杰斯锤形态 knocks its target into the gate', () => expect(stunsOf('jayce').marks).toEqual({ e: true }));
  // 12-01: the knock-up starts when the storm forms, VIKTOR_STORM_FORM_TICKS after the cast (was on the cast, stunsOf('viktor')).
  it('维克托 knocks up every enemy when his storm forms', () => { expect(stunsOf('viktor').marks).toEqual({}); expect(viktorStorm()).toEqual({ e: true, f: true }); });
  // 12-08 scene: Sett now grabs one enemy on either side, so one dummy stands on his left (was cols 2 and 3, both on his right).
  it('瑟提 stuns without a knock-up', () => expect(Object.values(stunsOf('sett', [0, 2]).marks)).toEqual([false, false]));

  it('a knock-up stun reads 击飞 and a plain one 眩晕 (local ledger); the wire event stays 眩晕 (the word only, no board float)', () => {
    const { applied } = viSlam();
    expect(Object.fromEntries(applied.map(e => [e.group.targetId, appliedStatusFloat(e as never)]))).toEqual({ e: '眩晕', f: '击飞' });
    expect(appliedStatusFloat({ type: 'statusChanged', tick: 1, eventSeq: 1, targetId: 'f', kind: 'stun', reason: 'applied', effectiveMagnitudeBps: 0 } as never)).toBe('眩晕');
  });

  it('the status rows and the drawn control read the mark once it takes effect', () => {
    // One tick past the slam, once the grab (a knock-up hold on e) has given way to the slam's stun.
    const state = stepCombat(viSlam().state).state;
    expect(readUnitStatusRows(state, 'f').find(row => row.kind === 'stun')?.knockup).toBe(true);
    expect(readUnitStatusRows(state, 'e').find(row => row.kind === 'stun')?.knockup).toBeUndefined();
    const view = (id: string) => state.units.find(u => u.id === id)!;
    expect([unitControl(state, view('e')), unitControl(state, view('f')), unitControl(state, view('p'))]).toEqual(['stun', 'airborne', null]);
    const online = toCombatViewState(state).units;
    // 12-02 (display only): a knock-up also carries the tick it ends on, the latest expiry among the knock-ups in effect.
    const fKnockup = readUnitStatusRows(state, 'f').filter(row => row.kind === 'stun' && row.knockup).map(row => row.expiresAtTick as number);
    expect(online.find(u => u.id === 'f')!.statuses).toContainEqual({ kind: 'stun', harmful: true, knockup: true, knockupEndsTick: Math.max(...fKnockup) });
    expect(online.find(u => u.id === 'e')!.statuses).toContainEqual({ kind: 'stun', harmful: true });
    expect(online.find(u => u.id === 'e')!.statuses!.some(x => 'knockupEndsTick' in x)).toBe(false);
    expect(Object.fromEntries(online.map(u => [u.id, unitControl(null, u)]))).toEqual({ e: 'stun', f: 'airborne', p: null });
  });

  it('online: the replay view statuses carry the mark', () => {
    const view = (statuses: { kind: string; harmful: boolean; knockup?: true }[]) =>
      ({ id: 'a', definitionId: 'dummy', team: 'enemy', starLevel: 1, hp: 1, maxHp: 1, mana: 0, maxMana: 1, shield: 0, alive: true, targetId: null, cell: { col: 0, row: 0 }, attackRange: 1, statuses }) as const;
    expect(unitControl(null, view([{ kind: 'stun', harmful: true, knockup: true }]))).toBe('airborne');
    expect(unitControl(null, view([{ kind: 'stun', harmful: true }]))).toBe('stun');
    expect(unitControl(null, view([{ kind: 'stat-buff', harmful: false }]))).toBeNull();
    expect(unitControl(null, { ...view([{ kind: 'stun', harmful: true, knockup: true }]), alive: false })).toBeNull();
  });
});

describe("a knock-up's length for the 3D lift (display only)", () => {
  it('is the seconds left until the knock-up stuns end, from the engine statuses; none for a plain stun or online', async () => {
    const { knockupSecondsLeft } = await import('../src/presentation/control-display');
    // One step after the slam, when its stuns are in effect: 'f' is knocked up by the slam's row wave; 'e' (the slammed
    // target) only stunned.
    const state = stepCombat(viSlam().state).state;
    const f = readUnitStatusRows(state, 'f').filter(row => row.kind === 'stun' && row.knockup);
    const end = Math.max(...f.map(row => row.expiresAtTick!));
    expect(knockupSecondsLeft(state, { id: 'f', alive: true } as never)).toBeCloseTo((end - state.tick) * 0.05, 9);
    expect(knockupSecondsLeft(state, { id: 'e', alive: true } as never)).toBeNull();
    expect(knockupSecondsLeft(null, { id: 'f', alive: true } as never)).toBeNull();
  });
});

describe('what the scene hands the 3D view about control (controlFeed)', () => {
  it('a knock-up with its seconds left; a plain stun without; nothing when free', async () => {
    const { controlFeed, knockupSecondsLeft } = await import('../src/presentation/control-display');
    const state = stepCombat(viSlam().state).state;
    expect(controlFeed(state, { id: 'f', alive: true } as never)).toEqual({ control: 'airborne', controlSeconds: knockupSecondsLeft(state, { id: 'f', alive: true } as never) });
    expect(controlFeed(state, { id: 'e', alive: true } as never)).toEqual({ control: 'stun' });
    expect(controlFeed(state, { id: 'p', alive: true } as never)).toEqual({});
  });
});
