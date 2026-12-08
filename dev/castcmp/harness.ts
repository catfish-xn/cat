// Dev-only cast capture harness (dev/castcmp): a fake board feed, a virtual clock, one cast event.
const params = new URLSearchParams(location.search);
let clock = 0;
let seq = 100;
const rafs = new Map<number, FrameRequestCallback>(); let rafId = 0;
performance.now = () => clock;
window.requestAnimationFrame = cb => { rafs.set(++rafId, cb); return rafId; };
window.cancelAnimationFrame = id => { rafs.delete(id); };
// ?hideunits=1 (v-capture --hide-units 1): every unit's model and its contact shadow are hidden before each frame draws; bars, stars and
// effects (attached overlays follow the hidden skeleton) still draw. Needs ?debug3d (the renderer's piece views).
const hideUnits = params.get('hideunits') === '1';
// The units' blob contact shadows (presentation-lighting.ts, one group) go too: the lighting re-shows each blob every frame
// from its unit's root, so the whole group is hidden instead.
const hideBodies = () => { const d = (window as any).__render3d; if (!d?.pieces) return; for (const v of d.pieces.values()) if (v.body && v.body.visible) v.body.visible = false;
  const blobs = d.scene?.getObjectByName?.('render3d-contact-shadows'); if (blobs?.visible) blobs.visible = false; };
function frameAfter(ms: number) { clock += ms; if (hideUnits) hideBodies(); const p = [...rafs.values()]; rafs.clear(); for (const cb of p) cb(clock); }
function step(ms: number) {
  while (ms > 0) { const d = Math.min(ms, 16); ms -= d; frameAfter(d); }
}
// After a rewind the renderer glides each model from where the warm pass left it back to its start cell (placeholder-
// renderer FOLLOW_SECONDS, 0.12 s time constant; Warwick took ~530 ms to slide one cell) and turns it back (HeadingTurn).
// settle() runs the renderer's frame loop in 250 ms frames (its per-frame cap) with the replay held, so the glide and turn
// are done before the recorded t=0: 8 frames leave 0.125^8 of the distance (17 units -> under 0.0001).
const SETTLE_FRAMES = 8, SETTLE_FRAME_MS = 250;
function settle() { for (let i = 0; i < SETTLE_FRAMES; i++) frameAfter(SETTLE_FRAME_MS); }
import { unitCostOf } from '../../src/presentation/unit-cost';
import { installProbes } from './probes';
import { AnimationMixer } from 'three';
import { BEAM_MULT } from '../../src/rendering/three-mode/vfx-ltk/rendering/utils/ribbon';
// EXPERIMENT (12-09, LeBlanc chain colour): ?beammult=<once|tiled>,<texture|beam>,<center|offset-first> picks how a beam's
// clamped multiply layer is placed (ribbon.ts BEAM_MULT).
{ const pick = new URLSearchParams(location.search).get('beammult'); if (pick) { const [span, axes, order] = pick.split(',');
  if (span === 'once' || span === 'tiled') BEAM_MULT.span = span; if (axes === 'texture' || axes === 'beam') BEAM_MULT.axes = axes;
  if (order === 'center' || order === 'offset-first') BEAM_MULT.order = order; (window as any).__beamMult = { ...BEAM_MULT }; } }
