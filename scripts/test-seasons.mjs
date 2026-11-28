/**
 * 赛季（阶段 9 · A 方案）—— 数据层测试。不需要起服务。
 *
 *   node scripts/test-seasons.mjs
 *
 * 只作用于临时库（/tmp），跑完即删；绝不碰 server/data 下的真实库。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dbPath = path.join(os.tmpdir(), `hpa-seasons-${process.pid}.db`);
for (const suffix of ['', '-wal', '-shm']) fs.rmSync(dbPath + suffix, { force: true });
process.env.DB_PATH = dbPath;

const { db } = await import('../server/db.js');
const { listSeasons, seasonDetail, seasonBoard, settleSeason, playerSeasons, currentSeasonFor } = await import(
  '../server/season-tourney.js'
);
const { hallOfFame, champions, records, legends } = await import('../server/hall-of-fame.js');

let pass = 0;
let fail = 0;
function check(label, cond, detail = '') {
  if (cond) {
    pass += 1;
    console.log(`  PASS  ${label}${detail ? '  — ' + detail : ''}`);
  } else {
    fail += 1;
    console.log(`  FAIL  ${label}${detail ? '  — ' + detail : ''}`);
  }
}
function head(t) {
  console.log(`\n=== ${t} ===`);
}

/* ---------- 数据 ---------- */
const now = new Date();
const iso = (d) => d.toISOString();
const start = iso(new Date(now.getTime() - 7 * 864e5));
const end = iso(new Date(now.getTime() + 7 * 864e5));
const before = iso(new Date(now.getTime() - 30 * 864e5));

function user(name) {
  return Number(
    db
      .prepare("INSERT INTO users (username, password_hash, role, status, is_demo, created_at) VALUES (?, 'x', 'player', 'active', 0, ?)")
      .run(name, iso(now)).lastInsertRowid
  );
}
function rating(userId, elo, matches, wins, placed = 1) {
  db.prepare(
    `INSERT INTO tourney_ratings (user_id, elo, peak_elo, placement_done, placement_count, matches, wins, coins, updated_at)
     VALUES (?, ?, ?, ?, 5, ?, ?, 0, ?)`
  ).run(userId, elo, elo + 20, placed, matches, wins, iso(now));
}
function match(userId, playedAt, won, delta, uid) {
  db.prepare(
    `INSERT INTO tourney_matches (user_id, game_uid, played_ts, played_at, won, kills, score, detect_method, elo_delta, is_placement, created_at)
     VALUES (?, ?, ?, ?, ?, 10, 300, 'trophy', ?, 0, ?)`
  ).run(userId, uid, Math.floor(new Date(playedAt).getTime() / 1000), playedAt, won ? 1 : 0, delta, iso(now));
}
function season(number, status = 'active', s = start, e = end) {
  return Number(
    db
      .prepare(
        "INSERT INTO seasons (number, name, start_at, end_at, status, is_public) VALUES (?, ?, ?, ?, ?, 1)"
      )
      .run(number, `Season ${String(number).padStart(2, '0')}`, s, e, status).lastInsertRowid
  );
}

const alice = user('alice');
const bob = user('bob');
const carol = user('carol'); // 没完成定级
rating(alice, 1420, 12, 8);
rating(bob, 1310, 10, 5);
rating(carol, 1900, 9, 9, 0);

match(alice, iso(new Date(now.getTime() - 2 * 864e5)), true, 18, 'uid-a1');
match(alice, iso(new Date(now.getTime() - 3 * 864e5)), true, 12, 'uid-a2');
match(bob, iso(new Date(now.getTime() - 4 * 864e5)), false, -9, 'uid-b1');
// 窗口外的比赛：不该被算进本赛季场次
match(bob, before, true, 40, 'uid-b0');

const activeId = season(1);

head('进行中的赛季（活榜）');
const live = seasonBoard(db.prepare('SELECT * FROM seasons WHERE id = ?').get(activeId), 50);
check('只列完成定级的人', live.length === 2, `got ${live.length}`);
check('按 ELO 降序', live[0].username === 'alice' && live[1].username === 'bob');
check('rank 从 1 连续', live.map((r) => r.rank).join(',') === '1,2');
check('未冻结', live.every((r) => r.frozen === false));
check('alice 本赛季 2 场', live[0].seasonMatches === 2, `got ${live[0].seasonMatches}`);
check('alice 本赛季净涨 30', live[0].seasonGain === 30, `got ${live[0].seasonGain}`);
check('窗口外的比赛不计入', live[1].seasonMatches === 1, `got ${live[1].seasonMatches}`);
check('窗口外涨分不混进来', live[1].seasonGain === -9, `got ${live[1].seasonGain}`);

