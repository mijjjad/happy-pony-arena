# 《三国 · 铁血誓》终版打包、实机验收与 B 站上传 AI 交接总册（v9.9.2 / V9.0 浴血战损版）

> **给下一位 AI Agent 的首读入口**：如果你被要求把本项目打包、真机/真网页测试、优化收尾或正式上传到 **哔哩哔哩 Toy（B站网页互动平台）** / **itch.io**，请**先完整读完本文件**，再按需查阅同目录辅助文档。  
> **文档位置**：`docs/RELEASE-HANDOFF-FOR-AI.md`  
> **更新日期**：2026-12-07 ｜ **当前版本**：`V9.0「浴血 · 铁衣」`（基于 `v9.9.1` `5b7f0e9` 新增：P0 骑战贴身对许褚视角抖动根治、P0 武器表面物理附着动态血迹系统 `WeaponBloodController`（`56×112` 30Hz 流场 + 甩血掉滴 + 振血保留干涸包浆 + 4 类武器分布，移除悬浮 `bloodStrip` −1 DC）、P0 名将渐进式事件驱动战损与克制面部血痕 `HeroDamageController`（懒加载 `512×512` 面部画布 + 眼眉鼻口/眼罩禁区 + 络腮胡上半脸优先 + 金属/布料/皮革分材质 `uHdSpots[8]` + 破甲三层非金属内衬/保底发冠）、千军 InstancedMesh 零额外 DC 渐进染色、P1 赵云 3D 下颌/下巴骨相重构；3 轮无头 Chromium 实拍截图与 0 WebGL/Console 报错验收通过）  
> **Git 仓库**：`mijjjad/happy-pony-arena` ｜ **工作分支**：`arena/958147c5-happy-pony-arena`（基于 `c58f489f`，PR #8 OPEN，请勿擅自合并 `main`）

---

## 0. 仓库文档导航（先知道去哪找资料）

| 路径 | 定位与用途 |
| :--- | :--- |
| **`docs/RELEASE-HANDOFF-FOR-AI.md`**（本文件） | **唯一权威发布与交接总手册**：怎么玩、怎么测、怎么打包 ZIP、怎么传 B 站 Toy、核心红线与后续打磨建议 |
| `docs/BILIBILI-TOY-RELEASE-PLAN.md` | B 站 Toy 商业化、SDK 接入（排行榜/战报卡/三连外观/云存档）与内容冷启动方案 |
| `docs/IRON-VOW-HANDBOOK.md` | 游戏世界观、系统玩法、兵器/名将/奇谋完整设定手册 |
| `docs/ARCHITECTURE.md` | 整体代码架构与模块划分 |
| `docs/TRAPS.md` | 历史踩坑记录（与本文件第 7 节配合阅读） |
| `docs/HANDOFF.md` / `docs/ROADMAP.md` | 历史阶段交接与长期路线图 |

> **⚠️ 切勿提交到 Git 的目录/产物**：
> - `image-search/`（23 张未追踪参考图，代码 0 引用）
> - `sword-arena/dist/`、`sword-arena/release/*.zip`（已被 `.gitignore` 忽略，本地随时一键重建）
> - `swordsmith/glb/` 等大二进制产物
> - **注意远端 `origin/main`**：存在未合并提交 `0ef9530`（`新三人配音/`）、`a61c3b1`（`关羽.mp3`），但 425 条切分后的轻量 MP3 语音**已完整内置**于 `sword-arena/public/voice/`（`7.17 MB`），打包无需再去切原始大音频。

---

## 1. 当前成品快照（V9.0 实测通过）

| 指标 | 实测结果 | 平台限制 |
| :--- | :--- | :--- |
| 解包目录 `sword-arena/dist/` | **`16.00 MB`**（**`602`** 文件） | Bilibili Toy `≤ 140 MB`；itch.io `≤ 500 MB` / `≤ 1,000` 文件 |
| 扁平根目录上传包 `sword-arena/release/three-kingdoms-iron-vow-toy.zip` | **`13.76 MB`**（`609` 条目，`index.html` 直接位于根目录，SHA-256 `207645b4332923dbe280dd49242eacb147cc786f04fefaaacad04e664e69a803`） | Bilibili Toy / itch.io 均支持 |
| 最新 JS / CSS 主包 | `dist/assets/index-BQhd0qOW.js`（`1,088.73 kB`，gzip `350.33 kB`）、`index-TnqT_4hT.css`（`343.56 kB`，gzip `154.39 kB`） | `base: './'` 纯相对路径 |
| 瘦身中文字体（`woff2`） | `4.98 MB`（`154` 切片，`2,026` 唯一码位，**`0` 个旧 `.woff`**） | 零外部 CDN |
| 空间武将语音（`mp3`） | `7.17 MB`（`425` 条：长坂坡 141 / 关羽 68 / 吕布 79 / 张飞 58 / 张辽 79） | 全部相对路径 `./voice/...` |
| 入口 HTML `dist/index.html` | `47.84 kB`（gzip `12.57 kB`） | 远低于 256 KB 预检阈值 |
| `tsc --noEmit` & `npm test` | **0 错误 / 全绿**（9 兵器 `springBounceVel = 0.000000`、`425/425` 语音、6 战役、14 名将、53 神兵） | — |
| 天空盒与光影实拍 | **纯黑天空 `0%`**（v9.9 实测 `meanSkyDiff = 3.89` 动态流云，虎牢关/长坂坡/逍遥津/樊城雷暴闪云均已肉眼验收） | 0 console error / 0 shader error |
| 额外 Draw Call 开销 | 仅 **`+1` 实例化 DC**（`tk_sky_birds` ×14 战鸦）；天空流云/水面波纹/马匹毛皮均 **`+0` DC**（`tk_ground_mist` 已移除，`GTAOPass` 跳过透明网格） | — |

