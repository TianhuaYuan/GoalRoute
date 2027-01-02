import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { clsx, type ClassValue } from 'clsx';
import dayjs from 'dayjs';
import * as echarts from 'echarts';
import type { ECharts, EChartsOption } from 'echarts';
import {
  AnimatePresence,
  LayoutGroup,
  motion,
  useMotionValue,
  useSpring,
} from 'motion/react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BookOpen,
  Calendar,
  Check,
  Clock,
  Compass,
  Cpu,
  Gauge,
  Languages,
  LineChart,
  Loader2,
  Lock,
  RotateCcw,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  Target,
  Zap,
} from 'lucide-react';
import { twMerge } from 'tailwind-merge';
import {
  GLASSBOX_DATA_MUTATED_EVENT,
  GlassboxConflictError,
  GlassboxValidationError,
  createProposalFromSimulation,
  emitGlassboxDataMutated,
  listGoals,
  simulatePareto,
  stripLegacyDemoPrefix,
} from './api';
import { ConflictMusXray } from './ConflictMusXray';
import type {
  GlassboxProposalDto,
  GoalCapsuleItem,
  MusCounterfactual,
  ParetoVariant,
  ParetoVariantKey,
  ReasoningDepth,
  SimulatedTaskDelta,
  SimulateParetoRequest,
  SimulateParetoResponse,
  WeeklyLoadItem,
} from './types';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const IS_JSDOM =
  typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);

const DEFAULT_GOAL_ID = 'goal_python_8w';
const SLIDER_DEBOUNCE_MS = 250;
const UNSCHEDULED_LANE_KEY = '__unscheduled__';

const DEFAULT_PARAMS: SimulateParetoRequest = {
  weeklyAvailableMinutes: 300,
  deadlineShiftDays: 0,
  dailyCapMinutes: 120,
  applyCognitiveCalibration: true,
  relaxedAssumptions: [],
};

const STRESS_TEST_PARAMS: Pick<
  SimulateParetoRequest,
  'weeklyAvailableMinutes' | 'deadlineShiftDays' | 'relaxedAssumptions'
> = {
  weeklyAvailableMinutes: 150,
  deadlineShiftDays: -7,
  relaxedAssumptions: [],
};

interface SliderTick {
  value: number;
  label: string;
}

const WEEKLY_TICKS: readonly SliderTick[] = [
  { value: 120, label: '2h' },
  { value: 240, label: '4h' },
  { value: 360, label: '6h' },
  { value: 480, label: '8h' },
  { value: 600, label: '10h' },
];

const DEADLINE_TICKS: readonly SliderTick[] = [
  { value: -7, label: '-7天' },
  { value: 0, label: '0天' },
  { value: 7, label: '+7天' },
  { value: 14, label: '+14天' },
];

const DAILY_CAP_TICKS: readonly SliderTick[] = [
  { value: 60, label: '1h' },
  { value: 120, label: '2h' },
  { value: 180, label: '3h' },
  { value: 240, label: '4h' },
];

export interface ChronoSimSandboxProps {
  goalId?: string;
  goals?: GoalCapsuleItem[];
  activeGoalId?: string;
  onSelectGoal?: (goalId: string) => void;
  demoMode?: boolean;
  reasoningDepth?: ReasoningDepth;
  onReasoningDepthChange?: (depth: ReasoningDepth) => void;
  xray?: boolean;
  onProposalCreated?: (proposal: GlassboxProposalDto) => void;
  onSimulationChange?: (simulation: SimulateParetoResponse | null) => void;
  className?: string;
}

function getCategoryGemMeta(category: string): {
  icon: typeof Cpu;
  colorVar: string;
  softVar: string;
} {
  const normalized = category.trim();
  if (/工程|研发|技术|代码|架构|编程/u.test(normalized)) {
    return {
      icon: Cpu,
      colorVar: 'var(--gr-emerald)',
      softVar: 'var(--gr-emerald-soft)',
    };
  }
  if (/学术|论文|研究|科研|考试|学习/u.test(normalized)) {
    return {
      icon: BookOpen,
      colorVar: 'var(--gr-ai-hover)',
      softVar: 'var(--gr-ai-soft)',
    };
  }
  if (/语言|英语|口语|面试|沟通/u.test(normalized)) {
    return {
      icon: Languages,
      colorVar: 'var(--gr-accent)',
      softVar: 'var(--gr-accent-soft)',
    };
  }
  if (/健康|运动|创意|设计|生活/u.test(normalized)) {
    return {
      icon: Compass,
      colorVar: 'var(--gr-rose)',
      softVar: 'var(--gr-rose-soft)',
    };
  }
  return {
    icon: Target,
    colorVar: 'var(--gr-cyan-hover)',
    softVar: 'var(--gr-cyan-soft)',
  };
}

interface EffortSliderProps {
  id: string;
  label: string;
  icon: typeof Clock;
  min: number;
  max: number;
  step: number;
  value: number;
  baselineValue?: number;
  ticks: readonly SliderTick[];
  formatReadout: (value: number) => string;
  onChange: (nextValue: number) => void;
}

