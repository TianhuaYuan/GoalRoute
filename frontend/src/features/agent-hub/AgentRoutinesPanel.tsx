import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  Clock,
  Code2,
  MessageSquare,
  Moon,
  Play,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Sunrise,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  emitDataMutated,
  listAgentRoutines,
  runAgentRoutineNow,
  updateAgentRoutine,
  type AgentRoutineDto,
  type AgentRoutineKind,
  type RunAgentRoutineResultDto,
} from './api';

export interface AgentRoutinesPanelProps {
  goalId?: string | null;
  onRoutineRun?: (result: RunAgentRoutineResultDto) => void;
}

interface RoutineVisualMeta {
  Icon: LucideIcon;
  accentVar: string;
  softVar: string;
  borderVar: string;
  presets: ReadonlyArray<string>;
  defaultPrefix: '每天' | '每晚';
}

const ROUTINE_VISUAL_META: Record<AgentRoutineKind, RoutineVisualMeta> = {
  morning_brief: {
    Icon: Sunrise,
    accentVar: 'var(--gr-accent)',
    softVar: 'var(--gr-accent-soft)',
    borderVar: 'var(--gr-accent-border)',
    presets: ['每天 07:30', '每天 08:00', '每天 08:30', '每天 09:00'],
    defaultPrefix: '每天',
  },
  overload_patrol: {
    Icon: ShieldAlert,
    accentVar: 'var(--gr-amber)',
    softVar: 'var(--gr-amber-soft)',
    borderVar: 'var(--gr-amber-border)',
    presets: ['每天 12:30', '每天 15:00', '每天 17:30'],
    defaultPrefix: '每天',
  },
  dream_consolidate: {
    Icon: Moon,
    accentVar: 'var(--gr-ai)',
    softVar: 'var(--gr-ai-soft)',
    borderVar: 'var(--gr-ai-border)',
    presets: ['每晚 21:30', '每晚 22:00', '每晚 22:30'],
    defaultPrefix: '每晚',
  },
  review_nudge: {
    Icon: BookOpen,
    accentVar: 'var(--gr-emerald)',
    softVar: 'var(--gr-emerald-soft)',
    borderVar: 'var(--gr-emerald-border)',
    presets: ['每天 19:30', '每天 20:00', '每天 21:00'],
    defaultPrefix: '每天',
  },
};

const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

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

function extractTimeFromScheduleLabel(label: string): string {
  const match = label.match(/(\d{2}:\d{2})/);
  return match ? match[1] : '08:30';
}

