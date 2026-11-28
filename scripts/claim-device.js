/**
 * 开发者账号：创建、绑设备、解绑。
 *
 *   # 第一次：创建开发者账号（角色 dev），并打印一次性密码
 *   node scripts/claim-device.js --create --user PonyDev
 *
 *   # 绑定到当前这台机器（在你自己的电脑上跑）
 *   node scripts/claim-device.js --bind --user PonyDev --device <设备码>
 *
 *   # 解绑（账号丢了、换电脑了）
 *   node scripts/claim-device.js --release --user PonyDev
 *
 * 设备码从哪来：浏览器控制台执行 `window.__hpaDevice()`，
 * 或打开 /dev 页面，上面会直接显示。见 client/src/device.ts。
 *
 * 为什么绑定必须走服务器命令行：如果能在网页上绑定，那它就防不住任何人了。
 */
import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import path from 'node:path';

const args = process.argv.slice(2);
const argOf = (n, d) => {
  const i = args.indexOf(n);
  return i >= 0 && args[i + 1] ? args[i + 1] : d;
};

const dbPath = path.resolve(argOf('--db', process.env.DB_PATH || 'server/data/pg3d.db'));
const username = argOf('--user', '');
const device = argOf('--device', '');

const flags = ['--create', '--bind', '--release'].filter((f) => args.includes(f));
if (flags.length !== 1) {
  console.error('用法: --create | --bind | --release（三选一）');
  process.exit(1);
}
if (!username) {
  console.error('必须指定 --user <用户名>');
  process.exit(1);
}

const db = new Database(dbPath);
db.pragma('journal_mode = WAL');

const find = () =>
  db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE').get(username) || null;

const columns = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
if (!columns.includes('device_id')) db.exec('ALTER TABLE users ADD COLUMN device_id TEXT');

if (args.includes('--create')) {
  if (find()) {
    console.error(`账号已存在：${username}。用 --bind 或 --release。`);
    process.exit(1);
  }
  if (!/^[A-Za-z0-9_]{3,18}$/.test(username)) {
    console.error('用户名必须是 3-18 位字母、数字或下划线。');
    process.exit(1);
  }

  // 一次性密码：脚本打印一次，之后只有用户手上这一份。不写进任何文件。
  const password = `hpa-${crypto.randomBytes(9).toString('base64url')}`;
  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO users (username, email, password_hash, role, status, country, bio, is_demo, created_at)
       VALUES (?, ?, ?, 'dev', 'active', NULL, 'Developer console account.', 0, ?)`
    )
    .run(username, `${username.toLowerCase()}@local.dev`, bcrypt.hashSync(password, 10), now);

  // 第一次登录会读这张表拿金币余额，先建好一行。
  const hasRating = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='tourney_ratings'").get();
  if (hasRating) {
    db.prepare('INSERT OR IGNORE INTO tourney_ratings (user_id, updated_at) VALUES (?, ?)').run(
      info.lastInsertRowid,
      now
    );
  }

  console.log('开发者账号已创建。');
  console.log(`  用户名: ${username}`);
  console.log(`  密码:   ${password}`);
  console.log('这个密码只显示这一次。登录后请立刻改掉。');
  console.log(`还没有绑定设备。在你自己的电脑上执行: node scripts/claim-device.js --bind --user ${username} --device <设备码>`);
} else if (args.includes('--bind')) {
  if (!device) {
    console.error('必须指定 --device <设备码>。在浏览器里执行 window.__hpaDevice() 获取。');
    process.exit(1);
  }
  const user = find();
  if (!user) {
    console.error(`账号不存在：${username}`);
    process.exit(1);
  }
  if (user.device_id && user.device_id !== device) {
    console.error('该账号已经绑定了另一台设备。要换绑，先跑 --release。');
    process.exit(1);
  }
  db.prepare('UPDATE users SET device_id = ? WHERE id = ?').run(device, user.id);
  console.log(`已把 ${username} 绑定到设备 ${device.slice(0, 12)}…`);
} else {
  const user = find();
  if (!user) {
    console.error(`账号不存在：${username}`);
    process.exit(1);
  }
  db.prepare('UPDATE users SET device_id = NULL WHERE id = ?').run(user.id);
  console.log(`${username} 的设备绑定已解除。现在任何设备都能登录这个账号。`);
}

db.close();
