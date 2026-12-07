# 《三国 · 铁血誓》（Three Kingdoms: Iron Vow）完整项目手册与研发记忆

> **最后更新**：2026-12-05（v9.0 — 3D 实体锁定防穿墙语音 + 全武将动态对话矩阵 + 真洗牌袋不重复轮转；敌方名将专属锁定/切将与高速跟踪；合批与锐化/影图画质性能双升级；四大名将水墨处决 CG 电影级升级；哔哩哔哩 TOY 上架与变现方案）  
> **子项目路径**：`sword-arena/`（依赖同仓冷兵器程序化模型库 `swordsmith/`，共 53 把兵器）  
> **技术栈**：Vite 6 · TypeScript 5.7 · Three.js r170 · Web Audio API · `@fontsource/noto-serif-sc`（全本地离线打包字体）  
> **实时预览**：`0.0.0.0:5173`（`vite.config.ts` 已开启 `allowedHosts: true`，供沙盒代理 `https://{port}-{sandboxId}.e2b.app` 访问）

---

## 一、这个游戏是什么？

**《三国 · 铁血誓》** 是一款纯前端零后端依赖的 **3D 三国冷兵器物理动作 + 军团战术沙盘游戏**。  
它把三类体验融进了同一个 60fps WebGL 战场：

1. **240Hz 生物力学物理挥刃格挡**（*Chivalry 2 / Hellish Quart / Exanima* 风格）：鼠标直接驱动兵刃在三维半球空间中的力矩、惯性、正刃角、顺势助推加速度与重力下劈；真实 3D 线段最近点刀剑碰撞弹反、止刃咬停（Stop-on-Hit）、咬肉顺劈（Flesh Bite）、长枪贯体拔枪喷血（Impale Pin）、刀锋沾血与高速振血（Chiburi）。
2. **千人级合批军团攻防 & 3D 沙盘排兵布阵**：最高支持 `MAX_SOLDIERS = 2000` 实例化士兵、5 种历史阵型、兵种克制矩阵、侧背士气打击、历史备军增援、`[TAB]` 实时俯视沙盘调度与 `[G]` 五向快捷军令轮盘。
3. **东汉史诗战场 & 角色绑定 3D 空间语音剧场**：6 大三国古战场（虎牢关、长坂坡、官渡、潼关、樊城、逍遥津），14 位可对抗/可选名将，其中 **7 位核心名将拥有完整 425 条 AI 识别精剪 3D 空间语音**（支持左右声道方位、距离低通空气衰减与宿敌互动台词）。

---

## 二、已完成功能全景矩阵（v1.0 → v8.5）