function formatFriendlyChineseTime(raw: string | null): string {
  if (!raw) return '尚未运行';
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;

  const now = new Date();
  const diffMs = now.getTime() - parsed.getTime();
  if (diffMs >= 0 && diffMs < 60_000) {
    return '刚刚';
  }

  const hh = String(parsed.getHours()).padStart(2, '0');
  const mm = String(parsed.getMinutes()).padStart(2, '0');
  const sameYear = parsed.getFullYear() === now.getFullYear();
  const sameMonth = sameYear && parsed.getMonth() === now.getMonth();

  if (sameMonth && parsed.getDate() === now.getDate()) {
    return `今天 ${hh}:${mm}`;
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (
    parsed.getFullYear() === yesterday.getFullYear() &&
    parsed.getMonth() === yesterday.getMonth() &&
    parsed.getDate() === yesterday.getDate()
  ) {
    return `昨天 ${hh}:${mm}`;
  }

  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const day = String(parsed.getDate()).padStart(2, '0');
  return sameYear
    ? `${month}月${day}日 ${hh}:${mm}`
    : `${parsed.getFullYear()}年${month}月${day}日 ${hh}:${mm}`;
}

export function AgentRoutinesPanel({
  goalId = null,
  onRoutineRun,
}: AgentRoutinesPanelProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const xrayMode = useXrayMode();

  const [routines, setRoutines] = useState<AgentRoutineDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [updatingIds, setUpdatingIds] = useState<Record<string, boolean>>({});
  const [runningIds, setRunningIds] = useState<Record<string, boolean>>({});
  const [latestRunResults, setLatestRunResults] = useState<
    Record<string, RunAgentRoutineResultDto>
  >({});

  // Custom HH:MM input state per routine
  const [editingTimeId, setEditingTimeId] = useState<string | null>(null);
  const [customTimeDraft, setCustomTimeDraft] = useState('');
  const [customTimeError, setCustomTimeError] = useState<string | null>(null);

  const unmountedRef = useRef(false);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
    };
  }, []);

  const loadRoutines = useCallback(async (isManual = false) => {
    if (isManual) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setErrorMessage(null);
    try {
      const res = await listAgentRoutines();
      if (unmountedRef.current) return;
      setRoutines(res.data.items);
      if (isManual) {
        toast.success('已同步最新例行守护配置');
      }
    } catch (err) {
      if (unmountedRef.current) return;
      setErrorMessage(err instanceof Error ? err.message : '加载例行守护列表失败');
    } finally {
      if (!unmountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadRoutines(false);
  }, [goalId, loadRoutines]);

  const enabledCount = useMemo(
    () => routines.filter((item) => item.enabled).length,
    [routines],
  );

  const handlePatchRoutine = async (
    routine: AgentRoutineDto,
    patch: { enabled?: boolean; scheduleLabel?: string; pushToWechat?: boolean },
    successMessage: string,
  ) => {
    if (updatingIds[routine.routineId]) return;
    setUpdatingIds((prev) => ({ ...prev, [routine.routineId]: true }));
    try {
      const res = await updateAgentRoutine(routine.routineId, patch);
      if (unmountedRef.current) return;
      setRoutines((prev) =>
        prev.map((item) => (item.routineId === routine.routineId ? res.data : item)),
      );
      emitDataMutated();
      toast.success(successMessage);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '更新例行守护设置失败');
    } finally {
      if (!unmountedRef.current) {
        setUpdatingIds((prev) => {
          const next = { ...prev };
          delete next[routine.routineId];
          return next;
        });
      }
    }
  };

  const handleToggleEnabled = (routine: AgentRoutineDto) => {
    const nextEnabled = !routine.enabled;
    void handlePatchRoutine(
      routine,
      { enabled: nextEnabled },
      nextEnabled ? `已开启「${routine.title}」` : `已暂停「${routine.title}」`,
    );
  };

  const handleToggleWechatPush = (routine: AgentRoutineDto) => {
    const nextPush = !routine.pushToWechat;
    void handlePatchRoutine(
      routine,
      { pushToWechat: nextPush },
      nextPush
        ? `「${routine.title}」运行后将同步推送到微信`
        : `已关闭「${routine.title}」的微信同步推送`,
    );
  };

  const handleSelectSchedulePreset = (routine: AgentRoutineDto, scheduleLabel: string) => {
    if (routine.scheduleLabel === scheduleLabel) {
      setEditingTimeId(null);
      setCustomTimeError(null);
      return;
    }
    setEditingTimeId(null);
    setCustomTimeError(null);
    void handlePatchRoutine(
      routine,
      { scheduleLabel },
      `「${routine.title}」时间已调整为 ${scheduleLabel}`,
    );
  };

  const handleOpenCustomTime = (routine: AgentRoutineDto) => {
    if (editingTimeId === routine.routineId) {
      setEditingTimeId(null);
      setCustomTimeError(null);
      return;
    }
    setEditingTimeId(routine.routineId);
    setCustomTimeDraft(extractTimeFromScheduleLabel(routine.scheduleLabel));
    setCustomTimeError(null);
  };

  const handleSaveCustomTime = async (routine: AgentRoutineDto) => {
    const trimmed = customTimeDraft.trim();
    const match = trimmed.match(HHMM_RE);
    if (!match) {
      setCustomTimeError('请按 24 小时制输入时刻，例如 08:45 或 21:30');
      return;
    }
    const hour = Number(match[1]);
    const meta = ROUTINE_VISUAL_META[routine.kind] ?? ROUTINE_VISUAL_META.morning_brief;
    const prefix =
      meta.defaultPrefix === '每晚' || hour >= 19 ? '每晚' : '每天';
    const nextLabel = `${prefix} ${trimmed}`;
    setCustomTimeError(null);
    setEditingTimeId(null);
    await handlePatchRoutine(
      routine,
      { scheduleLabel: nextLabel },
      `「${routine.title}」自定义时间已保存为 ${nextLabel}`,
    );
  };

  const handleRunRoutineNow = async (routine: AgentRoutineDto) => {
    if (runningIds[routine.routineId]) return;
    setRunningIds((prev) => ({ ...prev, [routine.routineId]: true }));
    try {
      const res = await runAgentRoutineNow(routine.routineId);
      if (unmountedRef.current) return;
      setRoutines((prev) =>
        prev.map((item) =>
          item.routineId === routine.routineId ? res.data.routine : item,
        ),
      );
      setLatestRunResults((prev) => ({
        ...prev,
        [routine.routineId]: res.data,
      }));
      emitDataMutated();
      onRoutineRun?.(res.data);
      toast.success(
        res.data.pushedToWechat
          ? `「${routine.title}」试跑完成，已同步推送至微信`
          : `「${routine.title}」试跑完成`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '例行守护试跑失败，请稍后重试');
    } finally {
      if (!unmountedRef.current) {
        setRunningIds((prev) => {
          const next = { ...prev };
          delete next[routine.routineId];
          return next;
        });
      }
    }
  };

  if (loading && routines.length === 0) {
    return (
      <section aria-label="定时例行守护加载中" className="space-y-6">
        <div className="h-14 animate-pulse rounded-[12px] bg-[var(--bg-surface)]" />
        <div className="grid gap-6 border-t border-[var(--gr-border)] pt-6 lg:grid-cols-2">
          <div className="h-64 animate-pulse rounded-[12px] bg-[var(--bg-surface)]" />
          <div className="h-64 animate-pulse rounded-[12px] bg-[var(--bg-surface)]" />
          <div className="h-64 animate-pulse rounded-[12px] bg-[var(--bg-surface)]" />
          <div className="h-64 animate-pulse rounded-[12px] bg-[var(--bg-surface)]" />
        </div>
      </section>
    );
  }

  if (errorMessage && routines.length === 0) {
    return (
      <section
        aria-label="定时例行守护加载失败"
        className="flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-6"
      >
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[15px] font-semibold text-[var(--gr-danger)]">
            <AlertTriangle className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            <span>定时例行守护暂不可用</span>
          </div>
          <p className="text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)]">
            {errorMessage}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadRoutines(false)}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-transparent px-3.5 py-2 text-[13px] font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--gr-surface-hover)]"
        >
          <RefreshCw className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          <span>重试加载</span>
        </button>
      </section>
    );
  }

  return (
    <section aria-label="定时例行守护" className="space-y-6">
      {/* Flat Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-[18px] font-semibold tracking-[-0.015em] text-[var(--gr-text)]">
              定时例行守护
            </h2>
            <span className="gr-nums inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--gr-text-muted)]">
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full"
                style={{
                  backgroundColor:
                    enabledCount > 0 ? 'var(--gr-emerald)' : 'var(--gr-text-muted)',
                }}
              />
              <span>
                已开启 {enabledCount} / {routines.length} 项守护
              </span>
            </span>
          </div>
          <p className="text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)]">
            按你的作息节奏自动完成晨间规划、过载巡检、晚间复盘与记忆防遗忘提醒，所有计划改动都会等你确认后再生效。
          </p>
        </div>

        <button
          type="button"
          aria-label="刷新例行守护"
          disabled={refreshing || loading}
          onClick={() => void loadRoutines(true)}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-transparent px-3.5 py-2 text-[13px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <RefreshCw
            className={`h-4 w-4 ${refreshing && !prefersReducedMotion ? 'animate-spin' : ''}`}
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <span>刷新</span>
        </button>
      </div>

      {/* 4 Single-Layer Routine Cards (24px breathing gap, max 1 semantic accent per card) */}
      <div
        className="grid gap-6 border-t border-[var(--gr-border)] pt-6 lg:grid-cols-2"
        role="list"
        aria-label="例行守护清单"
      >
        {routines.map((routine) => {
          const meta =
            ROUTINE_VISUAL_META[routine.kind] ?? ROUTINE_VISUAL_META.morning_brief;
          const RoutineIcon = meta.Icon;
          const isUpdating = Boolean(updatingIds[routine.routineId]);
          const isRunning = Boolean(runningIds[routine.routineId]);
          const runResult = latestRunResults[routine.routineId] ?? null;
          const isEditingCustomTime = editingTimeId === routine.routineId;
          const isCustomPresetActive = !meta.presets.includes(routine.scheduleLabel);

          return (
            <motion.article
              key={routine.routineId}
              role="listitem"
              layout={!prefersReducedMotion}
              className="flex flex-col justify-between gap-5 rounded-[12px] border border-[var(--gr-border)] p-6 transition-colors hover:border-[var(--gr-border-strong)]"
              style={{
                backgroundColor: routine.enabled
                  ? 'var(--bg-surface)'
                  : 'var(--bg-elevated)',
              }}
            >
              <div className="space-y-4">
                {/* Card Top: Icon + Title + Enable Switch */}
                <div className="flex items-start justify-between gap-4">
                  <div className="flex min-w-0 items-start gap-3">
                    <span
                      aria-hidden="true"
                      className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border"
                      style={{
                        color: routine.enabled
                          ? meta.accentVar
                          : 'var(--gr-text-muted)',
                        backgroundColor: routine.enabled
                          ? meta.softVar
                          : 'var(--bg-surface)',
                        borderColor: routine.enabled
                          ? meta.borderVar
                          : 'var(--gr-border)',
                      }}
                    >
                      <RoutineIcon className="h-4 w-4" strokeWidth={1.5} />
                    </span>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-[16px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
                          {routine.title}
                        </h3>
                        <span
                          className="text-[13px] font-medium"
                          style={{
                            color: routine.enabled
                              ? meta.accentVar
                              : 'var(--gr-text-muted)',
                          }}
                        >
                          {routine.enabled ? '守护中' : '已暂停'}
                        </span>
                      </div>
                      <p className="text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)]">
                        {routine.description}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={routine.enabled}
                    aria-label={`启用例行守护：${routine.title}`}
                    disabled={isUpdating}
                    onClick={() => handleToggleEnabled(routine)}
                    className="relative mt-1 inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                    style={{
                      backgroundColor: routine.enabled
                        ? 'var(--gr-cta-bg)'
                        : 'var(--bg-canvas)',
                      borderColor: routine.enabled
                        ? 'var(--gr-cta-bg)'
                        : 'var(--gr-border-strong)',
                    }}
                  >
                    <span
                      aria-hidden="true"
                      className="pointer-events-none block h-4 w-4 rounded-full transition-transform"
                      style={{
                        backgroundColor: routine.enabled
                          ? 'var(--gr-cta-fg)'
                          : 'var(--gr-text-secondary)',
                        transform: routine.enabled
                          ? 'translateX(22px)'
                          : 'translateX(3px)',
                      }}
                    />
                  </button>
                </div>

                {/* Natural Schedule Selector (Preset Pills + Custom HH:MM, ZERO <select>) */}
                <div className="space-y-2.5 border-t border-[var(--gr-border)] pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--gr-text-secondary)]">
                      <Clock className="h-4 w-4 text-[var(--gr-text-muted)]" strokeWidth={1.5} aria-hidden="true" />
                      <span>提醒时刻</span>
                    </span>
                    <span className="gr-nums text-[13px] font-semibold text-[var(--gr-text)]">
                      当前：{routine.scheduleLabel}
                    </span>
                  </div>

                  <div
                    className="flex flex-wrap items-center gap-2"
                    role="group"
                    aria-label={`${routine.title}常用时刻选项`}
                  >
                    {meta.presets.map((preset) => {
                      const active = routine.scheduleLabel === preset;
                      return (
                        <button
                          key={preset}
                          type="button"
                          aria-pressed={active}
                          disabled={isUpdating}
                          onClick={() => handleSelectSchedulePreset(routine, preset)}
                          className="gr-nums cursor-pointer rounded-[8px] border px-3 py-1.5 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                          style={{
                            backgroundColor: active ? meta.softVar : 'transparent',
                            borderColor: active ? meta.borderVar : 'var(--gr-border-strong)',
                            color: active ? meta.accentVar : 'var(--gr-text-secondary)',
                          }}
                        >
                          {preset}
                        </button>
                      );
                    })}

                    <button
                      type="button"
                      aria-expanded={isEditingCustomTime}
                      disabled={isUpdating}
                      onClick={() => handleOpenCustomTime(routine)}
                      className="cursor-pointer rounded-[8px] border px-3 py-1.5 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                      style={{
                        backgroundColor:
                          isEditingCustomTime || isCustomPresetActive
                            ? meta.softVar
                            : 'transparent',
                        borderColor:
                          isEditingCustomTime || isCustomPresetActive
                            ? meta.borderVar
                            : 'var(--gr-border-strong)',
                        color:
                          isEditingCustomTime || isCustomPresetActive
                            ? meta.accentVar
                            : 'var(--gr-text-secondary)',
                      }}
                    >
                      自定义时刻
                    </button>
                  </div>

                  <AnimatePresence initial={false}>
                    {isEditingCustomTime ? (
                      <motion.div
                        key={`custom-time-${routine.routineId}`}
                        initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                        transition={{ duration: prefersReducedMotion ? 0.01 : 0.16 }}
                        className="space-y-2 pt-1"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <label
                            htmlFor={`routine-time-${routine.routineId}`}
                            className="text-[13px] font-medium text-[var(--gr-text-secondary)]"
                          >
                            输入时刻（HH:MM）
                          </label>
                          <input
                            id={`routine-time-${routine.routineId}`}
                            type="text"
                            inputMode="numeric"
                            maxLength={5}
                            value={customTimeDraft}
                            onChange={(e) => {
                              setCustomTimeDraft(e.target.value);
                              if (customTimeError) setCustomTimeError(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleSaveCustomTime(routine);
                              }
                            }}
                            placeholder="08:30"
                            className="gr-v2-mono gr-nums w-28 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-[13px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] focus:border-[var(--gr-text)] focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={isUpdating}
                            onClick={() => void handleSaveCustomTime(routine)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-[8px] bg-[var(--gr-cta-bg)] px-3 py-1.5 text-[13px] font-semibold text-[var(--gr-cta-fg)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Check className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                            <span>保存</span>
                          </button>
                        </div>
                        {customTimeError ? (
                          <p className="text-[13px] font-medium text-[var(--gr-danger)]">
                            {customTimeError}
                          </p>
                        ) : null}
                      </motion.div>
                    ) : null}
                  </AnimatePresence>
                </div>

                {/* Live Run Highlights OR Previous Summary (hairline divider, no nested box) */}
                <AnimatePresence initial={false} mode="wait">
                  {runResult ? (
                    <motion.div
                      key={`run-result-${routine.routineId}-${routine.runCount}`}
                      initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: prefersReducedMotion ? 0.01 : 0.2 }}
                      className="space-y-2.5 border-t border-[var(--gr-border)] pt-4"
                      aria-live="polite"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className="inline-flex items-center gap-1.5 text-[13px] font-semibold"
                          style={{ color: meta.accentVar }}
                        >
                          <Sparkles className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                          <span>本次试跑亮点</span>
                        </span>
                        {runResult.pushedToWechat ? (
                          <span className="inline-flex items-center gap-1 text-[13px] font-medium text-[var(--gr-text-secondary)]">
                            <MessageSquare className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                            <span>已同步推微信</span>
                          </span>
                        ) : null}
                      </div>

                      <p className="text-[14.5px] leading-[1.65] text-[var(--gr-text)]">
                        {runResult.summary}
                      </p>

                      {runResult.highlights.length > 0 ? (
                        <ul className="space-y-1.5 pl-4 text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)]">
                          {runResult.highlights.map((highlight, idx) => (
                            <li
                              key={`${routine.routineId}-hl-${idx}`}
                              className="list-disc marker:text-[var(--gr-text-muted)]"
                            >
                              {highlight}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </motion.div>
                  ) : routine.lastSummary ? (
                    <motion.div
                      key={`last-summary-${routine.routineId}`}
                      initial={{ opacity: 1 }}
                      animate={{ opacity: 1 }}
                      className="space-y-1.5 border-t border-[var(--gr-border)] pt-4"
                    >
                      <span className="block text-[13px] font-medium text-[var(--gr-text-muted)]">
                        上次运行摘要
                      </span>
                      <p className="text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)]">
                        {routine.lastSummary}
                      </p>
                    </motion.div>
                  ) : (
                    <div
                      key={`no-summary-${routine.routineId}`}
                      className="border-t border-[var(--gr-border)] pt-4 text-[13px] text-[var(--gr-text-muted)]"
                    >
                      尚未运行过，点击右下角「立即试跑一次」即可预览守护输出。
                    </div>
                  )}
                </AnimatePresence>
              </div>

              {/* Footer: WeChat Push Switch + Run Meta + Run Now CTA */}
              <div className="space-y-3 border-t border-[var(--gr-border)] pt-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span
                      id={`wechat-push-label-${routine.routineId}`}
                      className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--gr-text-secondary)]"
                    >
                      <MessageSquare
                        className="h-4 w-4 text-[var(--gr-text-muted)]"
                        strokeWidth={1.5}
                        aria-hidden="true"
                      />
                      <span>同步推微信</span>
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={routine.pushToWechat}
                      aria-labelledby={`wechat-push-label-${routine.routineId}`}
                      disabled={isUpdating}
                      onClick={() => handleToggleWechatPush(routine)}
                      className="relative inline-flex h-5 w-10 shrink-0 cursor-pointer items-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                      style={{
                        backgroundColor: routine.pushToWechat
                          ? 'var(--gr-cta-bg)'
                          : 'var(--bg-canvas)',
                        borderColor: routine.pushToWechat
                          ? 'var(--gr-cta-bg)'
                          : 'var(--gr-border-strong)',
                      }}
                    >
                      <span
                        aria-hidden="true"
                        className="pointer-events-none block h-3.5 w-3.5 rounded-full transition-transform"
                        style={{
                          backgroundColor: routine.pushToWechat
                            ? 'var(--gr-cta-fg)'
                            : 'var(--gr-text-secondary)',
                          transform: routine.pushToWechat
                            ? 'translateX(20px)'
                            : 'translateX(2px)',
                        }}
                      />
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => void handleRunRoutineNow(routine)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--gr-cta-bg)] px-3.5 py-2 text-[13px] font-semibold text-[var(--gr-cta-fg)] transition-opacity hover:opacity-90 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isRunning ? (
                      <RefreshCw
                        className={`h-4 w-4 ${!prefersReducedMotion ? 'animate-spin' : ''}`}
                        strokeWidth={1.5}
                        aria-hidden="true"
                      />
                    ) : (
                      <Play className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                    )}
                    <span>{isRunning ? '试跑中...' : '立即试跑一次'}</span>
                  </button>
                </div>

                <div className="gr-nums flex flex-wrap items-center justify-between gap-2 text-[13px] text-[var(--gr-text-muted)]">
                  <span>上次运行：{formatFriendlyChineseTime(routine.lastRunAt)}</span>
                  <span>累计执行 {routine.runCount} 次</span>
                </div>

                {xrayMode ? (
                  <div
                    data-xray-panel={`routine-${routine.routineId}`}
                    className="gr-v2-mono gr-nums flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-dashed border-[var(--gr-border-strong)] pt-3 text-[13px] text-[var(--gr-text-muted)]"
                  >
                    <span className="inline-flex items-center gap-1 font-semibold text-[var(--gr-ai)]">
                      <Code2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                      <span>X-RAY</span>
                    </span>
                    <span>routineId={routine.routineId}</span>
                    <span>slug={routine.slug}</span>
                    <span>kind={routine.kind}</span>
                  </div>
                ) : null}
              </div>
            </motion.article>
          );
        })}
      </div>
    </section>
  );
}
