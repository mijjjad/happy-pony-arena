# HPA 创作手册 · Creator Guide

> **这是导师文档，不是产品文档。** 产品事实看 `README.md` / `docs/ARCHITECTURE.md` / `docs/SCORING.md`，那些以代码为准；
> 这份文档只讲一件事：**怎么把 HPA 作者做成一个能起量的 YouTube 频道。**
>
> **逐段剪法在 `EDITING.md`**（开头 12 秒怎么剪、每一段怎么剪、什么时候插什么、插哪个音效、英文配音贴在哪）。
> **社区与风格依据在 `RESEARCH.md`**（P3D 社区在聊什么、头部博主在做什么、2026 剪辑风向、你的风格确认）。
> **音效试听/下载站**是独立工具（`node serve.mjs` → 端口 27400），不属于 HPA 平台：**80 条正版 meme 采样 + 50 条合成工具音 + 19 条口播配音**，
> 可单个下载、可一键打包 ZIP（内含 `ATTRIBUTION.txt`，每条正版采样都写了来源仓库与授权）。
> **梗层用正版采样**（vine boom、six seven、emotional damage、FAHHH、roblox oof、村民嗯、metal pipe、sad trombone、airhorn、丧钟、among us 揭晓、womp womp、整个意大利 brainrot 家族）——
> 观众听过才叫梗，代码合成出来的只是一个没人认识的声音。**合成层只当标点用**（whoosh、ding、pop、heartbeat、timer-beep），
> 标点本来就不需要出处，所以它零依赖、版权干净、不会被 Content ID 命中。
> 素材抓取：`bash fetch-sources.sh && node curate.mjs`；合成：`node generate-sfx.mjs`。**音乐类 meme 一律不收录**（Content ID 抓旋律不抓音效）。

---

## 0. 我们怎么配合

| 你给我 | 我还你 | 形式 |
|---|---|---|
| 一句英文想表达的意思（中文或英文都行） | 三档配音：**慢速跟读 / 正常语速 / Speed 式情绪版** | mp3，进音效站 `sfx/voice/` 或直接发你 |
| 一段你录好的解说（音频或文字稿） | 逐句挑刺：重音位置、连读、句式、情绪曲线 | 批注文档 |
| 一条剪好的视频（链接或时间轴截图） | 按第 11 节 checklist 打分，只指出**一个**最该改的地方 | 评分表 |
| "今天想拍什么" | 选题 + 标题 + 缩略图 + 前 15 秒脚本 | 一页拍摄单 |
| 数据（CTR / 留存 / 时长占比） | 归因 + 下一条的具体调整 | 复盘 |

我的三条纪律：

1. **不擅自改你的产品代码。** 我只在你点头的地方动，而且尽量新增文件、不重构。
2. **不替你做审美决定。** 我给"为什么"和"两个选项 + 各自的代价"，你拍板。
3. **每次只让你改一件事。** 同时改五件事 = 下次不知道哪件事起了作用。

---

## 1. 定位：你手里有一件别人没有的武器

PG3D 主播很多，打得比你好的人也有。你的差异化不是技术，是**数据 + 心态直播**：

- 别人只能说"我感觉我变强了"，你能说 **"我从 1420 打到 1583，这是 47 场的曲线，每一场都有 before/after 审计。"**
- 别人只能说"这局好气"，你能说 **"我连输四场，这是那四场里我说的每一句话。"**

频道一句话定位（英文，可直接放频道简介第一行）：

> **I grind Pixel Gun 3D official Tournaments — and an independent rating system keeps me honest about whether I'm actually getting better.**

三种格式，三种任务：

| 格式 | 长度 | 频率 | 任务 |
|---|---|---|---|
| A · 冲榜实况 | 8–12 min | 每周 2 | 主力，攒观看时长 |
| B · 边打边聊（播客式） | 15–25 min | 每周 1 | 建立人格，让人订阅"你"而不是"游戏" |
| C · Shorts | 30–50 s | 每周 3 | 引流，测试哪种瞬间最抓人 |

**人格定位：不是教学号，是心态号。** 愿意在镜头前承认"我上头了"的人很少，这才是 Speed 那类创作者真正的吸引力来源——
不是梗多，是**情绪真实且不可预测**。梗是放大器，不是内容。

---

## 2. 8–12 分钟实况：分段结构

录 40 分钟素材 → 出 9 分钟成片。**剪掉 75% 是正常的**，剪掉 50% 通常意味着这条视频是流水账。

| 时间码 | 段落 | 长度 | 这一段的任务 | 允许的变化密度 |
|---|---|---|---|---|
| 0:00–0:15 | 冷开场 | 15 s | 把**全片最好的 8 秒**放在这里，不自我介绍、不 "hey guys" | 一个 impact-hit，不要旁白 |
| 0:15–0:45 | 赌注 | 30 s | 说清"输了会怎样"。没有赌注的实况 = 流水账 | 纯人声，零音效 |
| 0:45–1:15 | 配装 | 30 s | 快、一个笑点、一个知识点 | 1 个 ding，1 个 pop |
| 1:15–7:30 | 正赛（最多 3 场） | 6 min | 每场剪成 mini-arc：**想要 → 障碍 → 转折 → 结果**，每拍 20–40 s | 每场 1–2 个响点 |
| 7:30–9:00 | 高潮 | 90 s | 全片**只允许一个**最大声的瞬间 | heartbeat → 硬切 → airhorn/cheer |
| 9:00–10:00 | 数字段（HPA 出现处） | 15–60 s | 平台唯一一次露面，见下方模板 | 只有信息类音效，很小声 |
| 10:00–10:30 | 结尾 + 下集钩子 | 30 s | 先说下集是什么，再说 bye | 一个 whoosh |

