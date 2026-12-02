import { describe, expect, it } from 'vitest';
import { Texture } from 'three';
import { createVfxLibrary } from '../src/rendering/three-mode/vfx-ltk/loader';
import { EMITTER_WIDTH, MEL_ARC_WIDTH } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { syntheticSystem } from './vfx-ltk-synthetic';

describe('vfx-ltk EMITTER_WIDTH', () => {
  it("draws Mel's plain-cast bolt trails wider by the fitted factor, and nothing else", () => {
    expect(Object.keys(EMITTER_WIDTH)).toEqual(['fe407ac6']);
    expect(Object.values(EMITTER_WIDTH.fe407ac6!).every(factor => factor === MEL_ARC_WIDTH)).toBe(true);
    expect(MEL_ARC_WIDTH).toBeGreaterThan(1); expect(MEL_ARC_WIDTH).toBeLessThanOrEqual(3);
  });
  it('multiplies only the named emitter\'s width (birthScale0.x) of the named system', async () => {
    const index = { version: 1, systems: { fe407ac6: 'systems/a.json', other: 'systems/b.json' }, assets: { 'synthetic.tex': 'textures/a.png' }, skills: {} };
    const named = (name: string) => syntheticSystem({ emitterName: { type: 'string', value: name } });
    let next = 'tail1';
    const library = createVfxLibrary('/r/', { readJson: async (url: string) => url.endsWith('index.json') ? index : named(next), readTexture: async () => new Texture() });
    const plain = (await library.load('other')).model.emitters[0]!;
    const wide = (await library.load('fe407ac6')).model.emitters[0]!;
    expect(wide.birthScale0.constant[0]).toBeCloseTo(plain.birthScale0.constant[0]! * MEL_ARC_WIDTH);
    expect(wide.birthScale0.constant.slice(1)).toEqual(plain.birthScale0.constant.slice(1));
    next = 'Bullet_Head1';
    const other = createVfxLibrary('/r/', { readJson: async (url: string) => url.endsWith('index.json') ? index : named(next), readTexture: async () => new Texture() });
    expect((await other.load('fe407ac6')).model.emitters[0]!.birthScale0.constant).toEqual(plain.birthScale0.constant);
  });
});