head('列表（进行中）');
const listLive = listSeasons();
check('active 指向进行中的赛季', listLive.active?.id === activeId);
check('active 的 champion 为空', listLive.active?.champion === null);
check('players = 榜上人数', listLive.active?.players === 2, `got ${listLive.active?.players}`);
check('matches = 窗口内场次', listLive.active?.matches === 3, `got ${listLive.active?.matches}`);
check('podium 最多 3 个', listLive.active?.podium.length === 2);
check('settled=false', listLive.active?.settled === false);

head('结算');
const result = settleSeason(activeId, alice);
check('结算成功', result.settled === true);
check('记录了 2 名玩家', result.players === 2, `got ${result.players}`);
const closed = db.prepare('SELECT * FROM seasons WHERE id = ?').get(activeId);
check('赛季状态 ended', closed.status === 'ended');
check('冠军写进 seasons', closed.champion_user_id === alice);
check('closed_at 有值', Boolean(closed.closed_at));
const frozenRows = db.prepare('SELECT * FROM season_standings WHERE season_id = ? ORDER BY rank').all(activeId);
check('冻结表 2 行', frozenRows.length === 2);
check('冻结时保留当时的场次', frozenRows[0].season_matches === 2, `got ${frozenRows[0].season_matches}`);
check('冻结时保留当时的净涨分', frozenRows[0].season_gain === 30, `got ${frozenRows[0].season_gain}`);
const awards = db.prepare('SELECT kind, label FROM achievements WHERE season_id = ? ORDER BY id').all(activeId);
check('写了一个冠军成就', awards.filter((a) => a.kind === 'champion').length === 1);
check('写了一个前十成就', awards.filter((a) => a.kind === 'top10').length === 1);

head('冻结之后不再变');
db.prepare('UPDATE tourney_ratings SET elo = 999, matches = 99 WHERE user_id = ?').run(alice);
const after = seasonBoard(db.prepare('SELECT * FROM seasons WHERE id = ?').get(activeId), 50);
check('榜读的是冻结值', after[0].elo === 1420, `got ${after[0].elo}`);
check('榜标记为 frozen', after[0].frozen === true);

head('幂等');
const again = settleSeason(activeId, alice);
check('第二次结算被拒', again.settled === false && again.reason === 'already-settled');
check('冻结表没被重写', db.prepare('SELECT COUNT(*) n FROM season_standings WHERE season_id = ?').get(activeId).n === 2);
check('成就没重复发', db.prepare('SELECT COUNT(*) n FROM achievements WHERE season_id = ?').get(activeId).n === 2);

head('详情');
const detail = seasonDetail(activeId);
check('详情有赛季', detail?.season.id === activeId);
check('详情带冠军', detail?.season.champion?.username === 'alice');
check('详情榜 2 行', detail?.standings.length === 2);
check('详情带成就', detail?.awards.length === 2);
check('不存在的赛季返回 null', seasonDetail(99999) === null);
check('非数字 id 不抛错', seasonDetail('abc') === null);

head('新赛季开始后 old 归档、new 是活榜');
// 新赛季窗口从现在开始：上面那些比赛都属于上一个赛季。
const secondId = season(2, 'active', iso(now), end);
const list2 = listSeasons();
check('active 换成新赛季', list2.active?.id === secondId);
const archived = list2.seasons.find((s) => s.id === activeId);
check('旧赛季仍在列表里', Boolean(archived));
check('旧赛季带冠军', archived?.champion?.username === 'alice');
check('旧赛季 settled=true', archived?.settled === true);
check('新赛季 players=0', list2.seasons.find((s) => s.id === secondId)?.players === 0);

head('空赛季也能结算');
const empty = settleSeason(secondId, alice);
check('没有玩家也能收尾', empty.settled === true && empty.players === 0);
check('没有冠军时 champion 为空', db.prepare('SELECT champion_user_id c FROM seasons WHERE id = ?').get(secondId).c === null);
check('不发成就', db.prepare('SELECT COUNT(*) n FROM achievements WHERE season_id = ?').get(secondId).n === 0);

