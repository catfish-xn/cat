# M9 S13 英雄与羁绊数据台账

> 素材路径与原始 JSON 摘录仅保存在本地备份；下文保留规则分析与来源定位。参见 [迁移清单](ASSET_PATH_MIGRATION.md)。

状态：**数据整理完成，历史证据缺口保留；未冻结为可运行目录。** 本分支仅新增、修订本文，不修改游戏代码、内容版本、digest、规则、测试、CI或部署。英文身份和描述来自已归档原件；未取得同版本中文原件，不把临时译名当官方名称。

## 1. 基线、证据与范围

| 项 | 记录 |
| --- | --- |
| 分支 | `data/m9-champions`；从新克隆的最新 `origin/main` 创建；不合并 |
| main基线 | `5aff440c702e7c8c665f05f0b419a9edbf9ea00f` |
| B1来源分支 | `feat/m8-b0-baseline` @ `877c59b2babc4c6abfccc62452075f3b0cbbd688` |
| 归档路径 | `src/simulation/content/source/s13-14.24b/raw/en_us.json.gz`（在上述B1提交；main未包含此文件，本文不把整个B1分支合入） |
| 上游固定地址 | [CommunityDragon 14.24 en_us.json](https://raw.communitydragon.org/14.24/cdragon/tft/en_us.json) |
| 原件 | 12,061,650 bytes；SHA-256 `c1237ba2441f932a1b9761ce12887ad21089dffbd3a8004671cc9cb82dfd5bd3` |
| gzip | 964,673 bytes；SHA-256 `7e0e2d41a806833f6f18e5752c0d5eea4fa3a74e75b61c1c54853de74c2ac5d2` |
| 取得时间 | 沿用B1 manifest：用户原下载时间 unknown；接收UTC 2026-10-07T02:50:39Z，归档UTC 02:52:29.147883。本文离线解压核验，不冒充新下载。 |
| 裁决政策 | B1 `provenance/source-policy.json` 与B1版 `M8_PLAN.md` §2.1.1；当前main的计划尚未含B1补充，本文明确沿用用户指定B1规则。 |
| 补丁证据 | [Riot 14.24（含12/10 A、12/11、12/17 B更新）](https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-14-24-notes/)；[Riot 14.23](https://teamfighttactics.leagueoflegends.com/en-gb/news/game-updates/teamfight-tactics-patch-14-23-notes/)；2026-10-07核对 |
| 本次审阅基线 | 台账 `74616d26780add9b52b321cd2844ba8b56e3e6ee`；B2冻结合同 `2632925b44404da754129d48b49a3ad23f0f7b7d`；2026-10-07用户审阅及范德尔M9裁决 |
| 实现对照 | main的 `units.ts`、`content/abilities.ts`、`content/traits.ts`、`source-manifest.ts`、`combat-s13*.ts`、`strategy-snapshot.ts`、`s13-rules.ts` |

### 1.1 选择器的实际边界

B1唯一 `setData[mutator=="TFTSet13"]` 位于 `/setData/1`：84条单位记录中，60条为 `TFT13_*`、费用1–5且有羁绊的英雄；其余24条为野怪、召唤物、道具等，不进入英雄数。不能仅按 `cost==1` 选英雄。

14.24官方新增Viktor、Mel、Warwick三名6费，基础mutator没有这些记录。为交付历史标准模式全部英雄，本文**在保持60条基础记录的同时，显式补充**同一字节档案 `/setData/8`、`mutator=="TFTSet13_Evolved"` 的三条新增记录与三条专属羁绊；共有84条单位、33条羁绊已逐对象比较完全一致。补充来源的标准玩法身份由上述官方6-COSTS段支持；它不是TURBO、PAIRS、PVEMODE或MacaoMode。**这是文档取证补充，不是暗改B1导入器选择器**；后续导入器扩展见Q01。

英雄：**63 = 60 + 3**；费用1/2/3/4/5/6分布 **14/13/13/12/8/3**；已实现19，新增44。羁绊：**29个常规/专属羁绊 + 8个强化解锁关系羁绊 = 37条**；已有5个的有限档位，24个常规/专属羁绊及8个解锁关系未实现。`TFT13_RammusTrait` 单独列入排除/待确认附录，不当成第38个已上线羁绊。Hero强化技能分支保留原数值证据，不算额外英雄，不因收录而授权实现强化。

### 1.2 裁决、单位与读法

- 数值优先级：**14.24 B（2024-12-17） > 14.24补丁（含12/10更正） > 14.24客户端 variables/effects > 14.23补丁**。先对齐单位和范围；已包含不二次叠加。描述定语义，variables/effects定数字；缺失的执行语义列unknown，不用0填补。
- 每英雄原记录块保留身份、费用、全羁绊、所有基础属性和完整 `ability.name/desc/variables`（含null、七槽浮点原值）；字段数值采用表在§2。原描述中的 `@...@` 和 `{{...}}` 保留，不能把未解析宏写成已求值公式。
- 英雄技能七槽原数组的1/2/3索引为1/2/3星；4星保留原索引4供后续研究，Singed的B更新明确覆盖4星。0/5/6槽只归档，不能当普通1星或自动外推。羁绊effects按minUnits/maxUnits解释，25000是开放上界标记；Emissary只有恰好1或4，不可用“>=1最高档”算法激活2/3个。
- 审阅值 `N(x)` 为十进制四位、ROUND_HALF_UP；明确比例×10000→Bps，百分数点×100→Bps，秒×20→50ms tick。例如Singed AttackSpeed=100是100百分数点→10000Bps，Sniper=18是1800Bps/hex，Camille AD系数2.3是23000Bps，DR=.55是5500Bps。AP点数/HP/AD/格数/次数不乘10000。单位不能仅按字段名字含Percent猜测；`TOOLTIPONLY`、hash键和未解释宏不作运行换算。
- 例：Caitlyn raw AD系数1.7999999523162842→N=1.8→18000Bps；AS .550000011920929→5500Bps；50ms攻速间隔ceil(20/.55)=37tick是项目离散化，不冒充源档整数。HP/AD升星1/1.8/3.24为main既有项目规则，本文基础stats是一星原记录，不扩充4星基础属性。
- HERO/Hero字段：强化分支，默认不激活；Experiment字段：实验条件分支，不能像旧slice一样永久丢弃；有明确模式标记和来源依据的Hyperroll/_HR、独立DU标记和PVE字段：其他模式，只保留不采用；不能用大小写不敏感的`DU`子串筛选`Duration`、`Reduction`、`Durability`等普通字段；null不等于0；哈希键及没有描述引用的字段：保留、待确认其活跃性/语义。本文不新批准任何项目约定。

### 1.3 审阅修订与字段适用性

修订对象固定为`74616d2`，合同依据固定为[B2 M8_RULES.md](https://github.com/catfish-xn/cat/blob/2632925/docs/M8_RULES.md)及[contracts.ts](https://github.com/catfish-xn/cat/blob/2632925/src/simulation/m8/contracts.ts)。**(a)已有冻结项目规则/表达可复用；(b)规划与选敌适配、保留内部接入边界；(c)M9新增规则、状态或生命周期系统。** (a)不代表所有新消费者已实现；(b)不授权扩充冻结的Effect、Trigger、目标或伤害类型枚举，也不表示M9执行政策已批准。

R1逐条复核原71个“其他模式”标签：70条误标涉及45名英雄，现归为**46 普通 + 3 实验 + 4 已取证改造周期 + 17 待绑定 = 70（其中17条保留unknown）**；证据写回各英雄字段表。在这71条中，仅`ASKillGainHyperroll`继续作为明确其他模式字段排除。原件JSON、指针、对象hash、七槽数组和补丁采纳数字均未改动。`unknown`表示未证实字段活跃性/绑定，不能据此删除描述已明确的技能效果；已有B2规则另列Q*-F，不重开批准。

## 2. 补丁字段核对与14.24b采纳值

原记录块始终未修改。下表按14.24→12/10 A更正→12/17 B排列；同一字段多行以最后适用阶段为最终值。客户端列每行始终是实际档案原值的N显示，完整浮点见各原记录。`覆盖`仅表示该阶段目标与原档不同，不表示每个历史中间目标都要重新写入：先确定最高优先级最终值，再比较原档。`已包含`意味着保持，不再次应用delta。例如Automata原件已经含12/10更正，不先回写14.24原公告70/150再改回60/140。英雄ability列默认为1/2/3星，Singed注明1–4星，Jinx只改索引3。trait括号为minUnits，单位随原字段/描述；AD/AP比率与点数不得混算。

| 公告阶段 | apiName / 字段 | 星级/档位 | 客户端原值 N | 该阶段目标值 | 与原档对照 |
| --- | --- | --- | --- | --- | --- |
| 14.24 | `TFT13_Morgana` / `ability.Damage` | [1,2,3] | [525,780,1300] | [525,780,1300]；AP伤害系数；按desc AP/100 | 已包含 |
| 14.24 | `TFT13_Trundle` / `ability.GainHealth` | [1,2,3] | [200,220,250] | [200,220,250]；HP或护盾系数；按desc AP/100 | 已包含 |
| 14.24 | `TFT13_Zyra` / `ability.AOEDamage` | [1,2,3] | [95,140,215] | [95,140,215]；AP伤害系数；按desc AP/100 | 已包含 |
| 14.24 | `TFT13_Camille` / `ability.HealPercent` | [1,2,3] | [0.33,0.33,0.33] | [0.3,0.3,0.3]；伤害转治疗比例；×10000→Bps | 覆盖 |
| 14.24 | `TFT13_Camille` / `ability.PercentAttackDamage` | [1,2,3] | [2.3,2.3,2.6] | [2.3,2.3,2.5]；AD系数；比例×10000→Bps | 覆盖 |
| 14.24 | `TFT13_Camille` / `ability.APDamage` | [1,2,3] | [30,45,70] | [30,45,70]；AP伤害系数；按desc AP/100 | 已包含 |
| 14.24 | `TFT13_RenataGlasc` / `ability.TargetDamage` | [1,2,3] | [310,465,700] | [310,465,700]；AP伤害系数；按desc AP/100 | 已包含 |
| 14.24 | `TFT13_Ziggs` / `ability.Damage` | [1,2,3] | [180,270,450] | [180,270,450]；AP伤害系数；按desc AP/100 | 已包含 |
| 14.24 | `TFT13_Ziggs` / `ability.MinibombDamage` | [1,2,3] | [90,135,200] | [90,135,200]；AP伤害系数；按desc AP/100 | 已包含 |
| 14.24 | `TFT13_Blitzcrank` / `ability.Shield` | [1,2,3] | [470,500,550] | [470,500,550]；HP或护盾系数；按desc AP/100 | 已包含 |
| 14.24 | `TFT13_Gangplank` / `ability.PercentAttackDamage` | [1,2,3] | [3.4,3.4,3.4] | [3.4,3.4,3.4]；AD系数；比例×10000→Bps | 已包含 |
| 14.24 | `TFT13_Beardy` / `ability.Shield` | [1,2,3] | [525,600,700] | [525,600,700]；HP或护盾系数；按desc AP/100 | 已包含 |
| 14.24 | `TFT13_FlyGuy` / `ability.Damage` | [1,2,3] | [80,120,180] | [80,120,180]；AP伤害系数；按desc AP/100 | 已包含 |
| 14.24 | `TFT13_FlyGuy` / `ability.Heal` | [1,2,3] | [220,240,270] | [220,240,270]；HP或护盾系数；按desc AP/100 | 已包含 |
| 14.24 | `TFT13_TwistedFate` / `ability.YellowDamage` | [1,2,3] | [230,345,535] | [230,345,535]；AP伤害系数；按desc AP/100 | 已包含 |
| 14.24 | `TFT13_TwistedFate` / `ability.BlueHeal` | [1,2,3] | [90,110,140] | [90,110,140]；HP或护盾系数；按desc AP/100 | 已包含 |
| 14.24 | `TFT13_Ambessa` / `ability.SlamDamageAD` | [1,2,3] | [5,5,12] | [5,5,12]；AD系数；比例×10000→Bps | 已包含 |
| 14.24 | `TFT13_Heimerdinger` / `ability.Damage` | [1,2,3] | [50,75,225] | [50,75,225]；AP伤害系数；按desc AP/100 | 已包含 |
| 14.24 | `TFT13_Vi` / `ability.Shield` | [1,2,3] | [280,325,1200] | [280,325,1200]；HP或护盾系数；按desc AP/100 | 已包含 |
| 14.24 | `TFT13_Vi` / `ability.PercentAttackDamage` | [1,2,3] | [6,6,12] | [6,6,12]；AD系数；比例×10000→Bps | 已包含 |
| 14.24 | `TFT13_Vi` / `ability.PercentAttackDamage_SecondaryDamage` | [1,2,3] | [1.8,1.8,5] | [1.8,1.8,5]；AD系数；比例×10000→Bps | 已包含 |
| 14.24 | `TFT13_Caitlyn` / `ability.PercentAttackDamage` | [1,2,3] | [1.8,1.8,7.5] | [1.8,1.8,7.5]；AD系数；比例×10000→Bps | 已包含 |
| 14.24 | `TFT13_Jayce` / `ability.PercentAttackDamage` | [1,2,3] | [5,5,20] | [5,5,20]；AD系数；比例×10000→Bps | 已包含 |
| 14.24 | `TFT13_Malzahar` / `ability.InfectionDamage` | [1,2,3] | [14,21,400] | [14,21,400]；AP伤害系数；按desc AP/100 | 已包含 |
| 14.24 | `TFT13_Blue` / `ability.Damage` | [1,2,3] | [350,500,700] | [350,500,700]；AP伤害系数；按desc AP/100 | 已包含 |
| 14.24 | `TFT13_Vex` / `ability.Damage` | [1,2,3] | [220,330,550] | [220,330,550]；AP伤害系数；按desc AP/100 | 已包含 |
| 14.24 | `TFT13_Akali` / `ability.SecondaryDamage` | [1,2,3] | [240,360,550] | [240,360,550]；AP伤害系数；按desc AP/100 | 已包含 |
| 14.24 | `TFT13_Zeri` / `ability.PercentAttackDamage` | [1,2,3] | [2,2,2] | [2,2,2]；AD系数；比例×10000→Bps | 已包含 |
| 14.24 | `TFT13_KogMaw` / `ability.DamageOnAttack` | [1,2,3] | [48,72,120] | [48,72,120]；AP伤害系数；按desc AP/100 | 已包含 |
| 14.24 | `TFT13_Swain` / `ability.Heal` | [1,2,3] | [240,300,380] | [240,300,380]；HP或护盾系数；按desc AP/100 | 已包含 |
| 14.24 | `TFT13_Swain` / `ability.HealPerSecond` | [1,2,3] | [70,90,125] | [70,90,125]；每秒治疗量，按AP/100缩放；G05＋G06 | 已包含 |
| 14.24 | `TFT13_Jinx` / `ability.ZapPercentAD` | [3] | [20] | [20]；AD系数 | 已包含 |
| 14.24 | `TFT13_Jinx` / `ability.FlameChompersPercentAD` | [3] | [20] | [20]；AD系数 | 已包含 |
| 14.24 | `TFT13_Nocturne` / `stats.attackSpeed` | 基础一星 | 0.8 | 0.8；攻击/秒 | 已包含 |
| 14.24 | `TFT13_Tristana` / `stats.attackSpeed` | 基础一星 | 0.75 | 0.75；攻击/秒 | 已包含 |
| 14.24 | `TFT13_Beardy` / `stats.mana` | 基础一星 | 90 | 90；最大法力 | 已包含 |
| 14.24 | `TFT13_FlyGuy` / `stats.mana` | 基础一星 | 170 | 170；最大法力 | 已包含 |
| 14.24 | `TFT13_Ambessa` / `stats.mana` | 基础一星 | 90 | 90；最大法力 | 已包含 |
| 14.24 | `TFT13_Caitlyn` / `stats.damage` | 基础一星 | 82 | 82；一星AD | 已包含 |
| 14.24 | `TFT13_Malzahar` / `stats.mana` | 基础一星 | 95 | 95；最大法力 | 已包含 |
| 14.24 | `TFT13_Gremlin` / `stats.damage` | 基础一星 | 70 | 70；一星AD | 已包含 |
| 14.24 | `TFT13_Corki` / `stats.damage` | 基础一星 | 65 | 65；一星AD | 已包含 |
| 14.24 | `TFT13_Rumble` / `ability.Flamethrower_Damage_Level1` | [1,2,3] | [30,30,30] | [30,30,30]；LevelN 档用于 N 星兰博（与描述一致） | 已包含 |
| 14.24 | `TFT13_Rumble` / `ability.Flamethrower_Damage_Level2` | [1,2,3] | [45,45,45] | [45,45,45]；LevelN 档用于 N 星兰博（与描述一致） | 已包含 |
| 14.24 | `TFT13_Rumble` / `ability.Flamethrower_Damage_Level3` | [1,2,3] | [600,600,600] | [600,600,600]；LevelN 档用于 N 星兰博（与描述一致） | 已包含 |
| 14.24 | `TFT13_Rumble` / `ability.SelfDestruct_ResistDamage_Level1` | [1,2,3] | [1.6,1.6,1.6] | [1.6,1.6,1.6]；LevelN 档用于 N 星兰博（与描述一致） | 已包含 |
| 14.24 | `TFT13_Rumble` / `ability.SelfDestruct_ResistDamage_Level2` | [1,2,3] | [2.4,2.4,2.4] | [2.4,2.4,2.4]；LevelN 档用于 N 星兰博（与描述一致） | 已包含 |
| 14.24 | `TFT13_Academy` / `effects.variables.PercentIncreaseSponsored` | [3,4,5,6] | [0.02,0.03,0.05,0.09] | [0.02,0.03,0.05,0.09]；最大HP/增伤比例 | 已包含 |
| 14.24 | `TFT13_Ambusher` / `effects.variables.CritDamage` | [2,3,4,5] | [0.1,0.2,0.25,0.25] | [0.1,0.2,0.25,0.25]；额外暴击倍率比例 | 已包含 |
| 14.24 | `TFT13_Ambusher` / `effects.variables.CritChance` | [2,3,4,5] | [0.25,0.35,0.45,0.55] | [0.25,0.35,0.45,0.55]；额外暴击概率比例 | 已包含 |
| 14.24 | `TFT13_Martialist` / `effects.variables.AD` | [2,4,6] | [0.1,0.45,0.6] | [0.1,0.45,0.6]；额外AD比例 | 已包含 |
| 14.24 | `TFT13_Hextech` / `effects.variables.Resists` | [2,4,6] | [25,60,140] | [25,70,150]；双抗点数 | 覆盖 |
| 14.24 | `TFT13_Hextech` / `effects.variables.MagicDamage` | [2,4,6] | [150,400,1100] | [150,450,1200]；固定魔法伤害 | 覆盖 |
| 14.24 | `TFT13_Crime` / `effects.variables.HealthPerSkip` | [3,4,5,6,7] | [20,60,110,160,220] | [20,60,110,160,220]；HP/跳过黑市 | 已包含 |
| 14.24 | `TFT13_Crime` / `effects.variables.ShimmerPerCombatStreaking` | [3,4,5,6,7] | [35,45,55,70,100] | [35,45,55,70,100]；Shimmer/连败战斗 | 已包含 |
| 14.24 | `TFT13_Warband` / `effects.variables.ADAPBase` | [2,4,6,9] | [0.18,0.25,0.4,1] | [0.18,0.25,0.4,1]；AD比例/AP显示比率 | 已包含 |
| 14.24 | `TFT13_Sorcerer` / `effects.variables.BaseAP` | [2,4,6,8] | [20,50,95,110] | [20,50,95,110]；AP点数 | 已包含 |
| 14.24 | `TFT13_Ambassador` / `effects.variables.GarenHealthPercent` | [1,4] | [0.12,0.12] | [0.12,0.12]；最大HP比例 | 已包含 |
| 14.24 | `TFT13_Pugilist` / `effects.variables.HealPercent` | [8] | [0.8] | [0.8]；最大HP比例 | 已包含 |
| 14.24 | `TFT13_Pugilist` / `effects.variables.TrueDamagePercent` | [8] | [0.4] | [0.4]；比例 | 已包含 |
| 14.24 | `TFT13_Rebel` / `effects.variables.PercentHealthTrigger` | [3,5,7,10] | [0.25,0.25,0.25,0.25] | [0.25,0.25,0.25,0.25]；队伍生命损失比例 | 已包含 |
| 14.24 | `TFT13_Rebel` / `effects.variables.ForceDuration` | [10] | [12] | [12]；秒 | 已包含 |
| 14.24 | `TFT13_Experiment` / `effects.variables.MaxHealth` | [7] | [300] | [300]；HP | 已包含 |
| 14.24 | `TFT13_Teamup_Geniuses` / `effects.variables.ReducedHeimerDamage` | [2] | [1.2] | [1.2]；强化解锁；比例 | 已包含 |
| A-12/10 | `TFT13_Warwick` / `stats.damage` | 基础一星 | 110 | 110；AD | 已包含 |
| A-12/10 | `TFT13_Hextech` / `effects.variables.Resists` | [2,4,6] | [25,60,140] | [25,60,140]；双抗点数 | 已包含 |
| A-12/10 | `TFT13_Hextech` / `effects.variables.MagicDamage` | [2,4,6] | [150,400,1100] | [150,400,1100]；固定魔法伤害 | 已包含 |
| A-12/10 | `TFT13_BloodHunter` / `effects.variables.EnemyHealthPercentThreshold` | [1] | [0.15] | [0.15]；严格低于该HP比例 | 已包含 |
| B-12/17 | `TFT13_Singed` / `ability.DR` | [1,2,3,4] | [0.5,0.5,0.6,0.7] | [0.5,0.5,0.55,0.6]；比例 | 覆盖 |
| B-12/17 | `TFT13_Red` / `stats.damage` | 基础一星 | 50 | 46；AD | 覆盖 |
| B-12/17 | `TFT13_Camille` / `stats.damage` | 基础一星 | 50 | 52；AD | 覆盖 |
| B-12/17 | `TFT13_Nocturne` / `stats.damage` | 基础一星 | 65 | 63；AD | 覆盖 |
| B-12/17 | `TFT13_Zeri` / `stats.damage` | 基础一星 | 45 | 48；AD | 覆盖 |
| B-12/17 | `TFT13_Beardy` / `stats.initialMana` | 基础一星 | 50 | 40；法力 | 覆盖 |
| B-12/17 | `TFT13_Beardy` / `stats.mana` | 基础一星 | 90 | 80；法力 | 覆盖 |
| B-12/17 | `TFT13_Ekko` / `ability.TargetDamage` | [1,2,3] | [290,435,1200] | [300,450,1200]；AP伤害系数；按desc AP/100 | 覆盖 |
| B-12/17 | `TFT13_Ekko` / `ability.SecondaryDamage` | [1,2,3] | [145,215,450] | [150,225,450]；AP伤害系数；按desc AP/100 | 覆盖 |
| B-12/17 | `TFT13_Silco` / `ability.MinionDamage` | [1,2,3] | [38,57,100] | [36,55,100]；AP伤害系数；按desc AP/100 | 覆盖 |
| B-12/17 | `TFT13_Malzahar` / `ability.InfectionDamage` | [1,2,3] | [14,21,400] | [15,22,400]；AP伤害系数；按desc AP/100 | 覆盖 |
| B-12/17 | `TFT13_Viktor` / `ability.LaserMagicDamage` | [1,2,3] | [70,175,2000] | [50,180,2000]；AP伤害系数；按desc AP/100 | 覆盖 |
| B-12/17 | `TFT13_Viktor` / `ability.LaserTrueDamage` | [1,2,3] | [35,90,1000] | [25,90,1000]；固定真实伤害；desc未标AP | 覆盖 |
| B-12/17 | `TFT13_Viktor` / `ability.SpellDamage` | [1,2,3] | [120,300,9999] | [100,300,9999]；AP伤害系数；按desc AP/100 | 覆盖 |
| B-12/17 | `TFT13_Martialist` / `effects.variables.AD` | [6] | [0.6] | [0.7]；比例 | 覆盖 |
| B-12/17 | `TFT13_Warband` / `effects.variables.PercentIncreasePerChest` | [2,4,6,9] | [0.03,0.03,0.03,0.03] | [0.05,0.05,0.05,0.05]；比例 | 覆盖 |
| B-12/17 | `TFT13_Sniper` / `effects.variables.PercentDamageIncrease` | [2,4,6] | [7,16,35] | [7,18,36]；百分数点/hex | 覆盖 |
| B-12/17 | `TFT13_Sorcerer` / `effects.variables.BaseAP` | [2,4,6,8] | [20,50,95,110] | [20,50,95,125]；AP点数 | 覆盖 |
| B-12/17 | `TFT13_MachineHerald` / `effects.variables.startingmana` | [1] | [4] | [3]；Chaos Energy；最大8 | 覆盖 |

### 2.1 有公告、无安全字段映射的补丁项

| 对象 | 14.24最终证据与处理 | 待确认 |
| --- | --- | --- |
| Black Rose / Sion | 4档阶段HP系数0.9/1.25/2/2.7/3.5；5档1.0/1.4/2.1/3/3.65；7档复活75%HP；5档解锁后的效果按治疗缺失生命处理，受重伤。12/10五档：护盾AP系数0.75、持续3s、眩晕1s。 | Q06：Sion候选记录已有PercentReviveHealth=.75、ShieldDuration=3、StunDuration=1（附录）；这些数字不是unknown。分档激活、实际成长与Shield星级/阶段映射尚缺，不能覆盖猜中的trait hash键。 |
| Sevika Jackpot | 14.24公告AD比例目标2.5；Sevika主desc的三条子技能仍为未展开宏。 | Q07：不能把Spell2/3_Bonus_*值4任意改为2.5；需实际子技能/Jackpot字段映射。 |
| Rumble 自毁升级3 | 公告20000%双抗=200倍，源SelfDestruct_ResistDamage_Level3为20。 | Q08：升级level/星级/内部额外乘数不明；前两级1.6/2.4和喷火30/45/600已匹配，最高自毁列conflict，不用20或200伪造已冻结答案。 |
| Gangplank 近战 | 14.24移除施法净化；B更新近战AD65。原stats AD50、armor0/MRnull/mana10是换形载体记录。 | Q02：近战AD65为已确定形态目标，不能覆盖全英雄共用stats并断言远程也65；不加入已移除净化。 |
| Enforcer(10) | 14.24没收排除非英雄和纹章；原desc概括所有敌方装备。 | Q09：数值依effects；执行资格依补丁；没收状态/归还时点仍需证据。 |
| Urgot实验加成 | 14.24实验位移为贴近目标；施法授予8%最大HP盾及20%AS，5s；不是仅开战/施法后才可贴近。 | Q04：普通技能与实验技能分开，移动策略仍需合同。 |
| Draven / Vander | 14.24明确斧头攻击能独立暴击；Vander强化击需要技能暴击授权。 | M9行为变更（已决定，见§3.4）：M9按14.24历史资格修正；B3继续遵守B2的basic-attack/basic，不修改冻结行为。 |
| Viktor / Zeri | 12/17修复8 Visionary不能额外获得资源。 | Q11：通用回蓝管线须加资格；不能从Viktor载体mana100/initialMana0反推Chaos Energy。 |
| Chem-Baron contraband | 12/17多件非法装备数值也改变，但属于特殊装备记录，不是英雄或trait数值字段。 | Q12：不把非法装备的盾/AD/AP/复活字段拼进Chem-Baron自身effects；黑市实现需另建完整特殊装备账本。 |
| Family / Junker King | 14.24 Family5显示劫掠进度；Junker King改造的周期由源NumRounds1Star=3支持。 | Q12：显示tracker不提供完整奖励池、价格与跨轮执行数据。 |

未用14.23数值覆盖任何已存在的14.24字段。14.23仅用于定位旧改动/缺失证据线索；例如旧Elise后排改动并不能证明原件未归档的整个后排技能和属性最终无后续变更。

## 3. 与main已实现19英雄、5羁绊的差异

### 3.1 19英雄字段逐项比较

比较cost、HP/AD/armor/MR/range/initialMana/maxMana、N(AS)对应baseAttackSpeedBps、ceil(20/N(AS))间隔、现有每个技能变量三元组与最终采纳值。源普攻crit25%/倍率1.4与main全局2500Bps/14000Bps对齐；默认AP100是main现有全局规则，不是每英雄stats里的原始字段。没有把“已导入系数相同”称为整个技能已还原。

| 现有ID / apiName | 基础属性/费用 | 已导入1–3星系数 | 缺失羁绊 | 原档有、运行未导入的变量 |
| --- | --- | --- | --- | --- |
| darius / `TFT13_Darius` | 一致 | 一致（4字段） | Conqueror | 无 |
| irelia / `TFT13_Irelia` | 一致 | 一致（4字段） | Rebel | HERODashNum、HEROBaseDashDamage、HEROAttackSpeed、HEROSpellAPBase |
| lux / `TFT13_Lux` | 一致 | 一致（4字段） | Academy | 无 |
| maddie / `TFT13_Shooter` | 一致 | 一致（5字段） | Enforcer | 无 |
| zyra / `TFT13_Zyra` | 一致 | 一致（4字段） | Experiment | ExperimentTrueDamage、ExperimentDuration |
| leona / `TFT13_Leona` | 一致 | 一致（3字段） | Academy | 无 |
| vander / `TFT13_Prime` | 一致 | 一致（4字段） | Family | HEROSpellDuration、HEROBonusDamage、HEROSplashPerc、HEROStunDuration、HEROManaIncrease |
| rell / `TFT13_Rell` | 一致 | 一致（5字段） | Conqueror、Visionary | 无 |
| tristana / `TFT13_Tristana` | 一致 | 一致（3字段） | Emissary | ASKillGainHyperroll |
| urgot / `TFT13_Urgot` | 一致 | 一致（4字段） | Experiment、Pit Fighter | ExperimentPercentHealthShield、ExperimentAttackSpeed、ExperimentDuration |
| loris / `TFT13_Beardy` | 一致 | 一致（4字段） | Enforcer | 无 |
| ezreal / `TFT13_Ezreal` | 一致 | 一致（3字段） | Academy、Rebel | 无 |
| scar / `TFT13_FlyGuy` | 一致 | 一致（4字段） | Firelight | 无 |
| kogmaw / `TFT13_KogMaw` | 一致 | 一致（5字段） | Automata | 无 |
| nami / `TFT13_Nami` | 一致 | 一致（4字段） | Emissary | 无 |
| corki / `TFT13_Corki` | 一致 | 一致（7字段） | Scrap | 无 |
| garen / `TFT13_Garen` | 一致 | 一致（6字段） | Emissary | PassiveDamagePercent |
| zoe / `TFT13_Zoe` | 一致 | 一致（3字段） | Rebel | 无 |
| caitlyn / `TFT13_Caitlyn` | 一致 | 一致（8字段） | Enforcer | 无 |

结果：19/19基础属性及已导入三元组一致，字段数值差异0；19/19至少缺一项羁绊。Loris raw 50/90→B的40/80已在main落实。原档中的Hero强化变量、其他模式变量和null变量被排除是范围边界；实验变量被排除则会影响未来全羁绊，必须恢复为条件机制。

### 3.2 五个羁绊的档位与数值

| apiName / 现有ID | main已实现 | 14.24b台账目标 | 差异 |
| --- | --- | --- | --- |
| TFT13_Titan / sentinel | 2/4：全队12/25，成员额外24/50（合计36/75）双抗 | 2/4/6：全队12/25/42，成员合计36/75/126双抗 | 现有档一致；缺6档（成员额外84）；triple依desc，不把hash键2当成总倍率。 |
| TFT13_Martialist / artillerist | 2/4：AD10%/45%；每5攻击125%AD范围火箭 | 2/4/6：AD10%/45%/70%；5/5/4次，125%/125%/250%AD | 现有档一致；缺6档，B覆盖6档AD60%→70%。 |
| TFT13_Sniper / sniper | 只有2档：7%/hex | 2/4/6：7/18/36百分数点/hex；6档+5射程 | 2档一致；缺4/6档；B覆盖原16/35→18/36。 |
| TFT13_Watcher / watcher | 2/4：基础15/25%，当前HP>50%时30/45% | 2/4/6：基础15/25/35%，HP>50%时30/45/50% | 现有档一致；缺6档；严格>50%，不是>=。 |
| TFT13_Sorcerer / sorcerer | 2/4：全队AP10，成员额外10/40（合计20/50） | 2/4/6/8：成员总AP20/50/95/125，全队AP10；8档技能降目标伤害25%，3s | 现有档一致；缺6/8档及8档降伤；B覆盖8档110→125。 |

### 3.3 已实现技能语义与全量数据的边界

| 对象 | 已实现行为 / 限制 | 全量需求或待确认 | main依据 |
| --- | --- | --- | --- |
| 全部19 | 固定三元组、M5六角线/锥形、技能默认不暴击 | 现有1–3星、50ms及19技能表达已冻结；新增4星/Hero、逐包新资格和全羁绊按最小范围登记；不沿用No spell critical strikes当历史事实 | `content/source-manifest.ts`、`s13-rules.ts` |
| Irelia | 衰减盾；盾清零也提前执行ireliaEnd；邻格范围 | B2 §14/A03已冻结60tick衰减、真实吸收、耗尽/到期下一规划爆发及近身范围；历史“周围和前方”仍不等于现有几何，不重开项目确认 | `combat-s13.ts`、`combat-s13-abilities.ts` |
| Maddie | 6发固定偏移0/4/9/13/18/23tick、24tickchannel、最远目标和路径拦截 | B2 §14已冻结24tick引导和6发偏移及失效回退；来源1.15s=23tick不自动替换现有离散时序；M9新增时序政策另列 | `combat-s13-abilities.ts` |
| Darius | 4次20tick流血，整数余数分配、同源同目标替换 | B2 §14已冻结20/40/60/80tick、余数分配和同源同目标替换；历史文案未证明全部边界，不影响项目合同已定 | `combat-s13-abilities.ts` |
| Lux | 最低当前HP友军盾及下一攻击魔法包；没有DamageReduction效果 | B2 §14已冻结绝对HP→距离→ID排序、80tick盾和ArmedAttack；DamageReduction字段未引用，历史活跃性unknown，不新增减伤 | `combat-s13-abilities.ts` |
| Zyra | 主目标晕、两名最近敌人副伤 | B2 §14距持有者、excludePrimary和列表顺序已冻结；没有实验真伤，实验资格/效果另列Q04 | `combat-s13-abilities.ts` |
| Tristana | 致命主包一次、额外HP过量才弹射；找到新敌人才+125Bps永久AD；次tick弹射不二次减伤 | B2 §14/A02已冻结一次溢出、下一tick固定目标及提交时成长；Match持久化已有，不写成从零新增；ASKillGain不能当AS增长 | `combat-s13.ts`、`strategy-snapshot.ts` |
| Urgot | 爆炸+20%减甲6s | 没有实验位移/盾/AS条件分支 | `combat-s13-abilities.ts` |
| Rell | 线伤、双向偷抗60s | B2 §14及§15 R4已冻结transfer-stat、独立来源/持续、下一tick生效与敌死不撤回；历史公式证据缺口另列Q14-D，不重开冻结规则 | `combat-s13-abilities.ts` |
| Leona | DR×AP后限100%，到期邻格伤害 | 常规系数一致；B2 §14已冻结60tick、同源替换、控制继续/死亡取消；既有上限仍按项目规则 | `combat-s13-abilities.ts` |
| Vander | 停止攻击2.5s、抗性、下一物理攻击；队友cost<=2计数 | B2 §14冻结50tick引导、低费友军取样和下一击basic-attack/basic；M9按用户决定另作历史暴击资格变更（§3.4），B3不得修改 | `combat-s13-abilities.ts`、`strategy-snapshot.ts` |
| Kog'Maw | 永久AS+25%，每3次cast加1射程、攻击魔法包 | B2 §14/A12已冻结本场累计AS和每3cast加1hex；Duration=60不截断本场增益；MaxAS活跃性/单位仍unknown，不仅据20判20% | `combat-s13-abilities.ts` |
| Scar | 最近3目标晕/伤及自疗 | 普通技能最近3目标/眩晕及自疗已冻结；Firelight周期位移S01与累计承伤治疗S05/G06未实现，见§4.2 | `combat-s13-abilities.ts` |
| Ezreal | 邻格群伤后中心另一个包 | B2 §14冻结范围包与主目标追加包分列、允许重复主目标；历史是否总值的证据另列Q03-D，不阻塞已有表达 | `combat-s13-abilities.ts` |
| Loris | 邻格转伤；盾到期锥形被实现为离当前最近敌人1格范围；转移仅一次 | B2 §14冻结80tick盾/分担、最低ID保护者、一次转伤不重减伤和最近敌1格爆发，盾耗尽不提前爆发；历史扇形/完整归因证据另列 | `combat-s13.ts`、`combat-s13-abilities.ts` |
| Nami | 最多4命中、不重复单位、3格跳转 | B2 §14已冻结初次+3跳、上一目标中心3格与去重；TimesHitTarget历史字段活跃性unknown，不重开已有去重 | `combat-s13-abilities.ts` |
| Corki | 每tick一弹、邻域轮转分配、每7弹倍率7、固定偷甲；没有规则侧移 | B2 §14已冻结21/21/35弹、偏移n、目标优先及2格ID轮转、每7弹×7、下一tick平减甲；侧移归S01新系统，不重开旧分配 | `combat-s13-abilities.ts` |
| Garen | 每个有效伤害action聚合后回HP（非每包）；HP/AP盾 | B2 §14已冻结owner/action汇总positive-hp-damage、仍存活才自疗、仅盾伤不给治疗；null保留，无Emissary共享 | `combat-s13.ts`、`content/source-manifest.ts` |
| Zoe | 主目标/最远副目标/返回主目标，多轮副目标去重 | B2 §14已冻结4格内最远未命中副目标、返回主目标及循环次数；历史额外分支证据不足不等于该合同待决定 | `combat-s13-abilities.ts` |
| Caitlyn | 随机敌人作圆心，4/20发分配5s；心点头击、双抗削减60s | B2 §14已冻结100tick、floor偏移、每发1词、存活敌ID排序后modulo中心和共用中心；历史敌簇/前排偏好、BonusSearchRange证据另列，B3不改抽样 | `combat-s13-abilities.ts` |

上述项目行为依据B2冻结合同§14/§15，不因历史证据尚未齐全而再次要求批准。新增英雄的几何/时序以及历史对齐变更单独登记；本次不修改任何游戏行为。

### 3.4 M9行为变更：范德尔暴击资格（已决定）

**用户2026-10-07决定：M9按14.24历史规则修正范德尔强化击，B3继续遵守B2不改。** 当前B2强化击替换整个普攻包，沿`basic-attack/basic`暴击：没有技能暴击授权也可能暴击。M9目标是强化击需要技能暴击授权；无授权时不能暴击，获得授权后按技能资格计算。14.24公告明确区别德莱文斧头无需该授权，不能同时改为同一种资格。

这是已批准的M9行为变更，不是待裁决Q10项，也不是B3第三批接入机制时可顺手修正的合同。M9实现时须另行同步规则/内容版本、digest、每包资格与独立验收例（至少无授权/有授权，及德莱文对照）；具体delivery合同在M9实现阶段明确，不能在本文伪称已改代码。

## 4. 每个技能的通用机制需求

下面是人工对照desc/补丁的**实施需求分析**，不冒充客户端已经给出通用执行图。每个英雄一行，计入其被动、选中形态与条件实验加成；换形缺失后排技能仅注明依赖，不伪造后排数值。G08计主动施法接入需求（Viktor需要M9专属资源系统，当前冻结G08没有特殊资源接口）；G03计伤害包暴击资格审阅，不等于这些包默认能暴击；G05计周期/多发/延时，不把所有带持续时间的状态都算周期任务。G09计非单纯主动施法的攻击、命中、击杀、盾储能、施法计数等触发。G11没有已证实的原生技能消费者，位移和复活不冒充不可选中。G12没有普通技能直接生成临时装备的证据；Scrap/Academy/Enforcer属于羁绊需求，不计技能。

| 英雄 / apiName | 技能名 | G01–G12需求 | 复用与扩展索引（见§4.2/§4.3） |
| --- | --- | --- | --- |
| Amumu / `TFT13_Amumu` | Obsolete Technology | G02, G03, G05, G09, G10 | FD01(c)：固定承伤扣减阶段，G02尚未覆盖 |
| Powder / `TFT13_Blue` | Misfit Toy | G01, G02, G03, G04, G05, G08, G10 | P01(b)：最大敌群规划 |
| Darius / `TFT13_Darius` | Decimate | G02, G03, G05, G06, G08, G10 | 无已识别扩展 |
| Draven / `TFT13_Draven` | Spinning Axes | G02, G03, G08, G09 | S09 |
| Steb / `TFT13_Fish` | Field Medicine | G02, G03, G06, G08, G09, G10 | S05 |
| Irelia / `TFT13_Irelia` | Defiant Dance | G02, G03, G05, G07, G08, G09, G10 | S05 |
| Lux / `TFT13_Lux` | Prismatic Barrier | G02, G03, G07, G08, G09, G10 | S09 |
| Morgana / `TFT13_Morgana` | Tormented Soul | G02, G03, G05, G07, G08, G10 | P01(b)：未诅咒目标资格与回退 |
| Violet / `TFT13_Red` | 1-2-3 Combo | G02, G03, G04, G05, G08 | 无已识别扩展 |
| Maddie / `TFT13_Shooter` | Fan the Hammer | G02, G03, G05, G08, G10 | 无已识别扩展 |
| Singed / `TFT13_Singed` | Dangerous Mutations | G01, G05, G08, G09, G10 | P01(b)：本轮伤害最多友军、4秒攻速衰减 |
| Trundle / `TFT13_Trundle` | Desperate Chomp | G01, G02, G03, G06, G08 | 无已识别扩展 |
| Vex / `TFT13_Vex` | Looming Darkness | G02, G03, G05, G08, G10 | 无已识别扩展 |
| Zyra / `TFT13_Zyra` | Grasping Roots | G02, G03, G04, G05, G08, G10 | S11 |
| Akali / `TFT13_Akali` | Shuriken Flip | G01, G02, G03, G04, G05, G08 | S01 |
| Camille / `TFT13_Camille` | Adaptive Strike | G02, G03, G06, G08 | S07 |
| Leona / `TFT13_Leona` | Eclipse | G01, G02, G03, G05, G08, G10 | 无已识别扩展 |
| Nocturne / `TFT13_Nocturne` | Overdrive Blades | G02, G03, G05, G08, G09, G10 | 无已识别扩展 |
| Vander / `TFT13_Prime` | Hound of the Underground | G01, G02, G03, G05, G08, G09, G10 | S09 |
| Rell / `TFT13_Rell` | Shattering Strike | G01, G02, G03, G04, G07, G08, G10 | S05 |
| Renata Glasc / `TFT13_RenataGlasc` | Loyalty Program | G02, G03, G05, G07, G08, G10 | 无已识别扩展 |
| Sett / `TFT13_Sett` | Facebreaker | G01, G02, G03, G04, G08, G10 | S01 |
| Tristana / `TFT13_Tristana` | Draw a Bead | G01, G02, G03, G08, G09, G10 | S05, S06 |
| Urgot / `TFT13_Urgot` | Corrosive Charge | G01, G02, G03, G04, G07, G08, G09, G10 | S01, S11 |
| Vladimir / `TFT13_Vladimir` | Transfusion | G02, G03, G06, G08 | 无已识别扩展 |
| Zeri / `TFT13_Zeri` | Living Battery | G02, G03, G09, G10 | S09 |
| Ziggs / `TFT13_Ziggs` | Bomb Full of Bombs | G02, G03, G08, G10 | S04 |
| Loris / `TFT13_Beardy` | Piltover Bulwark | G02, G03, G05, G07, G08, G10 | S05 |
| Blitzcrank / `TFT13_Blitzcrank` | Static Field | G01, G02, G03, G05, G07, G08, G09, G10 | S05 |
| Cassiopeia / `TFT13_Cassiopeia` | Thorned Miasma | G02, G03, G08, G09, G10 | 无已识别扩展 |
| Renni / `TFT13_Chainsaw` | Sludgerunner's Smash | G02, G03, G04, G05, G06, G08, G10 | 无已识别扩展 |
| Ezreal / `TFT13_Ezreal` | Essence Flux | G02, G03, G08, G10 | 无已识别扩展 |
| Scar / `TFT13_FlyGuy` | Sumpsnipe Surprise | G02, G03, G04, G06, G08, G10 | 技能自身无新增扩展；羁绊Firelight见S01/S05/G06 |
| Gangplank / `TFT13_Gangplank` | Harvest from Flames | G01, G02, G03, G06, G08, G10 | S03 |
| Smeech / `TFT13_Gremlin` | Scrap Hacker | G01, G02, G03, G05, G08, G09, G10 | S01；P01(b)：装备最少敌人规划 |
| Kog'Maw / `TFT13_KogMaw` | Upgrading Barrage Module | G01, G02, G03, G08, G09 | S09 |
| Nami / `TFT13_Nami` | Ocean's Ebb | G02, G03, G08, G10 | 无已识别扩展 |
| Nunu & Willump / `TFT13_NunuWillump` | ZOMBIE POWER!! | G01, G02, G03, G05, G08, G09, G10 | S11 |
| Swain / `TFT13_Swain` | Demonic Ascension | G02, G03, G05, G06, G08, G09, G10 | S03 |
| Twisted Fate / `TFT13_TwistedFate` | Wild Cards | G02, G03, G04, G06, G08, G10 | P01(b)：最大圆形敌群规划 |
| Ambessa / `TFT13_Ambessa` | Unrelenting Huntress | G01, G02, G03, G04, G06, G08, G09, G10 | S01, S09 |
| Corki / `TFT13_Corki` | Broadside Barrage | G01, G02, G03, G04, G05, G08, G09, G10 | S01 |
| Dr. Mundo / `TFT13_DrMundo` | Maximum Dosage | G01, G02, G03, G05, G06, G08, G09, G10 | S11 |
| Ekko / `TFT13_Ekko` | Splitting Seconds | G01, G02, G03, G04, G05, G08, G10 | 无已识别扩展 |
| Elise / `TFT13_Elise` | Cocoon | G02, G03, G04, G06, G08, G10 | S01, S02, S03 |
| Garen / `TFT13_Garen` | Demacian Justice | G02, G03, G06, G07, G08, G09, G10 | 无已识别扩展 |
| Heimerdinger / `TFT13_Heimerdinger` | PROGRESSSSS! | G02, G03, G08, G09, G10 | S04 |
| Illaoi / `TFT13_Illaoi` | Test of Spirit | G01, G02, G03, G05, G06, G08, G10 | S05 |
| Silco / `TFT13_Silco` | Canned Monstrosity | G02, G03, G05, G08, G10 | S02 |
| Twitch / `TFT13_Twitch` | Spray and Pray | G01, G02, G03, G05, G08, G09, G10 | S04, S09, S11 |
| Vi / `TFT13_Vi` | Wrecking Crew | G02, G03, G04, G07, G08, G10 | S01 |
| Zoe / `TFT13_Zoe` | Paddle Star! | G02, G03, G08, G10 | 无已识别扩展 |
| Caitlyn / `TFT13_Caitlyn` | Air Raid | G01, G02, G03, G04, G05, G08, G09, G10 | S04 |
| Jayce / `TFT13_Jayce` | Special Delivery | G02, G03, G04, G07, G08, G09, G10 | S01, S02, S03 |
| Jinx / `TFT13_Jinx` | Ruin Everything | G01, G02, G03, G04, G08, G09, G10 | S09 |
| LeBlanc / `TFT13_LeBlanc` | The Chains of Fate | G01, G02, G03, G05, G08, G09, G10 | S05, S09 |
| Sevika / `TFT13_Lieutenant` | Beat the Odds | G01, G02, G03, G04, G05, G07, G08, G09, G10 | S01, S04, S08, S12 |
| Malzahar / `TFT13_Malzahar` | Call of the Machine | G02, G03, G04, G05, G08, G09, G10 | S05 |
| Mordekaiser / `TFT13_Mordekaiser` | Grasp of the Iron Revenant | G01, G02, G03, G04, G06, G08, G09, G10 | S01, S09 |
| Rumble / `TFT13_Rumble` | The Equalizer | G01, G02, G03, G04, G05, G06, G08, G09, G10 | S12 |
| Mel / `TFT13_MissMage` | Conduit of Magic | G02, G03, G05, G07, G08, G09, G10 | S01, S05, S06, S13 |
| Viktor / `TFT13_Viktor` | Chaos Storm | G01, G02, G03, G04, G05, G08, G09, G10 | S09, S10 |
| Warwick / `TFT13_Warwick` | Blood Hunt | G01, G02, G03, G04, G05, G06, G08, G09, G10 | S01, S08, S11 |

### 4.1 覆盖统计（每技能对每机制最多计1次）

| 机制 | 63英雄技能需求数 | 60基础 / 3补充 | 说明 |
| --- | --- | --- | --- |
| G01 | 29 | 27 / 2 | 属性/条件修饰；不把阿木木固定减伤当属性flat |
| G02 | 62 | 59 / 3 | 物理/魔法/真实伤害包 |
| G03 | 62 | 59 / 3 | 逐包暴击资格 |
| G04 | 24 | 22 / 2 | 状态/削减/控制 |
| G05 | 35 | 32 / 3 | 周期/延时/多发；含辛吉德衰减规划需求 |
| G06 | 18 | 17 / 1 | 治疗/吸血 |
| G07 | 13 | 12 / 1 | 护盾/吸收/到期 |
| G08 | 61 | 58 / 3 | 施法接入需求；Viktor专属资源尚未覆盖 |
| G09 | 34 | 31 / 3 | 有限触发/计数/ICD |
| G10 | 56 | 53 / 3 | 区域/多目标/位置 |
| G11 | 0 | 0 / 0 | 不可选中/仇恨/清除 |
| G12 | 0 | 0 / 0 | 临时装备授予/撤销 |

### 4.2 机制复用与扩展需求（按子能力分类）

下表使用§1.3的(a)/(b)/(c)，同一个S编号按子能力拆行；“可复用”指冻结表达/既有行为，并不代表新英雄已施工或历史完全等价。消费者包含技能与羁绊，羁绊不重复加入§4.1技能计数。

| 编号 / 子能力 | 分类 | 消费者 | 冻结能力、扩展与证据边界 |
| --- | --- | --- | --- |
| S01 规则位移、击退、拉拽 | (c) | Akali、Sett、Urgot、Smeech、Ambessa、Corki、Elise、Vi、Jayce、Sevika、Mordekaiser、Mel、Warwick；Firelight、Quickstriker | 需要权威坐标、占格、移动/飞行状态、碰撞和不可移动资格；G10攻击路径可复用，但不是移动单位命令。 |
| S02 召唤、放置、复活 | (c) | Elise、Silco、Jayce；Black Rose/Sion | 实例身份、所有权、容量、创建/退出、死亡/复活生命周期；G11清仇恨不等于复活；召唤物属性/技能缺口见Q02/Q05/Q06。 |
| S03 前后排镜像与开战取样 | (a) | Gangplank、Swain、Elise、Jayce；Form Swapper | 已有位置判断及开战取样可复用。 |
| S03 双套目录与形态结果 | (c) | 同上 | 双套属性、技能和选定形态状态需M9系统；Q02阻塞完整双形态，位置已知不能补造属性。 |
| S04 凯特琳现有随机中心 | (a) | Caitlyn | B2 §14冻结存活敌ID排序、每发1战斗词、modulo中心；共用一次选区，B3保持不变。 |
| S04 其他目标/技能/权重规划 | (b) | Ziggs、Heimerdinger、Twitch、Sevika；High Roller | 候选集合、显式战斗RNG、抽样政策与有限AbilityPlan分开；规划后可交fixed目标；不借G12装备流，预览/失败/恢复不重抽。Sevika数据缺口统一Q07。 |
| S05 吸收、偷抗、分担、溢出 | (a) | Irelia、Rell、Loris、Tristana | 盾真实吸收、transfer-stat、一次分担和继承溢出已有冻结表达/项目规则，沿§3.3和B2 §14。 |
| S05 金额累计与结果取样 | (b) | Blitzcrank、Mel、Illaoi；Automata、Firelight（Zeri/Scar/Ekko消费者） | 接入absorbed/hpDamage/overkill/actual等权威金额与来源；Firelight自上次突进累计承伤→按20%/33%/40%治疗，周期6秒，复用G06；账本口径、清零/恢复/取样政策待提出。Illaoi汲取的跨目标结果取样与基础属性修饰分开。 |
| S05 治疗分享、链接成员、感染传播 | (c) | Steb、LeBlanc、Malzahar；关系羁绊 | 需M9反应/关系模块、成员/来源/防回传/传播生命周期；最终伤害与治疗复用G02/G06。不能偷偷增加G09 heal-completed/death枚举。 |
| S06 小炮成长与Match持久化 | (a) | Tristana | 已有成长入口及持久化、一次收据可复用，不能称全部从零新增。 |
| S06 新成长及对手进度 | (c) | Mel；新增关系羁绊成长；Emissary/Ambessa | 新持久记录、来源、合成/出售政策；使者原desc为PlayersDefeated/7，每名已击败对手双抗+2（1/4使者档）。单人对手身份、去重、封顶7及收据政策待提出，不能每胜一场当新对手，也不能用AmbessaArmor_PVE=4替代。只影响使者奖励/四使者完整组合，不阻塞Ambessa基础技能。 |
| S07 自适应类型解析 | (b) | Camille | 目标确定后在明确时点比较抵抗，落实为已有physical/magic请求；不新增adaptive枚举，显示trueDamage标签不代表真伤。等抗及取样时点政策待提出。 |
| S08 处决与吞噬规则 | (c) | Sevika、Warwick；Blood Hunter | 处决资格、阈值、免死/复活/免疫交互、击杀归因及吞噬收益；不能用超大真伤或直接清零HP替代。 |
| S09 一次强化、计数、射程 | (a) | Lux、Vander、Kog'Maw | ArmedAttack一次消费、施法计数和动态射程已有冻结表达；Vander历史资格作为已批准M9行为变更单列§3.4，B3不改。 |
| S09 持续替换、多发弹药、姿态、轮转 | (b) | Draven、Zeri、Ambessa、Twitch、Jinx、LeBlanc、Mordekaiser、Viktor | 按状态生成有限多包计划；一次攻击完成只产生一次attack-completed，每包保留delivery/暴击资格；取消攻击不提前消费下一击，ArmedAttack一次消费不变。 |
| S10 能量、固定攻速、属性转换 | (c) | Viktor；Machine Herald | Chaos Energy 3/8、固定0.55AS、额外AD/AS/Mana转AP需要独立系统。当前ManaState/ManaRequest只有普通法力，没有特殊资源接口；M9需新系统，B3应预留普通法力与施法提交的内部接入边界。完整转换公式仍缺Q11。 |
| S11 实验资格、共享与来源 | (c) | Zyra、Urgot、Nunu & Willump、Dr. Mundo、Twitch、Warwick；Experiment | 实验格、共享成员、来源、倍增和存续是新系统；3/5/7档格数2/3/3、HP100/300/300已知；格位/镜像/重复来源等政策见Q04。 |
| S11 资格确定后的具体效果 | (a) | 同上 | 伤害、护盾、攻速、控制等可组合现有表达；不表示共享系统已有，也不解锁未知宏公式。 |
| S12 奖励、改造、购买、没收返还 | (c) | Sevika、Rumble；Family、Chem-Baron、Conqueror、Academy、Enforcer、Scrap、Junker King | 跨轮奖励表、价格、升级和装备所有权/归还属于Match系统；经济本体表缺口与执行政策分列Q09/Q12。 |
| S12 已冻结临时装备部分 | (a) | Scrap/Enforcer的后续部分应用、撤销需求 | G12可复用TG-01抽池及应用/撤销表达；当前policyId、子件槽位和临时生命周期严格冻结，不放宽为任意改造/没收系统。 |
| S13 玩家淘汰拦截 | (c) | Mel；Banished Mage | PvP施法资格累计、玩家HP、一次救命至1HP和终局顺序由Match结算；不是战斗护盾/不可选中；永久增伤记录同时关联S06。 |

羁绊额外关系：Black Rose→S02；Form Swapper→S03；High Roller→S04/S12；Firelight→S01＋S05＋G06（不是只有位移）；Quickstriker→S01；Automata→S05；Emissary/Ambessa→S06/Q12；Experiment→S11；Chem-Baron/Conqueror/Family/Junker King/Academy/Enforcer/Scrap→S12；Machine Herald→S10；Banished Mage→S06/S13；Blood Hunter→S08；关系羁绊→S05/S06/S09。Scar普通技能的自疗和Firelight累计治疗是独立来源，Zeri/Ekko也因羁绊消费G06，但不算技能自身新增治疗。

### 4.3 额外缺口与B3接入边界

| 索引 / 分类 | 消费者与要求 | 冻结边界与最小待确认范围 |
| --- | --- | --- |
| FD01 (c)：固定承伤减伤阶段 | Amumu FlatDamageReduction=12/15/25，desc覆盖所有incoming damage；每秒火花另走G05/G02 | B2 G02只有百分比减伤，DamageInput没有固定扣减阶段；damageReduction属性flat不是固定HP扣减。M9须另定与抗性/百分比减伤/盾的顺序、最低伤害/零、真伤资格与多包取样；数值已知，阶段/资格政策待提出、历史脚本证据未齐。FlatDRCooldownPerAttacker=1活跃性/单位unknown（Q05-D），不能用incoming-basic-hit限缩所有承伤。此项涉及G02，不能只交G08–G12预留解决。 |
| P01 (b)：选敌规划与衰减 | Singed本轮伤害最多友军；Powder最大敌群；Twisted Fate最大圆形敌群；Smeech装备最少敌人；Morgana未诅咒目标 | TargetSelector.order没有累计伤害/最大群等现成枚举；应在规划层算合法候选后提交fixed集合。分别提出本轮伤害口径（hpDamage或含absorbed）、取样时点、并列/空候选/回退、群中心与格域政策；不能只标G10就称已覆盖。 |
| P01 (b)：攻速连续衰减的离散规划 | Singed AttackSpeed=100/120/160百分数点，Duration=4秒；G01＋G05 | 普通属性修饰没有衰减字段；M9须提出每tick取样、整数舍入、同源重施及到期政策。不能固定保持4秒后一次移除；衰减曲线的历史公式证据未齐（Q03-D），项目离散政策尚未批准（Q10-P）。 |
| S04 (b)：随机规划→有限计划 | G08/G10 | 显式候选/RNG/抽样政策与词数变化一起提交；凯特琳现有ID/每发一词/modulo不变；其他技能不借装备流，失败/预览/恢复不重抽。 |
| S05 (b)：权威结果→金额账本 | G09 | 保留source/actionSeq/packetId/parentPacketId与absorbed、hpDamage、overkill、actual；区分自然衰减与承伤。不把事件次数计数器变为金额累加器；金额状态、清零和恢复需M9合同，不扩充冻结Trigger。 |
| S07 (b)：每目标取样→已有伤害类型 | G08/G02 | 目标确定后解析抵抗/金额，以physical或magic交G02；等抗与取样政策需M9明确，G02三种类型不变。 |
| S09 (b)：一次动作→多个有限伤害包 | G08/G09 | attack-completed仍每动作一次；多段/穿透/双类型不重复增加鬼索、青龙刀、电刀计数；每包delivery/资格独立，取消不提前消费，ArmedAttack一次消费不变。 |
| S10 (c)的内部接入边界 | G08 | 普通回蓝资格、成本确定、CastReceipt提交分开；未来能量不是actualManaSpent，青龙刀/蓝霸符不能直接给能量。B3仅保留边界，不实现能量玩法。 |
| S01/S02 (c)的内部接入边界 | G10/G11 | 从权威棋盘及单位状态读取位置、存活/可选资格，不把单位集写死为开战名单；不可选中、伤害防止、死亡分开判定。B3不实现新生命周期。 |
| S12 (c)的内部接入边界 | G12 | TG-01抽池与应用/撤销分开，保留实例/来源追溯；policyId、子件槽位及临时生命周期继续冻结。B3不扩大装备所有权玩法。 |

以上(b)是规划和接入需求，不是冻结类型变更授权；(c)须在M9另写规则/schema/状态与独立验收。来源：[B2规则§2–§9、§14–§15](https://github.com/catfish-xn/cat/blob/2632925/docs/M8_RULES.md)，[B2 contracts.ts](https://github.com/catfish-xn/cat/blob/2632925/src/simulation/m8/contracts.ts)中DamageInput、ManaState、TargetSelector、Effect、AbilityPlan、ArmedAttack及临时装备类型。

## 5. 待确认项与证据边界

“阻塞”仅指对应英雄/分支不能按完整历史机制签收，不代表全部M9停工。Q03/Q05/Q10/Q14细分为**F：已有冻结项目规则；P：待提出的M9执行政策；D：真正缺少的数据或公式**。P可提出明确政策和手算例，但本文未替用户批准；F无需重新拍板；D必须取得证据或明确不开放对应分支。字段活跃性unknown单独保留，未被启用机制引用时不阻塞。

| ID | 范围 / 状态 | 已知事实与最小阻塞范围 | 下一证据或工作 |
| --- | --- | --- | --- |
| Q01 | 范围/导入决定 | 60+3及共有记录一致已核实；只影响三名6费/专属羁绊与选择器扩展，60基础英雄不受阻塞 | 后续明确采用Evolved补充/迁移范围；Rammus仍排除，本次不改导入器。 |
| Q02 | 硬数据缺口 | 只卡Gangplank/Swain/Elise/Jayce完整双形态；载体MR=null、0抗/10mana和单技能不能补齐；GP近战AD65已确定 | 取得固定版本双形态属性/技能；不能null→0或用另一形态代填。 |
| Q03 | 混合，见F/P/D子项 | Modified显示宏不自动硬阻塞；真正组合公式/子技能正文缺失才局部阻塞 | 逐效果对齐已知字段与宏；Sevika子技能统一Q07，不重复计缺口。 |
| Q04 | 执行政策为主，局部公式缺口 | Experiment格数2/3/3、HP100/300/300和共享文字已知；不阻塞六位英雄普通技能 | 提出格位、镜像、重复来源、取样/存续政策；未知实验公式只卡该实验效果，保持unknown。 |
| Q05 | 混合，见F/P/D子项 | null/hash/未引用字段归档不激活；活跃且必需的未知字段才阻塞 | 区分未启用候选与必需属性/公式；不能把保留null当成完整召唤数据。 |
| Q06 | Sion/Black Rose局部硬缺口 | Sion原命名字段PercentReviveHealth=.75、ShieldDuration=3秒、StunDuration=1秒已知；5档公告盾AP系数.75已知 | 缺实际召唤属性、成长/分档解锁及Shield数组的阶段/星级映射；已知数字不等于系统完整，不把它们重列unknown。 |
| Q07 | Sevika完整技能硬缺口 | 三份子技能、Jackpot挂接/AD2.5映射、概率关系缺失 | 取得正文/执行引用与随机表；不能等概率或用最大字段代填；不阻塞其他随机目标技能/抽样设施。 |
| Q08 | Rumble四处局部数值采用待裁决 | 自毁升级3：原20与公告200倍；Tankbuster升级1/2：英雄100/150与同档改造effects 120/180；Repairing Microbots升级3：英雄最大HP比例.4与同档effects .25（见§6兰博证据表） | 同档variables/effects同优先级，不能自动选值；取得执行脚本/更高优先级证据后另行裁决。仅上述分支暂缓；基础技能不被这些冲突阻塞，其他改造仍须分别通过Q12资格/生命周期政策与取证。 |
| Q09 | 装备数据缺口＋生命周期政策 | Scrap9光明装备本体数据硬缺；普通池、Academy选取、Enforcer10槽冲突/归还是政策问题 | 补光明装备本体表；提出暂授/没收/归还政策，不阻塞普通技能和无关低档。 |
| Q10 | F/P/D及已批准行为变更 | 50ms、旧19几何/时序已冻结；新英雄几何/时序政策待提出 | 范德尔M9历史暴击资格已决定并单列§3.4；B3不改B2。 |
| Q11 | Viktor核心硬缺口；Amumu与Zeri资格分开 | Machine Herald能量3/8已知，载体mana不是能量；完整属性转换比例/资格仍缺。Amumu mana=0；Zeri原mana=3，正文是每第三次攻击替换火花 | 新能量系统/转换证据只卡Viktor完整机制；Amumu普通无蓝沿G08。Zeri须显式定义普通回蓝/主动施法资格和攻击计数适配（S09(b)），不能把mana=3当普通最大法力或与Amumu并列无蓝；此澄清不阻塞本次分批规划签收。 |
| Q12 | 经济硬缺口＋单人适配政策 | 黑市/非法装备、战利品、价格缺表卡对应经济系统；Mel救命及Emissary/Ambessa对手进度需要单人政策 | 补固定奖励表/价格/阈值；提出资格归属/唯一收据。Ambessa每对手+2双抗、PlayersDefeated/7已知；定义身份、去重、封顶/结算，不用每次胜利或PVE值替代；只卡其使者奖励和完整四使者，不卡基础技能。 |
| Q13 | 星级/强化范围决定 | 当前1–3星、Hero未启用可推进；七槽保留，Singed B覆盖1–4星已知 | 若启用4星或Hero再核查分支，不外推4星基础属性。 |
| Q14 | 混合，见F/P/D子项 | 旧Irelia/Rell/Loris/Tristana执行已冻结；新分享/链接/传播以政策为主 | 提出有限、确定性、防回传和同tick政策/手算例；必要的未知数值/公式局部取证。 |
| Q15 | 激活/范围决定 | 8条关系羁绊有Trait Unlock强化映射；不阻塞普通技能 | 若不扩展强化选择则保留未启用；启用须同时满足强化与伙伴条件，不能只看两英雄同场。 |

### 5.1 四组混合项的三种状态

| 子项 | 状态 | 明确范围与后续处理 |
| --- | --- | --- |
| Q03-F | 已有冻结项目规则 | 旧19技能字段/AP缩放及组合以已有目录/B2 §14为准；只是Modified显示宏未展开、但已有明确映射/合同的，不硬阻塞或重新求批准。历史还原证据与项目可执行规则分开。 |
| Q03-P | 待提出的M9执行政策 | 新技能组合的取样时点、整数舍入与离散规划；有数字但多种可行执行方式时提出明确政策，不据宏名默认批准。 |
| Q03-D | 真正缺少的数据或公式 | 未建立字段→宏计算绑定的复合效果、Singed衰减曲线历史公式、未知实验宏公式等按单效果取证；Sevika子正文/Jackpot统一Q07。已知每秒治疗/伤害不得再误标为公式缺失。 |
| Q05-F | 已有冻结项目规则 | 旧目录未启用字段继续不激活；Garen聚合伤害自疗、Lux80tick盾/无DR、Rell1200tick偷抗、Kog本场AS已有合同，即使对应历史字段引用仍unknown，也不重开项目确认。 |
| Q05-P | 待提出的M9执行政策 | 新批次启用范围与候选字段的验证门槛、非必需字段继续归档策略；不能默认启用所有有数字字段或把null当0。政策不能代替必需数据取证。 |
| Q05-D | 真正缺少的数据或公式 | 活跃效果必需字段的执行引用/单位、Amumu FlatDRCooldownPerAttacker活跃性与含义、召唤物必需HP/AD/完整技能、形态属性等缺口局部阻塞；未启用null/hash不阻塞别的效果。 |
| Q10-F | 已有冻结项目规则 | 固定50ms/tick、M5几何与旧19包/时序/目标规则已冻结；Maddie偏移、CaitlynID/每发1词/modulo等沿B2 §14，不重新请求批准。治疗/护盾不暴击。 |
| Q10-P | 待提出的M9执行政策 | 新英雄离散格域、群中心、并列目标、包时序与Singed衰减的离散化；提出明确可手算方案，不声称客户端已给出或用户已批准。 |
| Q10-D | 真正缺少的数据或公式 | 若历史分支必需的命中路径、暴击资格、包间隔或曲线仍无源脚本/公告映射，则仅该分支缺证；旧19现有时序不因此整体阻塞。Vander资格已有公告和用户裁决，不列这里。 |
| Q14-F | 已有冻结项目规则 | Irelia真实吸收/耗尽、Rell来源持续/敌死收益、Loris一次分担/不二次减伤、Tristana固定目标/一次溢出/提交成长已有B2合同；G09次数计数及防递归边界也已定。 |
| Q14-P | 待提出的M9执行政策 | Steb分享来源/防回传、LeBlanc成员/链接、Malzahar死亡传播和同tick顺序、Firelight金额账本清零/取样/恢复等提出有限政策及独立手算例；不偷加heal-completed/death触发枚举或把次数改金额。 |
| Q14-D | 真正缺少的数据或公式 | 启用效果所需的未知比例、公式或源引用必须取证；不能用生命周期政策填数字。已经保留的Steb分享等比例不再泛称全部缺数据；新增政策与历史证据欠缺分别记录。 |

共15个问题分组；F/P/D为状态子项而非重复新增问题。范德尔已批准的M9行为变更另见§3.4。确定的公告覆盖继续按B1优先级裁决；本文不新增批准其他政策。台账可供按英雄/分支规划，不等于全英雄来源签收、运行实现完成或完整历史执行语义已还原。

## 6. 全英雄原始记录（63条）

每条含JSON pointer、完整原记录SHA-256（含图标等未展示字段）、最终基础属性审阅值、原始技能和全部数值字段。记录块是从同一原件投影的未改字段；采用值按§2覆盖，未有对应公告的字段保持客户端N值。四名换形载体stats仅是原始对象，不当成已证实的形态属性。

### TFT13_Amumu — Amumu

来源：`/setData/1/champions/19`；完整记录SHA-256 `9d23ffa40de26925b551a0f8dc6153ed31074abf65127f855a2c95c9c35a489e`。费用1；main未实现。

羁绊身份：Automata → `TFT13_Hextech`；Watcher → `TFT13_Watcher`。

基础属性审阅值：`{"armor":35,"attackSpeed":0.6,"critChance":0.25,"critMultiplier":1.4,"damage":45,"hp":600,"initialMana":0,"magicResist":35,"mana":0,"range":1}`。

原始 JSON 摘录 1 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `FlatDamageReduction` | [12,15,25] | 普通技能；desc明确引用@FlatDamageReduction@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `Damage` | [10,15,25] | 客户端字段；含义按desc，未展开宏见Q03 |
| `DamageRefreshDuration` | [1,1,1] | 普通技能；desc明确Every second，原值1秒；G05周期；不是Double Up |
| `FlatDRCooldownPerAttacker` | [1,1,1] | 内部参数/活跃性或单位需证实；Q03/Q05 |

### TFT13_Blue — Powder

来源：`/setData/1/champions/44`；完整记录SHA-256 `2838df99a30bbc194e4a7aee00b747a10a233eb2a052a467f30047d2e8d5904a`。费用1；main未实现。

羁绊身份：Family → `TFT13_Family`；Scrap → `TFT13_Scrap`；Ambusher → `TFT13_Ambusher`。

基础属性审阅值：`{"armor":15,"attackSpeed":0.7,"critChance":0.25,"critMultiplier":1.4,"damage":35,"hp":500,"initialMana":40,"magicResist":15,"mana":120,"range":4}`。

原始 JSON 摘录 2 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `Damage` | [350,500,700] | 客户端字段；含义按desc，未展开宏见Q03 |
| `IgniteDuration` | [5,5,5] | 普通技能；desc明确引用@IgniteDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `FalloffPercent` | [0.3,0.3,0.25] | 客户端字段；含义按desc，未展开宏见Q03 |
| `HERODamage` | [350,500,700] | 强化分支；未启用 |
| `HEROFalloffPercent` | [0.2,0.2,0.2] | 强化分支；未启用 |
| `HEROFriendlyFire` | [0.6,0.6,0.6] | 强化分支；未启用 |
| `HeroBigFalloffPerc` | [0.5,0.5,0.5] | 强化分支；未启用 |

### TFT13_Darius — Darius

来源：`/setData/1/champions/58`；完整记录SHA-256 `3769edddbd921896b5b314da27fab93effea5e028c770f4f1cc3b9468704492a`。费用1；现有ID `darius`。

羁绊身份：Conqueror → `TFT13_Warband`；Watcher → `TFT13_Watcher`。

基础属性审阅值：`{"armor":40,"attackSpeed":0.7,"critChance":0.25,"critMultiplier":1.4,"damage":55,"hp":600,"initialMana":30,"magicResist":40,"mana":70,"range":1}`。

原始 JSON 摘录 3 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `BleedDuration` | [4,4,4] | 普通技能；desc明确引用@BleedDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `PercentAttackDamage` | [2.4,2.4,2.4] | 客户端字段；含义按desc，未展开宏见Q03 |
| `Heal` | [150,175,200] | 客户端字段；含义按desc，未展开宏见Q03 |
| `BleedPercentAttackDamage` | [2,2,2] | 客户端字段；含义按desc，未展开宏见Q03 |

### TFT13_Draven — Draven

来源：`/setData/1/champions/27`；完整记录SHA-256 `33e7ae5a3de20b76e69187cd4b67a41456dabaf03f2dba219111d87db3e79810`。费用1；main未实现。

羁绊身份：Conqueror → `TFT13_Warband`；Pit Fighter → `TFT13_Pugilist`。

基础属性审阅值：`{"armor":15,"attackSpeed":0.7,"critChance":0.25,"critMultiplier":1.4,"damage":55,"hp":500,"initialMana":30,"magicResist":15,"mana":60,"range":4}`。

原始 JSON 摘录 4 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `PercentAD` | [1.4,1.4,1.4] | 客户端字段；含义按desc，未展开宏见Q03 |
| `BaseDamage` | [10,15,25] | 客户端字段；含义按desc，未展开宏见Q03 |

### TFT13_Fish — Steb

来源：`/setData/1/champions/42`；完整记录SHA-256 `544b28d81275fb76b5bcbcfb1f8a022698c58fb5fe548df7b9b28ad0da393ddb`。费用1；main未实现。

羁绊身份：Enforcer → `TFT13_Squad`；Bruiser → `TFT13_Bruiser`。

基础属性审阅值：`{"armor":45,"attackSpeed":0.55,"critChance":0.25,"critMultiplier":1.4,"damage":55,"hp":650,"initialMana":30,"magicResist":45,"mana":90,"range":1}`。

原始 JSON 摘录 5 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `PercentAlliedHealShare` | [0.25,0.25,0.25] | 客户端字段；含义按desc，未展开宏见Q03 |
| `NumAlliesToShare` | [2,2,2] | 客户端字段；含义按desc，未展开宏见Q03 |
| `Damage` | [260,390,585] | 客户端字段；含义按desc，未展开宏见Q03 |
| `Heal` | [270,310,360] | 客户端字段；含义按desc，未展开宏见Q03 |
| `HEROOmnivamp` | [0.3,0.3,0.3] | 强化分支；未启用 |
| `HEROSpellDamageMod` | [0.65,0.65,0.65] | 强化分支；未启用 |
| `HEROMaxHits` | [3,3,3] | 强化分支；未启用 |

### TFT13_Irelia — Irelia

来源：`/setData/1/champions/59`；完整记录SHA-256 `2e9832b858ad19ee3401eb34cf4101996c80dc0b2ce80f192c7feae4ecce5486`。费用1；现有ID `irelia`。

羁绊身份：Rebel → `TFT13_Rebel`；Sentinel → `TFT13_Titan`。

基础属性审阅值：`{"armor":40,"attackSpeed":0.6,"critChance":0.25,"critMultiplier":1.4,"damage":45,"hp":700,"initialMana":30,"magicResist":40,"mana":70,"range":1}`。

原始 JSON 摘录 6 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `ShieldDuration` | [3,3,3] | 普通技能；desc明确引用@ShieldDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `ShieldHealth` | [400,475,575] | 客户端字段；含义按desc，未展开宏见Q03 |
| `StrikeBaseDamage` | [70,100,150] | 客户端字段；含义按desc，未展开宏见Q03 |
| `PercentShieldDamage` | [0.3,0.3,0.3] | 客户端字段；含义按desc，未展开宏见Q03 |
| `HERODashNum` | [2,2,2] | 强化分支；未启用 |
| `HEROBaseDashDamage` | [3.35,3.35,3.45] | 强化分支；未启用 |
| `HEROAttackSpeed` | [0.4,0.4,0.4] | 强化分支；未启用 |
| `HEROSpellAPBase` | [40,60,90] | 强化分支；未启用 |

### TFT13_Lux — Lux

来源：`/setData/1/champions/69`；完整记录SHA-256 `3080e7858f1b211976bad058db1263764ee8a4b5540b8dea399cd87d4eaae9b3`。费用1；现有ID `lux`。

羁绊身份：Academy → `TFT13_Academy`；Sorcerer → `TFT13_Sorcerer`。

基础属性审阅值：`{"armor":20,"attackSpeed":0.7,"critChance":0.25,"critMultiplier":1.4,"damage":30,"hp":500,"initialMana":0,"magicResist":20,"mana":50,"range":4}`。

原始 JSON 摘录 7 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `Damage` | [360,540,900] | 客户端字段；含义按desc，未展开宏见Q03 |
| `Shield` | [160,180,240] | 客户端字段；含义按desc，未展开宏见Q03 |
| `ShieldDuration` | [4,4,4] | unknown；desc未引用此时长字段；历史活跃性unknown；B2 §14已有80tick盾规则（Q05-F），不重开确认 |
| `DamageReduction` | [0.35,0.35,0.35] | unknown；desc未描述减伤，B2也未启用；保留、不激活；Q05 |

### TFT13_Morgana — Morgana

来源：`/setData/1/champions/71`；完整记录SHA-256 `b3e3ecf518d1b020b1180304a3df327016ee1b2916c524686350b090e43255f2`。费用1；main未实现。

羁绊身份：Black Rose → `TFT13_Cabal`；Visionary → `TFT13_Invoker`。

基础属性审阅值：`{"armor":20,"attackSpeed":0.7,"critChance":0.25,"critMultiplier":1.4,"damage":30,"hp":500,"initialMana":0,"magicResist":20,"mana":40,"range":4}`。

原始 JSON 摘录 8 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `Damage` | [525,780,1300] | 客户端字段；含义按desc，未展开宏见Q03 |
| `ShieldReavePercent` | [0.5,0.5,0.5] | 客户端字段；含义按desc，未展开宏见Q03 |
| `Duration` | [10,10,10] | 普通技能；desc明确引用@Duration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |

### TFT13_Red — Violet

来源：`/setData/1/champions/50`；完整记录SHA-256 `bce93074e139903147a048dc1716cbc36b3bf448c9078b7f1273818c97c86022`。费用1；main未实现。

羁绊身份：Family → `TFT13_Family`；Pit Fighter → `TFT13_Pugilist`。

基础属性审阅值：`{"armor":40,"attackSpeed":0.8,"critChance":0.25,"critMultiplier":1.4,"damage":46,"hp":650,"initialMana":20,"magicResist":40,"mana":65,"range":1}`。

原始 JSON 摘录 9 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `PercentAttackDamage` | [1.35,1.35,1.35] | 客户端字段；含义按desc，未展开宏见Q03 |
| `StunDuration` | [0.25,0.25,0.25] | unknown；desc未明确绑定此字段的执行用途/单位；保留、不自动激活；Q05-D |
| `APDamage` | [20,30,45] | 客户端字段；含义按desc，未展开宏见Q03 |
| `PercentIncreasedAttackDamage` | [3.3,3.3,3.3] | 客户端字段；含义按desc，未展开宏见Q03 |
| `NumStrikes` | [2,2,2] | 客户端字段；含义按desc，未展开宏见Q03 |

### TFT13_Shooter — Maddie

来源：`/setData/1/champions/43`；完整记录SHA-256 `9abdb26ca643c9621cf3b34a8c8c90caca50e68632a5fc9037eddaf0988a02ba`。费用1；现有ID `maddie`。

羁绊身份：Enforcer → `TFT13_Squad`；Sniper → `TFT13_Sniper`。

基础属性审阅值：`{"armor":15,"attackSpeed":0.7,"critChance":0.25,"critMultiplier":1.4,"damage":50,"hp":500,"initialMana":20,"magicResist":15,"mana":120,"range":6}`。

原始 JSON 摘录 10 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `PercentAttackDamage` | [1.25,1.25,1.4] | 客户端字段；含义按desc，未展开宏见Q03 |
| `APDamage` | [10,15,25] | 客户端字段；含义按desc，未展开宏见Q03 |
| `NumOfShots` | [6,6,6] | 客户端字段；含义按desc，未展开宏见Q03 |
| `TotalSpellTime` | [1.15,1.15,1.15] | 客户端字段；含义按desc，未展开宏见Q03 |
| `ShotsPerSimulatedLaunchAttack` | [3,3,3] | 内部参数/活跃性或单位需证实；Q03/Q05 |

### TFT13_Singed — Singed

来源：`/setData/1/champions/11`；完整记录SHA-256 `c2fd5b6561af6423312fd720521d757744bea7e6bfaead22e0b69da2817c05d8`。费用1；main未实现。

羁绊身份：Chem-Baron → `TFT13_Crime`；Sentinel → `TFT13_Titan`。

基础属性审阅值：`{"armor":40,"attackSpeed":0.6,"critChance":0.25,"critMultiplier":1.4,"damage":55,"hp":650,"initialMana":0,"magicResist":40,"mana":50,"range":1}`。

原始 JSON 摘录 11 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `AttackSpeed` | [100,120,160] | 客户端字段；含义按desc，未展开宏见Q03 |
| `Duration` | [4,4,4] | 普通技能；desc明确引用@Duration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `DR` | [0.5,0.5,0.55] | 客户端字段；含义按desc，未展开宏见Q03 |
| `HEROSpellBaseDamage` | [140,210,315] | 强化分支；未启用 |
| `HEROOmnivamp` | [0.2,0.2,0.2] | 强化分支；未启用 |
| `HERODuration` | [5,5,5] | 强化分支；未启用 |
| `HEROCloudDuration` | [3,3,3] | 强化分支；未启用 |
| `HEROMoveSpeed` | [250,250,250] | 强化分支；未启用 |

### TFT13_Trundle — Trundle

来源：`/setData/1/champions/35`；完整记录SHA-256 `4d9fe9e8131e5f5e22527d748e85171bd6fbf96048452778badeaaf383d91322`。费用1；main未实现。

羁绊身份：Scrap → `TFT13_Scrap`；Bruiser → `TFT13_Bruiser`。

基础属性审阅值：`{"armor":40,"attackSpeed":0.65,"critChance":0.25,"critMultiplier":1.4,"damage":50,"hp":650,"initialMana":30,"magicResist":40,"mana":90,"range":1}`。

原始 JSON 摘录 12 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `PercentAttackDamage` | [2.8,2.8,2.8] | 客户端字段；含义按desc，未展开宏见Q03 |
| `GainHealth` | [200,220,250] | 客户端字段；含义按desc，未展开宏见Q03 |
| `AmountIncreaseMax` | [0.75,0.75,0.75] | 客户端字段；含义按desc，未展开宏见Q03 |

### TFT13_Vex — Vex

来源：`/setData/1/champions/56`；完整记录SHA-256 `2695b61c866b97b28d7e8241ec9e141d0c5216432d91433fe9d36b1398b00c53`。费用1；main未实现。

羁绊身份：Rebel → `TFT13_Rebel`；Visionary → `TFT13_Invoker`。

基础属性审阅值：`{"armor":15,"attackSpeed":0.7,"critChance":0.25,"critMultiplier":1.4,"damage":30,"hp":450,"initialMana":0,"magicResist":15,"mana":60,"range":4}`。

原始 JSON 摘录 13 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `Damage` | [220,330,550] | 客户端字段；含义按desc，未展开宏见Q03 |
| `SecondaryDamage` | [110,165,275] | 客户端字段；含义按desc，未展开宏见Q03 |
| `DOTDuration` | [0.8,0.8,0.8] | unknown；desc未明确绑定此字段的执行用途/单位；保留、不自动激活；Q05-D |

### TFT13_Zyra — Zyra

来源：`/setData/1/champions/63`；完整记录SHA-256 `4e065ef99a8180815794b12dae41ff73199df633713db9a8604722c4184901dd`。费用1；现有ID `zyra`。

羁绊身份：Experiment → `TFT13_Experiment`；Sorcerer → `TFT13_Sorcerer`。

基础属性审阅值：`{"armor":20,"attackSpeed":0.7,"critChance":0.25,"critMultiplier":1.4,"damage":30,"hp":500,"initialMana":10,"magicResist":20,"mana":60,"range":4}`。

原始 JSON 摘录 14 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `TargetDamage` | [260,390,585] | 客户端字段；含义按desc，未展开宏见Q03 |
| `StunDuration` | [1,1,1] | 普通技能；desc明确引用@StunDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `AOEDamage` | [95,140,215] | 客户端字段；含义按desc，未展开宏见Q03 |
| `ExperimentTrueDamage` | [0.5,0.5,0.5] | 实验条件；Q04 |
| `ExperimentDuration` | [2,2,2] | 实验条件；desc明确引用@ExperimentDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `NumSmallerVines` | [2,2,2] | 客户端字段；含义按desc，未展开宏见Q03 |

### TFT13_Akali — Akali

来源：`/setData/1/champions/23`；完整记录SHA-256 `1799e23e2f06251c814684e13d7a3fbe3647b453874063b669140894e7ee2518`。费用2；main未实现。

羁绊身份：Rebel → `TFT13_Rebel`；Quickstriker → `TFT13_Challenger`。

基础属性审阅值：`{"armor":45,"attackSpeed":0.75,"critChance":0.25,"critMultiplier":1.4,"damage":45,"hp":700,"initialMana":0,"magicResist":45,"mana":60,"range":1}`。

原始 JSON 摘录 15 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `Damage` | [80,120,185] | 客户端字段；含义按desc，未展开宏见Q03 |
| `SecondaryDamage` | [240,360,550] | 客户端字段；含义按desc，未展开宏见Q03 |
| `TargetDamageAmp` | [0.15,0.15,0.15] | 客户端字段；含义按desc，未展开宏见Q03 |
| `Duration` | [4,4,4] | 普通技能；desc明确引用@Duration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `FlipBackwardsSpeed` | [1300,1300,1300] | 客户端字段；含义按desc，未展开宏见Q03 |
| `SpeedDuringFinalKick` | [1700,1700,1700] | unknown；desc未明确绑定此字段的执行用途/单位；保留、不自动激活；Q05-D |

### TFT13_Camille — Camille

来源：`/setData/1/champions/14`；完整记录SHA-256 `508e02e1ff4a2e962448e8a818c6fee39148baab3e89f80ef954e888f6db4202`。费用2；main未实现。

羁绊身份：Enforcer → `TFT13_Squad`；Ambusher → `TFT13_Ambusher`。

基础属性审阅值：`{"armor":45,"attackSpeed":0.75,"critChance":0.25,"critMultiplier":1.4,"damage":52,"hp":700,"initialMana":0,"magicResist":45,"mana":25,"range":1}`。

原始 JSON 摘录 16 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `PercentAttackDamage` | [2.3,2.3,2.5] | 客户端字段；含义按desc，未展开宏见Q03 |
| `APDamage` | [30,45,70] | 客户端字段；含义按desc，未展开宏见Q03 |
| `HealPercent` | [0.3,0.3,0.3] | 客户端字段；含义按desc，未展开宏见Q03 |

### TFT13_Leona — Leona

来源：`/setData/1/champions/66`；完整记录SHA-256 `0b0c0817ddef2c2c3ccbc5350a5ae6dcfacde6f7a778ccc771434f50c756f5b9`。费用2；现有ID `leona`。

羁绊身份：Academy → `TFT13_Academy`；Sentinel → `TFT13_Titan`。

基础属性审阅值：`{"armor":50,"attackSpeed":0.6,"critChance":0.25,"critMultiplier":1.4,"damage":55,"hp":800,"initialMana":50,"magicResist":50,"mana":90,"range":1}`。

原始 JSON 摘录 17 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `Duration` | [3,3,3] | 普通技能；desc明确引用@Duration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `Damage` | [115,175,270] | 客户端字段；含义按desc，未展开宏见Q03 |
| `DR` | [0.5,0.5,0.5] | 客户端字段；含义按desc，未展开宏见Q03 |

### TFT13_Nocturne — Nocturne

来源：`/setData/1/champions/57`；完整记录SHA-256 `6900c2287ec020545dfce8d946ff1183c92bf6614c023af83585d9778e62cee8`。费用2；main未实现。

羁绊身份：Automata → `TFT13_Hextech`；Quickstriker → `TFT13_Challenger`。

基础属性审阅值：`{"armor":45,"attackSpeed":0.8,"critChance":0.25,"critMultiplier":1.4,"damage":63,"hp":700,"initialMana":0,"magicResist":45,"mana":40,"range":1}`。

原始 JSON 摘录 18 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `ADPercent` | [1.2,1.2,1.4] | 客户端字段；含义按desc，未展开宏见Q03 |
| `Duration` | [6,6,6] | 普通技能；desc明确引用@Duration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `BaseDamage` | [15,25,40] | 客户端字段；含义按desc，未展开宏见Q03 |
| `BleedDuration` | [1,1,1] | 普通技能；desc明确引用@BleedDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `BleedTicksRate` | [0.25,0.25,0.25] | 客户端字段；含义按desc，未展开宏见Q03 |

### TFT13_Prime — Vander

来源：`/setData/1/champions/45`；完整记录SHA-256 `ea12701bb3175068e0e0a72a4fb66a624a45847a306dfe1039d0c2fd6d78a3d6`。费用2；现有ID `vander`。

羁绊身份：Family → `TFT13_Family`；Watcher → `TFT13_Watcher`。

基础属性审阅值：`{"armor":45,"attackSpeed":0.7,"critChance":0.25,"critMultiplier":1.4,"damage":50,"hp":800,"initialMana":0,"magicResist":45,"mana":50,"range":1}`。

原始 JSON 摘录 19 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `TauntDuration` | [2.5,2.5,2.5] | 普通技能；desc明确引用@TauntDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `Resists` | [100,125,150] | 客户端字段；含义按desc，未展开宏见Q03 |
| `PercentAttackDamage` | [4,4,4] | 客户端字段；含义按desc，未展开宏见Q03 |
| `BonusDamageADRatio` | [1,1,1] | 客户端字段；含义按desc，未展开宏见Q03 |
| `HEROSpellDuration` | [0.5,0.5,0.5] | 强化分支；未启用 |
| `HEROBonusDamage` | [1.85,1.85,1.85] | 强化分支；未启用 |
| `HEROSplashPerc` | [0.25,0.25,0.25] | 强化分支；未启用 |
| `HEROStunDuration` | [0.75,0.75,0.75] | 强化分支；未启用 |
| `HEROManaIncrease` | [60,60,60] | 强化分支；未启用 |

### TFT13_Rell — Rell

来源：`/setData/1/champions/28`；完整记录SHA-256 `f406d583449f624cbfb32b046d61dfc55f41a119e70cdbb524442be0217f1637`。费用2；现有ID `rell`。

羁绊身份：Conqueror → `TFT13_Warband`；Sentinel → `TFT13_Titan`；Visionary → `TFT13_Invoker`。

基础属性审阅值：`{"armor":45,"attackSpeed":0.6,"critChance":0.25,"critMultiplier":1.4,"damage":60,"hp":800,"initialMana":40,"magicResist":45,"mana":90,"range":1}`。

原始 JSON 摘录 20 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `StabDamage` | [120,180,270] | 客户端字段；含义按desc，未展开宏见Q03 |
| `DefenseStealDuration` | [60,60,60] | unknown；desc未引用时长字段；历史字段活跃性unknown；B2 §14偷抗1200tick已冻结，不重开确认 |
| `DefensesSteal` | [10,12,15] | 客户端字段；含义按desc，未展开宏见Q03 |
| `ShieldDuration` | [4,4,4] | 普通技能；desc明确引用@ShieldDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `Shield` | [300,350,400] | 客户端字段；含义按desc，未展开宏见Q03 |

### TFT13_RenataGlasc — Renata Glasc

来源：`/setData/1/champions/12`；完整记录SHA-256 `60425d9f89c829a8b09ceed212a3699db1f7a93c7f84d322fe65963e12077b72`。费用2；main未实现。

羁绊身份：Chem-Baron → `TFT13_Crime`；Visionary → `TFT13_Invoker`。

基础属性审阅值：`{"armor":20,"attackSpeed":0.7,"critChance":0.25,"critMultiplier":1.4,"damage":35,"hp":600,"initialMana":20,"magicResist":20,"mana":80,"range":4}`。

原始 JSON 摘录 21 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `Shield` | [95,120,150] | 客户端字段；含义按desc，未展开宏见Q03 |
| `ShieldDuration` | [3,3,3] | 普通技能；desc明确引用@ShieldDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `TargetDamage` | [310,465,700] | 客户端字段；含义按desc，未展开宏见Q03 |
| `ExplosionDamage` | [155,230,350] | 客户端字段；含义按desc，未展开宏见Q03 |
| `AdditionalSearchDistance` | [150,150,150] | 内部参数/活跃性或单位需证实；Q03/Q05 |

### TFT13_Sett — Sett

来源：`/setData/1/champions/24`；完整记录SHA-256 `0ea9c7a3d95a58d9c0511b7a041cbcd15c811462aafa334a6c4567ce6fa1150f`。费用2；main未实现。

羁绊身份：Rebel → `TFT13_Rebel`；Bruiser → `TFT13_Bruiser`。

基础属性审阅值：`{"armor":50,"attackSpeed":0.6,"critChance":0.25,"critMultiplier":1.4,"damage":60,"hp":850,"initialMana":50,"magicResist":50,"mana":100,"range":1}`。

原始 JSON 摘录 22 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `Damage` | [180,270,420] | 客户端字段；含义按desc，未展开宏见Q03 |
| `StunDuration` | [1.5,1.5,2] | 普通技能；desc明确引用@StunDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `SoloBonus` | [0.5,0.5,0.5] | 客户端字段；含义按desc，未展开宏见Q03 |

### TFT13_Tristana — Tristana

来源：`/setData/1/champions/72`；完整记录SHA-256 `ed1b0010d9465ffd92b71d410da71f64447a640a6b7be8be3656ed34d1584c89`。费用2；现有ID `tristana`。

羁绊身份：Emissary → `TFT13_Ambassador`；Artillerist → `TFT13_Martialist`。

基础属性审阅值：`{"armor":20,"attackSpeed":0.75,"critChance":0.25,"critMultiplier":1.4,"damage":42,"hp":550,"initialMana":20,"magicResist":20,"mana":60,"range":4}`。

原始 JSON 摘录 23 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `PercentAttackDamage` | [5.25,5.25,5.25] | 客户端字段；含义按desc，未展开宏见Q03 |
| `APDamage` | [50,75,115] | 客户端字段；含义按desc，未展开宏见Q03 |
| `ASKillGain` | [1.25,1.25,1.25] | 客户端字段；含义按desc，未展开宏见Q03 |
| `ASKillGainHyperroll` | [2.5,2.5,2.5] | 其他模式；不采用 |

### TFT13_Urgot — Urgot

来源：`/setData/1/champions/75`；完整记录SHA-256 `ab95fc050a995ab6477cddc487e13f8844f168a996000fb7c3a8ed9b927592d6`。费用2；现有ID `urgot`。

羁绊身份：Experiment → `TFT13_Experiment`；Pit Fighter → `TFT13_Pugilist`；Artillerist → `TFT13_Martialist`。

基础属性审阅值：`{"armor":45,"attackSpeed":0.7,"critChance":0.25,"critMultiplier":1.4,"damage":50,"hp":700,"initialMana":20,"magicResist":45,"mana":70,"range":2}`。

原始 JSON 摘录 24 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `PrimaryDamage` | [3,3,3.3] | 客户端字段；含义按desc，未展开宏见Q03 |
| `SecondaryDamage` | [1.5,1.5,1.65] | 客户端字段；含义按desc，未展开宏见Q03 |
| `Duration` | [6,6,6] | 普通技能；desc明确引用@Duration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `APDamage` | [35,50,75] | 客户端字段；含义按desc，未展开宏见Q03 |
| `ExperimentPercentHealthShield` | [0.08,0.08,0.08] | 实验条件；Q04 |
| `ExperimentAttackSpeed` | [0.2,0.2,0.2] | 实验条件；Q04 |
| `ExperimentDuration` | [5,5,5] | 实验条件；desc明确引用@ExperimentDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |

### TFT13_Vladimir — Vladimir

来源：`/setData/1/champions/30`；完整记录SHA-256 `63ca003ec8c6d17504b5b5f4f1a10f64af392397641653c4fd967c8a7a7e664e`。费用2；main未实现。

羁绊身份：Black Rose → `TFT13_Cabal`；Watcher → `TFT13_Watcher`；Sorcerer → `TFT13_Sorcerer`。

基础属性审阅值：`{"armor":45,"attackSpeed":0.65,"critChance":0.25,"critMultiplier":1.4,"damage":45,"hp":800,"initialMana":0,"magicResist":45,"mana":65,"range":1}`。

原始 JSON 摘录 25 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `Damage` | [140,210,325] | 客户端字段；含义按desc，未展开宏见Q03 |
| `Heal` | [200,240,300] | 客户端字段；含义按desc，未展开宏见Q03 |
| `HEROBonusDamage` | [1.8,1.8,1.8] | 强化分支；未启用 |
| `HEROOverkillPerc` | [0.5,0.5,0.5] | 强化分支；未启用 |
| `HEROOverkillNum` | [1,1,1] | 强化分支；未启用 |
| `HEROOverkillBaseDamage` | [90,135,205] | 强化分支；未启用 |
| `TOOLTIPONLYMana` | [3,3,3] | 客户端字段；含义按desc，未展开宏见Q03 |
| `HEROAmpPerCast` | [0.1,0.1,0.1] | 强化分支；未启用 |

### TFT13_Zeri — Zeri

来源：`/setData/1/champions/49`；完整记录SHA-256 `baead09f1b90aa07f85f08dc1dbca591092637161171e9807ef66ca509b7005c`。费用2；main未实现。

羁绊身份：Firelight → `TFT13_Hoverboard`；Sniper → `TFT13_Sniper`。

基础属性审阅值：`{"armor":20,"attackSpeed":0.75,"critChance":0.25,"critMultiplier":1.4,"damage":48,"hp":600,"initialMana":0,"magicResist":20,"mana":3,"range":6}`。

原始 JSON 摘录 26 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `NumOfAttacks` | [3,3,3] | 客户端字段；含义按desc，未展开宏见Q03 |
| `NumOfBounces` | [2,2,2] | 客户端字段；含义按desc，未展开宏见Q03 |
| `PercentAttackDamage` | [2,2,2] | 客户端字段；含义按desc，未展开宏见Q03 |
| `APDamage` | [10,15,20] | 客户端字段；含义按desc，未展开宏见Q03 |
| `PercentDealtToBouncedEnemies` | [0.5,0.5,0.5] | 客户端字段；含义按desc，未展开宏见Q03 |

### TFT13_Ziggs — Ziggs

来源：`/setData/1/champions/36`；完整记录SHA-256 `4968d5bb6ad43cb77a4398c7f13e3219cf24db58bf21c1fd563d8bcf0307420b`。费用2；main未实现。

羁绊身份：Scrap → `TFT13_Scrap`；Dominator → `TFT13_Infused`。

基础属性审阅值：`{"armor":20,"attackSpeed":0.7,"critChance":0.25,"critMultiplier":1.4,"damage":35,"hp":600,"initialMana":15,"magicResist":20,"mana":60,"range":4}`。

原始 JSON 摘录 27 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `Damage` | [180,270,450] | 客户端字段；含义按desc，未展开宏见Q03 |
| `MinibombDamage` | [90,135,200] | 客户端字段；含义按desc，未展开宏见Q03 |
| `NumBombs` | [3,3,3] | 客户端字段；含义按desc，未展开宏见Q03 |

### TFT13_Beardy — Loris

来源：`/setData/1/champions/41`；完整记录SHA-256 `d6ef6bcd7e4e135b3f39eb5fe84f3347c5231467d9c4a0ad2a67dfab591e38ed`。费用3；现有ID `loris`。

羁绊身份：Enforcer → `TFT13_Squad`；Sentinel → `TFT13_Titan`。

基础属性审阅值：`{"armor":50,"attackSpeed":0.65,"critChance":0.25,"critMultiplier":1.4,"damage":50,"hp":850,"initialMana":40,"magicResist":50,"mana":80,"range":1}`。

原始 JSON 摘录 28 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `Shield` | [525,600,700] | 客户端字段；含义按desc，未展开宏见Q03 |
| `Damage` | [150,225,360] | 客户端字段；含义按desc，未展开宏见Q03 |
| `PercentDamageRedirect` | [0.5,0.5,0.5] | 客户端字段；含义按desc，未展开宏见Q03 |
| `Duration` | [4,4,4] | 普通技能；desc明确引用@Duration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |

### TFT13_Blitzcrank — Blitzcrank

来源：`/setData/1/champions/15`；完整记录SHA-256 `ece6bc27b77bc3bb3d5bfb9eb966aa02bde21768749d57598d441e9aa321e3a3`。费用3；main未实现。

羁绊身份：Automata → `TFT13_Hextech`；Dominator → `TFT13_Infused`。

基础属性审阅值：`{"armor":50,"attackSpeed":0.6,"critChance":0.25,"critMultiplier":1.4,"damage":60,"hp":850,"initialMana":20,"magicResist":50,"mana":70,"range":1}`。

原始 JSON 摘录 29 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `Shield` | [470,500,550] | 客户端字段；含义按desc，未展开宏见Q03 |
| `ShieldDuration` | [4,4,4] | 普通技能；desc明确引用@ShieldDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `BaseDamage` | [40,60,100] | 客户端字段；含义按desc，未展开宏见Q03 |
| `PassiveDamagePercent` | [0.03,0.03,0.03] | 客户端字段；含义按desc，未展开宏见Q03 |
| `PassiveCooldownSeconds` | [1,1,1] | 客户端字段；含义按desc，未展开宏见Q03 |
| `DamageReduction` | [0.1,0.1,0.1] | 普通技能；desc明确引用@DamageReduction@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `NumEnemies` | [3,3,3] | 客户端字段；含义按desc，未展开宏见Q03 |

### TFT13_Cassiopeia — Cassiopeia

来源：`/setData/1/champions/29`；完整记录SHA-256 `bfd7e654fce581edaf8826679b718e3688c8fcae7e17359b3658f9bf8b7444aa`。费用3；main未实现。

羁绊身份：Black Rose → `TFT13_Cabal`；Dominator → `TFT13_Infused`。

基础属性审阅值：`{"armor":25,"attackSpeed":0.7,"critChance":0.25,"critMultiplier":1.4,"damage":40,"hp":700,"initialMana":10,"magicResist":25,"mana":40,"range":4}`。

原始 JSON 摘录 30 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `Damage` | [230,345,550] | 客户端字段；含义按desc，未展开宏见Q03 |
| `MiasmaDamage` | [160,240,385] | 客户端字段；含义按desc，未展开宏见Q03 |
| `BonusNumEnemies` | [2,2,2] | 客户端字段；含义按desc，未展开宏见Q03 |
| `NumCasts` | [3,3,3] | 客户端字段；含义按desc，未展开宏见Q03 |
| `HexRadius` | [3,3,3] | 客户端字段；含义按desc，未展开宏见Q03 |

### TFT13_Chainsaw — Renni

来源：`/setData/1/champions/40`；完整记录SHA-256 `3d6d18ed68632a06a4cb296ed74343b80e936f9644506f97f7c1f1d1b7802711`。费用3；main未实现。

羁绊身份：Chem-Baron → `TFT13_Crime`；Bruiser → `TFT13_Bruiser`。

基础属性审阅值：`{"armor":50,"attackSpeed":0.65,"critChance":0.25,"critMultiplier":1.4,"damage":55,"hp":850,"initialMana":40,"magicResist":50,"mana":100,"range":1}`。

原始 JSON 摘录 31 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `APHeal` | [300,325,375] | 客户端字段；含义按desc，未展开宏见Q03 |
| `MaxHealthHealingPercent` | [0.15,0.15,0.15] | 客户端字段；含义按desc，未展开宏见Q03 |
| `StunDuration` | [1.5,1.5,1.5] | 普通技能；desc明确引用@StunDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `ADPercent` | [5,5,5] | 客户端字段；含义按desc，未展开宏见Q03 |
| `FinalADPercent` | [2,2,2] | 客户端字段；含义按desc，未展开宏见Q03 |
| `HeroAbilityDamage` | [1.1,1.1,1.1] | 强化分支；未启用 |
| `HeroManaReduction` | [10,10,10] | 强化分支；未启用 |
| `HeroHexDistance` | [2,2,2] | 强化分支；未启用 |
| `HeroChargePercent` | [0.3,0.3,0.3] | 强化分支；未启用 |
| `HeroStunDuration` | [0.5,0.5,0.5] | 强化分支；未启用 |
| `HEROMaxHealthHealingPercent` | [0.06,0.06,0.06] | 强化分支；未启用 |

### TFT13_Ezreal — Ezreal

来源：`/setData/1/champions/25`；完整记录SHA-256 `9f22b8e01b2cc8b91859d40f53f16d1f16cfa8658d9f5677bb9bccc389f789c1`。费用3；现有ID `ezreal`。

羁绊身份：Academy → `TFT13_Academy`；Rebel → `TFT13_Rebel`；Artillerist → `TFT13_Martialist`。

基础属性审阅值：`{"armor":25,"attackSpeed":0.75,"critChance":0.25,"critMultiplier":1.4,"damage":60,"hp":700,"initialMana":0,"magicResist":25,"mana":60,"range":4}`。

原始 JSON 摘录 32 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `PercentAttackDamage` | [1.35,1.35,1.35] | 客户端字段；含义按desc，未展开宏见Q03 |
| `APDamage` | [20,30,50] | 客户端字段；含义按desc，未展开宏见Q03 |
| `PercentCenterDamage` | [2.7,2.7,2.7] | 客户端字段；含义按desc，未展开宏见Q03 |

### TFT13_FlyGuy — Scar

来源：`/setData/1/champions/46`；完整记录SHA-256 `4fbfef1c21d82a425badc21f5e7d86b0f6753e4ddc847b4177a77700307055fd`。费用3；现有ID `scar`。

羁绊身份：Firelight → `TFT13_Hoverboard`；Watcher → `TFT13_Watcher`。

基础属性审阅值：`{"armor":50,"attackSpeed":0.65,"critChance":0.25,"critMultiplier":1.4,"damage":50,"hp":800,"initialMana":80,"magicResist":50,"mana":170,"range":1}`。

原始 JSON 摘录 33 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `Heal` | [220,240,270] | 客户端字段；含义按desc，未展开宏见Q03 |
| `NumEnemies` | [3,3,3] | 客户端字段；含义按desc，未展开宏见Q03 |
| `StunDuration` | [1.5,1.5,1.75] | 普通技能；desc明确引用@StunDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `Damage` | [80,120,180] | 客户端字段；含义按desc，未展开宏见Q03 |

### TFT13_Gangplank — Gangplank

来源：`/setData/1/champions/65`；完整记录SHA-256 `39400ed78b3cc09b963ab45303eb5d52f4d32f5ea67f28652d0381621ef29c41`。费用3；main未实现。

羁绊身份：Scrap → `TFT13_Scrap`；Form Swapper → `TFT13_FormSwapper`；Pit Fighter → `TFT13_Pugilist`。

基础属性审阅值：`{"armor":0,"attackSpeed":0.5,"critChance":0.25,"critMultiplier":1.4,"damage":50,"hp":700,"initialMana":0,"magicResist":null,"mana":10,"range":1}`。 **Q02：换形载体，MR和双形态实际属性待确认。**

原始 JSON 摘录 34 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `PercentAttackDamage` | [3.4,3.4,3.4] | 客户端字段；含义按desc，未展开宏见Q03 |
| `Heal` | [100,125,150] | 客户端字段；含义按desc，未展开宏见Q03 |
| `NumBarrels` | null | unknown/null；Q05 |
| `SingleTargetDamageIncrease` | [1,1,1] | 客户端字段；含义按desc，未展开宏见Q03 |

本条null字段：`NumBarrels`；原样保留，不替换0。

### TFT13_Gremlin — Smeech

来源：`/setData/1/champions/38`；完整记录SHA-256 `4ba5faff91b46362ba59f788fd702ed9862a3d6ebc8d9eefe13fc64047627844`。费用3；main未实现。

羁绊身份：Chem-Baron → `TFT13_Crime`；Ambusher → `TFT13_Ambusher`。

基础属性审阅值：`{"armor":50,"attackSpeed":0.8,"critChance":0.25,"critMultiplier":1.4,"damage":70,"hp":800,"initialMana":20,"magicResist":50,"mana":80,"range":1}`。

原始 JSON 摘录 35 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `PercentAttackDamage` | [5,5,5] | 客户端字段；含义按desc，未展开宏见Q03 |
| `APDamage` | [70,105,170] | 客户端字段；含义按desc，未展开宏见Q03 |
| `LeapHexRange` | [4,4,4] | 客户端字段；含义按desc，未展开宏见Q03 |
| `BaseNumStabs` | [3,3,3] | 客户端字段；含义按desc，未展开宏见Q03 |
| `DamageReductionOnLeap` | [0.3,0.3,0.3] | 普通技能；desc明确引用@DamageReductionOnLeap@；具体数值沿§2优先级，收录不等于执行政策已冻结 |

### TFT13_KogMaw — Kog'Maw

来源：`/setData/1/champions/67`；完整记录SHA-256 `c8d39c638090f7e1375e8066023d704b5f8a9d9b6fea9fb27a95820f347fbae0`。费用3；现有ID `kogmaw`。

羁绊身份：Automata → `TFT13_Hextech`；Sniper → `TFT13_Sniper`。

基础属性审阅值：`{"armor":25,"attackSpeed":0.7,"critChance":0.25,"critMultiplier":1.4,"damage":15,"hp":650,"initialMana":0,"magicResist":25,"mana":40,"range":4}`。

原始 JSON 摘录 36 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `MaxAS` | [20,20,20] | 内部参数/活跃性或单位需证实；Q03/Q05 |
| `AttackSpeed` | [0.25,0.25,0.25] | 客户端字段；含义按desc，未展开宏见Q03 |
| `Duration` | [60,60,60] | unknown；desc为本场持续，未绑定60秒字段；B2本场累计已冻结，不按60秒截断 |
| `DamageOnAttack` | [48,72,120] | 客户端字段；含义按desc，未展开宏见Q03 |
| `RangeIncreaseNumAttacks` | [3,3,3] | 客户端字段；含义按desc，未展开宏见Q03 |

### TFT13_Nami — Nami

来源：`/setData/1/champions/51`；完整记录SHA-256 `3a6ba1e2cc361643322873ff14724d9473b30059edc3775b04b30eee11dfd658`。费用3；现有ID `nami`。

羁绊身份：Emissary → `TFT13_Ambassador`；Sorcerer → `TFT13_Sorcerer`。

基础属性审阅值：`{"armor":25,"attackSpeed":0.7,"critChance":0.25,"critMultiplier":1.4,"damage":40,"hp":700,"initialMana":0,"magicResist":25,"mana":60,"range":4}`。

原始 JSON 摘录 37 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `NumBounces` | [3,3,3] | 客户端字段；含义按desc，未展开宏见Q03 |
| `Damage` | [120,180,290] | 客户端字段；含义按desc，未展开宏见Q03 |
| `SearchRange` | [3,3,3] | 客户端字段；含义按desc，未展开宏见Q03 |
| `TimesHitTarget` | [1,1,1] | 客户端字段；含义按desc，未展开宏见Q03 |

### TFT13_NunuWillump — Nunu & Willump

来源：`/setData/1/champions/47`；完整记录SHA-256 `38125dda9a9ab8a2c3db5ac3efb591b410b96cd42cb72ed380e8a7023c49c064`。费用3；main未实现。

羁绊身份：Experiment → `TFT13_Experiment`；Bruiser → `TFT13_Bruiser`；Visionary → `TFT13_Invoker`。

基础属性审阅值：`{"armor":50,"attackSpeed":0.6,"critChance":0.25,"critMultiplier":1.4,"damage":50,"hp":800,"initialMana":60,"magicResist":50,"mana":125,"range":1}`。

原始 JSON 摘录 38 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `Durability` | [0.5,0.5,0.55] | unknown；普通减伤效果见ModifiedDurability宏，但宏与此字段的计算绑定未证实；Q03-D；不排除普通减伤效果 |
| `Damage` | [30,45,65] | 客户端字段；含义按desc，未展开宏见Q03 |
| `DamageTicksPerSecond` | [2,2,2] | 客户端字段；含义按desc，未展开宏见Q03 |
| `SecondDamage` | [150,225,340] | 客户端字段；含义按desc，未展开宏见Q03 |
| `DamageDuration` | [3,3,3] | 普通技能；desc明确引用@DamageDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `HexRadius` | [2,2,2] | 客户端字段；含义按desc，未展开宏见Q03 |
| `ExperimentMaxHealthDamage` | [0.03,0.03,0.03] | 实验条件；Q04 |
| `ExperimentICD` | [1,1,1] | 实验条件；Q04 |

### TFT13_Swain — Swain

来源：`/setData/1/champions/73`；完整记录SHA-256 `fd082e4bb8b26b847e2b0ee0f61042cbda34f68346ca31914b3453d7bf69479c`。费用3；main未实现。

羁绊身份：Conqueror → `TFT13_Warband`；Form Swapper → `TFT13_FormSwapper`；Sorcerer → `TFT13_Sorcerer`。

基础属性审阅值：`{"armor":0,"attackSpeed":0.5,"critChance":0.25,"critMultiplier":1.4,"damage":50,"hp":650,"initialMana":0,"magicResist":null,"mana":10,"range":1}`。 **Q02：换形载体，MR和双形态实际属性待确认。**

原始 JSON 摘录 39 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `Heal` | [240,300,380] | 客户端字段；含义按desc，未展开宏见Q03 |
| `HealPerSecond` | [70,90,125] | 普通技能；每秒治疗量，按AP/100缩放；G05＋G06；ModifiedHealPerSecond显示宏与真正缺失公式分开见Q03 |
| `DamagePerSecond` | [40,60,95] | 普通技能；每秒魔法伤害量，按AP/100缩放；G02＋G05；与HealPerSecond分列 |
| `Duration` | [6,6,6] | 普通技能；desc明确引用@Duration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `BonusDuration` | [2,2,2] | 普通技能；desc明确引用@BonusDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |

### TFT13_TwistedFate — Twisted Fate

来源：`/setData/1/champions/68`；完整记录SHA-256 `b01874f75df9937ba2c77966da4e41a9458a6f63fa22b4c27c9bfebaadd156ff`。费用3；main未实现。

羁绊身份：Enforcer → `TFT13_Squad`；Quickstriker → `TFT13_Challenger`。

基础属性审阅值：`{"armor":25,"attackSpeed":0.7,"critChance":0.25,"critMultiplier":1.4,"damage":35,"hp":700,"initialMana":25,"magicResist":25,"mana":75,"range":4}`。

原始 JSON 摘录 40 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `BlueHeal` | [90,110,140] | 客户端字段；含义按desc，未展开宏见Q03 |
| `RedDamage` | [110,165,255] | 客户端字段；含义按desc，未展开宏见Q03 |
| `YellowDamage` | [230,345,535] | 客户端字段；含义按desc，未展开宏见Q03 |
| `StunDuration` | [1,1,1] | 普通技能；desc明确引用@StunDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |

### TFT13_Ambessa — Ambessa

来源：`/setData/1/champions/61`；完整记录SHA-256 `b26acb3fef5f3fce9b3b97dfd39b2da294c64b13108a87a686ca6a047803806c`。费用4；main未实现。

羁绊身份：Emissary → `TFT13_Ambassador`；Conqueror → `TFT13_Warband`；Quickstriker → `TFT13_Challenger`。

基础属性审阅值：`{"armor":50,"attackSpeed":0.8,"critChance":0.25,"critMultiplier":1.4,"damage":65,"hp":1100,"initialMana":40,"magicResist":50,"mana":90,"range":1}`。

原始 JSON 摘录 41 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `PercentChainAttackAD` | [1.5,1.5,3.5] | 客户端字段；含义按desc，未展开宏见Q03 |
| `PercentStrikeAD` | [2.5,2.5,5] | 客户端字段；含义按desc，未展开宏见Q03 |
| `PercentOmnivamp` | [0.25,0.25,0.45] | 客户端字段；含义按desc，未展开宏见Q03 |
| `AttackSpeed` | [1,1,1] | 客户端字段；含义按desc，未展开宏见Q03 |
| `SlamDamageAD` | [5,5,12] | 客户端字段；含义按desc，未展开宏见Q03 |

### TFT13_Corki — Corki

来源：`/setData/1/champions/52`；完整记录SHA-256 `2a6191428bda3efaffbada5b510959b11d8a03aab090d92ecae0682b11a8ae12`。费用4；现有ID `corki`。

羁绊身份：Scrap → `TFT13_Scrap`；Artillerist → `TFT13_Martialist`。

基础属性审阅值：`{"armor":30,"attackSpeed":0.75,"critChance":0.25,"critMultiplier":1.4,"damage":65,"hp":850,"initialMana":0,"magicResist":30,"mana":60,"range":4}`。

原始 JSON 摘录 42 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `BaseMissiles` | [21,21,35] | 客户端字段；含义按desc，未展开宏见Q03 |
| `PercentAD` | [0.35,0.35,0.6] | 客户端字段；含义按desc，未展开宏见Q03 |
| `FlatArmorShred` | [1,1,1] | 客户端字段；含义按desc，未展开宏见Q03 |
| `SpecialMissileNum` | [7,7,7] | 客户端字段；含义按desc，未展开宏见Q03 |
| `SpecialMissileMult` | [7,7,7] | 客户端字段；含义按desc，未展开宏见Q03 |
| `MissilesPerLaunchAttack` | [5,5,5] | 内部参数/活跃性或单位需证实；Q03/Q05 |
| `FlatDamagePerMissile` | [6,9,36] | 客户端字段；含义按desc，未展开宏见Q03 |

### TFT13_DrMundo — Dr. Mundo

来源：`/setData/1/champions/21`；完整记录SHA-256 `e1c26ab3d70738fc2530823726a7cd2dcc42f1dcb4a34951d1a48a1d1f61b887`。费用4；main未实现。

羁绊身份：Experiment → `TFT13_Experiment`；Dominator → `TFT13_Infused`。

基础属性审阅值：`{"armor":60,"attackSpeed":0.65,"critChance":0.25,"critMultiplier":1.4,"damage":60,"hp":1100,"initialMana":30,"magicResist":60,"mana":100,"range":1}`。

原始 JSON 摘录 43 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `PercentHealthHeal` | [0.18,0.18,0.18] | 客户端字段；含义按desc，未展开宏见Q03 |
| `APHeal` | [650,750,2500] | 客户端字段；含义按desc，未展开宏见Q03 |
| `PercentofHealImmediately` | [0.4,0.4,0.4] | 客户端字段；含义按desc，未展开宏见Q03 |
| `Duration` | [2,2,2] | 普通技能；desc明确引用@Duration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `APDamage` | [120,180,1000] | 客户端字段；含义按desc，未展开宏见Q03 |
| `PercentHealthDamage` | [0.07,0.07,0.35] | 客户端字段；含义按desc，未展开宏见Q03 |
| `ExperimentHealthGain` | [60,60,60] | 实验条件；Q04 |
| `BaseExperimentHealthGain` | [120,120,120] | 实验条件；Q04 |

### TFT13_Ekko — Ekko

来源：`/setData/1/champions/18`；完整记录SHA-256 `55f0823165c55ebf71b974cd7b4896735345b9096ff5b9a146f4a32fb421f832`。费用4；main未实现。

羁绊身份：Firelight → `TFT13_Hoverboard`；Scrap → `TFT13_Scrap`；Ambusher → `TFT13_Ambusher`。

基础属性审阅值：`{"armor":60,"attackSpeed":0.85,"critChance":0.25,"critMultiplier":1.4,"damage":50,"hp":1100,"initialMana":0,"magicResist":60,"mana":60,"range":1}`。

原始 JSON 摘录 44 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `NumAfterimages` | [12,12,25] | 客户端字段；含义按desc，未展开宏见Q03 |
| `NumBonusEnemies` | [2,2,4] | 客户端字段；含义按desc，未展开宏见Q03 |
| `TargetDamage` | [300,450,1200] | 客户端字段；含义按desc，未展开宏见Q03 |
| `SecondaryDamage` | [150,225,450] | 客户端字段；含义按desc，未展开宏见Q03 |
| `SpellTime` | [1.5,1.5,1.5] | 客户端字段；含义按desc，未展开宏见Q03 |
| `ShredAmount` | [5,5,5] | 客户端字段；含义按desc，未展开宏见Q03 |

### TFT13_Elise — Elise

来源：`/setData/1/champions/31`；完整记录SHA-256 `cdba65904bd42b804a509c39483fe326fc7de31b369777f599d65cef8fd0780e`。费用4；main未实现。

羁绊身份：Black Rose → `TFT13_Cabal`；Form Swapper → `TFT13_FormSwapper`；Bruiser → `TFT13_Bruiser`。

基础属性审阅值：`{"armor":0,"attackSpeed":0.5,"critChance":0.25,"critMultiplier":1.4,"damage":50,"hp":750,"initialMana":0,"magicResist":null,"mana":10,"range":1}`。 **Q02：换形载体，MR和双形态实际属性待确认。**

原始 JSON 摘录 45 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `StunDuration` | [1.75,2,8] | 普通技能；desc明确引用@StunDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `SearchRange` | [2,2,2] | 客户端字段；含义按desc，未展开宏见Q03 |
| `Damage` | [120,180,1200] | 客户端字段；含义按desc，未展开宏见Q03 |
| `HexRadius` | [2,2,2] | 客户端字段；含义按desc，未展开宏见Q03 |
| `FlatHealth` | [400,450,2000] | 客户端字段；含义按desc，未展开宏见Q03 |

### TFT13_Garen — Garen

来源：`/setData/1/champions/55`；完整记录SHA-256 `72dbc8aa890ed0dc77b97138aa31131f9193991422b97dfcbda79d2ec8c89c55`。费用4；现有ID `garen`。

羁绊身份：Emissary → `TFT13_Ambassador`；Watcher → `TFT13_Watcher`。

基础属性审阅值：`{"armor":60,"attackSpeed":0.6,"critChance":0.25,"critMultiplier":1.4,"damage":65,"hp":1000,"initialMana":60,"magicResist":60,"mana":125,"range":1}`。

原始 JSON 摘录 46 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `APShield` | [200,220,1500] | 客户端字段；含义按desc，未展开宏见Q03 |
| `PercentHealthShield` | [0.15,0.15,0.15] | 客户端字段；含义按desc，未展开宏见Q03 |
| `ShieldDuration` | [4,4,4] | 普通技能；desc明确引用@ShieldDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `ADRatio` | [2.5,2.5,15] | 客户端字段；含义按desc，未展开宏见Q03 |
| `SecondaryADRatio` | [1.25,1.25,7.5] | 客户端字段；含义按desc，未展开宏见Q03 |
| `HealPercentHealth` | [0.015,0.015,0.05] | 客户端字段；含义按desc，未展开宏见Q03 |
| `PassiveDamagePercent` | null | unknown/null；Q05 |

本条null字段：`PassiveDamagePercent`；原样保留，不替换0。

### TFT13_Heimerdinger — Heimerdinger

来源：`/setData/1/champions/33`；完整记录SHA-256 `8a159304136a02990cbdc0aa13f9f54f462c429489690ddfe60f362fc33d5f84`。费用4；main未实现。

羁绊身份：Academy → `TFT13_Academy`；Visionary → `TFT13_Invoker`。

基础属性审阅值：`{"armor":30,"attackSpeed":0.75,"critChance":0.25,"critMultiplier":1.4,"damage":40,"hp":800,"initialMana":0,"magicResist":30,"mana":40,"range":4}`。

原始 JSON 摘录 47 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `Damage` | [50,75,225] | 客户端字段；含义按desc，未展开宏见Q03 |
| `StartingRockets` | [5,5,7] | 客户端字段；含义按desc，未展开宏见Q03 |
| `NumOfCastsToIncreaseMissiles` | [1,1,1] | 客户端字段；含义按desc，未展开宏见Q03 |
| `MissileIncreasePerCast` | [1,1,1] | 客户端字段；含义按desc，未展开宏见Q03 |
| `PercentOfMissileToFocusOnTarget` | [0.5,0.5,0.5] | 内部参数/活跃性或单位需证实；Q03/Q05 |
| `AdditionalTargetRowDifferential` | [2,2,2] | 内部参数/活跃性或单位需证实；Q03/Q05 |

### TFT13_Illaoi — Illaoi

来源：`/setData/1/champions/26`；完整记录SHA-256 `1de4bf54d936d8cc348777509fce9156f58989a0515d6962215075741753e437`。费用4；main未实现。

羁绊身份：Rebel → `TFT13_Rebel`；Sentinel → `TFT13_Titan`。

基础属性审阅值：`{"armor":60,"attackSpeed":0.65,"critChance":0.25,"critMultiplier":1.4,"damage":70,"hp":1100,"initialMana":65,"magicResist":60,"mana":125,"range":1}`。

原始 JSON 摘录 48 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `SpellDuration` | [3,3,3] | 普通技能；desc明确引用@SpellDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `HealthSteal` | [50,75,225] | 客户端字段；含义按desc，未展开宏见Q03 |
| `NumEnemies` | [4,4,10] | 客户端字段；含义按desc，未展开宏见Q03 |
| `PercentBonusHealthSteal` | [0.5,0.5,0.5] | 客户端字段；含义按desc，未展开宏见Q03 |
| `DR` | [0.5,0.5,0.9] | 客户端字段；含义按desc，未展开宏见Q03 |
| `DamageResistRatio` | [0.6,0.9,7] | 客户端字段；含义按desc，未展开宏见Q03 |

### TFT13_Silco — Silco

来源：`/setData/1/champions/13`；完整记录SHA-256 `e41fbd640359f69a6b9356d2a257fbafd698d5f5482ba4f30340d08d9f879369`。费用4；main未实现。

羁绊身份：Chem-Baron → `TFT13_Crime`；Dominator → `TFT13_Infused`。

基础属性审阅值：`{"armor":30,"attackSpeed":0.75,"critChance":0.25,"critMultiplier":1.4,"damage":40,"hp":800,"initialMana":30,"magicResist":30,"mana":80,"range":4}`。

原始 JSON 摘录 49 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `Damage` | [100,200,1000] | 客户端字段；含义按desc，未展开宏见Q03 |
| `MinionsSpawned` | [4,4,8] | 客户端字段；含义按desc，未展开宏见Q03 |
| `MinionsThatAttackCurrentTarget` | [2,2,4] | 客户端字段；含义按desc，未展开宏见Q03 |
| `MinionDamage` | [36,55,100] | 客户端字段；含义按desc，未展开宏见Q03 |
| `MinionDuration` | [12,12,12] | unknown；desc未明确绑定此字段的执行用途/单位；保留、不自动激活；Q05-D |
| `MinionNumAttacks` | [5,5,5] | 客户端字段；含义按desc，未展开宏见Q03 |

### TFT13_Twitch — Twitch

来源：`/setData/1/champions/22`；完整记录SHA-256 `c8a767819c1230486789127f1fd99897e29cf4c9962e2f0a4fe64c93a1697866`。费用4；main未实现。

羁绊身份：Experiment → `TFT13_Experiment`；Sniper → `TFT13_Sniper`。

基础属性审阅值：`{"armor":30,"attackSpeed":0.75,"critChance":0.25,"critMultiplier":1.4,"damage":70,"hp":800,"initialMana":0,"magicResist":30,"mana":60,"range":6}`。

原始 JSON 摘录 50 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `TotalAttacks` | [8,8,8] | 客户端字段；含义按desc，未展开宏见Q03 |
| `AttackSpeed` | [0.85,0.85,0.85] | 客户端字段；含义按desc，未展开宏见Q03 |
| `APDamage` | [18,25,120] | 客户端字段；含义按desc，未展开宏见Q03 |
| `PercentAttackDamage` | [1.4,1.4,3] | 客户端字段；含义按desc，未展开宏见Q03 |
| `DamageReduction` | [0.4,0.4,0.2] | 普通技能；desc明确引用@DamageReduction@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `ExperimentDamageTicks` | [5,5,5] | 实验条件；Q04 |
| `ExperimentMaxHealthDamage` | [0.15,0.15,0.15] | 实验条件；Q04 |

### TFT13_Vi — Vi

来源：`/setData/1/champions/16`；完整记录SHA-256 `49e7819dd4a73374aa575bac0ccf49ffc18d17ad89cda09534ed4d60002a5d6f`。费用4；main未实现。

羁绊身份：Enforcer → `TFT13_Squad`；Pit Fighter → `TFT13_Pugilist`。

基础属性审阅值：`{"armor":50,"attackSpeed":0.85,"critChance":0.25,"critMultiplier":1.4,"damage":75,"hp":1100,"initialMana":40,"magicResist":50,"mana":100,"range":1}`。

原始 JSON 摘录 51 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `Shield` | [280,325,1200] | 客户端字段；含义按desc，未展开宏见Q03 |
| `PercentAttackDamage` | [6,6,12] | 客户端字段；含义按desc，未展开宏见Q03 |
| `PercentAttackDamage_SecondaryDamage` | [1.8,1.8,5] | 客户端字段；含义按desc，未展开宏见Q03 |
| `ShieldDuration` | [3,3,3] | 普通技能；desc明确引用@ShieldDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `StunDuration` | [1.5,1.5,1.5] | 普通技能；desc明确引用@StunDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |

### TFT13_Zoe — Zoe

来源：`/setData/1/champions/76`；完整记录SHA-256 `23fd1634ccca8d44ff6474b14cbbeab720d77c21baddd44a998c82c55ad1f168`。费用4；现有ID `zoe`。

羁绊身份：Rebel → `TFT13_Rebel`；Sorcerer → `TFT13_Sorcerer`。

基础属性审阅值：`{"armor":30,"attackSpeed":0.75,"critChance":0.25,"critMultiplier":1.4,"damage":40,"hp":800,"initialMana":20,"magicResist":30,"mana":80,"range":4}`。

原始 JSON 摘录 52 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `Damage` | [140,210,450] | 客户端字段；含义按desc，未展开宏见Q03 |
| `NumRepeats` | [2,2,4] | 客户端字段；含义按desc，未展开宏见Q03 |
| `HexLimiter` | [4,4,4] | 客户端字段；含义按desc，未展开宏见Q03 |

### TFT13_Caitlyn — Caitlyn

来源：`/setData/1/champions/17`；完整记录SHA-256 `1b7d3fe9dc909b783e17fa07b3f396d402526a2ded6df8cfadcdc3c8868a63e0`。费用5；现有ID `caitlyn`。

羁绊身份：Enforcer → `TFT13_Squad`；Sniper → `TFT13_Sniper`。

基础属性审阅值：`{"armor":40,"attackSpeed":0.55,"critChance":0.25,"critMultiplier":1.4,"damage":82,"hp":900,"initialMana":0,"magicResist":40,"mana":50,"range":13}`。

原始 JSON 摘录 53 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `RaidDuration` | [5,5,5] | 普通技能；desc明确引用@RaidDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `TotalShots` | [4,4,20] | 客户端字段；含义按desc，未展开宏见Q03 |
| `PercentAttackDamage` | [1.8,1.8,7.5] | 客户端字段；含义按desc，未展开宏见Q03 |
| `APDamage` | [20,30,100] | 客户端字段；含义按desc，未展开宏见Q03 |
| `HeadshotPercentAD` | [2.8,2.8,13.5] | 客户端字段；含义按desc，未展开宏见Q03 |
| `BonusSearchRange` | [630,630,630] | 内部参数/活跃性或单位需证实；Q03/Q05 |
| `PercentShotsFocusedOnFrontline` | [0.5,0.5,0.5] | 内部参数/活跃性或单位需证实；Q03/Q05 |
| `ResistReduction` | [20,20,20] | 普通技能；desc明确引用@ResistReduction@；具体数值沿§2优先级，收录不等于执行政策已冻结 |

### TFT13_Jayce — Jayce

来源：`/setData/1/champions/34`；完整记录SHA-256 `d71a3d830a7516494a085d638e5809abf2a6c84878fa9537402b0e026f59ff52`。费用5；main未实现。

羁绊身份：Academy → `TFT13_Academy`；Form Swapper → `TFT13_FormSwapper`。

基础属性审阅值：`{"armor":0,"attackSpeed":0.5,"critChance":0.25,"critMultiplier":1.4,"damage":50,"hp":900,"initialMana":0,"magicResist":null,"mana":10,"range":1}`。 **Q02：换形载体，MR和双形态实际属性待确认。**

原始 JSON 摘录 54 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `PercentAttackDamage` | [5,5,20] | 客户端字段；含义按desc，未展开宏见Q03 |
| `PercentADSecondaryDamage` | [2.25,2.25,15] | 客户端字段；含义按desc，未展开宏见Q03 |
| `NumAlliesShield` | [3,3,3] | 客户端字段；含义按desc，未展开宏见Q03 |
| `Shield` | [200,275,1800] | 客户端字段；含义按desc，未展开宏见Q03 |
| `ShieldDuration` | [4,4,4] | 普通技能；desc明确引用@ShieldDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `InitialGateDistanceBehindTheTarget` | [480,480,480] | 客户端字段；含义按desc，未展开宏见Q03 |
| `EnemyFlightDuration` | [0.75,0.75,0.75] | unknown；desc未明确绑定此字段的执行用途/单位；保留、不自动激活；Q05-D |
| `FlyingEnemyDamageRadius` | [290,290,290] | 客户端字段；含义按desc，未展开宏见Q03 |
| `MaxEnemySpeed` | [2300,2300,2300] | 客户端字段；含义按desc，未展开宏见Q03 |
| `MinEnemySpeed` | [1650,1650,1650] | 客户端字段；含义按desc，未展开宏见Q03 |
| `ReducedSummonHealth` | [1,1,1] | 普通技能；desc明确引用@ReducedSummonHealth@；具体数值沿§2优先级，收录不等于执行政策已冻结 |

### TFT13_Jinx — Jinx

来源：`/setData/1/champions/48`；完整记录SHA-256 `ec194cdb6af4810899246ac4ff9006a7bdc4b5a0e92b1ed6c84da12ce8b50396`。费用5；main未实现。

羁绊身份：Rebel → `TFT13_Rebel`；Ambusher → `TFT13_Ambusher`。

基础属性审阅值：`{"armor":40,"attackSpeed":0.8,"critChance":0.25,"critMultiplier":1.4,"damage":60,"hp":900,"initialMana":0,"magicResist":40,"mana":60,"range":4}`。

原始 JSON 摘录 55 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `NumOfFlameChompers` | [3,3,3] | 客户端字段；含义按desc，未展开宏见Q03 |
| `FlameChompersPercentAD` | [2.65,2.65,20] | 客户端字段；含义按desc，未展开宏见Q03 |
| `ZapPercentAD` | [2.65,2.65,20] | 客户端字段；含义按desc，未展开宏见Q03 |
| `ZapStunDuration` | [1.25,1.5,10] | 普通技能；desc明确引用@ZapStunDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `ZapLength` | [2500,2500,2500] | 客户端字段；含义按desc，未展开宏见Q03 |
| `ZapWidth` | [180,180,180] | 客户端字段；含义按desc，未展开宏见Q03 |
| `DeathRocketPercentAD` | [7,7,90.01] | 客户端字段；含义按desc，未展开宏见Q03 |
| `DeathRocketAP` | [60,90,300] | 客户端字段；含义按desc，未展开宏见Q03 |
| `DeathRocketHexes` | [6,6,6] | 客户端字段；含义按desc，未展开宏见Q03 |
| `FalloffPercent` | [0.1,0.1,0.1] | 客户端字段；含义按desc，未展开宏见Q03 |

### TFT13_LeBlanc — LeBlanc

来源：`/setData/1/champions/32`；完整记录SHA-256 `a90bde400bd72766b8ce2fbd01137459eeefd9e3b19e88b5a65fc74b586879f1`。费用5；main未实现。

羁绊身份：Black Rose → `TFT13_Cabal`；Sorcerer → `TFT13_Sorcerer`。

基础属性审阅值：`{"armor":40,"attackSpeed":0.8,"critChance":0.25,"critMultiplier":1.4,"damage":50,"hp":900,"initialMana":45,"magicResist":40,"mana":90,"range":4}`。

原始 JSON 摘录 56 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `ChainTargets` | [4,4,20] | 客户端字段；含义按desc，未展开宏见Q03 |
| `ChainDuration` | [5,5,5] | 普通技能；desc明确引用@ChainDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `Damage` | [650,975,5000] | 客户端字段；含义按desc，未展开宏见Q03 |
| `AutoDamage` | [160,240,900] | 客户端字段；含义按desc，未展开宏见Q03 |
| `DamageShare` | [0.18,0.25,1] | 客户端字段；含义按desc，未展开宏见Q03 |
| `NumAttacks` | [3,3,3] | 客户端字段；含义按desc，未展开宏见Q03 |
| `AutoKillBonus` | [0.5,0.5,0.5] | 客户端字段；含义按desc，未展开宏见Q03 |

### TFT13_Lieutenant — Sevika

来源：`/setData/1/champions/39`；完整记录SHA-256 `2232ebead4e6f235e3cd3d1aa04c98cb462203c96b9304992e7d77d0ba6c959d`。费用5；main未实现。

羁绊身份：High Roller → `TFT13_HighRoller`；Chem-Baron → `TFT13_Crime`；Pit Fighter → `TFT13_Pugilist`。

基础属性审阅值：`{"armor":60,"attackSpeed":0.9,"critChance":0.25,"critMultiplier":1.4,"damage":80,"hp":1200,"initialMana":0,"magicResist":60,"mana":60,"range":1}`。

原始 JSON 摘录 57 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `Spell1_ADPercent` | [2.4,2.4,15] | 子技能分支；Q07 |
| `Spell1_ReducedDamagePercent` | [0.5,0.5,0.5] | unknown；Sevika子技能正文未展开，活跃性/单位绑定unknown；统一缺口Q07 |
| `Spell1_MinDuration` | [2,2,2] | unknown；Sevika子技能正文未展开，活跃性/单位绑定unknown；统一缺口Q07 |
| `Spell1_Bonus_DamagePercentPerSecond` | [0.2,0.2,0.2] | 子技能分支；Q07 |
| `Spell1_HighrollBonus` | [20,20,20] | 子技能分支；Q07 |
| `APBonusDamage` | [20,30,500] | 客户端字段；含义按desc，未展开宏见Q03 |
| `Spell2_HexRadius` | [1,1,1] | 子技能分支；Q07 |
| `Spell2_Modifier` | [3,3,3] | 子技能分支；Q07 |
| `Spell2_SecondaryModifier` | [1.3,1.3,1.3] | 子技能分支；Q07 |
| `Spell2_HexKnockback` | [10,10,10] | 子技能分支；Q07 |
| `Spell2_StunDuration` | [1.5,1.5,1.5] | unknown；Sevika子技能正文未展开，活跃性/单位绑定unknown；统一缺口Q07 |
| `Spell2_Bonus_KnockbackDamage` | [4,4,10] | 子技能分支；Q07 |
| `Spell3_Modifier` | [3.2,3.2,3.2] | 子技能分支；Q07 |
| `Spell3_BleedModifier` | [0.75,0.75,0.75] | 子技能分支；Q07 |
| `Spell3_StunDuration` | [1.25,1.25,1.25] | unknown；Sevika子技能正文未展开，活跃性/单位绑定unknown；统一缺口Q07 |
| `Spell3_NumSlams` | [2,2,2] | 子技能分支；Q07 |
| `Spell3_BleedDuration` | [5,5,5] | unknown；Sevika子技能正文未展开，活跃性/单位绑定unknown；统一缺口Q07 |
| `Spell3_TargetPercentHealthDamage` | [0.2,0.2,0.2] | 子技能分支；Q07 |
| `Spell3_HexRadius` | [1,1,1] | 子技能分支；Q07 |
| `Spell3_Bonus_BleedADPercent` | [4,4,10] | 子技能分支；Q07 |
| `Spell3_Bonus_BleedDuration` | [20,20,20] | unknown；Sevika子技能正文未展开，活跃性/单位绑定unknown；统一缺口Q07 |
| `Spell3_ExecutePercentage` | [0.15,0.15,1] | 子技能分支；Q07 |
| `Spell3_ResetDashRange` | [2,2,10] | 子技能分支；Q07 |
| `Spell3_ResetDamageFalloff` | [0.8,0.8,0.8] | 子技能分支；Q07 |
| `Spell3_BonusNumChomps` | [4,4,4] | 子技能分支；Q07 |

### TFT13_Malzahar — Malzahar

来源：`/setData/1/champions/20`；完整记录SHA-256 `ffcacdc97a57eefcea69361135e268faa342da311bedcaab7b362e7bf56f2a4f`。费用5；main未实现。

羁绊身份：Automata → `TFT13_Hextech`；Visionary → `TFT13_Invoker`。

基础属性审阅值：`{"armor":40,"attackSpeed":0.8,"critChance":0.25,"critMultiplier":1.4,"damage":45,"hp":950,"initialMana":30,"magicResist":40,"mana":95,"range":4}`。

原始 JSON 摘录 58 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `Damage` | [80,120,1000] | 客户端字段；含义按desc，未展开宏见Q03 |
| `InfectionDamage` | [15,22,400] | 客户端字段；含义按desc，未展开宏见Q03 |
| `DamageTicksPerSecond` | [0.75,0.75,0.75] | 客户端字段；含义按desc，未展开宏见Q03 |
| `ShredDuration` | [4,4,4] | 普通技能；desc明确引用@ShredDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |

### TFT13_Mordekaiser — Mordekaiser

来源：`/setData/1/champions/70`；完整记录SHA-256 `d4a267dcc6cfc66c64a8ccbf6b25d6821fd18204a4f68c669ba05d48f9d680a4`。费用5；main未实现。

羁绊身份：Conqueror → `TFT13_Warband`；Dominator → `TFT13_Infused`。

基础属性审阅值：`{"armor":70,"attackSpeed":0.55,"critChance":0.25,"critMultiplier":1.4,"damage":75,"hp":1200,"initialMana":25,"magicResist":70,"mana":100,"range":1}`。

原始 JSON 摘录 59 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `DR` | [0.4,0.4,0.4] | 客户端字段；含义按desc，未展开宏见Q03 |
| `Damage` | [160,240,800] | 客户端字段；含义按desc，未展开宏见Q03 |
| `DamageBonus` | [0.25,0.25,0.25] | 客户端字段；含义按desc，未展开宏见Q03 |
| `NearestEnemies` | [4,4,4] | 客户端字段；含义按desc，未展开宏见Q03 |
| `Displacement` | [240,240,240] | 客户端字段；含义按desc，未展开宏见Q03 |
| `OmnivampPercent` | [0.3,0.3,0.3] | 客户端字段；含义按desc，未展开宏见Q03 |
| `TargetDamage` | [330,500,3000] | 客户端字段；含义按desc，未展开宏见Q03 |
| `SlamDamage` | [85,125,1500] | 客户端字段；含义按desc，未展开宏见Q03 |
| `AttackHexRadius` | [2,2,2] | 客户端字段；含义按desc，未展开宏见Q03 |
| `LineRange` | [1470,1470,1470] | 客户端字段；含义按desc，未展开宏见Q03 |
| `LineWidth` | [615,615,615] | 客户端字段；含义按desc，未展开宏见Q03 |
| `NumAttacks` | [1,1,1] | 客户端字段；含义按desc，未展开宏见Q03 |
| `EmpowerDuration` | [10,10,10] | 普通技能；desc明确引用@EmpowerDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |

### TFT13_Rumble — Rumble

来源：`/setData/1/champions/37`；完整记录SHA-256 `71851242b8523edfbb52970b66dba559c4270369ae48fc5e5d3e65bd84c365d8`。费用5；main未实现。

羁绊身份：Junker King → `TFT13_JunkerKing`；Scrap → `TFT13_Scrap`；Sentinel → `TFT13_Titan`。

基础属性审阅值：`{"armor":70,"attackSpeed":0.8,"critChance":0.25,"critMultiplier":1.4,"damage":60,"hp":1200,"initialMana":40,"magicResist":70,"mana":120,"range":1}`。

原始 JSON 摘录 60 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `Damage` | [500,750,4000] | 客户端字段；含义按desc，未展开宏见Q03 |
| `NumMissile` | [5,5,5] | 客户端字段；含义按desc，未展开宏见Q03 |
| `WoundDuration` | [5,5,5] | 普通技能；desc明确引用@WoundDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `ManaPerMissile` | [20,20,20] | 客户端字段；含义按desc，未展开宏见Q03 |
| `Tankbuster_RefreshDuration` | [3,3,3] | Junker King 条件改造；周期/持续时间及字段引用已知：每3秒执行Tankbuster伤害，`/items/1151/desc`与`effects.Tankbuster_RefreshDuration`一致；仅获得对应改造后启用，首次执行/重叠/生命周期政策仍见Q12 |
| `Tankbuster_APDamage_Level1` | 数值采用待裁决：英雄[100,100,100] / 改造effects 120 | Junker King条件改造；同源同优先级冲突，双方原值及pointer见下表；不在本轮选值；Q08/Q12 |
| `Tankbuster_APDamage_Level2` | 数值采用待裁决：英雄[150,150,150] / 改造effects 180 | Junker King条件改造；同源同优先级冲突，双方原值及pointer见下表；不在本轮选值；Q08/Q12 |
| `Tankbuster_APDamage_Level3` | [1600,1600,1600] | Junker King条件改造；Q08/Q12 |
| `SelfDestruct_ResistGainIncrease` | [0.25,0.25,0.25] | Junker King条件改造；Q08/Q12 |
| `SelfDestruct_ResistDamage_Level1` | [1.6,1.6,1.6] | Junker King条件改造；Q08/Q12 |
| `SelfDestruct_ResistDamage_Level2` | [2.4,2.4,2.4] | Junker King条件改造；Q08/Q12 |
| `SelfDestruct_ResistDamage_Level3` | conflict：源[20,20,20] / 公告200倍；不采纳待确认 | Q08 |
| `SelfDestruct_HexRadius` | [2,2,2] | Junker King条件改造；Q08/Q12 |
| `Flamethrower_Damage_Level1` | [30,30,30] | Junker King条件改造；Q08/Q12 |
| `Flamethrower_Damage_Level2` | [45,45,45] | Junker King条件改造；Q08/Q12 |
| `Flamethrower_Damage_Level3` | [600,600,600] | Junker King条件改造；Q08/Q12 |
| `Flamethrower_TicksPerSecond` | [2,2,2] | Junker King条件改造；Q08/Q12 |
| `RepairingMicrobots_RefreshDuration` | [3,3,3] | Junker King 条件改造；周期/持续时间及字段引用已知：每3秒恢复生命，`/items/1150/desc`与`effects.RepairingMicrobots_RefreshDuration`一致；仅获得对应改造后启用，首次执行/重叠/生命周期政策仍见Q12 |
| `ReparingMicrobots_MaxHealthHeal_Level1` | [0.06,0.06,0.06] | Junker King条件改造；Q08/Q12 |
| `ReparingMicrobots_MaxHealthHeal_Level2` | [0.06,0.06,0.06] | Junker King条件改造；Q08/Q12 |
| `ReparingMicrobots_MaxHealthHeal_Level3` | 数值采用待裁决：英雄[0.4,0.4,0.4] / 改造effects 0.25 | Junker King条件改造；同源同优先级冲突，双方原值及pointer见下表；不在本轮选值；Q08/Q12 |
| `PetriciteRod_RefreshDuration` | [5,5,5] | Junker King 条件改造；周期/持续时间及字段引用已知：每5秒发射一次，`/items/1145/desc`与`effects.PetriciteRod_RefreshDuration`一致；仅获得对应改造后启用，首次执行/重叠/生命周期政策仍见Q12 |
| `PetriciteRod_APDamage_Level1` | [350,350,350] | Junker King条件改造；Q08/Q12 |
| `PetriciteRod_APDamage_Level2` | [525,525,525] | Junker King条件改造；Q08/Q12 |
| `PetriciteRod_APDamage_Level3` | [6000,6000,6000] | Junker King条件改造；Q08/Q12 |
| `PetriciteRod_DOTDuration` | [15,15,15] | Junker King 条件改造；周期/持续时间及字段引用已知：该次魔法伤害持续15秒，`/items/1145/desc`与`effects.PetriciteRod_DOTDuration`一致；仅获得对应改造后启用，首次执行/重叠/生命周期政策仍见Q12 |

#### 兰博关联改造证据与同源冲突（本轮只补证，不选值）

以下三件都来自§1的同一固定归档，并列于标准`TFTSet13_Evolved`的items成员集合；不是其他模式。英雄变量和物品effects在B1优先级中同属14.24客户端来源，现有优先级不能自动裁决谁覆盖谁。改造等级Level1/2/3按兰博星级取用（1/2/3 星，与描述一致；2026-12-09 更正）；周期有证据不等于改造购买/最强兰博归属、首次执行、重叠和生命周期政策已确定（Q12）。

| 改造物品原始apiName | 原件pointer / 标准成员pointer | 完整对象SHA-256 | 正文字段绑定与已知周期 |
| --- | --- | --- | --- |
| `TFT13_JunkerKing_Tankbuster` | `/items/1151`；`/setData/8/items/85` | `d815dba669b93eb819d57fb05fe5a70a45f544c51dae8c575284bfa8b8e6ef65` | `@Tankbuster_RefreshDuration@` → 3秒（每3秒执行Tankbuster伤害） |
| `TFT13_JunkerKing_RepairingMicrobots` | `/items/1150`；`/setData/8/items/82` | `a5b307950394ed13ac6988c94b229fe734de340e3c0fe18e76b6e7c020402724` | `@RepairingMicrobots_RefreshDuration@` → 3秒（每3秒恢复生命） |
| `TFT13_JunkerKing_PertriciteRod` | `/items/1145`；`/setData/8/items/81` | `687a9a06abf09f8238c8b7f33d549364799b241e70a57b9c331052e8fd1fe3d8` | `@PetriciteRod_RefreshDuration@` → 5秒（每5秒发射一次）; `@PetriciteRod_DOTDuration@` → 15秒（该次魔法伤害持续15秒） |

`TFT13_JunkerKing_PertriciteRod`及`ReparingMicrobots`均保留源档拼写，不按英文纠错重命名。英雄来源为`/setData/1/champions/37/ability/variables`；下表给出每个原始变量索引。英雄七槽原件仍在上方，物品effects直接给标量；表中的比较采用N显示，不改原始数组。

| 字段 / 最小阻塞分支 | 英雄原值与pointer | 同档物品原值与pointer | 采用状态 |
| --- | --- | --- | --- |
| `Tankbuster_APDamage_Level1` | 原1–3星槽 `[100.0,100.0,100.0]`；`/setData/1/champions/37/ability/variables/5/value` | `120.0`；`/items/1151/effects/Tankbuster_APDamage_Level1` | **数值采用待裁决**；双方原值保留，不选择英雄值或物品值；Q08 |
| `Tankbuster_APDamage_Level2` | 原1–3星槽 `[150.0,150.0,150.0]`；`/setData/1/champions/37/ability/variables/6/value` | `180.0`；`/items/1151/effects/Tankbuster_APDamage_Level2` | **数值采用待裁决**；双方原值保留，不选择英雄值或物品值；Q08 |
| `ReparingMicrobots_MaxHealthHeal_Level3` | 原1–3星槽 `[0.4000000059604645,0.4000000059604645,0.4000000059604645]`；`/setData/1/champions/37/ability/variables/20/value` | `0.25`；`/items/1150/effects/ReparingMicrobots_MaxHealthHeal_Level3` | **数值采用待裁决**；双方原值保留，不选择英雄值或物品值；Q08 |

Q08现限四处：以上Tankbuster升级1/2、Repairing Microbots升级3，以及自毁升级3（20/公告200倍）。不扩成基础技能或所有改造均数值不明；无冲突分支也须满足相应改造资格与Q12政策才可完整签收。

### TFT13_MissMage — Mel

来源：`/setData/8/champions/85`；完整记录SHA-256 `524a16ebe3abc59f35e558b3336f268d9b5612be9c1c9c49e5fc47ed0a484d25`。费用6；main未实现。

羁绊身份：Banished Mage → `TFT13_MissMageTrait`。

基础属性审阅值：`{"armor":60,"attackSpeed":0.8,"critChance":0.25,"critMultiplier":1.4,"damage":80,"hp":1800,"initialMana":0,"magicResist":60,"mana":40,"range":3}`。

原始 JSON 摘录 61 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `NormalCastDamage` | [180,450,2700] | 客户端字段；含义按desc，未展开宏见Q03 |
| `NormalCastNumEnemies` | [3,3,3] | 客户端字段；含义按desc，未展开宏见Q03 |
| `NormalCastNumMissilesPerEnemy` | [10,10,10] | 客户端字段；含义按desc，未展开宏见Q03 |
| `AuraDuration` | [4,4,4] | unknown；desc未明确绑定此字段的执行用途/单位；保留、不自动激活；Q05-D |
| `AuraDR` | [0.2,0.2,0.2] | 内部参数/活跃性或单位需证实；Q03/Q05 |
| `DRConvertToUnstableEnergy` | [0.5,0.5,0.5] | 客户端字段；含义按desc，未展开宏见Q03 |
| `SpecialCastDamage` | [1390,3475,99999] | 客户端字段；含义按desc，未展开宏见Q03 |
| `ThirdCastNumEnemies` | [5,5,5] | 客户端字段；含义按desc，未展开宏见Q03 |
| `DashLogic_DashRange` | [9000,9000,9000] | 内部参数/活跃性或单位需证实；Q03/Q05 |
| `DashLogic_LineWidth` | null | unknown/null；Q05 |
| `DashLogic_DashSpeed` | [1600,1600,1600] | 内部参数/活跃性或单位需证实；Q03/Q05 |
| `DashLogic_MaxDashTime` | [1.5,1.5,1.5] | 内部参数/活跃性或单位需证实；Q03/Q05 |
| `ShieldAmount` | [300,600,10000] | 客户端字段；含义按desc，未展开宏见Q03 |
| `ShieldCount` | [2,2,2] | 客户端字段；含义按desc，未展开宏见Q03 |

本条null字段：`DashLogic_LineWidth`；原样保留，不替换0。

### TFT13_Viktor — Viktor

来源：`/setData/8/champions/84`；完整记录SHA-256 `f372376e83a8904ce67027915cd3d592b595d478f6130e8c83d07df9749ea3d9`。费用6；main未实现。

羁绊身份：Machine Herald → `TFT13_MachineHerald`。

基础属性审阅值：`{"armor":40,"attackSpeed":0.55,"critChance":0.25,"critMultiplier":1.4,"damage":100,"hp":1600,"initialMana":0,"magicResist":40,"mana":100,"range":4}`。 **Q11：Viktor实际能量按Machine Herald的3/8；此处是原始mana载体。**

原始 JSON 摘录 62 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `LaserHexLength` | [2,2,2] | 客户端字段；含义按desc，未展开宏见Q03 |
| `LaserMagicDamage` | [50,180,2000] | 客户端字段；含义按desc，未展开宏见Q03 |
| `LaserTrueDamage` | [25,90,1000] | 客户端字段；含义按desc，未展开宏见Q03 |
| `ShredDuration` | [5,5,5] | 普通技能；desc明确引用@ShredDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `StunDuration` | [2,3,30] | 普通技能；desc明确引用@StunDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `SpellDamage` | [100,300,9999] | 客户端字段；含义按desc，未展开宏见Q03 |
| `PercentMaxHealthDamage` | [0.08,0.2,1] | 客户端字段；含义按desc，未展开宏见Q03 |

### TFT13_Warwick — Warwick

来源：`/setData/8/champions/86`；完整记录SHA-256 `f1abac2b9f61d3869c19ab4fe90ae2dfedaef2e732fb28216f8768978eef3b37`。费用6；main未实现。

羁绊身份：Experiment → `TFT13_Experiment`；Blood Hunter → `TFT13_BloodHunter`。

基础属性审阅值：`{"armor":70,"attackSpeed":0.9,"critChance":0.25,"critMultiplier":1.4,"damage":110,"hp":2100,"initialMana":60,"magicResist":70,"mana":100,"range":1}`。

原始 JSON 摘录 63 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

技能数值审阅（1/2/3星；完整七槽原值见上）：

| 变量名 | 14.24b审阅值 | 适用性/边界 |
| --- | --- | --- |
| `BaseOmnivamp` | [0.1,0.1,0.1] | 客户端字段；含义按desc，未展开宏见Q03 |
| `APOmnivamp` | [0.1,0.15,1] | 客户端字段；含义按desc，未展开宏见Q03 |
| `BloodfrenzyAS` | [0.4,0.4,0.4] | 客户端字段；含义按desc，未展开宏见Q03 |
| `BloodfrenzyDuration` | [4,4,4] | 普通技能；desc明确引用@BloodfrenzyDuration@；具体数值沿§2优先级，收录不等于执行政策已冻结 |
| `DamagePercent` | [2,3.75,25] | 客户端字段；含义按desc，未展开宏见Q03 |
| `BaseDamage` | [180,300,1088] | 客户端字段；含义按desc，未展开宏见Q03 |
| `ExperimentStunDuration` | [1,1,1] | 实验条件；实验击杀相邻敌人眩晕；desc引用WarwickCurrentExperimentBonus秒，审阅确认该时长候选；宏/共享公式仍见Q04 |
| `ChampsToDevourTooltipOnly` | [5,5,5] | 客户端字段；含义按desc，未展开宏见Q03 |

## 7. 全羁绊原始记录、档位、效果和数值（37条）

原desc是各档公共语义；逐档minUnits/maxUnits及全部variables给出档位效果参数。后附最终审阅表将公告覆盖带入具体档位，raw不变；每档参数和公共desc共同解释效果，不能把hash键当官方命名参数。Teamup单列强化身份/激活证据，不计普通阵容自然羁绊。

| 标准模式强化apiName | 名称 | 来源pointer / 完整记录hash | 原始激活描述（未展开宏保留） |
| --- | --- | --- | --- |
| TFT13_TeamupAugment_Reunion | Trait: Reunion | /items/0；SHA-256 a0e65e2b0b933b2cb253d9268cd207fed10169463eacfcaabb5d56684f3accd4 | When Vi casts, Ekko releases 3 afterimages towards her target dealing @EkkoAfterImageReducedDamage*100@% damage. When Ekko casts, Vi slams an earthquake towards his target dealing @ViEarthquakeReducedDamage*100@% damage.<br><br>Gain a Vi and Ekko. |
| TFT13_TeamupAugment_UnlikelyDuo | Trait: Unlikely Duo | /items/4；SHA-256 402be59cdb61f54ebcda802ba45aa8b0b1c86bdecb6a068e4fecd098da76c1bc | Jinx and Sevika gain @AD*100@% Attack Damage and @Health@ Health. Whenever one casts, they grant the other @Mana@ mana. Sevika's arm is luckier.<br><br>Gain a Jinx and Sevika. |
| TFT13_TeamupAugment_Geniuses | Trait: Geniuses | /items/13；SHA-256 eb95506400dc1049b28529d05dd3d56ec55fcf7856857daf257cca0d3e615ef2 | When Heimerdinger casts, Ekko releases @NumEkkoAfterImages@ afterimages, each dealing @ReducedEkkoDamage*100@% damage. When Ekko casts, Heimerdinger fires @NumHeimerMissiles@ missiles, each dealing @ReducedHeimerDamage*100@% damage.<br><br>Gain a Heimerdinger, Ekko, and a Jeweled Gauntlet. |
| TFT13_TeamupAugment_Betrayal | Trait: Betrayal | /items/17；SHA-256 0c26282aecf4429976167d20d6ee55c8700209e92fa09f814d36f6a03758ba3e | Maddie always targets Ambessa's target with her Ability and attacks. Every round where either gets at least @NumKills@ kills, gain a Maddie.<br><br>Gain a Maddie and Ambessa. |
| TFT13_TeamupAugment_BloodBrothers | Trait: What Could Have Been | /items/31；SHA-256 be6d08f78268f0bc534d7de627e5e1c3374e81f0de80e1536305082f8b9a6df9 | Vander gains @MaxHealthGainPerCast@ permanent max Health each time Silco casts. Silco gains @APGainPerDeath@ permanent Ability Power each time Vander dies.<br><br>Gain a 2-star Vander, a Silco, and a Spear of Shojin. |
| TFT13_TeamupAugment_Sisters | Trait: Sisters | /items/33；SHA-256 e026d33b818973b0cc90b9c4f844355b494f2a042b64d060270a1a73829704e3 | Gain the Sister Trait. When Vi scores a takedown, Jinx gains @ASBuff*100@% bonus Attack Speed for @JinxDuration@ seconds. When Jinx scores a takedown, Vi gains @ADBuff*100@% bonus Attack Damage for @ViDuration@ seconds.<br><br>Gain a Vi and Jinx. |
| TFT13_TeamupAugment_Menaces | Trait: Menaces | /items/75；SHA-256 381e8879c313fbb0266d0126efd820adff58847de70af27a6fce842efbd94f3b | While fielded with Silco, Powder gains Dominator, but no longer benefits from Family. When her monkey explodes, it creates @TOOLTIPONLYNumMonstrosities@ of Silco's monstrosities.<br><br>Gain a 2-star Powder and a Silco. |
| TFT13_TeamupAugment_Mentorship | Trait: Martial Law | /items/80；SHA-256 8121810abed47fcc4ffadce19ab24a55d9cfda937c5bb3e0681a48a8b3301352 | When Ambessa casts, Caitlyn fires an empowered attack at the target, dealing @TOOLTIPONLYCAITAD@% damage. Ambessa gains @TOOLTIPONLYADSHARE@% of Caitlyn's Attack Damage.<br><br>Gain a Caitlyn and Ambessa. |

### TFT13_Academy — Academy

来源：`/setData/1/traits/17`；完整记录SHA-256 `4092b745bafe109288b183140999eacd5072d308148d0854c7cb58ce9ba24421`；分类：常规/专属。

原始 JSON 摘录 64 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 3 | 3 | {"BaseValues":0.05,"NumOfItems":1,"PercentIncreaseSponsored":0.02} |
| 4 | 4 | {"BaseValues":0.05,"NumOfItems":2,"PercentIncreaseSponsored":0.03} |
| 5 | 5 | {"BaseValues":0.05,"NumOfItems":3,"PercentIncreaseSponsored":0.05} |
| 6 | 25000 | {"BaseValues":0.05,"NumOfItems":3,"PercentIncreaseSponsored":0.09} |

### TFT13_Ambassador — Emissary

机制关系：Ambessa对手进度→S06(c)/Q12；PlayersDefeated/7及每名对手双抗+2为原件已知事实；单人身份、去重、封顶7和结算收据仍待提出政策。不能改用AmbessaArmor_PVE或每胜一场计新对手；只影响使者奖励/完整四使者，不阻塞基础技能。

来源：`/setData/1/traits/6`；完整记录SHA-256 `41cfa4eaa2dc19627d9337e03e9ebc37b740ff1d3f12e9667959b2b6ed4aae02`；分类：常规/专属。

原始 JSON 摘录 65 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 1 | 1 | {"AmbessaArmor":2,"AmbessaArmor_PVE":4,"BonusAS":null,"BonusHealth":200,"CCImmuneDuration":8,"GarenHealthPercent":0.12,"NamiMana":2,"SelfishDamageAmp":0.2,"StarAS":0.06,"{3854f478}":2,"{4b20f990}":null,"{845be53a}":4} |
| 4 | 4 | {"AmbessaArmor":2,"AmbessaArmor_PVE":4,"BonusAS":null,"BonusHealth":200,"CCImmuneDuration":8,"GarenHealthPercent":0.12,"NamiMana":2,"SelfishDamageAmp":0.2,"StarAS":0.06,"{3854f478}":2,"{4b20f990}":null,"{845be53a}":4} |

### TFT13_Ambusher — Ambusher

来源：`/setData/1/traits/11`；完整记录SHA-256 `2033dfad41a14a3c3e94d012799a30b4df65b01fe9381ff44d257347533a7488`；分类：常规/专属。

原始 JSON 摘录 66 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 2 | 2 | {"CritChance":0.25,"CritDamage":0.1} |
| 3 | 3 | {"CritChance":0.35,"CritDamage":0.2} |
| 4 | 4 | {"CritChance":0.45,"CritDamage":0.25} |
| 5 | 25000 | {"CritChance":0.55,"CritDamage":0.25,"DamageReductionPct":0.15} |

### TFT13_BloodHunter — Blood Hunter

来源：`/setData/8/traits/32`；完整记录SHA-256 `f7a387fe070893f37152bdf657b54ea229848687a91d21a62a05f47f71b4cb4e`；分类：常规/专属。

原始 JSON 摘录 67 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 1 | 25000 | {"DevourHealing":400,"EnemyHealthPercentThreshold":0.15,"ManaPerKill":50,"{84534a47}":5} |

### TFT13_Bruiser — Bruiser

来源：`/setData/1/traits/27`；完整记录SHA-256 `43b4d03516def2c95dfd7e4c6581abff28ca691636279eb2339bfea6b79cc201`；分类：常规/专属。

原始 JSON 摘录 68 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 2 | 3 | {"BonusPercentHealth":0.2,"TeamFlatHealth":100} |
| 4 | 5 | {"BonusPercentHealth":0.45,"TeamFlatHealth":100} |
| 6 | 25000 | {"BonusPercentHealth":0.8,"TeamFlatHealth":100} |

### TFT13_Cabal — Black Rose

来源：`/setData/1/traits/29`；完整记录SHA-256 `fa787b13cac1a502e0e84f743a3a590b4b1a21a8876d063a3eb591015e68f09e`；分类：常规/专属。

原始 JSON 摘录 69 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 3 | 3 | {"NumCastsToUnlock":5,"PercentHealthPerStarLevel":0.15,"PercentHealthUnlock":0.65,"{2c6be05c}":0.12,"{2e45fc86}":40,"{85b293ec}":0.35,"{92ef9cd7}":4} |
| 4 | 4 | {"NumCastsToUnlock":5,"PercentHealthPerStarLevel":0.15,"PercentHealthUnlock":0.65,"{2c6be05c}":0.12,"{2e45fc86}":45,"{85b293ec}":0.35,"{92ef9cd7}":4} |
| 5 | 6 | {"NumCastsToUnlock":5,"PercentHealthPerStarLevel":0.15,"PercentHealthUnlock":0.65,"{2c6be05c}":0.12,"{2e45fc86}":50,"{85b293ec}":0.35,"{92ef9cd7}":4} |
| 7 | 25000 | {"NumCastsToUnlock":5,"PercentHealthPerStarLevel":0.15,"PercentHealthUnlock":0.65,"{2c6be05c}":0.12,"{2e45fc86}":100,"{85b293ec}":0.35,"{92ef9cd7}":4} |

Q06：上述hash变量含义未证实；Sion阶段成长/5档盾晕/7档复活的公告值与治疗语义见§2.1，不凭hash变量强行映射。

### TFT13_Challenger — Quickstriker

来源：`/setData/1/traits/30`；完整记录SHA-256 `7cb5b27f1e2db73783900c19e9f8be901c87671ab9cea0daf63c20c237e7fcd3`；分类：常规/专属。

原始 JSON 摘录 70 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 2 | 2 | {"MaxBonusAS":0.6,"MinBonusAS":0.2,"{0e9453af}":null,"{bdb9953b}":200} |
| 3 | 3 | {"MaxBonusAS":0.8,"MinBonusAS":0.3,"{0e9453af}":null,"{bdb9953b}":200} |
| 4 | 25000 | {"MaxBonusAS":1,"MinBonusAS":0.4,"ShieldAmount":200,"ShieldDuration":3,"{0e9453af}":null,"{bdb9953b}":200} |

### TFT13_Crime — Chem-Baron

来源：`/setData/1/traits/18`；完整记录SHA-256 `0fca89eb05a172271b7003ae6b2950139f3442810d5ad0fc652ba35c853b75b9`；分类：常规/专属。

原始 JSON 摘录 71 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 3 | 3 | {"HealthPerSkip":20,"MinStreakLength":3,"ShimmerBreakpoint":100,"ShimmerPerCombat":15,"ShimmerPerCombatStreaking":35,"ShimmerPerCombatStreaking_HR":50,"ShimmerPerCombat_HR":25,"ShimmerPerDeath_PVE":1,"ShimmerPerRound_PVE":15,"{ecbc38fd}":1} |
| 4 | 4 | {"HealthPerSkip":60,"MinStreakLength":3,"ShimmerBreakpoint":100,"ShimmerPerCombat":20,"ShimmerPerCombatStreaking":45,"ShimmerPerCombatStreaking_HR":60,"ShimmerPerCombat_HR":30,"ShimmerPerDeath_PVE":1,"ShimmerPerRound_PVE":20,"{ecbc38fd}":1} |
| 5 | 5 | {"HealthPerSkip":110,"MinStreakLength":3,"ShimmerBreakpoint":100,"ShimmerPerCombat":20,"ShimmerPerCombatStreaking":55,"ShimmerPerCombatStreaking_HR":70,"ShimmerPerCombat_HR":35,"ShimmerPerDeath_PVE":2,"ShimmerPerRound_PVE":30,"{ecbc38fd}":1} |
| 6 | 6 | {"HealthPerSkip":160,"MinStreakLength":3,"ShimmerBreakpoint":100,"ShimmerPerCombat":25,"ShimmerPerCombatStreaking":70,"ShimmerPerCombatStreaking_HR":90,"ShimmerPerCombat_HR":45,"ShimmerPerDeath_PVE":3,"ShimmerPerRound_PVE":40,"{ecbc38fd}":1} |
| 7 | 25000 | {"HealthPerSkip":220,"MinStreakLength":3,"ShimmerBreakpoint":100,"ShimmerPerCombat":30,"ShimmerPerCombatStreaking":100,"ShimmerPerCombatStreaking_HR":125,"ShimmerPerCombat_HR":60,"ShimmerPerDeath_PVE":15,"ShimmerPerRound_PVE":65,"{ecbc38fd}":1} |

### TFT13_Experiment — Experiment

来源：`/setData/1/traits/26`；完整记录SHA-256 `dd37b2a8e576618d596c4ce1122fa3a4cda2da1c9ceac1cebf00a591a2972c5e`；分类：常规/专属。

原始 JSON 摘录 72 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 3 | 4 | {"ExperimentBonusIncrease":null,"MaxHealth":100,"NumLaboratory":2,"{a02e81c2}":1.15} |
| 5 | 6 | {"ExperimentBonusIncrease":null,"MaxHealth":300,"NumLaboratory":3,"{a02e81c2}":1.3} |
| 7 | 25000 | {"ExperimentBonusIncrease":1,"MaxHealth":300,"NumLaboratory":3,"{a02e81c2}":1.5} |

### TFT13_Family — Family

来源：`/setData/1/traits/10`；完整记录SHA-256 `3e90d83f47746fe473edadb9b826a0e7aaf66046e786fab5339f47001470ada2`；分类：常规/专属。

原始 JSON 摘录 73 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 3 | 3 | {"AttackSpeed":0.2,"DamageReduction":0.2,"ManaReduction":0.25} |
| 4 | 4 | {"AttackSpeed":0.2,"DamageReduction":0.2,"ManaReduction":0.3} |
| 5 | 25000 | {"AttackSpeed":0.2,"DamageReduction":0.2,"ManaReduction":0.4,"{01fcc30b}":0.75,"{217874f1}":2.5,"{43cb93dd}":1.25,"{46c3fc24}":1.5,"{6fc9f267}":17,"{8173be81}":2,"{9000fe5b}":2,"{92029cea}":0.5} |

### TFT13_FormSwapper — Form Swapper

来源：`/setData/1/traits/5`；完整记录SHA-256 `a08c37d550d03dc3af6780ec3c621373e092fb0830f837b9c7bc652e3ae46bd2`；分类：常规/专属。

原始 JSON 摘录 74 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 2 | 3 | {"DA":0.2,"DR":0.15} |
| 4 | 25000 | {"DA":0.4,"DR":0.3} |

### TFT13_Hextech — Automata

来源：`/setData/1/traits/0`；完整记录SHA-256 `c2c700bbea168f5cd379e7171646e39d682ffd15b3e7361936ca30e467d070e8`；分类：常规/专属。

原始 JSON 摘录 75 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 2 | 3 | {"ConversionDamagePct":0.25,"MagicDamage":150,"Resists":25,"TriggerNumCrystals":20,"{a142f31c}":1} |
| 4 | 5 | {"ConversionDamagePct":0.25,"MagicDamage":400,"Resists":60,"TriggerNumCrystals":20,"{a142f31c}":1} |
| 6 | 25000 | {"ConversionDamagePct":0.25,"MagicDamage":1100,"Resists":140,"TriggerNumCrystals":20,"{a142f31c}":1} |

### TFT13_HighRoller — High Roller

来源：`/setData/1/traits/16`；完整记录SHA-256 `dffe810bca6397d154fcc8f6e4e2f0b8dd85280e656200f4dfeafe8335600dac`；分类：常规/专属。

原始 JSON 摘录 76 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 1 | 25000 | {"Bonus1NumRockets":8,"Bonus1RocketDamage":100,"Bonus2ShieldAmount":500,"Bonus2ShieldDuration":4,"Bonus4Gold":3,"Durability":0.8,"Duration":1.5,"{01148678}":0.35,"{267deafa}":0.35,"{52aec87f}":0.1,"{592d23e5}":0.35,"{699f6a87}":0.2,"{9ad9e572}":0.005,"{9b22c5ec}":null,"{bcedb441}":1.5,"{e1fc0fa1}":0.245,"{e640e05f}":0.4} |

### TFT13_Hoverboard — Firelight

机制关系：周期位移→S01(c)，自上次突进累计承伤→S05(b)金额账本→G06治疗；6秒周期、2/3/4档20%/33%/40%已知。承伤口径、清零/恢复及取样政策仍待提出，Zeri/Scar/Ekko为羁绊消费者，不重复计入技能需求数。

来源：`/setData/1/traits/24`；完整记录SHA-256 `ba5464a542595503ad156eed412037d609ec7e2173b28d9f00b3f6a402340a8a`；分类：常规/专属。

原始 JSON 摘录 77 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 2 | 2 | {"Duration":6,"PercentDamageTakenHeal":0.2,"{0a9a9714}":null,"{3c0d594a}":1} |
| 3 | 3 | {"Duration":6,"PercentDamageTakenHeal":0.33,"{0a9a9714}":null,"{3c0d594a}":1} |
| 4 | 25000 | {"Duration":6,"PercentDamageTakenHeal":0.4,"{0a9a9714}":3.5,"{3c0d594a}":1} |

### TFT13_Infused — Dominator

来源：`/setData/1/traits/20`；完整记录SHA-256 `a7c3345afd4354519c69186abf05306aa87b4bd9d6cdb25768ce803001283e4c`；分类：常规/专属。

原始 JSON 摘录 78 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 2 | 3 | {"APPercent":0.25,"ShieldAmount":350,"ShieldDuration":15} |
| 4 | 5 | {"APPercent":0.45,"ShieldAmount":500,"ShieldDuration":15} |
| 6 | 25000 | {"APPercent":0.65,"ShieldAmount":700,"ShieldDuration":15} |

### TFT13_Invoker — Visionary

来源：`/setData/1/traits/13`；完整记录SHA-256 `2c26ad80e12ef92fcd300cc82b78bc4d8b2d4a3fb96115a9e65fc9a3d15b8cd4`；分类：常规/专属。

原始 JSON 摘录 79 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 2 | 3 | {"EnlightenedBonusMana":0.25} |
| 4 | 5 | {"EnlightenedBonusMana":0.5} |
| 6 | 7 | {"EnlightenedBonusMana":0.8} |
| 8 | 25000 | {"AllyHealing":0.2,"EnlightenedBonusMana":1} |

### TFT13_JunkerKing — Junker King

来源：`/setData/1/traits/28`；完整记录SHA-256 `e800f66a9e3f0fe2cf6caeb3af74e4eb7b52c9c6fc44a5c55c61959e0a243595`；分类：常规/专属。

原始 JSON 摘录 80 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 1 | 25000 | {"NumRounds1Star":3,"NumRounds1Star_HR":2,"{7b91cfd3}":2,"{da177dfb}":1,"{ea33712c}":3,"{ed4fa85a}":1} |

### TFT13_MachineHerald — Machine Herald

来源：`/setData/8/traits/30`；完整记录SHA-256 `eb24196e4b887f1844c06f3227455342de17ec05ca5ef0138eb6dd79e230948c`；分类：常规/专属。

原始 JSON 摘录 81 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 1 | 25000 | {"AS":0.55,"MaxMana":8,"startingmana":3,"{80af2f77}":1} |

资源字段startingmana原4→B3，MaxMana8；AS0.55。原始英雄stats法力0/100仅载体，转换比例和资源资格见Q11。

### TFT13_Martialist — Artillerist

来源：`/setData/1/traits/4`；完整记录SHA-256 `d081ea2fab85f4036e281f1b878aa15a3d9bf688a1c7b81005c86eacf62c64b0`；分类：常规/专属。

原始 JSON 摘录 82 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 2 | 3 | {"AD":0.1,"NumOfAttacks":5,"PercentDamage":1.25} |
| 4 | 5 | {"AD":0.45,"NumOfAttacks":5,"PercentDamage":1.25} |
| 6 | 25000 | {"AD":0.7,"NumOfAttacks":4,"PercentDamage":2.5} |

### TFT13_MissMageTrait — Banished Mage

来源：`/setData/8/traits/4`；完整记录SHA-256 `e2f7addd99ba432b9bab065d27f3577cd663c0df513897b814e23479738cae66`；分类：常规/专属。

原始 JSON 摘录 83 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 1 | 25000 | {"MinimumCasts":12,"MinimumCastsDU":12,"MinimumCastsHR":6,"MissMageHealDU":15,"ProcDamageAmp":0.1,"ProcDamageAmpDU":0.1,"ProcDamageAmpHR":0.1,"{00885e86}":1} |

标准MinimumCasts12；HR6/DU参数保留不采用。官方说明救至1HP、后获10%永久增伤；玩家免淘汰属于S13，见Q12。

### TFT13_Pugilist — Pit Fighter

来源：`/setData/1/traits/21`；完整记录SHA-256 `eb89ea48f9c54c0565d6afce7b37ada81e5a71a6dfe3505710ae069b7ecb630d`；分类：常规/专属。

原始 JSON 摘录 84 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 2 | 3 | {"Duration":2,"HealPercent":0.1,"HealthThreshold":0.5,"OmnivampPercent":0.15,"TrueDamagePercent":0.06} |
| 4 | 5 | {"Duration":2,"HealPercent":0.25,"HealthThreshold":0.5,"OmnivampPercent":0.15,"TrueDamagePercent":0.12} |
| 6 | 7 | {"Duration":2,"HealPercent":0.4,"HealthThreshold":0.5,"OmnivampPercent":0.15,"TrueDamagePercent":0.2} |
| 8 | 25000 | {"Duration":2,"HealPercent":0.8,"HealthThreshold":0.5,"OmnivampPercent":0.15,"TrueDamagePercent":0.4} |

### TFT13_Rebel — Rebel

来源：`/setData/1/traits/19`；完整记录SHA-256 `897d8f5748f0214b5dff96cd8f0e10ecd27debe636d4b59f924d60f86741fad9`；分类：常规/专属。

原始 JSON 摘录 85 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 3 | 4 | {"ADAP":0.2,"BurstAS":0.6,"BurstDuration":5,"ForceDuration":null,"MaxHealthIncrease":0.12,"PercentHealthTrigger":0.25,"PercentMaxHealthBonus":null,"StunDuration":null,"{1ec59053}":null} |
| 5 | 6 | {"ADAP":0.4,"BurstAS":0.6,"BurstDuration":5,"ForceDuration":null,"MaxHealthIncrease":0.12,"PercentHealthTrigger":0.25,"PercentMaxHealthBonus":0.12,"StunDuration":null,"{1ec59053}":null} |
| 7 | 9 | {"ADAP":0.45,"BurstAS":0.6,"BurstDuration":5,"ForceDuration":null,"MaxHealthIncrease":0.12,"PercentHealthTrigger":0.25,"PercentMaxHealthBonus":0.15,"StunDuration":2,"{1ec59053}":null} |
| 10 | 25000 | {"ADAP":0.5,"BurstAS":0.6,"BurstDuration":5,"ForceDuration":12,"MaxHealthIncrease":0.12,"PercentHealthTrigger":0.25,"PercentMaxHealthBonus":0.3,"StunDuration":2,"{1ec59053}":1} |

### TFT13_Scrap — Scrap

来源：`/setData/1/traits/3`；完整记录SHA-256 `90d73c499e7b86decdb4712c3f2842c1a30605a0e46a23b74d1638692c479c47`；分类：常规/专属。

原始 JSON 摘录 86 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 2 | 3 | {"HPShieldAmount":25,"NumComponents":1,"ShieldDuration":20,"{659aef8d}":null,"{7e2474c8}":null} |
| 4 | 5 | {"HPShieldAmount":35,"NumComponents":3,"ShieldDuration":20,"{659aef8d}":null,"{7e2474c8}":null} |
| 6 | 8 | {"HPShieldAmount":50,"NumComponents":20,"ShieldDuration":20,"{659aef8d}":1,"{7e2474c8}":null} |
| 9 | 25000 | {"HPShieldAmount":60,"NumComponents":20,"ShieldDuration":20,"{659aef8d}":1,"{7e2474c8}":1} |

### TFT13_Sniper — Sniper

来源：`/setData/1/traits/14`；完整记录SHA-256 `13dd5ac2ebb8442285868a4b3edec92709bdfee00c2de3374e6ac96056115bfe`；分类：常规/专属。

原始 JSON 摘录 87 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 2 | 3 | {"BonusHexRangeIncrease":null,"PercentDamageIncrease":7} |
| 4 | 5 | {"BonusHexRangeIncrease":null,"PercentDamageIncrease":18} |
| 6 | 25000 | {"BonusHexRangeIncrease":5,"PercentDamageIncrease":36} |

### TFT13_Sorcerer — Sorcerer

来源：`/setData/1/traits/2`；完整记录SHA-256 `d6a1dad3defb7a0daa3a75a8fece467a6857ed82614e19e9ceba21d8687d6715`；分类：常规/专属。

原始 JSON 摘录 88 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 2 | 3 | {"BaseAP":20,"TeamAP":10} |
| 4 | 5 | {"BaseAP":50,"TeamAP":10} |
| 6 | 7 | {"BaseAP":95,"TeamAP":10} |
| 8 | 25000 | {"BaseAP":125,"DamageDecrease":0.25,"DamageDecreaseDuration":3,"TeamAP":10} |

### TFT13_Squad — Enforcer

来源：`/setData/1/traits/23`；完整记录SHA-256 `014de0cfd8af1496b5e1f5e7523863ec90d467881c4eda9f992f6ac10bb657bf`；分类：常规/专属。

原始 JSON 摘录 89 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 2 | 3 | {"AttackSpeedPerWantedKill":0.3,"BaseDA":0.12,"NumOfWantedEnemies":1,"PercentMaxHealthShield":0.12,"{36b1550f}":null,"{9edd4912}":null} |
| 4 | 5 | {"AttackSpeedPerWantedKill":0.3,"BaseDA":0.2,"NumOfWantedEnemies":2,"PercentMaxHealthShield":0.2,"{36b1550f}":null,"{9edd4912}":null} |
| 6 | 7 | {"AttackSpeedPerWantedKill":0.3,"BaseDA":0.33,"NumOfWantedEnemies":4,"PercentMaxHealthShield":0.3,"{36b1550f}":null,"{9edd4912}":null} |
| 8 | 9 | {"AttackSpeedPerWantedKill":0.3,"BaseDA":0.5,"NumOfWantedEnemies":5,"PercentMaxHealthShield":0.4,"{36b1550f}":null,"{9edd4912}":null} |
| 10 | 25000 | {"AttackSpeedPerWantedKill":0.3,"BaseDA":1.5,"NumOfWantedEnemies":99,"PercentMaxHealthShield":1,"{36b1550f}":null,"{9edd4912}":1} |

文案的PercentMaxHealthShield*100*100有重复百分比显示疑点，采纳effects的比例（2/4/6/8/10档12/20/30/40/100%），不把显示宏100倍当真实护盾。10档没收资格以14.24公告排除非英雄和纹章，生命周期见Q09。

### TFT13_Teamup_Betrayal — Betrayal

来源：`/setData/8/traits/28`；完整记录SHA-256 `ea80a4b4b22c49b3561a6ff6492d7ac45f818d063127d559c9a8f3d8ae445f50`；分类：强化解锁关系（Q15）。

原始 JSON 摘录 90 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 2 | 25000 | {"NumKills":2} |

### TFT13_Teamup_BloodBrothers — What Could Have Been

来源：`/setData/1/traits/22`；完整记录SHA-256 `a377ba86339e954cc114261fc5895932fca97d549c0199b5d192f7ae70f49f3f`；分类：强化解锁关系（Q15）。

原始 JSON 摘录 91 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 2 | 25000 | {"APGainPerDeath":6,"MaxHealthGainPerCast":30} |

### TFT13_Teamup_Geniuses — Geniuses

来源：`/setData/1/traits/31`；完整记录SHA-256 `2d7bcf521cad66a0c395fa390fa7aee09349e699054b6240a47cc664619491f3`；分类：强化解锁关系（Q15）。

原始 JSON 摘录 92 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 2 | 25000 | {"NumEkkoAfterImages":3,"NumHeimerMissiles":3,"ReducedEkkoDamage":0.33,"ReducedHeimerDamage":1.2} |

### TFT13_Teamup_Menaces — Menaces

来源：`/setData/1/traits/1`；完整记录SHA-256 `ad423296cbe696ee6287706b84d5b6530feca4d3ce332bd94c4a51f9311610a0`；分类：强化解锁关系（Q15）。

原始 JSON 摘录 93 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 2 | 25000 | {"NumMonstrosities":3} |

### TFT13_Teamup_Mentorship — Martial Law

来源：`/setData/1/traits/7`；完整记录SHA-256 `a22640cfffa88100fd001e12e68edc59aa772fdd83720170a045a2fb084341e4`；分类：强化解锁关系（Q15）。

原始 JSON 摘录 94 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 2 | 25000 | {"ADShare":0.25,"CaitAD":2.25} |

### TFT13_Teamup_Reunion — Reunion

来源：`/setData/1/traits/9`；完整记录SHA-256 `1f07b2b22d4d391dfc6d676d9e42ed102853dac999e469ed1e753133b7663a46`；分类：强化解锁关系（Q15）。

原始 JSON 摘录 95 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 2 | 25000 | {"EkkoAfterImageReducedDamage":0.5,"ViEarthquakeReducedDamage":1.5} |

### TFT13_Teamup_Sisters — Sisters

来源：`/setData/1/traits/12`；完整记录SHA-256 `c1177d4304208b2ddeb45504f601e03b4edabe270cb64a9adcff281577b405ea`；分类：强化解锁关系（Q15）。

原始 JSON 摘录 96 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 2 | 25000 | {"ADBuff":0.4,"ASBuff":0.75,"JinxDuration":5,"ViDuration":7} |

### TFT13_Teamup_UnlikelyDuo — Unlikely Duo

来源：`/setData/1/traits/25`；完整记录SHA-256 `e00b8fcc2824ceaa6e3fdbe5d0937876a978294e350b6b7f53ee656e34b769fa`；分类：强化解锁关系（Q15）。

原始 JSON 摘录 97 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 2 | 25000 | {"AD":0.1,"Health":100,"Mana":10,"{1e90fa01}":0.1} |

### TFT13_Titan — Sentinel

来源：`/setData/1/traits/8`；完整记录SHA-256 `689ed3f7c9b0b625cfb8b219691a9f440cbb3aef5a97f0d3e360d3a8e4fc7fd7`；分类：常规/专属。

原始 JSON 摘录 98 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 2 | 3 | {"BonusArmor":12,"{5921fc26}":2} |
| 4 | 5 | {"BonusArmor":25,"{5921fc26}":2} |
| 6 | 25000 | {"BonusArmor":42,"{5921fc26}":2} |

### TFT13_Warband — Conqueror

来源：`/setData/1/traits/15`；完整记录SHA-256 `f301b1b00489d55fcde28879a5034c6a54fe22e9c0bfebb7a550b53d502a6255`；分类：常规/专属。

原始 JSON 摘录 99 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 2 | 3 | {"ADAPBase":0.18,"PercentIncreasePerChest":0.05,"StacksPerKill":1} |
| 4 | 5 | {"ADAPBase":0.25,"PercentIncreasePerChest":0.05,"StacksPerKill":3} |
| 6 | 8 | {"ADAPBase":0.4,"PercentIncreasePerChest":0.05,"StacksPerKill":6} |
| 9 | 25000 | {"ADAPBase":1,"PercentIncreasePerChest":0.05,"StacksPerKill":20} |

### TFT13_Watcher — Watcher

来源：`/setData/1/traits/32`；完整记录SHA-256 `bfe633f16b03d52b3e8c6b77b43cf757a013ba7f39c1272ad5c8401fcd540d65`；分类：常规/专属。

原始 JSON 摘录 100 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

各档最终审阅参数（N显示；比例、点数和模式边界按§1.2）：

| 档位minUnits | maxUnits | 14.24b最终variables |
| --- | --- | --- |
| 2 | 3 | {"BaseDR":0.15,"HealthBreakpoint":0.5,"IncreasedDR":0.3} |
| 4 | 5 | {"BaseDR":0.25,"HealthBreakpoint":0.5,"IncreasedDR":0.45} |
| 6 | 25000 | {"BaseDR":0.35,"HealthBreakpoint":0.5,"IncreasedDR":0.5} |

## 8. 排除项、召唤证据与可复核检查

### 8.1 不计入英雄/上线羁绊数的记录

| 原件pointer | apiName | 名称/费用 | 排除原因 |
| --- | --- | --- | --- |
| /setData/1/champions/0 | TFT_BlueGolem | Golem / 1 | 无英雄羁绊；野怪/召唤/道具，不入标准英雄目录 |
| /setData/1/champions/1 | TFT9_SLIME_Crab | Rift Scuttler / 1 | 无英雄羁绊；野怪/召唤/道具，不入标准英雄目录 |
| /setData/1/champions/2 | TFT_TrainingDummy | Target Dummy / 1 | 无英雄羁绊；野怪/召唤/道具，不入标准英雄目录 |
| /setData/1/champions/3 | TFT_Voidspawn | Voidspawn / 1 | 无英雄羁绊；野怪/召唤/道具，不入标准英雄目录 |
| /setData/1/champions/4 | TFT_Krug | Krug / 1 | 无英雄羁绊；野怪/召唤/道具，不入标准英雄目录 |
| /setData/1/champions/5 | TFT_Murkwolf | Murk Wolf / 1 | 无英雄羁绊；野怪/召唤/道具，不入标准英雄目录 |
| /setData/1/champions/6 | TFT_MurkwolfMini | Murkwolf / 1 | 无英雄羁绊；野怪/召唤/道具，不入标准英雄目录 |
| /setData/1/champions/7 | TFT_Razorbeak | Razorbeak / 1 | 无英雄羁绊；野怪/召唤/道具，不入标准英雄目录 |
| /setData/1/champions/8 | TFT_RazorbeakMini | Razorbeak / 1 | 无英雄羁绊；野怪/召唤/道具，不入标准英雄目录 |
| /setData/1/champions/9 | TFT_RiftHerald | Rift Herald / 1 | 无英雄羁绊；野怪/召唤/道具，不入标准英雄目录 |
| /setData/1/champions/10 | TFT_ElderDragon | Elder Dragon / 1 | 无英雄羁绊；野怪/召唤/道具，不入标准英雄目录 |
| /setData/1/champions/53 | TFT13_HoverboardProp | ApheliosTurret / 11 | 无英雄羁绊；野怪/召唤/道具，不入标准英雄目录 |
| /setData/1/champions/54 | TFT13_EliseSpider | EliseSpider / 11 | 无英雄羁绊；野怪/召唤/道具，不入标准英雄目录 |
| /setData/1/champions/60 | TFT13_Sion | Sion / 11 | 无英雄羁绊；野怪/召唤/道具，不入标准英雄目录 |
| /setData/1/champions/62 | TFT13_Silco_Monstrosity | SRU_Horde_Mini / 11 | 无英雄羁绊；野怪/召唤/道具，不入标准英雄目录 |
| /setData/1/champions/64 | TFT13_Blue_Monkey | Blue_Monkey / 11 | 无英雄羁绊；野怪/召唤/道具，不入标准英雄目录 |
| /setData/1/champions/74 | TFT13_SwainDemonForm | SwainDemonForm / 11 | 无英雄羁绊；野怪/召唤/道具，不入标准英雄目录 |
| /setData/1/champions/77 | TFT13_JayceSummon | Hextech Forge / 11 | 无英雄羁绊；野怪/召唤/道具，不入标准英雄目录 |
| /setData/1/champions/78 | TFT5_EmblemArmoryKey | Tome of Traits / 8 | 无英雄羁绊；野怪/召唤/道具，不入标准英雄目录 |
| /setData/1/champions/79 | TFT_ArmoryKeyCompleted | Completed Item Anvil / 8 | 无英雄羁绊；野怪/召唤/道具，不入标准英雄目录 |
| /setData/1/champions/80 | TFT_ArmoryKeyComponent | Component Anvil / 8 | 无英雄羁绊；野怪/召唤/道具，不入标准英雄目录 |
| /setData/1/champions/81 | TFT_ArmoryKeyOrnn | Artifact Item Anvil / 8 | 无英雄羁绊；野怪/召唤/道具，不入标准英雄目录 |
| /setData/1/champions/82 | TFT_ArmoryKeySupport | Support item anvil / 8 | 无英雄羁绊；野怪/召唤/道具，不入标准英雄目录 |
| /setData/1/champions/83 | TFT6_MercenaryChest | Mercenary Chest / 11 | 无英雄羁绊；野怪/召唤/道具，不入标准英雄目录 |

Rammus待确认原件：`/setData/8/traits/17`；未找到对应63英雄或官方14.24上线说明；不能因“+1Team Size”文案就启用。

原始 JSON 摘录 101 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

### 8.2 技能相关辅助单位（证据候选，不计英雄）

#### TFT13_EliseSpider

`/setData/1/champions/54`；完整记录SHA-256 `9787ec8352205898a5d76c327980abba2e4c109c2d1f69d3c04be2fe25acdcdd`。附属记录不能替代完整后排形态/召唤参数脚本。

原始 JSON 摘录 102 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

#### TFT13_Sion

`/setData/1/champions/60`；完整记录SHA-256 `f5f28e6e1b1982035cc00ff9d52e755884cfc875f17feb1a0b4c0573b7423dca`。附属记录不能替代完整后排形态/召唤参数脚本。

原始 JSON 摘录 103 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

#### TFT13_Silco_Monstrosity

`/setData/1/champions/62`；完整记录SHA-256 `cd5772e1b7c5b224a14e88ddff64003876a7e1e04b4a735c4cd11e9dadcd6977`。附属记录不能替代完整后排形态/召唤参数脚本。

原始 JSON 摘录 104 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

#### TFT13_Blue_Monkey

`/setData/1/champions/64`；完整记录SHA-256 `fd9f30ee459e1a232820f7db432b1c838772933decce0422936ed10ec869162a`。附属记录不能替代完整后排形态/召唤参数脚本。

原始 JSON 摘录 105 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

#### TFT13_SwainDemonForm

`/setData/1/champions/74`；完整记录SHA-256 `b24674963ba8d1ddc03241e1437774124f7bb338116ab68214417b379f37fb9e`。附属记录不能替代完整后排形态/召唤参数脚本。

原始 JSON 摘录 106 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

#### TFT13_JayceSummon

`/setData/1/champions/77`；完整记录SHA-256 `3ec0e039bcdc64bfb9c2677be44aabb6117c453cc75a664e2c572bfee72645a0`。附属记录不能替代完整后排形态/召唤参数脚本。

原始 JSON 摘录 107 已迁至本地 `assets3d-local/path-migration-backup/docs/M9_DATA_LEDGER.md`（对应同名小节）。

### 8.3 验证结果与离线回查

- 解压原件字节数/hash与B1 manifest及main SOURCE_MANIFEST匹配；全对象比较TFTSet13与Evolved共有记录一致。
- 63英雄身份唯一；费用分布 `{"1":14,"2":13,"3":13,"4":12,"5":8,"6":3}`；全部英雄trait名称均能唯一映射到29个常规/专属trait apiName；没有用展示名代替身份。
- 37羁绊身份唯一，29常规/专属、8关系解锁；全部档位和原始variables保留；英雄技能共408个变量名记录（含null与条件字段），羁绊逐档共434个变量键。
- 19现有英雄cost/基础stats/AS与tick间隔及全部已导入三元组逐字段比较：0差异；五羁绊已实现档的系数核对一致，缺失档和执行语义单列§3。
- 每英雄机制矩阵63行，G01–G12统计由矩阵累加；S01–S13按子能力拆分(a)/(b)/(c)，另列FD01固定减伤、P01选敌与衰减；Firelight/Emissary补齐关系。统计是规划需求，不是代码已实现覆盖率。
- 本次验证原始记录投影、JSON pointer/hash、字段覆盖和文档范围；未运行游戏对局/浏览器验收，不宣称任何新英雄或机制已通过执行测试。
- 审阅修订校验：70条误标/45名英雄已逐条分类（46 普通 + 3 实验 + 4 已取证改造周期 + 17 待绑定 = 70）；仅ASKillGainHyperroll保留其他模式标签。Q03/Q05/Q10/Q14各有F/P/D三种状态；范德尔M9裁决与B3冻结规则分别列明。
- 独立从本文重新解析107个JSON块，与不可变原件投影相等；106个已列完整记录hash和pointer匹配（另1个为Rammus排除原件）；63行技能机制矩阵重新计数与G01–G12统计一致；8条关系强化均在标准Evolved的augments成员集合内；文内只读Python检查可离线执行。

从本分支checkout离线回查原件（需要本地已fetch B1 commit；不依赖当前网络站点内容）：

```sh
git show 877c59b2babc4c6abfccc62452075f3b0cbbd688:src/simulation/content/source/s13-14.24b/raw/en_us.json.gz > /tmp/m9-en_us.json.gz
gzip -dc /tmp/m9-en_us.json.gz > /tmp/m9-en_us.json
sha256sum /tmp/m9-en_us.json
```

JSON pointer直接指向解压后的对象。完整记录hash约定与B1相同：UTF-8 JSON、ensure_ascii=False、sort_keys=True、compact separators、allow_nan=False；以下只读检查复核基础选择器与6费补充，不修改运行源：

```python
import json, hashlib
from pathlib import Path
raw = Path("/tmp/m9-en_us.json").read_bytes()
assert hashlib.sha256(raw).hexdigest() == "c1237ba2441f932a1b9761ce12887ad21089dffbd3a8004671cc9cb82dfd5bd3"
data = json.loads(raw)
b, = [s for s in data["setData"] if s["mutator"] == "TFTSet13"]
e, = [s for s in data["setData"] if s["mutator"] == "TFTSet13_Evolved"]
em = {c["apiName"]: c for c in e["champions"]}
assert all(c == em[c["apiName"]] for c in b["champions"])
base = [c for c in b["champions"] if c["apiName"].startswith("TFT13_") and 1 <= c["cost"] <= 5 and c["traits"]]
extra = [c for c in e["champions"] if c["cost"] == 6 and c["traits"]]
assert len(base) == 60 and len(extra) == 3
assert len({c["apiName"] for c in base + extra}) == 63
traits = [t for t in e["traits"] if t["apiName"] != "TFT13_RammusTrait"]
assert len(traits) == 37
for c in base + extra:
    for name in c["traits"]:
        assert sum(t["name"] == name for t in traits) == 1
```
