import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { clsx, type ClassValue } from 'clsx';
import dayjs from 'dayjs';
import { AnimatePresence, motion } from 'motion/react';
import { twMerge } from 'tailwind-merge';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Film,
  History,
  Layers,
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
  onRollbackProposalCreated?: (proposal: GlassboxProposalDto) => void;
  onTimelineLoaded?: (timeline: GoalTimelineResponse) => void;
  className?: string;
}

const SNAPSHOT_STATUS_META: Record<
  TimelineSnapshotTask['status'],
  { label: string; className: string }
> = {
  COMPLETED: {
    label: '已完成',
    className:
      'border-[color-mix(in_srgb,var(--gb-emerald)_42%,transparent)] bg-[var(--gb-emerald-soft)] text-[var(--gb-emerald)]',
  },
  IN_PROGRESS: {
    label: '进行中',
    className:
      'border-[color-mix(in_srgb,var(--gb-cyan)_42%,transparent)] bg-[var(--gb-cyan-soft)] text-[var(--gb-cyan)]',
  },
  TODO: {
    label: '待办',
    className:
      'border-[var(--gb-border-strong)] bg-[var(--gb-surface)] text-[var(--gb-text-secondary)]',
  },
  BLOCKED: {
    label: '阻塞',
    className:
      'border-[color-mix(in_srgb,var(--gb-crimson)_45%,transparent)] bg-[var(--gb-crimson-soft)] text-[var(--gb-crimson)]',
  },
};

function priorityBadgeClass(priority: string): string {
  const norm = priority.trim().toUpperCase();
  if (
    norm === '高' ||
    norm === 'P0' ||
    norm === 'HIGH' ||
    norm === 'CRITICAL'
  ) {
    return 'border-[color-mix(in_srgb,var(--gb-crimson)_42%,transparent)] bg-[var(--gb-crimson-soft)] text-[var(--gb-crimson)]';
  }
  if (norm === '中' || norm === 'P1' || norm === 'MEDIUM') {
    return 'border-[color-mix(in_srgb,var(--gb-amber)_42%,transparent)] bg-[var(--gb-amber-soft)] text-[var(--gb-amber)]';
  }
  return 'border-[var(--gb-border-strong)] bg-[var(--gb-surface)] text-[var(--gb-text-muted)]';
}

