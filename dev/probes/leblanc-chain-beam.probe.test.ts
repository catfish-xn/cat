// Dev-only probe (dev branch, never in a PR): LeBlanc's chain system, each layer at chosen moments of its run.
// Per beam layer: drawn length and width (engine units), how many texture repeats run along it, the range of the
// texture coordinates written for the base and mult layers, and their fetch modes. Per every layer: live particles.
// Run: DISK=<asset root>/ OUT=<file.json> HEX=2,3,5 npx vitest run --root . dev/probes/leblanc-chain-beam.probe.test.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { BoxGeometry, Texture } from 'three';
import { it } from 'vitest';
import { createVfxLibrary } from '../../src/rendering/three-mode/vfx-ltk/loader';
import { pointAnchor, ROOT_PARTICLES } from '../../src/rendering/three-mode/vfx-ltk/particles';
import { createDriver } from '../../src/rendering/three-mode/vfx-ltk/engine/simulation/driver';
import { age01, appearance } from '../../src/rendering/three-mode/vfx-ltk/engine/simulation/particleRead';
import { QUAD_TYPE } from '../../src/rendering/three-mode/vfx-ltk/engine/model/enums';
import { beamEndsInto, packUv, ribbonBuffers, UV_STRIDE, writeBeam } from '../../src/rendering/three-mode/vfx-ltk/rendering/utils/ribbon';
import { uvDraw, uvTransformInto } from '../../src/rendering/three-mode/vfx-ltk/rendering/utils/uvTransform';

