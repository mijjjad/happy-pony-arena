import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Coins,
  Copy,
  KeyRound,
  Monitor,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  Users
} from 'lucide-react';
import { api, useApi } from '../api';
import type { DevAccount, DevAccountsResponse, UserRole } from '../api';
import { useAuth } from '../auth';
import { deviceId } from '../device';
import { formatDate } from '../format';
import { EmptyState, ErrorState, Modal, Skeleton, useToast } from '../components/UI';
import { useLang } from '../i18n';

/**
 * 开发者控制台（docs/DEVELOPER.md）。
 *
 * 与管理台分开成一个页面、一个接口前缀（/api/dev），因为它们解决的问题不同：
 *   管理台 = 运营（审核比赛、开关赛季、封禁）
 *   开发者 = 账号本身（建号、改角色、发币、设备绑定）
 *
 * 分开的另一个好处是权限能被单独吊销：把一个人的角色从 dev 降成 admin，
 * 他就失去了改别人密码的能力，但仍然能做日常运营。
 */

type Mode =
  | { kind: 'create' }
  | { kind: 'password'; account: DevAccount }
  | { kind: 'coins'; account: DevAccount }
  | { kind: 'role'; account: DevAccount }
  | null;

const ROLE_COPY: Record<UserRole, string> = {
  player: 'Player',
  admin: 'Admin — review, seasons, bans',
  dev: 'Developer — everything on this page too'
};

