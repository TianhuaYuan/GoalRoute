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
  Cpu,
  GitCompare,
  History,
  Layers,
  Lock,
  MessageCircle,
  Network,
  Plug,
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
export type AgentHubTab = 'cognitive' | 'memory' | 'wechat' | 'telemetry' | 'sm2';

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
  glow: 'cyan' | 'ai' | 'amber' | 'emerald';
  icon: typeof Sliders;
}

const GLASSBOX_MODULES: ModuleSpec<GlassboxStudioView>[] = [
  {
    id: 'sandbox',
    index: '01',
    label: '帕累托沙盘',
    tag: 'CP-SAT',
    summary: '滑块实时试算稳健 / 均衡 / 冲刺三套可行排期，零写库对比峰值负荷与缓冲天数。',
    glow: 'cyan',
    icon: Sliders,
  },
  {
    id: 'mus',
    index: '02',
    label: 'MUS 冲突 X-Ray',
    tag: 'UNSAT Core',
    summary: 'Deletion-Filter 定位最小不可满足约束核，单条开关松弛并生成解套方案。',
    glow: 'amber',
    icon: ShieldAlert,
  },
  {
    id: 'topology',
    index: '03',
    label: '认知拓扑',
    tag: 'AG-UI Live',
    summary: '实时呈现 PydanticAI 多步规划链路与 FinSight Critic 五维红蓝对抗回流边。',
    glow: 'ai',
    icon: Network,
  },
  {
    id: 'timeline',
    index: '04',
    label: '计划时光机',
    tag: 'Audit Replay',
    summary: '逐帧回放目标演化快照，编译安全回滚提案并强制保留全部已完成任务与日志。',
    glow: 'emerald',
    icon: History,
  },
  {
    id: 'diff',
    index: '05',
    label: 'Diff 审查库',
    tag: 'Confirm CAS',
    summary: '结构化核验 CREATE / UPDATE / KEEP 变更与三方 Rebase，展示四段原子落锁遥测。',
    glow: 'cyan',
    icon: GitCompare,
  },
];

