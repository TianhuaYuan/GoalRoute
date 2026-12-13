import { useState } from 'react';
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
import type { V2GoalSummary, V2ProposalDiffItem, V2ProposalItem, V2TaskItem } from '../workspace/v2DemoData';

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
  onRemoveGhostDiff: (diffId: string) => void;
  onConfirmProposal: () => void;
  onRejectProposal: () => void;
}

type DiffViewMode = 'before' | 'compare' | 'after';

const TOTAL_DAYS = 16;
const BASE_START_DAY = 5; // 2026-12-05 -> 2026-12-20
const TODAY_DAY = 12; // 2026-12-12

function buildDays(offsetDays: number) {
  return Array.from({ length: TOTAL_DAYS }, (_, idx) => {
    const day = BASE_START_DAY + offsetDays + idx;
    const isToday = day === TODAY_DAY;
    return {
      index: idx,
      day,
      label: String(day),
      isToday,
    };
  });
}

function dateToSpan(
  dueDate: string,
  startDay: number,
  durationDays = 3,
): { startIdx: number; endIdx: number; visible: boolean } {
  const dayNum = Number(dueDate.slice(-2));
  const rawEnd = Number.isFinite(dayNum) ? dayNum - startDay : 6;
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
  onRemoveGhostDiff,
  onConfirmProposal,
  onRejectProposal,
}: RoadmapTimelineCanvasProps) {
  const [mode, setMode] = useState<DiffViewMode>('compare');
  const [dayOffset, setDayOffset] = useState(0);
  const [collapsedStages, setCollapsedStages] = useState<Record<string, boolean>>({});
  const [newTitle, setNewTitle] = useState('');
  const [newDue, setNewDue] = useState('2026-12-16');
  const [newMinutes, setNewMinutes] = useState(60);

  const showPendingGhost = proposal.status === 'PENDING_REVIEW' && proposal.goalId === goal.id;
  const ghostCreates = showPendingGhost ? proposal.diffs.filter((d) => d.operation === 'CREATE') : [];
  const updateMap = new Map<string, V2ProposalDiffItem>(
    showPendingGhost ? proposal.diffs.filter((d) => d.operation === 'UPDATE').map((d) => [d.title, d]) : [],
  );

  // Preserve chronological stage order: Stage 1 -> Stage 2
  const stageNames = Array.from(new Set(tasks.map((t) => t.stageTitle))).sort((a, b) =>
    a.includes('阶段一') ? -1 : b.includes('阶段一') ? 1 : 0,
  );
  const stages = stageNames.map((title) => ({
    title,
    tasks: tasks.filter((t) => t.stageTitle === title),
  }));
  const ghostTargetStage = stages.find((s) => s.title.includes('阶段二'))?.title ?? stages[stages.length - 1]?.title;

  const days = buildDays(dayOffset);
  const startDay = BASE_START_DAY + dayOffset;
  const todayColIdx = days.findIndex((d) => d.isToday);
  const todayLinePct = todayColIdx >= 0 ? ((todayColIdx + 0.5) / TOTAL_DAYS) * 100 : null;
  const loadPct = Math.min(100, Math.round((proposal.weeklyPlannedMinutes / goal.weeklyCapacityMinutes) * 100));

  const submitNewTask = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTitle.trim();
    if (!clean) return;
    onCreateTask(clean, newDue, newMinutes);
    setNewTitle('');
    onCancelAddTask();
  };

  return (
    <div className="space-y-3">
      {/* Separated Contextual Review Bar (Linear / GitHub PR pattern — never crowds calendar toolbar!) */}
      {showPendingGhost && (
        <div
          role="region"
          aria-label="排期调整建议"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-2.5"
          style={{
            backgroundColor: 'var(--m3-ghost-bg)',
            border: '1px solid var(--m3-ghost-border)',
          }}
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-[13px]">
            <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--m3-primary)]" aria-hidden="true" />
            <span className="font-medium text-[var(--m3-on-surface)]">
              助手建议调整 {proposal.diffs.length} 项排期
            </span>
            <span className="hidden text-[var(--m3-on-surface-variant)] md:inline">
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

      {/* Main Linear-Style Calendar Roadmap Card */}
      <section
        aria-label="目标路线时间轴"
        className="overflow-hidden rounded-2xl bg-[var(--m3-card)]"
        style={{ border: '1px solid var(--m3-hairline)', boxShadow: 'var(--m3-shadow-card)' }}
      >
        {/* Pure Calendar Navigation Toolbar (Never wraps into clutter!) */}
        <div
          className="flex flex-wrap items-center justify-between gap-3 bg-[var(--m3-sidebar)] px-4 py-2.5 sm:px-5"
          style={{ borderBottom: '1px solid var(--m3-hairline)' }}
        >
          <div className="flex items-center gap-2">
            <span className="gr-v2-nums text-[13px] font-semibold text-[var(--m3-on-surface)]">2026年12月</span>
            <div
              className="inline-flex items-center rounded-lg bg-[var(--m3-card)]"
              style={{ border: '1px solid var(--m3-hairline)' }}
            >
              <button
                type="button"
                onClick={() => setDayOffset((v) => Math.max(-5, v - 3))}
                aria-label="前移日期窗口"
                className="p-1 text-[var(--m3-on-surface-variant)] transition-colors hover:text-[var(--m3-on-surface)]"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setDayOffset(0)}
                className="px-2 py-0.5 text-[11.5px] font-medium text-[var(--m3-on-surface-variant)] transition-colors hover:text-[var(--m3-on-surface)]"
              >
                今天
              </button>
              <button
                type="button"
                onClick={() => setDayOffset((v) => Math.min(8, v + 3))}
                aria-label="后移日期窗口"
                className="p-1 text-[var(--m3-on-surface-variant)] transition-colors hover:text-[var(--m3-on-surface)]"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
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
              {proposal.weeklyPlannedMinutes} / {goal.weeklyCapacityMinutes} 分钟
            </span>
          </div>
        </div>

        {/* Horizontal Scrollable Swimlane Grid */}
        <div className="gr-v2-scroll overflow-x-auto">
          <div className="min-w-[860px]">
            {/* Sticky Date Scale Header */}
            <div
              className="grid grid-cols-[208px_1fr] bg-[var(--m3-sidebar)]/50 text-[11px] sm:grid-cols-[288px_1fr]"
              style={{ borderBottom: '1px solid var(--m3-hairline)' }}
            >
              <div
                className="flex items-center px-4 py-2 font-medium text-[var(--m3-on-surface-muted)] sm:px-5"
                style={{ borderRight: '1px solid var(--m3-hairline)' }}
              >
                任务
              </div>
              <div
                className="gr-v2-nums"
                style={{ display: 'grid', gridTemplateColumns: `repeat(${TOTAL_DAYS}, minmax(0, 1fr))` }}
              >
                {days.map((d) => (
                  <div
                    key={d.day}
                    className="py-2 text-center"
                    style={{
                      color: d.isToday ? 'var(--m3-primary)' : 'var(--m3-on-surface-muted)',
                      fontWeight: d.isToday ? 600 : 400,
                      borderLeft: d.day === 13 ? '1px solid var(--m3-hairline)' : undefined,
                    }}
                  >
                    {d.isToday ? '今天' : `${d.label}日`}
                  </div>
                ))}
              </div>
            </div>

            {/* Stage-Grouped Swimlanes */}
            <div className="divide-y divide-[var(--m3-hairline)]">
              {stages.map((stage) => {
                const isCollapsed = Boolean(collapsedStages[stage.title]);
                const stageGhosts = stage.title === ghostTargetStage ? ghostCreates : [];
                const doneInStage = stage.tasks.filter((t) => t.status === 'COMPLETED').length;

                return (
                  <div key={stage.title}>
                    {/* Collapsible Stage Divider Header */}
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedStages((prev) => ({ ...prev, [stage.title]: !prev[stage.title] }))
                      }
                      className="flex w-full items-center justify-between bg-[var(--m3-sidebar)]/40 px-4 py-1.5 text-left text-[11.5px] font-medium text-[var(--m3-on-surface-variant)] transition-colors hover:bg-[var(--m3-surface-low)] sm:px-5"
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
                      <span className="gr-v2-nums text-[11px] text-[var(--m3-on-surface-muted)]">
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

                          const origSpan = dateToSpan(task.dueDate, startDay, task.plannedMinutes >= 90 ? 4 : 3);
                          const nextSpan = ghostUpdate?.newDueDate
                            ? dateToSpan(ghostUpdate.newDueDate, startDay, 3)
                            : origSpan;

                          const showOrigBar = origSpan.visible && (!ghostUpdate || mode === 'before' || mode === 'compare');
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
                              className="grid cursor-pointer grid-cols-[208px_1fr] transition-colors hover:bg-[var(--m3-surface-low)]/70 sm:grid-cols-[288px_1fr]"
                              style={{
                                backgroundColor: isSelected ? 'var(--m3-primary-container)' : undefined,
                              }}
                            >
                              {/* Left Task Label Cell (Wide 288px + 1-Click Completion Circle!) */}
                              <div
                                className="flex min-w-0 items-center gap-2.5 px-4 py-3 sm:px-5"
                                style={{ borderRight: '1px solid var(--m3-hairline)' }}
                              >
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onToggleComplete(task.id);
                                  }}
                                  aria-label={isCompleted ? `标记「${task.title}」为未完成` : `标记「${task.title}」为已完成`}
                                  className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition-colors"
                                  style={{
                                    backgroundColor: isCompleted ? 'var(--m3-success)' : 'transparent',
                                    border: isCompleted
                                      ? '1.5px solid var(--m3-success)'
                                      : isBlocked
                                        ? '1.5px solid var(--m3-danger)'
                                        : task.status === 'IN_PROGRESS'
                                          ? '1.5px solid var(--m3-primary)'
                                          : '1.5px solid var(--m3-on-surface-muted)',
                                    color: '#ffffff',
                                  }}
                                >
                                  {isCompleted && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                                </button>

                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      title={task.title}
                                      className={`truncate text-[13px] font-medium ${
                                        isCompleted ? 'text-[var(--m3-on-surface-variant)]' : 'text-[var(--m3-on-surface)]'
                                      }`}
                                    >
                                      {task.title}
                                    </span>
                                    {isCompleted && (
                                      <Lock aria-label="已完成锁定" className="h-3 w-3 shrink-0 text-[var(--m3-success)]" />
                                    )}
                                  </div>
                                  <p className="gr-v2-nums mt-0.5 text-[11px] text-[var(--m3-on-surface-muted)]">
                                    {ghostUpdate && mode !== 'before'
                                      ? `${formatShortDate(task.dueDate)} → ${formatShortDate(ghostUpdate.newDueDate ?? task.dueDate)} · ${ghostUpdate.plannedMinutes} 分钟`
                                      : `${formatShortDate(task.dueDate)} 截止 · ${task.plannedMinutes} 分钟`}
                                  </p>
                                </div>
                              </div>

                              {/* Right Date-Scaled Swimlane Track */}
                              <div className="relative h-[56px]">
                                <div
                                  aria-hidden="true"
                                  className="pointer-events-none absolute inset-0"
                                  style={{
                                    display: 'grid',
                                    gridTemplateColumns: `repeat(${TOTAL_DAYS}, minmax(0, 1fr))`,
                                  }}
                                >
                                  {days.map((d) => (
                                    <div
                                      key={d.day}
                                      style={{
                                        borderLeft:
                                          d.day === 13
                                            ? '1px solid var(--m3-hairline)'
                                            : '1px solid rgba(128,128,128,0.04)',
                                      }}
                                    />
                                  ))}
                                </div>

                                {/* Vertical Today Hairline */}
                                {todayLinePct !== null && (
                                  <div
                                    aria-hidden="true"
                                    className="pointer-events-none absolute bottom-0 top-0 z-10 w-[1.5px]"
                                    style={{
                                      left: `${todayLinePct}%`,
                                      backgroundColor: 'var(--m3-primary)',
                                      opacity: 0.4,
                                    }}
                                  />
                                )}

                                {/* Original Bar (Unified fill + sleek 2px bottom micro-progress line!) */}
                                {showOrigBar && (
                                  <div
                                    className="absolute top-1/2 z-20 flex h-8 -translate-y-1/2 items-center overflow-hidden rounded-lg px-2.5 text-[11.5px] font-medium transition-all duration-200"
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
                                            ? '1px solid rgba(220, 38, 38, 0.25)'
                                            : isCompleted
                                              ? '1px solid rgba(21, 128, 61, 0.22)'
                                              : '1px solid var(--m3-hairline)',
                                    }}
                                  >
                                    <span className="gr-v2-nums truncate">
                                      {ghostUpdate && mode === 'compare'
                                        ? `原 ${formatShortDate(task.dueDate)}`
                                        : isCompleted
                                          ? '已完成'
                                          : isBlocked
                                            ? `受阻 · ${formatShortDate(task.dueDate)}`
                                            : `进行中 · ${task.actualMinutes}/${task.plannedMinutes} 分钟`}
                                    </span>
                                    {/* Sleek 2px bottom micro-progress line — zero mid-text color seam! */}
                                    {task.status === 'IN_PROGRESS' && progressPct > 0 && (
                                      <span
                                        aria-hidden="true"
                                        className="absolute bottom-0 left-0 h-[2.5px] bg-[var(--m3-primary)]"
                                        style={{ width: `${progressPct}%` }}
                                      />
                                    )}
                                  </div>
                                )}

                                {/* Delicate Shift Connector */}
                                {ghostUpdate && mode === 'compare' && connectorWidthPct > 0 && (
                                  <div
                                    aria-hidden="true"
                                    className="pointer-events-none absolute top-1/2 z-10 flex -translate-y-1/2 items-center"
                                    style={{ left: `${connectorLeftPct}%`, width: `${connectorWidthPct}%` }}
                                  >
                                    <div className="h-[1.5px] w-full border-t border-dashed border-[var(--m3-primary)] opacity-60" />
                                    <ArrowRight className="-ml-1.5 h-3 w-3 shrink-0 text-[var(--m3-primary)] opacity-80" />
                                  </div>
                                )}

                                {/* Proposed New Position Bar */}
                                {showNextBar && ghostUpdate && (
                                  <div
                                    className="absolute top-1/2 z-20 flex h-8 -translate-y-1/2 items-center rounded-lg px-2.5 text-[11.5px] font-medium transition-all duration-200"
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

                        {/* Ghost-Added New Task Row (Badge moved to sub-label so title is 100% readable!) */}
                        {showPendingGhost &&
                          mode !== 'before' &&
                          stageGhosts.map((ghost) => {
                            const ghostSpan = dateToSpan(ghost.newDueDate ?? '2026-12-17', startDay, 3);
                            return (
                              <div
                                key={ghost.id}
                                className="grid grid-cols-[208px_1fr] sm:grid-cols-[288px_1fr]"
                                style={{ backgroundColor: 'var(--m3-ghost-bg)' }}
                              >
                                <div
                                  className="flex min-w-0 items-center justify-between gap-2 px-4 py-3 sm:px-5"
                                  style={{ borderRight: '1px solid var(--m3-hairline)' }}
                                >
                                  <div className="flex min-w-0 items-center gap-2.5">
                                    <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--m3-primary-container)] text-[var(--m3-primary)]">
                                      <Plus className="h-3 w-3" />
                                    </span>
                                    <div className="min-w-0">
                                      <p title={ghost.title} className="truncate text-[13px] font-medium text-[var(--m3-on-surface)]">
                                        {ghost.title}
                                      </p>
                                      <p className="gr-v2-nums mt-0.5 text-[11px] font-medium text-[var(--m3-primary)]">
                                        新增建议 · {formatShortDate(ghost.newDueDate ?? '2026-12-17')} · {ghost.plannedMinutes} 分钟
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

                                <div className="relative h-[56px]">
                                  {todayLinePct !== null && (
                                    <div
                                      aria-hidden="true"
                                      className="pointer-events-none absolute bottom-0 top-0 z-10 w-[1.5px]"
                                      style={{
                                        left: `${todayLinePct}%`,
                                        backgroundColor: 'var(--m3-primary)',
                                        opacity: 0.4,
                                      }}
                                    />
                                  )}
                                  {ghostSpan.visible && (
                                    <div
                                      className="absolute top-1/2 z-20 flex h-8 -translate-y-1/2 items-center rounded-lg px-2.5 text-[11.5px] font-medium"
                                      style={{
                                        ...spanStyle(ghostSpan.startIdx, ghostSpan.endIdx),
                                        backgroundColor: 'var(--m3-primary-container)',
                                        color: 'var(--m3-on-primary-container)',
                                        border: '1px dashed var(--m3-primary)',
                                      }}
                                    >
                                      <span className="gr-v2-nums truncate">新增 · {ghost.plannedMinutes} 分钟</span>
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

              {/* Inline Quick-Add Task Row (No AI chat required for everyday task creation!) */}
              {addingTask && (
                <form
                  onSubmit={submitNewTask}
                  className="flex flex-wrap items-center gap-2 bg-[var(--m3-surface-low)]/60 px-4 py-2.5 sm:px-5"
                >
                  <input
                    type="text"
                    autoFocus
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="输入新任务标题，按回车添加到时间轴…"
                    className="min-w-[200px] flex-1 rounded-lg bg-[var(--m3-card)] px-3 py-1.5 text-[13px] text-[var(--m3-on-surface)] outline-none"
                    style={{ border: '1px solid var(--m3-hairline-strong)' }}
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
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
