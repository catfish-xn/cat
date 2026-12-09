import { Camera, Group, Scene, Texture } from 'three';
import { VIKTOR_FIELD_3STAR_SECONDS, VIKTOR_FIELD_DELAY, VIKTOR_FIELD_OWN_SECONDS, VIKTOR_FIELD_SYSTEMS } from '../src/rendering/three-mode/vfx-ltk/cue-overrides';
import { controlFeed } from '../src/presentation/control-display';
import { ControlMotion } from '../src/rendering/three-mode/unit-control';
import { ViktorStorms } from '../src/rendering/three-mode/viktor-storm';
import { realUnits, runRealCombat } from '../dev/castcmp/real-combat';
import { describe, expect, it, vi } from 'vitest';
import type { DisplayCombatEvent } from '../src/presentation/combat-display';
import { toCombatViewEvents } from '../src/simulation/combat-replay-view';
import { createBatch2VfxBridge, batch2BoardPoint } from '../src/rendering/three-mode/vfx-ltk/batch2-bridge';
import { createVfxLibrary, parseIndex } from '../src/rendering/three-mode/vfx-ltk/loader';
import { createLtkRuntime, MIN_RESERVE } from '../src/rendering/three-mode/vfx-ltk/runtime';
import type { LtkPlayOptions } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { mapSkillTimeline } from '../src/rendering/three-mode/vfx-ltk/timeline';
import { readEmissionMesh } from '../src/rendering/three-mode/vfx-ltk/assets/emissionMesh';
import { Rng } from '../src/rendering/three-mode/vfx-ltk/engine/utils/Rng';
import { jayceSkills } from '../src/rendering/three-mode/vfx-ltk/champions/jayce';
import { SEVIKA_SLOT_SECONDS, SLOT_BONE, SLOT_LIFT, sevikaSkills, sevikaSlotSkills } from '../src/rendering/three-mode/vfx-ltk/champions/sevika';
import { G23_POLICY } from '../src/simulation/content/g2-3-policy';
import { viktorSkills } from '../src/rendering/three-mode/vfx-ltk/champions/viktor';
import { jinxSkills } from '../src/rendering/three-mode/vfx-ltk/champions/jinx';
import { melSkills } from '../src/rendering/three-mode/vfx-ltk/champions/mel';
import { warwickSkills } from '../src/rendering/three-mode/vfx-ltk/champions/warwick';
import { binaryFixture } from './vfx-ltk-binary-fixture';
import { constant, num, syntheticSystem } from './vfx-ltk-synthetic';

