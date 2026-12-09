import { hexDistance } from './board';
import { cassiopeiaBoltFlightTicks, HEIMER_ROCKET_TIMING, SWAIN_CROW_TICKS, swainCrowOnwardTicks, jinxRocketFlightTicks, maddieShotFlightTicks, MEL_BOLT_TICKS_PER_HEX, MORDEKAISER_CLAW_TICKS } from './cast-windup';
import { melBolts } from './combat-six-cost';
import type { CombatTask } from './combat-types';
import type { AbilityContext } from './combat-s13-abilities';
import { byDistance, enemies, grantShield, origin, path, variable, type S13Unit } from './combat-s13-state';

/**
 * Skill projectiles that settle where they land (landing batch, 11-20; docs/S13_RULES_GAP.md 技能落地结算批). What a cast
 * decides (targets, amounts) is still decided on the cast; each projectile then leaves on its own launch tick
 * (abilityProjectileLaunched) and settles on its arrival tick (abilityProjectileLanded, then its effect). A target that died
 * in flight takes nothing and no other one is picked (hit false), as ranged basic attacks do.
 */
export type AbilityProjectileSkill = 'maddie-shot' | 'heimerdinger-rocket' | 'lux-shield' | 'mordekaiser-claw' | 'mel-barrage' | 'jinx-rocket' | 'mel-bolt' | 'cassiopeia-bolt' | 'swain-crow' | 'swain-crow-onward' | 'nami-wave' | 'zoe-star' | 'tristana-ricochet' | 'silco-jar';
export const ABILITY_PROJECTILE_SKILLS: readonly AbilityProjectileSkill[] = ['maddie-shot', 'heimerdinger-rocket', 'lux-shield', 'mordekaiser-claw', 'mel-barrage', 'jinx-rocket', 'mel-bolt', 'cassiopeia-bolt', 'swain-crow', 'swain-crow-onward', 'nami-wave', 'zoe-star', 'tristana-ricochet', 'silco-jar'];
/** The champion each projectile belongs to. */
export const ABILITY_PROJECTILE_OWNER: Readonly<Record<AbilityProjectileSkill, string>> =
  { 'maddie-shot': 'maddie', 'heimerdinger-rocket': 'heimerdinger', 'lux-shield': 'lux', 'mordekaiser-claw': 'mordekaiser', 'mel-barrage': 'mel', 'jinx-rocket': 'jinx', 'mel-bolt': 'mel', 'cassiopeia-bolt': 'cassiopeia',
    'swain-crow': 'swain-ranged', 'swain-crow-onward': 'swain-ranged', 'nami-wave': 'nami', 'zoe-star': 'zoe', 'tristana-ricochet': 'tristana', 'silco-jar': 'silco' };
/** A skillShot task: before launch (arrivalTick absent) it runs on its launch tick; after, on arrivalTick (= executeAtTick).
 * fromId: the unit a projectile flies on from (Swain's onward crows: his target), else it leaves from its caster. */
export interface SkillShotState { readonly skill: AbilityProjectileSkill; readonly arrivalTick?: number; readonly fromId?: string }

/** Schedules one projectile of a cast to leave on launchTick (ordinal of total; targetId null: Maddie aims when it leaves). */
export function scheduleShot(unit: S13Unit, skill: AbilityProjectileSkill, launchTick: number, targetId: string | null, value: number,
  seq: number, ordinal: number, total: number, cancellable = false, fromId?: string): void {
  unit.tasks.push({ key: JSON.stringify([unit.id, seq, 'skillShot', ordinal]), kind: 'skillShot', source: origin(unit), executeAtTick: launchTick,
    targetId, amount: value, ordinal, total, cancellable, actionSeq: seq, shot: fromId === undefined ? { skill } : { skill, fromId } });
}

/** Sends the projectile now (its launch tick): it lands on arrivalTick. */
export function launchShot(ctx: AbilityContext, unit: S13Unit, task: CombatTask, targetId: string, arrivalTick: number, fromCell?: { col: number; row: number }): void {
  const skill = task.shot!.skill;
  ctx.events.push({ type: 'abilityProjectileLaunched', tick: ctx.tick, sourceId: unit.id, targetId, arrivalTick, skill, ordinal: task.ordinal, actionSeq: task.actionSeq, count: task.total,
    ...(fromCell ? { fromCell: { col: fromCell.col, row: fromCell.row } } : {}) });
  unit.tasks.push({ ...task, key: JSON.stringify([unit.id, task.actionSeq, 'skillShot', task.ordinal, 'flight']), executeAtTick: arrivalTick, targetId, cancellable: false,
    shot: task.shot!.fromId === undefined ? { skill, arrivalTick } : { skill, arrivalTick, fromId: task.shot!.fromId } });
}

