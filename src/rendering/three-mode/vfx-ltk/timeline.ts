/** The chest locator: basic attacks hit here (the bone their attack data names for a hit), and their missiles fly to it. */
export const CHEST = 'C_BUFFBONE_GLB_CHEST_LOC';
/** Visual timeline only. The server's cast event remains the sole gameplay fact. */
export type TimelineAction = 'cast' | 'attack' | 'passive' | 'end';
/** `empowered-alt`: an empowered attack thrown from the other hand (Draven's every second empowered attack). */
export type TimelineVariant = 'empowered' | 'empowered-alt' | 'self' | 'single';
/**
 * A cue `bone` that is no bone: the top of the unit's overhead bar row (VfxUnit.overheadAt), so a cue on it stands on the bar
 * wherever the host draws it this frame, at every star level, row and side: it goes where the bar goes (a step, a lift, a
 * cast that carries the bar with the body) and never with the body's own swing. Without a bar, the unit's overhead locator.
 */
export const OVERHEAD_TOP = 'render3d-overhead-top';
export interface TimelineCue {
  readonly system: string;
  readonly action?: TimelineAction;
  /** Observed presentation form; untagged cues belong only to the default form. */
  readonly variant?: TimelineVariant;
  readonly event: 'cast-start' | 'projectile' | 'hit' | 'link';
  readonly delay: number;
  readonly duration: number;
  readonly bone?: string;
  /**
   * Board units the cue's anchor is raised by (lowered when negative), straight up. A display choice fitted to footage, never
   * a value from the original.
   */
  readonly lift?: number;
  readonly targetBone?: string;
  /** The rule's branch for this cast (cast event `branch`, written where the rule picks it); a branched cue plays only when the cast names it. */
  readonly branch?: string;
  readonly primary?: boolean;
  readonly travelSeconds?: number;
  /**
   * Flight by distance (fitted, not original data): the flight takes max(min, ceil(cells × perCell)) rule ticks of 50 ms,
   * cells being the board distance between caster and target where they stand when the play starts. On a projectile it
   * sets travelSeconds, keeping what the cue holds past its nominal flight; on a hit the cue's delay counts from that
   * landing. A cue without a target, or whose caster or target is gone, keeps its own times.
   */
  readonly flightTicks?: { readonly perCell: number; readonly min: number };
  /**
   * Lasts the rule's flight (LtkPlayOptions.flightSeconds, from abilityProjectileLaunched): duration counts what the cue keeps
   * after the landing, so a ground band laid at launch clears on the landing frame plus that tail.
   */
  readonly spanFlight?: boolean;
  /** Soft stop emission and let existing particles linger until duration. */
  readonly stopAfter?: number;
  /**
   * With `stopAfter`: from the stop, ease the cue's particles to nothing by `duration` instead of the cue cutting them
   * off at full strength (11-07: Zyra's long-lived single-particle roots never reach their own authored fade).
   */
  readonly fadeOut?: boolean;
  /** The skill's own body, kept like an impact though it plays on the caster (Nunu's cloud on himself). */
  readonly main?: boolean;
  /**
   * A decided rank instead of the event's own (effect-budget.ts effectImportance): 'body' for a hit or projectile that must
   * not crowd skill impacts out (Steb's heal share) or a cast-start that draws the skill itself; 'critical' for a cast-start
   * body that must never yield its slot (Mordekaiser's aura, LeBlanc's channel: Fable 11-19); 'decorative' for a flourish a
   * plain attack or a place's run may end (cue-ranks.ts), a visual that must give way to every skill and basic-attack visual
   * (Heimerdinger's rocket hits, Fable 11-19), or a layer shown all fight long as decoration (cue-overrides.ts SUSTAIN_RANKS).
   * A display priority decision, not original data.
   */
  readonly rank?: 'body' | 'critical' | 'decorative';
  /** A single world point supplied by the board, never an invented unit target. */
  readonly location?: 'board';
  /** Fan out projectiles/impacts only to this many actual receipt targets. */
  readonly targetLimit?: number;
  /** Only the receipt targets after the primary one (Zyra's short vines reach the others, not the one already rooted). */
  readonly others?: boolean;
  /** A beam keeps its source bone while aiming at the actual target; it does not fly. */
  readonly stationary?: boolean;
  /**
   * A projectile that arcs: a gravity height solver (units/s²) and a lift added to the aimed point. It still lands after
   * travelSeconds.
   */
  readonly arc?: { readonly gravity: number; readonly targetOffset: number };
  /**
   * A projectile's flight as a fixed curve instead of a straight line (the engine's fixed-time Hermite spline, as a perStrike
   * fan's strikes fly): its start and end tangents in the target-facing frame, as shares of the distance. Its ends and its
   * flight time stay the cue's own. A perStrike fan's own curve takes its place.
   */
  readonly curve?: StrikeCurve;
  /**
   * A projectile that flies a lane beside its straight line (MissileMovement "fixedTimeLane"): `cells` board cells to the
   * line's right (negative: left), easing onto it over the first `out` share of the flight and back over the last `back`, so
   * it still lands on its target after travelSeconds. Several flights thrown together read apart, side by side. Not with
   * `curve` or `arc`.
   */
  readonly lane?: TimelineLane;
  /**
   * A projectile flown once on each curve the loaded index holds for its system (VfxIndex.missileCurves, read from the
   * game's own spell data by scripts/assets3d/vfx-missile-curves.mjs), each copy with that `curve`; the copies start
   * together. With no curve there it flies once, straight, and the loader says so (withCueOverrides).
   */
  readonly assetCurves?: boolean;
  /**
   * A projectile that flies in at a steady pace and waits there: it reaches its target `arriveShare` of the way through its
   * flight and stays until travelSeconds runs out (MissileMovement "fixedTimeThenHold"). Set by the play
   * (LtkPlayOptions.arriveShare), not by a cue list.
   */
  readonly arriveShare?: number;
  /**
   * One row per strike: for a cast whose rules strike several times (its targets list keeps one entry a strike, repeats
   * included; Heimerdinger's rockets), this cue plays once per entry instead of once per distinct target. The k-th of n
   * starts `strikeOffsetTicks(k, n, …)` rule ticks after the cue's delay, and a projectile row with `fan` flies a curve that
   * leaves to the side and climbs before it turns onto its own target (`strikeCurve`). Designed display values, not original
   * data. Entries naming the caster are left out. `shown` and `tickCap` bound how many projectile rows a volley draws.
   */
  readonly perStrike?: {
    readonly staggerTicks: number; readonly spreadTicks: number; readonly fan?: StrikeFan;
    /** Rows only for the first `shown` strikes of a cast; later strikes play nothing of this cue (their damage still shows). */
    readonly shown?: number;
    /** At most this many of this system's rows queued on one rule tick across every caster (runtime); the rest are left out. */
    readonly tickCap?: number;
    /**
     * Rows placed by the play's strike plan (LtkPlayOptions.strikePlan) instead of the stagger: a board cue plays one row a
     * plan entry at its point, facing its `facing`, from `open` for `gate` seconds; a projectile one row an entry, flying from
     * the entry's point to its board point `to`, leaving at `launch` and flying `flight`. Without a plan the cue plays nothing.
     */
    readonly plan?: true;
  };
  /**
   * Hits of one play on one target merge: a row of this cue lands nothing when an earlier row of the same play at the same
   * target lands under this many rule ticks before (1: the same tick only). It applies to the rows a cue plays once per
   * strike (perStrike) or once per receipt (everyReceipt), whose targets may repeat. Several copies of one burst on one
   * spot at once can add up to a flat white block. A display rule of our own, not original data.
   */
  readonly mergeTicks?: number;
  /**
   * A projectile whose caster is its own target still flies (from its bone to its own targetBone), instead of being left
   * out with its landing hits moved to its release (the default for a self-projectile). Off unless set per cue.
   */
  readonly selfFlight?: boolean;
  /**
   * At its end the cue stops emitting and lets the particles already out finish their own lives, for at most this many
   * seconds, instead of being cut there (cue-overrides.ts PLAY_OUT_AT_DEADLINE; per cue, Fable 11-19).
   */
  readonly playOut?: number;
  /**
   * The cue only gives way (Fable 11-21, Mel's bolt arcs): it starts only in free room, never ending, displacing or waiting
   * on another run, and while it runs any newcomer may end it. Both are counted in LTK_RUN_STATS.gaveWay, never as drops.
   */
  readonly giveWay?: boolean;
  /**
   * A board cue that faces a point (perStrike.plan, boardFacing) is tilted, on top of that facing, by how much steeper or
   * shallower the camera sees its place than the camera's own forward direction, about the horizontal axis across that
   * line of sight: wherever it stands it is seen at the angle the camera's middle sees, as a camera with little
   * perspective would show it (Fable 12-01: Jayce's 3-star gates at the near edge drew as a line under our close camera,
   * the original's show them whole). Follows the camera every frame. Its place, time, number and size do not change.
   * Default off; only Jayce's gate ring sets it, and any other cue needs Fable's agreement first (a test holds the list).
   */
  readonly cameraPitch?: true;
  /**
   * Uniform size of this system about its anchor. Omitted means 1.
   *
   * Multiplies the system's own offsets, particle size and velocity. It does not move the
   * anchor, a hanger, a projectile's endpoints or its flight path, and it does not change
   * `FX_SCALE`.
   */
  readonly scale?: number;
  /**
   * Each particle's red, green and blue times this when drawn, for this cue only (particleRead withDrawFade gain). Omitted
   * means 1. A display choice per cue (Heimerdinger's rockets, Fable 11-19), never a value from the original.
   */
  readonly brightness?: number;
  /**
   * Like `brightness`, only for its system's trails: the emitters whose emission follows the distance the system travels.
   * Multiplies with `brightness`. A thinned run (`density`) draws its trail with fewer overlapping additive particles, so it
   * reads shorter and darker; this gives that light back without adding particles. Omitted means 1.
   */
  readonly trailBrightness?: number;
  /**
   * It plays as long as its system does on its own (runtime.ts ownSeconds, read from the asset) and is not cut short:
   * `duration` is only what it keeps where the asset gives no end. Never with `stopAfter`.
   */
  readonly ownLife?: boolean;
  /**
   * One row for each receipt target after the first, in receipt order and repeats kept: one per projectile the rules sent
   * (Ziggs's split bombs may strike one enemy twice, or his primary target again). Not with `others`, `primary` or `targetLimit`.
   */
  readonly everyReceipt?: boolean;
  /** A projectile that starts where the play's primary target (its first receipt target) stands when the play comes, not at
   * its caster: Ziggs's split bombs leave his main bomb's crater. It plays even once that target is gone. */
  readonly fromPrimary?: boolean;
  /** With `fromPrimary`: the bone of the primary target it leaves from (its place taken when the play comes), instead of
   * where that target stands. Zeri's bounced arcs leave her main target's chest. */
  readonly fromBone?: string;
  /**
   * A target cue the cast can do without: with no living recipient it is left out instead of
   * refusing the whole plan (Darius's spin with nobody adjacent, Nunu's cloud whose receipt names no one).
   */
  readonly optional?: boolean;
  /**
   * Emitters of the system this cue leaves undrawn, by name (at most 12): the same system shown without a part another
   * cue covers (a Sevika spell's right reel under the rolled mod, which the mod's own layer draws there).
   */
  readonly hide?: readonly string[];
  /**
   * The emitters `hide` names are also turned off: they neither emit nor hold particle room, and the cue is measured and
   * reserved apart without them (runtime needKey). For layers no one would see in a run drawn many times at once (Jayce's
   * 3-star crystals, Fable 12-01). Without it a hidden emitter still emits, undrawn, as before.
   */
  readonly hideSilent?: true;
  /**
   * A cast-start buff that a recast refreshes rather than stacks: when this cue starts while the same system from the
   * same source still runs, that run is retired at once and this one takes its place (Mordekaiser's empower aura).
   */
  readonly refresh?: boolean;
  /**
   * A projectile that starts where its target stands and runs along the board row (world X) to `rowCells` cells on the
   * `rowSide` side, instead of flying from the caster to the target: a line missile the original casts at a location
   * (Vi's row shockwave). Both points are taken when it spawns.
   */
  readonly rowSide?: -1 | 1;
  /**
   * Its system's emission times this, 0.05–1 (a one-shot keeps at least its one particle): a run drawn many times at once
   * (Malzahar's 3-star waves) keeps its shape with thinner streams and bursts, and reserves that much less of the shared
   * particle budget (runtime needKey). Omitted means 1.
   */
  readonly density?: number;
  /**
   * Seconds its one-shot particles last to: each one's life is stretched (never shortened, at most four times) so that,
   * born at its own time, it ends then (runtime withLifeTo). Set by a play's hold, not a cue list.
   */
  readonly lifeTo?: number;
  /**
   * Seconds after it starts that its held lives (cue-overrides.ts LIFE_HELD_LAYERS) show their closing, running out as
   * authored, the cue running on (no stop): they are let go as much sooner as every held layer takes to be on its way out
   * (PreparedVfx.lifeHeldLead). Set by a strike plan's `release` (Jayce's ring), not a cue list.
   */
  readonly letGo?: number;
  /**
   * Named emitters, at any depth (a child system's too), emit this many times as many particles, 0.05–1 each: only the
   * layers named thin out (a one-shot keeps its one particle), the rest of the system is untouched. Measured and reserved
   * apart (runtime needKey). For a run drawn many times at once (Jayce's 3-star gate ring, Fable 12-01). Omitted: none.
   */
  readonly thin?: Readonly<Record<string, number>>;
  /**
   * With `location: 'board'`: it plays this many board cells along the row (world X, + to the right, −8 to 8) from the play's
   * board point, so one play can place cues at both ends of a row (Malzahar's 3-star waves from both side edges, one
   * together group per row).
   */
  readonly boardShift?: number;
  /** With `rowSide`: how many cells the row projectile runs (with `rowToEnd`, at most this many). */
  readonly rowCells?: number;
  /**
   * With `rowSide`: it runs to the end of its row on that side (the board's own geometry: the last cell's centre plus
   * `rowBeyond` cells), capped by `rowCells`.
   */
  readonly rowToEnd?: boolean;
  /** With `rowToEnd`: cells past the last cell's centre the row ends at (0 to 1). */
  readonly rowBeyond?: number;
  /**
   * With `rowSide`: cells per second. The flight then takes its cells / rowSpeed, and the run lasts that plus what the cue
   * keeps after its nominal flight (`duration` − `travelSeconds`), so a short run near the board's edge ends sooner.
   */
  readonly rowSpeed?: number;
  /**
   * Cues of one play with the same key start together or not at all: they wait for room for all of them and are all
   * dropped once overdue, so one half of a pair never shows without the other (Vi's two row shockwaves).
   */
  readonly together?: string;
  /**
   * A projectile that falls onto its target from above instead of flying from the caster: it starts this many cells from
   * where its target stands (along world X, up, along world Z; the camera looks toward −Z, so −X and −Z are the screen's
   * left and top) and lands on the target's `targetBone`. The start is taken when it spawns. For a missile whose launcher
   * the board never shows (Caitlyn's Air Raid comet, dropped from a blimp off screen).
   */
  readonly fromAbove?: readonly [number, number, number];
  /**
   * A projectile that starts where its caster stands and runs on the floor toward where its target stands, through it,
   * `lineCells` cells in all, instead of flying from a caster bone to the target: a line missile the original casts at a
   * location with no start bone (Gangplank's ground-fire line). Both ends are taken when it spawns; it never follows.
   */
  readonly lineCells?: number;
  /** With `lineCells`: how many cells behind the caster (away from the target) the line starts; its length is unchanged. */
  readonly lineBack?: number;
  /**
   * A state its target carries (a curse, a shield): once that target is dead it is not played where the target stood, as a
   * cast's other hits and projectiles are (runtime placeTargets). Fable 11-13: Morgana's curse and Lux's shield.
   */
  readonly livingTarget?: boolean;
  /**
   * A projectile the rules settle on landing once it has left, even if its caster dies (rule receipt: the rules launch it and
   * its landing no longer needs the caster): one already flying when the caster dies flies on to its landing. One not yet
   * started still goes with the caster, as the rules do not launch it then. Only for cues drawn leaving on the rules' own
   * launch tick (Heimerdinger's rockets, Renata's missiles); LtkPlayOptions.outlivesSource covers a flight drawn later.
   */
  readonly flightOutlivesSource?: boolean;
}
/** An attack projectile's flight when no landing event times it (LtkPlayOptions.landing is absent: a dummy target, an older
 * replay, a ranged unit the rules still settle on the attack tick). Fitted, not original; with the event the rules' arrival
 * tick decides (runtime.ts landingCues). */
