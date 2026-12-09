# Blender 端的“手替”：让 DCC 也进这套回路

你在《必然_工具链_已装清单》里已经证明了一件事 —— **Steam 版 Blender 可以命令行无头跑**，
`blender.exe -b model.blend -P script.py`。这意味着「绑骨骼、对 socket、批量改材质、导出 glb」
这类**你不想重复点的活，可以写成脚本，由机器执行，不需要你进 Blender UI**。

Unity 那边是「编辑器脚本 + 批处理」，Blender 这边完全同构：**Python 脚本 + 无头执行**。

---

## 为什么这条比 Unity 那边还值钱

路线图里 P0 的四件事，有三件是“纯脚本”的：

| 任务 | 能不能脚本化 | 说明 |
|---|---|---|
| 杀手 `window_burst`（身体不穿窗框） | 能测，不能做 | 脚本能算出“手臂关节在动画某一帧是否穿模/离窗框多远”，但动作本身还得手 K |
| 老板 / 杀手 rig 的 5+8 段动画 | 不能做 | 只能绑骨骼 + 布好约束 + 生成占位动画给你替换 |
| 钥匙 socket 对齐 `SOCKET_KEY_R` | 能 | 就是父子约束 + 世界坐标对齐，脚本一行 |
| 批量减面 / 改材质 / 导出 glb | 能 | 纯批量 |

**关键判断：脚本能替你做的，是“测”和“对齐”；不能替你做的，是“手感”。**
所以它把工作量从「你要做 50 步」压到「你只做 5 步需要审美的」。

---

## 三个脚本（先给你骨架，等你的实际资产结构，再具体到你的骨骼名）

放到 `E:\Inevitable_Unity_work\tools\blender\`。都按你 README 里的调用方式：

```powershell
& 'E:\SteamLibrary\steamapps\common\Blender\blender.exe' -b "某模型.blend" -P "E:\Inevitable_Unity_work\tools\blender\check_rig.py" -- "输出.json"
```

### 1. `check_rig.py` —— 骨骼体检（最有用，先做这个）

输出一份 JSON：骨骼数量、每根骨的名称/父级、左右是否对称、有没有零长度骨、有没有不在 armature 里的
mesh 顶点组（权重残留）、有多少顶点没被任何权重覆盖（会原地不动）。

判据全是硬指标，不需要“看”就能发现 90% 的绑骨事故：

- 顶点没有权重 → 移动时留在原地
- 顶点组名和骨骼名对不上 → 权重全丢
- 左右骨骼数量不一致 → 镜像绑错
- `SOCKET_*` 命名缺失 → 之后 Unity 挂钥匙无 anchor

### 2. `align_socket.py` —— 钥匙挂点对齐

给定「右手骨 + 目标世界坐标」，把 `SOCKET_KEY_R` 的 rest transform 解出来写回去。
把《路线图》里“手递钥匙要对准 SOCKET_KEY_R”从“肉眼对齐”变成“数值对齐”。

### 3. `export_glb.py` —— 批量导出 + 自检

统一导出设置（apply transform、三角化、无动画/带动画两套），导出后立刻回读文件大小与节点数，
不合法就非 0 退出。配合 `.gitignore` 里已有的 `swordsmith/glb/` 习惯：**glb 生成物不进 git**。

> 这三个我暂时只给骨架，因为我不知道你骨骼的真实命名（`mixamorig:Hand.R`？`Bip01 R Hand`？）。
> 把你任意一个 rig 的 `check_rig.py` 输出丢给我，我就能把 `align_socket.py` 写成“直接可用”，
> 而不是“大致能跑”。

---

## 这条回路的边界：诚实说

- Blender 的 Python API 我熟，但**渲染手感/构图/配色**我看不见，只能给你数值和报告。
- Blender 版本差异会咬人（5.2 的 API 和 3.x 有些名字变了）。脚本里我会做版本判断，但第一次跑仍可能报错。
- **不要**为了“让 AI 能改”而把 `.blend` 提交进 git。72MB 的 `必然_地图_Unity迁移_v1.blend` 放 Drive 就好。

---

## 建议的三步小实验（今天就能做，1 小时）

1. 把 `check_rig.py` 放到 tools/blender，对「追击者模型 `必然_角色_v3.blend`」跑一次，输出 JSON。
2. 把 JSON 丢进 Drive（`Inevitable/Bridge/`）。
3. 我读它，给你「这个 rig 现在还差什么才能撑起 8 段动画」的具体清单，并按你的骨骼名生成
   `align_socket.py` / 占位动画脚本。

这三步不需要 Unity、不需要打包、不需要 GitHub 仓库 —— 只要有 Drive 就能走通。
**先跑通这三步，比讨论“怎么合并 Unity 工程”更能推进项目。**
