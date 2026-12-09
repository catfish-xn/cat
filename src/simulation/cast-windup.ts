/**
 * User-approved 2026-11-15 (timing only, no numbers changed; Fable reviews each hero's timeline against the original):
 * these skills land a few ticks after the cast, as the original's first damage or heal number does. The values are fitted
 * (not original data). What is chosen on the cast (targets, amounts) stays on the cast; what lands, lands then.
 * See docs/S13_RULES_GAP.md (技能生效前摇对齐). Ekko (12-01): 自定，非原版 (matched to his afterimages' whole animation on our side;
 * no reliable official reading); to be re-checked. Sett (12-08, timing only): his slam's damage lands when the two he grabbed
 * meet, on our render's slam moment; 自定，非原版, provisional, to be re-checked (暂定待复核).
 */
export const CAST_WINDUP_TICKS = Object.freeze({ drmundo: 10, trundle: 4, zyra: 6, tristana: 12, renata: 17, ekko: 16, sett: 12 } as const);

/**
 * Wind-up batch 2 (user-approved 2026-11-15 authorization, timing only; fitted, not original data): Smeech's stabs land one
 * after another, SMEECH_STAB_TICKS apart, instead of all on the cast tick. Each stab's amount is still taken on the cast.
 * 11-25 (authorization ②, timing only): the interval is measured on official-server 14.24 footage qC7Z (not original data);
 * whether it follows attack speed is unknown, so it is fixed (was a fitted value).
 */
export const SMEECH_STAB_TICKS = 8;
/**
 * Smeech after a kill (11-25, measured on official-server 14.24 footage qC7Z, two samples, fitted; not original data): when one
 * of his stabs kills his target he stands still (no move, no attack) and goes on to the next one SMEECH_RELEAP_AFTER_KILL_TICKS
 * later: striking at once if it is already next to him, else taking off for it (SMEECH_RELEAP_FLIGHT_TICKS). Before, the
 * re-leap waited for the next stab's slot and he could walk meanwhile.
 */
export const SMEECH_RELEAP_AFTER_KILL_TICKS = 5;
/**
 * Smeech's re-leap flight (11-25, measured on official-server 14.24 footage qC7Z, one sample; not original data): when his new
 * target is not next to him he lands SMEECH_RELEAP_FLIGHT_TICKS after taking off and strikes on landing. In the air he stays on his old hex for the rules and
 * takes no step and no attack (self-chosen). The cast's own leap is unchanged (instant).
 */
export const SMEECH_RELEAP_FLIGHT_TICKS = 6;

/** Wind-up batch 2 (same authorization; fitted, not original data): Dr. Mundo's closing blast lands this many ticks after his
 * last once-a-second damage instead of on the same tick. Its amount is still taken on the cast. */
export const DRMUNDO_BLAST_AFTER_PULSE_TICKS = 5;

/** Wind-up batch 2 (same authorization; fitted, not original data): Nunu's second damage lands this many ticks after his last
 * periodic damage instead of on the same tick. Its amount is still taken on the cast. */
export const NUNU_SECOND_AFTER_PULSE_TICKS = 9;

/** Wind-up batches 3–4 (fitted, not original data): Powder lets her monkey go POWDER_MONKEY_RELEASE_TICKS after her cast; it
 * walks to the landing cell taken on the cast and explodes on arriving, POWDER_MONKEY_WALK_BASE_TICKS +
 * POWDER_MONKEY_TICKS_PER_HEX × the hexes from her (where she stood on the cast) to that cell after letting go. */
export const POWDER_MONKEY_RELEASE_TICKS = 23;
export const POWDER_MONKEY_WALK_BASE_TICKS = 1;
export const POWDER_MONKEY_TICKS_PER_HEX = 6;

/** Wind-up batch 3 (fitted, not original data): Renata's missiles fly this many ticks, so they leave her CAST_WINDUP_TICKS.renata
 * minus this after the cast. Once they have left, her death no longer stops them; before that it does. */
