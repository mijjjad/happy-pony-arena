# 撒手 · LET GO — 星球与资产制作管线

这个文件夹是《撒手》的**美术资产生产线**：一个纯 Python（numpy + Pillow，
无 Blender、无 GPU）的程序化建模 / 贴图 / 绑定 / 动画 / 导出管线，输出可以直接
拖进 Unity 的 GLB 与贴图。

一切都能重建：`python3 -m tools.build_all` 会用几秒钟到两分钟生成下面的全部
内容（除了 4K 贴图，那是可选的慢档）。

```
letsgo-planet/
├── assets/                  ← 交付物（可以直接拷进 Unity；不入库，可重建）
│   ├── animals/             6 个物种 GLB + manifest.json
│   ├── props/               12 个道具族 GLB + props_index.json
│   ├── planet/              星球网格、可玩盆地、高度图、生物群系遮罩
│   └── textures/            皮毛图集、道具材质、植物图集、地形材质
├── tools/                   生成器源码（见下）
├── preview/                 three.js 实时预览页（浏览器直接开）
├── unity/                   Unity 侧：皮毛着色器、导入后处理器、运行时组件
├── thumbs/                  评审用接触表与三种世界状态的场景渲染
└── docs/                    资产清单与设计说明
```

---

## 1. 物种（6）

| id | 中文 | 拉丁名 | 三角面 | 关节 | 动画 | 文件 |
|---|---|---|---|---|---|---|
| `wolf` | 灰狼 | *Canis lupus* | 39.4k | 29 | 20 | 4.8 MB |
| `deer` | 赤鹿（母） | *Cervus elaphus* | 30.9k | 29 | 20 | 4.1 MB |
| `fox` | 赤狐 | *Vulpes vulpes* | 27.7k | 29 | 20 | 3.9 MB |
| `bear` | 棕熊 | *Ursus arctos* | 35.5k | 29 | 20 | 4.3 MB |
| `hare` | 野兔 | *Lepus europaeus* | 23.6k | 29 | 20 | 3.5 MB |
| `boar` | 野猪 | *Sus scrofa* | 30.4k | 29 | 20 | 3.8 MB |

每个 GLB 内含：蒙皮网格（体表 / 壳层毛卡 / 耳 / 眼 / 爪 / 鼻 / 须）、
骨骼、20 条动画、4~5 张内嵌贴图、blend shapes（`fat` / `thin` / `pant`）。

**动画清单**（全部 20 条，命名在 GLB 的 extras `lgp_clips` 里也有）：
`Idle` `Alert` `Stare` `Graze` `Sniff` `Feed` `WaitFeed` `Walk` `Trot` `Canter`
`Gallop` `Stalk` `Circle` `Lunge` `Bite` `Howl` `Threat` `Pant` `Rest` `Death` `Drag`
（`Graze` / `Feed` / `WaitFeed` 只对草食种有意义，播放在游戏逻辑里判断即可）

**步态速度**：每条步态动画都写了它对应的地面速度（`lgp_gait_speed`，
例如灰狼 Walk 0.34 / Trot 1.35 / Canter 3.56 / Gallop 8.33 m/s），
由「一个循环里脚掌撑地期间走过的距离 = stride」反算。Unity 里
`LGPAnimal.PlayGait()` 用它自动给 Animator 设时间缩放；预览页也用同一份数据，
所以两者都不会滑步。

**狼是按需求做的冷色调**：底毛 `#59616d` 石板灰，背鞍 `#272e3a` 蓝黑，
腹侧与口鼻 `#c2c4c2` 冷白，配冷色边缘光。其余物种取自真实参考图的配色。

## 2. 道具（12 族 / 33 件）

```
trees    tree_dead_a/b/c, tree_living_a/b/c
shrubs   shrub_a/b, bush_dead_a/b
grass    grass_dry, grass_lush            （alpha 卡片，成组撒）
ground   fern_a, mushrooms
water    reed_bed, water_trough, well_pump
rocks    rock_a/b, boulders, stone_mossy
logs     log_fallen, stump
feeding  feed_pile, grain_bag, auto_feeder, salt_lick
shelter  hide_shelter, observe_post
fence    fence
camera   camera_trap, photo_camera
anomaly  glyph_plank
```

