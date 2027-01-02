import { Command } from 'cmdk';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Award,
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
  FileText,
  FlaskConical,
  GitBranch,
  GitCompare,
  Headphones,
  History,
  Inbox,
  LineChart,
  MessageCircle,
  MoonStar,
  Network,
  PanelRight,
  Plug,
  Plus,
  Presentation,
  Search,
  Settings,
  Share2,
  ShieldAlert,
  Sliders,
  Smartphone,
  Sparkles,
  SunMoon,
  Target,
  Timer,
  Users,
  Video,
  Zap,
} from 'lucide-react';
import { useImeGuard } from '../../shared/hooks/useImeGuard';
import { GR_REDUCED_FADE, GR_SPRINGS } from '../../shared/motion/motionTokens';
import type { GoalSubTab } from '../goals/LivingRouteView';
import type { V2GoalSummary, V2TaskItem } from './demoData';
import type {
  AgentHubTab,
  ConnectTab,
  GlassboxStudioView,
  MemoryTab,
  PlanTab,
} from './slotRegistry';
import type { WorkspaceSpace } from './WorkspaceShell';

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
  onNavigateSpace: (space: WorkspaceSpace, tab?: string) => void;
  onOpenPlanTab?: (tab: PlanTab) => void;
  onOpenMemoryTab?: (tab: MemoryTab) => void;
  onOpenConnectTab?: (tab: ConnectTab) => void;
  onOpenCouncil?: () => void;
  onOpenShowcase?: () => void;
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
  'relative mt-0.5 flex cursor-pointer items-center justify-between gap-3 rounded-[var(--gr-r-control,8px)] px-3 py-2.5 text-[13.5px] text-[var(--gr-text)] transition-colors ' +
  'aria-selected:bg-[var(--gr-nav-active)] aria-selected:text-[var(--gr-text)] ' +
  'before:absolute before:bottom-1.5 before:left-0 before:top-1.5 before:w-[2px] before:rounded-r-full before:bg-[var(--gr-accent)] before:opacity-0 aria-selected:before:opacity-100';

const GROUP_CLASS =
  'mt-2.5 first:mt-0 [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[13px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-[var(--gr-text-muted)]';

