import {
  createElement,
  useEffect,
  useMemo,
  useState,
  type ComponentType,
  type ReactElement,
} from 'react';
import {
  Activity,
  ArrowUpRight,
  BookOpen,
  BookOpenCheck,
  Brain,
  CalendarCheck2,
  CheckCircle2,
  Code2,
  FileText,
  FolderArchive,
  GitCompare,
  Globe,
  Headphones,
  History,
  Lock,
  MessageCircle,
  Network,
  Plug,
  Radar,
  Share2,
  ShieldAlert,
  Sliders,
  Smartphone,
  Sparkles,
  Video,
} from 'lucide-react';
import { getCognitiveProfile } from '../../api/client';
import type { CognitiveProfileDto, PatrolAlertDto } from '../../api/types20';
import type { CurrentWeekSummary } from '../../shared/events/dataBus';
import { GlowCard, ObsidianAiButton, SlidingNumber } from '../../shared/motion/Primitives';
import { LearningRoutePanel } from '../goals/LearningRoutePanel';
import type { GoalRouteCustomEvent } from '../glassbox/types';
import type { V2GoalSummary, V2ProposalItem, V2TaskItem } from './demoData';
import type { QuickCapturePayload } from './TodayBentoCockpit';

export type PlanTab = 'route' | 'simulate' | 'dojo' | 'focus';
export type MemoryTab = 'cognitive' | 'skills';
export type ConnectTab = 'wechat' | 'mcp' | 'import';

export type GlassboxStudioView = 'sandbox' | 'mus' | 'topology' | 'timeline' | 'diff';
export type AgentHubTab = 'cognitive' | 'memory' | 'skills' | 'wechat' | 'telemetry' | 'sm2' | 'mcp';

export const SLOT_IDS = {
  AGENT_HOME_STAGE: 'agent-home-stage',
  GLASSBOX_STUDIO: 'glassbox-studio',
  AGENT_HUB: 'agent-hub',
  KNOWLEDGE_DOJO: 'knowledge-dojo',
  CHINA_CONNECTORS: 'china-connectors',
  DOC_VAULT: 'doc-vault',
} as const;

export interface AgentHomeStageSlotProps {
  goals: V2GoalSummary[];
  tasks: V2TaskItem[];
  proposal: V2ProposalItem;
  selectedTaskId: string | null;
  dark: boolean;
  canQuickAdd: boolean;
  alerts?: PatrolAlertDto[];
  cognitiveProfile?: CognitiveProfileDto | null;
  currentWeekSummary?: CurrentWeekSummary | null;
  focusSection?: 'assistant' | 'council';
  onDismissAlert?: (alertId: string) => void;
  onSelectTask: (taskId: string) => void;
  onToggleComplete: (taskId: string) => void;
  onSelectGoal: (goalId: string) => void;
  onOpenRouteProposal: (goalId?: string) => void;
  onQuickCapture?: (payload: QuickCapturePayload) => Promise<boolean | void> | void;
  onSendToCopilot?: (text: string, task?: V2TaskItem) => Promise<void> | void;
  onOpenStudio?: (view: GlassboxStudioView, goalId?: string) => void;
  onOpenAgentHub?: (tab: AgentHubTab) => void;
  onOpenFrictionBreaker?: (task: V2TaskItem) => void;
  onCreateGoal?: () => void;
  onSeedDemoData?: () => void;
  onOpenPlan?: (tab?: PlanTab) => void;
  onOpenFocus?: () => void;
  onOpenConnect?: (tab?: ConnectTab) => void;
}

export interface GlassboxStudioSlotProps {
  activeGoal: V2GoalSummary | null;
  tasks: V2TaskItem[];
  proposal: V2ProposalItem | null;
  dark: boolean;
  initialView?: GlassboxStudioView;
  whiteboxEvents?: GoalRouteCustomEvent[];
  onOpenTask?: (taskId: string) => void;
  onProposalCreated?: () => void;
}

export interface AgentHubSlotProps {
  activeGoal: V2GoalSummary | null;
  goals: V2GoalSummary[];
  dark: boolean;
  initialTab?: AgentHubTab;
  onOpenSimulator?: (goalId?: string) => void;
  onOpenTask?: (taskId: string) => void;
}

export interface KnowledgeDojoSlotProps {
  activeGoal: V2GoalSummary | null;
  goals: V2GoalSummary[];
  tasks: V2TaskItem[];
  dark: boolean;
  onSelectGoal?: (goalId: string) => void;
  onOpenTask?: (taskId: string) => void;
  onOpenReview?: () => void;
  onAskCopilot?: (prompt: string) => void;
}

export interface ChinaConnectorsSlotProps {
  activeGoal: V2GoalSummary | null;
  goals: V2GoalSummary[];
  dark: boolean;
  onOpenWechat?: () => void;
  onOpenMcp?: () => void;
  onAskCopilot?: (prompt: string) => void;
  onDataMutated?: () => void;
}

export interface DocVaultSlotProps {
  activeGoal: V2GoalSummary | null;
  goals: V2GoalSummary[];
  dark: boolean;
  onAskCopilot?: (prompt: string) => void;
  onDataMutated?: () => void;
}

export type AgentHomeStageSlotComponent = ComponentType<AgentHomeStageSlotProps>;
export type GlassboxStudioSlotComponent = ComponentType<GlassboxStudioSlotProps>;
export type AgentHubSlotComponent = ComponentType<AgentHubSlotProps>;
export type KnowledgeDojoSlotComponent = ComponentType<KnowledgeDojoSlotProps>;
export type ChinaConnectorsSlotComponent = ComponentType<ChinaConnectorsSlotProps>;
export type DocVaultSlotComponent = ComponentType<DocVaultSlotProps>;

export interface WorkspaceSlotRegistry {
  agentHomeStageSlot: AgentHomeStageSlotComponent | null;
  glassboxStudioSlot: GlassboxStudioSlotComponent;
  agentHubSlot: AgentHubSlotComponent;
  knowledgeDojoSlot: KnowledgeDojoSlotComponent;
  chinaConnectorsSlot: ChinaConnectorsSlotComponent;
  docVaultSlot: DocVaultSlotComponent;
  isAgentHomeStageMounted: boolean;
  isGlassboxMounted: boolean;
  isAgentHubMounted: boolean;
  isKnowledgeDojoMounted: boolean;
  isChinaConnectorsMounted: boolean;
  isDocVaultMounted: boolean;
}

interface ModuleSpec<T extends string> {
  id: T;
  index: string;
  label: string;
  tag: string;
  summary: string;
  icon: typeof Sliders;
}

const STUDIO_MODULES: ModuleSpec<GlassboxStudioView>[] = [
  {
    id: 'sandbox',
    index: '01',
    label: '方案试算',
    tag: '三套对比',
    summary: '滑动调整每周投入，实时对比稳健、均衡、冲刺三套可行排期。',
    icon: Sliders,
  },
  {
    id: 'mus',
    index: '02',
    label: '冲突诊断',
    tag: '约束核查',
    summary: '定位造成排期紧张的关键冲突约束，按条松弛并生成解套方案。',
    icon: ShieldAlert,
  },
  {
    id: 'topology',
    index: '03',
    label: '规划轨迹',
    tag: '过程透明',
    summary: '清晰呈现助手拆解目标、核对约束与质量审校的每一步推理过程。',
    icon: Network,
  },
  {
    id: 'timeline',
    index: '04',
    label: '版本回溯',
    tag: '安全回滚',
    summary: '逐帧回看目标演化快照，随时安全恢复并永久保留已完成任务与日志。',
    icon: History,
  },
  {
    id: 'diff',
    index: '05',
    label: '变更确认',
    tag: '确认应用计划',
    summary: '逐条核对新增、调整与保留变更，经你确认应用计划后才会正式生效。',
    icon: GitCompare,
  },
];

