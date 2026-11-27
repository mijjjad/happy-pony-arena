import { Link } from 'react-router-dom';
import { ArrowUpRight, Check, Download, Monitor, ShieldCheck, X } from 'lucide-react';
import { useLang } from '../i18n';

const CLIENT_FILE = '/downloads/Happy-Pony-Arena-Setup-0.2.1.exe';
const CLIENT_VERSION = '0.2.1';

export function ClientPage() {
  const { t } = useLang();

  return (
    <>
      <section className="page-head">
        <div className="wrap">
          <div className="eyebrow">{t('client.eyebrow')}</div>
          <h1 className="page-title">{t('client.title')}</h1>
          <p className="page-lede">{t('client.lede')}</p>

          <div className="client-actions">
            <a className="btn btn-primary btn-lg" href={CLIENT_FILE} download>
              {t('client.download')} <Download size={16} />
            </a>
            <Link className="btn btn-ghost btn-lg" to="/arena">
              {t('client.openArena')} <ArrowUpRight size={15} />
            </Link>
          </div>

          <div className="client-meta mono">{t('client.meta', { v: CLIENT_VERSION })}</div>
        </div>
      </section>

      <section className="section section-tight">
        <div className="wrap client-grid">
          <article className="panel client-panel">
            <div className="panel-head">
              <span className="panel-label">{t('client.whatItDoes')}</span>
              <Monitor size={16} />
            </div>
            <p className="client-copy">
              {t('client.whatBefore')}
              <strong>{t('nav.startScoring')}</strong>
              {t('client.whatAfter')}
            </p>
            <ul className="client-list">
              <li>
                <Check size={14} />
                <span>{t('client.list1')}</span>
              </li>
              <li>
                <Check size={14} />
                <span>{t('client.list2')}</span>
              </li>
              <li>
                <Check size={14} />
                <span>{t('client.list3')}</span>
              </li>
              <li>
                <Check size={14} />
                <span>{t('client.list4')}</span>
              </li>
            </ul>
          </article>

          <article className="panel client-panel">
            <div className="panel-head">
              <span className="panel-label">{t('client.neverDoes')}</span>
              <ShieldCheck size={16} />
            </div>
            <p className="client-copy">{t('client.neverText')}</p>
            <ul className="client-list client-list-no">
              <li>
                <X size={14} />
                <span>{t('client.no1')}</span>
              </li>
              <li>
                <X size={14} />
                <span>{t('client.no2')}</span>
              </li>
              <li>
                <X size={14} />
                <span>{t('client.no3')}</span>
              </li>
              <li>
                <X size={14} />
                <span>{t('client.no4')}</span>
              </li>
            </ul>
          </article>
        </div>
      </section>

      <section className="section section-tight">
        <div className="wrap wrap-narrow">
          <div className="client-notice">
            <div className="client-notice-head">
              <span className="panel-label">{t('client.installNote')}</span>
              <span className="mono">{t('client.unsigned')}</span>
            </div>
            <p>{t('client.noticeText')}</p>
            <p className="client-notice-small mono">{t('client.fileLine', { file: `Happy-Pony-Arena-Setup-${CLIENT_VERSION}.exe` })}</p>
          </div>
        </div>
      </section>
    </>
  );
}
