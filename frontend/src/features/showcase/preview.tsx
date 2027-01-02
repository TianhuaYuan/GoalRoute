import { StrictMode, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  CheckCircle2,
  FlaskConical,
  LayoutTemplate,
  Mic,
  Moon,
  Sun,
  X,
} from 'lucide-react';
import { GoalRouteLogo } from '@/components/brand';
import '../../index.css';
import './showcase.css';
import { ThemeModeProvider, useThemeMode } from '../../theme';
import { ShowcaseLandingPage } from './ShowcaseLandingPage';
import { AbComparisonLab } from './AbComparisonLab';
import { BrainDumpModal } from './BrainDumpModal';
import type { ShowcaseThemeMode, VoiceCapturedAction } from './types';

type PreviewView = 'landing' | 'lab' | 'voice';
type BaseSurfaceView = 'landing' | 'lab';

interface StatusNotice {
  id: number;
  title: string;
  detail: string;
}

function resolveInitialThemeParam(): ShowcaseThemeMode | null {
  if (typeof window === 'undefined') return null;
  const param = new URLSearchParams(window.location.search).get('theme');
  if (param === 'light' || param === 'dark') return param;
  return null;
}

function resolveInitialView(): PreviewView {
  if (typeof window === 'undefined') return 'landing';
  const param = new URLSearchParams(window.location.search).get('view');
  if (param === 'lab' || param === 'voice') return param;
  return 'landing';
}

function syncQueryParams(theme: ShowcaseThemeMode, view: PreviewView) {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  url.searchParams.set('theme', theme);
  url.searchParams.set('view', view);
  window.history.replaceState(null, '', url.toString());
}

const VIEW_TABS: Array<{
  id: PreviewView;
  label: string;
  icon: typeof LayoutTemplate;
}> = [
  { id: 'landing', label: '产品全览', icon: LayoutTemplate },
  { id: 'lab', label: '对比实验', icon: FlaskConical },
  { id: 'voice', label: '语音倾倒', icon: Mic },
];

