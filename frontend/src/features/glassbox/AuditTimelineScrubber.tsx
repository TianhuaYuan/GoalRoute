import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { clsx, type ClassValue } from 'clsx';
import dayjs from 'dayjs';
import { AnimatePresence, motion } from 'motion/react';
import { twMerge } from 'tailwind-merge';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  History,
  Loader2,
  Lock,
  RotateCcw,
  ShieldCheck,
  User,
  XCircle,
} from 'lucide-react';
import {
  GlassboxConflictError,
  GlassboxValidationError,
  createRollbackProposal,
  getGoalTimeline,
  getTimelineSnapshot,
} from './api';
import type {
  GlassboxProposalDto,
  GoalTimelineResponse,
  TaskStatus,
  TimelineFrame,
  TimelineSnapshotResponse,
  TimelineSnapshotTask,
} from './types';

function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export interface AuditTimelineScrubberProps {
  goalId?: string;
  demoMode?: boolean;
  xray?: boolean;
  onRollbackProposalCreated?: (proposal: GlassboxProposalDto) => void;
  onTimelineLoaded?: (timeline: GoalTimelineResponse) => void;
  className?: string;
}

function getTaskStatusMeta(status: TaskStatus): {
  label: string;
  badgeClass: string;
} {
  switch (status) {
    case 'COMPLETED':
      return {
        label: '已完成',
        badgeClass:
          'border-[color-mix(in_oklab,var(--gb-emerald)_36%,transparent)] bg-[var(--gb-emerald-soft)] text-[var(--gb-emerald)]',
      };
    case 'IN_PROGRESS':
      return {
        label: '进行中',
        badgeClass:
          'border-[color-mix(in_oklab,var(--gb-cyan)_36%,transparent)] bg-[var(--gb-cyan-soft)] text-[var(--gb-cyan)]',
      };
    case 'BLOCKED':
      return {
        label: '阻塞',
        badgeClass:
          'border-[color-mix(in_oklab,var(--gb-crimson)_40%,transparent)] bg-[var(--gb-crimson-soft)] text-[var(--gb-crimson)]',
      };
    case 'TODO':
    default:
      return {
        label: '待办',
        badgeClass:
          'border-[var(--gb-border)] bg-[var(--gb-surface-subtle)] text-[var(--gb-text-secondary)]',
      };
  }
}

function formatPriorityLabel(priority: string): string {
  switch (priority.trim().toUpperCase()) {
    case 'HIGH':
    case 'P0':
    case 'CRITICAL':
    case '高':
      return '高优先';
    case 'MEDIUM':
    case 'P1':
    case '中':
      return '中优先';
    case 'LOW':
    case 'P2':
    case '低':
      return '低优先';
    default:
      return priority || '常规';
  }
}

