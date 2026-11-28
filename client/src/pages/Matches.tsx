import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import { useApi } from '../api';
import { formatDateTime } from '../format';
import { EmptyState, ErrorState, Skeleton } from '../components/UI';
import { PlayerIdentity } from '../components/PlayerIdentity';
import { useLang } from '../i18n';

/**
 * Public match archive.
 *
 * This used to read /api/matches (the retired 5v5 team layer) and was never
 * linked from the nav, so it was an empty page nobody could reach. It now reads
 * the tournament layer, which is the only place scored matches live.
 *
 * Filters are kept in the URL so a filtered view can be shared.
 */
type FeedRow = {
  id: number;
  username: string;
  userId: number;
  country: string | null;
  title: { key: string; name: string; rarity: string } | null;
  glow: { key: string; name: string; rarity: string } | null;
  playedAt: string;
  won: boolean;
  kills: number;
  score: number;
  isPlacement: boolean;
  eloDelta: number | null;
  eloAfter: number | null;
  coins: number;
  flag: string | null;
};

type FeedResponse = { rows: FeedRow[]; total: number; page: number; pageSize: number };

export function Matches() {
  const { t } = useLang();
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const search = params.get('q') || '';
  const [term, setTerm] = useState(search);

  const query = useMemo(() => {
    const qs = new URLSearchParams({ page: String(page), pageSize: '25' });
    if (search) qs.set('username', search);
    return qs.toString();
  }, [page, search]);

  const { data, error, loading } = useApi<FeedResponse>(`/api/tourney/matches?${query}`);

  const total = data?.total || 0;
  const pages = Math.max(1, Math.ceil(total / (data?.pageSize || 25)));

  const applySearch = () => {
    const next = new URLSearchParams(params);
    if (term.trim()) next.set('q', term.trim());
    else next.delete('q');
    next.delete('page');
    setParams(next, { replace: true });
  };

  const goPage = (target: number) => {
    const next = new URLSearchParams(params);
    next.set('page', String(target));
    setParams(next);
  };

  return (
    <>
      <section className="page-head">
        <div className="wrap">
          <div className="eyebrow">{t('matches.eyebrow')}</div>
          <h1 className="page-title">{t('matches.title')}</h1>
          <p className="page-lede">{t('matches.lede')}</p>

          <div className="filter-bar">
            <label className="select-wrap matches-search">
              <span className="filter-label mono">{t('matches.player')}</span>
              <span className="matches-input-wrap">
                <Search size={14} aria-hidden="true" />
                <input
                  className="input"
                  value={term}
                  placeholder={t('matches.searchPlaceholder')}
                  onChange={(event) => setTerm(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') applySearch();
                  }}
                  aria-label={t('matches.searchAria')}
                />
              </span>
            </label>
            <button type="button" className="btn btn-sm btn-primary" onClick={applySearch}>
              {t('matches.apply')}
            </button>
            {search ? (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  setTerm('');
                  const next = new URLSearchParams(params);
                  next.delete('q');
                  next.delete('page');
                  setParams(next, { replace: true });
                }}
              >
                {t('matches.clear')}
              </button>
            ) : null}
            <span className="filter-count mono">{t('matches.count', { n: total })}</span>
          </div>
        </div>
      </section>

      <section className="section section-tight">
        <div className="wrap">
          {loading ? (
            <div className="matches-skeleton">
              {Array.from({ length: 8 }).map((_, i) => (
                <Skeleton key={i} height={44} />
              ))}
            </div>
          ) : null}
          {error ? <ErrorState message={error} /> : null}

          {!loading && !error && data && data.rows.length === 0 ? (
            <EmptyState
              title={t('matches.emptyTitle')}
              text={t('matches.emptyText')}
              art="/empty/empty-ledger.webp"
              action={
                <Link className="btn btn-ghost btn-sm" to="/rules">
                  {t('matches.emptyCta')}
                </Link>
              }
            />
          ) : null}

          {!loading && !error && data && data.rows.length > 0 ? (
            <>
              <div className="table-wrap">
                <table className="ladder-table matches-table">
                  <thead>
                    <tr>
                      <th>{t('matches.colPlayer')}</th>
                      <th className="num">{t('matches.colWhen')}</th>
                      <th>{t('matches.colResult')}</th>
                      <th className="num">{t('matches.colKills')}</th>
                      <th className="num">{t('matches.colScore')}</th>
                      <th className="num">{t('matches.colDelta')}</th>
                      <th className="num">{t('matches.colElo')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <PlayerIdentity
                            username={row.username}
                            size={26}
                            title={row.title}
                            glow={row.glow}
                            truncate
                            meta={[row.country]}
                          />
                        </td>
                        <td className="num mono matches-when">{formatDateTime(row.playedAt)}</td>
                        <td>
                          <span className={`result-chip ${row.won ? 'is-win' : 'is-loss'}`}>
                            {row.won ? t('matches.win') : t('matches.loss')}
                          </span>
                          {row.isPlacement ? (
                            <span className="result-chip is-placement">{t('matches.placement')}</span>
                          ) : null}
                          {row.flag ? <span className="result-chip is-flag">{row.flag}</span> : null}
                        </td>
                        <td className="num mono">{row.kills}</td>
                        <td className="num mono">{row.score}</td>
                        <td className={`num mono ${row.eloDelta && row.eloDelta > 0 ? 'is-up' : row.eloDelta && row.eloDelta < 0 ? 'is-down' : ''}`}>
                          {row.eloDelta === null ? '—' : `${row.eloDelta > 0 ? '+' : ''}${row.eloDelta}`}
                        </td>
                        <td className="num mono">{row.eloAfter ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="pagination">
                <button type="button" className="btn btn-sm btn-ghost" disabled={page <= 1} onClick={() => goPage(page - 1)}>
                  {t('matches.prev')}
                </button>
                <span className="mono pagination-info">{t('matches.pageOf', { page, pages })}</span>
                <button type="button" className="btn btn-sm btn-ghost" disabled={page >= pages} onClick={() => goPage(page + 1)}>
                  {t('matches.next')}
                </button>
              </div>
            </>
          ) : null}
        </div>
      </section>
    </>
  );
}
