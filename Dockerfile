# Happy Pony Arena — 容器构建。
#
# 为什么要有这个文件：Railway 的自动识别（Nixpacks）在这个 npm workspaces
# 仓库上反复把 `client/` 当成项目根，那里没有 package-lock.json，npm ci 第 9 秒
# 就失败，部署根本到不了启动阶段。写死一个 Dockerfile 之后，构建步骤是确定的，
# 不再取决于平台怎么猜目录结构。
#
# 前提：Railway 服务的 Root Directory 必须是仓库根（留空），不能是 client。

FROM node:22-bookworm-slim

WORKDIR /app

# better-sqlite3 在本镜像里没有预编译二进制可用时必须现场编译，
# 需要 python3 / make / g++；缺了会在 npm ci 阶段报 gyp ERR。
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# npm workspaces：根 lock 覆盖 client，先只拷清单，让依赖层能命中缓存。
COPY package.json package-lock.json ./
COPY client/package.json ./client/
RUN npm ci --include=dev

# 源码进来之后构建前端（tsc --noEmit && vite build && build stamp）。
COPY . .
RUN npm run build

ENV NODE_ENV=production
# Railway 会注入 PORT；本地 docker run 时用 8080 预览。
EXPOSE 8080

# 不要用 npm start：多一层 shell 会让信号传不到 node，平台停止实例时会拖时间。
CMD ["node", "server/index.js"]
