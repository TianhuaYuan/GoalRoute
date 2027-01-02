import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Eye, Monitor, Moon, PanelLeft, Sun } from 'lucide-react';
import '../../index.css';
import './glassbox.css';
import { GlassboxStudioPanel } from './GlassboxStudioPanel';

type PreviewHostTheme = 'dark' | 'light';
type PreviewWidthMode = 'wide' | 'narrow';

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
  if (typeof window === 'undefined') return 'wide';
  return new URLSearchParams(window.location.search).get('width') === '720'
    ? 'narrow'
    : 'wide';
}

function GlassboxPreviewHost() {
  const [hostTheme, setHostTheme] = useState<PreviewHostTheme>(
    resolveInitialHostTheme,
  );
  const [xray, setXray] = useState<boolean>(resolveInitialXray);
  const [widthMode, setWidthMode] = useState<PreviewWidthMode>(
    resolveInitialWidthMode,
  );

  // Sync host dark/light classes & data-theme on documentElement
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
    `inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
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
        className={`mx-auto w-full space-y-5 transition-[max-width] duration-200 ${
          widthMode === 'narrow' ? 'max-w-[720px]' : 'max-w-[1440px]'
        }`}
      >
        {/* Minimal Standalone Preview Strip (Strictly Outside GlassboxStudioPanel) */}
        <header
          aria-label="预览宿主控制栏"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-2 text-xs"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--gr-border)',
            color: 'var(--gr-ink-2)',
          }}
        >
          <span
            className="font-mono text-[11px] font-medium tracking-wide"
            style={{ color: 'var(--gr-ink-2)' }}
          >
            Glassbox Preview · :5182
          </span>

          <div className="flex flex-wrap items-center gap-3">
            {/* 1. Host Theme Toggle */}
            <div
              role="group"
              aria-label="宿主主题切换"
              className="inline-flex items-center rounded-lg border p-0.5"
              style={{ borderColor: 'var(--gr-border)' }}
            >
              <button
                type="button"
                aria-pressed={hostTheme === 'dark'}
                onClick={() => setHostTheme('dark')}
                className={buttonClass(hostTheme === 'dark')}
              >
                <Moon className="h-3.5 w-3.5" />
                暗色
              </button>
              <button
                type="button"
                aria-pressed={hostTheme === 'light'}
                onClick={() => setHostTheme('light')}
                className={buttonClass(hostTheme === 'light')}
              >
                <Sun className="h-3.5 w-3.5" />
                浅色
              </button>
            </div>

            {/* 2. X-Ray Glass Hood Toggle */}
            <button
              type="button"
              aria-pressed={xray}
              onClick={toggleXray}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors"
              style={{
                borderColor: xray
                  ? 'var(--gr-border-strong)'
                  : 'var(--gr-border)',
                backgroundColor: xray ? 'var(--bg-elevated)' : 'transparent',
                color: xray ? 'var(--gr-ink-1)' : 'var(--gr-ink-2)',
              }}
            >
              <Eye className="h-3.5 w-3.5" />
              技术内核 ⇧X
            </button>

            {/* 3. Viewport Width Helper */}
            <div
              role="group"
              aria-label="容器宽度切换"
              className="inline-flex items-center rounded-lg border p-0.5"
              style={{ borderColor: 'var(--gr-border)' }}
            >
              <button
                type="button"
                aria-pressed={widthMode === 'wide'}
                onClick={() => setWidthMode('wide')}
                className={buttonClass(widthMode === 'wide')}
              >
                <Monitor className="h-3.5 w-3.5" />
                宽屏 1440
              </button>
              <button
                type="button"
                aria-pressed={widthMode === 'narrow'}
                onClick={() => setWidthMode('narrow')}
                className={buttonClass(widthMode === 'narrow')}
              >
                <PanelLeft className="h-3.5 w-3.5" />
                窄栏 720
              </button>
            </div>
          </div>
        </header>

        <GlassboxStudioPanel
          goalId="goal_python_8w"
          goalTitle="八周系统实战与交付计划"
          demoMode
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
