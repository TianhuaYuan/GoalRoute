import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as echarts from 'echarts';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Brain,
  CheckCircle2,
  Clock,
  Flame,
  Gauge,
  Info,
  RefreshCw,
  Scissors,
  ShieldAlert,
  Sliders,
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

const SURFACE_CARD_CLASS =
  'rounded-[14px] border border-[var(--gr-border)] bg-[var(--bg-surface)] shadow-[var(--gr-shadow-card)] hover:border-[var(--gr-border-strong)] transition-colors';

const RULE_CODE_LABELS: Record<PatrolRuleCode, string> = {
  STALE_GOAL: '目标停滞',
  DEADLINE_RISK: '截止临近',
  BLOCKED_CASCADE: '受阻连锁',
  CROSS_GOAL_OVERLOAD: '跨目标过载',
  CHRONIC_DEFERRAL: '反复顺延',
};

const CONFIDENCE_META: Record<
  CognitiveProfileDto['confidence'],
  { label: string; colorVar: string; bgVar: string; borderVar: string }
> = {
  high: {
    label: '高置信度',
    colorVar: 'var(--gr-emerald)',
    bgVar: 'var(--gr-emerald-soft)',
    borderVar: 'var(--gr-emerald-border)',
  },
  medium: {
    label: '中置信度',
    colorVar: 'var(--gr-accent-ink)',
    bgVar: 'var(--gr-cyan-soft)',
    borderVar: 'var(--gr-cyan-border)',
  },
  low: {
    label: '低置信度（样本积累中）',
    colorVar: 'var(--gr-amber)',
    bgVar: 'var(--gr-amber-soft)',
    borderVar: 'var(--gr-amber-border)',
  },
};

const SEVERITY_META: Record<
  PatrolAlertDto['severity'],
  { label: string; colorVar: string; bgVar: string; borderVar: string }
> = {
  critical: {
    label: '紧急',
    colorVar: 'var(--gr-rose)',
    bgVar: 'var(--gr-rose-soft)',
    borderVar: 'var(--gr-rose-border)',
  },
  warning: {
    label: '预警',
    colorVar: 'var(--gr-amber)',
    bgVar: 'var(--gr-amber-soft)',
    borderVar: 'var(--gr-amber-border)',
  },
  info: {
    label: '提示',
    colorVar: 'var(--gr-accent-ink)',
    bgVar: 'var(--gr-cyan-soft)',
    borderVar: 'var(--gr-cyan-border)',
  },
};

const ACTION_LABELS: Record<PatrolAlertDto['suggestedAction']['type'], string> = {
  open_simulator: '进入排期沙盘',
  friction_break: '微步启动拆解',
  plan_review: '查看规划复盘',
};

let colorProbeCanvas: HTMLCanvasElement | null = null;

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
      const fallbackScore = h >= 8 && h <= 21 ? 0.42 : 0.18;
      result.push({ hour: h, score: fallbackScore, completedCount: 0 });
    }
  }
  return result;
}

