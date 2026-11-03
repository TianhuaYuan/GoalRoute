import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { theme as antdTheme, type ThemeConfig } from 'antd';

/**
 * GoalRoute 的视觉方向：克制的深绿主色 + 暖灰底 + 宽版编辑式排版。
 * 只使用 antd 6 token，不引入自带主题的 UI 体系；所有页面共享这一份配置。
 */
export const BRAND = {
  accent: '#33584A',
  accentDark: '#3C7F65',
  accentSoft: '#E6EFEA',
  warmCanvas: '#F3F1EB',
  warmSurface: '#FCFBF7',
  ink: '#17201C',
  inkMuted: '#5B635E',
  darkCanvas: '#0E1110',
  darkSurface: '#171B19',
  darkInk: '#ECF1EE',
  fontFamily:
    "'Avenir Next', 'Segoe UI Variable', 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', system-ui, sans-serif",
} as const;

export function buildTheme(dark: boolean): ThemeConfig {
  const accent = dark ? BRAND.accentDark : BRAND.accent;
  return {
    algorithm: dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
    token: {
      colorPrimary: accent,
      colorInfo: accent,
      colorSuccess: dark ? '#6FBF93' : '#3F7D5A',
      colorWarning: dark ? '#E0A45A' : '#A66A1F',
      colorError: dark ? '#F0857A' : '#B42318',
      colorBgLayout: dark ? BRAND.darkCanvas : BRAND.warmCanvas,
      colorBgContainer: dark ? BRAND.darkSurface : BRAND.warmSurface,
      colorText: dark ? BRAND.darkInk : BRAND.ink,
      colorTextSecondary: dark ? '#A8B3AD' : BRAND.inkMuted,
      colorBorderSecondary: dark ? '#2A312E' : '#E2DED4',
      borderRadius: 10,
      borderRadiusLG: 14,
      controlHeight: 36,
      fontFamily: BRAND.fontFamily,
      fontSize: 14,
      wireframe: false,
      boxShadowSecondary: dark
        ? '0 10px 30px rgba(0, 0, 0, 0.35)'
        : '0 10px 28px rgba(23, 32, 28, 0.07)',
    },
    components: {
      Button: {
        fontWeight: 600,
        primaryShadow: 'none',
        defaultShadow: 'none',
      },
      Menu: {
        itemBorderRadius: 8,
        itemHeight: 38,
      },
      Layout: {
        headerBg: dark ? BRAND.darkSurface : BRAND.warmSurface,
        siderBg: dark ? BRAND.darkSurface : BRAND.warmSurface,
        bodyBg: dark ? BRAND.darkCanvas : BRAND.warmCanvas,
      },
    },
  };
}

type ThemeMode = 'light' | 'dark';

interface ThemeModeApi {
  dark: boolean;
  mode: ThemeMode;
  toggle: () => void;
}

const STORAGE_KEY = 'goalroute-theme';

function initialMode(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  const stored = window.localStorage.getItem(STORAGE_KEY);
  if (stored === 'light' || stored === 'dark') return stored;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

const defaultApi: ThemeModeApi = { dark: false, mode: 'light', toggle: () => {} };

const ThemeModeContext = createContext<ThemeModeApi>(defaultApi);

export function ThemeModeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<ThemeMode>(initialMode);

  useEffect(() => {
    document.documentElement.dataset.theme = mode;
    document.documentElement.style.colorScheme = mode;
    window.localStorage.setItem(STORAGE_KEY, mode);
  }, [mode]);

  const api = useMemo<ThemeModeApi>(
    () => ({
      dark: mode === 'dark',
      mode,
      toggle: () => setMode((current) => (current === 'dark' ? 'light' : 'dark')),
    }),
    [mode],
  );

  return <ThemeModeContext.Provider value={api}>{children}</ThemeModeContext.Provider>;
}

export function useThemeMode(): ThemeModeApi {
  return useContext(ThemeModeContext);
}
