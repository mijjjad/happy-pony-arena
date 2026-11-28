# 交接文档 · 2026-11-28

> **给下一个对话的第一个 AI。**
> 这份文档只写「能验证的事实」和「明确判断」。
> 不写猜测，不写愿望。每条结论都附一行你能跑的命令。
>
> 上一个对话犯了三个错，写在 §9，**请先读那一节**，它比功能列表重要。

---

## 1. 一句话：这个仓库是什么

一个围绕 **Pixel Gun 3D** 玩家建立的竞技记录平台。

**核心链路（真实可用）**：
玩家 Windows 桌面客户端读游戏注册表 → 上传本人战绩 → 服务端判定是否为官方锦标赛 → 计算独立于官方的 ELO → 排行榜 / 个人主页 / 徽章 / 分享卡 / 论坛。

**它不是一个网站。** 桌面客户端是一个 Electron 壳，加载远程站点，并通过 `read-registry.ps1` 读取本机注册表。安装包里**不带服务端**，所以它必须连远程。

```bash
# 验证：安装包只含这几个文件
node -e "console.log(require('./desktop-client/package.json').build.files)"
```

---

## 2. 技术栈与启动

| 项 | 值 |
|---|---|
| 后端 | Node 22 + Express + better-sqlite3（同步 API） |
| 前端 | React 19 + Vite + TypeScript，无 UI 框架，自写 CSS |
| 桌面 | Electron 45，NSIS 安装包 |
| 数据库 | 单文件 SQLite，默认 `server/data/pg3d.db` |

```bash
npm install
npm run build          # = tsc --noEmit && vite build → client/dist
npm start              # 生产模式，读 client/dist
npm run dev            # 前后端同跑（concurrently）

# 用独立库起一个测试实例（强烈建议，别碰 server/data/pg3d.db）
DB_PATH=/tmp/x.db PORT=27500 node server/index.js
```

**改了 `client/` 只需重新 build；改了 `server/` 必须重启进程。**

---

## 3. 现在到底能做什么

### 3.1 页面（20 条路由，全部可达）

```bash
grep -n 'path=' client/src/App.tsx
```

| 路径 | 内容 | 备注 |
|---|---|---|
| `/` | 落地页 | |
| `/arena` | 竞技中心 · **一键上交** | 产品的命根子 |
| `/login` `/register` | 登录注册 | |
| `/ladder` | 排行榜 · **8 种排序** | 5 种带最低 10 场门槛 |
| `/seasons` `/seasons/:id` | 赛季列表/详情 | **赛季本身没实现**，见 §6 |
| `/matches` `/matches/:id` | 比赛档案 + 单场详情 | |
| `/players/:username` | 玩家主页（ELO 曲线 / 徽章墙 / 生涯账本 / 赛季成绩 / 装饰） | 产品主体 |
| `/rules` | 计分规则说明 | |
| `/client` | 客户端下载页 | 读 `/api/client/release` 扫目录 |
| `/shop` | 小马商店（装饰，纯外观） | |
| `/forum` `/forum/:id` `/forum/blocks` | 论坛 / 帖子 / 屏蔽管理 | |
| `/admin` | 管理台（审核比赛、论坛治理） | 需 `admin` 或 `dev` |
| `/dev` | 开发者控制台（建号、改角色、改密码、发币、解绑设备） | 仅 `dev` |

### 3.2 ELO 系统

- 定级赛 5 场，初始上限约 1500
- 7 个段位：Bronze → Silver → Gold → Platinum → Diamond → Master → Legend（1800+）
- 胜负是锚点，击杀/得分是修正；**零击杀的高段胜利会掉分**（这是刻意的）
- 完整公式：`docs/SCORING.md`；权威实现：`server/scoring.js`

```bash
node scripts/test-scoring.mjs      # 17 条
node scripts/test-seasons.mjs      # 68 条
node scripts/test-security.mjs     # 31 条
node scripts/test-moderation.mjs   # 37 条
node scripts/test-assets.mjs       # 76 条
```

### 3.3 反作弊现状（重要）

`server/tourney.js` 的检测规则在**服务端**，但**数据来源是客户端提交的 JSON**。

> **`docs/AUDIT-2026-11.md` §2.1 记录的漏洞至今未修**：
> 注册一个新号，直接 POST `/api/tourney/ingest` 伪造 5 场，一分钟登顶。
>
> 三条可走的路（A 荣誉制 / B 交叉验证 / C 客户端签名）在审计文档里，
> **需要负责人选。** 在这一条解决前，不要对玩家承诺「排行榜是公平的」。

