import { useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowUp,
  BookOpen,
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  GitBranch,
  LineChart,
  Plus,
  RotateCcw,
  Sliders,
  X,
} from 'lucide-react';
import type { CurrentWeekSummary } from '../../shared/events/dataBus';
import { useImeGuard } from '../../shared/hooks/useImeGuard';
import { GR_SPRINGS } from '../../shared/motion/motionTokens';
import { GlobalCalendarView } from '../calendar/GlobalCalendarView';
import type {
  V2ExecutionLogItem,
  V2GoalSummary,
  V2ProposalItem,
  V2TaskItem,
} from '../workspace/demoData';
import type { GlassboxStudioView } from '../workspace/slotRegistry';
import type { V2Analytics } from '../workspace/workspaceStore';
import { GoalRouteFlowCanvas } from './GoalRouteFlowCanvas';
import { LearningRoutePanel } from './LearningRoutePanel';
import { ReviewAnalyticsPanel } from './ReviewAnalyticsPanel';
import { RoadmapTimelineCanvas } from './RoadmapTimelineCanvas';

export type GoalSubTab = 'graph' | 'timeline' | 'calendar' | 'review' | 'learning';

interface LivingRouteViewProps {
  goal: V2GoalSummary;
  /** 跨目标全局日程使用的全部目标列表，缺省回退至当前目标 */
  allGoals?: V2GoalSummary[];
  /** 跨目标全局日程使用的全部任务列表，缺省回退至当前目标任务 */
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
  /** 当右侧 AI 副驾展开时自动隐藏底部冗余指令输入框 */
  copilotOpen?: boolean;
  copilotReply: string | null;
  onDismissCopilotReply: () => void;
  onOpenStudio?: (view: GlassboxStudioView) => void;
  onSelectTask: (taskId: string) => void;
  onToggleComplete: (taskId: string) => void;
  onShiftTaskDate: (taskId: string, deltaDays: number) => void;
  onAddTask: (title: string, dueDate: string, plannedMinutes: number) => void;
  onAskAssistant: () => void;
  /** 当前数据源是否支持直接添加任务；不支持时隐藏入口 */
  canAddTask: boolean;
  /** 是否显示推演动画 */
  showSimulation?: boolean;
  /** 阶段分组名与是否准点是否取自真实数据 */
  labelsFromData?: boolean;
  /** 是否提供效能复盘页签 */
  showReview?: boolean;
  /** 效能复盘的真实数据序列；缺省时使用演示序列 */
  analytics?: V2Analytics | null;
  /** 全站统一本周负荷摘要（由 dataBus / WorkspaceShell 注入） */
  currentWeekSummary?: CurrentWeekSummary | null;
  onRemoveGhostDiff: (diffId: string) => void;
  onConfirmProposal: () => void;
  onUndoProposal: () => void;
  onRejectProposal: () => void;
  onSendRoutePrompt: (prompt: string) => void;
}

const PRIMARY_TABS: Array<{ id: GoalSubTab; label: string; icon: typeof GitBranch }> = [
  { id: 'graph', label: '路线星图', icon: GitBranch },
  { id: 'calendar', label: '全局日程', icon: CalendarRange },
  { id: 'timeline', label: '排期时间轴', icon: CalendarDays },
];

