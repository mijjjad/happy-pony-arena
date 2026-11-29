#!/usr/bin/env node
/**
 * Creator Studio — static server for the meme SFX bench.
 *
 * Deliberately standalone: it is NOT part of the Happy Pony Arena platform and
 * does not touch client/ or server/. Zero dependencies (node:http + node:zlib).
 *
 *   node serve.mjs            # http://0.0.0.0:27400
 *   PORT=27500 node serve.mjs
 *
 * Routes
 *   /                    the audition page
 *   /sfx/real/*          real meme samples, curated from GitHub (see ATTRIBUTION)
 *   /sfx/synth/*.wav     synthesized utility layer (generate-sfx.mjs)
 *   /sfx/voice/*.mp3     spoken lines (TTS, voice-00)
 *   /manifest.json       library metadata + provenance
 *   /download/all.zip    every clip, packed on the fly (cached until a file changes)
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const PUB = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT) || 27400;
const HOST = '0.0.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.zip': 'application/zip',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime',
};

/* ----------------------------- zip -------------------------------- */

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosStamp(d = new Date()) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/** Minimal store/deflate ZIP writer — enough for a folder of audio. */
function buildZip(files) {
  const { time, date } = dosStamp();
  const local = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const comp = deflateRawSync(f.data, { level: 9 });
    const store = comp.length >= f.data.length;
    const payload = store ? f.data : comp;
    const method = store ? 0 : 8;

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6); // UTF-8 names
    lh.writeUInt16LE(method, 8);
    lh.writeUInt16LE(time, 10);
    lh.writeUInt16LE(date, 12);
    lh.writeUInt32LE(crc32(f.data), 14);
    lh.writeUInt32LE(payload.length, 18);
    lh.writeUInt32LE(f.data.length, 22);
    lh.writeUInt16LE(name.length, 26);
    lh.writeUInt16LE(0, 28);
    local.push(lh, name, payload);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(method, 10);
    ch.writeUInt16LE(time, 12);
    ch.writeUInt16LE(date, 14);
    ch.writeUInt32LE(crc32(f.data), 16);
    ch.writeUInt32LE(payload.length, 20);
    ch.writeUInt32LE(f.data.length, 24);
    ch.writeUInt16LE(name.length, 28);
    ch.writeUInt32LE(0, 30); // extra len + comment len
    ch.writeUInt16LE(0, 34); // disk
    ch.writeUInt16LE(0, 36); // internal attrs
    ch.writeUInt32LE(0, 38); // external attrs
    ch.writeUInt32LE(offset, 42);
    central.push(ch, name);

    offset += lh.length + name.length + payload.length;
  }
  const centralBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, centralBuf, eocd]);
}

let zipCache = { key: '', buf: null };

function collectAudio(dir, prefix = '') {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, e.name);
    const rel = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...collectAudio(full, rel));
    else if (/\.(wav|mp3|ogg|m4a)$/i.test(e.name)) out.push({ name: rel, full });
  }
  return out;
}

