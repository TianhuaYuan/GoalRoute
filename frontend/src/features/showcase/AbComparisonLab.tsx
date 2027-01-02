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
import { cn } from '@/lib/utils';
import {
  BorderBeam,
  NumberTicker,
  SHOWCASE_SPRINGS,
  SpotlightCard,
  TechHoodDisclosure,
} from './ShowcasePrimitives';
import { getOfflineBenchmarkPreview, runAbBenchmark } from './benchmarkApi';
import type { AbBenchmarkResponse, AbDimensionScore, ShowcaseThemeMode } from './types';

export interface AbComparisonLabProps {
  apiBaseUrl?: string;
  autoRun?: boolean;
  onComplete?: (result: AbBenchmarkResponse) => void;
  className?: string;
}

type RunPhase = 'idle' | 'fetching' | 'running' | 'completed';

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
  const axisInk = isDark ? '#A1A1AA' : '#52525B';
  const gridLine = isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(15, 23, 42, 0.07)';
  const baselineFill = isDark ? '#3F3F46' : '#D4D4D8';
  const baselineHover = isDark ? '#52525B' : '#A1A1AA';
  const goalRouteFill = isDark
    ? new echarts.graphic.LinearGradient(0, 0, 0, 1, [
        { offset: 0, color: '#FAFAFA' },
        { offset: 1, color: '#A1A1AA' },
      ])
    : '#18181B';
  const goalRouteHover = isDark ? '#FFFFFF' : '#27272A';
  const deltaInk = isDark ? '#52C79A' : '#1B7354';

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
      top: 40,
      right: 18,
      bottom: 34,
      left: 42,
      containLabel: false,
    },
    tooltip: {
      trigger: 'axis',
      axisPointer: {
        type: 'shadow',
        shadowStyle: {
          color: isDark ? 'rgba(255, 255, 255, 0.035)' : 'rgba(15, 23, 42, 0.035)',
        },
      },
      backgroundColor: isDark ? '#18181B' : '#FFFFFF',
      borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(15, 23, 42, 0.12)',
      borderWidth: 1,
      padding: [10, 12],
      textStyle: {
        color: isDark ? '#FAFAFA' : '#18181B',
        fontSize: 12,
      },
      formatter: (params: unknown) => {
        const list = Array.isArray(params) ? params : [];
        if (list.length === 0) return '';
        const first = list[0] as { axisValueLabel?: string; dataIndex?: number };
        const idx = typeof first.dataIndex === 'number' ? first.dataIndex : 0;
        const dim = dimensions[idx];
        if (!dim) return '';
        return [
          `<div style="font-weight:600;margin-bottom:6px;">${dim.dimension}</div>`,
          `<div style="display:flex;justify-content:space-between;gap:18px;font-variant-numeric:tabular-nums;">`,
          `<span style="color:${axisInk};">普通 AI 对话</span><span>${dim.baselineScore} / 100</span>`,
          `</div>`,
          `<div style="display:flex;justify-content:space-between;gap:18px;margin-top:3px;font-variant-numeric:tabular-nums;">`,
          `<span style="color:${axisInk};">GoalRoute 控制引擎</span><span style="font-weight:600;">${dim.goalRouteScore} / 100</span>`,
          `</div>`,
          `<div style="margin-top:6px;padding-top:5px;border-top:1px solid ${gridLine};font-family:ui-monospace,monospace;font-size:11px;color:${deltaInk};">净增幅 ${dim.deltaLabel}</div>`,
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
        fontSize: 12,
        interval: 0,
        margin: 12,
      },
    },
    yAxis: {
      type: 'value',
      min: 0,
      max: 112,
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
        fontSize: 11,
        formatter: (value: number) => (value <= 100 ? `${value}` : ''),
      },
    },
    series: [
      {
        name: '普通 AI 对话',
        type: 'bar',
        barMaxWidth: 22,
        barGap: '24%',
        data: baselineValues,
        itemStyle: {
          color: baselineFill,
          borderRadius: [4, 4, 0, 0],
        },
        emphasis: {
          itemStyle: {
            color: baselineHover,
          },
        },
      },
      {
        name: 'GoalRoute 控制引擎',
        type: 'bar',
        barMaxWidth: 22,
        data: goalRouteData,
        itemStyle: {
          color: goalRouteFill,
          borderRadius: [4, 4, 0, 0],
        },
        emphasis: {
          itemStyle: {
            color: goalRouteHover,
          },
        },
        label: {
          show: true,
          position: 'top',
          distance: 7,
          color: deltaInk,
          fontSize: 11,
          fontWeight: 600,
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

  const [themeMode, setThemeMode] = useState<ShowcaseThemeMode>(readDocumentThemeMode);
  const [phase, setPhase] = useState<RunPhase>('idle');
  const [benchmark, setBenchmark] = useState<AbBenchmarkResponse>(previewSeed);
  const [settledCount, setSettledCount] = useState<number>(0);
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

  // 监听 document.documentElement 的 data-theme / class 变更，实时刷新双模色板与 ECharts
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
          particleCount: 34,
          spread: 52,
          startVelocity: 26,
          scalar: 0.78,
          ticks: 110,
          origin: { x: 0.72, y: 0.42 },
          colors:
            mode === 'dark'
              ? ['#FAFAFA', '#A1A1AA', '#52C79A', '#E4E4E7']
              : ['#18181B', '#71717A', '#1B7354', '#A1A1AA'],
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
    const stepMs = prefersReducedMotion ? 60 : 200;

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
    setPhase('idle');
    setSettledCount(0);
    setEvaluatingIndex(-1);
    setExportNotice(null);
  }, [clearScheduledTimers]);

  useEffect(() => {
    if (autoRun) {
      void handleRun();
    }
    return () => {
      runTokenRef.current += 1;
      clearScheduledTimers();
    };
  }, [autoRun, clearScheduledTimers, handleRun]);

  // ECharts v6 挂载、自适应与双模主题同步（jsdom 下安全跳过 canvas 初始化）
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
      setExportNotice('当前预览环境不支持高清位图导出');
      return;
    }
    try {
      const dataUrl = chart.getDataURL({
        type: 'png',
        pixelRatio: 2,
        backgroundColor: themeMode === 'dark' ? '#131419' : '#FFFFFF',
      });
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `goalroute-ab-benchmark-${themeMode}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setExportNotice('已导出 2x 论文高清图 (PNG)');
    } catch {
      setExportNotice('导出失败，请在浏览器标准窗口重试');
    }
  }, [themeMode]);

  const isDark = themeMode === 'dark';
  const isBusy = phase === 'fetching' || phase === 'running';
  const isCompleted = phase === 'completed';

  const settledSolveMs = useMemo(() => {
    return benchmark.cases
      .slice(0, settledCount)
      .reduce((acc, item) => acc + item.goalRouteSolveMs, 0);
  }, [benchmark.cases, settledCount]);

  // 遵循 #3(c) 极克制语义边界与顶区微洗染（严禁整卡染红/染绿），直连 showcase.css 双模变量
  const leftBorderColor = 'var(--gr-sc-fail-border)';
  const leftWashBg = 'var(--gr-sc-fail-wash)';
  const leftSemanticInk = 'var(--gr-sc-fail-ink)';

  const rightBorderColor = 'var(--gr-sc-pass-border)';
  const rightWashBg = 'var(--gr-sc-pass-wash)';
  const rightSemanticInk = 'var(--gr-sc-pass-ink)';

  const sourceLabel =
    benchmark.source === 'live-api' ? '实时接口驱动' : '本地离线基准引擎';

  return (
    <section
      aria-label="正反压力对比实验室"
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
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-[10px] border"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--gr-border)',
                color: 'var(--gr-ink-1)',
              }}
            >
              <Scale className="size-4" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <h2
              className="text-[20px] font-semibold tracking-[-0.02em]"
              style={{ color: 'var(--gr-ink-1)' }}
            >
              正反压力对比实验室
            </h2>
            <span
              className="inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[12px]"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--gr-border)',
                color: 'var(--gr-ink-2)',
              }}
            >
              <span
                className="inline-block size-1.5 rounded-full"
                style={{
                  backgroundColor: isCompleted ? rightSemanticInk : 'var(--gr-ink-3)',
                }}
              />
              {isCompleted ? sourceLabel : '离线自动兜底就绪'}
            </span>
          </div>

          <p className="text-[13px] leading-relaxed" style={{ color: 'var(--gr-ink-2)' }}>
            {phase === 'idle' &&
              '同一套 6 项极端压测输入，现场对比普通 AI 对话与 GoalRoute 硬约束控制引擎的执行边界。'}
            {isBusy &&
              `正在逐条执行 6 项压力对比（已完成 ${settledCount}/${benchmark.cases.length} 项）…`}
            {isCompleted && (
              <span className="inline-flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <span>
                  实验完成：GoalRoute 达成{' '}
                  <strong className="font-mono font-semibold tabular-nums" style={{ color: rightSemanticInk }}>
                    {benchmark.guardrailsPassed}/{benchmark.guardrailsTotal}
                  </strong>{' '}
                  项硬护栏全绿拦截
                </span>
                <span style={{ color: 'var(--gr-border-strong)' }}>·</span>
                <span className="font-mono text-[12px] tabular-nums" style={{ color: 'var(--gr-ink-3)' }}>
                  总求解耗时{' '}
                  <NumberTicker
                    value={benchmark.totalSolveMs}
                    startValue={benchmark.totalSolveMs}
                    suffix=" ms"
                  />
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
            className="gr-sc-cta-ghost h-9 rounded-[10px] px-3.5 text-[13px]"
          >
            <RotateCcw className="size-4" strokeWidth={1.75} aria-hidden="true" />
            <span>重置</span>
          </button>

          <button
            type="button"
            onClick={() => void handleRun()}
            disabled={isBusy}
            className="gr-sc-cta-primary h-9 rounded-[10px] px-4 text-[13px]"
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

      {/* 双栏正反对比（左淡红故障 vs 右淡绿护栏，底色保持中性 --bg-surface） */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* 左栏：普通 AI 对话对照组 */}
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
            className="flex items-center justify-between gap-3 border-b px-5 py-3.5"
            style={{
              backgroundColor: leftWashBg,
              borderColor: 'var(--gr-border)',
            }}
          >
            <div className="flex items-center gap-2.5">
              <span
                className="inline-block size-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: leftSemanticInk }}
              />
              <span className="text-[14px] font-semibold" style={{ color: 'var(--gr-ink-1)' }}>
                普通 AI 对话
              </span>
              <span className="text-[12px]" style={{ color: 'var(--gr-ink-3)' }}>
                无约束对照组
              </span>
            </div>
            <span
              className="font-mono text-[12px] tabular-nums"
              style={{ color: settledCount > 0 ? leftSemanticInk : 'var(--gr-ink-3)' }}
            >
              {settledCount > 0 ? `${settledCount} 项触发故障` : '待执行 6 项压测'}
            </span>
          </div>

          <div className="divide-y divide-[var(--gr-border)] px-5 py-2">
            {benchmark.cases.map((item, idx) => {
              const isSettled = idx < settledCount;
              const isEvaluating = idx === evaluatingIndex && isBusy;
              const seq = String(idx + 1).padStart(2, '0');

              return (
                <div key={item.id} className="py-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      {isEvaluating ? (
                        <Loader2
                          className="size-4 shrink-0 animate-spin"
                          strokeWidth={1.75}
                          style={{ color: 'var(--gr-ink-3)' }}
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
                          className="inline-block size-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: 'var(--gr-border-strong)' }}
                        />
                      )}
                      <span
                        className="font-mono text-[11px] tabular-nums"
                        style={{ color: 'var(--gr-ink-3)' }}
                      >
                        {seq}
                      </span>
                      <span
                        className="truncate text-[13px] font-medium"
                        style={{ color: 'var(--gr-ink-1)' }}
                      >
                        {item.scenarioTitle}
                      </span>
                    </div>

                    {isSettled ? (
                      <span
                        className="shrink-0 font-mono text-[11px] font-medium tabular-nums"
                        style={{ color: leftSemanticInk }}
                      >
                        {item.baselineMetric}
                      </span>
                    ) : (
                      <span className="shrink-0 text-[11px]" style={{ color: 'var(--gr-ink-3)' }}>
                        {isEvaluating ? '评估中…' : item.category}
                      </span>
                    )}
                  </div>

                  {isSettled ? (
                    <motion.div
                      initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                      className="mt-2 space-y-1 pl-6"
                    >
                      <div
                        className="text-[13px] font-medium leading-snug"
                        style={{ color: 'var(--gr-ink-1)' }}
                      >
                        {item.baselineFailureTitle}
                      </div>
                      <p
                        className="text-[12px] leading-relaxed"
                        style={{ color: 'var(--gr-ink-2)' }}
                      >
                        {item.baselineFailureDetail}
                      </p>
                    </motion.div>
                  ) : (
                    <p
                      className="mt-1.5 pl-6 text-[12px] leading-relaxed"
                      style={{ color: 'var(--gr-ink-3)' }}
                    >
                      {isEvaluating
                        ? '正在向通用对话模型下发压力指令并检测排期失效点…'
                        : item.scenarioPrompt}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* 右栏：GoalRoute 控制引擎 */}
        <div
          className="relative flex flex-col overflow-hidden rounded-[16px]"
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: `1px solid ${rightBorderColor}`,
            boxShadow: 'var(--gr-specular-top)',
          }}
          data-testid="ab-column-goalroute"
        >
          {isCompleted && <BorderBeam active size={148} duration={7} />}

          <div
            className="flex items-center justify-between gap-3 border-b px-5 py-3.5"
            style={{
              backgroundColor: rightWashBg,
              borderColor: 'var(--gr-border)',
            }}
          >
            <div className="flex items-center gap-2.5">
              <span
                className="inline-block size-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: rightSemanticInk }}
              />
              <span className="text-[14px] font-semibold" style={{ color: 'var(--gr-ink-1)' }}>
                GoalRoute 控制引擎
              </span>
              <span className="text-[12px]" style={{ color: 'var(--gr-ink-3)' }}>
                硬约束护栏组
              </span>
            </div>

            <div className="flex items-center gap-2.5 font-mono text-[12px] tabular-nums">
              <span style={{ color: settledCount > 0 ? rightSemanticInk : 'var(--gr-ink-3)' }}>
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
                    /{benchmark.cases.length} 拦截
                  </>
                ) : (
                  '6 重护栏就绪'
                )}
              </span>
              {settledCount > 0 && (
                <span style={{ color: 'var(--gr-ink-3)' }}>
                  {isCompleted ? (
                    <NumberTicker
                      key="done-solve-ms"
                      value={benchmark.totalSolveMs}
                      startValue={benchmark.totalSolveMs}
                      suffix=" ms"
                    />
                  ) : (
                    <NumberTicker value={settledSolveMs} suffix=" ms" />
                  )}
                </span>
              )}
            </div>
          </div>

          <div className="divide-y divide-[var(--gr-border)] px-5 py-2">
            {benchmark.cases.map((item, idx) => {
              const isSettled = idx < settledCount;
              const isEvaluating = idx === evaluatingIndex && isBusy;
              const seq = String(idx + 1).padStart(2, '0');

              return (
                <div key={item.id} className="py-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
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
                          strokeWidth={1.75}
                          style={{ color: 'var(--gr-ink-3)' }}
                          aria-hidden="true"
                        />
                      )}
                      <span
                        className="font-mono text-[11px] tabular-nums"
                        style={{ color: 'var(--gr-ink-3)' }}
                      >
                        {seq}
                      </span>
                      <span
                        className="truncate text-[13px] font-medium"
                        style={{ color: 'var(--gr-ink-1)' }}
                      >
                        {item.guardrailName}
                      </span>
                    </div>

                    {isSettled ? (
                      <span
                        className="shrink-0 font-mono text-[11px] font-medium tabular-nums"
                        style={{ color: rightSemanticInk }}
                      >
                        <NumberTicker
                          value={item.goalRouteSolveMs}
                          startValue={item.goalRouteSolveMs}
                          suffix=" ms"
                        />
                      </span>
                    ) : (
                      <span className="shrink-0 text-[11px]" style={{ color: 'var(--gr-ink-3)' }}>
                        {isEvaluating ? '求解中…' : '待护栏检验'}
                      </span>
                    )}
                  </div>

                  {isSettled ? (
                    <motion.div
                      initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                      className="mt-2 space-y-1 pl-6"
                    >
                      <div
                        className="text-[13px] font-medium leading-snug"
                        style={{ color: 'var(--gr-ink-1)' }}
                      >
                        {item.goalRouteGuardrailTitle}
                      </div>
                      <p
                        className="text-[12px] leading-relaxed"
                        style={{ color: 'var(--gr-ink-2)' }}
                      >
                        {item.goalRouteGuardrailDetail}
                      </p>
                    </motion.div>
                  ) : (
                    <p
                      className="mt-1.5 pl-6 text-[12px] leading-relaxed"
                      style={{ color: 'var(--gr-ink-3)' }}
                    >
                      {isEvaluating
                        ? '正在执行硬约束求解、冲突核提取与状态机鉴权…'
                        : '点击运行后将实时展示护栏拦截详情与毫秒级求解耗时。'}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 技术引擎盖细节折叠披露 */}
      <TechHoodDisclosure
        title="技术引擎盖细节"
        summary="查看 6 项硬护栏底层求解机制（CP-SAT / MUS / DAG / 状态机锁 / 沙箱鉴权 / Diff 快照）"
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {benchmark.cases.map((item, idx) => (
            <div
              key={item.id}
              className="rounded-[12px] border p-3.5"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--gr-border)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Cpu
                    className="size-3.5 shrink-0"
                    strokeWidth={1.75}
                    style={{ color: 'var(--gr-ink-3)' }}
                    aria-hidden="true"
                  />
                  <span className="text-[12.5px] font-medium" style={{ color: 'var(--gr-ink-1)' }}>
                    {String(idx + 1).padStart(2, '0')} · {item.guardrailName}
                  </span>
                </div>
                <span
                  className="font-mono text-[11px] tabular-nums"
                  style={{ color: 'var(--gr-ink-3)' }}
                >
                  {item.goalRouteSolveMs} ms
                </span>
              </div>
              <p className="mt-1.5 text-[12px] leading-relaxed" style={{ color: 'var(--gr-ink-2)' }}>
                {item.techDetail}
              </p>
            </div>
          ))}
        </div>
      </TechHoodDisclosure>

      {/* 下方 ECharts v6 5 维量化对比分组柱图 */}
      <SpotlightCard
        active={isCompleted}
        data-testid="ab-dimensions-card"
        innerClassName="p-5 sm:p-6"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <BarChart3
                className="size-4 shrink-0"
                strokeWidth={1.75}
                style={{ color: 'var(--gr-ink-2)' }}
                aria-hidden="true"
              />
              <h3 className="text-[15px] font-semibold" style={{ color: 'var(--gr-ink-1)' }}>
                五维量化对比评分
              </h3>
            </div>
            <p className="text-[12px]" style={{ color: 'var(--gr-ink-3)' }}>
              百分制评测（0–100），顶部以等宽字体标注 GoalRoute 相对普通 AI 对话的净增幅
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-3 text-[12px]" style={{ color: 'var(--gr-ink-2)' }}>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block size-2.5 rounded-[3px]"
                  style={{ backgroundColor: isDark ? '#3F3F46' : '#D4D4D8' }}
                />
                普通 AI 对话
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block size-2.5 rounded-[3px]"
                  style={{ backgroundColor: isDark ? '#E4E4E7' : '#18181B' }}
                />
                GoalRoute 控制引擎
              </span>
            </div>

            <button
              type="button"
              onClick={handleExportPng}
              className="gr-sc-cta-ghost h-8 rounded-[8px] px-3 text-[12px]"
            >
              <Download className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>导出论文高清图 (PNG)</span>
            </button>
          </div>
        </div>

        {exportNotice && (
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={SHOWCASE_SPRINGS.snappy}
            role="status"
            className="mt-3 text-[12px]"
            style={{ color: 'var(--gr-ink-3)' }}
          >
            {exportNotice}
          </motion.div>
        )}

        {/* ECharts 容器（真实浏览器渲染 Canvas，jsdom 静默降级不抛错） */}
        <div className="mt-4">
          <div
            ref={chartHostRef}
            data-testid="ab-echarts-container"
            role="img"
            aria-label="普通 AI 对话与 GoalRoute 控制引擎五维量化对比分组柱状图"
            className="h-[280px] w-full"
          />
        </div>

        {/* 紧凑等宽量化汇总带（同步视觉读数与无障碍/单测可读摘要） */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 border-t pt-4 sm:grid-cols-5" style={{ borderColor: 'var(--gr-border)' }}>
          {benchmark.dimensions.map((dim) => (
            <div
              key={dim.dimension}
              className="rounded-[10px] border px-3 py-2"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--gr-border)',
              }}
            >
              <div className="truncate text-[11px]" style={{ color: 'var(--gr-ink-3)' }}>
                {dim.dimension}
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-1 font-mono tabular-nums">
                <span className="text-[12px]" style={{ color: 'var(--gr-ink-2)' }}>
                  {dim.baselineScore} →{' '}
                  <strong style={{ color: 'var(--gr-ink-1)' }}>{dim.goalRouteScore}</strong>
                </span>
                <span
                  className="text-[11px] font-semibold"
                  style={{ color: rightSemanticInk }}
                >
                  {dim.deltaLabel}
                </span>
              </div>
            </div>
          ))}
        </div>
      </SpotlightCard>
    </section>
  );
}
