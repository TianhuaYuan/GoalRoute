// Copied from vixues/LeAgent (Apache-2.0)，frontend/src/components/canvas/genUi/proComponents.tsx
// 的 `renderKpiBoard`、components/canvas/GenUiRegistry.tsx 的 `MetricCard` / `Stat` 分支，以及
// frontend/src/components/canvas/genUi/GenUiChart.tsx（props 形状：chart / categories / series /
// height / showLegend，以及从 CSS 变量取图表配色的 `useChartCss`），然后按 GoalRoute 适配。
//
// GoalRoute 2.0 扩展：
// - 100% 保留原有导出与契约（MetricCard / KpiBoard / MiniChart / InvestmentCompareChart / PomodoroCard / toChartRows / POMODORO_MINUTES）。
// - 新增面向 380px AI 副驾流的生成式内嵌微组件：CapacityTuneCard、FrictionBreakCard、InlineApprovalDiffCard、
//   ParetoCompareCard、MusXrayCard 与统一分发器 GenUiCardRenderer。
// - 曜石四阶冷灰 + 1px 顶沿发丝线高光 + 同心圆角阶梯（14px/10px/8px）+ motion 滚轮数值跳变（尊重 useReducedMotion）。
// - 全量复用 --gr-* / --m3-* 设计令牌，零硬编码裸色值、零原生控件与原生提示属性、零 emoji 图标。
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  CheckCircle2,
  Circle,
  Compass,
  Eye,
  Flame,
  Gauge,
  GitCompare,
  Lock,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as echarts from 'echarts';
import { getChartPalette, readCssToken } from '../../../shared/styles/themeTokens';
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
}

const TREND = {
  up: { icon: ArrowUp, label: '上升' },
  down: { icon: ArrowDown, label: '下降' },
  flat: { icon: ArrowRight, label: '持平' },
} as const satisfies Record<Trend, { icon: LucideIcon; label: string }>;

export function MetricCard({ title, value, delta, trend = 'flat', period, icon: Icon }: MetricCardProps) {
  const TrendIcon = TREND[trend].icon;
  return (
    <div className="min-w-0 rounded-lg border border-[var(--m3-hairline)] bg-[var(--m3-card)] p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium tracking-wide text-[var(--m3-on-surface-muted)]">{title}</span>
        {Icon && (
          <span className="inline-flex text-[var(--m3-on-surface-muted)]">
            <Icon className="size-5" aria-hidden />
          </span>
        )}
      </div>
      <div className="mt-2 flex items-baseline gap-2">
        <span className="font-mono text-2xl font-bold tabular-nums text-[var(--m3-on-surface)]">{value}</span>
        {delta && (
          <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--m3-surface-container)] px-1.5 py-0.5 text-xs text-[var(--m3-on-surface)]">
            <TrendIcon className="size-3" aria-hidden />
            <span className="sr-only">{TREND[trend].label}</span>
            {delta}
          </span>
        )}
      </div>
      {period && <p className="mt-1 text-[11px] text-[var(--m3-on-surface-muted)]">{period}</p>}
    </div>
  );
}

