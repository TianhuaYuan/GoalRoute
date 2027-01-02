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
  Compass,
  DatabaseZap,
  Eye,
  GitBranch,
  GitCompare,
  History,
  Inbox,
  LineChart,
  MessageCircle,
  MoonStar,
  Network,
  PanelRight,
  Plug,
  Plus,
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
  xrayEnabled?: boolean;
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
  onToggleXRay?: () => void;
  onOpenDreamReview?: () => void;
  onOpenConnectAi?: () => void;
  onSeedDemoData?: () => void;
  onToggleTheme: () => void;
  onApplyProposal: () => void;
  onNewChat: () => void;
  /** 是否显示与规划助手对话相关的命令 */
  showChatActions?: boolean;
  /** 是否显示复盘命令 */
  showReview?: boolean;
}

const ITEM_CLASS =
  'relative mt-0.5 flex cursor-pointer items-center justify-between gap-3 rounded-[var(--gr-r-control,8px)] px-3 py-2 text-[13px] text-[var(--gr-text)] transition-colors ' +
  'aria-selected:bg-[var(--gr-surface-subtle)] aria-selected:text-[var(--gr-text)] ' +
  'before:absolute before:bottom-1.5 before:left-0 before:top-1.5 before:w-[2px] before:rounded-r-full before:bg-[var(--gr-text)] before:opacity-0 aria-selected:before:opacity-100';

