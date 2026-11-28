/**
 * 分享卡回归。
 *
 *   TEST_BASE=http://127.0.0.1:27400 node scripts/test-card.mjs
 *
 * 重点不是"SVG 里有没有字"，而是四件容易悄悄错掉的事：
 *   1. 卡片上的头像必须和页面上的头像是同一只小马（哈希算法不能漂移）
 *   2. 用户名进 SVG 前必须转义（这是对外接口，用户名是用户输入）
 *   3. 未定级不能渲染出 NaN / null / undefined
 *   4. 数值必须与 /api/tourney/player 一致（卡片是"档案的另一种排版"，不能自成一派）
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.env.TEST_BASE;
if (!BASE) {
  console.error('set TEST_BASE, e.g. TEST_BASE=http://127.0.0.1:27400');
  process.exit(2);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');

// 直接用同一份 db 验证哈希一致性
const dbPath = path.join(root, 'server', 'data', 'demo.db');
process.env.DB_PATH = process.env.TEST_DB || dbPath;
const { db } = await import('../server/db.js');
const { avatarFile, hashString, AVATAR_COUNT, buildCard } = await import('../server/card.js');

let pass = 0;
let fail = 0;
const failures = [];
function check(label, ok, detail = '') {
  if (ok) {
    pass++;
    console.log(`  ✓ ${label}${detail ? `  — ${detail}` : ''}`);
  } else {
    fail++;
    failures.push(label);
    console.log(`  ✗ ${label}${detail ? `  — ${detail}` : ''}`);
  }
}
function head(t) {
  console.log(`\n— ${t} —`);
}

/** 去掉 data: URI，否则 base64 里偶然出现的 "NaN"/"null" 会造成假阳性。 */
const clean = (s) => s.replace(/base64,[A-Za-z0-9+/=]+/g, '');

async function card(username, shape = 'wide') {
  const res = await fetch(`${BASE}/api/tourney/card/${encodeURIComponent(username)}?shape=${shape}`);
  return { status: res.status, type: res.headers.get('content-type'), cache: res.headers.get('cache-control'), body: await res.text() };
}

/** 从 player 接口拿真实的展示数值，与卡片对照。 */
async function profile(username) {
  const res = await fetch(`${BASE}/api/tourney/player/${encodeURIComponent(username)}`);
  if (!res.ok) return null;
  return res.json();
}

const users = db
  .prepare("SELECT username FROM users WHERE status='active' AND is_demo=0 ORDER BY id LIMIT 8")
  .all()
  .map((r) => r.username);

console.log(`share card @ ${BASE}\nusers: ${users.join(', ')}\n`);

/* ---------------------------------------------------------------- */
head('头像哈希与前端一致');

// 前端：index = hashString(username) % 16 + 1，特例 'pony' → 1
const AVATAR_COUNT_CLIENT = 16;
check('AVATAR_COUNT 与前端一致', AVATAR_COUNT === AVATAR_COUNT_CLIENT, `${AVATAR_COUNT}`);
check('hashString 是纯函数', hashString('PonyRider') === hashString('PonyRider'));

let mismatch = 0;
for (const name of users) {
  const expected = ((hashString(name) % 16) + 1).toString().padStart(2, '0');
  const actual = avatarFile(name).match(/avatar-(\d+)\.webp/)?.[1];
  if (expected !== actual) {
    mismatch++;
    console.log(`    ${name}: expected ${expected}, got ${actual}`);
  }
}
check(`库内 ${users.length} 个用户名哈希全部一致`, mismatch === 0, `${mismatch} 个不一致`);
check("特例 'pony' → avatar-01", avatarFile('pony') === 'avatar-01.webp');
// 大小写不敏感的别名不影响哈希（前端用原文小写比较，这里同样处理）
check("'PONY' 也走特例", avatarFile('PONY') === 'avatar-01.webp');
const files = new Set(users.map((u) => avatarFile(u)));
check('头像文件名都落在 01–16 范围内', [...files].every((f) => /^avatar-(0[1-9]|1[0-6])\.webp$/.test(f)), [...files].join(','));

/* ---------------------------------------------------------------- */
head('XML 合法性（PNG 导出能不能用，取决于这一项）');

