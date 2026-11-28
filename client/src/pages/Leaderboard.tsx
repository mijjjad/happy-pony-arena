import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowDown, ChevronsUpDown, Search } from 'lucide-react';
import { useApi } from '../api';
import type { LeaderSortKey, TourneyLeaderboardResponse } from '../api';
import { pct, streakLabel } from '../format';
import { useLang } from '../i18n';
import { EmptyState, ErrorState, Reveal, Skeleton } from '../components/UI';
import { TierPill, VoxelAvatar } from '../components/Voxel';


/**
 * 榜单行只带 title / glow 两个槽位，比完整的 WornCosmetics 窄。
 * 这里按同一份 key→class 规则摊平，避免复制第二份前缀映射。
 */
const glowOf = (row: { glow: { key: string } | null }) =>
  row.glow ? `glow-${row.glow.key.replace(/^glow-/, '')}` : '';

function useDebounced(value: string, delay = 260) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/**
 * Every sortable column, in display order.
 *
 * `rate: true` marks a statistic that is meaningless on a small sample. Those
 * columns only list players with enough settled matches (the server enforces
 * it); the header says so, because a filtered board that does not admit it is
 * filtered looks like a bug to whoever is missing from it.
 */
const COLUMNS: {
  key: LeaderSortKey | null;
  labelKey: string;
  numeric?: boolean;
  rate?: boolean;
}[] = [
  { key: null, labelKey: 'ladder.colRank' },
  { key: null, labelKey: 'ladder.colPlayer' },
  { key: null, labelKey: 'ladder.colTier' },
  { key: 'elo', labelKey: 'ladder.colElo', numeric: true },
  { key: 'peak', labelKey: 'ladder.colPeak', numeric: true },
  { key: 'matches', labelKey: 'ladder.colMatches', numeric: true },
  { key: 'winRate', labelKey: 'ladder.colWinRate', numeric: true, rate: true },
  { key: 'kills', labelKey: 'ladder.colAvgKills', numeric: true, rate: true },
  { key: 'score', labelKey: 'ladder.colAvgScore', numeric: true, rate: true },
  { key: 'streak', labelKey: 'ladder.colStreak', numeric: true },
  { key: 'bestStreak', labelKey: 'ladder.colBestStreak', numeric: true }
];

const SORT_KEYS = COLUMNS.map((c) => c.key).filter(Boolean) as LeaderSortKey[];

