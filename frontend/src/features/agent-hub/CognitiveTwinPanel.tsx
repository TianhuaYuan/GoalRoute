import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as echarts from 'echarts';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Code2,
  Flame,
  Info,
  RefreshCw,
  Scissors,
  ShieldAlert,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { getChartPalette, readCssToken } from '../../shared/styles/themeTokens';
import {
  dismissPatrolAlert,
  getCognitiveProfile,
  getPatrolAlerts,
  runPatrolNow,
  triggerFrictionBreak,
  type CognitiveProfileDto,
  type EnergyCurvePoint,
  type FrictionBreakResultDto,
  type FrictionCandidate,
  type PatrolAlertDto,
  type PatrolRuleCode,
} from './api';

export interface CognitiveTwinSuggestedAction {
  type: string;
  goalId?: string | null;
  taskId?: string | null;
  payload?: Record<string, unknown>;
}

export interface CognitiveTwinPanelProps {
  goalId?: string | null;
  calibrationEnabled?: boolean;
  onCalibrationChange?: (enabled: boolean) => void;
  onSuggestedAction?: (action: CognitiveTwinSuggestedAction) => void;
}

const RULE_CODE_LABELS: Record<PatrolRuleCode, string> = {
  STALE_GOAL: '久未推进',
  DEADLINE_RISK: '截止临近',
  BLOCKED_CASCADE: '受阻连锁',
  CROSS_GOAL_OVERLOAD: '多目标偏满',
  CHRONIC_DEFERRAL: '反复顺延',
};

const SEVERITY_META: Record<
  PatrolAlertDto['severity'],
  { label: string; colorVar: string }
> = {
  critical: {
    label: '优先处理',
    colorVar: 'var(--gr-rose)',
  },
  warning: {
    label: '建议留意',
    colorVar: 'var(--gr-amber)',
  },
  info: {
    label: '温馨提示',
    colorVar: 'var(--gr-cyan)',
  },
};

const ACTION_LABELS: Record<PatrolAlertDto['suggestedAction']['type'], string> = {
  open_simulator: '调整排期试算',
  friction_break: '拆成 5 分钟起步',
  plan_review: '查看当前计划',
};

let colorProbeCanvas: HTMLCanvasElement | null = null;

function readXrayFlag(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.dataset.xray === 'true';
}

function useXrayMode(): boolean {
  const [xray, setXray] = useState<boolean>(readXrayFlag);

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const sync = () => setXray(readXrayFlag());
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-xray'],
    });
    return () => observer.disconnect();
  }, []);

  return xray;
}

/**
 * 将 CSS Color 4（如 oklch(...)）通过 1x1 离屏画布解析为 ECharts / zrender 全版本原生可识别的 rgba() 字符串；
 * 在无 Canvas 2D 上下文环境（如 jsdom）下自动静默透传原值。
 */
function resolveEChartsColor(cssColor: string, overrideAlpha?: number): string {
  const trimmed = cssColor.trim();
  if (!trimmed || typeof document === 'undefined') return trimmed;
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) {
    return trimmed;
  }
  try {
    if (!colorProbeCanvas) {
      colorProbeCanvas = document.createElement('canvas');
      colorProbeCanvas.width = 1;
      colorProbeCanvas.height = 1;
    }
    const ctx = colorProbeCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return trimmed;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = trimmed;
    ctx.fillRect(0, 0, 1, 1);
    const data = ctx.getImageData(0, 0, 1, 1).data;
    const r = data[0];
    const g = data[1];
    const b = data[2];
    const alpha =
      overrideAlpha !== undefined
        ? Math.max(0, Math.min(1, overrideAlpha))
        : Number((data[3] / 255).toFixed(3));
    if (alpha === 0 && !trimmed.includes('/ 0') && !trimmed.includes('transparent')) {
      return trimmed;
    }
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  } catch {
    return trimmed;
  }
}

function formatHourLabel(hour: number): string {
  const normalized = Math.max(0, Math.min(23, Math.floor(hour)));
  return `${String(normalized).padStart(2, '0')}:00`;
}

