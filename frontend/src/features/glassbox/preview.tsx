import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import './glassbox.css';
import { GlassboxStudioPanel } from './GlassboxStudioPanel';
import type { GlassboxThemeMode } from './GlassboxStudioPanel';

function resolveInitialHostTheme(): 'dark' | 'light' {
  if (typeof window === 'undefined') return 'dark';
  const param = new URLSearchParams(window.location.search).get('theme');
  return param === 'light' ? 'light' : 'dark';
}

function GlassboxPreviewHost() {
  const [hostTheme, setHostTheme] = useState<'dark' | 'light'>(resolveInitialHostTheme);
  const [studioTheme, setStudioTheme] = useState<GlassboxThemeMode>(() =>
    resolveInitialHostTheme() === 'light' ? 'light' : 'obsidian',
  );

  // Sync outer documentElement strictly with F1 tokens.css Obsidian & Alabaster selectors
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = hostTheme;
    root.classList.toggle('dark', hostTheme === 'dark');
    root.classList.toggle('light', hostTheme === 'light');
  }, [hostTheme]);

  const switchHostTheme = (mode: 'dark' | 'light') => {
    setHostTheme(mode);
    setStudioTheme(mode === 'dark' ? 'obsidian' : 'light');
  };

  const handleStudioThemeChange = (mode: GlassboxThemeMode) => {
    setStudioTheme(mode);
    if (mode === 'obsidian') {
      setHostTheme('dark');
    } else if (mode === 'light') {
      setHostTheme('light');
    }
  };

  return (
    <div
      className="gr-ambient-stage min-h-screen w-full px-4 py-5 transition-colors duration-200 sm:px-6 lg:px-8"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        color: 'var(--gr-ink-1)',
      }}
    >
      <div className="mx-auto max-w-[1400px] space-y-4">
        <div
          className="gr-surface-card flex flex-wrap items-center justify-between gap-3 rounded-[12px] px-4 py-2.5 text-xs"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--gr-border)',
            color: 'var(--gr-ink-1)',
          }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold tracking-wider uppercase"
              style={{ color: 'var(--gr-cyan)' }}
            >
              <span
                className="inline-block h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: 'var(--gr-cyan)' }}
              />
              F2 Glassbox Standalone Preview · :5182
            </span>
            <span style={{ color: 'var(--gr-border-strong)' }}>|</span>
            <span style={{ color: 'var(--gr-ink-2)' }}>
              F1 {hostTheme === 'dark' ? 'Obsidian Precision' : 'Alabaster Editorial'} 宿主令牌直连 · 本地高保真求解与审计引擎
            </span>
          </div>

          <div
            className="flex items-center gap-1.5"
            role="group"
            aria-label="预览宿主主题切换"
          >
            <button
              type="button"
              onClick={() => switchHostTheme('dark')}
              aria-pressed={hostTheme === 'dark'}
              className="cursor-pointer rounded-[8px] border px-2.5 py-1 text-[11px] font-medium transition-colors"
              style={{
                borderColor:
                  hostTheme === 'dark' ? 'var(--gr-cyan-border)' : 'var(--gr-border)',
                backgroundColor:
                  hostTheme === 'dark' ? 'var(--gr-cyan-soft)' : 'transparent',
                color: hostTheme === 'dark' ? 'var(--gr-cyan)' : 'var(--gr-ink-2)',
              }}
            >
              宿主暗色（曜石）
            </button>
            <button
              type="button"
              onClick={() => switchHostTheme('light')}
              aria-pressed={hostTheme === 'light'}
              className="cursor-pointer rounded-[8px] border px-2.5 py-1 text-[11px] font-medium transition-colors"
              style={{
                borderColor:
                  hostTheme === 'light' ? 'var(--gr-cyan-border)' : 'var(--gr-border)',
                backgroundColor:
                  hostTheme === 'light' ? 'var(--gr-cyan-soft)' : 'transparent',
                color: hostTheme === 'light' ? 'var(--gr-cyan)' : 'var(--gr-ink-2)',
              }}
            >
              宿主浅色（雪花石膏）
            </button>
          </div>
        </div>

        <GlassboxStudioPanel
          goalId="goal_python_8w"
          goalTitle="八周 Python 异步实战与工程交付"
          demoMode
          defaultTheme={studioTheme}
          onThemeChange={handleStudioThemeChange}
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
