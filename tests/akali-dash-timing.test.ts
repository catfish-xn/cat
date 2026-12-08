import { describe, expect, it } from 'vitest';
import { stepCombat, type CombatEvent, type CombatState } from '../src/simulation/combat';
import { resolveAbility } from '../src/simulation/combat-abilities';
import { EMPTY_RUNTIME } from '../src/simulation/combat-s13-state';
import { AKALI_DASH_HIT_TICKS } from '../src/simulation/cast-windup';
import { battle, unit } from './combat-helpers';
import { packets } from './helpers/replay2-views';

// Akali's dash back (12-01; docs/S13_RULES_GAP.md 阿卡丽回冲结算): the shuriken and its mark stay on the cast; the second strike
// lands AKALI_DASH_HIT_TICKS after it. 量自正式服画面（正式服只有旁证），非原版数据. Amounts unchanged; she does not move.
const scene = () => battle([unit('p', 'player', 1, 3, { definitionId: 'akali', ability: resolveAbility('akali-ability', 1), hp: 4000, maxHp: 5000, armor: 0, magicResist: 0,
  mana: 100, maxMana: 100, attackDamage: 100, attackRange: 6, abilityPower: 100, baseAttackSpeedBps: 1, cooldownTicks: 2000, moveCooldownTicks: 2000,
  runtime: { ...EMPTY_RUNTIME }, statuses: [], shieldLayers: [], tasks: [], mechanics: [] }),
  unit('e', 'enemy', 2, 3, { definitionId: 'neutral-stage-2', ability: resolveAbility('neutral-attack', 1), hp: 100000, maxHp: 100000, mana: 0, maxMana: 1,
    attackDamage: 0, cooldownTicks: 100000, moveCooldownTicks: 100000, runtime: { ...EMPTY_RUNTIME }, statuses: [], shieldLayers: [], tasks: [] })], { rngState: 42 });
describe("Akali's dash back", () => {
  it('the shuriken on the cast, the dash-back strike AKALI_DASH_HIT_TICKS later, nothing in between', () => {
    let state: CombatState = scene(); const out: [number, number][] = [];
    for (let i = 0; i < 40; i++) { const r = stepCombat(state); state = r.state; for (const p of packets(r.events as CombatEvent[]).filter(p => p.source.ownerId === 'p' && p.source.sourceKind === 'ability')) out.push([r.state.tick, p.raw]); }
    const cast = out[0]![0];
    expect(out.map(([t, raw]) => [t - cast, raw])).toEqual([[0, 80], [AKALI_DASH_HIT_TICKS, 276]]);
  });
});
