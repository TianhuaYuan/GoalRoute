import { useMemo, useState } from 'react';
import dayjs from 'dayjs';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Lock,
  Plus,
  X,
} from 'lucide-react';
import { emitDataMutated } from '../../shared/events/dataBus';
import { addDays, daysBetween, todayISO } from '../../utils/due';
import type {
  V2GoalSummary,
  V2ProposalDiffItem,
  V2ProposalItem,
  V2TaskItem,
} from '../workspace/demoData';

interface RoadmapTimelineCanvasProps {
  goal: V2GoalSummary;
  tasks: V2TaskItem[];
  proposal: V2ProposalItem;
  selectedTaskId: string | null;
  addingTask: boolean;
  onCancelAddTask: () => void;
  onCreateTask: (title: string, dueDate: string, plannedMinutes: number) => void;
  onSelectTask: (taskId: string) => void;
  onToggleComplete: (taskId: string) => void;
  onShiftTaskDate: (taskId: string, deltaDays: number) => void;
  onRemoveGhostDiff: (diffId: string) => void;
  onConfirmProposal: () => void;
  onRejectProposal: () => void;
}

type DiffViewMode = 'before' | 'compare' | 'after';

const TOTAL_DAYS = 16;
const DEFAULT_PAST_DAYS = 6;

interface TimelineDayCell {
  index: number;
  iso: string;
  dayOfMonth: number;
  month: number;
  label: string;
  isToday: boolean;
  isMonday: boolean;
  isMonthStart: boolean;
}

function resolveBaseWindowStart(today: string, tasks: V2TaskItem[], ghostDates: string[]): string {
  const defaultStart = addDays(today, -DEFAULT_PAST_DAYS);
  const allDates = [...tasks.map((t) => t.dueDate), ...ghostDates].filter((d) =>
    /^\d{4}-\d{2}-\d{2}$/.test(d),
  );
  if (allDates.length === 0) return defaultStart;

  const hasOverlap = allDates.some((d) => {
    const diff = daysBetween(defaultStart, d);
    return diff >= 0 && diff < TOTAL_DAYS;
  });
  if (hasOverlap) return defaultStart;

  const sorted = [...allDates].sort();
  const nextUpcoming = sorted.find((d) => d >= today) ?? sorted[0];
  return addDays(nextUpcoming, -3);
}

function buildDays(windowStartIso: string, today: string): TimelineDayCell[] {
  return Array.from({ length: TOTAL_DAYS }, (_, idx) => {
    const iso = addDays(windowStartIso, idx);
    const parsed = dayjs(iso);
    const dayOfMonth = parsed.date();
    const month = parsed.month() + 1;
    const isToday = iso === today;
    const isMonthStart = dayOfMonth === 1;
    const label = isToday ? '今天' : isMonthStart ? `${month}/${dayOfMonth}` : `${dayOfMonth}日`;
    return {
      index: idx,
      iso,
      dayOfMonth,
      month,
      label,
      isToday,
      isMonday: parsed.day() === 1,
      isMonthStart,
    };
  });
}

function formatWindowRangeTitle(days: TimelineDayCell[]): string {
  if (days.length === 0) return dayjs().format('YYYY年M月');
  const first = dayjs(days[0].iso);
  const last = dayjs(days[days.length - 1].iso);
  if (first.year() === last.year() && first.month() === last.month()) {
    return `${first.year()}年${first.month() + 1}月`;
  }
  if (first.year() === last.year()) {
    return `${first.year()}年${first.month() + 1}月 – ${last.month() + 1}月`;
  }
  return `${first.year()}年${first.month() + 1}月 – ${last.year()}年${last.month() + 1}月`;
}

function dateToSpan(
  dueDate: string,
  windowStartIso: string,
  durationDays = 3,
): { startIdx: number; endIdx: number; visible: boolean } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
    return { startIdx: 0, endIdx: 0, visible: false };
  }
  const rawEnd = daysBetween(windowStartIso, dueDate);
  if (!Number.isFinite(rawEnd)) {
    return { startIdx: 0, endIdx: 0, visible: false };
  }
  const rawStart = rawEnd - durationDays + 1;
  if (rawEnd < 0 || rawStart >= TOTAL_DAYS) {
    return { startIdx: 0, endIdx: 0, visible: false };
  }
  return {
    startIdx: Math.max(0, rawStart),
    endIdx: Math.min(TOTAL_DAYS - 1, rawEnd),
    visible: true,
  };
}

