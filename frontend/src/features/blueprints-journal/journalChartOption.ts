import type { EChartsOption } from 'echarts';
import type { JournalThemeMode, MoodEfficiencyStat } from './journalTypes';

interface JournalChartTokens {
  ink1: string;
  ink2: string;
  ink3: string;
  surface: string;
  elevated: string;
  border: string;
  borderStrong: string;
  accent: string;
  ai: string;
  emerald: string;
  chartGrid: string;
  trackBg: string;
  hoverWash: string;
  fontSans: string;
}

const DARK_FALLBACK_TOKENS: JournalChartTokens = {
  ink1: '#F4F6FA',
  ink2: '#B8C0D0',
  ink3: '#8E99AD',
  surface: '#141822',
  elevated: '#1C2130',
  border: 'rgba(226, 232, 240, 0.09)',
  borderStrong: 'rgba(226, 232, 240, 0.18)',
  accent: '#F5A623',
  ai: '#818CF8',
  emerald: '#34D399',
  chartGrid: 'rgba(226, 232, 240, 0.08)',
  trackBg: 'rgba(226, 232, 240, 0.065)',
  hoverWash: 'rgba(226, 232, 240, 0.045)',
  fontSans:
    "'Inter Variable', 'Inter', 'SF Pro Display', 'PingFang SC', 'HarmonyOS Sans SC', 'Noto Sans SC', -apple-system, sans-serif",
};

const LIGHT_FALLBACK_TOKENS: JournalChartTokens = {
  ink1: '#181716',
  ink2: '#4B4843',
  ink3: '#66625B',
  surface: '#FFFFFF',
  elevated: '#F6F3EE',
  border: 'rgba(24, 23, 22, 0.09)',
  borderStrong: 'rgba(24, 23, 22, 0.17)',
  accent: '#A83D1B',
  ai: '#4338CA',
  emerald: '#046C4E',
  chartGrid: 'rgba(24, 23, 22, 0.07)',
  trackBg: 'rgba(24, 23, 22, 0.06)',
  hoverWash: 'rgba(24, 23, 22, 0.035)',
  fontSans:
    "'Inter Variable', 'Inter', 'SF Pro Display', 'PingFang SC', 'HarmonyOS Sans SC', 'Noto Sans SC', -apple-system, sans-serif",
};

function detectRootTheme(): JournalThemeMode {
  if (typeof document === 'undefined') return 'dark';
  const root = document.documentElement;
  const body = document.body;
  if (
    root.getAttribute('data-theme') === 'light' ||
    root.classList.contains('light') ||
    body?.getAttribute('data-theme') === 'light' ||
    body?.classList.contains('light')
  ) {
    return 'light';
  }
  return 'dark';
}

function readStyleToken(
  style: CSSStyleDeclaration | null,
  varName: string,
  fallback: string,
): string {
  if (!style) return fallback;
  const value = style.getPropertyValue(varName).trim();
  return value || fallback;
}

export function resolveJournalChartTokens(
  theme: JournalThemeMode,
  scopeElement?: HTMLElement | null,
): JournalChartTokens {
  const fallback = theme === 'light' ? LIGHT_FALLBACK_TOKENS : DARK_FALLBACK_TOKENS;
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return fallback;
  }

  let targetStyle: CSSStyleDeclaration | null = null;
  if (scopeElement) {
    targetStyle = window.getComputedStyle(scopeElement);
  } else if (detectRootTheme() === theme) {
    targetStyle = window.getComputedStyle(document.documentElement);
  }

  return {
    ink1: readStyleToken(targetStyle, '--gr-ink-1', fallback.ink1),
    ink2: readStyleToken(targetStyle, '--gr-ink-2', fallback.ink2),
    ink3: readStyleToken(targetStyle, '--gr-ink-3', fallback.ink3),
    surface: readStyleToken(targetStyle, '--gr-surface', fallback.surface),
    elevated: readStyleToken(targetStyle, '--bg-elevated', fallback.elevated),
    border: readStyleToken(targetStyle, '--gr-border', fallback.border),
    borderStrong: readStyleToken(targetStyle, '--gr-border-strong', fallback.borderStrong),
    accent: readStyleToken(targetStyle, '--gr-accent', fallback.accent),
    ai: readStyleToken(targetStyle, '--gr-ai', fallback.ai),
    emerald: readStyleToken(targetStyle, '--gr-emerald', fallback.emerald),
    chartGrid: readStyleToken(targetStyle, '--gr-chart-grid', fallback.chartGrid),
    trackBg: fallback.trackBg,
    hoverWash: fallback.hoverWash,
    fontSans: readStyleToken(targetStyle, '--gr-font-sans', fallback.fontSans),
  };
}

export interface BuildMoodChartOptions {
  compact?: boolean;
  reducedMotion?: boolean;
  scopeElement?: HTMLElement | null;
}