export const RENATA_MISSILE_FLIGHT_TICKS = 12;

/** Wind-up batch 4 (fitted, not original data; based on 3-star footage only): Malzahar's gate at 3 stars lands this many ticks
 * after the cast (damage and shred; the infection keeps landing 20 ticks after it). 1 and 2 stars keep landing on the cast. */
export const MALZAHAR_3STAR_GATE_TICKS = 26;

/** Wind-up batch 4 (fitted, not original data): Renni lifts her target (stun start) this many ticks after her cast; her stun's
 * per-tick damage and self-heal move with it, and the closing slam lands RENNI_SLAM_AFTER_STUN_TICKS after the stun ends. */
export const RENNI_LIFT_TICKS = 8;
export const RENNI_SLAM_AFTER_STUN_TICKS = 2;

/**
 * Wind-up batch 3 (fitted, not original data): a pending landing that has already left its caster lands even if the caster
 * dies; one still in the wind-up does not. Powder lets her monkey go on its release tick (g2PowderRelease): a death settled
 * on that tick still lets it go, one before does not; once let go it walks on (g2PowderMonkey / v20Powder). Renata's missiles
 * leave RENATA_MISSILE_FLIGHT_TICKS before they land.
 */
export function releasedLanding(task: { kind: string; executeAtTick: number; ordinal?: number; source: { definitionId: string }; shot?: { arrivalTick?: number }; cell?: unknown; cancellable?: boolean }, tick: number): boolean {
  if (task.kind === 'g2PowderMonkey' || task.kind === 'attackLanding') return true;
  // An Air Raid bomb past its moment in the raid (committed, then fired, then landing) comes even if she died.
  if (task.kind === 'caitlyn') return task.cell !== undefined || task.cancellable === false;
  if (task.kind === 'skillShot') return task.shot?.arrivalTick !== undefined; // a skill projectile in flight lands even if its caster died
  if (task.kind === 'g2PowderRelease') return task.executeAtTick <= tick;
  // Nami's wave: released NAMI_WAVE.releaseTicks after the cast, i.e. (firstHitTicks - releaseTicks) + ordinal × bounceTicks before
  // its n-th landing.
  if (task.kind === 'g2Landing' && task.source.definitionId === 'zoe-ability')
    return task.executeAtTick - zoeStarHitTicks(task.ordinal ?? 0) + ZOE_STAR.releaseTicks <= tick;
  if (task.kind === 'g2Landing' && task.source.definitionId === 'nami-ability')
    return task.executeAtTick - (NAMI_WAVE.firstHitTicks - NAMI_WAVE.releaseTicks) - (task.ordinal ?? 0) * NAMI_WAVE.bounceTicks <= tick;
  return task.kind === 'g2Landing' && task.source.definitionId === 'renata-ability' && task.executeAtTick - RENATA_MISSILE_FLIGHT_TICKS <= tick;
}

/** Ranged basic attacks (fitted, not original data): a ranged hero's shot flies this many ticks per hex from her to its target
 * (taken on the attack tick) and settles on arrival, at least one tick later. An instant beam (Zeri's empowered shot) settles
 * on the attack tick. docs/S13_RULES_GAP.md (远程普攻弹道命中才结算). */
export const RANGED_ATTACK_TICKS_PER_HEX = 2;
/** Per-champion overrides of RANGED_ATTACK_TICKS_PER_HEX (fitted, not original data); empty in the first version. */
export const RANGED_ATTACK_TICKS_PER_HEX_BY_CHAMPION: Readonly<Record<string, number>> = Object.freeze({});
export function rangedAttackFlightTicks(hexes: number, championId = ''): number {
  return Math.max(1, Math.ceil(hexes * (RANGED_ATTACK_TICKS_PER_HEX_BY_CHAMPION[championId] ?? RANGED_ATTACK_TICKS_PER_HEX)));
}

