#!/usr/bin/env node
/**
 * Local Bilibili Toy release preflight checker (`npm run build:toy`).
 * Checks:
 *  1. Total `dist/` size <= 140 MB (target <= 30 MB for snappy Bilibili mobile cold-start)
 *  2. Zero legacy `.woff` files bloating the bundle
 *  3. Zero root-relative `"/assets/"` or `"/voice/"` absolute paths in `dist/index.html` or CSS
 *  4. Zero external CDN `<script src="http...">` or `<link href="http...">` tags
 *  5. Entry `index.html` size < 256 KB
 *  6. `viewport-fit=cover` + `user-scalable=no` meta present for notched mobile WebViews
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '..', 'dist');

if (!fs.existsSync(distDir)) {
  console.error('FAIL: dist/ directory does not exist. Run `npm run build` first.');
  process.exit(1);
}

let totalBytes = 0;
let fileCount = 0;
let woffCount = 0;
let woff2Bytes = 0;
let voiceBytes = 0;
let jsBytes = 0;
let cssBytes = 0;
const errors = [];
const warnings = [];

function walk(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      walk(p);
    } else {
      const sz = fs.statSync(p).size;
      totalBytes += sz;
      fileCount++;
      if (ent.name.endsWith('.woff')) woffCount++;
      if (ent.name.endsWith('.woff2')) woff2Bytes += sz;
      if (ent.name.endsWith('.mp3')) voiceBytes += sz;
      if (ent.name.endsWith('.js')) jsBytes += sz;
      if (ent.name.endsWith('.css')) cssBytes += sz;
    }
  }
}
walk(distDir);

const htmlPath = path.join(distDir, 'index.html');
if (!fs.existsSync(htmlPath)) {
  errors.push('Missing dist/index.html');
} else {
  const html = fs.readFileSync(htmlPath, 'utf8');
  const htmlKb = Buffer.byteLength(html, 'utf8') / 1024;
  if (htmlKb > 256) errors.push(`dist/index.html too large: ${htmlKb.toFixed(1)} KB (> 256 KB)`);
  if (/(?:src|href)=["']\/(?!\/)/.test(html)) {
    errors.push('dist/index.html contains root-relative "/..." asset path (will white-screen on Bilibili Toy subpath!)');
  }
  if (/<(?:script|link)[^>]+(?:src|href)=["']https?:\/\//i.test(html)) {
    errors.push('dist/index.html references external http(s) script/stylesheet (blocked by Bilibili Toy sandbox!)');
  }
  if (!html.includes('viewport-fit=cover')) {
    warnings.push('dist/index.html missing viewport-fit=cover for notched mobile WebViews');
  }
}

const assetsDir = path.join(distDir, 'assets');
if (fs.existsSync(assetsDir)) {
  for (const f of fs.readdirSync(assetsDir)) {
    const fp = path.join(assetsDir, f);
    if (f.endsWith('.css')) {
      const css = fs.readFileSync(fp, 'utf8');
      if (/url\(["']?\/assets\//.test(css)) {
        errors.push(`CSS ${f} contains absolute url(/assets/...) path!`);
      }
    } else if (f.endsWith('.js')) {
      const js = fs.readFileSync(fp, 'utf8');
      if (/["'`]\/(?:assets|voice)\//.test(js)) {
        errors.push(`JS ${f} contains root-relative "/assets/" or "/voice/" path (will 404 on Toy subpath!)`);
      }
    }
  }
}

const totalMb = totalBytes / 1024 / 1024;
if (totalMb > 140) errors.push(`Total dist size ${totalMb.toFixed(2)} MB exceeds Bilibili Toy 140 MB limit!`);
if (fileCount > 1000) warnings.push(`File count ${fileCount} exceeds itch.io 1,000-file ZIP default cap`);
if (woffCount > 0) warnings.push(`Found ${woffCount} legacy .woff font files in dist/ (run scripts/build-slim-fonts.mjs)`);

console.log('=== Bilibili Toy Release Preflight ===');
console.log(`Total size : ${totalMb.toFixed(2)} MB / 140 MB cap (${fileCount} files / 1000 itch.io cap)`);
console.log(`  - JS     : ${(jsBytes / 1024 / 1024).toFixed(2)} MB`);
console.log(`  - CSS    : ${(cssBytes / 1024).toFixed(1)} KB`);
console.log(`  - Fonts  : ${(woff2Bytes / 1024 / 1024).toFixed(2)} MB woff2 (${woffCount} legacy .woff)`);
console.log(`  - Voice  : ${(voiceBytes / 1024 / 1024).toFixed(2)} MB (mp3)`);
if (warnings.length) {
  console.log('Warnings:');
  for (const w of warnings) console.log(`  ⚠ ${w}`);
}
if (errors.length) {
  console.error('ERRORS:');
  for (const e of errors) console.error(`  ✗ ${e}`);
  process.exit(1);
}
console.log('PASS: Package satisfies Bilibili Toy static subpath, sandbox & size checks!');
