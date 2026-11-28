import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  Calendar,
  Check,
  MessageSquare,
  ExternalLink,
  Flag,
  Play,
  RefreshCw,
  Search,
  Shield,
  Swords,
  Users,
  X
} from 'lucide-react';
import { api, useApi } from '../api';
import type { AdminOverview, AdminUser, AnomalyResponse, AuditEntry, ReviewRow, TourneySeasonsResponse, UserRole } from '../api';
import { useAuth } from '../auth';
import { formatDate, formatDateTime, formatSeasonRange } from '../format';
import { ErrorState, Modal, Skeleton, StatusPill, useToast } from '../components/UI';
import { VoxelAvatar } from '../components/Voxel';
import { PlayerIdentity } from '../components/PlayerIdentity';
import { ForumReview } from '../components/ForumReview';

type Tab = 'overview' | 'queue' | 'signals' | 'players' | 'seasons' | 'forum' | 'audit';

type ConfirmAction =
  | { kind: 'verify' | 'reject'; matchId: number; title: string }
  | { kind: 'closeSeason'; seasonId: number; title: string }
  | { kind: 'startSeason'; title: string }
  | { kind: 'role'; userId: number; username: string; role: UserRole; title: string }
  | { kind: 'status'; userId: number; username: string; status: 'active' | 'banned'; title: string };

const TABS: { key: Tab; label: string; icon: typeof Activity }[] = [
  { key: 'overview', label: 'Overview', icon: Activity },
  { key: 'queue', label: 'Review queue', icon: Swords },
  { key: 'signals', label: 'Signals', icon: Flag },
  { key: 'players', label: 'Players', icon: Users },
  { key: 'seasons', label: 'Seasons', icon: Calendar },
  { key: 'forum', label: 'Content review', icon: MessageSquare },
  { key: 'audit', label: 'Audit log', icon: Shield }
];

function actionCopy(action: ConfirmAction | null): string {
  if (!action) return '';
  switch (action.kind) {
    case 'verify':
      return 'Rating is applied to all six players immediately. This cannot be undone.';
    case 'reject':
      return 'No rating will be applied. Give the submitter a short reason.';
    case 'closeSeason':
      return 'The final table freezes, the champion and top ten titles are archived, and the season locks.';
    case 'startSeason':
      return 'A new season opens with a soft reset for every active player.';
    case 'role':
      return `Role will be changed to ${action.role}. Admins can review results and manage seasons.`;
    case 'status':
      return action.status === 'banned'
        ? 'The account is suspended and removed from the active ladder. Historical matches stay archived.'
        : 'The account is reactivated and returns to the ladder.';
    default:
      return '';
  }
}

function AuditRows({ entries }: { entries: AuditEntry[] }) {
  if (!entries.length) return <div className="admin-empty-line">No activity recorded.</div>;
  return (
    <div className="audit-list">
      {entries.map((entry) => (
        <div key={entry.id} className="audit-row">
          <span className="audit-time mono">{formatDateTime(entry.createdAt)}</span>
          <span className="audit-action mono">{entry.action}</span>
          <span className="audit-actor">{entry.actor}</span>
          <span className="audit-detail">{entry.detail || '—'}</span>
        </div>
      ))}
    </div>
  );
}

