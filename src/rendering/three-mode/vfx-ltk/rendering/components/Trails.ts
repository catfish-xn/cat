/*! @license GPL-3.0-or-later
 * Derived from ltk-manager (GPL-3.0-or-later).
 * Source: src/modules/workshop/bin/vfx/rendering/components/Trails.tsx
 * Port/adaptation: catfish-xn/cat, 2026-10-26. See NOTICE.md and LICENSE.
 */
// Bare Three.js adaptation: R3F lifecycle replaced; original particle writers retained.
import { trailFacesTheCamera } from "../utils/drawKind";
import { drawLifetime, makePair, showPair } from "../lifetime";
import { Vector3 } from "three";

import { AXIS_SIGN } from "../../space";

import { BLEND_MODE, TRAIL_MODE } from "../../engine/model/enums";
import type { EmitterModel } from "../../engine/model/model";
import { smoothingReachAt } from "../../engine/model/quality";
import type { Point } from "../../engine/model/rig";
import {
  age01,
  appearance,
  drawnPlace,
  drawnPlaceInto,
  erosionDrive,
  frameInto,
  frameOf,
  type FrameSlot,
  particleBasisInto,
  type Source,
} from "../../engine/simulation/particleRead";
import { inDrawnUnits } from "../../engine/simulation/systemScale";
import { AXIS, axisInto } from "../../engine/utils/basis";
import type { EmitterSamplers } from "../hooks/useVfxTextures";
import { fragmentTests, premultiplyInto } from "../utils/blend";
import { colorLookupInto } from "../utils/colorLookup";
import { bucketRange, bucketsOf, renderStamp } from "../utils/emitterBuckets";
import { ribbonMaterial } from "../utils/materials";
import { sourcesScrollInto } from "../utils/palette";
import {
  commitRibbon,
  type Cursor,
  packUv,
  strand,
  UV_STRIDE,
  writeTrail,
} from "../utils/ribbon";
import { borrowRibbonBuffers, releaseRibbonBuffers } from "../utils/drawBufferPool";
import { type LayerDraws, layersOf } from "../utils/uniforms";
import { uvDraw, uvTransformInto } from "../utils/uvTransform";
import { clipUnderPlay, clipsUnderPlay } from '../utils/playSurface';

/** How many points one strand holds, which caps its share of its pool. */
const TRAIL_POINTS = 1024;

/** How many vertices one emitter's strands share across every source, four of the longest. */
const TRAIL_VERTICES = TRAIL_POINTS * 2 * 4;

/** Scratch the frame reuses, so a draw allocates nothing per particle. */
const DRAWN = { scale: new Float32Array(3), color: new Float32Array(4) };
const UV_DRAWN = uvDraw();
const BASIS = new Float32Array(9);
const STRAND = strand(TRAIL_POINTS);
const ORDER = new Int32Array(TRAIL_POINTS);
const CURSOR: Cursor = { vertex: 0, index: 0 };
const PLACED = drawnPlace();
const LOOKING = new Vector3();
const VIEW: [number, number, number] = [0, 0, 0];

/** The ramp and the soft fade a ribbon's shader compiles, and neither the rim nor the reflection. */
const DRAWS: LayerDraws = { ramp: true, sheen: false, fade: true };

export interface TrailsProps {
  emitter: EmitterModel;
  /** Every system whose pool holds this emitter's particles, each strung as a strand of its own. */
  sources: readonly Source[];
  samplers: EmitterSamplers;
  /** Where the emitter falls in the system's draw order, from `drawRanks`. */
  rank: number;
  hidden: boolean;
  /** Port: fade the head of a strand that stopped growing (cue-overrides.ts TRAIL_END_FADE, a fit). */
  endFade?: boolean;
}