const profiles = { ...jayceSkills, ...sevikaSkills, ...viktorSkills, ...jinxSkills, ...melSkills, ...warwickSkills };
const board = { columns: 7, rows: 8, hexRadius: 34, origin: { x: 10, y: 20 } };
const point = batch2BoardPoint(board)!;
const cast = (sourceId: string, actionSeq = 1, tick = 0): Extract<DisplayCombatEvent,{type:'cast'}> => ({
  type: 'cast', eventSeq: 1, tick, sourceId, actionSeq, targetIds: ['target'], completed: true, actualManaSpent: 0, refundedMana: 0, completionCell: { col: 0, row: 0 },
});
/** Viktor's own storm packet. Equipment, rays and untagged magic must not use this shape. */
const stormDamage = (tick = 40): Extract<DisplayCombatEvent, { type: 'packetDamage' }> => ({
  type: 'packetDamage', eventSeq: tick + 1, tick, sourceId: 'v', targetId: 'target', damageType: 'magic',
  sourceKind: 'ability', definitionId: 'viktor-ability', delivery: 'ability-direct',
  hit: true, hpDamage: 100, absorbed: 0, critical: false, killingPacket: false,
});
function bridge(champion: string, form: 'front' | 'back' = 'front') {
  const play = vi.fn((_champion: string, _source: string, _targets: readonly string[], _action: 'cast' | 'attack', _context: LtkPlayOptions) => true);
  const host = { unit: (_id: string) => ({ definitionId: champion, form, alive: true, starLevel: 1 }), board: () => board, play };
  return { bridge: createBatch2VfxBridge(host), play };
}
describe('batch 2 exact display stages', () => {
  it('keeps every explicit profile within the existing twelve-cue gate and rejects a thirteenth', () => {
    const systems = Object.fromEntries(Object.values(profiles).flatMap(c => c.map(x => [x.system, 'system.json'])));
    // Per-champion indices have their own resource limits; this synthetic catalogue only needs cue validation.
    for (const [name,cues] of Object.entries(profiles)) {
      expect(cues.length).toBeLessThanOrEqual(12);
      const used = cues.map(c => c.system);
      expect(() => parseIndex({ version: 1, systems: Object.fromEntries(used.map(id => [id, systems[id]])), assets: {}, skills: { [name]: cues } })).not.toThrow();
    }
    expect(() => parseIndex({ version: 1, systems: { a: 'a.json' }, assets: {}, skills: { jinx: Array(13).fill({system:'a',event:'cast-start',delay:0,duration:1}) } })).toThrow('skill');
  });
  it('selects Jayce form and Forge recipients from the action slice, without choosing allies itself', () => {
    for (const form of ['front','back'] as const) {
      const { bridge: b, play } = bridge('jayce',form), c = cast('j');
      b.begin([c, {type:'statusChanged',eventSeq:2,tick:0,targetId:'ally',kind:'stat-buff',effectiveMagnitudeBps:1000,reason:'applied'}]);
      b.action('cast','j',['target'],c);
      expect(play.mock.calls[0]?.[4]).toMatchObject({skill:`jayce-${form}`});
      if (form === 'back') expect(play.mock.calls[1]).toMatchObject(['jayce','j:g23-forge',['ally'],'cast',{skill:'jayce-forge-back'}]);
      else expect(play).toHaveBeenCalledTimes(1);
    }
  });
  it.each(['flamethrower','punch','chomp'] as const)('selects Sevika %s from a later outcome in the batch, including animation branch', move => {
    const { bridge: b, play } = bridge('sevika'), c = cast('s',42);
    const outcome: DisplayCombatEvent = {type:'castOutcome',eventSeq:2,tick:0,unitId:'s',abilityKey:'sevika-ability',outcome:'none',subOutcomes:[],castVariant:{actionSeq:42,move,channelTicks:40,enhanced:false,heroAugmentIds:[]}};
    b.begin([c,outcome]); b.action('cast','s',['target'],c);
    expect(play.mock.calls[0]?.[4]).toMatchObject({skill:`sevika-${move}`});
    expect(play.mock.calls[0]?.[4].channelSeconds).toBe(move === 'flamethrower' ? 2 : undefined);
    expect(b.branch(c)).toBe(({flamethrower:'one',punch:'two',chomp:'three'} as Record<string,string>)[move]);
    // The High Roller slot machine rides over the cast with the rolled spell's reels (no mod layer for this outcome).
    expect(play.mock.calls.map(x=>x[4].skill)).toEqual([`sevika-${move}`,'sevika-slots',`sevika-slots-${move==='chomp'?'thrash':move}`]);
    // The spell lands when the slot machine stops (G23 slotTicks 25); the machine itself starts at the pull.
    expect(play.mock.calls.map(x=>x[4].delay)).toEqual([1.25,undefined,undefined]);
    expect(play.mock.calls[0]?.[4].cancelWithSource).toBe(true);
    expect(SEVIKA_SLOT_SECONDS).toBe(G23_POLICY.highRoller.slotTicks*.05);
    b.begin([c]); expect(b.action('cast','s',['target'],c)).toBe(false);
  });
  it('shows the rolled mod on the right reel and three of the spell on a Triple, from the mirrored twins', () => {
    expect(sevikaSlotSkills('punch','shield')).toEqual(['sevika-slots','sevika-slots-punch-pair','sevika-slots-shield']);
    expect(sevikaSlotSkills('chomp','coin')).toEqual(['sevika-slots','sevika-slots-thrash-pair','sevika-slots-coin']);
    expect(sevikaSlotSkills('flamethrower','rocket')).toEqual(['sevika-slots','sevika-slots-flamethrower-pair','sevika-slots-rocket']);
    expect(sevikaSlotSkills('flamethrower','blue-flamethrower')).toEqual(['sevika-slots','sevika-slots-flamethrower']);
    expect(sevikaSlotSkills('chomp','quadruple-chomp')).toEqual(['sevika-slots','sevika-slots-thrash']);
    expect(sevikaSlotSkills('jackpot','jackpot')).toEqual(['sevika-slots','sevika-slots-jackpot']);
    for (const [name, cues] of Object.entries(sevikaSkills).filter(([n]) => n.startsWith('sevika-slots-') && !n.endsWith('-pair')))
      // Each layer stands 167 units up on its own (EmitterPosition); borrowing the frame's 169-unit transform doubled it.
      // Over her bar, as the frame (11-25, vfx-ltk-sevika-slot-height.test.ts).
      expect(cues, name).toEqual([{ system: expect.any(String), event: 'cast-start', bone: SLOT_BONE, lift: SLOT_LIFT, delay: 0, duration: 2.3 }]);
    // Under a mod, the spell layer leaves its right reel to the mod's layer (11-09 e85a856a: the spell's icon showed round it).
    for (const spell of ['flamethrower','punch','thrash']) {
      const [pair] = sevikaSkills[`sevika-slots-${spell}-pair`], [whole] = sevikaSkills[`sevika-slots-${spell}`];
      expect(pair, spell).toEqual({ ...whole, hide: ['Alpha_Right_Slot','Alpha_Right_Slot2','Alpha_Right_Slot3','Add_Right_Slot'] });
    }
    expect(() => parseIndex({ version: 1, systems: { a: 'a.json' }, assets: {}, skills: { sevika: [{ system: 'a', event: 'cast-start', delay: 0, duration: 1, hide: [] }] } })).toThrow('timeline-cue');
    expect(() => parseIndex({ version: 1, systems: { a: 'a.json' }, assets: {}, skills: { sevika: [{ system: 'a', event: 'cast-start', delay: 0, duration: 1, hide: [3] }] } })).toThrow('timeline-cue');
    expect(() => parseIndex({ version: 1, systems: { a: 'a.json' }, assets: {}, skills: { sevika: sevikaSkills['sevika-slots-punch-pair'].map(c => ({ ...c, system: 'a' })) } })).not.toThrow();
    // The fnv1a of each _Mirrored path in map22.bin: the twin whose right reel shows on this board's right.
    const fnv = (text: string) => { let h = 0x811c9dc5; for (const b of new TextEncoder().encode(text.toLowerCase())) h = Math.imul(h ^ b, 0x01000193); return (h >>> 0).toString(16).padStart(8, '0'); };
    const path = 'Maps/Shipping/Map22/Particles/set13/TFT13_Lieutenant_Base_Slots';
    expect(sevikaSkills['sevika-slots'][0].system).toBe(fnv(`${path}_Mirrored`));
    for (const [layer, child] of [['flamethrower','Flamethrower'],['punch','Punch'],['thrash','Thrash'],['rocket','Rocket_Overlay'],['shield','Shield_Overlay'],['coin','Coin_Overlay'],['jackpot','Jackpot']])
      expect(sevikaSkills[`sevika-slots-${layer}`][0].system, layer).toBe(fnv(`${path}_${child}_Child_Mirrored`));
  });
  it('plays jackpot alone for its own cast outcome and keeps it out of other branches', () => {
    const { bridge: b, play } = bridge('sevika'), c = cast('s');
    b.begin([c,{type:'castOutcome',eventSeq:2,tick:0,unitId:'s',abilityKey:'sevika-ability',outcome:'jackpot',subOutcomes:[],castVariant:{actionSeq:1,move:'jackpot',channelTicks:0,enhanced:true,heroAugmentIds:[]}}]);
    b.action('cast','s',['target'],c);
    // 14.24b Jackpot is its own coin spell: no punch/flame/chomp underneath it.
    expect(play.mock.calls.map(x=>x[4].skill)).toEqual(['sevika-jackpot','sevika-slots','sevika-slots-jackpot']); expect(b.branch(c)).toBe('four');
  });
  it('maps Jinx W/E/R and central R without making the first enemy its landing point', () => {
    const of = (branch: string, cues = jinxSkills.jinx) => cues.filter(c => c.branch === undefined || c.branch === branch);
    const w = mapSkillTimeline(of('zap', jinxSkills.jinx.filter(c=>!c.action)),'j',['a','b','c'],point);
    expect(w.spawns.some(c=>c.system==='40140250')).toBe(true);
    const e = mapSkillTimeline(of('chompers'),'j',['a','b','c','d'],point);
    expect(e.spawns.filter(c=>c.system==='9bd80364').map(c=>c.targetId)).toEqual(['a','b','c']);
    // 11-21: the rocket's flight and explosion play from the rules' launch and landing (their own branches, batch2-bridge.ts).
    const rocketCues = [...jinxSkills['jinx-rocket-flash']!, ...jinxSkills['jinx-rocket-flight']!, ...jinxSkills['jinx-rocket-boom']!];
    const r = mapSkillTimeline(rocketCues,'j',['a','b'],point);
    expect(r.spawns.filter(c=>c.location==='board')).toHaveLength(2);
    expect(r.spawns.find(c=>c.system==='809da1b1')).toMatchObject({point});
    expect(r.spawns.find(c=>c.system==='809da1b1')?.targetId).toBeUndefined();
    expect(mapSkillTimeline(rocketCues,'j',['a']).unsupported.map(c=>c.reason)).toContain('missing-point');
  });
  it('distinguishes Mel normal/third cast, throttles energy only within the same tick, and keeps confirmed save independent of a living caster', () => {
    const {bridge:b,play}=bridge('mel');
    // The third cast is the rule's own branch on the cast event (combat-six-cost.ts), never a count kept here.
    const melCast=(i:number,branch?:string)=>({type:'cast',tick:i,eventSeq:i,sourceId:'m',actionSeq:i,completed:true,actualManaSpent:0,refundedMana:0,targetIds:['target'],
      completionCell:{col:0,row:0},castIndex:i+1,...(branch?{branch:{castIndex:i+1,branch}}:{})}) as never;
    for (let i=0;i<4;i++) b.action('cast','m',['target'],melCast(i,i%3===2?'third':'normal'));
    b.action('cast','m',['target'],melCast(2));
    expect(play.mock.calls.map(c=>c[4].skill)).toEqual(['mel','mel','mel-third','mel','mel']);
    play.mockClear();
    // Her energy gain plays nothing (its stack visual is held off as a known difference, Fable 11-21).
    for (const tick of [1,1,2]) b.event({type:'melEnergyChanged',eventSeq:1,tick,unitId:'m',before:0,after:10},true);
    expect(play).not.toHaveBeenCalled(); b.save('battle'); expect(play.mock.calls[0]?.[4]).toMatchObject({skill:'mel-save',board:point});
    b.clear(); b.event({type:'melEnergyChanged',eventSeq:1,tick:2,unitId:'m',before:0,after:10},true); expect(play).toHaveBeenCalledTimes(1);
  });
  it('uses a Warwick self buff at cast and a snapshotted victim only after a devoured receipt', () => {
    expect(mapSkillTimeline(warwickSkills.warwick.filter(c=>!c.action),'w',['w']).unsupported).toEqual([]);
    const {bridge:b,play}=bridge('warwick');
    b.event({type:'devoured',eventSeq:2,tick:1,unitId:'w',targetId:'dead'},false); expect(play).not.toHaveBeenCalled();
    b.event({type:'devoured',eventSeq:2,tick:1,unitId:'w',targetId:'dead'},true);
    expect(play.mock.calls[0]?.[4]).toMatchObject({skill:'warwick-devour',snapshotTargets:true});
  });
  it('starts Viktor full-board slam from the later ability packet and does not mistake an attack tick for it', () => {
    const {bridge:b,play}=bridge('viktor'), c=cast('v');
    b.begin([c]);b.event(c,true);b.action('cast','v',['target'],c);play.mockClear();
    const damage = stormDamage();
    b.begin([{type:'attack',eventSeq:1,tick:40,attackerId:'v',targetId:'target'},damage]);b.event(damage,true);expect(play).not.toHaveBeenCalled();
    b.begin([{...damage,tick:60}]);b.event({...damage,tick:60},true);
    expect(play.mock.calls[0]?.[4]).toMatchObject({skill:'viktor-slam',board:point});
    b.event({...damage,tick:61},true);expect(play).toHaveBeenCalledTimes(1);
  });
  it('does not consume Viktor pending storm on true burn, physical damage, another source or an unrelated target', () => {
    const { bridge: b, play } = bridge('viktor'), c = cast('v');
    b.begin([c]); b.event(c, true);
    // The cast itself draws nothing on the board: the renderer calls viktorField VIKTOR_FIELD_DELAY after it, on the board.
    expect(play).not.toHaveBeenCalled();
    b.viktorField('v', 1);
    expect(play.mock.calls.map(call => [call[4].skill, call[4].boardOnly])).toEqual([['viktor-field', true]]); play.mockClear();
    const damage = stormDamage();
    const unrelated: DisplayCombatEvent[] = [
      { ...damage, tick: 1, damageType: 'true' },
      { ...damage, tick: 2, damageType: 'physical' },
      { ...damage, tick: 3, sourceId: 'other' },
      { ...damage, tick: 4, targetId: 'not-in-cast' },
    ];
    b.begin(unrelated);
    for (const event of unrelated) b.event(event, true);
    expect(play).not.toHaveBeenCalled();
    b.begin([damage]); b.event(damage, true);
    expect(play).toHaveBeenCalledTimes(1);
    expect(play.mock.calls[0]?.[4].skill).toBe('viktor-slam');
    b.event({ ...damage, targetId: 'target', tick: 41 }, true);
    expect(play).toHaveBeenCalledTimes(1);
  });
  it('observes old casts without action playback and consumes old landings without replaying them later', () => {
    const { bridge: b, play } = bridge('viktor'), c = cast('v'), damage = stormDamage();
    b.begin([c, damage]); b.event(c, false); b.event(damage, true);
    expect(play.mock.calls.map(call => call[4].skill)).toEqual(['viktor-slam']);
    play.mockClear(); b.clear();
    b.begin([c]); b.event(c, false);
    b.begin([damage]); b.event(damage, false);
    b.begin([{ ...damage, tick: 80 }]); b.event({ ...damage, tick: 80 }, true);
    expect(play).not.toHaveBeenCalled();
    b.begin([cast('v', 2, 81)]); b.event(cast('v', 2, 81), false);
    b.begin([stormDamage(121)]); b.event(stormDamage(121), true);
    expect(play).toHaveBeenCalledTimes(1);
  });
  it('ignores Deathfire magic, death-ray magic and untagged magic, then plays the ability packet once', () => {
    const { bridge: b, play } = bridge('viktor'), c = cast('v', 1, 241);
    b.begin([c]); b.event(c, true); play.mockClear(); // its storm field
    const earlier: DisplayCombatEvent[] = [
      { ...stormDamage(250), delivery: 'basic-attack' },
      { ...stormDamage(260), sourceKind: 'item', definitionId: 'TFT9_Item_OrnnDeathfireGrasp', delivery: 'equipment-proc' },
      { type: 'packetDamage', eventSeq: 9, tick: 270, sourceId: 'v', targetId: 'target', damageType: 'magic', hit: true, hpDamage: 40, absorbed: 0, critical: false, killingPacket: false },
    ];
    for (const event of earlier) { b.begin([event]); b.event(event, true); }
    expect(play).not.toHaveBeenCalled();
    b.begin([stormDamage(281)]); b.event(stormDamage(281), true);
    expect(play).toHaveBeenCalledTimes(1);
    expect(play.mock.calls[0]?.[4].skill).toBe('viktor-slam');
    b.begin([stormDamage(282)]); b.event(stormDamage(282), true);
    expect(play).toHaveBeenCalledTimes(1);
  });
  it('still requests surviving target hits when Viktor is dead or already gone', () => {
    const units = new Map<string, { definitionId: string; form: 'front'; alive: boolean; starLevel: number }>([
      ['v', { definitionId: 'viktor', form: 'front', alive: true, starLevel: 3 }],
      ['target', { definitionId: 'dummy', form: 'front', alive: true, starLevel: 1 }],
    ]);
    const play = vi.fn((_champion: string, _source: string, _targets: readonly string[], _action: 'cast' | 'attack', _context: LtkPlayOptions) => true);
    const b = createBatch2VfxBridge({ unit: id => units.get(id), board: () => board, play });
    const c = { ...cast('v', 1, 241), targetIds: ['target'] };
    b.begin([c]); b.event(c, false);
    units.get('v')!.alive = false;
    b.begin([stormDamage(281)]); b.event(stormDamage(281), true);
    expect(play.mock.calls[0]).toMatchObject(['viktor', 'v', ['target'], 'cast', { skill: 'viktor-slam-3star', boardOnly: false }]);
    play.mockClear(); b.clear();
    units.set('v', { definitionId: 'viktor', form: 'front', alive: true, starLevel: 3 });
    b.begin([c]); b.event(c, false);
    units.delete('v');
    b.begin([stormDamage(281)]); b.event(stormDamage(281), true);
    expect(play.mock.calls[0]?.[2]).toEqual(['target']);
    expect(play.mock.calls[0]?.[4]).toMatchObject({ skill: 'viktor-slam-3star', boardOnly: false });
  });
  it('projects ability-versus-item packet tags and leaves the rest of the source off the view', () => {
    const event = { domain: 'combat', combatId: 'c', eventSeq: 8, tick: 281, type: 'packetDamage' as const, outcome: {
      context: { source: { ownerId: 'v', sourceKind: 'ability' as const, definitionId: 'viktor-ability', instanceId: 'secret-instance', effectIndex: 4, parentItemInstanceId: null },
        targetId: 'target', damageType: 'magic' as const, delivery: 'ability-direct' as const, packetId: 'SECRET', permissions: ['do-not-send'],
        actionSeq: 1, rootActionSeq: 1, parentPacketId: null, triggeringCastActionSeq: 1, packetOrdinal: 2, equipmentDepth: 0 as const, redirected: false, area: true, critEligibility: 'never' as const },
      hit: true, hpDamage: 10, absorbed: 1, critical: false, killingPacket: false, raw: 10, prevented: 0, mitigated: 0, overkill: 0 } };
    const [view] = toCombatViewEvents([event as never]);
    expect(view).toEqual({ type: 'packetDamage', tick: 281, eventSeq: 8, sourceId: 'v', targetId: 'target', damageType: 'magic',
      sourceKind: 'ability', definitionId: 'viktor-ability', delivery: 'ability-direct', hit: true, hpDamage: 10, absorbed: 1, critical: false, killingPacket: false });
    expect(JSON.stringify(view)).not.toMatch(/SECRET|do-not-send|secret-instance|parentItem/);
  });
  it('does not register future casts before earlier damage and clears pending storms between battles', () => {
    const { bridge: b, play } = bridge('viktor'), c = cast('v'), damage = stormDamage();
    b.begin([damage, c]); b.event(damage, true); expect(play).not.toHaveBeenCalled();
    b.event(c, false); b.clear();
    b.begin([damage]); b.event(damage, true); expect(play).not.toHaveBeenCalled();
  });
});

