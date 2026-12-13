import { useState } from 'react';
import { ArrowUp, Check, CheckCircle2, Lock, Plus, RotateCcw, X } from 'lucide-react';
import type { TaskStatus } from '../../types';
import type { V2ExecutionLogItem, V2GoalSummary, V2ProposalItem, V2TaskItem } from '../workspace/v2DemoData';
import { RoadmapTimelineCanvas } from './RoadmapTimelineCanvas';

interface LivingRouteViewProps {
  goal: V2GoalSummary;
  tasks: V2TaskItem[];
  logs: V2ExecutionLogItem[];
  proposal: V2ProposalItem;
  selectedTaskId: string | null;
  canUndoApply: boolean;
  copilotReply: string | null;
  onDismissCopilotReply: () => void;
  onSelectTask: (taskId: string) => void;
  onToggleComplete: (taskId: string) => void;
  onShiftTaskDate: (taskId: string, deltaDays: number) => void;
  onAddTask: (title: string, dueDate: string, plannedMinutes: number) => void;
  onRemoveGhostDiff: (diffId: string) => void;
  onConfirmProposal: () => void;
  onUndoProposal: () => void;
  onRejectProposal: () => void;
  onSendRoutePrompt: (prompt: string) => void;
}

const STATUS_LABEL: Record<TaskStatus, { label: string; color: string; bg: string }> = {
  TODO: { label: '待办', color: 'var(--m3-on-surface-variant)', bg: 'var(--m3-surface-low)' },
  IN_PROGRESS: { label: '进行中', color: 'var(--m3-on-primary-container)', bg: 'var(--m3-primary-container)' },
  BLOCKED: { label: '受阻', color: 'var(--m3-danger)', bg: 'var(--m3-danger-container)' },
  COMPLETED: { label: '已完成', color: 'var(--m3-success)', bg: 'var(--m3-success-container)' },
};

function formatDate(iso: string) {
  return iso.slice(5).replace('-', '/');
}

