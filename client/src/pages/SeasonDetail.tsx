import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Crown, Radio } from 'lucide-react';
import { useApi } from '../api';
import type { TourneySeasonDetailResponse } from '../api';
import { formatSeasonRange } from '../format';
import { EmptyState, ErrorState, SeasonCountdown, Skeleton } from '../components/UI';
import { TierPill, VoxelAvatar } from '../components/Voxel';
import { PlayerIdentity } from '../components/PlayerIdentity';

/**
 * 一个赛季的最终榜 / 实时榜。
 *
 * 结算之后这一页就是**只读的历史**：榜是结算那天冻结的，后面的比赛不会改它。
 * 这一页存在的理由很直接 —— 官方赛季一结束，成绩就没了；这里留着。
 */
export function SeasonDetail() {
  const { id } = useParams();
  const { data, error, loading } = useApi<TourneySeasonDetailResponse>(
    id ? `/api/tourney/seasons/${id}` : null
  );

  if (loading) {
    return (
      <section className="section">
        <div className="wrap">
          <Skeleton height={220} />
        </div>
      </section>
    );
  }

  if (error || !data) {
    return (
      <section className="section">
        <div className="wrap">
          <ErrorState message={error || 'Season not found.'} />
        </div>
      </section>
    );
  }

  const { season, standings, awards } = data;
  const headline = season.champion ?? season.leader;

  return (
    <>
      <section className="season-hero">
        <div className="wrap">
          <Link to="/seasons" className="back-link mono">
            <ArrowLeft size={14} /> All seasons
          </Link>

          <div className="season-hero-grid">
            <div className="season-hero-number mono">{String(season.number).padStart(2, '0')}</div>
            <div className="season-hero-id">
              <div className="eyebrow">{season.settled ? 'Season record' : 'Season in progress'}</div>
              <h1 className="page-title season-hero-title">{season.name}</h1>
              <div className="season-hero-meta mono">
                {formatSeasonRange(season.startAt, season.endAt)}
                <span className={`season-status season-status-${season.status}`}>
                  {season.settled ? 'Closed' : season.status === 'upcoming' ? 'Upcoming' : 'Live'}
                </span>
              </div>
              {season.description ? <p className="page-lede">{season.description}</p> : null}
            </div>

            <div className="season-hero-side">
              {headline ? (
                <div className="season-hero-champion">
                  {season.champion ? <Crown size={16} /> : <Radio size={16} />}
                  <VoxelAvatar username={headline.username} size={44} />
                  <div>
                    <span className="meta-label">{season.champion ? 'Champion' : 'Leading'}</span>
                    <Link className="season-champion-name" to={`/players/${headline.username}`}>
                      {headline.username}
                    </Link>
                  </div>
                  <span className="mono season-champion-elo">{headline.elo}</span>
                </div>
              ) : season.status === 'active' ? (
                <div className="season-hero-countdown">
                  <span className="meta-label">{season.overdue ? 'Window ended' : 'Season closes in'}</span>
                  {season.overdue ? (
                    <span className="mono">Waiting to be settled</span>
                  ) : (
                    <SeasonCountdown endAt={season.endAt} />
                  )}
                </div>
              ) : (
                <span className="meta-label">No champion recorded</span>
              )}
            </div>
          </div>

          <div className="season-hero-stats">
            <div>
              <span className="mono">{season.matches}</span>
              <span className="meta-label">Matches in season</span>
            </div>
            <div>
              <span className="mono">{season.players}</span>
              <span className="meta-label">Ranked players</span>
            </div>
            <div>
              <span className="mono">{awards.length}</span>
              <span className="meta-label">Titles awarded</span>
            </div>
          </div>
        </div>
      </section>

      {awards.length ? (
        <section className="awards-strip">
          <div className="wrap awards-strip-inner">
            <span className="panel-label">Season honours</span>
            {awards.map((award) => (
              <Link
                to={`/players/${award.username}`}
                key={`${award.kind}-${award.userId}`}
                className="award-chip"
              >
                {award.kind === 'champion' ? <Crown size={12} /> : null}
                <span>{award.label}</span>
                <span className="mono award-chip-user">{award.username}</span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <section className="section section-tight">
        <div className="wrap">
          <div className="section-head section-head-compact">
            <div>
              <div className="kicker">{season.settled ? 'Final table — frozen at settlement' : 'Live table'}</div>
              <h2 className="h2-sm">Standings</h2>
            </div>
            <span className="meta-label">
              {season.settled
                ? 'Copied when the season was settled. Later matches do not change it.'
                : 'Ranked by current ELO · only players who recorded a match this season'}
            </span>
          </div>

          {standings.length ? (
            <div className="table-wrap">
              <table className="ladder-table">
                <thead>
                  <tr>
                    <th className="col-rank">Rank</th>
                    <th>Player</th>
                    <th>Tier</th>
                    <th className="num">ELO</th>
                    <th className="num">Season W – L</th>
                    <th className="num">Season Δ</th>
                  </tr>
                </thead>
                <tbody>
                  {standings.map((row) => (
                    <tr key={row.userId}>
                      <td className="col-rank">
                        <span className={`rank-cell ${row.rank <= 3 ? 'rank-top' : ''}`}>
                          {String(row.rank).padStart(2, '0')}
                        </span>
                      </td>
                      <td>
                        <PlayerIdentity
                          username={row.username}
                          size={30}
                          truncate
                          meta={[row.country || 'GLOBAL']}
                        />
                      </td>
                      <td>
                        <TierPill tier={row.tier} />
                      </td>
                      <td className="num">
                        <span className="elo-cell mono" style={{ color: row.tier.color }}>
                          {row.elo}
                        </span>
                      </td>
                      <td className="num mono">
                        {row.seasonWins} – {row.seasonMatches - row.seasonWins}
                      </td>
                      <td className="num mono">
                        <span className={row.seasonGain > 0 ? 'is-up' : row.seasonGain < 0 ? 'is-down' : ''}>
                          {row.seasonGain > 0 ? '+' : ''}
                          {row.seasonGain}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              title={season.settled ? 'No one was ranked when this season closed' : 'Nobody has recorded a match this season yet'}
              text={
                season.settled
                  ? 'This season was settled with nobody on the board. That is what it records.'
                  : 'Play an official tournament match, press Start scoring in Arena, and you will be the first row.'
              }
              action={
                season.settled ? null : (
                  <Link className="btn btn-primary btn-sm" to="/arena">
                    Go to Arena
                  </Link>
                )
              }
            />
          )}
        </div>
      </section>
    </>
  );
}
