/**
 * 开发者控制台 API（docs/DEVELOPER.md）。
 *
 * 全部挂在 requireDev 之后。管理员进不来 —— 这正是「开发者账号和管理员账号分开」
 * 的意义：日常运营的人不需要能改别人的密码。
 */
import express from 'express';
import { requireDev } from '../auth.js';
import {
  ROLES,
  accountOverview,
  clearDevice,
  createAccount,
  grantCoins,
  listAccounts,
  resetPassword,
  setRole,
  setStatus
} from '../dev-accounts.js';

const router = express.Router();
router.use(requireDev);

router.get('/accounts', (req, res) => {
  res.json({
    overview: accountOverview(),
    roles: ROLES,
    accounts: listAccounts({
      search: String(req.query.search || '').trim(),
      role: String(req.query.role || ''),
      limit: req.query.limit
    })
  });
});

router.post('/accounts', (req, res) => {
  const result = createAccount(req.user, req.body);
  if (result.error) return res.status(result.status || 400).json({ error: result.error });
  res.status(201).json(result);
});

router.patch('/accounts/:id/role', (req, res) => {
  const result = setRole(req.user, req.params.id, String(req.body?.role || ''));
  if (result.error) return res.status(result.status || 400).json({ error: result.error });
  res.json(result);
});

router.patch('/accounts/:id/status', (req, res) => {
  const result = setStatus(req.user, req.params.id, String(req.body?.status || ''));
  if (result.error) return res.status(result.status || 400).json({ error: result.error });
  res.json(result);
});

router.post('/accounts/:id/password', (req, res) => {
  const result = resetPassword(req.user, req.params.id, req.body?.password);
  if (result.error) return res.status(result.status || 400).json({ error: result.error });
  res.json(result);
});

router.post('/accounts/:id/coins', (req, res) => {
  const result = grantCoins(req.user, req.params.id, req.body?.amount, String(req.body?.reason || ''));
  if (result.error) return res.status(result.status || 400).json({ error: result.error });
  res.json(result);
});

router.post('/accounts/:id/device/clear', (req, res) => {
  const result = clearDevice(req.user, req.params.id);
  if (result.error) return res.status(result.status || 400).json({ error: result.error });
  res.json(result);
});

export default router;
