import type { SystemModel } from './engine/model/model';
import { Object3D, Vector3, type Camera, type Material, type Scene, type WebGLRenderer } from 'three';
import { applyStencil, stencilStates, type StencilClaim } from './rendering/utils/stencil';
import { BOARD_CELL, cueSize } from './fx-size';
import { createLtkParticles, measurePeak, measureChildren, childRoomOf, pointAnchor, rootRoomOf, type CameraView, unitAnchor, unitJoints, FX_SCALE, ROOT_PARTICLES, ROOT_PARTICLES_ATTACK_MOST, ROOT_PARTICLES_MOST, CHILD_PARTICLES, type ChildRoom, type LtkParticles } from './particles';
import type { Anchor } from './engine/model/rig';
import { AXIS_SIGN } from './space';
import { CRIT_ATTACK_HIT, RESERVE_MARGIN, ROOT_ROOM_MOST, SUSTAIN_CAPS, SUSTAIN_READMIT, UNPINNED_BEAM_SYSTEMS } from './cue-overrides';
import { peak } from './engine/model/systemModel';
import type { PreparedVfx, VfxLibrary } from './loader';
import { DEFAULT_ATTACK_FLIGHT_SECONDS, mapSkillTimeline, selectTimeline, type StrikePlan, type TimelineAction, type TimelineCue, type TimelineVariant, type TimelineSpawn, type WorldPoint } from './timeline';
import { createVfxPasses } from './rendering/passes';
import { flushDrawBufferPool } from './rendering/utils/drawBufferPool';
import { flushFrameTargetPool } from './rendering/utils/frame';
import { admitEffect, effectImportance, type EffectImportance } from '../effect-budget';
import { ATTACHED_SLOTS, ATTACHED_STATS, type AttachedDraw } from './rendering/components/AttachedMeshes';

/** Bone cues and projectiles follow the caster. A board point or a target hit does not. */
function needsLivingSource(spawn: TimelineSpawn): boolean {
  if (spawn.event === 'hit') return false;
  // A projectile from its play's primary target (TimelineCue.fromPrimary) does not leave the caster.
  if (spawn.fromId !== undefined) return false;
  // A projectile from a plan's point (a gate) does not leave the caster either.
  if (spawn.fromPoint) return false;
  return !(spawn.point && spawn.event !== 'projectile');
}

/**
 * At most MAX_LTK_SYSTEMS systems at once. Each reserves 150 root + 100 child particle slots on its first play, then what
 * it was seen to need (its peak root count with a quarter of headroom, plus the child room when it has children). The
 * shared budget (effect-library.ts MAX_LIVE_PARTICLES) is apart from the cap, so a cap lets more small systems play, never
 * more particles (11-07 brawl: every critical drop was on six full 250-slot reservations while most of those systems drew
 * a few dozen particles).
 *
 * 20, not 12 (11-13 admission audit: Linux, 1/60 frames, real combats replayed on the 3D renderer with the shared budget,
 * claude/ltk-child-room 3ac39eb1). At 12 every refused cue was refused on the system count, never on the budget or the
 * six starts per frame, and skill hits and projectiles that started (targets that died first left out) were 68% in an
 * 8 v 8 and 60% in a late-game 9 v 9; at 20 they were 91% and 90%, and finished basic-attack visuals went from 36 to 82
 * of 170 and from 42 to 73 of 212. Frame time (frame-time.cjs v2, one GTX 1080, caps 12/16/20/24 alternated over three
 * rounds) showed no difference between the caps. 24 was not taken: there the 1500 budget refused first (43 rows in the
 * 9 v 9 against 8 at 20, none in the 8 v 8 at 20). Weaker GPUs were not measured, so the pass degrade stays.
 *
 * 28 since 11-19 (user-approved value change; 24 if weak machines cannot hold it). With the shared budget at 2250, the
 * 11-19 Windows runs (8 v 8, cap 20 against 24, frame time unchanged) dropped about half the rows cap 20 refused, all of
 * those for the system count. The budget, OFF_SLOT_MAX and LTK_PASS_DEGRADE_AT are unchanged.
 */
export const MAX_LTK_SYSTEMS = 28, MAX_LTK_QUEUED = 64;
/**
 * Cue fields a variant play (playVariant: the batch-3 champions' casts and states) does not honour: it queues each cue as
 * mapped, with no start from the primary target, no flight by distance, no together group, no own-life length and no
 * variant or branch choice, all of which only play() applies. A cue naming one of them there plays without it, so such a
 * cue belongs in a play() skill instead (12-01: Swain's onward crows were never drawn this way).
 */
export const VARIANT_UNSUPPORTED_FIELDS = ['fromPrimary', 'flightTicks', 'together', 'ownLife', 'variant', 'branch'] as const;
/** The fields of VARIANT_UNSUPPORTED_FIELDS that `cues` name, each once. */
export function variantUnsupported(cues: readonly TimelineCue[]): string[] {
  return VARIANT_UNSUPPORTED_FIELDS.filter(field => cues.some(cue => cue[field] !== undefined));
}
const variantWarned = new Set<string>();
/** Says once per variant and field that a variant play leaves a field out (VARIANT_UNSUPPORTED_FIELDS). */
function warnVariantUnsupported(variant: string, cues: readonly TimelineCue[]): void {
  for (const field of variantUnsupported(cues)) {
    if (variantWarned.has(`${variant}:${field}`)) continue;
    variantWarned.add(`${variant}:${field}`);
    console.warn(`[vfx-ltk] variant '${variant}' names ${field}, which a variant play does not honour; it plays without it`);
  }
}
/**
 * Runs that keep drawing without taking a system slot, at most OFF_SLOT_MAX of them at once (the earliest started); any
 * more hold a slot as before. All of them still hold their particles in the budget. Three kinds share this one room:
 * - a hold tail playing out (cue-overrides.ts PlayOut.hold; Fable 11-13: Gangplank's scorch held a slot through its 2.3 s
 *   end and kept others' hits out at cap 20);
 * - a long run (LONG_RUN_SECONDS or more) once it has played LONG_RUN_OPEN seconds: it keeps playing to its end, where it
 *   would otherwise hold a slot for its whole 3–10 s (11-14 audit: LeBlanc's 5 s marks, Mordekaiser's 10 s body, Kog'Maw's
 *   3 s bodies). LONG_RUN_OPEN is the 1 s a skill body also plays before a hit may evict it (BODY_YIELD_SECONDS);
 * - every row but the first of a fan-out (Running.fan: one cast's cue on several targets, a row each), so one cast's hits
 *   take one slot (11-14 audit: every critical drop left in a 3-star Caitlyn fight was Nami's second hit on each target,
 *   behind Ekko's and Heimerdinger's hits on five targets each).
 * One shared room so the runs drawn at once stay bounded: MAX_LTK_SYSTEMS + OFF_SLOT_MAX, plus the second runs of together
 * groups. Long runs and fan-out rows still count toward LTK_PASS_DEGRADE_AT; hold tails do not, as before. Node audit
 * (real combats through the batch2 bridge, cap 20, budget 2250, seeds 42/7/101; OFF_SLOT_MAX 8 against the separate
 * 4 hold tails and 8 long runs before it): critical starts 98.2 → 100% in an 8 v 8, 94.6 → 99.3% in a late-game 9 v 9
 * and 87.3 → 100% with three 3-star Caitlyns. 8 is a performance trade-off fitted on GPU frame time, not a value from the original: in 11-15 Windows
 * runs (cap 20, budget 2250, 6 rounds) 8 kept the mean frame time of the code before it with no budget refusals, where 12
 * ran slower and had the budget refuse attack projectiles.
 */
export const OFF_SLOT_MAX = 8;
export const LONG_RUN_SECONDS = 3, LONG_RUN_OPEN = 1;
/**
 * Crit flashes (CRIT_ATTACK_HIT.crit) playing or waiting at once; a crit past them plays the plain hit. Crits come often in
 * a brawl (a few in one tick): the flash only swaps a hit, so it takes no extra slot, and this keeps its own count small.
 * A fitted value, not the original's.
 */
export const CRIT_FLASH_MAX = 4;
/**
 * An attack's cues as a crit plays them (CRIT_ATTACK_HIT): the champion's own crit variants swap in, and with `flash` the
 * shared hit plays as the crit flash (not for keepHit champions), or the champion's own flash cue joins. A system `ready`
 * does not have keeps the cue as it was.
 */
export function critAttack(champion: string, cues: readonly TimelineCue[], flash: boolean, ready: (id: string) => boolean): TimelineCue[] {
  const own = Object.hasOwn(CRIT_ATTACK_HIT.own, champion) ? CRIT_ATTACK_HIT.own[champion] : undefined;
  const swap = (cue: TimelineCue, to: string | { readonly system: string; readonly bone: string } | undefined) => {
    const id = typeof to === 'string' ? to : to?.system;
    return id && ready(id) ? { ...cue, system: id, ...(typeof to === 'object' ? { bone: to.bone } : {}) } : cue;
  };
  const out = cues.map(cue => (cue.action ?? 'cast') !== 'attack' ? cue
    : own?.swap && Object.hasOwn(own.swap, cue.system) ? swap(cue, own.swap[cue.system])
    : flash && cue.event === 'hit' && cue.system === CRIT_ATTACK_HIT.hit && !CRIT_ATTACK_HIT.keepHit.has(champion) ? swap(cue, CRIT_ATTACK_HIT.crit) : cue);
  return flash && own?.flash && ready(own.flash.system) && cues.some(cue => (cue.action ?? 'cast') === 'attack') ? [...out, own.flash] : out;
}
/** LTK systems a plain attack may take without shared fallback room. Kept at six when the cap went from 12 to 20: the
 * audit above measured 20 with six. */
const ATTACK_FREE_SLOTS = 6;
/**
 * Host-body overlay layers on screen at once, across systems: a fuse against runaway stacking, never meant to trip in
 * play (the build before it had no cap). A layer is one live particle of an attached emitter, drawn once per skinned
 * part of its host. Measured 11-11 (asset-root-live c1333710ad8e, dev/castcmp/board-load.cjs, SwiftShader): a whole
 * 8 v 8 3-star combat of attached-heavy champions (Mundo, Vi, Jinx, Leona, Mordekaiser, Ambessa, Jayce, Loris against
 * Kog'Maw and the same) peaks at 13 layers / 61 draws, Mundo's R alone at 5 / 29, cap untouched; frame time within
 * noise of the uncapped build. 24 leaves that peak almost twice over.
 */
export const ATTACHED_LAYER_CAP = 24;
/**
 * Every runtime's overlay counts (the castcmp board-load harness reads them): layers on screen in the latest frame (one
 * per live particle of an attached emitter) and the skinned draws they cost, the peaks, what made the peak layer count
 * (`system@unit+start:emitter` → layers), and how often the cap tripped. Read by dev tools only: every runtime writes
 * to it, so with several runtimes `layers`/`draws` are the last one's.
 */
export const ATTACHED_LAYER_STATS = { layers: 0, draws: 0, peakDraws: 0, peakLayers: 0, peakSystems: {} as Record<string, number>, capEvents: 0, cappedFrames: 0 };
/**
 * Champion warms still in flight (files loading, systems being measured), over every runtime. Dev tools wait for 0 before a
 * recorded cast, so its systems run with their measured room (castcmp v-capture), not the default one a first play takes.
 */
/** A frame past the end of held lives let go (TimelineCue.letGo), so their last frame is drawn before the run ends. */
const LET_GO_SLACK = 1 / 30;
export const LTK_WARMING = { pending: 0 };
/**
 * Admission counters across every runtime, for the dev load harness (dev/castcmp/board-load.cjs), which resets them after
 * its warm pass: the most systems running at once, and starts and drops by system. A drop is a cue that missed its
 * moment (overdue) or found no room and could not wait. Counting only; nothing reads them to decide.
 */
export const LTK_RUN_STATS = { peakRunning: 0,
  /**
   * The pass degrade (LTK_PASS_DEGRADE_AT), dev reading only: frames drawn (`renderFrames`, idle ones too), frames where it
   * left out a late distortion or soft pass a live system needed (`passDegradedFrames`), the length in frames of each finished
   * stretch of such frames back to back (`passDegradeRuns`) and of the stretch still going (`passDegradeOpen`).
   */
  renderFrames: 0, passDegradedFrames: 0, passDegradeRuns: [] as number[], passDegradeOpen: 0,
  /** The most system slots (MAX_LTK_SYSTEMS) and the most shared-budget particles reserved at once (dev reading only). */
  peakSlots: 0, peakReserved: 0, started: {} as Record<string, number>, dropped: {} as Record<string, number>,
  /** Cues a cast played without, by `${system} ${reason}` (LtkSkipReason): the rest of that cast still played. */
  skipped: {} as Record<string, number>,
  /** Casts play() or playVariant() left whole to the host's own effect, by reason. */
  refused: {} as Record<string, number>,
  /**
   * Running decorative runs ended for a newcomer (a hit, a body, a plain attack, a place's run: Fable 11-17), and plain attack
   * hits ended for an attack's missile (Fable 11-18), by system; `yieldTimes` the runtime clock (s) of each, for picking frames.
   */
  yielded: {} as Record<string, number>, yieldTimes: [] as number[],
  /**
   * Rows at a dead target's place (placeTargets), by system: started, and dropped for want of free room. They only take free
   * room, so they are kept apart from `started`/`dropped`, which count the rows that compete for it.
   */
  placeStarted: {} as Record<string, number>, placeDropped: {} as Record<string, number>,
  /** Rows of a system whose definition draws nothing (an empty system: every emitter culled or none), skipped when due. */
  emptySkipped: {} as Record<string, number>,
  /**
   * Give-way cues (TimelineCue.giveWay), by system: not started for want of free room, or ended for a newcomer. Kept apart
   * from `dropped`: such a cue never takes room another run needs (Fable 11-21, as #812's tails give way).
   */
  gaveWay: {} as Record<string, number>,
  /** Rec-only probe (not for merge): who holds the particle budget when a watched system is dropped. */
  dropDump: [] as unknown[],
  /**
   * Attack plays split by the rules' landing (LtkPlayOptions.landing) that had no cue in their phase although every cue of the
   * attack was ready, by `${champion} ${phase}`: a wind-up for an attack whose timeline is only its shot (projectile and hit) is
   * done (nothing of it plays before the launch; not a refusal, no host fallback); an empty launch is still refused
   * ('nothing-left') and listed here to be explained. A play whose cues are not all loaded is refused 'not-ready' as before.
   */
  emptyPhase: {} as Record<string, number> };
const countGaveWay = (system: string) => { LTK_RUN_STATS.gaveWay[system] = (LTK_RUN_STATS.gaveWay[system] ?? 0) + 1; };
/**
 * Why a cast played without one of its cues: the timeline could not map it (timeline.ts unsupported reasons), its target
 * was dead and the cue does not keep a dead target's place (a plain attack, a link, a state the target carries), or its
 * target's unit was gone.
 */
export type LtkSkipReason = 'missing-target' | 'self-projectile' | 'missing-point' | 'target-dead' | 'target-gone';
const countSkips = (skipped: readonly { system: string; reason: LtkSkipReason }[]) => {
  for (const { system, reason } of skipped) LTK_RUN_STATS.skipped[`${system} ${reason}`] = (LTK_RUN_STATS.skipped[`${system} ${reason}`] ?? 0) + 1;
};
const refuse = (why: 'not-ready' | 'no-target' | 'nothing-left' | 'queue-full' | 'caster-dead') => { LTK_RUN_STATS.refused[why] = (LTK_RUN_STATS.refused[why] ?? 0) + 1; return false; };
const countDrop = (system: string) => { LTK_RUN_STATS.dropped[system] = (LTK_RUN_STATS.dropped[system] ?? 0) + 1; };
const countPlaceDrop = (system: string) => { LTK_RUN_STATS.placeDropped[system] = (LTK_RUN_STATS.placeDropped[system] ?? 0) + 1; };
/** Which overlays the screen cap keeps first. */
const LAYER_RANK: Record<EffectImportance, number> = { critical: 3, body: 2, decorative: 1, attack: 0 };
/** The fewest slots a system reserves, whatever its measured peak. */
export const MIN_RESERVE = 24;
/**
 * At this many live systems the late distortion and soft (depth) passes are skipped (a together group counts as one:
 * slots). Colour particles still draw in the single board pass. The early distortion pass is never skipped: it costs about
 * 1 ms where it runs (frame-time.cjs v2 passSync, one GTX 1080), and a real 8 v 8 has four or more live systems on 87–91% of
 * its frames (11-13 audit), so its systems were drawn wrong almost every time they played in a fight (Viktor's storm
 * c4ef93f3 as a blue-white band with a round hole; Fable 11-13).
 */
