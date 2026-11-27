import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, Crown } from 'lucide-react';
import { useApi } from '../api';
import type { SeasonDetailResponse } from '../api';
import { formatSeasonRange, pct } from '../format';
import { MatchList } from '../components/MatchList';
import { EmptyState, ErrorState, SeasonCountdown, Skeleton } from '../components/UI';
import { TierPill, VoxelAvatar } from '../components/Voxel';

export function SeasonDetail() {
  const { id } = useParams();
  const { data, error, loading } = useApi<SeasonDetailResponse>(id ? `/api/seasons/${id}` : null);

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

  const { season, champion, standings, awards, matches, matchesTotal } = data;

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
              <div className="eyebrow">Season record</div>
              <h1 className="page-title season-hero-title">{season.name}</h1>
              <div className="season-hero-meta mono">
                {formatSeasonRange(season.startAt, season.endAt)}
                <span className={`season-status season-status-${season.status}`}>
                  {season.status === 'active' ? 'Live' : season.status === 'ended' ? 'Closed' : 'Upcoming'}
                </span>
              </div>
              {season.description ? <p className="page-lede">{season.description}</p> : null}
            </div>

            <div className="season-hero-side">
              {champion ? (
                <div className="season-hero-champion">
                  <Crown size={16} />
                  <VoxelAvatar username={champion.username} size={44} />
                  <div>
                    <span className="meta-label">Champion</span>
                    <span className="season-champion-name">{champion.username}</span>
                  </div>
                  <span className="mono season-champion-elo">{champion.elo ?? '—'}</span>
                </div>
              ) : season.status === 'active' ? (
                <div className="season-hero-countdown">
                  <span className="meta-label">Season closes in</span>
                  <SeasonCountdown endAt={season.endAt} />
                </div>
              ) : (
                <span className="meta-label">No champion recorded</span>
              )}
            </div>
          </div>

          <div className="season-hero-stats">
            <div>
              <span className="mono">{matchesTotal}</span>
              <span className="meta-label">Verified matches</span>
            </div>
            <div>
              <span className="mono">{standings.length}</span>
              <span className="meta-label">Rated players</span>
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
              <Link to={`/players/${award.username}`} key={`${award.kind}-${award.user_id}`} className="award-chip">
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
              <div className="kicker">Final table</div>
              <h2 className="h2-sm">Standings</h2>
            </div>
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
                    <th className="num">W – L</th>
                    <th className="num">Win rate</th>
                  </tr>
                </thead>
                <tbody>
                  {standings.map((row) => (
                    <tr key={row.id}>
                      <td className="col-rank">
                        <span className={`rank-cell ${row.rank <= 3 ? 'rank-top' : ''}`}>
                          {String(row.rank).padStart(2, '0')}
                        </span>
                      </td>
                      <td>
                        <Link to={`/players/${row.username}`} className="player-cell">
                          <VoxelAvatar username={row.username} size={30} />
                          <span className="player-cell-id">
                            <span className="player-cell-name">{row.username}</span>
                            <span className="player-cell-country mono">{row.country || 'GLOBAL'}</span>
                          </span>
                        </Link>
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
                        {row.wins} – {row.losses}
                      </td>
                      <td className="num mono">{pct(row.winRate)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="No rated players" text="This season has no verified results yet." />
          )}

          <div className="section-head section-head-compact section-head-spaced">
            <div>
              <div className="kicker">Match archive</div>
              <h2 className="h2-sm">Recent results</h2>
            </div>
            <Link to={`/matches?season=${season.id}`} className="text-link">
              Full archive <ArrowUpRight size={14} />
            </Link>
          </div>

          {matches.length ? (
            <MatchList matches={matches} showSeason={false} />
          ) : (
            <EmptyState title="No verified matches" text="Results will appear here after review." />
          )}
        </div>
      </section>
    </>
  );
}
