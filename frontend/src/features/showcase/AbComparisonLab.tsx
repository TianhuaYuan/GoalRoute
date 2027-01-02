import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as echarts from 'echarts';
import type { ECharts, EChartsOption } from 'echarts';
import confetti from 'canvas-confetti';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  Cpu,
  Download,
  Loader2,
  Play,
  RotateCcw,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import { BorderBeam, NumberTicker, SpotlightCard } from '@/components/craft';
import { cn } from '@/lib/utils';
import { SHOWCASE_SPRINGS, TechHoodDisclosure } from './ShowcasePrimitives';
import { getOfflineBenchmarkPreview, runAbBenchmark } from './benchmarkApi';
import type { AbBenchmarkResponse, AbDimensionScore, ShowcaseThemeMode } from './types';

export interface AbComparisonLabProps {
  apiBaseUrl?: string;
  autoRun?: boolean;
  onComplete?: (result: AbBenchmarkResponse) => void;
  className?: string;
}

type RunPhase = 'idle' | 'fetching' | 'running' | 'completed';

export const AB_LAB_STORAGE_KEY = 'goalroute:showcase:ab-lab:v1';

interface PersistedAbLabState {
  version: 1;
  phase: 'completed';
  benchmark: AbBenchmarkResponse;
  settledCount: number;
  savedAt: number;
}

let memoryFallbackCache: PersistedAbLabState | null = null;

function isValidPersistedState(raw: unknown): raw is PersistedAbLabState {
  if (typeof raw !== 'object' || raw === null) return false;
  const candidate = raw as Partial<PersistedAbLabState>;
  if (candidate.version !== 1 || candidate.phase !== 'completed') return false;
  const bm = candidate.benchmark;
  if (!bm || typeof bm !== 'object') return false;
  if (!Array.isArray(bm.cases) || bm.cases.length === 0) return false;
  if (!Array.isArray(bm.dimensions) || bm.dimensions.length === 0) return false;
  return true;
}

function readPersistedLabState(): PersistedAbLabState | null {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.sessionStorage.getItem(AB_LAB_STORAGE_KEY);
      if (!raw) {
        memoryFallbackCache = null;
        return null;
      }
      const parsed: unknown = JSON.parse(raw);
      if (isValidPersistedState(parsed)) {
        memoryFallbackCache = parsed;
        return parsed;
      }
      return null;
    } catch {
      return memoryFallbackCache;
    }
  }
  return memoryFallbackCache;
}

function writePersistedLabState(benchmark: AbBenchmarkResponse): void {
  const payload: PersistedAbLabState = {
    version: 1,
    phase: 'completed',
    benchmark,
    settledCount: benchmark.cases.length,
    savedAt: Date.now(),
  };
  memoryFallbackCache = payload;
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(AB_LAB_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // 受限存储环境下安全保留模块级内存缓存
    }
  }
}

function clearPersistedLabState(): void {
  memoryFallbackCache = null;
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(AB_LAB_STORAGE_KEY);
    } catch {
      // 忽略受限存储异常
    }
  }
}

function readDocumentThemeMode(): ShowcaseThemeMode {
  if (typeof document === 'undefined') return 'dark';
  const root = document.documentElement;
  if (root.dataset.theme === 'light') return 'light';
  if (root.dataset.theme === 'dark') return 'dark';
  if (root.classList.contains('light') && !root.classList.contains('dark')) return 'light';
  return 'dark';
}

function canUseCanvasRenderer(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return false;
  try {
    const probe = document.createElement('canvas');
    return Boolean(probe.getContext && probe.getContext('2d'));
  } catch {
    return false;
  }
}

