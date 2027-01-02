import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  CheckCircle2,
  Compass,
  Keyboard,
  Moon,
  Play,
  Sun,
} from 'lucide-react';
import '../../index.css';
import { PortabilityCenterPanel } from './PortabilityCenterPanel';
import { GOALROUTE_SHORTCUTS, ShortcutAtlasModal } from './ShortcutAtlasModal';
import {
  ONBOARDING_TOUR_STEPS,
  OnboardingTourOverlay,
  resetOnboardingTour,
} from './OnboardingTourOverlay';

type PreviewHostTheme = 'dark' | 'light';
type PreviewWidthPreset = '1440' | '1024' | '720';
type PreviewInitialModal = 'shortcuts' | 'tour' | 'none';

function resolveInitialTheme(): PreviewHostTheme {
  if (typeof window === 'undefined') return 'dark';
  return new URLSearchParams(window.location.search).get('theme') === 'light'
    ? 'light'
    : 'dark';
}

function resolveInitialWidth(): PreviewWidthPreset {
  if (typeof window === 'undefined') return '1440';
  const raw = new URLSearchParams(window.location.search).get('width');
  if (raw === '720' || raw === '1024' || raw === '1440') return raw;
  return '1440';
}

function resolveInitialModal(): PreviewInitialModal {
  if (typeof window === 'undefined') return 'none';
  const raw = new URLSearchParams(window.location.search).get('modal');
  if (raw === 'shortcuts' || raw === 'tour' || raw === 'none') return raw;
  return 'none';
}

const WIDTH_CLASS_MAP: Record<PreviewWidthPreset, string> = {
  '1440': 'max-w-[1440px]',
  '1024': 'max-w-[1024px]',
  '720': 'max-w-[720px]',
};

