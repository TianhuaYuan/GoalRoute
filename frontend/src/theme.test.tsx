import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  GlowCard,
  ObsidianAiButton,
  SlidingNumber,
  SmoothCollapse,
  ThemeToggle,
} from './shared/motion/Primitives';
import { GR_DURATION, GR_EASE, GR_REDUCED_FADE, GR_SPRINGS } from './shared/motion/motionTokens';
import {
  GOAL_COLOR_TOKENS,
  getChartPalette,
  getObsidianSurfaceTokens,
} from './shared/styles/themeTokens';
import { BRAND, ThemeModeProvider, useThemeMode } from './theme';

beforeAll(() => {
  if (!window.matchMedia) {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
  }
});

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.classList.remove('dark', 'light');
  delete document.documentElement.dataset.theme;
  document.documentElement.style.colorScheme = '';
});

afterEach(() => {
  cleanup();
});

function Probe() {
  const { dark, mode, preference, explicit, toggle, setPreference } = useThemeMode();
  return (
    <div>
      <button type="button" aria-label="theme-probe" onClick={toggle}>
        {mode}:{String(dark)}:{preference}:{String(explicit)}
      </button>
      <button type="button" aria-label="set-system" onClick={() => setPreference('system')}>
        system
      </button>
      <button type="button" aria-label="set-light" onClick={() => setPreference('light')}>
        light
      </button>
    </div>
  );
}

describe('theme tokens', () => {
  it('品牌常量保持兼容并导出字体栈', () => {
    expect(BRAND.accent).toBe('#0071E3');
    expect(BRAND.accentDark).toBe('#2997FF');
    expect(BRAND.fontFamily).toContain('Inter');
    expect(BRAND.fontFamily).toContain('PingFang SC');
  });
});

describe('ThemeModeProvider', () => {
  it('无 localStorage 时默认启用 Obsidian Precision 暗色模式', () => {
    render(
      <ThemeModeProvider>
        <Probe />
      </ThemeModeProvider>,
    );
    const button = screen.getByLabelText('theme-probe');
    expect(button.textContent).toBe('dark:true:dark:false');
    expect(window.localStorage.getItem('goalroute-theme')).toBeNull();
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.classList.contains('light')).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe('dark');
  });

  it('一键 toggle 切换至 Alabaster 浅色并持久化到 localStorage 与 DOM', () => {
    render(
      <ThemeModeProvider>
        <Probe />
      </ThemeModeProvider>,
    );
    const button = screen.getByLabelText('theme-probe');
    fireEvent.click(button);
    expect(button.textContent).toBe('light:false:light:true');
    expect(window.localStorage.getItem('goalroute-theme')).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.classList.contains('light')).toBe(true);
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe('light');

    fireEvent.click(button);
    expect(button.textContent).toBe('dark:true:dark:true');
    expect(window.localStorage.getItem('goalroute-theme')).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.classList.contains('light')).toBe(false);
  });

  it('优先读取已保存的 Alabaster 浅色偏好', () => {
    window.localStorage.setItem('goalroute-theme', 'light');
    render(
      <ThemeModeProvider>
        <Probe />
      </ThemeModeProvider>,
    );
    expect(screen.getByLabelText('theme-probe').textContent).toBe('light:false:light:true');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.classList.contains('light')).toBe(true);
  });

  it('显式选择 system 时持久化并实时跟随系统深浅色变化', () => {
    const original = window.matchMedia;
    let listener: ((event: MediaQueryListEvent) => void) | null = null;
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: (_: string, cb: (event: MediaQueryListEvent) => void) => {
        listener = cb;
      },
      removeEventListener: () => {
        listener = null;
      },
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;

    try {
      render(
        <ThemeModeProvider>
          <Probe />
        </ThemeModeProvider>,
      );

      fireEvent.click(screen.getByLabelText('set-system'));
      expect(window.localStorage.getItem('goalroute-theme')).toBe('system');
      expect(screen.getByLabelText('theme-probe').textContent).toBe('light:false:system:false');
      expect(document.documentElement.dataset.theme).toBe('light');
      expect(document.documentElement.classList.contains('light')).toBe(true);

      act(() => {
        listener?.({ matches: true } as MediaQueryListEvent);
      });
      expect(screen.getByLabelText('theme-probe').textContent).toBe('dark:true:system:false');
      expect(document.documentElement.dataset.theme).toBe('dark');
      expect(document.documentElement.classList.contains('dark')).toBe(true);
    } finally {
      window.matchMedia = original;
    }
  });
});