/**
 * Landing batch (11-20, user-approved timing only; amounts, ranges and targets unchanged, all taken on the cast). See
 * docs/S13_RULES_GAP.md (技能落地结算批). Darius's spin (damage, heal, bleed) lands on the render's hit: DARIUS_SPIN_TICKS
 * after the cast (fitted, not original data); his bleed's clock starts there, same total length.
 */
export const DARIUS_SPIN_TICKS = 12;
/** Lux's shield on an ally lands when her bent missile arrives, LUX_SHIELD_FLIGHT_TICKS after the cast (the render's missile
 * flight; fitted, not original data). On herself it lands LUX_SELF_SHIELD_TICKS after the cast (aligned to the original
 * frame by frame, see the GAP section), every star level alike. */
export const LUX_SHIELD_FLIGHT_TICKS = 6;
export const LUX_SELF_SHIELD_TICKS = 5;
/** Maddie's volley shots fly MADDIE_SHOT_TICKS_PER_HEX ticks a hex from her to the enemy they hit, at least MADDIE_SHOT_MIN_TICKS
 * (the render's flight, cue-overrides.ts; fitted, not original data). Each shot leaves on its own volley offset. */
export const MADDIE_SHOT_TICKS_PER_HEX = 2, MADDIE_SHOT_MIN_TICKS = 4;
export function maddieShotFlightTicks(hexes: number): number { return Math.max(MADDIE_SHOT_MIN_TICKS, hexes * MADDIE_SHOT_TICKS_PER_HEX); }
/**
 * Heimerdinger's rockets (the rules' copy of the render's HEIMER_ROCKETS timing in cue-overrides.ts; a test keeps the two
 * equal): the k-th of n leaves launchTicks plus its stagger after the cast and lands flightTicks later. Fitted (12-01, Fable)
 * to one official-server sample read at 30 fps in a crowded fight (first rocket out about 0.1 s after the mana bar empties,
 * the last gone about 1.45 s after it; single rockets not trackable), not original data; see docs/S13_RULES_GAP.md
 * (黑默丁格火箭时刻). The volley leaves over at most spreadTicks.
 */
export const HEIMER_ROCKET_TIMING = Object.freeze({ launchTicks: 2, flightTicks: 17, staggerTicks: 2.5, spreadTicks: 10 } as const);
export function heimerRocketLaunchTick(k: number, n: number): number {
  const t = HEIMER_ROCKET_TIMING;
  return t.launchTicks + (n <= 1 || k <= 0 ? 0 : Math.round(k * Math.min(t.staggerTicks, t.spreadTicks / (n - 1))));
}
/**
 * Mordekaiser's claw (aligned to the original frame by frame, see the GAP section; 3 stars inferred from 2): it appears
 * MORDEKAISER_CLAW_TICKS[star].appear ticks after the cast and comes down on .land, where its damage settles. His damage
 * reduction, empower and pull stay on the cast.
 */
export const MORDEKAISER_CLAW_TICKS: Readonly<Record<1 | 2 | 3, { readonly appear: number; readonly land: number }>> =
  Object.freeze({ 1: { appear: 2, land: 26 }, 2: { appear: 4, land: 27 }, 3: { appear: 4, land: 27 } });
/** Malzahar's line (11-20, the 14.24 description "a 5-hex line across the target", square to the line from him to it as in the
 * original footage; the hex axis it takes is self-chosen, board.ts hexCrossLine): this many cells on either side of the target.
 * docs/S13_RULES_GAP.md (玛尔扎哈技能直线). */
export const MALZAHAR_LINE_HALF = 2;

/** Heimerdinger's focus (11-20, user-approved; self-chosen, not original data): this share of each volley's rockets, rounded
 * down, goes to his current target; the rest pick at random as before. docs/S13_RULES_GAP.md (黑默丁格火箭集火). */
export const HEIMER_FOCUS_SHARE_BPS = 5000;

/** Swain's demon form (11-20, user-approved; aligned to the original frame by frame, see docs/S13_RULES_GAP.md 斯维因吸取跳频):
 * it drains every SWAIN_PULSE_TICKS, the first that long after the cast; each pulse settles one of SWAIN_PULSES_PER_SECOND
 * parts of the per-second heal and damage (splitTotal), so each second's total is unchanged. */
