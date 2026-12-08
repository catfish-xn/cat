// node dev/castcmp/drag-grid-shot.mjs <outdir> <assetRoot> [--gl gpu|swift] [--chrome PATH]
// Drag-grid capture (dev tool, decides nothing): a real online room on a held planning phase (ManualClock, seed SEED or 3),
// the 3D view on a local asset root, then my first board piece dragged to a board cell and dropped. VIDEO=1 records
// <outdir>/*.webm (1.5 s idle, 0.8 s drag, 1.2 s hold, drop, 2 s after); otherwise PNG shots (idle, dragging, after
// the drop). TARGET=x,z fixes the drop point in board units, so two heads drag the same way (log.txt prints it).
// Run from the repo root of the head being recorded.
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join, extname, sep } from 'node:path';

const cwd = process.cwd() + '/';
const require = createRequire(cwd);
const { build } = await import(require.resolve('esbuild'));
const { createServer } = await import(require.resolve('vite'));
const { chromium } = require('playwright');
const { launchOptions } = require(resolve('dev/castcmp/common.cjs'));
const argv = process.argv.slice(2), opt = k => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : undefined; };
if (!process.argv[3] || process.argv[3].startsWith('--')) throw new Error('usage: drag-grid-shot.mjs <outdir> <assetRoot> [--gl gpu|swift]');
const out = resolve(process.argv[2]), assetRoot = resolve(process.argv[3]);
const head = (await import('node:child_process')).execSync('git rev-parse --short=8 HEAD').toString().trim();
await mkdir(out, { recursive: true });
const bundle = join(process.cwd(), '.drag-shot', 'server.mjs'); await mkdir(join(process.cwd(), '.drag-shot'), { recursive: true });
await build({ stdin: { contents: `
export {createGameServer} from './src/server/net/server';
export {ManualClock} from './src/server/room/clock';
export {TwoSidedBattleResolver} from './src/server/room/two-sided-resolver';
`, resolveDir: process.cwd() }, outfile: bundle, bundle: true, platform: 'node', format: 'esm', packages: 'external', logLevel: 'error' });
const api = await import(bundle);
const vite = await createServer({ root: process.cwd(), server: { host: '127.0.0.1', port: 0 }, logLevel: 'error', plugins: [{
  name: 'local-assets', configureServer(server) {
    server.middlewares.use('/__assets', async (req, res) => {
      try {
        const path = resolve(assetRoot, '.' + decodeURIComponent(new URL(req.url, 'http://local').pathname));
        if (!path.startsWith(assetRoot + sep)) { res.statusCode = 403; return res.end(); }
        res.setHeader('Content-Type', ({ '.json': 'application/json', '.png': 'image/png', '.glb': 'model/gltf-binary' })[extname(path)] ?? 'application/octet-stream');
        res.end(await readFile(path));
      } catch { res.statusCode = 404; res.end(); }
    });
  },
}] });
await vite.listen();
const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
const clock = new api.ManualClock();
const game = await api.createGameServer({ port: 0, host: '127.0.0.1', clock, seed: Number(process.env.SEED ?? 3),
  resolver: new api.TwoSidedBattleResolver(), timings: { preparationMs: 600000, settlementMs: 6000 }, bots: { stepMs: 300 }, limits: { maxMessagesPerWindow: 10000 } });