function EffortSlider({
  id,
  label,
  icon: Icon,
  min,
  max,
  step,
  value,
  baselineValue,
  ticks,
  formatReadout,
  onChange,
}: EffortSliderProps) {
  const [isActive, setIsActive] = useState(false);

  const clampedValue = Math.min(max, Math.max(min, value));
  const span = Math.max(1, max - min);
  const pct = ((clampedValue - min) / span) * 100;
  const bubbleLeftPct = Math.min(86, Math.max(14, pct));

  const sliderStyle = useMemo<CSSProperties>(() => {
    if (baselineValue !== undefined && baselineValue > min && baselineValue < max) {
      const basePct = ((baselineValue - min) / span) * 100;
      const start = Math.min(basePct, pct);
      const end = Math.max(basePct, pct);
      return {
        ['--slider-start' as string]: `${start.toFixed(1)}%`,
        ['--slider-end' as string]: `${end.toFixed(1)}%`,
        ['--slider-pct' as string]: `${pct.toFixed(1)}%`,
      };
    }
    return {
      ['--slider-pct' as string]: `${pct.toFixed(1)}%`,
    };
  }, [baselineValue, max, min, pct, span]);

  const isBaselineRange =
    baselineValue !== undefined && baselineValue > min && baselineValue < max;
  const readout = formatReadout(clampedValue);

  return (
    <div className="flex flex-col justify-between py-1">
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={id}
          className="inline-flex items-center gap-2 text-[14px] font-medium"
          style={{ color: 'var(--gr-ink-2)' }}
        >
          <Icon
            className="h-4 w-4 shrink-0"
            style={{ color: 'var(--gr-accent)' }}
          />
          <span>{label}</span>
        </label>
        <span
          className="gr-gb-nums rounded-md px-2 py-0.5 text-[14px] font-semibold"
          style={{
            backgroundColor: 'var(--gr-accent-soft)',
            color: 'var(--gr-ink-1)',
          }}
        >
          {readout}
        </span>
      </div>

      <div className="gr-gb-slider-wrap mt-6">
        <span
          aria-hidden="true"
          data-active={isActive ? 'true' : 'false'}
          className="gr-gb-slider-bubble"
          style={{ left: `${bubbleLeftPct}%` }}
        >
          {readout}
        </span>

        <input
          id={id}
          type="range"
          aria-label={label}
          min={min}
          max={max}
          step={step}
          value={clampedValue}
          data-range-mode={isBaselineRange ? 'baseline' : 'fill'}
          className="gr-gb-slider"
          onPointerDown={() => setIsActive(true)}
          onPointerUp={() => setIsActive(false)}
          onPointerCancel={() => setIsActive(false)}
          onFocus={() => setIsActive(true)}
          onBlur={() => setIsActive(false)}
          onChange={(e) => onChange(Number(e.target.value))}
          style={sliderStyle}
        />

        <div className="gr-gb-slider-ticks">
          {ticks.map((tick) => {
            const isNear = Math.abs(clampedValue - tick.value) < step;
            return (
              <button
                key={tick.value}
                type="button"
                tabIndex={-1}
                onClick={() => onChange(tick.value)}
                className="cursor-pointer bg-transparent p-0 text-[13px] transition-colors"
                style={{
                  color: isNear ? 'var(--gr-ink-1)' : 'var(--gr-ink-3)',
                  fontWeight: isNear ? 600 : 400,
                }}
              >
                <span>{tick.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

interface AnimatedNumberProps {
  value: number;
  format?: (n: number) => string;
  className?: string;
}

function AnimatedNumber({
  value,
  format = (n) => String(Math.round(n)),
  className,
}: AnimatedNumberProps) {
  const motionVal = useMotionValue(value);
  const springVal = useSpring(motionVal, {
    stiffness: 280,
    damping: 30,
    mass: 0.65,
  });
  const [rendered, setRendered] = useState<string>(() => format(value));
  const formatRef = useRef(format);
  formatRef.current = format;

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (IS_JSDOM || prefersReduced) {
      motionVal.jump(value);
      setRendered(formatRef.current(value));
      return;
    }

    motionVal.set(value);
  }, [motionVal, value]);

  useEffect(() => {
    if (IS_JSDOM) return;
    const unsubscribe = springVal.on('change', (latest) => {
      setRendered(formatRef.current(latest));
    });
    return unsubscribe;
  }, [springVal]);

  return (
    <span className={cn('gr-gb-nums', className)}>
      {IS_JSDOM ? format(value) : rendered}
    </span>
  );
}

function getMondayWeekStart(dateStr: string | null | undefined): string | null {
  if (!dateStr) return null;
  const parsed = dayjs(dateStr);
  if (!parsed.isValid()) return null;
  const mondayOffset = (parsed.day() + 6) % 7;
  return parsed.subtract(mondayOffset, 'day').format('YYYY-MM-DD');
}

function formatShortDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '待定';
  const parsed = dayjs(dateStr);
  return parsed.isValid() ? parsed.format('MM/DD') : dateStr;
}

function getDayDelta(
  oldDate: string | null | undefined,
  newDate: string | null | undefined,
): number {
  if (!oldDate || !newDate) return 0;
  const a = dayjs(oldDate);
  const b = dayjs(newDate);
  if (!a.isValid() || !b.isValid()) return 0;
  return b.diff(a, 'day');
}

function getVariantMeta(key: ParetoVariantKey): {
  humanLabel: string;
  accentVar: string;
  softVar: string;
  borderVar: string;
  icon: typeof ShieldCheck;
} {
  switch (key) {
    case 'conservative':
      return {
        humanLabel: '稳健保底',
        accentVar: 'var(--gr-emerald-ink)',
        softVar: 'var(--gr-emerald-soft)',
        borderVar: 'var(--gr-emerald-border)',
        icon: ShieldCheck,
      };
    case 'balanced':
      return {
        humanLabel: '均衡推进',
        accentVar: 'var(--gr-accent-ink)',
        softVar: 'var(--gr-accent-soft)',
        borderVar: 'var(--gr-accent-border)',
        icon: Scale,
      };
    case 'sprint':
    case 'aggressive':
    default:
      return {
        humanLabel: '提速冲刺',
        accentVar: 'var(--gr-ai-ink)',
        softVar: 'var(--gr-ai-soft)',
        borderVar: 'var(--gr-ai-border)',
        icon: Zap,
      };
  }
}

function getLoadLevelMeta(level: WeeklyLoadItem['level']): {
  label: string;
  colorVar: string;
  softVar: string;
} {
  switch (level) {
    case 'overload':
      return {
        label: '超载',
        colorVar: 'var(--gr-rose-ink)',
        softVar: 'var(--gr-rose-soft)',
      };
    case 'warning':
      return {
        label: '偏紧',
        colorVar: 'var(--gr-accent-ink)',
        softVar: 'var(--gr-accent-soft)',
      };
    case 'ok':
    case 'safe':
    default:
      return {
        label: '充裕',
        colorVar: 'var(--gr-emerald-ink)',
        softVar: 'var(--gr-emerald-soft)',
      };
  }
}

function getTaskStatusLabel(status: SimulatedTaskDelta['status']): {
  text: string;
  colorVar: string;
  softVar: string;
} {
  switch (status) {
    case 'COMPLETED':
      return {
        text: '已完成',
        colorVar: 'var(--gr-emerald-ink)',
        softVar: 'var(--gr-emerald-soft)',
      };
    case 'IN_PROGRESS':
      return {
        text: '进行中',
        colorVar: 'var(--gr-cyan-ink)',
        softVar: 'var(--gr-cyan-soft)',
      };
    case 'BLOCKED':
      return {
        text: '受阻',
        colorVar: 'var(--gr-rose-ink)',
        softVar: 'var(--gr-rose-soft)',
      };
    case 'TODO':
    default:
      return {
        text: '待执行',
        colorVar: 'var(--gr-ink-2)',
        softVar: 'var(--bg-surface)',
      };
  }
}

function getConstraintProofTone(status: string): {
  colorVar: string;
  softVar: string;
} {
  switch (status) {
    case 'violated':
      return {
        colorVar: 'var(--gr-rose)',
        softVar: 'var(--gr-rose-soft)',
      };
    case 'relaxed':
      return {
        colorVar: 'var(--gr-accent)',
        softVar: 'var(--gr-accent-soft)',
      };
    case 'verified':
    default:
      return {
        colorVar: 'var(--gr-emerald)',
        softVar: 'var(--gr-emerald-soft)',
      };
  }
}

function getDepthLabel(depth: ReasoningDepth): string {
  switch (depth) {
    case 'fast':
      return '极速';
    case 'deep':
      return '深度推演';
    case 'balanced':
    default:
      return '均衡';
  }
}

interface ThemeChartPalette {
  text: string;
  textMuted: string;
  border: string;
  gridLine: string;
  surfaceElevated: string;
  accent: string;
  accentAreaTop: string;
  accentAreaBottom: string;
  emerald: string;
  rose: string;
  ai: string;
}

function isLightStudioTheme(el: HTMLElement | null): boolean {
  const studioEl = el?.closest('.gr-gb-studio, .gb-studio') as HTMLElement | null;
  const gbTheme = studioEl?.getAttribute('data-gb-theme');
  if (gbTheme === 'light') return true;
  if (gbTheme === 'obsidian') return false;
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    if (
      root.getAttribute('data-theme') === 'light' ||
      root.classList.contains('light')
    ) {
      return true;
    }
    if (
      root.getAttribute('data-theme') === 'dark' ||
      root.classList.contains('dark')
    ) {
      return false;
    }
  }
  return false;
}

function resolveChartPalette(el: HTMLElement | null): ThemeChartPalette {
  if (isLightStudioTheme(el)) {
    return {
      text: '#181716',
      textMuted: '#4B4843',
      border: 'rgba(24, 23, 22, 0.14)',
      gridLine: 'rgba(24, 23, 22, 0.08)',
      surfaceElevated: '#FFFFFF',
      accent: '#A83D1B',
      accentAreaTop: 'rgba(168, 61, 27, 0.22)',
      accentAreaBottom: 'rgba(168, 61, 27, 0.02)',
      emerald: '#046C4E',
      rose: '#BE123C',
      ai: '#4338CA',
    };
  }
  return {
    text: '#F4F6FA',
    textMuted: '#B8C0D0',
    border: 'rgba(226, 232, 240, 0.16)',
    gridLine: 'rgba(226, 232, 240, 0.09)',
    surfaceElevated: '#1C2130',
    accent: '#F5A623',
    accentAreaTop: 'rgba(245, 166, 35, 0.28)',
    accentAreaBottom: 'rgba(245, 166, 35, 0.02)',
    emerald: '#34D399',
    rose: '#FB7185',
    ai: '#818CF8',
  };
}

function useThemeWatchRevision(containerRef: React.RefObject<HTMLDivElement | null>): number {
  const [themeRevision, setThemeRevision] = useState(0);

  useEffect(() => {
    if (IS_JSDOM || typeof MutationObserver === 'undefined') return;
    const studioEl = containerRef.current?.closest('.gr-gb-studio, .gb-studio');
    const observer = new MutationObserver(() => {
      setThemeRevision((n) => n + 1);
    });
    if (studioEl) {
      observer.observe(studioEl, {
        attributes: true,
        attributeFilter: ['data-gb-theme', 'class'],
      });
    }
    if (typeof document !== 'undefined' && document.documentElement) {
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class', 'data-theme'],
      });
    }
    return () => observer.disconnect();
  }, [containerRef]);

  return themeRevision;
}

interface WeeklyLoadWaveformChartProps {
  weeklyLoad: WeeklyLoadItem[];
  weeklyCapacityMinutes: number;
}

function WeeklyLoadWaveformChart({
  weeklyLoad,
  weeklyCapacityMinutes,
}: WeeklyLoadWaveformChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<ECharts | null>(null);
  const themeRevision = useThemeWatchRevision(containerRef);

  useEffect(() => {
    if (IS_JSDOM) return;
    const el = containerRef.current;
    if (!el || weeklyLoad.length === 0) return;

    try {
      let chart = chartRef.current;
      if (!chart) {
        chart = echarts.init(el);
        chartRef.current = chart;
      }

      const palette = resolveChartPalette(el);
      const xLabels = weeklyLoad.map(
        (w, idx) => `第${idx + 1}周 (${formatShortDate(w.weekStart)})`,
      );
      const cap = Math.max(
        60,
        weeklyCapacityMinutes || weeklyLoad[0]?.capacityMinutes || 300,
      );
      const maxVal = Math.max(
        cap * 1.25,
        ...weeklyLoad.map((w) => w.plannedMinutes * 1.15),
      );
      const yMax = Math.ceil(maxVal / 60) * 60;
      const hasOverload = weeklyLoad.some((w) => w.level === 'overload');

      const seriesPoints = weeklyLoad.map((w) => ({
        value: w.plannedMinutes,
        ratioPct: Math.round(w.ratio * 100),
        capacity: w.capacityMinutes,
        level: w.level,
        itemStyle: {
          color:
            w.level === 'overload'
              ? palette.rose
              : w.level === 'warning'
                ? palette.accent
                : palette.emerald,
          borderColor: palette.surfaceElevated,
          borderWidth: 2,
        },
      }));

      const option: EChartsOption = {
        animationDuration: 360,
        animationEasing: 'cubicOut',
        backgroundColor: 'transparent',
        grid: {
          top: 42,
          right: 36,
          bottom: 36,
          left: 64,
        },
        tooltip: {
          trigger: 'axis',
          backgroundColor: palette.surfaceElevated,
          borderColor: palette.border,
          borderWidth: 1,
          padding: [10, 14],
          textStyle: {
            color: palette.text,
            fontSize: 13,
          },
          formatter: (params: unknown) => {
            const list = Array.isArray(params) ? params : [params];
            const first = list[0] as {
              axisValueLabel?: string;
              data?: {
                value?: number;
                ratioPct?: number;
                capacity?: number;
              };
            };
            const d = first?.data;
            if (!d) return '';
            return [
              `<div style="font-weight:600;margin-bottom:4px;font-size:14px;">${first.axisValueLabel ?? ''}</div>`,
              `<div style="font-size:13px;line-height:1.65;">`,
              `计划投入：<b>${d.value ?? 0} 分钟</b><br/>`,
              `每周上限：<b>${d.capacity ?? cap} 分钟</b><br/>`,
              `负荷占比：<b>${d.ratioPct ?? 0}%</b>`,
              `</div>`,
            ].join('');
          },
        },
        xAxis: {
          type: 'category',
          boundaryGap: true,
          data: xLabels,
          axisLine: { lineStyle: { color: palette.border } },
          axisTick: { show: false },
          axisLabel: {
            color: palette.textMuted,
            fontSize: 13,
            margin: 12,
          },
        },
        yAxis: {
          type: 'value',
          name: '分钟/周',
          min: 0,
          max: yMax,
          nameTextStyle: {
            color: palette.textMuted,
            fontSize: 13,
            padding: [0, 0, 6, 8],
          },
          axisLine: { show: false },
          splitLine: {
            lineStyle: { color: palette.gridLine, type: 'dashed' },
          },
          axisLabel: {
            color: palette.textMuted,
            fontSize: 13,
            formatter: '{value}m',
          },
        },
        series: [
          {
            name: '每周投入负荷',
            type: 'line',
            smooth: 0.42,
            symbol: 'circle',
            symbolSize: 10,
            data: seriesPoints,
            lineStyle: {
              width: 3,
              color: hasOverload ? palette.rose : palette.accent,
            },
            areaStyle: {
              color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: palette.accentAreaTop },
                { offset: 1, color: palette.accentAreaBottom },
              ]),
            },
            markLine: {
              silent: true,
              symbol: ['none', 'none'],
              lineStyle: {
                color: hasOverload ? palette.rose : palette.emerald,
                width: 1.5,
                type: 'dashed',
              },
              label: {
                show: true,
                position: 'insideEndTop',
                formatter: `每周安全上限 ${cap} 分钟`,
                color: hasOverload ? palette.rose : palette.emerald,
                fontSize: 13,
                fontWeight: 500,
              },
              data: [{ yAxis: cap }],
            },
          },
        ],
      };

      chart.setOption(option, true);
    } catch {
      // Skip ECharts rendering gracefully in restricted canvas environments
    }
  }, [weeklyLoad, weeklyCapacityMinutes, themeRevision]);

  useEffect(() => {
    if (IS_JSDOM) return;
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      window.requestAnimationFrame(() => {
        try {
          chartRef.current?.resize();
        } catch {
          // ignore resize errors
        }
      });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      try {
        chartRef.current?.dispose();
      } catch {
        // ignore disposal errors
      }
      chartRef.current = null;
    };
  }, []);

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label="每周负荷波形曲线图"
      data-testid="weekly-load-waveform"
      className="h-[248px] min-h-[248px] w-full"
    />
  );
}

