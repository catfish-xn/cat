import { scheduleShot } from './ability-projectile';
import { AKALI_DASH_HIT_TICKS, HEIMER_FOCUS_SHARE_BPS, heimerRocketLaunchTick, JINX_ROCKET_LAUNCH_TICKS, MORDEKAISER_CLAW_TICKS, STEB_HEAL_TICKS } from './cast-windup';
import { recordBatch5RebelPulse } from './augment-pool-batch5-g2-rebel';
import { CAST_WINDUP_TICKS } from './cast-windup';
import { isAttackProxy } from './anomalies/availability';
import { dashAmbessaChain } from './combat-ambessa-dash';
/** G2-2 finite skill execution. All counters, zones and marks live in Combat JSON. */
import { hexDistance, type HexCell } from './board';
import type { CombatTask, G22State, CombatOrigin } from './combat-types';
import type { AbilityContext, S13Packet, S13Heal } from './combat-s13-abilities';
import { ad, amount, ap, applyStatus, byDistance, champion, enemies, grantShield, heroLive, origin, path, variable, type S13Unit } from './combat-s13-state';
import { asSource } from './m8/s13-definitions';
import { executeMechanismEffect } from './m8/s13-mechanisms';
import { modifier, stat } from './content/item-programs';
import { lineContains, lineDirections } from './combat-skill-lines';
/** User-approved 10-24 from the S13 third-party data table: Vi's row shockwave knocks up for 0.5 s (was 0.25 s). */
export const VI_ROW_KNOCKUP_TICKS = 10;
/**
 * Vi grabs her target and slams VI_SLAM_TICKS after the cast (user-approved 2026-11-11; 11-21, authorization ②: aligned to the
 * original frame by frame from two independent clips, was a fitted value). The target is held (a knock-up) until the slam; damage,
 * the stun and the row's damage and knock-ups land at the slam. See docs/S13_RULES_GAP.md (蔚, 蔚砸地时刻).
 */
export const VI_SLAM_TICKS = 17;
/**
 * User-approved 2026-11-15 (the damage number shows when the kick lands, not on the cast); re-timed 12-01 (user decision):
 * Camille's kick lands CAMILLE_KICK_TICKS after the cast, 量自正式服画面（两条样本，其中一条版本未核实），非原版数据
 * (it was fitted to our cast animation's rising kick). The damage type is picked when the kick lands. See
 * docs/S13_RULES_GAP.md (卡蜜尔).
 */