### 2.1 赌注段（最容易被跳过、但决定留存的一段）

模板（英文，可直接改成你的数字）：

> "I'm at 1523. Two wins and I hit Diamond. If I drop this one I'm back under 1500, and the whole weekend was for nothing. So — no pressure."

要点：**具体数字 + 明确的失败后果 + 一句自嘲收尾**。自嘲那句是关键，它让赌注听起来像人格，不像剧本。

### 2.2 高潮段的处理

- 高潮前 4–8 秒铺 heartbeat，游戏音量压 −6 dB，人声也略压。
- **在第一枪响的那一帧把 heartbeat 硬切掉**（不是淡出）。突然的安静是免费的张力。
- 爆发时 airhorn 或 crowd cheer **二选一**，cheer 垫在下面（45%），你的人声永远在最上层。
- 两场都很精彩？**把它们分给两条视频。** 一条视频里两个高潮 = 零个高潮。

### 2.3 数字段：平台"一笔带过"的精确做法

固定格式，15–20 秒，**永不解释平台是什么、怎么下载、为什么可信**：

> "Before: 1523. After: 1547. Plus 24 — and honestly that's generous, I went 12 and 9."
> （画面：排行榜行 / 对局详情的 before-after，配一个很小的 ding）

为什么有效：观众看到**数字真的动了**，比你介绍十句"这是一个第三方评分平台"更有说服力。
其余的曝光放在：视频描述第 2 行、置顶评论、片尾 3 秒的字幕条。三处加起来 ≤ 25 秒，硬广感为零。

### 2.4 节奏的底层规则

**每 20–30 秒必须发生一次"变化"，但变化 ≠ 音效。** 变化有四种，轮换着用：

1. 情绪变化（从平静到炸 / 从炸到冷）
2. 画面变化（切镜头、放大、切回放、切 facecam 特写）
3. 信息变化（一个新事实、一个数字、一个"我为什么这么打"）
4. 笑点变化（一个梗、一次自嘲）

如果你连续 40 秒只靠音效制造"变化"，观众会疲劳——这就是"无脑堆料"的技术定义。

---

### 2.5 前提声明：说一次，作为实验约束，不是道歉（2026-11-28 补）

> 背景：作者自认技术不算好（单用武器、不切枪），想在剪辑里向观众说明。
> 判定：**说明是对的，但只能一次，且必须做成"前提"而不是"道歉"。**

- **为什么对**：本圈子嘲讽的第一靶子是"嘴与操作不符"（talks big, dies in a 1v1）。
  **预发布约束 + 真实数据 = 没收嘲讽的弹药。** 你想说明的冲动，和"公开所有比分"是同一个冲动，是对的。
- **为什么只能一次**：道歉是重复的，前提是一次的。每条视频都道歉 = 训练观众把你当弱者；
  第一条说一次"这是实验约束" = 之后每一个数字都自动变成实验的证据。
- **位置**：赌注段（0:12–0:45）内占 10–15 秒，**全片唯一一次**。
- **画面**：你的真实 K/D 或本场比分上屏 ≥1.5 秒，橙色。
- **中文**（2026-11-28 合并 origin 版，12–18 秒）：
  「先说清楚两件事。我在中国玩这个游戏，延迟和你们有些人不一样。第二，我不切枪，一把枪打到底——
  所以我的数据不漂亮，但全是真的。这个频道就是把这个过程公开。EP1，开始。」
- **origin 披露规则**：披露，但作为**一句事实**，且尽量选**和玩法有关**的事实
  （ ping / 延迟 / 时区 ）。出身变成玩法约束 = 多一层甲 + 多一张收据，还 preempt 了"你 ping 多少"的钓鱼。
- **"希望大家包容 / 不要那么强势" 永远不上嘴。** 请求包容 = 预告自己会被攻击 = 邀请攻击。
  包容是用收据**换**的，不是求来的。"虚心地讲一次"= 上面这一次前提声明，一次到位；
  虚心靠"承认数据不漂亮"表达，不靠"希望大家包容"表达。前者是收据，后者是示弱。
- **英文配音**：`public/lessons/02-premise-{clear,normal}.mp3`
  （"I don't spam-switch. One gun per fight. That's the whole channel. Can a single-weapon player climb on real numbers? Every score is on screen. Judge me by those."）
- **之后永不重提。** 数据替你说。

#### 录制时的自我怀疑（它会毁坏素材，先破这个）

「一录视频就不信自己的技术」是一个自我实现的预言：不信 → 犹豫 → 不接该接的交火 → 素材变差 → 更不信。破法不是建立自信，是**把判断从录制的当下挪走**：

1. **录的时候不判。** 一次录 4–5 把，默认前 1–2 把是热身废片。压力摊薄到"只要有一把能看"。
2. **判的时候用表，不用感觉。** 选段表里「有没有数字」那一列就是法官。感觉说你菜，数据说 12/9，那这把就是 12/9。
3. **每次录制前只写一个允许评判的东西**（例："有角度时我接了吗"），选段时只看这一条，其余不判。
4. **「单用武器」不是技术差，是难度设定。** 社区语料把玩家分成 casuals 与 spammers，且"被 spammers 碾"是最大怨念之一；你站在 casual 侧。自愿戴镣铐 = challenge run 格式，**镣铐让每一次击杀的叙事价值变高**。见 `RESEARCH.md` §7.6。

---

### 2.6 平台露出的唯一模板：口播 ≤15 秒，其余全是文字（2026-11-28 补）

> 背景：作者第一条视频即兴了一段完整平台介绍独白（含商店/小马币/赛季榜/下载福利），
> 并问"开场用英文会不会匹配池更好"。
> 判定：① 匹配池由**元数据语言 + 多语言音轨 + CC** 决定，不由开场口播语言决定（§7.5 B）；
> ② 整段独白不进开头（§3.4）；③ 独白拆成"口播 3 句 + 文字模板"两部分，一句不浪费。

