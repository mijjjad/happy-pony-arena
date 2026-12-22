# SWORD-ARENA — 三国 · 铁血誓（THREE KINGDOMS: IRON VOW）

> 这是本仓库里**独立于 Happy Pony Arena 主产品**的一个 3D 动作游戏子项目。
> 主产品的文档是 `README.md` / `docs/ARCHITECTURE.md` 那一套，**跟这个游戏没关系**，别混。

- 目录：`sword-arena/`（游戏本体）+ `swordsmith/`（冷兵器生成库，被游戏当本地源码直接 import）
- 技术栈：TypeScript + Three.js r170 + Vite 6，纯前端，无后端、无资源包（全程序化建模）
- 规模：`sword-arena/src` 约 5.6 万行 TS；`swordsmith/src` 约 7.2 千行 JS
- 当前版本线：V10.6（分支 `arena/958147c5-happy-pony-arena`，PR #9）

---

## 1. 一句话说清这是什么

一个"三国无双式"的单机 3D 砍杀游戏：玩家持冷兵器冲阵、斩兵、斗将、破门，带物理刀身（`bladeDynamics`）、
轨迹搓招绝学（gesture arts）、名将 AI 决斗、无双奥义演出。所有模型、特效、音效触发都是代码生成的，
**没有一张外部美术资源是必需的**。

要理解它，只需要记住三条主线：

1. **一根物理刀**：`src/physics/bladeDynamics.ts` 负责刀的真实朝向/惯性/顿帧，其他一切（命中、火花、镜头）都读它。
2. **一支军队**：`src/battle/armySystem.ts` 是零 GC 的士兵模拟（空间哈希、方阵、齐射），一场战斗最多几千人。
3. **一套演出**：`src/fx/*` 用对象池化的 sumi-e 水墨着色器做特效；池子回收出问题就会"卡死"（见 §7）。

---

## 2. 五分钟跑起来

```bash
cd sword-arena
npm install          # 只需一次
npm run dev          # http://127.0.0.1:5173  （已配置 host 0.0.0.0 / allowedHosts: true）
```

上线/预览用构建产物：

```bash
npm run build        # = 精简字体 + tsc --noEmit + vite build  → 输出 sword-arena/dist
npm run preview      # 用 dist 起 5173
```

**关键约定：`swordsmith/` 是以本地源码形式被引入的**（`vite.config.ts` 里 alias `@swordsmith`）。

> 改完 `swordsmith/src/**`（尤其武器几何 `weapons/legend.js`）**必须重新 `npm run build`**，
> 否则 5173 上看到的还是旧武器。这是历史上反复踩的坑。

### 验证门槛（提任何改动前都要过）

```bash
npx tsc --noEmit     # 必须 EXIT=0，这是唯一真正的类型红线
npm test             # 6 战役 / 5 角色 / 6 计策 / 14 武将 / 8 兵器 / 53 兵工匠 的完整性校验
npx vite build       # 约 4–8 s
```

`npm test` 跑的是 `scripts/test-physics.mjs` + `scripts/test-tactics.mjs`（用 `node --experimental-strip-types` 直接吃 TS）。

---

## 3. 目录地图