const SECONDARY_TABS: Array<{ id: GoalSubTab; label: string; icon: typeof GitBranch }> = [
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
  copilotOpen = false,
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
  currentWeekSummary,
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
  const visibleSecondaryTabs = SECONDARY_TABS.filter((tab) => tab.id !== 'review' || showReview);

  /**
   * 修复 P1-15：在路线星图(graph)、效能复盘(review)、学习路线(learning) 以及副驾展开(copilotOpen)时，
   * 自动隐藏底部指令输入框，彻底消除图表与画布遮挡。
   */
  const showBottomPrompt =
    !copilotOpen && subTab !== 'graph' && subTab !== 'review' && subTab !== 'learning';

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

  const renderTabButton = (tab: { id: GoalSubTab; label: string; icon: typeof GitBranch }) => {
    const Icon = tab.icon;
    const active = subTab === tab.id;
    return (
      <button
        key={tab.id}
        type="button"
        role="tab"
        aria-selected={active}
        onClick={() => onChangeSubTab(tab.id)}
        className="relative inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-[6px] px-3 text-[13px] font-medium transition-colors"
        style={{
          color: active ? 'var(--gr-text)' : 'var(--gr-text-secondary)',
        }}
      >
        {active && (
          <motion.span
            layoutId="gr-v2-subtab-pill"
            transition={GR_SPRINGS.snappy}
            className="absolute inset-0 rounded-[6px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)]"
          />
        )}
        <Icon className="relative z-10 h-3.5 w-3.5" strokeWidth={1.5} />
        <span className="relative z-10">{tab.label}</span>
      </button>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-transparent text-[var(--gr-text)]">
      <header
        className={`flex shrink-0 flex-col gap-3 border-b border-[var(--gr-border)] bg-[var(--bg-surface)] px-5 py-3.5 sm:px-6 ${
          copilotOpen ? 'items-start' : 'xl:flex-row xl:items-center xl:justify-between'
        }`}
      >
        <div className="min-w-0 max-w-full space-y-1">
          <div className="gr-v2-nums flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-[var(--gr-text-muted)]">
            <span className="shrink-0 whitespace-nowrap rounded-[6px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-2 py-0.5 font-medium text-[var(--gr-text-secondary)]">
              {goal.category}
            </span>
            <span className="whitespace-nowrap">截止 {goal.dueDate.replace(/-/g, '/')}</span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">
              已完成 {completedCount} / {tasks.length} 项
            </span>
          </div>
          <h1 className="truncate text-[20px] font-[650] leading-snug tracking-[-0.02em] text-[var(--gr-text)]">
            {goal.title}
          </h1>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {/* Primary / Secondary Layered Tab Bar */}
          <div
            role="tablist"
            aria-label="路线与日程子视图"
            className="inline-flex flex-wrap items-center gap-1 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-0.5"
          >
            <div className="inline-flex items-center gap-0.5">
              {PRIMARY_TABS.map(renderTabButton)}
            </div>
            {visibleSecondaryTabs.length > 0 && (
              <>
                <span
                  aria-hidden="true"
                  className="mx-1 hidden h-4 w-px bg-[var(--gr-border-strong)] sm:inline-block"
                />
                <div className="inline-flex items-center gap-0.5">
                  {visibleSecondaryTabs.map(renderTabButton)}
                </div>
              </>
            )}
          </div>

          {canAddTask && (
            <button
              type="button"
              onClick={startAddingTask}
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-3 text-[13px] font-medium text-[var(--gr-text)] transition-colors hover:border-[var(--gr-border-strong)] hover:bg-[var(--gr-surface-hover)]"
            >
              <Plus className="h-4 w-4 text-[var(--gr-text-secondary)]" strokeWidth={1.5} />
              添加任务
            </button>
          )}

          {onOpenStudio && (
            <button
              type="button"
              onClick={() => onOpenStudio('sandbox')}
              className="hidden h-9 items-center gap-1.5 whitespace-nowrap rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-3 text-[13px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)] xl:inline-flex"
            >
              <Sliders className="h-4 w-4" strokeWidth={1.5} />
              <span>推演与变更</span>
            </button>
          )}
        </div>
      </header>

      {/* Apply / Reject Status Strip with 1-Click Undo */}
      {proposal.status === 'APPLIED' && proposal.goalId === goal.id && !bannerDismissed && (
        <div
          role="status"
          className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--gr-success-border)] bg-[var(--gr-success-soft)] px-5 py-2.5 text-[13px] text-[var(--gr-success)] sm:px-6"
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.5} />
            已应用排期调整，已完成任务保持不变
          </span>
          <div className="flex items-center gap-2">
            {canUndoApply && (
              <button
                type="button"
                onClick={onUndoProposal}
                className="inline-flex items-center gap-1 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-3 py-1 text-[13px] font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--gr-surface-hover)]"
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
                撤销
              </button>
            )}
            <button
              type="button"
              onClick={() => setBannerDismissed(true)}
              aria-label="关闭应用提示"
              className="rounded-[6px] p-1 transition-colors hover:bg-black/10"
            >
              <X className="h-4 w-4" strokeWidth={1.5} />
            </button>
          </div>
        </div>
      )}

      {/* VIEW 1: Interactive Route Graph */}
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

      {/* VIEW 2: Rolling Timeline Roadmap */}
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

      {/* VIEW 3: Cross-Goal Global Schedule */}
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

      {/* VIEW 4: Execution Review Analytics */}
      {subTab === 'review' && (
        <ReviewAnalyticsPanel
          goal={goal}
          tasks={tasks}
          logs={logs}
          dark={dark}
          analytics={analytics}
          currentWeekSummary={currentWeekSummary}
        />
      )}

      {/* VIEW 5: Learning Route Canvas */}
      {subTab === 'learning' && <LearningRoutePanel goal={goal} tasks={tasks} dark={dark} />}

      {/* Bottom Route Prompt Bar — hidden on graph/review/learning & when copilot is open */}
      {showBottomPrompt && (
        <footer className="gr-route-footer shrink-0 border-t border-[var(--gr-border)] bg-[var(--bg-surface)] px-4 py-3 sm:px-6">
          <div className="mx-auto max-w-[900px] space-y-2">
            {copilotReply && (
              <div className="flex items-start justify-between gap-3 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-[13.5px] leading-[1.6] text-[var(--gr-text)]">
                <span>{copilotReply}</span>
                <button
                  type="button"
                  onClick={onDismissCopilotReply}
                  aria-label="关闭助手提示"
                  className="shrink-0 rounded-[6px] p-1 text-[var(--gr-text-muted)] transition-colors hover:bg-[var(--gr-surface-hover)]"
                >
                  <X className="h-4 w-4" strokeWidth={1.5} />
                </button>
              </div>
            )}

            <div className="flex items-center gap-2 rounded-[var(--gr-r-control)] border border-[var(--gr-border-strong)] bg-[var(--bg-canvas)] py-1.5 pl-4 pr-1.5 transition-colors focus-within:border-[var(--gr-accent-border)]">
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
                className="w-full bg-transparent py-1 text-[14px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] outline-none focus-visible:outline-none disabled:opacity-60"
              />
              <div className="hidden shrink-0 items-center gap-1.5 md:flex">
                {['顺延逾期', '压缩至 200 分钟'].map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    disabled={sendingPrompt}
                    onClick={() => submitPrompt(chip)}
                    className="whitespace-nowrap rounded-[6px] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-2.5 py-1 text-[13px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)] disabled:opacity-50"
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
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--gr-r-control)] bg-[var(--gr-cta-bg)] text-[var(--gr-cta-fg)] transition-colors hover:bg-[var(--gr-cta-bg-hover)] disabled:bg-[var(--gr-disabled-bg)] disabled:text-[var(--gr-disabled-fg)]"
              >
                <ArrowUp className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}
