import express from 'express';
import cookieParser from 'cookie-parser';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { db } from './db.js';
import { ensureSeeded, lastSeedInfo } from './seed.js';
import { ensureOwnerAccount } from './seed-owner.js';
import authRoutes from './routes/auth.js';
import matchRoutes from './routes/matches.js';
import adminRoutes from './routes/admin.js';
import publicRoutes from './routes/public.js';
import tourneyRoutes from './routes/tourney.js';
import clientRoutes from './routes/client.js';
import shopRoutes, { seedCatalog } from './routes/shop.js';
import forumRoutes from './routes/forum.js';
import devRoutes from './routes/dev.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = express();
/**
 * 反代层数决定限速和 cookie 看到的是不是真实客户端 IP。
 *   0 层（直接暴露）→ TRUST_PROXY=false
 *   1 层（Caddy / nginx / Cloudflare tunnel 直连应用）→ 默认 1
 *   2 层（Cloudflare → Caddy → 应用）→ TRUST_PROXY=2
 * 设错方向只有两种：设小=所有人都被当成同一个 IP（限速会误伤）；设大=X-Forwarded-For 可伪造（限速可绕过）。
 */
const trustProxyRaw = process.env.TRUST_PROXY;
const trustProxy =
  trustProxyRaw === undefined
    ? 1
    : trustProxyRaw === 'false' || trustProxyRaw === '0'
      ? false
      : Number(trustProxyRaw) || trustProxyRaw;
app.set('trust proxy', trustProxy);

app.disable('x-powered-by');
app.use(express.json({ limit: '10mb' }));
app.use(cookieParser());

/**
 * 基础安全头。刻意**不设** X-Frame-Options / frame-ancestors：
 * 这个站点会被桌面客户端和预览窗口以 iframe 方式打开，挡了就等于把界面弄没了。
 */
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  next();
});

/**
 * 前端构建信息由 vite 写在 dist/build.json 里。
 *
 * 存在两个 AI 并行改代码、多个部署并存的情况，所以「我现在看的是哪一版」
 * 必须能远程回答：curl 一下就知道服务器发的前端是什么时候构建的、对应哪个提交。
 * 文件不存在（没构建过）就返回 null，不报错。
 */
