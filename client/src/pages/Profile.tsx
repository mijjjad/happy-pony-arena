import { useState } from 'react';
import type { CSSProperties } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Settings } from 'lucide-react';
import { api, useApi } from '../api';
import type {
  CareerPoint,
  CareerTotals,
  PlayerSeasonRow,
  ProfileResponse,
  TourneyHistoryPoint,
  TourneyMatch,
  TourneyProfile
} from '../api';
import { useAuth } from '../auth';
import { formatDate, pct, streakLabel } from '../format';
import { EloChart } from '../components/EloChart';
import { BadgeWall } from '../components/BadgeWall';
import { ShareCardButton } from '../components/ShareCard';
import { CareerChart } from '../components/CareerChart';
import { ErrorState, Modal, Skeleton, useToast } from '../components/UI';
import { TierBar, VoxelAvatar, VoxelBadge } from '../components/Voxel';
import {
  EMPTY_WORN,
  backgroundStyle,
  frameClass,
  glowClass,
  cosmeticArt,
  useWornCosmetics
} from '../components/Cosmetics';
import { Art } from '../components/Art';
import { useLang } from '../i18n';

const TABS = [
  { key: 'overview', labelKey: 'profile.tabOverview' },
  { key: 'matches', labelKey: 'profile.tabMatches' },
  { key: 'career', labelKey: 'profile.tabCareer' }
] as const;

type TabKey = (typeof TABS)[number]['key'];

type TourneyPlayerResponse = {
  player: { id: number; username: string; country: string | null; bio: string | null; createdAt: string };
  profile: TourneyProfile;
  matches: TourneyMatch[];
  history: TourneyHistoryPoint[];
  career?: CareerPoint[];
  careerTotals?: CareerTotals;
  /** 结算过的赛季成绩。没有赛季数据时是空数组，不是 undefined。 */
  seasons?: PlayerSeasonRow[];
};

