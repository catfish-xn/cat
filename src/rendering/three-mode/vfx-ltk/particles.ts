/** Bare Three.js host over the upstream simulation and original GPU buffer writers. */
import { Box3, BufferAttribute, Camera, Group, Matrix4, Vector3, type BufferGeometry, type Object3D } from 'three';
import type { PreparedVfx } from './loader';
import { AXIS_SIGN } from './space';
import { BOARD_CELL } from './fx-size';
import { FIRST_FLIGHT, type Anchor, type Joints, type RigModel } from './engine/model/rig';
import type { MissileFlight } from './engine/model/missile';
import { OVERHEAD_TOP, type StrikeCurve, type TimelineLane } from './timeline';
import { createDriver } from './engine/simulation/driver';
import type { Source } from './engine/simulation/particleRead';
import { createQuads } from './rendering/components/Quads';
import { createTrails } from './rendering/components/Trails';
import { createBeams } from './rendering/components/Beams';
import { createProjections } from './rendering/components/Projections';
import { createMeshes } from './rendering/components/Meshes';
import { borrowMeshBuffers } from './rendering/utils/drawBufferPool';
import { drawsAsBeam, drawsAsMesh, drawsAsProjection, drawsAsQuad, drawsAsTrail, drawsTheAttachment } from './rendering/utils/drawKind';
import { createAttachedMeshes, type AttachedDraw } from './rendering/components/AttachedMeshes';
import { stencilOf, type StencilClaim } from './rendering/utils/stencil';
import type { ParticleDraw, DrawFrameState } from './rendering/lifetime';
import { meshPose } from './rendering/utils/meshPose';
import type { Pose } from './assets/pose';
import { drawLayersOf } from './rendering/utils/frame';
import { drawPhases } from './rendering/utils/drawKind';
import { fades } from './rendering/utils/softParticle';
import { withDrawFade } from './engine/simulation/particleRead';
import { lingerSeconds } from './engine/model/systemModel';
import { LINGER_TYPE } from './engine/model/enums';
import type { EmitterModel } from './engine/model/model';

/** League units -> board units. Shared across champions regardless of model fitting. */
export const FX_SCALE = 0.44;
export const ROOT_PARTICLES = 150, CHILD_PARTICLES = 100;
/**
 * The most root places one run of a skill system may take, however much it measures (rootRoomOf). A system measured at
 * most ROOT_PARTICLES, and every plain attack's system, keeps ROOT_PARTICLES (11-13: the 150 every system took starved
 * thirteen systems' later emitters, Caitlyn's burst of seventeen, Garen's R landing of eight).
 */
export const ROOT_PARTICLES_MOST = 400;
/**
 * The most root places a plain attack's system may take (11-16): it measures and grows like a skill's, under this lower
 * cap, since attacks repeat and overlap. Viktor's attack bolt measures past it and keeps some of its trail cut.
 */
export const ROOT_PARTICLES_ATTACK_MOST = 250;
/** A system's root places for what it measured without a limit: ROOT_PARTICLES up to that, then a quarter more, at most `most`. */
export function rootRoomOf(need: number, most = ROOT_PARTICLES_MOST): number {
  return need > ROOT_PARTICLES ? Math.min(most, Math.ceil(need * 1.25)) : ROOT_PARTICLES;
}
/**
 * How far a measure flies a projectile cue's system, in engine units: four board cells. Fitted, not the original's: a
 * trail emits by the distance it travels, so a measure standing still counted trail systems (Renata's and Viktor's
 * attack bolts) far below what a flight holds (11-16).
 */
export const MEASURE_FLIGHT = (4 * BOARD_CELL) / FX_SCALE;
/**
 * The most child room (pool slots, as the engine's child budget counts them) and live child systems one run may take,
 * however much its system measures (measureChildren). A run whose system was never measured keeps CHILD_PARTICLES and 8.
 * One flat 100 refused the second and third of the rock children every FillMouth particle of Vi's row shockwave
 * spawns (84b969e0 -> db4240a5 -> 4e1dc787, 11-12): only one of about three appeared, near the row's start.
 */
export const CHILD_ROOM_CAP = 1024, CHILD_COUNT_CAP = 32;
/** The child room a run of one system gets: pool slots for the engine's child budget, and live child systems. */
export interface ChildRoom { readonly budget: number; readonly most: number }
export const DEFAULT_CHILD_ROOM: ChildRoom = { budget: CHILD_PARTICLES, most: 8 };
/**
 * A fading cue's alpha at `elapsed` seconds: full until `stopAfter`, then easing to nothing at `duration`, so particles
 * that outlive the cue leave with it instead of being cut off at full strength. 1 without a soft stop.
 */