### v9.8「惊鸿 · 破晓」新增模块与一键回滚说明
- **电影级开战摇臂俯瞰**（`src/fx/battleIntroDirector.ts`）：六大战役首次开战播放 2.39:1 宽银幕二次贝塞尔俯瞰（`4.3s`；防眩晕舒适模式降为 `2.6s` 平稳推移），附纪年、书法大字、竖排朱红印章与七言对联，点击/任意键瞬跳。QA 钩子：`isIntroActive()`、`skipIntro()`、`scrubIntro(tSec)`。
- **「孤刃一闪 · Standoff Duel」BETA**（`src/fx/standoffDirector.ts`）：对马岛风格 × 三国名将拔刀对峙，支持 **主菜单/点将台五将连斩试炼**（华雄 → 张辽 → 夏侯惇 → 许褚 → 吕布）与 **战中 `[J]` 键向 42m 内最近敌将发起对峙**；含蓄势按刀、真实 3D 虚晃假动作、3D 投影刀尖金芒 + `斩` 字提示、毫秒反应计时与 `localStorage` 纪录（`tk_standoff_best_ms_v1` / `tk_standoff_best_clear_v1`）、黑泽明单红留色交叉斩 + 针状墨血粒子，以及可导出/右键保存的 **`1200×675` 宣纸水墨战功纪念卡 PNG**。QA 钩子：`startStandoff('gauntlet'|'battle_duel')`、`debugStandoffPhase(...)`、`cancelStandoff()`、`isStandoffActive()`。
- **6 战役程序化环境音景 + 打击微闪避**（`src/audio/forgeAudio.ts`）：零外链音频实现关隘暮风、黎明林风、官渡营火噼啪爆裂、潼关寒风、逍遥津江浪、樊城雨幕 + 远雷（`playDistantThunder`），以及 160ms 打击微闪避（`triggerImpactDuck`）与对峙专属心跳/虚晃/清鸣/断魂斩音效。
- **氛围粒子升级 + 防眩晕闪电柔化**（`src/fx/dynamicWeather.ts`）：沿用单次 1-DC `Points` 增加每粒子 `vertexColors`（虎牢关金光暮尘 + 火星、长坂坡桃花瓣），`comfortMode` 下樊城闪电亮度自动柔化至 `×0.25`。
- **第一人称战术准星与键位**（`src/ui/hud.ts` / `src/style.css` / `index.html`）：刀尖甜点距离光环（`.ch-in-range`/`.ch-sweet`）、四向低饱和受击/招架威胁弧、完美弹反金色 **`反`** 字窗徽标、Boss 血条自动隐藏顶部新手条防遮挡；新增 **`[J]` 孤刃一闪**、**`[F9]` 映画净屏（`[U]` 别名）**。
- **CG 与对峙防穿模清场机制**（`src/scene/tkBattlefield.ts` `setCinematicClean` + `src/main.ts`）：播放水墨处决 CG（`ExecutionCinematicDirector`）或「孤刃一闪」对峙（`StandoffDuelDirector`，含战中 `[J]`）时，自动临时隐藏 `physWorld.group`（投石车、床弩、云梯、油罐、兵器架、拒马木箱）、动态攻城冲车 `ramGroup` 与据点光环，并将舞台锚定于远离城墙/桥梁/冲车道的开阔中轴校场（处决 `x=0, z=14, stageYaw=0`，四周 `>22m` 无障碍；对峙 `x=0, z=26..32`），结束后完整复原可见性。
- **安全回滚**：两套导演系统均为独立文件 + `try/catch` 隔离挂载。如需临时关闭 BETA 功能，只需隐藏 `#btn-standoff-title` / `#btn-standoff-council` / `#btn-hud-standoff` 并在 `main.ts` 移除 `battleIntro.start(...)` 与 `KeyJ` 调用即可零副作用退回 v9.7 体验。

---

## 1.5 发布页硬件配置与性能要求（可直接复制到 B 站 Toy / itch.io 简介）

> 以下档位直接对应游戏内置 `src/render/deviceProfile.ts` 自动识别逻辑、`GFX_PRESETS` 与 `ARMY_SCALE_SPECS` 兵力档位（**首次打开自动匹配，无需玩家手动调参**）。