const AGENT_HUB_MODULES: ModuleSpec<AgentHubTab>[] = [
  {
    id: 'cognitive',
    index: '01',
    label: '习惯画像',
    tag: '耗时校准',
    summary: '基于真实执行日志校准你的估时节奏、高效专注时段与易拖延任务。',
    icon: Brain,
  },
  {
    id: 'memory',
    index: '02',
    label: '记忆脉络',
    tag: '偏好记忆',
    summary: '按习惯、偏好与复盘经验沉淀你的长期记忆，支持随时编辑或彻底忘记。',
    icon: Share2,
  },
  {
    id: 'skills',
    index: '03',
    label: '方法卡与例行',
    tag: '夜间整理',
    summary: '从近期执行中自动提炼个人高效方法卡，并管理晨间与晚间定时例行任务。',
    icon: Sparkles,
  },
  {
    id: 'wechat',
    index: '04',
    label: '微信与手机推送',
    tag: '消息联动',
    summary: '随时通过微信与手机通道查进度、收提醒并口令确认排期调整。',
    icon: MessageCircle,
  },
  {
    id: 'mcp',
    index: '05',
    label: '开放 MCP 与外部 AI',
    tag: '外部工具',
    summary: '让外部智能助手与个人终端安全读取今日聚焦、方法卡与待审提案。',
    icon: Plug,
  },
  {
    id: 'telemetry',
    index: '06',
    label: '外部进展收件箱',
    tag: '先确认后入账',
    summary: '汇总来自代码提交、刷题、笔记与其他工具的进展记录，确认后再记入日志。',
    icon: Radar,
  },
  {
    id: 'sm2',
    index: '07',
    label: '间隔复习',
    tag: '记忆曲线',
    summary: '挂钩学习目标的遗忘曲线复习队列，按掌握程度动态安排下次复习时间。',
    icon: BookOpenCheck,
  },
];

const DIFF_OPERATION_LABELS: Record<string, string> = {
  CREATE: '新增',
  UPDATE: '调整',
  KEEP: '保留',
};

function formatHumanVersion(rawVersion?: string): string {
  if (!rawVersion) return '当前版本';
  const match = rawVersion.match(/(\d+)/);
  return match ? `第 ${match[1]} 版` : '当前版本';
}