export function AuditTimelineScrubber({
  goalId = 'goal_python_8w',
  demoMode = true,
  xray = false,
  onRollbackProposalCreated,
  onTimelineLoaded,
  className,
}: AuditTimelineScrubberProps) {
  const [timeline, setTimeline] = useState<GoalTimelineResponse | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [isLoadingTimeline, setIsLoadingTimeline] = useState<boolean>(true);
  const [timelineError, setTimelineError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);
  const onTimelineLoadedRef = useRef(onTimelineLoaded);
  onTimelineLoadedRef.current = onTimelineLoaded;

  const [snapshot, setSnapshot] = useState<TimelineSnapshotResponse | null>(
    null,
  );
  const [headSnapshot, setHeadSnapshot] =
    useState<TimelineSnapshotResponse | null>(null);
  const [isLoadingSnapshot, setIsLoadingSnapshot] = useState<boolean>(false);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);

  const [isCreatingRollback, setIsCreatingRollback] = useState<boolean>(false);
  const [rollbackResult, setRollbackResult] =
    useState<GlassboxProposalDto | null>(null);
  const [rollbackError, setRollbackError] = useState<string | null>(null);

  const snapshotCacheRef = useRef<Map<number, TimelineSnapshotResponse>>(
    new Map(),
  );

  // Load real or demo timeline frames
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    snapshotCacheRef.current.clear();

    setIsLoadingTimeline(true);
    setTimelineError(null);
    setSnapshot(null);
    setHeadSnapshot(null);
    setRollbackResult(null);
    setRollbackError(null);

    getGoalTimeline(goalId, { demoMode, signal: controller.signal })
      .then((res) => {
        if (cancelled) return;
        const sortedFrames = [...res.frames].sort(
          (a, b) => a.revision - b.revision,
        );
        const normalized: GoalTimelineResponse = {
          ...res,
          frames: sortedFrames,
        };
        setTimeline(normalized);
        setSelectedIndex(Math.max(0, sortedFrames.length - 1));
        onTimelineLoadedRef.current?.(normalized);
      })
      .catch((err) => {
        if (cancelled || controller.signal.aborted) return;
        setTimelineError(
          err instanceof Error
            ? err.message
            : '加载历史版本列表失败，请稍后重试。',
        );
      })
      .finally(() => {
        if (!cancelled) setIsLoadingTimeline(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [goalId, demoMode, reloadNonce]);

  const frames = useMemo<TimelineFrame[]>(
    () => timeline?.frames ?? [],
    [timeline],
  );
  const headFrame = frames.length > 0 ? frames[frames.length - 1] : null;
  const safeSelectedIndex =
    frames.length > 0 ? Math.min(selectedIndex, frames.length - 1) : 0;
  const selectedFrame = frames.length > 0 ? frames[safeSelectedIndex] : null;

  const headRevision = headFrame?.revision ?? null;
  const selectedRevision = selectedFrame?.revision ?? null;
  const isOnHead =
    headRevision !== null &&
    selectedRevision !== null &&
    selectedRevision === headRevision;

  // Fetch HEAD snapshot once per timeline to know currently COMPLETED tasks
  useEffect(() => {
    if (headRevision === null) return;
    const cached = snapshotCacheRef.current.get(headRevision);
    if (cached) {
      setHeadSnapshot(cached);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    getTimelineSnapshot(goalId, headRevision, {
      demoMode,
      signal: controller.signal,
    })
      .then((res) => {
        if (cancelled) return;
        snapshotCacheRef.current.set(headRevision, res);
        setHeadSnapshot(res);
      })
      .catch(() => {
        // Non-fatal: falls back to active snapshot
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [demoMode, goalId, headRevision]);

  // Fetch snapshot for selected revision
  useEffect(() => {
    if (selectedRevision === null) return;
    const cached = snapshotCacheRef.current.get(selectedRevision);
    if (cached) {
      setSnapshot(cached);
      setSnapshotError(null);
      setIsLoadingSnapshot(false);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    setIsLoadingSnapshot(true);
    setSnapshotError(null);

    getTimelineSnapshot(goalId, selectedRevision, {
      demoMode,
      signal: controller.signal,
    })
      .then((res) => {
        if (cancelled) return;
        snapshotCacheRef.current.set(selectedRevision, res);
        setSnapshot(res);
        if (selectedRevision === headRevision) {
          setHeadSnapshot(res);
        }
      })
      .catch((err) => {
        if (cancelled || controller.signal.aborted) return;
        setSnapshotError(
          err instanceof Error
            ? err.message
            : `读取版本 v${selectedRevision} 快照失败。`,
        );
      })
      .finally(() => {
        if (!cancelled) setIsLoadingSnapshot(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [demoMode, goalId, headRevision, selectedRevision]);

  const headTasksById = useMemo(() => {
    const map = new Map<string, TimelineSnapshotTask>();
    if (!headSnapshot) return map;
    for (const task of headSnapshot.tasks) {
      map.set(task.taskId, task);
    }
    return map;
  }, [headSnapshot]);

  const headCompletedTaskIds = useMemo(() => {
    const source = headSnapshot ?? snapshot;
    const ids = new Set<string>();
    if (!source) return ids;
    for (const task of source.tasks) {
      if (task.status === 'COMPLETED') {
        ids.add(task.taskId);
      }
    }
    return ids;
  }, [headSnapshot, snapshot]);

  const preservedCompletedCount = headCompletedTaskIds.size;

  const groupedStages = useMemo(() => {
    if (!snapshot) return [];
    const sortedStages = [...snapshot.stages].sort((a, b) => a.order - b.order);
    const byStage = new Map<string, TimelineSnapshotTask[]>();
    const knownStageIds = new Set(sortedStages.map((s) => s.stageId));

    for (const stage of sortedStages) {
      byStage.set(stage.stageId, []);
    }

    const orphanTasks: TimelineSnapshotTask[] = [];
    for (const task of snapshot.tasks) {
      if (knownStageIds.has(task.stageId)) {
        byStage.get(task.stageId)?.push(task);
      } else {
        orphanTasks.push(task);
      }
    }

    const groups = sortedStages.map((stage) => ({
      stageId: stage.stageId,
      title: stage.title,
      order: stage.order,
      tasks: byStage.get(stage.stageId) ?? [],
    }));

    if (orphanTasks.length > 0) {
      groups.push({
        stageId: '__unassigned__',
        title: '其他任务',
        order: groups.length + 1,
        tasks: orphanTasks,
      });
    }

    return groups;
  }, [snapshot]);

  const snapshotTotalMinutes = useMemo(
    () =>
      snapshot
        ? snapshot.tasks.reduce((sum, task) => sum + task.plannedMinutes, 0)
        : 0,
    [snapshot],
  );

  const handleStep = useCallback(
    (delta: number) => {
      setRollbackResult(null);
      setRollbackError(null);
      setSelectedIndex((prev) => {
        if (frames.length === 0) return 0;
        return Math.min(Math.max(0, prev + delta), frames.length - 1);
      });
    },
    [frames.length],
  );

  const handleSelectFrame = useCallback((idx: number) => {
    setRollbackResult(null);
    setRollbackError(null);
    setSelectedIndex(idx);
  }, []);

  const handleCreateRollbackProposal = useCallback(async () => {
    if (selectedRevision === null || isOnHead) return;
    setIsCreatingRollback(true);
    setRollbackError(null);
    setRollbackResult(null);
    try {
      const proposal = await createRollbackProposal(goalId, selectedRevision, {
        demoMode,
      });
      setRollbackResult(proposal);
      onRollbackProposalCreated?.(proposal);
    } catch (err) {
      if (err instanceof GlassboxValidationError) {
        const isNoChange =
          err.code === 'NO_EFFECTIVE_CHANGE' ||
          err.violations.some((v) => v.code === 'NO_EFFECTIVE_CHANGE');
        setRollbackError(
          isNoChange
            ? '目标历史版本与当前正式计划内容一致，无需生成回滚提案。'
            : err.violations[0]?.message
              ? `回滚提案校验未通过：${err.violations[0].message}`
              : err.message,
        );
      } else if (err instanceof GlassboxConflictError) {
        setRollbackError(
          '目标计划已发生新的变更，请刷新版本轨后重试。',
        );
      } else {
        setRollbackError(
          err instanceof Error
            ? err.message
            : '生成安全回滚提案失败，请稍后重试。',
        );
      }
    } finally {
      setIsCreatingRollback(false);
    }
  }, [
    demoMode,
    goalId,
    isOnHead,
    onRollbackProposalCreated,
    selectedRevision,
  ]);

  const rollbackKeptCount = useMemo(() => {
    if (!rollbackResult) return 0;
    return rollbackResult.diffs.filter(
      (d) => d.lockedKeep || (d.status === 'COMPLETED' && d.operation === 'KEEP'),
    ).length;
  }, [rollbackResult]);

  const activeProgressPct =
    frames.length > 1 ? (safeSelectedIndex / (frames.length - 1)) * 100 : 100;

  return (
    <section
      aria-label="历史版本时光机"
      className={cn(
        'flex flex-col gap-6 rounded-2xl border border-[var(--gb-border)] bg-[var(--gb-surface)] p-6 text-[var(--gb-text)]',
        className,
      )}
    >
      {/* Clean Header Bar */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--gb-border)] pb-5">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <History className="h-4 w-4 shrink-0 text-[var(--gb-text-secondary)]" />
            <h2 className="text-base font-semibold tracking-tight text-[var(--gb-text)]">
              历史版本时光机
            </h2>
            {timeline && (
              <span className="gb-nums rounded-full border border-[var(--gb-border-strong)] bg-[var(--gb-surface-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--gb-text-secondary)]">
                共 {frames.length} 个版本 · 当前 {timeline.currentVersion}
              </span>
            )}
          </div>
          <p className="text-xs leading-relaxed text-[var(--gb-text-secondary)]">
            沿版本轨迹查看任意历史计划快照，随时安全回退并自动保留所有已完成任务。
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!isOnHead && frames.length > 0 && (
            <button
              type="button"
              onClick={() => handleSelectFrame(frames.length - 1)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--gb-border-strong)] bg-transparent px-3 py-1.5 text-xs font-medium text-[var(--gb-text-secondary)] transition-colors hover:border-[var(--gb-text-muted)] hover:text-[var(--gb-text)]"
            >
              回到当前版本
            </button>
          )}
        </div>
      </div>

      {/* Graceful Real-API Degraded Fallback Banner */}
      {!demoMode &&
        (timeline?._degradedFallback || snapshot?._degradedFallback) && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color-mix(in_oklab,var(--gb-amber)_38%,transparent)] bg-[var(--gb-amber-soft)] px-4 py-2.5 text-xs text-[var(--gb-amber)]"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                实时接口暂不可达，已优雅回退至演示数据 · 可重试
                {(timeline?._degradedReason ?? snapshot?._degradedReason)
                  ? `（${timeline?._degradedReason ?? snapshot?._degradedReason}）`
                  : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[color-mix(in_oklab,var(--gb-amber)_45%,transparent)] bg-[var(--gb-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--gb-amber)] hover:opacity-85"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              重试连接
            </button>
          </div>
        )}

      {/* Loading / Error / Empty States */}
      {isLoadingTimeline ? (
        <div className="flex items-center justify-center gap-2 py-12 text-xs text-[var(--gb-text-secondary)]">
          <Loader2 className="h-4 w-4 animate-spin text-[var(--gb-text-muted)]" />
          正在加载历史版本记录...
        </div>
      ) : timelineError ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-[color-mix(in_oklab,var(--gb-crimson)_45%,transparent)] bg-[var(--gb-crimson-soft)] px-4 py-3 text-xs text-[var(--gb-crimson)]"
        >
          <XCircle className="h-4 w-4 shrink-0" />
          <span>{timelineError}</span>
        </div>
      ) : frames.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--gb-border-strong)] py-12 text-center">
          <History className="h-5 w-5 text-[var(--gb-text-muted)]" />
          <p className="mt-3 text-sm font-medium text-[var(--gb-text)]">
            暂无历史版本记录
          </p>
          <p className="mt-1 text-xs text-[var(--gb-text-secondary)]">
            每次确认计划变更后，系统会自动留存一个不可变版本快照以便随时回溯。
          </p>
        </div>
      ) : (
        <>
          {/* 21st.dev Minimal Horizontal Timeline Rail */}
          <div className="space-y-5">
            {/* Horizontal 1px Hairline Rail + Interactive Node Markers */}
            <div className="overflow-x-auto pb-1">
              <div
                className="mx-auto px-6 py-7"
                style={{
                  minWidth:
                    frames.length > 7 ? `${frames.length * 76}px` : '280px',
                }}
              >
                <div
                  role="list"
                  aria-label="历史版本节点列表"
                  className={cn(
                    'gb-rail-track',
                    frames.length === 1 && 'justify-center',
                  )}
                >
                  {/* High-contrast progress fill along the 1px rail */}
                  {frames.length > 1 && (
                    <motion.div
                      aria-hidden="true"
                      initial={false}
                      animate={{ width: `${activeProgressPct}%` }}
                      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                      className="pointer-events-none absolute top-1/2 left-0 h-[1.5px] -translate-y-1/2 bg-[var(--gb-text)]"
                    />
                  )}

                  {frames.map((frame, idx) => {
                    const isActive = idx === safeSelectedIndex;
                    const isReached = idx < safeSelectedIndex;
                    const isHead = idx === frames.length - 1;

                    return (
                      <div
                        key={frame.revision}
                        role="listitem"
                        className="relative z-10 flex items-center justify-center"
                      >
                        {isHead && (
                          <span className="pointer-events-none absolute bottom-full mb-2 text-[10px] font-medium whitespace-nowrap text-[var(--gb-emerald)]">
                            当前
                          </span>
                        )}

                        <button
                          type="button"
                          data-active={isActive ? 'true' : 'false'}
                          aria-pressed={isActive}
                          aria-label={`选择版本 v${frame.revision} ${frame.label}`}
                          onClick={() => handleSelectFrame(idx)}
                          className={cn(
                            'gb-rail-node',
                            isReached &&
                              '!border-[var(--gb-text-secondary)] !bg-[var(--gb-text-secondary)]',
                          )}
                        />

                        <span
                          className={cn(
                            'gb-nums pointer-events-none absolute top-full mt-2 text-[11px] whitespace-nowrap transition-colors',
                            isActive
                              ? 'font-semibold text-[var(--gb-text)]'
                              : 'text-[var(--gb-text-muted)]',
                          )}
                        >
                          {xray ? frame.sourceVersion : `v${frame.revision}`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Synchronized Slim Range Scrubber + Prev/Next Buttons */}
            <div className="flex items-center gap-3">
              <button
                type="button"
                aria-label="上一版本"
                disabled={safeSelectedIndex <= 0}
                onClick={() => handleStep(-1)}
                className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[var(--gb-border-strong)] bg-transparent text-[var(--gb-text-secondary)] transition-colors hover:border-[var(--gb-text-muted)] hover:text-[var(--gb-text)] disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>

              <input
                type="range"
                aria-label="计划版本时间轴滑轨"
                min={0}
                max={Math.max(0, frames.length - 1)}
                step={1}
                value={safeSelectedIndex}
                disabled={frames.length <= 1}
                onChange={(e) =>
                  handleSelectFrame(Number.parseInt(e.target.value, 10))
                }
                className="gb-range flex-1"
              />

              <button
                type="button"
                aria-label="下一版本"
                disabled={safeSelectedIndex >= frames.length - 1}
                onClick={() => handleStep(1)}
                className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[var(--gb-border-strong)] bg-transparent text-[var(--gb-text-secondary)] transition-colors hover:border-[var(--gb-text-muted)] hover:text-[var(--gb-text)] disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {/* Active Version Narrative Strip */}
            {selectedFrame && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-y border-[var(--gb-border)] py-3 text-xs">
                <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                  <span className="gb-nums font-semibold text-[var(--gb-text)]">
                    v{selectedFrame.revision}
                  </span>
                  <span className="font-medium text-[var(--gb-text)]">
                    {selectedFrame.label}
                  </span>
                  <span className="text-[var(--gb-text-secondary)]">
                    {selectedFrame.summary}
                  </span>
                </div>

                <div className="gb-nums flex flex-wrap items-center gap-3 text-[11px] text-[var(--gb-text-muted)]">
                  <span>
                    {dayjs(selectedFrame.createdAt).format('YYYY-MM-DD HH:mm')}
                  </span>
                </div>
              </div>
            )}

            {/* X-Ray Raw Version Metadata */}
            {xray && selectedFrame && (
              <div className="gb-xray-panel gb-nums flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-[var(--gb-border-strong)] bg-[var(--gb-surface-subtle)] px-4 py-2.5 text-[11px] text-[var(--gb-text-secondary)]">
                <span className="inline-flex items-center gap-1.5">
                  {selectedFrame.actor === 'CONFIRMATION' ? (
                    <ShieldCheck className="h-4 w-4 text-[var(--gb-text-muted)]" />
                  ) : (
                    <User className="h-4 w-4 text-[var(--gb-text-muted)]" />
                  )}
                  Actor:{' '}
                  <strong className="font-medium text-[var(--gb-text)]">
                    {selectedFrame.actor}
                  </strong>
                </span>
                <span>
                  sourceVersion:{' '}
                  <strong className="font-medium text-[var(--gb-text)]">
                    {selectedFrame.sourceVersion}
                  </strong>
                </span>
                <span>
                  变更计数:{' '}
                  <strong className="font-medium text-[var(--gb-text)]">
                    ±{selectedFrame.changedCount}
                  </strong>
                </span>
              </div>
            )}
          </div>

          {/* Flat Read-Only Snapshot List */}
          <div className="space-y-4">
            {/* Snapshot Summary Row */}
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="font-medium text-[var(--gb-text)]">
                  {isOnHead
                    ? `当前版本快照（v${selectedFrame?.revision ?? ''}）`
                    : `历史版本快照（v${selectedFrame?.revision ?? ''}）`}
                </span>
                {!isOnHead &&
                  headRevision !== null &&
                  selectedRevision !== null && (
                    <span className="gb-nums text-[var(--gb-amber)]">
                      落后当前 {headRevision - selectedRevision} 个版本
                    </span>
                  )}
                {snapshot && (
                  <span className="gb-nums text-[var(--gb-text-muted)]">
                    {snapshot.stages.length} 阶段 · {snapshot.tasks.length} 项任务 ·{' '}
                    {snapshotTotalMinutes} 分钟
                  </span>
                )}
              </div>

              <span className="gb-nums inline-flex items-center gap-1.5 text-[var(--gb-text-secondary)]">
                <Lock className="h-4 w-4 text-[var(--gb-text-muted)]" />
                现网 {preservedCompletedCount} 项已完成任务回滚自动保留
              </span>
            </div>

            {isLoadingSnapshot && !snapshot ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-[var(--gb-text-secondary)]">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--gb-text-muted)]" />
                正在读取版本快照...
              </div>
            ) : snapshotError ? (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-[color-mix(in_oklab,var(--gb-crimson)_45%,transparent)] bg-[var(--gb-crimson-soft)] px-4 py-3 text-xs text-[var(--gb-crimson)]"
              >
                <XCircle className="h-4 w-4 shrink-0" />
                <span>{snapshotError}</span>
              </div>
            ) : (
              <AnimatePresence mode="wait">
                {snapshot && (
                  <motion.div
                    key={`${snapshot.sourceVersion}-${snapshot.revision}`}
                    initial={{ opacity: 0.45, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0.45, y: -4 }}
                    transition={{ duration: 0.16 }}
                    className="space-y-5"
                  >
                    {groupedStages.map((group) => {
                      const stageMinutes = group.tasks.reduce(
                        (acc, item) => acc + item.plannedMinutes,
                        0,
                      );
                      return (
                        <div key={group.stageId} className="space-y-2">
                          <div className="flex items-center justify-between gap-2 px-1 text-xs">
                            <div className="flex items-center gap-2">
                              <span className="gb-nums text-[11px] font-semibold text-[var(--gb-text-muted)]">
                                S{String(group.order).padStart(2, '0')}
                              </span>
                              <h3 className="font-medium text-[var(--gb-text)]">
                                {group.title}
                              </h3>
                            </div>
                            <span className="gb-nums text-[11px] text-[var(--gb-text-muted)]">
                              {group.tasks.length} 项 · {stageMinutes}m
                            </span>
                          </div>

                          <div className="overflow-hidden rounded-xl border border-[var(--gb-border)]">
                            {group.tasks.length === 0 ? (
                              <div className="px-4 py-4 text-center text-xs text-[var(--gb-text-muted)]">
                                该阶段在此版本暂无任务
                              </div>
                            ) : (
                              <ul className="divide-y divide-[var(--gb-border)]">
                                {group.tasks.map((task) => {
                                  const statusMeta = getTaskStatusMeta(
                                    task.status,
                                  );
                                  const isSnapshotCompleted =
                                    task.status === 'COMPLETED';
                                  const headTask = headTasksById.get(
                                    task.taskId,
                                  );
                                  const isPreservedByHead =
                                    !isOnHead &&
                                    !isSnapshotCompleted &&
                                    headCompletedTaskIds.has(task.taskId);
                                  const hasDueDelta =
                                    !isOnHead &&
                                    headTask &&
                                    headTask.status !== 'COMPLETED' &&
                                    headTask.dueDate !== task.dueDate;
                                  const hasMinDelta =
                                    !isOnHead &&
                                    headTask &&
                                    headTask.status !== 'COMPLETED' &&
                                    headTask.plannedMinutes !==
                                      task.plannedMinutes;

                                  return (
                                    <li
                                      key={task.taskId}
                                      className="flex min-h-[44px] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5 text-xs transition-colors hover:bg-[var(--gb-surface-subtle)]"
                                    >
                                      <div className="flex min-w-[220px] flex-1 flex-wrap items-center gap-2.5">
                                        <span className="min-w-0 text-sm font-medium text-[var(--gb-text)]">
                                          {task.title}
                                        </span>

                                        <span
                                          className={cn(
                                            'inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium',
                                            statusMeta.badgeClass,
                                          )}
                                        >
                                          {isSnapshotCompleted && (
                                            <Lock className="h-3.5 w-3.5" />
                                          )}
                                          {isSnapshotCompleted
                                            ? '已完成锁定'
                                            : statusMeta.label}
                                        </span>

                                        {isPreservedByHead && (
                                          <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--gb-border-strong)] bg-[var(--gb-surface-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--gb-text-secondary)]">
                                            <Lock className="h-3.5 w-3.5" />
                                            现网已完成 · 回滚保留
                                          </span>
                                        )}
                                      </div>

                                      <div className="gb-nums flex flex-wrap items-center gap-3 text-[11px] text-[var(--gb-text-muted)]">
                                        {(hasDueDelta || hasMinDelta) &&
                                          headTask && (
                                            <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--gb-border)] bg-[var(--gb-surface-subtle)] px-2 py-0.5 text-[var(--gb-text-secondary)]">
                                              {hasDueDelta && (
                                                <span className="inline-flex items-center gap-1">
                                                  <span className="line-through opacity-65">
                                                    {headTask.dueDate
                                                      ? headTask.dueDate.slice(5)
                                                      : '待定'}
                                                  </span>
                                                  <ArrowRight className="h-3 w-3" />
                                                  <span className="font-medium text-[var(--gb-text)]">
                                                    {task.dueDate
                                                      ? task.dueDate.slice(5)
                                                      : '待定'}
                                                  </span>
                                                </span>
                                              )}
                                              {hasMinDelta && (
                                                <span className="inline-flex items-center gap-1">
                                                  <span className="line-through opacity-65">
                                                    {headTask.plannedMinutes}m
                                                  </span>
                                                  <ArrowRight className="h-3 w-3" />
                                                  <span className="font-medium text-[var(--gb-text)]">
                                                    {task.plannedMinutes}m
                                                  </span>
                                                </span>
                                              )}
                                            </span>
                                          )}

                                        <span className="inline-flex items-center gap-1">
                                          <Calendar className="h-3.5 w-3.5" />
                                          {task.dueDate || '待定'}
                                        </span>
                                        <span className="inline-flex items-center gap-1">
                                          <Clock className="h-3.5 w-3.5" />
                                          {task.plannedMinutes}m
                                        </span>
                                        <span>
                                          {formatPriorityLabel(task.priority)}
                                        </span>
                                      </div>
                                    </li>
                                  );
                                })}
                              </ul>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </motion.div>
                )}
              </AnimatePresence>
            )}
          </div>

          {/* Safe Rollback Footer */}
          <div className="space-y-3 border-t border-[var(--gb-border)] pt-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-2 text-xs text-[var(--gb-text-secondary)]">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gb-text-muted)]" />
                <span>
                  {isOnHead
                    ? '当前处于最新版本，点击或拖动上方版本轨选择任意历史节点即可发起安全回滚。'
                    : `将基于 v${selectedRevision} 生成回滚待确认提案，现网 ${preservedCompletedCount} 项已完成任务自动保留不被覆盖。`}
                </span>
              </div>

              <button
                type="button"
                disabled={
                  isOnHead || isCreatingRollback || selectedRevision === null
                }
                onClick={() => void handleCreateRollbackProposal()}
                className={cn(
                  'inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-medium transition-opacity',
                  isOnHead || selectedRevision === null
                    ? 'cursor-not-allowed border border-[var(--gb-border-strong)] bg-[var(--gb-surface-subtle)] text-[var(--gb-text-muted)]'
                    : 'gb-btn-mist cursor-pointer',
                )}
              >
                {isCreatingRollback ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    正在生成回滚提案...
                  </>
                ) : (
                  <>
                    <RotateCcw className="h-4 w-4" />
                    安全回滚到此版本（保留全部已完成任务）
                  </>
                )}
              </button>
            </div>

            {rollbackError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-[color-mix(in_oklab,var(--gb-crimson)_45%,transparent)] bg-[var(--gb-crimson-soft)] px-4 py-2.5 text-xs text-[var(--gb-crimson)]"
              >
                <XCircle className="h-4 w-4 shrink-0" />
                <span>{rollbackError}</span>
              </div>
            )}

            <AnimatePresence initial={false}>
              {rollbackResult && (
                <motion.div
                  key={rollbackResult.proposalId}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color-mix(in_oklab,var(--gb-emerald)_38%,transparent)] bg-[var(--gb-emerald-soft)] px-4 py-2.5 text-xs text-[var(--gb-emerald)]"
                >
                  <div className="flex items-center gap-2">
                    <Check className="h-4 w-4 shrink-0" />
                    <span>
                      已生成安全回滚提案（共 {rollbackResult.diffs.length}{' '}
                      项变更，其中 {rollbackKeptCount} 项已完成任务自动保留），已送往变更确认。
                    </span>
                  </div>
                  {xray && (
                    <span className="gb-nums text-[11px] opacity-85">
                      #{rollbackResult.proposalId} · {rollbackResult.sourceVersion}
                    </span>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </>
      )}
    </section>
  );
}
