import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import './glassbox.css';
import { GlassboxStudioPanel } from './GlassboxStudioPanel';
import type { GlassboxThemeMode } from './GlassboxStudioPanel';

function GlassboxPreviewHost() {
  const [hostMode, setHostMode] = useState<'dark' | 'light'>('dark');
  const [studioTheme, setStudioTheme] = useState<GlassboxThemeMode>('obsidian');

  useEffect(() => {
    const root = document.documentElement;
    if (hostMode === 'dark') {
      root.classList.add('dark');
      root.setAttribute('data-theme', 'dark');
    } else {
      root.classList.remove('dark');
      root.setAttribute('data-theme', 'light');
    }
  }, [hostMode]);

  const switchHostTheme = (mode: 'dark' | 'light') => {
    setHostMode(mode);
    setStudioTheme(mode === 'dark' ? 'obsidian' : 'light');
  };

  const handleStudioThemeChange = (mode: GlassboxThemeMode) => {
    setStudioTheme(mode);
    if (mode === 'obsidian') {
      setHostMode('dark');
    } else if (mode === 'light') {
      setHostMode('light');
    }
  };

  return (
    <div
      className="min-h-screen w-full px-4 py-5 sm:px-6 lg:px-8 transition-colors duration-200"
      style={{
        backgroundColor: hostMode === 'dark' ? '#05060a' : '#f4f4f2',
        color: hostMode === 'dark' ? '#f3f5f9' : '#14151a',
      }}
    >
      <div className="mx-auto max-w-[1400px] space-y-4">
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border px-4 py-2.5 text-xs"
          style={{
            borderColor:
              hostMode === 'dark' ? 'rgba(255,255,255,0.10)' : 'rgba(17,17,19,0.10)',
            backgroundColor:
              hostMode === 'dark' ? 'rgba(15,17,25,0.85)' : 'rgba(255,255,255,0.9)',
          }}
        >
          <div className="flex items-center gap-2">
            <span className="font-mono text-[11px] font-semibold tracking-wider uppercase opacity-75">
              F2 Glassbox Standalone Preview · :5182
            </span>
            <span className="opacity-40">|</span>
            <span className="opacity-80">
              独立调试容器（零外部外壳侵入，直连本地高保真求解与审计引擎）
            </span>
          </div>

          <div className="flex items-center gap-1.5" role="group" aria-label="预览宿主主题切换">
            <button
              type="button"
              onClick={() => switchHostTheme('dark')}
              aria-pressed={hostMode === 'dark'}
              className="rounded-[8px] border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer"
              style={{
                borderColor:
                  hostMode === 'dark' ? 'rgba(34,211,238,0.5)' : 'rgba(17,17,19,0.12)',
                backgroundColor:
                  hostMode === 'dark' ? 'rgba(34,211,238,0.14)' : 'transparent',
                color: hostMode === 'dark' ? '#22d3ee' : '#4b505d',
              }}
            >
              宿主暗色（曜石）
            </button>
            <button
              type="button"
              onClick={() => switchHostTheme('light')}
              aria-pressed={hostMode === 'light'}
              className="rounded-[8px] border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer"
              style={{
                borderColor:
                  hostMode === 'light' ? 'rgba(3,105,136,0.45)' : 'rgba(255,255,255,0.12)',
                backgroundColor:
                  hostMode === 'light' ? 'rgba(3,105,136,0.10)' : 'transparent',
                color: hostMode === 'light' ? '#036988' : '#a1a8b8',
              }}
            >
              宿主浅色（纸面）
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