const DISK = process.env.DISK!, ROOT = '/root/', file = (u: string) => DISK + u.slice(ROOT.length);
const HEX_UNITS = 133.8;
const range = (a: Float32Array, n: number, k: number) => {
  let lo = Infinity, hi = -Infinity;
  for (let v = 0; v < n; v++) { const x = a[v * 2 + k]; lo = Math.min(lo, x); hi = Math.max(hi, x); }
  return [+lo.toFixed(3), +hi.toFixed(3)];
};
it('leblanc chain beam probe', async () => {
  const lib = createVfxLibrary(ROOT, { readJson: async u => JSON.parse(readFileSync(file(u), 'utf8')), readTexture: async () => new Texture(), readMesh: async () => new BoxGeometry(),
    readBinary: async u => { const b = readFileSync(file(u)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } }, { groundPass: true });
  const catalog: any = await lib.champion(process.env.CHAMP ?? 'leblanc');
  const sys = process.env.SYS ?? '29d01632';
  const p = catalog.get(sys) ?? await catalog.load(sys);
  const kinds = Object.fromEntries(Object.entries(QUAD_TYPE).map(([k, v]) => [v, k]));
  const em: any[] = p.model.emitters;
  const at = (process.env.AT ?? '0.2,0.5,1,2,3').split(',').map(Number);
  const out: any = { system: sys, emitters: em.map(e => ({ name: e.name, kind: kinds[e.quadType] ?? e.quadType, beam: !!e.beam, mesh: !!e.mesh, disabled: e.disabled,
    texture: e.texture?.name ?? e.texture?.path ?? null, mult: !!e.multUv, address: e.uv?.addressMode, addressMult: e.multUv?.addressMode ?? null,
    cells: e.uv?.book?.divisions, blend: e.blendMode, depthTest: e.depthTest ?? e.disableDepth ?? null, depthBias: e.depthBias, multCells: e.multUv?.book?.divisions ?? null, child: e.childOf ?? null })), runs: [] };
  for (const hex of (process.env.HEX ?? '2,3,5').split(',').map(Number)) {
    const reach = hex * HEX_UNITS;
    const anchor = pointAnchor([0, 0, 0]);
    const driver: any = createDriver(1, { capacity: ROOT_PARTICLES, seekable: false, childBudget: 100, maxChildren: 8 });
    driver.swap(p.model);
    driver.steer({ life: 'once', height: 0, joints: () => anchor, motion: { kind: 'still', target: [0, 0, reach] } } as any);
    const D = { scale: new Float32Array(3), color: new Float32Array(4) } as any;
    const births: Record<string, number> = {}; let seen = new Set<number>();
    const run: any = { hex, reach, frames: [] as any[], births };
    let t = 0, next = 0;
    const buffers = ribbonBuffers(16), UV = uvDraw();
    const P: any = { scale: D.scale, color: D.color, tiling: new Float32Array(2), tilingAt: 0, turn: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]), local: [0, 0, 0],
      uv: new Float32Array(UV_STRIDE), uvAt: 0, multUv: new Float32Array(UV_STRIDE), lookup: new Float32Array(2), erode: 0 };
    const S: [number, number, number] = [0, 0, 0], T: [number, number, number] = [0, 0, 0];
    while (next < at.length) {
      driver.advance(1 / 30); t += 1 / 30;
      const pool = driver.pool, now = new Set<number>();
      for (let i = 0; i < pool.count; i++) { now.add(pool.serial[i]); if (!seen.has(pool.serial[i])) { const n = em[pool.emitter[i]].name; births[n] = (births[n] ?? 0) + 1; } }
      seen = now;
      if (t + 1e-6 < at[next]) continue;
      next++;
      const frame: any = { t: +t.toFixed(3), live: {}, children: driver.liveChildren?.(), beams: {} };
      for (let i = 0; i < pool.count; i++) {
        const e = em[pool.emitter[i]]; frame.live[e.name] = (frame.live[e.name] ?? 0) + 1;
        if (!e.beam && /Glow/.test(e.name)) {
          appearance(pool, i, e, driver.time, D);
          (frame.quads ??= {})[e.name] = [...(frame.quads?.[e.name] ?? []), { size: Array.from(D.scale as Float32Array).map((v: number) => +v.toFixed(1)),
            rgba: Array.from(D.color as Float32Array).map((v: number) => +v.toFixed(2)), at: [0, 1, 2].map(k => +pool.position[i * 3 + k].toFixed(1)) }];
        }
        if (!e.beam || e.mesh) continue;
        appearance(pool, i, e, driver.time, D);
        beamEndsInto(driver, e.beam, S, T);
        const length = Math.hypot(T[0] - S[0], T[1] - S[1], T[2] - S[2]);
        P.tiling.set(pool.tiling.subarray(i * 2, i * 2 + 2));
        const age = driver.time - pool.birthTime[i], through = age01(pool, i, driver.time);
        uvTransformInto(pool, i, e.uv, 0, age, through, driver.time, UV); packUv(UV, P.uv, 0);
        if (e.multUv) { uvTransformInto(pool, i, e.multUv, 1, age, through, driver.time, UV); packUv(UV, P.multUv, 0); }
        const cursor = { vertex: 0, index: 0 };
        writeBeam({ source: S, target: T, eye: [0, 1000, -600] }, P, { base: e.uv, mult: e.multUv }, buffers.arrays, cursor);
        const row = {
          length: +length.toFixed(1), drawnLength: +(length * (1 - D.scale[1] - D.scale[2])).toFixed(1), width: +D.scale[0].toFixed(1),
          trims: [+D.scale[1].toFixed(3), +D.scale[2].toFixed(3)], tiling: [+P.tiling[0].toFixed(1), +P.tiling[1].toFixed(1)],
          repeatsAlong: P.tiling[1] > 0 ? +(length / P.tiling[1]).toFixed(2) : 1, repeatsAcross: P.tiling[0] > 0 ? +(D.scale[0] / P.tiling[0]).toFixed(2) : 1,
          uv: [range(buffers.arrays.uv, 4, 0), range(buffers.arrays.uv, 4, 1)],
          multUv: e.multUv ? [range(buffers.arrays.multUv, 4, 0), range(buffers.arrays.multUv, 4, 1)] : null,
          alpha: +D.color[3].toFixed(2),
        };
        (frame.beams[e.name] ??= []).push(row);
      }
      run.frames.push(frame);
    }
    out.runs.push(run);
  }
  writeFileSync(process.env.OUT!, JSON.stringify(out, null, 1));
}, 600000);