**口播（数字段 10:30–11:15 内，≤15 秒，全片唯一一次）：**

> Every score here lives on a second ladder.
> It reads my own match history — real rating, real audit.
> **To be clear: it's fan-made, not official, and it never touches the game.**
> Link's in the pinned comment. It's free. That's the whole ad.
>
> 中文：「…真段位、真审计。**说清楚：它是玩家自办的，跟官方没关系，也不碰游戏。**链接在置顶评论，免费。广告就这么多。」

**免责句必须排在链接句之前**（2026-11-28 依 LIGHTMAP Fan Content Policy 校准）：听到链接就点走的人，永远听不到后面的免责。
免责句**中文口播 + 英文字幕**，不增加英文口播负担。整段平台露出期间左下角常驻小字：「玩家自办 · 与官方无关」/ `Fan-made · Not affiliated`。

配音：`public/lessons/03-platform-{clear,normal}.mp3`。整段独白的学习文本配音：`03-monologue-clear.mp3`。

**文字模板（承载商店/小马币/赛季榜/福利等全部细节）：**

- **置顶评论**（发布后立刻发，带一个具体问题）：
  > The platform in this video: a second, read-only ladder for Pixel Gun 3D — like FACEIT but for PG3D. It reads YOUR OWN match history and settles a real ELO; trophies stay trophies. New players get 2 shield cards, 2 boost cards and a purple frame. All of today's scores are on my profile.
  > Question for you: what's the worst hacker you've ever queued into? Mine's at 0:03.
    > *Fan-run and free. Not affiliated with, endorsed by, or sponsored by LIGHTMAP / Pixel Gun 3D. Read-only: it never modifies the game, never reads memory, never captures packets.*
  > （中文版同发：平台=PG3D 的第二条只读天梯，读你自己的对战记录、结算真实 ELO，奖杯仍是奖杯。新玩家领 2 张保分卡 + 2 张上分卡 + 紫色头像框。今天所有比分在我主页。玩家自办、免费、与官方无关，只读不改游戏。问题：你排到过最离谱的外挂是什么样？我这条 0:03 就是。）
- **简介第二行**：`Second ladder for PG3D — read-only, real ELO. New players: 2 shield cards + 2 boost cards + purple frame. [link]`
- **下载链接指向 GitHub 的 release 页面，不指向原始安装包。**（作者确认现状为"点链接自动下载"。）
  对怀疑型观众，"自动下载的 exe"读作 adware，而本圈子本来就在怀疑作弊工具（§6 话术 C）。
  **给观众控制权**：链接 → release 页（版本号 + 更新说明），让他自己点下载。
  信任来自"你可以先读再决定"，不来自"我替你点了"。
- **置顶评论加一句只读信任行**：
  `Read-only: it never injects, never captures packets, never writes to the game. You can read every release note before you download.`
  （只读：不注入、不抓包、不写游戏。下载前每条 release note 都读得到。）
- **片尾卡 ≤3 秒**：平台 logo + 一句话 + 链接二维码/短链（这里才可以放频道动画 sting）

**FACEIT 类比**：作者原话"类似于 Fizit"应为 **FACEIT**。"like FACEIT but for PG3D" 对 FPS 玩家零解释成本，
优先于 §6 话术 A 的第一句使用（待作者确认类比是否准确）。

---

## 3. 播客式"边打边聊"：怎么剪才不像流水账

流水账的原因只有一个：**你按时间剪。** 解法是按话题剪。

### 3.1 流程

1. 录 30–45 分钟（一整块，不要停）。
2. 回放，只标记 **5 个话题**（不是 5 个精彩瞬间，是 5 个"你在讲什么"）。
3. 每个话题做成一块 2–4 分钟，**块内允许打乱时间顺序**：把最有观点的那句提到块首当钩子。
4. 块与块之间：1.5 秒字卡 + whoosh + 一句章节名。观众需要知道"我在听一个节目"，而不是"有个人在打游戏"。

### 3.2 三段式聊法（每一块内部）

**观点 → 证据 → 反问。**

> 观点："Mobile shooters get hate they don't deserve."
> 证据（此时游戏里正好发生一件事）："Like right now — this guy has to track me through a 6-inch screen with his thumb. That's harder than a mouse."
> 反问："Would you hit that shot on a phone? Genuinely. Comments."

反问是评论区的钩子，而评论数是 YouTube 最看重的互动信号之一。

### 3.3 节目感的来源：callback

每 3–5 分钟回收一次前面说过的东西。第一块里你说"我这次不带狙"，第四块你死了，就可以说：
> "And this — THIS is why I said no sniper at the start."

callback 是"这是一个节目"和"这是一段录像"之间唯一的区别。

### 3.4 死亡时间（dead air）

游戏里 5 秒以上没事情发生 → 三选一：

- 讲一个观点（提前准备好的 bullet，不是即兴）
- 切 facecam 特写（画面变化本身就是节奏）
- **直接剪掉**（最常见的正确答案）

### 3.5 转场技巧

- **J-cut**：下一块的声音先进来 0.5 秒，画面后切。观众感觉不到接缝。
- **L-cut**：画面先切走，你的上一句话还在响。用来"甩掉"一个说得太长的观点。
- 硬切 + whoosh 留给章节边界，块内不要用。

### 3.6 边打边聊的混音难点

游戏声会盖住你说话。三步解决：