export function DefaultGlassboxStudioPanel({
  activeGoal,
  tasks,
  proposal,
  initialView = 'sandbox',
  onOpenTask,
}: GlassboxStudioSlotProps): ReactElement {
  const [activeView, setActiveView] = useState<GlassboxStudioView>(initialView);
  const [selectedVariant, setSelectedVariant] = useState<'conservative' | 'balanced' | 'sprint'>('balanced');

  useEffect(() => {
    setActiveView(initialView);
  }, [initialView]);

  const metrics = useMemo(() => {
    const totalPlanned = tasks.reduce((acc, item) => acc + item.plannedMinutes, 0);
    const completed = tasks.filter((item) => item.status === 'COMPLETED').length;
    const blockedOrOverdue = tasks.filter((item) => item.status === 'BLOCKED' || item.dueBadge === 'overdue');
    const capacity = activeGoal?.weeklyCapacityMinutes || 240;
    const loadPct = capacity > 0 ? Math.min(180, Math.round((totalPlanned / capacity) * 100)) : 0;
    return { totalPlanned, completed, blockedOrOverdue, capacity, loadPct };
  }, [activeGoal, tasks]);

  const currentModule = STUDIO_MODULES.find((item) => item.id === activeView) ?? STUDIO_MODULES[0];

  const renderPreviewStage = (): ReactElement => {
    if (activeView === 'sandbox') {
      const variants = [
        { key: 'conservative' as const, label: '稳健保底', ratio: 74, buffer: '预留 3 天缓冲', risk: '低风险' },
        { key: 'balanced' as const, label: '均衡推进', ratio: 88, buffer: '预留 1 天缓冲', risk: '推荐方案' },
        { key: 'sprint' as const, label: '集中冲刺', ratio: 100, buffer: '紧贴截止日', risk: '紧凑排期' },
      ];
      return createElement(
        'div',
        {
          className:
            'divide-y divide-[var(--gr-border)] overflow-hidden rounded-[var(--gr-r-card)] border border-[var(--gr-border)] @xl:grid @xl:grid-cols-3 @xl:divide-x @xl:divide-y-0',
        },
        variants.map((variant) => {
          const isPicked = selectedVariant === variant.key;
          return createElement(
            'button',
            {
              key: variant.key,
              type: 'button',
              onClick: () => setSelectedVariant(variant.key),
              className: `w-full p-5 text-left transition-colors ${
                isPicked ? 'bg-[var(--gr-nav-active)]' : 'bg-transparent hover:bg-[var(--gr-row-hover)]'
              }`,
            },
            createElement(
              'div',
              { className: 'flex items-center justify-between gap-2' },
              createElement('span', { className: 'text-[14.5px] font-medium text-[var(--gr-text)]' }, variant.label),
              createElement(
                'span',
                {
                  className: `text-[13px] ${
                    isPicked ? 'font-medium text-[var(--gr-accent-text)]' : 'text-[var(--gr-text-muted)]'
                  }`,
                },
                variant.risk,
              ),
            ),
            createElement(
              'div',
              { className: 'mt-3 flex items-baseline gap-2 text-[24px] font-semibold tracking-[-0.03em] text-[var(--gr-text)]' },
              createElement(SlidingNumber, { value: variant.ratio, suffix: '%' }),
              createElement('span', { className: 'text-[13px] font-normal text-[var(--gr-text-muted)]' }, '峰值周负荷'),
            ),
            createElement(
              'p',
              { className: 'gr-v2-nums mt-2 text-[13px] text-[var(--gr-text-secondary)]' },
              `${variant.buffer} · 上限 ${metrics.capacity} 分钟/周`,
            ),
          );
        }),
      );
    }

    if (activeView === 'mus') {
      return createElement(
        'div',
        { className: 'space-y-3' },
        createElement(
          'div',
          {
            className:
              'flex flex-wrap items-center justify-between gap-2 rounded-[var(--gr-r-control)] border border-[var(--gr-warning-border)] bg-[var(--gr-warning-soft)] px-4 py-3 text-[13.5px] text-[var(--gr-warning)]',
          },
          createElement(
            'span',
            { className: 'font-medium' },
            metrics.blockedOrOverdue.length > 0
              ? `发现 ${metrics.blockedOrOverdue.length} 项受阻或逾期高风险约束，可点开任务拆解微步`
              : '当前目标排期约束全部满足，暂无冲突',
          ),
          createElement('span', { className: 'text-[13px]' }, '冲突诊断'),
        ),
        metrics.blockedOrOverdue.length > 0
          ? createElement(
              'div',
              { className: 'divide-y divide-[var(--gr-border)] border-t border-[var(--gr-border)]' },
              metrics.blockedOrOverdue.slice(0, 4).map((task) =>
                createElement(
                  'button',
                  {
                    key: task.id,
                    type: 'button',
                    onClick: () => onOpenTask?.(task.id),
                    className:
                      'flex w-full items-center justify-between gap-3 rounded-[var(--gr-r-control)] px-2.5 py-3 text-left transition-colors hover:bg-[var(--gr-row-hover)]',
                  },
                  createElement(
                    'div',
                    { className: 'min-w-0' },
                    createElement('p', { className: 'truncate text-[14px] font-medium text-[var(--gr-text)]' }, task.title),
                    createElement(
                      'p',
                      { className: 'gr-v2-nums mt-0.5 text-[13px] text-[var(--gr-text-muted)]' },
                      `${task.stageTitle} · ${task.plannedMinutes} 分钟`,
                    ),
                  ),
                  createElement(ArrowUpRight, { className: 'h-4 w-4 shrink-0 text-[var(--gr-text-muted)]', strokeWidth: 1.5 }),
                ),
              ),
            )
          : null,
      );
    }

    if (activeView === 'topology') {
      const stages = [
        { key: 'snapshot', idx: '01', label: '读取当前进度', meta: formatHumanVersion(activeGoal?.sourceVersion), tone: 'var(--gr-success)' },
        { key: 'memory', idx: '02', label: '个人习惯校准', meta: '耗时修正', tone: 'var(--gr-text-secondary)' },
        { key: 'draft', idx: '03', label: '生成初步草案', meta: '任务拆解', tone: 'var(--gr-text-secondary)' },
        { key: 'cpsat', idx: '04', label: '时间约束排布', meta: '零冲突', tone: 'var(--gr-success)' },
        { key: 'critic', idx: '05', label: '可行性复核', meta: '多维检验', tone: 'var(--gr-warning)' },
        { key: 'proposal', idx: '06', label: '等待你的确认', meta: `${proposal?.diffs.length ?? 0} 项变更`, tone: 'var(--gr-success)' },
      ];
      return createElement(
        'div',
        { className: 'grid grid-cols-1 gap-x-5 gap-y-3 @xl:grid-cols-2 @3xl:grid-cols-3' },
        stages.map((step) =>
          createElement(
            'div',
            { key: step.key, className: 'flex items-center justify-between gap-2 border-b border-[var(--gr-border)] pb-2.5' },
            createElement(
              'div',
              { className: 'flex min-w-0 items-center gap-2' },
              createElement('span', { className: 'gr-v2-mono text-[13px] text-[var(--gr-text-muted)]' }, step.idx),
              createElement('span', { className: 'h-2 w-2 shrink-0 rounded-full', style: { backgroundColor: step.tone } }),
              createElement('span', { className: 'truncate text-[13.5px] font-medium text-[var(--gr-text)]' }, step.label),
            ),
            createElement('span', { className: 'shrink-0 text-[13px] text-[var(--gr-text-muted)]' }, step.meta),
          ),
        ),
      );
    }

    if (activeView === 'timeline') {
      const frames = [
        { rev: '第 1 版', label: '初始路线蓝图确认', actor: '已确认', keepCount: 0 },
        { rev: '第 4 版', label: '受阻节点顺延与节奏调整', actor: '已确认', keepCount: Math.max(1, metrics.completed - 1) },
        { rev: formatHumanVersion(activeGoal?.sourceVersion), label: '当前最新排期版本', actor: '当前版本', keepCount: metrics.completed },
      ];
      return createElement(
        'div',
        { className: 'divide-y divide-[var(--gr-border)]' },
        frames.map((frame) =>
          createElement(
            'div',
            { key: frame.rev, className: 'flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0' },
            createElement(
              'div',
              { className: 'flex items-center gap-3' },
              createElement(
                'span',
                {
                  className:
                    'gr-v2-nums rounded-[6px] bg-[var(--gr-surface-subtle)] px-2.5 py-0.5 text-[13px] font-medium text-[var(--gr-text-secondary)]',
                },
                frame.rev,
              ),
              createElement('span', { className: 'text-[14px] font-medium text-[var(--gr-text)]' }, frame.label),
            ),
            createElement(
              'div',
              { className: 'flex items-center gap-3 text-[13px]' },
              createElement(
                'span',
                { className: 'inline-flex items-center gap-1 text-[var(--gr-success)]' },
                createElement(Lock, { className: 'h-3.5 w-3.5', strokeWidth: 1.5 }),
                `保留已完成 ${frame.keepCount} 项`,
              ),
              createElement('span', { className: 'text-[13px] text-[var(--gr-text-muted)]' }, frame.actor),
            ),
          ),
        ),
      );
    }

    const diffs = proposal?.diffs ?? [];
    return createElement(
      'div',
      { className: 'divide-y divide-[var(--gr-border)]' },
      diffs.length === 0
        ? createElement(
            'p',
            { className: 'py-3 text-[14px] leading-[1.65] text-[var(--gr-text-secondary)]' },
            '当前目标暂无待审变更；在路线图或副驾发起调优后，全部新增、调整与保留项将在此逐条核验并由你确认应用计划。',
          )
        : diffs.slice(0, 4).map((diff) =>
            createElement(
              'div',
              { key: diff.id, className: 'flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0' },
              createElement(
                'div',
                { className: 'min-w-0 flex-1' },
                createElement(
                  'div',
                  { className: 'flex items-center gap-2' },
                  createElement(
                    'span',
                    {
                      className: 'rounded-[6px] px-2 py-0.5 text-[13px] font-medium',
                      style: {
                        backgroundColor:
                          diff.operation === 'CREATE'
                            ? 'var(--gr-success-soft)'
                            : diff.operation === 'UPDATE'
                              ? 'var(--gr-warning-soft)'
                              : 'var(--gr-surface-subtle)',
                        color:
                          diff.operation === 'CREATE'
                            ? 'var(--gr-success)'
                            : diff.operation === 'UPDATE'
                              ? 'var(--gr-warning)'
                              : 'var(--gr-text-secondary)',
                      },
                    },
                    DIFF_OPERATION_LABELS[diff.operation] ?? diff.operation,
                  ),
                  createElement('span', { className: 'truncate text-[14px] font-medium text-[var(--gr-text)]' }, diff.title),
                ),
                createElement('p', { className: 'mt-1 truncate text-[13px] text-[var(--gr-text-secondary)]' }, diff.afterSummary),
              ),
              diff.targetTaskId && onOpenTask
                ? createElement(
                    'button',
                    {
                      type: 'button',
                      onClick: () => onOpenTask(diff.targetTaskId!),
                      className:
                        'shrink-0 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] px-3 py-1.5 text-[13px] font-medium text-[var(--gr-text-secondary)] hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)]',
                    },
                    '查看任务',
                  )
                : null,
            ),
          ),
    );
  };

  return createElement(
    'section',
    { 'aria-label': '排期推演与冲突诊断', className: '@container space-y-5' },
    createElement(
      'div',
      { className: 'flex flex-wrap items-end justify-between gap-3' },
      createElement(
        'div',
        { className: 'space-y-1' },
        createElement(
          'h2',
          { className: 'text-[20px] font-semibold leading-[1.25] tracking-[-0.02em] text-[var(--gr-text)]' },
          '排期推演与冲突诊断',
        ),
        createElement(
          'p',
          { className: 'text-[14px] text-[var(--gr-text-secondary)]' },
          activeGoal ? `当前目标：${activeGoal.title}` : '选择左侧能力模块查看排期推演详情',
        ),
      ),
      createElement(
        'div',
        { className: 'gr-v2-nums flex flex-wrap items-center gap-2 text-[13.5px] text-[var(--gr-text-muted)]' },
        createElement('span', null, `${tasks.length} 项任务 · 周负荷 ${metrics.loadPct}%`),
      ),
    ),
    createElement(
      'div',
      { className: 'grid grid-cols-1 gap-5 @3xl:grid-cols-12' },
      createElement(
        GlowCard,
        { glow: 'none', className: 'overflow-hidden rounded-[var(--gr-r-card)] @3xl:col-span-5' },
        createElement(
          'div',
          { className: 'divide-y divide-[var(--gr-border)]' },
          STUDIO_MODULES.map((mod) => {
            const active = mod.id === activeView;
            return createElement(
              'button',
              {
                key: mod.id,
                type: 'button',
                onClick: () => setActiveView(mod.id),
                'aria-pressed': active,
                className: `relative flex w-full items-start gap-3 px-5 py-3.5 text-left transition-colors ${
                  active ? 'bg-[var(--gr-nav-active)]' : 'hover:bg-[var(--gr-row-hover)]'
                }`,
              },
              createElement(
                'span',
                {
                  className: `gr-v2-mono mt-0.5 shrink-0 text-[13px] font-medium ${
                    active ? 'text-[var(--gr-accent-text)]' : 'text-[var(--gr-text-muted)]'
                  }`,
                },
                mod.index,
              ),
              createElement(
                'div',
                { className: 'min-w-0 flex-1' },
                createElement(
                  'div',
                  { className: 'flex items-center justify-between gap-2' },
                  createElement('span', { className: 'text-[14.5px] font-medium text-[var(--gr-text)]' }, mod.label),
                  createElement('span', { className: 'text-[13px] text-[var(--gr-text-muted)]' }, mod.tag),
                ),
                createElement(
                  'p',
                  { className: 'mt-1 line-clamp-2 text-[13px] leading-relaxed text-[var(--gr-text-secondary)]' },
                  mod.summary,
                ),
              ),
            );
          }),
        ),
      ),
      createElement(
        GlowCard,
        { glow: 'none', className: 'flex flex-col justify-between rounded-[var(--gr-r-card)] p-6 @3xl:col-span-7' },
        createElement(
          'div',
          { className: 'space-y-4' },
          createElement(
            'div',
            { className: 'flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gr-border)] pb-3.5' },
            createElement(
              'div',
              { className: 'flex items-center gap-2' },
              createElement(currentModule.icon, { className: 'h-4 w-4 text-[var(--gr-accent-text)]', strokeWidth: 1.5 }),
              createElement('h3', { className: 'text-[16px] font-semibold text-[var(--gr-text)]' }, currentModule.label),
            ),
            createElement('span', { className: 'text-[13px] text-[var(--gr-text-muted)]' }, currentModule.tag),
          ),
          createElement('p', { className: 'text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)]' }, currentModule.summary),
          renderPreviewStage(),
        ),
        createElement(
          'div',
          { className: 'mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--gr-border)] pt-3.5 text-[13px] text-[var(--gr-text-muted)]' },
          createElement('span', null, '所有方案调整均在预览中完成，经你确认应用计划后才生效。'),
          createElement(
            'span',
            { className: 'inline-flex items-center gap-1.5 text-[var(--gr-success)]' },
            createElement(CheckCircle2, { className: 'h-4 w-4', strokeWidth: 1.5 }),
            '先审后写保护',
          ),
        ),
      ),
    ),
  );
}

