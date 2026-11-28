# HPA 开发日程

> 这份文件是执行清单。左边是**做什么**，右边是**怎么验**。
> 做成 GitHub 任务列表，勾选框可以直接点，点完提交就记录下来了。
>
> - 愿景依据：`docs/VISION.md`（负责人原文，64 项清单）
> - 分工依据：`docs/DIVISION.md`（我写 `client/` + 新接口 + 测试；打包/部署/版本号/合并归负责人）
> - 最后更新 2026-11-27 · 12 个阶段，1 个已完成

---

## 进度总览

- [x] **阶段 1** · 生涯账本骨架（快照表 + 接口 + 自动刷新）
- [x] **阶段 2** · 生涯页（把快照画成玩家能看懂的曲线）
- [x] **阶段 3** · 修好"点不到的页面"（4 个孤儿路由）
- [x] **阶段 4** · 排行榜做全（8 种榜 + 可排序 + 装饰上榜单）
- [x] **阶段 5** · 成就徽章墙（补发放入口 + 7 枚徽章 + 进度态）
- [x] **阶段 6** · 分享卡（服务端 SVG + 浏览器出 PNG）
- [x] **阶段 7** · 论坛（发帖 / 回复 / 举报 / 屏蔽）
- [x] **阶段 7.5** · 开发者账号（三档角色 + 设备绑定 + 账号管理）
- [ ] **阶段 8** · 武器数据库（**等你的数据**）
- [ ] **阶段 9** · 赛季系统真落地（**需要你拍板 A/B**）
- [ ] **阶段 10** · HPA ELITE
- [ ] **阶段 11** · Hall of Fame
- [ ] **阶段 12** · 新玩家留存

**进度**：68 / 108（阶段 1–7 完成，逐项统计自下方的勾选框；7.5 是补做项，不计入原 108 项）。

**为什么是这个顺序**：先做"只有 HPA 能回答的问题"（我这两个月进步了没有），再做让人留下来的东西（社区、荣誉）。论坛放中间是因为它不依赖任何前置，且是你点名"拉开体验差距"的那一章。

---

## 阶段 1 · 生涯账本骨架 ✅

**解决什么**：`tourney_ratings` 一个玩家一行、没有 `season_id`，所以站上所有数字都是"一辈子累计"。你问"我进步了没有"，数据库里没有答案。

### 做了什么

- 新表 `career_snapshots`：每人每月一行，存当月的 ELO / 排名 / 场次 / 胜负 / 击杀 / 最佳连胜
- 新模块 `server/career.js`：`writeSnapshots()` / `careerTimeline()` / `careerTotals()`
- 每场真实结算后自动刷新当月快照（`routes/tourney.js` 的 ingest 之后）
- CLI `scripts/snapshot-career.mjs`：可挂 cron，保证"整月没打比赛"的玩家也留一行
- 接口：`GET /api/tourney/career/:username`；`/api/tourney/me` 与 `/player/:username` 都带上 `career` + `careerTotals`

### 三个关键设计决定

1. **只读账本**：不写 `tourney_ratings`，不动任何计分规则、ELO 起点、定级权重。
2. **不编造历史**：`writeSnapshots('2026-09')` 直接抛错。过去月份无法诚实重建，宁可留空让前端显示断点，也不画一条假线。
3. **同月可覆盖**：月底再跑一次更新那一行，不堆积。

### 验证记录

| 检查 | 结果 |
|---|---|
| 新库启动自动建表 | ✅ `career_snapshots` 存在 |
| `--dry-run` 列出将要写入的人 | ✅ 5 人，2 人因未定级跳过 |
| 真实写入 | ✅ `wrote 3, skipped 2` |
| 连续跑 3 次 | ✅ 仍是 3 行（幂等） |
| 回填过去月份 | ✅ 被拒绝：`2026-09 would have to be invented` |
| `GET /api/tourney/career/PonyRider` | ✅ 返回 timeline + totals |
| `GET /api/tourney/me` | ✅ 含 career |
| **真实 ingest 后自动跟随** | ✅ ELO 1452→1467、场次 12→13，快照同步，仍 3 行 |
| `test-scoring` | ✅ 17/17 |
| `test-shop` | ✅ 40/40 |
| `npm run build` | ✅ 通过 |

---

## 阶段 2 · 生涯页 ✅

**解决什么**：数据有了，但只有接口，玩家看不到。

### 怎么做

1. `client/src/pages/Profile.tsx` 新增 "Career" 标签页（复用现有 tab 机制）
2. 按月折线图：X 轴月份，Y 轴 ELO。复用 `components/EloChart.tsx`，不引新库
3. "月度对比"条：本月 ELO / 排名 vs 上月，显示 `+15`、`↑2` 这样的真实差值
4. 空数据处理：只有一个月数据的玩家显示"下个月这里会出现你的第一段对比"，不显示空图表
5. `i18n.tsx` 只新增 key，不改名（守 DIVISION 约束）

### 验收标准

- 截图：有 2 个月以上数据的账号，折线至少 2 个点
- 截图：只有 1 个月的账号，显示引导文案而不是空白
- 截图：未定级账号，Career 标签不显示图表
- 新增 `scripts/test-career.mjs` 契约测试：delta 计算、`rankDelta` 正负方向

### 子任务

- [x] 前端：Career 标签页骨架
- [x] 前端：折线图接入真实数据
- [x] 前端：月度对比条
- [x] 前端：三种空状态
- [x] i18n：中英文案
- [x] `scripts/test-career.mjs`（14 项断言全过）
- [x] 截图验收：多月 / 断档 / 单月 / 未定级 四种状态
- [x] 顺手：修掉头像框圆角几何（`docs/DECORATION.md` F2 的 CSS 那半）

