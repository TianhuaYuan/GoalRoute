import dayjs from 'dayjs';
import * as echarts from 'echarts';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Code2,
  Copy,
  FileText,
  Flame,
  Layers,
  Play,
  RefreshCw,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../../lib/utils';
import { copyTextSafely, fetchWeeklyBrief } from './api';
import {
  buildFocusHeatmapOption,
  buildFocusSankeyOption,
  computeHeatmapStats,
  deriveGoalProgressFromSankey,
  formatFocusDuration,
  getFocusChartPalette,
  mergeSessionsIntoBrief,
} from './chartOptions';
import './focusStation.css';
import { GrowthPosterModal } from './GrowthPosterModal';
import type {
  FocusSessionRecord,
  FocusThemeMode,
  GrowthAtlasPanelProps,
  WeeklyBriefData,
  WeeklyBriefResult,
} from './types';

type BriefViewMode = 'preview' | 'markdown';

const EMPTY_SESSIONS: FocusSessionRecord[] = [];

function isJsdomEnvironment(): boolean {
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
}

function detectDocumentTheme(): FocusThemeMode {
  if (typeof document === 'undefined') return 'dark';
  const root = document.documentElement;
  const dataTheme = root.getAttribute('data-theme');
  if (dataTheme === 'light' || root.classList.contains('light')) {
    return 'light';
  }
  return 'dark';
}

function readSurfaceColor(el: HTMLElement | null, fallback: string): string {
  if (!el || typeof window === 'undefined') return fallback;
  const computed = window.getComputedStyle(el).getPropertyValue('--bg-surface').trim();
  return computed || fallback;
}

function countPrimaryGoals(brief: WeeklyBriefData): number {
  const explicitGoals = brief.sankey.nodes.filter(
    (node) => node.depth === 0 || node.category === 'goal',
  );
  if (explicitGoals.length > 0) return explicitGoals.length;
  const targets = new Set(brief.sankey.links.map((link) => link.target));
  const sources = new Set(
    brief.sankey.links
      .map((link) => link.source)
      .filter((source) => !targets.has(source)),
  );
  return sources.size || brief.sankey.nodes.length;
}

