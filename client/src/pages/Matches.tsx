import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { useApi } from '../api';
import type { MatchesResponse, SeasonsResponse } from '../api';
import { formatSeasonRange } from '../format';
import { MatchList } from '../components/MatchList';
import { EmptyState, ErrorState, Skeleton } from '../components/UI';
import { useAuth } from '../auth';

export function Matches() {
  const { user } = useAuth();
  const [seasonId, setSeasonId] = useState('all');
  const [page, setPage] = useState(1);

  const { data: seasonsData } = useApi<SeasonsResponse>('/api/seasons');
  const query = `status=verified&page=${page}&pageSize=20${seasonId === 'all' ? '' : `&season=${seasonId}`}`;
  const { data, error, loading } = useApi<MatchesResponse>(`/api/matches?${query}`);

  const total = data?.total || 0;
  const pages = Math.max(1, Math.ceil(total / (data?.pageSize || 20)));

  return (
    <>
      <section className="page-head">
        <div className="wrap">
          <div className="eyebrow">Match archive</div>
          <h1 className="page-title">Every result, written down.</h1>
          <p className="page-lede">
            Archived results from earlier seasons. Open a match for the full scoreboard and rating changes.
          </p>

          <div className="filter-bar">
            <label className="select-wrap">
              <span className="filter-label mono">Season</span>
              <select
                className="select"
                value={seasonId}
                aria-label="Filter by season"
                onChange={(event) => {
                  setSeasonId(event.target.value);
                  setPage(1);
                }}
              >
                <option value="all">All seasons</option>
                {(seasonsData?.seasons || []).map((season) => (
                  <option key={season.id} value={season.id}>
                    {season.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="filter-count mono">{loading ? '—' : total} MATCHES</div>

            {user ? (
              <Link to="/submit" className="btn btn-sm btn-primary filter-action">
                Submit a result <ArrowUpRight size={14} />
              </Link>
            ) : null}
          </div>
        </div>
      </section>

      <section className="section section-tight">
        <div className="wrap">
          {error ? <ErrorState message={error} /> : null}

          {loading ? (
            <div className="match-skeleton">
              {Array.from({ length: 6 }).map((_, index) => (
                <Skeleton key={index} height={76} />
              ))}
            </div>
          ) : data?.matches.length ? (
            <>
              <div className="archive-caption mono">
                {data.season ? `${data.season.name} · ${formatSeasonRange(data.season.startAt, data.season.endAt)}` : 'All seasons'}
              </div>
              <MatchList matches={data.matches} />
            </>
          ) : (
            <EmptyState title="No verified matches" text="Try another season, or submit the first result." />
          )}

          {pages > 1 ? (
            <div className="pagination">
              <button type="button" className="btn btn-sm btn-ghost" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>
                Previous
              </button>
              <span className="pagination-label mono">
                Page {page} / {pages}
              </span>
              <button type="button" className="btn btn-sm btn-ghost" disabled={page >= pages} onClick={() => setPage((value) => value + 1)}>
                Next
              </button>
            </div>
          ) : null}
        </div>
      </section>
    </>
  );
}
