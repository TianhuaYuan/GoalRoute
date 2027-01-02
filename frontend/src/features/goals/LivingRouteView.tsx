import { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowUp, BookOpen, CalendarDays, CheckCircle2, GitBranch, LineChart, Plus, RotateCcw, Search, X } from 'lucide-react';
import type { V2ExecutionLogItem, V2GoalSummary, V2ProposalItem, V2TaskItem } from '../workspace/demoData';
import { GoalRouteFlowCanvas } from './GoalRouteFlowCanvas';
import { ReviewAnalyticsPanel } from './ReviewAnalyticsPanel';
import type { V2Analytics } from '../workspace/workspaceStore';
import { RoadmapTimelineCanvas } from './RoadmapTimelineCanvas';
import { LearningRoutePanel } from './LearningRoutePanel';

export type GoalSubTab = 'graph' | 'timeline' | 'review' | 'learning';

interface LivingRouteViewProps {
  goal: V2GoalSummary;
  tasks: V2TaskItem[];
  logs: V2ExecutionLogItem[];
  proposal: V2ProposalItem;
  dark: boolean;
  subTab: GoalSubTab;
  onChangeSubTab: (tab: GoalSubTab) => void;
  selectedTaskId: string | null;
  canUndoApply: boolean;
  sendingPrompt?: boolean;
  copilotReply: string | null;
  onDismissCopilotReply: () => void;
  onOpenCommandPalette: () => void;
  onSelectTask: (taskId: string) => void;
  onToggleComplete: (taskId: string) => void;
  onShiftTaskDate: (taskId: string, deltaDays: number) => void;
  onAddTask: (title: string, dueDate: string, plannedMinutes: number) => void;
  onAskAssistant: () => void;
  /** 当前数据源是否支持直接添加任务；不支持时隐藏入口 */
  canAddTask: boolean;
  /** 是否显示「推演演示」动画（演示叙事） */
  showSimulation?: boolean;
  /** 阶段分组名与是否准点是否取自真实数据 */
  labelsFromData?: boolean;
  /** 是否提供效能复盘页签 */
  showReview?: boolean;
  /** 效能复盘的真实数据序列；缺省时使用演示序列 */
  analytics?: V2Analytics | null;
  onRemoveGhostDiff: (diffId: string) => void;
  onConfirmProposal: () => void;
  onUndoProposal: () => void;
  onRejectProposal: () => void;
  onSendRoutePrompt: (prompt: string) => void;
}

const SUB_TABS: Array<{ id: GoalSubTab; label: string; icon: typeof GitBranch }> = [
  { id: 'graph', label: '路线星图', icon: GitBranch },
  { id: 'timeline', label: '排期时间轴', icon: CalendarDays },
  { id: 'review', label: '效能复盘', icon: LineChart },
  { id: 'learning', label: '学习路线', icon: BookOpen },
];

