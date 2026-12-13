import { useState } from 'react';
import { ArrowUp, CheckCircle2, X } from 'lucide-react';
import type { V2GoalSummary, V2ProposalItem, V2TaskItem } from '../workspace/v2DemoData';
import { RoadmapTimelineCanvas } from './RoadmapTimelineCanvas';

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

  const showPendingGhost = proposal.status === 'PENDING_REVIEW' && proposal.goalId === goal.id;
  const completedCount = tasks.filter((t) => t.status === 'COMPLETED').length;
  const inProgressCount = tasks.filter((t) => t.status === 'IN_PROGRESS').length;
  const blockedCount = tasks.filter((t) => t.status === 'BLOCKED').length;

  const submitPrompt = () => {
    const clean = prompt.trim();
    if (!clean) return;
    onSendRoutePrompt(clean);
    setPrompt('');
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--m3-bg)] text-[var(--m3-on-surface)]">
      {/* Calm, Spacious Google × Linear Workspace Canvas */}
      <div className="gr-v2-scroll flex-1 overflow-y-auto px-5 pb-8 pt-7 sm:px-10 sm:pt-9">
        <div className="mx-auto max-w-[1020px] space-y-6">
          {/* Pure Chinese Editorial Header */}
          <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0 space-y-1.5">
              <div className="gr-v2-nums flex flex-wrap items-center gap-2 text-[12.5px] text-[var(--m3-on-surface-muted)]">
                <span className="rounded-md bg-[var(--m3-surface-low)] px-2 py-0.5 font-medium text-[var(--m3-on-surface-variant)]">
                  {goal.category}
                </span>
                <span>目标截止 {goal.dueDate}</span>
                <span>·</span>
                <span>
                  已完成 {completedCount} / {tasks.length} 项
                </span>
              </div>
              <h1 className="text-[24px] font-semibold leading-tight tracking-[-0.025em] text-[var(--m3-on-surface)] sm:text-[28px]">
                {goal.title}
              </h1>
            </div>

            {/* Clean Segmented View Switch */}
            <div
              className="inline-flex shrink-0 self-start rounded-xl bg-[var(--m3-surface-low)] p-1 sm:self-auto"
              style={{ border: '1px solid var(--m3-hairline)' }}
            >
              {(
                [
                  { id: 'route', label: '路线时间轴' },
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
                    className="whitespace-nowrap rounded-lg px-3.5 py-1.5 text-[12.5px] font-medium transition-all"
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
          </header>

          {/* Terminal feedback after Confirm / Reject */}
          {proposal.status === 'APPLIED' && !bannerDismissed && (
            <div
              role="status"
              className="flex items-center justify-between gap-3 rounded-xl bg-[var(--m3-success-container)] px-4 py-3 text-[13px] text-[var(--m3-success)]"
              style={{ border: '1px solid rgba(21, 128, 61, 0.18)' }}
            >
              <span className="inline-flex items-center gap-2 font-medium">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                新路线已原子应用并回读核对（当前版本 {goal.sourceVersion}）
              </span>
              <button
                type="button"
                onClick={() => setBannerDismissed(true)}
                aria-label="关闭应用提示"
                className="rounded-md p-1 transition-colors hover:bg-black/5"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          {proposal.status === 'REJECTED' && !bannerDismissed && (
            <div
              role="status"
              className="flex items-center justify-between gap-3 rounded-xl bg-[var(--m3-surface-low)] px-4 py-3 text-[13px] text-[var(--m3-on-surface-variant)]"
            >
              <span>已取消本次路线调整，原计划与执行记录未受影响。</span>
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

          {subTab === 'route' ? (
            <>
              {/* ZONE 1 (HERO): Linear × Google Calendar Date-Scaled Horizontal Roadmap */}
              <RoadmapTimelineCanvas
                goal={goal}
                tasks={tasks}
                proposal={proposal}
                selectedTaskId={selectedTaskId}
                onSelectTask={onSelectTask}
                onRemoveGhostDiff={onRemoveGhostDiff}
                onConfirmProposal={onConfirmProposal}
                onRejectProposal={onRejectProposal}
              />

              {/* ZONE 2 (QUIET CONTEXT): Proposal Rationale Strip OR Calm Progress Summary — Zero Duplicated Tables! */}
              {showPendingGhost ? (
                <div
                  className="flex flex-col gap-3 rounded-2xl bg-[var(--m3-sidebar)] px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
                  style={{ border: '1px solid var(--m3-hairline)' }}
                >
                  <div className="min-w-0 space-y-1">
                    <p className="inline-flex items-center gap-2 text-[13px] font-medium text-[var(--m3-on-surface)]">
                      <span className="h-2 w-2 rounded-full bg-[var(--m3-primary)]" aria-hidden="true" />
                      本次重排说明
                    </p>
                    <p className="text-[12.5px] leading-relaxed text-[var(--m3-on-surface-variant)]">
                      {proposal.summary} 点击时间轴上任意任务行，即可查看详细调整依据或记录本次投入。
                    </p>
                  </div>
                  <div className="gr-v2-nums flex shrink-0 items-center gap-4 text-[12px] text-[var(--m3-on-surface-variant)]">
                    <div>
                      <span className="font-semibold text-[var(--m3-on-surface)]">{proposal.diffs.length}</span> 项变更
                    </div>
                    <span aria-hidden="true" className="h-3.5 w-[1px] bg-[var(--m3-hairline)]" />
                    <div>
                      已完成 <span className="font-semibold text-[var(--m3-success)]">锁定保留</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-3">
                  <div
                    className="rounded-xl bg-[var(--m3-sidebar)] px-4 py-3.5"
                    style={{ border: '1px solid var(--m3-hairline)' }}
                  >
                    <p className="text-[12px] text-[var(--m3-on-surface-muted)]">进行中</p>
                    <p className="gr-v2-nums mt-1 text-[20px] font-semibold text-[var(--m3-on-surface)]">
                      {inProgressCount} 项
                    </p>
                  </div>
                  <div
                    className="rounded-xl bg-[var(--m3-sidebar)] px-4 py-3.5"
                    style={{ border: '1px solid var(--m3-hairline)' }}
                  >
                    <p className="text-[12px] text-[var(--m3-on-surface-muted)]">受阻待处理</p>
                    <p
                      className="gr-v2-nums mt-1 text-[20px] font-semibold"
                      style={{ color: blockedCount > 0 ? 'var(--m3-danger)' : 'var(--m3-success)' }}
                    >
                      {blockedCount} 项
                    </p>
                  </div>
                  <div
                    className="rounded-xl bg-[var(--m3-sidebar)] px-4 py-3.5"
                    style={{ border: '1px solid var(--m3-hairline)' }}
                  >
                    <p className="text-[12px] text-[var(--m3-on-surface-muted)]">每周可用预算</p>
                    <p className="gr-v2-nums mt-1 text-[20px] font-semibold text-[var(--m3-on-surface)]">
                      {goal.weeklyCapacityMinutes} 分钟
                    </p>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div
              className="rounded-2xl bg-[var(--m3-sidebar)] p-12 text-center text-sm text-[var(--m3-on-surface-variant)]"
              style={{ border: '1px solid var(--m3-hairline)' }}
            >
              将在 Slice 4 在此渲染 {subTab === 'weekly' ? 'FullCalendar 7 周容量日历' : 'ECharts 6 计划与实际复盘曲线'}。
            </div>
          )}
        </div>
      </div>

      {/* Bottom Serene Google Gemini Floating Capsule */}
      <div className="shrink-0 px-5 pb-5 pt-2 sm:px-10">
        <div className="mx-auto max-w-[740px] space-y-2.5">
          {copilotReply && (
            <div
              className="flex items-start justify-between gap-3 rounded-2xl bg-[var(--m3-sidebar)] px-4 py-3 text-[13px] leading-relaxed text-[var(--m3-on-surface)]"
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
            className="flex items-center gap-2 rounded-full bg-[var(--m3-card)] py-2 pl-5 pr-2 transition-shadow focus-within:ring-2 focus-within:ring-[var(--m3-primary)]/20"
            style={{ border: '1px solid var(--m3-hairline-strong)', boxShadow: 'var(--m3-shadow-float)' }}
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
              placeholder="告诉 GoalRoute 调整排期，例如：这周只能投入 200 分钟，帮我顺延受阻任务…"
              className="w-full bg-transparent py-1 text-[14px] text-[var(--m3-on-surface)] placeholder:text-[var(--m3-on-surface-muted)] outline-none"
            />
            <button
              type="button"
              onClick={submitPrompt}
              disabled={!prompt.trim()}
              aria-label="发送给路线助手"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--m3-primary)] text-[var(--m3-on-primary)] transition-colors hover:bg-[var(--m3-primary-hover)] disabled:opacity-30"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