function readBuildStamp() {
  try {
    return JSON.parse(fs.readFileSync(path.join(here, '..', 'client', 'dist', 'build.json'), 'utf8'));
  } catch {
    return null;
  }
}

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'happy-pony-arena',
    time: new Date().toISOString(),
    client: readBuildStamp(),
    node: process.version
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/tourney', tourneyRoutes);
app.use('/api/client', clientRoutes);
app.use('/api/shop', shopRoutes);
app.use('/api/forum', forumRoutes);
app.use('/api/matches', matchRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/dev', devRoutes);
app.use('/api', publicRoutes);

app.use('/api', (req, res) => res.status(404).json({ error: 'Unknown API route.' }));

/**
 * 安装包目录。不能只在启动时判断目录是否存在：维护者常常是先把服务起起来、
 * 再把新打的 exe 拖进去。那样老写法会让 /downloads/* 落到 SPA 兜底、返回
 * index.html（浏览器存下来的"安装包"其实是网页）。现在目录按需创建、静态
 * 中间件总是挂载，并且给 exe 强制 attachment + 明确的 404。
 */
const downloadsDir = path.join(here, 'downloads');
fs.mkdirSync(downloadsDir, { recursive: true });

app.use(
  '/downloads',
  express.static(downloadsDir, {
    index: false,
    fallthrough: false,
    setHeaders: (res, filePath) => {
      if (filePath.toLowerCase().endsWith('.exe')) {
        res.setHeader('Content-Disposition', `attachment; filename="${path.basename(filePath)}"`);
        res.setHeader('Cache-Control', 'public, max-age=3600');
      }
    }
  })
);

const proofsDir = path.join(here, 'data', 'proofs');
fs.mkdirSync(proofsDir, { recursive: true });
app.use(
  '/proofs',
  express.static(proofsDir, {
    index: false,
    maxAge: '1d',
    setHeaders: (res) => {
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('X-Content-Type-Options', 'nosniff');
    }
  })
);

const distDir = path.join(here, '..', 'client', 'dist');
const indexPath = path.join(distDir, 'index.html');

if (fs.existsSync(indexPath)) {
  // redirect:false 很关键。client/public 里的 shop/、forum/ 目录会被整份复制进
  // dist/，和页面路由同名；开着 redirect 时 GET /shop 会 301 到 /shop/，
  // 地址栏凭空多出斜杠。关掉之后它直接落到下面的 SPA 兜底。
  // 带 hash 的资源可以缓存一小时；index.html 不行——它决定你加载哪一批资源。
  // 缓存了旧的 index.html，部署完了还看到旧界面，这是最难解释的一种「没更新」。
  app.use(
    express.static(distDir, {
      maxAge: '1h',
      index: false,
      redirect: false,
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.html') || filePath.endsWith('build.json')) {
          res.setHeader('Cache-Control', 'no-cache');
        }
      }
    })
  );
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(indexPath);
  });
} else {
  app.get('*', (req, res) => {
    res
      .status(200)
      .type('text/plain')
      .send('Happy Pony Arena API is running. Build the client with `npm run build`, then restart to serve the site.');
  });
}

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);

  // express.static 用 fallthrough:false 时会把"文件不存在"当作 404 错误抛上来。
  // 不处理的话，缺安装包会变成 500，前端日志里就分不清"没发布"和"服务器坏了"。
  const status = Number(error?.status || error?.statusCode) || 500;
  if (status === 404) {
    res.status(404).json({ error: 'Not found.' });
    return;
  }
  if (status >= 400 && status < 500) {
    res.status(status).json({ error: error.message || 'Bad request.' });
    return;
  }

  console.error(error);
  res.status(500).json({ error: 'Server error.' });
});

/**
 * 老库的自查：默认密码早就写在 README 里，别人抄过去建的库也带着它。
 * 这里只在启动日志里喊一声 —— 不阻止启动（那样会把人锁在自己的服务器外面）。
 */
function warnWeakStaffPasswords() {
  const staff = db.prepare("SELECT username, password_hash FROM users WHERE role IN ('admin','dev') AND status = 'active'").all();
  const weak = staff.filter((row) => bcrypt.compareSync('admin1234', row.password_hash));
  if (!weak.length) return;
  console.warn('');
  console.warn(`  WARNING: ${weak.length} staff account(s) still use the old default password "admin1234":`);
  console.warn(`  ${weak.map((row) => row.username).join(', ')}`);
  console.warn('  Sign in and change it before this machine is reachable from the internet.');
  console.warn('');
}

const seeded = ensureSeeded();
// 装饰目录每次启动同步一次：价格与文案由服务端说了算。
seedCatalog();
// 所有者账号必须存在于线上库，否则「创始者档案」在公网是 404。
// 幂等：账号在就跳过，绝不覆盖已有密码和分数。
const owner = ensureOwnerAccount();
const PORT = Number(process.env.PORT) || (process.argv.includes('--dev') ? 4000 : 27311);
warnWeakStaffPasswords();

// 不设 HOST 就监听所有网卡（本机预览、云电脑都是这个用法）。
// 只让本机的反代访问时设成 127.0.0.1，Node 的端口就不对外开了。
const HOST = process.env.HOST || undefined;
app.listen(PORT, HOST, () => {
  console.log(`Happy Pony Arena API listening on http://${HOST || 'localhost'}:${PORT}${seeded ? ' (founding season seeded)' : ''}`);
  const info = seeded ? lastSeedInfo() : null;
  if (info?.generated) {
    // 只打印一次，且只在这台机器的终端里。写进日志文件的话，第一次部署就该换掉它。
    console.log('');
    console.log(`  Admin account "${info.username}" was created with this password:`);
    console.log(`  ${info.password}`);
    console.log('  Shown once. Change it after signing in.');
    console.log('');
  }
});