export function buildMoodEfficiencyChartOption(
  stats: MoodEfficiencyStat[],
  theme: JournalThemeMode = 'dark',
  options: BuildMoodChartOptions = {},
): EChartsOption {
  const { compact = false, reducedMotion = false, scopeElement = null } = options;
  const tokens = resolveJournalChartTokens(theme, scopeElement);

  const categories = stats.map((item) => item.label);
  const focusValues = stats.map((item) => item.avgFocusMinutes);
  const completionValues = stats.map((item) => item.completionRate);

  const peakFocus = focusValues.reduce((max, val) => (val > max ? val : max), 0);
  const focusAxisMax = Math.max(120, Math.ceil((peakFocus + 16) / 40) * 40);
  const focusAxisInterval = focusAxisMax / 4;

  return {
    animation: !reducedMotion,
    animationDuration: 360,
    animationEasing: 'cubicOut',
    textStyle: {
      fontFamily: tokens.fontSans,
      fontSize: 13,
      color: tokens.ink2,
    },
    grid: {
      left: compact ? 48 : 54,
      right: compact ? 72 : 76,
      top: compact ? 8 : 6,
      bottom: compact ? 8 : 24,
      containLabel: false,
    },
    tooltip: {
      trigger: 'axis',
      confine: true,
      axisPointer: {
        type: 'shadow',
        shadowStyle: {
          color: tokens.hoverWash,
        },
      },
      backgroundColor: tokens.elevated,
      borderColor: tokens.borderStrong,
      borderWidth: 1,
      padding: [10, 14],
      textStyle: {
        color: tokens.ink1,
        fontSize: 13,
        fontFamily: tokens.fontSans,
      },
      formatter: (params: unknown) => {
        const list = Array.isArray(params) ? params : [params];
        const first = list[0] as { dataIndex?: number } | undefined;
        const idx = typeof first?.dataIndex === 'number' ? first.dataIndex : 0;
        const stat = stats[idx];
        if (!stat) return '';
        return [
          `<div style="font-size:13px;line-height:1.6;min-width:156px;font-variant-numeric:tabular-nums;">`,
          `<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:6px;">`,
          `<span style="font-weight:600;color:${tokens.ink1};">${stat.label}状态</span>`,
          `<span style="color:${tokens.ink3};">${stat.sampleCount} 次记录</span>`,
          `</div>`,
          `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;">`,
          `<span style="display:inline-flex;align-items:center;gap:6px;color:${tokens.ink2};">`,
          `<span style="width:8px;height:8px;border-radius:999px;background:${tokens.accent};display:inline-block;"></span>平均专注</span>`,
          `<span style="font-weight:600;color:${tokens.ink1};">${stat.avgFocusMinutes} 分钟</span>`,
          `</div>`,
          `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;margin-top:3px;">`,
          `<span style="display:inline-flex;align-items:center;gap:6px;color:${tokens.ink2};">`,
          `<span style="width:8px;height:8px;border-radius:999px;background:${tokens.ai};display:inline-block;"></span>任务完成率</span>`,
          `<span style="font-weight:600;color:${tokens.ink1};">${stat.completionRate}%</span>`,
          `</div>`,
          `</div>`,
        ].join('');
      },
    },
    xAxis: [
      {
        type: 'value',
        min: 0,
        max: focusAxisMax,
        interval: focusAxisInterval,
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: {
          show: true,
          lineStyle: {
            color: tokens.chartGrid,
            type: 'dashed',
          },
        },
        axisLabel: {
          show: !compact,
          color: tokens.ink3,
          fontSize: 13,
          fontFamily: tokens.fontSans,
          margin: 10,
          formatter: (val: number) => (val === 0 ? '0' : `${val} 分`),
        },
      },
      {
        type: 'value',
        min: 0,
        max: 100,
        show: false,
        axisLabel: {
          show: false,
          fontSize: 13,
          color: tokens.ink3,
        },
      },
    ],
    yAxis: {
      type: 'category',
      inverse: true,
      data: categories,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        color: tokens.ink1,
        fontSize: 13,
        fontWeight: 500,
        fontFamily: tokens.fontSans,
        margin: 12,
      },
    },
    series: [
      {
        name: '平均专注时长',
        type: 'bar',
        xAxisIndex: 0,
        data: focusValues,
        barWidth: 7,
        barGap: compact ? '100%' : '86%',
        barCategoryGap: compact ? '34%' : '34%',
        showBackground: true,
        backgroundStyle: {
          color: tokens.trackBg,
          borderRadius: [999, 999, 999, 999],
        },
        itemStyle: {
          color: tokens.accent,
          borderRadius: [999, 999, 999, 999],
        },
        emphasis: {
          itemStyle: {
            opacity: 0.94,
          },
        },
        label: {
          show: true,
          position: 'right',
          distance: 8,
          offset: [0, -2],
          color: tokens.ink1,
          fontSize: 13,
          fontWeight: 500,
          fontFamily: tokens.fontSans,
          formatter: (params: { value?: unknown }) => `${Number(params.value ?? 0)} 分`,
        },
      },
      {
        name: '任务完成率',
        type: 'bar',
        xAxisIndex: 1,
        data: completionValues,
        barWidth: 7,
        showBackground: true,
        backgroundStyle: {
          color: tokens.trackBg,
          borderRadius: [999, 999, 999, 999],
        },
        itemStyle: {
          color: tokens.ai,
          borderRadius: [999, 999, 999, 999],
        },
        emphasis: {
          itemStyle: {
            opacity: 0.94,
          },
        },
        label: {
          show: true,
          position: 'right',
          distance: 8,
          offset: [0, 2],
          color: tokens.ink2,
          fontSize: 13,
          fontWeight: 500,
          fontFamily: tokens.fontSans,
          formatter: (params: { value?: unknown }) => `${Number(params.value ?? 0)}%`,
        },
      },
    ],
  };
}
