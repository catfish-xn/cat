/** D7 -> D8 contract v1. Seconds, three world axes, normalized curve time [0,1]. */
export type ActionState = 'idle' | 'move' | 'attack' | 'cast' | 'hit' | 'death';
/**
 * Clips a model may name beyond the combat states: little legends also celebrate, run and grab (carousel); a summon
 * may name the clip it rises with (`spawn`: the Hextech Forge when it appears or Jayce revives it).
 */
export type ModelAction = ActionState | 'celebrate' | 'run' | 'grab' | 'spawn';
export const MODEL_ACTIONS: readonly ModelAction[] = ['idle', 'move', 'attack', 'cast', 'hit', 'death', 'celebrate', 'run', 'grab', 'spawn'];
export type AnimationNames = Partial<Record<Exclude<ModelAction, 'cast'>, string>> & { cast?: string | null };
/**
 * Array main rotates between casts; the other stages each play once. `layers` play together with the main stage
 * (an original Parallel clip). `masks` (by clip name: main or a layer) is that clip's original bone mask, bone → weight
 * in [0, 1]: a masked clip drives only its own bones, blended by weight over the unmasked clips of the stage, instead of
 * all clips averaging on every bone. Without masks every clip of the stage drives every bone it has.
 */
export interface CastSequence {
  in?: string; main: string | readonly string[]; hold?: string; out?: string; layers?: readonly string[];
  masks?: Readonly<Record<string, Readonly<Record<string, number>>>>;
  /**
   * Optional cast pose window in seconds (manifest data, not the `hold` clip): every stage before `out` plays at its own
   * speed or faster (never slowed) and the pose is held until this time, instead of the whole cast being squeezed under
   * the 2.5 s cap; `out` then plays compressed and the unit's next swing or run may cut it. Use it only for a cast whose
   * rule effect lasts at least this long (Nunu's 3 s fumes), or the unit would stand posing while the rules let it act.
   */
  holdSeconds?: number;
}
/** A rotation entry is one clip, or a whole multi-stage sequence for that cast (Jinx's Death Rocket). */
export type CastRotation = string | CastSequence;
export interface CastVariants {
  star3?: CastSequence; hero?: CastSequence; front?: CastSequence; back?: CastSequence;
  rotate?: readonly CastRotation[]; branch?: Record<string, CastSequence>;
}
export type FormAnimationActions = Partial<Record<'idle' | 'move' | 'attack', string>>;
export interface FormAnimations { front?: FormAnimationActions; back?: FormAnimationActions }
/**
 * Where the basic attack lets go, from the asset manifest (server-side data, never in the repo): `clipSeconds` is the
 * release time in the attack clip, `windupRatio` the share of the attack interval before release, `baseIntervalSeconds`
 * the interval assumed before a second attack is seen.
 * Display only: the rules never read it. Without it the attack plays exactly as before.
 */
export interface AttackRelease { clipSeconds: number; windupRatio: number; baseIntervalSeconds: number }
/**
 * A pose held on part of the body while a status from the unit's own cast lasts, laid over idle and movement:
 * `clip`'s pose at `atSeconds` on the `mask` bones (bone → weight, as CastSequence.masks). It
 * starts with the unit's completed cast, eases out over `blendSeconds` (default 0.2) when the status `status` ends for
 * any reason or the unit dies, and yields to attacks and casts while they play.
 */
export interface StatusPose { clip: string; atSeconds: number; mask: Readonly<Record<string, number>>; status: string; blendSeconds?: number }
/**
 * Where a cast strikes, when the rules settle it a fixed number of ticks after the cast: the frame of the cast's first clip
 * at which `bone` reaches farthest forward is played `ticks` rule ticks (20 a second) after the cast starts, its head sped
 * up to it. With `land`, the frame after the strike where `land.bone` comes back down to its height at the cast's start (a
 * leap's landing) is played `land.seconds` after the cast starts, the clips between sped up to it; the rest plays at 1x.
 * Without `land`, everything after the strike plays at 1x. Display only: the rules never read it. Without it the cast plays
 * as before.
 */