export function DefaultAgentHubPanel({
  activeGoal,
  goals,
  initialTab = 'cognitive',
  onOpenSimulator,
  onOpenTask,
}: AgentHubSlotProps): ReactElement {
  const [activeTab, setActiveTab] = useState<AgentHubTab>(initialTab);
  const [profile, setProfile] = useState<CognitiveProfileDto | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    let alive = true;
    void getCognitiveProfile()
      .then((res) => {
        if (alive) setProfile(res);
      })
      .catch(() => {
        // 离线或单测环境优雅降级
      });
    return () => {
      alive = false;
    };
  }, []);

  const currentModule = AGENT_HUB_MODULES.find((item) => item.id === activeTab) ?? AGENT_HUB_MODULES[0];

  const renderTabStage = (): ReactElement => {
    if (activeTab === 'cognitive') {
      const ratio = profile?.optimismRatio ?? 1.32;
      const completionPct = Math.round((profile?.completionRate30d ?? 0.78) * 100);
      const windows = profile?.goldenWindows?.length ? profile.goldenWindows : ['09:00-11:30', '19:30-21:30'];
      const candidates = profile?.frictionCandidates ?? [];
      return createElement(
        'div',
        { className: 'space-y-5' },
        createElement(
          'div',
          { className: 'grid grid-cols-1 gap-5 border-b border-[var(--gr-border)] pb-5 @lg:grid-cols-3' },
          createElement(
            'div',
            null,
            createElement('p', { className: 'text-[13px] text-[var(--gr-text-muted)]' }, '实际耗时系数'),
            createElement(
              'div',
              { className: 'mt-1.5 text-[24px] font-semibold leading-none tracking-[-0.03em] text-[var(--gr-text)]' },
              createElement(SlidingNumber, { value: ratio, decimals: 2, suffix: 'x' }),
            ),
            createElement('p', { className: 'mt-2 text-[13px] text-[var(--gr-text-secondary)]' }, '自动参与排期工时校准'),
          ),
          createElement(
            'div',
            null,
            createElement('p', { className: 'text-[13px] text-[var(--gr-text-muted)]' }, '近 30 天兑现率'),
            createElement(
              'div',
              { className: 'mt-1.5 text-[24px] font-semibold leading-none tracking-[-0.03em] text-[var(--gr-success)]' },
              createElement(SlidingNumber, { value: completionPct, suffix: '%' }),
            ),
            createElement(
              'p',
              { className: 'gr-v2-nums mt-2 text-[13px] text-[var(--gr-text-secondary)]' },
              `基于 ${profile?.sampleCount ?? 14} 条执行记录`,
            ),
          ),
          createElement(
            'div',
            null,
            createElement('p', { className: 'text-[13px] text-[var(--gr-text-muted)]' }, '高效专注时段'),
            createElement(
              'div',
              { className: 'mt-2 flex flex-wrap gap-1.5' },
              windows.map((win) =>
                createElement(
                  'span',
                  {
                    key: win,
                    className:
                      'gr-v2-mono rounded-[6px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-2.5 py-0.5 text-[13px] font-medium text-[var(--gr-text)]',
                  },
                  win,
                ),
              ),
            ),
            onOpenSimulator
              ? createElement(
                  'div',
                  { className: 'mt-3' },
                  createElement(
                    ObsidianAiButton,
                    {
                      type: 'button',
                      size: 'sm',
                      className: 'text-[13px]',
                      onClick: () => onOpenSimulator(activeGoal?.id),
                      icon: createElement(Sparkles, { className: 'h-4 w-4', strokeWidth: 1.5 }),
                    },
                    '带校准进入沙盘',
                  ),
                )
              : null,
          ),
        ),
        candidates.length > 0
          ? createElement(
              'div',
              { className: 'space-y-2' },
              createElement('p', { className: 'text-[13.5px] font-medium text-[var(--gr-text-muted)]' }, '容易拖延的任务'),
              createElement(
                'div',
                { className: 'divide-y divide-[var(--gr-border)]' },
                candidates.slice(0, 3).map((cand) =>
                  createElement(
                    'button',
                    {
                      key: cand.taskId,
                      type: 'button',
                      onClick: () => onOpenTask?.(cand.taskId),
                      className:
                        'flex w-full items-center justify-between gap-3 rounded-[var(--gr-r-control)] px-2.5 py-2.5 text-left transition-colors hover:bg-[var(--gr-row-hover)]',
                    },
                    createElement(
                      'div',
                      { className: 'min-w-0' },
                      createElement('p', { className: 'truncate text-[14px] font-medium text-[var(--gr-text)]' }, cand.title),
                      createElement('p', { className: 'mt-0.5 truncate text-[13px] text-[var(--gr-text-muted)]' }, cand.reason),
                    ),
                    createElement(ArrowUpRight, { className: 'h-4 w-4 shrink-0 text-[var(--gr-text-muted)]', strokeWidth: 1.5 }),
                  ),
                ),
              ),
            )
          : null,
      );
    }

    if (activeTab === 'memory') {
      const nodes = [
        { kind: '习惯', content: '工作日 20:00 后更适合 45 分钟以内的可闭环单测任务', confidence: '91%' },
        { kind: '偏好', content: '周负荷超过 85% 时优先顺延次要文档而非压缩核心实现', confidence: '88%' },
        { kind: '经验', content: '数据库迁移任务需预留 15 分钟验证回滚脚本', confidence: '85%' },
      ];
      return createElement(
        'div',
        { className: 'divide-y divide-[var(--gr-border)]' },
        nodes.map((node) =>
          createElement(
            'div',
            { key: node.content, className: 'flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0' },
            createElement(
              'div',
              { className: 'flex min-w-0 items-start gap-2.5' },
              createElement(
                'span',
                {
                  className:
                    'mt-0.5 shrink-0 rounded-[6px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-2 py-0.5 text-[13px] font-medium text-[var(--gr-text-secondary)]',
                },
                node.kind,
              ),
              createElement('p', { className: 'text-[14px] leading-[1.6] text-[var(--gr-text)]' }, node.content),
            ),
            createElement('span', { className: 'gr-v2-mono shrink-0 text-[13px] text-[var(--gr-text-muted)]' }, node.confidence),
          ),
        ),
      );
    }

    if (activeTab === 'skills') {
      const cards = [
        { title: '大任务自动切 5 分钟起步步', schedule: '每晚 22:00 复盘提炼', status: '已启用' },
        { title: '跨目标周负荷过载自动预警', schedule: '每天 08:30 晨间巡检', status: '已启用' },
        { title: '高专注黄金时段保护', schedule: '工作日 09:00 提醒', status: '已启用' },
      ];
      return createElement(
        'div',
        { className: 'divide-y divide-[var(--gr-border)]' },
        cards.map((card) =>
          createElement(
            'div',
            { key: card.title, className: 'flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0' },
            createElement(
              'div',
              { className: 'min-w-0' },
              createElement('p', { className: 'text-[14.5px] font-medium text-[var(--gr-text)]' }, card.title),
              createElement('p', { className: 'mt-0.5 text-[13px] text-[var(--gr-text-secondary)]' }, card.schedule),
            ),
            createElement(
              'span',
              {
                className:
                  'rounded-[6px] border border-[var(--gr-success-border)] bg-[var(--gr-success-soft)] px-2.5 py-0.5 text-[13px] font-medium text-[var(--gr-success)]',
              },
              card.status,
            ),
          ),
        ),
      );
    }

    if (activeTab === 'wechat') {
      return createElement(
        'div',
        { className: 'divide-y divide-[var(--gr-border)] text-[14px]' },
        createElement(
          'div',
          { className: 'py-3 first:pt-0' },
          createElement('p', { className: 'font-medium text-[var(--gr-text)]' }, '微信与手机推送 · 随时联动'),
          createElement(
            'p',
            { className: 'mt-1 leading-[1.65] text-[var(--gr-text-secondary)]' },
            '扫码或接入手机推送通道，即可在移动端查进度、接收临期提醒并口令确认排期调整。',
          ),
        ),
        createElement(
          'div',
          { className: 'py-3 last:pb-0' },
          createElement('p', { className: 'font-medium text-[var(--gr-success)]' }, '口令确认保护已开启'),
          createElement(
            'p',
            { className: 'mt-1 leading-[1.65] text-[var(--gr-text-secondary)]' },
            '移动端触发的任何排期调整都会先生成待审方案，经你明确确认后才会生效。',
          ),
        ),
      );
    }

    if (activeTab === 'mcp') {
      return createElement(
        'div',
        { className: 'space-y-3 text-[14px]' },
        createElement(
          'p',
          { className: 'leading-[1.65] text-[var(--gr-text-secondary)]' },
          '支持连接外部 AI 工具与个人访问令牌，安全读取你的今日重点、习惯画像与待审提案。',
        ),
        createElement(
          'div',
          { className: 'flex flex-wrap gap-2' },
          ['今日聚焦查询', '习惯耗时校准', '排期试算提案', '手机快捷捕获'].map((cap) =>
            createElement(
              'span',
              {
                key: cap,
                className:
                  'rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-3 py-1 text-[13px] text-[var(--gr-text)]',
              },
              cap,
            ),
          ),
        ),
      );
    }

    if (activeTab === 'telemetry') {
      const sources = [
        { name: '代码提交记录', desc: '提交动态自动归档到收件箱等待确认' },
        { name: '刷题完成记录', desc: '自动同步学习时长与题目进度' },
        { name: '卡片复习统计', desc: '对接学习目标的复习投入' },
        { name: '连接其他 AI', desc: '支持标准工具协议接入外部 AI 客户端' },
      ];
      return createElement(
        'div',
        { className: 'divide-y divide-[var(--gr-border)]' },
        sources.map((src) =>
          createElement(
            'div',
            { key: src.name, className: 'flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0' },
            createElement('span', { className: 'text-[14px] font-medium text-[var(--gr-text)]' }, src.name),
            createElement('span', { className: 'text-[13px] text-[var(--gr-text-secondary)]' }, src.desc),
          ),
        ),
      );
    }

    return createElement(
      'div',
      { className: 'flex flex-wrap items-center justify-between gap-3 py-1' },
      createElement(
        'div',
        { className: 'space-y-1' },
        createElement('p', { className: 'text-[14.5px] font-medium text-[var(--gr-text)]' }, '每日间隔复习队列'),
        createElement(
          'p',
          { className: 'text-[13.5px] text-[var(--gr-text-secondary)]' },
          `已关联 ${goals.length} 个活跃目标的知识点卡片，按熟悉度动态调度下次复习日。`,
        ),
      ),
      createElement(
        'span',
        {
          className:
            'rounded-[6px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-3 py-1 text-[13px] font-medium text-[var(--gr-text-secondary)]',
        },
        '遗忘曲线',
      ),
    );
  };

  return createElement(
    'section',
    { 'aria-label': '记忆与技能面板', className: '@container space-y-5' },
    createElement(
      'div',
      { className: 'flex flex-wrap items-end justify-between gap-3' },
      createElement(
        'div',
        { className: 'space-y-1' },
        createElement(
          'div',
          { className: 'flex items-center gap-2' },
          createElement(Activity, { className: 'h-4 w-4 text-[var(--gr-accent-text)]', strokeWidth: 1.5 }),
          createElement(
            'h2',
            { className: 'text-[20px] font-semibold leading-[1.2] tracking-[-0.02em] text-[var(--gr-text)]' },
            currentModule.label,
          ),
        ),
        createElement(
          'p',
          { className: 'gr-v2-nums text-[14px] text-[var(--gr-text-secondary)]' },
          `已关联 ${goals.length} 个活跃目标，持续沉淀你的习惯、方法卡与多端进展`,
        ),
      ),
    ),
    createElement(
      'div',
      { className: 'grid grid-cols-1 gap-5 @3xl:grid-cols-12' },
      createElement(
        GlowCard,
        { glow: 'none', className: 'overflow-hidden rounded-[var(--gr-r-card)] @3xl:col-span-5' },
        createElement(
          'div',
          { className: 'divide-y divide-[var(--gr-border)]' },
          AGENT_HUB_MODULES.map((mod) => {
            const active = mod.id === activeTab;
            return createElement(
              'button',
              {
                key: mod.id,
                type: 'button',
                onClick: () => setActiveTab(mod.id),
                'aria-pressed': active,
                className: `relative flex w-full items-start gap-3 px-5 py-3.5 text-left transition-colors ${
                  active ? 'bg-[var(--gr-nav-active)]' : 'hover:bg-[var(--gr-row-hover)]'
                }`,
              },
              createElement(
                'span',
                {
                  className: `gr-v2-mono mt-0.5 shrink-0 text-[13px] font-medium ${
                    active ? 'text-[var(--gr-accent-text)]' : 'text-[var(--gr-text-muted)]'
                  }`,
                },
                mod.index,
              ),
              createElement(
                'div',
                { className: 'min-w-0 flex-1' },
                createElement(
                  'div',
                  { className: 'flex items-center justify-between gap-2' },
                  createElement('span', { className: 'text-[14.5px] font-medium text-[var(--gr-text)]' }, mod.label),
                  createElement('span', { className: 'text-[13px] text-[var(--gr-text-muted)]' }, mod.tag),
                ),
                createElement(
                  'p',
                  { className: 'mt-1 line-clamp-2 text-[13px] leading-relaxed text-[var(--gr-text-secondary)]' },
                  mod.summary,
                ),
              ),
            );
          }),
        ),
      ),
      createElement(
        GlowCard,
        { glow: 'none', className: 'flex flex-col justify-between rounded-[var(--gr-r-card)] p-6 @3xl:col-span-7' },
        createElement(
          'div',
          { className: 'space-y-4' },
          createElement(
            'div',
            { className: 'flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gr-border)] pb-3.5' },
            createElement(
              'div',
              { className: 'flex items-center gap-2' },
              createElement(currentModule.icon, { className: 'h-4 w-4 text-[var(--gr-accent-text)]', strokeWidth: 1.5 }),
              createElement('h3', { className: 'text-[16px] font-semibold text-[var(--gr-text)]' }, currentModule.label),
            ),
            createElement('span', { className: 'text-[13px] text-[var(--gr-text-muted)]' }, currentModule.tag),
          ),
          createElement('p', { className: 'text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)]' }, currentModule.summary),
          renderTabStage(),
        ),
        createElement(
          'div',
          { className: 'mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--gr-border)] pt-3.5 text-[13px] text-[var(--gr-text-muted)]' },
          createElement('span', null, '所有记忆与外部进展均透明可见，支持随时修改或删除。'),
          createElement(
            'span',
            { className: 'inline-flex items-center gap-1.5 text-[var(--gr-text-secondary)]' },
            createElement(CheckCircle2, { className: 'h-4 w-4', strokeWidth: 1.5 }),
            '随时可控',
          ),
        ),
      ),
    ),
  );
}