export const LTK_PASS_DEGRADE_AT = 4;
/** At most this many finished stretches are kept in LTK_RUN_STATS.passDegradeRuns (the oldest go first): a long session never grows it. */
export const PASS_DEGRADE_RUNS_KEPT = 512;
/** Closes the pass-degrade stretch counted in LTK_RUN_STATS (dev reading only). */
function endDegradeRun(): void {
  if (!LTK_RUN_STATS.passDegradeOpen) return;
  const runs = LTK_RUN_STATS.passDegradeRuns; runs.push(LTK_RUN_STATS.passDegradeOpen); LTK_RUN_STATS.passDegradeOpen = 0;
  if (runs.length > PASS_DEGRADE_RUNS_KEPT) runs.splice(0, runs.length - PASS_DEGRADE_RUNS_KEPT);
}
/**
 * One drawn frame with systems live: the passes to draw (ltkRenderNeeds at the slots in use, so the pass degrade applies),
 * counted in LTK_RUN_STATS as degraded when it left out a late distortion or soft pass one of them needed.
 */
export function ltkPassFrame(systems: readonly { readonly passes: LtkPassFlags }[], slots = systems.length): { early: boolean; late: boolean; soft: boolean } {
  const needs = ltkRenderNeeds(systems, slots), wanted = ltkRenderNeeds(systems, 0);
  if ((wanted.late && !needs.late) || (wanted.soft && !needs.soft)) { LTK_RUN_STATS.passDegradedFrames++; LTK_RUN_STATS.passDegradeOpen++; }
  else endDegradeRun();
  return needs;
}
export interface LtkPassFlags { readonly early: boolean; readonly late: boolean; readonly soft: boolean }
export function ltkRenderNeeds(systems: readonly { readonly passes: LtkPassFlags }[], slots = systems.length): { early: boolean; late: boolean; soft: boolean } {
  const needs = { early: false, late: false, soft: false };
  for (const fx of systems) {
    needs.early ||= fx.passes.early; needs.late ||= fx.passes.late; needs.soft ||= fx.passes.soft;
  }
  if (slots >= LTK_PASS_DEGRADE_AT) return { early: needs.early, late: false, soft: false };
  return needs;
}
export interface VfxUnit {
  root: Object3D; body: Object3D | null; alive: boolean; disposed?: boolean;
  /** World height of the top of the unit's overhead bar row, where the host draws one. */
  overheadTop?: number;
  /** World place of the top of the unit's overhead bar row, where the host draws one (OVERHEAD_TOP anchors on it each frame). */
  overheadAt?: { readonly x: number; readonly y: number; readonly z: number };
}
export interface LtkPlayOptions {
  /** Exact display branch in this champion's catalogue; each branch retains the 12-cue limit. */
  skill?: string;
  board?: WorldPoint;
  /** The point a `board` cue faces (Powder's explosion faces back the way her monkey came); without it, the world axes. */
  boardFacing?: WorldPoint;
  /** Explicit board stage only, e.g. a confirmed storm after all recipients died. */
  boardOnly?: boolean;
  /**
   * Every target's place is taken when it plays, a living target's too: a confirmed post-death effect (devoured). Without
   * it a living target is followed and a dead one gets the cast's hits and projectiles at its place (placeTargets).
   */
  snapshotTargets?: boolean;
  /** Observed channel duration; soft-stopped emitters end at this offset from cast. */
  channelSeconds?: number;
  /** Only independent board effects (Mel's settlement receipt) may outlive a combat phase. */
  persistAcrossPhase?: boolean;
  /** Seconds (0..2) added to every cue's delay: a receipt the board times itself (Renata's shield as her rocket passes). */
  delay?: number;
  /** Timeline variant (empowered, a form), as the string argument would name it. */
  variant?: TimelineVariant;
  /** The cast event's rule branch (`branch.branch`); never inferred from a cast count. Branched cues need it. */
  branch?: string;
  /**
   * Seconds (held to −2..2) every attack cue moves by, none earlier than the start: the original release lands `windupRatio`
   * of the interval after the swing starts, while the exported cues assume the clip's release frame at 1× (AttackRelease).
   * Only the default ltk.play path takes it; heroes whose attacks go through the batch2 bridge do not move.
   */
  releaseShift?: number;
  /**
   * Segment mapping of the attack cues to a swing the mixer retimed to its release (AttackRelease; takes precedence over
   * releaseShift): a cue before the clip's release frame `clipSeconds` scales to `t × atSeconds / clipSeconds` (the head
   * plays sped up), a cue at or after it lands at `atSeconds + (t − clipSeconds) / tailSpeed`; a projectile or hit cue after
   * the release only moves with it (its flight and impact are not part of the recovery the tail speeds up). Each cue still
   * moves at most 2 s either way and never before the start. The default ltk.play path and the batch2 bridge take it.
   */
  release?: { atSeconds: number; clipSeconds: number; tailSpeed: number };
  /**
   * A ranged attack's landing as the rules time it (attackLaunched / attackLanded display events): its projectile lands and its
   * hit plays `seconds` after the attack event, on the arrival tick (landingCues). Applied after `release`.
   */
  landing?: AttackLanding;
  /** Every cue not yet started is dropped if the caster dies first, hits included: the rules never deliver it (Sevika's slot wait). */
  cancelWithSource?: boolean;
  /**
   * Its projectiles fly even if the caster dies after the play came: one not started yet leaves from where its cue bone
   * stood as the caster went, and one in flight flies on. For a projectile the rules already fired and resolve on landing
   * (Jinx's rocket), so a caster killed in between does not leave its landing without a flight. Off by default: every other
   * projectile from the caster still goes with the caster.
   */
  outlivesSource?: boolean;
  /**
   * The point this play's projectiles leave from, in place of their caster's bone: the place a rules projectile flies on
   * from (Swain's onward crows leave the cell his target stood on, alive or not). Hits and the rest keep their own places.
   */
  fromPoint?: WorldPoint;
  /** This attack crits (its packetDamage, same tick and target): its shared hit plays as the crit flash (CRIT_ATTACK_HIT). */
  crit?: boolean;
  /** This play is a crit flash of its own (CRIT_SKILL_HIT): refused while CRIT_FLASH_MAX of them are out. */
  critFlash?: boolean;
  /**
   * The rule's flight in seconds (abilityProjectileLaunched: arrivalTick − tick, 50 ms a tick): projectile cues fly this long
   * and spanFlight cues last it, in place of a flight estimated from the distance (TimelineCue.flightTicks).
   */
  flightSeconds?: number;
  /** Its projectile cues reach their target this share of the way through their flight and wait there (TimelineCue.arriveShare). */
  arriveShare?: number;
  /**
   * Its projectile and hit cues drawn this many times their own size (0.2–3), its other cues as listed: Tristana's skill
   * cannonball and its blast growing with her stacks.
   */
  projectileScale?: number;
  /**
   * Every cue of the play ends `until` seconds after the play starts (the cue's own delay counted, `delay` not), fading out
   * over its last `fade` seconds; its one-shot particles live longer (lifeTo) so that they last to the new end,
   * streams and their particle counts unchanged. A cue that would end before its fade is left as it is. Malzahar's 3-star
   * rows all end together. With arriveShare the play gives the share of the new length.
   */
  hold?: { readonly until: number; readonly fade: number };
  /** Its cast-start cues on the caster face this board point instead of the cast's primary target (TimelineSpawn.aimPoint). */
  aimPoint?: WorldPoint;
  /** Where and when each strike of a perStrike cue with a plan plays (TimelineCue.perStrike.plan): Jayce's 3-star gate ring. */
  strikePlan?: readonly StrikePlan[];
}
interface Waiting { at: number; spawn: TimelineSpawn; library: VfxLibrary; snapshot?: WorldPoint; persistent?: boolean; group?: string; withSource?: boolean;
  /** Its projectile flies on without its caster (LtkPlayOptions.outlivesSource). */
  outlives?: boolean;
  /** Its random seed, fixed when it was queued (seedOf). */
  seed: number;
  /** Where a projectile from its play's primary target starts (TimelineCue.fromPrimary), taken when the play came; or where an
   * outliving projectile's caster bone stood as the caster went (Waiting.outlives). */
  from?: WorldPoint;
  /** Where its target stood when the cast played (a cast's hit or projectile at a living target): it plays there once that target is dead. */
  place?: WorldPoint;
  /** It plays at a dead target's place (its snapshot was taken by placeTargets, not asked for): it only takes free room. */
  atPlace?: boolean;
  /** TimelineCue.together, made unique to one play() call: the rows that start together or not at all. */
  together?: string;
  /** One side of a projectile split by beamSplit: its flight, or its beams pinned between caster and target. */
  part?: 'flight' | 'beam';
  /** The clock of the first frame it was put back to wait for room. */
  waitingSince?: number;
  /** One play() call's cue on several targets, a row each (`${play}:${system}`): its rows after the first take no slot (OFF_SLOT_MAX). */
  fan?: string;
  /** A held layer that waits for free room instead of being dropped (cue-overrides.ts SUSTAIN_READMIT). */
  readmit?: boolean }
interface Running { reserved: number; system: string; stopped?: boolean;
  /** What its play is reserved by (needKey): its system, or its system at a density. */
  need?: string;
  /** Its cue's event (a plain attack's missile may end a plain attack's hit: see the admission loop). */
  event?: TimelineCue['event'];
  /** Its cue asked for the decorative rank (TimelineCue.rank): a flourish a plain attack or a place's run may end. */
  ranked?: boolean;
  /** The row it started from, for a held layer that comes back after it is evicted (SUSTAIN_READMIT). */
  again?: Waiting;
  /** fadeAction is easing it out: it no longer counts as playing. */
  fading?: boolean; source: string; target?: string; action: TimelineAction; until: number; started: number; span: number; fx: LtkParticles; persistent?: boolean; boundToSource: boolean; group?: string; importance: EffectImportance;
  /** Its unit died or left: the host-body overlays go at once, while the rest of the system's tail plays out. */
  bodyGone?: boolean;
  /** At its end it stops emitting and stays until its particles have played out on their own curves (PLAY_OUT_CAP at most). */
  playOut?: boolean;
  /** It only gives way (TimelineCue.giveWay): any newcomer short of room ends it. */
  giveWay?: boolean;
  /** Its play-out is a lingering projectile's own tail (cue-overrides.ts LINGER_PLAY_OUT): it gives way to any newcomer. */
  lingerTail?: boolean;
  /** How a listed projectile's play-out ends (cue-overrides.ts PLAY_OUT_SYSTEMS); PLAY_OUT_CAP with none. */
  playOutEnd?: PreparedVfx['playOut'];
  /** Its end came and it is playing out. */
  ending?: boolean;
  /** Seconds its held lives take to run out once let go (PreparedVfx.lifeHeldRest), for a row let go (TimelineCue.letGo). */
  heldRest?: number;
  /** What it held when its end came: playing out, its reserve follows what it has live, never above this. */
  heldAtEnd?: number;
  /** It plays at a dead target's place (Waiting.atPlace): it gives way to any row that lacks room, before anything else. */
  atPlace?: boolean;
  /**
   * Its target died, so its far end stays where the target last stood: a pinned beam run (Waiting.part 'beam'), or a cast's
   * projectile at a living target that then flies on to that place and lands there (Waiting.place).
   */
  holdTarget?: () => void;
  /** Its row's Waiting.together: the runs of one group take one system slot and leave together. */
  together?: string;
  /** Its row's Waiting.fan. */
  fan?: string;
  /** Its row came from a perStrike cue: past its fan's first run it takes no system slot at all (slotsNow), only budget. */
  strike?: true }
/** Importance as a rank, for which waiting group a freed slot goes to first. */
const ADMIT_RANK: Record<EffectImportance, number> = { critical: 3, body: 2, decorative: 1, attack: 0 };
/**
 * The longest a run that plays out stays past its end. Vi's row shockwave keeps its rock children's smoke about 1.3 s
 * past its landing, and none of its own particles' curves run longer.
 */
export const PLAY_OUT_CAP = 2;
/**
 * A row projectile's two ends: `from` and `cells` cells along the board row on `side`. Rows run along world X on both
 * halves of the board: a piece stands at (x, 0, y) of its 2D layout (placeholder-renderer), and hex-layout.ts puts a cell's
 * x by its column and its y by its row alone, so one row is one world Z for either player.
 */
export function rowPath(from: WorldPoint, side: -1 | 1, cells: number, cell = BOARD_CELL): [WorldPoint, WorldPoint] {
  return [from, [from[0] + side * cells * cell, from[1], from[2]]];
}
/** Where a projectile falling onto a target standing at `at` starts (TimelineCue.fromAbove): `offset` cells from there. */
export function dropStart(at: WorldPoint, offset: readonly [number, number, number], cell = BOARD_CELL): WorldPoint {
  return [at[0] + offset[0] * cell, at[1] + offset[1] * cell, at[2] + offset[2] * cell];
}
/** The board's cell geometry (board-feed BoardFrame: columns, hexRadius, origin), in the units pieces stand in. */
export interface RowBoard { readonly columns: number; readonly radius: number; readonly origin: { readonly x: number; readonly y: number } }
/**
 * Cells from `at` to the centre of the last cell of its row on `side` (0 at that cell or past it). Its row is the one its
 * world Z falls in; odd rows sit half a cell to the right (hex-layout.ts).
 */
export function rowReach(at: WorldPoint, side: -1 | 1, board: RowBoard): number {
  const cell = Math.sqrt(3) * board.radius, row = Math.round((at[2] - board.origin.y) / (1.5 * board.radius));
  const first = board.origin.x + cell * (((row % 2) + 2) % 2) / 2, last = first + cell * (board.columns - 1);
  return Math.max(0, side < 0 ? (at[0] - first) / cell : (last - at[0]) / cell);
}
/**
 * A ground line's two ends (TimelineCue.lineCells): on the floor along the way from `from` toward `toward`, starting
 * `back` cells behind `from` (TimelineCue.lineBack) and running `cells` cells in all, at `from`'s height. Null when the two
 * stand on one spot, which gives it no direction.
 */
export function groundLine(from: WorldPoint, toward: WorldPoint, cells: number, back = 0, cell = BOARD_CELL): [WorldPoint, WorldPoint] | null {
  const dx = toward[0] - from[0], dz = toward[2] - from[2], length = Math.hypot(dx, dz);
  if (!(length > 1e-3)) return null;
  const ux = dx / length, uz = dz / length, sx = from[0] - ux * back * cell, sz = from[2] - uz * back * cell;
  return [[sx, from[1], sz], [sx + ux * cells * cell, from[1], sz + uz * cells * cell]];
}
/** Rule ticks a flight by distance takes (TimelineCue.flightTicks): `cells` is the hex distance, in cells. */
export function flightTicksFor(cells: number, perCell: number, min: number): number {
  return Math.max(min, Math.ceil(cells * perCell - 1e-9));
}
/** A board cell, as the rules name it (column, row). */
export interface HexCell { readonly col: number; readonly row: number }
/** The rules' hex distance between two cells (src/simulation/board.ts hexDistance; a test keeps the two equal). */
export function hexDistance(a: HexCell, b: HexCell): number {
  const aq = a.col - Math.floor(a.row / 2), bq = b.col - Math.floor(b.row / 2), dq = aq - bq, dr = a.row - b.row;
  return Math.max(Math.abs(dq), Math.abs(dr), Math.abs(dq + dr));
}
/** The board cell a world point stands on (hex-layout.ts: odd rows sit half a cell to the right). */
export function cellAt(at: WorldPoint, board: RowBoard): HexCell {
  const row = Math.round((at[2] - board.origin.y) / (1.5 * board.radius));
  return { row, col: Math.round((at[0] - board.origin.x) / (Math.sqrt(3) * board.radius) - (((row % 2) + 2) % 2) / 2) };
}
/**
 * Cells between two standing points for a flight by distance: the rules' hex distance between the cells they stand on,
 * or, with no board known, the straight distance in cells.
 */
