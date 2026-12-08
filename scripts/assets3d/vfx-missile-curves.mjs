// Missile curves: the curved flights a champion's spells give the missiles of one effect system, read from the champion's
// character bin and written into that champion's vfx-ltk index (`missileCurves`, by system id), so the renderer plays one
// missile on each curve the game data holds (TimelineCue.assetCurves) instead of curves kept in the repository.
// A spell counts when its missile effect resolves (through the bin's resource resolver) to the system and its missile moves
// along a Hermite spline (a spline movement with spline info): its two tangents, in the target-facing frame as shares of the
// travel distance, are kept as { control1, control2 } in the order the spells come in the bin. Nothing else is written.
// Usage: node scripts/assets3d/vfx-missile-curves.mjs --index <root>/vfx-ltk/<path>/index.json --bin <character bin>
//   --systems <id,...> --out <new index.json>
// The output is the index with `missileCurves` set for those systems (an existing `missileCurves` keeps its other systems).
import { readFileSync, writeFileSync } from 'node:fs';
import { binField, fnv1a, parseBin } from './bin.mjs';

const SPLINE_MOVEMENTS = new Set(['FixedSpeedSplineMovement', 'FixedTimeSplineMovement'].map(name => fnv1a(name) >>> 0));
const hex = hash => (hash >>> 0).toString(16).padStart(8, '0');
const vector = value => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite) ? value.map(Number) : null;

/** Every { key → system } pair of the bin's resource resolvers. */
export function resolvedSystems(doc) {
  const out = new Map();
  for (const entry of doc.entries) {
    const map = binField(entry, 'resourceMap');
    for (const [key, value] of map?.entries ?? []) if (key?.kind === 'hash' && value?.kind === 'link') out.set(key.hash >>> 0, hex(value.hash));
  }
  return out;
}

/** The spline curves of the spells whose missile resolves to each of `systems`, by system id. */
export function missileCurves(doc, systems) {
  const resolved = resolvedSystems(doc), out = {};
  for (const entry of doc.entries) {
    const spell = binField(entry, 'mSpell'), key = binField(spell, 'mMissileEffectKey');
    if (key?.kind !== 'hash') continue;
    const system = resolved.get(key.hash >>> 0);
    if (!system || !systems.includes(system)) continue;
    const movement = binField(binField(spell, 'mMissileSpec'), 'movementComponent');
    if (!movement || !SPLINE_MOVEMENTS.has(movement.type >>> 0)) continue;
    const info = binField(movement, 'mSplineInfo');
    const control1 = vector(binField(info, 'mControlPoint1')), control2 = vector(binField(info, 'mControlPoint2'));
    if (!control1 || !control2) throw new Error(`vfx-missile-curves: entry ${hex(entry.hash)} has a spline without both tangents`);
    (out[system] ??= []).push({ control1, control2 });
  }
  return out;
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const args = process.argv.slice(2), opt = name => { const at = args.indexOf(`--${name}`); return at >= 0 ? args[at + 1] : undefined; };
  const indexPath = opt('index'), binPath = opt('bin'), out = opt('out'), systems = (opt('systems') ?? '').split(',').filter(Boolean);
  if (!indexPath || !binPath || !out || !systems.length) throw new Error('usage: --index <index.json> --bin <character bin> --systems <id,...> --out <file>');
  const big = 1e9, doc = parseBin(readFileSync(binPath), { maxBytes: big, maxCount: big, maxValues: big, maxStringBytes: big, maxDepth: 64 });
  const index = JSON.parse(readFileSync(indexPath, 'utf8')), curves = missileCurves(doc, systems);
  for (const system of systems) {
    if (!Object.hasOwn(index.systems ?? {}, system)) throw new Error(`vfx-missile-curves: ${system} is not in ${indexPath}`);
    if (!curves[system]?.length) throw new Error(`vfx-missile-curves: no spline missile of ${system} in ${binPath}`);
  }
  index.missileCurves = { ...(index.missileCurves ?? {}), ...curves };
  writeFileSync(out, JSON.stringify(index));
  console.log(JSON.stringify(Object.fromEntries(Object.entries(curves).map(([system, list]) => [system, list.length]))));
}
