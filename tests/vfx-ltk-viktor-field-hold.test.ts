// With the assets (VFX_LTK_ROOT = an asset root's vfx-ltk folder): Viktor's storm field, played as the bridge plays it on his cast,
// is still on the board on the rules' settling tick at every star, and gone soon after.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BoxGeometry, Camera, Group, Scene, Texture } from 'three';
import { describe, expect, it, vi } from 'vitest';
const built: any[] = [];
vi.mock('../src/rendering/three-mode/vfx-ltk/particles', async importOriginal => {
  const real: any = await importOriginal();
  return { ...real, createLtkParticles: (p: unknown, o: unknown) => { const fx = real.createLtkParticles(p, o); built.push(fx); return fx; } };
});
import type { DisplayCombatEvent } from '../src/presentation/combat-display';
import { createBatch2VfxBridge } from '../src/rendering/three-mode/vfx-ltk/batch2-bridge';
import { createVfxLibrary } from '../src/rendering/three-mode/vfx-ltk/loader';
import { createLtkRuntime } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { EMITTER_AGES_HELD, VIKTOR_FIELD_DELAY, VIKTOR_STORM_SECONDS, viktorFieldEnd } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { readVfxSystem } from '../src/rendering/three-mode/vfx-ltk/engine/parsing/readVfxSystem';

const root = process.env.VFX_LTK_ROOT;
const board = { columns: 7, rows: 8, hexRadius: 34, origin: { x: 10, y: 20 } };
const FIELD = { 1: 'c4ef93f3', 2: 'c4ef93f3', 3: 'efdd9461' } as const;

describe.skipIf(!root)('Viktor\'s storm field holds to the rules\' settling tick (VFX_LTK_ROOT)', () => {
  it.each([1, 2, 3] as const)('%i star: there just before it settles, its held layers too; gone within a second after', async star => {
    // The library asks for '/root/vfx-ltk/...': the asset root is VFX_LTK_ROOT's parent.
    const file = (url: string) => join(root!, '..', url.slice('/root/'.length));
    const library = createVfxLibrary('/root/', { readJson: async (url: string) => JSON.parse(readFileSync(file(url), 'utf8')), readTexture: async () => new Texture(),
      readMesh: async () => new BoxGeometry(), readBinary: async (url: string) => { const b = readFileSync(file(url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } } as never, { groundPass: true });
    const unit = { root: new Group(), body: null, alive: true, disposed: false, definitionId: 'viktor', form: 'front' as const, starLevel: star };
    const units = new Map([['v', unit], ['target', { ...unit, root: new Group() }]]);
    const runtime = createLtkRuntime(library, new Scene(), id => units.get(id) as never);
    const bridge = createBatch2VfxBridge({ unit: id => units.get(id) as never, board: () => board as never, play: runtime.play, stopSystems: runtime.stopSystems });
    await (library as unknown as { ready: Promise<void> }).ready; await runtime.warm('viktor');
    built.length = 0;
    const cast = { type: 'cast', sourceId: 'v', eventSeq: 1, tick: 0, actionSeq: 1, completed: true, actualManaSpent: 100, refundedMana: 0,
      targetIds: ['target'], completionCell: { col: 3, row: 4 } } as unknown as DisplayCombatEvent;
    bridge.begin([cast]); bridge.event(cast, true);
    const settle = viktorFieldEnd(VIKTOR_STORM_SECONDS[star]);
    expect(settle).toBeGreaterThan(VIKTOR_FIELD_DELAY);
    const camera = new Camera(), step = 1 / 30;
    for (let t = 0; t < settle - 0.05; t += step) runtime.update(step, camera);
    const fx = built.find(f => f.object.userData.ltkSystem === FIELD[star]);
    expect(fx, 'the field played').toBeDefined();
    const names: string[] = readVfxSystem(JSON.parse(readFileSync(join(root!, 'batch2/tft13_viktor/systems', `${FIELD[star]}.json`), 'utf8'))).emitters.map((e: any) => e.name);
    const live = () => { const pool = fx.driver.pool, held = new Set(Object.keys(EMITTER_AGES_HELD[FIELD[star]]!)); let all = 0, steady = 0;
      for (let i = 0; i < pool.count; i++) { all++; if (held.has(names[pool.emitter[i]] ?? '')) steady++; } return { all, steady }; };
    const before = live();
    expect(before.all).toBeGreaterThan(0);
    expect(before.steady).toBeGreaterThan(0);
    for (let t = 0; t < 1; t += step) runtime.update(step, camera);
    // Fading (fewer live particles) or already off the board (its run ended, a 3-star field with no strike at its settling).
    expect(!fx.object.parent || live().all < before.all).toBe(true);
    runtime.dispose();
  }, 60000);
});