### 电脑端（PC / Mac · WebGL2 浏览器）

| 档位 | 目标体验与自动预设 | 显卡（GPU） | 处理器（CPU） | 内存（RAM） |
| :--- | :--- | :--- | :--- | :--- |
| **最低配置**（可流畅运行） | `30–60 FPS` · **低画质 `low`**（关阴影/AO/泛光，DPR `1.0`，`流畅 600实兵`） | 核显/入门独显：Intel UHD 630 / Iris Xe、AMD Vega 核显、GTX 750 Ti / 1050 / MX250 | 4 核及以上（i3-8100 / R3 2200G 同级） | 8 GB |
| **推荐配置**（官方默认体验） | **稳 `60–120 FPS`** · **中画质 `medium`**（`1024` 静态+武将阴影、泛光+锐化、无 GTAO，DPR `1.25`，`千军 1000实兵`，实测约 `~930–1,180 DC`） | GTX 1060 / 1660 / RTX 2060 / 3060 / 4060、RX 580 / 6600 / 7600、Intel Arc A580/B580、Apple M1–M4 基础款 | 6 核及以上（i5-10400 / R5 3600 / Apple M1 同级） | 8–16 GB |
| **高配 / 极致画质** | **电影级 `60+ FPS`** · **高/极致 `high`/`ultra`**（`2048` 全军实时阴影 + 半分辨率 GTAO 环境光遮蔽 + 泛光，DPR `1.5–1.75`，`千军 1000`～`史诗 1800实兵`，实测约 `~2,240 DC` / `2.19M` 面） | RTX 3070 Ti / 3080 / 4070 / 5060+、RX 6800 / 7700 XT / 7800 XT / 9070+、Apple M2–M5 Pro / Max | 8 核及以上（i5-13600K / R7 5800X 同级） | 16 GB |

- **浏览器要求**：支持 **WebGL2** 且已开启**硬件加速**（推荐 Chrome 100+ / Edge 100+ / Safari 16+ / Firefox 100+；禁用硬件加速退回软件渲染会显著掉帧）。

### 手机 / 平板端（触屏版 · B 站 App 内置 WebView / Safari / Chrome）

| 档位 | 目标体验与自动预设 | 芯片 / GPU 参考 | 运行内存（RAM） | 系统 / 浏览器 |
| :--- | :--- | :--- | :--- | :--- |
| **最低配置**（可玩门槛） | `30–45 FPS` · **移动省电 `mobile`**（DPR `1.0`、关动态阴影/AO/泛光、`轻阵 240实兵 + 320远景`，语音按需懒加载） | 骁龙 778G / 865、天玑 8100、麒麟 990、Apple A13（iPhone 11 / iPad 9） | **6 GB**（iOS 4 GB 起） | Android 10+（Chrome/WebView 100+）/ iOS 15+ |
| **推荐配置**（丝滑 `60 FPS`） | `50–60 FPS` · **移动/低中画质**（横屏 `844×390` 实测约 `~947 DC`，流畅触屏双摇杆与「孤刃一闪」） | 骁龙 8 Gen 2 / 8 Gen 3 / 8 Elite（Adreno 740+）、天玑 9200 / 9300 / 9400（Immortalis）、Apple A16 / A17 Pro / A18（iPhone 14 Pro / 15+）或 M 系列 iPad | **8 GB+**（iOS 6 GB+） | Android 12+ / iOS 16+ |

### 网络、存储与平台通用说明
- **免下载安装**：整包解包仅 **`15.84 MB`**（压缩包 **`13.65 MB`**），首屏核心 JS/CSS + 瘦身字体约数 MB，425 条武将语音（`7.17 MB`）在手机端采用**按需懒加载**，Wi-Fi 或 4G/5G 数秒即可进入。
- **游玩建议**：手机端强烈推荐**横屏游玩**（竖屏已自动放宽垂直 FOV 至 `72°` 兜底）；若在轻薄本或老机型遇到偶发掉帧，可在右上角「画面设置」切换低画质或减小兵力规模，游戏也内置 `autoTune` 自动稳帧与「防眩晕舒适」开关。

---

## 2. 如何运行并玩到最新版

环境要求：**Node.js ≥ 20**（单测使用 `--experimental-strip-types`，建议 Node 22+）。

```bash
# 1. 进入前端工程目录并安装依赖（首次运行）
cd sword-arena
npm install

# 2A. 开发模式（改代码实时热更新）
npm run dev
# 访问 http://localhost:5173/

# 2B. 游玩“正式打包最新版”（推荐！与上传 B 站完全一致）
npm run build:toy
npm run preview
# 访问 http://localhost:5173/
```

### 强推：用“子路径模式”模拟真实 B 站 Toy 环境
B 站 Toy（`bilibili.com/toy/<slug>/index.html`）与 itch.io CDN 都把游戏挂载在**二级子路径**下。很多本地 `localhost:5173/` 正常的网页，一传上去就白屏，就是因为写了 `/assets/...` 或 `/voice/...`。用下面一段命令即可 100% 复现子路径：

