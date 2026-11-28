/**
 * 统计异常扫描（第二道闸）。
 *
 * 和 behavior_flags 的区别：
 *   behavior_flags 是**上报当场**留下的痕迹（单人、单场、看得见的那种奇怪）；
 *   这里是在**已有数据上重算**——需要一段历史才能成立的东西，比如
 *   「这个人今天的分数是他自己中位数的六倍」「三小时里报了十场」。
 *
 * 为什么不在上报时算：上报时只有过去，算「异常」需要基线；而且规则会改，
 * 改了以后应该能对旧数据重新跑一遍，而不是只能对以后生效。所以这里是纯读：
 * 每次打开管理台按当前规则重算一遍，不写库、不改分、不排队。
 *
 * 全部输出都是**线索**，不是判决。没有一个函数返回 boolean 意义上的「作弊」。
 */

const DAY = 24 * 3600e3;

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** 滑动窗口里最多有几条。窗口用 ts 毫秒，返回命中时的窗口起点。 */
function busiestWindow(times, windowMs) {
  let best = { count: 0, start: null };
  for (let i = 0; i < times.length; i += 1) {
    let j = i;
    while (j < times.length && times[j] - times[i] <= windowMs) j += 1;
    if (j - i > best.count) best = { count: j - i, start: times[i] };
  }
  return best;
}

/**
 * @param {object} db        better-sqlite3 实例（测试里传临时库）
 * @param {object} options   { days, minMatches }
 * @returns {Array}          按严重度降序的线索
 */
export function scanAnomalies(db, { days = 30, minMatches = 5 } = {}) {
  const sinceTs = Math.floor((Date.now() - days * DAY) / 1000);
  const rows = db
    .prepare(
      `SELECT m.user_id, m.played_ts, m.played_at, m.won, m.kills, m.score,
              m.elo_before, m.elo_after, m.elo_delta
       FROM tourney_matches m
       WHERE m.played_ts >= ?
       ORDER BY m.user_id ASC, m.played_ts ASC`
    )
    .all(sinceTs);

  const users = new Map(
    db
      .prepare('SELECT id, username, created_at, status FROM users')
      .all()
      .map((u) => [u.id, u])
  );

  const byUser = new Map();
  for (const row of rows) {
    if (!byUser.has(row.user_id)) byUser.set(row.user_id, []);
    byUser.get(row.user_id).push(row);
  }

  // 每个账号最后一条有效 ELO，用来算榜上名次（跨全部历史，不只看窗口内）。
  const eloRows = db
    .prepare(
      `SELECT user_id,
              (SELECT elo_after FROM tourney_matches x
                WHERE x.user_id = m.user_id AND x.elo_after IS NOT NULL
                ORDER BY x.played_ts DESC, x.id DESC LIMIT 1) AS elo
       FROM tourney_matches m GROUP BY m.user_id`
    )
    .all();
  const latestElo = new Map(eloRows.map((row) => [row.user_id, row.elo]));
  const ladderRank = (elo) => {
    if (elo == null) return null;
    let ahead = 0;
    for (const value of latestElo.values()) {
      if (value != null && value > elo) ahead += 1;
    }
    return ahead + 1;
  };

  const out = [];
  const now = Date.now();

  for (const [userId, list] of byUser) {
    const user = users.get(userId);
    if (!user || list.length < minMatches) continue;

    const scores = list.map((m) => m.score).filter((n) => n > 0);
    const med = median(scores);
    const times = list.map((m) => m.played_ts * 1000);

    // 1. 密集上报：3 小时内超过 10 场。正常打一晚上会到这个量，
    //    所以这条只说明「值得看一眼时间戳是不是编的」。
    const burst = busiestWindow(times, 3 * 3600e3);
    if (burst.count >= 10) {
      out.push({
        kind: 'burst-window',
        userId,
        username: user.username,
        weight: burst.count,
        when: new Date(burst.start).toISOString(),
        detail: `${burst.count} matches inside 3h`
      });
    }

    // 2. 单场分数远高于本人中位数。低于 10 场基线太薄，不报。
    if (list.length >= 10 && med >= 150) {
      const spiky = list.filter((m) => m.score >= med * 4);
      if (spiky.length) {
        const worst = spiky.reduce((a, b) => (b.score > a.score ? b : a));
        out.push({
          kind: 'score-spike',
          userId,
          username: user.username,
          weight: Math.round(worst.score / med),
          when: worst.played_at,
          detail: `${worst.score} vs median ${med} (${spiky.length} match${spiky.length > 1 ? 'es' : ''})`
        });
      }
    }

    // 3. 一天之内涨了 300 分以上。赛季初的定级会有一次大跳，
    //    所以要求这一段里至少 6 场，定级那几场到不了这个数。
    const climb = busiestWindow(times, DAY);
    if (climb.count >= 6) {
      const windowEnd = climb.start + DAY;
      const slice = list.filter((m) => {
        const t = m.played_ts * 1000;
        return t >= climb.start && t <= windowEnd && m.elo_after != null;
      });
      const first = slice[0];
      const last = slice[slice.length - 1];
      if (first && last && first.elo_before != null) {
        const gain = last.elo_after - first.elo_before;
        if (gain >= 300) {
          out.push({
            kind: 'elo-climb',
            userId,
            username: user.username,
            weight: Math.round(gain / 100),
            when: new Date(climb.start).toISOString(),
            detail: `+${gain} elo in 24h over ${slice.length} matches`
          });
        }
      }
    }

    // 4. 同一个人在两小时内交上三条一模一样的「胜/杀/分」。
    //    真打两把完全同分是可能的；三条一样还挨在一起，更像复制粘贴。
    const seen = new Map();
    for (const m of list) {
      const key = `${m.won}:${m.kills}:${m.score}`;
      if (!seen.has(key)) seen.set(key, []);
      seen.get(key).push(m.played_ts * 1000);
    }
    for (const [key, stamps] of seen) {
      const win = busiestWindow(stamps, 2 * 3600e3);
      if (win.count >= 3) {
        out.push({
          kind: 'twin-results',
          userId,
          username: user.username,
          weight: win.count + 1,
          when: new Date(win.start).toISOString(),
          detail: `${win.count} identical results (${key}) within 2h`
        });
        break; // 一个人只报一条，细节里已经写了是哪一组
      }
    }

    // 5. 新号（不满 7 天）已经打到榜首附近。
    const accountAge = now - Date.parse(user.created_at);
    if (accountAge < 7 * DAY && accountAge > 0) {
      const rank = ladderRank(latestElo.get(userId));
      if (rank != null && rank <= 5 && list.length >= 8) {
        out.push({
          kind: 'fresh-account-top',
          userId,
          username: user.username,
          weight: Math.max(1, 6 - rank),
          when: new Date(now).toISOString(),
          detail: `ladder #${rank} after ${Math.round(accountAge / DAY)} day(s)`
        });
      }
    }
  }

  return out.sort((a, b) => b.weight - a.weight || a.username.localeCompare(b.username));
}

/** 给管理台显示的一小段汇总：几种线索、涉及几个人。 */
export function anomalySummary(list) {
  const kinds = {};
  for (const row of list) kinds[row.kind] = (kinds[row.kind] || 0) + 1;
  return { total: list.length, players: new Set(list.map((r) => r.userId)).size, kinds };
}
