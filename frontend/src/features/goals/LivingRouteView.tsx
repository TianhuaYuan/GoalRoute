import { useEffect, useState } from 'react';
import { ArrowRight, ArrowUp, Lock, Pause, Play, RotateCcw, X } from 'lucide-react';
import type { TaskStatus } from '../../types';
import type { V2GoalSummary, V2ProposalItem, V2TaskItem } from '../workspace/v2DemoData';
import { TopographicRouteMap } from './TopographicRouteMap';

interface LivingRouteViewProps {
  goal: V2GoalSummary;
  tasks: V2TaskItem[];
  proposal: V2ProposalItem;
  selectedTaskId: string | null;
  copilotReply: string | null;
  onDismissCopilotReply: () => void;
  onSelectTask: (taskId: string) => void;
  onRemoveGhostDiff: (diffId: string) => void;
  onConfirmProposal: () => void;
  onRejectProposal: () => void;
  onSendRoutePrompt: (prompt: string) => void;
}

const STATUS_BADGE: Record<TaskStatus, { label: string; color: string; bg: string }> = {
  TODO: { label: '待办', color: 'var(--m3-on-surface-variant)', bg: 'var(--m3-surface-low)' },
  IN_PROGRESS: { label: '进行中', color: 'var(--m3-signal)', bg: 'var(--m3-signal-soft)' },
  BLOCKED: { label: '受阻', color: 'var(--m3-danger)', bg: 'var(--m3-danger-container)' },
  COMPLETED: { label: '已完成', color: 'var(--m3-success)', bg: 'var(--m3-success-container)' },
};

