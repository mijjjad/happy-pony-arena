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
const magic = data.subarray(0, 4);
const ok = magic.subarray(0, 3).equals(Buffer.from('ID3')) || magic.equals(Buffer.from('OggS')) || magic.equals(Buffer.from('RIFF')) || (magic[0] === 0xff && (magic[1] & 0xe0) === 0xe0);
if (!ok) { console.error('refused: not mp3/ogg/wav (magic ' + magic.toString('hex') + ')'); process.exit(1); }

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
