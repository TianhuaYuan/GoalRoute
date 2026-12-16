// Copied from vixues/LeAgent (Apache-2.0)，frontend/src/components/canvas/genUi/proComponents.tsx
// 的 `renderKpiBoard`、components/canvas/GenUiRegistry.tsx 的 `MetricCard` / `Stat` 分支，以及
// frontend/src/components/canvas/genUi/GenUiChart.tsx（props 形状：chart / categories / series /
// height / showLegend，以及从 CSS 变量取图表配色的 `useChartCss`），然后按 GoalRoute 适配。
//
// 适配点：
// - 上游图表用 recharts，GoalRoute 已装 echarts 6，这里改成 `echarts.init` + `setOption`。
// - 上游节点树（GenUiNode / Zustand store / JSON Patch）不引入，只保留三个卡片组件和它们的数据形状。
// - 配色变量从 LeAgent 的 `--color-*` 换成 GoalRoute 的 `--m3-*`；状态用文字说明，不只靠颜色。
// - 25 分钟番茄钟卡片在 LeAgent 里没有对应物，按 GoalRoute 的需要新写（计时用 setInterval）。
// - LeAgent 的「三存储记忆」（useAgentMemorySnapshot：episodic / fact / procedural）是走自家
//   `/api/...` 的 react-query 钩子，GoalRoute 没有对应接口，未复制。
import { ArrowDown, ArrowRight, ArrowUp, Pause, Play, RotateCcw, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as echarts from 'echarts';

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

/** Fallback hues when CSS vars are unavailable; readable on light + dark surfaces.（LeAgent 原文） */
const SERIES_FALLBACK = ['#0ea5e9', '#22c55e', '#7c3aed', '#f59e0b', '#f43f5e'];

/** LeAgent `useChartCss` 的 GoalRoute 版：从皮肤令牌读取图表配色，读不到就用回退值。 */
function useChartCss() {
  return useMemo(() => {
    const style = getComputedStyle(document.documentElement);
    const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
    return {
      text: read('--m3-on-surface', '#0f172a'),
      textMuted: read('--m3-on-surface-muted', '#5b5b61'),
      border: read('--m3-hairline-strong', '#cbd5e1'),
      surface: read('--m3-card', '#ffffff'),
      primary: read('--m3-primary', SERIES_FALLBACK[0]),
    };
  }, []);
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
      itemStyle: { color: index === 0 ? css.primary : SERIES_FALLBACK[index % SERIES_FALLBACK.length] },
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
