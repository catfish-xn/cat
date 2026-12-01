import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { BoxGeometry, Camera, Group, Scene, Texture } from 'three';
import { describe, expect, it } from 'vitest';
import { createVfxLibrary } from '../src/rendering/three-mode/vfx-ltk/loader';
import { createLtkRuntime } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { createBatch1VfxEvents } from '../src/rendering/three-mode/vfx-ltk/batch1-events';
import { createBatch2VfxBridge } from '../src/rendering/three-mode/vfx-ltk/batch2-bridge';
import { createBatch3Vfx } from '../src/rendering/three-mode/vfx-ltk/batch3/controller';
import { playActionEffects } from '../src/rendering/three-mode/vfx-ltk/action-dispatch';
import { M5_UNIT_IDS } from '../src/simulation/units';
import { realUnits, runRealCombat } from '../dev/castcmp/real-combat';

// No cast may fall back to the renderer's old placeholder cast effect (its charge ring at the caster's feet) unless it is
// listed here on purpose (12-01: Violet's cast fell back once her cast list was emptied, drawing a pink ring under her).
// A cast that should play nothing of its own is marked so (batch1-events.ts noCastEffect), not listed here.
const PLACEHOLDER_CASTS_ALLOWED: readonly string[] = [];

describe('casts never fall back to the placeholder cast effect', () => {
  it('the allowed list names champions only', () => {
    for (const id of PLACEHOLDER_CASTS_ALLOWED) expect(M5_UNIT_IDS).toContain(id);
  });
  it('the dispatch order: batch 3 decides its casts, then batch 2, then the LTK runtime; false is the fallback', () => {
    const calls: string[] = [];
    const players = (b3: boolean | undefined, b2: boolean | undefined, ltk: boolean) => ({
      batch3: { cast: () => { calls.push('b3'); return b3; } }, batch2: { action: () => { calls.push('b2'); return b2; } },
      ltk: { play: () => { calls.push('ltk'); return ltk; } } });
    const cast = { action: 'cast' as const, champion: 'x', source: 's', targets: ['t'] };
    expect(playActionEffects(players(true, undefined, false), cast)).toBe(true); expect(calls.splice(0)).toEqual(['b3']);
    expect(playActionEffects(players(false, true, true), cast)).toBe(false); expect(calls.splice(0)).toEqual(['b3']);
    expect(playActionEffects(players(undefined, false, true), cast)).toBe(false); expect(calls.splice(0)).toEqual(['b3', 'b2']);
    expect(playActionEffects(players(undefined, undefined, true), cast)).toBe(true); expect(calls.splice(0)).toEqual(['b3', 'b2', 'ltk']);
    expect(playActionEffects(players(undefined, undefined, false), { ...cast, action: 'attack' })).toBe(false); expect(calls.splice(0)).toEqual(['b2', 'ltk']);
  });
});

// With the assets (VFX_LTK_ROOT = an asset root's vfx-ltk folder), every champion's casts in a real combat go through the
// real dispatch (batch1's plan, then playActionEffects): 2-star first three casts, 1- and 3-star first cast.
const root = process.env.VFX_LTK_ROOT;
describe.skipIf(!root)('every champion\'s casts are played by an effect player (VFX_LTK_ROOT)', () => {
  it('no cast falls back unless allowed', async () => {
    const disk = join(dirname(root!), '/'), ROOT = '/root/', file = (u: string) => disk + u.slice(ROOT.length);
    const reader = { readJson: async (u: string) => JSON.parse(readFileSync(file(u), 'utf8')), readTexture: async () => new Texture(), readMesh: async () => new BoxGeometry(),
      readBinary: async (u: string) => { const b = readFileSync(file(u)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } };
    const library = createVfxLibrary(ROOT, reader, { groundPass: true }); await library.ready;
    const fallbacks: string[] = [];
    for (const champion of M5_UNIT_IDS) for (const [star, nth] of [[2, 1], [2, 2], [2, 3], [1, 1], [3, 1]] as const) {
      const units = realUnits({ unit: champion, star, form: null, foe: 'amumu', dist: 2, nfoes: 2, foestar: 2, ally: 'amumu', allystar: 2, allyCell: { row: 4, col: 2 } } as never);
      let batch: any[] | null = null, state: any = null, seen = 0;
      runRealCombat(units, 1, (s, shown) => {
        if (!batch && (shown as any[]).some(e => e.type === 'cast' && e.sourceId === 'me') && ++seen === nth) { batch = shown as any[]; state = s; }
      }, nth);
      if (!batch) continue; // no such cast in this combat (Amumu and Zeri never cast)
      const cast = (batch as any[]).find(e => e.type === 'cast' && e.sourceId === 'me');
      const pieces = new Map<string, any>();
      for (const u of state.units) pieces.set(u.id, { root: new Group(), body: null, alive: u.alive !== false && u.hp > 0, definitionId: u.definitionId,
        form: u.form === 'back' || u.form === 'ranged' ? 'back' : 'front', starLevel: u.starLevel ?? star, team: u.team });
      const ltk: any = createLtkRuntime(library, new Scene(), id => pieces.get(id), { budget: { live: 0, max: 2250 } } as any);
      await ltk.warm(champion).catch(() => undefined); ltk.update(1 / 60, new Camera());
      const plans = createBatch1VfxEvents(id => pieces.get(id)?.definitionId).batch(batch as any) as any[];
      const plan = plans.find(p => p.event === cast) ?? plans[(batch as any[]).indexOf(cast)];
      if (plan?.skipCast || plan?.noCastEffect) continue;
      const batch2 = createBatch2VfxBridge({ unit: (id: string) => pieces.get(id), board: () => null, play: (c: string, s: string, t: readonly string[], a: any, ctx: any) => ltk.play(c, s, t, a, ctx), stopSystems() {}, facePoint() {} } as any);
      batch2.begin?.(batch as any);
      for (const e of batch as any[]) { if (e === cast) break; batch2.event(e, true); }
      const branch = cast.branch?.branch, variant = plan?.variant;
      const played = playActionEffects({ batch3: createBatch3Vfx(ltk, new Scene(), id => pieces.get(id)), batch2, ltk },
        { action: 'cast', champion, source: 'me', targets: cast.targetIds, cast, ltkExtra: branch ? { variant, branch } : variant });
      if (!played && !PLACEHOLDER_CASTS_ALLOWED.includes(champion)) fallbacks.push(`${champion} ${star}★ cast ${nth}${branch ? ` (${branch})` : ''}`);
    }
    expect(fallbacks).toEqual([]);
  }, 600000);
});
