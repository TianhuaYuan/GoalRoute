import { StrictMode, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  CheckCircle2,
  Compass,
  FlaskConical,
  LayoutTemplate,
  Mic,
  Moon,
  Sun,
  X,
} from 'lucide-react';
import '../../index.css';
import './showcase.css';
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

function resolveInitialTheme(): ShowcaseThemeMode {
  if (typeof window === 'undefined') return 'dark';
  const param = new URLSearchParams(window.location.search).get('theme');
  return param === 'light' ? 'light' : 'dark';
}

function resolveInitialView(): PreviewView {
  if (typeof window === 'undefined') return 'landing';
  const param = new URLSearchParams(window.location.search).get('view');
  if (param === 'lab' || param === 'voice') return param;
  return 'landing';
}

function syncDocumentTheme(theme: ShowcaseThemeMode) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.classList.toggle('dark', theme === 'dark');
  root.classList.toggle('light', theme === 'light');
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
  { id: 'landing', label: '开场展示页', icon: LayoutTemplate },
  { id: 'lab', label: '正反对比实验室', icon: FlaskConical },
  { id: 'voice', label: '语音倾倒箱', icon: Mic },
];

function ShowcasePreviewHost() {
  const initialView = resolveInitialView();
  const [theme, setTheme] = useState<ShowcaseThemeMode>(resolveInitialTheme);
  const [baseView, setBaseView] = useState<BaseSurfaceView>(() =>
    initialView === 'lab' ? 'lab' : 'landing',
  );
  const [voiceOpen, setVoiceOpen] = useState<boolean>(() => initialView === 'voice');
  const [notice, setNotice] = useState<StatusNotice | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const activeView: PreviewView = voiceOpen ? 'voice' : baseView;

  useEffect(() => {
    syncDocumentTheme(theme);
  }, [theme]);

  useEffect(() => {
    syncQueryParams(theme, activeView);
  }, [theme, activeView]);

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
      '演示回执 · 进入工作台',
      '独立预览模式下已模拟触发工作台入口，接入主应用路由后将直达今日执行视图。',
    );
  }, [pushNotice]);

  const handleOpenLab = useCallback(() => {
    setVoiceOpen(false);
    setBaseView('lab');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleLoadDemoData = useCallback(async () => {
    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, 420);
    });
    pushNotice(
      '演示数据已装填',
      '已注入 3 项冲刺目标、14 个排期时间块与 6 条个人执行记忆，可随时进入工作台或对比实验。',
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
        `已分发 ${actions.length} 项结构化行动`,
        `${goalSummary} · 已按约束校验并准备排入日程。`,
      );
    },
    [pushNotice],
  );

  const isDark = theme === 'dark';

  return (
    <div
      className="min-h-screen w-full transition-colors duration-200"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        color: 'var(--gr-ink-1)',
      }}
    >
      <header
        className="sticky top-0 z-40 w-full border-b backdrop-blur-xl transition-colors duration-200"
        style={{
          backgroundColor: isDark
            ? 'oklch(0.145 0.01 262 / 0.82)'
            : 'oklch(0.976 0.004 258 / 0.86)',
          borderColor: 'var(--gr-border)',
          boxShadow: 'var(--gr-specular-top)',
        }}
      >
        <div className="mx-auto flex h-12 max-w-[1240px] items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <Compass
              className="size-4 shrink-0"
              strokeWidth={1.75}
              style={{ color: 'var(--gr-ink-2)' }}
              aria-hidden="true"
            />
            <span
              className="truncate text-[13px] font-medium tracking-[-0.01em]"
              style={{ color: 'var(--gr-ink-1)' }}
            >
              GoalRoute 3.0
            </span>
            <span
              className="hidden text-xs sm:inline"
              style={{ color: 'var(--gr-border-strong)' }}
              aria-hidden="true"
            >
              /
            </span>
            <span
              className="hidden truncate text-xs sm:inline"
              style={{ color: 'var(--gr-ink-3)' }}
            >
              独立展示预览
            </span>
          </div>

          <nav
            aria-label="预览视图切换"
            className="flex items-center gap-0.5 rounded-[10px] border p-0.5"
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
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] px-2.5 py-1 text-xs font-medium transition-all duration-150"
                  style={
                    isActive
                      ? {
                          backgroundColor: isDark ? '#EDEDED' : '#171717',
                          color: isDark ? '#0A0A0C' : '#FAFAFA',
                          boxShadow: isDark
                            ? 'inset 0 1px 0 rgba(255,255,255,0.6), 0 1px 2px rgba(0,0,0,0.4)'
                            : 'inset 0 1px 0 rgba(255,255,255,0.14), 0 1px 2px rgba(15,23,42,0.16)',
                        }
                      : {
                          backgroundColor: 'transparent',
                          color: 'var(--gr-ink-2)',
                        }
                  }
                >
                  <Icon className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          <div
            role="group"
            aria-label="主题模式切换"
            className="flex items-center gap-0.5 rounded-[10px] border p-0.5"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--gr-border)',
            }}
          >
            <button
              type="button"
              onClick={() => setTheme('dark')}
              aria-pressed={isDark}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] px-2.5 py-1 text-xs font-medium transition-all duration-150"
              style={
                isDark
                  ? {
                      backgroundColor: '#EDEDED',
                      color: '#0A0A0C',
                      boxShadow:
                        'inset 0 1px 0 rgba(255,255,255,0.6), 0 1px 2px rgba(0,0,0,0.4)',
                    }
                  : {
                      backgroundColor: 'transparent',
                      color: 'var(--gr-ink-2)',
                    }
              }
            >
              <Moon className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="hidden md:inline">暗色曜石</span>
            </button>
            <button
              type="button"
              onClick={() => setTheme('light')}
              aria-pressed={!isDark}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] px-2.5 py-1 text-xs font-medium transition-all duration-150"
              style={
                !isDark
                  ? {
                      backgroundColor: '#171717',
                      color: '#FAFAFA',
                      boxShadow:
                        'inset 0 1px 0 rgba(255,255,255,0.14), 0 1px 2px rgba(15,23,42,0.16)',
                    }
                  : {
                      backgroundColor: 'transparent',
                      color: 'var(--gr-ink-2)',
                    }
              }
            >
              <Sun className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="hidden md:inline">浅色晨光</span>
            </button>
          </div>
        </div>
      </header>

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
          className="fixed right-4 bottom-5 left-4 z-50 mx-auto flex max-w-[560px] items-start gap-3 rounded-[14px] border px-4 py-3 backdrop-blur-xl transition-all sm:right-6 sm:left-auto"
          style={{
            backgroundColor: isDark
              ? 'oklch(0.185 0.012 262 / 0.92)'
              : 'rgba(255, 255, 255, 0.94)',
            borderColor: 'var(--gr-border-strong)',
            boxShadow: isDark
              ? 'inset 0 1px 0 rgba(255,255,255,0.1), 0 18px 40px -12px rgba(0,0,0,0.68)'
              : 'inset 0 1px 0 rgba(255,255,255,0.96), 0 16px 36px -12px rgba(15,23,42,0.16)',
          }}
        >
          <CheckCircle2
            className="mt-0.5 size-4 shrink-0"
            strokeWidth={1.75}
            style={{
              color: isDark ? 'oklch(0.78 0.13 162)' : 'oklch(0.45 0.13 158)',
            }}
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1 space-y-0.5">
            <div
              className="text-[13px] font-medium"
              style={{ color: 'var(--gr-ink-1)' }}
            >
              {notice.title}
            </div>
            <div className="text-xs leading-5" style={{ color: 'var(--gr-ink-2)' }}>
              {notice.detail}
            </div>
          </div>
          <button
            type="button"
            onClick={dismissNotice}
            aria-label="关闭提示"
            className="mt-0.5 inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-[6px] transition-colors"
            style={{ color: 'var(--gr-ink-3)' }}
          >
            <X className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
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
      <ShowcasePreviewHost />
    </StrictMode>,
  );
}