function describeOptimismRatio(ratio: number): string {
  if (ratio > 1.05) {
    const pct = Math.round((ratio - 1) * 100);
    return `预估通常偏乐观 ${pct}%，排期自动乘以校准系数`;
  }
  if (ratio < 0.95) {
    const pct = Math.round((1 - ratio) * 100);
    return `预估通常偏保守 ${pct}%，实际交付节奏略快于计划`;
  }
  return '预估与真实耗时高度贴合，历史偏差控制在 5% 以内';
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
          nextSource === 'api' ? '已刷新实时认知孪生与巡检告警' : '已刷新本地演示遥测数据',
        );
      }
    } catch (err) {
      if (unmountedRef.current) return;
      const msg = err instanceof Error ? err.message : '加载认知孪生画像失败';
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

  const normalizedCurve = useMemo(
    () => (profile ? buildNormalizedEnergySeries(profile.energyCurve24h) : []),
    [profile],
  );

  const parsedGoldenWindows = useMemo(() => {
    if (!profile) return [];
    return profile.goldenWindows
      .map(parseGoldenWindowRange)
      .filter((w): w is { label: string; start: number; end: number } => w !== null);
  }, [profile]);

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
    if (!el || !profile || normalizedCurve.length === 0 || typeof window === 'undefined') return;

    let chart: echarts.ECharts | null = null;
    let resizeObserver: ResizeObserver | null = null;

    try {
      const palette = getChartPalette();
      const accentColor = resolveEChartsColor(palette.accent);
      const accentTop = resolveEChartsColor(palette.accent, 0.24);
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
          name: `黄金窗 ${win.label}`,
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
          top: 42,
          right: 26,
          bottom: 26,
          left: 38,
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
            return `${formatHourLabel(hour)} · 精力指数 ${scorePct} 分<br/>历史完成任务：${completed} 次`;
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
            name: '个人精力指数',
            type: 'line',
            smooth: 0.42,
            showSymbol: false,
            symbolSize: 7,
            lineStyle: {
              width: 2.5,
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
  }, [normalizedCurve, parsedGoldenWindows, prefersReducedMotion, profile, themeRevision]);

  const handleToggleCalibration = () => {
    const next = !effectiveCalibration;
    if (!isCalibrationControlled) {
      setInternalCalibration(next);
    }
    onCalibrationChange?.(next);
    const ratioLabel = profile ? `${profile.optimismRatio.toFixed(2)}x` : '校准系数';
    toast.success(
      next
        ? `已开启自动校准（排期自动乘以 ${ratioLabel}）`
        : '已关闭自动校准（排期按原始估算时长排布）',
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
          ? `巡检完成，检出 ${activeCount} 条待关注风险`
          : '巡检完成，各目标当前均在健康轨道内',
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '主动巡检执行失败');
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
      toast.success(`已忽略告警「${alert.title}」`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '忽略告警失败');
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
      toast.success(`已生成 ${res.data.microSteps.length} 条微步启动清单`);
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
      <section aria-label="认知孪生画像与主动巡检加载中" className="space-y-4">
        <div className={`${SURFACE_CARD_CLASS} h-20 animate-pulse p-4`} />
        <div className="grid gap-4 lg:grid-cols-12">
          <div className={`${SURFACE_CARD_CLASS} h-64 animate-pulse lg:col-span-5`} />
          <div className={`${SURFACE_CARD_CLASS} h-64 animate-pulse lg:col-span-7`} />
        </div>
      </section>
    );
  }

  if (errorMessage && !profile) {
    return (
      <section
        aria-label="认知孪生画像错误提示"
        className={`${SURFACE_CARD_CLASS} flex flex-col items-start justify-between gap-3 p-5 sm:flex-row sm:items-center`}
      >
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--gr-danger)]">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            <span>认知孪生数据暂不可用</span>
          </div>
          <p className="text-[12px] text-[var(--gr-text-secondary)]">{errorMessage}</p>
        </div>
        <button
          type="button"
          onClick={() => void loadPanelData(false)}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[12px] font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--gr-surface-hover)]"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>重试加载</span>
        </button>
      </section>
    );
  }

  if (!profile) return null;

  const confidenceStyle = CONFIDENCE_META[profile.confidence] ?? CONFIDENCE_META.low;
  const completionPct = Math.round(profile.completionRate30d * 100);
  const deferralPct = Math.round(profile.deferralRateOver90m * 100);
  const calibratedExampleMinutes = effectiveCalibration
    ? Math.round(60 * profile.optimismRatio)
    : 60;

  return (
    <section aria-label="个人认知孪生画像与主动巡检" className="space-y-4">
      {/* Telemetry Strip Header */}
      <div
        className={`${SURFACE_CARD_CLASS} flex flex-wrap items-center justify-between gap-3 px-4 py-3.5`}
      >
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="inline-flex h-7 w-7 items-center justify-center rounded-[8px] border"
              style={{
                backgroundColor: 'var(--gr-cyan-soft)',
                borderColor: 'var(--gr-cyan-border)',
                color: 'var(--gr-cyan)',
              }}
            >
              <Brain className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <h2 className="text-[13px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
              个人认知孪生画像 &amp; 主动巡检
            </h2>
            <span
              className="inline-flex items-center rounded-[8px] border px-2 py-0.5 text-[11px] font-medium"
              style={{
                color: confidenceStyle.colorVar,
                backgroundColor: confidenceStyle.bgVar,
                borderColor: confidenceStyle.borderVar,
              }}
            >
              {confidenceStyle.label}
            </span>
            <span className="gr-v2-mono gr-nums rounded-[8px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--gr-text-secondary)]">
              样本 {profile.sampleCount} 条
            </span>
            <span
              className="inline-flex items-center gap-1.5 rounded-[var(--gr-r-full)] border px-2 py-0.5 text-[10.5px] font-medium"
              style={
                dataSource === 'api'
                  ? {
                      backgroundColor: 'var(--gr-emerald-soft)',
                      borderColor: 'var(--gr-emerald-border)',
                      color: 'var(--gr-emerald)',
                    }
                  : {
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--gr-border)',
                      color: 'var(--gr-text-secondary)',
                    }
              }
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{
                  backgroundColor:
                    dataSource === 'api'
                      ? 'var(--gr-emerald)'
                      : 'var(--gr-text-muted)',
                }}
                aria-hidden="true"
              />
              <span>{dataSource === 'api' ? '实时接口' : '本地演示'}</span>
            </span>
          </div>
          <p className="text-[12px] leading-relaxed text-[var(--gr-text-secondary)]">
            基于历史执行日志与审计轨迹实时拟合估时偏差、24 小时精力节律与跨目标拖延热点。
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
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--gr-text-secondary)] transition-all hover:border-[var(--gr-border-strong)] hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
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
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--gr-accent)] px-3 py-1.5 text-[12px] font-semibold text-[var(--gr-on-accent)] shadow-[var(--gr-shadow-control)] transition-all hover:bg-[var(--gr-accent-hover)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isRunningPatrol && !prefersReducedMotion ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{isRunningPatrol ? '巡检中...' : '立刻巡检'}</span>
          </button>
        </div>
      </div>

      {/* Top Bento Grid: Optimism Ratio Calibrator + 24h Energy Curve */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Left: Personal Optimism Calibrator */}
        <div
          className={`${SURFACE_CARD_CLASS} flex flex-col justify-between gap-4 p-4 lg:col-span-5`}
        >
          <div className="space-y-3.5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--gr-text-secondary)]">
                  <Gauge className="h-3.5 w-3.5 text-[var(--gr-cyan)]" aria-hidden="true" />
                  <span>个人历史乐观系数仪</span>
                </div>
                <div className="mt-2 flex flex-wrap items-baseline gap-2.5">
                  <span
                    className="gr-v2-mono gr-nums text-[32px] font-semibold leading-none tracking-tight"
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
                    className="gr-v2-mono gr-nums rounded-[8px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--gr-text-secondary)]"
                  >
                    60m 预估 → {calibratedExampleMinutes}m
                  </motion.span>
                </div>
              </div>

              {/* Controlled / Uncontrolled Auto Calibration Switch */}
              <div className="flex flex-col items-end gap-1">
                <div className="flex items-center gap-2">
                  <span
                    id="cognitive-calibration-label"
                    className="text-[12px] font-medium text-[var(--gr-text)]"
                  >
                    自动校准开关
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={effectiveCalibration}
                    aria-labelledby="cognitive-calibration-label"
                    onClick={handleToggleCalibration}
                    className="relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors"
                    style={{
                      backgroundColor: effectiveCalibration
                        ? 'var(--gr-accent)'
                        : 'var(--bg-elevated)',
                      borderColor: effectiveCalibration
                        ? 'var(--gr-accent)'
                        : 'var(--gr-border-strong)',
                    }}
                  >
                    <span
                      aria-hidden="true"
                      className="pointer-events-none block h-4 w-4 rounded-full border shadow-[var(--gr-shadow-control)] transition-transform"
                      style={{
                        backgroundColor: effectiveCalibration
                          ? 'var(--gr-on-accent)'
                          : 'var(--gr-text-secondary)',
                        borderColor: 'transparent',
                        transform: effectiveCalibration ? 'translateX(22px)' : 'translateX(3px)',
                      }}
                    />
                  </button>
                </div>
                <span className="text-[11px] text-[var(--gr-text-muted)]">
                  {effectiveCalibration ? '已注入 CP-SAT 排期先验' : '已暂停 · 按原估时排布'}
                </span>
              </div>
            </div>

            <p className="rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-3 py-2 text-[12px] leading-relaxed text-[var(--gr-text-secondary)]">
              {describeOptimismRatio(profile.optimismRatio)}
            </p>

            {/* 30d Completion & >90m Deferral KPIs */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-3">
                <span className="text-[11px] text-[var(--gr-text-secondary)]">30 天完成率</span>
                <div className="gr-v2-mono gr-nums mt-1 text-[20px] font-semibold tracking-tight text-[var(--gr-emerald)]">
                  {completionPct}%
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--gr-border)]">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.min(100, Math.max(0, completionPct))}%`,
                      backgroundColor: 'var(--gr-emerald)',
                    }}
                  />
                </div>
              </div>

              <div className="rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-3">
                <span className="text-[11px] text-[var(--gr-text-secondary)]">
                  &gt;90m 任务顺延率
                </span>
                <div
                  className="gr-v2-mono gr-nums mt-1 text-[20px] font-semibold tracking-tight"
                  style={{
                    color: deferralPct >= 50 ? 'var(--gr-rose)' : 'var(--gr-amber)',
                  }}
                >
                  {deferralPct}%
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--gr-border)]">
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
          </div>

          {/* Category Calibration Bars */}
          <div className="space-y-2.5 border-t border-[var(--gr-border)] pt-3">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[12px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
                <Sliders className="h-3.5 w-3.5 text-[var(--gr-text-secondary)]" aria-hidden="true" />
                <span>分类别校准系数</span>
              </span>
              <span className="gr-v2-mono gr-nums text-[11px] text-[var(--gr-text-muted)]">
                基准 1.00x
              </span>
            </div>

            {profile.byCategory.length === 0 ? (
              <p className="rounded-[8px] border border-dashed border-[var(--gr-border-strong)] px-3 py-2.5 text-[11.5px] text-[var(--gr-text-secondary)]">
                完成更多带分类的执行日志后，将自动拟合各领域个人耗时系数。
              </p>
            ) : (
              <div className="space-y-2">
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
                            n={item.sampleCount}
                          </span>
                        </span>
                        <span
                          className="gr-v2-mono gr-nums font-semibold"
                          style={{ color: barColor }}
                        >
                          {item.optimismRatio.toFixed(2)}x
                        </span>
                      </div>
                      <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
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

        {/* Right: 24h Personal Energy Curve (ECharts) + Golden Windows */}
        <div
          className={`${SURFACE_CARD_CLASS} flex flex-col justify-between p-4 lg:col-span-7`}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 text-[13px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
                <Activity className="h-3.5 w-3.5 text-[var(--gr-cyan)]" aria-hidden="true" />
                <span>24 小时个人精力波形图</span>
              </div>
              <p className="mt-1 text-[12px] leading-relaxed text-[var(--gr-text-secondary)]">
                绿色高亮区域为 CP-SAT 优先排布高难度任务的黄金专注窗口
                {peakEnergyPoint
                  ? ` · 峰值 ${formatHourLabel(peakEnergyPoint.hour)}（${Math.round(peakEnergyPoint.score * 100)} 分）`
                  : ''}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5" aria-label="黄金时间窗列表">
              {profile.goldenWindows.map((win) => (
                <span
                  key={win}
                  className="gr-v2-mono gr-nums inline-flex items-center gap-1 rounded-[8px] border px-2 py-0.5 text-[11px] font-medium"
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
          </div>

          <div
            ref={chartContainerRef}
            className="mt-2 h-[236px] w-full"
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

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--gr-border)] pt-2.5 text-[11px] text-[var(--gr-text-secondary)]">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-[var(--gr-cyan)]" aria-hidden="true" />
              <span>光滑面积曲线：精力指数（0–100）</span>
            </span>
            <span className="gr-v2-mono gr-nums inline-flex items-center gap-1.5">
              <Target className="h-3.5 w-3.5 text-[var(--gr-emerald)]" aria-hidden="true" />
              <span>已识别 {profile.goldenWindows.length} 段黄金时间窗</span>
            </span>
          </div>
        </div>
      </div>

      {/* Bottom Bento Grid: Friction Candidates + Proactive Patrol Alerts */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Left: High-Friction Procrastination Candidates */}
        <div className={`${SURFACE_CARD_CLASS} flex flex-col p-4 lg:col-span-6`}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Flame className="h-4 w-4 text-[var(--gr-amber)]" aria-hidden="true" />
              <h3 className="text-[13px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
                高摩擦拖延预警
              </h3>
              <span className="gr-v2-mono gr-nums rounded-[8px] border border-[var(--gr-amber-border)] bg-[var(--gr-amber-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--gr-amber)]">
                {profile.frictionCandidates.length} 项
              </span>
            </div>
            <span className="text-[11px] text-[var(--gr-text-muted)]">微步粉碎 · 零阻力启动</span>
          </div>

          {profile.frictionCandidates.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center rounded-[10px] border border-dashed border-[var(--gr-border-strong)] px-4 py-8 text-center">
              <CheckCircle2 className="h-6 w-6 text-[var(--gr-emerald)]" aria-hidden="true" />
              <p className="mt-2 text-[12px] font-medium text-[var(--gr-text)]">暂无高摩擦拖延任务</p>
              <p className="mt-1 text-[11px] text-[var(--gr-text-secondary)]">
                当前任务颗粒度与推进节奏处于低阻力状态
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {profile.frictionCandidates.map((candidate) => {
                const breakResult = frictionResults[candidate.taskId];
                const isBreaking = breakingTaskId === candidate.taskId;
                const isCurrentGoal = Boolean(goalId && candidate.goalId === goalId);

                return (
                  <div
                    key={candidate.taskId}
                    className="rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-3.5 transition-colors hover:border-[var(--gr-border-strong)]"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2.5">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[13px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
                            {candidate.title}
                          </span>
                          {isCurrentGoal && (
                            <span className="rounded-[6px] border border-[var(--gr-cyan-border)] bg-[var(--gr-cyan-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--gr-accent-ink)]">
                              当前目标
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span
                            className="gr-v2-mono gr-nums rounded-[6px] border px-1.5 py-0.5 font-medium"
                            style={{
                              color: 'var(--gr-rose)',
                              backgroundColor: 'var(--gr-rose-soft)',
                              borderColor: 'var(--gr-rose-border)',
                            }}
                          >
                            顺延 {candidate.deferralCount} 次
                          </span>
                          <span className="gr-v2-mono gr-nums rounded-[6px] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--gr-text-secondary)]">
                            体量 {candidate.plannedMinutes} 分钟
                          </span>
                        </div>
                        <p className="text-[12px] leading-relaxed text-[var(--gr-text-secondary)]">
                          诊断：{candidate.reason}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleFrictionBreak(candidate)}
                        disabled={isBreaking}
                        className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[8px] border px-2.5 py-1.5 text-[12px] font-medium transition-all hover:bg-[var(--gr-surface-hover)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
                        style={{
                          color: 'var(--gr-accent-ink)',
                          backgroundColor: 'var(--gr-cyan-soft)',
                          borderColor: 'var(--gr-cyan-border)',
                        }}
                      >
                        <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{isBreaking ? '拆解中...' : '拆成 5 分钟微步'}</span>
                      </button>
                    </div>

                    <AnimatePresence initial={false}>
                      {breakResult && (
                        <motion.div
                          key={`steps-${candidate.taskId}`}
                          initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                          transition={{ duration: prefersReducedMotion ? 0.01 : 0.18 }}
                          className="mt-3 overflow-hidden rounded-[10px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)]"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gr-border)] bg-[var(--bg-elevated)] px-3 py-2">
                            <p className="text-[12px] font-medium text-[var(--gr-text)]">
                              {breakResult.diagnosis}
                            </p>
                            {breakResult.proposalId && (
                              <span className="gr-v2-mono gr-nums rounded-[6px] border border-[var(--gr-emerald-border)] bg-[var(--gr-emerald-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--gr-emerald)]">
                                待审提案 {breakResult.proposalId}
                              </span>
                            )}
                          </div>

                          <div className="p-3">
                            <ol className="ml-2 space-y-2.5 border-l border-[var(--gr-border-strong)] pl-3.5">
                              {breakResult.microSteps.map((step, index) => (
                                <li
                                  key={`${candidate.taskId}-step-${index}`}
                                  className="relative space-y-0.5 text-[12px]"
                                >
                                  <span
                                    aria-hidden="true"
                                    className="absolute -left-[19px] top-1.5 h-2 w-2 rounded-full ring-2 ring-[var(--bg-surface)]"
                                    style={{
                                      backgroundColor:
                                        index === 0 ? 'var(--gr-emerald)' : 'var(--gr-cyan)',
                                    }}
                                  />
                                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                                    <span className="font-medium text-[var(--gr-text)]">
                                      {index + 1}. {step.title}
                                    </span>
                                    <span className="gr-v2-mono gr-nums rounded-[6px] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--gr-accent-ink)]">
                                      {step.plannedMinutes} 分钟
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-[var(--gr-text-secondary)]">
                                    验收标准：{step.completionCriteria}
                                  </p>
                                </li>
                              ))}
                            </ol>

                            {onSuggestedAction && (
                              <div className="mt-3 flex justify-end border-t border-[var(--gr-border)] pt-2">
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
                                  className="inline-flex cursor-pointer items-center gap-1 rounded-[8px] px-2.5 py-1 text-[12px] font-medium text-[var(--gr-accent-ink)] transition-colors hover:bg-[var(--gr-cyan-soft)]"
                                >
                                  <span>同步至规划流审阅</span>
                                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            )}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Proactive Patrol Alerts Stream */}
        <div className={`${SURFACE_CARD_CLASS} flex flex-col p-4 lg:col-span-6`}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-[var(--gr-cyan)]" aria-hidden="true" />
              <h3 className="text-[13px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
                主动巡检告警流
              </h3>
              <span className="gr-v2-mono gr-nums rounded-[8px] border border-[var(--gr-cyan-border)] bg-[var(--gr-cyan-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--gr-accent-ink)]">
                待处理 {openAlerts.length}
              </span>
            </div>
            <span className="text-[11px] text-[var(--gr-text-muted)]">L2 仅通知 · 零静默改写</span>
          </div>

          {openAlerts.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center rounded-[10px] border border-dashed border-[var(--gr-border-strong)] px-4 py-8 text-center">
              <CheckCircle2 className="h-6 w-6 text-[var(--gr-emerald)]" aria-hidden="true" />
              <p className="mt-2 text-[12px] font-medium text-[var(--gr-text)]">
                当前无待处理告警，各目标节奏健康
              </p>
              <p className="mt-1 text-[11px] text-[var(--gr-text-secondary)]">
                可点击顶部「立刻巡检」随时触发零 Token 跨目标规则评估
              </p>
            </div>
          ) : (
            <div className="space-y-2.5" role="list" aria-label="主动巡检告警列表">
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
                      className="rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-3.5 transition-colors hover:border-[var(--gr-border-strong)]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className="inline-flex items-center gap-1 rounded-[8px] border px-2 py-0.5 text-[11px] font-medium"
                              style={{
                                color: severityStyle.colorVar,
                                backgroundColor: severityStyle.bgVar,
                                borderColor: severityStyle.borderVar,
                              }}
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
                            <span className="rounded-[6px] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--gr-text-secondary)]">
                              {ruleLabel}
                            </span>
                            <span className="gr-v2-mono gr-nums text-[10px] text-[var(--gr-text-muted)]">
                              {formatShortTimestamp(alert.createdAt)}
                            </span>
                          </div>

                          <h4 className="text-[13px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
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
                          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-[8px] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:border-[var(--gr-border-strong)] hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <X className="h-3 w-3" aria-hidden="true" />
                          <span>忽略</span>
                        </button>
                      </div>

                      <div className="mt-2.5 flex items-center justify-between border-t border-[var(--gr-border)] pt-2">
                        <span className="gr-v2-mono text-[11px] text-[var(--gr-text-muted)]">
                          规则：{alert.ruleCode}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleAlertAction(alert)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-[8px] px-2.5 py-1 text-[12px] font-medium text-[var(--gr-accent-ink)] transition-colors hover:bg-[var(--gr-cyan-soft)]"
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
