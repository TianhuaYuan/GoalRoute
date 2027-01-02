import { MotionConfig } from 'motion/react';
import { Component, lazy, Suspense, type ErrorInfo, type ReactNode } from 'react';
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

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  state = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || '界面渲染出现异常' };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // 兜底捕获子视图渲染异常，防止整页黑屏
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--gr-bg,#09090b)] p-6 text-[var(--gr-text,#f4f4f5)]">
        <div className="w-full max-w-[420px] rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-center">
          <h2 className="text-[16px] font-semibold">当前视图遇到了一点小问题</h2>
          <p className="mt-2 text-[13px] text-zinc-400">{this.state.message}</p>
          <button
            type="button"
            onClick={() => {
              this.setState({ hasError: false, message: '' });
              window.location.href = '/';
            }}
            className="mt-5 inline-flex h-9 items-center justify-center rounded-lg bg-[#ededed] px-4 text-[13px] font-medium text-[#111215] hover:bg-white"
          >
            恢复工作台
          </button>
        </div>
      </div>
    );
  }
}

export function AppRoutes() {
  return (
    <AppErrorBoundary>
      <MotionConfig reducedMotion="user" transition={GR_SPRINGS.snappy}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/" element={<WorkspaceRoute />} />
          <Route path="/v2" element={<Navigate to="/" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </MotionConfig>
    </AppErrorBoundary>
  );
}