function buildChartOption(
  dimensions: AbDimensionScore[],
  themeMode: ShowcaseThemeMode,
  reducedMotion: boolean,
): EChartsOption {
  const isDark = themeMode === 'dark';
  const axisInk = isDark ? '#B8C0D0' : '#4B4843';
  const gridLine = isDark ? 'rgba(226, 232, 240, 0.11)' : 'rgba(24, 23, 22, 0.10)';
  const baselineFill = isDark ? '#47526B' : '#C4BCB0';
  const baselineHover = isDark ? '#5C6987' : '#A89F92';
  const goalRouteFill = isDark
    ? new echarts.graphic.LinearGradient(0, 0, 0, 1, [
        { offset: 0, color: '#FDE68A' },
        { offset: 0.45, color: '#FBBF49' },
        { offset: 1, color: '#F5A623' },
      ])
    : new echarts.graphic.LinearGradient(0, 0, 0, 1, [
        { offset: 0, color: '#C24A22' },
        { offset: 1, color: '#A83D1B' },
      ]);
  const goalRouteHover = isDark ? '#FEF3C7' : '#8F3214';
  const deltaInk = isDark ? '#34D399' : '#046C4E';

  const categories = dimensions.map((d) => d.dimension);
  const baselineValues = dimensions.map((d) => d.baselineScore);
  const goalRouteData = dimensions.map((d) => ({
    value: d.goalRouteScore,
    deltaLabel: d.deltaLabel,
  }));

  return {
    backgroundColor: 'transparent',
    animation: !reducedMotion,
    animationDuration: reducedMotion ? 0 : 420,
    animationEasing: 'cubicOut',
    grid: {
      top: 44,
      right: 20,
      bottom: 42,
      left: 48,
      containLabel: false,
    },
    tooltip: {
      trigger: 'axis',
      axisPointer: {
        type: 'shadow',
        shadowStyle: {
          color: isDark ? 'rgba(245, 166, 35, 0.06)' : 'rgba(168, 61, 27, 0.05)',
        },
      },
      backgroundColor: isDark ? '#141822' : '#FFFFFF',
      borderColor: isDark ? 'rgba(226, 232, 240, 0.16)' : 'rgba(24, 23, 22, 0.12)',
      borderWidth: 1,
      padding: [12, 14],
      textStyle: {
        color: isDark ? '#F4F6FA' : '#181716',
        fontSize: 13,
      },
      formatter: (params: unknown) => {
        const list = Array.isArray(params) ? params : [];
        if (list.length === 0) return '';
        const first = list[0] as { dataIndex?: number };
        const idx = typeof first.dataIndex === 'number' ? first.dataIndex : 0;
        const dim = dimensions[idx];
        if (!dim) return '';
        return [
          `<div style="font-weight:600;font-size:14px;margin-bottom:8px;">${dim.dimension}</div>`,
          `<div style="display:flex;justify-content:space-between;gap:20px;font-size:13px;font-variant-numeric:tabular-nums;">`,
          `<span style="color:${axisInk};">传统大模型直出</span><span>${dim.baselineScore} / 100</span>`,
          `</div>`,
          `<div style="display:flex;justify-content:space-between;gap:20px;margin-top:4px;font-size:13px;font-variant-numeric:tabular-nums;">`,
          `<span style="color:${axisInk};">GoalRoute 约束引擎</span><span style="font-weight:600;">${dim.goalRouteScore} / 100</span>`,
          `</div>`,
          `<div style="margin-top:8px;padding-top:6px;border-top:1px solid ${gridLine};font-family:ui-monospace,monospace;font-size:13px;font-weight:600;color:${deltaInk};">净提升 ${dim.deltaLabel}</div>`,
        ].join('');
      },
    },
    xAxis: {
      type: 'category',
      data: categories,
      axisLine: {
        lineStyle: { color: gridLine },
      },
      axisTick: { show: false },
      axisLabel: {
        color: axisInk,
        fontSize: 13,
        interval: 0,
        margin: 14,
      },
    },
    yAxis: {
      type: 'value',
      min: 0,
      max: 115,
      interval: 25,
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: {
        lineStyle: {
          color: gridLine,
          type: 'dashed',
        },
      },
      axisLabel: {
        color: axisInk,
        fontSize: 13,
        formatter: (value: number) => (value <= 100 ? `${value}` : ''),
      },
    },
    series: [
      {
        name: '传统大模型直出',
        type: 'bar',
        barMaxWidth: 28,
        barGap: '28%',
        data: baselineValues,
        itemStyle: {
          color: baselineFill,
          borderRadius: [5, 5, 0, 0],
        },
        emphasis: {
          itemStyle: {
            color: baselineHover,
          },
        },
        label: {
          show: true,
          position: 'top',
          distance: 7,
          color: axisInk,
          fontSize: 13,
          fontWeight: 500,
          fontFamily:
            '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
        },
      },
      {
        name: 'GoalRoute 约束引擎',
        type: 'bar',
        barMaxWidth: 28,
        data: goalRouteData,
        itemStyle: {
          color: goalRouteFill,
          borderRadius: [5, 5, 0, 0],
        },
        emphasis: {
          itemStyle: {
            color: goalRouteHover,
          },
        },
        label: {
          show: true,
          position: 'top',
          distance: 8,
          color: deltaInk,
          fontSize: 13,
          fontWeight: 700,
          fontFamily:
            '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
          formatter: (param: unknown) => {
            const entry = param as { data?: { deltaLabel?: string } };
            return entry.data?.deltaLabel ?? '';
          },
        },
      },
    ],
  };
}

