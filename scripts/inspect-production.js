/** 只读检查生产库现状，不做任何修改。 */
import Database from 'better-sqlite3';
const db = new Database('server/data/pg3d.db', { readonly: true });
console.log('--- 赛季 ---');
for (const s of db.prepare('SELECT id,number,name,status,ruleset,is_public FROM seasons ORDER BY number').all()) {
  console.log(`  #${s.number} ${s.name} | ${s.status} | ruleset=${s.ruleset} | public=${s.is_public}`);
}
console.log('--- 真实用户 ---');
for (const u of db.prepare("SELECT id,username,role,status FROM users WHERE is_demo=0").all()) {
  console.log(`  ${u.id} ${u.username} ${u.role} ${u.status}`);
}
console.log('--- 新表行数 ---');
for (const t of ['user_game_accounts','tourney_matches','tourney_ratings','tourney_sync_state','coin_ledger','behavior_flags','client_tokens']) {
  console.log(`  ${t}: ${db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n}`);
}
console.log('--- 旧数据保全 ---');
console.log('  matches:', db.prepare('SELECT COUNT(*) n FROM matches').get().n);
console.log('  ratings:', db.prepare('SELECT COUNT(*) n FROM ratings').get().n);
db.close();