// Dev-only scan (dev branch, never in a PR): every champion system with a plain beam layer whose multiply texture is
// fetched clamped or with a border colour. Each such system runs with its target 1, 3 and 5 hexes away; per layer it
// reports how far the multiply texture coordinate reaches along the beam (past 1 = past the first repeat).
// Run: DISK=<asset root>/ OUT=<file.json> npx vitest run --root . dev/probes/beam-mult-scan.probe.test.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { BoxGeometry, Texture } from 'three';
import { it } from 'vitest';
import { createVfxLibrary } from '../../src/rendering/three-mode/vfx-ltk/loader';
import { pointAnchor, ROOT_PARTICLES } from '../../src/rendering/three-mode/vfx-ltk/particles';
import { createDriver } from '../../src/rendering/three-mode/vfx-ltk/engine/simulation/driver';
import { age01, appearance } from '../../src/rendering/three-mode/vfx-ltk/engine/simulation/particleRead';
import { ADDRESS_MODE, QUAD_TYPE } from '../../src/rendering/three-mode/vfx-ltk/engine/model/enums';
import { beamEndsInto, packUv, ribbonBuffers, UV_STRIDE, writeBeam } from '../../src/rendering/three-mode/vfx-ltk/rendering/utils/ribbon';
import { uvDraw, uvTransformInto } from '../../src/rendering/three-mode/vfx-ltk/rendering/utils/uvTransform';

const DISK = process.env.DISK!, ROOT = '/root/', file = (u: string) => DISK + u.slice(ROOT.length);
const HEX_UNITS = 133.8;
const fenced = (e: any) => e.beam && !e.mesh && !e.disabled && e.quadType === QUAD_TYPE.beam && e.multUv
  && (process.env.ALL === "1" || e.multUv.addressMode === ADDRESS_MODE.clamp || e.multUv.addressMode === ADDRESS_MODE.border);
it('beam mult scan', async () => {
  const lib = createVfxLibrary(ROOT, { readJson: async u => JSON.parse(readFileSync(file(u), 'utf8')), readTexture: async () => new Texture(), readMesh: async () => new BoxGeometry(),
    readBinary: async u => { const b = readFileSync(file(u)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } }, { groundPass: true });
  const top = JSON.parse(readFileSync(DISK + 'vfx-ltk/index.json', 'utf8'));
  const rows: any[] = [];
  for (const [champ, path] of Object.entries<string>(top.champions)) {
    const index = JSON.parse(readFileSync(DISK + 'vfx-ltk/' + path, 'utf8'));
    let catalog: any;
    try { catalog = await lib.champion(champ); } catch (error) { rows.push({ champ, error: String(error) }); continue; }
    for (const sys of Object.keys(index.systems ?? {})) {
      let p: any;
      try { p = catalog.get(sys) ?? await catalog.load(sys); } catch { continue; }
      const em: any[] = p?.model?.emitters ?? [];
      if (!em.some(fenced)) continue;
      const layers: any = {};
      for (const hex of [1, 3, 5]) {
        const anchor = pointAnchor([0, 0, 0]);
        const driver: any = createDriver(1, { capacity: ROOT_PARTICLES, seekable: false, childBudget: 100, maxChildren: 8 });
        driver.swap(p.model);
        driver.steer({ life: 'once', height: 0, joints: () => anchor, motion: { kind: 'still', target: [0, 0, hex * HEX_UNITS] } } as any);
        const D = { scale: new Float32Array(3), color: new Float32Array(4) } as any, UV = uvDraw(), buffers = ribbonBuffers(16);
        const P: any = { scale: D.scale, color: D.color, tiling: new Float32Array(2), tilingAt: 0, turn: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]), local: [0, 0, 0],
          uv: new Float32Array(UV_STRIDE), uvAt: 0, multUv: new Float32Array(UV_STRIDE), lookup: new Float32Array(2), erode: 0 };
        const S: [number, number, number] = [0, 0, 0], T: [number, number, number] = [0, 0, 0];
        for (let f = 0; f < 90; f++) {
          driver.advance(1 / 30);
          const pool = driver.pool;
          for (let i = 0; i < pool.count; i++) {
            const e = em[pool.emitter[i]];
            if (!fenced(e)) continue;
            appearance(pool, i, e, driver.time, D);
            if (D.color[3] <= 0.01) continue;
            beamEndsInto(driver, e.beam, S, T);
            P.tiling.set(pool.tiling.subarray(i * 2, i * 2 + 2));
            const age = driver.time - pool.birthTime[i], through = age01(pool, i, driver.time);
            uvTransformInto(pool, i, e.uv, 0, age, through, driver.time, UV); packUv(UV, P.uv, 0);
            uvTransformInto(pool, i, e.multUv, 1, age, through, driver.time, UV); packUv(UV, P.multUv, 0);
            writeBeam({ source: S, target: T, eye: [0, 1000, -600] }, P, { base: e.uv, mult: e.multUv }, buffers.arrays, { vertex: 0, index: 0 });
            const a = buffers.arrays.multUv;
            const along = [Math.min(a[1], a[3], a[5], a[7]), Math.max(a[1], a[3], a[5], a[7])];
            const across = [Math.min(a[0], a[2], a[4], a[6]), Math.max(a[0], a[2], a[4], a[6])];
            const row = (layers[e.name] ??= { address: e.multUv.addressMode, width: 0, tilingAlong: P.tiling[1], reach: {} as any, across: [Infinity, -Infinity] });
            row.width = Math.max(row.width, D.scale[0]);
            const r = (row.reach[hex] ??= [Infinity, -Infinity]);
            r[0] = Math.min(r[0], along[0]); r[1] = Math.max(r[1], along[1]);
            row.across[0] = Math.min(row.across[0], across[0]); row.across[1] = Math.max(row.across[1], across[1]);
          }
        }
      }
      rows.push({ champ, path, system: sys, layers });
    }
  }
  writeFileSync(process.env.OUT!, JSON.stringify(rows, null, 1));
}, 1800000);
