/**
 * 清理自动化测试遗留的测试账号。只删测试前缀，绝不碰真实用户。
 *   node scripts/cleanup-test-users.js            # 测试库
 */
import Database from 'better-sqlite3';
import path from 'node:path';

const args = process.argv.slice(2);
const i = args.indexOf('--db');
const dbPath = path.resolve(i >= 0 ? args[i + 1] : 'server/data/test-3v3.db');
if (path.basename(dbPath) === 'pg3d.db' && !args.includes('--allow-production')) {
  console.error('拒绝执行：目标是生产库。');
  process.exit(1);
}

const db = new Database(dbPath);
db.pragma('foreign_keys = ON');

const PREFIXES = ['apitesty%', '__tourney_test%'];
const found = db
  .prepare(`SELECT id, username FROM users WHERE ${PREFIXES.map(() => 'username LIKE ?').join(' OR ')}`)
  .all(...PREFIXES);

if (!found.length) {
  console.log('没有测试账号需要清理。');
} else {
  console.log('将删除:', found.map((u) => u.username).join(', '));
  const ids = found.map((u) => u.id);
  const marks = ids.map(() => '?').join(',');
  // audit_log.actor_id 没有 ON DELETE CASCADE，必须先手动清理。
  const audits = db.prepare(`DELETE FROM audit_log WHERE actor_id IN (${marks})`).run(...ids);
  console.log('先清理审计日志', audits.changes, '条');
  const r = db
    .prepare(`DELETE FROM users WHERE ${PREFIXES.map(() => 'username LIKE ?').join(' OR ')}`)
    .run(...PREFIXES);
  console.log('已删除', r.changes, '个测试账号（级联清理其战绩/积分/账本）');
}

console.log('剩余用户:', db.prepare('SELECT COUNT(*) n FROM users').get().n);
console.log('旧 matches:', db.prepare('SELECT COUNT(*) n FROM matches').get().n);
console.log('锦标赛战绩:', db.prepare('SELECT COUNT(*) n FROM tourney_matches').get().n);
db.close();