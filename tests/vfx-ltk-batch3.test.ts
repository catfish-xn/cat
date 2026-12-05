import { AnimationClip, AnimationMixer, Camera, Group, Scene, Texture } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createBatch3Vfx, SILCO_MINION_GROW, SILCO_MINIONS_AFTER, type Batch3Unit } from '../src/rendering/three-mode/vfx-ltk/batch3/controller';
import { silco } from '../src/rendering/three-mode/vfx-ltk/batch3/silco';
import { createSummonProxies, SPAWN_GROW_FROM } from '../src/rendering/three-mode/vfx-ltk/batch3/proxies';
import { batch3Timelines } from '../src/rendering/three-mode/vfx-ltk/batch3';
import { SionAnimation } from '../src/rendering/three-mode/vfx-ltk/batch3/sion';
import { UnitActionState } from '../src/rendering3d/animation-state';
import { createVfxLibrary, type VfxReader } from '../src/rendering/three-mode/vfx-ltk/loader';
import { createLtkRuntime } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { mapSkillTimeline } from '../src/rendering/three-mode/vfx-ltk/timeline';
import type { BoardFrame } from '../src/rendering/board-feed';
import type { DisplayCombatEvent } from '../src/presentation/combat-display';
import type { ModelLease } from '../src/rendering3d';
import { syntheticSystem } from './vfx-ltk-synthetic';
const unit = (definitionId: string, form: 'front' | 'back' = 'front'): Batch3Unit => ({ root: new Group(), body: null, alive: true, definitionId, form, starLevel: 1, team: 'player' });
const event = (value: unknown) => value as DisplayCombatEvent;
function fixture(hero: string) {
  const source = unit(hero), enemy = { ...unit('enemy'), team: 'enemy' }, units = new Map([['s', source], ['t', enemy]]);
  const runtime = { playVariant: vi.fn((_champion: string, _variant: string, _source: string, _targets?: readonly string[], _group?: string) => true), stopGroup: vi.fn() };
  const controller = createBatch3Vfx(runtime as unknown as ReturnType<typeof createLtkRuntime>, new Scene(), id => units.get(id));
  const shield = (remaining: number, reason: string, key = 'a') => controller.event(event({ type: 'shieldLayerChanged', tick: 2, targetId: 's', remaining, reason,
    key: JSON.stringify(['combat', 's', 'ability', hero + '-ability', key, 0, null, 's', 'source']) }), true);
  return { source, runtime, controller, units, shield };
}
describe('batch 3 display lifecycle', () => {
  it('plays supplied Sion bound/unshackle/revived model clips without changing the action state', () => {
    const state = new UnitActionState('s'), pose = new SionAnimation(), idle = state.output;
    expect(pose.map(idle, 0)).toMatchObject({loop:true,playback:{clips:['cabal_idle']}});
    pose.bind(false, 1, true); const transitioning = pose.map(idle, 1.1);
    expect(transitioning).toMatchObject({loop:false,playback:{clips:['tft13_sion_unshackle_enter'],durationSeconds:.8}});
    expect(pose.map(idle, 2)).toBe(idle); expect(state.output).toEqual(idle);
    pose.revive(); const attack = state.consume({type:'attack',attackerId:'s'});
    expect(pose.map(attack, 2).playback?.clips).toEqual(['tft13_sion_spell4_attack1']);
    const historical = new SionAnimation(); historical.bind(false, 1, false); expect(historical.map(idle, 1)).toBe(idle);
  });
  it('keeps independent shield layers beyond the old fixed window and stops after the last layer ends', () => {
    const { controller, runtime, shield } = fixture('rell');
    shield(100, 'granted'); controller.update(.01); expect(runtime.playVariant).toHaveBeenCalledWith('rell', 'rell-shield', 's', [], 's:rell-shield');
    shield(80, 'granted', 'b'); shield(0, 'depleted'); controller.update(2);
    expect(runtime.stopGroup).not.toHaveBeenCalled();
    controller.update(7); expect(runtime.playVariant).toHaveBeenCalledTimes(2);
    shield(80, 'replaced', 'b'); expect(runtime.stopGroup).toHaveBeenCalledWith('s:rell-shield');
    const calls = runtime.playVariant.mock.calls.length; controller.update(20); expect(runtime.playVariant).toHaveBeenCalledTimes(calls);
  });
  it('separates Rell self shield from actual enemy hits and selects frozen shapeshifter forms', () => {
    const f = fixture('rell'); f.controller.cast('s', ['s', 't']);
    expect(f.runtime.playVariant).toHaveBeenCalledWith('rell', 'rell', 's', ['t'], undefined);
    // A cast that killed every enemy it hit in its own tick (agy C62): still her cast, at the fallen enemies, and handled,
    // so the host never draws its placeholder ring; even when the runtime cannot play any of it.
    const dead = fixture('rell'); dead.units.get('t')!.alive = false;
    expect(dead.controller.cast('s', ['s', 't'])).toBe(true);
    expect(dead.runtime.playVariant).toHaveBeenCalledWith('rell', 'rell', 's', ['t'], undefined);
    dead.runtime.playVariant.mockReturnValue(false);
    expect(dead.controller.cast('s', ['s', 't'])).toBe(true);
    // An enemy already gone from the board is not passed on.
    const gone = fixture('rell'); gone.units.delete('t');
    expect(gone.controller.cast('s', ['s', 't'])).toBe(true);
    expect(gone.runtime.playVariant).toHaveBeenCalledWith('rell', 'rell', 's', [], undefined);
    for (const hero of ['elise', 'swain']) {
      const { controller, source, runtime } = fixture(hero);
      controller.cast('s', ['t']); source.form = 'back'; controller.cast('s', ['t']);
      expect(runtime.playVariant.mock.calls.map(c => c[1])).toEqual([hero + '-front', hero + '-back']);
    }
  });
  it('never restores Sion chains after historical unbinding, and defers revive until the piece returns', () => {
    const { controller, runtime, source } = fixture('g23-sion');
    const frame = (): BoardFrame => ({ fighting: true, rows: 8, columns: 7, hexRadius: 30, origin: {x:0,y:0}, bench: [], dragging: null,
      pieces: [{ id: 's', definitionId: 'g23-sion', team: 'player', starLevel: 1, x:0, y:0, alive: source.alive, visible: source.alive }] });
    controller.frame(frame()); controller.update(.01); expect(runtime.playVariant).toHaveBeenCalledWith('g23-sion', 'g23-sion-bound', 's', [], 's:g23-sion-bound');
    controller.event(event({type: 'bindingChanged', unitId: 's', tick: 4, bound: false}), false);
    controller.frame(frame()); controller.update(10); expect(runtime.playVariant).toHaveBeenCalledTimes(1);
    source.alive = false; controller.event(event({type: 'unitRevived', unitId: 's', tick: 5}), true);
    source.alive = true; controller.frame(frame()); expect(runtime.playVariant).toHaveBeenLastCalledWith('g23-sion', 'g23-sion-revive', 's', [], undefined);
    controller.clear(); controller.update(20); expect(runtime.stopGroup).toHaveBeenCalledWith('s:g23-sion-bound');
  });
  it('uses actual Illaoi endpoints and the magic slam event, never the self-cast receipt as a missile', () => {
    const { controller, runtime } = fixture('illaoi');
    controller.event(event({type: 'cast', tick: 1, sourceId: 's', targetIds: ['s']}), true); controller.cast('s', ['s']); controller.update(.01);
    controller.event(event({type: 'packetDamage', tick: 21, sourceId: 's', targetId: 't', damageType: 'true', sourceKind: 'ability', definitionId: 'illaoi-ability', delivery: 'ability-direct'}), true);
    expect(runtime.playVariant).toHaveBeenCalledWith('illaoi', 'illaoi-drain', 's', ['t'], undefined);
    const mapping = mapSkillTimeline(batch3Timelines.illaoi['illaoi-drain'], 's', ['t']);
    expect(mapping.unsupported).toEqual([]); expect(mapping.spawns[0]).toMatchObject({ event: 'link', sourceId: 's', targetId: 't' });
    controller.event(event({type: 'packetDamage', tick: 31, sourceId: 's', targetId: 't', damageType: 'magic', sourceKind: 'ability', definitionId: 'illaoi-ability', delivery: 'ability-direct'}), true);
    expect(runtime.stopGroup).not.toHaveBeenCalled();
    controller.event(event({type: 'statusChanged', tick: 61, targetId: 's', kind: 'damage-reduction', reason: 'expired'}), true);
    controller.event(event({type: 'packetDamage', tick: 61, sourceId: 's', targetId: 't', damageType: 'magic', sourceKind: 'ability', definitionId: 'illaoi-ability', delivery: 'ability-direct'}), true);
    expect(runtime.stopGroup).toHaveBeenCalledWith('s:illaoi-channel');
    expect(runtime.playVariant).toHaveBeenLastCalledWith('illaoi', 'illaoi-slam', 's', ['t'], undefined);
  });
  it('keeps Swain ascension for observed extended pulses and removes the drawing when pulses stop', () => {
    const { controller, runtime } = fixture('swain');
    controller.event(event({type: 'cast', tick: 1, sourceId: 's', targetIds: []}), true); controller.update(.01);
    const abilityHeal = { sourceId: 's', actual: 0, sourceKind: 'ability', definitionId: 'swain-ability', delivery: 'ability-direct' };
    for (let i = 0; i < 12; i++) { controller.update(1); controller.event(event({type: 'heal', targetId: 's', shares: [abilityHeal]}), true); }
    expect(runtime.playVariant.mock.calls.filter(c => c[1] === 'swain-ascension')).toHaveLength(2);
    expect(runtime.stopGroup).not.toHaveBeenCalled(); controller.update(1.3); expect(runtime.stopGroup).toHaveBeenCalledWith('s:swain-ascension');
  });
  it('does not extend Swain ascension for an equipment self-heal or a share missing provenance', () => {
    const heal = (sourceKind?: string, definitionId?: string, delivery?: string) => event({ type: 'heal', tick: 2, targetId: 's',
      shares: [{ sourceId: 's', actual: 40, ...(sourceKind ? { sourceKind, definitionId, delivery } : {}) }] });
    const run = (share: ReturnType<typeof heal>) => {
      const { controller, runtime } = fixture('swain');
      controller.event(event({ type: 'cast', tick: 1, sourceId: 's', targetIds: [] }), true);
      controller.update(.01); controller.update(1); controller.event(share, true); controller.update(.3);
      return runtime.stopGroup.mock.calls.map(call => call[0]);
    };
    expect(run(heal())).toContain('s:swain-ascension');
    expect(run(heal('item', 'bloodthirster', 'equipment-proc'))).toContain('s:swain-ascension');
    expect(run(heal('ability', 'swain-ability', 'ability-direct'))).not.toContain('s:swain-ascension');
  });
  it('does not leak a late model lease or leave a proxy after reset or endpoint death', async () => {
    let finish!: (lease: ModelLease) => void;
    const source = unit('silco'), target = unit('enemy'), scene = new Scene(), release = vi.fn();
    const manager = createSummonProxies(scene, id => id === 's' ? source : target, () => new Promise(r => { finish = r; }));
    manager.spawn('s', 'v20-silco-minion', 1, 12, 't'); expect(manager.count).toBe(1); manager.clear();
    finish({ scene: new Group(), animations: [new AnimationClip('run', 1, [])], animationNames: {move: 'run'}, placeholder: false, release }); await Promise.resolve();
    expect(release).toHaveBeenCalledTimes(1); expect(scene.children).toHaveLength(0);
    manager.spawn('s', 'v20-silco-minion', 1, 12, 't'); target.alive = false; manager.update(.01); expect(manager.count).toBe(0);
  });
  it("Silco's monstrosities come out beside the struck enemy, small at first, never over by Silco", async () => {
    const source = unit('silco'), target = { ...unit('enemy'), team: 'enemy' }, scene = new Scene();
    source.root.position.set(-300, 0, 0); target.root.position.set(300, 0, 200);
    const runtime = { playVariant: vi.fn(() => true), stopGroup: vi.fn() };
    const controller = createBatch3Vfx(runtime as unknown as ReturnType<typeof createLtkRuntime>, scene, id => id === 's' ? source : target,
      { load: async () => ({ scene: new Group(), animations: [], animationNames: {}, placeholder: false, release: vi.fn() }) });
    controller.event(event({ type: 'cast', tick: 1, sourceId: 's', targetIds: ['t'] }), true);
    // Ordinary frames: up to a frame short of the jar's hit (nothing yet), then the one frame they come out on. A single
    // frame is far too short for them to walk over from Silco, so where they stand now is where they came out.
    const frame = 0.016;
    controller.update(SILCO_MINIONS_AFTER - frame / 2);
    expect(scene.children.filter(child => child.userData.visualProxy)).toHaveLength(0);
    controller.update(frame);
    const shown = scene.children.filter(child => child.userData.visualProxy);
    expect(shown).toHaveLength(4);
    for (const proxy of shown) {
      // On its first frame each one already stands beside the target, a step away from it, far from Silco.
      expect(proxy.position.distanceTo(target.root.position)).toBeLessThan(30);
      expect(proxy.position.distanceTo(source.root.position)).toBeGreaterThan(500);
      expect(proxy.scale.x).toBeCloseTo(SPAWN_GROW_FROM);
    }
    for (let t = 0; t < SILCO_MINION_GROW / 2; t += frame) controller.update(frame);
    for (const proxy of shown) { expect(proxy.scale.x).toBeGreaterThan(SPAWN_GROW_FROM); expect(proxy.scale.x).toBeLessThan(1); }
    for (let t = 0; t < SILCO_MINION_GROW; t += frame) controller.update(frame);
    for (const proxy of shown) expect(proxy.scale.x).toBe(1);
  });
  it('a summon placed without a target spot still starts beside its owner at full size', () => {
    const source = unit('elise'), target = unit('enemy'), scene = new Scene();
    source.root.position.set(-300, 0, 0); target.root.position.set(300, 0, 0);
    const manager = createSummonProxies(scene, id => id === 's' ? source : target, () => new Promise(() => {}));
    manager.spawn('s', 'vfx-elise-spider', 1, 12, 't');
    expect(scene.children[0]!.position.toArray()).toEqual([-300, 0, 0]); expect(scene.children[0]!.scale.x).toBe(1);
  });
  it('uses an observed Silco cast for visible proxies and clears their leases when motion is disabled', async () => {
    const source = unit('silco'), target = { ...unit('enemy'), team: 'enemy' }, scene = new Scene(); source.starLevel = 3;
    let reduced = false;
    const releases: ReturnType<typeof vi.fn>[] = [];
    const runtime = { playVariant: vi.fn(() => true), stopGroup: vi.fn() };
    const controller = createBatch3Vfx(runtime as unknown as ReturnType<typeof createLtkRuntime>, scene, id => id === 's' ? source : target,
      { reduced: () => reduced, load: async () => { const release = vi.fn(); releases.push(release); return {scene:new Group(), animations:[], animationNames:{}, placeholder:false, release}; } });
    const cast = event({type:'cast',tick:1,sourceId:'s',targetIds:['t']});
    controller.event(cast, false); expect(controller.proxyCount).toBe(0);
    // They come out when the jar hits (SILCO_MINIONS_AFTER), not on the cast while it is still flying.
    controller.event(cast, true); expect(controller.proxyCount).toBe(0);
    controller.update(SILCO_MINIONS_AFTER - .05); expect(controller.proxyCount).toBe(0);
    controller.update(.05); expect(controller.proxyCount).toBe(8); await Promise.resolve(); controller.update(.01);
    expect(scene.children.every(o => o.userData.visualProxy === true)).toBe(true);
    reduced = true; controller.update(.01); expect(controller.proxyCount).toBe(0); expect(scene.children).toHaveLength(0);
    expect(releases).toHaveLength(8); for (const release of releases) expect(release).toHaveBeenCalledTimes(1);
  });
  it('warms champion variants atomically, then releases long lived systems and queued cues on group end', async () => {
    const skills = { hero: [{system: 'a', event: 'cast-start', delay: 0, duration: .1}], 'hero-shield': [{system: 'b', event: 'cast-start', delay: 0, duration: 9}, {system: 'b', event: 'cast-start', delay: 2, duration: 1}], other: [{system:'c',event:'cast-start',delay:0,duration:1}] };
    const library = createVfxLibrary('/', { readJson: async url => url.endsWith('index.json') ? {version: 1, systems:{a:'a.json',b:'b.json',c:'c.json'}, assets:{'synthetic.tex':'t.png'}, skills} : syntheticSystem(), readTexture: async () => new Texture() });
    const scene = new Scene(), runtime = createLtkRuntime(library, scene, () => unit('hero'));
    await runtime.warm('hero'); expect(library.get('c')).toBeUndefined(); expect(runtime.playVariant('hero', 'hero-shield', 's', [], 'shield')).toBe(true);
    runtime.update(.01, new Camera()); expect(runtime.active).toBe(1); expect(runtime.queued).toBe(1);
    runtime.stopGroup('shield'); runtime.update(.51, new Camera()); expect(runtime.active).toBe(0); expect(runtime.queued).toBe(0); runtime.dispose(); expect(scene.children).toHaveLength(0);
  });
  it('does not treat equipment magic as a batch-3 ability phase', () => {
    const magic = (tick: number, sourceKind: string, definitionId: string, delivery: string, damageType: 'magic' | 'true' = 'magic') =>
      event({ type: 'packetDamage', tick, sourceId: 's', targetId: 't', damageType, sourceKind, definitionId, delivery });
    const swain = fixture('swain');
    swain.controller.event(magic(3, 'item', 'bloodthirster', 'equipment-proc'), true);
    swain.controller.event(magic(4, 'ability', 'swain-ability', 'ability-direct'), true);
    swain.controller.event(event({ type: 'packetDamage', tick: 4, sourceId: 's', targetId: 't', damageType: 'magic' }), true);
    swain.controller.update(1);
    expect(swain.runtime.playVariant).not.toHaveBeenCalled();
    swain.controller.event(event({ type: 'cast', tick: 5, sourceId: 's', targetIds: [] }), true);
    swain.controller.update(.01);
    swain.controller.event(magic(6, 'item', 'morellonomicon', 'item-burn'), true);
    swain.controller.event(magic(6, 'attack', 'swain', 'attack-extra'), true);
    swain.controller.event(event({ type: 'packetDamage', tick: 6, sourceId: 's', targetId: 't', damageType: 'magic' }), true);
    swain.controller.update(1.3);
    expect(swain.runtime.playVariant.mock.calls.filter(c => c[1] === 'swain-pulse')).toHaveLength(0);
    expect(swain.runtime.stopGroup).toHaveBeenCalledWith('s:swain-ascension');
    const pulsed = fixture('swain');
    pulsed.controller.event(event({ type: 'cast', tick: 1, sourceId: 's', targetIds: [] }), true);
    pulsed.controller.event(magic(2, 'ability', 'swain-ability', 'ability-periodic'), true);
    // An ability drain keeps his ascension but draws no burst of its own (Fable 11-20: the burst is for a takedown's extension).
    pulsed.controller.update(.01);
    expect(pulsed.runtime.playVariant).toHaveBeenCalledWith('swain', 'swain-ascension', 's', [], 's:swain-ascension');
    expect(pulsed.runtime.playVariant.mock.calls.filter(c => c[1] === 'swain-pulse')).toHaveLength(0);
    const illaoi = fixture('illaoi');
    illaoi.controller.event(event({ type: 'cast', tick: 1, sourceId: 's', targetIds: ['s'] }), true);
    illaoi.controller.update(.01);
    illaoi.controller.event(magic(21, 'item', 'bloodthirster', 'equipment-proc', 'true'), true);
    expect(illaoi.runtime.playVariant.mock.calls.filter(c => c[1] === 'illaoi-drain')).toHaveLength(0);
    illaoi.controller.event(event({ type: 'statusChanged', tick: 61, targetId: 's', kind: 'damage-reduction', reason: 'expired' }), true);
    illaoi.controller.event(magic(61, 'item', 'bloodthirster', 'equipment-proc'), true);
    expect(illaoi.runtime.playVariant.mock.calls.filter(c => c[1] === 'illaoi-slam')).toHaveLength(0);
    illaoi.controller.event(magic(61, 'ability', 'illaoi-ability', 'ability-direct'), true);
    expect(illaoi.runtime.playVariant).toHaveBeenLastCalledWith('illaoi', 'illaoi-slam', 's', ['t'], undefined);
    const loris = fixture('loris');
    loris.shield(0, 'expired');
    loris.controller.event(magic(2, 'item', 'bloodthirster', 'equipment-proc'), true);
    expect(loris.runtime.playVariant.mock.calls.filter(c => c[1] === 'loris-retaliation')).toHaveLength(0);
    loris.controller.event(magic(2, 'ability', 'loris-ability', 'ability-direct'), true);
    expect(loris.runtime.playVariant).toHaveBeenCalledWith('loris', 'loris-retaliation', 's', ['t'], undefined);
    // The blast plays whether or not the shield ran out (it may break first), once per blast tick.
    const broken = fixture('loris');
    broken.controller.event(magic(80, 'ability', 'loris-ability', 'ability-direct'), true);
    broken.controller.event(magic(80, 'ability', 'loris-ability', 'ability-direct'), true);
    expect(broken.runtime.playVariant.mock.calls.filter(c => c[1] === 'loris-retaliation')).toHaveLength(1);
  });
  it('keeps a caught-up ascension and summon that are still running, and drops ones that already ended', async () => {
    const swain = fixture('swain');
    swain.controller.event(event({ type: 'cast', tick: 10, sourceId: 's', targetIds: [] }), false);
    swain.controller.event(event({ type: 'packetDamage', tick: 20, sourceId: 's', targetId: 't', damageType: 'magic', sourceKind: 'ability', definitionId: 'swain-ability', delivery: 'ability-direct' }), false);
    expect(swain.runtime.playVariant).not.toHaveBeenCalled();
    swain.controller.update(.01);
    expect(swain.runtime.playVariant).toHaveBeenCalledWith('swain', 'swain-ascension', 's', [], 's:swain-ascension');
    expect(swain.runtime.playVariant.mock.calls.filter(c => c[1] === 'swain-pulse')).toHaveLength(0);
    const expired = fixture('swain');
    expired.controller.event(event({ type: 'cast', tick: 1, sourceId: 's', targetIds: [] }), false);
    expired.controller.event(event({ type: 'death', unitId: 'other', tick: 80 }), false);
    expired.controller.update(.01);
    expect(expired.runtime.playVariant).not.toHaveBeenCalled();
    const source = unit('silco'), enemy = unit('enemy'), scene = new Scene();
    const load = async () => ({ scene: new Group(), animations: [], animationNames: {}, placeholder: false, release: vi.fn() });
    const runtime = { playVariant: vi.fn(() => true), stopGroup: vi.fn() };
    const find = (id: string) => id === 's' ? source : id === 't' ? enemy : undefined;
    const live = createBatch3Vfx(runtime as unknown as ReturnType<typeof createLtkRuntime>, scene, find, { load });
    live.event(event({ type: 'cast', tick: 1, sourceId: 's', targetIds: ['t'] }), false);
    expect(live.proxyCount).toBe(0);
    live.event(event({ type: 'death', unitId: 'other', tick: 20 }), false);
    expect(live.proxyCount).toBe(4);
    live.update(1); expect(live.proxyCount).toBe(4);
    const gone = createBatch3Vfx(runtime as unknown as ReturnType<typeof createLtkRuntime>, new Scene(), find, { load });
    gone.event(event({ type: 'cast', tick: 1, sourceId: 's', targetIds: ['t'] }), false);
    gone.event(event({ type: 'death', unitId: 'other', tick: 300 }), false);
    gone.update(.01); expect(gone.proxyCount).toBe(0);
    source.definitionId = 'elise'; source.form = 'back';
    const spiders = createBatch3Vfx(runtime as unknown as ReturnType<typeof createLtkRuntime>, new Scene(), find, { load });
    spiders.event(event({ type: 'cast', tick: 1, sourceId: 's', targetIds: ['t'] }), false);
    spiders.event(event({ type: 'death', unitId: 'other', tick: 4 }), false);
    expect(spiders.proxyCount).toBe(1);
    const oldSpiders = createBatch3Vfx(runtime as unknown as ReturnType<typeof createLtkRuntime>, new Scene(), find, { load });
    oldSpiders.event(event({ type: 'cast', tick: 1, sourceId: 's', targetIds: ['t'] }), false);
    oldSpiders.event(event({ type: 'death', unitId: 'other', tick: 20 }), false);
    oldSpiders.update(.01); expect(oldSpiders.proxyCount).toBe(0);
  });
  it('lets Silco\'s monstrosities out when his jar hits, from his own timeline', () => {
    expect(SILCO_MINIONS_AFTER).toBe(silco.silco.find(cue => cue.system === '2276fa35')!.delay);
    expect(SILCO_MINIONS_AFTER).toBeGreaterThan(0);
  });
  it('does not spend a Silco proxy attack on equipment magic', async () => {
    const source = unit('silco'), scene = new Scene(), clip = new AnimationClip('hit', .2, []);
    const play = vi.spyOn(AnimationMixer.prototype, 'clipAction');
    try {
      const enemy = unit('enemy');
      const controller = createBatch3Vfx({ playVariant: vi.fn(() => true), stopGroup: vi.fn() } as unknown as ReturnType<typeof createLtkRuntime>, scene,
        id => id === 's' ? source : enemy, { load: async () => ({ scene: new Group(), animations: [clip], animationNames: { attack: 'hit', move: 'hit' }, placeholder: false, release: vi.fn() }) });
      controller.event(event({ type: 'cast', tick: 1, sourceId: 's', targetIds: ['t'] }), true);
      controller.update(SILCO_MINIONS_AFTER);
      await Promise.resolve(); await Promise.resolve(); controller.update(.01);
      const armed = play.mock.calls.length;
      expect(armed).toBeGreaterThan(0);
      controller.event(event({ type: 'packetDamage', tick: 30, sourceId: 's', targetId: 't', damageType: 'magic', sourceKind: 'item', definitionId: 'bloodthirster', delivery: 'equipment-proc' }), true);
      expect(play.mock.calls.length).toBe(armed);
      controller.event(event({ type: 'packetDamage', tick: 40, sourceId: 's', targetId: 't', damageType: 'magic', sourceKind: 'ability', definitionId: 'silco-ability', delivery: 'ability-direct' }), true);
      expect(play.mock.calls.length).toBeGreaterThan(armed);
    } finally { play.mockRestore(); }
  });
});

