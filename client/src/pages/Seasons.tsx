import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { useApi } from '../api';
import type { SeasonsResponse } from '../api';
import { formatSeasonRange } from '../format';
import { EmptyState, ErrorState, SeasonCountdown, Skeleton } from '../components/UI';
import { VoxelAvatar } from '../components/Voxel';

export function Seasons() {
  const { data, error, loading } = useApi<SeasonsResponse>('/api/seasons');

  return (
    <>
      <section className="page-head">
        <div className="wrap">
          <div className="eyebrow">Seasons</div>
          <h1 className="page-title">The record book.</h1>
          <p className="page-lede">
            Competitive seasons. Each one produces a champion, an archived top ten, and a fresh ladder.
          </p>

          {/*
            This page still reads the retired 5v5 team layer, which has no rows.
            It is reachable only from the admin console now. Saying so beats
            showing an empty page that looks like a bug.
            See docs/ROADMAP.md stage 9.
          */}
          <div className="legacy-banner">
            <strong>Legacy seasons</strong>
            <span>
              These come from the retired 5v5 team layer and are empty on purpose. The tournament
              ladder is continuous, so its history lives on each player&apos;s career tab instead.
            </span>
          </div>
        </div>
      </section>

      <section className="section section-tight">
        <div className="wrap">
          {error ? <ErrorState message={error} /> : null}
          {loading ? (
            <div className="seasons-list">
              {Array.from({ length: 3 }).map((_, index) => (
                <Skeleton key={index} height={180} />
              ))}
            </div>
          ) : null}

          {!loading && data?.seasons.length ? (
            <div className="seasons-list">
              {data.seasons.map((season) => (
                <Link
                  key={season.id}
                  to={`/seasons/${season.id}`}
                  className={`season-card season-card-${season.status}`}
                >
                  <div className="season-card-left">
                    <span className="season-card-number mono">{String(season.number).padStart(2, '0')}</span>
                    <div>
                      <div className="season-card-title-row">
                        <span className="season-card-name">{season.name}</span>
                        <span className={`season-status season-status-${season.status}`}>
                          {season.status === 'active' ? 'Live' : season.status === 'ended' ? 'Closed' : 'Upcoming'}
                        </span>
                      </div>
                      <span className="season-card-dates mono">
                        {formatSeasonRange(season.startAt, season.endAt)}
                      </span>
                      <div className="season-card-stats mono">
                        <span>{season.matches} matches</span>
                        <span>{season.players} players</span>
                      </div>
                    </div>
                  </div>

                  <div className="season-card-right">
                    {season.status === 'active' ? (
                      <div className="season-card-live">
                        <span className="meta-label">Closes in</span>
                        <SeasonCountdown endAt={season.endAt} />
                      </div>
                    ) : season.champion ? (
                      <div className="season-champion">
                        <VoxelAvatar username={season.champion.username} size={34} />
                        <div>
                          <span className="season-champion-label mono">Champion</span>
                          <span className="season-champion-name">{season.champion.username}</span>
                        </div>
                        <span className="season-champion-elo mono">{season.champion.elo ?? '—'}</span>
                      </div>
                    ) : (
                      <span className="meta-label">No champion recorded</span>
                    )}
                    <span className="season-card-link">
                      Open <ArrowUpRight size={14} />
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          ) : null}

          {!loading && data && data.seasons.length === 0 ? (
            <EmptyState title="No seasons yet" text="An admin has to open the first season." />
          ) : null}
        </div>
      </section>
    </>
  );
}
