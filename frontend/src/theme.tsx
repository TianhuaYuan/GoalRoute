import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

/**
 * 视觉方向与 token 以 docs/design/05-visual-direction-and-tokens.md（T01–T98）为准。
 * antd 已经从生产代码清零；页面只引用 index.css 的 --gr-* 语义变量，
 * 这里只保留品牌常量与深浅主题切换，不再生成组件库主题配置。
 */
export const BRAND = {
  accent: '#0E6B5C',
  accentDark: '#5FC9B3',
  fontFamily:
    '-apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif',
  fontFamilyCode: 'ui-monospace, "Cascadia Mono", "SFMono-Regular", Consolas, "Liberation Mono", monospace',
} as const;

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