### 实际做了什么

- 新组件 `client/src/components/CareerChart.tsx`：月份折线，**不插值断档**
- `Profile.tsx` 新增 Career 标签页
- `api.ts` 加 `CareerPoint` / `CareerTotals` 类型
- 12 个新 i18n 键（只增不改）
- `scripts/test-career.mjs`：14 项契约测试

### 验证记录

| 检查 | 结果 |
|---|---|
| 多月（4 个月，1180→1452） | ✅ 折线 4 个点，`+54 vs last month`、`Rank #1 ↑1` |
| **断档（8/9/11 月，缺 10 月）** | ✅ 11 月是孤立点，**没有假连线** |
| 单月 | ✅ 无折线，提示"下个月这里会出现对比" |
| 未定级 | ✅ 不显示图表，显示"打完定级才开始记录" |
| `test-career` | ✅ 14/14 |
| `test-scoring` | ✅ 17/17 |
| `test-shop` | ✅ 40/40 |
| `npm run build` | ✅ 通过 |

### 截图（提交在仓库里，不用翻聊天记录）

`docs/screenshots/` 下：

| 文件 | 状态 |
|---|---|
| `career-4-months.png` | 4 个月连续上升，1180 → 1452 |
| `career-gap.png` | 缺了 10 月，11 月是孤立点（没有假连线） |
| `career-first-month.png` | 只有一个月，显示"下个月这里会出现对比" |
| `career-unranked.png` | 未定级，不显示图表 |
| `avatar-frame-zoom.png` | 头像框放大 5 倍，四边内衬等宽 |

### 踩到的坑（记下来，免得重犯）

1. 第一版图表头部右侧放了一个裸数字 `4`，没有标签 —— 删掉了
2. 第一版把 `+54 vs last month` 和 `Rank 2 → 1` 挤在一张卡片里，读不懂 —— 拆开，排名改成 `Rank #1 ↑1`
3. 第一版把"总增幅"挂在"最好的一月"下面，看起来像"最好的一月跌了 62 分" —— 独立成一行
4. **英文复数写成 `{s}` 传参，结果 `First month on record` 和 `4 months` 共用了一条文案** —— 直接写死复数
5. 截图时 `EN` 按钮在 1440px 下被 header 的 hover 撑开遮挡，与本次改动无关，未处理

**预计**：1 天

---

## 阶段 3 · 修好"点不到的页面" ✅

**解决什么**：`/seasons`、`/seasons/:id`、`/matches`、`/matches/:id` 四个路由注册了，但 `Layout.tsx` 的 NAV 里没有入口；而且它们读旧 `ratings` 表，`seasons` 表 0 行 → 点开是空白。

### 怎么做

1. `Layout.tsx:10` 的 NAV 加 `/matches`。**`/seasons` 先不加**，等阶段 9 真有多赛季再加，否则又是一个空页面
2. `Matches.tsx` 改调 tourney 接口（需补一个公开的比赛列表接口）
3. `MatchDetail.tsx`：1v1 锦标赛没有"双方队形"，改成展示模式、击杀、得分、ELO 变化、是否定级局
4. 旧 `ratings` / `seasons` 页面从导航里彻底移除（不删文件、不删表——守"不删用户的东西"）

### 子任务

- [x] 后端：`GET /api/tourney/matches`（公开、分页、可按用户名筛）
- [x] 后端：`GET /api/tourney/matches/:id`
- [x] 前端：`Matches.tsx` 改读 tourney
- [x] 前端：`MatchDetail.tsx` 适配 1v1
- [x] 前端：NAV 加"比赛"入口
- [x] `/seasons` 加"legacy"说明，不再像坏掉的页面
- [x] `scripts/test-matches.mjs`（18 项断言）
- [x] 截图验收

### 实际做了什么

- `server/tourney.js` 新增 `tourneyMatchFeed()` / `tourneyMatchById()`
- 两条公开路由，**都不返回 `game_uid`**
- `Matches.tsx` 重写：筛选、分页、URL 同步（筛选结果可以分享）
- `MatchDetail.tsx` 重写：1v1 没有对手列表，所以页面明说"我们从不保存别人的 ID"
- `NAV` 从 5 项变 6 项，`Matches` 插在 Ladder 和 Shop 之间
- `Seasons.tsx` 加 legacy 横幅

### 两个刻意的设计决定

1. **只列已结算的行**（`detect_method IN ('mode-id','trophy-delta')`）。用 `SETTLED_METHOD_LIST` 常量生成 SQL，和 `settleOne()` 的去重判断共用同一份定义——两处不能各写各的。
2. **绝不下发 `game_uid`**。`tourneyMatchById()` 里直接写死 `gameUid: null`，而不是"忘了就漏"。测试会扫全量行找非空值。

### 验证记录

| 检查 | 结果 |
|---|---|
| 列表页 30 条（2 页） | ✅ 见 `docs/screenshots/matches-archive.png` |
| 筛选 `NightShift` → 10 条 | ✅ `docs/screenshots/matches-filtered.png` |
| 单场详情（含 rating path 1417→1452） | ✅ `docs/screenshots/match-detail.png` |
| 定级局显示 `—` 而不是 `+0` | ✅ |
| `/seasons` legacy 横幅 | ✅ `docs/screenshots/seasons-legacy-notice.png` |
| `test-matches` | ✅ 18/18 |
| `test-career` | ✅ 7/7（本身按数据量自适应） |
| `test-scoring` | ✅ 17/17 |
| `test-shop` | ✅ 40/40 |
| `npm run build` | ✅ 通过 |

### 这轮抓到的两个问题（都是截图之后才看见的）

