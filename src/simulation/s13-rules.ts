import { STAR_HEALTH_PERCENT, STAR_ATTACK_PERCENT, SIX_COST_STAR_PERCENT } from './content/unit-star-scaling';

/** Finite S13 engine constants and semantic identifiers are part of the content
 * digest. A change here invalidates earlier development saves and goldens. */
export const S13_COMBAT_RULES = Object.freeze({
  tickMs: 50,
  maxTicks: 900,
  overtimeStartTick: 600,
  overtimeStackTicks: 20,
  overtimePerStackBps: 1000,
  overtimeReductionCapBps: 7000,
  overtimeMoveSpeedBonusBps: 5000,
  overtimeTiming: 'first-stack-at-600-every-20-control-half-up-min-one',
  moveIntervalTicks: 5,
  ordinaryTargeting: 'v26-p1-retain-in-range-one-step-equal-distance-lcg32-hard-cc-hold',
  meleePathing: 'v26-melee-shortest-attack-hex-hold-lcg32-tie-id-contest-wait-if-surrounded',
  abilityPowerBase: 100,
  attackCritBps: 2500,
  critMultiplierBps: 14000,
  attackMana: 10,
  damageManaBeforeBps: 100,
  damageManaBps: 300,
  damageManaCapCenti: 4250,
  castManaLockTicks: 20,
  excessCritChanceDivisor: 2,
  attackSpeedIntervalNumerator: 2000000000,
  starHealthPercent: STAR_HEALTH_PERCENT,
  starAttackPercent: STAR_ATTACK_PERCENT,
  sixCostStarPercent: SIX_COST_STAR_PERCENT, // Health only.
  sixCostAttackRounding: 'half-up',
  arithmeticRevision: 'm8-b4-catalog-1',
  modifierPipeline: 'm8-global-numeric-01-bigint-intermediates-safe-integer-results',
  damagePipeline: 'm8-g02-delivery-permissions-true-bypass-inherited-single-mitigation',
  spellCriticalStrikes: 'm8-g03-authorized-per-packet-actor-action-target-ordinal-word-threshold',
  neutralAttackTiming: 'legacy-authored-ticks-explicit-new-neutral-base-bps-final-ceil',
  attackSpeedStacking: 'original-base-times-sum-static-runtime-status-final-ceil',
  packetOrder: 'owner-action-target-ordinal',
  statusTiming: 'new-action-status-next-tick-full-duration',
  openingControlTiming: 'm8-b3-v1-bound-packet-then-surviving-target-next-tick-stun',
  periodicTiming: 'final-before-expiry-ordinary-before-actions-per-task-effect-target-rational-remainders',
  statusStacking: 'same-instance-refresh-independent-instances-strongest-retains-suppressed-burn-clock-only',
  healingPipeline: 'exact-merge-once-wound-cap-three-stage-largest-remainder-source-shares',
  shieldPipeline: 'initial-linear-decay-distinct-from-absorption-end-consumed-once',
  survivalPipeline: 'whole-batch-positive-damage-surviving-hp-and-maxhp-frozen-before-effects',
  anomalySampling: 'one-word-full-range-scale-exclude-last',
  anomalyOwnership: 'v26-r5-seat-champion-entitlement-sticky-single-copy-lexical-fallback-no-regrant',
  emptyAnomaly: 'defer-until-purchase-preserve-affordable-offer',
  damageSharing: 'all-hit-packets-including-mitigated-ricochet-one-transfer-no-recursion',
  ricochet: 'primary-lethal-only-once-per-action-no-redirect-no-recursion',
  // Landing batch (11-20, timing only): these skills settle where they land, with abilityProjectileLaunched/Landed events.
  skillLanding: 'darius-spin-lux-shield-maddie-shot-heimer-rocket-morde-claw-settle-on-landing-events-launched-landed',
  // Death-keyed rolls (Good for Something, Loot Explosion; 2026-11-20): keyed by the death's tick and unit, not its eventSeq.
  deathRollKeys: 'death-roll-key-tick-unit-v1',
  // Malzahar's gate v1 (11-20): a line across his target (14.24 description), square to him -> target (footage); axis pick self-chosen.
  malzaharGate: 'malzahar-gate-line-across-target-square-to-caster-v1',
  // Heimerdinger's focus v1 (11-20, self-chosen share HEIMER_FOCUS_SHARE_BPS): the first part of each volley at his current target.
  heimerFocus: 'heimer-rockets-focus-current-target-v1',
  // Swain's demon form drain, cadence v2 (11-20): pulses every SWAIN_PULSE_TICKS (cast-windup.ts), each a part of the per-second values (splitTotal).
  swainDrain: 'swain-drain-pulse-cadence-v2',
  // Mel's cast v2 (11-21): bolts settle where they land, her dash lands and her bolts leave later (MEL_DASH_LAND_TICKS,
  // MEL_RELEASE_TICKS in cast-windup.ts); every normal cast dashes, the third does not move; v3: ties go away from the nearest foe.
  melBarrage: 'mel-barrage-settle-on-landing-dash-each-normal-cast-away-from-foes-v3',
  // Violet's combo (11-21; v2 11-24: its ticks re-aligned from her mana bar emptying): two jabs and the uppercut each settle on their own tick (cast-windup.ts); the knock-up starts with the uppercut.
  violetCombo: 'violet-combo-settle-per-hit-v2',
  // Jinx's rocket v1 (11-21): it leaves and explodes later (cast-windup.ts) and settles where it explodes. Zap and chompers unchanged.
  // v2 (12-01, user decision): its flight follows the hexes from her cell at the launch to the epicenter (jinxRocketFlightTicks).
  jinxRocket: 'jinx-rocket-settle-on-explosion-flight-by-distance-v2',
  // Vi's slam v2 (11-21): it lands VI_SLAM_TICKS after the cast, aligned to the original (v1 was a fitted wait); the row shockwave stays on the slam.
  viSlam: 'vi-slam-aligned-to-original-v2',
  // Mel's normal-cast bolts v1 (11-21): a volley of bolts per target (MEL_BOLTS_PER_TARGET), each its own projectile, staggered by
  // target and spread over a span.
  melBolts: 'mel-normal-cast-bolt-volley-per-target-staggered-v1',
  // Jayce's ranged cast v1 (11-21): his crystals land, stay and explode one after another around their cells (cast-windup.ts).
  // v2 (12-01, Fable A): each crystal is also announced as thrown on the cast tick (display event only).
  // v3 (12-08, Fable, timing only): past the three listed explosions every crystal goes off with the third (one shared moment).
  jayceCrystals: 'jayce-crystals-thrown-land-then-explode-past-third-together-v3',
  // Ranged attack wind-up (11-19): a ranged attack starts, then launches RANGED_ATTACK_WINDUP_TICKS later (cast-windup.ts).
  rangedAttackWindup: 'ranged-attack-start-then-launch-after-windup-v1',
  // Smeech after a kill (11-25, user decision): when his stab kills the target he stands still, and SMEECH_RELEAP_AFTER_KILL_TICKS
  // later strikes the next one at once if it is next to him, else takes off and strikes on landing, SMEECH_RELEAP_FLIGHT_TICKS
  // after (cast-windup.ts). v2 (11-25 Fable): no flight to an adjacent target, the flight before landing otherwise (v1 struck on
  // take-off).
  smeechReleapAfterKill: 'smeech-stands-then-strikes-adjacent-or-flies-to-next-v2',
  // Smeech's stab interval (11-25, authorization ②): SMEECH_STAB_TICKS measured on official-server footage, fixed.
  smeechStabInterval: 'smeech-stab-interval-from-official-footage-v1',
  // Jinx's Death Rocket (11-25, user decision): it explodes on the board's centre hex on her enemies' side, mirrored for an
  // enemy-side Jinx (ability-projectile.ts jinxRocketEpicenter), so both sides' rockets fall alike.
  jinxRocketMirror: 'jinx-death-rocket-epicenter-mirrors-to-caster-side-v1',
  // Steb's heal (11-24): it lands STEB_HEAL_TICKS after his cast (cast-windup.ts).
  stebHeal: 'steb-heal-lands-after-cast-v1',
  // Cassiopeia's main bolt (11-24): it settles where it lands, CASSIOPEIA_BOLT_FLIGHT_TICKS after her cast (cast-windup.ts).
  cassiopeiaBolt: 'cassiopeia-main-bolt-settles-on-landing-v1',
  // Sevika's punch (11-24): it lands SEVIKA_PUNCH_HIT_TICKS after her slot machine stops (cast-windup.ts).
  sevikaPunch: 'sevika-punch-lands-on-fist-hit-after-slot-stop-v1',
  // Twitch's Experiment bonus (11-25, user decision): its max-HP share comes from the 14.24 client data (g2-3-experiment.ts).
  twitchExperimentShare: 'twitch-experiment-max-hp-share-from-client-data-v1',
  // Camille's kick (12-01, user decision): it lands CAMILLE_KICK_TICKS after her cast, re-timed from official footage (combat-g2-2.ts).
  camilleKick: 'camille-kick-lands-on-official-footage-timing-v1',
  // Heimerdinger's rockets (12-01, Fable, timing only): launch, stagger and flight re-fitted to official footage (cast-windup.ts HEIMER_ROCKET_TIMING).
  heimerRocketTiming: 'heimer-rockets-launch-stagger-flight-fitted-to-official-footage-v1',
  // Swain's back-row crows (12-01, Fable; the 11-19 approved landing reading): his target's and each nearby enemy's damage settle where their crows land (ability-projectile.ts).
  swainCrowLanding: 'swain-back-row-crows-settle-on-landing-v1',
  // Viktor's storm (12-01, Fable, authorization ②): it forms VIKTOR_STORM_FORM_TICKS after the cast; the knock-up and the settle follow (combat-six-cost.ts).
  viktorStormForm: 'viktor-storm-forms-before-knock-up-v1',
  // Sevika's flamethrower (12-01, Fable, authorization ②): its first burst lands SEVIKA_FLAME_FIRST_TICKS after the slot machine stops (combat-g2-3.ts).
  sevikaFlameFirst: 'sevika-flame-first-burst-after-slot-stop-v1',
  // Nami's wave and Zoe's star (12-01, user acceptance via the coordinator): each hit settles where it lands, one after another (cast-windup.ts NAMI_WAVE, ZOE_STAR).
  namiWaveLanding: 'nami-wave-bounces-settle-one-after-another-v1',
  zoeStarLanding: 'zoe-star-hits-settle-where-it-lands-v1',
  // Akali's dash back (12-01, user acceptance via the coordinator): the second strike lands AKALI_DASH_HIT_TICKS after the cast (combat-g2-2.ts).
  akaliDashLanding: 'akali-dash-back-strike-settles-after-delay-v1',
  // Ekko's afterimages (12-01, user acceptance via the coordinator): damage and shred land CAST_WINDUP_TICKS.ekko after the cast (combat-g2.ts).
  ekkoAfterimageWindup: 'ekko-afterimage-strike-after-windup-v1',
  // Vander's strike and Mordekaiser's empowered slam (12-01, user acceptance via the coordinator): they land on the attack wind-up's launch (cast-windup.ts meleeStrikeWindupTicks).
  meleeStrikeWindup: 'vander-strike-morde-slam-land-after-attack-windup-v1',
  // Tristana (12-01): display-only ricochet departure and carried-growth total events; results unchanged.
  tristanaDisplay: 'tristana-ricochet-departure-and-carried-growth-display-v1',
  // Sett's grab (12-08): one enemy on either side (user-approved, as the 14.24 text reads; numbers unchanged), and the slam's damage lands
  // CAST_WINDUP_TICKS.sett after the cast (timing only; the stun still starts on the cast) (combat-g2-2.ts settTargets).
  settEitherSide: 'sett-grabs-one-enemy-either-side-damage-on-slam-v1',
  // The ranged attack wind-up's cancel cases (11-24 Fable): the wind-up holds only for the attacker's current target; when that target changes (dies,
  // turns unselectable, is forced away) or the attacker cannot act this tick, it is cancelled.
  rangedAttackWindupCancel: 'ranged-attack-windup-cancels-when-current-target-changes-or-attacker-idle-v1',
  // Caitlyn's Air Raid (12-08, timing only): each shot is fired CAITLYN_SHOT_FLIGHT_TICKS before it lands and lands
  // CAITLYN_SHOT_LAND_TICKS after its old moment, on its centre's cell at the fire (cast-windup.ts); a fired shot lands after her death.
  caitlynBombLanding: 'caitlyn-bombs-fire-late-settle-on-landing-cell-v1',
  // Silco's jar (12-08, timing only): it settles where it breaks, SILCO_JAR_LAND_TICKS after the cast; no monstrosity strikes before.
  silcoJarLanding: 'silco-jar-settles-on-landing-v1',
  // Junker King (12-09, display only, authorization 1): Rumble's upgrades held at the start and each one going off, as events; results unchanged.
  junkerKingDisplay: 'junker-king-display-v1',
});
