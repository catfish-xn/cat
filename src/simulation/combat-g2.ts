import { luxShieldTicks } from './ability-projectile';
import { splitTotal } from './m8/periodic';
import { recordAerialMovement, startAerialDash } from './augment-pool-batch5-g3-combat';
import { batch2AutomataBlast } from './augment-pool-batch2-combat';
import { detonateMenaces, teamup } from './combat-v20-traits';
import { canMove } from './combat-movement';
import { occupiesCell } from './anomalies/availability';
import { isAttackProxy } from './anomalies/availability';
import { planG23Cast, executeG23Task } from './combat-g2-3';
import { planG22Cast, planG22Attack, executeG22Task } from './combat-g2-2';
/** G2 finite skill extensions. All state is detached Combat JSON; source coefficients stay in abilities.ts. */
import { hexCrossLine, hexDistance } from './board';
import { CAST_WINDUP_TICKS, MALZAHAR_3STAR_GATE_TICKS, MALZAHAR_LINE_HALF, VIOLET_JAB_TICKS, VIOLET_UPPERCUT_TICKS, POWDER_MONKEY_RELEASE_TICKS, POWDER_MONKEY_TICKS_PER_HEX, POWDER_MONKEY_WALK_BASE_TICKS } from './cast-windup';
import type { CombatTask, ExpansionState } from './combat-types';
import type { AbilityContext, S13Packet } from './combat-s13-abilities';
import { amount, ap, applyStatus, areaEnemies, byDistance, champion, compareText, enemies, grantShield, heroLive, mechanic, origin, path, variable, type S13Unit } from './combat-s13-state';
import { asSource } from './m8/s13-definitions';
import { executeMechanismEffect, executeOverTimeTask } from './m8/s13-mechanisms';
import { burn, modifier, stat, status } from './content/item-programs';

export const EMPTY_EXPANSION: ExpansionState = { damageDealt: 0, damageTaken: 0, crystals: 0, crystalDamage: 0,
  attacksRemaining: 0, buffUntilTick: 0, lastRetaliationTick: 0, chainUntilTick: 0, chainTargets: [], chainCastSeq: 0, chainKills: 0 };
/**
 * User-approved 2026-11-15 (timing only; Fable after the original frames: the shield first, the shock a moment later):
 * Blitzcrank's shock lands 5 ticks (0.25 s) after the cast; the shield stays on the cast. Fitted (not original data) by
 * lining our recording up with the original frame by frame. See docs/S13_RULES_GAP.md (布里茨).
 */
