import type { ActionState } from './contracts';

/** Structural subset of combat-replay-view events; extra replay fields are ignored. */
export type AnimationEvent =
  | { type: 'movement' | 'death' | 'unitRevived'; unitId: string }
  | { type: 'attack'; attackerId: string }
  | { type: 'cast'; sourceId: string }
  | { type: 'heal'; targetId: string }
  | { type: 'packetDamage'; sourceId: string; targetId: string; hit: boolean; hpDamage: number; absorbed: number;
      /** Display provenance (combat-replay-view PacketOrigin); an ability's packet flinches a unit mid-swing, an attack's does not. */
      sourceKind?: string; delivery?: string };
/** A packet that interrupts a swing or a run with a flinch: ability damage, told by its display provenance. */
export const isForcefulPacket = (event: Extract<AnimationEvent, { type: 'packetDamage' }>): boolean =>
  event.sourceKind === 'ability' || event.delivery === 'ability-direct' || event.delivery === 'ability-periodic';
/**
 * `holdSeconds` (optional): only this opening part of a cast owns its window; after it the cast's ending (its out clip)
 * gives way to the unit's next swing or run. Without it the whole duration is protected.
 * `release`: the clips played in steps of speed so a frame lands `atSeconds` after the start (`headSpeed` up to it, then
 * `tailSpeed`, never below 1, for the rest); see AttackRelease. `settle`, when set, comes between the two: for `seconds`
 * after `atSeconds` the clips play at its `speed`, then at `tailSpeed` (CastStrike's landing).
 */
export interface ActionPlayback { clips: readonly string[]; durationSeconds: number; holdSeconds?: number;
  /** A cast played at its own pace that owns its window only this long (CastMetadata.castYieldSeconds): after it, the next
   * swing or run may cut its ending, as a held cast's ending may. Unlike holdSeconds, nothing is sped up. */
  yieldAfterSeconds?: number;
  /** A swing: an ability's hit does not cut this opening part (up to its impact, when its hit or shot shows); after it, it does. */
  protectSeconds?: number;
  release?: { atSeconds: number; headSpeed: number; tailSpeed: number; settle?: { seconds: number; speed: number } };
  /** Each clip's own speed and the seconds its last pose is held after it (a cast timeline, CastTimeline); parallel to `clips`. */
  stages?: readonly { speed: number; pad: number }[]
  /** Seconds the unit stands idle before the clips start (CastStrike `later`); `durationSeconds` includes them. */
  leadSeconds?: number }
/** `spawn`: the model's rise clip (shown in the cast state), null when it has none. */
/** The cast's own number comes from the rule's cast event (the resolver reads it); this state machine counts nothing. */
/** `finish`: the clips the unit's cast ends with when the rules end its effect (CastFinish), null when its model has none. */
export type ResolveActionPlayback = (state: 'cast' | 'attack' | 'spawn' | 'finish') => ActionPlayback | null;
export interface ActionOutput { state: ActionState; previous: ActionState; blendSeconds: number; loop: boolean; revision: number; playback?: ActionPlayback }
export interface ActionConfig { blendSeconds?: number; durations?: Partial<Record<Exclude<ActionState, 'idle' | 'death'>, number>>; resolvePlayback?: ResolveActionPlayback;
  /** The unit's observed attack interval (seconds), when known: sets how long a held swing waits at most (ATTACK_HOLD_FALLBACK). */
  attackInterval?: () => number | undefined;
  /** This unit stays in its attack pose between swings (attack-hold.ts ATTACK_HOLD_UNITS). */
  holdAttack?: boolean }
/**
 * A unit that holds its attack (holdAttack) stays on its finished swing's last pose while it keeps attacking: the next
 * attack swings again, and a run, cast, control or death leaves the pose at once. With no next attack it returns to idle
 * only after a long fallback: ATTACK_HOLD_FALLBACK × the observed interval, at least ATTACK_HOLD_MIN_SECONDS, so a slow
 * attacker keeps its weapon up between swings. Both numbers are fitted, not original data.
 */
