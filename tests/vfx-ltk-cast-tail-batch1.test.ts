import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readVfxSystem } from '../src/rendering/three-mode/vfx-ltk/engine/parsing/readVfxSystem';
import { createDriver } from '../src/rendering/three-mode/vfx-ltk/engine/simulation/driver';
import { pointAnchor, ROOT_PARTICLES } from '../src/rendering/three-mode/vfx-ltk/particles';
import { ownSeconds } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { withCueOverrides, type VfxIndex } from '../src/rendering/three-mode/vfx-ltk/loader';
import { CUE_EXTRA_SKILLS, CUE_OVERRIDES, CUE_PATCHES } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import type { TimelineCue } from '../src/rendering/three-mode/vfx-ltk/timeline';

// Cast bursts cut at their cue's end while their smoke and glow were still in the air (12-09 scan), first batch: Akali's
// ground burst, Mel's dash landing, Sion's cast, revive and unbind bursts now play their whole own life.
describe('cast bursts that play their whole own life (first batch)', () => {
  it('the code lists carry it: Akali\'s ground burst and Mel\'s dash landing', () => {
    expect(CUE_OVERRIDES.akali!.find(cue => cue.system === 'd900f5b3')!.ownLife).toBe(true);
    expect(CUE_EXTRA_SKILLS['mel-dash']!.find(cue => cue.system === '9f8fe9f1')!.ownLife).toBe(true);
  });
  it('Sion\'s three lists as shipped get only that field on those cues', () => {
    expect(CUE_PATCHES['g23-sion']).toEqual({ '2b8d0d85': { ownLife: true } });
    expect(CUE_PATCHES['g23-sion-revive']).toEqual({ '9118f221': { ownLife: true } });
    expect(CUE_PATCHES['g23-sion-unbind']).toEqual({ '5afb9708': { ownLife: true }, '9118f221': { ownLife: true } });
  });
});

// With the assets (VFX_LTK_ROOT): the lists as the game plays them (shipped index + the repository's fixes), and each burst
// has particles left past its cue's end (so it was cut before), all of which its own life now covers.
const root = process.env.VFX_LTK_ROOT;
describe.skipIf(!root)('the first batch against its assets (VFX_LTK_ROOT)', () => {
  const lastParticle = (dir: string, index: VfxIndex, system: string) => {
    const model = readVfxSystem(JSON.parse(readFileSync(join(dir, index.systems[system]!), 'utf8')));
    const anchor = pointAnchor([0, 0, 0]);
    const driver = createDriver(1, { capacity: ROOT_PARTICLES, seekable: false, childBudget: 100, maxChildren: 8 });
    driver.swap(model);
    driver.steer({ life: 'once', height: 0, joints: () => anchor, motion: { kind: 'still', target: [0, 0, 400] } } as never);
    let last = 0;
    for (let f = 1; f <= 300; f++) { driver.advance(1 / 30); if (driver.pool.count) last = f / 30; }
    return { last, own: ownSeconds({ model } as never)! };
  };
  const cases: [string, string, string, string][] = [
    ['set13/tft13_akali', 'akali', 'd900f5b3', 'index'],
    ['batch3/tft13_sion', 'g23-sion', '2b8d0d85', 'index'],
    ['batch3/tft13_sion', 'g23-sion-revive', '9118f221', 'index'],
    ['batch3/tft13_sion', 'g23-sion-unbind', '5afb9708', 'index'],
    ['batch3/tft13_sion', 'g23-sion-unbind', '9118f221', 'index'],
    ['batch2/tft13_missmage', 'mel-dash', '9f8fe9f1', 'extra'],
  ];
  for (const [folder, skill, system, from] of cases) {
    it(`${skill} ${system}: played to its own end, which covers the particles left past the cue's end`, () => {
      const dir = join(root!, folder), index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8')) as VfxIndex;
      const played: readonly TimelineCue[] = from === 'index' ? withCueOverrides(index).skills[skill]! : CUE_EXTRA_SKILLS[skill]!;
      const cue = played.find(c => c.system === system)!;
      expect(cue.ownLife).toBe(true);
      const { last, own } = lastParticle(dir, index, system);
      expect(last).toBeGreaterThan(cue.duration);
      expect(own).toBeGreaterThanOrEqual(last - 1 / 30);
    });
  }
});
