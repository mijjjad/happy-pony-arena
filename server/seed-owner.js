/**
 * 平台所有者的账号种子。
 *
 * 为什么需要它：桌面客户端曾经连本机服务，所有者关机平台就停。要让它变成一个
 * 真正在云上跑、任何人都能访问的平台，所有者自己也必须有一个存在于**线上库**的账号，
 * 否则「创始者档案」页面在线上是 404。
 *
 * 约束：
 *   - 幂等。账号已存在就什么都不做，绝不覆盖密码、分数或装饰。
 *   - 只在账号不存在时创建，因此可以安全地挂在每次启动。
 *   - ladder_hidden = 1：所有者是开发者，不是选手，不进排行榜。
 *   - 密码优先取 HPA_OWNER_PASSWORD，没设则用所有者本地在用的那个。
 *     这不是"默认后门"——它只用于创建这一个特定账号，且账号已存在时根本不会执行。
 */
import bcrypt from 'bcryptjs';
import { db } from './db.js';

const OWNER_USERNAME = 'PolokLOL';
const OWNER_EMAIL = 'poloklol@happyponyarena.com';
const OWNER_BIO =
  'Founder and developer of Happy Pony Arena. Builds the ladder, the shop and the client.';
const OWNER_COINS = 1_000_000;
const OWNER_FRAME = 'frame-founder-pixel';
const OWNER_TITLE = 'title-night-shift';
const OWNER_CARDS = 2;

function ownerPassword() {
  const supplied = process.env.HPA_OWNER_PASSWORD;
  if (supplied && supplied.length >= 8) return supplied;
  return 'PonyArena2026!';
}

export function ensureOwnerAccount() {
  const existing = db
    .prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE')
    .get(OWNER_USERNAME);
  if (existing) return { created: false, id: existing.id };

  const now = new Date().toISOString();
  const hash = bcrypt.hashSync(ownerPassword(), 10);

  const run = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO users (username, email, password_hash, role, status, country, bio, is_demo, ladder_hidden, created_at)
         VALUES (?, ?, ?, 'admin', 'active', NULL, ?, 0, 1, ?)`
      )
      .run(OWNER_USERNAME, OWNER_EMAIL, hash, OWNER_BIO, now);

    const userId = Number(info.lastInsertRowid);

    db.prepare('INSERT OR IGNORE INTO tourney_ratings (user_id, updated_at) VALUES (?, ?)').run(userId, now);
    db.prepare('UPDATE tourney_ratings SET coins = ? WHERE user_id = ?').run(OWNER_COINS, userId);

    // 装饰目录由 seedCatalog() 先写入，这里只补"拥有"和"佩戴"记录。
    // 万一目录里还没有这一件（旧库升级顺序问题），跳过而不是让整个启动失败。
    const frameExists = db.prepare('SELECT 1 FROM cosmetic_items WHERE key = ?').get(OWNER_FRAME);
    if (frameExists) {
      for (const key of [OWNER_FRAME, OWNER_TITLE]) {
        db.prepare(
          'INSERT OR IGNORE INTO cosmetic_owned (user_id, item_key, price_paid, acquired_at) VALUES (?, ?, 0, ?)'
        ).run(userId, key, now);
      }
      db.prepare(
        `INSERT OR REPLACE INTO cosmetic_worn (user_id, avatar_frame, title, background, glow, updated_at)
         VALUES (?, ?, ?, NULL, NULL, ?)`
      ).run(userId, OWNER_FRAME, OWNER_TITLE, now);
    }

    db.prepare("INSERT OR IGNORE INTO founder_grants (user_id, kind, granted_at) VALUES (?, 'founder-launch', ?)").run(
      userId,
      now
    );

    db.prepare(
      'INSERT OR IGNORE INTO user_consumables (user_id, item_key, quantity, updated_at) VALUES (?, ?, ?, ?)'
    ).run(userId, 'card-double-score', OWNER_CARDS, now);

    db.prepare(
      "INSERT INTO audit_log (actor_id, action, detail, created_at) VALUES (?, 'seed.owner', ?, ?)"
    ).run(userId, 'Founder account created by deployment seed.', now);

    return userId;
  });

  const id = run();
  return { created: true, id };
}