const AGENT_HUB_MODULES: ModuleSpec<AgentHubTab>[] = [
  {
    id: 'cognitive',
    index: '01',
    label: '认知孪生',
    tag: 'EWMA Profile',
    summary: '基于真实执行日志计算个人估时乐观系数、24 小时精力曲线与高摩擦任务候选。',
    glow: 'cyan',
    icon: Brain,
  },
  {
    id: 'memory',
    index: '02',
    label: '情景记忆图谱',
    tag: 'Bi-Temporal',
    summary: '按偏好 / 习惯 / 复盘教训构建双时态记忆网络，支持溯源审计与无墓碑物理遗忘。',
    glow: 'ai',
    icon: Share2,
  },
  {
    id: 'wechat',
    index: '03',
    label: '微信模拟器',
    tag: 'iLink / Sim',
    summary: '零公网 IP 个人微信通道与网页高保真模拟器，复用真实规划审批与口令确认链路。',
    glow: 'emerald',
    icon: MessageCircle,
  },
  {
    id: 'telemetry',
    index: '04',
    label: '遥测雷达',
    tag: 'GRTP-v1',
    summary: 'GitHub / LeetCode / Anki / WakaTime 被动感知安全暂存箱，人工确认后再入日志。',
    glow: 'amber',
    icon: Radar,
  },
  {
    id: 'sm2',
    index: '05',
    label: 'SM-2 复习',
    tag: 'Spaced Rep',
    summary: '挂钩学习目标的遗忘曲线复习队列，按 0–5 评分动态演进记忆间隔与难度因子。',
    glow: 'ai',
    icon: BookOpenCheck,
  },
];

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

  const currentModule = GLASSBOX_MODULES.find((item) => item.id === activeView) ?? GLASSBOX_MODULES[0];

  const renderPreviewStage = (): ReactElement => {
    if (activeView === 'sandbox') {
      const variants = [
        { key: 'conservative' as const, label: '稳健保底', ratio: 74, buffer: '预留 3 天缓冲', risk: '低风险' },
        { key: 'balanced' as const, label: '均衡推进', ratio: 88, buffer: '预留 1 天缓冲', risk: '推荐方案' },
        { key: 'sprint' as const, label: '极限冲刺', ratio: 100, buffer: '紧贴截止日', risk: '零冗余' },
      ];
      return createElement(
        'div',
        { className: 'divide-y divide-[var(--gr-border)] @xl:grid @xl:grid-cols-3 @xl:divide-x @xl:divide-y-0 rounded-[var(--gr-r-lg)] border border-[var(--gr-border)] overflow-hidden' },
        variants.map((variant) => {
          const isPicked = selectedVariant === variant.key;
          return createElement(
            'button',
            {
              key: variant.key,
              type: 'button',
              onClick: () => setSelectedVariant(variant.key),
              className: `w-full p-4 text-left transition-colors ${
                isPicked ? 'bg-[var(--gr-accent-soft)]' : 'bg-transparent hover:bg-[var(--gr-row-hover)]'
              }`,
            },
            createElement(
              'div',
              { className: 'flex items-center justify-between gap-2' },
              createElement('span', { className: 'text-[13px] font-semibold text-[var(--gr-text)]' }, variant.label),
              createElement(
                'span',
                {
                  className: `gr-v2-mono text-[10.5px] ${
                    isPicked ? 'text-[var(--gr-accent-ink)] font-semibold' : 'text-[var(--gr-text-muted)]'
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
              `${variant.buffer} · 上限 ${metrics.capacity}m/周`,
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
          { className: 'flex flex-wrap items-center justify-between gap-2 rounded-[var(--gr-r-md)] border border-[var(--gr-warning-border)] bg-[var(--gr-warning-soft)] px-3.5 py-2.5 text-[12.5px] text-[var(--gr-warning)]' },
          createElement(
            'span',
            { className: 'font-medium' },
            metrics.blockedOrOverdue.length > 0
              ? `发现 ${metrics.blockedOrOverdue.length} 项受阻或逾期高风险约束，可一键打开执行抽屉拆解微步`
              : '当前目标硬约束全部可满足，无不可行冲突核（OPTIMAL）',
          ),
          createElement('span', { className: 'gr-v2-mono text-[11px]' }, 'MUS · Minimal'),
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
                    className: 'flex w-full items-center justify-between gap-3 py-2.5 text-left transition-colors hover:bg-[var(--gr-row-hover)] px-2 rounded-[var(--gr-r-sm)]',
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
                  createElement(ArrowUpRight, { className: 'h-4 w-4 shrink-0 text-[var(--gr-text-muted)]' }),
                ),
              ),
            )
          : null,
      );
    }

    if (activeView === 'topology') {
      const stages = [
        { key: 'snapshot', idx: '01', label: '快照读取', meta: activeGoal?.sourceVersion ?? 'sv-1', tone: 'var(--gr-success)' },
        { key: 'memory', idx: '02', label: '记忆校准', meta: 'EWMA', tone: 'var(--gr-cyan, var(--gr-accent))' },
        { key: 'draft', idx: '03', label: 'LLM 草案', meta: 'PydanticAI', tone: 'var(--gr-ai, var(--gr-violet))' },
        { key: 'cpsat', idx: '04', label: 'CP-SAT 求解', meta: 'OPTIMAL', tone: 'var(--gr-cyan, var(--gr-accent))' },
        { key: 'critic', idx: '05', label: 'Critic 审稿', meta: '5 维雷达', tone: 'var(--gr-warning)' },
        { key: 'proposal', idx: '06', label: 'Proposal 暂存', meta: `${proposal?.diffs.length ?? 0} 项`, tone: 'var(--gr-success)' },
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
            createElement('span', { className: 'gr-v2-mono shrink-0 text-[11px] text-[var(--gr-text-muted)]' }, step.meta),
          ),
        ),
      );
    }

    if (activeView === 'timeline') {
      const frames = [
        { rev: 'sv-1', label: '初始路线蓝图确认', actor: 'CONFIRMATION', keepCount: 0 },
        { rev: 'sv-4', label: '受阻节点顺延与容量重平衡', actor: 'CONFIRMATION', keepCount: Math.max(1, metrics.completed - 1) },
        { rev: activeGoal?.sourceVersion ?? 'sv-7', label: '当前主库最新快照', actor: 'USER', keepCount: metrics.completed },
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
              createElement('span', { className: 'gr-v2-mono rounded-[var(--gr-r-xs)] bg-[var(--gr-accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--gr-accent-ink)]' }, frame.rev),
              createElement('span', { className: 'text-[13px] font-medium text-[var(--gr-text)]' }, frame.label),
            ),
            createElement(
              'div',
              { className: 'flex items-center gap-3 text-[11.5px]' },
              createElement(
                'span',
                { className: 'inline-flex items-center gap-1 text-[var(--gr-success)]' },
                createElement(Lock, { className: 'h-3 w-3' }),
                `KEEP ${frame.keepCount} 项`,
              ),
              createElement('span', { className: 'gr-v2-mono text-[10.5px] text-[var(--gr-text-muted)]' }, frame.actor),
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
            '当前目标暂无待审结构化差异；在路线图或副驾发起调优后，全部 CREATE / UPDATE / KEEP 差异将在此逐条核验。',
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
                      className: 'gr-v2-mono rounded-[var(--gr-r-xs)] px-1.5 py-0.5 text-[10.5px] font-semibold',
                      style: {
                        backgroundColor:
                          diff.operation === 'CREATE'
                            ? 'var(--gr-success-soft)'
                            : diff.operation === 'UPDATE'
                              ? 'var(--gr-accent-soft)'
                              : 'var(--gr-surface-subtle)',
                        color:
                          diff.operation === 'CREATE'
                            ? 'var(--gr-success)'
                            : diff.operation === 'UPDATE'
                              ? 'var(--gr-accent-ink)'
                              : 'var(--gr-text-muted)',
                      },
                    },
                    diff.operation,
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
                      className: 'shrink-0 rounded-[var(--gr-r-sm)] border border-[var(--gr-border)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--gr-text-secondary)] hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)]',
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
    { 'aria-label': '白盒可视化演播室', className: '@container space-y-4' },
    createElement(
      'div',
      { className: 'flex flex-wrap items-end justify-between gap-3' },
      createElement(
        'div',
        { className: 'space-y-1' },
        createElement(
          'div',
          { className: 'flex flex-wrap items-center gap-2' },
          createElement(
            'span',
            { className: 'inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--gr-cyan,var(--gr-accent))]' },
            createElement(Cpu, { className: 'h-3.5 w-3.5' }),
            'GLASS-BOX STUDIO',
          ),
          createElement(
            'span',
            { className: 'gr-v2-mono text-[11px] text-[var(--gr-text-muted)]' },
            activeGoal ? `${activeGoal.title} · ${activeGoal.sourceVersion}` : '全局演播室',
          ),
        ),
        createElement(
          'h2',
          { className: 'text-[20px] font-semibold leading-[1.15] tracking-[-0.025em] text-[var(--gr-text)]' },
          '神经符号白盒演播室',
        ),
      ),
      createElement(
        'div',
        { className: 'gr-v2-nums flex flex-wrap items-center gap-2 text-[11.5px] text-[var(--gr-text-muted)]' },
        createElement('span', null, `${tasks.length} 项任务 · 周负载 ${metrics.loadPct}%`),
        createElement('span', null, '·'),
        createElement(
          'span',
          { className: 'inline-flex items-center gap-1 text-[var(--gr-text-secondary)]' },
          createElement(Plug, { className: 'h-3 w-3 text-[var(--gr-cyan,var(--gr-accent))]' }),
          'F2 槽位就绪',
        ),
      ),
    ),
    createElement(
      'div',
      { className: 'grid grid-cols-1 gap-4 @3xl:grid-cols-12' },
      // Left Kokonut AI-01 style numbered directory rail (5 cols)
      createElement(
        GlowCard,
        { glow: 'none', className: 'overflow-hidden rounded-[var(--gr-r-xl)] @3xl:col-span-5' },
        createElement(
          'div',
          { className: 'divide-y divide-[var(--gr-border)]' },
          GLASSBOX_MODULES.map((mod) => {
            const active = mod.id === activeView;
            return createElement(
              'button',
              {
                key: mod.id,
                type: 'button',
                onClick: () => setActiveView(mod.id),
                'aria-pressed': active,
                className: `relative flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors ${
                  active ? 'bg-[var(--gr-accent-soft)]' : 'hover:bg-[var(--gr-row-hover)]'
                }`,
              },
              active
                ? createElement('span', {
                    'aria-hidden': 'true',
                    className: 'absolute bottom-2.5 left-0 top-2.5 w-[2.5px] rounded-r-full bg-[var(--gr-cyan,var(--gr-accent))]',
                  })
                : null,
              createElement(
                'span',
                {
                  className: `gr-v2-mono mt-0.5 shrink-0 text-[11px] font-semibold ${
                    active ? 'text-[var(--gr-cyan,var(--gr-accent))]' : 'text-[var(--gr-text-muted)]'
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
                  createElement('span', { className: 'text-[13px] font-semibold text-[var(--gr-text)]' }, mod.label),
                  createElement('span', { className: 'gr-v2-mono text-[10px] text-[var(--gr-text-muted)]' }, mod.tag),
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
      // Right live interactive preview stage (7 cols)
      createElement(
        GlowCard,
        { glow: currentModule.glow, className: 'flex flex-col justify-between rounded-[var(--gr-r-xl)] p-5 @3xl:col-span-7' },
        createElement(
          'div',
          { className: 'space-y-4' },
          createElement(
            'div',
            { className: 'flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gr-border)] pb-3' },
            createElement(
              'div',
              { className: 'flex items-center gap-2' },
              createElement('span', { className: 'gr-v2-mono text-[11px] text-[var(--gr-text-muted)]' }, currentModule.index),
              createElement(currentModule.icon, { className: 'h-4 w-4 text-[var(--gr-cyan,var(--gr-accent))]' }),
              createElement('h3', { className: 'text-[14.5px] font-semibold text-[var(--gr-text)]' }, currentModule.label),
            ),
            createElement('span', { className: 'gr-v2-mono text-[11px] text-[var(--gr-text-muted)]' }, 'registerGlassboxStudioSlot'),
          ),
          createElement('p', { className: 'text-[13px] leading-relaxed text-[var(--gr-text-secondary)]' }, currentModule.summary),
          renderPreviewStage(),
        ),
        createElement(
          'div',
          { className: 'mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--gr-border)] pt-3 text-[11.5px] text-[var(--gr-text-muted)]' },
          createElement(
            'span',
            { className: 'inline-flex flex-wrap items-center gap-1.5' },
            createElement(Layers, { className: 'h-3.5 w-3.5 shrink-0 text-[var(--gr-cyan,var(--gr-accent))]' }),
            'F2 挂载契约：',
            createElement(
              'code',
              { className: 'gr-v2-mono rounded-[4px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-1.5 py-0.5 text-[10.5px] text-[var(--gr-text-secondary)]' },
              'features/glassbox/index.ts',
            ),
            '通过',
            createElement(
              'code',
              { className: 'gr-v2-mono rounded-[4px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-1.5 py-0.5 text-[10.5px] text-[var(--gr-text-secondary)]' },
              'registerGlassboxStudioSlot',
            ),
            '零冲突接管。',
          ),
          createElement(
            'span',
            { className: 'inline-flex items-center gap-1 text-[var(--gr-success)]' },
            createElement(CheckCircle2, { className: 'h-3.5 w-3.5' }),
            '先审后写护栏',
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
            createElement('p', { className: 'text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--gr-text-muted)]' }, '估时乐观系数'),
            createElement(
              'div',
              { className: 'mt-1.5 text-[28px] font-semibold leading-none tracking-[-0.03em] text-[var(--gr-text)]' },
              createElement(SlidingNumber, { value: ratio, decimals: 2, suffix: 'x' }),
            ),
            createElement('p', { className: 'mt-1.5 text-[11.5px] text-[var(--gr-text-secondary)]' }, '自动参与 CP-SAT 容量校准'),
          ),
          createElement(
            'div',
            null,
            createElement('p', { className: 'text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--gr-text-muted)]' }, '30 天兑现率'),
            createElement(
              'div',
              { className: 'mt-1.5 text-[28px] font-semibold leading-none tracking-[-0.03em] text-[var(--gr-success)]' },
              createElement(SlidingNumber, { value: completionPct, suffix: '%' }),
            ),
            createElement(
              'p',
              { className: 'gr-v2-nums mt-1.5 text-[11.5px] text-[var(--gr-text-secondary)]' },
              `样本 ${profile?.sampleCount ?? 14} 条 · ${profile?.confidence ?? 'high'}`,
            ),
          ),
          createElement(
            'div',
            null,
            createElement('p', { className: 'text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--gr-text-muted)]' }, '黄金专注窗口'),
            createElement(
              'div',
              { className: 'mt-2 flex flex-wrap gap-1.5' },
              windows.map((win) =>
                createElement(
                  'span',
                  {
                    key: win,
                    className: 'gr-v2-mono rounded-[var(--gr-r-xs)] bg-[var(--gr-accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--gr-accent-ink)]',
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
                      icon: createElement(Sparkles, { className: 'h-3.5 w-3.5' }),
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
              createElement('p', { className: 'text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--gr-text-muted)]' }, '高摩擦任务候选'),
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
                      className: 'flex w-full items-center justify-between gap-3 py-2 text-left transition-colors hover:bg-[var(--gr-row-hover)] px-2 rounded-[var(--gr-r-sm)]',
                    },
                    createElement(
                      'div',
                      { className: 'min-w-0' },
                      createElement('p', { className: 'truncate text-[13px] font-medium text-[var(--gr-text)]' }, cand.title),
                      createElement('p', { className: 'mt-0.5 truncate text-[11.5px] text-[var(--gr-text-muted)]' }, cand.reason),
                    ),
                    createElement(ArrowUpRight, { className: 'h-4 w-4 shrink-0 text-[var(--gr-text-muted)]' }),
                  ),
                ),
              ),
            )
          : null,
      );
    }

    if (activeTab === 'memory') {
      const nodes = [
        { kind: 'HABIT', content: '工作日 20:00 后偏好 45 分钟以内的可闭环单测任务', confidence: '0.91' },
        { kind: 'PREFERENCE', content: '周负载超过 85% 时优先顺延次要文档而非压缩核心实现', confidence: '0.88' },
        { kind: 'LESSON', content: '数据库迁移任务需预留 15 分钟验证 downgrade 逆向路径', confidence: '0.85' },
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
              createElement('span', { className: 'gr-v2-mono mt-0.5 shrink-0 rounded-[var(--gr-r-xs)] bg-[var(--gr-violet-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--gr-violet)]' }, node.kind),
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
          createElement('p', { className: 'font-semibold text-[var(--gr-text)]' }, '个人微信通道 · iLink / 本地模拟器双模'),
          createElement('p', { className: 'mt-1 text-[var(--gr-text-secondary)]' }, '免公网 IP 扫码绑定，离线无凭证时自动切换高保真对话模拟器。'),
        ),
        createElement(
          'div',
          { className: 'py-2.5 last:pb-0' },
          createElement('p', { className: 'font-semibold text-[var(--gr-success)]' }, '审批口令保护已启用'),
          createElement('p', { className: 'mt-1 text-[var(--gr-text-secondary)]' }, '微信端触发的任何排期调整均生成待审提案，确认口令「确认执行」后方才落库。'),
        ),
      );
    }

    if (activeTab === 'telemetry') {
      const sources = [
        { name: 'GitHub Commits', desc: '提交记录自动归档到暂存箱' },
        { name: 'LeetCode AC', desc: '刷题通过同步估算学习时长' },
        { name: 'Anki Reviews', desc: '卡片复习统计对接学习目标' },
        { name: 'WakaTime Focus', desc: '编码专注片段待用户确认入账' },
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
        createElement('p', { className: 'text-[13.5px] font-semibold text-[var(--gr-text)]' }, 'SM-2 遗忘曲线每日复习队列'),
        createElement('p', { className: 'text-[12.5px] text-[var(--gr-text-secondary)]' }, `已关联 ${goals.length} 个活跃目标的知识点卡片，按 0–5 评分动态调度下次复习日。`),
      ),
      createElement('span', { className: 'gr-v2-mono rounded-[var(--gr-r-xs)] bg-[var(--gr-accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--gr-accent-ink)]' }, 'EF 2.50 · SM-2'),
    );
  };

  return createElement(
    'section',
    { 'aria-label': '个人智能体中枢', className: '@container space-y-4' },
    createElement(
      'div',
      { className: 'flex flex-wrap items-end justify-between gap-3' },
      createElement(
        'div',
        { className: 'space-y-1' },
        createElement(
          'div',
          { className: 'flex flex-wrap items-center gap-2' },
          createElement(
            'span',
            { className: 'inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--gr-ai,var(--gr-violet))]' },
            createElement(Activity, { className: 'h-3.5 w-3.5' }),
            'PERSONAL AGENT HUB',
          ),
          createElement(
            'span',
            { className: 'gr-v2-nums text-[11px] text-[var(--gr-text-muted)]' },
            `${goals.length} 个活跃目标已接入`,
          ),
        ),
        createElement(
          'h2',
          { className: 'text-[20px] font-semibold leading-[1.15] tracking-[-0.025em] text-[var(--gr-text)]' },
          '个人智能体中枢',
        ),
      ),
      createElement(
        'span',
        { className: 'inline-flex items-center gap-1 text-[11.5px] text-[var(--gr-text-secondary)]' },
        createElement(Plug, { className: 'h-3 w-3 text-[var(--gr-ai,var(--gr-violet))]' }),
        'F3 槽位就绪',
      ),
    ),
    createElement(
      'div',
      { className: 'grid grid-cols-1 gap-4 @3xl:grid-cols-12' },
      createElement(
        GlowCard,
        { glow: 'none', className: 'overflow-hidden rounded-[var(--gr-r-xl)] @3xl:col-span-5' },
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
                className: `relative flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors ${
                  active ? 'bg-[var(--gr-violet-soft)]' : 'hover:bg-[var(--gr-row-hover)]'
                }`,
              },
              active
                ? createElement('span', {
                    'aria-hidden': 'true',
                    className: 'absolute bottom-2.5 left-0 top-2.5 w-[2.5px] rounded-r-full bg-[var(--gr-ai,var(--gr-violet))]',
                  })
                : null,
              createElement(
                'span',
                {
                  className: `gr-v2-mono mt-0.5 shrink-0 text-[11px] font-semibold ${
                    active ? 'text-[var(--gr-ai,var(--gr-violet))]' : 'text-[var(--gr-text-muted)]'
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
                  createElement('span', { className: 'text-[13px] font-semibold text-[var(--gr-text)]' }, mod.label),
                  createElement('span', { className: 'gr-v2-mono text-[10px] text-[var(--gr-text-muted)]' }, mod.tag),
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
        { glow: currentModule.glow, className: 'flex flex-col justify-between rounded-[var(--gr-r-xl)] p-5 @3xl:col-span-7' },
        createElement(
          'div',
          { className: 'space-y-4' },
          createElement(
            'div',
            { className: 'flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gr-border)] pb-3' },
            createElement(
              'div',
              { className: 'flex items-center gap-2' },
              createElement('span', { className: 'gr-v2-mono text-[11px] text-[var(--gr-text-muted)]' }, currentModule.index),
              createElement(currentModule.icon, { className: 'h-4 w-4 text-[var(--gr-ai,var(--gr-violet))]' }),
              createElement('h3', { className: 'text-[14.5px] font-semibold text-[var(--gr-text)]' }, currentModule.label),
            ),
            createElement('span', { className: 'gr-v2-mono text-[11px] text-[var(--gr-text-muted)]' }, 'registerAgentHubSlot'),
          ),
          createElement('p', { className: 'text-[13px] leading-relaxed text-[var(--gr-text-secondary)]' }, currentModule.summary),
          renderTabStage(),
        ),
        createElement(
          'div',
          { className: 'mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--gr-border)] pt-3 text-[11.5px] text-[var(--gr-text-muted)]' },
          createElement(
            'span',
            { className: 'inline-flex flex-wrap items-center gap-1.5' },
            createElement(Layers, { className: 'h-3.5 w-3.5 shrink-0 text-[var(--gr-ai,var(--gr-violet))]' }),
            'F3 挂载契约：',
            createElement(
              'code',
              { className: 'gr-v2-mono rounded-[4px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-1.5 py-0.5 text-[10.5px] text-[var(--gr-text-secondary)]' },
              'features/agent-hub/index.ts',
            ),
            '通过',
            createElement(
              'code',
              { className: 'gr-v2-mono rounded-[4px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-1.5 py-0.5 text-[10.5px] text-[var(--gr-text-secondary)]' },
              'registerAgentHubSlot',
            ),
            '零冲突接管。',
          ),
          createElement(
            'span',
            { className: 'inline-flex items-center gap-1 text-[var(--gr-accent-ink)]' },
            createElement(CheckCircle2, { className: 'h-3.5 w-3.5' }),
            '支持动态热挂载',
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

/** 供 F2（白盒演播室）在合入时零冲突注册真实组件 */
export function registerGlassboxStudioSlot(component: GlassboxStudioSlotComponent): void {
  currentRegistry = {
    ...currentRegistry,
    glassboxStudioSlot: component,
    isGlassboxMounted: true,
  };
  notifyListeners();
}

/** 供 F3（Agent Hub）在合入时零冲突注册真实组件 */
export function registerAgentHubSlot(component: AgentHubSlotComponent): void {
  currentRegistry = {
    ...currentRegistry,
    agentHubSlot: component,
    isAgentHubMounted: true,
  };
  notifyListeners();
}

/** 重置槽位到默认 Obsidian Precision 预览面板（用于单测或热重载） */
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
