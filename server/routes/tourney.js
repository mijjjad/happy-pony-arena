import express from 'express';
import { db } from '../db.js';
import { requireAuth, currentUser } from '../auth.js';
import { audit } from '../lib.js';
import { TIERS } from '../ranks.js';
import { SCORING, PLACEMENT_REF, PLACEMENT_COUNT } from '../scoring.js';
import { buildCard } from '../card.js';
import { writeSnapshots, careerTimeline, careerTotals, periodKey as periodKeyOf } from '../career.js';
import {
  ingest,
  getTourneyProfile,
  getTourneyMatches,
  getTourneyHistory,
  tourneyLeaderboard,
  behaviorSummary,
  LEADER_SORT_KEYS,
  LEADER_MIN_MATCHES,
  tourneyMatchFeed,
  tourneyMatchById,
  tourneyRecentForm,
  getLinkedAccount,
  DETECT,
  COINS
} from '../tourney.js';
import { listSeasons, seasonDetail, currentSeasonFor, playerSeasons } from '../season-tourney.js';
import { hallOfFame } from '../hall-of-fame.js';
import { ingestLimiter, rateLimit } from '../ratelimit.js';

const router = express.Router();

/** 公开的规则说明。前端用它渲染段位表和计分说明，避免两边写死不一致。 */
router.get('/config', (req, res) => {
  res.json({
    placementCount: PLACEMENT_COUNT,
    placementRef: PLACEMENT_REF,
    placementMax: PLACEMENT_REF.floor + PLACEMENT_REF.span * PLACEMENT_REF.indexCap,
    tiers: TIERS,
    scoring: SCORING,
    leaderSorts: LEADER_SORT_KEYS,
    leaderMinMatches: LEADER_MIN_MATCHES,
    coins: COINS,
    detectMode: Array.isArray(DETECT.modeAllowlist) && DETECT.modeAllowlist.length ? 'mode-id' : 'trophy-delta'
  });
});

/**
 * 分享卡。返回 SVG，公开可访问（分享出去的东西不可能要求登录）。
 *
 * 路径带 .svg 后缀不是装饰：Discord 这类抓取器靠 Content-Type 与后缀判断，
 * 没有后缀的 URL 常被当成 HTML 拒收。
 *
 * 不存在的玩家返回 404 而不是兜底卡片 —— 分享一张"查无此人"的图没有意义。
 */
router.get('/card/:username', (req, res) => {
  const raw = String(req.params.username || '').replace(/\.svg$/i, '');
  const user = db
    .prepare("SELECT id, username, country FROM users WHERE username = ? COLLATE NOCASE AND status = 'active'")
    .get(raw);
  if (!user) return res.status(404).json({ error: 'Player not found.' });

  const profile = getTourneyProfile(user.id);
  const shape = req.query.shape === 'square' ? 'square' : 'wide';
  const svg = buildCard(
    { username: user.username, country: user.country },
    { ...profile, recentForm: tourneyRecentForm(user.id, 5) },
    { shape }
  );

  res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
  // 卡片跟着数字变，但不需要逐秒精确；5 分钟足够救回分享时的抖动。
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(svg);
});

router.get('/leaderboard', (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(100, Math.max(10, Number(req.query.pageSize) || 50));
  // Unknown sort keys fall back to ELO inside tourneyLeaderboard, so a bad
  // query string can never reach SQL.
  res.json(tourneyLeaderboard(page, pageSize, req.query.search || '', req.query.sort || 'elo'));
});

/**
 * 赛季。公开接口，只读。
 *
 * 进行中的赛季读实时积分榜，结束的赛季读结算时冻结的截面 —— 两种都从
 * server/season-tourney.js 出，前端不需要知道区别，只看 `settled`。
 */
router.get('/seasons', (req, res) => {
  res.json(listSeasons());
});

router.get('/seasons/:id', (req, res) => {
  const detail = seasonDetail(req.params.id);
  if (!detail) return res.status(404).json({ error: 'Season not found.' });
  res.json(detail);
});

/** 荣誉墙。公开只读：历届冠军、历史纪录、历史顶尖。 */
router.get('/hall-of-fame', (req, res) => {
  res.json(hallOfFame());
});

router.get('/me', requireAuth, (req, res) => {
  const account = getLinkedAccount(req.user.id);
  res.json({
    profile: getTourneyProfile(req.user.id),
    account: account
      ? { gameUid: account.game_uid, playerName: account.player_name, linkedAt: account.linked_at }
      : null,
    matches: getTourneyMatches(req.user.id, 20),
    history: getTourneyHistory(req.user.id, 60),
    behavior: behaviorSummary(req.user.id),
    career: careerTimeline(req.user.id),
    careerTotals: careerTotals(req.user.id),
    season: currentSeasonFor(req.user.id)
  });
});

/**
 * 一次「开始计算」。
 * 请求体是本地读取模块的原始输出（只含本人行）。
 * 判定与结算全部在服务端，客户端不参与打分。
 */
