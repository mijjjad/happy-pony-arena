/*
 * Cosmetics for a batch of users, in one query.
 *
 * The ladder shows title and glow on every row (docs/DECORATION.md F4: a
 * decoration nobody else sees is worth nothing), and the forum shows them on
 * every author chip. Fetching this per row would be N+1, so it is a single
 * join with an IN list.
 *
 * Lives in its own file because two subsystems now need it. Before stage 7 it
 * was a private function inside tourney.js, which meant the forum either had to
 * import the whole tournament module or re-implement the join — and a second
 * copy of "which key is a title" is exactly the kind of thing that drifts.
 */
import { db } from './db.js';

/** @returns {Map<number, {title: {key,name,rarity}|null, glow: {key,name,rarity}|null}>} */
export function wornForUsers(userIds) {
  const ids = [...new Set((userIds || []).filter((id) => Number.isFinite(Number(id))))];
  if (!ids.length) return new Map();
  const rows = db
    .prepare(
      `SELECT w.user_id, i.kind, i.key, i.name, i.rarity
       FROM cosmetic_worn w
       JOIN users u ON u.id = w.user_id
       JOIN cosmetic_items i
         ON (i.key = w.title AND i.kind = 'title')
         OR (i.key = w.glow AND i.kind = 'glow')
       WHERE w.user_id IN (${ids.map(() => '?').join(',')})
         AND u.status = 'active'`
    )
    .all(...ids);

  const map = new Map();
  for (const row of rows) {
    const entry = map.get(row.user_id) || { title: null, glow: null };
    if (row.kind === 'title') entry.title = { key: row.key, name: row.name, rarity: row.rarity };
    if (row.kind === 'glow') entry.glow = { key: row.key, name: row.name, rarity: row.rarity };
    map.set(row.user_id, entry);
  }
  return map;
}

/** Empty cosmetics for a user. Callers must not branch on undefined. */
export function noCosmetics() {
  return { title: null, glow: null };
}