export function AuditTimelineScrubber({
  goalId = 'goal_python_8w',
  demoMode = true,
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

  // Load goal timeline frames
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
            : '加载目标版本演化时间轴失败，请稍后重试。',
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
  const selectedFrame =
    frames.length > 0
      ? frames[Math.min(selectedIndex, frames.length - 1)]
      : null;

  const headRevision = headFrame?.revision ?? null;
  const selectedRevision = selectedFrame?.revision ?? null;
  const isOnHead =
    headRevision !== null &&
    selectedRevision !== null &&
    selectedRevision === headRevision;

  // Fetch HEAD snapshot once per timeline so we always know exact currently-COMPLETED tasks & HEAD deltas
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
        // Non-fatal: fallback to selected snapshot count if HEAD fetch fails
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
            : `重建版本 rev-${selectedRevision} 快照失败。`,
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
        title: '未归属阶段任务',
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

  const snapshotCompletedCount = useMemo(
    () =>
      snapshot
        ? snapshot.tasks.filter((task) => task.status === 'COMPLETED').length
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
            ? '目标历史快照与当前正式计划无实质差异，无需生成回滚提案。'
            : err.violations[0]?.message
              ? `回滚提案校验未通过：${err.violations[0].message}`
              : err.message,
        );
      } else if (err instanceof GlassboxConflictError) {
        setRollbackError(
          '目标计划版本已发生并发更新，请先刷新时间轴后再生成回滚提案。',
        );
      } else {
        setRollbackError(
          err instanceof Error
            ? err.message
            : '生成安全回滚待审提案失败，请稍后重试。',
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

  return (
    <section
      aria-label="计划演化时光机"
      className={cn(
        'gb-card gb-card-sheen flex flex-col gap-4 p-4 text-[var(--gb-text)] sm:p-5',
        className,
      )}
    >
      {/* Header Bar */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--gb-border)] pb-4">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[color-mix(in_srgb,var(--gb-violet)_42%,transparent)] bg-[var(--gb-violet-soft)] text-[var(--gb-violet)]">
              <Film className="h-4 w-4" />
            </span>
            <h2 className="text-base font-semibold tracking-tight text-[var(--gb-text)]">
              计划演化时光机
            </h2>
            {timeline && (
              <span className="gb-nums rounded-md border border-[color-mix(in_srgb,var(--gb-emerald)_40%,transparent)] bg-[var(--gb-emerald-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--gb-emerald)]">
                HEAD · {timeline.currentVersion}
              </span>
            )}
            <span className="gb-nums rounded-md border border-[var(--gb-border-strong)] bg-[var(--gb-surface-subtle)] px-2 py-0.5 text-[11px] text-[var(--gb-text-secondary)]">
              {frames.length} 帧审计胶片
            </span>
          </div>
          <p className="text-xs leading-relaxed text-[var(--gb-text-secondary)]">
            沿不可变审计版本轨拖动播放头回放历史计划快照，并编译“强制保留全部已完成任务”的安全回滚提案。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedFrame && (
            <span
              className={cn(
                'gb-nums inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold',
                isOnHead
                  ? 'border-[color-mix(in_srgb,var(--gb-emerald)_42%,transparent)] bg-[var(--gb-emerald-soft)] text-[var(--gb-emerald)]'
                  : 'border-[color-mix(in_srgb,var(--gb-amber)_46%,transparent)] bg-[var(--gb-amber-soft)] text-[var(--gb-amber)]',
              )}
            >
              <History className="h-3.5 w-3.5" />
              {selectedFrame.sourceVersion}
              {isOnHead ? ' (HEAD)' : ' (历史态)'}
            </span>
          )}
          {!isOnHead && frames.length > 0 && (
            <button
              type="button"
              onClick={() => handleSelectFrame(frames.length - 1)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--gb-border-strong)] bg-[var(--gb-surface-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--gb-text-secondary)] transition-colors hover:border-[var(--gb-emerald)] hover:text-[var(--gb-emerald)]"
            >
              跳回最新 HEAD
            </button>
          )}
        </div>
      </div>

      {/* Graceful Real-API Degraded Fallback Banner */}
      {!demoMode && (timeline?._degradedFallback || snapshot?._degradedFallback) && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color-mix(in_srgb,var(--gb-amber)_45%,transparent)] bg-[var(--gb-amber-soft)] px-3.5 py-2 text-xs text-[var(--gb-amber)]"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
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
            className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[color-mix(in_srgb,var(--gb-amber)_50%,transparent)] bg-[var(--gb-surface)] px-2 py-0.5 text-[11px] font-semibold text-[var(--gb-amber)] hover:opacity-85"
          >
            <RotateCcw className="h-3 w-3" />
            重试连接
          </button>
        </div>
      )}

      {/* Loading / Error State for Timeline */}
      {isLoadingTimeline ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-[var(--gb-border)] bg-[var(--gb-surface-subtle)] py-10 text-xs text-[var(--gb-text-secondary)]">
          <Loader2 className="h-4 w-4 animate-spin text-[var(--gb-violet)]" />
          正在重建计划版本演化胶片轨...
        </div>
      ) : timelineError ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-[color-mix(in_srgb,var(--gb-crimson)_48%,transparent)] bg-[var(--gb-crimson-soft)] px-4 py-3 text-xs text-[var(--gb-crimson)]"
        >
          <XCircle className="h-4 w-4 shrink-0" />
          <span>{timelineError}</span>
        </div>
      ) : (
        <>
          {/* Horizontal Cinema Filmstrip Scrubber Rail */}
          <div className="gb-dot-grid rounded-xl border border-[var(--gb-border)] bg-[var(--gb-surface-subtle)] p-3.5">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <span className="gb-eyebrow">
                Immutable Audit Filmstrip Rail · 版本演化胶片轨
              </span>
              <span className="gb-nums text-[11px] text-[var(--gb-text-muted)]">
                {selectedFrame
                  ? `Frame ${selectedIndex + 1} / ${frames.length}`
                  : ''}
              </span>
            </div>

            {/* Hairline Horizontal Rail + Clickable Frame Cards */}
            <div className="relative">
              {/* Hairline connector behind cards on desktop */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-4 top-1/2 hidden h-px -translate-y-1/2 bg-[var(--gb-border-strong)] lg:block"
              />

              <div
                role="list"
                aria-label="版本胶片帧列表"
                className="relative grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6"
              >
                {frames.map((frame, idx) => {
                  const isSelected = idx === selectedIndex;
                  const isFrameHead = idx === frames.length - 1;
                  const isConfirmation = frame.actor === 'CONFIRMATION';

                  return (
                    <button
                      key={frame.revision}
                      type="button"
                      role="listitem"
                      aria-pressed={isSelected}
                      onClick={() => handleSelectFrame(idx)}
                      style={{
                        boxShadow: isSelected
                          ? 'var(--gb-shadow-glow-cyan)'
                          : undefined,
                      }}
                      className={cn(
                        'relative flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-xl border p-2.5 text-left transition-all',
                        isSelected
                          ? 'border-[var(--gb-cyan)] bg-[var(--gb-surface-elevated)]'
                          : 'border-[var(--gb-border)] bg-[var(--gb-surface)] hover:border-[var(--gb-border-strong)]',
                      )}
                    >
                      {isSelected && (
                        <motion.span
                          layoutId="gb-timeline-playhead"
                          transition={{
                            duration: 0.24,
                            ease: [0.22, 1, 0.36, 1],
                          }}
                          aria-hidden="true"
                          className="absolute inset-x-3 -top-px h-0.5 rounded-full bg-[var(--gb-cyan)] shadow-[0_0_10px_var(--gb-cyan)]"
                        />
                      )}

                      <div className="flex items-center justify-between gap-1">
                        <span className="gb-nums inline-flex items-center gap-1 text-xs font-bold text-[var(--gb-text)]">
                          <span
                            className={cn(
                              'h-1.5 w-1.5 rounded-full',
                              isSelected
                                ? 'bg-[var(--gb-cyan)] shadow-[0_0_6px_var(--gb-cyan)]'
                                : isFrameHead
                                  ? 'bg-[var(--gb-emerald)]'
                                  : 'bg-[var(--gb-text-muted)]',
                            )}
                          />
                          {frame.sourceVersion}
                          {isFrameHead && (
                            <span className="rounded bg-[var(--gb-emerald-soft)] px-1 py-0.2 text-[9px] font-bold text-[var(--gb-emerald)]">
                              HEAD
                            </span>
                          )}
                        </span>
                        <span className="gb-nums rounded bg-[var(--gb-surface-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--gb-text-secondary)]">
                          ±{frame.changedCount}
                        </span>
                      </div>

                      <div className="line-clamp-1 text-xs font-medium text-[var(--gb-text)]">
                        {frame.label}
                      </div>

                      <div className="flex items-center justify-between gap-1 pt-0.5 text-[10px]">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium',
                            isConfirmation
                              ? 'bg-[var(--gb-violet-soft)] text-[var(--gb-violet)]'
                              : 'bg-[var(--gb-amber-soft)] text-[var(--gb-amber)]',
                          )}
                        >
                          {isConfirmation ? (
                            <ShieldCheck className="h-2.5 w-2.5 shrink-0" />
                          ) : (
                            <User className="h-2.5 w-2.5 shrink-0" />
                          )}
                          <span className="gb-nums text-[9.5px]">
                            {frame.actor}
                          </span>
                        </span>
                        <span className="gb-nums text-[var(--gb-text-muted)]">
                          {dayjs(frame.createdAt).format('MM-DD')}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Synchronized Precision Scrubber Range Slider + Step Controls */}
            <div className="mt-3.5 flex flex-col gap-2.5 border-t border-[var(--gb-border)] pt-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  aria-label="上一版本"
                  disabled={selectedIndex <= 0}
                  onClick={() => handleStep(-1)}
                  className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[var(--gb-border-strong)] bg-[var(--gb-surface)] text-[var(--gb-text)] transition-colors hover:border-[var(--gb-cyan)] hover:text-[var(--gb-cyan)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>

                <div className="flex flex-1 flex-col gap-1.5">
                  <input
                    type="range"
                    aria-label="计划版本时间轴滑轨"
                    min={0}
                    max={Math.max(0, frames.length - 1)}
                    step={1}
                    value={selectedIndex}
                    onChange={(e) =>
                      handleSelectFrame(Number.parseInt(e.target.value, 10))
                    }
                    className="gb-range"
                  />
                  <div className="gb-nums flex items-center justify-between px-0.5 text-[10px] text-[var(--gb-text-muted)]">
                    {frames.map((frame, idx) => (
                      <span
                        key={frame.revision}
                        className={cn(
                          idx === selectedIndex &&
                            'font-bold text-[var(--gb-cyan)]',
                        )}
                      >
                        {frame.sourceVersion}
                      </span>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  aria-label="下一版本"
                  disabled={selectedIndex >= frames.length - 1}
                  onClick={() => handleStep(1)}
                  className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[var(--gb-border-strong)] bg-[var(--gb-surface)] text-[var(--gb-text)] transition-colors hover:border-[var(--gb-cyan)] hover:text-[var(--gb-cyan)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              {/* Active Frame Narrative Strip */}
              {selectedFrame && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--gb-border)] bg-[var(--gb-surface)] px-3 py-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="gb-nums font-bold text-[var(--gb-cyan)]">
                      {selectedFrame.sourceVersion}
                    </span>
                    <span className="font-semibold text-[var(--gb-text)]">
                      {selectedFrame.label}
                    </span>
                    <span className="text-[var(--gb-text-secondary)]">
                      — {selectedFrame.summary}
                    </span>
                  </div>
                  <span className="gb-nums text-[11px] text-[var(--gb-text-muted)]">
                    {dayjs(selectedFrame.createdAt).format('YYYY-MM-DD HH:mm')}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Read-Only Historical Snapshot Preview */}
          <div className="rounded-xl border border-[var(--gb-border)] bg-[var(--gb-surface-subtle)] p-4">
            {/* Snapshot Version Banner */}
            <div
              className={cn(
                'flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5',
                isOnHead
                  ? 'border-[color-mix(in_srgb,var(--gb-emerald)_38%,transparent)] bg-[var(--gb-emerald-soft)]'
                  : 'border-[color-mix(in_srgb,var(--gb-amber)_42%,transparent)] bg-[var(--gb-amber-soft)]',
              )}
            >
              <div className="flex flex-wrap items-center gap-2">
                <Eye
                  className={cn(
                    'h-4 w-4',
                    isOnHead
                      ? 'text-[var(--gb-emerald)]'
                      : 'text-[var(--gb-amber)]',
                  )}
                />
                <span
                  className={cn(
                    'text-xs font-bold',
                    isOnHead
                      ? 'text-[var(--gb-emerald)]'
                      : 'text-[var(--gb-amber)]',
                  )}
                >
                  {isOnHead
                    ? `当前最新 HEAD · ${selectedFrame?.sourceVersion ?? ''}`
                    : `只读历史快照 · ${selectedFrame?.sourceVersion ?? ''}`}
                </span>
                {!isOnHead &&
                  headRevision !== null &&
                  selectedRevision !== null && (
                    <span className="gb-nums rounded border border-[var(--gb-border)] bg-[var(--gb-surface)] px-2 py-0.5 text-[11px] text-[var(--gb-text-secondary)]">
                      落后 HEAD {headRevision - selectedRevision} 个版本
                    </span>
                  )}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                {snapshot && (
                  <>
                    <span className="gb-nums inline-flex items-center gap-1 rounded-md border border-[var(--gb-border)] bg-[var(--gb-surface)] px-2 py-0.5 text-[var(--gb-text-secondary)]">
                      <Layers className="h-3 w-3 text-[var(--gb-violet)]" />
                      {snapshot.stages.length} 阶段 · {snapshot.tasks.length} 任务
                    </span>
                    <span className="gb-nums inline-flex items-center gap-1 rounded-md border border-[var(--gb-border)] bg-[var(--gb-surface)] px-2 py-0.5 text-[var(--gb-text-secondary)]">
                      <Clock className="h-3 w-3 text-[var(--gb-cyan)]" />
                      {snapshotTotalMinutes}m（快照已完成 {snapshotCompletedCount} 项）
                    </span>
                  </>
                )}
                <span className="gb-nums inline-flex items-center gap-1 rounded-md border border-[color-mix(in_srgb,var(--gb-emerald)_45%,transparent)] bg-[var(--gb-emerald-soft)] px-2 py-0.5 font-semibold text-[var(--gb-emerald)]">
                  <Lock className="h-3 w-3" />
                  现网 {preservedCompletedCount} 项已完成任务回滚将强制 KEEP
                </span>
              </div>
            </div>

            {/* Snapshot Stages & Task Cards */}
            <div className="mt-3.5">
              {isLoadingSnapshot && !snapshot ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-[var(--gb-text-secondary)]">
                  <Loader2 className="h-4 w-4 animate-spin text-[var(--gb-cyan)]" />
                  正在重建 {selectedFrame?.sourceVersion} 历史快照...
                </div>
              ) : snapshotError ? (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-lg border border-[color-mix(in_srgb,var(--gb-crimson)_45%,transparent)] bg-[var(--gb-crimson-soft)] px-3 py-2.5 text-xs text-[var(--gb-crimson)]"
                >
                  <XCircle className="h-4 w-4 shrink-0" />
                  <span>{snapshotError}</span>
                </div>
              ) : (
                <AnimatePresence mode="wait">
                  {snapshot && (
                    <motion.div
                      key={`${snapshot.sourceVersion}-${snapshot.revision}`}
                      initial={{ opacity: 0.4, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0.4, y: -4 }}
                      transition={{ duration: 0.18 }}
                      className="grid grid-cols-1 gap-3 lg:grid-cols-2"
                    >
                      {groupedStages.map((group) => {
                        const stageMinutes = group.tasks.reduce(
                          (acc, item) => acc + item.plannedMinutes,
                          0,
                        );
                        return (
                          <div
                            key={group.stageId}
                            className="flex flex-col gap-2 rounded-xl border border-[var(--gb-border)] bg-[var(--gb-surface)] p-3"
                          >
                            <div className="flex items-center justify-between gap-2 border-b border-[var(--gb-border)] pb-2">
                              <div className="flex items-center gap-2">
                                <span className="gb-nums rounded bg-[var(--gb-violet-soft)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--gb-violet)]">
                                  S{String(group.order).padStart(2, '0')}
                                </span>
                                <h3 className="text-xs font-semibold tracking-tight text-[var(--gb-text)]">
                                  {group.title}
                                </h3>
                              </div>
                              <span className="gb-nums text-[11px] text-[var(--gb-text-muted)]">
                                {group.tasks.length} 项 · {stageMinutes}m
                              </span>
                            </div>

                            <div className="space-y-2">
                              {group.tasks.length === 0 ? (
                                <div className="py-2 text-center text-[11px] text-[var(--gb-text-muted)]">
                                  该阶段在此版本暂无任务
                                </div>
                              ) : (
                                group.tasks.map((task) => {
                                  const statusMeta =
                                    SNAPSHOT_STATUS_META[task.status];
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
                                    <div
                                      key={task.taskId}
                                      className={cn(
                                        'flex flex-col gap-1.5 rounded-lg border p-2.5 transition-colors',
                                        isSnapshotCompleted || isPreservedByHead
                                          ? 'border-[color-mix(in_srgb,var(--gb-emerald)_36%,transparent)] bg-[var(--gb-surface-elevated)]'
                                          : 'border-[var(--gb-border)] bg-[var(--gb-surface-elevated)]',
                                      )}
                                    >
                                      <div className="flex flex-wrap items-start justify-between gap-2">
                                        <span className="text-xs font-semibold text-[var(--gb-text)]">
                                          {task.title}
                                        </span>
                                        <div className="flex flex-wrap items-center gap-1">
                                          <span
                                            className={cn(
                                              'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold',
                                              statusMeta.className,
                                            )}
                                          >
                                            {isSnapshotCompleted
                                              ? '🔒 已完成强锁'
                                              : statusMeta.label}
                                          </span>
                                          <span
                                            className={cn(
                                              'gb-nums rounded border px-1.5 py-0.5 text-[10px] font-semibold',
                                              priorityBadgeClass(task.priority),
                                            )}
                                          >
                                            {task.priority}
                                          </span>
                                        </div>
                                      </div>

                                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--gb-text-muted)]">
                                        <div className="gb-nums flex flex-wrap items-center gap-2.5">
                                          <span className="inline-flex items-center gap-1">
                                            <Calendar className="h-3 w-3 text-[var(--gb-cyan)]" />
                                            {task.dueDate || '未设截止日'}
                                          </span>
                                          <span className="inline-flex items-center gap-1">
                                            <Clock className="h-3 w-3 text-[var(--gb-amber)]" />
                                            {task.plannedMinutes}m
                                          </span>
                                        </div>

                                        {isPreservedByHead && (
                                          <span className="inline-flex items-center gap-1 rounded border border-[color-mix(in_srgb,var(--gb-emerald)_42%,transparent)] bg-[var(--gb-emerald-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--gb-emerald)]">
                                            🔒 现网已完成 · 回滚强制 KEEP
                                          </span>
                                        )}
                                      </div>

                                      {/* Clean Rollback Diff Delta Chips (HEAD -> Target Snapshot) */}
                                      {(hasDueDelta || hasMinDelta) && headTask && (
                                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 border-t border-[var(--gb-border)] pt-1.5 text-[10px]">
                                          <span className="text-[var(--gb-text-muted)]">
                                            回滚差异:
                                          </span>
                                          {hasDueDelta && (
                                            <span className="gb-nums inline-flex items-center gap-1 rounded bg-[var(--gb-surface)] px-1.5 py-0.5">
                                              <span className="text-[var(--gb-crimson)] line-through">
                                                {headTask.dueDate ? headTask.dueDate.slice(5) : '待定'}
                                              </span>
                                              <ArrowRight className="h-2.5 w-2.5 text-[var(--gb-text-muted)]" />
                                              <span className="font-semibold text-[var(--gb-emerald)]">
                                                {task.dueDate ? task.dueDate.slice(5) : '待定'}
                                              </span>
                                            </span>
                                          )}
                                          {hasMinDelta && (
                                            <span className="gb-nums inline-flex items-center gap-1 rounded bg-[var(--gb-surface)] px-1.5 py-0.5">
                                              <span className="text-[var(--gb-crimson)] line-through">
                                                {headTask.plannedMinutes}m
                                              </span>
                                              <ArrowRight className="h-2.5 w-2.5 text-[var(--gb-text-muted)]" />
                                              <span className="font-semibold text-[var(--gb-emerald)]">
                                                {task.plannedMinutes}m
                                              </span>
                                            </span>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })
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
          </div>

          {/* Safe Rollback Action Footer */}
          <div className="flex flex-col gap-3 rounded-xl border border-[var(--gb-border)] bg-[var(--gb-surface-subtle)] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-[var(--gb-text)]">
                  <ShieldCheck className="h-4 w-4 text-[var(--gb-emerald)]" />
                  <span>
                    安全回滚保障：当前已有{' '}
                    <strong className="gb-nums text-[var(--gb-emerald)]">
                      {preservedCompletedCount}
                    </strong>{' '}
                    项 COMPLETED 任务，回滚将全部强制保留为 KEEP
                  </span>
                </div>
                <p className="text-[11px] text-[var(--gb-text-muted)]">
                  {isOnHead
                    ? '当前已在最新 HEAD 版本，请拖动上方时间轴或点击任意历史版本帧以启用安全回滚。'
                    : `将调用 POST /api/v1/goals/${goalId}/timeline/${selectedRevision}/rollback-proposal 生成逆向待审提案，经原子 Diff 审查库确认后再写入。`}
                </p>
              </div>

              <button
                type="button"
                disabled={
                  isOnHead || isCreatingRollback || selectedRevision === null
                }
                onClick={() => void handleCreateRollbackProposal()}
                className={cn(
                  'inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition-all',
                  isOnHead || selectedRevision === null
                    ? 'cursor-not-allowed border border-[var(--gb-border-strong)] bg-[var(--gb-surface)] text-[var(--gb-text-muted)]'
                    : 'gb-cta-primary',
                )}
              >
                {isCreatingRollback ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    正在编译安全回滚提案...
                  </>
                ) : (
                  <>
                    <RotateCcw className="h-4 w-4" />
                    安全回滚到此版本（强制保留全部已完成任务）
                  </>
                )}
              </button>
            </div>

            {rollbackError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-[color-mix(in_srgb,var(--gb-crimson)_48%,transparent)] bg-[var(--gb-crimson-soft)] px-3 py-2 text-xs text-[var(--gb-crimson)]"
              >
                <XCircle className="h-4 w-4 shrink-0" />
                <span>{rollbackError}</span>
              </div>
            )}

            <AnimatePresence initial={false}>
              {rollbackResult && (
                <motion.div
                  key={rollbackResult.proposalId}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 6 }}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[color-mix(in_srgb,var(--gb-emerald)_42%,transparent)] bg-[var(--gb-emerald-soft)] px-3.5 py-2.5 text-xs text-[var(--gb-emerald)]"
                >
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>
                      已生成安全回滚待审提案{' '}
                      <strong className="gb-nums">
                        #{rollbackResult.proposalId}
                      </strong>
                      （共 {rollbackResult.diffs.length} 项 Diff，含{' '}
                      {rollbackKeptCount} 项已完成任务强制 KEEP），已送往原子 Diff 审查库。
                    </span>
                  </div>
                  <span className="gb-nums text-[11px] opacity-90">
                    Base: {rollbackResult.sourceVersion}
                  </span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </>
      )}
    </section>
  );
}
