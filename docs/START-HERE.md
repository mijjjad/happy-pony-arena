# 从这里开始（交接文档）

> 给下一位接手这个对话的 AI：**先读这一页，再读 §1 指定的那 3 个文件。**
> 这一页是"5 分钟上手"，不是全部细节。

---

## 0. 现状一句话

仓库 `mijjjad/happy-pony-arena` 里有个**独立的 3D 三国砍杀游戏** `sword-arena/`（配 `swordsmith/` 兵器库）。
当前版本 V10.6，分支 `arena/958147c5-happy-pony-arena`，PR **#9** 开着（→ `main`，MERGEABLE，78 文件 / +7528 −1443）。
最近一轮修的是两件事：**战斗卡死（每帧空指针）** 和 **掉帧（大面积透明特效叠层）**。

**用户最在意的三件事（按优先级）**：① 不许卡死 ② 手感/连段能自己瞄准 ③ 帧率不能掉。

---

## 1. 必读三份，按这个顺序

| 顺序 | 文件 | 为什么 |
|---|---|---|
| 1 | `docs/SWORD-ARENA.md` | 全部工程细节：目录地图、`main.ts` 骨架、手感系统、特效池、踩过的坑、QA 钩子、美术约定 |
| 2 | `docs/HANDOFF-SWORD-ARENA.md` | 当前交接状态：做到哪、欠什么、验证怎么做、用户脾气与协作方式 |
| 3 | `AGENTS.md` | 本仓库的分工与硬约束（另注意：主产品 Happy Pony Arena 与这个游戏**无关**，别被 `README.md` 带偏） |

需要更深的坐标时再查：`docs/TRAPS.md`（历史上付过代价的失败模式）、`docs/ARCHITECTURE.md`（主产品架构，与游戏无关）。

---

## 2. 三十秒能跑起来

```bash
cd sword-arena && npm install && npm run dev     # → http://127.0.0.1:5173
npx tsc --noEmit && npm test && npx vite build    # 提改动前的三门门槛
```

改了 `swordsmith/src/**`（武器几何）**必须重新 build**，否则页面还是旧模型。

---

## 3. 三条最容易踩的雷

1. **"卡死"先看控制台，别先查性能。** 上次的真凶是 `armySystem.ts` 里 `volleyTarget!.cx` 空断言，每帧抛异常打断整帧。
   现在 `loop()` 有 try/catch 兜底，会打印 `[frame-fault] <stage> <message>`。
2. **掉帧别往模型/材质上查。** 已实测：JS 逻辑 4 ms vs 4 ms、面数 1.96M vs 1.95M，差异在噪声内。
   真正的变量是**同屏大面积透明特效层数**（`inkFlameVfx.ts` 的 `bigAreaBudget` / `sparkCap`）。
3. **自定义几何不要手搓三角扇。** 薄刃一律 `tube(..., {r2})` + `geometry.scale()` 压扁；`PartBuilder` 不支持 material groups。

---

## 4. 用户怎么配合最好

- 中文，直给。**不要**说"在我这儿跑不出来所以没问题"——用户会立刻失去耐心（上次就发生了）。
- 用户贴的 F12 报错是最高价值信息，按函数名/属性名去源码定位（例：`.cx` → `armySystem.ts`）。
- 只留一个预览端口 5173。不要开一堆 A/B 服务、工作树、临时目录。
- 每次改动附实测数字（新旧对比），用户会认真看。
- 改动要能**单项回滚**（用户明确要求过）。

---

## 5. 下一步该做什么

见 `docs/HANDOFF-SWORD-ARENA.md` §4「TODO」。最优先的是关羽刀的刀头细节（龙首吞口 / 垂旄 / 金铆钉），
其次是歧刃在真实混战镜头下的观感确认。