1. **`<Link>` 是 `inline-flex`，把后面的 `.eyebrow` 挤到同一行**，结果 "ALL MATCHES" 和黄色 "MATCH" 药丸并排，看着像个按钮。改成 flex 容器后仍然别扭，最后直接把 eyebrow 删了——页面标题 `#12` 加面包屑已经说清楚这是什么。
2. **列表里 30 场比赛日期全是 `26 NOV 2026`**，看不出先后。改用 `formatDateTime`，现在带时分。

### 测试自身的坑

第一版 `test-matches` 只扫第一页，而第一页恰好没有一个定级局，于是"定级行 delta 必为 null"这条断言**在 0 个样本上通过**——空真。
改成扫全部分页并先断言"确实扫到了定级行"，现在验的是 15 个。

**预计**：1 天

---

## 阶段 4 · 排行榜做全 ✅

**解决什么**：你列了 9 种榜，现在只有一个按 ELO 排的。

### 怎么做

1. 后端 `tourneyLeaderboard({ sort })` 加 `sort` 参数
2. **可用维度（全部已在 `tourney_ratings` 里，不需要改表）**：
   `elo`（默认）/ `peak` / `winRate` / `matches` / `kills`（均杀）/ `streak`（当前连胜）/ `bestStreak` / `score`（均分）
3. ⚠️ **不做 `mvp` 榜**。查过了：`mvp` 是旧 5v5 的字段（`match_players.mvp`），
   1v1 锦标赛每场只有一个人，"MVP" 没有意义。原计划里写"加 `mvp_count` 列"是我没想清楚——
   加了会是一个永远等于"胜场数"的假维度。**这条从计划里删掉。**
4. 前端表头可点击排序，当前排序列带箭头
5. **最低场次门槛**：胜率榜、均杀榜、均分榜必须过滤 `matches >= 10`，否则「1 战 1 胜」就是第一
6. 榜单行上显示玩家佩戴的 `title` 和 `glow`（见 `docs/DECORATION.md` F4：装饰要"出门"）

### 子任务

- [x] 后端：`tourneyLeaderboard` 支持 8 种排序 + 未知 key 回落 `elo`
- [x] 后端：比率榜门槛过滤（>10 场）
- [x] 后端：`wornForUsers()` 单查询批量取 title / glow（避免 N+1）
- [x] 后端：`/config` 下发 `leaderSorts` + `leaderMinMatches`
- [x] 前端：表头整列可点击排序，激活列金色 + ↓，其余列 hover 才显淡箭头
- [x] 前端：排序状态写进 URL（`?sort=`），可分享「胜率榜」链接
- [x] 前端：非 ELO 榜补一句「你现在按什么排」，说明该维度的含义
- [x] 前端：榜单行渲染佩戴的 title chip 与 glow（F4 落地）
- [x] 前端：搜索无结果用「没有叫 xxx 的玩家」，不再谎称「没人完成定级」
- [x] 契约测试 `scripts/test-leaderboard.mjs`：52 条
- [x] 截图验收：默认榜 / 胜率榜门槛 / 最长连胜榜

### 三个设计决定

1. **不做 `mvp` 榜**（已在计划阶段删除）。`mvp` 只存在于旧 5v5 的 `match_players`，
   1v1 锦标赛每场只有一人，加 `mvp_count` 会得到一个永远等于胜场数的假维度。
2. **门槛只作用于三个比率榜**（胜率 / 均杀 / 均分），不作用于 `elo` / `peak` / `matches` /
   `streak` / `bestStreak`。后者是绝对值，样本小只意味着排名低，不需要过滤。
   前端把过滤这件事写在表头上方，因为「我明明有账号却不在榜上」看起来像 bug。
3. **排序控件只保留一套**。第一版同时做了上方胶囊和可点击表头，截图出来是两套并排的
   重复控件。删掉胶囊：竞技产品的表头本来就是排序入口。

### 验证记录

| 检查 | 结果 |
|---|---|
| 8 个维度都真的排了序（非只看 total） | ✅ 逐维度断言非递增，且未被静默回落到 elo |
| 未知 key / 空 key / SQL 注入式 key | ✅ 全部回落 `elo`，数据不丢 |
| 搜索注入 `' OR 1=1--` | ✅ total=0，无效 |
| 比率榜无低于门槛的行 | ✅ 且先断言「确实有人被过滤」，防空真 |
| 非比率榜不过滤 | ✅ 5 个维度 total 与 elo 榜一致 |
| winRate / losses / peak 内部自洽 | ✅ 逐行与 wins÷matches、peak≥elo 对照 |
| 分页不重不漏 | ✅ 33 人两页，第二页 rank 从 11 起 |
| 不下发 `game_uid` / `password` / `email` | ✅ 扫描整个响应体 |
| `wornForUsers` 的 SQL | ✅ `(i.key = w.title AND i.kind='title') OR (...glow...)` 实跑通过 |
| 装饰真实下发 | ✅ PonyRider 拿到 title+glow，NightShift 只有 title，无佩戴者为 null |
| 空搜索结果文案 | ✅ 「没有叫 "zzzz" 的玩家」 |
| `test-leaderboard` | ✅ 52/52（3 人库与 33 人库都跑过） |
| `test-scoring` / `test-tourney` / `test-tourney-api` | ✅ 17 / 54 / 34 |
| `test-matches` / `test-shop` | ✅ 18 / 40 |

### 两个视觉 bug（截图发现并修）

1. **门槛说明与排序说明重复**：两行都在说「10 场以下不列」。合并成一行：
   `SORTED BY Win rate — share of settled matches won. [≥10] Only players with 10 or more...`
2. **搜索无结果的空状态说谎**：明明有 33 名玩家，却显示「Nobody has finished placement yet」。
   改为按是否有搜索词分支。

