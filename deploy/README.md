# 部署跑一遍（Ubuntu / Debian）

> 目标：一台机器上跑起来，外面一层 Caddy 负责 TLS。**不要直接把 Node 的端口暴露到公网** ——
> 那样限速看到的是同一个 IP，cookie 也只能靠明文。
>
> 这里只覆盖"让它跑起来"。上线前要做的事在 `docs/DISTRIBUTION.md` 的 *Going public* 一节。

## 0. 你需要先定的事

- 域名（A 记录指向这台机器）。
- 这个站叫什么名字。名字会同时出现在页头、分享卡、安装包标题和视频里，**先定下来比改代码便宜**。

## 1. 装环境

```bash
# Node 22 + git + caddy
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs git caddy
sudo useradd --system --home /srv/happy-pony-arena --shell /usr/sbin/nologin hpa
```

## 2. 放代码、装依赖、构建

```bash
sudo mkdir -p /srv && cd /srv
sudo git clone <repo> happy-pony-arena
cd happy-pony-arena
sudo -u hpa npm ci --omit=dev --ignore-scripts
# better-sqlite3 是原生模块，必须重新编译：
sudo -u hpa npm rebuild better-sqlite3
sudo -u hpa npm run build          # 生成 client/dist，界面不构建就是旧的
```

> 报 `ECONNRESET` 时用：`node-gyp rebuild --release --nodedir=/usr/local`（见 `docs/TRAPS.md`）。

## 3. 配置

```bash
sudo mkdir -p /var/lib/hpa /etc/hpa
sudo cp deploy/hpa.env.example /etc/hpa/hpa.env
sudo nano /etc/hpa/hpa.env          # 填 JWT_SECRET、HPA_ADMIN_PASSWORD、域名相关
sudo chmod 600 /etc/hpa/hpa.env
sudo chown -R hpa:hpa /var/lib/hpa /srv/happy-pony-arena
```

## 4. 启动

```bash
sudo cp deploy/hpa.service /etc/systemd/system/hpa.service
sudo systemctl daemon-reload
sudo systemctl enable --now hpa
sudo systemctl status hpa --no-pager
sudo journalctl -u hpa -n 40 --no-pager
```

**第一次启动时，日志里会打印一次初始管理员密码。** 记下来，登录后立刻改掉。
如果日志里出现 `WARNING ... admin1234`，说明这个库是很早建的，先去改密码。

```bash
curl -s localhost:27311/api/health
```

## 5. TLS

```bash
sudo cp deploy/Caddyfile /etc/caddy/Caddyfile   # 先把 example.com 换成你的域名
sudo systemctl reload caddy
```

## 6. 自检

```bash
curl -s https://你的域名/api/health
curl -sI https://你的域名/ | head -5          # 应该看到 nosniff
node scripts/test-security.mjs                 # 31 条，不需要起服务
```

手工确认一遍：注册 → 登录 → `/arena` 能打开 → `/seasons` 和 `/hall-of-fame` 不报错。

## 7. 更新一版

```bash
cd /srv/happy-pony-arena
sudo -u hpa node scripts/backup-db.js          # 先备份（自动读 DB_PATH，写到同目录 backups/）
sudo git pull
sudo -u hpa npm ci --omit=dev --ignore-scripts && sudo -u hpa npm rebuild better-sqlite3
sudo -u hpa npm run build
sudo systemctl restart hpa
```

界面有改动就必须 `npm run build`，否则客户端加载的还是旧页面。页脚那行构建时间变了，才算更新成功。

## 8. 定时备份（可选，但建议）

```bash
sudo -u hpa crontab -e
# 每天 04:10 备份一次
10 4 * * * cd /srv/happy-pony-arena && node scripts/backup-db.js >> /var/lib/hpa/backup.log 2>&1
```
