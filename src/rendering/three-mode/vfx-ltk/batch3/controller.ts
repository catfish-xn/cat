import type { Object3D } from 'three';
import type { BoardFrame } from '../../../board-feed';
import type { DisplayCombatEvent } from '../../../../presentation/combat-display';
import type { ModelLease } from '../../../../rendering3d';
import type { createLtkRuntime, VfxUnit } from '../runtime';
import { isBatch3 } from './index';
import { silco as silcoTimelines } from './silco';
import { createSummonProxies } from './proxies';
import { SionAnimation } from './sion';
import type { ActionOutput } from '../../../../rendering3d/animation-state';
export interface Batch3Unit extends VfxUnit { definitionId: string; form: 'front' | 'back'; starLevel: number; team: string }
type Runtime = ReturnType<typeof createLtkRuntime>;
/** Public combat tick, used only to see whether a caught-up drawing is still inside its display life. */
const TICK_SECONDS = 0.05;
const SWAIN_TAIL_SECONDS = 1.25;
/**
 * Seconds after Silco's cast his monstrosities come out: when his jar's hit plays (his timeline's hit cue), not on the cast
 * while the jar is still flying (12-05). Display only: the rules keep no spawn moment for them.
 */
export const SILCO_MINIONS_AFTER = silcoTimelines.silco!.find(cue => cue.system === '2276fa35')!.delay;
/**
 * They come out where the jar broke, already beside the struck enemy (never walking over from Silco), and grow to full size in
 * this many seconds: a display value of our own (12-05), not original data.
 */
export const SILCO_MINION_GROW = 0.15;
/** Effect keys are public nine-field tuples; use their source identity, never
 * interpret another caster's item/ally shield as this champion's ability. */