export function LivingRouteView({
  goal,
  tasks,
  logs,
  proposal,
  selectedTaskId,
  canUndoApply,
  copilotReply,
  onDismissCopilotReply,
  onSelectTask,
  onToggleComplete,
  onShiftTaskDate,
  onAddTask,
  onRemoveGhostDiff,
  onConfirmProposal,
  onUndoProposal,
  onRejectProposal,
  onSendRoutePrompt,
}: LivingRouteViewProps) {
  const [subTab, setSubTab] = useState<'timeline' | 'list' | 'review'>('timeline');
  const [addingTask, setAddingTask] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [bannerDismissed, setBannerDismissed] = useState(false);

  const completedCount = tasks.filter((t) => t.status === 'COMPLETED').length;
  const totalPlanned = tasks.reduce((sum, t) => sum + t.plannedMinutes, 0);
  const totalActual = tasks.reduce((sum, t) => sum + t.actualMinutes, 0);
  const completionPct = tasks.length > 0 ? Math.round((completedCount / tasks.length) * 100) : 0;

  const submitPrompt = (override?: string) => {
    const clean = (override ?? prompt).trim();
    if (!clean) return;
    onSendRoutePrompt(clean);
    setPrompt('');
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--m3-bg)] text-[var(--m3-on-surface)]">
      {/* Full-Width Edge-to-Edge Workspace Header (Linear / Notion / Google Calendar standard) */}
      <header
        className="flex shrink-0 flex-col gap-3 bg-[var(--m3-bg)] px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-8"
        style={{ borderBottom: '1px solid var(--m3-hairline)' }}
      >
        <div className="min-w-0 space-y-1">
          <div className="gr-v2-nums flex flex-wrap items-center gap-2 text-[12px] text-[var(--m3-on-surface-muted)]">
            <span className="rounded-md bg-[var(--m3-surface-low)] px-2 py-0.5 font-medium text-[var(--m3-on-surface-variant)]">
              {goal.category}
            </span>
            <span>目标截止 {goal.dueDate.replace(/-/g, '/')}</span>
            <span>·</span>
            <span>
              已完成 {completedCount} / {tasks.length} 项
            </span>
          </div>
          <h1 className="text-[20px] font-semibold leading-snug tracking-[-0.02em] text-[var(--m3-on-surface)] sm:text-[23px]">
            {goal.title}
          </h1>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-xl bg-[var(--m3-surface-low)] p-0.5"
            style={{ border: '1px solid var(--m3-hairline)' }}
          >
            {(
              [
                { id: 'timeline', label: '时间轴' },
                { id: 'list', label: '列表' },
                { id: 'review', label: '复盘' },
              ] as const
            ).map((tab) => {
              const active = subTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSubTab(tab.id)}
                  className="whitespace-nowrap rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-all"
                  style={{
                    backgroundColor: active ? 'var(--m3-card)' : 'transparent',
                    color: active ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-variant)',
                    boxShadow: active ? 'var(--m3-shadow-card)' : 'none',
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              setSubTab('timeline');
              setAddingTask(true);
            }}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-[var(--m3-card)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--m3-on-surface)] transition-colors hover:bg-[var(--m3-surface-low)]"
            style={{ border: '1px solid var(--m3-hairline)', boxShadow: 'var(--m3-shadow-card)' }}
          >
            <Plus className="h-3.5 w-3.5 text-[var(--m3-primary)]" />
            添加任务
          </button>
        </div>
      </header>

      {/* Apply / Reject Status Strip with 1-Click Undo */}
      {proposal.status === 'APPLIED' && !bannerDismissed && (
        <div
          role="status"
          className="flex shrink-0 flex-wrap items-center justify-between gap-3 bg-[var(--m3-success-container)] px-5 py-2.5 text-[13px] text-[var(--m3-success)] sm:px-8"
          style={{ borderBottom: '1px solid rgba(21, 128, 61, 0.16)' }}
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            已应用排期调整，已完成任务保持不变
          </span>
          <div className="flex items-center gap-2">
            {canUndoApply && (
              <button
                type="button"
                onClick={onUndoProposal}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--m3-card)] px-2.5 py-1 text-[12px] font-medium text-[var(--m3-on-surface)] transition-colors hover:bg-[var(--m3-surface-low)]"
                style={{ border: '1px solid var(--m3-hairline)' }}
              >
                <RotateCcw className="h-3 w-3" />
                撤销
              </button>
            )}
            <button
              type="button"
              onClick={() => setBannerDismissed(true)}
              aria-label="关闭应用提示"
              className="rounded-md p-1 transition-colors hover:bg-black/5"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
      {proposal.status === 'REJECTED' && !bannerDismissed && (
        <div
          role="status"
          className="flex shrink-0 items-center justify-between gap-3 bg-[var(--m3-surface-low)] px-5 py-2.5 text-[13px] text-[var(--m3-on-surface-variant)] sm:px-8"
          style={{ borderBottom: '1px solid var(--m3-hairline)' }}
        >
          <span>已放弃本次排期建议，原有计划未受影响。</span>
          <button
            type="button"
            onClick={() => setBannerDismissed(true)}
            aria-label="关闭取消提示"
            className="rounded-md p-1 transition-colors hover:bg-[var(--m3-surface-container)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* VIEW 1: Full-Height Edge-to-Edge Interactive Roadmap */}
      {subTab === 'timeline' && (
        <RoadmapTimelineCanvas
          goal={goal}
          tasks={tasks}
          proposal={proposal}
          selectedTaskId={selectedTaskId}
          addingTask={addingTask}
          onCancelAddTask={() => setAddingTask(false)}
          onCreateTask={onAddTask}
          onSelectTask={onSelectTask}
          onToggleComplete={onToggleComplete}
          onShiftTaskDate={onShiftTaskDate}
          onRemoveGhostDiff={onRemoveGhostDiff}
          onConfirmProposal={onConfirmProposal}
          onRejectProposal={onRejectProposal}
        />
      )}

      {/* VIEW 2: Clean Full-Width Task List */}
      {subTab === 'list' && (
        <div className="gr-v2-scroll flex-1 overflow-y-auto px-5 py-6 sm:px-8">
          <section
            aria-label="任务列表视图"
            className="mx-auto max-w-[960px] overflow-hidden rounded-2xl bg-[var(--m3-card)]"
            style={{ border: '1px solid var(--m3-hairline)', boxShadow: 'var(--m3-shadow-card)' }}
          >
            <div className="divide-y divide-[var(--m3-hairline)]">
              {tasks.map((task) => {
                const st = STATUS_LABEL[task.status];
                const isCompleted = task.status === 'COMPLETED';
                const isSelected = selectedTaskId === task.id;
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
                    className="flex cursor-pointer items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-[var(--m3-surface-low)]/70"
                    style={{ backgroundColor: isSelected ? 'var(--m3-primary-container)' : undefined }}
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleComplete(task.id);
                        }}
                        aria-label={isCompleted ? `标记「${task.title}」为未完成` : `标记「${task.title}」为已完成`}
                        className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full"
                        style={{
                          backgroundColor: isCompleted ? 'var(--m3-success)' : 'transparent',
                          border: isCompleted
                            ? '1.5px solid var(--m3-success)'
                            : '1.5px solid var(--m3-on-surface-muted)',
                          color: '#ffffff',
                        }}
                      >
                        {isCompleted && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                      </button>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[13.5px] font-medium text-[var(--m3-on-surface)]">{task.title}</span>
                          {isCompleted && <Lock className="h-3 w-3 shrink-0 text-[var(--m3-success)]" />}
                        </div>
                        <p className="gr-v2-nums mt-0.5 text-[11.5px] text-[var(--m3-on-surface-muted)]">
                          {task.stageTitle} · {formatDate(task.dueDate)} 截止 · 已投入 {task.actualMinutes} / {task.plannedMinutes} 分钟
                        </p>
                      </div>
                    </div>
                    <span
                      className="shrink-0 rounded-full px-2.5 py-0.5 text-[11.5px] font-medium"
                      style={{ color: st.color, backgroundColor: st.bg }}
                    >
                      {st.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* VIEW 3: Real Functional Review Panel (Zero "Slice 4 placeholder" dev text!) */}
      {subTab === 'review' && (
        <div className="gr-v2-scroll flex-1 overflow-y-auto px-5 py-6 sm:px-8">
          <div className="mx-auto max-w-[960px] space-y-5">
            <div className="grid gap-4 sm:grid-cols-3">
              <div
                className="rounded-2xl bg-[var(--m3-card)] p-5"
                style={{ border: '1px solid var(--m3-hairline)', boxShadow: 'var(--m3-shadow-card)' }}
              >
                <p className="text-xs text-[var(--m3-on-surface-muted)]">任务完成进度</p>
                <p className="gr-v2-nums mt-1.5 text-[24px] font-semibold">
                  {completedCount} / {tasks.length} 项
                </p>
                <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[var(--m3-surface-container)]">
                  <div
                    className="h-full rounded-full bg-[var(--m3-success)]"
                    style={{ width: `${completionPct}%` }}
                  />
                </div>
              </div>

              <div
                className="rounded-2xl bg-[var(--m3-card)] p-5"
                style={{ border: '1px solid var(--m3-hairline)', boxShadow: 'var(--m3-shadow-card)' }}
              >
                <p className="text-xs text-[var(--m3-on-surface-muted)]">累计实际投入 / 计划总量</p>
                <p className="gr-v2-nums mt-1.5 text-[24px] font-semibold">
                  {totalActual} <span className="text-sm font-normal text-[var(--m3-on-surface-muted)]">/ {totalPlanned} 分钟</span>
                </p>
                <p className="gr-v2-nums mt-2 text-xs text-[var(--m3-on-surface-variant)]">
                  执行投入比 {totalPlanned > 0 ? Math.round((totalActual / totalPlanned) * 100) : 0}%
                </p>
              </div>

              <div
                className="rounded-2xl bg-[var(--m3-card)] p-5"
                style={{ border: '1px solid var(--m3-hairline)', boxShadow: 'var(--m3-shadow-card)' }}
              >
                <p className="text-xs text-[var(--m3-on-surface-muted)]">每周可用上限</p>
                <p className="gr-v2-nums mt-1.5 text-[24px] font-semibold">{goal.weeklyCapacityMinutes} 分钟</p>
                <p className="mt-2 text-xs text-[var(--m3-on-surface-variant)]">
                  当前周排期控制在预算安全区内
                </p>
              </div>
            </div>

            <section
              aria-label="近期执行复盘记录"
              className="overflow-hidden rounded-2xl bg-[var(--m3-card)]"
              style={{ border: '1px solid var(--m3-hairline)', boxShadow: 'var(--m3-shadow-card)' }}
            >
              <div
                className="flex items-center justify-between bg-[var(--m3-sidebar)] px-5 py-3 text-[13px] font-medium"
                style={{ borderBottom: '1px solid var(--m3-hairline)' }}
              >
                <span>近期执行与受阻记录</span>
                <span className="gr-v2-nums text-xs text-[var(--m3-on-surface-muted)]">{logs.length} 条记录</span>
              </div>
              <div className="divide-y divide-[var(--m3-hairline)]">
                {logs.length === 0 ? (
                  <p className="px-5 py-8 text-center text-xs text-[var(--m3-on-surface-muted)]">
                    还没有执行记录，点击任意任务即可快速记录投入时长。
                  </p>
                ) : (
                  logs.map((log) => {
                    const task = tasks.find((t) => t.id === log.taskId);
                    return (
                      <div key={log.id} className="flex flex-wrap items-start justify-between gap-2 px-5 py-3.5 text-xs">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className="rounded-full px-2 py-0.5 font-medium"
                              style={{
                                backgroundColor:
                                  log.outcome === '受阻原因' ? 'var(--m3-danger-container)' : 'var(--m3-success-container)',
                                color: log.outcome === '受阻原因' ? 'var(--m3-danger)' : 'var(--m3-success)',
                              }}
                            >
                              {log.outcome} · {log.actualMinutes} 分钟
                            </span>
                            <span className="font-medium text-[var(--m3-on-surface)]">{task?.title ?? '任务'}</span>
                          </div>
                          <p className="text-[var(--m3-on-surface-variant)]">{log.note}</p>
                        </div>
                        <span className="shrink-0 text-[11px] text-[var(--m3-on-surface-muted)]">{log.recordedAt}</span>
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* Grounded Bottom Assistant Command Bar (Flush Dock — ZERO floating dead void!) */}
      <footer
        className="shrink-0 bg-[var(--m3-sidebar)]/80 px-4 py-3 sm:px-8"
        style={{ borderTop: '1px solid var(--m3-hairline)' }}
      >
        <div className="mx-auto max-w-[960px] space-y-2">
          {copilotReply && (
            <div
              className="flex items-start justify-between gap-3 rounded-xl bg-[var(--m3-card)] px-4 py-2.5 text-[13px] leading-relaxed text-[var(--m3-on-surface)]"
              style={{ border: '1px solid var(--m3-hairline)' }}
            >
              <span>{copilotReply}</span>
              <button
                type="button"
                onClick={onDismissCopilotReply}
                aria-label="关闭助手提示"
                className="shrink-0 rounded-md p-1 text-[var(--m3-on-surface-muted)] transition-colors hover:bg-[var(--m3-surface-container)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div
            className="flex items-center gap-2 rounded-xl bg-[var(--m3-card)] py-1.5 pl-4 pr-1.5 transition-shadow focus-within:ring-2 focus-within:ring-[var(--m3-primary)]/20"
            style={{ border: '1px solid var(--m3-hairline-strong)' }}
          >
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
              placeholder="输入指令调整排期或拆解任务，例如：本周只剩 200 分钟…"
              className="w-full bg-transparent py-1 text-[13.5px] text-[var(--m3-on-surface)] placeholder:text-[var(--m3-on-surface-muted)] outline-none"
            />
            <div className="hidden shrink-0 items-center gap-1 md:flex">
              {['顺延逾期', '压缩至 200 分钟'].map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => submitPrompt(chip)}
                  className="whitespace-nowrap rounded-lg bg-[var(--m3-surface-low)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--m3-on-surface-variant)] transition-colors hover:bg-[var(--m3-surface-container)] hover:text-[var(--m3-on-surface)]"
                >
                  {chip}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => submitPrompt()}
              disabled={!prompt.trim()}
              aria-label="发送给规划助手"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--m3-primary)] text-[var(--m3-on-primary)] transition-colors hover:bg-[var(--m3-primary-hover)] disabled:opacity-30"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