function ShowcasePreviewHost() {
  const { mode, setPreference } = useThemeMode();
  const initialView = resolveInitialView();
  const [baseView, setBaseView] = useState<BaseSurfaceView>(() =>
    initialView === 'lab' ? 'lab' : 'landing',
  );
  const [voiceOpen, setVoiceOpen] = useState<boolean>(() => initialView === 'voice');
  const [notice, setNotice] = useState<StatusNotice | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const initializedThemeRef = useRef(false);

  const activeView: PreviewView = voiceOpen ? 'voice' : baseView;
  const isDark = mode === 'dark';

  // 启动时将 URL 中的 ?theme=dark|light 同步到 ThemeModeProvider
  useEffect(() => {
    if (initializedThemeRef.current) return;
    initializedThemeRef.current = true;
    const requested = resolveInitialThemeParam();
    if (requested) {
      setPreference(requested);
    }
  }, [setPreference]);

  useEffect(() => {
    syncQueryParams(mode, activeView);
  }, [mode, activeView]);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  const pushNotice = useCallback((title: string, detail: string) => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    setNotice({ id: Date.now(), title, detail });
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice(null);
      noticeTimerRef.current = null;
    }, 5200);
  }, []);

  const dismissNotice = useCallback(() => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    setNotice(null);
  }, []);

  const handleSelectView = useCallback((next: PreviewView) => {
    if (next === 'voice') {
      setBaseView('landing');
      setVoiceOpen(true);
      return;
    }
    setVoiceOpen(false);
    setBaseView(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleEnterWorkspace = useCallback(() => {
    pushNotice(
      '已触发进入工作台',
      '独立预览模式下已收到跳转信号，完整应用中将直接进入今日聚焦工作台。',
    );
  }, [pushNotice]);

  const handleOpenLab = useCallback(() => {
    setVoiceOpen(false);
    setBaseView('lab');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleLoadDemoData = useCallback(async () => {
    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, 360);
    });
    pushNotice(
      '演示数据已就绪',
      '已载入 3 项冲刺目标、14 个排期时间块与 6 条个人执行规则。',
    );
  }, [pushNotice]);

  const handleOpenVoiceCapture = useCallback(() => {
    setBaseView('landing');
    setVoiceOpen(true);
  }, []);

  const handleCloseVoiceModal = useCallback(() => {
    setVoiceOpen(false);
  }, []);

  const handleDispatchActions = useCallback(
    (actions: VoiceCapturedAction[]) => {
      const uniqueGoals = Array.from(new Set(actions.map((item) => item.goalTitle)));
      const goalSummary =
        uniqueGoals.length > 0 ? `归属目标：${uniqueGoals.join('、')}` : '已归入默认收件箱';
      pushNotice(
        `已分发 ${actions.length} 项清晰行动`,
        `${goalSummary}，已完成冲突与精力上限校验。`,
      );
    },
    [pushNotice],
  );

  return (
    <div
      className="min-h-screen w-full transition-colors duration-200"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        color: 'var(--gr-ink-1)',
      }}
    >
      {/* 独立实验视图顶栏（产品全览自带悬浮磨砂品牌导航，避免双顶栏叠压） */}
      {baseView === 'lab' && (
        <div className="gr-sc-nav-sticky-wrap w-full">
          <div className="mx-auto max-w-[1180px] px-4">
            <header className="gr-sc-nav-glass flex h-[56px] items-center justify-between gap-3 rounded-[14px] px-4">
              <GoalRouteLogo variant="lockup" size={26} />

              <nav
                aria-label="预览视图切换"
                className="flex items-center gap-1 rounded-[10px] border p-1"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--gr-border)',
                }}
              >
                {VIEW_TABS.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = activeView === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => handleSelectView(tab.id)}
                      aria-pressed={isActive}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] px-3 py-1 text-[13.5px] font-medium transition-colors"
                      style={
                        isActive
                          ? {
                              backgroundColor: isDark ? '#F5A623' : '#181716',
                              color: isDark ? '#0B0D12' : '#FFFFFF',
                            }
                          : {
                              backgroundColor: 'transparent',
                              color: 'var(--gr-ink-2)',
                            }
                      }
                    >
                      <Icon className="size-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </nav>

              <div
                role="group"
                aria-label="主题切换"
                className="flex items-center gap-1 rounded-[10px] border p-1"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--gr-border)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setPreference('dark')}
                  aria-pressed={isDark}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] px-3 py-1 text-[13.5px] font-medium transition-colors"
                  style={
                    isDark
                      ? { backgroundColor: '#F5A623', color: '#0B0D12' }
                      : { backgroundColor: 'transparent', color: 'var(--gr-ink-2)' }
                  }
                >
                  <Moon className="size-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
                  <span>深色</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreference('light')}
                  aria-pressed={!isDark}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] px-3 py-1 text-[13.5px] font-medium transition-colors"
                  style={
                    !isDark
                      ? { backgroundColor: '#181716', color: '#FFFFFF' }
                      : { backgroundColor: 'transparent', color: 'var(--gr-ink-2)' }
                  }
                >
                  <Sun className="size-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
                  <span>浅色</span>
                </button>
              </div>
            </header>
          </div>
        </div>
      )}

      <main className="w-full">
        {baseView === 'landing' ? (
          <ShowcaseLandingPage
            onEnterWorkspace={handleEnterWorkspace}
            onOpenLab={handleOpenLab}
            onLoadDemoData={handleLoadDemoData}
            onOpenVoiceCapture={handleOpenVoiceCapture}
          />
        ) : (
          <div className="mx-auto max-w-[1180px] px-4 py-8 sm:px-6 sm:py-10">
            <AbComparisonLab />
          </div>
        )}
      </main>

      <BrainDumpModal
        open={voiceOpen}
        onClose={handleCloseVoiceModal}
        onDispatchActions={handleDispatchActions}
      />

      {notice && (
        <div
          role="status"
          aria-live="polite"
          className="fixed right-4 bottom-5 left-4 z-50 mx-auto flex max-w-[560px] items-start gap-3 rounded-[14px] border px-4 py-3.5 backdrop-blur-xl sm:right-6 sm:left-auto"
          style={{
            backgroundColor: 'var(--gr-sc-modal-core-bg)',
            borderColor: 'var(--gr-border-strong)',
            boxShadow: 'var(--gr-sc-modal-core-shadow)',
          }}
        >
          <CheckCircle2
            className="mt-0.5 size-4 shrink-0"
            strokeWidth={1.75}
            style={{ color: 'var(--gr-sc-pass-ink)' }}
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="text-[14px] font-semibold" style={{ color: 'var(--gr-ink-1)' }}>
              {notice.title}
            </div>
            <div className="text-[13px] leading-[1.55]" style={{ color: 'var(--gr-ink-2)' }}>
              {notice.detail}
            </div>
          </div>
          <button
            type="button"
            onClick={dismissNotice}
            aria-label="关闭提示"
            className="mt-0.5 inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[6px]"
            style={{ color: 'var(--gr-ink-2)' }}
          >
            <X className="size-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <ThemeModeProvider>
        <ShowcasePreviewHost />
      </ThemeModeProvider>
    </StrictMode>,
  );
}