const GROUP_CLASS =
  'mt-2 first:mt-0 [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-[var(--gr-text-muted)]';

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
  xrayEnabled = false,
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
  onToggleXRay,
  onOpenDreamReview,
  onOpenConnectAi,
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
              className="gr-glass-float overflow-hidden rounded-[var(--gr-r-dialog,16px)] border border-[var(--gr-border-strong)] text-[var(--gr-text)]"
              style={{ boxShadow: 'var(--gr-shadow-popover)' }}
            >
              {/* Search Header */}
              <div className="flex items-center gap-2.5 border-b border-[var(--gr-border)] px-4 py-3">
                <Search className="h-4 w-4 shrink-0 text-[var(--gr-text-muted)]" />
                <Command.Input
                  autoFocus
                  onCompositionStart={onCompositionStart}
                  onCompositionEnd={onCompositionEnd}
                  onKeyDown={(e) => {
                    if (isImeEvent(e) && (e.key === 'Enter' || e.key === 'Escape')) {
                      e.stopPropagation();
                    }
                  }}
                  placeholder="搜索目标、直达空间，或输入口令：透视 / 复盘 / 微信 / 连 AI / 答辩导览…"
                  className="w-full bg-transparent text-[13.5px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] outline-none focus-visible:outline-none"
                />
                <kbd className={KBD_CLASS}>Esc</kbd>
              </div>

              {/* Command List */}
              <Command.List className="gr-v2-scroll max-h-[390px] overflow-y-auto p-2 text-[13px]">
                <Command.Empty className="py-10 text-center text-[12.5px] text-[var(--gr-text-muted)]">
                  没有找到匹配的命令、空间或任务
                </Command.Empty>

                {/* Tier 1A: Active Task Context Actions */}
                {selectedTask && (
                  <Command.Group heading={`当前任务 · ${selectedTask.title}`} className={GROUP_CLASS}>
                    {onToggleTaskComplete && (
                      <Command.Item
                        value={`完成任务 切换状态 ${selectedTask.title}`}
                        keywords={['完成', '任务', selectedTask.title]}
                        onSelect={() => run(() => onToggleTaskComplete(selectedTask.id))}
                        className={ITEM_CLASS}
                      >
                        <span className="flex items-center gap-2.5">
                          <CheckCircle2 className="h-4 w-4 text-[var(--gr-success)]" />
                          <span>
                            {selectedTask.status === 'COMPLETED' ? '标记当前任务为未完成' : '一键完成当前任务'}
                          </span>
                        </span>
                        <span className="text-[11px] text-[var(--gr-text-muted)]">当前任务</span>
                      </Command.Item>
                    )}
                    {showChatActions && onAskTaskCopilot && (
                      <Command.Item
                        value={`带此任务问副驾 ${selectedTask.title}`}
                        keywords={['副驾', '助手', selectedTask.title]}
                        onSelect={() => run(() => onAskTaskCopilot(selectedTask))}
                        className={ITEM_CLASS}
                      >
                        <span className="flex items-center gap-2.5">
                          <Sparkles className="h-4 w-4 text-[var(--gr-text-secondary)]" />
                          <span>带此任务打开右侧规划副驾</span>
                        </span>
                        <span className="inline-flex items-center gap-0.5">
                          <kbd className={KBD_CLASS}>⌘</kbd>
                          <kbd className={KBD_CLASS}>J</kbd>
                        </span>
                      </Command.Item>
                    )}
                    {onFrictionBreakTask && (
                      <Command.Item
                        value={`5 分钟起步拆解 克服拖延 ${selectedTask.title}`}
                        keywords={['5分钟', '微步', '拆解', '拖延']}
                        onSelect={() => run(() => onFrictionBreakTask(selectedTask))}
                        className={ITEM_CLASS}
                      >
                        <span className="flex items-center gap-2.5">
                          <Zap className="h-4 w-4 text-[var(--gr-warning)]" />
                          <span>拆成 5 分钟起步步骤</span>
                        </span>
                        <span className="text-[11px] text-[var(--gr-text-muted)]">防拖延</span>
                      </Command.Item>
                    )}
                  </Command.Group>
                )}

                {/* Tier 1B: 5 Chinese Direct Easter-Egg Commands + Quick Actions */}
                <Command.Group heading="快捷口令与操作" className={GROUP_CLASS}>
                  <Command.Item
                    value="透视 引擎盖 透明引擎盖 透视模式 xray"
                    keywords={['透视', '引擎盖', '透明引擎盖', '透视模式', 'xray']}
                    onSelect={() => run(() => onToggleXRay?.())}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Eye className="h-4 w-4 text-[var(--gr-text-secondary)]" />
                      <span>{xrayEnabled ? '关闭透明引擎盖透视模式' : '开启透明引擎盖透视模式'}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] text-[var(--gr-text-muted)]">
                      {xrayEnabled && <span>已开启</span>}
                      <kbd className={KBD_CLASS}>⇧</kbd>
                      <kbd className={KBD_CLASS}>X</kbd>
                    </span>
                  </Command.Item>

                  <Command.Item
                    value="复盘 夜间整理 夜间复盘 方法卡 我的方法卡 个人副脑"
                    keywords={['复盘', '夜间整理', '夜间复盘', '方法卡', '我的方法卡']}
                    onSelect={() =>
                      run(() =>
                        onOpenDreamReview ? onOpenDreamReview() : onOpenAgentHubTab('cognitive'),
                      )
                    }
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <MoonStar className="h-4 w-4 text-[var(--gr-text-secondary)]" />
                      <span>夜间复盘整理 · 我的方法卡</span>
                    </span>
                    <span className="text-[11px] text-[var(--gr-text-muted)]">个人副脑</span>
                  </Command.Item>

                  <Command.Item
                    value="微信 微信助手 个人副脑 消息提醒"
                    keywords={['微信', '微信助手', '微信推送', '个人副脑']}
                    onSelect={() => run(() => onOpenAgentHubTab('wechat'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <MessageCircle className="h-4 w-4 text-[var(--gr-success)]" />
                      <span>微信助手</span>
                    </span>
                    <span className="text-[11px] text-[var(--gr-text-muted)]">个人副脑</span>
                  </Command.Item>

                  <Command.Item
                    value="连 AI 连AI 连接其他 AI 连接AI MCP 外部工具"
                    keywords={['连 AI', '连AI', '连接其他 AI', '连接AI', 'MCP']}
                    onSelect={() =>
                      run(() =>
                        onOpenConnectAi ? onOpenConnectAi() : onOpenAgentHubTab('telemetry'),
                      )
                    }
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Plug className="h-4 w-4 text-[var(--gr-text-secondary)]" />
                      <span>连接其他 AI</span>
                    </span>
                    <span className="text-[11px] text-[var(--gr-text-muted)]">外部接入</span>
                  </Command.Item>

                  <Command.Item
                    value="答辩导览 导演条 开启答辩导览 关闭答辩导览"
                    keywords={['答辩导览', '导演条', '导览']}
                    onSelect={() => run(() => onToggleDirector?.())}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Clapperboard className="h-4 w-4 text-[var(--gr-text-secondary)]" />
                      <span>{directorOpen ? '关闭答辩导览' : '开启答辩导览'}</span>
                    </span>
                    <span className="text-[11px] text-[var(--gr-text-muted)]">
                      {directorOpen ? '进行中' : '分步导览'}
                    </span>
                  </Command.Item>

                  {hasPendingProposal && (
                    <Command.Item
                      value="应用当前路线调整建议 确认排期调整"
                      keywords={['应用', '排期调整', '方案']}
                      onSelect={() => run(onApplyProposal)}
                      className={ITEM_CLASS}
                    >
                      <span className="flex items-center gap-2.5">
                        <Sparkles className="h-4 w-4 text-[var(--gr-warning)]" />
                        <span>应用当前排期调整建议</span>
                      </span>
                      <span className="text-[11px] text-[var(--gr-warning)]">待审方案</span>
                    </Command.Item>
                  )}

                  {showChatActions && (
                    <Command.Item
                      value="展开 收起 规划副驾 AI 副驾 分屏"
                      keywords={['副驾', '助手', '分屏']}
                      onSelect={() => run(onToggleCopilot)}
                      className={ITEM_CLASS}
                    >
                      <span className="flex items-center gap-2.5">
                        <PanelRight className="h-4 w-4 text-[var(--gr-text-secondary)]" />
                        <span>{copilotOpen ? '收起右侧规划副驾' : '展开右侧规划副驾'}</span>
                      </span>
                      <span className="inline-flex items-center gap-0.5">
                        <kbd className={KBD_CLASS}>⌘</kbd>
                        <kbd className={KBD_CLASS}>J</kbd>
                      </span>
                    </Command.Item>
                  )}

                  {showChatActions && (
                    <Command.Item
                      value="新建规划对话 新对话"
                      keywords={['新建对话', '新对话', '副驾']}
                      onSelect={() => run(onNewChat)}
                      className={ITEM_CLASS}
                    >
                      <span className="flex items-center gap-2.5">
                        <Plus className="h-4 w-4 text-[var(--gr-text-secondary)]" />
                        <span>新建规划对话</span>
                      </span>
                      <span className="text-[11px] text-[var(--gr-text-muted)]">副驾</span>
                    </Command.Item>
                  )}

                  {onSeedDemoData && (
                    <Command.Item
                      value="载入演示数据 重置演示数据"
                      keywords={['演示数据', '重置']}
                      onSelect={() => run(onSeedDemoData)}
                      className={ITEM_CLASS}
                    >
                      <span className="flex items-center gap-2.5">
                        <DatabaseZap className="h-4 w-4 text-[var(--gr-text-secondary)]" />
                        <span>载入演示数据</span>
                      </span>
                      <span className="text-[11px] text-[var(--gr-text-muted)]">一键预置</span>
                    </Command.Item>
                  )}

                  <Command.Item
                    value="切换主题 深色 浅色 外观"
                    keywords={['主题', '深色', '浅色', '暗色', '外观']}
                    onSelect={() => run(onToggleTheme)}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <SunMoon className="h-4 w-4 text-[var(--gr-warning)]" />
                      <span>切换深色 / 浅色外观</span>
                    </span>
                    <span className="text-[11px] text-[var(--gr-text-muted)]">
                      当前：{dark ? '深色' : '浅色'}
                    </span>
                  </Command.Item>
                </Command.Group>

                {/* Tier 2: Spaces & Views Direct Jump */}
                <Command.Group heading="空间与功能直达" className={GROUP_CLASS}>
                  <Command.Item
                    value="今日聚焦 首页 today"
                    keywords={['今日聚焦', '今日', '首页']}
                    onSelect={() => run(() => onNavigateSpace('today'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Compass className="h-4 w-4 text-[var(--gr-text-secondary)]" />
                      <span>今日聚焦</span>
                    </span>
                  </Command.Item>
                  <Command.Item
                    value="路线与日程 路线图 graph"
                    keywords={['路线与日程', '路线图', '星图']}
                    onSelect={() => run(() => onSwitchSubTab('graph'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <GitBranch className="h-4 w-4 text-[var(--gr-text-secondary)]" />
                      <span>路线与日程 · 路线图</span>
                    </span>
                  </Command.Item>
                  <Command.Item
                    value="排期时间轴 时间轴 timeline"
                    keywords={['时间轴', '排期']}
                    onSelect={() => run(() => onSwitchSubTab('timeline'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <CalendarDays className="h-4 w-4 text-[var(--gr-text-secondary)]" />
                      <span>排期时间轴</span>
                    </span>
                  </Command.Item>
                  <Command.Item
                    value="全局日程 日历 月视图 周视图 calendar"
                    keywords={['全局日程', '日历', '日程', '月视图', '周视图']}
                    onSelect={() => run(() => onSwitchSubTab('calendar'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <CalendarRange className="h-4 w-4 text-[var(--gr-text-secondary)]" />
                      <span>全局日程</span>
                    </span>
                  </Command.Item>
                  {showReview && (
                    <Command.Item
                      value="进度复盘 效能分析 review"
                      keywords={['进度复盘', '效能', '统计']}
                      onSelect={() => run(() => onSwitchSubTab('review'))}
                      className={ITEM_CLASS}
                    >
                      <span className="flex items-center gap-2.5">
                        <LineChart className="h-4 w-4 text-[var(--gr-text-secondary)]" />
                        <span>进度复盘</span>
                      </span>
                    </Command.Item>
                  )}
                  <Command.Item
                    value="学习路线 知识路径 learning"
                    keywords={['学习路线', '知识']}
                    onSelect={() => run(() => onSwitchSubTab('learning'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <BookOpen className="h-4 w-4 text-[var(--gr-text-secondary)]" />
                      <span>学习路线</span>
                    </span>
                  </Command.Item>
                  <Command.Item
                    value="排期沙盘 多目标方案试算 sandbox"
                    keywords={['排期沙盘', '沙盘', '试算']}
                    onSelect={() => run(() => onOpenStudioView('sandbox'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Sliders className="h-4 w-4 text-[var(--gr-text-secondary)]" />
                      <span>排期沙盘</span>
                    </span>
                  </Command.Item>
                  <Command.Item
                    value="冲突诊断 排期冲突定位"
                    keywords={['冲突诊断', '冲突', '解套']}
                    onSelect={() => run(() => onOpenStudioView('mus'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <ShieldAlert className="h-4 w-4 text-[var(--gr-warning)]" />
                      <span>冲突诊断</span>
                    </span>
                  </Command.Item>
                  <Command.Item
                    value="规划推演过程 决策链路"
                    keywords={['推演', '决策', '拓扑']}
                    onSelect={() => run(() => onOpenStudioView('topology'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Network className="h-4 w-4 text-[var(--gr-text-secondary)]" />
                      <span>规划推演过程</span>
                    </span>
                  </Command.Item>
                  <Command.Item
                    value="计划版本历史 时光机 回滚"
                    keywords={['版本历史', '时光机', '回滚']}
                    onSelect={() => run(() => onOpenStudioView('timeline'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <History className="h-4 w-4 text-[var(--gr-success)]" />
                      <span>计划版本历史</span>
                    </span>
                  </Command.Item>
                  <Command.Item
                    value="变更核对清单 排期对比"
                    keywords={['变更核对', '对比', '差异']}
                    onSelect={() => run(() => onOpenStudioView('diff'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <GitCompare className="h-4 w-4 text-[var(--gr-text-secondary)]" />
                      <span>变更核对清单</span>
                    </span>
                  </Command.Item>
                  <Command.Item
                    value="个人副脑 精力节律 我的方法卡"
                    keywords={['个人副脑', '方法卡', '精力']}
                    onSelect={() => run(() => onOpenAgentHubTab('cognitive'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Brain className="h-4 w-4 text-[var(--gr-text-secondary)]" />
                      <span>个人副脑 · 我的方法卡</span>
                    </span>
                  </Command.Item>
                  <Command.Item
                    value="记忆脉络 个人记忆图谱"
                    keywords={['记忆脉络', '记忆']}
                    onSelect={() => run(() => onOpenAgentHubTab('memory'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Share2 className="h-4 w-4 text-[var(--gr-text-secondary)]" />
                      <span>个人副脑 · 记忆脉络</span>
                    </span>
                  </Command.Item>
                  <Command.Item
                    value="外部进展收件箱 连接其他 AI 进展同步"
                    keywords={['外部进展收件箱', '收件箱', '连接其他 AI']}
                    onSelect={() => run(() => onOpenAgentHubTab('telemetry'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Inbox className="h-4 w-4 text-[var(--gr-text-secondary)]" />
                      <span>外部进展收件箱</span>
                    </span>
                  </Command.Item>
                  <Command.Item
                    value="每日间隔复习 知识卡片复习"
                    keywords={['复习', '间隔复习', '卡片']}
                    onSelect={() => run(() => onOpenAgentHubTab('sm2'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <BookOpenCheck className="h-4 w-4 text-[var(--gr-text-secondary)]" />
                      <span>每日间隔复习</span>
                    </span>
                  </Command.Item>
                  <Command.Item
                    value="设置 偏好设置 settings"
                    keywords={['设置', '偏好']}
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
                      keywords={[g.title, g.category]}
                      onSelect={() => run(() => onSelectGoal(g.id))}
                      className={ITEM_CLASS}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Target className="h-4 w-4 shrink-0 text-[var(--gr-text-secondary)]" />
                        <span className="truncate">{g.title}</span>
                      </span>
                      <span className="gr-v2-nums shrink-0 text-[11px] text-[var(--gr-text-muted)]">
                        {g.completedTasks}/{g.totalTasks} · {g.category}
                      </span>
                    </Command.Item>
                  ))}
                </Command.Group>

                {tasks.length > 0 && (
                  <Command.Group heading="打开任务详情" className={GROUP_CLASS}>
                    {tasks.slice(0, 12).map((task) => (
                      <Command.Item
                        key={task.id}
                        value={`任务 ${task.title} ${task.stageTitle} ${goalNameById.get(task.goalId) ?? ''}`}
                        keywords={[task.title, task.stageTitle]}
                        onSelect={() => run(() => onSelectTask(task.id))}
                        className={ITEM_CLASS}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{
                              backgroundColor:
                                task.status === 'COMPLETED'
                                  ? 'var(--gr-success)'
                                  : task.status === 'BLOCKED'
                                    ? 'var(--gr-danger)'
                                    : task.status === 'IN_PROGRESS'
                                      ? 'var(--gr-text)'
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
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--gr-border)] bg-[var(--gr-surface-subtle)]/45 px-4 py-2 text-[11px] text-[var(--gr-text-muted)]">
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
                  <kbd className={KBD_CLASS}>⇧</kbd>
                  <kbd className={KBD_CLASS}>X</kbd>
                  <span>透视</span>
                </span>
              </div>
            </Command>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
