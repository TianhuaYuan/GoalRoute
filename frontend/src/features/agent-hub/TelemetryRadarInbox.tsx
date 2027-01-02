import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dayjs from 'dayjs';
import {
  CheckCircle2,
  Clock,
  Code2,
  Cpu,
  EyeOff,
  GitBranch,
  Inbox,
  Layers,
  Minus,
  Plus,
  Radar,
  RefreshCw,
  ShieldCheck,
  Webhook,
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { toast } from 'sonner';
import {
  confirmTelemetryRecord,
  getPendingTelemetry,
  simulateTelemetrySample,
  type PendingTelemetryDto,
  type TelemetrySource,
} from './api';

export interface TelemetryRadarInboxProps {
  goalId?: string | null;
  onLogConfirmed?: (recordId: string) => void;
}

type SimSource = 'github' | 'leetcode' | 'anki' | 'wakatime';
type FilterSource = 'ALL' | SimSource;
type ViewBucket = 'PENDING' | 'PROCESSED';

const SIM_SOURCES: ReadonlyArray<{
  id: SimSource;
  label: string;
  hint: string;
}> = [
  { id: 'github', label: 'GitHub', hint: '提交与 PR 编码活动' },
  { id: 'leetcode', label: 'LeetCode', hint: '算法题 AC 记录' },
  { id: 'anki', label: 'Anki', hint: '本地闪卡记忆复习' },
  { id: 'wakatime', label: 'WakaTime', hint: 'IDE 真实专注时长' },
];

const SOURCE_META: Record<
  TelemetrySource,
  {
    label: string;
    bgVar: string;
    fgVar: string;
    borderVar: string;
  }
> = {
  github: {
    label: 'GitHub',
    bgVar: 'var(--bg-elevated)',
    fgVar: 'var(--gr-text)',
    borderVar: 'var(--gr-border-strong)',
  },
  leetcode: {
    label: 'LeetCode',
    bgVar: 'var(--gr-amber-soft)',
    fgVar: 'var(--gr-amber)',
    borderVar: 'var(--gr-amber-border)',
  },
  anki: {
    label: 'Anki',
    bgVar: 'var(--gr-ai-soft)',
    fgVar: 'var(--gr-ai)',
    borderVar: 'var(--gr-ai-border)',
  },
  wakatime: {
    label: 'WakaTime',
    bgVar: 'var(--gr-cyan-soft)',
    fgVar: 'var(--gr-accent-ink)',
    borderVar: 'var(--gr-cyan-border)',
  },
  mcp: {
    label: 'MCP',
    bgVar: 'var(--gr-cyan-soft)',
    fgVar: 'var(--gr-accent-ink)',
    borderVar: 'var(--gr-cyan-border)',
  },
  webhook: {
    label: 'Webhook',
    bgVar: 'var(--bg-elevated)',
    fgVar: 'var(--gr-text-secondary)',
    borderVar: 'var(--gr-border-strong)',
  },
};

function renderSourceIcon(source: TelemetrySource, className = 'h-3.5 w-3.5') {
  switch (source) {
    case 'github':
      return <GitBranch className={className} aria-hidden="true" />;
    case 'leetcode':
      return <Code2 className={className} aria-hidden="true" />;
    case 'anki':
      return <Layers className={className} aria-hidden="true" />;
    case 'wakatime':
      return <Clock className={className} aria-hidden="true" />;
    case 'mcp':
      return <Cpu className={className} aria-hidden="true" />;
    case 'webhook':
    default:
      return <Webhook className={className} aria-hidden="true" />;
  }
}

function formatEventTime(iso: string): string {
  const parsed = dayjs(iso);
  if (!parsed.isValid()) return iso;
  return parsed.format('MM-DD HH:mm');
}

export function TelemetryRadarInbox({
  goalId = null,
  onLogConfirmed,
}: TelemetryRadarInboxProps) {
  const prefersReducedMotion = useReducedMotion();

  const [records, setRecords] = useState<PendingTelemetryDto[]>([]);
  const [dataSource, setDataSource] = useState<'api' | 'demo'>('demo');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const [filterSource, setFilterSource] = useState<FilterSource>('ALL');
  const [viewBucket, setViewBucket] = useState<ViewBucket>('PENDING');
  const [injectSource, setInjectSource] = useState<SimSource>('github');
  const [injecting, setInjecting] = useState(false);
  const [busyRecordIds, setBusyRecordIds] = useState<Record<string, boolean>>({});
  const [minutesDraft, setMinutesDraft] = useState<Record<string, number>>({});

  const unmountedRef = useRef(false);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
    };
  }, []);

  const syncRecordsFromResponse = useCallback((items: PendingTelemetryDto[]) => {
    setRecords(items);
    setMinutesDraft((prev) => {
      const next = { ...prev };
      for (const item of items) {
        if (next[item.recordId] === undefined) {
          next[item.recordId] = Math.max(1, item.observedMinutes);
        }
      }
      return next;
    });
  }, []);

  const loadRecords = useCallback(
    async (isManualRefresh = false) => {
      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setErrorText(null);
      try {
        const res = await getPendingTelemetry('ALL');
        if (unmountedRef.current) return;
        const items = res.data.items ?? [];
        syncRecordsFromResponse(items);
        setDataSource(res.source);
        if (isManualRefresh) {
          toast.success(
            res.source === 'api' ? '已刷新实时遥测暂存箱' : '已刷新本地演示暂存箱',
          );
        }
      } catch {
        if (unmountedRef.current) return;
        setErrorText('遥测暂存箱加载失败，请稍后重试。');
      } finally {
        if (!unmountedRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [syncRecordsFromResponse],
  );

  useEffect(() => {
    void loadRecords(false);
  }, [loadRecords]);

  const stats = useMemo(() => {
    let pending = 0;
    let confirmed = 0;
    let dismissed = 0;
    const pendingBySource: Record<SimSource, number> = {
      github: 0,
      leetcode: 0,
      anki: 0,
      wakatime: 0,
    };

    for (const item of records) {
      if (item.status === 'PENDING') {
        pending += 1;
        if (
          item.source === 'github' ||
          item.source === 'leetcode' ||
          item.source === 'anki' ||
          item.source === 'wakatime'
        ) {
          pendingBySource[item.source] += 1;
        }
      } else if (item.status === 'CONFIRMED') {
        confirmed += 1;
      } else if (item.status === 'DISMISSED') {
        dismissed += 1;
      }
    }

    return {
      pending,
      confirmed,
      dismissed,
      processed: confirmed + dismissed,
      pendingBySource,
    };
  }, [records]);

  const visibleRecords = useMemo(() => {
    return records.filter((item) => {
      const bucketMatch =
        viewBucket === 'PENDING'
          ? item.status === 'PENDING'
          : item.status !== 'PENDING';
      if (!bucketMatch) return false;
      if (filterSource === 'ALL') return true;
      return item.source === filterSource;
    });
  }, [records, viewBucket, filterSource]);

  const handleInjectSample = async () => {
    if (injecting) return;
    setInjecting(true);
    try {
      const res = await simulateTelemetrySample(injectSource, goalId);
      if (unmountedRef.current) return;
      const created = res.data;
      setDataSource(res.source);
      setRecords((prev) => [
        created,
        ...prev.filter((r) => r.recordId !== created.recordId),
      ]);
      setMinutesDraft((prev) => ({
        ...prev,
        [created.recordId]: Math.max(1, created.observedMinutes),
      }));
      setViewBucket('PENDING');
      if (filterSource !== 'ALL' && filterSource !== created.source) {
        setFilterSource('ALL');
      }
      const meta = SOURCE_META[created.source] ?? SOURCE_META.webhook;
      toast.success(`已安全暂存 ${meta.label} 事件「${created.title}」`);

      if (res.source === 'api') {
        void getPendingTelemetry('ALL')
          .then((fresh) => {
            if (unmountedRef.current || fresh.source !== 'api') return;
            syncRecordsFromResponse(fresh.data.items ?? []);
          })
          .catch(() => {
            // 后台强一致同步异常时保留本地最新条目
          });
      }
    } catch {
      toast.error('模拟遥测事件注入失败，请重试');
    } finally {
      if (!unmountedRef.current) {
        setInjecting(false);
      }
    }
  };

  const handleAdjustMinutes = (recordId: string, nextValue: number) => {
    const clamped = Math.max(1, Math.min(600, Math.round(nextValue)));
    setMinutesDraft((prev) => ({ ...prev, [recordId]: clamped }));
  };

  const handleAction = async (
    item: PendingTelemetryDto,
    action: 'confirm_log' | 'dismiss',
  ) => {
    if (busyRecordIds[item.recordId]) return;
    const minutes = Math.max(
      1,
      minutesDraft[item.recordId] ?? item.observedMinutes,
    );

    setBusyRecordIds((prev) => ({ ...prev, [item.recordId]: true }));
    try {
      const res = await confirmTelemetryRecord(item.recordId, {
        action,
        taskId: item.taskId,
        minutes: action === 'confirm_log' ? minutes : undefined,
      });
      if (unmountedRef.current) return;
      const updated: PendingTelemetryDto = {
        ...item,
        ...res.data,
        status: action === 'confirm_log' ? 'CONFIRMED' : 'DISMISSED',
        observedMinutes:
          action === 'confirm_log' ? minutes : item.observedMinutes,
      };
      setDataSource(res.source);
      setRecords((prev) =>
        prev.map((r) => (r.recordId === item.recordId ? updated : r)),
      );
      if (action === 'confirm_log') {
        toast.success(`已确认入账 ${minutes} 分钟：${item.title}`);
        onLogConfirmed?.(item.recordId);
      } else {
        toast.info(`已忽略暂存事件：${item.title}`);
      }

      if (res.source === 'api') {
        void getPendingTelemetry('ALL')
          .then((fresh) => {
            if (unmountedRef.current || fresh.source !== 'api') return;
            syncRecordsFromResponse(fresh.data.items ?? []);
          })
          .catch(() => {
            // 静默忽略后台刷新失败
          });
      }
    } catch {
      toast.error(
        action === 'confirm_log'
          ? '确认入账失败，请重试'
          : '忽略事件失败，请重试',
      );
    } finally {
      if (!unmountedRef.current) {
        setBusyRecordIds((prev) => {
          const next = { ...prev };
          delete next[item.recordId];
          return next;
        });
      }
    }
  };

  const selectedSourceLabel =
    SIM_SOURCES.find((s) => s.id === injectSource)?.label ?? 'GitHub';

  return (
    <section
      aria-label="GRTP-v1 外部遥测雷达暂存箱"
      className="flex flex-col gap-4 text-[var(--gr-text)]"
    >
      {/* 顶部安全护栏横幅 */}
      <div
        role="region"
        aria-label="GRTP-v1 安全暂存隔离声明"
        className="rounded-[14px] border border-[var(--gr-emerald-border)] bg-[var(--gr-emerald-soft)] px-4 py-3.5"
        style={{ boxShadow: 'var(--gr-shadow-card)' }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <span
              className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--gr-r-md)] border"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--gr-emerald-border)',
                color: 'var(--gr-emerald)',
              }}
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[14px] font-semibold tracking-[-0.015em] text-[var(--gr-text)]">
                  安全暂存，不静默污染当前计划
                </h3>
                <span
                  className="gr-v2-mono rounded-[var(--gr-r-full)] border px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.04em]"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--gr-emerald-border)',
                    color: 'var(--gr-emerald)',
                  }}
                >
                  GRTP-v1 隔离箱
                </span>
                <span
                  className="inline-flex items-center gap-1.5 rounded-[var(--gr-r-full)] border px-2 py-0.5 text-[10.5px] font-medium"
                  style={
                    dataSource === 'api'
                      ? {
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--gr-emerald-border)',
                          color: 'var(--gr-emerald)',
                        }
                      : {
                          backgroundColor: 'var(--bg-surface)',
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
                外部 GitHub、LeetCode、Anki 与 WakaTime 遥测事件仅落入暂存箱，绝不静默改写执行日志或推进计划版本；经您核对时长并点击「确认入账」后才会落库。
              </p>
            </div>
          </div>

          {/* 统计指标胶囊 */}
          <div className="flex shrink-0 items-center gap-2">
            <div
              className="rounded-[var(--gr-r-md)] border px-2.5 py-1.5 text-right"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--gr-border)',
              }}
            >
              <div className="text-[10px] font-medium tracking-[0.03em] text-[var(--gr-text-muted)]">
                待确认
              </div>
              <div className="gr-v2-nums text-[15px] font-semibold leading-tight text-[var(--gr-text)]">
                {stats.pending}
              </div>
            </div>
            <div
              className="rounded-[var(--gr-r-md)] border px-2.5 py-1.5 text-right"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--gr-border)',
              }}
            >
              <div className="text-[10px] font-medium tracking-[0.03em] text-[var(--gr-text-muted)]">
                已入账
              </div>
              <div
                className="gr-v2-nums text-[15px] font-semibold leading-tight"
                style={{ color: 'var(--gr-emerald)' }}
              >
                {stats.confirmed}
              </div>
            </div>
            <div
              className="rounded-[var(--gr-r-md)] border px-2.5 py-1.5 text-right"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--gr-border)',
              }}
            >
              <div className="text-[10px] font-medium tracking-[0.03em] text-[var(--gr-text-muted)]">
                已忽略
              </div>
              <div className="gr-v2-nums text-[15px] font-semibold leading-tight text-[var(--gr-text-secondary)]">
                {stats.dismissed}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 模拟注入工具条 */}
      <div
        className="rounded-[14px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-4 transition-colors hover:border-[var(--gr-border-strong)]"
        style={{ boxShadow: 'var(--gr-shadow-card)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Radar
                className="h-4 w-4 text-[var(--gr-cyan)]"
                aria-hidden="true"
              />
              <span className="text-[13px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
                外部遥测模拟投递台
              </span>
              <span className="text-[11px] text-[var(--gr-text-muted)]">
                选择数据源后一键注入待审事件
              </span>
            </div>

            <div
              role="radiogroup"
              aria-label="选择模拟注入的外部事件来源"
              className="flex flex-wrap items-center gap-1.5"
            >
              {SIM_SOURCES.map((src) => {
                const selected = injectSource === src.id;
                return (
                  <button
                    key={src.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setInjectSource(src.id)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--gr-r-full)] border px-2.5 py-1 text-[12px] font-medium transition-all duration-150 active:scale-[0.98]"
                    style={{
                      backgroundColor: selected
                        ? 'var(--gr-cyan-soft)'
                        : 'var(--bg-elevated)',
                      borderColor: selected
                        ? 'var(--gr-cyan-border)'
                        : 'var(--gr-border)',
                      color: selected
                        ? 'var(--gr-accent-ink)'
                        : 'var(--gr-text-secondary)',
                    }}
                  >
                    {renderSourceIcon(src.id, 'h-3.5 w-3.5')}
                    <span>{src.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={injecting}
              onClick={() => void handleInjectSample()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--gr-r-md)] px-3.5 py-2 text-[13px] font-semibold transition-all duration-150 hover:opacity-95 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
              style={{
                backgroundColor: 'var(--gr-accent)',
                color: 'var(--gr-on-accent)',
                boxShadow: 'var(--gr-shadow-control)',
              }}
            >
              <Zap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {injecting
                  ? '正在注入事件...'
                  : `模拟注入一条 ${selectedSourceLabel} 事件`}
              </span>
            </button>

            <button
              type="button"
              aria-label="刷新暂存箱"
              disabled={loading || refreshing}
              onClick={() => void loadRecords(true)}
              className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-[var(--gr-r-md)] border px-3 text-[12px] font-medium text-[var(--gr-text-secondary)] transition-all hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--gr-border)',
              }}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${(loading || refreshing) && !prefersReducedMotion ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>刷新</span>
            </button>
          </div>
        </div>
      </div>

      {/* 来源筛选与队列视图切换 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div
          role="tablist"
          aria-label="按遥测来源筛选"
          className="inline-flex flex-wrap items-center gap-1 rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={filterSource === 'ALL'}
            onClick={() => setFilterSource('ALL')}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border px-2.5 py-1 text-[12px] font-medium transition-all active:scale-[0.98]"
            style={{
              backgroundColor:
                filterSource === 'ALL' ? 'var(--bg-surface)' : 'transparent',
              borderColor:
                filterSource === 'ALL'
                  ? 'var(--gr-border-strong)'
                  : 'transparent',
              color:
                filterSource === 'ALL' ? 'var(--gr-text)' : 'var(--gr-ink-2)',
              boxShadow:
                filterSource === 'ALL' ? 'var(--gr-shadow-card)' : 'none',
            }}
          >
            <Inbox className="h-3.5 w-3.5" aria-hidden="true" />
            <span>全部</span>
            <span className="gr-v2-nums rounded-[var(--gr-r-full)] bg-[var(--gr-surface-hover)] px-1.5 py-0.5 text-[10.5px] text-[var(--gr-text-secondary)]">
              {stats.pending}
            </span>
          </button>

          {SIM_SOURCES.map((src) => {
            const active = filterSource === src.id;
            const count = stats.pendingBySource[src.id];
            return (
              <button
                key={src.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilterSource(src.id)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border px-2.5 py-1 text-[12px] font-medium transition-all active:scale-[0.98]"
                style={{
                  backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                  borderColor: active ? 'var(--gr-border-strong)' : 'transparent',
                  color: active ? 'var(--gr-text)' : 'var(--gr-ink-2)',
                  boxShadow: active ? 'var(--gr-shadow-card)' : 'none',
                }}
              >
                {renderSourceIcon(src.id, 'h-3.5 w-3.5')}
                <span>{src.label}</span>
                <span className="gr-v2-nums rounded-[var(--gr-r-full)] bg-[var(--gr-surface-hover)] px-1.5 py-0.5 text-[10.5px] text-[var(--gr-text-secondary)]">
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div
          role="tablist"
          aria-label="切换待确认与已处理遥测队列"
          className="inline-flex items-center rounded-[10px] border p-1"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--gr-border)',
          }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewBucket === 'PENDING'}
            onClick={() => setViewBucket('PENDING')}
            className="gr-v2-nums cursor-pointer rounded-[8px] border px-2.5 py-1 text-[12px] font-medium transition-all"
            style={{
              backgroundColor:
                viewBucket === 'PENDING' ? 'var(--bg-surface)' : 'transparent',
              borderColor:
                viewBucket === 'PENDING'
                  ? 'var(--gr-border-strong)'
                  : 'transparent',
              color:
                viewBucket === 'PENDING'
                  ? 'var(--gr-text)'
                  : 'var(--gr-ink-2)',
              boxShadow:
                viewBucket === 'PENDING' ? 'var(--gr-shadow-card)' : 'none',
            }}
          >
            待确认 ({stats.pending})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewBucket === 'PROCESSED'}
            onClick={() => setViewBucket('PROCESSED')}
            className="gr-v2-nums cursor-pointer rounded-[8px] border px-2.5 py-1 text-[12px] font-medium transition-all"
            style={{
              backgroundColor:
                viewBucket === 'PROCESSED' ? 'var(--bg-surface)' : 'transparent',
              borderColor:
                viewBucket === 'PROCESSED'
                  ? 'var(--gr-border-strong)'
                  : 'transparent',
              color:
                viewBucket === 'PROCESSED'
                  ? 'var(--gr-text)'
                  : 'var(--gr-ink-2)',
              boxShadow:
                viewBucket === 'PROCESSED' ? 'var(--gr-shadow-card)' : 'none',
            }}
          >
            已处理 ({stats.processed})
          </button>
        </div>
      </div>

      {/* 事件列表 */}
      {errorText ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-[var(--gr-r-lg)] border px-4 py-3 text-[13px]"
          style={{
            backgroundColor: 'var(--gr-danger-soft)',
            borderColor: 'var(--gr-danger-border)',
            color: 'var(--gr-danger)',
          }}
        >
          <span>{errorText}</span>
          <button
            type="button"
            onClick={() => void loadRecords(false)}
            className="cursor-pointer rounded-[var(--gr-r-sm)] border px-2.5 py-1 text-[12px] font-medium"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--gr-danger-border)',
              color: 'var(--gr-text)',
            }}
          >
            重新加载
          </button>
        </div>
      ) : loading && records.length === 0 ? (
        <div className="space-y-2.5" aria-busy="true" aria-label="加载遥测记录">
          {[0, 1].map((idx) => (
            <div
              key={idx}
              className="h-24 animate-pulse rounded-[var(--gr-r-xl)] border"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--gr-border)',
              }}
            />
          ))}
        </div>
      ) : visibleRecords.length === 0 ? (
        <div
          className="flex flex-col items-center justify-center rounded-[var(--gr-r-xl)] border border-dashed px-6 py-10 text-center"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--gr-border-strong)',
          }}
        >
          <span
            className="flex h-10 w-10 items-center justify-center rounded-[var(--gr-r-lg)] border"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--gr-border)',
              color: 'var(--gr-text-muted)',
            }}
          >
            <Inbox className="h-5 w-5" aria-hidden="true" />
          </span>
          <p className="mt-3 text-[13.5px] font-semibold text-[var(--gr-text)]">
            {viewBucket === 'PENDING'
              ? '当前筛选下没有待确认的遥测事件'
              : '还没有已处理的遥测记录'}
          </p>
          <p className="mt-1 max-w-md text-[12px] text-[var(--gr-text-secondary)]">
            {viewBucket === 'PENDING'
              ? '你可以点击上方「模拟注入」按钮演练 GitHub、LeetCode、Anki 或 WakaTime 事件入箱。'
              : '确认入账或忽略后的外部事件会归档展示在这里，方便回溯核对。'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          <AnimatePresence initial={false}>
            {visibleRecords.map((item) => {
              const meta = SOURCE_META[item.source] ?? SOURCE_META.webhook;
              const isPending = item.status === 'PENDING';
              const isBusy = Boolean(busyRecordIds[item.recordId]);
              const currentMinutes =
                minutesDraft[item.recordId] ?? item.observedMinutes;

              return (
                <motion.article
                  key={item.recordId}
                  layout={!prefersReducedMotion}
                  initial={
                    prefersReducedMotion
                      ? { opacity: 1 }
                      : { opacity: 0, y: -12, scale: 0.985 }
                  }
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={
                    prefersReducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, x: 18, scale: 0.98 }
                  }
                  transition={
                    prefersReducedMotion
                      ? { duration: 0 }
                      : { duration: 0.22, ease: [0.22, 1, 0.36, 1] }
                  }
                  className="rounded-[14px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-4 transition-colors hover:border-[var(--gr-border-strong)]"
                  style={{ boxShadow: 'var(--gr-shadow-card)' }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="inline-flex items-center gap-1 rounded-[var(--gr-r-full)] border px-2 py-0.5 text-[11px] font-medium"
                          style={{
                            backgroundColor: meta.bgVar,
                            borderColor: meta.borderVar,
                            color: meta.fgVar,
                          }}
                        >
                          {renderSourceIcon(item.source, 'h-3 w-3')}
                          <span>{meta.label}</span>
                        </span>

                        {item.status === 'PENDING' ? (
                          <span
                            className="rounded-[var(--gr-r-full)] border px-2 py-0.5 text-[11px] font-medium"
                            style={{
                              backgroundColor: 'var(--gr-amber-soft)',
                              borderColor: 'var(--gr-amber-border)',
                              color: 'var(--gr-amber)',
                            }}
                          >
                            待确认暂存
                          </span>
                        ) : item.status === 'CONFIRMED' ? (
                          <span
                            className="inline-flex items-center gap-1 rounded-[var(--gr-r-full)] border px-2 py-0.5 text-[11px] font-medium"
                            style={{
                              backgroundColor: 'var(--gr-emerald-soft)',
                              borderColor: 'var(--gr-emerald-border)',
                              color: 'var(--gr-emerald)',
                            }}
                          >
                            <CheckCircle2
                              className="h-3 w-3"
                              aria-hidden="true"
                            />
                            <span>已确认入账</span>
                          </span>
                        ) : (
                          <span
                            className="rounded-[var(--gr-r-full)] border px-2 py-0.5 text-[11px] font-medium"
                            style={{
                              backgroundColor: 'var(--bg-elevated)',
                              borderColor: 'var(--gr-border)',
                              color: 'var(--gr-text-secondary)',
                            }}
                          >
                            已忽略
                          </span>
                        )}

                        <span className="gr-v2-mono gr-nums text-[11px] text-[var(--gr-text-muted)]">
                          {formatEventTime(item.createdAt)}
                        </span>

                        {item.taskId ? (
                          <span
                            className="gr-v2-mono rounded-[var(--gr-r-xs)] border px-1.5 py-0.5 text-[10.5px] text-[var(--gr-text-secondary)]"
                            style={{
                              backgroundColor: 'var(--bg-elevated)',
                              borderColor: 'var(--gr-border)',
                            }}
                          >
                            关联任务 {item.taskId}
                          </span>
                        ) : null}
                      </div>

                      <h4 className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
                        {item.title}
                      </h4>
                      {item.summary ? (
                        <p className="text-[12.5px] leading-relaxed text-[var(--gr-text-secondary)]">
                          {item.summary}
                        </p>
                      ) : null}
                    </div>

                    {/* 右侧时长微调与动作 */}
                    <div className="flex flex-col items-end gap-2.5 sm:shrink-0">
                      {isPending ? (
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-medium text-[var(--gr-text-secondary)]">
                            观测时长
                          </span>
                          <div
                            className="inline-flex items-center rounded-[var(--gr-r-md)] border p-0.5"
                            style={{
                              backgroundColor: 'var(--bg-elevated)',
                              borderColor: 'var(--gr-border-strong)',
                            }}
                          >
                            <button
                              type="button"
                              aria-label={`减少 ${item.title} 观测时长 5 分钟`}
                              disabled={isBusy || currentMinutes <= 5}
                              onClick={() =>
                                handleAdjustMinutes(
                                  item.recordId,
                                  currentMinutes - 5,
                                )
                              }
                              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[var(--gr-r-xs)] text-[var(--gr-text-secondary)] hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <Minus className="h-3 w-3" aria-hidden="true" />
                            </button>
                            <input
                              type="number"
                              min={1}
                              max={600}
                              value={currentMinutes}
                              disabled={isBusy}
                              aria-label={`${item.title} 观测时长（分钟）`}
                              onChange={(e) => {
                                const parsed = Number(e.target.value);
                                if (!Number.isNaN(parsed)) {
                                  handleAdjustMinutes(item.recordId, parsed);
                                }
                              }}
                              className="gr-v2-nums w-11 bg-transparent text-center text-[12.5px] font-semibold text-[var(--gr-text)] focus:outline-none"
                            />
                            <span className="pr-1 text-[11px] text-[var(--gr-text-secondary)]">
                              分钟
                            </span>
                            <button
                              type="button"
                              aria-label={`增加 ${item.title} 观测时长 5 分钟`}
                              disabled={isBusy || currentMinutes >= 600}
                              onClick={() =>
                                handleAdjustMinutes(
                                  item.recordId,
                                  currentMinutes + 5,
                                )
                              }
                              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[var(--gr-r-xs)] text-[var(--gr-text-secondary)] hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <Plus className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <span
                          className="gr-v2-nums inline-flex items-center gap-1 rounded-[var(--gr-r-md)] border px-2.5 py-1 text-[12px] font-medium"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--gr-border)',
                            color: 'var(--gr-text-secondary)',
                          }}
                        >
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{item.observedMinutes} 分钟</span>
                        </span>
                      )}

                      {isPending ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleAction(item, 'dismiss')}
                            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[12px] font-medium text-[var(--gr-text-secondary)] transition-all hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <EyeOff
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            <span>忽略</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleAction(item, 'confirm_log')}
                            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--gr-r-md)] px-3 py-1.5 text-[12px] font-semibold transition-all hover:opacity-95 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                            style={{
                              backgroundColor: 'var(--gr-accent)',
                              color: 'var(--gr-on-accent)',
                              boxShadow: 'var(--gr-shadow-control)',
                            }}
                          >
                            <CheckCircle2
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            <span>{isBusy ? '处理中...' : '确认入账'}</span>
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </motion.article>
              );
            })}
          </AnimatePresence>
        </div>
      )}
    </section>
  );
}
