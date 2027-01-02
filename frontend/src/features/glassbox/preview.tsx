import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Columns2, Eye, Monitor, Moon, PanelLeft, Sun } from 'lucide-react';
import '../../index.css';
import './glassbox.css';
import {
  GlassboxStudioPanel,
  type GlassboxStudioTab,
} from './GlassboxStudioPanel';

type PreviewHostTheme = 'dark' | 'light';
type PreviewWidthMode = '1440' | '920' | '720';

function resolveInitialHostTheme(): PreviewHostTheme {
  if (typeof window === 'undefined') return 'dark';
  return new URLSearchParams(window.location.search).get('theme') === 'light'
    ? 'light'
    : 'dark';
}

function resolveInitialXray(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('xray') === 'true';
}

function resolveInitialWidthMode(): PreviewWidthMode {
  if (typeof window === 'undefined') return '1440';
  const raw = new URLSearchParams(window.location.search).get('width');
  switch (raw) {
    case '920':
      return '920';
    case '720':
      return '720';
    case '1440':
    default:
      return '1440';
  }
}

function resolveInitialTab(): GlassboxStudioTab {
  if (typeof window === 'undefined') return 'chronosim';
  const raw = new URLSearchParams(window.location.search).get('tab');
  switch (raw) {
    case 'topology':
      return 'topology';
    case 'diff':
      return 'diff';
    case 'timeline':
      return 'timeline';
    case 'chronosim':
    default:
      return 'chronosim';
  }
}

function widthClassForMode(mode: PreviewWidthMode): string {
  switch (mode) {
    case '720':
      return 'max-w-[720px]';
    case '920':
      return 'max-w-[920px]';
    case '1440':
    default:
      return 'max-w-[1440px]';
  }
}

function GlassboxPreviewHost() {
  const [hostTheme, setHostTheme] = useState<PreviewHostTheme>(
    resolveInitialHostTheme,
  );
  const [xray, setXray] = useState<boolean>(resolveInitialXray);
  const [widthMode, setWidthMode] = useState<PreviewWidthMode>(
    resolveInitialWidthMode,
  );
  const [initialTab] = useState<GlassboxStudioTab>(resolveInitialTab);

  // Sync host Midnight Atelier / Editorial Warm Ivory theme on documentElement
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = hostTheme;
    root.classList.toggle('dark', hostTheme === 'dark');
    root.classList.toggle('light', hostTheme === 'light');
  }, [hostTheme]);

  // Sync data-xray attribute & listen for external Shift+X toggles
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.xray = xray ? 'true' : 'false';
  }, [xray]);

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
      return undefined;
    }
    const root = document.documentElement;
    const observer = new MutationObserver(() => {
      setXray(root.dataset.xray === 'true');
    });
    observer.observe(root, {
      attributes: true,
      attributeFilter: ['data-xray'],
    });
    return () => observer.disconnect();
  }, []);

  const toggleXray = () => {
    setXray((prev) => !prev);
  };

  const buttonClass = (active: boolean) =>
    `inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-1.5 text-[13px] font-medium transition-colors ${
      active
        ? 'border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] text-[var(--gr-ink-1)]'
        : 'border-transparent bg-transparent text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]'
    }`;

  return (
    <div
      className="min-h-screen w-full px-4 py-6 transition-colors duration-200 sm:px-6"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        color: 'var(--gr-ink-1)',
      }}
    >
      <div
        className={`mx-auto w-full space-y-5 transition-[max-width] duration-200 ${widthClassForMode(widthMode)}`}
      >
        {/* Minimal Standalone Preview Strip (Strictly Outside GlassboxStudioPanel) */}
        <header
          aria-label="预览宿主控制栏"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-[13.5px]"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--gr-border)',
            color: 'var(--gr-ink-2)',
          }}
        >
          <span
            className="font-mono text-[13px] font-medium tracking-wide"
            style={{ color: 'var(--gr-ink-2)' }}
          >
            Glassbox Preview · :5175
          </span>

          <div className="flex flex-wrap items-center gap-3">
            {/* 1. Host Theme Toggle (Midnight Atelier / Editorial Warm Ivory) */}
            <div
              role="group"
              aria-label="宿主主题切换"
              className="inline-flex items-center rounded-lg border p-0.5"
              style={{ borderColor: 'var(--gr-border-strong)' }}
            >
              <button
                type="button"
                aria-pressed={hostTheme === 'dark'}
                onClick={() => setHostTheme('dark')}
                className={buttonClass(hostTheme === 'dark')}
              >
                <Moon className="h-4 w-4" />
                <span>暗色</span>
              </button>
              <button
                type="button"
                aria-pressed={hostTheme === 'light'}
                onClick={() => setHostTheme('light')}
                className={buttonClass(hostTheme === 'light')}
              >
                <Sun className="h-4 w-4" />
                <span>浅色</span>
              </button>
            </div>

            {/* 2. X-Ray Glass Hood Toggle */}
            <button
              type="button"
              aria-pressed={xray}
              onClick={toggleXray}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] font-medium transition-colors"
              style={{
                borderColor: xray
                  ? 'var(--gr-ai-border)'
                  : 'var(--gr-border-strong)',
                backgroundColor: xray ? 'var(--gr-ai-soft)' : 'transparent',
                color: xray ? 'var(--gr-ai-hover)' : 'var(--gr-ink-2)',
              }}
            >
              <Eye className="h-4 w-4" />
              <span>技术内核 ⇧X</span>
            </button>

            {/* 3. Viewport Width Presets (1440 Wide / 920 Copilot Expanded / 720 Narrow) */}
            <div
              role="group"
              aria-label="容器宽度切换"
              className="inline-flex items-center rounded-lg border p-0.5"
              style={{ borderColor: 'var(--gr-border-strong)' }}
            >
              <button
                type="button"
                aria-pressed={widthMode === '1440'}
                onClick={() => setWidthMode('1440')}
                className={buttonClass(widthMode === '1440')}
              >
                <Monitor className="h-4 w-4" />
                <span>宽屏 1440</span>
              </button>
              <button
                type="button"
                aria-pressed={widthMode === '920'}
                onClick={() => setWidthMode('920')}
                className={buttonClass(widthMode === '920')}
              >
                <Columns2 className="h-4 w-4" />
                <span>副驾展开 920</span>
              </button>
              <button
                type="button"
                aria-pressed={widthMode === '720'}
                onClick={() => setWidthMode('720')}
                className={buttonClass(widthMode === '720')}
              >
                <PanelLeft className="h-4 w-4" />
                <span>窄栏 720</span>
              </button>
            </div>
          </div>
        </header>

        <GlassboxStudioPanel
          goalId="goal_python_8w"
          goalTitle="系统架构实战冲刺"
          demoMode
          defaultTab={initialTab}
          defaultTheme={hostTheme === 'dark' ? 'obsidian' : 'light'}
        />
      </div>
    </div>
  );
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <GlassboxPreviewHost />
    </StrictMode>,
  );
}
