import { useEffect, useState } from 'react';

export type TierBase = {
  key: string;
  name: string;
  min: number;
  max: number | null;
  color: string;
};

export type TierSummary = TierBase & {
  progress: number;
  toNext: number;
  nextName: string | null;
};

export type SeasonStatus = 'active' | 'ended' | 'upcoming';

export type Season = {
  id: number;
  number: number;
  name: string;
  status: SeasonStatus;
  startAt: string;
  endAt: string;
  description: string | null;
  ruleset?: string;
  isPublic?: boolean;
  championUserId: number | null;
};

export type SeasonListItem = Season & {
  matches: number;
  players: number;
  champion: { username: string; elo: number | null } | null;
};

export type UserRole = 'player' | 'admin' | 'dev';

export type User = {
  id: number;
  username: string;
  email: string | null;
  role: UserRole;
  /** 服务端算好的能力位，前端不再自己比较 role，避免出现两套判断。 */
  isDev?: boolean;
  isStaff?: boolean;
  deviceLocked?: boolean;
  country: string | null;
  bio: string | null;
  isDemo: boolean;
  createdAt: string;
};

export type PlayerSummary = {
  id: number;
  username: string;
  country: string | null;
  elo: number;
  peakElo: number;
  wins: number;
  losses: number;
  matches: number;
  winRate: number;
  streak: number;
  bestStreak: number;
  placementsLeft: number;
  tier: TierSummary;
  rank: number | null;
  seasonId: number | null;
  seasonName: string | null;
};

export type LeaderRow = {
  rank: number;
  id: number;
  username: string;
  country: string | null;
  elo: number;
  peakElo: number;
  wins: number;
  losses: number;
  matches: number;
  winRate: number;
  streak: number;
  bestStreak: number;
  placementsLeft: number;
  movement: number;
  tier: TierBase;
};

export type MatchPlayer = {
  userId: number;
  username: string;
  kills: number;
  deaths: number;
  assists: number;
  score: number;
  mvp: boolean;
  eloBefore: number | null;
  eloAfter: number | null;
  eloDelta: number | null;
};

export type Match = {
  id: number;
  mode: string;
  teamAName: string;
  teamBName: string;
  scoreA: number;
  scoreB: number;
  winner: 'A' | 'B';
  status: 'pending' | 'verified' | 'rejected';
  source: string;
  playedAt: string;
  createdAt: string;
  seasonId: number;
  seasonNumber: number | null;
  seasonName: string | null;
  submittedBy: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  notes: string | null;
  proofUrl: string | null;
  proofImageUrl: string | null;
  confirmABy: number | null;
  confirmAAt: string | null;
  confirmBBy: number | null;
  confirmBAt: string | null;
  disputedAt: string | null;
  disputeReason: string | null;
  autoVerified: boolean;
  rejectReason: string | null;
  teamA: MatchPlayer[];
  teamB: MatchPlayer[];
  mvp: string | null;
};

export type Overview = {
  season: Season | null;
  stats: {
    players: number;
    verifiedMatches: number;
    pendingMatches: number;
    seasons: number;
    matchesThisSeason: number;
  };
  top: LeaderRow[];
  feed: Match[];
  seasons: SeasonListItem[];
  tiers: TierBase[];
};

export type Achievement = {
  id: number;
  kind: string;
  label: string;
  detail: string | null;
  seasonNumber: number | null;
  earnedAt: string;
};

/** 徽章墙的一项：门禁、进度、是否已获得。未获得的也要下发，用来讲「还差什么」。 */
export type Badge = {
  kind: string;
  label: string;
  detail: string;
  tier: 'bronze' | 'steel' | 'gold' | 'violet' | 'platinum';
  earned: boolean;
  earnedAt: string | null;
  progress: number;
  goal: number | null;
};

export type ProfileSeason = {
  seasonId: number;
  number: number;
  name: string;
  status: SeasonStatus;
  startAt: string;
  endAt: string;
  elo: number;
  peakElo: number;
  wins: number;
  losses: number;
  rank: number | null;
  tier: TierBase;
};

export type ProfileResponse = {
  player: {
    id: number;
    username: string;
    country: string | null;
    bio: string | null;
    role: string;
    status: string;
    createdAt: string;
    isDemo: boolean;
  };
  season: Season | null;
  summary: PlayerSummary;
  career: {
    matches: number;
    wins: number;
    losses: number;
    winRate: number;
    kills: number;
    deaths: number;
    assists: number;
    kd: number;
    avgKills: number;
    mvps: number;
  };
  history: { at: string; elo: number }[];
  achievements: Achievement[];
  badges: Badge[];
  seasons: ProfileSeason[];
  matches: Match[];
};

export type LeaderboardResponse = {
  season: Season | null;
  rows: LeaderRow[];
  total: number;
  page: number;
  pageSize: number;
};