/**
 * A cast whose strike the rules settle `ticks` after the cast: the frame where `bone` reaches farthest forward plays on that
 * tick. `clip`: the clip of the cast's sequence holding that frame (default its first); a cast whose sequence lacks it has no
 * strike. `later`: a strike that would come before its tick is not slowed down but starts later: the unit stands idle for the
 * difference, then the clips play at 1x (off by default).
 */
export interface CastStrike { bone: string; ticks: number; land?: { bone: string; seconds: number }; clip?: string; later?: boolean }
/**
 * How a cast ends when the rules, not a fixed time, end it (Irelia: her shield's end, where her strike lands). The cast
 * clip `after` plays at its own speed and then holds its last pose for at most `waitSeconds`; when the rules end the
 * effect, `strike` cuts in at once (no crossfade) and `settle`, when given, follows it back to rest. The strike owns its
 * window; the settle gives way to the unit's next swing or run. Display only: the rules never read it. Without it the
 * cast plays as before.
 */
export interface CastFinish { after: string; strike: string; settle?: string; waitSeconds: number }
/**
 * A cast drawn as clips placed at set times (code-side, not the manifest): for the given form and below the given star, the
 * cast plays `stages` in order. A stage without `speed` plays its whole clip from `at` to `until` seconds after the cast
 * (its speed follows); one with `speed` plays at it from `at` and is cut at `until` (or holds its last pose up to it). With
 * `strike`, the stage starts where the frame its bone reaches farthest forward comes at `strike.at` (its `at` is ignored).
 * Each stage holds its last pose until the next one starts. The first starts at 0; the cast ends with the last `until`.
 */
export interface CastTimelineStage { clip: string; at: number; until: number; speed?: number; strike?: { bone: string; at: number } }
export interface CastTimeline { form?: 'front' | 'back'; belowStar?: number; stages: readonly CastTimelineStage[] }
/**
 * An attack played with its own clip instead of the model's attack clip (an empowered attack: Mordekaiser's slam). Its
 * downstroke (the moment `bone`, having been raised, first comes back down near its lowest) lands `hitSeconds` after the
 * attack starts, at the clip's own speed: a shorter wind-up starts the clip that much into it, never faster (a longer one,
 * should a rule give it, slows the head so it still lands then). The rest is fitted before the next attack, and an
 * ability's hit does not cut the swing before its downstroke. A model without the clip plays its usual attack.
 * Display only: the rules never read it.
 */
