/**
 * 重置指定平台账号的登录密码。
 *
 *   node scripts/reset-password.js --user <username> --pass <newPassword>
 *   node scripts/reset-password.js --db server/data/pg3d.db --allow-production --user X --pass Y
 *
 * 安全：默认只作用于测试库；生产库需显式加 --allow-production。
 * 绝不触碰管理员账号，除非显式指定用户名。
 * 密码以 bcrypt 哈希写入，脚本不打印哈希。
 */
import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import path from 'node:path';

const args = process.argv.slice(2);
const argOf = (n, d) => {
  const i = args.indexOf(n);
  return i >= 0 && args[i + 1] ? args[i + 1] : d;
};

const dbPath = path.resolve(argOf('--db', 'server/data/test-3v3.db'));
const username = argOf('--user', '');
const password = argOf('--pass', '');

if (path.basename(dbPath) === 'pg3d.db' && !args.includes('--allow-production')) {
  console.error('拒绝执行：目标是生产库，需显式加 --allow-production。');
  process.exit(1);
}
if (!username || !password) {
  console.error('用法: --user <用户名> --pass <新密码>');
  process.exit(1);
}
if (password.length < 8) {
  console.error('新密码至少 8 位。');
  process.exit(1);
}

const db = new Database(dbPath);
const user = db.prepare('SELECT id, username, role, is_demo FROM users WHERE username = ? COLLATE NOCASE').get(username);
if (!user) {
  console.error(`账号不存在：${username}`);
  process.exit(1);
}
if (user.is_demo) {
  console.error('拒绝执行：这是归档 demo 账号。');
  process.exit(1);
}

db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(password, 10), user.id);

// 立即用同一套校验逻辑验证新密码可登录，不靠"应该没问题"。
const fresh = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id);
const ok = bcrypt.compareSync(password, fresh.password_hash);

console.log(`账号 ${user.username} 密码已重置。新密码校验: ${ok ? '通过' : '失败'}`);
db.close();
process.exit(ok ? 0 : 1);