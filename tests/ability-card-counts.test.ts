import { describe, expect, it } from 'vitest';
import { stepCombat, type CombatEvent, type CombatState, type CombatUnit } from '../src/simulation/combat';
import { resolveAbility } from '../src/simulation/combat-abilities';
import { EMPTY_RUNTIME } from '../src/simulation/combat-s13-state';
import { abilityDisplayValues } from '../src/simulation/ability-display';
import { S13_ABILITY_DATA } from '../src/simulation/content/abilities';
import { G23_UNITS } from '../src/simulation/content/g2-3-units';
import { SIX_COST_POLICY } from '../src/simulation/content/v19-six-cost';
import { UNIT_DEFINITIONS, type StarLevel } from '../src/simulation/units';
import { DEFAULT_BOARD, hexCrossLine } from '../src/simulation/board';
import { MALZAHAR_LINE_HALF } from '../src/simulation/cast-windup';
import { ABILITY_ZH } from '../src/presentation/ability-zh';
import { battle, unit } from './combat-helpers';
import { packets } from './helpers/replay2-views';

// The ability card's counts against the rules (12-01, Fable): every number the card shows for "how many" (targets, missiles,
// bounces, casts), "how far" (hexes) and "how long" must be the number the fight uses. Three kinds of check:
//   1. a card number read from a raw ability variable equals the variable the fight reads, for every hero, form and star;
//   2. for skills that pick the N nearest (or N random) enemies, a real cast on a crowded board hits exactly N;
//   3. numbers written into the card text itself (not a variable) equal the rule constant behind them.
// Where the card and the fight read differently and the decision is to keep both, both sides are pinned as they are.

const STARS: readonly StarLevel[] = [1, 2, 3];
const EXPERIMENT_BRANCH = /<spellActive enabled=TFT13_ExperimentActive[^>]*>[\s\S]*?<\/spellActive>/g;
const abilityIdOf = (id: string) => (UNIT_DEFINITIONS[id] ?? G23_UNITS[id])!.abilityId;
/** Card ids: every unit whose ability has card data (heroes, summons, neutrals with a card) and every form swapper's back-row
 * form. Units without card data (legacy test units, golems, armory keys) have no card and are left out here, not skipped. */
const CARD_IDS = [...Object.keys(UNIT_DEFINITIONS), ...Object.keys(G23_UNITS).filter(id => id.endsWith('-ranged'))]
  .filter(id => Object.hasOwn(S13_ABILITY_DATA, abilityIdOf(id)));
/** Raw variable tokens the card shows (the Experiment branch is shown as "not enabled", so its tokens are left out). */
function cardVariableTokens(id: string): string[] {
  const abilityId = abilityIdOf(id), data = S13_ABILITY_DATA[abilityId];
  if (!data) return [];
  const text = (Object.hasOwn(ABILITY_ZH, abilityId) ? ABILITY_ZH[abilityId].text : data.description).replace(EXPERIMENT_BRANCH, '');
  return [...new Set([...text.matchAll(/@([^@<>\s*]+)(?:\*[\d.]+)?@/g)].map(m => m[1]!))].filter(k => Object.hasOwn(data.variables, k));
}

