import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { AUGMENT_BATCH5_G4 } from '../src/simulation/content/augment-pool-batch5-g4';
import { augmentCandidates } from '../src/simulation/augment-offers';
import { createCombatWithEvents, stepCombat } from '../src/simulation/combat';
import { applyCombatStart } from '../src/simulation/combat-effects';
import { validateDynamicCombat } from '../src/simulation/g2-4b-gold-restore';
import { castB5Voidcaller, spawnB5Voidlings, type B5VoidcallerCounter, type B5VoidlingBirth } from '../src/simulation/augment-pool-batch5-g4';
import { b5VoidSwarmGiftPlan, b5VoidSwarmVamp, b5VoidSwarmTarget, b5PortalEffects, startB5VoidSwarm } from '../src/simulation/augment-pool-batch5-g4-swarm';
import { batch1GiftPlan } from '../src/simulation/augment-pool-grants';
import { hexDistance } from '../src/simulation/board';
import { p2Target } from '../src/simulation/s13-augments-p2-combat';
import type { CombatState } from '../src/simulation/combat-types';
import type { S13Unit } from '../src/simulation/combat-s13-state';
import type { MatchState } from '../src/simulation/match-types';
import { voidFixture } from './augment-pool-batch5-g4-helpers';
import { augmentPool, voidSwarmPortals, ROUNDS } from './fixtures/m5/oracle.g2.cjs';
import { rewardPlan } from './fixtures/m5/augment-rewards-oracle.cjs';
import { deployMatchUnit, startMatchCombat } from '../src/simulation/match';
import { restoreMatch, serializeMatch } from '../src/simulation/serialization';
import { accepted, emptyBoard, reachRound, resolveM5Choices } from './match-helpers';

function publicVoidSwarm() {
  // Real first-node draw; no scripted offers. D5 310-card pool: seed 53 offers wandering-trainer-ii,
  // dual-purpose, sorcerer-crown. First non-Trainer-Golem seed in 0..300 whose reachRound('2-1') offer
  // contains void-swarm is 57 (also inside the previous 0..100 bound).
  const open=reachRound('2-1',false,57);
  expect(open.pendingChoice!.offers).toContain('void-swarm');
  return resolveM5Choices(open,['void-swarm']);
}

