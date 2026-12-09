import { jayceForgeSource } from './sustain-stops';
import type { DisplayCombatEvent } from '../../../presentation/combat-display';
import type { BoardFrame } from '../../board-feed';
import type { LtkPlayOptions } from './runtime';
import type { TimelineVariant, WorldPoint } from './timeline';
import { CUE_RULE_STOPS, VI_HAND_TRAIL, VIKTOR_FIELD_OWN_SECONDS, VIKTOR_FIELD_SYSTEMS, VIOLET_JABS } from './cue-overrides';
import { JAYCE_RING_GATE, JAYCE_RING_SKILL, jayceCrystalLandTick, jayceSkill, jayceTogetherBlastTick } from './champions/jayce';
import { JAYCE_RING_STAR, jayceRingPlan } from './jayce-ring';
import { JINX_ROCKET_DRAWN, JINX_ROCKET_FACING, JINX_ROCKET_LAUNCH_TICKS, jinxRocketTimes } from './champions/jinx';
import { SEVIKA_SLOT_SECONDS, sevikaSkill, sevikaSlotSkills } from './champions/sevika';
import { melSkill } from './champions/mel';
/** The rules' marker of Sevika's thrown punch: it names the tick her fist lands (arrivalTick). */
const SEVIKA_PUNCH_THROWN = 'sevika-punch-thrown';

interface Unit { definitionId: string; form: 'front' | 'back'; starLevel: number; alive: boolean; disposed?: boolean; team?: 'player' | 'enemy'; root?: { readonly position: { readonly x: number; readonly y: number; readonly z: number } } }
type Cast = Extract<DisplayCombatEvent, { type: 'cast' }>;
type Outcome = Extract<DisplayCombatEvent, { type: 'castOutcome' }>;
interface Host {
  unit(id: string): Unit | undefined;
  board(): Pick<BoardFrame, 'columns' | 'rows' | 'hexRadius' | 'origin'> | null;
  play(champion: string, source: string, targets: readonly string[], action: 'cast' | 'attack' | 'passive', context: LtkPlayOptions): boolean;
  /** Ends the source's runs of these systems (cue-overrides.ts CUE_RULE_STOPS); absent where nothing runs them. */
  stopSystems?(source: string, systems: readonly string[]): void;
  /** Lets this unit's runs of these systems run out on screen now (runtime.ts letGoSystems). */
  letGoSystems?(source: string, systems: readonly string[]): void;
  /**
   * Turns the unit (smoothly, as any turn) to look at a board point for at most `seconds`, or back to its target with null;
   * with `afterSeconds`, it keeps looking at its target that long first (the `seconds` count from now); with `turnSeconds`, the
   * turn to the point takes that long instead of the usual. Absent where nothing draws units turning.
   */
  facePoint?(unitId: string, point: WorldPoint | null, seconds: number, afterSeconds?: number, turnSeconds?: number): void;
}
export function batch2BoardPoint(frame: ReturnType<Host['board']>): WorldPoint | undefined {
  if (!frame) return;
  return batch2CellPoint(frame, { row: Math.floor((frame.rows - 1) / 2), col: Math.floor((frame.columns - 1) / 2) });
}
/** A board cell's centre on the ground, as the board lays pieces out (odd rows half a cell right). */
/**
 * The cells of the crystals the rules threw on a Jayce cast, in crystal order (jayceCrystal 'thrown' among the cast's own
 * events): one a crystal, or none when the rules did not announce them all (no ring is better than a part of one).
 */
export function jayceThrown(events: readonly DisplayCombatEvent[], source: string): { row: number; col: number }[] {
  const thrown = events.flatMap(event => event.type === 'jayceCrystal' && (event.phase as string) === 'thrown' && event.unitId === source ? [event] : []);
  const count = thrown[0]?.count ?? 0, cells: { row: number; col: number }[] = [];
  for (const event of thrown) if (event.count === count && event.crystal >= 0 && event.crystal < count) cells[event.crystal] = { row: event.cell.row, col: event.cell.col };
  return count > 0 && thrown.length === count && Array.from({ length: count }, (_, k) => k).every(k => cells[k]) ? cells : [];
}

