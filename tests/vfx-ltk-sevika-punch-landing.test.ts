import { describe, expect, it, vi } from 'vitest';
import { CUE_EXTRA_SKILLS, CUE_OVERRIDES } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { sevikaSkills } from '../src/rendering/three-mode/vfx-ltk/champions/sevika';
import { createBatch2VfxBridge } from '../src/rendering/three-mode/vfx-ltk/batch2-bridge';
import { SEVIKA_PUNCH_HIT_TICKS } from '../src/simulation/cast-windup';
import type { LtkPlayOptions } from '../src/rendering/three-mode/vfx-ltk/runtime';

// Fable 12-01: Sevika's punch hits play when the rules land her fist (the 'sevika-punch-thrown' marker's arrival tick), where
// the punch's damage settles, not a fixed time after the slot machine stops. Same hits as before; her glove layers unchanged.
describe("Sevika's punch hits land with her fist", () => {
  it('her punch keeps its glove layers and plays no hit of its own; its hits are the same two systems', () => {
    const cues = CUE_OVERRIDES['sevika-punch']!;
    expect(cues).toBe(sevikaSkills['sevika-punch']);
    expect(cues.map(c => [c.system, c.event])).toEqual([['42ceec5b', 'cast-start'], ['0badab98', 'cast-start']]);
    expect(CUE_EXTRA_SKILLS['sevika-punch-hit']!.map(c => [c.system, c.event, c.delay])).toEqual([['8ccb497d', 'hit', 0], ['95fb90ce', 'hit', 0]]);
  });
  it("play on her cast's target at the marker's arrival tick, and not in a replay's catch-up", () => {
    const play = vi.fn((_c: string, _s: string, _t: readonly string[], _a: string, _o: LtkPlayOptions) => true);
    const host = { unit: (id: string) => id === 'sev' ? { definitionId: 'sevika', alive: true, starLevel: 2 } : { definitionId: 'leona', alive: true }, board: () => null, play };
    const b = createBatch2VfxBridge(host as never);
    const cast = { type: 'cast', tick: 122, sourceId: 'sev', actionSeq: 32, targetIds: ['foe'] };
    b.begin([{ type: 'castOutcome', tick: 122, unitId: 'sev', abilityKey: 'sevika-ability', outcome: 'rocket', subOutcomes: [],
      castVariant: { actionSeq: 32, move: 'punch', channelTicks: 0, enhanced: false } }, cast] as never);
    expect(b.action('cast', 'sev', ['foe'], cast as never)).toBe(true);
    // The cast itself plays no punch hit.
    expect(play.mock.calls.some(c => c[4].skill === 'sevika-punch-hit')).toBe(false);
    play.mockClear();
    const marker = { type: 'abilityMarker', tick: 147, unitId: 'sev', marker: 'sevika-punch-thrown', cell: { col: 3, row: 2 }, arrivalTick: 147 + SEVIKA_PUNCH_HIT_TICKS };
    b.event(marker as never, true);
    expect(play.mock.calls.map(c => [c[2], c[4].skill])).toEqual([[['foe'], 'sevika-punch-hit']]);
    expect(play.mock.calls[0]![4].delay).toBeCloseTo(SEVIKA_PUNCH_HIT_TICKS * 0.05, 9);
    play.mockClear();
    b.event(marker as never, false);
    expect(play).not.toHaveBeenCalled();
  });
});