/**
 * One emitter's particles, strung along one ribbon in the order they were born.
 *
 * Each particle is a point: its position, `scale0.x` as the half-width, its colour, its
 * birth tiling and the odometer at its birth. A camera trail expands across the view and
 * its tangent, and an arbitrary one along each particle's own `+X`, so it stands however
 * the particle was turned.
 *
 * With the game's shaders on, the ribbon draws through the translated `quad` or `distortion`
 * pair once it is ready, and through the hand-written material until then.
 */
export function createTrails({ emitter, sources, samplers, rank, hidden, endFade = false }: TrailsProps) {
  const { memo, cleanup, eachFrame, finish } = drawLifetime();
  const trail = emitter.trail;
  const buffers = memo(() => borrowRibbonBuffers(TRAIL_VERTICES), []);
  const material = memo(
    () => {
      const material = ribbonMaterial(
        emitter.blendMode,
        samplers.base,
        emitter.depthBias,
        layersOf(emitter, samplers, DRAWS),
        fragmentTests(emitter),
      );
      // 11-15: a ribbon is clipped below the board, as the floor's depth clipped it, unless its depth test is off
      // (playSurface.ts).
      return clipsUnderPlay(emitter) ? clipUnderPlay(material) : material;
    },
    [emitter, samplers],
  );

  cleanup(() => () => releaseRibbonBuffers(buffers, TRAIL_VERTICES), [buffers]);

  const pair = makePair(material);

  const drawn = !hidden && !emitter.disabled && trail !== null;
  const facesEye = trailFacesTheCamera(emitter);

  eachFrame((state) => {
    if (!drawn || trail === null) {
      buffers.geometry.setDrawRange(0, 0);
      buffers.edgeGeometry.setDrawRange(0, 0);
      showPair(pair, false);
      return;
    }

    const scroll = material.uniforms.paletteScroll.value as number[];
    sourcesScrollInto(emitter, sources, scroll);
    state.camera.getWorldDirection(LOOKING);
    VIEW[0] = LOOKING.x * AXIS_SIGN[0];
    VIEW[1] = LOOKING.y * AXIS_SIGN[1];
    VIEW[2] = LOOKING.z * AXIS_SIGN[2];

    CURSOR.vertex = 0;
    CURSOR.index = 0;
    for (const source of sources) {
      strandInto(source, emitter, renderStamp(state.gl), endFade);
      writeTrail(
        STRAND,
        {
          view: facesEye ? (VIEW as Point) : null,
          wake: trail.mode === TRAIL_MODE.wake,
          smoothing: trail.smoothing,
          reach: smoothingReachAt(emitter.effectsQuality),
          // Authored in the system's own units, like the tiling; the ribbon is walked where it draws.
          cutoff: inDrawnUnits(trail.cutoff, strandScale),
          layers: { base: emitter.uv, mult: emitter.multUv },
        },
        buffers.arrays,
        CURSOR,
      );
    }
    commitRibbon(buffers, CURSOR);
    showPair(pair, CURSOR.index > 0);
  });

  return finish(pair, buffers.geometry, material, rank);
}

