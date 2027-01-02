import dayjs from 'dayjs';
import * as echarts from 'echarts';
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Code2,
  Copy,
  FileText,
  Flame,
  Layers,
  RefreshCw,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../../lib/utils';
import { fetchWeeklyBrief } from './api';
import './focusStation.css';
import {
  buildFocusHeatmapOption,
  buildFocusSankeyOption,
  computeHeatmapStats,
  formatFocusDuration,
  getFocusChartPalette,
  mergeSessionsIntoBrief,
} from './chartOptions';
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
  const computed = window.getComputedStyle(el).getPropertyValue('--fs-surface').trim();
  return computed || fallback;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function'
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }

  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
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

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);

    fetchWeeklyBrief(goalId)
      .then((result) => {
        if (!active) return;
        setBriefResult(result);
      })
      .catch(() => {
        if (!active) return;
        setLoadError('周报暂未加载完成，请稍后重试。');
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [goalId]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const mergedBrief = useMemo<WeeklyBriefData | null>(() => {
    if (!briefResult) return null;
    return mergeSessionsIntoBrief(briefResult.data, recentSessions);
  }, [briefResult, recentSessions]);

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

  const heatmapStats = useMemo(
    () => (mergedBrief ? computeHeatmapStats(mergedBrief.heatmap) : null),
    [mergedBrief],
  );

  const primaryGoalCount = useMemo(
    () => (mergedBrief ? countPrimaryGoals(mergedBrief) : 0),
    [mergedBrief],
  );

  const averageSessionMinutes = useMemo(() => {
    if (!mergedBrief || mergedBrief.completedSessions <= 0) return 0;
    return Math.round(mergedBrief.totalFocusMinutes / mergedBrief.completedSessions);
  }, [mergedBrief]);

  const hasBrief = mergedBrief !== null;

  // Mount & dispose ECharts instances with ResizeObserver + window resize
  useEffect(() => {
    if (!hasBrief || typeof window === 'undefined' || isJsdomEnvironment()) {
      return undefined;
    }

    const sankeyEl = sankeyContainerRef.current;
    const heatmapEl = heatmapContainerRef.current;

    if (sankeyEl && !sankeyChartRef.current) {
      sankeyChartRef.current = echarts.init(sankeyEl);
    }
    if (heatmapEl && !heatmapChartRef.current) {
      heatmapChartRef.current = echarts.init(heatmapEl);
    }

    const handleResize = () => {
      sankeyChartRef.current?.resize();
      heatmapChartRef.current?.resize();
    };

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(handleResize);
      if (sankeyEl) resizeObserver.observe(sankeyEl);
      if (heatmapEl) resizeObserver.observe(heatmapEl);
    }
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      resizeObserver?.disconnect();
      sankeyChartRef.current?.dispose();
      sankeyChartRef.current = null;
      heatmapChartRef.current?.dispose();
      heatmapChartRef.current = null;
    };
  }, [hasBrief]);

  // Update chart options reactively on data or theme switches
  useEffect(() => {
    if (!mergedBrief || typeof window === 'undefined' || isJsdomEnvironment()) {
      return;
    }

    const sankeyEl = sankeyContainerRef.current;
    const heatmapEl = heatmapContainerRef.current;

    if (sankeyEl && !sankeyChartRef.current) {
      sankeyChartRef.current = echarts.init(sankeyEl);
    }
    if (heatmapEl && !heatmapChartRef.current) {
      heatmapChartRef.current = echarts.init(heatmapEl);
    }

    const surfaceColor = readSurfaceColor(panelRef.current, palette.surfaceBg);

    if (sankeyChartRef.current) {
      const sankeyOption = buildFocusSankeyOption(mergedBrief.sankey, resolvedTheme);
      sankeyChartRef.current.setOption(sankeyOption, { notMerge: true });
    }

    if (heatmapChartRef.current) {
      const heatmapOption = buildFocusHeatmapOption(
        mergedBrief.heatmap,
        resolvedTheme,
        undefined,
        surfaceColor,
      );
      heatmapChartRef.current.setOption(heatmapOption, { notMerge: true });
    }
  }, [mergedBrief, palette.surfaceBg, resolvedTheme]);

  const handleCopyMarkdown = useCallback(async () => {
    if (!mergedBrief) return;
    const success = await copyTextToClipboard(mergedBrief.markdown);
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
    return parsed.isValid() ? parsed.format('MM月DD日 HH:mm') : mergedBrief.generatedAt;
  }, [mergedBrief]);

  if (loading && !mergedBrief) {
    return (
      <section
        ref={panelRef}
        aria-label="个人成长年鉴与周报"
        aria-busy="true"
        data-fs-theme={resolvedTheme}
        className="fs-root space-y-4"
      >
        <div className="flex items-center justify-between">
          <div className="h-5 w-44 animate-pulse rounded-md bg-[var(--fs-surface-subtle)]" />
          <div className="h-8 w-24 animate-pulse rounded-lg bg-[var(--fs-surface-subtle)]" />
        </div>
        <div className="fs-card grid grid-cols-2 gap-4 rounded-2xl p-5 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="space-y-2">
              <div className="h-3 w-20 animate-pulse rounded bg-[var(--fs-surface-subtle)]" />
              <div className="h-7 w-28 animate-pulse rounded bg-[var(--fs-surface-subtle)]" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="fs-card h-[340px] animate-pulse rounded-2xl lg:col-span-7" />
          <div className="fs-card h-[340px] animate-pulse rounded-2xl lg:col-span-5" />
        </div>
      </section>
    );
  }

  if (!mergedBrief) {
    return (
      <section
        ref={panelRef}
        aria-label="个人成长年鉴与周报"
        data-fs-theme={resolvedTheme}
        className="fs-root fs-card flex flex-col items-center justify-center gap-3 rounded-2xl px-6 py-12 text-center"
      >
        <p className="text-sm text-[var(--fs-text-secondary)]">
          {loadError ?? '暂无可展示的成长周报数据。'}
        </p>
        <button
          type="button"
          onClick={() => void loadWeeklyBrief(false)}
          className="fs-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium"
        >
          <RefreshCw className="h-4 w-4" />
          <span>重新加载</span>
        </button>
      </section>
    );
  }

  const demoNoticeText =
    briefResult?.source === 'demo'
      ? briefResult.notice?.trim() || '离线示例数据 · 连接后端后自动同步真实周报'
      : null;

  return (
    <section
      ref={panelRef}
      aria-label="个人成长年鉴与周报"
      data-fs-theme={resolvedTheme}
      data-theme-mode={resolvedTheme}
      className="fs-root space-y-4"
    >
      {/* 顶部标题与克制状态行 */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="text-[18px] font-semibold tracking-tight text-[var(--fs-text)]">
              个人成长年鉴与周报
            </h2>
            <span className="text-xs text-[var(--fs-text-muted)] tabular-nums">
              {mergedBrief.weekLabel}
            </span>
          </div>
          {(demoNoticeText || addedSessionMinutes > 0) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              {demoNoticeText && (
                <span className="text-[var(--fs-text-muted)]" data-testid="atlas-demo-notice">
                  {demoNoticeText}
                </span>
              )}
              {addedSessionMinutes > 0 && (
                <span
                  className="inline-flex items-center gap-1.5 text-[var(--fs-sage)]"
                  data-testid="atlas-live-sync-note"
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-[var(--fs-sage)]"
                    aria-hidden="true"
                  />
                  已同步本次专注新增 {addedSessionMinutes} 分钟
                </span>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => void loadWeeklyBrief(true)}
          disabled={refreshing}
          className="fs-btn-secondary inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-medium"
        >
          <RefreshCw className={cn('h-4 w-4 shrink-0', refreshing && 'animate-spin')} />
          <span>{refreshing ? '同步中…' : '刷新周报'}</span>
        </button>
      </div>

      {/* 顶部单行 4 列平铺轻指标条（零厚重套娃 KPI 盒） */}
      <div
        className="fs-card grid grid-cols-2 divide-y divide-[var(--fs-border)] rounded-2xl lg:grid-cols-4 lg:divide-x lg:divide-y-0"
        data-testid="atlas-kpi-strip"
      >
        <div className="px-5 py-4">
          <div className="flex items-center justify-between text-xs text-[var(--fs-text-muted)]">
            <span>本周累计专注</span>
            <Clock className="h-4 w-4 shrink-0 text-[var(--fs-text-muted)]" />
          </div>
          <p
            className="mt-2 text-2xl font-semibold tracking-tight text-[var(--fs-text)] tabular-nums"
            data-testid="atlas-total-minutes"
          >
            {mergedBrief.totalFocusMinutes}
            <span className="ml-1 text-xs font-normal text-[var(--fs-text-muted)]">分钟</span>
          </p>
          <p className="mt-1 text-xs text-[var(--fs-text-secondary)]">
            折合 {formatFocusDuration(mergedBrief.totalFocusMinutes)}
          </p>
        </div>

        <div className="border-l border-[var(--fs-border)] px-5 py-4 lg:border-l-0">
          <div className="flex items-center justify-between text-xs text-[var(--fs-text-muted)]">
            <span>完成专注段</span>
            <Layers className="h-4 w-4 shrink-0 text-[var(--fs-text-muted)]" />
          </div>
          <p
            className="mt-2 text-2xl font-semibold tracking-tight text-[var(--fs-text)] tabular-nums"
            data-testid="atlas-completed-sessions"
          >
            {mergedBrief.completedSessions}
            <span className="ml-1 text-xs font-normal text-[var(--fs-text-muted)]">次</span>
          </p>
          <p className="mt-1 text-xs text-[var(--fs-text-secondary)]">
            平均单次 {averageSessionMinutes} 分钟
          </p>
        </div>

        <div className="px-5 py-4">
          <div className="flex items-center justify-between text-xs text-[var(--fs-text-muted)]">
            <span>推进完成任务</span>
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--fs-text-muted)]" />
          </div>
          <p
            className="mt-2 text-2xl font-semibold tracking-tight text-[var(--fs-text)] tabular-nums"
            data-testid="atlas-completed-tasks"
          >
            {mergedBrief.completedTasks}
            <span className="ml-1 text-xs font-normal text-[var(--fs-text-muted)]">项</span>
          </p>
          <p className="mt-1 text-xs text-[var(--fs-text-secondary)]">已计入本周阶段交付</p>
        </div>

        <div className="border-l border-[var(--fs-border)] px-5 py-4 lg:border-l-0">
          <div className="flex items-center justify-between text-xs text-[var(--fs-text-muted)]">
            <span>连续专注记录</span>
            <Flame className="h-4 w-4 shrink-0 text-[var(--fs-text-muted)]" />
          </div>
          <p
            className="mt-2 text-2xl font-semibold tracking-tight text-[var(--fs-text)] tabular-nums"
            data-testid="atlas-streak-days"
          >
            {mergedBrief.streakDays}
            <span className="ml-1 text-xs font-normal text-[var(--fs-text-muted)]">天</span>
          </p>
          <p className="mt-1 truncate text-xs text-[var(--fs-text-secondary)]">
            黄金时段 {mergedBrief.topFocusWindow}
          </p>
        </div>
      </div>

      {/* 中部双图：左 7 列多目标投入流向桑基图 + 右 5 列近 12 周专注热力矩阵 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <article className="fs-card flex flex-col justify-between rounded-2xl p-5 lg:col-span-7">
          <header className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h3 className="text-sm font-semibold text-[var(--fs-text)]">多目标投入流向</h3>
              <span className="text-xs text-[var(--fs-text-muted)]">
                目标 → 阶段 → 实际产出 / 待推进
              </span>
            </div>
            <span className="text-xs font-medium text-[var(--fs-text-secondary)] tabular-nums">
              {primaryGoalCount} 项主线目标
            </span>
          </header>

          <div
            ref={sankeyContainerRef}
            className="h-[268px] w-full"
            role="img"
            aria-label="多目标投入流向桑基图"
            data-testid="growth-atlas-sankey-chart"
            data-chart-theme={resolvedTheme}
            data-sankey-nodes={mergedBrief.sankey.nodes.length}
            data-sankey-links={mergedBrief.sankey.links.length}
          />

          <footer className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--fs-border)] pt-3 text-xs text-[var(--fs-text-muted)]">
            <div className="flex items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: palette.sankeyOutcomeDone }}
                  aria-hidden="true"
                />
                <span>实际产出</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: palette.sankeyOutcomePending }}
                  aria-hidden="true"
                />
                <span>待推进</span>
              </span>
            </div>
            <span>悬停流带可查看各阶段投入分钟</span>
          </footer>
        </article>

        <article className="fs-card flex flex-col justify-between rounded-2xl p-5 lg:col-span-5">
          <header className="mb-3 space-y-1">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold text-[var(--fs-text)]">近 12 周专注热力</h3>
              <span className="text-xs font-medium text-[var(--fs-text-secondary)] tabular-nums">
                {heatmapStats ? `${heatmapStats.activeDays} 天活跃 · ${heatmapStats.totalMinutes} 分钟` : ''}
              </span>
            </div>
            <p className="text-xs text-[var(--fs-text-muted)]">
              连续专注 {mergedBrief.streakDays} 天 · 黄金时段 {mergedBrief.topFocusWindow}
            </p>
          </header>

          <div
            ref={heatmapContainerRef}
            className="h-[224px] w-full"
            role="img"
            aria-label="近 12 周专注热力矩阵"
            data-testid="growth-atlas-heatmap-chart"
            data-chart-theme={resolvedTheme}
            data-heatmap-days={mergedBrief.heatmap.length}
          />

          <footer className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--fs-border)] pt-3 text-[11px] text-[var(--fs-text-muted)]">
            <span className="tabular-nums">
              {heatmapStats
                ? `${heatmapStats.startDate.slice(5)} 至 ${heatmapStats.endDate.slice(5)}`
                : '近 12 周'}
            </span>
            <div className="flex items-center gap-1.5" aria-label="专注强度色阶图例">
              <span>少</span>
              <div className="flex items-center gap-1">
                {palette.heatmapColors.map((color, idx) => (
                  <span
                    key={idx}
                    className="h-2.5 w-2.5 rounded-[2px]"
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

      {/* 底部个人执行周报馆：杂志 / Notion 清爽排版 + 一键复制 Markdown */}
      <article className="fs-card rounded-2xl p-6" data-testid="atlas-weekly-brief-card">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--fs-border)] pb-4">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 shrink-0 text-[var(--fs-text-muted)]" />
            <h3 className="text-sm font-semibold text-[var(--fs-text)]">个人执行周报</h3>
            {formattedUpdatedTime && (
              <span className="text-xs text-[var(--fs-text-muted)] tabular-nums">
                更新于 {formattedUpdatedTime}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* 排版预览 / Markdown 源码轻切换 */}
            <div
              role="tablist"
              aria-label="周报展示形式"
              className="inline-flex h-9 items-center rounded-xl border border-[var(--fs-border)] bg-[var(--fs-surface-subtle)] p-1"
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
                      'relative inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors',
                      active
                        ? 'text-[var(--fs-text)]'
                        : 'text-[var(--fs-text-muted)] hover:text-[var(--fs-text-secondary)]',
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId="fs-atlas-brief-mode"
                        transition={
                          prefersReducedMotion
                            ? { duration: 0 }
                            : { type: 'spring', bounce: 0.16, duration: 0.34 }
                        }
                        className="absolute inset-0 rounded-lg border border-[var(--fs-border-strong)] bg-[var(--fs-surface)]"
                        aria-hidden="true"
                      />
                    )}
                    <Icon className="relative z-10 h-4 w-4 shrink-0" />
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* 主 CTA：严格使用 --fs-cta-bg / --fs-cta-fg（暗雾白黑字 / 浅炭黑字白） */}
            <button
              type="button"
              onClick={() => void handleCopyMarkdown()}
              data-testid="copy-weekly-brief-btn"
              className="fs-btn-primary inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium"
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4 shrink-0" />
                  <span>已复制，可直接粘贴到 Notion / 微信</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4 shrink-0" />
                  <span>一键复制 Markdown 周报</span>
                </>
              )}
            </button>
          </div>
        </header>

        {viewMode === 'preview' ? (
          <div className="pt-5">
            <div className="space-y-2 pb-5">
              <h4 className="text-[17px] font-semibold tracking-tight text-[var(--fs-text)]">
                执行复盘 · {mergedBrief.weekLabel}
              </h4>
              <p className="max-w-3xl text-sm leading-relaxed text-[var(--fs-text-secondary)]">
                本周累计专注 {formatFocusDuration(mergedBrief.totalFocusMinutes)}，完成{' '}
                {mergedBrief.completedSessions} 次专注段与 {mergedBrief.completedTasks}{' '}
                项阶段任务，已连续保持 {mergedBrief.streakDays} 天投入节奏，状态最稳定的黄金时段在{' '}
                {mergedBrief.topFocusWindow}。
              </p>
            </div>

            <div className="grid grid-cols-1 gap-6 border-t border-[var(--fs-border)] pt-5 md:grid-cols-2">
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--fs-text)]">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--fs-sage)]" />
                  <span>本周完成亮点</span>
                </div>
                <ul className="space-y-2.5">
                  {mergedBrief.highlights.map((item, idx) => (
                    <li
                      key={`highlight-${idx}`}
                      className="flex items-start gap-2.5 text-[13.5px] leading-6 text-[var(--fs-text-secondary)]"
                    >
                      <span
                        className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--fs-sage)]"
                        aria-hidden="true"
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--fs-text)]">
                  <ArrowRight className="h-4 w-4 shrink-0 text-[var(--fs-amber)]" />
                  <span>下周推进重点</span>
                </div>
                <ul className="space-y-2.5">
                  {mergedBrief.nextWeekFocus.map((item, idx) => (
                    <li
                      key={`next-${idx}`}
                      className="flex items-start gap-2.5 text-[13.5px] leading-6 text-[var(--fs-text-secondary)]"
                    >
                      <span
                        className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--fs-amber)]"
                        aria-hidden="true"
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        ) : (
          <div className="pt-4">
            <pre
              data-testid="weekly-brief-markdown-source"
              className="fs-scroll max-h-[340px] overflow-auto rounded-xl border border-[var(--fs-border)] bg-[var(--fs-surface-subtle)] p-4 font-mono text-xs leading-6 whitespace-pre-wrap break-words text-[var(--fs-text-secondary)]"
            >
              {mergedBrief.markdown}
            </pre>
          </div>
        )}
      </article>
    </section>
  );
}