export interface AttackSwing { clip: string; bone: string; hitSeconds: number }
export interface CastMetadata { castSequence?: CastSequence; castVariants?: CastVariants; formAnimations?: FormAnimations; attackSequence?: CastSequence; attackRelease?: AttackRelease; castStrike?: CastStrike; castFinish?: CastFinish; statusPose?: StatusPose; castTimeline?: CastTimeline }
/** Seconds after the attack starts at which it releases, for the observed interval (else the base one). */
export function attackReleaseSeconds(release: AttackRelease | undefined, intervalSeconds?: number): number | undefined {
  if (!release) return undefined;
  const interval = intervalSeconds !== undefined && Number.isFinite(intervalSeconds) && intervalSeconds > 0 ? intervalSeconds : release.baseIntervalSeconds;
  return release.windupRatio * interval;
}
export type ActionEffects = Record<string, Partial<Record<ActionState, readonly string[]>>>;
export interface SubmeshVisibilityEvent { frame: number; show: readonly string[]; hide: readonly string[] }
export interface TimedFormClips { enter?: string; exit?: string }
/** The clips a model plays instead of its own while its timed form is on (written by scripts/assets3d/clip-append.mjs). */
export interface TimedFormAnimations { idle?: string; move?: string; attack?: string; attackAlt?: string; enter?: string }
export interface SubmeshVisibility { initiallyHidden?: readonly string[]; events?: Record<string, readonly SubmeshVisibilityEvent[]> }
export interface AssetManifest {
  schemaVersion: 1;
  /**
   * `unitScale` (optional): the unit's official model scale from the client's skin data (1 = its mesh as authored);
   * the 3D layer draws a champion at that scale instead of fitting every one to the same height.
   * `selfIllumination` (optional): the skin's own light term for the champion lighting of a board (BoardEntry.lighting);
   * a model without it keeps the generic lit material.
   */
  models: Record<string, {
    path: string;
    animations?: AnimationNames;
    formAnimations?: FormAnimations;
    unitScale?: number;
    selfIllumination?: number;
    clipRanges?: Record<string, readonly [number, number]>;
    clipSegments?: Record<string, readonly [string, number, number]>;
    /**
     * `submeshVisibility` (optional, written by scripts/assets3d/submesh-patch.mjs): `initiallyHidden` names the submeshes
     * (materials of the same name) the model carries but starts hidden; `events` lists, per clip, the frames at which
     * submeshes are shown or hidden, as the source animation graph's SubmeshVisibilityEventData does.
     */
    submeshVisibility?: SubmeshVisibility;
    /**
     * `timedFormClips` (optional, written by scripts/assets3d/clip-append.mjs): the clips that enter and leave the model's
     * timed form (rendering3d TIMED_FORMS); the renderer plays each on the bones that move the form's submeshes.
     */
    timedFormClips?: TimedFormClips;
    /**
     * `timedFormAnimations` (optional): idle, move and attack clips (attacks alternating with attackAlt) while the form is on,
     * and `enter`, the form's own whole-body entry, played by the cast that turns it on.
     */
    timedFormAnimations?: TimedFormAnimations;
  } & CastMetadata>;
  effects?: Record<string, { path: string }>;
  /** Explicit playback selection; name-based build-report suggestions are separate. */
  actionEffects?: ActionEffects;
  /** Arena scenes (models of the same key) and their alignment to the hex grid; see BoardAlignment. */
  boards?: Record<string, BoardEntry>;
}
/**
 * Source → hex-grid placement, built offline against a reference grid (`target`: hex radius and origin of cell 0,0
 * in board units). World = offset + scale × source; a live grid of another radius/origin is a uniform retarget.
 */
export interface BoardAlignment {
  scale: Vec3; offset: Vec3;
  target: { radius: number; origin: { x: number; y: number } };
  /**
   * Optional: the arena's own bench cells, nine floor centers in the board model's source space (placed like its
   * vertices), left to right as the player sees them; entry i is BoardFrame.bench[i]. Without nine finite entries
   * the 3D bench stays on the 2D bench coordinates.
   */
  bench?: readonly Vec3[];
}
/**
 * The arena's baked lightmap (Map22 `BakedLight`): an RGB(A) atlas sampled with the arena meshes' TEXCOORD_1, which the
 * converter has already placed on the atlas. Drawn as diffuse × pow(lightmap.rgb, gamma) × scale in sRGB space, scale
 * one number or one per R/G/B channel; gamma and scale are fitted against original footage by the converter (not values
 * from the game data). `tint` (optional, one factor per R/G/B in the same space) grades the arena's other textured
 * meshes except the skybox, so trees and outer rocks match the lit ground: our own colour choice, not game data.
 */
export interface BoardLightmap { path: string; gamma: number; scale: number | readonly [number, number, number]; tint?: readonly [number, number, number] }
/**
 * `lighting` (optional): a ChampionLighting JSON beside the manifest. Champions with `selfIllumination` are then lit by
 * it instead of the scene lights; without it (or on older roots) every model keeps the generic lit material.
 */
