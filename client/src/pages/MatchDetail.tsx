import { Link, useParams } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { useApi } from '../api';
import { formatDateTime } from '../format';
import { ErrorState, Skeleton } from '../components/UI';
import { useLang } from '../i18n';

/**
 * One tournament match.
 *
 * Replaces the old 5v5 scoreboard. An official Tournament result is a single
 * player's row: no teams, no teammates, no opponent list (we never see other
 * players' ids). So this page shows what the record actually contains --
 * result, output, rating movement, coins, and how the row was detected -- and
 * is explicit about what it cannot show.
 */
type MatchDetail = {
  id: number;
  username: string;
  userId: number;
  country: string | null;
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
  peakElo: number | null;
  coins: number;
  flag: string | null;
  placementDone: boolean;
};

export function MatchDetail() {
  const { id } = useParams();
  const { t } = useLang();
  const { data, error, loading } = useApi<{ match: MatchDetail }>(id ? `/api/tourney/matches/${id}` : null);

  return (
    <>
      <section className="page-head">
        <div className="wrap">
          <div className="matchDetail-top">
            <Link to="/matches" className="back-link mono">
              <ChevronLeft size={14} aria-hidden="true" /> {t('matchDetail.back')}
            </Link>
          </div>
          <h1 className="page-title">
            {loading ? t('matchDetail.loading') : data ? `#${data.match.id}` : t('matchDetail.notFound')}
          </h1>
          {data ? (
            <p className="page-lede">
              <Link to={`/players/${encodeURIComponent(data.match.username)}`} className="matchDetail-player">
                {data.match.username}
              </Link>
              {data.match.country ? <span className="mono matchDetail-country">{data.match.country}</span> : null}
              <span className="mono matchDetail-when">{formatDateTime(data.match.playedAt)}</span>
            </p>
          ) : null}
        </div>
      </section>

      <section className="section section-tight">
        <div className="wrap">
          {loading ? <Skeleton height={280} /> : null}
          {error ? <ErrorState message={error} /> : null}

          {data ? (
            <div className="matchDetail-grid">
              <div className="matchDetail-main">
                <div className={`matchDetail-result ${data.match.won ? 'is-win' : 'is-loss'}`}>
                  <span className="matchDetail-result-label">{t('matchDetail.result')}</span>
                  <span className="matchDetail-result-value">
                    {data.match.won ? t('matches.win') : t('matches.loss')}
                  </span>
                  {data.match.isPlacement ? (
                    <span className="result-chip is-placement">{t('matches.placement')}</span>
                  ) : null}
                  {data.match.flag ? <span className="result-chip is-flag">{data.match.flag}</span> : null}
                </div>

                <div className="matchDetail-stats">
                  <div className="matchDetail-stat">
                    <span className="side-stat-label">{t('matchDetail.kills')}</span>
                    <span className="side-stat-value mono">{data.match.kills}</span>
                  </div>
                  <div className="matchDetail-stat">
                    <span className="side-stat-label">{t('matchDetail.score')}</span>
                    <span className="side-stat-value mono">{data.match.score}</span>
                  </div>
                  <div className="matchDetail-stat">
                    <span className="side-stat-label">{t('matchDetail.eloDelta')}</span>
                    <span
                      className={`side-stat-value mono ${
                        data.match.eloDelta && data.match.eloDelta > 0
                          ? 'is-up'
                          : data.match.eloDelta && data.match.eloDelta < 0
                            ? 'is-down'
                            : ''
                      }`}
                    >
                      {data.match.eloDelta === null ? '—' : `${data.match.eloDelta > 0 ? '+' : ''}${data.match.eloDelta}`}
                    </span>
                  </div>
                  <div className="matchDetail-stat">
                    <span className="side-stat-label">{t('matchDetail.coins')}</span>
                    <span className="side-stat-value mono">{data.match.coins}</span>
                  </div>
                </div>

                <div className="matchDetail-rating">
                  <span className="panel-label">{t('matchDetail.ratingPath')}</span>
                  {data.match.isPlacement ? (
                    <p className="matchDetail-note">{t('matchDetail.placementNote')}</p>
                  ) : (
                    <div className="matchDetail-rating-row mono">
                      <span>{data.match.eloBefore ?? '—'}</span>
                      <span className="matchDetail-arrow">→</span>
                      <span className="matchDetail-rating-after">{data.match.eloAfter ?? '—'}</span>
                    </div>
                  )}
                </div>
              </div>

              <aside className="matchDetail-side">
                <div className="matchDetail-side-row">
                  <span className="mono">{t('matchDetail.detectedBy')}</span>
                  <span className="mono">{data.match.detectMethod}</span>
                </div>
                <div className="matchDetail-side-row">
                  <span className="mono">{t('matchDetail.modeId')}</span>
                  <span className="mono">{data.match.modeId ?? '—'}</span>
                </div>
                <div className="matchDetail-side-row">
                  <span className="mono">{t('matchDetail.peak')}</span>
                  <span className="mono">{data.match.peakElo ?? '—'}</span>
                </div>

                <p className="matchDetail-caveat">{t('matchDetail.caveat')}</p>

                <Link to={`/players/${encodeURIComponent(data.match.username)}`} className="btn btn-sm btn-primary matchDetail-cta">
                  {t('matchDetail.viewProfile')}
                </Link>
              </aside>
            </div>
          ) : null}
        </div>
      </section>
    </>
  );
}
