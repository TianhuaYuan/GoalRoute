import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { AppShell } from './components/AppShell';
import { GoalShell } from './components/GoalShell';
import { BoardPage } from './pages/BoardPage';
import { ExecutionPage } from './pages/ExecutionPage';
import { GoalDetailPage } from './pages/GoalDetailPage';
import { GoalNewPage } from './pages/GoalNewPage';
import { GoalsPage } from './pages/GoalsPage';
import { LoginPage } from './pages/LoginPage';
import { PlanningPage } from './pages/PlanningPage';
import { TasksPage } from './pages/TasksPage';
import { TodayPage } from './pages/TodayPage';
import { useDemoSession } from './session';

const CalendarPage = lazy(() => import('./pages/CalendarPage').then((module) => ({ default: module.CalendarPage })));
const DashboardPage = lazy(() => import('./pages/DashboardPage').then((module) => ({ default: module.DashboardPage })));
const ProposalHistoryPage = lazy(() =>
  import('./pages/ProposalHistoryPage').then((module) => ({ default: module.ProposalHistoryPage })),
);
const AgentSessionsPage = lazy(() =>
  import('./pages/AgentSessionsPage').then((module) => ({ default: module.AgentSessionsPage })),
);
const StyleGuidePage = lazy(() =>
  import('./pages/StyleGuidePage').then((module) => ({ default: module.StyleGuidePage })),
);
const ModelSettingsPage = lazy(() =>
  import('./pages/ModelSettingsPage').then((module) => ({ default: module.ModelSettingsPage })),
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
  const { entered, checking } = useDemoSession();
  if (checking) return <LoadingBlock label="正在检查会话" />;
  return <Navigate to={entered ? '/today' : '/login'} replace />;
}

function RequireSession() {
  const { entered, checking } = useDemoSession();
  if (checking) return <LoadingBlock label="正在检查会话" />;
  if (!entered) return <Navigate to="/login" replace />;
  return <AppShell />;
}

function LaterPage({ children }: { children: ReactNode }) {
  return <Suspense fallback={<LoadingBlock label="正在打开页面" />}>{children}</Suspense>;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireSession />}>
        <Route path="/today" element={<TodayPage />} />
        <Route path="/goals" element={<GoalsPage />} />
        <Route path="/goals/new" element={<GoalNewPage />} />
        {/* 目标外框（H1 / 操作簇 / 元信息 / 六 tab）由 GoalShell 统一承担，子页只放内容 */}
        <Route path="/goals/:goalId" element={<GoalShell />}>
          <Route index element={<GoalDetailPage />} />
          <Route path="tasks" element={<TasksPage />} />
          <Route path="board" element={<BoardPage />} />
          <Route path="execution" element={<ExecutionPage />} />
          <Route path="planning" element={<PlanningPage />} />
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