export function batch2CellPoint(frame: ReturnType<Host['board']>, cell: { readonly row: number; readonly col: number }): WorldPoint | undefined {
  if (!frame) return;
  return [frame.origin.x + Math.sqrt(3) * frame.hexRadius * (cell.col + (cell.row % 2) / 2), 0, frame.origin.y + frame.hexRadius * 1.5 * cell.row];
}
type Cell = { readonly row: number; readonly col: number };
/** The board's centre cell (the rules' rocket landing before they name a cell). */
const boardCentre = (frame: ReturnType<Host['board']>): Cell | undefined => frame ? { row: Math.floor((frame.rows - 1) / 2), col: Math.floor((frame.columns - 1) / 2) } : undefined;
/**
 * Where a Jinx's Death Rocket explodes, before the rules name the cell at its launch: the board's centre cell on her enemies'
 * side, the centre for a player-side Jinx and its mirror (columns-1-col, rows-1-row) for an enemy-side one. A copy of the
 * rules' jinxRocketEpicenter (ability-projectile.ts), which the renderer does not import; tests pin the two together.
 */
export function jinxRocketCell(frame: ReturnType<Host['board']>, team: 'player' | 'enemy' = 'player'): Cell | undefined {
  const centre = boardCentre(frame);
  if (!frame || !centre || team === 'player') return centre;
  return { row: frame.rows - 1 - centre.row, col: frame.columns - 1 - centre.col };
}
/** Hex steps between two cells of the board (odd rows half a cell right). */
function hexCells(a: Cell, b: Cell): number {
  const cube = (c: Cell) => { const x = c.col - (c.row - (c.row & 1)) / 2, z = c.row; return [x, z, -x - z]; };
  const [p, q] = [cube(a), cube(b)];
  return Math.max(Math.abs(p[0]! - q[0]!), Math.abs(p[1]! - q[1]!), Math.abs(p[2]! - q[2]!));
}
/**
 * The rules' marker naming where Jinx's Death Rocket explodes: on its launch tick, the cell and the landing tick. It comes
 * with the rules change that adds it (same name and fields); until then no event carries it, and the rocket lands at the
 * board's centre, where the rules explode it today.
 */