export function flightCells(from: WorldPoint, to: WorldPoint, board: RowBoard | null): number {
  return board ? hexDistance(cellAt(from, board), cellAt(to, board)) : Math.hypot(to[0] - from[0], to[2] - from[2]) / BOARD_CELL;
}
/**
 * A cue with TimelineCue.flightTicks, its times set for a flight over `cells` cells (one rule tick = 50 ms). Null cells (its
 * caster or target is gone) takes the shortest flight, so a hit still lands after a flight rather than at once.
 */
export function withFlight<T extends TimelineCue>(cue: T, cells: number | null): T {
  if (!cue.flightTicks) return cue;
  const { perCell, min } = cue.flightTicks, seconds = (cells === null ? min : flightTicksFor(cells, perCell, min)) * 0.05;
  if (cue.event === 'projectile') return { ...cue, travelSeconds: seconds, duration: seconds + cue.duration - (cue.travelSeconds ?? 0) };
  return { ...cue, delay: cue.delay + seconds };
}
/**
 * A cue timed by the rule's flight (LtkPlayOptions.flightSeconds): a projectile flies `seconds`, keeping what it holds past
 * its nominal flight; a spanFlight cue lasts the flight plus its own duration; any other cue keeps its own times.
 */
export function withFlightSeconds<T extends TimelineCue>(cue: T, seconds: number): T {
  if (!(seconds >= 0)) return cue;
  if (cue.event === 'projectile') return { ...cue, travelSeconds: seconds, duration: seconds + cue.duration - (cue.travelSeconds ?? 0) };
  if (cue.spanFlight) return { ...cue, duration: seconds + cue.duration };
  return cue;
}
/** Where one of a unit's bones is now (its cue bone, as unitAnchor finds it), in the units pieces stand in. */
export function bonePoint(root: Object3D, body: Object3D | null, bone: string): WorldPoint {
  const at = unitAnchor(root, body, bone).originAt(0);
  return [at[0] * AXIS_SIGN[0] * FX_SCALE, at[1] * FX_SCALE, at[2] * FX_SCALE];
}
/** Where a unit stands: its root, which a knock-up does not move (the renderer lifts the body under it). */
export function standingPoint(root: Object3D): WorldPoint {
  const at = root.getWorldPosition(new Vector3()); return [at.x, at.y, at.z];
}
/** A ranged attack's landing (LtkPlayOptions.landing): seconds from the attack event to the rules' arrival tick, and
 * whether the shot is an instant beam (the rules land it on the attack tick itself). */
/**
 * A ranged attack as the rules time it. With the rules' wind-up (attackWindup, 11-19) it plays in two phases: 'windup' on the
 * attack start (the swing and its own cues, no shot; `windupSeconds` to the launch) and 'launch' on the attack itself (only the
 * shot and its hit: the shot leaves now and lands `seconds` later). Without a phase (no wind-up), the whole attack as before.
 */
export interface AttackLanding { seconds: number; beam?: boolean; phase?: 'windup' | 'launch'; windupSeconds?: number }
/** The shortest flight a projectile is drawn with, so a near shot never jumps across in one frame. Fitted (Fable 11-18),
 * not original: a target too near for it is hit up to this much after its damage number. */
export const MIN_FLIGHT_SECONDS = 0.1;
/** A beam's missile (the rules land it on the attack tick): drawn for one tick, its hit on the attack event with it. */
export const BEAM_FLIGHT_SECONDS = 0.05;
/** Where an attack's projectile leaves: at its release frame (the default) or on the attack event itself, the rules'
 * launch tick, which flies exactly the rules' ticks but leaves before the hand does. Kept to compare the two (Fable 11-18). */
export const LANDING_DEPART: 'release' | 'event' = 'release';
/**
 * Attack cues timed by the rules' landing instead of a fixed flight: each projectile leaves at its own (release-mapped)
 * delay (or on the attack event, LANDING_DEPART) and lands on the arrival tick, flying at least MIN_FLIGHT_SECONDS, and keeps
 * what it plays after landing; the attack's hits start when its projectile lands. A beam's projectile and hits play at the
 * arrival, the attack event itself (a missile drawn for BEAM_FLIGHT_SECONDS). An attack without a projectile (melee) is
 * returned as it is, and so is a stationary beam the rules give a flight.
 */
export function landingCues<T extends Pick<TimelineCue, 'action' | 'event' | 'delay' | 'duration' | 'travelSeconds' | 'stationary'>>(cues: readonly T[], landing: AttackLanding,
  depart: 'release' | 'event' = LANDING_DEPART): T[] {
  const attack = (cue: T) => (cue.action ?? 'cast') === 'attack';
  const shotCue = (cue: T) => attack(cue) && (cue.event === 'projectile' || cue.event === 'hit');
  if (landing.phase === 'windup') {
    // The swing's own cues, none of its shot; a fire frame later than the launch (more than the wind-up cap) is reached sooner:
    // what comes before it speeds up so it fires on the launch tick (self-chosen, Fable 11-19).
    const fire = cues.find(cue => attack(cue) && cue.event === 'projectile' && !cue.stationary)?.delay ?? 0;
    const launch = Math.max(0, landing.windupSeconds ?? fire);
    const map = (t: number) => fire > launch && fire > 0 ? (t < fire ? t * launch / fire : t - fire + launch) : t;
    return cues.filter(cue => !shotCue(cue)).map(cue => attack(cue) ? { ...cue, delay: map(cue.delay) } : cue);
  }
  if (landing.phase === 'launch') {
    // Only the shot: it leaves on the launch (the attack event) and lands on the arrival.
    const shot = cues.filter(shotCue);
    // A shot that does not fly (Viktor's standing beam) lights now and its hit lands on the arrival with it.
    if (!shot.some(cue => cue.event === 'projectile' && !cue.stationary))
      return shot.map(cue => ({ ...cue, delay: cue.event === 'hit' ? Math.max(0, landing.seconds) : 0 }));
    return landingCues(shot, { seconds: landing.seconds, ...(landing.beam ? { beam: true } : {}) }, 'event');
  }
  const arrive = Math.max(0, landing.seconds);
  if (landing.beam) {
    // A beam (stationary or drawn as a missile) and its hits go off on the arrival, the attack event itself.
    if (!cues.some(cue => attack(cue) && cue.event === 'projectile')) return [...cues];
    return cues.map(cue => !attack(cue) || (cue.event !== 'projectile' && cue.event !== 'hit') ? cue
      : cue.event === 'projectile' && !cue.stationary ? { ...cue, delay: arrive, travelSeconds: BEAM_FLIGHT_SECONDS,
        duration: Math.max(BEAM_FLIGHT_SECONDS, cue.duration - (cue.travelSeconds ?? DEFAULT_ATTACK_FLIGHT_SECONDS) + BEAM_FLIGHT_SECONDS) }
      : { ...cue, delay: arrive });
  }
  const flies = (cue: T) => attack(cue) && cue.event === 'projectile' && !cue.stationary;
  if (!cues.some(flies)) return [...cues];
  let lands = arrive;
  const moved = cues.map(cue => {
    if (!flies(cue)) return cue;
    const delay = depart === 'event' ? 0 : cue.delay, travel = Math.max(MIN_FLIGHT_SECONDS, arrive - delay);
    lands = Math.max(lands, delay + travel);
    const tail = cue.duration - (cue.travelSeconds ?? DEFAULT_ATTACK_FLIGHT_SECONDS);
    return { ...cue, delay, travelSeconds: travel, duration: Math.max(travel, tail + travel) };
  });
  return moved.map(cue => attack(cue) && cue.event === 'hit' ? { ...cue, delay: lands } : cue);
}
/** An attack cue's delay on a swing retimed to its release (LtkPlayOptions.release), moved at most 2 s and never below 0. */
export function releaseDelay(t: number, at: number, clip: number, tail: number): number {
  // Written as a shift from t so a tail at 1× gives exactly releaseShift's `at − clip` (Malzahar stays bit-identical).
  const shift = t < clip ? t * at / clip - t : at - clip + (t - clip) * (1 / tail - 1);
  return Math.max(0, t + Math.min(2, Math.max(-2, shift)));
}
/** One attack cue on a retimed swing: projectile and hit cues after the release only shift with it (tail speed 1). */
export function releaseCueDelay(cue: Pick<TimelineCue, 'delay' | 'event'>, release: NonNullable<LtkPlayOptions['release']>): number {
  const tail = cue.event === 'projectile' || cue.event === 'hit' ? 1 : release.tailSpeed;
  return releaseDelay(cue.delay, release.atSeconds, release.clipSeconds, tail);
}
/**
 * A loaded system with the named top-level emitters, and everything under them, left out of the draw; one per list.
 * `silent` (TimelineCue.hideSilent) also turns those emitters off, so they neither emit nor hold particle room.
 */
const HIDDEN = new WeakMap<PreparedVfx, Map<string, PreparedVfx>>();
function withHidden(prepared: PreparedVfx, names: readonly string[], silent = false): PreparedVfx {
  const key = `${silent ? 'silent:' : ''}${names.join(',')}`; let views = HIDDEN.get(prepared);
  if (!views) { views = new Map(); HIDDEN.set(prepared, views); }
  let view = views.get(key);
  if (!view) {
    const roots = new Set(prepared.model.emitters.filter(e => names.includes(e.name)).map(e => e.index));
    view = { ...prepared, drawn: prepared.drawn.filter(d => !roots.has(d.root)),
      ...(silent ? { model: { ...prepared.model, emitters: prepared.model.emitters.map(e => roots.has(e.index) && !e.disabled ? { ...e, disabled: true } : e) } } : {}) };
    views.set(key, view);
  }
  return view;
}
/**
 * A loaded system whose emitters emit `density` times as many particles (their rate scale, as a lower effects quality
 * does); one view per density (TimelineCue.density). A one-shot keeps at least its one particle, so the shapes that carry
 * the look are unchanged while streams and bursts of many thin out.
 */
const DENSE = new WeakMap<PreparedVfx, Map<number, PreparedVfx>>();
export function withDensity(prepared: PreparedVfx, density: number | undefined): PreparedVfx {
  if (density === undefined || density >= 1) return prepared;
  let views = DENSE.get(prepared);
  if (!views) { views = new Map(); DENSE.set(prepared, views); }
  let view = views.get(density);
  if (!view) {
    view = { ...prepared, model: { ...prepared.model, emitters: prepared.model.emitters.map(e => ({ ...e, rateScale: e.rateScale * density })) } };
    views.set(density, view);
  }
  return view;
}
/**
 * A loaded system whose one-shot particles each live long enough to last to `to` seconds after the system starts (their
 * over-life curves stretched with them), never shorter than authored and at most four times as long; one view per `to`
 * (TimelineCue.lifeTo). Streams are unchanged, so no particle is added: a one-shot is one particle.
 */
const STRETCHED = new WeakMap<PreparedVfx, Map<number, PreparedVfx>>();
export function withLifeTo(prepared: PreparedVfx, to: number | undefined): PreparedVfx {
  if (to === undefined || !(to > 0)) return prepared;
  const key = Math.round(to * 1000) / 1000;
  let views = STRETCHED.get(prepared);
  if (!views) { views = new Map(); STRETCHED.set(prepared, views); }
  let view = views.get(key);
  if (!view) {
    view = { ...prepared, model: { ...prepared.model, emitters: prepared.model.emitters.map(e => {
      const life = e.particleLifetime.constant[0] ?? 0;
      if (!e.singleParticle || !(life > 0)) return e;
      const k = Math.min(4, (key - e.timeBeforeFirstEmission) / life);
      if (!(k > 1)) return e;
      return { ...e, particleLifetime: { ...e.particleLifetime, constant: e.particleLifetime.constant.map(v => v * k),
        keys: e.particleLifetime.keys.map(at => ({ ...at, values: at.values.map(v => v * k) })) } };
    }) } };
    views.set(key, view);
  }
  return view;
}
/**
 * A loaded system whose named emitters, at any depth, emit `thin[name]` times as many particles (TimelineCue.thin); one
 * view per list. Only the rate scale of those layers changes, as `density` does for a whole system.
 */
const THIN = new WeakMap<PreparedVfx, Map<string, PreparedVfx>>();
export function thinKey(thin: Readonly<Record<string, number>> | undefined): string {
  return thin ? Object.keys(thin).sort().map(name => `${name}*${thin[name]}`).join(',') : '';
}
export function withThin(prepared: PreparedVfx, thin: Readonly<Record<string, number>> | undefined): PreparedVfx {
  const key = thinKey(thin);
  if (!key) return prepared;
  let views = THIN.get(prepared);
  if (!views) { views = new Map(); THIN.set(prepared, views); }
  let view = views.get(key);
  if (!view) {
    const system = (model: SystemModel): SystemModel => ({ ...model, emitters: model.emitters.map(e => {
      const k = e.name !== null && Object.hasOwn(thin!, e.name) ? thin![e.name]! : 1;
      const childSet = e.childSet ? { ...e.childSet, children: e.childSet.children.map(child => child && system(child)) } : e.childSet;
      return { ...e, rateScale: e.rateScale * k, childSet };
    }) });
    view = { ...prepared, model: system(prepared.model) };
    views.set(key, view);
  }
  return view;
}
/** What a cue's runs are measured and reserved by: its system, apart per density (a thinner run reserves less). */
export function needKey(cue: { readonly system: string; readonly density?: number; readonly hide?: readonly string[]; readonly hideSilent?: true; readonly thin?: Readonly<Record<string, number>> }): string {
  const dense = cue.density !== undefined && cue.density < 1 ? `${cue.system}@${cue.density}` : cue.system;
  const thinner = cue.thin ? `${dense}~${thinKey(cue.thin)}` : dense;
  return cue.hideSilent && cue.hide?.length ? `${thinner}-${cue.hide.join(',')}` : thinner;
}
/**
 * A projectile system's beams apart from its flight: `beam` keeps only the top-level beam emitters (VfxPrimitiveBeam,
 * its mesh and camera-segment kinds) and everything under them, `flight` keeps the rest (null when nothing else draws).
 * Each view disables the other side's emitters outright, so they neither emit nor draw. Null for a system with no beam.
 *
 * A beam reaches from the system to its target. Flown as one missile, the system's end of every beam rode the missile
 * head, so the beam shrank to nothing over the flight, and the run was removed whole on landing while the beam
 * particles' own lives ran past it (Viktor's basic-attack laser; Fable 11-13). The beams
 * play as a run of their own instead: pinned to the caster's bone, reaching for the target unit where it stands, for
 * as long as the asset gives them (beamSeconds). Only the drawing changes; the cue's timing does not.
 */
export interface BeamSplit { readonly beam: PreparedVfx; readonly flight: PreparedVfx | null }
const BEAM_SPLITS = new WeakMap<PreparedVfx, BeamSplit | null>();
export function beamSplit(prepared: PreparedVfx): BeamSplit | null {
  if (BEAM_SPLITS.has(prepared)) return BEAM_SPLITS.get(prepared)!;
  const beams = new Set(prepared.model.emitters.filter(e => e.beam !== null && !e.disabled).map(e => e.index));
  const drawsBeam = prepared.drawn.some(d => beams.has(d.root) && !d.emitter.disabled);
  const view = (keep: (index: number) => boolean): PreparedVfx => ({ ...prepared,
    model: { ...prepared.model, emitters: prepared.model.emitters.map(e => keep(e.index) || e.disabled ? e : { ...e, disabled: true }) },
    drawn: prepared.drawn.filter(d => keep(d.root)) });
  const flight = view(index => !beams.has(index));
  const split = drawsBeam ? { beam: view(index => beams.has(index)), flight: flight.drawn.some(d => !d.emitter.disabled) ? flight : null } : null;
  BEAM_SPLITS.set(prepared, split);
  return split;
}
/**
 * How long a projectile's beams play, read from the asset: the latest any beam emitter's last particle dies. A single
 * particle is born at the emitter's start; a stream emits over its emitter's lifetime (the flight where it has none).
 * At most PLAY_OUT_CAP.
 */