export const DEFAULT_ATTACK_FLIGHT_SECONDS = 0.3;
/** An attack's flying projectile written without a flight gets DEFAULT_ATTACK_FLIGHT_SECONDS; every other cue is unchanged. */
export function withAttackFlight<T extends TimelineCue>(cue: T): T {
  return (cue.action ?? 'cast') === 'attack' && cue.event === 'projectile' && !cue.stationary && cue.travelSeconds === undefined
    ? { ...cue, travelSeconds: DEFAULT_ATTACK_FLIGHT_SECONDS } : cue;
}
export type WorldPoint = readonly [number, number, number];
export interface TimelineSpawn extends TimelineCue {
  readonly sourceId: string; readonly targetId?: string; readonly point?: WorldPoint;
  /** Which strike of a perStrike cue this row is (0-based), and its flight curve when the cue fans out. */
  readonly strike?: number;
  readonly curve?: StrikeCurve;
  /** A board point's spawn faces this point, as a hit faces from its target toward the caster (LtkPlayOptions.boardFacing). */
  readonly facing?: WorldPoint;
  /** A cast-start's primary target other than the caster: the way the cast faces, though the model may still be turning. */
  readonly aimId?: string;
  /** A board point its cast-start faces instead of `aimId` (LtkPlayOptions.aimPoint). */
  readonly aimPoint?: WorldPoint;
  /** TimelineCue.fromPrimary: the unit whose place the projectile starts from. */
  readonly fromId?: string;
  /** A projectile that starts from this point instead of the caster's bone (a strike plan's gate, TimelineCue.perStrike.plan). */
  readonly fromPoint?: WorldPoint;
}
/** One strike of a play's strike plan (TimelineCue.perStrike.plan, LtkPlayOptions.strikePlan): seconds are after the cue's delay. */
export interface StrikePlan {
  /** Where the entry's board row stands and its projectile leaves from, and what that row faces. */
  readonly point: WorldPoint; readonly facing: WorldPoint;
  /** The board point its projectile lands on (a place the rules named, not a unit: it does not follow anyone). */
  readonly to: WorldPoint;
  readonly open: number; readonly gate: number; readonly launch: number; readonly flight: number;
  /** Seconds after it opens that its board row's held lives show their closing (TimelineCue.letGo), before its end (`gate`). */
  readonly release?: number;
}
/** How far a perStrike projectile's curve swings: `side` at most to either side and `lift` up, as shares of its flight. */
export interface StrikeFan { readonly side: number; readonly lift: number;
  /** The start tangent's forward share (toward the target); 0.35 when omitted. Below 0, a strike first heads back past its caster. */
  readonly forward?: number;
  /** How far each strike's climb varies around `lift`, as a share of it (0.3 when omitted): 1 spreads climbs from half to 1.5 times. */
  readonly vary?: number }