export function ownAbilityShield(key: string, target: string): boolean {
  try { const t: unknown = JSON.parse(key); return Array.isArray(t) && t.length === 9 && t[1] === target && t[2] === 'ability' && t[7] === target; }
  catch { return false; }
}
/** PacketOrigin fields. A missing tag is an old replay and is not this batch's ability. */
const ABILITY_DELIVERY = new Set(['ability-direct', 'ability-periodic']);
export function isAbilityPacket(event: { sourceKind?: unknown; definitionId?: unknown; delivery?: unknown }): boolean {
  return event.sourceKind === 'ability' && typeof event.definitionId === 'string' && event.definitionId.length > 0
    && typeof event.delivery === 'string' && ABILITY_DELIVERY.has(event.delivery);
}
function packetOrigin(event: DisplayCombatEvent): { sourceKind?: unknown; definitionId?: unknown; delivery?: unknown } {
  if (event.type !== 'packetDamage') return {};
  const tagged = event as { sourceKind?: unknown; definitionId?: unknown; delivery?: unknown };
  return { sourceKind: tagged.sourceKind, definitionId: tagged.definitionId, delivery: tagged.delivery };
}
function shareOrigin(share: { sourceKind?: unknown; definitionId?: unknown; delivery?: unknown }) {
  return { sourceKind: share.sourceKind, definitionId: share.definitionId, delivery: share.delivery };
}
interface PendingSummon {
  key: string; owner: string; tick: number; duration: number; presented: boolean;
  /** Seconds after `tick` before it shows (by public ticks, or by the drawing clock since it was armed live). */
  delay?: number; armedAt?: number;
  ids: string[]; groups: string[];
  run: (remaining: number) => { ids: string[]; groups: string[] };
}
/** Only consumes published facts. Timers limit drawings; they never resolve gameplay. */
export function createBatch3Vfx(runtime: Runtime, scene: Object3D, find: (id: string) => Batch3Unit | undefined,
  options: { load?: (id: string) => Promise<ModelLease>; reduced?: () => boolean } = {}) {
  const proxies = createSummonProxies(scene, find, options.load);
  const loops = new Map<string, { owner: string; source: string; champion: string; variant: string; next: number }>();
  const shields = new Map<string, Set<string>>(), unbound = new Set<string>(), last = new Map<string, number>();
  const cohorts = new Map<string, { ids: string[]; index: number; castTick: number }[]>();
  const reviving = new Set<string>();
  const poses = new Map<string, SionAnimation>();
  const ended = new Map<string, number>();
  const blasts = new Map<string, number>();
  const summons = new Map<string, PendingSummon>();
  const ascension = new Map<string, { lastTick: number }>();
  const channels = new Set<string>();
  let clock = 0, latestTick = 0;
  const allowed = () => !options.reduced?.();
  const play = (id: string, variant: string, targets: readonly string[] = [], group?: string) => {
    const unit = find(id); return !!unit && allowed() && runtime.playVariant(unit.definitionId, variant, id, targets, group);
  };
  const stop = (key: string) => { runtime.stopGroup(key); loops.delete(key); };
  const loop = (id: string, variant: string) => {
    const unit = find(id); if (!unit || !allowed()) return;
    const key = `${id}:${variant}`; if (loops.has(key)) return;
    loops.set(key, { owner: id, source: id, champion: unit.definitionId, variant, next: clock });
  };
  const dropSummon = (rec: PendingSummon) => {
    proxies.drop(rec.ids);
    for (const group of rec.groups) stop(group);
    summons.delete(rec.key);
  };
  const stopUnit = (id: string) => {
    for (const rec of [...summons.values()]) if (rec.owner === id) dropSummon(rec);
    for (const [key, held] of loops) if (held.owner === id) stop(key);
    shields.delete(id); last.delete(id); ended.delete(id); blasts.delete(id); cohorts.delete(id); reviving.delete(id);
    ascension.delete(id); channels.delete(id); proxies.stopUnit(id);
  };
  const sionPose = (id: string) => { let pose = poses.get(id); if (!pose) poses.set(id, pose = new SionAnimation()); return pose; };
  /** Persistent drawings wait out a catch-up batch. `skip` holds a summon armed by the
   * event being applied, so a non-current cast is not shown before the batch's latest tick is known. */
  const settle = (skip: ReadonlySet<string>) => {
    for (const rec of [...summons.values()]) {
      if (skip.has(rec.key)) continue;
      const age = Math.max(0, (latestTick - rec.tick) * TICK_SECONDS);
      if (age >= rec.duration) { dropSummon(rec); continue; }
      if (rec.presented || !allowed()) continue;
      if (rec.delay && age < rec.delay && clock - (rec.armedAt ?? clock) < rec.delay) continue;
      rec.presented = true;
      const spawned = rec.run(rec.duration - age);
      rec.ids = spawned.ids; rec.groups = spawned.groups;
    }
    for (const [id, held] of [...ascension]) {
      const age = Math.max(0, (latestTick - held.lastTick) * TICK_SECONDS);
      const key = `${id}:swain-ascension`;
      if (age > SWAIN_TAIL_SECONDS) {
        if (loops.has(key)) stop(key);
        ascension.delete(id); last.delete(id); continue;
      }
      if (!loops.has(key)) {
        loop(id, 'swain-ascension');
        if (loops.has(key)) last.set(id, clock - age);
      }
    }
    for (const id of channels) if (!loops.has(`${id}:illaoi-channel`)) loop(id, 'illaoi-channel');
  };
  const noteTick = (tick: unknown) => { if (typeof tick === 'number' && tick > latestTick) latestTick = tick; };
  return {
    find: proxies.find,
    animation(id: string, output: ActionOutput): ActionOutput { return find(id)?.definitionId === 'g23-sion' ? sionPose(id).map(output, clock) : output; },
    cast(id: string, targets: readonly string[]): boolean | undefined {
      const unit = find(id); if (!unit || !isBatch3(unit.definitionId)) return undefined;
      if (unit.definitionId === 'elise' || unit.definitionId === 'swain') return play(id, `${unit.definitionId}-${unit.form}`, targets);
      // Rell's receipt starts with its own shield. Offensive hits use only the
      // actual enemy recipients, while the shield is driven independently below.
      const enemies = targets.filter(t => find(t)?.team !== unit.team && find(t)?.alive);
      // A cast that kills every enemy it hits in its own tick leaves none alive here: it still plays as Rell's cast, its
      // hits where those enemies fell (the runtime places a dead target's hits at its place, or drops a gone one's), and is
      // never handed back to the host, whose fallback drew a placeholder ring under her (agy C62, 11-16). A cast that names
      // no enemy at all is handled the same way: her cast plays on its own, never the host's placeholder.
      if (unit.definitionId === 'rell') {
        if (enemies.length) return play(id, 'rell', enemies);
        play(id, 'rell', targets.filter(t => t !== id && find(t) !== undefined && find(t)?.team !== unit.team));
        return true;
      }
      return play(id, unit.definitionId, targets);
    },
    event(event: DisplayCombatEvent, current: boolean) {
      noteTick('tick' in event ? event.tick : undefined);
      if (event.type === 'cast') {
        const unit = find(event.sourceId);
        if (unit?.definitionId === 'swain' && unit.form === 'front') {
          const tick = typeof event.tick === 'number' ? event.tick : latestTick;
          const held = ascension.get(event.sourceId) ?? { lastTick: tick };
          held.lastTick = tick; ascension.set(event.sourceId, held);
        }
      } else if (event.type === 'heal') {
        for (const share of event.shares) {
          if (share.sourceId !== event.targetId || find(share.sourceId)?.definitionId !== 'swain' || !ascension.has(share.sourceId) || !isAbilityPacket(shareOrigin(share))) continue;
          const held = ascension.get(share.sourceId)!;
          if (typeof event.tick === 'number') held.lastTick = event.tick;
          if (loops.has(`${share.sourceId}:swain-ascension`)) last.set(share.sourceId, clock);
        }
      } else if (event.type === 'packetDamage') {
        const source = find(event.sourceId);
        if (source?.definitionId === 'swain' && source.form === 'front' && event.damageType === 'magic'
          && isAbilityPacket(packetOrigin(event)) && ascension.has(event.sourceId)) {
          const held = ascension.get(event.sourceId)!;
          if (typeof event.tick === 'number') held.lastTick = event.tick;
          if (loops.has(`${event.sourceId}:swain-ascension`)) last.set(event.sourceId, clock);
        }
      }
      // Facts first, then release summons armed by earlier catch-up events. A cast in
      // this event is settled afterwards so its latest tick is the one just recorded.
      settle(new Set());
      const fresh = new Set<string>();
      const handle = () => {
        if (event.type === 'death' || event.type === 'unitRemoved' || event.type === 'unitLeft') { stopUnit(event.unitId); return; }
        if (event.type === 'bindingChanged') {
          if (find(event.unitId)?.definitionId === 'g23-sion') sionPose(event.unitId).bind(event.bound, clock, current);
          if (event.bound) unbound.delete(event.unitId); else unbound.add(event.unitId);
          stop(`${event.unitId}:g23-sion-bound`);
          if (current && !event.bound) play(event.unitId, 'g23-sion-unbind');
        }
        if (event.type === 'unitRevived' && find(event.unitId)?.definitionId === 'g23-sion') { sionPose(event.unitId).revive(); if (current) reviving.add(event.unitId); }
        if (event.type === 'shieldLayerChanged') {
          const unit = find(event.targetId);
          if (unit && ['rell', 'loris', 'g23-sion'].includes(unit.definitionId) && ownAbilityShield(event.key, event.targetId)) {
            let keys = shields.get(event.targetId); if (!keys) shields.set(event.targetId, keys = new Set());
            if (event.remaining > 0 && ['granted', 'absorbed', 'decayed'].includes(event.reason)) keys.add(event.key); else keys.delete(event.key);
            if (keys.size && current) loop(event.targetId, `${unit.definitionId}-shield`);
            else if (!keys.size) stop(`${event.targetId}:${unit.definitionId}-shield`);
          }
        }
        if (event.type === 'cast') {
          const unit = find(event.sourceId); if (!unit || !isBatch3(unit.definitionId)) return;
          if (unit.definitionId === 'illaoi') channels.add(event.sourceId);
          if (unit.definitionId === 'silco') {
            const key = `${event.sourceId}:${event.tick}:${event.actionSeq ?? 0}:silco`;
            if (!summons.has(key)) {
              if (!current) fresh.add(key);
              const count = unit.starLevel >= 3 ? 8 : 4, target = event.targetIds[0], owner = event.sourceId, castTick = event.tick;
              summons.set(key, { key, owner, tick: castTick, duration: 12, delay: SILCO_MINIONS_AFTER, armedAt: clock, presented: false, ids: [], groups: [], run: remaining => {
                const ids = proxies.spawn(owner, 'v20-silco-minion', count, remaining, target, { atTarget: true, grow: SILCO_MINION_GROW });
                const groups: string[] = [];
                if (ids[0]) {
                  const group = `${ids[0]}:silco-minion`;
                  loops.set(group, { owner, source: ids[0], champion: 'silco', variant: 'silco-minion', next: clock });
                  groups.push(group);
                }
                const held = cohorts.get(owner) ?? []; held.push({ ids, index: 0, castTick }); cohorts.set(owner, held);
                return { ids, groups };
              } });
            }
          }
          if (unit.definitionId === 'elise' && unit.form === 'back') {
            const key = `${event.sourceId}:${event.tick}:${event.actionSeq ?? 0}:elise`;
            if (!summons.has(key)) {
              if (!current) fresh.add(key);
              const targets = [...new Set(event.targetIds)].slice(0, 8), owner = event.sourceId;
              summons.set(key, { key, owner, tick: event.tick, duration: 0.6, presented: false, ids: [], groups: [], run: remaining => {
                const ids: string[] = [], groups: string[] = [];
                for (const target of targets) for (const id of proxies.spawn(owner, 'vfx-elise-spider', 1, remaining, target)) {
                  const group = `${id}:elise-spider`;
                  runtime.playVariant('elise', 'elise-spider', id, [], group);
                  ids.push(id); groups.push(group);
                }
                return { ids, groups };
              } });
            }
          }
        }
        // Swain's burst (swain-pulse, every layer of it) on himself when a takedown extends his ascension (the rules'
        // swainAscensionExtended, Fable 11-20); his drains draw none of their own, only their numbers.
        if (event.type === 'swainAscensionExtended' && current && allowed() && find(event.unitId)?.definitionId === 'swain') {
          play(event.unitId, 'swain-pulse', [event.unitId]);
        }
        if (event.type === 'packetDamage' && current) {
          const source = find(event.sourceId); if (!source || !allowed()) return;
          const ability = isAbilityPacket(packetOrigin(event));
          if (source.definitionId === 'illaoi' && ability) {
            if (event.damageType === 'true' && loops.has(`${event.sourceId}:illaoi-channel`)) play(event.sourceId, 'illaoi-drain', [event.targetId]);
            else if (event.damageType === 'magic' && ended.get(event.sourceId) === event.tick) play(event.sourceId, 'illaoi-slam', [event.targetId]);
          }
          // Swain's drains draw nothing of their own (Fable 11-20: the original shows no flash or ring between them).
          // Loris's only magic ability damage is the shield-end blast. It lands whether the shield ran out or broke early
          // (11-06: keyed to the 'expired' tick it never showed in the field). One shockwave per blast, at its first recipient.
          if (source.definitionId === 'loris' && event.damageType === 'magic' && ability && blasts.get(event.sourceId) !== event.tick) {
            blasts.set(event.sourceId, event.tick); play(event.sourceId, 'loris-retaliation', [event.targetId]);
          }
          if (source.definitionId === 'silco' && event.damageType === 'magic' && ability) {
            const held = cohorts.get(event.sourceId)?.find(c => c.castTick < event.tick && c.ids.some(id => proxies.find(id)));
            if (held?.ids.length) { const id = held.ids[held.index++ % held.ids.length]; proxies.attack(id, event.targetId); }
          }
        }
        if (event.type === 'statusChanged' && event.kind === 'damage-reduction' && !['applied', 'refreshed'].includes(event.reason) && find(event.targetId)?.definitionId === 'illaoi') {
          channels.delete(event.targetId); ended.set(event.targetId, event.tick); stop(`${event.targetId}:illaoi-channel`);
        }
      };
      handle();
      settle(fresh);
    },
    frame(frame: BoardFrame) {
      if (!frame.fighting) return;
      for (const piece of frame.pieces) {
        if (!piece.alive || !piece.visible) { stopUnit(piece.id); continue; }
        if (piece.definitionId === 'g23-sion' && !unbound.has(piece.id)) loop(piece.id, 'g23-sion-bound');
        if (shields.get(piece.id)?.size) loop(piece.id, `${piece.definitionId}-shield`);
        if (reviving.has(piece.id) && play(piece.id, 'g23-sion-revive')) reviving.delete(piece.id);
        if (piece.meters?.shield === 0 && ['rell', 'loris', 'g23-sion'].includes(piece.definitionId)) { shields.delete(piece.id); stop(`${piece.id}:${piece.definitionId}-shield`); }
      }
      for (const held of loops.values()) if (!frame.pieces.some(p => p.id === held.owner && p.alive && p.visible)) stopUnit(held.owner);
      settle(new Set());
      for (const held of [...loops.values()]) if (!frame.pieces.some(p => p.id === held.owner && p.alive && p.visible)) stopUnit(held.owner);
    },
    update(seconds: number) {
      if (!Number.isFinite(seconds) || seconds < 0) return; clock += seconds;
      settle(new Set());
      if (!allowed()) proxies.clear(); else proxies.update(seconds);
      for (const [key, held] of loops) {
        if (!allowed() || !find(held.owner)?.alive || (held.source !== held.owner && !proxies.find(held.source))) { stop(key); continue; }
        // The public replay omits Swain's ascension deadline. Actual drain/heal
        // pulses keep it alive, including takedown extensions, with a short tail.
        if (held.variant === 'swain-ascension' && clock - (last.get(held.owner) ?? -Infinity) > SWAIN_TAIL_SECONDS) {
          ascension.delete(held.owner); stop(key); continue;
        }
        if (clock >= held.next) {
          if (runtime.playVariant(held.champion, held.variant, held.source, [], key)) held.next = clock + 9;
          else held.next = clock + .2;
        }
      }
    },
    clear() {
      for (const rec of [...summons.values()]) dropSummon(rec);
      for (const key of loops.keys()) stop(key);
      proxies.clear(); shields.clear(); unbound.clear(); last.clear(); ended.clear(); blasts.clear(); cohorts.clear(); reviving.clear(); poses.clear();
      ascension.clear(); channels.clear();
      // A new combat's ticks start again from 0: the last combat's latest tick would make every early fact look long past
      // (Swain's ascension dropped at once, Silco's and Elise's summons never shown in any combat after the first).
      latestTick = 0;
    },
    get proxyCount() { return proxies.count; },
  };
}
export function batch3ModelId(id: string, form: 'front' | 'back'): string { return id === 'elise' && form === 'front' ? 'vfx-elise-front' : id; }
