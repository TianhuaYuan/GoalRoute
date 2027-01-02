import { useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowUp,
  BookOpen,
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  Cpu,
  GitBranch,
  LineChart,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import { useImeGuard } from '../../shared/hooks/useImeGuard';
import { GR_SPRINGS } from '../../shared/motion/motionTokens';
import { GlobalCalendarView } from '../calendar/GlobalCalendarView';
import type { V2ExecutionLogItem, V2GoalSummary, V2ProposalItem, V2TaskItem } from '../workspace/demoData';
import type { GlassboxStudioView } from '../workspace/slotRegistry';
import type { V2Analytics } from '../workspace/workspaceStore';
import { GoalRouteFlowCanvas } from './GoalRouteFlowCanvas';
import { LearningRoutePanel } from './LearningRoutePanel';
import { ReviewAnalyticsPanel } from './ReviewAnalyticsPanel';
import { RoadmapTimelineCanvas } from './RoadmapTimelineCanvas';

export type GoalSubTab = 'graph' | 'timeline' | 'calendar' | 'review' | 'learning';

interface LivingRouteViewProps {
  goal: V2GoalSummary;
  /** 跨目标全局日历使用的全部目标列表，缺省回退至当前目标 */
  allGoals?: V2GoalSummary[];
  /** 跨目标全局日历使用的全部任务列表，缺省回退至当前目标任务 */
  allTasks?: V2TaskItem[];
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
  onOpenCommandPalette?: () => void;
  onOpenStudio?: (view: GlassboxStudioView) => void;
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
  { id: 'calendar', label: '全局日历', icon: CalendarRange },
  { id: 'review', label: '效能复盘', icon: LineChart },
  { id: 'learning', label: '学习路线', icon: BookOpen },
];

export function LivingRouteView({
  goal,
  allGoals,
  allTasks,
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
  onOpenStudio,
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
  const { isImeEvent, onCompositionStart, onCompositionEnd } = useImeGuard();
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
    <div className="flex h-full min-h-0 flex-col bg-transparent text-[var(--gr-text)]">
      <header className="flex shrink-0 flex-col gap-3 border-b border-[var(--gr-border)] bg-[var(--gr-surface)]/80 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-7">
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
          <h1 className="text-[19px] font-semibold leading-snug tracking-[-0.025em] text-[var(--gr-text)] sm:text-[21px]">
            {goal.title}
          </h1>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {/* Motion Shared-Element Spring Pill Switcher */}
          <div
            role="tablist"
            aria-label="路线与日历子视图"
            className="inline-flex flex-wrap rounded-[var(--gr-r-md)] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] p-1"
          >
            {SUB_TABS.filter((tab) => tab.id !== 'review' || showReview).map((tab) => {
              const Icon = tab.icon;
              const active = subTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onChangeSubTab(tab.id)}
                  className="relative inline-flex items-center gap-1 whitespace-nowrap rounded-[var(--gr-r-sm)] px-2.5 py-1 text-[12px] font-medium transition-colors sm:gap-1.5 sm:px-3 sm:py-1.5 sm:text-[12.5px]"
                  style={{
                    color: active ? 'var(--gr-text)' : 'var(--gr-text-secondary)',
                  }}
                >
                  {active && (
                    <motion.span
                      layoutId="gr-v2-subtab-pill"
                      transition={GR_SPRINGS.snappy}
                      className="absolute inset-0 rounded-[var(--gr-r-sm)] border border-[var(--gr-border-strong)] bg-[var(--gr-surface)] shadow-[var(--gr-shadow-card)]"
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
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-[var(--gr-r-md)] border border-[var(--gr-border)] bg-[var(--gr-surface)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--gr-text)] transition-colors hover:border-[var(--gr-border-strong)] hover:bg-[var(--gr-surface-subtle)]"
            >
              <Plus className="h-3.5 w-3.5 text-[var(--gr-cyan,var(--gr-accent))]" />
              添加任务
            </button>
          )}

          {onOpenStudio && (
            <button
              type="button"
              onClick={() => onOpenStudio('sandbox')}
              className="hidden items-center gap-1.5 whitespace-nowrap rounded-[var(--gr-r-md)] border border-[var(--gr-border)] bg-[var(--gr-surface)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)] xl:inline-flex"
            >
              <Cpu className="h-3.5 w-3.5 text-[var(--gr-cyan,var(--gr-accent))]" />
              <span>沙盘</span>
            </button>
          )}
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
                className="inline-flex items-center gap-1 rounded-[var(--gr-r-sm)] border border-[var(--gr-border)] bg-[var(--gr-surface)] px-2.5 py-1 text-[12px] font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--gr-surface-subtle)]"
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

      {/* VIEW 2: Precision Dynamic Rolling Calendar Roadmap */}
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

      {/* VIEW 3: Cross-Goal Global Calendar (FullCalendar 7) */}
      {subTab === 'calendar' && (
        <div className="min-h-0 flex-1 overflow-hidden">
          <GlobalCalendarView
            goals={allGoals && allGoals.length > 0 ? allGoals : [goal]}
            tasks={allTasks ?? tasks}
            selectedTaskId={selectedTaskId}
            dark={dark}
            onSelectTask={onSelectTask}
          />
        </div>
      )}

      {/* VIEW 4: Real Apache ECharts 6 Analytics & Execution Review */}
      {subTab === 'review' && (
        <ReviewAnalyticsPanel goal={goal} tasks={tasks} logs={logs} dark={dark} analytics={analytics} />
      )}

      {/* VIEW 5: Learning Route Canvas */}
      {subTab === 'learning' && (
        <LearningRoutePanel goal={goal} tasks={tasks} dark={dark} />
      )}

      <footer className="gr-route-footer shrink-0 border-t border-[var(--gr-border)] bg-[var(--gr-surface)]/85 px-4 py-2.5 sm:px-7">
        <div className="mx-auto max-w-[920px] space-y-2">
          {copilotReply && (
            <div className="flex items-start justify-between gap-3 rounded-[var(--gr-r-md)] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-4 py-2 text-[13px] leading-relaxed text-[var(--gr-text)]">
              <span>{copilotReply}</span>
              <button
                type="button"
                onClick={onDismissCopilotReply}
                aria-label="关闭助手提示"
                className="shrink-0 rounded-md p-1 text-[var(--gr-text-muted)] transition-colors hover:bg-[var(--gr-surface-hover)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div className="flex items-center gap-2 rounded-[var(--gr-r-md)] border border-[var(--gr-border-strong)] bg-[var(--gr-surface)] py-1.5 pl-4 pr-1.5 transition-shadow focus-within:ring-2 focus-within:ring-[var(--gr-accent)]/25">
            <input
              type="text"
              value={prompt}
              disabled={sendingPrompt}
              onChange={(e) => setPrompt(e.target.value)}
              onCompositionStart={onCompositionStart}
              onCompositionEnd={onCompositionEnd}
              onKeyDown={(e) => {
                if (isImeEvent(e)) return;
                if (e.key === 'Enter') {
                  e.preventDefault();
                  submitPrompt();
                }
              }}
              placeholder="输入指令调整排期，例如：本周只剩 200 分钟…"
              className="w-full bg-transparent py-1 text-[13.5px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] outline-none focus-visible:outline-none disabled:opacity-60"
            />
            <div className="hidden shrink-0 items-center gap-1 md:flex">
              {['顺延逾期', '压缩至 200 分钟'].map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={sendingPrompt}
                  onClick={() => submitPrompt(chip)}
                  className="whitespace-nowrap rounded-[var(--gr-r-sm)] bg-[var(--gr-surface-subtle)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] disabled:opacity-50"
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
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