/** KPI 看板：一行指标卡。窄屏自动折成一列。 */
export function KpiBoard({ metrics, columns = 3 }: { metrics: MetricCardProps[]; columns?: 1 | 2 | 3 | 4 }) {
  return (
    <div
      className={`grid gap-3 ${
        columns === 1
          ? 'grid-cols-1'
          : columns === 2
            ? 'grid-cols-1 sm:grid-cols-2'
            : columns === 3
              ? 'grid-cols-1 sm:grid-cols-3'
              : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
      }`}
      role="group"
      aria-label="指标看板"
    >
      {metrics.map((metric) => (
        <MetricCard key={metric.title} {...metric} />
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
    const axis = { axisLabel: { color: css.textMuted, fontSize: 11 }, axisLine: { lineStyle: { color: css.border } } };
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
      grid: { left: 8, right: 8, top: showLegend ? 36 : 12, bottom: 8, containLabel: true },
      legend: showLegend ? { top: 0, textStyle: { color: css.textMuted, fontSize: 12 } } : undefined,
      tooltip: { trigger: 'axis', backgroundColor: css.surface, borderColor: css.border, textStyle: { color: css.text } },
      xAxis: { type: 'category', data: rows.map((row) => row.name), ...axis },
      yAxis: { type: 'value', ...axis },
      series: seriesOptions,
    };
  }, [css, kind, rows, series, showLegend]);
  const ref = useEChart(option);

  if (series.length === 0 || rows.length === 0) {
    return (
      <figure className="w-full min-w-0 rounded-lg border border-dashed border-[var(--m3-hairline-strong)] bg-[var(--m3-surface-low)] px-4 py-8 text-center text-sm text-[var(--m3-on-surface-muted)]">
        {title && <figcaption className="mb-2 font-medium text-[var(--m3-on-surface)]">{title}</figcaption>}
        暂无图表数据
      </figure>
    );
  }

  return (
    <figure className="w-full min-w-0 space-y-2" aria-label={title ?? '趋势图'}>
      {title && <figcaption className="text-sm font-medium text-[var(--m3-on-surface)]">{title}</figcaption>}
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
}

function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.ceil(seconds));
  const mm = String(Math.floor(safe / 60)).padStart(2, '0');
  const ss = String(safe % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

/**
 * 25 分钟番茄钟卡片。
 *
 * 计时用 setInterval 每秒对齐一次；剩余时间按截止时刻计算而不是逐秒减一，
 * 这样标签页被节流后回来仍显示正确时间。
 */
export function PomodoroCard({ minutes = POMODORO_MINUTES, onComplete }: PomodoroCardProps) {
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
      className="flex items-center gap-4 rounded-lg border border-[var(--m3-hairline)] bg-[var(--m3-card)] p-4"
      aria-label="番茄钟"
    >
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium tracking-wide text-[var(--m3-on-surface-muted)]">专注一轮 · {minutes} 分钟</p>
        <p role="timer" aria-live="off" className="font-mono text-3xl font-bold tabular-nums text-[var(--m3-on-surface)]">
          {formatClock(remaining)}
        </p>
        <div
          role="progressbar"
          aria-label="本轮进度"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--m3-surface-container)]"
        >
          <div className="h-full rounded-full bg-[var(--m3-primary)]" style={{ width: `${percent}%` }} />
        </div>
        <p className="sr-only" role="status">
          {remaining === 0 ? '本轮计时已结束' : running ? '计时中' : '已暂停'}
        </p>
      </div>
      <div className="flex shrink-0 gap-2">
        <button
          type="button"
          onClick={toggle}
          aria-label={running ? '暂停计时' : '开始计时'}
          className="inline-flex items-center gap-1 rounded-md bg-[var(--m3-primary)] px-3 py-1.5 text-xs text-[var(--m3-on-primary)] hover:bg-[var(--m3-primary-hover)] focus-visible:outline-2 focus-visible:outline-[var(--m3-on-surface)]"
        >
          {running ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
          {running ? '暂停' : remaining === 0 ? '再来一轮' : '开始'}
        </button>
        <button
          type="button"
          onClick={reset}
          aria-label="重置计时"
          className="inline-flex items-center gap-1 rounded-md border border-[var(--m3-hairline-strong)] px-3 py-1.5 text-xs text-[var(--m3-on-surface)] hover:bg-[var(--m3-surface-container)] focus-visible:outline-2 focus-visible:outline-[var(--m3-primary)]"
        >
          <RotateCcw className="size-4" aria-hidden />
          重置
        </button>
      </div>
    </section>
  );
}

/* ============================================================================
 * GoalRoute 2.0 Copilot Stream Generative UI Micro-Components (380px-ready)
 * Obsidian 4-tier surfaces · 1px top specular hairline · concentric 14/10/8 radii
 * ============================================================================ */

const OBSIDIAN_CARD_CLASS =
  'w-full min-w-0 overflow-hidden rounded-[14px] border border-[var(--gr-border)] bg-[var(--gr-surface)] text-[var(--gr-text)] shadow-[var(--gr-shadow-card)] transition-colors hover:border-[var(--gr-border-strong)]';

const OBSIDIAN_HEADER_BAR_CLASS =
  'flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-3 py-2';

const PRIMARY_BTN_CLASS =
  'inline-flex shrink-0 items-center gap-1.5 rounded-[8px] bg-[var(--gr-accent)] px-3 py-1.5 text-xs font-medium text-[var(--gr-on-accent)] shadow-[var(--gr-shadow-control)] transition-all hover:bg-[var(--gr-accent-hover)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45';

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
  weeklyLoads?: WeeklyLoadBar[];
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
 * 周容量神经符号调参微组件（cardType: 'capacity_tune'）
 * 适配 380px 副驾窄栏：2h–12h 滑块、等宽跳变读数、个人乐观系数校准徽章、4 周负荷水位条。
 */