export function AbComparisonLab({
  apiBaseUrl,
  autoRun = false,
  onComplete,
  className,
}: AbComparisonLabProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const previewSeed = useMemo(() => getOfflineBenchmarkPreview(), []);
  const initialPersisted = useMemo(() => readPersistedLabState(), []);

  const [themeMode, setThemeMode] = useState<ShowcaseThemeMode>(readDocumentThemeMode);
  const [phase, setPhase] = useState<RunPhase>(() =>
    initialPersisted ? 'completed' : 'idle',
  );
  const [benchmark, setBenchmark] = useState<AbBenchmarkResponse>(
    () => initialPersisted?.benchmark ?? previewSeed,
  );
  const [settledCount, setSettledCount] = useState<number>(
    () => initialPersisted?.settledCount ?? 0,
  );
  const [evaluatingIndex, setEvaluatingIndex] = useState<number>(-1);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const chartHostRef = useRef<HTMLDivElement | null>(null);
  const chartInstanceRef = useRef<ECharts | null>(null);
  const timersRef = useRef<number[]>([]);
  const runTokenRef = useRef<number>(0);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const clearScheduledTimers = useCallback(() => {
    for (const id of timersRef.current) {
      globalThis.clearTimeout(id);
    }
    timersRef.current = [];
  }, []);

  // 实时跟踪文档深浅主题切换，重绘 ECharts
  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const root = document.documentElement;
    const observer = new MutationObserver(() => {
      setThemeMode(readDocumentThemeMode());
    });
    observer.observe(root, {
      attributes: true,
      attributeFilter: ['data-theme', 'class'],
    });
    return () => observer.disconnect();
  }, []);

  const triggerRestrainedConfetti = useCallback(
    (mode: ShowcaseThemeMode) => {
      if (prefersReducedMotion || !canUseCanvasRenderer()) return;
      try {
        void confetti({
          particleCount: 32,
          spread: 52,
          startVelocity: 26,
          scalar: 0.78,
          ticks: 110,
          origin: { x: 0.72, y: 0.42 },
          colors:
            mode === 'dark'
              ? ['#F5A623', '#818CF8', '#34D399', '#F4F6FA']
              : ['#A83D1B', '#4338CA', '#046C4E', '#181716'],
        });
      } catch {
        // 无 canvas 或受限环境安全跳过
      }
    },
    [prefersReducedMotion],
  );

  const handleRun = useCallback(async () => {
    clearScheduledTimers();
    const token = runTokenRef.current + 1;
    runTokenRef.current = token;

    setExportNotice(null);
    setPhase('fetching');
    setSettledCount(0);
    setEvaluatingIndex(0);

    const response = await runAbBenchmark(apiBaseUrl);
    if (runTokenRef.current !== token) return;

    setBenchmark(response);
    setPhase('running');

    const totalCases = response.cases.length;
    const stepMs = prefersReducedMotion ? 50 : 180;

    for (let i = 0; i < totalCases; i += 1) {
      const startTimer = globalThis.setTimeout(() => {
        if (runTokenRef.current !== token) return;
        setEvaluatingIndex(i);
      }, i * stepMs);
      timersRef.current.push(Number(startTimer));

      const settleTimer = globalThis.setTimeout(() => {
        if (runTokenRef.current !== token) return;
        const nextSettled = i + 1;
        setSettledCount(nextSettled);
        if (nextSettled >= totalCases) {
          setEvaluatingIndex(-1);
          setPhase('completed');
          writePersistedLabState(response);
          onCompleteRef.current?.(response);
          triggerRestrainedConfetti(readDocumentThemeMode());
        }
      }, i * stepMs + Math.round(stepMs * 0.65));
      timersRef.current.push(Number(settleTimer));
    }
  }, [apiBaseUrl, clearScheduledTimers, prefersReducedMotion, triggerRestrainedConfetti]);

  const handleReset = useCallback(() => {
    runTokenRef.current += 1;
    clearScheduledTimers();
    clearPersistedLabState();
    setBenchmark(previewSeed);
    setPhase('idle');
    setSettledCount(0);
    setEvaluatingIndex(-1);
    setExportNotice(null);
  }, [clearScheduledTimers, previewSeed]);

  useEffect(() => {
    if (autoRun && !initialPersisted) {
      void handleRun();
    }
    return () => {
      runTokenRef.current += 1;
      clearScheduledTimers();
    };
  }, [autoRun, clearScheduledTimers, handleRun, initialPersisted]);

  // ECharts v6 挂载、自适应与双模主题同步
  useEffect(() => {
    const host = chartHostRef.current;
    if (!host || !canUseCanvasRenderer()) return;

    let chart = chartInstanceRef.current;
    try {
      if (!chart) {
        chart = echarts.init(host, undefined, { renderer: 'canvas' });
        chartInstanceRef.current = chart;
      }
      chart.setOption(
        buildChartOption(benchmark.dimensions, themeMode, prefersReducedMotion),
        true,
      );
    } catch {
      return;
    }

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        try {
          chartInstanceRef.current?.resize();
        } catch {
          // 忽略卸载竞态
        }
      });
      resizeObserver.observe(host);
    }

    return () => {
      resizeObserver?.disconnect();
    };
  }, [benchmark.dimensions, themeMode, prefersReducedMotion]);

  useEffect(() => {
    return () => {
      try {
        chartInstanceRef.current?.dispose();
      } catch {
        // 安全释放
      }
      chartInstanceRef.current = null;
    };
  }, []);

  const handleExportPng = useCallback(() => {
    const chart = chartInstanceRef.current;
    if (!chart) {
      setExportNotice('当前预览环境不支持高清图片导出');
      return;
    }
    try {
      const dataUrl = chart.getDataURL({
        type: 'png',
        pixelRatio: 2,
        backgroundColor: themeMode === 'dark' ? '#141822' : '#FFFFFF',
      });
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `goalroute-ab-benchmark-${themeMode}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setExportNotice('已导出 2 倍高清对比图（PNG）');
    } catch {
      setExportNotice('导出失败，请在标准浏览器窗口中重试');
    }
  }, [themeMode]);

  const isDark = themeMode === 'dark';
  const isBusy = phase === 'fetching' || phase === 'running';
  const isCompleted = phase === 'completed';

  const maxCaseSolveMs = useMemo(() => {
    return benchmark.cases.reduce(
      (max, item) => Math.max(max, item.goalRouteSolveMs),
      0,
    );
  }, [benchmark.cases]);

  const leftBorderColor = 'var(--gr-sc-fail-border)';
  const leftWashBg = 'var(--gr-sc-fail-wash)';
  const leftSemanticInk = 'var(--gr-sc-fail-ink)';

  const rightWashBg = 'var(--gr-sc-pass-wash)';
  const rightSemanticInk = 'var(--gr-sc-pass-ink)';

  const sourceLabel = benchmark.source === 'live-api' ? '实时接口评测' : '内置实测基准';

  return (
    <section
      aria-label="正反对比实验室"
      className={cn('space-y-6', className)}
      data-testid="ab-comparison-lab"
    >
      {/* 顶部控制栏 */}
      <div
        className="flex flex-col gap-4 rounded-[16px] border p-5 sm:flex-row sm:items-center sm:justify-between"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--gr-border)',
          boxShadow: 'var(--gr-specular-top)',
        }}
      >
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="gr-sc-gem-icon" data-tone="amber" aria-hidden="true">
              <Scale className="size-[18px]" strokeWidth={1.6} />
            </span>
            <h2
              className="text-[20px] font-semibold tracking-[-0.02em]"
              style={{ color: 'var(--gr-ink-1)' }}
            >
              正反对比实验室
            </h2>
            <span
              className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[13px] font-medium"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--gr-border)',
                color: 'var(--gr-ink-2)',
              }}
            >
              <span
                className="inline-block size-2 rounded-full"
                style={{
                  backgroundColor: isCompleted ? rightSemanticInk : 'var(--gr-sc-accent-ink)',
                }}
              />
              {isCompleted ? `${sourceLabel} · 结果已保存` : '6 项典型场景就绪'}
            </span>
          </div>

          <p className="text-[14.5px] leading-[1.65]" style={{ color: 'var(--gr-ink-2)' }}>
            {phase === 'idle' &&
              '用同一套 6 项常见高压排期场景，直观对比「传统大模型直出」与「GoalRoute 约束引擎」的实际结果。'}
            {isBusy &&
              `正在逐项运行 6 项对比场景（已完成 ${settledCount}/${benchmark.cases.length} 项）…`}
            {isCompleted && (
              <span className="inline-flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <span>
                  实验完成：GoalRoute{' '}
                  <strong
                    className="font-mono font-semibold tabular-nums"
                    style={{ color: rightSemanticInk }}
                  >
                    {benchmark.guardrailsPassed}/{benchmark.guardrailsTotal}
                  </strong>{' '}
                  项全部稳妥拦截
                </span>
                <span aria-hidden="true" style={{ color: 'var(--gr-text-muted)' }}>·</span>
                <span
                  className="font-mono text-[13.5px] tabular-nums"
                  style={{ color: 'var(--gr-sc-ink-muted)' }}
                >
                  单次冲突求解均 ≤ {Math.max(18, maxCaseSolveMs)} ms（6 项累计{' '}
                  <NumberTicker
                    value={benchmark.totalSolveMs}
                    startValue={benchmark.totalSolveMs}
                    suffix=" ms"
                  />
                  ）
                </span>
              </span>
            )}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleReset}
            disabled={phase === 'idle'}
            data-testid="ab-reset-button"
            className="gr-sc-cta-ghost h-10 rounded-[10px] px-3.5 text-[13.5px]"
          >
            <RotateCcw className="size-4" strokeWidth={1.6} aria-hidden="true" />
            <span>重置实验</span>
          </button>

          <button
            type="button"
            onClick={() => void handleRun()}
            disabled={isBusy}
            data-testid="ab-run-button"
            className="gr-sc-cta-primary h-10 rounded-[10px] px-4 text-[14px]"
          >
            {isBusy ? (
              <Loader2 className="size-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Play className="size-4" strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>运行 6 项压力对比实验</span>
          </button>
        </div>
      </div>

      {/* 双栏并置对比卡（左：传统大模型直出 vs 右：GoalRoute 约束引擎） */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* 左栏：传统大模型直出 */}
        <div
          className="relative flex flex-col overflow-hidden rounded-[16px]"
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: `1px solid ${leftBorderColor}`,
            boxShadow: 'var(--gr-specular-top)',
          }}
          data-testid="ab-column-baseline"
        >
          <div
            className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-4"
            style={{
              backgroundColor: leftWashBg,
              borderColor: 'var(--gr-border)',
            }}
          >
            <div className="flex items-center gap-2.5">
              <span
                className="inline-block size-2 shrink-0 rounded-full"
                style={{ backgroundColor: leftSemanticInk }}
              />
              <span className="text-[15.5px] font-semibold" style={{ color: 'var(--gr-ink-1)' }}>
                传统大模型直出
              </span>
              <span className="text-[13px]" style={{ color: 'var(--gr-sc-ink-muted)' }}>
                无约束对话
              </span>
            </div>
            <span
              className="font-mono text-[13px] font-medium tabular-nums"
              style={{ color: settledCount > 0 ? leftSemanticInk : 'var(--gr-sc-ink-muted)' }}
            >
              {settledCount > 0 ? `${settledCount} 项出现排期问题` : '待运行 6 项测试'}
            </span>
          </div>

          <div className="divide-y divide-[var(--gr-border)] px-5 py-2">
            {benchmark.cases.map((item, idx) => {
              const isSettled = idx < settledCount;
              const isEvaluating = idx === evaluatingIndex && isBusy;
              const seq = String(idx + 1).padStart(2, '0');

              return (
                <div key={item.id} className="py-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {isEvaluating ? (
                        <Loader2
                          className="size-4 shrink-0 animate-spin"
                          strokeWidth={1.75}
                          style={{ color: 'var(--gr-sc-ink-muted)' }}
                          aria-hidden="true"
                        />
                      ) : isSettled ? (
                        <AlertCircle
                          className="size-4 shrink-0"
                          strokeWidth={1.75}
                          style={{ color: leftSemanticInk }}
                          aria-hidden="true"
                        />
                      ) : (
                        <span
                          className="inline-block size-2 shrink-0 rounded-full"
                          style={{ backgroundColor: 'var(--gr-border-strong)' }}
                        />
                      )}
                      <span
                        className="font-mono text-[13px] tabular-nums"
                        style={{ color: 'var(--gr-sc-ink-muted)' }}
                      >
                        {seq}
                      </span>
                      <span
                        className="truncate text-[14.5px] font-semibold"
                        style={{ color: 'var(--gr-ink-1)' }}
                      >
                        {item.scenarioTitle}
                      </span>
                    </div>

                    {isSettled ? (
                      <span
                        className="shrink-0 font-mono text-[13px] font-semibold tabular-nums"
                        style={{ color: leftSemanticInk }}
                      >
                        {item.baselineMetric}
                      </span>
                    ) : (
                      <span
                        className="shrink-0 text-[13px]"
                        style={{ color: 'var(--gr-sc-ink-muted)' }}
                      >
                        {isEvaluating ? '检测中…' : item.category}
                      </span>
                    )}
                  </div>

                  {isSettled ? (
                    <motion.div
                      initial={prefersReducedMotion ? false : { opacity: 0, y: 5 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                      className="mt-2 space-y-1 pl-6"
                    >
                      <div
                        className="text-[14px] font-medium leading-[1.5]"
                        style={{ color: 'var(--gr-ink-1)' }}
                      >
                        {item.baselineFailureTitle}
                      </div>
                      <p
                        className="text-[13.5px] leading-[1.6]"
                        style={{ color: 'var(--gr-ink-2)' }}
                      >
                        {item.baselineFailureDetail}
                      </p>
                    </motion.div>
                  ) : (
                    <p
                      className="mt-2 pl-6 text-[13.5px] leading-[1.6]"
                      style={{ color: 'var(--gr-sc-ink-muted)' }}
                    >
                      {isEvaluating
                        ? '正在向普通对话模型发送场景指令并检查排期风险…'
                        : item.scenarioPrompt}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* 右栏：GoalRoute 约束引擎 */}
        <div
          className="gr-sc-ab-goalroute relative flex flex-col overflow-hidden rounded-[16px]"
          style={{
            backgroundColor: 'var(--bg-surface)',
          }}
          data-testid="ab-column-goalroute"
        >
          {isCompleted && isDark && <BorderBeam active tone="amber" size={150} duration={7} />}

          <div
            className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-4"
            style={{
              backgroundColor: rightWashBg,
              borderColor: 'var(--gr-border)',
            }}
          >
            <div className="flex items-center gap-2.5">
              <span
                className="inline-block size-2 shrink-0 rounded-full"
                style={{ backgroundColor: rightSemanticInk }}
              />
              <span className="text-[15.5px] font-semibold" style={{ color: 'var(--gr-ink-1)' }}>
                GoalRoute 约束引擎
              </span>
              <span className="text-[13px]" style={{ color: 'var(--gr-sc-ink-muted)' }}>
                主动防错保护
              </span>
            </div>

            <div className="flex items-center gap-2.5 font-mono text-[13px] font-medium tabular-nums">
              <span style={{ color: settledCount > 0 ? rightSemanticInk : 'var(--gr-sc-ink-muted)' }}>
                {settledCount > 0 ? (
                  <>
                    {isCompleted ? (
                      <NumberTicker
                        key="done-count"
                        value={benchmark.guardrailsPassed}
                        startValue={benchmark.guardrailsPassed}
                      />
                    ) : (
                      <NumberTicker value={settledCount} />
                    )}
                    /{benchmark.cases.length} 全部通过
                  </>
                ) : (
                  '6 项防线就绪'
                )}
              </span>
            </div>
          </div>

          <div className="divide-y divide-[var(--gr-border)] px-5 py-2">
            {benchmark.cases.map((item, idx) => {
              const isSettled = idx < settledCount;
              const isEvaluating = idx === evaluatingIndex && isBusy;
              const seq = String(idx + 1).padStart(2, '0');

              return (
                <div key={item.id} className="py-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {isEvaluating ? (
                        <Loader2
                          className="size-4 shrink-0 animate-spin"
                          strokeWidth={1.75}
                          style={{ color: rightSemanticInk }}
                          aria-hidden="true"
                        />
                      ) : isSettled ? (
                        <CheckCircle2
                          className="size-4 shrink-0"
                          strokeWidth={1.75}
                          style={{ color: rightSemanticInk }}
                          aria-hidden="true"
                        />
                      ) : (
                        <ShieldCheck
                          className="size-4 shrink-0"
                          strokeWidth={1.6}
                          style={{ color: 'var(--gr-sc-ink-muted)' }}
                          aria-hidden="true"
                        />
                      )}
                      <span
                        className="font-mono text-[13px] tabular-nums"
                        style={{ color: 'var(--gr-sc-ink-muted)' }}
                      >
                        {seq}
                      </span>
                      <span
                        className="truncate text-[14.5px] font-semibold"
                        style={{ color: 'var(--gr-ink-1)' }}
                      >
                        {item.guardrailName}
                      </span>
                    </div>

                    {isSettled ? (
                      <span
                        className="shrink-0 font-mono text-[13px] font-semibold tabular-nums"
                        style={{ color: rightSemanticInk }}
                      >
                        <NumberTicker
                          value={item.goalRouteSolveMs}
                          startValue={item.goalRouteSolveMs}
                          suffix=" ms"
                        />
                      </span>
                    ) : (
                      <span
                        className="shrink-0 text-[13px]"
                        style={{ color: 'var(--gr-sc-ink-muted)' }}
                      >
                        {isEvaluating ? '求解中…' : '待检验'}
                      </span>
                    )}
                  </div>

                  {isSettled ? (
                    <motion.div
                      initial={prefersReducedMotion ? false : { opacity: 0, y: 5 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                      className="mt-2 space-y-1 pl-6"
                    >
                      <div
                        className="text-[14px] font-medium leading-[1.5]"
                        style={{ color: 'var(--gr-ink-1)' }}
                      >
                        {item.goalRouteGuardrailTitle}
                      </div>
                      <p
                        className="text-[13.5px] leading-[1.6]"
                        style={{ color: 'var(--gr-ink-2)' }}
                      >
                        {item.goalRouteGuardrailDetail}
                      </p>
                    </motion.div>
                  ) : (
                    <p
                      className="mt-2 pl-6 text-[13.5px] leading-[1.6]"
                      style={{ color: 'var(--gr-sc-ink-muted)' }}
                    >
                      {isEvaluating
                        ? '正在执行约束平衡与冲突避让求解…'
                        : '点击上方运行按钮，实时查看每项保护规则的拦截结果与耗时。'}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 下方五维量化对比（水平进度条对比行 + ECharts v6 分组柱图） */}
      <SpotlightCard
        active={isCompleted}
        data-testid="ab-dimensions-card"
        className="rounded-[16px]"
        innerClassName="p-5 sm:p-6"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <BarChart3
                className="size-4 shrink-0"
                strokeWidth={1.6}
                style={{ color: 'var(--gr-sc-accent-ink)' }}
                aria-hidden="true"
              />
              <h3 className="text-[16.5px] font-semibold" style={{ color: 'var(--gr-ink-1)' }}>
                五项核心表现对比评分
              </h3>
            </div>
            <p className="text-[13.5px]" style={{ color: 'var(--gr-sc-ink-muted)' }}>
              百分制实测（0–100），柱顶标注 GoalRoute 相对传统大模型直出的净提升幅度
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <div
              className="flex items-center gap-4 text-[13px]"
              style={{ color: 'var(--gr-ink-2)' }}
            >
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block size-3 rounded-[3px]"
                  style={{ backgroundColor: isDark ? '#47526B' : '#C4BCB0' }}
                />
                传统大模型直出
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block size-3 rounded-[3px]"
                  style={{ backgroundColor: isDark ? '#F5A623' : '#A83D1B' }}
                />
                GoalRoute 约束引擎
              </span>
            </div>

            <button
              type="button"
              onClick={handleExportPng}
              className="gr-sc-cta-ghost h-9 rounded-[8px] px-3 text-[13px]"
            >
              <Download className="size-4" strokeWidth={1.6} aria-hidden="true" />
              <span>导出高清对比图</span>
            </button>
          </div>
        </div>

        {exportNotice && (
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={SHOWCASE_SPRINGS.snappy}
            role="status"
            className="mt-3 text-[13px] font-medium"
            style={{ color: 'var(--gr-sc-pass-ink)' }}
          >
            {exportNotice}
          </motion.div>
        )}

        {/* ECharts v6 五维分组柱图（所有文字 >= 13px，双模高对比） */}
        <div className="mt-4">
          <div
            ref={chartHostRef}
            data-testid="ab-echarts-container"
            role="img"
            aria-label="传统大模型直出与 GoalRoute 约束引擎五项核心表现对比分组柱状图"
            className="h-[300px] w-full"
          />
        </div>

        {/* 均衡单行五列量化进度卡（严格对齐上方 ECharts 五维柱，彻底消灭孤卡空洞） */}
        <div
          className="mt-5 grid grid-cols-1 gap-3 border-t pt-5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5"
          style={{ borderColor: 'var(--gr-border)' }}
        >
          {benchmark.dimensions.map((dim) => (
            <div
              key={dim.dimension}
              className="flex flex-col justify-between gap-2.5 rounded-[12px] border px-3.5 py-3"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--gr-border)',
              }}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span
                  className="truncate text-[14px] font-medium"
                  style={{ color: 'var(--gr-ink-1)' }}
                >
                  {dim.dimension}
                </span>
                <span
                  className="shrink-0 font-mono text-[13.5px] font-semibold tabular-nums"
                  style={{ color: rightSemanticInk }}
                >
                  {dim.deltaLabel}
                </span>
              </div>

              <div className="flex items-baseline justify-between gap-1 font-mono tabular-nums">
                <span className="text-[13.5px]" style={{ color: 'var(--gr-sc-ink-muted)' }}>
                  {dim.baselineScore} →{' '}
                  <strong
                    className="text-[15px] font-semibold"
                    style={{ color: 'var(--gr-ink-1)' }}
                  >
                    {dim.goalRouteScore}
                  </strong>
                </span>
                <span className="text-[13px]" style={{ color: 'var(--gr-sc-ink-muted)' }}>
                  / 100
                </span>
              </div>

              <div className="space-y-1.5">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface)]">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${dim.baselineScore}%`,
                      backgroundColor: isDark ? '#4B556F' : '#B8B0A4',
                    }}
                  />
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-surface)]">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${dim.goalRouteScore}%`,
                      backgroundColor: isDark ? '#F5A623' : '#A83D1B',
                    }}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </SpotlightCard>

      {/* 默认折叠：底层算法与校验细节 */}
      <TechHoodDisclosure
        title="展开技术明细"
        summary="查看 6 项压测背后的求解模型、状态锁与版本回退实现"
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {benchmark.cases.map((item, idx) => (
            <div
              key={item.id}
              className="rounded-[12px] border p-3.5"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--gr-border)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Cpu
                    className="size-4 shrink-0"
                    strokeWidth={1.6}
                    style={{ color: 'var(--gr-sc-accent-ink)' }}
                    aria-hidden="true"
                  />
                  <span className="text-[13.5px] font-semibold" style={{ color: 'var(--gr-ink-1)' }}>
                    {String(idx + 1).padStart(2, '0')} · {item.guardrailName}
                  </span>
                </div>
                <span
                  className="font-mono text-[13px] tabular-nums"
                  style={{ color: 'var(--gr-sc-ink-muted)' }}
                >
                  {item.goalRouteSolveMs} ms
                </span>
              </div>
              <p className="mt-2 text-[13px] leading-[1.6]" style={{ color: 'var(--gr-ink-2)' }}>
                {item.techDetail}
              </p>
            </div>
          ))}
        </div>
      </TechHoodDisclosure>
    </section>
  );
}