### 1. 武器、手感、动感与音效系统（9 大主武器 + 53 把 `swordsmith` 神兵 = 62 种）
- **9 大核心兵器**（`src/weapons/specs.ts`）：青龙偃月刀（3.60kg）、方天画戟（3.85kg，定制双月刃）、龙胆亮银枪（2.35kg）、丈八蛇矛（3.10kg，定制蛇形曲刃）、汉代环首刀·漆盾（1.12kg）、墨玉八面汉剑（0.98kg）、玄铁宣花大斧（2.95kg）、百炼雁翎刀（1.22kg）、汉制诸葛连弩（2.15kg）。
- **53 把程序化神兵宝库**（`swordsmith/src/`，`src/weapons/threeKingdomsWeapons.ts`）：全部自动推断质量、惯量、力矩、顺势助推系数 `swingBoost`、击退力度 `cleaveKnockback`、对称刃标记 `symmetricEdge` 与声学分类 `audioClass`。
- **v8.5 重型武器深度重构**：
  - **正刃轴向 100% 统一（根治“平面拍人”）**：全库统一 `local +Y = 刃尖`、`local +Z = 刀刃切割方向`、`local +X = 刀面法线`；`main.ts` 使用右手正交基 `makeBasis(tmpFlatDir, tmpTipDir, tmpEdgeDir)`（`det = +1`），并自动旋转 3 把 X 轴特例兵器（`fire-axe`、`ember-greatsword`、`twin-gold-blades`）至 `+Z`。
  - **实时顺势助推加速力（`swingBoost`）**：鼠标快速挥动与中段挥砍自动注入切向助推，重兵器不再软绵拖沓（方天画戟半程加速 `104.2ms → 37.5ms`，青龙偃月刀 `100.0ms → 41.7ms`），同时保持恒定制动包络地板，**9 大兵器 `springBounceVel` 严格等于 `0.000000`（零弹簧回弹）**。
  - **重力下劈加速**：主动向下/斜下劈砍时按武器质量叠加重力加速度。
  - **杠杆刀头滞后甩动（`headLagX/Y`）**：握把 0ms 跟手，重刃头部视觉微滞后随即甩出，兼顾即时响应与沉重实感。
  - **8 类武器声学引擎（`src/audio/forgeAudio.ts`）**：
    - 3 层连续风声：低频空气位移轰鸣（Lowpass `<135Hz`）+ 核心撕风带通 + 锋刃啸叫高频。
    - `playHeavySwingSurge()`：高速重挥单发破空咆哮 + 长柄铜环低鸣。
    - 5 层命中音效 `playBodyImpact()`：按 `WeaponAudioClass`（`heavy_polearm` / `heavy_axe` / `heavy_blunt` / `heavy_sword` / `spear` / `curved_blade` / `straight_sword`）分化低频胸腔重击、撕裂/碎骨噪波、瞬态脆响、金属共鸣与扎甲震颤。
  - **实感命中反馈**：重武器扩大扫掠命中半径（`+0.24m`）、按质量施加切向击飞与挑空（`airVy`）、高破防击穿步兵正面举盾、命中瞬间迸发冲击火星与镜头重心倾斜/FOV 缩放/短促卡肉顿帧。

### 2. 角色绑定 3D 空间语音系统（7 武将 · 425 条 MP3）
| 武将 | 文件夹 | 条数 | 大小 | 字幕字色 | 特色内容 |
| :--- | :--- | :---: | :---: | :--- | :--- |
| 赵云 / 夏侯惇 / 许褚 | `public/voice/changban/` | 141（库内156） | 原长坂坡包 | 金白 / 敌红 | 含赵云↔夏侯惇、赵云↔许褚多轮交替对话弧 |
| 关羽 | `public/voice/guanyu/` | 68 | 857 KB | 翡翠绿 `.spk-guanyu` | 进场、挥砍、青龙技、弹反、对吕布、兄弟、军令、胜败 |
| 吕布 | `public/voice/lubu/` | 79 | 1,319 KB | 鬼神赤金 `.spk-lubu` | 三阶段（骑战/落马/鬼神）、对关羽/张飞/赵云专属互动 |
| 张飞 | `public/voice/zhangfei/` | 58 | 971 KB | 雷霆琥珀 `.spk-zhangfei` | 燕人怒吼、对吕布、与二哥关羽/子龙并肩互动 |
| 张辽 | `public/voice/zhangliao/` | 79 | 1,340 KB | 疾风天青 `.spk-zhangliao` | 军阵指挥、逍遥津威名、对昔日主公温侯吕布/关/张/赵 |
| **合计** | **5 个语音包目录** | **425** | — | — | **由 `scripts/test-tactics.mjs` 自动校验文件存在与体积** |

- **严格角色绑定**：由 `playerHeroId === this.avatarHeroId` 决定玩家语音，绝不按地图强行绑定赵云；未配音角色（如马超、孙策等）保持静音并自动清空 `#voice-subtitle` DOM。
- **Web Audio 3D 空间链**：`MediaElementAudioSourceNode → BiquadFilterNode`（空气衰减低通）`→ StereoPannerNode`（基于相机右向量实时左右定位 `[-0.88, +0.88]`）`→ GainNode`（`0–58m` 衰减）；远距 NPC 字幕附带距离（`XXm`）。
- **语境硬过滤**：`requiresHero`（如提到吕布/关羽/张飞/赵云仅在该名将同场时触发）与 `battleOnly`（如逍遥津专属台词仅在逍遥津触发）。