export type SeasonsResponse = { seasons: SeasonListItem[] };

export type SeasonDetailResponse = {
  season: Season;
  champion: { username: string; elo: number | null } | null;
  standings: LeaderRow[];
  awards: { kind: string; label: string; detail: string | null; username: string; user_id: number }[];
  matches: Match[];
  matchesTotal: number;
};

export type MatchesResponse = {
  matches: Match[];
  total: number;
  page: number;
  pageSize: number;
  season: Season | null;
};

export type MeResponse = {
  user: User | null;
  rating: PlayerSummary | null;
  season: Season | null;
};

/* ---------- 官方锦标赛竞技层 ---------- */

export type TourneyProfile = {
  linked: boolean;
  gameUid: string | null;
  playerName: string | null;
  placementDone: boolean;
  placementCount: number;
  placementTotal: number;
  elo: number;
  peakElo: number;
  matches: number;
  wins: number;
  losses: number;
  winRate: number;
  totalKills: number;
  totalScore?: number;
  avgKills: number;
  streak: number;
  bestStreak: number;
  coins: number;
  tier: TierSummary | null;
  rank: number | null;
};

export type TourneyMatch = {
  id: number;
  playedAt: string;
  won: boolean;
  kills: number;
  score: number;
  modeId: number | null;
  detectMethod: string;
  isPlacement: boolean;
  eloBefore: number | null;
  eloAfter: number | null;
  eloDelta: number | null;
  coins: number;
  flag: string | null;
};

export type TourneyHistoryPoint = { elo: number; delta: number; reason: string | null; at: string };

/**
 * One row of the monthly career ledger (server/career.js).
 * Deltas are null on the first month because there is nothing to compare to.
 */
export type CareerPoint = {
  period: string;
  capturedAt: string;
  elo: number;
  peakElo: number;
  rank: number | null;
  matches: number;
  wins: number;
  losses: number;
  totalKills: number;
  bestStreak: number;
  placementDone: boolean;
  eloDelta: number | null;
  rankDelta: number | null;
};

export type CareerTotals = {
  peakElo: number;
  bestStreak: number;
  lowestSnapshotElo: number | null;
  highestSnapshotElo: number | null;
  monthsTracked: number;
};

/** 首页总览：只含聚合数字与公开用户名，不含任何游戏 UID。 */
export type TourneyOverview = {
  stats: {
    players: number;
    ratedPlayers: number;
    scoredMatches: number;
    coinsAwarded: number;
  };
  top: LeaderRow[];
  feed: {
    id: number;
    username: string;
    userId: number;
    playedAt: string;
    won: boolean;
    kills: number;
    score: number;
    isPlacement: boolean;
    eloDelta: number | null;
  }[];
};

export type TourneyMeResponse = {
  profile: TourneyProfile;
  account: { gameUid: string; playerName: string | null; linkedAt: string } | null;
  matches: TourneyMatch[];
  history: TourneyHistoryPoint[];
  behavior: { signals: { kind: string; w: number; n: number }[]; total: number; needsReview: boolean };
  career: CareerPoint[];
  careerTotals: CareerTotals;
  /** 进行中的赛季 + 自己在这一季的位置（这季还没打就是 null）。 */
  season: { season: SeasonRecord; you: SeasonBoardRow | null } | null;
};

export type SettledMatch = {
  id: number;
  playedAt: string;
  won: boolean;
  kills: number;
  score: number;
  isPlacement: boolean;
  eloBefore: number | null;
  eloAfter: number | null;
  eloDelta: number;
  coins: number;
  breakdown: { base: number; killTerm: number; scoreTerm: number; raw: number; clamped: boolean } | null;
  placement: { rating: number; tier: string; avgIndex: number } | null;
};

export type IngestResponse = {
  ok: boolean;
  firstSync: boolean;
  result: string;
  message: string | null;
  baselineMatches?: number;
  newMatches?: number;
  trophyDelta?: number;
  trophyChanged?: { key: string; before: number; after: number }[];
  settled: SettledMatch[];
  skipped: { playedAt: string; kills: number; score: number; flag: string }[];
  rating: TourneyProfile;
};

export type TourneyConfig = {
  placementCount: number;
  placementMax: number;
  placementRef: {
    kills: number;
    score: number;
    weights: { kills: number; score: number; win: number };
    indexCap: number;
    floor: number;
    span: number;
  };
  tiers: TierBase[];
  detectMode: 'mode-id' | 'trophy-delta';
  coins: { perMatch: number; winBonus: number; placementBonus: number };
};

