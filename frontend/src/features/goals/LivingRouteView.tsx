import { useState } from 'react';
import { ArrowUp, Check, Lock, Plus, RotateCcw, X } from 'lucide-react';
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
  TODO: { label: '待办', color: 'var(--m3-on-surface-variant)', bg: 'var(--m3-surface-container)' },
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
    showPendingGhost
      ? proposal.diffs.filter((d) => d.operation === 'UPDATE').map((d) => [d.title, d])
      : [],
  );

  // Group tasks by stage preserving route order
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

  const submitPrompt = () => {
    const clean = prompt.trim();
    if (!clean) return;
    onSendRoutePrompt(clean);
    setPrompt('');
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--m3-bg)] text-[var(--m3-on-surface)]">
      {/* Scrollable Living Route Canvas */}
      <div className="gr-v2-scroll flex-1 overflow-y-auto px-5 pb-6 pt-6 sm:px-10">
        <div className="mx-auto max-w-[820px] space-y-6">
          {/* Header: Title + M3 Tonal Segmented Switch */}
          <header className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 space-y-1.5">
              <div className="gr-v2-nums flex flex-wrap items-center gap-2 text-xs text-[var(--m3-on-surface-variant)]">
                <span>{goal.category}</span>
                <span>·</span>
                <span>截止 {goal.dueDate}</span>
                <span>·</span>
                <span>
                  已完成 {completedCount} / {tasks.length} 站
                </span>
                <span>·</span>
                <span>版本 {goal.sourceVersion}</span>
              </div>
              <h1 className="text-[24px] font-medium tracking-[-0.02em] text-[var(--m3-on-surface)] sm:text-[28px]">
                {goal.title}
              </h1>
            </div>

            {/* M3 Pill Segmented Control */}
            <div className="inline-flex rounded-full bg-[var(--m3-surface-low)] p-1">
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
                    className="rounded-full px-4 py-1.5 text-[13px] font-medium transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--m3-primary-container)' : 'transparent',
                      color: active ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-variant)',
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </header>

          {/* Compact Weekly Capacity Strip (M3 Tonal Surface, ZERO border) */}
          <div className="flex flex-col gap-3 rounded-3xl bg-[var(--m3-surface-low)] px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-[13px] font-medium text-[var(--m3-on-surface)]">{proposal.weekLabel} 负荷轨道</p>
                {showPendingGhost && (
                  <span className="inline-flex shrink-0 whitespace-nowrap rounded-full bg-[var(--m3-primary-container)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--m3-on-primary-container)]">
                    含待审路线预览
                  </span>
                )}
              </div>
              <p className="text-xs leading-relaxed text-[var(--m3-on-surface-variant)]">
                {showPendingGhost
                  ? `含 ${proposal.diffs.length} 项待审调整，预计本周总负载 ${proposal.weeklyPlannedMinutes} / ${goal.weeklyCapacityMinutes} 分钟（确认前不写入）。`
                  : `每周可用上限 ${goal.weeklyCapacityMinutes} 分钟，点击任意站点即可更新状态或记录投入。`}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <div className="h-2 w-32 overflow-hidden rounded-full bg-[var(--m3-surface-high)]">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{ width: `${loadPct}%`, backgroundColor: 'var(--m3-primary)' }}
                />
              </div>
              <span className="gr-v2-nums whitespace-nowrap text-[13px] font-medium text-[var(--m3-on-surface)]">
                {proposal.weeklyPlannedMinutes} / {goal.weeklyCapacityMinutes} 分
              </span>
            </div>
          </div>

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
              className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--m3-surface-low)] px-4 py-3 text-[13px] text-[var(--m3-on-surface-variant)]"
            >
              <span>已取消本次路线调整，原计划与执行记录未受影响。</span>
              <button
                type="button"
                onClick={() => setBannerDismissed(true)}
                aria-label="关闭取消提示"
                className="rounded-full p-1 transition-colors hover:bg-[var(--m3-surface-container)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* MAIN HERO: Visual Route Timeline with In-Place Ghost Diff */}
          {subTab === 'route' && (
            <div className="space-y-7 pt-1">
              {stages.map((stage, sIdx) => {
                const stageGhosts = sIdx === ghostTargetIdx ? ghostCreates : [];
                return (
                  <section key={stage.title} className="space-y-3">
                    <div className="flex items-center justify-between px-1">
                      <h2 className="text-[13px] font-medium text-[var(--m3-on-surface-variant)]">{stage.title}</h2>
                      <span className="gr-v2-nums text-xs text-[var(--m3-on-surface-muted)]">
                        {stage.tasks.filter((t) => t.status === 'COMPLETED').length}/{stage.tasks.length} 已完成
                      </span>
                    </div>

                    {/* Vertical Transit Route Track (hide spine when stage has only 1 station) */}
                    <div className="relative space-y-2.5 pl-7">
                      {stage.tasks.length + stageGhosts.length > 1 && (
                        <div
                          aria-hidden="true"
                          className="absolute bottom-5 left-[11px] top-5 w-[2px] rounded-full bg-[var(--m3-surface-high)]"
                        />
                      )}

                      {stage.tasks.map((task) => {
                        const badge = STATUS_BADGE[task.status];
                        const ghostUpdate = updateMap.get(task.title);
                        const isSelected = selectedTaskId === task.id;
                        const isCompleted = task.status === 'COMPLETED';

                        return (
                          <div key={task.id} className="relative">
                            {/* Route Station Node on Spine */}
                            <span
                              aria-hidden="true"
                              className="absolute -left-7 top-4 flex h-6 w-6 items-center justify-center rounded-full"
                              style={{
                                backgroundColor: isCompleted
                                  ? 'var(--m3-success-container)'
                                  : ghostUpdate
                                    ? 'var(--m3-warning-container)'
                                    : task.status === 'BLOCKED'
                                      ? 'var(--m3-danger-container)'
                                      : 'var(--m3-surface-container)',
                                color: isCompleted
                                  ? 'var(--m3-success)'
                                  : ghostUpdate
                                    ? 'var(--m3-warning)'
                                    : task.status === 'BLOCKED'
                                      ? 'var(--m3-danger)'
                                      : 'var(--m3-primary)',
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

                            {/* Tonal Route Node Row (ZERO harsh borders; real dashed border only for ghost diff) */}
                            <button
                              type="button"
                              onClick={() => onSelectTask(task.id)}
                              className="w-full rounded-2xl px-4 py-3.5 text-left transition-colors hover:brightness-[0.98]"
                              style={{
                                backgroundColor: isSelected
                                  ? 'var(--m3-primary-container)'
                                  : ghostUpdate
                                    ? 'var(--m3-ghost-bg)'
                                    : 'var(--m3-surface-low)',
                                border: ghostUpdate
                                  ? '1.5px dashed var(--m3-ghost-border)'
                                  : '1.5px solid transparent',
                              }}
                            >
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span
                                      className="text-[14.5px] font-medium leading-snug"
                                      style={{
                                        color: isSelected ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface)',
                                      }}
                                    >
                                      {task.title}
                                    </span>
                                    {isCompleted && (
                                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--m3-success-container)] px-2 py-0.5 text-[11px] font-medium text-[var(--m3-success)]">
                                        <Lock className="h-2.5 w-2.5" />
                                        锁定保留
                                      </span>
                                    )}
                                  </div>

                                  {/* Inline Route Diff Overlay right on the node (no duplicate second screen!) */}
                                  {ghostUpdate ? (
                                    <div
                                      className="mt-1.5 space-y-0.5 text-xs"
                                      style={{
                                        color: isSelected
                                          ? 'var(--m3-on-primary-container)'
                                          : 'var(--m3-on-surface-variant)',
                                      }}
                                    >
                                      <p className={isSelected ? 'line-through opacity-70' : 'text-[var(--m3-on-surface-muted)] line-through'}>
                                        {ghostUpdate.beforeSummary}
                                      </p>
                                      <p className="font-medium" style={{ color: isSelected ? 'var(--m3-on-primary-container)' : 'var(--m3-primary)' }}>
                                        建议调整 → {ghostUpdate.afterSummary}
                                      </p>
                                      <p className={isSelected ? 'opacity-90' : ''}>{ghostUpdate.reason}</p>
                                    </div>
                                  ) : (
                                    <p
                                      className="gr-v2-nums mt-1 text-xs"
                                      style={{
                                        color: isSelected
                                          ? 'var(--m3-on-primary-container)'
                                          : 'var(--m3-on-surface-variant)',
                                        opacity: isSelected ? 0.85 : 1,
                                      }}
                                    >
                                      截止 {task.dueDate} · 已投 {task.actualMinutes} / 预计 {task.plannedMinutes} 分钟
                                    </p>
                                  )}
                                </div>

                                <span
                                  className="shrink-0 rounded-full px-2.5 py-0.5 text-[11.5px] font-medium"
                                  style={{ color: badge.color, backgroundColor: badge.bg }}
                                >
                                  {badge.label}
                                </span>
                              </div>
                            </button>
                          </div>
                        );
                      })}

                      {/* Ghost Added Route Stations (Google-Maps-style dashed alternate leg) */}
                      {stageGhosts.map((ghost) => (
                        <div key={ghost.id} className="relative">
                          <span
                            aria-hidden="true"
                            className="absolute -left-7 top-4 flex h-6 w-6 items-center justify-center rounded-full bg-[var(--m3-primary-container)] text-[var(--m3-primary)]"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </span>
                          <div
                            className="flex flex-wrap items-start justify-between gap-3 rounded-2xl px-4 py-3.5"
                            style={{
                              backgroundColor: 'var(--m3-ghost-bg)',
                              border: '1.5px dashed var(--m3-ghost-border)',
                            }}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="rounded-full bg-[var(--m3-primary-container)] px-2 py-0.5 text-[11px] font-medium text-[var(--m3-on-primary-container)]">
                                  新增预览
                                </span>
                                <span className="text-[14.5px] font-medium text-[var(--m3-on-surface)]">
                                  {ghost.title}
                                </span>
                              </div>
                              <p className="gr-v2-nums mt-1 text-xs font-medium text-[var(--m3-primary)]">
                                {ghost.afterSummary}
                              </p>
                              <p className="mt-0.5 text-xs text-[var(--m3-on-surface-variant)]">{ghost.reason}</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => onRemoveGhostDiff(ghost.id)}
                              className="inline-flex items-center gap-1 rounded-full bg-[var(--m3-bg)] px-3 py-1.5 text-xs font-medium text-[var(--m3-on-surface-variant)] transition-colors hover:bg-[var(--m3-danger-container)] hover:text-[var(--m3-danger)]"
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
            <div className="rounded-3xl bg-[var(--m3-surface-low)] p-10 text-center text-sm text-[var(--m3-on-surface-variant)]">
              将在 Slice 4 在此无边框色面内直接渲染 {subTab === 'weekly' ? 'FullCalendar 7 周容量日历' : 'ECharts 6 计划与实际复盘曲线'}。
            </div>
          )}
        </div>
      </div>

      {/* Bottom Floating Gemini Interaction Dock (Review Bar + Pill Composer) */}
      <div
        className="shrink-0 px-4 pb-3 pt-2.5 sm:px-10 sm:pb-5"
        style={{
          background: 'linear-gradient(to top, var(--m3-bg) 86%, transparent)',
        }}
      >
        <div className="mx-auto max-w-[820px] space-y-2">
          {/* Compact Copilot reply toast if user spoke from Route view (dismissible) */}
          {copilotReply && (
            <div className="flex items-start justify-between gap-3 rounded-2xl bg-[var(--m3-surface-low)] px-4 py-3 text-[13.5px] leading-relaxed text-[var(--m3-on-surface)]">
              <span>{copilotReply}</span>
              <button
                type="button"
                onClick={onDismissCopilotReply}
                aria-label="关闭助手提示"
                className="shrink-0 rounded-full p-1 text-[var(--m3-on-surface-muted)] transition-colors hover:bg-[var(--m3-surface-container)] hover:text-[var(--m3-on-surface)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* M3 Floating Review Action Bar when proposal is pending */}
          {showPendingGhost && (
            <div
              className="flex flex-wrap items-center justify-between gap-2.5 rounded-3xl bg-[var(--m3-surface-container)] px-4 py-2.5 sm:rounded-full sm:px-5"
              style={{ boxShadow: 'var(--m3-shadow-float)' }}
            >
              <span className="gr-v2-nums text-[12.5px] font-medium text-[var(--m3-on-surface)] sm:text-[13px]">
                路线预览 rev {proposal.revision} · {proposal.diffs.length} 项变更 · {proposal.weeklyPlannedMinutes}/
                {goal.weeklyCapacityMinutes} 分
              </span>
              <div className="flex items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={onRejectProposal}
                  className="rounded-full px-3 py-1.5 text-[12.5px] font-medium text-[var(--m3-on-surface-variant)] transition-colors hover:bg-[var(--m3-surface-high)] sm:px-3.5 sm:text-[13px]"
                >
                  放弃预览
                </button>
                <button
                  type="button"
                  onClick={onConfirmProposal}
                  className="rounded-full bg-[var(--m3-primary)] px-3.5 py-1.5 text-[12.5px] font-medium text-[var(--m3-on-primary)] transition-colors hover:bg-[var(--m3-primary-hover)] sm:px-4 sm:text-[13px]"
                >
                  确认应用到路线
                </button>
              </div>
            </div>
          )}

          {/* Signature Google Gemini Rounded-Full Input Capsule */}
          <div className="flex items-center gap-2 rounded-[28px] bg-[var(--m3-surface-low)] px-5 py-2.5 transition-colors focus-within:bg-[var(--m3-surface-container)]">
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
              placeholder="对当前路线提问或调整，例如：这周只能投入 200 分钟，帮我重排…"
              className="w-full bg-transparent py-1.5 text-[14.5px] text-[var(--m3-on-surface)] placeholder:text-[var(--m3-on-surface-muted)] outline-none"
            />
            <button
              type="button"
              onClick={submitPrompt}
              disabled={!prompt.trim()}
              aria-label="发送给路线助手"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--m3-primary)] text-[var(--m3-on-primary)] transition-colors hover:bg-[var(--m3-primary-hover)] disabled:opacity-35"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