export const SWAIN_PULSE_TICKS = 5, SWAIN_PULSES_PER_SECOND = 4;

/** Mel's cast (11-20, user-approved): she lands from her dash MEL_DASH_LAND_TICKS after the cast and her bolts leave
 * MEL_RELEASE_TICKS after it (both aligned to the original frame by frame, every star level alike, 3 stars inferred; see
 * docs/S13_RULES_GAP.md 梅尔弹幕). The bolts fly MEL_BOLT_TICKS_PER_HEX a hex (self-chosen, not original data; the original's
 * hit time is not measured) and settle where they land. */
export const MEL_DASH_LAND_TICKS = 10, MEL_RELEASE_TICKS = 15, MEL_BOLT_TICKS_PER_HEX = 2;

/** Violet's combo (11-21, authorization ②; re-aligned 11-24): two jabs then an uppercut on the target taken at the cast, each
 * landing on its own tick after the cast, counted from her mana bar emptying (aligned to the original frame by frame, see
 * docs/S13_RULES_GAP.md 蔚奥莱连击). The uppercut's knock-up starts with it. */
export const VIOLET_JAB_TICKS: readonly number[] = [1, 5], VIOLET_UPPERCUT_TICKS = 21;

/** Jinx's rocket (11-21, authorization ②): it leaves JINX_ROCKET_LAUNCH_TICKS after the cast (aligned to the original frame by
 * frame; docs/S13_RULES_GAP.md 金克丝飞弹) and explodes jinxRocketFlightTicks later. Who is hit is read where it explodes. */
export const JINX_ROCKET_LAUNCH_TICKS = 27;
/**
 * Jinx's rocket flight by distance (12-01, user decision, timing only): ticks from its launch to its explosion, by hexes from
 * her cell at the launch to the epicenter; the last entry for that many hexes and more. 量自正式服画面（三条样本，一条已核实
 * 归属），非原版数据. Near (0-1 hexes) it keeps the earlier fixed flight; beyond three hexes it is extrapolated, with no sample.
 * Integers only, read from the table, so every environment lands it on the same tick.
 */
export const JINX_ROCKET_FLIGHT_TICKS_BY_HEX: readonly number[] = Object.freeze([10, 10, 13, 17, 20, 24]);
export function jinxRocketFlightTicks(hexes: number): number {
  const at = Math.min(Math.max(0, Math.trunc(hexes)), JINX_ROCKET_FLIGHT_TICKS_BY_HEX.length - 1);
  return JINX_ROCKET_FLIGHT_TICKS_BY_HEX[at]!;
}

/** Mel's normal cast fires MEL_BOLTS_PER_TARGET bolts at each target (11-21, authorization ②). Target k starts
 * MEL_TARGET_STAGGER_TICKS × k after her release and its bolts spread over MEL_BOLT_SPAN_TICKS, first to last (both aligned to
 * the original frame by frame). The single-bolt spacing is fitted, not original data: the bolts are laid evenly over the span,
 * rounding to the nearest tick (melBoltOffset). */
export const MEL_BOLTS_PER_TARGET = 10, MEL_TARGET_STAGGER_TICKS = 1, MEL_BOLT_SPAN_TICKS = 16;
/** Ticks after its target's start that bolt i (0..MEL_BOLTS_PER_TARGET-1) leaves. */
export function melBoltOffset(i: number): number { return Math.round(i * MEL_BOLT_SPAN_TICKS / (MEL_BOLTS_PER_TARGET - 1)); }