export type TourneyLeaderRow = {
  rank: number;
  id: number;
  username: string;
  country: string | null;
  elo: number;
  peakElo: number;
  matches: number;
  wins: number;
  losses: number;
  winRate: number;
  avgKills: number;
  avgScore: number;
  streak: number;
  bestStreak: number;
  tier: TierSummary;
  title: WornItem | null;
  glow: WornItem | null;
};

export type WornItem = { key: string; name: string; rarity: string };

export type LeaderSortKey =
  | 'elo'
  | 'peak'
  | 'winRate'
  | 'matches'
  | 'kills'
  | 'score'
  | 'streak'
  | 'bestStreak';

export type TourneyLeaderboardResponse = {
  rows: TourneyLeaderRow[];
  total: number;
  page: number;
  pageSize: number;
  sort: LeaderSortKey;
};

/**
 * 赛季（阶段 9 · A 方案）。ELO 不随赛季重置，所以一条赛季记录里有两套数字：
 * `elo` 是结算时的联赛积分，`seasonMatches / seasonGain` 是**只算这个时间窗口**的场次和净涨分。
 */
export type SeasonBoardRow = {
  rank: number;
  userId: number;
  username: string;
  country: string | null;
  elo: number;
  peakElo: number;
  seasonMatches: number;
  seasonWins: number;
  seasonGain: number;
  tier: TierSummary;
  frozen: boolean;
};

export type SeasonRecord = {
  id: number;
  number: number;
  name: string;
  status: SeasonStatus;
  startAt: string;
  endAt: string;
  description: string | null;
  /** 已结算：榜已冻结，冠军已定。 */
  settled: boolean;
  /** 窗口过了但还没结算。 */
  overdue: boolean;
  championId: number | null;
  champion: { userId: number; username: string; elo: number } | null;
  /** 进行中的赛季第一名叫领先者，不是冠军。 */
  leader: { userId: number; username: string; elo: number } | null;
  players: number;
  matches: number;
  podium: SeasonBoardRow[];
};

/** 个人主页上的历届赛季成绩（只含已结算的赛季）。 */
export type PlayerSeasonRow = {
  seasonId: number;
  number: number;
  name: string;
  status: SeasonStatus;
  rank: number;
  elo: number;
  matches: number;
  wins: number;
  gain: number;
  frozenAt: string;
};

export type TourneySeasonsResponse = {
  active: SeasonRecord | null;
  seasons: SeasonRecord[];
};

export type HallOfFameResponse = {
  champions: {
    seasonId: number;
    number: number;
    seasonName: string;
    closedAt: string;
    userId: number;
    username: string;
    country: string | null;
    elo: number;
    matches: number;
    wins: number;
    tier: TierSummary;
  }[];
  records: { key: string; value: number; userId: number; username: string; unit: string }[];
  legends: {
    userId: number;
    username: string;
    country: string | null;
    elo: number;
    careerPeak: number;
    matches: number;
    wins: number;
    bestStreak: number;
    tier: TierSummary;
    idleDays: number | null;
    retired: boolean;
  }[];
  counts: { seasons: number; legends: number };
  seeded: boolean;
};

export type TourneySeasonDetailResponse = {
  season: SeasonRecord;
  standings: SeasonBoardRow[];
  awards: { kind: string; label: string; detail: string | null; userId: number; username: string }[];
};

/** 复核队列里的一行：一个人的待复核信号。 */
export type ReviewRow = {
  userId: number;
  username: string;
  status: string;
  flags: number;
  since: string;
  latest: string;
  kinds: string[];
  matches: number;
};

export type AdminOverview = {
  season: Season | null;
  counts: {
    users: number;
    admins: number;
    matches: number;
    pending: number;
    rejected: number;
    seasons: number;
  };
  pending: Match[];
  audit: AuditEntry[];
};

export type AuditEntry = {
  id: number;
  actor: string;
  action: string;
  detail: string | null;
  createdAt: string;
};

export type AdminUser = {
  id: number;
  username: string;
  email: string | null;
  role: UserRole;
  status: 'active' | 'banned';
  country: string | null;
  isDemo: boolean;
  createdAt: string;
  elo: number | null;
  wins: number;
  losses: number;
  placementsLeft: number | null;
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {})
    }
  });
  const data = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data as T;
}

/* ------------------------------------------------------------------ */
/* Forum（阶段 7）                                                      */
/* ------------------------------------------------------------------ */

export type CosmeticsBadge = { key: string; name: string; rarity: string } | null;

export type ForumAuthor = {
  id: number | null;
  username: string;
  country: string | null;
  role: string;
  isAdmin: boolean;
  isDev?: boolean;
  title: CosmeticsBadge;
  glow: CosmeticsBadge;
};

export type ForumCategory = { key: string; name: string; zh: string };