export function beamSeconds(beam: PreparedVfx, flightSeconds: number): number {
  let end = 0;
  for (const e of beam.model.emitters) if (e.beam !== null && !e.disabled) {
    end = Math.max(end, e.timeBeforeFirstEmission + (e.singleParticle ? 0 : Math.min(e.lifetime ?? flightSeconds, PLAY_OUT_CAP)) + peak(e.particleLifetime));
  }
  return Math.min(PLAY_OUT_CAP, end);
}
/** A run's random seed from stable names (FNV-1a, 32 bits; never 0): the same key gives the same seed in every recording. */
export function hashSeed(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
  return h >>> 0 || 1;
}
/**
 * How long a system plays on its own, read from the asset: the latest any emitter's last particle dies (a single particle is
 * born at its emitter's start, a stream emits until its emitter's end time). Null when an emitter never ends (a loop): such
 * a system has no own end. At most 10 s, a cue's longest. A cue with `ownLife` plays this long.
 */
export function ownSeconds(prepared: Pick<PreparedVfx, 'model'>): number | null {
  let end = 0;
  for (const e of prepared.model.emitters) if (!e.disabled) {
    const emits = e.singleParticle ? e.timeBeforeFirstEmission : e.lifetime;
    if (emits === null) return null;
    // A particle's life drawn from a probability table (a constant under a random multiplier) lives up to the table's most.
    const table = e.particleLifetime.tables.filter(t => t.channel === 0).map(t => Math.max(t.single, ...t.keys.flatMap(k => k.values)));
    end = Math.max(end, emits + peak(e.particleLifetime) * (table.length ? Math.max(...table) : 1));
  }
  return Math.min(10, end);
}
/**
 * The most root places one run of a system may take: a skill system's own cap (cue-overrides.ts ROOT_ROOM_MOST) or the usual
 * ROOT_PARTICLES_MOST, and a plain attack's ROOT_PARTICLES_ATTACK_MOST.
 */
