import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { build, transform } from 'esbuild';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { assertNoPhaserFxUse, compactEntryStrings, trimPhaserRuntime } from '../vite-production-size';

const require = createRequire(import.meta.url);
const phaser = join(dirname(require.resolve('phaser/package.json')), 'src');
const source = (name: string) => readFileSync(join(phaser, name), 'utf8');
const execute = (code: string) => {
  const module = { exports: {} as { probe: () => string } };
  // Use the native structuredClone in the same realm as the generated module;
  // an injected clone in a vm would return objects with the wrong prototype.
  new Function('module', 'exports', code)(module, module.exports);
  return module.exports.probe();
};

describe('production representation preserves runtime semantics', () => {
  it('preserves keys, JSON, descriptors, inferred names, this, optional chains, getters and __proto__', async () => {
    const code = `
      module.exports.probe = () => {
        let reads = 0;
        const prototype = { inherited: true };
        const object = { __proto__: prototype, longProperty: 'longProperty',
          anotherProperty: function () { return this.longProperty; },
          get getterProperty() { reads++; return this.longProperty; } };
        const { 'longProperty': destructured } = object;
        const absent = null;
        const value = [object.longProperty, object['longProperty'], destructured,
          object.anotherProperty(), object.anotherProperty.name, object.anotherProperty?.(),
          object.getterProperty, object?.getterProperty, object['getterProperty'],
          absent?.longProperty, absent?.anotherProperty?.(), reads, Object.keys(object),
          Object.getPrototypeOf(object) === prototype, Object.getOwnPropertyDescriptor(object,'longProperty'),
          'nul\\0value', 'nul\\0value', 'nul\\0value', '中文🙂', '中文🙂', '中文🙂'];
        delete object.longProperty;
        value.push(Object.hasOwn(object, 'longProperty'), 'longProperty' in object);
        return JSON.stringify(value);
      };`;
    const compact = compactEntryStrings(code);
    expect(compact).not.toBe(code);
    expect(execute(compact)).toBe(execute(code));
    expect(execute((await transform(compact, { minify: true, target: 'es2022' })).code)).toBe(execute(code));
  });

  it('keeps import/export names, directives, prototype setters and destructuring keys literal', () => {
    const code = `"use strict";
      import { "longName" as local } from 'longName';
      export { local as "longName" }; export * from 'longName';
      const { 'longName': renamed } = { longName: 'longName' };
      const object = { '__proto__': null, '__long': 'longName' };
      const f = () => import('longName');
      console.log('longName', 'longName', 'longName', renamed, object, f);`;
    const compact = compactEntryStrings(code);
    for (const text of ['"use strict"', '"longName" as local', 'local as "longName"',
      "from 'longName'", "'longName': renamed", "'__proto__': null", "import('longName')"])
      expect(compact).toContain(text);
    const result = ts.transpileModule(compact, { reportDiagnostics: true,
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } });
    expect(result.diagnostics).toEqual([]);
  });

  it('avoids name collisions, leaves small inputs alone and rejects direct eval', () => {
    expect(compactEntryStrings('const answer = 42;')).toBe('const answer = 42;');
    const code = `const __sharedText0 = 4; module.exports.probe = () => JSON.stringify([
      __sharedText0, 'repeated-value', 'repeated-value', 'repeated-value']);`;
    expect(execute(compactEntryStrings(code))).toBe(execute(code));
    expect(() => compactEntryStrings("eval('source')")).toThrow('scope audit');
  });

  it('preserves complete content/loot digests, seeded matches, events, RNG and restore in a minified domain bundle', async () => {
    const result = await build({ stdin: { resolveDir: process.cwd(), contents: `
      import * as api from './src/simulation/match';
      import { serializeMatch, restoreMatch } from './src/simulation/serialization';
      import { canonicalContent, CONTENT_DIGEST } from './src/simulation/content';
      import { LOOT_REPLAY_DIGEST } from './src/simulation/loot-freeze';
      import { recomputeContentDigest } from './scripts/content-digest';
      import { recomputeLootReplayDigest } from './scripts/loot-replay-digest';
      export function probe() {
        const routes = [42, 554, 1, 2].map(seed => {
          let state = api.createMatch(seed); const events = [];
          for (let i = 0; i < 4; i++) {
            let result;
            if (state.phase === 'choice') {
              const c = state.pendingChoice;
              result = api.selectChoice(state, c.choiceId, c.generation, c.offers[0]);
            } else if (state.phase === 'preparation') result = api.startMatchCombat(state);
            else if (state.phase === 'settlement') result = api.nextRound(state, state.round);
            else if (state.phase === 'combat') result = api.stepMatch(state);
            else break;
            if ('ok' in result && !result.ok) throw Error(result.reason);
            state = result.state; events.push(...result.events);
          }
          const text = serializeMatch(state);
          return {state, events, serialized: text, restored: serializeMatch(restoreMatch(text))};
        });
        return canonicalContent({ CONTENT_DIGEST, LOOT_REPLAY_DIGEST,
          content: recomputeContentDigest(), loot: recomputeLootReplayDigest(), routes });
      }` }, bundle: true, write: false, platform: 'node', format: 'cjs' });
    const original = result.outputFiles[0].text;
    const compact = (await transform(compactEntryStrings(original), { minify: true, target: 'es2022' })).code;
    const before = execute(original), after = execute(compact);
    expect(after).toBe(before);
    const parsed = JSON.parse(after);
    // The minified bundle recomputes the same digests the server pins in
    // identity-constants.ts. v26 content replaced the v25 pins
    // (fnv1a32-utf16:f671ab88 content, fnv1a32-utf16:36ebfac2 loot; 2026-10-28 Starry Night).
    expect(parsed.content).toBe(parsed.CONTENT_DIGEST);
    expect(parsed.loot).toBe(parsed.LOOT_REPLAY_DIGEST);
    // v26 卯足全力内容变化 (2026-11-02): 9dc693dd → ed366cad.
    // v26 选秀 8 件散件必出 (2026-11-02): ed366cad → 150d825d.
    // 塞维卡三连/头奖 (2026-11-09): 150d825d → c7f0a2f3, loot a56b2c4a → b53841c0.
    // 塞维卡老虎机转完再出手 (2026-11-09): c7f0a2f3 → f37c6970, loot b53841c0 → 9c98c8ef.
    // 14.24b 七项英雄数值 (2026-11-12): f37c6970 → db6dc9b6.
    // 施法事件带 castIndex、回放格式 8→9 (2026-11-12, #628): db6dc9b6 → d94c78f1 (content-digest.ts covers replayFormatVersion).
    // 远程普攻命中才结算、存档/回放格式 9→10 (2026-11-19, #739): d94c78f1 → cf212873 (content-digest.ts covers M8_VERSION).
    // 技能落地结算批 (2026-11-20): cf212873 → 2f642cc0 (S13_COMBAT_RULES.skillLanding).
    // 死亡判定随机键 (2026-11-21): 2f642cc0 → 6983672c (S13_COMBAT_RULES.deathRollKeys).
    // 玛尔扎哈门线 v1 (2026-11-21): 6983672c → 57428247 (S13_COMBAT_RULES.malzaharGate).
    // 黑默丁格火箭集火 v1 (2026-11-21): 57428247 → 31713f8c (S13_COMBAT_RULES.heimerFocus).
    // 斯维因吸取节奏 v2 (2026-11-21): 31713f8c → b74b81b0 (S13_COMBAT_RULES.swainDrain).
    // 梅尔施法 v3 (2026-11-21): b74b81b0 → 1ca19aae (S13_COMBAT_RULES.melBarrage).
    // 蔚奥莱连击 v1 (2026-11-21): 1ca19aae → 6130956b (S13_COMBAT_RULES.violetCombo).
    // 金克丝飞弹 v1 (2026-11-21): 6130956b → 946379e4 (S13_COMBAT_RULES.jinxRocket).
    // 蔚砸地时刻 v2 (2026-11-21): 946379e4 → 36e7e2c1 (S13_COMBAT_RULES.viSlam).
    // 梅尔连发 v1 (2026-11-21): 36e7e2c1 → 57ffb53e (S13_COMBAT_RULES.melBolts).
    // 杰斯水晶连锁 v1 (2026-11-21): 57ffb53e → 33d330e9 (S13_COMBAT_RULES.jayceCrystals).
    // 远程普攻前摇 v1 (2026-11-21): 33d330e9 → d6493c11 (S13_COMBAT_RULES.rangedAttackWindup, rangedAttackWindupCancel).
    // 蔚奥莱连击 v2 (2026-11-24): d6493c11 → 8bb37864 (S13_COMBAT_RULES.violetCombo).
    // 塞薇卡重拳 v1 (2026-11-24): 8bb37864 → 64c5e278 (S13_COMBAT_RULES.sevikaPunch).
    // 卡西奥佩娅主弹 v1 (2026-11-24): 64c5e278 → eb067864 (S13_COMBAT_RULES.cassiopeiaBolt).
    // 斯特卜治疗 v1 (2026-11-24): eb067864 → 85411c71 (S13_COMBAT_RULES.stebHeal).
    // 金克丝大火箭镜像 v1 (2026-11-25): 85411c71 → 190a62ea (S13_COMBAT_RULES.jinxRocketMirror).
    // 史密奇击杀后再跳 v2 与刀间隔 v1 (2026-11-25): 190a62ea → 8ba38fcc (S13_COMBAT_RULES.smeechReleapAfterKill).
    // 图奇试验品比例 v1 (2026-11-28): 8ba38fcc → 02b6424a (S13_COMBAT_RULES.twitchExperimentShare).
    // 金克丝大火箭落地拍数 v2 (2026-12-01): 02b6424a → c5c7e7d4 (S13_COMBAT_RULES.jinxRocket).
    // 卡蜜尔踢中时刻 v1 (2026-12-01): c5c7e7d4 → 260eba41 (S13_COMBAT_RULES.camilleKick).
    // Heimerdinger rocket timing (2026-12-01): 260eba41 → 758165f7 (S13_COMBAT_RULES.heimerRocketTiming).
    // Jayce thrown crystals (2026-12-01): 758165f7 → 1a9f76b3 (S13_COMBAT_RULES.jayceCrystals).
    // Swain crows land (2026-12-01): 1a9f76b3 → 2bbe3f6b (S13_COMBAT_RULES.swainCrowLanding).
    // Viktor storm and Sevika flame (2026-12-01): 2bbe3f6b → 0d91e0c5 (S13_COMBAT_RULES.sevikaFlameFirst).
    // Card rules 1201 (2026-12-01): 0d91e0c5 → cfffc77d (S13_COMBAT_RULES.meleeStrikeWindup).
    // Jayce's crystals going off together (2026-12-09): cfffc77d → aec833e6 (S13_COMBAT_RULES.jayceCrystals).
    // Sett either side (2026-12-09): aec833e6 → 02645892 (S13_COMBAT_RULES.settEitherSide).
    // Silco jar and Caitlyn bombs landing (2026-12-09): 02645892 → 47049bed (S13_COMBAT_RULES.silcoJarLanding, caitlynBombLanding).
    // Junker King display events (2026-12-09): 47049bed → 139e2d63 (S13_COMBAT_RULES.junkerKingDisplay).
    expect(parsed.content).toBe('fnv1a32-utf16:139e2d63');
    expect(parsed.loot).toBe('fnv1a32-utf16:9c98c8ef');
    for (const route of parsed.routes) expect(route.restored).toBe(route.serialized);
  }, 120_000);
});

