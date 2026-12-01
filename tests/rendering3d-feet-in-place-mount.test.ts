import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PerspectiveCamera, Scene, SkinnedMesh as SkinnedMeshType } from 'three';
import type { BoardFeedListener, BoardFrame, BoardPiece } from '../src/rendering/board-feed';
import type { DisplayCombatEvent } from '../src/presentation/combat-display';
import type { Renderer3d } from '../src/rendering/three-mode/contract';
import type { ModelLease } from '../src/rendering3d';

// Through the mounted renderer (only the GPU/DOM and asset I/O substituted, as in rendering3d-facing.test.ts): a cast clip
// that carries its own travel keeps the feet where they stood in idle for a model listed in FEET_IN_PLACE_CLIPS (Trundle's
// bite), while an unlisted model playing the very same clip still travels with it.
class Canvas {
  className = ''; style = { cursor: '' };
  addEventListener(): void {} removeEventListener(): void {}
  getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 600 }; }
  hasPointerCapture(): boolean { return false; }
  remove(): void {}
}
const piece = (changes: Partial<BoardPiece>): BoardPiece => ({
  id: 'unit', definitionId: 'model', team: 'player', starLevel: 1, x: 150, y: 130, alive: true, visible: true, ...changes,
});
const frame = (pieces: readonly BoardPiece[], fighting: boolean): BoardFrame => ({
  rows: 4, columns: 4, hexRadius: 34, origin: { x: 50, y: 50 }, bench: [], pieces, fighting, dragging: null,
});

