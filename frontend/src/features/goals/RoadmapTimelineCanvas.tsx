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
import { addDays, daysBetween, todayISO } from '../../utils/due';
import type { V2GoalSummary, V2ProposalDiffItem, V2ProposalItem, V2TaskItem } from '../workspace/demoData';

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
  const allDates = [
    ...tasks.map((t) => t.dueDate),
    ...ghostDates,
  ].filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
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
  const ghostCreates = showPendingGhost ? proposal.diffs.filter((d) => d.operation === 'CREATE') : [];
  const updateMap = new Map<string, V2ProposalDiffItem>(
    showPendingGhost ? proposal.diffs.filter((d) => d.operation === 'UPDATE').map((d) => [d.title, d]) : [],
  );

  const stageNames = Array.from(new Set(tasks.map((t) => t.stageTitle))).sort((a, b) =>
    a.includes('阶段一') ? -1 : b.includes('阶段一') ? 1 : 0,
  );
  const stages = stageNames.map((title) => ({
    title,
    tasks: tasks.filter((t) => t.stageTitle === title),
  }));
  const ghostTargetStage = stages.find((s) => s.title.includes('阶段二'))?.title ?? stages[stages.length - 1]?.title;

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
  // 周负荷只取当前目标的口径：方案属于本目标时用方案值，否则按本目标任务的计划投入汇总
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
    setNewTitle('');
    onCancelAddTask();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Contextual Review Bar (Full-bleed Linear / GitHub PR bar — zero box clutter) */}
      {showPendingGhost && (
        <div
          role="region"
          aria-label="排期调整建议"
          className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-5 py-2.5 sm:px-8"
          style={{
            backgroundColor: 'var(--m3-ghost-bg)',
            borderBottom: '1px solid var(--m3-ghost-border)',
          }}
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-[13px]">
            <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--m3-primary)]" aria-hidden="true" />
            <span className="font-medium text-[var(--m3-on-surface)]">
              助手建议调整 {proposal.diffs.length} 项排期
            </span>
            <span className="hidden text-[var(--m3-on-surface-variant)] lg:inline">
              · {proposal.summary}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex rounded-lg bg-[var(--m3-card)] p-0.5 text-[12px] font-medium"
              style={{ border: '1px solid var(--m3-hairline)' }}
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
                    className="whitespace-nowrap rounded-md px-2.5 py-1 transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--m3-primary-container)' : 'transparent',
                      color: active ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-variant)',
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
              className="rounded-lg px-2.5 py-1.5 text-[12px] font-medium text-[var(--m3-on-surface-variant)] transition-colors hover:bg-[var(--m3-card)]"
            >
              放弃
            </button>
            <button
              type="button"
              onClick={onConfirmProposal}
              className="rounded-lg bg-[var(--m3-primary)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--m3-on-primary)] transition-colors hover:bg-[var(--m3-primary-hover)]"
            >
              应用变更
            </button>
          </div>
        </div>
      )}

      {/* Calendar Sub-Toolbar (Pure calendar controls + weekly load gauge) */}
      <div
        className="flex shrink-0 flex-wrap items-center justify-between gap-3 bg-[var(--m3-sidebar)]/65 px-5 py-2 sm:px-8"
        style={{ borderBottom: '1px solid var(--m3-hairline)' }}
      >
        <div className="flex items-center gap-2.5">
          <span className="gr-v2-nums text-[13px] font-semibold text-[var(--m3-on-surface)]">{windowRangeTitle}</span>
          <div
            className="hidden items-center rounded-lg bg-[var(--m3-card)] md:inline-flex"
            style={{ border: '1px solid var(--m3-hairline)' }}
          >
            <button
              type="button"
              onClick={() => setDayOffset((v) => Math.max(-180, v - 3))}
              aria-label="前移日期窗口"
              className="p-1 text-[var(--m3-on-surface-variant)] transition-colors hover:text-[var(--m3-on-surface)]"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setDayOffset(daysBetween(baseWindowStart, addDays(today, -DEFAULT_PAST_DAYS)))}
              className="px-2 py-0.5 text-[11.5px] font-medium text-[var(--m3-on-surface-variant)] transition-colors hover:text-[var(--m3-on-surface)]"
            >
              今天
            </button>
            <button
              type="button"
              onClick={() => setDayOffset((v) => Math.min(180, v + 3))}
              aria-label="后移日期窗口"
              className="p-1 text-[var(--m3-on-surface-variant)] transition-colors hover:text-[var(--m3-on-surface)]"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <span className="hidden text-[11.5px] text-[var(--m3-on-surface-muted)] xl:inline">
            悬停排期条可微调日期 · 点击任务记录进展
          </span>
        </div>

        <div className="flex items-center gap-2.5 text-[12px] text-[var(--m3-on-surface-variant)]">
          <span>本周计划</span>
          <div className="h-1.5 w-20 overflow-hidden rounded-full bg-[var(--m3-surface-high)]">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{ width: `${loadPct}%`, backgroundColor: 'var(--m3-primary)' }}
            />
          </div>
          <span className="gr-v2-nums font-medium text-[var(--m3-on-surface)]">
            {weeklyPlannedMinutes} / {goal.weeklyCapacityMinutes} 分钟
          </span>
        </div>
      </div>

      {/* Inline Quick-Add Form (Shared cleanly across Mobile & Desktop!) */}
      {addingTask && (
        <form
          onSubmit={submitNewTask}
          className="flex shrink-0 flex-wrap items-center gap-2 bg-[var(--m3-surface-low)] px-5 py-2.5 sm:px-8"
          style={{ borderBottom: '1px solid var(--m3-hairline)' }}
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
            className="min-w-[200px] flex-1 rounded-lg bg-[var(--m3-card)] px-3 py-1.5 text-[13px] text-[var(--m3-on-surface)] outline-none"
            style={{ border: '1px solid var(--m3-primary)' }}
          />
          <input
            type="date"
            aria-label="新任务截止日期"
            value={newDue}
            onChange={(e) => setNewDue(e.target.value)}
            className="gr-v2-nums rounded-lg bg-[var(--m3-card)] px-2.5 py-1.5 text-[12px] text-[var(--m3-on-surface)] outline-none"
            style={{ border: '1px solid var(--m3-hairline)' }}
          />
          <label
            className="inline-flex items-center rounded-lg bg-[var(--m3-card)] px-2.5 py-1.5 text-[12px] text-[var(--m3-on-surface-variant)]"
            style={{ border: '1px solid var(--m3-hairline)' }}
          >
            <input
              type="number"
              min={15}
              max={300}
              step={15}
              aria-label="预计时长分钟"
              value={newMinutes}
              onChange={(e) => setNewMinutes(Math.max(15, Number(e.target.value) || 30))}
              className="gr-v2-nums w-10 bg-transparent text-center text-[12px] text-[var(--m3-on-surface)] outline-none"
            />
            <span>分钟</span>
          </label>
          <button
            type="submit"
            disabled={!newTitle.trim()}
            className="rounded-lg bg-[var(--m3-primary)] px-3 py-1.5 text-[12px] font-medium text-[var(--m3-on-primary)] disabled:opacity-40"
          >
            添加
          </button>
          <button
            type="button"
            onClick={onCancelAddTask}
            className="rounded-lg px-2 py-1.5 text-[12px] text-[var(--m3-on-surface-variant)] hover:bg-[var(--m3-surface-container)]"
          >
            取消
          </button>
        </form>
      )}

      {/* =====================================================================
          MOBILE (< md): Native Vertical Stage Agenda (100% readable, ZERO Gantt scroll trap!)
         ===================================================================== */}
      <div className="gr-v2-scroll flex-1 overflow-y-auto px-4 py-4 md:hidden">
        <div className="space-y-5">
          {stages.map((stage) => {
            const stageGhosts = stage.title === ghostTargetStage ? ghostCreates : [];
            const doneInStage = stage.tasks.filter((t) => t.status === 'COMPLETED').length;
            return (
              <section key={stage.title} className="space-y-2">
                <div className="flex items-center justify-between px-1 text-[12px] font-medium text-[var(--m3-on-surface-variant)]">
                  <span>{stage.title}</span>
                  <span className="gr-v2-nums text-[11px] text-[var(--m3-on-surface-muted)]">
                    已完成 {doneInStage}/{stage.tasks.length}
                  </span>
                </div>

                <div className="space-y-2">
                  {stage.tasks.map((task) => {
                    const ghostUpdate = updateMap.get(task.title);
                    const isCompleted = task.status === 'COMPLETED';
                    const isBlocked = task.status === 'BLOCKED';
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
                        className="rounded-xl bg-[var(--m3-card)] p-3.5"
                        style={{
                          border:
                            ghostUpdate && mode !== 'before'
                              ? '1px solid var(--m3-ghost-border)'
                              : '1px solid var(--m3-hairline)',
                          boxShadow: 'var(--m3-shadow-card)',
                        }}
                      >
                        <div className="flex items-start gap-2.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleComplete(task.id);
                            }}
                            aria-label={isCompleted ? `标记「${task.title}」为未完成` : `标记「${task.title}」为已完成`}
                            className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full"
                            style={{
                              backgroundColor: isCompleted ? 'var(--gr-success)' : 'transparent',
                              border: isCompleted
                                ? '1.5px solid var(--gr-success)'
                                : isBlocked
                                  ? '1.5px solid var(--gr-danger)'
                                  : '1.5px solid var(--gr-text-muted)',
                              color: 'var(--gr-on-accent)',
                            }}
                          >
                            {isCompleted && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                          </button>

                          <div className="min-w-0 flex-1 space-y-1.5">
                            <p className="text-[13.5px] font-medium leading-snug text-[var(--m3-on-surface)]">
                              {task.title}
                            </p>

                            {ghostUpdate && mode !== 'before' ? (
                              <div className="gr-v2-nums flex flex-wrap items-center gap-1.5 text-[11.5px]">
                                <span className="inline-flex items-center gap-1 rounded-md bg-[var(--m3-primary-container)] px-2 py-0.5 font-medium text-[var(--m3-on-primary-container)]">
                                  <span className="opacity-65 line-through">{formatShortDate(task.dueDate)}</span>
                                  <ArrowRight className="h-3 w-3" />
                                  <span>{formatShortDate(ghostUpdate.newDueDate ?? task.dueDate)}</span>
                                </span>
                                <span className="text-[var(--m3-on-surface-muted)]">
                                  预计 {ghostUpdate.plannedMinutes} 分钟
                                </span>
                              </div>
                            ) : (
                              <div className="gr-v2-nums flex items-center justify-between text-[11.5px] text-[var(--m3-on-surface-muted)]">
                                <span>
                                  {formatShortDate(task.dueDate)} 截止 · 已投入 {task.actualMinutes}/{task.plannedMinutes} 分钟
                                </span>
                                {isBlocked && (
                                  <span className="font-medium text-[var(--m3-danger)]">受阻</span>
                                )}
                                {isCompleted && (
                                  <span className="inline-flex items-center gap-1 font-medium text-[var(--m3-success)]">
                                    <Lock className="h-2.5 w-2.5" />
                                    已完成
                                  </span>
                                )}
                              </div>
                            )}

                            {task.status === 'IN_PROGRESS' && (
                              <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--m3-surface-container)]">
                                <div
                                  className="h-full rounded-full bg-[var(--m3-primary)]"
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
                        className="flex items-start justify-between gap-2 rounded-xl p-3.5"
                        style={{
                          backgroundColor: 'var(--m3-ghost-bg)',
                          border: '1px dashed var(--m3-primary)',
                        }}
                      >
                        <div className="min-w-0 space-y-1">
                          <p className="text-[13.5px] font-medium leading-snug text-[var(--m3-on-surface)]">
                            {ghost.title}
                          </p>
                          <p className="gr-v2-nums text-[11.5px] font-medium text-[var(--m3-primary)]">
                            新增建议 · {formatShortDate(ghost.newDueDate ?? fallbackGhostDue)} · {ghost.plannedMinutes} 分钟
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onRemoveGhostDiff(ghost.id)}
                          aria-label="移除新增建议任务"
                          className="rounded-md p-1 text-[var(--m3-on-surface-muted)]"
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

      {/* =====================================================================
          DESKTOP (>= md): Full-Height Edge-to-Edge Linear Roadmap Grid (ZERO Dead Void!)
         ===================================================================== */}
      <section
        aria-label="目标路线时间轴"
        className="gr-v2-scroll relative hidden min-h-0 flex-1 flex-col overflow-auto bg-[var(--m3-bg)] md:flex"
      >
        <div className="flex min-h-full min-w-[920px] flex-1 flex-col">
          {/* Sticky Date Scale Header */}
          <div
            className="sticky top-0 z-30 grid shrink-0 grid-cols-[316px_1fr] bg-[var(--m3-sidebar)] text-[11.5px]"
            style={{ borderBottom: '1px solid var(--m3-hairline)' }}
          >
            <div
              className="flex items-center px-6 py-2 font-medium text-[var(--m3-on-surface-muted)]"
              style={{ borderRight: '1px solid var(--m3-hairline)' }}
            >
              任务与排期
            </div>
            <div
              className="gr-v2-nums"
              style={{ display: 'grid', gridTemplateColumns: `repeat(${TOTAL_DAYS}, minmax(0, 1fr))` }}
            >
              {days.map((d) => (
                <div
                  key={d.iso}
                  className="py-2 text-center"
                  style={{
                    color: d.isToday ? 'var(--m3-primary)' : 'var(--m3-on-surface-muted)',
                    fontWeight: d.isToday || d.isMonthStart ? 600 : 400,
                    borderLeft: d.isMonday ? '1px solid var(--m3-hairline)' : undefined,
                  }}
                >
                  {d.label}
                </div>
              ))}
            </div>
          </div>

          {/* Stage-Grouped Swimlanes + Full-Height Background Gridlines */}
          <div className="relative flex flex-1 flex-col">
            {/* Continuous Full-Height Grid Columns + Today Line extending all the way down (Zero Dead Void!) */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 grid grid-cols-[316px_1fr]"
            >
              <div style={{ borderRight: '1px solid var(--m3-hairline)' }} />
              <div className="relative">
                <div
                  className="absolute inset-0"
                  style={{ display: 'grid', gridTemplateColumns: `repeat(${TOTAL_DAYS}, minmax(0, 1fr))` }}
                >
                  {days.map((d) => (
                    <div
                      key={d.iso}
                      style={{
                        borderLeft:
                          d.isMonday ? '1px solid var(--gr-border)' : '1px solid var(--gr-row-hover)',
                      }}
                    />
                  ))}
                </div>
                {todayLinePct !== null && (
                  <div
                    className="absolute bottom-0 top-0 z-10 w-[1.5px]"
                    style={{ left: `${todayLinePct}%`, backgroundColor: 'var(--m3-primary)', opacity: 0.38 }}
                  />
                )}
              </div>
            </div>

            {/* Foreground Stage Rows */}
            <div className="relative z-20 divide-y divide-[var(--m3-hairline)]">
              {stages.map((stage) => {
                const isCollapsed = Boolean(collapsedStages[stage.title]);
                const stageGhosts = stage.title === ghostTargetStage ? ghostCreates : [];
                const doneInStage = stage.tasks.filter((t) => t.status === 'COMPLETED').length;

                return (
                  <div key={stage.title}>
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedStages((prev) => ({ ...prev, [stage.title]: !prev[stage.title] }))
                      }
                      className="flex w-full items-center justify-between bg-[var(--gr-surface-subtle)] px-6 py-2 text-left text-[12px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)]"
                      style={{ borderBottom: isCollapsed ? 'none' : '1px solid var(--m3-hairline)' }}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        {isCollapsed ? (
                          <ChevronRight className="h-3.5 w-3.5 text-[var(--m3-on-surface-muted)]" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 text-[var(--m3-on-surface-muted)]" />
                        )}
                        {stage.title}
                      </span>
                      <span className="gr-v2-nums text-[11.5px] text-[var(--m3-on-surface-muted)]">
                        已完成 {doneInStage}/{stage.tasks.length}
                      </span>
                    </button>

                    {!isCollapsed && (
                      <div className="divide-y divide-[var(--m3-hairline)]">
                        {stage.tasks.map((task) => {
                          const ghostUpdate = updateMap.get(task.title);
                          const isSelected = selectedTaskId === task.id;
                          const isCompleted = task.status === 'COMPLETED';
                          const isBlocked = task.status === 'BLOCKED';
                          const progressPct = Math.min(
                            100,
                            Math.round((task.actualMinutes / Math.max(1, task.plannedMinutes)) * 100),
                          );

                          const origSpan = dateToSpan(task.dueDate, windowStartIso, task.plannedMinutes >= 90 ? 4 : 3);
                          const nextSpan = ghostUpdate?.newDueDate
                            ? dateToSpan(ghostUpdate.newDueDate, windowStartIso, 3)
                            : origSpan;

                          const showOrigBar =
                            origSpan.visible && (!ghostUpdate || mode === 'before' || mode === 'compare');
                          const showNextBar = Boolean(
                            ghostUpdate && nextSpan.visible && (mode === 'compare' || mode === 'after'),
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
                              className="group grid min-h-[66px] cursor-pointer grid-cols-[316px_1fr] transition-colors hover:bg-[var(--m3-surface-low)]/55"
                              style={{
                                backgroundColor: isSelected ? 'var(--m3-primary-container)' : undefined,
                              }}
                            >
                              {/* Wide 316px Left Cell with Full 2-Line Readable Title (ZERO `...`!) */}
                              <div
                                className="flex min-w-0 items-start gap-2.5 bg-[var(--m3-bg)]/80 px-6 py-3"
                                style={{ borderRight: '1px solid var(--m3-hairline)' }}
                              >
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onToggleComplete(task.id);
                                  }}
                                  aria-label={isCompleted ? `标记「${task.title}」为未完成` : `标记「${task.title}」为已完成`}
                                  className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition-colors"
                                  style={{
                                    backgroundColor: isCompleted ? 'var(--gr-success)' : 'transparent',
                                    border: isCompleted
                                      ? '1.5px solid var(--gr-success)'
                                      : isBlocked
                                        ? '1.5px solid var(--gr-danger)'
                                        : task.status === 'IN_PROGRESS'
                                          ? '1.5px solid var(--gr-accent)'
                                          : '1.5px solid var(--gr-text-muted)',
                                    color: 'var(--gr-on-accent)',
                                  }}
                                >
                                  {isCompleted && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                                </button>

                                <div className="min-w-0 flex-1">
                                  <div className="flex items-start gap-1.5">
                                    <span
                                      className={`line-clamp-2 text-[13px] font-medium leading-[1.38] ${
                                        isCompleted ? 'text-[var(--m3-on-surface-variant)]' : 'text-[var(--m3-on-surface)]'
                                      }`}
                                    >
                                      {task.title}
                                    </span>
                                    {isCompleted && (
                                      <Lock aria-label="已完成锁定" className="mt-0.5 h-3 w-3 shrink-0 text-[var(--m3-success)]" />
                                    )}
                                  </div>
                                  <p className="gr-v2-nums mt-0.5 text-[11px] text-[var(--m3-on-surface-muted)]">
                                    {ghostUpdate && mode !== 'before'
                                      ? `${formatShortDate(task.dueDate)} → ${formatShortDate(ghostUpdate.newDueDate ?? task.dueDate)} · ${ghostUpdate.plannedMinutes} 分钟`
                                      : `${formatShortDate(task.dueDate)} 截止 · ${task.plannedMinutes} 分钟`}
                                  </p>
                                </div>
                              </div>

                              {/* Right Date-Scaled Bar Track with Direct Manipulation (‹ / › 1-day shift!) */}
                              <div className="relative flex items-center">
                                {showOrigBar && (
                                  <div
                                    className={`group/bar absolute z-20 flex h-8 items-center gap-1 overflow-hidden rounded-lg text-[11.5px] font-medium transition-all duration-200 ${
                                      isCompleted
                                        ? 'min-w-[68px] justify-center px-2'
                                        : 'justify-between px-2.5'
                                    }`}
                                    style={{
                                      ...spanStyle(origSpan.startIdx, origSpan.endIdx),
                                      backgroundColor:
                                        ghostUpdate && mode === 'compare'
                                          ? 'var(--m3-card)'
                                          : isCompleted
                                            ? 'var(--m3-success-container)'
                                            : isBlocked
                                              ? 'var(--m3-danger-container)'
                                              : 'var(--m3-surface-low)',
                                      color:
                                        ghostUpdate && mode === 'compare'
                                          ? 'var(--m3-on-surface-muted)'
                                          : isCompleted
                                            ? 'var(--m3-success)'
                                            : isBlocked
                                              ? 'var(--m3-danger)'
                                              : 'var(--m3-on-surface)',
                                      border:
                                        ghostUpdate && mode === 'compare'
                                          ? '1px dashed var(--m3-hairline-strong)'
                                          : isBlocked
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
                                          onShiftTaskDate(task.id, -1);
                                        }}
                                        aria-label={`提前「${task.title}」1天`}
                                        className="rounded p-0.5 opacity-0 transition-opacity hover:bg-black/8 group-hover/bar:opacity-100"
                                      >
                                        <ChevronLeft className="h-3 w-3" />
                                      </button>
                                    )}

                                    <span className={`gr-v2-nums ${isCompleted ? 'whitespace-nowrap' : 'truncate'}`}>
                                      {ghostUpdate && mode === 'compare'
                                        ? `原 ${formatShortDate(task.dueDate)}`
                                        : isCompleted
                                          ? '已完成'
                                          : isBlocked
                                            ? `受阻 · ${formatShortDate(task.dueDate)}`
                                            : `进行中 · ${task.actualMinutes}/${task.plannedMinutes} 分钟`}
                                    </span>

                                    {!isCompleted && !(ghostUpdate && mode === 'compare') && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          onShiftTaskDate(task.id, 1);
                                        }}
                                        aria-label={`顺延「${task.title}」1天`}
                                        className="rounded p-0.5 opacity-0 transition-opacity hover:bg-black/8 group-hover/bar:opacity-100"
                                      >
                                        <ChevronRight className="h-3 w-3" />
                                      </button>
                                    )}

                                    {task.status === 'IN_PROGRESS' && progressPct > 0 && (
                                      <span
                                        aria-hidden="true"
                                        className="absolute bottom-0 left-0 h-[2.5px] bg-[var(--m3-primary)]"
                                        style={{ width: `${progressPct}%` }}
                                      />
                                    )}
                                  </div>
                                )}

                                {ghostUpdate && mode === 'compare' && connectorWidthPct > 0 && (
                                  <div
                                    aria-hidden="true"
                                    className="pointer-events-none absolute z-10 flex items-center"
                                    style={{ left: `${connectorLeftPct}%`, width: `${connectorWidthPct}%` }}
                                  >
                                    <div className="h-[1.5px] w-full border-t border-dashed border-[var(--m3-primary)] opacity-60" />
                                    <ArrowRight className="-ml-1.5 h-3 w-3 shrink-0 text-[var(--m3-primary)] opacity-80" />
                                  </div>
                                )}

                                {showNextBar && ghostUpdate && (
                                  <div
                                    aria-label={ghostUpdate.reason}
                                    className="absolute z-20 flex h-8 items-center rounded-lg px-2.5 text-[11.5px] font-medium transition-all duration-200"
                                    style={{
                                      ...spanStyle(nextSpan.startIdx, nextSpan.endIdx),
                                      backgroundColor: 'var(--m3-primary-container)',
                                      color: 'var(--m3-on-primary-container)',
                                      border: '1px solid var(--m3-ghost-border)',
                                    }}
                                  >
                                    <span className="gr-v2-nums whitespace-nowrap">
                                      {formatShortDate(ghostUpdate.newDueDate ?? task.dueDate)} · {ghostUpdate.plannedMinutes} 分钟
                                    </span>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}

                        {/* Ghost-Added New Task Row (Full 2-line readable title!) */}
                        {showPendingGhost &&
                          mode !== 'before' &&
                          stageGhosts.map((ghost) => {
                            const ghostSpan = dateToSpan(ghost.newDueDate ?? fallbackGhostDue, windowStartIso, 3);
                            return (
                              <div
                                key={ghost.id}
                                className="grid min-h-[66px] grid-cols-[316px_1fr]"
                                style={{ backgroundColor: 'var(--m3-ghost-bg)' }}
                              >
                                <div
                                  className="flex min-w-0 items-start justify-between gap-2 px-6 py-3"
                                  style={{ borderRight: '1px solid var(--m3-hairline)' }}
                                >
                                  <div className="flex min-w-0 items-start gap-2.5">
                                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--m3-primary-container)] text-[var(--m3-primary)]">
                                      <Plus className="h-3 w-3" />
                                    </span>
                                    <div className="min-w-0">
                                      <p className="line-clamp-2 text-[13px] font-medium leading-[1.38] text-[var(--m3-on-surface)]">
                                        {ghost.title}
                                      </p>
                                      <p className="gr-v2-nums mt-0.5 text-[11px] font-medium text-[var(--m3-primary)]">
                                        新增建议 · {formatShortDate(ghost.newDueDate ?? fallbackGhostDue)} · {ghost.plannedMinutes} 分钟
                                      </p>
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => onRemoveGhostDiff(ghost.id)}
                                    aria-label="移除新增建议任务"
                                    className="shrink-0 rounded-md p-1 text-[var(--m3-on-surface-muted)] transition-colors hover:bg-[var(--m3-danger-container)] hover:text-[var(--m3-danger)]"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </div>

                                <div className="relative flex items-center">
                                  {ghostSpan.visible && (
                                    <div
                                      className="absolute z-20 flex h-8 items-center rounded-lg px-2.5 text-[11.5px] font-medium"
                                      style={{
                                        ...spanStyle(ghostSpan.startIdx, ghostSpan.endIdx),
                                        backgroundColor: 'var(--m3-primary-container)',
                                        color: 'var(--m3-on-primary-container)',
                                        border: '1px dashed var(--m3-primary)',
                                      }}
                                    >
                                      <span className="gr-v2-nums whitespace-nowrap">新增 · {ghost.plannedMinutes} 分钟</span>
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