export function fadeAt(elapsed: number, duration: number, stopAfter: number | undefined): number {
  if (stopAfter === undefined || !(duration > stopAfter) || elapsed <= stopAfter) return 1;
  const through = Math.min(1, (elapsed - stopAfter) / (duration - stopAfter));
  return 1 - through * through * (3 - 2 * through);
}
/** Match the upstream mesh decoder's explicit RGBA vertex colour lane. GLB colour is optional. */
export function staticMeshGeometry(source: BufferGeometry): BufferGeometry {
  const geometry = source.clone();
  if (!geometry.getAttribute('vertexColor')) {
    const position = geometry.getAttribute('position'), color = geometry.getAttribute('color');
    const values = new Float32Array(position.count * 4).fill(1);
    if (color) for (let at = 0; at < position.count; at++) {
      values[at * 4] = color.getX(at); values[at * 4 + 1] = color.getY(at); values[at * 4 + 2] = color.getZ(at);
      values[at * 4 + 3] = color.itemSize > 3 ? color.getW(at) : 1;
    }
    geometry.setAttribute('vertexColor', new BufferAttribute(values, 4));
  }
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
  return geometry;
}
/** Capture current world bone pose as engine coordinates; missing bones bind to unit position. */
export function pointAnchor(point: readonly [number, number, number], facing?: readonly [number, number, number], view?: () => CameraView | null): Anchor {
  // Facing a point, the effect turns as a unit on `point` looking at it would (unitAnchor's aim); else it keeps the world axes.
  const dx = facing ? facing[0] - point[0] : 0, dz = facing ? facing[2] - point[2] : 0;
  const turned = dx * dx + dz * dz > 1e-6 ? new Matrix4().makeRotationY(Math.atan2(dx, dz)) : null;
  const tilted = new Matrix4();
  return { originAt: () => [point[0] * AXIS_SIGN[0] / FX_SCALE, point[1] / FX_SCALE, point[2] / FX_SCALE],
    basisInto(_time, out) {
      if (!turned) { out.set([1, 0, 0, 0, 1, 0, 0, 0, 1]); return out; }
      const pitch = view ? cameraPitchAt(point, view()) : null;
      const elements = (pitch ? tilted.multiplyMatrices(pitch, turned) : turned).elements;
      for (let column = 0; column < 3; column++) for (let row = 0; row < 3; row++) out[row * 3 + column] = elements[column * 4 + row] * AXIS_SIGN[row] * AXIS_SIGN[column];
      return out;
    } };
}
/** Where the camera stands and the way it looks (unit), in the world. */
export interface CameraView { readonly position: readonly [number, number, number]; readonly forward: readonly [number, number, number] }
const PITCH = new Matrix4(), PITCH_AXIS = new Vector3();
/**
 * The tilt TimelineCue.cameraPitch adds at `point`: the turn, about the horizontal axis across the camera's line of
 * sight to it, that takes a sight line as steep as the camera's forward to that line of sight. Null without a camera, or
 * where the two are as steep (or the point stands under the camera).
 */
export function cameraPitchAt(point: readonly [number, number, number], view: CameraView | null): Matrix4 | null {
  if (!view) return null;
  const sx = point[0] - view.position[0], sy = point[1] - view.position[1], sz = point[2] - view.position[2];
  const across = Math.hypot(sx, sz), length = Math.hypot(sx, sy, sz);
  if (!(across > 1e-6) || !(length > 1e-6)) return null;
  const f = view.forward, steep = Math.asin(Math.max(-1, Math.min(1, -sy / length))), middle = Math.asin(Math.max(-1, Math.min(1, -f[1] / Math.hypot(f[0], f[1], f[2]))));
  const turn = steep - middle;
  if (Math.abs(turn) < 1e-6) return null;
  // Tipping the sight line down about (z, 0, -x) (its horizontal direction turned a quarter): the same turn applied to the
  // effect keeps how it lies across the sight line, as the middle sight line meets it.
  PITCH_AXIS.set(sz / across, 0, -sx / across);
  return PITCH.makeRotationAxis(PITCH_AXIS, turn);
}
/**
 * Share of the body's height a missing body locator stands in at (11-12: hits authored on the chest landed on the feet).
 * Fitted values, not 14.24 data: chosen to sit near where those locators are on the models that have them.
 */
const MISSING_LOCATOR_SHARE: readonly [RegExp, number][] = [
  [/^c?_?buffbone_glb_chest_loc$/i, 0.6], [/^c?_?buffbone_glb_center_loc$/i, 0.5], [/^c?_?buffbone_glb_head_loc$/i, 0.9],
  [/^c?_?buffbone_glb_overhead_loc$/i, 1], [/^(spine\d*|chest)$/i, 0.6],
];
/**
 * A spine or chest bone a cue names that the target's skeleton lacks: that skeleton's own torso place, tried in this order,
 * by name without case (without it, a cue on a torso bone most skeletons lack fell to the target's feet). Generic, never
 * per champion. A missing chest or centre locator is not stood in for: it keeps its share of the body's height
 * (MISSING_LOCATOR_SHARE), as before.
 */
