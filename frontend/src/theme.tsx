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
  /** 是否已经手动选过主题；未选过时跟随系统 */
  explicit: boolean;
  toggle: () => void;
}

const STORAGE_KEY = 'goalroute-theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';

function storedMode(): ThemeMode | null {
  if (typeof window === 'undefined') return null;
  const stored = window.localStorage.getItem(STORAGE_KEY);
  return stored === 'light' || stored === 'dark' ? stored : null;
}

function systemDark(): boolean {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.(DARK_QUERY).matches);
}

const defaultApi: ThemeModeApi = { dark: false, mode: 'light', explicit: false, toggle: () => {} };

const ThemeModeContext = createContext<ThemeModeApi>(defaultApi);

export function ThemeModeProvider({ children }: { children: ReactNode }) {
  /* 只持久化「手动选择」；null 表示跟随系统，系统变化时实时跟随 */
  const [choice, setChoice] = useState<ThemeMode | null>(storedMode);
  const [system, setSystem] = useState(systemDark);

  useEffect(() => {
    const media = window.matchMedia?.(DARK_QUERY);
    if (!media) return;
    const onChange = (event: MediaQueryListEvent) => setSystem(event.matches);
    media.addEventListener?.('change', onChange);
    return () => media.removeEventListener?.('change', onChange);
  }, []);

  const mode: ThemeMode = choice ?? (system ? 'dark' : 'light');

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = mode;
    root.classList.toggle('dark', mode === 'dark');
    root.style.colorScheme = mode;
  }, [mode]);

  const api = useMemo<ThemeModeApi>(
    () => ({
      dark: mode === 'dark',
      mode,
      explicit: choice !== null,
      toggle: () => {
        const next: ThemeMode = mode === 'dark' ? 'light' : 'dark';
        window.localStorage.setItem(STORAGE_KEY, next);
        setChoice(next);
      },
    }),
    [choice, mode],
  );

  return <ThemeModeContext.Provider value={api}>{children}</ThemeModeContext.Provider>;
}

export function useThemeMode(): ThemeModeApi {
  return useContext(ThemeModeContext);
}