import { createCombatFeedbackRenderer } from '../../src/stats/combat-feedback-renderer';
// Animation clocks (Fable 11-15): a unit that idles from its model's load (a dummy, a little legend, never recast) carried
// a phase set by which loading step its model finished on, so separate recordings of one build drew those units in one of
// two poses (GPU batches 11-15: max diff 96 on the units, 0 on the board). Every three.js mixer that updates is kept here;
// v-capture calls __resetClocks() after the warm pass and the fresh combat, before the reference frame, so every unit
// starts the recorded window from clip time 0 whatever the load timing was.
const mixers = new Set<AnimationMixer>();
const mixerUpdate = AnimationMixer.prototype.update;
AnimationMixer.prototype.update = function (this: AnimationMixer, delta: number) { mixers.add(this); return mixerUpdate.call(this, delta); };
(window as any).__resetClocks = () => { for (const m of mixers) m.setTime(0); frameAfter(0); return mixers.size; };
// Installed before the renderer mounts, so the running-system and overhead probes see it from its first frame.
// The browser keeps 250 resource timings by default and then stops listing new loads: waitQuiet (common.cjs) counts them to
// see the loads settle, and an 8 v 8 board passes 250 before its effects load (Windows 11-19: 245 listed, every later load
// unseen). Room for every load of a session.
performance.setResourceTimingBufferSize(100000);
const probes = installProbes(() => clock);
const hex = (row: number, col: number) => ({ x: 35 + 34 * Math.sqrt(3) * (col + (row % 2) / 2), y: 50 + 34 * 1.5 * row });
(async () => {
  const unit = params.get('unit')!, dist = Number(params.get('dist') ?? 3), targetModel = params.get('target') ?? 'training-dummy';
  const w = Number(params.get('w') ?? 1920), h = Number(params.get('h') ?? 1080);
  await probes.ready;
  const mod = await import('../../src/rendering/three-mode/placeholder-renderer');
  let listener: any;
  const controls = { hover() {}, select() {}, dragStart: () => false, dragMove: () => ({ allowed: false }), dragEnd() {}, dragCancel() {} };
  mod.useBoardFeed({ subscribe(next: any) { listener = next; return () => {}; }, controls: () => controls } as any);
  // The game's own cost lookup (three-loader.ts injects the same): a five-cost three-star draws at its own size here too.
  mod.useUnitCost(unitCostOf);
  const host = document.getElementById('host')!;
  host.style.width = `${w}px`;
  host.style.height = `${h}px`;
  const r = await mod.mountRenderer3d(host, { assetBase: params.get('assets')! });
  r.resize(w, h);
  // ?board=a,b,...&foes=c,d,...: a whole real combat of up to 8 against 8 (dev/castcmp/board-load.cjs), replayed in full.
  if (params.get('board')) {
    const star = Number(params.get('star') ?? 3);
    const replay = await createBoardReplay(params.get('board')!.split(','), (params.get('foes') ?? params.get('board')!).split(','), star);
    const frameOf = (i: number) => ({ rows: 8, columns: 7, hexRadius: 34, origin: { x: 35, y: 50 }, bench: [], pieces: replay.frames[i]!, fighting: true, dragging: null });
    listener.frame({ ...frameOf(0), fighting: false }); step(50);
    let at = 0, carry = 0;
    const boardStep = (ms: number) => {
      while (ms > 0) {
        const d = Math.min(ms, 16); carry += d;
        while (carry >= 50 && at < replay.frames.length - 1) { carry -= 50; at++; listener.frame(frameOf(at)); if (replay.events[at]!.length) listener.events(replay.events[at]); }
        step(d); ms -= d;
      }
    };
    listener.frame(frameOf(0));
    (window as any).__h = {
      step: boardStep, frame: () => listener.frame(frameOf(at)), reset() { at = 0; carry = 0; listener.frame(frameOf(0)); },
      // A fresh combat (board-shot.cjs between its warm pass and the measured one): a frame out of combat ends every effect
      // the warm pass left running and restarts the runtime's seed counts, as a new combat does in the game.
      fresh() { at = 0; carry = 0; listener.frame({ ...frameOf(0), fighting: false }); step(50); listener.frame(frameOf(0)); },
      clock: () => clock, tick: () => at, status: r.status, detail: r.detail,
      board: { ticks: replay.frames.length, casts: replay.casts, result: replay.result, combatStart: replay.combatStart },
    };
    return;
  }
  const me = { id: 'me', definitionId: unit, team: 'player', starLevel: Number(params.get('star') ?? 3), ...hex(4 + 1, 3), alive: true, visible: true,
    meters: { hp: 800, maxHp: 800, mana: 0, maxMana: 60, shield: 0 }, ...(params.get('form') ? { form: params.get('form') } : {}) };
  const foe = (id: string, row: number, col: number) => ({ id, definitionId: targetModel, team: 'enemy', starLevel: Number(params.get('foestar') ?? 1), ...hex(row, col), alive: true, visible: true,
    meters: { hp: 800, maxHp: 800, mana: 0, maxMana: 60, shield: 0 } });
  const tRow = Math.max(0, 5 - dist);
  // ?nfoes=N (1-4): how many dummies stand in front of the caster.
  // ?pinfoe=N (v-capture --pin-foe N): one dummy only, N hexes straight ahead of the caster (row 5 - N, column 3; on this
  // board's offset rows that is hex distance N). Dummy mode: no rules run, so it never moves or hits back and the caster
  // stays on its cell; only the recorded cast events play.
  const pin = params.get('pinfoe') ? Number(params.get('pinfoe')) : null;
  if (pin !== null && !(Number.isInteger(pin) && pin >= 1 && pin <= 5)) throw new Error(`?pinfoe must be 1-5 (hexes ahead of the caster on row 5), got ${params.get('pinfoe')}`);
  // ?pinfoe2=M (v-capture --pin-foe2 M, with --pin-foe N, M > N): a second still dummy on the same straight line from the
  // caster through the first one, at about M hexes: the board cell nearest that point (the cast still targets the first).
  const pin2 = params.get('pinfoe2') ? Number(params.get('pinfoe2')) : null;
  if (pin2 !== null && (pin === null || !(Number.isInteger(pin2) && pin2 > pin && pin2 <= 5))) throw new Error(`?pinfoe2 needs ?pinfoe and must be above it, at most 5, got ${params.get('pinfoe2')}`);
  const along = (() => {
    if (pin === null || pin2 === null) return null;
    const a = hex(5, 3), b = hex(5 - pin, 3), want = { x: a.x + (b.x - a.x) * pin2 / pin, y: a.y + (b.y - a.y) * pin2 / pin };
    let best = { row: 0, col: 0 }, d = Infinity;
    for (let row = 0; row < 8; row++) for (let col = 0; col < 7; col++) { const c = hex(row, col), dd = (c.x - want.x) ** 2 + (c.y - want.y) ** 2; if (dd < d) { d = dd; best = { row, col }; } }
    return best;
  })();
  const pieces = pin !== null ? [me, foe('foe', 5 - pin, 3), ...(along ? [foe('foe2', along.row, along.col)] : [])]
    : [me, ...[foe('foe', tRow, 3), foe('foe2', tRow, 2), foe('foe3', tRow, 4), foe('foe4', Math.max(0, tRow - 1), 3)].slice(0, Math.max(1, Math.min(4, Number(params.get('nfoes') ?? 4))))];
  // The labels these modes put on every frame (and keyframes.cjs repeats them in its caption).
  const tags = [...(pin !== null ? [`pinned dummy ${pin} hex${pin2 !== null ? ` + ${pin2} hex in line` : ''} (假人)`] : []), ...(hideUnits ? ['units hidden (单位已隐藏)'] : [])];
  if (tags.length) { const tag = document.createElement('div'); tag.id = 'castcmp-tag'; tag.textContent = tags.join('  |  ');
    Object.assign(tag.style, { position: 'absolute', left: '8px', top: '8px', padding: '2px 8px', font: '16px "Noto Sans CJK SC",sans-serif', color: '#ff0', background: 'rgba(0,0,0,0.6)', zIndex: '60', pointerEvents: 'none' });
    host.style.position = 'relative'; host.append(tag); }
  const frame = (fighting: boolean) => ({ rows: 8, columns: 7, hexRadius: 34, origin: { x: 35, y: 50 }, bench: [], pieces, fighting, dragging: null });
  listener.frame(frame(false)); step(50); listener.frame(frame(true));
  // ?real=1: the same five pieces fight a real combat (src/simulation): positions, HP, mana, control, damage and the
  // enemies' own attacks all come from the rules' event stream, replayed tick by tick on the virtual clock.
  if (pin !== null && params.get('real')) throw new Error('?pinfoe is for dummies only: a real combat moves and fights back');
  // ?fromstart=1 / ?leadms=MS / ?castindex=N (v-capture --from-start 1 / --lead-ms MS / --cast-index N): the replay window
  // (real-combat.ts leadTicksFor); without them it starts LEAD_TICKS (half a second) before the first cast of `me`, as before.
  // ?anchor=attack-hit|event:<type> (v-capture --anchor): the window is about `me`'s N-th basic attack hit or event, not its
  // N-th cast (real-combat.ts Anchor); a unit that never casts still gets a window.
  const start = { fromStart: params.get('fromstart') === '1', leadMs: params.get('leadms') !== null ? Number(params.get('leadms')) : null,
    castNumber: params.get('castindex') !== null ? Number(params.get('castindex')) : 1, anchor: params.get('anchor') };
  const real = params.get('real') ? await createRealReplay(unit, Number(params.get('star') ?? 3), params.get('form'), targetModel, dist, Number(params.get('window') ?? 3000), start) : null;
  // The game's own combat floats (damage by type, shield absorbed, heals, statuses), not a recording-only copy.
  const numbers = params.get('numbers') !== '0' && real ? createGameFloats(host, id => listener.screenBox?.(id), () => real.frames[0]!.map((p: any) => p.id), id => listener.barBox?.(id)) : null;
  if (real) {
    const show = (i: number) => { listener.frame({ ...frame(true), pieces: real.frames[i]! }); };
    let at = 0, carry = 0;
    // hold(): the replay stops short of the recorded cast's lead-in (v-capture --cold 1), so loading the page plays no
    // cast of `me` and the recorded cast is the renderer's first: its effect files are fetched cold. Any playFrom() lifts it.
    let limit = real.frames.length - 1;
    const playFrom = (i: number) => { at = i; carry = 0; limit = real.frames.length - 1; show(i); };
    // A window that opens mid-combat first hands the renderer every earlier event, effects off (real-combat.ts catchUpBatch).
    const playWindow = (i: number) => { playFrom(i); const batch = real.catchUp(i); if (batch.length) listener.events(batch as any); };
    const advance = (ms: number) => {
      carry += ms;
      while (carry >= 50 && at < limit) {
        carry -= 50; at++; show(at);
        const events = real.events[at]!;
        if (events.length) { listener.events(events); numbers?.add(events); }
      }
    };
    const realStep = (ms: number) => { while (ms > 0) { const d = Math.min(ms, 16); advance(d); step(d); numbers?.update(d); ms -= d; } };
    playFrom(0);
    (window as any).__h = {
      step: realStep, frame: () => show(at), reset: () => playFrom(0),
      box: (id: string) => listener.screenBox?.(id),
      // A cast replays from half a second before the first cast of `me` in the real combat.
      cast() { numbers?.clear(); playWindow(Math.max(0, real.castIndex - real.lead)); },
      hold() { limit = Math.min(limit, Math.max(0, real.castIndex - real.lead - 1)); return { at, limit }; },
      // A fresh combat at the replay's start (v-capture calls it before the recorded cast): one frame out of combat and
      // back, so the renderer clears what the warm pass left (running effects, summons) and its per-unit cast count, as a
      // game combat starts. Without it the recorded cast was the unit's second (castIndex 1): a three-phase hero (Jinx)
      // played phase 1's cues, not the first cast's. Loaded effect files stay loaded.
      // settle(): the models stand on their start cells, turned as there, at t=0 (no glide back from the warm pass's end).
      fresh() { const from = Math.max(0, real.castIndex - real.lead); listener.frame({ ...frame(false), pieces: real.frames[from]! }); step(50); playWindow(from); settle(); },
      events: (evts: any[]) => listener.events(evts), ctl() {}, hit() {},
      clock: () => clock, status: r.status, detail: r.detail, real: { castTick: real.castIndex, startTick: Math.max(0, real.castIndex - real.lead), ticks: real.frames.length, combatStart: real.combatStart },
      // The recorded window as the rules played it: the cast's targets alive at its end, and anyone else's casts inside it.
      audit: (ms: number) => real.audit(ms),
      systems: probes.systems, resetStarts: probes.resetStarts, attached: probes.attached, emitters: probes.emitters,
      overhead: (id: string) => { const p: any = real.frames[at]!.find((x: any) => x.id === id); return p ? probes.overhead(p) : null; },
    };
    return;
  }
  (window as any).__h = {
    step,
    frame: () => listener.frame(frame(true)),
    // v-capture --fresh 1 calls this (as fresh()) before the recorded cast: out of combat and back, so the warm pass's
    // effects, summons (Silco's 12 s minions) and cast counts are gone.
    fresh() { (window as any).__h.reset(); },
    reset() {
      listener.frame(frame(false));
      step(50);
      listener.frame(frame(true));
      step(1000);
    },
    box: (id: string) => listener.screenBox?.(id),
    cast() {
      const s = ++seq;
      const targetIds = params.get('one') || pin !== null ? ['foe'] : ['foe', 'foe2', 'foe3'];
      const move = params.get('move');
      // LOCAL: Sevika needs her castOutcome receipt (move + outcome) in the same batch as the cast.
      const pre = move ? [{ type: 'castOutcome', tick: s, eventSeq: s, unitId: 'me', abilityKey: 'sevika-ability', outcome: params.get('outcome') ?? 'none', subOutcomes: [], castVariant: { actionSeq: s, move, channelTicks: 0 } }] : [];
      listener.events([...pre, { type: 'cast', tick: s, eventSeq: s, actionSeq: s, sourceId: 'me', targetIds }]);
    },
    events(evts: any[]) {
      listener.events(evts);
    },
    ctl(ids: string[], kind: string | null) {
      for (const id of ids) { const p: any = pieces.find(x => x.id === id); if (!p) continue; if (kind) p.control = kind; else delete p.control; }
      listener.frame(frame(true));
    },
    hit(ids: string[]) {
      const evts = ids.map(id => { const s = ++seq; return { type: 'packetDamage', tick: s, eventSeq: s, sourceId: 'me', targetId: id, damageType: 'magic', sourceKind: 'ability', delivery: 'ability-direct', hit: true, amount: 60, mitigated: 60, hpDamage: 60, absorbed: 0 }; });
      listener.events(evts);
    },
    // ?kill: these dummies drop dead (alive false, still drawn: the death plays and the body stays) before the action.
    kill(ids: string[]) {
      for (const id of ids) { const p: any = pieces.find(x => x.id === id); if (p) { p.alive = false; p.visible = true; p.meters = { ...p.meters, hp: 0 }; } }
      listener.frame(frame(true));
    },
    systems: probes.systems, resetStarts: probes.resetStarts, attached: probes.attached, emitters: probes.emitters,
    overhead: (id: string) => { const p: any = pieces.find(x => x.id === id); return p ? probes.overhead(p) : null; },
    clock: () => clock,
    status: r.status,
    detail: r.detail,
  };
})().catch(e => { (window as any).__err = String(e?.stack ?? e); });


