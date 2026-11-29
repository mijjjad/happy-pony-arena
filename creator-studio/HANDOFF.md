# HANDOFF · 给下一个建站工具的交接书

> 读这一页就够。所有路径相对于仓库根 `/home/user/happy-pony-arena`（GitHub: `mijjjad/happy-pony-arena`）。
> 工作在分支 `arena/9cce53f8-happy-pony-arena` 上。**不要合并到 `main`，不要动 `client/` 和 `server/`。**

## FOR THE BUILD TOOL (English)

- This folder is a **private, personal** sound-library + editing-coaching kit for one creator. Not a public product. Do not add analytics, logins, or public download promotion.
- Zero npm dependencies by design. `serve.mjs` is a plain `node:http` static server + ZIP packer. Keep it that way unless asked.
- Audio binaries are **gitignored** (see below). Regenerate with the two commands in "Run".
- The owner wants: a real website for **his own use**, with a working download of the pack. Nothing public-facing.

## 路径清单

| 路径 | 是什么 | 进 git？ |
|---|---|---|
| `creator-studio/serve.mjs` | 静态服务器 + 按需打包 ZIP（`/download/all.zip`） | ✅ |
| `creator-studio/public/index.html` | 音效台单页（试听/筛选/搜索/单下/ZIP/出处/12:30 点位表） | ✅ |
| `creator-studio/generate-sfx.mjs` | 合成 50 条工具音 → `public/sfx/synth/` | ✅ |
| `creator-studio/curate.mjs` | 正版采样策展表（源仓库/授权/电平/风险）→ `public/sfx/real/` + `public/manifest.json` | ✅ |
| `creator-studio/fetch-sources.sh` | 从 GitHub 公开仓库重抓第三方采样 → `.sources/` | ✅ |
| `creator-studio/public/manifest.json` | 数据契约：`real[] / synth[] / voice[]`，每条含 `source / license / risk / db / file` | ❌ 生成物 |
| `creator-studio/public/sfx/real/` | 97 条正版采样 | ❌ gitignored |
| `creator-studio/public/sfx/synth/` | 50 条合成工具音 | ❌ gitignored |
| `creator-studio/public/sfx/voice/` | 19 条 TTS 配音 | ✅ |
| `creator-studio/public/lessons/` | 跟读配音 mp3（`01-stakes-*` `02-premise-*` `03-platform-*`） | ✅ |
| `creator-studio/curate-memes.mjs` / `fetch-memes.sh` | 视频梗策展（12 条绿幕 staples）→ `public/memes/` + `public/memes.json` | ✅ |
| `creator-studio/public/memes/` | 12 条视频梗 mp4（12.6 MB） | ❌ gitignored |
| `creator-studio/public/memes.json` | 视频数据契约：`videos[]` 含 `risk(none\|person\|copyright)` 与 `maxSec` | ❌ 生成物 |
| `creator-studio/.sources/` | 抓下来的第三方原始包（38 MB） | ❌ gitignored |
| `creator-studio/lessons/01-四遍剪辑法.md` `lessons/02-第一条视频-施工图.md` | 教学（施工图 = 第一条视频唯一依据） | ✅ |
| `creator-studio/EDITING.md` `GUIDE.md` `RESEARCH.md` `README.md` | 手册 / 策略 / 研究 / 说明 | ✅ |

## Run

```bash
cd creator-studio
bash fetch-sources.sh      # 需要 gh 登录；已存在的文件会跳过
node curate.mjs            # → public/sfx/real/ + public/manifest.json
node generate-sfx.mjs      # → public/sfx/synth/ + public/synth.json
node serve.mjs             # http://0.0.0.0:27400 （PORT=xxxx 可换）
```

## 数据契约（改页面前先读）

`public/manifest.json`：
- `real[]`：`out, file, name, nameZh, tier(A|B), cat, catZh, use, useZh, db, source, license, url, srcPath, risk(none|hot|person)`
- `synth[]`：`id, file, name, nameZh, tier, cat, catZh, when, whenZh, where, whereZh, budget, budgetZh, dur`
- `voice[]`：`file, id`
- 页面 `public/index.html` 里的 `normalize()` 把 real+synth 合并成 `M.sfx` 渲染；改 manifest 字段时同步改它。

## 视频梗库（给建站对话的额外约定）

- **视频和音频是两套授权世界。** 音频做到 CC0/MIT 干净；视频梗多是版权影视/主播镜头，
  靠"短插入 + 转化 + 解说覆盖"的惯例使用。`memes.json` 里每条带 `risk` 与 `maxSec`，
  网站 UI 必须把这两个字段显示在卡片上（risk 用红/黄/绿，maxSec 写成"≤1.5s"）。
- 下载站可以公开视频文件，但页面必须原样展示 `memes.json.doctrine` 五条纪律。
- **核爆素材不在 GitHub 上**（已搜尽）。经典核试验 footage 是 public domain，
  住在 archive.org / 美国能源部站点（本沙箱被墙）。所有者自行下载后用
  `node add-manual.mjs nuke.mp4 --out nuclear-test.mp4 --kind 视频自动识别 --risk none --license "public domain (US gov footage)" --maxsec 1.5` 投喂。

## 不要做

- 不要动 `client/`、`server/`、`scripts/`（那是 HPA 平台，与本目录无关）。
- 不要把 `.sources/`、`public/sfx/real/`、`public/sfx/synth/` 提交进 git（除非所有者明确要求自托管）。
- 不要合并到 `main`；不要开公开下载推广；不要接第三方"转链"工具。
- 音乐类 meme 永远不收录（Content ID 抓旋律）；见 `curate.mjs` 的 `EXCLUDED`。