```bash
cd sword-arena
node -e "
const http=require('http'),fs=require('fs'),path=require('path');
const dist=path.resolve('dist'),prefix='/toy/iron-vow/';
const mime={'.html':'text/html;charset=utf-8','.js':'application/javascript','.css':'text/css','.woff2':'font/woff2','.mp3':'audio/mpeg','.jpg':'image/jpeg','.png':'image/png'};
http.createServer((req,res)=>{
  const u=decodeURIComponent(req.url.split('?')[0]);
  if(u==='/'||u==='/toy/iron-vow'){res.writeHead(302,{Location:prefix});return res.end();}
  if(!u.startsWith(prefix)){console.error('ROOT ESCAPE:',u);res.writeHead(404);return res.end('404');}
  const f=path.resolve(dist,u.slice(prefix.length)||'index.html');
  if(!f.startsWith(dist)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){console.error('404:',u);res.writeHead(404);return res.end('404');}
  res.writeHead(200,{'Content-Type':mime[path.extname(f)]||'application/octet-stream'});
  fs.createReadStream(f).pipe(res);
}).listen(4173,'127.0.0.1',()=>console.log('Subpath test: http://127.0.0.1:4173/toy/iron-vow/'));
"
```
打开 `http://127.0.0.1:4173/toy/iron-vow/`，按 `F12` 盯住 **Network** 与 **Console**：只要终端没打印 `ROOT ESCAPE:` 或 `404:`，就说明所有 JS/CSS/字体/贴图/425 条语音在子路径下全部安全。

### 快捷 URL 参数（测试神器）
- `?mode=desktop` — 强制电脑键鼠版
- `?mode=mobile` — 强制手机触屏轻阵版（省电直出 `DirectFastPath` + 240 人规模 + 虚拟摇杆）

---

## 3. 如何一键打包与校验（产出可上传产物）

```bash
cd sword-arena

# 1. 一键瘦身字体 + TS 类型检查 + Vite 打包 + Toy 预检
npm run build:toy

# 2. 在 build:toy 基础上，额外打一个“扁平根目录”上传 ZIP（含 SHA-256 指纹与根 index.html 校验）
npm run pack:toy
# 产物：sword-arena/release/three-kingdoms-iron-vow-toy.zip（~13.6 MB）

# 3. 跑完整物理与兵法/语音自动化单测
npm test
```

> **最常见上传翻车点（已由 `pack:toy` 自动避免）**：
> 手动右键压缩 `dist` 文件夹时，容易打成 `dist/index.html`（多套了一层目录），导致上传后 404 白屏。**正确 ZIP 结构必须打开第一层就是 `index.html`**：
> ```text
> three-kingdoms-iron-vow-toy.zip
> ├── index.html
> ├── assets/
> └── voice/
> ```
> `scripts/pack-toy-zip.mjs` 已强制 `cwd: distDir` 打包并用 Python `zipfile` 断言 `"index.html" in names`、路径长度 `≤ 240`、无 `..` 或前导 `/`。

`scripts/verify-toy-package.mjs` 会自动检查：
1. 总体积 `≤ 140 MB`（同时提示 itch.io `1,000` 文件上限）
2. `0` 个旧 `.woff` 冗余字体（`scripts/build-slim-fonts.mjs` 会自动扫描源码全部中文字符并生成 `src/assets/fonts-slim.css`，只打包实际用到的 `woff2` 切片）
3. `index.html`、CSS、JS 中**零**根路径绝对引用（`"/assets/..."`、`"/voice/..."`）
4. `index.html` 中**零**外部 `http(s)://` CDN 脚本/样式（防止被 Toy 沙盒 CSP 拦截）
5. `index.html` 体积 `< 256 KB`
6. 移动端刘海屏 `viewport-fit=cover` 存在

---

## 4. 真网页 / 真机测试必跑清单