const TORSO_BONE = /^(spine\d*|chest)$/i;
const TORSO_FALLBACK = ['c_buffbone_glb_chest_loc', 'buffbone_glb_chest_loc', 'c_buffbone_glb_center_loc', 'buffbone_glb_center_loc', 'spine2', 'spine1', 'spine', 'chest'];
/**
 * The bone a cue's `bone` names on this body, by name without case; for a spine or chest bone the body lacks, the first
 * of its own torso places (TORSO_FALLBACK) instead, flagged `standIn` (it lends its place, not its axes). Undefined when none.
 */
export function findCueBone(body: Object3D | null, bone: string): { node: Object3D; standIn: boolean } | undefined {
  if (!body) return undefined;
  const byName = new Map<string, Object3D>();
  body.traverse(node => { const key = node.name.toLowerCase(); if (key && !byName.has(key)) byName.set(key, node); });
  const exact = byName.get(bone.toLowerCase());
  if (exact) return { node: exact, standIn: false };
  if (!TORSO_BONE.test(bone)) return undefined;
  for (const name of TORSO_FALLBACK) { const node = byName.get(name); if (node) return { node, standIn: true }; }
  return undefined;
}
/**
 * Height above the unit's origin for a requested bone the model does not have. Body locators (chest, centre, head,
 * overhead) take their share of `bodyHeight`; any other missing bone (ground, a weapon) stays on the origin, as before.
 */
export function missingLocatorLift(bone: string, bodyHeight: number): number {
  const share = MISSING_LOCATOR_SHARE.find(([pattern]) => pattern.test(bone))?.[1];
  return share === undefined || !(bodyHeight > 0) ? 0 : share * bodyHeight;
}
const box = new Box3();
/** World height of the body's top above the unit's origin (bind-pose bounds), 0 without geometry. */
function bodyHeightAbove(root: Object3D, body: Object3D): number {
  box.setFromObject(body); if (box.isEmpty()) return 0;
  return box.max.y - root.getWorldPosition(new Vector3()).y;
}
/** The buff locators that only mark a place on the unit. Their own axes differ per skeleton (11-06 four-way check: the ground
 * locator's +Z faces forward on Zyra but backward on Irelia, Kog'Maw and Akali; Kog'Maw's head and chest locators face
 * backward too, Irelia's chest sideways), while bins author "in front" as the unit's facing. Weapon and named bones keep
 * their own axes (Kog'Maw's W mouth spray rides the weapon locator's +Y toward the target). The layout locator is one too
 * (11-19: on Smeech its +Z faces backward, and his attack swing drew behind him, away from his target). */
const PLACE_ONLY_LOCATOR = /^c?_?buffbone_glb_(ground|center|chest|head|layout)_loc$/i;
/**
 * `aim` (a cast's primary target) turns the unit-facing basis toward it: the model turns over TURN_SECONDS after the
 * cast event, and a cast-start from a resting unit otherwise faced the camera (11-07: Zyra's roots thrown at open ground).
 */
export function unitAnchor(root: Object3D, body: Object3D | null, bone?: string, aim?: () => Object3D | null,
  overheadAt?: () => { readonly x: number; readonly y: number; readonly z: number } | undefined, raise = 0): Anchor {
  const point = new Vector3(), toward = new Vector3(), matrix = new Matrix4();
  // The top of the unit's overhead bar row (timeline.ts OVERHEAD_TOP) is no bone: wherever the bar's top is drawn this
  // frame, or without a bar, the overhead locator (or its share of the body's height).
  const barTop = bone === OVERHEAD_TOP ? overheadAt : undefined;
  const named = bone === OVERHEAD_TOP ? 'C_BUFFBONE_GLB_OVERHEAD_LOC' : bone;
  // The named bone, or for a torso bone the skeleton lacks its own nearest torso bone (findCueBone).
  const found = named ? findCueBone(body, named) : undefined, attachment: Object3D | undefined = found?.node;
  const node = () => attachment ?? root;
  // A body locator the model lacks stands in at its share of the body's height above the unit, not on the floor.
  const lift = !attachment && named && body ? missingLocatorLift(named, bodyHeightAbove(root, body)) : 0;
  return {
    originAt() {
      const top = barTop?.();
      if (top !== undefined) point.set(top.x, top.y, top.z); else { node().getWorldPosition(point); point.y += lift; }
      point.y += raise;
      return [point.x * AXIS_SIGN[0] / FX_SCALE, point.y / FX_SCALE, point.z / FX_SCALE];
    },
    basisInto(_time, out) {
      // A place-only locator lends its position; the effect faces the way the unit faces (Irelia's W swipe pointed backward).
      // A stand-in torso bone lends its place too, never its axes.
      const held = attachment && bone !== OVERHEAD_TOP && !found?.standIn && !PLACE_ONLY_LOCATOR.test(attachment.name) ? attachment : root;
      held.updateWorldMatrix(true, false); matrix.copy(held.matrixWorld);
      const aimed = held === root ? aim?.() : null;
      if (aimed) {
        root.getWorldPosition(point); aimed.getWorldPosition(toward);
        const dx = toward.x - point.x, dz = toward.z - point.z;
        // Same convention as the root's own heading: rotation.y = atan2(dx, dz) looks along +z.
        if (dx * dx + dz * dz > 1e-6) matrix.makeRotationY(Math.atan2(dx, dz));
      }
      const e = matrix.elements;
      for (let column = 0; column < 3; column++) {
        const length = Math.hypot(e[column * 4], e[column * 4 + 1], e[column * 4 + 2]) || 1;
        for (let row = 0; row < 3; row++) out[row * 3 + column] = e[column * 4 + row] / length * AXIS_SIGN[row] * AXIS_SIGN[column];
      }
      return out;
    },
  };
}
/**
 * Children spawned on the bones of a mesh particle's own skeleton (a child set naming bones under a skinned mesh emitter:
 * Swain's crows carry their trails on their body and wings) ride that particle's joints, posed at its age, as the engine's
 * childBearing reads them; without them the engine looked for the bones on the host's skeleton and spawned none. On by
 * default; false spawns none, as before.
 */