export interface BoardEntry { alignment: BoardAlignment; grid?: { columns: number; rows: number }; lighting?: { path: string }; lightmap?: BoardLightmap }
/**
 * Champion light for one board, built offline from the board's light data: six colours along the world axes
 * (+X, −X, +Y, −Y, +Z, −Z; display-encoded 0..1), blended by the squared world normal, scaled by `ambientScale`, plus the
 * model's selfIllumination × `selfScale`; the sum is clamped to [0, 1] and multiplies the model's texture.
 */
export interface ChampionLighting {
  schemaVersion: 1;
  ambientCube: readonly [Vec3, Vec3, Vec3, Vec3, Vec3, Vec3];
  ambientScale: number;
  selfScale: number;
}
export type Vec3 = readonly [number, number, number];
export type Curve = readonly { time: number; value: number }[];
export type ColorCurve = readonly { time: number; value: Vec3 }[];
export interface ParticleEmitter {
  kind: 'sprite' | 'mesh' | 'trail' | 'screenDistortion';
  texture?: string;
  count: number;
  lifetime: number;
  delay?: number;
  velocity?: Vec3;
  drag?: number;
  gravity?: Vec3;
  shape?: { kind: 'point' } | { kind: 'sphere'; radius: number } | { kind: 'box'; halfExtents: Vec3 };
  color?: ColorCurve;
  opacity?: Curve;
  size?: Curve;
  frames?: { columns: number; rows: number; fps: number; loop?: boolean };
  /** Threshold curve against a deterministic procedural noise mask. */
  dissolve?: Curve;
  blend?: 'normal' | 'additive' | 'multiply';
}
export interface ParticleDocumentV1 { schemaVersion: 1; emitters: readonly ParticleEmitter[] }
export type ParticleBlend = NonNullable<ParticleEmitter['blend']>;
/** Uniform scalar, or independent uniform draws per axis. Degrees for rotation. */
export type BirthValue = number | Vec3 | { min: number; max: number } | { min: Vec3; max: Vec3 };
export type ParticleEmission = { mode: 'burst'; count: number }
  | ({ mode: 'continuous'; rate: number; burst?: number } &
    ({ duration: number; loop?: false } | { loop: true }));
export interface ParticleLimits { maxParticles: number; maxDuration: number }
export interface ParticleEmitterV2Base extends Omit<ParticleEmitter, 'kind' | 'count' | 'lifetime' | 'shape'> {
  shape?: ParticleEmitter['shape'] | { kind: 'cylinder'; radius: number; height: number };
  /** Column-major affine matrix in runtime coordinates. Applied to local
   * positions/directions after shape sampling, before host/world transforms. */
  localTransform?: readonly number[];
  emission: ParticleEmission;
  /** infinite lives until the document's hard maxDuration, only with loop:true. */
  lifetime: number | 'infinite';
  position?: Vec3;
  size0?: BirthValue;
  /** Scalar = local Z rotation; vector = local XYZ Euler degrees. */
  rotation0?: BirthValue;
}
export type ParticleEmitterV2 = ParticleEmitterV2Base & (
  | { kind: 'quad' }
  | { kind: 'mesh'; mesh: string }
  | { kind: 'trail'; trail: { width: Curve; lifetime: number; segments: number;
      uvMode: 'stretch' | 'repeat'; tileLength?: number } }
  | { kind: 'ray'; direction: Vec3 }
  | { kind: 'arbitraryQuad' }
  | { kind: 'screenDistortion'; distortion: { normalMap: string; strength: number } }
);
export interface ParticleDocumentV2 {
  schemaVersion: 2;
  /** Hard effect-wide live count and playback time, including delays and trail tails. */
  limits: ParticleLimits;
  emitters: readonly ParticleEmitterV2[];
}
export type ParticleDocument = ParticleDocumentV1 | ParticleDocumentV2;
export const DEFAULT_ASSET_ROOT = 'assets3d-local/';