### A. 桌面浏览器（Chrome / Edge，建议 16:9 + 21:9 + iframe 嵌入各测一遍）
1. **标题页 & 点将大帐**：点击 7 位有声名将（关羽/赵云/吕布/张飞/张辽/夏侯惇/许褚）试听语音 → 确认首击后音频正常解锁、字幕 `#voice-subtitle` 与音频同步。
2. **天空与光影回归**：进入虎牢关，360° 环顾 + 仰望天顶与落日 + 切换至官渡/潼关/长坂坡/逍遥津/樊城 → **绝不能出现黑色圆洞、色块星星、死黑地面或过曝发白**。
3. **高画质档位（如 RTX 3060/4060/5070）**：右上「画面设置」确认默认进入 `high`（2048 全阴影 + 半分辨率 GTAO + Bloom），切换 `ultra` 流畅无报错；确认 `autoTune` 在菜单/大帐期间不会误降阴影。
4. **防眩晕舒适模式**：在「画面设置」勾选「防眩晕舒适」，刷新页面确认状态持久化（`tk_comfort_mode_v1`），挥刃/奔跑/受击时步行晃动归零、震屏/FOV 缩放明显柔化、边缘无色差。
5. **iframe 滚轮隔离**：把子路径页面嵌进一个可滚动的父 HTML `<iframe>` 里测试：**战斗中滚轮切将、沙盘中滚轮缩放时，外层父页面不能跟着上下滚动**（`wheel` 监听已加 `{ passive: false }` + `e.preventDefault()`）。
6. **核心战斗 & 处决 CG**：
   - 无 Pointer Lock 悬停挥刃、LMB 重挥、RMB 突刺、`[E]` 弹反、`[F]` 锁将、滚轮/`[N]` 切将、`[X]` 战技、`[H]` 上马冲锋、`[TAB]` 3D 沙盘调兵、`[R]` 水墨奥义处决 CG。
   - 连续触发 2–3 次处决 CG，确认结束后军阵/武将恢复可见、HUD 恢复不透明、无报错。
   - 在 `Console` 可用 `window.__TK_QA__.getPerfSnapshot()` 查看 `calls`、`triangles`、`geometries`、`textures`。

### B. 移动端浏览器 / B 站 App 内嵌 WebView（iOS Safari + Android Chrome + BiliApp）
1. **自动触屏识别**（或手动点顶部「电脑键鼠版 ⇄」/ `?mode=mobile`）：
   - 验证横屏（如 `844×390`）与竖屏（如 `390×844`）布局不遮挡核心视野。
   - **文案检查**：所有提示条、上马提示、锁将/切将提示应为触屏文案（`左摇杆`、`点/划「斩」`、`点「切」`），不出现 `WASD` / `[TAB]` / `RMB` / `晃动鼠标`。
2. **手势与防误触**：左摇杆移动 + 右屏滑动转向（验证「反转上下视角」开关），长按「刺」不弹出浏览器选中文本/右键菜单。
3. **音频解锁**：iOS Safari 首次点击后声音与 MP3 语音均能播放。
4. **发热与掉帧**：默认进入 `mobile` 档（`DirectFastPath` 直出、无 FBO 切换、`imShadow` 单 DC 接触阴影、240 人规模），连续战斗 5 分钟观察流畅度。

> **AI 自动化调试钩子**：运行时暴露 `window.__TK_QA__`（支持 `setFreezeRaf(true)`、`stepUpdate(dt)`、`renderNow()`、`setBattle(id)`、`applyGfxPreset(preset)`、`setControlMode('mobile'|'desktop')`、`setPlayerPosForQA(x, z)`、`playExecution(style, sec)`、`cancelExecution()`、`getPerfSnapshot()`）。注意在 Puppeteer 下**不要**对 `setViewport` 传 `isMobile: true`（会重建 WebGL 上下文），请改用 `setControlMode('mobile')`。

---

## 5. 如何上传到哔哩哔哩（及其他 H5 平台）

> 截至 2026 年底，**Bilibili Toy**（`bilibili.com/toy`，2026 年 6 月开启内测）是 B 站最契合纯前端 HTML/JS/WebGL 作品的站内发布平台（UP 主权限需在 B 站内测开放范围内）。

### 路径一（首选）：Bilibili Toy 官方 Agent Skill + CLI（`github.com/bilibili/toy`）
官方仓库 `https://github.com/bilibili/toy` 提供了标准 `skills/toy` 技能包（含 `SKILL.md` 与零依赖静态预检脚本 `toy_doctor.py`）：

1. **给下一位 AI 安装官方 Skill**（支持 50+ 主流 Agent）：
   ```bash
   # 交互式安装
   npx skills add bilibili/toy
   # 或指定单个 Agent（例如 claude-code / codex）
   npx skills add bilibili/toy -a claude-code
   npx skills add bilibili/toy -a codex
   ```
   （若使用 DeepSeek Harness，也可安装官方插件 `dsh plugin --profile web add https://github.com/bilibili/toy/releases/latest/download/bilibili-dsh-toy.tgz`。）
2. **严格遵守官方安全闸门（AI 必读）**：
   - **所有 AI CLI 调用一律带 `--json`**（人类可读表格格式不稳定）。
   - **先跑本地预检**（`npm run pack:toy` + 官方 `toy` CLI / `toy_doctor.py`），有 `ERROR` 必须先修，**注意实际单包上限以账号/服务端返回为准**（当前包仅 `13.65 MB` ZIP / `15.84 MB` 解包，极具余量）。
   - **严禁一步直接提审！** 带包体的 `create` / `update` **先不加 `--yes`** 执行，拿到 **`preview_url`** 交给人类 UP 主在 PC + B 站 App 真机打开检查。
   - **包体指纹锁**：生成预览链接后到正式提审前**不要再改动包内文件**，否则内容指纹不一致会被拒绝，必须重新预览。
   - **显式确认后提审**：拿到人类明确回复「确认提交」后，用**完全相同的参数 + `--yes`** 重跑提交审核。