**预计**：1 天

---

## 阶段 5 · 成就徽章墙 ✅

**解决什么**：原计划写的是「表有数据、接口已返回、只是前端没渲染」。
**这句话是错的**，动手前查证发现：`demo.db` 里 33 名已定级玩家的 `achievements` 是 **0 行**。

根因不在前端，在发放路径：

| 路径 | 会不会发徽章 |
|---|---|
| 旧 5v5 `verify.js::verifyMatch` → `grantMilestones` | 会（读 `ratings` 表） |
| 1v1 锦标赛 `tourney.js::settleOne` | **从来不调用任何徽章逻辑** |

也就是说玩家在锦标赛打了 100 胜，什么都不会发生。**先补发放入口，再谈渲染。**
如果按原计划只做前端，做出来的是一面永远空着的墙。

### 做了什么

1. 新模块 `server/badges.js`：`MILESTONES` 定义 + `awardBadges()` + `badgeChecklist()`
2. `settleOne` 返回后（结算事务之外）调用 `awardBadges`，新徽章跟着结算回执返回
3. `/api/players/:username` 新增 `badges` 字段：**完整清单 + 进度**，不只已获得
4. `BadgeWall.tsx`：7 枚手绘像素标记，已获得带日期，未获得带进度条
5. Profile 的 overview 标签页底部挂徽章墙

### 7 枚徽章（门槛全部可验证）

| kind | 名称 | 门槛 | 色 |
|---|---|---|---|
| `first-blood` | First Blood | 完成定级 | bronze |
| `century` | Century Club | 100 胜 | gold |
| `streak10` | Unbroken | 10 连胜 | violet |
| `streak25` | Untouchable | 25 连胜 | violet |
| `peak2050` | Legend Territory | 峰值 2050 | platinum |
| `iron-100` | Iron Hundred | 100 场 | steel |
| `kills-1000` | Thousand Cuts | 1000 击杀 | bronze |

### 三个设计决定

1. **徽章名不叫 `mvp`、不含 `champion` / `top10`。** 后两个是旧 5v5 赛季结算发的，
   绑 `season_id`，1v1 层没有赛季概念。同一面墙上混两套语义会让玩家以为自己在打旧赛季。
   `century` / `streak10` / `peak2050` 三个 kind 与旧路径共用——它们描述的都是"一辈子累计"，
   一个人不该拿两枚同义徽章。
2. **未获得的徽章也显示，带进度。** 空槽比一句"你还没有徽章"更能指向下一步。
   接口因此下发 `progress` + `goal`，而不只是已获得的列表。
3. **不用"亏损色"当成就色。** 第一版 `peak2050` 用了 `crimson` → CSS 落到 `#ff6478`，
   那是全站 `--bad`（跌）的语义色。截图里"传奇领域"看着像负面事件。
   改名为 `platinum` 并换成暖白金 `#f6f1de`，同时把 tier 名字也改掉——
   只改颜色不改名字，下次有人照名字改回来就又错了。

### 验证记录

| 检查 | 结果 |
|---|---|
| 发现根因：锦标赛路径从不发徽章 | ✅ `settleOne` 内 grep `achievement` 零命中 |
| 未定级不发放 | ✅ 打 3 场（未满 5）调用返回 `[]` |
| 定级完成那一张发 `first-blood` | ✅ 第 5 场结算回执里出现，且只此一枚 |
| 幂等（再调 / 重复上报） | ✅ 均返回空，库里始终 1 行 |
| 跨用户隔离 | ✅ B 玩家清单全未获得，A 的徽章不串 |
| 高门槛徽章能发 | ✅ 构造 wins=100/peak=2050/streak=25 → 一次补齐 6 枚 |
| checklist 进度 = 真实聚合值 | ✅ 逐项对照 wins / matches / total_kills / peak_elo / best_streak |
| 7 枚图标形状可辨 | ✅ 截图放大核对，`streak10`(刻度) vs `streak25`(王冠) 完全不同 |
| 已获得不显示进度条 | ✅ 显示日期 |
| 未获得的文字可读 | ✅ 第一版 detail 压到 0.22 透明度，实测几乎看不见，改 0.38 |
| `test-badges` | ✅ 46/46 |
| 回归 scoring / tourney / tourney-api / matches | ✅ 17 / 54 / 34 / 18 |
| 回归 leaderboard / career | ✅ 50（3人库跳过翻页）/ 14 |

### 一个没做的东西，以及为什么

**比赛流（`/matches`）的行上还没有装饰和徽章。** 那里一页 30 行、属于同一批人，值得做。
但它和榜单是同一个"身份信息出现在列表里"的问题，应该共用一套组件，
而不是在第三个地方再写一遍 chip 样式。留给后面统一收口。

### 子任务

- [x] 后端：`badges.js` 定义 7 枚徽章 + 门槛判定
- [x] 后端：`settleOne` 结算后发放（补上从来没有人调用过的入口）
- [x] 后端：`/api/players/:username` 下发完整清单 + 进度
- [x] 前端：`BadgeWall.tsx`，7 枚 8×8 手绘像素标记
- [x] 前端：已获得带日期、未获得带进度条
- [x] 前端：中英双语徽章名与描述
- [x] 测试：`scripts/test-badges.mjs` 46 条（含幂等、隔离、高门槛）
- [x] 截图验收：5/7 已获得、1/7 已获得两种账号
- [ ] 比赛流行上也显示装饰与徽章（与榜单共用组件后再做）

**预计**：1 天（实际含查证与返工约 1 天）

---

## 阶段 6 · 分享卡 ✅

**解决什么**：你写了"这也可以成为 HPA 自然传播的方式"。现在没有任何可分享的图。