describe('a feet-in-place cast clip through the renderer', () => {
  let three: typeof import('three'), core: typeof import('../src/rendering3d');
  let mounted: Renderer3d | undefined, listener: BoardFeedListener, now: number, nextId: number;
  let callbacks: Map<number, FrameRequestCallback>;

  /** Two skinned feet under a Root bone; the cast clip carries Root sideways and forward, as a clip's own travel does. */
  const skinnedModel = () => {
    const body = new three.Group(), root = new three.Bone(), left = new three.Bone(), right = new three.Bone();
    root.name = 'Root'; left.name = 'L_Foot'; right.name = 'R_Foot'; root.add(left, right); body.add(root);
    const feet: SkinnedMeshType[] = [];
    for (const [x, bone] of [[-6, 1], [6, 2]] as const) {
      const geometry = new three.BoxGeometry(4, 4, 8, 2, 1, 2).translate(x, 2, 0), count = geometry.attributes.position!.count;
      const weights = new Float32Array(count * 4), indices = new Uint16Array(count * 4);
      for (let i = 0; i < count; i++) { weights[i * 4] = 1; indices[i * 4] = bone; }
      geometry.setAttribute('skinIndex', new three.Uint16BufferAttribute(indices, 4));
      geometry.setAttribute('skinWeight', new three.Float32BufferAttribute(weights, 4));
      const mesh = new three.SkinnedMesh(geometry, new three.MeshBasicMaterial()); body.add(mesh);
      body.updateMatrixWorld(true); mesh.bind(new three.Skeleton([root, left, right])); feet.push(mesh);
    }
    // A tall body piece so the model has a height to fit (weighted to the root, travels with it).
    const torso = new three.BoxGeometry(10, 60, 6).translate(0, 34, 0), n = torso.attributes.position!.count;
    const tw = new Float32Array(n * 4), ti = new Uint16Array(n * 4); for (let i = 0; i < n; i++) tw[i * 4] = 1;
    torso.setAttribute('skinIndex', new three.Uint16BufferAttribute(ti, 4)); torso.setAttribute('skinWeight', new three.Float32BufferAttribute(tw, 4));
    const trunk = new three.SkinnedMesh(torso, new three.MeshBasicMaterial()); body.add(trunk); body.updateMatrixWorld(true); trunk.bind(new three.Skeleton([root, left, right]));
    const idle = new three.AnimationClip('idle1', 1, [new three.NumberKeyframeTrack('Root.position[y]', [0, 0.5, 1], [0, 0.5, 0])]);
    const bite = new three.AnimationClip('bite', 1.2, [new three.NumberKeyframeTrack('Root.position[x]', [0, 0.4, 1.2], [0, 30, 30]),
      new three.NumberKeyframeTrack('Root.position[z]', [0, 0.4, 1.2], [0, 20, 20])]);
    return { body, feet, animations: [idle, bite] };
  };
  const feetCentre = (feet: readonly SkinnedMeshType[]) => {
    const point = new three.Vector3(); let x = 0, z = 0, count = 0;
    for (const mesh of feet) { mesh.updateMatrixWorld(true); mesh.skeleton.update();
      for (let v = 0; v < mesh.geometry.attributes.position!.count; v++) { mesh.getVertexPosition(v, point).applyMatrix4(mesh.matrixWorld); x += point.x; z += point.z; count++; } }
    return { x: x / count, z: z / count };
  };
  const leases: { id: string; feet: SkinnedMeshType[] }[] = [];

  beforeEach(async () => {
    vi.resetModules(); leases.length = 0;
    now = 0; nextId = 0; callbacks = new Map();
    const canvas = new Canvas();
    vi.stubGlobal('window', { devicePixelRatio: 1 }); vi.stubGlobal('indexedDB', undefined);
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callbacks.set(++nextId, callback); return nextId; });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => callbacks.delete(id));
    const entry = { path: 'model.glb', unitScale: 1, animations: { idle: 'idle1', cast: 'bite' } };
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => Response.json({ schemaVersion: 1, models: { trundle: entry, warwick: entry } })));
    vi.doMock('three', async importOriginal => ({
      ...await importOriginal<typeof import('three')>(),
      WebGLRenderer: class {
        domElement = canvas;
        setPixelRatio(): void {} setSize(): void {}
        render(scene: Scene, camera: PerspectiveCamera): void { scene.updateMatrixWorld(true); camera.updateMatrixWorld(true); }
        dispose(): void {} forceContextLoss(): void {}
      },
    }));
    three = await import('three'); core = await import('../src/rendering3d');
    vi.spyOn(core.ModelCache.prototype, 'load').mockImplementation(async (id: string) => {
      const model = skinnedModel(); leases.push({ id, feet: model.feet });
      const lease: ModelLease = { scene: model.body, placeholder: false, animations: model.animations,
        animationNames: { idle: 'idle1', cast: 'bite' }, release: () => model.body.removeFromParent() };
      return lease;
    });
    const renderer = await import('../src/rendering/three-mode/placeholder-renderer');
    const controls = { hover: vi.fn(), select: vi.fn(), dragStart: vi.fn(() => false), dragMove: vi.fn(() => ({ allowed: false })), dragEnd: vi.fn(), dragCancel: vi.fn() };
    renderer.useBoardFeed({ subscribe(next) { listener = next; return () => {}; }, controls: () => controls as never });
    mounted = await renderer.mountRenderer3d({ clientWidth: 800, clientHeight: 600, append() {} } as unknown as HTMLElement, { assetBase: '/memory/' });
    advance(1);
  });
  afterEach(() => {
    mounted?.dispose(); mounted = undefined;
    vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.doUnmock('three'); vi.resetModules();
  });

  function advance(milliseconds: number): void {
    while (milliseconds > 0) {
      const step = Math.min(milliseconds, 16); now += step; milliseconds -= step;
      const pending = [...callbacks.values()]; callbacks.clear();
      for (const callback of pending) callback(now);
    }
  }
  async function publish(pieces: readonly BoardPiece[], fighting: boolean): Promise<void> {
    listener.frame(frame(pieces, fighting));
    for (let i = 0; i < 10; i++) await Promise.resolve();
    advance(1);
  }

  /** How far the caster's feet are from where they stood in idle, at the height of its cast clip's travel. */
  const castDrift = async (definitionId: string) => {
    const me = piece({ id: 'me', x: 150, y: 200, definitionId }), foe = piece({ id: 'foe', team: 'enemy', x: 250, y: 200, definitionId: 'warwick' });
    await publish([me, foe], false);
    await vi.waitFor(async () => { await Promise.all(vi.mocked(core.ModelCache.prototype.load).mock.results.map(r => r.value)); expect(leases.length).toBeGreaterThanOrEqual(2); });
    await publish([me, foe], false); advance(300);
    await publish([me, foe], true); advance(300);
    const caster = leases.find(lease => lease.id === definitionId)!;
    const rest = feetCentre(caster.feet);
    listener.events([{ type: 'cast', tick: 1, eventSeq: 0, sourceId: 'me', targetIds: ['foe'], completed: true, actionSeq: 1 } as unknown as DisplayCombatEvent]);
    advance(600); // past the clip's travel (0.4 s) and the 120 ms blend
    const during = feetCentre(caster.feet);
    return Math.hypot(during.x - rest.x, during.z - rest.z);
  };

  it('Trundle keeps his feet where they stood in idle while his cast clip travels', async () => {
    const trundle = await castDrift('trundle');
    expect(trundle).toBeLessThan(0.05);
  });
  it('the unlisted control: the same clip on another model carries its feet along', async () => {
    const warwick = await castDrift('warwick');
    expect(warwick).toBeGreaterThan(1);
  });
});
