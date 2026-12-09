# Unity 工作桥（给《必然》用的，不属于 Happy Pony Arena）

这个文件夹不属于 Happy Pony Arena 的产品代码。它是「怎么让远端的 AI 改你本地 Unity 项目」的
一次性工具包，放在这里只是因为这是我能写入的唯一仓库，你可以随手复制走。

目标：**让本地 Windows 机器从「写代码的人」变成「跑验证的机器」**。
思考在你和我这边完成，本地只负责 `git pull` + 一次命令行构建/自检 + 把报告交回来。

---

## 一、先回答「改 Drive 还是改 GitHub」

不是二选一，是分工：

| 东西 | 放哪 | 为什么 |
|---|---|---|
| C# 脚本、Editor 工具、shader、ProjectSettings、manifest、JSON 配置、文档 | **GitHub** | 有版本、有 diff、能编译、能回滚、能开分支互不覆盖 |
| 大二进制：`Assets/Chunks`（252MB glb）、`Assets/Textures`（257MB）、`.blend`、视频、配音 wav | **本地 + Google Drive** | GitHub 单文件 100MB、仓库 5GB，而且这些几乎不手改 |
| 我给你的验证报告、日志、截图 | **Google Drive** 回传 | 我能直接读 Drive，你不用复制粘贴 |

Google Drive 的问题是：它没有「提交 / 分支 / 合并」的概念。你让我直接改 Drive 里的 Unity 工程，
一旦改坏，没有 `git diff` 可看，也没法退回上一版 —— 而 Unity 工程有一半文件是 YAML，坏一点点编辑器就打不开。
GitHub 唯一的缺点是二进制麻烦，而你的二进制本来就已经被 `.gitignore` 排除了，正好不冲突。

**结论：代码走 GitHub，肥资源留本地/Drive。这是我的建议，也是下面所有脚本的前提。**

---

## 二、为什么「Unity 一定要你打包才能测」这件事其实被夸大了

Unity 工程里的文件大致分两类：

**A 类是纯文本，我不需要 Unity 也能写、也能改（占你下一步路线图的大部分）**

- C# 玩法逻辑：存档 flag、106 门锁流程、地图门禁、checkpoint / 失败分支、交互接线
- Editor 工具：开发控制台（`~`）、**场景体检器**（空脚本槽 / 内嵌脚本 / 空引用 / 缺 UV）
- `Packages/manifest.json`、`ProjectSettings/*`、`.asmdef`、`.json` 数据表、`.shader`
- `.anim` 的关键帧时长、AnimationEvent、`.asset` 的 ScriptableObject 数据
- Blender 端的 Python 脚本（绑定/对齐 socket/批量改材质/导出 glb）—— 你本机 `blender -b -P x.py` 一条命令就能跑

**B 类是我确实做不了的**（要人眼看、要手动摆、要烘焙）

- 蒙皮权重手调、表情、手 K 动画的“手感”
- 光照烘焙、后处理调色、镜头构图的审美判断
- 拖 Prefab 到场景里对齐位置这种“手活”

所以正确的做法不是“我改完你自己合并再打包看看”，而是：
**A 类我写代码，B 类我写「一条命令就能跑的编辑器脚本 / Blender 脚本」，让机器代替你动手。**
你现在最想要的那两样 —— 开发控制台、场景体检器 —— 恰好是 100% A 类。

---

## 三、一次性设置（只做一次，大约 5 分钟）

### 1. 在 GitHub 建一个**私有**空仓库

网页上 `github.com/new` → 名字建议 `inevitable-unity` → **Private** → **不要**勾选
Add README / .gitignore / license（必须是空仓库，否则第一次 push 会冲突）。

### 2. 把本地工程推上去

把本文件夹的 `setup-once.ps1` 复制到 `E:\Inevitable_Unity_work\tools\`，然后：

```powershell
cd E:\Inevitable_Unity_work\tools
powershell -ExecutionPolicy Bypass -File .\setup-once.ps1 `
  -RemoteUrl "https://github.com/<你的账号>/inevitable-unity.git"
```

