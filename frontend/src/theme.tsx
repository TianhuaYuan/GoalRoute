import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

/**
 * 视觉方向与 token 以 ADR-0017（tokens.css）为准：
 * 默认浅色 #f5f5f7/#ffffff + 暗色 #111114/#18181c，唯一主强调 #0071e3。
 */
export const BRAND = {
  accent: '#0071E3',
  accentDark: '#2997FF',
  fontFamily:
    '"Inter", -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", system-ui, sans-serif',
  fontFamilyCode: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
} as const;

type ThemeMode = 'light' | 'dark';
export type ThemePreference = 'light' | 'dark' | 'system';

interface ThemeModeApi {
  dark: boolean;
  mode: ThemeMode;
  preference: ThemePreference;
  /** 是否已经手动选过主题；未选过时跟随系统 */
  explicit: boolean;
  setPreference: (pref: ThemePreference) => void;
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

const defaultApi: ThemeModeApi = {
  dark: false,
  mode: 'light',
  preference: 'system',
  explicit: false,
  setPreference: () => {},
  toggle: () => {},
};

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
      preference: choice ?? 'system',
      explicit: choice !== null,
      setPreference: (pref: ThemePreference) => {
        if (pref === 'system') {
          window.localStorage.removeItem(STORAGE_KEY);
          setChoice(null);
        } else {
          window.localStorage.setItem(STORAGE_KEY, pref);
          setChoice(pref);
        }
      },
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