head('过期的赛季');
const staleStart = iso(new Date(now.getTime() - 40 * 864e5));
const staleEnd = iso(new Date(now.getTime() - 10 * 864e5));
const staleId = season(90, 'active', staleStart, staleEnd);
const stale = listSeasons().seasons.find((row) => row.id === staleId);
check('窗口已过但未结算的赛季标成 overdue', stale?.overdue === true);
const normalId = season(91, 'active', start, end);
const normal = listSeasons().seasons.find((row) => row.id === normalId);
check('进行中的正常赛季不标 overdue', normal?.overdue === false);
db.prepare("UPDATE seasons SET status = 'upcoming' WHERE id IN (?, ?)").run(staleId, normalId);

head('个人赛季记录');
const mine = playerSeasons(alice);
check('只返回结算过的赛季', mine.length === 1 && mine[0].seasonId === activeId, `got ${mine.length}`);
check('带上名次和当时的 ELO', mine[0].rank === 1 && mine[0].elo === 1420);
check('带上当时场次', mine[0].matches === 2, `got ${mine[0].matches}`);
check('没结算过的玩家没有记录', playerSeasons(carol).length === 0);
check('隐藏赛季也不进个人记录', playerSeasons(alice).every((row) => row.seasonId !== secondId));

head('个人眼里的当前赛季');
db.prepare("UPDATE seasons SET is_public = 1 WHERE id = ?").run(secondId);
check('没有进行中的赛季时返回 null', currentSeasonFor(alice) === null);
const thirdId = season(3, 'active', start, end);
const mineNow = currentSeasonFor(alice);
check('返回进行中的赛季', mineNow?.season.id === thirdId);
check('这季打过的玩家在榜上', mineNow?.you?.userId === alice && typeof mineNow.you.rank === 'number');
check('没在本季打过的玩家 you 为 null', currentSeasonFor(carol) === null || currentSeasonFor(carol).you === null);

head('荣誉墙');
const champs = champions();
check('冠军墙收录了结算过的赛季', champs.length === 1, `got ${champs.length}`);
check('冠军是冻结时的第 1 名', champs[0]?.username === 'alice' && champs[0]?.elo === 1420);
check('冠军带上赛季名', champs[0]?.seasonName === 'Season 01');
check('冠军带上段位', Boolean(champs[0]?.tier?.name));
const recs = records();
check('有峰值 ELO 纪录', recs.some((r) => r.key === 'peak'));
check('峰值只算完成定级的人', recs.find((r) => r.key === 'peak')?.value === 1440, String(recs.find((r) => r.key === 'peak')?.value));
check('没定级的人不进纪录', recs.every((r) => r.username !== 'carol'));
const board = legends();
check('历史顶尖只列定级玩家', board.length === 2, `got ${board.length}`);
check('按生涯峰值排', board[0].careerPeak >= board[1].careerPeak);
const hall = hallOfFame();
check('有内容时 seeded 为真', hall.seeded === true);
check('counts 与实际一致', hall.counts.seasons === 1 && hall.counts.legends === 2);
check('空库里墙上什么都不挂', (() => {
  const before = hall;
  db.prepare('DELETE FROM season_standings').run();
  const empty = hallOfFame();
  const ok = empty.champions.length === 0;
  // 复原：后面的用例还要用这张冻结表
  db.prepare('INSERT INTO season_standings (season_id,user_id,rank,elo,peak_elo,season_matches,season_wins,season_gain,frozen_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(activeId, alice, 1, 1420, 1440, 2, 2, 30, new Date().toISOString());
  return ok && before.champions.length === 1;
})());

head('隐藏的赛季不出现在公开列表');
db.prepare('UPDATE seasons SET is_public = 0 WHERE id = ?').run(secondId);
check('is_public=0 被过滤', listSeasons().seasons.every((s) => s.id !== secondId));
check('详情也拒绝隐藏赛季', seasonDetail(secondId) === null);

/* ---------- 收尾 ---------- */
db.close();
for (const suffix of ['', '-wal', '-shm']) fs.rmSync(dbPath + suffix, { force: true });

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