脚本会做：检查 git → 检查 `.gitignore` 是否排除了 `Library/ Temp/ obj/` → 加 remote →
`git push -u origin main`。第一次大约要传 30MB（你记录的 `.git` 就是这么大）。

> ⚠️ 两个必须知道的后果
> 1. `Assets/Chunks` 和 `Assets/Textures` 不在仓库里，所以**这个仓库单独 clone 下来是打不开的**。
>    它只用来传文本；能跑的工程永远只在你自己机器上。这没问题，但别指望别人能 clone 就跑。
> 2. 因为我拿不到这两个目录的 `.meta`，我就**不知道你美术资源的 GUID**，
>    所以默认情况下我不会去手写引用了这些资源的 Prefab。解决办法见下面第四节第 3 条。

### 3. 之后我每次都在**新会话**里干活

这个会话绑在 `happy-pony-arena` 的分支上，改不了另一个仓库。
你开新会话时说下面这句，我就会按这套规矩来：

> 仓库是 `mijjjad/inevitable-unity`（Unity 工程）。先读 `unity-bridge/README.md` 和
> `docs/UNITY-BRIDGE.md`，只写 A 类文本资产，不手改巨型 .unity/.prefab YAML，
> 新文件必须自带 .meta。做完用 `apply.ps1` 的流程给我验证步骤。

### 4. 把工具包搬进你的工程（一次性）

```powershell
# 假设你已经 clone 了 happy-pony-arena 到 D:\hpa
$src = 'D:\hpa\unity-bridge'
$dst = 'E:\Inevitable_Unity'
Copy-Item "$src\Checks.cs"      "$dst\Assets\Editor\UnityBridge\Checks.cs" -Force
Copy-Item "$src\Editor\UnityBridge.Editor.asmdef" "$dst\Assets\Editor\UnityBridge\UnityBridge.Editor.asmdef" -Force
New-Item -ItemType Directory -Force -Path "$dst\.github\unity-bridge" | Out-Null
Copy-Item "$src\ci\static-checks.mjs" "$dst\.github\unity-bridge\static-checks.mjs" -Force
Copy-Item "$src\.github\workflows\unity-bridge.yml" "$dst\.github\workflows\unity-bridge.yml" -Force
```

搬完提交一次（`git add -A; git commit -m "chore: add unity-bridge checks"`），之后 CI 就会在每个分支上跑静态检查。

---

## 四、日常循环（你每天只做一步）

```powershell
cd E:\Inevitable_Unity_work\tools
powershell -ExecutionPolicy Bypass -File .\apply.ps1
```

`apply.ps1` 会：

1. 检查工作区是否干净（脏就拒绝，避免把你的手改冲掉；确认要暂存就加 `-Stash`）
2. `git fetch` + 自动挑出我最近推送的 `arena/*` 分支，`--ff-only` 合并；
   如果有冲突就**整段 abort**，你的工程不会被停在半个合并状态
3. 调用 `unity-batch.ps1`：用 Unity **批处理模式**做
   - 编译（编译错了会以非 0 退出码告诉你，不用你点 Play 才发现）
   - 跑我写的体检器 `UnityBridge.Checks.RunAll`，产出 `bridge-report.json` + `guid-index.tsv`
   - 可选：`-RunTests` 跑 EditMode 单元测试
