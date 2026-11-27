import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowUpRight, LockKeyhole, ShieldCheck, Swords, Trophy } from 'lucide-react';
import { useAuth } from '../auth';
import { useLang } from '../i18n';
import { useToast } from '../components/UI';
import { BrandMark } from '../components/Voxel';

const POINTS = [
  { icon: Swords, titleKey: 'auth.point1Title', textKey: 'auth.point1Text' },
  { icon: Trophy, titleKey: 'auth.point2Title', textKey: 'auth.point2Text' },
  { icon: ShieldCheck, titleKey: 'auth.point3Title', textKey: 'auth.point3Text' }
];

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const { login, register } = useAuth();
  const { t } = useLang();
  const toast = useToast();
  const navigate = useNavigate();

  const [identifier, setIdentifier] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const isLogin = mode === 'login';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!isLogin) {
      if (password !== confirm) {
        setError(t('auth.errMismatch'));
        return;
      }
      if (password.length < 8) {
        setError(t('auth.errShort'));
        return;
      }
    }

    setBusy(true);
    try {
      const data = isLogin ? await login(identifier.trim(), password) : await register(username.trim(), email.trim(), password);
      if (data.user) {
        toast(isLogin ? t('auth.okSignedIn') : t('auth.okCreated'));
        navigate(`/players/${data.user.username}`);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-shell">
      <div className="auth-side">
        <div className="auth-side-inner">
          <span className="auth-brand">
            <BrandMark size={30} />
            <span className="mono">{t('auth.kicker')}</span>
          </span>
          <h1 className="auth-title">
            {t('auth.titleA')}
            <br />
            <span className="accent">{t('auth.titleB')}</span>
          </h1>
          <p className="auth-lede">{t('auth.lede')}</p>
          <div className="auth-points">
            {POINTS.map((point) => {
              const Icon = point.icon;
              return (
                <div className="auth-point" key={point.titleKey}>
                  <Icon size={17} />
                  <div>
                    <span className="auth-point-title">{t(point.titleKey)}</span>
                    <span className="auth-point-text">{t(point.textKey)}</span>
                  </div>
                </div>
              );
            })}
          </div>
          <span className="auth-foot mono">{t('auth.foot')}</span>
        </div>
      </div>

      <div className="auth-form-side">
        <div className="auth-card">
          <div className="auth-card-head">
            <span className="panel-label">{isLogin ? t('auth.headLogin') : t('auth.headRegister')}</span>
            <LockKeyhole size={15} />
          </div>

          <h2 className="auth-card-title">{isLogin ? t('auth.titleLogin') : t('auth.titleRegister')}</h2>

          <form onSubmit={submit} className="auth-form">
            {isLogin ? (
              <label className="field">
                <span>{t('auth.labelIdentifier')}</span>
                <input
                  className="input"
                  autoComplete="username"
                  value={identifier}
                  onChange={(event) => setIdentifier(event.target.value)}
                  placeholder={t('auth.phIdentifier')}
                  required
                />
              </label>
            ) : (
              <>
                <label className="field">
                  <span>{t('auth.labelUsername')}</span>
                  <input
                    className="input"
                    autoComplete="username"
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    placeholder={t('auth.phUsername')}
                    required
                  />
                </label>
                <label className="field">
                  <span>{t('auth.labelEmail')}</span>
                  <input
                    className="input"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder={t('auth.phEmail')}
                    required
                  />
                </label>
              </>
            )}

            <label className="field">
              <span>{t('auth.labelPassword')}</span>
              <input
                className="input"
                type="password"
                autoComplete={isLogin ? 'current-password' : 'new-password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={isLogin ? t('auth.phPassword') : t('auth.phPasswordNew')}
                required
              />
            </label>

            {!isLogin ? (
              <label className="field">
                <span>{t('auth.labelConfirm')}</span>
                <input
                  className="input"
                  type="password"
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                  required
                />
              </label>
            ) : null}

            {error ? (
              <div className="form-error">
                {error}
                {!isLogin && /already/i.test(error) ? (
                  <>
                    {' '}
                    <Link to="/login" className="form-error-link">
                      {t('auth.signInInstead')}
                    </Link>
                  </>
                ) : null}
              </div>
            ) : null}

            <button type="submit" className="btn btn-primary btn-lg auth-submit" disabled={busy}>
              {busy ? t('auth.busy') : isLogin ? t('auth.submitLogin') : t('auth.submitRegister')}{' '}
              <ArrowUpRight size={15} />
            </button>
          </form>

          <div className="auth-switch">
            {isLogin ? (
              <>
                <span>{t('auth.noAccount')}</span>
                <Link to="/register">{t('nav.createProfile')}</Link>
              </>
            ) : (
              <>
                <span>{t('auth.alreadyRated')}</span>
                <Link to="/login">{t('nav.signIn')}</Link>
              </>
            )}
          </div>

          {!isLogin ? (
            <p className="auth-terms">
              {t('auth.termsBefore')}
              <Link to="/rules">{t('auth.termsRules')}</Link>
              {t('auth.termsAfter')}
            </p>
          ) : null}
        </div>

        <div className="auth-demo-note mono">
          <span>{t('auth.demoNote')}</span>
          <Link to="/ladder">{t('auth.browse')}</Link>
        </div>
      </div>
    </div>
  );
}