it('keeps variant windup and living targets when one target is dead, a dead one\'s hit at its place, as play() does', async () => {
  const cues = [
    { system: 'start', event: 'cast-start' as const, delay: 0, duration: 1 },
    { system: 'hit', event: 'hit' as const, delay: 0, duration: 1 },
  ];
  const reader: VfxReader = { readJson: async url => url.endsWith('index.json') ? { version: 1, systems: { start: 'start.json', hit: 'hit.json', loop: 'loop.json', burst: 'burst.json' }, assets: { 'synthetic.tex': 't.png' },
    skills: { hero: cues, 'hero-hits': [cues[1]], 'hero-loop': [{ system: 'loop', event: 'cast-start', delay: 0, duration: 9 }], 'hero-burst': [{ system: 'burst', event: 'cast-start', delay: 0, duration: 1 }] } } : syntheticSystem(),
  readTexture: async () => new Texture() };
  const units = new Map<string, { root: Group; body: null; alive: boolean }>();
  for (const id of ['self', 'ally', 'enemy']) {
    const root = new Group(); root.position.set(0, 0, 0);
    units.set(id, { root, body: null, alive: true });
  }
  const scene = new Scene(), runtime = createLtkRuntime(createVfxLibrary('/', reader), scene, id => units.get(id));
  await runtime.warm('hero');
  // Fable 11-13: a dead target's hit plays at its place (before, the variant dropped it and play() refused the whole action).
  units.get('ally')!.alive = false;
  expect(runtime.playVariant('hero', 'hero', 'self', ['self', 'ally', 'enemy'])).toBe(true);
  expect(runtime.queued).toBe(4);
  runtime.update(.01, new Camera());
  expect(scene.children.map(child => child.userData.ltkSystem).sort()).toEqual(['hit', 'hit', 'hit', 'start']);
  runtime.clear();
  expect(runtime.play('hero', 'self', ['self', 'ally', 'enemy'])).toBe(true);
  expect(runtime.queued).toBe(4);
  runtime.clear();
  units.get('enemy')!.alive = false;
  expect(runtime.playVariant('hero', 'hero', 'self', ['ally', 'enemy'])).toBe(true);
  expect(runtime.queued).toBe(3);
  runtime.clear();
  expect(runtime.playVariant('hero', 'hero-hits', 'self', ['ally'])).toBe(true);
  expect(runtime.queued).toBe(1);
  runtime.clear();
  // A target whose unit is gone is still left out, and with no usable target the variant is refused.
  units.delete('ally');
  expect(runtime.playVariant('hero', 'hero-hits', 'self', ['ally'])).toBe(false);
  expect(runtime.queued).toBe(0);
  expect(runtime.playVariant('hero', 'hero-burst', 'self')).toBe(true);
  runtime.update(1.2, new Camera()); expect(runtime.active).toBe(0);
  expect(runtime.playVariant('hero', 'hero-loop', 'self', [], 'loop')).toBe(true);
  runtime.update(1, new Camera()); expect(runtime.active).toBe(1);
  runtime.clear();
  expect(runtime.playVariant('hero', 'hero-loop', 'self', [], 'loop')).toBe(true);
  runtime.update(9.1, new Camera()); expect(runtime.active).toBe(0);
  runtime.dispose();
});

