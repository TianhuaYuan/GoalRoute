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
  GLASSBOX_DATA_MUTATED_EVENT,
  GlassboxConflictError,
  GlassboxValidationError,
  createRollbackProposal,
  emitGlassboxDataMutated,
  formatHumanVersion,
  getGoalTimeline,
  getTimelineSnapshot,
  type GlassboxDataMutatedDetail,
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
  style: { backgroundColor: string; borderColor: string; color: string };
} {
  switch (status) {
    case 'COMPLETED':
      return {
        label: '已完成进度已锁定',
        style: {
          backgroundColor: 'color-mix(in srgb, var(--gr-emerald) 4%, var(--bg-surface))',
          borderColor: 'var(--gr-emerald-border)',
          color: 'var(--gr-emerald)',
        },
      };
    case 'IN_PROGRESS':
      return {
        label: '进行中',
        style: {
          backgroundColor: 'color-mix(in srgb, var(--gr-ai) 5%, var(--bg-surface))',
          borderColor: 'var(--gr-ai-border)',
          color: 'var(--gr-ai-hover)',
        },
      };
    case 'BLOCKED':
      return {
        label: '阻塞',
        style: {
          backgroundColor: 'color-mix(in srgb, var(--gr-rose) 4%, var(--bg-surface))',
          borderColor: 'var(--gr-rose-border)',
          color: 'var(--gr-rose)',
        },
      };
    case 'TODO':
    default:
      return {
        label: '待办',
        style: {
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--gr-border-strong)',
          color: 'var(--gr-ink-2)',
        },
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

  // Listen to global 'goalroute:data-mutated' to auto-reload timeline after confirmations
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleMutated = (evt: Event) => {
      const detail = (evt as CustomEvent<GlassboxDataMutatedDetail | undefined>).detail;
      if (detail?.goalId && detail.goalId !== goalId) return;
      if (detail?.reason === 'rollback_created') return;
      setReloadNonce((n) => n + 1);
    };
    window.addEventListener(GLASSBOX_DATA_MUTATED_EVENT, handleMutated);
    return () => {
      window.removeEventListener(GLASSBOX_DATA_MUTATED_EVENT, handleMutated);
    };
  }, [goalId]);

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
            : `读取${formatHumanVersion(undefined, selectedRevision)}快照失败。`,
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
      emitGlassboxDataMutated({
        goalId,
        proposalId: proposal.proposalId,
        reason: 'rollback_created',
      });
      onRollbackProposalCreated?.(proposal);
    } catch (err) {
      if (err instanceof GlassboxValidationError) {
        const isNoChange =
          err.code === 'NO_EFFECTIVE_CHANGE' ||
          err.violations.some((v) => v.code === 'NO_EFFECTIVE_CHANGE');
        setRollbackError(
          isNoChange
            ? '目标历史版本与当前正式计划内容一致，无需生成回滚确认单。'
            : err.violations[0]?.message
              ? `回滚安全规则校验未通过：${err.violations[0].message}`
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
            : '生成安全回滚确认单失败，请稍后重试。',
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
        'flex flex-col gap-6 rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-6 text-[var(--gr-ink-1)]',
        className,
      )}
      style={{ boxShadow: 'var(--gr-shadow-card)' }}
    >
      {/* Clean Header Bar */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--gr-border)] pb-5">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <History className="h-5 w-5 shrink-0 text-[var(--gr-accent)]" />
            <h2 className="text-[20px] font-semibold tracking-tight text-[var(--gr-ink-1)]">
              历史版本时光机
            </h2>
            {timeline && (
              <span className="gr-gb-nums rounded-full border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3 py-0.5 text-[13px] font-medium text-[var(--gr-ink-2)]">
                共 {frames.length} 个版本 · 当前 {formatHumanVersion(timeline.currentVersion)}
              </span>
            )}
            {xray && timeline && (
              <span
                className="gr-gb-xray-badge gr-gb-nums rounded-md px-2.5 py-0.5 text-[13px]"
                data-testid="timeline-xray-badge"
              >
                HEAD={timeline.currentVersion}
              </span>
            )}
          </div>
          <p className="text-[14.5px] leading-[1.65] text-[var(--gr-ink-2)]">
            沿版本轨迹查看任意历史排期快照，随时安全回退并自动保留所有已完成进度。
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!isOnHead && frames.length > 0 && (
            <button
              type="button"
              onClick={() => handleSelectFrame(frames.length - 1)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-[13px] font-medium text-[var(--gr-ink-1)] transition-colors hover:bg-[var(--gr-surface-hover)]"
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
            className="flex flex-wrap items-center justify-between gap-2.5 rounded-[10px] border px-4 py-3 text-[13px]"
            style={{
              borderColor: 'var(--gr-amber-border)',
              backgroundColor: 'color-mix(in srgb, var(--gr-amber) 10%, var(--bg-surface))',
              color: 'var(--gr-amber)',
            }}
          >
            <div className="flex items-center gap-2 font-medium">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                实时服务暂不可达，已优雅回退至离线预览 · 可重试
                {(timeline?._degradedReason ?? snapshot?._degradedReason)
                  ? `（${timeline?._degradedReason ?? snapshot?._degradedReason}）`
                  : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-amber-border)] bg-[var(--bg-surface)] px-3 py-1.5 text-[13px] font-medium text-[var(--gr-amber)] hover:bg-[var(--bg-elevated)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              重试连接
            </button>
          </div>
        )}

      {/* Loading / Error / Empty States */}
      {isLoadingTimeline ? (
        <div className="flex items-center justify-center gap-2.5 py-12 text-[14.5px] text-[var(--gr-ink-2)]">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--gr-accent)]" />
          正在加载历史排期记录…
        </div>
      ) : timelineError ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-[10px] border px-4 py-3 text-[14px] font-medium"
          style={{
            borderColor: 'var(--gr-rose-border)',
            backgroundColor: 'color-mix(in srgb, var(--gr-rose) 9%, var(--bg-surface))',
            color: 'var(--gr-rose)',
          }}
        >
          <XCircle className="h-4 w-4 shrink-0" />
          <span>{timelineError}</span>
        </div>
      ) : frames.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-[12px] border border-dashed border-[var(--gr-border-strong)] py-12 text-center">
          <History className="h-6 w-6 text-[var(--gr-ink-3)]" />
          <p className="mt-3 text-[16px] font-semibold text-[var(--gr-ink-1)]">
            暂无历史排期记录
          </p>
          <p className="mt-1.5 text-[14.5px] text-[var(--gr-ink-2)]">
            每次确认安全确认单后，系统会自动留存一个不可变版本快照以便随时回溯。
          </p>
        </div>
      ) : (
        <>
          {/* Minimal Horizontal Timeline Rail */}
          <div className="space-y-5">
            <div className="overflow-x-auto pb-1">
              <div
                className={cn(
                  'mx-auto px-7 sm:px-10',
                  xray ? 'pt-8 pb-14' : 'py-9',
                )}
                style={{
                  minWidth:
                    frames.length > 6
                      ? `${frames.length * 92}px`
                      : '100%',
                }}
              >
                <div
                  role="list"
                  aria-label="历史版本节点列表"
                  className={cn(
                    'gr-gb-rail-track',
                    frames.length === 1 && 'justify-center',
                  )}
                >
                  {frames.length > 1 && (
                    <motion.div
                      aria-hidden="true"
                      initial={false}
                      animate={{ width: `${activeProgressPct}%` }}
                      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                      className="pointer-events-none absolute top-1/2 left-0 h-[2px] -translate-y-1/2 bg-[var(--gr-accent)]"
                    />
                  )}

                  {frames.map((frame, idx) => {
                    const isActive = idx === safeSelectedIndex;
                    const isReached = idx < safeSelectedIndex;
                    const isFirst = idx === 0;
                    const isHead = idx === frames.length - 1;
                    const humanLabel = `第 ${frame.revision} 版`;

                    return (
                      <div
                        key={frame.revision}
                        role="listitem"
                        className="relative z-10 flex items-center justify-center"
                      >
                        {isHead && (
                          <span className="pointer-events-none absolute bottom-full mb-2 text-[13px] font-semibold whitespace-nowrap text-[var(--gr-emerald)]">
                            当前
                          </span>
                        )}

                        <button
                          type="button"
                          data-active={isActive ? 'true' : 'false'}
                          aria-pressed={isActive}
                          aria-label={`选择${formatHumanVersion(frame.sourceVersion, frame.revision)} ${frame.label}`}
                          onClick={() => handleSelectFrame(idx)}
                          className={cn(
                            'gr-gb-rail-node',
                            isReached &&
                              '!border-[var(--gr-accent)] !bg-[var(--gr-accent)]',
                          )}
                        />

                        <span
                          className={cn(
                            'gr-gb-nums pointer-events-none absolute top-full mt-2.5 flex flex-col leading-[1.3] text-[13px] whitespace-nowrap transition-colors',
                            isFirst && frames.length > 1
                              ? 'left-0 items-start'
                              : isHead && frames.length > 1
                                ? 'right-0 items-end'
                                : 'left-1/2 -translate-x-1/2 items-center',
                            isActive
                              ? 'font-semibold text-[var(--gr-ink-1)]'
                              : 'text-[var(--gr-ink-2)]',
                          )}
                        >
                          <span>{humanLabel}</span>
                          {xray && (
                            <span
                              className="text-[13px] font-medium"
                              style={{ color: 'var(--gr-ai-hover)' }}
                            >
                              {frame.sourceVersion}
                            </span>
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Synchronized Range Scrubber + Prev/Next Buttons */}
            <div className="flex items-center gap-3">
              <button
                type="button"
                aria-label="上一版本"
                disabled={safeSelectedIndex <= 0}
                onClick={() => handleStep(-1)}
                className={cn(
                  'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] border transition-colors',
                  safeSelectedIndex <= 0
                    ? 'cursor-not-allowed border-[var(--gr-border)] bg-[var(--bg-elevated)] text-[var(--gr-ink-2)]'
                    : 'cursor-pointer border-[var(--gr-border-strong)] bg-[var(--bg-surface)] text-[var(--gr-ink-1)] hover:bg-[var(--gr-surface-hover)]',
                )}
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
                style={
                  {
                    '--slider-pct': `${activeProgressPct}%`,
                  } as React.CSSProperties
                }
                className="gr-gb-slider flex-1"
              />

              <button
                type="button"
                aria-label="下一版本"
                disabled={safeSelectedIndex >= frames.length - 1}
                onClick={() => handleStep(1)}
                className={cn(
                  'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] border transition-colors',
                  safeSelectedIndex >= frames.length - 1
                    ? 'cursor-not-allowed border-[var(--gr-border)] bg-[var(--bg-elevated)] text-[var(--gr-ink-2)]'
                    : 'cursor-pointer border-[var(--gr-border-strong)] bg-[var(--bg-surface)] text-[var(--gr-ink-1)] hover:bg-[var(--gr-surface-hover)]',
                )}
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {/* Active Version Narrative Strip */}
            {selectedFrame && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-y border-[var(--gr-border)] py-3.5 text-[14.5px]">
                <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                  <span className="gr-gb-nums rounded-md border border-[var(--gr-accent-border)] bg-[color-mix(in_srgb,var(--gr-accent)_4%,var(--bg-surface))] px-2.5 py-0.5 text-[13px] font-semibold text-[var(--gr-accent)]">
                    {formatHumanVersion(selectedFrame.sourceVersion, selectedFrame.revision)}
                  </span>
                  <span className="font-semibold text-[var(--gr-ink-1)]">
                    {selectedFrame.label}
                  </span>
                  <span className="text-[var(--gr-ink-2)]">
                    {selectedFrame.summary}
                  </span>
                </div>

                <div className="gr-gb-nums flex flex-wrap items-center gap-3 text-[13px] text-[var(--gr-ink-2)]">
                  <span>
                    {dayjs(selectedFrame.createdAt).format('YYYY-MM-DD HH:mm')}
                  </span>
                </div>
              </div>
            )}

            {/* X-Ray Raw Version Blueprint */}
            {xray && selectedFrame && (
              <div className="gr-gb-xray-panel gr-gb-nums flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3 text-[13px] text-[var(--gr-ink-2)]">
                <span className="inline-flex items-center gap-1.5">
                  {selectedFrame.actor === 'CONFIRMATION' ? (
                    <ShieldCheck className="h-4 w-4 text-[var(--gr-ai)]" />
                  ) : (
                    <User className="h-4 w-4 text-[var(--gr-ai)]" />
                  )}
                  Actor:{' '}
                  <strong className="font-semibold text-[var(--gr-ink-1)]">
                    {selectedFrame.actor}
                  </strong>
                </span>
                <span>
                  sourceVersion:{' '}
                  <strong className="font-semibold text-[var(--gr-ink-1)]">
                    {selectedFrame.sourceVersion}
                  </strong>
                </span>
                <span>
                  变更计数:{' '}
                  <strong className="font-semibold text-[var(--gr-ink-1)]">
                    ±{selectedFrame.changedCount}
                  </strong>
                </span>
              </div>
            )}
          </div>

          {/* Flat Read-Only Snapshot List */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 text-[13px]">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-[14.5px] font-semibold text-[var(--gr-ink-1)]">
                  {isOnHead
                    ? `当前排期快照（${formatHumanVersion(selectedFrame?.sourceVersion, selectedFrame?.revision)}）`
                    : `历史排期快照（${formatHumanVersion(selectedFrame?.sourceVersion, selectedFrame?.revision)}）`}
                </span>
                {!isOnHead &&
                  headRevision !== null &&
                  selectedRevision !== null && (
                    <span className="gr-gb-nums font-medium text-[var(--gr-accent)]">
                      落后当前 {headRevision - selectedRevision} 个版本
                    </span>
                  )}
                {snapshot && (
                  <span className="gr-gb-nums text-[var(--gr-ink-2)]">
                    {snapshot.stages.length} 阶段 · {snapshot.tasks.length} 项任务 ·{' '}
                    {snapshotTotalMinutes} 分钟
                  </span>
                )}
              </div>

              <span className="gr-gb-nums inline-flex items-center gap-1.5 font-medium text-[var(--gr-ink-2)]">
                <Lock className="h-4 w-4 text-[var(--gr-ink-3)]" />
                已完成进度已锁定 {preservedCompletedCount} 项，回滚自动保留
              </span>
            </div>

            {isLoadingSnapshot && !snapshot ? (
              <div className="flex items-center justify-center gap-2.5 py-8 text-[14.5px] text-[var(--gr-ink-2)]">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--gr-accent)]" />
                正在读取排期快照…
              </div>
            ) : snapshotError ? (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-[10px] border px-4 py-3 text-[14px] font-medium"
                style={{
                  borderColor: 'var(--gr-rose-border)',
                  backgroundColor: 'color-mix(in srgb, var(--gr-rose) 9%, var(--bg-surface))',
                  color: 'var(--gr-rose)',
                }}
              >
                <XCircle className="h-4 w-4 shrink-0" />
                <span>{snapshotError}</span>
              </div>
            ) : (
              <AnimatePresence mode="wait">
                {snapshot && (
                  <motion.div
                    key={`${snapshot.sourceVersion}-${snapshot.revision}`}
                    initial={{ opacity: 0.5, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0.5, y: -4 }}
                    transition={{ duration: 0.16 }}
                    className="space-y-5"
                  >
                    {groupedStages.map((group) => {
                      const stageMinutes = group.tasks.reduce(
                        (acc, item) => acc + item.plannedMinutes,
                        0,
                      );
                      return (
                        <div key={group.stageId} className="space-y-2.5">
                          <div className="flex items-center justify-between gap-2 px-1 text-[13px]">
                            <div className="flex items-center gap-2">
                              <span className="gr-gb-nums text-[13px] font-semibold text-[var(--gr-ink-3)]">
                                0{group.order}
                              </span>
                              <h3 className="text-[14.5px] font-semibold text-[var(--gr-ink-1)]">
                                {group.title}
                              </h3>
                            </div>
                            <span className="gr-gb-nums text-[13px] text-[var(--gr-ink-2)]">
                              {group.tasks.length} 项 · {stageMinutes} 分钟
                            </span>
                          </div>

                          <div className="overflow-hidden rounded-[12px] border border-[var(--gr-border)]">
                            {group.tasks.length === 0 ? (
                              <div className="px-4 py-5 text-center text-[14px] text-[var(--gr-ink-2)]">
                                该阶段在此版本暂无任务
                              </div>
                            ) : (
                              <ul className="divide-y divide-[var(--gr-border)]">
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
                                      className="flex min-h-[50px] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 transition-colors hover:bg-[var(--bg-elevated)]"
                                    >
                                      <div className="flex min-w-[220px] flex-1 flex-wrap items-center gap-2.5">
                                        <span className="min-w-0 text-[14.5px] font-medium text-[var(--gr-ink-1)]">
                                          {task.title}
                                        </span>

                                        <span
                                          className="inline-flex shrink-0 items-center gap-1 rounded-md border px-2.5 py-0.5 text-[13px] font-medium"
                                          style={statusMeta.style}
                                        >
                                          {isSnapshotCompleted && (
                                            <Lock className="h-3.5 w-3.5" />
                                          )}
                                          {statusMeta.label}
                                        </span>

                                        {isPreservedByHead && (
                                          <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[13px] font-medium text-[var(--gr-ink-2)]">
                                            <Lock className="h-3.5 w-3.5" />
                                            现网已完成 · 回滚保留
                                          </span>
                                        )}
                                      </div>

                                      <div className="gr-gb-nums flex flex-wrap items-center gap-3 text-[13px] text-[var(--gr-ink-2)]">
                                        {(hasDueDelta || hasMinDelta) &&
                                          headTask && (
                                            <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[var(--gr-ink-2)]">
                                              {hasDueDelta && (
                                                <span className="inline-flex items-center gap-1">
                                                  <span className="text-[var(--gr-ink-2)] line-through">
                                                    {headTask.dueDate
                                                      ? headTask.dueDate.slice(5)
                                                      : '待定'}
                                                  </span>
                                                  <ArrowRight className="h-3.5 w-3.5 text-[var(--gr-accent)]" />
                                                  <span className="font-semibold text-[var(--gr-ink-1)]">
                                                    {task.dueDate
                                                      ? task.dueDate.slice(5)
                                                      : '待定'}
                                                  </span>
                                                </span>
                                              )}
                                              {hasMinDelta && (
                                                <span className="inline-flex items-center gap-1">
                                                  <span className="text-[var(--gr-ink-2)] line-through">
                                                    {headTask.plannedMinutes}m
                                                  </span>
                                                  <ArrowRight className="h-3.5 w-3.5 text-[var(--gr-accent)]" />
                                                  <span className="font-semibold text-[var(--gr-ink-1)]">
                                                    {task.plannedMinutes}m
                                                  </span>
                                                </span>
                                              )}
                                            </span>
                                          )}

                                        <span className="inline-flex items-center gap-1">
                                          <Calendar className="h-3.5 w-3.5 text-[var(--gr-ink-3)]" />
                                          {task.dueDate || '待定'}
                                        </span>
                                        <span className="inline-flex items-center gap-1">
                                          <Clock className="h-3.5 w-3.5 text-[var(--gr-ink-3)]" />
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
          <div className="space-y-3 border-t border-[var(--gr-border)] pt-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-2 text-[14.5px] leading-[1.65] text-[var(--gr-ink-2)]">
                <ShieldCheck className="mt-1 h-4 w-4 shrink-0 text-[var(--gr-emerald)]" />
                <span>
                  {isOnHead
                    ? '当前处于最新排期，点击或拖动上方版本轨选择任意历史节点即可发起安全回滚。'
                    : `将基于 ${formatHumanVersion(selectedFrame?.sourceVersion, selectedRevision ?? undefined)} 生成回滚安全确认单，现网 ${preservedCompletedCount} 项已完成进度自动锁定保留。`}
                </span>
              </div>

              <button
                type="button"
                disabled={
                  isOnHead || isCreatingRollback || selectedRevision === null
                }
                onClick={() => void handleCreateRollbackProposal()}
                className={cn(
                  'inline-flex items-center gap-2 rounded-[8px] px-4 py-2.5 text-[14px] font-semibold transition-colors',
                  isOnHead || isCreatingRollback || selectedRevision === null
                    ? 'cursor-not-allowed border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] text-[var(--gr-ink-2)]'
                    : 'cursor-pointer bg-[var(--gr-cta-bg)] text-[var(--gr-cta-fg)] hover:bg-[var(--gr-cta-bg-hover)]',
                )}
              >
                {isCreatingRollback ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    正在生成回滚确认单…
                  </>
                ) : (
                  <>
                    <RotateCcw className="h-4 w-4" />
                    安全回滚到此版本（保留全部已完成进度）
                  </>
                )}
              </button>
            </div>

            {rollbackError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-[10px] border px-4 py-3 text-[13px] font-medium"
                style={{
                  borderColor: 'var(--gr-rose-border)',
                  backgroundColor: 'color-mix(in srgb, var(--gr-rose) 9%, var(--bg-surface))',
                  color: 'var(--gr-rose)',
                }}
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
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border px-4 py-3 text-[13px] font-medium"
                  style={{
                    borderColor: 'var(--gr-emerald-border)',
                    backgroundColor:
                      'color-mix(in srgb, var(--gr-emerald) 10%, var(--bg-surface))',
                    color: 'var(--gr-emerald)',
                  }}
                >
                  <div className="flex items-center gap-2">
                    <Check className="h-4 w-4 shrink-0" />
                    <span>
                      已生成安全回滚确认单（共 {rollbackResult.diffs.length}{' '}
                      项变更，其中 {rollbackKeptCount} 项已完成进度自动锁定保留），已送往安全确认单。
                    </span>
                  </div>
                  {xray && (
                    <span className="gr-gb-xray-badge gr-gb-nums rounded px-2 py-0.5 text-[13px]">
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
