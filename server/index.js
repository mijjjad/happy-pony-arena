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
app.use('/api/matches', matchRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api', publicRoutes);

app.use('/api', (req, res) => res.status(404).json({ error: 'Unknown API route.' }));

const downloadsDir = path.join(here, 'downloads');
if (fs.existsSync(downloadsDir)) {
  app.use(
    '/downloads',
    express.static(downloadsDir, {
      index: false,
      setHeaders: (res, filePath) => {
        if (filePath.toLowerCase().endsWith('.exe')) {
          res.setHeader('Content-Disposition', `attachment; filename="${path.basename(filePath)}"`);
          res.setHeader('Cache-Control', 'public, max-age=3600');
        }
      }
    })
  );
}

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
  app.use(express.static(distDir, { maxAge: '1h', index: false }));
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
  console.error(error);
  res.status(500).json({ error: 'Server error.' });
});

const seeded = ensureSeeded();
const PORT = Number(process.env.PORT) || (process.argv.includes('--dev') ? 4000 : 27311);
app.listen(PORT, () => {
  console.log(`Happy Pony Arena API listening on http://localhost:${PORT}${seeded ? ' (founding season seeded)' : ''}`);
});
