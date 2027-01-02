import { Moon, Sun } from 'lucide-react';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import { FocusStationPanel } from './FocusStationPanel';
import './focusStation.css';
import type { FocusThemeMode } from './types';

function resolveInitialTheme(): FocusThemeMode {
  if (typeof window === 'undefined') return 'dark';
  const param = new URLSearchParams(window.location.search).get('theme');
  return param === 'light' ? 'light' : 'dark';
}

function FocusStationPreviewHost() {
  const [theme, setTheme] = useState<FocusThemeMode>(resolveInitialTheme);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.classList.toggle('dark', theme === 'dark');
    root.classList.toggle('light', theme === 'light');
    document.body.style.backgroundColor = theme === 'dark' ? '#0c0c0e' : '#f7f7f5';
    document.body.style.color = theme === 'dark' ? '#f3f3f4' : '#171717';
  }, [theme]);

  return (
    <div
      className="fs-root min-h-screen w-full transition-colors duration-200"
      data-fs-theme={theme}
      style={{
        backgroundColor: 'var(--fs-bg)',
        color: 'var(--fs-text)',
      }}
    >
      <div className="mx-auto max-w-[1280px] space-y-6 px-5 py-6 sm:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--fs-border)] pb-4">
          <div className="flex items-center gap-2.5 text-[13px]">
            <span
              className="inline-block h-2 w-2 rounded-full bg-[var(--fs-sage)]"
              aria-hidden="true"
            />
            <span className="font-medium text-[var(--fs-text)]">
              心流专注站 · 独立预览
            </span>
            <span className="text-[var(--fs-border-strong)]">|</span>
            <span className="text-[var(--fs-text-muted)]">
              {theme === 'dark' ? '深炭暗色视图' : '雪花石膏浅色视图'}
            </span>
          </div>

          <div
            className="inline-flex h-9 items-center gap-1 rounded-xl border border-[var(--fs-border)] bg-[var(--fs-surface-subtle)] p-1"
            role="group"
            aria-label="预览外观模式切换"
          >
            <button
              type="button"
              onClick={() => setTheme('dark')}
              aria-pressed={theme === 'dark'}
              className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium transition-colors ${
                theme === 'dark'
                  ? 'border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] text-[var(--fs-text)]'
                  : 'text-[var(--fs-text-secondary)] hover:text-[var(--fs-text)]'
              }`}
            >
              <Moon className="h-4 w-4" aria-hidden="true" />
              <span>暗色</span>
            </button>
            <button
              type="button"
              onClick={() => setTheme('light')}
              aria-pressed={theme === 'light'}
              className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium transition-colors ${
                theme === 'light'
                  ? 'border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] text-[var(--fs-text)]'
                  : 'text-[var(--fs-text-secondary)] hover:text-[var(--fs-text)]'
              }`}
            >
              <Sun className="h-4 w-4" aria-hidden="true" />
              <span>浅色</span>
            </button>
          </div>
        </div>

        <FocusStationPanel theme={theme} />
      </div>
    </div>
  );
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <FocusStationPreviewHost />
    </StrictMode>,
  );
}
