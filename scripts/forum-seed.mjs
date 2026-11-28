/**
 * 论坛演示数据。
 *
 *   DB_PATH=/tmp/x.db node scripts/forum-seed.mjs
 *
 * 为什么单独一个脚本而不是塞进 demo-seed.mjs：
 * demo-seed 造的是「计分链路跑得通」的证据，它不允许有任何随机性 ——
 * 每次跑出来的 ELO 必须一样，否则截图和断言会飘。论坛数据是给眼睛看的，
 * 这里要的恰恰是「看起来像有人在说话」，两件事不该共用一份剧本。
 *
 * 只写库，不重建用户。用户由 demo-seed 建好。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const dbPath = path.resolve(process.env.DB_PATH || path.join(root, 'server', 'data', 'demo.db'));

if (path.basename(dbPath) === 'pg3d.db') {
  console.error('Refusing to seed the production database (pg3d.db).');
  process.exit(1);
}
process.env.DB_PATH = dbPath;
const { db } = await import('../server/db.js');
const { ensureForumSchema } = await import('../server/schema-forum.js');
ensureForumSchema(db);

const getUser = (name) => db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE').get(name);
const minutes = (n) => new Date(Date.now() - n * 60000).toISOString();

const users = ['PonyRider', 'NightShift', 'VoxelUnit'].map(getUser).filter(Boolean);
if (!users.length) {
  console.error('No demo users found. Run scripts/demo-seed.mjs first.');
  process.exit(1);
}
const [rider, shift, voxel] = [getUser('PonyRider'), getUser('NightShift'), getUser('VoxelUnit')];

// 让管理员能在截图里是管理员：拿 PonyRider 当站点管理员（demo 库专用）。
if (rider) db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(rider.id);

// demo 用户是刚建的，会撞上「注册不满 24 小时」的新账号限制。
// 演示库里把他们调老一点，不然每个截图都顶着一条黄色提示。
db.prepare('UPDATE users SET created_at = ? WHERE id IN (?, ?, ?)').run(
  new Date(Date.now() - 45 * 864e5).toISOString(),
  ...users.map((u) => u.id)
);

db.prepare('DELETE FROM forum_reports').run();
db.prepare('DELETE FROM forum_posts').run();
db.prepare('DELETE FROM forum_threads').run();
db.prepare('DELETE FROM forum_blocks').run();

const thread = db.prepare(
  `INSERT INTO forum_threads (category, title, body, author_id, pinned, locked, created_at)
   VALUES (?, ?, ?, ?, ?, ?, ?)`
);
const post = db.prepare(
  'INSERT INTO forum_posts (thread_id, author_id, body, created_at) VALUES (?, ?, ?, ?)'
);

function add({ category, title, body, author, pinned = 0, locked = 0, at, replies = [] }) {
  const info = thread.run(category, title, body, author.id, pinned, locked, at);
  const id = Number(info.lastInsertRowid);
  replies.forEach((r, i) => post.run(id, r.author.id, r.body, r.at ?? minutes(5 + i)));
  return id;
}

const t1 = add({
  category: 'competitive',
  title: 'Is 2050 actually reachable without a team?',
  body:
    'I climbed from 1500 to 1780 solo in three weeks, then hit a wall of four-stacks.\n\n' +
    'Genuinely asking: has anyone here reached Platinum solo this season, and if so what changed for you — loadout, timing, or just playing more?',
  author: shift ?? users[0],
  pinned: 1,
  at: minutes(600),
  replies: [
    { author: rider ?? users[0], body: 'Platinum solo is doable but the last 150 points took me longer than the first 400. The jump is mental, not mechanical.' },
    { author: voxel ?? users[0], body: 'I am stuck at 950 so take this with salt: the wall you describe is exactly where I stop being useful to my team.' },
    { author: rider ?? users[0], body: 'Also: play at the same hours. The pool is smaller than you think, and knowing three of the names on the board is worth 30 ELO.' }
  ]
});

const t2 = add({
  category: 'weapons',
  title: 'Heavy shotgun: still the answer at close range?',
  body:
    'Post-patch I keep losing point-blank fights I used to win. Same loadout, same map, same hands.\n\n' +
    'Anyone have numbers on effective range now? I am not interested in vibes-based tier lists.',
  author: rider ?? users[0],
  at: minutes(300),
  replies: [
    { author: shift ?? users[0], body: 'Effective range dropped, but the fire rate is what actually changed. You need to be one step closer than before.' },
    { author: voxel ?? users[0], body: 'Switched to the rifle for two days and my kills went up, my deaths went up more. Take that as you will.' }
  ]
});

const t3 = add({
  category: 'feedback',
  title: 'Forum needs a way to follow a thread',
  body:
    'Right now if I reply to something I have to remember to come back. A "my replies" filter would be enough — I do not need notifications.',
  author: voxel ?? users[0],
  at: minutes(120),
  replies: [
    { author: rider ?? users[0], body: 'Fair. Notifications are a whole separate problem (email, spam, unsubscribe), but a filter is cheap.' }
  ]
});

add({
  category: 'fun',
  title: 'My pony avatar looks nothing like my pony',
  body: 'Sixteen blocks and somehow the eyebrows are still wrong. Posting my shame here.',
  author: voxel ?? users[0],
  at: minutes(90)
});

add({
  category: 'announcements',
  title: 'Scoring rules page now shows the live server values',
  body:
    'Small change: the rules page reads the actual server config instead of a copy. If you ever wondered whether the doc and the code agreed — now they cannot disagree.',
  author: rider ?? users[0],
  at: minutes(80)
});

add({
  category: 'creative',
  title: 'Pixel art: the founder pony, 16x16',
  body: 'Took an hour in a 16x16 grid. Free to use as a profile picture if you want.',
  author: shift ?? users[0],
  at: minutes(40)
});

add({
  category: 'events',
  title: 'Anyone up for a Sunday scrim block?',
  body: 'Two hours, three matches, no ELO pressure. Reply with a time window and I will put a list together.',
  author: shift ?? users[0],
  at: minutes(20),
  replies: [
    { author: voxel ?? users[0], body: 'Sunday evening works for me.' },
    { author: rider ?? users[0], body: 'In, if it is after 19:00 UTC.' }
  ]
});

// 一条被举报待处理的帖子，让管理台有东西可看。
const spam = add({
  category: 'general',
  title: 'Cheap coins, DM me on telegram',
  body: 'Selling 5000 coins for 10 dollars. Fast delivery, trusted seller, many vouches.',
  author: voxel ?? users[0],
  at: minutes(12)
});

// 一条已下架 + 一条已驳回的历史，让审核台的三个状态都有内容。
const hidden = add({
  category: 'general',
  title: 'This one got removed already',
  body: 'Kept as an example of a resolved report.',
  author: shift ?? users[0],
  at: minutes(400)
});
db.prepare('UPDATE forum_threads SET hidden_at = ?, hidden_by = ?, hidden_reason = ? WHERE id = ?').run(
  minutes(380),
  rider?.id ?? null,
  'Advertisment',
  hidden
);

if (rider) {
  db.prepare(
    `INSERT INTO forum_reports (target_type, target_id, reporter_id, reason, note, created_at)
     VALUES ('thread', ?, ?, 'spam', 'Selling coins. Pretty sure this is not allowed.', ?)`
  ).run(spam, rider.id, minutes(10));
  db.prepare(
    `INSERT INTO forum_reports (target_type, target_id, reporter_id, reason, note, status, action, created_at, handled_by, handled_at)
     VALUES ('thread', ?, ?, 'off-topic', null, 'resolved', 'hide', ?, ?, ?)`
  ).run(hidden, shift?.id ?? rider.id, minutes(390), rider.id, minutes(380));
}

if (shift && voxel) {
  db.prepare('INSERT OR IGNORE INTO forum_blocks (user_id, blocked_id, created_at) VALUES (?, ?, ?)').run(
    voxel.id,
    shift.id,
    minutes(30)
  );
}

const counts = db.prepare('SELECT category, COUNT(*) n FROM forum_threads GROUP BY category').all();
console.log(`seeded ${dbPath}`);
console.log(counts.map((c) => `  ${c.category.padEnd(14)} ${c.n}`).join('\n'));
console.log(`  posts ${db.prepare('SELECT COUNT(*) n FROM forum_posts').get().n}, reports ${db.prepare('SELECT COUNT(*) n FROM forum_reports').get().n}`);
console.log('PonyRider is an admin in this demo database.');
