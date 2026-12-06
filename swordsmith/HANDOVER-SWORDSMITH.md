# Swordsmith 交接文档

给接手的 AI 助手 / 新会话看。**先读完再动代码。**

---

## 0. 一句话

`swordsmith/` 是一套 **53 件冷兵器**的程序化生成武器库：几何、材质、运行时特效、GLB 导出、
预览器、图鉴、自检工具。全部代码是自己写的，`three` 是唯一依赖。

---

## 1. 第一件事：先把渲染环境捞回来

新沙箱里 **`/tmp` 是空的**，而所有渲染脚本都依赖那里的 Chromium。

```bash
cd swordsmith
./render/run.sh setup      # 装 puppeteer-core + 解包 Chromium + 补运行库
./render/run.sh audit      # 53 件全量自检，应该全绿
```

`setup.sh` 做的事：
1. 把 `puppeteer-core@23` 装到 `/tmp/chrometest/node_modules`
2. 用 **`@sparticuz/chromium`** 拿到 Chromium 二进制（175 MB）→ `/tmp/chromium`
3. 用 `apt-get download` + `dpkg -x` 把缺的 `.so` 解到 `/tmp/chromium-libs/root`（不需要 root）
4. 从 `node_modules/three/examples/jsm` 补 `GLTFLoader / OrbitControls / RoomEnvironment`

### 为什么不能直接 `npx puppeteer browsers install`

沙箱只放行 **github.com / registry.npmjs.org / pypi.org**。
puppeteer 的下载地址是 `storage.googleapis.com` → **被拦**。
`@sparticuz/chromium` 的二进制打包在 npm tarball 里，所以能通。

### 如果 setup 失败

| 情况 | 做法 |
|---|---|
| 系统有 chromium | `ln -sf "$(command -v chromium)" /tmp/chromium` |
| 系统缺 `libnspr4/libnss3`（Debian 容器常见） | 把 `/tmp/al2023/lib` 也放进 `LD_LIBRARY_PATH`（`run.sh` 已默认带上）。`apt-get download` 在这种容器里会因无 root 写 `/var/lib/apt/lists` 而失败，别试 |
| 有 playwright | `find ~/.cache/ms-playwright -name chrome` → 软链到 `/tmp/chromium` |
| 完全没有浏览器 | **模型修改照常能做**，但 `thumbs / audit / detail / poster / export` 跑不了 |

`export`（GLB）也依赖浏览器 —— 它是在页面里用 `GLTFExporter` 导的。

---

## 2. 目录与职责

```
swordsmith/
├─ src/
│  ├─ core/
│  │  ├─ cg.js        574 行  几何工具：lathe / sweep / tube / box / torus / ellipsoid /
│  │  │                       ribbonBlade / mergeGeos / ensureNormals / PartBuilder / smoothstep
│  │  ├─ blades.js    469 行  刃身放样。7 种截面：fuller / broadFuller / shinogi / diamond /
│  │  │                       lenticular / flat / singleBevel。血槽与镐线的明暗在这里
│  │  ├─ heads.js     684 行  所有"头"：beardedAxeHead / warAxeHead / spearHead / profileHead /
│  │  │                       ribbonBlade 系列 / 镰刃 / 锤头 / 月牙
│  │  ├─ kits.js      570 行  零件库：europeanGrip / poleHaft / crossguard / pommel / chain /
│  │  │                       trimBand / tassel / lathe 辅助
│  │  ├─ materials.js 307 行  PBR 材质、studioEnv 环境图、installShade(aShade)、installMetalAO
│  │  ├─ textures.js  362 行  程序化贴图（颜色 / ORM / 法线），fbm + worley 噪声
│  │  ├─ effects.js   714 行  特效：光晕 / 粒子 / 拖尾 / 符文环 / 虚空盘 / 裂隙 / 电弧
│  │  └─ builder.js   292 行  buildWeapon / defineWeapon / 材质解析 / 握点 / 刃线 / 导出模式
│  └─ weapons/        6 档共 53 件，每件一个 defineWeapon({...})
│     ├─ legacy.js     419 行  黑铁 11
│     ├─ crafted.js    693 行  名匠 14
│     ├─ arcane.js     563 行  灵力 10
│     ├─ legend.js     429 行  史诗 6
│     ├─ chaos.js      482 行  狂想 6
│     └─ apocalypse.js 443 行  末日 6
├─ preview/
│  ├─ index.html    3D 预览（用源码实时构建，带特效）
│  ├─ glb.html      独立 GLB 查看器（只读 glb/ 或 glb-hq/ 文件）
│  ├─ main.js       预览逻辑 + 调试钩子 window.__*
│  └─ vendor/       three r180 + GLTFLoader / GLTFExporter / OrbitControls / RoomEnvironment
├─ render/          全部是 Node 脚本，用 puppeteer 驱动页面
│  ├─ setup.sh      环境恢复
│  ├─ run.sh        统一入口（带 LD_LIBRARY_PATH）
│  ├─ serve.cjs     静态服务器 :4173，/ 会 302 到 /preview/
│  ├─ shot.cjs      单张出图
│  ├─ thumbs.cjs    批量缩略图 → thumbs/
│  ├─ sheet.cjs     三视角接触表
│  ├─ sheetall.cjs  全量接触表 → /tmp/contact-*.png
│  ├─ detail.cjs    单件 6 机位微距 → details/
│  ├─ poster.cjs    53 件总览大图 → poster.png
│  ├─ catalog.cjs   生成 catalog/index.html + WEAPONS.md
│  ├─ export.cjs    GLB 导出 → glb/ 或 glb-hq/
│  └─ audit.cjs     全量自检
├─ glb/             53 个 GLB，无贴图，24 MB
├─ glb-hq/          53 个 GLB，带 256px 贴图，55 MB
├─ thumbs/          53 张 720×900 缩略图
├─ details/         5 件武器的 6 机位微距对照
├─ catalog/index.html
├─ poster.png
├─ glb-report.json  每件的字节数 / 质量 / 全长 / 握点
├─ README.md        用户向文档
├─ GLB.md           GLB 两档说明
├─ WEAPONS.md       53 件数据表（catalog.cjs 生成，别手改）
└─ HANDOVER-SWORDSMITH.md   本文件
```

