import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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
});

afterEach(() => {
  cleanup();
});

function Probe() {
  const { dark, mode, toggle } = useThemeMode();
  return (
    <button aria-label="theme-probe" onClick={toggle}>
      {mode}:{String(dark)}
    </button>
  );
}

describe('theme tokens', () => {
  it('品牌常量对齐 tokens.css 单一主强调色与统一字体，深浅主题切换 data-theme', () => {
    expect(BRAND.accent).toBe('#0071E3');
    expect(BRAND.accentDark).toBe('#2997FF');
    expect(BRAND.fontFamily).toContain('Inter');
    expect(BRAND.fontFamily).toContain('PingFang SC');
  });
});

describe('ThemeModeProvider', () => {
  it('读取并保存模式，切换后写入 localStorage 与 data-theme', () => {
    render(
      <ThemeModeProvider>
        <Probe />
      </ThemeModeProvider>,
    );
    const button = screen.getByLabelText('theme-probe');
    expect(button.textContent).toContain('light');
    fireEvent.click(button);
    expect(button.textContent).toContain('dark');
    expect(window.localStorage.getItem('goalroute-theme')).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.style.colorScheme).toBe('dark');
  });

  it('优先使用已保存的偏好', () => {
    window.localStorage.setItem('goalroute-theme', 'dark');
    render(
      <ThemeModeProvider>
        <Probe />
      </ThemeModeProvider>,
    );
    expect(screen.getByLabelText('theme-probe').textContent).toContain('dark');
  });

  it('未手动选择时跟随系统深色，且不写 localStorage', () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: true,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
    try {
      render(
        <ThemeModeProvider>
          <Probe />
        </ThemeModeProvider>,
      );
      expect(screen.getByLabelText('theme-probe').textContent).toContain('dark');
      expect(window.localStorage.getItem('goalroute-theme')).toBeNull();
      expect(document.documentElement.classList.contains('dark')).toBe(true);
    } finally {
      window.matchMedia = original;
    }
  });
});
