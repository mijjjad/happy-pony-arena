import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  Check,
  ClipboardCheck,
  ClipboardCopy,
  Download,
  Monitor,
  PackageOpen,
  ShieldCheck,
  X
} from 'lucide-react';
import { useApi } from '../api';
import { useLang } from '../i18n';

/**
 * 安装包信息由 /api/client/release 提供，页面不写死版本号。
 * 服务端检查 server/downloads/ 里真实存在的文件，所以只有文件确实在时才显示下载按钮。
 */
type ClientRelease = {
  ready: boolean;
  version: string | null;
  fileName?: string;
  url: string | null;
  sha256: string | null;
  bytes: number | null;
  publishedAt: string | null;
  older: Array<{
    name: string;
    version: string;
    url: string;
    bytes: number;
    publishedAt: string;
  }>;
};

function mb(bytes: number | null) {
  if (!bytes) return null;
  return (bytes / (1024 * 1024)).toFixed(1);
}

function shortDate(iso: string | null, locale: string) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' });
  } catch {
    return iso.slice(0, 10);
  }
}

export function ClientPage() {
  const { t, lang } = useLang();
  const { data: release, loading } = useApi<ClientRelease>('/api/client/release');
  const [copied, setCopied] = useState(false);

  const ready = Boolean(release?.ready && release.url);
  const version = release?.version ?? null;

  const copyChecksum = async () => {
    if (!release?.sha256) return;
    try {
      await navigator.clipboard.writeText(release.sha256);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <>
      <section className="page-head client-hero">
        <div className="wrap">
          <div className="eyebrow">{t('client.eyebrow')}</div>
          <h1 className="page-title">{t('client.title')}</h1>
          <p className="page-lede">{t('client.lede')}</p>

          <div className="client-actions">
            {loading ? (
              <span className="skeleton client-cta-skeleton" aria-hidden="true" />
            ) : ready ? (
              <a className="btn btn-gold btn-lg" href={release!.url!} download>
                {t('client.download')} <Download size={16} />
              </a>
            ) : (
              <a className="btn btn-ghost btn-lg" href="#what-it-does">
                {t('client.pendingCta')} <ArrowUpRight size={15} />
              </a>
            )}
            <Link className="btn btn-ghost btn-lg" to="/arena">
              {t('client.openArena')} <ArrowUpRight size={15} />
            </Link>
          </div>

          <div className="client-meta mono">
            {ready
              ? t('client.readyMeta', { v: version ?? '' })
              : t('client.pendingMeta')}
          </div>
        </div>
      </section>

      <section className="section section-tight" id="what-it-does">
        <div className="wrap">
          <div className={`release-card ${ready ? 'is-ready' : 'is-pending'}`}>
            <div className="release-head">
              <span className="release-icon" aria-hidden="true">
                {ready ? <PackageOpen size={18} /> : <PackageOpen size={18} />}
              </span>
              <div>
                <div className="release-badge mono">
                  {ready ? t('client.readyBadge') : t('client.pendingBadge')}
                </div>
                <div className="release-title">
                  {ready ? `Happy Pony Arena ${version}` : t('client.pendingTitle')}
                </div>
              </div>
              {ready ? (
                <div className="release-facts mono">
                  <span>{t('client.sizeMb', { mb: mb(release!.bytes) ?? '—' })}</span>
                  <span>{shortDate(release!.publishedAt, lang === 'zh' ? 'zh-CN' : 'en-US')}</span>
                </div>
              ) : null}
            </div>

            {ready ? (
              <>
                <div className="release-checksum">
                  <span className="release-checksum-label mono">{t('client.checksum')}</span>
                  <code>{release!.sha256}</code>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={copyChecksum}>
                    {copied ? <ClipboardCheck size={13} /> : <ClipboardCopy size={13} />}
                    {copied ? t('client.copied') : t('client.copyChecksum')}
                  </button>
                </div>
                {release!.older.length ? (
                  <details className="release-older">
                    <summary>{t('client.older')}</summary>
                    <ul>
                      {release!.older.map((item) => (
                        <li key={item.name}>
                          <a href={item.url} download>
                            {item.version}
                          </a>
                          <span className="mono">
                            {t('client.sizeMb', { mb: mb(item.bytes) })}
                          </span>
                          <span className="mono">{shortDate(item.publishedAt, lang === 'zh' ? 'zh-CN' : 'en-US')}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </>
            ) : (
              <p className="release-body">{t('client.pendingBody')}</p>
            )}
          </div>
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
            {ready ? (
              <p className="client-notice-small mono">{t('client.fileLine', { file: release!.fileName ?? '' })}</p>
            ) : null}
          </div>
        </div>
      </section>
    </>
  );
}
