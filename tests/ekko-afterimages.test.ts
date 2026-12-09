import { BoxGeometry, Group, Mesh, MeshStandardMaterial, NormalBlending, Scene, Texture, Vector3, type MeshBasicMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { createEkkoAfterimages, EKKO_AFTERIMAGE } from '../src/rendering/three-mode/ekko-afterimages';
import { CUE_OVERRIDES, EKKO_STRIKE_SECONDS } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { CAST_WINDUP_TICKS as RULES_WINDUP } from '../src/simulation/cast-windup';

// Ekko's afterimages (自定): synthetic body and places, made-up ids.
function setUp() {
  const scene = new Scene(), skin = new Texture();
  const body = new Group(); body.add(new Mesh(new BoxGeometry(1, 2, 1), new MeshStandardMaterial({ map: skin })));
  const places: Record<string, Vector3> = { e: new Vector3(0, 0, 0), a: new Vector3(100, 0, 0), b: new Vector3(100, 0, 60), c: new Vector3(100, 0, -60) };
  const hits: { at: number; target: string }[] = [];
  let clock = 0;
  const images = createEkkoAfterimages({ scene, body: () => body, place: id => places[id] ?? null, cell: () => 60, strikeClip: () => null,
    hit: (_source, target) => hits.push({ at: clock, target }) });
  const shown = () => scene.children.filter(child => child.name === 'ekko-afterimage' && child.visible);
  const step = (until: number) => { while (clock < until - 1e-9) { const dt = Math.min(1 / 60, until - clock); clock += dt; images.update(dt); } };
  return { scene, skin, images, hits, shown, step };
}

describe("Ekko's afterimages", () => {
  it('each is his own skin, see-through and tinted, not an additive white shape', () => {
    const { scene, skin, images } = setUp();
    expect(images.play('e', ['a'], 0.8)).toBe(true);
    const materials = scene.children.filter(c => c.name === 'ekko-afterimage').flatMap(root => {
      const out: MeshBasicMaterial[] = []; root.traverse(node => { if ((node as Mesh).isMesh) out.push((node as Mesh).material as MeshBasicMaterial); }); return out; });
    expect(materials.length).toBeGreaterThan(0);
    for (const material of materials) {
      expect(material.map).toBe(skin);
      expect(material.blending).toBe(NormalBlending);
      expect(material.transparent).toBe(true);
      expect(material.opacity).toBeLessThan(1);
      // Lifted above his skin and leaning cyan (blue and green over red), so they read on the sand floor.
      expect(material.color.g).toBeGreaterThan(1); expect(material.color.b).toBeGreaterThan(material.color.r);
    }
  });

  it('they come one after another, the last landing on the given beat, each with a hit on the enemy it strikes; they last until it', () => {
    const { images, hits, step } = setUp();
    images.play('e', ['a', 'b', 'c'], 0.8);
    // Four at his target, one at each other enemy hit, the hits in turn ending on the beat.
    step(1.2);
    expect(hits.map(h => h.target).sort()).toEqual(['a', 'a', 'a', 'a', 'b', 'c']);
    for (let k = 1; k < hits.length; k++) expect(hits[k]!.at).toBeGreaterThanOrEqual(hits[k - 1]!.at);
    expect(hits[hits.length - 1]!.at).toBeCloseTo(0.8, 1);
  });

  it('none ends early: from the first start (0.24 s here) through the last landing, flaring there, and gone after its fade', () => {
    const { images, shown, step } = setUp();
    images.play('e', ['a'], 0.8);
    for (const t of [0.3, 0.6, 0.75, 0.8]) { step(t); expect(shown().length, `at ${t}`).toBeGreaterThan(0); }
    step(0.8 + EKKO_AFTERIMAGE.flare / 2);
    const flaring = shown().flatMap(root => { const out: number[] = []; root.traverse(node => { if ((node as Mesh).isMesh) out.push(((node as Mesh).material as MeshBasicMaterial).opacity); }); return out; });
    expect(Math.max(...flaring)).toBeGreaterThan(EKKO_AFTERIMAGE.opacity);
    for (const t of [0.9, 0.95]) { step(t); expect(shown().length, `at ${t}`).toBeGreaterThan(0); }
    step(0.8 + EKKO_AFTERIMAGE.dash + EKKO_AFTERIMAGE.flare + EKKO_AFTERIMAGE.fade + 0.05);
    expect(shown()).toHaveLength(0);
    expect(images.size).toBe(0);
  });

  it('his strike lands on the rules\' own wind-up, his damage beat (their constant, not a number of ours)', () => {
    expect(EKKO_STRIKE_SECONDS).toBeCloseTo(RULES_WINDUP.ekko / 20, 9);
    expect(EKKO_STRIKE_SECONDS).toBeGreaterThan(0);
  });

  it('his big green burst waits for the rules\' damage beat, when his last afterimage lands', () => {
    for (const system of ['970252f2', 'dda9e01c']) expect(CUE_OVERRIDES.ekko!.find(c => c.system === system)!.delay).toBe(EKKO_STRIKE_SECONDS);
  });
});