/** One source's particles of `emitter` as a strand, into `STRAND`, in the order they were born. */
let trailFrame: FrameSlot | undefined;
/** The cue scale of the source `strandInto` strung last. */
let strandScale = 1;
function strandInto(source: Source, emitter: EmitterModel, stamp: number, fadeHead: boolean): void {
  const pool = source.pool;
  trailFrame ??= frameOf(source, emitter) as FrameSlot;
  const frame = frameInto(source, emitter, trailFrame);
  strandScale = frame.scale;
  const time = frame.now;
  let held = 0;
  const buckets = bucketsOf(pool, stamp);
  const [first, last] = bucketRange(buckets, emitter.index);
  for (let listed = first; listed < last && held < TRAIL_POINTS; listed += 1) {
    const at = buckets.order[listed];
    ORDER[held] = at;
    held += 1;
  }
  ORDER.subarray(0, held).sort((left, right) => pool.serial[left] - pool.serial[right]);

  STRAND.count = held;
  for (let slot = 0; slot < held; slot += 1) {
    const at = ORDER[slot];
    appearance(pool, at, emitter, time, DRAWN);
    premultiplyInto(emitter, DRAWN.color);
    drawnPlaceInto(pool, at, frame, PLACED);
    STRAND.position.set(PLACED.place, slot * 3);
    STRAND.width[slot] = DRAWN.scale[0];
    STRAND.color.set(DRAWN.color, slot * 4);
    // The tiling is authored in the system's own units; the ribbon is walked where it draws, at the cue's scale.
    const tilingU = pool.tiling[at * 2], tilingV = pool.tiling[at * 2 + 1];
    STRAND.tiling[slot * 2] = tilingU > 0 ? inDrawnUnits(tilingU, frame.scale) : tilingU;
    STRAND.tiling[slot * 2 + 1] = tilingV > 0 ? inDrawnUnits(tilingV, frame.scale) : tilingV;
    STRAND.odometer[slot] = pool.odometer[at];
    STRAND.erode[slot] = erosionDrive(pool, at, emitter, time);

    particleBasisInto(pool, at, emitter, frame, BASIS);
    axisInto(BASIS, AXIS.x, STRAND.side, slot * 3);

    const age = time - pool.birthTime[at];
    const through = age01(pool, at, time);
    uvTransformInto(pool, at, emitter.uv, 0, age, through, time, UV_DRAWN);
    packUv(UV_DRAWN, STRAND.uv, slot * UV_STRIDE);
    if (emitter.multUv !== null) {
      uvTransformInto(pool, at, emitter.multUv, 1, age, through, time, UV_DRAWN);
      packUv(UV_DRAWN, STRAND.multUv, slot * UV_STRIDE);
    }
    colorLookupInto(emitter, pool, at, through, STRAND.lookup, slot * 2, frame.scale);
  }
  if (fadeHead && held > 1 && time - pool.birthTime[ORDER[held - 1]] > END_FADE_STOPPED) endFade(emitter, held);
}

/*
 * Port, a fit and not the original's behaviour (cue-overrides.ts TRAIL_END_FADE): once a strand's newest point is older
 * than END_FADE_STOPPED it has stopped growing, and its head fades out (smoothstep alpha) over END_FADE_SPAN times the
 * head's drawn half-width instead of ending on a flat cut. The span grows from nothing with the head's own width, so
 * the fade comes in without a jump at the stop.
 */
const END_FADE_STOPPED = 0.05;
const END_FADE_SPAN = 2;
function endFade(emitter: EmitterModel, held: number): void {
  const premultiplied = emitter.blendMode === BLEND_MODE.add || emitter.blendMode === BLEND_MODE.subtract;
  fadeHead(STRAND.position, STRAND.width, STRAND.color, held, premultiplied);
}

/**
 * The fade `endFade` puts on a strand's first `held` points, born oldest first: back from the newest, over END_FADE_SPAN
 * times its half-width, alpha (and the colour too where it is premultiplied) goes from nothing at the head to whole.
 */
export function fadeHead(position: Float32Array, width: Float32Array, color: Float32Array, held: number, premultiplied: boolean): void {
  const span = END_FADE_SPAN * width[held - 1];
  if (!(span > 0)) return;
  let walked = 0;
  for (let slot = held - 1; slot >= 0; slot -= 1) {
    if (slot < held - 1) {
      const a = slot * 3, b = (slot + 1) * 3;
      walked += Math.hypot(position[a] - position[b], position[a + 1] - position[b + 1], position[a + 2] - position[b + 2]);
    }
    if (walked >= span) break;
    const x = walked / span;
    const keep = x * x * (3 - 2 * x);
    if (premultiplied) for (let channel = 0; channel < 4; channel += 1) color[slot * 4 + channel] *= keep;
    else color[slot * 4 + 3] *= keep;
  }
}
