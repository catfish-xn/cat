import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import * as combat from '../src/simulation/combat';
import { BattleHistory, PlaybackSession, validateBattleRecord } from '../src/replay';
import { deepFreeze } from '../src/replay/history';
import { stepCombat, type CombatState, type LedgerCombatEvent } from '../src/simulation/combat';
import { startMatchCombat, stepMatch } from '../src/simulation/match';
import { digestContent } from '../src/simulation/content';
import type { MatchState } from '../src/simulation/match-types';
import type { BattleRecord } from '../src/m6/contracts';
import { goldenStates } from './fixtures/m8-golden-states.cjs';

// The B9 capacity selector uses v26's recorded public-route preparation (round 32 of the
// sniper golden, re-recorded by edaa63dd after the D5 2-1 reroll; was v25's 684 ticks /
// 6760 events; 610 ticks / 4729 events before #509). Native stepping yields 602 ticks and 4493 ledger events; its terminal must also
// equal the recorded v26 settlement. The v24 method is documented in
// docs/CI_V24_INTEGRATION_FIX.md.
function fixture(): BattleRecord {
  const before = (goldenStates('sniper') as MatchState[]).find(s => s.round === 32 && s.phase === 'preparation') as MatchState;
  const history = new BattleHistory('performance-sniper'), start = startMatchCombat(before);
  if (!start.ok) throw Error(start.reason);
  let state = start.state;
  history.observe({ before, after: state, events: start.events.filter((e): e is LedgerCombatEvent => e.domain === 'combat'), reason: 'command' });
  while (state.phase === 'combat') {
    const before = state, next = stepMatch(state); state = next.state;
    history.observe({ before, after: state, events: next.events.filter((e): e is LedgerCombatEvent => e.domain === 'combat'), reason: 'tick' });
  }
  return history.completedRecords[0];
}
const bytesHash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

// Reference is the pre-fix path: detached record.initial, then stepCombat and
// exact event checks on every tick, independent of the validation checkpoints.
function reference(record: BattleRecord) {
  let state = structuredClone(record.initial);
  const hashes = new Map<number, string>();
  hashes.set(0, bytesHash(state));
  while (state.tick < record.endTick) {
    const next = stepCombat(state), from = state.nextEventSeq!;
    expect(next.events).toEqual(record.events.slice(from, from + next.events.length));
    state = next.state;
    hashes.set(state.tick, bytesHash(state));
  }
  expect(digestContent(state)).toBe(record.stateHash);
  return { hashes, terminal: state };
}

