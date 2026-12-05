import { Camera, Group, Scene, Texture } from 'three';
import { describe, expect, it } from 'vitest';
import type { TimelineCue } from '../src/rendering/three-mode/vfx-ltk/timeline';
import { createVfxLibrary } from '../src/rendering/three-mode/vfx-ltk/loader';
import { cueAdditions, TF_CARD_BOW } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { createLtkRuntime, LTK_RUN_STATS } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { syntheticSystem } from './vfx-ltk-synthetic';

// Twisted Fate's cast throws three cards: the exported red card's flight, and the yellow and blue ones added beside it
// (cue-overrides.ts CUE_ADDITIONS), leaving and landing with it. Synthetic systems; the cue list is the export's.
const RED = '5c6b6f6a', YELLOW = 'c1ee471b', BLUE = 'e49f834b';
const exported: TimelineCue[] = [
  { system: '8740c168', action: 'cast', event: 'cast-start', delay: 0, duration: 0.3, bone: 'R_Hand' },
  { system: RED, action: 'cast', event: 'projectile', delay: 0.2, duration: 0.4, bone: 'R_Hand', travelSeconds: 0.4 },
  { system: 'e6795c96', action: 'cast', event: 'hit', delay: 0.6, duration: 1 },
];
const ids = ['8740c168', RED, YELLOW, BLUE, 'e6795c96'];

describe("Twisted Fate's three cards", () => {
  it('a cast flies the red, yellow and blue cards together', async () => {
    const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json')
      ? { version: 1, systems: Object.fromEntries(ids.map(id => [id, `systems/${id}.json`])), assets: { 'synthetic.tex': 'texture.png' }, skills: { twistedfate: exported } }
      : syntheticSystem(), readTexture: async () => new Texture() });
    const units = new Map<string, { root: Group; body: null; alive: boolean }>();
    const find = (id: string) => { let unit = units.get(id); if (!unit) { unit = { root: new Group(), body: null, alive: true }; unit.root.position.set(0, 0, id === 't' ? 177 : 0); units.set(id, unit); } return unit; };
    const runtime = createLtkRuntime(library, new Scene(), find, { budget: { live: 0, max: 100000 } });
    await runtime.warm('twistedfate');
    for (const id of Object.keys(LTK_RUN_STATS.started)) delete LTK_RUN_STATS.started[id];
    expect(runtime.play('twistedfate', 'tf', ['t'], 'cast')).toBe(true);
    const camera = new Camera();
    for (let t = 0; t < 0.3; t += 1 / 60) runtime.update(1 / 60, camera);
    expect([RED, YELLOW, BLUE].map(id => LTK_RUN_STATS.started[id] ?? 0)).toEqual([1, 1, 1]);
  });
  it('the added cards leave and land with the red one, one bowed out to each side', () => {
    const systems = Object.fromEntries(ids.map(id => [id, id]));
    const added = cueAdditions('twistedfate', systems).filter(cue => cue.action === 'cast');
    expect(added.map(cue => cue.system)).toEqual([YELLOW, BLUE]);
    for (const cue of added) expect(cue).toMatchObject({ event: 'projectile', delay: 0.2, travelSeconds: 0.4, bone: 'R_Hand' });
    expect(added.map(cue => cue.curve)).toEqual([TF_CARD_BOW[0], TF_CARD_BOW[1]]);
    expect(TF_CARD_BOW[0].control1[0]).toBe(-TF_CARD_BOW[1].control1[0]);
    expect(TF_CARD_BOW[0].control1[0]).not.toBe(0);
    // A loaded index without them adds nothing (as for every addition).
    expect(cueAdditions('twistedfate', { [RED]: RED })).toEqual([]);
  });
});