/** 槽位 `knowledge-dojo` 降级面板：融合学习路线图谱与双人伴学播客预览 */
export function DefaultKnowledgeDojoPanel({
  activeGoal,
  tasks,
  dark,
  onOpenTask,
  onAskCopilot,
}: KnowledgeDojoSlotProps): ReactElement {
  const [mode, setMode] = useState<'preview' | 'roadmap'>('preview');

  const stages = useMemo(() => {
    const grouped = new Map<string, V2TaskItem[]>();
    for (const t of tasks) {
      const list = grouped.get(t.stageTitle) ?? [];
      list.push(t);
      grouped.set(t.stageTitle, list);
    }
    return Array.from(grouped.entries());
  }, [tasks]);

  const podcastLines = useMemo(() => {
    const goalName = activeGoal?.title ?? '当前推进目标';
    const firstTask = tasks.find((t) => t.status !== 'COMPLETED') ?? tasks[0];
    return [
      {
        speaker: '林深 · 主讲',
        tone: 'var(--gr-accent-text)',
        text: `今天我们围绕「${goalName}」做 3 分钟轻量复盘。当前共梳理 ${stages.length || 1} 个知识阶段，最值得先拿下的是「${firstTask?.title ?? '下一步核心行动'}」。`,
      },
      {
        speaker: '苏澄 · 追问',
        tone: 'var(--gr-ai)',
        text: firstTask
          ? `为什么先攻克这一步？如果卡住了，可以把它拆成 5 分钟起步动作，并同步生成间隔复习卡片，避免学完就忘。`
          : '先为目标补充 1–2 个里程碑任务，伴学工作室就能立刻生成专属播客讲稿与费曼抽查题。',
      },
    ];
  }, [activeGoal?.title, stages.length, tasks]);

  return createElement(
    'section',
    { 'aria-label': '伴学与播客工作室', className: 'flex h-full min-h-0 flex-col' },
    createElement(
      'div',
      {
        className:
          'flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--gr-border)] px-5 py-4 sm:px-8',
      },
      createElement(
        'div',
        { className: 'space-y-1' },
        createElement(
          'h1',
          { className: 'text-[28px] font-[650] leading-[1.2] tracking-[-0.025em] text-[var(--gr-text)]' },
          '伴学与播客',
        ),
        createElement(
          'p',
          { className: 'text-[14.5px] leading-[1.6] text-[var(--gr-text-secondary)]' },
          activeGoal
            ? `结合「${activeGoal.title}」自动串联知识图谱、双人中文讲稿与学习路线`
            : '选择一个目标后即可生成伴学播客讲稿与知识路线',
        ),
      ),
      createElement(
        'div',
        {
          role: 'tablist',
          'aria-label': '伴学视图切换',
          className:
            'inline-flex items-center gap-1 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-1',
        },
        createElement(
          'button',
          {
            type: 'button',
            role: 'tab',
            'aria-selected': mode === 'preview',
            onClick: () => setMode('preview'),
            className: `inline-flex h-8 items-center gap-1.5 rounded-[6px] px-3 text-[13.5px] font-medium transition-colors ${
              mode === 'preview'
                ? 'bg-[var(--gr-nav-active)] text-[var(--gr-text)]'
                : 'text-[var(--gr-text-secondary)] hover:text-[var(--gr-text)]'
            }`,
          },
          createElement(Headphones, { className: 'h-4 w-4', strokeWidth: 1.5 }),
          '伴学播客预览',
        ),
        createElement(
          'button',
          {
            type: 'button',
            role: 'tab',
            'aria-selected': mode === 'roadmap',
            onClick: () => setMode('roadmap'),
            className: `inline-flex h-8 items-center gap-1.5 rounded-[6px] px-3 text-[13.5px] font-medium transition-colors ${
              mode === 'roadmap'
                ? 'bg-[var(--gr-nav-active)] text-[var(--gr-text)]'
                : 'text-[var(--gr-text-secondary)] hover:text-[var(--gr-text)]'
            }`,
          },
          createElement(BookOpen, { className: 'h-4 w-4', strokeWidth: 1.5 }),
          '学习路线图谱',
        ),
      ),
    ),
    mode === 'roadmap' && activeGoal
      ? createElement(
          'div',
          { className: 'min-h-0 flex-1' },
          createElement(LearningRoutePanel, { goal: activeGoal, tasks, dark }),
        )
      : createElement(
          'div',
          { className: 'gr-v2-scroll gr-director-pad min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8' },
          createElement(
            'div',
            { className: '@container mx-auto grid max-w-[1160px] grid-cols-1 gap-5 @3xl:grid-cols-12' },
            createElement(
              GlowCard,
              { glow: 'none', className: 'space-y-4 rounded-[var(--gr-r-card)] p-6 @3xl:col-span-7' },
              createElement(
                'div',
                { className: 'flex items-center justify-between gap-2 border-b border-[var(--gr-border)] pb-3.5' },
                createElement(
                  'div',
                  { className: 'flex items-center gap-2' },
                  createElement(Headphones, { className: 'h-4 w-4 text-[var(--gr-accent-text)]', strokeWidth: 1.5 }),
                  createElement('h2', { className: 'text-[16px] font-semibold text-[var(--gr-text)]' }, '双人伴学播客讲稿'),
                ),
                createElement('span', { className: 'text-[13px] text-[var(--gr-text-muted)]' }, '依据真实进度生成'),
              ),
              createElement(
                'div',
                { className: 'space-y-3.5' },
                podcastLines.map((line) =>
                  createElement(
                    'div',
                    {
                      key: line.speaker,
                      className: 'rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-4',
                    },
                    createElement(
                      'p',
                      { className: 'text-[13px] font-semibold', style: { color: line.tone } },
                      line.speaker,
                    ),
                    createElement(
                      'p',
                      { className: 'mt-1.5 text-[14.5px] leading-[1.65] text-[var(--gr-text)]' },
                      line.text,
                    ),
                  ),
                ),
              ),
              onAskCopilot
                ? createElement(
                    'div',
                    { className: 'flex flex-wrap items-center gap-2.5 pt-1' },
                    createElement(
                      ObsidianAiButton,
                      {
                        type: 'button',
                        size: 'sm',
                        className: 'text-[13.5px]',
                        onClick: () =>
                          onAskCopilot(
                            `请围绕目标「${activeGoal?.title ?? '当前目标'}」为我出一道费曼理解抽查题，并帮我提炼 3 张复习卡片。`,
                          ),
                        icon: createElement(Sparkles, { className: 'h-4 w-4', strokeWidth: 1.5 }),
                      },
                      '发起费曼理解抽查',
                    ),
                  )
                : null,
            ),
            createElement(
              GlowCard,
              { glow: 'none', className: 'space-y-4 rounded-[var(--gr-r-card)] p-6 @3xl:col-span-5' },
              createElement(
                'div',
                { className: 'flex items-center justify-between gap-2 border-b border-[var(--gr-border)] pb-3.5' },
                createElement('h2', { className: 'text-[16px] font-semibold text-[var(--gr-text)]' }, '知识点与任务脉络'),
                createElement(
                  'button',
                  {
                    type: 'button',
                    onClick: () => setMode('roadmap'),
                    className: 'inline-flex items-center gap-1 text-[13px] font-medium text-[var(--gr-accent-text)] hover:underline',
                  },
                  '打开全图',
                  createElement(ArrowUpRight, { className: 'h-3.5 w-3.5', strokeWidth: 1.5 }),
                ),
              ),
              tasks.length === 0
                ? createElement(
                    'p',
                    { className: 'text-[14px] leading-[1.65] text-[var(--gr-text-secondary)]' },
                    '当前目标尚未拆解具体学习任务，切回「路线与日程」即可生成阶段任务。',
                  )
                : createElement(
                    'div',
                    { className: 'divide-y divide-[var(--gr-border)]' },
                    tasks.slice(0, 5).map((task) =>
                      createElement(
                        'button',
                        {
                          key: task.id,
                          type: 'button',
                          onClick: () => onOpenTask?.(task.id),
                          className:
                            'flex w-full items-center justify-between gap-3 py-3 text-left transition-colors hover:text-[var(--gr-accent-text)] first:pt-0 last:pb-0',
                        },
                        createElement(
                          'div',
                          { className: 'min-w-0' },
                          createElement('p', { className: 'truncate text-[14px] font-medium text-[var(--gr-text)]' }, task.title),
                          createElement(
                            'p',
                            { className: 'gr-v2-nums mt-0.5 text-[13px] text-[var(--gr-text-muted)]' },
                            `${task.stageTitle} · ${task.plannedMinutes} 分钟`,
                          ),
                        ),
                        createElement(ArrowUpRight, { className: 'h-4 w-4 shrink-0 text-[var(--gr-text-muted)]', strokeWidth: 1.5 }),
                      ),
                    ),
                  ),
            ),
          ),
        ),
  );
}

