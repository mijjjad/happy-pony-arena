/*
 * 账号层的小改动。
 *
 * device_id: 开发者账号绑定到的那台设备。为空 = 不限制。
 * 这属于「用户表上加一列」，所以单独放一份 DDL、单独做幂等迁移，
 * 不塞进 db.js —— 老库升级时加列必须能安全重跑。
 */

export function ensureAccountSchema(db) {
  const columns = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!columns.includes('device_id')) {
    db.exec('ALTER TABLE users ADD COLUMN device_id TEXT');
  }

  // 开发者角色本身不需要 DDL（role 是 TEXT），但需要一条约束说明：
  // 允许的值是 player / admin / dev。SQLite 加 CHECK 要重建表，不值得；
  // 这里只在应用层保证，见 server/auth.js 的 STAFF_ROLES。
}
