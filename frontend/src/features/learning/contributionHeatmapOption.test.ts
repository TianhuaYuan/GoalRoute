import dayjs from 'dayjs';
import { describe, expect, it } from 'vitest';
import { aggregateContributions, buildHeatmapOption, contributionLevel, lastYearRange, type HeatmapTheme } from './contributionHeatmapOption';

const theme: HeatmapTheme = { text: '#000', gridLine: '#fff', colors: ['#eee', '#a', '#b', '#c', '#d'] };

describe('aggregateContributions', () => {
  it('同一天累加、负数归零、按日期升序', () => {
    const today = dayjs().format('YYYY-MM-DD');
    const yesterday = dayjs().subtract(1, 'day').format('YYYY-MM-DD');
    const result = aggregateContributions([
      { date: today, minutes: 30 },
      { date: yesterday, minutes: 45 },
      { date: today, minutes: 15 },
      { date: yesterday, minutes: -5 },
    ]);
    expect(result).toEqual([
      { date: yesterday, minutes: 45 },
      { date: today, minutes: 45 },
    ]);
    expect(aggregateContributions([])).toEqual([]);
  });
});

describe('contributionLevel', () => {
  it('0 表示无记录，最大值恒为最高档', () => {
    expect(contributionLevel(0, 100)).toBe(0);
    expect(contributionLevel(10, 0)).toBe(0);
    expect(contributionLevel(1, 100)).toBe(1);
    expect(contributionLevel(50, 100)).toBe(2);
    expect(contributionLevel(75, 100)).toBe(3);
    expect(contributionLevel(100, 100)).toBe(4);
    expect(contributionLevel(500, 100)).toBe(4);
  });
});

describe('lastYearRange / buildHeatmapOption', () => {
  it('范围覆盖最近一年且不依赖固定日期', () => {
    const today = dayjs();
    const range = lastYearRange(today);
    expect(range.end).toBe(today.format('YYYY-MM-DD'));
    expect(dayjs(range.start).diff(today, 'day')).toBeLessThanOrEqual(-365);
    expect(dayjs(range.start).diff(today, 'day')).toBeGreaterThanOrEqual(-366);
  });

  it('生成日历热力图 option，数据带强度档位', () => {
    const today = dayjs();
    const d1 = today.subtract(3, 'day').format('YYYY-MM-DD');
    const d2 = today.subtract(2, 'day').format('YYYY-MM-DD');
    const option = buildHeatmapOption(
      [
        { date: d1, minutes: 30 },
        { date: d2, minutes: 60 },
      ],
      lastYearRange(today),
      theme,
    );
    expect(option.series).toHaveLength(1);
    const series = option.series![0] as { type: string; coordinateSystem: string; data: unknown[] };
    expect(series.type).toBe('heatmap');
    expect(series.coordinateSystem).toBe('calendar');
    expect(series.data).toEqual([
      [d1, 30, 2],
      [d2, 60, 4],
    ]);
    expect(option.visualMap).toMatchObject({ min: 0, max: 4, inRange: { color: theme.colors } });
  });
});
