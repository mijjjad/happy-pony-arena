import { Link } from 'react-router-dom';
import type { CSSProperties } from 'react';
import { ArrowUpRight, Download } from 'lucide-react';
import { useApi } from '../api';
import type { TourneyConfig, TourneyOverview } from '../api';
import { signed } from '../format';
import { Reveal, SectionHead } from '../components/UI';
import { VoxelAvatar, VoxelBadge } from '../components/Voxel';
import { Art } from '../components/Art';
import { useLang } from '../i18n';

export function Landing() {
  const { t } = useLang();
  const { data, loading } = useApi<TourneyOverview>('/api/tourney/overview');
  const { data: config } = useApi<TourneyConfig>('/api/tourney/config');

  const stats = data?.stats;
  const top = data?.top || [];
  const feed = data?.feed || [];
  const tiers = config?.tiers || [];
  const placementMax = config?.placementMax ?? 1500;

  return (
    <>
      <section className="hero landing-hero">
        <div className="wrap hero-grid">
          <div className="hero-copy">
            <div className="eyebrow">
              <span className="eyebrow-pulse" />
              {t('landing.eyebrow')}
            </div>
            <p className="hero-disclaimer">{t('landing.disclaimer')}</p>

            <h1 className="hero-title">
              {t('landing.titleA')} <span className="sun">{t('landing.titleB')}</span>
              <br />
              {t('landing.titleC')} <span className="coral">{t('landing.titleD')}</span>
            </h1>

            <p className="lede">
              {t('landing.ledeBefore')}
              <strong>{t('landing.ledeStrong')}</strong>
              {t('landing.ledeAfter')}
            </p>

            <div className="hero-actions">
              <Link to="/register" className="btn btn-primary btn-lg">
                {t('landing.cta')} <ArrowUpRight size={16} />
              </Link>
              <Link to="/ladder" className="btn btn-ghost btn-lg">
                {t('landing.ctaLadder')}
              </Link>
            </div>

            <div className="hero-meta">
              <div>
                <span className="meta-value mono">{stats?.players ?? '—'}</span>
                <span className="meta-label">{t('landing.statPlayers')}</span>
              </div>
              <div>
                <span className="meta-value mono">{stats?.ratedPlayers ?? '—'}</span>
                <span className="meta-label">{t('landing.statRated')}</span>
              </div>
              <div>
                <span className="meta-value mono">{stats?.scoredMatches ?? '—'}</span>
                <span className="meta-label">{t('landing.statMatches')}</span>
              </div>
              <div>
                <span className="meta-value mono">{stats?.coinsAwarded ?? '—'}</span>
                <span className="meta-label">{t('landing.statCoins')}</span>
              </div>
            </div>
          </div>

          <aside className="hero-panel">
            <div className="panel-head">
              <span className="panel-label">{t('landing.topHerd')}</span>
              <span className="mono panel-season">{t('landing.liveLadder')}</span>
            </div>

            {loading ? (
              <div className="board-skeleton">
                <span className="skeleton" style={{ height: 62 }} />
                <span className="skeleton" style={{ height: 44 }} />
                <span className="skeleton" style={{ height: 44 }} />
              </div>
            ) : top.length ? (
              <div className="board">
                {top.map((row, index) => (
                  <Link
                    key={row.id}
                    to={`/players/${row.username}`}
                    className={`board-row ${index === 0 ? 'board-row-first' : ''}`}
                  >
                    <span className="board-rank mono">{String(row.rank).padStart(2, '0')}</span>
                    <VoxelAvatar username={row.username} size={index === 0 ? 46 : 32} />
                    <span className="board-id">
                      <span className="board-name">{row.username}</span>
                      <span className="mono board-tier">{row.tier.name}</span>
                    </span>
                    <span className="board-elo mono">{row.elo}</span>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="board-empty">{t('landing.boardEmpty')}</div>
            )}

            <div className="panel-foot">
              <Link to="/ladder" className="panel-link">
                {t('landing.fullLadder')} <ArrowUpRight size={13} />
              </Link>
            </div>
          </aside>
        </div>
      </section>

      <div className="checker-strip" aria-hidden="true" />

      <div className="ticker">
        <div className="ticker-label mono">{t('landing.tickerLabel')}</div>
        <div className="ticker-viewport">
          <div className="ticker-track">
            {feed.length === 0 ? <span className="ticker-item mono">{t('landing.tickerEmpty')}</span> : null}
            {feed.length ? (
              [...feed, ...feed].map((row, index) => (
                <span className="ticker-item mono" key={`${row.id}-${index}`}>
                  <span className="ticker-score">
                    {row.username} · {row.won ? t('common.win') : t('common.loss')} · {row.kills}K · {row.score}
                  </span>
                  <span className="ticker-delta">
                    {row.isPlacement ? t('profile.tagPlacement') : row.eloDelta === null ? '—' : `${signed(row.eloDelta)} ELO`}
                  </span>
                  <span className="ticker-dot" />
                </span>
              ))
            ) : (
              <span className="ticker-item mono"> </span>
            )}
          </div>
        </div>
      </div>

      <section className="section">
        <div className="wrap">
          <SectionHead
            kicker={t('landing.howKicker')}
            title={
              <>
                {t('landing.howTitleA')}
                <br />
                {t('landing.howTitleB')}
              </>
            }
            aside={<p className="section-aside-copy">{t('landing.howAside')}</p>}
          />

          <div className="record-grid">
            <Reveal className="record-card">
              <Art className="record-icon" src="/steps/step-trophy.webp" aria-hidden="true" />
              <span className="mono record-step">01</span>
              <span className="panel-label">{t('landing.step1Title')}</span>
              <p className="body-copy">{t('landing.step1Text')}</p>
            </Reveal>
            <Reveal delay={80} className="record-card">
              <Art className="record-icon" src="/steps/step-client.webp" aria-hidden="true" />
              <span className="mono record-step">02</span>
              <span className="panel-label">{t('landing.step2Title')}</span>
              <p className="body-copy">{t('landing.step2Text')}</p>
            </Reveal>
            <Reveal delay={160} className="record-card">
              <Art className="record-icon" src="/steps/step-rating.webp" aria-hidden="true" />
              <span className="mono record-step">03</span>
              <span className="panel-label">{t('landing.step3Title')}</span>
              <p className="body-copy">{t('landing.step3Text')}</p>
            </Reveal>
          </div>
        </div>
      </section>

      <section className="section section-ladder">
        <div className="wrap">
          <SectionHead
            kicker={t('landing.ladderKicker')}
            title={t('landing.ladderTitle')}
            aside={<p className="section-aside-copy">{t('landing.ladderAside', { max: placementMax })}</p>}
          />

          <div className="tier-strip">
            {tiers.map((tier, index) => (
              <div
                className="tier-step"
                key={tier.key}
                style={{ '--tier-color': tier.color, '--step': index } as CSSProperties}
              >
                <div className="tier-step-badge">
                  <VoxelBadge tier={tier} size={38} animated />
                </div>
                <div className="tier-step-name">{tier.name}</div>
                <div className="tier-step-range mono">
                  {tier.min}
                  {tier.max === null ? '+' : `–${tier.max}`}
                </div>
                <div className="tier-step-line" />
              </div>
            ))}
          </div>

          <div className="ladder-notes">
            <div className="formula-block">
              <span className="formula-label mono">{t('landing.formulaLabel')}</span>
              <span className="formula mono">Δ = base + w × (kills − killTarget) + 0.10 × (score − scoreTarget) / 100</span>
            </div>
            <div className="ladder-note">
              <span className="ladder-note-title">{t('landing.formulaLabel')}</span>
              <p>{t('landing.formulaNote')}</p>
            </div>
            <Link to="/rules" className="text-link">
              {t('landing.rulesLink')} <ArrowUpRight size={14} />
            </Link>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <SectionHead
            kicker={t('landing.whyKicker')}
            title={
              <>
                {t('landing.whyTitleA')}
                <br />
                {t('landing.whyTitleB')}
              </>
            }
            aside={<p className="section-aside-copy">{t('landing.why3Text')}</p>}
          />

          <div className="record-grid">
            <Reveal className="record-card">
              <span className="panel-label">{t('landing.why1Title')}</span>
              <p className="body-copy">{t('landing.why1Text')}</p>
            </Reveal>
            <Reveal delay={80} className="record-card">
              <span className="panel-label">{t('landing.why2Title')}</span>
              <p className="body-copy">{t('landing.why2Text')}</p>
            </Reveal>
            <Reveal delay={160} className="record-card">
              <span className="panel-label">{t('landing.why3Title')}</span>
              <p className="body-copy">{t('landing.why3Text')}</p>
            </Reveal>
            <Reveal delay={240} className="record-card record-card-accent">
              <span className="panel-label">{t('landing.whyKicker')}</span>
              <p className="body-copy">
                {t('landing.finalText')}
              </p>
              <div className="hero-actions">
                <Link to="/register" className="btn btn-primary">
                  {t('landing.finalCta')}
                </Link>
                <Link to="/client" className="btn btn-ghost">
                  <Download size={14} /> {t('landing.finalSecondary')}
                </Link>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* 官方赛季一结束成绩就没了。这一条是那条主张唯一的实际去处。 */}
      <section className="section section-tight">
        <div className="wrap">
          <div className="book-strip">
            <div className="book-strip-copy">
              <span className="panel-label">{t('landing.bookTitle')}</span>
              <p className="body-copy">{t('landing.bookText')}</p>
            </div>
            <div className="book-strip-links">
              <Link to="/seasons" className="btn btn-ghost btn-sm">
                {t('landing.bookSeasons')}
              </Link>
              <Link to="/hall-of-fame" className="btn btn-ghost btn-sm">
                {t('landing.bookHall')}
              </Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