---

## 3. 命令速查

```bash
cd swordsmith
./render/run.sh setup                      # 一次性环境恢复
./render/run.sh serve                      # :4173 预览
./render/run.sh audit                      # 全量自检（改完必跑）
./render/run.sh thumbs                     # 全部缩略图（约 2 分钟）
./render/run.sh thumbs --ids a,b           # 只渲这几件
./render/run.sh detail --id xxx            # 单件 6 机位微距
./render/run.sh poster                     # 53 件总览
./render/run.sh sheet                      # 5 张接触表 → /tmp
./render/run.sh export                     # → glb/（无贴图）
./render/run.sh export --textures          # → glb-hq/（256px 贴图）
./render/run.sh catalog                    # 重建 catalog + WEAPONS.md
```

**改完任何模型/材质，必须跑 `audit`。** 它查五件事：
1. 控制台警告 / 错误
2. 空网格（包围盒为 null）
3. **孤立零件**（某块网格离所有其他网格都 > 3.5 cm）
4. NaN 顶点
5. 高度是否在 0.15–3.5 m

顺带查 53 个 GLB 是否都存在、容器头是否合法。

---

## 4. 数据结构（加一件新武器要写什么）

在对应档位的文件里追加：

```js
defineWeapon({
  id: 'my-weapon',                    // kebab-case，唯一，= GLB 文件名
  name: '中文名', nameEn: 'English Name',
  tier: 'iron' | 'forged' | 'arcane' | 'legend' | 'chaos' | 'apocalypse',
  tierName: '黑铁' / '名匠' / ...,
  type: '双手剑',                     // 形制
  origin: '某地',
  mass: 1.55,                         // kg
  palette: ['#a', '#b', '#c'],
  lore: '一句设定',
  grip: [0.05, 0.30],                 // 握把在模型 +Y 上的区间
  fx: { /* 可选：aura / particles / trail / runes ... */ },
  build({ spec, matFor }) {
    return {
      bladeGeo,   // 刃身几何，或 null（全走 parts）
      parts,      // [PartBuilder, ...]
      extras,     // [{ geo, matKey }] 可选
      edgeCurve,  // 可选，不给就从 bladeGeo 抽
      materials: { 'my-key': { kind: 'steel', color: '#...' } },
    };
  },
});
```

### 坐标约定（重要）

- 单位 **米**，武器沿 **+Y** 生长，刃口朝 **+Z**
- `build` 返回的是**模型坐标**；`buildWeapon` 会算包围盒和握点
- `grip.point` 是握把中心（模型局部坐标）

### 材质槽规则（踩过坑）

- **`parts[].matKey` 和 `extras[].matKey` 才会查 `spec.materials`**
- **`bladeGeo` 永远用 `blade` / `spec.bladeMat`**，不查 `spec.materials`

所以想让自定义材质生效，就把几何放进 `parts`。

---

### 20. **`lathe(profile, {segments: 8})` 不是八角柱**

