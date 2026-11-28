import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Lock, MessageSquare, Pin, Plus, Search, ShieldAlert } from 'lucide-react';
import { useApi } from '../api';
import type { ForumMeta, ForumThreadList } from '../api';
import { useAuth } from '../auth';
import { timeAgo } from '../format';
import { EmptyState, ErrorState, Modal, Skeleton, useToast } from '../components/UI';
import { PlayerIdentity } from '../components/PlayerIdentity';
import { useLang } from '../i18n';
import { Art } from '../components/Art';

/**
 * 论坛列表（docs/ROADMAP.md 阶段 7a-4）。
 *
 * 版式上的取舍：不做卡片瀑布流。这是一个「找话头」的列表，密度比美观重要 ——
 * 一屏能看到 8 个标题，比看到 3 张大卡片有用。分类用横向 chip 条，不占版面。
 */

const REASON_KEY: Record<string, string> = {
  spam: 'forum.reportSpam',
  harassment: 'forum.reportHarassment',
  'off-topic': 'forum.reportOffTopic',
  cheating: 'forum.reportCheating',
  other: 'forum.reportOther'
};

export function ThreadCategoryChip({
  label,
  count,
  active,
  icon,
  onClick
}: {
  label: string;
  count?: number;
  active: boolean;
  icon?: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className={`forum-chip ${active ? 'is-active' : ''}`} onClick={onClick}>
      {icon ? <Art className="forum-chip-icon" src={icon} aria-hidden="true" /> : null}
      <span>{label}</span>
      {typeof count === 'number' ? <span className="forum-chip-count mono">{count}</span> : null}
    </button>
  );
}