describe('batch 2 runtime boundaries', () => {
  it.each([1, 3])('plays Viktor %i-star field after his cast and his storm\'s end strike on the surviving receipt targets', async starLevel => {
    const skills = viktorSkills, systems = Object.fromEntries(Object.values(skills).flatMap(c => c.map(x => [x.system, 'a.json'])));
    const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json')
      ? { version: 1, systems, assets: { 'synthetic.tex': 'a.png' }, skills } : syntheticSystem(), readTexture: async () => new Texture() });
    const unit = (alive: boolean, disposed = false) => ({ root: new Group(), body: null, alive, disposed, definitionId: 'viktor', form: 'front' as const, starLevel });
    const units = new Map([['v', unit(true)], ['dead', unit(false)], ['target', unit(true)], ['disposed', unit(true, true)]]);
    const scene = new Scene(), runtime = createLtkRuntime(library, scene, id => units.get(id));
    const play = vi.fn(runtime.play), b = createBatch2VfxBridge({ unit: id => units.get(id), board: () => board, play });
    const c = { ...cast('v'), targetIds: ['dead', 'target', 'missing', 'disposed'] };
    const skill = starLevel >= 3 ? 'viktor-slam-3star' : 'viktor-slam';
    const boardSystem = starLevel >= 3 ? 'efdd9461' : 'c4ef93f3';
    await runtime.warm('viktor');
    // A direct play keeps its usable targets, the dead one's hit at its place, and leaves out the missing and disposed ones
    // (Fable 11-13; before, it was refused whole). The bridge still sends only the survivors.
    expect(runtime.play('viktor', 'v', c.targetIds, 'cast', { skill, board: point })).toBe(true);
    expect(runtime.queued).toBe(2); runtime.clear();
    // 12-01: the board field (the star's own system) goes up when the renderer calls viktorField, VIKTOR_FIELD_DELAY after his
    // cast; the cast itself draws nothing on the board and the storm's end only strikes.
    b.begin([c]); b.event(c, true);
    expect(play).not.toHaveBeenCalled();
    b.viktorField('v', starLevel);
    expect(play.mock.calls[0]?.[4]).toMatchObject({ skill: starLevel >= 3 ? 'viktor-field-3star' : 'viktor-field', boardOnly: true });
    expect(play.mock.results[0]?.value).toBe(true);
    runtime.update(.05, new Camera()); expect(scene.children.map(child => child.userData.ltkSystem)).toEqual([boardSystem]);
    runtime.clear(); play.mockClear();
    b.begin([stormDamage()]); b.event(stormDamage(), true);
    expect(play.mock.calls[0]?.[2]).toEqual(['target']);
    expect(play.mock.results[0]?.value).toBe(true); expect(runtime.queued).toBe(1);
    runtime.update(.01, new Camera());
    expect(scene.children.map(child => child.userData.ltkSystem)).toEqual(['607d7b6b']);
    runtime.clear(); units.get('target')!.alive = false; play.mockClear();
    b.begin([c]); b.event(c, false);
    b.begin([stormDamage()]); b.event(stormDamage(), true);
    expect(play.mock.calls[0]?.[2]).toEqual([]);
    expect(play.mock.calls[0]?.[4]).toMatchObject({ skill, boardOnly: true });
    expect(runtime.queued).toBe(0);
    runtime.dispose(); expect(runtime.active).toBe(0); expect(runtime.queued).toBe(0);
  });
  it('keeps Viktor\'s 3-star field up through his long storm and takes it off when the storm ends', async () => {
    const skills = viktorSkills, systems = Object.fromEntries(Object.values(skills).flatMap(c => c.map(x => [x.system, 'a.json'])));
    // A field whose own layers outlive the storm (like the 3-star asset's).
    const long = syntheticSystem({ particleLifetime: constant(num(40)), lifetime: num(40), rate: constant(num(1)) });
    const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json')
      ? { version: 1, systems, assets: { 'synthetic.tex': 'a.png' }, skills } : long, readTexture: async () => new Texture() });
    const unit = () => ({ root: new Group(), body: null, alive: true, disposed: false, definitionId: 'viktor', form: 'front' as const, starLevel: 3 as const });
    const units = new Map([['v', unit()], ['target', unit()]]);
    const scene = new Scene(), runtime = createLtkRuntime(library, scene, id => units.get(id));
    const stops: string[][] = [];
    const b = createBatch2VfxBridge({ unit: id => units.get(id), board: () => board, play: runtime.play,
      stopSystems: (source, ids) => { stops.push([...ids]); runtime.stopSystems(source, ids); } });
    await runtime.warm('viktor');
    const c = { ...cast('v'), targetIds: ['target'] }, field = () => scene.children.some(child => child.userData.ltkSystem === 'efdd9461');
    b.begin([c]); b.event(c, true);
    b.viktorField('v', 3, 29.6);
    runtime.update(.05, new Camera()); expect(field()).toBe(true);
    for (let second = 0; second < 25; second++) runtime.update(1, new Camera());
    expect(field()).toBe(true); // 25 s into his 3-star storm, still there
    b.begin([stormDamage(600)]); b.event(stormDamage(600), true);
    expect(stops).toEqual([['12ac9712', 'efdd9461']]);
    runtime.update(.3, new Camera()); runtime.update(.3, new Camera()); expect(field()).toBe(false); // off within the stop's half second
    // Every enemy fell before the storm's end, so no strike comes: the renderer takes the field off at the end its knock-ups gave.
    runtime.clear(); b.clear(); stops.length = 0;
    b.begin([c]); b.event(c, true);
    b.viktorField('v', 3, 29.6);
    runtime.update(.05, new Camera()); expect(field()).toBe(true);
    for (let second = 0; second < 28; second++) runtime.update(1, new Camera());
    expect(field()).toBe(true); // ~29 s after it went up
    b.endViktorField('v');
    expect(stops).toEqual([[...VIKTOR_FIELD_SYSTEMS]]);
    runtime.update(.3, new Camera()); runtime.update(.3, new Camera()); expect(field()).toBe(false);
    // No end read and no strike: its fallback ceiling ends it.
    runtime.clear(); b.clear();
    b.begin([c]); b.event(c, true);
    b.viktorField('v', 3);
    runtime.update(.05, new Camera()); expect(field()).toBe(true);
    for (let second = 0; second < Math.floor(VIKTOR_FIELD_3STAR_SECONDS) - 1; second++) runtime.update(1, new Camera());
    expect(field()).toBe(true);
    for (let i = 0; i < 22; i++) runtime.update(.1, new Camera());
    expect(field()).toBe(false); // past the ceiling
    runtime.dispose();
  });
  it('Viktor\'s field: about 1 s after his cast; held to the storm\'s end only when that outlasts its own length', () => {
    expect(VIKTOR_FIELD_DELAY).toBeGreaterThanOrEqual(0.9); expect(VIKTOR_FIELD_DELAY).toBeLessThanOrEqual(1.2);
    const { bridge: b, play } = bridge('viktor');
    b.viktorField('v', 1, VIKTOR_FIELD_OWN_SECONDS + 1);
    expect(play.mock.calls[0]?.[4]).toMatchObject({ skill: 'viktor-field', channelSeconds: VIKTOR_FIELD_OWN_SECONDS + 1 });
    // A storm ending before the field's own end leaves the field its own length...
    b.viktorField('v', 1, VIKTOR_FIELD_OWN_SECONDS - .5);
    expect(play.mock.calls[1]?.[4].channelSeconds).toBeUndefined();
    // ...and so does a storm whose end was never read.
    b.viktorField('v', 2);
    expect(play.mock.calls[2]?.[4].channelSeconds).toBeUndefined();
    // The 3-star field is never cut: it runs its own length and is taken off (endViktorField, the strike).
    b.viktorField('v', 3, 29.6);
    expect(play.mock.calls[3]?.[4]).toMatchObject({ skill: 'viktor-field-3star' }); expect(play.mock.calls[3]?.[4].channelSeconds).toBeUndefined();
  });
  it('reads the storm\'s end from the rules\' knock-ups: the field is held to the tick they settle it, per star', () => {
    for (const star of [1, 2, 3] as const) {
      // Enough tough enemies that even a 3-star Viktor reaches his cast, and a tank that keeps him alive until his storm forms.
      const units = realUnits({ unit: 'viktor', star, form: null, foe: 'drmundo', dist: 4, nfoes: 4, foestar: 3, ally: 'amumu', allystar: 3, allyCell: { row: 3, col: 2 } } as never);
      const storms = new ViktorStorms(), motions = new Map<string, ControlMotion>();
      let castTick: number | undefined, due: number | undefined, taken: ReturnType<ViktorStorms['take']> | undefined, flown = 0;
      runRealCombat(units, 40, (state, shown) => {
        const now = state.tick / 20, me = state.units.find((u: any) => u.id === 'me');
        const cast = (shown as any[]).find(e => e.type === 'cast' && e.sourceId === 'me');
        if (castTick === undefined && cast) { castTick = state.tick; due = me.sixCost.storm.due; storms.cast('me', star, cast.targetIds, now); }
        for (const unit of state.units) {
          const motion = motions.get(unit.id) ?? new ControlMotion(); motions.set(unit.id, motion);
          const feed = controlFeed(state, unit, state.tick);
          motion.set(feed.control ?? null, feed.controlSeconds); motion.update(.05);
          if (motion.flightNow) flown++;
          storms.seen(unit.id, motion, now);
        }
        if (castTick !== undefined && taken === undefined && now >= castTick / 20 + VIKTOR_FIELD_DELAY - 1e-9) taken = storms.take('me', now);
      });
      expect(castTick, `${star} star cast`).toBeDefined(); expect(flown, `${star} star knock-ups`).toBeGreaterThan(0);
      // The field goes up VIKTOR_FIELD_DELAY after the cast and is held to the rules' settling tick, read from the knock-ups.
      const fieldAt = Math.ceil(castTick! + VIKTOR_FIELD_DELAY * 20 - 1e-9) / 20;
      expect(taken, `${star} star`).toEqual({ star, endsIn: expect.any(Number) });
      expect(taken!.endsIn!, `${star} star`).toBeCloseTo(due! / 20 - fieldAt, 1);
    }
  });
  it('the storm\'s end comes only from its own knock-ups, is kept once read, and is the latest of them', () => {
    const storms = new ViktorStorms();
    const flying = (at: number, left: number) => { const lowered: number[] = []; return { flightNow: { at, left }, shapeFlight: (shape: { peakShare: number }) => { lowered.push(shape.peakShare); }, lowered }; };
    const grounded = { flightNow: null, shapeFlight: () => { throw new Error('not in the air'); } };
    storms.cast('v', 2, ['a', 'b', 'c'], 10);
    const early = flying(.5, 3); storms.seen('a', early, 10.2); // in the air since before the cast: not this storm's
    expect(early.lowered).toEqual([]);
    const a = flying(.05, 3), b = flying(.05, 3.2), other = flying(.05, 9);
    storms.seen('a', a, 10.7); storms.seen('b', b, 10.7); storms.seen('x', other, 10.7); storms.seen('c', grounded, 10.7);
    expect(a.lowered.length).toBeGreaterThan(0); expect(other.lowered).toEqual([]);
    // 'b' dies in the air: its read end stays.
    storms.seen('b', grounded, 10.9);
    expect(storms.take('v', 11.05)).toEqual({ star: 2, endsIn: expect.closeTo(10.7 + 3.2 - 11.05, 9) });
    expect(storms.take('v', 11.05)).toBeNull();
    // Every enemy fell before the storm formed: nothing read, the field plays its own length.
    storms.cast('v', 1, ['a'], 20); storms.seen('a', grounded, 20.7);
    expect(storms.take('v', 21.05)).toEqual({ star: 1 });
  });
  it.each([[1, 2 - VIKTOR_FIELD_DELAY + .65], [2, 3 - VIKTOR_FIELD_DELAY + .65]])('Viktor %i-star field: there once played, kept past an early strike, off by its own end or the storm\'s', async (star, endsIn) => {
    const skills = viktorSkills, systems = Object.fromEntries(Object.values(skills).flatMap(c => c.map(x => [x.system, 'a.json'])));
    const long = syntheticSystem({ particleLifetime: constant(num(40)), lifetime: num(40), rate: constant(num(1)) });
    const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json')
      ? { version: 1, systems, assets: { 'synthetic.tex': 'a.png' }, skills } : long, readTexture: async () => new Texture() });
    const unit = () => ({ root: new Group(), body: null, alive: true, disposed: false, definitionId: 'viktor', form: 'front' as const, starLevel: star as 1 | 2 });
    const units = new Map([['v', unit()], ['target', unit()]]);
    const scene = new Scene(), runtime = createLtkRuntime(library, scene, id => units.get(id));
    const b = createBatch2VfxBridge({ unit: id => units.get(id), board: () => board, play: runtime.play, stopSystems: runtime.stopSystems });
    await runtime.warm('viktor');
    const c = { ...cast('v'), targetIds: ['target'] }, field = () => scene.children.some(child => child.userData.ltkSystem === 'c4ef93f3');
    b.begin([c]); b.event(c, true);
    runtime.update(.5, new Camera()); expect(field()).toBe(false); // the cast draws no field
    b.viktorField('v', star, endsIn);
    runtime.update(.05, new Camera()); expect(field()).toBe(true);
    runtime.update(endsIn - .05, new Camera()); // the storm's end
    const strikeTick = Math.round((.5 + VIKTOR_FIELD_DELAY - .5 + endsIn) * 20) + 40;
    b.begin([stormDamage(strikeTick)]); b.event(stormDamage(strikeTick), true);
    const end = Math.max(endsIn, VIKTOR_FIELD_OWN_SECONDS);
    if (endsIn + .3 < end) { runtime.update(.3, new Camera()); expect(field()).toBe(true); } // not taken off early
    for (let i = 0; i < 20; i++) runtime.update(.1, new Camera());
    expect(field()).toBe(false); // gone after its own end, or the storm's
    runtime.dispose();
  });
  it('holds Viktor\'s field to a storm that outlasts its own length, then takes it off', async () => {
    const skills = viktorSkills, systems = Object.fromEntries(Object.values(skills).flatMap(c => c.map(x => [x.system, 'a.json'])));
    const long = syntheticSystem({ particleLifetime: constant(num(40)), lifetime: num(40), rate: constant(num(1)) });
    const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json')
      ? { version: 1, systems, assets: { 'synthetic.tex': 'a.png' }, skills } : long, readTexture: async () => new Texture() });
    const units = new Map([['v', { root: new Group(), body: null, alive: true, disposed: false }]]);
    const scene = new Scene(), runtime = createLtkRuntime(library, scene, id => units.get(id) as never);
    await runtime.warm('viktor');
    const field = () => scene.children.some(child => child.userData.ltkSystem === 'c4ef93f3');
    const b = createBatch2VfxBridge({ unit: id => units.get(id) as never, board: () => board, play: runtime.play, stopSystems: runtime.stopSystems });
    // As the renderer plays it for a storm ending 2.75 s after the field went up (longer than the field's own end).
    expect(b.viktorField('v', 2, 2.75)).toBe(true);
    runtime.update(.05, new Camera()); expect(field()).toBe(true);
    runtime.update(2.6, new Camera()); expect(field()).toBe(true); // past its own end, the storm still on
    for (let i = 0; i < 10; i++) runtime.update(.1, new Camera());
    expect(field()).toBe(false); // the storm's end took it off, strike or none
    runtime.dispose();
  });
  it('drops a Sevika spell still waiting on the slot machine, target hits included, when she dies first', async () => {
    const skills = sevikaSkills, systems = Object.fromEntries(Object.values(skills).flatMap(c => c.map(x => [x.system, 'a.json'])));
    const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json')
      ? { version: 1, systems, assets: { 'synthetic.tex': 'a.png' }, skills } : syntheticSystem(), readTexture: async () => new Texture() });
    const unit = () => ({ root: new Group(), body: null, alive: true, definitionId: 'sevika', form: 'front' as const, starLevel: 1 as const });
    const units = new Map([['s', unit()], ['target', unit()]]);
    const runtime = createLtkRuntime(library, new Scene(), id => units.get(id));
    await runtime.warm('sevika');
    const hits = skills['sevika-chomp'].filter(c => c.event === 'hit').length;
    expect(hits).toBeGreaterThan(0);
    // Without the flag a delayed target hit outlives its caster (a projectile already on its way)...
    expect(runtime.play('sevika', 's', ['target'], 'cast', { skill: 'sevika-chomp', delay: 1.25 })).toBe(true);
    runtime.stopUnit('s'); expect(runtime.queued).toBe(hits);
    runtime.clear();
    // ...but Sevika's rolled spell is never delivered by the rules if she dies during the slot wait.
    expect(runtime.play('sevika', 's', ['target'], 'cast', { skill: 'sevika-chomp', delay: 1.25, cancelWithSource: true })).toBe(true);
    runtime.stopUnit('s'); expect(runtime.queued).toBe(0);
    runtime.dispose();
  });
  it('keeps Viktor\'s storm-end strikes after the caster dies, and still rejects a caster-bound cast', async () => {
    const skills = viktorSkills, systems = Object.fromEntries(Object.values(skills).flatMap(c => c.map(x => [x.system, 'a.json'])));
    const library = createVfxLibrary('/root/', { readJson: async url => url.endsWith('index.json')
      ? { version: 1, systems, assets: { 'synthetic.tex': 'a.png' }, skills } : syntheticSystem(), readTexture: async () => new Texture() });
    const unit = (alive: boolean) => ({ root: new Group(), body: null, alive, definitionId: 'viktor', form: 'front' as const, starLevel: 1 as const });
    const units = new Map([['v', unit(true)], ['target', unit(true)]]);
    const scene = new Scene(), runtime = createLtkRuntime(library, scene, id => units.get(id));
    await runtime.warm('viktor');
    expect(runtime.play('viktor', 'v', ['target'], 'cast', { skill: 'viktor', board: point })).toBe(true);
    runtime.clear();
    units.get('v')!.alive = false;
    expect(runtime.play('viktor', 'v', ['target'], 'cast', { skill: 'viktor', board: point })).toBe(false);
    expect(runtime.queued).toBe(0);
    const play = vi.fn(runtime.play), b = createBatch2VfxBridge({ unit: id => units.get(id), board: () => board, play });
    const c = { ...cast('v', 1, 241), targetIds: ['target'] };
    b.begin([c]); b.event(c, false);
    b.begin([stormDamage(281)]); b.event(stormDamage(281), true);
    expect(play.mock.calls[0]?.[2]).toEqual(['target']);
    expect(play.mock.calls[0]?.[4]).toMatchObject({ skill: 'viktor-slam', boardOnly: false });
    expect(play.mock.results[0]?.value).toBe(true); expect(runtime.queued).toBe(1);
    runtime.stopUnit('v'); expect(runtime.queued).toBe(1);
    runtime.update(.01, new Camera());
    expect(scene.children.map(child => child.userData.ltkSystem)).toEqual(['607d7b6b']);
    runtime.dispose(); expect(runtime.active).toBe(0); expect(runtime.queued).toBe(0);
  });
  it('keeps original-space mesh births on the triangle, samples deterministically and rejects skin/invalid indices', () => {
    const bytes=binaryFixture('mesh',false), sampler=readEmissionMesh(bytes), a=new Rng(5), b=new Rng(5);
    const out=()=>({position:new Float32Array(3),normal:new Float32Array(3)});
    for(let i=0;i<100;i++) {const x=out(),y=out();sampler.sample(0,a,x);sampler.sample(0,b,y);expect(x).toEqual(y);
      expect([...x.position].every(n=>n>=0&&n<=1)).toBe(true);expect([...x.position].reduce((s,n)=>s+n,0)).toBeCloseTo(1);
      expect(Math.hypot(...x.normal)).toBeCloseTo(1);}
    expect(()=>readEmissionMesh(binaryFixture('mesh',true))).toThrow('static-triangles');
    const broken=bytes.slice(0);new DataView(broken).setUint32(24+36+24,100,true);
    expect(()=>readEmissionMesh(broken)).toThrow('index');
  });
  it('requires a binary mesh and supplies a real sampler to the unchanged simulation', async () => {
    const index={version:1,systems:{a:'a.json'},assets:{'synthetic.tex':'a.png','birth.scb':'a.ltkg'},skills:{viktor:[{system:'a',event:'cast-start',delay:0,duration:1}]}};
    const doc=syntheticSystem({emissionMeshName:{type:'asset',path:'birth.scb',asset:null}});
    const reader={readJson:async(url:string)=>url.endsWith('index.json')?index:doc,readTexture:async()=>new Texture()};
    const missing=createVfxLibrary('/root/',reader);await expect(missing.load('a')).rejects.toThrow('emission-mesh-binary-reader');missing.dispose();
    const library=createVfxLibrary('/root/',{...reader,readBinary:async()=>binaryFixture('mesh',false)});
    const prepared=await library.load('a');expect(prepared.surfaces?.get('')?.get(0)?.mesh).toBeDefined();library.dispose();
  });
  it('allows a board-only save without a caster; snapshots an already dead victim, with or without the snapshot option', async () => {
    const skills={mel:melSkills['mel-save'],'mel-save':melSkills['mel-save'],warwick:warwickSkills['warwick-devour'],'warwick-devour':warwickSkills['warwick-devour']};
    const systems=Object.fromEntries(Object.values(skills).flatMap(c=>c.map(x=>[x.system,'a.json'])));
    const library=createVfxLibrary('/root/',{readJson:async url=>url.endsWith('index.json')?{version:1,systems,assets:{'synthetic.tex':'a.png'},skills}:syntheticSystem(),readTexture:async()=>new Texture()});
    const source={root:new Group(),body:null,alive:true},dead={root:new Group(),body:null,alive:false},scene=new Scene(),budget={live:0,max:1500};dead.root.position.set(7,0,9);
    const runtime=createLtkRuntime(library,scene,id=>id==='w'?source:id==='dead'?dead:undefined,{budget});
    await runtime.warm('mel');await runtime.warm('warwick');
    expect(runtime.play('mel','absent',[],'cast',{skill:'mel-save',board:point,persistAcrossPhase:true})).toBe(true);
    runtime.clear(true); // Settlement feedback survives the following preparation frame.
    runtime.update(.01,new Camera());expect(runtime.active).toBe(1);
    runtime.clear(true);expect(runtime.active).toBe(1);runtime.clear();expect(runtime.active).toBe(0);
    // Fable 11-13: a dead victim's place is kept without the option too (before, the plain cast was refused).
    expect(runtime.play('warwick','w',['dead'],'cast',{skill:'warwick-devour'})).toBe(true);runtime.clear();
    expect(runtime.play('warwick','w',['dead'],'cast',{skill:'warwick-devour',snapshotTargets:true})).toBe(true);
    runtime.stopUnit('dead'); // The next frame reports the victim dead as well.
    runtime.update(.01,new Camera());expect(runtime.active).toBe(2);expect(budget.live).toBe(2*MIN_RESERVE); // warm measured each synthetic system below the floor
    runtime.stopUnit('dead');runtime.update(.01,new Camera());expect(runtime.active).toBe(2);
    runtime.clear();expect(budget.live).toBe(0);expect(scene.children).toHaveLength(0);runtime.dispose();
  });
  it('does not let an unavailable different Jinx branch force a prepared branch to legacy', async () => {
    const cues=[{system:'a',branch:'zap',event:'cast-start',delay:0,duration:1},{system:'b',branch:'chompers',event:'cast-start',delay:0,duration:1}];
    const library=createVfxLibrary('/root/',{readJson:async url=>url.endsWith('index.json')?{version:1,systems:{a:'a.json',b:'missing.json'},assets:{'synthetic.tex':'a.png'},skills:{jinx:cues}}:url.endsWith('missing.json')?Promise.reject(Error('404')):syntheticSystem(),readTexture:async()=>new Texture()});
    const source={root:new Group(),body:null,alive:true},runtime=createLtkRuntime(library,new Scene(),()=>source);
    await runtime.warm('jinx');expect(runtime.play('jinx','j',[],'cast',{branch:'zap'})).toBe(true);expect(runtime.play('jinx','j',[],'cast',{branch:'chompers'})).toBe(false);runtime.dispose();
  });
});