/** Manifest paths stay below a configurable root; roots may be CDN URLs. */
export function assetUrl(root: string, path: string): string {
  if (!path || /[\\?#]/.test(path) || path.startsWith('/') || /^[a-z][a-z\d+.-]*:/i.test(path)
    || path.split('/').some(part => part === '..' || /%/i.test(part))) throw new Error('invalid-asset-path');
  return `${root.replace(/\/?$/, '/')}${path}`;
}
/** Accepted `models[id].unitScale` (official skin scale; 1 = the mesh as authored). Anything else rejects the manifest. */
export const UNIT_SCALE_RANGE = { min: 0.2, max: 3 } as const;
/** Accepted `models[id].selfIllumination` and ChampionLighting scales. */
export const LIGHT_TERM_RANGE = { min: 0, max: 4 } as const;
const lightTerm = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= LIGHT_TERM_RANGE.min && v <= LIGHT_TERM_RANGE.max;
export function assertManifest(value: unknown): asserts value is AssetManifest {
  if (!value || typeof value !== 'object') throw new Error('invalid-manifest');
  const m = value as AssetManifest;
  if (m.schemaVersion !== 1 || !m.models || typeof m.models !== 'object' || Array.isArray(m.models)) throw new Error('invalid-manifest');
  for (const entry of Object.values(m.models)) {
    if (!entry || typeof entry.path !== 'string' || !/\.glb$/i.test(entry.path)) throw new Error('invalid-model');
    assetUrl('', entry.path);
    if (entry.unitScale !== undefined && !(typeof entry.unitScale === 'number' && Number.isFinite(entry.unitScale)
      && entry.unitScale >= UNIT_SCALE_RANGE.min && entry.unitScale <= UNIT_SCALE_RANGE.max)) throw new Error('invalid-unit-scale');
    if (entry.selfIllumination !== undefined && !lightTerm(entry.selfIllumination)) throw new Error('invalid-self-illumination');
    if (entry.animations && Object.entries(entry.animations).some(([key, name]) =>
      !(MODEL_ACTIONS as readonly string[]).includes(key) || !(key === 'cast' && name === null) && (typeof name !== 'string' || !name))) throw new Error('invalid-animation-map');
    if (entry.formAnimations !== undefined) assertFormAnimations(entry.formAnimations);
    if (entry.timedFormAnimations !== undefined) {
      const clips = entry.timedFormAnimations as unknown;
      if (!isPlainObject(clips) || Object.entries(clips).some(([k, v]) => !['idle', 'move', 'attack', 'attackAlt', 'enter'].includes(k) || typeof v !== 'string' || !v.trim()))
        throw new Error('invalid-timed-form-animations');
    }
    if (entry.timedFormClips !== undefined) {
      const clips = entry.timedFormClips as unknown;
      if (!isPlainObject(clips) || Object.entries(clips).some(([k, v]) => !['enter', 'exit'].includes(k) || typeof v !== 'string' || !v.trim()))
        throw new Error('invalid-timed-form-clips');
    }
    if (entry.clipRanges !== undefined) assertClipRanges(entry.clipRanges);
    if (entry.clipSegments !== undefined) assertClipSegments(entry.clipSegments);
    if (entry.attackSequence !== undefined) assertAttackSequence(entry.attackSequence);
    if (entry.attackRelease !== undefined) assertAttackRelease(entry.attackRelease);
    if (entry.statusPose !== undefined) assertStatusPose(entry.statusPose);
    if (entry.submeshVisibility !== undefined) assertSubmeshVisibility(entry.submeshVisibility);
    if (entry.castSequence !== undefined) assertCastSequence(entry.castSequence);
    if (entry.castVariants !== undefined) {
      const variants = entry.castVariants;
      if (!variants || typeof variants !== 'object' || Array.isArray(variants)) throw new Error('invalid-cast-variants');
      for (const [key, sequence] of Object.entries(variants)) {
        if (['star3', 'hero', 'front', 'back'].includes(key)) assertCastSequence(sequence);
        else if (key === 'rotate') assertCastRotation(sequence);
        else if (key === 'branch') {
          if (!sequence || typeof sequence !== 'object' || Array.isArray(sequence) || !Object.keys(sequence).length) throw new Error('invalid-cast-branch');
          for (const [branch, value] of Object.entries(sequence)) {
            if (!/^[a-zA-Z0-9_-]+$/.test(branch)) throw new Error('invalid-cast-branch');
            assertCastSequence(value);
          }
        } else throw new Error('invalid-cast-variants');
      }
    }
    if (entry.animations?.cast === null && (entry.castSequence || entry.castVariants)) throw new Error('disabled-cast-sequence');
  }
  if (m.effects !== undefined) {
    if (!m.effects || typeof m.effects !== 'object' || Array.isArray(m.effects)) throw new Error('invalid-effects');
    for (const effect of Object.values(m.effects)) {
      if (!effect || typeof effect.path !== 'string' || !effect.path.endsWith('.json')) throw new Error('invalid-effect');
      assetUrl('', effect.path);
    }
  }
  if (m.actionEffects !== undefined) parseActionEffects(m.actionEffects, m);
  if (m.boards !== undefined) assertBoards(m.boards, m);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}
function assertFormAnimations(value: unknown): void {
  if (!isPlainObject(value)) throw new Error('invalid-form-animations');
  for (const [form, actions] of Object.entries(value)) {
    if ((form !== 'front' && form !== 'back') || !isPlainObject(actions)) throw new Error('invalid-form-animations');
    for (const [action, name] of Object.entries(actions)) {
      if ((action !== 'idle' && action !== 'move' && action !== 'attack') || typeof name !== 'string' || !name.trim()) {
        throw new Error('invalid-form-animations');
      }
    }
  }
}
function assertSubmeshVisibility(value: unknown): void {
  const names = (list: unknown) => Array.isArray(list) && list.length <= 64 && list.every(n => typeof n === 'string' && n.trim().length > 0);
  if (!isPlainObject(value)) throw new Error('invalid-submesh-visibility');
  const { initiallyHidden, events } = value as { initiallyHidden?: unknown; events?: unknown };
  if (initiallyHidden !== undefined && !names(initiallyHidden)) throw new Error('invalid-submesh-visibility');
  if (events !== undefined) {
    if (!isPlainObject(events) || Object.keys(events).length > 128) throw new Error('invalid-submesh-visibility');
    for (const [clip, list] of Object.entries(events)) {
      if (!clip.trim() || !Array.isArray(list) || !list.length || list.length > 64 || list.some(e => !isPlainObject(e)
        || !finite((e as { frame: unknown }).frame) || (e as { frame: number }).frame < 0
        || !Array.isArray((e as { show: unknown }).show) || !Array.isArray((e as { hide: unknown }).hide)
        || ![...(e as { show: unknown[] }).show, ...(e as { hide: unknown[] }).hide].every(n => typeof n === 'string' && n.trim().length > 0))) throw new Error('invalid-submesh-visibility');
    }
  }
}
function assertClipRanges(value: unknown): void {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) throw new Error('invalid-clip-ranges');
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > 64 || entries.some(([key, range]) => !key.trim() || !Array.isArray(range) || range.length !== 2
    || !finite(range[0]) || !finite(range[1]) || range[0] < 0 || range[0] >= range[1])) throw new Error('invalid-clip-ranges');
}
function assertClipSegments(value: unknown): void {
  if (!isPlainObject(value)) throw new Error('invalid-clip-segments');
  const entries = Object.entries(value);
  if (entries.length > 64 || entries.some(([alias, seg]) => !alias.trim() || !Array.isArray(seg) || seg.length !== 3
    || typeof seg[0] !== 'string' || !seg[0].trim() || !finite(seg[1]) || !finite(seg[2]) || seg[1] < 0 || seg[1] >= seg[2])) {
    throw new Error('invalid-clip-segments');
  }
}
function assertCastLayers(value: unknown): void {
  if (!Array.isArray(value) || !value.length || value.length > 4 || Array.from(value).some(v => typeof v !== 'string' || !v.trim())) {
    throw new Error('invalid-cast-layers');
  }
}
function assertCastMasks(value: unknown): void {
  if (!isPlainObject(value)) throw new Error('invalid-cast-masks');
  const entries = Object.entries(value);
  if (!entries.length || entries.length > 5) throw new Error('invalid-cast-masks');
  for (const [clip, bones] of entries) {
    if (!clip.trim() || !isPlainObject(bones)) throw new Error('invalid-cast-masks');
    const weights = Object.entries(bones);
    if (!weights.length || weights.length > 512 || weights.some(([bone, w]) => !bone.trim() || !finite(w) || w < 0 || w > 1)) {
      throw new Error('invalid-cast-masks');
    }
  }
}
function assertClipList(value: unknown): void {
  if (!Array.isArray(value) || !value.length || value.length > 64 || Array.from(value).some(v => typeof v !== 'string' || !v.trim())) throw new Error('invalid-cast-clips');
}
function assertCastRotation(value: unknown): void {
  if (!Array.isArray(value) || !value.length || value.length > 64) throw new Error('invalid-cast-clips');
  for (const item of value) {
    if (typeof item === 'string') { if (!item.trim()) throw new Error('invalid-cast-clips'); }
    else assertCastSequence(item);
  }
}
function assertCastSequence(value: unknown): void {
  if (!isPlainObject(value)) throw new Error('invalid-cast-sequence');
  const sequence = value as unknown as CastSequence;
  for (const key of Object.keys(sequence)) if (!['in', 'main', 'hold', 'out', 'layers', 'masks', 'holdSeconds'].includes(key)) throw new Error('invalid-cast-sequence');
  if (sequence.holdSeconds !== undefined && !(finite(sequence.holdSeconds) && sequence.holdSeconds > 0 && sequence.holdSeconds <= 10)) throw new Error('invalid-cast-sequence');
  if (typeof sequence.main === 'string') { if (!sequence.main.trim()) throw new Error('invalid-cast-sequence'); }
  else assertClipList(sequence.main);
  for (const key of ['in', 'hold', 'out'] as const) if (sequence[key] !== undefined && (typeof sequence[key] !== 'string' || !sequence[key]!.trim())) throw new Error('invalid-cast-sequence');
  if (sequence.layers !== undefined) assertCastLayers(sequence.layers);
  if (sequence.masks !== undefined) assertCastMasks(sequence.masks);
}
function assertStatusPose(value: unknown): void {
  const p = value as StatusPose;
  if (!isPlainObject(value) || Object.keys(value).some(k => !['clip', 'atSeconds', 'mask', 'status', 'blendSeconds'].includes(k))
    || typeof p.clip !== 'string' || !p.clip.trim() || !finite(p.atSeconds) || p.atSeconds < 0 || p.atSeconds > 60
    || typeof p.status !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(p.status)
    || (p.blendSeconds !== undefined && !(finite(p.blendSeconds) && p.blendSeconds >= 0 && p.blendSeconds <= 2))) throw new Error('invalid-status-pose');
  try { assertCastMasks({ [p.clip]: p.mask }); } catch { throw new Error('invalid-status-pose'); }
}
function assertAttackRelease(value: unknown): void {
  const r = value as AttackRelease, num = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isFinite(v) && v > min && v <= max;
  if (!isPlainObject(value) || Object.keys(value).some(k => !['clipSeconds', 'windupRatio', 'baseIntervalSeconds'].includes(k))
    || !num(r.clipSeconds, 0, 10) || !num(r.windupRatio, 0, 1) || !num(r.baseIntervalSeconds, 0, 10)) throw new Error('invalid-attack-release');
}
function assertAttackSequence(value: unknown): void {
  try {
    assertCastSequence(value);
  } catch (error) {
    if (['invalid-cast-layers', 'invalid-cast-masks'].includes((error as Error)?.message)) throw error;
    throw new Error('invalid-attack-sequence');
  }
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const scaleOk = (v: unknown): boolean => finite(v) && v > 0 && v <= 16;
const vec3 = (v: unknown): boolean => Array.isArray(v) && v.length === 3 && v.every(finite);
/** Each board names a model of this manifest (same key) and how its source coordinates land on the hex grid. */
function assertBoards(value: unknown, manifest: AssetManifest): void {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid-boards');
  for (const [key, entry] of Object.entries(value as Record<string, BoardEntry>)) {
    if (!Object.hasOwn(manifest.models, key)) throw new Error('invalid-board-model');
    const a = entry?.alignment, target = a?.target;
    if (!a || !vec3(a.scale) || !vec3(a.offset) || !target || !finite(target.radius) || target.radius <= 0
      || !finite(target.origin?.x) || !finite(target.origin?.y)) throw new Error('invalid-board-alignment');
    if (entry.lighting !== undefined) {
      if (!entry.lighting || typeof entry.lighting.path !== 'string' || !/\.json$/i.test(entry.lighting.path)) throw new Error('invalid-board-lighting');
      assetUrl('', entry.lighting.path);
    }
    if (entry.lightmap !== undefined) {
      const l = entry.lightmap;
      if (!l || typeof l.path !== 'string' || !/\.(png|ktx2)$/i.test(l.path) || !finite(l.gamma) || l.gamma <= 0 || l.gamma > 4
        || !(Array.isArray(l.scale) ? l.scale.length === 3 && l.scale.every(scaleOk) : scaleOk(l.scale))
        || (l.tint !== undefined && !(Array.isArray(l.tint) && l.tint.length === 3 && l.tint.every(scaleOk)))) throw new Error('invalid-board-lightmap');
      assetUrl('', l.path);
    }
  }
}

export function assertChampionLighting(value: unknown): asserts value is ChampionLighting {
  const v = value as ChampionLighting | null;
  const colour = (c: unknown) => vec3(c) && (c as number[]).every(n => n >= 0 && n <= 1);
  if (!v || typeof v !== 'object' || v.schemaVersion !== 1 || !Array.isArray(v.ambientCube) || v.ambientCube.length !== 6
    || !v.ambientCube.every(colour) || !lightTerm(v.ambientScale) || !lightTerm(v.selfScale)) throw new Error('invalid-champion-lighting');
}

/** Also accepts build-report.actionEffects, but the host must deliberately select
 * suggestions: it must not automatically play every name-matched system. */
export function parseActionEffects(value: unknown, manifest: AssetManifest): ActionEffects {
  const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  if (!record(value)) throw new Error('invalid-action-effects');
  const result: ActionEffects = {};
  for (const [unit, actions] of Object.entries(value)) {
    if (!Object.hasOwn(manifest.models, unit) || !record(actions)) throw new Error('invalid-action-effects-unit');
    const mapped: Partial<Record<ActionState, readonly string[]>> = {};
    for (const [action, ids] of Object.entries(actions)) {
      if (!['idle', 'move', 'attack', 'cast', 'hit', 'death'].includes(action)) throw new Error('invalid-action-effects-action');
      if (!Array.isArray(ids) || ids.length > 64 || Array.from(ids).some(id => typeof id !== 'string'
        || !Object.hasOwn(manifest.effects ?? {}, id)) || new Set(ids).size !== ids.length) throw new Error('invalid-action-effects-reference');
      Object.defineProperty(mapped, action, { value: [...ids], enumerable: true });
    }
    Object.defineProperty(result, unit, { value: mapped, enumerable: true });
  }
  return result;
}
