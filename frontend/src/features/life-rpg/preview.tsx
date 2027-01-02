import { Moon, Sun } from 'lucide-react';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import { LifeRpgPanel } from './LifeRpgPanel';
import type { LifeRpgThemeMode } from './types';

function resolveInitialTheme(): LifeRpgThemeMode {
  if (typeof window === 'undefined') return 'dark';
  const param = new URLSearchParams(window.location.search).get('theme');
  return param === 'light' ? 'light' : 'dark';
}

function LifeRpgPreviewHost() {
  const [theme, setTheme] = useState<LifeRpgThemeMode>(resolveInitialTheme);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.classList.toggle('dark', theme === 'dark');
    root.classList.toggle('light', theme === 'light');
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('theme', theme);
      window.history.replaceState(null, '', url.toString());
    }
  }, [theme]);

  return (
    <div
      className="gr-ambient-stage min-h-screen w-full transition-colors duration-200"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        color: 'var(--gr-text)',
      }}
    >
      <div className="mx-auto max-w-[1260px] space-y-5 px-5 py-4 sm:px-8 lg:px-10 lg:py-4">
        <div className="lrpg-no-print flex flex-wrap items-center justify-between gap-3 border-b border-[var(--gr-border)] pb-3">
          <div className="flex items-center gap-3 text-[13.5px]">
            <span
              className="inline-block h-2 w-2 rounded-full bg-[var(--gr-accent)]"
              aria-hidden="true"
            />
            <span className="font-medium text-[var(--gr-text)]">GoalRoute · 空间二 专注与复盘</span>
            <span
              className="inline-block h-3.5 w-px bg-[var(--gr-border-strong)]"
              aria-hidden="true"
            />
            <span className="text-[var(--gr-text-muted)]">
              {theme === 'dark' ? '暗夜工坊主题' : '暖瓷纸感主题'}
            </span>
          </div>

          <div
            className="inline-flex h-9 items-center gap-1 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-1"
            role="group"
            aria-label="界面外观切换"
          >
            <button
              type="button"
              onClick={() => setTheme('dark')}
              aria-pressed={theme === 'dark'}
              className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-[6px] px-3 text-[13px] font-medium transition-colors ${
                theme === 'dark'
                  ? 'border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] text-[var(--gr-text)]'
                  : 'text-[var(--gr-text-secondary)] hover:text-[var(--gr-text)]'
              }`}
            >
              <Moon className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              <span>暗夜工坊</span>
            </button>
            <button
              type="button"
              onClick={() => setTheme('light')}
              aria-pressed={theme === 'light'}
              className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-[6px] px-3 text-[13px] font-medium transition-colors ${
                theme === 'light'
                  ? 'border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] text-[var(--gr-text)]'
                  : 'text-[var(--gr-text-secondary)] hover:text-[var(--gr-text)]'
              }`}
            >
              <Sun className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              <span>暖瓷纸感</span>
            </button>
          </div>
        </div>

        <LifeRpgPanel theme={theme} />
      </div>
    </div>
  );
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <LifeRpgPreviewHost />
    </StrictMode>,
  );
}