// A new combat restarts the rule ticks from 0; the host clears the controller between combats (placeholder-renderer
// clearEffects). Facts of the second combat must play as in the first (11-20: Swain's ascension and pulses never showed
// after a castcmp warm pass, nor in any combat after the first).
describe('batch 3 in a second combat', () => {
  const abilityMagic = (tick: number) => event({ type: 'packetDamage', tick, sourceId: 's', targetId: 't', damageType: 'magic', sourceKind: 'ability', definitionId: 'swain-ability', delivery: 'ability-direct' });
  const fight = (controller: ReturnType<typeof createBatch3Vfx>) => {
    controller.event(event({ type: 'cast', tick: 100, sourceId: 's', targetIds: [] }), true); controller.update(.05);
    controller.event(abilityMagic(120), true); controller.update(.05);
  };
  it('plays Swain\'s ascension in the second combat as in the first', () => {
    const { controller, runtime } = fixture('swain');
    const played = () => runtime.playVariant.mock.calls.map(c => c[1]);
    fight(controller);
    expect(played()).toEqual(expect.arrayContaining(['swain-ascension']));
    controller.event(event({ type: 'death', unitId: 'other', tick: 600 }), true); controller.update(.05);
    controller.clear(); runtime.playVariant.mockClear();
    fight(controller);
    expect(played()).toEqual(expect.arrayContaining(['swain-ascension']));
  });
  it('shows Silco\'s and Elise\'s summons in the second combat as in the first', () => {
    const source = unit('silco'), enemy = { ...unit('enemy'), team: 'enemy' };
    const load = async () => ({ scene: new Group(), animations: [], animationNames: {}, placeholder: false, release: vi.fn() });
    const runtime = { playVariant: vi.fn(() => true), stopGroup: vi.fn() };
    const controller = createBatch3Vfx(runtime as unknown as ReturnType<typeof createLtkRuntime>, new Scene(), id => id === 's' ? source : id === 't' ? enemy : undefined, { load });
    // Silco's monstrosities come out when his jar hits (SILCO_MINIONS_AFTER); Elise's spiderlings on the cast.
    const cast = () => { controller.event(event({ type: 'cast', tick: 1, sourceId: 's', targetIds: ['t'] }), true);
      controller.update(source.definitionId === 'silco' ? SILCO_MINIONS_AFTER : .01); return controller.proxyCount; };
    expect(cast()).toBe(4);
    controller.event(event({ type: 'death', unitId: 'other', tick: 600 }), true); controller.update(.01);
    controller.clear(); expect(controller.proxyCount).toBe(0);
    expect(cast()).toBe(4);
    controller.clear(); source.definitionId = 'elise'; source.form = 'back';
    expect(cast()).toBe(1);
    controller.event(event({ type: 'death', unitId: 'other', tick: 600 }), true); controller.update(.01);
    controller.clear();
    expect(cast()).toBe(1);
  });
});