/** 槽位 `china-connectors` 降级预览面板 */
export function DefaultChinaConnectorsPanel({
  activeGoal,
  onOpenWechat,
  onAskCopilot,
}: ChinaConnectorsSlotProps): ReactElement {
  const items = [
    {
      title: 'B 站课程一键拆计划',
      tag: '无痛投喂',
      desc: '贴入课程链接即可解析分集目录，结合你的每周可用时间换算真实学习排期。',
      icon: Video,
      actionLabel: '在副驾体验拆课',
      onClick: () =>
        onAskCopilot?.(`请帮我把一门 B 站技术实战课按每周 300 分钟拆解到「${activeGoal?.title ?? '新学习目标'}」的阶段排期中。`),
    },
    {
      title: '网页文章智能剪藏',
      tag: '资料转任务',
      desc: '粘贴技术文档或学习长文，自动提炼可执行行动清单与间隔复习卡片。',
      icon: Globe,
      actionLabel: '提炼文章行动点',
      onClick: () => onAskCopilot?.('请帮我把一篇技术文档提炼成 3 个可执行子任务和 3 张间隔复习卡。'),
    },
    {
      title: '力扣中国与 Gitee 码云',
      tag: '进展自动汇总',
      desc: '拉取近期刷题与代码提交动态进入下方外部进展收件箱，由你确认后统一记入日志。',
      icon: Code2,
      actionLabel: '查看收件箱',
      onClick: () => {
        const el = document.querySelector('[data-section="import-telemetry"]');
        el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      },
    },
    {
      title: '多通道手机推送',
      tag: '即时触达',
      desc: '支持微信、企业微信、飞书、钉钉与手机推送，临期风险与晨间简报准时送达。',
      icon: Smartphone,
      actionLabel: '前往推送设置',
      onClick: () => onOpenWechat?.(),
    },
  ];

  return createElement(
    'section',
    { 'aria-label': '中国原生连接器', className: 'space-y-4' },
    createElement(
      'div',
      { className: 'flex flex-wrap items-end justify-between gap-2' },
      createElement(
        'div',
        { className: 'space-y-1' },
        createElement('h2', { className: 'text-[20px] font-semibold tracking-[-0.02em] text-[var(--gr-text)]' }, '现实世界导入与连接器'),
        createElement(
          'p',
          { className: 'text-[14px] text-[var(--gr-text-secondary)]' },
          '把课程、网页、刷题与代码提交汇入计划，所有变更先确认再入账。',
        ),
      ),
    ),
    createElement(
      'div',
      { className: 'grid grid-cols-1 gap-4 @xl:grid-cols-2' },
      items.map((item) =>
        createElement(
          GlowCard,
          { key: item.title, glow: 'none', className: 'flex flex-col justify-between rounded-[var(--gr-r-card)] p-5' },
          createElement(
            'div',
            { className: 'space-y-2.5' },
            createElement(
              'div',
              { className: 'flex items-center justify-between gap-2' },
              createElement(
                'div',
                { className: 'flex items-center gap-2' },
                createElement(item.icon, { className: 'h-4 w-4 text-[var(--gr-accent-text)]', strokeWidth: 1.5 }),
                createElement('h3', { className: 'text-[15px] font-semibold text-[var(--gr-text)]' }, item.title),
              ),
              createElement(
                'span',
                { className: 'rounded-[6px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[13px] text-[var(--gr-text-secondary)]' },
                item.tag,
              ),
            ),
            createElement('p', { className: 'text-[14px] leading-[1.6] text-[var(--gr-text-secondary)]' }, item.desc),
          ),
          createElement(
            'div',
            { className: 'mt-4 flex justify-end' },
            createElement(
              'button',
              {
                type: 'button',
                onClick: item.onClick,
                className:
                  'inline-flex items-center gap-1 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[13px] font-medium text-[var(--gr-text)] transition-colors hover:border-[var(--gr-border-strong)]',
              },
              item.actionLabel,
              createElement(ArrowUpRight, { className: 'h-3.5 w-3.5', strokeWidth: 1.5 }),
            ),
          ),
        ),
      ),
    ),
  );
}