router.post(
  '/ingest',
  requireAuth,
  // 正常节奏是一场一次；10 分钟 30 次够用，也够挡住拿脚本连着灌的人。
  rateLimit(ingestLimiter, (req) => String(req.user.id), 'Too many reports in a short time. Wait a few minutes.'),
  (req, res) => {
    try {
      const result = ingest(req.user.id, req.body);
      if (result.settled.length) {
        audit(req.user.id, 'tourney-ingest', `scored ${result.settled.length} match(es), trophy delta ${result.trophyDelta}`);
        // Refresh this player's career row for the current month. Pure side
        // ledger: a failure here must never fail the ingest the player waited for.
        try {
          writeSnapshots(undefined, { onlyPlaced: true });
        } catch (snapshotError) {
          console.error('career snapshot failed', snapshotError);
        }
      }
      res.json(result);
    } catch (error) {
      if (error.code === 'UID_TAKEN') return res.status(409).json({ error: error.message });
      res.status(400).json({ error: error.message || 'Could not process the report.' });
    }
  }
);

/**
 * 首页用的锦标赛总览。公开接口，只给聚合数字和公开用户名，绝不带游戏 UID。
 * 旧 5v5 的 /api/overview 保留给后台，首页不再读它。
 */
router.get('/overview', (req, res) => {
  const players = db
    .prepare("SELECT COUNT(*) n FROM users WHERE status = 'active' AND is_demo = 0")
    .get().n;
  const top = tourneyLeaderboard(1, 3, '').rows;
  const stats = {
    players,
    ratedPlayers: db.prepare('SELECT COUNT(*) n FROM tourney_ratings WHERE placement_done = 1').get().n,
    scoredMatches: db.prepare('SELECT COUNT(*) n FROM tourney_matches').get().n,
    coinsAwarded: db.prepare('SELECT COALESCE(SUM(amount), 0) n FROM coin_ledger WHERE amount > 0').get().n
  };
  const feed = db
    .prepare(
      `SELECT m.id, m.user_id, m.played_at, m.won, m.kills, m.score, m.elo_delta, m.is_placement, u.username
       FROM tourney_matches m JOIN users u ON u.id = m.user_id
       ORDER BY m.played_ts DESC LIMIT 8`
    )
    .all()
    .map((m) => ({
      id: m.id,
      username: m.username,
      userId: m.user_id,
      playedAt: m.played_at,
      won: Boolean(m.won),
      kills: m.kills,
      score: m.score,
      isPlacement: Boolean(m.is_placement),
      // 定级局的 elo_delta 是最终落点，不是本局变化，对外不能当加分展示。
      eloDelta: m.is_placement ? null : m.elo_delta
    }));
  res.json({ stats, top, feed });
});

/** 公开个人档案。只暴露平台账号名，不暴露游戏 UID。 */
router.get('/player/:username', (req, res) => {
  const user = db
    .prepare("SELECT * FROM users WHERE username = ? COLLATE NOCASE AND status = 'active'")
    .get(String(req.query.username || req.params.username));
  if (!user) return res.status(404).json({ error: 'Player not found.' });

  const viewer = currentUser(req);
  const isSelf = viewer && viewer.id === user.id;
  const profile = getTourneyProfile(user.id);

  res.json({
    player: { id: user.id, username: user.username, country: user.country, bio: user.bio, createdAt: user.created_at },
    profile: { ...profile, gameUid: isSelf ? profile.gameUid : null },
    matches: getTourneyMatches(user.id, 20),
    history: getTourneyHistory(user.id, 60),
    career: careerTimeline(user.id),
    careerTotals: careerTotals(user.id),
    seasons: playerSeasons(user.id)
  });
});

/**
 * 公开的比赛档案。分页，可按用户名筛。
 * 只列真正结算过的行，并且绝不返回 game_uid。
 */
router.get('/matches', (req, res) => {
  const feed = tourneyMatchFeed({
    page: req.query.page,
    pageSize: req.query.pageSize,
    username: req.query.username
  });
  res.json(feed);
});

/** 单场比赛。同样是公开的，同样不带 game_uid。 */
router.get('/matches/:id', (req, res) => {
  const match = tourneyMatchById(req.params.id);
  if (!match) return res.status(404).json({ error: 'Match not found.' });
  res.json({ match });
});

/**
 * Career timeline on its own, for the profile chart and for the future
 * "my month in review" view. Public, same visibility rules as the profile.
 */
router.get('/career/:username', (req, res) => {
  const user = db
    .prepare("SELECT id, username FROM users WHERE username = ? COLLATE NOCASE AND status = 'active'")
    .get(req.params.username);
  if (!user) return res.status(404).json({ error: 'Player not found.' });
  res.json({
    username: user.username,
    period: periodKeyOf(new Date()),
    timeline: careerTimeline(user.id),
    totals: careerTotals(user.id)
  });
});

export default router;