每件都在 `props_index.json` 里带 `footprint`（米）、`height`、`states`
（`dry` / `restored` / `anomaly`）、`tags`（`interactive`、`attracts:wolf,deer…`、
`buildable`、`water_source`、`photograph_spot`、`horror` …），以及：

- `lgp_size` —— `S` 手持尺度 / `M` 可放置 / `L` 地标（按高度分级，可手写覆盖）；
- `lgp_variants` —— 同一件东西在别的世界状态下的对应件（`tree_dead_a ↔
  tree_living_a`、`bush_dead_a ↔ shrub_a`、`grass_dry ↔ grass_lush`、
  `rock_a ↔ stone_mossy`），运行时可以原地交叉淡入而不是重新撒点。

同一份元数据也写进 GLB 节点的 extras（字符串形式，逗号分隔，glTFast 不会把
数组塞进 `userData`），Unity 侧 `LGPProp` 组件直接读，`LET GO → Build prefabs`
会按 footprint 生成 BoxCollider 并把状态 / 标签 / 尺级 / 变体填好。

## 3. 星球

- 半径 150 m 的球体（1 单位 = 1 米），`assets/planet/planet.glb`
  —— 7.5 万顶点 / 14.8 万三角面，逐顶点上色，另含 LOD1。
- `basin_playable.glb`：可玩盆地的方形瓦片（约 64 m 见方），逐顶点上色。
- `heightmap_r16.png`（1024²，16 位）：整颗星球的等高线（等距圆柱投影）。
- `biomes_raw.png`：RGBA = 岩石 / 枯草 / 草甸 / 淤泥 权重（整颗星球）。
- `basin_heightmap_r16.png`、`basin_splat.png`（193²）：**盆地瓦片自己那帧**的
  高度与刷层权重，和 `basin_playable.glb` 逐顶点对应，Unity Terrain 用这两个。
- `planet_meta.json`：半径、高程范围、生境注记、盆地尺寸。

地貌包含：干涸湖盆、环形山群、两道山脉带、一条蜿蜒峡谷、玩家开局的有遮蔽盆地。

## 4. 三种世界状态

| 状态 | 地面 | 植被 | 设施 |
|---|---|---|---|
| `dry` | 龟裂黏土 / 尘土 | 枯树、枯灌、枯草簇 | 隐蔽棚、投喂点、瞭望台（半荒废） |
| `restored` | 草甸 / 苔藓 / 落叶 | 阔叶树、灌木、蕨、蘑菇、芦苇 | 水槽、自动投喂器、围栏、观察相机 |
| `anomaly` | 灰烬 | 扭曲的枯树（放大、扭转） | 刻着眼睛的木板 |

`thumbs/scene_dry.png`、`scene_restored.png`、`scene_anomaly.png` 是同一盆地在
三种状态下的布置预览（默认俯角 26°、span 34 m，地面颜色按状态区分）。

要给策划看「真」效果，用 `python3 -m tools.serve` 打开 `preview/`：那边的光、
阴影和贴图都是 PBR 的。软件光栅器只用来判断密度、比例与构图——它把
alpha 卡片按几何法线打光，所以草簇在评审图里会偏暗，实际引擎里不会。

## 5. 浏览器预览

`preview/` 是一个不需要构建的 three.js 页面：载入真正的 `basin_playable.glb`、
六个动物 GLB 和十二个道具族，在浏览器里走三种世界状态、播放动画、点地面放道具。

```bash
cd letsgo-planet
python3 -m tools.serve            # → http://localhost:8080/preview/
```

- 绑定 `0.0.0.0`，所以沙箱 / 局域网预览都能直接打开（`tools/serve.py` 只做静态
  文件 + 正确的 `.glb` / `.js` MIME，没有别的魔法）。
- 左侧切换世界状态、按族浏览道具（显示尺寸级、可用状态、占地、变体），选中后
  点地面就能放置；拖动旋转、滚轮推近，`1`–`6` 跳到某只动物。
- 布局刻意和 `tools/render_scene.py` 对齐，所以浏览器里看到的和评审图是一回事。
- 道具是族 GLB 里节点的 `clone(true)`，共享几何体；切换世界状态只销毁克隆，
  不要 `geometry.dispose()`（会把缓存一起弄没，之后放的全是空的）。
- 「动物散步」按钮让六只动物随机选 Walk / Trot：**按 GLB 里作者速度移动、
  动画 1 倍速播放**，用来肉眼确认没有滑步。
