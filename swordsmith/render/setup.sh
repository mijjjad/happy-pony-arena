#!/usr/bin/env bash
#
# 一次性恢复渲染环境。新会话 / 新沙箱里第一件事就跑这个。
#
# 为什么需要：
#   沙箱只放行 github.com / registry.npmjs.org / pypi.org。
#   puppeteer 自带的 Chromium 下载地址（storage.googleapis.com）会被拦。
#   → 用 @sparticuz/chromium（二进制走 npm registry，能通）。
#
# 用法：
#   bash swordsmith/render/setup.sh
#   ./swordsmith/render/run.sh audit      # 验证
#
set -uo pipefail
SDIR=$(cd "$(dirname "$0")/.." && pwd)
CHROME=/tmp/chromium
LIBS=/tmp/chromium-libs
PPTR=/tmp/chrometest

say() { printf '\n\033[1;36m▸ %s\033[0m\n' "$*"; }
ok()  { printf '  \033[32m✓\033[0m %s\n' "$*"; }
bad() { printf '  \033[31m✗\033[0m %s\n' "$*"; }

# ---------------------------------------------------------------- 1. puppeteer-core
say "1/4  puppeteer-core"
if [ -f "$PPTR/node_modules/puppeteer-core/package.json" ]; then
  ok "$PPTR/node_modules/puppeteer-core"
else
  mkdir -p "$PPTR"
  ( cd "$PPTR" && npm init -y >/dev/null 2>&1 && npm i --silent puppeteer-core@23 )
  [ -d "$PPTR/node_modules/puppeteer-core" ] && ok "装好" || { bad "失败"; exit 1; }
fi

# ---------------------------------------------------------------- 2. Chromium
say "2/4  Chromium"
if [ -x "$CHROME" ] && "$CHROME" --version >/dev/null 2>&1; then
  ok "$CHROME ($(du -h "$CHROME" | cut -f1)) — $("$CHROME" --version 2>/dev/null)"
else
  # 依次试：@sparticuz → 系统 chromium → playwright
  if [ ! -d "$PPTR/node_modules/@sparticuz/chromium" ]; then
    echo "  装 @sparticuz/chromium（二进制走 registry.npmjs.org）…"
    ( cd "$PPTR" && npm i --silent @sparticuz/chromium@latest ) || true
  fi
  if [ -d "$PPTR/node_modules/@sparticuz/chromium" ]; then
    ( cd "$PPTR" && node -e '
      require("@sparticuz/chromium").executablePath().then((p) => {
        const fs = require("fs");
        fs.copyFileSync(p, "/tmp/chromium");
        fs.chmodSync("/tmp/chromium", 0o755);
      }).catch((e) => { console.error(e.message); process.exit(1); });
    ' ) && ok "从 @sparticuz 解包到 $CHROME"
  fi
  if [ ! -x "$CHROME" ]; then
    for c in chromium chromium-browser google-chrome google-chrome-stable; do
      if command -v "$c" >/dev/null 2>&1; then ln -sf "$(command -v "$c")" "$CHROME"; ok "软链系统 $c"; break; fi
    done
  fi
  if [ ! -x "$CHROME" ]; then
    PW=$(find ~/.cache/ms-playwright -name chrome -type f 2>/dev/null | head -1)
    [ -n "$PW" ] && { ln -sf "$PW" "$CHROME"; ok "用 playwright 的 chrome"; }
  fi
  [ -x "$CHROME" ] || bad "没拿到 Chromium（见文末手动方案）"
fi

# ---------------------------------------------------------------- 3. 共享库
say "3/4  共享库"
if [ -x "$CHROME" ]; then
  MISSING=$(ldd "$CHROME" 2>/dev/null | grep "not found" | awk '{print $1}' | sort -u)
  if [ -z "$MISSING" ]; then
    ok "依赖完整"
  else
    echo "  缺: $(echo "$MISSING" | tr '\n' ' ')"
    mkdir -p "$LIBS/deb"
    cd "$LIBS/deb" || exit 1
    for pkg in libnss3 libnspr4 libasound2t64 libasound2 libatk1.0-0t64 libatk1.0-0 \
               libatk-bridge2.0-0t64 libatk-bridge2.0-0 libcups2t64 libcups2 libdrm2 \
               libgbm1 libxkbcommon0 libxcomposite1 libxdamage1 libxrandr2 libxfixes3 \
               libpango-1.0-0 libcairo2 libatspi2.0-0t64 libatspi2.0-0 libx11-6 libxcb1; do
      apt-get download "$pkg" >/dev/null 2>&1 || continue
    done
    for d in *.deb; do [ -f "$d" ] && dpkg -x "$d" "$LIBS/root" 2>/dev/null; done
    rm -f *.deb
    cd "$SDIR" || exit 1
    if [ -d "$LIBS/root/usr/lib/x86_64-linux-gnu" ]; then
      ok "库解包到 $LIBS/root（run.sh 会自动带上）"
    else
      bad "库没解出来"
    fi
  fi
fi

# ---------------------------------------------------------------- 4. vendor addons
say "4/4  preview vendor"
V="$SDIR/preview/vendor/addons"
THREE=/home/user/happy-pony-arena/node_modules/three/examples/jsm
if [ -d "$THREE" ]; then
  mkdir -p "$V/loaders" "$V/controls" "$V/environments" "$V/utils"
  [ -f "$V/loaders/GLTFLoader.js" ]      || cp "$THREE/loaders/GLTFLoader.js" "$V/loaders/"
  [ -f "$V/loaders/GLTFExporter.js" ]    || cp "$THREE/loaders/GLTFExporter.js" "$V/loaders/"
  [ -f "$V/controls/OrbitControls.js" ]  || cp "$THREE/controls/OrbitControls.js" "$V/controls/"
  [ -f "$V/environments/RoomEnvironment.js" ] || cp "$THREE/environments/RoomEnvironment.js" "$V/environments/"
  [ -f "$V/utils/BufferGeometryUtils.js" ]    || cp "$THREE/utils/BufferGeometryUtils.js" "$V/utils/"
  ok "addons 齐全"
else
  ok "已存在（没找到 node_modules/three，跳过）"
fi

cat <<'EOF'

--------------------------------------------------
验证：
  cd swordsmith && ./render/run.sh audit
  cd swordsmith && ./render/run.sh serve     # → :4173

Chromium 那步失败的手动方案：
  a) 系统已有：ln -sf "$(command -v chromium)" /tmp/chromium
  b) playwright：npm i -D playwright && npx playwright install chromium
  c) 实在没有浏览器 → 模型修改照常做，但 thumbs/audit/detail 跑不了，
     只能靠 CI 或用户本地渲。
--------------------------------------------------
EOF