/** The hex Jinx's Death Rocket explodes on: the board has no centre hex, so the centre hex on her enemies' side, (columns-1)/2
 * and (rows-1)/2 rounded down for a player-side Jinx, and its mirror (columns-1-col, rows-1-row, the board's own symmetry, which
 * keeps every distance) for an enemy-side one, so both sides' rockets fall alike (user decision 11-25). */
export function jinxRocketEpicenter(board: { readonly columns: number; readonly rows: number }, team: 'player' | 'enemy' = 'player'): { col: number; row: number } {
  const centre = { col: Math.floor((board.columns - 1) / 2), row: Math.floor((board.rows - 1) / 2) };
  return team === 'player' ? centre : { col: board.columns - 1 - centre.col, row: board.rows - 1 - centre.row };
}

/** Runs a skillShot task: its launch, or its landing. */
export function executeSkillShot(ctx: AbilityContext, unit: S13Unit, task: CombatTask): void {
  const shot = task.shot!;
  if (shot.arrivalTick === undefined) {
    if (shot.skill === 'maddie-shot') {
      // Her shot leaves toward her aim (the target taken on the cast, else the farthest enemy now) and goes to the first enemy
      // on the path there; it flies MADDIE_SHOT_TICKS_PER_HEX a hex to that enemy.
      const opponents = enemies(unit, ctx.units);
      const aim = opponents.find(u => u.id === task.targetId) ?? byDistance(unit, opponents, true)[0]; if (!aim) return;
      const struck = path(ctx.board, unit.cell, aim.cell).map(c => opponents.find(u => u.cell.col === c.col && u.cell.row === c.row)).find(Boolean);
      if (!struck) return;
      launchShot(ctx, unit, task, struck.id, ctx.tick + maddieShotFlightTicks(hexDistance(unit.cell, struck.cell)));
      return;
    }
    if (shot.skill === 'heimerdinger-rocket') { launchShot(ctx, unit, task, task.targetId!, ctx.tick + HEIMER_ROCKET_TIMING.flightTicks); return; }
    if (shot.skill === 'mordekaiser-claw') {
      const star = (unit.starLevel ?? 1) as 1 | 2 | 3, claw = MORDEKAISER_CLAW_TICKS[star];
      launchShot(ctx, unit, task, task.targetId!, ctx.tick + claw.land - claw.appear); return;
    }
    if (shot.skill === 'mel-barrage' || shot.skill === 'mel-bolt') {
      // Mel's bolts at one target leave together and fly MEL_BOLT_TICKS_PER_HEX a hex (self-chosen, not original data).
      const aim = ctx.units.find(u => u.id === task.targetId);
      launchShot(ctx, unit, task, task.targetId!, ctx.tick + Math.max(1, (aim ? hexDistance(unit.cell, aim.cell) : 1) * MEL_BOLT_TICKS_PER_HEX)); return;
    }
    if (shot.skill === 'jinx-rocket') {
      // Its flight follows the hexes from her cell now to the epicenter (12-01, jinxRocketFlightTicks; the same for either side).
      const epicenter = jinxRocketEpicenter(ctx.board, unit.team === 'enemy' ? 'enemy' : 'player');
      const arrival = ctx.tick + jinxRocketFlightTicks(hexDistance(unit.cell, epicenter));
      launchShot(ctx, unit, task, task.targetId!, arrival);
      // Display only (authorization ①): the cell it explodes on, so the renderer aims the rocket there and not at her target.
      ctx.events.push({ type: 'abilityMarker', tick: ctx.tick, unitId: unit.id, marker: 'jinx-rocket-epicenter', cell: epicenter, arrivalTick: arrival });
      return;
    }
    if (shot.skill === 'cassiopeia-bolt') { const aim = ctx.units.find(u => u.id === task.targetId); launchShot(ctx, unit, task, task.targetId!, ctx.tick + cassiopeiaBoltFlightTicks(aim ? hexDistance(unit.cell, aim.cell) : 1)); return; }
    if (shot.skill === 'swain-crow') { launchShot(ctx, unit, task, task.targetId!, ctx.tick + SWAIN_CROW_TICKS.flight); return; }
    if (shot.skill === 'swain-crow-onward') {
      // It flies on from his target's cell now (alive or fallen) to the enemy taken on the cast, swainCrowOnwardTicks a hex count;
      // the launch carries that cell (fromCell), so the renderer starts it there even when the target is gone.
      const from = ctx.units.find(u => u.id === shot.fromId), aim = ctx.units.find(u => u.id === task.targetId);
      launchShot(ctx, unit, task, task.targetId!, ctx.tick + swainCrowOnwardTicks(from && aim ? hexDistance(from.cell, aim.cell) : 1), from?.cell); return;
    }
    throw new RangeError('unlaunched skill shot ' + shot.skill);
  }
  // Jinx's rocket explodes on jinxRocketEpicenter (her enemies' side of the centre) whoever it was aimed at: every enemy there now takes the amount taken on the
  // cast less the falloff per hex from the centre, as before (packet n, nearest to her first). Its landing always hits.
  if (shot.skill === 'jinx-rocket') {
    ctx.events.push({ type: 'abilityProjectileLanded', tick: ctx.tick, sourceId: unit.id, targetId: task.targetId!, skill: shot.skill, ordinal: task.ordinal,
      actionSeq: task.actionSeq, count: task.total, hit: true });
    const center = jinxRocketEpicenter(ctx.board, unit.team === 'enemy' ? 'enemy' : 'player'), falloff = Math.round(variable(unit, 'FalloffPercent') * 10000);
    byDistance(unit, enemies(unit, ctx.units)).forEach((foe, n) => ctx.packets.push({ source: task.source, targetId: foe.id,
      raw: Math.floor(task.amount * Math.max(0, 10000 - falloff * hexDistance(center, foe.cell)) / 10000), damageType: 'physical', actionSeq: task.actionSeq,
      ordinal: n, delivery: 'ability-direct', critEligibility: 'requires-spell-authorization', area: true, triggeringCastActionSeq: task.actionSeq }));
    return;
  }
  const target = ctx.units.find(u => u.id === task.targetId && u.alive && u.hp > 0);
  ctx.events.push({ type: 'abilityProjectileLanded', tick: ctx.tick, sourceId: unit.id, targetId: task.targetId!, skill: shot.skill, ordinal: task.ordinal,
    actionSeq: task.actionSeq, count: task.total, hit: !!target });
  if (!target) return;
  const damage = (type: 'physical' | 'magic', area: boolean) => ctx.packets.push({ source: task.source, targetId: target.id, raw: task.amount, damageType: type,
    actionSeq: task.actionSeq, ordinal: task.ordinal, delivery: 'ability-direct', critEligibility: 'requires-spell-authorization', area, triggeringCastActionSeq: task.actionSeq });
  switch (shot.skill) {
    case 'maddie-shot': damage('physical', false); break;
    case 'heimerdinger-rocket': damage('magic', false); break;
    case 'mordekaiser-claw': damage('magic', true); break;
    case 'mel-barrage': melBolts(ctx, target, task.amount, task.actionSeq, task.source); break;
    // One bolt of a normal cast: one magic packet (ordinal = the bolt's place in the cast).
    case 'mel-bolt': damage('magic', true); break;
    // Cassiopeia's main bolt (11-24): its magic damage on the target it was cast at, where it lands.
    case 'cassiopeia-bolt': damage('magic', false); break;
    // Swain's back-row crows (12-01): his target's magic damage, then each nearby enemy's, where their crows land.
    case 'swain-crow': damage('magic', false); break;
    case 'swain-crow-onward': damage('magic', true); break;
    // Silco's jar (12-08): his magic damage on the target it was thrown at, when it breaks there.
    case 'silco-jar': damage('magic', false); break;
    case 'lux-shield': grantShield(target, task.source, task.amount, ctx.tick + luxShieldTicks(unit), ctx.tick, ctx.events); break;
  }
}
/** Lux's shield lasts ShieldDuration from where it lands. */
export function luxShieldTicks(unit: S13Unit): number { return Math.round(variable(unit, 'ShieldDuration', 4) * 20); }
