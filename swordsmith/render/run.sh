#!/usr/bin/env bash
# 统一入口：把无头 Chromium 需要的库路径带上，然后跑对应的渲染脚本
#   ./render/run.sh thumbs           全部缩略图
#   ./render/run.sh thumbs --ids a,b  指定武器
#   ./render/run.sh export | catalog | audit | sheet | serve
set -euo pipefail
cd "$(dirname "$0")/.."
# 两个来源都要带上：setup.sh 解出来的 Debian 库，以及本仓库会话里
# /tmp/al2023/lib（AlmaLinux 的 nss/nspr，系统缺 libnspr4 时靠它跑起来）
export LD_LIBRARY_PATH="/tmp/chromium-libs/lib:/tmp/chromium-libs/lib64:/tmp/chromium-libs/root/usr/lib/x86_64-linux-gnu:/tmp/al2023/lib:${LD_LIBRARY_PATH:-}"
cmd="${1:-}"; shift || true
case "$cmd" in
  thumbs)  exec node render/thumbs.cjs "$@" ;;
  export)  exec node render/export.cjs "$@" ;;
  catalog) exec node render/catalog.cjs "$@" ;;
  audit)   exec node render/audit.cjs "$@" ;;
  sheet)   exec node render/sheetall.cjs "$@" ;;
  poster)  exec node render/poster.cjs "$@" ;;
  detail)  exec node render/detail.cjs "$@" ;;
  serve)   exec node render/serve.cjs "$@" ;;
  setup)   exec bash render/setup.sh ;;
  *) echo "用法: ./render/run.sh {setup|thumbs|export|catalog|audit|sheet|poster|detail|serve} [参数]"; exit 1 ;;
esac