// Fable 11-20: Warwick's frenzy claw strikes play on his attacks while his frenzy runs (the rules' bloodFrenzyChanged),
// taking turns (自定，非原版); outside it his attacks stay plain.
describe('Warwick frenzy strikes', () => {
  const frenzy = (active: boolean, tick: number) => ({ type: 'bloodFrenzyChanged', eventSeq: tick, tick, unitId: 'w', active, permanent: false }) as unknown as DisplayCombatEvent;
  it('plays his attacks plain, then alternate frenzy variants while his frenzy runs (caught up too), then plain again', () => {
    const { bridge: b, play } = bridge('warwick');
    const variants = () => play.mock.calls.map(c => c[4].variant ?? 'plain');
    b.action('attack', 'w', ['target']);
    b.event(frenzy(true, 10), false);
    for (let i = 0; i < 3; i++) b.action('attack', 'w', ['target']);
    b.action('cast', 'w', [], cast('w'));
    b.event(frenzy(false, 90), true);
    b.action('attack', 'w', ['target']);
    expect(variants()).toEqual(['plain', 'empowered', 'empowered-alt', 'empowered', 'plain', 'plain']);
    b.event(frenzy(true, 100), true); b.clear(); b.action('attack', 'w', ['target']);
    expect(variants().at(-1)).toBe('plain');
  });
  it('each frenzy variant keeps the swipe and hit, adds one strike, and stays within the twelve-cue gate', async () => {
    const { warwickSkills } = await import('../src/rendering/three-mode/vfx-ltk/champions/warwick');
    const list = warwickSkills.warwick!;
    const of = (variant?: string) => list.filter(c => c.action === 'attack' && c.variant === variant).map(c => c.system);
    expect(of()).toEqual(['6b46d17d', '9371a532']);
    expect(of('empowered')).toEqual(['6b46d17d', '9371a532', '0e816dad']);
    expect(of('empowered-alt')).toEqual(['6b46d17d', '9371a532', '5bc6c713']);
    expect(list.length).toBeLessThanOrEqual(12);
    expect(list.some(c => c.system === '60ed55cd')).toBe(false);
  });
});
