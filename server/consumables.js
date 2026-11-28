/**
 * 消耗品在比赛结算时的生效逻辑。
 *
 * 两张卡：
 *   card-double-score 双倍卡 —— 本场 ELO 变动 ×2（正负都翻倍，避免"只赚不赔"破坏排行）
 *   card-score-shield 保分卡 —— 本场只保不亏：负分归零，正分照常
 *
 * 两张同时排队时先双倍再保分：赢了拿双倍，输了不扣。
 *
 * 定级局不消耗卡 —— 定级阶段还没有正式 ELO，卡留到打完定级之后的比赛才生效。
 * 所有扣库存动作都发生在 settleOne 的事务里，结算失败会一起回滚。
 */

export const DOUBLE_KEY = 'card-double-score';
export const SHIELD_KEY = 'card-score-shield';

const nowIso = () => new Date().toISOString();

/**
 * user_consumables 建表时还没有 armed 列，这里补上。
 * armed = 1 表示这张卡已经排进队列，下一场结算时生效。
 */
export function ensureConsumableColumns(db) {
  const cols = db.prepare('PRAGMA table_info(user_consumables)').all().map((c) => c.name);
  if (!cols.includes('armed')) {
    db.exec('ALTER TABLE user_consumables ADD COLUMN armed INTEGER NOT NULL DEFAULT 0');
  }
}

/**
 * 买完之后，如果这个道具还没有排队的卡，就自动排一张 —— 下一场生效。
 * 玩家不用再点"使用"，少一步操作。返回是否真的排上了。
 */
export function armAfterPurchase(db, userId, itemKey) {
  if (itemKey !== DOUBLE_KEY && itemKey !== SHIELD_KEY) return false;
  const row = db
    .prepare('SELECT armed FROM user_consumables WHERE user_id = ? AND item_key = ?')
    .get(userId, itemKey);
  if (!row || row.armed) return false;
  db.prepare(
    'UPDATE user_consumables SET armed = 1, updated_at = ? WHERE user_id = ? AND item_key = ?'
  ).run(nowIso(), userId, itemKey);
  return true;
}

/**
 * 结算时调用：改写 ELO delta，并把用掉的卡从库存里扣掉。
 * 必须跑在事务里（settleOne 本身就是事务的一部分）。
 *
 * @param {number} rawDelta matchDelta() 算出来的原始变动
 * @returns {{delta:number, used:string[], rawDelta:number}}
 */
export function applyConsumables(db, userId, rawDelta) {
  const rows = db
    .prepare(
      'SELECT item_key, quantity, armed FROM user_consumables WHERE user_id = ? AND armed = 1 AND quantity > 0'
    )
    .all(userId);

  const armed = new Set(rows.map((r) => r.item_key));
  let delta = rawDelta;
  const used = [];

  if (armed.has(DOUBLE_KEY)) {
    delta *= 2;
    used.push(DOUBLE_KEY);
  }
  if (armed.has(SHIELD_KEY) && delta < 0) {
    delta = 0;
    used.push(SHIELD_KEY);
  }

  for (const key of used) {
    db.prepare(
      `UPDATE user_consumables
       SET quantity = quantity - 1, armed = 0, updated_at = ?
       WHERE user_id = ? AND item_key = ?`
    ).run(nowIso(), userId, key);
  }

  return { delta, used, rawDelta };
}