### 路径二：Bilibili Toy 网页管理端手动上传
1. 运行 `cd sword-arena && npm run pack:toy`。
2. 在 Toy 创作者管理后台新建作品，上传 `sword-arena/release/three-kingdoms-iron-vow-toy.zip`（或按后台要求上传 `dist/` 目录）。
3. 准备上架素材：
   - **标题**：`三国·铁血誓`（副标题：`物理刀剑 × 千人沙盘`）
   - **16:9 高清封面**：建议实拍「虎牢关夕阳城楼 + 吕布/关羽/张飞」或「水墨猩红处决一闪」+ 简洁大字
   - **3–4 张实机截图**：虎牢关落日攻城、长坂坡晨雾草甸、官渡火夜、3D 沙盘布阵 / 手机触屏横屏
   - **一句话操作说明**：键鼠挥刃 + 手机触屏双模式自适应、免下载即点即玩
4. 在私密预览链接验证无误后提交审核；过审后将 Toy 专属链接挂到 B 站视频简介 / 动态 / 置顶评论。

### 审核合规自查提醒
- **零外链 / 零 UGC**：所有字体、音频、贴图全部本地打包，无第三方 CDN、无玩家自由上传内容，对审核非常友好。
- **血腥/断首敏感度预案**：水墨奥义处决 CG 中包含 stylized 断首/墨血演出。**若首审被审核员反馈画面过激**，下一位 AI 可在 `executionCinematic.ts` 中快速增加一个默认开启的“写意墨血 / 柔和断刃”开关（隐藏 `severedHeadGroup` 并把猩红改为玄墨金光），不伤核心演出即可快速复审通过。
- **配音版权/素材合规**：提交前请由 UP 主本人确认 7 位名将 425 条 MP3 语音的使用授权符合平台条款。

### 备选发布通道
- **itch.io（最适合海外/公开试玩链接）**：新建项目 → Kind of project 选 **HTML** → 直接上传 `sword-arena/release/three-kingdoms-iron-vow-toy.zip`（`13.65 MB`、`600` 解包文件，远低于 500 MB / 1,000 文件上限），勾选 Fullscreen button & Mobile friendly。注意 Linux CDN 文件名**严格区分大小写**。
- **B 站小游戏（`miniapp.bilibili.com/small-game-doc/`）**：这是另一套小程序 Runtime（偏 Cocos/Laya/Unity 导出），需注册小游戏开发者账号、配置域名白名单与启动埋点，**不要**与 Bilibili Toy（标准浏览器 HTML5 iframe）混淆。

---

## 6. 深度体验诊断与 v10 进阶打磨建议（手感 · 舒适度 · 氛围 · 性能）

> 结合 *Mount & Blade II: Bannerlord*、*Chivalry 2*、*Half Sword* 等第一人称物理近战代表作经验，以及 2026 第一人称防眩晕研究与 Three.js WebGL2 性能工程，以下是当前 **v9.7 已做到位** 与 **最值得下一轮冲刺（按 ROI 排序）** 的坦诚评估：

### 当前已达标的亮点（请保留）
- **物理挥刃框架**：240Hz 生物力学刀剑执行器，9 类兵器质量/转动惯量分层清晰、`aBrake` 零回弹（`springBounceVel = 0.000000`）、`+Z` 统一刃口朝向、`edgeRoll` 零翻转抖动、True Frame-1 Hitstop（`0.015x` 肉感顿帧）与 53 件 `@swordsmith` 程序化神兵。
- **天空与物理光影（v9.6–v9.7 重构）**：光学无穷远天空盒 + `scene.background` 兜底（6 大战役全 `0%` 黑洞）、圆形针尖星点、双层云与丁达尔光束、保亮度 sRGB 冷暖分离调色、`29.5°` 黄金时刻 3/4 侧光（`~2.8:1` 日照/阴影比）、单次阴影图更新（消除 `GTAOPass` 双倍阴影渲染）、1-DC 实例化平行接触阴影 `imShadow`。
- **双端一体化与舒适度**：单包自适应电脑键鼠 & 手机触屏（`15.84 MB`），`64°` 垂直 FOV（16:9 约 `96°` 水平 FOV，处于 `90–100°` 黄金防晕区间；竖屏自动放宽至 `72°`），内置「防眩晕舒适」持久化开关（含闪电柔化 `×0.25` 与平稳开场运镜），平滑地面法线（`normalScale 1.12`）。

### 最值得下一轮优先提升的 8 个短板（按“玩家体感 / 开发成本”排序）