describe('ability card: numbers read from ability variables', () => {
  it('every raw variable on the card equals the one the fight reads, for every hero, form and star', () => {
    let checked = 0; const skipped: string[] = [];
    for (const id of CARD_IDS) for (const star of STARS) {
      let shown: Readonly<Record<string, number>>;
      try { shown = abilityDisplayValues(id, star); } catch { skipped.push(`${id} ${star}★ display`); continue; }
      const ability = resolveAbility(abilityIdOf(id), star);
      if (ability.kind !== 's13') { skipped.push(`${id} ${star}★ ${ability.kind}`); continue; }
      for (const key of cardVariableTokens(id)) {
        expect.soft(Object.hasOwn(ability.variables, key), `${id} ${star}★ ${key}: not read by the fight`).toBe(true);
        expect.soft(shown[key], `${id} ${star}★ ${key}`).toBeCloseTo(ability.variables[key]! / 10000, 9);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(300);
    // The forming dummy shares the training dummy's ability data but has no display source, so it shows no card (abilityText
    // returns null for it). Any other skip is a card the check would silently miss.
    expect(skipped).toEqual(STARS.map(star => `forming-dummy ${star}★ display`));
  });
});

// A crowded board: the caster in the middle of its side, every enemy cell filled with idle, hard-to-kill dummies, four idle
// allies at the back. One cast; ability packets on enemies are counted over the window.
const foe = (id: string, col: number, row: number, team: 'enemy' | 'player' = 'enemy'): CombatUnit => unit(id, team, col, row, {
  definitionId: 'neutral-stage-2', ability: resolveAbility('neutral-attack', 1), hp: 100000, maxHp: 100000, mana: 0, maxMana: 1,
  attackDamage: 0, cooldownTicks: 1000, moveCooldownTicks: 1000, runtime: { ...EMPTY_RUNTIME }, statuses: [], shieldLayers: [], tasks: [] });
function crowdedCast(definitionId: string, abilityId: string, star: StarLevel, row: number, ticks: number): CombatEvent[] {
  const caster = unit('p', 'player', 3, row, { definitionId, starLevel: star, ability: resolveAbility(abilityId, star), hp: 4000, maxHp: 5000,
    armor: 0, magicResist: 0, mana: 100, maxMana: 100, attackDamage: 100, attackRange: 6, abilityPower: 100, baseAttackSpeedBps: 10000,
    runtime: { ...EMPTY_RUNTIME }, statuses: [], shieldLayers: [], tasks: [], mechanics: [] });
  const foes: CombatUnit[] = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 7; c++) foes.push(foe(`e${r}${c}`, c, r));
  const allies = [foe('a1', 0, 7, 'player'), foe('a2', 1, 7, 'player'), foe('a3', 5, 7, 'player'), foe('a4', 6, 6, 'player')];
  let state: CombatState = battle([caster, ...allies, ...foes], { rngState: 42 });
  const events: CombatEvent[] = [];
  for (let n = 0; n < ticks && state.status === 'running'; n++) { const r = stepCombat(state); state = r.state; events.push(...r.events); }
  return events;
}
const skillPackets = (events: readonly CombatEvent[]) => packets(events).filter(p => p.source.ownerId === 'p' && p.source.sourceKind === 'ability');
const shown = (id: string, star: StarLevel, key: string) => abilityDisplayValues(id, star)[key]!;
/** A count written into Mel's hand-written card text (her card has no variable tokens for them). */
function melCard(pattern: string): number {
  const m = S13_ABILITY_DATA['mel-ability']!.description.match(new RegExp(pattern));
  if (!m) throw new Error(`Mel's card has no ${pattern}`);
  return Number(m[1]);
}

describe('ability card: how many enemies a real cast hits', () => {
  // [card id, hero, ability, caster row, ticks, the card's count, what the fight is counted by]
  const CASES: readonly [string, string, string, number, number, (star: StarLevel) => number, (events: readonly CombatEvent[]) => number][] = [
    ['scar: as many nearest enemies as the card says', 'scar', 'scar-ability', 4, 5, s => shown('scar', s, 'NumEnemies'), e => new Set(skillPackets(e).map(p => p.unitId)).size],
    ['blitzcrank: as many nearest enemies as the card says', 'blitzcrank', 'blitzcrank-ability', 4, 40, s => shown('blitzcrank', s, 'NumEnemies'), e => new Set(skillPackets(e).map(p => p.unitId)).size],
    ['leblanc: chains as many nearest enemies as the card says', 'leblanc', 'leblanc-ability', 4, 5, s => shown('leblanc', s, 'ChainTargets'), e => new Set(skillPackets(e).filter(p => p.tick <= 1).map(p => p.unitId)).size],
    // Ekko's afterimages strike after his wind-up (12-01), so his window runs past it (was 5 ticks, when they struck on the cast).
    ['ekko: the target and as many others as the card says', 'ekko', 'ekko-ability', 4, 20, s => 1 + shown('ekko', s, 'NumBonusEnemies'), e => new Set(skillPackets(e).map(p => p.unitId)).size],
    ['zyra: the target and as many smaller vines as the card says', 'zyra', 'zyra-ability', 4, 40, s => 1 + shown('zyra', s, 'NumSmallerVines'), e => new Set(skillPackets(e).map(p => p.unitId)).size],
    ['ziggs: the bomb and as many mini-bombs as the card says', 'ziggs', 'ziggs-ability', 4, 5, s => 1 + shown('ziggs', s, 'NumBombs'), e => skillPackets(e).length],
    ['mel: a barrage on the nearby enemies her card names', 'mel', 'mel-ability', 5, 80, () => melCard('附近(\\d+)敌'), e => new Set(skillPackets(e).map(p => p.unitId)).size],
  ];
  for (const [name, hero, abilityId, row, ticks, card, fight] of CASES) it(name, () => {
    for (const star of [1, 2] as const) expect(fight(crowdedCast(hero, abilityId, star, row, ticks)), `${star}★`).toBe(card(star));
  });
  it('heimerdinger: the first cast sends as many rockets as the card says', () => {
    const launched = crowdedCast('heimerdinger', 'heimerdinger-ability', 2, 4, 40).filter(e => e.type === 'abilityProjectileLaunched');
    expect((launched[0] as { count?: number } | undefined)?.count).toBe(shown('heimerdinger', 2, 'StartingRockets'));
  });
  it('mel: the shield goes to her and the allies her card names near her landing cell', () => {
    const shielded = new Set(crowdedCast('mel', 'mel-ability', 2, 5, 3).filter(e => e.type === 'shieldLayerChanged' && e.reason === 'granted').map(e => (e as { layer: { targetId: string } }).layer.targetId));
    expect(shielded.size).toBe(1 + melCard('附近(\\d+)友军'));
  });
  // Swain's back-row form (12-01, Fable: rule and card both stay; no project note on the card): the card (official text) sends
  // its crow count of crows, each to a nearby enemy, and does not say how many different enemies; the fight strikes the target
  // and at most the ability's nearby-target count of other enemies. Both sides are pinned as they are until live footage
  // settles it.
  it('swain (back-row form): 官方文字没提附近目标数，等正式服片核实', () => {
    for (const star of [1, 2] as const) {
      const ability = resolveAbility('swain-ranged-ability', star);
      if (ability.kind !== 's13') throw new Error('swain-ranged-ability is not an s13 ability');
      expect(shown('swain-ranged', star, 'NumOfCrows'), `${star}★ card`).toBe(ability.variables.NumOfCrows! / 10000);
      const nearby = ability.variables.NumOfNearbyTargets! / 10000;
      // The crows settle where they land (12-01), so the window runs past every landing (was 5 ticks, when they settled on the cast).
      const struck = new Set(skillPackets(crowdedCast('swain', 'swain-ranged-ability', star, 6, 40)).map(p => p.unitId));
      expect(struck.size, `${star}★ fight`).toBe(1 + nearby);
    }
  });
});

describe('ability card: numbers written in the card text', () => {
  it('malzahar: the gate is as long a line across the target as the card says', () => {
    expect(ABILITY_ZH['malzahar-ability']!.text).toContain('5格长直线');
    expect(2 * MALZAHAR_LINE_HALF + 1).toBe(5);
    expect(hexCrossLine(DEFAULT_BOARD, { col: 3, row: 6 }, { col: 3, row: 2 }, MALZAHAR_LINE_HALF)).toHaveLength(5);
  });
  it('mel: allies, enemies, stored share, third-cast cap, shield time, dash range and save casts match her rules', () => {
    const text = S13_ABILITY_DATA['mel-ability']!.description;
    for (const part of ['附近2友军', '附近3敌', '50%储能', '每第三次施法由至多5敌', '盾4秒', '冲刺2格', '12次施法']) expect(text).toContain(part);
    expect(SIX_COST_POLICY.mel.absorbBps).toBe(5000);
    expect(SIX_COST_POLICY.mel.shieldTicks).toBe(4 * 20);
    expect(SIX_COST_POLICY.mel.dashRadius).toBe(2);
    expect(SIX_COST_POLICY.mel.saveCasts).toBe(12);
  });
  it('viktor: fixed attack speed, ray length and energy cap match his rules', () => {
    const text = S13_ABILITY_DATA['viktor-ability']!.description;
    for (const part of ['固定0.55攻速', '2格直线', '8能量']) expect(text).toContain(part);
    expect(SIX_COST_POLICY.viktor.speedBps).toBe(5500);
    expect(SIX_COST_POLICY.viktor.maxEnergy).toBe(8);
  });
  it('warwick: frenzy time and speed, execute line, devour heal and mana, kills to stay frenzied match his rules', () => {
    const text = S13_ABILITY_DATA['warwick-ability']!.description;
    for (const part of ['嗜血4秒', '攻速+40%', '低于15%生命', '治疗400', '回复50法力', '五次击杀']) expect(text).toContain(part);
    const w = SIX_COST_POLICY.warwick;
    expect([w.frenzyTicks, w.speedBps, w.executeBps, w.heal, w.mana, w.permanentKills]).toEqual([4 * 20, 4000, 1500, 400, 50, 5]);
  });
});