export function LivingRouteView({
  goal,
  tasks,
  logs,
  proposal,
  dark,
  subTab,
  onChangeSubTab,
  selectedTaskId,
  canUndoApply,
  sendingPrompt = false,
  copilotReply,
  onDismissCopilotReply,
  onOpenCommandPalette,
  onSelectTask,
  onToggleComplete,
  onShiftTaskDate,
  onAddTask,
  onAskAssistant,
  canAddTask,
  showSimulation,
  labelsFromData,
  showReview = true,
  analytics = null,
  onRemoveGhostDiff,
  onConfirmProposal,
  onUndoProposal,
  onRejectProposal,
  onSendRoutePrompt,
}: LivingRouteViewProps) {
  const [addingTask, setAddingTask] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [bannerDismissed, setBannerDismissed] = useState(false);

  const completedCount = tasks.filter((t) => t.status === 'COMPLETED').length;
  const startAddingTask = () => {
    onChangeSubTab('timeline');
    setAddingTask(true);
  };

  const submitPrompt = (override?: string) => {
    if (sendingPrompt) return;
    const clean = (override ?? prompt).trim();
    if (!clean) return;
    onSendRoutePrompt(clean);
    setPrompt('');
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-transparent text-[var(--m3-on-surface)]">
      <header
        className="flex shrink-0 flex-col gap-3 border-b border-[var(--gr-border)] bg-[var(--gr-surface)] px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-7"
      >
        <div className="min-w-0 space-y-1">
          <div className="gr-v2-nums flex flex-wrap items-center gap-2 text-[11.5px] text-[var(--gr-text-muted)]">
            <span className="rounded-[var(--gr-r-xs)] bg-[var(--gr-accent-soft)] px-2 py-0.5 font-medium text-[var(--gr-accent-ink)]">
              {goal.category}
            </span>
            <span>截止 {goal.dueDate.replace(/-/g, '/')}</span>
            <span>·</span>
            <span>
              已完成 {completedCount} / {tasks.length} 项
            </span>
          </div>
          <h1 className="text-[19px] font-bold leading-snug tracking-[-0.025em] text-[var(--m3-on-surface)] sm:text-[22px]">
            {goal.title}
          </h1>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {/* Framer Motion Shared-Element Spring Tab Switcher */}
          <div
            className="inline-flex rounded-xl bg-[var(--m3-surface-low)] p-1"
            style={{ border: '1px solid var(--m3-hairline)' }}
          >
            {SUB_TABS.filter((tab) => tab.id !== 'review' || showReview).map((tab) => {
              const Icon = tab.icon;
              const active = subTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onChangeSubTab(tab.id)}
                  className="relative inline-flex items-center gap-1 whitespace-nowrap rounded-[var(--gr-r-sm)] px-2 py-1 text-[12px] font-medium transition-colors sm:gap-1.5 sm:px-3 sm:py-1.5 sm:text-[12.5px]"
                  style={{
                    color: active ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-variant)',
                  }}
                >
                  {active && (
                    <motion.span
                      layoutId="gr-v2-subtab-pill"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-lg bg-[var(--m3-card)]"
                      style={{ boxShadow: 'var(--m3-shadow-card)', border: '1px solid var(--m3-hairline)' }}
                    />
                  )}
                  <Icon className="relative z-10 h-3.5 w-3.5" />
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {canAddTask && (
            <button
              type="button"
              onClick={startAddingTask}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-[var(--m3-card)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--m3-on-surface)] transition-colors hover:bg-[var(--m3-surface-low)]"
              style={{ border: '1px solid var(--m3-hairline)' }}
            >
              <Plus className="h-3.5 w-3.5 text-[var(--m3-primary)]" />
              添加任务
            </button>
          )}

          <button
            type="button"
            onClick={onOpenCommandPalette}
            aria-label="打开全局命令面板"
            className="hidden items-center gap-1.5 rounded-xl bg-[var(--m3-surface-low)] px-2.5 py-1.5 text-[12px] text-[var(--m3-on-surface-variant)] transition-colors hover:bg-[var(--m3-surface-container)] hover:text-[var(--m3-on-surface)] lg:inline-flex"
            style={{ border: '1px solid var(--m3-hairline)' }}
          >
            <Search className="h-3.5 w-3.5" />
            <kbd className="gr-v2-mono text-[11px]">⌘K</kbd>
          </button>
        </div>
      </header>

      {/* Apply / Reject Status Strip with 1-Click Undo */}
      {proposal.status === 'APPLIED' && proposal.goalId === goal.id && !bannerDismissed && (
        <div
          role="status"
          className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--gr-success-border)] bg-[var(--gr-success-soft)] px-5 py-2 text-[13px] text-[var(--gr-success)] sm:px-7"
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
              className="rounded-md p-1 transition-colors hover:bg-black/10"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* VIEW 1: Real Interactive @xyflow/react (React Flow) AI Route Graph */}
      {subTab === 'graph' && (
        <GoalRouteFlowCanvas
          goal={goal}
          tasks={tasks}
          proposal={proposal}
          dark={dark}
          selectedTaskId={selectedTaskId}
          onSelectTask={onSelectTask}
          onToggleComplete={onToggleComplete}
          onAddFirstTask={canAddTask ? startAddingTask : undefined}
          onAskAssistant={onAskAssistant}
          showSimulation={showSimulation}
          labelsFromData={labelsFromData}
          onRemoveGhostDiff={onRemoveGhostDiff}
          onConfirmProposal={onConfirmProposal}
          onRejectProposal={onRejectProposal}
        />
      )}

      {/* VIEW 2: Precision 16-Day Calendar Roadmap */}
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

      {/* VIEW 3: Real Apache ECharts 6 Analytics & Execution Review */}
      {subTab === 'review' && (
        <ReviewAnalyticsPanel goal={goal} tasks={tasks} logs={logs} dark={dark} analytics={analytics} />
      )}

      {/* VIEW 4: roadmap-ai canvas mounted on the goal's stages and tasks */}
      {subTab === 'learning' && (
        <LearningRoutePanel goal={goal} tasks={tasks} dark={dark} />
      )}

      <footer
        className="shrink-0 border-t border-[var(--gr-border)] bg-[var(--gr-surface)] px-4 py-2.5 sm:px-7"
      >
        <div className="mx-auto max-w-[920px] space-y-2">
          {copilotReply && (
            <div
              className="flex items-start justify-between gap-3 rounded-xl bg-[var(--m3-card)] px-4 py-2 text-[13px] leading-relaxed text-[var(--m3-on-surface)]"
              style={{ border: '1px solid var(--m3-hairline)' }}
            >
              <span>{copilotReply}</span>
              <button
                type="button"
                onClick={onDismissCopilotReply}
                aria-label="关闭助手提示"
                className="shrink-0 rounded-md p-1 text-[var(--m3-on-surface-muted)] transition-colors hover:bg-[var(--m3-surface-low)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div
            className="flex items-center gap-2 rounded-xl bg-[var(--m3-card)] py-1.5 pl-4 pr-1.5 transition-shadow focus-within:ring-2 focus-within:ring-[var(--m3-primary)]/25"
            style={{ border: '1px solid var(--m3-hairline-strong)' }}
          >
            <input
              type="text"
              value={prompt}
              disabled={sendingPrompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229) {
                  e.preventDefault();
                  submitPrompt();
                }
              }}
              placeholder="输入指令调整排期，例如：本周只剩 200 分钟…"
              className="w-full bg-transparent py-1 text-[13.5px] text-[var(--m3-on-surface)] placeholder:text-[var(--m3-on-surface-muted)] outline-none disabled:opacity-60"
            />
            <div className="hidden shrink-0 items-center gap-1 md:flex">
              {['顺延逾期', '压缩至 200 分钟'].map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={sendingPrompt}
                  onClick={() => submitPrompt(chip)}
                  className="whitespace-nowrap rounded-lg bg-[var(--m3-surface-low)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--m3-on-surface-variant)] transition-colors hover:bg-[var(--m3-surface-container)] hover:text-[var(--m3-on-surface)] disabled:opacity-50"
                >
                  {chip}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => submitPrompt()}
              disabled={!prompt.trim() || sendingPrompt}
              aria-label="发送给规划助手"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--gr-r-sm)] bg-[var(--gr-accent)] text-[var(--gr-on-accent)] transition-colors hover:bg-[var(--gr-accent-hover)] disabled:bg-[var(--gr-disabled-bg)] disabled:text-[var(--gr-disabled-fg)]"
              style={undefined}
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
