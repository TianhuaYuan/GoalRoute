import { Command } from 'cmdk';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  BookOpen,
  BookOpenCheck,
  Brain,
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  Clapperboard,
  Cpu,
  DatabaseZap,
  GitBranch,
  GitCompare,
  History,
  LayoutDashboard,
  LineChart,
  MessageCircle,
  Network,
  PanelRight,
  Plus,
  Radar,
  Search,
  Settings,
  Share2,
  ShieldAlert,
  Sliders,
  Sparkles,
  SunMoon,
  Target,
  Zap,
} from 'lucide-react';
import { useImeGuard } from '../../shared/hooks/useImeGuard';
import { GR_REDUCED_FADE, GR_SPRINGS } from '../../shared/motion/motionTokens';
import type { GoalSubTab } from '../goals/LivingRouteView';
import type { V2GoalSummary, V2TaskItem } from './demoData';
import type { AgentHubTab, GlassboxStudioView } from './slotRegistry';

export interface CommandPaletteProps {
  open: boolean;
  dark: boolean;
  goals: V2GoalSummary[];
  tasks: V2TaskItem[];
  selectedTask: V2TaskItem | null;
  hasPendingProposal: boolean;
  copilotOpen: boolean;
  directorOpen?: boolean;
  onClose: () => void;
  onSelectGoal: (goalId: string) => void;
  onSelectTask: (taskId: string) => void;
  onToggleTaskComplete?: (taskId: string) => void;
  onAskTaskCopilot?: (task: V2TaskItem) => void;
  onFrictionBreakTask?: (task: V2TaskItem) => void;
  onSwitchSubTab: (tab: GoalSubTab) => void;
  onNavigateSpace: (space: 'today' | 'route' | 'studio' | 'agent-hub' | 'settings') => void;
  onOpenStudioView: (view: GlassboxStudioView) => void;
  onOpenAgentHubTab: (tab: AgentHubTab) => void;
  onToggleCopilot: () => void;
  onToggleDirector?: () => void;
  onSeedDemoData?: () => void;
  onToggleTheme: () => void;
  onApplyProposal: () => void;
  onNewChat: () => void;
  /** 是否显示与规划助手对话相关的命令 */
  showChatActions?: boolean;
  /** 是否显示效能复盘命令 */
  showReview?: boolean;
}

const ITEM_CLASS =
  'relative mt-0.5 flex cursor-pointer items-center justify-between gap-3 rounded-[var(--gr-r-md)] px-3 py-2 text-[13px] text-[var(--gr-text)] transition-colors ' +
  'aria-selected:bg-[var(--gr-accent-soft)] aria-selected:text-[var(--gr-text)] ' +
  'before:absolute before:bottom-1.5 before:left-0 before:top-1.5 before:w-[2.5px] before:rounded-r-full before:bg-[var(--gr-cyan,var(--gr-accent))] before:opacity-0 aria-selected:before:opacity-100';

const GROUP_CLASS =
  'mt-2 first:mt-0 [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-[0.06em] [&_[cmdk-group-heading]]:text-[var(--gr-text-muted)]';

const KBD_CLASS = 'gr-kbd gr-v2-mono text-[10px]';

