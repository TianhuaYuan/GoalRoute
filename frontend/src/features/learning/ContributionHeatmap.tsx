// 参考 Professional-X/StudyCoach（README 声明 MIT；仓库只有落地页，无热力图源码），按其「GitHub 风格学习时长热力图」描述用 ECharts 实现，并按 GoalRoute 适配。
/**
 * 贡献度热力图：GitHub 风格的学习时长日历热力图（ECharts 6 calendar heatmap）。
 * 适配点：颜色取自 tokens-v2 的 `--m3-primary` / `--m3-surface-container`，随 4 套皮肤与明暗切换；
 * 统计标题由 React 渲染（可访问、可单测），ECharts 只负责日历网格。
 */
import * as echarts from 'echarts';
import dayjs from 'dayjs';
import { useEffect, useMemo, useRef } from 'react';
import { aggregateContributions, buildHeatmapOption, lastYearRange, type ContributionEntry, type HeatmapTheme } from './contributionHeatmapOption';

interface ContributionHeatmapProps {
  entries: ContributionEntry[];
  dark: boolean;
  /** 统计单位文案，默认「分钟」 */
  unit?: string;
  /** 标题，默认「学习贡献度」 */
  title?: string;
}

function resolveTheme(dark: boolean): HeatmapTheme {
  const styles = typeof window === 'undefined' ? null : window.getComputedStyle(document.documentElement);
  const primary = styles?.getPropertyValue('--m3-primary').trim() || (dark ? '#60a5fa' : '#2563eb');
  const surface = styles?.getPropertyValue('--m3-surface-container').trim() || (dark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.06)');
  return {
    text: dark ? '#94a3b8' : '#475569',
    gridLine: dark ? 'rgba(148,163,184,0.14)' : 'rgba(255,255,255,0.9)',
    colors: [surface, `${primary}33`, `${primary}66`, `${primary}aa`, primary],
  };
}

export function ContributionHeatmap({ entries, dark, unit = '分钟', title = '学习贡献度' }: ContributionHeatmapProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const aggregated = useMemo(() => aggregateContributions(entries), [entries]);
  const total = useMemo(() => aggregated.reduce((s, e) => s + e.minutes, 0), [aggregated]);
  const range = useMemo(() => lastYearRange(dayjs()), []);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof window === 'undefined') return undefined;
    // jsdom 没有 canvas 布局，单测只验证 DOM 与统计文案
    if (navigator.userAgent.includes('jsdom')) return undefined;
    const chart = echarts.init(el);
    chart.setOption(buildHeatmapOption(entries, range, resolveTheme(dark), unit));
    const onResize = () => chart.resize();
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      chart.dispose();
    };
  }, [entries, range, dark, unit]);

  return (
    <section className="gr-v2-card rounded-2xl p-4" aria-label={title}>
      <header className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-[var(--m3-on-surface)]">{title}</h3>
        <p className="gr-v2-nums text-xs text-[var(--m3-on-surface-muted)]">
          {aggregated.length} 天有记录 · 共 {total} {unit}
        </p>
      </header>
      <div ref={ref} className="h-[160px] w-full" role="img" aria-label={`${title}日历热力图`} />
    </section>
  );
}
