import { AnimationMixer, Color, Group, Mesh, MeshBasicMaterial, NormalBlending, Vector3, type AnimationClip, type Material, type Object3D, type SkinnedMesh, type Texture } from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

/**
 * Ekko's cast on the board (display only; the rules' hits are unchanged): his description summons "an assault of
 * afterimages" at his target. The asset has no layer that draws them on its own (the original's afterimages are summoned
 * units of his own), so they are drawn here as see-through copies of his own model, held in the moment of a strike from
 * his own clip: one after another they appear around the enemies he hits and dash in, most at his target and one at each
 * other enemy hit, the last arriving on the given beat (the damage), then fade. Each is his own model with its own skin,
 * see-through and washed in his teal, so it reads as him; as each lands it flares and the host plays a hit on the enemy it
 * struck. Count, timing, size, colour and the flare are our own choice (自定，非原版), fitted to read as "a group of
 * afterimages strike" at the board's usual camera.
 */
export const EKKO_AFTERIMAGE = {
  /** How many afterimages dash at his target; each other enemy hit gets one. */
  atTarget: 4,
  /** Seconds between one afterimage and the next. */
  gap: 0.12,
  /** Share of his strike clip the afterimages are held at (the swing). */
  strike: 0.45,
  /** Seconds each dashes into the target, and fades there after its flare. */
  dash: 0.2, fade: 0.15,
  /** Cells from the target each starts from. */
  reach: 1.3,
  /**
   * Their see-through look: his skin tinted cyan and lifted by `glow` (above 1: brighter than the skin, so they stand out on
   * the sand-coloured floor), with normal blending so a bright floor does not wash them white.
   */
  color: '#8cf2ff', glow: 1.5, opacity: 0.5,
  /** As each lands: its opacity flares to this, back over `flare` seconds. */
  flash: 0.9, flare: 0.08,
} as const;

export interface AfterimageHost {
  readonly scene: Object3D;
  /** Ekko's drawn body (his model, posed), or null when it is not there to copy. */
  body(id: string): Object3D | null;
  /** Where a unit stands on the board, in the scene's units. */
  place(id: string): Vector3 | null;
  /** One board cell, in the scene's units. */
  cell(): number;
  /** The clip the afterimages take their strike pose from (his attack or cast clip), or null to keep the pose he stands in. */
  strikeClip(id: string): AnimationClip | null;
  /** An afterimage of `sourceId` lands on `targetId`: its hit there. */
  hit?(sourceId: string, targetId: string): void;
}

interface Image { root: Group; from: Vector3; to: Vector3; at: number; materials: Material[]; targetId: string; landed: boolean }
interface Cast { sourceId: string; images: Image[]; age: number; end: number }

/** The start angles of `count` afterimages around one enemy: spread round it, the first from the caster's side. */
export function afterimageAngles(count: number, fromCaster: number): number[] {
  return Array.from({ length: count }, (_, k) => fromCaster + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (2 * Math.PI / (count + 1)));
}

/**
 * When each afterimage of a cast appears, in seconds from now, so that the last arrives `arriveIn` from now: `n` of them
 * `gap` apart, each dashing for `dash`. None appears before now: arriving too soon, they all start at once.
 */
export function afterimageTimes(n: number, arriveIn: number, gap = EKKO_AFTERIMAGE.gap, dash = EKKO_AFTERIMAGE.dash): number[] {
  return Array.from({ length: n }, (_, k) => Math.max(0, arriveIn - dash - (n - 1 - k) * gap));
}