4. 把报告复制到 `E:\Inevitable_Delivery\Bridge\`（可用 `-DriveCopy` 直接写进 Drive 同步目录）

然后你把报告丢进 Drive，我读。**这条回路闭上的时候，你不需要打包、不需要截图、不需要描述现象。**

只想拉代码不开 Unity：`apply.ps1 -NoUnity`。

Unity 找不到的时候，显式指路：
`-UnityExe "C:\Program Files\Unity\Hub\Editor\6000.0.23f1\Editor\Unity.exe"`。

---

## 五、我在这边会遵守的规矩（写下来免得以后扯皮）

1. **不手改巨型 `.unity` / `.prefab` YAML**。那玩意儿一行错就整个预制体失效，而且必然和你的手改冲突。
   我改成「新建一个 Editor 脚本，把该加的东西按名字/GUID 加进场景」，你跑一次就生效，可重复、可撤销。
2. **新文件我连同 `.meta` 一起写，GUID 我自己生成**，保证提交上去引用就能解析。
3. 引用你的美术资源时，我先读 `guid-index.tsv`（体检器会列出全工程包括被 ignore 的资源的 GUID），
   不靠猜。如果你愿意，还可以把 `Assets/Chunks/**/*.meta` 单独提交（资源本体仍忽略），
   这样 GUID 永远是最新的。
4. **每个改动都是可编译的最小单元**，不给你留「一堆半成品等你补」。编译失败我这边会看到退出码。
5. 不碰 `Library/`、不碰 `ProjectSettings/ProjectVersion.txt`（版本号是你的编辑器说了算）、不碰授权文件。
6. 不碰美术二进制文件，只写生成它们的脚本。

## 六、这套方案的诚实边界

- 我**看不到画面**。检查器能查出「空引用、缺 UV、粉色材质、丢脚本」，查不出「好不好看」「吓不吓人」。
- 第一次跑 `apply.ps1` 有可能有小报错（我这边没有 Windows、没有 Unity，脚本是照标准写法写的，
  但没在你机器上实跑过）。报错就把输出贴给我，一次就能修好 —— 这是唯一一次「你帮我」的环节。
- 批处理模式下，如果编辑器正开着这个工程，Unity 会因为工程被占用而失败。跑之前先关 Unity。
- 想再进一步（每次 push 自动编译 + 跑测试，完全不用你的电脑）可以接
  `game-ci/unity-test-runner`，但要一个 Unity 授权 secret。等前面这套跑顺了再说。

---

## 七、这个工具包里到底有什么

| 文件 | 干什么 | 谁跑 |
|---|---|---|
| `setup-once.ps1` | 一次性：检查 .gitignore、加 remote、首次 push | 你，一次 |
| `apply.ps1` | 日常：安全同步我的分支 → 调 Unity 批处理 → 收报告（可直送 Drive） | 你，每天一条命令 |
| `unity-batch.ps1` | 找 Unity.exe，无头执行编译 + 体检 (+ 可选单元测试) | apply.ps1 调 |
| `Checks.cs` | Unity 体检器：丢脚本、空引用、粉色材质、缺 UV、空动画、重复 GUID、Build 场景缺失 | Unity 批处理 |
| `Editor/UnityBridge.Editor.asmdef` | 让体检器只编进 Editor，不进包体 | Unity |
| `ci/static-checks.mjs` | **不需要 Unity** 的静态检查，30 秒，CI 里跑（已在 Linux 上实测通过） | GitHub Actions |
| `.github/workflows/unity-bridge.yml` | 每个 push 跑上面的静态检查；可选开 Unity 真编译 | GitHub |
| `tools/blender/check_rig.py` | 无头骨骼体检：权重丢失、左右不对称、顶点组名对不上、缺 UV | Blender `-b -P` |
| `tools/blender/window_burst_check.py` | 杀手破窗的**数值自检**：逐帧算身体是否穿窗框、最后是否落地 | Blender `-b -P` |

`ci/static-checks.mjs` 我在这台 Linux 机器上用造出来的坏工程实测过，五类问题全部命中：
class 名不符、运行时 using UnityEditor、GUID 重复、悬空 GUID、`m_Script fileID: 0`。

---

## 八、下一步建议（按性价比排序）

1. **今天**：把 `tools/blender/check_rig.py` 对任意一个 rig 跑一遍，JSON 丢进 Drive。0 风险，立刻有产出。
2. **这周**：把 `Checks.cs` + `static-checks.mjs` 搬进工程，推一个私有仓库。第一次跑出报告后，我们就有了自动回路。
3. **之后**：我按 `docs/UNITY-BRIDGE.md` 的规矩写 A 类代码（开发控制台、地图门禁、106 门锁流程、存档 checkpoint），
   每次配一个能跑的验证脚本。你只在需要「手感/审美」时才进编辑器。

---
生成时间：2026-12。工具版本：v1。
