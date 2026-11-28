import { Link } from 'react-router-dom';
import { ArrowUpRight, Crown, Radio } from 'lucide-react';
import { useApi } from '../api';
import type { TourneySeasonsResponse } from '../api';
import { formatSeasonRange } from '../format';
import { EmptyState, ErrorState, SeasonCountdown, Skeleton } from '../components/UI';
import { VoxelAvatar } from '../components/Voxel';

/**
 * 赛季档案。
 *
 * 这里最容易写错的一件事：**赛季不是重置**。HPA 的 ELO 是一条连续的线，
 * 换季不会把任何人的分数清零。赛季是一段被冻结下来的截面 —— 结算那天榜上
 * 是什么样，就永远是什么样；进行中的赛季则是活的，跟着比赛动。
 *
 * 所以卡片上给的是两套数字：最终 ELO（或当前 ELO）和"本赛季场次"。
 * 一个上赛季 1800 分、这赛季只打了两场的人，场次是 2，不是 200。
 */
export function Seasons() {
  const { data, error, loading } = useApi<TourneySeasonsResponse>('/api/tourney/seasons');

  return (
    <>
      <section className="page-head">
        <div className="wrap">
          <div className="eyebrow">Seasons</div>
          <h1 className="page-title">The record book.</h1>
          <p className="page-lede">
            Every season ends with a champion and a frozen table. The table never changes after that —
            not when someone hits a new peak, not when they stop playing.
          </p>
          <Link to="/hall-of-fame" className="text-link seasons-hall-link">
            See the Hall of Fame <ArrowUpRight size={14} />
          </Link>
        </div>
      </section>

      <section className="section section-tight">
        <div className="wrap">
          {error ? <ErrorState message={error} /> : null}
          {loading ? (
            <div className="seasons-list">
              {Array.from({ length: 3 }).map((_, index) => (
                <Skeleton key={index} height={160} />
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
                          {season.settled ? 'Closed' : season.status === 'upcoming' ? 'Upcoming' : 'Live'}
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
                    {season.champion ? (
                      <div className="season-champion">
                        <VoxelAvatar username={season.champion.username} size={34} />
                        <div>
                          <span className="season-champion-label mono">
                            <Crown size={11} /> Champion
                          </span>
                          <span className="season-champion-name">{season.champion.username}</span>
                        </div>
                        <span className="season-champion-elo mono">{season.champion.elo}</span>
                      </div>
                    ) : season.status === 'active' ? (
                      <div className="season-card-live">
                        <span className="meta-label">
                          <Radio size={11} /> {season.leader ? `Led by ${season.leader.username}` : 'Nobody on the board yet'}
                        </span>
                        {season.overdue ? (
                          <span className="meta-label">Window ended — waiting to be settled</span>
                        ) : (
                          <SeasonCountdown endAt={season.endAt} />
                        )}
                      </div>
                    ) : (
                      <span className="meta-label">No champion recorded</span>
                    )}
                    <span className="season-card-link">
                      {season.settled ? 'Open the final table' : 'Open'} <ArrowUpRight size={14} />
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          ) : null}

          {!loading && data && data.seasons.length === 0 ? (
            <EmptyState
              title="No season has been opened yet"
              text="A season covers a fixed window of recorded tournament matches. Until one is opened, everything lives on the continuous ladder."
              action={
                <Link className="btn btn-primary btn-sm" to="/ladder">
                  Open the ladder
                </Link>
              }
            />
          ) : null}
        </div>
      </section>
    </>
  );
}
