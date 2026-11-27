/**
 * Pony Shop —— 小马币只买装饰，不买战力。
 *
 * 设计约束（来自项目蓝图 §5）：
 *   1. 装饰品不影响 ELO、段位、匹配、任何计分。
 *   2. 防刷：扣币走数据库事务，余额不足直接拒绝；同一件物品只能买一次
 *      （主键约束兜底），重复请求不会重复扣款。
 *   3. 价格与目录由服务端决定，前端只负责展示，改不了价格。
 *
 * 数据落在三张表：cosmetic_items（目录）、cosmetic_owned（已购）、
 * cosmetic_worn（当前佩戴）。佩戴是纯展示状态，读取时不做任何权限换算。
 */
import express from 'express';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';

const router = express.Router();

export const COSMETIC_SLOTS = ['avatar_frame', 'title', 'background', 'glow'];

/** 内置目录。每次启动 upsert，价格以后端这份为准；已有物品不会被涨价覆盖掉购买记录。 */
export const CATALOG = [
  {
    key: 'frame-gold-ring',
    kind: 'avatar_frame',
    name: 'Gold Ring',
    blurb: 'A steady gold ring around your voxel face.',
    price: 120,
    rarity: 'common',
    preview: '#f4c94d'
  },
  {
    key: 'frame-violet-pulse',
    kind: 'avatar_frame',
    name: 'Violet Pulse',
    blurb: 'Slow violet breathing light. Visible on the ladder and your profile.',
    price: 260,
    rarity: 'rare',
    preview: '#8f5cf0'
  },
  {
    key: 'frame-pixel-halo',
    kind: 'avatar_frame',
    name: 'Pixel Halo',
    blurb: 'An eight-bit halo drawn one pixel at a time.',
    price: 420,
    rarity: 'epic',
    preview: '#7fd7f0'
  },
  {
    key: 'title-pony-regular',
    kind: 'title',
    name: 'Pony Regular',
    blurb: 'You show up. That is the whole flex.',
    price: 90,
    rarity: 'common',
    preview: null
  },
  {
    key: 'title-herd-favourite',
    kind: 'title',
    name: 'Herd Favourite',
    blurb: 'For the player everyone is happy to see in the queue.',
    price: 240,
    rarity: 'rare',
    preview: null
  },
  {
    key: 'title-night-shift',
    kind: 'title',
    name: 'Night Shift',
    blurb: 'Queued when everyone else logged off.',
    price: 380,
    rarity: 'epic',
    preview: null
  },
  {
    key: 'bg-dusk-field',
    kind: 'background',
    name: 'Dusk Field',
    blurb: 'The arena at golden hour, as a profile backdrop.',
    price: 300,
    rarity: 'rare',
    preview: 'linear-gradient(160deg,#2a2140,#11121b 60%,#c79a1e)'
  },
  {
    key: 'bg-neon-stable',
    kind: 'background',
    name: 'Neon Stable',
    blurb: 'Violet light through the stable doors.',
    price: 520,
    rarity: 'epic',
    preview: 'linear-gradient(160deg,#713bce,#11121b 55%,#8f5cf0)'
  },
  {
    key: 'glow-soft-gold',
    kind: 'glow',
    name: 'Soft Gold Glow',
    blurb: 'A warm outline on your name in lists.',
    price: 160,
    rarity: 'common',
    preview: '#f4c94d'
  },
  {
    key: 'glow-violet-arc',
    kind: 'glow',
    name: 'Violet Arc',
    blurb: 'A thin electric arc that follows your name.',
    price: 340,
    rarity: 'rare',
    preview: '#8f5cf0'
  }
];

const nowIso = () => new Date().toISOString();

/** 把内置目录写进数据库。幂等：已存在的物品只更新文案与价格，不动购买记录。 */
export function seedCatalog() {
  const upsert = db.prepare(
    `INSERT INTO cosmetic_items (key, kind, name, blurb, price, rarity, preview, active)
     VALUES (@key, @kind, @name, @blurb, @price, @rarity, @preview, 1)
     ON CONFLICT(key) DO UPDATE SET
       kind = excluded.kind,
       name = excluded.name,
       blurb = excluded.blurb,
       price = excluded.price,
       rarity = excluded.rarity,
       preview = excluded.preview,
       active = 1`
  );
  const run = db.transaction((items) => items.forEach((item) => upsert.run(item)));
  run(CATALOG);
}

function ownedSet(userId) {
  return new Set(
    db
      .prepare('SELECT item_key FROM cosmetic_owned WHERE user_id = ?')
      .all(userId)
      .map((row) => row.item_key)
  );
}

function wornFor(userId) {
  return (
    db.prepare('SELECT * FROM cosmetic_worn WHERE user_id = ?').get(userId) || {
      avatar_frame: null,
      title: null,
      background: null,
      glow: null
    }
  );
}

function balanceOf(userId) {
  const row = db.prepare('SELECT coins FROM tourney_ratings WHERE user_id = ?').get(userId);
  return row ? row.coins : 0;
}

/** 公开：目录 + 每个槽位。不需要登录。 */
router.get('/catalog', (req, res) => {
  const items = db
    .prepare('SELECT key, kind, name, blurb, price, rarity, preview FROM cosmetic_items WHERE active = 1 ORDER BY kind, price')
    .all();
  res.setHeader('Cache-Control', 'no-store');
  res.json({ slots: COSMETIC_SLOTS, items, balanceDigest: null });
});