```
sword-arena/
├── index.html              HUD/菜单全部 DOM 在这里（约 900 行），canvas#game-canvas 是渲染面
├── src/main.ts             ★ 11138 行，整个游戏的唯一入口与大管家（见 §4）
├── src/battle/
│   ├── armySystem.ts       ★ 2763 行，士兵/方阵/齐射/城门/空间哈希（零 GC 热循环）
│   └── tacticalAI.ts       500 行，敌方指挥官 AI（阵型/包抄/固守决策）
├── src/combat/
│   ├── gestureArts.ts      1404 行，轨迹搓招绝学定义（每位名将 3–5 招）
│   └── heroDuelAI.ts       敌将决斗 AI（出招节拍 baseCd、wantSkill、三个阶段）
├── src/fx/                 ★ 所有特效（对象池）——出性能/卡死问题第一现场
│   ├── inkFlameVfx.ts      2788 行，水墨着色器特效池（sparkCap / bigAreaBudget 在这里）
│   ├── destructionAndSkills.ts  冲击波/技能体（shockwaves 上限 8）
│   ├── bloodSystem.ts / weaponBloodSystem.ts / characterDamageSystem.ts
│   ├── executionCinematic.ts / standoffDirector.ts / battleIntroDirector.ts  演出导演
│   └── destructibleProps.ts / dynamicWeather.ts / combatEffects.ts
├── src/models/
│   ├── tkCharacters.ts     ★ 2852 行，程序化武将（参数化头骨 + 甲胄 + 头饰）
│   └── tkWarhorse.ts / tkNpcWarhorse.ts
├── src/scene/
│   ├── tkBattlefield.ts    战场地形/城门/山河/旗帜/鸟群
│   ├── tkFoliage.ts        草/芦苇（含踩踏）
│   └── tkMaterials.ts / humanMaterials.ts
├── src/render/
│   ├── postfx.ts           后处理链（自动调优 autoTune）
│   ├── graphicsSettings.ts 画质档 high/medium/low（8/5/2 灯）
│   ├── staticBatch.ts      静态合批
│   └── deviceProfile.ts    设备探测
├── src/physics/bladeDynamics.ts   687 行，★ 刀身物理（所有手感的源头）
├── src/weapons/specs.ts    兵器数值（mass/length/edgeCurve…）
├── src/data/threeKingdoms.ts  ★ 全部数据：6 战役、14 武将档案、方阵编排
├── src/ui/hud.ts           约 2000+ 行，HUD/小地图/菜单/兵牌
├── src/ui/mobileControls.ts 触屏摇杆与滑动
├── src/audio/              voiceDirector（配音调度）/forgeAudio（按程序合成音效）
└── scripts/                测试与打包脚本

swordsmith/
├── src/index.js            对外 API：defineWeapon / buildWeapon / allWeapons / getWeapon
├── src/core/cg.js          ★ 几何工具：tube / sweep / box / extrudeY / mergeGeos / shadeGeo
├── src/core/heads.js       ★ 刀头/矛头/斧头等通用"板件"构造（profileHead）
├── src/core/builder.js     PartBuilder → 合并成单个 BufferGeometry
├── src/core/materials.js   材质池
└── src/weapons/*.js        53 件兵器，按主题分 6 个文件；三国名将刀在 legend.js
```

---

## 4. `main.ts` 的骨架（最重要的心智模型）

`ThreeKingdomsGame` 一个类装下了整个游戏。**不要试图通读它**，按下面的顺序跳读即可：

| 位置 | 作用 |
|---|---|
| `loop()` → `stepFrame()` | 每帧入口。`loop` 只负责 `requestAnimationFrame` + try/catch 兜底（见 §7），真正逻辑在 `stepFrame` |
| `stepGameplay(rawDt)` | ★ 战斗主循环：输入 → 玩家移动 → 刀身物理 → `army.update()` → 敌将 AI → 命中判定 → 特效 → 相机 |
| `stepActiveGestureArt` / `updateGestureRuntime` | 绝学（搓招）运行时；`fireGestureBeat` 是每一拍的出手点 |
| `applyLiveTargetLock` | 目标锁定。注意 V10.6 起"放招中主动转视角"会把锁定降级成轻辅助 |
| `beginGestureArt` | 起手：继承玩家瞄向、设置 `activeGesture` |
| `applyGraphicsSettings` / `applySceneGraphicsSettings` | 画质档应用 |
| `syncMobileHud` / `initMobileControls` | 手机端 |
| `__TK_QA__`（约 L9419 起） | ★ 给自动化测试用的钩子集合，**改完功能要保证它还能用**（见 §8） |

`loop` 里有两类"特殊路径"会**提前 return**，排查问题时容易误判：

- `standoff.active`（黑泽明式对峙演出）
- `execDirector.active`（处决 CG）
- 另外 `qaFreezeRaf = true` 时也会 return，这是给截图脚本用的冻结帧模式。

---

## 5. 手感系统（用户最在意，改动风险最高）

### 5.1 刀身物理

`bladeDynamics.ts` 输出 `edgeRoll / settledRoll / edgeAlignment / tipSpeed / hitDragTimer / impaleTimer / handVibAmp`。
**挥砍手感 = 刀跟随鼠标的真实角速度**，不是播放动画。改任何"挥砍"逻辑前先确认它在动谁：

- 第一人称：鼠标 → `feedMouseSwingInput(blade, dx, dy)` → 刀身角速度。
- 放招/连段期间（V10.6）：四条输入路径都继续喂刀，程序化的连段动作只做**叠加层**（身体朝向、腰部俯仰、右肩）。
  这四条路径在 `main.ts` 里：指针锁定 `~L1092`、普通 mousemove `~L1110`、触屏 swipe `~L1148`、旧版触屏 `~L5089`。
  **动其中一条就要同步另外三条**，否则手机和 PC 手感会分叉。

### 5.2 顿帧与打击反馈

命中会有 `hitstop`（时间冻结几十毫秒）+ 镜头推力 + 命中火花。顿帧计算涉及
`triggerImpactSlowMo`、`hitstopTimer`、以及 `armySystem` 里的 `hitCooldown`，三者别互相打架。