/** Jayce's ranged cast (11-21, authorization ②): crystal i (i = 0 is thrown at the nearest enemy, then by distance) lands
 * jayceCrystalLandTick(i) after the cast and stays there; the main hit on the nearest enemy lands JAYCE_MAIN_HIT_TICKS after it;
 * the crystals then explode in chain order (the nearest's first, then the farthest back toward the nearest), the n-th of the
 * chain jayceCrystalBlastTick(n) after the cast. The listed ticks are aligned to the original frame by frame (two stars); the
 * chain order rule is self-chosen, not original data. Past the listed ones (three stars, 12-08 Fable, timing only) every
 * further crystal goes off together with the last listed one, inside the listed span, as the official footage shows the
 * whole round going off at one moment (量自正式服画面); it never goes off before its own landing (self-chosen guard). */
export const JAYCE_CRYSTAL_LANDS: readonly number[] = [11, 14, 15], JAYCE_MAIN_HIT_TICKS = 33, JAYCE_CRYSTAL_BLASTS: readonly number[] = [35, 37, 40];
const extend = (list: readonly number[], i: number) => i < list.length ? list[i]! : list[list.length - 1]! + (i - list.length + 1) * (list[list.length - 1]! - list[list.length - 2]!);
export function jayceCrystalLandTick(i: number): number { return extend(JAYCE_CRYSTAL_LANDS, i); }
/** Where crystal i (of count) comes in the chain: the nearest's first, then the farthest down to the second nearest. */
export function jayceCrystalChainPlace(i: number, count: number): number { return i === 0 ? 0 : count - i; }
export function jayceCrystalBlastTick(n: number): number { return JAYCE_CRYSTAL_BLASTS[Math.min(Math.max(n, 0), JAYCE_CRYSTAL_BLASTS.length - 1)]!; }
/** The tick after his cast that crystal i of `count` goes off: its chain place's, and never before the tick after it lands. */
export function jayceCrystalGoesOffTick(i: number, count: number): number { return Math.max(jayceCrystalBlastTick(jayceCrystalChainPlace(i, count)), jayceCrystalLandTick(i) + 1); }
/** Ranged attack wind-up (fitted / self-chosen, not original data; user-approved 11-19): ticks from a ranged hero's attack start (its
 * animation and cooldown) to the launch of its shot, our animation's fire frame (the attack projectile cue) / 50 ms, rounded, at most
 * RANGED_ATTACK_WINDUP_MAX (self-chosen: a later fire frame is shown with the swing sped up so it fires on the launch tick). Never
 * more than half the current attack interval; not scaled by attack speed in this first version. docs/S13_RULES_GAP.md (远程普攻前摇). */
export const RANGED_ATTACK_WINDUP_MAX = 7;
export const RANGED_ATTACK_WINDUP_DEFAULT = 5;
export const RANGED_ATTACK_WINDUP_TICKS: Readonly<Record<string, number>> = Object.freeze({
  lux: 5, zyra: 7, tristana: 4, urgot: 5, kogmaw: 5, ezreal: 6, nami: 6, corki: 3, caitlyn: 6, leblanc: 5, powder: 5, twitch: 5,
  zeri: 5, draven: 5, jinx: 6, morgana: 5, vex: 5, ziggs: 7, renata: 5, cassiopeia: 6, mel: 6, jayce: 5,
  maddie: 5, zoe: 6, heimerdinger: 4, twistedfate: 5, silco: 6, elise: 6, gangplank: 5, swain: 5,
  // Fire frames later than the maximum take it (Fable 11-19): Malzahar's and Viktor's beam.
  malzahar: 7, viktor: 7,
});
export function rangedAttackWindupTicks(championId: string, intervalTicks: number): number {
  const ticks = Math.min(RANGED_ATTACK_WINDUP_TICKS[championId] ?? RANGED_ATTACK_WINDUP_DEFAULT, RANGED_ATTACK_WINDUP_MAX);
  return Math.max(0, Math.min(ticks, Math.floor(intervalTicks / 2)));
}

/** Sevika's punch (11-24, authorization ②, timing only): the fist lands SEVIKA_PUNCH_HIT_TICKS after her slot machine stops
 * (G23_POLICY.highRoller.slotTicks after the cast); the punch's damage, knock-back, leap, area damage and stun settle on that
 * tick. Aligned to original footage frame by frame (one sample; see docs/S13_RULES_GAP.md 塞薇卡重拳). */
