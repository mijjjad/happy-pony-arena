import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Ban, Flag, Lock, MessageSquare, Pencil, Pin, Trash2, Unlock } from 'lucide-react';
import { api, useApi } from '../api';
import type { ForumMeta, ForumThreadDetail } from '../api';
import { useAuth } from '../auth';
import { timeAgo } from '../format';
import { ErrorState, Modal, Skeleton, useToast } from '../components/UI';
import { PlayerIdentity } from '../components/PlayerIdentity';
import { useLang } from '../i18n';
import { REASON_KEY } from './Forum';

/**
 * 主题详情（docs/ROADMAP.md 阶段 7a-5 + 7c）。
 *
 * 三条界面规则，都是拿「删掉了会怎样」反推出来的：
 * - 已删除/已下架的内容不直接消失，而是变成一条带说明的灰条 —— 否则回复里
 *   「楼上说得对」就变成了对着空气说话，读者只会觉得页面坏了。
 * - 举报与屏蔽都不弹新页面，用同一个 Modal。这是轻动作，不该打断阅读。
 * - 作者看不见自己被屏蔽了。屏蔽按钮只出现在别人的内容上，而且没有回执给对方。
 */

export function ThreadDetail() {
  const { id } = useParams();
  const { t, lang } = useLang();
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const detail = useApi<ForumThreadDetail>(`/api/forum/threads/${id}`);
  const meta = useApi<ForumMeta>('/api/forum/meta');

  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<'thread' | number | null>(null);
  const [editForm, setEditForm] = useState({ title: '', body: '' });
  const [reportTarget, setReportTarget] = useState<{ type: 'thread' | 'post'; id: number } | null>(null);
  const [reportForm, setReportForm] = useState({ reason: 'spam', note: '' });

  const thread = detail.data?.thread;
  const posts = detail.data?.posts || [];
  const bodyMax = meta.data?.limits.bodyMax || 4000;
  const titleMax = meta.data?.limits.titleMax || 100;
  const reasons = meta.data?.reasons || ['spam'];

  useEffect(() => {
    if (editing === 'thread' && thread) setEditForm({ title: thread.title, body: thread.body });
  }, [editing, thread]);

  const categoryName = (key: string) => {
    const found = meta.data?.categories.find((c) => c.key === key);
    if (!found) return key;
    return lang === 'zh' ? found.zh : found.name;
  };

  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    try {
      await fn();
      after?.();
      detail.reload();
      meta.reload();
    } catch (error) {
      toast((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  // 回复被自动过滤扣下时后端返回 202 + held，不是错误；说清楚它去哪了。
  const sendReply = () =>
    run(
      async () => {
        const result = (await api.post(`/api/forum/threads/${id}/replies`, { body: reply })) as
          | { held?: boolean }
          | undefined;
        if (result?.held) toast('Held for review — an admin will look at it.');
      },
      () => setReply('')
    );

  const saveEdit = () => {
    if (editing === 'thread') {
      run(
        () => api.patch(`/api/forum/threads/${id}`, editForm),
        () => setEditing(null)
      );
    } else if (typeof editing === 'number') {
      run(
        () => api.patch(`/api/forum/posts/${editing}`, { body: editForm.body }),
        () => setEditing(null)
      );
    }
  };

  const removeThread = () => {
    if (!window.confirm(t('forum.deleteConfirm'))) return;
    run(() => api.del(`/api/forum/threads/${id}`));
  };

  const removePost = (postId: number) => {
    if (!window.confirm(t('forum.deleteConfirm'))) return;
    run(() => api.del(`/api/forum/posts/${postId}`));
  };

  const report = () => {
    if (!reportTarget) return;
    run(
      () =>
        api.post('/api/forum/reports', {
          targetType: reportTarget.type,
          targetId: reportTarget.id,
          reason: reportForm.reason,
          note: reportForm.note
        }),
      () => {
        setReportTarget(null);
        setReportForm({ reason: 'spam', note: '' });
        toast(t('forum.reported'));
      }
    );
  };

  const block = (targetId: number | null, username: string) => {
    if (!targetId) return;
    if (!window.confirm(t('forum.blockConfirm', { name: username }))) return;
    run(() => api.post(`/api/forum/blocks/${targetId}`));
  };

  if (detail.error) {
    return (
      <section className="section">
        <div className="wrap wrap-narrow">
          <ErrorState message={detail.error} />
          <p className="forum-back">
            <Link to="/forum">
              <ArrowLeft size={14} /> {t('forum.title')}
            </Link>
          </p>
        </div>
      </section>
    );
  }

  return (
    <>
      <section className="page-head forum-detail-head">
        <div className="wrap wrap-narrow">
          <div className="forum-breadcrumb mono">
            <Link to="/forum">{t('forum.eyebrow')}</Link>
            {thread ? <span> / {categoryName(thread.category)}</span> : null}
          </div>
          {detail.loading || !thread ? (
            <Skeleton height={46} />
          ) : (
            <>
              <h1 className="forum-detail-title">
                {thread.pinned ? <Pin size={16} className="forum-title-icon" /> : null}
                {thread.locked ? <Lock size={16} className="forum-title-icon" /> : null}
                {thread.title}
              </h1>
              <div className="forum-detail-meta">
                <PlayerIdentity
                  username={thread.author.username}
                  size={26}
                  title={thread.author.title}
                  glow={thread.author.glow}
                  meta={[categoryName(thread.category), timeAgo(thread.createdAt)]}
                  linked
                  truncate
                />
              </div>
            </>
          )}
        </div>
      </section>

      <section className="section section-tight">
        <div className="wrap wrap-narrow">
          {thread?.deleted ? <div className="forum-banner forum-banner-bad">{t('forum.deletedNotice')}</div> : null}
          {thread?.hidden ? (
            <div className="forum-banner forum-banner-bad">
              {t('forum.hiddenNotice')}
              {thread.hiddenReason ? <span className="mono"> · {thread.hiddenReason}</span> : null}
            </div>
          ) : null}

          {!detail.loading && thread ? (
            <article className="forum-post forum-post-lead">
              <div className="forum-post-head">
                <span className="forum-post-who mono">{t('forum.by', { name: thread.author.username })}</span>
                <span className="forum-post-when mono">
                  {timeAgo(thread.createdAt)}
                  {thread.edited ? ` · ${t('forum.edited')}` : ''}
                </span>
                {thread.author.isAdmin ? <span className="forum-role mono">{t('forum.moderator')}</span> : null}
              </div>

              {editing === 'thread' ? (
                <div className="forum-edit">
                  <input
                    className="input"
                    value={editForm.title}
                    maxLength={titleMax}
                    onChange={(event) => setEditForm({ ...editForm, title: event.target.value })}
                  />
                  <textarea
                    className="textarea"
                    rows={7}
                    value={editForm.body}
                    maxLength={bodyMax}
                    onChange={(event) => setEditForm({ ...editForm, body: event.target.value })}
                  />
                  <div className="forum-edit-actions">
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(null)}>
                      {t('forum.cancel')}
                    </button>
                    <button type="button" className="btn btn-primary btn-sm" onClick={saveEdit} disabled={busy}>
                      {t('forum.save')}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="forum-post-body">{thread.body}</div>
              )}

              <div className="forum-post-actions">
                {thread.canEdit ? (
                  <button
                    type="button"
                    className="forum-action"
                    onClick={() => setEditing(editing === 'thread' ? null : 'thread')}
                  >
                    <Pencil size={13} /> {t('forum.edit')}
                  </button>
                ) : null}
                {thread.canDelete ? (
                  <button type="button" className="forum-action forum-action-danger" onClick={removeThread}>
                    <Trash2 size={13} /> {t('forum.delete')}
                  </button>
                ) : null}
                {thread.canPin ? (
                  <button
                    type="button"
                    className="forum-action"
                    onClick={() => run(() => api.post(`/api/forum/threads/${id}/pin`, { pinned: !thread.pinned }))}
                  >
                    <Pin size={13} /> {thread.pinned ? t('forum.unpin') : t('forum.pin')}
                  </button>
                ) : null}
                {thread.canPin ? (
                  <button
                    type="button"
                    className="forum-action"
                    onClick={() => run(() => api.post(`/api/forum/threads/${id}/lock`, { locked: !thread.locked }))}
                  >
                    {thread.locked ? <Unlock size={13} /> : <Lock size={13} />}{' '}
                    {thread.locked ? t('forum.unlock') : t('forum.lock')}
                  </button>
                ) : null}
                {user && user.id !== thread.author.id ? (
                  <>
                    <button
                      type="button"
                      className="forum-action"
                      onClick={() => setReportTarget({ type: 'thread', id: thread.id })}
                    >
                      <Flag size={13} /> {t('forum.report')}
                    </button>
                    <button
                      type="button"
                      className="forum-action"
                      onClick={() => block(thread.author.id, thread.author.username)}
                    >
                      <Ban size={13} /> {t('forum.block')}
                    </button>
                  </>
                ) : null}
              </div>
            </article>
          ) : null}

          {detail.data?.blockedCount ? (
            <div className="forum-banner forum-banner-muted">
              {t('forum.blockedHidden', { n: detail.data.blockedCount })}
            </div>
          ) : null}

          {posts.length ? (
            <div className="forum-posts">
              <div className="forum-posts-head mono">
                <MessageSquare size={13} /> {posts.length === 1 ? t('forum.repliesOne') : t('forum.replies', { n: posts.length })}
              </div>
              {posts.map((post, index) => (
                <article
                  key={post.id}
                  className={`forum-post ${post.hidden || post.deleted ? 'is-gone' : ''}`}
                  id={`post-${post.id}`}
                >
                  <div className="forum-post-head">
                    <span className="forum-post-index mono">#{index + 1}</span>
                    <PlayerIdentity
                      username={post.author.username}
                      size={22}
                      title={post.author.title}
                      glow={post.author.glow}
                      linked
                      truncate
                      className="forum-post-identity"
                    />
                    {post.author.isAdmin ? <span className="forum-role mono">{t('forum.moderator')}</span> : null}
                    <span className="forum-post-when mono">
                      {timeAgo(post.createdAt)}
                      {post.edited ? ` · ${t('forum.edited')}` : ''}
                    </span>
                  </div>

                  {post.deleted ? (
                    <div className="forum-gone-note">{t('forum.deleted')}</div>
                  ) : post.hidden ? (
                    <div className="forum-gone-note">
                      {t('forum.hidden')}
                      {post.hiddenReason ? <span className="mono"> · {post.hiddenReason}</span> : null}
                    </div>
                  ) : editing === post.id ? (
                    <div className="forum-edit">
                      <textarea
                        className="textarea"
                        rows={5}
                        value={editForm.body}
                        maxLength={bodyMax}
                        onChange={(event) => setEditForm({ ...editForm, body: event.target.value })}
                      />
                      <div className="forum-edit-actions">
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(null)}>
                          {t('forum.cancel')}
                        </button>
                        <button type="button" className="btn btn-primary btn-sm" onClick={saveEdit} disabled={busy}>
                          {t('forum.save')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="forum-post-body">{post.body}</div>
                  )}

                  {!post.deleted && !post.hidden ? (
                    <div className="forum-post-actions">
                      {post.canEdit ? (
                        <button
                          type="button"
                          className="forum-action"
                          onClick={() =>
                            editing === post.id ? setEditing(null) : (setEditing(post.id), setEditForm({ title: '', body: post.body }))
                          }
                        >
                          <Pencil size={13} /> {t('forum.edit')}
                        </button>
                      ) : null}
                      {post.canDelete ? (
                        <button
                          type="button"
                          className="forum-action forum-action-danger"
                          onClick={() => removePost(post.id)}
                        >
                          <Trash2 size={13} /> {t('forum.delete')}
                        </button>
                      ) : null}
                      {user && user.id !== post.author.id ? (
                        <>
                          <button
                            type="button"
                            className="forum-action"
                            onClick={() => setReportTarget({ type: 'post', id: post.id })}
                          >
                            <Flag size={13} /> {t('forum.report')}
                          </button>
                          <button
                            type="button"
                            className="forum-action"
                            onClick={() => block(post.author.id, post.author.username)}
                          >
                            <Ban size={13} /> {t('forum.block')}
                          </button>
                        </>
                      ) : null}
                    </div>
                  ) : null}
                </article>
              ))}
            </div>
          ) : null}

          {thread?.locked ? <div className="forum-banner forum-banner-muted">{t('forum.lockedNotice')}</div> : null}

          {thread && !thread.locked && !thread.deleted && !thread.hidden ? (
            user ? (
              <div className="forum-reply-box">
                <textarea
                  className="textarea"
                  rows={4}
                  value={reply}
                  maxLength={bodyMax}
                  placeholder={t('forum.replyPh')}
                  onChange={(event) => setReply(event.target.value)}
                />
                <div className="forum-reply-actions">
                  <span className="mono field-hint">
                    {t('forum.charLeft', { n: bodyMax - reply.length })}
                  </span>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busy || reply.trim().length < 4}
                    onClick={sendReply}
                  >
                    {t('forum.postReply')}
                  </button>
                </div>
              </div>
            ) : (
              <div className="forum-reply-box is-anon">
                <p>{t('forum.signInToReply')}</p>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate('/login')}>
                  {t('nav.signIn')}
                </button>
              </div>
            )
          ) : null}
        </div>
      </section>

      <Modal open={Boolean(reportTarget)} title={t('forum.reportTitle')} onClose={() => setReportTarget(null)}>
        <div className="forum-composer">
          <label className="field">
            <span>{t('forum.reportReason')}</span>
            <select
              className="select"
              value={reportForm.reason}
              onChange={(event) => setReportForm({ ...reportForm, reason: event.target.value })}
            >
              {reasons.map((reason) => (
                <option key={reason} value={reason}>
                  {t(REASON_KEY[reason] || 'forum.reportOther')}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t('forum.reportNote')}</span>
            <textarea
              className="textarea"
              rows={3}
              maxLength={500}
              value={reportForm.note}
              onChange={(event) => setReportForm({ ...reportForm, note: event.target.value })}
            />
          </label>
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setReportTarget(null)}>
              {t('forum.cancel')}
            </button>
            <button type="button" className="btn btn-primary" onClick={report} disabled={busy}>
              {t('forum.reportSubmit')}
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