const launch = launchOptions(opt);
const browser = await chromium.launch(launch.options);
const log = [`head ${head} gl ${launch.gl} assets ${assetRoot} ${process.env.REC_ASSET_SNAPSHOT ?? ''}`];
try {
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await context.newPage();
  page.on('pageerror', e => log.push('pageerror ' + e.message));
  const ws = `ws://127.0.0.1:${game.port}`;
  await page.goto(`${origin}/?mode=online&server=ws&ws=${encodeURIComponent(ws)}&render=3d&debug3d&assets3d=${encodeURIComponent(origin + '/__assets/')}`);
  await page.locator('[data-debug="online:join"]').click();
  await page.locator('[data-debug="online:start"]').click();
  await page.waitForFunction(() => window.__CAT_DEBUG__?.read().m6?.mode === 'active', null, { timeout: 120000 });
  const closeOpening = page.locator('[data-debug="opening:close"]');
  await closeOpening.click({ timeout: 5000 }).catch(() => {});
  await page.evaluate(() => document.querySelector('.opening-card-close')?.click());
  await page.waitForFunction(() => document.querySelector('.render3d-layer')?.dataset.state === 'assets', null, { timeout: 180000 });
  // Arena model in (its group has children) and my pieces drawn.
  await page.waitForFunction(() => !!window.__render3d?.scene.getObjectByName('render3d-board-arena'), null, { timeout: 180000, polling: 500 });
  const before = await page.evaluate(() => [...window.__render3d.pieces.values()].filter(v => v.team === 'player').length);
  // Buy shop units until one stands on my bench.
  for (let i = 0; i < 5; i++) {
    const n = await page.evaluate(() => [...window.__render3d.pieces.values()].filter(v => v.team === 'player').length);
    if (n > before || n > 0) break;
    const card = page.locator('#shop-dock .shop-card:not([disabled])').first();
    if (await card.count()) await card.click({ force: true });
    await page.waitForTimeout(1500);
  }
  await page.waitForTimeout(6000); // models and arena settle
  await page.screenshot({ path: join(out, 'debug-start.png') });
  const shot = async name => { await page.screenshot({ path: join(out, `${name}.png`) }); log.push(`shot ${name} ${new Date().toISOString()}`); };
  const screen = await page.evaluate(fixed => {
    const d = window.__render3d, canvas = d.renderer.domElement.getBoundingClientRect();
    const toScreen = v => { const p = v.clone().project(d.camera); return { x: canvas.left + (p.x + 1) / 2 * canvas.width, y: canvas.top + (1 - p.y) / 2 * canvas.height }; };
    const mine = [...d.pieces.entries()].filter(([, v]) => v.team === 'player' && v.root.visible);
    const [id, view] = mine[0] ?? [];
    if (!view) return null;
    const lift = view.root.position.clone(); lift.y += 30;
    // Target: a board cell in my second row, middle column, from the drag cells the grid builds (falls back to the arena centre).
    const cells = []; d.scene.traverse(c => { if (c.name === 'render3d-drag-board-cell') cells.push(c.position.clone()); });
    const target = fixed ? view.root.position.clone().set(fixed[0], 0, fixed[1]) : cells.length ? cells.sort((a, b) => a.z - b.z || a.x - b.x)[Math.min(cells.length - 1, 10)] : view.root.position.clone().setZ(view.root.position.z - 150).setX(view.root.position.x + 120);
    return { id, from: toScreen(lift), to: toScreen(target), cells: cells.length, world: [target.x, target.z] };
  }, process.env.TARGET ? process.env.TARGET.split(',').map(Number) : null);
  log.push('drag ' + JSON.stringify(screen));
  if (!screen) throw new Error('no piece of mine to drag');
  const video = !!process.env.VIDEO, frames = [];
  let cdp = null;
  if (video) {
    // Every frame the page paints, with its time (CDP screencast; no Playwright ffmpeg needed).
    await mkdir(join(out, 'frames'), { recursive: true });
    cdp = await context.newCDPSession(page);
    cdp.on('Page.screencastFrame', async ({ data, metadata, sessionId }) => {
      const file = `frames/${String(frames.length).padStart(5, '0')}.jpg`; frames.push({ file, t: metadata.timestamp });
      await writeFile(join(out, file), Buffer.from(data, 'base64')); await cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    });
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, everyNthFrame: 1 });
    await page.waitForTimeout(1500);
  } else await shot('0-idle');
  await page.mouse.move(screen.from.x, screen.from.y); await page.mouse.down();
  const steps = 20;
  for (let i = 1; i <= steps; i++) { await page.mouse.move(screen.from.x + (screen.to.x - screen.from.x) * i / steps, screen.from.y + (screen.to.y - screen.from.y) * i / steps); await page.waitForTimeout(40); }
  await page.waitForTimeout(video ? 1200 : 400);
  if (!video) await shot('1-dragging');
  await page.mouse.up(); const dropAt = Date.now() / 1000; log.push(`drop ${new Date().toISOString()}`);
  if (video) await page.waitForTimeout(2000);
  else { const t0 = Date.now(); for (const ms of [50, 150, 300, 600]) { const wait = ms - (Date.now() - t0); if (wait > 0) await page.waitForTimeout(wait); await shot(`2-after-${String(ms).padStart(3, '0')}ms`); } }
  if (cdp) {
    await cdp.send('Page.stopScreencast');
    // ffmpeg concat list: each frame held until the next one; drop time relative to the first frame.
    const lines = frames.map((f, i) => `file '${f.file}'\nduration ${((frames[i + 1]?.t ?? f.t + 0.033) - f.t).toFixed(4)}`);
    await writeFile(join(out, 'frames.txt'), lines.join('\n') + '\n');
    await writeFile(join(out, 'frames.json'), JSON.stringify({ frames, dropAt, firstAt: frames[0]?.t }, null, 1));
    log.push(`frames ${frames.length}, drop at +${(dropAt - (frames[0]?.t ?? dropAt)).toFixed(3)} s; mp4: ffmpeg -f concat -i frames.txt -vf fps=60 -pix_fmt yuv420p drag.mp4 (in ${out})`);
  }
  await context.close();
} catch (e) { log.push('ERROR ' + (e.stack ?? e)); }
finally {
  await writeFile(join(out, 'log.txt'), log.join('\n') + '\n');
  await browser.close(); await vite.close(); await game.close?.();
  console.log(log.join('\n'));
  process.exit(0);
}
