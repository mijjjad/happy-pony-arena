import { Link } from 'react-router-dom';
import { ArrowLeft, Ban } from 'lucide-react';
import { api, useApi } from '../api';
import type { ForumBlock } from '../api';
import { EmptyState, ErrorState, Skeleton, useToast } from '../components/UI';
import { PlayerIdentity } from '../components/PlayerIdentity';
import { useLang } from '../i18n';

/**
 * 我屏蔽了谁（7c-2）。
 *
 * 单独一页而不是塞进设置里：屏蔽列表是「我做过什么」的记录，
 * 用户找不到它就会以为自己被幽灵举报了。页面上直接写着单向、私密两条规则。
 */
export function ForumBlocks() {
  const { t } = useLang();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<{ blocks: ForumBlock[] }>('/api/forum/blocks');

  const unblock = async (id: number) => {
    try {
      await api.del(`/api/forum/blocks/${id}`);
      reload();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  return (
    <>
      <section className="page-head">
        <div className="wrap wrap-narrow">
          <div className="forum-breadcrumb mono">
            <Link to="/forum">{t('forum.eyebrow')}</Link>
            <span> / {t('forum.blockedAuthors')}</span>
          </div>
          <h1 className="page-title">{t('forum.blockedAuthors')}</h1>
          <p className="page-lede">{t('forum.blockedNote')}</p>
        </div>
      </section>

      <section className="section section-tight">
        <div className="wrap wrap-narrow">
          {error ? <ErrorState message={error} /> : null}
          {loading ? <Skeleton height={120} /> : null}

          {!loading && data && data.blocks.length === 0 ? (
            <EmptyState title={t('forum.blockedEmpty')} text={t('forum.blockedNote')} />
          ) : null}

          {!loading && data && data.blocks.length > 0 ? (
            <div className="forum-block-list">
              {data.blocks.map((entry) => (
                <div key={entry.id} className="forum-block-row">
                  <PlayerIdentity
                    username={entry.username}
                    size={28}
                    title={entry.title}
                    glow={entry.glow}
                    meta={[entry.country, entry.blockedAt.slice(0, 10)]}
                    linked={false}
                  />
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => unblock(entry.id)}>
                    <Ban size={13} /> {t('forum.unblock')}
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          <p className="forum-back">
            <Link to="/forum">
              <ArrowLeft size={14} /> {t('forum.title')}
            </Link>
          </p>
        </div>
      </section>
    </>
  );
}