### 3. 长坂坡全图物理交互花海草场 & 渲染性能
- **GPU `128×128` 持久化草场影响贴图 `uGrassTrail`**（`src/scene/tkMaterials.ts`，全 6 图生效）：覆盖 `208m×208m`，`R/G` 倒伏方向、`B` 踩踏压扁（~14Hz 弹性回弹）、`A` 割草高度与火焰焦黑（翠绿 → 焦橙 → 炭黑）。玩家、战马、武将与士兵轮询采样均会踩出真实草道。
- **4 层合批 `InstancedMesh` 草海**（`src/scene/tkFoliage.ts`）：仅 4 Draw Calls（低矮草毯 + 及腰长草 + 六色野花 + 河岸芦苇），长坂坡采用 **黄金比例 Weyl 序列置换抖动网格**，保证低/中/高/极高四档画质密度缩放时均匀覆盖全场，不裁切边缘行。
- **独立光影/画质设置面板 `[O]`**（`src/render/graphicsSettings.ts`，持久化 `tk_gfx_settings_v1`）：4 档预设、半分辨率 GTAO/Bloom 后处理（`src/render/postfx.ts`）、池化点光源（中画质 `visPL=5`、`NUM_SPOT_LIGHTS=0`）、着色器同步预热 Toast 与切图 `.dispose()` 内存回收。

### 4. 可破坏物理系统（`src/fx/destructibleProps.ts`）
- **7 类可破坏物**（0 新增 `PointLight`）：猛火油坛（错峰连环引爆 + 击飞士兵 + 烧焦草地 + 软羽化径向冲击波贴图）、行军酒瓮（回血/体力/斗气）、拒马木栅（可骑马撞碎）、军粮木箱、青铜火盆、战旗木杆、石碑/冰柱。
- **4 组 GPU 实例化碎片池**（共 360 枚：木片 140 / 陶片 90 / 石块 70 / 羽化发光火星 60）。

### 5. 完整路线图 A / B / C / D 全部交付
- **A1 · 兵器专属破防战技 `[X]`**（`Shift+X` 半剑）：按兵器切换专属突进/刀波/破防战技与右下角冷却芯片。
- **A2 · 架势崩碎 & 锷迫拼刀角力**：弹反敌将触发慢镜拼刀条（连点 `LMB`/`[E]` 压制），获胜震碎敌将架势；`[R]` 发动破防处决（否则重铸断刃）。
- **A3 · 全战役多阶段 Boss AI**（`src/combat/heroDuelAI.ts`）：补齐 10 名战役名将 2/3 阶段觉醒与 **双雄连环怒**（颜良↔文丑、太史慈↔甘宁、华雄→吕布）。
- **B1 · 全 6 图动态地形计策 `[T]`**：虎牢关猛火冲车、长坂坡断后火障、官渡乌巢双粮仓、潼关冰壁崩塌、樊城汉水决堤（伴随闪电脉冲）、逍遥津断桥索。
- **B2 · 五向快捷军令轮盘 `[G]`**（`1–5` / 点击）：冲锋 / 集火敌将 / 齐射 / 盾阵 / 护卫，联动主将语音军令。
- **B3 · 可操纵攻城器械与登城云梯 `[T]`**：霹雳火石车、破甲重床弩、城墙左右登城云梯、城头千斤绞盘破门。
- **C1 · 武将功勋晋升 & 兵刃淬炼锻造 & 战印 `[P]`**（`src/systems/progressionAndModes.ts`，持久化 `tk_iron_vow_profile_v1`）：10 级汉制官阶（白身义士 → 大将军）、62 把兵器独立淬炼 `Lv.0–Lv.5`（伤害/破甲/破防/耐久）、4 枚可解锁装备战印（破军重势 / 铁壁反震 / 饮血愈战 / 疾风骤雨）。
- **C2 · 动态战场天气演进**（`src/fx/dynamicWeather.ts`，1 Draw Call / 0 光源）：樊城暴雨+雷电闪光、潼关暴雪、虎牢/官渡火星上升、长坂坡晨雾飞絮、逍遥津江雾，随战斗激烈度动态演化并响应画质预设。
- **C3 · 动态多轨程序化战场配乐**（`src/audio/forgeAudio.ts`）：战鼓（Taiko）、鼓边梆子、五声古筝张力旋律、编钟低频铺底与铜角号长鸣，随接敌距离/连杀/单挑/士气自适应变速变调，HUD `战乐` 按钮可独立开关。
- **D1 · 两大额外可玩模式 `[P]`**：
  - **无尽血战 · 群英演武 (`endless`)**：递增敌军波次 + 每波轮换名将压阵 + 清波回血 30% 与递增功勋。
  - **天下擂台 · 自由单挑 (`duel_arena`)**：清场 1v1 宿命对决，任选 14 位名将（标注 `[有声]` 为完整配音名将）× 6 大古战场。
