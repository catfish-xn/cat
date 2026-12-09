import { createJayceCrystals } from './vfx-ltk/jayce-crystals';
import { attackCritKeys } from './attack-crits';
import { playActionEffects } from './vfx-ltk/action-dispatch';
import { projectedBox, spritesScreenBox } from './description-pick';
import type { BoardDescription } from '../board-feed';
import { pieceModel, type UnitModelChoice } from './unit-model';
import { createStarUpFx } from './star-up-fx';
/**
 * The 3D chunk's MountRenderer3d. The file keeps its original name because three-loader.ts imports it and
 * tests/rendering3d-mode.test.ts mocks that path; it is no longer only a placeholder.
 *
 * It draws the BoardScene feed (board-feed.ts) with the src/rendering3d core: hex board and bench, one piece per
 * 2D token at the same logical position (x→x, y→z), ModelCache leases with UnitActionState/UnitAnimationMixer
 * driven by display combat events. Without an asset root, or when the manifest cannot be read, pieces are
 * team-coloured pawns; missing models keep those pawns, with a portrait badge for summons when available.
 * Pointer input on the 3D board is replayed through BoardControls (hit volumes for units, the board plane for drop points):
 * BoardScene runs its own drag rules and session commands, so this layer never issues a command or reads rules itself.
 */
import { createReferenceBurst, createRenataShield, renataShieldCaster, renataShieldTarget, renataRadius, RENATA_IMPACT_DELAY } from './reference-fx';
import { prepareRenataModel } from './renata-glass';
import { createRenataMissile, RENATA_FLIGHT_SECONDS, RENATA_LAUNCH_DELAY } from './renata-missile';
import { landingPlan, planActionEffects, type EffectPlayback } from './action-effect-plan';
import { installHudStyle } from './hud-style';
import { createRenderQuality, pixelRatioFor, placeQualityButton as placeQuality } from './render-quality';
import { installShopOriginalSkin } from './shop-original-skin';
import { startOriginalUi } from './ui-original-assets';
import { startAugmentStripSkin } from './augment-strip-skin';
import { createOriginalStarMark } from './original-stars';
import {
  AmbientLight, LoopRepeat, Box3, BoxGeometry, Color, CylinderGeometry, DirectionalLight, DoubleSide, Frustum, Group, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  PerspectiveCamera, Plane, Sphere, Raycaster, RingGeometry, SRGBColorSpace, Scene, SphereGeometry, Sprite, SpriteMaterial, TextureLoader, Vector2, Vector3, WebGLRenderer,
  type BufferGeometry, type Material, type Object3D, type Texture,
} from 'three';
import { DRAG_CELL_FILL, DRAG_GRID_LAYERS, dragGridAlpha, polygonBand } from './drag-grid';
import { JAYCE_LEAP_BELOW_STAR, JAYCE_LEAP_TIMELINE, JayceLeap, LEAP_GHOST_OPACITY, LEAP_GHOST_WHITE, leapOffset } from './jayce-leap';
import {
  ModelCache, UnitActionState, UnitAnimationMixer, readParticleMesh, assetUrl, createActionEffectResolver, hexCenter,
  type ActionOutput, type ActionPlayback, type AnimationEvent, type AttackSwing, type HexGrid, type ModelLease, type ParticleEffect, type StarMark,
} from '../../rendering3d';
import type { BoardDropHint, BoardFeed, BoardFrame, BoardLegendWalk, BoardPiece, BoardScreenBox } from '../board-feed';
import type { DisplayCombatEvent } from '../../presentation/combat-display';
import { createBatch1VfxEvents, playBatch1Visual, SOFT_STOP_SECONDS, type Batch1Visual } from './vfx-ltk/batch1-events';
import { createStatusPoseEvents } from './status-pose-events';
import { createControlEndStops, createSustainStops } from './vfx-ltk/sustain-stops';
import { createTimedFormEvents } from './timed-form-events';
import { createPowderMonkeys } from './powder-monkey';
import { createTristanaStacks, tristanaShellScale } from './vfx-ltk/tristana-stacks';
import { createEkkoAfterimages } from './ekko-afterimages';
import type { TimelineVariant } from './vfx-ltk/timeline';
import type { MountRenderer3d, Renderer3d } from './contract';
import { AssetPreloader, describePreload, openAssetStore, readPackList, readPrecacheList } from './asset-preload';
import { createAssetReader, type AssetReader, type ModelTiming } from './asset-reader';
import { LEGEND_FALLBACK_MODEL, LEGEND_MODEL, createTabletop, resolveDefaultLegend } from './tabletop';
import { createCarouselStage } from './carousel-stage';
import { offerLegendPicker } from './legend-picker';
import { createTraitProps } from './trait-props';
import { createGoldMines, GOLD_MINE_MODEL, minesFrameFor } from './gold-mines';
import { DEFAULT_BOARD, arenaBench, createBoardArena, type BoardArena } from './board-arena';
import { DEFAULT_FAR, farToCover } from './camera-far';
import { loadChampionLighting } from './champion-lighting';
import { createScoutStage } from './scout-stage';
// Kept local on purpose: importing a 2D module from here makes Rollup fold it into the render3d manual chunk,
// so the 2D entry statically imports all of three.js (rendering3d-isolation). Mirrors ../online/mutation-cell.
const MUTATION_CELL_COLOR = '#c47cff';
function isMutationCell(cell: { readonly col: number; readonly row: number }, marker: { readonly col: number; readonly row: number } | null | undefined, ownBoard: boolean): boolean {
  return ownBoard && !!marker && cell.col === marker.col && cell.row === marker.row;
}
import { DEFAULT_METER_COLORS, createUnitOverhead, type MeterColors, type UnitOverhead } from './unit-overhead';
import { ENVELOPE_ACTIONS, LOOPING_ACTIONS, HOVERING_MODELS, animationEnvelope, animationEnvelopeSliced, fitModel, readUnitScale, standingFeet, standingSupport, starBodyScaleOf, STAGE_BODY_FACTOR, STAGE_SOURCE_SCALE, type Envelope } from './model-fit';
import { FEET_IN_PLACE_CLIPS, feetInPlace, rescaleModelGrounding, updateModelGrounding } from './model-grounding';
import { OverheadFollow, castMovesBars, missingCastTravelClips, overheadHeights } from './overhead-follow';
import { CAST_AIMED_UNITS, HeadingTurn, desiredHeading, headingToward, restHeading } from './unit-facing';
import { CastLunge, CastRetreat, castLungeFor, castRetreatFor, retreatOffset, SETT_YANK, SettYank, yankOffsets } from './cast-lunge';
import { CARRY_HOLDS, CarryMotion, CONTROL_3D, hitFlashSpot, HolderPose, carryRise, heldBarLift, ControlMotion, DISPLACEMENT_HOP, GRAB_3D, DISPLACEMENT_REASONS, createHitFlash, createStunHalo, displacementHop, type CarryOffset, type HitFlash, type StunHalo } from './unit-control';
import { ViktorStorms } from './viktor-storm';
import { WINDUP_SECONDS, tracerDelay, castEffectTuning, createSkillFeel, effectCorrection, impactDelay, impactFeel, simplifyCast, skillColor, skillFeelFor, skillFxOff, attachedOff } from './skill-feel';
import { createEffectLibrary } from './effect-library';
import { createVfxLibrary } from './vfx-ltk/loader';
import { BEAM_FLIGHT_SECONDS, MIN_FLIGHT_SECONDS, createLtkRuntime, type AttackLanding } from './vfx-ltk/runtime';
import { attackEventLanding, attackKey, attackLandings, attackLaunchOf, attackPlayOptions, pacedAttackRelease, windupLanding } from './vfx-ltk/attack-landing';
import { VANDER_STRIKE_BONE, VANDER_STRIKE_BRANCH, VanderStrikes, vanderCastMetadata, vanderStrikeWait } from './vander-brace';
import { VIKTOR_FIELD_DELAY, CAST_FINISH, CAST_PROTECT_SECONDS, CAST_STRIKE, CRIT_SKILL_HIT, EMPOWERED_ATTACK_SWING, CUE_END_STOPS, CUE_RULE_STOPS, DRAVEN_AXE, EKKO_STRIKE_SECONDS, SETT_SLAM_SECONDS, LEBLANC_CHAIN_FROM_PRIMARY, RUMBLE_MISSILE, SHIELD_END_FADE_SECONDS, STUN_END_FADE_SECONDS, TIMED_FORM_STOPS } from './vfx-ltk/cue-overrides';
import { ATTACK_HOLD_UNITS } from '../../rendering3d/attack-hold';
import { createAnvilIdleLoop } from './anvil-idle-vfx';
import { createBatch2VfxBridge } from './vfx-ltk/batch2-bridge';
import { batch3ModelId, createBatch3Vfx } from './vfx-ltk/batch3/controller';
import { gateEnds } from './vfx-ltk/gate-ends';
import { MALZAHAR_WAVE, malzaharRowPlays, malzaharWaves } from './vfx-ltk/malzahar-waves';
import { cellAt, rowStrikeCells } from './vfx-ltk/rumble-row';
import { FX_SCALE } from './vfx-ltk/particles';
import { ARENA_UNIT_SCALE, BOARD_CELL, CHAMPION_SOURCE_SCALE, WEAPON_BONE } from './vfx-ltk/fx-size';
/** A quad spans twice its scale0 (scale0 is a half-extent, as vfx-ltk materials.ts REACH draws it). */
const OLD_PATH_QUAD_REACH = 2;
import { createLoadReport, createModelWarmup } from './model-warmup';
import { ENVELOPE_STORE_TIMEOUT_MS, envelopeSource, openEnvelopeStore } from './envelope-store';
import { createModelRetention, releaseAfterUpload } from './model-memory';
import { isLegendModel } from './legend-load';
import { registerGolemModels } from './summon-models';
import { createPvpPortal } from './pvp-portal';
import { createPresentationLighting, readQuality3d } from './presentation-lighting';
import { AttackCadence } from './attack-cadence';
import { admitEffect, effectImportance, type EffectImportance } from './effect-budget';

const MANIFEST_TIMEOUT_MS = 4000;
/** precache.json (~0.5 MB) and packs.json over a slow tunnel can take several seconds; timing out would silently
 * drop to the unversioned, unpacked per-file path, so they get longer and one more try. */
const INDEX_TIMEOUT_MS = 20000;
/** Placeholder pawn size in board units (2D logical pixels); a hex is 2 × hexRadius (68) tall and √3 × 68 wide. */
const PAWN_HEIGHT = 56, PAWN_WIDTH = 40;
/**
 * League models are scaled to their full bbox height (D7 build-report), so every
 * champion stands this tall. Width is capped at 110 (just under a hex, √3 × 68 ≈ 118, and fits a bench slot), so
 * short wide models (Urgot, Corki) stay in their own cell; tested locally on the 60 real models, slim ones (Jinx, Vi)
 * are unchanged by the cap.
 */
const MODEL_HEIGHT = 92, MODEL_WIDTH = 110;
/** Seconds a dying piece stays up when its model has no death clip (or is a pawn). */
const DEATH_FALLBACK_SECONDS = 1.2;
/** Seconds for a piece to glide to a new token position; the 2D tween itself is 0.22 s. */
const FOLLOW_SECONDS = 0.12;
/**
 * Leaps the rules time with an abilityMarker (its tick = take-off, arrivalTick = landing, cell = landing cell): the piece flies
 * there over those ticks instead of standing still until the landing's movement and then gliding after it. Smeech's re-leap
 * after a kill (rules: SMEECH_RELEAP_FLIGHT_TICKS). The arc's height, as a share of the body's drawn height, is our own value
 * (自定), not original data. A leap whose token has not reached the landing cell this long after landing lets go anyway.
 */
const RULE_LEAPS: ReadonlySet<string> = new Set(['smeech-leap-again']);
const RULE_LEAP = { liftShare: 0.6, holdSeconds: 0.6 } as const;
const TEAM_COLOR = { player: '#3d8fd1', enemy: '#d1504a' } as const;
const ANIMATION_EVENTS = new Set(['movement', 'death', 'unitRevived', 'attack', 'cast', 'packetDamage', 'heal', 'attackWindup', 'attackWindupCancelled']);
/** CSS pixels before a press becomes a drag; BoardScene's own threshold is 6. */
const DRAG_THRESHOLD = 6;
/** The dragged piece floats this far above the board. */
const DRAG_LIFT = 10;
/** A selected piece stays close to the floor; dragging raises it a little further. */
const SELECT_LIFT = 5;
const DROP_COLOR = { allowed: '#68ddd0', refused: '#f08080' } as const;
/** Live action effects at most; later ones are dropped rather than queued. */
const MAX_EFFECTS = 48;
/**
 * Action effects started per frame at most, and waiting at most (a burst of casts spreads over a few frames instead of
 * stalling one); one still waiting STALE_SECONDS past its time is dropped, as its moment has gone.
 */
const MAX_STARTS_PER_FRAME = 6, MAX_QUEUED = 64, STALE_SECONDS = 0.3;
/** A batch of combat events spanning more ticks than this (catching up after dropped frames) plays effects for its last ticks only. */
const EFFECT_TICKS = 2;
/**
 * A cast or a swing this many rule ticks (one second) or more before its batch's last tick starts no unit action: by then it
 * would have played out (a view joining mid-combat hands over every earlier event at once). Shorter catch-ups start them all.
 */
const ACTION_STALE_TICKS = 20;
/** A combat step lands every MOVE_INTERVAL_TICKS (250 ms): a run must outlast it, or the piece drops to idle between cells. */
const ACTION_CONFIG = { durations: { move: 0.3 } };
/** A cast's playback with the part of it that holds off the unit's next swing, where the unit has one (CAST_PROTECT_SECONDS). */
const castProtected = (view: { definitionId: string; starLevel: number }, action: string, playback: ActionPlayback | null): ActionPlayback | null =>
  action === 'cast' && playback && Object.hasOwn(CAST_PROTECT_SECONDS, view.definitionId)
    ? { ...playback, protectSeconds: Math.min(playback.durationSeconds, CAST_PROTECT_SECONDS[view.definitionId]!(view.starLevel)) } : playback;
/**
 * A model's cast metadata, with the cast strike the rules settle on a fixed tick for that unit (CAST_STRIKE), the finish
 * the rules' event ends its cast with (CAST_FINISH), and Vander's brace and strike.
 */
const castMetadata = (definitionId: string, lease: ModelLease) => {
  const meta = { ...lease,
    ...(Object.hasOwn(CAST_STRIKE, definitionId) ? { castStrike: CAST_STRIKE[definitionId] } : {}),
    ...(Object.hasOwn(CAST_FINISH, definitionId) ? { castFinish: CAST_FINISH[definitionId] } : {}),
    // Jayce's back-row cast below 3 stars is a leap out, a knock and a leap back (jayce-leap.ts).
    ...(definitionId === 'jayce' ? { castTimeline: JAYCE_LEAP_TIMELINE } : {}) };
  // Vander's cast is his brace; his strike plays on a later attack (vander-brace.ts).
  return definitionId === 'vander' ? vanderCastMetadata(meta) : meta;
};
/**
 * A swing's playback with the part before its impact held against a decorative flinch (ActionPlayback.protectSeconds): up to
 * its release frame where the model has one, else its impact as the renderer saw it start (PieceView.attackImpact), else half
 * the swing (self-chosen, not original). A playback that already says how long it holds keeps that.
 */
const attackProtected = (view: { attackImpact?: number }, action: string, playback: ActionPlayback | null): ActionPlayback | null => {
  if (action !== 'attack' || !playback || playback.protectSeconds !== undefined) return playback;
  const impact = playback.release?.atSeconds ?? view.attackImpact ?? playback.durationSeconds / 2;
  return { ...playback, protectSeconds: Math.max(0, Math.min(playback.durationSeconds, impact)) };
};
/** League game units -> board units for particle effects, the same for every champion so a shared effect keeps its
 * authored size. The median of the drawn height over the models' own heights, taken from the assets as they are, not
 * hand-tuned (2026-10-20).
 * Models are height-normalised, so following each body's own scale made small champions' effects up to 3x larger. */
// FX_SCALE is shared with the ported engine (vfx-ltk/particles.ts).
/**
 * PvE monsters (docs/ASSETS3D_NEUTRALS.md): target height and ground offset as fractions of MODEL_HEIGHT, scaled from
 * the GLB box once per lease with no width cap (wolves' tails and the dragon's wings span cells; visual only). Ranged
 * minions are set lower than the doc's value because their bind pose is low against their idle: 0.43 stands about as
 * tall as a melee minion. The dragon keeps its idle flight height (no offset). A monster missing here is fitted as a champion.
 */
const MONSTER_FIT: Readonly<Record<string, { readonly height: number; readonly lift: number }>> = {
  'pve-minion-melee': { height: 0.57, lift: -0.03 }, 'pve-minion-ranged': { height: 0.43, lift: 0.02 },
  'pve-krug': { height: 0.78, lift: 0.03 },
  'pve-wolf-large': { height: 0.87, lift: 0.01 }, 'pve-wolf-small': { height: 0.52, lift: 0.04 },
  'pve-razorbeak-large': { height: 0.87, lift: 0.1 }, 'pve-razorbeak-small': { height: 0.48, lift: 0.05 },
  'pve-elder-dragon': { height: 1.52, lift: 0 }, 'pve-rift-herald': { height: 1.36, lift: 0.01 },
};
/** Minion tiers A/B/C share one look: 'pve-minion-melee-b' → 'pve-minion-melee'. */
const monsterFit = (definitionId: string) => MONSTER_FIT[definitionId] ?? MONSTER_FIT[definitionId.replace(/-[a-c]$/, '')];
/** Overhead star row: each star this many board units wide, its center this far above the body's top. */
const STAR_SIZE = 12, STAR_GAP = 12;
/** Target-anchored effects sit this share of the target's drawn height up, roughly its chest (was 0.45 × MODEL_HEIGHT for every body). */
const IMPACT_SHARE = 0.45;
/** A piece's hit cylinder radius as a fraction of hexRadius: neighbouring cells (√3 × r apart) and bench slots stay apart. */
const PICK_RADIUS = 0.8;
/** Board units the camera fit adds beyond the near (bench) edge, including the drop marker's outer radius (33). */
const FRAME_NEAR_PAD = 36;
/** Fit-then-centre passes for the camera framing (each pass shrinks the off-centre left by the previous one). */
const FRAME_PASSES = 4;
/** A bench cell marker's side as a fraction of the cell spacing (square, as TFT draws its bench). */
const BENCH_CELL_FILL = 0.88;

/**
 * How close a ray (unit direction) passes to a piece's upright axis, the segment from `base` up `height`. A piece is under the pointer when the distance is within its pick
 * radius (a capsule around the axis, so the star row on top counts too).
 */
function axisDistance(origin: Vector3, direction: Vector3, base: Vector3, height: number): number {
  const ox = origin.x - base.x, oz = origin.z - base.z;
  const a = direction.x * direction.x + direction.z * direction.z;
  // Where the ray passes the vertical line closest (seen from above), then clamped onto the segment.
  let t = a > 1e-12 ? Math.max(0, -(ox * direction.x + oz * direction.z) / a) : 0;
  const y = origin.y + direction.y * t, clamped = Math.min(base.y + height, Math.max(base.y, y));
  if (clamped !== y) {
    // Above or below the segment: the ray's closest point to that end instead.
    const ex = base.x - origin.x, ey = clamped - origin.y, ez = base.z - origin.z;
    t = Math.max(0, ex * direction.x + ey * direction.y + ez * direction.z);
    return Math.hypot(origin.x + direction.x * t - base.x, origin.y + direction.y * t - clamped, origin.z + direction.z * t - base.z);
  }
  return Math.hypot(ox + direction.x * t, oz + direction.z * t);
}

// Injected by three-loader.ts: a static import would make Rollup move board-feed.ts (also used by BoardScene)
// into this chunk and the 2D entry would then load the whole 3D chunk.
let feed: BoardFeed | null = null;
let reducedMotion = () => false;
export function useReducedMotion(read: () => boolean): void { reducedMotion = read; }
export function useBoardFeed(next: BoardFeed): void { feed = next; }
// Injected the same way: the shell's one-line preload status (asset-preload.ts describePreload).
// `fraction` is the share downloaded while a download runs (the shell's progress bar), null once there is none.
let assetProgress: ((text: string, fraction: number | null) => void) | null = null;
export function useAssetProgress(next: (text: string, fraction: number | null) => void): void { assetProgress = next; }
// Injected the same way: models a game is likely to show first (the cheapest shop tiers), warmed while idle.
let warmModels: readonly string[] = [];
export function useWarmModels(next: readonly string[]): void { warmModels = next; }
// Injected the same way: what the shell does when this renderer's WebGL context was lost and came back (mount a fresh
// one); each renderer keeps the one set when it mounted.
let contextRestored: (() => void) | null = null;
export function useContextRestored(next: () => void): void { contextRestored = next; }
// Injected the same way: the 2D theme's star color (presentation/theme.ts starColor), so 2D and 3D stars match.
let starColorFor: (level: number) => string = () => '#ffd34d';
export function useStarColor(next: (level: number) => string): void { starColorFor = next; }
// Injected the same way: the 2D theme's cost color (presentation/theme.ts costColor) for the carousel's overhead marks.
let costColorFor: ((cost: number) => string) | undefined;
export function useCostColor(next: (cost: number) => string): void { costColorFor = next; }
// Injected the same way: the 2D theme's meter colors (presentation/theme.ts THEME.color), so 2D and 3D bars match.
let meterColors: MeterColors = DEFAULT_METER_COLORS;
export function useMeterColors(next: MeterColors): void { meterColors = next; }
// Injected the same way: the 2D bundle's item icon URL (presentation/s13-assets.ts), for a scouted seat's items.
let itemIconFor: (id: string) => string | null = () => null;
export function useItemIcon(next: (id: string) => string | null): void { itemIconFor = next; }
let hasAnomalyFor: (native: string | undefined, items: readonly string[]) => boolean = native => Boolean(native);
export function useAnomalyMark(next: typeof hasAnomalyFor): void { hasAnomalyFor = next; }
let championIconFor: (id: string) => string | null = () => null;
/**
 * Anvils (锻造器) are bench units without stars; their own icon stands in until their optional model loads. The rules' isAnvil
 * is injected by the 2D loader so this chunk imports nothing from the rules.
 */
let isAnvilPiece: (definitionId: string) => boolean = () => false;
export function useAnvilTest(next: (definitionId: string) => boolean): void { isAnvilPiece = next; }
// The shop cost of a definition (simulation/units), injected by three-loader.ts like the anvil test: a five-cost three-star
// draws bigger (model-fit.ts FIVE_COST_THREE_STAR_SCALE).
export { useUnitCost } from './model-fit';
export function useChampionIcon(next: (id: string) => string | null): void { championIconFor = next; }

/** `modelSha`: each model's envelope source (envelope-store.ts: file sha256 from precache.json + clip settings), by model id. */
type Models = { cache: ModelCache; status: 'assets'; detail: string; preloader: AssetPreloader; reader: AssetReader; preloaded: Promise<unknown>; modelSha: ReadonlyMap<string, string> }
  | { cache: null; status: 'placeholder'; detail: string; preloader: null; reader: null; preloaded: null; modelSha?: undefined };

const fetchJson = async (url: string, timeoutMs = MANIFEST_TIMEOUT_MS): Promise<unknown> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal, cache: 'no-cache' });
    if (!response.ok) throw new Error(`http-${response.status}`);
    return await response.json();
  } finally { clearTimeout(timer); }
};
/** An index file, or null when the root has none (HTTP error); a timeout or dropped link gets one more try. */
const fetchIndex = async (url: string): Promise<unknown> => {
  for (let attempt = 0; ; attempt++) {
    try { return await fetchJson(url, INDEX_TIMEOUT_MS); }
    catch (error) { if (attempt >= 1 || /^http-\d+$/.test((error as Error)?.message ?? '')) return null; }
  }
};

async function openModels(assetBase: string | null, renderer: WebGLRenderer, onProgress?: (text: string, fraction: number | null) => void,
  onModel?: ModelTiming): Promise<Models> {
  const none = (detail: string): Models => ({ cache: null, status: 'placeholder', detail, preloader: null, reader: null, preloaded: null });
  if (!assetBase) return none('未配置 3D 素材，显示占位棋子');
  let manifest: unknown;
  try { manifest = await fetchJson(`${assetBase}manifest.json`); }
  catch (error) {
    const status = /^http-(\d+)$/.exec((error as Error)?.message ?? '')?.[1];
    return none(status ? `素材清单读取失败（HTTP ${status}），显示占位棋子` : '素材地址无法访问或清单格式不符，显示占位棋子');
  }
  try {
    // Everything under the root goes through the preloader; the cache keeps models it has already decoded.
    let preloader: AssetPreloader | null = null;
    const reader = createAssetReader(renderer, url => preloader!.read(url.slice(assetBase.length)), onModel);
    // Once on the GPU a model's CPU-side copies go (model-memory.ts), except little legends: the lobby's legend picker
    // draws those with a renderer of its own, which uploads them again.
    const legendUrls = new Set<string>();
    const cache = new ModelCache(manifest, assetBase, url => reader.readModel(url).then(model => {
      const renata = cache.manifest.models.renata;
      if (renata && url === assetUrl(assetBase, renata.path)) prepareRenataModel(model.scene);
      if (!legendUrls.has(url)) releaseAfterUpload(model.scene);
      return model;
    }));
    registerGolemModels(cache.manifest);
    for (const [id, entry] of Object.entries(cache.manifest.models)) if (isLegendModel(id)) legendUrls.add(assetUrl(assetBase, entry.path));
    const list = readPrecacheList(await fetchIndex(`${assetBase}precache.json`), cache.manifest);
    // Optional: a root without packs.json (or with one that disagrees with precache) downloads file by file.
    const packs = readPackList(await fetchIndex(`${assetBase}packs.json`), list);
    const store = await openAssetStore();
    preloader = new AssetPreloader(assetBase, list, store, { packs });
    if (onProgress) preloader.onProgress(progress => onProgress(describePreload(progress), progress.state !== 'downloading' ? null
      : progress.totalBytes > 0 ? progress.readyBytes / progress.totalBytes : progress.readyFiles / Math.max(1, progress.totalFiles)));
    void navigator.storage?.persist?.().catch(() => false);
    const preloaded = preloader.start().catch(() => null);
    const shaByPath = new Map(list.files.flatMap(file => file.sha256 ? [[file.path, file.sha256] as const] : []));
    const modelSha = new Map(Object.entries(cache.manifest.models).flatMap(([id, entry]) => {
      const sha = shaByPath.get(entry.path); return sha ? [[id, envelopeSource(sha, entry)] as const] : [];
    }));
    return { cache, status: 'assets', detail: `已读取素材清单（${Object.keys(cache.manifest.models).length} 个模型）`, preloader, reader, preloaded, modelSha };
  } catch {
    return none('素材地址无法访问或清单格式不符，显示占位棋子');
  }
}