it('B5-73 solo running combat preserves the exact pre-fix history order and save bytes', () => {
  let state=publicVoidSwarm();
  const hero=state.preparation.units.find(u=>u.team==='player')!;
  state=accepted(deployMatchUnit(state,hero.id,{kind:'board',cell:{col:3,row:4}}));
  const started=accepted(startMatchCombat(state));
  expect(started.phase).toBe('combat');
  expect(started.combat).toMatchObject({status:'running',tick:0});
  expect(started.augmentHistory!.facts.slice(state.augmentHistory!.facts.length)
    .map(f=>({kind:f.kind,sequence:f.sequence}))).toEqual([
      {kind:'combat-roster',sequence:3},{kind:'pvp-roster',sequence:4},{kind:'deaths',sequence:5},
    ]);
  // Hash of this same public command sequence after the D5 re-pin (seed 57). Computed from
  // serializeMatch of that route; not a content-identity or ur-i3 re-record.
  // v25 identity-only refresh and reverse-substitution proof: docs/V25_STARRY_PINS.md.
  // v26 identity-only refresh (ec1ce026, v26-neutrals-1424 epoch): the save bytes differ from the D5 pin
  // 14cc123e20bea6891bfefb28e78d78c8fbae55b9d2328d391acb837964cc00dc only in contentDigest
  // bbfbe0dd->9dc693dd and the frozen loot replayDigest 10ece6a9->a56b2c4a; history order and all other bytes unchanged.
  // v26 卯足全力内容变化 (2026-11-02): contentDigest 9dc693dd->ed366cad only; substituting it back gives the previous pin
  // a639ba227e42d92b3a4619f9f46e724af278f586426ef67971f128d26974f55a.
  // v26 选秀 8 件散件必出 (2026-11-02): contentDigest ed366cad->150d825d only (was 35a972ba…).
  // 塞维卡三连/头奖 (2026-11-09): contentDigest 150d825d->c7f0a2f3, loot replayDigest a56b2c4a->b53841c0 only;
  // substituting both back gives the previous pin 338bebf5….
  const save=serializeMatch(started);
  // 塞维卡老虎机转完再出手 (2026-11-09): contentDigest c7f0a2f3->f37c6970, loot b53841c0->9c98c8ef only (was a7947f17…).
  // 14.24b 七项英雄数值 (2026-11-12, b-patch-overrides.json): contentDigest f37c6970->db6dc9b6 only; loot replay unchanged
  // (was 6c5f207e…).
  // 回放格式 8→9 (2026-11-12, #628): contentDigest db6dc9b6->d94c78f1 only; loot replay unchanged.
  // 存档/回放格式 9→10 (2026-11-19, #739): contentDigest d94c78f1->cf212873 only; loot replay unchanged.
  // 技能落地结算批 (2026-11-20): contentDigest cf212873->2f642cc0 only; loot replay unchanged.
  // 死亡判定随机键 (2026-11-21): contentDigest 2f642cc0->6983672c only; loot replay unchanged.
  // 玛尔扎哈门线 v1 (2026-11-21): contentDigest 6983672c->57428247 only.
  // 黑默丁格火箭集火 v1 (2026-11-21): contentDigest 57428247->31713f8c only.
  // 斯维因吸取节奏 v2 (2026-11-21): contentDigest 31713f8c->b74b81b0 only.
  // 梅尔施法 v3 (2026-11-21): contentDigest b74b81b0->1ca19aae only.
  // 蔚奥莱连击 v1 (2026-11-21): contentDigest 1ca19aae->6130956b only.
  // 金克丝飞弹 v1 (2026-11-21): contentDigest 6130956b->946379e4 only.
  // 蔚砸地时刻 v2 (2026-11-21): contentDigest 946379e4->36e7e2c1 only.
  // 梅尔连发 v1 (2026-11-21): contentDigest 36e7e2c1->57ffb53e only.
  // 杰斯水晶连锁 v1 (2026-11-21): contentDigest 57ffb53e->33d330e9 only.
  // 远程普攻前摇 v1 (2026-11-21): contentDigest 33d330e9->d6493c11 only.
  // 蔚奥莱连击 v2 (2026-11-24): contentDigest d6493c11->8bb37864 only.
  // 塞薇卡重拳 v1 (2026-11-24): contentDigest 8bb37864->64c5e278 only.
  // 卡西奥佩娅主弹 v1 (2026-11-24): contentDigest 64c5e278->eb067864 only.
  // 斯特卜治疗 v1 (2026-11-24): contentDigest eb067864->85411c71 only.
  // 金克丝大火箭镜像 v1 (2026-11-25): contentDigest 85411c71->190a62ea only.
  // 史密奇击杀后再跳 v2 与刀间隔 v1 (2026-11-25): contentDigest 190a62ea->8ba38fcc only.
  // 图奇试验品比例 v1 (2026-11-28): contentDigest 8ba38fcc->02b6424a only.
  // 金克丝大火箭落地拍数 v2 (2026-12-01): contentDigest 02b6424a->c5c7e7d4 only.
  // 卡蜜尔踢中时刻 v1 (2026-12-01): contentDigest c5c7e7d4->260eba41 only.
  // Heimerdinger rocket timing (2026-12-01): contentDigest 260eba41->758165f7 only.
  // Jayce thrown crystals (2026-12-01): contentDigest 758165f7->1a9f76b3 only.
  // Swain crows land (2026-12-01): contentDigest 1a9f76b3->2bbe3f6b only.
  // Viktor storm and Sevika flame (2026-12-01): contentDigest 2bbe3f6b->0d91e0c5 only.
  // Card rules 1201 (2026-12-01): contentDigest 0d91e0c5->cfffc77d only.
  // Jayce crystals past the third together (2026-12-08): contentDigest cfffc77d->aec833e6 only.
  // Sett either side (2026-12-09): contentDigest aec833e6->02645892 only.
  // Silco jar and Caitlyn bombs landing (2026-12-09): contentDigest 02645892->47049bed only.
  // Junker King display events (2026-12-09): contentDigest 47049bed->139e2d63 only.
  const back=save.split('139e2d63').join('47049bed').split('47049bed').join('02645892').split('02645892').join('aec833e6').split('aec833e6').join('cfffc77d').split('cfffc77d').join('0d91e0c5').split('0d91e0c5').join('2bbe3f6b').split('2bbe3f6b').join('1a9f76b3').split('1a9f76b3').join('758165f7').split('758165f7').join('260eba41').split('260eba41').join('c5c7e7d4').split('c5c7e7d4').join('02b6424a').split('02b6424a').join('8ba38fcc').split('8ba38fcc').join('190a62ea').split('190a62ea').join('85411c71').split('85411c71').join('eb067864').split('eb067864').join('64c5e278').split('64c5e278').join('8bb37864').split('8bb37864').join('d6493c11').split('d6493c11').join('33d330e9').split('33d330e9').join('57ffb53e').split('57ffb53e').join('36e7e2c1').split('36e7e2c1').join('946379e4').split('946379e4').join('6130956b').split('6130956b').join('1ca19aae').split('1ca19aae').join('b74b81b0').split('b74b81b0').join('31713f8c').split('31713f8c').join('57428247').split('57428247').join('6983672c').split('6983672c').join('2f642cc0').split('2f642cc0').join('cf212873').split('cf212873').join('d94c78f1').split('d94c78f1').join('db6dc9b6').split('db6dc9b6').join('f37c6970').split('f37c6970').join('c7f0a2f3').split('9c98c8ef').join('b53841c0');
  expect(createHash('sha256').update(back).digest('hex')).toBe('a7947f17fb5930c6ec64a7d9ec3c3f3bc9d055fef9dcb5060ab9ee9de74b19a6');
  expect(createHash('sha256').update(back.split('c7f0a2f3').join('150d825d').split('b53841c0').join('a56b2c4a')).digest('hex'))
    .toBe('338bebf5ffb094279292e65bd834aae611cf16a2c25da97d346b83eae3eb40ed');
  expect(createHash('sha256').update(save).digest('hex'))
    .toBe('88598f5cf110dbc67ce491f33861386d454494175a0d688754ee335e1e0caa42'); // Junker King display events 47049bed -> 139e2d63 (was 033fd1b6…; Silco jar and Caitlyn bombs landing 02645892 -> 47049bed (was 06c17bc3…; Sett either side aec833e6 -> 02645892 (was fe8a2003…; Jayce crystals past the third together cfffc77d -> aec833e6 (was 7cddc4b9…; Card rules 1201 0d91e0c5 -> cfffc77d (was 8aae2b83…; Viktor storm and Sevika flame 2bbe3f6b -> 0d91e0c5 (was b22eed31…; Swain crows land 1a9f76b3 -> 2bbe3f6b (was 2b4b7412…; Jayce thrown crystals 758165f7 -> 1a9f76b3 (was 2a749570…; Heimerdinger rocket timing 260eba41 -> 758165f7 (was ec453309…; 卡蜜尔踢中时刻 v1 c5c7e7d4 -> 260eba41 (was 365cff94…; 金克丝大火箭落地拍数 v2 02b6424a -> c5c7e7d4 (was 67a29179…; 图奇试验品比例 v1 8ba38fcc -> 02b6424a (was 35b749ee…; 史密奇击杀后再跳 v2 与刀间隔 v1 190a62ea -> 8ba38fcc (was 2b265388…; 金克丝大火箭镜像 v1 85411c71 -> 190a62ea (was 1567517b…; 斯特卜治疗 v1 eb067864 -> 85411c71 (was 927ce833…; 卡西奥佩娅主弹 v1 64c5e278 -> eb067864 (was ccea3049…; 塞薇卡重拳 v1 8bb37864 -> 64c5e278 (was 8619ce8c…; 蔚奥莱连击 v2 d6493c11 -> 8bb37864 (was 0e00b41a…; ranged attack wind-up v1 33d330e9 -> d6493c11 (was 6f02813a… before the 11-24 cancel cases, 16e97e8f… before the forced-target case; a57750a1…, Jayce crystals v1; 478209ec… Mel bolt volley v1)
  expect(restoreMatch(save)).toEqual(started);
});