1. 录制时就分轨（OBS 三轨，见第 8 节）——这是唯一不可事后补救的一步。
2. 后期给游戏轨做 **auto-ducking**：人声出现时游戏 −6 dB，人声停下 0.4 秒后恢复（Premiere 的 Essential Sound → Ducking，或 DaVinci 的 sidechain）。
3. 你的声音永远不做 ducking。人声是唯一不许被压的轨。

### 3.7 录制时留标记

说到好东西就**拍一下桌子**（波形上一个尖峰，后期一眼看到），或者按 F10 分段。
不要指望"我待会儿记得在哪里"。你不记得。

---

## 4. 英语解说进阶（不是话术，是发声与节奏）

### 4.1 重音计时：中文母语者的第一号问题

中文是**音节计时**（每个字长度差不多）；英语是**重音计时**（重音之间的时间差不多长）。
后果：说英语时你会不自觉地把每个词都说得一样长、一样清楚 → 听起来像念稿、像机器。

练习：

```
原句：  I am not pushing yet because he is reloading.
解说：  I'm not PUSHing yet — he's reLOADing.
```

规则：**一句话只允许 2–3 个重音词，其余全部弱读、连读、吃掉。** 重音词是内容词（动词、名词、否定词），
虚词（am / the / because / at / of）永远弱读成 /əm/ /ðə/ /kəz/ /ət/ /əv/。

### 4.2 情绪靠音高跨度，不靠音量

新手以为"激动 = 大声"。实际是**激动 = 音高跨度变大 + 语速变快 + 元音拉长**。

练习（同一句话，录三遍，回放对比）：

1. **平**：报数据。"So I'm at 1523."
2. **疑问**：不敢置信。"So I'm at 1523?"
3. **爆炸**：元音拉长 + 音高冲顶。"So I'm at FIFTEEN-TWENTY-THREE?!"

Speed 式解说的技术特征就是这个：**低语和破音之间的跨度极大**，而且切换没有过渡。

### 4.3 实况高频缩读（背下来，20 个）

| 写法 | 读法 | 用法 |
|---|---|---|
| going to / want to / got to | **gonna / wanna / gotta** | 永远用缩读，全称听起来像新闻播报 |
| let me / give me | **lemme / gimme** | "Lemme see the replay." |
| don't know / kind of / sort of | **dunno / kinda / sorta** | "I dunno what happened there." |
| out of / have to / ought to | **outta / hafta / oughta** | "I'm outta ammo." |
| what do you / what are you | **whaddaya / whadda** | "Whaddaya DOING?" |
| come on / what's up | **c'mon / 'sup** | c'mon 是最常用的填充反应 |
| no / yes / yeah / alright | **nah / yep / yeah / aight** | nah 比 no 更像口语 |
| no way / oh my god | **no-WAY / oh-my-GOD** | 两个词读成一个词，重音在后 |
| are you serious | **are-you-SERIOUS** | 连成一串，重音砸最后一个词 |
| literally / actually | **litrally / akshully** | t 几乎消失 |
| let's go | **let's GOOOO** | 元音可以拖 1 秒 |
| I'm done | **I'm DONE** | "我受不了了"，比 I'm finished 更口语 |

### 4.4 句式：短句、现在时、连词开头

| ❌ 别这么说 | ✅ 这么说 |
|---|---|
| "Because he was flanking from the left side, I decided to rotate." | "He's flanking left. I rotate." |
| "I think that this weapon is probably the best option in this situation." | "This gun. Best in the game right now." |
| "Unfortunately I was not able to secure the elimination." | "I missed. I missed everything." |
| "At this point in the match, the circle began to close." | "Circle's closing. Ten seconds." |
| "That is the reason why I prefer to play aggressively." | "That's why I push. Every time." |

规则：**and / but / so 可以开头；一句话不超过 8 个词；用现在时（"he's flanking" 不是 "he was flanking"）。**

### 4.5 情绪词库：三档，并且要控制升档频率

| 档 | 词 | 使用频率 |
|---|---|---|
| 轻 | nice · clean · ok ok ok · sure · alright · that's fine | 随时 |
| 中 | let's go · come on · no no no · oh! · wait wait wait · that's nasty · he's cooked | 每 30–60 秒一次 |
| 重 | ARE YOU SERIOUS · OH MY GOD · NO WAY · I'M DONE · BRO · ACTUALLY UNREAL · that's filthy · disgusting | **每条视频 2–4 次** |

重档用多了会通货膨胀：观众第一次听到 "OH MY GOD" 会紧张，第五次就静音了。

### 4.6 心态台词（12 条，可直接念，这是你的人格核心）

1. "I'm tilted. I know I'm tilted. One more match, and then I stop."
2. "That's on me. I rushed for no reason."
3. "Ok. Deep breath. Reset. We're not losing this one."
4. "I don't care about the trophy. I care about the process."
5. "That's three losses in a row and I'm still here. That's the whole thing."
6. "My hands are shaking. Good — that means it matters."
7. "If I lose this I drop under 1500. Let's not think about that."
8. "I'm not mad at him. I'm mad at me."
9. "Two weeks ago I would have quit right here."
10. "Let me say this out loud so I can't take it back: **I'm taking this match.**"
11. "I play worse when I'm trying to look good. So let's just play."
12. "That's the game. You don't get the win — you get the lesson."

用法：**说完之后留 1–2 秒安静**（第 5 节法则 5）。心态台词的力量来自停顿，不来自音量。

### 4.7 怎么听起来不像念稿

1. **不写逐字稿。** 写 bullet 卡，每条不超过 6 个词（"1523 → Diamond → 输了掉出 100"）。
2. **每段录两遍。** 第一遍找感觉（可以废），第二遍正式。第一遍往往比第三遍好，因为还没紧张。
3. **说错了不停机。** 保留 "wait — that's not what I meant"，然后重说。真实感就是这么来的。
4. **先结论后原因。** "This gun is broken. Here's why." 而不是 "Because of A and B, therefore..."

