#!/usr/bin/env node
/**
 * Curate meme VIDEO inserts into public/memes/ and build public/memes.json.
 *
 * !! VIDEO IS A DIFFERENT LICENCE WORLD THAN AUDIO !!
 * Audio memes could be sourced CC0/MIT. Video memes are mostly copyrighted
 * TV/anime/game/streamer footage that creators use under the short-insert
 * convention. So every clip here carries an explicit risk tier and a hard
 * max-on-screen duration:
 *
 *   risk none      generic VFX / broadcast patterns — no recognizable owner
 *   risk person    a real named person's likeness — short, transformed, never the centerpiece
 *   risk copyright TV / anime / game footage — shortest of all, expect possible Content ID claims
 *
 * Doctrine (also in EDITING.md §7.7):
 *   - green-screened OVER your footage, scaled/positioned — never full-frame
 *   - never during a firefight, never over the HUD
 *   - max 3 video inserts per video; the joke must still survive with them muted
 *   - hard cut in, hard cut out; respect maxSec below
 *
 *   bash fetch-memes.sh && node curate-memes.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const SRC = path.join(ROOT, '.sources/meme-videos');
const OUT = path.join(ROOT, 'public/memes');
const MANIFEST = path.join(ROOT, 'public/memes.json');
const DRY = process.argv.includes('--dry');

const PACK = { repo: 'TranHuuDat2004/green-screen-collection', license: 'no license stated (upstream compilation)', url: 'https://github.com/TranHuuDat2004/green-screen-collection' };

const M = [];
const add = (cat, catZh, rows) => rows.forEach((r) => M.push({ cat, catZh, ...r }));

add('explode', '爆炸/核爆系', [
  { out: 'explosion-greenscreen.mp4', tier: 'A', maxSec: 1.5, risk: 'none', name: 'Explosion (green screen)', nameZh: '爆炸（绿幕）',
    use: 'The generic explosion VFX. Drop it behind a freeze-frame when the audio boom is not enough. Green-screened over your footage, never full-frame.',
    useZh: '通用爆炸 VFX。音频 boom 不够时垫在定格后面。绿幕叠在你画面上，不要满屏。' },
  { out: 'boom-greenscreen.mp4', tier: 'A', maxSec: 1.5, risk: 'none', name: 'Boom (green screen)', nameZh: '重爆（绿幕）',
    use: 'A heavier boom take for the cold open or a chapter slam.',
    useZh: '更重的一版爆，给冷开场或章节重击。' },
]);

add('react', '真人反应绿幕', [
  { out: 'emotional-damage-gs.mp4', tier: 'A', maxSec: 2, risk: 'person', name: 'Emotional Damage (green screen)', nameZh: 'Emotional Damage（绿幕）',
    use: 'The guy himself, for the loss that hurt personally. Either the video or the audio sting leads — never both at full volume.',
    useZh: '本人出场，配伤到自尊的那次失败。画面和音频二选一主导，别都满音量。' },
  { out: 'speed-skip-skip.mp4', tier: 'B', maxSec: 2, risk: 'person', name: 'IShowSpeed skip skip skip', nameZh: 'Speed skip skip skip',
    use: 'Fast-forwarding through something boring: loot screens, travel, a stalemate.',
    useZh: '快进跳过无聊部分：捡装备界面、跑路、僵持。' },
  { out: 'ksi-yes-yes.mp4', tier: 'B', maxSec: 2, risk: 'person', name: 'KSI yes yes yes', nameZh: 'KSI yes yes yes',
    use: 'A win you called in advance. Only when you actually predicted it on mic.',
    useZh: '你提前喊中了的那次赢。只有你真在麦上预测过才用。' },
  { out: 'penguinz0-wooyeah.mp4', tier: 'B', maxSec: 2, risk: 'person', name: 'penguinz0 WOO YEAH BABY', nameZh: 'penguinz0 WOO YEAH BABY',
    use: 'Over-the-top celebration for a small win. Deadpan face required.',
    useZh: '对小胜利的夸张庆祝。必须配你面无表情的脸。' },
  { out: 'matsumoto-scream.mp4', tier: 'B', maxSec: 1.5, risk: 'person', name: 'Japanese guy scream', nameZh: '日本大叔尖叫',
    use: 'The polite man losing it. For a glitch or a physics fail.',
    useZh: '体面人崩掉。配穿模或物理鬼畜。' },
  { out: 'jesse-crying.mp4', tier: 'B', maxSec: 2, risk: 'person', name: 'Jesse crying', nameZh: 'Jesse 哭',
    use: 'Ugly crying over a loss you caused yourself.',
    useZh: '为自己造成的失败丑哭。' },
  { out: 'man-crying.mp4', tier: 'B', maxSec: 2, risk: 'person', name: 'Man crying', nameZh: '男人哭',
    use: 'Quiet devastation — a nerf note, a banned account, a dead streak.',
    useZh: '安静的崩溃：削弱公告、封号、死掉的连胜。' },
]);

add('transition', '转场', [
  { out: 'tech-difficulties.mp4', tier: 'A', maxSec: 1.2, risk: 'none', name: 'Technical difficulties', nameZh: '技术困难彩条',
    use: 'The cut-away when something goes wrong off-camera, or you refuse to show it. Hard cut in, hard cut out.',
    useZh: '镜头外出事、或你拒绝展示时的切走。硬切进、硬切出。' },
]);

add('dance', '游戏/动画插入', [
  { out: 'yakuza-punch.mp4', tier: 'B', maxSec: 1.5, risk: 'copyright', name: 'Yakuza punch', nameZh: '如龙一拳',
    use: 'One clean punch for a one-shot or a melee kill. Game footage — keep it under 1.5 s.',
    useZh: '一枪秒或近战击杀时的一记干净拳。游戏素材，控制在 1.5 秒内。' },
  { out: 'chika-dance.mp4', tier: 'B', maxSec: 2, risk: 'copyright', name: 'Chika dance', nameZh: '千花舞',
    use: 'The victory dance over your end card or a too-easy win. Anime footage — short and transformed only.',
    useZh: '片尾卡或赢得太轻松时的胜利舞。动画素材，只能短用+转化。' },
]);

const EXCLUDED = [
  { files: ['Little baby crying green screen meme_720p.mp4'], why: 'Child footage. Widely circulated, but we do not build a library on a crying child.' },
  { files: ['Jim Lahey Falls Down_480p.mp4'], why: 'Broadcast TV footage (Trailer Park Boys) — highest claim risk in the pack, and not a PG3D-community staple.' },
  { files: ['memes/【Bocchi…】*, memes/【Lycoris…】*, memes/アリスダンス*, memes/Anime Green Screen *'], why: 'Copyrighted anime greenscreens. Not staples of this niche; claim risk without payoff.' },
  { files: ['input.mp4', 'input2.mp4', 'input3.mp4', 'memes/lv_0_20260615112515.mp4', 'memes/Intro gâcha.mp4'], why: 'Unknown/unlabeled uploads — no provenance, no curation.' },
];

/* ------------------------------------------------------------------ */
const errors = [];
const copied = [];
for (const e of M) {
  const from = path.join(SRC, e.out);
  if (!fs.existsSync(from)) { errors.push('missing source: ' + e.out); continue; }
  const bytes = fs.statSync(from).size;
  if (bytes < 32 * 1024) { errors.push(`suspiciously small (${bytes}B): ${e.out}`); continue; }
  const magic = fs.readFileSync(from).subarray(4, 12);
  if (!magic.subarray(0, 4).equals(Buffer.from('ftyp')) && !magic.includes(Buffer.from('webm'))) { errors.push('not mp4/webm: ' + e.out); continue; }
  if (!DRY) { fs.mkdirSync(OUT, { recursive: true }); fs.copyFileSync(from, path.join(OUT, e.out)); }
  copied.push({ ...e, file: 'memes/' + e.out, kb: Math.round(bytes / 1024), source: PACK.repo, license: PACK.license, url: PACK.url, srcPath: 'memes/' + e.out });
}

