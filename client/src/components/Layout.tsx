import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { LogOut, Menu, Shield, X } from 'lucide-react';
import { useApi } from '../api';
import type { TourneyConfig, TourneyMeResponse } from '../api';
import { useAuth } from '../auth';
import { useLang } from '../i18n';
import { BrandMark, VoxelAvatar } from './Voxel';
import { useServerHealth } from '../health';

const NAV = [
  { to: '/arena', key: 'nav.arena' },
  { to: '/ladder', key: 'nav.ladder' },
  { to: '/matches', key: 'nav.matches' },
  { to: '/forum', key: 'nav.forum' },
  { to: '/shop', key: 'nav.shop' },
  { to: '/client', key: 'nav.client' },
  { to: '/rules', key: 'nav.rules' }
];

export function Layout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const { t, lang, toggle } = useLang();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const health = useServerHealth();

  // 顶栏分数必须来自锦赛积分（tourney_ratings），不能再用旧 5v5 的 ratings。
  const tourney = useApi<TourneyMeResponse>(user ? '/api/tourney/me' : null);
  const cfg = useApi<TourneyConfig>('/api/tourney/config');
  const tp = tourney.data?.profile ?? null;
  const ranked = Boolean(tp?.placementDone);
  const chipElo = ranked ? tp?.elo : null;
  const chipTier = ranked ? tp?.tier : null;
  const chipTitle = ranked
    ? `${chipTier?.name ?? 'Ranked'} · ${chipElo} ELO`
    : t('arena.placementTitle');
  const detectLabel =
    cfg.data?.detectMode === 'mode-id' ? t('arena.detectModeId') : t('arena.detectTrophy');

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  const signOut = async () => {
    await logout();
  };

  return (
    <div className="shell">
      <div className="atmos" aria-hidden="true" />

      {health.state === 'down' ? (
        <div className="server-banner" role="status" aria-live="polite">
          <span className="server-banner-dot" aria-hidden="true" />
          <span className="server-banner-text">{t('net.down')}</span>
          <button type="button" className="server-banner-retry mono" onClick={() => void health.checkNow()}>
            {t('net.retry')}
          </button>
        </div>
      ) : null}

      <header className="nav">
        <div className="nav-inner">
          <Link to="/" className="brand" aria-label="Happy Pony Arena home">
            <BrandMark size={40} />
            <span className="brand-type">
              <strong>Happy Pony Arena</strong>
              <small>{t('brand.tagline')}</small>
            </span>
          </Link>

          <nav className="nav-links" aria-label="Primary">
            {NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`}
              >
                {t(item.key)}
              </NavLink>
            ))}
            {user?.isStaff ? (
              <NavLink to="/admin" className={({ isActive }) => `nav-link nav-admin ${isActive ? 'is-active' : ''}`}>
                {t('nav.admin')}
              </NavLink>
            ) : null}
            {user?.isDev ? (
              <NavLink to="/dev" className={({ isActive }) => `nav-link nav-admin ${isActive ? 'is-active' : ''}`}>
                {t('nav.dev')}
              </NavLink>
            ) : null}
          </nav>

          <div className="nav-actions">
            <button
              type="button"
              className="lang-toggle"
              onClick={toggle}
              title={t('lang.title')}
              aria-label={t('lang.title')}
            >
              {lang === 'en' ? 'EN' : '中文'}
            </button>

            {user ? (
              <>
                <Link to="/arena" className="btn btn-sm btn-primary nav-submit">
                  {t('nav.startScoring')}
                </Link>
                <Link to={`/players/${user.username}`} className="user-chip" title={chipTitle}>
                  <VoxelAvatar username={user.username} size={26} />
                  <span className="user-chip-name">{user.username}</span>
                  <span
                    className={`user-chip-elo mono${ranked ? '' : ' is-unranked'}`}
                    style={ranked ? { color: chipTier?.color } : undefined}
                  >
                    {ranked ? chipElo : t('common.unranked')}
                  </span>
                </Link>
                <button
                  type="button"
                  className="icon-btn nav-signout"
                  onClick={signOut}
                  aria-label={t('nav.signOut')}
                  title={t('nav.signOut')}
                >
                  <LogOut size={16} />
                </button>
              </>
            ) : (
              <>
                <Link to="/login" className="nav-signin">
                  {t('nav.signIn')}
                </Link>
                <Link to="/register" className="btn btn-sm btn-primary">
                  {t('nav.createProfile')}
                </Link>
              </>
            )}
            <button
              type="button"
              className="nav-toggle icon-btn"
              onClick={() => setOpen((value) => !value)}
              aria-label={open ? t('nav.closeMenu') : t('nav.openMenu')}
              aria-expanded={open}
            >
              {open ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>
        </div>

        {open ? (
          <div className="nav-mobile">
            {NAV.map((item) => (
              <NavLink key={item.to} to={item.to} className="nav-mobile-link">
                {t(item.key)}
              </NavLink>
            ))}
            {user?.isStaff ? (
              <NavLink to="/admin" className="nav-mobile-link">
                {t('nav.adminConsole')}
              </NavLink>
            ) : null}
            {user?.isDev ? (
              <NavLink to="/dev" className="nav-mobile-link">
                {t('nav.dev')}
              </NavLink>
            ) : null}
            {user ? (
              <>
                <NavLink to={`/players/${user.username}`} className="nav-mobile-link">
                  {t('nav.profileOf', { name: user.username })}
                </NavLink>
                <NavLink to="/arena" className="nav-mobile-link">
                  {t('nav.startScoring')}
                </NavLink>
                <button type="button" className="nav-mobile-link nav-mobile-signout" onClick={signOut}>
                  {t('nav.signOut')}
                </button>
              </>
            ) : (
              <>
                <NavLink to="/login" className="nav-mobile-link">
                  {t('nav.signIn')}
                </NavLink>
                <NavLink to="/register" className="nav-mobile-link">
                  {t('nav.createProfile')}
                </NavLink>
              </>
            )}
          </div>
        ) : null}
      </header>

      <main className="page">{children}</main>

      <footer className="footer">
        <div className="footer-top">
          <div className="footer-brand">
            <div className="brand">
              <BrandMark size={32} />
              <span className="brand-type">
                <strong>Happy Pony Arena</strong>
                <small>{t('brand.tagline')}</small>
              </span>
            </div>
            <p>{t('nav.footerBlurb')}</p>
          </div>

          <div className="footer-col">
            <span className="footer-col-title">{t('footer.platform')}</span>
            <Link to="/arena">{t('nav.arena')}</Link>
            <Link to="/ladder">{t('footer.globalLadder')}</Link>
            <Link to="/seasons">{t('footer.seasons')}</Link>
            <Link to="/hall-of-fame">{t('footer.hall')}</Link>
            <Link to="/client">{t('footer.desktopClient')}</Link>
            <Link to="/rules">{t('footer.scoringRules')}</Link>
          </div>

          <div className="footer-col">
            <span className="footer-col-title">{t('footer.account')}</span>
            <Link to="/register">{t('nav.createProfile')}</Link>
            <Link to="/login">{t('nav.signIn')}</Link>
            <Link to="/arena">{t('nav.startScoring')}</Link>
            {/* 创始者档案指向平台所有者本人。原名 Pony 是初始管理员占位，
                所有者已改用 PolokLOL 作为自己的账号。 */}
            <Link to="/players/PolokLOL">{t('footer.founderProfile')}</Link>
          </div>

          <div className="footer-col footer-status">
            <span className="footer-col-title">{t('footer.dataStatus')}</span>
            <span className="footer-status-line">
              <Shield size={13} /> {t('footer.registry')}
            </span>
            <span className="footer-status-line is-pending">
              {t('footer.detection', { mode: detectLabel })}
            </span>
          </div>
        </div>

        <div className="footer-bottom">
          <span>{t('footer.legal')}</span>
          <span className="mono footer-build" title={__HPA_BUILT_AT__}>
            {t('footer.builtBy')} · v{__HPA_VERSION__} ·{' '}
            {new Date(__HPA_BUILT_AT__).toLocaleString('en-GB', {
              day: '2-digit',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit'
            })}
          </span>
        </div>
      </footer>
    </div>
  );
}
