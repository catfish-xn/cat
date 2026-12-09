import { AnimationClip, AnimationMixer, LoopOnce, LoopRepeat, Matrix4, PropertyBinding, Vector3, type AnimationAction, type KeyframeTrack, type Object3D } from 'three';
import type { ActionOutput, ActionPlayback } from './animation-state';
import { attackReleaseSeconds, type AttackSwing, type StatusPose, type ActionState, type AnimationNames, type CastMetadata, type CastSequence, type FormAnimations, type SubmeshVisibility, type TimedFormClips, type TimedFormAnimations } from './contracts';
import { SUBMESH_EVENT_FPS, SubmeshSwitch, type TIMED_FORMS } from './submesh-visibility';

/**
 * Attack clips asked for (AttackSwing) that a model does not carry, as `model clip` lines: the attack then fell back to the
 * model's usual swing. Read by the recording gate (dev/castcmp), so a fallback is never silent there; nothing else uses it.
 */
export const MISSING_SWING_CLIPS = new Set<string>();
export interface CastSelection { starLevel?: number; hero?: boolean; form?: 'front' | 'back'; branch?: string; attackIntervalSeconds?: number; attackSwing?: AttackSwing }
/**
 * Select only supplied display context; never infer a random ability or hero augment. `castIndex` is the rule's cast
 * number from the cast event (1 on the unit's first cast); 0 means the event did not report it (an older replay), and a
 * rotation then plays its default sequence instead of guessing.
 */
export function selectCastSequence(metadata: CastMetadata, castIndex: number, context: CastSelection = {}): CastSequence | undefined {
  const v = metadata.castVariants;
  if (context.hero && v?.hero) return v.hero;
  if ((context.starLevel ?? 0) >= 3 && v?.star3) return v.star3;
  if (context.branch && v?.branch && Object.hasOwn(v.branch, context.branch)) return v.branch[context.branch];
  if (context.form && v?.[context.form]) return v[context.form];
  if (v?.rotate && castIndex > 0) {
    const entry = v.rotate[(castIndex - 1) % v.rotate.length];
    return typeof entry === 'string' ? { main: entry } : entry;
  }
  return metadata.castSequence;
}

/** A parallel stage: one action that owns crossfades, plus the other clips playing with it at their mixer weights. */
interface ParallelStage { primary: AnimationClip; extras: readonly { clip: AnimationClip; weight: number }[]; duration: number }

const trackBone = (track: KeyframeTrack): string => PropertyBinding.parseTrackName(track.name).nodeName;
const pickTracks = (clip: AnimationClip, keep: (bone: string) => boolean, suffix: string): AnimationClip =>
  new AnimationClip(clip.name + suffix, clip.duration, clip.tracks.filter(track => keep(trackBone(track))));

/**
 * The mixer averages every action on a bone by weight, so a main clip and an equal-weight layer on the same skeleton
 * each move it half way. The original Parallel clip instead lays a masked clip over the others on the mask's bones
 * only (Nami's water bones over her cast, Heimerdinger's upper-body throw over his full-body step). With masks, the
 * unmasked clips lose the bones a mask fully owns, and each masked clip is split by weight: a bone weighted w gets the
 * mixer weight n·w/(1−w) against the n unmasked clips, which blends it exactly w of the way. Without masks (or with
 * nothing unmasked to lay over) every clip keeps weight 1, as before.
 */
function parallelStage(sequence: CastSequence, main: AnimationClip, layers: readonly AnimationClip[]): ParallelStage {
  const duration = layers.reduce((m, c) => Math.max(m, c.duration), main.duration);
  const masks = sequence.masks, all = [main, ...layers];
  const maskOf = (clip: AnimationClip) => masks && Object.hasOwn(masks, clip.name) ? masks[clip.name] : undefined;
  const base = all.filter(clip => !maskOf(clip)), masked = all.filter(clip => maskOf(clip));
  if (!masked.length || !base.length) return { primary: main, extras: layers.map(clip => ({ clip, weight: 1 })), duration };
  const weights = masked.map(clip => new Map(Object.entries(maskOf(clip)!)
    .map(([bone, w]) => [PropertyBinding.sanitizeNodeName(bone), Math.min(1, Math.max(0, w))] as const)
    .filter(([, w]) => w > 0)));
  const owned = new Set(weights.flatMap(m => [...m].filter(([, w]) => w >= 1).map(([bone]) => bone)));
  const bases = base.map(clip => owned.size ? pickTracks(clip, bone => !owned.has(bone), '#base') : clip);
  const extras: { clip: AnimationClip; weight: number }[] = bases.slice(1).map(clip => ({ clip, weight: 1 }));
  masked.forEach((clip, at) => {
    const byWeight = new Map<number, Set<string>>();
    for (const [bone, w] of weights[at]) byWeight.set(w, (byWeight.get(w) ?? new Set()).add(bone));
    for (const [w, bones] of byWeight) {
      const part = pickTracks(clip, bone => bones.has(bone), `#mask${w}`);
      if (part.tracks.length) extras.push({ clip: part, weight: w >= 1 ? 1 : bases.length * w / (1 - w) });
    }
  });
  return { primary: bases[0], extras, duration };
}

/**
 * A StatusPose as mixer actions: the clip's pose at `atSeconds`, frozen, split by mask weight. Each part's mixer weight
 * is set per frame so that the pose takes fraction f·w of the bone against the unit's own action (total weight 1).
 */
function poseParts(pose: StatusPose, source: AnimationClip): { clip: AnimationClip; weight: number }[] {
  const byWeight = new Map<number, Set<string>>();
  for (const [bone, w] of Object.entries(pose.mask)) {
    const weight = Math.min(1, Math.max(0, w));
    if (weight > 0) byWeight.set(weight, (byWeight.get(weight) ?? new Set()).add(PropertyBinding.sanitizeNodeName(bone)));
  }
  const at = Math.min(Math.max(0, pose.atSeconds), source.duration);
  return [...byWeight].map(([weight, bones]) => {
    const tracks = source.tracks.filter(track => bones.has(trackBone(track))).map(track => {
      const value = Array.from((track as KeyframeTrack & { createInterpolant(): { evaluate(t: number): ArrayLike<number> } }).createInterpolant().evaluate(at));
      const Track = track.constructor as new (name: string, times: number[], values: number[]) => KeyframeTrack;
      return new Track(track.name, [0, 1], [...value, ...value]);
    });
    return { clip: new AnimationClip(`${source.name}#pose${weight}`, 1, tracks), weight };
  }).filter(part => part.clip.tracks.length);
}

