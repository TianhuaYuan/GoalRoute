import { MotionConfig } from 'motion/react';
import { Component, lazy, Suspense, useEffect, type ErrorInfo, type ReactNode } from 'react';
import { Navigate, Route, Routes, useNavigate, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { seedDemoData } from './api/client';
import { IS_API } from './data/source';
import { LoginPage } from './features/auth/LoginPage';
import { useDemoSession } from './session';
import { GR_SPRINGS } from './shared/motion/motionTokens';
import { XRayProvider } from './shared/xray/XRayContext';

const WorkspaceApp = lazy(async () => {
  const [{ registerGoalRoute20Slots }, module] = await Promise.all([
    import('./features/workspace/registerSlots'),
    import('./features/workspace/WorkspaceShell'),
  ]);
  registerGoalRoute20Slots();
  return { default: module.WorkspaceApp };
});

const ShowcaseLandingPage = lazy(() =>
  import('./features/showcase/ShowcaseLandingPage').then((m) => ({
    default: m.ShowcaseLandingPage,
  })),
);

const SPACE_TITLE_MAP: Record<string, string> = {
  today: '今日聚焦',
  route: '路线与日程',
  studio: '排期沙盘',
  focus: '专注与成长',
  'agent-hub': '个人副脑',
  lab: '对比实验室',
  settings: '设置',
};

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
  const [searchParams] = useSearchParams();
  const rawSpace = searchParams.get('space') ?? 'today';
  const spaceLabel = SPACE_TITLE_MAP[rawSpace] ?? '今日聚焦';

  useEffect(() => {
    if (!IS_API || entered) {
      document.title = `${spaceLabel} · GoalRoute`;
    }
  }, [entered, spaceLabel]);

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
      <div className="flex min-h-screen items-center justify-center bg-[var(--gr-bg,#08090A)] p-6 text-[var(--gr-text,#F4F5F6)]">
        <div className="w-full max-w-[420px] rounded-[var(--gr-r-dialog,16px)] border border-[var(--gr-border-strong)] bg-[var(--bg-surface,#0E1014)] p-6 text-center">
          <h2 className="text-[16px] font-semibold">当前视图遇到了一点小问题</h2>
          <p className="mt-2 text-[13px] text-[var(--gr-text-secondary)]">{this.state.message}</p>
          <button
            type="button"
            onClick={() => {
              this.setState({ hasError: false, message: '' });
              window.location.href = '/';
            }}
            className="mt-5 inline-flex h-9 items-center justify-center rounded-[var(--gr-r-control,8px)] bg-[var(--gr-cta-bg,#EDEDED)] px-4 text-[13px] font-medium text-[var(--gr-cta-fg,#08090A)] hover:bg-[var(--gr-cta-bg-hover,#FFFFFF)]"
          >
            恢复工作台
          </button>
        </div>
      </div>
    );
  }
}

function ShowcaseRoute() {
  const navigate = useNavigate();
  const { entered } = useDemoSession();

  useEffect(() => {
    document.title = '产品全览 · GoalRoute';
  }, []);

  return (
    <Suspense fallback={<LoadingBlock label="正在打开 GoalRoute 产品全览" />}>
      <ShowcaseLandingPage
        onEnterWorkspace={() => navigate('/')}
        onOpenLab={() => navigate('/?space=lab')}
        onOpenVoiceCapture={() => navigate('/?voice=1')}
        onLoadDemoData={async () => {
          if (IS_API && entered) {
            try {
              await seedDemoData();
              toast.success('已载入完整演示场景');
            } catch {
              // 未登录或已存在时直接进入工作台
            }
          }
          navigate('/');
        }}
      />
    </Suspense>
  );
}

export function AppRoutes() {
  return (
    <AppErrorBoundary>
      <XRayProvider>
        <MotionConfig reducedMotion="user" transition={GR_SPRINGS.snappy}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/showcase" element={<ShowcaseRoute />} />
            <Route path="/" element={<WorkspaceRoute />} />
            <Route path="/v2" element={<Navigate to="/" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </MotionConfig>
      </XRayProvider>
    </AppErrorBoundary>
  );
}