### 怎么做

1. 服务端用 SVG 生成卡片（纯字符串拼 SVG，不引 image 库，`Content-Type: image/svg+xml`）
2. 内容：头像、用户名、当前 ELO、段位、排名、胜率、最近 5 场结果、HPA 域名
3. `Profile.tsx` 加"分享"按钮 → 复制链接 `/api/card/:username.svg`
4. 另给一个 1080×1080 方形版，方便发 Discord

### 子任务

- [x] 后端：`GET /api/tourney/card/:username`（返回 `image/svg+xml`，带 `.svg` 后缀也认）
- [x] 后端：1080×1080 方形版（`?shape=square`）
- [x] 后端：`server/card.js`，纯字符串拼 SVG，零依赖
- [x] 前端：分享面板 + 复制链接 + canvas 导出 PNG
- [x] 截图验收：两种版式、已定级 / 未定级
- [ ] 中文字体回退验证（**沙盒无中文字体，无法验证**，见下）

### 架构决定：PNG 不在服务端出

计划里没写这一层，做的时候必须选。三条路：

| 方案 | 问题 |
|---|---|
| 服务端装 `resvg` / `sharp` | 沙盒装不了新依赖；就算能装，给生产加一个必须常驻的字体引擎 |
| 服务端起 Chromium 截图 | 实测在这个环境里 zygote 崩溃；更不该让生产依赖浏览器 |
| **服务端出 SVG，浏览器出 PNG** | 真正采用 |

理由：光栅化需要字体引擎，而浏览器本来就有最好的那个。用户点「下载 PNG」时用 canvas 现画，
部署零额外成本。代价是链接本身是 SVG —— **Discord / X 不会把 SVG 当预览图**，
所以面板里明确写了「发帖请用 PNG」，而不是假装链接能直接预览。

### 两个设计决定

1. **头像必须和页面上的同一只小马。** 前端 `VoxelAvatar` 用 FNV-1a 哈希映射到 16 张内置图。
   服务端不能另算一套，否则卡片和页面会不一致。`card.js` 里复制了同一份算法，
   并由 `test-card.mjs` 逐用户比对两边算出的文件名 —— 这是唯一能防住"两边算法漂移"的办法。
2. **未定级不画破折号。** 132px 的 `—` 会渲染成一根粗白条，看着像图片坏了。
   改成「5 matches / THEN THE LADDER OPENS」，直接给玩家下一步该做什么。

### 验证记录

| 检查 | 结果 |
|---|---|
| SVG 是合法 XML（DOMParser 真解析） | ✅ 宽版 / 方版 / 三个玩家全部 `xmlOk: true` |
| 浏览器能当图片加载 | ✅ `imgLoad: ok` |
| canvas 导出 PNG | ✅ `image/png` 2.38 MB，2400×1260，抽样像素非空 |
| 头像哈希与前端一致 | ✅ 库内 8 个用户名逐个比对，0 个不一致 |
| 用户名转义（XSS / 属性注入） | ✅ `<script>` 转义、`onload=` 注入被拦住 |
| 未定级不出现 NaN/null/undefined | ✅ 3 组空数据 × 2 种版式 |
| 卡片数值与 `/api/tourney/player` 一致 | ✅ ELO / 场次 / 段位 / 胜率逐人对照 |
| 隐私（无 game_uid / 凭据） | ✅ 只看可见文本，base64 假阳性已排除 |
| 不存在玩家 404 | ✅ |
| `test-card` | ✅ 67/67 |
| 回归 scoring / tourney / tourney-api / matches | ✅ 17 / 54 / 34 / 18 |
| 回归 leaderboard / badges / career | ✅ 50 / 46 / 14 |

### 一个耗时很长的 bug，以及它教会我的

**症状**：卡片在页面上「看起来正常」，但 canvas 导出 PNG 永远失败。

**根因**：`font-family` 在 SVG 里是**表现属性**（`font-family="a,b"`），不是 CSS 声明
（`font-family: a, b;`）。我加了分号 → 属性值被截断 → 属性里残留半个引号 →
**整份文档变成非法 XML** → 浏览器拒绝把它当图片加载。

**为什么找了很久**：

1. 页面里用 `<img src>` 引用同样会失败，但我当时先用 CDP 的 `Page.captureScreenshot`
   看效果，那条路走的是完整渲染管线，能容忍非法 XML —— **截图能出图，掩盖了 bug**。
2. 试了三种加载方式（同源路径 / `blob:` / `data:`）全部失败后，才改用
   Chromium 的 `DOMParser` 拿真解析器判定，它直接报了 `line 26 column 65`。
3. 中途我误判成「中文注释是元凶」，删了一批注释 —— 注释确实不该进产物，但没收效。
4. **HTTP 缓存骗了我两次**：改完代码重启服务，字节数一模一样，我以为是没生效。
   加 `&cb=Date.now()` 才看到真相。

**留下的防线**：`test-card.mjs` 里新增结构断言（标签配平、属性引号、未定义实体、
`font-family` 不得带分号），并且**反向验证过**：把分号加回去，测试立刻失败。

### 没做到的（不假装做到）

**中文用户名在卡片上的呈现无法验证。** 沙盒里 `fc-list` 查不到任何中文字体（0 个），
所以渲染出来是方块。生产环境里浏览器会用系统字体回退，理论上能显示，但：

- 回退到什么字体、字重是否匹配、会不会和品牌字体差很远 —— **我看不到，不能说"没问题"**
- 卡片里只内嵌了拉丁子集（`baloo-2-latin` / `nunito-latin`），因为品牌字体本来只有拉丁

这一条留作已知限制，等有中文环境时再验。

