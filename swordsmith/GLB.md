# GLB 交付说明

两个版本，按场景选：

| 目录 | 贴图 | 单件 | 53 件合计 | 适用 |
|---|---|---|---|---|
| `glb/` | 无（纯色 + 顶点色 COLOR_0） | 59–1159 KB，中位 441 KB | 24 MB | **首选**：Web / 移动端 / 要秒加载 |
| `glb-hq/` | 3–12 张 256px 内嵌 PNG（颜色 / 法线 / ORM） | 355–1671 KB，中位 1058 KB | 55 MB | 近景质感 / 单机 / 过场动画 |

## 顶点色 COLOR_0

两个版本都带。原本是自定义顶点属性 `aShade`（锻打纹、血槽暗带、刃口研磨带的明暗），
导出时转成 glTF 标准 `COLOR_0`，任何引擎都会自动乘进反照率 —— 你不需要做任何事。

值域 0.62–1.00，均值约 0.95。所以它提供的是**细微明暗起伏**，不是大块颜色。

## 两版的差距

`glb/` 没有贴图，凑近看刃身是平的 —— 只有几何法线 + 顶点色撑场。
`glb-hq/` 有完整的拉丝钢 / 皮革 / 木纹 / 大马士革纹，近看和预览页基本一致。

> 判据：**游戏镜头会不会靠近刃身？** 会 → 用 glb-hq。只在第三人称远处看到 → glb 够用。

## 独立的 GLB 查看器

`preview/glb.html` 直接读 GLB 文件，显示网格 / 顶点 / 三角面 / 材质 / 贴图统计。
用它验证「拿到手的东西」长什么样 —— 不经过武器库源码，只经过文件本身。

```
/preview/glb.html                       # 看 glb/
/preview/glb.html?dir=glb-hq            # 看 glb-hq/
/preview/glb.html?dir=glb-hq&id=katana-sakura
```

## 重新导出

```bash
cd swordsmith
./render/run.sh export                     # → glb/（无贴图）
./render/run.sh export --textures          # → glb-hq/（256px 贴图）
./render/run.sh export --textures --512    # 512px，画质更好、体积约 4 倍
./render/run.sh export --ids katana-sakura # 单件，自动合并进 glb-report.json
```

## 已知取舍

- 贴图是**程序化生成后内嵌**的 PNG。同一张 steel 贴图会在每件里各存一份。
  想再压：改成 external .bin + 共享贴图目录，能再省一半左右。
- `--512` 版本 53 件约 145 MB，没默认开启。
