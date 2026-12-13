import { lazy, Suspense } from 'react';
import { HashRouter, Routes, Route } from 'react-router-dom';
import { Header } from './components/common/Header';
import { HomePage } from './pages/HomePage';
import { IndustriesPage } from './pages/IndustriesPage';
import { IndustryMapPage } from './pages/IndustryMapPage';
import { ComingSoonPage } from './pages/ComingSoonPage';
import { ComparePage } from './pages/ComparePage';
import { RankingPage } from './pages/RankingPage';
import { WorldPage } from './pages/WorldPage';
import { IndustryStatsPage } from './pages/IndustryStatsPage';
import { UpdatesPage } from './pages/UpdatesPage';

// 管理者用ツールは開発サーバー（npm run admin）のときだけ読み込む。
// 公開用のビルドでは import.meta.env.DEV が false になり、この読み込み自体が取り除かれる。
const AdminApp = import.meta.env.DEV ? lazy(() => import('./admin/AdminApp')) : null;

export function App() {
  return (
    <HashRouter>
      <div className="h-full flex flex-col">
        <Header />
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/industries" element={<IndustriesPage />} />
          <Route path="/industry/:industryId" element={<IndustryMapPage />} />
          <Route path="/industry/:industryId/field/:fieldId" element={<IndustryMapPage />} />
          <Route path="/industry/:industryId/stats" element={<IndustryStatsPage />} />
          <Route path="/world" element={<WorldPage />} />
          <Route path="/compare" element={<ComparePage />} />
          <Route path="/ranking" element={<RankingPage />} />
          <Route path="/updates" element={<UpdatesPage />} />
          <Route path="/favorites" element={<ComingSoonPage title="お気に入り・閲覧履歴" stage="第10段階" />} />
          {AdminApp && (
            <Route
              path="/admin/*"
              element={
                <Suspense fallback={<main className="flex-1 grid place-items-center text-muted">読み込み中…</main>}>
                  <AdminApp />
                </Suspense>
              }
            />
          )}
          <Route path="*" element={<ComingSoonPage title="ページが見つかりません" />} />
        </Routes>
      </div>
    </HashRouter>
  );
}