export function Admin() {
  const { user, loading: authLoading } = useAuth();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('overview');
  const [search, setSearch] = useState('');
  const [action, setAction] = useState<ConfirmAction | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [simCount, setSimCount] = useState('1');
  // 重置密码后只显示这一次：库里只有 hash，关掉就再也看不到。
  const [tempPassword, setTempPassword] = useState<{ username: string; password: string } | null>(null);

  const overviewApi = useApi<AdminOverview>('/api/admin/overview');
  const usersApi = useApi<{ users: AdminUser[] }>(`/api/admin/users?search=${encodeURIComponent(search)}`);
  // 赛季列表读锦标赛赛季（有真实场次、冠军），旧 5v5 的 /api/seasons 只留接口。
  const seasonsApi = useApi<TourneySeasonsResponse>('/api/tourney/seasons');
  // 行为标记：谁的上报看起来可疑。只列证据，不自动处罚。
  const reviewApi = useApi<{ rows: ReviewRow[] }>('/api/admin/review');
  // 统计异常是现算的，不开页就不算；30 天窗口够用，久了没意义。
  const anomalyApi = useApi<AnomalyResponse>('/api/admin/anomalies?days=30');
  const auditApi = useApi<{ audit: AuditEntry[] }>('/api/admin/audit');

  const refreshAll = () => {
    overviewApi.reload();
    usersApi.reload();
    seasonsApi.reload();
    reviewApi.reload();
    auditApi.reload();
  };

  if (authLoading) {
    return (
      <section className="section">
        <div className="wrap">
          <Skeleton height={240} />
        </div>
      </section>
    );
  }

  // 开发者是管理员的超集，这里用服务端下发的 isStaff，不再自己比较 role。
  if (!user || !user.isStaff) {
    return (
      <section className="section">
        <div className="wrap wrap-narrow">
          <div className="admin-gate">
            <Shield size={26} />
            <h1>Admin console</h1>
            <p>This area is restricted. Sign in with an administrator account to review results and manage seasons.</p>
            <Link to="/login" className="btn btn-primary">
              Sign in
            </Link>
          </div>
        </div>
      </section>
    );
  }

  const overview = overviewApi.data;
  const counts = overview?.counts;
  const pending = overview?.pending || [];
  const seasons = seasonsApi.data?.seasons || [];
  const activeSeason = seasons.find((season) => season.status === 'active') || null;

  const runAction = async () => {
    if (!action) return;
    setBusy(true);
    try {
      if (action.kind === 'verify') {
        await api.post(`/api/admin/matches/${action.matchId}/review`, { action: 'verify' });
        toast(`Match #${action.matchId} verified. Rating applied.`);
      } else if (action.kind === 'reject') {
        await api.post(`/api/admin/matches/${action.matchId}/review`, { action: 'reject', reason });
        toast(`Match #${action.matchId} rejected.`);
      } else if (action.kind === 'closeSeason') {
        await api.post(`/api/admin/seasons/${action.seasonId}/close`);
        toast('Season closed. The table is frozen and the champion is archived.');
      } else if (action.kind === 'startSeason') {
        await api.post('/api/admin/seasons/start');
        toast('New season opened. Tournament ELO carries over — the ladder is never reset.');
      } else if (action.kind === 'role') {
        await api.patch(`/api/admin/users/${action.userId}`, { role: action.role });
        toast(`${action.username} is now ${action.role}.`);
      } else if (action.kind === 'status') {
        await api.patch(`/api/admin/users/${action.userId}`, { status: action.status });
        toast(`${action.username} is now ${action.status}.`);
      }
      setAction(null);
      setReason('');
      refreshAll();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const resetPassword = async (account: AdminUser) => {
    setBusy(true);
    try {
      const res = await api.post<{ username: string; password: string }>(`/api/admin/users/${account.id}/reset-password`, {});
      setTempPassword({ username: res.username, password: res.password });
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const clearSignals = async (row: ReviewRow) => {
    setBusy(true);
    try {
      const res = await api.post<{ cleared: number }>(`/api/admin/review/${row.userId}/clear`, {});
      toast(`${res.cleared} signal(s) cleared for ${row.username}.`);
      refreshAll();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const simulate = async () => {
    setBusy(true);
    try {
      await api.post('/api/admin/simulate', { count: Number(simCount) });
      toast(`${simCount} test match(es) created and rated.`);
      refreshAll();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <section className="page-head">
        <div className="wrap">
          <div className="eyebrow">Admin console</div>
          <h1 className="page-title">Run the circuit.</h1>
          <p className="page-lede">
            Resolve disputes, manage accounts, open and close seasons. Normal results auto-rate when both teams
            confirm; only disputes, missing confirmations and evidence problems need a human. Every action is logged.
          </p>
        </div>
      </section>

      <section className="section section-tight">
        <div className="wrap">
          <div className="admin-tabs" role="tablist">
            {TABS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.key}
                  className={`admin-tab ${tab === item.key ? 'is-active' : ''}`}
                  onClick={() => setTab(item.key)}
                >
                  <Icon size={14} /> {item.label}
                  {item.key === 'queue' && counts?.pending ? <span className="admin-tab-count">{counts.pending}</span> : null}
                </button>
              );
            })}
            <button type="button" className="admin-tab admin-refresh" onClick={refreshAll} aria-label="Refresh data">
              <RefreshCw size={14} />
            </button>
          </div>

          {overviewApi.error ? <ErrorState message={overviewApi.error} /> : null}

          {tab === 'overview' ? (
            <>
              <div className="admin-counts">
                <div className="admin-count">
                  <Users size={15} />
                  <span className="mono">{counts?.users ?? '—'}</span>
                  <span className="meta-label">Active players</span>
                </div>
                <div className="admin-count">
                  <Check size={15} />
                  <span className="mono">{counts?.matches ?? '—'}</span>
                  <span className="meta-label">Verified matches</span>
                </div>
                <div className="admin-count admin-count-signal">
                  <Swords size={15} />
                  <span className="mono">{counts?.pending ?? '—'}</span>
                  <span className="meta-label">Awaiting teams / review</span>
                </div>
                <div className="admin-count">
                  <Calendar size={15} />
                  <span className="mono">{counts?.seasons ?? '—'}</span>
                  <span className="meta-label">Seasons</span>
                </div>
              </div>

              <div className="admin-grid">
                <div className="admin-panel">
                  <div className="panel-head">
                    <span className="panel-label">Operations</span>
                  </div>

                  <div className="admin-tool">
                    <div>
                      <span className="admin-tool-title">Simulate a test match</span>
                      <p>Creates verified fixtures between active players and applies rating. For algorithm testing only.</p>
                    </div>
                    <div className="admin-tool-actions">
                      <select className="select select-sm" value={simCount} onChange={(event) => setSimCount(event.target.value)} aria-label="Number of test matches">
                        {[1, 3, 5, 10].map((value) => (
                          <option key={value} value={value}>
                            {value}
                          </option>
                        ))}
                      </select>
                      <button type="button" className="btn btn-sm btn-primary" onClick={simulate} disabled={busy}>
                        <Play size={13} /> Run
                      </button>
                    </div>
                  </div>

                  <div className="admin-tool">
                    <div>
                      <span className="admin-tool-title">Review queue</span>
                      <p>{counts?.pending ?? 0} submission(s) waiting. Both teams confirming auto-rates the match; disputes and missing confirmations land here.</p>
                    </div>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => setTab('queue')}>
                      Open queue
                    </button>
                  </div>

                  <div className="admin-tool">
                    <div>
                      <span className="admin-tool-title">Season control</span>
                      <p>{activeSeason ? `${activeSeason.name} is active.` : 'No active season.'}</p>
                    </div>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => setTab('seasons')}>
                      Manage seasons
                    </button>
                  </div>
                </div>

                <div className="admin-panel">
                  <div className="panel-head">
                    <span className="panel-label">Latest activity</span>
                    <Link to="/admin?tab=audit" className="panel-link" onClick={(event) => event.preventDefault()}>
                      Audit log
                    </Link>
                  </div>
                  {overviewApi.loading ? <Skeleton height={180} /> : <AuditRows entries={overview?.audit.slice(0, 8) || []} />}
                </div>
              </div>

              <div className="admin-panel admin-panel-wide">
                <div className="panel-head">
                  <span className="panel-label">Next in queue</span>
                  <span className="mono panel-season">{pending.length} shown</span>
                </div>
                {pending.length ? (
                  <div className="queue-mini-list">
                    {pending.slice(0, 4).map((match) => (
                      <Link key={match.id} to={`/matches/${match.id}`} className="queue-mini-row">
                        <span className="mono">#{match.id}</span>
                        <span>
                          {match.teamAName} {match.scoreA} – {match.scoreB} {match.teamBName}
                        </span>
                        <span className="mono">{match.submittedBy || '—'}</span>
                        <span className="mono">{formatDate(match.createdAt)}</span>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <div className="admin-empty-line">Queue is clear.</div>
                )}
              </div>
            </>
          ) : null}

          {tab === 'queue' ? (
            <div className="queue-list">
              {overviewApi.loading ? <Skeleton height={180} /> : null}
              {!overviewApi.loading && pending.length === 0 ? (
                <div className="admin-empty">
                  <Check size={22} />
                  <h3>Queue is clear</h3>
                  <p>Every result is either auto-rated by both teams, or waiting here for a dispute or missing confirmation.</p>
                </div>
              ) : null}
              {pending.map((match) => (
                <div className="queue-card" key={match.id}>
                  <div className="queue-head">
                    <span className="mono queue-id">#{match.id}</span>
                    <span className="mono queue-season">{match.seasonName}</span>
                    <StatusPill status={match.status} />
                    <span className="mono queue-date">{formatDateTime(match.createdAt)}</span>
                    <Link to={`/matches/${match.id}`} className="text-link queue-open">
                      Open page <ExternalLink size={12} />
                    </Link>
                  </div>

                  <div className="queue-body">
                    <div className="queue-scoreline">
                      <span className="queue-team">{match.teamAName}</span>
                      <span className="queue-score mono">
                        {match.scoreA} – {match.scoreB}
                      </span>
                      <span className="queue-team queue-team-right">{match.teamBName}</span>
                    </div>

                    <div className="queue-lineups">
                      <div>
                        <span className="meta-label">Team A</span>
                        <span className="mono">{match.teamA.map((player) => player.username).join(' · ')}</span>
                      </div>
                      <div>
                        <span className="meta-label">Team B</span>
                        <span className="mono">{match.teamB.map((player) => player.username).join(' · ')}</span>
                      </div>
                    </div>

                    <div className="queue-meta mono">
                      <span>Submitted by {match.submittedBy || '—'}</span>
                      <span className={match.disputedAt ? 'queue-dispute' : ''}>
                        {match.disputedAt
                          ? `Disputed · ${match.disputeReason || 'no reason'}`
                          : `A ${match.confirmAAt ? 'confirmed' : 'pending'} · B ${match.confirmBAt ? 'confirmed' : 'pending'}`}
                      </span>
                      {match.proofImageUrl ? (
                        <a href={match.proofImageUrl} target="_blank" rel="noreferrer" className="queue-proof">
                          Screenshot <ExternalLink size={12} />
                        </a>
                      ) : null}
                      {match.proofUrl ? (
                        <a href={match.proofUrl} target="_blank" rel="noreferrer" className="queue-proof">
                          Proof link <ExternalLink size={12} />
                        </a>
                      ) : null}
                      {!match.proofImageUrl && !match.proofUrl ? (
                        <span className="queue-no-proof">No evidence attached</span>
                      ) : null}
                    </div>
                    {match.notes ? <p className="queue-notes">{match.notes}</p> : null}
                  </div>

                  <div className="queue-actions">
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => setAction({ kind: 'verify', matchId: match.id, title: `Verify match #${match.id}?` })}
                    >
                      <Check size={13} /> Verify
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost btn-danger"
                      onClick={() => {
                        setReason('Result could not be verified against the submitted evidence.');
                        setAction({ kind: 'reject', matchId: match.id, title: `Reject match #${match.id}?` });
                      }}
                    >
                      <X size={13} /> Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {tab === 'signals' ? (
            <div className="admin-panel">
              <div className="panel-head">
                <span className="panel-label">Signals</span>
                <span className="mono panel-season">{reviewApi.data?.rows.length ?? 0} waiting</span>
              </div>

              {/*
                说明放在页面里，因为它决定了这里是"证据"还是"判决"：
                这些标记只说明上报看起来不寻常。0 杀打辅助也会被标 low-output。
                所以这里不给"封禁"按钮，只有"看过、没问题"和"去他的主页"。
              */}
              <p className="admin-note">
                Reports are self-read from the player&apos;s own registry, so nothing here is proof. A burst of
                matches in one report is also what a normal player does when they forget to press Start scoring
                after every match. Read it; do not convict on it.
              </p>

              {reviewApi.loading ? <Skeleton height={160} /> : null}

              {!reviewApi.loading && reviewApi.data?.rows.length === 0 ? (
                <div className="admin-empty">
                  <Check size={22} />
                  <h3>Nothing waiting</h3>
                  <p>Every flagged report has been looked at.</p>
                </div>
              ) : null}

              <div className="signal-list">
                {(reviewApi.data?.rows ?? []).map((row) => (
                  <div className="signal-row" key={row.userId}>
                    <Link to={`/players/${row.username}`} className="signal-who">
                      <VoxelAvatar username={row.username} size={28} />
                      <span>{row.username}</span>
                    </Link>
                    <div className="signal-kinds">
                      {row.kinds.map((kind) => (
                        <span key={kind} className="signal-kind mono">
                          {kind}
                        </span>
                      ))}
                    </div>
                    <span className="mono signal-meta">{row.matches} matches</span>
                    <span className="mono signal-meta">{formatDateTime(row.since)}</span>
                    <div className="signal-actions">
                      <button type="button" className="btn btn-xs btn-ghost" disabled={busy} onClick={() => void clearSignals(row)}>
                        Looks fine
                      </button>
                      <Link to={`/players/${row.username}`} className="btn btn-xs btn-ghost">
                        Profile
                      </Link>
                    </div>
                  </div>
                ))}
              </div>

              <div className="panel-head" style={{ marginTop: 26 }}>
                <span className="panel-label">Patterns in the numbers</span>
                <span className="mono panel-season">
                  {anomalyApi.data?.summary.total ?? 0} across {anomalyApi.data?.summary.players ?? 0} players ·{' '}
                  {anomalyApi.data?.days ?? 30}d
                </span>
              </div>
              <p className="admin-note">
                Recomputed on every open from raw results, so it reflects the current rules and the whole window.
                Each line is one pattern, not one verdict — a long night of reporting looks like a burst too.
              </p>

              {anomalyApi.loading ? <Skeleton height={120} /> : null}
              {!anomalyApi.loading && (anomalyApi.data?.rows.length ?? 0) === 0 ? (
                <p className="mono" style={{ fontSize: 12, color: 'var(--dim)' }}>
                  No pattern stands out in the last {anomalyApi.data?.days ?? 30} days.
                </p>
              ) : null}

              <div className="signal-list">
                {(anomalyApi.data?.rows ?? []).map((row) => (
                  <div className="signal-row" key={`${row.kind}-${row.userId}-${row.when}`}>
                    <Link to={`/players/${row.username}`} className="signal-who">
                      <VoxelAvatar username={row.username} size={28} />
                      <span>{row.username}</span>
                    </Link>
                    <div className="signal-kinds">
                      <span className="signal-kind mono">{row.kind}</span>
                    </div>
                    <span className="mono signal-meta">{row.detail}</span>
                    <span className="mono signal-meta">{formatDateTime(row.when)}</span>
                    <div className="signal-actions">
                      <Link to={`/players/${row.username}`} className="btn btn-xs btn-ghost">
                        Profile
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {tab === 'players' ? (
            <>
              <div className="admin-toolbar">
                <label className="search-wrap">
                  <span className="filter-label mono">Search</span>
                  <span className="search-input">
                    <Search size={15} />
                    <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Username" aria-label="Search users" />
                  </span>
                </label>
                <span className="filter-count mono">{usersApi.data?.users.length ?? 0} ACCOUNTS</span>
              </div>

              {usersApi.error ? <ErrorState message={usersApi.error} /> : null}

              {usersApi.loading ? <Skeleton height={260} /> : (
                <div className="table-wrap">
                  <table className="ladder-table admin-table">
                    <thead>
                      <tr>
                        <th>Player</th>
                        <th>Role</th>
                        <th>Status</th>
                        <th className="num">ELO</th>
                        <th className="num">Record</th>
                        <th>Joined</th>
                        <th className="num">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(usersApi.data?.users || []).map((account) => {
                        const isSelf = account.id === user.id;
                        return (
                          <tr key={account.id}>
                            <td>
                              <PlayerIdentity
                                username={account.username}
                                size={30}
                                truncate
                                meta={[account.email || 'no email']}
                              />
                            </td>
                            <td>
                              <span className={`admin-role ${account.role === 'admin' ? 'is-admin' : ''}`}>{account.role}</span>
                            </td>
                            <td>
                              <span className={`admin-status ${account.status === 'banned' ? 'is-banned' : ''}`}>{account.status}</span>
                            </td>
                            <td className="num mono">{account.elo ?? '—'}</td>
                            <td className="num mono">
                              {account.wins} – {account.losses}
                            </td>
                            <td className="mono">{formatDate(account.createdAt)}</td>
                            <td className="num">
                              <div className="admin-row-actions">
                                <button
                                  type="button"
                                  className="btn btn-xs btn-ghost"
                                  disabled={isSelf || busy}
                                  title="Generate a temporary password to hand over manually"
                                  onClick={() => void resetPassword(account)}
                                >
                                  Reset password
                                </button>
                                {account.role === 'player' ? (
                                  <button
                                    type="button"
                                    className="btn btn-xs btn-ghost"
                                    disabled={isSelf}
                                    onClick={() =>
                                      setAction({ kind: 'role', userId: account.id, username: account.username, role: 'admin', title: `Promote ${account.username}?` })
                                    }
                                  >
                                    Make admin
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="btn btn-xs btn-ghost"
                                    disabled={isSelf}
                                    onClick={() =>
                                      setAction({ kind: 'role', userId: account.id, username: account.username, role: 'player', title: `Demote ${account.username}?` })
                                    }
                                  >
                                    Remove admin
                                  </button>
                                )}
                                {account.status === 'active' ? (
                                  <button
                                    type="button"
                                    className="btn btn-xs btn-ghost btn-danger"
                                    disabled={isSelf}
                                    onClick={() =>
                                      setAction({ kind: 'status', userId: account.id, username: account.username, status: 'banned', title: `Suspend ${account.username}?` })
                                    }
                                  >
                                    Suspend
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="btn btn-xs btn-ghost"
                                    onClick={() =>
                                      setAction({ kind: 'status', userId: account.id, username: account.username, status: 'active', title: `Reinstate ${account.username}?` })
                                    }
                                  >
                                    Reinstate
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          ) : null}

          {tab === 'seasons' ? (
            <>
              <div className="admin-toolbar">
                <div>
                  <span className="filter-label mono">Season control</span>
                  <p className="admin-toolbar-note">
                    {activeSeason
                      ? `${activeSeason.name} is live. Close it to archive the table, then start the next month.`
                      : 'No season is active. Start the next month when you are ready.'}
                  </p>
                </div>
                {!activeSeason ? (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => setAction({ kind: 'startSeason', title: 'Start the next season?' })}
                  >
                    <Play size={13} /> Start next season
                  </button>
                ) : null}
              </div>

              <div className="admin-season-list">
                {seasons.map((season) => (
                  <div className="admin-season-row" key={season.id}>
                    <span className="admin-season-number mono">{String(season.number).padStart(2, '0')}</span>
                    <div className="admin-season-id">
                      <span className="admin-season-name">{season.name}</span>
                      <span className="mono admin-season-dates">
                        {formatSeasonRange(season.startAt, season.endAt)}
                      </span>
                    </div>
                    <span className={`season-status season-status-${season.status}`}>
                      {season.status === 'active' ? 'Live' : season.status === 'ended' ? 'Closed' : 'Upcoming'}
                    </span>
                    <span className="mono admin-season-count">{season.matches} matches</span>
                    <span className="admin-season-champion">
                      {season.champion ? `Champion: ${season.champion.username}` : '—'}
                    </span>
                    <div className="admin-season-actions">
                      <Link to={`/seasons/${season.id}`} className="btn btn-xs btn-ghost">
                        View
                      </Link>
                      {season.status === 'active' ? (
                        <button
                          type="button"
                          className="btn btn-xs btn-ghost btn-danger"
                          onClick={() =>
                            setAction({
                              kind: 'closeSeason',
                              seasonId: season.id,
                              title: `Close ${season.name} and freeze its table?`
                            })
                          }
                        >
                          Close &amp; freeze
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : null}

          {tab === 'forum' ? <ForumReview onChanged={refreshAll} /> : null}

          {tab === 'audit' ? (
            <div className="admin-panel">
              <div className="panel-head">
                <span className="panel-label">Audit log</span>
                <span className="mono panel-season">{auditApi.data?.audit.length ?? 0} entries</span>
              </div>
              {auditApi.loading ? <Skeleton height={200} /> : <AuditRows entries={auditApi.data?.audit || []} />}
            </div>
          ) : null}
        </div>
      </section>

      <Modal open={Boolean(tempPassword)} title={`New password for ${tempPassword?.username ?? ''}`} onClose={() => setTempPassword(null)}>
        <p className="modal-text">
          Give this to the player through a channel you trust. It is shown once and cannot be looked up later.
        </p>
        <p className="temp-password mono">{tempPassword?.password}</p>
        <p className="modal-text">They should change it after signing in.</p>
        <div className="modal-actions">
          <button type="button" className="btn btn-primary" onClick={() => setTempPassword(null)}>
            Done
          </button>
        </div>
      </Modal>

      <Modal open={Boolean(action)} title={action?.title || ''} onClose={() => setAction(null)}>
        <p className="modal-text">{actionCopy(action)}</p>
        {action?.kind === 'reject' ? (
          <label className="field">
            <span>Rejection reason</span>
            <textarea className="textarea" rows={3} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={200} />
          </label>
        ) : null}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={() => setAction(null)}>
            Cancel
          </button>
          <button
            type="button"
            className={`btn ${action?.kind === 'reject' || action?.kind === 'closeSeason' || action?.kind === 'status' || action?.kind === 'role' ? 'btn-danger-solid' : 'btn-primary'}`}
            onClick={runAction}
            disabled={busy}
          >
            {busy ? 'Working…' : 'Confirm'}
          </button>
        </div>
      </Modal>
    </>
  );
}