interface ParetoPointDatum {
  name: string;
  value: [number, number, number];
  variantKey: ParetoVariantKey;
  estimatedFinishDate: string;
  peakWeeklyMinutes: number;
  bufferDays: number;
  riskScore: number;
  changedTaskCount: number;
  itemStyle: {
    color: string;
    borderColor: string;
    borderWidth: number;
  };
}

interface ParetoFrontierChartProps {
  variants: ParetoVariant[];
  selectedVariantKey: ParetoVariantKey;
  hoveredVariantKey: ParetoVariantKey | null;
  onSelectVariant: (key: ParetoVariantKey) => void;
  onHoverVariant: (key: ParetoVariantKey | null) => void;
}

function ParetoFrontierChart({
  variants,
  selectedVariantKey,
  hoveredVariantKey,
  onSelectVariant,
  onHoverVariant,
}: ParetoFrontierChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<ECharts | null>(null);
  const themeRevision = useThemeWatchRevision(containerRef);

  const onSelectRef = useRef(onSelectVariant);
  onSelectRef.current = onSelectVariant;
  const onHoverRef = useRef(onHoverVariant);
  onHoverRef.current = onHoverVariant;

  const sortedVariants = useMemo(() => {
    return [...variants].sort((a, b) => {
      const tA = dayjs(a.estimatedFinishDate).valueOf();
      const tB = dayjs(b.estimatedFinishDate).valueOf();
      if (!Number.isNaN(tA) && !Number.isNaN(tB) && tA !== tB) {
        return tA - tB;
      }
      return a.bufferDays - b.bufferDays;
    });
  }, [variants]);

  useEffect(() => {
    if (IS_JSDOM) return;
    const el = containerRef.current;
    if (!el || sortedVariants.length === 0) return;

    try {
      let chart = chartRef.current;
      if (!chart) {
        chart = echarts.init(el);
        chartRef.current = chart;

        chart.on('click', (event: { data?: unknown }) => {
          const datum = event.data as Partial<ParetoPointDatum> | undefined;
          if (datum?.variantKey) {
            onSelectRef.current(datum.variantKey);
          }
        });
        chart.on('mouseover', (event: { data?: unknown }) => {
          const datum = event.data as Partial<ParetoPointDatum> | undefined;
          if (datum?.variantKey) {
            onHoverRef.current(datum.variantKey);
          }
        });
        chart.on('mouseout', () => {
          onHoverRef.current(null);
        });
      }

      const palette = resolveChartPalette(el);
      const baseTs = dayjs(sortedVariants[0].estimatedFinishDate).startOf('day');

      const points: ParetoPointDatum[] = sortedVariants.map((variant, idx) => {
        const currentTs = dayjs(variant.estimatedFinishDate).startOf('day');
        const relativeDays =
          baseTs.isValid() && currentTs.isValid()
            ? currentTs.diff(baseTs, 'day')
            : idx * 3;
        const isActive =
          variant.key === (hoveredVariantKey ?? selectedVariantKey);
        const color =
          variant.key === 'conservative'
            ? palette.emerald
            : variant.key === 'balanced'
              ? palette.accent
              : palette.ai;
        const displayName =
          variant.label?.trim() || getVariantMeta(variant.key).humanLabel;

        return {
          name: displayName,
          value: [relativeDays, variant.peakWeeklyMinutes, variant.riskScore],
          variantKey: variant.key,
          estimatedFinishDate: variant.estimatedFinishDate,
          peakWeeklyMinutes: variant.peakWeeklyMinutes,
          bufferDays: variant.bufferDays,
          riskScore: variant.riskScore,
          changedTaskCount: variant.changedTaskCount,
          itemStyle: {
            color,
            borderColor: isActive ? palette.text : palette.surfaceElevated,
            borderWidth: isActive ? 3 : 2,
          },
        };
      });

      const lineCoords = points.map((p) => [p.value[0], p.value[1]]);
      const maxX = Math.max(...points.map((p) => p.value[0]), 6);
      const minY = Math.max(
        0,
        Math.floor((Math.min(...points.map((p) => p.value[1])) - 45) / 30) * 30,
      );
      const maxY =
        Math.ceil((Math.max(...points.map((p) => p.value[1])) + 50) / 30) * 30;

      const option: EChartsOption = {
        animationDuration: 320,
        animationEasing: 'cubicOut',
        backgroundColor: 'transparent',
        grid: {
          top: 38,
          right: 28,
          bottom: 44,
          left: 62,
        },
        tooltip: {
          trigger: 'item',
          backgroundColor: palette.surfaceElevated,
          borderColor: palette.border,
          borderWidth: 1,
          padding: [10, 14],
          textStyle: {
            color: palette.text,
            fontSize: 13,
          },
          formatter: (params: unknown) => {
            const p = params as { data?: Partial<ParetoPointDatum> };
            const d = p.data;
            if (!d?.name) return '';
            return [
              `<div style="font-weight:600;margin-bottom:4px;font-size:14px;">${d.name}</div>`,
              `<div style="font-size:13px;line-height:1.65;">`,
              `预计完工：<b>${d.estimatedFinishDate}</b><br/>`,
              `周峰值时长：<b>${d.peakWeeklyMinutes} 分钟</b><br/>`,
              `缓冲余量：<b>${d.bufferDays} 天</b>`,
              `</div>`,
            ].join('');
          },
        },
        xAxis: {
          type: 'value',
          name: '预计完工日',
          nameLocation: 'middle',
          nameGap: 28,
          min: -1,
          max: maxX + 2,
          nameTextStyle: {
            color: palette.textMuted,
            fontSize: 13,
          },
          axisLine: { lineStyle: { color: palette.border } },
          splitLine: {
            lineStyle: { color: palette.gridLine, type: 'dashed' },
          },
          splitNumber: 4,
          axisLabel: {
            color: palette.textMuted,
            fontSize: 13,
            hideOverlap: true,
            margin: 10,
            formatter: (val: number) => {
              if (!baseTs.isValid() || val < 0) return '';
              return baseTs.add(Math.round(val), 'day').format('MM/DD');
            },
          },
        },
        yAxis: {
          type: 'value',
          name: '周峰值(分)',
          min: minY,
          max: maxY,
          nameTextStyle: {
            color: palette.textMuted,
            fontSize: 13,
            padding: [0, 0, 6, 8],
          },
          axisLine: { show: false },
          splitLine: {
            lineStyle: { color: palette.gridLine, type: 'dashed' },
          },
          axisLabel: {
            color: palette.textMuted,
            fontSize: 13,
            formatter: '{value}m',
          },
        },
        series: [
          {
            name: '方案权衡线',
            type: 'line',
            smooth: 0.42,
            showSymbol: false,
            silent: true,
            data: lineCoords,
            lineStyle: {
              width: 2.5,
              color: palette.accent,
              type: 'solid',
              opacity: 0.8,
            },
            areaStyle: {
              color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: palette.accentAreaTop },
                { offset: 1, color: palette.accentAreaBottom },
              ]),
            },
          },
          {
            name: '候选方案',
            type: 'scatter',
            data: points,
            symbolSize: (val: number[]) => {
              const risk = val[2] ?? 30;
              return Math.max(16, Math.min(28, 15 + risk * 0.16));
            },
            label: {
              show: true,
              position: 'top',
              distance: 10,
              color: palette.text,
              fontSize: 13,
              fontWeight: 600,
              formatter: (params: unknown) => {
                const p = params as { data?: Partial<ParetoPointDatum> };
                return p.data?.name ?? '';
              },
            },
            emphasis: {
              scale: 1.15,
            },
          },
        ],
      };

      chart.setOption(option, true);
    } catch {
      // Skip ECharts rendering gracefully in restricted canvas environments
    }
  }, [sortedVariants, selectedVariantKey, hoveredVariantKey, themeRevision]);

  useEffect(() => {
    if (IS_JSDOM) return;
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      window.requestAnimationFrame(() => {
        try {
          chartRef.current?.resize();
        } catch {
          // ignore resize errors
        }
      });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      try {
        chartRef.current?.dispose();
      } catch {
        // ignore disposal errors
      }
      chartRef.current = null;
    };
  }, []);

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label="候选方案权衡曲线图"
      data-testid="pareto-frontier-chart"
      className="h-[248px] min-h-[248px] w-full"
    />
  );
}

interface LaneColumn {
  weekStart: string;
  label: string;
  capacityMinutes: number;
  plannedMinutes: number;
  ratio: number;
  level: WeeklyLoadItem['level'];
}