`segments` 是圆周细分段数，8 段得到的仍是个圆（而且看起来像蜡笔）。
要做真正的多边形棱柱（八角棍、六角柄）用
`new THREE.CylinderGeometry(r, r, h, 8, 1)`，再 `rotateY(π/8)` 让平面正对镜头。
`nunchaku` 的第一版就是错在这里。

### 21. **金属小件的颜色不由 `color` 决定**

铜箍、铁箍这类大面积反射的小件，基色几乎被环境反射盖掉；把 `color` 调到近白，
成品仍然偏暗偏绿。要它更亮，调 `envMapIntensity` / `roughness`，或者干脆换形状
让高光落在上面。别在 `color` 上反复试（`nunchaku` 试了两轮）。

## 5. 硬知识（这些都是踩过的坑，别再踩）

### 几何

1. **横扫的弯刃不能用 `sweep()`** —— 截面会跟着路径扭转 → 自交 → 出现折片。
   用 `ribbonBlade()`（沿中心线展开）或 `radialBlade()`。

2. **斧头不能是一块平板**。真实斧身是楔形（斧眼 50 mm → 刃口 1 mm）。
   `beardedAxeHead` 按"离刃口距离"重新分配厚度。

3. **`beardedAxeHead` 生成的斧头本身左右对称**。再做 clone + 镜像 = **完全重合**，
   视觉上糊成一团。要做双刃就各取一侧，或用 `scale(1,1,-1)` + **翻转索引**。

4. **要绕某个点旋转，必须三步**：
   ```js
   g.translate(-px, -py, 0);  g.rotateZ(a);  g.translate(px, py, 0);
   ```
   只写 `rotateZ` 是绕原点转，零件会跑到别处（双剑交叉踩过）。

5. **lathe 几何沿局部 +Y 生长**。想把一段接到世界角度 `a`，要 `rotateZ(a - π/2)`，
   不是 `a + π/2`（三节棍踩过，bbox 看着连上了但实际有缝）。

6. **手搓几何必须有 `normal` 属性**。`computeVertexNormals()` 在缺 normal 的
   `BufferGeometry` 上是**空操作**，结果是整片死白。`mergeGeos` 里有 `ensureNormals` 兜底。

7. **`trimBand()` 返回的是 `PartBuilder`，不是几何**。
   `band.add(trimBand(...))` 会得到空几何（大马士革铭文踩过）。
   现在 `PartBuilder.add` 会自动解包并 warn，但别依赖它。

### 材质与光照

8. **`environmentIntensity` 别开太大**。1.9 会把金属压成一片灰白，0.85 才有高光带和暗部。

9. **金属"黑洞"（最隐蔽的一个）**
   细长的平面刃身**正对镜头**时，反射方向恰好落在环境图下半球（暗区）→ 整片变黑。
   太刀 / 薙刀 / 长刀全中招，而缩略图上看不出来。
   修法（已做，别撤）：
   - `studioEnv` 加"天穹底光"（地平线以上整个半球铺柔光）
   - 赤道附近补三盏灯（正后方 + 左右）
   - `blade` 材质 `envMapIntensity 2.6`（其他金属 1.25）

10. **血槽 / 镐线的明暗带不能用硬阈值**。
    环与环之间采样点不一定落在带内 → 相邻环跳变 → 近看一道**锯齿脏痕**。
    用 `smoothstep` 软过渡（`blades.js` 已改，别退回 `wNrom > 0.58 && < 0.72`）。

11. **暗色材质（黑曜石）在大面积刃身上会变成黑洞**，换亮钢 + 低粗糙度。

12. **aShade 顶点属性是"手工感"的来源**。锻打锤痕、血槽、刃口研磨带、缠绳压痕
    都烘在里面。别把它当装饰删掉。

### 导出

13. **GLB 两个版本**：
    - `glb/` 无贴图 24 MB —— 靠 `COLOR_0` 顶点色撑场
    - `glb-hq/` 带 256px 贴图 55 MB —— 近景和预览一致
    - 512px 是 145 MB，`--512` 才开

14. **`aShade` → glTF 标准 `COLOR_0`**。glTF 不认识 `aShade`，导出时不转的话
    顶点色就丢了。`builder.js` 的 `aShadeToVertexColor()` 负责转，只在 `exportMode` 下跑。

15. **`stripTextures` 必须设 `vertexColors = true`**，否则几何里带着顶点色、
    材质却不采样，等于白导。

16. **`resetMaterials()`**：改贴图分辨率后不清材质缓存，导出的还是旧图
    （HQ 从 2.6 MB 降到 0.94 MB 靠的就是这一步）。

### 预览

17. **根路径 `/` 必须 302 到 `/preview/`**。直接返回 `index.html` 的话，
    页面里的 `main.js` / `vendor/` 是相对路径 → 会请求 `/main.js` → 404 →
    canvas 停在 `300×150`、一件武器都不加载。（"看不到模型"的真正原因）

