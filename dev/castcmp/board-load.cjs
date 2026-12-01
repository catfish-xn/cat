// node dev/castcmp/board-load.cjs <out.json> --board a,b,... [--foes c,d,...] [--star 3] [--port 5311] [--assetPort 5419] [--warm 1] [--gl gpu|swift]
//   [--quiet-ms 30000] (the longest wait for the warm measures and loads to settle)
// One whole real combat (up to 8 against 8, src/simulation) on the 3D renderer, for the host-body overlay load: per second of
// combat, the wall time of its ~62 frames (GPU synced each second), the overlays on screen, and the cap counters of
// vfx-ltk (runtime.ts ATTACHED_LAYER_STATS; absent on builds before it, which then report frame time only), and the measured
// pass's admission counters (runtime.ts LTK_RUN_STATS: peak systems running, starts and drops by system; batch1-events.ts
// CAITLYN_SHOT_STATS: Caitlyn's shots and centre fallbacks).
// `degrade`: the measured pass's degrades (runtime.ts LTK_PASS_DEGRADE_AT pass degrade: frames, stretches and their ms;
// render-quality.ts auto steps: FPS readings judged and each step down); null on builds before those counters.
// A warm pass plays the combat once first so effect files and shaders are loaded; once every warm measure is in and the loads
// have settled, the measured pass replays it from tick 0 out of a fresh combat (harness fresh()), as board-shot.cjs does.
// Compare only runs whose report has quiet true, warmPending 0 (or null on builds without the warm-up counter) and notReady 0
// (casts refused while an effect was still loading, counted from the measured pass only).
// Frame times are only comparable between builds on the same machine and --gl; SwiftShader is not a player's GPU.
const { chromium } = require('playwright');
const { launchOptions, timer, waitQuiet } = require('./common.cjs');
const path = require('path'), fs = require('fs');
const args = process.argv.slice(2); const out = path.resolve(args[0]);
const opt = k => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : undefined; };
const port = Number(opt('port') ?? 5311), assetPort = Number(opt('assetPort') ?? 5419);
const board = opt('board'); if (!board) throw Error('--board required');
const foes = opt('foes') ?? board, star = opt('star') ?? '3';
(async () => {
  const mark = timer(); const launch = launchOptions(opt);
  const browser = await chromium.launch(launch.options); mark('launched (' + launch.gl + ')');
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const errors = [], warnings = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); else if (m.type() === 'warning' && m.text().startsWith('vfx-ltk')) warnings.push(m.text()); });
  await page.goto(`http://127.0.0.1:${port}/dev/castcmp/index.html?board=${board}&foes=${foes}&star=${star}&assets=${encodeURIComponent(`http://127.0.0.1:${assetPort}/`)}`);
  await page.waitForFunction(() => window.__h || window.__err, null, { timeout: 180000, polling: 500 });
  const err = await page.evaluate(() => window.__err); if (err) throw new Error(err);
  const info = await page.evaluate(() => window.__h.board); if (!info.combatStart) throw new Error('board combat without combat start'); mark(`harness ready: ${info.ticks} ticks, ${info.casts} casts`);
  for (let i = 0; i < 60; i++) { await page.evaluate(() => { window.__h.frame(); window.__h.step(32); }); await page.waitForTimeout(250);
    if (i > 8 && await page.evaluate(() => !!window.__render3dLoad)) break; }
  const seconds = Math.ceil(info.ticks * 50 / 1000) + 2;
  const stats = () => page.evaluate(async () => {
    const runtime = await import('/src/rendering/three-mode/vfx-ltk/runtime.ts').catch(() => null);
    const attached = await import('/src/rendering/three-mode/vfx-ltk/rendering/components/AttachedMeshes.ts').catch(() => null);
    const layer = runtime?.ATTACHED_LAYER_STATS ? JSON.parse(JSON.stringify(runtime.ATTACHED_LAYER_STATS)) : null;
    return layer && { ...layer, cap: runtime.ATTACHED_LAYER_CAP, peakAlive: attached?.ATTACHED_STATS?.peakAlive, overSlotFrames: attached?.ATTACHED_STATS?.overSlotFrames };
  });
  const sync = () => page.evaluate(() => { const c = document.querySelector('#host canvas'); const gl = c && (c.getContext('webgl2') || c.getContext('webgl'));
    if (gl) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); });
  for (let w = 0; w < Number(opt('warm') ?? 1); w++) {
    await page.evaluate(() => window.__h.reset());
    for (let s = 0; s < seconds * 4; s++) { await page.evaluate(() => window.__h.step(250)); await page.waitForTimeout(60); }
    mark('warm pass ' + (w + 1));
  }
  const afterWarm = await stats();
  // Same start on every run, as board-shot.cjs (11-19: Windows #769 reruns had rounds where effects barely started, 0–12
  // systems at once): wait until every champion warm has measured its systems and the loads have settled, then start a fresh
  // combat so nothing the warm pass left running, nor its seed counts, carries into the measured pass.
  // waitQuiet (common.cjs) waits for the warm measures too, and reads null on builds without LTK_WARMING; a build without the
  // harness's fresh() starts from reset() as before.
  const quiet = await waitQuiet(page, { maxMs: Number(opt('quiet-ms') ?? 30000) }), warming = quiet.pending;
  mark(`warm measured (pending ${warming}), quiet ${quiet.ok ? 'ok' : 'TIMED OUT'} after ${quiet.waitedMs} ms`);
  await page.evaluate(() => (window.__h.fresh ?? window.__h.reset)()); await sync();
  // Admission counters (runtime.ts LTK_RUN_STATS) and Caitlyn's shot fallbacks (batch1-events.ts CAITLYN_SHOT_STATS) for the
  // measured pass only; absent on builds before them.
  const admission = (reset = false) => page.evaluate(async clear => {
    const runtime = await import('/src/rendering/three-mode/vfx-ltk/runtime.ts').catch(() => null);
    const events = await import('/src/rendering/three-mode/vfx-ltk/batch1-events.ts').catch(() => null);
    const quality = (await import('/src/rendering/three-mode/render-quality.ts').catch(() => null))?.RENDER_QUALITY_STATS;
    const run = runtime?.LTK_RUN_STATS, shots = events?.CAITLYN_SHOT_STATS;
    if (clear) { if (run) Object.assign(run, { peakRunning: 0, started: {}, dropped: {}, placeStarted: {}, placeDropped: {}, yielded: {}, yieldTimes: [], refused: {}, skipped: {}, gaveWay: {}, renderFrames: 0, passDegradedFrames: 0, passDegradeRuns: [], passDegradeOpen: 0, peakLive: 0 }); if (shots) Object.assign(shots, { shots: 0, fallback: 0 }); if (quality) Object.assign(quality, { readings: 0, autoSteps: [] }); }
    return { run: run ? JSON.parse(JSON.stringify(run)) : null, caitlynShots: shots ? { ...shots } : null, quality: quality ? JSON.parse(JSON.stringify(quality)) : null };
  }, reset);
  await admission(true);
  const perSecond = [];
  for (let s = 0; s < seconds; s++) {
    const t0 = Date.now(); await page.evaluate(() => window.__h.step(1000)); await sync(); const wall = Date.now() - t0;
    const now = await stats();
    perSecond.push({ second: s + 1, tick: await page.evaluate(() => window.__h.tick()), frameMs: +(wall / 62.5).toFixed(1), layers: now?.layers ?? null, peakLayers: now?.peakLayers ?? null, cappedFrames: now?.cappedFrames ?? null });
  }
  mark('measured pass');
  const frame = perSecond.map(r => r.frameMs).sort((a, b) => a - b);
  const final = await stats();
  const counters = await admission();
  // Degrades of the measured pass (null on builds before the counters): the pass degrade (runtime.ts LTK_PASS_DEGRADE_AT:
  // late distortion and soft passes left out while enough systems run), as frames, stretches and their lengths in ms (the
  // pass's drawn frames over its seconds), and the auto quality steps (render-quality.ts: resolution down after low FPS).
  const pass = counters.run && 'renderFrames' in counters.run ? (() => {
    const r = counters.run, runs = [...r.passDegradeRuns, ...(r.passDegradeOpen ? [r.passDegradeOpen] : [])], msPerFrame = r.renderFrames ? seconds * 1000 / r.renderFrames : null;
    const ms = n => msPerFrame === null ? null : Math.round(n * msPerFrame);
    return { renderFrames: r.renderFrames, degradedFrames: r.passDegradedFrames, stretches: runs.length, stretchMs: runs.map(ms), longestMs: runs.length ? ms(Math.max(...runs)) : 0, totalMs: ms(r.passDegradedFrames) };
  })() : null;
  const degrade = { pass, quality: counters.quality ? { readings: counters.quality.readings, steps: counters.quality.autoSteps.length, autoSteps: counters.quality.autoSteps } : null };
  const report = { warmPending: warming, quiet: quiet.ok, notReady: counters.run?.refused?.['not-ready'] ?? null, emptyPhase: counters.run?.emptyPhase ?? null, board: board.split(','), foes: foes.split(','), star: Number(star), gl: launch.gl, combat: info,
    frameMs: { mean: +(frame.reduce((a, b) => a + b, 0) / frame.length).toFixed(1), median: frame[frame.length >> 1], p95: frame[Math.floor(frame.length * 0.95)], max: frame[frame.length - 1] },
    afterWarm, final, admission: counters, degrade, perSecond, warnings: [...new Set(warnings)], errors };
  fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ frameMs: report.frameMs, peakLayers: final?.peakLayers ?? null, cappedFrames: final?.cappedFrames ?? null, capEvents: final?.capEvents ?? null,
    peakRunning: counters.run?.peakRunning ?? null, caitlynBurst: counters.run ? { started: counters.run.started['8d6e1c2e'] ?? 0, dropped: counters.run.dropped['8d6e1c2e'] ?? 0 } : null,
    caitlynShots: counters.caitlynShots, degrade: { passStretches: pass?.stretches ?? null, passLongestMs: pass?.longestMs ?? null, passTotalMs: pass?.totalMs ?? null, qualitySteps: degrade.quality?.steps ?? null }, errors: errors.length }));
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
