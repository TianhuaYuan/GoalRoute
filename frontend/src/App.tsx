import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { AppShell } from './components/AppShell';
import { PageLoadBoundary } from './components/PageLoadBoundary';
import { LoginPage } from './pages/LoginPage';
import { useDemoSession } from './session';
import { IS_API } from './data/source';

const BoardPage = lazy(() => import('./pages/BoardPage').then(module => ({ default: module.BoardPage })));
const GoalShell = lazy(() => import('./components/GoalShell').then(module => ({ default: module.GoalShell })));
const ExecutionPage = lazy(() => import('./pages/ExecutionPage').then(module => ({ default: module.ExecutionPage })));
const GoalDetailPage = lazy(() => import('./pages/GoalDetailPage').then(module => ({ default: module.GoalDetailPage })));
const GoalNewPage = lazy(() => import('./pages/GoalNewPage').then(module => ({ default: module.GoalNewPage })));
const GoalsPage = lazy(() => import('./pages/GoalsPage').then(module => ({ default: module.GoalsPage })));
const PlanningPage = lazy(() => import('./pages/PlanningPage').then(module => ({ default: module.PlanningPage })));
const TasksPage = lazy(() => import('./pages/TasksPage').then(module => ({ default: module.TasksPage })));
const TodayPage = lazy(() => import('./pages/TodayPage').then(module => ({ default: module.TodayPage })));
const AssistantHomePage = lazy(() => import('./pages/AssistantHomePage').then(module => ({ default: module.AssistantHomePage })));
const CalendarPage = lazy(() => import('./pages/CalendarPage').then((module) => ({ default: module.CalendarPage })));
const DashboardPage = lazy(() => import('./pages/DashboardPage').then((module) => ({ default: module.DashboardPage })));
const ProposalHistoryPage = lazy(() =>
  import('./pages/ProposalHistoryPage').then((module) => ({ default: module.ProposalHistoryPage })),
);
const AgentSessionsPage = lazy(() =>
  import('./pages/AgentSessionsPage').then((module) => ({ default: module.AgentSessionsPage })),
);
const GeneralSessionsPage = lazy(() =>
  import('./pages/AgentSessionsPage').then((module) => ({ default: module.GeneralSessionsPage })),
);
const StyleGuidePage = lazy(() =>
  import('./pages/StyleGuidePage').then((module) => ({ default: module.StyleGuidePage })),
);
const ModelSettingsPage = lazy(() =>
  import('./pages/ModelSettingsPage').then((module) => ({ default: module.ModelSettingsPage })),
);
const V2WorkspacePreview = lazy(() =>
  import('./features/workspace/V2AppShell').then((module) => ({ default: module.V2WorkspacePreview })),
);

/** 样张页只在开发构建或显式 ?dev=1 时挂载，生产默认不可见 */
const showStyleGuide = import.meta.env.DEV || new URLSearchParams(window.location.search).get('dev') === '1';

function LoadingBlock({ label }: { label: string }) {
  return (
    <div role="status" aria-live="polite" className="mx-auto flex max-w-[420px] flex-col gap-3 py-16">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="h-1.5 w-full overflow-hidden rounded-full bg-border">
        <span className="block h-full w-1/3 animate-pulse rounded-full bg-primary" />
      </span>
    </div>
  );
}

function HomeGate() {
  const { entered, checking, mode } = useDemoSession();
  if (checking) return <LoadingBlock label="正在检查会话" />;
  return <Navigate to={entered ? (mode === 'api' ? '/assistant/chat' : '/today') : '/login'} replace />;
}

function RequireSession() {
  const { entered, checking } = useDemoSession();
  const location = useLocation();
  if (checking) return <LoadingBlock label="正在检查会话" />;
  if (!entered) return <Navigate to="/login" replace state={{ from: location }} />;
  return <AppShell />;
}

/** 接口构建下 `/v2` 需要登录会话；未登录先去登录页，登录后回到 `/v2`。 */
function V2Route() {
  const { entered, checking } = useDemoSession();
  if (checking) return <LoadingBlock label="正在检查会话" />;
  if (IS_API && !entered) {
    return <Navigate to="/login" replace state={{ from: { pathname: '/v2' } }} />;
  }
  return (
    <Suspense fallback={<LoadingBlock label="正在打开 v2 空间星图工作台" />}>
      <V2WorkspacePreview />
    </Suspense>
  );
}

function LaterPage({ children }: { children: ReactNode }) {
  const location = useLocation();
  const { mode } = useDemoSession();
  const home = mode === 'api' ? '/assistant/chat' : '/assistant';
  return <PageLoadBoundary key={location.pathname} returnTo={location.pathname === home ? undefined : home}><Suspense fallback={<LoadingBlock label="正在打开页面" />}>{children}</Suspense></PageLoadBoundary>;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/v2"
        element={<V2Route />}
      />
      <Route element={<RequireSession />}>
        <Route path="/assistant" element={<LaterPage><AssistantHomePage /></LaterPage>} />
        <Route path="/assistant/chat" element={<LaterPage><GeneralSessionsPage /></LaterPage>} />
        <Route path="/today" element={<LaterPage><TodayPage /></LaterPage>} />
        <Route path="/goals" element={<LaterPage><GoalsPage /></LaterPage>} />
        <Route path="/goals/new" element={<LaterPage><GoalNewPage /></LaterPage>} />
        {/* 目标外框（H1 / 操作簇 / 元信息 / 六 tab）由 GoalShell 统一承担，子页只放内容 */}
        <Route path="/goals/:goalId" element={<PageLoadBoundary returnTo="/goals"><Suspense fallback={<LoadingBlock label="正在打开目标" />}><GoalShell /></Suspense></PageLoadBoundary>}>
          <Route index element={<LaterPage><GoalDetailPage /></LaterPage>} />
          <Route path="tasks" element={<LaterPage><TasksPage /></LaterPage>} />
          <Route path="board" element={<LaterPage><BoardPage /></LaterPage>} />
          <Route path="execution" element={<LaterPage><ExecutionPage /></LaterPage>} />
          <Route path="planning" element={<LaterPage><PlanningPage /></LaterPage>} />
          <Route
            path="proposals"
            element={
              <LaterPage>
                <ProposalHistoryPage />
              </LaterPage>
            }
          />
          <Route
            path="sessions"
            element={
              <LaterPage>
                <AgentSessionsPage />
              </LaterPage>
            }
          />
          <Route
            path="calendar"
            element={
              <LaterPage>
                <CalendarPage />
              </LaterPage>
            }
          />
        </Route>
        <Route
          path="/dashboard"
          element={
            <LaterPage>
              <DashboardPage />
            </LaterPage>
          }
        />
        <Route
          path="/settings/model"
          element={
            <LaterPage>
              <ModelSettingsPage />
            </LaterPage>
          }
        />
        {showStyleGuide ? (
          <Route
            path="/styleguide"
            element={
              <LaterPage>
                <StyleGuidePage />
              </LaterPage>
            }
          />
        ) : null}
      </Route>
      <Route path="/" element={<HomeGate />} />
      <Route path="*" element={<HomeGate />} />
    </Routes>
  );
}