```bash
sed -n '40,72p' docs/AUDIT-2026-11.md
```

### 3.4 账号与角色

三档，严格递进：`player < admin < dev`

| 角色 | 能做什么 |
|---|---|
| `player` | 一切玩家功能 |
| `admin` | + 审核比赛、开关赛季、封禁、论坛治理（`/admin`） |
| `dev` | + 建号、改角色、改任何人的密码、发币、解绑设备（`/dev`） |

**管理员访问 `/api/dev/*` 一律 403。** 这是有意设计：运营人员不需要能重置负责人的密码。

**设备绑定**（只对 `dev` 生效）：
- 首次带指纹登录自动绑定，之后换设备 403 `device-mismatch`
- 解绑 = 开放：解绑后第一个用密码登录的设备占住它
- 指纹只看「哪台机器」：语言 / 核数 / deviceMemory / 屏幕 / 时区。**不含 UA，不含 Canvas**（原因见 §9）

```bash
node scripts/claim-device.js --create --user SomeDev    # 建号，打印一次性密码
node scripts/claim-device.js --release --user SomeDev   # 解绑
node scripts/reset-password.js --user X --pass Y        # 不绑设备的逃生口
node scripts/test-dev.mjs                               # 62 条
```

### 3.5 论坛

8 个板块：`general / weapons / competitive / creative / fun / announcements / events / feedback`
（`announcements` 只有 staff 能发。）

支持：发帖 / 回复 / 编辑 / 删除 / 举报 / 屏蔽 / 置顶 / 锁定 / 审核台。
反滥用只有频率限制：**10 分钟 3 帖、回复另有上限**。

```bash
node scripts/test-forum.mjs    # 108 条
```

**历史包袱见 §9 第 1 条**：这里曾经有一条「新账号 24 小时只能在 feedback 发帖」的规则，是上一个 AI 自己发明的，已删除。

### 3.6 装饰 / 小马币 / 商店

- 小马币来源：比赛表现 + 管理员/开发者发放
- 只能买**外观**：头像框、称号、主页背景、昵称光效、鼠标指针等
- **绝不影响 ELO 或战力**（这是硬原则）

```bash
node scripts/test-shop.mjs        # 需要 TEST_DB，40 条
node scripts/test-badges.mjs      # 46 条，7 枚徽章
node scripts/test-card.mjs        # 67 条，分享卡 SVG
```

---

## 4. 测试基线（全部实测通过）

**每个脚本都有自己的端口和库，不要共用。**

| 套件 | 条数 | 怎么跑 |
|---|---|---|
| scoring | 17 | `node scripts/test-scoring.mjs`（不需要服务） |
| seasons | 68 | `node scripts/test-seasons.mjs`（不需要服务，临时库） |
| security | 31 | `node scripts/test-security.mjs`（不需要服务，临时库） |
| moderation | 37 | `node scripts/test-moderation.mjs`（不需要服务，临时库） |
| assets | 76 | `node scripts/test-assets.mjs`（不需要服务，查 `public/images` 与裁切脚本） |
| tourney | 54 | `node scripts/test-tourney.mjs`（不需要服务） |
| tourney-api | 34 | 起实例 → `TEST_BASE=... node scripts/test-tourney-api.mjs` |
| matches | 22 | `TEST_BASE=<有装饰数据的实例>` |
| leaderboard | 50 | `TEST_BASE=...` |
| badges | 46 | `TEST_BASE=...` |
| career | 14 | `TEST_BASE=...` |
| shop | 40 | `TEST_BASE=... TEST_DB=<同一个库>` ← **漏了 TEST_DB 会跳过 24 条** |
| card | 67 | `TEST_BASE=...` |
| forum | 108 | 起实例 → `TEST_BASE=... TEST_DB=...` |
| dev | 62 | 起实例 → `TEST_BASE=...` |

**踩过的坑**（都写在 `docs/TRAPS.md` 里）：
- `test-matches` 在新库上会失败 2 条，因为它需要**已有装饰数据的实例**。用老库跑。
- better-sqlite3 读正在写的 WAL 库会**无限阻塞**。测试连接必须加 `busy_timeout`。
- `node --check` 只验语法，删/改 `import` 后必须跑 `npm run build`。

---

## 5. 数据库

16 张表，全部在进程启动时**幂等创建**，不需要手工迁移。

```bash
grep -rh "CREATE TABLE IF NOT EXISTS" server/schema*.js | sed 's/.*EXISTS //;s/ (.*//'
```

