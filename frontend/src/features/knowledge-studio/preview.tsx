import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Monitor, Moon, PanelLeft, Sun } from 'lucide-react';
import { Toaster } from 'sonner';
import '../../index.css';
import './knowledgeStudio.css';
import { KnowledgeDojoPanel } from './KnowledgeDojoPanel';

type PreviewTheme = 'dark' | 'light';
type PreviewWidth = 'wide' | 'narrow';

function resolveInitialTheme(): PreviewTheme {
  if (typeof window === 'undefined') return 'dark';
  return new URLSearchParams(window.location.search).get('theme') === 'light'
    ? 'light'
    : 'dark';
}

function resolveInitialWidth(): PreviewWidth {
  if (typeof window === 'undefined') return 'wide';
  return new URLSearchParams(window.location.search).get('width') === 'narrow'
    ? 'narrow'
    : 'wide';
}

function KnowledgeStudioPreviewHost() {
  const [theme, setTheme] = useState<PreviewTheme>(resolveInitialTheme);
  const [widthMode, setWidthMode] = useState<PreviewWidth>(resolveInitialWidth);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.classList.toggle('dark', theme === 'dark');
    root.classList.toggle('light', theme === 'light');
  }, [theme]);

  const toggleButtonStyle = (active: boolean) => ({
    backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
    borderColor: active ? 'var(--gr-border-strong)' : 'transparent',
    color: active ? 'var(--gr-ink-1)' : 'var(--gr-ink-2)',
  });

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
          widthMode === 'narrow' ? 'max-w-[760px]' : 'max-w-[1400px]'
        }`}
      >
        <header
          aria-label="预览宿主控制栏"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--gr-r-card)] border px-4 py-2.5 text-[13px]"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--gr-border)',
            color: 'var(--gr-ink-2)',
          }}
        >
          <span className="gr-nums font-medium" style={{ color: 'var(--gr-ink-2)' }}>
            伴学工作室独立预览 · 端口 5180
          </span>

          <div className="flex flex-wrap items-center gap-3">
            <div
              role="group"
              aria-label="主题外观切换"
              className="inline-flex items-center rounded-[var(--gr-r-control)] border p-0.5"
              style={{ borderColor: 'var(--gr-border)' }}
            >
              <button
                type="button"
                aria-pressed={theme === 'dark'}
                onClick={() => setTheme('dark')}
                style={toggleButtonStyle(theme === 'dark')}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] border px-2.5 py-1 text-[13px] font-medium transition-colors"
              >
                <Moon className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                <span>暗夜深色</span>
              </button>
              <button
                type="button"
                aria-pressed={theme === 'light'}
                onClick={() => setTheme('light')}
                style={toggleButtonStyle(theme === 'light')}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] border px-2.5 py-1 text-[13px] font-medium transition-colors"
              >
                <Sun className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                <span>暖瓷浅色</span>
              </button>
            </div>

            <div
              role="group"
              aria-label="预览视口宽度"
              className="inline-flex items-center rounded-[var(--gr-r-control)] border p-0.5"
              style={{ borderColor: 'var(--gr-border)' }}
            >
              <button
                type="button"
                aria-pressed={widthMode === 'wide'}
                onClick={() => setWidthMode('wide')}
                style={toggleButtonStyle(widthMode === 'wide')}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] border px-2.5 py-1 text-[13px] font-medium transition-colors"
              >
                <Monitor className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                <span>宽屏 1400</span>
              </button>
              <button
                type="button"
                aria-pressed={widthMode === 'narrow'}
                onClick={() => setWidthMode('narrow')}
                style={toggleButtonStyle(widthMode === 'narrow')}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] border px-2.5 py-1 text-[13px] font-medium transition-colors"
              >
                <PanelLeft className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                <span>窄栏 760</span>
              </button>
            </div>
          </div>
        </header>

        <KnowledgeDojoPanel />
      </div>

      <Toaster position="bottom-right" theme={theme} />
    </div>
  );
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <KnowledgeStudioPreviewHost />
    </StrictMode>,
  );
}
