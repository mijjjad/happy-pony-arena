# Swordsmith — 53 件冷兵器（模型 + 特效）

给物理剑斗用的武器库。**不需要改你游戏里的任何代码**：模型是标准 GLB，
特效是独立图层，拿走就能用。

![武器图鉴](thumbs/katana-sakura.png)

---

## 一、先看东西

| 想干什么 | 打开 |
|---|---|
| 逛图鉴（53 件缩略图） | `catalog/index.html`（双击即可，无需服务器） |
| 查数据表（质量/长度/握长） | `WEAPONS.md` |
| 一件件转着看 3D | `preview/index.html`（需要起个静态服务器，见下） |
| 直接拿模型 | `glb/<id>.glb` |

起预览服务器：

```bash
cd swordsmith
node render/serve.cjs          # http://127.0.0.1:4173/preview/index.html
```

预览页操作：拖动旋转、滚轮缩放、`← →` 换武器、`空格` 暂停自动旋转。
URL 参数：`?id=katana-sakura` 直接定位，`?nofx=1` 关掉特效只看模型。

---

## 二、做了什么

### 六档递进（你定的梯度）

| 档位 | 数量 | 定位 | 例子 |
|---|---|---|---|
| 黑铁 `iron` | 11 | 纯材质与形制，一点光都不给 | 黑铁长剑、维京斧、汉环首刀、英式钩镰枪、大太刀 |
| 名匠 `forged` | 14 | 做工与花纹，仍靠反光说话 | 大马士革弯刀、德意志焰形剑、罗马短剑、大身枪、瑞士长戟 |
| 灵力 `arcane` | 10 | 第一层特效：光晕、粒子、拖尾 | 樱吹雪、霜之脇差、烬火大剑、雷牙巨斧、血月弯刀 |
| 史诗 `legend` | 6 | 完整特效语言 + 独有奇观 | 誓约胜利之剑、噬魂镰、坠星巨剑、黄金双刃 |
| 狂想 `chaos` | 6 | 花样：会动的机关、反常识结构 | 链锯剑、双头战刃、齿轮锤、纸伞刀、战轮 |
| 末日 `apocalypse` | 6 | 废土重铸、发光发热的极端 | 骨镰、废铁锯刃、轨道长枪、辐射锤、燃油砍刀 |

合计 **53** 件，覆盖 30+ 种真实冷兵器形制（长剑 / 大剑 / 弯刀 / 太刀 / 打刀 /
胁差 / 短剑 / 刺剑 / 匕首 / 战斧 / 钩镰 / 长戟 / 偃月刀 / 薙刀 / 枪 / 矛 /
镰 / 锁镰 / 双钩 / 三叉戟 / 战锤 / 晨星 / 狼牙棒 / 战轮 / 卡塔尔 /
双节棍 / 三节棍 / 军配扇 / 铁扇 / 伞刀 …）。

### 每件都有的东西

- **真实截面放样**：不是扁片。镐造（shinogi）、中脊（diamond）、血槽（fuller）、
  楔形斧身、透镜形刃 —— 侧光一扫，刃口有高光线，刀背有厚度阴影。
- **aShade 顶点细节**：锻打锤痕、血槽、刃口研磨带、缠绳压痕都烘进顶点属性，
  低面数也能看出手工感。
- **重量感**：质量（0.42–5.4 kg）、重心、握点位置都写在 `spec` 里，
  甩起来的手感靠这三样，不靠模型本身。
- **特效图层**：光晕（6 种模式）、粒子（9 种预设）、斩击拖尾、符文环、
  虚空盘、裂隙、电弧。全部是加色混合的独立网格，可以单独开关。

### 特效是真的在动，不是贴图

- 光晕：屏幕朝向的 billboard，随时间脉动，宽度随离刃柄的距离收放。
- 拖尾：只在**挥砍瞬间**出现（`swing` 参数驱动），静止时不显示——
  静态截图里那种“灰色楔形”的毛病已经修掉了。
- 粒子：CPU 模拟，受重力/浮力/湍流，不是一直播的循环贴图。

---

## 三、怎么接进你的游戏

### 1. 模型（GLB）

```js
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
const gltf = await new GLTFLoader().loadAsync('/assets/weapons/katana-sakura.glb');
const weapon = gltf.scene;
```

