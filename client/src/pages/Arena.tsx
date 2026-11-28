import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Coins,
  Download,
  Flame,
  Monitor,
  Play,
  RefreshCw,
  ShieldCheck,
  Target,
  Trophy
} from 'lucide-react';
import { api, useApi } from '../api';
import type { IngestResponse, TourneyConfig, TourneyMeResponse } from '../api';
import { useAuth } from '../auth';
import { isDesktop, readLocalResults } from '../desktop';
import { useLang } from '../i18n';
import { EloChart } from '../components/EloChart';
import { EmptyState, ErrorState, StatCard, useToast } from '../components/UI';
import { FirstRun } from '../components/FirstRun';

function fmtTime(iso: string) {
  const d = new Date(iso);
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function daysLeft(endAt: string) {
  const ms = new Date(endAt).getTime() - Date.now();
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, Math.ceil(ms / 864e5));
}

function Delta({ value }: { value: number | null }) {
  if (value === null || value === undefined) return <span className="mono arena-delta is-flat">—</span>;
  const cls = value > 0 ? 'is-up' : value < 0 ? 'is-down' : 'is-flat';
  return (
    <span className={`mono arena-delta ${cls}`}>
      {value > 0 ? '+' : ''}
      {value}
    </span>
  );
}

export function Arena() {
  const { user, loading } = useAuth();
  const { t } = useLang();
  const toast = useToast();
  const desktop = isDesktop();

  const me = useApi<TourneyMeResponse>(user ? '/api/tourney/me' : null);
  const cfg = useApi<TourneyConfig>('/api/tourney/config');

  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<IngestResponse | null>(null);
  const [readError, setReadError] = useState<string | null>(null);

  const profile = me.data?.profile ?? null;
  const placementTotal = cfg.data?.placementCount ?? 5;
  const season = me.data?.season?.season ?? null;
  const you = me.data?.season?.you ?? null;
  const days = season ? daysLeft(season.endAt) : null;

  async function startScoring() {
    setBusy(true);
    setReadError(null);
    try {
      const local = await readLocalResults();
      if (!local.ok) {
        setReadError(local.error);
        toast(local.error, 'error');
        return;
      }
      const response = await api.post<IngestResponse>('/api/tourney/ingest', local);
      setResult(response);
      me.reload();
      if (response.settled.length) {
        const last = response.settled[response.settled.length - 1];
        if (last.placement) toast(t('arena.toastPlacement', { tier: last.placement.rating }));
        else toast(t('arena.toastScored', { n: response.settled.length }));
      } else if (response.result) {
        toast(t(`arena.res.${response.result}`, {}));
      }
    } catch (error) {
      const msg = (error as Error).message;
      setReadError(msg);
      toast(msg, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className="page-head">
        <div className="wrap">
          <div className="eyebrow">{t('arena.eyebrow')}</div>
          <h1 className="page-title">{t('arena.title')}</h1>
          <p className="page-lede">{t('arena.lede')}</p>
        </div>
      </section>

      <section className="section section-tight">
        <div className="wrap">
          {!loading && !user ? (
            <div className="panel arena-gate">
              <div className="panel-head">
                <span className="panel-label">{t('arena.gateSignIn')}</span>
                <ShieldCheck size={16} />
              </div>
              <p>{t('arena.gateSignInText')}</p>
              <div className="arena-gate-actions">
                <Link className="btn btn-primary" to="/login">
                  {t('nav.signIn')}
                </Link>
                <Link className="btn btn-ghost" to="/register">
                  {t('arena.gateCreate')}
                </Link>
              </div>
              <p className="arena-note">
                {t('arena.gateWrongForm')} <Link to="/login">{t('nav.signIn')}</Link>
              </p>
            </div>
          ) : null}

          {user && !desktop ? (
            <div className="panel arena-gate arena-gate-warn">
              <div className="panel-head">
                <span className="panel-label">{t('arena.gateDesktop')}</span>
                <Monitor size={16} />
              </div>
              <p>{t('arena.gateDesktopText')}</p>
              <div className="arena-gate-actions">
                <Link className="btn btn-primary" to="/client">
                  {t('arena.gateDownload')} <Download size={15} />
                </Link>
              </div>
            </div>
          ) : null}

          {user ? (
            <div className="arena-grid">
              <article className="panel arena-main">
                <div className="panel-head">
                  <span className="panel-label">{t('arena.status')}</span>
                  <Trophy size={16} />
                </div>

                {me.error ? <ErrorState message={me.error} /> : null}

                {/* 第一场比赛之前，先告诉他这三步是什么关系。之后再出现就是噪音。 */}
                {profile && !profile.matches ? (
                  <FirstRun
                    linked={Boolean(profile.linked)}
                    matches={profile.matches}
                    desktop={desktop}
                    busy={busy}
                    onStart={startScoring}
                  />
                ) : null}

                {/* 第一场之前由 FirstRun 说明"五场定级"，这里不再重复一遍 0/5。 */}
                {profile && !profile.placementDone && profile.matches > 0 ? (
                  <div className="arena-placement">
                    <div className="arena-placement-head">
                      <span className="arena-placement-title">{t('arena.placementTitle')}</span>
                      <span className="mono arena-placement-count">
                        {profile.placementCount} / {placementTotal}
                      </span>
                    </div>
                    <div className="arena-bar">
                      <span style={{ width: `${Math.min(100, (profile.placementCount / placementTotal) * 100)}%` }} />
                    </div>
                    <p className="arena-note">
                      {t('arena.placementNote', {
                        total: placementTotal,
                        max: cfg.data?.placementMax ?? 1500
                      })}
                    </p>
                  </div>
                ) : null}

                {profile?.placementDone ? (
                  <div className="arena-score">
                    <div className="arena-score-main">
                      <span className="arena-elo mono" style={{ color: profile.tier?.color }}>
                        {profile.elo}
                      </span>
                      <span className="arena-tier" style={{ background: profile.tier?.color, color: '#0b0d10' }}>
                        {profile.tier?.name}
                      </span>
                    </div>
                    <div className="arena-score-sub mono">
                      {t('arena.peak', { peak: profile.peakElo, rank: profile.rank ?? '—' })}
                      {profile.tier?.nextName
                        ? t('arena.toNext', { toNext: profile.tier.toNext, next: profile.tier.nextName })
                        : ''}
                    </div>
                  </div>
                ) : null}

                <button
                  type="button"
                  className="btn btn-primary btn-lg arena-start"
                  onClick={startScoring}
                  disabled={busy || !desktop}
                >
                  {busy ? <RefreshCw size={17} className="spin" /> : <Play size={17} />}
                  {busy ? t('arena.reading') : t('arena.startScoring')}
                </button>

                <p className="arena-hint">{t('arena.syncHint')}</p>

                {/*
                  赛季这一行是"持续记录"最直接的回报：官方赛季结束成绩就没了，
                  这里能告诉你这一季你处在什么位置、还剩几天。
                */}
                {season ? (
                  <div className="arena-season">
                    <Link to={`/seasons/${season.id}`} className="arena-season-name">
                      {season.name}
                    </Link>
                    <span className="mono arena-season-days">
                      {season.overdue
                        ? t('arena.seasonOverdue')
                        : days !== null
                          ? t('arena.seasonDays', { n: days })
                          : '—'}
                    </span>
                    <span className="mono arena-season-line">
                      {you
                        ? t('arena.seasonYou', {
                            rank: you.rank,
                            n: you.seasonMatches,
                            delta: `${you.seasonGain > 0 ? '+' : ''}${you.seasonGain}`
                          })
                        : t('arena.seasonNone')}
                    </span>
                  </div>
                ) : null}

                {readError ? (
                  <div className="arena-alert">
                    <AlertTriangle size={14} />
                    <span>{readError}</span>
                  </div>
                ) : null}

                {result ? (
                  <div className="arena-result">
                    <div className="arena-result-head mono">
                      {t('arena.runLine', { result: t(`arena.res.${result.result}`, {}) })}
                      {typeof result.trophyDelta === 'number' && result.trophyDelta !== 0
                        ? t('arena.runTrophies', {
                            delta: `${result.trophyDelta > 0 ? '+' : ''}${result.trophyDelta}`
                          })
                        : ''}
                    </div>

                    {result.settled.map((s) => (
                      <div key={s.id} className="arena-settled">
                        <span className={`arena-wl ${s.won ? 'is-win' : 'is-loss'}`}>{s.won ? 'W' : 'L'}</span>
                        <span className="mono">{t('arena.kills', { n: s.kills })}</span>
                        <span className="mono">{t('arena.score', { n: s.score })}</span>
                        {s.placement ? (
                          <span className="arena-settled-place">
                            {t('arena.placedTo', { rating: s.placement.rating })}
                          </span>
                        ) : s.isPlacement ? (
                          <span className="arena-settled-place">{t('arena.placementMatch')}</span>
                        ) : (
                          <>
                            <span className="mono arena-settled-elo">
                              {s.eloBefore} → {s.eloAfter}
                            </span>
                            <Delta value={s.eloDelta} />
                          </>
                        )}
                        {s.coins ? (
                          <span className="mono arena-coins">{t('arena.coinsGain', { n: s.coins })}</span>
                        ) : null}
                      </div>
                    ))}

                    {result.settled.map((s) =>
                      s.breakdown ? (
                        <div key={`b${s.id}`} className="arena-breakdown mono">
                          {t('arena.breakdown', {
                            base: s.breakdown.base,
                            kill: s.breakdown.killTerm,
                            score: s.breakdown.scoreTerm
                          })}
                          {s.breakdown.clamped ? t('arena.breakdownClamp') : ''}
                        </div>
                      ) : null
                    )}
                  </div>
                ) : null}
              </article>

              <aside className="panel arena-side">
                <div className="panel-head">
                  <span className="panel-label">{t('arena.linkedAccount')}</span>
                  <Target size={16} />
                </div>
                {profile?.linked ? (
                  <div className="arena-bind">
                    <div className="arena-bind-name">{profile.playerName || t('arena.unknownName')}</div>
                    <div className="mono arena-bind-uid">{t('arena.gameId', { uid: profile.gameUid })}</div>
                    <p className="arena-note">{t('arena.linkNote')}</p>
                  </div>
                ) : (
                  <p className="arena-note">{t('arena.unlinkedNote')}</p>
                )}

                <div className="arena-coin-box">
                  <Coins size={15} />
                  <span className="mono">{profile?.coins ?? 0}</span>
                  <small>{t('arena.ponyCoins')}</small>
                </div>
                <p className="arena-note">{t('arena.coinNote')}</p>
              </aside>
            </div>
          ) : null}
        </div>
      </section>

      {user && profile?.matches ? (
        <section className="section section-tight">
          <div className="wrap">
            <div className="stat-row">
              <StatCard label={t('arena.statMatches')} value={profile.matches} />
              <StatCard
                label={t('arena.statWinRate')}
                value={`${profile.winRate}%`}
                sub={`${profile.wins}W ${profile.losses}L`}
              />
              <StatCard label={t('arena.statAvgKills')} value={profile.avgKills} />
              <StatCard
                label={t('arena.statStreak')}
                value={
                  <span className="arena-streak">
                    <Flame size={15} /> {profile.streak}
                  </span>
                }
                sub={t('arena.statBest', { n: profile.bestStreak })}
              />
            </div>
          </div>
        </section>
      ) : null}

      {user && me.data?.history && me.data.history.length > 1 ? (
        <section className="section section-tight">
          <div className="wrap">
            <article className="panel">
              <div className="panel-head">
                <span className="panel-label">{t('arena.ratingCurve')}</span>
              </div>
              <EloChart points={me.data.history} color={profile?.tier?.color ?? '#f2c14a'} />
            </article>
          </div>
        </section>
      ) : null}

      {user ? (
        <section className="section section-tight">
          <div className="wrap">
            <article className="panel">
              <div className="panel-head">
                <span className="panel-label">{t('arena.recentTitle')}</span>
                <Link className="panel-link" to="/ladder">
                  {t('arena.viewLadder')}
                </Link>
              </div>
              {me.data?.matches?.length ? (
                <div className="arena-table">
                  <div className="arena-row arena-row-head mono">
                    <span>{t('arena.colTime')}</span>
                    <span>{t('arena.colResult')}</span>
                    <span>{t('arena.colKills')}</span>
                    <span>{t('arena.colScore')}</span>
                    <span>{t('arena.colChange')}</span>
                    <span>{t('arena.colCoins')}</span>
                  </div>
                  {me.data.matches.map((m) => (
                    <div key={m.id} className="arena-row">
                      <span className="mono">{fmtTime(m.playedAt)}</span>
                      <span className={`arena-wl ${m.won ? 'is-win' : 'is-loss'}`}>{m.won ? 'W' : 'L'}</span>
                      <span className="mono">{m.kills}</span>
                      <span className="mono">{m.score}</span>
                      {m.flag === 'pending-trophy' ? (
                        <span className="arena-tag-hold" title={t('arena.heldTip')}>
                          {t('arena.held')}
                        </span>
                      ) : m.flag === 'ambiguous' ? (
                        <span className="arena-tag-hold" title={t('arena.reviewTip')}>
                          {t('arena.review')}
                        </span>
                      ) : m.flag === 'not-tournament' ? (
                        <span className="arena-tag-hold" title={t('arena.reviewTip')}>
                          {t('arena.review')}
                        </span>
                      ) : m.isPlacement && !m.eloAfter ? (
                        <span className="arena-tag-place">{t('arena.placementMatch')}</span>
                      ) : (
                        <span className="mono">
                          {m.eloAfter ?? '—'} <Delta value={m.eloDelta} />
                        </span>
                      )}
                      <span className="mono">{m.coins ? `+${m.coins}` : '—'}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState title={t('arena.emptyTitle')} text={t('arena.emptyText')} art="/empty/empty-arena.webp" />
              )}
            </article>
          </div>
        </section>
      ) : null}

      <section className="section section-tight">
        <div className="wrap">
          <article className="panel arena-rules">
            <div className="panel-head">
              <span className="panel-label">{t('arena.rulesTitle')}</span>
              <ShieldCheck size={16} />
            </div>
            <ul className="arena-rule-list">
              <li>
                <strong>{t('arena.rule1Title')}</strong> {t('arena.rule1')}
              </li>
              <li>{t('arena.rule2')}</li>
              <li>{t('arena.rule3')}</li>
              <li>{t('arena.rule4')}</li>
              <li>{t('arena.rule5')}</li>
              <li>{t('arena.rule6')}</li>
            </ul>
            <div className="arena-detect mono">
              {t('arena.detect', {
                mode:
                  cfg.data?.detectMode === 'mode-id' ? t('arena.detectModeId') : t('arena.detectTrophy')
              })}
            </div>
          </article>
        </div>
      </section>
    </>
  );
}