describe('themeTokens & motionTokens', () => {
  it('导出 Obsidian 4 层表面令牌、Goal 5 色映射与图表色板', () => {
    const surfaces = getObsidianSurfaceTokens();
    expect(surfaces.canvas).toBeTruthy();
    expect(surfaces.surface).toBeTruthy();
    expect(surfaces.elevated).toBeTruthy();
    expect(surfaces.overlay).toBeTruthy();
    expect(surfaces.sidebar).toBeTruthy();

    expect(Object.keys(GOAL_COLOR_TOKENS)).toEqual([
      'cyan',
      'violet',
      'emerald',
      'amber',
      'rose',
    ]);
    expect(GOAL_COLOR_TOKENS.cyan.solid).toBe('var(--gr-goal-cyan)');
    expect(GOAL_COLOR_TOKENS.violet.solid).toBe('var(--gr-goal-violet)');

    const palette = getChartPalette();
    expect(palette.series).toHaveLength(5);
  });

  it('导出完整的 Motion 14 弹簧与降级预设', () => {
    expect(GR_SPRINGS.snappy.type).toBe('spring');
    expect(GR_SPRINGS.popover.type).toBe('spring');
    expect(GR_SPRINGS.drawer.type).toBe('spring');
    expect(GR_SPRINGS.spatial.type).toBe('spring');
    expect(GR_SPRINGS.tactilePop.type).toBe('spring');
    expect(GR_REDUCED_FADE.duration).toBe(0.12);
    expect(GR_DURATION.fast).toBe(0.15);
    expect(GR_EASE.breath).toHaveLength(4);
  });
});

describe('Motion Primitives', () => {
  it('ObsidianAiButton 渲染棱光样式、加载态与无 title 属性', () => {
    const { rerender } = render(<ObsidianAiButton>AI 智能重排</ObsidianAiButton>);
    const btn = screen.getByRole('button', { name: 'AI 智能重排' });
    expect(btn.className).toContain('gr-btn-ai');
    expect(btn.getAttribute('title')).toBeNull();

    rerender(
      <ObsidianAiButton loading loadingLabel="求解约束中…">
        AI 智能重排
      </ObsidianAiButton>,
    );
    const loadingBtn = screen.getByRole('button', { name: '求解约束中…' });
    expect(loadingBtn).toHaveProperty('disabled', true);
    expect(loadingBtn.getAttribute('data-generating')).toBe('true');
    expect(loadingBtn.getAttribute('aria-busy')).toBe('true');
  });

  it('SlidingNumber 以等宽数字精确渲染并响应数值变化', () => {
    const { rerender } = render(<SlidingNumber value={68} suffix="%" />);
    const metric = screen.getByLabelText('68%');
    expect(metric.textContent).toBe('68%');
    expect(metric.className).toContain('tabular-nums');

    rerender(<SlidingNumber value={74.5} prefix="+" suffix="h" decimals={1} />);
    const updated = screen.getByLabelText('+74.5h');
    expect(updated.textContent).toBe('+74.5h');
  });

  it('GlowCard 与 SmoothCollapse 正确切换发光语义与折叠内容', () => {
    const { rerender } = render(
      <GlowCard glow="ai" interactive data-testid="glow-card">
        <SmoothCollapse open={true}>
          <p>微步拆解结果</p>
        </SmoothCollapse>
      </GlowCard>,
    );
    const card = screen.getByTestId('glow-card');
    expect(card.className).toContain('gr-glow-border');
    expect(card.getAttribute('data-glow')).toBe('ai');
    expect(screen.getByText('微步拆解结果')).toBeTruthy();

    rerender(
      <GlowCard glow="cyan" data-testid="glow-card">
        <SmoothCollapse open={false}>
          <p>微步拆解结果</p>
        </SmoothCollapse>
      </GlowCard>,
    );
    expect(screen.getByTestId('glow-card').getAttribute('data-glow')).toBe('cyan');
  });

  it('ThemeToggle 一键切换暗色与 Alabaster 浅色且零 title 属性', () => {
    render(
      <ThemeModeProvider>
        <ThemeToggle />
      </ThemeModeProvider>,
    );
    const toggleBtn = screen.getByRole('button', { name: '切换至 Alabaster 浅色模式' });
    expect(toggleBtn.getAttribute('title')).toBeNull();
    fireEvent.click(toggleBtn);
    expect(screen.getByRole('button', { name: '切换至 Obsidian 暗色模式' })).toBeTruthy();
    expect(document.documentElement.dataset.theme).toBe('light');
  });
});