/** A held cast's out clip plays this many times faster than authored (it may also be cut by the next swing). */
export const HELD_CAST_OUT_SPEED = 2;
/** Per-stage speeds and end pads of a held cast: stages before out at ≥1× fill holdSeconds, out fills the rest. */
interface HeldTiming { speeds: number[]; pads: number[] }
function heldTiming(raw: readonly number[], playback: ActionPlayback, hasOut: boolean): HeldTiming | undefined {
  const hold = playback.holdSeconds;
  if (hold === undefined) return undefined;
  const preCount = hasOut && raw.length > 1 ? raw.length - 1 : raw.length;
  const preRaw = raw.slice(0, preCount).reduce((a, b) => a + b, 0);
  const preSpeed = Math.max(1, preRaw / Math.max(hold, 1e-6));
  const speeds = raw.map((_, i) => i < preCount ? preSpeed : raw[i] / Math.max(playback.durationSeconds - hold, 1e-6));
  const pads = raw.map((_, i) => i === preCount - 1 ? Math.max(0, hold - preRaw / preSpeed) : 0);
  return { speeds, pads };
}

/** Applies complete sequences, including overflow across stages in one update. */
/** A timed form's entry or exit clip outweighs the body's clip on the form's bones (weights blend by share). Fitted, not original data. */
const FORM_CLIP_WEIGHT = 1e4;
/** Seconds the entry clip's bones take to hand back to the body's clip after it ends. Fitted, not original data. */
const FORM_CLIP_FADE = 0.2;
/** Seconds an idle or move loop takes to change to the other form's loop when the timed form shows or hides. Fitted, not original data. */
const FORM_LOOP_BLEND = 0.2;