export function Forum() {
  const { t, lang } = useLang();
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();

  const category = params.get('category') || '';
  const search = params.get('q') || '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [term, setTerm] = useState(search);

  const meta = useApi<ForumMeta>('/api/forum/meta');
  const list = useApi<ForumThreadList>(
    `/api/forum/threads?page=${page}&pageSize=15${category ? `&category=${category}` : ''}${
      search ? `&q=${encodeURIComponent(search)}` : ''
    }`
  );

  const [composerOpen, setComposerOpen] = useState(false);
  const [form, setForm] = useState({ title: '', body: '', category: 'general' });
  const [busy, setBusy] = useState(false);

  const categories = meta.data?.categories || [];
  const counts = meta.data?.counts || {};
  const viewer = meta.data?.viewer;
  const threadLimit = meta.data?.limits.threadLimit || 3;
  const titleMax = meta.data?.limits.titleMax || 100;
  const bodyMax = meta.data?.limits.bodyMax || 4000;
  const adminOnly = meta.data?.adminOnlyCategories || [];

  const categoryName = (key: string) => {
    const found = categories.find((c) => c.key === key);
    if (!found) return key;
    return lang === 'zh' ? found.zh : found.name;
  };

  const setParam = (next: Record<string, string | null>) => {
    const merged = new URLSearchParams(params);
    for (const [key, value] of Object.entries(next)) {
      if (value) merged.set(key, value);
      else merged.delete(key);
    }
    setParams(merged, { replace: true });
  };

  const quota = viewer?.threadQuota;
  const quotaLeft = quota ? quota.remaining : threadLimit;

  const openComposer = () => {
    if (!user) {
      navigate('/login');
      return;
    }
    setForm({ title: '', body: '', category: category || 'general' });
    setComposerOpen(true);
  };

  const publish = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/forum/threads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
      setComposerOpen(false);
      // 202：帖子没被拒，只是被自动过滤扣下了，等管理员看一眼。别把作者送去 404。
      if (data.held) {
        toast('Held for review — an admin will look at it. Nothing was thrown away.');
        list.reload();
        return;
      }
      toast(t('forum.composerPost'));
      navigate(`/forum/${data.id}`);
    } catch (error) {
      toast((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const pages = useMemo(() => {
    const total = list.data?.total || 0;
    const size = list.data?.pageSize || 15;
    return Math.max(1, Math.ceil(total / size));
  }, [list.data]);

  return (
    <>
      <section className="page-head">
        <div className="wrap">
          <div className="eyebrow">{t('forum.eyebrow')}</div>
          <h1 className="page-title">{t('forum.title')}</h1>
          <p className="page-lede">{t('forum.lede')}</p>

          <div className="forum-toolbar">
            <label className="forum-search">
              <Search size={15} />
              <input
                value={term}
                placeholder={t('forum.searchPh')}
                onChange={(event) => setTerm(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') setParam({ q: term.trim() || null, page: null });
                }}
              />
            </label>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={openComposer}
              disabled={Boolean(user) && quotaLeft <= 0}
              title={user && quotaLeft <= 0 ? t('forum.tooFast') : t('forum.newThread')}
            >
              <Plus size={15} /> {user ? t('forum.newThread') : t('forum.newThreadHint')}
            </button>
          </div>

          {viewer && quota ? (
            <div className="forum-quota mono">
              {t('forum.quota', { used: quota.used, limit: quota.limit })}
            </div>
          ) : null}
        </div>
      </section>

      <section className="section section-tight">
        <div className="wrap">
          <div className="forum-chips">
            <ThreadCategoryChip
              label={t('forum.all')}
              count={meta.data?.total}
              active={!category}
              onClick={() => setParam({ category: null, page: null })}
            />
            {categories.map((cat) => (
              <ThreadCategoryChip
                key={cat.key}
                label={lang === 'zh' ? cat.zh : cat.name}
                count={counts[cat.key] || 0}
                active={category === cat.key}
                icon={`/forum/cat-${cat.key}.webp`}
                onClick={() => setParam({ category: cat.key, page: null })}
              />
            ))}
          </div>

          {list.error ? <ErrorState message={list.error} /> : null}

          {list.loading ? (
            <div className="forum-rows">
              {Array.from({ length: 6 }).map((_, index) => (
                <Skeleton key={index} height={64} />
              ))}
            </div>
          ) : null}

          {!list.loading && (list.data?.threads.length || 0) > 0 ? (
            <div className="forum-rows">
              {list.data?.threads.map((thread) => (
                <Link key={thread.id} to={`/forum/${thread.id}`} className="forum-row">
                  <div className="forum-row-main">
                    <div className="forum-row-title">
                      {thread.pinned ? (
                        <span className="forum-flag forum-flag-pin">
                          <Pin size={11} /> {t('forum.pinned')}
                        </span>
                      ) : null}
                      {thread.locked ? (
                        <span className="forum-flag forum-flag-lock">
                          <Lock size={11} /> {t('forum.locked')}
                        </span>
                      ) : null}
                      <span className="forum-row-name">{thread.title}</span>
                    </div>
                    <div className="forum-row-meta">
                      <span className="forum-cat mono">
                        <Art className="forum-cat-icon" src={`/forum/cat-${thread.category}.webp`} aria-hidden="true" />
                        {categoryName(thread.category)}
                      </span>
                      <PlayerIdentity
                        username={thread.author.username}
                        size={20}
                        title={thread.author.title}
                        glow={thread.author.glow}
                        linked={false}
                        truncate
                        className="forum-row-author"
                      />
                      <span className="mono forum-row-time">
                        {t('forum.lastActivity', { when: timeAgo(thread.lastActivityAt) })}
                      </span>
                    </div>
                  </div>
                  <div className="forum-row-side">
                    <span className="forum-replies mono">
                      <MessageSquare size={13} /> {thread.replies}
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          ) : null}

          {!list.loading && list.data && list.data.threads.length === 0 ? (
            search || category ? (
              <EmptyState title={t('forum.noResults')} text={t('forum.noResultsText')} />
            ) : (
              <EmptyState title={t('forum.empty')} text={t('forum.emptyText')} art="/empty/empty-forum.webp" />
            )
          ) : null}

          {pages > 1 ? (
            <div className="forum-pager">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={page <= 1}
                onClick={() => setParam({ page: String(page - 1) })}
              >
                ←
              </button>
              <span className="mono">
                {page} / {pages}
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={page >= pages}
                onClick={() => setParam({ page: String(page + 1) })}
              >
                →
              </button>
            </div>
          ) : null}

          {meta.data ? (
            <p className="forum-rule-note">
              <ShieldAlert size={13} /> {t('forum.blockedNote')}{' '}
              <Link to="/forum/blocks">{t('forum.blockedAuthors')}</Link>
            </p>
          ) : null}
        </div>
      </section>

      <Modal open={composerOpen} title={t('forum.newThread')} onClose={() => setComposerOpen(false)}>
        <div className="forum-composer">
          <label className="field">
            <span>{t('forum.composerCategory')}</span>
            <select
              className="select"
              value={form.category}
              onChange={(event) => setForm({ ...form, category: event.target.value })}
            >
              {categories.map((cat) => (
                <option
                  key={cat.key}
                  value={cat.key}
                  disabled={adminOnly.includes(cat.key) && !viewer?.isAdmin}
                >
                  {lang === 'zh' ? cat.zh : cat.name}
                  {adminOnly.includes(cat.key) ? ` · ${t('forum.adminOnly')}` : ''}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>{t('forum.composerTitle')}</span>
            <input
              className="input"
              value={form.title}
              maxLength={titleMax}
              placeholder={t('forum.composerTitlePh')}
              onChange={(event) => setForm({ ...form, title: event.target.value })}
            />
            <span className="field-hint mono">{t('forum.charLeft', { n: titleMax - form.title.length })}</span>
          </label>

          <label className="field">
            <span>{t('forum.composerBody')}</span>
            <textarea
              className="textarea"
              rows={7}
              value={form.body}
              maxLength={bodyMax}
              placeholder={t('forum.composerBodyPh')}
              onChange={(event) => setForm({ ...form, body: event.target.value })}
            />
            <span className="field-hint mono">{t('forum.charLeft', { n: bodyMax - form.body.length })}</span>
          </label>

          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setComposerOpen(false)}>
              {t('forum.cancel')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || form.title.trim().length < 4 || form.body.trim().length < 4}
              onClick={publish}
            >
              {busy ? '…' : t('forum.composerPost')}
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}

export { REASON_KEY };
