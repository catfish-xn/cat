import { AnimationClip, BoxGeometry, Group, Mesh, MeshStandardMaterial, Texture, type BufferGeometry, type Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { assertManifest, assetUrl, DEFAULT_ASSET_ROOT, type AssetManifest, type AnimationNames, type CastMetadata, type SubmeshVisibility, type TimedFormClips, type TimedFormAnimations } from './contracts';
import { CLIP_HIDDEN_SUBMESHES, CUTOUT_SUBMESHES, HELD_SUBMESHES, TIMED_FORMS, cutOutSubmeshes, hideInitialSubmeshes, unswitchedClips, withClipHidden, withoutHeld } from './submesh-visibility';
import { holdRootInPlace, trimClip } from './clip-range';
/**
 * The rules cap a ranged wind-up at 7 ticks (cast-windup.ts RANGED_ATTACK_WINDUP_MAX, Fable 11-19); a hero whose swing fires later
 * plays its head sped up so it fires on the launch (AttackRelease: the clip's fire frame reached at windupRatio of the interval).
 * Self-chosen, not original: Malzahar fires 0.867 s into his clip; 7 ticks of his base 25-tick interval is a ratio of 0.28.
 */
const WINDUP_ATTACK_RELEASE: Readonly<Record<string, import('./contracts').AttackRelease>> = Object.freeze({
  malzahar: { clipSeconds: 0.8666666666666667, windupRatio: 7 / 25, baseIntervalSeconds: 25 / 20 },
});
import { CODE_CLIP_SEGMENTS, IN_PLACE_CLIPS, ROOT_BONE } from './in-place-clips';

export interface ModelTemplate { scene: Object3D; animations: AnimationClip[] }
export interface ModelLease extends ModelTemplate, CastMetadata {
  placeholder: boolean;
  animationNames: AnimationNames;
  /** The manifest's submesh visibility; the lease's scene already hides its `initiallyHidden` submeshes. */
  submeshVisibility?: SubmeshVisibility;
  /** The model's timed form (TIMED_FORMS), when it has one, and the manifest's clips that enter and leave it. */
  timedForm?: (typeof TIMED_FORMS)[string];
  timedFormClips?: TimedFormClips;
  timedFormAnimations?: TimedFormAnimations;
  release(): void;
}
interface Entry { promise: Promise<ModelTemplate>; model?: ModelTemplate; refs: number; retired: boolean; placeholder: boolean }
export type ReadModel = (url: string) => Promise<ModelTemplate>;

function placeholder(): ModelTemplate {
  const scene = new Group();
  scene.name = 'rendering3d-placeholder';
  scene.add(new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ color: 0xff00ff })));
  return { scene, animations: [] };
}
function disposeModel(model: ModelTemplate): void {
  const resources = new Set<{ dispose(): void }>();
  model.scene.traverse(object => {
    const mesh = object as Mesh;
    if (!mesh.isMesh) return;
    resources.add(mesh.geometry);
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      resources.add(material);
      for (const value of Object.values(material)) if (value instanceof Texture) resources.add(value);
    }
    // SkeletonUtils gives instances independent bones; templates own bone textures.
    const skeleton = (mesh as import('three').SkinnedMesh).skeleton;
    if (skeleton) resources.add(skeleton);
  });
  resources.forEach(resource => resource.dispose());
}

/** Lazily constructed loader: importing this module never reads DOM globals. */
export async function readGlb(url: string): Promise<ModelTemplate> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`model-http-${response.status}`);
  const gltf = await new GLTFLoader().parseAsync(await response.arrayBuffer(), url.slice(0, url.lastIndexOf('/') + 1));
  return { scene: gltf.scene, animations: gltf.animations };
}

/** Default static particle-GLB adapter. Inject the host's cached/meshopt reader.
 * The reader must return a fresh, owned template: it is disposed after extracting
 * one geometry with its node transform baked in. The effect owns the result.
 * Opt in with readMesh; omitting that hook still skips mesh emitters as before. */
export async function readParticleMesh(url: string, readModel: ReadModel = readGlb): Promise<BufferGeometry> {
  const model = await readModel(url);
  try {
    const meshes: Mesh[] = [];
    model.scene.updateMatrixWorld(true);
    model.scene.traverse(object => { if ((object as Mesh).isMesh) meshes.push(object as Mesh); });
    if (meshes.length !== 1 || (meshes[0] as import('three').SkinnedMesh).isSkinnedMesh) {
      throw new Error('particle-mesh-requires-single-static-mesh');
    }
    return meshes[0].geometry.clone().applyMatrix4(meshes[0].matrixWorld);
  } finally { disposeModel(model); }
}

/** Templates share GPU resources; leases own independent transforms and skeletons.
 * release() relinquishes a lease; evict()/dispose() retire cached templates only
 * after their final lease releases. A disposed cache rejects new loads.
 */