/** TimelineCue.lane. */
export interface TimelineLane { readonly cells: number; readonly out: number; readonly back: number }
/** One strike's start and end tangents (engine fixedTimeSpline, target-facing frame: right, up, forward; shares of distance). */
export interface StrikeCurve { readonly control1: readonly [number, number, number]; readonly control2: readonly [number, number, number] }
/** Rule ticks are 50 ms. */
export const STRIKE_TICK_SECONDS = 0.05;
/**
 * Ticks after the first strike that the k-th of n strikes comes: `stagger` apart, squeezed so the whole volley fits in
 * `spread` ticks, rounded to whole ticks. Designed, not original data.
 */
export function strikeOffsetTicks(k: number, n: number, stagger: number, spread: number): number {
  if (n <= 1 || k <= 0) return 0;
  return Math.round(k * Math.min(stagger, spread / (n - 1)));
}
/**
 * The k-th of n strikes' curve: the volley's start directions spread evenly from -side to +side across the caster's
 * facing, taken alternately from either end so consecutive rockets leave on opposite sides; each climbs about `lift`
 * (varied by k, `vary`), heads `forward` toward the target as it leaves, and comes down onto its target from above.
 * Designed, not traced from any original path.
 */
export function strikeCurve(k: number, n: number, fan: StrikeFan): StrikeCurve {
  const slot = k % 2 === 0 ? k / 2 : n - 1 - (k - 1) / 2;
  const across = n <= 1 ? 0 : -1 + (2 * slot) / (n - 1);
  const vary = fan.vary ?? 0.3;
  const lift = fan.lift * (1 - vary / 2 + vary * ((k * 0.6180339887) % 1));
  return { control1: [fan.side * across, lift, fan.forward ?? 0.35], control2: [0, -lift * 0.75, 1] };
}
export interface TimelineMapping {
  readonly spawns: readonly TimelineSpawn[];
  /** A partial plan is diagnostic only; never enqueue it or suppress the old action. */
  readonly unsupported: readonly { cue: TimelineCue; reason: 'missing-target' | 'self-projectile' | 'missing-point' }[];
}
/** TimelineCue.mergeTicks for one play: whether a row landing on `targetId` at rule tick `at` merges into an earlier one. */
function hitMerge(mergeTicks: number | undefined): (targetId: string, at: number) => boolean {
  const landed = new Map<string, number>();
  return (targetId, at) => {
    const last = landed.get(targetId);
    if (mergeTicks !== undefined && last !== undefined && at - last < mergeTicks) return true;
    landed.set(targetId, at); return false;
  };
}
/** Hits preserve authoritative self/ally targets. Projectiles need a distinct primary
 * endpoint; never skip self and silently retarget to a later member of the list. */