export const ATTACK_HOLD_FALLBACK = 2, ATTACK_HOLD_MIN_SECONDS = 3;
const defaults = { move: 0.2, attack: 0.45, cast: 0.3, hit: 0.15 };
/** Pure visual clock, independent of rules, AnimationMixer, Phaser and DOM. */
export class UnitActionState {
  private state: ActionState = 'idle';
  private previous: ActionState = 'idle';
  private remaining = 0;
  private revision = 0;
  private blend: number;
  private durations: typeof defaults;
  private resolvePlayback?: ResolveActionPlayback;
  private playback?: ActionPlayback;
  /** Crowd control (presentation): the flinch pose is held until recover(), and no event but death moves it. */
  private held = false;
  /** A finished swing holding its last pose for the next attack (holdAttack). */
  private holding = false;
  private holdAttack: boolean;
  /** Seconds the crossfade into a cast takes, when it is not the usual blend (setCastBlend). */
  private castBlend?: number;
  private attackInterval?: () => number | undefined;
  constructor(readonly unitId: string, config: ActionConfig = {}) {
    this.blend = config.blendSeconds ?? 0.12;
    this.durations = { ...defaults, ...config.durations };
    this.resolvePlayback = config.resolvePlayback;
    this.attackInterval = config.attackInterval;
    this.holdAttack = config.holdAttack ?? false;
    if (![this.blend, ...Object.values(this.durations)].every(n => Number.isFinite(n) && n >= 0)) throw new Error('invalid-action-config');
  }
  /** True while a stun holds the flinch pose (stun()). */
  get stunned(): boolean { return this.held; }
  get output(): ActionOutput {
    return { state: this.state, previous: this.previous, blendSeconds: this.state === 'cast' && this.castBlend !== undefined ? this.castBlend : this.blend,
      loop: this.state === 'idle' || this.state === 'move', revision: this.revision,
      ...(this.playback ? { playback: this.playback } : {}) };
  }
  setPlaybackResolver(resolve: ResolveActionPlayback): void { this.resolvePlayback = resolve; }
  setAttackInterval(interval: () => number | undefined): void { this.attackInterval = interval; }
  setHoldAttack(hold: boolean): void { this.holdAttack = hold; }
  /** The crossfade into this unit's casts, in seconds (undefined: the usual blend). A cast that must show its first pose at once takes 0. */
  setCastBlend(seconds: number | undefined): void {
    if (seconds !== undefined && !(Number.isFinite(seconds) && seconds >= 0)) throw new Error('invalid-action-config');
    this.castBlend = seconds;
  }
  /** True while a finished swing holds its last pose for the next attack. */
  get holdingAttack(): boolean { return this.holding; }
  /** A summon rising (it appears or is revived) plays its spawn clip once, when its model names one. */
  spawn(): ActionOutput {
    const playback = this.resolvePlayback?.('spawn');
    if (!playback || this.state === 'death') return this.output;
    if (!playback.clips.length || !Number.isFinite(playback.durationSeconds) || playback.durationSeconds <= 0) throw new Error('invalid-playback');
    this.playback = playback;
    this.previous = this.state; this.state = 'cast'; this.revision++; this.remaining = playback.durationSeconds;
    return this.output;
  }
  /**
   * The rules ended the effect of the unit's cast (CastFinish): its finish plays now, in place of the cast or of whatever
   * followed it. A unit without one, a dead unit or a controlled one changes nothing.
   */
  finishCast(): ActionOutput {
    if (this.state === 'death' || this.held) return this.output;
    const playback = this.resolvePlayback?.('finish');
    if (!playback) return this.output;
    if (!playback.clips.length || !Number.isFinite(playback.durationSeconds) || playback.durationSeconds <= 0
      || playback.holdSeconds !== undefined && !(Number.isFinite(playback.holdSeconds) && playback.holdSeconds >= 0 && playback.holdSeconds <= playback.durationSeconds)) throw new Error('invalid-playback');
    this.playback = playback; this.holding = false;
    this.previous = this.state; this.state = 'cast'; this.revision++; this.remaining = playback.durationSeconds;
    return this.output;
  }
  private enter(state: ActionState): void {
    let playback: ActionPlayback | undefined;
    if (state === 'cast' || state === 'attack') {
      const resolved = this.resolvePlayback?.(state);
      if (resolved === null) return;
      playback = resolved;
      if (playback && (!playback.clips.length || !Number.isFinite(playback.durationSeconds) || playback.durationSeconds <= 0
        || playback.holdSeconds !== undefined && !(Number.isFinite(playback.holdSeconds) && playback.holdSeconds >= 0 && playback.holdSeconds <= playback.durationSeconds)
        || playback.yieldAfterSeconds !== undefined && !(Number.isFinite(playback.yieldAfterSeconds) && playback.yieldAfterSeconds >= 0 && playback.yieldAfterSeconds <= playback.durationSeconds))) throw new Error('invalid-playback');
    }
    this.playback = playback; this.holding = false;
    this.previous = this.state; this.state = state; this.revision++;
    this.remaining = state === 'death' ? Infinity : state === 'idle' ? 0 : playback?.durationSeconds ?? this.durations[state];
  }
  consume(event: AnimationEvent): ActionOutput {
    // Ownership follows replay event semantics, not the presence of sourceId.
    let id: string;
    switch (event.type) {
      case 'movement': case 'death': case 'unitRevived': id = event.unitId; break;
      case 'attack': id = event.attackerId; break;
      case 'cast': id = event.sourceId; break;
      case 'packetDamage': case 'heal': id = event.targetId; break;
    }
    if (id !== this.unitId) return this.output;
    if (event.type === 'unitRevived') { if (this.state === 'death') { this.enter('idle'); this.spawn(); } return this.output; }
    if (this.state === 'death') return this.output;
    // Stunned: the held flinch outlasts every swing, run or packet until the control ends (death still lands).
    if (this.held && event.type !== 'death') return this.output;
    // Resolved casts own their visual window, so incidental hits cannot cut off the ending.
    // A held cast (holdSeconds) protects only its pose, and a yielding one (yieldAfterSeconds) its opening; the ending gives way
    // to the next swing or run.
    const owned = this.playback?.holdSeconds ?? this.playback?.yieldAfterSeconds;
    if (this.state === 'cast' && this.playback && ['movement', 'attack', 'packetDamage'].includes(event.type)
      && !(event.type !== 'packetDamage' && owned !== undefined
        && this.playback.durationSeconds - this.remaining >= owned)) return this.output;
    // A swing is not flinched before its impact (protectSeconds): the rules already settled that it lands. Its follow-through
    // can be; a stun, a death or the rules cancelling the swing stop it at once (stun, interrupt, death).
    if (event.type === 'packetDamage' && this.state === 'attack' && this.playback?.protectSeconds !== undefined
      && this.playback.durationSeconds - this.remaining < this.playback.protectSeconds) return this.output;
    // A basic attack's hit shows only on a unit at rest: a swing or run cut by every incoming packet snaps back to idle
    // mid-clip. An ability's hit cuts a swing or a run (the unit is struck by a skill), never a cast.
    if (event.type === 'packetDamage' && this.state !== 'idle' && this.state !== 'hit' && (this.state === 'cast' || !isForcefulPacket(event))) return this.output;
    // The next step of a run extends it; restarting it would rewind the looping clip at every cell.
    if (event.type === 'movement' && this.state === 'move') { this.remaining = this.durations.move; return this.output; }
    switch (event.type) {
      case 'death': this.held = false; this.enter('death'); break;
      case 'movement': this.enter('move'); break;
      case 'attack': this.enter('attack'); break;
      case 'cast': this.enter('cast'); break;
      case 'packetDamage': if (event.hit && event.hpDamage + event.absorbed > 0) this.enter('hit'); break;
      case 'heal': break; // Healing has no dedicated action and does not interrupt one.
    }
    return this.output;
  }
  /** Crowd control (presentation): drops a swing, cast, run or flinch back to idle; death stays. */
  interrupt(): ActionOutput {
    if (this.held) return this.recover();
    if (this.state !== 'idle' && this.state !== 'death') this.enter('idle');
    return this.output;
  }
  /**
   * Stunned or knocked up (presentation): the unit drops whatever it was doing and holds its flinch pose (the hit clip,
   * clamped on its last frame by the mixer) until recover(). Death stays; a second stun while held changes nothing.
   */
  stun(): ActionOutput {
    if (this.state === 'death' || this.held) return this.output;
    this.enter('hit'); this.remaining = Infinity; this.held = true;
    return this.output;
  }
  /** The control ended: back to idle (a unit that died meanwhile stays down). */
  recover(): ActionOutput {
    if (!this.held) return this.output;
    this.held = false;
    if (this.state !== 'death') this.enter('idle');
    return this.output;
  }
  update(seconds: number): ActionOutput {
    if (!Number.isFinite(seconds) || seconds < 0) throw new Error('invalid-delta');
    if (this.state !== 'idle' && this.state !== 'death' && (this.remaining -= seconds) <= 0) {
      if (this.state === 'attack' && !this.holding && this.holdAttack) {
        const interval = this.attackInterval?.(), swing = this.playback?.durationSeconds ?? this.durations.attack;
        const wait = Math.max(ATTACK_HOLD_MIN_SECONDS, interval !== undefined && Number.isFinite(interval) && interval > 0 ? interval * ATTACK_HOLD_FALLBACK : 0);
        // The swing's overshoot past its end counts against the wait (a long frame step).
        const left = wait - swing + this.remaining;
        if (left > 0) { this.holding = true; this.remaining = left; return this.output; }
      }
      this.enter('idle');
    }
    return this.output;
  }
}
