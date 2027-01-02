import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

/**
 * 视觉方向与 token 以 GoalRoute 2.0 Obsidian Precision / Alabaster（tokens.css）为准：
 * 默认 Obsidian Precision 暗色 4 层 OKLCH 表面，支持一键切换 Alabaster 浅色与显式跟随系统。
 */
export const BRAND = {
  accent: '#0071E3',
  accentDark: '#2997FF',
  cyan: '#0891B2',
  cyanDark: '#22D3EE',
  ai: '#6D28D9',
  aiDark: '#A78BFA',
  fontFamily:
    '"Inter Variable", "Inter", -apple-system, BlinkMacSystemFont, "PingFang SC", "HarmonyOS Sans SC", "Noto Sans SC", system-ui, sans-serif',
  fontFamilyCode:
    '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
} as const;

type ThemeMode = 'light' | 'dark';
export type ThemePreference = 'light' | 'dark' | 'system';

interface ThemeModeApi {
  dark: boolean;
  mode: ThemeMode;
  preference: ThemePreference;
  /** 是否已经手动锁定了明暗模式（light/dark） */
  explicit: boolean;
  setPreference: (pref: ThemePreference) => void;
  toggle: () => void;
}

const STORAGE_KEY = 'goalroute-theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';

function readStoredPreference(): ThemePreference | null {
  if (typeof window === 'undefined') return null;
  const stored = window.localStorage.getItem(STORAGE_KEY);
  if (stored === 'light' || stored === 'dark' || stored === 'system') {
    return stored;
  }
  return null;
}

function systemDark(): boolean {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.(DARK_QUERY).matches);
}

const defaultApi: ThemeModeApi = {
  dark: true,
  mode: 'dark',
  preference: 'dark',
  explicit: false,
  setPreference: () => {},
  toggle: () => {},
};

const ThemeModeContext = createContext<ThemeModeApi>(defaultApi);

export function ThemeModeProvider({ children }: { children: ReactNode }) {
  /* 无 localStorage 时默认进入 Obsidian Precision 暗色；仅在用户显式选择 'system' 时跟随系统 */
  const [storedPref, setStoredPref] = useState<ThemePreference | null>(readStoredPreference);
  const [system, setSystem] = useState(systemDark);

  useEffect(() => {
    const media = window.matchMedia?.(DARK_QUERY);
    if (!media) return;
    const onChange = (event: MediaQueryListEvent) => setSystem(event.matches);
    media.addEventListener?.('change', onChange);
    return () => media.removeEventListener?.('change', onChange);
  }, []);

  const preference: ThemePreference = storedPref ?? 'dark';
  const mode: ThemeMode = preference === 'system' ? (system ? 'dark' : 'light') : preference;

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = mode;
    root.classList.toggle('dark', mode === 'dark');
    root.classList.toggle('light', mode === 'light');
    root.style.colorScheme = mode;
  }, [mode]);

  const api = useMemo<ThemeModeApi>(
    () => ({
      dark: mode === 'dark',
      mode,
      preference,
      explicit: storedPref === 'light' || storedPref === 'dark',
      setPreference: (pref: ThemePreference) => {
        window.localStorage.setItem(STORAGE_KEY, pref);
        setStoredPref(pref);
      },
      toggle: () => {
        const next: ThemeMode = mode === 'dark' ? 'light' : 'dark';
        window.localStorage.setItem(STORAGE_KEY, next);
        setStoredPref(next);
      },
    }),
    [mode, preference, storedPref],
  );

  return <ThemeModeContext.Provider value={api}>{children}</ThemeModeContext.Provider>;
}

export function useThemeMode(): ThemeModeApi {
  return useContext(ThemeModeContext);
}