export function createEkkoAfterimages(host: AfterimageHost) {
  const casts = new Set<Cast>();
  const finish = (cast: Cast) => {
    for (const image of cast.images) {
      image.root.removeFromParent();
      image.root.traverse(node => (node as SkinnedMesh).skeleton?.dispose());
      for (const material of image.materials) material.dispose();
    }
    casts.delete(cast);
  };
  return {
    get size() { return casts.size; },
    /**
     * `sourceId` cast at `targets` (his target first, then the other enemies hit): its afterimages, copied from his body as it
     * stands now and held in a strike, the last arriving `arriveIn` seconds from now.
     */
    play(sourceId: string, targets: readonly string[], arriveIn: number): boolean {
      const body = host.body(sourceId), from = host.place(sourceId);
      if (!body || !from || !targets.length) return false;
      const ends = targets.map(id => host.place(id));
      if (!ends[0]) return false;
      const reach = EKKO_AFTERIMAGE.reach * host.cell(), clip = host.strikeClip(sourceId);
      // Most at his target, one at each other enemy hit; taken in turn so the hits interleave.
      const plan: { to: Vector3; angle: number; targetId: string }[] = [];
      const around = afterimageAngles(EKKO_AFTERIMAGE.atTarget, Math.atan2(from.z - ends[0].z, from.x - ends[0].x));
      const others = targets.slice(1).map((id, k) => ({ id, at: ends[k + 1] })).filter((o): o is { id: string; at: Vector3 } => !!o.at);
      for (let k = 0; k < Math.max(around.length, others.length); k++) {
        if (k < around.length) plan.push({ to: ends[0], angle: around[k]!, targetId: targets[0]! });
        const other = others[k];
        if (other) plan.push({ to: other.at, angle: Math.atan2(from.z - other.at.z, from.x - other.at.x), targetId: other.id });
      }
      const times = afterimageTimes(plan.length, arriveIn);
      const images = plan.map(({ to, angle, targetId }, k): Image => {
        const root = new Group(); root.name = 'ekko-afterimage'; root.userData.visualProxy = true; root.visible = false;
        const copy = clone(body), materials: Material[] = [];
        if (clip) { const mixer = new AnimationMixer(copy); mixer.clipAction(clip).play(); mixer.setTime(clip.duration * EKKO_AFTERIMAGE.strike); mixer.stopAllAction(); mixer.uncacheRoot(copy); }
        copy.traverse(node => {
          const mesh = node as Mesh;
          if (!mesh.isMesh) return;
          const own = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
          const map = (own as { map?: Texture | null } | undefined)?.map ?? null;
          const material = new MeshBasicMaterial({ map, color: new Color(EKKO_AFTERIMAGE.color).multiplyScalar(EKKO_AFTERIMAGE.glow), transparent: true, opacity: EKKO_AFTERIMAGE.opacity,
            depthWrite: false, blending: NormalBlending, toneMapped: false });
          materials.push(material); mesh.material = material; mesh.castShadow = false; mesh.receiveShadow = false;
        });
        copy.position.set(0, 0, 0); root.add(copy); host.scene.add(root);
        const start = new Vector3(to.x + Math.cos(angle) * reach, to.y, to.z + Math.sin(angle) * reach);
        // Each faces the enemy it dashes into.
        root.rotation.y = Math.atan2(to.x - start.x, to.z - start.z);
        return { root, from: start, to: to.clone(), at: times[k]!, materials, targetId, landed: false };
      });
      const last = Math.max(...images.map(image => image.at));
      casts.add({ sourceId, images, age: 0, end: last + EKKO_AFTERIMAGE.dash + EKKO_AFTERIMAGE.flare + EKKO_AFTERIMAGE.fade });
      return true;
    },
    update(seconds: number) {
      for (const cast of [...casts]) {
        cast.age += seconds;
        for (const image of cast.images) {
          const t = cast.age - image.at;
          if (t < 0) { image.root.visible = false; continue; }
          image.root.visible = true;
          const dash = Math.min(1, t / EKKO_AFTERIMAGE.dash), eased = 1 - (1 - dash) * (1 - dash);
          image.root.position.lerpVectors(image.from, image.to, eased);
          if (!image.landed && t >= EKKO_AFTERIMAGE.dash) { image.landed = true; host.hit?.(cast.sourceId, image.targetId); }
          const after = t - EKKO_AFTERIMAGE.dash;
          const opacity = after < 0 ? EKKO_AFTERIMAGE.opacity
            : after < EKKO_AFTERIMAGE.flare ? EKKO_AFTERIMAGE.flash - (EKKO_AFTERIMAGE.flash - EKKO_AFTERIMAGE.opacity) * after / EKKO_AFTERIMAGE.flare
            : EKKO_AFTERIMAGE.opacity * Math.max(0, 1 - (after - EKKO_AFTERIMAGE.flare) / EKKO_AFTERIMAGE.fade);
          for (const material of image.materials) (material as MeshBasicMaterial).opacity = opacity;
          if (opacity <= 0) image.root.visible = false;
        }
        if (cast.age >= cast.end) finish(cast);
      }
    },
    clear() { for (const cast of [...casts]) finish(cast); },
  };
}