export const MESH_BONE_CHILDREN = true;
/**
 * A mesh's pose as joints in the particle's own frame, posed at the particle's age: the skeleton's space is the engine's
 * (Meshes mirrors both the same way to draw), and the origin is scaled by the particle's drawn size (Anchor.inParticle).
 */
export function poseJoints(pose: Pose): Joints {
  const anchors = new Map<string, Anchor | null>();
  return name => {
    if (anchors.has(name)) return anchors.get(name)!;
    const slot = pose.jointNamed(name);
    const world = new Float32Array(16);
    const anchor: Anchor | null = slot < 0 ? null : {
      originAt: time => { pose.worldInto(slot, Math.max(0, time), world); return [world[12]!, world[13]!, world[14]!]; },
      basisInto: (time, out) => {
        pose.worldInto(slot, Math.max(0, time), world);
        for (let column = 0; column < 3; column++) {
          const length = Math.hypot(world[column * 4]!, world[column * 4 + 1]!, world[column * 4 + 2]!) || 1;
          for (let row = 0; row < 3; row++) out[row * 3 + column] = world[column * 4 + row]! / length;
        }
        return out;
      },
      inParticle: true,
    };
    anchors.set(name, anchor);
    return anchor;
  };
}
/**
 * Systems left as before (no children on their mesh's own bones). Renata's cast: whether her canisters follow the
 * missiles' size and flight is unproven against the original (ownership doubtful), and their path does not yet match it.
 */
export const MESH_BONE_CHILDREN_EXCLUDED: ReadonlySet<string> = new Set(['0xcff69d8a']);
/** The joints of every skinned mesh emitter whose child set spawns on bones, by the key the engine looks them up by. */
export function meshJointsOf(prepared: PreparedVfx): Map<string, Joints> {
  const out = new Map<string, Joints>();
  if (!MESH_BONE_CHILDREN) return out;
  if (prepared.model?.entry && MESH_BONE_CHILDREN_EXCLUDED.has(prepared.model.entry)) return out;
  for (const definition of prepared.drawn) {
    const pose = definition.emitter.childSet?.bones.length ? prepared.poses?.get(definition.key) : undefined;
    if (pose) out.set(definition.key, poseJoints(pose));
  }
  return out;
}
function bindMeshJoints(driver: { setMeshJoints(joints: ReadonlyMap<string, Joints>): void }, prepared: PreparedVfx): void {
  const joints = meshJointsOf(prepared);
  if (joints.size) driver.setMeshJoints(joints);
}
export function unitJoints(root: Object3D, body: Object3D | null): Joints {
  const anchors = new Map<string, Anchor>();
  return name => {
    let held = anchors.get(name);
    if (!held) { held = unitAnchor(root, body, name); anchors.set(name, held); }
    return held;
  };
}
/**
 * A cue projectile's flight: it lands `seconds` after it launches, however much of its path is a drop. With `arc` it flies
 * a gravity arc (TimelineCue.arc), with `curve` a perStrike spline, still landing after `seconds`.
 */
