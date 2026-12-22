# HANDOFF — SWORD-ARENA（交接状态）

写于 V10.6 收尾、PR #9 开出之后。上一位 AI 的对话上下文已过长，这是交接。

- 仓库：`mijjjad/happy-pony-arena`
- 分支：`arena/958147c5-happy-pony-arena`（base `c58f489`，工作区干净，仅 `image-search/` 未跟踪）
- HEAD：`ad80ed1`
- PR：#9 → `main`，MERGEABLE，+7528 / −1443，78 文件
- 预览：`sword-arena` 目录，端口 **5173**（`vite preview`，长期预览；只有一个）

---

## 1. 版本演进（最近 6 个提交，自上而下是时间倒序）

| 提交 | 内容 |
|---|---|
| `ad80ed1` | **V10.6 卡死修复**：`armySystem` 齐射空断言每帧抛异常；`loop()` 加 try/catch 护栏 + `[frame-fault]` 单次上报 |
| `f6fd813` | **V10.6**：连段中自由瞄准（四条输入路径都喂刀 + 锁定降级轻辅助）；掉帧治理（`bigAreaBudget`/`sparkCap`/绝学冷却回调/冲击波 12→8）；关羽刀歧刃用 `tube` 重做 |
| `f71cfc3` | V10.5：对象池卡死根因、弹反特效重做、绝学改为"达成次数直接出招"、删诸葛连弩、场景精简、关羽刀刀身 |
| `0c1a2c9` | V10.4c：小兵能被一刀砍死；首次着色器编译卡顿给出提示 |
| `5171233` | V10.4b：修正"真挥砍被误判为乱抖"的判定 |
| `19b9a6d` | V10.4：连段链、城门伤害生效、精英/ Boss 压迫感 |

---

## 2. 这一轮到底修了什么（可直接复用的话术）

### 2.1 卡死（最重要）

- **现象**：战斗中画面定格，控制台每秒刷几十条
  `Uncaught TypeError: Cannot read properties of null (reading 'cx') at Xh.update ... at Li.stepGameplay`
- **定位**：`sword-arena/src/battle/armySystem.ts` 弓箭齐射段。敌方弓兵在没有活目标时仍被允许起射
  （外层条件是 `(volleyTarget || sq.side === 'foe')`），随后执行 `volleyTarget!.cx`。玩家不在射程内即崩。
- **为什么"每帧"**：异常发生在 `stepGameplay` 中部，抛出后本帧剩余逻辑与渲染全被跳过；状态没变 → 下一帧同崩。
- **修法**：
  1. 先解析非空 `aimTarget`（无目标时在敌方阵营里挑一个存活方阵）；真没有就 `volleyTimer = 0.6` 延后。
  2. 短路表达式里的 `volleyTarget.cx` 也去掉了空断言。
  3. `killSoldier` 增加 `if (!sq) return;`。
  4. `loop()` 拆出 `stepFrame()`，外层 try/catch：异常只吞当帧、仍 `postfx.render()`、按状态去重上报。
- **回归脚本**：`forceVolley('foe')` 每 5 帧强制齐射 ×400 帧 → 0 异常，4.4 s。

### 2.2 掉帧

- 结论：**不是模型/材质**。实测对比见 `docs/SWORD-ARENA.md` §7.3。
- 治理：绝学节奏回到 V10.4 前（精英 4.35 s、普通 5.4 s，乘难度系数）；
  大面积特效硬预算 6/5/4；同类子上限；冲击波 12→8；火花 160→96/68/44。
- 实测：大面积层峰值 44→10，shaderFx 55→21，渲染中位数 47→29 ms，逻辑耗时不变。

### 2.3 连段中自由瞄准

- 四条输入路径（指针锁定 / 普通 mousemove / 触屏 swipe / 旧触屏）都调 `feedMouseSwingInput`。
- `applyLiveTargetLock`：放招中且玩家主动转向 → 锁定降为 2.2/s 轻辅助，持续 0.3 s（`playerAimHoldTimer`）。
- 第三人称连段动作改为叠加层：`rig.root.rotation.y`、`torsoPivot`、`rShoulder` 都吃 `aimSteerX/Y` 与 `playerPitch`。
- 实测：放招中拖鼠标，`edgeRoll` −0.45 → +0.061，走位 1.0–1.6 m/s。

---

## 3. 验证怎么做（照抄即可）

```bash
cd sword-arena
npx tsc --noEmit      # EXIT=0
npm test              # PASS: 6 战役 / 5 角色 / 6 计策 / 14 武将 / 8 兵器 / 53 兵工匠
npx vite build        # ~4.5 s
```

无头浏览器回归（puppeteer-core 直引，需 `protocolTimeout: 0`）：

```
http://127.0.0.1:5173/?qa=1
→ waitForFunction(window.__TK_QA__)
→ click('#btn-quick-battle')
→ waitForFunction(#screen-hud.active)
→ qa.setFreezeRaf(true) 之后才能 renderFrameOnly()
```

必跑的三类回归：

1. 齐射崩溃路径：`forceVolley` 狂发 + 远离射程。
2. 长时间真实渲染循环：真实 AI + 真输入跑 45 s，看 `[frame-fault]` 是否出现、`geometries` 是否单调上涨。
3. 放招中跟手：`castGestureDirect(0)` 后连续 `page.mouse.move()`，读 `getBladeFeel().edgeRoll`。

---

## 4. TODO（接手后按顺序）

1. **关羽刀刀头**（用户已点名的四项里剩最多的）
   - 龙首吞口几乎不存在（现在只剩两个金环）→ 参考 `swordsmith/src/core/heads.js` 的 `profileHead` 造一个真吞口。
   - 垂旄像红色栅栏 → 改成成束软穗（少而粗的束，带自然垂坠与错落）。
   - 刀身两枚金铆钉像浮起疙瘩 → 贴平或删除。
2. **歧刃观感确认**：目前只在近景/斜侧验证；需在真实混战、镜头快速摆动下截图确认是否被动作糊掉。
   不够抓眼就加尺寸或浅色描边。
3. 用户对 V10.6 手感的**主观确认**（代码层已实现并实测，但最终是他说了算）。
4. 收尾清理：`image-search/` 未跟踪目录（此前搜参考图留下），要么加进 `.gitignore` 要么删掉。
5. PR #9 合并/关闭由用户决定，不要自己合。

---

## 5. 环境注意

- 沙箱里的 Chromium 在 `/tmp/chromium`，需要
  `LD_LIBRARY_PATH=/tmp/al2023/lib:/tmp/swiftshader`、`FONTCONFIG_PATH=/tmp/crfonts`。
  这是软渲染（SwiftShader），**只能做相对比较，不能测绝对 fps**。
- 测试脚本放在 `/tmp/chrometest/`，截图在 `/tmp/tk-shots/`。这些都是临时目录，可能不在了，必要时重写。
- `swordsmith` 是本地源码 alias 引入，改完必须重新 build 才能在 5173 生效。

---

## 6. 上一位 AI 的自评（诚实版）

做对的：从用户贴的一行 F12 报错直接定位到源码行并根治，同时补上"异常不许冻结整帧"的护栏；
用实测数据推翻了错误的性能归因。

做错的：在拿不到用户控制台的情况下，反复用"我这里复现不出来"来回应，让用户自己截图排查了很多轮。
**正确做法本该是第一步就让游戏自己把现场记录下来**（`[frame-fault]` 现在有了）。
下一位请直接从"用户的现象 + 控制台第一行红字"出发，而不是从自己的干净脚本出发。