### 4.8 录音前的身体准备（60 秒）

- 口部热身：`red leather, yellow leather` × 5 / `unique New York` × 5 / 夸张地念 `mmm-bbb-ppp`
- 麦克风距离：**一拳**，稍微偏轴（避免喷麦）
- 每 20 分钟喝一口水（口水声 mouth clicks 是长录音的头号杀手）
- 录 5 秒纯静音（后期降噪的噪声样本，也是检查底噪的时刻）

### 4.9 我的跟读配音工作流（shadowing）

你给我一句想说的话 → 我生成三档：

| 档 | 用途 |
|---|---|
| 慢速（约 0.75×，逐词清楚） | 听清每个音、每个连读点 |
| 正常语速 | 建立正确的节奏模板 |
| 情绪版（Speed 式，音高跨度大） | 练"敢不敢炸" |

练习法（每天 10 分钟，**只练 5 句**，贪多无效）：

1. 跟读 3 遍（暂停后模仿）
2. **影子跟读**：不暂停，和音频同时说，落后半拍 → 这一步才真正改变你的节奏
3. 遮住文本，自己说一遍并录音
4. 和第 3 档对比，只找一个差异（重音位置 / 音高 / 语速），下次只改这一个

---

## 5. Meme 音效：时机、密度、混音

**试听/下载在音效站（端口 27400），逐帧点位表在 `EDITING.md` 第 6 节。** 这里是规则。

### 5.1 七条法则

1. **笑点必须能在静音后活下来。** 把音效轨单独静音听一遍：不好笑了，说明问题不是"少一个音效"，而是那一刻本身不好笑——剪掉它。
2. **你的反应在前，音效在后 100–300 ms。** 音效先到 = 你在告诉观众"这里该笑"，这是最廉价的手法。
3. **每 20 秒最多一个响点。** 12–15 分钟 = 最多 12 个。信息类（ding / pop / tick）和转场类（whoosh）不计入，但两个 pop 间隔 < 0.8 秒仍然听起来像失误。
4. **人声 > 游戏 > 音效 > 音乐。** 永远不要打破这个顺序。
5. **安静也是一种音效。** boom 之后、蟋蟀之后、心态台词之后：留 1–2 秒什么都没有。
6. **重复 = 招牌或套路。** 同一个音效在一条视频里出现三次就成了套路。要么做成招牌（同样触发条件、同样声音、每条都有），要么删掉。
7. **不要往下踩。** 别人失误时不放蜂鸣/长号/叹息——除非你同一口气里也在嘲笑自己。刻薄的剪辑经不起时间。

### 5.2 混音电平表（以你的人声为 0 dB 基准）

| 轨 | 电平 | 备注 |
|---|---|---|
| 人声 | 0 dB（峰值 −6 ~ −3 dB） | 唯一不许被压的轨 |
| 游戏音 | −8 ~ −12 dB | 关键局再压 −6 dB |
| 响点音效（boom / horn / scratch / trombone） | −6 dB | 一个时刻只允许一个 |
| 人群（cheer / aww / gasp） | −9 ~ −12 dB | 永远垫在别的响点下面 |
| 信息音效（ding / blip / pop） | −18 dB | 荧光笔，不是烟花 |
| ui-tick | −24 dB | 应该"感觉到"，不该"听到" |
| 音乐 | −22 dB | **真关键局里完全静音** |

### 5.3 三个必放 / 三个绝不放

**必放：** 定格笑点（一记 vine boom，然后让安静待着）· 镜头前真赢下来的胜利（airhorn 或 cheer 二选一）· 你承认失误的那一刻（蜂鸣在承认之后）

**绝不放：** 20 秒内的第二个响点 · 你还在说话的时候 · 需要解释的梗

---

## 6. 三句话介绍平台（对外话术）

结构永远是：**① 身份（是什么/不是什么）→ ② 机制（怎么运作）→ ③ 边界（为什么可信）。**
第三句必须讲边界，因为陌生人的默认状态是怀疑。

### 版本 A · 对方完全不知道 Pixel Gun 3D

> 0. （优先版，对 FPS 玩家零解释成本）"Think of it as FACEIT, but for Pixel Gun 3D — except it never touches the game."
> 1. "Pixel Gun 3D runs official tournaments, and the game itself only keeps trophies."
> 2. "Happy Pony Arena is a second ladder — it reads your own match history off your PC and settles an independent ELO rating."
> 3. "It never touches the game: read-only, no mods, no separate matchmaking."

### 版本 B · 对方是 PG3D 玩家

> 1. "You keep playing the official Tournament in-game — nothing about how you play changes."
> 2. "After the match the client reads your own registry rows and settles a real ELO: five placement games, tier curves, and an audit trail on every single match."
> 3. "Trophies stay trophies. This is a second, independent ladder — they never convert."

### 版本 C · 对方在怀疑"这是不是外挂"

> 1. "It never talks to the game — no memory reading, no injection, no packet capture, no writes. Read-only registry."
> 2. "Every match is official matchmaking; there is no separate queue and no lobby on our side."
> 3. "Trophies and ELO never convert, and every rating change has a before/after breakdown you can open yourself."

**视频里的用法：一句都不用。** 视频里只说数字段那 15–20 秒（第 2.3 节）。这三段是给评论区、Discord、以及别人问你的时候用的。

---

## 7. 冷启动：前 10 条视频

**原则：前 10 条不做"平台介绍"，只做三件事——证明你会打、证明你有趣、证明你有独家数据。**
平台是这三件事的副产品，不是主题。