export function projectileFlight(seconds: number, arc?: { readonly gravity: number; readonly targetOffset: number }, curve?: StrikeCurve,
  arriveShare?: number, lane?: TimelineLane): MissileFlight {
  // A lane beside the straight line (TimelineCue.lane), its offset given in board cells.
  if (lane && !curve && !arc) return { ...FIRST_FLIGHT, movement: { kind: 'fixedTimeLane', travelTime: seconds,
    lane: { offset: (lane.cells * BOARD_CELL) / FX_SCALE, out: lane.out, back: lane.back } } };
  // Flown in and waiting (TimelineCue.arriveShare): straight at a steady pace, there before its flight runs out.
  if (arriveShare !== undefined && !curve && !arc) return { ...FIRST_FLIGHT, movement: { kind: 'fixedTimeThenHold', travelTime: seconds, arriveShare } };
  // A perStrike curve (TimelineCue.perStrike.fan): the engine's fixed-time Hermite spline from the launch point, so it
  // still lands after `seconds`.
  if (curve) return { ...FIRST_FLIGHT, movement: { kind: 'fixedTimeSpline', travelTime: seconds,
    spline: { startOffset: [0, 0, 0], control1: curve.control1, control2: curve.control2, fromMissile: true } } };
  return arc
    ? { ...FIRST_FLIGHT, movement: { kind: 'fixedTime', travelTime: seconds }, height: { kind: 'gravity', gravity: arc.gravity }, targetOffset: arc.targetOffset }
    : { ...FIRST_FLIGHT, movement: { kind: 'fixedTime', travelTime: seconds } };
}
export function createLtkParticles(prepared: PreparedVfx, options: {
  anchor: Anchor; target: Anchor | null; joints: Joints; projectileSeconds?: number; duration: number; stopAfter?: number; seed: number;
  /** The projectile lands exactly `projectileSeconds` after launch (projectileFlight), however steep its path. */
  fixedTime?: boolean;
  /** An arcing projectile's gravity height solver and aimed-point lift (TimelineCue.arc); it implies fixedTime. */
  arc?: { readonly gravity: number; readonly targetOffset: number };
  /** A perStrike projectile's curve (TimelineCue.perStrike.fan); it implies fixedTime. */
  curve?: StrikeCurve;
  /** A projectile that reaches its target this share of the way through its flight and waits (TimelineCue.arriveShare); it implies fixedTime. */
  arriveShare?: number;
  /** A projectile that keeps to a lane beside its straight line (TimelineCue.lane); it implies fixedTime. */
  lane?: TimelineLane;
  /** Each particle's red, green and blue times this when drawn (TimelineCue.brightness). Omitted means 1. */
  brightness?: number;
  /** The same, on top of `brightness`, for the system's trails only: emitters whose emission follows its travel (TimelineCue.trailBrightness). */
  trailBrightness?: number;
  /** Seconds in that its held lives are let go, the run going on (RigModel.letGoAt; TimelineCue.letGo). */
  letGo?: number;
  /** After `stopAfter`, ease every particle's alpha to nothing by `duration` (see `fadeAt`). */
  fadeOut?: boolean;
  /** Seconds from cue start when alpha begins easing to nothing by `duration` (see `fadeAt`). */
  fadeFrom?: number;
  /**
   * A cue that plays out past its end (TimelineCue.playOut): from these seconds the draws of emitters whose particles go at
   * a stop still ease to nothing by `to`, as a cue that does not play out fades whole, while emitters whose particles
   * outlive the stop keep full strength and finish their own lives.
   */
  tailFade?: { from: number; to: number };
  /** Cue scale about the anchor. Omitted means 1. Not applied to the root group's FX_SCALE. */
  scale?: number;
  /** The run's child room (measureChildren); DEFAULT_CHILD_ROOM when omitted. Fixed for the life of the driver. */
  childRoom?: ChildRoom;
  /** Root places for this run (rootRoomOf); omitted means ROOT_PARTICLES. */
  rootRoom?: number;
  attachment?: { root: Object3D; body: Object3D | null; disposed?: boolean };
}) {
  const resolveFadeFrom = (next: typeof options) => 'fadeFrom' in next ? next.fadeFrom : next.fadeOut ? next.stopAfter : undefined;
  const spec = { ...options, scale: options.scale ?? 1, fadeFrom: resolveFadeFrom(options) };
  const rigFor = (): RigModel => {
    const from = spec.anchor.originAt(0), to = spec.target?.originAt(0) ?? from;
    const distance = Math.hypot(...from.map((value, index) => value - to[index]));
    // Emitters without particleLinger vanish on a rig stop, so fadeOut keeps emitting and only fades alpha past stopAfter.
    return { life: 'once', height: 0, joints: spec.joints, stopAt: spec.fadeOut ? undefined : spec.stopAfter, letGoAt: spec.letGo,
      // The engine's missile speed is horizontal (a straight line at a constant ground speed), so a speed from the 3D
      // distance lands a flight early by its drop's share of the path, and the landing stops the emitters there (11-12:
      // Caitlyn's comet, mostly a drop, arrived at a third of its travelSeconds). A falling projectile (fixedTime) flies a
      // fixed time instead; every other cue projectile keeps its speed until that change is reviewed on its own.
      motion: spec.projectileSeconds && distance > 0 ? { kind: 'missile', from, to,
        flight: spec.fixedTime || spec.arc || spec.curve || spec.arriveShare !== undefined || spec.lane ? projectileFlight(spec.projectileSeconds, spec.arc, spec.curve, spec.arriveShare, spec.lane) : { ...FIRST_FLIGHT, movement: { kind: 'fixedSpeed', speed: distance / spec.projectileSeconds } } }
        : { kind: 'bone', anchor: spec.anchor, target: spec.target } };
  };
  // Cue scale stays off this group: scaling it would pull the anchor toward the world origin.
  const object = new Group(); object.name = 'ltk-vfx'; object.scale.setScalar(FX_SCALE);
  const room = options.childRoom ?? DEFAULT_CHILD_ROOM;
  const driver = createDriver(spec.seed, { capacity: options.rootRoom ?? ROOT_PARTICLES, seekable: false, childBudget: room.budget, maxChildren: room.most });
  driver.setScale(spec.scale);
  let rig = rigFor();
  driver.swap(prepared.model);
  if (prepared.surfaces) driver.setSurfaces(prepared.surfaces);
  bindMeshJoints(driver, prepared);
  driver.steer(rig);
  const stencils: (StencilClaim & { material: ParticleDraw['material'] })[] = [];
  const draws: ParticleDraw[] = [], overlays: AttachedDraw[] = [], rootSources: Source[] = [driver];
  const outliving = new Set<ParticleDraw>();
  /** The draws of emitters whose emission follows the system's travel (its trails), for trailBrightness. */
  const trails = new Set<ParticleDraw>();
  const passes = { early: false, late: false, soft: false };
  try {
    for (const definition of prepared.drawn) {
      const emitter = definition.emitter;
      if (emitter.disabled) continue;
      // Simulation may still feed children, but only colour/warp phases get a draw.
      // In particular, castsShadow alone is not permission to join the colour pass.
      const layers = drawLayersOf(emitter);
      if (!layers.length) continue;
      const sources = definition.path ? driver.sources(definition.path) : rootSources;
      const samplers = prepared.samplers.get(definition.key)!;
      const props = { emitter, sources, samplers, rank: definition.rank, hidden: false, room: ROOT_PARTICLES };
      let draw: ParticleDraw | undefined;
      if (drawsTheAttachment(emitter)) {
        const attached = createAttachedMeshes(emitter, sources, samplers, definition.rank, object, spec.attachment);
        for (const held of attached) {
          held.object.layers.disableAll(); for (const layer of layers) held.object.layers.enable(layer);
          draws.push(held); overlays.push(held); object.add(held.object); if (outlivesStop(emitter)) outliving.add(held);
          const use = stencilOf(emitter); if (use) stencils.push({ use, live: true, material: held.material });
        }
      } else if (drawsAsMesh(emitter)) {
        const geometry = prepared.meshes.get(definition.key);
        if (geometry) {
          const pose = prepared.poses?.get(definition.key);
          // definition.key is only the emitter's place inside its own system, so other systems share it.
          // Pooled buffers carry their mesh, so they are keyed by the loaded geometry itself (Ezreal W blobs, 11-06).
          draw = createMeshes({
            ...props,
            meshKey: geometry.uuid,
            buffers: { ...borrowMeshBuffers(geometry.uuid, staticMeshGeometry(geometry)), ...(pose ? { pose: meshPose(pose) } : {}) },
          });
        }
      } else if (drawsAsQuad(emitter)) draw = createQuads(props);
      else if (drawsAsTrail(emitter)) draw = createTrails({ ...props, endFade: prepared.endFade?.has(emitter.name ?? '') ?? false });
      else if (drawsAsBeam(emitter)) draw = createBeams(props);
      else if (drawsAsProjection(emitter)) draw = createProjections(props);
      if (draw) {
        // Named for dev probes only (dev/castcmp probes.ts emitters()); nothing in the renderer reads it.
        draw.object.name = `${emitter.name ?? '?'}#${definition.rank}`;
        draw.object.layers.disableAll(); for (const layer of layers) draw.object.layers.enable(layer);
        const phases = drawPhases(emitter); passes.early ||= phases.warpsEarly; passes.late ||= phases.warpsLate; passes.soft ||= fades(emitter);
        draws.push(draw); object.add(draw.object); if (outlivesStop(emitter)) outliving.add(draw); if (emitter.rateByVelocity !== null) trails.add(draw); const use = stencilOf(emitter); if (use) stencils.push({ use, live: true, material: draw.material });
      }
    }
  } catch (error) { for (const draw of draws) draw.dispose(); throw error; }
  let elapsed = 0, closed = false, peak = 0, childPeak = 0;
  /** endWithin: from when, and by when, every draw has faded to nothing. */
  let ending: { from: number; to: number } | null = null;
  const hasChildren = prepared.drawn.some(definition => !!definition.path);
  const eye = new Camera(), frameRenderer = { info: { render: { frame: 0 } } };
  return {
    object, driver, draws, stencils, passes,
    /** The host-body overlays among `draws`, which the runtime counts against its screen cap. */
    attached: overlays,
    /** Most root particles live at once in this play, which the runtime reserves for the system's next play. */
    get peak() { return peak; },
    /** It runs child systems, whose particles the root count does not show (childPeak does). */
    children: hasChildren,
    /** Most child particles live at once in this play. */
    get childPeak() { return childPeak; },
    /** The child room this run was built with. */
    childRoom: room,
    /** Play the same prepared system again. The caller only does this for the same attachment. */
    reuse(next: typeof options) {
      if (closed) return;
      spec.anchor = next.anchor; spec.target = next.target; spec.joints = next.joints; spec.attachment = next.attachment;
      spec.projectileSeconds = next.projectileSeconds; spec.fixedTime = next.fixedTime; spec.arc = next.arc; spec.curve = next.curve; spec.arriveShare = next.arriveShare; spec.lane = next.lane; spec.letGo = next.letGo; spec.brightness = next.brightness; spec.trailBrightness = next.trailBrightness; spec.duration = next.duration; spec.stopAfter = next.stopAfter; spec.seed = next.seed; spec.fadeOut = next.fadeOut; spec.fadeFrom = resolveFadeFrom(next); spec.tailFade = next.tailFade;
      spec.scale = next.scale ?? 1; driver.setScale(spec.scale);
      elapsed = 0; peak = 0; childPeak = 0; ending = null; driver.reseed(next.seed); rig = rigFor(); driver.steer(rig);
    },
    get finished() { return closed || elapsed >= spec.duration; },
    /** Nothing left to draw: no root particle and no live child. A stopped run plays out to this. */
    get playedOut() { return closed || (driver.pool.count === 0 && driver.liveChildren() === 0); },
    stop() { if (!closed) { rig = { ...rig, stopAt: driver.time }; driver.steer(rig); } },
    /** Let its held lives go now (RigModel.letGoAt), sooner than planned: they run out as authored while the run goes on. */
    letGo() { if (!closed && !(rig.letGoAt != null && rig.letGoAt <= driver.time)) { rig = { ...rig, letGoAt: driver.time }; driver.steer(rig); } },
    /** Ease every particle's alpha to nothing over `seconds` from now and finish then; emitters keep running meanwhile. */
    fade(seconds: number) {
      if (closed || !(seconds > 0)) return;
      if (spec.fadeFrom !== undefined && spec.fadeFrom <= elapsed && spec.duration <= elapsed + seconds) return;
      spec.fadeFrom = elapsed; spec.duration = Math.min(spec.duration, elapsed + seconds);
    },
    /** Fade every draw to nothing over the last `over` of the next `seconds` (a play-out that must end by then). */
    endWithin(seconds: number, over: number) { ending = { from: elapsed + Math.max(0, seconds - over), to: elapsed + seconds }; },
    update(seconds: number, camera: Camera) {
      if (closed || !Number.isFinite(seconds) || seconds < 0) return;
      elapsed += seconds;
      // Bound a tab-resume frame; old queued bursts are discarded by the timeline host.
      driver.advance(Math.min(seconds, 0.1));
      peak = Math.max(peak, driver.pool.count);
      if (hasChildren) childPeak = Math.max(childPeak, driver.childRoom().particles);
      camera.getWorldPosition(eye.position).divideScalar(FX_SCALE); camera.getWorldQuaternion(eye.quaternion); eye.up.copy(camera.up); eye.updateMatrixWorld();
      frameRenderer.info.render.frame++;
      const state: DrawFrameState = { camera: eye, gl: frameRenderer };
      const fade = (spec.fadeFrom !== undefined ? fadeAt(elapsed, spec.duration, spec.fadeFrom) : 1) * (ending ? fadeAt(elapsed, ending.to, ending.from) : 1);
      const tail = spec.tailFade ? fadeAt(elapsed, spec.tailFade.to, spec.tailFade.from) : 1;
      const lit = spec.brightness ?? 1, trailLit = lit * (spec.trailBrightness ?? 1);
      if (tail === 1 && trailLit === lit) withDrawFade(fade, () => { for (const draw of draws) draw.update(state); }, lit);
      else for (const draw of draws) withDrawFade(outliving.has(draw) ? fade : fade * tail, () => draw.update(state), trails.has(draw) ? trailLit : lit);
    },
    dispose() { if (closed) return; closed = true; object.removeFromParent(); for (const draw of draws) draw.dispose(); object.clear(); },
  };
}
/**
 * Whether an emitter's live particles outlive a stop of their system: the engine (integrate.ts settle) leaves them their
 * own lifetime under LINGER_TYPE.none, gives them their linger under the other kinds, and cuts them where that is none.
 */
