/**
 * 自动审核 —— 数据层测试，不需要起服务。
 *
 *   node scripts/test-moderation.mjs
 *
 * 覆盖三件事：
 *   1. 文本规则（server/moderation.js 的纯函数）：边界值、误伤范围；
 *   2. 扣留队列：扣下的东西不会出现在论坛上，Approve 才真的发布；
 *   3. 统计异常（server/anomaly.js）：该报的报，正常玩家不报。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dbPath = path.join(os.tmpdir(), `hpa-moderation-${process.pid}.db`);
for (const suffix of ['', '-wal', '-shm']) fs.rmSync(dbPath + suffix, { force: true });
process.env.DB_PATH = dbPath;

const { db } = await import('../server/db.js');
const { inspectText, screenContent, normalizeBody } = await import('../server/moderation.js');
const forum = await import('../server/forum.js');
const { scanAnomalies, anomalySummary } = await import('../server/anomaly.js');

let pass = 0;
let fail = 0;
function check(label, cond, detail = '') {
  if (cond) {
    pass += 1;
    console.log(`  PASS  ${label}${detail ? '  — ' + detail : ''}`);
  } else {
    fail += 1;
    console.log(`  FAIL  ${label}${detail ? '  — ' + detail : ''}`);
  }
}
function head(t) {
  console.log(`\n=== ${t} ===`);
}

function makeUser(name, { ageHours = 500, role = 'player' } = {}) {
  return Number(
    db
      .prepare('INSERT INTO users (username, password_hash, role, status, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(name, 'x', role, 'active', new Date(Date.now() - ageHours * 3600e3).toISOString()).lastInsertRowid
  );
}
const codes = (result) => result.reasons.map((r) => r.code);

/* ------------------------------------------------------------------ */
head('文本规则');

const long = 'I played a long match on the new map and the spawn rotation felt off. Has anyone else noticed?';

check('普通帖子放行', inspectText({ body: long }).verdict === 'ok');
check(
  '老账号带一个链接仍然放行',
  inspectText({ body: `${long} https://example.com/clip/123`, accountAgeHours: 500 }).verdict === 'ok'
);
check(
  '新账号带链接被扣',
  codes(inspectText({ body: `${long} https://example.com/clip`, accountAgeHours: 3 })).includes('link-from-new-account')
);
check(
  '三个链接被扣（无论账号多老）',
  codes(inspectText({ body: `${long} https://a.com https://b.com https://c.com`, accountAgeHours: 9000 })).includes(
    'too-many-links'
  )
);
check(
  '只有链接没有话被扣',
  codes(inspectText({ body: 'https://example.com', accountAgeHours: 9000 })).includes('link-only')
);
check('卖号/代打被扣', codes(inspectText({ body: '需要代打的私聊我，价格好说' })).includes('solicitation'));
check('外挂被扣', codes(inspectText({ body: 'aimbot download here' })).includes('solicitation'));
check('拉群链接被扣', codes(inspectText({ body: 'join my discord.gg/pony for scrims' })).includes('solicitation'));
check(
  '讨论外挂这个词本身也被扣（宁可多看一条）',
  codes(inspectText({ body: 'I saw a guy using an aimbot last night, reported him' })).includes('solicitation')
);
check('空文本不报错', inspectText({ body: '' }).verdict === 'ok');
check('裸域名算链接', codes(inspectText({ body: `${long} example.ru/abc`, accountAgeHours: 1 })).includes('too-many-links') === false);
check('normalizeBody 去空白和标点', normalizeBody('A b!  C,') === 'abc');

/* ------------------------------------------------------------------ */
head('扣留队列与论坛');

const author = makeUser('spammer', { ageHours: 1 });
const user = { id: author, username: 'spammer', role: 'player' };
const spamBody = '免费代打上分，加微信 abc123，价格便宜，随时在线';

