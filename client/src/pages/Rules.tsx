import { useApi } from '../api';
import type { TourneyConfig } from '../api';
import { useLang } from '../i18n';

const SECTION_IDS = ['scope', 'placement', 'rating', 'tiers', 'coins', 'fair-play', 'data'];
const SECTION_KEYS = ['rules.s1', 'rules.s2', 'rules.s3', 'rules.s4', 'rules.s5', 'rules.s6', 'rules.s7'];

type TierRow = { key: string; name: string; min: number; max: number | null; color: string };
type ScoreRow = {
  winBase: number;
  loseBase: number;
  killTarget: number;
  killWeight: number;
  lossRelief: number;
  scoreTarget: number;
  scoreWeight: number;
  floor: number;
  ceil: number;
};

export function Rules() {
  const { t } = useLang();
  const { data } = useApi<TourneyConfig>('/api/tourney/config');
  const tiers: TierRow[] = data?.tiers || [];
  const scoring = (data as unknown as { scoring?: Record<string, ScoreRow> })?.scoring || {};
  const placementMax = data?.placementMax ?? 1500;
  const placementCount = data?.placementCount ?? 5;
  // Read the placement formula from the server instead of restating it here.
  // These two numbers drifted apart once already; the API is the source of truth.
  const pref = data?.placementRef;
  const fmt = (n: number) => String(Number(n.toFixed(2))).replace(/^0\./, '.');
  const placementFormula = pref
    ? `${fmt(pref.weights.kills)} × (kills / ${pref.kills}) + ${fmt(pref.weights.score)} × (score / ${pref.score}) + ${fmt(pref.weights.win)} × win`
    : '.50 × (kills / 30) + .20 × (score / 1800) + .30 × win';
  const placementFormulaSub = pref ? `rating = ${pref.floor} + avgIndex × ${pref.span}` : 'rating = 850 + avgIndex × 325';

  return (
    <>
      <section className="page-head">
        <div className="wrap">
          <div className="eyebrow">{t('rules.eyebrow')}</div>
          <h1 className="page-title">{t('rules.title')}</h1>
          <p className="page-lede">
            {t('rules.ledeBefore')}
            <strong>{t('rules.ledeStrong')}</strong>
            {t('rules.ledeAfter')}
          </p>
        </div>
      </section>

      <section className="section section-tight">
        <div className="wrap rules-layout">
          <aside className="rules-nav">
            <span className="panel-label">{t('rules.onThisPage')}</span>
            {SECTION_IDS.map((id, index) => (
              <a href={`#${id}`} key={id} className="rules-nav-link">
                {t(SECTION_KEYS[index])}
              </a>
            ))}
          </aside>

          <div className="rules-body">
            <article className="rule-block" id="scope">
              <div className="rule-head">
                <span className="rule-number mono">01</span>
                <h2>{t('rules.s1')}</h2>
              </div>
              <div className="rule-content">
                <p>
                  {t('rules.scopeBefore')}
                  <strong>{t('rules.scopeStrong')}</strong>
                  {t('rules.scopeAfter')}
                </p>
                <div className="rule-split">
                  <div>
                    <span className="rule-subtitle">{t('rules.loopTitle')}</span>
                    <ul className="rule-list">
                      <li>{t('rules.loop1')}</li>
                      <li>{t('rules.loop2')}</li>
                      <li>
                        {t('rules.loop3Before')}
                        <strong>{t('rules.loop3Strong')}</strong>
                      </li>
                      <li>{t('rules.loop4')}</li>
                    </ul>
                  </div>
                  <div>
                    <span className="rule-subtitle">{t('rules.twoTitle')}</span>
                    <ul className="rule-list">
                      <li>{t('rules.two1')}</li>
                      <li>{t('rules.two2')}</li>
                      <li>{t('rules.two3')}</li>
                      <li>{t('rules.two4')}</li>
                    </ul>
                  </div>
                </div>
                <p className="rule-note">{t('rules.scopeNote')}</p>
              </div>
            </article>

            <article className="rule-block" id="placement">
              <div className="rule-head">
                <span className="rule-number mono">02</span>
                <h2>{t('rules.s2')}</h2>
              </div>
              <div className="rule-content">
                <p>
                  {t('rules.placementBefore')}
                  <strong>{t('rules.placementStrong', { count: placementCount })}</strong>
                  {t('rules.placementMid')}
                  <strong>{t('rules.placementStrong2')}</strong>
                  {t('rules.placementAfter', { count: placementCount })}
                </p>
                <div className="rule-formula">
                  <span className="mono">index = {placementFormula}</span>
                  <span className="rule-formula-note">{t('rules.formulaNote')}</span>
                  <span className="mono rule-formula-sub">{placementFormulaSub}</span>
                </div>
                <div className="rule-split">
                  <div>
                    <span className="rule-subtitle">{t('rules.boundariesTitle')}</span>
                    <ul className="rule-list">
                      <li>
                        {t('rules.boundFloor')} <span className="mono">{pref?.floor ?? 850}</span>
                      </li>
                      <li>
                        {t('rules.boundCeilBefore')} <span className="mono">{placementMax}</span>
                        {t('rules.boundCeilAfter')}
                      </li>
                      <li>{t('rules.boundWins')}</li>
                    </ul>
                  </div>
                  <div>
                    <span className="rule-subtitle">{t('rules.examplesTitle')}</span>
                    <ul className="rule-list">
                      <li>{t('rules.ex1')}</li>
                      <li>{t('rules.ex2')}</li>
                      <li>{t('rules.ex3', { max: placementMax })}</li>
                    </ul>
                  </div>
                </div>
              </div>
            </article>

            <article className="rule-block" id="rating">
              <div className="rule-head">
                <span className="rule-number mono">03</span>
                <h2>{t('rules.s3')}</h2>
              </div>
              <div className="rule-content">
                <p>
                  {t('rules.ratingBefore')}
                  <strong>{t('rules.ratingStrong')}</strong>
                  {t('rules.ratingAfter')}
                </p>
                <div className="rule-formula">
                  <span className="mono">Δ = base + w × (kills − killTarget) + 0.10 × (score − scoreTarget) / 100</span>
                  <span className="rule-formula-note">{t('rules.ratingNote')}</span>
                </div>
                <div className="rule-split">
                  <div>
                    <span className="rule-subtitle">{t('rules.consequencesTitle')}</span>
                    <ul className="rule-list">
                      <li>
                        {t('rules.c1Before')}
                        <strong>{t('rules.c1Strong')}</strong>
                        {t('rules.c1After')}
                      </li>
                      <li>{t('rules.c2')}</li>
                      <li>{t('rules.c3')}</li>
                      <li>{t('rules.c4')}</li>
                    </ul>
                  </div>
                  <div>
                    <span className="rule-subtitle">{t('rules.whyTitle')}</span>
                    <ul className="rule-list">
                      <li>{t('rules.w1')}</li>
                      <li>{t('rules.w2')}</li>
                      <li>{t('rules.w3')}</li>
                    </ul>
                  </div>
                </div>

                {tiers.length ? (
                  <div className="rule-table-wrap">
                    <table className="rule-table">
                      <thead>
                        <tr>
                          <th>{t('rules.tblTier')}</th>
                          <th>{t('rules.tblWinBase')}</th>
                          <th>{t('rules.tblLoseBase')}</th>
                          <th>{t('rules.tblKillTarget')}</th>
                          <th>{t('rules.tblPerKill')}</th>
                          <th>{t('rules.tblClamp')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {tiers.map((tier) => {
                          const s = scoring[tier.key];
                          if (!s) return null;
                          return (
                            <tr key={tier.key}>
                              <td>
                                <span className="rule-tier-dot" style={{ background: tier.color }} />
                                {tier.name}
                              </td>
                              <td className="mono">+{s.winBase}</td>
                              <td className="mono">{s.loseBase}</td>
                              <td className="mono">{s.killTarget}</td>
                              <td className="mono">{s.killWeight.toFixed(2)}</td>
                              <td className="mono">
                                {s.floor} … +{s.ceil}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : null}
                <p className="rule-note">{t('rules.ratingTableNote')}</p>
              </div>
            </article>

            <article className="rule-block" id="tiers">
              <div className="rule-head">
                <span className="rule-number mono">04</span>
                <h2>{t('rules.s4')}</h2>
              </div>
              <div className="rule-content">
                <div className="rule-tiers">
                  {tiers.map((tier) => (
                    <div className="rule-tier" key={tier.key}>
                      <span className="rule-tier-bar" style={{ background: tier.color }} />
                      <span className="rule-tier-name">{tier.name}</span>
                      <span className="mono rule-tier-range">
                        {tier.min}
                        {tier.max === null ? '+' : ` – ${tier.max}`}
                      </span>
                    </div>
                  ))}
                </div>
                <p className="rule-note">{t('rules.tiersNote', { max: placementMax })}</p>
              </div>
            </article>

            <article className="rule-block" id="coins">
              <div className="rule-head">
                <span className="rule-number mono">05</span>
                <h2>{t('rules.s5')}</h2>
              </div>
              <div className="rule-content">
                <p>
                  {t('rules.coinsBefore')}
                  <strong>{t('rules.coinsStrong')}</strong>
                  {t('rules.coinsAfter')}
                </p>
                <ul className="rule-list">
                  <li>
                    {t('rules.coins1')} <span className="mono">+{data?.coins?.perMatch ?? 10}</span>
                  </li>
                  <li>
                    {t('rules.coins2')} <span className="mono">+{data?.coins?.winBonus ?? 5}</span>
                  </li>
                  <li>
                    {t('rules.coins3')} <span className="mono">+{data?.coins?.placementBonus ?? 50}</span>
                  </li>
                </ul>
                <p className="rule-note">{t('rules.coinsNote')}</p>
              </div>
            </article>

            <article className="rule-block" id="fair-play">
              <div className="rule-head">
                <span className="rule-number mono">06</span>
                <h2>{t('rules.s6')}</h2>
              </div>
              <div className="rule-content">
                <p>
                  {t('rules.fairBefore')}
                  <strong>{t('rules.fairStrong')}</strong>
                  {t('rules.fairAfter')}
                </p>
                <ul className="rule-list">
                  <li>{t('rules.fair1')}</li>
                  <li>{t('rules.fair2')}</li>
                  <li>{t('rules.fair3')}</li>
                  <li>{t('rules.fair4')}</li>
                </ul>
                <p className="rule-note">{t('rules.fairNote')}</p>
              </div>
            </article>

            <article className="rule-block" id="data">
              <div className="rule-head">
                <span className="rule-number mono">07</span>
                <h2>{t('rules.s7')}</h2>
              </div>
              <div className="rule-content">
                <div className="rule-split">
                  <div>
                    <span className="rule-subtitle">{t('rules.dataWhatTitle')}</span>
                    <ul className="rule-list">
                      <li>{t('rules.dataWhat1')}</li>
                      <li>{t('rules.dataWhat2')}</li>
                      <li>{t('rules.dataWhat3')}</li>
                    </ul>
                  </div>
                  <div>
                    <span className="rule-subtitle">{t('rules.dataNeverTitle')}</span>
                    <ul className="rule-list">
                      <li>{t('rules.dataNever1')}</li>
                      <li>{t('rules.dataNever2')}</li>
                      <li>{t('rules.dataNever3')}</li>
                      <li>{t('rules.dataNever4')}</li>
                    </ul>
                  </div>
                </div>
                <p className="rule-note">{t('rules.dataNote')}</p>
              </div>
            </article>
          </div>
        </div>
      </section>
    </>
  );
}