export function DevConsole() {
  const { t } = useLang();
  const { user, loading: authLoading } = useAuth();
  const toast = useToast();

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [mode, setMode] = useState<Mode>(null);
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState({ username: '', email: '', password: '', role: 'player' as UserRole });
  const [coins, setCoins] = useState('5000');
  const [newRole, setNewRole] = useState<UserRole>('player');

  const query = `/api/dev/accounts?search=${encodeURIComponent(search)}${
    roleFilter ? `&role=${roleFilter}` : ''
  }`;
  const data = useApi<DevAccountsResponse>(user?.isDev ? query : null);
  const reload = () => data.reload();

  const myDevice = (() => {
    try {
      return deviceId();
    } catch {
      return '—';
    }
  })();

  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    try {
      await fn();
      after?.();
      reload();
    } catch (error) {
      toast((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (authLoading) {
    return (
      <section className="section">
        <div className="wrap">
          <Skeleton height={240} />
        </div>
      </section>
    );
  }

  if (!user || !user.isDev) {
    return (
      <section className="section">
        <div className="wrap wrap-narrow">
          <div className="admin-gate">
            <ShieldAlert size={26} />
            <h1>{t('dev.title')}</h1>
            <p>
              This console belongs to developer accounts only. An admin can run the site; only a developer can
              change accounts.
            </p>
            <Link to="/login" className="btn btn-primary">
              {t('nav.signIn')}
            </Link>
          </div>
        </div>
      </section>
    );
  }

  const overview = data.data?.overview;
  const accounts = data.data?.accounts || [];

  const createAccount = () =>
    run(
      () => api.post('/api/dev/accounts', form),
      () => {
        toast(`${form.username} created as ${form.role}.`);
        setMode(null);
        setForm({ username: '', email: '', password: '', role: 'player' });
      }
    );

  const changeRole = (account: DevAccount) =>
    run(
      () => api.patch(`/api/dev/accounts/${account.id}/role`, { role: newRole }),
      () => {
        toast(`${account.username} is now ${newRole}.`);
        setMode(null);
      }
    );

  const resetPassword = (account: DevAccount) =>
    run(
      () => api.post(`/api/dev/accounts/${account.id}/password`, { password: form.password }),
      () => {
        toast(`Password for ${account.username} changed.`);
        setMode(null);
        setForm({ ...form, password: '' });
      }
    );

  const grantCoins = (account: DevAccount) =>
    run(
      () =>
        api.post(`/api/dev/accounts/${account.id}/coins`, {
          amount: Number(coins),
          reason: 'developer console'
        }),
      () => {
        toast(`${coins} coins sent to ${account.username}.`);
        setMode(null);
      }
    );

  const toggleStatus = (account: DevAccount) =>
    run(() =>
      api.patch(`/api/dev/accounts/${account.id}/status`, {
        status: account.status === 'active' ? 'banned' : 'active'
      })
    );

  const clearDevice = (account: DevAccount) =>
    run(() => api.post(`/api/dev/accounts/${account.id}/device/clear`));

  const copyDevice = async () => {
    try {
      await navigator.clipboard.writeText(myDevice);
      toast('Device id copied.');
    } catch {
      toast(myDevice);
    }
  };

  return (
    <>
      <section className="page-head">
        <div className="wrap">
          <div className="eyebrow">{t('dev.eyebrow')}</div>
          <h1 className="page-title">{t('dev.title')}</h1>
          <p className="page-lede">{t('dev.lede')}</p>

          <div className="dev-device">
            <Monitor size={15} />
            <span className="mono dev-device-label">{t('dev.thisDevice')}</span>
            <code className="dev-device-id mono">{myDevice}</code>
            <button type="button" className="btn btn-ghost btn-xs" onClick={copyDevice}>
              <Copy size={12} /> {t('dev.copy')}
            </button>
            {user.deviceLocked ? (
              <span className="dev-device-state is-locked">
                <ShieldCheck size={13} /> {t('dev.bound')}
              </span>
            ) : (
              <span className="dev-device-state">
                <ShieldAlert size={13} /> {t('dev.unbound')}
              </span>
            )}
          </div>
        </div>
      </section>

      <section className="section section-tight">
        <div className="wrap">
          {overview ? (
            <div className="dev-stats">
              <div className="dev-stat">
                <Users size={15} />
                <span className="dev-stat-value mono">{overview.accounts}</span>
                <span className="dev-stat-label">{t('dev.statAccounts')}</span>
              </div>
              <div className="dev-stat">
                <ShieldCheck size={15} />
                <span className="dev-stat-value mono">{overview.devs + overview.admins}</span>
                <span className="dev-stat-label">{t('dev.statStaff')}</span>
              </div>
              <div className="dev-stat">
                <ShieldAlert size={15} />
                <span className="dev-stat-value mono">{overview.banned}</span>
                <span className="dev-stat-label">{t('dev.statBanned')}</span>
              </div>
              <div className="dev-stat">
                <Coins size={15} />
                <span className="dev-stat-value mono">{overview.coins.toLocaleString('en-US')}</span>
                <span className="dev-stat-label">{t('dev.statCoins')}</span>
              </div>
            </div>
          ) : null}

          <div className="admin-panel">
            <div className="panel-head">
              <span className="panel-label">{t('dev.accounts')}</span>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setMode({ kind: 'create' })}>
                <UserPlus size={14} /> {t('dev.newAccount')}
              </button>
            </div>

            <div className="forum-toolbar" style={{ marginTop: 0, marginBottom: 14 }}>
              <label className="forum-search">
                <Search size={15} />
                <input
                  value={search}
                  placeholder={t('dev.searchPh')}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </label>
              <select className="select select-sm" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
                <option value="">{t('dev.allRoles')}</option>
                <option value="dev">dev</option>
                <option value="admin">admin</option>
                <option value="player">player</option>
              </select>
            </div>

            {data.error ? <ErrorState message={data.error} /> : null}
            {data.loading ? <Skeleton height={260} /> : null}

            {!data.loading && accounts.length === 0 ? (
              <EmptyState title="No accounts matched" text="Try a different search or role." />
            ) : null}

            {!data.loading && accounts.length > 0 ? (
              <div className="table-wrap">
                <table className="ladder-table dev-table">
                  <thead>
                    <tr>
                      <th>{t('dev.colAccount')}</th>
                      <th>{t('dev.colRole')}</th>
                      <th className="num">{t('dev.colCoins')}</th>
                      <th>{t('dev.colDevice')}</th>
                      <th>{t('dev.colCreated')}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {accounts.map((account) => (
                      <tr key={account.id} className={account.status === 'banned' ? 'is-banned' : ''}>
                        <td>
                          <div className="dev-account">
                            <span className="dev-account-name">{account.username}</span>
                            <span className="mono dev-account-email">{account.email || '—'}</span>
                          </div>
                        </td>
                        <td>
                          <span className={`dev-role dev-role-${account.role}`}>{account.role}</span>
                          {account.status === 'banned' ? (
                            <span className="dev-role dev-role-banned">{t('dev.banned')}</span>
                          ) : null}
                          {account.isDemo ? <span className="dev-role dev-role-demo">demo</span> : null}
                        </td>
                        <td className="num mono">{account.coins.toLocaleString('en-US')}</td>
                        <td>
                          {account.deviceLocked ? (
                            <span className="mono dev-device-tag">{account.deviceId}</span>
                          ) : (
                            <span className="mono dev-device-tag is-open">{t('dev.unbound')}</span>
                          )}
                        </td>
                        <td className="mono dev-date">{formatDate(account.createdAt)}</td>
                        <td>
                          <div className="dev-actions">
                            <button
                              type="button"
                              className="btn btn-xs btn-ghost"
                              onClick={() => {
                                setNewRole(account.role);
                                setMode({ kind: 'role', account });
                              }}
                              disabled={account.isDemo || account.id === user.id}
                            >
                              <ShieldCheck size={12} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-xs btn-ghost"
                              onClick={() => {
                                setForm({ ...form, password: '' });
                                setMode({ kind: 'password', account });
                              }}
                              disabled={account.isDemo}
                            >
                              <KeyRound size={12} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-xs btn-ghost"
                              onClick={() => {
                                setCoins('5000');
                                setMode({ kind: 'coins', account });
                              }}
                            >
                              <Coins size={12} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-xs btn-ghost"
                              onClick={() => toggleStatus(account)}
                              disabled={account.isDemo || account.id === user.id}
                            >
                              {account.status === 'active' ? t('dev.suspend') : t('dev.restore')}
                            </button>
                            {account.deviceLocked ? (
                              <button type="button" className="btn btn-xs btn-ghost" onClick={() => clearDevice(account)}>
                                {t('dev.releaseDevice')}
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>

          <p className="dev-rule-note">
            <ShieldAlert size={13} /> {t('dev.ruleNote')}
          </p>
        </div>
      </section>

      {/* 建号 */}
      <Modal open={mode?.kind === 'create'} title={t('dev.newAccount')} onClose={() => setMode(null)}>
        <div className="forum-composer">
          <label className="field">
            <span>{t('dev.username')}</span>
            <input
              className="input"
              value={form.username}
              onChange={(e) => setForm({ ...form, username: e.target.value })}
              placeholder="3-18 letters, numbers, underscores"
            />
          </label>
          <label className="field">
            <span>{t('dev.email')}</span>
            <input
              className="input"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="you@example.com"
            />
          </label>
          <label className="field">
            <span>{t('dev.password')}</span>
            <input
              className="input"
              type="text"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              placeholder="At least 8 characters"
            />
            <span className="field-hint">{t('dev.passwordHint')}</span>
          </label>
          <label className="field">
            <span>{t('dev.role')}</span>
            <select
              className="select"
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value as UserRole })}
            >
              {(data.data?.roles || ['player', 'admin', 'dev']).map((role) => (
                <option key={role} value={role}>
                  {ROLE_COPY[role] || role}
                </option>
              ))}
            </select>
          </label>
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setMode(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={createAccount}
              disabled={busy || form.username.length < 3 || form.password.length < 8}
            >
              {busy ? '…' : t('dev.create')}
            </button>
          </div>
        </div>
      </Modal>

      {/* 改角色 */}
      <Modal
        open={mode?.kind === 'role'}
        title={mode?.kind === 'role' ? `Role — ${mode.account.username}` : ''}
        onClose={() => setMode(null)}
      >
        <div className="forum-composer">
          <p className="modal-text">
            Admin can run the site. Developer can also create accounts, reset passwords, grant coins and release
            device locks.
          </p>
          <div className="forum-chips">
            {(data.data?.roles || ['player', 'admin', 'dev']).map((role) => (
              <button
                key={role}
                type="button"
                className={`forum-chip ${newRole === role ? 'is-active' : ''}`}
                onClick={() => setNewRole(role)}
              >
                {role}
              </button>
            ))}
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setMode(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => mode?.kind === 'role' && changeRole(mode.account)}
            >
              {t('dev.apply')}
            </button>
          </div>
        </div>
      </Modal>

      {/* 改密码 */}
      <Modal
        open={mode?.kind === 'password'}
        title={mode?.kind === 'password' ? `Password — ${mode.account.username}` : ''}
        onClose={() => setMode(null)}
      >
        <div className="forum-composer">
          <label className="field">
            <span>{t('dev.newPassword')}</span>
            <input
              className="input"
              type="text"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              placeholder="At least 8 characters"
            />
            <span className="field-hint">{t('dev.passwordHint')}</span>
          </label>
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setMode(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || form.password.length < 8}
              onClick={() => mode?.kind === 'password' && resetPassword(mode.account)}
            >
              {t('dev.apply')}
            </button>
          </div>
        </div>
      </Modal>

      {/* 发币 */}
      <Modal
        open={mode?.kind === 'coins'}
        title={mode?.kind === 'coins' ? `Coins — ${mode.account.username}` : ''}
        onClose={() => setMode(null)}
      >
        <div className="forum-composer">
          <p className="modal-text">
            Coins buy cosmetics only. They never touch ELO, ranks or matchmaking, so granting them cannot make a
            test account unfair.
          </p>
          <label className="field">
            <span>{t('dev.amount')}</span>
            <input className="input" value={coins} onChange={(e) => setCoins(e.target.value)} />
          </label>
          <div className="forum-chips">
            {['1000', '5000', '25000', '100000'].map((value) => (
              <button key={value} type="button" className="forum-chip" onClick={() => setCoins(value)}>
                +{Number(value).toLocaleString('en-US')}
              </button>
            ))}
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setMode(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !Number(coins)}
              onClick={() => mode?.kind === 'coins' && grantCoins(mode.account)}
            >
              {t('dev.grant')}
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