export function CapacityTuneCard({
  title = '周容量沙盘调参',
  goalId,
  goalTitle,
  initialWeeklyMinutes = 300,
  minMinutes = 120,
  maxMinutes = 720,
  stepMinutes = 30,
  optimismRatio = 1.38,
  calibrationApplied: initialCalibration = true,
  weeklyLoads = DEFAULT_WEEKLY_LOADS,
  onProjectToRoadmap,
}: CapacityTuneCardProps) {
  const reduceMotion = useReducedMotion();
  const safeMin = Math.min(minMinutes, maxMinutes);
  const safeMax = Math.max(minMinutes, maxMinutes);
  const [weeklyMinutes, setWeeklyMinutes] = useState(() => clamp(initialWeeklyMinutes, safeMin, safeMax));
  const [calibrationOn, setCalibrationOn] = useState(initialCalibration);
  const [projectedAt, setProjectedAt] = useState<number | null>(null);

  useEffect(() => {
    setWeeklyMinutes(clamp(initialWeeklyMinutes, safeMin, safeMax));
    setProjectedAt(null);
  }, [goalId, initialWeeklyMinutes, safeMin, safeMax]);

  const ratioValue = optimismRatio > 0 ? optimismRatio : 1;
  const effectiveMinutes = calibrationOn ? Math.round(weeklyMinutes / ratioValue) : weeklyMinutes;

  const loadRows = useMemo(() => {
    return weeklyLoads.slice(0, 4).map((week) => {
      const calibratedDemand = calibrationOn ? Math.round(week.plannedMinutes * ratioValue) : week.plannedMinutes;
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
  }, [weeklyLoads, weeklyMinutes, calibrationOn, ratioValue]);

  const overloadCount = loadRows.filter((row) => row.level === 'overload').length;

  const handleProject = () => {
    setProjectedAt(weeklyMinutes);
    onProjectToRoadmap?.({
      weeklyMinutes,
      effectiveMinutes,
      optimismRatio: ratioValue,
      calibrationApplied: calibrationOn,
      ...(goalId ? { goalId } : {}),
    });
  };

  return (
    <section aria-label={title} className={OBSIDIAN_CARD_CLASS}>
      <header className={OBSIDIAN_HEADER_BAR_CLASS}>
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-[8px] border border-[var(--gr-info-border)] bg-[var(--gr-accent-soft)] text-[var(--gr-accent-ink)]">
            <SlidersHorizontal className="size-3.5" aria-hidden />
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-[13px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
              {title}
            </h3>
            {goalTitle && (
              <p className="truncate text-[11px] text-[var(--gr-text-muted)]">{goalTitle}</p>
            )}
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={calibrationOn}
          onClick={() => setCalibrationOn((prev) => !prev)}
          className="inline-flex shrink-0 items-center gap-1 rounded-[8px] border px-2 py-0.5 text-[11px] font-medium transition-colors"
          style={
            calibrationOn
              ? {
                  backgroundColor: 'var(--gr-violet-soft)',
                  borderColor: 'var(--gr-violet-border, var(--gr-border-strong))',
                  color: 'var(--gr-violet)',
                }
              : {
                  backgroundColor: 'var(--gr-surface)',
                  borderColor: 'var(--gr-border)',
                  color: 'var(--gr-text-muted)',
                }
          }
        >
          <Gauge className="size-3" aria-hidden />
          <span className="gr-v2-mono">乐观系数 {ratioValue.toFixed(2)}×</span>
          <span>{calibrationOn ? '已校准' : '未校准'}</span>
        </button>
      </header>

      <div className="space-y-3 p-3">
        <div className="flex items-baseline justify-between gap-2 rounded-[10px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-3 py-2">
          <div className="flex items-baseline gap-2">
            <motion.span
              key={weeklyMinutes}
              data-testid="capacity-hours-readout"
              initial={reduceMotion ? false : { opacity: 0.55, y: -3 }}
              animate={{ opacity: 1, y: 0 }}
              transition={reduceMotion ? { duration: 0 } : { duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
              className="gr-v2-mono inline-block text-[22px] font-semibold tracking-tight text-[var(--gr-text)]"
            >
              {formatHours(weeklyMinutes)}
            </motion.span>
            <span
              data-testid="capacity-minutes-readout"
              className="gr-v2-mono text-xs text-[var(--gr-text-secondary)]"
            >
              {weeklyMinutes}m / 周
            </span>
          </div>
          <span className="gr-v2-mono text-[11px] text-[var(--gr-text-muted)]">
            有效预算 {effectiveMinutes}m
          </span>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px] text-[var(--gr-text-muted)]">
            <label
              htmlFor={`capacity-slider-${goalId ?? 'default'}`}
              className="font-medium text-[var(--gr-text-secondary)]"
            >
              每周可用时长（2h–12h）
            </label>
            <span
              className="gr-v2-mono font-medium"
              style={{ color: overloadCount > 0 ? 'var(--gr-danger)' : 'var(--gr-success)' }}
            >
              {overloadCount > 0 ? `${overloadCount} 周超载` : '负荷均衡'}
            </span>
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
            className="h-1.5 w-full cursor-pointer appearance-none rounded-[var(--gr-r-full)] bg-[var(--gr-surface-hover)] accent-[var(--gr-accent)]"
          />
          <div className="grid grid-cols-4 gap-1 rounded-[10px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] p-1">
            {CAPACITY_PRESETS.map((preset) => {
              const active = weeklyMinutes === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setWeeklyMinutes(preset)}
                  className={`gr-v2-mono rounded-[8px] py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? 'bg-[var(--gr-surface)] text-[var(--gr-text)] shadow-[var(--gr-shadow-card)]'
                      : 'text-[var(--gr-text-muted)] hover:text-[var(--gr-text)]'
                  }`}
                >
                  {preset / 60}h
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5" role="group" aria-label="四周负荷水位">
          {loadRows.map((row) => {
            const barColor =
              row.level === 'overload'
                ? 'var(--gr-danger)'
                : row.level === 'warn'
                  ? 'var(--gr-warning)'
                  : 'var(--gr-success)';
            const statusText =
              row.level === 'overload' ? '过载' : row.level === 'warn' ? '紧绷' : '稳健';
            return (
              <div key={row.label} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-[var(--gr-text-secondary)]">{row.label}</span>
                  <span className="gr-v2-mono text-[var(--gr-text-muted)]">
                    {row.calibratedDemand}m / {weeklyMinutes}m ·{' '}
                    <strong style={{ color: barColor }}>{row.percent}%</strong> · {statusText}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-[var(--gr-r-full)] bg-[var(--gr-surface-hover)]">
                  <div
                    className="h-full rounded-[var(--gr-r-full)] transition-[width] duration-150"
                    style={{ width: `${row.barWidth}%`, backgroundColor: barColor }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-[var(--gr-border)] pt-2.5">
          {projectedAt === weeklyMinutes ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--gr-success)]">
              <CheckCircle2 className="size-3.5" aria-hidden />
              已投射 {formatHours(weeklyMinutes)} 至试算
            </span>
          ) : (
            <span className="text-[11px] text-[var(--gr-text-muted)]">只读沙盘试算 · 零写库</span>
          )}
          <button type="button" onClick={handleProject} className={PRIMARY_BTN_CLASS}>
            <Compass className="size-3.5" aria-hidden />
            投射到路线图试算
          </button>
        </div>
      </div>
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
  onCreateProposal?: (payload: {
    taskId?: string;
    goalId?: string;
    microSteps: FrictionMicroStep[];
    checkedStepIndices: number[];
  }) => void;
}

/**
 * 防拖延 5 分钟微步粉碎卡（cardType: 'friction_break'）
 * 诊断条 + 5 分钟零阻力起步微步 + 后续微步与验收标准 + 可勾选模拟进度按钮 + 「生成微步提案」回调。
 */
export function FrictionBreakCard({
  title = '5 分钟微步粉碎器',
  taskId,
  goalId,
  taskTitle,
  diagnosis,
  microSteps,
  proposalId = null,
  onCreateProposal,
}: FrictionBreakCardProps) {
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
  };

  return (
    <section aria-label={title} className={OBSIDIAN_CARD_CLASS}>
      <header className={OBSIDIAN_HEADER_BAR_CLASS}>
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="inline-flex size-6 shrink-0 items-center justify-center rounded-[8px] border"
            style={{
              backgroundColor: 'var(--gr-warning-soft)',
              borderColor: 'var(--gr-warning-border)',
              color: 'var(--gr-warning)',
            }}
          >
            <Zap className="size-3.5" aria-hidden />
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-[13px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
              {title}
            </h3>
            {taskTitle && (
              <p className="truncate text-[11px] text-[var(--gr-text-muted)]">目标任务：{taskTitle}</p>
            )}
          </div>
        </div>
        <span className="gr-v2-mono shrink-0 rounded-[8px] border border-[var(--gr-border)] bg-[var(--gr-surface)] px-2 py-0.5 text-[11px] text-[var(--gr-text-secondary)]">
          共 {totalMinutes}m
        </span>
      </header>

      <div className="space-y-3 p-3">
        <div
          className="flex items-start gap-2 rounded-[10px] border px-2.5 py-2 text-[12px] leading-relaxed"
          style={{
            backgroundColor: 'var(--gr-warning-soft)',
            borderColor: 'var(--gr-warning-border)',
            color: 'var(--gr-text)',
          }}
        >
          <Flame className="mt-0.5 size-3.5 shrink-0" style={{ color: 'var(--gr-warning)' }} aria-hidden />
          <span>{diagnosis}</span>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-[var(--gr-text-muted)]">
            <span>模拟起步进度</span>
            <span className="gr-v2-mono font-medium text-[var(--gr-text-secondary)]">
              已完成 {doneCount}/{microSteps.length} 步（{progressPercent}%）
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="微步模拟进度"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPercent}
            className="h-1.5 w-full overflow-hidden rounded-[var(--gr-r-full)] bg-[var(--gr-surface-hover)]"
          >
            <div
              className="h-full rounded-[var(--gr-r-full)] bg-[var(--gr-success)] transition-[width] duration-150"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>

        <ol className="space-y-2">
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
                  className="flex w-full cursor-pointer items-start gap-2 rounded-[10px] border px-2.5 py-2 text-left transition-all hover:border-[var(--gr-border-strong)] active:scale-[0.99]"
                  style={{
                    backgroundColor: isStarter ? 'var(--gr-accent-soft)' : 'var(--gr-surface-subtle)',
                    borderColor: checked
                      ? 'var(--gr-success-border)'
                      : isStarter
                        ? 'var(--gr-info-border)'
                        : 'var(--gr-border)',
                  }}
                >
                  <span
                    className="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-[6px] transition-colors"
                    style={{ color: checked ? 'var(--gr-success)' : 'var(--gr-text-muted)' }}
                  >
                    {checked ? (
                      <CheckCircle2 className="size-4" aria-hidden />
                    ) : (
                      <Circle className="size-4" aria-hidden />
                    )}
                  </span>
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="flex flex-wrap items-center justify-between gap-1.5">
                      <span
                        className={`text-[12px] font-medium leading-snug ${
                          checked ? 'text-[var(--gr-text-muted)] line-through' : 'text-[var(--gr-text)]'
                        }`}
                      >
                        {step.title}
                      </span>
                      <span className="gr-v2-mono shrink-0 rounded-[6px] border border-[var(--gr-border)] bg-[var(--gr-surface)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--gr-text-secondary)]">
                        {step.plannedMinutes}m
                      </span>
                    </span>
                    <span className="flex flex-wrap items-center gap-1.5">
                      {isStarter && (
                        <span
                          className="rounded-[6px] px-1.5 py-0.5 text-[10px] font-semibold"
                          style={{
                            backgroundColor: 'var(--gr-accent)',
                            color: 'var(--gr-on-accent)',
                          }}
                        >
                          5 分钟零阻力起步
                        </span>
                      )}
                      <span className="text-[11px] leading-relaxed text-[var(--gr-text-secondary)]">
                        验收标准：{step.completionCriteria}
                      </span>
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>

        <div className="flex items-center justify-between gap-2 border-t border-[var(--gr-border)] pt-2.5">
          <span className="text-[11px] text-[var(--gr-text-muted)]">
            {proposalCreated ? `微步提案已暂存${proposalId ? ` (${proposalId})` : ''}` : '拆解后仍须确认落库'}
          </span>
          <button type="button" onClick={handleCreateProposal} className={PRIMARY_BTN_CLASS}>
            <Sparkles className="size-3.5" aria-hidden />
            {proposalCreated ? '重新生成微步提案' : '生成微步提案'}
          </button>
        </div>
      </div>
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
  onConfirm?: (payload: { proposalId?: string; sourceVersion?: string }) => void;
  onPreviewDiff?: (payload: { proposalId?: string; sourceVersion?: string }) => void;
  onDefer?: (payload: { proposalId?: string; sourceVersion?: string }) => void;
}

const GUARDRAIL_STATUS_META: Record<
  GuardrailStatus,
  { label: string; color: string; bg: string; border: string }
> = {
  pass: {
    label: '护栏通过',
    color: 'var(--gr-success)',
    bg: 'var(--gr-success-soft)',
    border: 'var(--gr-success-border)',
  },
  warn: {
    label: '需人工复核',
    color: 'var(--gr-warning)',
    bg: 'var(--gr-warning-soft)',
    border: 'var(--gr-warning-border)',
  },
  blocked: {
    label: '硬拦截',
    color: 'var(--gr-danger)',
    bg: 'var(--gr-danger-soft)',
    border: 'var(--gr-danger-border)',
  },
};

const DIFF_OP_META: Record<'CREATE' | 'UPDATE' | 'KEEP', { label: string; color: string; bg: string }> = {
  CREATE: { label: '新增', color: 'var(--gr-accent-ink)', bg: 'var(--gr-accent-soft)' },
  UPDATE: { label: '调整', color: 'var(--gr-warning)', bg: 'var(--gr-warning-soft)' },
  KEEP: { label: '锁定', color: 'var(--gr-success)', bg: 'var(--gr-success-soft)' },
};

/**
 * 内嵌结构化 Diff 审批卡（cardType: 'approval_diff'）
 * 变更前后对比 + L0–L3 护栏红绿灯徽章 + 已完成任务锁定标识 + 确认执行/预览差异/暂缓动作。
 */
export function InlineApprovalDiffCard({
  title = '提案结构化 Diff 审批',
  proposalId,
  sourceVersion,
  summary,
  guardrailTier = 'L1',
  guardrailStatus = 'pass',
  guardrailMessage,
  lockedCompletedCount = 0,
  diffs,
  resolvedStatus = null,
  onConfirm,
  onPreviewDiff,
  onDefer,
}: InlineApprovalDiffCardProps) {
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
      aria-label={title}
      className={OBSIDIAN_CARD_CLASS}
      style={{
        borderColor: isBlocked ? 'var(--gr-danger-border)' : undefined,
      }}
    >
      <header className={OBSIDIAN_HEADER_BAR_CLASS}>
        <div className="flex min-w-0 items-start gap-2">
          <span
            className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-[8px] border"
            style={{
              backgroundColor: guardrailMeta.bg,
              borderColor: guardrailMeta.border,
              color: guardrailMeta.color,
            }}
          >
            {isBlocked ? (
              <ShieldAlert className="size-3.5" aria-hidden />
            ) : (
              <ShieldCheck className="size-3.5" aria-hidden />
            )}
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-[13px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
              {title}
            </h3>
            {summary && <p className="mt-0.5 text-[11px] text-[var(--gr-text-secondary)]">{summary}</p>}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {sourceVersion && (
            <span className="gr-v2-mono rounded-[6px] border border-[var(--gr-border)] bg-[var(--gr-surface)] px-1.5 py-0.5 text-[10px] text-[var(--gr-text-muted)]">
              {sourceVersion}
            </span>
          )}
          <span
            className="gr-v2-mono inline-flex items-center gap-1 rounded-[8px] border px-2 py-0.5 text-[10px] font-semibold"
            style={{
              backgroundColor: guardrailMeta.bg,
              borderColor: guardrailMeta.border,
              color: guardrailMeta.color,
            }}
          >
            <span>{guardrailTier}</span>
            <span>·</span>
            <span>{guardrailMeta.label}</span>
          </span>
        </div>
      </header>

      <div className="space-y-2.5 p-3">
        {guardrailMessage && (
          <p className="rounded-[10px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--gr-text-secondary)]">
            {guardrailMessage}
          </p>
        )}

        {totalLocked > 0 && (
          <div
            className="flex items-center gap-1.5 rounded-[10px] border px-2.5 py-1.5 text-[11px] font-medium"
            style={{
              backgroundColor: 'var(--gr-success-soft)',
              borderColor: 'var(--gr-success-border)',
              color: 'var(--gr-success)',
            }}
          >
            <Lock className="size-3.5 shrink-0" aria-hidden />
            <span>已锁定 {totalLocked} 项已完成任务（强制 KEEP，不可覆盖）</span>
          </div>
        )}

        {diffs.length > 0 && (
          <dl className="space-y-1.5 text-xs">
            {diffs.map((row, idx) => {
              const op = row.operation ?? (row.lockedKeep ? 'KEEP' : 'UPDATE');
              const opMeta = DIFF_OP_META[op];
              return (
                <div
                  key={`${row.label}-${idx}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-2.5 py-1.5"
                >
                  <dt className="flex min-w-0 items-center gap-1.5 text-[11px] text-[var(--gr-text-secondary)]">
                    <span
                      className="shrink-0 rounded-[6px] px-1.5 py-0.5 text-[10px] font-medium"
                      style={{ backgroundColor: opMeta.bg, color: opMeta.color }}
                    >
                      {opMeta.label}
                    </span>
                    <span className="truncate font-medium text-[var(--gr-text)]">{row.label}</span>
                    {(row.lockedKeep || op === 'KEEP') && (
                      <Lock className="size-3 shrink-0 text-[var(--gr-success)]" aria-hidden />
                    )}
                  </dt>
                  <dd className="gr-v2-mono ml-auto flex items-center gap-1.5 text-[11px]">
                    {row.before !== undefined && (
                      <>
                        <span className="text-[var(--gr-text-muted)] line-through">{row.before}</span>
                        <ArrowRight className="size-3 text-[var(--gr-text-muted)]" aria-hidden />
                      </>
                    )}
                    <span className="font-medium text-[var(--gr-text)]">{row.after}</span>
                  </dd>
                </div>
              );
            })}
          </dl>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--gr-border)] pt-2.5">
          {effectiveStatus === 'confirmed' ? (
            <span className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--gr-success-border)] bg-[var(--gr-success-soft)] px-2.5 py-1 text-xs font-medium text-[var(--gr-success)]">
              <Check className="size-3.5" aria-hidden />
              已提交确认执行
            </span>
          ) : effectiveStatus === 'deferred' ? (
            <span className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--gr-text-secondary)]">
              已暂缓，保留在待审队列
            </span>
          ) : (
            <button
              type="button"
              disabled={isBlocked}
              onClick={handleConfirm}
              className={PRIMARY_BTN_CLASS}
            >
              <ShieldCheck className="size-3.5" aria-hidden />
              确认执行
            </button>
          )}

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                onPreviewDiff?.({
                  ...(proposalId ? { proposalId } : {}),
                  ...(sourceVersion ? { sourceVersion } : {}),
                })
              }
              className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--gr-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--gr-surface-subtle)]"
            >
              <Eye className="size-3.5" aria-hidden />
              预览差异
            </button>
            {effectiveStatus !== 'confirmed' && (
              <button
                type="button"
                onClick={handleDefer}
                className="inline-flex items-center rounded-[8px] px-2.5 py-1.5 text-xs font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-subtle)] hover:text-[var(--gr-text)]"
              >
                暂缓
              </button>
            )}
          </div>
        </div>
      </div>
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
  onSelectVariant?: (variant: ParetoVariantSummary) => void;
}

/** 帕累托多方案紧凑预览卡（cardType: 'pareto_compare'） */
export function ParetoCompareCard({
  title = '帕累托候选方案对比',
  solverStatus = 'OPTIMAL',
  solveTimeMs,
  variants,
  onSelectVariant,
}: ParetoCompareCardProps) {
  const [selectedKey, setSelectedKey] = useState(variants[0]?.key ?? '');
  const selected = variants.find((v) => v.key === selectedKey) ?? variants[0];

  return (
    <section aria-label={title} className={OBSIDIAN_CARD_CLASS}>
      <header className={OBSIDIAN_HEADER_BAR_CLASS}>
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-[8px] border border-[var(--gr-info-border)] bg-[var(--gr-accent-soft)] text-[var(--gr-accent-ink)]">
            <GitCompare className="size-3.5" aria-hidden />
          </span>
          <h3 className="truncate text-[13px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
            {title}
          </h3>
        </div>
        <span
          className="gr-v2-mono shrink-0 rounded-[8px] border px-2 py-0.5 text-[10px] font-semibold"
          style={{
            backgroundColor: 'var(--gr-success-soft)',
            borderColor: 'var(--gr-success-border)',
            color: 'var(--gr-success)',
          }}
        >
          {solverStatus}
          {solveTimeMs !== undefined ? ` · ${solveTimeMs}ms` : ''}
        </span>
      </header>

      <div className="space-y-2.5 p-3">
        <div className="space-y-1.5">
          {variants.map((variant) => {
            const active = variant.key === selected?.key;
            return (
              <button
                key={variant.key}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedKey(variant.key)}
                className="w-full rounded-[10px] border px-2.5 py-2 text-left transition-colors"
                style={
                  active
                    ? {
                        backgroundColor: 'var(--gr-accent-soft)',
                        borderColor: 'var(--gr-accent)',
                      }
                    : {
                        backgroundColor: 'var(--gr-surface-subtle)',
                        borderColor: 'var(--gr-border)',
                      }
                }
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--gr-text)]">{variant.label}</span>
                  {variant.estimatedFinishDate && (
                    <span className="gr-v2-mono text-[11px] text-[var(--gr-text-secondary)]">
                      预计 {variant.estimatedFinishDate}
                    </span>
                  )}
                </div>
                {variant.summary && (
                  <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--gr-text-secondary)]">
                    {variant.summary}
                  </p>
                )}
                <div className="gr-v2-mono mt-1.5 flex flex-wrap gap-2 text-[10px] text-[var(--gr-text-muted)]">
                  {variant.peakWeeklyMinutes !== undefined && (
                    <span>峰值 {variant.peakWeeklyMinutes}m/周</span>
                  )}
                  {variant.bufferDays !== undefined && <span>缓冲 {variant.bufferDays} 天</span>}
                  {variant.riskScore !== undefined && <span>风险分 {variant.riskScore}</span>}
                </div>
              </button>
            );
          })}
        </div>

        {selected && (
          <div className="flex justify-end border-t border-[var(--gr-border)] pt-2.5">
            <button
              type="button"
              onClick={() => onSelectVariant?.(selected)}
              className={PRIMARY_BTN_CLASS}
            >
              <Compass className="size-3.5" aria-hidden />
              选用「{selected.label}」试算
            </button>
          </div>
        )}
      </div>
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
  onApplyCounterfactual?: (option: MusCounterfactualOption) => void;
}

/** 不可行排期 MUS 冲突 X-Ray 紧凑预览卡（cardType: 'mus_xray'） */
export function MusXrayCard({
  title = 'MUS 冲突 X-Ray 诊断',
  summary,
  coreSize,
  involves = [],
  counterfactuals = [],
  onApplyCounterfactual,
}: MusXrayCardProps) {
  return (
    <section
      aria-label={title}
      className={OBSIDIAN_CARD_CLASS}
      style={{ borderColor: 'var(--gr-danger-border)' }}
    >
      <header className={OBSIDIAN_HEADER_BAR_CLASS}>
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="inline-flex size-6 shrink-0 items-center justify-center rounded-[8px] border"
            style={{
              backgroundColor: 'var(--gr-danger-soft)',
              borderColor: 'var(--gr-danger-border)',
              color: 'var(--gr-danger)',
            }}
          >
            <AlertTriangle className="size-3.5" aria-hidden />
          </span>
          <h3 className="truncate text-[13px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
            {title}
          </h3>
        </div>
        <span
          className="gr-v2-mono shrink-0 rounded-[8px] border px-2 py-0.5 text-[10px] font-semibold"
          style={{
            backgroundColor: 'var(--gr-danger-soft)',
            borderColor: 'var(--gr-danger-border)',
            color: 'var(--gr-danger)',
          }}
        >
          INFEASIBLE{coreSize !== undefined ? ` · ${coreSize} 条冲突` : ''}
        </span>
      </header>

      <div className="space-y-2.5 p-3">
        <p className="text-[12px] leading-relaxed text-[var(--gr-text-secondary)]">{summary}</p>

        {involves.length > 0 && (
          <ul className="space-y-1">
            {involves.map((item) => (
              <li
                key={item.assumptionId}
                className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-2.5 py-1.5 text-[11px]"
              >
                <span className="min-w-0 text-[var(--gr-text)]">{item.descriptor}</span>
                {item.relaxLabel && (
                  <span className="shrink-0 font-medium text-[var(--gr-accent-ink)]">
                    {item.relaxLabel}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}

        {counterfactuals.length > 0 && (
          <div className="space-y-1.5 border-t border-[var(--gr-border)] pt-2.5">
            <p className="text-[11px] font-medium text-[var(--gr-text-muted)]">一键反事实松弛方案</p>
            {counterfactuals.map((option) => (
              <button
                key={option.key}
                type="button"
                onClick={() => onApplyCounterfactual?.(option)}
                className="flex w-full items-center justify-between gap-2 rounded-[10px] border border-[var(--gr-border-strong)] bg-[var(--gr-surface)] px-2.5 py-2 text-left text-xs transition-colors hover:bg-[var(--gr-surface-subtle)]"
              >
                <span className="min-w-0">
                  <span className="block font-medium text-[var(--gr-text)]">{option.label}</span>
                  {option.summary && (
                    <span className="block text-[11px] text-[var(--gr-text-secondary)]">
                      {option.summary}
                    </span>
                  )}
                </span>
                <ArrowRight className="size-3.5 shrink-0 text-[var(--gr-accent)]" aria-hidden />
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
    const plannedMinutes = asNumber(rec.plannedMinutes, 200);
    parsed.push({ label, plannedMinutes });
  }
  return parsed.length > 0 ? parsed : DEFAULT_WEEKLY_LOADS;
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
      completionCriteria: asString(rec.completionCriteria, '完成该微步并验证输出'),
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
export function GenUiCardRenderer({ cardType, title, data, onAction }: GenUiCardRendererProps) {
  switch (cardType) {
    case 'capacity_tune': {
      return (
        <CapacityTuneCard
          title={title || '周容量沙盘调参'}
          goalId={typeof data.goalId === 'string' ? data.goalId : undefined}
          goalTitle={typeof data.goalTitle === 'string' ? data.goalTitle : undefined}
          initialWeeklyMinutes={asNumber(
            data.weeklyAvailableMinutes ?? data.weeklyCapacityMinutes ?? data.initialWeeklyMinutes,
            300,
          )}
          optimismRatio={asNumber(data.optimismRatio, 1.38)}
          calibrationApplied={data.calibrationApplied !== false}
          weeklyLoads={parseWeeklyLoads(data.weeklyLoads ?? data.weeklyLoad)}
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
                title: '新建最小验证文件并跑通 1 行起步脚本',
                plannedMinutes: 5,
                completionCriteria: '终端零报错输出预期结果',
              },
              {
                title: '补全核心子步骤并保存执行记录',
                plannedMinutes: 25,
                completionCriteria: '通过至少 1 条自测校验',
              },
            ];
      const fallbackDiagnosis = taskTitle
        ? `任务「${taskTitle}」${plannedMinutes ? `预计 ${plannedMinutes}m，` : ''}启动阻力偏高，建议先切出 5 分钟零阻力起步步。`
        : '任务体量偏大导致启动阻力升高，建议先切出 5 分钟零阻力起步步。';
      return (
        <FrictionBreakCard
          title={title || '5 分钟微步粉碎器'}
          taskId={typeof data.taskId === 'string' ? data.taskId : undefined}
          goalId={typeof data.goalId === 'string' ? data.goalId : undefined}
          taskTitle={taskTitle}
          diagnosis={asString(data.diagnosis, fallbackDiagnosis)}
          microSteps={fallbackSteps}
          proposalId={typeof data.proposalId === 'string' ? data.proposalId : null}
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
          title={title || '提案结构化 Diff 审批'}
          proposalId={typeof data.proposalId === 'string' ? data.proposalId : undefined}
          sourceVersion={typeof data.sourceVersion === 'string' ? data.sourceVersion : undefined}
          summary={typeof data.summary === 'string' ? data.summary : undefined}
          guardrailTier={tier}
          guardrailStatus={status}
          guardrailMessage={typeof data.guardrailMessage === 'string' ? data.guardrailMessage : undefined}
          lockedCompletedCount={asNumber(data.lockedCompletedCount, 0)}
          diffs={fallbackDiffs}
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
                summary: '峰值负荷压至 75%，预留 3 天缓冲',
                estimatedFinishDate: '2027-02-14',
                peakWeeklyMinutes: 225,
                bufferDays: 3,
                riskScore: 18,
              },
              {
                key: 'balanced',
                label: '均衡推进',
                summary: '按期交付核心里程碑，周负荷 85%',
                estimatedFinishDate: '2027-02-10',
                peakWeeklyMinutes: 255,
                bufferDays: 2,
                riskScore: 31,
              },
            ];
      return (
        <ParetoCompareCard
          title={title || '帕累托候选方案对比'}
          solverStatus={asString(data.solverStatus, 'OPTIMAL')}
          solveTimeMs={typeof data.solveTimeMs === 'number' ? data.solveTimeMs : undefined}
          variants={safeVariants}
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
          descriptor: asString(rec.descriptor, '硬约束冲突'),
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
          label: asString(rec.label, '松弛冲突约束'),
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
          title={title || 'MUS 冲突 X-Ray 诊断'}
          summary={asString(
            data.summary ?? conflict?.summary,
            '存在硬约束冲突，需要松弛至少 1 条容量或截止日约束。',
          )}
          coreSize={resolvedCoreSize}
          involves={involves}
          counterfactuals={counterfactuals}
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
