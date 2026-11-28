import { Link } from 'react-router-dom';
import { ArrowUpRight, Crown, Flame, Skull, Swords, Trophy } from 'lucide-react';
import { useApi } from '../api';
import type { HallOfFameResponse } from '../api';
import { EmptyState, ErrorState, Skeleton } from '../components/UI';
import { TierPill, VoxelAvatar } from '../components/Voxel';

/**
 * Hall of Fame。
 *
 * 这一页的存在理由是官方的反面：官方赛季一结算，成绩就跟着赛季一起消失。
 * 这里的每一行都来自**结算那一刻冻结下来的截面**，之后谁打到多高都改不了。
 *
 * 所以它不显示"当前排名"（那是排行榜的事），只显示"已经发生过的最好"。
 */
const RECORD_META: Record<string, { icon: typeof Trophy; label: string }> = {
  peak: { icon: Trophy, label: 'Highest ELO ever reached' },
  streak: { icon: Flame, label: 'Longest win streak' },
  matches: { icon: Swords, label: 'Most recorded matches' },
  kills: { icon: Skull, label: 'Most kills recorded' }
};

export function HallOfFame() {
  const { data, error, loading } = useApi<HallOfFameResponse>('/api/tourney/hall-of-fame');

  return (
    <>
      <section className="hof-hero">
        <div className="wrap">
          <div className="eyebrow">Hall of Fame</div>
          <h1 className="page-title">What already happened.</h1>
          <p className="page-lede">
            Official seasons end and take their tables with them. This wall is the part that does not
            leave: every settled season, its champion, and the numbers nobody has beaten yet.
          </p>
          {data ? (
            <div className="hof-hero-stats mono">
              <span>{data.counts.seasons} seasons settled</span>
              <span className="hof-dot">·</span>
              <span>{data.counts.legends} players on the wall</span>
            </div>
          ) : null}
        </div>
      </section>

      <section className="section section-tight">
        <div className="wrap">
          {error ? <ErrorState message={error} /> : null}
          {loading ? <Skeleton height={220} /> : null}

          {!loading && data && !data.seeded ? (
            <EmptyState
              title="The wall is empty — for now"
              text="A season gets here by being settled, and a record gets here by being set. Nothing is invented to fill the space."
              action={
                <Link className="btn btn-primary btn-sm" to="/arena">
                  Put the first name up
                </Link>
              }
            />
          ) : null}

          {!loading && data?.records.length ? (
            <>
              <div className="section-head section-head-compact">
                <div>
                  <div className="kicker">All-time records</div>
                  <h2 className="h2-sm">Nobody has beaten these</h2>
                </div>
              </div>

              <div className="hof-records">
                {data.records.map((record) => {
                  const meta = RECORD_META[record.key] ?? { icon: Trophy, label: record.key };
                  const Icon = meta.icon;
                  return (
                    <Link key={record.key} to={`/players/${record.username}`} className="hof-record">
                      <span className="hof-record-icon">
                        <Icon size={16} />
                      </span>
                      <span className="hof-record-label">{meta.label}</span>
                      <span className="hof-record-value mono">{record.value.toLocaleString('en-GB')}</span>
                      <span className="hof-record-unit mono">{record.unit}</span>
                      <span className="hof-record-holder">
                        <VoxelAvatar username={record.username} size={22} />
                        {record.username}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </>
          ) : null}

          {!loading && data?.champions.length ? (
            <>
              <div className="section-head section-head-compact section-head-spaced">
                <div>
                  <div className="kicker">Champions</div>
                  <h2 className="h2-sm">Every settled season has one</h2>
                </div>
                <Link to="/seasons" className="text-link">
                  Season archive <ArrowUpRight size={14} />
                </Link>
              </div>

              <div className="hof-champions">
                {data.champions.map((champ) => (
                  <Link key={champ.seasonId} to={`/seasons/${champ.seasonId}`} className="hof-champion">
                    <span className="hof-champion-season mono">
                      <Crown size={12} /> {champ.seasonName}
                    </span>
                    <VoxelAvatar username={champ.username} size={40} />
                    <span className="hof-champion-name">{champ.username}</span>
                    <span className="hof-champion-elo mono">{champ.elo} ELO</span>
                    <TierPill tier={champ.tier} muted />
                    <span className="hof-champion-record mono">
                      {champ.wins}W {Math.max(0, champ.matches - champ.wins)}L
                    </span>
                  </Link>
                ))}
              </div>
            </>
          ) : null}

          {!loading && data?.legends.length ? (
            <>
              <div className="section-head section-head-compact section-head-spaced">
                <div>
                  <div className="kicker">Career peaks</div>
                  <h2 className="h2-sm">The ones who got furthest</h2>
                </div>
                <span className="meta-label">Peak, not current — a bad month cannot remove a name</span>
              </div>

              <div className="table-wrap">
                <table className="ladder-table hof-table">
                  <thead>
                    <tr>
                      <th className="col-rank">#</th>
                      <th>Player</th>
                      <th>Tier at peak</th>
                      <th className="num">Career peak</th>
                      <th className="num">Now</th>
                      <th className="num">Matches</th>
                      <th className="num">Best streak</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.legends.map((row, index) => (
                      <tr key={row.userId} className={row.retired ? 'is-retired' : ''}>
                        <td className="col-rank">
                          <span className={`rank-cell ${index < 3 ? 'rank-top' : ''}`}>
                            {String(index + 1).padStart(2, '0')}
                          </span>
                        </td>
                        <td>
                          <span className="hof-player">
                            <VoxelAvatar username={row.username} size={26} />
                            <Link to={`/players/${row.username}`}>{row.username}</Link>
                            {row.retired ? <span className="hof-retired mono">retired</span> : null}
                          </span>
                        </td>
                        <td>
                          <TierPill tier={row.tier} muted />
                        </td>
                        <td className="num mono">{row.careerPeak}</td>
                        <td className="num mono">{row.elo}</td>
                        <td className="num mono">{row.matches}</td>
                        <td className="num mono">{row.bestStreak}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
        </div>
      </section>
    </>
  );
}