/** 公开：某个玩家佩戴了什么。资料页用它渲染，不需要登录。 */
router.get('/worn/:username', (req, res) => {
  const user = db.prepare('SELECT id, username FROM users WHERE username = ? COLLATE NOCASE').get(req.params.username);
  if (!user) {
    res.status(404).json({ error: 'Player not found.' });
    return;
  }
  const worn = wornFor(user.id);
  const keys = [worn.avatar_frame, worn.title, worn.background, worn.glow].filter(Boolean);
  const details = keys.length
    ? db
        .prepare(
          `SELECT key, kind, name, rarity, preview FROM cosmetic_items
           WHERE key IN (${keys.map(() => '?').join(',')})`
        )
        .all(...keys)
    : [];

  const byKind = Object.fromEntries(details.map((item) => [item.kind, item]));
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    username: user.username,
    worn: {
      avatar_frame: byKind.avatar_frame || null,
      title: byKind.title || null,
      background: byKind.background || null,
      glow: byKind.glow || null
    }
  });
});

/** 私有：我的余额、已购、当前佩戴。 */
router.get('/me', requireAuth, (req, res) => {
  const owned = db
    .prepare(
      `SELECT o.item_key AS key, o.price_paid, o.acquired_at, i.kind, i.name, i.rarity, i.preview
       FROM cosmetic_owned o JOIN cosmetic_items i ON i.key = o.item_key
       WHERE o.user_id = ? ORDER BY o.acquired_at DESC`
    )
    .all(req.user.id);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ coins: balanceOf(req.user.id), owned, worn: wornFor(req.user.id) });
});

/**
 * 购买。事务内完成"查余额 -> 扣币 -> 记账 -> 写入持有"，
 * 任何一步失败全部回滚，不存在扣了钱没拿到东西的窗口。
 */
router.post('/buy/:key', requireAuth, (req, res) => {
  const item = db.prepare('SELECT * FROM cosmetic_items WHERE key = ? AND active = 1').get(req.params.key);
  if (!item) {
    res.status(404).json({ error: 'Item not found.' });
    return;
  }

  const already = db
    .prepare('SELECT 1 FROM cosmetic_owned WHERE user_id = ? AND item_key = ?')
    .get(req.user.id, item.key);
  if (already) {
    res.status(409).json({ error: 'You already own this.' });
    return;
  }

  try {
    const result = db.transaction(() => {
      const rating = db
        .prepare('SELECT coins FROM tourney_ratings WHERE user_id = ?')
        .get(req.user.id);
      const balance = rating ? rating.coins : 0;
      if (balance < item.price) {
        return { ok: false, status: 402, error: 'Not enough pony coins.', balance, price: item.price };
      }

      db.prepare('UPDATE tourney_ratings SET coins = coins - ? WHERE user_id = ?').run(item.price, req.user.id);
      const after = balance - item.price;

      // 负数是支出。coin_ledger 的唯一索引 (user_id, reason, ref_type, ref_id)
      // 让"同一件物品"天然只能扣一次，重复请求被数据库挡下。
      db.prepare(
        `INSERT OR IGNORE INTO coin_ledger (user_id, amount, balance_after, reason, ref_type, ref_id, created_at)
         VALUES (?, ?, ?, 'shop-purchase', 'cosmetic', ?, ?)`
      ).run(req.user.id, -item.price, after, item.key, nowIso());

      db.prepare(
        'INSERT INTO cosmetic_owned (user_id, item_key, price_paid, acquired_at) VALUES (?, ?, ?, ?)'
      ).run(req.user.id, item.key, item.price, nowIso());

      return { ok: true, balance: after, item };
    })();

    if (!result.ok) {
      res.status(result.status).json({ error: result.error, balance: result.balance, price: result.price });
      return;
    }
    res.json({ ok: true, balance: result.balance, item: result.item });
  } catch (error) {
    // 并发下的双花：两次请求同时通过 already 检查时，主键冲突会落到这里。
    if (String(error.message).includes('UNIQUE')) {
      res.status(409).json({ error: 'You already own this.' });
      return;
    }
    throw error;
  }
});

/** 佩戴 / 脱下。传 null 表示脱下该槽位。只允许佩戴已拥有的物品。 */
router.post('/wear', requireAuth, (req, res) => {
  const { slot, key } = req.body || {};
  if (!COSMETIC_SLOTS.includes(slot)) {
    res.status(400).json({ error: 'Unknown slot.' });
    return;
  }

  if (key !== null && key !== undefined) {
    const item = db.prepare('SELECT * FROM cosmetic_items WHERE key = ?').get(key);
    if (!item || item.kind !== slot) {
      res.status(400).json({ error: 'That item does not fit this slot.' });
      return;
    }
    const owned = db
      .prepare('SELECT 1 FROM cosmetic_owned WHERE user_id = ? AND item_key = ?')
      .get(req.user.id, key);
    if (!owned) {
      res.status(403).json({ error: 'You do not own this item.' });
      return;
    }
  }

  const current = wornFor(req.user.id);
  const next = {
    avatar_frame: current.avatar_frame ?? null,
    title: current.title ?? null,
    background: current.background ?? null,
    glow: current.glow ?? null
  };
  next[slot] = key ?? null;

  db.prepare(
    `INSERT INTO cosmetic_worn (user_id, avatar_frame, title, background, glow, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       avatar_frame = excluded.avatar_frame,
       title = excluded.title,
       background = excluded.background,
       glow = excluded.glow,
       updated_at = excluded.updated_at`
  ).run(req.user.id, next.avatar_frame, next.title, next.background, next.glow, nowIso());

  res.json({ ok: true, worn: next });
});

export default router;