export const SEVIKA_PUNCH_HIT_TICKS = 20;
/** Sevika's flamethrower (12-01, Fable, authorization ②, timing only): its first burst of damage lands SEVIKA_FLAME_FIRST_TICKS
 * after her slot machine stops; the later bursts keep their spacing from it. Read on one official-server sample (2★, 60 fps: the
 * first flame damage number shows with the first fire about 1.87 s after the mana bar empties), not original data. */
export const SEVIKA_FLAME_FIRST_TICKS = 12;

/** Cassiopeia's main bolt (11-24, authorization ②, timing only): it leaves CASSIOPEIA_BOLT_LAUNCH_TICKS after her cast (measured
 * on official footage, not original data) and settles where it lands, flying CASSIOPEIA_BOLT_TICKS_PER_HEX a hex to the target
 * (its speed from the skill data, rounded to ticks; see docs/S13_RULES_GAP.md 卡西奥佩娅主弹). */
export const CASSIOPEIA_BOLT_LAUNCH_TICKS = 10, CASSIOPEIA_BOLT_TICKS_PER_HEX = 2;
/**
 * Swain's back-row crows (12-01, Fable; executing the 11-19 approved reading that skill projectiles settle where they land):
 * the crows on his target leave SWAIN_CROW_TICKS.launch after the cast and land SWAIN_CROW_TICKS.flight later, where the
 * target's damage settles. From there one crow flies on to each nearby enemy taken on the cast, swainCrowOnwardTicks(hexes
 * from the target to it) later, where that enemy's damage settles. The renderer draws the crows from these launch and landing
 * events and keeps no timing of its own. Provisional display timing, not original data: there is no qualified official
 * back-row footage yet.
 */
export const SWAIN_CROW_TICKS = Object.freeze({ launch: 4, flight: 8 } as const);
export const SWAIN_CROW_BOUNCE = Object.freeze({ perCell: 3, minTicks: 2, maxTicks: 8 } as const);
export function swainCrowOnwardTicks(hexes: number): number {
  return Math.min(SWAIN_CROW_BOUNCE.maxTicks, Math.max(SWAIN_CROW_BOUNCE.minTicks, Math.ceil(hexes * SWAIN_CROW_BOUNCE.perCell)));
}
export const cassiopeiaBoltFlightTicks = (hexes: number): number => Math.max(1, Math.ceil(hexes * CASSIOPEIA_BOLT_TICKS_PER_HEX));

/** Steb's heal (11-24, authorization ②, timing only): it lands STEB_HEAL_TICKS after his cast; his strike stays on the cast
 * (measured on official footage, not original data; see docs/S13_RULES_GAP.md 斯特卜治疗). */
export const STEB_HEAL_TICKS = 5;
/**
 * Viktor's storm (12-01, Fable, authorization ②, timing only): it forms this many ticks after his cast, and only then knocks every
 * enemy up for StunSeconds and settles when that ends. Fitted to one official-server sample (1★, 24 fps: the pillars and damage
 * numbers come about 2.6 s after the mana bar empties, later than ours did), not original data; the same lead is used at every
 * star level (inferred).
 */
export const VIKTOR_STORM_FORM_TICKS = 13;
/**
 * Nami's wave (12-01, user via the coordinator: it bounces one enemy after another, as the 14.24 description says): it leaves
 * NAMI_WAVE.releaseTicks after her cast, lands on her target NAMI_WAVE.firstHitTicks after the cast and on each next enemy
 * NAMI_WAVE.bounceTicks after the one before; each enemy's damage settles where the wave lands on it. Once it has left it
 * lands even if she dies (releasedLanding). 量自正式服画面，非原版数据 (one 1★ sample; the bounce spacing is the mean of three
 * readings, one of them of low confidence); to be re-checked.
 */
