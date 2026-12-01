import { describe, expect, it, vi } from 'vitest';
import { CUE_EXTRA_SKILLS, CUE_OVERRIDES } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { sevikaSkills, SEVIKA_SLOT_SECONDS } from '../src/rendering/three-mode/vfx-ltk/champions/sevika';
import { createBatch2VfxBridge } from '../src/rendering/three-mode/vfx-ltk/batch2-bridge';
import { SEVIKA_PUNCH_HIT_TICKS } from '../src/simulation/cast-windup';
import type { LtkPlayOptions } from '../src/rendering/three-mode/vfx-ltk/runtime';

// Fable 12-01: Sevika's punch lands with the white-cored orange burst (aff783f8, her first spell's own hit), not her extending
// punch's cyan ground slam (8ccb497d) or its target bubble (95fb90ce), and it lands when the rules land her fist (the
// 'sevika-punch-thrown' marker's arrival tick), where the punch's damage settles. Her glove layers stay as they were.
describe("Sevika's punch hit", () => {
  it('her punch keeps its glove layers and plays no hit of its own; its hit is aff783f8', () => {
    const cues = CUE_OVERRIDES['sevika-punch']!;
    expect(cues).toBe(sevikaSkills['sevika-punch']);
    expect(cues.map(c => [c.system, c.event])).toEqual([['42ceec5b', 'cast-start'], ['0badab98', 'cast-start']]);
    expect(CUE_EXTRA_SKILLS['sevika-punch-hit']!.map(c => [c.system, c.event, c.delay, c.bone])).toEqual([['aff783f8', 'hit', 0, 'C_BUFFBONE_GLB_CHEST_LOC']]);
  });
  it("plays on her cast's target when the rules land her fist, not before", () => {
    const play = vi.fn((_c: string, _s: string, _t: readonly string[], _a: string, _o: LtkPlayOptions) => true);
    const host = { unit: (id: string) => id === 'sev' ? { definitionId: 'sevika', alive: true, starLevel: 2 } : { definitionId: 'leona', alive: true }, board: () => null, play };
    const b = createBatch2VfxBridge(host as never);
    const cast = { type: 'cast', tick: 122, sourceId: 'sev', actionSeq: 32, targetIds: ['foe'] };
    b.begin([{ type: 'castOutcome', tick: 122, unitId: 'sev', abilityKey: 'sevika-ability', outcome: 'rocket', subOutcomes: [],
      castVariant: { actionSeq: 32, move: 'punch', channelTicks: 0, enhanced: false } }, cast] as never);
    expect(b.action('cast', 'sev', ['foe'], cast as never)).toBe(true);
    play.mockClear();
    b.event({ type: 'abilityMarker', tick: 147, unitId: 'sev', marker: 'sevika-punch-thrown', cell: { col: 3, row: 2 }, arrivalTick: 167 } as never, true);
    expect(play.mock.calls.map(c => [c[2], c[4].skill])).toEqual([[['foe'], 'sevika-punch-hit']]);
    expect(play.mock.calls[0]![4].delay).toBeCloseTo(SEVIKA_PUNCH_HIT_TICKS * 0.05, 9);
    // In a replay's catch-up it plays nothing.
    play.mockClear();
    b.event({ type: 'abilityMarker', tick: 147, unitId: 'sev', marker: 'sevika-punch-thrown', cell: { col: 3, row: 2 }, arrivalTick: 167 } as never, false);
    expect(play).not.toHaveBeenCalled();
    expect(SEVIKA_SLOT_SECONDS).toBeGreaterThan(0);
  });
});
