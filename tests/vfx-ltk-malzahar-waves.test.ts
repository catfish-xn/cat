import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CUE_EXTRA_SKILLS, CUE_OVERRIDES } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { MALZAHAR_WAVE, malzaharWaveSkill, malzaharWaves } from '../src/rendering/three-mode/vfx-ltk/malzahar-waves';
import { mapSkillTimeline } from '../src/rendering/three-mode/vfx-ltk/timeline';

// Malzahar at 3 stars (12-01): a wave from each side edge on every row, his own side's rows first, crystals at the edges.
// Timings and sizes are fitted to live-server footage, not original data. Display only: the rules are unchanged.
const BOLT = '7d0f4b1e', PORTAL = '10e4e326';

describe('vfx-ltk Malzahar 3-star waves', () => {
  it('two waves per row, from his own back edge across the board, one row gap apart', () => {
    const bottom = malzaharWaves(5, 8);
    expect(bottom).toHaveLength(16);
    expect(bottom.filter((_, i) => i % 2 === 0).map(w => w.row)).toEqual([7, 6, 5, 4, 3, 2, 1, 0]);
    expect(bottom.every((w, i) => w.side === (i % 2 === 0 ? -1 : 1))).toBe(true);
    bottom.forEach((w, i) => expect(w.delay).toBeCloseTo(MALZAHAR_WAVE.start + Math.floor(i / 2) * MALZAHAR_WAVE.rowGap, 9));
    // A caster on the top half starts from the top edge.
    expect(malzaharWaves(2, 8).filter((_, i) => i % 2 === 0).map(w => w.row)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('every other row raises the edge crystals; every row keeps both waves', () => {
    const waves = malzaharWaves(5, 8);
    expect(waves.filter(w => w.wall)).toHaveLength(8);
    expect(waves.filter(w => w.wall && w.side < 0).map(w => w.row)).toEqual([7, 5, 3, 1]);
    expect(waves.map(malzaharWaveSkill).filter(k => k.endsWith('-only'))).toHaveLength(8);
  });

  it('each wave skill runs his missile along the row toward the middle; the crystals give way first', () => {
    for (const [key, side] of [['malzahar-wave-left', 1], ['malzahar-wave-right', -1]] as const) {
      const withWall = CUE_EXTRA_SKILLS[key]!, only = CUE_EXTRA_SKILLS[`${key}-only`]!;
      const missile = withWall.find(c => c.system === BOLT)!;
      expect(missile).toMatchObject({ event: 'projectile', location: 'board', rowSide: side });
      expect(missile.rowCells! / missile.rowSpeed!).toBeCloseTo(missile.travelSeconds!, 1);
      expect(withWall.find(c => c.system === PORTAL)).toMatchObject({ event: 'cast-start', location: 'board', rank: 'decorative' });
      expect(only).toEqual([missile]);
    }
    // His 1- and 2-star cast is unchanged: nothing flies from him.
    expect(CUE_OVERRIDES.malzahar!.some(c => c.system === BOLT)).toBe(false);
  });

  it('a board-placed row missile maps to a spawn at its board point', () => {
    const { spawns, unsupported } = mapSkillTimeline(CUE_EXTRA_SKILLS['malzahar-wave-left-only']!, 'm', [], [10, 0, 20]);
    expect(unsupported).toEqual([]);
    expect(spawns).toHaveLength(1);
    expect(spawns[0]).toMatchObject({ system: BOLT, point: [10, 0, 20], rowSide: 1 });
  });

  it('the renderer draws the waves at 3 stars and the gate otherwise', () => {
    const source = readFileSync(new URL('../src/rendering/three-mode/placeholder-renderer.ts', import.meta.url), 'utf8');
    const at = source.indexOf("event.type === 'cast' && event.area?.cells.length");
    const block = source.slice(at, source.indexOf('\n      // Jayce', at));
    expect(block).toContain('view?.starLevel === 3');
    expect(block).toContain('malzaharWaves(row, board.rows)');
    expect(block).toContain('skill: malzaharWaveSkill(wave)');
    expect(block).toContain("skill: 'malzahar-gate'");
  });
});