function spanStyle(startIdx: number, endIdx: number) {
  const leftPct = (startIdx / TOTAL_DAYS) * 100;
  const widthPct = ((endIdx - startIdx + 1) / TOTAL_DAYS) * 100;
  return { left: `${leftPct}%`, width: `${widthPct}%` };
}

function formatShortDate(iso: string) {
  return iso.slice(5).replace('-', '/');
}

export function RoadmapTimelineCanvas({
  goal,
  tasks,
  proposal,
  selectedTaskId,
  addingTask,
  onCancelAddTask,
  onCreateTask,
  onSelectTask,
  onToggleComplete,
  onShiftTaskDate,
  onRemoveGhostDiff,
  onConfirmProposal,
  onRejectProposal,
}: RoadmapTimelineCanvasProps) {
  const today = useMemo(() => todayISO(), []);
  const defaultNewDue = useMemo(() => addDays(today, 4), [today]);
  const fallbackGhostDue = useMemo(() => addDays(today, 5), [today]);

  const [mode, setMode] = useState<DiffViewMode>('compare');
  const [dayOffset, setDayOffset] = useState(0);
  const [collapsedStages, setCollapsedStages] = useState<Record<string, boolean>>({});
  const [newTitle, setNewTitle] = useState('');
  const [newDue, setNewDue] = useState(defaultNewDue);
  const [newMinutes, setNewMinutes] = useState(60);

  const proposalOwnsGoal = proposal.goalId === goal.id;
  const showPendingGhost = proposal.status === 'PENDING_REVIEW' && proposalOwnsGoal;
  const ghostCreates = showPendingGhost
    ? proposal.diffs.filter((d) => d.operation === 'CREATE')
    : [];
  const updateMap = new Map<string, V2ProposalDiffItem>(
    showPendingGhost
      ? proposal.diffs.filter((d) => d.operation === 'UPDATE').map((d) => [d.title, d])
      : [],
  );

  const stageNames = Array.from(new Set(tasks.map((t) => t.stageTitle))).sort((a, b) =>
    a.includes('阶段一') ? -1 : b.includes('阶段一') ? 1 : 0,
  );
  const stages = stageNames.map((title) => ({
    title,
    tasks: tasks.filter((t) => t.stageTitle === title),
  }));
  const ghostTargetStage =
    stages.find((s) => s.title.includes('阶段二'))?.title ?? stages[stages.length - 1]?.title;

  const baseWindowStart = useMemo(
    () =>
      resolveBaseWindowStart(
        today,
        tasks,
        showPendingGhost
          ? proposal.diffs.map((d) => d.newDueDate).filter((d): d is string => Boolean(d))
          : [],
      ),
    [today, tasks, showPendingGhost, proposal.diffs],
  );
  const windowStartIso = addDays(baseWindowStart, dayOffset);
  const days = useMemo(() => buildDays(windowStartIso, today), [windowStartIso, today]);
  const windowRangeTitle = useMemo(() => formatWindowRangeTitle(days), [days]);
  const todayColIdx = days.findIndex((d) => d.isToday);
  const todayLinePct = todayColIdx >= 0 ? ((todayColIdx + 0.5) / TOTAL_DAYS) * 100 : null;
  const weeklyPlannedMinutes = proposalOwnsGoal
    ? proposal.weeklyPlannedMinutes
    : tasks.reduce((sum, task) => sum + task.plannedMinutes, 0);
  const loadPct =
    goal.weeklyCapacityMinutes > 0
      ? Math.min(100, Math.round((weeklyPlannedMinutes / goal.weeklyCapacityMinutes) * 100))
      : 0;

  const submitNewTask = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTitle.trim();
    if (!clean) return;
    onCreateTask(clean, newDue, newMinutes);
    emitDataMutated('timeline-create-task', goal.id);
    setNewTitle('');
    onCancelAddTask();
  };

  const handleToggle = (taskId: string) => {
    onToggleComplete(taskId);
    emitDataMutated('timeline-toggle-complete', goal.id);
  };

  const handleShift = (taskId: string, deltaDays: number) => {
    onShiftTaskDate(taskId, deltaDays);
    emitDataMutated('timeline-shift-date', goal.id);
  };

  const handleConfirm = () => {
    onConfirmProposal();
    emitDataMutated('timeline-confirm-proposal', goal.id);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Contextual Review Bar */}
      {showPendingGhost && (
        <div
          role="region"
          aria-label="排期调整建议"
          className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b px-5 py-2.5 sm:px-8"
          style={{
            backgroundColor: 'var(--gr-accent-soft)',
            borderColor: 'var(--gr-accent-border)',
          }}
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-[13.5px]">
            <span
              className="h-2 w-2 shrink-0 rounded-full bg-[var(--gr-accent)]"
              aria-hidden="true"
            />
            <span className="font-semibold text-[var(--gr-text)]">
              助手建议调整 {proposal.diffs.length} 项排期
            </span>
            <span className="hidden text-[var(--gr-text-secondary)] lg:inline">
              · {proposal.summary}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-0.5 text-[13px] font-medium"
              role="group"
              aria-label="排期视图切换"
            >
              {(
                [
                  { id: 'before', label: '原计划' },
                  { id: 'compare', label: '对比' },
                  { id: 'after', label: '新排期' },
                ] as const
              ).map((item) => {
                const active = mode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setMode(item.id)}
                    className="whitespace-nowrap rounded-[6px] px-2.5 py-1 transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--gr-accent-soft)' : 'transparent',
                      color: active ? 'var(--gr-accent-text)' : 'var(--gr-text-secondary)',
                    }}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onRejectProposal}
              className="h-8 rounded-[var(--gr-r-control)] px-3 text-[13px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--gr-text)]"
            >
              放弃
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="h-8 rounded-[var(--gr-r-control)] bg-[var(--gr-cta-bg)] px-3.5 text-[13px] font-semibold text-[var(--gr-cta-fg)] transition-colors hover:bg-[var(--gr-cta-bg-hover)]"
            >
              应用变更
            </button>
          </div>
        </div>
      )}

      {/* Calendar Sub-Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--gr-border)] bg-[var(--bg-sidebar)] px-5 py-2.5 sm:px-8">
        <div className="flex items-center gap-2.5">
          <span className="gr-v2-nums text-[14px] font-semibold text-[var(--gr-text)]">
            {windowRangeTitle}
          </span>
          <div className="hidden items-center rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-0.5 md:inline-flex">
            <button
              type="button"
              onClick={() => setDayOffset((v) => Math.max(-180, v - 3))}
              aria-label="前移日期窗口"
              className="rounded-[6px] p-1 text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--gr-text)]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() =>
                setDayOffset(daysBetween(baseWindowStart, addDays(today, -DEFAULT_PAST_DAYS)))
              }
              className="rounded-[6px] px-2.5 py-0.5 text-[13px] font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--bg-elevated)]"
            >
              今天
            </button>
            <button
              type="button"
              onClick={() => setDayOffset((v) => Math.min(180, v + 3))}
              aria-label="后移日期窗口"
              className="rounded-[6px] p-1 text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--gr-text)]"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <span className="hidden text-[13px] text-[var(--gr-text-muted)] xl:inline">
            悬停排期条可微调日期 · 点击任务记录进展
          </span>
        </div>

        <div className="flex items-center gap-2.5 text-[13px] text-[var(--gr-text-secondary)]">
          <span>本周计划</span>
          <div className="h-1.5 w-20 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{ width: `${loadPct}%`, backgroundColor: 'var(--gr-accent)' }}
            />
          </div>
          <span className="gr-v2-nums font-semibold text-[var(--gr-text)]">
            {weeklyPlannedMinutes} / {goal.weeklyCapacityMinutes} 分钟
          </span>
        </div>
      </div>

      {/* Inline Quick-Add Form */}
      {addingTask && (
        <form
          onSubmit={submitNewTask}
          className="flex shrink-0 flex-wrap items-center gap-2.5 border-b border-[var(--gr-border)] bg-[var(--bg-elevated)] px-5 py-3 sm:px-8"
        >
          <input
            type="text"
            autoFocus
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onCancelAddTask();
            }}
            placeholder="输入新任务标题，按回车添加到时间轴…"
            className="min-w-[200px] flex-1 rounded-[var(--gr-r-control)] border border-[var(--gr-accent-border)] bg-[var(--bg-surface)] px-3.5 py-2 text-[14px] text-[var(--gr-text)] outline-none"
          />
          <input
            type="date"
            aria-label="新任务截止日期"
            value={newDue}
            onChange={(e) => setNewDue(e.target.value)}
            className="gr-v2-nums rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-3 py-2 text-[13px] text-[var(--gr-text)] outline-none"
          />
          <label className="inline-flex items-center gap-1 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-3 py-2 text-[13px] text-[var(--gr-text-secondary)]">
            <input
              type="number"
              min={15}
              max={300}
              step={15}
              aria-label="预计时长分钟"
              value={newMinutes}
              onChange={(e) => setNewMinutes(Math.max(15, Number(e.target.value) || 30))}
              className="gr-v2-nums w-12 bg-transparent text-center text-[13px] text-[var(--gr-text)] outline-none"
            />
            <span>分钟</span>
          </label>
          <button
            type="submit"
            disabled={!newTitle.trim()}
            className="h-9 rounded-[var(--gr-r-control)] bg-[var(--gr-cta-bg)] px-4 text-[13px] font-semibold text-[var(--gr-cta-fg)] disabled:opacity-45"
          >
            添加
          </button>
          <button
            type="button"
            onClick={onCancelAddTask}
            className="h-9 rounded-[var(--gr-r-control)] px-3 text-[13px] text-[var(--gr-text-secondary)] hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
          >
            取消
          </button>
        </form>
      )}

      {/* MOBILE (< md): Vertical Stage Agenda */}
      <div className="gr-v2-scroll flex-1 overflow-y-auto px-4 py-4 md:hidden">
        <div className="space-y-5">
          {stages.map((stage) => {
            const stageGhosts = stage.title === ghostTargetStage ? ghostCreates : [];
            const doneInStage = stage.tasks.filter((t) => t.status === 'COMPLETED').length;
            return (
              <section key={stage.title} className="space-y-2.5">
                <div className="flex items-center justify-between px-1 text-[13.5px] font-semibold text-[var(--gr-text-secondary)]">
                  <span>{stage.title}</span>
                  <span className="gr-v2-nums text-[13px] text-[var(--gr-text-muted)]">
                    已完成 {doneInStage}/{stage.tasks.length}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {stage.tasks.map((task) => {
                    const ghostUpdate = updateMap.get(task.title);
                    const isCompleted = task.status === 'COMPLETED';
                    const isBlocked = task.status === 'BLOCKED';
                    const isOverdue = task.dueBadge === 'overdue' && !isCompleted;
                    const progressPct = Math.min(
                      100,
                      Math.round((task.actualMinutes / Math.max(1, task.plannedMinutes)) * 100),
                    );
                    return (
                      <div
                        key={task.id}
                        onClick={() => onSelectTask(task.id)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelectTask(task.id);
                          }
                        }}
                        className="gr-surface-card rounded-[var(--gr-r-card)] p-4"
                        style={{
                          borderColor:
                            ghostUpdate && mode !== 'before'
                              ? 'var(--gr-accent-border)'
                              : undefined,
                        }}
                      >
                        <div className="flex items-start gap-2.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggle(task.id);
                            }}
                            aria-label={
                              isCompleted
                                ? `标记「${task.title}」为未完成`
                                : `标记「${task.title}」为已完成`
                            }
                            className="mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full"
                            style={{
                              backgroundColor: isCompleted ? 'var(--gr-success)' : 'transparent',
                              border: isCompleted
                                ? '1.5px solid var(--gr-success)'
                                : isBlocked
                                  ? '1.5px solid var(--gr-danger)'
                                  : '1.5px solid var(--gr-text-muted)',
                              color: '#FFFFFF',
                            }}
                          >
                            {isCompleted && <Check className="h-3 w-3 stroke-[3]" />}
                          </button>

                          <div className="min-w-0 flex-1 space-y-2">
                            <p className="text-[14.5px] font-medium leading-snug text-[var(--gr-text)]">
                              {task.title}
                            </p>

                            {ghostUpdate && mode !== 'before' ? (
                              <div className="gr-v2-nums flex flex-wrap items-center gap-2 text-[13px]">
                                <span
                                  className="inline-flex items-center gap-1.5 rounded-[var(--gr-r-xs)] px-2.5 py-0.5 font-medium"
                                  style={{
                                    backgroundColor: 'var(--gr-accent-soft)',
                                    color: 'var(--gr-accent-text)',
                                  }}
                                >
                                  <span className="text-[var(--gr-text-muted)] line-through">
                                    {formatShortDate(task.dueDate)}
                                  </span>
                                  <ArrowRight className="h-3.5 w-3.5" />
                                  <span>
                                    {formatShortDate(ghostUpdate.newDueDate ?? task.dueDate)}
                                  </span>
                                </span>
                                <span className="text-[var(--gr-text-muted)]">
                                  预计 {ghostUpdate.plannedMinutes} 分钟
                                </span>
                              </div>
                            ) : (
                              <div className="gr-v2-nums flex flex-wrap items-center justify-between gap-2 text-[13px] text-[var(--gr-text-muted)]">
                                <span>
                                  {formatShortDate(task.dueDate)} 截止 · 已投入{' '}
                                  {task.actualMinutes}/{task.plannedMinutes} 分钟
                                </span>
                                {isOverdue && (
                                  <span className="font-semibold text-[var(--gr-danger)]">逾期</span>
                                )}
                                {isBlocked && !isOverdue && (
                                  <span className="font-semibold text-[var(--gr-danger)]">受阻</span>
                                )}
                                {isCompleted && (
                                  <span className="inline-flex items-center gap-1 font-medium text-[var(--gr-success)]">
                                    <Lock className="h-3 w-3" />
                                    已完成
                                  </span>
                                )}
                              </div>
                            )}

                            {task.status === 'IN_PROGRESS' && (
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                                <div
                                  className="h-full rounded-full bg-[var(--gr-accent)]"
                                  style={{ width: `${progressPct}%` }}
                                />
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {/* Mobile Ghost Added Card */}
                  {showPendingGhost &&
                    mode !== 'before' &&
                    stageGhosts.map((ghost) => (
                      <div
                        key={ghost.id}
                        className="flex items-start justify-between gap-2 rounded-[var(--gr-r-card)] p-4"
                        style={{
                          backgroundColor: 'var(--gr-ai-soft)',
                          border: '1px dashed var(--gr-ai-border)',
                        }}
                      >
                        <div className="min-w-0 space-y-1">
                          <p className="text-[14.5px] font-medium leading-snug text-[var(--gr-text)]">
                            {ghost.title}
                          </p>
                          <p className="gr-v2-nums text-[13px] font-medium text-[var(--gr-ai-text)]">
                            新增建议 · {formatShortDate(ghost.newDueDate ?? fallbackGhostDue)} ·{' '}
                            {ghost.plannedMinutes} 分钟
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onRemoveGhostDiff(ghost.id)}
                          aria-label="移除新增建议任务"
                          className="rounded-md p-1 text-[var(--gr-text-secondary)]"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                </div>
              </section>
            );
          })}
        </div>
      </div>

      {/* DESKTOP (>= md): Full-Height Edge-to-Edge Roadmap Grid */}
      <section
        aria-label="目标路线时间轴"
        className="gr-v2-scroll relative hidden min-h-0 flex-1 flex-col overflow-auto bg-[var(--bg-canvas)] md:flex"
      >
        <div className="flex min-h-full min-w-[960px] flex-1 flex-col">
          {/* Sticky Date Scale Header */}
          <div className="sticky top-0 z-30 grid shrink-0 grid-cols-[324px_1fr] border-b border-[var(--gr-border)] bg-[var(--bg-sidebar)] text-[13px]">
            <div className="flex items-center border-r border-[var(--gr-border)] px-6 py-2.5 font-medium text-[var(--gr-text-muted)]">
              任务与排期
            </div>
            <div
              className="gr-v2-nums"
              style={{
                display: 'grid',
                gridTemplateColumns: `repeat(${TOTAL_DAYS}, minmax(0, 1fr))`,
              }}
            >
              {days.map((d) => (
                <div
                  key={d.iso}
                  className="py-2.5 text-center"
                  style={{
                    color: d.isToday ? 'var(--gr-accent-text)' : 'var(--gr-text-muted)',
                    fontWeight: d.isToday || d.isMonthStart ? 600 : 400,
                    borderLeft: d.isMonday ? '1px solid var(--gr-border)' : undefined,
                  }}
                >
                  {d.label}
                </div>
              ))}
            </div>
          </div>

          {/* Stage-Grouped Swimlanes + Full-Height Background Gridlines */}
          <div className="relative flex flex-1 flex-col">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 grid grid-cols-[324px_1fr]"
            >
              <div className="border-r border-[var(--gr-border)]" />
              <div className="relative">
                <div
                  className="absolute inset-0"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: `repeat(${TOTAL_DAYS}, minmax(0, 1fr))`,
                  }}
                >
                  {days.map((d) => (
                    <div
                      key={d.iso}
                      style={{
                        borderLeft: d.isMonday
                          ? '1px solid var(--gr-border)'
                          : '1px solid var(--gr-row-hover)',
                      }}
                    />
                  ))}
                </div>
                {todayLinePct !== null && (
                  <div
                    className="absolute bottom-0 top-0 z-10 w-[1.5px]"
                    style={{
                      left: `${todayLinePct}%`,
                      backgroundColor: 'var(--gr-accent)',
                      opacity: 0.45,
                    }}
                  />
                )}
              </div>
            </div>

            {/* Foreground Stage Rows */}
            <div className="relative z-20 divide-y divide-[var(--gr-border)]">
              {stages.map((stage) => {
                const isCollapsed = Boolean(collapsedStages[stage.title]);
                const stageGhosts = stage.title === ghostTargetStage ? ghostCreates : [];
                const doneInStage = stage.tasks.filter((t) => t.status === 'COMPLETED').length;

                return (
                  <div key={stage.title}>
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedStages((prev) => ({
                          ...prev,
                          [stage.title]: !prev[stage.title],
                        }))
                      }
                      className="flex w-full items-center justify-between bg-[var(--bg-elevated)] px-6 py-2.5 text-left text-[13.5px] font-semibold text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)]"
                      style={{
                        borderBottom: isCollapsed ? 'none' : '1px solid var(--gr-border)',
                      }}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        {isCollapsed ? (
                          <ChevronRight className="h-4 w-4 text-[var(--gr-text-muted)]" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-[var(--gr-text-muted)]" />
                        )}
                        {stage.title}
                      </span>
                      <span className="gr-v2-nums text-[13px] font-normal text-[var(--gr-text-muted)]">
                        已完成 {doneInStage}/{stage.tasks.length}
                      </span>
                    </button>

                    {!isCollapsed && (
                      <div className="divide-y divide-[var(--gr-border)]">
                        {stage.tasks.map((task) => {
                          const ghostUpdate = updateMap.get(task.title);
                          const isSelected = selectedTaskId === task.id;
                          const isCompleted = task.status === 'COMPLETED';
                          const isBlocked = task.status === 'BLOCKED';
                          const isOverdue = task.dueBadge === 'overdue' && !isCompleted;
                          const progressPct = Math.min(
                            100,
                            Math.round((task.actualMinutes / Math.max(1, task.plannedMinutes)) * 100),
                          );

                          const origSpan = dateToSpan(
                            task.dueDate,
                            windowStartIso,
                            task.plannedMinutes >= 90 ? 4 : 3,
                          );
                          const nextSpan = ghostUpdate?.newDueDate
                            ? dateToSpan(ghostUpdate.newDueDate, windowStartIso, 3)
                            : origSpan;

                          const showOrigBar =
                            origSpan.visible &&
                            (!ghostUpdate || mode === 'before' || mode === 'compare');
                          const showNextBar = Boolean(
                            ghostUpdate &&
                              nextSpan.visible &&
                              (mode === 'compare' || mode === 'after'),
                          );
                          const connectorLeftPct = ((origSpan.endIdx + 1) / TOTAL_DAYS) * 100;
                          const connectorWidthPct = Math.max(
                            0,
                            (nextSpan.startIdx / TOTAL_DAYS) * 100 - connectorLeftPct,
                          );

                          return (
                            <div
                              key={task.id}
                              onClick={() => onSelectTask(task.id)}
                              role="button"
                              tabIndex={0}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  onSelectTask(task.id);
                                }
                              }}
                              className="group grid min-h-[72px] cursor-pointer grid-cols-[324px_1fr] transition-colors hover:bg-[var(--gr-row-hover)]"
                              style={{
                                backgroundColor: isSelected ? 'var(--gr-nav-active)' : undefined,
                              }}
                            >
                              {/* Left Task Cell */}
                              <div className="flex min-w-0 items-start gap-3 border-r border-[var(--gr-border)] bg-[var(--bg-canvas)]/85 px-6 py-3.5">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleToggle(task.id);
                                  }}
                                  aria-label={
                                    isCompleted
                                      ? `标记「${task.title}」为未完成`
                                      : `标记「${task.title}」为已完成`
                                  }
                                  className="mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full transition-colors"
                                  style={{
                                    backgroundColor: isCompleted
                                      ? 'var(--gr-success)'
                                      : 'transparent',
                                    border: isCompleted
                                      ? '1.5px solid var(--gr-success)'
                                      : isBlocked || isOverdue
                                        ? '1.5px solid var(--gr-danger)'
                                        : task.status === 'IN_PROGRESS'
                                          ? '1.5px solid var(--gr-accent)'
                                          : '1.5px solid var(--gr-text-muted)',
                                    color: '#FFFFFF',
                                  }}
                                >
                                  {isCompleted && <Check className="h-3 w-3 stroke-[3]" />}
                                </button>

                                <div className="min-w-0 flex-1">
                                  <div className="flex items-start gap-1.5">
                                    <span
                                      className={`line-clamp-2 text-[14px] font-medium leading-[1.4] ${
                                        isCompleted
                                          ? 'text-[var(--gr-text-secondary)]'
                                          : 'text-[var(--gr-text)]'
                                      }`}
                                    >
                                      {task.title}
                                    </span>
                                    {isCompleted && (
                                      <Lock
                                        aria-label="已完成锁定"
                                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--gr-success)]"
                                      />
                                    )}
                                  </div>
                                  <p className="gr-v2-nums mt-1 text-[13px] text-[var(--gr-text-muted)]">
                                    {ghostUpdate && mode !== 'before'
                                      ? `${formatShortDate(task.dueDate)} → ${formatShortDate(ghostUpdate.newDueDate ?? task.dueDate)} · ${ghostUpdate.plannedMinutes} 分钟`
                                      : `${formatShortDate(task.dueDate)} 截止 · ${task.plannedMinutes} 分钟`}
                                  </p>
                                </div>
                              </div>

                              {/* Right Date-Scaled Bar Track */}
                              <div className="relative flex items-center">
                                {showOrigBar && (
                                  <div
                                    className={`group/bar absolute z-20 flex h-9 items-center gap-1 overflow-hidden rounded-[var(--gr-r-control)] text-[13px] font-medium transition-all duration-200 ${
                                      isCompleted
                                        ? 'min-w-[76px] justify-center px-2.5'
                                        : 'justify-between px-2.5'
                                    }`}
                                    style={{
                                      ...spanStyle(origSpan.startIdx, origSpan.endIdx),
                                      backgroundColor:
                                        ghostUpdate && mode === 'compare'
                                          ? 'var(--bg-surface)'
                                          : isCompleted
                                            ? 'var(--gr-success-soft)'
                                            : isBlocked || isOverdue
                                              ? 'var(--gr-danger-soft)'
                                              : 'var(--bg-elevated)',
                                      color:
                                        ghostUpdate && mode === 'compare'
                                          ? 'var(--gr-text-muted)'
                                          : isCompleted
                                            ? 'var(--gr-success)'
                                            : isBlocked || isOverdue
                                              ? 'var(--gr-danger)'
                                              : 'var(--gr-text)',
                                      border:
                                        ghostUpdate && mode === 'compare'
                                          ? '1px dashed var(--gr-border-strong)'
                                          : isBlocked || isOverdue
                                            ? '1px solid var(--gr-danger-border)'
                                            : isCompleted
                                              ? '1px solid var(--gr-success-border)'
                                              : '1px solid var(--gr-border)',
                                    }}
                                  >
                                    {!isCompleted && !(ghostUpdate && mode === 'compare') && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleShift(task.id, -1);
                                        }}
                                        aria-label={`提前「${task.title}」1天`}
                                        className="rounded p-0.5 opacity-0 transition-opacity hover:bg-black/10 group-hover/bar:opacity-100"
                                      >
                                        <ChevronLeft className="h-3.5 w-3.5" />
                                      </button>
                                    )}

                                    <span
                                      className={`gr-v2-nums ${isCompleted ? 'whitespace-nowrap' : 'truncate'}`}
                                    >
                                      {ghostUpdate && mode === 'compare'
                                        ? `原 ${formatShortDate(task.dueDate)}`
                                        : isCompleted
                                          ? '已完成'
                                          : isOverdue
                                            ? `逾期 · ${formatShortDate(task.dueDate)}`
                                            : isBlocked
                                              ? `受阻 · ${formatShortDate(task.dueDate)}`
                                              : `进行中 · ${task.actualMinutes}/${task.plannedMinutes} 分钟`}
                                    </span>

                                    {!isCompleted && !(ghostUpdate && mode === 'compare') && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleShift(task.id, 1);
                                        }}
                                        aria-label={`顺延「${task.title}」1天`}
                                        className="rounded p-0.5 opacity-0 transition-opacity hover:bg-black/10 group-hover/bar:opacity-100"
                                      >
                                        <ChevronRight className="h-3.5 w-3.5" />
                                      </button>
                                    )}

                                    {task.status === 'IN_PROGRESS' && progressPct > 0 && (
                                      <span
                                        aria-hidden="true"
                                        className="absolute bottom-0 left-0 h-[2.5px] bg-[var(--gr-accent)]"
                                        style={{ width: `${progressPct}%` }}
                                      />
                                    )}
                                  </div>
                                )}

                                {ghostUpdate && mode === 'compare' && connectorWidthPct > 0 && (
                                  <div
                                    aria-hidden="true"
                                    className="pointer-events-none absolute z-10 flex items-center"
                                    style={{
                                      left: `${connectorLeftPct}%`,
                                      width: `${connectorWidthPct}%`,
                                    }}
                                  >
                                    <div className="h-[1.5px] w-full border-t border-dashed border-[var(--gr-accent)] opacity-70" />
                                    <ArrowRight className="-ml-1.5 h-3.5 w-3.5 shrink-0 text-[var(--gr-accent)]" />
                                  </div>
                                )}

                                {showNextBar && ghostUpdate && (
                                  <div
                                    aria-label={ghostUpdate.reason}
                                    className="absolute z-20 flex h-9 items-center rounded-[var(--gr-r-control)] px-3 text-[13px] font-medium transition-all duration-200"
                                    style={{
                                      ...spanStyle(nextSpan.startIdx, nextSpan.endIdx),
                                      backgroundColor: 'var(--gr-accent-soft)',
                                      color: 'var(--gr-accent-text)',
                                      border: '1px solid var(--gr-accent-border)',
                                    }}
                                  >
                                    <span className="gr-v2-nums whitespace-nowrap">
                                      {formatShortDate(ghostUpdate.newDueDate ?? task.dueDate)} ·{' '}
                                      {ghostUpdate.plannedMinutes} 分钟
                                    </span>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}

                        {/* Ghost-Added New Task Row */}
                        {showPendingGhost &&
                          mode !== 'before' &&
                          stageGhosts.map((ghost) => {
                            const ghostSpan = dateToSpan(
                              ghost.newDueDate ?? fallbackGhostDue,
                              windowStartIso,
                              3,
                            );
                            return (
                              <div
                                key={ghost.id}
                                className="grid min-h-[72px] grid-cols-[324px_1fr]"
                                style={{ backgroundColor: 'var(--gr-ai-soft)' }}
                              >
                                <div className="flex min-w-0 items-start justify-between gap-2 border-r border-[var(--gr-border)] px-6 py-3.5">
                                  <div className="flex min-w-0 items-start gap-2.5">
                                    <span
                                      className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full"
                                      style={{
                                        backgroundColor: 'var(--gr-ai-soft)',
                                        color: 'var(--gr-ai-text)',
                                        border: '1px solid var(--gr-ai-border)',
                                      }}
                                    >
                                      <Plus className="h-3.5 w-3.5" />
                                    </span>
                                    <div className="min-w-0">
                                      <p className="line-clamp-2 text-[14px] font-medium leading-[1.4] text-[var(--gr-text)]">
                                        {ghost.title}
                                      </p>
                                      <p className="gr-v2-nums mt-1 text-[13px] font-medium text-[var(--gr-ai-text)]">
                                        新增建议 ·{' '}
                                        {formatShortDate(ghost.newDueDate ?? fallbackGhostDue)} ·{' '}
                                        {ghost.plannedMinutes} 分钟
                                      </p>
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => onRemoveGhostDiff(ghost.id)}
                                    aria-label="移除新增建议任务"
                                    className="shrink-0 rounded-md p-1 text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-danger-soft)] hover:text-[var(--gr-danger)]"
                                  >
                                    <X className="h-4 w-4" />
                                  </button>
                                </div>

                                <div className="relative flex items-center">
                                  {ghostSpan.visible && (
                                    <div
                                      className="absolute z-20 flex h-9 items-center rounded-[var(--gr-r-control)] px-3 text-[13px] font-medium"
                                      style={{
                                        ...spanStyle(ghostSpan.startIdx, ghostSpan.endIdx),
                                        backgroundColor: 'var(--gr-ai-soft)',
                                        color: 'var(--gr-ai-text)',
                                        border: '1px dashed var(--gr-ai-border)',
                                      }}
                                    >
                                      <span className="gr-v2-nums whitespace-nowrap">
                                        新增 · {ghost.plannedMinutes} 分钟
                                      </span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