| 优先级 | 维度 | 当前现状/短板 | 具体可落地改法（参考行业标杆） |
| :---: | :--- | :--- | :--- |
| **P0** | **HUD 呼吸感与视野舒适度** | 虎牢关开战前 5 秒顶部居中堆叠较多条栏（比分栏 + 幕次条 + 据点标 + 引导胶囊 + 战报条 + 靠近敌将时的 Boss 血条），会部分压住正前方「虎牢关」城楼牌匾。 | ① 当 Boss 血条出现时自动折叠/上移据点提示或引导胶囊；② 战报/引导合并为单通道轻量 Toast；③ 可选「极简沉浸 HUD」快捷键（如 `[F9]`），极利 B 站 UP 主录视频封面！ |
| **P0** | **受击/弹反方向可读性（*Chivalry 2* / *Bannerlord*）** | 第一人称混战中，玩家很难像第三人称那样察觉侧后方敌兵/弓箭偷袭，或第一时间判断敌将变招方向（左挥/右挥/下劈/突刺）。 | ① 屏幕准星外圈加 4 向低饱和弧形**来袭预警指示器**（红=不可挡/破防，金=可弹反窗口，白=侧后方箭矢/近战擦身）；② 敌将蓄力高光色按「可弹反/重击」做更明确的音画区分（清脆铜鸣 + 刀尖闪点）。 |
| **P1** | **先手与防反节奏（Initiative / Riposte）** | 弹反成功后虽有慢动作与伤害加成，但新手在人群中常因不清楚“现在该反击了”而错失窗口。 | 参考 *Chivalry 2*：完美弹反后给 **`0.45s` 自动格挡反击窗口（Riposte）**，准星短暂亮金色「反」字弧光 + 反击第一刀加速出鞘且略微推开周围杂兵，1vX 爽感翻倍。 |
| **P1** | **切换战役的剩余显存增长** | `ExecutionCinematicDirector` 稳态泄漏已归零（`delta = 0`），`armySystem.dispose()` 也已清理实例化几何体；但反复切换战役仍会增长约 `~200–300` 个几何体（及 6 套氛围贴图缓存）。 | 排查 `HeroGeneralAgent.dispose()`（坐骑/盾牌/旗帜）、`DynamicWeatherSystem.dispose()`（雨雪粒子 `BufferGeometry`）与 `tkBattlefield.ts` 局部未挂进 `group` 的临时几何体，并把 `tkMaterials` 氛围贴图缓存限制为最近 2 个战役（省移动端 30–60 MB RAM）。 |
| **P1** | **高画质 Draw Calls 降本** | `high` 档（含 `GTAOPass`）当前约 `2,243 DC`（`medium` 约 `928 DC`，`mobile` 约 `947 DC`）。`GTAOPass` 的双倍阴影图已消除，剩余开销来自 `GTAOPass` 法线 pass 逐 mesh 重绘及部分未合批动态物件。 | ① 用 `/tmp/profile_dc.mjs` 思路打印按 `mesh.name` / 材质分组的 DC Top 20；② 旗杆、拒马、火盆、树木等静态装饰进一步合批或转 `InstancedMesh`；③ `mobile` 档把草丛/远处旗帜做更激进的距离剔除，目标压到 `< 450 DC`。 |
| **P1** | **战场氛围层次与听觉纵深** | 视觉上 6 张图的落日/晨雾/火夜/雪原/江雾/暴雨氛围已经很强，但长时间战斗时环境“活感”还能更上一层。 | ① 为 6 种天气增加柔和的**低频环境音底**（峡谷朔风、火夜噼啪木炭、雪原寒风、江畔潮声、樊城雨雷）与命中时短暂 `120ms` 背景音闪避（audio ducking），让金铁交鸣更通透不吵耳；② 增加战场低空浮尘/战马扬尘粒子带，让黄金时刻逆光更有空气透视感。 |
| **P2** | **第一人称距离感与挥刃舒适度** | 第一人称近战（尤其长杆兵器如青龙偃月刀/丈八蛇矛）新手容易挥空（“以为砍到了其实差 0.4m”）。 | 准星中心点在**敌人进入当前兵器有效甜点射程**时，从暗淡米白柔和转为亮金微扩（无需文字，一秒建立距离肌肉记忆）；增加可选**独立 FOV 滑块（58°–78° V-FOV）**与**第三人称骑马视角切换**。 |
| **P2** | **Bilibili Toy SDK 留存与传播** | 当前为纯单机 `localStorage` 存档。 | 按 `docs/BILIBILI-TOY-RELEASE-PLAN.md` 接入可选封装 `src/platform/biliToySdk.ts`（非 B 站环境静默降级）：① 虎牢关速通/连斩/弹反**排行榜**；② 水墨处决画 + 战绩 + 二维码**一键战报卡**（评论区晒图裂变最强利器）；③ 关注/三连解锁**纯外观刀鞘/披风**（绝不锁武将与数值）。 |

---

## 7. 关键代码红线（踩过的坑，千万别改回去！）

