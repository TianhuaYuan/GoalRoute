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
  CalendarDays,
  CheckCircle2,
  Clock,
  Cpu,
  Flame,
  Gauge,
  Loader2,
  Lock,
  RotateCcw,
  Scale,
  ShieldCheck,
  Sliders,
  Sparkles,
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

export interface ChronoSimSandboxProps {
  goalId: string;
  demoMode?: boolean;
  onProposalCreated?: (proposal: GlassboxProposalDto) => void;
  onSimulationChange?: (response: SimulateParetoResponse) => void;
  className?: string;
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

const SLIDER_DEBOUNCE_MS = 250;
const UNSCHEDULED_LANE_KEY = '__unscheduled__';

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
  newDate: string | null | undefined
): number {
  if (!oldDate || !newDate) return 0;
  const a = dayjs(oldDate);
  const b = dayjs(newDate);
  if (!a.isValid() || !b.isValid()) return 0;
  return b.diff(a, 'day');
}

function getVariantVisuals(key: ParetoVariantKey): {
  accentVar: string;
  softVar: string;
  glowVar: string;
  badgeText: string;
  icon: typeof ShieldCheck;
} {
  switch (key) {
    case 'conservative':
      return {
        accentVar: 'var(--gb-emerald)',
        softVar: 'var(--gb-emerald-soft)',
        glowVar: 'var(--gb-shadow-glow-emerald)',
        badgeText: '稳健低峰',
        icon: ShieldCheck,
      };
    case 'balanced':
      return {
        accentVar: 'var(--gb-cyan)',
        softVar: 'var(--gb-cyan-soft)',
        glowVar: 'var(--gb-shadow-glow-cyan)',
        badgeText: '推荐平衡',
        icon: Scale,
      };
    case 'sprint':
    case 'aggressive':
    default:
      return {
        accentVar: 'var(--gb-amber)',
        softVar: 'var(--gb-amber-soft)',
        glowVar: 'var(--gb-shadow-glow-amber)',
        badgeText: '极限前置',
        icon: Flame,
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
        label: '超载熔断',
        colorVar: 'var(--gb-crimson)',
        softVar: 'var(--gb-crimson-soft)',
      };
    case 'warning':
      return {
        label: '警戒高载',
        colorVar: 'var(--gb-amber)',
        softVar: 'var(--gb-amber-soft)',
      };
    case 'ok':
    case 'safe':
    default:
      return {
        label: '容量充裕',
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
  if (gbTheme === 'auto' && typeof document !== 'undefined') {
    const root = document.documentElement;
    const isDarkHost =
      root.classList.contains('dark') ||
      root.getAttribute('data-theme') === 'dark';
    return !isDarkHost;
  }
  return false;
}

function resolveChartPalette(el: HTMLElement | null): ThemeChartPalette {
  if (isLightStudioTheme(el)) {
    return {
      text: '#0f172a',
      textMuted: '#475569',
      border: 'rgba(15, 23, 42, 0.12)',
      surfaceElevated: '#ffffff',
      cyan: '#0369a1',
      cyanAreaTop: 'rgba(3, 105, 161, 0.16)',
      cyanAreaBottom: 'rgba(3, 105, 161, 0.01)',
      emerald: '#047857',
      amber: '#b45309',
    };
  }
  return {
    text: '#f3f5f9',
    textMuted: '#8d96ab',
    border: 'rgba(255, 255, 255, 0.12)',
    surfaceElevated: '#161923',
    cyan: '#22d3ee',
    cyanAreaTop: 'rgba(34, 211, 238, 0.18)',
    cyanAreaBottom: 'rgba(34, 211, 238, 0.01)',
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
    shadowBlur: number;
    shadowColor: string;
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
    if (
      typeof navigator !== 'undefined' &&
      navigator.userAgent.includes('jsdom')
    ) {
      return;
    }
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

        return {
          name: variant.label,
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
            shadowBlur: isActive ? 18 : 8,
            shadowColor: color,
          },
        };
      });

      const lineCoords = points.map((p) => [p.value[0], p.value[1]]);
      const maxX = Math.max(...points.map((p) => p.value[0]), 6);
      const minY = Math.max(
        0,
        Math.floor(
          (Math.min(...points.map((p) => p.value[1])) - 45) / 30
        ) * 30
      );
      const maxY =
        Math.ceil((Math.max(...points.map((p) => p.value[1])) + 50) / 30) * 30;

      const option: EChartsOption = {
        animationDuration: 360,
        animationEasing: 'cubicOut',
        backgroundColor: 'transparent',
        grid: {
          top: 34,
          right: 26,
          bottom: 42,
          left: 56,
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
              `峰值周负荷: <b>${d.peakWeeklyMinutes}m</b><br/>`,
              `缓冲余量: <b>${d.bufferDays} 天</b><br/>`,
              `风险指数: <b>${d.riskScore}/100</b>`,
              `</div>`,
            ].join('');
          },
        },
        xAxis: {
          type: 'value',
          name: '预计完工日期',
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
          axisLabel: {
            color: palette.textMuted,
            fontSize: 10,
            formatter: (val: number) => {
              if (!baseTs.isValid() || val < 0) return '';
              return baseTs.add(Math.round(val), 'day').format('MM/DD');
            },
          },
        },
        yAxis: {
          type: 'value',
          name: '峰值周负荷(m)',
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
            name: '帕累托包络线',
            type: 'line',
            smooth: 0.35,
            showSymbol: false,
            silent: true,
            data: lineCoords,
            lineStyle: {
              width: 2.2,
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
            name: 'Pareto 方案',
            type: 'scatter',
            data: points,
            symbolSize: (val: number[]) => {
              const risk = val[2] ?? 30;
              return Math.max(18, Math.min(34, 16 + risk * 0.22));
            },
            label: {
              show: true,
              position: 'top',
              distance: 8,
              color: palette.text,
              fontSize: 11,
              fontWeight: 600,
              formatter: (params: unknown) => {
                const p = params as { data?: Partial<ParetoPointDatum> };
                return p.data?.name ?? '';
              },
            },
            emphasis: {
              scale: 1.18,
            },
          },
        ],
      };

      chart.setOption(option, true);
    } catch {
      // Gracefully skip ECharts rendering in restricted/headless canvas environments
    }
  }, [sortedVariants, selectedVariantKey, hoveredVariantKey, themeRevision]);

  useEffect(() => {
    if (
      typeof navigator !== 'undefined' &&
      navigator.userAgent.includes('jsdom')
    ) {
      return;
    }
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
    <div className="gb-card flex h-full flex-col justify-between p-4 sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="gb-eyebrow">帕累托前沿权衡图 · PARETO FRONTIER</h3>
          <p
            className="mt-1 text-[11px]"
            style={{ color: 'var(--gb-text-muted, #6c7385)' }}
          >
            完工日期 × 峰值周负荷 × 气泡面积代表风险指数
          </p>
        </div>
        <span
          className="gb-nums shrink-0 rounded-full border px-2 py-0.5 text-[10px]"
          style={{
            backgroundColor: 'var(--gb-surface-elevated, #161923)',
            borderColor: 'var(--gb-border, rgba(255,255,255,0.08))',
            color: 'var(--gb-text-secondary, #a1a8b8)',
          }}
        >
          非支配前沿 {variants.length} 解
        </span>
      </div>

      {/* ECharts Canvas Container (min-h-[280px] for crisp chart legibility) */}
      <div
        ref={containerRef}
        role="img"
        aria-label="帕累托前沿权衡图"
        className="mt-2 h-[280px] min-h-[280px] w-full"
      />

      {/* Accessible Interactive Legend & Summary */}
      <div
        className="mt-2 grid grid-cols-3 gap-2 border-t pt-3"
        style={{ borderColor: 'var(--gb-border, rgba(255,255,255,0.08))' }}
      >
        {sortedVariants.map((variant) => {
          const vis = getVariantVisuals(variant.key);
          const isSelected = variant.key === selectedVariantKey;
          const isHovered = variant.key === hoveredVariantKey;
          return (
            <button
              key={variant.key}
              type="button"
              onClick={() => onSelectVariant(variant.key)}
              onMouseEnter={() => onHoverVariant(variant.key)}
              onMouseLeave={() => onHoverVariant(null)}
              className="flex cursor-pointer flex-col rounded-lg border px-2.5 py-1.5 text-left transition-all"
              style={{
                backgroundColor:
                  isSelected || isHovered
                    ? vis.softVar
                    : 'var(--gb-surface-subtle, #12151f)',
                borderColor: isSelected
                  ? `color-mix(in oklab, ${vis.accentVar} 56%, transparent)`
                  : 'var(--gb-border, rgba(255,255,255,0.08))',
              }}
            >
              <div className="flex items-center gap-1.5">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: vis.accentVar }}
                />
                <span
                  className="truncate text-[11px] font-semibold"
                  style={{ color: 'var(--gb-text, #f3f5f9)' }}
                >
                  {variant.label}
                </span>
              </div>
              <div
                className="gb-nums mt-1 flex items-center justify-between text-[10px]"
                style={{ color: 'var(--gb-text-muted, #6c7385)' }}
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
  goalId,
  demoMode = true,
  onProposalCreated,
  onSimulationChange,
  className,
}: ChronoSimSandboxProps) {
  const weeklySliderId = useId();
  const ddlSliderId = useId();
  const dailyCapSliderId = useId();

  const [params, setParams] = useState<SimulateParetoRequest>(DEFAULT_PARAMS);
  const [simulation, setSimulation] = useState<SimulateParetoResponse | null>(
    null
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
        const res = await simulatePareto(goalId, requestBody, {
          demoMode,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;

        const recovered =
          wasInfeasibleRef.current && res.solverStatus !== 'INFEASIBLE';
        wasInfeasibleRef.current = res.solverStatus === 'INFEASIBLE';
        setJustRecoveredFromMus(recovered);

        setSimulation(res);
        setSelectedVariantKey((prev) => {
          if (res.variants.some((v) => v.key === prev)) return prev;
          if (res.variants.some((v) => v.key === 'balanced')) return 'balanced';
          return res.variants[0]?.key ?? prev;
        });
        onSimulationChangeRef.current?.(res);
      } catch (err) {
        if (controller.signal.aborted) return;
        const message =
          err instanceof Error ? err.message : '求解器沙盘推演失败，请重试';
        setError(message);
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    },
    [goalId, demoMode]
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
    [runSimulation]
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
      immediate: boolean
    ) => {
      setCreatedProposal(null);
      setSubmitError(null);
      setParams((prev) => {
        const next = updater(prev);
        scheduleSolve(next, immediate);
        return next;
      });
    },
    [scheduleSolve]
  );

  const handleTriggerStressTest = useCallback(() => {
    setHoveredVariantKey(null);
    updateParams(
      (prev) => ({
        ...prev,
        ...STRESS_TEST_PARAMS,
      }),
      true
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
    [updateParams]
  );

  const handleApplyCounterfactual = useCallback(
    (counterfactual: MusCounterfactual) => {
      updateParams((prev) => {
        const merged = Array.from(
          new Set([
            ...prev.relaxedAssumptions,
            ...counterfactual.relaxedAssumptions,
          ])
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
    [updateParams]
  );

  const handleResetRelaxations = useCallback(() => {
    updateParams((prev) => ({ ...prev, relaxedAssumptions: [] }), true);
  }, [updateParams]);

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
        (v) => v.key === hoveredVariantKey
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
    if (!simulation || !previewVariant) return [];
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
        label: `W${idx + 1} · ${formatShortDate(weekStart)} 周`,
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
      const proposal = await createProposalFromSimulation(
        goalId,
        {
          sourceVersion: simulation.sourceVersion,
          variantKey: activeVariant.key,
          summary: `${activeVariant.label}：${activeVariant.summary}`,
          tasks: activeVariant.tasks,
        },
        { demoMode }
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
            ? '该方案与当前正式计划无实质差异，请切换其他帕累托方案或微调滑块后再锁定。'
            : err.violations[0]?.message
              ? `方案校验未通过：${err.violations[0].message}`
              : err.message,
        });
      } else if (err instanceof GlassboxConflictError) {
        setSubmitError({
          kind: 'conflict',
          message:
            '目标正式计划版本已发生并发变更（409 SOURCE_VERSION_CONFLICT），请先重新推演同步最新基线后再锁定。',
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
  const statusStyle = useMemo(() => {
    switch (solverStatus) {
      case 'INFEASIBLE':
        return {
          label: 'INFEASIBLE',
          cn: '硬约束冲突',
          colorVar: 'var(--gb-crimson, #f87171)',
          softVar: 'var(--gb-crimson-soft, rgba(248,113,113,0.14))',
        };
      case 'FEASIBLE':
        return {
          label: 'FEASIBLE',
          cn: '可行解',
          colorVar: 'var(--gb-cyan, #22d3ee)',
          softVar: 'var(--gb-cyan-soft, rgba(34,211,238,0.13))',
        };
      case 'OPTIMAL':
      default:
        return {
          label: 'OPTIMAL',
          cn: '全局最优',
          colorVar: 'var(--gb-emerald, #34d399)',
          softVar: 'var(--gb-emerald-soft, rgba(52,211,153,0.13))',
        };
    }
  }, [solverStatus]);

  const optimismRatio = simulation?.optimismRatio ?? 1.38;
  const calibrationApplied =
    simulation?.calibrationApplied ?? params.applyCognitiveCalibration;
  const isInfeasible =
    simulation?.solverStatus === 'INFEASIBLE' && simulation.conflict !== null;
  const isPreviewHoveringOther =
    hoveredVariantKey !== null &&
    hoveredVariantKey !== selectedVariantKey &&
    previewVariant !== null &&
    activeVariant !== null;

  const weeklyDelta =
    params.weeklyAvailableMinutes - DEFAULT_PARAMS.weeklyAvailableMinutes;
  const dailyDelta = params.dailyCapMinutes - DEFAULT_PARAMS.dailyCapMinutes;

  const laneGridClass =
    laneColumns.length <= 4
      ? 'grid-cols-1 md:grid-cols-2 xl:grid-cols-4'
      : laneColumns.length === 5
        ? 'grid-cols-1 md:grid-cols-3 xl:grid-cols-5'
        : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3';

  return (
    <div
      data-testid="chrono-sim-sandbox"
      className={cn('flex flex-col gap-4', className)}
    >
      {/* 1. TOP TELEMETRY COMMAND BAR */}
      <header
        className="gb-card flex flex-wrap items-center justify-between gap-3 px-4 py-3"
        style={{
          borderColor: isInfeasible
            ? 'color-mix(in oklab, var(--gb-crimson, #f87171) 48%, transparent)'
            : 'var(--gb-border, rgba(255,255,255,0.08))',
        }}
      >
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Solver Status Pill */}
          <span
            data-testid="solver-status-badge"
            className="gb-nums inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold tracking-wider uppercase"
            style={{
              backgroundColor: statusStyle.softVar,
              borderColor: `color-mix(in oklab, ${statusStyle.colorVar} 46%, transparent)`,
              color: statusStyle.colorVar,
            }}
          >
            <span className="relative flex h-2 w-2">
              {solverStatus === 'INFEASIBLE' && (
                <span
                  className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-75"
                  style={{ backgroundColor: statusStyle.colorVar }}
                />
              )}
              <span
                className="relative inline-flex h-2 w-2 rounded-full"
                style={{ backgroundColor: statusStyle.colorVar }}
              />
            </span>
            <span>{statusStyle.label}</span>
            <span className="font-sans text-[11px] font-medium opacity-85">
              · {statusStyle.cn}
            </span>
          </span>

          {/* Solve Time */}
          <span
            className="gb-nums inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs"
            style={{
              backgroundColor: 'var(--gb-surface-elevated, #161923)',
              borderColor: 'var(--gb-border, rgba(255,255,255,0.08))',
              color: 'var(--gb-text, #f3f5f9)',
            }}
          >
            <Cpu
              className="h-3.5 w-3.5"
              style={{ color: 'var(--gb-cyan, #22d3ee)' }}
            />
            {isLoading && !simulation ? (
              <span>--ms</span>
            ) : (
              <AnimatedNumber
                value={simulation?.solveTimeMs ?? 0}
                format={(n) => `${Math.max(1, Math.round(n))}ms`}
              />
            )}
          </span>

          {/* Optimality Gap */}
          <span
            className="gb-nums inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs"
            style={{
              backgroundColor: 'var(--gb-surface-elevated, #161923)',
              borderColor: 'var(--gb-border, rgba(255,255,255,0.08))',
              color: 'var(--gb-text-secondary, #a1a8b8)',
            }}
          >
            <Gauge className="h-3.5 w-3.5 opacity-80" />
            <span>
              Gap {((simulation?.optimalityGap ?? 0) * 100).toFixed(1)}%
            </span>
          </span>

          {/* Optimism Ratio Badge */}
          <span
            className="gb-nums inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs"
            style={{
              backgroundColor: calibrationApplied
                ? 'var(--gb-violet-soft, rgba(167,139,250,0.14))'
                : 'var(--gb-surface-subtle, #12151f)',
              borderColor: calibrationApplied
                ? 'color-mix(in oklab, var(--gb-violet, #a78bfa) 40%, transparent)'
                : 'var(--gb-border, rgba(255,255,255,0.08))',
              color: calibrationApplied
                ? 'var(--gb-violet, #a78bfa)'
                : 'var(--gb-text-muted, #6c7385)',
            }}
          >
            <Activity className="h-3.5 w-3.5" />
            <span>{optimismRatio.toFixed(2)}x 个人乐观偏差</span>
          </span>

          {simulation?.sourceVersion && (
            <span
              className="gb-nums hidden rounded-md border px-2 py-0.5 text-[11px] sm:inline-flex"
              style={{
                backgroundColor: 'var(--gb-surface-subtle, #12151f)',
                borderColor: 'var(--gb-border, rgba(255,255,255,0.08))',
                color: 'var(--gb-text-muted, #6c7385)',
              }}
            >
              基线 {simulation.sourceVersion}
            </span>
          )}

          {isLoading && (
            <span
              className="gb-nums inline-flex items-center gap-1 text-[11px]"
              style={{ color: 'var(--gb-cyan, #22d3ee)' }}
            >
              <Loader2 className="h-3 w-3 animate-spin" />
              求解中
            </span>
          )}
        </div>

        {/* Quick Preset Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleTriggerStressTest}
            className="gb-shimmer-btn inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold"
            style={{
              backgroundColor: 'var(--gb-crimson-soft, rgba(248,113,113,0.14))',
              borderColor:
                'color-mix(in oklab, var(--gb-crimson, #f87171) 48%, transparent)',
              color: 'var(--gb-crimson, #f87171)',
            }}
          >
            <Zap className="h-3.5 w-3.5" />
            <span>一键压测触发 MUS 冲突</span>
          </button>

          <button
            type="button"
            onClick={handleResetBaseline}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-all hover:opacity-90"
            style={{
              backgroundColor: 'var(--gb-surface-elevated, #161923)',
              borderColor: 'var(--gb-border-strong, rgba(255,255,255,0.16))',
              color: 'var(--gb-text-secondary, #a1a8b8)',
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>重置基线</span>
          </button>
        </div>
      </header>

      {/* 2. FOUR REAL-TIME INTERACTIVE CONTROLS DECK */}
      <section
        aria-label="时间坍缩沙盘实时推演参数"
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
      >
        {/* Control 1: 每周可用时长 */}
        <div className="gb-card flex flex-col justify-between p-4">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={weeklySliderId}
              className="flex items-center gap-1.5 text-xs font-medium"
              style={{ color: 'var(--gb-text-secondary, #a1a8b8)' }}
            >
              <Clock
                className="h-3.5 w-3.5"
                style={{ color: 'var(--gb-cyan, #22d3ee)' }}
              />
              <span>每周可用时长</span>
            </label>
            <span
              className="gb-nums rounded-full border px-2 py-0.5 text-[10px] font-semibold"
              style={{
                backgroundColor:
                  weeklyDelta < 0
                    ? 'var(--gb-crimson-soft, rgba(248,113,113,0.14))'
                    : weeklyDelta > 0
                      ? 'var(--gb-emerald-soft, rgba(52,211,153,0.13))'
                      : 'var(--gb-surface-subtle, #12151f)',
                borderColor: 'var(--gb-border, rgba(255,255,255,0.08))',
                color:
                  weeklyDelta < 0
                    ? 'var(--gb-crimson, #f87171)'
                    : weeklyDelta > 0
                      ? 'var(--gb-emerald, #34d399)'
                      : 'var(--gb-text-muted, #6c7385)',
              }}
            >
              {weeklyDelta === 0
                ? '基线 5.0h'
                : `${weeklyDelta > 0 ? `+${weeklyDelta}` : weeklyDelta}m`}
            </span>
          </div>

          <div className="mt-2.5 flex items-baseline justify-between">
            <div className="flex items-baseline gap-1.5">
              <AnimatedNumber
                value={params.weeklyAvailableMinutes}
                format={(n) => `${Math.round(n)}`}
                className="text-2xl font-semibold tracking-tight text-[var(--gb-text,#f3f5f9)]"
              />
              <span
                className="gb-nums text-xs"
                style={{ color: 'var(--gb-text-muted, #6c7385)' }}
              >
                分钟/周
              </span>
            </div>
            <span
              className="gb-nums text-[11px]"
              style={{ color: 'var(--gb-text-secondary, #a1a8b8)' }}
            >
              {(params.weeklyAvailableMinutes / 60).toFixed(1)}h/wk
            </span>
          </div>

          <div className="mt-3">
            <input
              id={weeklySliderId}
              type="range"
              aria-label="每周可用时长"
              min={120}
              max={600}
              step={15}
              value={params.weeklyAvailableMinutes}
              onChange={(e) => {
                const nextVal = Number(e.target.value);
                updateParams(
                  (prev) => ({ ...prev, weeklyAvailableMinutes: nextVal }),
                  false
                );
              }}
              className="gb-range"
            />
            <div
              className="gb-nums mt-1.5 flex justify-between text-[10px]"
              style={{ color: 'var(--gb-text-muted, #6c7385)' }}
            >
              <span>120m</span>
              <span>300m 基线</span>
              <span>600m</span>
            </div>
          </div>
        </div>

        {/* Control 2: DDL 偏移天数 */}
        <div className="gb-card flex flex-col justify-between p-4">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={ddlSliderId}
              className="flex items-center gap-1.5 text-xs font-medium"
              style={{ color: 'var(--gb-text-secondary, #a1a8b8)' }}
            >
              <CalendarDays
                className="h-3.5 w-3.5"
                style={{ color: 'var(--gb-amber, #fbbf24)' }}
              />
              <span>DDL 偏移天数</span>
            </label>
            <span
              className="gb-nums rounded-full border px-2 py-0.5 text-[10px] font-semibold"
              style={{
                backgroundColor:
                  params.deadlineShiftDays < 0
                    ? 'var(--gb-crimson-soft, rgba(248,113,113,0.14))'
                    : params.deadlineShiftDays > 0
                      ? 'var(--gb-emerald-soft, rgba(52,211,153,0.13))'
                      : 'var(--gb-surface-subtle, #12151f)',
                borderColor: 'var(--gb-border, rgba(255,255,255,0.08))',
                color:
                  params.deadlineShiftDays < 0
                    ? 'var(--gb-crimson, #f87171)'
                    : params.deadlineShiftDays > 0
                      ? 'var(--gb-emerald, #34d399)'
                      : 'var(--gb-text-muted, #6c7385)',
              }}
            >
              {params.deadlineShiftDays < 0
                ? '提前压缩'
                : params.deadlineShiftDays > 0
                  ? '延后缓冲'
                  : '原定截止'}
            </span>
          </div>

          <div className="mt-2.5 flex items-baseline gap-1.5">
            <AnimatedNumber
              value={params.deadlineShiftDays}
              format={(n) => {
                const rounded = Math.round(n);
                return rounded > 0 ? `+${rounded}` : `${rounded}`;
              }}
              className="text-2xl font-semibold tracking-tight text-[var(--gb-text,#f3f5f9)]"
            />
            <span
              className="gb-nums text-xs"
              style={{ color: 'var(--gb-text-muted, #6c7385)' }}
            >
              天
            </span>
          </div>

          <div className="mt-3">
            <input
              id={ddlSliderId}
              type="range"
              aria-label="DDL 偏移天数"
              min={-10}
              max={14}
              step={1}
              value={params.deadlineShiftDays}
              onChange={(e) => {
                const nextVal = Number(e.target.value);
                updateParams(
                  (prev) => ({ ...prev, deadlineShiftDays: nextVal }),
                  false
                );
              }}
              className="gb-range"
            />
            <div
              className="gb-nums mt-1.5 flex justify-between text-[10px]"
              style={{ color: 'var(--gb-text-muted, #6c7385)' }}
            >
              <span>-10天</span>
              <span>0 基线</span>
              <span>+14天</span>
            </div>
          </div>
        </div>

        {/* Control 3: 单日上限 */}
        <div className="gb-card flex flex-col justify-between p-4">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={dailyCapSliderId}
              className="flex items-center gap-1.5 text-xs font-medium"
              style={{ color: 'var(--gb-text-secondary, #a1a8b8)' }}
            >
              <Sliders
                className="h-3.5 w-3.5"
                style={{ color: 'var(--gb-emerald, #34d399)' }}
              />
              <span>单日上限</span>
            </label>
            <span
              className="gb-nums rounded-full border px-2 py-0.5 text-[10px] font-semibold"
              style={{
                backgroundColor:
                  dailyDelta < 0
                    ? 'var(--gb-crimson-soft, rgba(248,113,113,0.14))'
                    : dailyDelta > 0
                      ? 'var(--gb-emerald-soft, rgba(52,211,153,0.13))'
                      : 'var(--gb-surface-subtle, #12151f)',
                borderColor: 'var(--gb-border, rgba(255,255,255,0.08))',
                color:
                  dailyDelta < 0
                    ? 'var(--gb-crimson, #f87171)'
                    : dailyDelta > 0
                      ? 'var(--gb-emerald, #34d399)'
                      : 'var(--gb-text-muted, #6c7385)',
              }}
            >
              {dailyDelta === 0
                ? '基线 2.0h'
                : `${dailyDelta > 0 ? `+${dailyDelta}` : dailyDelta}m`}
            </span>
          </div>

          <div className="mt-2.5 flex items-baseline justify-between">
            <div className="flex items-baseline gap-1.5">
              <AnimatedNumber
                value={params.dailyCapMinutes}
                format={(n) => `${Math.round(n)}`}
                className="text-2xl font-semibold tracking-tight text-[var(--gb-text,#f3f5f9)]"
              />
              <span
                className="gb-nums text-xs"
                style={{ color: 'var(--gb-text-muted, #6c7385)' }}
              >
                分钟/天
              </span>
            </div>
            <span
              className="gb-nums text-[11px]"
              style={{ color: 'var(--gb-text-secondary, #a1a8b8)' }}
            >
              {(params.dailyCapMinutes / 60).toFixed(1)}h/d
            </span>
          </div>

          <div className="mt-3">
            <input
              id={dailyCapSliderId}
              type="range"
              aria-label="单日上限"
              min={60}
              max={240}
              step={15}
              value={params.dailyCapMinutes}
              onChange={(e) => {
                const nextVal = Number(e.target.value);
                updateParams(
                  (prev) => ({ ...prev, dailyCapMinutes: nextVal }),
                  false
                );
              }}
              className="gb-range"
            />
            <div
              className="gb-nums mt-1.5 flex justify-between text-[10px]"
              style={{ color: 'var(--gb-text-muted, #6c7385)' }}
            >
              <span>60m</span>
              <span>120m 基线</span>
              <span>240m</span>
            </div>
          </div>
        </div>

        {/* Control 4: 个人乐观偏差校准 */}
        <div
          className="gb-card flex flex-col justify-between p-4"
          style={{
            borderColor: params.applyCognitiveCalibration
              ? 'color-mix(in oklab, var(--gb-violet, #a78bfa) 40%, var(--gb-border, rgba(255,255,255,0.08)))'
              : 'var(--gb-border, rgba(255,255,255,0.08))',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className="flex items-center gap-1.5 text-xs font-medium"
              style={{ color: 'var(--gb-text-secondary, #a1a8b8)' }}
            >
              <Sparkles
                className="h-3.5 w-3.5"
                style={{ color: 'var(--gb-violet, #a78bfa)' }}
              />
              <span>个人乐观偏差校准</span>
            </span>

            <button
              type="button"
              role="switch"
              aria-checked={params.applyCognitiveCalibration}
              aria-label="个人乐观偏差校准"
              onClick={() => {
                updateParams(
                  (prev) => ({
                    ...prev,
                    applyCognitiveCalibration: !prev.applyCognitiveCalibration,
                  }),
                  true
                );
              }}
              className="relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors"
              style={{
                backgroundColor: params.applyCognitiveCalibration
                  ? 'var(--gb-violet, #a78bfa)'
                  : 'var(--gb-border-strong, rgba(255,255,255,0.18))',
              }}
            >
              <span
                className={cn(
                  'inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform',
                  params.applyCognitiveCalibration
                    ? 'translate-x-4'
                    : 'translate-x-0'
                )}
              />
            </button>
          </div>

          <div className="mt-2.5 flex items-baseline gap-2">
            <span
              className="gb-nums text-2xl font-semibold tracking-tight"
              style={{
                color: params.applyCognitiveCalibration
                  ? 'var(--gb-violet, #a78bfa)'
                  : 'var(--gb-text-muted, #6c7385)',
              }}
            >
              ×
              {params.applyCognitiveCalibration
                ? optimismRatio.toFixed(2)
                : '1.00'}
            </span>
            <span
              className="gb-nums rounded-md border px-1.5 py-0.5 text-[10px]"
              style={{
                backgroundColor: params.applyCognitiveCalibration
                  ? 'var(--gb-violet-soft, rgba(167,139,250,0.14))'
                  : 'var(--gb-surface-subtle, #12151f)',
                borderColor: params.applyCognitiveCalibration
                  ? 'color-mix(in oklab, var(--gb-violet, #a78bfa) 34%, transparent)'
                  : 'var(--gb-border, rgba(255,255,255,0.08))',
                color: params.applyCognitiveCalibration
                  ? 'var(--gb-violet, #a78bfa)'
                  : 'var(--gb-text-muted, #6c7385)',
              }}
            >
              {params.applyCognitiveCalibration ? '现实工时膨胀已生效' : '已关闭纠偏'}
            </span>
          </div>

          <p
            className="mt-2.5 text-[11px] leading-relaxed"
            style={{ color: 'var(--gb-text-muted, #6c7385)' }}
          >
            {params.applyCognitiveCalibration
              ? `按个人历史超支系数 ×${optimismRatio.toFixed(2)} 自动放大活跃任务工时，避免过载。`
              : '关闭后仅按原始乐观预估求解，可能低估真实执行风险。'}
          </p>
        </div>
      </section>

      {/* Active Relaxation / Recovery Ribbon */}
      {params.relaxedAssumptions.length > 0 && !isInfeasible && (
        <div
          className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-4 py-2.5"
          style={{
            backgroundColor: 'var(--gb-emerald-soft, rgba(52,211,153,0.13))',
            borderColor:
              'color-mix(in oklab, var(--gb-emerald, #34d399) 42%, transparent)',
          }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <CheckCircle2
              className="h-4 w-4 shrink-0"
              style={{ color: 'var(--gb-emerald, #34d399)' }}
            />
            <span
              className="text-xs font-semibold"
              style={{ color: 'var(--gb-emerald, #34d399)' }}
            >
              {justRecoveredFromMus
                ? `MUS 冲突已解除 · CP-SAT 已恢复 ${solverStatus}`
                : `当前已应用 ${params.relaxedAssumptions.length} 项临时约束松弛`}
            </span>
            <div className="flex flex-wrap gap-1">
              {params.relaxedAssumptions.map((aid) => (
                <span
                  key={aid}
                  className="gb-nums rounded border px-1.5 py-0.5 text-[10px]"
                  style={{
                    backgroundColor: 'var(--gb-surface-elevated, #161923)',
                    borderColor:
                      'color-mix(in oklab, var(--gb-emerald, #34d399) 34%, transparent)',
                    color: 'var(--gb-text-secondary, #a1a8b8)',
                  }}
                >
                  {aid}
                </span>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={handleResetRelaxations}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors hover:opacity-90"
            style={{
              backgroundColor: 'var(--gb-surface-elevated, #161923)',
              borderColor: 'var(--gb-border-strong, rgba(255,255,255,0.16))',
              color: 'var(--gb-text, #f3f5f9)',
            }}
          >
            <RotateCcw className="h-3 w-3" />
            <span>恢复原始硬约束</span>
          </button>
        </div>
      )}

      {/* Graceful Real-API Degraded Fallback Status Banner */}
      {!demoMode && simulation?._degradedFallback && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2 text-xs"
          style={{
            backgroundColor: 'var(--gb-amber-soft)',
            borderColor: 'color-mix(in oklab, var(--gb-amber) 44%, transparent)',
            color: 'var(--gb-amber)',
          }}
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>
              实时接口暂不可达，已优雅回退至演示数据 · 可重试
              {simulation._degradedReason ? `（${simulation._degradedReason}）` : ''}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void runSimulation(params)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-opacity hover:opacity-85"
            style={{
              backgroundColor: 'var(--gb-surface)',
              borderColor: 'color-mix(in oklab, var(--gb-amber) 50%, transparent)',
              color: 'var(--gb-amber)',
            }}
          >
            <RotateCcw className="h-3 w-3" />
            重试连接
          </button>
        </div>
      )}

      {/* Error Banner */}
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs"
          style={{
            backgroundColor: 'var(--gb-crimson-soft, rgba(248,113,113,0.14))',
            borderColor:
              'color-mix(in oklab, var(--gb-crimson, #f87171) 46%, transparent)',
            color: 'var(--gb-crimson, #f87171)',
          }}
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void runSimulation(params)}
            className="cursor-pointer rounded-md border px-2 py-1 font-medium"
            style={{
              borderColor:
                'color-mix(in oklab, var(--gb-crimson, #f87171) 50%, transparent)',
            }}
          >
            重试求解
          </button>
        </div>
      )}

      {/* 3. WEEKLY LOAD TRAFFIC-LIGHT HEATBAND + BINDING CONSTRAINTS */}
      {simulation && (
        <section
          aria-label="周容量红绿灯热力带与紧约束"
          className="gb-card p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="gb-eyebrow">
                周容量红绿灯热力带 · WEEKLY CAPACITY HEATBAND
              </h3>
              <span
                className="gb-nums rounded-md border px-1.5 py-0.5 text-[10px]"
                style={{
                  backgroundColor: 'var(--gb-surface-elevated, #161923)',
                  borderColor: 'var(--gb-border, rgba(255,255,255,0.08))',
                  color: 'var(--gb-text-secondary, #a1a8b8)',
                }}
              >
                Q1 门禁 {simulation.weeklyCapacityMinutes}m/周
              </span>
            </div>

            <div className="gb-nums flex flex-wrap items-center gap-3 text-[10px]">
              <span
                className="inline-flex items-center gap-1"
                style={{ color: 'var(--gb-emerald, #34d399)' }}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: 'var(--gb-emerald, #34d399)' }}
                />
                &lt;75% 充裕
              </span>
              <span
                className="inline-flex items-center gap-1"
                style={{ color: 'var(--gb-amber, #fbbf24)' }}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: 'var(--gb-amber, #fbbf24)' }}
                />
                75-100% 警戒
              </span>
              <span
                className="inline-flex items-center gap-1"
                style={{ color: 'var(--gb-crimson, #f87171)' }}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: 'var(--gb-crimson, #f87171)' }}
                />
                &gt;100% 熔断
              </span>
            </div>
          </div>

          {/* Weekly Traffic-Light Bars */}
          <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {simulation.weeklyLoad.map((week, idx) => {
              const levelMeta = getLoadLevelMeta(week.level);
              const pct = Math.round(week.ratio * 100);
              const barWidthPct = Math.min(
                100,
                Math.round((week.ratio / 1.25) * 100)
              );
              const overflowMin = Math.max(
                0,
                week.plannedMinutes - week.capacityMinutes
              );

              return (
                <div
                  key={week.weekStart}
                  className="rounded-xl border p-3 transition-colors"
                  style={{
                    backgroundColor: 'var(--gb-surface-subtle, #12151f)',
                    borderColor:
                      week.level === 'overload'
                        ? 'color-mix(in oklab, var(--gb-crimson, #f87171) 48%, transparent)'
                        : 'var(--gb-border, rgba(255,255,255,0.08))',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="gb-nums text-xs font-semibold"
                      style={{ color: 'var(--gb-text, #f3f5f9)' }}
                    >
                      W{idx + 1} · {formatShortDate(week.weekStart)} 周
                    </span>
                    <span
                      className="gb-nums rounded-full px-2 py-0.5 text-[10px] font-semibold"
                      style={{
                        backgroundColor: levelMeta.softVar,
                        color: levelMeta.colorVar,
                      }}
                    >
                      {levelMeta.label}
                    </span>
                  </div>

                  {/* Bar track with 100% gate line at 80% position */}
                  <div
                    className="relative mt-2.5 h-2.5 w-full overflow-hidden rounded-full"
                    style={{
                      backgroundColor: 'var(--gb-surface, #0f1119)',
                      border: '1px solid var(--gb-border, rgba(255,255,255,0.08))',
                    }}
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
                      style={{
                        backgroundColor: levelMeta.colorVar,
                        backgroundImage:
                          week.level === 'overload'
                            ? 'repeating-linear-gradient(-45deg, transparent 0 4px, color-mix(in oklab, var(--gb-bg) 22%, transparent) 4px 8px)'
                            : undefined,
                      }}
                    />
                    <div
                      aria-hidden="true"
                      title="100% 周容量上限线"
                      className="absolute inset-y-0 w-[1.5px]"
                      style={{
                        left: '80%',
                        backgroundColor:
                          'color-mix(in oklab, var(--gb-text, #ffffff) 48%, transparent)',
                      }}
                    />
                  </div>

                  <div className="gb-nums mt-2 flex items-center justify-between text-[11px]">
                    <span style={{ color: 'var(--gb-text-secondary, #a1a8b8)' }}>
                      {week.plannedMinutes} / {week.capacityMinutes}m
                    </span>
                    <span
                      className="font-semibold"
                      style={{ color: levelMeta.colorVar }}
                    >
                      {pct}%{overflowMin > 0 ? ` (+${overflowMin}m)` : ''}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Binding Constraints Strip */}
          <div
            className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3"
            style={{ borderColor: 'var(--gb-border, rgba(255,255,255,0.08))' }}
          >
            <span
              className="gb-nums text-[11px] font-semibold"
              style={{ color: 'var(--gb-amber, #fbbf24)' }}
            >
              ★ 紧约束 ({simulation.bindingConstraints.length})
            </span>

            {simulation.bindingConstraints.length === 0 ? (
              <span
                className="text-xs"
                style={{ color: 'var(--gb-text-muted, #6c7385)' }}
              >
                当前未触发饱和紧约束，排期存在弹性余量。
              </span>
            ) : (
              simulation.bindingConstraints.map((bc) => (
                <span
                  key={bc.id}
                  className="inline-flex items-center gap-1.5 rounded-lg border px-2 py-0.5 text-xs"
                  style={{
                    backgroundColor: 'var(--gb-amber-soft, rgba(251,191,36,0.14))',
                    borderColor:
                      'color-mix(in oklab, var(--gb-amber, #fbbf24) 34%, transparent)',
                    color: 'var(--gb-text, #f3f5f9)',
                  }}
                >
                  <span style={{ color: 'var(--gb-amber, #fbbf24)' }}>★</span>
                  <span>{bc.label}</span>
                  <span
                    className="gb-nums text-[10px]"
                    style={{ color: 'var(--gb-text-muted, #6c7385)' }}
                  >
                    {bc.family}
                  </span>
                </span>
              ))
            )}
          </div>
        </section>
      )}

      {/* 4. INSTANT X-RAY CUT-IN vs PARETO FRONTIER + GHOST RESCHEDULING LANES */}
      <AnimatePresence mode="wait">
        {isInfeasible && simulation?.conflict ? (
          <motion.div
            key="mus-xray-mode"
            initial={{ opacity: 0, y: 10, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.99 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          >
            <ConflictMusXray
              conflict={simulation.conflict}
              relaxedAssumptions={params.relaxedAssumptions}
              onToggleRelax={handleToggleRelax}
              onApplyCounterfactual={handleApplyCounterfactual}
              onResetRelaxations={handleResetRelaxations}
              isSolving={isLoading}
            />
          </motion.div>
        ) : (
          simulation &&
          simulation.variants.length > 0 && (
            <motion.div
              key="pareto-feasible-mode"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="flex flex-col gap-4"
            >
              {/* 4A. 3 Pareto Plan Cards + ECharts Pareto Frontier Chart */}
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                {/* 3 Pareto Cards with Motion layoutId selection indicator */}
                <LayoutGroup id="chrono-pareto-cards">
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-3 xl:col-span-7">
                    {simulation.variants.map((variant) => {
                      const vis = getVariantVisuals(variant.key);
                      const VariantIcon = vis.icon;
                      const isSelected = variant.key === selectedVariantKey;
                      const isHovered = variant.key === hoveredVariantKey;
                      const riskColor =
                        variant.riskScore >= 65
                          ? 'var(--gb-crimson, #f87171)'
                          : variant.riskScore >= 35
                            ? 'var(--gb-amber, #fbbf24)'
                            : 'var(--gb-emerald, #34d399)';
                      const peakCapPct = Math.round(
                        (variant.peakWeeklyMinutes /
                          Math.max(60, simulation.weeklyCapacityMinutes)) *
                          100
                      );
                      const peakCapColor =
                        peakCapPct > 100
                          ? 'var(--gb-crimson, #f87171)'
                          : peakCapPct >= 80
                            ? 'var(--gb-amber, #fbbf24)'
                            : 'var(--gb-emerald, #34d399)';
                      const lockedCount = variant.tasks.filter(
                        (t) => t.lockedKeep
                      ).length;
                      const activeMovedTasks = variant.tasks.filter(
                        (t) => !t.lockedKeep && t.oldDueDate !== t.newDueDate
                      );
                      const avgShift =
                        activeMovedTasks.length > 0
                          ? Math.round(
                              activeMovedTasks.reduce(
                                (sum, t) =>
                                  sum + getDayDelta(t.oldDueDate, t.newDueDate),
                                0
                              ) / activeMovedTasks.length
                            )
                          : 0;
                      const keyMovedTask =
                        activeMovedTasks.reduce<SimulatedTaskDelta | null>(
                          (best, curr) => {
                            if (!best) return curr;
                            const bestSpan = Math.abs(
                              getDayDelta(best.oldDueDate, best.newDueDate)
                            );
                            const currSpan = Math.abs(
                              getDayDelta(curr.oldDueDate, curr.newDueDate)
                            );
                            return currSpan > bestSpan ? curr : best;
                          },
                          null
                        ) ??
                        variant.tasks.find((t) => !t.lockedKeep) ??
                        null;
                      const keyTaskDelta = keyMovedTask
                        ? getDayDelta(
                            keyMovedTask.oldDueDate,
                            keyMovedTask.newDueDate
                          )
                        : 0;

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
                          className={cn(
                            'gb-card gb-card-sheen relative flex cursor-pointer flex-col justify-between p-4 text-left transition-all',
                            isSelected && 'gb-border-beam'
                          )}
                          style={{
                            borderColor: isSelected
                              ? `color-mix(in oklab, ${vis.accentVar} 62%, transparent)`
                              : isHovered
                                ? `color-mix(in oklab, ${vis.accentVar} 38%, transparent)`
                                : 'var(--gb-border, rgba(255,255,255,0.08))',
                            boxShadow: isSelected
                              ? vis.glowVar
                              : 'var(--gb-shadow-card)',
                          }}
                        >
                          <div>
                            {/* Header Row */}
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span
                                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
                                  style={{
                                    backgroundColor: vis.softVar,
                                    borderColor: `color-mix(in oklab, ${vis.accentVar} 34%, transparent)`,
                                    color: vis.accentVar,
                                  }}
                                >
                                  <VariantIcon className="h-3.5 w-3.5" />
                                </span>
                                <div>
                                  <div
                                    className="text-sm font-semibold tracking-tight"
                                    style={{ color: 'var(--gb-text, #f3f5f9)' }}
                                  >
                                    {variant.label}
                                  </div>
                                  <div
                                    className="gb-nums text-[10px]"
                                    style={{ color: vis.accentVar }}
                                  >
                                    {vis.badgeText}
                                  </div>
                                </div>
                              </div>

                              {isSelected ? (
                                <motion.span
                                  layoutId="pareto-selected-pill"
                                  transition={{
                                    type: 'spring',
                                    stiffness: 420,
                                    damping: 32,
                                  }}
                                  className="gb-nums shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                                  style={{
                                    backgroundColor: vis.softVar,
                                    color: vis.accentVar,
                                  }}
                                >
                                  已选
                                </motion.span>
                              ) : isHovered ? (
                                <span
                                  className="gb-nums shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium"
                                  style={{
                                    backgroundColor:
                                      'var(--gb-violet-soft, rgba(167,139,250,0.14))',
                                    color: 'var(--gb-violet, #a78bfa)',
                                  }}
                                >
                                  幽灵预览
                                </span>
                              ) : null}
                            </div>

                            {/* Summary */}
                            <p
                              className="mt-2.5 text-xs leading-relaxed"
                              style={{
                                color: 'var(--gb-text-secondary, #a1a8b8)',
                              }}
                            >
                              {variant.summary}
                            </p>

                            {/* 2x2 Telemetry Grid */}
                            <div className="mt-3.5 grid grid-cols-2 gap-2">
                              <div
                                className="rounded-lg border px-2.5 py-2"
                                style={{
                                  backgroundColor:
                                    'var(--gb-surface-subtle, #12151f)',
                                  borderColor:
                                    'var(--gb-border, rgba(255,255,255,0.08))',
                                }}
                              >
                                <div
                                  className="text-[10px]"
                                  style={{
                                    color: 'var(--gb-text-muted, #6c7385)',
                                  }}
                                >
                                  预计完工
                                </div>
                                <div
                                  className="gb-nums mt-0.5 text-xs font-semibold"
                                  style={{ color: 'var(--gb-text, #f3f5f9)' }}
                                  title={variant.estimatedFinishDate}
                                >
                                  {variant.estimatedFinishDate}
                                </div>
                              </div>

                              <div
                                className="rounded-lg border px-2.5 py-2"
                                style={{
                                  backgroundColor:
                                    'var(--gb-surface-subtle, #12151f)',
                                  borderColor:
                                    'var(--gb-border, rgba(255,255,255,0.08))',
                                }}
                              >
                                <div
                                  className="text-[10px]"
                                  style={{
                                    color: 'var(--gb-text-muted, #6c7385)',
                                  }}
                                >
                                  峰值周负荷
                                </div>
                                <div
                                  className="gb-nums mt-0.5 text-xs font-semibold"
                                  style={{ color: 'var(--gb-text, #f3f5f9)' }}
                                >
                                  {variant.peakWeeklyMinutes}m
                                </div>
                              </div>

                              <div
                                className="rounded-lg border px-2.5 py-2"
                                style={{
                                  backgroundColor:
                                    'var(--gb-surface-subtle, #12151f)',
                                  borderColor:
                                    'var(--gb-border, rgba(255,255,255,0.08))',
                                }}
                              >
                                <div
                                  className="text-[10px]"
                                  style={{
                                    color: 'var(--gb-text-muted, #6c7385)',
                                  }}
                                >
                                  缓冲余量
                                </div>
                                <div
                                  className="gb-nums mt-0.5 text-xs font-semibold"
                                  style={{
                                    color: 'var(--gb-emerald, #34d399)',
                                  }}
                                >
                                  {variant.bufferDays} 天
                                </div>
                              </div>

                              <div
                                className="rounded-lg border px-2.5 py-2"
                                style={{
                                  backgroundColor:
                                    'var(--gb-surface-subtle, #12151f)',
                                  borderColor:
                                    'var(--gb-border, rgba(255,255,255,0.08))',
                                }}
                              >
                                <div
                                  className="text-[10px]"
                                  style={{
                                    color: 'var(--gb-text-muted, #6c7385)',
                                  }}
                                >
                                  风险指数
                                </div>
                                <div className="mt-0.5 flex items-center gap-1.5">
                                  <span
                                    className="gb-nums text-xs font-semibold"
                                    style={{ color: riskColor }}
                                  >
                                    {variant.riskScore}
                                  </span>
                                  <span
                                    className="h-1.5 flex-1 overflow-hidden rounded-full"
                                    style={{
                                      backgroundColor:
                                        'var(--gb-surface, #0f1119)',
                                    }}
                                  >
                                    <span
                                      className="block h-full rounded-full"
                                      style={{
                                        width: `${Math.min(100, Math.max(4, variant.riskScore))}%`,
                                        backgroundColor: riskColor,
                                      }}
                                    />
                                  </span>
                                </div>
                              </div>
                            </div>

                            {/* Trade-off vs Baseline Delta Strip */}
                            <div
                              className="mt-3 rounded-lg border px-2.5 py-2"
                              style={{
                                backgroundColor:
                                  'var(--gb-surface-subtle, #12151f)',
                                borderColor:
                                  'var(--gb-border, rgba(255,255,255,0.08))',
                              }}
                            >
                              <div className="flex items-center justify-between gap-1.5 text-[10px]">
                                <span
                                  style={{
                                    color: 'var(--gb-text-muted, #6c7385)',
                                  }}
                                >
                                  vs 当前计划 · 峰值负荷占比
                                </span>
                                <span
                                  className="gb-nums font-semibold"
                                  style={{ color: peakCapColor }}
                                >
                                  {peakCapPct}%
                                </span>
                              </div>
                              <div
                                className="relative mt-1.5 h-1.5 w-full overflow-hidden rounded-full"
                                style={{
                                  backgroundColor:
                                    'var(--gb-surface, #0f1119)',
                                }}
                              >
                                <span
                                  className="block h-full rounded-full transition-all"
                                  style={{
                                    width: `${Math.min(100, Math.round((peakCapPct / 120) * 100))}%`,
                                    backgroundColor: peakCapColor,
                                  }}
                                />
                                <span
                                  aria-hidden="true"
                                  className="absolute inset-y-0 w-px"
                                  style={{
                                    left: '83%',
                                    backgroundColor:
                                      'color-mix(in oklab, var(--gb-text, #ffffff) 40%, transparent)',
                                  }}
                                />
                              </div>
                              <div className="gb-nums mt-2 flex flex-wrap items-center justify-between gap-1 text-[10px]">
                                <span
                                  className="rounded px-1.5 py-0.5"
                                  style={{
                                    backgroundColor: vis.softVar,
                                    color: vis.accentVar,
                                  }}
                                >
                                  均值偏移{' '}
                                  {avgShift > 0
                                    ? `+${avgShift}d`
                                    : `${avgShift}d`}
                                </span>
                                <span
                                  style={{
                                    color: 'var(--gb-emerald, #34d399)',
                                  }}
                                >
                                  🔒 强锁 {lockedCount} 项已完成
                                </span>
                              </div>
                            </div>

                            {/* Key Path Summary Pill */}
                            {keyMovedTask && (
                              <div
                                className="mt-2.5 rounded-lg border px-2.5 py-2"
                                style={{
                                  backgroundColor:
                                    'var(--gb-surface-elevated, #161923)',
                                  borderColor:
                                    'var(--gb-border, rgba(255,255,255,0.08))',
                                }}
                              >
                                <div className="flex items-center justify-between gap-1.5 text-[10px]">
                                  <span
                                    style={{
                                      color: 'var(--gb-text-muted, #6c7385)',
                                    }}
                                  >
                                    关键路径摘要
                                  </span>
                                  <span
                                    className="gb-nums font-medium"
                                    style={{ color: vis.accentVar }}
                                  >
                                    {formatShortDate(keyMovedTask.oldDueDate)} →{' '}
                                    {formatShortDate(keyMovedTask.newDueDate)}
                                    {keyTaskDelta !== 0
                                      ? ` (${keyTaskDelta > 0 ? `+${keyTaskDelta}` : keyTaskDelta}d)`
                                      : ''}
                                  </span>
                                </div>
                                <div
                                  className="mt-1 truncate text-[11px] font-medium"
                                  style={{
                                    color: 'var(--gb-text-secondary, #a1a8b8)',
                                  }}
                                  title={keyMovedTask.title}
                                >
                                  {keyMovedTask.title}
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Footer */}
                          <div
                            className="gb-nums mt-3.5 flex items-center justify-between border-t pt-2.5 text-[11px]"
                            style={{
                              borderColor:
                                'var(--gb-border, rgba(255,255,255,0.08))',
                              color: 'var(--gb-text-muted, #6c7385)',
                            }}
                          >
                            <span>调整 {variant.changedTaskCount} 项任务</span>
                            <span style={{ color: vis.accentVar }}>
                              {isSelected ? '当前方案' : '点击切换 →'}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </LayoutGroup>

                {/* ECharts Pareto Frontier Chart */}
                <div className="xl:col-span-5">
                  <ParetoFrontierChart
                    variants={simulation.variants}
                    selectedVariantKey={selectedVariantKey}
                    hoveredVariantKey={hoveredVariantKey}
                    onSelectVariant={setSelectedVariantKey}
                    onHoverVariant={setHoveredVariantKey}
                  />
                </div>
              </div>

              {/* 4B. MOTION 14 layoutId GHOST TASK RESCHEDULING PREVIEW */}
              {previewVariant && (
                <section
                  aria-label="任务磁吸重排与幽灵预览泳道"
                  className="gb-card p-4 sm:p-5"
                  style={{
                    borderColor: isPreviewHoveringOther
                      ? 'color-mix(in oklab, var(--gb-violet, #a78bfa) 48%, transparent)'
                      : 'var(--gb-border, rgba(255,255,255,0.08))',
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="gb-eyebrow">
                        任务磁吸重排预览 · GHOST SCHEDULE LANES
                      </h3>
                      <span
                        className="gb-nums rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
                        style={{
                          backgroundColor: isPreviewHoveringOther
                            ? 'var(--gb-violet-soft, rgba(167,139,250,0.14))'
                            : 'var(--gb-cyan-soft, rgba(34,211,238,0.13))',
                          borderColor: isPreviewHoveringOther
                            ? 'color-mix(in oklab, var(--gb-violet, #a78bfa) 46%, transparent)'
                            : 'color-mix(in oklab, var(--gb-cyan, #22d3ee) 36%, transparent)',
                          color: isPreviewHoveringOther
                            ? 'var(--gb-violet, #a78bfa)'
                            : 'var(--gb-cyan, #22d3ee)',
                        }}
                      >
                        {isPreviewHoveringOther
                          ? `幽灵预览：${previewVariant.label}（对比 ${activeVariant?.label}）`
                          : `当前方案：${previewVariant.label}`}
                      </span>
                    </div>

                    <div className="gb-nums flex flex-wrap items-center gap-3 text-[10px]">
                      <span
                        className="inline-flex items-center gap-1"
                        style={{ color: 'var(--gb-violet, #a78bfa)' }}
                      >
                        <span
                          className="inline-block h-2.5 w-3.5 rounded border border-dashed"
                          style={{
                            borderColor: 'var(--gb-violet, #a78bfa)',
                          }}
                        />
                        原排期幽灵位
                      </span>
                      <span
                        className="inline-flex items-center gap-1"
                        style={{ color: 'var(--gb-emerald, #34d399)' }}
                      >
                        <Lock className="h-3 w-3" />
                        已完成强锁 KEEP
                      </span>
                    </div>
                  </div>

                  <LayoutGroup id="chrono-sim-lane">
                    <div className={cn('mt-3.5 grid gap-3', laneGridClass)}>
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
                                    col.weekStart
                              );
                        const colMeta = getLoadLevelMeta(col.level);

                        return (
                          <div
                            key={col.weekStart}
                            className="flex flex-col rounded-xl border p-2.5 transition-colors"
                            style={{
                              backgroundColor:
                                'var(--gb-surface-subtle, #12151f)',
                              borderColor:
                                col.level === 'overload'
                                  ? 'color-mix(in oklab, var(--gb-crimson, #f87171) 46%, transparent)'
                                  : 'var(--gb-border, rgba(255,255,255,0.08))',
                            }}
                          >
                            {/* Lane Header */}
                            <div
                              className="gb-nums mb-2.5 flex items-center justify-between border-b pb-2 text-[11px]"
                              style={{
                                borderColor:
                                  'var(--gb-border, rgba(255,255,255,0.08))',
                              }}
                            >
                              <span
                                className="font-semibold"
                                style={{ color: 'var(--gb-text, #f3f5f9)' }}
                              >
                                {col.label}
                              </span>
                              <span style={{ color: colMeta.colorVar }}>
                                {col.plannedMinutes}m
                              </span>
                            </div>

                            <div className="flex min-h-[120px] flex-col gap-2">
                              {colTasks.map((task) => {
                                const isMoved =
                                  task.oldDueDate !== task.newDueDate;
                                const isMinutesChanged =
                                  task.oldMinutes !== task.newMinutes;
                                const dayDelta = getDayDelta(
                                  task.oldDueDate,
                                  task.newDueDate
                                );
                                const statusInfo = getTaskStatusLabel(
                                  task.status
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
                                    className="rounded-lg border p-2.5"
                                    style={{
                                      backgroundColor:
                                        'var(--gb-surface-elevated, #161923)',
                                      borderColor: isHoverDiff
                                        ? 'color-mix(in oklab, var(--gb-violet, #a78bfa) 68%, transparent)'
                                        : task.lockedKeep
                                          ? 'color-mix(in oklab, var(--gb-emerald, #34d399) 42%, transparent)'
                                          : isMoved
                                            ? 'color-mix(in oklab, var(--gb-cyan, #22d3ee) 44%, transparent)'
                                            : 'var(--gb-border, rgba(255,255,255,0.08))',
                                    }}
                                  >
                                    <div className="flex items-start justify-between gap-1.5">
                                      <span
                                        className="line-clamp-2 text-xs font-medium leading-snug"
                                        style={{
                                          color: 'var(--gb-text, #f3f5f9)',
                                        }}
                                      >
                                        {task.title}
                                      </span>
                                      <span
                                        className="gb-nums shrink-0 text-[10px]"
                                        style={{
                                          color:
                                            'var(--gb-text-secondary, #a1a8b8)',
                                        }}
                                      >
                                        {task.newMinutes}m
                                      </span>
                                    </div>

                                    <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
                                      <span
                                        className="gb-nums inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px]"
                                        style={{
                                          backgroundColor: statusInfo.softVar,
                                          color: statusInfo.colorVar,
                                        }}
                                      >
                                        {statusInfo.text}
                                      </span>

                                      {task.lockedKeep ? (
                                        <span
                                          className="gb-nums inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold"
                                          style={{
                                            backgroundColor:
                                              'var(--gb-emerald-soft, rgba(52,211,153,0.13))',
                                            borderColor:
                                              'color-mix(in oklab, var(--gb-emerald, #34d399) 42%, transparent)',
                                            color:
                                              'var(--gb-emerald, #34d399)',
                                          }}
                                        >
                                          🔒 已完成强锁
                                        </span>
                                      ) : (
                                        <span
                                          className="gb-nums text-[10px]"
                                          style={{
                                            color:
                                              'var(--gb-text-muted, #6c7385)',
                                          }}
                                        >
                                          {formatShortDate(task.newDueDate)}
                                        </span>
                                      )}
                                    </div>

                                    {/* Inline Ghost Shift Indicator */}
                                    {(isMoved || isMinutesChanged) &&
                                      !task.lockedKeep && (
                                        <div
                                          className="gb-nums mt-2 flex flex-wrap items-center justify-between gap-1 rounded-md border border-dashed px-2 py-1 text-[10px]"
                                          style={{
                                            backgroundColor:
                                              'var(--gb-violet-soft, rgba(167,139,250,0.14))',
                                            borderColor:
                                              'color-mix(in oklab, var(--gb-violet, #a78bfa) 48%, transparent)',
                                            color: 'var(--gb-violet, #a78bfa)',
                                          }}
                                        >
                                          {isMoved ? (
                                            <span>
                                              {formatShortDate(task.oldDueDate)}{' '}
                                              →{' '}
                                              {formatShortDate(task.newDueDate)}
                                              {dayDelta !== 0
                                                ? ` (${dayDelta > 0 ? `+${dayDelta}` : dayDelta}d)`
                                                : ''}
                                            </span>
                                          ) : (
                                            <span>日期不变</span>
                                          )}
                                          {isMinutesChanged && (
                                            <span>
                                              {task.oldMinutes}m →{' '}
                                              {task.newMinutes}m
                                            </span>
                                          )}
                                        </div>
                                      )}
                                  </motion.div>
                                );
                              })}

                              {/* Cross-Week Dashed Violet Ghost Origin Markers */}
                              {ghostOrigins.map((ghost) => (
                                <motion.div
                                  key={`ghost-origin-${ghost.taskId}`}
                                  initial={{ opacity: 0, scale: 0.96 }}
                                  animate={{ opacity: 0.85, scale: 1 }}
                                  className="rounded-lg border border-dashed px-2.5 py-2"
                                  style={{
                                    backgroundColor:
                                      'var(--gb-violet-soft, rgba(167,139,250,0.14))',
                                    borderColor:
                                      'color-mix(in oklab, var(--gb-violet, #a78bfa) 55%, transparent)',
                                  }}
                                >
                                  <div
                                    className="truncate text-[11px] font-medium"
                                    style={{
                                      color: 'var(--gb-violet, #a78bfa)',
                                    }}
                                  >
                                    原排期 · {ghost.title}
                                  </div>
                                  <div
                                    className="gb-nums mt-0.5 text-[10px]"
                                    style={{
                                      color: 'var(--gb-text-secondary, #a1a8b8)',
                                    }}
                                  >
                                    {formatShortDate(ghost.oldDueDate)} →{' '}
                                    {formatShortDate(ghost.newDueDate)}
                                  </div>
                                </motion.div>
                              ))}

                              {colTasks.length === 0 &&
                                ghostOrigins.length === 0 && (
                                  <div
                                    className="gb-nums flex flex-1 items-center justify-center rounded-lg border border-dashed py-6 text-[11px]"
                                    style={{
                                      borderColor:
                                        'var(--gb-border, rgba(255,255,255,0.08))',
                                      color: 'var(--gb-text-muted, #6c7385)',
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
                </section>
              )}
            </motion.div>
          )
        )}
      </AnimatePresence>

      {/* 5. LOCK & GENERATE PROPOSAL CTA FOOTER */}
      <footer className="gb-card flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
        <div className="min-w-0 flex-1">
          {isInfeasible ? (
            <p
              className="text-xs font-medium"
              style={{ color: 'var(--gb-crimson, #f87171)' }}
            >
              当前处于 MUS 不可满足冲突态，请先在上方 X-Ray 诊断仪松弛约束或点击反事实方案一键解套。
            </p>
          ) : activeVariant ? (
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="text-xs font-semibold tracking-tight"
                  style={{ color: 'var(--gb-text, #f3f5f9)' }}
                >
                  已选中方案：{activeVariant.label}
                </span>
                <span
                  className="gb-nums text-[11px]"
                  style={{ color: 'var(--gb-text-secondary, #a1a8b8)' }}
                >
                  完工 {activeVariant.estimatedFinishDate} · 峰值{' '}
                  {activeVariant.peakWeeklyMinutes}m/周 · 调整{' '}
                  {activeVariant.changedTaskCount} 项
                </span>
              </div>
              <p
                className="mt-0.5 text-[11px]"
                style={{ color: 'var(--gb-text-muted, #6c7385)' }}
              >
                沙盘推演全程零写库；生成待审提案后将自动进入原子 Diff 审查库完成护栏校验与 Confirm Apply。
              </p>
            </div>
          ) : (
            <p
              className="text-xs"
              style={{ color: 'var(--gb-text-muted, #6c7385)' }}
            >
              正在加载 CP-SAT 帕累托推演方案…
            </p>
          )}

          {submitError && (
            <div
              role="alert"
              className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs font-medium"
              style={{
                backgroundColor:
                  submitError.kind === 'validation'
                    ? 'var(--gb-amber-soft)'
                    : 'var(--gb-crimson-soft)',
                borderColor:
                  submitError.kind === 'validation'
                    ? 'color-mix(in oklab, var(--gb-amber) 48%, transparent)'
                    : 'color-mix(in oklab, var(--gb-crimson) 48%, transparent)',
                color:
                  submitError.kind === 'validation'
                    ? 'var(--gb-amber)'
                    : 'var(--gb-crimson)',
              }}
            >
              <span className="flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>{submitError.message}</span>
              </span>
              {submitError.kind === 'conflict' && (
                <button
                  type="button"
                  onClick={() => {
                    setSubmitError(null);
                    void runSimulation(params);
                  }}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold"
                  style={{
                    backgroundColor: 'var(--gb-surface)',
                    borderColor:
                      'color-mix(in oklab, var(--gb-crimson) 52%, transparent)',
                    color: 'var(--gb-crimson)',
                  }}
                >
                  <RotateCcw className="h-3 w-3" />
                  重新推演
                </button>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {createdProposal && (
            <span
              data-testid="created-proposal-badge"
              className="gb-nums inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs"
              style={{
                backgroundColor: 'var(--gb-emerald-soft)',
                borderColor:
                  'color-mix(in oklab, var(--gb-emerald) 46%, transparent)',
                color: 'var(--gb-emerald)',
              }}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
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
            className="gb-cta-primary rounded-xl px-4 py-2 text-xs"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>正在封装待审提案…</span>
              </>
            ) : (
              <>
                <Lock className="h-3.5 w-3.5" />
                <span>锁定该方案生成待审提案</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </>
            )}
          </button>
        </div>
      </footer>
    </div>
  );
}
