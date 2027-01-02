import { MotionConfig } from 'motion/react';
import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { IS_API } from './data/source';
import { LoginPage } from './features/auth/LoginPage';
import { useDemoSession } from './session';
import { GR_SPRINGS } from './shared/motion/motionTokens';

const WorkspaceApp = lazy(async () => {
  const [{ registerGoalRoute20Slots }, module] = await Promise.all([
    import('./features/workspace/registerSlots'),
    import('./features/workspace/WorkspaceShell'),
  ]);
  registerGoalRoute20Slots();
  return { default: module.WorkspaceApp };
});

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

/** 唯一主工作台入口：API 模式下未登录跳转登录页，登录后自动回到 `/`；演示模式直接进入。 */
function WorkspaceRoute() {
  const { entered, checking } = useDemoSession();
  if (checking) return <LoadingBlock label="正在检查会话" />;
  if (IS_API && !entered) {
    return <Navigate to="/login" replace state={{ from: { pathname: '/' } }} />;
  }
  return (
    <Suspense fallback={<LoadingBlock label="正在打开 GoalRoute 工作台" />}>
      <WorkspaceApp />
    </Suspense>
  );
}

export function AppRoutes() {
  return (
    <MotionConfig reducedMotion="user" transition={GR_SPRINGS.snappy}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/" element={<WorkspaceRoute />} />
        <Route path="/v2" element={<Navigate to="/" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </MotionConfig>
  );
}