1. **绝不把 `camera.far` 压低到小于天空/远山半径**：v9.5 曾设为 `340/270/235` 直接把 `r=540` 天空球裁出巨大旋转黑洞。现已固定为 `860`（桌面）/ `640`（`low`）/ `560`（preview）/ `520`（`mobile`），且 `scene.background` 必须同步 `fogConfig.color`。
2. **天空盒不要用 `gl_Position.z = clip.w * 0.9999`**：在 `near=0.06, far=860` 的非线性深度下 `NDC z=0.9999` 反推 `z_eye≈500m`，会反过来裁掉远山。继续保持 `mat3(viewMatrix) * (dir * 20.0)` + `depthTest: false` + `depthWrite: false` + `renderOrder: -1000`。
3. **自定义天空 `ShaderMaterial` 必须保留 `#include <tonemapping_fragment>` 与 `#include <colorspace_fragment>`**：否则移动端 `DirectFastPath`（绕过 `EffectComposer`）天空色差/过暗。
4. **`PostFX` `GradeShader` 在 `OutputPass` 之后（sRGB 显示空间）运行**：
   - `setMood()` 与 `triggerImpactFlash()` **必须**传 `THREE.LinearSRGBColorSpace` 给 `THREE.Color.setHex(hex, THREE.LinearSRGBColorSpace)`！否则 Three.js r170 默认把 hex 转线性，`0xc0cce4` 变成 `0.527` 再乘到 sRGB 画面上会把整个桌面端暗部压黑 **-2 档（75% 线性损失）**！
   - 保持 `GradeShader` 中的**保亮度冷暖分离归一化**（`preserve = smoothstep(0.22, 0.56, tintLum)`），这样正常调色不压暗，且“奥义一闪”低亮度冲击闪屏依然有效。
5. **保持 `renderer.shadowMap.autoUpdate = false` + `PostFX.render()` 帧首置 `needsUpdate = true`**：Three.js `GTAOPass.renderOverride()` 内部会再调一次 `renderer.render(scene, camera)`；不关 `autoUpdate` 会导致 `high`/`ultra` 每帧白白渲染两次 2048×2048 阴影图。
6. **外围大悬崖 `cliffCoords`（`|x| >= 98m`）保持 `castShadow = false`**：否则在 `29.5°` 黄金时刻低角度侧光下，西侧 40–54m 峡谷崖壁会把整片可游玩校场与南城墙吞进一整块平坦大阴影里。所有城墙、箭楼、墩台、云梯、松树、场内巨石、拒马、战马、武将、士卒保持 `castShadow = true`。
7. **`autoTune` 仅在 `this.mode === 'playing'` 激活**：防止启动编译或菜单切换的偶发帧抖把高端显卡的阴影/GTAO 永久降级。
8. **`groundMat.normalScale` 勿拉回 `(2.35, 2.35)`**：在 `29.5°` 侧光下极高法线强度会产生刺眼高频黑点噪点；当前 `(1.12, 1.12)` 兼顾黄土颗粒感与阴影清晰度。
9. **释放临时模型时严禁 `dispose()` `TKMaterialBank` 共享材质**：例如 `executionCinematic.ts` 断首道具复用了 `this.mats.brightGold` / `this.mats.crimsonSilk`，`threeKingdomsWeapons.ts` 复用了 `mats.*`，只能释放私有 `BufferGeometry` 和私有新建材质。
10. **兵器刃口与物理回弹不变量**：所有兵器遵循局部 `+Z` 为刃口（`swordsmith/` 50/53 及 `threeKingdomsWeapons.ts`），`aBrake` 保证 `springBounceVel === 0.000000`——修改物理/武器代码后**必须跑 `npm test`**。
11. **字体瘦身自动化**：新增任何 UI 中文文案后，直接跑 `npm run build` / `npm run build:toy` 即可自动重扫 `2,000+` 唯一码位并更新 `src/assets/fonts-slim.css`，避免缺字豆腐块。
12. **路径与 import 规范**：`vite.config.ts` 保持 `base: './'`；Node `--experimental-strip-types` 单测要求源码内相对 import 带显式 `.ts` 后缀；14 位名将中**无 `sunce`**。
13. **TypeScript 类型提示**：`main.ts` 未导入 `BattleDef`，Mood 映射表请用 `typeof def.mood`。
14. **每次改渲染/光影/UI 后，必须实拍截图并肉眼检查**，不能只看 `console.error === 0` 或构建通过。

---

## 8. 你可以直接复制给下一位 AI 的开场指令模板

```text
请先完整阅读仓库中的 @docs/RELEASE-HANDOFF-FOR-AI.md，再协助我完成《三国·铁血誓》的最终检查与上传准备：
1. 检查当前 git 分支与改动状态，运行 `cd sword-arena && npm run pack:toy && npm test` 确认最新构建与 13.6 MB 扁平 ZIP 产物正常；
2. 帮我启动 `/toy/iron-vow/` 子路径本地服务，并陪我在真浏览器（电脑+手机）完成第 4 节验收清单；
3. 如需上传 Bilibili Toy，请先安装 `npx skills add bilibili/toy`，严格按「本地预检 → 生成 preview_url（不加 --yes）→ 等我肉眼确认 → 再加 --yes 提审」流程操作。
```