function formatClock(totalSeconds: number) {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function LivingRouteView({
  goal,
  tasks,
  proposal,
  selectedTaskId,
  copilotReply,
  onDismissCopilotReply,
  onSelectTask,
  onRemoveGhostDiff,
  onConfirmProposal,
  onRejectProposal,
  onSendRoutePrompt,
}: LivingRouteViewProps) {
  const [subTab, setSubTab] = useState<'route' | 'weekly' | 'review'>('route');
  const [prompt, setPrompt] = useState('');
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [hoveredTaskId, setHoveredTaskId] = useState<string | null>(null);
  const [paceBudget, setPaceBudget] = useState(goal.weeklyCapacityMinutes);

  // Real working 25:00 Focus Mission Clock
  const [focusSeconds, setFocusSeconds] = useState(25 * 60);
  const [focusRunning, setFocusRunning] = useState(false);

  useEffect(() => {
    setPaceBudget(goal.weeklyCapacityMinutes);
  }, [goal.id, goal.weeklyCapacityMinutes]);

  useEffect(() => {
    if (!focusRunning) return undefined;
    const timer = window.setInterval(() => {
      setFocusSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [focusRunning]);

  const showPendingGhost = proposal.status === 'PENDING_REVIEW' && proposal.goalId === goal.id;
  const ghostCreates = showPendingGhost ? proposal.diffs.filter((d) => d.operation === 'CREATE') : [];
  const updateMap = new Map(
    showPendingGhost ? proposal.diffs.filter((d) => d.operation === 'UPDATE').map((d) => [d.title, d]) : [],
  );

  // Order waypoints chronologically along the route (Completed milestone -> Active -> Blocked -> Upcoming)
  const orderedTasks = [...tasks].sort((a, b) => {
    const rank = (s: TaskStatus) => (s === 'COMPLETED' ? 0 : s === 'IN_PROGRESS' ? 1 : s === 'BLOCKED' ? 2 : 3);
    return rank(a.status) - rank(b.status);
  });

  const activeMissionTask =
    tasks.find((t) => t.status === 'IN_PROGRESS') ?? tasks.find((t) => t.status !== 'COMPLETED') ?? tasks[0];
  const completedCount = tasks.filter((t) => t.status === 'COMPLETED').length;
  const loadPct = Math.round((proposal.weeklyPlannedMinutes / Math.max(1, paceBudget)) * 100);
  const isPaceOverloaded = proposal.weeklyPlannedMinutes > paceBudget;

  const submitPrompt = () => {
    const clean = prompt.trim();
    if (!clean) return;
    onSendRoutePrompt(clean);
    setPrompt('');
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--m3-bg)] text-[var(--m3-on-surface)]">
      {/* Scrollable Architectural Cockpit */}
      <div className="gr-v2-scroll flex-1 overflow-y-auto px-4 pb-4 pt-4 sm:px-8 sm:pt-5">
        <div className="mx-auto max-w-[980px] space-y-4">
          {/* Swiss Editorial Header */}
          <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0 space-y-1">
              <div className="gr-v2-mono flex flex-wrap items-center gap-2 text-[11px] uppercase tracking-[0.06em] text-[var(--m3-on-surface-muted)]">
                <span className="rounded bg-[var(--m3-surface-low)] px-2 py-0.5 font-semibold text-[var(--m3-on-surface-variant)]">
                  {goal.category}
                </span>
                <span>TARGET {goal.dueDate.replace(/-/g, '.')}</span>
                <span aria-hidden="true">/</span>
                <span>
                  WAYPOINTS {completedCount}/{tasks.length}
                </span>
              </div>
              <h1 className="text-[22px] font-bold leading-[1.18] tracking-[-0.03em] text-[var(--m3-on-surface)] sm:text-[28px]">
                {goal.title}
              </h1>
            </div>

            {/* Precision Mode Switch (never wraps mid-character!) */}
            <div
              className="inline-flex shrink-0 self-start rounded-full bg-[var(--m3-surface-low)] p-1 sm:self-auto"
              style={{ border: '1px solid var(--m3-hairline)' }}
            >
              {(
                [
                  { id: 'route', label: '地形航图' },
                  { id: 'weekly', label: '周容量' },
                  { id: 'review', label: '复盘' },
                ] as const
              ).map((tab) => {
                const active = subTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSubTab(tab.id)}
                    className="whitespace-nowrap rounded-full px-3.5 py-1 text-[12px] font-semibold transition-all"
                    style={{
                      backgroundColor: active ? 'var(--m3-card)' : 'transparent',
                      color: active ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-muted)',
                      boxShadow: active ? 'var(--m3-shadow-card)' : 'none',
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </header>

          {/* Terminal feedback after Confirm / Reject */}
          {proposal.status === 'APPLIED' && !bannerDismissed && (
            <div
              role="status"
              className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--m3-success-container)] px-4 py-2.5 text-[12.5px] text-[var(--m3-success)]"
              style={{ border: '1px solid var(--m3-success)' }}
            >
              <span className="font-medium">新路线已原子应用并回读核对（当前版本 {goal.sourceVersion}）</span>
              <button
                type="button"
                onClick={() => setBannerDismissed(true)}
                aria-label="关闭应用提示"
                className="rounded-full p-1 transition-colors hover:bg-black/10"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          {proposal.status === 'REJECTED' && !bannerDismissed && (
            <div
              role="status"
              className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--m3-card)] px-4 py-2.5 text-[12.5px] text-[var(--m3-on-surface-variant)]"
              style={{ border: '1px solid var(--m3-hairline)' }}
            >
              <span>已取消本次路线调整，原计划与执行记录未受影响。</span>
              <button
                type="button"
                onClick={() => setBannerDismissed(true)}
                aria-label="关闭取消提示"
                className="rounded-full p-1 transition-colors hover:bg-[var(--m3-surface-low)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {subTab === 'route' ? (
            <>
              {/* HERO CENTERPIECE: Interactive Swiss Topographic Map + Draggable Parallel-Future Split Curtain */}
              <TopographicRouteMap
                goal={goal}
                tasks={tasks}
                proposal={proposal}
                paceBudgetMinutes={paceBudget}
                selectedTaskId={selectedTaskId}
                hoveredTaskId={hoveredTaskId}
                onSelectTask={onSelectTask}
                onHoverTask={setHoveredTaskId}
                onConfirmProposal={onConfirmProposal}
                onRejectProposal={onRejectProposal}
              />

              {/* ASYMMETRIC LOWER DECK: Swiss Waypoint Ledger (7 cols) + Tactile Pace & Focus Instruments (5 cols) */}
              <div className="grid gap-4 lg:grid-cols-12">
                {/* Left 7 Cols: Cohesive Swiss Tabular Waypoint Ledger */}
                <section
                  aria-label="航段站点索引"
                  className="gr-v2-card min-w-0 overflow-hidden rounded-[20px] lg:col-span-7"
                >
                  <div
                    className="flex items-center justify-between px-4 py-2.5 sm:px-5"
                    style={{ borderBottom: '1px solid var(--m3-hairline)' }}
                  >
                    <div className="flex items-center gap-2">
                      <h2 className="text-[13px] font-semibold tracking-[-0.01em]">航段站点清单</h2>
                      <span className="gr-v2-mono text-[11px] text-[var(--m3-on-surface-muted)]">
                        {orderedTasks.length + ghostCreates.length} 站
                      </span>
                    </div>
                    <span className="text-[11px] text-[var(--m3-on-surface-muted)]">悬停定位航图 · 点击记录执行</span>
                  </div>

                  <div className="divide-y divide-[var(--m3-hairline)]">
                    {orderedTasks.map((task, idx) => {
                      const badge = STATUS_BADGE[task.status];
                      const ghostUpdate = updateMap.get(task.title);
                      const isSelected = selectedTaskId === task.id;
                      const isHovered = hoveredTaskId === task.id;
                      const isCompleted = task.status === 'COMPLETED';
                      const code = String(idx + 1).padStart(2, '0');
                      const barWidth = Math.min(100, Math.round((task.plannedMinutes / 90) * 100));

                      return (
                        <button
                          key={task.id}
                          type="button"
                          onClick={() => onSelectTask(task.id)}
                          onMouseEnter={() => setHoveredTaskId(task.id)}
                          onMouseLeave={() => setHoveredTaskId(null)}
                          className="relative flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors sm:px-5"
                          style={{
                            backgroundColor: isSelected
                              ? 'var(--m3-primary-container)'
                              : isHovered
                                ? 'var(--m3-surface-low)'
                                : 'transparent',
                          }}
                        >
                          {ghostUpdate && (
                            <span
                              aria-hidden="true"
                              className="absolute bottom-1.5 left-0 top-1.5 w-[3px] rounded-r-full"
                              style={{ background: 'var(--m3-gemini-rail)' }}
                            />
                          )}

                          {/* Monospace Waypoint Index */}
                          <span
                            className="gr-v2-mono w-5 shrink-0 text-[12px] font-semibold"
                            style={{
                              color: isCompleted
                                ? 'var(--m3-success)'
                                : task.status === 'BLOCKED'
                                  ? 'var(--m3-danger)'
                                  : task.status === 'IN_PROGRESS'
                                    ? 'var(--m3-signal)'
                                    : 'var(--m3-on-surface-muted)',
                            }}
                          >
                            {code}
                          </span>

                          {/* Waypoint Title & Compact Telemetry */}
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-[13.5px] font-medium tracking-[-0.01em] text-[var(--m3-on-surface)]">
                                {task.title}
                              </span>
                              {isCompleted && (
                                <Lock
                                  aria-label="已锁定保留"
                                  className="h-3 w-3 shrink-0 text-[var(--m3-success)]"
                                />
                              )}
                            </div>

                            {ghostUpdate ? (
                              <div className="gr-v2-mono flex flex-wrap items-center gap-2 text-[11px]">
                                <span className="inline-flex items-center gap-1 rounded bg-[var(--m3-primary-container)] px-1.5 py-0.5 font-medium text-[var(--m3-on-primary-container)]">
                                  改道 <span className="opacity-60 line-through">{task.dueDate.slice(5)}</span>
                                  <ArrowRight className="h-2.5 w-2.5" />
                                  {ghostUpdate.newDueDate?.slice(5)}
                                </span>
                                <span className="text-[var(--m3-on-surface-muted)]">
                                  预计 {ghostUpdate.plannedMinutes}m
                                </span>
                              </div>
                            ) : (
                              <p className="gr-v2-nums text-[11.5px] text-[var(--m3-on-surface-muted)]">
                                截止 {task.dueDate} · 已投 {task.actualMinutes} / 预计 {task.plannedMinutes} 分钟
                              </p>
                            )}
                          </div>

                          {/* Mini Proportional Duration Bar (Desktop) */}
                          <div className="hidden w-16 shrink-0 flex-col items-end gap-1 sm:flex">
                            <span className="gr-v2-mono text-[10.5px] text-[var(--m3-on-surface-muted)]">
                              {ghostUpdate ? ghostUpdate.plannedMinutes : task.plannedMinutes}m
                            </span>
                            <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--m3-surface-container)]">
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${barWidth}%`,
                                  backgroundColor: isCompleted
                                    ? 'var(--m3-success)'
                                    : ghostUpdate
                                      ? 'var(--m3-primary)'
                                      : 'var(--m3-on-surface-variant)',
                                }}
                              />
                            </div>
                          </div>

                          <span
                            className="shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                            style={{ color: badge.color, backgroundColor: badge.bg }}
                          >
                            {badge.label}
                          </span>
                        </button>
                      );
                    })}

                    {/* Ghost Added Waypoint Row */}
                    {ghostCreates.map((ghost) => (
                      <div
                        key={ghost.id}
                        className="relative flex items-center gap-3 px-4 py-2.5 sm:px-5"
                        style={{ backgroundColor: 'var(--m3-ghost-bg)' }}
                      >
                        <span
                          aria-hidden="true"
                          className="absolute bottom-1.5 left-0 top-1.5 w-[3px] rounded-r-full"
                          style={{ background: 'var(--m3-gemini-rail)' }}
                        />
                        <span className="gr-v2-mono w-5 shrink-0 text-[12px] font-semibold text-[var(--m3-primary)]">
                          +05
                        </span>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-1.5">
                            <span className="shrink-0 rounded bg-[var(--m3-primary-container)] px-1.5 py-0.5 text-[10.5px] font-semibold text-[var(--m3-on-primary-container)]">
                              新增预览
                            </span>
                            <span className="truncate text-[13.5px] font-medium text-[var(--m3-on-surface)]">
                              {ghost.title}
                            </span>
                          </div>
                          <p className="gr-v2-mono text-[11px] text-[var(--m3-on-surface-variant)]">
                            截止 {ghost.newDueDate ?? '2026-12-17'} · 预计 {ghost.plannedMinutes} 分钟
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onRemoveGhostDiff(ghost.id)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--m3-card)] px-2.5 py-1 text-[11px] font-medium text-[var(--m3-on-surface-variant)] transition-colors hover:bg-[var(--m3-danger-container)] hover:text-[var(--m3-danger)]"
                          style={{ border: '1px solid var(--m3-hairline)' }}
                        >
                          <X className="h-3 w-3" />
                          移除
                        </button>
                      </div>
                    ))}
                  </div>
                </section>

                {/* Right 5 Cols: Tactile Pace Dial Instrument + Live 25:00 Focus Mission Clock */}
                <div className="flex min-w-0 flex-col gap-4 lg:col-span-5">
                  {/* Instrument 1: Tactile Weekly Pace Budget Dial */}
                  <section
                    aria-label="本周配速调节仪"
                    className="gr-v2-card min-w-0 space-y-2.5 overflow-hidden rounded-[20px] p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="gr-v2-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--m3-on-surface-muted)]">
                          WEEKLY PACE DIAL
                        </p>
                        <h2 className="mt-0.5 text-[13.5px] font-semibold">本周时间预算配速</h2>
                      </div>
                      <div className="shrink-0 text-right">
                        <span className="gr-v2-mono text-[24px] font-bold leading-none tracking-[-0.04em]">
                          {paceBudget}
                        </span>
                        <span className="gr-v2-mono ml-1 text-[10.5px] text-[var(--m3-on-surface-muted)]">MIN</span>
                      </div>
                    </div>

                    {/* Mechanical Tick-Mark Slider */}
                    <div className="space-y-1">
                      <input
                        type="range"
                        min={150}
                        max={420}
                        step={15}
                        aria-label="调节本周可用时间预算"
                        value={paceBudget}
                        onChange={(e) => setPaceBudget(Number(e.target.value))}
                        className="gr-v2-range w-full"
                      />
                      <div className="gr-v2-mono flex justify-between text-[10px] text-[var(--m3-on-surface-muted)]">
                        <span>150m</span>
                        <span>240m</span>
                        <span>300m</span>
                        <span>420m</span>
                      </div>
                    </div>

                    {/* Live Capacity Telemetry Readout */}
                    <div
                      className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-[11.5px]"
                      style={{
                        backgroundColor: isPaceOverloaded ? 'var(--m3-signal-soft)' : 'var(--m3-surface-low)',
                      }}
                    >
                      <span
                        className="gr-v2-nums truncate font-medium"
                        style={{ color: isPaceOverloaded ? 'var(--m3-signal)' : 'var(--m3-on-surface-variant)' }}
                      >
                        {isPaceOverloaded
                          ? `超出预算 ${proposal.weeklyPlannedMinutes - paceBudget} 分（负荷 ${loadPct}%）`
                          : `计划 ${proposal.weeklyPlannedMinutes} / ${paceBudget} 分（负荷 ${loadPct}%）`}
                      </span>
                      {isPaceOverloaded && (
                        <button
                          type="button"
                          onClick={() => onSendRoutePrompt(`本周预算压缩到 ${paceBudget} 分钟，请重排当前航线`)}
                          className="shrink-0 rounded-full bg-[var(--m3-signal)] px-2.5 py-1 text-[11px] font-semibold text-white"
                        >
                          按此重排
                        </button>
                      )}
                    </div>
                  </section>

                  {/* Instrument 2: Active Mission Live Focus Clock */}
                  {activeMissionTask && (
                    <section
                      aria-label="此刻推进专注钟"
                      className="gr-v2-card flex min-w-0 flex-1 flex-col justify-between space-y-3 overflow-hidden rounded-[20px] p-4"
                    >
                      <div className="min-w-0">
                        <p className="gr-v2-mono inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--m3-signal)]">
                          <span
                            className={`h-2 w-2 rounded-full bg-[var(--m3-signal)] ${
                              focusRunning ? 'animate-pulse' : ''
                            }`}
                          />
                          ACTIVE WAYPOINT · 02
                        </p>
                        <button
                          type="button"
                          onClick={() => onSelectTask(activeMissionTask.id)}
                          title={activeMissionTask.title}
                          className="mt-1 block w-full truncate text-left text-[13.5px] font-semibold text-[var(--m3-on-surface)] hover:text-[var(--m3-primary)]"
                        >
                          {activeMissionTask.title}
                        </button>
                      </div>

                      <div className="flex items-end justify-between gap-2">
                        <div className="min-w-0">
                          <p className="gr-v2-mono text-[30px] font-bold leading-none tracking-[-0.04em]">
                            {formatClock(focusSeconds)}
                          </p>
                          <p className="gr-v2-nums mt-1 truncate text-[11px] text-[var(--m3-on-surface-muted)]">
                            已投入 {activeMissionTask.actualMinutes} / {activeMissionTask.plannedMinutes} 分
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setFocusRunning((r) => !r)}
                            className="inline-flex whitespace-nowrap items-center gap-1.5 rounded-full bg-[var(--m3-on-surface)] px-3.5 py-2 text-[12px] font-semibold text-[var(--m3-card)] transition-opacity hover:opacity-90"
                          >
                            {focusRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                            {focusRunning ? '暂停' : '开始专注'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setFocusRunning(false);
                              setFocusSeconds(25 * 60);
                            }}
                            aria-label="重置专注计时器"
                            className="rounded-full bg-[var(--m3-surface-low)] p-2 text-[var(--m3-on-surface-variant)] transition-colors hover:bg-[var(--m3-surface-container)]"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </section>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="gr-v2-card rounded-[22px] p-12 text-center text-sm text-[var(--m3-on-surface-variant)]">
              将在 Slice 4 在此渲染 {subTab === 'weekly' ? 'FullCalendar 7 周容量日历' : 'ECharts 6 计划与实际复盘曲线'}。
            </div>
          )}
        </div>
      </div>

      {/* Bottom Slim Architectural Command Bar */}
      <div className="shrink-0 px-4 pb-3.5 pt-2 sm:px-8 sm:pb-5">
        <div className="mx-auto max-w-[980px] space-y-2">
          {copilotReply && (
            <div
              className="flex items-start justify-between gap-3 rounded-2xl bg-[var(--m3-card)] px-4 py-2.5 text-[13px] leading-relaxed text-[var(--m3-on-surface)]"
              style={{ border: '1px solid var(--m3-hairline)', boxShadow: 'var(--m3-shadow-card)' }}
            >
              <span>{copilotReply}</span>
              <button
                type="button"
                onClick={onDismissCopilotReply}
                aria-label="关闭助手提示"
                className="shrink-0 rounded-full p-1 text-[var(--m3-on-surface-muted)] transition-colors hover:bg-[var(--m3-surface-low)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div
            className="flex items-center gap-2 rounded-full bg-[var(--m3-card)] py-1.5 pl-5 pr-1.5 transition-shadow focus-within:ring-2 focus-within:ring-[var(--m3-primary)]/25"
            style={{ border: '1px solid var(--m3-hairline-strong)', boxShadow: 'var(--m3-shadow-float)' }}
          >
            <span className="gr-v2-mono hidden text-[11px] font-semibold text-[var(--m3-on-surface-muted)] sm:inline">
              CMD
            </span>
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  submitPrompt();
                }
              }}
              placeholder="告诉 GoalRoute 调整航线，例如：本周只剩 210 分钟，帮我绕开受阻点…"
              className="w-full bg-transparent py-1.5 text-[14px] text-[var(--m3-on-surface)] placeholder:text-[var(--m3-on-surface-muted)] outline-none"
            />
            <button
              type="button"
              onClick={submitPrompt}
              disabled={!prompt.trim()}
              aria-label="发送给路线助手"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--m3-on-surface)] text-[var(--m3-card)] transition-opacity hover:opacity-90 disabled:opacity-30"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
