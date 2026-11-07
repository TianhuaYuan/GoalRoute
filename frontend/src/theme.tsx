import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { theme as antdTheme, type ThemeConfig } from 'antd';

/**
 * 视觉方向与 token 以 docs/design/05-visual-direction-and-tokens.md（T01–T98）为准。
 * 页面只能引用 antd token 或 index.css 的 --gr-* 变量，不在这里之外散落色值。
 */
export const BRAND = {
  accent: '#0E6B5C',
  accentDark: '#5FC9B3',
  fontFamily:
    '-apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif',
  fontFamilyCode: 'ui-monospace, "Cascadia Mono", "SFMono-Regular", Consolas, "Liberation Mono", monospace',
} as const;

interface Palette {
  primary: string;
  primaryHover: string;
  primaryActive: string;
  primaryBg: string;
  primaryBorder: string;
  success: string;
  warning: string;
  error: string;
  info: string;
  bgLayout: string;
  bgContainer: string;
  bgElevated: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  textDisabled: string;
  border: string;
  borderSecondary: string;
  fillSecondary: string;
  fillTertiary: string;
  headerBg: string;
  popupShadow: string;
  modalShadow: string;
}

const LIGHT: Palette = {
  primary: '#0E6B5C',
  primaryHover: '#0B594D',
  primaryActive: '#08443B',
  primaryBg: '#E7F2EF',
  primaryBorder: '#A9CFC6',
  success: '#1F7A4D',
  warning: '#A95708',
  error: '#B3261E',
  info: '#2B5F9E',
  bgLayout: '#F5F2EC',
  bgContainer: '#FFFFFF',
  bgElevated: '#FFFFFF',
  text: '#1C1F24',
  textSecondary: '#5A6169',
  textTertiary: '#616973',
  textDisabled: '#A3A9B3',
  border: '#DCD6CB',
  borderSecondary: '#E8E3D9',
  fillSecondary: '#EFEBE3',
  fillTertiary: '#F5F2EC',
  headerBg: '#FFFFFF',
  popupShadow: '0 8px 24px rgba(28, 31, 36, 0.08)',
  modalShadow: '0 16px 48px rgba(28, 31, 36, 0.16)',
};

const DARK: Palette = {
  primary: '#5FC9B3',
  primaryHover: '#7FD8C4',
  primaryActive: '#3FAE99',
  primaryBg: '#17332D',
  primaryBorder: '#2E5D53',
  success: '#6DD39B',
  warning: '#E8A45C',
  error: '#FF8A7A',
  info: '#7FB0E6',
  bgLayout: '#121417',
  bgContainer: '#1A1D21',
  bgElevated: '#22262B',
  text: '#E8E5DE',
  textSecondary: '#A8B0BA',
  textTertiary: '#8C97A3',
  textDisabled: '#6B747E',
  border: '#333941',
  borderSecondary: '#282D33',
  fillSecondary: '#262B31',
  fillTertiary: '#22262B',
  headerBg: '#1A1D21',
  popupShadow: '0 8px 24px rgba(0, 0, 0, 0.48)',
  modalShadow: '0 16px 48px rgba(0, 0, 0, 0.56)',
};