- **D2 · 战史功绩录 & 战役 `S/A/B/C` 评分勋章 `[P]`**：结算画面与战史面板自动记录评分、分数、耗时、斩敌、斩将、弹反、拼刀胜出、破坏与近期 12 场战报。

---

## 三、核心目录与关键文件速查

```text
sword-arena/
├── index.html                          # 全屏 HUD、军械库、画质面板 [O]、演武/淬炼/战史面板 [P]
├── vite.config.ts                      # 0.0.0.0:5173, allowedHosts: true, @swordsmith alias
├── public/voice/
│   ├── changban/                       # 156 MP3（141 现役：赵云 / 夏侯惇 / 许褚）
│   ├── guanyu/                         # 68 MP3（关羽）
│   ├── lubu/                           # 79 MP3（吕布）
│   ├── zhangfei/                       # 58 MP3（张飞）
│   └── zhangliao/                      # 79 MP3（张辽）
├── scripts/
│   ├── test-physics.mjs                # 校验 9 武器零回弹、惯量阶梯、edgeRoll 防翻转、止刃/咬肉
│   └── test-tactics.mjs                # 校验阵型/AI/6战役/14武将/62武器 & 全部 425 条语音 MP3
└── src/
    ├── main.ts                         # ThreeKingdomsGame 主循环、输入、武器基变换、UI 与 __TK_QA__
    ├── style.css                       # 漆器朱印视觉主题、各武将字幕色、轮盘/面板样式
    ├── physics/bladeDynamics.ts        # 240Hz 物理挥刃、顺势助推、重力下劈、headLag、止刃/咬肉
    ├── weapons/specs.ts                # 9 大核心兵器属性 & WeaponAudioClass 定义
    ├── weapons/threeKingdomsWeapons.ts # 定制武器 + 53 把 swordsmith 桥接 & 轴向归一化
    ├── audio/forgeAudio.ts             # 3层风声、重挥助推音、5层分类打击音、C3 多轨战乐
    ├── audio/voiceDirector.ts          # 角色绑定 3D 空间语音调度器（优先队列 + 冷却 + 方位）
    ├── audio/newHeroVoicePacks.ts      # 吕布 / 张飞 / 张辽 216 条语音清单与语境过滤标签
    ├── battle/armySystem.ts            # 千军实例化模拟、扫掠命中击飞、草道采样、无尽刷波
    ├── combat/heroDuelAI.ts            # 14 武将 AI、多阶段觉醒、双雄连环怒、架势/减速
    ├── fx/destructibleProps.ts         # 7 类可破坏物、360 碎片池、B1 计策、B3 器械/云梯/绞盘
    ├── fx/dynamicWeather.ts            # C2 动态战场天气粒子与樊城闪电脉冲
    ├── fx/inkFlameVfx.ts               # 水墨火焰与蓄力环特效
    ├── fx/executionCinematic.ts        # 水墨奥义处决镜头（NUM_SPOT_LIGHTS=0）
    ├── scene/tkMaterials.ts            # PBR 材质库、128×128 uGrassTrail、软径向粒子贴图
    ├── scene/tkFoliage.ts              # 4 层合批草海 & Weyl 序列均匀分布
    ├── scene/tkBattlefield.ts          # 6 大古战场地形、水体、城门、池化火盆光源
    ├── render/graphicsSettings.ts      # 独立画质预设与 localStorage 持久化
    ├── render/postfx.ts                # 半分辨率 GTAO / Bloom / 色彩氛围
    ├── systems/progressionAndModes.ts  # C1 功勋淬炼/战印、D1 模式状态、D2 战史与 S/A/B/C 评分
    └── ui/hud.ts                       # HUD 更新、空间字幕、拼刀/轮盘/交互/画质面板
```