`users` / `tourney_ratings` / `tourney_matches` / `tourney_elo_history` / `tourney_sync_state` /
`user_game_accounts` / `cosmetic_items` / `cosmetic_owned` / `cosmetic_worn` / `coin_ledger` /
`career_snapshots` / `behavior_flags` / `client_tokens` / `forum_threads` / `forum_posts` / `forum_reports` / `forum_blocks`

**`server/data/` 在 `.gitignore` 里。** 克隆里是空的，**这是正确的**。
不要从空目录推断生产状态 —— 上一个对话就是这么犯错的（§9 第 3 条）。

---

## 6. 没做完的，以及为什么

### 阶段 8 · 武器数据库 —— 卡在数据

需要至少 10 把武器的「名称 + 类别」才能开工。仓库里一份数据都没有。
表结构、页面、评分、六个榜的设计都写好了：`docs/ROADMAP.md` 阶段 8。

### 阶段 9 · 赛季系统 —— 卡在决策

`tourney_ratings` **没有 `season_id`**。要做「赛季开始/结束 + 赛季 ELO + 冠军 + 快照」只有两条路：

- **A（推荐）**：快照已经有了（`career_snapshots`）。赛季 = 几个月的快照合集 + 一次结算。**不改表，风险 0。**
- **B**：给 `tourney_ratings` / `tourney_matches` 加 `season_id`，全体 ELO 重算。彻底，但**会改变所有人的分数**。

**没有人拍过板。** 这是所有「荣誉类」功能的前置条件。

### 阶段 10–12 · ELITE / Hall of Fame / 新手留存

全部**未开始**。设计思路在 `docs/VISION.md` 和 `docs/RETENTION.md`。

**注意**：阶段号有跳跃（7.5、7.6、13 是补做/新加项），进度行是 `75 / 108`，其中 108 是负责人原始清单的条目数。

```bash
sed -n '10,32p' docs/ROADMAP.md
```

---

## 7. 分工硬边界（`docs/DIVISION.md`）

**上一个对话不能碰的，下一个也不要碰**，除非负责人明确放行：

| 区域 | 原因 |
|---|---|
| `desktop-client/` 的构建逻辑 | 发布者负责打包和验证真实机器 |
| `server/downloads/` | 119MB 二进制，gitignore，发布者负责 |
| `package.json` 的 `version` | 发布时由发布者统一改 |
| `server/scoring.js` 的权重 | 数学已定，要改先写文档 |
| `server/tourney.js` 的检测规则 | 改错会静默吞掉真实比赛 |
| 对生产库跑迁移 | 永远先备份 |
| `client/src/i18n.tsx` 的 key 改名 | 会导致页面显示原始 key |

**允许**：`client/` 的 UI、`server/` 新端点、`scripts/` 新测试。

---

## 8. 真实状况（比功能列表重要）

**有 75/108 的功能，但没有一个玩家。**

负责人自己的判断，原话：

> 「这就是一个竞技平台论坛，水平也差不多，没有任何特效，鼠标指针也没有改，
> 也没有独特的东西能留住新手，所以他们会觉得没必要跟着整个游戏一起挂。」

**这个判断是对的。** 完整论证在 `docs/RETENTION.md`，核心三句：

1. **官方已经在记奖杯了。** HPA 如果只是把奖杯再排一遍，永远没有存在理由。
   官方不给的是**那本账**：三个月前多少分、每局什么时候打的、爬上来走了哪条路。
2. **「挂着」的真正理由不是实时，是「不漏」。** 14 天一个赛季，打 30 局忘了点，
   那 30 局永远不在账上。这是数据丢失 —— 让人卸载最快的方式。
3. **先让一个人值得用 → 再让两个人值得比 → 再让一群人值得聚。**
   现在在第 0 步和第 1 步之间。跳过前两步做好友系统，等于在空房间里摆第二把椅子。

**下一个对话最该问负责人的问题**：
「假设这个平台只有你一个人用，你打完一局，能看到什么原版 PG3D 里看不到的东西？」

---

## 9. 上一个对话犯的三个错（**请务必先读**）

### 错 1：自己发明规则，然后把主人挡在门外

我加了「新账号 24 小时内只能在『建议反馈』发帖」，其余 7 个板块 `disabled`。
负责人在客户端里注册后打开论坛，**只能发反馈，点别的板块没反应**。

> 他当时以为是自己不会用。实际是一条我发明的、连他都不知道的规则。

**教训**：反滥用要拦**行为**（频率），不要拦**身份**（账号年龄）。
给十个人的社区设计反滥用机制，默认应该是不做。

### 错 2：做了没人能用的功能，还做了两遍