describe('Phaser specialization is bounded by the used APIs', () => {
  it('keeps the same seeded Math singleton and GetAdvancedValue results', () => {
    const mathFile = join(phaser, 'math/index.js'), mathRequire = createRequire(mathFile);
    const original = mathRequire(mathFile), previous = original.RND;
    const module = { exports: {} as typeof original };
    runInNewContext(trimPhaserRuntime(source('math/index.js'), 'math/index.js'), { module, require: mathRequire });
    const compact = module.exports;
    expect(compact.RandomDataGenerator).toBe(original.RandomDataGenerator);
    expect(Object.keys(compact).sort()).toEqual(['RandomDataGenerator', ...Object.keys(mathRequire('./const'))].sort());
    const get = (math: typeof original) => {
      const module = { exports: null as unknown as (o: object, key: string, fallback: unknown) => unknown };
      const localRequire = createRequire(join(phaser, 'utils/object/GetAdvancedValue.js'));
      runInNewContext(source('utils/object/GetAdvancedValue.js'), { module,
        require: (name: string) => name === '../../math' ? math : localRequire(name) });
      return module.exports;
    };
    try {
      original.RND = new original.RandomDataGenerator(['fixed-seed']);
      compact.RND = new compact.RandomDataGenerator(['fixed-seed']);
      for (const value of [[1, 2, 3], { randInt: [2, 20] }, { randFloat: [1, 2] }, 'literal', null])
        expect(get(compact)({ value }, 'value', 99)).toBe(get(original)({ value }, 'value', 99));
      expect(compact.RND.state()).toBe(original.RND.state());
    } finally { original.RND = previous; }
  });

  it('keeps empty FX component lifecycle and rejects engine drift or future game FX use', () => {
    const file = 'gameobjects/components/FX.js', localRequire = createRequire(join(phaser, file));
    const module = { exports: null as any };
    runInNewContext(trimPhaserRuntime(source(file), file), { module, require: localRequire });
    for (const isPost of [true, false]) {
      const object = { resetPostPipeline() {} }, fx = new module.exports(object, isPost);
      expect(fx.enabled).toBe(false); expect(fx.list).toEqual([]);
      fx.clear(); fx.destroy(); expect(fx.gameObject).toBeNull();
    }
    expect(() => trimPhaserRuntime(source('math/index.js') + '// changed', 'math/index.js')).toThrow('re-audit');
    for (const use of ['unit.preFX.addBloom()', 'unit["postFX"].addGlow()', 'unit.setPipeline("custom")', 'const {preFX} = unit'])
      expect(() => assertNoPhaserFxUse(use, 'fixture.ts')).toThrow('restore the full engine');
  });
});