**预计**：1 天（实际约 1 天，其中大半花在上述这个 bug 上）

---

## 阶段 6.5 · 还债：玩家身份块收口 ✅

**解决什么**：阶段 4 做榜单时把"头像 + 名字 + 称号 + 光晕"写了两种实现，
当时记下「再做第三处就是三份，先还债再扩张」。比赛流正是第三处。

### 做了什么

1. 新组件 `client/src/components/PlayerIdentity.tsx`：只负责「这是谁、他戴了什么」，
   不负责排名/段位/分数/战绩（那些差异太大，塞进来会变成二十个 props 的怪物）
2. 清点后发现在代码里出现过 **5 次**，不是 3 次
3. 收口 3 处（榜单表格行、赛季榜单、管理后台）；领奖台与资料页标题保留各自版式，
   但**共享 `glowClassOf`** —— 真正会漂移的是「key → CSS class」这条映射，现在只有一份
4. `tourneyMatchFeed` 按 `user_id` 去重后一次查 `wornForUsers`，不是每行查一次
5. 比赛流每行下发 `title` / `glow`（没有装饰时为 `null`，不是缺字段）

### 验证记录

| 检查 | 结果 |
|---|---|
| 比赛流行带 title/glow 字段 | ✅ 每行都有 |
| 至少一行真的有装饰（防空真） | ✅ 10/10 |
| 装饰形状是 `{key,name,rarity}` | ✅ |
| 同一玩家多行装饰一致 | ✅ 3 个不同玩家，批量查询不漂移 |
| 无装饰时是 `null` 而非缺字段 | ✅ 清空 `cosmetic_worn` 后实测 |
| 表格列宽未被 chip 挤爆 | ✅ DOM 实测：357/216/244/83/99/85/99，`overflow: []` |
| `test-matches` | ✅ 22/22（新增 4 条装饰断言） |
| 回归 scoring / tourney / tourney-api | ✅ 17 / 54 / 34 |
| 回归 leaderboard / card | ✅ 50 / 67 |
| 截图 | ✅ 比赛流装饰、榜单未回归 |

**没做的**：首页 `Landing` 的排行榜卡片行保持原样 —— 独立版式（`board-row`）、无装饰数据。
不是每一处"头像+名字"都该收口，只看形状相同的那几处。

**预计**：0.5 天

---

## 阶段 7 · 论坛 ✅

**解决什么**：你第 7 条，「HPA 与纯竞技网站拉开体验差距的重要部分」。做完之前 `forum.js` 不存在、无表、无页面。

**交付**（全部 4 个子阶段，一个不剩）：

| 文件 | 干什么 |
| --- | --- |
| `server/schema-forum.js` | 5 张表 + 8 个分类常量 + 限制参数 |
| `server/forum.js` | 全部规则：可见性、权限、配额、举报、屏蔽 |
| `server/routes/forum.js` | HTTP 层，只做参数与状态码 |
| `client/src/pages/Forum.tsx` | 列表 + 分类条 + 发帖弹窗 |
| `client/src/pages/ThreadDetail.tsx` | 详情 + 回复 + 编辑 + 举报 + 屏蔽 |
| `client/src/pages/ForumBlocks.tsx` | 我屏蔽了谁 |
| `client/src/components/ForumReview.tsx` | 管理台「内容审核」标签页 |
| `scripts/test-forum.mjs` | 107 条契约测试 |
| `scripts/forum-seed.mjs` | 演示数据（独立于 demo-seed） |

### 7a 数据层 + 发帖

- [x] 7a-1 建表（`forum_threads` / `forum_posts` / `forum_reports` / `forum_blocks`）
- [x] 7a-2 列表 + 详情接口
- [x] 7a-3 发帖 + 回复接口
- [x] 7a-4 前端 `/forum` 列表页
- [x] 7a-5 前端 `/forum/:id` 详情页
- [x] 7a-6 截图验收 → `docs/screenshots/forum-list.png`、`forum-thread.png`

8 个分类沿用你列的：游戏讨论 / 武器讨论 / 竞技讨论 / 玩家作品 / 趣味内容 / HPA 公告 / 赛事讨论 / 建议反馈。

### 7b 编辑删除 + 权限

- [x] 7b-1 编辑/删除接口 + 权限（作者改自己的；管理员可改全部）
- [x] 7b-2 管理动作写 `audit_log`（`forum.thread.edit-as-admin` 等）
- [x] 7b-3 契约测试：不能删别人的帖

### 7c 举报与屏蔽

- [x] 7c-1 举报表 + 接口（去重：同一人对同一内容只入队一次）
- [x] 7c-2 屏蔽表 + 接口
- [x] 7c-3 Admin 内容审核页
- [x] 7c-4 截图验收：举报 → 处理 → 内容消失 → `forum-moderation.png`

### 7d 反滥用

- [x] 7d-1 频率限制（每 10 分钟 3 帖 / 30 回复）
- [x] 7d-2 新账号限制（注册 < 24h 只能在建议反馈开帖，回复不限）
- [x] 7d-3 契约测试

**不做敏感词库** —— 按你的判断：「不需要把所有脏话或尖锐观点都当成违规内容」。

### 五个设计决定（这些比代码重要）