- `preview/vendor/` 里是 three.js r169 的 `three.module.min.js`、
  `GLTFLoader.js`、`OrbitControls.js`、`BufferGeometryUtils.js`（MIT），
  用 importmap 直接引用，不需要 npm。

## 6. 放进 Unity

见 `docs/UNITY_IMPORT.md`。最短路径：

1. 装 **glTFast**（`com.unity.cloud.gltfast`），URP 工程。
2. 把 `assets/` 复制成 `Assets/LetsGo/`。
3. 把 `unity/Runtime/` 与 `unity/Editor/` 复制进同一个 `Assets/LetsGo/`。
4. 菜单 **LET GO → Re-apply import settings**，再 **Build playable terrain**。

## 7. 重建

```bash
cd letsgo-planet
python3 -m tools.build_all                 # 全部（贴图 + 动物 + 道具 + 星球）
python3 -m tools.build_all --skip-tex      # 只重建模型（快）
python3 -m tools.build_all --only wolf     # 单个物种
python3 -m tools.thumbs                    # 评审接触表 → thumbs/
python3 -m tools.serve                     # 浏览器预览 → :8080/preview/
python3 -m tools.render_scene --state restored
python3 -m tools.validate_main assets/animals/wolf.glb   # GLB 结构自检
```

依赖：`numpy`、`Pillow`。没有别的。

## 8. 代码结构

| 文件 | 作用 |
|---|---|
| `tools/geom.py` | `MeshBuilder`：按材质分组的顶点 / 面 / 颜色容器 |
| `tools/glb.py` | 手写 glTF 2.0 / GLB 写入器（网格、蒙皮、动画、贴图、extras） |
| `tools/mathx.py` | 向量 / 四元数 / 矩阵 |
| `tools/loft.py` | 脊椎放样 `BodySweep`、通用 `Loft`、`ellipsoid`、单调三次插值 |
| `tools/layout.py` | 皮毛图集分区（躯干 / 头 / 腿 / 尾）与 UV 映射 |
| `tools/texgen.py` | 皮毛、眼睛、道具材质、植物图集、地形材质、贴图压缩 |
| `tools/rig.py` | 骨架定义与蒙皮权重 |
| `tools/animal.py` | 肌肉 lobe、毛卡生成、脚部 IK、morph target |
| `tools/anim.py` | 步态状态机与关节动画曲线 |
| `tools/build_animal.py` | `AnimalBuilder`：从 spec 组装一只动物 |
| `tools/export.py` | 动物 GLB 导出与材质表 |
| `tools/species/*.py` | 每个物种的数值 spec（比例、骨骼锚点、毛区） |
| `tools/noise3.py` | 3D 值噪声 / fbm / ridged（地形） |
| `tools/planet/tri_planet.py` | 星球高度场、逐顶点着色、GLB 与贴图导出 |
| `tools/world/props.py` | 每个道具的程序化构建 |
| `tools/props_registry.py` | 道具清单：族、尺寸、状态、标签 |
| `tools/prop_export.py` | 道具 GLB 导出 |
| `tools/scene.py` | 盆地采样、道具撒点、场景组装 |
| `tools/render_scene.py` | 三种状态的场景渲染 |
| `tools/thumbs.py` | 全部资产的评审接触表 |
| `tools/serve.py` | 预览用的静态服务器（`.glb` MIME、绑定 0.0.0.0） |
| `tools/raster2.py` | 软件光栅器（预览用，支持逐像素采样贴图与 alpha 裁剪） |

## 9. 已知边界

- 毛卡是 2D 卡片而不是 strand：实时开销低、能随时切换，但近景极限拉近能看到
  卡片边缘。需要毛发级细节时在 Unity 里接 HDRP/Hair 或加一层 shell pass，
  数据（毛区参数）都在 spec 里。
- 动画是程序化关键帧，没有动作捕捉的微表情；`Pant` / `Threat` / `Howl` 是情绪
  曲线而不是面部 blend shape 组合。
- `assets/`、`thumbs/` 不进版本库（见 `.gitignore`）：60 MB 的 GLB/PNG 由
  `tools/` 在几分钟内重建，评审图同理。
- 星球是「美术尺度」的球体（半径 150 m），不是真实行星；进入游戏时用
  `basin_playable.glb` 或 Unity Terrain 承载玩法区域，整颗球只做天际线。