export function Leaderboard() {
  const { t } = useLang();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get('q') || '');
  const debouncedSearch = useDebounced(search);

  const rawSort = params.get('sort') as LeaderSortKey | null;
  const sort: LeaderSortKey = rawSort && SORT_KEYS.includes(rawSort) ? rawSort : 'elo';
  const page = Math.max(1, Number(params.get('page')) || 1);

  const { data, error, loading } = useApi<TourneyLeaderboardResponse>(
    `/api/tourney/leaderboard?page=${page}&pageSize=25&sort=${sort}&search=${encodeURIComponent(debouncedSearch)}`
  );

  // Debounced search should reset to page 1 without flooding history entries.
  useEffect(() => {
    if (debouncedSearch !== (params.get('q') || '')) {
      const next = new URLSearchParams(params);
      if (debouncedSearch) next.set('q', debouncedSearch);
      else next.delete('q');
      next.delete('page');
      setParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch]);

  const setSort = (key: LeaderSortKey) => {
    const next = new URLSearchParams(params);
    if (key === 'elo') next.delete('sort');
    else next.set('sort', key);
    next.delete('page');
    setParams(next);
  };

  const goPage = (target: number) => {
    const next = new URLSearchParams(params);
    next.set('page', String(target));
    setParams(next);
  };

  const rows = data?.rows || [];
  const total = data?.total || 0;
  const pageSize = data?.pageSize || 25;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  // The podium is an ELO concept. Showing top-3 of the "matches played" board
  // would be visually identical to the ladder but mean something else.
  const podium = page === 1 && !debouncedSearch && sort === 'elo' ? rows.slice(0, 3) : [];
  const showPodium = podium.length === 3;

  const activeColumn = COLUMNS.find((c) => c.key === sort);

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
                    <span className={`podium-name ${glowOf(row)}`}>
                      {row.username}
                    </span>
                    {row.title ? <span className="podium-title-chip">{row.title.name}</span> : null}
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

          {/* 非 ELO 榜没有领奖台，这里补一句「你现在看的是什么」，
              否则表格会直接贴着页面头，读者不知道自己已经换了维度。 */}
          {sort !== 'elo' ? (
            <p className="board-caption">
              <span className="board-caption-label mono">{t('ladder.sortedBy')}</span>
              <strong>{t(activeColumn?.labelKey || 'ladder.colElo')}</strong>
              <span className="board-caption-desc"> — {t(`ladder.desc.${sort}`)}</span>
              {activeColumn?.rate ? (
                <>
                  {' '}
                  <span className="board-caption-rule mono">≥{10}</span>
                  <span className="board-caption-desc">{t('ladder.minMatchesInline', { n: 10 })}</span>
                </>
              ) : null}
            </p>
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
                    {COLUMNS.map((column) =>
                      column.key ? (
                        <th
                          key={column.labelKey}
                          className={column.numeric ? 'num' : ''}
                          aria-sort={sort === column.key ? 'descending' : 'none'}
                        >
                          <button
                            type="button"
                            className={`th-sort ${sort === column.key ? 'is-active' : ''}`}
                            onClick={() => setSort(column.key!)}
                          >
                            {t(column.labelKey)}
                            {sort === column.key ? (
                              <ArrowDown size={11} aria-hidden="true" />
                            ) : (
                              <ChevronsUpDown size={10} className="th-idle-icon" aria-hidden="true" />
                            )}
                          </button>
                        </th>
                      ) : (
                        <th key={column.labelKey} className={column.key === null && column.labelKey === 'ladder.colRank' ? 'col-rank' : ''}>
                          {t(column.labelKey)}
                        </th>
                      )
                    )}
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
                            <span className="player-cell-line">
                              <span className={`player-cell-name ${glowOf(row)}`}>
                                {row.username}
                              </span>
                              {row.title ? <span className="player-title-chip">{row.title.name}</span> : null}
                            </span>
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
                      <td className="num mono">{row.peakElo}</td>
                      <td className="num mono">{row.matches}</td>
                      <td className="num mono">{pct(row.winRate)}</td>
                      <td className="num mono">{row.avgKills}</td>
                      <td className="num mono">{row.avgScore}</td>
                      <td className="num mono">
                        <span className={row.streak > 0 ? 'streak-win' : row.streak < 0 ? 'streak-loss' : ''}>
                          {streakLabel(row.streak)}
                        </span>
                      </td>
                      <td className="num mono">
                        <span className={row.bestStreak > 0 ? 'streak-win' : ''}>{row.bestStreak}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Reveal>
          ) : (
            <EmptyState
              title={debouncedSearch ? t('ladder.noMatchTitle', { q: debouncedSearch }) : t('ladder.emptyTitle')}
              text={debouncedSearch ? t('ladder.noMatchText') : t('ladder.emptyText')}
            />
          )}

          {pages > 1 ? (
            <div className="pagination">
              <button type="button" className="btn btn-sm btn-ghost" disabled={page <= 1} onClick={() => goPage(page - 1)}>
                {t('ladder.prev')}
              </button>
              <span className="pagination-label mono">{t('ladder.pageOf', { page, pages })}</span>
              <button type="button" className="btn btn-sm btn-ghost" disabled={page >= pages} onClick={() => goPage(page + 1)}>
                {t('ladder.next')}
              </button>
            </div>
          ) : null}
        </div>
      </section>
    </>
  );
}
