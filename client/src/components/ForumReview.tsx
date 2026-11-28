import { useState } from 'react';
import { AlertTriangle, Check, EyeOff, Trash2, X } from 'lucide-react';
import { api, useApi } from '../api';
import type { ForumModeration, ForumReport, ForumReportList } from '../api';
import { timeAgo } from '../format';
import { EmptyState, ErrorState, Modal, Skeleton, useToast } from '../components/UI';
import { useLang } from '../i18n';
import { REASON_KEY } from '../pages/Forum';

/**
 * 管理台「内容审核」标签页（7c-3）。
 *
 * 设计取舍：默认只显示待处理。审核页最怕的是「混着历史记录」——
 * 处理过的东西还占着版面，人就懒得往下看。已处理的用状态筛选单独调出来。
 *
 * 三个动作对应三种真实意图：
 *   none   —— 看过，没问题。**必须能选**，否则队列只会越积越多。
 *   hide   —— 从论坛拿掉，作者仍可申诉/自己看到。默认项。
 *   delete —— 连作者那里也拿掉。
 */
export function ForumReview({ onChanged }: { onChanged?: () => void }) {
  const { t } = useLang();
  const toast = useToast();
  const [status, setStatus] = useState('open');
  const [target, setTarget] = useState<ForumReport | null>(null);
  const [action, setAction] = useState<'none' | 'hide' | 'delete'>('hide');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const queue = useApi<ForumReportList>(`/api/forum/reports?status=${status}&pageSize=50`);
  const moderation = useApi<ForumModeration>('/api/forum/moderation');

  const refresh = () => {
    queue.reload();
    moderation.reload();
    onChanged?.();
  };

  const open = (report: ForumReport) => {
    setTarget(report);
    setAction('hide');
    setNote('');
  };

  const resolve = async () => {
    if (!target) return;
    setBusy(true);
    try {
      await api.post(`/api/forum/reports/${target.id}/resolve`, { action, note });
      toast(action === 'none' ? 'Report dismissed.' : 'Content removed.');
      setTarget(null);
      refresh();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const moderationData = moderation.data;

  return (
    <div className="admin-panel">
      <div className="panel-head">
        <span className="panel-label">{t('forum.adminQueue')}</span>
        <span className="mono panel-season">
          {queue.data?.total ?? 0} {status === 'open' ? t('forum.adminOpen') : status}
        </span>
      </div>

      <div className="forum-chips" style={{ marginBottom: 14 }}>
        {[
          ['open', t('forum.adminOpen')],
          ['resolved', t('forum.adminResolved')],
          ['dismissed', t('forum.adminDismissed')],
          ['all', 'All']
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`forum-chip ${status === key ? 'is-active' : ''}`}
            onClick={() => setStatus(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {queue.error ? <ErrorState message={queue.error} /> : null}
      {queue.loading ? <Skeleton height={180} /> : null}

      {!queue.loading && queue.data && queue.data.reports.length === 0 ? (
        <EmptyState title={t('forum.adminQueueEmpty')} text="Nothing here means the forum is behaving." />
      ) : null}

      {!queue.loading
        ? (queue.data?.reports || []).map((report) => (
            <div className="forum-review-row" key={report.id}>
              <div className="forum-review-main">
                <div className="forum-review-title">
                  {report.target?.title || report.target?.threadTitle || `#${report.targetId}`}
                </div>
                <div className="forum-review-excerpt">{report.target?.excerpt || '—'}</div>
                <div className="forum-review-meta">
                  <span className="forum-review-reason">{t(REASON_KEY[report.reason] || 'forum.reportOther')}</span>
                  <span>by {report.target?.author || '—'}</span>
                  <span>reported by {report.reporter}</span>
                  <span>{timeAgo(report.createdAt)}</span>
                  {report.target?.removed ? <span className="mono">already removed</span> : null}
                  {report.note ? <span>“{report.note}”</span> : null}
                </div>
              </div>
              <div className="forum-review-actions">
                {report.status === 'open' ? (
                  <button type="button" className="btn btn-sm btn-primary" onClick={() => open(report)}>
                    Review
                  </button>
                ) : (
                  <span className="mono" style={{ fontSize: 11, color: 'var(--dim)' }}>
                    {report.action} · {report.handledBy || '—'}
                  </span>
                )}
              </div>
            </div>
          ))
        : null}

      <div className="admin-grid" style={{ marginTop: 22 }}>
        <div>
          <div className="panel-label" style={{ marginBottom: 10 }}>
            {t('forum.adminHiddenList')}
          </div>
          {moderationData?.hidden.length ? (
            moderationData.hidden.map((row) => (
              <div key={row.id} className="forum-review-row">
                <div className="forum-review-main">
                  <div className="forum-review-title">{row.title}</div>
                  <div className="forum-review-meta">
                    <span>{row.author}</span>
                    <span>{row.category}</span>
                    <span>{timeAgo(row.hiddenAt)}</span>
                    {row.reason ? <span>“{row.reason}”</span> : null}
                  </div>
                </div>
              </div>
            ))
          ) : (
            <p className="mono" style={{ fontSize: 11.5, color: 'var(--dim)' }}>
              None.
            </p>
          )}
        </div>

        <div>
          <div className="panel-label" style={{ marginBottom: 10 }}>
            {t('forum.adminBlockedList')}
          </div>
          <p className="field-hint" style={{ marginBottom: 10 }}>
            {t('forum.adminBlockedNote')}
          </p>
          {(moderationData?.blocked || []).length ? (
            moderationData?.blocked.map((row) => (
              <div key={row.id} className="forum-block-row" style={{ marginBottom: 6 }}>
                <span>{row.username}</span>
                <span className="mono" style={{ fontSize: 11, color: 'var(--dim)' }}>
                  {row.blockedBy} blocks
                </span>
              </div>
            ))
          ) : (
            <p className="mono" style={{ fontSize: 11.5, color: 'var(--dim)' }}>
              None.
            </p>
          )}
        </div>
      </div>

      <Modal open={Boolean(target)} title="Review report" onClose={() => setTarget(null)}>
        <div className="forum-composer">
          <div className="forum-review-excerpt">
            <strong>{target?.target?.title || target?.target?.threadTitle}</strong>
            <p>{target?.target?.excerpt}</p>
            <p className="mono" style={{ fontSize: 11 }}>
              {target?.targetType} #{target?.targetId} · {target?.target?.author} · reported as{' '}
              {target ? t(REASON_KEY[target.reason] || 'forum.reportOther') : ''}
            </p>
            {target?.note ? <p>“{target.note}”</p> : null}
          </div>

          <div className="forum-chips">
            {[
              ['none', <X size={13} key="n" />, t('forum.adminActionNone')],
              ['hide', <EyeOff size={13} key="h" />, t('forum.adminActionHide')],
              ['delete', <Trash2 size={13} key="d" />, t('forum.adminActionDelete')]
            ].map(([key, icon, label]) => (
              <button
                key={String(key)}
                type="button"
                className={`forum-chip ${action === key ? 'is-active' : ''}`}
                onClick={() => setAction(key as 'none' | 'hide' | 'delete')}
              >
                {icon as React.ReactNode} {label as string}
              </button>
            ))}
          </div>

          <label className="field">
            <span>Note (shown to the author when removed)</span>
            <textarea
              className="textarea"
              rows={3}
              maxLength={500}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>

          <p className="field-hint">
            <AlertTriangle size={12} /> Every resolution is written to the audit log.
          </p>

          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setTarget(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={resolve} disabled={busy}>
              <Check size={14} /> {busy ? 'Working…' : t('forum.adminResolve')}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
