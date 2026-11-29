#!/usr/bin/env node
/**
 * Drop a sound YOU downloaded yourself into the library with proper metadata.
 *
 * Why this exists: some meme families (sheeesh, IShowSpeed barks, Kai Cenat
 * "what", gyatt, fanum tax, bing chilling) only live on soundboard sites that
 * this sandbox cannot reach — but your browser can. Download them yourself,
 * then register them here so they carry provenance like everything else.
 *
 *   node add-manual.mjs ~/Downloads/sheeesh.mp3 \
 *     --out sheeesh.mp3 \
 *     --name "Sheeesh" --nameZh "Sheeesh" \
 *     --tier B --db "-11 dB" \
 *     --use "The drawn-out sheeesh for an unexpectedly smooth play." \
 *     --useZh "拉长的那声 sheeesh，配一次意外丝滑的操作。" \
 *     --source "https://www.myinstants.com/en/instant/sheeesh/" \
 *     --license "personal download — clear before monetizing" \
 *     --risk none
 *
 * risk: none | hot | person
 * The clip is copied to public/sfx/real/ and appended to public/manifest.json.
 * Re-running curate.mjs later will NOT delete manual entries (it only writes
 * the files it owns; manual rows stay in the manifest).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const REAL = path.join(ROOT, 'public/sfx/real');
const MANIFEST = path.join(ROOT, 'public/manifest.json');

const args = process.argv.slice(2);
const flags = {};
for (let i = 0; i < args.length; i++) {
  if (args[i].startsWith('--')) flags[args[i].slice(2)] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true;
}
const src = args[0];
if (!src || !flags.out) {
  console.error('usage: node add-manual.mjs <file> --out name.mp3 --name .. --nameZh .. --tier A|B --db "-11 dB" --use .. --useZh .. --source <url> --license .. [--risk none|hot|person] [--cat voicememe] [--catZh 梗口播]');
  process.exit(1);
}
const from = path.resolve(src);
const data = fs.readFileSync(from);
if (data.length < 2048) { console.error('refused: file smaller than 2 KB — probably not audio'); process.exit(1); }
const isVideo = /\.(mp4|webm|mov)$/i.test(flags.out || src);
const magic4 = data.subarray(0, 4);
const ftyp = data.subarray(4, 8).equals(Buffer.from('ftyp'));
const webm = magic4.equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
const audioOk = magic4.subarray(0, 3).equals(Buffer.from('ID3')) || magic4.equals(Buffer.from('OggS')) || magic4.equals(Buffer.from('RIFF')) || (magic4[0] === 0xff && (magic4[1] & 0xe0) === 0xe0);
const ok = isVideo ? (ftyp || webm) : audioOk;
if (!ok) { console.error('refused: magic does not match ' + (isVideo ? 'mp4/webm' : 'mp3/ogg/wav') + ' (' + magic4.toString('hex') + ')'); process.exit(1); }

if (isVideo) {
  const MEMES = path.join(ROOT, 'public/memes');
  const MJ = path.join(ROOT, 'public/memes.json');
  fs.mkdirSync(MEMES, { recursive: true });
  fs.copyFileSync(from, path.join(MEMES, flags.out));
  const m = fs.existsSync(MJ) ? JSON.parse(fs.readFileSync(MJ, 'utf8')) : { kind: 'video', doctrine: [], sources: [], excluded: [], videos: [] };
  m.videos = m.videos || [];
  if (m.videos.some((c) => c.out === flags.out)) { console.error('refused: memes.json already has ' + flags.out); process.exit(1); }
  m.videos.push({
    out: flags.out, file: 'memes/' + flags.out,
    name: flags.name || flags.out, nameZh: flags.nameZh || flags.name || flags.out,
    tier: flags.tier || 'B', cat: flags.cat || 'manual', catZh: flags.catZh || '手动添加',
    use: flags.use || '', useZh: flags.useZh || '', maxSec: Number(flags.maxsec || 2), risk: flags.risk || 'none',
    source: 'manual: ' + (flags.source || 'downloaded by owner'), license: flags.license || 'personal download — clear before monetizing',
    url: flags.source || '', srcPath: path.basename(from),
  });
  m.counts = { video: m.videos.length };
  m.generated = new Date().toISOString();
  fs.writeFileSync(MJ, JSON.stringify(m, null, 2));
  console.log(`added memes/${flags.out} (${(data.length / 1048576).toFixed(1)} MB) · risk ${flags.risk || 'none'} · maxSec ${flags.maxsec || 2} · videos total ${m.videos.length}`);
  process.exit(0);
}

fs.mkdirSync(REAL, { recursive: true });
const to = path.join(REAL, flags.out);
fs.copyFileSync(from, to);

const m = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
if (m.real.some((c) => c.out === flags.out)) { console.error('refused: manifest already has ' + flags.out); process.exit(1); }
m.real.push({
  out: flags.out, file: 'sfx/real/' + flags.out,
  name: flags.name || flags.out, nameZh: flags.nameZh || flags.name || flags.out,
  tier: flags.tier || 'B', cat: flags.cat || 'voicememe', catZh: flags.catZh || '梗口播',
  use: flags.use || '', useZh: flags.useZh || '', db: flags.db || '-10 dB',
  source: 'manual: ' + (flags.source || 'downloaded by owner'), license: flags.license || 'personal download — clear before monetizing',
  url: flags.source || '', srcPath: path.basename(from), risk: flags.risk || 'none',
});
m.counts.real = m.real.length;
m.generated = new Date().toISOString();
fs.writeFileSync(MANIFEST, JSON.stringify(m, null, 2));
console.log(`added sfx/real/${flags.out} (${(data.length / 1024).toFixed(0)} KB) · tier ${flags.tier || 'B'} · risk ${flags.risk || 'none'} · real total ${m.real.length}`);
