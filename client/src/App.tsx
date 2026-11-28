import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth';
import { ToastProvider } from './components/UI';
import { Layout } from './components/Layout';
import { Landing } from './pages/Landing';
import { Leaderboard } from './pages/Leaderboard';
import { Seasons } from './pages/Seasons';
import { SeasonDetail } from './pages/SeasonDetail';
import { HallOfFame } from './pages/HallOfFame';
import { Matches } from './pages/Matches';
import { MatchDetail } from './pages/MatchDetail';
import { Profile } from './pages/Profile';
import { Rules } from './pages/Rules';
import { ClientPage } from './pages/ClientPage';
import { Shop } from './pages/Shop';
import { Forum } from './pages/Forum';
import { ThreadDetail } from './pages/ThreadDetail';
import { ForumBlocks } from './pages/ForumBlocks';
import { DevConsole } from './pages/DevConsole';
import { Arena } from './pages/Arena';
import { Admin } from './pages/Admin';
import { AuthPage } from './pages/AuthPage';
import { useLang } from './i18n';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [pathname]);
  return null;
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <section className="section">
        <div className="wrap">
          <div className="page-loading mono">LOADING SESSION…</div>
        </div>
      </section>
    );
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}

function NotFound() {
  const { t } = useLang();
  return (
    <section className="section">
      <div className="wrap wrap-narrow">
        <div className="not-found">
          <span className="not-found-code mono">404</span>
          <h1>{t('nf.title')}</h1>
          <p>{t('nf.text')}</p>
          <Link to="/ladder" className="btn btn-primary">
            {t('nf.back')}
          </Link>
        </div>
      </div>
    </section>
  );
}

export function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <BrowserRouter>
          <ScrollToTop />
          <Layout>
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/arena" element={<Arena />} />
              <Route path="/login" element={<AuthPage mode="login" />} />
              <Route path="/register" element={<AuthPage mode="register" />} />
              <Route path="/ladder" element={<Leaderboard />} />
              <Route path="/seasons" element={<Seasons />} />
              <Route path="/seasons/:id" element={<SeasonDetail />} />
              <Route path="/hall-of-fame" element={<HallOfFame />} />
              <Route path="/matches" element={<Matches />} />
              <Route path="/matches/:id" element={<MatchDetail />} />
              <Route path="/players/:username" element={<Profile />} />
              <Route path="/rules" element={<Rules />} />
              <Route path="/client" element={<ClientPage />} />
              <Route path="/shop" element={<Shop />} />
              <Route path="/forum" element={<Forum />} />
              <Route path="/forum/blocks" element={<ForumBlocks />} />
              <Route path="/forum/:id" element={<ThreadDetail />} />
              {/* 手动提交战队战绩已被官方锦标赛自动计分取代。旧路由保留重定向，避免书签 404。 */}
              <Route path="/submit" element={<Navigate to="/arena" replace />} />
              <Route
                path="/dev"
                element={
                  <RequireAuth>
                    <DevConsole />
                  </RequireAuth>
                }
              />
              <Route
                path="/admin"
                element={
                  <RequireAuth>
                    <Admin />
                  </RequireAuth>
                }
              />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Layout>
        </BrowserRouter>
      </ToastProvider>
    </AuthProvider>
  );
}