---

## 四、快捷操作键位大全

| 按键 | 功能 | 备选 / 组合键 |
| :--- | :--- | :--- |
| 鼠标移动 | 240Hz 实时物理挥刃与方向格挡 | — |
| `LMB` / `RMB` | 重挥蓄力 / 突刺（骑枪冲刺） | 拼刀角力时连点 `LMB` 或 `E` |
| `E` | 举盾格挡 / 精准弹反（触发锷迫拼刀） | — |
| `X` | 兵器专属破防战技 | `Shift + X` 短握半剑 |
| `Z` / `R` | 无双技 / 破防处决（水墨奥义 / 重铸断刃） | — |
| `T` | 统一场景交互（投石车/床弩/云梯/绞盘/地形计策） | `Alt + T` 慢镜切换 |
| `G` | 五向快捷军令轮盘（配合 `1–5` 或点击） | `Shift + G` 回正视角 / 振血 |
| `H` / `V` / `F` | 唤马上下马 / 发起单挑 / 锁定敌将 | — |
| `B` / `[` `]` | 打开神兵宝库换装 / 快速切兵器 | — |
| `TAB` / `SPACE` / `SHIFT` | 3D 沙盘 / 垫步闪避 / 冲刺下蹲 | — |
| `O` / `P` / `L` / `K` / `U` | 画质设置 / 演武淬炼战史 / 手感调校 / 键位 / 净屏 | `ESC` 关闭当前弹窗 |

---

## 五、新语音包 AI 识别与精剪 SOP（已验证可复用）

1. **提取与响度检查**：用 `ffmpeg`（`volumedetect`）检测原始长录音时长与均值/峰值响度；若源 `.txt`/`readme.txt` 为空（如 commit `0ef9530` 中 `新三人配音/*.txt` 均为 `0` 字节占位），务必用 AI ASR 全量转写核对。
2. **静音切分 + SenseVoiceSmall 转写**：
   - `highpass=f=65` 转 `16kHz mono PCM WAV`。
   - `silencedetect=noise=-34dB:d=0.45`（超 `8s` 段落用 `-28dB:d=0.26` 二次细分）。
   - 使用 **`sherpa-ncnn` + `SenseVoiceSmall`**（`language="zh", use_itn=True`）离线高精度识别，**切勿再用小体积 Vosk**。
3. **人工筛选与防截首音**：
   - 彻底剔除章节标题（如 `一登场`、`二普通攻击`、`三重攻击斜杠特殊招式`、`触发……`）、重复重录段与含标题的粘连长段。
   - 切片边界向前留 **`0.12–0.14s` pre-pad**（限制不超过前段静音间隙的 `62%`），向后留 `0.10s`，避免“吾乃/今日/温侯/燕人”首字被切掉。