export function outlivesStop(emitter: EmitterModel): boolean {
  const kind = emitter.simple ? LINGER_TYPE.maxLifetimeAfterEmitterDies : emitter.lingerType;
  return kind === LINGER_TYPE.none || lingerSeconds(emitter) > 0;
}
export type LtkParticles = ReturnType<typeof createLtkParticles>;
/**
 * What a run of `prepared` takes in child systems when nothing refuses one: the room their pools hold, the live child
 * systems and their particles, each at its most, run in place at 1/60 s steps (a child spawns off a parent particle's
 * birth, and the engine's birth count truncates per step, so a coarser step spawns fewer). `stopAt` stops the rig there,
 * which is where a missile stops emitting. Null for a system that spawns no children. The run itself is bounded by
 * CHILD_ROOM_CAP and CHILD_COUNT_CAP, so a system that wants more measures at the cap.
 */
export function measureChildren(prepared: PreparedVfx, seconds: number, stopAt?: number): { room: number; live: number; particles: number } | null {
  if (!prepared.drawn.some(definition => !!definition.path)) return null;
  const anchor = pointAnchor([0, 0, 0]);
  const driver = createDriver(1, { capacity: ROOT_PARTICLES, seekable: false, childBudget: CHILD_ROOM_CAP, maxChildren: CHILD_COUNT_CAP });
  driver.swap(prepared.model);
  if (prepared.surfaces) driver.setSurfaces(prepared.surfaces);
  bindMeshJoints(driver, prepared);
  driver.steer({ life: 'once', height: 0, joints: () => anchor, stopAt, motion: { kind: 'bone', anchor, target: null } });
  let room = 0, live = 0, particles = 0;
  for (let at = 0; at < seconds; at += 1 / 60) {
    driver.advance(1 / 60);
    const now = driver.childRoom();
    room = Math.max(room, now.held); live = Math.max(live, driver.liveChildren()); particles = Math.max(particles, now.particles);
  }
  return { room, live, particles };
}
/**
 * A run's child room off what its system measured: half again the measured room and count, capped. The measure stands
 * still and stops at the cue's nominal flight; a real run moves, and on Vi's longest row (6.5 cells) it held one more
 * rock child than the measure did, which a single child's margin refused (11-12, measured).
 */
