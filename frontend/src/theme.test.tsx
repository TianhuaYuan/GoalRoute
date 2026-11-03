import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { theme as antdTheme } from 'antd';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BRAND, buildTheme, ThemeModeProvider, useThemeMode } from './theme';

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
  it('浅色与深色按设计 token T01/T13/T55/T65 映射并切换 antd 算法', () => {
    const light = buildTheme(false);
    const dark = buildTheme(true);
    expect(light.algorithm).toBe(antdTheme.defaultAlgorithm);
    expect(dark.algorithm).toBe(antdTheme.darkAlgorithm);
    expect(light.token?.colorPrimary).toBe(BRAND.accent);
    expect(dark.token?.colorPrimary).toBe(BRAND.accentDark);
    expect(light.token?.colorBgLayout).toBe('#F5F2EC');
    expect(dark.token?.colorBgLayout).toBe('#121417');
    expect(light.token?.borderRadius).toBe(6);
    expect(light.token?.borderRadiusLG).toBe(10);
    expect(light.token?.controlHeight).toBe(32);
    expect(light.token?.motionDurationMid).toBe('180ms');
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
});