export const CAMILLE_KICK_TICKS = 3;
/** User-approved 10-24: Ambessa's gauntlet slam stuns its target for 1 s (was 0.25 s); the slam↔gauntlet link is inferred (P). */
export const AMBESSA_SLAM_STUN_TICKS = 20;
import { DISPLACEMENT_POLICY, grabAdjacent, pullToward, rawRangeToHexes } from './combat-displacement';
export function g22(unit: S13Unit): G22State { return unit.g22 ??= {initialized:false,rebelTriggered:false,wanted:[],wantedDeaths:0,mordeUntilTick:0,reaveUntilTick:0,reaveBps:0,exposureFromTick:0,exposureUntilTick:0,exposureBps:0}; }
function hit(ctx:AbilityContext,u:S13Unit,t:S13Unit,raw:number,seq:number,ordinal:number,type:S13Packet['damageType']='magic',area=false,basic=false,source=origin(u)) {
  ctx.packets.push({source:basic?{...source,sourceKind:'attack'}:source,targetId:t.id,raw,damageType:type,actionSeq:seq,ordinal,
    delivery:basic?'basic-attack':'ability-direct',critEligibility:basic?'basic':'requires-spell-authorization',area,triggeringCastActionSeq:basic?null:seq});
}
function change(ctx:AbilityContext,u:S13Unit,t:S13Unit,source:CombatOrigin,name:Parameters<typeof modifier>[0],value:number,unit:Parameters<typeof modifier>[2]='flat',duration:number|null=null) {
  executeMechanismEffect(ctx,u,asSource(source),t,stat(modifier(name,value,unit),duration),0,0,undefined,undefined,undefined,undefined,{applicationId:'g22:'+name,area:false,triggeringCastActionSeq:null});
}
function schedule(u:S13Unit,kind:CombatTask['kind'],at:number,target:S13Unit,value:number,seq:number,n=0,total=1,cell?:HexCell) {
  u.tasks.push({key:JSON.stringify([u.id,seq,kind,n,target.id]),kind,source:origin(u),executeAtTick:at,targetId:target.id,amount:value,actionSeq:seq,ordinal:n,total,cancellable:false,...(cell?{cell:{...cell}}:{}),...(kind==='g22Curse'?{attachedDot:true}:{})});
}
/** Sett's grab (12-08): the board's left-right position of a cell (its centre across the board, in cells). */
export const settLeftRight=(c:HexCell)=>c.col+(c.row%2)/2;
/** The nearest enemy on Sett's left and the nearest on his right (foes nearest first); his own column counts for either, left first. */
export function settTargets(u:S13Unit,foes:readonly S13Unit[]):S13Unit[] {
  const x=settLeftRight(u.cell),left=foes.find(f=>settLeftRight(f.cell)<=x),right=foes.find(f=>f!==left&&settLeftRight(f.cell)>=x);
  return [left,right].filter((f):f is S13Unit=>!!f);
}
export function planG22Cast(ctx:AbilityContext,u:S13Unit,t:S13Unit,seq:number):string[] {
  const v=(k:string)=>variable(u,k),mag=(k:string)=>amount(u,ctx.tick,{ap:v(k)}),ad=(k:string,a?:string)=>amount(u,ctx.tick,{ad:v(k),ap:a?v(a):0});
  const ids:string[]=[],strike=(target:S13Unit,value:number,type:S13Packet['damageType']='magic',area=false)=>{hit(ctx,u,target,value,seq,ids.length,type,area);ids.push(target.id);};
  const foes=()=>byDistance(u,enemies(u,ctx.units));
  switch(champion(u)) {
    case 'camille':
      // The amount is taken now; the kick lands CAMILLE_KICK_TICKS later (g22CamilleKick, executeG22Task).
      schedule(u,'g22CamilleKick',ctx.tick+CAMILLE_KICK_TICKS,t,ad('PercentAttackDamage','APDamage'),seq);ids.push(t.id);break;
    case 'vi':
      // The shield lands now; she holds the channel and the grabbed target until the slam (g22ViSlam, executeG22Task).
      grantShield(u,origin(u),mag('Shield'),ctx.tick+Math.round(v('ShieldDuration')*20),ctx.tick,ctx.events);
      applyStatus(u,origin(u),'channel',0,VI_SLAM_TICKS,ctx.tick,ctx.events,true,'',seq);
      applyStatus(t,origin(u),'stun',0,VI_SLAM_TICKS,ctx.tick,ctx.events,false,JSON.stringify([seq,t.id,'vi-grab']),undefined,true);
      // Amounts are taken at the cast; ordinal 0 is the target's slam, 1 the row shockwave on the row recorded now.
      schedule(u,'g22ViSlam',ctx.tick+VI_SLAM_TICKS,t,ad('PercentAttackDamage'),seq,0,2,t.cell);
      schedule(u,'g22ViSlam',ctx.tick+VI_SLAM_TICKS,t,ad('PercentAttackDamage_SecondaryDamage'),seq,1,2,t.cell);
      ids.push(t.id);break;
    case 'akali':
      // 12-01: the dash-back strike lands AKALI_DASH_HIT_TICKS after the cast (g2Landing, packet 1; amount taken now, the mark's
      // amp included as before); the shuriken (packet 0) and the mark stay on the cast. She does not move.
      strike(t,mag('Damage'));schedule(u,'g2Landing',ctx.tick+AKALI_DASH_HIT_TICKS,t,Math.floor(mag('SecondaryDamage')*(10000+Math.round(v('TargetDamageAmp')*10000))/10000),seq,1,2);ids.push(t.id);
      Object.assign(g22(t),{exposureFromTick:ctx.tick+1,exposureUntilTick:ctx.tick+1+Math.round(v('Duration')*20),exposureBps:Math.round(v('TargetDamageAmp')*10000)});break;
    case 'sett': {
      // 12-08 (user-approved: "an enemy on either side", as the 14.24 text reads; numbers unchanged): the nearest enemy on his
      // left and the nearest on his right, by the board's left-right (a cell's centre across the board, settLeftRight). An enemy
      // in his own column may be taken for either side, the left first (自定). Range unchanged (the whole board). One side empty:
      // only one is grabbed, with the solo bonus. Who and how much are taken now, and both are pulled and stunned now (the stun
      // starts on the cast, as before); the damage lands CAST_WINDUP_TICKS.sett later, when they meet (timing only; g2Landing,
      // packet n). A target dead by then takes nothing; the solo bonus stays as counted on the cast.
      const targets=settTargets(u,foes()),mult=targets.length===1?1+v('SoloBonus'):1;
      grabAdjacent(ctx,u,targets,'sett-grab');
      targets.forEach((x,n)=>{applyStatus(x,origin(u),'stun',0,Math.round(v('StunDuration')*mult*20),ctx.tick,ctx.events);
        schedule(u,'g2Landing',ctx.tick+CAST_WINDUP_TICKS.sett,x,Math.floor(mag('Damage')*mult),seq,n,targets.length);ids.push(x.id);});break;
    }
    case 'draven':ids.push(u.id);break;
    case 'heimerdinger': {
      // Landing batch (11-20): each rocket's target is drawn now and it settles where it lands (abilityProjectile
      // 'heimerdinger-rocket', HEIMER_ROCKET_TIMING): the k-th of n leaves heimerRocketLaunchTick(k, n) after the cast.
      // Focus (11-20, user-approved; the share is self-chosen, not original data): the first floor(n × HEIMER_FOCUS_SHARE_BPS)
      // rockets go to his current target, the rest are drawn at random as before. docs/S13_RULES_GAP.md (黑默丁格火箭集火).
      const n=v('StartingRockets')+Math.max(0,u.runtime.castCount-1)*v('MissileIncreasePerCast'),targets=foes();
      const focused=Math.floor(n*HEIMER_FOCUS_SHARE_BPS/10000);
      for(let i=0;i<n;i++){const x=i<focused?t:targets[Math.floor(ctx.draw()/2**32*targets.length)];scheduleShot(u,'heimerdinger-rocket',ctx.tick+heimerRocketLaunchTick(i,n),x.id,mag('Damage'),seq,i,n);ids.push(x.id);}break;
    }
    case 'trundle': {
      const bps=10000+Math.floor((u.maxHp-u.hp)*Math.round(v('AmountIncreaseMax')*10000)/u.maxHp),hero=heroLive(u);
      // Shocking Troll (P): no heal; the bite stays, then SpeedBps attack speed for SpeedTicks and permanent AD growth.
      // The bite and its heal land CAST_WINDUP_TICKS later (g2Landing: ordinal 0 heals, 1 bites); amounts are taken now.
      if(!hero)schedule(u,'g2Landing',ctx.tick+CAST_WINDUP_TICKS.trundle,u,Math.floor(mag('GainHealth')*bps/10000),seq,0,2);
      schedule(u,'g2Landing',ctx.tick+CAST_WINDUP_TICKS.trundle,t,Math.floor(ad('PercentAttackDamage')*bps/10000),seq,1,2);ids.push(t.id);
      if(hero){
        applyStatus(u,origin(u),'attackSpeed',hero.speedBps,hero.speedTicks,ctx.tick,ctx.events,true);
        u.runtime.permanentAdBps+=hero.permanentAdBps;
        ctx.events.push({type:'growth',tick:ctx.tick,unitId:u.id,amountBps:hero.permanentAdBps,totalBps:u.runtime.permanentAdBps});
      }
      break;
    }
    case 'ziggs': {
      strike(t,mag('Damage'));const targets=foes();for(let i=0;i<v('NumBombs');i++)strike(targets[Math.floor(ctx.draw()/2**32*targets.length)],mag('MinibombDamage'));break;
    }
    case 'steb':{
      // Field Medic (P): no heal; HITS strikes of HitBps × Damage on the current target in this cast.
      const hero=heroLive(u);
      if(hero){const each=Math.floor(mag('Damage')*hero.hitBps/10000);for(let i=0;i<hero.hits;i++)strike(t,each);}
      // His heal (11-24, authorization ②, timing only) lands STEB_HEAL_TICKS after the cast (the amount taken now); the strike stays
      // on the cast. He takes no heal if he dies first.
      else{schedule(u,'g23Heal',ctx.tick+STEB_HEAL_TICKS,u,mag('Heal'),seq,0,1);strike(t,mag('Damage'));}
      break;
    }
    case 'vex':strike(t,mag('Damage'));schedule(u,'g22Vex',ctx.tick+Math.round(v('DOTDuration')*20),t,mag('SecondaryDamage'),seq,0,1,t.cell);break;
    case 'twistedfate': {
      const ally=ctx.units.filter(x=>x.alive&&x.hp>0&&!isAttackProxy(x)&&x.team===u.team).sort((a,b)=>a.hp-b.hp||(a.id<b.id?-1:1))[0];
      if(ally)ctx.heals.push({source:origin(u),targetId:ally.id,amount:mag('BlueHeal')});
      const targets=foes(),center=[...targets].sort((a,b)=>targets.filter(x=>hexDistance(b.cell,x.cell)<=1).length-targets.filter(x=>hexDistance(a.cell,x.cell)<=1).length||(a.id<b.id?-1:1))[0];
      for(const x of targets.filter(x=>hexDistance(center.cell,x.cell)<=1))strike(x,mag('RedDamage'),'magic',true);
      strike(t,mag('YellowDamage'));applyStatus(t,origin(u),'stun',0,Math.round(v('StunDuration')*20),ctx.tick,ctx.events);break;
    }
    case 'jinx': {
      const phase=(u.runtime.castCount-1)%3;ctx.castBranch=(['zap','chompers','rocket'] as const)[phase];
      if(phase===0){const cells=u.starLevel===3?null:path(ctx.board,u.cell,t.cell);for(const x of foes().filter(x=>cells?cells.some(c=>c.col===x.cell.col&&c.row===x.cell.row):lineContains(u.cell,t.cell,x.cell,1,14))){strike(x,ad('ZapPercentAD'),'physical',true);applyStatus(x,origin(u),'stun',0,Math.round(v('ZapStunDuration')*20),ctx.tick,ctx.events);}}
      else if(phase===1){const centers=foes().slice(0,v('NumOfFlameChompers'));for(const x of foes().filter(x=>centers.some(c=>hexDistance(c.cell,x.cell)<=1)))strike(x,ad('FlameChompersPercentAD'),'physical',true);}
      else {
        // 11-21 (authorization ②): the rocket leaves JINX_ROCKET_LAUNCH_TICKS after the cast and explodes at the board's centre
        // jinxRocketFlightTicks later (abilityProjectile 'jinx-rocket'), where who is hit and the falloff are read. The amount
        // before falloff is taken now. She channels until it leaves (self-chosen, not original data); if she dies first, it never leaves.
        scheduleShot(u,'jinx-rocket',ctx.tick+JINX_ROCKET_LAUNCH_TICKS,t.id,ad('DeathRocketPercentAD','DeathRocketAP'),seq,0,1);
        applyStatus(u,origin(u),'channel',0,JINX_ROCKET_LAUNCH_TICKS,ctx.tick,ctx.events,true,'',seq);ids.push(t.id);
      }break;
    }
    case 'ambessa': {
      // One parity read decides the branch that resolves and the branch reported (display output only).
      const chain=u.runtime.castCount%2===1;ctx.castBranch=chain?'chain':'fist';
      if(chain){dashAmbessaChain(ctx,u,t);for(const x of foes().filter(x=>hexDistance(t.cell,x.cell)<=1))strike(x,ad('PercentStrikeAD'),'physical',true);}
      else {strike(t,ad('SlamDamageAD'),'physical');applyStatus(t,origin(u),'stun',0,AMBESSA_SLAM_STUN_TICKS,ctx.tick,ctx.events);(ctx.ambessaRetreats??=[]).push({unitId:u.id,targetCell:{...t.cell}});}break;}
    case 'mordekaiser': {
      g22(u).mordeUntilTick=ctx.tick+Math.round(v('EmpowerDuration')*20);
      applyStatus(u,origin(u),'damageReduction',Math.round(v('DR')*10000),20,ctx.tick,ctx.events,true);
      const targets=foes();
      const lines=lineDirections(u.cell).map(direction=>({hits:targets.filter(x=>lineContains(u.cell,direction,x.cell,3,8)),target:lineContains(u.cell,direction,t.cell,3,8)}));
      // Stable sort preserves direction order after count and current-target ties.
      lines.sort((a,b)=>b.hits.length-a.hits.length||Number(b.target)-Number(a.target));
      // Landing batch (11-20): who is hit and how much is taken now; the claw appears and comes down MORDEKAISER_CLAW_TICKS after
      // the cast (abilityProjectile 'mordekaiser-claw'), where the damage settles. DR, empower and pull stay on the cast.
      const claw=MORDEKAISER_CLAW_TICKS[(u.starLevel??1) as 1|2|3],hits=lines[0].hits;
      hits.forEach(x=>{scheduleShot(u,'mordekaiser-claw',ctx.tick+claw.appear,x.id,Math.floor(mag('Damage')*(targets.indexOf(x)<v('NearestEnemies')?1+v('DamageBonus'):1)),seq,ids.length,hits.length);ids.push(x.id);});
      const nearest=targets.slice(0,v('NearestEnemies'));
      pullToward(ctx,u,DISPLACEMENT_POLICY.mordekaiser.onlyLineHits?nearest.filter(x=>lines[0].hits.includes(x)):nearest,rawRangeToHexes(v('Displacement')),'mordekaiser-pull');break;
    }
    case 'morgana': {
      const target=foes().find(x=>(x.g22?.reaveUntilTick??0)<=ctx.tick)??t,total=mag('Damage'),pulses=Math.round(v('Duration'));
      const state=g22(target);state.reaveUntilTick=ctx.tick+pulses*20;state.reaveBps=Math.round(v('ShieldReavePercent')*10000);
      u.tasks=u.tasks.filter(task=>task.kind!=='g22Curse'||task.targetId!==target.id);
      for(let n=0;n<pulses;n++)schedule(u,'g22Curse',ctx.tick+(n+1)*20,target,Math.floor(total/pulses)+(n<total%pulses?1:0),seq,n,pulses);
      ids.push(target.id);break;
    }
  }
  return ids;
}
export function planG22Attack(ctx:AbilityContext,u:S13Unit,t:S13Unit,seq:number):boolean {
  const n=champion(u),v=(k:string)=>variable(u,k);
  if(u.definitionId==='tower-dummy'){
    // Batch-3 Tower Defense: 100% AD + APRatio×AP physical; from Upgrade2 a second arrow (50%) hits the nearest other enemy.
    const m=u.mechanics?.find(m=>m.mechanic==='towerDefenseLive');
    const raw=ad(u)+Math.floor(ap(u,ctx.tick,ctx.units)*(m?.values.apRatio??0)/100);
    hit(ctx,u,t,raw,seq,0,'physical',false,true);
    const extra=m?.values.extraBps??0,second=extra?byDistance(t,enemies(u,ctx.units)).find(x=>x.id!==t.id):undefined;
    if(second)hit(ctx,u,second,Math.floor(raw*extra/10000),seq,1,'physical',false,true);
    return true;
  }
  if(n==='draven'&&u.runtime.castCount>0){hit(ctx,u,t,amount(u,ctx.tick,{ad:v('PercentAD'),flat:v('BaseDamage')}),seq,0,'physical',false,true);return true;}
  if(n==='ambessa'&&(u.runtime.castCount===0||u.runtime.castCount%2===1)){hit(ctx,u,t,amount(u,ctx.tick,{ad:v('PercentChainAttackAD')}),seq,0,'physical',false,true);return true;}
  if(n==='mordekaiser'&&(u.g22?.mordeUntilTick??0)>ctx.tick){
    hit(ctx,u,t,amount(u,ctx.tick,{ap:v('TargetDamage')}),seq,0,'magic',false,true);
    for(const [i,x] of byDistance(t,enemies(u,ctx.units)).filter(x=>x.id!==t.id&&hexDistance(t.cell,x.cell)<=v('AttackHexRadius')).entries())hit(ctx,u,x,amount(u,ctx.tick,{ap:v('SlamDamage')}),seq,i+1,'magic',true,true);
    return true;
  }
  return false;
}
export function executeG22Task(ctx:AbilityContext,u:S13Unit,task:CombatTask):void {
  if(task.kind==='g22Vex') {for(const [i,t] of enemies(u,ctx.units).filter(t=>task.cell&&hexDistance(t.cell,task.cell)<=1).entries())hit(ctx,u,t,task.amount,task.actionSeq,100+i,'magic',true);}
  else if(task.kind==='g22ViSlam') {
    // Runs only while Vi is alive (the tasks of a dead unit never run); a control on Vi ends her channel, not the slam.
    if(task.ordinal===0){const t=ctx.units.find(t=>t.id===task.targetId&&t.alive&&t.hp>0);
      // A target that died while held keeps no share: the slam does not pick another one.
      if(t){hit(ctx,u,t,task.amount,task.actionSeq,0,'physical');applyStatus(t,task.source,'stun',0,Math.round(variable(u,'StunDuration')*20),ctx.tick,ctx.events);}}
    else for(const [i,other] of byDistance(u,enemies(u,ctx.units)).filter(x=>x.id!==task.targetId&&x.cell.row===task.cell!.row).entries()) {
      hit(ctx,u,other,task.amount,task.actionSeq,1+i,'physical',true);applyStatus(other,task.source,'stun',0,VI_ROW_KNOCKUP_TICKS,ctx.tick,ctx.events,false,'',undefined,true);} // the row shockwave knocks up
  }
  else if(task.kind==='g22CamilleKick') {
    // Runs only while Camille is alive; a control on her after the cast does not stop the kick. A target that died in the
    // meantime takes nothing and no other target is picked; one that moved away is still hit.
    const t=ctx.units.find(t=>t.id===task.targetId&&t.alive&&t.hp>0);
    if(t)hit(ctx,u,t,task.amount,task.actionSeq,0,t.armor<t.magicResist?'physical':'magic');
  }
  else {const t=ctx.units.find(t=>t.id===task.targetId&&t.alive&&t.hp>0);if(t)hit(ctx,u,t,task.amount,task.actionSeq,100+task.ordinal);}
}
export function recordG22Damage(ctx:AbilityContext,u:S13Unit|undefined,actual:number,packet:S13Packet):void {
  if(!u||actual<=0)return;
  const name=champion(u);
  const rate=name==='camille'&&packet.source.definitionId==='camille-ability'?variable(u,'HealPercent')
    :name==='ambessa'&&u.runtime.castCount>0&&u.runtime.castCount%2===0?variable(u,'PercentOmnivamp')*ap(u,ctx.tick)/100
    :name==='mordekaiser'&&(u.g22?.mordeUntilTick??0)>ctx.tick?variable(u,'OmnivampPercent'):0;
  if(rate)ctx.heals.push({source:origin(u),targetId:u.id,amount:Math.floor(actual*Math.round(rate*10000)/10000)});
}
export function shareStebHeal(ctx:AbilityContext,entry:S13Heal,target:S13Unit|undefined,actual:number):void {
  if(!target||champion(target)!=='steb'||entry.g22Shared||actual<=0)return;
  for(const ally of byDistance(target,ctx.units.filter(u=>u.id!==target.id&&u.team===target.team&&!isAttackProxy(u)&&u.alive&&u.hp>0)).slice(0,variable(target,'NumAlliesToShare')))
    ctx.heals.push({source:origin(target),targetId:ally.id,amount:Math.floor(actual*variable(target,'PercentAlliedHealShare')),g22Shared:true});
}
export function startG22Traits(ctx:AbilityContext):void {
  for(const u of ctx.units.filter(u=>u.alive))for(const m of u.mechanics??[]){
    if(m.mechanic==='enforcer'){
      const state=g22(u);if(state.initialized)continue;state.initialized=true;
      state.wanted=enemies(u,ctx.units).sort((a,b)=>b.maxHp-a.maxHp||(a.id<b.id?-1:1)).slice(0,m.values.wanted).map(x=>x.id);
      grantShield(u,m.source,Math.floor(u.maxHp*m.values.shieldBps/10000),1201,ctx.tick,ctx.events);
    }else if(m.mechanic==='scrap'&&m.values.shieldPerComponent)grantShield(u,m.source,m.values.shieldPerComponent*(m.values.componentCount??0),ctx.tick+m.values.durationTicks,ctx.tick,ctx.events);
  }
}
export function advanceG22Traits(ctx:AbilityContext):void {
  // Display only: Mordekaiser's empowered time ran out (it lasts while mordeUntilTick > tick).
  for(const u of ctx.units.filter(u=>u.alive&&u.hp>0))if(champion(u)==='mordekaiser'&&(u.g22?.mordeUntilTick??0)>0&&u.g22!.mordeUntilTick===ctx.tick)
    ctx.events.push({type:'abilityEffectEnded',tick:ctx.tick,unitId:u.id,effect:'mordekaiser-empower',targetIds:[]});
  for(const u of ctx.units.filter(u=>u.alive&&u.hp>0))for(const m of u.mechanics??[]){
    if(m.mechanic==='enforcer'){
      const state=g22(u),count=state.wanted.filter(id=>ctx.units.some(x=>x.id===id&&!x.alive)).length;
      if(count>state.wantedDeaths){change(ctx,u,u,m.source,'attackSpeed',count*m.values.attackSpeedBps,'bps');state.wantedDeaths=count;}
    }
    if(m.mechanic==='rebel'&&!m.values.forcedPeriodTicks&&!g22(u).rebelTriggered){
      const team=ctx.units.filter(x=>x.team===u.team&&!isAttackProxy(x)),max=team.reduce((n,x)=>n+x.maxHp,0),hp=team.reduce((n,x)=>n+x.hp,0);
      if((max-hp)*10000<max*m.values.thresholdBps)continue;
      // Mark every member before any max-HP effect changes the shared trigger sample.
      const members=team.filter(x=>x.alive&&x.hp>0&&x.mechanics?.some(y=>y.mechanic==='rebel'));
      for(const x of members)g22(x).rebelTriggered=true;
      recordBatch5RebelPulse(team, members, ctx.tick);
      for(const x of members){
        const src=x.mechanics!.find(y=>y.mechanic==='rebel')!.source;
        change(ctx,x,x,src,'attackDamage',m.values.adApBps,'bps');change(ctx,x,x,src,'abilityPower',m.values.adApBps/100);
        change(ctx,x,x,src,'attackSpeed',m.values.attackSpeedBps,'bps',m.values.durationTicks);
        if(m.values.bonusHpBps)executeMechanismEffect(ctx,x,asSource(src),x,{kind:'change-max-hp',bonusBps:m.values.bonusHpBps,currentHp:'add-max-delta',countsAsHeal:false},0,0);
      }
      if(m.values.stunTicks)for(const x of enemies(u,ctx.units))applyStatus(x,m.source,'stun',0,m.values.stunTicks,ctx.tick,ctx.events);
    }
  }
}