export const BLITZ_SHOCK_TICKS = 5;
export function expansion(unit: S13Unit): ExpansionState { return unit.expansion ??= structuredClone(EMPTY_EXPANSION); }
function hit(ctx: AbilityContext, unit: S13Unit, target: S13Unit, raw: number, seq: number, ordinal: number,
  type: S13Packet['damageType'] = 'magic', area = false, source = origin(unit), derived = false): void {
  ctx.packets.push({ source, targetId: target.id, raw, damageType: type, actionSeq: seq, ordinal,
    delivery: derived ? 'attack-extra' : 'ability-direct', critEligibility: derived ? 'never' : 'requires-spell-authorization', area, triggeringCastActionSeq: derived ? null : seq });
}
function task(unit: S13Unit, kind: CombatTask['kind'], at: number, targetId: string | null, value: number,
  seq: number, ordinal = 0, total = 1, source = origin(unit)): void {
  unit.tasks.push({ key: JSON.stringify([unit.id, seq, kind, targetId, ordinal, source.instanceId, at, unit.tasks.length]), kind, source,
    executeAtTick: at, targetId, amount: value, actionSeq: seq, ordinal, total, cancellable: false,
    ...(['g2Infection', 'bleed'].includes(kind) ? { attachedDot: true } : {}) });
}
function effect(ctx: AbilityContext, unit: S13Unit, target: S13Unit, e: Parameters<typeof executeMechanismEffect>[4], seq: number): void {
  executeMechanismEffect(ctx, unit, asSource(origin(unit)), target, e, seq);
}
function ignite(ctx: AbilityContext, unit: S13Unit, target: S13Unit, ticks: number, seq: number): void {
  for (const e of burn(ticks)) effect(ctx, unit, target, e, seq);
}
export function planG2Cast(ctx: AbilityContext, unit: S13Unit, target: S13Unit, seq: number): string[] {
  const v = (k: string) => variable(unit, k), mag = (k: string) => amount(unit, ctx.tick, { ap: v(k) });
  const ticks = (k: string) => Math.round(v(k) * 20), ids: string[] = [];
  const strike = (t: S13Unit, raw: number, type: S13Packet['damageType'] = 'magic', area = false) => { hit(ctx, unit, t, raw, seq, ids.length, type, area); ids.push(t.id); };
  switch (champion(unit)) {
    case 'vladimir': {
      const hero = heroLive(unit);
      if (!hero) { ctx.heals.push({ source: origin(unit), targetId: unit.id, amount: mag('Heal') }); strike(target, mag('Damage')); break; }
      // Blood Pact (P): no heal; DamageBps × Damage on the target; the enemy nearest Vladimir (other than the target) takes
      // an independent 90/135/205 AP, plus OverkillBps of the pre-mitigation excess when the target cannot survive it.
      const main = Math.floor(mag('Damage') * hero.damageBps / 10000); strike(target, main);
      const near = byDistance(unit, enemies(unit, ctx.units)).find(x => x.id !== target.id);
      if (near) strike(near, amount(unit, ctx.tick, { ap: hero.near }) + Math.floor(Math.max(0, main - target.hp) * hero.overkillBps / 10000));
      unit.batch2 = { ...unit.batch2, vladCasts: (unit.batch2?.vladCasts ?? 0) + 1 };
      break;
    }
    case 'singed': {
      applyStatus(unit, origin(unit), 'damageReduction', Math.min(10000, Math.round(v('DR') * ap(unit, ctx.tick) * 100)), ticks('Duration'), ctx.tick, ctx.events, true);
      const ally = ctx.units.filter(u => u.alive && !isAttackProxy(u) && u.team === unit.team).sort((a, b) => (b.expansion?.damageDealt ?? 0) - (a.expansion?.damageDealt ?? 0) || (a.id < b.id ? -1 : 1))[0];
      if (ally) {
        applyStatus(ally, origin(unit), 'attackSpeed', Math.round(v('AttackSpeed') * 100), 1, ctx.tick, ctx.events, true);
        task(unit, 'g2SingedSpeed', ctx.tick + 1, ally.id, Math.round(v('AttackSpeed') * 100), seq, 1, ticks('Duration'));
        ids.push(ally.id);
      } break;
    }
    case 'twitch': {
      expansion(unit).attacksRemaining = v('TotalAttacks'); ids.push(unit.id); break;
    }
    case 'nocturne': expansion(unit).buffUntilTick = ctx.tick + ticks('Duration'); ids.push(unit.id); break;
    case 'illaoi': {
      applyStatus(unit, origin(unit), 'damageReduction', Math.round(v('DR') * 10000), ticks('SpellDuration'), ctx.tick, ctx.events, true);
      for (let n = 1; n <= v('SpellDuration'); n++) task(unit, 'g2Drain', ctx.tick + n * 20, null, mag('HealthSteal'), seq, n - 1, v('SpellDuration'));
      task(unit, 'g2Slam', ctx.tick + ticks('SpellDuration'), null, Math.floor((unit.armor + unit.magicResist) * v('DamageResistRatio')), seq);
      ids.push(unit.id); break;
    }
    case 'leblanc': {
      const targets = byDistance(unit, enemies(unit, ctx.units)).slice(0, v('ChainTargets'));
      const total = mag('Damage'), state = expansion(unit);
      state.chainCastSeq = seq; state.chainKills = 0; state.chainTargets = targets.map(t => t.id); state.chainUntilTick = ctx.tick + ticks('ChainDuration'); state.attacksRemaining = v('NumAttacks');
      targets.forEach((t, n) => strike(t, Math.floor(total / targets.length) + (n < total % targets.length ? 1 : 0)));
      break;
    }
    case 'rumble': {
      const foes = enemies(unit, ctx.units), row = foes.filter(u => u.cell.row === target.cell.row).sort((a, b) => a.cell.col - b.cell.col || (a.id < b.id ? -1 : 1));
      for (let n = 0; n < v('NumMissile'); n++) {
        const victim = foes.length === 1 ? foes[0] : row[n];
        if (victim) { strike(victim, mag('Damage'), 'magic', true); ignite(ctx, unit, victim, ticks('WoundDuration'), seq); }
        else (ctx.manaRequests ??= []).push({ source: asSource(origin(unit)), targetId: unit.id, amount: v('ManaPerMissile'), reason: 'cast-refund', bypassLock: 'this-cast-refund', castActionSeq: seq });
      } break;
    }
    case 'blitzcrank': {
      // The shield lands now; the shock on the enemies nearest now lands BLITZ_SHOCK_TICKS later (g2BlitzShock, executeG2Task).
      grantShield(unit, origin(unit), mag('Shield'), ctx.tick + ticks('ShieldDuration'), ctx.tick, ctx.events);
      const targets = byDistance(unit, enemies(unit, ctx.units)).slice(0, v('NumEnemies'));
      targets.forEach((t, n) => { task(unit, 'g2BlitzShock', ctx.tick + BLITZ_SHOCK_TICKS, t.id, mag('BaseDamage'), seq, n, targets.length); ids.push(t.id); });
      break;
    }
    case 'ekko': {
      // 12-01 (user acceptance via the coordinator): his afterimages strike CAST_WINDUP_TICKS.ekko after the cast (g2Landing, packet n:
      // damage and the magic-resist shred together); who is struck and how much are taken now. As every wind-up landing, a target
      // that died meanwhile takes nothing, and his death before it stops it.
      const targets = [target, ...byDistance(target, enemies(unit, ctx.units).filter(u => u.id !== target.id)).slice(0, v('NumBonusEnemies'))];
      targets.forEach((t, n) => { task(unit, 'g2Landing', ctx.tick + CAST_WINDUP_TICKS.ekko, t.id, mag(t.id === target.id ? 'TargetDamage' : 'SecondaryDamage'), seq, n, targets.length); ids.push(t.id); });
      break;
    }
    case 'powder': {
      // Wind-up batches 3–4: the landing cell (the centre of the most enemies within 2 hexes), the walk's hexes (total - 2),
      // the amount and whether Menaces is active (ordinal 1) are taken now; she lets the monkey go POWDER_MONKEY_RELEASE_TICKS
      // later (g2PowderRelease: her death before then stops it), and it explodes POWDER_MONKEY_WALK_BASE_TICKS + POWDER_MONKEY_TICKS_PER_HEX per hex after
      // that (fitted, not original data). Who stands within 2 hexes of the cell is read on arrival.
      const center = enemies(unit, ctx.units).map(t => ({ t, count: enemies(unit, ctx.units).filter(u => hexDistance(t.cell, u.cell) <= 2).length }))
        .sort((a, b) => b.count - a.count || (a.t.id < b.t.id ? -1 : 1))[0]?.t ?? target;
      unit.tasks.push({ key: JSON.stringify(['g2-powder-release', unit.id, seq]), kind: 'g2PowderRelease', source: origin(unit), executeAtTick: ctx.tick + POWDER_MONKEY_RELEASE_TICKS,
        targetId: target.id, cell: { ...center.cell }, amount: mag('Damage'), actionSeq: seq, ordinal: teamup(unit, 'menaces') ? 1 : 0, total: 2 + hexDistance(unit.cell, center.cell), cancellable: false });
      ids.push(target.id);
      break;
    }
    case 'violet': {
      // 11-21: two jabs, then the uppercut that knocks up, each on its own tick (VIOLET_JAB_TICKS, VIOLET_UPPERCUT_TICKS; g2Landing,
      // packets 0, 1, 2). Target and amounts are taken now; a target that dies first takes nothing and no other one is picked. She
      // channels until the uppercut (no move, attack or cast), like Mel before her release.
      const total = VIOLET_JAB_TICKS.length + 1;
      VIOLET_JAB_TICKS.forEach((at, n) => { task(unit, 'g2Landing', ctx.tick + at, target.id, amount(unit, ctx.tick, { ad: v('PercentAttackDamage') }), seq, n, total); ids.push(target.id); });
      task(unit, 'g2Landing', ctx.tick + VIOLET_UPPERCUT_TICKS, target.id, amount(unit, ctx.tick, { ad: v('PercentIncreasedAttackDamage'), ap: v('APDamage') }), seq, total - 1, total);
      applyStatus(unit, origin(unit), 'channel', 0, VIOLET_UPPERCUT_TICKS, ctx.tick, ctx.events, true, '', seq); // busy until the uppercut
      ids.push(target.id); break;
    }
    case 'malzahar': {
      // A 5-hex line across the target, square to the line from Malzahar to it (11-20, the 14.24 description and original
      // footage; which hex axis counts as square is self-chosen, board.ts hexCrossLine): the target and MALZAHAR_LINE_HALF cells
      // either way, clipped by the board. Enemies on it are hit in this order (it splits the infection): the target, then
      // by steps from it, ties by id.
      const line = hexCrossLine(ctx.board, unit.cell, target.cell, MALZAHAR_LINE_HALF);
      ctx.castArea = line.map(l => l.cell); // display only: the gate's cells for the renderer (cast receipt area)
      const stepOf = (u: S13Unit) => line.find(l => l.cell.col === u.cell.col && l.cell.row === u.cell.row)?.step;
      const targets = areaEnemies(unit, ctx.units).filter(u => stepOf(u) !== undefined)
        .sort((a, b) => Math.abs(stepOf(a)!) - Math.abs(stepOf(b)!) || compareText(a.id, b.id));
      // Wind-up batch 4: at 3 stars the gate lands MALZAHAR_3STAR_GATE_TICKS after the cast (g2Landing: damage and shred, targets
      // taken now); 1 and 2 stars land on the cast. The infection lands 20 ticks after the gate either way.
      const wait = unit.starLevel === 3 ? MALZAHAR_3STAR_GATE_TICKS : 0;
      for (const [n, t] of targets.entries()) {
        if (wait) { task(unit, 'g2Landing', ctx.tick + wait, t.id, mag('Damage'), seq, n, targets.length); ids.push(t.id); }
        else { strike(t, mag('Damage'), 'magic', true); effect(ctx, unit, t, status('shred', 2000, ticks('ShredDuration'), { activation: 'immediate' }), seq); }
      }
      // Five total stacks: round-robin gives floor(5/N), then +1 in hit order.
      for (let n = 0; n < 5; n++) task(unit, 'g2Infection', ctx.tick + wait + 20, targets[n % targets.length].id, mag('InfectionDamage'), seq, n, 5);
      break;
    }
  }
  return ids.length ? ids : (() => { const next=planG22Cast(ctx, unit, target, seq); return next.length ? next : planG23Cast(ctx, unit, target, seq); })();
}
/** Passive attack replacements return true when they already emitted the basic packet. */
export function planG2Attack(ctx: AbilityContext, unit: S13Unit, initial: S13Unit, seq: number): boolean {
  if (planG22Attack(ctx, unit, initial, seq)) return true;
  const name = champion(unit);
  if (!['twitch', 'zeri', 'leblanc', 'nocturne'].includes(name)) return false;
  const v = (k: string) => variable(unit, k), state = expansion(unit);
  if (name === 'twitch' && state.attacksRemaining > 0) {
    const targets = enemies(unit, ctx.units), target = targets[Math.floor(ctx.draw() / 2 ** 32 * targets.length)];
    const cells = path(ctx.board, unit.cell, target.cell);
    const pierced = areaEnemies(unit, ctx.units).filter(t => t.id === target.id || cells.some(c => c.col === t.cell.col && c.row === t.cell.row))
      .sort((a, b) => hexDistance(unit.cell, a.cell) - hexDistance(unit.cell, b.cell) || (a.id < b.id ? -1 : 1));
    pierced.forEach((t, n) => {
      const raw = Number(BigInt(amount(unit, ctx.tick, { ad: v('PercentAttackDamage'), ap: v('APDamage') })) * BigInt(10000 - Math.round(v('DamageReduction') * 10000)) ** BigInt(n) / 10000n ** BigInt(n));
      ctx.packets.push({ source: { ...origin(unit), sourceKind: 'attack' }, targetId: t.id, raw, damageType: 'physical', actionSeq: seq, ordinal: n, delivery: 'basic-attack', critEligibility: 'basic', area: true, triggeringCastActionSeq: null });
    }); state.attacksRemaining--;
    // Display only: the last empowered attack is spent.
    if (state.attacksRemaining === 0) ctx.events.push({ type: 'abilityEffectEnded', tick: ctx.tick, unitId: unit.id, effect: 'twitch-volley', targetIds: [] });
    return true;
  }
  if (name === 'zeri' && unit.runtime.attackCount % v('NumOfAttacks') === 0) {
    const raw = amount(unit, ctx.tick, { ad: v('PercentAttackDamage'), ap: v('APDamage') });
    ctx.packets.push({ source: { ...origin(unit), sourceKind: 'attack' }, targetId: initial.id, raw, damageType: 'physical', actionSeq: seq, ordinal: 0, delivery: 'basic-attack', critEligibility: 'basic', area: false, triggeringCastActionSeq: null });
    for (const [n, t] of byDistance(initial, enemies(unit, ctx.units).filter(u => u.id !== initial.id)).slice(0, v('NumOfBounces')).entries())
      hit(ctx, unit, t, Math.floor(raw * v('PercentDealtToBouncedEnemies')), seq, 100 + n, 'physical', false, origin(unit), true);
    return true;
  }
  if (name === 'leblanc' && state.attacksRemaining > 0) { hit(ctx, unit, initial, amount(unit, ctx.tick, { ap: v('AutoDamage') * (1 + state.chainKills * v('AutoKillBonus')) }), seq, 200); state.attacksRemaining--; }
  if (name === 'nocturne' && state.buffUntilTick > ctx.tick) {
    const total = amount(unit, ctx.tick, { ad: v('ADPercent'), flat: v('BaseDamage') });
    for (const t of areaEnemies(unit, ctx.units).filter(t => hexDistance(initial.cell, t.cell) <= 1))
      for (let n = 0; n < 4; n++) task(unit, 'bleed', ctx.tick + (n + 1) * 5, t.id, Math.floor(total / 4) + (n < total % 4 ? 1 : 0), seq, n, 4);
  }
  return false;
}
export function executeG2Task(ctx: AbilityContext, unit: S13Unit, t: CombatTask): void {
  if (t.kind.startsWith('g23')) { executeG23Task(ctx, unit, t); return; }
  if (t.kind.startsWith('g24')) { executeOverTimeTask(ctx, t); return; }
  if (t.kind.startsWith('g22')) { executeG22Task(ctx, unit, t); return; }
  const target = ctx.units.find(u => u.id === t.targetId && u.alive && u.hp > 0);
  if (t.kind === 'g2SingedSpeed') {
    if (target) applyStatus(target, t.source, 'attackSpeed', Math.floor(t.amount * (t.total - t.ordinal) / t.total), 1, ctx.tick, ctx.events, true);
    if (t.ordinal + 1 < t.total) task(unit, t.kind, ctx.tick + 1, t.targetId, t.amount, t.actionSeq, t.ordinal + 1, t.total, t.source);
  } else if (t.kind === 'g2Drain') {
    for (const victim of byDistance(unit, enemies(unit, ctx.units)).slice(0, variable(unit, 'NumEnemies'))) {
      hit(ctx, unit, victim, t.amount, t.actionSeq, t.ordinal, 'true', false, t.source);
      ctx.heals.push({ source: t.source, targetId: unit.id, amount: t.amount });
    }
  } else if (t.kind === 'g2Slam') {
    for (const victim of areaEnemies(unit, ctx.units).filter(u => hexDistance(unit.cell, u.cell) <= 2)) hit(ctx, unit, victim, t.amount, t.actionSeq, t.ordinal, 'magic', true, t.source);
  } else if (t.kind === 'g2Infection') {
    const victim = target ?? byDistance(ctx.units.find(u => u.id === t.targetId) ?? unit, enemies(unit, ctx.units))[0];
    if (victim) {
      hit(ctx, unit, victim, t.amount, t.actionSeq, 1000 + t.ordinal, 'magic', false, t.source, true);
      task(unit, t.kind, ctx.tick + 20, victim.id, t.amount, t.actionSeq, t.ordinal, t.total, t.source);
    }
  } else if (t.kind === 'g2PowderRelease') {
    // Powder lets the monkey go: it walks t.total - 2 hexes to its cell (the arrival task, kept through her death from now on).
    const arrival = ctx.tick + POWDER_MONKEY_WALK_BASE_TICKS + POWDER_MONKEY_TICKS_PER_HEX * (t.total - 2), cell = { ...t.cell! };
    ctx.events.push({ type: 'abilityMarker', tick: ctx.tick, unitId: unit.id, marker: 'powder-monkey-sent', cell: { ...cell }, arrivalTick: arrival });
    if (t.ordinal === 1) unit.tasks.push({ key: JSON.stringify(['v20-powder', unit.id, t.actionSeq]), kind: 'v20Powder', source: t.source, executeAtTick: arrival, targetId: t.targetId,
      cell, amount: t.amount, actionSeq: t.actionSeq, ordinal: Math.round(variable(unit, 'IgniteDuration') * 20), total: Math.round(variable(unit, 'FalloffPercent') * 10000), cancellable: false, attachedDot: true });
    else unit.tasks.push({ key: JSON.stringify(['g2-powder-monkey', unit.id, t.actionSeq]), kind: 'g2PowderMonkey', source: t.source, executeAtTick: arrival, targetId: t.targetId,
      cell, amount: t.amount, actionSeq: t.actionSeq, ordinal: 0, total: 1, cancellable: false });
  } else if (t.kind === 'g2PowderMonkey') {
    // Powder's monkey arrives at its landing cell: everyone within 2 hexes of it now takes the amount taken on the cast, less
    // FalloffPercent per hex, and burns; whoever was the target, alive or not.
    ctx.events.push({ type: 'abilityMarker', tick: ctx.tick, unitId: unit.id, marker: 'powder-monkey-arrived', cell: { ...t.cell! }, arrivalTick: ctx.tick });
    const falloff = Math.round(variable(unit, 'FalloffPercent') * 10000), burnTicks = Math.round(variable(unit, 'IgniteDuration') * 20);
    for (const [n, victim] of areaEnemies(unit, ctx.units).filter(v => hexDistance(t.cell!, v.cell) <= 2).entries()) {
      hit(ctx, unit, victim, Math.floor(t.amount * Math.max(0, 10000 - falloff * hexDistance(t.cell!, victim.cell)) / 10000), t.actionSeq, n, 'magic', true, t.source);
      ignite(ctx, unit, victim, burnTicks, t.actionSeq);
    }
  } else if (t.kind === 'g2Landing') {
    // A skill's landing CAST_WINDUP_TICKS after its cast (cast-windup.ts). Runs while the caster is alive, and after its
    // death once released (releasedLanding: Renata's missiles from RENATA_MISSILE_FLIGHT_TICKS before landing); a control on
    // the caster after the cast does not stop it. A target that died meanwhile takes nothing and no other one is picked.
    const name = champion(unit);
    if (name === 'trundle' && t.ordinal === 0) { ctx.heals.push({ source: t.source, targetId: unit.id, amount: t.amount }); return; }
    // Landing batch (11-20): Lux's shield on herself (ShieldDuration from here).
    if (name === 'lux') { grantShield(unit, t.source, t.amount, ctx.tick + luxShieldTicks(unit), ctx.tick, ctx.events); return; }
    if (name === 'darius' && t.ordinal === t.total - 2) { ctx.heals.push({ source: t.source, targetId: unit.id, amount: t.amount }); return; }
    if (name === 'darius' && t.ordinal === t.total - 1) {
      // The bleed starts here: a new one replaces the target's earlier one; four parts, 20 ticks apart, same total length.
      if (!target) return;
      unit.tasks = unit.tasks.filter(x => x.kind !== 'bleed' || x.targetId !== target.id);
      for (let n = 0; n < 4; n++) unit.tasks.push({ key: `${unit.id}:${t.actionSeq}:bleed:${n}`, kind: 'bleed', source: t.source, executeAtTick: ctx.tick + (n + 1) * 20,
        targetId: target.id, amount: splitTotal(t.amount, 4)[n], ordinal: n, total: 4, cancellable: false, actionSeq: t.actionSeq, attachedDot: true });
      return;
    }
    // Display only (12-01): Nami's wave and Zoe's star announce each next hop as it leaves this enemy (abilityProjectileLaunched
    // 'nami-wave' / 'zoe-star', from this enemy's cell to the next one, landing on that hop's tick). The first hop is announced on
    // the cast (combat-s13-abilities.ts). The hop leaves whether or not this enemy still stands.
    if (name === 'nami' || name === 'zoe') announceNextHop(ctx, unit, t);
    if (!target) return;
    if (name === 'trundle') hit(ctx, unit, target, t.amount, t.actionSeq, 0, 'physical', false, t.source); // the bite was packet 0
    else if (name === 'darius') hit(ctx, unit, target, t.amount, t.actionSeq, t.ordinal, 'physical', true, t.source); // the spin: packet n
    else if (name === 'tristana') // her shell: packet 0, and its overkill still bounces (combat-s13.ts tristanaBounce)
      ctx.packets.push({ source: t.source, targetId: target.id, raw: t.amount, damageType: 'physical', actionSeq: t.actionSeq, ordinal: 0,
        delivery: 'ability-direct', critEligibility: 'requires-spell-authorization', area: false, triggeringCastActionSeq: t.actionSeq, bounce: true });
    else if (name === 'malzahar') { // the 3-star gate: damage (packet n) and shred, on a target taken on the cast
      hit(ctx, unit, target, t.amount, t.actionSeq, t.ordinal, 'magic', true, t.source);
      effect(ctx, unit, target, status('shred', 2000, Math.round(variable(unit, 'ShredDuration') * 20), { activation: 'immediate' }), t.actionSeq);
    }
    else if (name === 'violet') { // jab n, or the uppercut (the last), which knocks up
      hit(ctx, unit, target, t.amount, t.actionSeq, t.ordinal, 'physical', false, t.source);
      if (t.ordinal === t.total - 1) applyStatus(target, t.source, 'stun', 0, Math.round(variable(unit, 'StunDuration') * 20), ctx.tick, ctx.events, false, '', undefined, true);
    }
    else if (name === 'renata') hit(ctx, unit, target, t.amount, t.actionSeq, t.ordinal, 'magic', t.ordinal > 0, t.source);
    else if (name === 'nami') hit(ctx, unit, target, t.amount, t.actionSeq, t.ordinal, 'magic', false, t.source); // her wave on its n-th enemy
    else if (name === 'zoe') hit(ctx, unit, target, t.amount, t.actionSeq, t.ordinal, 'magic', false, t.source); // her star's n-th hit
    else if (name === 'akali') hit(ctx, unit, target, t.amount, t.actionSeq, t.ordinal, 'magic', false, t.source); // her dash-back strike
    else if (name === 'sett') hit(ctx, unit, target, t.amount, t.actionSeq, t.ordinal, 'magic', true, t.source); // his slam on its n-th grabbed enemy
    else if (name === 'ekko') { // his afterimages' strike on its n-th target, and the shred with it
      hit(ctx, unit, target, t.amount, t.actionSeq, t.ordinal, 'magic', false, t.source);
      const e = stat(modifier('magicResist', -variable(unit, 'ShredAmount')));
      if (e.kind !== 'modify-stat') throw new Error('Expected stat declaration');
      effect(ctx, unit, target, { ...e, stackPolicy: { kind: 'add-stacks', cap: null } }, t.actionSeq);
    } // her missiles: target, then the blast's neighbours
    else if (name === 'zyra') {
      hit(ctx, unit, target, t.amount, t.actionSeq, t.ordinal, 'magic', false, t.source);
      if (t.ordinal === 0) applyStatus(target, t.source, 'stun', 0, Math.round(variable(unit, 'StunDuration', 1) * 20), ctx.tick, ctx.events);
    }
  } else if (t.kind === 'g2BlitzShock') {
    // Runs only while Blitzcrank is alive; a control on him after the cast does not stop it. A target that died in the
    // meantime takes nothing and no other target is picked; one that moved away is still hit.
    if (target) {
      hit(ctx, unit, target, t.amount, t.actionSeq, t.ordinal, 'magic', false, t.source);
      effect(ctx, unit, target, stat(modifier('damageAmp', -Math.round(variable(unit, 'DamageReduction') * 10000), 'bps'), Math.round(variable(unit, 'ShieldDuration') * 20)), t.actionSeq);
    }
  } else if (target) hit(ctx, unit, target, t.amount, t.actionSeq, 1000 + t.ordinal, champion(unit) === 'leblanc' ? 'true' : 'magic', false, t.source, true);
}
export function advanceG2Passives(ctx: AbilityContext, nextSeq: () => number): void {
  // Snapshot damage totals only when a skill/trait consumes them.
  if (ctx.units.some(u => ['singed', 'blitzcrank', 'leblanc'].includes(champion(u)) || mechanic(u, 'automata', 'crystals') || mechanic(u, 'firelight', 'periodTicks')))
    for (const unit of ctx.units) expansion(unit);
  // Display only: a LeBlanc chain runs out this tick (the redirect reads chainUntilTick > tick, so it is already over).
  for (const unit of ctx.units) if (champion(unit) === 'leblanc' && unit.expansion && unit.expansion.chainUntilTick === ctx.tick)
    ctx.events.push({ type: 'abilityEffectEnded', tick: ctx.tick, unitId: unit.id, effect: 'leblanc-chain', targetIds: [...unit.expansion.chainTargets] });
  for (const unit of ctx.units.filter(u => u.alive && u.hp > 0)) {
    if (champion(unit) === 'amumu' && ctx.tick % 20 === 0)
      for (const target of areaEnemies(unit, ctx.units).filter(u => hexDistance(unit.cell, u.cell) <= 1)) hit(ctx, unit, target, amount(unit, ctx.tick, { ap: variable(unit, 'Damage') }), nextSeq(), 0, 'magic', true, origin(unit), true);
    const period = mechanic(unit, 'firelight', 'periodTicks');
    if(period&&!unit.v20Traits?.nextDashTick)unit.v20Traits={...unit.v20Traits,nextDashTick:period};
    if (period && ctx.tick >= unit.v20Traits!.nextDashTick!) {
      startAerialDash(ctx, unit);
      unit.v20Traits={...unit.v20Traits,nextDashTick:unit.v20Traits!.nextDashTick!+period,dashUntilTick:ctx.tick+20};
      const m = unit.mechanics!.find(m => m.mechanic === 'firelight')!, state = expansion(unit);
      ctx.heals.push({ source: m.source, targetId: unit.id, amount: Math.floor(state.damageTaken * m.values.healBps / 10000) }); state.damageTaken = 0;
      const target = byDistance(unit, enemies(unit, ctx.units))[0];
      const destination = canMove(unit, ctx.tick) && target && Array.from({length:ctx.board.rows},(_,row)=>Array.from({length:ctx.board.columns},(_,col)=>({col,row}))).flat().filter(c=>hexDistance(unit.cell,c)<=2&&hexDistance(unit.cell,c)>0).filter(c => !ctx.units.some(u => occupiesCell(u, ctx.tick) && u.cell.col === c.col && u.cell.row === c.row))
        .sort((a, b) => hexDistance(target.cell, b) - hexDistance(target.cell, a) || a.row - b.row || a.col - b.col)[0];
      if (destination) { ctx.events.push({ type: 'movement', tick: ctx.tick, unitId: unit.id, from: unit.cell, to: destination }); recordAerialMovement(ctx, unit, destination); unit.cell = destination; }
      if (m.values.attackSpeedBps) applyStatus(unit, m.source, 'attackSpeed', m.values.attackSpeedBps, m.values.dashTicks, ctx.tick, ctx.events, true);
    }
  }
}
export function recordG2Damage(ctx: AbilityContext, owner: S13Unit | undefined, target: S13Unit, hp: number, absorbed: number,
  packet: S13Packet, survivingHp: number): void {
  if (owner?.expansion) {
    owner.expansion.damageDealt += hp + absorbed;
    if (champion(owner) === 'leblanc' && hp > 0 && survivingHp === 0 && packet.actionSeq === owner.expansion.chainCastSeq && packet.delivery === 'ability-direct') owner.expansion.chainKills++;
  }
  if (target.expansion) target.expansion.damageTaken += hp;
  if (owner && hp + absorbed > 0 && packet.source.definitionId !== 'automata' && packet.source.definitionId !== 'fractured-crystals') {
    const m = owner.mechanics?.find(m => m.mechanic === 'automata');
    if (m) {
      const state = expansion(owner); state.crystals++; state.crystalDamage += hp + absorbed;
      if (state.crystals === m.values.crystals) {
        const next = enemies(owner, ctx.units).find(u => u.id === owner.targetId) ?? byDistance(owner, enemies(owner, ctx.units))[0];
        if (next) {
          const raw=m.values.damage + Math.floor(state.crystalDamage * m.values.conversionBps / 10000);
          task(owner, 'g2Blast', ctx.tick + 1, next.id, raw, packet.actionSeq, 0, 1, m.source);
          batch2AutomataBlast(ctx,owner,raw,packet.actionSeq);
        }
        state.crystals = 0; state.crystalDamage = 0;
      }
    }
  }
  if (champion(target) === 'blitzcrank' && survivingHp > 0 && hp + absorbed > 0 && packet.delivery !== 'attack-extra') {
    const state = expansion(target), cd = Math.round(variable(target, 'PassiveCooldownSeconds') * 20);
    if (state.lastRetaliationTick === 0 || ctx.tick >= state.lastRetaliationTick + cd) {
      const victim = enemies(target, ctx.units).find(u => u.id === target.targetId) ?? byDistance(target, enemies(target, ctx.units))[0];
      if (victim) task(target, 'g2Retaliation', ctx.tick + 1, victim.id, Math.floor((hp + absorbed) * variable(target, 'PassiveDamagePercent')), packet.actionSeq);
      state.lastRetaliationTick = ctx.tick;
    }
  }
  // Chain-derived packets never recursively share again. Damage is distributed next tick.
  if (hp + absorbed > 0 && packet.delivery !== 'attack-extra') for (const caster of ctx.units.filter(u => u.alive && champion(u) === 'leblanc' && (u.expansion?.chainUntilTick ?? 0) > ctx.tick && u.expansion!.chainTargets.includes(target.id))) {
    const others = caster.expansion!.chainTargets.filter(id => id !== target.id && ctx.units.some(u => u.id === id && u.alive));
    const total = Math.floor((hp + absorbed) * variable(caster, 'DamageShare'));
    others.forEach((id, n) => task(caster, 'g2Retaliation', ctx.tick + 1, id, Math.floor(total / others.length) + (n < total % others.length ? 1 : 0), packet.actionSeq, n, others.length));
  }
}

