// 参考 Professional-X/StudyCoach（README 声明 MIT；仓库只有落地页，无热力图源码），按其「GitHub 风格学习时长热力图」描述用 ECharts 日历热力图实现，并按 GoalRoute 适配。
/**
 * 贡献度热力图（纯函数部分）：按天聚合学习时长、分 5 档强度、生成 ECharts 日历热力图的 option。
 * StudyCoach 仓库未公开应用源码，这里没有可逐行复制的文件，按 README 的功能描述实现。
 */
import dayjs from 'dayjs';
import type { EChartsOption } from 'echarts';

export interface ContributionEntry {
  /** YYYY-MM-DD */
  date: string;
  /** 当天学习分钟数（或复习次数，由 label 决定语义） */
  minutes: number;
}

export interface HeatmapTheme {
  text: string;
  gridLine: string;
  /** 由浅到深的 5 档颜色，第 0 档为「无记录」 */
  colors: [string, string, string, string, string];
}

export const HEATMAP_LEVELS = 5;

/** 按天累加，返回按日期升序的记录 */
export function aggregateContributions(entries: ContributionEntry[]): ContributionEntry[] {
  const byDate = new Map<string, number>();
  entries.forEach((e) => byDate.set(e.date, (byDate.get(e.date) ?? 0) + Math.max(0, e.minutes)));
  return [...byDate.entries()].map(([date, minutes]) => ({ date, minutes })).sort((a, b) => a.date.localeCompare(b.date));
}

/** 强度分档：0 表示无记录；其余按「分钟数 / 最大值」线性映射到 1–4 档（最大值恒为最高档） */
export function contributionLevel(minutes: number, max: number): number {
  if (minutes <= 0 || max <= 0) return 0;
  const ratio = Math.min(1, minutes / max);
  return Math.max(1, Math.min(HEATMAP_LEVELS - 1, Math.round(ratio * (HEATMAP_LEVELS - 1))));
}

export interface HeatmapRange {
  start: string;
  end: string;
}

/** 默认展示最近 365 天：以 today 为终点，向前推一年（不依赖固定绝对日期） */
export function lastYearRange(today: dayjs.Dayjs): HeatmapRange {
  return { start: today.subtract(1, 'year').format('YYYY-MM-DD'), end: today.format('YYYY-MM-DD') };
}

export function buildHeatmapOption(entries: ContributionEntry[], range: HeatmapRange, theme: HeatmapTheme, unit = '分钟'): EChartsOption {
  const aggregated = aggregateContributions(entries);
  const max = aggregated.reduce((m, e) => Math.max(m, e.minutes), 0);
  const data = aggregated.map((e) => [e.date, e.minutes, contributionLevel(e.minutes, max)]);

  return {
    animationDuration: 350,
    backgroundColor: 'transparent',
    tooltip: {
      trigger: 'item',
      formatter: (params: unknown) => {
        const p = params as { value?: [string, number, number] };
        const value = p.value?.[1] ?? 0;
        return value > 0 ? `${p.value?.[0] ?? ''}：${value} ${unit}` : `${p.value?.[0] ?? ''}：无记录`;
      },
    },
    calendar: {
      range: [range.start, range.end],
      left: 40,
      right: 16,
      top: 8,
      bottom: 8,
      cellSize: ['auto', 16],
      itemStyle: { color: theme.colors[0], borderColor: theme.gridLine, borderWidth: 1 },
      splitLine: { show: false },
      yearLabel: { show: false },
      monthLabel: { color: theme.text, fontSize: 11 },
      dayLabel: { color: theme.text, fontSize: 11, firstDay: 1 },
    },
    visualMap: {
      min: 0,
      max: HEATMAP_LEVELS - 1,
      calculable: false,
      orient: 'horizontal',
      left: 'center',
      bottom: 0,
      itemWidth: 12,
      itemHeight: 12,
      textStyle: { color: theme.text, fontSize: 11 },
      inRange: { color: theme.colors },
    },
    series: [
      {
        type: 'heatmap',
        coordinateSystem: 'calendar',
        data,
        itemStyle: { borderColor: theme.gridLine, borderWidth: 1 },
      },
    ],
  };
}
