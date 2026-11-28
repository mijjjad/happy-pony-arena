import express from 'express';
import cookieParser from 'cookie-parser';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureSeeded } from './seed.js';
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
app.set('trust proxy', 1);

app.disable('x-powered-by');
app.use(express.json({ limit: '10mb' }));
app.use(cookieParser());

app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'happy-pony-arena', time: new Date().toISOString() });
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
  app.use(express.static(distDir, { maxAge: '1h', index: false, redirect: false }));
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

const seeded = ensureSeeded();
// 装饰目录每次启动同步一次：价格与文案由服务端说了算。
seedCatalog();
const PORT = Number(process.env.PORT) || (process.argv.includes('--dev') ? 4000 : 27311);
app.listen(PORT, () => {
  console.log(`Happy Pony Arena API listening on http://localhost:${PORT}${seeded ? ' (founding season seeded)' : ''}`);
});