export function buildTheme(dark: boolean): ThemeConfig {
  const palette = dark ? DARK : LIGHT;
  return {
    cssVar: { key: 'goalroute' },
    hashed: true,
    algorithm: dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
    token: {
      colorPrimary: palette.primary,
      colorPrimaryHover: palette.primaryHover,
      colorPrimaryActive: palette.primaryActive,
      colorPrimaryBg: palette.primaryBg,
      colorPrimaryBorder: palette.primaryBorder,
      colorSuccess: palette.success,
      colorWarning: palette.warning,
      colorError: palette.error,
      colorInfo: palette.info,
      colorBgLayout: palette.bgLayout,
      colorBgContainer: palette.bgContainer,
      colorBgElevated: palette.bgElevated,
      colorText: palette.text,
      colorTextSecondary: palette.textSecondary,
      colorTextTertiary: palette.textTertiary,
      colorTextDisabled: palette.textDisabled,
      colorBorder: palette.border,
      colorBorderSecondary: palette.borderSecondary,
      colorSplit: palette.borderSecondary,
      colorFillSecondary: palette.fillSecondary,
      colorFillTertiary: palette.fillTertiary,
      colorTextLightSolid: dark ? '#0B1A17' : '#FFFFFF',
      fontFamily: BRAND.fontFamily,
      fontFamilyCode: BRAND.fontFamilyCode,
      fontSize: 14,
      fontSizeSM: 12,
      fontSizeLG: 16,
      fontSizeHeading1: 30,
      fontSizeHeading2: 24,
      fontSizeHeading3: 20,
      fontSizeHeading4: 16,
      fontSizeHeading5: 14,
      lineHeight: 1.5714,
      lineHeightHeading1: 1.27,
      lineHeightHeading2: 1.27,
      lineHeightHeading3: 1.27,
      lineHeightHeading4: 1.27,
      lineHeightHeading5: 1.27,
      fontWeightStrong: 600,
      borderRadius: 6,
      borderRadiusLG: 10,
      borderRadiusSM: 4,
      borderRadiusXS: 2,
      lineWidth: 1,
      controlHeight: 32,
      controlHeightLG: 40,
      controlHeightSM: 24,
      motionDurationFast: '120ms',
      motionDurationMid: '180ms',
      motionDurationSlow: '240ms',
      motionEaseOut: 'cubic-bezier(0.2, 0, 0, 1)',
      motionEaseInOut: 'cubic-bezier(0.4, 0, 0.2, 1)',
      boxShadow: palette.modalShadow,
      boxShadowSecondary: palette.popupShadow,
      wireframe: false,
    },
    components: {
      Layout: {
        headerBg: palette.headerBg,
        siderBg: palette.bgLayout,
        bodyBg: palette.bgLayout,
      },
      Menu: {
        itemHeight: 36,
        itemBorderRadius: 6,
        itemSelectedBg: palette.primaryBg,
        itemSelectedColor: palette.primary,
        itemHoverBg: palette.fillSecondary,
        groupTitleColor: palette.textTertiary,
      },
      Table: {
        headerBg: 'transparent',
        headerColor: palette.textTertiary,
        headerSplitColor: 'transparent',
        rowHoverBg: dark ? palette.fillTertiary : palette.fillSecondary,
        borderColor: palette.borderSecondary,
        cellPaddingBlock: 10,
        cellPaddingInline: 12,
        cellFontSize: 14,
      },
      Card: {
        bodyPadding: 24,
      },
      Button: {
        primaryShadow: 'none',
        defaultShadow: 'none',
        fontWeight: 500,
        defaultBg: 'transparent',
        defaultColor: palette.text,
        defaultBorderColor: palette.border,
        defaultHoverBg: palette.fillSecondary,
        defaultHoverBorderColor: palette.primaryBorder,
        textHoverBg: palette.fillSecondary,
        linkHoverBg: 'transparent',
        paddingInline: 16,
        contentFontSize: 14,
      },
      Progress: {
        remainingColor: palette.fillSecondary,
      },
      Descriptions: {
        labelBg: palette.bgLayout,
      },
      Input: {
        activeShadow: dark ? '0 0 0 3px rgba(95, 201, 179, 0.20)' : '0 0 0 3px rgba(14, 107, 92, 0.12)',
      },
      Segmented: {
        trackBg: palette.fillSecondary,
      },
      Tooltip: {
        colorBgSpotlight: dark ? '#E8E5DE' : '#1C1F24',
      },
      Tag: {
        defaultBg: palette.bgLayout,
        defaultColor: palette.textSecondary,
      },
      Skeleton: {
        gradientFromColor: palette.fillSecondary,
        gradientToColor: palette.bgContainer,
      },
      Alert: {
        defaultPadding: '12px 14px',
        withDescriptionPadding: '14px 16px',
      },
      Typography: {
        titleMarginBottom: 12,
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
