import type { CombatOrigin } from '../simulation/combat-types';
import type { LedgerCombatEvent } from '../simulation/combat-types';
import { UNIT_DEFINITIONS } from '../simulation/units';
import { ITEM_DEFINITIONS } from '../simulation/content/g2-3-item-registry';
import { TRAIT_DEFINITIONS } from '../simulation/content/traits';
import { AUGMENT_DEFINITIONS } from '../simulation/content/augments';
import { augmentDisplayName } from '../presentation/augment-display';
import { anomalyDisplayName, itemDisplayName } from '../presentation/g23-display';
import { traitDisplayName } from '../presentation/hero-identity';
import { ANOMALY_DEFINITIONS } from '../simulation/content/anomalies';
import { displayUnitName } from './display-names';
import { m8EventText, STATUS_KIND_NAMES } from '../presentation/combat-status';
import type { DisplayCombatEvent } from '../presentation/combat-display';

export type UnitNameLookup = (id: string | null) => string;
const unnamed: UnitNameLookup = id => id ? '单位' : '无';
const SOURCES: Readonly<Record<CombatOrigin['sourceKind'], string>> = { attack:'普攻', ability:'技能', item:'装备', trait:'羁绊', augment:'强化', anomaly:'异常', enemyGrowth:'敌方成长' };
/** Presentation only; the owning view resolves historical unit names without exposing IDs. */
export function originLabel(source: CombatOrigin, lookup?: UnitNameLookup): string {
  const catalog = source.sourceKind === 'item' ? ITEM_DEFINITIONS : source.sourceKind === 'trait' ? TRAIT_DEFINITIONS
    : source.sourceKind === 'augment' ? AUGMENT_DEFINITIONS : source.sourceKind === 'anomaly' ? ANOMALY_DEFINITIONS : UNIT_DEFINITIONS;
  // Champion attack/ability ids are not catalog keys; the owner's name already identifies them.
  const label = UNIT_DEFINITIONS[source.definitionId] ? displayUnitName(source.definitionId) : (!catalog[source.definitionId] ? undefined
    : source.sourceKind === 'augment' ? augmentDisplayName(source.definitionId) : source.sourceKind === 'item' ? itemDisplayName(source.definitionId)
    : source.sourceKind === 'trait' ? traitDisplayName(source.definitionId) : source.sourceKind === 'anomaly' ? anomalyDisplayName(source.definitionId) : catalog[source.definitionId].name)
    ?? (['attack', 'ability', 'enemyGrowth'].includes(source.sourceKind) && lookup ? '' : '效果');
  // M8 Source carries the parent instance for temporary child items; the plain origin has none.
  const parent = (source as CombatOrigin & { readonly parentItemInstanceId?: string | null }).parentItemInstanceId;
  return `${lookup ? `${lookup(source.ownerId)} · ` : ''}${SOURCES[source.sourceKind]}${label ? ` · ${label}` : ''}${parent ? ' · 临时子件' : ''}`;
}
/** Read event facts only: never reconstruct damage or trigger rules from unit HP. */
export function combatEventText(event: LedgerCombatEvent, name: UnitNameLookup = unnamed): string | null {
  const prefix = `第 ${event.tick} 刻`, source = (origin: CombatOrigin) => originLabel(origin, name);
  switch (event.type) {
    case 'targetChanged': return `${prefix} ${name(event.unitId)} 目标 ${name(event.before)} → ${name(event.after)}`;
    case 'kill': return `${prefix} ${source(event.source)} 击败 ${name(event.unitId)}`;
    case 'unitRevived': return `${prefix} ${source(event.source)} 复活 ${name(event.unitId)}（生命 ${event.hp}）`;
    case 'growth': return event.amountBps === 0 ? null : `${prefix} ${name(event.unitId)} 永久攻击力 +${event.amountBps / 100}%（累计 ${event.totalBps / 100}%）`; // a zero-amount growth (Tristana's carried total at the start) is not a log line
    case 'packetDamage': case 'heal': case 'shieldLayerChanged': case 'statusChanged': case 'activityChanged': case 'statChanged': case 'maxHpChanged': case 'cast': {
      const text = m8EventText(event, name, source); return text && `${prefix} ${text}`;
    }
    default: return null;
  }
}
/** Online (C6) log line for a §14.2 wire event: the facts it carries, without provenance it does not carry. */
export function viewEventLine(event: DisplayCombatEvent, name: UnitNameLookup = unnamed): string | null {
  if (event.type === 'unitUpdated' || event.type === 'unitEntered' || event.type === 'unitLeft') return null;
  const prefix = `第 ${event.tick} 刻`;
  switch (event.type) {
    case 'targetChanged': return `${prefix} ${name(event.unitId)} 目标 ${name(event.before)} → ${name(event.after)}`;
    case 'kill': return `${prefix} ${name(event.sourceId)} 击败 ${name(event.unitId)}`;
    case 'unitRevived': return `${prefix} ${name(event.sourceId)} 复活 ${name(event.unitId)}（生命 ${event.hp}）`;
    case 'growth': return event.amountBps === 0 ? null : `${prefix} ${name(event.unitId)} 永久攻击力 +${event.amountBps / 100}%（累计 ${event.totalBps / 100}%）`; // a zero-amount growth (Tristana's carried total at the start) is not a log line
    case 'packetDamage': return `${prefix} ${name(event.sourceId)} → ${name(event.targetId)}：${DAMAGE[event.damageType]}实际生命伤害 ${event.hpDamage}，护盾吸收 ${event.absorbed}${event.critical ? ' · 暴击' : ''}`;
    case 'heal': return `${prefix} ${name(event.targetId)} 恢复生命 ${event.actual}`;
    case 'cast': return `${prefix} ${name(event.sourceId)} 施放技能`;
    case 'shieldLayerChanged': return event.reason === 'granted' ? `${prefix} ${name(event.targetId)} 获得护盾 ${event.remaining}` : null;
    case 'statusChanged': return `${prefix} ${name(event.targetId)} ${STATUS_KIND_NAMES[event.kind]}${event.reason === 'applied' ? '生效' : event.reason === 'refreshed' ? '刷新' : '结束'}`;
    case 'maxHpChanged': return `${prefix} ${name(event.unitId)} 最大生命 ${event.beforeMax} → ${event.afterMax}`;
    default: return null;
  }
}
const DAMAGE = { physical: '物理', magic: '魔法', true: '真实' } as const;