/** Preview staging for one effect (assets3d action-bindings.json `playback`); approximate, not gameplay timing. */
type ResolveEffects = (unit: string, action: 'attack' | 'cast') => readonly { id: string }[];
interface ActionEffectPlan { resolve: ResolveEffects; playback: Record<string, EffectPlayback> }

/** Optional: an asset root whose manifest names actionEffects plays them on attack/cast; anything unreadable plays none. */
async function openActionEffects(models: Models, assetBase: string | null): Promise<ActionEffectPlan | null> {
  if (!models.cache || !assetBase || !models.cache.manifest.actionEffects) return null;
  try {
    const resolve = createActionEffectResolver(models.cache.manifest);
    const playback: Record<string, EffectPlayback> = {};
    const response = await fetch(`${assetBase}action-bindings.json`, { cache: 'no-cache' }).catch(() => null);
    const entries = response?.ok ? (await response.json() as { playback?: unknown }).playback : null;
    if (entries && typeof entries === 'object') for (const [id, raw] of Object.entries(entries as Record<string, Record<string, unknown>>)) {
      const anchor = raw.anchor, delay = Number(raw.delay), maxDuration = Number(raw.maxDuration);
      if ((anchor !== 'source' && anchor !== 'target' && anchor !== 'projectile') || !(delay >= 0) || !(maxDuration > 0)) continue;
      playback[id] = { anchor, bone: typeof raw.bone === 'string' ? raw.bone : undefined, delay, maxDuration };
    }
    return { resolve, playback };
  } catch { return null; }
}

interface PieceView {
  readonly root: Group; state: UnitActionState;
  /**
   * Overhead stars, a scene child that follows `root` each frame (kept out of root so its bounds stay the body's).
   * Null on a PvE monster: as in TFT, monsters carry only their health bar.
   */
  stars: StarMark | null; starHeight: number;
  /** HP/mana bars and worn items over the head (unit-overhead.ts); a scene child placed each frame like the stars. */
  readonly overhead: UnitOverhead;
  /** World height of the top of its bar row this frame, while one is drawn (vfx-ltk VfxUnit.overheadTop). */
  overheadTop?: number;
  /** World place of the top of its bar row this frame, while one is drawn (vfx-ltk VfxUnit.overheadAt). */
  overheadAt?: { x: number; y: number; z: number };
  body: Object3D | null; lease: ModelLease | null; mixer: UnitAnimationMixer | null; team: BoardPiece['team'];
  definitionId: string; model: UnitModelChoice; bodyRevision: number; target: Vector3; placed: boolean; disposed: boolean;
  /** A summon that appeared or was revived in the shown combat: plays its spawn clip once its mixer is ready. */
  rise: boolean;
  /** False while BoardScene reports the unit dead in the shown combat; a dead piece is never picked. */
  alive: boolean;
  starLevel: number; form: 'front' | 'back';
  castBranch?: string;
  /** The clip the unit's next attack plays instead of its attack clip (EMPOWERED_ATTACK_SWING), while its attacks are empowered. */
  attackSwing?: AttackSwing;
  /** The rule's cast number for this unit's last cast (cast event `castIndex`, 1 on its first cast); 0 = not reported. */
  castIndex: number;
  readonly attackCadence: AttackCadence;
  /** Seconds from its current swing's start to its impact, as the renderer saw the swing start (attackProtected). */
  attackImpact?: number;
  /** Seconds the death action still has to play while dead (0 = hidden); 'loading' until its model can play it. */
  dyingFor: number | 'loading' | null;
  /**
   * The model's world scale when it is drawn at its official unitScale (model-fit.ts), else null. The caster's own
   * effects (on its bones or launched from them) then share it, as the skin scale sizes the whole character.
   */
  modelScale: number | null;
  /** The star factor (STAR_BODY_SCALE) the attached champion body carries now; 1 on a pawn or a monster. */
  starScale: number;
  /** The unit it last attacked or cast on in the shown combat (null: none, itself, or gone): it turns to look at it. */
  facing: string | null;
  /** It has attacked or cast since its last step (or rule leap) in the shown combat: it looks at `facing` even while its body
   * still glides the last bit to its cell (unit-facing.ts settled). */
  settled: boolean;
  /**
   * A board point it turns to look at instead of `facing` from `from` until `until` (renderer clock seconds), smoothly like any
   * other turn: the battle-2 bridge points Jinx at where her rocket lands while she fires it (batch2-bridge.ts facePoint).
   */
  facePoint: { readonly x: number; readonly z: number; readonly from: number; readonly until: number; readonly turnSeconds?: number } | null;
  /** Its root's rotation.y, turned smoothly (unit-facing.ts). */
  readonly turn: HeadingTurn;
  /** It stands in (or glides to) a bench cell this frame: it keeps its rest heading and never turns (unit-facing.ts). */
  onBench: boolean;
  /** 家人团聚 easter egg in planning: its model's dance clip ('clip') or, without one, a hop in place ('hop'). */
  dance: 'clip' | 'hop' | null;
  /** A cast drawn as a dash toward its target (cast-lunge.ts): only the body is offset, never the root. */
  lunge: CastLunge | CastRetreat | SettYank | null;
  /** The body-local (x, z) offset the lunge has put on `body`, taken off again before the body changes. */
  lungeOffset: { x: number; z: number };
  /** Jayce's back-row leap (jayce-leap.ts): the body goes to the enemy and back; his bars and ring stay on his hex. */
  jayceLeap: JayceLeap | null;
  /** The body-local (x, z) offset the leap has put on `body`. */
  leapApplied: { x: number; z: number };
  /** While he is out of his hex: his body's materials swapped for faded clones. */
  leapGhost: { swapped: Map<Mesh, Material | Material[]> } | null;
  /** Stun/knock-up drawn from BoardPiece.control (unit-control.ts): the lift curve and the star ring over the head. */
  readonly control: ControlMotion;
  halo: StunHalo | null;
  /** True while the control holds the piece's flinch pose (UnitActionState.stun), until the motion releases it. */
  held: boolean;
  /** The body-local y the knock-up has put on `body`, taken off again before the body changes. */
  liftOffset: number;
  /** The body-local x rotation (backward lean) the knock-up has put on `body`, taken off again before the body changes. */
  leanOffset: number;
  /** Seconds into a forced move's hop (pulled, grabbed, knocked back), null when none. */
  hop: number | null;
  /**
   * A leap the rules time with a marker (RULE_LEAPS): from where it stood to the landing cell, landing on the rules' landing
   * tick, while the rules keep it on its old hex until then. Held on the landing cell until its token gets there.
   */
  leap: { readonly from: Vector3; readonly to: Vector3; readonly seconds: number; elapsed: number } | null;
  /** The world (x, z) the lunge has moved the body by (lungeOffset before it was turned into the body's frame). */
  lungeWorld: { x: number; z: number };
  /** Held up by another piece (unit-control.ts CarryMotion; presentation only), its holder's id, and the body-local (x, z) it has put on `body`. */
  readonly carry: CarryMotion;
  /** As a holder (CARRY_HOLDS pose): its lift, held pose and slam over its own action while it holds someone up. */
  readonly holdPose: HolderPose;
  carryHolder: string | null;
  carryApplied: { x: number; z: number };
  /** Where the drawn body has travelled from its spot (lunges; root motion and jumps on a League model): its bars follow it. */
  follow: OverheadFollow;
  /** The loaded model's manifest id: picks its cast clips that move the bars (overhead-follow.ts CAST_TRAVEL_CLIPS). */
  bodyModelId: string | null;
}
function deathSeconds(view: PieceView): number {
  const lease = view.lease, name = lease?.animationNames.death ?? 'death';
  const clip = lease?.animations.find(candidate => candidate.name === name);
  return clip && clip.duration > 0 ? clip.duration : DEATH_FALLBACK_SECONDS;
}

/** Scales a model to `height` (and at most `width` across when given), feet on y=0 (D7 keeps League units; see planning/3d). */
function fit(body: Object3D, height: number, width = Infinity): Object3D {
  const box = new Box3().setFromObject(body), size = box.getSize(new Vector3());
  const scale = Math.min(size.y > 0 ? height / size.y : Infinity, Math.max(size.x, size.z) > 0 ? width / Math.max(size.x, size.z) : Infinity);
  if (!Number.isFinite(scale)) return body;
  body.scale.multiplyScalar(scale);
  body.position.y -= box.min.y * scale;
  return body;
}

