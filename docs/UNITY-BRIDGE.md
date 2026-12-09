# UNITY-BRIDGE.md — 让远端 AI 参与 Unity 工程的规则

> 这份文档是给**以后接手这个工程的人和 AI** 看的。
> 核心问题只有一句：AI 只能改 GitHub / Google Drive，看不到画面、点不了 Play，怎么才能不添乱、还真能推进？

适用工程：《必然》（`E:\Inevitable_Unity`，内部代号 Inevitable）。Unity 端。
与 `happy-pony-arena` 本身无关，只是借它的仓库放这套约定。

---

## 1. 三分法：什么能交给 AI 写

| 类别 | 举例 | AI 能不能写 | 怎么验证 |
|---|---|---|---|
| **A. 纯 C# 逻辑** | 存档 flag、门锁状态机、checkpoint / 失败分支、天数推进、对话数据表 | ✅ 能，且是主力 | 编译 + EditMode 单测 + 状态机日志 |
| **B. Editor 工具** | 开发控制台、场景体检器、批量导入、资源审计 | ✅ 能 | `-executeMethod` 跑一遍，看退出码 + JSON |
| **C. 数据 / 配置** | `.json` 关卡表、`.asset` ScriptableObject 数值、`.anim` 曲线与事件 | ⚠️ 能写但风险高 | 需要 Unity 打开验证，AI 不手改大 YAML |
| **D. 场景 / Prefab** | `.unity`、`.prefab` 的层级与引用 | ⚠️ 只用脚本生成，不手写 YAML | 同上，但必须可重复重建 |
| **E. Shader / VFX 图** | `.shader`、VFX Graph | ✅ 能写，审美要你定 | 截图对比（你看）/ 编译 |
| **F. 动画、蒙皮、灯光烘焙、构图** | 手的 Keyframe、权重、光照 | ❌ 不做 | 只能由人做 |
| **G. 二进制资产** | `.fbx`、`.blend`、贴图、音频、`.glb` | ❌ 不进 git | Drive / 本地 |

**硬规则：**
- A、B 类改动必须带一个能自动跑的验证（单测、`-executeMethod`、或 CI 静态检查）。
- C、D 类改动**不许手写 YAML 片段**。改成「Editor 脚本 + 一条命令」，可重复、可撤销。
- F、G 类不碰。需要的时候出**脚本**（Blender Python / Editor 工具），不出结果。

---

## 2. .meta 与 GUID：最容易把工程搞废的地方

Unity 的引用全是 GUID，GUID 存在 `.meta` 里。

- **新增文件必须同时提交 `.meta`**，里面的 GUID 由写文件的人生成（32 位小写十六进制即可）。
- `.gitignore` 排除了 `Assets/Chunks`、`Assets/Textures`（约 500MB），所以：
  - 这些资源的 `.meta` **默认不在仓库里** → AI 不知道它们的 GUID → 不许手写引用它们的 Prefab。
  - **推荐**：把 `Assets/Chunks/**/*.meta`、`Assets/Textures/**/*.meta` 单独提交（资源本体继续忽略）。
    体积很小，换来 GUID 永远一致。加了之后 AI 才能安全地引用美术资源。
  - 在此之前，让 AI 通过 `Checks.cs` 生成的 `guid-index.tsv` 查 GUID。
- 迁移/复制/重命名资源**一律用 `AssetDatabase` API**，不许在文件系统里 `Move-Item`。

---

## 3. 验证架构：三层，逐层更贵

```
第 1 层  GitHub Actions 静态检查      ~30 秒   不需要 Unity、不需要授权、不需要你的电脑
         ci/static-checks.mjs
         → 名字不符 / 缺 .meta / 重复 GUID / 悬空 GUID / Missing Script / using UnityEditor

第 2 层  本地无头 Unity 批处理        ~2-5 分钟  需要你的机器，但不进编辑器 UI
         apply.ps1 → unity-batch.ps1 → Checks.cs
         → 编译错误、粉色材质、缺 UV、空动画、丢脚本、Build 场景缺失 + guid-index.tsv

第 3 层  Blender 无头脚本             ~10-60 秒  对象是 rig / 动画 / 导出
         tools/blender/check_rig.py、window_burst_check.py
         → 权重丢失、左右不对称、穿窗框、未落地、瞬移

（第 4 层，可选）game-ci/unity-test-runner：真正的 EditMode/PlayMode 测试，在云端跑
```