export const NAMI_WAVE = Object.freeze({ releaseTicks: 8, firstHitTicks: 16, bounceTicks: 8 } as const);
/**
 * Zoe's star (12-01, user via the coordinator: it bounces to the farthest enemy and back, as the 14.24 description says): it lands
 * on her target ZOE_STAR.firstHitTicks after her cast; each repeat lands on its far enemy outTicks after the hit before it and
 * back on her target backTicks after that; each hit settles where the star lands. 量自正式服画面，非原版数据 (official-server 1★
 * footage read frame by frame from the mana bar's clear: the throw, the first hit and the next two; the star leaves her hand at
 * releaseTicks); to be re-checked.
 */
export const ZOE_STAR = Object.freeze({ releaseTicks: 9, firstHitTicks: 13, outTicks: 7, backTicks: 5 } as const);
/** Ticks from Zoe's cast to her star's n-th hit (0: her target; then far enemy, her target, ...). Once thrown (releaseTicks) the
 * star lands every hit even if she dies (releasedLanding). */
export function zoeStarHitTicks(n: number): number {
  return ZOE_STAR.firstHitTicks + Math.ceil(n / 2) * ZOE_STAR.outTicks + Math.floor(n / 2) * ZOE_STAR.backTicks;
}
/**
 * Akali's dash back (12-01, user acceptance via the coordinator; the 14.24 description: she throws the shuriken, dashes away, and
 * after a short delay dashes back at the target): the second strike lands AKALI_DASH_HIT_TICKS after her cast; the shuriken and
 * the mark stay on the cast. 量自正式服画面，非原版数据 (one 1★ sample; its official server is attested only by side evidence);
 * to be re-checked. Her position does not change.
 */
export const AKALI_DASH_HIT_TICKS = 17;
/**
 * Melee strikes that land a while after the attack starts (12-01, user acceptance via the coordinator; timing only), through the
 * same attack wind-up as ranged attacks (cancelled the same way; never more than half the current attack interval, so the attack
 * rate is unchanged): Vander's strike after his brace lands VANDER_STRIKE_HIT_TICKS after it starts (量自正式服画面，非原版数据: one
 * 1★ sample, its official server attested only by side evidence, lift-off to the first damage number), and Mordekaiser's
 * empowered slam MORDEKAISER_SLAM_HIT_TICKS after it starts (自定，非原版: the mace landing with the number is seen on official
 * footage; the whole swing's length is worked out from our own animation at its natural speed). Provisional; to be re-checked.
 */
export const VANDER_STRIKE_HIT_TICKS = 11, MORDEKAISER_SLAM_HIT_TICKS = 16;
export function meleeStrikeWindupTicks(ticks: number, intervalTicks: number): number { return Math.max(0, Math.min(ticks, Math.floor(intervalTicks / 2))); }

/**
 * Caitlyn's Air Raid (12-08, timing only; 指挥线 ruling): her shots keep their spacing over RaidDuration, but shot n now lands,
 * settling its damage, CAITLYN_SHOT_LAND_TICKS after its old moment (the cast tick + n of the spacing). It is fired, its centre
 * picked, CAITLYN_SHOT_FLIGHT_TICKS before it lands, and it lands on the cell that centre stood on when it was fired. Both
 * measured on official-server footage (1★, 60 fps, four shots, read from the mana bar emptying: landings about 2.02-2.05 s after
 * the old moments; the blue aim line shows about 0.35 s before each landing), provisional, not original data.
 * docs/S13_RULES_GAP.md (凯特琳炸弹落地结算).
 */
export const CAITLYN_SHOT_LAND_TICKS = 41, CAITLYN_SHOT_FLIGHT_TICKS = 7;
/**
 * Silco's jar (12-08, timing only): thrown on the cast, it settles its damage when it breaks on its target, SILCO_JAR_LAND_TICKS
 * later (skill projectile 'silco-jar'); a target that died meanwhile takes nothing and no other one is picked. His monstrosities
 * never strike before it breaks. Self-chosen and provisional, not original data: the moment the drawn jar breaks on its target.
 */
export const SILCO_JAR_LAND_TICKS = 12;