### 5.3 锁定

目标锁定读敌将**当前帧动画后的 `headPivot` 世界坐标**（不是上一帧），再往下 40 cm 作为视点。
所以任何"相机抖动/晚一帧"的问题，答案几乎都在 `applyLiveTargetLock` 和 `getHeroLockWorldPos`。

---

## 6. 特效系统与对象池（性能核心）

`inkFlameVfx.ts` 是核心：所有技能特效从**固定池**借用（`shaderFx` / `ghosts` / `sparks` / `mats`），
设计目标是**运行时零 shader 重编译、零 GC**。

池参数（V10.6 现状）：

| 项 | 值 | 说明 |
|---|---|---|
| `sparkCap` | 96 / 68 / 44（high/medium/low） | 火花针上限，原来固定 160 |
| `bigAreaBudget` | 6 / 5 / 4 | ★ 大面积透明层（冲击波盘、火柱、尘环、旋风/怒吼锥）同屏硬上限 |
| `shockwaves` | ≤ 8 | 飞行冲击波条数 |
| 初始池 | slashUni 4 / shockUni 4 / shockAir 4 / pillarUni 2 / pillarSpire 2 / dust 4 | |

`reserveBigArea(kind)` = 超预算时**淘汰最老的那一层**；`reserveKind(kind, keep)` = 同类子上限。

> **为什么要有预算**：这些是"半屏大的透明薄片"，同一像素被叠 30+ 层去混色，逐像素成本成倍涨。
> 实测 7–10 层叠放 → 单帧 277 ms。这不是模型/材质的问题（见 §7.3 的实测对比）。

---

## 7. 已经踩过的坑（读这一节能省你几个小时）

### 7.1 「卡死」= 每帧抛异常，不是性能问题

V10.6 修的真实 bug：`armySystem.ts` 弓箭手齐射段，敌方弓兵没有活目标时仍允许起射，
代码写了 `volleyTarget!.cx`（非空断言）。玩家不在射程内时**每帧崩一次**，
异常中断 `stepGameplay` 整帧 → 画面定格 + 控制台刷几千条 `Cannot read properties of null (reading 'cx')`。

修法 + 现在的护栏：

- 读 `cx/cz` 前先解析出真实存在的 `aimTarget`；真没人可射就 `volleyTimer = 0.6` 延后。
- `loop()` 已包 try/catch：**任何**模块抛异常都只吞掉当帧，画面继续渲染。
- 异常按"同一状态只报一次"输出 `[frame-fault] <stage> <message>` + HUD 提示。

> 所以：**遇到“卡死”先让用户按 F12 找 `[frame-fault]` 或第一条红字**，别一上来查性能。
> 我（上一个 AI）在这上面浪费了很久，因为它只在"弓兵无目标"这个组合下触发，脚本复现不到。

### 7.2 特效对象不回收

早期版本放完技能特效对象没归还池子，连放 12 次无双后场景几何数从 383 涨到上千并卡死。
现在靠池 + 预算控制。判断方法：`getPerfSnapshot().geometries` 长时间是否单调上涨。

### 7.3 掉帧的真实归因（别再往模型/材质上查）

同一脚本新旧版本对比：

| 指标 | 旧版 | 新版 |
|---|---|---|
| 主循环 JS 中位数 | 4 ms | 4 ms |
| Draw Call 峰值 | 1943 | 1977 |
| 三角面 | 1.96 M | 1.95 M |
| 单帧渲染中位数 | 33 ms | 30 ms |

真正的变量是**同屏大面积透明特效层数**：V10.4 曾把名将绝学冷却砍 35%，让大特效密度翻倍。
治理后同一压测：大面积层峰值 **44 → 10**、shaderFx **55 → 21**、渲染中位数 **47 ms → 29 ms**。

画质档参考（900×560、SwiftShader 软渲染，绝对值不可作 fps 参考，只看比例）：
high 41.7 ms / 993 DC / 1.878M tris / 8 灯；medium 33.8 / 618 / 1.027M / 5；low 18.4 / 441 / 0.880M / 2。

### 7.4 自定义几何的法线坑

`swordsmith` 的 `PartBuilder` 用 `mergeGeos` 合并，只保留 `position/normal/uv/aShade`，**不支持 material groups**。

- 手搓 `BufferGeometry` 做薄翼 → 两侧法线/绕序错乱，光照成色块。**不要再走这条路**。
- 薄刃/歧刃一律用 `tube(..., {r2})` 再 `geometry.scale(x,1,1)` 压扁。
- 根部加 `box()` 加强片会在深色刃面上变成方块状黑疙瘩 —— 试过，已删。

### 7.5 其他