export class UnitAnimationMixer {
  readonly mixer: AnimationMixer;
  private active?: AnimationAction;
  private revision = -1;
  private clips: Map<string, AnimationClip>;
  private queue: AnimationClip[] = [];
  private stageLeft = 0;
  private speed = 1;
  private timing?: HeldTiming;
  /** Seconds until an attack with a release reaches its release frame, and the speed it plays after it. */
  private releaseLeft = 0;
  private tailSpeed = 1;
  /** Seconds after the release that the clips play at `settleSpeed` before `tailSpeed` (ActionPlayback release.settle). */
  private settleLeft = 0;
  private settleSpeed = 1;
  private form?: 'front' | 'back';
  private layerActions: AnimationAction[] = [];
  private fadingLayers: AnimationAction[] = [];
  /** The parallel main stage of the playing sequence, by stage index. */
  private stage?: ParallelStage & { index: number };
  private stageIndex = 0;
  private readonly stages = new WeakMap<CastSequence, Map<string, ParallelStage>>();
  private lastResolved?: { clips: readonly string[]; sequence: CastSequence };
  /** The clips of the last finish resolved (finishPlayback), told apart by identity in apply. */
  private finishClips?: readonly string[];
  /** The status pose: wanted on/off, its current fraction, and its actions (built on first use). */
  private pose?: { on: boolean; fraction: number; parts: { action: AnimationAction; weight: number }[] };
  private baseState: ActionState = 'idle';
  /** Submeshes the playing clip shows or hides (absent when the model has none to switch). */
  private submeshes?: SubmeshSwitch;
  /** Seconds the active play-once clip has held its last frame: its events keep their frame times past the clip's end. */
  private heldSeconds = 0;
  /** A late strike's idle lead still to run, and the cast it then starts (CastStrike `later`). */
  private lead?: { left: number; output: ActionOutput };
  /**
   * The timed form's entry or exit clip playing over the base clip, on the bones that move the form's submeshes only:
   * its weight share (1 while it plays, easing to 0 over FORM_CLIP_FADE once it ends) and whether the form hides when
   * it ends (the exit clip).
   */
  private formClip?: { action: AnimationAction; left: number; share: number; exit: boolean };
  private formClips = new Map<string, AnimationClip | null>();
  /** Attacks played while the timed form is on: they alternate between its attack and attackAlt clips. */
  private formAttacks = 0;
  /**
   * The timed form just turned on and the model carries the form's own entry (timedFormAnimations.enter): the cast that
   * turned it on (the next cast resolved before the next update) plays that whole clip instead of its own.
   */
  private formEntering = false;
  constructor(private root: Object3D, clips: readonly AnimationClip[], private names: AnimationNames = {}, private metadata: CastMetadata & { formAnimations?: FormAnimations; submeshVisibility?: SubmeshVisibility; timedForm?: (typeof TIMED_FORMS)[string]; timedFormClips?: TimedFormClips; timedFormAnimations?: TimedFormAnimations } = {}) {
    this.mixer = new AnimationMixer(root);
    this.clips = new Map(clips.map(clip => [clip.name, clip]));
    this.submeshes = SubmeshSwitch.create(root, metadata.submeshVisibility, metadata.timedForm);
    this.submeshes?.apply(undefined, 0);
  }
  /** The playing clip's submeshes at its current time; a parallel stage's split clips count as their source clip. */
  private switchSubmeshes(): void {
    if (!this.submeshes) return;
    const action = this.active;
    this.submeshes.apply(action?.getClip().name.replace(/#.*$/, ''), (action?.time ?? 0) + this.heldSeconds);
  }
  /** A clip's own length in seconds, undefined when the model has no usable clip of that name. */
  clipSeconds(name: string): number | undefined {
    const clip = this.clips.get(name);
    return clip && Number.isFinite(clip.duration) && clip.duration > 0 ? clip.duration : undefined;
  }
  /**
   * When in a clip the highest of these bones is lowest (seconds, sampled at 30 per second on a copy of the model, so the
   * live pose is untouched): where a downward swing strikes (a holder's slam, CARRY_HOLDS). Undefined without the clip
   * or the bones. Cached per clip and bones.
   */
  lowestSeconds(clipName: string, boneNames: readonly string[]): number | undefined {
    const key = `${clipName}\n${boneNames.join(',')}`;
    if (this.lows.has(key)) return this.lows.get(key);
    const clip = this.clips.get(clipName);
    let at: number | undefined;
    if (clip && Number.isFinite(clip.duration) && clip.duration > 0) try {
      const copy = this.root.clone(true), mixer = new AnimationMixer(copy);
      const bones = boneNames.map(name => copy.getObjectByName(name)).filter((bone): bone is Object3D => !!bone);
      if (bones.length) {
        mixer.clipAction(clip).play();
        let low = Infinity;
        for (let t = 0; t <= clip.duration + 1e-6; t += 1 / 30) {
          mixer.setTime(t); copy.updateMatrixWorld(true);
          let high = -Infinity; for (const bone of bones) high = Math.max(high, bone.matrixWorld.elements[13]!);
          if (high < low - 1e-6) { low = high; at = t; }
        }
      }
      mixer.stopAllAction(); mixer.uncacheRoot(copy);
    } catch { at = undefined; } // a model that cannot be copied or sampled: no strike, the slam plays at 1x
    this.lows.set(key, at);
    return at;
  }
  private readonly lows = new Map<string, number | undefined>();
  /**
   * Seconds into clip `clipName` at which `boneName` reaches farthest forward (the model faces +z), sampled at 30 frames a
   * second on a copy, or undefined when the clip or bone is missing.
   */
  farthestSeconds(clipName: string, boneName: string): number | undefined {
    const key = `${clipName}\n${boneName}`;
    if (this.forwards.has(key)) return this.forwards.get(key);
    const clip = this.clips.get(clipName);
    let at: number | undefined;
    if (clip && Number.isFinite(clip.duration) && clip.duration > 0) try {
      const copy = this.root.clone(true), mixer = new AnimationMixer(copy), bone = copy.getObjectByName(boneName);
      if (bone) {
        mixer.clipAction(clip).play();
        const toModel = new Matrix4(), point = new Vector3();
        let far = -Infinity;
        for (let t = 0; t <= clip.duration + 1e-6; t += 1 / 30) {
          mixer.setTime(t); copy.updateMatrixWorld(true); toModel.copy(copy.matrixWorld).invert();
          const z = point.setFromMatrixPosition(bone.matrixWorld).applyMatrix4(toModel).z;
          if (z > far + 1e-6) { far = z; at = t; }
        }
      }
      mixer.stopAllAction(); mixer.uncacheRoot(copy);
    } catch { at = undefined; } // a model that cannot be copied or sampled: no strike, the cast plays as before
    this.forwards.set(key, at);
    return at;
  }
  private readonly forwards = new Map<string, number | undefined>();
  /**
   * Seconds into the clips `clipNames` played one after another at 1x at which `boneName` reaches farthest forward (the model
   * faces +z), sampled at 30 frames a second on a copy; undefined when a clip or the bone is missing.
   */
  reachSeconds(clipNames: readonly string[], boneName: string): number | undefined {
    const key = `${clipNames.join(',')}\n${boneName}`;
    if (this.reaches.has(key)) return this.reaches.get(key);
    const clips = clipNames.map(name => this.clips.get(name));
    let at: number | undefined;
    if (clips.length && clips.every(clip => clip && Number.isFinite(clip.duration) && clip.duration > 0)) try {
      const copy = this.root.clone(true), mixer = new AnimationMixer(copy), bone = copy.getObjectByName(boneName);
      if (bone) {
        const toModel = new Matrix4(), point = new Vector3();
        let far = -Infinity, before = 0;
        for (const clip of clips as AnimationClip[]) {
          mixer.stopAllAction(); mixer.clipAction(clip).play();
          for (let t = 0; t <= clip.duration + 1e-6; t += 1 / 30) {
            mixer.setTime(t); copy.updateMatrixWorld(true); toModel.copy(copy.matrixWorld).invert();
            const z = point.setFromMatrixPosition(bone.matrixWorld).applyMatrix4(toModel).z;
            if (z > far + 1e-6) { far = z; at = before + t; }
          }
          before += clip.duration;
        }
      }
      mixer.stopAllAction(); mixer.uncacheRoot(copy);
    } catch { at = undefined; }
    this.reaches.set(key, at);
    return at;
  }
  private readonly reaches = new Map<string, number | undefined>();
  /**
   * Seconds into the clips `clipNames` played one after another at which `boneName`, having risen above its height at their
   * start after `afterSeconds`, first comes back down to it (a leap's landing), sampled at 30 frames a second on a copy; or
   * undefined when it never does, or a clip or the bone is missing.
   */
  landedSeconds(clipNames: readonly string[], boneName: string, afterSeconds: number): number | undefined {
    const key = `${clipNames.join(',')}\n${boneName}\n${afterSeconds}`;
    if (this.landings.has(key)) return this.landings.get(key);
    const clips = clipNames.map(name => this.clips.get(name));
    let at: number | undefined;
    if (clips.length && clips.every(c => c && Number.isFinite(c.duration) && c.duration > 0)) try {
      const copy = this.root.clone(true), mixer = new AnimationMixer(copy), bone = copy.getObjectByName(boneName);
      if (bone) {
        const toModel = new Matrix4(), point = new Vector3();
        let start: number | undefined, risen = false, offset = 0;
        for (const clip of clips as AnimationClip[]) {
          // Played once and held on its last frame: a looping action would show the clip's first frame at its end.
          mixer.stopAllAction(); const action = mixer.clipAction(clip).reset().setLoop(LoopOnce, 1); action.clampWhenFinished = true; action.play();
          for (let t = 0; t <= clip.duration + 1e-6 && at === undefined; t += 1 / 30) {
            mixer.setTime(t); copy.updateMatrixWorld(true); toModel.copy(copy.matrixWorld).invert();
            const y = point.setFromMatrixPosition(bone.matrixWorld).applyMatrix4(toModel).y;
            start ??= y;
            if (offset + t <= afterSeconds) continue;
            if (y > start + 1e-6) risen = true;
            else if (risen) at = offset + t;
          }
          if (at !== undefined) break;
          offset += clip.duration;
        }
      }
      mixer.stopAllAction(); mixer.uncacheRoot(copy);
    } catch { at = undefined; } // a model that cannot be copied or sampled: no landing, the clips after the strike play at 1x
    this.landings.set(key, at);
    return at;
  }
  private readonly landings = new Map<string, number | undefined>();
  /**
   * Seconds into its cast clip at which that clip hides submesh `name` after showing it (manifest submesh visibility; the
   * frame the clip's own switch hides it, Powder's monkey leaving her hand), or undefined when it does not.
   */
  castHides(name: string): number | undefined {
    const clip = typeof this.names.cast === 'string' ? this.names.cast : undefined;
    const events = clip ? this.metadata.submeshVisibility?.events?.[clip.toLowerCase()] ?? this.metadata.submeshVisibility?.events?.[clip] : undefined;
    let shown = false;
    for (const event of [...(events ?? [])].sort((a, b) => a.frame - b.frame)) {
      if (event.show.includes(name)) shown = true;
      else if (shown && event.hide.includes(name)) return event.frame / SUBMESH_EVENT_FPS;
    }
    return undefined;
  }
  setForm(form?: 'front' | 'back'): void {
    if (this.form !== form) {
      this.form = form;
      this.revision = -1;
    }
  }
  /** The timed form's own entry while the form is on (manifest timedFormAnimations.enter), when the model carries it. */
  private timedFormEnter(): string | undefined {
    const name = this.submeshes?.formOn ? this.metadata.timedFormAnimations?.enter : undefined;
    return name && (this.clips.get(name)?.duration ?? 0) > 0 ? name : undefined;
  }
  /** The timed form's clip for `state` while the form is on (manifest timedFormAnimations), when the model carries it. */
  private timedFormName(state: ActionState): string | undefined {
    const set = this.metadata.timedFormAnimations;
    if (!set || !this.submeshes?.formOn) return undefined;
    const name = state === 'idle' ? set.idle : state === 'move' ? set.move
      : state === 'attack' ? (set.attackAlt && this.formAttacks % 2 === 1 ? set.attackAlt : set.attack) : undefined;
    return name && this.clips.has(name) ? name : undefined;
  }
  private nameFor(state: ActionState, form = this.form): string {
    const timed = this.timedFormName(state);
    if (timed) return timed;
    const formClip = form && (state === 'idle' || state === 'move' || state === 'attack')
      ? this.metadata.formAnimations?.[form]?.[state]
      : undefined;
    if (formClip && this.clips.has(formClip)) return formClip;
    return (this.names[state] as string | undefined) ?? state;
  }
  private findSequence(state: ActionState, clips?: readonly string[]): CastSequence | undefined {
    if (!clips?.length) return undefined;
    if (this.lastResolved && this.lastResolved.clips === clips) return this.lastResolved.sequence;
    const candidates: (CastSequence | undefined)[] = state === 'attack'
      ? [this.metadata.attackSequence]
      : state === 'cast'
        ? [
            this.metadata.castSequence,
            this.metadata.castVariants?.hero,
            this.metadata.castVariants?.star3,
            this.metadata.castVariants?.front,
            this.metadata.castVariants?.back,
            ...Object.values(this.metadata.castVariants?.branch ?? {}),
            ...(this.metadata.castVariants?.rotate ?? []).filter((r): r is CastSequence => typeof r !== 'string'),
          ]
        : [];
    for (const seq of candidates) {
      if (!seq) continue;
      const mains = Array.isArray(seq.main) ? seq.main : [seq.main as string];
      for (const main of mains) {
        const names = [seq.in, seq.hold, main, seq.out].filter((v): v is string => !!v);
        if (names.length === clips.length && names.every((n, i) => n === clips[i])) return seq;
      }
    }
    return undefined;
  }
  private parallel(sequence: CastSequence, main: AnimationClip, layers: readonly AnimationClip[]): ParallelStage {
    let byMain = this.stages.get(sequence);
    if (!byMain) this.stages.set(sequence, byMain = new Map());
    const key = [main.name, ...layers.map(c => c.name)].join('\u0000');
    let stage = byMain.get(key);
    if (!stage) byMain.set(key, stage = parallelStage(sequence, main, layers));
    return stage;
  }
  private startLayers(extras: ParallelStage['extras']): void {
    this.stopLayers();
    for (const { clip, weight } of extras) {
      const action = this.mixer.clipAction(clip);
      this.fadingLayers = this.fadingLayers.filter(a => a !== action);
      action.reset().setEffectiveWeight(weight).setEffectiveTimeScale(this.speed);
      action.setLoop(LoopOnce, 1);
      action.clampWhenFinished = true;
      action.play();
      this.layerActions.push(action);
    }
  }
  /** Fades the layers out with the action that replaces their stage, so their bones do not snap; no blend stops them. */
  private stopLayers(blend = 0): void {
    for (const action of this.layerActions) {
      if (blend > 0) { action.fadeOut(blend); this.fadingLayers.push(action); } else action.stop();
    }
    this.layerActions = [];
  }
  private dropFadedLayers(): void {
    for (const action of this.fadingLayers) action.stop();
    this.fadingLayers = [];
  }
  resolvePlayback(state: 'cast' | 'attack' | 'spawn' | 'finish', castIndex = 0, context: CastSelection = {}): ActionPlayback | null {
    if (state === 'finish') return this.finishPlayback();
    if (state === 'spawn') {
      const clip = this.names.spawn ? this.clips.get(this.names.spawn) : undefined;
      return clip && Number.isFinite(clip.duration) && clip.duration > 0 ? { clips: [this.names.spawn!], durationSeconds: clip.duration } : null;
    }
    if (state === 'cast' && this.names.cast === null) return null;
    const enter = state === 'cast' ? this.timedFormEnter() : undefined;
    if (enter) {
      const entering = this.formEntering; this.formEntering = false;
      // The cast that turned the form on plays its entry, then the form's idle. A recast while the form is on plays no
      // clip, so the form's idle goes on (fitted, Fable 2026-11-24).
      return entering ? { clips: [enter], durationSeconds: this.clips.get(enter)!.duration } : null;
    }
    // An attack with its own clip (an empowered one), when the model has that clip; else the usual attack (noted).
    if (state === 'attack' && context.attackSwing) {
      if (this.clipSeconds(context.attackSwing.clip) !== undefined) return this.swing(context.attackSwing, context.attackIntervalSeconds);
      MISSING_SWING_CLIPS.add(`${this.root.name || '(model)'} ${context.attackSwing.clip}`);
    }
    const form = context.form ?? this.form;
    const timeline = state === 'cast' ? this.timeline(form, context.starLevel) : undefined;
    if (timeline) return timeline;
    const timedAttack = state === 'attack' ? this.timedFormName('attack') : undefined;
    if (timedAttack) this.formAttacks++;
    const formAttack = state === 'attack' ? timedAttack ?? (form ? this.metadata.formAnimations?.[form]?.attack : undefined) : undefined;
    const sequence = state === 'cast'
      ? selectCastSequence(this.metadata, castIndex, context)
      : state === 'attack' && !(formAttack && this.clips.has(formAttack))
        ? this.metadata.attackSequence
        : undefined;
    // A clip list rotates by the rule's cast number (Ekko's three spell clips); unreported (0) plays the first.
    const main = sequence && (Array.isArray(sequence.main) ? sequence.main[Math.max(0, castIndex - 1) % sequence.main.length] : sequence.main as string);
    const names = sequence ? [sequence.in, sequence.hold, main, sequence.out].filter((v): v is string => !!v)
      : [timedAttack ?? this.nameFor(state, context.form)];
    const clips = names.map(name => this.clips.get(name));
    if (clips.some(c => !c || !Number.isFinite(c.duration) || c.duration <= 0)) return null;
    const layers = sequence?.layers?.map(name => this.clips.get(name)).filter((c): c is AnimationClip => !!c && Number.isFinite(c.duration) && c.duration > 0) ?? [];
    const maxLayerDuration = layers.reduce((m, c) => Math.max(m, c.duration), 0);
    const mainIndex = sequence && main ? (sequence.in ? 1 : 0) + (sequence.hold ? 1 : 0) : -1;
    const duration = clips.reduce((n, c, idx) => n + (idx === mainIndex ? Math.max(c!.duration, maxLayerDuration) : c!.duration), 0), interval = context.attackIntervalSeconds;
    // Fit the whole swing between observed attacks, leaving recovery time for the idle blend.
    // Two intervals still let a long clip restart before its ending on every attack (Mordekaiser).
    // A held cast (manifest holdSeconds) keeps its pose for its rule effect instead of the 2.5 s cap; its out is compressed.
    // A cast that a finish ends (CastFinish) holds its clip's last pose until the finish comes, at most waitSeconds.
    const finish = this.metadata.castFinish;
    const waits = state === 'cast' && !!finish && names.length === 1 && names[0] === finish.after && Number.isFinite(finish.waitSeconds);
    const hold = state === 'cast' ? sequence?.holdSeconds ?? (waits ? Math.max(finish!.waitSeconds, duration) : undefined) : undefined;
    const outSeconds = hold !== undefined && sequence?.out && clips.length > 1 ? clips[clips.length - 1]!.duration / HELD_CAST_OUT_SPEED : 0;
    const durationSeconds = hold !== undefined ? hold + outSeconds : state === 'cast' ? Math.min(2.5, Math.max(0.3, duration))
      : interval !== undefined && Number.isFinite(interval) && interval > 0 ? Math.min(duration, interval * 0.9) : duration;
    if (sequence) this.lastResolved = { clips: names, sequence };
    if (hold !== undefined) return { clips: names, durationSeconds, holdSeconds: hold };
    const strike = state === 'cast' ? this.strike(clips as AnimationClip[], names) : undefined;
    if (strike) return strike;
    const release = state === 'attack' && !sequence && !(formAttack && this.clips.has(formAttack)) ? this.release(clips[0]!, interval) : undefined;
    if (release) return { clips: names, durationSeconds: release.durationSeconds, release: release.release };
    return { clips: names, durationSeconds };
  }
  /**
   * An attack's own clip (AttackSwing): its downstroke lands hitSeconds after the start at the clip's own speed. A shorter
   * wind-up starts the clip that much into it (startSeconds), never sped up; a longer one slows the head to it. The rest
   * fits before the next attack (within 0.9 of the interval, as a plain attack), never slowed. An ability's hit does not
   * cut it before its downstroke (protectSeconds). Without a downstroke the clip plays as a plain attack does.
   */
  private swing({ clip: name, bone, hitSeconds }: AttackSwing, interval?: number): ActionPlayback {
    const duration = this.clipSeconds(name)!, room = interval !== undefined && Number.isFinite(interval) && interval > 0 ? interval * 0.9 : undefined;
    const hit = this.downstrokeSeconds(name, bone);
    if (hit === undefined || !(hitSeconds >= 0) || !(hit > 0) || hit >= duration) return { clips: [name], durationSeconds: room !== undefined ? Math.min(duration, room) : duration };
    const start = Math.max(0, hit - hitSeconds), headSpeed = Math.min(1, hit / hitSeconds), at = (hit - start) / headSpeed, tail = duration - hit;
    const left = (room ?? duration) - at, tailSpeed = left > 0 ? Math.max(1, tail / left) : Math.max(1, tail / 0.05);
    return { clips: [name], durationSeconds: at + tail / tailSpeed, protectSeconds: at, ...(start > 0 ? { startSeconds: start } : {}),
      release: { atSeconds: at, headSpeed, tailSpeed } };
  }
  /**
   * When in a clip `boneName`, after its highest point, first comes down to within a tenth of its travel above its lowest
   * point (a downward swing's moment of contact; model space, sampled at 30 per second on a copy). Undefined without the
   * clip or the bone. Cached per clip and bone.
   */
  downstrokeSeconds(clipName: string, boneName: string): number | undefined {
    const key = `${clipName}\n${boneName}`;
    if (this.downstrokes.has(key)) return this.downstrokes.get(key);
    const clip = this.clips.get(clipName);
    let at: number | undefined;
    if (clip && Number.isFinite(clip.duration) && clip.duration > 0) try {
      const copy = this.root.clone(true), mixer = new AnimationMixer(copy), bone = copy.getObjectByName(boneName);
      if (bone) {
        mixer.clipAction(clip).play();
        const toModel = new Matrix4(), point = new Vector3(), heights: number[] = [];
        for (let t = 0; t <= clip.duration + 1e-6; t += 1 / 30) {
          mixer.setTime(t); copy.updateMatrixWorld(true); toModel.copy(copy.matrixWorld).invert();
          heights.push(point.setFromMatrixPosition(bone.matrixWorld).applyMatrix4(toModel).y);
        }
        const top = heights.indexOf(Math.max(...heights)), low = Math.min(...heights.slice(top)), high = heights[top]!;
        const near = low + (high - low) / 10, index = heights.findIndex((h, i) => i > top && h <= near);
        if (index > 0 && high > low) at = index / 30;
      }
      mixer.stopAllAction(); mixer.uncacheRoot(copy);
    } catch { at = undefined; } // a model that cannot be copied or sampled: the clip plays as a plain attack
    this.downstrokes.set(key, at);
    return at;
  }
  private readonly downstrokes = new Map<string, number | undefined>();
  /**
   * The original lets go after windupRatio of the attack interval; the clip's head runs up to its release frame in that
   * time, then the rest plays at 1× (faster only if the next attack would cut it off) and the unit returns to idle.
   */
  private release(clip: AnimationClip, interval?: number) {
    const data = this.metadata.attackRelease, at = attackReleaseSeconds(data, interval);
    if (!data || at === undefined || !(data.clipSeconds < clip.duration)) return undefined;
    const tail = clip.duration - data.clipSeconds;
    const room = (interval !== undefined && Number.isFinite(interval) && interval > 0 ? interval : data.baseIntervalSeconds) * 0.9 - at;
    const tailSpeed = room > 0 ? Math.max(1, tail / room) : Math.max(1, tail / 0.05);
    return { durationSeconds: at + tail / tailSpeed, release: { atSeconds: at, headSpeed: data.clipSeconds / at, tailSpeed } };
  }
  /**
   * A cast whose strike the rules settle a fixed number of ticks after it (CastStrike): the first clip's head runs up to the
   * strike frame in that time; with a landing, the clips from the strike to the landing run up to it by its time; the rest
   * plays at 1x. Only speed-ups: a strike already on or before its tick plays at 1x up to it, and a landing already on or
   * before its time plays at 1x after the strike.
   */
  private strike(clips: readonly AnimationClip[], names: readonly string[]): ActionPlayback | undefined {
    const data = this.metadata.castStrike;
    if (data?.clip !== undefined || data?.later) return data && data.ticks > 0 ? this.laterStrike(clips, names, data) : undefined;
    const first = clips[0];
    if (!data || !first || !(data.ticks > 0)) return undefined;
    const found = this.farthestSeconds(first.name, data.bone), tick = data.ticks / 20;
    if (found === undefined || !(found < first.duration)) return undefined;
    // The strike: on its tick when the clip reaches it later; else the clip plays at 1x up to it.
    const hit = found, at = Math.min(tick, hit), total = clips.reduce((n, c) => n + c.duration, 0);
    const landing = data.land ? this.landedSeconds(names, data.land.bone, hit) : undefined;
    const settle = landing !== undefined && data.land && data.land.seconds > at && (landing - hit) / (data.land.seconds - at) > 1
      ? { seconds: data.land.seconds - at, speed: (landing - hit) / (data.land.seconds - at) } : undefined;
    if (!settle && !(hit > tick)) return undefined;
    const release = { atSeconds: at, headSpeed: at > 0 ? hit / at : 1, tailSpeed: 1, ...(settle ? { settle } : {}) };
    return { clips: names, durationSeconds: settle ? data.land!.seconds + (total - landing!) : at + (total - hit), release };
  }
  /**
   * The cast's timeline for this form and star (CastTimeline), as a playback: each clip at the speed that fits it between
   * its `at` and `until`, its last pose held up to the next `at`. Undefined when none applies or a clip is missing.
   */
  private timeline(form: 'front' | 'back' | undefined, starLevel: number | undefined): ActionPlayback | undefined {
    const data = this.metadata.castTimeline;
    if (!data?.stages.length || (data.form !== undefined && data.form !== form)) return undefined;
    if (data.belowStar !== undefined && (starLevel ?? 1) >= data.belowStar) return undefined;
    const clips = data.stages.map(stage => this.clips.get(stage.clip));
    if (clips.some(clip => !clip || !(clip.duration > 0))) return undefined;
    // Where each stage starts and how fast it plays: a strike stage starts so its farthest frame comes on its time.
    const placed: { at: number; until: number; speed: number }[] = [];
    for (const [i, stage] of data.stages.entries()) {
      const raw = clips[i]!.duration, speed = stage.speed ?? (stage.until > stage.at ? raw / (stage.until - stage.at) : NaN);
      const found = stage.strike ? this.farthestSeconds(stage.clip, stage.strike.bone) : undefined;
      if (stage.strike && found === undefined) return undefined;
      const at = stage.strike ? stage.strike.at - found! / speed : stage.at;
      placed.push({ at, until: stage.until, speed });
    }
    if (placed[0]!.at !== 0 || placed.some((stage, i) => !(stage.speed > 0) || !(stage.until > stage.at) || (i > 0 && stage.at < placed[i - 1]!.at))) return undefined;
    // Each stage runs from its start to the next one's (cut, or holding its last pose); the last to its `until`.
    return { clips: data.stages.map(stage => stage.clip), durationSeconds: placed[placed.length - 1]!.until,
      stages: placed.map((stage, i) => ({ speed: stage.speed, pad: (i + 1 < placed.length ? placed[i + 1]!.at : stage.until) - stage.at - clips[i]!.duration / stage.speed })) };
  }
  /**
   * CastStrike with `clip` or `later`: the strike frame in its own clip of the sequence (none in a sequence without that clip).
   * Played at 1x it would land at `hit`; before the rules' tick, with `later`, the unit stands idle for the difference and the
   * clips then play at 1x, so the frame lands on the tick. Otherwise the cast plays as without a strike.
   */
  private laterStrike(clips: readonly AnimationClip[], names: readonly string[], data: NonNullable<CastMetadata['castStrike']>): ActionPlayback | undefined {
    const index = data.clip === undefined ? 0 : names.indexOf(data.clip), clip = clips[index];
    if (index < 0 || !clip) return undefined;
    const found = this.farthestSeconds(clip.name, data.bone);
    if (found === undefined || !(found < clip.duration)) return undefined;
    const hit = clips.slice(0, index).reduce((n, c) => n + c.duration, 0) + found, tick = data.ticks / 20;
    const total = clips.reduce((n, c) => n + c.duration, 0);
    if (!data.later || !(hit < tick)) return undefined;
    return { clips: names, durationSeconds: tick - hit + total, leadSeconds: tick - hit };
  }
  /** The clips of the cast's finish (CastFinish): the strike owns its window, the settle gives way (held-cast timing at 1x). */
  private finishPlayback(): ActionPlayback | null {
    const finish = this.metadata.castFinish;
    if (!finish) return null;
    const usable = (name?: string) => { const clip = name ? this.clips.get(name) : undefined; return clip && Number.isFinite(clip.duration) && clip.duration > 0 ? clip : undefined; };
    const strike = usable(finish.strike), settle = usable(finish.settle);
    if (!strike || (finish.settle && !settle)) return null;
    const clips = settle ? [finish.strike, finish.settle!] : [finish.strike];
    this.lastResolved = { clips, sequence: { main: finish.strike, ...(settle ? { out: finish.settle } : {}), holdSeconds: strike.duration } };
    this.finishClips = clips;
    return { clips, durationSeconds: strike.duration + (settle?.duration ?? 0), holdSeconds: strike.duration };
  }
  private play(clip: AnimationClip, loop: boolean, blend: number): void {
    const next = this.mixer.clipAction(clip), previous = this.active;
    next.reset().setEffectiveWeight(1).setEffectiveTimeScale(this.speed);
    next.setLoop(loop ? LoopRepeat : LoopOnce, loop ? Infinity : 1);
    next.clampWhenFinished = !loop;
    next.play();
    if (previous && previous !== next) next.crossFadeFrom(previous, blend, false);
    this.active = next;
    this.heldSeconds = 0;
    this.switchSubmeshes();
  }
  /**
   * Hold (or release) the manifest's status pose. It eases in and out over its blendSeconds, and only shows while the
   * unit idles or moves: an attack or cast plays whole, then the pose returns.
   */
  setStatusPose(on: boolean): void {
    const pose = this.metadata.statusPose;
    if (!pose) return;
    if (!this.pose) {
      if (!on) return;
      const source = this.clips.get(pose.clip);
      if (!source) return;
      const parts = poseParts(pose, source).map(({ clip, weight }) => {
        const action = this.mixer.clipAction(clip);
        action.setLoop(LoopRepeat, Infinity).setEffectiveTimeScale(0).setEffectiveWeight(0).play();
        return { action, weight };
      });
      if (!parts.length) return;
      this.pose = { on, fraction: 0, parts };
    }
    this.pose.on = on;
  }
  /**
   * Turn the model's timed form (TIMED_FORMS) on or off; it shows over every clip until turned off. With the manifest's
   * timedFormClips, turning it on plays the entry clip on the form's bones (over whatever the body plays), and turning it
   * off plays the exit clip there first and hides the form when that ends. With the form's own whole-body entry
   * (timedFormAnimations.enter), turning it on leaves the entry to the cast that turned it on (resolvePlayback) instead.
   * `immediate` (a new combat or a rewind) turns it off at once, with no clip.
   */
  setTimedForm(on: boolean, immediate = false): void {
    if (!this.submeshes) return;
    this.stopFormClip();
    this.formEntering = false;
    const was = this.submeshes.formOn;
    if (on) {
      this.submeshes.setForm(true);
      if (!immediate && !was && this.timedFormEnter()) this.formEntering = true;
      else if (!immediate) this.startFormClip(this.metadata.timedFormClips?.enter, false);
    } else if (immediate || !this.submeshes.formOn || !this.startFormClip(this.metadata.timedFormClips?.exit, true)) this.submeshes.setForm(false);
    if (was !== this.submeshes.formOn) this.formChanged();
    this.switchSubmeshes();
  }
  /** The form showed or hid: an idle or move loop changes to the clip of the form it is now in (attacks and casts play out). */
  private formChanged(): void {
    if (!this.submeshes?.formOn) this.formAttacks = 0;
    if (this.baseState !== 'idle' && this.baseState !== 'move') return;
    const clip = this.clips.get(this.nameFor(this.baseState));
    if (clip && this.active?.getClip() !== clip) this.play(clip, true, FORM_LOOP_BLEND);
  }
  /** The named clip cut to the tracks of the bones that skin the form's submeshes (null when it has none of them). */
  private formTracks(name: string): AnimationClip | null {
    if (this.formClips.has(name)) return this.formClips.get(name)!;
    const source = this.clips.get(name), bones = this.submeshes?.formBones();
    const tracks = source && bones?.size ? source.tracks.filter(track => bones.has(PropertyBinding.parseTrackName(track.name).nodeName)) : [];
    const clip = tracks.length ? new AnimationClip(`${name}:form`, source!.duration, tracks) : null;
    this.formClips.set(name, clip);
    return clip;
  }
  private startFormClip(name: string | undefined, exit: boolean): boolean {
    const clip = name ? this.formTracks(name) : null;
    if (!clip || !(clip.duration > 0)) return false;
    const action = this.mixer.clipAction(clip);
    action.reset().setLoop(LoopOnce, 1).setEffectiveTimeScale(1).setEffectiveWeight(FORM_CLIP_WEIGHT);
    action.clampWhenFinished = true;
    action.play();
    this.formClip = { action, left: clip.duration, share: 1, exit };
    return true;
  }
  private stopFormClip(): void {
    this.formClip?.action.stop();
    this.formClip = undefined;
  }
  private updateFormClip(seconds: number): void {
    const clip = this.formClip;
    if (!clip) return;
    if (clip.left > 0) { clip.left -= seconds; if (clip.left > 0) return; }
    if (clip.exit) { this.stopFormClip(); this.submeshes?.setForm(false); this.formChanged(); this.switchSubmeshes(); return; }
    // The entry clip ends in the form's spread pose: hand its bones back to the body's clip over FORM_CLIP_FADE.
    clip.share = Math.max(0, clip.share - seconds / FORM_CLIP_FADE);
    if (clip.share <= 0) { this.stopFormClip(); return; }
    clip.action.setEffectiveWeight(clip.share >= 1 ? FORM_CLIP_WEIGHT : clip.share / (1 - clip.share));
  }
  /** The status pose's share of its bones right now (0 when there is none). */
  get statusPoseFraction(): number { return this.pose?.fraction ?? 0; }
  private updatePose(seconds: number): void {
    const pose = this.pose;
    if (!pose) return;
    const target = pose.on && (this.baseState === 'idle' || this.baseState === 'move') ? 1 : 0;
    const blend = this.metadata.statusPose?.blendSeconds ?? 0.2;
    pose.fraction = blend > 0 ? (target > pose.fraction ? Math.min(target, pose.fraction + seconds / blend) : Math.max(target, pose.fraction - seconds / blend)) : target;
    for (const { action, weight } of pose.parts) {
      const share = pose.fraction * weight;
      action.setEffectiveWeight(share >= 1 ? 1e4 : share / (1 - share));
    }
  }
  apply(output: ActionOutput): boolean {
    if (this.revision === output.revision) return !!this.active;
    this.revision = output.revision;
    this.baseState = output.state;
    this.lead = undefined;
    const playback = output.playback ?? ((output.state === 'cast' || output.state === 'attack') ? this.resolvePlayback(output.state) : undefined);
    // Absent casts leave both the active action and its playback time unchanged.
    if (playback === null) return !!this.active;
    // A late strike (CastStrike `later`): the unit stands idle first, then the cast starts as it would have.
    if (playback?.leadSeconds !== undefined && playback.leadSeconds > 0) {
      const idle = this.clips.get(this.nameFor('idle'));
      if (playback.clips.some(name => !this.clips.has(name))) return !!this.active;
      this.queue = []; this.stageLeft = 0; this.speed = 1; this.timing = undefined; this.releaseLeft = 0; this.tailSpeed = 1;
      this.settleLeft = 0; this.settleSpeed = 1; this.stage = undefined; this.stageIndex = 0;
      this.dropFadedLayers(); this.stopLayers(output.blendSeconds);
      if (idle) this.play(idle, true, output.blendSeconds);
      const { leadSeconds, ...rest } = playback;
      // The clips then take their own time at 1x (summed again, not the duration less the lead, so the speed is exactly 1).
      const own = rest.clips.reduce((n, name) => n + this.clips.get(name)!.duration, 0);
      this.lead = { left: leadSeconds, output: { ...output, playback: { ...rest, durationSeconds: own } } };
      return !!this.active;
    }
    return this.start(output, playback);
  }
  /** Starts `playback` (or the state's own clip) now: the body of apply once a new output is taken. */
  private start(output: ActionOutput, playback: ActionPlayback | undefined): boolean {
    const sequence = playback?.clips.map(name => this.clips.get(name));
    if (sequence?.some(c => !c)) return !!this.active;
    const clip = sequence?.[0] ?? this.clips.get(this.nameFor(output.state));
    this.queue = []; this.stageLeft = 0; this.speed = 1; this.timing = undefined; this.releaseLeft = 0; this.tailSpeed = 1;
    this.settleLeft = 0; this.settleSpeed = 1;
    if (!clip) return !!this.active;
    // Preserve only an actual continuous loop: a shared clip may still be playing once for attack/cast.
    if (output.loop && this.active === this.mixer.clipAction(clip) && this.active.loop === LoopRepeat
      && this.active.repetitions === Infinity && this.active.isRunning()) return true;
    this.dropFadedLayers();
    this.stopLayers(output.blendSeconds);
    const seqDef = playback ? this.findSequence(output.state, playback.clips) : undefined;
    const layers = seqDef?.layers?.map(name => this.clips.get(name)).filter((c): c is AnimationClip => !!c && Number.isFinite(c.duration) && c.duration > 0) ?? [];
    const mainStage = seqDef ? (seqDef.in ? 1 : 0) + (seqDef.hold ? 1 : 0) : -1;
    this.stage = undefined; this.stageIndex = 0;
    if (sequence && playback && seqDef && layers.length && mainStage >= 0 && sequence[mainStage]) {
      this.stage = { ...this.parallel(seqDef, sequence[mainStage]!, layers), index: mainStage };
    }
    const atMain = this.stage?.index === 0;
    if (sequence && playback) {
      const raw = sequence.map((c, idx) => idx === this.stage?.index ? this.stage.duration : c!.duration);
      this.speed = raw.reduce((a, b) => a + b, 0) / playback.durationSeconds;
      this.timing = playback.stages?.length === raw.length
        ? { speeds: playback.stages.map(stage => stage.speed), pads: playback.stages.map(stage => stage.pad) }
        : heldTiming(raw, playback, !!seqDef?.out);
      if (this.timing) this.speed = this.timing.speeds[0];
      this.queue = sequence.slice(1) as AnimationClip[];
      this.stageLeft = this.stageSeconds(0, atMain ? this.stage!.duration : clip.duration);
    }
    const release = playback?.release;
    if (release && sequence?.length && !this.stage && !this.timing) {
      this.speed = release.headSpeed; this.tailSpeed = release.tailSpeed;
      this.releaseLeft = release.atSeconds;
      this.settleLeft = release.settle?.seconds ?? 0; this.settleSpeed = release.settle?.speed ?? release.tailSpeed;
      // A cast's first clip of several (CastStrike): after its head, the rest of it plays at the settle speed while that lasts,
      // then at the tail speed; then the next clip.
      this.stageLeft = sequence.length === 1 ? 0 : this.afterRelease(Math.max(0, clip.duration - release.atSeconds * release.headSpeed));
    }
    // A sped-up head is short (0.1–0.2 s): the crossfade from the previous pose may take at most half of it.
    // A finish's strike cuts in at once: Irelia's cast clip carries her blades under the board, and a crossfade from it drew
    // them rising up through the board.
    const blend = playback && playback.clips === this.finishClips ? 0
      : this.releaseLeft > 0 ? Math.min(output.blendSeconds, this.releaseLeft / 2) : output.blendSeconds;
    this.play(atMain ? this.stage!.primary : clip, output.loop, blend);
    if (atMain) this.startLayers(this.stage!.extras);
    // A swing that starts into its clip (AttackSwing's shorter wind-up).
    if (playback?.startSeconds && sequence?.length === 1 && !this.stage) this.active!.time = Math.min(playback.startSeconds, clip.duration);
    return true;
  }
  private stageSeconds(index: number, raw: number): number {
    return raw / this.speed + (this.timing?.pads[index] ?? 0);
  }
  /** Seconds a clip span of `raw` takes from the end of the release: at the settle speed while that lasts, then the tail speed. */
  private afterRelease(raw: number): number {
    const settled = this.settleLeft * this.settleSpeed;
    return raw <= settled ? raw / this.settleSpeed : this.settleLeft + (raw - settled) / this.tailSpeed;
  }
  /** Seconds a clip span of `raw` takes from now, the settle (if any) still running at the current speed. */
  private fromNow(raw: number): number {
    const settled = this.settleLeft * this.speed;
    return raw <= settled ? raw / this.speed : this.settleLeft + (raw - settled) / this.tailSpeed;
  }
  update(seconds: number): void {
    if (!Number.isFinite(seconds) || seconds < 0) throw new Error('invalid-delta');
    this.formEntering = false;
    this.updatePose(seconds);
    this.updateFormClip(seconds);
    // A late strike's idle lead (CastStrike `later`): the cast starts when it runs out.
    if (this.lead) {
      if (seconds < this.lead.left) { this.mixer.update(seconds); this.lead.left -= seconds; this.switchSubmeshes(); return; }
      this.mixer.update(this.lead.left); seconds -= this.lead.left;
      const { output } = this.lead; this.lead = undefined;
      this.start({ ...output, blendSeconds: Math.min(output.blendSeconds, 0.1) }, output.playback);
    }
    if (this.releaseLeft > 0) {
      if (seconds < this.releaseLeft) { this.mixer.update(seconds); this.releaseLeft -= seconds; this.switchSubmeshes(); return; }
      this.mixer.update(this.releaseLeft); seconds -= this.releaseLeft; this.releaseLeft = 0;
      this.speed = this.settleLeft > 0 ? this.settleSpeed : this.tailSpeed; this.active?.setEffectiveTimeScale(this.speed);
    }
    // The next stage end and the settle's end, whichever comes first, until this update's time runs out.
    for (;;) {
      const toSettle = this.settleLeft > 0 ? this.settleLeft : Infinity, toStage = this.stageLeft > 0 ? this.stageLeft : Infinity;
      const step = Math.min(toSettle, toStage);
      if (!(seconds >= step)) break;
      this.mixer.update(step); seconds = Math.max(0, seconds - step);
      if (this.settleLeft > 0) this.settleLeft = toSettle <= toStage ? 0 : this.settleLeft - step;
      if (this.stageLeft > 0) this.stageLeft = toStage <= toSettle ? 0 : this.stageLeft - step;
      if (toSettle <= toStage) { this.speed = this.tailSpeed; this.active?.setEffectiveTimeScale(this.speed); }
      if (toStage > toSettle) continue;
      const next = this.queue.shift();
      if (next) {
        const index = ++this.stageIndex, stage = this.stage;
        const atMain = stage?.index === index;
        if (stage && index === stage.index + 1) this.stopLayers(0.08);
        if (this.timing) this.speed = this.timing.speeds[index] ?? this.speed;
        this.play(atMain ? stage.primary : next, false, 0.08);
        if (atMain) this.startLayers(stage.extras);
        const raw = atMain ? stage.duration : next.duration;
        this.stageLeft = this.settleLeft > 0 ? this.fromNow(raw) : this.stageSeconds(index, raw);
      } else {
        // A sequence ending on its parallel stage holds the layers' last pose with the main one until the next action.
        this.stageLeft = 0;
      }
    }
    const last = this.active, from = last?.time ?? 0;
    this.mixer.update(seconds);
    if (this.stageLeft > 0) this.stageLeft -= seconds;
    if (this.settleLeft > 0) this.settleLeft -= seconds;
    if (last && last === this.active && last.loop === LoopOnce)
      this.heldSeconds += Math.max(0, from + seconds * last.timeScale - last.getClip().duration);
    this.switchSubmeshes();
  }
  dispose(): void { this.lead = undefined; this.stopFormClip(); for (const part of this.pose?.parts ?? []) part.action.stop(); this.pose = undefined; this.stopLayers(); this.dropFadedLayers(); this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.root); this.active = undefined; this.queue = []; this.stageLeft = 0; this.releaseLeft = 0; this.settleLeft = 0; }
}