export const JINX_ROCKET_EPICENTER = 'jinx-rocket-epicenter';
/** No target search, RNG or rule calculation: branches and recipients come from display receipts. */
export function createBatch2VfxBridge(host: Host) {
  const outcomes = new Map<string, Outcome>();
  const consequences = new Map<string, readonly DisplayCombatEvent[]>();
  const storms = new Map<string, { tick: number; targets: readonly string[]; star: number }>();
  const attacks = new Set<string>();
  // Mel's casts by caster, then action: whether it is her third cast (its own bolts, hits and explosion), and the targets a
  // bolt of it has landed on (a plain cast's hit plays once per target, on its first bolt). Her latest two casts are kept,
  // enough for bolts still flying from one cast when the next begins.
  const melCasts = new Map<string, Map<number, { third: boolean; struck: Set<string> }>>();
  // Mel casters whose cast has begun and whose bolts have not left yet: their next movement is that cast's dash landing.
  // The value: that cast is her third, which has no dash (the rules move her on her plain casts only).
  const melDashing = new Map<string, boolean>();
  // Attackers whose shot the rules launched in this batch (attackLaunched): Gangplank's ranged shot is drawn from those events.
  const launchers = new Set<string>();
  // Vi casters' grabbed target (the cast's first target), for her slam; and the tick each slam was drawn on (one per tick).
  const viTargets = new Map<string, string>();
  const viSlamTicks = new Map<string, number>();
  // Violet casters: the packets of their latest cast seen so far (its first VIOLET_JABS damage packets are its jabs, the next
  // its uppercut).
  const violetJabs = new Map<string, number>();
  // Jinx casters' cells at their latest cast (cast.completionCell): where her rocket is drawn leaving from.
  const jinxCells = new Map<string, Cell>();
  // Where each Jinx rocket explodes, by `<jinx>:<landing tick>`: the rules' 'jinx-rocket-epicenter' marker, which comes on its
  // launch tick (read in begin(), so the launch already knows it) and is kept until the rocket lands.
  const rocketCells = new Map<string, Cell>();
  // Sevika's punch: the target of her latest cast, by caster, for the hits her fist's landing plays on.
  const punchTargets = new Map<string, string>();
  // Warwicks whose frenzy runs (the rules' bloodFrenzyChanged), with the frenzied attacks drawn so far: their strikes take turns.
  const frenzied = new Map<string, number>();
  // The timeline variant of the attack being played (Warwick's frenzy strikes); only attack plays carry it.
  let variant: TimelineVariant | undefined;
  // The swing's release timing (AttackRelease) for the attack being played; only attack plays carry it.
  let release: LtkPlayOptions['release'];
  // The rules' landing of the attack being played (LtkPlayOptions.landing); only ranged attack plays carry it.
  let landing: LtkPlayOptions['landing'];
  // The attack being played crits (LtkPlayOptions.crit); only attack plays carry it.
  let crit = false;
  // The rule branch of the cast being played (cast.branch.branch); a branched cue plays only with its own branch.
  let branch: string | undefined;
  const play = (champion: string, source: string, targets: readonly string[], skill: string, action: 'cast' | 'attack' = 'cast', snapshotTargets = false, channelSeconds?: number, boardOnly = false, delay?: number) =>
    host.play(champion, source, targets, action, { skill, board: batch2BoardPoint(host.board()), snapshotTargets, channelSeconds, boardOnly, persistAcrossPhase: skill === 'mel-save', ...(delay ? { delay, cancelWithSource: true } : {}),
      ...(action === 'attack' && release ? { release } : {}), ...(action === 'attack' && landing ? { landing } : {}), ...(action === 'attack' && crit ? { crit } : {}), ...(action === 'attack' && variant ? { variant } : {}), ...(action === 'cast' && branch ? { branch } : {}) });
  const bridge = {
    branch(cast: Cast): string | undefined {
      // The rule's own branch output (cast event `branch`) wins; Sevika's roll still comes from her castOutcome.
      if (cast.branch) return cast.branch.branch;
      const outcome = outcomes.get(`${cast.sourceId}:${cast.actionSeq}`);
      if (!outcome?.castVariant || host.unit(cast.sourceId)?.definitionId !== 'sevika') return;
      return outcome.outcome === 'jackpot' ? 'four' : ({ flamethrower: 'one', punch: 'two', chomp: 'three' } as Record<string,string>)[outcome.castVariant.move];
    },
    begin(events: readonly DisplayCombatEvent[]) {
      outcomes.clear(); consequences.clear(); attacks.clear(); launchers.clear();
      events.forEach((event, at) => {
        if (event.type === 'attackLaunched') launchers.add(event.attackerId);
        if (event.type === 'castOutcome' && event.castVariant) outcomes.set(`${event.unitId}:${event.castVariant.actionSeq}`, event);
        if (event.type === 'attack') attacks.add(`${event.attackerId}:${event.tick}`);
        if (event.type === 'abilityMarker' && (event.marker as string) === JINX_ROCKET_EPICENTER) rocketCells.set(`${event.unitId}:${event.arrivalTick}`, event.cell);
        if (event.type !== 'cast') return;
        let end = at + 1;
        while (end < events.length && events[end].type !== 'cast' && events[end].type !== 'attack') end++;
        consequences.set(`${event.sourceId}:${event.actionSeq}`, events.slice(at + 1, end));
      });
    },
    /** `timing`: the attack's release mapping (LtkPlayOptions.release) when the mixer retimed this swing; `lands`: the rules'
     * landing of a ranged attack (LtkPlayOptions.landing); `critical`: the attack crits (LtkPlayOptions.crit). Casts ignore them. */
    action(action: 'cast' | 'attack', source: string, targets: readonly string[], cast?: Cast, timing?: LtkPlayOptions['release'], lands?: LtkPlayOptions['landing'], critical = false): boolean | undefined {
      release = action === 'attack' ? timing : undefined;
      landing = action === 'attack' ? lands : undefined;
      crit = action === 'attack' && critical;
      branch = action === 'cast' ? cast?.branch?.branch : undefined;
      try { return bridge.dispatch(action, source, targets, cast); } finally { release = undefined; landing = undefined; branch = undefined; crit = false; }
    },
    dispatch(action: 'cast' | 'attack', source: string, targets: readonly string[], cast?: Cast): boolean | undefined {
      const unit = host.unit(source); if (!unit) return;
      const champion = unit.definitionId;
      if (champion === 'sevika') {
        if (action === 'attack') return play(champion, source, targets, 'sevika', action);
        const outcome = cast && outcomes.get(`${source}:${cast.actionSeq}`);
        const skill = outcome?.castVariant && sevikaSkill(outcome.castVariant.move, outcome.outcome);
        if (!skill) return false; // Never guess a random move from the cast count.
        if (targets[0] !== undefined) punchTargets.set(source, targets[0]); else punchTargets.delete(source);
        const channel = outcome!.castVariant!.move === 'flamethrower' ? outcome!.castVariant!.channelTicks : 0;
        // The rolled spell and its mod land when the slot machine stops, as the rules do.
        const handled = play(champion, source, targets, skill, 'cast', false, channel > 0 ? channel * .05 : undefined, false, SEVIKA_SLOT_SECONDS);
        if (handled && ['rocket', 'shield', 'coin'].includes(outcome!.outcome)) play(champion, source, targets, `sevika-${outcome!.outcome}`, 'cast', false, undefined, false, SEVIKA_SLOT_SECONDS);
        // The slot machine is decoration over the cast: a catalogue without it keeps the cast as it was.
        if (handled) for (const slot of sevikaSlotSkills(outcome!.castVariant!.move, outcome!.outcome)) play(champion, source, targets, slot);
        return handled;
      }
      if (champion === 'jayce') {
        // His 3-star back-row cast: the gate ring throws the crystals the rules announced on this cast's tick (jayceCrystal
        // 'thrown', each with the cell it lands on; jayce-ring.ts). Without them or the board his cast plays as at other stars.
        const frame = host.board(), at = host.unit(source)?.root?.position;
        const thrown = action === 'cast' && cast ? jayceThrown(consequences.get(`${source}:${cast.actionSeq}`) ?? [], source) : [];
        const ring = unit.form === 'back' && unit.starLevel >= JAYCE_RING_STAR && frame && thrown.length
          ? jayceRingPlan(frame, thrown.map(cell => batch2CellPoint(frame, cell)!), k => jayceCrystalLandTick(k) * 0.05, at ? [at.x, at.y, at.z] : undefined,
            jayceTogetherBlastTick(thrown.length) * 0.05) : undefined;
        // A new ring lets the last one's gates still standing go as its own first gate opens (at once: jayce-ring.ts), each
        // playing its closing, so no two stand on one spot.
        if (ring) host.letGoSystems?.(source, [JAYCE_RING_GATE]);
        const handled = ring
          ? host.play(champion, source, cast!.targetIds, action, { skill: JAYCE_RING_SKILL, board: batch2BoardPoint(frame), strikePlan: ring })
          : play(champion, source, targets, jayceSkill(unit.form), action);
        if (action === 'cast' && cast) {
          const effects = consequences.get(`${source}:${cast.actionSeq}`) ?? [];
          // The action slice is bounded by the next attack/cast. These are actual
          // beneficial status receipts, not a second nearest-allies selection.
          const recipients = effects.filter(e => e.type === 'statusChanged' && e.kind === 'stat-buff' && (e.reason === 'applied' || e.reason === 'refreshed'))
            .flatMap(e => e.type === 'statusChanged' ? [e.targetId] : []);
          if (unit.form === 'back' && recipients.length) play(champion, jayceForgeSource(source), recipients, 'jayce-forge-back');
        }
        return handled;
      }
      // Gangplank's ranged-form attack: the rules launch and land it (attackLaunched / attackLanded), and event() draws the shot
      // and its hit from those, so the attack itself plays nothing more. An attack the rules settle at once (his melee form) has
      // no launch and plays his own list, as does his cast.
      if (champion === 'gangplank' && action === 'attack' && launchers.has(source)) return true;
      if (champion === 'jinx') return play(champion, source, targets, 'jinx', action);
      if (champion === 'mel') return play(champion, source, targets, melSkill(cast?.branch?.branch), action);
      if (champion === 'warwick') {
        const drawn = action === 'attack' ? frenzied.get(source) : undefined;
        if (drawn !== undefined) { variant = drawn % 2 ? 'empowered-alt' : 'empowered'; frenzied.set(source, drawn + 1); }
        try { return play(champion, source, targets, 'warwick', action); } finally { variant = undefined; }
      }
      if (champion === 'viktor') return play(champion, source, targets, 'viktor', action);
    },
    event(event: DisplayCombatEvent, current: boolean) {
      // Gangplank's ranged shot (CUE_EXTRA_SKILLS gangplank-ranged-flight / -land): it leaves on the rules' launch and flies
      // their own flight, arrivalTick − tick at 50 ms a tick, so it lands on the tick his damage does; the hit plays on a
      // landing that hit. One that lands on a target already gone plays no hit (its damage never comes either).
      if (current && (event.type === 'attackLaunched' || event.type === 'attackLanded') && host.unit(event.attackerId)?.definitionId === 'gangplank') {
        if (event.type === 'attackLaunched' && event.projectile === 'flight')
          host.play('gangplank', event.attackerId, [event.targetId], 'passive', { skill: 'gangplank-ranged-flight', board: batch2BoardPoint(host.board()),
            flightSeconds: Math.max(0, event.arrivalTick - event.tick) * 0.05 });
        if (event.type === 'attackLanded' && event.hit)
          host.play('gangplank', event.attackerId, [event.targetId], 'passive', { skill: 'gangplank-ranged-land', board: batch2BoardPoint(host.board()) });
      }
      // Cassiopeia (rules 'cassiopeia-bolt'): her comet leaves on the rules' launch and flies their flight, arrivalTick − tick
      // at 50 ms a tick; its hit plays on a landing that hit (one whose target died in flight lands on nothing).
      if (current && (event.type === 'abilityProjectileLaunched' || event.type === 'abilityProjectileLanded') && event.skill === 'cassiopeia-bolt') {
        if (event.type === 'abilityProjectileLaunched')
          host.play('cassiopeia', event.sourceId, [event.targetId], 'passive', { skill: 'cassiopeia-bolt', board: batch2BoardPoint(host.board()), flightSeconds: Math.max(0, event.arrivalTick - event.tick) * 0.05 });
        else if (event.hit) host.play('cassiopeia', event.sourceId, [event.targetId], 'passive', { skill: 'cassiopeia-bolt-hit', board: batch2BoardPoint(host.board()) });
      }
      // Catch-up still observes every cast and landing in order, even when its
      // warning/impact is too old to play. State must not depend on action().
      if (event.type === 'cast') {
        const unit = host.unit(event.sourceId);
        if (unit?.definitionId === 'viktor') {
          storms.set(event.sourceId, { tick: event.tick, targets: event.targetIds, star: unit.starLevel });
          // His storm field is drawn by viktorField, which the renderer calls VIKTOR_FIELD_DELAY after the cast.
        }
      }
      if (event.type === 'packetDamage') {
        const storm = storms.get(event.sourceId);
        // Slam is Viktor's own later ability-direct magic (viktor-ability). Deathfire
        // Grasp and other item pulses share the owner, magic type and target, and
        // must not consume the landing. A same-tick attack stays ambiguous.
        const ownStorm = event.damageType === 'magic' && event.sourceKind === 'ability'
          && event.definitionId === 'viktor-ability' && event.delivery === 'ability-direct';
        if (storm && ownStorm && storm.targets.includes(event.targetId)
          && event.tick > storm.tick && !attacks.has(`${event.sourceId}:${event.tick}`)) {
          storms.delete(event.sourceId);
          // The slam lands: the board-wide warning, if still up, goes now.
          host.stopSystems?.(event.sourceId, CUE_RULE_STOPS.viktorSlamLanded.systems);
          if (current) {
            const targets = storm.targets.filter(id => { const unit = host.unit(id); return unit?.alive && !unit.disposed; });
            // Caster death does not drop the board point or surviving target hits.
            play('viktor', event.sourceId, targets, storm.star >= 3 ? 'viktor-slam-3star' : 'viktor-slam', 'cast', false, undefined, !targets.length);
          }
        }
      }
      // Where each Jinx stands when she casts (its completion cell), for her rocket's drawn flight.
      if (event.type === 'cast' && host.unit(event.sourceId)?.definitionId === 'jinx') {
        jinxCells.set(event.sourceId, event.completionCell);
        // Her rocket cast: shortly before the rules launch it she turns to where it will land (the centre cell on her enemies'
        // side, jinxRocketCell, until the rules name the cell at its launch), not to the unit she targets (JINX_ROCKET_FACING).
        const cell = jinxRocketCell(host.board(), host.unit(event.sourceId)?.team), at = cell ? batch2CellPoint(host.board(), cell) : undefined;
        const turnAt = Math.max(0, JINX_ROCKET_LAUNCH_TICKS * 0.05 - JINX_ROCKET_FACING.turnBeforeLaunch);
        // Only on a current event: a replayed old cast (joining or seeking) would turn her to a rocket long since landed.
        if (current && event.branch?.branch === 'rocket' && at) host.facePoint?.(event.sourceId, at, JINX_ROCKET_FACING.holdSeconds, turnAt, JINX_ROCKET_FACING.turnSeconds);
      }
      // Mel (rules 'mel-barrage'): her dash lands, then her bolts leave and land, each reported by the rules; observed in
      // catch-up too, so a later bolt still knows its cast.
      if (event.type === 'cast' && host.unit(event.sourceId)?.definitionId === 'mel') {
        const casts = melCasts.get(event.sourceId) ?? new Map<number, { third: boolean; struck: Set<string> }>();
        casts.set(event.actionSeq, { third: event.branch?.branch === 'third', struck: new Set() });
        for (const seq of [...casts.keys()].slice(0, -2)) casts.delete(seq);
        melCasts.set(event.sourceId, casts); melDashing.set(event.sourceId, event.branch?.branch === 'third');
      }
      const melDash = event.type === 'movement' && melDashing.get(event.unitId) === false;
      if (event.type === 'movement') melDashing.delete(event.unitId);
      // Her plain cast fires several bolts at each target, each its own rule projectile ('mel-bolt', 11-21); her third cast's
      // beams are 'mel-barrage'.
      const melBolt = (event.type === 'abilityProjectileLaunched' || event.type === 'abilityProjectileLanded')
        && (event.skill === 'mel-barrage' || event.skill === 'mel-bolt');
      if (melBolt && event.type === 'abilityProjectileLaunched') melDashing.delete(event.sourceId);
      // A frenzy is observed in catch-up too: an attack drawn later in it is still frenzied.
      if (event.type === 'bloodFrenzyChanged' && host.unit(event.unitId)?.definitionId === 'warwick') {
        if (event.active) { if (!frenzied.has(event.unitId)) frenzied.set(event.unitId, 0); } else frenzied.delete(event.unitId);
      }
      // Each cast of hers starts a fresh slam: a replay that starts over (castcmp's warm pass, a rewind) brings her slam on the
      // same tick again, and must draw it again.
      if (event.type === 'cast' && host.unit(event.sourceId)?.definitionId === 'vi') {
        viSlamTicks.delete(event.sourceId);
        if (event.targetIds[0]) viTargets.set(event.sourceId, event.targetIds[0]);
      }
      // Vi's slam lands (g22ViSlam: her skill's own damage, never on her cast tick): once per tick, observed in catch-up too.
      const viSlam = event.type === 'packetDamage' && event.sourceKind === 'ability' && event.delivery === 'ability-direct' && event.definitionId === 'vi-ability'
        && host.unit(event.sourceId)?.definitionId === 'vi' && viSlamTicks.get(event.sourceId) !== event.tick;
      if (viSlam) viSlamTicks.set(event.sourceId, event.tick);
      // Violet's jabs and uppercut land (combat-g2.ts g2Landing): her cast's first VIOLET_JABS packets, then one more, counted
      // in catch-up too.
      if (event.type === 'cast' && host.unit(event.sourceId)?.definitionId === 'violet') violetJabs.set(event.sourceId, 0);
      const jabs = event.type === 'packetDamage' && event.sourceKind === 'ability' && event.delivery === 'ability-direct'
        && event.definitionId === 'violet-ability' ? violetJabs.get(event.sourceId) : undefined;
      const violetJab = jabs !== undefined && jabs < VIOLET_JABS, violetUppercut = jabs === VIOLET_JABS;
      // After its jabs, the cast's next packet is its uppercut; later ones (another source's hit) draw nothing.
      if (violetJab || violetUppercut) violetJabs.set((event as { sourceId: string }).sourceId, jabs! + 1);
      if (!current) return;
      // Swain's back-row crows (rules 'swain-crow' / 'swain-crow-onward'): each crow flies the rules' flight (arrivalTick − tick,
      // 50 ms a tick) and outlives Swain, as the rules' crow does; an onward crow leaves the cell the rules fly it on from
      // (fromCell: where his target stood, alive or not). Each hit plays as its crow lands on a target still there.
      if ((event.type === 'abilityProjectileLaunched' || event.type === 'abilityProjectileLanded')
        && (event.skill === 'swain-crow' || event.skill === 'swain-crow-onward')) {
        if (event.type === 'abilityProjectileLanded') { if (event.hit) play('swain', event.sourceId, [event.targetId], 'swain-crow-hit', 'cast', true); }
        else {
          const fromCell = event.skill === 'swain-crow-onward' ? event.fromCell : undefined;
          const fromPoint = fromCell ? batch2CellPoint(host.board(), fromCell) : undefined;
          if (event.skill === 'swain-crow' || fromPoint)
            host.play('swain', event.sourceId, [event.targetId], 'cast', { skill: event.skill, board: batch2BoardPoint(host.board()), snapshotTargets: true,
              outlivesSource: true, flightSeconds: Math.max(0, event.arrivalTick - event.tick) * 0.05, ...(fromPoint ? { fromPoint } : {}) });
        }
      }
      // Sevika's punch (rules 'sevika-punch-thrown'): its hits play on her cast's target when the rules land the fist (the
      // marker's arrival tick), where the punch's damage settles; a target dead by then gets them where it stood.
      if (event.type === 'abilityMarker' && (event.marker as string) === SEVIKA_PUNCH_THROWN) {
        const target = punchTargets.get(event.unitId);
        if (target !== undefined) play('sevika', event.unitId, [target], 'sevika-punch-hit', 'cast', true, undefined, false, Math.max(0, event.arrivalTick - event.tick) * 0.05);
      }
      if (violetJab && event.type === 'packetDamage' && event.hit) play('violet', event.sourceId, [event.targetId], 'violet-jab', 'cast', true);
      if (violetUppercut && event.type === 'packetDamage' && event.hit) play('violet', event.sourceId, [event.targetId], 'violet-uppercut', 'cast', true);
      if (melDash) play('mel', event.unitId, [], 'mel-dash');
      if (melBolt) {
        const record = melCasts.get(event.sourceId)?.get(event.actionSeq), third = record?.third === true;
        // Each bolt flies the rules' own flight (champions/mel.ts MEL_BOLT_FLIGHT) from where she stands as it leaves: one
        // small arc per bolt of her plain cast.
        // Consecutive plain-cast bolts swing to opposite sides (champions/mel.ts MEL_BOLT_CURVE), by their place in the cast.
        if (event.type === 'abilityProjectileLaunched') play('mel', event.sourceId, [event.targetId], third ? 'mel-third-bolt' : event.ordinal % 2 ? 'mel-bolt-alt' : 'mel-bolt');
        // Its hit when it lands on a target still there (a bolt whose target died in flight lands on nothing). A plain cast's
        // hit plays once per target, as its first bolt lands; its later bolts land with their arcs only (self-chosen: a hit
        // for every bolt would crowd the board: self-chosen, not original, for the on-screen cap; a known-difference candidate, Fable 11-21).
        const firstOnTarget = third || !record || !record.struck.has(event.targetId);
        if (event.type === 'abilityProjectileLanded' && event.hit && firstOnTarget) {
          record?.struck.add(event.targetId);
          play('mel', event.sourceId, [event.targetId], third ? 'mel-third-hit' : 'mel-bolt-hit', 'cast', true);
          // The third cast's explosion, on its main target (the first bolt's, the enemy nearest where she landed).
          if (third && event.ordinal === 0) play('mel', event.sourceId, [event.targetId], 'mel-third-blast', 'cast', true);
        }
      }
      if (viSlam) {
        // Her right hand's trail ends as she lands; her landing group plays there, on her grabbed target (its place, should
        // it have died while held), else on the enemy this damage struck.
        host.stopSystems?.(event.sourceId, [VI_HAND_TRAIL]);
        play('vi', event.sourceId, [viTargets.get(event.sourceId) ?? event.targetId], 'vi-slam', 'cast', true);
      }
      // Jinx (11-21, rules 'jinx-rocket'): her rocket plays from the rules' launch and landing, to and on the cell the rules land
      // it on (the rules' 'jinx-rocket-epicenter' marker; a replay without one lands at the board's centre, as the rules did). The landing tick is the
      // rules'; its flash, when it leaves the barrel and how it flies in are timed back from it (jinxRocketTimes).
      if ((event.type === 'abilityProjectileLaunched' || event.type === 'abilityProjectileLanded') && event.skill === 'jinx-rocket') {
        const key = `${event.sourceId}:${event.type === 'abilityProjectileLaunched' ? event.arrivalTick : event.tick}`;
        const frame = host.board(), landing = rocketCells.get(key) ?? boardCentre(frame);
        if (event.type === 'abilityProjectileLanded') rocketCells.delete(key);
        const board = landing ? batch2CellPoint(frame, landing) : undefined;
        if (event.type === 'abilityProjectileLanded') {
          host.play('jinx', event.sourceId, [event.targetId], 'cast', { skill: 'jinx-rocket-boom', board, snapshotTargets: true });
          host.facePoint?.(event.sourceId, null, 0);
        }
        else {
          const from = jinxCells.get(event.sourceId), total = Math.max(0, event.arrivalTick - event.tick) * 0.05;
          const cells = from && landing ? hexCells(from, landing) : 0;
          const { flashAt, leaves, flight, arriveShare } = jinxRocketTimes(host.unit(event.sourceId)?.starLevel ?? 1, cells, total);
          const delayed = (seconds: number) => seconds > 0 ? { delay: seconds, cancelWithSource: true } : {};
          // She looks at the landing point until it lands, and her muzzle flash (its smoke with it) points there too.
          if (current && board) host.facePoint?.(event.sourceId, board, total + JINX_ROCKET_FACING.afterLanding);
          host.play('jinx', event.sourceId, [event.targetId], 'cast', { skill: 'jinx-rocket-flash', board, snapshotTargets: true, ...(board ? { aimPoint: board } : {}), ...delayed(flashAt) });
          // The rules fired it already and resolve it on landing: it flies even if she dies before it is drawn leaving, from
          // where her barrel was (outlivesSource). Only its muzzle flash goes with her.
          // Flown in at a steady pace, it waits at the landing point for the landing tick (JINX_ROCKET_FLOWN).
          host.play('jinx', event.sourceId, [event.targetId], 'cast', { skill: 'jinx-rocket-flight', snapshotTargets: true, flightSeconds: flight, arriveShare,
            board: board ? [board[0], JINX_ROCKET_DRAWN.aimLift, board[2]] : undefined, outlivesSource: true, ...(leaves > 0 ? { delay: leaves } : {}) });
        }
      }
      if (event.type === 'devoured' && host.unit(event.unitId)?.definitionId === 'warwick') play('warwick', event.unitId, [event.targetId], 'warwick-devour', 'cast', true);
      if (event.type === 'bloodFrenzyChanged' && event.active && event.permanent) play('warwick', event.unitId, [], 'warwick-permanent');
      // Mel's energy gain plays nothing: its stack visual drew a flat disc at her feet on our board. Held off as a known
      // difference (Fable 11-21).
      if (event.type === 'shieldLayerChanged' && event.reason === 'granted' && event.remaining > 0) {
        try {
          const key: unknown = JSON.parse(event.key);
          if (Array.isArray(key) && key.length === 9 && key[2] === 'ability' && key[7] === event.targetId && typeof key[1] === 'string') {
            if (key[3] === 'mel-ability') play('mel', key[1], [event.targetId], 'mel-shield');
            if (key[3] === 'jayce-ability') play('jayce', key[1], [event.targetId], 'jayce-forge-front');
          }
        } catch { /* An unknown identity is never a recipient guess. */ }
      }
    },
    /**
     * Viktor's storm field on the board, played now (the renderer calls it VIKTOR_FIELD_DELAY after his cast). `endsIn`: seconds
     * from now to the storm's end as the rules time it (the latest end of the knock-ups it took, read from the feed); without
     * it the field plays its own length. The 1- and 2-star field is held to that end when it outlasts the field's own length;
     * the 3-star field runs to it at its own length and the renderer takes it off then (endViktorField).
     */
    viktorField(source: string, star: number, endsIn?: number) {
      const held = star < 3 && endsIn !== undefined && endsIn > VIKTOR_FIELD_OWN_SECONDS ? endsIn : undefined;
      return play('viktor', source, [], star >= 3 ? 'viktor-field-3star' : 'viktor-field', 'cast', false, held, true);
    },
    /** His storm field comes off now: the storm ended with no strike to take it off (every enemy fell first). */
    endViktorField(source: string) { host.stopSystems?.(source, VIKTOR_FIELD_SYSTEMS); },
    save(battleId: string) { return play('mel', `@mel-save:${battleId}`, [], 'mel-save'); },
    clear() { outcomes.clear(); consequences.clear(); attacks.clear(); storms.clear(); frenzied.clear(); melCasts.clear(); melDashing.clear(); viTargets.clear(); viSlamTicks.clear(); violetJabs.clear(); jinxCells.clear(); rocketCells.clear(); },
  };
  return bridge;
}