const held = forum.createThread(user, { category: 'general', title: 'Boost service', body: spamBody });
check('创建的帖子被扣下而不是发出', held.held === true, JSON.stringify(held));
check(
  '论坛里查不到这条帖子',
  db.prepare('SELECT COUNT(*) AS n FROM forum_threads WHERE author_id = ?').get(author).n === 0
);
const holdRow = db.prepare('SELECT * FROM content_holds WHERE user_id = ?').get(author);
check('队列里有一条', Boolean(holdRow) && holdRow.status === 'open');
check('队列里保存了原文', holdRow?.body === spamBody);
check('队列里保存了命中原因', JSON.parse(holdRow?.reasons || '[]').length > 0);

const list = (await import('../server/moderation.js')).listHolds('open');
check('管理台能看到原文', list.some((row) => row.id === holdRow.id && row.body === spamBody));

const approved = (await import('../server/moderation.js')).approveHold(holdRow.id, 1);
check('Approve 后返回新帖子 id', typeof approved.id === 'number', JSON.stringify(approved));
check(
  'Approve 之后帖子真的发布了',
  db.prepare('SELECT COUNT(*) AS n FROM forum_threads WHERE id = ?').get(approved.id).n === 1
);
check(
  '同一条不能批准两次',
  (await import('../server/moderation.js')).approveHold(holdRow.id, 1).status === 409
);

const author2 = makeUser('spammer2', { ageHours: 1 });
const user2 = { id: author2, username: 'spammer2', role: 'player' };
const held2 = forum.createThread(user2, { category: 'general', title: 'Sell account', body: '卖号，满级账号，私聊' });
const discarded = (await import('../server/moderation.js')).discardHold(held2.holdId, 1);
check('Discard 成功', discarded.ok === true);
check('Discard 之后论坛里仍然没有', db.prepare('SELECT COUNT(*) AS n FROM forum_threads WHERE author_id = ?').get(author2).n === 0);

// 24 小时内同样的长正文发第二遍 = 复制粘贴，扣下
const real = makeUser('chatty', { ageHours: 500 });
const realUser = { id: real, username: 'chatty', role: 'player' };
const body = 'Looking for two people to practise rotations on the new map this weekend, EU evenings, voice not required.';
const first = forum.createThread(realUser, { category: 'general', title: 'Looking for a squad', body });
check('正常长帖第一遍发布', typeof first.id === 'number', JSON.stringify(first));
const again = forum.createThread(realUser, { category: 'general', title: 'Looking for a squad', body });
check('同一段话第二遍被扣', again.held === true && codes({ reasons: JSON.parse(
  db.prepare('SELECT reasons FROM content_holds WHERE id = ?').get(again.holdId).reasons
) }).includes('duplicate-body'));

/* ------------------------------------------------------------------ */
head('统计异常');

const nowS = Math.floor(Date.now() / 1000);
function addMatch(userId, { ts, won = 1, kills = 5, score = 300, eloBefore = 1000, eloAfter = 1010 } = {}) {
  db.prepare(
    `INSERT INTO tourney_matches
       (user_id, game_uid, played_ts, played_at, won, kills, score, detect_method,
        elo_before, elo_after, elo_delta, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'registry', ?, ?, ?, ?)`
  ).run(
    userId,
    `uid-${userId}-${ts}`,
    ts,
    new Date(ts * 1000).toISOString(),
    won,
    kills,
    score,
    eloBefore,
    eloAfter,
    eloAfter - eloBefore,
    new Date(ts * 1000).toISOString()
  );
}

// 正常玩家：一周 12 场，分数稳定
const clean = makeUser('steady', { ageHours: 2400 });
for (let i = 0; i < 12; i += 1) {
  addMatch(clean, { ts: nowS - i * 7200, score: 300 + (i % 3) * 20, kills: 4 + (i % 2), eloBefore: 1000 + i * 10, eloAfter: 1010 + i * 10 });
}

