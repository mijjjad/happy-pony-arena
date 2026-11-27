import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import { useApi } from '../api';
import type { TourneyLeaderboardResponse } from '../api';
import { pct, streakLabel } from '../format';
import { useLang } from '../i18n';
import { EmptyState, ErrorState, Reveal, Skeleton } from '../components/UI';
import { TierPill, VoxelAvatar } from '../components/Voxel';

function useDebounced(value: string, delay = 260) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export function Leaderboard() {
  const { t } = useLang();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounced(search);

  const { data, error, loading } = useApi<TourneyLeaderboardResponse>(
    `/api/tourney/leaderboard?page=${page}&pageSize=25&search=${encodeURIComponent(debouncedSearch)}`
  );

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch]);

  const rows = data?.rows || [];
  const total = data?.total || 0;
  const pageSize = data?.pageSize || 25;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const podium = page === 1 && !debouncedSearch ? rows.slice(0, 3) : [];
  const showPodium = podium.length === 3;

  return (
    <>
      <section className="page-head">
        <div className="wrap">
          <div className="eyebrow">{t('ladder.eyebrow')}</div>
          <h1 className="page-title">{t('ladder.title')}</h1>
          <p className="page-lede">{t('ladder.lede')}</p>

          <div className="filter-bar">
            <label className="search-wrap">
              <span className="filter-label mono">{t('ladder.filterPlayer')}</span>
              <span className="search-input">
                <Search size={15} />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder={t('ladder.searchPh')}
                  aria-label={t('ladder.searchPh')}
                />
              </span>
            </label>

            <div className="filter-count mono">
              {loading ? '—' : t('ladder.rated', { n: total })}
            </div>
          </div>
        </div>
      </section>

      <section className="section section-tight">
        <div className="wrap">
          {error ? <ErrorState message={error} /> : null}

          {showPodium ? (
            <div className="podium">
              {[podium[1], podium[0], podium[2]].map((row, index) => (
                <Reveal key={row.id} delay={index * 90} className="podium-slot">
                <Link
                  to={`/players/${row.username}`}
                  className={`podium-card podium-rank-${row.rank}`}
                  style={{ '--tier-color': row.tier.color } as React.CSSProperties}
                >
                  <span className="podium-number mono">{String(row.rank).padStart(2, '0')}</span>
                  <VoxelAvatar username={row.username} size={row.rank === 1 ? 72 : 54} />
                  <span className="podium-name">{row.username}</span>
                  <span className="podium-tier" style={{ color: row.tier.color }}>
                    {row.tier.name}
                  </span>
                  <span className="podium-elo mono">{row.elo}</span>
                  <span className="podium-record mono">
                    {row.wins}W – {row.losses}L · {pct(row.winRate)}
                  </span>
                </Link>
                </Reveal>
              ))}
            </div>
          ) : null}

          {loading ? (
            <div className="table-skeleton">
              {Array.from({ length: 8 }).map((_, index) => (
                <Skeleton key={index} height={56} />
              ))}
            </div>
          ) : rows.length ? (
            <Reveal className="table-wrap">
              <table className="ladder-table">
                <thead>
                  <tr>
                    <th className="col-rank">{t('ladder.colRank')}</th>
                    <th>{t('ladder.colPlayer')}</th>
                    <th>{t('ladder.colTier')}</th>
                    <th className="num">{t('ladder.colElo')}</th>
                    <th className="num">{t('ladder.colWL')}</th>
                    <th className="num">{t('ladder.colWinRate')}</th>
                    <th className="num">{t('ladder.colAvgKills')}</th>
                    <th className="num">{t('ladder.colStreak')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td className="col-rank">
                        <span className={`rank-cell ${row.rank <= 3 ? 'rank-top' : ''}`}>
                          {String(row.rank).padStart(2, '0')}
                        </span>
                      </td>
                      <td>
                        <Link to={`/players/${row.username}`} className="player-cell">
                          <VoxelAvatar username={row.username} size={32} />
                          <span className="player-cell-id">
                            <span className="player-cell-name">{row.username}</span>
                            <span className="player-cell-country mono">
                              {row.country || 'GLOBAL'} · {t('ladder.played', { n: row.matches })}
                            </span>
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
                      <td className="num mono">{row.avgKills}</td>
                      <td className="num mono">
                        <span className={row.streak > 0 ? 'streak-win' : row.streak < 0 ? 'streak-loss' : ''}>
                          {streakLabel(row.streak)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Reveal>
          ) : (
            <EmptyState title={t('ladder.emptyTitle')} text={t('ladder.emptyText')} />
          )}

          {pages > 1 ? (
            <div className="pagination">
              <button type="button" className="btn btn-sm btn-ghost" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>
                {t('ladder.prev')}
              </button>
              <span className="pagination-label mono">{t('ladder.pageOf', { page, pages })}</span>
              <button type="button" className="btn btn-sm btn-ghost" disabled={page >= pages} onClick={() => setPage((value) => value + 1)}>
                {t('ladder.next')}
              </button>
            </div>
          ) : null}
        </div>
      </section>
    </>
  );
}