- `setScreen('council')` 不能用来摆拍武器（会拍到背面），用 `#btn-quick-battle` + `qa.showAvatar`。
- `renderAt()` / `renderFrameOnly()` 单帧计时噪声极大，只取中位数、只做相对比较。
- 页面里没有全局 `THREE`；`rig.spec` 不存在，用 `rig.weapon.spec`。
- 沙箱/软渲染环境不能测绝对 fps。

---

## 8. 自动化测试与截图（QA 钩子）

`window.__TK_QA__`（`main.ts` 约 L9419 起，`?qa=1` 时可用）是唯一的外部操作面，常用项：

```
setBattle / setAvatar / setWeapon       切换战役、玩家化身、兵器
btn-quick-battle（DOM 按钮）            快速进入战斗（比 initBattle 稳）
startDuel / castMusou / triggerBossSkill / forceVolley
stepUpdate(dt, steps, keys?)            推进逻辑（不渲染）
stepFrames(count, dt, doRender)         推进并渲染
setFreezeRaf(true) + renderFrameOnly()  冻结 RAF 后单帧渲染（截图专用，顺序不能错）
focusHeroFace(heroId, dist, yawOff)     把相机怼到某武将脸上
getBladeFeel / getBattleStats / getPerfSnapshot / getAimState
showAvatar(x, z, yaw)                   把玩家化身摆到指定位置
```

典型脚本骨架（无头 Chromium）：

```js
await page.goto('http://127.0.0.1:5173/?qa=1');
await page.waitForFunction(() => !!window.__TK_QA__);
await page.click('#btn-quick-battle');
await page.waitForFunction(() => document.querySelector('#screen-hud')?.classList.contains('active'));
await page.evaluate(() => { const qa = window.__TK_QA__; qa.skipIntro?.(); qa.startDuel(); });
```

---

## 9. 美术与数据的硬约定

**武将模型**（`tkCharacters.ts`）：

- 头是一张**参数化曲面**（经纬网格），按 `getFaceArchetype(id)` 分四种脸型：
  `handsome_sharp`（赵云/马超/张辽/诸葛，72×80）、`fierce_hawk`（吕布/甘宁，60×50）、
  `broad_titan`（张飞/许褚/华雄/文丑）、`noble_square`（默认）。
- 实测：**吕布的头 = 10,504 三角面 / 20 个网格**（其中雕刻头骨 6,000），整个人 30,892。
- 头骨几何**按脸型缓存复用**，所以优化它等于全局省面数。

**兵器**：数值在 `src/weapons/specs.ts`，几何在 `swordsmith/src/weapons/*.js`。
关羽青龙偃月刀 = `swordsmithId 'dragon-guandao'`，`legend.js`；全长 ≈2.10 m、刀头 0.70 m、`mass 3.8`。

**数据**：6 个战役（虎牢关/长坂/官渡/潼关/逍遥津/樊城）、14 位武将档案、方阵编排，
全在 `src/data/threeKingdoms.ts`。加武将/改战役只改这里 + 对应美术分支。

---

## 10. 当前状态与已知欠账（V10.6）

已完成：卡死根因修复、掉帧治理、连段中自由瞄准、删诸葛连弩、场景精简、关羽刀刀身与歧刃。

仍欠：

1. **关羽刀刀头细节**：龙首吞口几乎不存在（只剩两个金环）、垂旄像红色栅栏（要改成成束软穗）、
   刀身两枚金铆钉像浮起的疙瘩（贴平或删）。参考 `swordsmith/src/core/heads.js` 的 `profileHead`。
2. **歧刃只在近景/斜侧验证过**，没在真实混战、镜头快速摆动下确认是否会被动作糊掉。
3. 用户对"连段中能自己动兵器"的要求已在代码层实现并实测（放招中拖鼠标，刀身角 -0.45 → +0.061），
   但**主观手感仍待用户确认**。

---

## 11. 给下一个 AI 的工作方式建议

- 用户是中文交流，**讨厌空话和"在我这儿跑不出来"**。有结论就直接说，出错就承认。
- 用户会贴 F12 报错。**那是最高价值信息**，先去源码里按函数名/属性名定位（例如 `.cx` → `armySystem`），
  再谈复现。不要先假设是性能问题。
- 每次改动**必须**跑 `npx tsc --noEmit` + `npm test` + `npx vite build`，改了 `swordsmith` 还要重新 build。
- 只保留一个预览端口（5173）。不要开一堆 A/B 服务和工作树，用户会烦。
- 提交信息写清楚"改了什么/为什么"，用户会真的去看 diff。
- 不要一次改十个地方。用户明确要求过"不行就单项回滚"，所以**改动要能单独回滚**。