1. **作者删除 ≠ 管理员下架。** 两个字段（`deleted_at` / `hidden_at`）。合并成一个就说不清「是谁让它消失的」，用户会觉得被暗算。作者删除后管理员仍能看到原文，处理举报时不用取证无门。
2. **屏蔽是单向且私人的，但不包括公告。** 我屏蔽你，我看不到你；别人不受影响；你也不知道。原本硬拒「屏蔽管理员」，后来推翻：讨论区里管理员也会说话，用户有正当理由不想看。改为**公告板块不受屏蔽影响**，其余照常过滤。
3. **被屏蔽的回复不删除，只对屏蔽者隐藏，并告知数量。** 如果直接改计数，别人的页面会跟着变，那就不是私人的了。详情页显示「有 N 条回复因为被你屏蔽而隐藏」。
4. **举报的「驳回」是必选项。** 只能「下架」的审核队列会越积越多。三种动作：不处理 / 下架 / 删除，全部写审计；同一目标上的其它未处理举报一起结案。
5. **不存冗余计数。** 回复数用子查询现算，慢一点，但不可能和真实行数漂移；表很小，不存在 N+1。

**架构上给后面留的门**：`wornForUsers` 从 `tourney.js` 抽到 `server/worn.js`，论坛直接复用——装饰在第三个子系统里出现时没有再抄一遍。可见性判断只有一个函数（`visibleTo`），以后加「版主」「付费会员」之类只需要改这一处。

**明确不做**：图片上传（守 README Boundaries）；AI 辅助审核（最后做，需要你定模型和付费方）。

**验证**：`test-forum.mjs` 107/107；全回归 scoring 17 / tourney 54 / tourney-api 34 / matches 22 / leaderboard 50 / badges 46 / career 14 / shop 40 / card 67。真实浏览器端到端（`/tmp/chrome-bin/e2e.mjs`）：匿名浏览 → 登录 → 屏蔽 → 列表消失 → 直接开详情 403 → 举报 → 管理台入队。

**顺手修的**：顶栏在 390px 下溢出 17px（`.nav-inner` 三段都不收缩）。这是既有问题，`/ladder` 也一样，不是论坛引入的。修完 `scrollWidth = innerWidth = 390`。

---

## 阶段 7.5 · 开发者账号 ✅

**解决什么**：权限只有两级（玩家/管理员），但「审核一场比赛」和「重置我的密码」
不是同一类动作。前者做错了误封一个人，后者能直接改变这个站点上的谁是谁。

### 做了什么

- 第三个角色 `dev`：`admin` 的超集，多出账号管理（建号 / 改角色 / 封禁 / 改密码 / 发币 / 解绑设备）
- `server/dev-accounts.js` + `/api/dev/*`，全部在 `requireDev` 之后，**管理员也进不来**
- `client/src/pages/DevConsole.tsx`：`/dev` 控制台，一行一个账号，动作在行内
- 设备绑定：`client/src/device.ts` 算出稳定的硬件指纹，登录时随请求发出
- `scripts/claim-device.js`：创建 / 绑定 / 解绑。**绑定只能走命令行** —— 能在网页上绑就等于没绑

### 三个决定

1. **`dev` 是 `admin` 的超集，不是平行角色。** 「谁能做管理动作」只有一个判断点（`isStaff`），
   不会出现「dev 打不开管理员能打开的页面」这种半吊子权限。
2. **设备绑定防误用，不防攻击。** 指纹是客户端算的，伪造得出来。它挡的是「我把账号发给朋友」。
   代价写清楚了：只对 dev 生效，锁死走 `--release`。
3. **解绑 = 开放。** 解绑后第一个用密码登录的设备占住它。否则换电脑只能靠命令行收尾，
   用户没法自助。代价是解绑那一刻密码必须只有自己知道。绑定动作写审计。

### 自保规则

不能封自己、不能降自己、不能删自己 —— 一次误点就再也进不来，那不是安全默认，是不可恢复的错误。

### 验证

- `test-dev.mjs` 62/62。重点是「谁**不能**做」：玩家 403、**管理员也 403**、开发者不能降自己/封自己
- 真界面端到端：`/login` 表单登录 → 前端把设备码发出去 → 首次登录自动绑定 → 换设备 403 + `device-mismatch`
- 全回归 scoring 17 / tourney 54 / tourney-api 34 / matches 22 / leaderboard 50 / badges 46 / career 14 / shop 40 / card 67 / forum 107

### 顺手修的

`test-dev.mjs` 第一版会卡两分钟：服务在写 WAL，测试连接读同一个库时等不到锁。
加 `busy_timeout` + 读探针 + 三次重试后 2 秒跑完。

---

## 阶段 8 · 武器数据库 · ⚠️ 等你的数据

**卡在哪**：你手里有上千把武器数据，仓库里一份都没有。**没有数据我做不了这个。**

### 我需要的最小输入（先给 10 把就能开工）

| 字段 | 是否必须 | 例子 |
|---|---|---|
| 名称 | 必须 | "Prototype UP1" |
| 类别 | 必须 | 步枪 / 狙击 / 近战 |
| 图片 | 可选 | 一张图或一个 URL |
| 基础资料 | 可选 | 伤害 / 射速 / 弹匣 |

### 拿到数据后怎么做

1. 表：`weapons`（slug/name/category/image/attrs JSON）、`weapon_ratings`（user_id/weapon_id/stars 1-5/comment/helpful_votes/created_at）
2. `/weapons` 列表（可按类别筛选、排序）
3. `/weapons/:slug` 详情：平均分、评分分布直方图、评论、"最有帮助"
4. 六个榜：最高分 / 最低分 / 最受欢迎 / 评价最多 / 分歧最大 / 讨论最热
5. **最低有效评价人数 = 5**（沿用你的判断），不足 5 人的武器不进榜

### 子任务

- [ ] 8-0 **你提供至少 10 把武器的名称与类别**
- [ ] 8-1 建表
- [ ] 8-2 列表页
- [ ] 8-3 详情页 + 评分
- [ ] 8-4 评论 + "最有帮助"
- [ ] 8-5 六个榜
- [ ] 8-6 截图验收

**预计**：拿到数据后 5 天

---