| # | 类型 | 选题 | 标题公式 | 缩略图 | 前 15 秒 |
|---|---|---|---|---|---|
| 1 | Short | 残血 1 HP 逃生 | `1 HP. No ammo. Watch.` | — | 0.5 秒内就是残血画面 |
| 2 | Short | 最烂的配装选择 | `worst loadout in Pixel Gun history` | — | 直接展示那把枪 + 你的表情 |
| 3 | 长 8–10min | **定级赛 5 场** | `5 matches to find my rating (Pixel Gun 3D)` | 脸 + "1500?" + 一个向上箭头 | 冷开场放定级最后一场的最好 8 秒 |
| 4 | Short | #3 的高潮切竖屏 | `he had NO idea I was there` | — | 直接高潮 |
| 5 | 长 8–12min | **连输四场 + 那四场的原声** | `I lost 4 in a row. Here's the audio.` | 脸（崩溃）+ "0-4" | 冷开场 = 你第四次输时喊的那句 |
| 6 | 长 10–12min | Diamond 冲刺，最后一个圈，无音乐 | `Diamond push, last circle, no music` | 脸 + "DIAMOND" + 倒计时 | 赌注段前置到 0:05 |
| 7 | 播客式 18min | 边打边聊：为什么手游射击被低估 | `playing while I defend mobile shooters` | 脸 + 手机 + 一个问号 | 观点先行："Mobile shooters get hate they don't deserve." |
| 8 | 长 9–11min | **47 场之后，我的分数到底怎么动的** | `47 matches later: what my rating actually did` | 曲线图 + 脸 + "+163" | 直接甩曲线，再讲怎么来的 |
| 9 | Short | #8 里最炸的一场 | `+31 in one match` | — | 数字跳动的那一帧开场 |
| 10 | 长 10–12min | Top 100 尝试 | `trying to hit top 100 (it went badly)` | 排行榜截图 + 你的名次圈红 | 冷开场 = 失败的那一下 |

### 7.1 标题公式

**具体数字 + 明确赌注 + 一点不完整感。**
`5 matches to find my rating` / `I lost 4 in a row` / `+31 in one match`。
避免全大写堆砌（`INSANE 1v5 CLUTCH!!!`）——在这个体量下它只会让人跳过。

### 7.2 缩略图公式

**一张脸 + 一个数字 + 一个箭头或红圈。总共不超过 3 个元素，文字 ≤ 4 个词。**
脸的情绪必须和标题的情绪一致（标题说输了，脸就不能在笑）。

### 7.3 发布节奏

**每周 2 长 + 1 短，连续 5 周**（正好覆盖上面 10 条）。不要一次全发——
算法需要看到"这个频道会稳定更新"，而你需要每条之间有一次修正机会。

### 7.4 前 10 条只看三个指标

| 指标 | 及格 | 好 | 它告诉你什么 |
|---|---|---|---|
| CTR（点击率） | > 4% | > 6% | 标题 + 缩略图行不行 |
| 前 30 秒留存 | > 65% | > 75% | 冷开场行不行 |
| 平均观看时长占比 | > 40% | > 50% | 结构和节奏行不行 |

**不要看订阅数。** 前 10 条的订阅数是噪声。

---

### 7.5 评论区的形状（你回复什么，它就长成什么）

评论区不是天气，是**你训练出来的**。前 10 条你回复的每一条评论都在教观众"在这里说什么有用"。

- **只回复两类**：① 玩法/数据问题（"这把用的什么配装？"）② 认真的心态共鸣（"我上周也连输 6 把"）。
  前者把你钉在"有收据的人"这个座位上，后者把评论区变成同病相怜的地方而不是斗兽场。
- **不回复**：长相评论（见 7.6）、钓鱼、"first"、纯表情。
- 每条视频发布后 72 小时内，**置顶一条带具体问题的评论**（7.3 的 routine），
  让最早的访客有地方可去——空评论区会自己长出最差的那类评论。
- 中英双语频道：英文评论和中文评论**都回**，各用各的语言。这同时给算法两个池的互动信号。

### 7.6 嘲讽协议（露脸频道的第一天就要设好）

> 背景：作者确认露脸，但担心长相被嘲讽（2026-11-28）。
> 事实核查：本圈子的嘲讽语料以"嘴与操作不符 / 演得太用力 / 双标 / 替氪金辩护"为主，
> 长相占比很小——这个圈子的货币是操作和数据。且 facecam 是邮票大的降采样，
> 绝大多数观众看到的是"一个戴眼镜的小孩在生气/在笑"，不是一张可逐项打分的脸。
> 但嘲讽**会发生**。所以这里给协议，不给安慰。

**上传之前（day 1，别等第一条评论来了再设——那时候你会手抖）：**

1. YouTube Studio → Settings → Community：把「可能不适当的评论」设为**待审核**。
2. Blocked words 列表先填好，中英两语都填：长相侮辱词、身材词、以及本圈子特有嘲讽词
   （copium / seethe / ratio / 菜 / 丑 / 以及你想到的任何会让你愣一下的词）。
   填进去的不是审查，是**把当天的情绪成本预付掉**。
3. 关掉「评论者链接默认展示」之类的引流入口（防 spam 顺便防钓鱼）。

**发生之后：**

4. **永不回复长相评论。** 回复 = 喂它 + 把它顶到上面。沉默是它唯一的死法。
5. 若某条嘲讽**又好笑又有点真**，可以 pin 一次并接住它（§5 的自嘲法则）。
   但只在你真的觉得好笑的时候；出于义务的自嘲才是 cringe。一次为限。
6. **记数。** 每条视频记三列：长相评论 n / 玩法评论 n / 提问 n。
   三个月后看比例——预判长相 < 5%。
   用你自己的法则治自己的恐惧：**数据是人格道具，也包括对你自己。**