// ---- ?real=1 helpers (dev only) ----
type Piece = Record<string, unknown>;
async function createRealReplay(unit: string, star: number, form: string | null, foeModel: string, dist: number, windowMs: number, start: { fromStart?: boolean; leadMs?: number | null; castNumber?: number; anchor?: string | null } = {}) {
  const [rc, display, control] = await Promise.all([import('./real-combat'),
    import('../../src/presentation/combat-display'), import('../../src/presentation/control-display')]);
  // A bad ?anchor throws: the recording must not fall back to the first cast.
  const anchor = rc.parseAnchor(start.anchor);
  if (!anchor) throw new Error(`?anchor must be cast, attack-hit, crit-hit or event:<type>, got ${start.anchor}`);
  const nfoes = Number(params.get('nfoes') ?? 4), foeOffset = params.get('foeoffset') !== null ? Number(params.get('foeoffset')) : 0;
  // ?foeoffset=K (v-capture --foe-offset K): the foes K columns to the side, the target ahead and to the side of the caster.
  if (foeOffset !== 0) { const why = rc.foeOffsetProblem(foeOffset, nfoes); if (why) throw new Error(why); }
  // ?ally=X&allystar=N (v-capture --ally X --allystar N): a front-liner of `me`'s team one row ahead of it.
  const ally = params.get('ally');
  // ?allycell=R,C / ?foecell=R,C / ?foe2=X&foe2star=N&foe2cell=R,C (v-capture --ally-cell / --foe-cell / --foe2 --foe2star
  // --foe2-cell): those units on given cells, the second foe another hero (real-combat.ts realUnits; layoutProblem throws).
  const cellParam = (k: string) => { const v = params.get(k); if (v === null) return undefined; const c = rc.parseCell(v); if (!c) throw new Error(`?${k} must be R,C, got ${v}`); return c; };
  const meCell = cellParam('mecell'), allyCell = cellParam('allycell'), foeCell = cellParam('foecell'), foe2Cell = cellParam('foe2cell'), foe2 = params.get('foe2'), foe2star = params.get('foe2star');
  // ?ally2=X&ally2star=N&ally2cell=R,C / ?items=me=a+b,ally=c (v-capture --ally2 / --ally2star / --ally2-cell / --items): a
  // second unit of `me`'s team, and items on `me`'s side only (real-combat.ts parseItems / realItems).
  const ally2 = params.get('ally2'), ally2star = params.get('ally2star'), ally2Cell = cellParam('ally2cell'), itemsText = params.get('items');
  const parsedItems = itemsText !== null ? rc.parseItems(itemsText) : null;
  if (parsedItems && 'why' in parsedItems) throw new Error(parsedItems.why);
  // ?foeitems=foe=a+b,foe2=c (v-capture --foe-items): items on the foes, given to the rules as recording-only enemy items.
  const foeItemsText = params.get('foeitems'), parsedFoeItems = foeItemsText !== null ? rc.parseFoeItems(foeItemsText) : null;
  if (parsedFoeItems && 'why' in parsedFoeItems) throw new Error(parsedFoeItems.why);
  // ?asscale=X (v-capture --as-scale X): the caster's attack speed times X, recording only; its frames carry a corner tag.
  const asScaleText = params.get('asscale'), parsedAsScale = asScaleText !== null ? rc.parseAsScale(asScaleText) : null;
  if (parsedAsScale && 'why' in parsedAsScale) throw new Error(parsedAsScale.why);
  const asScale = parsedAsScale ? parsedAsScale.asScale : 1, asTag = rc.asScaleLabel(asScale);
  // ?afterend=MS (v-capture --after-end-ms MS): the window may run MS past the combat's last tick (rules held, effects play on).
  const parsedAfterEnd = rc.parseAfterEndMs(params.get('afterend'));
  if ('why' in parsedAfterEnd) throw new Error(parsedAfterEnd.why);
  const afterEndMs = parsedAfterEnd.afterEndMs;
  // ?meteam=enemy (v-capture --me-team enemy): the whole scene on the far side (real-combat.ts realUnits).
  const parsedMeTeam = rc.parseMeTeam(params.get('meteam'));
  if ('why' in parsedMeTeam) throw new Error(parsedMeTeam.why);
  if (asTag) {
    const tag = document.createElement('div'); tag.textContent = asTag; tag.dataset.castcmp = 'as-scale';
    Object.assign(tag.style, { position: 'fixed', right: '12px', top: '12px', zIndex: '1000', padding: '4px 10px', background: '#8a0000', color: '#fff',
      font: '700 18px sans-serif', borderRadius: '4px', pointerEvents: 'none' });
    document.body.append(tag);
  }
  const setup = { unit, star, form, foe: foeModel, dist, nfoes, foestar: Number(params.get('foestar') ?? 1), ...(foeOffset !== 0 ? { foeOffset } : {}),
    ...(ally ? { ally, allystar: Number(params.get('allystar') ?? 2) } : {}), ...(allyCell ? { allyCell } : {}), ...(meCell ? { meCell } : {}), ...(foeCell ? { foeCell } : {}),
    ...(foe2 ? { foe2 } : {}), ...(foe2star !== null ? { foe2star: Number(foe2star) } : {}), ...(foe2Cell ? { foe2Cell } : {}),
    ...(ally2 ? { ally2 } : {}), ...(ally2star !== null ? { ally2star: Number(ally2star) } : {}), ...(ally2Cell ? { ally2Cell } : {}),
    ...(parsedItems ? { items: parsedItems.items } : {}), ...(parsedFoeItems ? { foeItems: parsedFoeItems.items } : {}), ...(asScale !== 1 ? { asScale } : {}), ...parsedMeTeam };
  const units = rc.realUnits(setup);
  const frames: Piece[][] = [], events: any[][] = [], alive: Record<string, boolean>[] = [];
  // Ticks kept after the first cast: the recorded window (?window=ms, from LEAD_TICKS before the cast unless asked) or 3 s.
  const window = { ...start, anchor };
  const after = rc.afterTicksFor(windowMs, window);
  const run = rc.runRealCombat(units, after, (state, shown) => {
    frames.push(display.toCombatViewState(state).units.map((u: any) => ({
      id: u.id, definitionId: u.definitionId, team: u.team, starLevel: u.starLevel, ...hexOf(u.cell.row, u.cell.col),
      alive: u.alive, visible: u.alive, meters: { hp: u.hp, maxHp: u.maxHp, mana: u.mana, maxMana: u.maxMana, shield: u.shield ?? 0 },
      ...(u.id === 'me' && form ? { form } : {}),
      ...(control.unitControl(state, u) ? { control: control.unitControl(state, u) } : {}),
      ...(control.knockupSecondsLeft(state, u) !== null ? { controlSeconds: control.knockupSecondsLeft(state, u) } : {}),
    })));
    events.push(shown); alive.push(Object.fromEntries(state.units.map((u: any) => [u.id, !!u.alive])));
  }, start.castNumber ?? 1, anchor, rc.realItems(setup), asScale, rc.realFoeItems(setup));
  if (run.castIndex < 0) throw new Error(`real combat: ${unit} never had its ${rc.anchorName(anchor)}${(start.castNumber ?? 1) !== 1 ? ` ${start.castNumber} times` : ''} in ${frames.length} ticks`);
  const lead = rc.leadTicksFor(run.castIndex, window);
  return { frames, events, castIndex: run.castIndex, lead, combatStart: run.combatStart, catchUp: (from: number) => rc.catchUpBatch(events, from), audit: (ms: number) => rc.auditWindow(events, alive, run.castIndex, ms, lead, anchor, afterEndMs) };
}
/** ?board=: both teams placed in two rows each (player rows 4 and 6, enemy rows 3 and 1); up to 60 s of real combat. */
async function createBoardReplay(mine: string[], theirs: string[], star: number) {
  const [{ stepCombat }, { startRealCombat }, display, control] = await Promise.all([
    import('../../src/simulation/combat'), import('./real-combat'), import('../../src/presentation/combat-display'), import('../../src/presentation/control-display')]);
  const COLS = [1, 3, 5, 2, 4, 0, 6];
  const place = (ids: string[], team: string, rows: [number, number]) => ids.slice(0, 8).map((definitionId, i) =>
    ({ id: `${team === 'player' ? 'p' : 'e'}${i}-${definitionId}`, definitionId, team, starLevel: star,
      location: { kind: 'board', cell: { col: COLS[i % 4]!, row: rows[i < 4 ? 0 : 1] } } }));
  const started = startRealCombat([...place(mine, 'player', [4, 6]), ...place(theirs, 'enemy', [3, 1])]);
  let state: any = started.state;
  const snapshot = () => display.toCombatViewState(state).units.map((u: any) => ({
    id: u.id, definitionId: u.definitionId, team: u.team, starLevel: u.starLevel, ...hexOf(u.cell.row, u.cell.col),
    alive: u.alive, visible: u.alive, meters: { hp: u.hp, maxHp: u.maxHp, mana: u.mana, maxMana: u.maxMana, shield: u.shield ?? 0 },
    ...(control.unitControl(state, u) ? { control: control.unitControl(state, u) } : {}),
    ...(control.knockupSecondsLeft(state, u) !== null ? { controlSeconds: control.knockupSecondsLeft(state, u) } : {}),
  }));
  const frames: Piece[][] = [snapshot()], events: any[][] = [display.toDisplayEvents(started.events as any)]; let casts = 0;
  while (state.status !== 'finished' && frames.length < 1200) {
    const stepped = stepCombat(state); state = stepped.state;
    const shown = display.toDisplayEvents(stepped.events as any);
    casts += shown.filter((e: any) => e.type === 'cast').length;
    frames.push(snapshot()); events.push(shown);
  }
  return { frames, events, casts, result: state.result ?? null, combatStart: !!state.startEffectsApplied };
}
const hexOf = (row: number, col: number) => ({ x: 35 + 34 * Math.sqrt(3) * (col + (row % 2) / 2), y: 50 + 34 * 1.5 * row });