4. **母带级批量导出**（4 线程并发约 10 秒完成 200+ 条）：
   ```text
   highpass=f=65,afftdn=nf=-26,loudnorm=I=-14.5:TP=-1.2:LRA=9,alimiter=limit=0.95,afade=t=in:st=0:d=0.010,afade=t=out:st={dur-0.024}:d=0.022
   输出：32 kHz mono MP3, 64 kbps（单条约 15KB，清晰且仓库轻量）
   ```
5. **注册校验**：写入 `newHeroVoicePacks.ts` / `voiceDirector.ts` 并更新 `scripts/test-tactics.mjs` 断言全量 MP3 存在且体积 `> 1200B`。

---

## 六、历史踩坑与排雷记录（务必牢记！）

| # | 踩过的坑 / 症状 | 根本原因 | 正确解法与防复发规则 |
| :-: | :--- | :--- | :--- |
| **1** | **方天画戟、青龙刀等 48 把兵器“用平面拍人，不是刀面砍人”** | `swordsmith` 库 50/53 把兵器 + 定制 `fangtian`/`serpent_spear` + `fpArmRig` 拳面 + `bloodStrip` 全部采用 **`+Z = 刀刃`**；但 `main.ts` 构造矩阵写了 `makeBasis(tmpEdgeDir, tmpTipDir, tmpFlatDir)`，把刀刃映射到了 **`+X`**，整整旋转了 `90°`！ | 改用 `tmpFlatDir = tmpTipDir × tmpEdgeDir`、`makeBasis(tmpFlatDir, tmpTipDir, tmpEdgeDir)`（`det=+1`，`col2·edge=+1`）；并把 3 把 `X` 轴特例兵器（`fire-axe`、`ember-greatsword`、`twin-gold-blades`）旋转 `rotation.y = -PI/2`。改任何兵器建模后用 `colZDotEdge` 验证！ |
| **2** | **重型武器挥起来“软绵绵、像棉花、打中像没打中”** | 旧参数 `maxTorque` 偏低（`fangtian` 仅 62，`whipHalfway=104ms`）、无顺势助推、无重力下劈、`armySystem` 击退力度固定为 `5.4`（不分轻重）、风声只有单层高频 `bandpass` 缺少低频轰鸣。 | 提高力矩并加入 `swingBoost` 实时助推 + 主动下劈重力加速 + 视觉 `headLag` + 按质量缩放的击退/挑空/破盾 + 3 层低频风声 + `playHeavySwingSurge` + 5 层分类打击音。 |
| **3** | **加速过程中动态增大 `aBrake` 导致 `huanshou_dao` 出现 `0.30` 弹簧回弹** | `aBrake` 乘了 `1 + 0.22 * midArcMomentum`，减速时制动包络随速度下降而收缩，超出上一帧允许速度造成过冲反转。 | `aBrake` 必须保持**恒定基础值**（绝不随速度减小而变小）；每次改动 `bladeDynamics.ts` 必跑 `npm test` 确认全部 9 武器 `springBounceVel === 0.000000`。 |
| **4** | **在长坂坡选关羽/吕布却放出赵云语音；或新增语音包玩家侧静音** | 旧逻辑按 `battleId === 'changban'` 判定身份；`getPlayerVoiceId()` 曾硬编码 4 武将而非读 `VOICED_HERO_IDS`。 | 严格使用 `VOICED_HERO_IDS.has(ctx.playerHeroId)` 统一真源；未配音角色静音。 |
| **5** | **切到未配音武将后 `#voice-subtitle` DOM 仍残留旧台词文本** | `setVoiceSubtitle(..., false)` 仅移除了 `.show` 类未清空 `textContent`。 | 隐藏字幕时同步执行 `box.textContent = ''`。 |
| **6** | **中画质下长坂坡左翼草地被整齐切掉一块** | `turfInst` 抖动网格按行主序 `(gx, gz)` 填充，画质系统缩减 `inst.count = placed * 0.65` 时直接截掉了末尾行；且旧版 `gx = turfPlaced % cols` 遇到坡度跳过时卡死在同一格。 | 改用 **黄金比例 Weyl 序列置换** `Math.floor(((attempts * 0.6180339887498949) % 1) * totalCells)`，确保任意密度比例下全场均匀稀疏不裁边。 |
| **7** | **爆炸冲击波像硬边塑料圆盘 & 火星是方块** | 旧版使用未贴图 `RingGeometry` 和未贴图 `PointsMaterial`/`PlaneGeometry`。 | 冲击波改用 128×128 软羽化径向 `CanvasTexture`（在 `dispose()` 中释放）；全项目所有粒子统一接入 `getSoftParticleSpriteTexture()` + `AdditiveBlending`。 |
| **8** | **WebGL SpotLight / PointLight 着色器编译告警与卡顿** | 多盏动态聚光灯/火盆点光源拉爆片元着色器循环与 uniform 数量。 | `executionCinematic.ts` 保持 `NUM_SPOT_LIGHTS = 0`，`tkBattlefield.ts` 限制 `MAX_BRAZIER_LIGHTS = 4`，`destructibleProps.ts` 与 `dynamicWeather.ts` 严格 **0 新增光源**。 |
| **9** | **Vosk 中文离线识别准确率低** | 轻量 Vosk 对古风三国防线词（奉先、温侯、青龙偃月刀、逍遥津）识别错误多。 | 统一使用 `SenseVoiceSmall (sherpa-ncnn)` 离线识别，效果显著提升。 |
| **10** | **无头 Chromium (SwiftShader) 脚本超时 / 残留进程** | 单次脚本触发 8–9 次完整战役重建，CPU 软渲染累计超 260s；且 `setBattle` 曾被误写成 `loadBattle`。 | QA 接口正确名称是 `window.__TK_QA__.setBattle(id)`；单次验证脚本控制在 2–4 次切图内，结束后务必 `browser.close()`，异常超时后清理 `chromium` 进程。 |
| **11** | **切图后未调用 `renderNow()` 导致 `calls: 1` 假数据** | `qaFreezeRaf = true` 时 `setBattle` 不会自动渲染帧。 | 抓性能快照或截图前必须显式调用 `window.__TK_QA__.renderNow()`。 |
| **12** | **禁止提交未跟踪的参考图目录 `image-search/`** | 仓库根目录 `image-search/` 含 23 张参考图，0 代码引用。 | `git add` 时绝不加入 `image-search/`；保持仓库整洁。 |

---

## 七、`window.__TK_QA__` 自动化验证接口速查

在 URL 附加 `?qa=1` 即可启用：
- **场景与帧控制**：`setBattle(id)`、`setRole(id)`、`setWeapon(id)`、`setAvatarHero(id)`、`applyGfxPreset(p)`、`setFreezeRaf(bool)`、`stepUpdate(dt)`、`renderNow()`、`focusWorld(x,y,z,lx,ly,lz)`、`clearQaCam()`、`getPerfSnapshot()`
- **语音验证**：`getSpatialVoiceState()`、`triggerVoiceMusou()`
- **武器与物理验证**：`getWeaponEdgeBasis()`（含 `basisDet` / `colZDotEdge` / `audioClass` / `swingBoost` / `weatherStyle`）、`getPhysicsStats()`、`detonateFirstOilJar()`、`triggerNodeById(id)`、`triggerSignatureArt()`、`setCommandWheel(bool)`、`issueQuickOrder(ord)`、`startTestClash()`、`resolveTestClash(won)`
- **C/D 系统验证**：`openMetaHub(open, tab)`、`temperCurrentWeapon()`、`startEndlessMode(battleId)`、`startDuelArena(heroId, battleId)`、`setCampaignMode()`、`getMetaProfile()`