7. 如果某一条真的刺到你了：**当天不处理任何评论。** 24 小时后再按 4–6 走。
   刺到你的那条评论和其余 99 条在操作上没有任何区别，区别只在你当天的状态。

**基数校准（2026-11-28，给以后害怕的你重读）：**
ADL 实测的骚扰集中在**对局实时语音**（CS2/Valorant 约 2/3 的局有骚扰，身份类约 1/3；
亚裔玩家约 25% 在对局中经历过身份骚扰）。那不是评论区。
评论区是异步的、你可审核的、且第一支视频大概率只有个位数评论——
**第一条最可能的结局是沉默，不是被骂。** 种族/长相评论若出现，形态是"一条"不是"一波"；
一波只发生在有流量的频道。为沉默做好心理准备，为一条评论准备好协议，就够了。

**最深的 一 条：** 露脸交出去的不是"脸的控制权"，是"第一印象的控制权"；换回来的是信任。
而你的座位本来就是"和观众一起被这游戏磨"——一张 visibly 普通的少年脸是座位的一部分，
磨成偶像脸反而毁掉它。

---

## 8. OBS 录制手册（为什么这么设 + 排错）

### 8.1 不可事后补救的四件事

1. **1080p60 + CQP 16–20（或 CRF 18–20）。** 你会在定格上放大 115–150%。低码率录像一放大就是马赛克，后期无解。
2. **MKV 录制 → 事后 remux 成 MP4。** 录到一半崩溃/断电，MP4 整个报废，MKV 能活。`文件 → 重封装录像`。
3. **三轨音频：1 = 混音、2 = 只有麦克风、3 = 只有游戏。** 没有分轨，你就永远不能在后期单独给人声降噪或做 ducking。
4. **Replay Buffer 开 120 秒，绑 F9。** 这是整个工作流里最省时间的一项：好操作之后按一下，最后两分钟就保住了，不用录四小时。

### 8.2 场景搭建（三个就够）

| 场景 | 内容 | 用途 |
|---|---|---|
| `Gameplay` | Game Capture 全屏 + 摄像头 22% 右下 + 参考线（字幕安全区） | 主力 |
| `Face only` | 摄像头满屏 | 播客段、强调一句话、心态台词 |
| `Replay` | Game Capture + 半透明边框 + "REPLAY" 角标 | 复盘、慢放笑点 |

摄像头别压住击杀提示和左上角比分——那里之后要放字幕和数据卡。
摄像头**关掉自动曝光和自动白平衡**，否则对枪时忽明忽暗，片段之间颜色对不上。

### 8.3 麦克风链路（顺序错了就白装）

```
噪声抑制(RNNoise) → 压缩器(3:1, threshold −18dB, attack 6ms, release 100ms) → 限制器(threshold −3dB)
```

- **先降噪再压缩**，否则压缩器把噪声一起抽上来（"pumping"）。
- 键盘声串进来才加**噪声门**（close threshold −38 dB 左右）。
- 目标电平：说话峰值 **−6 ~ −3 dB**，永不到 0。余量是给后期那记 airhorn 的。
- 监听设为**关闭**（戴耳机）。"监听并输出"会把人声重复录进素材。

### 8.4 每次录制前的 30 秒检查清单

- [ ] 麦克风电平：说一句最响的话，峰值在 −6 ~ −3 dB
- [ ] 三轨都勾上了（设置 → 输出 → 高级 → 录制音轨 1/2/3）
- [ ] Replay Buffer 是 ON，F9 能存
- [ ] 摄像头曝光/白平衡是手动
- [ ] 磁盘剩余 > 30 GB（1080p60 CQP18 大约 8–12 GB/小时）
- [ ] **拍一次手**（对拍手，音画错位时救命）

### 8.5 常见故障

| 症状 | 原因 | 解法 |
|---|---|---|
| 录制掉帧 / 卡顿 | 编码器抢不到 GPU | 以管理员运行 OBS；关掉 OBS 预览窗口；游戏限帧（144Hz 屏就限 120） |
| 音画不同步 | 麦克风延迟 | 高级音频属性 → 同步偏移，通常 +50 ~ +150 ms；先用拍手校准 |
| 声音忽大忽小 | 压缩器阈值太高 | threshold 降到 −18 dB，ratio 3:1 |
| 游戏声太小 | Windows 音量混合器 / 选错设备 | OBS 桌面音频设备指定为耳机；检查 Windows 应用音量 |
| 摄像头颜色每条不一样 | 自动白平衡 | 手动锁定色温（5200–5600K） |

---

### 8.6 露脸：判定、灯光、取景、镜像（2026-11-28 对实拍五帧的判定）

**判定：适合露脸。** 理由不是长相，是下面三条可验证的东西：

1. **反应读得出来。** 实测五帧里有四个不重复、一眼可认的情绪轮廓：说话中口型清晰 /
   手捂嘴（不敢置信）/ 食指抵下巴（在算）/ 手抱后脑（"我服了"）。facecam 缩到 22%
   时观众只看到邮票大的脸，邮票上能读出什么全看有没有这种轮廓级表情。
2. **你长得像你的观众。** PG3D 核心玩家 13–19 岁；少年脸 + 眼镜 + 耳机 + 电竞椅
   是这个圈子的视觉方言，读作"我们中的一个"。成年脸反而读作"我叔叔在做抖音"。
3. **眼镜不炸光。** 镜片有反光但没糊成白板。

**露脸买的是"情绪是真的"的证据，不是长相。** 所以灯光和取景才是这道题的变量。

#### 灯光（全频道性价比最高的一处修改）

实拍里脸比身后白墙**暗**、偏冷偏绿、侧脸落阴影 → 缩到叠加层会变成剪影，上面的好表情全废。