export function childRoomOf(measured: { room: number; live: number } | null): ChildRoom {
  if (!measured || measured.live === 0) return DEFAULT_CHILD_ROOM;
  return { budget: Math.min(CHILD_ROOM_CAP, Math.max(CHILD_PARTICLES, Math.ceil(measured.room * 1.5))), most: Math.min(CHILD_COUNT_CAP, Math.max(8, Math.ceil(measured.live * 1.5))) };
}
/**
 * The most root particles a run of `prepared` holds at once: the same engine runs it, without drawing, for `seconds` at
 * 1/30 s steps (stopped at `stopAfter` when given). In place, or, given a projectile cue's `travelSeconds`, flown
 * MEASURE_FLIGHT over that time, as the cue flies it, at the cue's `scale`. What a first play reserves before any play was seen.
 */
export function measurePeak(prepared: PreparedVfx, seconds: number, stopAfter?: number, capacity = ROOT_PARTICLES, travelSeconds?: number, scale = 1): number {
  const anchor = pointAnchor([0, 0, 0]);
  const flies = travelSeconds !== undefined && travelSeconds > 0;
  const driver = createDriver(1, { capacity, seekable: false, childBudget: CHILD_PARTICLES, maxChildren: 8 });
  // At the scale the cue runs at: a trail emitting by distance counts the flight in the system's own units (emit.ts rateOf).
  driver.setScale(scale);
  driver.swap(prepared.model);
  if (prepared.surfaces) driver.setSurfaces(prepared.surfaces);
  bindMeshJoints(driver, prepared);
  driver.steer({ life: 'once', height: 0, joints: () => anchor, stopAt: stopAfter, motion: flies
    ? { kind: 'missile', from: [0, 0, 0], to: [MEASURE_FLIGHT, 0, 0], flight: { ...FIRST_FLIGHT, movement: { kind: 'fixedSpeed', speed: MEASURE_FLIGHT / travelSeconds! } } }
    : { kind: 'bone', anchor, target: null } });
  let peak = 0;
  for (let at = 0; at < seconds; at += 1 / 30) { driver.advance(1 / 30); peak = Math.max(peak, driver.pool.count); }
  return peak;
}
