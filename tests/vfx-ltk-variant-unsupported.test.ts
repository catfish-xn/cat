import { Group, Scene, Texture } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { batch3Timelines } from '../src/rendering/three-mode/vfx-ltk/batch3';
import { CUE_ADDITIONS, CUE_OVERRIDES } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { createVfxLibrary } from '../src/rendering/three-mode/vfx-ltk/loader';
import { createLtkRuntime, VARIANT_UNSUPPORTED_FIELDS, variantUnsupported } from '../src/rendering/three-mode/vfx-ltk/runtime';
import type { TimelineCue } from '../src/rendering/three-mode/vfx-ltk/timeline';
import { syntheticSystem } from './vfx-ltk-synthetic';

// A variant play (playVariant: the batch-3 champions' casts and states) queues each cue as mapped and leaves out what only
// play() applies (VARIANT_UNSUPPORTED_FIELDS). 12-01: Swain's onward crows, cued with such fields, were never drawn.
describe('variant plays and the fields they leave out', () => {
  it('no list a batch-3 champion plays as a variant names a field a variant play leaves out', () => {
    const found: string[] = [];
    for (const lists of Object.values(batch3Timelines)) for (const [key, exported] of Object.entries(lists as Record<string, readonly TimelineCue[]>)) {
      const cues = [...(Object.hasOwn(CUE_OVERRIDES, key) ? CUE_OVERRIDES[key]! : exported), ...(Object.hasOwn(CUE_ADDITIONS, key) ? CUE_ADDITIONS[key]! : [])];
      for (const field of variantUnsupported(cues)) found.push(`${key}: ${field}`);
    }
    expect(found).toEqual([]);
  });
  it('names each such field once', () => {
    const cues: TimelineCue[] = [
      { system: 's', event: 'projectile', delay: 0, duration: 1, travelSeconds: 1, fromPrimary: true, together: 'a' },
      { system: 's', event: 'projectile', delay: 0, duration: 1, travelSeconds: 1, together: 'a', flightTicks: { perCell: 1, min: 1 } }];
    expect(variantUnsupported(cues)).toEqual(['fromPrimary', 'flightTicks', 'together']);
    expect(variantUnsupported([{ system: 's', event: 'hit', delay: 0, duration: 1 }])).toEqual([]);
    expect(VARIANT_UNSUPPORTED_FIELDS).toContain('ownLife');
  });
  it('a variant play that meets one says so once, and still plays the rest', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const cue: TimelineCue = { system: 'sample', action: 'cast', event: 'hit', delay: 0, duration: 0.5, together: 'pair' };
    const index = { version: 1, systems: { sample: 'systems/sample.json' }, assets: { 'synthetic.tex': 'texture.png' }, skills: { caitlyn: [{ ...cue, together: undefined }], 'caitlyn-guarded': [cue] } };
    const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json') ? index : syntheticSystem(), readTexture: async () => new Texture() });
    const scene = new Scene(), units = new Map(['caster', 'foe'].map((id, i) => {
      const root = new Group(); root.position.set(i * 100, 0, 0); scene.add(root); root.updateMatrixWorld();
      return [id, { root, body: null, alive: true, disposed: false }];
    }));
    const runtime = createLtkRuntime(library, scene, id => units.get(id), {});
    await runtime.warm('caitlyn');
    const { LTK_RUN_STATS } = await import('../src/rendering/three-mode/vfx-ltk/runtime');
    expect(runtime.playVariant('caitlyn', 'caitlyn-guarded', 'caster', ['foe']), JSON.stringify(LTK_RUN_STATS.refused)).toBe(true);
    expect(runtime.playVariant('caitlyn', 'caitlyn-guarded', 'caster', ['foe'])).toBe(true);
    const said = warn.mock.calls.map(c => String(c[0])).filter(text => text.includes("'caitlyn-guarded'"));
    expect(said).toHaveLength(1);
    expect(said[0]).toContain('together');
    runtime.dispose(); warn.mockRestore();
  });
});
