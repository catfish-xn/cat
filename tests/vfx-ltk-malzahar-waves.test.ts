import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CUE_EXTRA_SKILLS, CUE_OVERRIDES, MALZAHAR_WAVE_DENSITY, MALZAHAR_WAVE_PLAY_OUT } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { MALZAHAR_WAVE, malzaharRowPlays, malzaharWaves } from '../src/rendering/three-mode/vfx-ltk/malzahar-waves';
import { mapSkillTimeline } from '../src/rendering/three-mode/vfx-ltk/timeline';

// Malzahar at 3 stars (12-01): a wave from each side edge on every row, his own side's rows first, crystals at the edges.
// Timings and sizes are fitted to live-server footage, not original data. Display only: the rules are unchanged.
const BOLT = '7d0f4b1e', PORTAL = '10e4e326';

describe('vfx-ltk Malzahar 3-star waves', () => {
  it('one play per row, from his own back edge across the board, one row gap apart', () => {
    const bottom = malzaharWaves(5, 8);
    expect(bottom.map(w => w.row)).toEqual([7, 6, 5, 4, 3, 2, 1, 0]);
    bottom.forEach((w, k) => expect(w.delay).toBeCloseTo(MALZAHAR_WAVE.start + k * MALZAHAR_WAVE.rowGap, 9));
    // A caster on the top half starts from the top edge.
    expect(malzaharWaves(2, 8).map(w => w.row)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('every other row raises the edge crystals; every row keeps both waves', () => {
    const waves = malzaharWaves(5, 8);
    expect(waves.filter(w => w.wall).map(w => w.row)).toEqual([7, 5, 3, 1]);
    expect(waves.map(w => malzaharRowPlays(w).map(p => p.skill))).toEqual(waves.map(w => w.wall ? ['malzahar-wave', 'malzahar-wall'] : ['malzahar-wave']));
  });

  it('every row ends together, the walls after the waves; each wave reaches the middle at the same pace', () => {
    for (const w of malzaharWaves(5, 8)) {
      const since = w.delay - MALZAHAR_WAVE.start, [waves, walls] = malzaharRowPlays(w);
      expect(since + waves!.hold.until).toBeCloseTo(MALZAHAR_WAVE.wavesEnd, 9);
      if (walls) expect(since + walls.hold.until).toBeCloseTo(MALZAHAR_WAVE.wallsEnd, 9);
      expect(waves!.arriveShare! * (waves!.hold.until - MALZAHAR_WAVE.waveLead)).toBeCloseTo(MALZAHAR_WAVE.arrive, 9);
    }
    expect(MALZAHAR_WAVE.wallsEnd).toBeGreaterThan(MALZAHAR_WAVE.wavesEnd);
  });

  it('a row: his missile from each edge to the middle as one group, the crystals at both edges a decorative group', () => {
    const missiles0 = CUE_EXTRA_SKILLS['malzahar-wave']!, walls0 = CUE_EXTRA_SKILLS['malzahar-wall']!, row = [...missiles0, ...walls0];
    const missiles = row.filter(c => c.system === BOLT), walls = row.filter(c => c.system === PORTAL);
    expect(missiles.map(c => [c.rowSide, c.boardShift ?? 0])).toEqual([[1, 0], [-1, MALZAHAR_WAVE.span]]);
    for (const c of missiles) {
      expect(c).toMatchObject({ event: 'projectile', location: 'board', together: 'wave' });
      // It fades out while it waits at the middle: the fade starts after it arrives (the play's arriveShare).
      expect(c).toMatchObject({ fadeOut: true });
      // Its own (shortest) play-out, written down: a projectile cue without one would belong in LINGER_PLAY_OUT.
      expect(c.playOut).toBe(MALZAHAR_WAVE_PLAY_OUT);
      expect(c.stopAfter!).toBeLessThan(c.duration);
      expect(c.density).toBe(MALZAHAR_WAVE_DENSITY.missile);
    }
    expect(walls.map(c => c.boardShift ?? 0)).toEqual([0, MALZAHAR_WAVE.span]);
    for (const c of walls) expect(c).toMatchObject({ event: 'cast-start', location: 'board', rank: 'decorative', together: 'wall', density: MALZAHAR_WAVE_DENSITY.wall });
    expect(missiles0).toEqual(missiles);
    expect(walls0).toEqual(walls);
    // The right start is the left one mirrored across the board's middle: both missiles meet there.
    expect(MALZAHAR_WAVE.span).toBeCloseTo(2 * missiles[0]!.rowCells!, 9);
    // His 1- and 2-star cast is unchanged: nothing flies from him.
    expect(CUE_OVERRIDES.malzahar!.some(c => c.system === BOLT)).toBe(false);
  });

  it('a board-placed row maps each cue to its board point', () => {
    const { spawns, unsupported } = mapSkillTimeline(CUE_EXTRA_SKILLS['malzahar-wave']!, 'm', [], [10, 0, 20]);
    expect(unsupported).toEqual([]);
    expect(spawns.map(s => [s.system, s.point, s.rowSide, s.boardShift ?? 0])).toEqual([[BOLT, [10, 0, 20], 1, 0], [BOLT, [10, 0, 20], -1, MALZAHAR_WAVE.span]]);
  });

  it('the renderer draws the waves at 3 stars and the gate otherwise', () => {
    const source = readFileSync(new URL('../src/rendering/three-mode/placeholder-renderer.ts', import.meta.url), 'utf8');
    const at = source.indexOf("event.type === 'cast' && event.area?.cells.length");
    const block = source.slice(at, source.indexOf('\n      // Jayce', at));
    expect(block).toContain('view?.starLevel === 3');
    expect(block).toContain('malzaharWaves(row, board.rows)');
    expect(block).toContain('malzaharRowPlays(wave)');
    expect(block).toContain("skill: 'malzahar-gate'");
  });
});