function PortabilityGuidePreviewHost() {
  const initialModal = resolveInitialModal();
  const [hostTheme, setHostTheme] = useState<PreviewHostTheme>(resolveInitialTheme);
  const [widthPreset, setWidthPreset] = useState<PreviewWidthPreset>(resolveInitialWidth);
  const [shortcutsOpen, setShortcutsOpen] = useState<boolean>(
    initialModal === 'shortcuts',
  );
  const [tourOpen, setTourOpen] = useState<boolean>(initialModal === 'tour');
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null);

  // 同步文档根节点主题属性与 dark / light 类名
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = hostTheme;
    root.classList.toggle('dark', hostTheme === 'dark');
    root.classList.toggle('light', hostTheme === 'light');
  }, [hostTheme]);

  // 自动淡出状态反馈条
  useEffect(() => {
    if (!feedbackNotice) return undefined;
    const timer = window.setTimeout(() => setFeedbackNotice(null), 4200);
    return () => window.clearTimeout(timer);
  }, [feedbackNotice]);

  const handleOpenShortcuts = useCallback(() => {
    setTourOpen(false);
    setShortcutsOpen(true);
  }, []);

  const handleReplayOnboarding = useCallback(() => {
    resetOnboardingTour();
    setShortcutsOpen(false);
    setTourOpen(true);
  }, []);

  const handleTriggerShortcut = useCallback((shortcutId: string) => {
    const matched = GOALROUTE_SHORTCUTS.find((item) => item.id === shortcutId);
    if (matched) {
      setFeedbackNotice(`已响应快捷键「${matched.label}」（${matched.keys.join(' ')}）`);
    }
  }, []);

  const handleJumpSpace = useCallback((spaceId: string) => {
    const matched = ONBOARDING_TOUR_STEPS.find((step) => step.id === spaceId);
    if (matched) {
      setFeedbackNotice(`已定位至「${matched.spaceLabel}」空间`);
    }
  }, []);

  const segmentBtnClass = (active: boolean) =>
    `inline-flex cursor-pointer items-center gap-1 rounded-[6px] border px-2 py-0.5 text-[13px] font-medium transition-colors ${
      active
        ? 'border-[var(--gr-border-strong)] bg-[var(--bg-surface)] text-[var(--gr-ink-1)]'
        : 'border-transparent bg-transparent text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]'
    }`;

  return (
    <div
      className="min-h-screen w-full px-4 py-5 transition-colors duration-200 sm:px-6"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        color: 'var(--gr-ink-1)',
      }}
    >
      <div
        className={`mx-auto w-full space-y-5 transition-[max-width] duration-200 ${WIDTH_CLASS_MAP[widthPreset]}`}
      >
        {/* 独立预览宿主控制栏（严格位于业务面板之外，轻量化弱化权重） */}
        <header
          aria-label="预览宿主控制栏"
          className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-[12px] border px-3.5 py-2"
          style={{
            backgroundColor: 'var(--bg-sidebar)',
            borderColor: 'var(--gr-border)',
            color: 'var(--gr-ink-2)',
          }}
        >
          <div className="flex items-center gap-2">
            <Compass
              className="h-4 w-4 shrink-0"
              strokeWidth={1.5}
              style={{ color: 'var(--gr-ink-3)' }}
              aria-hidden="true"
            />
            <span
              className="text-[13px] font-medium"
              style={{ color: 'var(--gr-ink-2)' }}
            >
              数据迁移与交互导览预览
            </span>
            <span
              className="rounded-[6px] px-1.5 py-0.5 font-mono text-[13px] tabular-nums"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                color: 'var(--gr-ink-3)',
              }}
            >
              :5184
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* 1. 双主题切换：暗夜 / 暖瓷 */}
            <div
              role="group"
              aria-label="切换预览主题"
              className="inline-flex items-center rounded-[8px] border p-0.5"
              style={{
                borderColor: 'var(--gr-border)',
                backgroundColor: 'var(--bg-elevated)',
              }}
            >
              <button
                type="button"
                aria-pressed={hostTheme === 'dark'}
                onClick={() => setHostTheme('dark')}
                className={segmentBtnClass(hostTheme === 'dark')}
              >
                <Moon className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                暗夜
              </button>
              <button
                type="button"
                aria-pressed={hostTheme === 'light'}
                onClick={() => setHostTheme('light')}
                className={segmentBtnClass(hostTheme === 'light')}
              >
                <Sun className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                暖瓷
              </button>
            </div>

            {/* 2. 视口宽度切换：1440 / 1024 / 720 */}
            <div
              role="group"
              aria-label="切换视口宽度"
              className="inline-flex items-center rounded-[8px] border p-0.5"
              style={{
                borderColor: 'var(--gr-border)',
                backgroundColor: 'var(--bg-elevated)',
              }}
            >
              <button
                type="button"
                aria-pressed={widthPreset === '1440'}
                onClick={() => setWidthPreset('1440')}
                className={`${segmentBtnClass(widthPreset === '1440')} tabular-nums`}
              >
                1440
              </button>
              <button
                type="button"
                aria-pressed={widthPreset === '1024'}
                onClick={() => setWidthPreset('1024')}
                className={`${segmentBtnClass(widthPreset === '1024')} tabular-nums`}
              >
                1024
              </button>
              <button
                type="button"
                aria-pressed={widthPreset === '720'}
                onClick={() => setWidthPreset('720')}
                className={`${segmentBtnClass(widthPreset === '720')} tabular-nums`}
              >
                720
              </button>
            </div>

            {/* 3. 一键唤起快捷键图谱 */}
            <button
              type="button"
              onClick={handleOpenShortcuts}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border px-2.5 py-1 text-[13px] font-medium transition-colors hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-ink-1)]"
              style={{
                borderColor: shortcutsOpen
                  ? 'var(--gr-accent-border)'
                  : 'var(--gr-border)',
                backgroundColor: shortcutsOpen
                  ? 'var(--gr-accent-soft)'
                  : 'transparent',
                color: shortcutsOpen ? 'var(--gr-ink-1)' : 'var(--gr-ink-2)',
              }}
            >
              <Keyboard className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              快捷键图谱
              <kbd
                className="inline-flex h-[19px] min-w-[19px] items-center justify-center rounded-[5px] border border-b-2 px-1 font-mono text-[13px] font-semibold leading-none"
                style={{
                  backgroundColor: 'var(--gr-kbd-bg)',
                  borderColor: 'var(--gr-kbd-border)',
                  color: 'var(--gr-kbd-fg)',
                  boxShadow: 'var(--gr-kbd-shadow)',
                }}
              >
                ?
              </kbd>
            </button>

            {/* 4. 一键重放 60 秒导览 */}
            <button
              type="button"
              onClick={handleReplayOnboarding}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border px-2.5 py-1 text-[13px] font-medium transition-colors hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-ink-1)]"
              style={{
                borderColor: tourOpen
                  ? 'var(--gr-accent-border)'
                  : 'var(--gr-border)',
                backgroundColor: tourOpen
                  ? 'var(--gr-accent-soft)'
                  : 'transparent',
                color: tourOpen ? 'var(--gr-ink-1)' : 'var(--gr-ink-2)',
              }}
            >
              <Play className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              重放 60 秒导览
            </button>
          </div>
        </header>

        {/* 轻量交互回执提示（克制中性纸面，不与业务面板语义绿卡争焦） */}
        {feedbackNotice ? (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center justify-between gap-3 rounded-[12px] border px-4 py-2.5 text-[13.5px]"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--gr-border-strong)',
              color: 'var(--gr-ink-1)',
            }}
          >
            <span className="inline-flex items-center gap-2">
              <CheckCircle2
                className="h-4 w-4 shrink-0"
                strokeWidth={1.5}
                style={{ color: 'var(--gr-emerald)' }}
                aria-hidden="true"
              />
              <span>{feedbackNotice}</span>
            </span>
            <button
              type="button"
              onClick={() => setFeedbackNotice(null)}
              className="cursor-pointer rounded-[6px] px-2 py-0.5 text-[13px] font-medium transition-colors hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-ink-1)]"
              style={{ color: 'var(--gr-ink-2)' }}
            >
              知道了
            </button>
          </div>
        ) : null}

        {/* 核心业务面板：零障碍迁移与数据主权中心 */}
        <main>
          <PortabilityCenterPanel
            onOpenShortcuts={handleOpenShortcuts}
            onReplayOnboarding={handleReplayOnboarding}
            onDataMutated={({ importedCount }) => {
              setFeedbackNotice(
                `已迁入 ${importedCount} 条任务并广播数据更新信号`,
              );
            }}
          />
        </main>
      </div>

      {/* 全局快捷键图谱弹窗 */}
      <ShortcutAtlasModal
        open={shortcutsOpen}
        onOpenChange={setShortcutsOpen}
        enableGlobalHotkey={!tourOpen}
        onTriggerShortcut={handleTriggerShortcut}
      />

      {/* 60 秒 4 步新手导览磨砂浮卡 */}
      <OnboardingTourOverlay
        open={tourOpen}
        onOpenChange={setTourOpen}
        onComplete={() => setFeedbackNotice('已完成 60 秒新手导览，随时可在页面右上角重放')}
        onSkip={() => setFeedbackNotice('已收起新手导览，需要时可随时重新打开')}
        onJumpSpace={handleJumpSpace}
      />
    </div>
  );
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <PortabilityGuidePreviewHost />
    </StrictMode>,
  );
}