function parseClockToDecimal(clock: string): number | null {
  const match = clock.trim().match(/^(\d{1,2})(?::(\d{2}))?$/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = match[2] ? Number(match[2]) : 0;
  if (Number.isNaN(h) || Number.isNaN(m) || h < 0 || h > 24 || m < 0 || m >= 60) {
    return null;
  }
  return Math.min(23.5, h + m / 60);
}

function parseGoldenWindowRange(
  windowText: string,
): { label: string; start: number; end: number } | null {
  const parts = windowText.split(/[-–~至]/);
  if (parts.length !== 2) return null;
  const start = parseClockToDecimal(parts[0]);
  const end = parseClockToDecimal(parts[1]);
  if (start === null || end === null || end <= start) return null;
  return { label: windowText.trim(), start, end };
}

function buildNormalizedEnergySeries(curve: EnergyCurvePoint[]): EnergyCurvePoint[] {
  const byHour = new Map<number, EnergyCurvePoint>();
  for (const point of curve) {
    const h = Math.max(0, Math.min(23, Math.round(point.hour)));
    byHour.set(h, {
      hour: h,
      score: Math.max(0, Math.min(1, point.score)),
      completedCount: Math.max(0, point.completedCount),
    });
  }
  const result: EnergyCurvePoint[] = [];
  for (let h = 0; h < 24; h += 1) {
    const existing = byHour.get(h);
    if (existing) {
      result.push(existing);
    } else {
      result.push({ hour: h, score: 0.25, completedCount: 0 });
    }
  }
  return result;
}

function describeOptimismRatio(ratio: number): string {
  if (ratio > 1.05) {
    const pct = Math.round((ratio - 1) * 100);
    return `实际耗时通常比预估多约 ${pct}%，开启自动校准后排期会自动帮你多留缓冲`;
  }
  if (ratio < 0.95) {
    const pct = Math.round((1 - ratio) * 100);
    return `平时交付比预估快约 ${pct}%，节奏留有富余`;
  }
  return '预估用时与实际完成耗时非常接近，偏差在 5% 以内';
}

function formatShortTimestamp(raw: string | null): string {
  if (!raw) return '刚刚';
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const day = String(parsed.getDate()).padStart(2, '0');
  const hh = String(parsed.getHours()).padStart(2, '0');
  const mm = String(parsed.getMinutes()).padStart(2, '0');
  return `${month}-${day} ${hh}:${mm}`;
}

export function CognitiveTwinPanel({
  goalId = null,
  calibrationEnabled,
  onCalibrationChange,
  onSuggestedAction,
}: CognitiveTwinPanelProps) {
  const prefersReducedMotion = useReducedMotion();
  const xrayMode = useXrayMode();

  const [profile, setProfile] = useState<CognitiveProfileDto | null>(null);
  const [alerts, setAlerts] = useState<PatrolAlertDto[]>([]);
  const [patrolGeneratedAt, setPatrolGeneratedAt] = useState<string | null>(null);
  const [dataSource, setDataSource] = useState<'api' | 'demo'>('api');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [internalCalibration, setInternalCalibration] = useState(true);
  const isCalibrationControlled = typeof calibrationEnabled === 'boolean';
  const effectiveCalibration = isCalibrationControlled ? calibrationEnabled : internalCalibration;

  const [isRunningPatrol, setIsRunningPatrol] = useState(false);
  const [dismissingAlertIds, setDismissingAlertIds] = useState<Record<string, boolean>>({});
  const [breakingTaskId, setBreakingTaskId] = useState<string | null>(null);
  const [frictionResults, setFrictionResults] = useState<Record<string, FrictionBreakResultDto>>({});
  const [themeRevision, setThemeRevision] = useState(0);

  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const unmountedRef = useRef(false);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
    };
  }, []);

  // Dynamically re-read CSS tokens when [data-theme] / .light / .dark changes on html or body
  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const bump = () => setThemeRevision((prev) => prev + 1);
    const observer = new MutationObserver(bump);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    });
    if (document.body) {
      observer.observe(document.body, {
        attributes: true,
        attributeFilter: ['class', 'data-theme'],
      });
    }
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    media?.addEventListener?.('change', bump);
    return () => {
      observer.disconnect();
      media?.removeEventListener?.('change', bump);
    };
  }, []);

  const loadPanelData = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setErrorMessage(null);
    try {
      const [profileRes, alertsRes] = await Promise.all([
        getCognitiveProfile(),
        getPatrolAlerts(true),
      ]);
      if (unmountedRef.current) return;
      setProfile(profileRes.data);
      setAlerts(alertsRes.data.items);
      setPatrolGeneratedAt(alertsRes.data.generatedAt);
      const nextSource =
        profileRes.source === 'demo' || alertsRes.source === 'demo' ? 'demo' : 'api';
      setDataSource(nextSource);
      if (isManualRefresh) {
        toast.success(
          nextSource === 'api' ? '已同步最新精力节律与提醒' : '已刷新本地演示数据',
        );
      }
    } catch (err) {
      if (unmountedRef.current) return;
      const msg = err instanceof Error ? err.message : '加载精力节律与时间校准失败';
      setErrorMessage(msg);
    } finally {
      if (!unmountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadPanelData(false);
  }, [goalId, loadPanelData]);

  const hasSamples = Boolean(profile && profile.sampleCount > 0);
  const hasRealEnergyCurve = Boolean(
    profile &&
      profile.sampleCount > 0 &&
      profile.energyCurve24h.length > 0,
  );

  const normalizedCurve = useMemo(
    () => (hasRealEnergyCurve && profile ? buildNormalizedEnergySeries(profile.energyCurve24h) : []),
    [hasRealEnergyCurve, profile],
  );

  const parsedGoldenWindows = useMemo(() => {
    if (!profile || !hasSamples) return [];
    return profile.goldenWindows
      .map(parseGoldenWindowRange)
      .filter((w): w is { label: string; start: number; end: number } => w !== null);
  }, [hasSamples, profile]);

  const peakEnergyPoint = useMemo(() => {
    if (normalizedCurve.length === 0) return null;
    return normalizedCurve.reduce(
      (best, item) => (item.score > best.score ? item : best),
      normalizedCurve[0],
    );
  }, [normalizedCurve]);

  const openAlerts = useMemo(
    () => alerts.filter((alert) => alert.status === 'OPEN'),
    [alerts],
  );

  // Initialize & synchronize ECharts 24h energy curve with live Obsidian / Alabaster tokens
  useEffect(() => {
    const el = chartContainerRef.current;
    if (!el || !profile || !hasRealEnergyCurve || normalizedCurve.length === 0 || typeof window === 'undefined') {
      return;
    }

    let chart: echarts.ECharts | null = null;
    let resizeObserver: ResizeObserver | null = null;

    try {
      const palette = getChartPalette();
      const accentColor = resolveEChartsColor(palette.accent);
      const accentTop = resolveEChartsColor(palette.accent, 0.22);
      const accentBottom = resolveEChartsColor(palette.accent, 0.02);
      const successColor = resolveEChartsColor(palette.success);
      const successSoft = resolveEChartsColor(readCssToken('--gr-emerald-soft'));
      const surfaceBg = resolveEChartsColor(readCssToken('--bg-surface'));
      const textPrimary = resolveEChartsColor(readCssToken('--gr-text'));
      const borderStrong = resolveEChartsColor(readCssToken('--gr-border-strong'));
      const gridColor = resolveEChartsColor(palette.grid);
      const axisColor = resolveEChartsColor(palette.axis);

      chart = echarts.init(el);

      const markAreaData = parsedGoldenWindows.map((win) => [
        {
          name: `专注时段 ${win.label}`,
          xAxis: win.start,
          itemStyle: {
            color: successSoft,
            borderColor: successColor,
            borderWidth: 1,
            borderType: 'dashed' as const,
          },
          label: {
            show: true,
            position: 'top' as const,
            distance: 8,
            color: successColor,
            backgroundColor: surfaceBg,
            borderColor: successColor,
            borderWidth: 1,
            borderRadius: 4,
            padding: [2, 6],
            fontSize: 10,
            fontWeight: 600,
          },
        },
        {
          xAxis: win.end,
        },
      ]);

      chart.setOption({
        animation: !prefersReducedMotion,
        animationDuration: prefersReducedMotion ? 0 : 280,
        backgroundColor: 'transparent',
        grid: {
          top: 40,
          right: 22,
          bottom: 24,
          left: 36,
        },
        tooltip: {
          trigger: 'axis',
          backgroundColor: surfaceBg,
          borderColor: borderStrong,
          borderWidth: 1,
          textStyle: {
            color: textPrimary,
            fontSize: 12,
          },
          formatter: (params: unknown) => {
            const list = Array.isArray(params) ? params : [params];
            const first = list[0] as { data?: [number, number, number] } | undefined;
            if (!first?.data) return '';
            const [hour, scorePct, completed] = first.data;
            return `${formatHourLabel(hour)} · 专注度 ${scorePct} 分<br/>历史完成任务：${completed} 次`;
          },
        },
        xAxis: {
          type: 'value',
          min: 0,
          max: 23,
          interval: 3,
          axisLine: { lineStyle: { color: gridColor } },
          axisTick: { show: false },
          splitLine: { show: false },
          axisLabel: {
            color: axisColor,
            fontSize: 11,
            formatter: (val: number) => `${String(val).padStart(2, '0')}h`,
          },
        },
        yAxis: {
          type: 'value',
          min: 0,
          max: 100,
          interval: 25,
          axisLine: { show: false },
          axisTick: { show: false },
          splitLine: { lineStyle: { color: gridColor, type: 'dashed' } },
          axisLabel: {
            color: axisColor,
            fontSize: 10,
            formatter: (val: number) => `${val}`,
          },
        },
        series: [
          {
            name: '精力节律',
            type: 'line',
            smooth: 0.42,
            showSymbol: false,
            symbolSize: 7,
            lineStyle: {
              width: 2.2,
              color: accentColor,
            },
            itemStyle: {
              color: accentColor,
            },
            areaStyle: {
              color: {
                type: 'linear',
                x: 0,
                y: 0,
                x2: 0,
                y2: 1,
                colorStops: [
                  { offset: 0, color: accentTop },
                  { offset: 1, color: accentBottom },
                ],
              },
            },
            data: normalizedCurve.map((pt) => [
              pt.hour,
              Math.round(pt.score * 100),
              pt.completedCount,
            ]),
            markArea:
              markAreaData.length > 0
                ? {
                    silent: true,
                    data: markAreaData,
                  }
                : undefined,
          },
        ],
      });

      const handleResize = () => {
        chart?.resize();
      };

      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(handleResize);
        resizeObserver.observe(el);
      } else {
        window.addEventListener('resize', handleResize);
      }

      return () => {
        if (resizeObserver) {
          resizeObserver.disconnect();
        } else {
          window.removeEventListener('resize', handleResize);
        }
        chart?.dispose();
      };
    } catch {
      chart?.dispose();
      return undefined;
    }
  }, [hasRealEnergyCurve, normalizedCurve, parsedGoldenWindows, prefersReducedMotion, profile, themeRevision]);

  const handleToggleCalibration = () => {
    const next = !effectiveCalibration;
    if (!isCalibrationControlled) {
      setInternalCalibration(next);
    }
    onCalibrationChange?.(next);
    if (!hasSamples) {
      toast.success(
        next ? '已开启自动校准（积累完成记录后将自动生效）' : '已关闭自动时间校准',
      );
      return;
    }
    const ratioLabel = profile ? `${profile.optimismRatio.toFixed(2)}x` : '历史系数';
    toast.success(
      next
        ? `已开启自动校准（排期自动参考 ${ratioLabel} 真实耗时）`
        : '已关闭自动校准（排期按原始预计时长安排）',
    );
  };

  const handleRunPatrolNow = async () => {
    if (isRunningPatrol) return;
    setIsRunningPatrol(true);
    try {
      const res = await runPatrolNow();
      if (unmountedRef.current) return;
      setAlerts(res.data.items);
      setPatrolGeneratedAt(res.data.generatedAt);
      setDataSource(res.source);
      const activeCount = res.data.items.filter((item) => item.status === 'OPEN').length;
      toast.success(
        activeCount > 0
          ? `检查完成，发现 ${activeCount} 条需要留意的提醒`
          : '检查完成，各目标当前都在健康节奏内',
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '主动检查执行失败');
    } finally {
      if (!unmountedRef.current) {
        setIsRunningPatrol(false);
      }
    }
  };

  const handleDismissAlert = async (alert: PatrolAlertDto) => {
    if (dismissingAlertIds[alert.alertId]) return;
    setDismissingAlertIds((prev) => ({ ...prev, [alert.alertId]: true }));
    try {
      const res = await dismissPatrolAlert(alert.alertId);
      if (unmountedRef.current) return;
      setDataSource(res.source);
      setAlerts((prev) =>
        prev.map((item) =>
          item.alertId === alert.alertId ? { ...item, status: 'DISMISSED' } : item,
        ),
      );
      toast.success(`已忽略提醒「${alert.title}」`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '忽略提醒失败');
    } finally {
      if (!unmountedRef.current) {
        setDismissingAlertIds((prev) => {
          const next = { ...prev };
          delete next[alert.alertId];
          return next;
        });
      }
    }
  };

  const handleFrictionBreak = async (candidate: FrictionCandidate) => {
    if (breakingTaskId === candidate.taskId) return;
    setBreakingTaskId(candidate.taskId);
    try {
      const res = await triggerFrictionBreak(candidate.taskId, candidate.reason, true);
      if (unmountedRef.current) return;
      setDataSource(res.source);
      setFrictionResults((prev) => ({
        ...prev,
        [candidate.taskId]: res.data,
      }));
      toast.success(`已生成 ${res.data.microSteps.length} 条 5 分钟起步微步`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '微步拆解生成失败');
    } finally {
      if (!unmountedRef.current) {
        setBreakingTaskId(null);
      }
    }
  };

  const handleAlertAction = (alert: PatrolAlertDto) => {
    const taskIdFromPayload =
      typeof alert.suggestedAction.payload?.taskId === 'string'
        ? alert.suggestedAction.payload.taskId
        : null;
    onSuggestedAction?.({
      type: alert.suggestedAction.type,
      goalId: alert.goalId ?? goalId,
      taskId: taskIdFromPayload,
      payload: alert.suggestedAction.payload,
    });
    if (!onSuggestedAction) {
      toast.info(
        `建议操作：${ACTION_LABELS[alert.suggestedAction.type] ?? alert.suggestedAction.type}`,
      );
    }
  };

  if (loading && !profile) {
    return (
      <section aria-label="精力节律与时间校准加载中" className="space-y-6">
        <div className="h-14 animate-pulse rounded-[12px] bg-[var(--bg-surface)]" />
        <div className="grid gap-6 border-t border-[var(--gr-border)] pt-6 lg:grid-cols-12">
          <div className="h-64 animate-pulse rounded-[12px] bg-[var(--bg-surface)] lg:col-span-5" />
          <div className="h-64 animate-pulse rounded-[12px] bg-[var(--bg-surface)] lg:col-span-7" />
        </div>
      </section>
    );
  }

  if (errorMessage && !profile) {
    return (
      <section
        aria-label="精力节律与时间校准错误提示"
        className="flex flex-col items-start justify-between gap-3 rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-5 sm:flex-row sm:items-center"
      >
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[var(--gr-danger)]">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            <span>精力节律数据暂不可用</span>
          </div>
          <p className="text-[12.5px] text-[var(--gr-text-secondary)]">{errorMessage}</p>
        </div>
        <button
          type="button"
          onClick={() => void loadPanelData(false)}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-transparent px-3 py-1.5 text-[12px] font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--gr-surface-hover)]"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>重试加载</span>
        </button>
      </section>
    );
  }

  if (!profile) return null;

  const completionPct = Math.round(profile.completionRate30d * 100);
  const deferralPct = Math.round(profile.deferralRateOver90m * 100);
  const calibratedExampleMinutes = effectiveCalibration
    ? Math.round(60 * profile.optimismRatio)
    : 60;

  return (
    <section aria-label="精力节律与时间校准" className="space-y-6">
      {/* Flat Header Row (zero outer box nesting) */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[var(--gr-text)]">
              精力节律与时间校准
            </h2>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--gr-text-muted)]">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full"
                style={{
                  backgroundColor:
                    dataSource === 'api' ? 'var(--gr-emerald)' : 'var(--gr-text-muted)',
                }}
              />
              <span>{dataSource === 'api' ? '实时接口' : '本地演示'}</span>
            </span>
            {hasSamples ? (
              <span className="gr-v2-mono gr-nums text-[11px] text-[var(--gr-text-muted)]">
                · 已统计 {profile.sampleCount} 条完成记录
              </span>
            ) : null}
          </div>
          <p className="text-[12.5px] leading-relaxed text-[var(--gr-text-secondary)]">
            根据你真实完成任务的时间与时段，摸清最专注的窗口并帮你把排期估得更准。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="gr-v2-mono gr-nums hidden text-[11px] text-[var(--gr-text-muted)] sm:inline">
            上次巡检 {formatShortTimestamp(patrolGeneratedAt)}
          </span>
          <button
            type="button"
            aria-label="刷新认知孪生与巡检"
            disabled={refreshing || loading}
            onClick={() => void loadPanelData(true)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-transparent px-3 py-1.5 text-[12px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshing && !prefersReducedMotion ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>刷新</span>
          </button>
          <button
            type="button"
            onClick={() => void handleRunPatrolNow()}
            disabled={isRunningPatrol}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--gr-text)] px-3.5 py-1.5 text-[12px] font-semibold text-[var(--gr-bg)] transition-all hover:opacity-90 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isRunningPatrol && !prefersReducedMotion ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{isRunningPatrol ? '检查中...' : '立刻巡检'}</span>
          </button>
        </div>
      </div>

      {/* X-Ray Mode: Real EWMA & Engine Parameters (pinned above the fold right under header) */}
      {xrayMode ? (
        <div
          data-xray-panel="cognitive-ewma"
          className="gr-v2-mono gr-nums space-y-1.5 border-t border-dashed border-[var(--gr-border-strong)] pt-3.5 text-[11px] text-[var(--gr-text-muted)]"
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-1 font-semibold text-[var(--gr-cyan)]">
              <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>EWMA 引擎参数透视</span>
            </span>
            <span>sampleCount={profile.sampleCount}</span>
            <span>
              optimismRatio={hasSamples ? profile.optimismRatio.toFixed(3) : 'null'}
            </span>
            <span>confidence={profile.confidence}</span>
            <span>completionRate30d={profile.completionRate30d.toFixed(3)}</span>
            <span>deferralRateOver90m={profile.deferralRateOver90m.toFixed(3)}</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>goldenWindows=[{profile.goldenWindows.join(', ') || 'none'}]</span>
            <span>openAlerts={openAlerts.length}</span>
            <span>calibrationEnabled={String(effectiveCalibration)}</span>
          </div>
        </div>
      ) : null}

      {/* Section 1: Time Calibration + 24h Energy Rhythm (single-layer flat cards, 24px gap) */}
      <div className="grid gap-6 border-t border-[var(--gr-border)] pt-6 lg:grid-cols-12">
        {/* Left: Honest Time Estimate Calibration */}
        <div className="flex flex-col justify-between gap-5 rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-5 lg:col-span-5">
          <div className="space-y-3.5">
            {/* Top Row: Label + Non-Wrapping Switch (immune to narrow split-pane squeeze) */}
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <span className="whitespace-nowrap text-[12px] font-medium text-[var(--gr-text-secondary)]">
                时间预估校准
              </span>

              <div className="flex shrink-0 items-center gap-2">
                <span
                  id="cognitive-calibration-label"
                  className="shrink-0 whitespace-nowrap text-[12px] font-medium text-[var(--gr-text-secondary)]"
                >
                  自动校准开关
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={effectiveCalibration}
                  aria-labelledby="cognitive-calibration-label"
                  onClick={handleToggleCalibration}
                  className="relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors"
                  style={{
                    backgroundColor: effectiveCalibration
                      ? 'var(--gr-text)'
                      : 'var(--bg-elevated)',
                    borderColor: effectiveCalibration
                      ? 'var(--gr-text)'
                      : 'var(--gr-border-strong)',
                  }}
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none block h-3.5 w-3.5 rounded-full transition-transform"
                    style={{
                      backgroundColor: effectiveCalibration
                        ? 'var(--gr-bg)'
                        : 'var(--gr-text-muted)',
                      transform: effectiveCalibration ? 'translateX(18px)' : 'translateX(2px)',
                    }}
                  />
                </button>
              </div>
            </div>

            {/* Primary Metric + Full-Width Sub-Caption (zero narrow-column wrapping) */}
            {hasSamples ? (
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                  <span
                    className="gr-v2-mono gr-nums text-[30px] font-semibold leading-none tracking-tight"
                    style={{
                      color:
                        profile.optimismRatio > 1.25
                          ? 'var(--gr-amber)'
                          : profile.optimismRatio < 0.9
                            ? 'var(--gr-emerald)'
                            : 'var(--gr-cyan)',
                    }}
                  >
                    {profile.optimismRatio.toFixed(2)}x
                  </span>
                  <motion.span
                    key={calibratedExampleMinutes}
                    initial={prefersReducedMotion ? false : { opacity: 0, y: -3 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: prefersReducedMotion ? 0 : 0.16 }}
                    className="gr-v2-mono gr-nums whitespace-nowrap text-[12px] text-[var(--gr-text-secondary)]"
                  >
                    60m 预估 → 约 {calibratedExampleMinutes}m
                  </motion.span>
                </div>
                <p className="text-[11.5px] text-[var(--gr-text-muted)]">
                  {effectiveCalibration ? '排期自动参考历史用时' : '当前按原预估排布'}
                </p>
              </div>
            ) : (
              <div className="space-y-1">
                <p className="text-[14px] font-semibold text-[var(--gr-text)]">
                  等待首批完成记录
                </p>
                <p className="text-[11.5px] text-[var(--gr-text-muted)]">
                  积累记录后自动生效
                </p>
              </div>
            )}

            {hasSamples ? (
              <>
                <p className="text-[12.5px] leading-relaxed text-[var(--gr-text-secondary)]">
                  {describeOptimismRatio(profile.optimismRatio)}
                </p>

                {/* Hairline-separated KPI row (no nested cards) */}
                <div className="grid grid-cols-2 gap-4 border-t border-[var(--gr-border)] pt-4">
                  <div>
                    <span className="text-[11.5px] text-[var(--gr-text-muted)]">近 30 天完成率</span>
                    <div className="gr-v2-mono gr-nums mt-1 text-[20px] font-semibold tracking-tight text-[var(--gr-emerald)]">
                      {completionPct}%
                    </div>
                    <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[var(--gr-border)]">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${Math.min(100, Math.max(0, completionPct))}%`,
                          backgroundColor: 'var(--gr-emerald)',
                        }}
                      />
                    </div>
                  </div>

                  <div>
                    <span className="text-[11.5px] text-[var(--gr-text-muted)]">
                      超过 90 分钟任务顺延率
                    </span>
                    <div
                      className="gr-v2-mono gr-nums mt-1 text-[20px] font-semibold tracking-tight"
                      style={{
                        color: deferralPct >= 50 ? 'var(--gr-rose)' : 'var(--gr-amber)',
                      }}
                    >
                      {deferralPct}%
                    </div>
                    <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[var(--gr-border)]">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${Math.min(100, Math.max(0, deferralPct))}%`,
                          backgroundColor: deferralPct >= 50 ? 'var(--gr-rose)' : 'var(--gr-amber)',
                        }}
                      />
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <div className="space-y-2 border-t border-[var(--gr-border)] pt-4">
                <p className="text-[13px] leading-relaxed text-[var(--gr-text)]">
                  还没有足够的历史记录 · 完成几次任务后，我会帮你自动校准时间预估
                </p>
                <p className="text-[12px] leading-relaxed text-[var(--gr-text-secondary)]">
                  在新记录进来之前，所有排期都严格按你填写的原始预计时间安排，不会套用任何估算偏差值。
                </p>
              </div>
            )}
          </div>

          {/* Category Calibration Bars */}
          <div className="space-y-2.5 border-t border-[var(--gr-border)] pt-4">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold text-[var(--gr-text)]">
                各类型任务的用时习惯
              </span>
              <span className="gr-v2-mono gr-nums text-[11px] text-[var(--gr-text-muted)]">
                {hasSamples ? '基准 1.00x' : '暂无记录'}
              </span>
            </div>

            {!hasSamples || profile.byCategory.length === 0 ? (
              <p className="text-[12px] leading-relaxed text-[var(--gr-text-muted)]">
                完成几项不同类别的任务后，这里会逐步呈现你的真实耗时规律。
              </p>
            ) : (
              <div className="space-y-2.5">
                {profile.byCategory.map((item) => {
                  const widthPct = Math.min(
                    100,
                    Math.max(12, Math.round((item.optimismRatio / 2) * 100)),
                  );
                  const barColor =
                    item.optimismRatio >= 1.35
                      ? 'var(--gr-amber)'
                      : item.optimismRatio <= 1.05
                        ? 'var(--gr-emerald)'
                        : 'var(--gr-cyan)';
                  return (
                    <div key={item.category} className="space-y-1">
                      <div className="flex items-center justify-between text-[12px]">
                        <span className="font-medium text-[var(--gr-text)]">
                          {item.category}
                          <span className="gr-v2-mono gr-nums ml-1.5 text-[11px] font-normal text-[var(--gr-text-muted)]">
                            {item.sampleCount} 次
                          </span>
                        </span>
                        <span
                          className="gr-v2-mono gr-nums font-semibold"
                          style={{ color: barColor }}
                        >
                          {item.optimismRatio.toFixed(2)}x
                        </span>
                      </div>
                      <div className="relative h-1 w-full overflow-hidden rounded-full bg-[var(--gr-border)]">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${widthPct}%`,
                            backgroundColor: barColor,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right: 24h Energy Curve (ECharts) or Honest 0-Sample Empty State */}
        <div className="flex flex-col justify-between rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-5 lg:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--gr-text)]">
                <Activity className="h-3.5 w-3.5 text-[var(--gr-cyan)]" aria-hidden="true" />
                <span>24 小时精力节律</span>
              </div>
              <p className="mt-1 text-[12px] leading-relaxed text-[var(--gr-text-secondary)]">
                {hasRealEnergyCurve
                  ? `绿色高亮段是你最容易进入心流的黄金专注时段${
                      peakEnergyPoint
                        ? ` · 峰值在 ${formatHourLabel(peakEnergyPoint.hour)}（${Math.round(peakEnergyPoint.score * 100)} 分）`
                        : ''
                    }`
                  : '记录你每天完成任务的真实时段后，这里会自动绘出你的高专注窗口'}
              </p>
            </div>

            {hasSamples && profile.goldenWindows.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5" aria-label="黄金时间窗列表">
                {profile.goldenWindows.map((win) => (
                  <span
                    key={win}
                    className="gr-v2-mono gr-nums inline-flex items-center gap-1 rounded-[6px] border px-2 py-0.5 text-[11px] font-medium"
                    style={{
                      color: 'var(--gr-emerald)',
                      backgroundColor: 'var(--gr-emerald-soft)',
                      borderColor: 'var(--gr-emerald-border)',
                    }}
                  >
                    <Sparkles className="h-3 w-3" aria-hidden="true" />
                    <span>{win}</span>
                  </span>
                ))}
              </div>
            ) : null}
          </div>

          {hasRealEnergyCurve ? (
            <>
              <div
                ref={chartContainerRef}
                className="mt-3 h-[236px] w-full"
                role="img"
                aria-label={`24 小时个人精力波形图，黄金时间窗：${profile.goldenWindows.join('、') || '暂无'}`}
              />

              {/* Accessible & Testable SR-Only Data Table */}
              <table className="sr-only" aria-label="24 小时个人精力曲线数据表">
                <caption>
                  24 小时个人精力波形数据，黄金时间窗：{profile.goldenWindows.join('、') || '未标定'}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">时段</th>
                    <th scope="col">精力指数</th>
                    <th scope="col">历史完成次数</th>
                    <th scope="col">黄金窗口</th>
                  </tr>
                </thead>
                <tbody>
                  {normalizedCurve.map((pt) => {
                    const inGolden = parsedGoldenWindows.some(
                      (win) => pt.hour >= Math.floor(win.start) && pt.hour <= Math.ceil(win.end),
                    );
                    return (
                      <tr key={pt.hour}>
                        <td>{formatHourLabel(pt.hour)}</td>
                        <td>{Math.round(pt.score * 100)}</td>
                        <td>{pt.completedCount}</td>
                        <td>{inGolden ? '是' : '否'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--gr-border)] pt-3 text-[11.5px] text-[var(--gr-text-muted)]">
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-[var(--gr-cyan)]" aria-hidden="true" />
                  <span>曲线反映各时段专注度（0–100）</span>
                </span>
                <span className="gr-v2-mono gr-nums inline-flex items-center gap-1.5">
                  <Target className="h-3.5 w-3.5 text-[var(--gr-emerald)]" aria-hidden="true" />
                  <span>已识别 {profile.goldenWindows.length} 段高专注窗口</span>
                </span>
              </div>
            </>
          ) : (
            <div className="my-4 flex flex-1 flex-col items-center justify-center rounded-[10px] border border-dashed border-[var(--gr-border-strong)] px-6 py-10 text-center">
              <svg
                viewBox="0 0 280 56"
                className="mb-3 h-12 w-full max-w-[260px]"
                aria-hidden="true"
              >
                <line
                  x1="8"
                  y1="34"
                  x2="272"
                  y2="34"
                  stroke="var(--gr-border-strong)"
                  strokeWidth="1.2"
                  strokeDasharray="4 5"
                />
                <circle cx="84" cy="34" r="3" fill="var(--gr-text-muted)" opacity="0.5" />
                <circle cx="196" cy="34" r="3" fill="var(--gr-text-muted)" opacity="0.5" />
              </svg>
              <p className="text-[13px] font-medium text-[var(--gr-text)]">
                还没有足够的时段完成记录
              </p>
              <p className="mt-1 max-w-[340px] text-[12px] leading-relaxed text-[var(--gr-text-secondary)]">
                完成几次任务并记录实际用时后，24 小时精力节律与你的黄金专注窗口会自动浮现。
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Section 2: 需要留意的提醒 + 容易卡住的大任务 (24px breathing space + 1px hairline, no outer box) */}
      <div className="grid gap-6 border-t border-[var(--gr-border)] pt-6 lg:grid-cols-12">
        {/* Left: High-Friction Procrastination Candidates */}
        <div className="flex flex-col space-y-3.5 lg:col-span-6">
          <div className="flex items-baseline justify-between gap-2">
            <div className="flex items-center gap-2">
              <Flame className="h-4 w-4 text-[var(--gr-amber)]" aria-hidden="true" />
              <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
                容易卡住的大任务
              </h3>
              <span className="gr-v2-mono gr-nums text-[12px] text-[var(--gr-text-muted)]">
                {profile.frictionCandidates.length} 项
              </span>
            </div>
            <span className="text-[11.5px] text-[var(--gr-text-muted)]">可一键拆成 5 分钟起步</span>
          </div>

          {profile.frictionCandidates.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center rounded-[12px] border border-dashed border-[var(--gr-border-strong)] px-4 py-8 text-center">
              <CheckCircle2 className="h-5 w-5 text-[var(--gr-emerald)]" aria-hidden="true" />
              <p className="mt-2 text-[12.5px] font-medium text-[var(--gr-text)]">
                暂无容易卡住的大任务
              </p>
              <p className="mt-1 text-[11.5px] text-[var(--gr-text-secondary)]">
                当前任务拆解大小适中，推进阻力较低
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {profile.frictionCandidates.map((candidate) => {
                const breakResult = frictionResults[candidate.taskId];
                const isBreaking = breakingTaskId === candidate.taskId;
                const isCurrentGoal = Boolean(goalId && candidate.goalId === goalId);

                return (
                  <article
                    key={candidate.taskId}
                    className="rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-4 transition-colors hover:border-[var(--gr-border-strong)]"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-[13.5px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
                            {candidate.title}
                          </h4>
                          {isCurrentGoal ? (
                            <span className="text-[11px] font-medium text-[var(--gr-cyan)]">
                              当前目标
                            </span>
                          ) : null}
                        </div>
                        <div className="gr-v2-mono gr-nums flex flex-wrap items-center gap-2 text-[11.5px]">
                          <span className="font-medium text-[var(--gr-rose)]">
                            顺延 {candidate.deferralCount} 次
                          </span>
                          <span aria-hidden="true" className="text-[var(--gr-border-strong)]">
                            ·
                          </span>
                          <span className="text-[var(--gr-text-secondary)]">
                            预计 {candidate.plannedMinutes} 分钟
                          </span>
                        </div>
                        <p className="text-[12px] leading-relaxed text-[var(--gr-text-secondary)]">
                          {candidate.reason}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleFrictionBreak(candidate)}
                        disabled={isBreaking}
                        className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-transparent px-3 py-1.5 text-[12px] font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--gr-surface-hover)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{isBreaking ? '拆解中...' : '拆成 5 分钟微步'}</span>
                      </button>
                    </div>

                    <AnimatePresence initial={false}>
                      {breakResult ? (
                        <motion.div
                          key={`steps-${candidate.taskId}`}
                          initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                          transition={{ duration: prefersReducedMotion ? 0.01 : 0.18 }}
                          className="mt-4 border-t border-[var(--gr-border)] pt-3.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-[12px] font-medium text-[var(--gr-text)]">
                              {breakResult.diagnosis}
                            </p>
                            {breakResult.proposalId ? (
                              <span className="gr-v2-mono gr-nums text-[11px] text-[var(--gr-emerald)]">
                                待审方案 {breakResult.proposalId}
                              </span>
                            ) : null}
                          </div>

                          <ol className="ml-1.5 mt-3 space-y-2.5 border-l border-[var(--gr-border-strong)] pl-3.5">
                            {breakResult.microSteps.map((step, index) => (
                              <li
                                key={`${candidate.taskId}-step-${index}`}
                                className="relative space-y-0.5 text-[12px]"
                              >
                                <span
                                  aria-hidden="true"
                                  className="absolute -left-[18.5px] top-1.5 h-2 w-2 rounded-full ring-2 ring-[var(--bg-surface)]"
                                  style={{
                                    backgroundColor:
                                      index === 0 ? 'var(--gr-emerald)' : 'var(--gr-cyan)',
                                  }}
                                />
                                <div className="flex flex-wrap items-center justify-between gap-1.5">
                                  <span className="font-medium text-[var(--gr-text)]">
                                    {index + 1}. {step.title}
                                  </span>
                                  <span className="gr-v2-mono gr-nums text-[11px] font-medium text-[var(--gr-text-secondary)]">
                                    {step.plannedMinutes} 分钟
                                  </span>
                                </div>
                                <p className="text-[11.5px] text-[var(--gr-text-muted)]">
                                  完成标准：{step.completionCriteria}
                                </p>
                              </li>
                            ))}
                          </ol>

                          {onSuggestedAction ? (
                            <div className="mt-3 flex justify-end border-t border-[var(--gr-border)] pt-2.5">
                              <button
                                type="button"
                                onClick={() =>
                                  onSuggestedAction({
                                    type: 'friction_break',
                                    goalId: breakResult.goalId,
                                    taskId: breakResult.taskId,
                                    payload: {
                                      proposalId: breakResult.proposalId,
                                      microSteps: breakResult.microSteps,
                                      diagnosis: breakResult.diagnosis,
                                    },
                                  })
                                }
                                className="inline-flex cursor-pointer items-center gap-1 rounded-[8px] px-2.5 py-1 text-[12px] font-medium text-[var(--gr-accent-ink)] transition-colors hover:bg-[var(--gr-surface-hover)]"
                              >
                                <span>同步至规划流审阅</span>
                                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          ) : null}
                        </motion.div>
                      ) : null}
                    </AnimatePresence>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Proactive Patrol Alerts Stream */}
        <div className="flex flex-col space-y-3.5 lg:col-span-6">
          <div className="flex items-baseline justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-[var(--gr-cyan)]" aria-hidden="true" />
              <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
                需要留意的提醒
              </h3>
              <span className="gr-v2-mono gr-nums text-[12px] text-[var(--gr-text-muted)]">
                待处理 {openAlerts.length}
              </span>
            </div>
            <span className="text-[11.5px] text-[var(--gr-text-muted)]">
              只提醒，不会擅自改动你的计划
            </span>
          </div>

          {openAlerts.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center rounded-[12px] border border-dashed border-[var(--gr-border-strong)] px-4 py-8 text-center">
              <CheckCircle2 className="h-5 w-5 text-[var(--gr-emerald)]" aria-hidden="true" />
              <p className="mt-2 text-[12.5px] font-medium text-[var(--gr-text)]">
                目前没有需要处理的提醒，各目标节奏健康
              </p>
              <p className="mt-1 text-[11.5px] text-[var(--gr-text-secondary)]">
                随时可以点击顶部「立刻巡检」重新扫描一遍进度与排期负荷
              </p>
            </div>
          ) : (
            <div className="space-y-3" role="list" aria-label="需要留意的提醒列表">
              <AnimatePresence initial={false}>
                {openAlerts.map((alert) => {
                  const severityStyle = SEVERITY_META[alert.severity] ?? SEVERITY_META.info;
                  const ruleLabel = RULE_CODE_LABELS[alert.ruleCode] ?? alert.ruleCode;
                  const actionLabel =
                    ACTION_LABELS[alert.suggestedAction.type] ?? alert.suggestedAction.type;
                  const isDismissing = Boolean(dismissingAlertIds[alert.alertId]);

                  return (
                    <motion.article
                      key={alert.alertId}
                      role="listitem"
                      layout={!prefersReducedMotion}
                      initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={
                        prefersReducedMotion
                          ? { opacity: 0 }
                          : { opacity: 0, x: 16, scale: 0.96 }
                      }
                      transition={{ duration: prefersReducedMotion ? 0.01 : 0.2 }}
                      className="relative overflow-hidden rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-4 pl-5 transition-colors hover:border-[var(--gr-border-strong)]"
                    >
                      <span
                        aria-hidden="true"
                        className="absolute inset-y-0 left-0 w-[3px]"
                        style={{ backgroundColor: severityStyle.colorVar }}
                      />

                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
                            <span
                              className="inline-flex items-center gap-1 font-semibold"
                              style={{ color: severityStyle.colorVar }}
                            >
                              {alert.severity === 'critical' ? (
                                <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                              ) : alert.severity === 'warning' ? (
                                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                              ) : (
                                <Info className="h-3 w-3" aria-hidden="true" />
                              )}
                              <span>{severityStyle.label}</span>
                            </span>
                            <span aria-hidden="true" className="text-[var(--gr-border-strong)]">
                              ·
                            </span>
                            <span className="text-[var(--gr-text-secondary)]">{ruleLabel}</span>
                            <span aria-hidden="true" className="text-[var(--gr-border-strong)]">
                              ·
                            </span>
                            <span className="gr-v2-mono gr-nums text-[11px] text-[var(--gr-text-muted)]">
                              {formatShortTimestamp(alert.createdAt)}
                            </span>
                          </div>

                          <h4 className="text-[13.5px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
                            {alert.title}
                          </h4>
                          <p className="text-[12px] leading-relaxed text-[var(--gr-text-secondary)]">
                            {alert.summary}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => void handleDismissAlert(alert)}
                          disabled={isDismissing}
                          aria-label={`忽略告警：${alert.title}`}
                          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-[8px] px-2 py-1 text-[11.5px] font-medium text-[var(--gr-text-muted)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <X className="h-3 w-3" aria-hidden="true" />
                          <span>忽略</span>
                        </button>
                      </div>

                      <div className="mt-3 flex items-center justify-between border-t border-[var(--gr-border)] pt-2.5">
                        <span className="gr-v2-mono text-[11px] text-[var(--gr-text-muted)]">
                          {xrayMode ? `ruleCode=${alert.ruleCode}` : '建议动作'}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleAlertAction(alert)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-[8px] px-2.5 py-1 text-[12px] font-medium text-[var(--gr-accent-ink)] transition-colors hover:bg-[var(--gr-surface-hover)]"
                        >
                          <span>{actionLabel}</span>
                          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </motion.article>
                  );
                })}
              </AnimatePresence>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