18. **默认机位 `cz=0`**（刃面正对镜头）。`cz=±π/2` 是刀背朝前，128 cm 的剑
    薄成一根针，第一眼会以为模型坏了。

19. **默认不自动旋转**。自动转的话第一眼经常撞上侧面。

---

## 6. 当前状态

### 已完成
- 53 件，六档：黑铁 11 / 名匠 14 / 灵力 10 / 史诗 6 / 狂想 6 / 末日 6
- `audit` 全绿：0 警告 / 0 空网格 / 0 孤立零件 / 0 NaN / 0 缺 GLB
- GLB 两档导出，`glb-report.json` 含质量/长度/握点
- 预览器、GLB 查看器、图鉴、总览海报、5 份细节对照
- 环境恢复脚本 `setup.sh` 实测可跑

### 质量分层（自己评估的结果）

**扎实**：iron-longsword、excalibur-oath、claymore、gladius、katar、katana-sakura、
damascus-scimitar、tachi-raikiri、guandao、war-scythe、reaper-scythe、bone-scythe、
double-glaive、trident-poseidon、gear-hammer、fire-axe、rail-lance、gunbai-tessen、
chakram-wheel、zweihander、chainsaw-sword、scrap-sawblade、rad-mace、
viking-bearded-axe、kusarigama、san-jie-gun、ember-greatsword、thunder-fang、frost-axe

**偏弱**（形状对但没记忆点，或细节不足）：
> 2026-12-04：`seax` 已修（加宽刃根、楔形护手、铁箍与骨柄头，凑近看成立）。
> 2026-12-04：`nunchaku` 已修（真八角棱柱、贴合的铜口金与铜帽、棉绳）。
- `twin-gold-blades` — 已改成真交叉，但配色偏素
- `paper-umbrella-sword` — 伞面出来了，伞尖偏短
- `blood-moon` — 护手那圈尖刺太细，看不清
- `moon-shadow` — 双刃的方向感弱
- `fuel-chopper` — 刃身偏薄，像菜刀
- `san-jie-gun` — 纯木棍，没有金属件，名匠档里显得素（nunchaku 已改，可照它的做法）

### 没做的
- 动画（拔刀 / 收刀 / 挥砍轨迹）
- 音效
- 手柄 / 触屏的视角预设
- `glb-hq/` 用 external .bin + 共享贴图（现在每件各存一份 steel 贴图，能再省一半）

---

## 6.5 量测脚本（改金工前先量，别靠眼睛）

`render/detail.cjs` 只给图。要数值（每块网格的包围盒）用这段临时脚本，
它打开预览页后读 `window.__current()`，能直接看到刃根 y、刃宽 z、柄的 x：
`/tmp/measure-seax.cjs`（复制改 `?id=` 即可）。**金工贴合全靠这组数字**，
此前 seax 的护手连续三版都浮在刃外，就是因为没量。

## 7. 建议的下一步（按性价比排序）

1. **把偏弱的那 8 件挨个跑 `detail`，逐个修。** 这是最直接的品质提升。
2. **`glb-hq/` 共享贴图**。现在同一张 steel 贴图在 53 个文件里各存一份，
   改成 external `.bin` + 一个共享 `textures/` 目录，55 MB 能降到 25 MB 左右。
3. **给每件补 `lore` 和 `origin`**（数据结构里有字段，部分为空）。
4. **动画**。哪怕只做一套通用的「握持 + 挥砍」，价值也比再加 10 件武器高。

---

## 8. 别做的事

- ❌ **别删 `installMetalAO`** —— 金属没有垂直 AO 会发飘。
- ❌ **别把 `environmentIntensity` 调回 1.9** —— 会把所有金属压成灰白。
- ❌ **别把血槽改回硬阈值** —— 近看会有锯齿。
- ❌ **别让 `/` 直接返回 `index.html`** —— 会 404 掉 `main.js`。
- ❌ **别用 `git add` 把 `node_modules` 或 `/tmp` 带进来**。
- ❌ **别在不跑 `audit` 的情况下提交模型改动**。
- ⚠️ **`swordsmith/` 现在 91 MB**（`glb-hq/` 占 55 MB）。要再往里加大二进制前先想清楚。

---

## 9. 一句话给接手的人

> 这是一套**程序化**武器库，不是从 DCC 工具导出的资产。
> 每个细节都是代码算出来的 —— 所以改形状 = 改代码，不是改模型文件。
> 改完一定要跑 `audit`，并且**凑近看**（`detail`），只看缩略图会漏掉一半问题。