export function mapSkillTimeline(cues: readonly TimelineCue[], sourceId: string, targets: readonly string[], board?: WorldPoint, plan?: readonly StrikePlan[]): TimelineMapping {
  const unique = [...new Set(targets)], spawns: TimelineSpawn[] = [];
  const unsupported: { cue: TimelineCue; reason: 'missing-target' | 'self-projectile' | 'missing-point' }[] = [];
  for (const cue of cues) {
    if (cue.perStrike?.plan) {
      if (!plan?.length) { if (!cue.optional) unsupported.push({ cue, reason: 'missing-point' }); continue; }
      const { shown } = cue.perStrike;
      plan.forEach((entry, k) => {
        if (shown !== undefined && k >= shown) return;
        if (cue.location === 'board') spawns.push({ ...cue, sourceId, point: entry.point, facing: entry.facing, strike: k, delay: cue.delay + entry.open, duration: entry.gate,
          ...(entry.release !== undefined ? { letGo: entry.release } : {}) });
        else if (cue.event === 'projectile')
          spawns.push({ ...cue, sourceId, point: entry.to, strike: k, fromPoint: entry.point, delay: cue.delay + entry.launch, travelSeconds: entry.flight, duration: entry.flight });
      });
      continue;
    }
    if (cue.perStrike && cue.event !== 'cast-start' && cue.location !== 'board') {
      const strikes = targets.filter(id => id !== sourceId), { staggerTicks, spreadTicks, fan } = cue.perStrike;
      if (!strikes.length) { if (!cue.optional) unsupported.push({ cue, reason: 'missing-target' }); continue; }
      const { shown } = cue.perStrike, merged = hitMerge(cue.mergeTicks);
      strikes.forEach((targetId, k) => {
        if (shown !== undefined && k >= shown) return;
        const at = strikeOffsetTicks(k, strikes.length, staggerTicks, spreadTicks);
        if (merged(targetId, at)) return;
        spawns.push({ ...cue, sourceId, targetId, strike: k, delay: cue.delay + at * STRIKE_TICK_SECONDS,
          ...(cue.event === 'projectile' && fan ? { curve: strikeCurve(k, strikes.length, fan) } : {}) });
      });
      continue;
    }
    if (cue.location === 'board') {
      if (!board || board.some(n => !Number.isFinite(n))) unsupported.push({ cue, reason: 'missing-point' });
      else spawns.push({ ...cue, sourceId, point: board });
      continue;
    }
    if (cue.event === 'cast-start') { spawns.push({ ...cue, sourceId, ...(unique[0] !== undefined && unique[0] !== sourceId ? { aimId: unique[0] } : {}) }); continue; }
    if (!unique.length) { if (!cue.optional) unsupported.push({ cue, reason: 'missing-target' }); continue; }
    if (cue.event === 'projectile' && unique[0] === sourceId && !cue.selfFlight) {
      if (cue.optional) continue;
      unsupported.push({ cue, reason: 'self-projectile' }); continue;
    }
    if (cue.everyReceipt) {
      const each = targets.slice(1);
      if (!each.length) { if (!cue.optional) unsupported.push({ cue, reason: 'missing-target' }); continue; }
      // Every row of a receipt cue lands at the same time (its delay), so mergeTicks keeps one row per target.
      const merged = hitMerge(cue.mergeTicks);
      for (const targetId of each) if (!merged(targetId, 0)) spawns.push({ ...cue, sourceId, targetId, ...(cue.fromPrimary ? { fromId: targets[0] } : {}) });
      continue;
    }
    const pool = cue.others ? unique.slice(1) : unique;
    if (!pool.length) { if (!cue.optional) unsupported.push({ cue, reason: 'missing-target' }); continue; }
    for (const targetId of cue.primary ? pool.slice(0, 1) : cue.targetLimit ? pool.slice(0, cue.targetLimit) : cue.event === 'projectile' ? pool.slice(0, 1) : pool) {
      spawns.push({ ...cue, sourceId, targetId, ...(cue.fromPrimary ? { fromId: unique[0] } : {}) });
    }
  }
  // A projectile from the caster to itself is left out (self-projectile). The hit on the caster that lands when it would have
  // landed plays when it would have left instead (Fable 11-13: Lux's shield on herself, Twitch's own cast).
  for (const { cue, reason } of unsupported) if (reason === 'self-projectile') {
    const lands = cue.delay + (cue.travelSeconds ?? cue.duration);
    for (let at = 0; at < spawns.length; at++) {
      const spawn = spawns[at]!;
      if (spawn.event === 'hit' && spawn.targetId === sourceId && Math.abs(spawn.delay - lands) < 1e-6) spawns[at] = { ...spawn, delay: cue.delay };
    }
  }
  return { spawns, unsupported };
}
/** Replacement is atomic: a missing/not-yet-loaded system keeps the entire old action.
 * Legacy callers know the two built-in timelines; catalogues explicitly register other champions. */
export function selectTimeline(champion: string, cues: readonly TimelineCue[] | undefined, ready: (id: string) => boolean, registered = ['jinx', 'vi'].includes(champion)): readonly TimelineCue[] | null {
  if (!registered || !cues?.length || cues.some(cue => !ready(cue.system))) return null;
  return cues;
}