约定（所有 53 件一致）：

- 单位 **米**，武器沿 **+Y** 生长，刃口朝 **+Z**。
- 轴心（pivot）在整体包围盒中心而不是握把 —— 挥砍时请按 `glb-report.json`
  里的握点自己挂到手骨骼上，别直接把轴心当握点。

`glb-report.json` 的每条长这样：

```json
{
  "id": "katana-sakura",
  "bytes": 883196,
  "mass": 1.15,
  "length": 0.974,
  "grip": { "point": { "x": 0, "y": 0.15, "z": 0 }, "y": 0.15, "length": 0.26 },
  "name": "樱花打刀 · 时雨",
  "tier": "arcane",
  "type": "打刀"
}
```

`grip.point` 是握把中心（模型局部坐标），`grip.length` 是可握长度。
挂到手骨骼：

```js
const meta = report.byId[id];                 // glb-report.json
const pivot = new THREE.Group();              // 你的手部节点
weapon.position.sub(new THREE.Vector3(meta.grip.point.x, meta.grip.point.y, meta.grip.point.z));
pivot.add(weapon);
```

（`grip.length` 用来判断双手/单手，长剑 0.25 m ≈ 单手，长戟 0.6 m ≈ 双手。）

### 2. 特效（不是 GLB 的一部分）

特效依赖 shader 和每帧 tick，不适合烘进 GLB。两个选择：

**A. 直接用源码（推荐）** —— 特效和模型共用一套物理约定，开箱就是对的：

```js
import { buildWeapon } from './src/core/builder.js';
import './src/weapons/legend.js';       // 注册表

const w = buildWeapon(legendSpec, { fx: true });
w.raw          // THREE.Group：直接 add 到场景
w.mass         // kg
w.length       // m
w.grip         // { point: Vector3, y, length }
w.fx.group     // 特效图层（可以单独 visible=false）
w.fx.update(t, dt, swing);
```

`swing` 是 0→1 的挥砍强度，拖尾只在 `swing > 0.1` 时出现。

**B. 只要模型 + 自己写特效**：删掉 `fx: true`，用 `w.raw` 即可。

### 3. 换肤 / 换材质

每件武器都有 `materials` 槽位，改颜色不用碰几何：

```js
const spec = getSpec('katana-sakura');
spec.materials['fabric-pink'] = { kind: 'fabric', color: '#7fd0ff' };
```

`kind` 决定贴图与 PBR 参数：`steel / iron / damascus / brass / gold / wood /
leather / fabric / bone / obsidian / filigree / scale / meteor / steelDark / blade`。

---

## 四、目录结构

```
swordsmith/
├─ glb/                 53 个 GLB（每个 52–952 KB，共 20 MB）
├─ thumbs/              53 张缩略图（720×900，透明背景）
├─ catalog/index.html   图鉴（离线可开）
├─ preview/             3D 浏览器（三分量灯 + 转台 + 存档截图）
├─ src/
│  ├─ core/
│  │  ├─ cg.js          几何工具：lathe / sweep / tube / mergeGeos / PartBuilder
│  │  ├─ blades.js      刃身放样（7 种截面）
│  │  ├─ heads.js       斧/矛/镰/锤/月牙——所有"头"的生成器
│  │  ├─ kits.js        护手、柄、缠绳、剑首……零件库
│  │  ├─ materials.js   摄影棚环境、PBR 材质、金属 AO、宝石
│  │  ├─ effects.js     光晕/粒子/拖尾/符文环/裂隙/电弧
│  │  └─ builder.js     组装：几何 + 材质 + 握点 + 刃线
│  └─ weapons/          六档定义（legacy/crafted/arcane/legend/chaos/apocalypse）
├─ render/
│  ├─ serve.cjs         静态服务器（0.0.0.0:4173）
│  ├─ shot.cjs          单张出图（--id --out --w --h --nofx）
│  ├─ thumbs.cjs        批量缩略图（--ids a,b 或全量）
│  ├─ sheet.cjs         三视角接触表
│  ├─ catalog.cjs       生成 catalog/index.html
│  └─ export.cjs        批量导出 GLB
└─ glb-report.json      每件的字节数、质量、长度、握点
```

---