const manifest = {
  generated: new Date().toISOString(),
  kind: 'video',
  doctrine: [
    'Green-screened OVER your footage, scaled/positioned — never full-frame.',
    'Never during a firefight, never over the HUD.',
    'Max 3 video inserts per video; the joke must survive with them muted.',
    'Hard cut in, hard cut out. Respect maxSec.',
    'risk person/copyright = short + transformed + expect possible Content ID claims. Never the centerpiece.',
  ],
  counts: { video: copied.length },
  sources: [PACK],
  excluded: EXCLUDED,
  videos: copied,
};
if (!DRY) fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2));

const mb = (copied.reduce((a, c) => a + c.kb, 0) / 1024).toFixed(1);
console.log(`${DRY ? '[dry] ' : ''}video → public/memes/  ${copied.length} clips, ${mb} MB`);
const byRisk = {};
for (const c of copied) byRisk[c.risk] = (byRisk[c.risk] || 0) + 1;
console.log('  risk:', Object.entries(byRisk).map(([k, v]) => `${k} ×${v}`).join(' · '));
console.log(`manifest → public/memes.json`);
if (errors.length) { console.log(`\n⚠ ${errors.length} problem(s):`); errors.forEach((e) => console.log('   -', e)); }
else console.log('\n✓ every curated video resolved');
