import { Spin } from 'antd';
import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { AppShell } from './components/AppShell';
import { BoardPage } from './pages/BoardPage';
import { ExecutionPage } from './pages/ExecutionPage';
import { GoalDetailPage } from './pages/GoalDetailPage';
import { GoalNewPage } from './pages/GoalNewPage';
import { GoalsPage } from './pages/GoalsPage';
import { LoginPage } from './pages/LoginPage';
import { PlanningPage } from './pages/PlanningPage';
import { TasksPage } from './pages/TasksPage';
import { useDemoSession } from './session';

const CalendarPage = lazy(() => import('./pages/CalendarPage').then((module) => ({ default: module.CalendarPage })));
const DashboardPage = lazy(() => import('./pages/DashboardPage').then((module) => ({ default: module.DashboardPage })));

function HomeGate() {
  const { entered, checking } = useDemoSession();
  if (checking) return <Spin style={{ margin: 48 }} description="正在检查会话" />;
  return <Navigate to={entered ? '/goals' : '/login'} replace />;
}

function RequireSession() {
  const { entered, checking } = useDemoSession();
  if (checking) return <Spin style={{ margin: 48 }} description="正在检查会话" />;
  if (!entered) return <Navigate to="/login" replace />;
  return <AppShell />;
}

function LaterPage({ children }: { children: ReactNode }) {
  return <Suspense fallback={<Spin style={{ margin: 48 }} description="正在打开页面" />}>{children}</Suspense>;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireSession />}>
        <Route path="/goals" element={<GoalsPage />} />
        <Route path="/goals/new" element={<GoalNewPage />} />
        <Route path="/goals/:goalId" element={<GoalDetailPage />} />
        <Route path="/goals/:goalId/tasks" element={<TasksPage />} />
        <Route path="/goals/:goalId/board" element={<BoardPage />} />
        <Route path="/goals/:goalId/execution" element={<ExecutionPage />} />
        <Route path="/goals/:goalId/planning" element={<PlanningPage />} />
        <Route
          path="/goals/:goalId/calendar"
          element={
            <LaterPage>
              <CalendarPage />
            </LaterPage>
          }
        />
        <Route
          path="/dashboard"
          element={
            <LaterPage>
              <DashboardPage />
            </LaterPage>
          }
        />
      </Route>
      <Route path="/" element={<HomeGate />} />
      <Route path="*" element={<HomeGate />} />
    </Routes>
  );
}
