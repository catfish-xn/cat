// Recording/check only (branch claude/rec-minify-ab, never merged): builds one page of this tree with the production
// vite config and the minifier named here, so the same commit can be compared built with esbuild and with terser.
//   node dev/minify-check/build.mjs <app|harness|castcmp> <esbuild|terser> <outDir>
// app = the game (index.html); harness = dev/minify-check (rule runs); castcmp = the recording page dev/castcmp/index.html.
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { build } from 'vite';
const [kind, minify, outDir] = process.argv.slice(2);
if (!['app', 'harness', 'castcmp'].includes(kind) || !['esbuild', 'terser'].includes(minify) || !outDir) {
  console.error('usage: build.mjs <app|harness|castcmp> <esbuild|terser> <outDir>'); process.exit(2);
}
const root = fileURLToPath(new URL('../../', import.meta.url));
process.env.NODE_ENV = 'production';
const input = { harness: 'dev/minify-check/index.html', castcmp: 'dev/castcmp/index.html' }[kind];
await build({ root, mode: 'production', configFile: resolve(root, 'vite.config.ts'), logLevel: 'warn',
  build: { minify, outDir: resolve(outDir), emptyOutDir: true, ...(input ? { rollupOptions: { input: resolve(root, input) } } : {}) } });
console.log(`built ${kind} with ${minify} into ${resolve(outDir)}`);