describe('validated playback checkpoints preserve the unoptimized trajectory', () => {
  it('keeps every frame, terminal, ledger and record byte-identical on the B9 fixture', () => {
    const record = fixture(), originalBytes = JSON.stringify(record), expected = reference(record);
    // This terminal was already recorded in the v26 public-route fixture.
    const archivedTerminal = (goldenStates('sniper') as MatchState[]).find(s => s.round === 32 && s.phase === 'settlement')!.combat;
    expect(expected.terminal).toEqual(archivedTerminal);
    // #690 (2026-11-16): 4 abilityEffectEnded display events (Vander's brace ends) join the ledger: 4493 -> 4497.
    // #693 (2026-11-16): Zyra's vines land CAST_WINDUP_TICKS after her cast, so the fight runs differently from her first cast
    // on: 4497 -> 4499 events.
    // #739 re-pin (ranged basic attacks settle when the shot lands, as #693): the same preparation (round 32 of the sniper
    // golden, byte-identical) forks at tick 1, where the enemy Lux launches the first ranged shot (it lands at tick 5). Frames
    // and ledger before the fork are byte-identical to the previous trajectory (hashes below, taken from it); from the fork on
    // the fight runs differently: 602 -> 669 ticks, 4499 -> 5422 events (attackLaunched/attackLanded display events included),
    // and 3 Vander brace ends instead of 4. Were (zyra chain) bb37fca6…, 6fd1e5a6…; frames fe8c3d4d…; #690 chain 3c23e8e6…,
    // 11bcd0ff…, 5c334b61…, 588e92b3…, 0b44dbf3…, d123865e…; record bf2635be…, events 2eba6280…, terminal de60ac0e….
    // #791 re-pin (ranged attack wind-up, 2026-11-25): the sniper golden is re-recorded in #791's epoch, and its earlier
    // combats now play differently, so round 32's preparation (B9's input) is no longer byte-identical: the same sixteen units,
    // stars and items, but one 4-2 augment differs (bulky-buddies-ii -> sentinel-crest, with its health and trait targets).
    // B9 therefore starts from another board and every trajectory pin below is replaced; the old values no longer apply.
    // The checks keep their structure and premises: the first ranged launch still marks the fork (now tick 6, after the
    // wind-up; was 1) with a non-empty pinned prefix before it, Zyra's first cast still marks the next segment, and there
    // are still 3 abilityEffectEnded events. Were: fork prefix a3263291… / bea88f0b…; Zyra prefix 2df4d506… / 6162d58b…;
    // frames 19d2537c…; #690 chain bfae10b4…, 68638973…, a21b0ae7…; #628 chain aed1abb5…, 0c786425…, 4855c22c…;
    // record c148afc0…, events 3d9c7fc1…, terminal fbf3b60e…. New values printed by dev/m6-pins.cjs.
    // #892 re-pin (display chain, #828's attack `critical` field): every attack / attackLaunched event carries the new display
    // field, so the hashes of event lists and of the record move; frames, terminal and every count are unchanged (the field
    // changes no state). Were: fork-prefix events 468807fe…, Zyra-prefix events b48510ea…, #690 chain events e59369e5…,
    // #628 chain 2e8c99f4… / acb1bd79… / a02e1b16…, record 1aac5a8d…, events cf0fb716…. New values printed by dev/m6-pins.cjs.
    const fork = record.events.find(e => e.type === 'attackLaunched')!.tick;
    expect(fork).toBe(6);
    expect(bytesHash([...expected.hashes].filter(([tick]) => tick < fork))).toBe('913f902d1e79d8e97174327005d5fe59b5a11545b8a150a29c8caf493f024d0a');
    expect(bytesHash(record.events.filter(e => e.tick < fork))).toBe('2cff2a0efeb643f9cd5b17096c6c28601b8f073ad515024cf0639f997fb3abe3');
    // Landing batch (re-recorded on a3d6db81): the B9 battle now ends on 657 with 5235 events.
    expect(record.endTick).toBe(623); expect(record.events).toHaveLength(5233); // #791: was 657 and 5235 (before: 669 and 5422)
    // Independent native stepping of the v26 input: pin all 603 native frame byte
    // hashes, not just a reference that calls the same optimized step function.
    // v26 re-pin (edaa63dd sniper golden; v25 values: frames cf8c0c91…, record 64fb5f0a…,
    // events c619dab8…, terminal c4c0d27c…, see docs/V25_STARRY_PINS.md).
    // #509 re-pin: dead units stop holding melee attack hexes and walled-off melee retargets, so the B9
    // trajectory changed (was frames 12d0a6ab…, record e5f71f49…, events d060a74f…, terminal 8c601683…).
    // #690 re-pin (2026-11-16): the abilityEffectEnded display events shift every later eventSeq (the state's nextEventSeq
    // and openingDeaths[].eventSeq, the ledger's eventSeq), so frames/record/events/terminal move (was frames f829909b…,
    // record 5dbcbbf5…, events ce06c357…, terminal 004d6c06…). Taking those events out and renumbering every eventSeq and
    // nextEventSeq gives back the previous frames, events and terminal exactly (asserted below).
    // #693 re-pin (2026-11-16, as #509): Zyra's wind-up changes the trajectory from her first cast (was frames 65d2768b…,
    // record b8985888…, events a0dc4509…, terminal 22ed8d9b…; the #690 chain below was ce06c357…, f829909b…, 004d6c06…,
    // cfbb7c9a…, 3386bb98…, 0f637a24…). Up to that cast nothing moved: the frames and ledger before it are byte-identical to
    // #690's (hashes taken from #690's trajectory), and the first cast after them is Zyra's.
    // Landing batch re-pin (2026-11-20, B9 re-recorded on a3d6db81): Darius/Lux/Maddie/Heimerdinger/Mordekaiser now settle on
    // landing, and some of them cast before Zyra here, so every hash of this chain moves, including the frames and ledger
    // before her cast; Zyra's cast tick, the abilityEffectEnded count and every check's structure are unchanged. Were
    // e1a141f2… 62a36320… bac1cf5a… 0904aaee… fc924c0c… dc3fb397… c274a68d… 870a558c… c6f3f0bf… 7779cbcf… fef4eeab… 075622f0….
    const zyraCast = record.events.find(e => e.type === 'cast' && e.receipt.source.definitionId === 'zyra-ability')!.tick;
    expect(zyraCast).toBe(125); // #791: was 118
    expect(bytesHash([...expected.hashes].filter(([tick]) => tick < zyraCast))).toBe('0f1998d218a96b4691ad257110bb93c96b8a0fac75528e048756dc6a6699e3ac');
    expect(bytesHash(record.events.filter(e => e.tick < zyraCast))).toBe('0af712233f8e9ba43e8773ea5ade0c74b55185f258bee01302ce4aeab2bac321');
    expect(bytesHash([...expected.hashes])).toBe('9ea0a637210fba472aac794e29e38e003906f2632626c4b4a66c239286f6d2dc');
    const ended = record.events.filter(e => e.type === 'abilityEffectEnded');
    expect(ended).toHaveLength(3); // #739: was 4 (see above)
    const shift = (seq: number) => ended.filter(e => e.eventSeq! < seq).length;
    const renumber = (value: any): any => Array.isArray(value) ? value.map(renumber) : value && typeof value === 'object'
      ? Object.fromEntries(Object.entries(value).map(([key, x]) => [key, (key === 'eventSeq' || key === 'nextEventSeq') && typeof x === 'number' ? x - shift(x) : renumber(x)]))
      : value;
    const before690Events = record.events.filter(e => e.type !== 'abilityEffectEnded').map(renumber);
    expect(bytesHash(before690Events)).toBe('e09aa1349ec3d3f0206b0c7ed75872e047c08cf9e0e654cef76a0d0d987b502f');
    let replayed = structuredClone(record.initial); const before690Frames: [number, string][] = [[0, bytesHash(renumber(replayed))]];
    while (replayed.tick < record.endTick) { replayed = stepCombat(replayed).state; before690Frames.push([replayed.tick, bytesHash(renumber(replayed))]); }
    expect(bytesHash(before690Frames)).toBe('21665e9f85f42d419ab10b0698705b4e0949a9040d7f8cb8c377d9d3ebea1bf3');
    expect(bytesHash(renumber(expected.terminal))).toBe('27c51c78ea71caf8541c3baec788dd230583e7f3778dfcea706f397679b7ee58');
    // The record with #690 undone (its own ledger and nextEventSeq only; record.context belongs to earlier combats).
    const before690 = { ...record, events: before690Events, nextEventSeq: record.nextEventSeq - ended.length,
      eventHash: digestContent(before690Events), stateHash: digestContent(renumber(expected.terminal)) };
    // v26 卯足全力内容变化: content digest 9dc693dd → ed366cad in the record only (frames/events/terminal unchanged; was ccaed15a…).
    // v26 选秀 8 件散件必出: content digest ed366cad → 150d825d in the record only (frames/events/terminal unchanged; was b8cf8acd…).
    // 塞维卡三连/头奖 (2026-11-09): content digest 150d825d → c7f0a2f3 and loot a56b2c4a → b53841c0 in the record only (frames/events/terminal unchanged; was edfa8dc9…).
    // 塞维卡老虎机转完再出手 (2026-11-09): c7f0a2f3 → f37c6970 and loot b53841c0 → 9c98c8ef in the record only (was b73401ac…).
    // 14.24b 七项英雄数值 (2026-11-12): f37c6970 → db6dc9b6 in the record only; loot replay unchanged (was a11426bb…).
    // 回放格式 8→9 (2026-11-12, #628): db6dc9b6 → d94c78f1, version.replayFormatVersion 8 → 9, and every cast event gains
    // castIndex (branch for Jinx/Cassiopeia/Mel/Ambessa), which moves eventHash. Undo exactly those to reach the previous pins.
    const castFields = (_k: string, v: any) => v && typeof v === 'object' && !Array.isArray(v) && 'actionSeq' in v && 'targetIds' in v && 'completed' in v
      ? Object.fromEntries(Object.entries(v).filter(([key]) => key !== 'castIndex' && key !== 'branch')) : v;
    // #690 re-pin of this chain (2026-11-16, review option A, as #509 did here): it now starts from the record with #690
    // undone. Its three pins moved because the sniper golden was re-recorded in #690's epoch and record.context (round 32's
    // preparation, built from earlier combats that also gained abilityEffectEnded events) drifted with it, e.g.
    // roundResults[3].combatEventCount 877 -> 881 and earnedEvidence death.eventSeq. Were b73401ac…, b8cf8acd…, edfa8dc9….
    // Wind-up batch 2 re-pin of this chain (2026-11-16, as #690/#693): B9 itself fields none of batch 2's heroes, so its frames,
    // ledger and terminal are unchanged; the chain's pins and the record moved with record.context (round 32's preparation, built
    // from earlier combats where Tristana, Smeech, Dr. Mundo or Nunu fought). Were 107d51c6…, 9332c2b3…, 4a40a89b…, 5fcc287a….
    const before628 = JSON.parse(JSON.stringify(before690, castFields));
    before628.version = { ...before628.version, replayFormatVersion: 8 }; before628.eventHash = digestContent(before628.events);
    // #739 save/replay 9 -> 10: contentDigest d94c78f1 -> cf212873 in the record only; substitute it back first.
    // Landing batch: contentDigest cf212873 -> 2f642cc0 in the record only; substitute it back first.
    // Death-keyed rolls: contentDigest 2f642cc0 -> 6983672c in the record only; substitute it back first.
    // 玛尔扎哈门线 v1: contentDigest 6983672c -> 57428247 in the record only.
    // 黑默丁格火箭集火 v1: contentDigest 57428247 -> 31713f8c in the record only.
    // 斯维因吸取节奏 v2: contentDigest 31713f8c -> b74b81b0 in the record only.
    // 梅尔施法 v3: contentDigest b74b81b0 -> 1ca19aae in the record only.
    // 蔚奥莱连击 v1: contentDigest 1ca19aae -> 6130956b in the record only.
    // 金克丝飞弹 v1: contentDigest 6130956b -> 946379e4 in the record only.
    // 蔚砸地时刻 v2: contentDigest 946379e4 -> 36e7e2c1 in the record only.
    // 梅尔连发 v1: contentDigest 36e7e2c1 -> 57ffb53e in the record only.
    // 杰斯水晶连锁 v1: contentDigest 57ffb53e -> 33d330e9 in the record only.
    // 远程普攻前摇 v1: contentDigest 33d330e9 -> d6493c11 in the record only.
    // 蔚奥莱连击 v2: contentDigest d6493c11 -> 8bb37864 in the record only.
    // 塞薇卡重拳 v1: contentDigest 8bb37864 -> 64c5e278 in the record only.
    // 卡西奥佩娅主弹 v1: contentDigest 64c5e278 -> eb067864 in the record only.
    // 斯特卜治疗 v1: contentDigest eb067864 -> 85411c71 in the record only.
    // 金克丝大火箭镜像 v1: contentDigest 85411c71 -> 190a62ea in the record only.
    // 史密奇击杀后再跳 v2 与刀间隔 v1: contentDigest 190a62ea -> 8ba38fcc in the record only.
    // 图奇试验品比例 v1: contentDigest 8ba38fcc -> 02b6424a in the record only.
    // 金克丝大火箭落地拍数 v2: contentDigest 02b6424a -> c5c7e7d4 in the record only.
    // 卡蜜尔踢中时刻 v1: contentDigest c5c7e7d4 -> 260eba41 in the record only.
    // Heimerdinger rocket timing: contentDigest 260eba41 -> 758165f7 in the record only.
    // Jayce thrown crystals: contentDigest 758165f7 -> 1a9f76b3 in the record only.
    // Swain crows land: contentDigest 1a9f76b3 -> 2bbe3f6b in the record only.
    // Viktor storm and Sevika flame: contentDigest 2bbe3f6b -> 0d91e0c5 in the record only.
    // Silco jar and Caitlyn bombs landing: contentDigest 0d91e0c5 -> 4a9208d8 in the record only.
    const newer = JSON.stringify(before628).split('4a9208d8').join('0d91e0c5').split('0d91e0c5').join('2bbe3f6b').split('2bbe3f6b').join('1a9f76b3').split('1a9f76b3').join('758165f7').split('758165f7').join('260eba41').split('260eba41').join('c5c7e7d4').split('c5c7e7d4').join('02b6424a').split('02b6424a').join('8ba38fcc').split('8ba38fcc').join('190a62ea').split('190a62ea').join('85411c71').split('85411c71').join('eb067864').split('eb067864').join('64c5e278').split('64c5e278').join('8bb37864').split('8bb37864').join('d6493c11').split('d6493c11').join('33d330e9').split('33d330e9').join('57ffb53e').split('57ffb53e').join('36e7e2c1').split('36e7e2c1').join('946379e4').split('946379e4').join('6130956b').split('6130956b').join('1ca19aae').split('1ca19aae').join('b74b81b0').split('b74b81b0').join('31713f8c').split('31713f8c').join('57428247').split('57428247').join('6983672c').split('6983672c').join('2f642cc0').split('2f642cc0').join('cf212873').split('cf212873').join('d94c78f1').split('d94c78f1').join('db6dc9b6').split('db6dc9b6').join('f37c6970').split('f37c6970').join('c7f0a2f3').split('9c98c8ef').join('b53841c0');
    expect(bytesHash(JSON.parse(newer))).toBe('ff7c6475fc01697770c432e41ced1a82ffe752423c05ac85dbf4ebe3db8c9da7');
    const back = newer.split('c7f0a2f3').join('150d825d').split('b53841c0').join('a56b2c4a');
    expect(bytesHash(JSON.parse(back.split('150d825d').join('ed366cad')))).toBe('2d9e2c247457f269ee8a7b8c99e87ad5f33714cc01e378c34251ba1ab8a77f3e');
    expect(bytesHash(JSON.parse(back))).toBe('4d4368a58035bddcbd4a5a1bc2b3891d6b2bb2d6de447362ecf7ecd19f4aedc1');
    // #739 save/replay 9 -> 10: record.version carries replayFormatVersion 10 and contentDigest cf212873 (was d94c78f1), so the
    // record hash moves again (was 4a7302a1… with replay 9 / d94c78f1); the chain above substitutes both back, so its pins hold.
    // #795: the record's contentDigest is now the death-keyed rolls' digest, so the record hash moves (was bd21423e…, landing
    // batch); events and terminal below are unchanged.
    // #783: the record's contentDigest is now the Malzahar gate line's digest (6983672c -> 57428247), so the record hash moves
    // again (was 856e39a9…, #795); events and terminal below are unchanged.
    // #796: the record's contentDigest is now the Heimer focus digest (57428247 -> 31713f8c), so the record hash moves again
    // (was a77da78b…, #783); events and terminal below are unchanged.
    // #797: the record's contentDigest moves (31713f8c -> b74b81b0), so the record hash moves again (was 69a6c99c…); events and
    // terminal below are unchanged.
    // #798: the record's contentDigest moves (b74b81b0 -> 1ca19aae), so the record hash moves again (was c12c3ed6…); events and
    // terminal below are unchanged.
    // #808: the record's contentDigest moves (1ca19aae -> 6130956b), so the record hash moves again (was a1048c10…); events and
    // terminal below are unchanged.
    // #809: the record's contentDigest moves (6130956b -> 946379e4), so the record hash moves again (was d67282a6…); events and
    // terminal below are unchanged.
    // #811: the record's contentDigest moves (946379e4 -> 36e7e2c1), so the record hash moves again (was 677e1363…); events and
    // terminal below are unchanged.
    // #825: the record's contentDigest moves (36e7e2c1 -> 57ffb53e), so the record hash moves again (was 429d39f9…); events and
    // terminal below are unchanged.
    // #827: the record's contentDigest moves (57ffb53e -> 33d330e9), so the record hash moves again (was b3fbb7f1…); events and
    // terminal below are unchanged.
    // #877: the record's contentDigest moves (d6493c11 -> 02b6424a), so the record hash moves again (was 2f6f46bc…); events and
    // terminal below are unchanged.
    // #889: the record's contentDigest moves (02b6424a -> 260eba41), so the record hash moves again (was 92c951d4…); events and
    // terminal below are unchanged.
    // #901: the record's contentDigest moves (260eba41 -> 758165f7), so the record hash moves again (was 43970251…); events and
    // terminal below are unchanged.
    // #905: the record's contentDigest moves (758165f7 -> 1a9f76b3), so the record hash moves again (was 81d25591…); events and
    // terminal below are unchanged.
    // Swain/Viktor/Sevika rules: the record's contentDigest moves (1a9f76b3 -> 0d91e0c5), so the record hash moves again (was 147353fc…); events and
    // terminal below are unchanged.
    // Silco jar and Caitlyn bombs landing: the record's contentDigest moves (0d91e0c5 -> 4a9208d8), so the record hash moves again
    // (was 96b9d2e5…); events and terminal below are unchanged.
    expect(bytesHash(record)).toBe('95ee6b67b41d943ce91e3303036b35285a866a771b472e34f6b6b6eb1d591756');
    expect(bytesHash(record.events)).toBe('b715375998a1f0c40802bdd0f0ac546bf5a4b9ff58d09a03824b903d09d84c3a');
    expect(bytesHash(expected.terminal)).toBe('2354ee5cc34b974c22f93879af691c7c0023cf36ae6a3c9d94cc520caa734294');
    // An external JSON record is cold on each constructor, like browser fixtures.
    const imported = JSON.parse(originalBytes) as BattleRecord;
    const playback = new PlaybackSession(imported);
    const stepping = vi.spyOn(combat, 'stepCombat');
    expect(JSON.stringify(playback.seek(record.endTick).combat)).toBe(JSON.stringify(expected.terminal));
    expect(stepping).not.toHaveBeenCalled(); // cold validation already produced this authenticated state
    stepping.mockRestore();
    playback.seek(0); playback.play();
    for (let tick = 0; tick <= record.endTick; tick++) {
      const frame = tick === 0 ? playback.read() : playback.advance(50);
      expect(bytesHash(frame.combat), `frame ${tick}`).toBe(expected.hashes.get(tick));
      expect(frame.nextEventSeq).toBe(frame.combat.nextEventSeq);
    }
    // v26 fixture (edaa63dd): this round-32 board holds the Protective Shielding anomaly, whose
    // combat-start shields are emitted by the first step but labelled tick 0 ("initial programs finish
    // at tick 0", combat-s13.ts). The tick-0 frame is the pre-step state, so its ledger is the opening
    // prefix; the remaining tick-0 events must be exactly the first step's tick-0 events.
    const opening = record.initial.nextEventSeq!;
    expect(record.events.filter(e => e.tick === 0).slice(opening))
      .toEqual(stepCombat(structuredClone(record.initial)).events.filter(e => e.tick === 0));
    for (const tick of [record.endTick, 40, 39, 41, 0, 280, record.endTick - 1]) {
      const frame = playback.seek(tick);
      expect(bytesHash(frame.combat)).toBe(expected.hashes.get(tick));
      expect(JSON.stringify(frame.events)).toBe(JSON.stringify(tick === 0 ? record.events.slice(0, opening) : record.events.filter(e => e.tick <= tick)));
      expect(Object.isFrozen(frame.combat.units)).toBe(true);
    }
    playback.seek(0); playback.play();
    expect(playback.seek(record.endTick).playing).toBe(false);
    expect(JSON.stringify(imported)).toBe(originalBytes);
    expect(JSON.stringify(record)).toBe(originalBytes);
    expect(digestContent(expected.terminal)).toBe(record.stateHash);
    expect(digestContent(record.events)).toBe(record.eventHash);
    playback.seek(39); playback.play(); playback.setSpeed(4);
    const advanced = playback.advance(50);
    expect(advanced.tick).toBe(43); expect(bytesHash(advanced.combat)).toBe(expected.hashes.get(43));
    // Caller mutations cannot reach the retained proof/checkpoints.
    Object.assign(imported.initial, { tick: 999 });
    Object.assign(imported.events[0], { tick: 999 });
    expect(bytesHash(playback.seek(0).combat)).toBe(expected.hashes.get(0));
    expect(playback.seek(40).events[0].tick).toBe(0);
    playback.dispose();

    // A cached, recorder-owned proof follows the original stepping fallback.
    validateBattleRecord(record);
    const cached = new PlaybackSession(record);
    expect(JSON.stringify(cached.seek(record.endTick).combat)).toBe(JSON.stringify(expected.terminal));
    cached.dispose();
  }, 60_000);

  it('still performs complete event/hash/result validation and never trusts external freezing', () => {
    const record = fixture();
    const forged = structuredClone(record), events = forged.events as LedgerCombatEvent[];
    events[10] = { ...events[10], type: 'forged' } as unknown as LedgerCombatEvent;
    Object.assign(forged, { eventHash: digestContent(events) });
    expect(() => new PlaybackSession(deepFreeze(forged))).toThrow('事件缺失或内容错误');
    expect(() => new PlaybackSession({ ...record, stateHash: 'forged' })).toThrow('内容校验');
    expect(() => new PlaybackSession({ ...record, result: 'draw' })).toThrow('终点结果');
  }, 30_000);

  it('preserves native byte order for a canonically valid reordered opening', () => {
    const record = fixture();
    const initial = Object.fromEntries(Object.entries(record.initial).reverse()) as unknown as CombatState;
    const imported = structuredClone({ ...record, initial });
    const expected = stepCombat(structuredClone(initial)).state;
    const playback = new PlaybackSession(imported);
    expect(JSON.stringify(playback.seek(1).combat)).toBe(JSON.stringify(expected));
    playback.dispose();
  }, 30_000);
});