it('B5-73 solo tick-zero concession records one PvP roster before settlement and restores', () => {
  const state=emptyBoard(publicVoidSwarm());
  const settled=accepted(startMatchCombat(state));
  expect(settled.phase).toBe('settlement');
  expect(settled.combat).toMatchObject({status:'finished',tick:0});
  const rosters=settled.augmentHistory!.facts.filter(f=>f.kind==='pvp-roster'&&f.round===state.round);
  expect(rosters).toHaveLength(1);
  expect(rosters[0]).toMatchObject({battleId:'round-4',seats:[{units:state.preparation.units.filter(u=>u.team==='player')}]});
  expect(state.preparation.units.filter(u=>u.team==='player'&&u.location.kind==='board')).toEqual([]);
  expect(settled.roundResults.filter(r=>r.round===state.round)).toHaveLength(1);
  expect(restoreMatch(serializeMatch(settled))).toEqual(settled);
});

const ARCHIVE = '/home/aiapps/workspace/augments-research-2026-10-23/data/augments-14.24.json';
it.skipIf(!existsSync(ARCHIVE))('B5-73 uses the standard 14.24 values rather than Hyper Roll or S14', () => {
  const row = JSON.parse(readFileSync(ARCHIVE,'utf8')).find((r: any) => r.apiName === 'TFT_Augment_Voidborne');
  expect(AUGMENT_BATCH5_G4['void-swarm'].source.values).toEqual(row.effects);
});
it('B5-73 respects both 14.24 later-node bans and the independent oracle pool', () => {
  for (const node of ['2-1','3-2','4-2']) {
    expect(augmentCandidates('prismatic',[],[],null,{node,fieldedTraits:['visionary'],blocked:[]}).includes('void-swarm')).toBe(node === '2-1');
    expect(augmentPool('prismatic',[],[],`round:${node}:augment`,['visionary']).includes('void-swarm')).toBe(node === '2-1');
  }
});
it.each([
  ['2-1',1000,80],['3-1',1500,80],['4-1',2000,115],['5-1',2500,150],['6-1',3000,180],['overtime',3000,180],
] as const)('B5-73 %s has the approved stage totals and opens in front of the holder', (roundId, hp, ad) => {
  const round = roundId === 'overtime' ? ROUNDS.length+1 : ROUNDS.find(r => r.roundId === roundId)!.ordinal;
  const fixtureRound=roundId==='overtime'?ROUNDS.find(r=>r.roundId==='6-1')!.ordinal:round;
  const { initial, strategy, state } = voidFixture(fixtureRound,['void-swarm'],1);
  const compiled=b5PortalEffects({round,augments:state.augments},'TFT5_Item_ZzRotPortalRadiant',[]);
  expect(compiled).toEqual([{kind:'mechanic',mechanic:'b5VoidPortal',values:{health:hp,attack:ad}}]);
  expect(strategy.units.some(u => u.itemSummon?.kind === 'voidspawn')).toBe(false);
  const big = initial.state.units.find(u => u.itemSummon?.kind === 'voidspawn')!; expect(big).toBeDefined();
  expect(big).toMatchObject({ maxHp:hp, hp, attackDamage:ad, attackRange:1, armor:30, magicResist:30,
    baseAttackSpeedBps:8000, attackSpeedBonusBps:4000, attackIntervalTicks:18, maxMana:0, mana:0, cell:{col:3,row:3} });
  expect(b5VoidSwarmVamp(big as S13Unit)).toMatchObject([{bps:4000,allyBps:0}]);
  expect(initial.events.filter(e => e.type === 'unitSpawned' && e.unitId === big.id)).toHaveLength(1);
  expect(applyCombatStart(initial.state)).toEqual({state:initial.state,events:[]});
});
it('B5-73 taunts only enemies within two hexes, retains the target, and releases a dead/absent target', () => {
  const f=voidFixture(4,['void-swarm'],1), initial=f.initial;
  const units=structuredClone(initial.state.units.filter(u=>!u.itemSummon)) as S13Unit[];
  units.push({...structuredClone(units.find(u=>u.id==='enemy')!),id:'far',cell:{col:0,row:0},voidSwarmTaunt:undefined,targetId:null});
  startB5VoidSwarm({...f.ctx,tick:0,units}, {...initial.state,units});
  const big = units.find(u => u.itemSummon?.kind === 'voidspawn')!, enemy = units.find(u => u.id === 'enemy')!;
  expect(hexDistance(enemy.cell,big.cell)).toBeLessThanOrEqual(2);
  expect(enemy.voidSwarmTaunt).toBe(big.id); expect(p2Target(enemy,units,1)?.id).toBe(big.id);
  expect(units.find(u => u.id === 'rell')!.voidSwarmTaunt).toBeUndefined();
  expect(units.find(u=>u.id==='far')!.voidSwarmTaunt).toBeUndefined();
  big.alive = false; big.hp = 0;
  expect(b5VoidSwarmTarget(enemy,units,2)).toBeUndefined(); expect(enemy.voidSwarmTaunt).toBeUndefined();
  expect(p2Target(enemy,units,2)?.id).not.toBe(big.id);
});
it('B5-73 two portals reserve different empty cells; a completely full board gets no portal summon', () => {
  const f = voidFixture(4,['void-swarm'],2), bodies = f.initial.state.units.filter(u => u.itemSummon?.kind === 'voidspawn');
  expect(bodies).toHaveLength(2); expect(new Set(bodies.map(u => `${u.cell.col},${u.cell.row}`)).size).toBe(2);
  const holder = f.state.preparation.units[0];
  const full = { ...f.state.preparation, units:Array.from({length:56},(_,i)=>({...holder,id:i===31?'rell':`block-${i}`,location:{kind:'board' as const,cell:{col:i%7,row:Math.floor(i/7)}}})) };
  // Rebind the portal declaration to the real holder; all 56 cells remain occupied.
  const strategy = {...f.strategy,units:full.units.map(u=>({...f.strategy.units.find(x=>x.unitId==='rell')!,unitId:u.id,
    mechanics:u.id==='rell'?f.strategy.units.find(x=>x.unitId==='rell')!.mechanics:[],sources:[],triggers:[]}))};
  const combat = createCombatWithEvents(full,strategy,'full-board',17);
  expect(combat.state.units.filter(u=>u.itemSummon?.kind==='voidspawn')).toHaveLength(0);
});
it('B5-73 grants the same 40% AS and omnivamp to small Visionary voidlings, with real healing', () => {
  const { ctx, initial, rell } = voidFixture(4,['voidcaller','void-swarm']), counters:B5VoidcallerCounter[] = [], births:B5VoidlingBirth[] = [];
  castB5Voidcaller(ctx,rell,275,counters,births); spawnB5Voidlings(ctx,initial.state,births,counters);
  const small = ctx.units.find(u=>u.definitionId==='b5-voidling')!;
  expect(small).toMatchObject({maxHp:400,attackDamage:60,baseAttackSpeedBps:8000,attackSpeedBonusBps:4000,attackIntervalTicks:18});
  expect(b5VoidSwarmVamp(small)).toMatchObject([{bps:4000,allyBps:0}]);
  expect(b5VoidSwarmVamp(rell)).toEqual([]);
  small.hp -= 100;
  let combat: CombatState = {...initial.state,units:ctx.units}; let healed = false;
  for(let i=0;i<50&&combat.status==='running';i++){
    const next=stepCombat(combat);combat=next.state;
    healed ||= next.events.some(e=>e.type==='heal'&&e.outcome.targetId===small.id&&e.outcome.actual>0);
  }
  expect(healed).toBe(true);
});
it('B5-73 periodic rewards are independently derived from completed PvP history, never receipt counters', () => {
  const {state:base}=voidFixture(4,['void-swarm']);
  const rounds=[...ROUNDS,...Array.from({length:12},(_,i)=>({roundId:`overtime-${i+1}`,ordinal:ROUNDS.length+i+1,kind:'pvp'}))];
  for(const n of [0,10,11,21,22]){
    const pvp=rounds.filter(r=>r.ordinal>=4&&r.kind==='pvp').slice(0,n);
    const completed=rounds.filter(r=>r.ordinal>=4&&r.ordinal<=(pvp.at(-1)?.ordinal??3));
    const s={...base,round:pvp.at(-1)?.ordinal??4,roundResults:completed.map(r=>({round:r.ordinal,roundKind:r.kind})),
      augmentHistory:{facts:pvp.map(r=>({kind:'pvp-roster',round:r.ordinal}))}} as unknown as MatchState;
    const plan=batch1GiftPlan(s);
    expect(plan).toHaveLength(voidSwarmPortals(s.roundResults,4));
    expect(plan.map(g=>({...g,source:'augment-pool-batch1',starLevel:g.starLevel??1}))).toEqual(rewardPlan(s,{ROUNDS}).gifts);
    expect(b5VoidSwarmGiftPlan(s)).toHaveLength(Math.floor(n/11));
    expect(new Set(plan.map(g=>g.receiptId)).size).toBe(plan.length);
  }
  const missing={...base,roundResults:[{round:4,roundKind:'pvp'}],augmentHistory:{facts:[]}} as unknown as MatchState;
  expect(()=>b5VoidSwarmGiftPlan(missing)).toThrow(/missing pvp-roster/);
});
it('B5-73 opening stats, taunt targets, attack speed and omnivamp declarations all require exact replay', () => {
  const {initial,basis,strategy}=voidFixture(4,['void-swarm'],1);
  for(const json of [false,true]){
    expect(validateDynamicCombat(initial.state,basis,strategy,json)).toBe(true);
    for(const edit of [
      (s:any)=>{s.units.find((u:any)=>u.itemSummon?.kind==='voidspawn').attackDamage++;},
      (s:any)=>{s.units.find((u:any)=>u.itemSummon?.kind==='voidspawn').attackSpeedBonusBps++;},
      (s:any)=>{s.units.find((u:any)=>u.itemSummon?.kind==='voidspawn').mechanics.find((m:any)=>m.mechanic==='voidSwarm').values.omnivampBps++;},
      (s:any)=>{delete s.units.find((u:any)=>u.id==='enemy').voidSwarmTaunt;},
      (s:any)=>{s.units=s.units.filter((u:any)=>u.itemSummon?.kind!=='voidspawn');},
    ]){const bad=json?JSON.parse(JSON.stringify(initial.state)):structuredClone(initial.state);edit(bad);expect(()=>validateDynamicCombat(bad,basis,strategy,json)).toThrow();}
  }
});