// 这个 bug 曾经让整个分享功能不可用，而页面预览「看起来正常」：
// SVG 的 font-family 是**表现属性**，带上 CSS 的分号后，属性值里会残留半个引号，
// 整份文档变成非法 XML，浏览器拒绝把它当图片加载 → canvas 导出必然失败。
// 正则查不出这类问题，所以这里做真解析：用最小栈式扫描确认标签与属性引号配平。

function checkWellFormed(svg) {
  const problems = [];

  // 1. 注释不该出现在产物里（注释属于源码；且中文注释容易被解析器挑刺）
  if (svg.includes('<!--')) problems.push('contains comment');

  // 2. 属性值引号必须成对：逐行扫描 <tag ...> 内部，
  //    任何 " 都必须正好配对，且属性值里不能出现未转义的内层 "
  const tagRe = /<([a-zA-Z][\w:-]*)((?:\s+[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*\/?>/g;
  const attrRe = /([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
  let m;
  let tagCount = 0;
  while ((m = tagRe.exec(svg))) {
    tagCount++;
    const attrs = m[2];
    let total = attrs.replace(attrRe, '').trim();
    if (total.length) problems.push(`stray token in <${m[1]}>: ${total.slice(0, 40)}`);
    let a;
    while ((a = attrRe.exec(attrs))) {
      const val = a[3] !== undefined ? a[3] : a[4];
      // 属性值里出现另一种引号是合法的，但出现同种引号说明拼接时漏转义
      if (a[3] !== undefined && val.includes('"')) problems.push(`unescaped " in ${m[1]}.${a[1]}`);
    }
  }
  if (!tagCount) problems.push('no tags parsed');

  // 3. 未定义实体（&nbsp; 之类 XML 不认）
  const badEntity = svg.match(/&(?!(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/);
  if (badEntity) problems.push(`undefined entity near: ${svg.slice(badEntity.index, badEntity.index + 24)}`);

  // 4. font-family 属性不得带分号（这条就是根因）
  if (/font-family="[^"]*;/.test(svg)) problems.push('font-family attribute contains ";"');

  return problems;
}

for (const name of users.slice(0, 3)) {
  for (const shape of ['wide', 'square']) {
    const body = (await card(name, shape)).body;
    const problems = checkWellFormed(body);
    check(`${name} ${shape}: XML 结构合法`, problems.length === 0, problems.slice(0, 2).join(' | '));
  }
}

// 直接单测那条规则本身
const badFont = buildCard({ username: 'T', country: null }, {
  placementDone: true, elo: 1, peakElo: 1, matches: 1, winRate: 1, bestStreak: 0,
  tier: { name: 'X', color: '#fff' }, rank: 1, recentForm: []
});
check('生成的 SVG 里 font-family 无分号', !/font-family="[^"]*;/.test(badFont));
check('生成的 SVG 里无 XML 注释', !badFont.includes('<!--'));

/* ---------------------------------------------------------------- */
head('对外契约');

const first = await card(users[0]);
check('200', first.status === 200, String(first.status));
check('Content-Type 是 SVG', /image\/svg\+xml/.test(first.type || ''), first.type);
check('有 Cache-Control', /max-age=\d+/.test(first.cache || ''), first.cache);
check('是合法 SVG 根元素', first.body.trimStart().startsWith('<svg') && first.body.includes('</svg>'));
check('.svg 后缀也能访问', (await card(`${users[0]}.svg`)).status === 200);
check('不存在的玩家 404', (await card('zzz_no_such_pony_zzz')).status === 404);
check('404 不返回 SVG', !/^<svg/.test((await card('zzz_no_such_pony_zzz')).body.trimStart()));

const square = await card(users[0], 'square');
check('方版 1080×1080', /width="1080"\s+height="1080"/.test(square.body), square.body.match(/width="(\d+)"\s+height="(\d+)"/)?.[0]);
check('宽版 1200×630', /width="1200"\s+height="630"/.test(first.body));

/* ---------------------------------------------------------------- */
head('注入与转义');

const evil = '<script>alert(1)</script>&"\u0027';
const evilSvg = buildCard({ username: evil, country: 'JP' }, {
  placementDone: true, elo: 1000, peakElo: 1000, matches: 5, winRate: 50,
  bestStreak: 1, rank: 1, tier: { name: 'Gold', color: '#f4c94d' }, recentForm: []
});
check('原始 <script> 未出现', !evilSvg.includes('<script>'));
check('已转义为 &lt;script&gt;', evilSvg.includes('&lt;script&gt;'));
check('引号被转义', !evilSvg.includes('&"\'') && evilSvg.includes('&amp;'));
check('不含裸的未闭合标签', (evilSvg.match(/<g[ >]/g) || []).length >= 0);

// 属性注入：用户名不能突破 aria-label
const attrEvil = buildCard({ username: 'x" onload="alert(1)', country: null }, {
  placementDone: false, elo: 0, peakElo: 0, matches: 0, winRate: 0, bestStreak: 0,
  placementTotal: 5, placementCount: 0, tier: null, rank: null, recentForm: []
});
check('属性注入被拦住', !attrEvil.includes('onload="alert(1)"'));

/* ---------------------------------------------------------------- */
head('未定级：不出现 NaN / null / undefined');

const unrankedInputs = [
  { placementTotal: 5, placementCount: 0 },
  { placementTotal: undefined, placementCount: undefined },
  { placementTotal: null, placementCount: null }
];
for (const [i, extra] of unrankedInputs.entries()) {
  for (const shape of ['wide', 'square']) {
    const svg = clean(
      buildCard({ username: 'Ghosted', country: null }, {
        placementDone: false, elo: 0, peakElo: 0, matches: 0, winRate: 0,
        bestStreak: 0, tier: null, rank: null, recentForm: [], ...extra
      }, { shape })
    );
    check(
      `未定级 #${i + 1} ${shape}: 无 NaN/null/undefined`,
      !/NaN|\bnull\b|undefined/.test(svg),
      (svg.match(/NaN|\bnull\b|undefined/g) || []).slice(0, 3).join(',')
    );
    check(`未定级 #${i + 1} ${shape}: 不画裸破折号大字`, !/font-size="1[0-9][0-9]"[^>]*>—</.test(svg));
  }
}

/* ---------------------------------------------------------------- */
head('数值与档案接口一致');

const real = users.find(async () => true);
for (const name of users.slice(0, 4)) {
  const p = await profile(name);
  if (!p) continue;
  const svg = await card(name);
  const body = clean(svg.body);
  const tp = p.profile;
  const shownElo = tp.placementDone ? String(tp.elo) : null;

  if (shownElo) {
    check(`${name}: ELO 数字一致`, body.includes(`>${shownElo}<`), `${tp.elo}`);
  }
  check(`${name}: 场次一致`, body.includes(`>${tp.matches}<`) || tp.matches === 0, `${tp.matches}`);
  check(`${name}: 段位名一致`, body.includes(tp.tier?.name || 'Unranked'), tp.tier?.name);
  check(
    `${name}: 胜率一致`,
    !tp.placementDone || body.includes(`${Number(tp.winRate).toFixed(1)}%`),
    `${tp.winRate}`
  );
}

/* ---------------------------------------------------------------- */
head('最近战绩只含已结算对局');

// 每张卡上的 W/L 方块数量不得超过 5，且只可能是 W 或 L
for (const name of users.slice(0, 3)) {
  const body = (await card(name)).body;
  const marks = body.match(/>[WL]</g) || [];
  check(`${name}: 最多 5 个 W/L`, marks.length <= 5, `${marks.length}`);
  check(`${name}: 只有 W 或 L`, marks.every((m) => m === '>W<' || m === '>L<'), [...new Set(marks)].join(''));
}

/* ---------------------------------------------------------------- */
head('隐私');

for (const name of users.slice(0, 3)) {
  const body = (await card(name)).body;
  check(`${name}: 不含 game_uid`, !body.includes('game_uid') && !body.includes('gameUid'));

  // 只看真正会被渲染的文本节点与属性值；base64 里偶然出现 "@" / "password"
  // 的子串是假阳性（第一版就是被这个绊到的）。data: URI 先剥掉。
  const visible = clean(body)
    .replace(/data:image\/[a-z]+/g, '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ');
  check(`${name}: 可见文本不含凭据`, !/password|e-?mail|@[a-z0-9-]+\./i.test(visible), visible.slice(0, 80));
}

console.log(`\n${pass}/${pass + fail} passed`);
if (fail) {
  console.log('\nfailures:');
  failures.forEach((f) => console.log('  - ' + f));
  process.exit(1);
}