export function Profile() {
  const { username = '' } = useParams();
  const { user, refresh } = useAuth();
  const { t } = useLang();
  const toast = useToast();
  // 基础信息（国家、简介、加入时间）仍从通用档案接口取，战绩一律来自锦标赛。
  const { data, error, loading, reload } = useApi<ProfileResponse>(
    username ? `/api/players/${encodeURIComponent(username)}` : null
  );
  const tourney = useApi<TourneyPlayerResponse>(
    username ? `/api/tourney/player/${encodeURIComponent(username)}` : null
  );
  const [tab, setTab] = useState<TabKey>('overview');
  // 装饰是纯展示：读取失败就当没戴，绝不影响资料页其它内容。
  const worn = useWornCosmetics(username) || EMPTY_WORN;
  const [editing, setEditing] = useState(false);
  const [country, setCountry] = useState('');
  const [bio, setBio] = useState('');
  const [saving, setSaving] = useState(false);
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [newPw2, setNewPw2] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);

  const changePassword = async () => {
    setPwError(null);
    if (newPw.length < 8) return setPwError(t('profile.errPwShort'));
    if (newPw !== newPw2) return setPwError(t('profile.errPwMismatch'));
    setPwBusy(true);
    try {
      await api.post('/api/auth/change-password', { currentPassword: curPw, newPassword: newPw });
      setCurPw('');
      setNewPw('');
      setNewPw2('');
      toast(t('profile.pwUpdated'));
    } catch (err) {
      setPwError((err as Error).message);
    } finally {
      setPwBusy(false);
    }
  };

  const isSelf = Boolean(user && data && user.username.toLowerCase() === data.player.username.toLowerCase());

  const openEditor = () => {
    if (!data) return;
    setCountry(data.player.country || '');
    setBio(data.player.bio || '');
    setEditing(true);
  };

  const saveProfile = async () => {
    setSaving(true);
    try {
      await api.patch('/api/auth/me', { country, bio });
      await refresh();
      reload();
      setEditing(false);
      toast(t('profile.saved'));
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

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
          <ErrorState message={error || t('profile.notFound')} />
        </div>
      </section>
    );
  }

  const { player } = data;
  const tp = tourney.data?.profile;
  const tMatches = tourney.data?.matches || [];
  const history = tourney.data?.history || [];
  const career = tourney.data?.career || [];
  const careerTotals = tourney.data?.careerTotals;
  const ranked = Boolean(tp?.placementDone);
  const tier = tp?.tier ?? {
    key: 'unranked', name: t('common.unranked'), min: 0, max: null, color: '#98a1b0',
    progress: 0, toNext: 0, nextName: null
  };
  const frameArt = cosmeticArt(worn.avatar_frame?.key);
  const elo = ranked ? tp!.elo : null;
  const shownElo = ranked ? tp!.elo : 0;

  return (
    <>
      <section
        className={`profile-hero ${worn.background ? 'has-cosmetic-bg' : 'has-default-bg'}`}
        style={
          {
            '--tier-color': tier.color,
            ...(backgroundStyle(worn) ?? {
              backgroundImage: 'url(/brand/profile-default.webp)',
              backgroundSize: 'cover',
              backgroundPosition: 'center'
            })
          } as CSSProperties
        }
      >
        <div className="wrap">
          <div className="profile-hero-inner">
            <div className="profile-avatar-block">
              <span className={`avatar-frame ${frameClass(worn)} ${frameArt ? 'has-art' : ''}`}>
                <VoxelAvatar username={player.username} size={104} />
                {frameArt ? <Art className="avatar-frame-art" src={frameArt} aria-hidden="true" /> : null}
              </span>
              <span className="profile-avatar-tier mono" style={{ color: tier.color }}>
                {tier.name}
              </span>
            </div>

            <div className="profile-id">
              <div className="eyebrow">{t('profile.eyebrow')}</div>
              <h1 className={`profile-name ${glowClass(worn)}`}>
                {player.username}
                {player.role === 'admin' ? <span className="profile-admin-tag">{t('profile.admin')}</span> : null}
                {worn.title ? <span className="profile-title-chip">{worn.title.name}</span> : null}
              </h1>
              <div className="profile-sub mono">
                <span>{player.country || t('profile.global')}</span>
                <span>{t('profile.joined', { date: formatDate(player.createdAt) })}</span>
                {player.isDemo ? <span className="profile-demo">{t('profile.demo')}</span> : null}
              </div>
              {player.bio ? <p className="profile-bio">{player.bio}</p> : null}
              <div className="profile-actions">
                <ShareCardButton username={player.username} />
                {isSelf ? (
                  <button type="button" className="btn btn-sm btn-ghost profile-edit" onClick={openEditor}>
                    <Settings size={14} /> {t('profile.edit')}
                  </button>
                ) : null}
              </div>
            </div>

            <div className="profile-tier-block">
              <VoxelBadge tier={tier} size={74} animated />
              <span className="profile-rank mono">
                {tp?.rank ? `#${tp.rank}` : '—'} <em>/ Official Tournaments</em>
              </span>
            </div>

            <div className="profile-elo-block">
              {ranked ? (
                <>
                  <span className="profile-elo mono">{elo}</span>
                  <span className="meta-label">{t('profile.currentElo')}</span>
                  <span className="profile-peak mono">{t('profile.peak', { n: tp!.peakElo })}</span>
                </>
              ) : (
                <>
                  <span className="profile-elo mono is-unranked">—</span>
                  <span className="meta-label">
                    {t('profile.unranked', {
                      done: tp?.placementCount ?? 0,
                      total: tp?.placementTotal ?? 5
                    })}
                  </span>
                  <span className="profile-peak mono">{t('profile.finishPlacement')}</span>
                </>
              )}
              <TierBar tier={tier} />
            </div>
          </div>

          <div className="profile-strip">
            <div className="profile-strip-item">
              <span className="mono">{tp?.wins ?? 0} – {tp?.losses ?? 0}</span>
              <span className="meta-label">{t('profile.record')}</span>
            </div>
            <div className="profile-strip-item">
              <span className="mono">{pct(tp?.winRate ?? 0)}</span>
              <span className="meta-label">{t('profile.winRate')}</span>
            </div>
            <div className="profile-strip-item">
              <span className="mono">{tp?.matches ?? 0}</span>
              <span className="meta-label">{t('profile.matches')}</span>
            </div>
            <div className="profile-strip-item">
              <span className={`mono ${(tp?.streak ?? 0) > 0 ? 'streak-win' : (tp?.streak ?? 0) < 0 ? 'streak-loss' : ''}`}>
                {streakLabel(tp?.streak ?? 0)}
              </span>
              <span className="meta-label">{t('profile.currentStreak')}</span>
            </div>
            <div className="profile-strip-item">
              <span className="mono">{tp?.bestStreak ?? 0}</span>
              <span className="meta-label">{t('profile.bestStreak')}</span>
            </div>
            <div className="profile-strip-item">
              <span className="mono">{tp?.coins ?? 0}</span>
              <span className="meta-label">{t('profile.coins')}</span>
            </div>
          </div>
        </div>
      </section>

      {!ranked && tp && tp.placementCount < tp.placementTotal ? (
        <div className="wrap">
          <div className="placement-banner">
            <span className="placement-count mono">{tp.placementTotal - tp.placementCount}</span>
            <div>
              <span className="placement-title">{t('profile.placementTitle')}</span>
              <p>{t('profile.placementText')}</p>
            </div>
          </div>
        </div>
      ) : null}

      <section className="section section-tight">
        <div className="wrap">
          <div className="tabs" role="tablist">
            {TABS.map((item) => (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={tab === item.key}
                className={`tab ${tab === item.key ? 'is-active' : ''}`}
                onClick={() => setTab(item.key)}
              >
                {t(item.labelKey)}
              </button>
            ))}
          </div>

          {tab === 'overview' ? (
            <div className="overview-grid">
              <div className="chart-card">
                <div className="chart-head">
                  <div>
                    <span className="panel-label">{t('profile.ratingCurve')}</span>
                    <span className="chart-head-sub mono">
                      {t('profile.ratedMatches', { n: history.length, season: 'Official Tournaments' })}
                    </span>
                  </div>
                  <div className="chart-head-value mono" style={{ color: tier.color }}>
                    {ranked ? elo : '—'}
                  </div>
                </div>
                <EloChart points={history} color={tier.color} />
              </div>

              <div className="side-stats">
                <div className="side-stat">
                  <span className="side-stat-label">{t('profile.totalKills')}</span>
                  <span className="side-stat-value mono">{tp?.totalKills ?? 0}</span>
                  <span className="side-stat-sub mono">
                    {tp && tp.matches > 0 ? `${(tp.totalKills / tp.matches).toFixed(1)} ${t('profile.perMatchShort')}` : '—'}
                  </span>
                </div>
                <div className="side-stat">
                  <span className="side-stat-label">{t('profile.avgKills')}</span>
                  <span className="side-stat-value mono">{tp && tp.matches > 0 ? tp.avgKills.toFixed(1) : '—'}</span>
                  <span className="side-stat-sub">{t('profile.perMatch')}</span>
                </div>
                <div className="side-stat">
                  <span className="side-stat-label">{t('profile.winRate')}</span>
                  <span className="side-stat-value mono">{pct(tp?.winRate ?? 0)}</span>
                  <span className="side-stat-sub mono">{tp?.wins ?? 0} – {tp?.losses ?? 0}</span>
                </div>
                <div className="side-stat">
                  <span className="side-stat-label">{t('profile.bestStreak')}</span>
                  <span className="side-stat-value mono">{tp?.bestStreak ?? 0}</span>
                  <span className="side-stat-sub">{t('profile.winsInRow')}</span>
                </div>
                <div className="season-snapshot">
                  <span className="panel-label">{t('profile.snapshot')}</span>
                  <div className="season-snapshot-row">
                    <span>Official Tournaments</span>
                    <span className="mono">{tp?.rank ? `#${tp.rank}` : '—'}</span>
                  </div>
                  <div className="season-snapshot-row">
                    <span className="meta-label">{t('profile.seasonElo')}</span>
                    <span className="mono">{ranked ? elo : '—'}</span>
                  </div>
                  <div className="season-snapshot-row">
                    <span className="meta-label">{t('profile.placementsLeft')}</span>
                    <span className="mono">{tp && !tp.placementDone ? Math.max(0, tp.placementTotal - tp.placementCount) : 0}</span>
                  </div>
                  {ranked ? (
                    <Link to="/ladder" className="text-link">
                      {t('profile.standings')} →
                    </Link>
                  ) : null}
                </div>

                {/*
                  赛季会结束，这里的记录不会。板上钉钉的数字来自结算那一刻，
                  谁后来打到多高都改不了这一行。
                */}
                {tourney.data?.seasons?.length ? (
                  <div className="season-record">
                    <span className="panel-label">{t('profile.seasonRecord')}</span>
                    <ul className="season-record-list">
                      {tourney.data.seasons.map((row) => (
                        <li key={row.seasonId}>
                          <Link to={`/seasons/${row.seasonId}`} className="season-record-name">
                            {row.name}
                          </Link>
                          <span className="mono season-record-rank">
                            {row.rank === 1 ? '#1' : `#${row.rank}`}
                          </span>
                          <span className="mono season-record-elo">{row.elo}</span>
                          <span className="mono season-record-meta">
                            {row.matches} {t('profile.seasonGames')}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          {/* 徽章墙跟着 overview 走：它回答的是「这个人取得过什么」，
              和 ELO / 击杀 / 胜率是同一层的问题。 */}
          {tab === 'overview' && data.badges?.length ? <BadgeWall badges={data.badges} /> : null}

          {tab === 'career' ? (
            !ranked ? (
              <div className="career-empty">
                <span className="panel-label">{t('career.title')}</span>
                <p>{t('career.unranked')}</p>
              </div>
            ) : career.length === 0 ? (
              <div className="career-empty">
                <span className="panel-label">{t('career.title')}</span>
                <p>{t('career.noData')}</p>
              </div>
            ) : (
              <div className="career-wrap">
                <div className="chart-card">
                  <div className="chart-head">
                    <div>
                      <span className="panel-label">{t('career.title')}</span>
                      <span className="chart-head-sub">{t('career.subtitle')}</span>
                    </div>
                  </div>
                  <CareerChart points={career} color={tier.color} />
                </div>

                <div className="career-side">
                  {(() => {
                    const last = career[career.length - 1];
                    const prev = career.length > 1 ? career[career.length - 2] : null;
                    const eloDelta = last.eloDelta;
                    const rankDelta = last.rankDelta;
                    return (
                      <div className="side-stat career-now">
                        <span className="side-stat-label">{last.period}</span>
                        <span className="side-stat-value mono" style={{ color: tier.color }}>{last.elo}</span>
                        {eloDelta === null ? (
                          <span className="side-stat-sub">{t('career.firstMonth')}</span>
                        ) : (
                          <span className={`career-delta mono ${eloDelta > 0 ? 'is-up' : eloDelta < 0 ? 'is-down' : ''}`}>
                            {eloDelta > 0 ? '+' : ''}{eloDelta} {t('career.vsLast')}
                          </span>
                        )}
                        {prev && last.rank ? (
                          <span className="career-rank-move mono">
                            {t('career.rankNow', { rank: last.rank })}
                            {rankDelta !== null && rankDelta !== 0 ? (
                              <>
                                {' '}
                                <span className={rankDelta > 0 ? 'is-up' : 'is-down'}>
                                  {rankDelta > 0 ? `↑${rankDelta}` : `↓${Math.abs(rankDelta)}`}
                                </span>
                              </>
                            ) : null}
                          </span>
                        ) : null}
                      </div>
                    );
                  })()}

                  {(() => {
                    const best = career.reduce((a, b) => (b.elo > a.elo ? b : a), career[0]);
                    const worst = career.reduce((a, b) => (b.elo < a.elo ? b : a), career[0]);
                    const span = career[career.length - 1].elo - career[0].elo;
                    return (
                      <>
                        <div className="side-stat">
                          <span className="side-stat-label">{t('career.best')}</span>
                          <span className="side-stat-value mono">{best.elo}</span>
                          <span className="side-stat-sub mono">{best.period}</span>
                        </div>

                        <div className="side-stat">
                          <span className="side-stat-label">{t('career.worst')}</span>
                          <span className="side-stat-value mono">{worst.elo}</span>
                          <span className="side-stat-sub mono">{worst.period}</span>
                        </div>

                        {/* Overall span gets its own line. Attaching it to "best month"
                            made it read as if the best month had dropped by that much. */}
                        {career.length > 1 ? (
                          <div className="career-span">
                            <span className="mono">
                              {t('career.months', { n: career.length })}
                            </span>
                            <span className={`mono ${span > 0 ? 'is-up' : span < 0 ? 'is-down' : 'is-flat'}`}>
                              {span > 0 ? '+' : ''}{span} {t('career.overSpan')}
                            </span>
                          </div>
                        ) : null}
                      </>
                    );
                  })()}

                  <div className="career-months">
                    {[...career].reverse().map((point) => (
                      <div key={point.period} className="career-month-row">
                        <span className="mono">{point.period}</span>
                        <span className="mono" style={{ color: tier.color }}>{point.elo}</span>
                        <span className={`mono ${(point.eloDelta ?? 0) > 0 ? 'is-up' : (point.eloDelta ?? 0) < 0 ? 'is-down' : 'is-flat'}`}>
                          {point.eloDelta === null ? '—' : `${point.eloDelta > 0 ? '+' : ''}${point.eloDelta}`}
                        </span>
                        <span className="mono career-month-rank">{point.rank ? `#${point.rank}` : '—'}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )
          ) : null}

          {tab === 'matches' ? (
            tMatches.length ? (
              <div className="table-wrap">
                <table className="ladder-table">
                  <thead>
                    <tr>
                      <th className="num">{t('profile.colDate')}</th>
                      <th>{t('profile.colResult')}</th>
                      <th className="num">{t('profile.colKills')}</th>
                      <th className="num">{t('profile.colScore')}</th>
                      <th className="num">{t('profile.colDelta')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tMatches.map((m) => (
                      <tr key={m.id}>
                        <td className="num mono">{formatDate(m.playedAt)}</td>
                        <td>
                          <span className={`result-tag ${m.won ? 'result-win' : 'result-loss'}`}>
                            {m.won ? 'WIN' : 'LOSS'}
                          </span>
                          {m.isPlacement ? <span className="arena-tag arena-tag-hold">{t('profile.tagPlacement')}</span> : null}
                          {m.flag === 'review' ? <span className="arena-tag">{t('profile.tagReview')}</span> : null}
                        </td>
                        <td className="num mono">{m.kills}</td>
                        <td className="num mono">{m.score}</td>
                        <td className="num mono">
                          {m.isPlacement || m.eloDelta === null ? '—' : `${m.eloDelta > 0 ? '+' : ''}${m.eloDelta}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty-block">
                <strong>{t('profile.noMatches')}</strong>
                <span>{t('profile.noMatchesText')}</span>
              </div>
            )
          ) : null}
        </div>
      </section>

      <Modal open={editing} title={t('profile.editTitle')} onClose={() => setEditing(false)}>
        <div className="form-stack">
          <label className="field">
            <span>{t('profile.countryCode')}</span>
            <input
              className="input"
              value={country}
              maxLength={2}
              onChange={(event) => setCountry(event.target.value.toUpperCase())}
              placeholder="US"
            />
          </label>
          <label className="field">
            <span>{t('profile.bio')}</span>
            <textarea
              className="textarea"
              value={bio}
              maxLength={160}
              rows={4}
              onChange={(event) => setBio(event.target.value)}
              placeholder={t('profile.bioPlaceholder')}
            />
            <span className="field-hint mono">{bio.length}/160</span>
          </label>
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>
              {t('profile.cancel')}
            </button>
            <button type="button" className="btn btn-primary" onClick={saveProfile} disabled={saving}>
              {saving ? t('profile.saving') : t('profile.save')}
            </button>
          </div>

          <div className="pw-section">
            <div className="pw-section-title">{t('profile.pwSection')}</div>
            <label className="field">
              <span>{t('profile.curPw')}</span>
              <input
                className="input"
                type="password"
                value={curPw}
                autoComplete="current-password"
                onChange={(event) => setCurPw(event.target.value)}
              />
            </label>
            <label className="field">
              <span>{t('profile.newPw')}</span>
              <input
                className="input"
                type="password"
                value={newPw}
                autoComplete="new-password"
                onChange={(event) => setNewPw(event.target.value)}
              />
              <span className="field-hint mono">{t('profile.pwHint')}</span>
            </label>
            <label className="field">
              <span>{t('profile.repeatPw')}</span>
              <input
                className="input"
                type="password"
                value={newPw2}
                autoComplete="new-password"
                onChange={(event) => setNewPw2(event.target.value)}
              />
            </label>
            {pwError ? <div className="form-error">{pwError}</div> : null}
            <button
              type="button"
              className="btn btn-ghost"
              onClick={changePassword}
              disabled={pwBusy || !curPw || !newPw || !newPw2}
            >
              {pwBusy ? t('profile.updating') : t('profile.updatePw')}
            </button>
            <p className="pw-note">{t('profile.pwNote')}</p>
          </div>
        </div>
      </Modal>
    </>
  );
}