任何一层红了，就不要往下走。**第 1 层应该永远绿** —— 它不依赖任何本机环境。

---

## 4. 分支与合并：谁跟谁合并

这个工程是「你手改 + AI 改」并行，冲突是必然的，所以规则要死板：

1. **`main` 只接受 fast-forward 或 PR。** 任何人不在 `main` 上直接提交。
2. AI 的每个任务一个分支，名字 `arena/<任务>-<日期>`，从 `main` 拉。
3. `apply.ps1` 默认挑 **最新的 `arena/*` 分支**并 `--ff-only` 合并。
   - 需要多任务并行时，用 `-Branch <名字>` 显式指定。
   - 冲突不自动解决：脚本会 `--abort`，你的工作区保持原样。
4. 你手改的东西先提交到 `main`（或 `wip/*`），再拉 AI 的分支。顺序反了必然打架。
5. 场景 / Prefab / `.asset` 这类文件 **一次只允许一个人改**。
   如果 AI 的改动涉及它们，AI 必须说明「这一项需要你在编辑器里点一下」，并把脚本留下。

---

## 5. 大二进制去哪里

| 资产 | 位置 | 备注 |
|---|---|---|
| `Assets/Chunks`（252MB glb）、`Assets/Textures`（257MB） | 本地 `backups/` | `.gitignore` 已排除；可考虑 Git LFS，但先别急 |
| `.blend`（如 72MB 地图） | Google Drive | AI 能读元数据，读不了内容 |
| `.glb` 导出物 | 本地，随时重建 | 生成物不进 git |
| 视频 / 配音 | Drive（交付目录 `Inevitable_Delivery`） | 命名 `VO_<场景>_<句号>.wav` |

如果哪天要开 Git LFS：先确认 `.gitattributes` 只覆盖 `*.glb *.fbx *.blend *.png *.wav`，
再一次性迁移，**不要在提交历史里反复大进大出**。

---

## 6. AI 在这个工程上必须交出的东西

每次任务结束，回答里必须有：

1. **改了哪些文件**（路径 + 一句话理由）
2. **怎么验证**（一条能复制的命令；如果只能人验，明确写「需要人」）
3. **没做什么**（明确边界，避免“看起来做完了”）
4. 如果有新文件：**它的 `.meta` 也提交了吗**

反过来，AI 不该说的：
- ❌「应该可以了」——没有跑过的东西不要说可以。
- ❌「你在编辑器里拖一下就好」——如果不写脚本，就不要改动需要拖的东西。
- ❌「已修复」——除非有报告/退出码贴出来。

---

## 7. 已知的坑（踩过的写在这里）

- 批处理模式下 Unity 正开着工程 → 文件锁，必然失败。`apply.ps1` 会先检测。
- `-executeMethod` 的类必须在 Editor 程序集里，且方法签名是 `static void M()`。
- `EditorApplication.Exit` 在 `-quit` 同时使用时会互相打架，所以 `checks` 自己退出，命令行别加 `-quit`。
- `.unity` 文件被 git 用 CRLF 重写后，Unity 有时会认为整个场景变了（diff 巨大）。
  建议 `.gitattributes` 里加 `*.unity -text`、`*.prefab -text`、`*.asset -text`、`*.meta -text`。
- 中文路径在 `Start-Process -ArgumentList` 里会被拆词 → 所有路径都加引号（脚本里已加）。
- Blender 5.x 的 `bpy.data.actions` 在 slotted action 下取帧范围要用 `act.frame_range`，别用 `act.frame_end`。

---

## 8. 待办：等有了第一个 rig 的 JSON 之后

- [ ] 把 `align_socket.py` 从骨架变成可用（需要真实骨骼命名）
- [ ] 生成「老板 / 杀手 5+8 段动画」的占位 Action 脚本（时长 + 关键 pose，供美术替换）
- [ ] 开发控制台（`~`）：传送 / 改天数 / 发物品 / 刷敌人 / 暂停
- [ ] Day 1 门禁与 106 门锁流程的状态机 + EditMode 测试
- [ ] `.gitattributes` 的 YAML 换行规则

---
最后更新：2026-12。维护者：项目所有者 + Arena agent。