export function rootRoomMost(system: string, skill: boolean): number {
  return skill ? ROOT_ROOM_MOST[system] ?? ROOT_PARTICLES_MOST : ROOT_PARTICLES_ATTACK_MOST;
}
/** A cue with `ownLife` lasts its system's own time (ownSeconds) once the system is loaded; any other cue is unchanged. */
export function withOwnLife<T extends Pick<TimelineCue, 'ownLife' | 'duration'>>(cue: T, prepared: Pick<PreparedVfx, 'model'> | undefined): T {
  const own = cue.ownLife && prepared ? ownSeconds(prepared) : null;
  return own === null || own <= 0 ? cue : { ...cue, duration: own };
}
/** The seed of a beam row split from a flight row seeded `flight`: fixed by it, and apart from every other row's. */
export function beamSeed(flight: number): number {
  return (Math.imul(flight, 0x9e3779b1) ^ 0x5bd1e995) >>> 0 || 1;
}
/** An anchor that follows `live` until `hold` freezes it where it stands then. */
function holdable(live: Anchor): { anchor: Anchor; hold: () => void } {
  let at: ReturnType<Anchor['originAt']> | null = null, basis: Float32Array | null = null;
  return {
    anchor: { originAt: time => at ?? live.originAt(time), basisInto: (time, out) => { if (basis) { out.set(basis); return out; } return live.basisInto(time, out); } },
    hold: () => { if (at) return; at = live.originAt(0); basis = live.basisInto(0, new Float32Array(9)); },
  };
}
export function createLtkRuntime(library: VfxLibrary, scene: Object3D, findUnit: (id: string) => VfxUnit | undefined, options: { budget?: { live: number; max: number }; renderer?: WebGLRenderer; floors?: () => readonly Object3D[];
  /** The board's cell geometry, for a row projectile that runs to the end of its row (TimelineCue.rowToEnd). */
  board?: () => RowBoard | null;
  /** The nearest live foe of a caster, for a cast on itself (Irelia's W): its cast-start then faces that foe. */
  foe?: (sourceId: string) => Object3D | null;
  /** False hides every host-body overlay (attached mesh): reduced motion, `?skillfx=off`. Omitted means shown. */
  attachedLayers?: () => boolean;
  /** Tests only: a lower screen cap than ATTACHED_LAYER_CAP, to exercise what happens over it. */
  layerCap?: number;
  /**
   * The rule tick of the event the host is playing now (undefined outside one): part of every row's seed (seedOf), so a
   * run's random shape depends on what it is and when the rules sent it, never on load order or what else played.
   */
  tick?: () => number | undefined } = {}) {
  let clock = 0, closed = false, plays = 0;
  /**
   * Rows queued on the current tick by their seed key (seedOf), for the k-th of a key to differ from the first. Cleared when
   * the tick changes and by clear().
   */
  const seedKeys = new Map<string, number>();
  /** perStrike tickCap: rows of each capped system queued on the current rule tick (capTick). */
  let capTick: number | undefined; const capCounts = new Map<string, number>();
  let seedTick: number | undefined;
  /**
   * A row's seed, taken when it is queued (not when it starts, which waits on room and loading): its system, its source,
   * its target (or board point), the action, the host's event tick, and how many rows of that same key this tick queued
   * before it (Fable 11-17: two hits of one system on one target on one tick must not look alike).
   */
  const seedOf = (spawn: TimelineSpawn) => {
    const tick = options.tick?.();
    if (tick !== seedTick) { seedKeys.clear(); seedTick = tick; }
    const key = `${spawn.system}|${spawn.sourceId}|${spawn.targetId ?? spawn.point?.join(',') ?? ''}|${spawn.action ?? 'cast'}|${spawn.variant ?? ''}|${tick ?? '-'}`;
    const n = seedKeys.get(key) ?? 0; seedKeys.set(key, n + 1);
    return hashSeed(`${key}#${n}`);
  };
  /**
   * The seed each started flight row (Waiting.part 'flight') took, by its together key, for its beam row to derive its
   * own from: the pair keeps one shape between its flight and its beams.
   */
  const flightSeeds = new Map<string, number>();
  const layerCap = options.layerCap ?? ATTACHED_LAYER_CAP;
  const waiting: Waiting[] = [], running = new Set<Running>(), warming = new Map<string, Promise<void>>(), catalogs = new Map<string, VfxLibrary>();
  const claimBuf: (StencilClaim & { material: Material })[] = [];
  const layerBuf: { key: string; draws: AttachedDraw[]; rank: number; started: number; system: string }[] = [];
  const attachedStats = { capEvents: 0, cappedFrames: 0, peakLayers: 0 };
  let capped = false;
  const liveFx: { passes: LtkPassFlags }[] = [];
  const slots = ROOT_PARTICLES + CHILD_PARTICLES;
  /**
   * Slots each system needs: measured when its champion warms (measurePeak; in place, or a projectile cue's system in
   * flight over MEASURE_FLIGHT), then raised by what each finished
   * play held. A first play used to reserve the full 250 instead: six systems filled the shared 1500, so a first cast
   * dropped whatever came seventh (Vi's row shockwave, 11-12).
   */
  const needs = new Map<string, number>();
  /** The camera of the latest update, which a cue's camera pitch (TimelineCue.cameraPitch) follows every frame. */
  let viewCamera: Camera | null = null;
  const viewPosition = new Vector3(), viewForward = new Vector3();
  const cameraView = (): CameraView | null => {
    if (!viewCamera) return null;
    viewCamera.getWorldPosition(viewPosition); viewCamera.getWorldDirection(viewForward);
    return { position: [viewPosition.x, viewPosition.y, viewPosition.z], forward: [viewForward.x, viewForward.y, viewForward.z] };
  };
  /**
   * Each system's child room, measured when its champion warms (measureChildren): a run gets what its system's children
   * take rather than one flat CHILD_PARTICLES, bounded by CHILD_ROOM_CAP and CHILD_COUNT_CAP. The shared budget still
   * admits every run. `childLive` is the child particles a run of the system holds at most, which its reserve adds.
   */
  const rooms = new Map<string, ChildRoom>(), childLive = new Map<string, number>();
  /** Root places of each system that measures more than ROOT_PARTICLES (rootRoomOf); absent means ROOT_PARTICLES. */
  const roots = new Map<string, number>();
  /** `children`: the child particles the system holds at most, or true for a system with children never measured. */
  const reserveOf = (peak: number, children: number | boolean, margin = 1.25) => Math.min(slots, Math.max(MIN_RESERVE, Math.ceil(peak * margin)
    + (children === true ? CHILD_PARTICLES : children === false ? 0 : Math.ceil(children * margin))));
  const reserveFor = (system: string) => needs.get(system) ?? slots;
  // Rec-only probe (not for merge): at a drop of a watched system, every run's reserve against what it has live, by system
  // and source, with the budget and the waiting line.
  const DROP_WATCH = new Set(['1ae6ef1d']);
  const dumpDrop = (system: string) => {
    if (!DROP_WATCH.has(system) || LTK_RUN_STATS.dropDump.length >= 40) return;
    const by = new Map<string, { system: string; source: string; runs: number; reserved: number; live: number; letGo: number }>();
    for (const run of running) {
      const key = `${run.system} ${run.source}`, row = by.get(key) ?? { system: run.system, source: run.source, runs: 0, reserved: 0, live: 0, letGo: 0 };
      row.runs++; row.reserved += run.reserved;
      row.live += run.fx.driver.pool.count + (run.fx.children ? run.fx.driver.childRoom().particles : 0);
      if (run.heldRest !== undefined) row.letGo++;
      by.set(key, row);
    }
    const rows = [...by.values()].sort((a, b) => b.reserved - a.reserved);
    LTK_RUN_STATS.dropDump.push({ system, clock: +clock.toFixed(3), frame: LTK_RUN_STATS.renderFrames, budget: options.budget ? { live: options.budget.live, max: options.budget.max } : null,
      reservedNow: reservedNow(), waiting: waiting.length, waitingSystems: [...new Set(waiting.map(w => w.spawn.system))].slice(0, 20), rows: rows.slice(0, 30),
      need: Object.fromEntries([...new Set(rows.map(r => r.system))].map(id => [id, needs.get(id) ?? null])) });
  };
  const reservedNow = () => { let sum = 0; for (const run of running) sum += run.reserved; return sum; };
  /**
   * A run playing out that gives way to a newcomer lacking room. A listed projectile marked `hold` (cue-overrides.ts
   * PLAY_OUT_SYSTEMS) does not: playing out it is weighed only by the usual eviction, at its own importance.
   */
  const yields = (run: Running) => !!run.ending && !run.playOutEnd?.hold;
  /** A run that plays out reaches its end: it stops emitting and stays until played out, by its own end or PLAY_OUT_CAP. */
  const beginEnding = (run: Running) => {
    run.fx.stop(); run.ending = true; run.heldAtEnd = run.reserved;
    const own = run.playOutEnd;
    run.until = clock + (own?.seconds ?? PLAY_OUT_CAP);
    if (own) run.fx.endWithin(own.seconds, own.fade);
  };
  /**
   * The system slots in use, as MAX_LTK_SYSTEMS and LTK_PASS_DEGRADE_AT count them: the runs of one together group
   * (Vi's two row shockwaves, a beam and its flight) are one slot. Particles still count per run (reservedNow).
   * 11-13 audit: Vi's row pair needed two slots in one frame, never found them in an 8 v 8, and never started.
   */
  // The runs that take no system slot (OFF_SLOT_MAX), each with its kind: hold tails, long runs past their opening, and the
  // rows of a fan-out after its first.
  const offSlot = () => {
    let first: Map<string, Running> | undefined;
    for (const run of running) if (run.fan) { const at = (first ??= new Map()).get(run.fan); if (!at || run.started < at.started) first.set(run.fan, run); }
    let off: { run: Running; kind: 'tail' | 'long' | 'fan' }[] | undefined;
    for (const run of running) {
      if (run.ending && run.playOutEnd?.hold) (off ??= []).push({ run, kind: 'tail' });
      else if (!run.ending && run.span >= LONG_RUN_SECONDS && clock - run.started >= LONG_RUN_OPEN) (off ??= []).push({ run, kind: 'long' });
      else if (run.fan && !run.strike && first!.get(run.fan) !== run) (off ??= []).push({ run, kind: 'fan' });
    }
    return off ? new Map(off.sort((a, b) => a.run.started - b.run.started).slice(0, OFF_SLOT_MAX).map(({ run, kind }) => [run, kind])) : null;
  };
  /** `passes`: the count for LTK_PASS_DEGRADE_AT, where only hold tails stay out (long runs and fan-out rows count). */
  const slotsNow = (passes = false) => { let n = 0; const groups = new Set<string>(), off = offSlot();
    let firstStrike: Map<string, Running> | undefined;
    if (!passes) for (const run of running) if (run.strike && run.fan) { const at = (firstStrike ??= new Map()).get(run.fan); if (!at || run.started < at.started) firstStrike.set(run.fan, run); }
    for (const run of running) { const kind = off?.get(run); if (kind && (!passes || kind === 'tail')) continue;
      // A perStrike cast's rows past its first take no slot (Fable 11-19): their number is bounded by the cue's shown and
      // tickCap instead, and every one of them still needs particle room (crowded's budget check).
      if (!passes && run.strike && run.fan && firstStrike!.get(run.fan) !== run) continue;
      if (run.together) { if (groups.has(run.together)) continue; groups.add(run.together); } n++; } return n; };
  /**
   * The runs whose end frees no system slot: the off-slot room (OFF_SLOT_MAX) and the rows of a perStrike fan while two or
   * more are left. A newcomer short of slots never ends one to get in (Fable 11-19: Heimerdinger's decorative rocket hits
   * would be ended for nothing).
   */
  const slotFree = () => { const free = new Set<Running>(offSlot()?.keys() ?? []);
    // A perStrike fan holds its one slot while any of its rows is left: ending any row of a fan with two or more frees
    // nothing (ending its first only hands the slot to the next one, and a newcomer would end them all for no room).
    const strikes = new Map<string, Running[]>();
    for (const run of running) if (run.strike && run.fan) (strikes.get(run.fan) ?? strikes.set(run.fan, []).get(run.fan)!).push(run);
    for (const rows of strikes.values()) if (rows.length > 1) for (const run of rows) free.add(run);
    return free; };
  /** A run that gives way or is evicted takes the rest of its together group with it: half a pair never stays. */
  // Slots held by runs at a dead target's place, counted as slotsNow() counts them (a together group is one slot).
  const spareSlots = () => { let n = 0; const groups = new Set<string>();
    for (const run of running) if (run.atPlace) { if (run.together) { if (groups.has(run.together)) continue; groups.add(run.together); } n++; } return n; };
  /**
   * A decorative run a plain attack or a place's run may end (Fable 11-18): one its cue ranked decorative (Malzahar's 3-star
   * edges) or one that is not a cast's (a passive glow). A cast's own short flourish (Ambessa's chain swipe, a cast-start
   * under CAST_BODY_SECONDS) is the skill showing: only a hit or a body may still end it, as before.
   */
  const yieldsToAttack = (run: Running) => run.importance === 'decorative' && !run.persistent && (!!run.ranked || run.action !== 'cast');
  const countYield = (system: string) => { LTK_RUN_STATS.yielded[system] = (LTK_RUN_STATS.yielded[system] ?? 0) + 1; if (LTK_RUN_STATS.yieldTimes.length < 500) LTK_RUN_STATS.yieldTimes.push(clock); };
  const leave = (run: Running) => { for (const other of [...running]) if (other === run || (run.together && other.together === run.together)) { release(other); running.delete(other); } };
  const passes = options.renderer ? createVfxPasses(options.renderer, options.floors) : null;
  /** Finished systems wait here, keyed like their next cast, instead of rebuilding buffers. */
  const spareFx: LtkParticles[] = [];
  const SPARE_FX = 8;
  const release = (run: Running, retire = false) => {
    run.fx.object.removeFromParent();
    if (options.budget) options.budget.live -= run.reserved;
    // A play that ran to its end shows what the system needs; a cut-short play may not have peaked yet. The need only
    // grows: a low-peaking seed or a shorter cue on a shared system (Zyra's 857fe049 at 0.6 and 0.7 s) never lowers it.
    if (run.fx.finished) {
      const key = run.need ?? run.system;
      const kids = run.fx.children ? Math.max(childLive.get(key) ?? 0, run.fx.childPeak) : 0;
      if (run.fx.children) childLive.set(key, kids);
      needs.set(key, Math.max(needs.get(key) ?? 0, reserveOf(run.fx.peak, run.fx.children && !rooms.has(key) ? true : kids, RESERVE_MARGIN[run.system])));
    }
    if (retire) { run.fx.dispose(); return; }
    // Least recently parked goes first: a full pool keeps the newest finished systems.
    while (spareFx.length >= SPARE_FX) spareFx.shift()!.dispose();
    spareFx.push(run.fx);
  };
  const drainSpare = () => { for (const fx of spareFx) fx.dispose(); spareFx.length = 0; };
  /** Seeds kept for a beam row that no longer waits (dropped with its target, or cleared) are let go. */
  const pruneFlightSeeds = () => { for (const key of flightSeeds.keys()) if (!waiting.some(row => row.together === key)) flightSeeds.delete(key); };
  const clear = (preserveWorldEffects = false) => {
    for (let at = waiting.length - 1; at >= 0; at--) if (!preserveWorldEffects || !waiting[at].persistent) waiting.splice(at, 1);
    pruneFlightSeeds(); seedKeys.clear(); seedTick = undefined;
    // The perStrike tick caps count per rule tick; a new combat restarts its ticks, so a count from the last one never carries.
    capCounts.clear(); capTick = undefined;
    for (const run of running) if (!preserveWorldEffects || !run.persistent) { release(run, true); running.delete(run); }
    if (!preserveWorldEffects) drainSpare();
  };
  const critFlashesOut = () => {
    let out = 0;
    for (const run of running) if (run.system === CRIT_ATTACK_HIT.crit) out++;
    for (const wait of waiting) if (wait.spawn.system === CRIT_ATTACK_HIT.crit) out++;
    return out;
  };
  const warm = (champion: string) => {
    if (closed) return Promise.resolve();
    const held = warming.get(champion); if (held) return held;
    const pending = library.champion(champion).then(async catalog => {
      if (closed || !catalog) return;
      catalogs.set(champion, catalog);
      const own = Object.entries(catalog.index?.skills ?? {}).filter(([key]) => key === champion || key.startsWith(champion + '-')).flatMap(([, list]) => list ?? []);
      // A crit plays its attack as critAttack does (CRIT_ATTACK_HIT): those systems are loaded and measured with their cues.
      const cues = [...own, ...critAttack(champion, own.filter(cue => (cue.action ?? 'cast') === 'attack'), true, id => !!catalog.index?.systems[id])
        .filter(cue => !own.includes(cue))];
      await Promise.allSettled([...new Set(cues.map(cue => cue.system))].map(id => catalog.load(id)));
      // Each system's first play reserves what it was measured to hold over its longest cue (stopped where that cue stops).
      // One system per task: a champion's whole set took up to about 50 ms on the 11-12 Linux box, so it never runs in one go.
      // A system played at a lower density (TimelineCue.density) is measured and reserved apart at it (needKey).
      for (const key of new Set(cues.map(needKey))) {
        await new Promise(resolve => setTimeout(resolve, 0));
        const own = cues.filter(cue => needKey(cue) === key), id = own[0]!.system, loaded = catalog.get(id);
        if (closed || needs.has(key) || !loaded || loaded.empty) continue;
        const prepared = withThin(withDensity(own[0]!.hideSilent && own[0]!.hide?.length ? withHidden(loaded, own[0]!.hide, true) : loaded, own[0]!.density), own[0]!.thin);
        const longest = own.map(cue => withOwnLife(cue, prepared)).reduce((best, cue) => cue.duration > best.duration ? cue : best);
        const stopAt = longest.fadeOut ? undefined : longest.stopAfter;
        // A missile stops emitting where it lands, so its children are measured stopped at its flight.
        const kids = measureChildren(prepared, Math.min(longest.duration, 10), longest.event === 'projectile' && longest.travelSeconds ? longest.travelSeconds : stopAt);
        if (kids) { rooms.set(key, childRoomOf(kids)); childLive.set(key, kids.particles); }
        // A system that measures more than ROOT_PARTICLES without a limit runs with the room it needs (rootRoomOf) and reserves
        // what it holds there, a skill's up to ROOT_PARTICLES_MOST (or its own ROOT_ROOM_MOST) and a plain attack's up to ROOT_PARTICLES_ATTACK_MOST. A
        // projectile cue's system is measured in flight (MEASURE_FLIGHT), where its trails emit by distance (11-16).
        const skill = cues.some(cue => cue.system === id && !((cue.action ?? 'cast') === 'attack' && !cue.variant));
        const most = rootRoomMost(id, skill);
        const flying = cues.find(cue => cue.system === id && cue.event === 'projectile' && !cue.stationary && cue.travelSeconds);
        const travel = flying?.travelSeconds, scale = flying ? (flying.scale ?? 1) * cueSize(flying) : 1;
        const seconds = Math.min(longest.duration, 10);
        const unlimited = measurePeak(prepared, seconds, stopAt, most, travel, scale), wide = rootRoomOf(unlimited, most);
        if (wide > ROOT_PARTICLES) roots.set(key, wide);
        // A room at or past what it measured holds that measure again; only a room the limit cut short is measured anew.
        const peak = wide >= unlimited ? unlimited : measurePeak(prepared, seconds, stopAt, wide, travel, scale);
        needs.set(key, reserveOf(peak, kids ? kids.particles : prepared.drawn.some(definition => !!definition.path), RESERVE_MARGIN[id]));
      }
    }).catch(() => { /* No replacement until every system of the action is usable. */ });
    LTK_WARMING.pending++; void pending.finally(() => { LTK_WARMING.pending--; });
    warming.set(champion, pending); return pending;
  };
  // Where a cue meets its target, as a world point: the way LtkPlayOptions.snapshotTargets takes it.
  const placeOf = (unit: VfxUnit, spawn: TimelineSpawn): WorldPoint => boneWorld(unit, spawn.event === 'hit' ? spawn.bone : spawn.targetBone);
  const boneWorld = (unit: VfxUnit, bone: string | undefined): WorldPoint => {
    const engine = unitAnchor(unit.root, unit.body, bone).originAt(0);
    return [engine[0] * AXIS_SIGN[0] * FX_SCALE, engine[1] * FX_SCALE, engine[2] * FX_SCALE];
  };
  // An outliving projectile (Waiting.outlives) whose caster is going: it keeps where its cue bone stands now, and flies from there.
  const keepLaunch = (row: Waiting, unit: VfxUnit | undefined): boolean => {
    if (!row.outlives) return false;
    if (!row.from && unit && !unit.disposed) row.from = boneWorld(unit, row.spawn.bone);
    return !!row.from;
  };
  // A cast's hit or projectile still plays where a dead target stood, and so does an empowered attack's (a variant: Twitch's
  // bolts after his cast, Zeri's third shot; Fable 11-13, a killing bolt drew nothing). A plain attack, a link, a state its
  // target carries (TimelineCue.livingTarget), and a cue on the caster itself (it goes with the caster) do not.
  const keepsPlace = (spawn: TimelineSpawn) => ((spawn.action ?? 'cast') !== 'attack' || !!spawn.variant) && (spawn.event === 'hit' || spawn.event === 'projectile')
    && !spawn.livingTarget && spawn.targetId !== spawn.sourceId;
  type Placed = { spawn: TimelineSpawn; snapshot?: WorldPoint; place?: WorldPoint; atPlace?: boolean };
  /**
   * Which of a cast's spawns play, and at what. A living target is followed as before, with its place noted for a cast cue;
   * a dead target whose unit is still there gets each cast cue at its place now; a target whose unit is gone loses its rows.
   * `snapshotAll` (LtkPlayOptions.snapshotTargets) takes every target's place now, alive or not. Null: the cast has
   * targets and none of them is usable.
   */
  const placeTargets = (spawns: readonly TimelineSpawn[], snapshotAll: boolean, skipped: { system: string; reason: LtkSkipReason }[]): Placed[] | null => {
    const placed: Placed[] = []; let aimed = false, usable = false;
    for (const spawn of spawns) {
      if (spawn.targetId === undefined) { placed.push({ spawn }); continue; }
      aimed = true;
      const target = findUnit(spawn.targetId);
      if (!target || target.disposed) { skipped.push({ system: spawn.system, reason: 'target-gone' }); continue; }
      if (snapshotAll) placed.push({ spawn, snapshot: placeOf(target, spawn) });
      else if (target.alive) placed.push(keepsPlace(spawn) ? { spawn, place: placeOf(target, spawn) } : { spawn });
      else if (keepsPlace(spawn)) placed.push({ spawn, snapshot: placeOf(target, spawn), atPlace: true });
      else { skipped.push({ system: spawn.system, reason: 'target-dead' }); continue; }
      usable = true;
    }
    return aimed && !usable ? null : placed;
  };

  // A waiting row at a dead target's place: taken so when the cast played (Waiting.atPlace), or its target has died since.
  const placeRow = (row: Waiting) => {
    if (row.atPlace) return true;
    if (!row.place || row.snapshot || !row.spawn.targetId) return false;
    const unit = findUnit(row.spawn.targetId);
    return !unit?.alive || !!unit.disposed;
  };
  const enqueue = (champion: string, variant: string, sourceId: string, targetIds: readonly string[], action: 'cast' | 'attack', group?: string, partialTargets = false): boolean => {
      if (closed) return false;
      void warm(champion);
      const catalog = catalogs.get(champion) ?? library;
      const available = catalog.index?.skills[variant];
      const cues = selectTimeline(champion, available?.filter(cue => (cue.action ?? 'cast') === action), id => !!catalog.get(id), !!available);
      if (cues) warnVariantUnsupported(variant, cues);
      const source = findUnit(sourceId);
      if (!cues) return refuse('not-ready');
      if (!source?.alive || source.disposed) return refuse('caster-dead');
      const { spawns, unsupported } = mapSkillTimeline(cues, sourceId, targetIds);
      // A cue the timeline cannot map is played without, never the whole cast (Fable 11-13).
      const skipped = unsupported.map(({ cue, reason }) => ({ system: cue.system, reason: reason as LtkSkipReason }));
      if (!spawns.length) return refuse('nothing-left');
      const living = (spawn: TimelineSpawn) => {
        if (spawn.targetId === undefined) return true;
        const target = findUnit(spawn.targetId);
        return !!target?.alive && !target.disposed;
      };
      // The legacy action stays atomic: one dead target keeps the handwritten fallback.
      // A variant takeover plays as play() does: a dead target's cast cues at its place, a gone target's rows dropped.
      if (!partialTargets && spawns.some(spawn => !living(spawn))) return refuse('no-target');
      const chosen = partialTargets ? placeTargets(spawns, false, skipped) : spawns.map(spawn => ({ spawn }) as Placed);
      if (!chosen) return refuse('no-target');
      if (!chosen.length) return refuse('nothing-left');
      if (waiting.length + chosen.length > MAX_LTK_QUEUED) return refuse('queue-full');
      countSkips(skipped);
      for (const { spawn, snapshot, place, atPlace } of chosen) waiting.push({ at: clock + spawn.delay, spawn, seed: seedOf(spawn), library: catalog, group, ...(snapshot ? { snapshot } : {}), ...(place ? { place } : {}), ...(atPlace ? { atPlace } : {}) });
      return true;
  };
  return {
    warm,
    /** Variants live inside the champion's own catalogue; no global ID flattening. */
    playVariant(champion: string, variant: string, sourceId: string, targetIds: readonly string[] = [], group?: string): boolean {
      return enqueue(champion, variant, sourceId, targetIds, 'cast', group, true);
    },
    stopGroup(group: string) {
      for (let at = waiting.length - 1; at >= 0; at--) if (waiting[at].group === group) waiting.splice(at, 1);
      for (const run of running) if (run.group === group) { run.fx.stop(); run.until = Math.min(run.until, clock + .5); }
    },
    /** True means every active cue is covered and queued. Partial/unsupported actions
     * return false without enqueueing anything, so the host runs its entire fallback. Which cues a cast plays comes from
     * the rule's cast event (`extra.branch`), never from a count. */
    play(champion: string, sourceId: string, targetIds: readonly string[], action: TimelineAction = 'cast', extra?: TimelineVariant | LtkPlayOptions): boolean {
      if (closed) return false;
      void warm(champion);
      const context: LtkPlayOptions = extra !== undefined && typeof extra !== 'string' ? extra : {};
      const form = typeof extra === 'string' ? extra : context.variant;
      const catalog = catalogs.get(champion) ?? library;
      const skill = context.skill ?? champion;
      if (skill !== champion && !skill.startsWith(champion + '-')) return false;
      const available = catalog.index?.skills[skill];
      let selected = available?.filter(cue => (cue.action ?? 'cast') === action
        && cue.variant === form
        && (cue.branch === undefined || cue.branch === context.branch)
        && (!context.boardOnly || cue.location === 'board'));
      selected = selected?.map(cue => cue.ownLife ? withOwnLife(cue, catalog.get(cue.system)) : cue);
      if (context.hold !== undefined) {
        const { until, fade } = context.hold;
        if (!(Number.isFinite(until) && Number.isFinite(fade) && fade > 0 && until > fade && until <= 10)) return false;
        selected = selected?.map(cue => {
          const end = until - cue.delay;
          if (!(end > fade)) return cue;
          return { ...cue, duration: end, stopAfter: end - fade, fadeOut: true, lifeTo: end,
            ...(cue.event === 'projectile' && cue.travelSeconds !== undefined ? { travelSeconds: end } : {}) };
        });
      }
      if (context.channelSeconds !== undefined) {
        if (!Number.isFinite(context.channelSeconds) || context.channelSeconds <= 0 || context.channelSeconds > 10) return false;
        const end = context.channelSeconds;
        selected = selected?.map(cue => cue.stopAfter === undefined ? cue : { ...cue,
          duration: Math.min(10, Math.max(0, end - cue.delay) + .5), stopAfter: Math.max(0, end - cue.delay) });
      }
      if (context.release !== undefined) {
        const { atSeconds: at, clipSeconds: clip, tailSpeed: tail } = context.release;
        if (![at, clip, tail].every(Number.isFinite) || at < 0 || clip <= 0 || tail <= 0) return false;
        selected = selected?.map(cue => (cue.action ?? 'cast') === 'attack' ? { ...cue, delay: releaseCueDelay(cue, { atSeconds: at, clipSeconds: clip, tailSpeed: tail }) } : cue);
      } else if (context.releaseShift !== undefined) {
        if (!Number.isFinite(context.releaseShift)) return false;
        const shift = Math.min(2, Math.max(-2, context.releaseShift));
        selected = selected?.map(cue => (cue.action ?? 'cast') === 'attack' ? { ...cue, delay: Math.max(0, cue.delay + shift) } : cue);
      }
      const beforeLanding = selected;
      if (context.landing !== undefined) {
        if (!Number.isFinite(context.landing.seconds) || context.landing.seconds < 0 || context.landing.seconds > 5) return false;
        selected = selected && landingCues(selected, context.landing);
      }
      if (context.critFlash && critFlashesOut() >= CRIT_FLASH_MAX) return false;
      // A crit plays its attack as critAttack does; its crit flash only while fewer than CRIT_FLASH_MAX of them are out.
      if (context.crit && action === 'attack' && selected) selected = critAttack(champion, selected, critFlashesOut() < CRIT_FLASH_MAX, id => !!catalog.get(id));
      if (context.projectileScale !== undefined) {
        if (!Number.isFinite(context.projectileScale) || context.projectileScale < 0.2 || context.projectileScale > 3) return false;
        const by = context.projectileScale;
        selected = selected?.map(cue => cue.event === 'projectile' || cue.event === 'hit' ? { ...cue, scale: (cue.scale ?? 1) * by } : cue);
      }
      if (context.delay !== undefined) {
        if (!Number.isFinite(context.delay) || context.delay < 0 || context.delay > 2) return false;
        const shift = context.delay;
        selected = selected?.map(cue => ({ ...cue, delay: cue.delay + shift }));
      }
      const cues = selectTimeline(champion, selected, id => !!catalog.get(id), !!available);
      const source = findUnit(sourceId);
      if (!cues) {
        // Readiness first: a play whose cues are not all loaded is refused 'not-ready' (the host plays its own effect), as before.
        // Only when every cue was ready and the landing's phase left none is the phase empty (LTK_RUN_STATS.emptyPhase).
        const ready = !!available && !!beforeLanding?.length && beforeLanding.every(cue => !!catalog.get(cue.system));
        if (ready && context.landing !== undefined && selected?.length === 0) {
          const key = `${champion} ${context.landing.phase ?? 'landing'}`;
          LTK_RUN_STATS.emptyPhase[key] = (LTK_RUN_STATS.emptyPhase[key] ?? 0) + 1;
          if (context.landing.phase === 'windup') return true;
          return refuse('nothing-left');
        }
        return refuse('not-ready');
      }
      const mapped = mapSkillTimeline(cues, sourceId, targetIds, context.board, context.strikePlan);
      const facing = context.boardFacing;
      // A board cue with boardShift plays that many board cells along the row (world X) from the play's board point.
      const geometry = mapped.spawns.some(spawn => spawn.boardShift) ? options.board?.() ?? null : null;
      const shiftCell = geometry ? Math.sqrt(3) * geometry.radius : BOARD_CELL;
      const shifted = mapped.spawns.map(spawn => spawn.point && spawn.boardShift
        ? { ...spawn, point: [spawn.point[0] + spawn.boardShift * shiftCell, spawn.point[1], spawn.point[2]] as WorldPoint } : spawn);
      const faced = facing ? shifted.map(spawn => spawn.point && spawn.location === 'board' ? { ...spawn, facing } : spawn) : shifted;
      // A cue the timeline cannot map (timeline.ts unsupported) is played without; the rest of the cast plays (Fable 11-13:
      // one such cue sent the whole cast back to the host's own effect).
      const skipped = mapped.unsupported.map(({ cue, reason }) => ({ system: cue.system, reason: reason as LtkSkipReason }));
      // Targets: a living one is followed, a dead one whose unit is still there gets the cast's hits and projectiles at its
      // place, a gone one loses its rows (placeTargets). The cast is refused only when none of its targets is usable, or
      // nothing is left of it, or its caster is dead and it rides on the caster.
      const spawns = placeTargets(faced, !!context.snapshotTargets, skipped);
      if (!spawns) return refuse('no-target');
      if (!spawns.length) return refuse('nothing-left');
      const independent = spawns.every(({ spawn: s }) => s.point && s.event !== 'projectile');
      // A dead caster drops only cues anchored on that caster. Target hits and board points still enqueue.
      if (spawns.some(({ spawn }) => needsLivingSource(spawn)) && (!source?.alive || source.disposed)) return refuse('caster-dead');
      // A flying projectile whose system draws beams plays as two rows (beamSplit): the flight as cued, the beams pinned
      // to the caster for their own life. They start together or not at all. Both rows keep their spawn's place
      // (placeTargets), so a dead target's flight and beam are both at its place, and both spare (Waiting.atPlace).
      const rows: (Placed & { part?: 'flight' | 'beam'; together?: string })[] = [];
      for (const placed of spawns) {
        const { spawn } = placed;
        const loaded = spawn.event === 'projectile' && !spawn.stationary && !spawn.rowSide && !spawn.fromAbove && !Object.hasOwn(UNPINNED_BEAM_SYSTEMS, spawn.system)
          ? catalog.get(spawn.system) : undefined;
        const split = loaded ? beamSplit(spawn.hide ? withHidden(loaded, spawn.hide) : loaded) : null;
        if (!split) { rows.push(placed); continue; }
        const together = spawn.together ? undefined : `beam${rows.length}`;
        if (split.flight) rows.push({ ...placed, part: 'flight', together });
        rows.push({ ...placed, spawn: { ...spawn, duration: beamSeconds(split.beam, spawn.travelSeconds ?? spawn.duration), stopAfter: undefined, fadeOut: undefined },
          part: 'beam', together: split.flight ? together : undefined });
      }
      // A perStrike cue's tickCap (TimelineCue.perStrike): at most that many of its rows queued on one rule tick, across every
      // caster; the strikes past it play nothing of that cue. Left out on purpose, so not counted as drops.
      const tick = options.tick?.();
      if (tick !== capTick) { capCounts.clear(); capTick = tick; }
      const capped = tick === undefined ? rows : rows.filter(({ spawn }) => {
        const most = spawn.perStrike?.tickCap;
        if (most === undefined) return true;
        const used = capCounts.get(spawn.system) ?? 0;
        if (used >= most) return false;
        capCounts.set(spawn.system, used + 1); return true;
      });
      rows.splice(0, rows.length, ...capped);
      if (waiting.length + rows.length > MAX_LTK_QUEUED) return refuse('queue-full');
      countSkips(skipped);
      const play = ++plays;
      // One cue on several targets (a row each, two targets or more) is a fan-out: its rows after the first take no system slot
      // (OFF_SLOT_MAX). A perStrike cue's rows count one per strike, so strikes on one target fan out too.
      const fanned = new Map<string, Set<string>>();
      // A plan's board rows (a gate each) have no target: they fan out by strike.
      for (const { spawn, together } of rows) if ((spawn.targetId !== undefined || spawn.strike !== undefined) && !together && !spawn.together) {
        let targets = fanned.get(spawn.system); if (!targets) fanned.set(spawn.system, targets = new Set()); targets.add(spawn.strike !== undefined ? `${spawn.targetId ?? ''}#${spawn.strike}` : spawn.targetId!); }
      for (const { spawn: cued, snapshot: taken, place, atPlace, part, together } of rows) {
        let spawn = cued;
        const fan = (spawn.targetId !== undefined || spawn.strike !== undefined) && !together && !spawn.together && (fanned.get(spawn.system)?.size ?? 0) > 1 ? `${play}:${spawn.system}` : undefined;
        let snapshot = taken;
        if (!snapshot && spawn.lineCells && spawn.targetId) {
          // A ground line is cast at a place (TimelineCue.lineCells): where its target stands when the cast comes, kept,
          // so a cast that kills its target still draws its line (11-13, Gangplank's killing slash drew nothing).
          const unit = findUnit(spawn.targetId);
          if (unit && !unit.disposed) snapshot = standingPoint(unit.root);
        }
        // A projectile from the primary target's place (TimelineCue.fromPrimary) takes that place now: the main bomb that lands
        // there may kill it first. Without that unit it does not play.
        const fromUnit = spawn.fromId !== undefined ? findUnit(spawn.fromId) : undefined;
        const from = spawn.fromPoint ?? (spawn.event === 'projectile' && context.fromPoint ? context.fromPoint : fromUnit && !fromUnit.disposed ? spawn.fromBone ? bonePoint(fromUnit.root, fromUnit.body, spawn.fromBone) : standingPoint(fromUnit.root) : undefined);
        if (spawn.fromId !== undefined && !from) continue;
        // A flight the rule timed (LtkPlayOptions.flightSeconds), else one by distance (TimelineCue.flightTicks), from where
        // caster and target stand now.
        if (context.flightSeconds !== undefined) spawn = withFlightSeconds(spawn, context.flightSeconds);
        else if (spawn.flightTicks) {
          const caster = findUnit(spawn.sourceId), aimed = spawn.targetId ? findUnit(spawn.targetId) : undefined;
          const to = snapshot ?? (aimed && !aimed.disposed ? standingPoint(aimed.root) : undefined);
          spawn = withFlight(spawn, caster && !caster.disposed && to ? flightCells(standingPoint(caster.root), to, options.board?.() ?? null) : null);
        }
        // Flown in and waiting (TimelineCue.arriveShare), whatever timed the flight.
        if (context.arriveShare !== undefined && spawn.event === 'projectile') spawn = { ...spawn, arriveShare: context.arriveShare };
        if (context.aimPoint && spawn.event === 'cast-start') spawn = { ...spawn, aimPoint: context.aimPoint };
        waiting.push({ at: clock + spawn.delay, spawn, seed: seedOf(spawn), library: catalog, snapshot, persistent: independent && context.persistAcrossPhase, ...(context.cancelWithSource ? { withSource: true } : {}), ...(context.outlivesSource && spawn.event === 'projectile' ? { outlives: true } : {}), ...(from ? { from } : {}),
          ...(spawn.together ? { together: `${play}:${spawn.together}` } : together ? { together: `${play}:${together}` } : {}), ...(part ? { part } : {}),
          ...(place ? { place } : {}), ...(atPlace ? { atPlace } : {}), ...(fan ? { fan } : {}) });
      }
      return true;
    },
    /**
     * A rule says these systems of the source's are over (an ability effect ended, CUE_END_STOPS): queued rows go, running
     * ones stop emitting and leave within half a second, the way stopGroup ends them.
     */
    stopSystems(sourceId: string, systems: readonly string[]) {
      for (let at = waiting.length - 1; at >= 0; at--) if (waiting[at].spawn.sourceId === sourceId && systems.includes(waiting[at].spawn.system)) waiting.splice(at, 1);
      for (const run of running) if (run.source === sourceId && systems.includes(run.system)) { run.fx.stop(); run.until = Math.min(run.until, clock + .5); }
    },
    /**
     * As stopSystems, easing those runs out over `seconds` instead: every layer of the run fades together by the same factor
     * and keeps its colour (a stop ends each layer at its own pace, so the longest-lived layer is left alone on screen).
     */
    fadeSystems(sourceId: string, systems: readonly string[], seconds: number) {
      for (let at = waiting.length - 1; at >= 0; at--) if (waiting[at].spawn.sourceId === sourceId && systems.includes(waiting[at].spawn.system)) waiting.splice(at, 1);
      for (const run of running) if (run.source === sourceId && systems.includes(run.system) && !run.stopped) { run.fx.fade(seconds); run.fading = true; }
    },
    /**
     * Lets the held lives (cue-overrides.ts LIFE_HELD_LAYERS) of this unit's runs of these systems go now: each runs out as
     * authored, on screen, and the run ends once they have (a run with none ends half a second on, as a stop's does). Runs
     * not started yet are dropped.
     */
    letGoSystems(sourceId: string, systems: readonly string[]) {
      for (let at = waiting.length - 1; at >= 0; at--) if (waiting[at].spawn.sourceId === sourceId && systems.includes(waiting[at].spawn.system)) waiting.splice(at, 1);
      for (const run of running) if (run.source === sourceId && systems.includes(run.system)) {
        run.fx.letGo?.(); run.until = Math.min(run.until, clock + (run.heldRest !== undefined ? run.heldRest + LET_GO_SLACK : .5));
      }
    },
    /** As stopSystems, for the runs of these systems on one unit (whoever cast them): the rule's effect on that unit ended. */
    stopSystemsOn(targetId: string, systems: readonly string[]) {
      for (let at = waiting.length - 1; at >= 0; at--) if (waiting[at].spawn.targetId === targetId && systems.includes(waiting[at].spawn.system)) waiting.splice(at, 1);
      for (const run of running) if (run.target === targetId && systems.includes(run.system)) { run.fx.stop(); run.until = Math.min(run.until, clock + .5); }
    },
    /**
     * As stopSystemsOn, easing them out over `seconds` instead (a state on that unit ended: Elise's cocoon, Zyra's root). The
     * fade itself ends the run when it is over (particles.ts fade shortens the run's own duration), so `until` is left as is.
     */
    fadeSystemsOn(targetId: string, systems: readonly string[], seconds: number) {
      for (let at = waiting.length - 1; at >= 0; at--) if (waiting[at].spawn.targetId === targetId && systems.includes(waiting[at].spawn.system)) waiting.splice(at, 1);
      for (const run of running) if (run.target === targetId && systems.includes(run.system) && !run.stopped) { run.fx.fade(seconds); run.fading = true; }
    },
    /**
     * As stopSystemsOn, for a unit's own cast-starts of these systems (no target: a state it put on itself, Lux's self-cast
     * bubble). Its cues on other units are untouched.
     */
    stopSystemsOnSelf(unitId: string, systems: readonly string[]) {
      for (let at = waiting.length - 1; at >= 0; at--) { const spawn = waiting[at].spawn; if (spawn.sourceId === unitId && spawn.targetId === undefined && systems.includes(spawn.system)) waiting.splice(at, 1); }
      for (const run of running) if (run.source === unitId && run.target === undefined && systems.includes(run.system)) { run.fx.stop(); run.until = Math.min(run.until, clock + .5); }
    },
    /** End/recast releases a buff's slots before its replacement or explosion starts. */
    stopAction(sourceId: string, action: TimelineAction) {
      for (let at = waiting.length - 1; at >= 0; at--) if (waiting[at].spawn.sourceId === sourceId && (waiting[at].spawn.action ?? 'cast') === action) waiting.splice(at, 1);
      for (const run of running) if (run.source === sourceId && run.action === action) { release(run, true); running.delete(run); }
    },
    /** Like stopAction, but a running system fades out over `seconds` instead of vanishing in one frame. */
    fadeAction(sourceId: string, action: TimelineAction, seconds: number) {
      for (let at = waiting.length - 1; at >= 0; at--) if (waiting[at].spawn.sourceId === sourceId && (waiting[at].spawn.action ?? 'cast') === action) waiting.splice(at, 1);
      for (const run of running) if (run.source === sourceId && run.action === action && !run.stopped) { run.fx.fade(seconds); run.fading = true; run.until = Math.min(run.until, clock + seconds); }
    },
    /** True while a cue of this action from the source is queued or running; a stopped or fading run does not count. */
    /**
     * Seconds from an attack's start to its impact in its effects: its first flying shot's departure, else its first hit;
     * undefined when the champion's attack has neither (or its list is not loaded).
     */
    attackImpactSeconds(champion: string, variant?: TimelineVariant): number | undefined {
      const cues = (catalogs.get(champion) ?? library).index?.skills[champion]?.filter(cue => cue.action === 'attack' && cue.variant === variant);
      return (cues?.find(cue => cue.event === 'projectile' && !cue.stationary) ?? cues?.find(cue => cue.event === 'hit'))?.delay;
    },
    playing(sourceId: string, action: TimelineAction = 'cast'): boolean {
      for (const row of waiting) if (row.spawn.sourceId === sourceId && (row.spawn.action ?? 'cast') === action) return true;
      for (const run of running) if (run.source === sourceId && run.action === action && !run.stopped && !run.fading && !run.ending) return true;
      return false;
    },
    stopUnit(id: string) {
      for (let at = waiting.length - 1; at >= 0; at--) {
        const row = waiting[at];
        // A row that keeps its target's place (Waiting.place) plays there.
        if (needsLivingSource(row.spawn) && !row.withSource && row.spawn.sourceId === id && keepLaunch(row, findUnit(id))) continue;
        if (((needsLivingSource(row.spawn) || row.withSource) && row.spawn.sourceId === id) || (!row.snapshot && !row.place && row.spawn.targetId === id)) waiting.splice(at, 1);
      }
      pruneFlightSeeds();
      for (const run of running) {
        const bySource = run.boundToSource && run.source === id;
        // A pinned beam whose target died plays its own life out toward where the target fell (Fable 11-13); a cast's
        // projectile flies on to there and lands (Running.holdTarget).
        if (!bySource && run.target === id && run.holdTarget) { run.holdTarget(); run.target = undefined; continue; }
        if (!bySource && run.target !== id) continue;
        // Its tail still plays, but the finished system belongs to a gone unit: retire, never park. An overlay drawn on
        // that unit's body is not a tail: it goes now (Fable 11-11, Mordekaiser's aura on death).
        run.fx.stop(); run.stopped = true; run.bodyGone = true;
        for (const draw of run.fx.attached) draw.object.visible = false;
        if (run.group) run.until = Math.min(run.until, clock + .5);
        // A layer held until a rule event (SUSTAIN_CAPS) shows a state of this unit: with the unit gone it goes now, never
        // waiting out the long hold its cap gave it.
        if (Object.hasOwn(SUSTAIN_CAPS, run.system)) run.until = clock;
        // A listed projectile (cue-overrides.ts PLAY_OUT_SYSTEMS) plays out from here too: a killing hit lands as its unit
        // dies, and the landed projectile's tail must not go whole with it. Only those: Vi's row shockwave, accepted as it
        // is (Fable 11-13), keeps its planned end with emission stopped when its caster or target goes.
        if (run.playOutEnd && !run.ending) beginEnding(run);
      }
      // By unit id, not a lookup: the host may already have dropped the unit from its map.
      for (let index = spareFx.length - 1; index >= 0; index--) {
        if (spareFx[index]!.object.userData.poolUnit === id) spareFx.splice(index, 1)[0]!.dispose();
      }
    },
    update(seconds: number, camera: Camera) {
      if (closed || !Number.isFinite(seconds) || seconds < 0) return;
      clock += seconds;
      viewCamera = camera;
      // Finish last frame's systems before reserving capacity for new ones.
      for (const run of running) {
        run.fx.update(seconds, camera);
        // A run that plays out is stopped at its end, not removed: its particles finish their own curves (Fable 11-12:
        // Vi's row shockwave was cut whole at its end while its smoke and rock children still showed).
        if (run.playOut && !run.ending && !run.stopped && (run.fx.finished || clock + 1e-9 >= run.until)) {
          beginEnding(run);
        }
        // Playing out, it holds only what it still has live: its reserve follows its live particles down, and back up
        // (a child may still emit through its own short life after the stop), never above what it held at its end. So does
        // a row whose lives are held (TimelineCue.letGo), standing and then running out, never above what it was admitted
        // with: bookkeeping only, what it draws is unchanged (12-09: Jayce's twenty standing gates each reserved the
        // smallest reserve, about twice what one holds, and kept his own blast out at a full board).
        const held = run.heldRest !== undefined;
        if (held) run.heldAtEnd ??= run.reserved;
        if (run.ending || held) {
          const live = Math.min(run.heldAtEnd ?? run.reserved, run.fx.driver.pool.count + (run.fx.children ? run.fx.driver.childRoom().particles : 0));
          if (live !== run.reserved) { if (options.budget) options.budget.live += live - run.reserved; run.reserved = live; }
        }
        const over = run.ending ? run.fx.playedOut || clock + 1e-9 >= run.until : run.fx.finished || clock + 1e-9 >= run.until;
        if (over) { release(run, run.stopped); running.delete(run); }
      }
      let starts = 0;
      // Groups that have waited for room since an earlier frame (a group is its together key, or the row itself): room
      // freed this frame goes to them before any newcomer of no higher importance (Fable 11-13: Vi's pair waited while
      // single rows due a few frames later took every slot that freed).
      const heldRoom: { rank: number; key: unknown; need: number }[] = [];
      for (let at = 0; at < waiting.length;) {
        const row = waiting[at], { at: when, spawn, library: catalog, persistent, group } = row;
        let { snapshot } = row;
        if (when > clock) { at++; continue; }
        if (starts >= 6) break;
        waiting.splice(at, 1);
        // A full board keeps damage and beams by retiring the earliest caster flourish. Decorative newcomers are dropped.
        // A persistent board run outlives the phase on purpose; it is never a flourish to evict.
        const importance: EffectImportance = persistent ? 'critical' : effectImportance(spawn);
        // One-shots miss their moment after 0.3s (a skill body waits up to half its duration). A grouped cue is a persistent skill
        // the controller still has registered; catch-up must start it while its
        // display duration remains. The 0.3s window and the six-start cap stay.
        // A critical or body cue past its window is dropped only when it still finds no room: a slot or budget freed this
        // frame by a finished run takes it (9d7cd268 brawl: 33 of 115 critical drops were declared overdue at 0.32–0.36 s
        // while four runs held 1000 of 1500 slots, because the lateness test ran before the room test). It may still retire
        // plain attacks and flourishes that slipped into room it was waiting for, never a skill body (eab51a1e brawl: 247
        // attack runs were live at critical drops). A late attack or flourish is simply dropped: replayed late, a hit spark
        // reads as lag (eab51a1e: 0f2af66b replayed 9 times).
        const overdue = clock - when > (importance === 'body' ? spawn.duration / 2 : 0.3) && !(group && clock < when + spawn.duration);
        const source = findUnit(spawn.sourceId), target = spawn.targetId ? findUnit(spawn.targetId) : undefined;
        // A row at a dead target's place (placeTargets) only takes free room: it never waits in line, never makes a tail give
        // way and never evicts a run, so it can only add to what plays (Fable 11-13: it pushed living targets' hits out).
        // A together group is at a dead target's place only whole: one row at a living target makes all of it ordinary rows,
        // so a spare group never takes a living row with it when it gives way or is dropped.
        const atPlace = placeRow(row) && (!row.together || (waiting.every(other => other.together !== row.together || placeRow(other))
          && [...running].every(run => run.together !== row.together || run.atPlace)));
        const countMiss = (system: string) => { (atPlace ? countPlaceDrop : countDrop)(system); dumpDrop(system); };
        // A layer that comes back (SUSTAIN_READMIT) waits for free room through its whole time; past it, it is over.
        const readmit = row.readmit ?? SUSTAIN_READMIT.has(spawn.system);
        if (readmit && clock - when >= spawn.duration) continue;
        if (!readmit && overdue && (clock - when >= spawn.duration || (importance !== 'critical' && importance !== 'body'))) { countMiss(spawn.system); continue; }
        if (needsLivingSource(spawn) && (!source?.alive || source.disposed) && !keepLaunch(row, source)) continue;
        // A target dead by now: a row that kept its place plays there, any other is dropped.
        if (spawn.targetId && !snapshot && (!target?.alive || target.disposed)) { if (!row.place) continue; snapshot = row.place; }
        // A flying projectile at its still living target, from a row that kept its place (a row or a falling projectile has fixed
        // ends; a beam row holds by part): if the target dies it flies on to where it was (Running.holdTarget).
        const lands = !!row.place && !snapshot && spawn.event === 'projectile' && !spawn.rowSide && !spawn.fromAbove && !row.from && row.part !== 'beam';
        const loaded = catalog.get(spawn.system); if (!loaded) continue;
        if (loaded.empty) { LTK_RUN_STATS.emptySkipped[spawn.system] = (LTK_RUN_STATS.emptySkipped[spawn.system] ?? 0) + 1; continue; }
        const thinned = withThin(withDensity(spawn.hide ? withHidden(loaded, spawn.hide, !!spawn.hideSilent) : loaded, spawn.density), spawn.thin);
        const hidden = withLifeTo(thinned, spawn.lifeTo), split = row.part ? beamSplit(hidden) : null;
        const prepared = split ? (row.part === 'beam' ? split.beam : split.flight ?? hidden) : hidden;
        // A refreshing buff replaces its own earlier run from the same caster instead of drawing a second layer over it,
        // and frees that run's room before this one asks for its own.
        if (spawn.refresh) for (const run of running) if (run.system === spawn.system && run.source === spawn.sourceId
          && (spawn.event !== 'hit' || run.target === spawn.targetId)) { release(run, true); running.delete(run); }
        // A row projectile (TimelineCue.rowSide) runs between two board points taken now: where its target stands (its
        // snapshot point once it is dead) and rowCells along the row. With neither it does not play: it never falls back
        // to a flight from the caster.
        const rowStart = spawn.event === 'projectile' && spawn.rowSide ? snapshot ?? (spawn.location === 'board' ? spawn.point : undefined) ?? (target ? standingPoint(target.root) : undefined) : undefined;
        if (spawn.event === 'projectile' && spawn.rowSide && !rowStart) continue;
        // How far it runs: to the end of its row when asked (and the board is known), at most rowCells; nothing to run, no run.
        const board = rowStart && spawn.rowToEnd ? options.board?.() ?? null : null;
        const rowCells = rowStart ? Math.min(spawn.rowCells ?? Infinity, board ? rowReach(rowStart, spawn.rowSide!, board) + (spawn.rowBeyond ?? 0) : spawn.rowCells ?? 0) : 0;
        if (rowStart && !(rowCells > 0.05)) continue;
        // A falling projectile (TimelineCue.fromAbove) starts above where its target stands (its snapshot point once it is
        // dead) or above its board point, taken now. With neither it does not play: like a row, it never falls back to a flight from the caster.
        const dropAt = spawn.event === 'projectile' && spawn.fromAbove ? snapshot ?? spawn.point ?? (target ? standingPoint(target.root) : undefined) : undefined;
        if (spawn.event === 'projectile' && spawn.fromAbove && !dropAt) continue;
        if (spawn.fromId !== undefined && !row.from) continue;
        // A projectile from the primary target's place (TimelineCue.fromPrimary) starts there, like a falling one starts above.
        const dropFrom = row.from ?? (dropAt ? dropStart(dropAt, spawn.fromAbove!) : null);
        // A ground line (TimelineCue.lineCells) runs on the floor from where its caster stands toward where its target stands
        // (its snapshot point once it is dead), lineCells cells in all, both ends taken now. With no target point, or the two
        // on one spot, it does not play: it never falls back to a flight from the caster's bone.
        const lineEnds = spawn.event === 'projectile' && spawn.lineCells && source && !source.disposed
          ? (() => { const toward = snapshot ?? (target ? standingPoint(target.root) : undefined);
            return toward ? groundLine(standingPoint(source.root), toward, spawn.lineCells!, spawn.lineBack ?? 0) : null; })() : null;
        if (spawn.event === 'projectile' && spawn.lineCells && !lineEnds) continue;
        const flight = rowStart && spawn.rowSpeed ? rowCells / spawn.rowSpeed : spawn.travelSeconds;
        // A row let go (TimelineCue.letGo) runs until its held lives have run out (PreparedVfx.lifeHeldRest), no longer, and
        // ends on their own curves, without the plain tail fade.
        const heldRest = spawn.letGo !== undefined ? loaded.lifeHeldRest : undefined;
        const runFor = heldRest !== undefined ? spawn.letGo! + heldRest + LET_GO_SLACK
          : rowStart && spawn.rowSpeed ? flight! + spawn.duration - (spawn.travelSeconds ?? 0) : spawn.duration;
        // Fallback particles spawn one at a time up to the shared cap, so they fill whatever is free and a whole system
        // (250 slots at once) never finds room again (11-06 field: 537 drops, all on the budget, live 1499–1500 with 4 running).
        // A skill system is all-or-nothing while fallback particles shed one by one, so a skill only has to fit beside the
        // other LTK reservations; fallback then stops spawning until it drains. A plain attack still waits for shared room.
        // A plain attack may also take a free LTK slot while at most half of them are live, so a calm board still shows hits
        // (11-07 brawl: attack drops 413 -> 919 once it always waited for shared room); a skill evicts it as before.
        // Runs at a dead target's place are left out of the count: they only hold spare room (Running.atPlace).
        const shared = importance === 'attack' && slotsNow() - spareSlots() >= ATTACK_FREE_SLOTS;
        // Rows that start together (TimelineCue.together) wait for room for all of them and start in one frame, or are
        // all dropped once overdue: one side of a pair never plays without the other.
        const partners = row.together ? waiting.filter(other => other.together === row.together) : [];
        // A beam run (Waiting.part) holds its few beam particles, not its whole system's reserve.
        const reserveOfRow = (other: Waiting) => other.part === 'beam' ? MIN_RESERVE : reserveFor(needKey(other.spawn));
        const own = reserveOfRow(row), need = own + partners.reduce((sum, other) => sum + reserveOfRow(other), 0);
        // A together group takes one slot: none more once one of its rows runs. The particle budget still counts every row.
        const groupKey: unknown = row.together ?? row, rank = ADMIT_RANK[importance];
        // A row of a fan-out whose cast already runs takes no slot of its own while the off-slot room has space (OFF_SLOT_MAX).
        const slot = (row.together && [...running].some(run => run.together === row.together))
          || (row.fan && [...running].some(run => run.fan === row.fan) && (row.spawn.perStrike || (offSlot()?.size ?? 0) < OFF_SLOT_MAX)) ? 0 : 1;
        let heldSlots = 0, heldNeed = 0;
        for (const wait of heldRoom) if (wait.key !== groupKey && wait.rank >= rank) { heldSlots++; heldNeed += wait.need; }
        const slotsFull = () => slotsNow() + slot + heldSlots > MAX_LTK_SYSTEMS;
        const crowded = () => slotsFull() || !!(options.budget
          && (shared ? options.budget.live : reservedNow()) + need + heldNeed > options.budget.max);
        const blocked = () => crowded() || starts + partners.length >= 6;
        // A give-way cue (TimelineCue.giveWay) starts only in free room: short of it, it does not play, and nothing else is
        // ended, displaced or held for it.
        if (spawn.giveWay && blocked()) { countGaveWay(spawn.system); for (const other of partners) { countGaveWay(other.spawn.system); waiting.splice(waiting.indexOf(other), 1); } continue; }
        // Any other newcomer short of room first ends running give-way runs, oldest first, before anything else is weighed.
        while (!spawn.giveWay && crowded()) {
          let way: Running | undefined;
          for (const run of running) if (run.giveWay && (!way || run.started < way.started)) way = run;
          if (!way) break;
          countGaveWay(way.system); leave(way);
        }
        // A run playing out after its end (Running.playOut) is a tail: it gives way to any new run that lacks room, oldest
        // first, before anything still in its own time is weighed for eviction. Only when giving up every tail would let the
        // new run in: one that stays out anyway is weighed below as before, and no tail is cut for it (Fable 11-12, a
        // Gangplank cast's own hits filled every system slot and took its landed ground-fire line for nothing). Giving way
        // removes the whole tail at once, its rock children and smoke included: what was left of it disappears in that frame.
        // Counted the way crowded() counts: a tail's together group is one slot and leaves whole (leave()), so the slots
        // freed are the groups with a tail in them and the room freed is every run of those groups, tail or not.
        const tailsAdmit = (takes: (run: Running) => boolean) => {
          const gone = new Set<Running>(); let groups = 0;
          for (const run of running) if (takes(run) && !gone.has(run)) {
            groups++;
            for (const other of running) if (other === run || (run.together && other.together === run.together)) gone.add(other);
          }
          let room = 0; for (const run of gone) room += run.reserved;
          // This row's own group no longer holds a slot once the tails took all of its running rows with them.
          const slotAfter = row.together && [...running].some(run => run.together === row.together && !gone.has(run)) ? 0 : 1;
          return groups > 0 && slotsNow() - groups + slotAfter + heldSlots <= MAX_LTK_SYSTEMS
            && !(options.budget && (shared ? options.budget.live : reservedNow()) - room + need + heldNeed > options.budget.max);
        };
        // Only a critical or body newcomer takes a tail's place: a plain attack or a flourish never ends one early (Fable 11-13:
        // Gangplank's scorch gave way the frame it began to play out, both times, in an 8 v 8). A lingering projectile's own
        // tail (LINGER_PLAY_OUT) is only what is left of a landed missile, so it gives way to any newcomer, a plain attack or
        // a flourish included: it never costs anything a drop (Fable 11-21: hrA/hrB dropped two attack hits and a swing more).
        const takesTails = !atPlace && (importance === 'critical' || importance === 'body');
        const takes = (run: Running) => yields(run) && (takesTails || (!atPlace && !!run.lingerTail));
        while (crowded() && tailsAdmit(takes)) {
          let tail: Running | undefined;
          for (const run of running) if (takes(run) && (!tail || run.started < tail.started)) tail = run;
          if (!tail) break;
          leave(tail);
        }
        // A run at a dead target's place only takes free room, but a flourish gives way to it (Fable 11-17): it may end the
        // earliest decorative run that is not itself at a place, never an attack, a body, damage or another place's run.
        while (atPlace && crowded()) {
          let flourish: Running | undefined;
          // Short of slots, only a run that holds one may give way (slotFree); short of budget alone, any flourish may.
          const free = slotsFull() ? slotFree() : null;
          for (const run of running) if (yieldsToAttack(run) && !run.atPlace && !free?.has(run)) { flourish = run; break; }
          if (!flourish) break;
          countYield(flourish.system); leave(flourish);
        }
        while (!atPlace && blocked()) {
          // A run at a dead target's place gives way first, to any row, a plain attack included: it only ever had spare room.
          let spare: Running | undefined;
          for (const run of running) if (run.atPlace && (!spare || run.started < spare.started)) spare = run;
          if (spare && crowded()) { leave(spare); continue; }
          // Overdue, ages are withheld so no skill body yields to a cue that has already missed its moment.
          // A plain attack weighs only the flourishes it may end (yieldsToAttack): a skill's own cast flourish counts as a body.
          // Short of slots, a run that holds none (slotFree) is never the one to end: it would free nothing.
          const free = slotsFull() ? slotFree() : null;
          const decision = admitEffect([...running].map(run => run.persistent || free?.has(run) ? 'critical'
            : importance === 'attack' && run.importance === 'decorative' && !yieldsToAttack(run) ? 'body' : run.importance), importance, true,
            overdue ? undefined : [...running].map(run => clock - run.started), [...running].map(run => run.span));
          if (!decision.admit) {
            // A plain attack's missile with no flourish left to end ends the earliest plain attack's hit (Fable 11-18): a
            // dropped missile shows damage with nothing flying to it. Missiles never end missiles, hits never end hits.
            if (importance === 'attack' && spawn.event === 'projectile') {
              let hit: Running | undefined;
              for (const run of running) if (run.importance === 'attack' && run.event === 'hit' && !run.persistent && !run.atPlace) { hit = run; break; }
              if (hit) { countYield(hit.system); leave(hit); continue; }
            }
            break;
          }
          const victim = [...running][decision.evict];
          if (!victim) break;
          if (victim.importance === 'decorative') countYield(victim.system);
          // A held layer that comes back waits for room with the rest of its time (Fable 11-19: Draven's axes).
          if (victim.again && victim.until > clock) waiting.push({ ...victim.again, at: clock, readmit: true, waitingSince: undefined,
            spawn: { ...victim.again.spawn, delay: 0, duration: victim.until - clock, stopAfter: undefined } });
          leave(victim);
        }
        if (blocked() && readmit && !atPlace) { waiting.splice(at, 0, row); at++; continue; }
        if (blocked()) {
          // Six damage/projectile runs fill the board: a critical or body cue waits in line instead of being dropped (11-07 brawl:
          // every remaining critical drop was on six critical slots, half of them ending within 0.5 s). The overdue
          // rule above still bounds the wait, and the catch-up update below keeps it on its timeline.
          if (!atPlace && !overdue && (importance === 'critical' || importance === 'body')) {
            row.waitingSince ??= clock;
            if (row.waitingSince < clock && !heldRoom.some(wait => wait.key === groupKey)) heldRoom.push({ rank, key: groupKey, need });
            waiting.splice(at, 0, row); at++;
          }
          else { countMiss(spawn.system); for (const other of partners) { countMiss(other.spawn.system); waiting.splice(waiting.indexOf(other), 1); } }
          continue;
        }
        const host = spawn.event === 'hit' ? target : source;
        const fixed = snapshot ?? spawn.point;
        // A cast faces its primary target; a cast on itself faces the nearest foe, though the model may still look elsewhere
        // (11-07 field: Irelia's W swipe, 1.5 s after a self-cast, cut toward the camera or away from her attackers).
        // A play aimed at a board point (LtkPlayOptions.aimPoint) faces it; else the cast's primary target, while it lives.
        const aimAt = spawn.aimPoint ? new Object3D() : null;
        if (aimAt) aimAt.position.set(spawn.aimPoint![0], spawn.aimPoint![1], spawn.aimPoint![2]);
        const aim = aimAt ? () => aimAt : spawn.aimId ? () => { const unit = findUnit(spawn.aimId!); return unit?.alive && !unit.disposed ? unit.root : null; }
          : spawn.event === 'cast-start' && (spawn.action ?? 'cast') === 'cast' && options.foe ? () => options.foe!(spawn.sourceId) : undefined;
        // A row's ends, else a ground line's: either runs between two fixed board points, on no unit.
        const rowEnds = rowStart ? rowPath(rowStart, spawn.rowSide!, rowCells, board ? Math.sqrt(3) * board.radius : BOARD_CELL) : lineEnds;
        const anchor = rowEnds ? pointAnchor(rowEnds[0]) : dropFrom ? pointAnchor(dropFrom) : fixed && spawn.event !== 'projectile' ? pointAnchor(fixed, snapshot ? undefined : spawn.facing, spawn.cameraPitch ? cameraView : undefined) : unitAnchor(host!.root, host!.body, spawn.bone, aim, () => host!.overheadAt, spawn.lift);
        const attachment = rowEnds || dropFrom || (fixed && spawn.event !== 'projectile') ? undefined : host;
        // Systems draw at the arena's own unit scale, weapon-held ones at the body's (fx-size.ts); a cue scale multiplies that.
        const scale = (spawn.scale ?? 1) * cueSize(spawn);
        const tail = Math.min(0.25, runFor / 4);
        // A hand-set stop near the end is a deliberate cut (Viktor's slam board, 2.1 s of 2.2): the tail fade never starts
        // before it, so the cue stays at full strength up to its stop.
        // A cue that plays out at its end (TimelineCue.playOut) keeps full strength to it: its particles then finish on their own.
        const fadeFrom = heldRest !== undefined ? undefined : spawn.fadeOut ? spawn.stopAfter : (!persistent && !spawn.playOut && spawn.event !== 'projectile' && !(spawn.action === 'attack' && !spawn.variant))
          ? Math.max(runFor - tail, spawn.stopAfter ?? 0) : undefined;
        const room = rooms.get(needKey(spawn));
        const rootRoom = roots.get(needKey(spawn));
        // A pinned beam reaches for its living target, as does a cast's projectile that kept its target's place (lands); when the
        // target dies its far end holds where it last stood.
        const held = (row.part === 'beam' || lands) && target && !fixed ? holdable(unitAnchor(target.root, target.body, spawn.targetBone)) : null;
        // A beam row started beside its flight row takes a seed derived from the flight's; the pair spends one seed, as the
        // unsplit projectile did. A beam row with no flight (a system of beams only) is the projectile and takes the next.
        const flightSeed = row.part === 'beam' && row.together ? flightSeeds.get(row.together) : undefined;
        if (flightSeed !== undefined) flightSeeds.delete(row.together!);
        const runSeed = flightSeed !== undefined ? beamSeed(flightSeed) : row.seed;
        if (row.part === 'flight' && row.together) flightSeeds.set(row.together, runSeed);
        const nextOptions = { anchor, attachment,
          target: held ? held.anchor : rowEnds ? pointAnchor(rowEnds[1]) : fixed ? pointAnchor(fixed, snapshot ? undefined : spawn.facing) : target ? unitAnchor(target.root, target.body, spawn.targetBone) : null,
          joints: rowEnds || dropFrom || (fixed && spawn.event !== 'projectile') ? () => anchor : unitJoints(host!.root, host!.body),
          duration: runFor, projectileSeconds: spawn.event === 'projectile' && !spawn.stationary && row.part !== 'beam' ? flight : undefined, fixedTime: !!dropFrom,
          arc: spawn.event === 'projectile' && !spawn.stationary && row.part !== 'beam' ? spawn.arc : undefined,
          curve: spawn.event === 'projectile' && !spawn.stationary && row.part !== 'beam' ? spawn.curve : undefined,
          arriveShare: spawn.event === 'projectile' && !spawn.stationary && row.part !== 'beam' ? spawn.arriveShare : undefined,
          lane: spawn.event === 'projectile' && !spawn.stationary && row.part !== 'beam' ? spawn.lane : undefined,
          letGo: spawn.letGo,
          brightness: spawn.brightness, trailBrightness: spawn.trailBrightness,
          stopAfter: spawn.stopAfter, fadeOut: spawn.fadeOut, fadeFrom, seed: runSeed, scale, childRoom: room, rootRoom,
          // A cue (not a projectile) that plays out past its end still fades, as a plain cue would, the emitters whose
          // particles go at the stop; only those that outlive it finish on their own (Fable 11-25, Garen's landing burst).
          ...(spawn.playOut && spawn.event !== 'projectile' && !persistent && !spawn.fadeOut ? { tailFade: { from: Math.max(runFor - tail, spawn.stopAfter ?? 0), to: runFor } } : {}) };
        // The body is part of the key: after a model swap or star-up an attached system must rebuild for the new mesh.
        // Scale is part of it too: a parked system must not be replayed at another size.
        // So is the child room: a system parked before its champion's warm measured it keeps the room it was built with.
        const poolKey = `${spawn.system}${row.part ? `:${row.part}` : ''}\n${spawn.hide?.join(',') ?? ''}${spawn.thin ? `~${thinKey(spawn.thin)}` : ''}\n${attachment?.root.uuid ?? ''}\n${attachment?.body?.uuid ?? ''}\n${scale}${room ? `\n${room.budget}` : ''}${rootRoom ? `\nroot ${rootRoom}` : ''}`;
        const spared = spareFx.findIndex(item => item.object.userData.poolKey === poolKey);
        let fx: LtkParticles | undefined = spared >= 0 ? spareFx.splice(spared, 1)[0] : undefined;
        try {
          if (fx) fx.reuse(nextOptions);
          else { fx = createLtkParticles(prepared, nextOptions); fx.object.userData.poolKey = poolKey; }
          // Scheduling is frame-quantized; the visual still expires at its planned
          // timeline end, so a late flight start cannot displace its landing cue.
          fx.object.userData.ltkSystem = spawn.system;
          fx.object.userData.poolUnit = attachment ? (spawn.event === 'hit' ? spawn.targetId : spawn.sourceId) : undefined;
          scene.add(fx.object); fx.update(clock - when, camera);
          if (options.budget) options.budget.live += own;
          running.add({ reserved: own, system: spawn.system, ...(needKey(spawn) !== spawn.system ? { need: needKey(spawn) } : {}), event: spawn.event, ...(spawn.giveWay ? { giveWay: true } : {}), ranked: spawn.rank === 'decorative', source: spawn.sourceId, target: snapshot ? undefined : spawn.targetId, action: spawn.action ?? 'cast', until: when + runFor, started: clock, span: runFor, fx, persistent, ...(heldRest !== undefined ? { heldRest } : {}), boundToSource: needsLivingSource(spawn) && !row.outlives && !(spawn.event === 'projectile' && spawn.flightOutlivesSource), group, importance, playOut: !!rowStart || (spawn.event === 'projectile' && (!!loaded.playOut || !!loaded.lingerPlayOut)) || !!spawn.playOut || undefined, lingerTail: (spawn.event === 'projectile' && !rowStart && !loaded.playOut && !spawn.playOut && !!loaded.lingerPlayOut) || undefined,
            playOutEnd: spawn.playOut ? { seconds: spawn.playOut, fade: spawn.playOut } : spawn.event === 'projectile' && !rowStart ? loaded.playOut : undefined, together: row.together, fan: row.fan, ...(row.fan && spawn.perStrike ? { strike: true as const } : {}), ...(held ? { holdTarget: held.hold } : {}), ...(atPlace ? { atPlace } : {}),
            ...(readmit ? { again: row } : {}) }); starts++;
          if (atPlace) LTK_RUN_STATS.placeStarted[spawn.system] = (LTK_RUN_STATS.placeStarted[spawn.system] ?? 0) + 1;
          else LTK_RUN_STATS.started[spawn.system] = (LTK_RUN_STATS.started[spawn.system] ?? 0) + 1;
          LTK_RUN_STATS.peakRunning = Math.max(LTK_RUN_STATS.peakRunning, running.size);
          LTK_RUN_STATS.peakSlots = Math.max(LTK_RUN_STATS.peakSlots, slotsNow());
          LTK_RUN_STATS.peakReserved = Math.max(LTK_RUN_STATS.peakReserved, reservedNow());
        } catch { fx?.dispose(); /* Prepared definitions were checked; context loss/resource failure drops only this visual. */ }
      }
      // Host-body overlays across every running system: off when the host says so, else at most ATTACHED_LAYER_CAP on screen.
      // A layer is one live particle of an attached emitter: it draws once per skinned part of its host (Mundo's model is
      // 7 parts), and is kept or hidden whole, so the cap never leaves a body half covered.
      // Over the cap the lowest importance goes first (attack, flourish, body, then damage), the newest of a rank before
      // the oldest, so what is already showing stays. Only the overlay is hidden; the system's other emitters still draw.
      const showAttached = options.attachedLayers?.() ?? true;
      layerBuf.length = 0; let drawsOn = 0;
      for (const run of running) {
        const first = layerBuf.length;
        for (const draw of run.fx.attached) if (draw.object.visible) {
          if (!showAttached || run.bodyGone) { draw.object.visible = false; continue; }
          drawsOn++;
          let layer: (typeof layerBuf)[number] | undefined;
          for (let at = first; at < layerBuf.length && !layer; at++) if (layerBuf[at].key === draw.object.name) layer = layerBuf[at];
          if (layer) layer.draws.push(draw);
          else layerBuf.push({ key: draw.object.name, draws: [draw], rank: LAYER_RANK[run.persistent ? 'critical' : run.importance], started: run.started,
            system: `${run.system}@${run.source}+${run.started}:${draw.object.name.split('#')[0]}` });
        }
      }
      attachedStats.peakLayers = Math.max(attachedStats.peakLayers, layerBuf.length);
      ATTACHED_LAYER_STATS.layers = layerBuf.length; ATTACHED_LAYER_STATS.draws = drawsOn;
      ATTACHED_LAYER_STATS.peakDraws = Math.max(ATTACHED_LAYER_STATS.peakDraws, drawsOn);
      if (layerBuf.length > ATTACHED_LAYER_STATS.peakLayers) {
        ATTACHED_LAYER_STATS.peakLayers = layerBuf.length; ATTACHED_LAYER_STATS.peakSystems = {};
        for (const layer of layerBuf) ATTACHED_LAYER_STATS.peakSystems[layer.system] = (ATTACHED_LAYER_STATS.peakSystems[layer.system] ?? 0) + 1;
      }
      if (layerBuf.length > layerCap) {
        layerBuf.sort((a, b) => b.rank - a.rank || a.started - b.started);
        for (let at = layerCap; at < layerBuf.length; at++) for (const draw of layerBuf[at].draws) draw.object.visible = false;
        attachedStats.cappedFrames++; ATTACHED_LAYER_STATS.cappedFrames++;
        if (!capped) {
          // The cap is a fuse: it should never trip in play, so the first trip of each runtime says so in the console.
          if (attachedStats.capEvents === 0) console.warn(`vfx-ltk:attached-cap:${layerBuf.length}>${layerCap}`);
          attachedStats.capEvents++; ATTACHED_LAYER_STATS.capEvents++;
        }
        capped = true;
      } else capped = false;
      claimBuf.length = 0;
      for (const run of running) for (const claim of run.fx.stencils) claimBuf.push(claim);
      if (claimBuf.length) {
        const states = stencilStates(claimBuf, passes?.board);
        for (let index = 0; index < claimBuf.length; index++) applyStencil(claimBuf[index].material, states[index]);
      }
    },
    clear,
    render(camera: Camera) {
      if (!passes) return;
      // The optional engine must leave the ordinary board draw untouched while idle
      // (including missing-data fallback); no frame/depth target is needed then.
      LTK_RUN_STATS.renderFrames++;
      if (!running.size) { endDegradeRun(); options.renderer!.render(scene as Scene, camera); return; }
      liveFx.length = 0;
      for (const { fx } of running) liveFx.push(fx);
      passes.render(scene as Scene, camera, ltkPassFrame(liveFx, slotsNow(true)));
    },
    get active() { return running.size; },
    /** System slots in use as MAX_LTK_SYSTEMS counts them, and as LTK_PASS_DEGRADE_AT counts them (long runs in the background included). */
    get slots() { return slotsNow(); },
    get passSlots() { return slotsNow(true); },
    /** Field data for the overlay caps (11-11, Fable): times and frames the screen cap hid overlays, the most wanted at once. */
    get attachedStats() { return { ...attachedStats, layerCap, slots: ATTACHED_SLOTS, peakAlive: ATTACHED_STATS.peakAlive, overSlotFrames: ATTACHED_STATS.overSlotFrames }; },
    get queued() { return waiting.length; },
    dispose() { if (closed) return; closed = true; clear(); warming.clear(); catalogs.clear(); passes?.dispose(); flushDrawBufferPool(); flushFrameTargetPool(); library.dispose(); },
  };
}
