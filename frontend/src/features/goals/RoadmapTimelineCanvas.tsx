import { useState } from 'react';
import { ArrowRight, Check, Lock, Plus, X } from 'lucide-react';
import type { TaskStatus } from '../../types';
import type { V2GoalSummary, V2ProposalDiffItem, V2ProposalItem, V2TaskItem } from '../workspace/v2DemoData';

interface RoadmapTimelineCanvasProps {
  goal: V2GoalSummary;
  tasks: V2TaskItem[];
  proposal: V2ProposalItem;
  selectedTaskId: string | null;
  onSelectTask: (taskId: string) => void;
  onRemoveGhostDiff: (diffId: string) => void;
  onConfirmProposal: () => void;
  onRejectProposal: () => void;
}

type DiffViewMode = 'before' | 'compare' | 'after';

const DAYS = [
  { day: 6, label: '6', full: '2026-12-06' },
  { day: 7, label: '7', full: '2026-12-07' },
  { day: 8, label: '8', full: '2026-12-08' },
  { day: 9, label: '9', full: '2026-12-09' },
  { day: 10, label: '10', full: '2026-12-10' },
  { day: 11, label: '11', full: '2026-12-11' },
  { day: 12, label: '12', full: '2026-12-12', isToday: true },
  { day: 13, label: '13', full: '2026-12-13' },
  { day: 14, label: '14', full: '2026-12-14' },
  { day: 15, label: '15', full: '2026-12-15' },
  { day: 16, label: '16', full: '2026-12-16' },
  { day: 17, label: '17', full: '2026-12-17' },
  { day: 18, label: '18', full: '2026-12-18' },
  { day: 19, label: '19', full: '2026-12-19' },
  { day: 20, label: '20', full: '2026-12-20' },
];

const TOTAL_DAYS = DAYS.length;
const TODAY_INDEX = 6; // Dec 12

function dateToSpan(dueDate: string, durationDays = 3): { startIdx: number; endIdx: number } {
  const dayNum = Number(dueDate.slice(-2));
  const rawEnd = Number.isFinite(dayNum) ? dayNum - 6 : 6;
  const endIdx = Math.max(1, Math.min(TOTAL_DAYS - 1, rawEnd));
  const startIdx = Math.max(0, endIdx - durationDays + 1);
  return { startIdx, endIdx };
}

function spanStyle(startIdx: number, endIdx: number) {
  const leftPct = (startIdx / TOTAL_DAYS) * 100;
  const widthPct = ((endIdx - startIdx + 1) / TOTAL_DAYS) * 100;
  return { left: `${leftPct}%`, width: `${widthPct}%` };
}

const STATUS_DOT: Record<TaskStatus, string> = {
  COMPLETED: 'var(--m3-success)',
  IN_PROGRESS: 'var(--m3-primary)',
  BLOCKED: 'var(--m3-danger)',
  TODO: 'var(--m3-on-surface-muted)',
};