## 阶段 9 · 赛季系统真落地 · ⚠️ 需要你拍板

**问题**：`tourney_ratings` 没有 `season_id`。要做"赛季开始/结束、赛季 ELO、赛季冠军、赛季快照"，只有两条路：

- **A（推荐）**：快照已经做了（阶段 1）。赛季 = "几个月的快照合集 + 一次结算"。不改 `tourney_ratings`，风险 0。
- **B**：给 `tourney_ratings` / `tourney_matches` 加 `season_id`，全体 ELO 重算。彻底，但会改变所有人的分数。

### A 方案怎么做

1. `seasons` 表重新启用但**挂到 tourney 体系**：`season_id` 只出现在新的 `season_standings` 表里
2. 赛季结束 = 把当月 `career_snapshots` 冻结成 `season_standings`，写 `champion` / `top10` 成就
3. `/seasons` 页面读 `season_standings`，展示历届冠军与最终榜单
4. 赛季限定装饰：`cosmetic_items` 加 `season_id`，赛季结束后不可购买
5. **不做软重置**（ELO 不归零）—— 除非你明确要

### 子任务

- [ ] 9-0 **你选 A 还是 B**
- [ ] 9-1 `season_standings` 表
- [ ] 9-2 结算逻辑（冻结快照）
- [ ] 9-3 `/seasons` 列表页 + 详情页
- [ ] 9-4 赛季限定商品
- [ ] 9-5 测试库完整跑一次开赛→结算
- [ ] 9-6 截图验收

**预计**：3 天（A 方案）

---

## 阶段 10 · HPA ELITE

**依赖**：阶段 1、2、9（需要赛季数据才能算"当前赛季表现"）

### 怎么做

1. `eliteStatus(userId)`：ELO ≥ 1500 + 本季有效场次 ≥ 20 + 无未复核 `behavior_flags`
2. `Current Elite` 与 `Hall of Fame` 两个状态分开存
3. `/elite` 页面：当前精英选手墙
4. 人物卡先做**纯数据版**（ELO/排名/胜率/MVP/标语），海报生成放到后面
5. 玩家可填：标语、社交链接

### 明确不做（除非你另行决定）

- 上传真人照片（隐私 + 审核成本）
- AI 生成电竞海报（要你确认用哪个服务、谁付费）

### 子任务

- [ ] 10-1 资格判定逻辑
- [ ] 10-2 精英标志与状态存储
- [ ] 10-3 `/elite` 页面
- [ ] 10-4 人物卡（纯数据）
- [ ] 10-5 标语/社交链接编辑
- [ ] 10-6 截图验收

**预计**：4 天

---

## 阶段 11 · Hall of Fame

**依赖**：阶段 9

### 怎么做

1. 数据全在：`peak_elo` / `best_streak` / `achievements` / `season_standings`
2. 条目：历届冠军、历史最高 ELO、最长连胜、MVP 纪录、历史顶尖选手
3. 独立视觉主题（金 + 深色，纪念馆感，按你蓝图里的描述）
4. 退役/长期不活跃选手保留在榜上（标记"已退役"，不移除）

### 子任务

- [ ] 11-1 名人堂聚合查询
- [ ] 11-2 `/hall-of-fame` 页面
- [ ] 11-3 独立视觉主题
- [ ] 11-4 退役标记
- [ ] 11-5 截图验收

**预计**：2 天

---

## 阶段 12 · 新玩家留存

**依赖**：阶段 5、6、9

### 怎么做

1. 新手引导：注册后 3 步（绑定游戏账号 → 交第一场 → 看自己的分数）
2. 低门槛成就：第一场、首胜、首次定级、第一个月
3. 新手低价装饰：90 币档已有，加"新手专属"标签和折扣
4. 进步曲线：复用阶段 2 的生涯页

### 子任务

- [ ] 12-1 新手引导流程
- [ ] 12-2 4 个低门槛成就
- [ ] 12-3 新手专属装饰标签
- [ ] 12-4 截图验收

**预计**：3 天

---

## 一直在做（不占独立阶段）

- [x] 每次提交跑 `test-scoring` + `test-shop`（+ 将来的 `test-career`）
- [x] 每次提交跑 `npm run build`，必须通过才 push
- [x] 每个 UI 阶段做真实浏览器截图验收，不靠猜
- [x] 每完成一项就更新本文件的勾选

---

## 需要你做的事（我永远不碰）

依据 `docs/DIVISION.md`：

- [ ] 云端迁移 + 数据库备份 + 监控（P0）
- [ ] `desktop-client/default-server.txt` 的域名已死（实测 000），打出来的壳会连不上
- [ ] API 限流（`grep helmet|rateLimit` = 0 处）
- [ ] `docs/DISTRIBUTION.md` 的下载章节已过时（`CLIENT_FILE` 常量在 main 上已不存在）
- [ ] 版本号与发布（我从不碰 `package.json` 的 version）

---

## 三件事我不做，除非你明确要求

1. **短视频系统** —— 你自己写了"不建议现在开发"
2. **客户端修改 / 注入 / 专属匹配池** —— 蓝图第 14 条：需要官方书面授权
3. **用 AI 自动处罚玩家** —— 蓝图："严重处罚最好保留人工复核和申诉机制"

---

## 变更记录

| 日期 | 变更 |
|---|---|
| 2026-11-27 | 建立本文件；阶段 1 完成并验证 |
| 2026-11-27 | 阶段 2 完成并截图验收（四种状态）；顺手修头像框圆角；新增 `docs/DECORATION.md` 记录设计反馈 |
| 2026-11-28 | 阶段 3 完成：比赛档案接上 tourney、单场页重写、NAV 加入口；`docs/VISION.md` 增加"Faceit 定位"一节 |