/** 槽位 `doc-vault` 降级预览面板 */
export function DefaultDocVaultPanel({ activeGoal, onAskCopilot }: DocVaultSlotProps): ReactElement {
  const cards = [
    {
      title: '文档拖拽秒变计划',
      desc: '导入开题报告、课程大纲或学习笔记（.docx / .md / .txt），自动解析章节目录并生成阶段排期与闪卡。',
      icon: FileText,
    },
    {
      title: '本地双链笔记与思源导出',
      desc: '一键打包双链 Markdown 笔记、个人方法卡与进度甘特图，学习资产完全归你本地掌控。',
      icon: FolderArchive,
    },
    {
      title: '中国法定节假日调休感知',
      desc: '自动识别法定节假日与周末调休上班日，提前避开假期排期冲突并预留缓冲。',
      icon: CalendarCheck2,
    },
  ];

  return createElement(
    'section',
    { 'aria-label': '文档拆计划与知识库同步', className: 'space-y-4' },
    createElement(
      'div',
      { className: 'flex flex-wrap items-center justify-between gap-3' },
      createElement(
        'div',
        { className: 'space-y-1' },
        createElement('h2', { className: 'text-[20px] font-semibold tracking-[-0.02em] text-[var(--gr-text)]' }, '文档拆计划与本地知识库'),
        createElement(
          'p',
          { className: 'text-[14px] text-[var(--gr-text-secondary)]' },
          '把现有文档快速转化为可执行路线，或将全部目标与方法卡导出至本地笔记库。',
        ),
      ),
      onAskCopilot
        ? createElement(
            ObsidianAiButton,
            {
              type: 'button',
              size: 'sm',
              className: 'text-[13.5px]',
              onClick: () =>
                onAskCopilot(
                  `请帮我把目标「${activeGoal?.title ?? '当前目标'}」整理成一份带阶段任务清单的 Markdown 总结大纲。`,
                ),
              icon: createElement(Sparkles, { className: 'h-4 w-4', strokeWidth: 1.5 }),
            },
            '生成 Markdown 计划大纲',
          )
        : null,
    ),
    createElement(
      'div',
      { className: 'grid grid-cols-1 gap-4 @2xl:grid-cols-3' },
      cards.map((card) =>
        createElement(
          GlowCard,
          { key: card.title, glow: 'none', className: 'space-y-2.5 rounded-[var(--gr-r-card)] p-5' },
          createElement(
            'div',
            { className: 'flex items-center gap-2' },
            createElement(card.icon, { className: 'h-4 w-4 text-[var(--gr-ai)]', strokeWidth: 1.5 }),
            createElement('h3', { className: 'text-[15px] font-semibold text-[var(--gr-text)]' }, card.title),
          ),
          createElement('p', { className: 'text-[14px] leading-[1.6] text-[var(--gr-text-secondary)]' }, card.desc),
        ),
      ),
    ),
  );
}