export function CommandPalette({
  open,
  dark,
  goals,
  tasks,
  selectedTask,
  hasPendingProposal,
  copilotOpen,
  directorOpen = false,
  onClose,
  onSelectGoal,
  onSelectTask,
  onToggleTaskComplete,
  onAskTaskCopilot,
  onFrictionBreakTask,
  onSwitchSubTab,
  onNavigateSpace,
  onOpenStudioView,
  onOpenAgentHubTab,
  onToggleCopilot,
  onToggleDirector,
  onSeedDemoData,
  onToggleTheme,
  onApplyProposal,
  onNewChat,
  showChatActions = true,
  showReview = true,
}: CommandPaletteProps) {
  const { isImeEvent, onCompositionStart, onCompositionEnd } = useImeGuard();
  const reduced = useReducedMotion();

  const run = (fn: () => void) => {
    fn();
    onClose();
  };

  const goalNameById = new Map(goals.map((g) => [g.id, g.title]));

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[12vh]"
          role="dialog"
          aria-modal="true"
          aria-label="全局命令中枢"
        >
          <motion.button
            type="button"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={GR_REDUCED_FADE}
            aria-label="关闭命令面板"
            onClick={onClose}
            className="fixed inset-0 bg-[var(--gr-overlay)] backdrop-blur-[2px]"
          />

          <motion.div
            initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -8 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: -6 }}
            transition={reduced ? GR_REDUCED_FADE : GR_SPRINGS.popover}
            className="relative z-10 w-full max-w-[580px]"
          >
            <Command
              label="全局命令面板"
              onKeyDownCapture={(e) => {
                if (isImeEvent(e) && (e.key === 'Enter' || e.key === 'Escape')) {
                  e.stopPropagation();
                }
              }}
              className="gr-glass-float overflow-hidden rounded-[var(--gr-r-2xl)] border border-[var(--gr-border-strong)] text-[var(--gr-text)]"
              style={{ boxShadow: 'var(--gr-specular-top), var(--gr-shadow-popover)' }}
            >
              {/* Search Header */}
              <div className="flex items-center gap-2.5 border-b border-[var(--gr-border)] px-4 py-3.5 transition-colors focus-within:border-[var(--gr-cyan-border,var(--gr-border-strong))]">
                <Search className="h-4 w-4 shrink-0 text-[var(--gr-cyan,var(--gr-accent))]" />
                <Command.Input
                  autoFocus
                  onCompositionStart={onCompositionStart}
                  onCompositionEnd={onCompositionEnd}
                  onKeyDown={(e) => {
                    if (isImeEvent(e) && (e.key === 'Enter' || e.key === 'Escape')) {
                      e.stopPropagation();
                    }
                  }}
                  placeholder="搜索目标、切换视图或执行快捷命令…"
                  className="w-full bg-transparent text-[14px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] outline-none focus-visible:outline-none"
                />
                <kbd className={KBD_CLASS}>ESC</kbd>
              </div>

              {/* 3-Tier Command List */}
              <Command.List className="gr-v2-scroll max-h-[380px] overflow-y-auto p-2 text-[13px]">
                <Command.Empty className="py-10 text-center text-[12.5px] text-[var(--gr-text-muted)]">
                  没有找到匹配的命令、空间或任务
                </Command.Empty>

                {/* Tier 1A: Active Task Context Actions */}
                {selectedTask && (
                  <Command.Group heading={`当前任务 · ${selectedTask.title}`} className={GROUP_CLASS}>
                    {onToggleTaskComplete && (
                      <Command.Item
                        value={`任务完成 切换状态 ${selectedTask.title}`}
                        onSelect={() => run(() => onToggleTaskComplete(selectedTask.id))}
                        className={ITEM_CLASS}
                      >
                        <span className="flex items-center gap-2.5">
                          <CheckCircle2 className="h-4 w-4 text-[var(--gr-success)]" />
                          <span>
                            {selectedTask.status === 'COMPLETED' ? '标记当前任务为未完成' : '一键完成当前任务'}
                          </span>
                        </span>
                        <span className="text-[11px] text-[var(--gr-text-muted)]">上下文动作</span>
                      </Command.Item>
                    )}
                    {showChatActions && onAskTaskCopilot && (
                      <Command.Item
                        value={`带此任务唤起 AI 副驾 ${selectedTask.title}`}
                        onSelect={() => run(() => onAskTaskCopilot(selectedTask))}
                        className={ITEM_CLASS}
                      >
                        <span className="flex items-center gap-2.5">
                          <Sparkles className="h-4 w-4 text-[var(--gr-ai,var(--gr-violet))]" />
                          <span>带此任务唤起右侧 AI 副驾</span>
                        </span>
                        <span className="inline-flex items-center gap-0.5">
                          <kbd className={KBD_CLASS}>⌘</kbd>
                          <kbd className={KBD_CLASS}>J</kbd>
                        </span>
                      </Command.Item>
                    )}
                    {onFrictionBreakTask && (
                      <Command.Item
                        value={`5 分钟微步粉碎 拆解 ${selectedTask.title}`}
                        onSelect={() => run(() => onFrictionBreakTask(selectedTask))}
                        className={ITEM_CLASS}
                      >
                        <span className="flex items-center gap-2.5">
                          <Zap className="h-4 w-4 text-[var(--gr-warning)]" />
                          <span>启动 5 分钟微步粉碎机</span>
                        </span>
                        <span className="text-[11px] text-[var(--gr-text-muted)]">防拖延</span>
                      </Command.Item>
                    )}
                  </Command.Group>
                )}

                {/* Tier 1B: Global Quick Actions */}
                <Command.Group heading="快捷命令" className={GROUP_CLASS}>
                  {hasPendingProposal && (
                    <Command.Item
                      value="应用当前路线调整建议 confirm proposal"
                      onSelect={() => run(onApplyProposal)}
                      className={ITEM_CLASS}
                    >
                      <span className="flex items-center gap-2.5">
                        <Sparkles className="h-4 w-4 text-[var(--gr-cyan,var(--gr-accent))]" />
                        <span>应用当前路线调整建议</span>
                      </span>
                      <span className="text-[11px] text-[var(--gr-accent-ink)]">待审方案</span>
                    </Command.Item>
                  )}
                  {showChatActions && (
                    <Command.Item
                      value="展开 收起 AI 副驾 分屏 copilot"
                      onSelect={() => run(onToggleCopilot)}
                      className={ITEM_CLASS}
                    >
                      <span className="flex items-center gap-2.5">
                        <PanelRight className="h-4 w-4 text-[var(--gr-ai,var(--gr-violet))]" />
                        <span>{copilotOpen ? '收起右侧 AI 副驾分屏' : '展开右侧 AI 副驾分屏'}</span>
                      </span>
                      <span className="inline-flex items-center gap-0.5">
                        <kbd className={KBD_CLASS}>⌘</kbd>
                        <kbd className={KBD_CLASS}>J</kbd>
                      </span>
                    </Command.Item>
                  )}
                  {showChatActions && (
                    <Command.Item
                      value="新建规划对话 new chat"
                      onSelect={() => run(onNewChat)}
                      className={ITEM_CLASS}
                    >
                      <span className="flex items-center gap-2.5">
                        <Plus className="h-4 w-4 text-[var(--gr-cyan,var(--gr-accent))]" />
                        <span>新建规划对话</span>
                      </span>
                      <span className="text-[11px] text-[var(--gr-text-muted)]">副驾</span>
                    </Command.Item>
                  )}
                  {onToggleDirector && (
                    <Command.Item
                      value="开启答辩导览模式 关闭答辩导览模式 答辩导览 导演条 director tour demo"
                      onSelect={() => run(onToggleDirector)}
                      className={ITEM_CLASS}
                    >
                      <span className="flex items-center gap-2.5">
                        <Clapperboard className="h-4 w-4 text-[var(--gr-cyan,var(--gr-accent))]" />
                        <span>{directorOpen ? '关闭答辩导览模式' : '开启答辩导览模式'}</span>
                      </span>
                      <span className="text-[11px] text-[var(--gr-text-muted)]">
                        {directorOpen ? '运行中' : '6 步导览'}
                      </span>
                    </Command.Item>
                  )}
                  {onSeedDemoData && (
                    <Command.Item
                      value="载入 2.0 演示数据 重置演示数据 seed demo data"
                      onSelect={() => run(onSeedDemoData)}
                      className={ITEM_CLASS}
                    >
                      <span className="flex items-center gap-2.5">
                        <DatabaseZap className="h-4 w-4 text-[var(--gr-ai,var(--gr-violet))]" />
                        <span>载入 2.0 演示数据</span>
                      </span>
                      <span className="text-[11px] text-[var(--gr-text-muted)]">一键预置</span>
                    </Command.Item>
                  )}
                  <Command.Item
                    value="切换主题 曜石暗色 Alabaster 浅色 theme"
                    onSelect={() => run(onToggleTheme)}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <SunMoon className="h-4 w-4 text-[var(--gr-warning)]" />
                      <span>切换曜石暗色 / Alabaster 浅色主题</span>
                    </span>
                    <span className="text-[11px] text-[var(--gr-text-muted)]">
                      当前：{dark ? '暗色' : '浅色'}
                    </span>
                  </Command.Item>
                </Command.Group>

                {/* Tier 2: Spaces & 2.0 Studios Direct Jump */}
                <Command.Group heading="空间与 2.0 演播室直达" className={GROUP_CLASS}>
                  <Command.Item
                    value="今日驾驶舱 bento today"
                    onSelect={() => run(() => onNavigateSpace('today'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <LayoutDashboard className="h-4 w-4 text-[var(--gr-cyan,var(--gr-accent))]" />
                      <span>今日驾驶舱</span>
                    </span>
                    <span className="text-[11px] text-[var(--gr-text-muted)]">Bento</span>
                  </Command.Item>
                  <Command.Item
                    value="活态路线图 路线星图 graph"
                    onSelect={() => run(() => onSwitchSubTab('graph'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <GitBranch className="h-4 w-4 text-[var(--gr-cyan,var(--gr-accent))]" />
                      <span>活态路线图 · 路线星图</span>
                    </span>
                  </Command.Item>
                  <Command.Item
                    value="排期时间轴 timeline"
                    onSelect={() => run(() => onSwitchSubTab('timeline'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <CalendarDays className="h-4 w-4 text-[var(--gr-cyan,var(--gr-accent))]" />
                      <span>排期时间轴</span>
                    </span>
                  </Command.Item>
                  <Command.Item
                    value="跨目标全局日历 calendar"
                    onSelect={() => run(() => onSwitchSubTab('calendar'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <CalendarRange className="h-4 w-4 text-[var(--gr-cyan,var(--gr-accent))]" />
                      <span>跨目标全局日历</span>
                    </span>
                    <span className="text-[11px] text-[var(--gr-text-muted)]">FullCalendar</span>
                  </Command.Item>
                  {showReview && (
                    <Command.Item
                      value="效能复盘 review analytics"
                      onSelect={() => run(() => onSwitchSubTab('review'))}
                      className={ITEM_CLASS}
                    >
                      <span className="flex items-center gap-2.5">
                        <LineChart className="h-4 w-4 text-[var(--gr-cyan,var(--gr-accent))]" />
                        <span>效能复盘</span>
                      </span>
                    </Command.Item>
                  )}
                  <Command.Item
                    value="学习路线 learning"
                    onSelect={() => run(() => onSwitchSubTab('learning'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <BookOpen className="h-4 w-4 text-[var(--gr-cyan,var(--gr-accent))]" />
                      <span>学习路线</span>
                    </span>
                  </Command.Item>
                  <Command.Item
                    value="白盒演播室 目标组合 glassbox studio"
                    onSelect={() => run(() => onNavigateSpace('studio'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Cpu className="h-4 w-4 text-[var(--gr-cyan,var(--gr-accent))]" />
                      <span>白盒演播室</span>
                    </span>
                    <span className="text-[11px] text-[var(--gr-text-muted)]">F2 演播室</span>
                  </Command.Item>
                  <Command.Item
                    value="帕累托沙盘 pareto sandbox cp-sat"
                    onSelect={() => run(() => onOpenStudioView('sandbox'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Sliders className="h-4 w-4 text-[var(--gr-cyan,var(--gr-accent))]" />
                      <span>帕累托沙盘</span>
                    </span>
                  </Command.Item>
                  <Command.Item
                    value="MUS 冲突 X-Ray unsat core"
                    onSelect={() => run(() => onOpenStudioView('mus'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <ShieldAlert className="h-4 w-4 text-[var(--gr-warning)]" />
                      <span>MUS 冲突 X-Ray</span>
                    </span>
                  </Command.Item>
                  <Command.Item
                    value="认知拓扑 topology critic"
                    onSelect={() => run(() => onOpenStudioView('topology'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Network className="h-4 w-4 text-[var(--gr-ai,var(--gr-violet))]" />
                      <span>认知拓扑</span>
                    </span>
                  </Command.Item>
                  <Command.Item
                    value="计划时光机 timeline replay rollback"
                    onSelect={() => run(() => onOpenStudioView('timeline'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <History className="h-4 w-4 text-[var(--gr-success)]" />
                      <span>计划时光机</span>
                    </span>
                  </Command.Item>
                  <Command.Item
                    value="Diff 审查库 rebase confirm"
                    onSelect={() => run(() => onOpenStudioView('diff'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <GitCompare className="h-4 w-4 text-[var(--gr-cyan,var(--gr-accent))]" />
                      <span>Diff 审查库</span>
                    </span>
                  </Command.Item>
                  <Command.Item
                    value="认知孪生 cognitive twin agent hub"
                    onSelect={() => run(() => onOpenAgentHubTab('cognitive'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Brain className="h-4 w-4 text-[var(--gr-ai,var(--gr-violet))]" />
                      <span>认知孪生</span>
                    </span>
                    <span className="text-[11px] text-[var(--gr-text-muted)]">Agent Hub</span>
                  </Command.Item>
                  <Command.Item
                    value="情景记忆图谱 memory graph"
                    onSelect={() => run(() => onOpenAgentHubTab('memory'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Share2 className="h-4 w-4 text-[var(--gr-ai,var(--gr-violet))]" />
                      <span>情景记忆图谱</span>
                    </span>
                  </Command.Item>
                  <Command.Item
                    value="微信模拟器 wechat ilink"
                    onSelect={() => run(() => onOpenAgentHubTab('wechat'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <MessageCircle className="h-4 w-4 text-[var(--gr-success)]" />
                      <span>微信模拟器</span>
                    </span>
                  </Command.Item>
                  <Command.Item
                    value="遥测雷达 telemetry grtp"
                    onSelect={() => run(() => onOpenAgentHubTab('telemetry'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Radar className="h-4 w-4 text-[var(--gr-warning)]" />
                      <span>遥测雷达</span>
                    </span>
                  </Command.Item>
                  <Command.Item
                    value="SM-2 每日复习 spaced repetition"
                    onSelect={() => run(() => onOpenAgentHubTab('sm2'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <BookOpenCheck className="h-4 w-4 text-[var(--gr-ai,var(--gr-violet))]" />
                      <span>SM-2 每日复习</span>
                    </span>
                  </Command.Item>
                  <Command.Item
                    value="设置 settings"
                    onSelect={() => run(() => onNavigateSpace('settings'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Settings className="h-4 w-4 text-[var(--gr-text-secondary)]" />
                      <span>设置</span>
                    </span>
                  </Command.Item>
                </Command.Group>

                {/* Tier 3: Fuzzy Search Goals & Tasks */}
                <Command.Group heading="切换目标" className={GROUP_CLASS}>
                  {goals.map((g) => (
                    <Command.Item
                      key={g.id}
                      value={`目标 ${g.title} ${g.category}`}
                      onSelect={() => run(() => onSelectGoal(g.id))}
                      className={ITEM_CLASS}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Target className="h-4 w-4 shrink-0 text-[var(--gr-cyan,var(--gr-accent))]" />
                        <span className="truncate">{g.title}</span>
                      </span>
                      <span className="gr-v2-nums shrink-0 text-[11px] text-[var(--gr-text-muted)]">
                        {g.completedTasks}/{g.totalTasks} · {g.category}
                      </span>
                    </Command.Item>
                  ))}
                </Command.Group>

                {tasks.length > 0 && (
                  <Command.Group heading="直达任务抽屉" className={GROUP_CLASS}>
                    {tasks.slice(0, 12).map((task) => (
                      <Command.Item
                        key={task.id}
                        value={`任务 ${task.title} ${task.stageTitle} ${goalNameById.get(task.goalId) ?? ''}`}
                        onSelect={() => run(() => onSelectTask(task.id))}
                        className={ITEM_CLASS}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{
                              backgroundColor:
                                task.status === 'COMPLETED'
                                  ? 'var(--gr-success)'
                                  : task.status === 'BLOCKED'
                                    ? 'var(--gr-danger)'
                                    : task.status === 'IN_PROGRESS'
                                      ? 'var(--gr-cyan, var(--gr-accent))'
                                      : 'var(--gr-text-muted)',
                            }}
                          />
                          <span className="truncate">{task.title}</span>
                        </span>
                        <span className="gr-v2-nums shrink-0 text-[11px] text-[var(--gr-text-muted)]">
                          {task.plannedMinutes}m
                        </span>
                      </Command.Item>
                    ))}
                  </Command.Group>
                )}
              </Command.List>

              {/* Action Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--gr-border)] bg-[var(--gr-surface-subtle)]/55 px-4 py-2 text-[11px] text-[var(--gr-text-muted)]">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1">
                    <kbd className={KBD_CLASS}>↑</kbd>
                    <kbd className={KBD_CLASS}>↓</kbd>
                    <span>选择</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <kbd className={KBD_CLASS}>⏎</kbd>
                    <span>执行</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <kbd className={KBD_CLASS}>Esc</kbd>
                    <span>关闭</span>
                  </span>
                </div>
                <span className="inline-flex items-center gap-1">
                  <kbd className={KBD_CLASS}>⌘</kbd>
                  <kbd className={KBD_CLASS}>J</kbd>
                  <span>AI 副驾</span>
                </span>
              </div>
            </Command>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
