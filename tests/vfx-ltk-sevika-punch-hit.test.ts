import { describe, expect, it } from 'vitest';
import { CUE_OVERRIDES } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { sevikaSkills } from '../src/rendering/three-mode/vfx-ltk/champions/sevika';

// Fable 12-01: Sevika's punch lands with the white-cored orange burst (aff783f8, her first spell's own hit), not her extending
// punch's cyan ground slam (8ccb497d) or its target bubble (95fb90ce); its glove layers stay as they were.
describe("Sevika's punch hit", () => {
  it('plays aff783f8 on her primary target where the slam and the bubble played, and neither of those', () => {
    const cues = CUE_OVERRIDES['sevika-punch']!;
    expect(cues).toBe(sevikaSkills['sevika-punch']);
    const hits = cues.filter(c => c.event === 'hit');
    expect(hits.map(c => [c.system, c.primary, c.delay, c.duration])).toEqual([['aff783f8', true, .8, .8]]);
    expect(cues.some(c => c.system === '8ccb497d' || c.system === '95fb90ce')).toBe(false);
    expect(cues.filter(c => c.event === 'cast-start').map(c => c.system)).toEqual(['42ceec5b', '0badab98']);
  });
});
