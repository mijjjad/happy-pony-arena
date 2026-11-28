/**
 * 消耗品与新手福利的表结构。
 *
 * 跟 cosmetic_owned 的区别：
 *   cosmetic_owned 是"拥有制"——每件装饰每个账号只能买一次，主键兜底。
 *   user_consumables 是"库存制"——同一件道具可以买多张，用掉一张减一。
 *
 * founder_grants 记录新手福利的发放，避免重复发（主键 user_id + kind）。
 */

export function ensureShopSchema(db) {
  db.exec(`
CREATE TABLE IF NOT EXISTS user_consumables (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_key TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT,
  PRIMARY KEY (user_id, item_key)
);

CREATE INDEX IF NOT EXISTS idx_user_consumables_user ON user_consumables(user_id);

CREATE TABLE IF NOT EXISTS founder_grants (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  granted_at TEXT NOT NULL,
  PRIMARY KEY (user_id, kind)
);
`);
}