export function ChronoSimSandbox({
  goalId = DEFAULT_GOAL_ID,
  goals,
  activeGoalId,
  onSelectGoal,
  demoMode = true,
  reasoningDepth,
  onReasoningDepthChange,
  xray = false,
  onProposalCreated,
  onSimulationChange,
  className,
}: ChronoSimSandboxProps) {
  const weeklySliderId = useId();
  const ddlSliderId = useId();
  const dailyCapSliderId = useId();

  const [internalDepth, setInternalDepth] =
    useState<ReasoningDepth>('balanced');
  const effectiveDepth: ReasoningDepth = reasoningDepth ?? internalDepth;

  const [internalGoals, setInternalGoals] = useState<GoalCapsuleItem[]>([]);
  const [internalGoalId, setInternalGoalId] = useState<string>(
    activeGoalId ?? goalId,
  );

  useEffect(() => {
    if (activeGoalId) {
      setInternalGoalId(activeGoalId);
    } else if (goalId) {
      setInternalGoalId(goalId);
    }
  }, [activeGoalId, goalId]);

  useEffect(() => {
    if (goals !== undefined) return;
    const controller = new AbortController();
    void listGoals({ demoMode, signal: controller.signal })
      .then((list) => {
        if (!controller.signal.aborted) {
          setInternalGoals(list);
        }
      })
      .catch(() => {
        // Graceful ignore on standalone load failure
      });
    return () => controller.abort();
  }, [goals, demoMode]);

  const resolvedGoals = goals !== undefined ? goals : internalGoals;
  const effectiveGoalId = activeGoalId ?? internalGoalId ?? DEFAULT_GOAL_ID;

  const [params, setParams] = useState<SimulateParetoRequest>(DEFAULT_PARAMS);
  const [simulation, setSimulation] = useState<SimulateParetoResponse | null>(
    null,
  );
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedVariantKey, setSelectedVariantKey] =
    useState<ParetoVariantKey>('balanced');
  const [hoveredVariantKey, setHoveredVariantKey] =
    useState<ParetoVariantKey | null>(null);
  const [chartView, setChartView] = useState<'waveform' | 'pareto'>('waveform');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [createdProposal, setCreatedProposal] =
    useState<GlassboxProposalDto | null>(null);
  const [submitError, setSubmitError] = useState<{
    message: string;
    kind: 'validation' | 'conflict' | 'error';
  } | null>(null);
  const [justRecoveredFromMus, setJustRecoveredFromMus] =
    useState<boolean>(false);
  const [knownTaskTitles, setKnownTaskTitles] = useState<Record<string, string>>(
    {},
  );

  const abortControllerRef = useRef<AbortController | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wasInfeasibleRef = useRef<boolean>(false);
  const paramsRef = useRef<SimulateParetoRequest>(params);
  paramsRef.current = params;

  const onSimulationChangeRef = useRef(onSimulationChange);
  onSimulationChangeRef.current = onSimulationChange;

  const runSimulation = useCallback(
    async (requestBody: SimulateParetoRequest) => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;
      setIsLoading(true);
      setError(null);

      try {
        const res = await simulatePareto(
          effectiveGoalId,
          { ...requestBody, reasoningDepth: effectiveDepth },
          {
            demoMode,
            signal: controller.signal,
          },
        );
        if (controller.signal.aborted) return;

        const recovered =
          wasInfeasibleRef.current && res.solverStatus !== 'INFEASIBLE';
        wasInfeasibleRef.current = res.solverStatus === 'INFEASIBLE';
        setJustRecoveredFromMus(recovered);

        setSimulation(res);
        if (res.variants.length > 0) {
          setKnownTaskTitles((prev) => {
            let changed = false;
            const next = { ...prev };
            for (const variant of res.variants) {
              for (const task of variant.tasks) {
                if (task.taskId && task.title && next[task.taskId] !== task.title) {
                  next[task.taskId] = task.title;
                  changed = true;
                }
              }
            }
            return changed ? next : prev;
          });
        }
        setSelectedVariantKey((prev) => {
          if (res.variants.some((v) => v.key === prev)) return prev;
          if (res.variants.some((v) => v.key === 'balanced')) return 'balanced';
          return res.variants[0]?.key ?? prev;
        });
        onSimulationChangeRef.current?.(res);
      } catch (err) {
        if (controller.signal.aborted) return;
        const message =
          err instanceof Error ? err.message : '排期试算失败，请稍后重试';
        setError(message);
        onSimulationChangeRef.current?.(null);
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    },
    [effectiveGoalId, demoMode, effectiveDepth],
  );

  const scheduleSolve = useCallback(
    (nextParams: SimulateParetoRequest, immediate: boolean) => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (immediate) {
        void runSimulation(nextParams);
      } else {
        debounceTimerRef.current = setTimeout(() => {
          debounceTimerRef.current = null;
          void runSimulation(nextParams);
        }, SLIDER_DEBOUNCE_MS);
      }
    },
    [runSimulation],
  );

  useEffect(() => {
    void runSimulation(paramsRef.current);
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [runSimulation]);

  // Listen to global data mutation bus so confirmations in other tabs refresh sandbox smoothly
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleMutated = (evt: Event) => {
      const detail = (evt as CustomEvent<{ goalId?: string; reason?: string }>)
        .detail;
      if (detail?.reason === 'proposal_created_from_sim') return;
      if (!detail?.goalId || detail.goalId === effectiveGoalId) {
        void runSimulation(paramsRef.current);
      }
    };
    window.addEventListener(GLASSBOX_DATA_MUTATED_EVENT, handleMutated);
    return () => {
      window.removeEventListener(GLASSBOX_DATA_MUTATED_EVENT, handleMutated);
    };
  }, [effectiveGoalId, runSimulation]);

  const updateParams = useCallback(
    (
      updater: (prev: SimulateParetoRequest) => SimulateParetoRequest,
      immediate: boolean,
    ) => {
      setCreatedProposal(null);
      setSubmitError(null);
      setParams((prev) => {
        const next = updater(prev);
        scheduleSolve(next, immediate);
        return next;
      });
    },
    [scheduleSolve],
  );

  const handleCapsuleClick = useCallback(
    (nextGoal: GoalCapsuleItem) => {
      setCreatedProposal(null);
      setSubmitError(null);
      setJustRecoveredFromMus(false);
      setHoveredVariantKey(null);
      if (
        typeof nextGoal.weeklyAvailableMinutes === 'number' &&
        nextGoal.weeklyAvailableMinutes >= 120 &&
        nextGoal.weeklyAvailableMinutes <= 600
      ) {
        setParams((prev) => ({
          ...prev,
          weeklyAvailableMinutes: nextGoal.weeklyAvailableMinutes!,
          relaxedAssumptions: [],
        }));
      }
      if (onSelectGoal) {
        onSelectGoal(nextGoal.goalId);
      } else {
        setInternalGoalId(nextGoal.goalId);
      }
    },
    [onSelectGoal],
  );

  const handleTriggerStressTest = useCallback(() => {
    setHoveredVariantKey(null);
    updateParams(
      (prev) => ({
        ...prev,
        ...STRESS_TEST_PARAMS,
      }),
      true,
    );
  }, [updateParams]);

  const handleResetBaseline = useCallback(() => {
    setJustRecoveredFromMus(false);
    setHoveredVariantKey(null);
    updateParams(() => ({ ...DEFAULT_PARAMS }), true);
  }, [updateParams]);

  const handleToggleRelax = useCallback(
    (assumptionId: string) => {
      updateParams((prev) => {
        const exists = prev.relaxedAssumptions.includes(assumptionId);
        const relaxedAssumptions = exists
          ? prev.relaxedAssumptions.filter((id) => id !== assumptionId)
          : [...prev.relaxedAssumptions, assumptionId];
        return { ...prev, relaxedAssumptions };
      }, true);
    },
    [updateParams],
  );

  const handleApplyCounterfactual = useCallback(
    (counterfactual: MusCounterfactual) => {
      updateParams((prev) => {
        const merged = Array.from(
          new Set([
            ...prev.relaxedAssumptions,
            ...counterfactual.relaxedAssumptions,
          ]),
        );
        return {
          ...prev,
          relaxedAssumptions: merged,
          deadlineShiftDays:
            counterfactual.relaxedAssumptions.length === 0
              ? Math.min(14, prev.deadlineShiftDays + 3)
              : prev.deadlineShiftDays,
        };
      }, true);
    },
    [updateParams],
  );

  const handleResetRelaxations = useCallback(() => {
    updateParams((prev) => ({ ...prev, relaxedAssumptions: [] }), true);
  }, [updateParams]);

  const handleSelectDepth = useCallback(
    (nextDepth: ReasoningDepth) => {
      if (onReasoningDepthChange) {
        onReasoningDepthChange(nextDepth);
      } else {
        setInternalDepth(nextDepth);
      }
    },
    [onReasoningDepthChange],
  );

  const activeVariant = useMemo<ParetoVariant | null>(() => {
    if (!simulation || simulation.variants.length === 0) return null;
    return (
      simulation.variants.find((v) => v.key === selectedVariantKey) ??
      simulation.variants[0] ??
      null
    );
  }, [simulation, selectedVariantKey]);

  const previewVariant = useMemo<ParetoVariant | null>(() => {
    if (!simulation || simulation.variants.length === 0) return null;
    if (hoveredVariantKey) {
      const hovered = simulation.variants.find(
        (v) => v.key === hoveredVariantKey,
      );
      if (hovered) return hovered;
    }
    return activeVariant;
  }, [simulation, hoveredVariantKey, activeVariant]);

  const activeTaskDueMap = useMemo(() => {
    const map = new Map<string, string | null>();
    if (!activeVariant) return map;
    for (const t of activeVariant.tasks) {
      map.set(t.taskId, t.newDueDate);
    }
    return map;
  }, [activeVariant]);

  const activeWeeklyLoad = useMemo<WeeklyLoadItem[]>(() => {
    if (!simulation) return [];
    const baseCap =
      simulation.weeklyCapacityMinutes || params.weeklyAvailableMinutes || 300;

    if (!previewVariant || previewVariant.tasks.length === 0) {
      return simulation.weeklyLoad;
    }

    const weekSet = new Set<string>();
    const capByWeek = new Map<string, number>();
    for (const w of simulation.weeklyLoad) {
      const wk = getMondayWeekStart(w.weekStart);
      if (wk) {
        weekSet.add(wk);
        capByWeek.set(wk, w.capacityMinutes || baseCap);
      }
    }
    for (const t of previewVariant.tasks) {
      if (t.status === 'COMPLETED') continue;
      const wk = getMondayWeekStart(t.newDueDate);
      if (wk) weekSet.add(wk);
    }

    const sortedWeeks = Array.from(weekSet).sort();
    return sortedWeeks.map((weekStart) => {
      const plannedMinutes = previewVariant.tasks
        .filter(
          (t) =>
            t.status !== 'COMPLETED' &&
            getMondayWeekStart(t.newDueDate) === weekStart,
        )
        .reduce((acc, t) => acc + t.newMinutes, 0);
      const capacityMinutes = capByWeek.get(weekStart) ?? baseCap;
      const ratio =
        capacityMinutes > 0
          ? Number((plannedMinutes / capacityMinutes).toFixed(2))
          : 0;
      const level: WeeklyLoadItem['level'] =
        ratio > 1 ? 'overload' : ratio >= 0.75 ? 'warning' : 'safe';
      return {
        weekStart,
        plannedMinutes,
        capacityMinutes,
        ratio,
        level,
      };
    });
  }, [simulation, previewVariant, params.weeklyAvailableMinutes]);

  const laneColumns = useMemo<LaneColumn[]>(() => {
    if (!simulation || !previewVariant || previewVariant.tasks.length === 0) {
      return [];
    }
    const cap =
      simulation.weeklyCapacityMinutes || params.weeklyAvailableMinutes;
    const hasUnscheduled = previewVariant.tasks.some(
      (t) => getMondayWeekStart(t.newDueDate) === null,
    );

    const columns: LaneColumn[] = activeWeeklyLoad.map((week, idx) => ({
      weekStart: week.weekStart,
      label: `第 ${idx + 1} 周 · ${formatShortDate(week.weekStart)}`,
      capacityMinutes: week.capacityMinutes,
      plannedMinutes: week.plannedMinutes,
      ratio: week.ratio,
      level: week.level,
    }));

    if (hasUnscheduled) {
      const unscheduledMinutes = previewVariant.tasks
        .filter(
          (t) =>
            t.status !== 'COMPLETED' &&
            getMondayWeekStart(t.newDueDate) === null,
        )
        .reduce((acc, t) => acc + t.newMinutes, 0);
      columns.push({
        weekStart: UNSCHEDULED_LANE_KEY,
        label: '待排期 · 未设日期',
        capacityMinutes: cap,
        plannedMinutes: unscheduledMinutes,
        ratio: cap > 0 ? unscheduledMinutes / cap : 0,
        level: 'safe',
      });
    }

    return columns;
  }, [simulation, previewVariant, params.weeklyAvailableMinutes, activeWeeklyLoad]);

  const handleLockAndCreateProposal = useCallback(async () => {
    if (
      !simulation ||
      !activeVariant ||
      simulation.solverStatus === 'INFEASIBLE' ||
      isSubmitting
    ) {
      return;
    }
    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const activeLabel =
        activeVariant.label?.trim() || getVariantMeta(activeVariant.key).humanLabel;
      const proposal = await createProposalFromSimulation(
        effectiveGoalId,
        {
          sourceVersion: simulation.sourceVersion,
          variantKey: activeVariant.key,
          summary: `${activeLabel}：${activeVariant.summary}`,
          tasks: activeVariant.tasks,
        },
        { demoMode },
      );
      setCreatedProposal(proposal);
      emitGlassboxDataMutated({
        goalId: effectiveGoalId,
        proposalId: proposal.proposalId,
        reason: 'proposal_created_from_sim',
      });
      onProposalCreated?.(proposal);
    } catch (err) {
      if (err instanceof GlassboxValidationError) {
        const isNoEffectiveChange =
          err.code === 'NO_EFFECTIVE_CHANGE' ||
          err.violations.some((v) => v.code === 'NO_EFFECTIVE_CHANGE');
        setSubmitError({
          kind: 'validation',
          message: isNoEffectiveChange
            ? '该方案与当前正式计划无实质差异，请切换其他方案或微调参数后再锁定。'
            : err.violations[0]?.message
              ? `方案校验未通过：${err.violations[0].message}`
              : err.message,
        });
      } else if (err instanceof GlassboxConflictError) {
        setSubmitError({
          kind: 'conflict',
          message: '目标计划版本已更新，请先重新试算后再锁定方案。',
        });
      } else {
        setSubmitError({
          kind: 'error',
          message:
            err instanceof Error ? err.message : '生成安全确认单失败，请重试',
        });
      }
    } finally {
      setIsSubmitting(false);
    }
  }, [
    simulation,
    activeVariant,
    isSubmitting,
    effectiveGoalId,
    demoMode,
    onProposalCreated,
  ]);

  const solverStatus = simulation?.solverStatus ?? 'OPTIMAL';
  const statusMeta = useMemo(() => {
    switch (solverStatus) {
      case 'INFEASIBLE':
        return {
          humanLabel: '当前条件存在排期冲突',
          colorVar: 'var(--gr-rose)',
        };
      case 'FEASIBLE':
        return {
          humanLabel: '已找到可执行排期方案',
          colorVar: 'var(--gr-cyan)',
        };
      case 'OPTIMAL':
      default:
        return {
          humanLabel: '排期已达均衡可执行',
          colorVar: 'var(--gr-emerald)',
        };
    }
  }, [solverStatus]);

  const optimismRatio = simulation?.optimismRatio ?? 1.38;
  const isInfeasible =
    simulation?.solverStatus === 'INFEASIBLE' && simulation.conflict !== null;
  const isPreviewHoveringOther =
    hoveredVariantKey !== null &&
    hoveredVariantKey !== selectedVariantKey &&
    previewVariant !== null &&
    activeVariant !== null;

  const activeVariantDisplayLabel = activeVariant
    ? activeVariant.label?.trim() || getVariantMeta(activeVariant.key).humanLabel
    : '';
  const previewVariantDisplayLabel = previewVariant
    ? previewVariant.label?.trim() ||
      getVariantMeta(previewVariant.key).humanLabel
    : '';

  const proofCount = simulation?.verificationTrace?.constraintProofs.length ?? 0;

  return (
    <div
      data-testid="chrono-sim-sandbox"
      className={cn('flex flex-col gap-6', className)}
    >
      {/* 0. COMPACT 1-LINE MULTI-GOAL CAPSULE STRIP (<= 52px HEIGHT) */}
      {resolvedGoals.length > 0 && (
        <nav
          aria-label="多目标快速切换"
          data-testid="goal-capsule-strip"
          className="gr-gb-capsule-strip"
        >
          {resolvedGoals.map((goal) => {
            const isSelected = goal.goalId === effectiveGoalId;
            const gem = getCategoryGemMeta(goal.category);
            const GemIcon = gem.icon;
            const cleanTitle = stripLegacyDemoPrefix(goal.title);
            return (
              <button
                key={goal.goalId}
                type="button"
                aria-pressed={isSelected}
                data-active={isSelected ? 'true' : 'false'}
                data-testid={`goal-capsule-${goal.goalId}`}
                onClick={() => handleCapsuleClick(goal)}
                className="gr-gb-capsule-chip"
              >
                <span
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
                  style={{
                    backgroundColor: gem.softVar,
                    color: gem.colorVar,
                  }}
                >
                  <GemIcon className="h-3.5 w-3.5" />
                </span>
                <span
                  className="text-[13px] font-medium"
                  style={{ color: isSelected ? gem.colorVar : 'var(--gr-ink-3)' }}
                >
                  {goal.category}
                </span>
                <span
                  className="text-[14px] font-medium"
                  style={{ color: 'var(--gr-ink-1)' }}
                >
                  {cleanTitle}
                </span>
              </button>
            );
          })}
        </nav>
      )}

      {/* 1. UNIFIED PARAMETER CONTROLS DECK (Signature Warm Amber / Terracotta Sliders) */}
      <section aria-label="排期推演参数调节" className="gr-gb-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <SlidersHorizontal
              className="h-5 w-5 shrink-0"
              style={{ color: 'var(--gr-accent)' }}
            />
            <h3
              className="text-[20px] font-semibold tracking-tight"
              style={{ color: 'var(--gr-ink-1)' }}
            >
              排期推演沙盘
            </h3>
            <span
              data-testid="solver-status-badge"
              className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[13px] font-medium"
              style={{
                borderColor: 'var(--gr-border-strong)',
                backgroundColor: 'var(--bg-elevated)',
                color: 'var(--gr-ink-1)',
              }}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: statusMeta.colorVar }}
              />
              <span>{statusMeta.humanLabel}</span>
            </span>

            {isLoading && (
              <span
                className="inline-flex items-center gap-1.5 text-[13px]"
                style={{ color: 'var(--gr-ink-2)' }}
              >
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>试算中…</span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Sleek Translucent Engineering Blueprint Badges (ONLY in Shift+X X-Ray Mode) */}
            {xray && simulation && (
              <div
                data-testid="chronosim-xray-corner-badges"
                className="flex flex-wrap items-center gap-2"
              >
                <span className="gr-gb-xray-badge">
                  求解耗时{' '}
                  <AnimatedNumber
                    value={simulation.solveTimeMs}
                    format={(n) => `${Math.max(1, Math.round(n))}ms`}
                  />
                </span>
                <span className="gr-gb-xray-badge">
                  约束证明 {proofCount} 项
                </span>
                <span className="gr-gb-xray-badge">
                  优化间隙 {(simulation.optimalityGap * 100).toFixed(1)}%
                </span>
              </div>
            )}

            {onReasoningDepthChange && (
              <div
                role="group"
                aria-label="沙盘推演深度"
                className="inline-flex items-center rounded-lg border p-1"
                style={{
                  borderColor: 'var(--gr-border-strong)',
                  backgroundColor: 'var(--bg-elevated)',
                }}
              >
                {(['fast', 'balanced', 'deep'] as const).map((depth) => {
                  const active = effectiveDepth === depth;
                  return (
                    <button
                      key={depth}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleSelectDepth(depth)}
                      className="cursor-pointer rounded-md px-3 py-1 text-[13px] font-medium transition-colors"
                      style={{
                        backgroundColor: active
                          ? 'var(--bg-surface)'
                          : 'transparent',
                        color: active
                          ? 'var(--gr-ink-1)'
                          : 'var(--gr-ink-2)',
                      }}
                    >
                      {getDepthLabel(depth)}
                    </button>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              onClick={handleTriggerStressTest}
              className="gr-gb-btn-ghost px-3.5 py-2 text-[13.5px]"
            >
              <AlertTriangle className="h-4 w-4" />
              <span>模拟超载冲突</span>
            </button>

            <button
              type="button"
              onClick={handleResetBaseline}
              className="gr-gb-btn-ghost px-3.5 py-2 text-[13.5px]"
            >
              <RotateCcw className="h-4 w-4" />
              <span>重置参数</span>
            </button>
          </div>
        </div>

        {/* 3 Calibrated Effort Sliders (3 cols >= 760px, 1 col < 760px — zero 2+1!) */}
        <div
          className="gr-gb-sliders-grid mt-5 border-t pt-5"
          style={{ borderColor: 'var(--gr-border)' }}
        >
          <EffortSlider
            id={weeklySliderId}
            label="每周可用时长"
            icon={Clock}
            min={120}
            max={600}
            step={15}
            value={params.weeklyAvailableMinutes}
            ticks={WEEKLY_TICKS}
            formatReadout={(val) => `${(val / 60).toFixed(1)} 小时/周`}
            onChange={(nextVal) => {
              updateParams(
                (prev) => ({ ...prev, weeklyAvailableMinutes: nextVal }),
                false,
              );
            }}
          />

          <EffortSlider
            id={ddlSliderId}
            label="截止日偏移"
            icon={Calendar}
            min={-7}
            max={14}
            step={1}
            value={params.deadlineShiftDays}
            baselineValue={0}
            ticks={DEADLINE_TICKS}
            formatReadout={(val) => `${val > 0 ? `+${val}` : val} 天`}
            onChange={(nextVal) => {
              updateParams(
                (prev) => ({ ...prev, deadlineShiftDays: nextVal }),
                false,
              );
            }}
          />

          <EffortSlider
            id={dailyCapSliderId}
            label="单日时长上限"
            icon={Gauge}
            min={60}
            max={240}
            step={15}
            value={params.dailyCapMinutes}
            ticks={DAILY_CAP_TICKS}
            formatReadout={(val) => `${(val / 60).toFixed(1)} 小时/天`}
            onChange={(nextVal) => {
              updateParams(
                (prev) => ({ ...prev, dailyCapMinutes: nextVal }),
                false,
              );
            }}
          />
        </div>

        {/* 4th Control: Historical Pace Calibration Toggle */}
        <div
          className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t pt-4"
          style={{ borderColor: 'var(--gr-border)' }}
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <Activity
              className="h-4 w-4 shrink-0"
              style={{ color: 'var(--gr-accent)' }}
            />
            <span
              className="text-[14.5px] font-medium"
              style={{ color: 'var(--gr-ink-1)' }}
            >
              按历史节奏自动纠偏
            </span>
            <span
              className="text-[13.5px]"
              style={{ color: 'var(--gr-ink-2)' }}
            >
              依据以往实际投入自动留出弹性余量，降低临期延期风险
            </span>
            {xray && (
              <span className="gr-gb-xray-badge">
                纠偏系数 ×{optimismRatio.toFixed(2)}
              </span>
            )}
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={params.applyCognitiveCalibration}
            aria-label="按历史节奏自动纠偏"
            onClick={() => {
              updateParams(
                (prev) => ({
                  ...prev,
                  applyCognitiveCalibration: !prev.applyCognitiveCalibration,
                }),
                true,
              );
            }}
            className="relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors"
            style={{
              backgroundColor: params.applyCognitiveCalibration
                ? 'var(--gr-accent)'
                : 'var(--gr-border-strong)',
            }}
          >
            <span
              className={cn(
                'inline-block h-5 w-5 rounded-full transition-transform',
                params.applyCognitiveCalibration
                  ? 'translate-x-5'
                  : 'translate-x-0',
              )}
              style={{ backgroundColor: 'var(--bg-surface)' }}
            />
          </button>
        </div>

        {/* X-Ray Blueprint Detail Drawer (ONLY when xray === true) */}
        <AnimatePresence>
          {xray && simulation && (
            <motion.div
              key="chronosim-xray-strip"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden"
            >
              <div
                data-testid="chronosim-xray-telemetry"
                className="gr-gb-xray-panel mt-4 flex flex-col gap-3 p-4"
              >
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px]">
                  <span className="font-semibold" style={{ color: 'var(--gr-ink-1)' }}>
                    CP-SAT {simulation.solverStatus}
                  </span>
                  <span style={{ color: 'var(--gr-ink-2)' }}>
                    求解耗时 {simulation.solveTimeMs}ms
                  </span>
                  <span style={{ color: 'var(--gr-ink-2)' }}>
                    优化间隙 {(simulation.optimalityGap * 100).toFixed(1)}%
                  </span>
                  <span style={{ color: 'var(--gr-ink-2)' }}>
                    sourceVersion: {simulation.sourceVersion}
                  </span>
                  {simulation.verificationTrace && (
                    <span style={{ color: 'var(--gr-ai-hover)' }}>
                      推演深度 {simulation.verificationTrace.depth}（
                      {simulation.verificationTrace.roundsRun} 轮）
                    </span>
                  )}
                </div>

                {simulation.bindingConstraints.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="text-[13px] font-medium"
                      style={{ color: 'var(--gr-ink-2)' }}
                    >
                      紧约束明细：
                    </span>
                    {simulation.bindingConstraints.map((bc) => (
                      <span
                        key={bc.id}
                        title={bc.label}
                        className="rounded-md border px-2.5 py-0.5 text-[13px]"
                        style={{
                          borderColor: 'var(--gr-border-strong)',
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--gr-ink-1)',
                        }}
                      >
                        {bc.label || bc.id}
                      </span>
                    ))}
                  </div>
                )}

                {simulation.verificationTrace &&
                  simulation.verificationTrace.constraintProofs.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="text-[13px] font-medium"
                        style={{ color: 'var(--gr-ink-2)' }}
                      >
                        约束证明：
                      </span>
                      {simulation.verificationTrace.constraintProofs.map(
                        (proof) => {
                          const tone = getConstraintProofTone(proof.status);
                          return (
                            <span
                              key={proof.rule}
                              className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-[13px] font-medium"
                              style={{
                                borderColor: 'var(--gr-border-strong)',
                                backgroundColor: tone.softVar,
                                color: tone.colorVar,
                              }}
                            >
                              <span>{proof.rule}</span>
                              <span>·</span>
                              <span>{proof.status}</span>
                              <span>({proof.checkedCount})</span>
                            </span>
                          );
                        },
                      )}
                    </div>
                  )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      {/* Active Relaxation / Recovery Notice */}
      {params.relaxedAssumptions.length > 0 && !isInfeasible && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-[14px]"
          style={{
            backgroundColor: 'var(--gr-emerald-soft)',
            borderColor: 'var(--gr-emerald-border)',
          }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <Check
              className="h-4 w-4 shrink-0"
              style={{ color: 'var(--gr-emerald)' }}
            />
            <span className="font-medium" style={{ color: 'var(--gr-ink-1)' }}>
              {justRecoveredFromMus
                ? '排期冲突已解除，任务已重新对齐到可执行区间'
                : `当前已临时放宽 ${params.relaxedAssumptions.length} 项排期限制`}
            </span>
          </div>
          <button
            type="button"
            onClick={handleResetRelaxations}
            className="gr-gb-btn-ghost px-3 py-1.5 text-[13px]"
          >
            <RotateCcw className="h-4 w-4" />
            <span>恢复原始限制</span>
          </button>
        </div>
      )}

      {/* Graceful Real-API Degraded Fallback Status Banner */}
      {!demoMode && simulation?._degradedFallback && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-[14px]"
          style={{
            backgroundColor: 'var(--gr-accent-soft)',
            borderColor: 'var(--gr-accent-border)',
            color: 'var(--gr-ink-1)',
          }}
        >
          <div className="flex items-center gap-2">
            <AlertTriangle
              className="h-4 w-4 shrink-0"
              style={{ color: 'var(--gr-accent)' }}
            />
            <span>
              实时服务暂不可达，已切换至本地推演引擎，可随时重试连接
              {simulation._degradedReason
                ? `（${simulation._degradedReason}）`
                : ''}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void runSimulation(params)}
            className="gr-gb-btn-ghost px-3 py-1.5 text-[13px]"
          >
            <RotateCcw className="h-4 w-4" />
            <span>重试连接</span>
          </button>
        </div>
      )}

      {/* Error Banner */}
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-[14px]"
          style={{
            backgroundColor: 'var(--gr-rose-soft)',
            borderColor: 'var(--gr-rose-border)',
            color: 'var(--gr-ink-1)',
          }}
        >
          <div className="flex items-center gap-2">
            <AlertTriangle
              className="h-4 w-4 shrink-0"
              style={{ color: 'var(--gr-rose)' }}
            />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void runSimulation(params)}
            className="gr-gb-btn-ghost px-3 py-1.5 text-[13px]"
          >
            重试试算
          </button>
        </div>
      )}

      {/* 2. CONFLICT CAUSAL X-RAY vs 3 ANTI-ORPHAN PARETO CARDS + CTA + WAVEFORM + LANES */}
      <AnimatePresence mode="wait">
        {isInfeasible && simulation?.conflict ? (
          <motion.div
            key="mus-xray-mode"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          >
            <ConflictMusXray
              conflict={simulation.conflict}
              relaxedAssumptions={params.relaxedAssumptions}
              onToggleRelax={handleToggleRelax}
              onApplyCounterfactual={handleApplyCounterfactual}
              onResetRelaxations={handleResetRelaxations}
              musSteps={simulation.verificationTrace?.musSteps}
              taskTitleMap={knownTaskTitles}
              xray={xray}
              isSolving={isLoading}
            />
          </motion.div>
        ) : simulation && simulation.variants.length > 0 ? (
          <motion.div
            key="pareto-feasible-mode"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="flex flex-col gap-6"
          >
            {/* 2A. 3 ANTI-ORPHAN PARETO PLAN CARDS (3 cols >= 760px, 1 col < 760px — NEVER 2+1!) */}
            <LayoutGroup id="chrono-pareto-cards">
              <div
                data-testid="pareto-cards-grid"
                className="gr-gb-pareto-grid"
              >
                {simulation.variants.map((variant) => {
                  const meta = getVariantMeta(variant.key);
                  const VariantIcon = meta.icon;
                  const displayLabel =
                    variant.key === 'balanced' &&
                    (!variant.label || variant.label === '均衡推荐')
                      ? '均衡推进'
                      : variant.label?.trim() || meta.humanLabel;
                  const isSelected = variant.key === selectedVariantKey;
                  const isHovered = variant.key === hoveredVariantKey;
                  const lockedCount = variant.tasks.filter(
                    (t) => t.lockedKeep,
                  ).length;

                  return (
                    <button
                      key={variant.key}
                      type="button"
                      aria-pressed={isSelected}
                      data-testid={`pareto-card-${variant.key}`}
                      onClick={() => setSelectedVariantKey(variant.key)}
                      onMouseEnter={() => setHoveredVariantKey(variant.key)}
                      onMouseLeave={() => setHoveredVariantKey(null)}
                      onFocus={() => setHoveredVariantKey(variant.key)}
                      onBlur={() => setHoveredVariantKey(null)}
                      className="gr-gb-card flex min-w-0 cursor-pointer flex-col justify-between p-5 text-left transition-colors"
                      style={{
                        backgroundColor: isSelected
                          ? 'var(--bg-elevated)'
                          : 'var(--bg-surface)',
                        borderColor: isSelected
                          ? meta.borderVar
                          : isHovered
                            ? 'var(--gr-border-strong)'
                            : 'var(--gr-border)',
                        boxShadow: isSelected
                          ? `inset 0 3px 0 0 ${meta.accentVar}`
                          : 'var(--gr-shadow-card)',
                      }}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                              style={{
                                backgroundColor: meta.softVar,
                                color: meta.accentVar,
                              }}
                            >
                              <VariantIcon className="h-4 w-4" />
                            </span>
                            <span
                              className="truncate text-[20px] font-semibold leading-[1.3] tracking-tight"
                              style={{ color: 'var(--gr-ink-1)' }}
                            >
                              {displayLabel}
                            </span>
                          </div>

                          {isSelected && (
                            <motion.span
                              layoutId="pareto-selected-pill"
                              transition={{
                                type: 'spring',
                                stiffness: 420,
                                damping: 32,
                              }}
                              className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[13px] font-medium"
                              style={{
                                backgroundColor: meta.softVar,
                                color: meta.accentVar,
                              }}
                            >
                              <Check className="h-3.5 w-3.5" />
                              已选
                            </motion.span>
                          )}
                        </div>

                        <p
                          className="mt-3 text-[14.5px] leading-[1.65]"
                          style={{ color: 'var(--gr-ink-2)' }}
                        >
                          {variant.summary}
                        </p>

                        <dl
                          className="mt-4 space-y-2.5 border-t pt-4 text-[14px]"
                          style={{ borderColor: 'var(--gr-border)' }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <dt style={{ color: 'var(--gr-ink-2)' }}>
                              预计完工日
                            </dt>
                            <dd
                              className="gr-gb-nums font-semibold"
                              style={{ color: 'var(--gr-ink-1)' }}
                            >
                              {variant.estimatedFinishDate || '待定'}
                            </dd>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <dt style={{ color: 'var(--gr-ink-2)' }}>
                              周峰值投入
                            </dt>
                            <dd
                              className="gr-gb-nums font-semibold"
                              style={{ color: 'var(--gr-ink-1)' }}
                            >
                              {(variant.peakWeeklyMinutes / 60).toFixed(1)}h（
                              {variant.peakWeeklyMinutes}分）
                            </dd>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <dt style={{ color: 'var(--gr-ink-2)' }}>
                              缓冲余量
                            </dt>
                            <dd
                              className="gr-gb-nums font-semibold"
                              style={{ color: 'var(--gr-emerald)' }}
                            >
                              {variant.bufferDays} 天
                            </dd>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <dt style={{ color: 'var(--gr-ink-2)' }}>
                              需调整任务
                            </dt>
                            <dd
                              className="gr-gb-nums font-semibold"
                              style={{ color: 'var(--gr-ink-1)' }}
                            >
                              {variant.changedTaskCount} 项
                            </dd>
                          </div>
                        </dl>
                      </div>

                      <div
                        className="mt-4 flex items-center justify-between border-t pt-3 text-[13px]"
                        style={{
                          borderColor: 'var(--gr-border)',
                          color: 'var(--gr-ink-2)',
                        }}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <Lock
                            className="h-3.5 w-3.5"
                            style={{ color: 'var(--gr-emerald)' }}
                          />
                          <span>已完成进度已锁定 {lockedCount} 项</span>
                        </span>
                        <span
                          className="font-medium"
                          style={{
                            color: isSelected
                              ? meta.accentVar
                              : 'var(--gr-ink-2)',
                          }}
                        >
                          {isSelected ? '当前方案' : '点击选用'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </LayoutGroup>

            {/* 2B. PRIMARY DECISION ACTION BAR */}
            <section
              aria-label="锁定排期方案"
              className="gr-gb-card flex flex-wrap items-center justify-between gap-4 px-5 py-4"
            >
              <div className="min-w-0 flex-1">
                {activeVariant ? (
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5 text-[14.5px]">
                      <span
                        className="font-semibold"
                        style={{ color: 'var(--gr-ink-1)' }}
                      >
                        已选方案：{activeVariantDisplayLabel}
                      </span>
                      <span
                        className="gr-gb-nums text-[14px]"
                        style={{ color: 'var(--gr-ink-2)' }}
                      >
                        预计 {activeVariant.estimatedFinishDate} 完工 · 周峰值{' '}
                        {activeVariant.peakWeeklyMinutes} 分钟 · 调整{' '}
                        {activeVariant.changedTaskCount} 项
                      </span>
                    </div>
                    <p
                      className="mt-1 text-[13.5px] leading-[1.6]"
                      style={{ color: 'var(--gr-ink-2)' }}
                    >
                      推演过程不会改动现有计划；锁定后将生成安全确认单，经你核对后才正式生效。
                    </p>
                  </div>
                ) : (
                  <p
                    className="text-[14px]"
                    style={{ color: 'var(--gr-ink-2)' }}
                  >
                    {isLoading ? '正在计算排期方案…' : '当前目标暂无可锁定的排期方案'}
                  </p>
                )}

                {submitError && (
                  <div
                    role="alert"
                    className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-[13.5px] font-medium"
                    style={{
                      backgroundColor:
                        submitError.kind === 'validation'
                          ? 'var(--gr-accent-soft)'
                          : 'var(--gr-rose-soft)',
                      borderColor:
                        submitError.kind === 'validation'
                          ? 'var(--gr-accent-border)'
                          : 'var(--gr-rose-border)',
                      color: 'var(--gr-ink-1)',
                    }}
                  >
                    <span className="flex items-center gap-2">
                      <AlertTriangle
                        className="h-4 w-4 shrink-0"
                        style={{
                          color:
                            submitError.kind === 'validation'
                              ? 'var(--gr-accent)'
                              : 'var(--gr-rose)',
                        }}
                      />
                      <span>{submitError.message}</span>
                    </span>
                    {submitError.kind === 'conflict' && (
                      <button
                        type="button"
                        onClick={() => {
                          setSubmitError(null);
                          void runSimulation(params);
                        }}
                        className="gr-gb-btn-ghost px-3 py-1 text-[13px]"
                      >
                        <RotateCcw className="h-4 w-4" />
                        <span>重新推演</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {createdProposal && (
                  <span
                    data-testid="created-proposal-badge"
                    className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-[13.5px] font-medium"
                    style={{
                      backgroundColor: 'var(--gr-emerald-soft)',
                      borderColor: 'var(--gr-emerald-border)',
                      color: 'var(--gr-emerald)',
                    }}
                  >
                    <Check className="h-4 w-4" />
                    <span>安全确认单已生成</span>
                  </span>
                )}

                <button
                  type="button"
                  disabled={
                    !simulation ||
                    !activeVariant ||
                    isInfeasible ||
                    isSubmitting ||
                    isLoading
                  }
                  onClick={() => void handleLockAndCreateProposal()}
                  className="gr-gb-cta px-5 py-2.5 text-[14.5px]"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>正在生成确认单…</span>
                    </>
                  ) : (
                    <>
                      <Lock className="h-4 w-4" />
                      <span>锁定此方案生成确认单</span>
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </div>
            </section>

            {/* 2C. ECHARTS SMOOTH WEEKLY LOAD WAVEFORM + TOGGLEABLE PARETO FRONTIER */}
            {activeWeeklyLoad.length > 0 && (
              <section
                aria-label="每周精力负荷波形"
                className="gr-gb-card p-5 sm:p-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <h3
                      className="text-[20px] font-semibold tracking-tight"
                      style={{ color: 'var(--gr-ink-1)' }}
                    >
                      {chartView === 'waveform'
                        ? '每周精力负荷波形'
                        : '方案权衡曲线'}
                    </h3>
                    <span
                      className="gr-gb-nums text-[13.5px]"
                      style={{ color: 'var(--gr-ink-2)' }}
                    >
                      每周安全上限{' '}
                      {(simulation.weeklyCapacityMinutes / 60).toFixed(1)} 小时（
                      {simulation.weeklyCapacityMinutes} 分钟）
                    </span>
                  </div>

                  <div
                    role="group"
                    aria-label="图表视图切换"
                    className="inline-flex items-center rounded-lg border p-1"
                    style={{
                      borderColor: 'var(--gr-border-strong)',
                      backgroundColor: 'var(--bg-elevated)',
                    }}
                  >
                    <button
                      type="button"
                      aria-pressed={chartView === 'waveform'}
                      onClick={() => setChartView('waveform')}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1 text-[13px] font-medium transition-colors"
                      style={{
                        backgroundColor:
                          chartView === 'waveform'
                            ? 'var(--bg-surface)'
                            : 'transparent',
                        color:
                          chartView === 'waveform'
                            ? 'var(--gr-ink-1)'
                            : 'var(--gr-ink-2)',
                      }}
                    >
                      <LineChart className="h-4 w-4" />
                      <span>周负荷波形</span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={chartView === 'pareto'}
                      onClick={() => setChartView('pareto')}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1 text-[13px] font-medium transition-colors"
                      style={{
                        backgroundColor:
                          chartView === 'pareto'
                            ? 'var(--bg-surface)'
                            : 'transparent',
                        color:
                          chartView === 'pareto'
                            ? 'var(--gr-ink-1)'
                            : 'var(--gr-ink-2)',
                      }}
                    >
                      <BarChart3 className="h-4 w-4" />
                      <span>方案权衡图</span>
                    </button>
                  </div>
                </div>

                <div className="mt-4">
                  {chartView === 'waveform' ? (
                    <WeeklyLoadWaveformChart
                      weeklyLoad={activeWeeklyLoad}
                      weeklyCapacityMinutes={simulation.weeklyCapacityMinutes}
                    />
                  ) : (
                    <ParetoFrontierChart
                      variants={simulation.variants}
                      selectedVariantKey={selectedVariantKey}
                      hoveredVariantKey={hoveredVariantKey}
                      onSelectVariant={setSelectedVariantKey}
                      onHoverVariant={setHoveredVariantKey}
                    />
                  )}
                </div>

                {/* Compact Balanced Weekly Load Breakdown Pills (2x2 at 720-1079px, 4 cols >= 1080px) */}
                <div
                  className="gr-gb-week-summary-grid mt-4 border-t pt-4"
                  style={{ borderColor: 'var(--gr-border)' }}
                >
                  {activeWeeklyLoad.map((week, idx) => {
                    const levelMeta = getLoadLevelMeta(week.level);
                    const pct = Math.round(week.ratio * 100);
                    const overflowMin = Math.max(
                      0,
                      week.plannedMinutes - week.capacityMinutes,
                    );
                    const isEarlyFinished =
                      week.plannedMinutes === 0 &&
                      activeWeeklyLoad.some(
                        (w, i) => i < idx && w.plannedMinutes > 0,
                      );
                    return (
                      <div
                        key={week.weekStart}
                        className="flex items-center justify-between gap-2.5 rounded-lg border px-3.5 py-2.5"
                        style={{
                          borderColor: 'var(--gr-border)',
                          backgroundColor: 'var(--bg-elevated)',
                        }}
                      >
                        <div className="min-w-0">
                          <div
                            className="gr-gb-nums whitespace-nowrap text-[13.5px] font-medium"
                            style={{ color: 'var(--gr-ink-1)' }}
                          >
                            第 {idx + 1} 周 · {formatShortDate(week.weekStart)}
                          </div>
                          <div
                            className="gr-gb-nums whitespace-nowrap text-[13px]"
                            style={{ color: 'var(--gr-ink-2)' }}
                          >
                            {isEarlyFinished
                              ? `0 / ${week.capacityMinutes} 分 · 已提前收口`
                              : `${week.plannedMinutes} / ${week.capacityMinutes} 分`}
                          </div>
                        </div>
                        <span
                          className="gr-gb-nums shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-semibold"
                          style={{
                            backgroundColor: levelMeta.softVar,
                            color: levelMeta.colorVar,
                          }}
                        >
                          {isEarlyFinished
                            ? '已收口'
                            : `${pct}%${overflowMin > 0 ? ` (+${overflowMin}分)` : ''}`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* 2D. SPRING-MAGNET WEEKLY TASK LANES */}
            <section
              aria-label="按周任务排程预览"
              className="gr-gb-card p-5 sm:p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <h3
                    className="text-[20px] font-semibold tracking-tight"
                    style={{ color: 'var(--gr-ink-1)' }}
                  >
                    按周任务排程预览
                  </h3>
                  {previewVariant && (
                    <span
                      className="rounded-full border px-3 py-0.5 text-[13px] font-medium"
                      style={{
                        borderColor: 'var(--gr-border-strong)',
                        backgroundColor: 'var(--bg-elevated)',
                        color: 'var(--gr-ink-1)',
                      }}
                    >
                      {isPreviewHoveringOther
                        ? `预览：${previewVariantDisplayLabel}（对比 ${activeVariantDisplayLabel}）`
                        : `当前方案：${previewVariantDisplayLabel}`}
                    </span>
                  )}
                </div>

                <div
                  className="flex flex-wrap items-center gap-4 text-[13px]"
                  style={{ color: 'var(--gr-ink-2)' }}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="inline-block h-3 w-4 rounded border border-dashed"
                      style={{ borderColor: 'var(--gr-ai)' }}
                    />
                    原排期位置
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Lock
                      className="h-3.5 w-3.5"
                      style={{ color: 'var(--gr-emerald)' }}
                    />
                    已完成进度已锁定
                  </span>
                </div>
              </div>

              {!previewVariant || previewVariant.tasks.length === 0 ? (
                <div
                  data-testid="chronosim-empty-tasks"
                  className="mt-5 flex flex-col items-center justify-center gap-2 border-t py-10 text-center"
                  style={{ borderColor: 'var(--gr-border)' }}
                >
                  <Calendar
                    className="h-5 w-5"
                    style={{ color: 'var(--gr-ink-3)' }}
                  />
                  <p
                    className="text-[15px] font-medium"
                    style={{ color: 'var(--gr-ink-1)' }}
                  >
                    当前目标暂无待排程任务
                  </p>
                  <p
                    className="text-[14px]"
                    style={{ color: 'var(--gr-ink-2)' }}
                  >
                    先为该目标拆解任务后，即可在此实时推演不同排期方案。
                  </p>
                </div>
              ) : (
                <LayoutGroup id="chrono-sim-lane">
                  <div
                    className={
                      laneColumns.length > 4
                        ? 'gr-gb-scroll mt-4 flex gap-4 overflow-x-auto border-t pt-4 pb-2'
                        : 'gr-gb-lanes-grid mt-4 border-t pt-4'
                    }
                    style={{ borderColor: 'var(--gr-border)' }}
                  >
                    {laneColumns.map((col, colIdx) => {
                      const colTasks = previewVariant.tasks.filter((t) => {
                        const wk = getMondayWeekStart(t.newDueDate);
                        return col.weekStart === UNSCHEDULED_LANE_KEY
                          ? wk === null
                          : wk === col.weekStart;
                      });
                      const ghostOrigins =
                        col.weekStart === UNSCHEDULED_LANE_KEY
                          ? []
                          : previewVariant.tasks.filter(
                              (t) =>
                                !t.lockedKeep &&
                                getMondayWeekStart(t.oldDueDate) ===
                                  col.weekStart &&
                                getMondayWeekStart(t.newDueDate) !==
                                  col.weekStart,
                            );
                      const colMeta = getLoadLevelMeta(col.level);
                      const isEarlyFinishedLane =
                        col.plannedMinutes === 0 &&
                        colTasks.length === 0 &&
                        laneColumns.some(
                          (c, i) => i < colIdx && c.plannedMinutes > 0,
                        );

                      return (
                        <div
                          key={col.weekStart}
                          className={
                            laneColumns.length > 4
                              ? 'flex min-w-[260px] flex-1 flex-col gap-2.5'
                              : 'flex min-w-0 flex-col gap-2.5'
                          }
                        >
                          <div
                            className="gr-gb-nums flex items-center justify-between border-b pb-2 text-[13.5px]"
                            style={{ borderColor: 'var(--gr-border)' }}
                          >
                            <span
                              className="font-semibold"
                              style={{ color: 'var(--gr-ink-1)' }}
                            >
                              {col.label}
                            </span>
                            <span
                              className="font-semibold"
                              style={{ color: colMeta.colorVar }}
                            >
                              {isEarlyFinishedLane
                                ? '已收口'
                                : `${col.plannedMinutes}分`}
                            </span>
                          </div>

                          <div className="flex min-h-[112px] flex-col gap-2.5">
                            {colTasks.map((task) => {
                              const isMoved =
                                task.oldDueDate !== task.newDueDate;
                              const isMinutesChanged =
                                task.oldMinutes !== task.newMinutes;
                              const dayDelta = getDayDelta(
                                task.oldDueDate,
                                task.newDueDate,
                              );
                              const statusInfo = getTaskStatusLabel(
                                task.status,
                              );
                              const isHoverDiff =
                                isPreviewHoveringOther &&
                                activeTaskDueMap.get(task.taskId) !==
                                  task.newDueDate;

                              return (
                                <motion.div
                                  key={task.taskId}
                                  layoutId={`chrono-task-${task.taskId}`}
                                  transition={{
                                    type: 'spring',
                                    stiffness: 360,
                                    damping: 32,
                                  }}
                                  className="rounded-lg border p-3.5"
                                  style={{
                                    backgroundColor: 'var(--bg-elevated)',
                                    borderColor: isHoverDiff
                                      ? 'var(--gr-ai-border)'
                                      : task.lockedKeep
                                        ? 'var(--gr-emerald-border)'
                                        : isMoved
                                          ? 'var(--gr-accent-border)'
                                          : 'var(--gr-border)',
                                  }}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <span
                                      className="line-clamp-2 text-[14.5px] font-medium leading-[1.5]"
                                      style={{ color: 'var(--gr-ink-1)' }}
                                    >
                                      {task.title}
                                    </span>
                                    <span
                                      className="gr-gb-nums shrink-0 text-[13px] font-medium"
                                      style={{ color: 'var(--gr-ink-2)' }}
                                    >
                                      {task.newMinutes}分
                                    </span>
                                  </div>

                                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                                    <span
                                      className="rounded-md px-2 py-0.5 text-[13px] font-medium"
                                      style={{
                                        backgroundColor: statusInfo.softVar,
                                        color: statusInfo.colorVar,
                                      }}
                                    >
                                      {statusInfo.text}
                                    </span>

                                    {task.lockedKeep ? (
                                      <span
                                        className="inline-flex items-center gap-1 text-[13px] font-medium"
                                        style={{ color: 'var(--gr-emerald)' }}
                                      >
                                        <Lock className="h-3.5 w-3.5" />
                                        <span>已完成已锁定</span>
                                      </span>
                                    ) : (
                                      <span
                                        className="gr-gb-nums text-[13px]"
                                        style={{ color: 'var(--gr-ink-2)' }}
                                      >
                                        {formatShortDate(task.newDueDate)}
                                      </span>
                                    )}
                                  </div>

                                  {(isMoved || isMinutesChanged) &&
                                    !task.lockedKeep && (
                                      <div
                                        className="gr-gb-nums mt-2.5 flex flex-wrap items-center justify-between gap-1.5 border-t pt-2 text-[13px]"
                                        style={{
                                          borderColor: 'var(--gr-border)',
                                          color: 'var(--gr-ink-2)',
                                        }}
                                      >
                                        <span>
                                          {isMoved
                                            ? `${formatShortDate(task.oldDueDate)} → ${formatShortDate(task.newDueDate)}${dayDelta !== 0 ? ` (${dayDelta > 0 ? `+${dayDelta}` : dayDelta}天)` : ''}`
                                            : '日期不变'}
                                        </span>
                                        {isMinutesChanged && (
                                          <span>
                                            {task.oldMinutes}分 →{' '}
                                            {task.newMinutes}分
                                          </span>
                                        )}
                                      </div>
                                    )}
                                </motion.div>
                              );
                            })}

                            {ghostOrigins.map((ghost) => (
                              <motion.div
                                key={`ghost-origin-${ghost.taskId}`}
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                className="rounded-lg border border-dashed px-3 py-2.5"
                                style={{
                                  borderColor: 'var(--gr-ai-border)',
                                  backgroundColor: 'var(--bg-surface)',
                                }}
                              >
                                <div
                                  className="truncate text-[13px] font-medium"
                                  style={{ color: 'var(--gr-ink-2)' }}
                                >
                                  原排期 · {ghost.title}
                                </div>
                                <div
                                  className="gr-gb-nums mt-0.5 text-[13px]"
                                  style={{ color: 'var(--gr-ink-3)' }}
                                >
                                  {formatShortDate(ghost.oldDueDate)} →{' '}
                                  {formatShortDate(ghost.newDueDate)}
                                </div>
                              </motion.div>
                            ))}

                            {colTasks.length === 0 &&
                              ghostOrigins.length === 0 && (
                                <div
                                  className="flex flex-1 items-center justify-center rounded-lg border border-dashed py-6 text-[13.5px]"
                                  style={{
                                    borderColor: 'var(--gr-border-strong)',
                                    color: 'var(--gr-ink-2)',
                                  }}
                                >
                                  {isEarlyFinishedLane
                                    ? '已提前收口 · 留白缓冲'
                                    : '本周留白缓冲'}
                                </div>
                              )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </LayoutGroup>
              )}
            </section>
          </motion.div>
        ) : (
          !isLoading &&
          simulation && (
            <motion.section
              key="pareto-empty-mode"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              data-testid="chronosim-empty-tasks"
              className="gr-gb-card flex flex-col items-center justify-center gap-2 p-10 text-center"
            >
              <Calendar
                className="h-5 w-5"
                style={{ color: 'var(--gr-ink-3)' }}
              />
              <p
                className="text-[15px] font-medium"
                style={{ color: 'var(--gr-ink-1)' }}
              >
                当前目标暂无待排程任务
              </p>
              <p
                className="text-[14px]"
                style={{ color: 'var(--gr-ink-2)' }}
              >
                添加任务后，即可在此通过推演滑块生成并对比排期方案。
              </p>
            </motion.section>
          )
        )}
      </AnimatePresence>
    </div>
  );
}