export function executeV20Powder(ctx:AbilityContext,u:S13Unit,t:CombatTask):void {
  ctx.events.push({type:'abilityMarker',tick:ctx.tick,unitId:u.id,marker:'powder-monkey-arrived',cell:{...t.cell!},arrivalTick:ctx.tick});
  for(const victim of areaEnemies(u,ctx.units).filter(v=>hexDistance(t.cell!,v.cell)<=2)){
    hit(ctx,u,victim,Math.floor(t.amount*Math.max(0,10000-t.total*hexDistance(t.cell!,victim.cell))/10000),t.actionSeq,10000,'magic',true,t.source);
    ignite(ctx,u,victim,t.ordinal,t.actionSeq);
  }
  detonateMenaces(ctx,u,t.actionSeq,t.cell!);
}
/** Announces the hop after landing t (its next g2Landing of the same cast), for the renderer only. */
function announceNextHop(ctx: AbilityContext, unit: S13Unit, t: CombatTask): void {
  const next = unit.tasks.find(x => x.kind === 'g2Landing' && x.actionSeq === t.actionSeq && x.ordinal === t.ordinal + 1 && x.source.definitionId === t.source.definitionId);
  const here = ctx.units.find(u => u.id === t.targetId);
  if (!next || !next.targetId) return;
  ctx.events.push({ type: 'abilityProjectileLaunched', tick: ctx.tick, sourceId: unit.id, targetId: next.targetId, arrivalTick: next.executeAtTick,
    skill: champion(unit) === 'nami' ? 'nami-wave' : 'zoe-star', ordinal: next.ordinal, actionSeq: next.actionSeq, count: next.total,
    ...(here ? { fromCell: { col: here.cell.col, row: here.cell.row } } : {}) });
}