export function GrowthAtlasPanel({
  goalId,
  theme,
  recentSessions = EMPTY_SESSIONS,
  onStartFocusRequest,
}: GrowthAtlasPanelProps) {
  const prefersReducedMotion = useReducedMotion();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const sankeyContainerRef = useRef<HTMLDivElement | null>(null);
  const heatmapContainerRef = useRef<HTMLDivElement | null>(null);
  const sankeyChartRef = useRef<echarts.ECharts | null>(null);
  const heatmapChartRef = useRef<echarts.ECharts | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const [domTheme, setDomTheme] = useState<FocusThemeMode>(() => detectDocumentTheme());
  const resolvedTheme: FocusThemeMode = theme ?? domTheme;

  const [briefResult, setBriefResult] = useState<WeeklyBriefResult | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<BriefViewMode>('preview');
  const [copied, setCopied] = useState<boolean>(false);
  const [posterOpen, setPosterOpen] = useState<boolean>(false);

  // Sync with host theme changes when theme prop is omitted
  useEffect(() => {
    if (theme || typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
      return undefined;
    }
    const sync = () => setDomTheme(detectDocumentTheme());
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    });
    return () => observer.disconnect();
  }, [theme]);

  const loadWeeklyBrief = useCallback(
    async (isManualRefresh: boolean) => {
      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setLoadError(null);

      try {
        const result = await fetchWeeklyBrief(goalId);
        setBriefResult(result);
      } catch {
        setLoadError('周报暂未加载完成，请稍后重试。');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [goalId],
  );

  // Initial load + live auto-refresh on goalroute:data-mutated
  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);

    const runFetch = () => {
      fetchWeeklyBrief(goalId)
        .then((result) => {
          if (!active) return;
          setBriefResult(result);
          setLoadError(null);
        })
        .catch(() => {
          if (!active) return;
          setLoadError('周报暂未加载完成，请稍后重试。');
        })
        .finally(() => {
          if (!active) return;
          setLoading(false);
          setRefreshing(false);
        });
    };

    runFetch();

    const handleMutated = () => {
      if (!active) return;
      runFetch();
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('goalroute:data-mutated', handleMutated);
    }

    return () => {
      active = false;
      if (typeof window !== 'undefined') {
        window.removeEventListener('goalroute:data-mutated', handleMutated);
      }
    };
  }, [goalId]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  // Only merge local-only sessions when API is live (API sessions are already refreshed via event)
  const sessionsToMerge = useMemo(() => {
    if (!briefResult || recentSessions.length === 0) return EMPTY_SESSIONS;
    if (briefResult.source === 'api') {
      return recentSessions.filter((item) => item.persistedVia === 'local');
    }
    return recentSessions;
  }, [briefResult, recentSessions]);

  const mergedBrief = useMemo<WeeklyBriefData | null>(() => {
    if (!briefResult) return null;
    return mergeSessionsIntoBrief(briefResult.data, sessionsToMerge);
  }, [briefResult, sessionsToMerge]);

  const addedSessionMinutes = useMemo(() => {
    if (recentSessions.length === 0) return 0;
    const seen = new Set<string>();
    let total = 0;
    for (const session of recentSessions) {
      if (seen.has(session.id)) continue;
      seen.add(session.id);
      total += Math.max(1, Math.round(session.actualMinutes));
    }
    return total;
  }, [recentSessions]);

  const palette = useMemo(() => getFocusChartPalette(resolvedTheme), [resolvedTheme]);

  const hasSankeyData = Boolean(
    mergedBrief && mergedBrief.sankey.nodes.length > 0 && mergedBrief.sankey.links.length > 0,
  );
  const hasHeatmapData = Boolean(
    mergedBrief && mergedBrief.heatmap.some((item) => item.minutes > 0),
  );
  const isCompletelyEmpty = Boolean(
    mergedBrief &&
      mergedBrief.totalFocusMinutes === 0 &&
      mergedBrief.completedSessions === 0 &&
      mergedBrief.completedTasks === 0 &&
      !hasSankeyData,
  );

  const heatmapStats = useMemo(
    () => (mergedBrief && hasHeatmapData ? computeHeatmapStats(mergedBrief.heatmap) : null),
    [hasHeatmapData, mergedBrief],
  );

  const primaryGoalCount = useMemo(
    () => (mergedBrief && hasSankeyData ? countPrimaryGoals(mergedBrief) : 0),
    [hasSankeyData, mergedBrief],
  );

  const posterGoalProgress = useMemo(
    () => (mergedBrief ? deriveGoalProgressFromSankey(mergedBrief.sankey) : []),
    [mergedBrief],
  );

  const averageSessionMinutes = useMemo(() => {
    if (!mergedBrief || mergedBrief.completedSessions <= 0) return 0;
    return Math.round(mergedBrief.totalFocusMinutes / mergedBrief.completedSessions);
  }, [mergedBrief]);

  // Mount & dispose Sankey chart
  useEffect(() => {
    if (!hasSankeyData || typeof window === 'undefined' || isJsdomEnvironment()) {
      sankeyChartRef.current?.dispose();
      sankeyChartRef.current = null;
      return undefined;
    }

    const sankeyEl = sankeyContainerRef.current;
    if (!sankeyEl) return undefined;

    if (!sankeyChartRef.current) {
      sankeyChartRef.current = echarts.init(sankeyEl);
    }

    const handleResize = () => {
      sankeyChartRef.current?.resize();
    };

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(handleResize);
      resizeObserver.observe(sankeyEl);
    }
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      resizeObserver?.disconnect();
      sankeyChartRef.current?.dispose();
      sankeyChartRef.current = null;
    };
  }, [hasSankeyData]);

  // Mount & dispose Heatmap chart
  useEffect(() => {
    if (!hasHeatmapData || typeof window === 'undefined' || isJsdomEnvironment()) {
      heatmapChartRef.current?.dispose();
      heatmapChartRef.current = null;
      return undefined;
    }

    const heatmapEl = heatmapContainerRef.current;
    if (!heatmapEl) return undefined;

    if (!heatmapChartRef.current) {
      heatmapChartRef.current = echarts.init(heatmapEl);
    }

    const handleResize = () => {
      heatmapChartRef.current?.resize();
    };

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(handleResize);
      resizeObserver.observe(heatmapEl);
    }
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      resizeObserver?.disconnect();
      heatmapChartRef.current?.dispose();
      heatmapChartRef.current = null;
    };
  }, [hasHeatmapData]);

  // Update chart options reactively on data or theme switches
  useEffect(() => {
    if (!mergedBrief || typeof window === 'undefined' || isJsdomEnvironment()) {
      return;
    }

    const surfaceColor = readSurfaceColor(panelRef.current, palette.surfaceBg);

    if (hasSankeyData && sankeyContainerRef.current) {
      if (!sankeyChartRef.current) {
        sankeyChartRef.current = echarts.init(sankeyContainerRef.current);
      }
      sankeyChartRef.current.setOption(
        buildFocusSankeyOption(mergedBrief.sankey, resolvedTheme),
        { notMerge: true },
      );
    }

    if (hasHeatmapData && heatmapContainerRef.current) {
      if (!heatmapChartRef.current) {
        heatmapChartRef.current = echarts.init(heatmapContainerRef.current);
      }
      heatmapChartRef.current.setOption(
        buildFocusHeatmapOption(mergedBrief.heatmap, resolvedTheme, undefined, surfaceColor),
        { notMerge: true },
      );
    }
  }, [hasHeatmapData, hasSankeyData, mergedBrief, palette.surfaceBg, resolvedTheme]);

  const handleCopyMarkdown = useCallback(async () => {
    if (!mergedBrief) return;
    const success = await copyTextSafely(mergedBrief.markdown);
    if (!success) return;

    setCopied(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false);
      copyTimerRef.current = null;
    }, 2000);
  }, [mergedBrief]);

  const formattedUpdatedTime = useMemo(() => {
    if (!mergedBrief) return '';
    const parsed = dayjs(mergedBrief.generatedAt);
    return parsed.isValid() ? parsed.format('MM 月 DD 日 HH:mm') : mergedBrief.generatedAt;
  }, [mergedBrief]);

  if (loading && !mergedBrief) {
    return (
      <section
        ref={panelRef}
        aria-label="个人成长年鉴与周报"
        aria-busy="true"
        data-theme={resolvedTheme}
        className={cn('fs-root space-y-5', resolvedTheme)}
      >
        <div className="flex items-center justify-between">
          <div className="h-6 w-48 animate-pulse rounded-[8px] bg-[var(--bg-elevated)]" />
          <div className="h-9 w-36 animate-pulse rounded-[8px] bg-[var(--bg-elevated)]" />
        </div>
        <div className="fs-card grid grid-cols-2 gap-4 p-6 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="space-y-2.5">
              <div className="h-4 w-24 animate-pulse rounded bg-[var(--bg-elevated)]" />
              <div className="h-8 w-28 animate-pulse rounded bg-[var(--bg-elevated)]" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="fs-card h-[340px] animate-pulse lg:col-span-7" />
          <div className="fs-card h-[340px] animate-pulse lg:col-span-5" />
        </div>
      </section>
    );
  }

  if (!mergedBrief) {
    return (
      <section
        ref={panelRef}
        aria-label="个人成长年鉴与周报"
        data-theme={resolvedTheme}
        className={cn(
          'fs-root fs-card flex flex-col items-center justify-center gap-3 px-6 py-12 text-center',
          resolvedTheme,
        )}
      >
        <p className="text-[14.5px] leading-[1.65] text-[var(--gr-ink-2)]">
          {loadError ?? '暂无可展示的成长周报数据。'}
        </p>
        <button
          type="button"
          onClick={() => void loadWeeklyBrief(false)}
          className="fs-btn-secondary inline-flex h-10 cursor-pointer items-center gap-1.5 px-4 text-[13.5px] font-medium"
        >
          <RefreshCw className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          <span>重新加载</span>
        </button>
      </section>
    );
  }

  return (
    <section
      ref={panelRef}
      aria-label="个人成长年鉴与周报"
      data-theme={resolvedTheme}
      data-theme-mode={resolvedTheme}
      className={cn('fs-root space-y-5', resolvedTheme)}
    >
      {/* 顶部标题、周期与操作条（含「生成成长战报海报」入口） */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="text-[20px] font-semibold tracking-tight text-[var(--gr-ink-1)]">
              个人成长年鉴与周报
            </h2>
            <span className="text-[13.5px] text-[var(--gr-ink-3)] tabular-nums">
              {mergedBrief.weekLabel}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13.5px]">
            {briefResult?.source === 'empty' && briefResult.notice ? (
              <span className="text-[var(--gr-ink-3)]" data-testid="atlas-empty-notice">
                {briefResult.notice}
              </span>
            ) : null}
            {addedSessionMinutes > 0 ? (
              <span
                className="inline-flex items-center gap-1.5 font-medium text-[var(--gr-emerald)]"
                data-testid="atlas-live-sync-note"
              >
                <span
                  className="h-2 w-2 rounded-full bg-[var(--gr-emerald)]"
                  aria-hidden="true"
                />
                已同步本次专注新增 {addedSessionMinutes} 分钟
              </span>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setPosterOpen(true)}
            data-testid="open-growth-poster-btn"
            className="fs-btn-accent inline-flex h-10 cursor-pointer items-center gap-1.5 px-4 text-[13.5px] font-medium"
          >
            <Award className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            <span>生成成长战报海报</span>
          </button>

          <button
            type="button"
            onClick={() => void loadWeeklyBrief(true)}
            disabled={refreshing}
            className="fs-btn-secondary inline-flex h-10 cursor-pointer items-center gap-1.5 px-3.5 text-[13.5px] font-medium"
          >
            <RefreshCw
              className={cn('h-4 w-4 shrink-0', refreshing && 'animate-spin')}
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <span>{refreshing ? '同步中…' : '刷新周报'}</span>
          </button>
        </div>
      </div>

      {/* 顶部单行 4 列 Bento 指标条（13px 标签 → 30px 主值 → 13.5px 辅助说明） */}
      <div
        className="fs-card grid grid-cols-2 divide-y divide-[var(--gr-border)] lg:grid-cols-4 lg:divide-x lg:divide-y-0"
        data-testid="atlas-kpi-strip"
      >
        <div className="p-6">
          <div className="flex items-center justify-between text-[13px] font-medium text-[var(--gr-ink-3)]">
            <span>本周期累计专注</span>
            <Clock className="h-4 w-4 shrink-0 text-[var(--gr-ink-3)]" strokeWidth={1.5} />
          </div>
          <p
            className="mt-2.5 text-[30px] leading-tight font-semibold tracking-tight text-[var(--gr-ink-1)] tabular-nums"
            data-testid="atlas-total-minutes"
          >
            {mergedBrief.totalFocusMinutes}
            <span className="ml-1.5 text-[14px] font-normal text-[var(--gr-ink-3)]">分钟</span>
          </p>
          <p className="mt-1.5 text-[13.5px] text-[var(--gr-ink-2)]">
            {mergedBrief.totalFocusMinutes > 0
              ? `折合 ${formatFocusDuration(mergedBrief.totalFocusMinutes)}`
              : '开启第一轮专注后自动统计'}
          </p>
        </div>

        <div className="border-l border-[var(--gr-border)] p-6 lg:border-l-0">
          <div className="flex items-center justify-between text-[13px] font-medium text-[var(--gr-ink-3)]">
            <span>完成专注段</span>
            <Layers className="h-4 w-4 shrink-0 text-[var(--gr-ink-3)]" strokeWidth={1.5} />
          </div>
          <p
            className="mt-2.5 text-[30px] leading-tight font-semibold tracking-tight text-[var(--gr-ink-1)] tabular-nums"
            data-testid="atlas-completed-sessions"
          >
            {mergedBrief.completedSessions}
            <span className="ml-1.5 text-[14px] font-normal text-[var(--gr-ink-3)]">次</span>
          </p>
          <p className="mt-1.5 text-[13.5px] text-[var(--gr-ink-2)] tabular-nums">
            {mergedBrief.completedSessions > 0
              ? `平均单次 ${averageSessionMinutes} 分钟`
              : '计划总时长 ' + mergedBrief.totalPlannedMinutes + ' 分钟'}
          </p>
        </div>

        <div className="p-6">
          <div className="flex items-center justify-between text-[13px] font-medium text-[var(--gr-ink-3)]">
            <span>推进完成任务</span>
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--gr-ink-3)]" strokeWidth={1.5} />
          </div>
          <p
            className="mt-2.5 text-[30px] leading-tight font-semibold tracking-tight text-[var(--gr-ink-1)] tabular-nums"
            data-testid="atlas-completed-tasks"
          >
            {mergedBrief.completedTasks}
            <span className="ml-1.5 text-[14px] font-normal text-[var(--gr-ink-3)]">项</span>
          </p>
          <p className="mt-1.5 text-[13.5px] text-[var(--gr-ink-2)] tabular-nums">
            乐观纠偏系数 {mergedBrief.optimismRatio.toFixed(2)}×
          </p>
        </div>

        <div className="border-l border-[var(--gr-border)] p-6 lg:border-l-0">
          <div className="flex items-center justify-between text-[13px] font-medium text-[var(--gr-ink-3)]">
            <span>连续专注记录</span>
            <Flame className="h-4 w-4 shrink-0 text-[var(--gr-ink-3)]" strokeWidth={1.5} />
          </div>
          <p
            className="mt-2.5 text-[30px] leading-tight font-semibold tracking-tight text-[var(--gr-ink-1)] tabular-nums"
            data-testid="atlas-streak-days"
          >
            {mergedBrief.streakDays}
            <span className="ml-1.5 text-[14px] font-normal text-[var(--gr-ink-3)]">天</span>
          </p>
          <p className="mt-1.5 truncate text-[13.5px] text-[var(--gr-ink-2)]">
            黄金时段 {mergedBrief.topFocusWindow}
          </p>
        </div>
      </div>

      {/* 诚实温暖空态引导条（当尚未有任何真实记录时呈现） */}
      {isCompletelyEmpty ? (
        <div
          data-testid="atlas-empty-guide"
          className="fs-card flex flex-col items-start justify-between gap-4 p-6 sm:flex-row sm:items-center"
        >
          <div className="space-y-1">
            <h3 className="text-[17px] font-semibold text-[var(--gr-ink-1)]">
              还没有本周期的专注记录
            </h3>
            <p className="text-[14.5px] leading-[1.65] text-[var(--gr-ink-2)]">
              先从心流专注舱开启第一轮 5 分钟起步，入账后这里会立刻绘制真实的多目标投入流向与专注热力图。
            </p>
          </div>
          {onStartFocusRequest ? (
            <button
              type="button"
              onClick={onStartFocusRequest}
              className="fs-btn-primary inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 px-4 text-[14px] font-medium"
            >
              <Play className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              <span>开启第一轮专注</span>
            </button>
          ) : null}
        </div>
      ) : null}

      {/* 中部双图：左 7 列多目标投入流向桑基图 + 右 5 列近 12 周专注热力矩阵 */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <article className="fs-card flex flex-col justify-between p-6 lg:col-span-7">
          <header className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h3 className="text-[17px] font-semibold text-[var(--gr-ink-1)]">多目标投入流向</h3>
              <span className="text-[13px] text-[var(--gr-ink-3)]">
                目标 → 阶段 → 已完成 / 待推进
              </span>
            </div>
            <span className="text-[13.5px] font-medium text-[var(--gr-ink-2)] tabular-nums">
              {primaryGoalCount} 项主线目标
            </span>
          </header>

          {hasSankeyData ? (
            <div
              ref={sankeyContainerRef}
              className="h-[276px] w-full"
              role="img"
              aria-label="多目标投入流向桑基图"
              data-testid="growth-atlas-sankey-chart"
              data-chart-theme={resolvedTheme}
              data-sankey-nodes={mergedBrief.sankey.nodes.length}
              data-sankey-links={mergedBrief.sankey.links.length}
            />
          ) : (
            <div
              data-testid="growth-atlas-sankey-empty"
              className="flex h-[240px] flex-col items-center justify-center rounded-[10px] border border-dashed border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-6 text-center"
            >
              <p className="text-[14.5px] font-medium text-[var(--gr-ink-1)]">
                暂无目标投入流向数据
              </p>
              <p className="mt-1.5 text-[13.5px] leading-[1.6] text-[var(--gr-ink-3)]">
                创建目标并完成首轮专注入账后，各目标与阶段的真实时间流向将自动呈现。
              </p>
            </div>
          )}

          <footer className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--gr-border)] pt-3 text-[13px] text-[var(--gr-ink-3)]">
            <div className="flex items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: palette.sankeyOutcomeDone }}
                  aria-hidden="true"
                />
                <span>已完成</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: palette.sankeyOutcomeInProgress }}
                  aria-hidden="true"
                />
                <span>进行中</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: palette.sankeyOutcomePending }}
                  aria-hidden="true"
                />
                <span>待推进</span>
              </span>
            </div>
            <span>悬停流带可查看各阶段投入分钟</span>
          </footer>
        </article>

        <article className="fs-card flex flex-col justify-between p-6 lg:col-span-5">
          <header className="mb-3 space-y-1">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-[17px] font-semibold text-[var(--gr-ink-1)]">专注节奏热力</h3>
              <span className="text-[13.5px] font-medium text-[var(--gr-ink-2)] tabular-nums">
                {heatmapStats
                  ? `${heatmapStats.activeDays} 天活跃 · ${heatmapStats.totalMinutes} 分钟`
                  : '0 天活跃'}
              </span>
            </div>
            <p className="text-[13px] text-[var(--gr-ink-3)]">
              连续专注 {mergedBrief.streakDays} 天 · 黄金时段 {mergedBrief.topFocusWindow}
            </p>
          </header>

          {hasHeatmapData ? (
            <div
              ref={heatmapContainerRef}
              className="h-[236px] w-full"
              role="img"
              aria-label="近 12 周专注热力矩阵"
              data-testid="growth-atlas-heatmap-chart"
              data-chart-theme={resolvedTheme}
              data-heatmap-days={mergedBrief.heatmap.length}
            />
          ) : (
            <div
              data-testid="growth-atlas-heatmap-empty"
              className="flex h-[224px] flex-col items-center justify-center rounded-[10px] border border-dashed border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-6 text-center"
            >
              <p className="text-[14.5px] font-medium text-[var(--gr-ink-1)]">
                暂无每日专注热力记录
              </p>
              <p className="mt-1.5 text-[13.5px] leading-[1.6] text-[var(--gr-ink-3)]">
                每天哪怕完成 1 次 5 分钟专注，都会点亮当日热力方格。
              </p>
            </div>
          )}

          <footer className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--gr-border)] pt-3 text-[13px] text-[var(--gr-ink-3)]">
            <span className="tabular-nums">
              {heatmapStats
                ? `${heatmapStats.startDate.slice(5)} 至 ${heatmapStats.endDate.slice(5)}`
                : '近 12 周节奏'}
            </span>
            <div className="flex items-center gap-1.5" aria-label="专注强度色阶图例">
              <span>少</span>
              <div className="flex items-center gap-1">
                {palette.heatmapColors.map((color, idx) => (
                  <span
                    key={idx}
                    className="h-3 w-3 rounded-[3px]"
                    style={{ backgroundColor: color }}
                    aria-hidden="true"
                  />
                ))}
              </div>
              <span>多</span>
            </div>
          </footer>
        </article>
      </div>

      {/* 底部个人执行周报馆：刊物级排版 + Markdown 源码 + 一键安全复制（零 clipboard-read） */}
      <article className="fs-card p-6" data-testid="atlas-weekly-brief-card">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--gr-border)] pb-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <FileText
              className="h-4 w-4 shrink-0 text-[var(--gr-ink-2)]"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <h3 className="text-[18px] font-semibold text-[var(--gr-ink-1)]">个人执行周报</h3>
            {formattedUpdatedTime ? (
              <span className="text-[13px] text-[var(--gr-ink-3)] tabular-nums">
                更新于 {formattedUpdatedTime}
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* 排版预览 / Markdown 源码轻切换 */}
            <div
              role="tablist"
              aria-label="周报展示形式"
              className="inline-flex h-10 items-center rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-1"
            >
              {(
                [
                  { id: 'preview', label: '排版预览', icon: BookOpen },
                  { id: 'markdown', label: 'Markdown 源码', icon: Code2 },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = viewMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setViewMode(tab.id)}
                    className={cn(
                      'relative inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] px-3 text-[13.5px] font-medium transition-colors',
                      active
                        ? 'text-[var(--gr-ink-1)]'
                        : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]',
                    )}
                  >
                    {active ? (
                      <motion.span
                        layoutId="fs-atlas-brief-mode"
                        transition={
                          prefersReducedMotion
                            ? { duration: 0 }
                            : { type: 'spring', bounce: 0.16, duration: 0.34 }
                        }
                        className="absolute inset-0 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)]"
                        aria-hidden="true"
                      />
                    ) : null}
                    <Icon className="relative z-10 h-4 w-4 shrink-0" strokeWidth={1.5} />
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setPosterOpen(true)}
              className="fs-btn-secondary inline-flex h-10 cursor-pointer items-center gap-1.5 px-3.5 text-[13.5px] font-medium"
            >
              <Award className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              <span>导出战报海报</span>
            </button>

            {/* 主 CTA：一键安全复制 Markdown 周报 */}
            <button
              type="button"
              onClick={() => void handleCopyMarkdown()}
              data-testid="copy-weekly-brief-btn"
              className="fs-btn-primary inline-flex h-10 cursor-pointer items-center gap-1.5 px-4 text-[13.5px] font-medium"
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>已复制，可直接粘贴到 Notion / 微信</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                  <span>一键复制 Markdown 周报</span>
                </>
              )}
            </button>
          </div>
        </header>

        {viewMode === 'preview' ? (
          <div className="pt-5">
            <div className="space-y-2 pb-5">
              <h4 className="text-[18px] font-semibold tracking-tight text-[var(--gr-ink-1)]">
                执行复盘 · {mergedBrief.weekLabel}
              </h4>
              <p className="max-w-3xl text-[14.5px] leading-[1.65] text-[var(--gr-ink-2)]">
                {mergedBrief.totalFocusMinutes > 0
                  ? `本周期累计专注 ${formatFocusDuration(mergedBrief.totalFocusMinutes)}，完成 ${mergedBrief.completedSessions} 次专注段与 ${mergedBrief.completedTasks} 项关键任务，连续保持 ${mergedBrief.streakDays} 天节奏，乐观纠偏系数 ${mergedBrief.optimismRatio.toFixed(2)}×，黄金专注时段为 ${mergedBrief.topFocusWindow}。`
                  : '当前周期尚无已入账的专注记录。完成第一轮专注并入账后，系统会自动提炼本周亮点、节奏提醒与下周推进重点。'}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-6 border-t border-[var(--gr-border)] pt-5 md:grid-cols-2">
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-[14.5px] font-semibold text-[var(--gr-ink-1)]">
                  <CheckCircle2
                    className="h-4 w-4 shrink-0 text-[var(--gr-emerald)]"
                    strokeWidth={1.5}
                  />
                  <span>本周完成亮点</span>
                </div>
                {mergedBrief.highlights.length > 0 ? (
                  <ul className="space-y-2.5">
                    {mergedBrief.highlights.map((item, idx) => (
                      <li
                        key={`highlight-${idx}`}
                        className="flex items-start gap-2.5 text-[14.5px] leading-[1.65] text-[var(--gr-ink-2)]"
                      >
                        <span
                          className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--gr-emerald)]"
                          aria-hidden="true"
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[14px] leading-[1.65] text-[var(--gr-ink-3)]">
                    完成首个任务或一轮专注后，亮点会自动汇总在此。
                  </p>
                )}
              </div>

              <div className="space-y-3">
                <div className="flex items-center gap-2 text-[14.5px] font-semibold text-[var(--gr-ink-1)]">
                  <ArrowRight
                    className="h-4 w-4 shrink-0 text-[var(--gr-accent-text)]"
                    strokeWidth={1.5}
                  />
                  <span>下周推进重点</span>
                </div>
                {mergedBrief.nextWeekFocus.length > 0 ? (
                  <ul className="space-y-2.5">
                    {mergedBrief.nextWeekFocus.map((item, idx) => (
                      <li
                        key={`next-${idx}`}
                        className="flex items-start gap-2.5 text-[14.5px] leading-[1.65] text-[var(--gr-ink-2)]"
                      >
                        <span
                          className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--gr-accent)]"
                          aria-hidden="true"
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[14px] leading-[1.65] text-[var(--gr-ink-3)]">
                    建议挑选 1 项最重要任务，用 5 分钟零阻力起步打开本周节奏。
                  </p>
                )}
              </div>
            </div>

            {mergedBrief.risks.length > 0 ? (
              <div className="mt-5 space-y-2.5 border-t border-[var(--gr-border)] pt-5">
                <div className="flex items-center gap-2 text-[14.5px] font-semibold text-[var(--gr-ink-1)]">
                  <AlertTriangle
                    className="h-4 w-4 shrink-0 text-[var(--gr-amber)]"
                    strokeWidth={1.5}
                  />
                  <span>节奏提醒</span>
                </div>
                <ul className="space-y-2">
                  {mergedBrief.risks.map((item, idx) => (
                    <li
                      key={`risk-${idx}`}
                      className="flex items-start gap-2.5 text-[14px] leading-[1.65] text-[var(--gr-ink-2)]"
                    >
                      <span
                        className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--gr-amber)]"
                        aria-hidden="true"
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="pt-4">
            <pre
              data-testid="weekly-brief-markdown-source"
              className="fs-scroll max-h-[360px] overflow-auto rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-4 font-mono text-[13.5px] leading-[1.65] whitespace-pre-wrap break-words text-[var(--gr-ink-2)]"
            >
              {mergedBrief.markdown}
            </pre>
          </div>
        )}
      </article>

      {/* 小红书/朋友圈级 1080×1440 高清成长战报海报生成器 */}
      <GrowthPosterModal
        open={posterOpen}
        onClose={() => setPosterOpen(false)}
        brief={mergedBrief}
        initialTheme={resolvedTheme}
        goalProgress={posterGoalProgress}
      />
    </section>
  );
}
