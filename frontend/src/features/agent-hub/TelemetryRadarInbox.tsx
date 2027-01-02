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
}> = [
  { id: 'github', label: 'GitHub' },
  { id: 'leetcode', label: 'LeetCode' },
  { id: 'anki', label: 'Anki' },
  { id: 'wakatime', label: 'WakaTime' },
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

function readXrayMode(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.dataset.xray === 'true';
}

function useXrayMode(): boolean {
  const [xray, setXray] = useState<boolean>(() => readXrayMode());

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const sync = () => setXray(readXrayMode());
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
  const xrayMode = useXrayMode();

  const [records, setRecords] = useState<PendingTelemetryDto[]>([]);
  const [dataSource, setDataSource] = useState<'api' | 'demo'>('demo');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const [filterSource, setFilterSource] = useState<FilterSource>('ALL');
  const [viewBucket, setViewBucket] = useState<ViewBucket>('PENDING');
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
            res.source === 'api'
              ? '已刷新实时外部进展收件箱'
              : '已刷新本地演示收件箱',
          );
        }
      } catch {
        if (unmountedRef.current) return;
        setErrorText('外部进展收件箱加载失败，请稍后重试。');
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

  const targetSimSource: SimSource =
    filterSource === 'ALL' ? 'github' : filterSource;
  const targetSimLabel =
    SIM_SOURCES.find((s) => s.id === targetSimSource)?.label ?? 'GitHub';

  const handleInjectSample = async () => {
    if (injecting) return;
    setInjecting(true);
    try {
      const res = await simulateTelemetrySample(targetSimSource, goalId);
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
      const meta = SOURCE_META[created.source] ?? SOURCE_META.webhook;
      toast.success(`已收到 ${meta.label} 进展「${created.title}」，确认后再入账`);

      if (res.source === 'api') {
        void getPendingTelemetry('ALL')
          .then((fresh) => {
            if (unmountedRef.current || fresh.source !== 'api') return;
            syncRecordsFromResponse(fresh.data.items ?? []);
          })
          .catch(() => {
            // 静默忽略后台强一致同步异常
          });
      }
    } catch {
      toast.error('模拟收到进展失败，请稍后重试');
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
        toast.info(`已忽略这条记录：${item.title}`);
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
          : '忽略记录失败，请重试',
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

  return (
    <section
      aria-label="外部进展收件箱"
      className="flex flex-col space-y-5 text-[var(--gr-text)]"
    >
      {/* 极简平铺标题行（无厚套娃横幅盒） */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <ShieldCheck
                className="h-4 w-4 shrink-0 text-[var(--gr-emerald)]"
                aria-hidden="true"
              />
              <h3 className="text-[15px] font-semibold tracking-[-0.015em] text-[var(--gr-text)]">
                外部进展收件箱 · 先确认再入账，不会偷偷改乱计划
              </h3>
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
            <p className="text-[12.5px] text-[var(--gr-text-secondary)]">
              来自 GitHub、LeetCode、Anki 与 WakaTime 的活动会先停在这里等你核对时长，点「确认入账」后才记入学习记录。
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <div className="gr-v2-nums hidden items-center gap-2 text-[12px] text-[var(--gr-text-secondary)] sm:flex">
              <span>待确认 {stats.pending}</span>
              <span className="text-[var(--gr-border-strong)]">·</span>
              <span style={{ color: 'var(--gr-emerald)' }}>
                已入账 {stats.confirmed}
              </span>
            </div>

            <button
              type="button"
              aria-label="刷新暂存箱"
              disabled={loading || refreshing}
              onClick={() => void loadRecords(true)}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-transparent px-2.5 text-[12px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${(loading || refreshing) && !prefersReducedMotion ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>刷新</span>
            </button>
          </div>
        </div>

        {xrayMode ? (
          <div
            data-testid="telemetry-xray-bar"
            className="gr-v2-mono flex flex-wrap items-center gap-3 rounded-[8px] border border-dashed border-[var(--gr-cyan-border)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[11px] text-[var(--gr-text-secondary)]"
          >
            <span className="font-semibold text-[var(--gr-accent-ink)]">
              GRTP-v1 安全暂存隔离箱
            </span>
            <span>pending={stats.pending}</span>
            <span>confirmed={stats.confirmed}</span>
            <span>dismissed={stats.dismissed}</span>
            <span>endpoint=/api/v1/telemetry/pending</span>
          </div>
        ) : null}
      </div>

      {/* 单行清爽控制条（合并状态分段 + 来源筛选 + 模拟收到一条进展，彻底告别两行 Tab 误触） */}
      <div
        data-testid="telemetry-single-control-bar"
        className="flex flex-wrap items-center justify-between gap-2.5 border-y border-[var(--gr-border)] py-3"
      >
        <div className="flex flex-wrap items-center gap-3">
          {/* 左侧极简状态分段 */}
          <div
            role="tablist"
            aria-label="切换收件箱状态队列"
            className="inline-flex items-center rounded-[9px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewBucket === 'PENDING'}
              onClick={() => setViewBucket('PENDING')}
              className="gr-v2-nums cursor-pointer rounded-[7px] border px-2.5 py-1 text-[12px] font-medium transition-all"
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
              className="gr-v2-nums cursor-pointer rounded-[7px] border px-2.5 py-1 text-[12px] font-medium transition-all"
              style={{
                backgroundColor:
                  viewBucket === 'PROCESSED'
                    ? 'var(--bg-surface)'
                    : 'transparent',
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

          <span
            className="hidden h-4 w-px bg-[var(--gr-border)] md:inline-block"
            aria-hidden="true"
          />

          {/* 右侧轻量来源筛选胶囊（同一行弹性排布） */}
          <div
            role="group"
            aria-label="按来源筛选外部进展"
            className="flex flex-wrap items-center gap-1"
          >
            <button
              type="button"
              aria-pressed={filterSource === 'ALL'}
              onClick={() => setFilterSource('ALL')}
              className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--gr-r-full)] border px-2.5 py-1 text-[11.5px] font-medium transition-colors active:scale-[0.98]"
              style={{
                backgroundColor:
                  filterSource === 'ALL' ? 'var(--bg-surface)' : 'transparent',
                borderColor:
                  filterSource === 'ALL'
                    ? 'var(--gr-border-strong)'
                    : 'transparent',
                color:
                  filterSource === 'ALL'
                    ? 'var(--gr-text)'
                    : 'var(--gr-text-secondary)',
              }}
            >
              <span>全部</span>
            </button>

            {SIM_SOURCES.map((src) => {
              const active = filterSource === src.id;
              const count = stats.pendingBySource[src.id];
              return (
                <button
                  key={src.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilterSource(src.id)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--gr-r-full)] border px-2.5 py-1 text-[11.5px] font-medium transition-colors active:scale-[0.98]"
                  style={{
                    backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                    borderColor: active
                      ? 'var(--gr-border-strong)'
                      : 'transparent',
                    color: active
                      ? 'var(--gr-text)'
                      : 'var(--gr-text-secondary)',
                  }}
                >
                  {renderSourceIcon(src.id, 'h-3 w-3')}
                  <span>{src.label}</span>
                  {count > 0 ? (
                    <span className="gr-v2-nums text-[10.5px] text-[var(--gr-text-muted)]">
                      {count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        {/* 清晰单键：模拟收到一条进展 */}
        <button
          type="button"
          disabled={injecting}
          onClick={() => void handleInjectSample()}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--gr-text)] px-3 py-1.5 text-[12px] font-semibold text-[var(--gr-bg)] transition-opacity hover:opacity-90 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-55"
        >
          <Zap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            {injecting
              ? '正在接收...'
              : filterSource === 'ALL'
                ? '模拟收到一条进展'
                : `模拟收到 ${targetSimLabel} 进展`}
          </span>
        </button>
      </div>

      {/* 事件列表（平铺 1px 细线分隔，零三层嵌套盒） */}
      {errorText ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-[10px] border px-4 py-3 text-[13px]"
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
            className="cursor-pointer rounded-[8px] border border-[var(--gr-danger-border)] bg-[var(--bg-surface)] px-2.5 py-1 text-[12px] font-medium text-[var(--gr-text)]"
          >
            重新加载
          </button>
        </div>
      ) : loading && records.length === 0 ? (
        <div className="space-y-3" aria-busy="true" aria-label="加载外部进展">
          {[0, 1].map((idx) => (
            <div
              key={idx}
              className="h-20 animate-pulse rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-elevated)]"
            />
          ))}
        </div>
      ) : visibleRecords.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-[10px] border border-dashed border-[var(--gr-border-strong)] px-6 py-10 text-center">
          <Inbox
            className="h-6 w-6 text-[var(--gr-text-muted)]"
            aria-hidden="true"
          />
          <p className="mt-3 text-[13.5px] font-semibold text-[var(--gr-text)]">
            {viewBucket === 'PENDING'
              ? '当前筛选下没有待确认的外部进展'
              : '还没有已处理的进展记录'}
          </p>
          <p className="mt-1 max-w-md text-[12px] text-[var(--gr-text-secondary)]">
            {viewBucket === 'PENDING'
              ? '点击右上角「模拟收到一条进展」可立即演练外部工具同步进来后的确认入账流程。'
              : '确认入账或忽略后的记录会留在这里，方便随时回看。'}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[var(--gr-border)]">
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
                      : { opacity: 0, y: -8 }
                  }
                  animate={{ opacity: 1, y: 0 }}
                  exit={
                    prefersReducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, x: 14 }
                  }
                  transition={
                    prefersReducedMotion
                      ? { duration: 0 }
                      : { duration: 0.2, ease: [0.22, 1, 0.36, 1] }
                  }
                  className="py-4 transition-colors first:pt-1"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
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
                            待确认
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
                      </div>

                      <h4 className="text-[13.5px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
                        {item.title}
                      </h4>
                      {item.summary ? (
                        <p className="text-[12.5px] leading-relaxed text-[var(--gr-text-secondary)]">
                          {item.summary}
                        </p>
                      ) : null}

                      {xrayMode ? (
                        <p className="gr-v2-mono text-[10.5px] text-[var(--gr-text-muted)]">
                          GRTP-v1 · recordId={item.recordId} · source={item.source} · taskId={item.taskId ?? 'null'}
                        </p>
                      ) : null}
                    </div>

                    {/* 右侧时长微调与动作 */}
                    <div className="flex flex-col items-end gap-2.5 sm:shrink-0">
                      {isPending ? (
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-medium text-[var(--gr-text-secondary)]">
                            投入时长
                          </span>
                          <div className="inline-flex items-center rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] p-0.5">
                            <button
                              type="button"
                              aria-label={`减少 ${item.title} 投入时长 5 分钟`}
                              disabled={isBusy || currentMinutes <= 5}
                              onClick={() =>
                                handleAdjustMinutes(
                                  item.recordId,
                                  currentMinutes - 5,
                                )
                              }
                              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] text-[var(--gr-text-secondary)] hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <Minus className="h-3 w-3" aria-hidden="true" />
                            </button>
                            <input
                              type="number"
                              min={1}
                              max={600}
                              value={currentMinutes}
                              disabled={isBusy}
                              aria-label={`${item.title} 投入时长（分钟）`}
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
                              aria-label={`增加 ${item.title} 投入时长 5 分钟`}
                              disabled={isBusy || currentMinutes >= 600}
                              onClick={() =>
                                handleAdjustMinutes(
                                  item.recordId,
                                  currentMinutes + 5,
                                )
                              }
                              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] text-[var(--gr-text-secondary)] hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <Plus className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <span className="gr-v2-nums inline-flex items-center gap-1 rounded-[7px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[12px] font-medium text-[var(--gr-text-secondary)]">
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
                            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-transparent px-3 py-1.5 text-[12px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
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
                            onClick={() =>
                              void handleAction(item, 'confirm_log')
                            }
                            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--gr-text)] px-3 py-1.5 text-[12px] font-semibold text-[var(--gr-bg)] transition-opacity hover:opacity-90 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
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