export const mountRenderer3d: MountRenderer3d = async (host, options) => {
  installHudStyle();
  // A laptop with two GPUs draws the board on the faster one (browsers may otherwise pick the integrated one).
  const renderer = new WebGLRenderer({ antialias: true, stencil: true, powerPreference: 'high-performance' });
  // First-batch load report (model-warmup.ts): model reads are keyed back to their manifest id by path.
  // One report per match: a new match (body[data-m6-mode] turning active) starts it again.
  let loadReport = createLoadReport(), timeUpload = false, reported = false;
  const modelByUrl = new Map<string, string>();
  delete (globalThis as { __render3dLoad?: unknown }).__render3dLoad;
  const models = await openModels(options.assetBase, renderer, assetProgress ?? undefined,
    (url, readMs, parseMs) => loadReport.read(modelByUrl.get(url) ?? url, readMs, parseMs));
  if (models.cache) for (const [id, entry] of Object.entries(models.cache.manifest.models)) modelByUrl.set(assetUrl(models.cache.root, entry.path), id);
  const shopSkin = installShopOriginalSkin(options.assetBase, models.preloader ? path => models.preloader!.read(path) : undefined);
  // The board's champion light (champion-lighting.ts) is read alongside; without it champions keep the scene lights.
  const championLight = models.cache ? loadChampionLighting(models.cache.manifest, options.assetBase, DEFAULT_BOARD,
    readQuality3d(typeof location === 'undefined' ? '' : location.search)) : Promise.resolve(null);
  const actionEffects = await openActionEffects(models, options.assetBase);
  const championLighting = await championLight;
  // Optional sidecar shares the model root/cache but never holds up mounting or model readiness.
  // Do not import a shared HUD component here: that would make the 2D entry pull Three.js in.
  const originalUi = startOriginalUi(options.assetBase, models.preloader ? path => models.preloader!.read(path) : undefined);
  const canvasFont = () => originalUi.font('title') === 'system-ui' ? 'sans-serif' : 'Render3dBeaufort, sans-serif';
  // 画质档位 (render-quality.ts): the drawing resolution, auto by default (steps down while the frame rate stays low).
  const storage = (() => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } })();
  const renderQuality = createRenderQuality({ storage, start: performance.now(), hidden: () => typeof document !== 'undefined' && document.hidden === true });
  const applyQuality = () => renderer.setPixelRatio(pixelRatioFor(renderQuality.level, window.devicePixelRatio || 1));
  applyQuality();
  renderer.domElement.className = 'render3d-canvas';
  host.append(renderer.domElement);

  const scene = new Scene();
  scene.background = new Color('#101923');
  scene.add(new AmbientLight(0xffffff, 0.6));
  const sun = new DirectionalLight(0xffffff, 1.5);
  sun.position.set(-200, 600, 300);
  scene.add(sun);
  const camera = new PerspectiveCamera(36, 1, 1, DEFAULT_FAR);
  const quality = readQuality3d(typeof location === 'undefined' ? '' : location.search);
  const lighting = createPresentationLighting(scene, quality), portal = createPvpPortal(scene);
  const arrivalsEnabled = () => quality !== 'off' && !reducedMotion() && !visiting() && !stage.active;

  // Shared geometry/materials owned by this renderer; model templates are owned by the ModelCache.
  const owned: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(resource: T): T => { owned.push(resource); return resource; };
  own(startAugmentStripSkin(options.assetBase));
  const pawnBody = own(new CylinderGeometry(9, 13, 34, 16)), pawnHead = own(new SphereGeometry(10, 16, 12));
  const teamMaterial = {
    player: own(new MeshStandardMaterial({ color: TEAM_COLOR.player, roughness: 0.6 })),
    enemy: own(new MeshStandardMaterial({ color: TEAM_COLOR.enemy, roughness: 0.6 })),
  };

  // Every lease on a model goes through the retention (model-memory.ts), so a template nothing shows is let go after a
  // while; little legends stay (few, and the lobby's picker shares them), and so do the models the room's current warm
  // hints name (board-feed warmHints: the shop and what comes next), as if leased. An evicted model is no longer warmed:
  // the next match's warm list reads and uploads it again (its envelope numbers stay).
  const pinned = (id: string) => isLegendModel(id) || !!feed?.warmHints?.()?.ids.includes(id);
  const retention = models.cache ? createModelRetention(models.cache, { pinned, onEvict: id => warmup?.forget(id) }) : null;
  const loadModel = retention ? (id: string) => retention.load(id) : null;
  // Champions take the board's light on their (shared) template materials before any upload or draw; the board's own
  // pieces patch synchronously when their model attaches (attachBody), the warm-up and the stages through this.
  const loadLit = loadModel && championLighting
    ? (id: string) => loadModel(id).then(lease => { championLighting.apply(lease.scene, id); return lease; }) : loadModel;
  const hasLegendModel = (id: string) => !!models.cache && Object.hasOwn(models.cache.manifest.models, id);
  const defaultLegendId = () => resolveDefaultLegend(hasLegendModel);
  const legendModelsAvailable = () => hasLegendModel(LEGEND_MODEL) || hasLegendModel(LEGEND_FALLBACK_MODEL);
  // Online 选秀 (carousel-stage.ts): its own scene and camera, drawn instead of the board while board-feed carries one.
  // Every effect on this renderer (combat, carousel, tabletop, trait props) reads its files once (effect-library.ts).
  const effects = models.cache && options.assetBase ? createEffectLibrary(models.cache.manifest, options.assetBase, models.reader) : null;
  // Models warmed while idle (model-warmup.ts): little legends first, then the cheapest shop tiers, once the preload has
  // finished (on a first visit the reads would compete with the download). Its textures and programs go to the GPU here.
  // A compile in flight when the renderer goes: dispose waits for it (three polls the programs until they are ready).
  let compiling: Promise<unknown> | null = null;
  const uploadModel = async (lease: ModelLease) => {
    const started = performance.now();
    lease.scene.traverse(object => {
      const mesh = object as Mesh;
      if (!mesh.isMesh) return;
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material])
        for (const value of Object.values(material)) if ((value as Texture | null)?.isTexture) renderer.initTexture(value as Texture);
    });
    const compile = renderer.compileAsync(lease.scene, camera, scene);
    compiling = compile.catch(() => {}).finally(() => { if (compiling === settled) compiling = null; });
    const settled = compiling;
    await compile;
    return performance.now() - started;
  };
  // Animation envelope per model id (model-fit.ts), shared by the warm-up (measured in idle slices) and mounting.
  const envelopes = new Map<string, Envelope>();
  // This browser's earlier measurements (envelope-store.ts), by model id and file sha256: a model measured on an earlier
  // visit fits at once, even when it first loads during a combat. Every new measurement is kept there too.
  const envelopeStore = models.cache ? openEnvelopeStore() : null;
  const keepEnvelope = (id: string, envelope: Envelope) => {
    if (envelopes.has(id)) return; // the first measurement stands (pieces sharing one, a stored one read meanwhile)
    envelopes.set(id, envelope);
    const sha = models.modelSha?.get(id);
    if (sha) void envelopeStore?.then(store => store.keep(id, sha, envelope)).catch(() => undefined); // a store failure never reaches the game
  };
  // Bounded: a store that never answers (an IndexedDB open or read that never calls back) counts as empty, so the warm-up
  // and a mid-combat first load measure as without one instead of waiting forever (the model would stay a pawn).
  const storedEnvelopes = envelopeStore && new Promise<void>(resolve => {
    const giveUp = setTimeout(resolve, 2 * ENVELOPE_STORE_TIMEOUT_MS);
    void envelopeStore.then(async store => {
      const wanted = new Map([...models.modelSha ?? []].filter(([id]) => !HOVERING_MODELS.has(id) && !!readUnitScale(models.cache?.manifest.models, id)));
      for (const [id, envelope] of await store.load(wanted)) if (!envelopes.has(id)) envelopes.set(id, envelope);
    }).catch(() => undefined).finally(() => { clearTimeout(giveUp); resolve(); });
  });
  const envelopeClips = (lease: ModelLease) => {
    const nameOf = (action: string) => lease.animationNames[action as keyof typeof lease.animationNames] ?? action;
    const names = new Set(ENVELOPE_ACTIONS.map(nameOf));
    return lease.animations.filter(clip => names.has(clip.name))
      // Every combat clip also sets the feet (its lowest point net of root motion), in the same pass as the width.
      .map(clip => ({ clip, loop: ENVELOPE_ACTIONS.some(action => LOOPING_ACTIONS.has(action) && nameOf(action) === clip.name), ground: true,
        feet: clip.name === nameOf('idle') }));
  };
  const prepareEnvelope = async (id: string, lease: ModelLease): Promise<boolean> => {
    await storedEnvelopes; // measured on an earlier visit: nothing to do
    if ((id.startsWith('pve-') && HOVERING_MODELS.has(id)) || envelopes.has(id) || !readUnitScale(models.cache?.manifest.models, id)) return true; // only official-scale models use it
    const envelope = await animationEnvelopeSliced(lease.scene, envelopeClips(lease), { budgetMs: 3, stop: () => closed || !!fighting });
    if (envelope === null) return false;
    keepEnvelope(id, envelope);
    return true;
  };
  const warmup = retention ? createModelWarmup({ load: id => loadLit!(id), has: id => Object.hasOwn(models.cache!.manifest.models, id),
    upload: uploadModel, prepare: prepareEnvelope, busy: () => !!fighting }) : null;
  const warmList = () => {
    const legends = feed?.legends?.();
    return [defaultLegendId(), LEGEND_MODEL, LEGEND_FALLBACK_MODEL, ...[legends?.me, legends?.opponent].filter((id): id is string => !!id).map(id => `little-legend-${id}`), ...warmModels,
      ...Object.keys(models.cache?.manifest.models ?? {}).filter(id => id.startsWith('pve-'))];
  };
  let preloaded = false, hintVersion = 0;
  void models.preloaded?.then(() => { preloaded = true; if (!closed) warmup?.want(warmList()); });
  // Match edges (body[data-m6-mode]): entering a match starts a fresh first-batch report and asks for anything not yet
  // warmed; leaving one (back to the lobby or the start screen) drops what was still waiting. Before the first match the
  // lobby warms from the preload above.
  const inMatch = () => typeof document === 'undefined' || document.body?.dataset?.m6Mode === 'active';
  let matchShown = inMatch();
  const followMatch = () => {
    const now = inMatch();
    if (now === matchShown) return;
    matchShown = now;
    if (now) {
      loadReport = createLoadReport(); reported = false; timeUpload = false;
      delete (globalThis as { __render3dLoad?: unknown }).__render3dLoad;
      if (preloaded) warmup?.want(warmList());
    } else warmup?.cancel();
  };
  const loadEffect = effects && models.cache!.manifest.effects ? (id: string, maxDuration: number, maxParticles?: number) => {
    if (!models.cache!.manifest.effects?.[id]) return Promise.reject(new Error('unknown-effect'));
    return effects.load(id, maxDuration, maxParticles);
  } : null;
  const stage = createCarouselStage({ championHeight: MODEL_HEIGHT * STAGE_BODY_FACTOR, championWidth: MODEL_WIDTH * STAGE_BODY_FACTOR, sourceScale: STAGE_SOURCE_SCALE, legendModel: defaultLegendId(),
    font: canvasFont, ui: originalUi,
    loadModel: loadLit, hasModel: id => !!models.cache && Object.hasOwn(models.cache.manifest.models, id),
    unitScale: id => readUnitScale(models.cache?.manifest.models, id), envelope: (id, lease) => envelopeOf(id, lease),
    loadEffect, hasEffect: id => !!models.cache?.manifest.effects?.[id], starColor: level => starColorFor(level), costColor: cost => costColorFor?.(cost) ?? '#9aa4ae', onReleased: () => flashCallout('可以选了') });
  // One line flashed low in the middle of the 3D view (my carousel release); made on first use, removed with the renderer.
  let callout: HTMLElement | null = null, calloutTimer: ReturnType<typeof setTimeout> | undefined;
  const flashCallout = (text: string) => {
    if (typeof document === 'undefined') return;
    if (!callout) { callout = document.createElement('div'); callout.className = 'render3d-callout'; callout.dataset.debug = 'render3d-callout'; host.append(callout); }
    callout.textContent = text;
    callout.classList.remove('flash'); void callout.offsetWidth; callout.classList.add('flash');
    clearTimeout(calloutTimer); calloutTimer = setTimeout(() => callout?.classList.remove('flash'), 1800);
  };
  // 河灵, my orbs and the settled-round HP bolt around the board (tabletop.ts); same asset root and effect scale.
  // Each side's own little legend (board-feed legends) when the root has it, else the default 河灵.
  const legendModel = (side: 'me' | 'opponent') => {
    const named = feed?.legends?.()[side], id = named ? `little-legend-${named}` : defaultLegendId();
    return hasLegendModel(id) ? id : defaultLegendId();
  };
  const tabletop = createTabletop({ scene, camera, championHeight: MODEL_HEIGHT * STAGE_BODY_FACTOR, effectScale: FX_SCALE, own, legendModel,
    loadModel: legendModelsAvailable() ? loadModel : null,
    loadEffect, claimOrb: orbId => feed?.controls()?.claimOrb?.(orbId) });
  // The lobby's 外观 panel (legend-picker.ts) draws the root's legends; offered only while this layer has an asset root.
  const withdrawPicker = models.cache ? offerLegendPicker(feed, models.cache) : () => {};
  // 铁血征服者 chest and 微光 flask on the left of my half (trait-props.ts), from my own counters only.
  const traitProps = createTraitProps({ scene, camera, effectScale: FX_SCALE, own, loadEffect,
    font: canvasFont, ui: originalUi,
    loadModel: loadModel ? id => Object.hasOwn(models.cache!.manifest.models, id) ? loadModel(id) : Promise.reject(new Error('unknown-model')) : null });
  const boardGroup = new Group(), boardBox = new Box3(), arenaBox = new Box3();
  // Look from the player's side with a TFT-like tilt; back off until board and bench fit both ways.
  const VIEW = new Vector3(0, 1.32, 0.98).normalize();
  // Fills the board box (#board-root): the board, bench and table props, the near edge padded for the drop marker by the
  // bench pieces, as large as they fit. The camera keeps its tilt; it moves to the closest distance at which every corner
  // projects inside the frame, then slides along its own up/right axes so the drawn extents sit centred (a tilted board
  // is wider at its near edge, so centring on the box's middle left the top of the frame empty). A few passes settle both.
  const fitCorners = Array.from({ length: 8 }, () => new Vector3()), cameraSpace = new Vector3(), cameraAxis = new Vector3();
  const frameCamera = () => {
    if (boardBox.isEmpty()) return;
    const target = boardBox.getCenter(new Vector3()), size = boardBox.getSize(new Vector3());
    const tan = Math.tan(camera.fov * Math.PI / 360);
    const place = (distance: number) => { camera.position.copy(target).addScaledVector(VIEW, distance); camera.lookAt(target); camera.updateMatrixWorld(); };
    const { min, max } = boardBox, near = max.z + FRAME_NEAR_PAD;
    fitCorners.forEach((corner, i) => corner.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? near : min.z));
    /** The corners' frame extents in NDC (-1..1 fits), or null when one is behind the camera. */
    const extents = () => {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const corner of fitCorners) {
        cameraSpace.copy(corner).applyMatrix4(camera.matrixWorldInverse);
        const depth = -cameraSpace.z;
        if (depth <= 0) return null;
        const x = cameraSpace.x / (depth * tan * camera.aspect), y = cameraSpace.y / (depth * tan);
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      return { x0, x1, y0, y1 };
    };
    const fits = (distance: number) => { place(distance); const e = extents(); return !!e && e.x0 >= -1 && e.x1 <= 1 && e.y0 >= -1 && e.y1 <= 1; };
    let distance = Math.max(size.x * 0.54 / (tan * camera.aspect), size.z * 0.5 * VIEW.y / tan + size.z * 0.5 * VIEW.z);
    for (let pass = 0; pass < FRAME_PASSES; pass++) {
      let high = distance;
      for (let i = 0; i < 16 && !fits(high); i++) high *= 1.25;
      let low = high / 4;
      for (let i = 0; i < 4 && fits(low); i++) { high = low; low /= 4; }
      for (let i = 0; i < 24; i++) { const mid = (low + high) / 2; if (fits(mid)) high = mid; else low = mid; }
      distance = high;
      place(distance);
      const e = extents();
      if (!e) break;
      // Shift the look point by the extents' off-centre (NDC × the half-frame at that depth, the target's depth).
      target.addScaledVector(cameraAxis.set(1, 0, 0).applyQuaternion(camera.quaternion), (e.x0 + e.x1) / 2 * tan * camera.aspect * distance);
      target.addScaledVector(cameraAxis.set(0, 1, 0).applyQuaternion(camera.quaternion), (e.y0 + e.y1) / 2 * tan * distance);
    }
    // The last shift moved the extents: back off just enough that they still fit.
    for (let i = 0; i < 16 && !fits(distance); i++) distance *= 1.02;
    place(distance);
    // Reach the arena's skybox from wherever the framing put the camera (camera-far.ts).
    const far = farToCover(camera.position, arena?.ready ? arenaBox.setFromObject(arenaGroup) : arenaBox.makeEmpty());
    if (far !== camera.far) { camera.far = far; camera.updateProjectionMatrix(); }
  };
  scene.add(boardGroup);
  // The original arena under the grid (manifest `boards`); the procedural tiles then become a faint cell overlay.
  const arenaGroup = new Group();
  scene.add(arenaGroup);
  let lastFrame: BoardFrame | null = null;
  const boardEntry = models.cache?.manifest.boards?.[DEFAULT_BOARD];
  // The arena's baked lightmap, read through the same local store as the models (arena-lightmap.ts).
  const lightmapEntry = boardEntry?.lightmap, lightmapReader = models.reader, assetRoot = options.assetBase;
  const arena: BoardArena | null = boardEntry && models.cache ? createBoardArena(arenaGroup, boardEntry.alignment,
    () => loadModel!(DEFAULT_BOARD), () => { boardKey = ''; if (lastFrame) buildBoard(lastFrame); }, boardEntry.grid,
    lightmapEntry && lightmapReader && assetRoot
      ? { gamma: lightmapEntry.gamma, scale: lightmapEntry.scale, tint: lightmapEntry.tint, load: () => lightmapReader.readTexture(assetUrl(assetRoot, lightmapEntry.path)) }
      : undefined) : null;
  const goldMines = boardEntry && loadModel ? createGoldMines(arenaGroup, boardEntry.alignment, () => loadModel(GOLD_MINE_MODEL)) : null;
  let boardKey = '', showingOwnBoard = true;
  /**
   * The arena's own bench cells (alignment.bench) while the arena is drawn, else null: bench pieces stand there instead
   * of on the 2D bench coordinates, and points over them are handed back to BoardScene as its own bench slots.
   */
  let benchSlots: Vector3[] | null = null;
  /** Index of the slot within half a slot spacing of (x, z), or -1. */
  const nearestSlot = (slots: readonly { x: number; z: number }[], x: number, z: number): number => {
    let best = -1, bestDistance = Infinity, spacing = Infinity;
    for (let i = 1; i < slots.length; i++) spacing = Math.min(spacing, Math.hypot(slots[i]!.x - slots[i - 1]!.x, slots[i]!.z - slots[i - 1]!.z));
    const reach = Number.isFinite(spacing) && spacing > 0 ? spacing / 2 : (lastFrame?.hexRadius ?? 34);
    slots.forEach((slot, i) => { const d = Math.hypot(slot.x - x, slot.z - z);
      // Cells are squares, as drawn below; their corners must not fall through to the board plane.
      if (Math.abs(slot.x - x) <= reach && Math.abs(slot.z - z) <= reach && d < bestDistance) { best = i; bestDistance = d; } });
    return best;
  };
  const benchOf2d = (frame: BoardFrame, x: number, y: number) => nearestSlot(frame.bench.map(point => ({ x: point.x, z: point.y })), x, y);
  /**
   * The arena bench cell under the current ray (`ray` already set from the pointer), or -1: each cell is met on its
   * own floor height, so a raised strip is not read through the y=0 board plane (off by its height × the view slope).
   */
  const benchCellPlane = new Plane(new Vector3(0, 1, 0), 0), benchCellPoint = new Vector3();
  const arenaBenchAtRay = (): number => {
    if (!benchSlots) return -1;
    let best = -1, bestDistance = Infinity;
    benchSlots.forEach((slot, i) => {
      benchCellPlane.constant = -slot.y;
      if (!ray.ray.intersectPlane(benchCellPlane, benchCellPoint)) return;
      if (nearestSlot(benchSlots!, benchCellPoint.x, benchCellPoint.z) !== i) return;
      const d = Math.hypot(benchCellPoint.x - slot.x, benchCellPoint.z - slot.z);
      if (d < bestDistance) { best = i; bestDistance = d; }
    });
    return best;
  };
  // Board geometry has a shorter lifetime than the renderer (scouting/arena/layout changes).
  // Keep it out of `owned`, which deliberately retains shared resources until unmount.
  const boardOwned: { dispose(): void }[] = [];
  const ownBoard = <T extends { dispose(): void }>(resource: T): T => { boardOwned.push(resource); return resource; };
  const clearBoard = () => {
    boardGroup.clear(); dragCells = null;
    for (const resource of boardOwned) resource.dispose();
    boardOwned.length = 0;
  };
  /**
   * The drag grid (drag-grid.ts): my half's hex outlines and my bench squares, built with the board and shown by
   * `showDragGrid` at the strength `dragAlpha` (full while a piece is dragged, fading out after the drop).
   */
  const tileBounds: Vector3[] = [], boundsPoint = new Vector3();
  let dragCells: ReturnType<typeof createDragLook> | null = null, dragAlpha = 0;
  function createDragLook(hexRadius: number) {
    const materials = DRAG_GRID_LAYERS.map(look => ({ look, material: ownBoard(new MeshBasicMaterial({
      color: look.color, transparent: true, opacity: look.opacity, depthWrite: false, side: DoubleSide, toneMapped: false })) }));
    /** One geometry per layer for a cell shape: `sides` corners at corner radius `corner` (edge widths keep to hexRadius). */
    const shape = (sides: number, corner: number, start = 0) => DRAG_GRID_LAYERS.map(layer => {
      // A layer reaching `out` past the edge grows its corner radius by out / cos(π/sides), so its edges move out by `out`.
      const outer = corner + hexRadius * layer.out / Math.cos(Math.PI / sides);
      return ownBoard(polygonBand(sides, outer, layer.width === null ? outer : hexRadius * (layer.width + layer.out), start));
    });
    const hex = shape(6, hexRadius * DRAG_CELL_FILL), squares = new Map<number, BufferGeometry[]>();
    const cells: { kind: 'board' | 'bench'; root: Group }[] = [];
    return {
      materials,
      cells,
      /** One cell on the floor at `at` (its own floor height): a board hex, or a bench square of side `side`. */
      cell(at: Vector3, kind: 'board' | 'bench', side = 0) {
        let geometries = hex;
        if (kind === 'bench') {
          geometries = squares.get(side) ?? shape(4, side / Math.SQRT2, Math.PI / 4);
          squares.set(side, geometries);
        }
        const root = new Group();
        root.name = `render3d-drag-${kind}-cell`;
        // Layers bottom to top, each a hair above the last, all just above the floor (the old tiles sat at 1 unit).
        geometries.forEach((geometry, order) => {
          const mesh = new Mesh(geometry, materials[order]!.material);
          mesh.name = `render3d-drag-${DRAG_GRID_LAYERS[order]!.name}`;
          mesh.position.y = 0.9 + order * 0.07; mesh.renderOrder = order; root.add(mesh);
        });
        root.position.copy(at);
        boardGroup.add(root);
        cells.push({ kind, root });
      },
    };
  }
  /** Applies `dragAlpha` to the drag grid: board cells only outside combat (a drop there needs planning), bench cells always. */
  function showDragGrid() {
    if (!dragCells) return;
    for (const { look, material } of dragCells.materials) material.opacity = look.opacity * dragAlpha;
    const fightingNow = !!lastFrame?.fighting;
    for (const { kind, root } of dragCells.cells) root.visible = dragAlpha > 0 && (kind === 'bench' || !fightingNow);
  }
  const buildBoard = (frame: BoardFrame) => {
    lastFrame = frame;
    arena?.place(frame);
    const overlay = !!arena?.ready;
    const marker = showingOwnBoard ? frame.mutationSacrificeCell : null;
    const key = `${frame.rows}x${frame.columns}@${frame.hexRadius},${frame.origin.x},${frame.origin.y}|${frame.bench.length}:${frame.usableBenchSlots ?? frame.bench.length}|${overlay}|${marker?.col ?? ''},${marker?.row ?? ''}`;
    if (key === boardKey) return;
    boardKey = key;
    benchSlots = overlay && boardEntry ? arenaBench(boardEntry.alignment, frame) : null;
    clearBoard();
    const tile = ownBoard(new CylinderGeometry(frame.hexRadius * 0.95, frame.hexRadius * 0.95, 6, 6)); // six segments start at +z: pointy-top
    // Over the arena the cells are not drawn until a piece is dragged (drag-grid.ts); only the sacrifice cell keeps its
    // faint mark. Without the arena the tiles are the board.
    const tileLook = (color: string) => overlay
      ? { color, roughness: 0.85, transparent: true, opacity: 0.22, depthWrite: false } : { color, roughness: 0.85 };
    const own0 = ownBoard(new MeshStandardMaterial(tileLook('#2d5c7a')));
    const foe = ownBoard(new MeshStandardMaterial(tileLook('#5a3a48')));
    const mutation = ownBoard(new MeshStandardMaterial(tileLook(MUTATION_CELL_COLOR)));
    const grid = { rows: frame.rows, columns: frame.columns, radius: frame.hexRadius, origin: frame.origin };
    const dragLook = overlay ? createDragLook(frame.hexRadius) : null;
    for (let row = 0; row < frame.rows; row++) for (let col = 0; col < frame.columns; col++) {
      const center = hexCenter({ col, row }, grid), sacrifice = isMutationCell({ col, row }, marker, true);
      if (overlay) {
        // The camera framing still counts every cell, as when the faint tiles were always drawn.
        tileBounds.push(center.clone());
        if (row >= frame.rows / 2) dragLook!.cell(center, 'board');
        if (!sacrifice) continue;
      }
      const mesh = new Mesh(tile, sacrifice ? mutation : row < frame.rows / 2 ? foe : own0);
      mesh.position.copy(center).setY(overlay ? 1 : -3);
      if (overlay) mesh.scale.y = 0.2;
      boardGroup.add(mesh);
    }
    // The arena has its own bench strip; the slot boxes are only drawn on the procedural board.
    const slot = ownBoard(new BoxGeometry(48, 4, 56)), slotMaterial = ownBoard(new MeshStandardMaterial({ color: '#25313d', roughness: 0.9 }));
    for (const point of overlay ? [] : frame.bench) {
      const mesh = new Mesh(slot, slotMaterial);
      mesh.position.set(point.x, -2, point.y);
      boardGroup.add(mesh);
    }
    // Disabled slots are marked even when an arena model supplies its own bench strip.
    const blocked = ownBoard(new MeshStandardMaterial({color:'#87565a',roughness:0.9}));
    const slash = ownBoard(new BoxGeometry(35,2,3));
    for(let i=frame.usableBenchSlots ?? frame.bench.length;i<frame.bench.length;i++) {
      const p=benchSlots?.[i] ?? new Vector3(frame.bench[i].x,0,frame.bench[i].y);
      for(const turn of [-Math.PI/4,Math.PI/4]) {
        const cross=new Mesh(slash,blocked);cross.name=`render3d-blocked-bench-${i}`;
        cross.position.set(p.x,p.y+3,p.z);cross.rotation.y=turn;boardGroup.add(cross);
      }
    }
    // Over the arena's own bench cells: a square outline per cell while dragging (as the hexes above), sized to the cell spacing.
    let benchSide = 0;
    if (benchSlots && benchSlots.length > 1 && dragLook) {
      benchSide = Math.hypot(benchSlots[1]!.x - benchSlots[0]!.x, benchSlots[1]!.z - benchSlots[0]!.z) * BENCH_CELL_FILL;
      for (const point of benchSlots) dragLook.cell(new Vector3(point.x, point.y, point.z), 'bench', benchSide);
    }
    dragCells = dragLook;
    showDragGrid();
    boardBox.setFromObject(boardGroup);
    // The bounds the always-drawn faint tiles and bench squares had (0.95 r hexes and side² squares, 0.4–1.6 up).
    const tileHalf = { x: frame.hexRadius * 0.95 * Math.sqrt(3) / 2, z: frame.hexRadius * 0.95 };
    for (const center of tileBounds) for (const y of [0.4, 1.6]) for (const sx of [-1, 1]) for (const sz of [-1, 1])
      boardBox.expandByPoint(boundsPoint.set(center.x + sx * tileHalf.x, y, center.z + sz * tileHalf.z));
    if (benchSide > 0) for (const point of benchSlots ?? []) for (const y of [0.4, 1.6]) for (const sx of [-1, 1]) for (const sz of [-1, 1])
      boardBox.expandByPoint(boundsPoint.set(point.x + sx * benchSide / 2, point.y + y, point.z + sz * benchSide / 2));
    tileBounds.length = 0;
    // Same camera framing with or without the arena: the bench still counts when its boxes are not drawn.
    for (const point of overlay ? frame.bench : []) boardBox.expandByPoint(new Vector3(point.x, 0, point.y));
    for (const point of benchSlots ?? []) boardBox.expandByPoint(point);
    for (const point of [...tabletop.layout(frame), ...traitProps.layout(frame)]) boardBox.expandByPoint(point);
    frameCamera();
  };

  const pieces = new Map<string, PieceView>();
  const ltkEvents = createBatch1VfxEvents(id => pieces.get(id)?.definitionId, id => pieces.get(id)?.starLevel);
  const statusPoses = createStatusPoseEvents(id => pieces.get(id)?.lease?.statusPose?.status);
  // Persistent layers ended by a status or a later hit (sustain-stops.ts).
  const sustainStops = createSustainStops(id => pieces.get(id)?.definitionId);
  const controlEndStops = createControlEndStops();
  // A timed form (Dr. Mundo's ultimate body, Swain's wings) follows its rule events over whatever clip plays (timed-form-events.ts).
  const timedForms = createTimedFormEvents(id => pieces.get(id)?.definitionId, id => pieces.get(id)?.form);
  let batch3: ReturnType<typeof createBatch3Vfx> | null = null;
  // Optional converted LTK systems share the existing asset root, preloader and renderer.
  // The unit a caster looks at, else its nearest live drawn foe on the board: where a cast on itself turns its effect.
  function nearestFoe(sourceId: string): Object3D | null {
    const source = pieces.get(sourceId); if (!source) return null;
    const followed = source.facing ? pieces.get(source.facing) : undefined;
    if (followed?.alive && !followed.disposed && followed.root.visible) return followed.root;
    let best: Object3D | null = null, distance = Infinity;
    for (const view of pieces.values()) {
      if (view.team === source.team || !view.alive || view.disposed || view.onBench || !view.root.visible) continue;
      const d = view.root.position.distanceToSquared(source.root.position);
      if (d < distance) { distance = d; best = view.root; }
    }
    return best;
  }
  /** The rule tick of the event being played now (the last one between batches), for vfx-ltk's seeds (runtime seedOf). */
  let ltkTick: number | undefined;
  const ltk = models.reader && options.assetBase ? createLtkRuntime(createVfxLibrary(options.assetBase, {
    readJson: url => models.reader!.readJson(url), readTexture: url => models.reader!.readTexture(url),
    readMesh: url => readParticleMesh(url, path => models.reader!.readModel(path)),
    readBinary: models.reader.readBinary ? url => models.reader!.readBinary!(url) : undefined,
  }, { groundPass: true }), scene, id => pieces.get(id) ?? batch3?.find(id), { budget: effects?.budget, renderer,
    floors: () => [boardGroup, ...arenaGroup.children.filter(child => child.name === 'render3d-board-arena')], foe: nearestFoe,
    board: () => grid?.radius !== undefined && grid.origin ? { columns: grid.columns, radius: grid.radius, origin: grid.origin } : null,
    attachedLayers: () => !reducedMotion() && !skillFxOff() && !attachedOff(), tick: () => ltkTick }) : null;
  const batch2Vfx = createBatch2VfxBridge({ unit: id => pieces.get(id), board: () => lastFrame,
    facePoint: (id, point, seconds, after = 0, turnSeconds) => { const view = pieces.get(id); if (view) view.facePoint = point ? { x: point[0], z: point[2], from: clock + after, until: clock + seconds, ...(turnSeconds !== undefined ? { turnSeconds } : {}) } : null; },
    play: (...args) => !reducedMotion() && (ltk?.play(...args) ?? false), stopSystems: (source, systems) => ltk?.stopSystems(source, systems) });
  // A frenzy strike swings only from rest: on several enemies at once, the first one's swing is already playing for the rest.
  const clawSwing = (unitId: string, targetId: string, always: boolean) => {
    const view = pieces.get(unitId);
    if (!view?.alive || view.definitionId !== 'warwick') return;
    if (!always) {
      const state = view.state.output.state;
      if (state !== 'idle' && state !== 'hit') return;
    }
    face(unitId, targetId);
    view.state.consume({ type: 'attack', attackerId: unitId } as unknown as AnimationEvent);
  };
  const vanderStrikes = new VanderStrikes();
  const jayceCrystals = createJayceCrystals({ play: (...args) => ltk?.play(...args) ?? false, stopSystems: (source, systems) => ltk?.stopSystems(source, systems) });
  if (ltk) batch3 = createBatch3Vfx(ltk, scene, id => pieces.get(id), { load: loadModel ?? undefined, reduced: reducedMotion });
  // Powder's monkey on the board between her letting it go and its explosion (powder-monkey.ts); when each piece last cast.
  const monkeys = createPowderMonkeys(scene, loadLit), castAt = new Map<string, number>();
  // Viktor's storms from his cast until their field goes up (viktor-storm.ts).
  const viktorStorms = new ViktorStorms();
  // Tristana's stacks as the rules report them (growth events): her skill's cannonball grows with them (tristana-stacks.ts).
  const tristana = createTristanaStacks();
  // Her ricochet is her skill's cannonball again: it and its blast grow with her stacks too.
  const ricochetScale = (fx: Batch1Visual): Batch1Visual => fx.champion === 'tristana' && fx.skill === 'tristana-ricochet' && tristana.stacks(fx.sourceId) > 0
    ? { ...fx, projectileScale: tristanaShellScale(tristana.stacks(fx.sourceId)) } : fx;
  // With no stacks her cast plays exactly as before (its variant alone); with some, the same and her cannonball's size.
  const tristanaScaled = (source: PieceView, id: string, variant: TimelineVariant | undefined) => {
    const scale = castScale(source, id);
    return scale.projectileScale === undefined ? variant : { variant, ...scale };
  };
  const castScale = (source: PieceView, id: string): { projectileScale?: number } => source.definitionId === 'tristana' && tristana.stacks(id) > 0 ? { projectileScale: tristanaShellScale(tristana.stacks(id)) } : {};
  // Ekko's afterimages (ekko-afterimages.ts): see-through copies of his body, held in a strike, dashing at the enemies hit.
  const afterimages = createEkkoAfterimages({ scene,
    body: id => { const view = pieces.get(id); return view?.alive && view.body && view.lease && !view.lease.placeholder ? view.body : null; },
    place: id => pieces.get(id)?.root.position ?? null,
    cell: () => grid?.radius ? Math.sqrt(3) * grid.radius : BOARD_CELL,
    strikeClip: id => { const lease = pieces.get(id)?.lease; const names = lease?.animationNames;
      return lease?.animations.find(clip => clip.name === names?.attack) ?? lease?.animations.find(clip => clip.name === names?.cast) ?? null; },
    hit: (sourceId, targetId) => { if (!reducedMotion()) ltk?.play('ekko', sourceId, [targetId], 'passive', { skill: 'ekko-afterimage-hit', snapshotTargets: true }); } });
  // Anvils keep their own idle particles running (the support anvil's blue glow tells it from the completed one).
  const anvilIdle = ltk ? createAnvilIdleLoop({
    play: (key, id) => ltk.play(key, id, [], 'passive'), playing: id => ltk.playing(id, 'passive'), stop: id => ltk.stopAction(id, 'passive'),
  }) : null;
  const anvilPieces = function* () { for (const [id, view] of pieces) if (isAnvilPiece(view.definitionId)) yield { id, definitionId: view.definitionId, alive: view.alive && !view.disposed }; };
  // Item icons are the 2D bundle's image URLs; one texture per URL for every piece, released with the renderer.
  const itemTextures = new Map<string, Promise<Texture | null>>();
  // The same summon/anvil placeholder returns each round. Its icon material is
  // renderer-owned like its texture, so retain one per URL, not one per pawn.
  const pawnIcons = new Map<string, SpriteMaterial>();
  let closed = false;
  // A lost context that comes back cannot re-upload models whose CPU copies were emptied (model-memory.ts): the shell
  // mounts a fresh renderer instead, which reads them again from the local store.
  const restored = contextRestored;
  renderer.domElement.addEventListener('webglcontextrestored', () => { if (!closed) restored?.(); });
  const textureLoader = new TextureLoader();
  const overheadContext = {
    ui: originalUi,
    font: canvasFont,
    colors: () => meterColors,
    itemTexture: (url: string) => {
      let texture = itemTextures.get(url);
      if (!texture) {
        texture = textureLoader.loadAsync(url).then(loaded => {
          // Arrived after the player left 3D: owned resources are already released, so this one goes too.
          if (closed) { loaded.dispose(); return null; }
          loaded.colorSpace = SRGBColorSpace; return own(loaded);
        }).catch(() => null);
        itemTextures.set(url, texture);
      }
      return texture;
    },
  };
  // 3D 看对手 (scout-stage.ts): another seat's public build on this board while board-feed carries one; my pieces,
  // surroundings and effects are hidden meanwhile and the board takes no input.
  const scout = createScoutStage({ scene, championHeight: MODEL_HEIGHT * STAGE_BODY_FACTOR, championWidth: MODEL_WIDTH * STAGE_BODY_FACTOR, pawnHeight: PAWN_HEIGHT, pawnWidth: PAWN_WIDTH,
    unitScale: id => readUnitScale(models.cache?.manifest.models, id), sourceScale: STAGE_SOURCE_SCALE, envelope: (id, lease) => envelopeOf(id, lease),
    loadModel: loadLit, legendModel: legend => {
      if (!legendModelsAvailable()) return null;
      const id = legend ? `little-legend-${legend}` : defaultLegendId();
      return hasLegendModel(id) ? id : defaultLegendId();
    },
    myLegend: () => feed?.legends?.().me ?? null,
    starColor: level => starColorFor(level), overhead: overheadContext, itemIcon: id => itemIconFor(id), hasAnomaly: (native, items) => hasAnomalyFor(native, items), own });
  let scoutView: Parameters<typeof scout.show>[0] = null;
  const pawnFor = (team: BoardPiece['team'], definitionId: string): Object3D => {
    const pawn = new Group();
    pawn.name = 'render3d-pawn';
    const body = new Mesh(pawnBody, teamMaterial[team]); body.position.y = 17;
    const head = new Mesh(pawnHead, teamMaterial[team]); head.position.y = 42;
    pawn.add(body, head);
    const anvil = isAnvilPiece(definitionId);
    const icon = definitionId.startsWith('g23-') || anvil ? championIconFor(definitionId) : null;
    if (icon) {
      pawn.name = `render3d-fallback-${definitionId}`;
      let material = pawnIcons.get(icon);
      if (!material) { material = own(new SpriteMaterial({ color: '#ffffff' })); pawnIcons.set(icon, material); }
      const badge = new Sprite(material);
      // Anvil icon stands in while its optional model is unavailable or still loading.
      badge.position.y = anvil ? 30 : 42; badge.scale.set(anvil ? 50 : 38, anvil ? 50 : 38, 1); badge.visible = false; pawn.add(badge);
      void overheadContext.itemTexture(icon).then(texture => {
        if (!texture || closed) return;
        material.map = texture; material.needsUpdate = true; badge.visible = true; head.visible = false; if (anvil) body.visible = false;
      });
    }
    return fit(pawn, PAWN_HEIGHT, PAWN_WIDTH);
  };
  /** Animation envelope radius per model id (unscaled source units), measured on its first lease. */
  /**
   * Models first seen during a shown combat that were not measured on the way in (a scouted or stage copy, a monster, a
   * measurement cut short): drawn from their bind box, measured and re-attached at the next preparation.
   */
  const envelopePending = new Set<string>();
  /**
   * A champion's envelope measured during a combat (attachBody): one measurement per model at a time, shared by every
   * piece waiting for it, in slices of about COMBAT_SLICE_BUDGET_MS at most one a frame, so the combat never gets a long task.
   */
  const combatMeasuring = new Map<string, Promise<Envelope | null>>();
  const COMBAT_SLICE_PAUSE_MS = 16, COMBAT_SLICE_BUDGET_MS = 2;
  const combatEnvelope = (id: string, lease: ModelLease): Promise<Envelope | null> => {
    let measuring = combatMeasuring.get(id);
    if (!measuring) {
      measuring = animationEnvelopeSliced(lease.scene, envelopeClips(lease), {
        budgetMs: COMBAT_SLICE_BUDGET_MS, stop: () => closed, pause: () => new Promise<void>(resolve => setTimeout(resolve, COMBAT_SLICE_PAUSE_MS)),
      }).finally(() => combatMeasuring.delete(id));
      combatMeasuring.set(id, measuring);
    }
    return measuring;
  };
  const envelopeOf = (id: string, lease: ModelLease): Envelope | undefined => {
    // Flying monsters use only their authored bind fit, never an unused animation envelope.
    if (id.startsWith('pve-') && HOVERING_MODELS.has(id)) return undefined;
    let envelope = envelopes.get(id);
    if (envelope === undefined && (fighting || id.startsWith('pve-'))) { envelopePending.add(id); return undefined; } // no long task mid-combat
    // Not warmed yet (the warm-up measures in slices ahead of time): measured now, at once.
    if (envelope === undefined) { envelope = animationEnvelope(lease.scene, envelopeClips(lease)); keepEnvelope(id, envelope); }
    return envelope;
  };
  // Cast lunges: the world-plane offset (x, z) is turned into the root's frame (it rotates to face) and put on the body
  // as a change from what was already applied, so the body's own fitted position is never overwritten.
  const setLungeOffset = (view: PieceView, x: number, z: number) => {
    const turn = view.root.rotation.y, cos = Math.cos(turn), sin = Math.sin(turn);
    const localX = x * cos - z * sin, localZ = x * sin + z * cos, applied = view.lungeOffset;
    if (view.body) { view.body.position.x += localX - applied.x; view.body.position.z += localZ - applied.z; }
    applied.x = localX; applied.z = localZ; view.lungeWorld.x = x; view.lungeWorld.z = z;
  };
  function cancelLunge(view: PieceView): void { view.lunge = null; setLungeOffset(view, 0, 0); cancelLeap(view); }
  // Jayce's leap: its offset on the body like a lunge's, on its own applied part, and never followed by the bars.
  const setLeapOffset = (view: PieceView, x: number, z: number) => {
    const turn = view.root.rotation.y, cos = Math.cos(turn), sin = Math.sin(turn);
    const localX = x * cos - z * sin, localZ = x * sin + z * cos, applied = view.leapApplied;
    if (view.body) { view.body.position.x += localX - applied.x; view.body.position.z += localZ - applied.z; }
    applied.x = localX; applied.z = localZ;
  };
  /** Faded while out of his hex (自定, a restrained custom look): his body whitened and half seen. */
  const setLeapGhost = (view: PieceView, on: boolean) => {
    if (on === !!view.leapGhost) return;
    if (!on) {
      const ghost = view.leapGhost!; view.leapGhost = null;
      for (const [mesh, original] of ghost.swapped) {
        const faded = mesh.material; mesh.material = original;
        for (const material of Array.isArray(faded) ? faded : [faded]) material.dispose();
      }
      return;
    }
    const body = view.body; if (!body) return;
    const swapped = new Map<Mesh, Material | Material[]>();
    body.traverse(node => {
      const mesh = node as Mesh; if (!mesh.isMesh) return;
      const original = mesh.material; swapped.set(mesh, original);
      const fade = (material: Material) => { const faded = material.clone(); faded.transparent = true; faded.opacity = LEAP_GHOST_OPACITY; faded.depthWrite = false;
        if ((faded as MeshStandardMaterial).emissive) { (faded as MeshStandardMaterial).emissive = new Color(0xffffff); (faded as MeshStandardMaterial).emissiveIntensity = LEAP_GHOST_WHITE; }
        return faded; };
      mesh.material = Array.isArray(original) ? original.map(fade) : fade(original);
    });
    view.leapGhost = { swapped };
  };
  function cancelLeap(view: PieceView): void { view.jayceLeap = null; setLeapOffset(view, 0, 0); setLeapGhost(view, false); }
  /** His back-row cast below 3 stars leaps to beside its target and back (jayce-leap.ts); the cast's action revision binds it. */
  const startLeap = (sourceId: string, targetId: string | undefined) => {
    const source = pieces.get(sourceId);
    if (!source || source.definitionId !== 'jayce' || source.form !== 'back' || source.starLevel >= JAYCE_LEAP_BELOW_STAR || !source.alive || !source.body) return;
    const target = targetId && targetId !== sourceId ? pieces.get(targetId) : undefined;
    if (!target?.alive) return;
    const offset = leapOffset(source.target, target.target);
    if (!offset || source.state.output.state !== 'cast') return;
    cancelLeap(source);
    source.jayceLeap = new JayceLeap(offset.x, offset.z, source.state.output.revision);
  };
  // A held body moves the same way, on its own applied offset so a lunge and a carry never undo each other.
  const setCarryOffset = (view: PieceView, x: number, z: number) => {
    const turn = view.root.rotation.y, cos = Math.cos(turn), sin = Math.sin(turn);
    const localX = x * cos - z * sin, localZ = x * sin + z * cos, applied = view.carryApplied;
    if (view.body) { view.body.position.x += localX - applied.x; view.body.position.z += localZ - applied.z; }
    applied.x = localX; applied.z = localZ;
  };
  const gripPoint = new Vector3(), bonePoint = new Vector3(), gripBones = new WeakMap<object, readonly Object3D[]>();
  /**
   * Where the holder's grip wants the held body, as a world offset of its feet from the held piece's spot: the highest of
   * the holder's grip bones (CARRY_HOLDS), raised for a body hung upside down from there (carryRise); the holder's
   * chest height without the bones.
   */
  const gripOffset = (view: PieceView, holder: PieceView): CarryOffset => {
    const body = holder.body, hold = CARRY_HOLDS[holder.definitionId];
    let bones = body ? gripBones.get(body) : undefined;
    if (body && bones === undefined) { bones = (hold?.bones ?? []).map(name => body.getObjectByName(name)).filter((bone): bone is Object3D => !!bone); gripBones.set(body, bones); }
    if (bones?.length) {
      gripPoint.set(0, -Infinity, 0);
      for (const bone of bones) { bone.getWorldPosition(bonePoint); if (bonePoint.y > gripPoint.y) gripPoint.copy(bonePoint); }
    } else gripPoint.copy(holder.root.position).setY(holder.root.position.y + (holder.starHeight - STAR_GAP) * 0.6);
    return { x: gripPoint.x - view.root.position.x, z: gripPoint.z - view.root.position.z,
      y: carryRise(gripPoint.y - view.root.position.y, view.starHeight - STAR_GAP, hold) };
  };
  /** A piece is held up by another (presentation only): it rises to the holder's grip and follows it until let go. */
  const startCarry = (targetId: string, holderId: string) => {
    const view = pieces.get(targetId), holder = pieces.get(holderId);
    if (!view?.alive || !holder?.alive || view === holder) return;
    view.carryHolder = holderId; view.carry.start();
  };
  const endCarry = (targetId: string, drop = false) => { pieces.get(targetId)?.carry.release(drop); };
  // Knock-ups lift the body the same way: a change from what was applied, never its fitted y.
  const setLiftOffset = (view: PieceView, y: number) => {
    if (view.body) view.body.position.y += y - view.liftOffset;
    view.liftOffset = y;
  };
  /** A knocked-up body leans back (rotation about its own x), straightening as it lands. */
  const setLean = (view: PieceView, radians: number) => {
    if (view.body) view.body.rotation.x += view.leanOffset - radians;
    view.leanOffset = radians;
  };
  /** White bursts on bodies struck by abilities; parked when spent, never counted against the effect cap. */
  const flashes: { flash: HitFlash; view: PieceView }[] = [];
  const spareFlashes: HitFlash[] = [];
  const strike = (view: PieceView) => {
    if (!view.alive || !view.root.visible) return;
    // One flash per body: a second strike in the same frames restarts it rather than stacking a brighter one.
    const current = flashes.find(entry => entry.view === view);
    if (current) { current.flash.reset(); return; }
    const flash = spareFlashes.pop() ?? createHitFlash(); flash.reset();
    scene.add(flash.object); flashes.push({ flash, view });
  };
  // On the drawn body (hitFlashSpot): its chest or nearest torso bone moves with a clip that raises the body, a lunge or a
  // carry (a lunged caster's flash was left at her legs, 11-17); a body without one keeps the old mid-height spot.
  const torsoBones = new WeakMap<object, Object3D | null>();
  const placeFlash = (flash: HitFlash, view: PieceView) => hitFlashSpot(view.body, view.root.position,
    view.root.position.y + (view.starHeight - STAR_GAP) * 0.55 + view.liftOffset, flash.object.position, torsoBones);
  /** Parked stun rings. Control feedback is never counted against the effect cap. */
  const spareHalos: StunHalo[] = [];
  const SPARE_HALOS = 16;
  const giveHalo = (halo: StunHalo) => {
    halo.object.removeFromParent();
    if (!closed && spareHalos.length < SPARE_HALOS) spareHalos.push(halo);
    else halo.dispose();
  };
  const takeHalo = (): StunHalo => {
    const halo = spareHalos.pop() ?? createStunHalo();
    halo.reset();
    halo.object.visible = true;
    return halo;
  };
  /** Shows or ends a piece's control; a new one stops its action at once (no swing finishes while it is stunned). */
  const setControl = (view: PieceView, kind: BoardPiece['control'] | null, seconds?: number) => {
    // The flinch pose is held for the control; the motion releases it (releaseControl) once the control may end.
    if (view.control.set(kind ?? null, seconds)) { cancelLeap(view); view.attackCadence.pause(); view.state.stun(); view.held = true; if (view.dance !== 'clip') view.mixer?.apply(view.state.output); }
    if (view.control.control && !view.halo) { view.halo = takeHalo(); scene.add(view.halo.object); }
  };
  /** Each frame: the pose comes back once the motion shows no control, the ring once the body is back on the floor. */
  const releaseControl = (view: PieceView) => {
    if (view.held && !view.control.control) { view.held = false; view.state.recover(); if (view.dance !== 'clip') view.mixer?.apply(view.state.output); }
    if (view.halo && !view.control.active) { const halo = view.halo; view.halo = null; giveHalo(halo); }
  };
  const startLunge = (sourceId: string, targetId: string | undefined) => {
    const source = pieces.get(sourceId), spec = source && castLungeFor(source.definitionId);
    const target = targetId && targetId !== sourceId ? pieces.get(targetId) : undefined;
    // A cast drawn as a dash away from the target and back (cast-lunge.ts CAST_RETREAT): to a clear spot, the bars following.
    const retreat = source && castRetreatFor(source.definitionId);
    if (source && retreat) {
      if (!source.alive || !source.root.visible || !target?.alive || !lastFrame) return;
      const others = [...pieces.values()].filter(view => view !== source && view.alive && view.root.visible).map(view => ({ x: view.target.x, z: view.target.z }));
      const offset = retreatOffset({ x: source.target.x, z: source.target.z }, { x: target.target.x, z: target.target.z }, others, retreat.cells, Math.sqrt(3) * lastFrame.hexRadius);
      if (offset) source.lunge = new CastRetreat(offset.x, offset.z, retreat);
      return;
    }
    if (!source || !spec || !source.alive || !source.root.visible || !target?.alive) return;
    const dx = (target.target.x - source.target.x) * spec.ratio, dz = (target.target.z - source.target.z) * spec.ratio;
    if (dx * dx + dz * dz < 1) return;
    source.lunge = new CastLunge(dx, dz, spec.seconds);
  };
  // Sett's grab (cast-lunge.ts SETT_YANK): the enemies it takes that already stand beside him are drawn dragged to a spot in
  // front of him, meeting on his slam (SETT_SLAM_SECONDS), and let back; the rules move only the farther ones (their
  // movement hop). Display only, his cast's own targets.
  const startYank = (sourceId: string, targetIds: readonly string[]) => {
    const source = pieces.get(sourceId);
    if (source?.definitionId !== 'sett' || !source.alive) return;
    const cell = Math.sqrt(3) * (grid?.radius ?? 34);
    const beside = targetIds.map(id => id !== sourceId ? pieces.get(id) : undefined).filter((t): t is PieceView => !!t?.alive && t.root.visible && !t.lunge
      && (source.target.x - t.target.x) ** 2 + (source.target.z - t.target.z) ** 2 <= (SETT_YANK.beside * cell) ** 2);
    const offsets = yankOffsets(source.target, beside.map(t => t.target), cell);
    beside.forEach((target, k) => { target.lunge = new SettYank(offsets[k]!.x, offsets[k]!.z, SETT_SLAM_SECONDS); });
  };
  const attaching = new WeakMap<PieceView, symbol>();
  const attachBody = (view: PieceView) => {
    lighting.detachBody(view);
    const request = Symbol(); attaching.set(view, request);
    const revision = ++view.bodyRevision;
    cancelLunge(view); setCarryOffset(view, 0, 0); setLiftOffset(view, 0); setLean(view, 0);
    if (view.body) { view.root.remove(view.body); view.body = null; }
    view.mixer?.dispose(); view.mixer = null; view.lease?.release(); view.lease = null; view.modelScale = null; view.starScale = 1; held.delete(view);
    // The team pawn stands in until the model arrives (cache miss while the preload is still running).
    view.body = pawnFor(view.team, view.definitionId); view.root.add(view.body); view.starHeight = PAWN_HEIGHT + STAR_GAP; view.follow = new OverheadFollow();
    view.body.scale.multiplyScalar(view.model.scale);
    view.starHeight = PAWN_HEIGHT * view.model.scale + STAR_GAP;
    lighting.registerBody(view.body);
    const originalId = view.definitionId;
    const chosen = view.model.id;
    const preferred = chosen ? batch3ModelId(chosen, view.form) : null;
    const definitionId = preferred && models.cache?.manifest.models[preferred] ? preferred : chosen;
    if (!loadModel || !definitionId) return;
    void loadModel(definitionId).then(async lease => {
      if (view.disposed || attaching.get(view) !== request || view.bodyRevision !== revision || view.definitionId !== originalId || (chosen ? batch3ModelId(view.model.id ?? chosen, view.form) : null) !== preferred) { lease.release(); return; }
      // A first-seen neutral must not synchronously scan a large mesh on the mount frame.
      if (!lease.placeholder && monsterFit(definitionId) && readUnitScale(models.cache?.manifest.models, definitionId)
        && !HOVERING_MODELS.has(definitionId) && !fighting && !envelopes.has(definitionId)) {
        let measured: Envelope | null;
        try {
          measured = await animationEnvelopeSliced(lease.scene, envelopeClips(lease), {
            budgetMs: 3, stop: () => closed || view.disposed || attaching.get(view) !== request || !!fighting,
          });
        } catch (error) { lease.release(); throw error; }
        if (closed || view.disposed || view.definitionId !== originalId || attaching.get(view) !== request) { lease.release(); return; }
        if (measured) keepEnvelope(definitionId, measured);
      }
      // A champion first seen during a combat: measured here once (in slices, at most one a frame) while the stand-in pawn
      // still stands, so its model arrives with the idle's foot calibration instead of its bind box, rather than drawn off
      // its cell until the next preparation. The result is kept per model like any other envelope.
      if (!lease.placeholder && fighting && !monsterFit(definitionId) && readUnitScale(models.cache?.manifest.models, definitionId)
        && !HOVERING_MODELS.has(definitionId) && !envelopes.has(definitionId)) {
        let measured: Envelope | null = null;
        // This browser may have it already (the store is read once, right after mounting).
        await storedEnvelopes;
        if (!envelopes.has(definitionId)) {
          try { measured = await combatEnvelope(definitionId, lease); } catch (error) { lease.release(); throw error; }
        }
        if (closed || view.disposed || attaching.get(view) !== request || view.bodyRevision !== revision || view.definitionId !== originalId) { lease.release(); return; }
        if (measured) keepEnvelope(definitionId, measured);
      }
      championLighting?.apply(lease.scene, definitionId);
      cancelLunge(view); setCarryOffset(view, 0, 0); setLiftOffset(view, 0); setLean(view, 0); // the stand-in pawn gives way: the lunge's offset never moves to the model
      view.lease = lease;
      if (lease.placeholder) {
        // The loader's diagnostic magenta cube is never a player-facing model. Keep the visible, pickable stand-in.
        if (view.dyingFor === 'loading') view.dyingFor = DEATH_FALLBACK_SECONDS;
        if (loadReport.waiting) for (const [id, other] of pieces) if (other === view) loadReport.attached(id, definitionId);
        return;
      }
      lighting.detachBody(view);
      const stand = view.body;
      const monster = monsterFit(definitionId);
      const unitScale = readUnitScale(models.cache?.manifest.models, definitionId);
      if (monster && unitScale) {
        // A monster at its official scale, with no footprint cap (tails/wings span cells); its bar follows its body.
        const before = Math.abs(lease.scene.scale.x) || 1;
        // No height cap either: the official scale is the monster's size (the dragon's official scale is well over a champion's).
        const envelope = HOVERING_MODELS.has(definitionId) ? undefined : envelopeOf(definitionId, lease);
        const support = standingSupport(definitionId, envelope);
        const drawn = fitModel(lease.scene, { height: Infinity, sourceScale: CHAMPION_SOURCE_SCALE, unitScale,
          feet: support ? envelope?.feet : undefined, support });
        view.body = lease.scene;
        // Flying dragon retains its authored flight. Grounded monsters use their animated feet instead of bind-box lifts.
        if (!support) lease.scene.position.y += drawn * monster.lift / monster.height;
        view.starHeight = drawn + STAR_GAP;
        view.modelScale = Math.abs(lease.scene.scale.x) / before;
      } else if (monster) {
        // The offset goes on the GLB root, which the mixer never animates (clips drive its bones).
        view.body = fit(lease.scene, MODEL_HEIGHT * monster.height); lease.scene.position.y += MODEL_HEIGHT * monster.lift;
        view.starHeight = MODEL_HEIGHT * monster.height + STAR_GAP;
      } else {
        // Official scale when the asset root has it (short champions stay short); the stars and bars follow the drawn height.
        const before = Math.abs(lease.scene.scale.x) || 1;
        // With an official scale the width cap covers everything the clips reach (measured once per model).
        // ... and its feet on the idle's lowest point (a bind pose can stand far below it: Darius, Nami floated).
        const envelope = unitScale ? envelopeOf(definitionId, lease) : undefined;
        const drawn = fitModel(lease.scene, { height: MODEL_HEIGHT, width: MODEL_WIDTH, sourceScale: CHAMPION_SOURCE_SCALE, unitScale,
          envelopeRadius: envelope?.radius, ground: envelope?.ground, feet: standingFeet(definitionId, envelope), support: standingSupport(definitionId, envelope) });
        view.body = lease.scene;
        // Without an official scale the stars, bars and hit volume keep the old fixed baseline (older roots unchanged).
        view.starHeight = (unitScale ? drawn : MODEL_HEIGHT) + STAR_GAP;
        // The factor fitModel applied (League source units → board units, caps included), not the GLB root's own scale.
        view.modelScale = unitScale ? Math.abs(lease.scene.scale.x) / before : null;
      }
      // Shrink after the owner's normal fit, including grounding/centering offsets. Multiplying unitScale before
      // the caps would make a wide/tall champion's mini larger than the intended fraction of its owner's body.
      lease.scene.scale.multiplyScalar(view.model.scale); lease.scene.position.multiplyScalar(view.model.scale);
      view.starHeight = (view.starHeight - STAR_GAP) * view.model.scale + STAR_GAP;
      if (view.modelScale !== null) view.modelScale *= view.model.scale;
      if (!monster) applyStarScale(view, lease.scene);
      // Remove the pawn only after fitting succeeded; a malformed model must not leave an invisible piece.
      stand?.removeFromParent();
      view.root.add(lease.scene);
      lighting.registerBody(lease.scene);
      view.mixer = new UnitAnimationMixer(lease.scene, lease.animations, lease.animationNames, castMetadata(definitionId, lease));
      view.mixer.setForm(view.form);
      view.follow = OverheadFollow.of(lease.scene, lease.animations, lease.animationNames.idle);
      view.bodyModelId = definitionId;
      if (import.meta.env?.DEV) { const missing = missingCastTravelClips(definitionId, lease.animations); if (missing.length) console.warn(`[overhead] ${definitionId}: listed cast travel clips not in the model: ${missing.join(', ')}`); }
      view.state.setPlaybackResolver(action => castProtected(view, action, attackProtected(view, action, view.mixer!.resolvePlayback(action, action === 'cast' ? view.castIndex : 0,
        { starLevel: view.starLevel, form: view.form, branch: view.castBranch, attackIntervalSeconds: view.attackCadence.intervalSeconds, attackSwing: view.attackSwing }))));
      view.mixer.apply(view.state.output);
      flushRise(view);
      if (view.dyingFor === 'loading') view.dyingFor = deathSeconds(view); // the death clip starts now
      if (loadReport.waiting) for (const [id, other] of pieces) if (other === view) { loadReport.attached(id, definitionId); timeUpload = true; }
    }).catch(() => {
      if (view.disposed || view.bodyRevision !== revision) return;
      // A disposed cache rejects late loads; the piece keeps its pawn (and a dying one hides).
      if (view.dyingFor === 'loading') { view.dyingFor = 0; view.root.visible = false; }
    });
  };
  /** Rescales an attached champion body from the star factor it carries to its current star level's (feet stay put). */
  const applyStarScale = (view: PieceView, body: Object3D) => {
    const next = starBodyScaleOf(view.definitionId, view.starLevel), ratio = next / view.starScale;
    if (ratio === 1) return;
    body.scale.multiplyScalar(ratio); body.position.multiplyScalar(ratio); rescaleModelGrounding(body, ratio);
    view.starHeight = (view.starHeight - STAR_GAP) * ratio + STAR_GAP;
    if (view.modelScale !== null) view.modelScale *= ratio;
    view.starScale = next;
  };
  // Effective stars from BoardFeed (a promoted 终极英雄 is 4); the mark only draws them. BoardFeed's `neutral` monsters get
  // none, nor does Jayce's Hextech Forge (a summoned structure, always one star in the rules).
  const syncStars = (view: PieceView, piece: BoardPiece) => {
    if (piece.neutral || piece.definitionId === 'g23-forge' || isAnvilPiece(piece.definitionId)) { view.stars?.dispose(); view.stars = null; view.overhead.setTier(null); return; }
    const level = starUps.level(piece.id, piece.effectiveStarLevel ?? piece.starLevel);
    view.overhead.setTier(level);
    if (view.stars) { view.stars.setLevel(level); return; }
    view.stars = createOriginalStarMark({ effectiveStarLevel: level, colorFor: starColorFor, ui: originalUi });
    view.stars.object.scale.setScalar(STAR_SIZE); scene.add(view.stars.object);
  };
  const createPiece = (piece: BoardPiece, model: UnitModelChoice): PieceView => {
    const root = new Group();
    scene.add(root);
    const overhead = createUnitOverhead(overheadContext); scene.add(overhead.object);
    const view: PieceView = { root, stars: null, castIndex: 0, starHeight: PAWN_HEIGHT + STAR_GAP, overhead, state: new UnitActionState(piece.id, ACTION_CONFIG), body: null, lease: null, mixer: null, team: piece.team,
      definitionId: piece.definitionId, model, bodyRevision: 0, target: new Vector3(piece.x, 0, piece.y), placed: false, disposed: false, alive: true, dyingFor: null, modelScale: null,
      starLevel: piece.starLevel, form: 'back', attackCadence: new AttackCadence(), facing: null, settled: false, facePoint: null, turn: new HeadingTurn(restHeading(piece.team)), onBench: false, dance: null, rise: false,
      lunge: null, lungeOffset: { x: 0, z: 0 }, control: new ControlMotion(), halo: null, held: false, liftOffset: 0, leanOffset: 0, hop: null, leap: null, jayceLeap: null, leapApplied: { x: 0, z: 0 }, leapGhost: null, starScale: 1,
      lungeWorld: { x: 0, z: 0 }, follow: new OverheadFollow(), bodyModelId: null, carry: new CarryMotion(), holdPose: new HolderPose(), carryHolder: null, carryApplied: { x: 0, z: 0 } };
    root.rotation.y = view.turn.heading;
    attachBody(view); syncStars(view, piece);
    view.state.setAttackInterval(() => view.attackCadence.intervalSeconds);
    view.state.setHoldAttack(ATTACK_HOLD_UNITS.has(view.definitionId));
    view.state.setCastBlend(CAST_AIMED_UNITS.has(view.definitionId) ? 0 : undefined);
    return view;
  };
  // Time a piece's mixer held while nobody could see it (the tick below), with the action revision and mixer it is for:
  // a new action, a new mixer or a removed piece drops it.
  const held = new WeakMap<PieceView, { seconds: number; revision: number; mixer: UnitAnimationMixer }>();
  // UnitActionState stays on death until unitRevived and ignores later events, so a unit that died must start the
  // next combat or preparation fresh. A new mixer too: the old one caches the last applied revision.
  const resetAction = (view: PieceView, id: string) => {
    held.delete(view); cancelLunge(view); view.attackCadence.reset();
    view.control.clear(); view.held = false; setControl(view, null); releaseControl(view); setLiftOffset(view, 0); setLean(view, 0); view.hop = null;
    view.carry.release(true); view.carryHolder = null; setCarryOffset(view, 0, 0); view.holdPose.stop();
    view.state = new UnitActionState(id, ACTION_CONFIG); view.facing = null; view.settled = false; view.facePoint = null;
    view.state.setAttackInterval(() => view.attackCadence.intervalSeconds);
    view.state.setHoldAttack(ATTACK_HOLD_UNITS.has(view.definitionId));
    view.state.setCastBlend(CAST_AIMED_UNITS.has(view.definitionId) ? 0 : undefined);
    view.mixer?.dispose(); view.mixer = null;
    if (view.lease && !view.lease.placeholder) {
      view.mixer = new UnitAnimationMixer(view.lease.scene, view.lease.animations, view.lease.animationNames, castMetadata(view.definitionId, view.lease));
      view.mixer.setForm(view.form);
      view.state.setPlaybackResolver(action => castProtected(view, action, attackProtected(view, action, view.mixer!.resolvePlayback(action, action === 'cast' ? view.castIndex : 0,
        { starLevel: view.starLevel, form: view.form, branch: view.castBranch, attackIntervalSeconds: view.attackCadence.intervalSeconds, attackSwing: view.attackSwing }))));
      view.mixer.apply(view.state.output);
    }
  };
  // The spawn clip (a model naming one: the Hextech Forge) once the piece is drawn, after any reset of its action.
  const flushRise = (view: PieceView) => {
    if (!view.rise || !view.mixer || !view.alive) return;
    view.rise = false; view.mixer.apply(view.state.spawn());
  };
  const removePiece = (view: PieceView) => {
    lighting.remove(view.root);
    cancelLunge(view); view.disposed = true; held.delete(view); holds.delete(view);
    if (view.halo) { const halo = view.halo; view.halo = null; giveHalo(halo); }
    view.mixer?.dispose(); view.lease?.release(); view.stars?.dispose(); view.stars = null; view.overhead.dispose();
    view.root.removeFromParent();
  };

  const starUps = createStarUpFx({ scene, reduced: () => reducedMotion(), color: level => starColorFor(level),
    target: id => pieces.get(id)?.root,
    point: point => point.benchSlot !== undefined && benchSlots?.[point.benchSlot]
      ? benchSlots[point.benchSlot]!.clone() : new Vector3(point.x, 0, point.y),
    take: id => {
      const view = pieces.get(id);
      if (!view) return;
      loadReport.dropped(id); ltk?.stopUnit(id); pieces.delete(id); cancelLunge(view);
      view.stars && (view.stars.object.visible = false); view.overhead.object.visible = false;
      view.halo && (view.halo.object.visible = false);
      return { object: view.root, release: () => removePiece(view) };
    },
  });

  // Action effects (attack/cast): staged by render time, owned by a phase generation so a new combat, preparation or
  // dispose drops everything still queued, loading or playing.
  interface LiveEffect { fx: ParticleEffect; left: number; from?: Vector3; to?: Vector3; travel?: number; elapsed: number; importance: EffectImportance }
  let clock = 0, generation = 0;
  /** The action a piece's mixer plays: its state's, through batch3's own poses and a holder's hold pose (HolderPose). */
  const actionOf = (id: string, view: PieceView, output: ActionOutput): ActionOutput => {
    const mapped = batch3?.animation(id, output) ?? output, clips = CARRY_HOLDS[view.definitionId]?.pose, mixer = view.mixer;
    const bones = CARRY_HOLDS[view.definitionId]?.bones ?? [];
    return clips && mixer ? view.holdPose.map(mapped, clock, clips, name => mixer.clipSeconds(name), mixer.lowestSeconds(clips.slam, bones)) : mapped;
  };
  const queued: { at: number; generation: number; run: () => void }[] = [];
  const live = new Set<LiveEffect>();
  type BurstFx = ReturnType<typeof createReferenceBurst>;
  type ShieldFx = ReturnType<typeof createRenataShield>;
  type MissileFx = ReturnType<typeof createRenataMissile>;
  type ReferenceEffect = BurstFx | ShieldFx | MissileFx;
  const referenceEffects = new Set<{ fx: ReferenceEffect; importance: EffectImportance }>();
  const SPARE_REFERENCE = 4;
  const burstSpare: BurstFx[] = [], shieldSpare: ShieldFx[] = [], missileSpare: MissileFx[] = [];
  let saveBurst: BurstFx | null = null, saveExpires = 0, saveGoldLeft: number | null = null;
  const recycleReference = (fx: ReferenceEffect) => {
    const name = fx.object.name;
    if (name.endsWith('-reference-burst')) {
      const burst = fx as BurstFx;
      if (burstSpare.length < SPARE_REFERENCE) { burst.rearm(); burstSpare.push(burst); } else burst.dispose();
    } else if (name === 'renata-receipt-shield') {
      const shield = fx as ShieldFx;
      if (shieldSpare.length < SPARE_REFERENCE) { shield.rearm(); shieldSpare.push(shield); } else shield.dispose();
    } else {
      const missile = fx as MissileFx;
      if (missileSpare.length < SPARE_REFERENCE) { missile.object.removeFromParent(); missileSpare.push(missile); } else missile.dispose();
    }
  };
  const drainReferenceSpare = () => {
    for (const fx of burstSpare) fx.dispose();
    for (const fx of shieldSpare) fx.dispose();
    for (const fx of missileSpare) fx.dispose();
    burstSpare.length = 0; shieldSpare.length = 0; missileSpare.length = 0;
  };
  const drainHaloSpare = () => { for (const halo of spareHalos) halo.dispose(); spareHalos.length = 0;
    for (const flash of spareFlashes) flash.dispose(); spareFlashes.length = 0; for (const { flash } of flashes) flash.dispose(); flashes.length = 0; };
  const takeBurst = (kind: 'renata' | 'mel', radius: number, reduced: boolean): BurstFx => {
    const index = burstSpare.findIndex(fx => fx.kind === kind && fx.radius === radius && fx.reduced === reduced);
    if (index < 0) return createReferenceBurst(kind, radius, reduced);
    const fx = burstSpare.splice(index, 1)[0]!; fx.rearm(); return fx;
  };
  const takeShield = (radius: number, reduced: boolean): ShieldFx => {
    const index = shieldSpare.findIndex(fx => fx.radius === radius && fx.reduced === reduced);
    if (index < 0) return createRenataShield(radius, reduced);
    const fx = shieldSpare.splice(index, 1)[0]!; fx.rearm(); return fx;
  };
  const takeMissile = (from: Vector3, to: Vector3, radius: number): MissileFx => {
    const index = missileSpare.findIndex(fx => fx.radius === radius);
    if (index < 0) return createRenataMissile(from, to, radius);
    const fx = missileSpare.splice(index, 1)[0]!; fx.rearm(from, to); return fx;
  };
  /** Full reference slots keep impacts and shields by retiring a decorative one. A decorative newcomer is returned to the pool. */
  const addReference = (fx: ReferenceEffect, importance: EffectImportance) => {
    if (referenceEffects.size >= MAX_EFFECTS) {
      const ordered = [...referenceEffects];
      const decision = admitEffect(ordered.map(item => item.importance), importance, true);
      if (!decision.admit) { recycleReference(fx); return; }
      const victim = ordered[decision.evict];
      if (!victim) { recycleReference(fx); return; }
      referenceEffects.delete(victim); recycleReference(victim.fx);
    }
    referenceEffects.add({ fx, importance });
  };
  /** Drops a decorative particle effect so a hit or projectile can start. Refuses when nothing decorative is live. */
  const makeRoom = (importance: EffectImportance): boolean => {
    if (live.size < MAX_EFFECTS) return true;
    const ordered = [...live];
    const decision = admitEffect(ordered.map(effect => effect.importance), importance, true);
    if (!decision.admit) return false;
    const victim = ordered[decision.evict];
    if (!victim) return false;
    victim.fx.dispose(); live.delete(victim);
    return live.size < MAX_EFFECTS;
  };
  // Skill feel sample (skill-feel.ts): pooled attack tracers and cast charges, the impact hold and camera kick.
  const feel = createSkillFeel(); scene.add(feel.object);
  /** Seconds each piece's animation still holds still for a cast's impact. */
  const holds = new Map<PieceView, number>();
  const shakeOffset = new Vector3();
  const clearEffects = (preserveSave = false) => {
    holds.clear(); for (const view of pieces.values()) view.overhead.flashMana(false);
    generation++; queued.length = 0; batch3?.clear(); monkeys.clear(); tristana.clear(); afterimages.clear(); castAt.clear(); viktorStorms.clear(); vanderStrikes.clear(); ltk?.clear(preserveSave); anvilIdle?.reset(); ltkEvents.clear(); statusPoses.clear(); sustainStops.clear(); controlEndStops.clear(); timedForms.clear(); batch2Vfx.clear(); jayceCrystals.clear();
    for (const effect of live) effect.fx.dispose();
    live.clear();
    for (const item of referenceEffects) item.fx.dispose();
    referenceEffects.clear(); drainReferenceSpare(); drainHaloSpare();
  };
  /** A piece's chest height: IMPACT_SHARE of its drawn body (stars and bars excluded). */
  const impactHeight = (view: PieceView): number => (view.starHeight - STAR_GAP) * IMPACT_SHARE;
  const worldPoint = (view: PieceView, bone: string | undefined, out: Vector3): boolean => {
    const node = bone ? view.body?.getObjectByName(bone) : undefined;
    if (node) { node.getWorldPosition(out); return true; }
    if (bone) return false;
    view.root.getWorldPosition(out).setY(impactHeight(view));
    return true;
  };
  /** Local scale that gives an effect `world` scale (FX_SCALE unless the caster has an official scale) under `parent`. */
  // abs: a mirrored parent decomposes with a negative X, which would flip the effect on every axis.
  const effectScaleScratch = new Vector3(), attackFrom = new Vector3(), attackTo = new Vector3(), attackDelta = new Vector3();
  const effectScale = (parent: Object3D, world = FX_SCALE): number => world / (Math.abs(parent.getWorldScale(effectScaleScratch).x) || 1);
  const playEffect = (id: string, spec: EffectPlayback, sourceId: string, targetId: string | undefined, owner: number, targetPoint?: Vector3,
    tuning?: { scale: number; particles: number; feet?: boolean; omitKinds?: readonly string[] }) => {
    const source = pieces.get(sourceId), target = targetId ? pieces.get(targetId) : undefined;
    if (!source?.body || !effects) return;
    if (spec.anchor !== 'source' && !target) return; // no target: never fake a projectile with the caster's own motion
    const importance = effectImportance({ anchor: spec.anchor });
    if (live.size >= MAX_EFFECTS && !admitEffect([...live].map(effect => effect.importance), importance, true).admit) return;
    // Sized the vfx-ltk way (B, 11-11): a quad spans twice its scale0 and the effect takes the arena's scale, except
    // one held on the caster's weapon or hand bone, which keeps the body's (the vfx-ltk cueSize rule).
    const held = spec.anchor === 'source' && spec.bone !== undefined && WEAPON_BONE.test(spec.bone);
    const world = held ? source.modelScale ?? FX_SCALE : ARENA_UNIT_SCALE;
    void effects.load(id, spec.maxDuration, tuning?.particles, { quadReach: OLD_PATH_QUAD_REACH, ...(tuning?.omitKinds?.length ? { omitKinds: tuning.omitKinds } : {}) }).then(fx => {
      const effect: LiveEffect = { fx, left: spec.maxDuration, elapsed: 0, importance };
      if (owner !== generation || source.disposed || !source.body || (target && target.disposed)) { fx.dispose(); return; }
      if (spec.anchor === 'source') {
        const node = spec.bone ? source.body.getObjectByName(spec.bone) : source.root;
        if (!node) { fx.dispose(); return; }
        if (!makeRoom(importance)) { fx.dispose(); return; }
        fx.object.scale.setScalar(effectScale(node, world) * (tuning?.scale ?? 1));
        node.add(fx.object);
      } else {
        const from = new Vector3();
        if (spec.anchor === 'target' && targetPoint) from.copy(targetPoint);
        else if (!worldPoint(spec.anchor === 'projectile' ? source : target!, spec.anchor === 'projectile' ? spec.bone : undefined, from)) { fx.dispose(); return; }
        // An effect authored about the target's feet (skill-fx-table `feet`) stands on its floor, not at its chest (impactHeight).
        else if (spec.anchor === 'target' && tuning?.feet) from.y = target!.root.position.y;
        if (!makeRoom(importance)) { fx.dispose(); return; }
        fx.object.scale.setScalar(world * (tuning?.scale ?? 1));
        fx.object.position.copy(from);
        scene.add(fx.object);
        if (spec.anchor === 'projectile') {
          effect.from = from; effect.to = target!.root.position.clone().setY(impactHeight(target!)); effect.travel = spec.maxDuration;
          fx.object.lookAt(effect.to);
        }
      }
      live.add(effect);
    }).catch(() => { /* a missing or invalid effect file just plays nothing */ });
  };
  // Attack cues move with the swing only when the mixer actually retimed this attack to its release (AttackRelease):
  // a model not loaded yet, an attack sequence or a form attack clip keeps both the clip speed and the cues.
  // Attacks winding up (attackWindup, the rules' wind-up 11-19): attacker → its launch tick, whose attack event only adds the shot.
  const windups = new Map<string, number>();
  // A swing retimed to its release frame (AttackRelease) maps its cues by that; a melee swing only sped up to fit the
  // interval scales them by its speed (pacedAttackRelease).
  const releaseOf = (source: PieceView, landing?: AttackLanding) => {
    const release = source.lease?.attackRelease, output = source.state.output;
    const played = output.state === 'attack' ? output.playback?.release : undefined;
    if (release && played) return { atSeconds: played.atSeconds, clipSeconds: release.clipSeconds, tailSpeed: played.tailSpeed };
    return output.state === 'attack' && source.mixer ? pacedAttackRelease(output.playback, name => source.mixer?.clipSeconds(name), landing) : undefined;
  };
  /**
   * How many times faster than authored this attack's swing plays (LtkPlayOptions.speed): its clips squeezed into the attack
   * interval (UnitAnimationMixer.resolvePlayback). 1 for a swing at its own length or one retimed to its release.
   */
  const swingSpeedOf = (source: PieceView): number => {
    const output = source.state.output, played = output.state === 'attack' ? output.playback : undefined;
    if (!played || played.release || !(played.durationSeconds > 0) || !source.lease) return 1;
    const clips = source.lease.animations;
    const natural = played.clips.reduce((sum, name) => sum + (clips.find(clip => clip.name === name)?.duration ?? 0), 0);
    return natural > played.durationSeconds ? natural / played.durationSeconds : 1;
  };
  const attackTiming = (source: PieceView, variant: TimelineVariant | undefined, landing: AttackLanding | undefined, crit: boolean) => {
    return attackPlayOptions(variant, releaseOf(source, landing), landing, crit);
  };
  const playAction = (action: 'attack' | 'cast', sourceId: string, targetId: string | undefined, targetIds: readonly string[] = targetId ? [targetId] : [],
    extra?: TimelineVariant | Extract<DisplayCombatEvent, { type: 'cast' }> | { variant?: TimelineVariant; cast?: Extract<DisplayCombatEvent, { type: 'cast' }>; landing?: AttackLanding }, crit = false) => {
    const source = pieces.get(sourceId);
    if (!source?.alive) return;
    const cast = extra && typeof extra === 'object' && 'type' in extra ? extra
      : extra && typeof extra === 'object' && 'cast' in extra ? extra.cast : undefined;
    const variant = typeof extra === 'string' ? extra : extra && typeof extra === 'object' && 'variant' in extra ? extra.variant : undefined;
    // The rules' landing of a ranged attack (attackLaunched): its projectile lands and its hit plays on the arrival tick.
    const landing = action === 'attack' && extra && typeof extra === 'object' && 'landing' in extra ? extra.landing : undefined;
    if (!reducedMotion() && playActionEffects({ batch3, batch2: batch2Vfx, ltk }, { action, champion: source.definitionId, source: sourceId, targets: targetIds, cast,
      release: action === 'attack' ? releaseOf(source, landing) : undefined, landing, critical: action === 'attack' && crit,
      swing: action === 'attack' ? swingSpeedOf(source) : undefined,
      ltkExtra: action === 'attack' ? attackTiming(source, variant, landing, crit) : cast?.branch ? { variant, branch: cast.branch.branch, ...castScale(source, sourceId) } : tristanaScaled(source, sourceId, variant) })) return;
    const owner = generation;
    const sample = skillFeelFor(source.definitionId);
    if (sample && action === 'attack') {
      // One small near-white tracer or spark instead of the champion's own attack effects.
      const target = targetId && targetId !== sourceId ? pieces.get(targetId) : undefined;
      if (!target?.alive) return;
      const ranged = !!actionEffects?.resolve(source.definitionId, 'attack').some(({ id }) => actionEffects.playback[id]?.anchor === 'projectile');
      attackFrom.copy(source.root.position).setY(impactHeight(source) * 1.1); attackTo.copy(target.root.position).setY(impactHeight(target));
      if (ranged) attackFrom.addScaledVector(attackDelta.copy(attackTo).sub(attackFrom).setY(0).normalize(), 14);
      // Reduced motion and champions without a timeline land here too: a ranged spark follows the rules' arrival.
      const tracer = ranged ? tracerDelay(landing) : 0.18;
      if (tracer !== undefined) feel.attack(attackFrom, attackTo, ranged, tracer);
      return;
    }
    let castPlan: ReturnType<typeof planActionEffects> | null = null;
    if (sample && action === 'cast') {
      // Charge, then the trimmed cast; at its impact the caster and its targets hold a moment and the camera kicks.
      castPlan = actionEffects ? simplifyCast(source.definitionId, planActionEffects(source.definitionId, 'cast',
        actionEffects.resolve(source.definitionId, 'cast'), actionEffects.playback)) : [];
      feel.charge(source.root, skillColor(source.definitionId), (grid?.radius ?? 34) * 0.95, source.starHeight * 0.5);
      source.overhead.flashMana(true);
      queued.push({ at: clock + WINDUP_SECONDS, generation: owner, run: () => source.overhead.flashMana(false) });
      queued.push({ at: clock + impactDelay(castPlan), generation: owner, run: () => {
        const hit = impactFeel(source.definitionId), color = skillColor(source.definitionId);
        for (const id of [sourceId, ...targetIds]) {
          const view = pieces.get(id);
          if (!view?.alive) continue;
          holds.set(view, hit.hold);
          if (!hit.ring || id === sourceId || !view.root.visible) continue;
          const ring = () => { if (view.alive && view.root.visible) feel.impact(view.root.position, color, (grid?.radius ?? 34) * 1.3); };
          if (hit.ringDelay) queued.push({ at: clock + hit.ringDelay, generation: owner, run: ring }); else ring();
        }
        if (!reducedMotion()) feel.kick(hit.kick);
      } });
    }
    let targetPoint: Vector3 | undefined;
    if (action === 'cast' && source.definitionId === 'renata') {
      if (!targetId || !pieces.has(targetId) || queued.length > MAX_QUEUED - 2) return;
      // One endpoint for both missile and impact, even if the target moves during the visual flight.
      const point = pieces.get(targetId)!.root.position.clone(), chest = impactHeight(pieces.get(targetId)!);
      targetPoint = point;
      if (!reducedMotion()) queued.push({ at: clock + RENATA_LAUNCH_DELAY, generation: owner, run: () => {
        if (source.disposed || !source.alive || reducedMotion()) return;
        const from = new Vector3();
        if (!worldPoint(source, 'C_Canister', from)) worldPoint(source, undefined, from);
        const fx = takeMissile(from, point.clone().setY(chest), grid?.radius ?? 34);
        scene.add(fx.object); addReference(fx, 'critical');
      } });
      queued.push({ at: clock + RENATA_IMPACT_DELAY, generation: owner, run: () => {
        const fx = takeBurst('renata', renataRadius(grid?.radius ?? 34), reducedMotion());
        fx.object.position.copy(point); scene.add(fx.object); addReference(fx, 'critical');
      } });
      // Continue into the asset plan: ignition and tar complement the single procedural flight/area.
    }
    if (!actionEffects || (source.definitionId === 'renata' && reducedMotion())) return;
    const planned = castPlan ?? planActionEffects(source.definitionId, action, actionEffects.resolve(source.definitionId, action), actionEffects.playback);
    // The asset fallback (reduced motion, no timeline) times a ranged attack's projectile and hit by the rules' landing too.
    for (const { id, playback: spec } of landing && action === 'attack' ? landingPlan(planned, landing, MIN_FLIGHT_SECONDS, BEAM_FLIGHT_SECONDS) : planned) {
      if (queued.length >= MAX_QUEUED) return;
      queued.push({ at: clock + spec.delay, generation: owner, run: () => playEffect(id, spec, sourceId, targetId, owner, targetPoint, castPlan ? castEffectTuning(id) : effectCorrection(id)) });
    }
  };
  // Shader prewarm for the sample casts: in preparation each sample champion on the board has its trimmed cast effects
  // read, a moment of particles born far below the board and their programs and textures sent to the GPU once, so its
  // first cast in combat does not stall a frame (the pooled materials then reuse those programs).
  const warmedCasts = new Set<string>();
  const warmCast = (definitionId: string) => {
    ltk?.warm(definitionId);
    if (!effects || !actionEffects || !skillFeelFor(definitionId) || warmedCasts.has(definitionId)) return;
    warmedCasts.add(definitionId);
    const plan = simplifyCast(definitionId, planActionEffects(definitionId, 'cast', actionEffects.resolve(definitionId, 'cast'), actionEffects.playback));
    void Promise.all(plan.map(({ id, playback }) => effects.load(id, playback.maxDuration, castEffectTuning(id).particles).catch(() => null))).then(async loaded => {
      const group = new Group(); group.position.y = -1e5; scene.add(group);
      for (const fx of loaded) if (fx) { group.add(fx.object); fx.update(0.1, camera); }
      try {
        if (!closed) {
          group.traverse(object => {
            const material = (object as Mesh).material;
            for (const one of material ? Array.isArray(material) ? material : [material] : [])
              for (const value of [...Object.values(one), ...Object.values((one as { uniforms?: Record<string, { value: unknown }> }).uniforms ?? {}).map(u => u.value)])
                if ((value as Texture | null)?.isTexture) renderer.initTexture(value as Texture);
          });
          await renderer.compileAsync(group, camera, scene);
        }
      } catch { /* a failed compile only means the first cast compiles as before */ }
      for (const fx of loaded) fx?.dispose();
      group.removeFromParent();
    });
  };
  // The pool's own two programs, compiled up front (test renderers may not compile at all).
  if (typeof renderer.compile === 'function') { feel.reveal(true); renderer.compile(feel.object, camera, scene); feel.reveal(false); }
  const updateEffects = (seconds: number) => {
    clock += seconds;
    feel.update(seconds); batch3?.update(seconds); afterimages.update(seconds); monkeys.update(seconds, id => { const view = pieces.get(id); return view?.alive && view.body ? view.body : null; }); anvilIdle?.update(seconds, anvilPieces(), reducedMotion()); ltk?.update(seconds, camera);
    for (const item of referenceEffects) { item.fx.update(seconds, camera); if (item.fx.finished) { referenceEffects.delete(item); recycleReference(item.fx); } }
    if (saveBurst) {
      saveBurst.update(seconds);
      if (saveBurst.finished || performance.now() >= saveExpires) { saveBurst.dispose(); saveBurst = null; }
    }
    if (saveGoldLeft !== null && (saveGoldLeft -= seconds) <= 0) {
      saveGoldLeft = null;
      if (performance.now() < saveExpires && !reducedMotion()) tabletop.saved();
    }
    // Oldest first, MAX_STARTS_PER_FRAME at most; the rest wait for the next frame unless their moment has passed.
    let started = 0;
    for (let i = 0; i < queued.length;) {
      const job = queued[i]!;
      if (job.generation !== generation || clock - job.at > STALE_SECONDS) { queued.splice(i, 1); continue; }
      if (job.at <= clock && started < MAX_STARTS_PER_FRAME) { queued.splice(i, 1); started++; job.run(); continue; }
      i++;
    }
    for (const effect of live) {
      effect.elapsed += seconds; effect.left -= seconds;
      if (effect.from && effect.to && effect.travel) effect.fx.object.position.lerpVectors(effect.from, effect.to, Math.min(1, effect.elapsed / effect.travel));
      effect.fx.update(seconds, camera);
      if (effect.left <= 0 || effect.fx.finished) { effect.fx.dispose(); live.delete(effect); }
    }
  };

  let fighting: boolean | null = null, dancing: ReadonlySet<string> = new Set();
  /**
   * Rises only for what this round really brings in: pieces new on the frame a combat begins (after a preparation was
   * shown since the last join), and units named by a current unitSpawned/unitRevived event. Joining a battle midway (the
   * first frames after mounting, or another seat's battle on the board) shows what already stands without a spawn clip.
   */
  let joined = true;
  const rising = new Set<string>();
  /** Starts or stops one piece's dance: the model's celebrate (dance) clip when the asset root mapped one, else a hop. */
  const setDance = (view: PieceView, id: string, on: boolean) => {
    if (!on) { if (view.dance === 'clip') resetAction(view, id); view.dance = null; return; }
    const name = view.lease?.animationNames.celebrate, clip = name ? view.lease!.animations.find(c => c.name === name) : undefined;
    // A model swap or action reset rebuilds the mixer: the clip is started again on the new one.
    if (clip && view.mixer ? view.dance === 'clip' && view.mixer.mixer.existingAction(clip)?.isRunning() : view.dance === 'hop') return;
    // A dance starts from its own start: time the mixer held for the earlier action is dropped, and from here on its
    // frames count (held for the action revision it is shown over).
    if (clip && view.mixer) { held.set(view, { seconds: 0, revision: view.state.output.revision, mixer: view.mixer }); view.mixer.mixer.stopAllAction(); view.mixer.mixer.clipAction(clip).reset().setLoop(LoopRepeat, Infinity).play(); view.dance = 'clip'; }
    else view.dance = 'hop';
  };
  const onFrame = (frame: BoardFrame) => {
    followMatch(); // a new match's first board can arrive before this renderer's next animation frame
    buildBoard(frame);
    lastFrame = frame;
    if (scoutView && !scoutView.watching) scout.show(scoutView, frame); // a new board size relays it; the same one is kept
    grid = { rows: frame.rows, columns: frame.columns, radius: frame.hexRadius, origin: frame.origin };
    // BoardScene cancelled the drag itself (blur, resize, D/F, phase change, a command): let go of the pointer too.
    if (dragging && frame.dragging !== dragging) endDrag();
    const combatStarted = fighting !== true && frame.fighting;
    const combatBegan = combatStarted && fighting === false && !joined;
    if (!frame.fighting) joined = false;
    if (fighting !== frame.fighting) rising.clear();
    if (fighting !== null && fighting !== frame.fighting) { if (frame.fighting) starUps.clear(); clearEffects(true); for (const [id, view] of pieces) resetAction(view, id); }
    fighting = frame.fighting;
    // What the room says comes next (board-feed warm hints): queued once per change, after the preload, in a match.
    const hints = feed?.warmHints?.();
    if (hints && hints.version !== hintVersion && preloaded && matchShown && warmup) { hintVersion = hints.version; warmup.want([...hints.ids, ...hints.later ?? []]); }
    // Back in preparation: measure what a combat skipped and re-attach those pieces at their full envelope.
    if (!fighting && envelopePending.size) {
      const ids = new Set(envelopePending); envelopePending.clear();
      for (const view of pieces.values()) if (view.model.id && ids.has(view.model.id) && view.lease && !view.lease.placeholder) attachBody(view);
    }
    // A unit no longer stunned in the rules (its control in this frame is gone): its stun's layers end (CUE_RULE_STOPS stunEnded).
    for (const stop of controlEndStops.frame(frame.pieces, frame.fighting)) ltk?.fadeSystemsOn(stop.id, stop.systems, STUN_END_FADE_SECONDS);
    const seen = new Set<string>();
    const modelPieces = new Map(frame.pieces.map(piece => [piece.id, piece]));
    for (const piece of frame.pieces) {
      if (!piece.definitionId || (piece.team !== 'player' && piece.team !== 'enemy')) continue;
      seen.add(piece.id);
      let view = pieces.get(piece.id);
      const model = pieceModel(piece, modelPieces, isAnvilPiece(piece.definitionId));
      const created = !view;
      if (!view) { view = createPiece(piece, model); pieces.set(piece.id, view); if (frame.fighting && (combatBegan || rising.has(piece.id))) view.rise = true; }
      view.starLevel = piece.effectiveStarLevel ?? piece.starLevel;
      if (view.lease && !view.lease.placeholder && view.body === view.lease.scene && !monsterFit(view.model.id ?? view.definitionId)) applyStarScale(view, view.body);
      // Form is chosen from deployment, then frozen while combat movement changes the drawn position.
      if (piece.form || !frame.fighting || combatStarted || created) {
        const previousForm = view.form;
        const middle = frame.origin.y + (frame.rows - 1) * frame.hexRadius * 1.5 / 2;
        view.form = piece.form ? (piece.form === 'melee' ? 'front' : 'back') : Math.abs(piece.y - middle) < frame.hexRadius * 3 ? 'front' : 'back';
        view.mixer?.setForm(view.form);
        if (previousForm !== view.form && view.dance !== 'clip') view.mixer?.apply(view.state.output);
        if (view.definitionId === 'elise' && previousForm !== view.form) attachBody(view);
      }
      if (view.definitionId !== piece.definitionId || view.team !== piece.team || view.model.id !== model.id || view.model.scale !== model.scale) {
        view.definitionId = piece.definitionId; view.model = model; view.team = piece.team; attachBody(view);
      }
      syncStars(view, piece);
      view.overhead.set(piece.team, piece.alive ? piece.meters : undefined, piece.items, piece.alive && piece.enforcerWanted, piece.alive && piece.itemsConfiscated, piece.anomalies, piece.nonCombat);
      setControl(view, frame.fighting && piece.alive ? piece.control : null, frame.fighting && piece.alive ? piece.controlSeconds : undefined);
      viktorStorms.seen(piece.id, view.control, clock);
      // Dying: keep the piece up until its death action has played (the death event normally starts it already).
      if (piece.alive) {
        // Revived or a new combat: never stay locked in a death pose that had not finished.
        if (!view.alive) { resetAction(view, piece.id); if (frame.fighting && rising.has(piece.id)) view.rise = true; }
        view.alive = true; view.dyingFor = null;
      } else if (view.alive) {
        view.alive = false; view.facePoint = null; ltk?.stopUnit(piece.id); cancelLunge(view);
        const output = view.state.consume({ type: 'death', unitId: piece.id });
        view.mixer?.apply(output);
        view.dyingFor = created ? 0 : models.cache && !view.lease ? 'loading' : deathSeconds(view);
      }
      const shown = piece.visible && (view.dyingFor === null || view.dyingFor === 'loading' || view.dyingFor > 0);
      if (shown && !view.root.visible) resetAction(view, piece.id);
      view.root.visible = shown;
      if (shown) flushRise(view);
      // Its bench cell (with or without the arena's raised strip), or -1 on the board.
      const slot = piece.id !== frame.dragging && piece.benchSlot !== undefined
        ? piece.benchSlot ?? -1 : benchOf2d(frame, piece.x, piece.y);
      view.onBench = slot >= 0;
      if (slot >= 0 && benchSlots?.[slot]) view.target.copy(benchSlots[slot]!); else view.target.set(piece.x, 0, piece.y);
      if (!view.placed) { view.root.position.copy(view.target); view.placed = true; }
    }
    for (const [id, view] of pieces) if (!seen.has(id)) { loadReport.dropped(id); ltk?.stopUnit(id); removePiece(view); pieces.delete(id); }
    batch3?.frame(frame);
    if (models.cache && matchShown && !loadReport.began) loadReport.frame([...pieces].filter(([, view]) => !view.lease).map(([id]) => id),
      [...pieces.values()].filter(view => view.model.id && warmup?.warmed(view.model.id)).length);
    if (!frame.fighting) for (const view of pieces.values()) warmCast(view.definitionId);
    dancing = new Set(frame.fighting ? [] : frame.mechanics?.reunion ?? []);
    for (const [id, view] of pieces) setDance(view, id, dancing.has(id) && view.root.visible);
    tabletop.frame(frame); traitProps.frame(frame); syncMines(frame);
    portal.frame(frame, pieces, combatBegan, arrivalsEnabled());
  };
  const face = (sourceId: string, targetId: string | undefined) => {
    const source = pieces.get(sourceId);
    // Every attack or cast replaces the target: one on itself, on nobody or on a unit not drawn leaves none to follow.
    if (source) { source.facing = targetId && targetId !== sourceId && pieces.has(targetId) ? targetId : null; source.settled = true; }
  };
  const aimAtOnce = (sourceId: string, targetId: string | undefined) => {
    const source = pieces.get(sourceId), target = targetId ? pieces.get(targetId) : undefined;
    if (!source || !target || !CAST_AIMED_UNITS.has(source.definitionId) || !source.alive) return;
    const heading = headingToward({ x: source.root.position.x, z: source.root.position.z }, { x: target.root.position.x, z: target.root.position.z });
    if (heading !== null) { source.turn.set(heading); source.root.rotation.y = heading; }
  };
  const onEvents = (events: readonly DisplayCombatEvent[]) => {
    // A batch spanning many ticks is the replay catching up after dropped frames: only its last EFFECT_TICKS start effects
    // (the earlier ones would all burst in this one frame); casts and swings a second or more old start no action.
    const tickOf = (event: DisplayCombatEvent) => 'tick' in event && typeof event.tick === 'number' ? event.tick : null;
    let latest = -Infinity;
    for (const event of events) latest = Math.max(latest, tickOf(event) ?? -Infinity);
    // The shield is granted with the cast, but it shows as the rocket reaches the ally: launch, then the share of the
    // flight to the cast's target that the ally stands at (11-07 field: it lit a frame before the cast itself).
    const renataShieldDelay = (shield: DisplayCombatEvent, batch: readonly DisplayCombatEvent[], ally: { root: Object3D }) => {
      const casterId = renataShieldCaster(shield), caster = casterId ? pieces.get(casterId) : undefined;
      const cast = batch.find(event => event.type === 'cast' && event.sourceId === casterId) as { targetIds: readonly string[] } | undefined;
      const target = cast?.targetIds[0] !== undefined ? pieces.get(cast.targetIds[0]) : undefined;
      if (!caster || !target) return 0;
      const whole = caster.root.position.distanceTo(target.root.position);
      const share = whole > 0 ? Math.min(1, caster.root.position.distanceTo(ally.root.position) / whole) : 0;
      return RENATA_LAUNCH_DELAY + RENATA_FLIGHT_SECONDS * share;
    };
    batch2Vfx.begin(events);
    const landings = attackLandings(events);
    // Basic attacks that crit (CRIT_ATTACK_HIT), melee by their packet, ranged by their launch (attack-crits.ts).
    const crits = attackCritKeys(events);
    // A skill's direct damage that crits flashes the crit system on its target (CRIT_SKILL_HIT). Only CRIT_FLASH_MAX are out at
    // once, so the batch's crits go hardest first (then by target id), never by chance: a recording replays the same flashes.
    if (!reducedMotion()) {
      const skillCrits = events.flatMap(event => event.type === 'packetDamage' && event.critical && event.delivery === 'ability-direct' && event.hit
        && event.hpDamage + event.absorbed > 0 && (tickOf(event) ?? latest) > latest - EFFECT_TICKS ? [event] : [])
        .sort((a, b) => (b.hpDamage + b.absorbed) - (a.hpDamage + a.absorbed) || (a.targetId < b.targetId ? -1 : a.targetId > b.targetId ? 1 : 0));
      for (const event of skillCrits) {
        const owner = pieces.get(event.sourceId), struck = pieces.get(event.targetId);
        if (owner && struck?.alive) ltk?.play(owner.definitionId, event.sourceId, [event.targetId], 'passive', { skill: CRIT_SKILL_HIT.skill(owner.definitionId), critFlash: true });
      }
    }
    // A form ends with its systems (cue-overrides.ts TIMED_FORM_STOPS).
    const setForm = (form: { id: string; on: boolean }) => {
      const view = pieces.get(form.id); view?.mixer?.setTimedForm(form.on);
      if (!form.on && view) ltk?.stopSystems(form.id, TIMED_FORM_STOPS[view.definitionId] ?? []);
    };
    for (const form of timedForms.advance(latest)) setForm(form);
    // Rumble's casts of this batch (display only): his primary target and the units his cast struck, by cast tick.
    const rumbleCasts = new Map<string, { sourceId: string; primary?: string; struck: string[] }>();
    for (const planned of ltkEvents.batch(events)) {
      const { event } = planned;
      ltkTick = tickOf(event) ?? ltkTick;
      const currentEffect = (tickOf(event) ?? latest) > latest - EFFECT_TICKS;
      if (planned.stopCast) {
        ltk?.stopAction(planned.stopCast, 'cast');
        // Where the rules end the cast's effect its model's finish plays (CAST_FINISH; none for most units).
        pieces.get(planned.stopCast)?.state.finishCast();
      }
      if (planned.fadeCast) ltk?.fadeAction(planned.fadeCast, 'cast', SOFT_STOP_SECONDS);
      // A held status pose (Singed's shield while his damage reduction lasts) follows the same cast and status events.
      const pose = statusPoses.next(event);
      if (pose) pieces.get(pose.id)?.mixer?.setStatusPose(pose.on);
      const form = timedForms.next(event);
      if (form) setForm(form);
      if (currentEffect && !reducedMotion()) for (const fx of planned.extra) if (ltk) playBatch1Visual(ltk, ricochetScale(fx));
      // Observe old casts/landings as well; only particle playback uses this window.
      batch2Vfx.event(event, currentEffect);
      batch3?.event(event, currentEffect);
      // LeBlanc's chain: from her primary target (the first one her cast names) to each other enemy it binds (cue-overrides.ts
      // LEBLANC_CHAIN_FROM_PRIMARY); never from her, never to the primary itself.
      if (currentEffect && !reducedMotion() && event.type === 'cast' && event.completed !== false && pieces.get(event.sourceId)?.definitionId === 'leblanc') {
        const [primary, ...others] = [...new Set(event.targetIds)];
        if (primary && others.length) ltk?.play('leblanc', primary, others, 'passive');
      }
      const shieldTarget = currentEffect ? renataShieldTarget(event) : null;
      const recipient = shieldTarget ? pieces.get(shieldTarget) : undefined;
      // Renata's own E_Shield when it is ready; the procedural bubble otherwise.
      if (recipient?.alive && recipient.root.visible && !(!reducedMotion() && ltk?.play('renata', shieldTarget!, [shieldTarget!], 'passive', { delay: renataShieldDelay(event, events, recipient) }))) {
        const fx = takeShield(grid?.radius ?? 34, reducedMotion());
        recipient.root.add(fx.object); addReference(fx, 'critical');
      }
      // A replay catching up names old spawns too: only the current ones rise.
      if ((event.type === 'unitSpawned' || event.type === 'unitRevived') && currentEffect) rising.add(event.unitId);
      // Draven's axe flying back (CUE_EXTRA_SKILLS draven-return) goes where it is when the enemy it left or Draven dies; only
      // his returning axes have an enemy as their source or Draven as their target. Before stopUnit, which would fly it on.
      // A Draven who dies may also be the enemy another Draven's axe left: both of his sides stop.
      if (event.type === 'death') {
        if (pieces.get(event.unitId)?.definitionId === 'draven') ltk?.stopSystemsOn(event.unitId, [DRAVEN_AXE]);
        ltk?.stopSystems(event.unitId, [DRAVEN_AXE]);
      }
      if (event.type === 'death') { ltk?.stopUnit(event.unitId); vanderStrikes.death(event.unitId); }
      // Powder's monkey (powder-monkey.ts): sent, it swaps in from her hand when her cast clip hides the hand one and runs to
      // its cell by the arrival tick; arrived, it goes and her explosion plays on its cell.
      if (event.type === 'cast') {
        castAt.set(event.sourceId, clock);
        const caster = pieces.get(event.sourceId), hides = caster?.mixer?.castHides('Monkey');
        if (caster?.definitionId === 'powder' && hides !== undefined && currentEffect && !reducedMotion()) monkeys.prepare(event.sourceId, hides);
      }
      if (event.type === 'death') monkeys.drop(event.unitId);
      if (event.type === 'growth') tristana.growth(event.unitId, event.amountBps, event.totalBps);
      // Ekko's afterimages: the last strikes on the rules' damage beat, his cast wind-up after the cast (CAST_WINDUP_TICKS).
      if (event.type === 'cast' && event.completed !== false && event.targetIds.length && currentEffect && !reducedMotion() && pieces.get(event.sourceId)?.definitionId === 'ekko')
        afterimages.play(event.sourceId, event.targetIds, EKKO_STRIKE_SECONDS);
      // Rumble's missiles: the units his cast strikes on its tick, kept for the drops and row explosions played after the batch.
      if (currentEffect && !reducedMotion() && event.type === 'cast' && pieces.get(event.sourceId)?.definitionId === 'rumble')
        rumbleCasts.set(`${event.sourceId}|${event.tick}`, { sourceId: event.sourceId, primary: event.targetIds?.[0], struck: [] });
      if (event.type === 'packetDamage' && event.hit && (event as { delivery?: string }).delivery === 'ability-direct') {
        const cast = rumbleCasts.get(`${event.sourceId}|${event.tick}`);
        // One entry per damage packet: a unit struck by several missiles is listed once for each.
        if (cast) cast.struck.push(event.targetId);
      }
      // Malzahar's gate: its portal at each end of the line of cells his cast covers (CastReceipt.area, from one end to the
      // other), facing the other end (a one-cell line faces him). Display only; his hits stay with the cast's targets.
      if (event.type === 'cast' && event.area?.cells.length && grid && currentEffect && !reducedMotion() && pieces.get(event.sourceId)?.definitionId === 'malzahar') {
        const view = pieces.get(event.sourceId), caster = view?.root.position, board = grid;
        // At 3 stars the gate is drawn as waves on every row from both side edges instead (malzahar-waves.ts).
        if (view?.starLevel === 3 && caster) {
          const cell = hexCenter({ col: 1, row: 0 }, board).x - hexCenter({ col: 0, row: 0 }, board).x, row = cellAt(caster.x, caster.z, board).row;
          for (const wave of malzaharWaves(row, board.rows)) {
            const edge = hexCenter({ col: 0, row: wave.row }, board);
            for (const play of malzaharRowPlays(wave)) ltk?.play('malzahar', event.sourceId, [], 'cast', { ...play, board: [edge.x - MALZAHAR_WAVE.outside * cell, edge.y, edge.z] });
          }
        } else for (const end of gateEnds(event.area.cells)) {
          const at = hexCenter(end.cell, board), other = end.facing ? hexCenter(end.facing, board) : caster;
          ltk?.play('malzahar', event.sourceId, [], 'cast', { skill: 'malzahar-gate', board: [at.x, at.y, at.z], ...(other ? { boardFacing: [other.x, other.y, other.z] as const } : {}) });
        }
      }
      // Jayce's crystals (rules 11-21): each lands on its cell and stays there until the rules set it off, then explodes on
      // that cell. Each crystal plays as its own board source, so its stay ends with its own explosion (or as the next cast's
      // crystal of the same place lands); in catch-up the stay is still ended, nothing is started.
      if (event.type === 'jayceCrystal' && grid) {
        const at = hexCenter(event.cell, grid);
        jayceCrystals.crystal(event, [at.x, at.y, at.z], currentEffect && !reducedMotion());
      }
      if (event.type === 'death') jayceCrystals.death(event.unitId);
      // Warwick's claws swing (display only) where the rules strike with no attack of their own: his devour (beside a low
      // enemy, which he finishes; its claw marks played on the enemy alone before) and, while frenzied, his once-a-second
      // strike on the enemies next to him, when he is not already mid-swing or running (one swing a tick).
      if (event.type === 'devoured' && currentEffect) clawSwing(event.unitId, event.targetId, true);
      if (event.type === 'packetDamage' && currentEffect && (event as { delivery?: string }).delivery === 'ability-periodic'
        && (event as { sourceKind?: string }).sourceKind === 'ability') clawSwing(event.sourceId, event.targetId, false);
      if (event.type === 'abilityMarker' && grid) {
        const cell = hexCenter(event.cell, grid), owner = pieces.get(event.unitId);
        if (RULE_LEAPS.has(event.marker) && currentEffect && owner?.alive)
          { owner.leap = { from: owner.root.position.clone().setY(owner.target.y), to: new Vector3(cell.x, owner.target.y, cell.z), seconds: Math.max(0.05, (event.arrivalTick - event.tick) / 20), elapsed: 0 }; owner.settled = false; }
        if (event.marker === 'powder-monkey-sent' && currentEffect && !reducedMotion()) {
          const hides = owner?.mixer?.castHides('Monkey'), cast = castAt.get(event.unitId);
          const swapIn = hides !== undefined && cast !== undefined ? cast + hides - clock : 0;
          monkeys.send(event.unitId, cell, swapIn, (event.arrivalTick - event.tick) / 20); // 20 rule ticks a second
        }
        if (event.marker === 'powder-monkey-arrived') {
          // Her explosion faces back the way the monkey came (as it faced her when it played on each enemy hit).
          const arrived = monkeys.arrive(event.unitId), at = arrived?.at ?? cell;
          const from = arrived?.from ?? (owner?.alive ? owner.root.position : null);
          if (currentEffect && !reducedMotion()) ltk?.play('powder', event.unitId, [], 'passive', { skill: 'powder-arrive', board: [at.x, at.y, at.z], ...(from ? { boardFacing: [from.x, from.y, from.z] as const } : {}) });
        }
      }
      // Held up by another unit (the rules' display-only carryChanged: carried when the holder lifts it, let go on the hold's
      // last tick or when either dies). A death also ends every carry it is part of at once, below.
      if (event.type === 'carryChanged') {
        if (event.carried) startCarry(event.targetId, event.holderId); else endCarry(event.targetId);
        const holder = pieces.get(event.holderId);
        if (holder && CARRY_HOLDS[holder.definitionId]?.pose) { if (event.carried) holder.holdPose.lift(clock); else holder.holdPose.release(clock); }
      }
      if (event.type === 'death') for (const [id, view] of pieces) if (id === event.unitId || view.carryHolder === event.unitId) endCarry(id, true);
      // A rule's timed effect is over (display-only signal): end the visuals listed for it (cue-overrides.ts CUE_END_STOPS).
      // Before the animation gate: these events move no unit, so ANIMATION_EVENTS does not list them.
      if (event.type === 'abilityEffectEnded') ltk?.stopSystems(event.unitId, CUE_END_STOPS[event.effect] ?? []);
      // The rules' brace is over: Vander lets go of his brace pose (a stun's flinch, or his strike, already took over).
      if (event.type === 'abilityEffectEnded' && event.effect === 'vander-brace' && vanderStrikes.braceEnded(event.unitId)) {
        const view = pieces.get(event.unitId); if (view?.state.output.state === 'cast') view.state.interrupt();
      }
      if (event.type === 'abilityEffectEnded' && event.effect === LEBLANC_CHAIN_FROM_PRIMARY.effect)
        for (const id of event.targetIds ?? []) ltk?.stopSystems(id, [LEBLANC_CHAIN_FROM_PRIMARY.system]);
      // Rule events that already end a state: the visuals listed for them end with it (cue-overrides.ts CUE_RULE_STOPS).
      if (event.type === 'bloodFrenzyChanged' && !event.active) ltk?.stopSystems(event.unitId, CUE_RULE_STOPS.frenzyEnded.systems);
      if (event.type === 'shieldLayerChanged' && event.reason !== 'granted' && event.reason !== 'absorbed' && event.reason !== 'decayed')
        for (const [ability, systems] of Object.entries(CUE_RULE_STOPS.abilityShieldEnded.systems))
          if (event.key.includes(JSON.stringify(ability))) ltk?.stopSystems(event.targetId, systems);
      if (event.type === 'shieldLayerChanged' && event.reason !== 'granted' && event.reason !== 'absorbed' && event.reason !== 'decayed')
        for (const [ability, systems] of Object.entries(CUE_RULE_STOPS.abilityShieldEndedFade.systems))
          if (event.key.includes(JSON.stringify(ability))) ltk?.fadeSystems(event.targetId, systems, SHIELD_END_FADE_SECONDS);
      if (event.type === 'shieldLayerChanged' && event.reason !== 'granted' && event.reason !== 'absorbed' && event.reason !== 'decayed')
        for (const [ability, systems] of Object.entries(CUE_RULE_STOPS.abilityShieldEndedOnHolder.systems))
          if (event.key.includes(JSON.stringify(ability))) ltk?.stopSystemsOn(event.targetId, systems);
      if (event.type === 'shieldLayerChanged' && event.reason !== 'granted' && event.reason !== 'absorbed' && event.reason !== 'decayed')
        for (const [ability, systems] of Object.entries(CUE_RULE_STOPS.abilityShieldEndedOnSelf.systems))
          if (event.key.includes(JSON.stringify(ability))) ltk?.stopSystemsOnSelf(event.targetId, systems);
      if (event.type === 'statusChanged' && event.kind === 'shred' && event.reason !== 'applied' && event.reason !== 'refreshed')
        ltk?.stopSystemsOn(event.targetId, CUE_RULE_STOPS.shredEnded.systems);
      // Persistent layers that end with their rule's status or a later hit (cue-overrides.ts CUE_RULE_STOPS, sustain-stops.ts).
      for (const stop of sustainStops.next(event)) if (stop.by === 'source') ltk?.stopSystems(stop.id, stop.systems); else ltk?.stopSystemsOn(stop.id, stop.systems);
      if (!ANIMATION_EVENTS.has(event.type)) continue;
      // A forced move is no run: the moved unit hops along the slide and keeps its action (its stun stops that).
      if (event.type === 'movement' && DISPLACEMENT_REASONS.has((event as { reason?: string }).reason ?? '')) {
        const view = pieces.get(event.unitId);
        if (view) { cancelLunge(view); view.hop = 0; }
        continue;
      }
      // Observe even attacks covered by a cast's protected ending; the next visible swing needs their spacing.
      // The rules' wind-up (11-19): the swing starts on attackWindup; its attack event (the launch) only adds the shot.
      if (event.type === 'attackWindup') { windups.set(event.attackerId, event.launchTick); pieces.get(event.attackerId)?.attackCadence.observe(event.tick); }
      else if (event.type === 'attackWindupCancelled') {
        windups.delete(event.attackerId);
        if ((tickOf(event) ?? latest) > latest - EFFECT_TICKS) {
          ltk?.stopAction(event.attackerId, 'attack');
          // The rules called the swing off: the body stops it too (a swing held against flinches is no exception).
          const view = pieces.get(event.attackerId);
          if (view?.state.output.state === 'attack') view.state.interrupt();
        }
      }
      const launchOf = event.type === 'attack' ? attackLaunchOf(windups.get(event.attackerId), landings.has(attackKey(event.attackerId, event.tick)), event.tick) : undefined;
      const launch = !!launchOf?.launch;
      if (launch) windups.delete((event as { attackerId: string }).attackerId);
      if (event.type === 'attack' && (!launch || launchOf?.swing)) pieces.get(event.attackerId)?.attackCadence.observe(event.tick);
      else if (event.type === 'cast') pieces.get(event.sourceId)?.attackCadence.pause();
      else if (event.type === 'movement') pieces.get(event.unitId)?.attackCadence.pause();
      // A unit struck by an ability's direct hit flashes white (a basic attack's hit does not: its spark is the
      // attacker's effect; a periodic tick does not either, or a damage-over-time zone would strobe its victims).
      if (event.type === 'packetDamage' && currentEffect && event.hit && event.hpDamage + event.absorbed > 0 && !reducedMotion()
        && (event as { delivery?: string }).delivery !== 'ability-periodic'
        && ((event as { sourceKind?: string }).sourceKind === 'ability' || (event as { delivery?: string }).delivery === 'ability-direct')) {
        const struck = pieces.get(event.targetId); if (struck) strike(struck);
      }
      // Display events carry the replay field names UnitActionState reads; each state ignores other units' events.
      if (event.type === 'cast') {
        const source = pieces.get(event.sourceId); if (source) { source.castBranch = batch2Vfx.branch(event); source.castIndex = event.castIndex ?? 0; }
      }
      // An empowered attack plays its own clip where the model has one (EMPOWERED_ATTACK_SWING); any other its usual one. Its
      // downstroke lands on the rules' hit: its wind-up's launch tick (the rules wind up only these attacks of such a unit,
      // combat-s13 attackWindupTicks). An empowered attack seen without its wind-up has already dealt its damage: the mace
      // shows coming down at once.
      if (event.type === 'attackWindup' || event.type === 'attack' && (!launch || launchOf?.swing)) {
        const attacker = pieces.get(event.attackerId);
        const swing = attacker && Object.hasOwn(EMPOWERED_ATTACK_SWING, attacker.definitionId) ? EMPOWERED_ATTACK_SWING[attacker.definitionId]! : undefined;
        if (attacker) attacker.attackSwing = !swing ? undefined : event.type === 'attackWindup'
          ? { ...swing, hitSeconds: Math.max(0, event.launchTick - event.tick) / 20 } : planned.variant === 'empowered' ? { ...swing, hitSeconds: 0 } : undefined;
      }
      // Where the swing starting now shows its impact (attackProtected): a wind-up's launch tick; a swing on its attack event,
      // its shot's departure or hit in its effects (none left to protect when the shot leaves now).
      if (event.type === 'attackWindup' || event.type === 'attack' && (!launch || launchOf?.swing)) {
        const view = pieces.get(event.attackerId);
        if (view) view.attackImpact = event.type === 'attackWindup' ? Math.max(0, event.launchTick - event.tick) / 20
          : launch ? 0 : ltk?.attackImpactSeconds(view.definitionId, planned.variant);
      }
      // Vander's cast holds his brace; the attack that is his strike plays the strike clips instead of a swing (vander-brace.ts).
      if (event.type === 'cast' && pieces.get(event.sourceId)?.definitionId === 'vander') vanderStrikes.cast(event.sourceId);
      // His strike starts on its wind-up (or on the attack, with none seen) and lands on the launch: the strike clips start so
      // their impact frame comes on the rules' hit (vanderStrikeWait), and its hit effect plays on the launch.
      if (event.type === 'attackWindupCancelled') vanderStrikes.cancel(event.attackerId);
      const strikerId = event.type === 'attackWindup' || event.type === 'attack' ? event.attackerId : undefined;
      const vanderMove = event.type === 'attackWindup' ? (vanderStrikes.windup(event.attackerId) ? 'windup' as const : undefined)
        : event.type === 'attack' ? vanderStrikes.attack(event.attackerId) : undefined;
      const vanderStrike = vanderMove && vanderMove !== 'land' && strikerId !== undefined ? pieces.get(strikerId) : undefined;
      if (vanderStrike && !(tickOf(event) !== null && tickOf(event)! <= latest - ACTION_STALE_TICKS)) {
        const start = () => {
          if (!vanderStrike.alive || vanderStrike.disposed) return;
          vanderStrike.castBranch = VANDER_STRIKE_BRANCH;
          vanderStrike.state.consume({ type: 'cast', sourceId: strikerId! });
          vanderStrike.castBranch = undefined;
        };
        const sequence = vanderStrike.lease?.castSequence, clips = sequence ? [sequence.in, sequence.hold, ...(Array.isArray(sequence.main) ? [] : [sequence.main as string])].filter((c): c is string => !!c) : [];
        const hitSeconds = event.type === 'attackWindup' ? Math.max(0, event.launchTick - event.tick) * 0.05 : 0;
        const wait = clips.length ? vanderStrikeWait(hitSeconds, vanderStrike.mixer?.reachSeconds(clips, VANDER_STRIKE_BONE)) : 0;
        const fresh = (tickOf(event) ?? latest) > latest - EFFECT_TICKS;
        if (wait > 0 && fresh) { const owner = generation; queued.push({ at: clock + wait, generation: owner, run: start }); } else start();
      }
      const tick = tickOf(event), current = tick === null || tick > latest - EFFECT_TICKS;
      // A cast or a swing ACTION_STALE_TICKS or more before this batch's last tick (a view joining a combat already under way)
      // starts no action now: it began long ago, and starting it now held the unit in an old cast while its later swings went
      // undrawn. A batch of a few ticks (a slow frame, a watched board's buffer released at once) still starts every one.
      // Deaths, revivals and runs always count.
      const stale = tick !== null && tick <= latest - ACTION_STALE_TICKS && (event.type === 'cast' || event.type === 'attack' || event.type === 'attackWindup');
      if (vanderStrike) { /* his strike plays as a cast branch (above) */ }
      else if (!stale && event.type === 'attackWindup') { if (vanderMove !== 'windup') for (const view of pieces.values()) view.state.consume({ type: 'attack', attackerId: event.attackerId } as unknown as AnimationEvent); }
      else if (!stale && (!launch || launchOf?.swing)) for (const view of pieces.values()) view.state.consume(event as unknown as AnimationEvent);
      if (event.type === 'attackWindup') {
        face(event.attackerId, event.targetId);
        if (current && !pieces.get(event.attackerId)?.holdPose.active) playAction('attack', event.attackerId, event.targetId, [event.targetId],
          { variant: planned.variant, landing: windupLanding(event) });
      }
      if (event.type === 'attack') {
        const targets = planned.targets ?? [event.targetId];
        face(event.attackerId, targets[0]);
        // A holder holding someone up keeps its held pose (HolderPose); a backstop: the rules resolve no attack for Renni while
        // she holds (#737), and should one come it draws no swing.
        // Vander's strike: its hit plays with the strike clips (CUE_EXTRA_SKILLS vander-strike).
        if (current && (vanderMove === 'strike' || vanderMove === 'land') && !reducedMotion()) ltk?.play('vander', event.attackerId, [targets[0]], 'cast', { skill: 'vander-strike' });
        if (current && planned.fresh && !pieces.get(event.attackerId)?.holdPose.active) playAction('attack', event.attackerId, targets[0], targets,
          { variant: planned.variant, landing: attackEventLanding(landings.get(attackKey(event.attackerId, event.tick)), launch) }, crits.has(`${event.attackerId}>${targets[0]}@${event.tick}`));
      }
      else if (event.type === 'cast') {
        if (planned.skipCast) continue;
        face(event.sourceId, event.targetIds[0]);
        // A cast that fires on its own first tick faces its target at once (unit-facing.ts CAST_AIMED_UNITS).
        if (current) aimAtOnce(event.sourceId, event.targetIds[0]);
        if (current) { if (planned.fresh && !planned.noCastEffect) playAction('cast', event.sourceId, event.targetIds[0], event.targetIds, { variant: planned.variant, cast: event }); startLunge(event.sourceId, event.targetIds[0]); startLeap(event.sourceId, event.targetIds[0]); if (!reducedMotion()) startYank(event.sourceId, event.targetIds); }
        // A holder's cast is its lift: its hold pose runs from here until the rules let go (or no lift comes).
        const caster = pieces.get(event.sourceId);
        if (current && caster && CARRY_HOLDS[caster.definitionId]?.pose) caster.holdPose.cast(clock);
        // Vi holds her target up until her slam (rules: VI_SLAM_TICKS = GRAB_3D.viSlamTicks), where its damage and stun land.
        if (current && pieces.get(event.sourceId)?.definitionId === 'vi') { const held = pieces.get(event.targetIds[0]); if (held?.alive) held.control.grab(GRAB_3D.viSlamTicks / 20); }
        // Viktor's storm (viktor-storm.ts): its knock-ups fly lower, and its field goes up VIKTOR_FIELD_DELAY after the cast, held to
        // the latest end the rules give those knock-ups (its own length when none was read); the 3-star field comes off then.
        if (current && caster?.definitionId === 'viktor') {
          const stormer = event.sourceId, owner = generation;
          viktorStorms.cast(stormer, caster.starLevel, event.targetIds, clock);
          queued.push({ at: clock + VIKTOR_FIELD_DELAY, generation: owner, run: () => {
            const storm = viktorStorms.take(stormer, clock);
            if (!storm) return;
            batch2Vfx.viktorField(stormer, storm.star, storm.endsIn);
            if (storm.star >= 3 && storm.endsIn !== undefined) queued.push({ at: clock + storm.endsIn, generation: owner, run: () => batch2Vfx.endViktorField(stormer) });
          } });
        }
        // Jayce's cast works through his Hextech Forge (it shields or speeds the allies nearest it): the forge plays its
        // own cast clip. A dead one ignores it; the revive that follows in the same cast plays its spawn instead.
        const forgeId = `${event.sourceId}:g23-forge`, forge = pieces.get(forgeId);
        if (forge?.definitionId === 'g23-forge') forge.state.consume({ type: 'cast', sourceId: forgeId });
      } else if (event.type === 'movement' || event.type === 'death') {
        // A real step or death takes over from a lunge at once: the body is back on the root. A step also ends looking at the
        // target through the glide (settled): it looks where it walks again until its next swing or cast.
        const view = pieces.get((event as { unitId: string }).unitId); if (view) { cancelLunge(view); if (event.type === 'movement') view.settled = false; }
      }
    }
    // Rumble's missiles (CUE_EXTRA_SKILLS rumble-drop / rumble-strike, RUMBLE_MISSILE; fitted display, not original data): an
    // explosion on the ground of the struck cell of each damage packet, then of the nearest unstruck cells of his primary
    // target's row, up to his missile count, one after another from the end of the row nearest him, each after the first
    // preceded by its fall.
    for (const cast of rumbleCasts.values()) {
      const board = grid;
      if (!ltk || !board) break;
      const cellOf = (id: string | undefined) => { const at = id ? pieces.get(id)?.root.position : undefined; return at ? cellAt(at.x, at.z, board) : undefined; };
      const hits = cast.struck.map(cellOf).filter((c): c is NonNullable<typeof c> => !!c);
      const primary = cellOf(cast.primary) ?? hits[0], caster = pieces.get(cast.sourceId)?.root.position;
      if (!primary) continue;
      const cells = rowStrikeCells(hits, primary, board.columns).map(cell => ({ cell, at: hexCenter(cell, board) }));
      if (caster) cells.sort((a, b) => Math.abs(a.at.x - caster.x) - Math.abs(b.at.x - caster.x));
      cells.forEach(({ at }, k) => {
        const point = [at.x, at.y, at.z] as const, delay = k * RUMBLE_MISSILE.step;
        if (k > 0) ltk.play('rumble', cast.sourceId, [], 'cast', { skill: 'rumble-drop', board: point, delay: Math.max(0, delay - RUMBLE_MISSILE.fall) });
        ltk.play('rumble', cast.sourceId, [], 'cast', { skill: 'rumble-strike', board: point, ...(delay > 0 ? { delay } : {}) });
      });
    }
    // Each mixer takes the batch's final action once (it starts only a changed one; nothing ran in between).
    for (const [id, view] of pieces) if (view.dance !== 'clip') view.mixer?.apply(actionOf(id, view, view.state.output));
  };
  // Hover cards and combat floats: the drawn piece's fitted body bounds projected to CSS pixels, asked
  // once per 2D frame; a skinned body's bounds are its cached bind-pose box, so anchors stay still while it animates.
  const screenBox = (id: string): BoardScreenBox | undefined => {
    const root = scout.active ? scout.inspectRoot(id) : pieces.get(id)?.root;
    return root ? projectedBox(root, camera, viewport()) : undefined;
  };
  // Combat floats keep clear of every overhead bar: its drawn bar sprites (the plain bar or the tier bar), camera-facing.
  const barBox = (id: string): BoardScreenBox | undefined => {
    const overhead = scout.active ? undefined : pieces.get(id)?.overhead.object;
    if (!overhead?.visible) return;
    const sprites = ['render3d-overhead-bar', 'render3d-overhead-tier'].map(name => overhead.getObjectByName(name)).filter((o): o is Sprite => !!o && (o as Sprite).isSprite);
    return spritesScreenBox(sprites, camera, viewport());
  };
  // The carousel replaces the board view: a board press or drag in progress is let go first.
  let carouselOngoing = false;
  const onCarousel = (view: Parameters<typeof stage.show>[0], active = view !== null) => {
    if (view) portal.cancel();
    carouselOngoing = active;
    tabletop.away(scout.active || active, active);
    scout.away(active);
    if (view && !stage.active) {
      starUps.clear();
      if (dragging) feed?.controls()?.dragCancel();
      feed?.controls()?.hover(null); feed?.controls()?.look?.(null); endDrag();
    }
    if (!view && stage.active) { feed?.carouselControls?.()?.hover(null); canvas.style.cursor = ''; }
    if (!!view !== stage.active) clearDescription();
    stage.show(view, active);
  };
  // Scouting replaces my board the same way: let go of a press or drag first.
  const onScout = (view: Parameters<typeof scout.show>[0]) => {
    if (view) portal.cancel();
    if (view && !visiting()) {
      starUps.clear();
      if (dragging) feed?.controls()?.dragCancel();
      feed?.controls()?.hover(null); feed?.controls()?.look?.(null); endDrag(); canvas.style.cursor = '';
    }
    // Another battle on the board (a watched seat's, or mine again): nothing queued or playing belongs to it.
    const watched = view?.watching ? view.seatId : null;
    if (watched !== (scoutView?.watching ? scoutView.seatId : null)) {
      clearEffects(); for (const [id, piece] of pieces) resetAction(piece, id);
      joined = true; rising.clear();
    }
    // Watching its battle: that battle is on my board (the frames carry it), so no static build is drawn over it.
    if (view?.seatId !== scoutView?.seatId || view?.watching !== scoutView?.watching) clearDescription();
    scoutView = view; scout.show(view?.watching ? null : view, lastFrame);
    showingOwnBoard = !view;
    if (lastFrame) buildBoard(lastFrame);
    // My legend goes along to a drawn build: it leaves my board (no walk, no orb claims) and comes back to its own spot.
    tabletop.away(scout.active || carouselOngoing, carouselOngoing);
    if (lastFrame) syncMines(lastFrame);
  };
  const syncMines = (frame: BoardFrame) => goldMines?.frame(minesFrameFor(frame, scoutView), !!arena?.ready, scoutView?.seatId ?? null);
  /** On another seat's board, its build drawn or its battle playing: the board takes no input. */
  const visiting = () => scout.active || scoutView?.watching === true;
  const onLegendWalk = (walk: BoardLegendWalk) => { if (walk.scene === 'carousel') stage.walk(walk); else tabletop.walk(walk); };
  /** My legend runs onto my orb, which it claims on arrival (TFT: no click opens an orb); false when it cannot go there now. */
  const walkToOrb = (orbId: string): boolean => {
    if (stage.active || visiting()) return false;
    const walk = tabletop.walkTo({ x: 0, y: 0 }, orbId);
    if (walk) legend()?.walk({ scene: 'board', ...walk });
    return walk !== null;
  };
  const unsubscribe = feed?.subscribe({ frame: onFrame, events: onEvents,
    merges: merges => { if (!visiting() && !stage.active) starUps.play(merges); },
    carousel: onCarousel, scout: onScout, legendWalk: onLegendWalk,
    playerDamage: hit => { if (!visiting() && !reducedMotion()) tabletop.damage(hit); }, playerSaved: event => {
    if (event.source !== 'mel' && !visiting()) tabletop.saved();
    if (event.source !== 'mel' || visiting() || stage.active || !lastFrame) return;
    saveBurst?.dispose(); saveBurst = null;
    saveExpires = performance.now() + 2000; saveGoldLeft = .65;
    if (batch2Vfx.save(event.battleId)) return;
    const f = lastFrame, spanX = Math.sqrt(3) * f.hexRadius * f.columns, spanZ = f.hexRadius * 1.5 * (f.rows - 1);
    saveBurst = createReferenceBurst('mel', Math.hypot(spanX, spanZ) * .55, reducedMotion());
    saveBurst.object.position.set(f.origin.x + (spanX - Math.sqrt(3) * f.hexRadius) / 2, 0, f.origin.y + spanZ / 2);
    scene.add(saveBurst.object); saveExpires = performance.now() + 2000; saveGoldLeft = .65;
  }, walkToOrb,
    unitAt: client => {
      if (stage.active) return;
      if (!scout.active) return pickUnit(client, true) ?? undefined;
      const target = scout.descriptionAt(client, camera, viewport())?.target;
      return target?.kind === 'unit' ? target.id : undefined;
    }, screenBox: id => !stage.active ? screenBox(id) : undefined, barBox: id => !stage.active ? barBox(id) : undefined }) ?? (() => {});

  // Pointer → BoardControls. A press on my unit selects it; moving past the threshold drags it through BoardScene,
  // which moves the 2D token (this piece follows it via the frame) and answers where a release would land.
  const canvas = renderer.domElement;
  const marker = new Mesh(own(new RingGeometry(26, 33, 6, 1, Math.PI / 2)), own(new MeshStandardMaterial({ color: DROP_COLOR.allowed,
    emissive: DROP_COLOR.allowed, emissiveIntensity: 0.6, transparent: true, opacity: 0.85 })));
  marker.rotation.x = -Math.PI / 2; marker.position.y = 1; marker.visible = false;
  scene.add(marker);
  const groundPlane = new Plane(new Vector3(0, 1, 0), 0), ray = new Raycaster();
  let grid: HexGrid | null = null;
  let press: { id: string; pointerId: number; x: number; y: number } | null = null, dragging: string | null = null;
  const viewport = () => { const rect = canvas.getBoundingClientRect(); return { left: rect.left, top: rect.top, width: rect.width, height: rect.height }; };
  /**
   * The drawn piece under a point: my units for board gestures, any team for item drops (BoardScene judges the target).
   * Each piece is a hit volume, as in TFT: a capsule (PICK_RADIUS of a hex) around its upright axis from the floor to
   * its star row. Where volumes overlap the piece whose axis is drawn closest to the pointer wins, not the
   * nearest surface: a short unit in the cell in front no longer takes an item aimed at the body behind it.
   * Not the model's triangles: a skinned ray test transforms every vertex by its bones on each pointer move (15–35 ms
   * with 13 units, 2026-10-21) and only counts the model's own pixels, so gaps between limbs, the cell under the feet,
   * the star row and a body whose cached bounds went stale after it moved could not be clicked.
   */
  const pickUnit = (client: { x: number; y: number }, anyTeam: boolean): string | null => {
    const area = viewport();
    if (!grid || area.width <= 0 || area.height <= 0) return null;
    const x = (client.x - area.left) / area.width, y = (client.y - area.top) / area.height;
    if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return null;
    camera.updateMatrixWorld();
    ray.setFromCamera(new Vector2(x * 2 - 1, 1 - y * 2), camera);
    const radius = (grid.radius ?? 36) * PICK_RADIUS;
    // The capsule decides what is under the pointer; among those, the closest axis on screen wins (in world units a
    // piece farther from the camera would win a perspective tie it loses on screen).
    let best: string | null = null, bestDistance = Infinity;
    for (const [unitId, view] of pieces) {
      if (!view.alive || !view.root.visible || (!anyTeam && view.team !== 'player')) continue;
      if (axisDistance(ray.ray.origin, ray.ray.direction, view.root.position, view.starHeight) > radius) continue;
      const distance = screenAxisDistance(client, area, view.root.position, view.starHeight);
      if (distance < bestDistance) { best = unitId; bestDistance = distance; }
    }
    return best;
  };
  const axisFoot = new Vector3(), axisHead = new Vector3();
  /** CSS-pixel distance from a point to a piece's axis as drawn (both ends projected). */
  const screenAxisDistance = (client: { x: number; y: number }, area: { left: number; top: number; width: number; height: number },
    base: Vector3, height: number): number => {
    const toScreen = (point: Vector3) => ({ x: area.left + (point.x + 1) / 2 * area.width, y: area.top + (1 - point.y) / 2 * area.height });
    const a = toScreen(axisFoot.copy(base).project(camera)), b = toScreen(axisHead.copy(base).setY(base.y + height).project(camera));
    const dx = b.x - a.x, dy = b.y - a.y, length = dx * dx + dy * dy;
    const t = length > 0 ? Math.min(1, Math.max(0, ((client.x - a.x) * dx + (client.y - a.y) * dy) / length)) : 0;
    return Math.hypot(client.x - (a.x + dx * t), client.y - (a.y + dy * t));
  };
  const unitAt = (event: PointerEvent) => pickUnit({ x: event.clientX, y: event.clientY }, false);
  const boardPoint = (event: PointerEvent): { x: number; y: number } | null => {
    const area = viewport();
    if (area.width <= 0 || area.height <= 0) return null;
    ray.setFromCamera(new Vector2((event.clientX - area.left) / area.width * 2 - 1, 1 - (event.clientY - area.top) / area.height * 2), camera);
    const point = ray.ray.intersectPlane(groundPlane, new Vector3());
    return point ? { x: point.x, y: point.z } : null;
  };
  /** The drag point as BoardScene reads it (move preview and release alike): over an arena bench cell, its 2D slot. */
  const dragPoint = (event: PointerEvent): { x: number; y: number } | null => {
    const point = boardPoint(event);
    const slot = point ? arenaBenchAtRay() : -1, bench = slot >= 0 ? lastFrame?.bench[slot] : undefined;
    return bench ? { x: bench.x, y: bench.y } : point;
  };
  const showHint = (hint: BoardDropHint) => {
    marker.visible = !!hint.target;
    if (!hint.target) return;
    const slot = hint.target.kind === 'bench' && benchSlots && lastFrame ? benchOf2d(lastFrame, hint.target.x, hint.target.y) : -1;
    if (slot >= 0 && benchSlots?.[slot]) marker.position.copy(benchSlots[slot]!).setY(benchSlots[slot]!.y + 1);
    else marker.position.set(hint.target.x, 1, hint.target.y);
    const color = hint.allowed ? DROP_COLOR.allowed : DROP_COLOR.refused;
    const material = marker.material as MeshStandardMaterial;
    material.color.set(color); material.emissive.set(color);
  };
  const endDrag = () => {
    if (press && canvas.hasPointerCapture(press.pointerId)) canvas.releasePointerCapture(press.pointerId);
    dragging = null; press = null; marker.visible = false; canvas.style.cursor = '';
  };
  let hoverPoint: { x: number; y: number } | null = null, descriptionKey = '', lastLook = 0;
  let touchLook: { event: PointerEvent; started: number; shown: boolean } | null = null;
  const describeAt = (client: { x: number; y: number }) => {
    if (stage.active) return stage.descriptionAt(client, viewport());
    if (scout.active) return scout.descriptionAt(client, camera, viewport());
    if (!visiting()) {
      for (const [id, piece] of pieces) {
        if (!piece.root.visible || piece.team !== 'player') continue;
        const hit = piece.overhead.itemAt(client, camera, viewport());
        const item = hit && lastFrame?.pieces.find(unit => unit.id === id)?.items?.[hit.index];
        if (hit && item) return { target: { kind: 'item', id: item.id } as BoardDescription, box: hit.box };
      }
      const orb = tabletop.orbAt(client, viewport()), box = orb ? tabletop.orbBox(orb, viewport()) : undefined;
      if (orb && box) return { target: { kind: 'orb', id: orb } as BoardDescription, box };
    }
    if (!visiting()) return;
    const id = pickUnit(client, true), box = id ? screenBox(id) : undefined;
    if (id && box) return { target: { kind: 'unit', id } as BoardDescription, box };
  };
  const showDescription = (client: { x: number; y: number } | null) => {
    lighting.hover(client && !stage.active && !visiting() ? pieces.get(pickUnit(client, true) ?? '') ?? null : null);
    const hit = client ? describeAt(client) : undefined, key = JSON.stringify(hit ?? null);
    if (descriptionKey === key) return;
    descriptionKey = key;
    feed?.controls()?.describe?.(hit?.target ?? null, hit?.box);
  };
  const clearDescription = () => { hoverPoint = null; touchLook = null; showDescription(null); };
  const onPointerDown = (event: PointerEvent) => {
    clearSelection();
    if (event.pointerType === 'touch' && event.button === 0 && (stage.active || visiting() || ['orb', 'item'].includes(describeAt({ x: event.clientX, y: event.clientY })?.target.kind ?? ''))) {
      clearDescription();
      touchLook = { event, started: performance.now(), shown: false };
      canvas.setPointerCapture?.(event.pointerId);
      event.preventDefault(); return;
    }
    if (stage.active) {
      if (event.button !== 0 && event.button !== 2) return;
      // Both buttons walk to the clicked ground point, even over a unit. The room alone picks on contact.
      const client = { x: event.clientX, y: event.clientY };
      const to = stage.walkTo(client, viewport());
      if (to) { event.preventDefault(); legend()?.walk({ scene: 'carousel', to }); }
      return;
    }
    // While scouting the board is the other seat's: only a right click, which walks my visiting legend there.
    // Watching its battle takes no input at all.
    if (visiting()) {
      if (scout.active && !carouselOngoing && event.button === 2) { const point = boardPoint(event); if (point && scout.walkVisitor(point)) event.preventDefault(); }
      return;
    }
    // Right click: my legend walks there (onto my orb when it is under the pointer, which it then claims).
    if (event.button === 2) {
      const point = boardPoint(event);
      const walk = point && tabletop.walkTo(point, tabletop.orbAt({ x: event.clientX, y: event.clientY }, viewport()));
      if (walk) { event.preventDefault(); legend()?.walk({ scene: 'board', ...walk }); }
      return;
    }
    if (event.button !== 0 || press) return;
    // My orb: my legend runs onto it and claims it there, as walking over it does.
    const orb = tabletop.orbAt({ x: event.clientX, y: event.clientY }, viewport());
    if (orb) { if (walkToOrb(orb)) event.preventDefault(); return; }
    const id = unitAt(event);
    if (!id) return;
    press = { id, pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
    event.preventDefault();
  };
  const onPointerMove = (event: PointerEvent) => {
    if (touchLook) {
      if (event.pointerId === touchLook.event.pointerId && Math.hypot(event.clientX - touchLook.event.clientX, event.clientY - touchLook.event.clientY) >= DRAG_THRESHOLD) clearDescription();
      return;
    }
    if (event.pointerType !== 'touch' && !press) { descriptionKey = ''; hoverPoint = { x: event.clientX, y: event.clientY }; showDescription(hoverPoint); }
    if (stage.active) {
      const hit = stage.slotAt({ x: event.clientX, y: event.clientY }, viewport()), slot = hit?.slot ?? null;
      stage.hover(slot); feed?.carouselControls?.()?.hover(slot);
      canvas.style.cursor = hit?.takable ? 'pointer' : '';
      return;
    }
    if (visiting()) return;
    const controls = feed?.controls();
    if (!press || event.pointerId !== press.pointerId) {
      if (press) return;
      const id = unitAt(event);
      controls?.hover(id); controls?.look?.(id ?? pickUnit({ x: event.clientX, y: event.clientY }, true));
      canvas.style.cursor = id ? 'grab' : tabletop.orbAt({ x: event.clientX, y: event.clientY }, viewport()) ? 'pointer' : '';
      return;
    }
    // A mouse that moves with no button held lost its release (synthetic input, a missed pointerup): end the press as a
    // cancel instead of leaving the drag and its sell hint stuck until the next click.
    if (event.pointerType === 'mouse' && event.buttons === 0) { onPointerCancel(event); return; }
    if (!dragging && Math.hypot(event.clientX - press.x, event.clientY - press.y) < DRAG_THRESHOLD) return;
    if (!dragging) {
      if (!controls?.dragStart(press.id)) { endDrag(); return; }
      clearDescription(); dragging = press.id; canvas.style.cursor = 'grabbing';
    }
    const target = dragPoint(event);
    if (target && controls) showHint(controls.dragMove(target));
  };
  const onPointerUp = (event: PointerEvent) => {
    if (touchLook?.event.pointerId === event.pointerId) {
      const touch = touchLook; touchLook = null;
      if (!touch.shown && performance.now() - touch.started >= 450) touch.shown = true;
      if (touch.shown || visiting() || describeAt({ x: event.clientX, y: event.clientY })?.target.kind === 'item') {
        hoverPoint = { x: event.clientX, y: event.clientY }; showDescription(hoverPoint);
        hoverPoint = null; // Touch has no continuing hover: keep this card until the next gesture.
      } else onPointerDown({ button: touch.event.button, pointerType: 'mouse', pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, preventDefault: () => event.preventDefault() } as PointerEvent);
      canvas.releasePointerCapture?.(event.pointerId); return;
    }
    if (!press || event.pointerId !== press.pointerId) return;
    const controls = feed?.controls();
    if (dragging) controls?.dragEnd(dragPoint(event), { x: event.clientX, y: event.clientY });
    else controls?.select(press.id);
    endDrag();
  };
  const onPointerCancel = (event: PointerEvent) => {
    if (touchLook?.event.pointerId === event.pointerId) { clearDescription(); return; }
    if (!press || event.pointerId !== press.pointerId) return;
    clearDescription();
    if (dragging) feed?.controls()?.dragCancel();
    endDrag();
  };
  const onPointerLeave = (event: PointerEvent) => {
    if (event.pointerType === 'touch' && !touchLook) return;
    clearDescription();
    if (stage.active) { stage.hover(null); feed?.carouselControls?.()?.hover(null); canvas.style.cursor = ''; return; }
    if (!press) { feed?.controls()?.hover(null); feed?.controls()?.look?.(null); canvas.style.cursor = ''; }
  };
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);
  canvas.addEventListener('lostpointercapture', onPointerCancel);
  canvas.addEventListener('pointerleave', onPointerLeave);
  // A right click walks my legend (board and carousel), and as in TFT it opens no browser menu over the game (the 3D
  // view and the panels on it) while the 3D view is up. Links and text fields keep theirs; the page outside the game
  // root is untouched. Selected text does not: a stray double-click on a HUD name used to leave a selection that no
  // board click cleared, and every later right-click then opened the browser menu until a reload.
  const editable = 'a[href], input, textarea, select, [contenteditable="true"]';
  const onContextMenu = (event: Event) => {
    const target = event.target as Element | null;
    if (target?.closest?.(editable)) return;
    event.preventDefault();
  };
  // Nor does the browser drag text or images out of the game: a native drag takes the mouse until the button is let go.
  const onDragStart = (event: Event) => {
    const target = event.target as Element | null;
    if (target?.closest?.('input, textarea, [contenteditable="true"]')) return;
    event.preventDefault();
  };
  // Pressing on the board lets go of any text selection on the page (a canvas press does not clear it by itself).
  const clearSelection = () => {
    const selection = typeof getSelection === 'function' ? getSelection() : null;
    if (selection && !selection.isCollapsed && selection.toString()) selection.removeAllRanges?.();
  };
  // The game root (#app: panels, shop, sidebars) and the canvas itself, which online moves out of it onto <body>.
  const app = typeof document === 'undefined' ? null : document.getElementById('app');
  const menuRoots: EventTarget[] = app ? [app, canvas] : [canvas];
  const legend = () => feed?.legendControls?.() ?? null;
  for (const root of menuRoots) { root.addEventListener('contextmenu', onContextMenu); root.addEventListener('dragstart', onDragStart); }

  let width = 0, height = 0, frameId = 0, last = performance.now();
  // Online the layer fills the window behind the panels (style.css L12), so it moves from #board-root to <body>: inside
  // #board-frame's size container a fixed layer would stay clipped to the frame. The board keeps #board-root's box: both
  // cameras are framed for that box and offset so it lands where the box is, the rest of the window showing more scene.
  // Offline the layer stays in the board and there is no offset.
  const board = host.parentElement;
  const page = typeof document === 'undefined' ? null : document.body;
  let boxKey = '';
  const readBox = () => board?.getBoundingClientRect?.() ?? null;
  const frameBox = () => {
    const view = canvas.getBoundingClientRect?.(), box = readBox();
    boxKey = box ? `${box.left},${box.top},${box.width},${box.height}` : '';
    if (!view) return null;
    if (!box || box.width <= 0 || box.height <= 0 || (Math.abs(box.left - view.left) < 1 && Math.abs(box.top - view.top) < 1
      && Math.abs(box.width - view.width) < 1 && Math.abs(box.height - view.height) < 1)) return null;
    return { width: box.width, height: box.height, x: view.left - box.left, y: view.top - box.top };
  };
  const resize = (w: number, h: number) => {
    if (w <= 0 || h <= 0) return;
    width = w; height = h;
    renderer.setSize(w, h, false);
    lighting.resize(w, h);
    const box = frameBox();
    camera.aspect = box ? box.width / box.height : w / h;
    if (box) camera.setViewOffset(box.width, box.height, box.x, box.y, w, h); else camera.clearViewOffset();
    frameCamera(); stage.resize(camera.aspect);
    if (box) stage.camera.setViewOffset(box.width, box.height, box.x, box.y, w, h); else stage.camera.clearViewOffset();
  };
  // Once a frame: the online page may mark itself after the mount, and the box moves without the layer resizing (the
  // left panel folding, a resized column, a scrolled page). One rect read; reframed only when it changed.
  const followBox = () => {
    if (page?.hasAttribute?.('data-online') && board && host.parentElement === board) page.append(host);
    const box = readBox();
    if (width > 0 && (box ? `${box.left},${box.top},${box.width},${box.height}` : '') !== boxKey) resize(width, height);
  };
  // TFT's FPS readout in the top-right corner, refreshed once a second.
  const fpsLabel = typeof document === 'undefined' ? null : document.createElement('span');
  if (fpsLabel) { fpsLabel.className = 'render3d-fps'; fpsLabel.dataset.debug = 'render3d-fps'; host.append(fpsLabel); }
  // The 画质 button sits in the online top bar beside 音效, else in the 3D layer's bar beside 切回 2D (render-quality.ts).
  const qualityButton = typeof document === 'undefined' ? null : document.createElement('button');
  const syncQualityButton = () => { if (qualityButton) { qualityButton.textContent = renderQuality.label(); qualityButton.title = renderQuality.title(); } };
  if (qualityButton) {
    qualityButton.type = 'button'; qualityButton.className = 'render3d-quality-toggle'; qualityButton.dataset.debug = 'render3d-quality';
    qualityButton.addEventListener?.('click', () => { renderQuality.cycle(performance.now()); applyQuality(); syncQualityButton(); });
    syncQualityButton();
  }
  const placeQualityButton = () => { if (qualityButton) placeQuality(qualityButton, host, typeof document === 'undefined' ? null : document); };
  placeQualityButton();
  let fpsFrames = 0, fpsSince = 0;
  // Unused models, effect resources and KTX2 workers are let go (model-memory.ts, effect-library.ts, asset-reader.ts),
  // looked at every few seconds and never during a combat, whose effects come and go too quickly to tell idle.
  let sweptAt = 0;
  const SWEEP_MS = 5000;
  // Pieces the board camera cannot see this frame: their skeletons are not posed (the mixer holds the time and catches
  // up when they are seen again). Hidden, off the view, or the board not drawn at all (carousel, scouting).
  const frustum = new Frustum(), viewMatrix = new Matrix4(), bounds = new Sphere();
  const seen = (view: PieceView): boolean => {
    if (!view.root.visible || stage.active || scout.active) return false;
    view.root.getWorldPosition(bounds.center).setY(bounds.center.y + MODEL_HEIGHT / 2);
    bounds.radius = MODEL_HEIGHT;
    return frustum.intersectsSphere(bounds);
  };
  const tick = (now: number) => {
    frameId = requestAnimationFrame(tick);
    if (++fpsFrames && now - fpsSince >= 1000) {
      if (fpsSince) {
        const fps = fpsFrames * 1000 / (now - fpsSince);
        if (fpsLabel) fpsLabel.textContent = `FPS: ${Math.round(fps)}`;
        if (renderQuality.reading(fps, now - fpsSince, now)) { applyQuality(); syncQualityButton(); }
        placeQualityButton();
      }
      fpsFrames = 0; fpsSince = now;
    }
    followMatch();
    if (!fighting && now - sweptAt >= SWEEP_MS) { sweptAt = now; retention?.sweep(); effects?.sweep(); models.reader?.trim?.(); }
    const seconds = Math.min(Math.max((now - last) / 1000, 0), 0.25);
    last = now;
    // The drag grid: on while my piece is dragged (either input), fading out after the drop.
    const nextDragAlpha = dragGridAlpha(dragAlpha, showingOwnBoard && !!(dragging || lastFrame?.dragging), seconds);
    if (nextDragAlpha !== dragAlpha || dragAlpha > 0) { dragAlpha = nextDragAlpha; showDragGrid(); }
    portal.advance(seconds, arrivalsEnabled());
    if (!matchShown) starUps.clear();
    starUps.update(seconds);
    const follow = 1 - Math.exp(-seconds / FOLLOW_SECONDS);
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(viewMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const [id, view] of pieces) {
      if (id === dragging || id === lastFrame?.dragging) view.root.position.copy(view.target).setY(view.target.y + DRAG_LIFT); // follows the pointer exactly
      else {
        view.root.position.y = view.target.y; // the floor it stands on: 0, or an arena bench cell's own height
        const step = view.target.clone().sub(view.root.position), aim = view.facing ? pieces.get(view.facing) : undefined;
        // A board point it is told to look at (facePoint), from its start until its time runs out, then it turns back to its target.
        if (view.facePoint && view.facePoint.until <= clock) view.facePoint = null;
        const looking = view.facePoint && view.facePoint.from <= clock ? view.facePoint : null;
        const target = looking ? { x: looking.x, z: looking.z }
          : aim?.alive && aim.root.visible ? { x: aim.root.position.x, z: aim.root.position.z } : null;
        view.root.rotation.y = view.turn.update(desiredHeading({ team: view.team,
          alive: view.alive, fighting: !!fighting, onBench: view.onBench, position: { x: view.root.position.x, z: view.root.position.z },
          destination: { x: view.target.x, z: view.target.z }, target, settled: view.settled }), seconds, looking?.turnSeconds);
        if (view.leap) {
          // A rule-timed leap: along the line to the landing cell on one arc, landing on the rules' landing tick; then held
          // there until the token (the 2D tween after the landing's movement) gets there, so it never glides back.
          const leap = view.leap, t = Math.min(1, (leap.elapsed += seconds) / leap.seconds);
          view.root.position.lerpVectors(leap.from, leap.to, t);
          view.root.position.y += Math.sin(Math.PI * t) * (view.starHeight - STAR_GAP) * RULE_LEAP.liftShare;
          if (t >= 1 && (view.target.distanceTo(leap.to) < 1 || leap.elapsed >= leap.seconds + RULE_LEAP.holdSeconds || !view.alive)) view.leap = null;
        } else view.root.position.addScaledVector(step, follow);
        if (view.alive && id === lastFrame?.selectedId) view.root.position.y += SELECT_LIFT;
        // Hop: two bounces a second, each dancer a little out of step with the next.
        if (view.dance === 'hop') view.root.position.y += Math.abs(Math.sin(now / 1000 * Math.PI * 2 + view.root.position.x / 40)) * MODEL_HEIGHT * 0.14;
      }
      portal.apply(id);
      lighting.update(view, view.starHeight - STAR_GAP); // the contact shadow follows the drawn body
      if (view.lunge) { const offset = view.lunge.update(seconds); if (offset) setLungeOffset(view, offset.x, offset.z); else cancelLunge(view); }
      // Jayce's leap: on his hex again at once when he dies, is controlled or his cast gives way to anything else.
      if (view.jayceLeap) {
        const output = view.state.output;
        const step = view.alive && !view.control.control && output.state === 'cast' && output.revision === view.jayceLeap.revision ? view.jayceLeap.update(seconds) : null;
        if (step) { setLeapOffset(view, step.x, step.z); setLeapGhost(view, step.ghosted); } else cancelLeap(view);
      }
      // Held up by another piece: it follows the holder's grip, and drops back at once if either of them dies.
      let carryLift = 0, carryX = 0, carryZ = 0;
      if (view.carry.active || view.carryApplied.x || view.carryApplied.z) {
        const holder = view.carryHolder ? pieces.get(view.carryHolder) : undefined;
        // Held, or on its way down while its holder slams: it follows the grip (a falling body without a living holder drops straight).
        const toward = view.carry.active && view.alive && holder?.alive ? gripOffset(view, holder) : null;
        const carried = view.carry.update(seconds, toward);
        carryX = carried.x; carryZ = carried.z; carryLift = carried.y;
        setCarryOffset(view, carryX, carryZ);
        if (!view.carry.active) view.carryHolder = null;
      }
      // Knock-up: the body (and its stars, bars and star ring below) rises by a share of its drawn height.
      const height = view.starHeight - STAR_GAP;
      let lift = view.control.active || view.liftOffset ? view.control.update(seconds) * height * CONTROL_3D.liftShare : 0;
      lift = Math.max(lift, carryLift);
      releaseControl(view);
      // A body hung upside down turns over as it rises (about its feet, which carryRise put above the grip).
      const flip = view.carryHolder && CARRY_HOLDS[pieces.get(view.carryHolder)?.definitionId ?? '']?.upsideDown ? view.carry.progress * Math.PI : 0;
      if (view.leanOffset || view.control.lean || flip) setLean(view, Math.max(view.control.lean, flip));
      if (view.hop !== null) {
        view.hop += seconds;
        if (view.hop >= DISPLACEMENT_HOP.seconds) view.hop = null;
        else lift = Math.max(lift, displacementHop(view.hop) * height * DISPLACEMENT_HOP.liftShare);
      }
      if (lift !== view.liftOffset) setLiftOffset(view, lift);
      if (typeof view.dyingFor === 'number' && view.dyingFor > 0 && (view.dyingFor = Math.max(0, view.dyingFor - seconds)) === 0) view.root.visible = false;
      const output = view.state.update(seconds);
      if (view.mixer) {
        // Held time catches up only the action it was held for, on the same mixer: a new action starts from its own start.
        const kept = held.get(view), same = !!kept && kept.mixer === view.mixer && kept.revision === output.revision;
        // Controlled: the clip runs slow (a dazed sway rather than a frozen statue or a full idle).
        const pace = view.control.control ? CONTROL_3D.clipTimeScale : 1;
        // A cast's impact hold: the pose stays put and the held time is skipped, not caught up. Not for a cast drawn as a
        // timeline (CastTimeline: Jayce's leap), whose stages are placed on the cast's own clock and on rule ticks.
        const timed = !!output.playback?.stages;
        if (timed) holds.delete(view); // dropped, not kept for whatever plays after the cast
        const hold = holds.get(view), step = hold === undefined ? seconds : 0;
        if (hold !== undefined) { if (hold - seconds > 0) holds.set(view, hold - seconds); else holds.delete(view); }
        if (seen(view)) { view.mixer.update((step + (same ? kept!.seconds : 0)) * pace); held.set(view, { seconds: 0, revision: output.revision, mixer: view.mixer }); }
        else held.set(view, { seconds: same ? kept!.seconds + seconds : 0, revision: output.revision, mixer: view.mixer });
        if (view.dance !== 'clip') view.mixer.apply(actionOf(id, view, output)); // a dance clip runs outside the action state
        if (view.body && (seen(view) || output.state !== 'idle' || view.dance)) {
          // A listed cast clip keeps its feet where they stood (model-grounding.ts FEET_IN_PLACE_CLIPS); other models skip it.
          const feet = view.bodyModelId && FEET_IN_PLACE_CLIPS[view.bodyModelId]
            ? { pin: output.state === 'cast' && feetInPlace(view.bodyModelId, output.playback?.clips) } : undefined;
          updateModelGrounding(view.body, output.state === 'idle' && !view.dance, seconds, feet);
        }
      }
      // The bars, star row and stun ring stand over the piece's spot (its root, which slides to a new cell when the rules
      // move it: a step, a leap, a dash) plus the knock-up lift in `lift`. Only a listed cast clip (one whose body leaves
      // its cell whole: overhead-follow.ts CAST_TRAVEL_CLIPS) also moves them with the body's clip travel and lunge; any other
      // cast leaves them put, as the original's in-place casts do. The list is per clip, so a walk during or just before
      // a cast changes nothing.
      const moving = output.state === 'cast' && castMovesBars(view.bodyModelId, output.playback?.clips);
      const travel = view.body ? view.follow.update(seconds, moving ? view.lungeWorld : null, height, moving) : null;
      const overX = view.root.position.x + (travel?.x ?? 0) + carryX, overZ = view.root.position.z + (travel?.z ?? 0) + carryZ;
      // Bars over a held body follow it (x/z with the carry, y over its highest point once it hangs: heldBarLift).
      const over = overheadHeights({ rootY: view.root.position.y, followY: travel?.y ?? 0, starHeight: view.starHeight, lift: heldBarLift(lift, height, flip),
        headHeight: height * CONTROL_3D.headShare, stars: !!view.stars, starSize: STAR_SIZE, starGap: STAR_GAP });
      // The client shows no bar over a benched piece during combat, and the star row must not stand in for it.
      const benchedInCombat = !!fighting && view.onBench;
      view.overhead.setBarsHidden(benchedInCombat);
      if (view.stars) {
        view.stars.setLevel(starUps.level(id, view.starLevel));
        view.stars.object.scale.setScalar(STAR_SIZE * starUps.scale(id));
        view.stars.object.position.set(overX, over.stars, overZ);
        // The original star emblem on the bar replaces the star row (as in the client); the row stays as a fallback.
        view.stars.object.visible = view.root.visible && !view.overhead.tiered && !benchedInCombat && view.alive;
      }
      view.overhead.setTier(view.stars ? starUps.level(id, view.starLevel) : null);
      // Above the star row (hidden under an original tier bar, the bar keeps its height); a monster has none.
      view.overhead.object.position.set(overX, over.bar, overZ);
      view.overheadTop = view.overhead.drawn ? over.bar + view.overhead.top : undefined;
      if (view.overheadTop === undefined) view.overheadAt = undefined;
      else { const at = (view.overheadAt ??= { x: 0, y: 0, z: 0 }); at.x = overX; at.y = view.overheadTop; at.z = overZ; }
      // The stars circle the head like the client's stun (at head level, under the bars), drawn over the model and bars.
      if (view.halo) {
        view.halo.update(seconds);
        view.halo.object.position.set(overX, over.halo, overZ);
        view.halo.object.visible = view.root.visible;
      }
      // A dying piece shows nothing over its head (the tier bar would read as full HP while its death action plays).
      view.overhead.object.visible = view.root.visible && view.overhead.drawn && view.alive;
    }
    for (let i = flashes.length - 1; i >= 0; i--) {
      const { flash, view } = flashes[i]!;
      if (view.disposed || !flash.update(seconds)) { flashes.splice(i, 1); flash.object.removeFromParent(); if (spareFlashes.length < 16) spareFlashes.push(flash); else flash.dispose(); continue; }
      placeFlash(flash, view);
    }
    updateEffects(seconds);
    tabletop.update(seconds); traitProps.update(seconds); goldMines?.update(seconds); stage.update(seconds); scout.update(seconds); followBox();
    if (touchLook && !touchLook.shown && performance.now() - touchLook.started >= 450) {
      touchLook.shown = true;
      showDescription({ x: touchLook.event.clientX, y: touchLook.event.clientY });
    }
    if (hoverPoint && !press && now - lastLook >= 100) { lastLook = now; showDescription(hoverPoint); }
    // The board camera's impact kick, put on for this frame's render only.
    const kick = stage.active || scout.active ? shakeOffset.set(0, 0, 0) : feel.shake(shakeOffset);
    camera.position.add(kick); camera.updateMatrixWorld();
    if (width > 0) {
      if (stage.active) renderer.render(stage.scene, stage.camera);
      else if (scout.active) {
        // Only the board, the lights and the scouted seat: my pieces, legend, orbs and effects stay out of the picture.
        const hidden = scene.children.filter(child => child !== boardGroup && child !== arenaGroup && child !== scout.group && !(child as { isLight?: boolean }).isLight && child.visible);
        for (const child of hidden) child.visible = false;
        renderer.render(scene, camera);
        for (const child of hidden) child.visible = true;
      } else if (timeUpload) {
        // A first-batch model was just attached: this frame uploads its geometry, textures and programs.
        const started = performance.now();
        if (ltk) ltk.render(camera); else renderer.render(scene, camera);
        loadReport.uploaded(performance.now() - started); timeUpload = false;
      } else if (ltk) ltk.render(camera); else renderer.render(scene, camera);
      if (stage.departing) {
        // The board resumes immediately; carousel legends and their leashed units leave together above it.
        const autoClear = renderer.autoClear;
        renderer.autoClear = false;
        try { renderer.clearDepth(); renderer.render(stage.scene, stage.camera); }
        finally { renderer.autoClear = autoClear; }
      }
    }
    if (!reported && loadReport.report.wallMs !== null && !timeUpload) {
      reported = true;
      const r = loadReport.report, ms = (n: number) => Math.round(n);
      (globalThis as { __render3dLoad?: unknown }).__render3dLoad = r;
      console.info(`[3D] 首批 ${r.shown}/${r.pieces} 个棋子模型 ${ms(r.wallMs!)} ms 后出现；各模型合计：读取 ${ms(r.readMs)} ms，解析 ${ms(r.parseMs)} ms，`
        + `首帧上传与编译 ${ms(r.uploadMs)} ms；其中 ${r.warmed} 个已预热`);
    }
    camera.position.sub(kick); camera.updateMatrixWorld();
  };
  resize(host.clientWidth, host.clientHeight);
  frameId = requestAnimationFrame(tick);

  // Opt-in inspection hook (?debug3d) for checking live action effects in a browser.
  // Guarded: unit tests mount this renderer without a `location` global.
  const debug = { scene, camera, renderer, live, pieces, tabletop, traitProps, goldMines, stage, scout, ltk, portal, lighting, quality, ui: originalUi, frameCamera };
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug3d')) (window as unknown as { __render3d?: unknown }).__render3d = debug;
  const renderer3d: Renderer3d = {
    status: models.status, detail: models.detail, resize,
    dispose() {
      clearDescription();
      closed = true; shopSkin.dispose();
      portal.dispose(); lighting.dispose();
      if (typeof window !== 'undefined' && (window as unknown as { __render3d?: unknown }).__render3d === debug) delete (window as unknown as { __render3d?: unknown }).__render3d;
      cancelAnimationFrame(frameId); unsubscribe(); fpsLabel?.remove(); qualityButton?.remove?.();
      if (dragging) feed?.controls()?.dragCancel();
      feed?.controls()?.hover(null); feed?.controls()?.look?.(null); endDrag();
      for (const [type, handler] of [['pointerdown', onPointerDown], ['pointermove', onPointerMove], ['pointerup', onPointerUp],
        ['pointercancel', onPointerCancel], ['lostpointercapture', onPointerCancel], ['pointerleave', onPointerLeave]] as const)
        canvas.removeEventListener(type, handler as EventListener);
      for (const root of menuRoots) { root.removeEventListener('contextmenu', onContextMenu); root.removeEventListener('dragstart', onDragStart); }
      withdrawPicker(); starUps.dispose(); clearEffects(); ltk?.dispose(); feel.dispose(); saveBurst?.dispose(); saveBurst = null; tabletop.dispose(); traitProps.dispose(); goldMines?.dispose(); stage.dispose(); scout.dispose(); arena?.dispose(); clearTimeout(calloutTimer); callout?.remove();
      for (const view of pieces.values()) removePiece(view);
      pieces.clear(); clearBoard();
      originalUi.dispose();
      warmup?.dispose(); effects?.dispose(); models.cache?.dispose(); models.preloader?.dispose(); models.reader?.dispose();
      for (const resource of owned) resource.dispose();
      renderer.domElement.remove();
      const release = () => { renderer.dispose(); renderer.forceContextLoss(); };
      if (compiling) void compiling.then(release); else release();
    },
  };
  return renderer3d;
};
