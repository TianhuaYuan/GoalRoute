import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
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
  Calendar,
  Check,
  Clock,
  Gauge,
  Loader2,
  Lock,
  RotateCcw,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  Zap,
} from 'lucide-react';
import { twMerge } from 'tailwind-merge';
import {
  GlassboxConflictError,
  GlassboxValidationError,
  createProposalFromSimulation,
  simulatePareto,
} from './api';
import { ConflictMusXray } from './ConflictMusXray';
import type {
  GlassboxProposalDto,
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
  demoMode?: boolean;
  reasoningDepth?: ReasoningDepth;
  onReasoningDepthChange?: (depth: ReasoningDepth) => void;
  xray?: boolean;
  onProposalCreated?: (proposal: GlassboxProposalDto) => void;
  onSimulationChange?: (simulation: SimulateParetoResponse | null) => void;
  className?: string;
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
  const bubbleLeftPct = Math.min(88, Math.max(12, pct));

  const trackBackground = useMemo(() => {
    if (baselineValue !== undefined && baselineValue > min && baselineValue < max) {
      const basePct = ((baselineValue - min) / span) * 100;
      const start = Math.min(basePct, pct);
      const end = Math.max(basePct, pct);
      return `linear-gradient(to right, var(--gb-border-strong) 0%, var(--gb-border-strong) ${start}%, var(--gb-slider-fill) ${start}%, var(--gb-slider-fill) ${end}%, var(--gb-border-strong) ${end}%, var(--gb-border-strong) 100%)`;
    }
    return `linear-gradient(to right, var(--gb-slider-fill) 0%, var(--gb-slider-fill) ${pct}%, var(--gb-border-strong) ${pct}%, var(--gb-border-strong) 100%)`;
  }, [baselineValue, max, min, pct, span]);

  const readout = formatReadout(clampedValue);

  return (
    <div className="flex flex-col justify-between py-1">
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={id}
          className="inline-flex items-center gap-2 text-xs font-medium"
          style={{ color: 'var(--gb-text-secondary)' }}
        >
          <Icon
            className="h-4 w-4 shrink-0"
            style={{ color: 'var(--gb-text-muted)' }}
          />
          <span>{label}</span>
        </label>
        <span
          className="gb-nums text-xs font-semibold"
          style={{ color: 'var(--gb-text)' }}
        >
          {readout}
        </span>
      </div>

      <div className="gb-effort-slider mt-5">
        {/* Floating Value Tooltip Bubble anchored smoothly above thumb */}
        <span
          aria-hidden="true"
          data-active={isActive ? 'true' : 'false'}
          className="gb-effort-bubble"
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
          onPointerDown={() => setIsActive(true)}
          onPointerUp={() => setIsActive(false)}
          onPointerCancel={() => setIsActive(false)}
          onFocus={() => setIsActive(true)}
          onBlur={() => setIsActive(false)}
          onChange={(e) => onChange(Number(e.target.value))}
          style={{ background: trackBackground }}
        />

        {/* Discrete Calibrated Tick Marks */}
        <div className="gb-effort-ticks">
          {ticks.map((tick) => {
            const isNear = Math.abs(clampedValue - tick.value) < step;
            return (
              <button
                key={tick.value}
                type="button"
                tabIndex={-1}
                onClick={() => onChange(tick.value)}
                className="cursor-pointer bg-transparent p-0 transition-colors hover:opacity-100"
                style={{
                  color: isNear ? 'var(--gb-text)' : 'var(--gb-text-muted)',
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
    <span className={cn('gb-nums', className)}>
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
  icon: typeof ShieldCheck;
} {
  switch (key) {
    case 'conservative':
      return {
        humanLabel: '稳健保底',
        accentVar: 'var(--gb-emerald)',
        softVar: 'var(--gb-emerald-soft)',
        icon: ShieldCheck,
      };
    case 'balanced':
      return {
        humanLabel: '均衡推荐',
        accentVar: 'var(--gb-cyan)',
        softVar: 'var(--gb-cyan-soft)',
        icon: Scale,
      };
    case 'sprint':
    case 'aggressive':
    default:
      return {
        humanLabel: '提速冲刺',
        accentVar: 'var(--gb-amber)',
        softVar: 'var(--gb-amber-soft)',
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
        colorVar: 'var(--gb-crimson)',
        softVar: 'var(--gb-crimson-soft)',
      };
    case 'warning':
      return {
        label: '偏紧',
        colorVar: 'var(--gb-amber)',
        softVar: 'var(--gb-amber-soft)',
      };
    case 'ok':
    case 'safe':
    default:
      return {
        label: '充裕',
        colorVar: 'var(--gb-emerald)',
        softVar: 'var(--gb-emerald-soft)',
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
        colorVar: 'var(--gb-emerald)',
        softVar: 'var(--gb-emerald-soft)',
      };
    case 'IN_PROGRESS':
      return {
        text: '进行中',
        colorVar: 'var(--gb-cyan)',
        softVar: 'var(--gb-cyan-soft)',
      };
    case 'BLOCKED':
      return {
        text: '受阻',
        colorVar: 'var(--gb-crimson)',
        softVar: 'var(--gb-crimson-soft)',
      };
    case 'TODO':
    default:
      return {
        text: '待执行',
        colorVar: 'var(--gb-text-secondary)',
        softVar: 'var(--gb-surface-subtle)',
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
        colorVar: 'var(--gb-crimson)',
        softVar: 'var(--gb-crimson-soft)',
      };
    case 'relaxed':
      return {
        colorVar: 'var(--gb-amber)',
        softVar: 'var(--gb-amber-soft)',
      };
    case 'verified':
    default:
      return {
        colorVar: 'var(--gb-emerald)',
        softVar: 'var(--gb-emerald-soft)',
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
  surfaceElevated: string;
  cyan: string;
  cyanAreaTop: string;
  cyanAreaBottom: string;
  emerald: string;
  amber: string;
}

function isLightStudioTheme(el: HTMLElement | null): boolean {
  const studioEl = el?.closest('.gb-studio') as HTMLElement | null;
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
      text: '#171717',
      textMuted: '#666666',
      border: 'rgba(15, 23, 42, 0.1)',
      surfaceElevated: '#ffffff',
      cyan: '#0369a1',
      cyanAreaTop: 'rgba(3, 105, 161, 0.12)',
      cyanAreaBottom: 'rgba(3, 105, 161, 0.01)',
      emerald: '#047857',
      amber: '#b45309',
    };
  }
  return {
    text: '#f2f4f7',
    textMuted: '#8a8f98',
    border: 'rgba(255, 255, 255, 0.1)',
    surfaceElevated: '#161923',
    cyan: '#38bdf8',
    cyanAreaTop: 'rgba(56, 189, 248, 0.14)',
    cyanAreaBottom: 'rgba(56, 189, 248, 0.01)',
    emerald: '#34d399',
    amber: '#fbbf24',
  };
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
  const [themeRevision, setThemeRevision] = useState(0);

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
    if (IS_JSDOM || typeof MutationObserver === 'undefined') return;
    const studioEl = containerRef.current?.closest('.gb-studio');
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
  }, []);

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
              ? palette.cyan
              : palette.amber;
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
            borderWidth: isActive ? 2.5 : 1.5,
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
          top: 30,
          right: 22,
          bottom: 40,
          left: 54,
        },
        tooltip: {
          trigger: 'item',
          backgroundColor: palette.surfaceElevated,
          borderColor: palette.border,
          borderWidth: 1,
          textStyle: {
            color: palette.text,
            fontSize: 12,
          },
          formatter: (params: unknown) => {
            const p = params as { data?: Partial<ParetoPointDatum> };
            const d = p.data;
            if (!d?.name) return '';
            return [
              `<div style="font-weight:600;margin-bottom:4px;">${d.name}</div>`,
              `<div style="font-family:monospace;font-size:11px;line-height:1.65;">`,
              `预计完工: <b>${d.estimatedFinishDate}</b><br/>`,
              `周峰值时长: <b>${d.peakWeeklyMinutes} 分钟</b><br/>`,
              `缓冲余量: <b>${d.bufferDays} 天</b>`,
              `</div>`,
            ].join('');
          },
        },
        xAxis: {
          type: 'value',
          name: '预计完工日',
          nameLocation: 'middle',
          nameGap: 24,
          min: -1,
          max: maxX + 2,
          nameTextStyle: {
            color: palette.textMuted,
            fontSize: 10,
          },
          axisLine: { lineStyle: { color: palette.border } },
          splitLine: {
            lineStyle: { color: palette.border, type: 'dashed', opacity: 0.7 },
          },
          splitNumber: 4,
          axisLabel: {
            color: palette.textMuted,
            fontSize: 10,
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
            fontSize: 10,
            padding: [0, 0, 0, 10],
          },
          axisLine: { show: false },
          splitLine: {
            lineStyle: { color: palette.border, type: 'dashed', opacity: 0.7 },
          },
          axisLabel: {
            color: palette.textMuted,
            fontSize: 10,
            formatter: '{value}m',
          },
        },
        series: [
          {
            name: '权衡曲线',
            type: 'line',
            smooth: 0.35,
            showSymbol: false,
            silent: true,
            data: lineCoords,
            lineStyle: {
              width: 1.8,
              color: palette.cyan,
              type: 'solid',
              opacity: 0.7,
            },
            areaStyle: {
              color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: palette.cyanAreaTop },
                { offset: 1, color: palette.cyanAreaBottom },
              ]),
            },
          },
          {
            name: '候选方案',
            type: 'scatter',
            data: points,
            symbolSize: (val: number[]) => {
              const risk = val[2] ?? 30;
              return Math.max(14, Math.min(26, 13 + risk * 0.16));
            },
            label: {
              show: true,
              position: 'top',
              distance: 8,
              color: palette.text,
              fontSize: 11,
              fontWeight: 500,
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
      try {
        chartRef.current?.resize();
      } catch {
        // ignore resize errors
      }
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
    };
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
    <div className="gb-card flex h-full flex-col justify-between p-5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3
            className="text-sm font-semibold tracking-tight"
            style={{ color: 'var(--gb-text)' }}
          >
            方案权衡曲线
          </h3>
          <p
            className="mt-0.5 text-xs"
            style={{ color: 'var(--gb-text-muted)' }}
          >
            对比各方案预计完工日与每周峰值投入
          </p>
        </div>
        <span
          className="gb-nums shrink-0 text-[11px]"
          style={{ color: 'var(--gb-text-muted)' }}
        >
          共 {variants.length} 套解
        </span>
      </div>

      <div
        ref={containerRef}
        role="img"
        aria-label="帕累托前沿权衡图"
        className="mt-2 h-[240px] min-h-[240px] w-full"
      />

      <div
        className="mt-3 grid grid-cols-3 gap-2 border-t pt-3"
        style={{ borderColor: 'var(--gb-border)' }}
      >
        {sortedVariants.map((variant) => {
          const meta = getVariantMeta(variant.key);
          const isSelected = variant.key === selectedVariantKey;
          const displayLabel = variant.label?.trim() || meta.humanLabel;
          return (
            <button
              key={variant.key}
              type="button"
              onClick={() => onSelectVariant(variant.key)}
              onMouseEnter={() => onHoverVariant(variant.key)}
              onMouseLeave={() => onHoverVariant(null)}
              className="flex cursor-pointer flex-col rounded-lg px-2 py-1.5 text-left transition-colors"
              style={{
                backgroundColor: isSelected
                  ? 'var(--gb-surface-hover)'
                  : 'transparent',
              }}
            >
              <div className="flex items-center gap-1.5">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: meta.accentVar }}
                />
                <span
                  className="truncate text-xs font-medium"
                  style={{ color: 'var(--gb-text)' }}
                >
                  {displayLabel}
                </span>
              </div>
              <div
                className="gb-nums mt-0.5 flex items-center justify-between text-[11px]"
                style={{ color: 'var(--gb-text-muted)' }}
              >
                <span>{formatShortDate(variant.estimatedFinishDate)}</span>
                <span>{variant.peakWeeklyMinutes}m</span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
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
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [createdProposal, setCreatedProposal] =
    useState<GlassboxProposalDto | null>(null);
  const [submitError, setSubmitError] = useState<{
    message: string;
    kind: 'validation' | 'conflict' | 'error';
  } | null>(null);
  const [justRecoveredFromMus, setJustRecoveredFromMus] =
    useState<boolean>(false);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(1200);
  const [knownTaskTitles, setKnownTaskTitles] = useState<Record<string, string>>(
    {},
  );

  useEffect(() => {
    if (IS_JSDOM || typeof ResizeObserver === 'undefined') return;
    const el = rootRef.current;
    if (!el) return;
    const updateWidth = () => {
      const nextWidth = Math.round(el.getBoundingClientRect().width);
      if (nextWidth > 0) {
        setContainerWidth(nextWidth);
      }
    };
    updateWidth();
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const isWideContainer = containerWidth >= 1060;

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
          goalId,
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
    [goalId, demoMode, effectiveDepth],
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

  const laneColumns = useMemo<LaneColumn[]>(() => {
    if (!simulation || !previewVariant || previewVariant.tasks.length === 0) {
      return [];
    }
    const weekSet = new Set<string>();
    const loadByWeek = new Map<string, WeeklyLoadItem>();
    let hasUnscheduled = false;

    for (const w of simulation.weeklyLoad) {
      const wk = getMondayWeekStart(w.weekStart);
      if (wk) {
        weekSet.add(wk);
        loadByWeek.set(wk, w);
      }
    }
    for (const t of previewVariant.tasks) {
      const newWk = getMondayWeekStart(t.newDueDate);
      const oldWk = getMondayWeekStart(t.oldDueDate);
      if (newWk) weekSet.add(newWk);
      else hasUnscheduled = true;
      if (oldWk) weekSet.add(oldWk);
    }

    const sortedWeeks = Array.from(weekSet).sort();
    const cap =
      simulation.weeklyCapacityMinutes || params.weeklyAvailableMinutes;

    const columns: LaneColumn[] = sortedWeeks.map((weekStart, idx) => {
      const existing = loadByWeek.get(weekStart);
      const laneMinutes = previewVariant.tasks
        .filter((t) => getMondayWeekStart(t.newDueDate) === weekStart)
        .reduce((acc, t) => acc + t.newMinutes, 0);
      const plannedMinutes =
        hoveredVariantKey && hoveredVariantKey !== selectedVariantKey
          ? laneMinutes
          : (existing?.plannedMinutes ?? laneMinutes);
      const capacityMinutes = existing?.capacityMinutes ?? cap;
      const ratio = capacityMinutes > 0 ? plannedMinutes / capacityMinutes : 0;
      const level: WeeklyLoadItem['level'] =
        ratio > 1 ? 'overload' : ratio >= 0.75 ? 'warning' : 'safe';

      return {
        weekStart,
        label: `第 ${idx + 1} 周 · ${formatShortDate(weekStart)}`,
        capacityMinutes,
        plannedMinutes,
        ratio,
        level,
      };
    });

    if (hasUnscheduled) {
      const unscheduledMinutes = previewVariant.tasks
        .filter((t) => getMondayWeekStart(t.newDueDate) === null)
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
  }, [
    simulation,
    previewVariant,
    params.weeklyAvailableMinutes,
    hoveredVariantKey,
    selectedVariantKey,
  ]);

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
        goalId,
        {
          sourceVersion: simulation.sourceVersion,
          variantKey: activeVariant.key,
          summary: `${activeLabel}：${activeVariant.summary}`,
          tasks: activeVariant.tasks,
        },
        { demoMode },
      );
      setCreatedProposal(proposal);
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
            err instanceof Error ? err.message : '生成待审提案失败，请重试',
        });
      }
    } finally {
      setIsSubmitting(false);
    }
  }, [
    simulation,
    activeVariant,
    isSubmitting,
    goalId,
    demoMode,
    onProposalCreated,
  ]);

  const solverStatus = simulation?.solverStatus ?? 'OPTIMAL';
  const statusMeta = useMemo(() => {
    switch (solverStatus) {
      case 'INFEASIBLE':
        return {
          humanLabel: '当前条件存在排期冲突',
          colorVar: 'var(--gb-crimson)',
        };
      case 'FEASIBLE':
        return {
          humanLabel: '已找到可行排期方案',
          colorVar: 'var(--gb-cyan)',
        };
      case 'OPTIMAL':
      default:
        return {
          humanLabel: '排期已达到均衡最优',
          colorVar: 'var(--gb-emerald)',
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

  return (
    <div
      ref={rootRef}
      data-testid="chrono-sim-sandbox"
      className={cn('flex flex-col gap-6', className)}
    >
      {/* 1. UNIFIED PARAMETER CONTROLS DECK (Single Flat Hairline Frame) */}
      <section
        aria-label="排期推演参数调节"
        className="gb-card p-5 sm:p-6"
      >
        {/* Top Row: Calm Human Status + Clean Secondary Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <SlidersHorizontal
              className="h-4 w-4 shrink-0"
              style={{ color: 'var(--gb-text-muted)' }}
            />
            <h3
              className="text-[15px] font-semibold tracking-tight"
              style={{ color: 'var(--gb-text)' }}
            >
              排期推演沙盘
            </h3>
            <span
              data-testid="solver-status-badge"
              className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium"
              style={{
                borderColor: 'var(--gb-border)',
                backgroundColor: 'var(--gb-surface-subtle)',
                color: 'var(--gb-text-secondary)',
              }}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: statusMeta.colorVar }}
              />
              <span>{statusMeta.humanLabel}</span>
            </span>

            {isLoading && (
              <span
                className="inline-flex items-center gap-1.5 text-xs"
                style={{ color: 'var(--gb-text-muted)' }}
              >
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>试算中…</span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onReasoningDepthChange && (
              <div
                role="group"
                aria-label="沙盘思考深度"
                className="inline-flex items-center rounded-lg border p-0.5"
                style={{
                  borderColor: 'var(--gb-border)',
                  backgroundColor: 'var(--gb-surface-subtle)',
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
                      className="cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium transition-colors"
                      style={{
                        backgroundColor: active
                          ? 'var(--gb-surface-elevated)'
                          : 'transparent',
                        color: active
                          ? 'var(--gb-text)'
                          : 'var(--gb-text-muted)',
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
              className="gb-btn-ghost px-3 py-1.5 text-xs"
            >
              <AlertTriangle className="h-4 w-4" />
              <span>模拟超载冲突</span>
            </button>

            <button
              type="button"
              onClick={handleResetBaseline}
              className="gb-btn-ghost px-3 py-1.5 text-xs"
            >
              <RotateCcw className="h-4 w-4" />
              <span>重置参数</span>
            </button>
          </div>
        </div>

        {/* 3 Calibrated 21st.dev Effort Sliders */}
        <div
          className="mt-5 grid gap-6 border-t pt-5"
          style={{
            borderColor: 'var(--gb-border)',
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          }}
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

        {/* 4th Control: Historical Pace Calibration Toggle Row */}
        <div
          className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t pt-4"
          style={{ borderColor: 'var(--gb-border)' }}
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <Activity
              className="h-4 w-4 shrink-0"
              style={{ color: 'var(--gb-text-muted)' }}
            />
            <span
              className="text-xs font-medium"
              style={{ color: 'var(--gb-text)' }}
            >
              按历史节奏自动纠偏
            </span>
            <span
              className="text-xs"
              style={{ color: 'var(--gb-text-muted)' }}
            >
              根据以往实际耗时自动留出余量，降低延期风险
            </span>
            {xray && (
              <span
                className="gb-nums rounded border px-1.5 py-0.5 text-[11px]"
                style={{
                  borderColor: 'var(--gb-xray-border)',
                  backgroundColor: 'var(--gb-xray-bg)',
                  color: 'var(--gb-cyan)',
                }}
              >
                ×{optimismRatio.toFixed(2)} 乐观偏差系数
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
            className="relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors"
            style={{
              backgroundColor: params.applyCognitiveCalibration
                ? 'var(--gb-slider-fill)'
                : 'var(--gb-border-strong)',
            }}
          >
            <span
              className={cn(
                'inline-block h-4 w-4 rounded-full transition-transform',
                params.applyCognitiveCalibration
                  ? 'translate-x-4'
                  : 'translate-x-0',
              )}
              style={{ backgroundColor: 'var(--gb-bg)' }}
            />
          </button>
        </div>

        {/* X-Ray Glass Hood Telemetry Strip (ONLY revealed when xray === true) */}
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
                className="gb-xray-panel mt-4 flex flex-col gap-3 p-4 text-xs"
              >
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                  <span style={{ color: 'var(--gb-text)' }}>
                    CP-SAT {simulation.solverStatus}
                  </span>
                  <span style={{ color: 'var(--gb-text-secondary)' }}>
                    solveTimeMs:{' '}
                    <AnimatedNumber
                      value={simulation.solveTimeMs}
                      format={(n) => `${Math.max(1, Math.round(n))}ms`}
                    />
                  </span>
                  <span style={{ color: 'var(--gb-text-secondary)' }}>
                    optimalityGap: {(simulation.optimalityGap * 100).toFixed(1)}%
                  </span>
                  <span style={{ color: 'var(--gb-text-secondary)' }}>
                    sourceVersion: {simulation.sourceVersion}
                  </span>
                  {simulation.verificationTrace && (
                    <span style={{ color: 'var(--gb-cyan)' }}>
                      depth={simulation.verificationTrace.depth} (
                      {simulation.verificationTrace.roundsRun} rounds)
                    </span>
                  )}
                </div>

                {simulation.bindingConstraints.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className="text-[11px]"
                      style={{ color: 'var(--gb-text-muted)' }}
                    >
                      bindingConstraints:
                    </span>
                    {simulation.bindingConstraints.map((bc) => (
                      <span
                        key={bc.id}
                        title={bc.label}
                        className="rounded border px-1.5 py-0.5 text-[10px]"
                        style={{
                          borderColor: 'var(--gb-border)',
                          backgroundColor: 'var(--gb-surface)',
                          color: 'var(--gb-text-secondary)',
                        }}
                      >
                        {bc.id}
                      </span>
                    ))}
                  </div>
                )}

                {simulation.verificationTrace &&
                  simulation.verificationTrace.constraintProofs.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="text-[11px]"
                        style={{ color: 'var(--gb-text-muted)' }}
                      >
                        constraintProofs:
                      </span>
                      {simulation.verificationTrace.constraintProofs.map(
                        (proof) => {
                          const tone = getConstraintProofTone(proof.status);
                          return (
                            <span
                              key={proof.rule}
                              className="inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[10px]"
                              style={{
                                borderColor: 'var(--gb-border)',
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
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs"
          style={{
            backgroundColor: 'var(--gb-emerald-soft)',
            borderColor:
              'color-mix(in oklch, var(--gb-emerald) 34%, var(--gb-border))',
          }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <Check
              className="h-4 w-4 shrink-0"
              style={{ color: 'var(--gb-emerald)' }}
            />
            <span
              className="font-medium"
              style={{ color: 'var(--gb-text)' }}
            >
              {justRecoveredFromMus
                ? '排期冲突已解除，任务已重新对齐到可行区间'
                : `当前已临时放宽 ${params.relaxedAssumptions.length} 项约束`}
            </span>
          </div>
          <button
            type="button"
            onClick={handleResetRelaxations}
            className="gb-btn-ghost px-2.5 py-1 text-xs"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>恢复原始约束</span>
          </button>
        </div>
      )}

      {/* Graceful Real-API Degraded Fallback Status Banner */}
      {!demoMode && simulation?._degradedFallback && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-4 py-2.5 text-xs"
          style={{
            backgroundColor: 'var(--gb-amber-soft)',
            borderColor:
              'color-mix(in oklch, var(--gb-amber) 36%, var(--gb-border))',
            color: 'var(--gb-amber)',
          }}
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              实时接口暂不可达，已优雅回退至演示数据 · 可重试
              {simulation._degradedReason
                ? `（${simulation._degradedReason}）`
                : ''}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void runSimulation(params)}
            className="gb-btn-ghost px-2.5 py-1 text-xs"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>重试连接</span>
          </button>
        </div>
      )}

      {/* Error Banner */}
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs"
          style={{
            backgroundColor: 'var(--gb-crimson-soft)',
            borderColor:
              'color-mix(in oklch, var(--gb-crimson) 38%, var(--gb-border))',
            color: 'var(--gb-crimson)',
          }}
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void runSimulation(params)}
            className="gb-btn-ghost px-2.5 py-1 text-xs"
          >
            重试求解
          </button>
        </div>
      )}

      {/* 2. WEEKLY LOAD DISTRIBUTION (Flat Single-Frame Strip) */}
      {simulation && simulation.weeklyLoad.length > 0 && (
        <section aria-label="周负荷分布" className="gb-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <h3
                className="text-sm font-semibold tracking-tight"
                style={{ color: 'var(--gb-text)' }}
              >
                周负荷分布
              </h3>
              <span
                className="gb-nums text-xs"
                style={{ color: 'var(--gb-text-muted)' }}
              >
                每周上限 {(simulation.weeklyCapacityMinutes / 60).toFixed(1)}h（
                {simulation.weeklyCapacityMinutes} 分钟）
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[11px]">
              <span
                className="inline-flex items-center gap-1.5"
                style={{ color: 'var(--gb-text-muted)' }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: 'var(--gb-emerald)' }}
                />
                充裕
              </span>
              <span
                className="inline-flex items-center gap-1.5"
                style={{ color: 'var(--gb-text-muted)' }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: 'var(--gb-amber)' }}
                />
                偏紧
              </span>
              <span
                className="inline-flex items-center gap-1.5"
                style={{ color: 'var(--gb-text-muted)' }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: 'var(--gb-crimson)' }}
                />
                超载
              </span>
            </div>
          </div>

          <div
            className="mt-4 grid gap-4"
            style={{
              gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
            }}
          >
            {simulation.weeklyLoad.map((week, idx) => {
              const levelMeta = getLoadLevelMeta(week.level);
              const pct = Math.round(week.ratio * 100);
              const barWidthPct = Math.min(
                100,
                Math.round((week.ratio / 1.25) * 100),
              );
              const overflowMin = Math.max(
                0,
                week.plannedMinutes - week.capacityMinutes,
              );

              return (
                <div key={week.weekStart} className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span
                      className="gb-nums font-medium"
                      style={{ color: 'var(--gb-text)' }}
                    >
                      第 {idx + 1} 周 · {formatShortDate(week.weekStart)}
                    </span>
                    <span
                      className="gb-nums text-[11px] font-medium"
                      style={{ color: levelMeta.colorVar }}
                    >
                      {pct}%{overflowMin > 0 ? ` (+${overflowMin}m)` : ''}
                    </span>
                  </div>

                  <div
                    className="relative h-1.5 w-full overflow-hidden rounded-full"
                    style={{ backgroundColor: 'var(--gb-track-bg)' }}
                  >
                    <motion.div
                      className="h-full rounded-full"
                      initial={false}
                      animate={{ width: `${barWidthPct}%` }}
                      transition={{
                        type: 'spring',
                        stiffness: 320,
                        damping: 32,
                      }}
                      style={{ backgroundColor: levelMeta.colorVar }}
                    />
                    <div
                      aria-hidden="true"
                      title="100% 周容量上限"
                      className="absolute inset-y-0 w-px"
                      style={{
                        left: '80%',
                        backgroundColor: 'var(--gb-border-strong)',
                      }}
                    />
                  </div>

                  <div
                    className="gb-nums flex items-center justify-between text-[11px]"
                    style={{ color: 'var(--gb-text-muted)' }}
                  >
                    <span>
                      {week.plannedMinutes} / {week.capacityMinutes} 分钟
                    </span>
                    <span>{levelMeta.label}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 3. CONFLICT CAUSAL X-RAY vs 3 CLEAN PARETO CARDS + ECHARTS + TASK LANES */}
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
            {/* 3A. 3 Clean Pareto Plan Cards + ECharts Pareto Chart (Container-Width Aware) */}
            <div
              className="grid gap-6"
              style={{
                gridTemplateColumns: isWideContainer
                  ? 'minmax(0, 7fr) minmax(0, 5fr)'
                  : 'minmax(0, 1fr)',
              }}
            >
              <LayoutGroup id="chrono-pareto-cards">
                <div
                  className="grid gap-4"
                  style={{
                    gridTemplateColumns:
                      'repeat(auto-fit, minmax(195px, 1fr))',
                  }}
                >
                  {simulation.variants.map((variant) => {
                    const meta = getVariantMeta(variant.key);
                    const VariantIcon = meta.icon;
                    const displayLabel = variant.label?.trim() || meta.humanLabel;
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
                        className="gb-card flex min-w-0 cursor-pointer flex-col justify-between p-5 text-left transition-colors"
                        style={{
                          backgroundColor: isSelected
                            ? 'var(--gb-surface-elevated)'
                            : 'var(--gb-surface)',
                          borderColor: isSelected
                            ? 'var(--gb-border-strong)'
                            : isHovered
                              ? 'var(--gb-border-strong)'
                              : 'var(--gb-border)',
                          boxShadow: isSelected
                            ? `inset 0 2px 0 0 ${meta.accentVar}`
                            : 'none',
                        }}
                      >
                        <div>
                          {/* Header */}
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <VariantIcon
                                className="h-4 w-4 shrink-0"
                                style={{ color: meta.accentVar }}
                              />
                              <span
                                className="whitespace-nowrap text-sm font-semibold tracking-tight"
                                style={{ color: 'var(--gb-text)' }}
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
                                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium"
                                style={{
                                  backgroundColor: meta.softVar,
                                  color: meta.accentVar,
                                }}
                              >
                                <Check className="h-3 w-3" />
                                已选
                              </motion.span>
                            )}
                          </div>

                          <p
                            className="mt-2.5 text-xs leading-relaxed"
                            style={{ color: 'var(--gb-text-secondary)' }}
                          >
                            {variant.summary}
                          </p>

                          {/* Flat Key Metrics (Zero Nested Boxes) */}
                          <dl
                            className="mt-4 space-y-2 border-t pt-3.5 text-xs"
                            style={{ borderColor: 'var(--gb-border)' }}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <dt style={{ color: 'var(--gb-text-muted)' }}>
                                预计完工日
                              </dt>
                              <dd
                                className="gb-nums font-medium"
                                style={{ color: 'var(--gb-text)' }}
                              >
                                {variant.estimatedFinishDate || '待定'}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <dt style={{ color: 'var(--gb-text-muted)' }}>
                                周峰值时长
                              </dt>
                              <dd
                                className="gb-nums font-medium"
                                style={{ color: 'var(--gb-text)' }}
                              >
                                {(variant.peakWeeklyMinutes / 60).toFixed(1)}h（
                                {variant.peakWeeklyMinutes}m）
                              </dd>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <dt style={{ color: 'var(--gb-text-muted)' }}>
                                缓冲余量
                              </dt>
                              <dd
                                className="gb-nums font-medium"
                                style={{ color: 'var(--gb-emerald)' }}
                              >
                                {variant.bufferDays} 天
                              </dd>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <dt style={{ color: 'var(--gb-text-muted)' }}>
                                调整项数
                              </dt>
                              <dd
                                className="gb-nums font-medium"
                                style={{ color: 'var(--gb-text)' }}
                              >
                                {variant.changedTaskCount} 项
                              </dd>
                            </div>
                          </dl>
                        </div>

                        <div
                          className="mt-4 flex items-center justify-between border-t pt-3 text-[11px]"
                          style={{
                            borderColor: 'var(--gb-border)',
                            color: 'var(--gb-text-muted)',
                          }}
                        >
                          <span className="inline-flex items-center gap-1">
                            <Lock className="h-3.5 w-3.5" />
                            <span>保留 {lockedCount} 项已完成</span>
                          </span>
                          <span
                            style={{
                              color: isSelected
                                ? 'var(--gb-text)'
                                : 'var(--gb-text-muted)',
                            }}
                          >
                            {isSelected ? '当前方案' : '切换'}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </LayoutGroup>

              <div className="min-w-0">
                <ParetoFrontierChart
                  variants={simulation.variants}
                  selectedVariantKey={selectedVariantKey}
                  hoveredVariantKey={hoveredVariantKey}
                  onSelectVariant={setSelectedVariantKey}
                  onHoverVariant={setHoveredVariantKey}
                />
              </div>
            </div>

            {/* 3B. MOTION layoutId SPRING-MAGNET TASK LANES (Honest Empty State if 0 tasks) */}
            <section
              aria-label="按周任务排程预览"
              className="gb-card p-5 sm:p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h3
                    className="text-sm font-semibold tracking-tight"
                    style={{ color: 'var(--gb-text)' }}
                  >
                    按周任务排程预览
                  </h3>
                  {previewVariant && (
                    <span
                      className="rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
                      style={{
                        borderColor: 'var(--gb-border)',
                        backgroundColor: 'var(--gb-surface-subtle)',
                        color: 'var(--gb-text-secondary)',
                      }}
                    >
                      {isPreviewHoveringOther
                        ? `预览：${previewVariantDisplayLabel}（对比 ${activeVariantDisplayLabel}）`
                        : `当前方案：${previewVariantDisplayLabel}`}
                    </span>
                  )}
                </div>

                <div
                  className="flex flex-wrap items-center gap-3 text-[11px]"
                  style={{ color: 'var(--gb-text-muted)' }}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="inline-block h-2.5 w-3.5 rounded border border-dashed"
                      style={{ borderColor: 'var(--gb-violet)' }}
                    />
                    原排期位置
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Lock className="h-3.5 w-3.5" />
                    已完成锁定
                  </span>
                </div>
              </div>

              {!previewVariant || previewVariant.tasks.length === 0 ? (
                <div
                  data-testid="chronosim-empty-tasks"
                  className="mt-5 flex flex-col items-center justify-center gap-2 border-t py-10 text-center"
                  style={{ borderColor: 'var(--gb-border)' }}
                >
                  <Calendar
                    className="h-4 w-4"
                    style={{ color: 'var(--gb-text-muted)' }}
                  />
                  <p
                    className="text-sm font-medium"
                    style={{ color: 'var(--gb-text-secondary)' }}
                  >
                    当前目标暂无待排程任务
                  </p>
                  <p
                    className="text-xs"
                    style={{ color: 'var(--gb-text-muted)' }}
                  >
                    先为该目标拆解任务后，即可在此实时推演不同排期方案。
                  </p>
                </div>
              ) : (
                <LayoutGroup id="chrono-sim-lane">
                  <div
                    className="mt-4 grid gap-4 border-t pt-4"
                    style={{
                      borderColor: 'var(--gb-border)',
                      gridTemplateColumns:
                        'repeat(auto-fit, minmax(215px, 1fr))',
                    }}
                  >
                    {laneColumns.map((col) => {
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

                      return (
                        <div
                          key={col.weekStart}
                          className="flex flex-col gap-2.5"
                        >
                          <div
                            className="gb-nums flex items-center justify-between border-b pb-2 text-xs"
                            style={{ borderColor: 'var(--gb-border)' }}
                          >
                            <span
                              className="font-medium"
                              style={{ color: 'var(--gb-text)' }}
                            >
                              {col.label}
                            </span>
                            <span style={{ color: colMeta.colorVar }}>
                              {col.plannedMinutes}m
                            </span>
                          </div>

                          <div className="flex min-h-[108px] flex-col gap-2">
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
                                  className="rounded-lg border p-3"
                                  style={{
                                    backgroundColor: 'var(--gb-surface-subtle)',
                                    borderColor: isHoverDiff
                                      ? 'color-mix(in oklch, var(--gb-violet) 54%, var(--gb-border))'
                                      : task.lockedKeep
                                        ? 'color-mix(in oklch, var(--gb-emerald) 34%, var(--gb-border))'
                                        : isMoved
                                          ? 'var(--gb-border-strong)'
                                          : 'var(--gb-border)',
                                  }}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <span
                                      className="line-clamp-2 text-xs font-medium leading-snug"
                                      style={{ color: 'var(--gb-text)' }}
                                    >
                                      {task.title}
                                    </span>
                                    <span
                                      className="gb-nums shrink-0 text-[11px]"
                                      style={{
                                        color: 'var(--gb-text-secondary)',
                                      }}
                                    >
                                      {task.newMinutes}m
                                    </span>
                                  </div>

                                  <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
                                    <span
                                      className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                                      style={{
                                        backgroundColor: statusInfo.softVar,
                                        color: statusInfo.colorVar,
                                      }}
                                    >
                                      {statusInfo.text}
                                    </span>

                                    {task.lockedKeep ? (
                                      <span
                                        className="inline-flex items-center gap-1 text-[10px] font-medium"
                                        style={{ color: 'var(--gb-emerald)' }}
                                      >
                                        <Lock className="h-3 w-3" />
                                        <span>已完成锁定</span>
                                      </span>
                                    ) : (
                                      <span
                                        className="gb-nums text-[11px]"
                                        style={{ color: 'var(--gb-text-muted)' }}
                                      >
                                        {formatShortDate(task.newDueDate)}
                                      </span>
                                    )}
                                  </div>

                                  {(isMoved || isMinutesChanged) &&
                                    !task.lockedKeep && (
                                      <div
                                        className="gb-nums mt-2 flex flex-wrap items-center justify-between gap-1 border-t pt-1.5 text-[10px]"
                                        style={{
                                          borderColor: 'var(--gb-border)',
                                          color: 'var(--gb-text-secondary)',
                                        }}
                                      >
                                        <span>
                                          {isMoved
                                            ? `${formatShortDate(task.oldDueDate)} → ${formatShortDate(task.newDueDate)}${dayDelta !== 0 ? ` (${dayDelta > 0 ? `+${dayDelta}` : dayDelta}d)` : ''}`
                                            : '日期不变'}
                                        </span>
                                        {isMinutesChanged && (
                                          <span>
                                            {task.oldMinutes}m → {task.newMinutes}m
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
                                animate={{ opacity: 0.78 }}
                                className="rounded-lg border border-dashed px-3 py-2"
                                style={{
                                  borderColor:
                                    'color-mix(in oklch, var(--gb-violet) 42%, var(--gb-border))',
                                }}
                              >
                                <div
                                  className="truncate text-[11px]"
                                  style={{ color: 'var(--gb-text-secondary)' }}
                                >
                                  原排期 · {ghost.title}
                                </div>
                                <div
                                  className="gb-nums mt-0.5 text-[10px]"
                                  style={{ color: 'var(--gb-text-muted)' }}
                                >
                                  {formatShortDate(ghost.oldDueDate)} →{' '}
                                  {formatShortDate(ghost.newDueDate)}
                                </div>
                              </motion.div>
                            ))}

                            {colTasks.length === 0 &&
                              ghostOrigins.length === 0 && (
                                <div
                                  className="flex flex-1 items-center justify-center rounded-lg border border-dashed py-6 text-xs"
                                  style={{
                                    borderColor: 'var(--gb-border)',
                                    color: 'var(--gb-text-muted)',
                                  }}
                                >
                                  本周留白缓冲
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
              className="gb-card flex flex-col items-center justify-center gap-2 p-10 text-center"
            >
              <Calendar
                className="h-4 w-4"
                style={{ color: 'var(--gb-text-muted)' }}
              />
              <p
                className="text-sm font-medium"
                style={{ color: 'var(--gb-text-secondary)' }}
              >
                当前目标暂无待排程任务
              </p>
              <p
                className="text-xs"
                style={{ color: 'var(--gb-text-muted)' }}
              >
                添加任务后，即可在此通过推演滑块生成并对比排期方案。
              </p>
            </motion.section>
          )
        )}
      </AnimatePresence>

      {/* 4. MIST-WHITE PRIMARY CTA FOOTER */}
      <footer className="gb-card flex flex-wrap items-center justify-between gap-4 px-5 py-4">
        <div className="min-w-0 flex-1">
          {isInfeasible ? (
            <p
              className="text-xs font-medium"
              style={{ color: 'var(--gb-crimson)' }}
            >
              当前排期存在冲突，请先在上方冲突透视区点击「一键帮我解套」或放宽约束。
            </p>
          ) : activeVariant ? (
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  className="font-semibold"
                  style={{ color: 'var(--gb-text)' }}
                >
                  已选方案：{activeVariantDisplayLabel}
                </span>
                <span
                  className="gb-nums"
                  style={{ color: 'var(--gb-text-secondary)' }}
                >
                  预计 {activeVariant.estimatedFinishDate} 完工 · 周峰值{' '}
                  {activeVariant.peakWeeklyMinutes} 分钟 · 调整{' '}
                  {activeVariant.changedTaskCount} 项
                </span>
              </div>
              <p
                className="mt-1 text-xs"
                style={{ color: 'var(--gb-text-muted)' }}
              >
                沙盘推演不会改动现有计划；锁定后将生成待审提案并跳转至变更确认页。
              </p>
            </div>
          ) : (
            <p
              className="text-xs"
              style={{ color: 'var(--gb-text-muted)' }}
            >
              {isLoading ? '正在计算排期方案…' : '当前目标暂无可锁定的排期方案'}
            </p>
          )}

          {submitError && (
            <div
              role="alert"
              className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs font-medium"
              style={{
                backgroundColor:
                  submitError.kind === 'validation'
                    ? 'var(--gb-amber-soft)'
                    : 'var(--gb-crimson-soft)',
                borderColor:
                  submitError.kind === 'validation'
                    ? 'color-mix(in oklch, var(--gb-amber) 38%, var(--gb-border))'
                    : 'color-mix(in oklch, var(--gb-crimson) 38%, var(--gb-border))',
                color:
                  submitError.kind === 'validation'
                    ? 'var(--gb-amber)'
                    : 'var(--gb-crimson)',
              }}
            >
              <span className="flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{submitError.message}</span>
              </span>
              {submitError.kind === 'conflict' && (
                <button
                  type="button"
                  onClick={() => {
                    setSubmitError(null);
                    void runSimulation(params);
                  }}
                  className="gb-btn-ghost px-2.5 py-1 text-xs"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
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
              className="gb-nums inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs"
              style={{
                backgroundColor: 'var(--gb-emerald-soft)',
                borderColor:
                  'color-mix(in oklch, var(--gb-emerald) 38%, var(--gb-border))',
                color: 'var(--gb-emerald)',
              }}
            >
              <Check className="h-4 w-4" />
              <span>已生成提案 {createdProposal.proposalId}</span>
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
            className="gb-btn-mist px-4 py-2 text-xs"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>正在生成提案…</span>
              </>
            ) : (
              <>
                <Lock className="h-4 w-4" />
                <span>锁定该方案</span>
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </div>
      </footer>
    </div>
  );
}