- **一个光源在你正前方、略高于眼睛**，暖中性色（配合 8.2 的 5200–5600K 手动白平衡）
- 关掉只从头顶打的那盏（它在眼窝和下巴投阴影）
- 不要靠窗侧光（半张脸消失）
- 验收标准：**你的脸要比你身后的墙亮**。拍一张静帧，眯眼看，脸还读得出来就过

#### 取景

- **头+肩**收紧。现在给了太多躯干和一侧空墙，叠加层里脸太小
- 脸放在叠加层的上三分之二，给下面的字幕/数据卡留位置
- 参考线开着（8.2），脸不要压住击杀提示和左上角比分

#### 镜像（你现在的录像是反的）

实拍五帧里《行尸走肉》海报的字全是**反的** → 摄像头录出来是水平翻转画面。

- 摄像头是**单独一路文件**：剪辑里对该层做一次水平翻转即可
- 脸**烧进游戏画面**：这一条无法只翻脸，从源头修（OBS/采集设置关镜像）；
  已录素材上海报反字在 22% 下没人读得出来，可放过
- 注意：翻正后你第一次看成品会觉得"怪"——你看惯的是镜子里的脸，**观众看到的才是真的你**

#### 手势纪律

- 抵下巴 ✅（在算、在想）
- 抱后脑 ✅（偶尔，"我服了"）
- **捂嘴 ❌ 不能成习惯**——解说频道的嘴是表演的一部分（反应 + 以后英文配音的口型对照）。
  情绪最高点把嘴关掉 = 把脸关掉

#### 怕全程露脸的坡道（不减分量的 A/B）

第一条视频**只在 5 个配音/反应点位 punch-in 露脸**（140% 推近、每次 3–5 秒），其余不露；
数据好第二条再放成常驻 22%。这不是妥协，是 A/B，且符合"每条只改一件事"的纪律。

---

## 9. 素材管理与导出规格

### 9.1 文件夹结构（每条视频一个）

```
2026-11-28_diamond-push/
├─ 01-raw/        OBS 原始 mkv（含 F9 的 replay）
├─ 02-selected/   选出来的片段（剪辑前的"选段"结果）
├─ 03-audio/      配音、音效、音乐
├─ 04-project/    工程文件
└─ 05-export/     成片 + 缩略图 + Shorts 竖屏版
```

命名：`YYYY-MM-DD_主题_场次.mkv`。三个月后你会感谢现在的自己。

### 9.2 剪辑第一步不是剪，是"选段"

把 40 分钟素材过一遍，**只标记 8–12 个候选瞬间**（F9 存的 replay 优先看）。
选完再决定这条视频讲哪**一个**。先决定讲什么，再动手剪——顺序反了就变成流水账。

### 9.3 导出规格

| 用途 | 规格 |
|---|---|
| 长视频 | 1920×1080 · 60 fps · H.264 High · **12–16 Mbps · 2-pass** · AAC 320 kbps |
| Shorts | 1080×1920 · 60 fps · 同码率 |
| 缩略图 | 1280×720 · JPG · < 2 MB |
| 音频响度 | 标准化到 **−14 LUFS**，真峰值 ≤ −1 dBTP |

导出前必做响度标准化。YouTube 会按 −14 LUFS 归一化，你不做，它会替你做，而且会顺手压掉你的动态。

---

## 10. 发布后的 72 小时

| 时间 | 做什么 |
|---|---|
| 0–1 h | **置顶评论**：一个具体的问题（"Would you have pushed there?"）——引导评论，评论是算法信号。**描述第 2 行**放平台链接（不是第 1 行，第 1 行给视频内容） |
| 24 h | 看**前 30 秒留存曲线**，找到掉得最狠的那一秒，记下来 → 下一条的开场别再犯同一个错 |
| 72 h | 把最好的一段**直接切**成 Shorts（不是重剪，是切）。长视频 → Shorts 是免费的第二次曝光 |
| 每 5 条 | 复盘一次：三个指标（CTR / 前 30 秒 / 时长占比）+ **一个**"下次要改的事"。只改一件 |

---

## 11. 一页速查（打印贴墙上）

```
结构      0:15 冷开场 → 赌注 → 3 场 mini-arc → 一个高潮 → 数字段 15–20s → 结尾钩子
响点      ≤ 12 个 / 12–15 分钟   ·   间隔 ≥ 20 秒   ·   你的反应在前，音效在后 100–300 ms
混音      人声 > 游戏 > 音效 > 音乐   ·   响点 −6 dB   ·   信息 −18 dB   ·   真关键局无音乐
OBS       1080p60 · MKV · CQP 18 · 三轨音频 · Replay Buffer 120s(F9) · Split(F10) · 拍手对位
麦克风    RNNoise → 压缩 3:1/−18dB → 限制 −3dB   ·   峰值 −6~−3 dB   ·   监听关闭
剪辑      先"选段"再动刀   ·   剪掉 75%   ·   按话题剪，不按时间剪   ·   每 3–5 分钟一个 callback
英语      短句 · 现在时 · and/but/so 开头 · 一句只 2–3 个重音 · 情绪靠音高跨度不靠音量
平台      只在数字段露 15–20 秒 + 描述第 2 行 + 置顶评论   ·   视频里永不解释"这是什么"
前 10 条  3 短 + 5 长 + 1 播客 + 1 数据   ·   每周 2 长 1 短 × 5 周
指标      CTR > 4% · 前 30 秒留存 > 65% · 时长占比 > 40%   ·   不看订阅数
```

---

*文档版本 3 · 2026-11-28 · 配套：`EDITING.md`（逐段剪法 + §12 授权红线）· `RESEARCH.md`（社区与风格）· 音效站（端口 27400，97 正版 + 50 合成 + 19 配音）*
