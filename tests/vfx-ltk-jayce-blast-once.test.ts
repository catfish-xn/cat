import { afterEach, describe, expect, it, vi } from 'vitest';
import { createJayceCrystals } from '../src/rendering/three-mode/vfx-ltk/jayce-crystals';
import { JAYCE_CRYSTAL_STAY } from '../src/rendering/three-mode/vfx-ltk/champions/jayce';
import { createCombatFeedbackRenderer } from '../src/stats/combat-feedback-renderer';
import type { SceneCombatEvent } from '../src/presentation/combat-display';
import { realUnits, runRealCombat } from '../dev/castcmp/real-combat';

// Jayce's crystals going off on one cell at one moment draw one explosion (they would overlap exactly), so a full round
// does not crowd other effects off the board (jayce-crystals.ts); different cells, or another moment, each draw their own.
// Each crystal's stay still ends with its own explosion; the damage numbers come from the rules' damage packets, which
// this never sees (the feedback renderer shows them as before).
type Phase = 'landed' | 'exploded';
const event = (crystal: number, phase: Phase, tick: number) => ({ type: 'jayceCrystal' as const, unitId: 'j', phase, crystal, tick });
function recorder() {
  const calls: string[] = [];
  const crystals = createJayceCrystals({
    stopSystems: (source, systems) => { calls.push(`stop ${source} ${systems.join(',')}`); },
    play: (_champion, source, _targets, _action, context) => { calls.push(`play ${source} ${context.skill} ${context.board.join(',')}`); return true; },
  });
  const blasts = () => calls.filter(call => call.includes('crystal-blast'));
  return { calls, crystals, blasts };
}
const A = [1, 0, 2] as const, B = [5, 0, 2] as const;

describe("Jayce's crystals: one explosion a cell a moment", () => {
  it('crystals going off on one cell at one moment draw one explosion; every crystal still ends its stay', () => {
    const { calls, crystals, blasts } = recorder();
    for (const k of [0, 1, 2]) crystals.crystal(event(k, 'landed', 11 + k), A, true);
    calls.length = 0;
    for (const k of [0, 1, 2]) crystals.crystal(event(k, 'exploded', 40), A, true);
    expect(blasts()).toEqual(['play @jayce-crystal:j:0 jayce-back-crystal-blast 1,0,2']);
    expect(calls.filter(call => call.startsWith('stop'))).toEqual([0, 1, 2].map(k => `stop @jayce-crystal:j:${k} ${JAYCE_CRYSTAL_STAY}`));
  });
  it('different cells at one moment, or one cell at different moments, each draw their own', () => {
    const { crystals, blasts } = recorder();
    crystals.crystal(event(0, 'exploded', 40), A, true);
    crystals.crystal(event(1, 'exploded', 40), B, true);
    crystals.crystal(event(2, 'exploded', 43), A, true);
    expect(blasts()).toHaveLength(3);
  });
  it('a new round (its crystals land on other ticks) starts over: the same cell and moment draws again', () => {
    const { crystals, blasts } = recorder();
    crystals.crystal(event(0, 'exploded', 40), A, true);
    crystals.crystal(event(0, 'landed', 11), A, true);
    crystals.crystal(event(0, 'exploded', 40), A, true);
    expect(blasts()).toHaveLength(2);
  });
  it('a new or switched match clears what went off, so its first explosion on that cell and moment draws', () => {
    const { crystals, blasts } = recorder();
    crystals.crystal(event(0, 'exploded', 40), A, true);
    crystals.clear();
    crystals.crystal(event(1, 'exploded', 40), A, true);
    expect(blasts()).toHaveLength(2);
  });
});

describe("Jayce's crystals: a real 3-star round", () => {
  it('one explosion is drawn for each cell and moment the rules set crystals off on', () => {
    const units = realUnits({ unit: 'jayce', star: 3, form: 'ranged', meCell: { row: 6, col: 3 }, foe: 'amumu', dist: 4, nfoes: 4, foestar: 3 } as never);
    const exploded: { crystal: number; tick: number; cell: string }[] = [];
    runRealCombat(units, 80, (_state, shown) => { for (const e of shown as any[]) if (e.type === 'jayceCrystal' && e.unitId === 'me' && e.phase === 'exploded') exploded.push({ crystal: e.crystal, tick: e.tick, cell: `${e.cell.col},${e.cell.row}` }); });
    expect(exploded.length).toBeGreaterThan(3);
    const { crystals, blasts } = recorder();
    for (const e of exploded) crystals.crystal({ type: 'jayceCrystal', unitId: 'me', phase: 'exploded', crystal: e.crystal, tick: e.tick }, e.cell.split(',').map(Number).concat(0) as never, true);
    expect(blasts()).toHaveLength(new Set(exploded.map(e => `${e.tick}|${e.cell}`)).size);
  });
});

/** Just enough DOM for the feedback renderer (as tests/stage5-feedback.test.ts): counts the number labels it makes. */
class Element {
  children: Element[] = []; parent: Element | null = null; className = ''; hidden = false; textContent = '';
  style: Record<string, string> = {};
  constructor(readonly tag = 'div') {}
  get offsetWidth() { return this.textContent.length * 9; }
  get clientWidth() { return 480; }
  get clientHeight() { return 520; }
  setAttribute() {}
  append(child: Element) { child.parent = this; this.children.push(child); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); this.parent = null; }
}
afterEach(() => vi.unstubAllGlobals());
describe("Jayce's crystals: their damage numbers are not touched", () => {
  it('the numbers come from the damage packets as before: one a target hit, a target hit by several at one moment shows their sum', () => {
    vi.stubGlobal('document', { createElement: (tag: string) => new Element(tag) });
    const host = new Element(), renderer = createCombatFeedbackRenderer(host as unknown as HTMLElement);
    const packet = (k: number, targetId: string) => ({ type: 'packetDamage', tick: 40, eventSeq: 100 + k, sourceId: 'j', targetId, damageType: 'physical',
      hpDamage: 50 + k, absorbed: 0, critical: false, hit: true, killingPacket: false });
    // Five crystals go off at one moment: three on one enemy's cell, one each on two others (one explosion a cell is drawn).
    const packets = [packet(0, 'e1'), packet(1, 'e1'), packet(2, 'e1'), packet(3, 'e2'), packet(4, 'e3')] as unknown as SceneCombatEvent[];
    renderer.push(packets, 2000);
    renderer.render(2001, new Map(['e1', 'e2', 'e3'].map((id, i) => [id, { x: 100 + 80 * i, y: 100, radius: 20 }])));
    const shown = (host.children[0]?.children ?? []).filter(e => !e.hidden && /\d/.test(e.textContent)).map(e => e.textContent);
    expect(shown.sort()).toEqual(['153', '53', '54']);
    renderer.dispose();
  });
});