## 五、重新生成

```bash
cd swordsmith

./render/run.sh serve      # 预览服务器（http://0.0.0.0:4173）
./render/run.sh audit      # 自检：空网格 / 孤立零件 / NaN / GLB 完整性
./render/run.sh thumbs     # 全部缩略图（约 2 分钟）
./render/run.sh thumbs --ids katana-sakura,odachi    # 只重渲这几件
./render/run.sh export     # 全部 GLB + glb-report.json
./render/run.sh export --ids katana-sakura           # 单件
./render/run.sh catalog    # 重建 catalog/index.html 和 WEAPONS.md
./render/run.sh sheet      # 5 张接触表 → /tmp/contact-*.png
```

`run.sh` 只是把无头 Chromium 需要的 `LD_LIBRARY_PATH` 带上，你也可以直接 `node render/xxx.cjs`。

渲染依赖无头 Chromium + SwiftShader（软件 WebGL2），不挑显卡。

**改完模型一定要跑 `./render/run.sh audit`** —— 它会抓到几类静默失败：
空几何（`PartBuilder` 收到 `undefined`）、零件飘在半空、NaN 顶点、GLB 损坏。

---

## 六、几个实现上的坑（已修，记下来免得再踩）

1. **横扫的弯刃不能用 `sweep()`**：截面会跟着路径扭转 → 自交 → 出现折片。
   改用 `ribbonBlade()`（沿中心线的平面法向展开）或 `radialBlade()`。
2. **斧头不能是一块平板**：真实斧身是楔形（斧眼 50 mm → 刃口 1 mm）。
   `beardedAxeHead` 现在按"离刃口距离"重新分配厚度。
3. **手搓几何一定要有 normal 属性**：`computeVertexNormals()` 在缺 normal 的
   BufferGeometry 上是空操作，结果是整片死白。`mergeGeos` 里有 `ensureNormals` 兜底。
4. **`environmentIntensity` 别开太大**：1.9 会把金属压成一片灰白，
   0.85 才有高光带和暗部。
5. **拖尾是挥砍状态驱动的**，不是常显；截图模式下必须藏起来。
6. **暗色材质（黑曜石）在大面积刃身上会变成黑洞**，换成亮钢 + 低粗糙度。
7. **别把「对称的一整片」再镜像叠加**：`beardedAxeHead` 生成的斧头本身左右对称，
   再 clone+镜像一次会完全重合，视觉上糊成一团（霜巨人之斧踩过）。要做双刃就各取一半。
8. **`trimBand()` 返回的是 PartBuilder，不是几何**。`band.add(trimBand(...))` 会得到
   一个空几何 —— 现在 `PartBuilder.add` 会自动解包并警告，但别依赖它。
9. **绕某个点旋转要三步**：`translate(-p)` → `rotateZ` → `translate(+p)`。
   只写 `rotateZ` 是绕原点转，零件会跑到别处（双剑交叉踩过）。

---

## 七、还没做的

- 每件的动画（拔刀/收刀/挥砍轨迹）—— 现在只有静态模型 + 状态驱动的特效。
- 声音。
- 手柄/触屏适配后的视角预设（现在是固定 3/4 机位）。

---

## 八、两个 GLB 版本（重要）

| 目录 | 贴图 | 单件 | 53 件 | 用在哪 |
|---|---|---|---|---|
| `glb/` | 无 | 59–1159 KB | 24 MB | Web / 移动端 / 要秒加载 |
| `glb-hq/` | 3–12 张 256px PNG | 355–1671 KB | 55 MB | 近景质感 / 单机 / 过场 |

`glb/` 只有纯色材质 + 顶点色 `COLOR_0`，**凑近看刃身是平的**。
要贴图细节（拉丝钢、大马士革纹、皮革、木纹）就用 `glb-hq/`。

两个版本都带 `COLOR_0` 顶点色 —— 锻打纹、血槽暗带、刃口研磨带的明暗都烘在里面，
任何引擎自动乘进反照率，你不需要做任何事。

详见 [`GLB.md`](GLB.md)。

**独立的 GLB 查看器**（只读文件，不经过武器库源码）：

```
/preview/glb.html                 # 看 glb/
/preview/glb.html?dir=glb-hq      # 看 glb-hq/
```