const KBD_CLASS = 'gr-kbd gr-v2-mono text-[13px]';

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
  onOpenPlanTab,
  onOpenMemoryTab,
  onOpenConnectTab,
  onOpenCouncil,
  onOpenShowcase,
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

  const openPlan = (tab: PlanTab) => {
    if (onOpenPlanTab) onOpenPlanTab(tab);
    else onNavigateSpace('plan', tab);
  };

  const openMemory = (tab: MemoryTab) => {
    if (onOpenMemoryTab) onOpenMemoryTab(tab);
    else onNavigateSpace('memory', tab);
  };

  const openConnect = (tab: ConnectTab) => {
    if (onOpenConnectTab) onOpenConnectTab(tab);
    else onNavigateSpace('connect', tab);
  };

  const goalNameById = new Map(goals.map((g) => [g.id, g.title]));

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[10vh]"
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
            className="relative z-10 w-full max-w-[600px]"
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
              <div className="flex items-center gap-2.5 border-b border-[var(--gr-border)] px-4 py-3.5">
                <Search className="h-4 w-4 shrink-0 text-[var(--gr-text-muted)]" strokeWidth={1.5} />
                <Command.Input
                  autoFocus
                  onCompositionStart={onCompositionStart}
                  onCompositionEnd={onCompositionEnd}
                  onKeyDown={(e) => {
                    if (isImeEvent(e) && (e.key === 'Enter' || e.key === 'Escape')) {
                      e.stopPropagation();
                    }
                  }}
                  placeholder="搜索目标、直达空间，或输入：圆桌智囊团 / 伴学播客 / B站导入 / 文档拆计划 / 手机推送…"
                  className="w-full bg-transparent text-[14.5px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] outline-none focus-visible:outline-none"
                />
                <kbd className={KBD_CLASS}>Esc</kbd>
              </div>

              {/* Command List */}
              <Command.List className="gr-v2-scroll max-h-[420px] overflow-y-auto p-2.5 text-[13.5px]">
                <Command.Empty className="py-10 text-center text-[14px] text-[var(--gr-text-muted)]">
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
                          <CheckCircle2 className="h-4 w-4 text-[var(--gr-success)]" strokeWidth={1.5} />
                          <span>
                            {selectedTask.status === 'COMPLETED' ? '标记当前任务为未完成' : '一键完成当前任务'}
                          </span>
                        </span>
                        <span className="text-[13px] text-[var(--gr-text-muted)]">当前任务</span>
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
                          <Sparkles className="h-4 w-4 text-[var(--gr-ai)]" strokeWidth={1.5} />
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
                          <Zap className="h-4 w-4 text-[var(--gr-warning)]" strokeWidth={1.5} />
                          <span>拆成 5 分钟起步步骤</span>
                        </span>
                        <span className="text-[13px] text-[var(--gr-text-muted)]">防拖延</span>
                      </Command.Item>
                    )}
                  </Command.Group>
                )}

                {/* Tier 1B: 4.0 Core Capabilities & Quick Actions */}
                <Command.Group heading="4.0 核心直达与快捷口令" className={GROUP_CLASS}>
                  <Command.Item
                    value="圆桌智囊团 四专家 辩论 共识 决策 个人助手"
                    keywords={['圆桌智囊团', '圆桌', '智囊团', '专家', '辩论']}
                    onSelect={() =>
                      run(() => (onOpenCouncil ? onOpenCouncil() : onNavigateSpace('home')))
                    }
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Users className="h-4 w-4 text-[var(--gr-accent-text)]" strokeWidth={1.5} />
                      <span>圆桌智囊团</span>
                    </span>
                    <span className="text-[13px] text-[var(--gr-text-muted)]">个人助手</span>
                  </Command.Item>

                  <Command.Item
                    value="伴学播客 伴学与播客 知识图谱 费曼测验"
                    keywords={['伴学播客', '播客', '伴学', '费曼', '知识图谱']}
                    onSelect={() => run(() => openPlan('dojo'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Headphones className="h-4 w-4 text-[var(--gr-ai)]" strokeWidth={1.5} />
                      <span>伴学播客</span>
                    </span>
                    <span className="text-[13px] text-[var(--gr-text-muted)]">计划与执行</span>
                  </Command.Item>

                  <Command.Item
                    value="B站导入 哔哩哔哩 课程拆计划 现实世界导入"
                    keywords={['B站导入', 'B站', '网课', '课程导入']}
                    onSelect={() => run(() => openConnect('import'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Video className="h-4 w-4 text-[var(--gr-accent-text)]" strokeWidth={1.5} />
                      <span>B站导入</span>
                    </span>
                    <span className="text-[13px] text-[var(--gr-text-muted)]">多端连接</span>
                  </Command.Item>

                  <Command.Item
                    value="文档拆计划 文档导入 本地双链笔记 思源 知识库导出"
                    keywords={['文档拆计划', '文档', 'docx', '双链笔记', '思源']}
                    onSelect={() => run(() => openConnect('import'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <FileText className="h-4 w-4 text-[var(--gr-text-secondary)]" strokeWidth={1.5} />
                      <span>文档拆计划</span>
                    </span>
                    <span className="text-[13px] text-[var(--gr-text-muted)]">多端连接</span>
                  </Command.Item>

                  <Command.Item
                    value="手机推送 微信与手机推送 微信助手 提醒推送"
                    keywords={['手机推送', '微信', '微信助手', '推送', '提醒']}
                    onSelect={() => run(() => openConnect('wechat'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Smartphone className="h-4 w-4 text-[var(--gr-success)]" strokeWidth={1.5} />
                      <span>手机推送</span>
                    </span>
                    <span className="text-[13px] text-[var(--gr-text-muted)]">多端连接</span>
                  </Command.Item>

                  <Command.Item
                    value="战报海报 专注与复盘 成长战报 海报导出"
                    keywords={['战报海报', '战报', '海报', '专注', '复盘']}
                    onSelect={() => run(() => openPlan('focus'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Award className="h-4 w-4 text-[var(--gr-warning)]" strokeWidth={1.5} />
                      <span>战报海报</span>
                    </span>
                    <span className="text-[13px] text-[var(--gr-text-muted)]">专注与复盘</span>
                  </Command.Item>

                  <Command.Item
                    value="查看排期依据 透视 排期依据 蓝图 xray"
                    keywords={['查看排期依据', '排期依据', '透视', '蓝图', 'xray']}
                    onSelect={() => run(() => onToggleXRay?.())}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Eye className="h-4 w-4 text-[var(--gr-ai)]" strokeWidth={1.5} />
                      <span>{xrayEnabled ? '关闭排期依据透视 (⇧X)' : '查看排期依据 (⇧X)'}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-[13px] text-[var(--gr-text-muted)]">
                      {xrayEnabled && <span>已开启</span>}
                      <kbd className={KBD_CLASS}>⇧</kbd>
                      <kbd className={KBD_CLASS}>X</kbd>
                    </span>
                  </Command.Item>

                  <Command.Item
                    value="答辩导览 导演条 开启答辩导览 关闭答辩导览"
                    keywords={['答辩导览', '导演条', '导览']}
                    onSelect={() => run(() => onToggleDirector?.())}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Clapperboard className="h-4 w-4 text-[var(--gr-accent-text)]" strokeWidth={1.5} />
                      <span>{directorOpen ? '关闭答辩导览' : '答辩导览'}</span>
                    </span>
                    <span className="text-[13px] text-[var(--gr-text-muted)]">
                      {directorOpen ? '进行中' : '分步导览'}
                    </span>
                  </Command.Item>

                  <Command.Item
                    value="复盘 夜间整理 方法卡与例行 我的方法卡 记忆与技能"
                    keywords={['复盘', '夜间整理', '方法卡', '例行']}
                    onSelect={() =>
                      run(() =>
                        onOpenDreamReview ? onOpenDreamReview() : openMemory('skills'),
                      )
                    }
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <MoonStar className="h-4 w-4 text-[var(--gr-text-secondary)]" strokeWidth={1.5} />
                      <span>夜间复盘整理 · 方法卡与例行</span>
                    </span>
                    <span className="text-[13px] text-[var(--gr-text-muted)]">记忆与技能</span>
                  </Command.Item>

                  <Command.Item
                    value="开放 MCP 与外部 AI 连AI 连接其他 AI 外部工具"
                    keywords={['MCP', '连AI', '外部AI', '连接其他 AI']}
                    onSelect={() =>
                      run(() =>
                        onOpenConnectAi ? onOpenConnectAi() : openConnect('mcp'),
                      )
                    }
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Plug className="h-4 w-4 text-[var(--gr-text-secondary)]" strokeWidth={1.5} />
                      <span>开放 MCP 与外部 AI</span>
                    </span>
                    <span className="text-[13px] text-[var(--gr-text-muted)]">多端连接</span>
                  </Command.Item>

                  {hasPendingProposal && (
                    <Command.Item
                      value="应用当前路线调整建议 确认排期调整"
                      keywords={['应用', '排期调整', '方案']}
                      onSelect={() => run(onApplyProposal)}
                      className={ITEM_CLASS}
                    >
                      <span className="flex items-center gap-2.5">
                        <Sparkles className="h-4 w-4 text-[var(--gr-warning)]" strokeWidth={1.5} />
                        <span>应用当前排期调整建议</span>
                      </span>
                      <span className="text-[13px] text-[var(--gr-warning)]">待审方案</span>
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
                        <PanelRight className="h-4 w-4 text-[var(--gr-text-secondary)]" strokeWidth={1.5} />
                        <span>{copilotOpen ? '收起右侧 AI 副驾' : '展开右侧 AI 副驾'}</span>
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
                        <Plus className="h-4 w-4 text-[var(--gr-text-secondary)]" strokeWidth={1.5} />
                        <span>新建规划对话</span>
                      </span>
                      <span className="text-[13px] text-[var(--gr-text-muted)]">副驾</span>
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
                        <DatabaseZap className="h-4 w-4 text-[var(--gr-text-secondary)]" strokeWidth={1.5} />
                        <span>载入演示数据</span>
                      </span>
                      <span className="text-[13px] text-[var(--gr-text-muted)]">一键预置</span>
                    </Command.Item>
                  )}

                  <Command.Item
                    value="切换主题 深色 浅色 暖瓷 午夜 外观"
                    keywords={['主题', '深色', '浅色', '暗色', '外观']}
                    onSelect={() => run(onToggleTheme)}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <SunMoon className="h-4 w-4 text-[var(--gr-warning)]" strokeWidth={1.5} />
                      <span>切换深色 / 浅色外观</span>
                    </span>
                    <span className="text-[13px] text-[var(--gr-text-muted)]">
                      当前：{dark ? '深色' : '浅色'}
                    </span>
                  </Command.Item>
                </Command.Group>

                {/* Tier 2: 4 Core Spaces + 3 Quiet Anchors + Sub-views */}
                <Command.Group heading="四大核心空间与视图直达" className={GROUP_CLASS}>
                  <Command.Item
                    value="个人助手 首页 今日聚焦 home"
                    keywords={['个人助手', '首页', '今日聚焦']}
                    onSelect={() => run(() => onNavigateSpace('home'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Compass className="h-4 w-4 text-[var(--gr-accent-text)]" strokeWidth={1.5} />
                      <span>个人助手</span>
                    </span>
                    <span className="text-[13px] text-[var(--gr-text-muted)]">空间一</span>
                  </Command.Item>

                  <Command.Item
                    value="计划与执行 路线与日程 路线星图 plan route"
                    keywords={['计划与执行', '路线与日程', '路线图', '星图']}
                    onSelect={() => run(() => onSwitchSubTab('graph'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <GitBranch className="h-4 w-4 text-[var(--gr-text-secondary)]" strokeWidth={1.5} />
                      <span>计划与执行 · 路线与日程</span>
                    </span>
                    <span className="text-[13px] text-[var(--gr-text-muted)]">空间二</span>
                  </Command.Item>

                  <Command.Item
                    value="排期时间轴 时间轴 timeline"
                    keywords={['时间轴', '排期']}
                    onSelect={() => run(() => onSwitchSubTab('timeline'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <CalendarDays className="h-4 w-4 text-[var(--gr-text-secondary)]" strokeWidth={1.5} />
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
                      <CalendarRange className="h-4 w-4 text-[var(--gr-text-secondary)]" strokeWidth={1.5} />
                      <span>全局日程</span>
                    </span>
                  </Command.Item>

                  {showReview && (
                    <Command.Item
                      value="效能复盘 进度复盘 review"
                      keywords={['效能复盘', '进度复盘', '统计']}
                      onSelect={() => run(() => onSwitchSubTab('review'))}
                      className={ITEM_CLASS}
                    >
                      <span className="flex items-center gap-2.5">
                        <LineChart className="h-4 w-4 text-[var(--gr-text-secondary)]" strokeWidth={1.5} />
                        <span>效能复盘</span>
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
                      <BookOpen className="h-4 w-4 text-[var(--gr-text-secondary)]" strokeWidth={1.5} />
                      <span>学习路线</span>
                    </span>
                  </Command.Item>

                  <Command.Item
                    value="推演与变更 排期沙盘 方案试算 simulate sandbox"
                    keywords={['推演与变更', '排期沙盘', '沙盘', '试算']}
                    onSelect={() => run(() => onOpenStudioView('sandbox'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Sliders className="h-4 w-4 text-[var(--gr-text-secondary)]" strokeWidth={1.5} />
                      <span>推演与变更 · 方案试算</span>
                    </span>
                  </Command.Item>

                  <Command.Item
                    value="冲突诊断 排期冲突定位"
                    keywords={['冲突诊断', '冲突', '解套']}
                    onSelect={() => run(() => onOpenStudioView('mus'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <ShieldAlert className="h-4 w-4 text-[var(--gr-warning)]" strokeWidth={1.5} />
                      <span>冲突诊断</span>
                    </span>
                  </Command.Item>

                  <Command.Item
                    value="规划推演过程 决策链路"
                    keywords={['推演', '决策', '轨迹']}
                    onSelect={() => run(() => onOpenStudioView('topology'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Network className="h-4 w-4 text-[var(--gr-text-secondary)]" strokeWidth={1.5} />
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
                      <History className="h-4 w-4 text-[var(--gr-success)]" strokeWidth={1.5} />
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
                      <GitCompare className="h-4 w-4 text-[var(--gr-text-secondary)]" strokeWidth={1.5} />
                      <span>变更核对清单</span>
                    </span>
                  </Command.Item>

                  <Command.Item
                    value="专注与复盘 心流专注舱 成长年鉴 focus"
                    keywords={['专注与复盘', '心流专注', '成长年鉴']}
                    onSelect={() => run(() => openPlan('focus'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Timer className="h-4 w-4 text-[var(--gr-text-secondary)]" strokeWidth={1.5} />
                      <span>专注与复盘</span>
                    </span>
                  </Command.Item>

                  <Command.Item
                    value="记忆与技能 认知与记忆 精力节律 memory"
                    keywords={['记忆与技能', '认知与记忆', '记忆', '习惯']}
                    onSelect={() => run(() => openMemory('cognitive'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Brain className="h-4 w-4 text-[var(--gr-text-secondary)]" strokeWidth={1.5} />
                      <span>记忆与技能 · 认知与记忆</span>
                    </span>
                    <span className="text-[13px] text-[var(--gr-text-muted)]">空间三</span>
                  </Command.Item>

                  <Command.Item
                    value="记忆脉络 个人记忆图谱"
                    keywords={['记忆脉络', '记忆图谱']}
                    onSelect={() => run(() => onOpenAgentHubTab('memory'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Share2 className="h-4 w-4 text-[var(--gr-text-secondary)]" strokeWidth={1.5} />
                      <span>记忆脉络</span>
                    </span>
                  </Command.Item>

                  <Command.Item
                    value="多端连接 微信与手机推送 外部进展收件箱 connect"
                    keywords={['多端连接', '微信与手机推送', '收件箱']}
                    onSelect={() => run(() => openConnect('wechat'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <MessageCircle className="h-4 w-4 text-[var(--gr-text-secondary)]" strokeWidth={1.5} />
                      <span>多端连接 · 微信与手机推送</span>
                    </span>
                    <span className="text-[13px] text-[var(--gr-text-muted)]">空间四</span>
                  </Command.Item>

                  <Command.Item
                    value="现实世界导入与同步 外部进展收件箱 进展同步"
                    keywords={['现实世界导入', '外部进展收件箱', '导入与同步']}
                    onSelect={() => run(() => openConnect('import'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Inbox className="h-4 w-4 text-[var(--gr-text-secondary)]" strokeWidth={1.5} />
                      <span>多端连接 · 现实世界导入与同步</span>
                    </span>
                  </Command.Item>

                  <Command.Item
                    value="每日间隔复习 知识卡片复习"
                    keywords={['复习', '间隔复习', '卡片']}
                    onSelect={() => run(() => onOpenAgentHubTab('sm2'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <BookOpenCheck className="h-4 w-4 text-[var(--gr-text-secondary)]" strokeWidth={1.5} />
                      <span>每日间隔复习</span>
                    </span>
                  </Command.Item>

                  <Command.Item
                    value="对比实验室 效果评测 lab"
                    keywords={['对比实验室', '对比', '评测']}
                    onSelect={() => run(() => onNavigateSpace('lab'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <FlaskConical className="h-4 w-4 text-[var(--gr-text-secondary)]" strokeWidth={1.5} />
                      <span>对比实验室</span>
                    </span>
                  </Command.Item>

                  {onOpenShowcase && (
                    <Command.Item
                      value="产品全览 功能全景 showcase"
                      keywords={['产品全览', '全景', '介绍']}
                      onSelect={() => run(onOpenShowcase)}
                      className={ITEM_CLASS}
                    >
                      <span className="flex items-center gap-2.5">
                        <Presentation className="h-4 w-4 text-[var(--gr-text-secondary)]" strokeWidth={1.5} />
                        <span>产品全览</span>
                      </span>
                    </Command.Item>
                  )}

                  <Command.Item
                    value="模型与设置 国产模型预设 偏好设置 settings"
                    keywords={['模型与设置', '设置', '模型', '偏好']}
                    onSelect={() => run(() => onNavigateSpace('settings'))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Settings className="h-4 w-4 text-[var(--gr-text-secondary)]" strokeWidth={1.5} />
                      <span>模型与设置</span>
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
                        <Target className="h-4 w-4 shrink-0 text-[var(--gr-text-secondary)]" strokeWidth={1.5} />
                        <span className="truncate">{g.title}</span>
                      </span>
                      <span className="gr-v2-nums shrink-0 text-[13px] text-[var(--gr-text-muted)]">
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
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{
                              backgroundColor:
                                task.status === 'COMPLETED'
                                  ? 'var(--gr-success)'
                                  : task.status === 'BLOCKED'
                                    ? 'var(--gr-danger)'
                                    : task.status === 'IN_PROGRESS'
                                      ? 'var(--gr-accent)'
                                      : 'var(--gr-text-muted)',
                            }}
                          />
                          <span className="truncate">{task.title}</span>
                        </span>
                        <span className="gr-v2-nums shrink-0 text-[13px] text-[var(--gr-text-muted)]">
                          {task.plannedMinutes} 分钟
                        </span>
                      </Command.Item>
                    ))}
                  </Command.Group>
                )}
              </Command.List>

              {/* Action Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--gr-border)] bg-[var(--gr-surface-subtle)]/55 px-4 py-2.5 text-[13px] text-[var(--gr-text-muted)]">
                <div className="flex flex-wrap items-center gap-3.5">
                  <span className="inline-flex items-center gap-1.5">
                    <kbd className={KBD_CLASS}>↑</kbd>
                    <kbd className={KBD_CLASS}>↓</kbd>
                    <span>选择</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <kbd className={KBD_CLASS}>⏎</kbd>
                    <span>执行</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <kbd className={KBD_CLASS}>Esc</kbd>
                    <span>关闭</span>
                  </span>
                </div>
                <span className="inline-flex items-center gap-1.5">
                  <kbd className={KBD_CLASS}>⇧</kbd>
                  <kbd className={KBD_CLASS}>X</kbd>
                  <span>排期依据</span>
                </span>
              </div>
            </Command>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
