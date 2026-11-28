/**
 * 论坛 HTTP 层（docs/ROADMAP.md 阶段 7）。
 *
 * 这一层只做三件事：读参数、调 server/forum.js、把结果变成状态码。
 * 不在这里写规则 —— 规则写在 core 里，任何入口都走同一份判断。
 */
import express from 'express';
import { currentUser, requireAuth, requireAdmin } from '../auth.js';
import {
  ADMIN_ONLY_CATEGORIES,
  FORUM_CATEGORIES,
  NEW_ACCOUNT_CATEGORY
} from '../schema-forum.js';
import {
  BODY_MAX,
  NOTE_MAX,
  POST_LIMIT,
  REPORT_REASONS,
  THREAD_LIMIT,
  TITLE_MAX,
  blockSummary,
  blockUser,
  categoryCounts,
  createReply,
  createThread,
  deletePost,
  deleteThread,
  editPost,
  editThread,
  getThread,
  hiddenThreads,
  isAdmin,
  listBlocks,
  listReports,
  listThreads,
  lockThread,
  newAccountGate,
  openReportCount,
  pinThread,
  replyQuota,
  reportContent,
  resolveReport,
  threadQuota,
  unblockUser
} from '../forum.js';

const router = express.Router();

/* ------------------------------------------------------------------ */
/* 公开读                                                              */
/* ------------------------------------------------------------------ */

router.get('/meta', (req, res) => {
  const viewer = currentUser(req);
  const { counts, total } = categoryCounts(viewer);
  res.json({
    categories: FORUM_CATEGORIES,
    adminOnlyCategories: ADMIN_ONLY_CATEGORIES,
    counts,
    total,
    limits: {
      titleMax: TITLE_MAX,
      bodyMax: BODY_MAX,
      noteMax: NOTE_MAX,
      threadLimit: THREAD_LIMIT,
      postLimit: POST_LIMIT
    },
    reasons: REPORT_REASONS,
    viewer: viewer
      ? {
          id: viewer.id,
          isAdmin: isAdmin(viewer),
          newAccount: newAccountGate(viewer),
          newAccountCategory: NEW_ACCOUNT_CATEGORY,
          threadQuota: threadQuota(viewer),
          replyQuota: replyQuota(viewer)
        }
      : null
  });
});

router.get('/threads', (req, res) => {
  const viewer = currentUser(req);
  const result = listThreads({
    category: String(req.query.category || ''),
    page: req.query.page,
    pageSize: req.query.pageSize,
    sort: String(req.query.sort || 'active'),
    q: String(req.query.q || '').trim().slice(0, 80),
    viewer
  });
  res.json(result);
});

router.get('/threads/:id', (req, res) => {
  const viewer = currentUser(req);
  const result = getThread(req.params.id, viewer);
  if (result.error) return res.status(result.status || 400).json({ error: result.error });
  res.json(result);
});

/* ------------------------------------------------------------------ */
/* 写                                                                  */
/* ------------------------------------------------------------------ */

router.post('/threads', requireAuth, (req, res) => {
  const result = createThread(req.user, req.body);
  if (result.error) return res.status(result.status || 400).json({ error: result.error });
  res.status(201).json(result);
});

router.patch('/threads/:id', requireAuth, (req, res) => {
  const result = editThread(req.user, req.params.id, req.body);
  if (result.error) return res.status(result.status || 400).json({ error: result.error });
  res.json(result);
});

router.delete('/threads/:id', requireAuth, (req, res) => {
  const result = deleteThread(req.user, req.params.id);
  if (result.error) return res.status(result.status || 400).json({ error: result.error });
  res.json(result);
});

router.post('/threads/:id/replies', requireAuth, (req, res) => {
  const result = createReply(req.user, req.params.id, req.body);
  if (result.error) return res.status(result.status || 400).json({ error: result.error });
  res.status(201).json(result);
});

router.patch('/posts/:id', requireAuth, (req, res) => {
  const result = editPost(req.user, req.params.id, req.body);
  if (result.error) return res.status(result.status || 400).json({ error: result.error });
  res.json(result);
});

router.delete('/posts/:id', requireAuth, (req, res) => {
  const result = deletePost(req.user, req.params.id);
  if (result.error) return res.status(result.status || 400).json({ error: result.error });
  res.json(result);
});

router.post('/threads/:id/pin', requireAuth, (req, res) => {
  const result = pinThread(req.user, req.params.id, Boolean(req.body?.pinned));
  if (result.error) return res.status(result.status || 400).json({ error: result.error });
  res.json(result);
});

router.post('/threads/:id/lock', requireAuth, (req, res) => {
  const result = lockThread(req.user, req.params.id, Boolean(req.body?.locked));
  if (result.error) return res.status(result.status || 400).json({ error: result.error });
  res.json(result);
});

/* ------------------------------------------------------------------ */
/* 举报                                                                */
/* ------------------------------------------------------------------ */

router.post('/reports', requireAuth, (req, res) => {
  const result = reportContent(req.user, req.body);
  if (result.error) return res.status(result.status || 400).json({ error: result.error });
  res.status(result.duplicate ? 200 : 201).json(result);
});

/* ------------------------------------------------------------------ */
/* 屏蔽（私人设置，不需要管理员）                                        */
/* ------------------------------------------------------------------ */

router.get('/blocks', requireAuth, (req, res) => {
  res.json({ blocks: listBlocks(req.user) });
});

router.post('/blocks/:userId', requireAuth, (req, res) => {
  const result = blockUser(req.user, req.params.userId);
  if (result.error) return res.status(result.status || 400).json({ error: result.error });
  res.json(result);
});

router.delete('/blocks/:userId', requireAuth, (req, res) => {
  res.json(unblockUser(req.user, req.params.userId));
});

/* ------------------------------------------------------------------ */
/* 管理端：内容审核                                                     */
/* ------------------------------------------------------------------ */

router.get('/reports', requireAdmin, (req, res) => {
  res.json(listReports({ status: String(req.query.status || 'open'), page: req.query.page }));
});

router.post('/reports/:id/resolve', requireAdmin, (req, res) => {
  const result = resolveReport(req.user, req.params.id, req.body);
  if (result.error) return res.status(result.status || 400).json({ error: result.error });
  res.json(result);
});

router.get('/moderation', requireAdmin, (req, res) => {
  res.json({
    open: openReportCount(),
    hidden: hiddenThreads(20),
    blocked: blockSummary()
  });
});

export default router;
