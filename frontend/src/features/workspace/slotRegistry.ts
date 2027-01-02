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
  BookOpenCheck,
  Brain,
  CheckCircle2,
  GitCompare,
  History,
  Lock,
  MessageCircle,
  Network,
  Radar,
  Share2,
  ShieldAlert,
  Sliders,
  Sparkles,
} from 'lucide-react';
import { getCognitiveProfile } from '../../api/client';
import type { CognitiveProfileDto } from '../../api/types20';
import { GlowCard, ObsidianAiButton, SlidingNumber } from '../../shared/motion/Primitives';
import type { V2GoalSummary, V2ProposalItem, V2TaskItem } from './demoData';
import type { GoalRouteCustomEvent } from '../glassbox/types';

export type GlassboxStudioView = 'sandbox' | 'mus' | 'topology' | 'timeline' | 'diff';
export type AgentHubTab = 'cognitive' | 'memory' | 'skills' | 'wechat' | 'telemetry' | 'sm2' | 'mcp';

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

export type GlassboxStudioSlotComponent = ComponentType<GlassboxStudioSlotProps>;
export type AgentHubSlotComponent = ComponentType<AgentHubSlotProps>;

export interface WorkspaceSlotRegistry {
  glassboxStudioSlot: GlassboxStudioSlotComponent;
  agentHubSlot: AgentHubSlotComponent;
  isGlassboxMounted: boolean;
  isAgentHubMounted: boolean;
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
    label: '我的方法卡',
    tag: '偏好记忆',
    summary: '按习惯、偏好与复盘经验沉淀你的个人方法卡，支持随时编辑或彻底忘记。',
    icon: Share2,
  },
  {
    id: 'wechat',
    index: '03',
    label: '微信助手',
    tag: '消息联动',
    summary: '随时通过微信查进度、收提醒并口令确认排期，支持本地模拟器体验。',
    icon: MessageCircle,
  },
  {
    id: 'telemetry',
    index: '04',
    label: '外部进展收件箱',
    tag: '连接其他 AI',
    summary: '汇总来自代码提交、刷题、笔记与其他 AI 工具的进展记录，确认后再入账。',
    icon: Radar,
  },
  {
    id: 'sm2',
    index: '05',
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
        { className: 'divide-y divide-[var(--gr-border)] @xl:grid @xl:grid-cols-3 @xl:divide-x @xl:divide-y-0 rounded-[var(--gr-r-card)] border border-[var(--gr-border)] overflow-hidden' },
        variants.map((variant) => {
          const isPicked = selectedVariant === variant.key;
          return createElement(
            'button',
            {
              key: variant.key,
              type: 'button',
              onClick: () => setSelectedVariant(variant.key),
              className: `w-full p-4 text-left transition-colors ${
                isPicked ? 'bg-[var(--gr-nav-active)]' : 'bg-transparent hover:bg-[var(--gr-row-hover)]'
              }`,
            },
            createElement(
              'div',
              { className: 'flex items-center justify-between gap-2' },
              createElement('span', { className: 'text-[13px] font-medium text-[var(--gr-text)]' }, variant.label),
              createElement(
                'span',
                {
                  className: `text-[11px] ${
                    isPicked ? 'font-medium text-[var(--gr-text)]' : 'text-[var(--gr-text-muted)]'
                  }`,
                },
                variant.risk,
              ),
            ),
            createElement(
              'div',
              { className: 'mt-3 flex items-baseline gap-1.5 text-[24px] font-semibold tracking-[-0.03em] text-[var(--gr-text)]' },
              createElement(SlidingNumber, { value: variant.ratio, suffix: '%' }),
              createElement('span', { className: 'text-[11px] font-normal text-[var(--gr-text-muted)]' }, '峰值周负荷'),
            ),
            createElement(
              'p',
              { className: 'gr-v2-nums mt-1.5 text-[12px] text-[var(--gr-text-secondary)]' },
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
          { className: 'flex flex-wrap items-center justify-between gap-2 rounded-[var(--gr-r-control)] border border-[var(--gr-warning-border)] bg-[var(--gr-warning-soft)] px-3.5 py-2.5 text-[12.5px] text-[var(--gr-warning)]' },
          createElement(
            'span',
            { className: 'font-medium' },
            metrics.blockedOrOverdue.length > 0
              ? `发现 ${metrics.blockedOrOverdue.length} 项受阻或逾期高风险约束，可点开任务拆解微步`
              : '当前目标排期约束全部满足，暂无冲突',
          ),
          createElement('span', { className: 'text-[11px]' }, '冲突诊断'),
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
                    className: 'flex w-full items-center justify-between gap-3 rounded-[var(--gr-r-control)] px-2 py-2.5 text-left transition-colors hover:bg-[var(--gr-row-hover)]',
                  },
                  createElement(
                    'div',
                    { className: 'min-w-0' },
                    createElement('p', { className: 'truncate text-[13px] font-medium text-[var(--gr-text)]' }, task.title),
                    createElement(
                      'p',
                      { className: 'gr-v2-nums mt-0.5 text-[11.5px] text-[var(--gr-text-muted)]' },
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
        { key: 'snapshot', idx: '01', label: '读取当前进度', meta: activeGoal?.sourceVersion ?? 'v1', tone: 'var(--gr-success)' },
        { key: 'memory', idx: '02', label: '个人习惯校准', meta: '耗时修正', tone: 'var(--gr-text-secondary)' },
        { key: 'draft', idx: '03', label: '生成初步草案', meta: '任务拆解', tone: 'var(--gr-text-secondary)' },
        { key: 'cpsat', idx: '04', label: '时间约束排布', meta: '零冲突', tone: 'var(--gr-success)' },
        { key: 'critic', idx: '05', label: '可行性复核', meta: '多维检验', tone: 'var(--gr-warning)' },
        { key: 'proposal', idx: '06', label: '等待你的确认', meta: `${proposal?.diffs.length ?? 0} 项变更`, tone: 'var(--gr-success)' },
      ];
      return createElement(
        'div',
        { className: 'grid grid-cols-2 gap-x-4 gap-y-3 @xl:grid-cols-3' },
        stages.map((step) =>
          createElement(
            'div',
            { key: step.key, className: 'flex items-center justify-between gap-2 border-b border-[var(--gr-border)] pb-2.5' },
            createElement(
              'div',
              { className: 'flex min-w-0 items-center gap-2' },
              createElement('span', { className: 'gr-v2-mono text-[10.5px] text-[var(--gr-text-muted)]' }, step.idx),
              createElement('span', { className: 'h-1.5 w-1.5 shrink-0 rounded-full', style: { backgroundColor: step.tone } }),
              createElement('span', { className: 'truncate text-[12.5px] font-medium text-[var(--gr-text)]' }, step.label),
            ),
            createElement('span', { className: 'shrink-0 text-[11px] text-[var(--gr-text-muted)]' }, step.meta),
          ),
        ),
      );
    }

    if (activeView === 'timeline') {
      const frames = [
        { rev: 'v1', label: '初始路线蓝图确认', actor: '已确认', keepCount: 0 },
        { rev: 'v4', label: '受阻节点顺延与节奏调整', actor: '已确认', keepCount: Math.max(1, metrics.completed - 1) },
        { rev: activeGoal?.sourceVersion ?? 'v7', label: '当前最新排期版本', actor: '当前版本', keepCount: metrics.completed },
      ];
      return createElement(
        'div',
        { className: 'divide-y divide-[var(--gr-border)]' },
        frames.map((frame) =>
          createElement(
            'div',
            { key: frame.rev, className: 'flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0' },
            createElement(
              'div',
              { className: 'flex items-center gap-3' },
              createElement('span', { className: 'gr-v2-mono rounded-[6px] bg-[var(--gr-surface-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--gr-text-secondary)]' }, frame.rev),
              createElement('span', { className: 'text-[13px] font-medium text-[var(--gr-text)]' }, frame.label),
            ),
            createElement(
              'div',
              { className: 'flex items-center gap-3 text-[11.5px]' },
              createElement(
                'span',
                { className: 'inline-flex items-center gap-1 text-[var(--gr-success)]' },
                createElement(Lock, { className: 'h-3 w-3', strokeWidth: 1.5 }),
                `保留已完成 ${frame.keepCount} 项`,
              ),
              createElement('span', { className: 'text-[11px] text-[var(--gr-text-muted)]' }, frame.actor),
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
            { className: 'py-3 text-[12.5px] text-[var(--gr-text-secondary)]' },
            '当前目标暂无待审变更；在路线图或副驾发起调优后，全部新增、调整与保留项将在此逐条核验并由你确认应用计划。',
          )
        : diffs.slice(0, 4).map((diff) =>
            createElement(
              'div',
              { key: diff.id, className: 'flex flex-wrap items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0' },
              createElement(
                'div',
                { className: 'min-w-0 flex-1' },
                createElement(
                  'div',
                  { className: 'flex items-center gap-2' },
                  createElement(
                    'span',
                    {
                      className: 'rounded-[6px] px-1.5 py-0.5 text-[10.5px] font-medium',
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
                              : 'var(--gr-text-muted)',
                      },
                    },
                    DIFF_OPERATION_LABELS[diff.operation] ?? diff.operation,
                  ),
                  createElement('span', { className: 'truncate text-[13px] font-medium text-[var(--gr-text)]' }, diff.title),
                ),
                createElement('p', { className: 'mt-0.5 truncate text-[12px] text-[var(--gr-text-secondary)]' }, diff.afterSummary),
              ),
              diff.targetTaskId && onOpenTask
                ? createElement(
                    'button',
                    {
                      type: 'button',
                      onClick: () => onOpenTask(diff.targetTaskId!),
                      className: 'shrink-0 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--gr-text-secondary)] hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)]',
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
    { 'aria-label': '排期推演与冲突诊断', className: '@container space-y-4' },
    createElement(
      'div',
      { className: 'flex flex-wrap items-end justify-between gap-3' },
      createElement(
        'div',
        { className: 'space-y-1' },
        createElement(
          'h2',
          { className: 'text-[18px] font-semibold leading-[1.2] tracking-[-0.02em] text-[var(--gr-text)]' },
          '排期推演与冲突诊断',
        ),
        createElement(
          'p',
          { className: 'text-[12.5px] text-[var(--gr-text-secondary)]' },
          activeGoal ? `当前目标：${activeGoal.title}` : '选择左侧能力模块查看排期推演详情',
        ),
      ),
      createElement(
        'div',
        { className: 'gr-v2-nums flex flex-wrap items-center gap-2 text-[12px] text-[var(--gr-text-muted)]' },
        createElement('span', null, `${tasks.length} 项任务 · 周负荷 ${metrics.loadPct}%`),
      ),
    ),
    createElement(
      'div',
      { className: 'grid grid-cols-1 gap-4 @3xl:grid-cols-12' },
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
                className: `relative flex w-full items-start gap-3 px-4 py-3 text-left transition-colors ${
                  active ? 'bg-[var(--gr-nav-active)]' : 'hover:bg-[var(--gr-row-hover)]'
                }`,
              },
              createElement(
                'span',
                {
                  className: `gr-v2-mono mt-0.5 shrink-0 text-[11px] font-medium ${
                    active ? 'text-[var(--gr-text)]' : 'text-[var(--gr-text-muted)]'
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
                  createElement('span', { className: 'text-[13px] font-medium text-[var(--gr-text)]' }, mod.label),
                  createElement('span', { className: 'text-[11px] text-[var(--gr-text-muted)]' }, mod.tag),
                ),
                createElement(
                  'p',
                  { className: 'mt-0.5 line-clamp-1 text-[12px] text-[var(--gr-text-secondary)]' },
                  mod.summary,
                ),
              ),
            );
          }),
        ),
      ),
      createElement(
        GlowCard,
        { glow: 'none', className: 'flex flex-col justify-between rounded-[var(--gr-r-card)] p-5 @3xl:col-span-7' },
        createElement(
          'div',
          { className: 'space-y-4' },
          createElement(
            'div',
            { className: 'flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gr-border)] pb-3' },
            createElement(
              'div',
              { className: 'flex items-center gap-2' },
              createElement(currentModule.icon, { className: 'h-4 w-4 text-[var(--gr-text-secondary)]', strokeWidth: 1.5 }),
              createElement('h3', { className: 'text-[14.5px] font-semibold text-[var(--gr-text)]' }, currentModule.label),
            ),
            createElement('span', { className: 'text-[11.5px] text-[var(--gr-text-muted)]' }, currentModule.tag),
          ),
          createElement('p', { className: 'text-[13px] leading-relaxed text-[var(--gr-text-secondary)]' }, currentModule.summary),
          renderPreviewStage(),
        ),
        createElement(
          'div',
          { className: 'mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--gr-border)] pt-3 text-[12px] text-[var(--gr-text-muted)]' },
          createElement('span', null, '所有方案调整均在预览中完成，经你确认应用计划后才生效。'),
          createElement(
            'span',
            { className: 'inline-flex items-center gap-1 text-[var(--gr-success)]' },
            createElement(CheckCircle2, { className: 'h-3.5 w-3.5', strokeWidth: 1.5 }),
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
        { className: 'space-y-4' },
        createElement(
          'div',
          { className: 'grid grid-cols-1 gap-4 border-b border-[var(--gr-border)] pb-4 @lg:grid-cols-3' },
          createElement(
            'div',
            null,
            createElement('p', { className: 'text-[12px] text-[var(--gr-text-muted)]' }, '实际耗时系数'),
            createElement(
              'div',
              { className: 'mt-1.5 text-[24px] font-semibold leading-none tracking-[-0.03em] text-[var(--gr-text)]' },
              createElement(SlidingNumber, { value: ratio, decimals: 2, suffix: 'x' }),
            ),
            createElement('p', { className: 'mt-1.5 text-[11.5px] text-[var(--gr-text-secondary)]' }, '自动参与排期工时校准'),
          ),
          createElement(
            'div',
            null,
            createElement('p', { className: 'text-[12px] text-[var(--gr-text-muted)]' }, '近 30 天兑现率'),
            createElement(
              'div',
              { className: 'mt-1.5 text-[24px] font-semibold leading-none tracking-[-0.03em] text-[var(--gr-success)]' },
              createElement(SlidingNumber, { value: completionPct, suffix: '%' }),
            ),
            createElement(
              'p',
              { className: 'gr-v2-nums mt-1.5 text-[11.5px] text-[var(--gr-text-secondary)]' },
              `基于 ${profile?.sampleCount ?? 14} 条执行记录`,
            ),
          ),
          createElement(
            'div',
            null,
            createElement('p', { className: 'text-[12px] text-[var(--gr-text-muted)]' }, '高效专注时段'),
            createElement(
              'div',
              { className: 'mt-2 flex flex-wrap gap-1.5' },
              windows.map((win) =>
                createElement(
                  'span',
                  {
                    key: win,
                    className: 'gr-v2-mono rounded-[6px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--gr-text)]',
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
                      onClick: () => onOpenSimulator(activeGoal?.id),
                      icon: createElement(Sparkles, { className: 'h-3.5 w-3.5', strokeWidth: 1.5 }),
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
              { className: 'space-y-1.5' },
              createElement('p', { className: 'text-[12px] font-medium text-[var(--gr-text-muted)]' }, '容易拖延的任务'),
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
                      className: 'flex w-full items-center justify-between gap-3 rounded-[var(--gr-r-control)] px-2 py-2 text-left transition-colors hover:bg-[var(--gr-row-hover)]',
                    },
                    createElement(
                      'div',
                      { className: 'min-w-0' },
                      createElement('p', { className: 'truncate text-[13px] font-medium text-[var(--gr-text)]' }, cand.title),
                      createElement('p', { className: 'mt-0.5 truncate text-[11.5px] text-[var(--gr-text-muted)]' }, cand.reason),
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
            { key: node.content, className: 'flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0' },
            createElement(
              'div',
              { className: 'flex min-w-0 items-start gap-2.5' },
              createElement('span', { className: 'mt-0.5 shrink-0 rounded-[6px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--gr-text-secondary)]' }, node.kind),
              createElement('p', { className: 'text-[12.5px] leading-relaxed text-[var(--gr-text)]' }, node.content),
            ),
            createElement('span', { className: 'gr-v2-mono shrink-0 text-[11px] text-[var(--gr-text-muted)]' }, node.confidence),
          ),
        ),
      );
    }

    if (activeTab === 'wechat') {
      return createElement(
        'div',
        { className: 'divide-y divide-[var(--gr-border)] text-[12.5px]' },
        createElement(
          'div',
          { className: 'py-2.5 first:pt-0' },
          createElement('p', { className: 'font-medium text-[var(--gr-text)]' }, '个人微信助手 · 扫码绑定与本地模拟'),
          createElement('p', { className: 'mt-1 text-[var(--gr-text-secondary)]' }, '扫码即可接收日程提醒与进度问答，离线时可直接用本地模拟对话体验。'),
        ),
        createElement(
          'div',
          { className: 'py-2.5 last:pb-0' },
          createElement('p', { className: 'font-medium text-[var(--gr-success)]' }, '口令确认保护已开启'),
          createElement('p', { className: 'mt-1 text-[var(--gr-text-secondary)]' }, '微信端触发的任何排期调整均先生成待审草案，回复「确认执行」后才会生效。'),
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
            { key: src.name, className: 'flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0' },
            createElement('span', { className: 'text-[13px] font-medium text-[var(--gr-text)]' }, src.name),
            createElement('span', { className: 'text-[12px] text-[var(--gr-text-muted)]' }, src.desc),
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
        createElement('p', { className: 'text-[13.5px] font-medium text-[var(--gr-text)]' }, '每日间隔复习队列'),
        createElement('p', { className: 'text-[12.5px] text-[var(--gr-text-secondary)]' }, `已关联 ${goals.length} 个活跃目标的知识点卡片，按熟悉度动态调度下次复习日。`),
      ),
      createElement('span', { className: 'gr-v2-mono rounded-[6px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--gr-text-secondary)]' }, '遗忘曲线'),
    );
  };

  return createElement(
    'section',
    { 'aria-label': '个人副脑', className: '@container space-y-4' },
    createElement(
      'div',
      { className: 'flex flex-wrap items-end justify-between gap-3' },
      createElement(
        'div',
        { className: 'space-y-1' },
        createElement(
          'div',
          { className: 'flex items-center gap-2' },
          createElement(Activity, { className: 'h-4 w-4 text-[var(--gr-text-secondary)]', strokeWidth: 1.5 }),
          createElement(
            'h2',
            { className: 'text-[20px] font-semibold leading-[1.15] tracking-[-0.02em] text-[var(--gr-text)]' },
            '个人副脑',
          ),
        ),
        createElement(
          'p',
          { className: 'gr-v2-nums text-[12.5px] text-[var(--gr-text-secondary)]' },
          `已关联 ${goals.length} 个活跃目标，持续沉淀你的习惯、方法卡与外部进展`,
        ),
      ),
    ),
    createElement(
      'div',
      { className: 'grid grid-cols-1 gap-4 @3xl:grid-cols-12' },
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
                className: `relative flex w-full items-start gap-3 px-4 py-3 text-left transition-colors ${
                  active ? 'bg-[var(--gr-nav-active)]' : 'hover:bg-[var(--gr-row-hover)]'
                }`,
              },
              createElement(
                'span',
                {
                  className: `gr-v2-mono mt-0.5 shrink-0 text-[11px] font-medium ${
                    active ? 'text-[var(--gr-text)]' : 'text-[var(--gr-text-muted)]'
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
                  createElement('span', { className: 'text-[13px] font-medium text-[var(--gr-text)]' }, mod.label),
                  createElement('span', { className: 'text-[11px] text-[var(--gr-text-muted)]' }, mod.tag),
                ),
                createElement(
                  'p',
                  { className: 'mt-0.5 line-clamp-1 text-[12px] text-[var(--gr-text-secondary)]' },
                  mod.summary,
                ),
              ),
            );
          }),
        ),
      ),
      createElement(
        GlowCard,
        { glow: 'none', className: 'flex flex-col justify-between rounded-[var(--gr-r-card)] p-5 @3xl:col-span-7' },
        createElement(
          'div',
          { className: 'space-y-4' },
          createElement(
            'div',
            { className: 'flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gr-border)] pb-3' },
            createElement(
              'div',
              { className: 'flex items-center gap-2' },
              createElement(currentModule.icon, { className: 'h-4 w-4 text-[var(--gr-text-secondary)]', strokeWidth: 1.5 }),
              createElement('h3', { className: 'text-[14.5px] font-semibold text-[var(--gr-text)]' }, currentModule.label),
            ),
            createElement('span', { className: 'text-[11.5px] text-[var(--gr-text-muted)]' }, currentModule.tag),
          ),
          createElement('p', { className: 'text-[13px] leading-relaxed text-[var(--gr-text-secondary)]' }, currentModule.summary),
          renderTabStage(),
        ),
        createElement(
          'div',
          { className: 'mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--gr-border)] pt-3 text-[12px] text-[var(--gr-text-muted)]' },
          createElement('span', null, '所有记忆与外部进展均透明可见，支持随时修改或删除。'),
          createElement(
            'span',
            { className: 'inline-flex items-center gap-1 text-[var(--gr-text-secondary)]' },
            createElement(CheckCircle2, { className: 'h-3.5 w-3.5', strokeWidth: 1.5 }),
            '随时可控',
          ),
        ),
      ),
    ),
  );
}

let currentRegistry: WorkspaceSlotRegistry = {
  glassboxStudioSlot: DefaultGlassboxStudioPanel,
  agentHubSlot: DefaultAgentHubPanel,
  isGlassboxMounted: false,
  isAgentHubMounted: false,
};

const listeners = new Set<() => void>();

function notifyListeners(): void {
  listeners.forEach((listener) => listener());
}

/** 供排期沙盘专业模块在初始化时零冲突注册真实组件 */
export function registerGlassboxStudioSlot(component: GlassboxStudioSlotComponent): void {
  currentRegistry = {
    ...currentRegistry,
    glassboxStudioSlot: component,
    isGlassboxMounted: true,
  };
  notifyListeners();
}

/** 供个人副脑专业模块在初始化时零冲突注册真实组件 */
export function registerAgentHubSlot(component: AgentHubSlotComponent): void {
  currentRegistry = {
    ...currentRegistry,
    agentHubSlot: component,
    isAgentHubMounted: true,
  };
  notifyListeners();
}

/** 重置槽位到默认精简面板（用于单测或热重载） */
export function resetSlotRegistry(): void {
  currentRegistry = {
    glassboxStudioSlot: DefaultGlassboxStudioPanel,
    agentHubSlot: DefaultAgentHubPanel,
    isGlassboxMounted: false,
    isAgentHubMounted: false,
  };
  notifyListeners();
}

/** 读取当前槽位快照（支持配合 React `useSyncExternalStore`） */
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