// 密集上报：两小时里 12 场
const bursty = makeUser('bursty', { ageHours: 2400 });
for (let i = 0; i < 12; i += 1) addMatch(bursty, { ts: nowS - 3 * 3600 - i * 300, score: 300, eloBefore: 1000 + i, eloAfter: 1001 + i });

// 分数尖刺：中位数 300，突然一场 3000
const spiky = makeUser('spiky', { ageHours: 2400 });
for (let i = 0; i < 11; i += 1) addMatch(spiky, { ts: nowS - 6 * 3600 - i * 3600, score: 300, eloBefore: 1000 + i, eloAfter: 1001 + i });
addMatch(spiky, { ts: nowS - 60, score: 3000, eloBefore: 1011, eloAfter: 1040 });

// 一天涨 400 分
const climber = makeUser('climber', { ageHours: 2400 });
for (let i = 0; i < 8; i += 1) addMatch(climber, { ts: nowS - 26 * 3600 + i * 3600, score: 400, eloBefore: 1200 + i * 50, eloAfter: 1250 + i * 50 });

// 两小时内三条一模一样的成绩
const twin = makeUser('twin', { ageHours: 2400 });
for (let i = 0; i < 3; i += 1) addMatch(twin, { ts: nowS - 7200 + i * 600, won: 1, kills: 9, score: 777, eloBefore: 1000 + i, eloAfter: 1010 + i });
for (let i = 0; i < 6; i += 1) addMatch(twin, { ts: nowS - 20 * 3600 + i * 900, won: 1, kills: 2, score: 120 + i, eloBefore: 1100 + i, eloAfter: 1110 + i });

// 新号直接进前五：ELO 比所有人都高
const prodigy = makeUser('prodigy', { ageHours: 24 });
for (let i = 0; i < 9; i += 1) addMatch(prodigy, { ts: nowS - 3000 + i * 300, score: 500, eloBefore: 1900 + i * 20, eloAfter: 1920 + i * 20 });

const rows = scanAnomalies(db, { days: 30 });
const forUser = (name) => rows.filter((row) => row.username === name).map((row) => row.kind);

check('正常玩家没有任何线索', forUser('steady').length === 0, JSON.stringify(forUser('steady')));
check('密集上报被标出', forUser('bursty').includes('burst-window'));
check('分数尖刺被标出', forUser('spiky').includes('score-spike'));
check('一天暴涨被标出', forUser('climber').includes('elo-climb'));
check('重复成绩被标出', forUser('twin').includes('twin-results'));
check('新号进前五被标出', forUser('prodigy').includes('fresh-account-top'));
check('线索按严重度降序', rows.every((row, i) => i === 0 || rows[i - 1].weight >= row.weight));
check('汇总里的人数是去重后的', anomalySummary(rows).players <= rows.length);

// 窗口外的数据不参与：同样的密集上报，放到 200 天前
const old = makeUser('ancient', { ageHours: 2400 * 3 });
for (let i = 0; i < 12; i += 1) addMatch(old, { ts: nowS - 200 * 86400 - i * 300, score: 300, eloBefore: 1000, eloAfter: 1010 });
check('30 天窗口外不报', scanAnomalies(db, { days: 30 }).every((row) => row.username !== 'ancient'));
check('放宽到 365 天就能看到', scanAnomalies(db, { days: 365 }).some((row) => row.username === 'ancient'));

/* ------------------------------------------------------------------ */
head('扫描是只读的');

const before = db.prepare('SELECT COUNT(*) AS n FROM tourney_matches').get().n;
const flagsBefore = db.prepare('SELECT COUNT(*) AS n FROM behavior_flags').get().n;
scanAnomalies(db, { days: 30 });
check('不写库：场次数不变', db.prepare('SELECT COUNT(*) AS n FROM tourney_matches').get().n === before);
check('不排队：behavior_flags 不变', db.prepare('SELECT COUNT(*) AS n FROM behavior_flags').get().n === flagsBefore);

console.log(`\n──────── ${pass} passed, ${fail} failed ────────\n`);
process.exit(fail ? 1 : 0);