/**
 * The game's combat floats (src/stats/combat-feedback-renderer.ts: what BoardScene draws over the 3D board) on the recording's
 * virtual clock. Each unit's anchor is its projected body box, as BoardScene builds it (x at the box centre, y one half-width
 * below its top, radius = half width). One float per event kind and unit per tick, as in the game: heals, shields and
 * statuses included, which the recording-only damage numbers before this left out.
 */
function createGameFloats(host: HTMLElement, box: (id: string) => { left: number; top: number; right: number; bottom: number } | null | undefined, ids: () => readonly string[],
  barBox: (id: string) => { left: number; top: number; right: number; bottom: number } | null | undefined = () => undefined) {
  host.style.position = 'relative';
  const feedback = createCombatFeedbackRenderer(host);
  let now = 0;
  const render = () => {
    const anchors = new Map<string, { x: number; y: number; radius: number }>(), bars = new Map<string, { x: number; y: number; w: number; h: number }>();
    const origin = host.getBoundingClientRect();
    for (const id of ids()) {
      const b = box(id); if (!b) continue;
      const radius = (b.right - b.left) / 2;
      anchors.set(id, { x: b.left + radius - origin.left, y: b.top + radius - origin.top, radius });
      // Its overhead bar, as BoardScene passes it.
      const bar = barBox(id);
      if (bar) bars.set(id, { x: (bar.left + bar.right) / 2 - origin.left, y: (bar.top + bar.bottom) / 2 - origin.top, w: bar.right - bar.left, h: bar.bottom - bar.top });
    }
    feedback.render(now, anchors, [], bars);
  };
  return {
    add(events: any[]) { feedback.push(events, now); render(); },
    update(ms: number) { now += ms; render(); },
    clear() { feedback.reset(); },
  };
}
