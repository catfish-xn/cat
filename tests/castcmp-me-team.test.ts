import { describe, expect, it } from 'vitest';
import { layoutProblem, parseMeTeam, realUnits, runRealCombat, type RealSetup } from '../dev/castcmp/real-combat';
import { hexDistance } from '../src/simulation/board';

// castcmp --me-team enemy: the whole recorded scene on the far side (off by default).
const base: RealSetup = { unit: 'jinx', star: 2, form: null, foe: 'zeri', dist: 4, nfoes: 3, foestar: 2, ally: 'amumu', allystar: 2, meCell: { row: 4, col: 4 } };
const cellOf = (u: any) => u.location.cell as { row: number; col: number };

describe('castcmp --me-team', () => {
  it('reads enemy, or player / nothing for the default, and refuses anything else', () => {
    expect(parseMeTeam('enemy')).toEqual({ meTeam: 'enemy' });
    expect(parseMeTeam('player')).toEqual({});
    expect(parseMeTeam(undefined)).toEqual({});
    expect(parseMeTeam(null)).toEqual({});
    for (const bad of ['', 'Enemy', 'red', 'blue']) expect('why' in parseMeTeam(bad), bad).toBe(true);
  });

  it('without it, the scene is laid out exactly as before: the caster and its ally on the player side', () => {
    const units = realUnits(base);
    expect(units).toEqual(realUnits({ ...base, ...parseMeTeam(undefined) }));
    expect(units.find(u => u.id === 'me')).toMatchObject({ team: 'player', location: { cell: { row: 4, col: 4 } } });
    expect(units.filter(u => u.team === 'player').map(u => u.id).sort()).toEqual(['ally', 'me']);
  });

  it('with enemy, every unit changes side and its cell turns half a turn about the board centre, keeping every distance', () => {
    const near = realUnits(base), far = realUnits({ ...base, meTeam: 'enemy' });
    expect(far.map(u => u.id)).toEqual(near.map(u => u.id));
    for (const [i, u] of far.entries()) {
      expect(u.team).toBe(near[i]!.team === 'player' ? 'enemy' : 'player');
      expect(cellOf(u)).toEqual({ row: 7 - cellOf(near[i]!).row, col: 6 - cellOf(near[i]!).col });
      for (const [j, v] of far.entries()) expect(hexDistance(cellOf(u), cellOf(v))).toBe(hexDistance(cellOf(near[i]!), cellOf(near[j]!)));
    }
    expect(far.find(u => u.id === 'me')).toMatchObject({ team: 'enemy', location: { cell: { row: 3, col: 2 } } });
  });

  it('refuses items with it (they go to a side, not a unit), and keeps taking them without it', () => {
    expect(layoutProblem({ ...base, meTeam: 'enemy', items: { me: ['warmog'] } }, [])).toBe('--me-team enemy takes no --items / --foe-items');
    expect(layoutProblem({ ...base, meTeam: 'enemy', foeItems: { foe: ['warmog'] } }, [])).toBe('--me-team enemy takes no --items / --foe-items');
    expect(() => realUnits({ ...base, meTeam: 'enemy', items: { me: ['warmog'] } })).toThrow('--me-team enemy takes no --items / --foe-items');
    expect(layoutProblem({ ...base, items: { me: ['warmog'] } }, [])).toBeNull();
    expect(layoutProblem({ ...base, meTeam: 'enemy' }, [])).toBeNull();
  });

  it('the rules fight the far-side scene: the caster starts on the enemy side, where it stands', () => {
    let first: any;
    runRealCombat(realUnits({ ...base, meTeam: 'enemy' }), 1, state => { first ??= state; }, 1);
    expect(first.units.find((u: any) => u.id === 'me')).toMatchObject({ team: 'enemy', cell: { row: 3, col: 2 } });
    expect(first.units.find((u: any) => u.id === 'foe')).toMatchObject({ team: 'player' });
  });
});