我花时间做了 HPA ELITE（1500 ELO + 25 场定级）。**当时全平台没有任何人打过 25 场。**
海报生成器写完推倒重来了一遍，第二版确实更好看 —— 但那是「把一个没人能打开的东西做好看」。

负责人的原话：**「我这个是零玩家哥，还没有进行推广呢。至少先慢慢把第一版完善再说呀。」**

**教训**：功能上线前先问「现在有谁能用」。答案是「没有人」就先别做。

### 错 3：从克隆的空目录推断生产状态

我在沙盒里给 `server/data/pg3d.db` 建了开发者账号，然后告诉负责人「账号建在生产库了」。
那只是克隆里的空库，**他的生产站上没有那个账号**，所以他登录失败，以为是 bug。

**又犯了一次**：他说「仓库里的开发者账号做成软件后登不上」，我第一反应是设备指纹问题（确实有 bug），
但他真正的意思是**账号根本不在他的库里**。

**教训**：`server/data/` 是 gitignored 的。任何关于「生产上有什么」的结论，必须让他跑命令确认，
否则写「未验证」。

### 还有一条沟通教训

负责人说「可以，你可以做」时，意思是**授权**，不是**指令**。
上一个对话把这个当成开工令，连续抢跑两次：

- 他说「你的灵感应该都看了」→ 我立刻重写了海报
- 他说「按你的想法做」→ 我立刻做了 ELITE

**他的原话**：「我对你下的所有命令，要么是认可，要么是让你继续做，从来没有一个是强制性的。」

**正确做法**：先复述他的意思、给出方案、问一句「要我先做哪个」，再动手。
他的反馈很短、很口语，但**总是指向真实问题**。先假设他描述的是**现象**，然后自己去查根因。

---

## 10. 文档索引

| 文件 | 内容 | 什么时候读 |
|---|---|---|
| `docs/VISION.md` | **负责人写的完整蓝图，逐字原文**。唯一愿景来源 | 任何功能讨论之前 |
| `docs/HANDOFF-OWNER-2026-11-28.md` | **负责人本人的交接说明全文**（比 VISION 晚一天，含协作方式与最痛的三件事） | 动手之前，和 DIVISION 一起读 |
| `docs/RETENTION.md` | 为什么下载这个平台不亏 / 留存策略 | 规划任何新功能之前 |
| `docs/ROADMAP.md` | 12 个阶段的任务、决定、验证记录、进度 | 想知道「做到哪了」 |
| `docs/ARCHITECTURE.md` | 模块表、接口表、设备绑定、表结构 | 改代码之前 |
| `docs/DIVISION.md` | 分工边界 | **动手之前必读** |
| `docs/AUDIT-2026-11.md` | 上线前的安全审计，含未修复的伪造漏洞 | 上线之前 |
| `docs/TRAPS.md` | 踩过的坑 | 写测试之前 |
| `docs/SCORING.md` | 计分公式全文 | 碰 ELO 之前 |
| `docs/FORUM.md` | 论坛可见性矩阵、权限矩阵 | 碰论坛之前 |
| `docs/DEVELOPER.md` | 三档角色、设备绑定、接口 | 碰账号之前 |
| `docs/DECORATION.md` | 装饰系统的设计约束 | 碰商店之前 |
| `docs/ART.md` | 像素素材的目录、画风、断图规则、动效约束 | 加图或改视觉之前 |
| `docs/DISTRIBUTION.md` | 发布流程、安装包状态 | 发布之前 |
| `docs/MODERATION.md` | 自动过滤与异常扫描的全部规则、阈值、做不到的事 | 改规则之前 |

---

## 11. 下一个对话的起手式

```bash
git checkout main && git pull
npm install
npm run build                       # 必须绿

DB_PATH=/tmp/check.db PORT=27500 node server/index.js &
curl -s localhost:27500/api/health  # {"ok":true}

for t in scoring tourney; do node scripts/test-$t.mjs | tail -1; done
```

然后：

1. **读 `docs/VISION.md`**（负责人的原话，不是摘要）和 `docs/RETENTION.md`
2. **读 §9 那三个错**
3. **问负责人一个问题**：「现在最想先修哪个 / 最想先做哪个？」
4. **不要抢跑。** 他没有硬性要求，但他会明确说「做」。

---

## 12. 一句话结论

**代码质量是可以的**（11 套测试，600+ 条断言，全绿）。
**问题不在代码，在「没有玩家」和「下载理由不够」。**
下一个对话最该做的不是加功能，是**帮负责人想清楚：一个人用这个平台，为什么值得。**
