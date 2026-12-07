#!/usr/bin/env node
/**
 * Builds a flat-root upload-ready ZIP archive from `sword-arena/dist/`
 * (`index.html` directly at the ZIP root — NO extra wrapper folder!).
 * Compatible with Bilibili Toy web portal upload, `toy` CLI, and itch.io HTML5 upload.
 *
 * Output: `sword-arena/release/three-kingdoms-iron-vow-toy.zip` (gitignored via `*.zip`).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const outDir = path.join(rootDir, 'release');
const outZip = path.join(outDir, 'three-kingdoms-iron-vow-toy.zip');

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('FAIL: dist/index.html not found. Run `npm run build:toy` first.');
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });
if (fs.existsSync(outZip)) fs.unlinkSync(outZip);

let usedTool = '';
try {
  // Prefer system `zip` when installed (fast, standard deflate)
  execFileSync('zip', ['-r', '-q', '-9', outZip, '.'], { cwd: distDir, stdio: 'inherit' });
  usedTool = 'zip';
} catch {
  // Cross-platform fallback via Python stdlib `zipfile` (works on macOS/Linux/Windows with Python 3)
  const pyCode = [
    'import os, sys, zipfile',
    'src, dst = sys.argv[1], sys.argv[2]',
    'with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as zf:',
    '  for dp, _, fns in os.walk(src):',
    '    for fn in sorted(fns):',
    '      full = os.path.join(dp, fn)',
    '      arc = os.path.relpath(full, src).replace(os.sep, "/")',
    '      zf.write(full, arc)',
  ].join('\n');
  execFileSync('python3', ['-c', pyCode, distDir, outZip], { stdio: 'inherit' });
  usedTool = 'python3 zipfile';
}

const stat = fs.statSync(outZip);
const sha256 = crypto.createHash('sha256').update(fs.readFileSync(outZip)).digest('hex');
const mb = (stat.size / 1024 / 1024).toFixed(2);

// Verify `index.html` sits directly at the top level of the ZIP (never `dist/index.html`!)
const checkPy = [
  'import sys, zipfile',
  'with zipfile.ZipFile(sys.argv[1]) as zf:',
  '  names = zf.namelist()',
  '  assert "index.html" in names, f"index.html missing at root! First 5: {names[:5]}"',
  '  bad = [n for n in names if len(n) > 240 or n.startswith("/") or ".." in n.split("/")]',
  '  assert not bad, f"Unsafe zip entries: {bad[:5]}"',
  '  print(len(names))',
].join('\n');
let entryCount = '?';
try {
  entryCount = execFileSync('python3', ['-c', checkPy, outZip], { encoding: 'utf8' }).trim();
} catch (err) {
  console.error('FAIL: ZIP root verification failed:', err instanceof Error ? err.message : err);
  process.exit(1);
}

console.log('=== Flat-Root Upload ZIP Ready ===');
console.log(`File    : ${path.relative(rootDir, outZip)} (${usedTool})`);
console.log(`Size    : ${mb} MB (${entryCount} entries, index.html at root)`);
console.log(`SHA-256 : ${sha256}`);
