import { useState } from 'react';
import { ArrowRight, ArrowUp, Check, Lock, Plus, RotateCcw, X } from 'lucide-react';
import type { TaskStatus } from '../../types';
import type { V2GoalSummary, V2ProposalItem, V2TaskItem } from '../workspace/v2DemoData';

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
  IN_PROGRESS: { label: '进行中', color: 'var(--m3-on-primary-container)', bg: 'var(--m3-primary-container)' },
  BLOCKED: { label: '受阻', color: 'var(--m3-danger)', bg: 'var(--m3-danger-container)' },
  COMPLETED: { label: '已完成', color: 'var(--m3-success)', bg: 'var(--m3-success-container)' },
};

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
  const ghostCreates = showPendingGhost ? proposal.diffs.filter((d) => d.operation === 'CREATE') : [];
  const updateMap = new Map(
    showPendingGhost ? proposal.diffs.filter((d) => d.operation === 'UPDATE').map((d) => [d.title, d]) : [],
  );

  const stages = Array.from(new Set(tasks.map((t) => t.stageTitle))).map((stageTitle) => ({
    title: stageTitle,
    tasks: tasks.filter((t) => t.stageTitle === stageTitle),
  }));
  const ghostTargetIdx = Math.max(
    0,
    stages.findIndex((s) => s.title.includes('阶段二')),
  );

  const completedCount = tasks.filter((t) => t.status === 'COMPLETED').length;
  const loadPct = Math.min(100, Math.round((proposal.weeklyPlannedMinutes / goal.weeklyCapacityMinutes) * 100));
  const ringRadius = 15;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (1 - loadPct / 100);

  const submitPrompt = () => {
    const clean = prompt.trim();
    if (!clean) return;
    onSendRoutePrompt(clean);
    setPrompt('');
  };

  return (
    <div
      className="flex h-full min-h-0 flex-col bg-[var(--m3-bg)] text-[var(--m3-on-surface)]"
      style={{ backgroundImage: 'var(--m3-gemini-wash)', backgroundRepeat: 'no-repeat' }}
    >
      {/* Scrollable Editorial Living Route Canvas */}
      <div className="gr-v2-scroll flex-1 overflow-y-auto px-5 pb-8 pt-6 sm:px-10 sm:pt-8">
        <div className="mx-auto max-w-[780px] space-y-7">
          {/* Asymmetric Editorial Hero Header (No clunky full-width bar!) */}
          <header className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2 text-[12px] font-medium text-[var(--m3-on-surface-muted)]">
                <span className="rounded-full bg-[var(--m3-surface-low)] px-2.5 py-0.5 text-[var(--m3-on-surface-variant)]">
                  {goal.category}
                </span>
                <span className="gr-v2-nums">截止 {goal.dueDate}</span>
                <span aria-hidden="true" className="opacity-40">
                  /
                </span>
                <span className="gr-v2-nums" title={`当前计划快照 ${goal.sourceVersion}`}>
                  已完成 {completedCount} / {tasks.length} 站
                </span>
              </div>
              <h1 className="text-[26px] font-semibold leading-[1.22] tracking-[-0.03em] text-[var(--m3-on-surface)] sm:text-[32px]">
                {goal.title}
              </h1>
            </div>

            {/* Right Focal Anchor: Compact Weekly Load Ring + Segmented Switch */}
            <div className="flex shrink-0 flex-wrap items-center gap-3 sm:flex-col sm:items-end sm:gap-2.5">
              <div
                className="inline-flex items-center gap-2.5 rounded-full bg-[var(--m3-card)] py-1.5 pl-2 pr-3.5"
                style={{ border: '1px solid var(--m3-hairline)', boxShadow: 'var(--m3-shadow-card)' }}
                title={`${proposal.weekLabel} 计划负荷`}
              >
                <svg className="h-9 w-9 -rotate-90" viewBox="0 0 36 36" aria-hidden="true">
                  <circle
                    cx="18"
                    cy="18"
                    r={ringRadius}
                    fill="none"
                    stroke="var(--m3-surface-container)"
                    strokeWidth="3"
                  />
                  <circle
                    cx="18"
                    cy="18"
                    r={ringRadius}
                    fill="none"
                    stroke="var(--m3-primary)"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringDashOffset}
                  />
                </svg>
                <div className="leading-tight">
                  <p className="gr-v2-nums text-[13px] font-semibold text-[var(--m3-on-surface)]">
                    {proposal.weeklyPlannedMinutes}
                    <span className="font-normal text-[var(--m3-on-surface-muted)]">
                      {' '}
                      / {goal.weeklyCapacityMinutes} 分
                    </span>
                  </p>
                  <p className="text-[11px] text-[var(--m3-on-surface-muted)]">
                    {showPendingGhost ? '预览周负荷' : '本周负荷'}
                  </p>
                </div>
              </div>

              {/* Crisp Segmented Switch */}
              <div
                className="inline-flex rounded-full bg-[var(--m3-surface-low)] p-1"
                style={{ border: '1px solid var(--m3-hairline)' }}
              >
                {(
                  [
                    { id: 'route', label: '路线图' },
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
                      className="rounded-full px-3.5 py-1 text-[12.5px] font-medium transition-all"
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
            </div>
          </header>

          {/* Terminal feedback after Confirm / Reject (dismissible) */}
          {proposal.status === 'APPLIED' && !bannerDismissed && (
            <div
              role="status"
              className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--m3-success-container)] px-4 py-3 text-[13px] text-[var(--m3-success)]"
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
              className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--m3-card)] px-4 py-3 text-[13px] text-[var(--m3-on-surface-variant)]"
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

          {/* MAIN HERO: Airy Floating-Card Living Route (Zero Dashed Wireframe Boxes!) */}
          {subTab === 'route' && (
            <div className="space-y-8">
              {stages.map((stage, sIdx) => {
                const stageGhosts = sIdx === ghostTargetIdx ? ghostCreates : [];
                return (
                  <section key={stage.title} className="space-y-3">
                    <div className="flex items-center justify-between px-1">
                      <h2 className="text-[13px] font-semibold tracking-[-0.01em] text-[var(--m3-on-surface-variant)]">
                        {stage.title}
                      </h2>
                      <span className="gr-v2-nums text-[12px] font-medium text-[var(--m3-on-surface-muted)]">
                        {stage.tasks.filter((t) => t.status === 'COMPLETED').length} / {stage.tasks.length} 完成
                      </span>
                    </div>

                    {/* Transit Route Track */}
                    <div className="relative space-y-3 pl-8">
                      {stage.tasks.length + stageGhosts.length > 1 && (
                        <div
                          aria-hidden="true"
                          className="absolute bottom-6 left-[11px] top-6 w-[2px] rounded-full bg-[var(--m3-surface-container)]"
                        />
                      )}

                      {stage.tasks.map((task) => {
                        const badge = STATUS_BADGE[task.status];
                        const ghostUpdate = updateMap.get(task.title);
                        const isSelected = selectedTaskId === task.id;
                        const isCompleted = task.status === 'COMPLETED';

                        return (
                          <div key={task.id} className="relative">
                            {/* Route Station Node */}
                            <span
                              aria-hidden="true"
                              className="absolute -left-8 top-5 flex h-6 w-6 items-center justify-center rounded-full"
                              style={{
                                backgroundColor: isCompleted
                                  ? 'var(--m3-success-container)'
                                  : ghostUpdate
                                    ? 'var(--m3-primary-container)'
                                    : task.status === 'BLOCKED'
                                      ? 'var(--m3-danger-container)'
                                      : 'var(--m3-card)',
                                color: isCompleted
                                  ? 'var(--m3-success)'
                                  : ghostUpdate
                                    ? 'var(--m3-primary)'
                                    : task.status === 'BLOCKED'
                                      ? 'var(--m3-danger)'
                                      : 'var(--m3-primary)',
                                border:
                                  !isCompleted && !ghostUpdate && task.status !== 'BLOCKED'
                                    ? '1.5px solid var(--m3-hairline-strong)'
                                    : 'none',
                              }}
                            >
                              {isCompleted ? (
                                <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                              ) : ghostUpdate ? (
                                <RotateCcw className="h-3 w-3" />
                              ) : (
                                <span className="h-2 w-2 rounded-full bg-current" />
                              )}
                            </span>

                            {/* Crisp Floating White Card (Max 2 Scannable Lines!) */}
                            <button
                              type="button"
                              onClick={() => onSelectTask(task.id)}
                              className={`gr-v2-card relative w-full overflow-hidden rounded-[18px] px-5 py-4 text-left ${
                                isCompleted ? 'opacity-85 hover:opacity-100' : ''
                              }`}
                              style={{
                                borderColor: isSelected ? 'var(--m3-primary)' : undefined,
                                boxShadow: isSelected ? 'var(--m3-shadow-card-hover)' : undefined,
                              }}
                            >
                              {/* Gemini 3px Luminous Left Accent Rail for AI-Proposed Adjustments */}
                              {ghostUpdate && (
                                <span
                                  aria-hidden="true"
                                  className="absolute bottom-3 left-0 top-3 w-[3.5px] rounded-r-full"
                                  style={{ background: 'var(--m3-gemini-rail)' }}
                                />
                              )}

                              <div className="flex items-start justify-between gap-4">
                                <div className="min-w-0 flex-1 space-y-1.5">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-[15px] font-medium leading-snug tracking-[-0.012em] text-[var(--m3-on-surface)]">
                                      {task.title}
                                    </span>
                                    {isCompleted && (
                                      <span
                                        className="inline-flex items-center gap-1 rounded-full bg-[var(--m3-success-container)] px-2 py-0.5 text-[11px] font-medium text-[var(--m3-success)]"
                                        title="已完成站点受系统不变量锁定，重排永不覆盖"
                                      >
                                        <Lock className="h-2.5 w-2.5" />
                                        锁定保留
                                      </span>
                                    )}
                                  </div>

                                  {/* Compact 1-Line Diff Pill (Full rationale lives in Right Sheet on click!) */}
                                  {ghostUpdate ? (
                                    <div className="gr-v2-nums flex flex-wrap items-center gap-2 text-[12.5px]">
                                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--m3-primary-container)] px-2.5 py-0.5 text-[11.5px] font-medium text-[var(--m3-on-primary-container)]">
                                        建议调整
                                        <span className="opacity-65 line-through">{task.dueDate.slice(5)}</span>
                                        <ArrowRight className="h-3 w-3" />
                                        <span>{ghostUpdate.newDueDate?.slice(5) ?? '顺延'}</span>
                                      </span>
                                      <span className="text-[var(--m3-on-surface-muted)]">
                                        预计 {ghostUpdate.plannedMinutes} 分钟 · 点击查看详情
                                      </span>
                                    </div>
                                  ) : (
                                    <p className="gr-v2-nums text-[12.5px] text-[var(--m3-on-surface-muted)]">
                                      截止 {task.dueDate} · 已投 {task.actualMinutes} / 预计 {task.plannedMinutes} 分钟
                                    </p>
                                  )}
                                </div>

                                <span
                                  className="mt-0.5 shrink-0 rounded-full px-2.5 py-0.5 text-[11.5px] font-medium"
                                  style={{ color: badge.color, backgroundColor: badge.bg }}
                                >
                                  {badge.label}
                                </span>
                              </div>
                            </button>
                          </div>
                        );
                      })}

                      {/* Frosted Gemini Ghost-Added Station (Sleek Tinted Glass, NOT Heavy Wireframe!) */}
                      {stageGhosts.map((ghost) => (
                        <div key={ghost.id} className="relative">
                          <span
                            aria-hidden="true"
                            className="absolute -left-8 top-5 flex h-6 w-6 items-center justify-center rounded-full bg-[var(--m3-primary-container)] text-[var(--m3-primary)]"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </span>
                          <div
                            className="relative flex flex-wrap items-center justify-between gap-3 overflow-hidden rounded-[18px] px-5 py-4"
                            style={{
                              backgroundColor: 'var(--m3-ghost-bg)',
                              border: '1px solid var(--m3-ghost-border)',
                            }}
                          >
                            <span
                              aria-hidden="true"
                              className="absolute bottom-3 left-0 top-3 w-[3.5px] rounded-r-full"
                              style={{ background: 'var(--m3-gemini-rail)' }}
                            />
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="rounded-full bg-[var(--m3-primary-container)] px-2 py-0.5 text-[11px] font-semibold text-[var(--m3-on-primary-container)]">
                                  新增预览
                                </span>
                                <span className="text-[15px] font-medium tracking-[-0.012em] text-[var(--m3-on-surface)]">
                                  {ghost.title}
                                </span>
                              </div>
                              <p className="gr-v2-nums text-[12.5px] text-[var(--m3-on-surface-variant)]">
                                截止 {ghost.newDueDate ?? '12-17'} · 预计 {ghost.plannedMinutes} 分钟
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => onRemoveGhostDiff(ghost.id)}
                              className="inline-flex items-center gap-1 rounded-full bg-[var(--m3-card)] px-3 py-1.5 text-xs font-medium text-[var(--m3-on-surface-variant)] transition-colors hover:bg-[var(--m3-danger-container)] hover:text-[var(--m3-danger)]"
                              style={{ border: '1px solid var(--m3-hairline)' }}
                            >
                              <X className="h-3 w-3" />
                              移除
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          )}

          {subTab !== 'route' && (
            <div className="gr-v2-card rounded-3xl p-10 text-center text-sm text-[var(--m3-on-surface-variant)]">
              将在 Slice 4 在此渲染 {subTab === 'weekly' ? 'FullCalendar 7 周容量日历' : 'ECharts 6 计划与实际复盘曲线'}。
            </div>
          )}
        </div>
      </div>

      {/* Bottom Floating Interaction Dock (Compact Centered Island + Elevated Glass Capsule) */}
      <div
        className="shrink-0 px-4 pb-3.5 pt-2 sm:px-10 sm:pb-5"
        style={{ background: 'linear-gradient(to top, var(--m3-bg) 78%, transparent)' }}
      >
        <div className="mx-auto max-w-[680px] space-y-2.5">
          {copilotReply && (
            <div
              className="flex items-start justify-between gap-3 rounded-2xl bg-[var(--m3-card)] px-4 py-3 text-[13.5px] leading-relaxed text-[var(--m3-on-surface)]"
              style={{ border: '1px solid var(--m3-hairline)', boxShadow: 'var(--m3-shadow-card)' }}
            >
              <span>{copilotReply}</span>
              <button
                type="button"
                onClick={onDismissCopilotReply}
                aria-label="关闭助手提示"
                className="shrink-0 rounded-full p-1 text-[var(--m3-on-surface-muted)] transition-colors hover:bg-[var(--m3-surface-low)] hover:text-[var(--m3-on-surface)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Compact Centered Floating Preview Island (Breaks the "Double-Chin" equal-width stack!) */}
          {showPendingGhost && (
            <div className="flex justify-center">
              <div
                className="inline-flex flex-wrap items-center justify-center gap-2 rounded-full bg-[var(--m3-card)]/95 px-3.5 py-1.5 backdrop-blur-md sm:gap-3 sm:pl-4 sm:pr-2"
                style={{ border: '1px solid var(--m3-hairline-strong)', boxShadow: 'var(--m3-shadow-float)' }}
              >
                <span className="inline-flex items-center gap-2 text-[12.5px] font-medium text-[var(--m3-on-surface)]">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rounded-full"
                    style={{ background: 'var(--m3-gemini-rail)' }}
                  />
                  <span className="gr-v2-nums">{proposal.diffs.length} 项路线变更预览</span>
                </span>
                <span aria-hidden="true" className="hidden h-3.5 w-[1px] bg-[var(--m3-hairline)] sm:block" />
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onRejectProposal}
                    className="rounded-full px-3 py-1 text-[12.5px] font-medium text-[var(--m3-on-surface-variant)] transition-colors hover:bg-[var(--m3-surface-low)]"
                  >
                    放弃预览
                  </button>
                  <button
                    type="button"
                    onClick={onConfirmProposal}
                    className="rounded-full bg-[var(--m3-primary)] px-3.5 py-1 text-[12.5px] font-medium text-[var(--m3-on-primary)] transition-colors hover:bg-[var(--m3-primary-hover)]"
                  >
                    确认应用到路线
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Elevated Pure-White Gemini Input Capsule */}
          <div
            className="flex items-center gap-2 rounded-full bg-[var(--m3-card)] py-2 pl-5 pr-2 transition-shadow focus-within:ring-2 focus-within:ring-[var(--m3-primary)]/25"
            style={{ border: '1px solid var(--m3-hairline)', boxShadow: 'var(--m3-shadow-float)' }}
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
              placeholder="告诉 GoalRoute 调整路线，例如：这周只能投入 200 分钟…"
              className="w-full bg-transparent py-1.5 text-[14.5px] text-[var(--m3-on-surface)] placeholder:text-[var(--m3-on-surface-muted)] outline-none"
            />
            <button
              type="button"
              onClick={submitPrompt}
              disabled={!prompt.trim()}
              aria-label="发送给路线助手"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--m3-primary)] text-[var(--m3-on-primary)] transition-all hover:bg-[var(--m3-primary-hover)] disabled:opacity-30"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
