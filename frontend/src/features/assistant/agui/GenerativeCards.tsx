// Copied from vixues/LeAgent (Apache-2.0)，frontend/src/components/canvas/genUi/proComponents.tsx
// 的 `renderKpiBoard`、components/canvas/GenUiRegistry.tsx 的 `MetricCard` / `Stat` 分支，以及
// frontend/src/components/canvas/genUi/GenUiChart.tsx（props 形状：chart / categories / series /
// height / showLegend，以及从 CSS 变量取图表配色的 `useChartCss`），然后按 GoalRoute 4.0 适配。
//
// GoalRoute 4.0 重铸：
// - 100% 保留原有导出与契约（MetricCard / KpiBoard / MiniChart / InvestmentCompareChart / PomodoroCard / toChartRows / POMODORO_MINUTES）。
// - 所有生成式内嵌微卡支持 Container Query (`@container`) + `ResizeObserver` 容器宽度感知（`< 480px` 强制纵向优雅堆叠，380px 侧栏 0 横向溢出）。
// - 全面对齐 Midnight Atelier（暗夜）与 Editorial Warm Ivory（暖瓷浅色）双主题令牌，一卡最多 1 种语义色，中文硬底线 >= 13px，数字 tabular-nums。
// - 卡片确认/落库操作立即派发 `goalroute:data-mutated`。
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  CheckCircle2,
  Circle,
  Lock,
  Pause,
  Play,
  RotateCcw,
  type LucideIcon,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as echarts from 'echarts';
import { getChartPalette, readCssToken } from '../../../shared/styles/themeTokens';
import { dispatchDataMutated } from './mutationSync';
import { useNarrowContainer } from './useNarrowContainer';
import { useXrayMode } from './useXrayMode';
import type { GenUiCardType, GuardrailStatus, GuardrailTier } from './wsClient';

export type Trend = 'up' | 'down' | 'flat';

export interface MetricCardProps {
  title: string;
  value: string;
  /** 与上一周期相比的变化，如「+12%」。 */
  delta?: string;
  trend?: Trend;
  /** 统计周期，如「本周」。 */
  period?: string;
  icon?: LucideIcon;
  narrow?: boolean;
}

const TREND = {
  up: { icon: ArrowUp, label: '上升' },
  down: { icon: ArrowDown, label: '下降' },
  flat: { icon: ArrowRight, label: '持平' },
} as const satisfies Record<Trend, { icon: LucideIcon; label: string }>;

export function MetricCard({
  title,
  value,
  delta,
  trend = 'flat',
  period,
  icon: Icon,
  narrow,
}: MetricCardProps) {
  const TrendIcon = TREND[trend].icon;
  const { ref, isNarrow } = useNarrowContainer(narrow);
  return (
    <div
      ref={ref}
      data-narrow={isNarrow ? 'true' : 'false'}
      className="@container min-w-0 rounded-[12px] border border-[var(--gr-border)] bg-[var(--gr-surface)] p-4 text-[var(--gr-text)]"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 break-words text-[13px] font-medium text-[var(--gr-text-muted)]">
          {title}
        </span>
        {Icon && (
          <span className="inline-flex shrink-0 text-[var(--gr-text-muted)]">
            <Icon className="size-4" strokeWidth={1.5} aria-hidden />
          </span>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-baseline gap-2">
        <span className="gr-v2-mono text-[22px] font-semibold tabular-nums text-[var(--gr-text)]">
          {value}
        </span>
        {delta && (
          <span className="gr-v2-nums inline-flex items-center gap-1 rounded-full border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-2 py-0.5 text-[13px] text-[var(--gr-text-secondary)]">
            <TrendIcon className="size-3.5" strokeWidth={1.5} aria-hidden />
            <span className="sr-only">{TREND[trend].label}</span>
            {delta}
          </span>
        )}
      </div>
      {period && (
        <p className="mt-1.5 text-[13px] text-[var(--gr-text-muted)]">{period}</p>
      )}
    </div>
  );
}

/** KPI 看板：一行指标卡。窄容器（<480px）强制折成单列。 */
export function KpiBoard({
  metrics,
  columns = 3,
  narrow,
}: {
  metrics: MetricCardProps[];
  columns?: 1 | 2 | 3 | 4;
  narrow?: boolean;
}) {
  const { ref, isNarrow } = useNarrowContainer(narrow);
  const gridClass =
    isNarrow || columns === 1
      ? 'grid-cols-1'
      : columns === 2
        ? 'grid-cols-1 @[480px]:grid-cols-2'
        : columns === 3
          ? 'grid-cols-1 @[480px]:grid-cols-3'
          : 'grid-cols-1 @[480px]:grid-cols-2 @[720px]:grid-cols-4';
  return (
    <div
      ref={ref}
      data-narrow={isNarrow ? 'true' : 'false'}
      className={`@container grid gap-3 ${gridClass}`}
      role="group"
      aria-label="指标看板"
    >
      {metrics.map((metric) => (
        <MetricCard key={metric.title} {...metric} narrow={isNarrow} />
      ))}
    </div>
  );
}

export interface ChartSeries {
  name: string;
  values: number[];
}

/** 与 LeAgent `GenUiChart` 相同的数据形状：类目 + 多条序列。 */
export interface MiniChartProps {
  title?: string;
  categories: string[];
  series: ChartSeries[];
  kind?: 'line' | 'bar' | 'area';
  height?: number;
  showLegend?: boolean;
}

function useChartCss() {
  const [themeRevision, setThemeRevision] = useState(0);

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const observer = new MutationObserver(() => {
      setThemeRevision((prev) => prev + 1);
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'class'],
    });
    return () => observer.disconnect();
  }, []);

  return useMemo(() => {
    void themeRevision;
    const palette = getChartPalette();
    return {
      text: palette.text,
      textMuted: palette.axis,
      border: readCssToken('--gr-border-strong'),
      surface: palette.bg,
      primary: palette.accent,
      series: palette.series,
    };
  }, [themeRevision]);
}

/** 把类目和序列拼成 echarts 的行数据，缺值补 0，与 LeAgent `cartesianData` 一致。 */
export function toChartRows(categories: string[], series: ChartSeries[]): Record<string, string | number>[] {
  const length = Math.max(categories.length, ...series.map((item) => item.values.length));
  return Array.from({ length }, (_, index) => {
    const row: Record<string, string | number> = { name: categories[index] ?? String(index + 1) };
    series.forEach((item, s) => {
      const value = Number(item.values[index]);
      row[`s${s}`] = Number.isFinite(value) ? value : 0;
    });
    return row;
  });
}

/** 一个元素对应一个 echarts 实例；option 变化时只 `setOption`，不重建实例。 */
function useEChart(option: echarts.EChartsOption) {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const ref = useCallback((node: HTMLDivElement | null) => setElement(node), []);
  const chart = useRef<echarts.ECharts | null>(null);

  useEffect(() => {
    if (!element) return;
    chart.current = echarts.init(element);
    const observer = new ResizeObserver(() => chart.current?.resize());
    observer.observe(element);
    return () => {
      observer.disconnect();
      chart.current?.dispose();
      chart.current = null;
    };
  }, [element]);

  useEffect(() => {
    // Effects run in order, so the instance from the effect above exists by now.
    chart.current?.setOption(option, true);
  }, [option, element]);

  return ref;
}