export function RoadmapTimelineCanvas({
  goal,
  tasks,
  proposal,
  selectedTaskId,
  onSelectTask,
  onRemoveGhostDiff,
  onConfirmProposal,
  onRejectProposal,
}: RoadmapTimelineCanvasProps) {
  const [mode, setMode] = useState<DiffViewMode>('compare');

  const showPendingGhost = proposal.status === 'PENDING_REVIEW' && proposal.goalId === goal.id;
  const ghostCreates = showPendingGhost ? proposal.diffs.filter((d) => d.operation === 'CREATE') : [];
  const updateMap = new Map<string, V2ProposalDiffItem>(
    showPendingGhost ? proposal.diffs.filter((d) => d.operation === 'UPDATE').map((d) => [d.title, d]) : [],
  );

  const orderedTasks = [...tasks].sort((a, b) => {
    const rank = (s: TaskStatus) => (s === 'COMPLETED' ? 0 : s === 'IN_PROGRESS' ? 1 : s === 'BLOCKED' ? 2 : 3);
    return rank(a.status) - rank(b.status);
  });

  const loadPct = Math.min(100, Math.round((proposal.weeklyPlannedMinutes / goal.weeklyCapacityMinutes) * 100));
  const todayLinePct = ((TODAY_INDEX + 0.5) / TOTAL_DAYS) * 100;

  return (
    <section
      aria-label="目标路线时间轴"
      className="overflow-hidden rounded-2xl bg-[var(--m3-card)]"
      style={{ border: '1px solid var(--m3-hairline)', boxShadow: 'var(--m3-shadow-card)' }}
    >
      {/* Calm Linear-Style Toolbar */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 bg-[var(--m3-sidebar)] px-5 py-3"
        style={{ borderBottom: '1px solid var(--m3-hairline)' }}
      >
        <div className="flex flex-wrap items-center gap-4">
          <span className="text-[13px] font-semibold text-[var(--m3-on-surface)]">12 月排期路线图</span>
          <div className="flex items-center gap-2 text-[12px] text-[var(--m3-on-surface-variant)]">
            <span>第 2 周负荷</span>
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

        {showPendingGhost ? (
          <div className="flex flex-wrap items-center gap-2">
            {/* Segmented Comparison Switch */}
            <div
              className="inline-flex rounded-lg bg-[var(--m3-surface-container)] p-0.5 text-[12px] font-medium"
              role="group"
              aria-label="路线方案切换"
            >
              {(
                [
                  { id: 'before', label: '原计划' },
                  { id: 'compare', label: '对比变更' },
                  { id: 'after', label: '新排期' },
                ] as const
              ).map((item) => {
                const active = mode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setMode(item.id)}
                    className="whitespace-nowrap rounded-md px-2.5 py-1 transition-all"
                    style={{
                      backgroundColor: active ? 'var(--m3-card)' : 'transparent',
                      color: active ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-variant)',
                      boxShadow: active ? 'var(--m3-shadow-card)' : 'none',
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
              className="rounded-lg px-2.5 py-1.5 text-[12px] font-medium text-[var(--m3-on-surface-variant)] transition-colors hover:bg-[var(--m3-surface-container)]"
            >
              放弃预览
            </button>
            <button
              type="button"
              onClick={onConfirmProposal}
              className="rounded-lg bg-[var(--m3-primary)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--m3-on-primary)] transition-colors hover:bg-[var(--m3-primary-hover)]"
            >
              确认应用到路线
            </button>
          </div>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--m3-success-container)] px-2.5 py-0.5 text-[12px] font-medium text-[var(--m3-success)]">
            <Check className="h-3.5 w-3.5" />
            排期已同步
          </span>
        )}
      </div>

      {/* Scrollable Horizontal Grid Viewport (Zero page overflow on mobile!) */}
      <div className="gr-v2-scroll overflow-x-auto">
        <div className="min-w-[740px]">
          {/* Date Axis Header Row */}
          <div
            className="grid grid-cols-[196px_1fr] bg-[var(--m3-sidebar)]/60 text-[11px] sm:grid-cols-[232px_1fr]"
            style={{ borderBottom: '1px solid var(--m3-hairline)' }}
          >
            <div
              className="flex items-center px-4 py-2 font-medium text-[var(--m3-on-surface-muted)] sm:px-5"
              style={{ borderRight: '1px solid var(--m3-hairline)' }}
            >
              阶段与任务站点
            </div>
            <div className="relative">
              {/* Week Group Labels */}
              <div
                className="grid grid-cols-15 text-[10.5px] font-medium text-[var(--m3-on-surface-muted)]"
                style={{
                  display: 'grid',
                  gridTemplateColumns: `repeat(${TOTAL_DAYS}, minmax(0, 1fr))`,
                  borderBottom: '1px solid var(--m3-hairline)',
                }}
              >
                <div className="col-span-7 px-3 py-1">第 1 周 · 12月6日 – 12日</div>
                <div
                  className="col-span-8 px-3 py-1"
                  style={{ borderLeft: '1px solid var(--m3-hairline)' }}
                >
                  第 2 周 · 12月13日 – 20日
                </div>
              </div>
              {/* Individual Day Ticks */}
              <div
                className="gr-v2-nums"
                style={{ display: 'grid', gridTemplateColumns: `repeat(${TOTAL_DAYS}, minmax(0, 1fr))` }}
              >
                {DAYS.map((d) => (
                  <div
                    key={d.day}
                    className="py-1.5 text-center"
                    style={{
                      color: d.isToday ? 'var(--m3-primary)' : 'var(--m3-on-surface-muted)',
                      fontWeight: d.isToday ? 600 : 400,
                    }}
                  >
                    {d.isToday ? '今天' : d.label}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Timeline Swimlane Rows */}
          <div className="divide-y divide-[var(--m3-hairline)]">
            {orderedTasks.map((task) => {
              const ghostUpdate = updateMap.get(task.title);
              const isSelected = selectedTaskId === task.id;
              const isCompleted = task.status === 'COMPLETED';
              const isBlocked = task.status === 'BLOCKED';
              const progressPct = Math.min(100, Math.round((task.actualMinutes / Math.max(1, task.plannedMinutes)) * 100));

              const origSpan = dateToSpan(task.dueDate, task.plannedMinutes >= 90 ? 4 : 3);
              const nextSpan = ghostUpdate?.newDueDate
                ? dateToSpan(ghostUpdate.newDueDate, ghostUpdate.plannedMinutes >= 75 ? 3 : 3)
                : origSpan;

              const showOrigBar = !ghostUpdate || mode === 'before' || mode === 'compare';
              const showNextBar = Boolean(ghostUpdate && (mode === 'compare' || mode === 'after'));
              const connectorLeftPct = ((origSpan.endIdx + 1) / TOTAL_DAYS) * 100;
              const connectorWidthPct = Math.max(0, (nextSpan.startIdx / TOTAL_DAYS) * 100 - connectorLeftPct);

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
                  className="grid cursor-pointer grid-cols-[196px_1fr] transition-colors hover:bg-[var(--m3-surface-low)]/70 sm:grid-cols-[232px_1fr]"
                  style={{
                    backgroundColor: isSelected ? 'var(--m3-primary-container)' : undefined,
                  }}
                >
                  {/* Left Frozen Label Cell */}
                  <div
                    className="flex min-w-0 items-center gap-2.5 px-4 py-3.5 sm:px-5"
                    style={{ borderRight: '1px solid var(--m3-hairline)' }}
                  >
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: STATUS_DOT[task.status] }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[13px] font-medium text-[var(--m3-on-surface)]">
                          {task.title}
                        </span>
                        {isCompleted && (
                          <Lock aria-label="已完成锁定" className="h-3 w-3 shrink-0 text-[var(--m3-success)]" />
                        )}
                      </div>
                      <p className="gr-v2-nums mt-0.5 text-[11px] text-[var(--m3-on-surface-muted)]">
                        {ghostUpdate && mode !== 'before'
                          ? `${task.dueDate.slice(5)} → ${ghostUpdate.newDueDate?.slice(5)} · ${ghostUpdate.plannedMinutes} 分钟`
                          : `截止 ${task.dueDate.slice(5)} · ${task.plannedMinutes} 分钟`}
                      </p>
                    </div>
                  </div>

                  {/* Right Date-Scaled Swimlane Track */}
                  <div className="relative h-[58px]">
                    {/* Vertical Day Gridlines */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0"
                      style={{ display: 'grid', gridTemplateColumns: `repeat(${TOTAL_DAYS}, minmax(0, 1fr))` }}
                    >
                      {DAYS.map((d) => (
                        <div
                          key={d.day}
                          style={{
                            borderLeft: d.day === 13 ? '1px solid var(--m3-hairline)' : '1px solid rgba(128,128,128,0.04)',
                          }}
                        />
                      ))}
                    </div>

                    {/* Vertical "Today" Luminous Hairline */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute bottom-0 top-0 z-10 w-[1.5px]"
                      style={{ left: `${todayLinePct}%`, backgroundColor: 'var(--m3-primary)', opacity: 0.45 }}
                    />

                    {/* Original Timeline Pill Bar */}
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
                          opacity: ghostUpdate && mode === 'compare' ? 0.85 : 1,
                        }}
                      >
                        {/* Subtle Actual Execution Fill inside In-Progress Bar */}
                        {task.status === 'IN_PROGRESS' && progressPct > 0 && (
                          <span
                            aria-hidden="true"
                            className="absolute inset-y-0 left-0 bg-[var(--m3-primary)]/12"
                            style={{ width: `${progressPct}%` }}
                          />
                        )}
                        <span className="gr-v2-nums relative z-10 truncate">
                          {ghostUpdate && mode === 'compare'
                            ? `原 ${task.dueDate.slice(5)}`
                            : isCompleted
                              ? `已完成`
                              : isBlocked
                                ? `受阻逾期 · ${task.dueDate.slice(5)}`
                                : `进行中 · ${task.actualMinutes}/${task.plannedMinutes}分`}
                        </span>
                      </div>
                    )}

                    {/* Delicate Shift Connector Arrow between Original and Proposed Slots */}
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

                    {/* Proposed New Position Pill Bar */}
                    {showNextBar && ghostUpdate && (
                      <div
                        className="absolute top-1/2 z-20 flex h-8 -translate-y-1/2 items-center justify-between gap-1.5 rounded-lg px-2.5 text-[11.5px] font-medium transition-all duration-200"
                        style={{
                          ...spanStyle(nextSpan.startIdx, nextSpan.endIdx),
                          backgroundColor: 'var(--m3-primary-container)',
                          color: 'var(--m3-on-primary-container)',
                          border: '1px solid var(--m3-ghost-border)',
                        }}
                      >
                        <span className="gr-v2-nums truncate">
                          {ghostUpdate.newDueDate?.slice(5)} · {ghostUpdate.plannedMinutes}分
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Ghost-Added New Task Swimlane Row */}
            {showPendingGhost &&
              mode !== 'before' &&
              ghostCreates.map((ghost) => {
                const ghostSpan = dateToSpan(ghost.newDueDate ?? '2026-12-17', 3);
                return (
                  <div
                    key={ghost.id}
                    className="grid grid-cols-[196px_1fr] sm:grid-cols-[232px_1fr]"
                    style={{ backgroundColor: 'var(--m3-ghost-bg)' }}
                  >
                    <div
                      className="flex min-w-0 items-center justify-between gap-2 px-4 py-3.5 sm:px-5"
                      style={{ borderRight: '1px solid var(--m3-hairline)' }}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <Plus className="h-3.5 w-3.5 shrink-0 text-[var(--m3-primary)]" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="shrink-0 rounded bg-[var(--m3-primary-container)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--m3-on-primary-container)]">
                              新增预览
                            </span>
                            <span className="truncate text-[13px] font-medium text-[var(--m3-on-surface)]">
                              {ghost.title}
                            </span>
                          </div>
                          <p className="gr-v2-nums mt-0.5 text-[11px] text-[var(--m3-on-surface-variant)]">
                            截止 {ghost.newDueDate?.slice(5) ?? '12-17'} · {ghost.plannedMinutes} 分钟
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onRemoveGhostDiff(ghost.id)}
                        aria-label="移除新增预览任务"
                        className="shrink-0 rounded-md p-1 text-[var(--m3-on-surface-muted)] transition-colors hover:bg-[var(--m3-danger-container)] hover:text-[var(--m3-danger)]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="relative h-[58px]">
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute bottom-0 top-0 z-10 w-[1.5px]"
                        style={{ left: `${todayLinePct}%`, backgroundColor: 'var(--m3-primary)', opacity: 0.45 }}
                      />
                      <div
                        className="absolute top-1/2 z-20 flex h-8 -translate-y-1/2 items-center rounded-lg px-2.5 text-[11.5px] font-medium"
                        style={{
                          ...spanStyle(ghostSpan.startIdx, ghostSpan.endIdx),
                          backgroundColor: 'var(--m3-primary-container)',
                          color: 'var(--m3-on-primary-container)',
                          border: '1px dashed var(--m3-primary)',
                        }}
                      >
                        <span className="gr-v2-nums truncate">新增 · {ghost.plannedMinutes}分</span>
                      </div>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      </div>
    </section>
  );
}