function makeZip() {
  const sfxDir = path.join(PUB, 'sfx');
  const files = collectAudio(sfxDir);
  const key = files.map((f) => `${f.full}:${fs.statSync(f.full).mtimeMs}:${fs.statSync(f.full).size}`).join('|');
  if (zipCache.key === key && zipCache.buf) return zipCache.buf;

  const man = JSON.parse(fs.readFileSync(path.join(PUB, 'manifest.json'), 'utf8'));
  const nReal = man.real.length, nSynth = man.synth.length;
  const readme = [
    'CREATOR STUDIO — meme & gameplay SFX pack',
    '========================================',
    '',
    `Generated: ${new Date().toISOString()}`,
    `Clips: ${files.length} total`,
    `  real/   ${nReal}  real meme samples sourced from public GitHub repos`,
    `  synth/  ${nSynth}  synthesized utility layer (44.1 kHz mono 16-bit WAV)`,
    `  voice/  ${man.voice.length}  spoken English lines (TTS)`,
    '',
    'READ ATTRIBUTION.txt BEFORE YOU MONETIZE. Every real clip is listed there with',
    'its source repository and licence. CC0 / MIT / Unlicense clips are safe to use',
    'with credit. Clips marked "no license stated" or "risk: person" are for',
    'study and non-monetized use until you clear them yourself.',
    'Music-based memes are deliberately NOT in this pack — Content ID fingerprints',
    'melodies, not sound effects. Use the YouTube Audio Library for music.',
    '',
    'Mixing order (never break it):  voice > game > sfx > music',
    '  voice          peaks -6 to -3 dB',
    '  game audio     -8 to -12 dB   (duck a further -6 dB while you talk)',
    '  loud cues      -6 to -9 dB    max 12 per 12-minute video, >= 20 s apart',
    '  crowd sounds   -11 dB         always UNDER another cue, never on top',
    '  info cues      -18 dB         ding / pop / coin blip',
    '  ui tick        -24 dB         should be felt, not heard',
    '  music          -22 dB         and completely silent during a real clutch',
    '',
    'Tier A = timeless (game-native + punctuation). Use as your main layer.',
    'Tier B = current meme. One or two per video, for self-deprecation and absurd beats.',
    'See EDITING.md section 6 for the frame-by-frame placement table.',
    '',
  ].join('\n');

  const byOut = new Map(man.real.map((c) => [c.out, c]));
  const attrib = [
    'ATTRIBUTION — real meme samples',
    '===============================',
    '',
    'Format: file · tier · licence · source repo · risk',
    'risk "hot"    = current meme, will date within months',
    'risk "person" = a real named person\'s voice; keep it short, never monetize a',
    '                clip that is basically them, and expect a claim if it goes long',
    'risk "none"   = no redistribution problem we know of',
    '',
  ];
  for (const c of man.real) {
    attrib.push(`${c.file}`);
    attrib.push(`    ${c.name}  (${c.nameZh})   tier ${c.tier}   mix level ${c.db}`);
    attrib.push(`    licence : ${c.license}${c.risk && c.risk !== 'none' ? `   risk: ${c.risk}` : ''}`);
    attrib.push(`    source  : ${c.source}  —  ${c.srcPath}`);
    attrib.push(`    url     : ${c.url}`);
    attrib.push('');
  }
  attrib.push('', 'EXCLUDED ON PURPOSE', '-------------------');
  for (const x of man.excluded) { attrib.push(`- ${x.files.join(', ')}`, `  why: ${x.why}`, ''); }
  attrib.push('Re-fetch every source with:  bash fetch-sources.sh && node curate.mjs');

  const payload = [
    { name: 'README.txt', data: Buffer.from(readme, 'utf8') },
    { name: 'ATTRIBUTION.txt', data: Buffer.from(attrib.join('\n'), 'utf8') },
    ...files.map((f) => ({ name: f.name, data: fs.readFileSync(f.full) })),
  ];
  zipCache = { key, buf: buildZip(payload) };
  return zipCache.buf;
}

/* ----------------------------- http -------------------------------- */

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const send = (code, body, type, extra = {}) => {
    res.writeHead(code, { 'Content-Type': type, 'Content-Length': body.length, 'Cache-Control': 'no-cache', ...extra });
    res.end(body);
  };

  try {
    if (url.pathname === '/download/all.zip') {
      const buf = makeZip();
      return send(200, buf, MIME['.zip'], { 'Content-Disposition': 'attachment; filename="hpa-meme-sfx.zip"' });
    }

    const rel = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
    const full = path.resolve(PUB, rel);
    if (!full.startsWith(PUB + path.sep) && full !== path.join(PUB, 'index.html')) {
      return send(403, Buffer.from('forbidden'), 'text/plain');
    }
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
      return send(404, Buffer.from('not found'), 'text/plain');
    }
    send(200, fs.readFileSync(full), MIME[path.extname(full).toLowerCase()] || 'application/octet-stream');
  } catch (err) {
    send(500, Buffer.from(`server error: ${err.message}`), 'text/plain');
  }
});

server.listen(PORT, HOST, () => {
  const count = (d) => (fs.existsSync(d) ? collectAudio(d).length : 0);
  console.log(`Creator Studio listening on http://${HOST}:${PORT}`);
  console.log(`  ${count(path.join(PUB, 'sfx/real'))} real meme clips · ${count(path.join(PUB, 'sfx/synth'))} synth · ${count(path.join(PUB, 'sfx/voice'))} voice lines`);
  console.log(`  pack download → http://${HOST}:${PORT}/download/all.zip`);
});