export function MiniChart({ title, categories, series, kind = 'line', height = 200, showLegend = true }: MiniChartProps) {
  const css = useChartCss();
  const rows = useMemo(() => toChartRows(categories, series), [categories, series]);
  const option = useMemo<echarts.EChartsOption>(() => {
    const axis = {
      axisLabel: { color: css.textMuted, fontSize: 13 },
      axisLine: { lineStyle: { color: css.border } },
    };
    const seriesOptions: echarts.SeriesOption[] = series.map((item, index) => ({
      name: item.name || `序列 ${index + 1}`,
      type: kind === 'bar' ? ('bar' as const) : ('line' as const),
      data: rows.map((row) => row[`s${index}`]),
      smooth: true,
      itemStyle: { color: index === 0 ? css.primary : css.series[index % css.series.length] },
      areaStyle: kind === 'area' ? { opacity: 0.22 } : undefined,
    }));
    return {
      animation: false,
      grid: { left: 8, right: 8, top: showLegend ? 40 : 12, bottom: 8, containLabel: true },
      legend: showLegend ? { top: 0, textStyle: { color: css.textMuted, fontSize: 13 } } : undefined,
      tooltip: {
        trigger: 'axis',
        backgroundColor: css.surface,
        borderColor: css.border,
        textStyle: { color: css.text, fontSize: 13 },
      },
      xAxis: { type: 'category', data: rows.map((row) => row.name), ...axis },
      yAxis: { type: 'value', ...axis },
      series: seriesOptions,
    };
  }, [css, kind, rows, series, showLegend]);
  const ref = useEChart(option);

  if (series.length === 0 || rows.length === 0) {
    return (
      <figure className="w-full min-w-0 rounded-[12px] border border-dashed border-[var(--gr-border-strong)] bg-[var(--gr-surface-subtle)] px-4 py-8 text-center text-[14.5px] leading-[1.65] text-[var(--gr-text-muted)]">
        {title && <figcaption className="mb-2 font-medium text-[var(--gr-text)]">{title}</figcaption>}
        暂无图表数据
      </figure>
    );
  }

  return (
    <figure className="w-full min-w-0 space-y-2" aria-label={title ?? '趋势图'}>
      {title && <figcaption className="text-[14.5px] font-medium text-[var(--gr-text)]">{title}</figcaption>}
      <div ref={ref} style={{ height }} className="w-full" />
      <table className="sr-only">
        <caption>{title ?? '趋势图'}</caption>
        <thead>
          <tr>
            <th scope="col">周期</th>
            {series.map((item) => (
              <th key={item.name} scope="col">{item.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={String(row.name)}>
              <th scope="row">{String(row.name)}</th>
              {series.map((_, index) => (
                <td key={index}>{String(row[`s${index}`])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

/** 投入对比：计划投入与实际投入的并排柱状图（分钟）。 */
export function InvestmentCompareChart({
  categories,
  planned,
  actual,
  height = 220,
}: {
  categories: string[];
  planned: number[];
  actual: number[];
  height?: number;
}) {
  return (
    <MiniChart
      title="投入对比（分钟）"
      categories={categories}
      series={[
        { name: '计划', values: planned },
        { name: '实际', values: actual },
      ]}
      kind="bar"
      height={height}
    />
  );
}

export const POMODORO_MINUTES = 25;

export interface PomodoroCardProps {
  /** 一轮时长，默认 25 分钟。 */
  minutes?: number;
  /** 本轮计时结束时调用一次；暂停、重置不会触发。 */
  onComplete?: () => void;
  narrow?: boolean;
}

function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.ceil(seconds));
  const mm = String(Math.floor(safe / 60)).padStart(2, '0');
  const ss = String(safe % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

/**
 * 25 分钟番茄钟卡片。
 * 计时用 setInterval 每秒对齐一次；剩余时间按截止时刻计算而不是逐秒减一，
 * 这样标签页被节流后回来仍显示正确时间。
 */
export function PomodoroCard({ minutes = POMODORO_MINUTES, onComplete, narrow }: PomodoroCardProps) {
  const { ref, isNarrow } = useNarrowContainer(narrow);
  const total = Math.round(minutes * 60);
  const [remaining, setRemaining] = useState(total);
  const [running, setRunning] = useState(false);
  const deadline = useRef<number | null>(null);
  const completion = useRef<(() => void) | undefined>(onComplete);
  useEffect(() => {
    completion.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    if (!running) return;
    if (deadline.current === null) deadline.current = Date.now() + remaining * 1000;
    const tick = () => {
      const left = Math.max(0, Math.ceil((deadline.current! - Date.now()) / 1000));
      setRemaining(left);
      if (left === 0) {
        setRunning(false);
        deadline.current = null;
        completion.current?.();
      }
    };
    const timer = window.setInterval(tick, 1000);
    // `remaining` is read once when the clock starts; afterwards the deadline is the source of truth.
    return () => {
      window.clearInterval(timer);
      // Pausing ends this deadline; resuming recomputes one from whatever is left.
      deadline.current = null;
    };
  }, [running]);

  const elapsed = total - remaining;
  const percent = total === 0 ? 0 : Math.min(100, Math.round((elapsed / total) * 100));

  const toggle = () => {
    if (!running && remaining === 0) setRemaining(total);
    setRunning((value) => !value);
  };
  const reset = () => {
    setRunning(false);
    deadline.current = null;
    setRemaining(total);
  };

  return (
    <section
      ref={ref}
      data-narrow={isNarrow ? 'true' : 'false'}
      className={`@container flex w-full min-w-0 gap-4 rounded-[12px] border border-[var(--gr-border)] bg-[var(--gr-surface)] p-4 text-[var(--gr-text)] ${
        isNarrow
          ? 'flex-col items-stretch'
          : 'flex-row items-center @max-[479px]:flex-col @max-[479px]:items-stretch'
      }`}
      aria-label="番茄钟"
    >
      <div className="min-w-0 flex-1">
        <p className="gr-v2-nums text-[13px] font-medium text-[var(--gr-text-muted)]">
          专注一轮 · {minutes} 分钟
        </p>
        <p
          role="timer"
          aria-live="off"
          className="gr-v2-mono mt-0.5 text-[28px] font-semibold tabular-nums leading-tight text-[var(--gr-text)]"
        >
          {formatClock(remaining)}
        </p>
        <div
          role="progressbar"
          aria-label="本轮进度"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-[var(--gr-border)]"
        >
          <div
            className="h-full rounded-full bg-[var(--gr-cta-bg)] transition-[width] duration-150"
            style={{ width: `${percent}%` }}
          />
        </div>
        <p className="sr-only" role="status">
          {remaining === 0 ? '本轮计时已结束' : running ? '计时中' : '已暂停'}
        </p>
      </div>
      <div
        className={`flex shrink-0 gap-2 ${
          isNarrow ? 'flex-row items-stretch' : '@max-[479px]:w-full'
        }`}
      >
        <button
          type="button"
          onClick={toggle}
          aria-label={running ? '暂停计时' : '开始计时'}
          className={`inline-flex items-center justify-center gap-1.5 rounded-[8px] bg-[var(--gr-cta-bg)] px-3.5 py-2 text-[13px] font-medium text-[var(--gr-cta-fg)] transition-colors hover:bg-[var(--gr-cta-bg-hover)] focus-visible:outline-2 focus-visible:outline-[var(--gr-border-strong)] ${
            isNarrow ? 'flex-1' : '@max-[479px]:flex-1'
          }`}
        >
          {running ? (
            <Pause className="size-4" strokeWidth={1.5} aria-hidden />
          ) : (
            <Play className="size-4" strokeWidth={1.5} aria-hidden />
          )}
          {running ? '暂停' : remaining === 0 ? '再来一轮' : '开始'}
        </button>
        <button
          type="button"
          onClick={reset}
          aria-label="重置计时"
          className={`inline-flex items-center justify-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-transparent px-3.5 py-2 text-[13px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text)] focus-visible:outline-2 focus-visible:outline-[var(--gr-border-strong)] ${
            isNarrow ? 'flex-1' : '@max-[479px]:flex-1'
          }`}
        >
          <RotateCcw className="size-4" strokeWidth={1.5} aria-hidden />
          重置
        </button>
      </div>
    </section>
  );
}

/* ============================================================================
 * GoalRoute 4.0 Copilot Stream Micro-Cards (Zero-Nesting Flat Neutral Craft)
 * Single surface · 1px hairline partitions · Foggy-white primary + Ghost secondary
 * Container-aware (< 480px forces vertical stacking with zero horizontal overflow)
 * ============================================================================ */

const NEUTRAL_CARD_CLASS =
  '@container w-full min-w-0 overflow-hidden rounded-[12px] border border-[var(--gr-border)] bg-[var(--gr-surface)] text-[var(--gr-text)] shadow-[var(--gr-shadow-card)]';

function cardHeaderClass(isNarrow: boolean): string {
  return `flex border-b border-[var(--gr-border)] ${
    isNarrow
      ? 'flex-col items-start gap-2 px-3.5 py-3'
      : 'flex-row flex-wrap items-center justify-between gap-2 px-4 py-3 @max-[479px]:flex-col @max-[479px]:items-start @max-[479px]:px-3.5'
  }`;
}

function cardFooterClass(isNarrow: boolean): string {
  return `flex border-t border-[var(--gr-border)] ${
    isNarrow
      ? 'flex-col items-stretch gap-2.5 px-3.5 py-3'
      : 'flex-row flex-wrap items-center justify-between gap-2.5 px-4 py-3 @max-[479px]:flex-col @max-[479px]:items-stretch @max-[479px]:px-3.5'
  }`;
}

const FOGGY_PRIMARY_BTN_CLASS =
  'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-[8px] bg-[var(--gr-text)] px-3.5 py-2 text-[13px] font-medium text-[var(--gr-bg)] transition-opacity hover:opacity-90 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45';

const GHOST_SECONDARY_BTN_CLASS =
  'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-transparent px-3.5 py-2 text-[13px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45';

export interface GenUiActionPayload {
  cardType: GenUiCardType;
  action: string;
  data?: Record<string, unknown>;
}

export interface WeeklyLoadBar {
  label: string;
  plannedMinutes: number;
}

export interface CapacityTuneCardProps {
  title?: string;
  goalId?: string;
  goalTitle?: string;
  initialWeeklyMinutes?: number;
  minMinutes?: number;
  maxMinutes?: number;
  stepMinutes?: number;
  optimismRatio?: number;
  calibrationApplied?: boolean;
  /** 是否有真实历史完成记录；无历史样本时严禁虚构 1.38× 乐观校准 */
  hasHistory?: boolean;
  weeklyLoads?: WeeklyLoadBar[];
  xray?: boolean;
  narrow?: boolean;
  onProjectToRoadmap?: (payload: {
    weeklyMinutes: number;
    effectiveMinutes: number;
    optimismRatio: number;
    calibrationApplied: boolean;
    goalId?: string;
  }) => void;
}

const DEFAULT_WEEKLY_LOADS: WeeklyLoadBar[] = [
  { label: '第 1 周', plannedMinutes: 210 },
  { label: '第 2 周', plannedMinutes: 285 },
  { label: '第 3 周', plannedMinutes: 240 },
  { label: '第 4 周', plannedMinutes: 195 },
];

const CAPACITY_PRESETS = [180, 300, 480, 600] as const;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function formatHours(minutes: number): string {
  const hours = minutes / 60;
  return Number.isInteger(hours) ? `${hours}.0h` : `${hours.toFixed(1)}h`;
}

/**
 * 每周投入调参微卡（cardType: 'capacity_tune'）
 * 单层中性净面 + 1px 横线分区 + 380px 纵向堆叠 + 诚实零样本处理 + 雾白主确认钮。
 */
export function CapacityTuneCard({
  title = '每周投入微调',
  goalId,
  goalTitle,
  initialWeeklyMinutes = 300,
  minMinutes = 120,
  maxMinutes = 720,
  stepMinutes = 30,
  optimismRatio = 1,
  calibrationApplied,
  hasHistory,
  weeklyLoads = DEFAULT_WEEKLY_LOADS,
  xray: xrayProp,
  narrow,
  onProjectToRoadmap,
}: CapacityTuneCardProps) {
  const docXray = useXrayMode();
  const xray = xrayProp ?? docXray;
  const { ref, isNarrow } = useNarrowContainer(narrow);
  const reduceMotion = useReducedMotion();
  const safeMin = Math.min(minMinutes, maxMinutes);
  const safeMax = Math.max(minMinutes, maxMinutes);
  const ratioValue = optimismRatio > 0 ? optimismRatio : 1;
  const historyAvailable = hasHistory ?? ratioValue > 1.01;
  const defaultCalibration = calibrationApplied ?? historyAvailable;

  const [weeklyMinutes, setWeeklyMinutes] = useState(() => clamp(initialWeeklyMinutes, safeMin, safeMax));
  const [calibrationOn, setCalibrationOn] = useState(historyAvailable ? defaultCalibration : false);
  const [projectedAt, setProjectedAt] = useState<number | null>(null);

  useEffect(() => {
    setWeeklyMinutes(clamp(initialWeeklyMinutes, safeMin, safeMax));
    setCalibrationOn(historyAvailable ? defaultCalibration : false);
    setProjectedAt(null);
  }, [goalId, initialWeeklyMinutes, safeMin, safeMax, historyAvailable, defaultCalibration]);

  const effectiveRatio = historyAvailable && calibrationOn ? ratioValue : 1;
  const effectiveMinutes = Math.round(weeklyMinutes / effectiveRatio);

  const loadRows = useMemo(() => {
    return weeklyLoads.slice(0, 4).map((week) => {
      const calibratedDemand = Math.round(week.plannedMinutes * effectiveRatio);
      const ratio = weeklyMinutes > 0 ? calibratedDemand / weeklyMinutes : 0;
      const percent = Math.round(ratio * 100);
      const level: 'safe' | 'warn' | 'overload' =
        ratio > 1 ? 'overload' : ratio >= 0.82 ? 'warn' : 'safe';
      return {
        ...week,
        calibratedDemand,
        percent,
        barWidth: Math.min(100, percent),
        level,
      };
    });
  }, [weeklyLoads, weeklyMinutes, effectiveRatio]);

  const hasPlannedLoad = loadRows.some((row) => row.plannedMinutes > 0);
  const overloadCount = loadRows.filter((row) => row.level === 'overload').length;

  const handleProject = () => {
    setProjectedAt(weeklyMinutes);
    onProjectToRoadmap?.({
      weeklyMinutes,
      effectiveMinutes,
      optimismRatio: ratioValue,
      calibrationApplied: historyAvailable ? calibrationOn : false,
      ...(goalId ? { goalId } : {}),
    });
  };

  return (
    <section
      ref={ref}
      aria-label={title}
      data-narrow={isNarrow ? 'true' : 'false'}
      className={NEUTRAL_CARD_CLASS}
    >
      <header className={cardHeaderClass(isNarrow)}>
        <div className="min-w-0 max-w-full">
          <h3 className="break-words text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
            {title}
          </h3>
          {goalTitle && (
            <p className="mt-0.5 break-words text-[13px] leading-[1.5] text-[var(--gr-text-muted)]">
              {goalTitle}
            </p>
          )}
        </div>

        {historyAvailable ? (
          <button
            type="button"
            role="switch"
            aria-checked={calibrationOn}
            onClick={() => setCalibrationOn((prev) => !prev)}
            className={`inline-flex shrink-0 items-center justify-between gap-2 rounded-[8px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-3 py-1.5 text-[13px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)] ${
              isNarrow ? 'w-full' : '@max-[479px]:w-full'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden
                className="size-1.5 rounded-full"
                style={{
                  backgroundColor: calibrationOn ? 'var(--gr-text)' : 'var(--gr-border-strong)',
                }}
              />
              <span>{xray ? `乐观系数 ${ratioValue.toFixed(2)}×` : '按历史节奏校准'}</span>
            </span>
            <span className="text-[var(--gr-text-muted)]">{calibrationOn ? '开' : '关'}</span>
          </button>
        ) : (
          <span className="shrink-0 text-[13px] text-[var(--gr-text-muted)]">
            暂无历史完成记录
          </span>
        )}
      </header>

      <div className={`space-y-4 py-3.5 ${isNarrow ? 'px-3.5' : 'px-4 @max-[479px]:px-3.5'}`}>
        <div
          className={`flex gap-1.5 ${
            isNarrow
              ? 'flex-col items-start'
              : 'flex-row flex-wrap items-baseline justify-between @max-[479px]:flex-col @max-[479px]:items-start'
          }`}
        >
          <div className="flex flex-wrap items-baseline gap-2">
            <motion.span
              key={weeklyMinutes}
              data-testid="capacity-hours-readout"
              initial={reduceMotion ? false : { opacity: 0.55, y: -2 }}
              animate={{ opacity: 1, y: 0 }}
              transition={reduceMotion ? { duration: 0 } : { duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
              className="gr-v2-mono inline-block text-[22px] font-semibold tabular-nums tracking-tight text-[var(--gr-text)]"
            >
              {formatHours(weeklyMinutes)}
            </motion.span>
            <span
              data-testid="capacity-minutes-readout"
              className="gr-v2-mono text-[13px] tabular-nums text-[var(--gr-text-muted)]"
            >
              {weeklyMinutes}m / 周
            </span>
          </div>
          <span className="gr-v2-mono text-[13px] tabular-nums text-[var(--gr-text-muted)]">
            {historyAvailable && calibrationOn ? `折算预算 ${effectiveMinutes}m` : '按 1:1 估算'}
          </span>
        </div>

        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-[var(--gr-text-muted)]">
            <label
              htmlFor={`capacity-slider-${goalId ?? 'default'}`}
              className="text-[var(--gr-text-secondary)]"
            >
              每周可用时长
            </label>
            {hasPlannedLoad && (
              <span
                className="gr-v2-nums font-medium"
                style={{ color: overloadCount > 0 ? 'var(--gr-danger)' : 'var(--gr-text-secondary)' }}
              >
                {overloadCount > 0 ? `${overloadCount} 周偏紧` : '节奏稳妥'}
              </span>
            )}
          </div>
          <input
            id={`capacity-slider-${goalId ?? 'default'}`}
            type="range"
            min={safeMin}
            max={safeMax}
            step={stepMinutes}
            value={weeklyMinutes}
            aria-label="每周可用时长"
            onChange={(event) => setWeeklyMinutes(Number(event.target.value))}
            className="h-1.5 w-full cursor-pointer appearance-none rounded-[var(--gr-r-full)] bg-[var(--gr-border-strong)] accent-[var(--gr-text)]"
          />
          <div className="grid grid-cols-4 gap-1.5">
            {CAPACITY_PRESETS.map((preset) => {
              const active = weeklyMinutes === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setWeeklyMinutes(preset)}
                  className={`gr-v2-mono rounded-[8px] border py-1.5 text-[13px] font-medium tabular-nums transition-colors ${
                    active
                      ? 'border-[var(--gr-border-strong)] bg-[var(--gr-surface-subtle)] text-[var(--gr-text)]'
                      : 'border-[var(--gr-border)] text-[var(--gr-text-muted)] hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text-secondary)]'
                  }`}
                >
                  {preset / 60}h
                </button>
              );
            })}
          </div>
        </div>

        {hasPlannedLoad ? (
          <div
            className="space-y-2.5 border-t border-[var(--gr-border)] pt-3"
            role="group"
            aria-label="四周负荷水位"
          >
            {loadRows.map((row) => {
              // 严守「一卡最多 1 种语义色」：存在超载周时仅以危险色标超载，否则仅以警示色标饱满
              const barColor =
                overloadCount > 0
                  ? row.level === 'overload'
                    ? 'var(--gr-danger)'
                    : 'var(--gr-text-secondary)'
                  : row.level === 'warn'
                    ? 'var(--gr-warning)'
                    : 'var(--gr-text-secondary)';
              const statusText =
                row.level === 'overload' ? '偏紧' : row.level === 'warn' ? '饱满' : '稳妥';
              return (
                <div key={row.label} className="space-y-1">
                  <div
                    className={`flex gap-x-2 gap-y-0.5 text-[13px] ${
                      isNarrow
                        ? 'flex-col items-start'
                        : 'flex-row flex-wrap items-center justify-between @max-[479px]:flex-col @max-[479px]:items-start'
                    }`}
                  >
                    <span className="text-[var(--gr-text-secondary)]">{row.label}</span>
                    <span className="gr-v2-mono tabular-nums text-[var(--gr-text-muted)]">
                      {row.calibratedDemand}m / {weeklyMinutes}m ·{' '}
                      <span
                        className="font-medium"
                        style={{
                          color: row.level === 'overload' ? 'var(--gr-danger)' : 'var(--gr-text)',
                        }}
                      >
                        {row.percent}%
                      </span>{' '}
                      · {statusText}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-[var(--gr-r-full)] bg-[var(--gr-border)]">
                    <div
                      className="h-full rounded-[var(--gr-r-full)] transition-[width] duration-150"
                      style={{ width: `${row.barWidth}%`, backgroundColor: barColor }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="break-words border-t border-[var(--gr-border)] pt-3 text-[13px] leading-[1.6] text-[var(--gr-text-muted)]">
            暂无已排任务，先从创建第一个目标开始，我会按每周 {formatHours(weeklyMinutes)} 帮你安排节奏。
          </p>
        )}
      </div>

      <footer className={cardFooterClass(isNarrow)}>
        {projectedAt === weeklyMinutes ? (
          <span className="inline-flex items-center gap-1.5 text-[13px] text-[var(--gr-text-secondary)]">
            <Check className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
            已同步 {formatHours(weeklyMinutes)} 到路线图试算
          </span>
        ) : (
          <span className="text-[13px] text-[var(--gr-text-muted)]">仅试算预览，不会直接修改计划</span>
        )}
        <button
          type="button"
          onClick={handleProject}
          className={`${FOGGY_PRIMARY_BTN_CLASS} ${isNarrow ? 'w-full' : '@max-[479px]:w-full'}`}
        >
          投射到路线图试算
        </button>
      </footer>
    </section>
  );
}

export interface FrictionMicroStep {
  title: string;
  plannedMinutes: number;
  completionCriteria: string;
}

export interface FrictionBreakCardProps {
  title?: string;
  taskId?: string;
  goalId?: string;
  taskTitle?: string;
  diagnosis: string;
  microSteps: FrictionMicroStep[];
  proposalId?: string | null;
  narrow?: boolean;
  onCreateProposal?: (payload: {
    taskId?: string;
    goalId?: string;
    microSteps: FrictionMicroStep[];
    checkedStepIndices: number[];
  }) => void;
}

/**
 * 5 分钟起步微步拆解卡（cardType: 'friction_break'）
 * 单层净面 + 380px 纵向堆叠 + 清晰复选与全宽主按钮。
 */
export function FrictionBreakCard({
  title = '5 分钟起步拆解',
  taskId,
  goalId,
  taskTitle,
  diagnosis,
  microSteps,
  proposalId = null,
  narrow,
  onCreateProposal,
}: FrictionBreakCardProps) {
  const { ref, isNarrow } = useNarrowContainer(narrow);
  const [checkedSet, setCheckedSet] = useState<Set<number>>(() => new Set());
  const [proposalCreated, setProposalCreated] = useState(Boolean(proposalId));

  useEffect(() => {
    setCheckedSet(new Set());
    setProposalCreated(Boolean(proposalId));
  }, [taskId, proposalId]);

  const totalMinutes = useMemo(
    () => microSteps.reduce((sum, step) => sum + step.plannedMinutes, 0),
    [microSteps],
  );
  const doneCount = checkedSet.size;
  const progressPercent =
    microSteps.length > 0 ? Math.round((doneCount / microSteps.length) * 100) : 0;

  const toggleStep = (index: number) => {
    setCheckedSet((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const handleCreateProposal = () => {
    setProposalCreated(true);
    onCreateProposal?.({
      ...(taskId ? { taskId } : {}),
      ...(goalId ? { goalId } : {}),
      microSteps,
      checkedStepIndices: Array.from(checkedSet).sort((a, b) => a - b),
    });
    dispatchDataMutated({ source: 'assistant-friction-break', action: 'create_micro_step_proposal' });
  };

  return (
    <section
      ref={ref}
      aria-label={title}
      data-narrow={isNarrow ? 'true' : 'false'}
      className={NEUTRAL_CARD_CLASS}
    >
      <header className={cardHeaderClass(isNarrow)}>
        <div className="min-w-0 max-w-full">
          <h3 className="break-words text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
            {title}
          </h3>
          {taskTitle && (
            <p className="mt-0.5 break-words text-[13px] leading-[1.5] text-[var(--gr-text-muted)]">
              {taskTitle}
            </p>
          )}
        </div>
        <span className="gr-v2-mono shrink-0 text-[13px] tabular-nums text-[var(--gr-text-muted)]">
          共 {totalMinutes}m
        </span>
      </header>

      <div className={`py-3.5 ${isNarrow ? 'px-3.5' : 'px-4 @max-[479px]:px-3.5'}`}>
        <p className="break-words text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)]">
          {diagnosis}
        </p>

        <div className="mt-3.5 space-y-1.5">
          <div className="flex items-center justify-between text-[13px] text-[var(--gr-text-muted)]">
            <span>试走进度</span>
            <span className="gr-v2-mono tabular-nums">
              {doneCount}/{microSteps.length}（{progressPercent}%）
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="微步模拟进度"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPercent}
            className="h-1.5 w-full overflow-hidden rounded-[var(--gr-r-full)] bg-[var(--gr-border)]"
          >
            <div
              className="h-full rounded-[var(--gr-r-full)] bg-[var(--gr-text)] transition-[width] duration-150"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>
      </div>

      <ol className="divide-y divide-[var(--gr-border)] border-t border-[var(--gr-border)]">
        {microSteps.map((step, index) => {
          const checked = checkedSet.has(index);
          const isStarter = index === 0;
          return (
            <li key={`${step.title}-${index}`}>
              <button
                type="button"
                role="checkbox"
                aria-checked={checked}
                aria-label={`标记微步 ${index + 1}：${step.title}`}
                onClick={() => toggleStep(index)}
                className={`flex w-full cursor-pointer items-start gap-2.5 py-3 text-left transition-colors hover:bg-[var(--gr-row-hover)] ${
                  isNarrow ? 'px-3.5' : 'px-4 @max-[479px]:px-3.5'
                }`}
              >
                <span
                  className="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center transition-colors"
                  style={{ color: checked ? 'var(--gr-text)' : 'var(--gr-text-muted)' }}
                >
                  {checked ? (
                    <CheckCircle2 className="size-4" strokeWidth={1.5} aria-hidden />
                  ) : (
                    <Circle className="size-4" strokeWidth={1.5} aria-hidden />
                  )}
                </span>
                <span className="min-w-0 flex-1 space-y-1">
                  <span
                    className={`flex gap-1.5 ${
                      isNarrow
                        ? 'flex-col items-start'
                        : 'flex-row items-baseline justify-between @max-[479px]:flex-col @max-[479px]:items-start'
                    }`}
                  >
                    <span
                      className={`break-words text-[14.5px] font-medium leading-[1.55] ${
                        checked ? 'text-[var(--gr-text-muted)] line-through' : 'text-[var(--gr-text)]'
                      }`}
                    >
                      {step.title}
                    </span>
                    <span className="gr-v2-mono shrink-0 text-[13px] tabular-nums text-[var(--gr-text-muted)]">
                      {step.plannedMinutes}m
                    </span>
                  </span>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] leading-[1.55] text-[var(--gr-text-muted)]">
                    {isStarter && (
                      <span className="font-medium text-[var(--gr-text-secondary)]">
                        5 分钟起步
                      </span>
                    )}
                    <span className="break-words">完成标志：{step.completionCriteria}</span>
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <footer className={cardFooterClass(isNarrow)}>
        <span className="text-[13px] text-[var(--gr-text-muted)]">
          {proposalCreated ? `已暂存待确认${proposalId ? ` · ${proposalId}` : ''}` : '拆解后由你确认再写入'}
        </span>
        <button
          type="button"
          onClick={handleCreateProposal}
          className={`${FOGGY_PRIMARY_BTN_CLASS} ${isNarrow ? 'w-full' : '@max-[479px]:w-full'}`}
        >
          {proposalCreated ? '重新生成微步提案' : '生成微步提案'}
        </button>
      </footer>
    </section>
  );
}

export interface ApprovalDiffRow {
  label: string;
  before?: string;
  after: string;
  operation?: 'CREATE' | 'UPDATE' | 'KEEP';
  lockedKeep?: boolean;
}

export interface InlineApprovalDiffCardProps {
  title?: string;
  proposalId?: string;
  sourceVersion?: string;
  summary?: string;
  guardrailTier?: GuardrailTier;
  guardrailStatus?: GuardrailStatus;
  guardrailMessage?: string;
  lockedCompletedCount?: number;
  diffs: ApprovalDiffRow[];
  resolvedStatus?: 'confirmed' | 'deferred' | null;
  xray?: boolean;
  narrow?: boolean;
  onConfirm?: (payload: { proposalId?: string; sourceVersion?: string }) => void;
  onPreviewDiff?: (payload: { proposalId?: string; sourceVersion?: string }) => void;
  onDefer?: (payload: { proposalId?: string; sourceVersion?: string }) => void;
}

const GUARDRAIL_STATUS_META: Record<
  GuardrailStatus,
  { humanLabel: string; techLabel: string; color: string }
> = {
  pass: {
    humanLabel: '待确认',
    techLabel: 'pass',
    color: 'var(--gr-text-muted)',
  },
  warn: {
    humanLabel: '需人工复核',
    techLabel: 'warn',
    color: 'var(--gr-warning)',
  },
  blocked: {
    humanLabel: '已拦截',
    techLabel: 'blocked',
    color: 'var(--gr-danger)',
  },
};

const DIFF_OP_META: Record<'CREATE' | 'UPDATE' | 'KEEP', { label: string; tone: string }> = {
  CREATE: { label: '新增', tone: 'var(--gr-text)' },
  UPDATE: { label: '调整', tone: 'var(--gr-text-secondary)' },
  KEEP: { label: '保留', tone: 'var(--gr-text-muted)' },
};

/**
 * 中性净面审批微卡（cardType: 'approval_diff'）
 * - 统一中性底色，零花哨彩框，一卡最多 1 种语义色；
 * - `< 480px` 窄栏下所有元信息、前后差异行与底部按钮条强制纵向堆叠，0 横向溢出；
 * - 雾白主确认钮（bg-[var(--gr-text)] text-[var(--gr-bg)]）+ 幽灵次钮；确认后立即派发 `goalroute:data-mutated`。
 */
export function InlineApprovalDiffCard({
  title = '排期调整确认',
  proposalId,
  sourceVersion,
  summary,
  guardrailTier = 'L1',
  guardrailStatus = 'pass',
  guardrailMessage,
  lockedCompletedCount = 0,
  diffs,
  resolvedStatus = null,
  xray: xrayProp,
  narrow,
  onConfirm,
  onPreviewDiff,
  onDefer,
}: InlineApprovalDiffCardProps) {
  const docXray = useXrayMode();
  const xray = xrayProp ?? docXray;
  const { ref, isNarrow } = useNarrowContainer(narrow);
  const [localStatus, setLocalStatus] = useState<'confirmed' | 'deferred' | null>(resolvedStatus);

  useEffect(() => {
    setLocalStatus(resolvedStatus);
  }, [proposalId, resolvedStatus]);

  const effectiveStatus = resolvedStatus ?? localStatus;
  const guardrailMeta = GUARDRAIL_STATUS_META[guardrailStatus];
  const isBlocked = guardrailStatus === 'blocked';
  const lockedRowsCount = diffs.filter((row) => row.lockedKeep || row.operation === 'KEEP').length;
  const totalLocked = Math.max(lockedCompletedCount, lockedRowsCount);

  const handleConfirm = () => {
    if (isBlocked || effectiveStatus === 'confirmed') return;
    setLocalStatus('confirmed');
    onConfirm?.({
      ...(proposalId ? { proposalId } : {}),
      ...(sourceVersion ? { sourceVersion } : {}),
    });
    dispatchDataMutated({ source: 'assistant-approval-diff', action: 'confirm_proposal' });
  };

  const handleDefer = () => {
    if (effectiveStatus === 'confirmed') return;
    setLocalStatus('deferred');
    onDefer?.({
      ...(proposalId ? { proposalId } : {}),
      ...(sourceVersion ? { sourceVersion } : {}),
    });
  };

  return (
    <section
      ref={ref}
      aria-label={title}
      data-testid="approval-diff-card"
      data-narrow={isNarrow ? 'true' : 'false'}
      className={NEUTRAL_CARD_CLASS}
    >
      <header className={cardHeaderClass(isNarrow)}>
        <div className="min-w-0 max-w-full">
          <h3 className="break-words text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
            {title}
          </h3>
          {summary && (
            <p className="mt-0.5 break-words text-[13px] leading-[1.55] text-[var(--gr-text-muted)]">
              {summary}
            </p>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 text-[13px]">
          {xray && sourceVersion && (
            <span className="gr-v2-mono text-[var(--gr-text-muted)]">{sourceVersion}</span>
          )}
          <span className="font-medium" style={{ color: guardrailMeta.color }}>
            {xray ? `${guardrailTier} · ${guardrailMeta.humanLabel}` : guardrailMeta.humanLabel}
          </span>
        </div>
      </header>

      {(guardrailMessage || totalLocked > 0 || diffs.length > 0) && (
        <div className="divide-y divide-[var(--gr-border)]">
          {guardrailMessage && (
            <p
              className={`break-words py-2.5 text-[13px] leading-[1.6] text-[var(--gr-text-secondary)] ${
                isNarrow ? 'px-3.5' : 'px-4 @max-[479px]:px-3.5'
              }`}
            >
              {guardrailMessage}
            </p>
          )}

          {totalLocked > 0 && (
            <div
              className={`flex items-start gap-2 py-2.5 text-[13px] leading-[1.55] text-[var(--gr-text-muted)] ${
                isNarrow ? 'px-3.5' : 'px-4 @max-[479px]:px-3.5'
              }`}
            >
              <Lock className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} aria-hidden />
              <span className="gr-v2-nums break-words">
                已保护 {totalLocked} 项已完成任务，本次调整不会改动
              </span>
            </div>
          )}

          {diffs.length > 0 && (
            <dl
              className={`divide-y divide-[var(--gr-border)] ${
                isNarrow ? 'px-3.5' : 'px-4 @max-[479px]:px-3.5'
              }`}
            >
              {diffs.map((row, idx) => {
                const op = row.operation ?? (row.lockedKeep ? 'KEEP' : 'UPDATE');
                const opMeta = DIFF_OP_META[op];
                return (
                  <div
                    key={`${row.label}-${idx}`}
                    className={`flex py-3 text-[13px] ${
                      isNarrow
                        ? 'flex-col items-start gap-1.5'
                        : 'flex-row flex-wrap items-baseline justify-between gap-x-3 gap-y-1.5 @max-[479px]:flex-col @max-[479px]:items-start'
                    }`}
                  >
                    <dt className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
                      <span
                        className="shrink-0 text-[13px] font-medium"
                        style={{ color: opMeta.tone }}
                      >
                        {opMeta.label}
                      </span>
                      <span className="min-w-0 break-words text-[var(--gr-text)]">{row.label}</span>
                      {(row.lockedKeep || op === 'KEEP') && (
                        <Lock
                          className="size-4 shrink-0 text-[var(--gr-text-muted)]"
                          strokeWidth={1.5}
                          aria-hidden
                        />
                      )}
                    </dt>
                    <dd
                      className={`gr-v2-mono flex flex-wrap items-center gap-1.5 break-words text-[13px] tabular-nums ${
                        isNarrow ? 'text-left' : 'ml-auto text-right @max-[479px]:ml-0 @max-[479px]:text-left'
                      }`}
                    >
                      {row.before !== undefined && (
                        <>
                          <span className="text-[var(--gr-text-muted)] line-through">{row.before}</span>
                          <ArrowRight
                            className="size-4 shrink-0 text-[var(--gr-text-muted)]"
                            strokeWidth={1.5}
                            aria-hidden
                          />
                        </>
                      )}
                      <span className="font-medium text-[var(--gr-text)]">{row.after}</span>
                    </dd>
                  </div>
                );
              })}
            </dl>
          )}
        </div>
      )}

      <footer className={cardFooterClass(isNarrow)}>
        {effectiveStatus === 'confirmed' ? (
          <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--gr-text-secondary)]">
            <Check className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
            已提交确认
          </span>
        ) : effectiveStatus === 'deferred' ? (
          <span className="text-[13px] text-[var(--gr-text-muted)]">已暂缓，保留在待确认列表中</span>
        ) : (
          <button
            type="button"
            disabled={isBlocked}
            onClick={handleConfirm}
            className={`${FOGGY_PRIMARY_BTN_CLASS} ${isNarrow ? 'w-full' : '@max-[479px]:w-full'}`}
          >
            确认执行
          </button>
        )}

        <div
          className={`flex gap-2 ${
            isNarrow
              ? 'flex-col items-stretch'
              : 'flex-row items-center @max-[479px]:flex-col @max-[479px]:items-stretch'
          }`}
        >
          {onPreviewDiff && (
            <button
              type="button"
              onClick={() =>
                onPreviewDiff({
                  ...(proposalId ? { proposalId } : {}),
                  ...(sourceVersion ? { sourceVersion } : {}),
                })
              }
              className={`${GHOST_SECONDARY_BTN_CLASS} ${isNarrow ? 'w-full' : '@max-[479px]:w-full'}`}
            >
              预览差异
            </button>
          )}
          {effectiveStatus !== 'confirmed' && (
            <button
              type="button"
              onClick={handleDefer}
              className={`${GHOST_SECONDARY_BTN_CLASS} ${isNarrow ? 'w-full' : '@max-[479px]:w-full'}`}
            >
              暂缓
            </button>
          )}
        </div>
      </footer>
    </section>
  );
}

export interface ParetoVariantSummary {
  key: string;
  label: string;
  summary?: string;
  estimatedFinishDate?: string;
  peakWeeklyMinutes?: number;
  bufferDays?: number;
  riskScore?: number;
}

export interface ParetoCompareCardProps {
  title?: string;
  solverStatus?: string;
  solveTimeMs?: number;
  variants: ParetoVariantSummary[];
  xray?: boolean;
  narrow?: boolean;
  onSelectVariant?: (variant: ParetoVariantSummary) => void;
}

/** 候选排期方案对比微卡（cardType: 'pareto_compare'） */
export function ParetoCompareCard({
  title = '候选排期方案',
  solverStatus = 'OPTIMAL',
  solveTimeMs,
  variants,
  xray: xrayProp,
  narrow,
  onSelectVariant,
}: ParetoCompareCardProps) {
  const docXray = useXrayMode();
  const xray = xrayProp ?? docXray;
  const { ref, isNarrow } = useNarrowContainer(narrow);
  const [selectedKey, setSelectedKey] = useState(variants[0]?.key ?? '');
  const selected = variants.find((v) => v.key === selectedKey) ?? variants[0];

  return (
    <section
      ref={ref}
      aria-label={title}
      data-narrow={isNarrow ? 'true' : 'false'}
      className={NEUTRAL_CARD_CLASS}
    >
      <header className={cardHeaderClass(isNarrow)}>
        <h3 className="break-words text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
          {title}
        </h3>
        <span className="gr-v2-mono shrink-0 text-[13px] tabular-nums text-[var(--gr-text-muted)]">
          {xray
            ? `${solverStatus}${solveTimeMs !== undefined ? ` · ${solveTimeMs}ms` : ''}`
            : `${variants.length} 套可选方案`}
        </span>
      </header>

      <div className="divide-y divide-[var(--gr-border)]">
        {variants.map((variant) => {
          const active = variant.key === selected?.key;
          return (
            <button
              key={variant.key}
              type="button"
              aria-pressed={active}
              onClick={() => setSelectedKey(variant.key)}
              className={`block w-full py-3 text-left transition-colors ${
                isNarrow ? 'px-3.5' : 'px-4 @max-[479px]:px-3.5'
              } ${active ? 'bg-[var(--gr-surface-subtle)]' : 'hover:bg-[var(--gr-row-hover)]'}`}
            >
              <div
                className={`flex gap-1.5 ${
                  isNarrow
                    ? 'flex-col items-start'
                    : 'flex-row items-center justify-between @max-[479px]:flex-col @max-[479px]:items-start'
                }`}
              >
                <span className="flex items-center gap-2 text-[14.5px] font-semibold text-[var(--gr-text)]">
                  <span
                    aria-hidden
                    className="size-1.5 shrink-0 rounded-full"
                    style={{
                      backgroundColor: active ? 'var(--gr-text)' : 'var(--gr-border-strong)',
                    }}
                  />
                  <span className="break-words">{variant.label}</span>
                </span>
                {variant.estimatedFinishDate && (
                  <span className="gr-v2-mono text-[13px] tabular-nums text-[var(--gr-text-muted)]">
                    预计 {variant.estimatedFinishDate}
                  </span>
                )}
              </div>
              {variant.summary && (
                <p className="mt-1 break-words pl-3.5 text-[13px] leading-[1.6] text-[var(--gr-text-secondary)]">
                  {variant.summary}
                </p>
              )}
              <div className="gr-v2-mono mt-1.5 flex flex-wrap gap-x-3 gap-y-1 pl-3.5 text-[13px] tabular-nums text-[var(--gr-text-muted)]">
                {variant.peakWeeklyMinutes !== undefined && (
                  <span>每周峰值 {variant.peakWeeklyMinutes}m</span>
                )}
                {variant.bufferDays !== undefined && <span>预留缓冲 {variant.bufferDays} 天</span>}
                {xray && variant.riskScore !== undefined && <span>riskScore {variant.riskScore}</span>}
              </div>
            </button>
          );
        })}
      </div>

      {selected && (
        <footer
          className={`${cardFooterClass(isNarrow)} ${isNarrow ? '' : 'justify-end'}`}
        >
          <button
            type="button"
            onClick={() => onSelectVariant?.(selected)}
            className={`${FOGGY_PRIMARY_BTN_CLASS} ${isNarrow ? 'w-full' : '@max-[479px]:w-full'}`}
          >
            选用「{selected.label}」试算
          </button>
        </footer>
      )}
    </section>
  );
}

export interface MusConflictAssumption {
  assumptionId: string;
  descriptor: string;
  relaxLabel?: string;
}

export interface MusCounterfactualOption {
  key: string;
  label: string;
  summary?: string;
  relaxedAssumptions?: string[];
}

export interface MusXrayCardProps {
  title?: string;
  summary: string;
  coreSize?: number;
  involves?: MusConflictAssumption[];
  counterfactuals?: MusCounterfactualOption[];
  xray?: boolean;
  narrow?: boolean;
  onApplyCounterfactual?: (option: MusCounterfactualOption) => void;
}

/** 排期冲突诊断微卡（cardType: 'mus_xray'） */
export function MusXrayCard({
  title = '排期冲突说明',
  summary,
  coreSize,
  involves = [],
  counterfactuals = [],
  xray: xrayProp,
  narrow,
  onApplyCounterfactual,
}: MusXrayCardProps) {
  const docXray = useXrayMode();
  const xray = xrayProp ?? docXray;
  const { ref, isNarrow } = useNarrowContainer(narrow);

  const handleApply = (option: MusCounterfactualOption) => {
    onApplyCounterfactual?.(option);
    dispatchDataMutated({ source: 'assistant-mus-xray', action: 'apply_counterfactual' });
  };

  return (
    <section
      ref={ref}
      aria-label={title}
      data-narrow={isNarrow ? 'true' : 'false'}
      className={NEUTRAL_CARD_CLASS}
    >
      <header className={cardHeaderClass(isNarrow)}>
        <h3 className="break-words text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
          {title}
        </h3>
        <span className="gr-v2-mono shrink-0 text-[13px] font-medium tabular-nums text-[var(--gr-danger)]">
          {xray
            ? `INFEASIBLE${coreSize !== undefined ? ` · ${coreSize} 条冲突` : ''}`
            : coreSize !== undefined
              ? `${coreSize} 处时间冲突`
              : '存在时间冲突'}
        </span>
      </header>

      <div className="divide-y divide-[var(--gr-border)]">
        <p
          className={`break-words py-3 text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)] ${
            isNarrow ? 'px-3.5' : 'px-4 @max-[479px]:px-3.5'
          }`}
        >
          {summary}
        </p>

        {involves.length > 0 && (
          <ul
            className={`divide-y divide-[var(--gr-border)] ${
              isNarrow ? 'px-3.5' : 'px-4 @max-[479px]:px-3.5'
            }`}
          >
            {involves.map((item) => (
              <li
                key={item.assumptionId}
                className={`flex gap-1.5 py-2.5 text-[13px] leading-[1.55] ${
                  isNarrow
                    ? 'flex-col items-start'
                    : 'flex-row items-center justify-between @max-[479px]:flex-col @max-[479px]:items-start'
                }`}
              >
                <span className="min-w-0 break-words text-[var(--gr-text)]">{item.descriptor}</span>
                {item.relaxLabel && (
                  <span className="shrink-0 text-[13px] text-[var(--gr-text-muted)]">
                    建议：{item.relaxLabel}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}

        {counterfactuals.length > 0 && (
          <div className="divide-y divide-[var(--gr-border)]">
            <p
              className={`py-2 text-[13px] font-medium text-[var(--gr-text-muted)] ${
                isNarrow ? 'px-3.5' : 'px-4 @max-[479px]:px-3.5'
              }`}
            >
              可选缓解方式
            </p>
            {counterfactuals.map((option) => (
              <button
                key={option.key}
                type="button"
                onClick={() => handleApply(option)}
                className={`flex w-full items-center justify-between gap-2.5 py-3 text-left text-[13px] transition-colors hover:bg-[var(--gr-row-hover)] ${
                  isNarrow ? 'px-3.5' : 'px-4 @max-[479px]:px-3.5'
                }`}
              >
                <span className="min-w-0">
                  <span className="block break-words font-medium text-[var(--gr-text)]">
                    {option.label}
                  </span>
                  {option.summary && (
                    <span className="mt-0.5 block break-words text-[13px] leading-[1.55] text-[var(--gr-text-muted)]">
                      {option.summary}
                    </span>
                  )}
                </span>
                <ArrowRight
                  className="size-4 shrink-0 text-[var(--gr-text-muted)]"
                  strokeWidth={1.5}
                  aria-hidden
                />
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

export interface GenUiCardRendererProps {
  cardType: GenUiCardType;
  title: string;
  data: Record<string, unknown>;
  xray?: boolean;
  narrow?: boolean;
  onAction?: (payload: GenUiActionPayload) => void;
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function parseWeeklyLoads(raw: unknown): WeeklyLoadBar[] {
  if (!Array.isArray(raw)) return DEFAULT_WEEKLY_LOADS;
  const parsed: WeeklyLoadBar[] = [];
  for (const item of raw) {
    const rec = asRecord(item);
    if (!rec) continue;
    const label = asString(rec.label || rec.weekStart, `第 ${parsed.length + 1} 周`);
    const plannedMinutes = asNumber(rec.plannedMinutes, 0);
    parsed.push({ label, plannedMinutes });
  }
  return parsed;
}

function parseMicroSteps(raw: unknown): FrictionMicroStep[] {
  if (!Array.isArray(raw)) return [];
  const steps: FrictionMicroStep[] = [];
  for (const item of raw) {
    const rec = asRecord(item);
    if (!rec) continue;
    const title = asString(rec.title);
    if (!title) continue;
    steps.push({
      title,
      plannedMinutes: asNumber(rec.plannedMinutes, 15),
      completionCriteria: asString(rec.completionCriteria, '完成该小步并确认结果'),
    });
  }
  return steps;
}

function parseApprovalDiffs(raw: unknown): ApprovalDiffRow[] {
  if (!Array.isArray(raw)) return [];
  const rows: ApprovalDiffRow[] = [];
  for (const item of raw) {
    const rec = asRecord(item);
    if (!rec) continue;
    const label = asString(rec.label || rec.title);
    const after = asString(rec.after || rec.afterSummary);
    if (!label || !after) continue;
    const before =
      typeof rec.before === 'string'
        ? rec.before
        : typeof rec.beforeSummary === 'string'
          ? rec.beforeSummary
          : undefined;
    const op =
      rec.operation === 'CREATE' || rec.operation === 'UPDATE' || rec.operation === 'KEEP'
        ? rec.operation
        : undefined;
    rows.push({
      label,
      ...(before !== undefined ? { before } : {}),
      after,
      ...(op ? { operation: op } : {}),
      lockedKeep: Boolean(rec.lockedKeep),
    });
  }
  return rows;
}

function parseParetoVariants(raw: unknown): ParetoVariantSummary[] {
  if (!Array.isArray(raw)) return [];
  const result: ParetoVariantSummary[] = [];
  for (const item of raw) {
    const rec = asRecord(item);
    if (!rec) continue;
    const key = asString(rec.key, `variant-${result.length}`);
    const label = asString(rec.label, key);
    result.push({
      key,
      label,
      ...(typeof rec.summary === 'string' ? { summary: rec.summary } : {}),
      ...(typeof rec.estimatedFinishDate === 'string'
        ? { estimatedFinishDate: rec.estimatedFinishDate }
        : {}),
      ...(typeof rec.peakWeeklyMinutes === 'number'
        ? { peakWeeklyMinutes: rec.peakWeeklyMinutes }
        : {}),
      ...(typeof rec.bufferDays === 'number' ? { bufferDays: rec.bufferDays } : {}),
      ...(typeof rec.riskScore === 'number' ? { riskScore: rec.riskScore } : {}),
    });
  }
  return result;
}

/** 统一分发器：按 `goalroute.gen_ui_card` 的 `cardType` 渲染对应生成式微组件。 */
export function GenUiCardRenderer({
  cardType,
  title,
  data,
  xray,
  narrow,
  onAction,
}: GenUiCardRendererProps) {
  switch (cardType) {
    case 'capacity_tune': {
      const hasExplicitRatio =
        typeof data.optimismRatio === 'number' && Number.isFinite(data.optimismRatio);
      const ratio = hasExplicitRatio ? (data.optimismRatio as number) : 1;
      const hasHistory =
        typeof data.hasHistory === 'boolean' ? data.hasHistory : hasExplicitRatio && ratio > 1.01;
      const rawLoads = data.weeklyLoads ?? data.weeklyLoad;
      const parsedLoads = rawLoads !== undefined ? parseWeeklyLoads(rawLoads) : DEFAULT_WEEKLY_LOADS;
      return (
        <CapacityTuneCard
          title={title || '每周投入微调'}
          goalId={typeof data.goalId === 'string' ? data.goalId : undefined}
          goalTitle={typeof data.goalTitle === 'string' ? data.goalTitle : undefined}
          initialWeeklyMinutes={asNumber(
            data.weeklyAvailableMinutes ?? data.weeklyCapacityMinutes ?? data.initialWeeklyMinutes,
            300,
          )}
          optimismRatio={ratio}
          hasHistory={hasHistory}
          calibrationApplied={hasHistory && data.calibrationApplied !== false}
          weeklyLoads={parsedLoads}
          xray={xray}
          narrow={narrow}
          onProjectToRoadmap={(payload) =>
            onAction?.({
              cardType: 'capacity_tune',
              action: 'project_to_roadmap',
              data: payload,
            })
          }
        />
      );
    }

    case 'friction_break': {
      const steps = parseMicroSteps(data.microSteps);
      const taskTitle = typeof data.taskTitle === 'string' ? data.taskTitle : undefined;
      const plannedMinutes = typeof data.plannedMinutes === 'number' ? data.plannedMinutes : null;
      const fallbackSteps: FrictionMicroStep[] =
        steps.length > 0
          ? steps
          : [
              {
                title: '新建最小验证文件并写出起步清单',
                plannedMinutes: 5,
                completionCriteria: '花 5 分钟迈出第一步并留下可运行起点',
              },
              {
                title: '推进核心步骤并记录进展',
                plannedMinutes: 25,
                completionCriteria: '完成主要部分并验证结果',
              },
            ];
      const fallbackDiagnosis = taskTitle
        ? `任务「${taskTitle}」${plannedMinutes ? `预计 ${plannedMinutes} 分钟，` : ''}起步门槛偏高，先切出一个 5 分钟就能动手的起点。`
        : '这项任务起步门槛偏高，建议先切出一个 5 分钟就能动手的起点。';
      return (
        <FrictionBreakCard
          title={title || '5 分钟起步拆解'}
          taskId={typeof data.taskId === 'string' ? data.taskId : undefined}
          goalId={typeof data.goalId === 'string' ? data.goalId : undefined}
          taskTitle={taskTitle}
          diagnosis={asString(data.diagnosis, fallbackDiagnosis)}
          microSteps={fallbackSteps}
          proposalId={typeof data.proposalId === 'string' ? data.proposalId : null}
          narrow={narrow}
          onCreateProposal={(payload) =>
            onAction?.({
              cardType: 'friction_break',
              action: 'create_micro_step_proposal',
              data: payload,
            })
          }
        />
      );
    }

    case 'approval_diff': {
      const tier: GuardrailTier =
        data.guardrailTier === 'L0' ||
        data.guardrailTier === 'L1' ||
        data.guardrailTier === 'L2' ||
        data.guardrailTier === 'L3'
          ? data.guardrailTier
          : 'L1';
      const status: GuardrailStatus =
        data.guardrailStatus === 'pass' ||
        data.guardrailStatus === 'warn' ||
        data.guardrailStatus === 'blocked'
          ? data.guardrailStatus
          : 'pass';
      const parsedDiffs = parseApprovalDiffs(data.diffs ?? data.fields);
      const actionRec = asRecord(data.action);
      const fallbackDiffs: ApprovalDiffRow[] =
        parsedDiffs.length > 0 || !actionRec
          ? parsedDiffs
          : [
              {
                label: asString(actionRec.title || actionRec.field || data.actionType, '待确认变更'),
                ...(actionRec.before !== undefined ? { before: String(actionRec.before) } : {}),
                after:
                  actionRec.after !== undefined
                    ? String(actionRec.after)
                    : asString(actionRec.content, '确认后写入'),
                operation: actionRec.type === 'execution_log' ? 'CREATE' : 'UPDATE',
              },
            ];
      return (
        <InlineApprovalDiffCard
          title={title || '排期调整确认'}
          proposalId={typeof data.proposalId === 'string' ? data.proposalId : undefined}
          sourceVersion={typeof data.sourceVersion === 'string' ? data.sourceVersion : undefined}
          summary={typeof data.summary === 'string' ? data.summary : undefined}
          guardrailTier={tier}
          guardrailStatus={status}
          guardrailMessage={typeof data.guardrailMessage === 'string' ? data.guardrailMessage : undefined}
          lockedCompletedCount={asNumber(data.lockedCompletedCount, 0)}
          diffs={fallbackDiffs}
          xray={xray}
          narrow={narrow}
          onConfirm={(payload) =>
            onAction?.({ cardType: 'approval_diff', action: 'confirm_proposal', data: payload })
          }
          onPreviewDiff={(payload) =>
            onAction?.({ cardType: 'approval_diff', action: 'preview_diff', data: payload })
          }
          onDefer={(payload) =>
            onAction?.({ cardType: 'approval_diff', action: 'defer_proposal', data: payload })
          }
        />
      );
    }

    case 'pareto_compare': {
      const variants = parseParetoVariants(data.variants);
      const safeVariants: ParetoVariantSummary[] =
        variants.length > 0
          ? variants
          : [
              {
                key: 'conservative',
                label: '稳健保底',
                summary: '每周负荷控制在 75% 以内，预留 3 天缓冲',
                estimatedFinishDate: '2027-02-14',
                peakWeeklyMinutes: 225,
                bufferDays: 3,
                riskScore: 18,
              },
              {
                key: 'balanced',
                label: '均衡推进',
                summary: '按期推进关键节点，每周负荷约 85%',
                estimatedFinishDate: '2027-02-10',
                peakWeeklyMinutes: 255,
                bufferDays: 2,
                riskScore: 31,
              },
            ];
      return (
        <ParetoCompareCard
          title={title || '候选排期方案'}
          solverStatus={asString(data.solverStatus, 'OPTIMAL')}
          solveTimeMs={typeof data.solveTimeMs === 'number' ? data.solveTimeMs : undefined}
          variants={safeVariants}
          xray={xray}
          narrow={narrow}
          onSelectVariant={(variant) =>
            onAction?.({
              cardType: 'pareto_compare',
              action: 'select_pareto_variant',
              data: { variantKey: variant.key, variant },
            })
          }
        />
      );
    }

    case 'mus_xray': {
      const conflict = asRecord(data.conflict);
      const rawInvolves = Array.isArray(data.involves)
        ? data.involves
        : Array.isArray(conflict?.involves)
          ? conflict.involves
          : [];
      const involves: MusConflictAssumption[] = [];
      for (const item of rawInvolves) {
        const rec = asRecord(item);
        if (!rec) continue;
        involves.push({
          assumptionId: asString(rec.assumptionId, `assumption-${involves.length}`),
          descriptor: asString(rec.descriptor, '时间安排冲突'),
          ...(typeof rec.relaxLabel === 'string' ? { relaxLabel: rec.relaxLabel } : {}),
        });
      }
      const rawCounterfactuals = Array.isArray(data.counterfactuals)
        ? data.counterfactuals
        : Array.isArray(conflict?.counterfactuals)
          ? conflict.counterfactuals
          : [];
      const counterfactuals: MusCounterfactualOption[] = [];
      for (const item of rawCounterfactuals) {
        const rec = asRecord(item);
        if (!rec) continue;
        counterfactuals.push({
          key: asString(rec.key, `cf-${counterfactuals.length}`),
          label: asString(rec.label, '放宽冲突条件'),
          ...(typeof rec.summary === 'string' ? { summary: rec.summary } : {}),
          ...(Array.isArray(rec.relaxedAssumptions)
            ? {
                relaxedAssumptions: rec.relaxedAssumptions.filter(
                  (x): x is string => typeof x === 'string',
                ),
              }
            : {}),
        });
      }
      const resolvedCoreSize =
        typeof data.coreSize === 'number'
          ? data.coreSize
          : typeof conflict?.coreSize === 'number'
            ? conflict.coreSize
            : involves.length || undefined;
      return (
        <MusXrayCard
          title={title || '排期冲突说明'}
          summary={asString(
            data.summary ?? conflict?.summary,
            '当前时间安排存在冲突，需要放宽至少一项时长或截止日限制。',
          )}
          coreSize={resolvedCoreSize}
          involves={involves}
          counterfactuals={counterfactuals}
          xray={xray}
          narrow={narrow}
          onApplyCounterfactual={(option) =>
            onAction?.({
              cardType: 'mus_xray',
              action: 'apply_counterfactual',
              data: { key: option.key, relaxedAssumptions: option.relaxedAssumptions ?? [] },
            })
          }
        />
      );
    }
  }
}