export class ModelCache {
  private entries = new Map<string, Entry>();
  private closed = false;
  readonly manifest: AssetManifest;
  constructor(manifest: unknown, readonly root = DEFAULT_ASSET_ROOT, private read: ReadModel = readGlb) {
    assertManifest(manifest);
    this.manifest = structuredClone(manifest);
  }
  static async fromUrl(url: string, root = DEFAULT_ASSET_ROOT, read?: ReadModel): Promise<ModelCache> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`manifest-http-${response.status}`);
    return new ModelCache(await response.json(), root, read);
  }
  async load(id: string): Promise<ModelLease> {
    if (this.closed) throw new Error('model-cache-disposed');
    let entry = this.entries.get(id);
    if (!entry) {
      const definition = Object.hasOwn(this.manifest.models, id) ? this.manifest.models[id] : undefined;
      const created: Entry = { refs: 0, retired: false, placeholder: false, promise: Promise.resolve(undefined as never) };
      created.promise = Promise.resolve().then(() => {
        if (!definition) throw new Error('unknown-model');
        return this.read(assetUrl(this.root, definition.path));
      }).catch(() => { created.placeholder = true; return placeholder(); }).then(model => {
        const ranges = definition?.clipRanges;
        if (ranges && model.animations.length) {
          model = {
            ...model,
            animations: model.animations.map(clip => {
              const range = Object.hasOwn(ranges, clip.name) ? ranges[clip.name] : undefined;
              return range ? trimClip(clip, range[0], range[1]) : clip;
            }),
          };
        }
        const inPlace = Object.hasOwn(IN_PLACE_CLIPS, id) ? IN_PLACE_CLIPS[id] : undefined;
        const root = inPlace && model.animations.length ? model.scene.getObjectByName(ROOT_BONE) : undefined;
        if (inPlace && root) {
          // Held where the unit stands: the idle clip's first root key (the blend in and out then has no step), else the bind pose.
          const idle = model.animations.find(clip => clip.name === definition?.animations?.idle)?.tracks.find(track => track.name === `${ROOT_BONE}.position`);
          const rest = idle && idle.values.length >= 3 ? [idle.values[0], idle.values[1], idle.values[2]] as const : [root.position.x, root.position.y, root.position.z] as const;
          model = { ...model, animations: model.animations.map(clip => inPlace.includes(clip.name) ? holdRootInPlace(clip, ROOT_BONE, rest) : clip) };
        }
        // The manifest's clip segments, and those the code adds for a model (in-place-clips.ts CODE_CLIP_SEGMENTS).
        const code = Object.hasOwn(CODE_CLIP_SEGMENTS, id) ? CODE_CLIP_SEGMENTS[id] : undefined;
        const segments = code ? { ...code, ...definition?.clipSegments } : definition?.clipSegments;
        if (segments && model.animations.length) {
          const animations = [...model.animations];
          const names = new Set(animations.map(clip => clip.name));
          for (const [alias, [sourceName, start, end]] of Object.entries(segments)) {
            if (names.has(alias)) continue;
            const source = model.animations.find(clip => clip.name === sourceName);
            if (!source) continue;
            const trimmed = trimClip(source, start, end);
            trimmed.name = alias;
            animations.push(trimmed);
            names.add(alias);
          }
          model = { ...model, animations };
        }
        const unswitched = created.placeholder ? [] : unswitchedClips(model.scene, definition?.submeshVisibility);
        if (unswitched.length) {
          const missing = [...new Set(unswitched.flatMap(entry => entry.missing))].join(', ');
          console.warn(`[submesh-visibility] ${id}: ${unswitched.length} clip(s) switch nothing, model lacks ${missing}: ${unswitched.map(entry => entry.clip).join(', ')}`);
        }
        if (!created.placeholder && Object.hasOwn(CUTOUT_SUBMESHES, id)) cutOutSubmeshes(model.scene, CUTOUT_SUBMESHES[id]);
        created.model = model;
        return model;
      });
      entry = created;
      this.entries.set(id, entry);
    }
    entry.refs++;
    const current = entry;
    const model = await current.promise;
    const scene = clone(model.scene);
    const submeshVisibility = withClipHidden(withoutHeld(this.manifest.models[id]?.submeshVisibility, Object.hasOwn(HELD_SUBMESHES, id) ? HELD_SUBMESHES[id] : undefined),
      Object.hasOwn(CLIP_HIDDEN_SUBMESHES, id) ? CLIP_HIDDEN_SUBMESHES[id] : undefined);
    hideInitialSubmeshes(scene, submeshVisibility);
    let released = false;
    return { scene, animations: model.animations, placeholder: current.placeholder,
      castSequence: this.manifest.models[id]?.castSequence, castVariants: this.manifest.models[id]?.castVariants,
      formAnimations: this.manifest.models[id]?.formAnimations,
      attackSequence: this.manifest.models[id]?.attackSequence,
      attackRelease: this.manifest.models[id]?.attackRelease ?? (Object.hasOwn(WINDUP_ATTACK_RELEASE, id) ? WINDUP_ATTACK_RELEASE[id] : undefined),
      statusPose: this.manifest.models[id]?.statusPose,
      submeshVisibility,
      ...(Object.hasOwn(TIMED_FORMS, id) ? { timedForm: TIMED_FORMS[id], timedFormClips: this.manifest.models[id]?.timedFormClips, timedFormAnimations: this.manifest.models[id]?.timedFormAnimations } : {}),
      animationNames: { ...(Object.hasOwn(this.manifest.models, id) ? this.manifest.models[id].animations : {}) },
      release: () => {
        if (released) return;
        released = true;
        scene.removeFromParent();
        scene.traverse(object => { const skeleton = (object as import('three').SkinnedMesh).skeleton; skeleton?.dispose(); });
        if (--current.refs === 0 && current.retired) disposeModel(model);
      } };
  }
  evict(id: string): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    this.entries.delete(id);
    entry.retired = true;
    if (entry.refs === 0) {
      // Settled templates must release GPU textures before the host disposes its
      // renderer allocation records. Late loads retain the existing promise path.
      if (entry.model) disposeModel(entry.model); else void entry.promise.then(disposeModel);
    }
  }
  dispose(): void { this.closed = true; for (const id of this.entries.keys()) this.evict(id); }
}