export type ForumThread = {
  id: number;
  category: string;
  title: string;
  body: string;
  pinned: boolean;
  locked: boolean;
  createdAt: string;
  editedAt: string | null;
  edited: boolean;
  replies: number;
  lastActivityAt: string;
  author: ForumAuthor;
  /* 详情页才有 */
  deleted?: boolean;
  hidden?: boolean;
  hiddenReason?: string | null;
  canEdit?: boolean;
  canDelete?: boolean;
  canPin?: boolean;
  canReply?: boolean;
};

export type ForumPost = {
  id: number;
  threadId: number;
  body: string;
  createdAt: string;
  editedAt: string | null;
  edited: boolean;
  deleted: boolean;
  hidden: boolean;
  hiddenReason: string | null;
  author: ForumAuthor;
  canEdit: boolean;
  canDelete: boolean;
};

export type ForumMeta = {
  categories: ForumCategory[];
  adminOnlyCategories: string[];
  counts: Record<string, number>;
  total: number;
  limits: { titleMax: number; bodyMax: number; noteMax: number; threadLimit: number; postLimit: number };
  reasons: string[];
  viewer: {
    id: number;
    isAdmin: boolean;
    threadQuota: { used: number; limit: number; remaining: number };
    replyQuota: { used: number; limit: number; remaining: number };
  } | null;
};

export type ForumThreadList = {
  threads: ForumThread[];
  total: number;
  page: number;
  pageSize: number;
};

export type ForumThreadDetail = {
  thread: ForumThread;
  posts: ForumPost[];
  blockedCount: number;
};

export type ForumBlock = {
  id: number;
  username: string;
  country: string | null;
  blockedAt: string;
  title: CosmeticsBadge;
  glow: CosmeticsBadge;
};

export type ForumReport = {
  id: number;
  targetType: 'thread' | 'post';
  targetId: number;
  reason: string;
  note: string | null;
  status: string;
  action: string | null;
  createdAt: string;
  reporter: string;
  handledBy: string | null;
  handledAt: string | null;
  target: {
    kind: string;
    id: number;
    title?: string;
    threadTitle?: string | null;
    excerpt: string;
    author: string;
    removed: boolean;
  } | null;
};

export type ForumReportList = { reports: ForumReport[]; total: number; page: number; pageSize: number; status: string };

export type ForumModeration = {
  open: number;
  hidden: Array<{ id: number; title: string; category: string; reason: string | null; hiddenAt: string; author: string }>;
  blocked: Array<{ id: number; username: string; blockedBy: number }>;
};

/* ------------------------------------------------------------------ */
/* 自动审核（2026-11）                                                  */
/* ------------------------------------------------------------------ */

/** 被内容过滤扣下的帖子。没有发布，原文只在这里能看到。 */
export type ContentHold = {
  id: number;
  kind: 'thread' | 'reply';
  category: string | null;
  threadId: number | null;
  title: string | null;
  body: string;
  reasons: Array<{ code: string; detail: string }>;
  status: string;
  createdAt: string;
  userId: number;
  username: string;
  authorCreated: string;
};

/** 统计异常的线索行。不是判决，管理台只负责把它排出来。 */
export type AnomalyRow = {
  kind: 'burst-window' | 'score-spike' | 'elo-climb' | 'twin-results' | 'fresh-account-top';
  userId: number;
  username: string;
  weight: number;
  when: string;
  detail: string;
};

export type AnomalyResponse = {
  days: number;
  rows: AnomalyRow[];
  summary: { total: number; players: number; kinds: Record<string, number> };
};

/* ------------------------------------------------------------------ */
/* 开发者控制台（阶段 7.5）                                             */
/* ------------------------------------------------------------------ */

export type DevAccount = {
  id: number;
  username: string;
  email: string | null;
  role: UserRole;
  status: 'active' | 'banned';
  country: string | null;
  isDemo: boolean;
  deviceLocked: boolean;
  deviceId: string | null;
  coins: number;
  elo: number | null;
  matches: number;
  createdAt: string;
};

export type DevOverview = {
  accounts: number;
  active: number;
  banned: number;
  demo: number;
  devs: number;
  admins: number;
  players: number;
  coins: number;
};

export type DevAccountsResponse = {
  overview: DevOverview;
  roles: UserRole[];
  accounts: DevAccount[];
};

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'POST', body: JSON.stringify(body ?? {}) }),
  patch: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'PATCH', body: JSON.stringify(body ?? {}) }),
  del: <T>(path: string) => request<T>(path, { method: 'DELETE' })
};

export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(path));
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!path) {
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    setError(null);
    api
      .get<T>(path)
      .then((result) => {
        if (!alive) return;
        setData(result);
        setLoading(false);
      })
      .catch((err: Error) => {
        if (!alive) return;
        setError(err.message);
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [path, tick]);

  return { data, error, loading, reload: () => setTick((value) => value + 1) };
}
