# 导入 Unity（URP，2022.3 LTS 或更新）

三条路线，选一条即可。推荐 A。

---

## A. glTFast + 后处理脚本（推荐，全自动）

1. **Package Manager** 安装 `com.unity.cloud.gltfast`（4.x 或更高）。
   URP 工程（`Universal RP` 12+）。
2. 把本目录的 **`assets/`** 整个复制到工程里的 `Assets/LetsGo/`，得到：

   ```
   Assets/LetsGo/
     animals/wolf.glb deer.glb fox.glb bear.glb hare.glb boar.glb manifest.json
     props/trees.glb shrubs.glb … all_props.glb props_index.json
     planet/planet.glb basin_playable.glb heightmap_r16.png biomes_raw.png planet_meta.json
     textures/*.jpg *.png
   ```
3. 把 **`unity/Runtime/`** 和 **`unity/Editor/`** 复制进 `Assets/LetsGo/`。
   目录里已经带 `.asmdef` 的父级结构不需要，直接放即可。
4. Unity 会编译脚本，然后菜单：

   - **LET GO → Re-apply import settings**
     修材质：毛卡与植物卡开 alpha cutout（0.42）、双面、`_IsCard=1`；
     动物体表 `_Smoothness=0.18`、`_IsCard=0`；眼睛 `0.92`。
   - **LET GO → Build prefabs from imported GLBs**
     动物 → `prefabs/LGP_<species>.prefab`，挂 `LGPAnimal`（物种、20 条 clip 名、
     每条步态的**原始地面速度** `lgp_gait_speed` 一起写进去）。
     道具 → `prefabs/LGP_<prop>.prefab`，挂 `LGPProp`（族、占地、高度、可用状态、
     标签、S/M/L 尺级、跨状态变体），并按 footprint 生成 BoxCollider。
   - **LET GO → Build playable terrain**
     用 `planet_meta.json` + 贴图生成 `Assets/LetsGo/terrain/BasinTerrain.asset`
     （64 m 见方，4 层地形材质 + 同帧的 splat）。
     高度来自 `basin_heightmap_r16.png`、刷层权重来自 `basin_splat.png`，
     **两者都是盆地瓦片自己的 193×193**，和 `basin_playable.glb` 完全同帧；
     `heightmap_r16.png` / `biomes_raw.png` 是整颗星球的等距圆柱投影，
     只用来做天际线，别拿来铺这块地。
     这两个 PNG 的导入设置要改成：**Read/Write 开、sRGB 关、压缩 None、
     格式 R8 / RGBA32**，否则地形会被 gamma 和压缩搞出台阶。

5. 走路不要滑步：`LGPAnimal.PlayGait("Trot", speed)` 会按
   `speed / 作者速度` 给 Animator 设 `speed`。作者速度来自 GLB extras，例如灰狼
   `Walk 0.34 / Trot 1.35 / Canter 3.56 / Gallop 8.33 / Stalk 0.11` m/s
   （其余物种数值略有不同，都写在各自的 GLB 里）。要么按这个速度移动，要么
   让动画时间缩放去配合它 —— 两者只取其一。

6. 可选：把 `unity/Runtime/Shaders/LGPFur.shader` 换给动物材质。
   它比 URP Lit 多了三件事：毛卡的冷色边缘光（狼的蓝调来自这里）、
   风动（`_WindStrength`）、湿身（`_Wetness`）。材质贴图槽一一对应，切换不丢贴图。

### 关于动画

glTF 里的动画会被 glTFast 生成为 **AnimationClip**。两种用法：

- **自动**：选中 GLB 的 Animation 页签，勾选 `Import Animation`，Unity 会按
  clip 名（`Idle` / `Walk` / …）生成。再给 `LGPAnimal` 的 Animator 建一个
  Controller，状态名与 clip 名一致，`LGPAnimal.Play("Walk")` 就能直接播。
- **脚本**：`unity/Editor/LGPImport.cs` 的 `BuildPrefabs` 已经把 clip 名单写进
  `LGPAnimal.clips`，策划可以照着批量建状态机。

动画帧率：`Walk/Trot/Canter/Gallop` 30 fps，情绪类 20–24 fps，全部为
原地循环（in-place），位移由移动系统负责。`LGPAnimal.SpeedFor(clip)` 给出
每个步态建议的速度，避免脚滑。

---

## B. UnityGLTF（支持蒙皮 + morph target 的备选）

装 `org.khronos.unitygltf`（UnityGLTF）后同样导入 `Assets/LetsGo/`。
它的材质会生成 `UnityGLTF/PBR Graph`，需要手动：
- 毛卡材质改用 `LGP/Fur` 或 URP Lit + Alpha Clipping；
- 双面打开；
- morph target 会以 `SkinnedMeshRenderer` 的 BlendShape 出现（`fat` / `thin` / `pant`）。

---

## C. 完全手动（不想装插件）

GLB 是标准 glTF 2.0，Unity 原生不认，需要 Blender 中转：

1. Blender 3.6+ → `File > Import > glTF 2.0`，选中 `assets/animals/*.glb`。
2. 导出 FBX（`Selected Objects`，`Apply Transform`，`Y Up`）。
3. Unity 里 FBX 的 Rig 页签选 `Humanoid` 以外 → `Generic`，`Animation Type: Generic`。

---

## 坐标系与单位

- 1 unit = 1 metre，Y 轴向上，模型朝向 **-Z**（Unity 的前方）。
- 所有动物脚底在 y = 0（`Walk` 播到最低点也在地面以上），道具底面在 y = 0，
  可以直接 `SnapToGround()`。
- 导入时 **Scale Factor 保持 1**，不要勾 Convert Units。

## 性能建议

| 用途 | 资产 | 建议 |
|---|---|---|
| 近景主角动物 | `animals/*.glb` | LOD0，毛卡全开 |
| 中景 | 同上 | 关 `fur_card` 子网格（或 LOD1 半分辨率） |
| 远景 / 群体 | 同上 | 只留 `fur` 子网格，删掉 `fur_card` |
| 星球天际线 | `planet.glb` 或内嵌 LOD1 | 距离 > 200 m 用 LOD1 |
| 可玩地面 | `basin_playable.glb` 或 Unity Terrain | 需要物理就用 Terrain |

毛卡每个物种约 4k 顶点级别的卡片，`fur_card` 子网格占总面数约 25%，
关掉它对轮廓影响不大，但省 1/4 的 overdraw。

## 常见问题

**毛卡看起来是白色方块** → 材质没有开 alpha cutout。跑一次
`LET GO → Re-apply import settings`，或手动把 `Alpha Clipping` 打开、阈值 0.42。

**狼不是蓝的** → 换成 `LGP/Fur` 着色器并把 `_RimColor` 保持默认
`(0.42, 0.55, 0.75)`；URP Lit 下贴图本身已经是冷灰蓝，但缺少冷边缘光，
在暖光下会偏中性。

**动画名字丢了** → glTFast 的 Animation 页签没勾 `Import Animation`，
或导入器把 clip 名改写成了 `Armature|Walk`。用 `LGPAnimal.Play("Walk")`
（它会匹配后缀）或手动改 clip 名。

**Terrain 全是同一个贴图** → `biomes_raw.png` 需要接进自定义地形着色器；
内置 Terrain 用 Terrain Layers 手动刷，或用 `LGPTerrain.Build()` 生成的 4 层
素材自己按遮罩刷一遍。