// Fable 11-20: the original shows no flash or ring between Swain's drains (frame by frame); his drains draw nothing of their
// own, only their numbers. His burst is for his ascension's extension by a takedown (a rule display event, coming from L2).
describe('Swain drains', () => {
  const magic = (tick: number, targetId: string) => event({ type: 'packetDamage', tick, sourceId: 's', targetId, damageType: 'magic', sourceKind: 'ability', definitionId: 'swain-ability', delivery: 'ability-direct' });
  it('four drains a second on two enemies draw no burst, and keep his ascension', () => {
    const { controller, runtime, units } = fixture('swain'); units.set('u', { ...unit('enemy'), team: 'enemy' });
    controller.event(event({ type: 'cast', tick: 100, sourceId: 's', targetIds: [] }), true); controller.update(.05);
    for (let i = 0; i < 8; i++) { controller.event(magic(105 + 5 * i, 't'), true); controller.event(magic(105 + 5 * i, 'u'), true); controller.update(.25); }
    expect(runtime.playVariant.mock.calls.filter(c => c[1] === 'swain-pulse')).toHaveLength(0);
    expect(runtime.stopGroup).not.toHaveBeenCalledWith('s:swain-ascension');
  });  it('a takedown that extends his ascension draws one burst on Swain himself; a replayed (old) one draws none', () => {
    const { controller, runtime } = fixture('swain');
    controller.event(event({ type: 'cast', tick: 100, sourceId: 's', targetIds: [] }), true); controller.update(.05);
    const extended = (tick: number) => event({ type: 'swainAscensionExtended', tick, unitId: 's', victimId: 't', beforeUntilTick: 260, untilTick: 300 });
    controller.event(extended(150), false);
    expect(runtime.playVariant.mock.calls.filter(c => c[1] === 'swain-pulse')).toHaveLength(0);
    controller.event(extended(151), true);
    expect(runtime.playVariant).toHaveBeenLastCalledWith('swain', 'swain-pulse', 's', ['s'], undefined);
    expect(runtime.playVariant.mock.calls.filter(c => c[1] === 'swain-pulse')).toHaveLength(1);
  });
});