let currentRegistry: WorkspaceSlotRegistry = {
  agentHomeStageSlot: null,
  glassboxStudioSlot: DefaultGlassboxStudioPanel,
  agentHubSlot: DefaultAgentHubPanel,
  knowledgeDojoSlot: DefaultKnowledgeDojoPanel,
  chinaConnectorsSlot: DefaultChinaConnectorsPanel,
  docVaultSlot: DefaultDocVaultPanel,
  isAgentHomeStageMounted: false,
  isGlassboxMounted: false,
  isAgentHubMounted: false,
  isKnowledgeDojoMounted: false,
  isChinaConnectorsMounted: false,
  isDocVaultMounted: false,
};

const listeners = new Set<() => void>();

function notifyListeners(): void {
  listeners.forEach((listener) => listener());
}

/** 槽位 `agent-home-stage`：注册个人助手旗舰首页组件（F7） */
export function registerAgentHomeStageSlot(component: AgentHomeStageSlotComponent): void {
  currentRegistry = {
    ...currentRegistry,
    agentHomeStageSlot: component,
    isAgentHomeStageMounted: true,
  };
  notifyListeners();
}

/** 槽位 `glassbox-studio`：注册排期推演与变更工作室（F2） */
export function registerGlassboxStudioSlot(component: GlassboxStudioSlotComponent): void {
  currentRegistry = {
    ...currentRegistry,
    glassboxStudioSlot: component,
    isGlassboxMounted: true,
  };
  notifyListeners();
}

/** 槽位 `agent-hub`：注册记忆、方法卡、微信与开放 MCP 模块（F3） */
export function registerAgentHubSlot(component: AgentHubSlotComponent): void {
  currentRegistry = {
    ...currentRegistry,
    agentHubSlot: component,
    isAgentHubMounted: true,
  };
  notifyListeners();
}

/** 槽位 `knowledge-dojo`：注册伴学图谱与双人播客工作室（F8） */
export function registerKnowledgeDojoSlot(component: KnowledgeDojoSlotComponent): void {
  currentRegistry = {
    ...currentRegistry,
    knowledgeDojoSlot: component,
    isKnowledgeDojoMounted: true,
  };
  notifyListeners();
}

/** 槽位 `china-connectors`：注册中国原生连接器与多通道推送（F10） */
export function registerChinaConnectorsSlot(component: ChinaConnectorsSlotComponent): void {
  currentRegistry = {
    ...currentRegistry,
    chinaConnectorsSlot: component,
    isChinaConnectorsMounted: true,
  };
  notifyListeners();
}

/** 槽位 `doc-vault`：注册文档秒变计划与知识库导出（F11） */
export function registerDocVaultSlot(component: DocVaultSlotComponent): void {
  currentRegistry = {
    ...currentRegistry,
    docVaultSlot: component,
    isDocVaultMounted: true,
  };
  notifyListeners();
}

/** 重置全部槽位到默认降级面板（用于单测或热重载） */
export function resetSlotRegistry(): void {
  currentRegistry = {
    agentHomeStageSlot: null,
    glassboxStudioSlot: DefaultGlassboxStudioPanel,
    agentHubSlot: DefaultAgentHubPanel,
    knowledgeDojoSlot: DefaultKnowledgeDojoPanel,
    chinaConnectorsSlot: DefaultChinaConnectorsPanel,
    docVaultSlot: DefaultDocVaultPanel,
    isAgentHomeStageMounted: false,
    isGlassboxMounted: false,
    isAgentHubMounted: false,
    isKnowledgeDojoMounted: false,
    isChinaConnectorsMounted: false,
    isDocVaultMounted: false,
  };
  notifyListeners();
}

/** 读取当前槽位快照（配合 React `useSyncExternalStore`） */
export function getSlotRegistry(): WorkspaceSlotRegistry {
  return currentRegistry;
}

/** 订阅槽位注册变更 */
export function subscribeSlotRegistry(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
