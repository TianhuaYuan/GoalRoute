import { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Braces,
  Check,
  ChevronRight,
  Copy,
  MessageSquare,
  SlidersHorizontal,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { IS_API } from '../../data/source';
import type {
  V2ChatSession,
  V2GoalSummary,
  V2InlineActionCard,
  V2TaskItem,
} from '../workspace/demoData';
import {
  initialState,
  reduceWhiteboxEvents,
  type ChatState,
} from './agui/chatState';
import {
  MemoryRecallBadges,
  ThoughtChainCapsule,
} from './agui/ChatStreamView';
import { GenUiCardRenderer } from './agui/GenerativeCards';
import {
  assistantFetch,
  DATA_MUTATED_EVENT,
  dispatchDataMutated,
} from './agui/mutationSync';
import {
  hasSimulatedBanner,
  sanitizeAssistantCopy,
} from './agui/replySanitizer';
import {
  NarrowContainerContext,
  useMeasuredNarrow,
} from './agui/useNarrowContainer';
import { useXrayMode } from './agui/useXrayMode';
import type { GoalRouteWhiteboxEvent } from './agui/wsClient';

const API_BASE_URL = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1'
).replace(/\/$/, '');

export interface AssistantChatWorkspaceProps {
  /** 当前会话；接口构建下可能还没有任何会话 */
  session: V2ChatSession | null;
  sessions: V2ChatSession[];
  goals: V2GoalSummary[];
  attachedTask: V2TaskItem | null;
  /** 当前登录账号的显示名，用于问候语 */
  userLabel: string;
  loading: boolean;
  /** 正在等待助手回复；此时输入框可用但发送按钮暂不可点 */
  replying: boolean;
  /** 流式回复中的实时文本；为空时不显示 */
  streamingText?: string | null;
  onSelectSession: (sessionId: string) => void;
  onNewSession: () => void;
  onClearAttachedTask: () => void;
  /** 返回 false 表示消息没有发出，输入框保留原内容 */
  onSendMessage: (content: string) => Promise<boolean> | boolean | void;
  onConfirmInlineAction: (messageId: string, card: V2InlineActionCard) => Promise<void> | void;
  onRetryReply: () => Promise<void> | void;
  onOpenRoutePreview: () => void;
  /** GoalRoute 2.0：白盒自定义事件广播回调（合入后直连 F2 认知拓扑） */
  onWhiteboxEvent?: (event: GoalRouteWhiteboxEvent) => void;
  /** GoalRoute 2.0：适配 380px 副驾停靠栏的紧凑布局 */
  compact?: boolean;
  /** GoalRoute 4.0：可选显式指定是否处于演示助手模式；未指定时自动依据模型配置与实时响应检测 */
  demoMode?: boolean;
  /** GoalRoute 2.0：外部注入的白盒自定义事件序列 */
  whiteboxEvents?: GoalRouteWhiteboxEvent[];
  /** GoalRoute 2.0：外部实时 AG-UI ChatState（含思维链、记忆召回、生成式卡片） */
  streamState?: ChatState;
  /** GoalRoute 2.0：生成式内嵌微组件的交互动作回调 */
  onGenUiAction?: (payload: {
    cardType: string;
    action: string;
    data?: Record<string, unknown>;
  }) => void;
}

interface EmptyStarter {
  lead: string;
  tail: string;
  prompt: string;
}

const EMPTY_STARTERS_WITH_GOALS: EmptyStarter[] = [
  {
    lead: '看看快到期的任务',
    tail: '按紧迫度排个先后顺序',
    prompt: '看看我有哪些任务快到期了',
  },
  {
    lead: '把卡住的任务拆成 5 分钟起步',
    tail: '先迈出零阻力第一步',
    prompt: '把当前目标里受阻的任务拆成 5 分钟起步',
  },
  {
    lead: '重新理一下这周排期',
    tail: '不打乱已完成记录，确认后再保存',
    prompt: '帮我为当前目标起草一份排期方案',
  },
];

const EMPTY_STARTERS_ZERO_GOALS: EmptyStarter[] = [
  {
    lead: '从零定一个 8 周目标',
    tail: '先拆成每周可执行的小步',
    prompt: '帮我从零定一个 8 周可执行的新目标',
  },
  {
    lead: '测算每周可用时长',
    tail: '每周 5 小时怎么安排最稳妥',
    prompt: '帮我测算每周可用时长与负荷安排',
  },
  {
    lead: '5 分钟起步防拖延',
    tail: '把最难开头的事拆成第一步',
    prompt: '把拖延的任务拆成 5 分钟起步',
  },
];

export type CopilotQuickScenario = 'capacity_tune' | 'friction_break' | 'approval_diff';

interface ProtocolFrameEntry {
  id: string;
  seq: number;
  protocol: 'AG-UI' | 'A2UI';
  type: 'CUSTOM';
  name: GoalRouteWhiteboxEvent['name'];
  timestamp: string;
  summary: string;
  value: GoalRouteWhiteboxEvent['value'];
}

function formatFrameTime(timestamp?: number): string {
  const date = timestamp ? new Date(timestamp) : new Date();
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  const ms = String(date.getMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${ms}`;
}

function summarizeProtocolEvent(event: GoalRouteWhiteboxEvent): string {
  switch (event.name) {
    case 'goalroute.control_step':
      return `stepKey=${event.value.stepKey} · ${event.value.status}${
        event.value.durationMs !== undefined ? ` · ${event.value.durationMs}ms` : ''
      }`;
    case 'goalroute.memory_recall':
      return `memories=${event.value.items.length || event.value.memoryIds.length}${
        event.value.optimismRatio !== undefined
          ? ` · optimismRatio=${event.value.optimismRatio.toFixed(2)}x`
          : ' · no-history'
      }`;
    case 'goalroute.solver_telemetry':
      return `CP-SAT ${event.value.solverStatus} · ${event.value.solveTimeMs}ms · variants=${event.value.variantsCount}`;
    case 'goalroute.critic_eval':
      return `Critic R${event.value.round}/${event.value.maxRounds} · ${event.value.overallScore}/${event.value.passScore} (${event.value.status})`;
    case 'goalroute.guardrail_eval': {
      const tiers = Array.from(new Set(event.value.checks.map((c) => c.tier))).join('/');
      return `Guardrail ${event.value.overall}${tiers ? ` · ${tiers}` : ''}`;
    }
    case 'goalroute.gen_ui_card':
      return `cardType=${event.value.cardType} · "${event.value.title}"`;
  }
}

function isRealModelSettingsResponse(payload: unknown): boolean | null {
  if (!payload || typeof payload !== 'object') return null;
  const rec = payload as Record<string, unknown>;
  const provider = typeof rec.provider === 'string' ? rec.provider.trim().toLowerCase() : '';
  const effective = typeof rec.effective === 'string' ? rec.effective.trim().toLowerCase() : '';
  const fallback = rec.fallback === true;
  if (!provider && !effective) return null;
  if (fallback) return false;
  const active = effective || provider;
  return active !== '' && active !== 'mock' && active !== 'deterministic';
}

function detectDemoFromWhiteboxSteps(steps: ChatState['controlSteps']): boolean | null {
  const llmStep = steps.find((step) => step.stepKey === 'llm_draft');
  if (!llmStep?.detail) return null;
  const detail = llmStep.detail;
  if (typeof detail.simulated === 'boolean') return detail.simulated;
  if (typeof detail.provider === 'string' && detail.provider.trim()) {
    const provider = detail.provider.trim().toLowerCase();
    return provider === 'mock' || provider === 'deterministic';
  }
  return null;
}

/**
 * 构造本地高保真白盒事件流（离线 / mock 演示或副驾快捷触发），
 * 严格遵循共享契约 §4 的 `goalroute.*` 载荷，并经 `onWhiteboxEvent` 向上广播。
 *
 * 诚实零样本铁律：
 * - 当 `context.goal` 为空（0 目标新账号）或 `completedTasks === 0` 时，
 *   绝对不虚构「已锁定 X 项已完成任务」或「1.38× 乐观系数」。
 */
export function buildDemoWhiteboxSequence(
  scenario: CopilotQuickScenario,
  context: {
    goal?: V2GoalSummary | null;
    task?: V2TaskItem | null;
  } = {},
): GoalRouteWhiteboxEvent[] {
  const now = Date.now();
  const hasRealGoal = Boolean(context.goal);
  const completedTasks = context.goal?.completedTasks ?? 0;
  const hasCompletedHistory = hasRealGoal && completedTasks > 0;

  const goalTitle = context.goal?.title ?? '尚未创建目标';
  const goalId = context.goal?.id ?? 'draft-first-goal';
  const weeklyMinutes = context.goal?.weeklyCapacityMinutes ?? 300;
  const sourceVersion = context.goal?.sourceVersion ?? (hasRealGoal ? 'sv-1' : 'draft-0');
  const taskTitle = context.task?.title ?? (hasRealGoal ? '当前受阻的关键任务' : '写下你的第一个目标');
  const taskId = context.task?.id ?? 'draft-first-task';

  const memoryEvent: GoalRouteWhiteboxEvent = hasCompletedHistory
    ? {
        name: 'goalroute.memory_recall',
        timestamp: now + 14,
        value: {
          memoryIds: ['mem-habit-01', 'mem-pref-02', 'mem-lesson-03'],
          optimismRatio: 1.38,
          items: [
            {
              memoryId: 'mem-habit-01',
              kind: 'HABIT',
              content: '超过 90 分钟的任务更容易拖延，拆小后完成率更高。',
            },
            {
              memoryId: 'mem-pref-02',
              kind: 'PREFERENCE',
              content: '上午与晚间 2 小时专注度更稳，周末适合保留缓冲。',
            },
            {
              memoryId: 'mem-lesson-03',
              kind: 'LESSON',
              content: '卡住时先用 5 分钟写最小起步步骤，能明显降低开始阻力。',
            },
          ],
        },
      }
    : {
        name: 'goalroute.memory_recall',
        timestamp: now + 14,
        value: {
          memoryIds: [],
          items: [],
        },
      };

  const baseSteps: GoalRouteWhiteboxEvent[] = [
    {
      name: 'goalroute.control_step',
      timestamp: now,
      value: {
        stepKey: 'snapshot_read',
        label: '读取当前计划',
        status: 'passed',
        durationMs: 14,
        detail: { sourceVersion, goalId, hasRealGoal, completedTasks },
      },
    },
    memoryEvent,
    {
      name: 'goalroute.control_step',
      timestamp: now + 36,
      value: {
        stepKey: 'memory_calibrate',
        label: hasCompletedHistory ? '参考你的习惯节奏' : '按默认 1:1 节奏估算',
        status: 'passed',
        durationMs: 22,
        detail: hasCompletedHistory
          ? { optimismRatio: 1.38, sampleCount: completedTasks }
          : { sampleCount: 0, note: '暂无历史完成记录' },
      },
    },
    {
      name: 'goalroute.control_step',
      timestamp: now + 180,
      value: {
        stepKey: 'llm_draft',
        label: '起草排期建议',
        status: 'passed',
        durationMs: 185,
      },
    },
    {
      name: 'goalroute.solver_telemetry',
      timestamp: now + 218,
      value: {
        solverStatus: 'OPTIMAL',
        solveTimeMs: 38,
        optimalityGap: 0,
        conflict: null,
        variantsCount: hasRealGoal ? 3 : 1,
      },
    },
    {
      name: 'goalroute.control_step',
      timestamp: now + 220,
      value: {
        stepKey: 'cpsat_solve',
        label: '测算时间排布',
        status: 'passed',
        durationMs: 38,
        detail: { solverStatus: 'OPTIMAL', variantsCount: hasRealGoal ? 3 : 1 },
      },
    },
    {
      name: 'goalroute.critic_eval',
      timestamp: now + 332,
      value: {
        round: 2,
        maxRounds: 3,
        overallScore: 88,
        passScore: 80,
        status: 'approve',
        scores: {
          feasibility: 90,
          capacity: 86,
          clarity: 89,
          dependency: 87,
          realism: 88,
        },
        findings: [
          {
            scenario: hasRealGoal ? '周中临时加班挤占' : '新目标首周起步',
            score: 84,
            vulnerability: hasRealGoal
              ? '第 2 周单日投入偏满'
              : '尚未积累历史完成记录，首周目标不宜排得过满',
            minimumChange: hasCompletedHistory
              ? '已为次要任务留出 2 天缓冲并保持已完成任务只读'
              : '建议先从每周 5 小时起步，完成首批任务后再自动校准节奏',
          },
        ],
      },
    },
    {
      name: 'goalroute.control_step',
      timestamp: now + 334,
      value: {
        stepKey: 'critic_arena',
        label: '复核排期风险',
        status: 'revised',
        durationMs: 112,
        detail: { round: 2, overallScore: 88 },
      },
    },
    {
      name: 'goalroute.guardrail_eval',
      timestamp: now + 350,
      value: {
        overall: 'pass',
        checks: [
          {
            id: 'gr-completed-keep',
            label: hasCompletedHistory
              ? `已完成任务保护（${completedTasks} 项）`
              : '已完成任务保护（当前 0 项）',
            tier: 'L3',
            status: 'pass',
            message: hasCompletedHistory ? '全部已完成任务保持只读' : '当前无已完成任务，0 项锁定',
          },
          {
            id: 'gr-capacity-bound',
            label: '每周时长上限校验',
            tier: 'L1',
            status: 'pass',
            message: '安排均在每周可用时长内',
          },
          {
            id: 'gr-confirm-gate',
            label: '先确认再保存',
            tier: 'L2',
            status: 'pass',
            message: '需你点击确认后才会写入计划',
          },
        ],
      },
    },
    {
      name: 'goalroute.control_step',
      timestamp: now + 366,
      value: {
        stepKey: 'proposal_stage',
        label: '整理变更预览',
        status: 'passed',
        durationMs: 16,
      },
    },
  ];

  if (scenario === 'capacity_tune') {
    return [
      ...baseSteps,
      {
        name: 'goalroute.gen_ui_card',
        timestamp: now + 380,
        value: {
          cardType: 'capacity_tune',
          title: '每周投入微调',
          data: {
            goalId,
            goalTitle: hasRealGoal ? goalTitle : '暂无已创建目标，先设定你的每周投入',
            weeklyAvailableMinutes: weeklyMinutes,
            ...(hasCompletedHistory ? { optimismRatio: 1.38 } : { optimismRatio: 1 }),
            hasHistory: hasCompletedHistory,
            calibrationApplied: hasCompletedHistory,
            weeklyLoads: hasRealGoal
              ? [
                  { label: '第 1 周', plannedMinutes: 210 },
                  { label: '第 2 周', plannedMinutes: 270 },
                  { label: '第 3 周', plannedMinutes: 240 },
                  { label: '第 4 周', plannedMinutes: 180 },
                ]
              : [],
          },
        },
      },
    ];
  }

  if (scenario === 'friction_break') {
    return [
      ...baseSteps,
      {
        name: 'goalroute.gen_ui_card',
        timestamp: now + 380,
        value: {
          cardType: 'friction_break',
          title: '5 分钟起步拆解',
          data: {
            taskId,
            goalId,
            taskTitle,
            diagnosis: hasRealGoal
              ? `任务「${taskTitle}」起步门槛偏高，先切出一个 5 分钟就能动手的起点，跑通后再推进后续步骤。`
              : '当前还没有已创建的任务，先花 5 分钟写下你最想推进的第一个目标方向。',
            microSteps: hasRealGoal
              ? [
                  {
                    title: '新建最小复现脚本并写出 3 个核心步骤标题',
                    plannedMinutes: 5,
                    completionCriteria: '文件可打开且列清起步动作',
                  },
                  {
                    title: '补齐核心实现并验证 1 组预期输出',
                    plannedMinutes: 20,
                    completionCriteria: '本地跑通关键结果',
                  },
                  {
                    title: '合并回主任务并补充验证记录',
                    plannedMinutes: 35,
                    completionCriteria: '验收标准全部达成',
                  },
                ]
              : [
                  {
                    title: '写下 1 句话目标与期望完成日期',
                    plannedMinutes: 5,
                    completionCriteria: '明确你想达成的结果与截止时间',
                  },
                  {
                    title: '估算每周能稳定投入的小时数',
                    plannedMinutes: 10,
                    completionCriteria: '定出一个不透支的每周预算',
                  },
                  {
                    title: '列出本周可落地的第 1 个具体动作',
                    plannedMinutes: 15,
                    completionCriteria: '任务拆到 60 分钟内可完成',
                  },
                ],
          },
        },
      },
    ];
  }

  return [
    ...baseSteps,
    {
      name: 'goalroute.gen_ui_card',
      timestamp: now + 380,
      value: {
        cardType: 'approval_diff',
        title: hasRealGoal ? '排期调整确认' : '首个目标起步预览',
        data: {
          proposalId: hasRealGoal ? 'prop-copilot-preview' : 'prop-first-goal-preview',
          sourceVersion,
          summary: hasRealGoal
            ? `${goalTitle} · 平衡负荷并拆出 5 分钟起步`
            : '暂无历史完成记录，先从创建第一个目标开始',
          guardrailTier: 'L2',
          guardrailStatus: 'pass',
          guardrailMessage: hasCompletedHistory
            ? '确认后将一次写入全部变更，不会改动已完成任务。'
            : hasRealGoal
              ? '当前尚无已完成任务（0 项锁定），确认后将保存这份排期调整。'
              : '当前账号还没有目标与历史完成记录（0 项锁定），先创建第一个目标再开始排期。',
          lockedCompletedCount: hasCompletedHistory ? completedTasks : 0,
          diffs: hasRealGoal
            ? [
                {
                  label: '每周可用时长',
                  before: `${weeklyMinutes}m / 周`,
                  after: `${Math.min(720, weeklyMinutes + 60)}m / 周`,
                  operation: 'UPDATE',
                },
                {
                  label: '5 分钟起步小步',
                  after: '新增 3 个小步（共 60m）',
                  operation: 'CREATE',
                },
                ...(hasCompletedHistory
                  ? [
                      {
                        label: `已完成任务（${completedTasks} 项）`,
                        after: '保持只读，原样保留',
                        operation: 'KEEP' as const,
                        lockedKeep: true,
                      },
                    ]
                  : []),
              ]
            : [
                {
                  label: '首个目标草案',
                  after: '待创建（每周建议 300m 起步）',
                  operation: 'CREATE',
                },
                {
                  label: '历史节奏校准',
                  after: '暂无历史完成记录，默认 1:1 估算',
                  operation: 'CREATE',
                },
              ],
        },
      },
    },
  ];
}

function inferScenarioFromPrompt(content: string): CopilotQuickScenario | null {
  if (/拖延|微步|受阻|卡住|启动|起步/.test(content)) return 'friction_break';
  if (/容量|时长|负荷|周投入|调参|小时/.test(content)) return 'capacity_tune';
  if (/方案|排期|审批|对比|diff/i.test(content)) return 'approval_diff';
  return null;
}

/**
 * 模块级弱引用集合：记录本组件广播给父级的本地演示事件对象。
 * 即使右侧 AI 副驾分屏卸载后重新挂载，也能精准过滤父级 `whiteboxEvents` 里残留的旧本地事件，
 * 彻底杜绝关闭重开或新建对话时旧卡与帧数回流叠加。
 */
const EMITTED_LOCAL_WHITEBOX_EVENTS = new WeakSet<GoalRouteWhiteboxEvent>();

function synthesizeFramesFromState(state: ChatState): GoalRouteWhiteboxEvent[] {
  const frames: GoalRouteWhiteboxEvent[] = [];
  for (const step of state.controlSteps) {
    frames.push({ name: 'goalroute.control_step', value: step });
  }
  for (const recall of state.memoryRecalls) {
    frames.push({ name: 'goalroute.memory_recall', value: recall });
  }
  if (state.latestSolverTelemetry) {
    frames.push({ name: 'goalroute.solver_telemetry', value: state.latestSolverTelemetry });
  }
  if (state.latestCriticEval) {
    frames.push({ name: 'goalroute.critic_eval', value: state.latestCriticEval });
  }
  if (state.latestGuardrailEval) {
    frames.push({ name: 'goalroute.guardrail_eval', value: state.latestGuardrailEval });
  }
  for (const item of state.items) {
    if (item.kind === 'gen_ui_card') {
      frames.push({
        name: 'goalroute.gen_ui_card',
        value: { cardType: item.cardType, title: item.title, data: item.data },
      });
    }
  }
  return frames;
}

function selectVisibleSessions(
  sessions: V2ChatSession[],
  activeSessionId: string | null,
  maxCount: number,
): V2ChatSession[] {
  if (sessions.length <= maxCount) return sessions;
  const sliced = sessions.slice(0, maxCount);
  if (!activeSessionId || sliced.some((item) => item.id === activeSessionId)) {
    return sliced;
  }
  const active = sessions.find((item) => item.id === activeSessionId);
  if (!active) return sliced;
  return [active, ...sliced.slice(0, Math.max(0, maxCount - 1))];
}

export function AssistantChatWorkspace({
  session,
  sessions,
  goals,
  attachedTask,
  userLabel,
  loading,
  replying,
  streamingText = null,
  onSelectSession,
  onNewSession,
  onClearAttachedTask,
  onSendMessage,
  onConfirmInlineAction,
  onRetryReply,
  onOpenRoutePreview,
  onWhiteboxEvent,
  compact = false,
  demoMode,
  whiteboxEvents,
  streamState,
  onGenUiAction,
}: AssistantChatWorkspaceProps) {
  const reduceMotion = useReducedMotion();
  const docXray = useXrayMode();
  const { ref: containerRef, isNarrow } = useMeasuredNarrow(compact);
  const [manualXray, setManualXray] = useState<boolean | null>(null);
  const [copiedFrames, setCopiedFrames] = useState(false);
  const [serverRealModel, setServerRealModel] = useState<boolean | null>(null);

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [deferredActionIds, setDeferredActionIds] = useState<Set<string>>(() => new Set());
  const [activeScenario, setActiveScenario] = useState<CopilotQuickScenario | null>(null);
  const [localWhiteboxEvents, setLocalWhiteboxEvents] = useState<GoalRouteWhiteboxEvent[]>([]);
  const [lastGenUiNotice, setLastGenUiNotice] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const boundGoal = goals.find((g) => g.id === session?.goalId) ?? goals[0] ?? null;
  const messageCount = session?.messages.length ?? 0;
  const currentSessionId = session?.id ?? null;

  // 全局 `data-xray` 变更时重置手动覆盖，确保快捷键 ⇧X 始终即时生效
  useEffect(() => {
    setManualXray(null);
  }, [docXray]);

  const xrayOpen = manualXray ?? docXray;

  // 真实 API 模式下自动探测是否已配置真实模型；切换真实模型后「演示助手模式」胶囊自动消失
  useEffect(() => {
    if (typeof demoMode === 'boolean' || !IS_API) return;
    let cancelled = false;
    const probeModelStatus = async () => {
      try {
        const res = await assistantFetch(`${API_BASE_URL}/model-settings`);
        if (!res.ok || cancelled) return;
        const data: unknown = await res.json();
        if (cancelled) return;
        const real = isRealModelSettingsResponse(data);
        if (real !== null) {
          setServerRealModel(real);
        }
      } catch {
        // 忽略探测异常（如未登录或离线演示）
      }
    };
    void probeModelStatus();
    const handleMutated = () => {
      void probeModelStatus();
    };
    window.addEventListener(DATA_MUTATED_EVENT, handleMutated);
    return () => {
      cancelled = true;
      window.removeEventListener(DATA_MUTATED_EVENT, handleMutated);
    };
  }, [demoMode]);

  // 切换会话时清理本地演示事件与提示，防止跨会话串卡
  useEffect(() => {
    setLocalWhiteboxEvents([]);
    setActiveScenario(null);
    setLastGenUiNotice(null);
    setDeferredActionIds(new Set());
  }, [currentSessionId]);

  // 1) 用模块级 WeakSet 剥离父级回传的旧本地演示事件（跨分屏开关卸载/重挂依然生效）
  const filteredExternalEvents = useMemo(
    () => (whiteboxEvents ?? []).filter((ev) => !EMITTED_LOCAL_WHITEBOX_EVENTS.has(ev)),
    [whiteboxEvents],
  );

  // 2) 切换/新建 session?.id 时记录外部事件基线偏移，严格隔离上一会话残留白盒事件
  const [externalBaseline, setExternalBaseline] = useState<{
    sessionId: string | null;
    offset: number;
  }>({ sessionId: currentSessionId, offset: 0 });

  if (externalBaseline.sessionId !== currentSessionId) {
    setExternalBaseline({
      sessionId: currentSessionId,
      offset: filteredExternalEvents.length,
    });
  } else if (filteredExternalEvents.length < externalBaseline.offset) {
    setExternalBaseline({
      sessionId: currentSessionId,
      offset: filteredExternalEvents.length,
    });
  }

  const effectiveExternalOffset =
    externalBaseline.sessionId === currentSessionId
      ? Math.min(externalBaseline.offset, filteredExternalEvents.length)
      : filteredExternalEvents.length;

  const externalWhiteboxEvents = useMemo(
    () => filteredExternalEvents.slice(effectiveExternalOffset),
    [filteredExternalEvents, effectiveExternalOffset],
  );

  const streamHasWhitebox = useMemo(
    () =>
      Boolean(
        streamState &&
          (streamState.controlSteps.length > 0 ||
            streamState.memoryRecalls.length > 0 ||
            streamState.latestCriticEval !== null ||
            streamState.latestSolverTelemetry !== null ||
            streamState.latestGuardrailEval !== null ||
            streamState.items.some((item) => item.kind === 'gen_ui_card')),
      ),
    [streamState],
  );

  // 3) 本地快捷场景触发时从 initialState 独立归约，绝不叠加上一场景或旧会话卡片
  const effectiveWhiteboxState = useMemo<ChatState>(() => {
    if (localWhiteboxEvents.length > 0) {
      return reduceWhiteboxEvents(localWhiteboxEvents, initialState);
    }
    const base = streamState ?? initialState;
    if (!streamHasWhitebox && externalWhiteboxEvents.length > 0) {
      return reduceWhiteboxEvents(externalWhiteboxEvents, base);
    }
    return base;
  }, [streamState, streamHasWhitebox, externalWhiteboxEvents, localWhiteboxEvents]);

  // 检测是否处于演示助手模式：连接真实模型后自动隐藏顶栏「演示助手模式」胶囊
  const showDemoCapsule = useMemo(() => {
    if (typeof demoMode === 'boolean') return demoMode;
    const whiteboxSignal = detectDemoFromWhiteboxSteps(effectiveWhiteboxState.controlSteps);
    if (whiteboxSignal !== null) return whiteboxSignal;
    const messageHasSimulated =
      hasSimulatedBanner(streamingText) ||
      Boolean(
        session?.messages.some(
          (msg) => msg.role === 'assistant' && hasSimulatedBanner(msg.content),
        ),
      );
    if (messageHasSimulated) return true;
    if (serverRealModel !== null) return !serverRealModel;
    return !IS_API;
  }, [demoMode, effectiveWhiteboxState.controlSteps, streamingText, session?.messages, serverRealModel]);

  // 检查最新一轮助手回复是否已自带 msg.actionCard（如 plan_review 或变更审批卡）
  const latestTurnHasActionCard = useMemo(() => {
    const msgs = session?.messages ?? [];
    if (msgs.length === 0) return false;
    let lastUserIdx = -1;
    for (let i = msgs.length - 1; i >= 0; i -= 1) {
      if (msgs[i].role === 'user') {
        lastUserIdx = i;
        break;
      }
    }
    const trailingAssistants = msgs
      .slice(lastUserIdx + 1)
      .filter((msg) => msg.role === 'assistant');
    return trailingAssistants.some((msg) => Boolean(msg.actionCard));
  }, [session?.messages]);

  // 根治重复渲染两张 Diff 审批卡：
  // 1) 同一回复周期内按 cardType 严格去重，同类型最多保留最新 1 张；
  // 2) 当最新助手消息已自带 msg.actionCard 时，严禁同时再渲染第二张 approval_diff 微卡。
  const genUiItems = useMemo(() => {
    const byType = new Map<
      string,
      Extract<ChatState['items'][number], { kind: 'gen_ui_card' }>
    >();
    for (const item of effectiveWhiteboxState.items) {
      if (item.kind === 'gen_ui_card') {
        byType.set(item.cardType, item);
      }
    }
    const deduped = Array.from(byType.values());
    if (latestTurnHasActionCard) {
      return deduped.filter((item) => item.cardType !== 'approval_diff');
    }
    return deduped;
  }, [effectiveWhiteboxState.items, latestTurnHasActionCard]);

  // 汇总原始 AG-UI / A2UI 协议帧，供 `⇧X` 引擎盖透视抽屉实时查看与复制
  const protocolFrames = useMemo<ProtocolFrameEntry[]>(() => {
    const raw: GoalRouteWhiteboxEvent[] = [];
    const seenRefs = new Set<GoalRouteWhiteboxEvent>();
    const pushUnique = (event: GoalRouteWhiteboxEvent) => {
      if (seenRefs.has(event)) return;
      seenRefs.add(event);
      raw.push(event);
    };

    if (localWhiteboxEvents.length > 0) {
      for (const ev of localWhiteboxEvents) pushUnique(ev);
    } else {
      for (const ev of externalWhiteboxEvents) pushUnique(ev);
      if (raw.length === 0 && streamState) {
        for (const ev of synthesizeFramesFromState(streamState)) {
          pushUnique(ev);
        }
      }
    }

    return raw.map((ev, index) => ({
      id: `${ev.name}-${index}`,
      seq: index + 1,
      protocol: ev.name === 'goalroute.gen_ui_card' ? 'A2UI' : 'AG-UI',
      type: 'CUSTOM',
      name: ev.name,
      timestamp: formatFrameTime(ev.timestamp),
      summary: summarizeProtocolEvent(ev),
      value: ev.value,
    }));
  }, [externalWhiteboxEvents, localWhiteboxEvents, streamState]);

  const hasWhiteboxPanel =
    effectiveWhiteboxState.controlSteps.length > 0 ||
    effectiveWhiteboxState.memoryRecalls.some(
      (recall) => recall.items.length > 0 || recall.memoryIds.length > 0,
    ) ||
    effectiveWhiteboxState.latestCriticEval !== null ||
    effectiveWhiteboxState.latestSolverTelemetry !== null ||
    effectiveWhiteboxState.latestGuardrailEval !== null;

  // 新消息到达、流式文本或白盒微组件更新后滚到最新一条
  useEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messageCount, replying, streamingText, session?.id, genUiItems.length, hasWhiteboxPanel]);

  const emitWhiteboxScenario = (scenario: CopilotQuickScenario) => {
    const sequence = buildDemoWhiteboxSequence(scenario, {
      goal: boundGoal,
      task: attachedTask,
    });
    for (const event of sequence) {
      EMITTED_LOCAL_WHITEBOX_EVENTS.add(event);
    }
    setActiveScenario(scenario);
    setLocalWhiteboxEvents(sequence);
    setLastGenUiNotice(
      scenario === 'approval_diff' && latestTurnHasActionCard
        ? '当前对话已有待确认变更卡，请直接核对上方卡片。'
        : null,
    );
    for (const event of sequence) {
      onWhiteboxEvent?.(event);
    }
  };

  const handleGenUiAction = (payload: {
    cardType: string;
    action: string;
    data?: Record<string, unknown>;
  }) => {
    onGenUiAction?.(payload);
    if (payload.action === 'project_to_roadmap') {
      const mins =
        typeof payload.data?.weeklyMinutes === 'number' ? payload.data.weeklyMinutes : null;
      setLastGenUiNotice(
        mins !== null
          ? `已将每周 ${mins}m 同步到路线图试算`
          : '已同步容量参数到路线图试算',
      );
      if (!onGenUiAction) onOpenRoutePreview();
    } else if (payload.action === 'preview_diff') {
      setLastGenUiNotice('已打开路线图差异预览');
      onOpenRoutePreview();
    } else if (payload.action === 'create_micro_step_proposal') {
      setLastGenUiNotice('微步拆解已暂存，确认后才会保存');
    } else if (payload.action === 'confirm_proposal') {
      setLastGenUiNotice('已提交确认指令');
    } else if (payload.action === 'defer_proposal') {
      setLastGenUiNotice('已暂缓本次调整，稍后可继续核对');
    }
  };

  const handleCopyProtocolFrames = async () => {
    const payload = JSON.stringify(
      protocolFrames.map((frame) => ({
        seq: frame.seq,
        protocol: frame.protocol,
        type: frame.type,
        name: frame.name,
        timestamp: frame.timestamp,
        value: frame.value,
      })),
      null,
      2,
    );
    try {
      await navigator.clipboard?.writeText(payload);
      setCopiedFrames(true);
      window.setTimeout(() => setCopiedFrames(false), 1800);
    } catch {
      setCopiedFrames(false);
    }
  };

  const sendPrompt = async (prompt: string, shouldClearDraft = false) => {
    const clean = prompt.trim();
    if (!clean || sending || replying) return;
    setSending(true);
    setLocalWhiteboxEvents([]);
    setActiveScenario(null);
    setLastGenUiNotice(null);
    try {
      const sent = await onSendMessage(clean);
      if (sent !== false) {
        if (shouldClearDraft) setDraft('');
        const inferred = inferScenarioFromPrompt(clean);
        if (inferred && !streamHasWhitebox && externalWhiteboxEvents.length === 0) {
          emitWhiteboxScenario(inferred);
        }
      }
    } finally {
      setSending(false);
    }
  };

  const handleConfirmCard = async (messageId: string, card: V2InlineActionCard) => {
    if (confirming) return;
    setConfirming(messageId);
    try {
      await onConfirmInlineAction(messageId, card);
      dispatchDataMutated({ source: 'assistant-card', action: card.kind });
    } finally {
      setConfirming(null);
    }
  };

  const emptyStarters = goals.length > 0 ? EMPTY_STARTERS_WITH_GOALS : EMPTY_STARTERS_ZERO_GOALS;
  const visibleSessions = selectVisibleSessions(
    sessions,
    session?.id ?? null,
    isNarrow ? 2 : compact ? 4 : 6,
  );
  const cleanStreamingText =
    streamingText !== null ? sanitizeAssistantCopy(streamingText, { xray: xrayOpen }) : null;

  const demoPill = showDemoCapsule ? (
    <span
      data-testid="copilot-demo-mode-pill"
      className="inline-flex shrink-0 items-center rounded-full border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-2.5 py-0.5 text-[13px] font-normal leading-tight text-[var(--gr-text-secondary)]"
    >
      演示助手模式
    </span>
  ) : null;

  return (
    <NarrowContainerContext.Provider value={isNarrow}>
      <div
        ref={containerRef}
        data-testid="copilot-workspace-root"
        data-compact={compact || undefined}
        data-narrow={isNarrow ? 'true' : 'false'}
        data-xray-active={xrayOpen ? 'true' : undefined}
        className="@container flex h-full min-h-0 w-full min-w-0 flex-col overflow-x-hidden bg-[var(--gr-bg)] text-[var(--gr-text)]"
      >
        {/* 顶栏：保持紧凑 44px 主行；演示态仅放一枚低饱和中性「演示助手模式」胶囊，连真模型后自动隐藏 */}
        <header
          data-testid="copilot-header"
          className={`shrink-0 border-b border-[var(--gr-border)] bg-[var(--gr-bg)] ${
            isNarrow && showDemoCapsule ? 'min-h-11' : 'h-11'
          }`}
        >
          <div
            className={`flex h-11 items-center justify-between gap-2 ${
              isNarrow || compact ? 'px-3.5' : 'px-5 sm:px-8'
            }`}
          >
            <div
              data-testid="copilot-session-strip"
              className={`flex min-w-0 flex-1 items-center border-r border-[var(--gr-border)] pr-2 ${
                isNarrow
                  ? 'mr-1 gap-2 overflow-hidden'
                  : 'gr-v2-scroll mr-1 gap-3 overflow-x-auto'
              }`}
            >
              {!compact && (
                <button
                  type="button"
                  onClick={onNewSession}
                  aria-label="新建规划对话"
                  className="shrink-0 text-[13px] font-medium text-[var(--gr-text)] transition-opacity hover:opacity-75"
                >
                  + 新对话
                </button>
              )}

              {visibleSessions.length > 0 ? (
                <nav
                  aria-label="对话列表"
                  className={`flex min-w-0 flex-1 items-center ${isNarrow || compact ? 'gap-2' : 'gap-3'}`}
                >
                  {visibleSessions.map((item) => {
                    const active = item.id === session?.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onSelectSession(item.id)}
                        aria-pressed={active}
                        className={`${
                          isNarrow || compact
                            ? 'min-w-0 max-w-[104px] flex-1'
                            : 'max-w-[180px] shrink-0'
                        } relative truncate py-2.5 text-left text-[13px] transition-colors ${
                          active
                            ? 'font-medium text-[var(--gr-text)]'
                            : 'text-[var(--gr-text-muted)] hover:text-[var(--gr-text-secondary)]'
                        }`}
                      >
                        {item.title}
                        {active && (
                          <span
                            aria-hidden
                            className="absolute inset-x-0 bottom-0 h-[1.5px] bg-[var(--gr-text)]"
                          />
                        )}
                      </button>
                    );
                  })}
                </nav>
              ) : (
                <span className="truncate text-[13px] text-[var(--gr-text-muted)]">
                  {boundGoal ? boundGoal.title : '新对话'}
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {!isNarrow && demoPill}

              {boundGoal && (
                <button
                  type="button"
                  onClick={onOpenRoutePreview}
                  className="inline-flex shrink-0 items-center gap-1 rounded-[8px] px-2 py-1 text-[13px] text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text)]"
                >
                  <span>{isNarrow || compact ? '路线图' : '回到路线图'}</span>
                  <ArrowUpRight className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
                </button>
              )}

              <button
                type="button"
                onClick={() => setManualXray(!xrayOpen)}
                aria-label="切换协议透视"
                aria-pressed={xrayOpen}
                className={`inline-flex shrink-0 items-center gap-1 rounded-[8px] px-2 py-1 text-[13px] transition-colors ${
                  xrayOpen
                    ? 'bg-[var(--gr-surface-subtle)] font-medium text-[var(--gr-text)]'
                    : 'text-[var(--gr-text-muted)] hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text-secondary)]'
                }`}
              >
                <Braces className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
                {!isNarrow && !compact && <span>协议帧</span>}
              </button>
            </div>
          </div>

          {isNarrow && showDemoCapsule && (
            <div className="flex items-center border-t border-[var(--gr-border)] px-3.5 py-1.5">
              {demoPill}
            </div>
          )}
        </header>

        {/* 主消息流区域：24px 垂直留白 + 1px 细线，AI 回复无气泡套框，380px 窄栏 0 横向溢出 */}
        <div
          ref={scrollRef}
          className={`gr-v2-scroll min-w-0 flex-1 overflow-x-hidden overflow-y-auto ${
            isNarrow || compact ? 'px-3.5 py-5' : 'px-5 py-8 sm:px-10'
          }`}
        >
          <div className={`mx-auto min-w-0 ${isNarrow || compact ? 'max-w-full' : 'max-w-[700px]'}`}>
            {loading && messageCount === 0 ? (
              <div
                role="status"
                className="flex items-center justify-center gap-2 py-16 text-[13px] text-[var(--gr-text-muted)]"
              >
                <MessageSquare className="size-4 animate-pulse" strokeWidth={1.5} aria-hidden />
                正在读取对话记录…
              </div>
            ) : messageCount === 0 && !hasWhiteboxPanel && genUiItems.length === 0 ? (
              /* Claude 风格极简空态：1 句克制问候 + 3 条无卡片引导语 */
              <div className={isNarrow || compact ? 'space-y-5 py-6' : 'space-y-8 py-16'}>
                <div className="space-y-1.5">
                  <h1
                    className={`${
                      isNarrow || compact ? 'text-[20px]' : 'text-[28px]'
                    } font-semibold tracking-[-0.02em] text-[var(--gr-text)]`}
                  >
                    你好，{userLabel}
                  </h1>
                  <p className="text-[14.5px] leading-[1.65] text-[var(--gr-text-muted)]">
                    {goals.length > 0
                      ? '想先理顺哪件事？所有改动都会先给你确认。'
                      : '还没有创建目标，随时可以从一句想法开始。'}
                  </p>
                </div>

                <div className="divide-y divide-[var(--gr-border)] border-y border-[var(--gr-border)]">
                  {emptyStarters.map((starter) => (
                    <button
                      key={starter.prompt}
                      type="button"
                      disabled={sending || replying}
                      onClick={() => void sendPrompt(starter.prompt)}
                      className="group flex w-full items-start gap-2.5 py-3 text-left transition-colors hover:bg-[var(--gr-row-hover)] disabled:opacity-45"
                    >
                      <ChevronRight
                        className="mt-1 size-4 shrink-0 text-[var(--gr-text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--gr-text)]"
                        strokeWidth={1.5}
                        aria-hidden
                      />
                      <span
                        className={`min-w-0 flex-1 ${
                          isNarrow ? 'flex flex-col gap-0.5' : 'leading-[1.65]'
                        }`}
                      >
                        <span className="text-[14.5px] font-medium text-[var(--gr-text)]">
                          {starter.lead}
                        </span>
                        <span
                          className={`text-[13px] text-[var(--gr-text-muted)] ${
                            isNarrow ? '' : 'ml-2'
                          }`}
                        >
                          {starter.tail}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="min-w-0 space-y-6">
                {session?.messages.map((msg) => {
                  const isDeferred = deferredActionIds.has(msg.id);
                  const displayContent =
                    msg.role === 'assistant'
                      ? sanitizeAssistantCopy(msg.content, { xray: xrayOpen })
                      : msg.content;
                  const appliedLabel =
                    msg.actionCard?.appliedVersion &&
                    (xrayOpen || !/^sv-\d+$/i.test(msg.actionCard.appliedVersion))
                      ? msg.actionCard.appliedVersion
                      : '已生效';

                  return (
                    <article
                      key={msg.id}
                      className={msg.role === 'user' ? 'flex justify-end' : 'min-w-0 space-y-4'}
                    >
                      {msg.role === 'user' ? (
                        <div
                          className={`${
                            isNarrow ? 'max-w-[90%]' : 'max-w-[85%]'
                          } break-words whitespace-pre-wrap rounded-[12px] bg-[var(--gr-surface-subtle)] px-3.5 py-2.5 text-[14.5px] leading-[1.65] text-[var(--gr-text)]`}
                        >
                          {displayContent}
                        </div>
                      ) : (
                        <div className="min-w-0 space-y-4">
                          {displayContent.trim() && (
                            <div className="min-w-0 break-words space-y-2.5 text-[14.5px] leading-[1.65] text-[var(--gr-text)] [&_code]:break-all [&_code]:rounded-[4px] [&_code]:bg-[var(--gr-surface-subtle)] [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:text-[13px] [&_ol]:list-decimal [&_ol]:space-y-1.5 [&_ol]:pl-5 [&_pre]:max-w-full [&_pre]:overflow-x-auto [&_strong]:font-semibold [&_table]:block [&_table]:max-w-full [&_table]:overflow-x-auto [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">
                              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                                {displayContent}
                              </ReactMarkdown>
                            </div>
                          )}

                          {msg.actionCard && (
                            <section
                              aria-label={sanitizeAssistantCopy(msg.actionCard.title, {
                                xray: xrayOpen,
                              })}
                              data-testid="inline-action-approval-card"
                              data-narrow={isNarrow ? 'true' : 'false'}
                              className="@container w-full min-w-0 overflow-hidden rounded-[12px] border border-[var(--gr-border)] bg-[var(--gr-surface)] shadow-[var(--gr-shadow-card)]"
                            >
                              <header
                                className={`flex border-b border-[var(--gr-border)] ${
                                  isNarrow
                                    ? 'flex-col items-start gap-1.5 px-3.5 py-3'
                                    : 'flex-row flex-wrap items-center justify-between gap-2 px-4 py-3 @max-[479px]:flex-col @max-[479px]:items-start @max-[479px]:px-3.5'
                                }`}
                              >
                                <div className="min-w-0 max-w-full">
                                  <p className="break-words text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
                                    {sanitizeAssistantCopy(msg.actionCard.title, {
                                      xray: xrayOpen,
                                    })}
                                  </p>
                                  {msg.actionCard.subtitle && (
                                    <p className="mt-0.5 break-words text-[13px] leading-[1.55] text-[var(--gr-text-muted)]">
                                      {sanitizeAssistantCopy(msg.actionCard.subtitle, {
                                        xray: xrayOpen,
                                      })}
                                    </p>
                                  )}
                                </div>
                                {msg.actionCard.applied && (
                                  <span className="gr-v2-nums inline-flex shrink-0 items-center gap-1 text-[13px] font-medium text-[var(--gr-text-secondary)]">
                                    <Check className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
                                    {appliedLabel}
                                  </span>
                                )}
                              </header>

                              {msg.actionCard.fields.length > 0 && (
                                <dl
                                  className={`divide-y divide-[var(--gr-border)] text-[13px] ${
                                    isNarrow ? 'px-3.5' : 'px-4 @max-[479px]:px-3.5'
                                  }`}
                                >
                                  {msg.actionCard.fields.map((item) => (
                                    <div
                                      key={item.label}
                                      className={`flex py-2.5 ${
                                        isNarrow
                                          ? 'flex-col items-start gap-1'
                                          : 'flex-row flex-wrap items-baseline justify-between gap-3 @max-[479px]:flex-col @max-[479px]:items-start @max-[479px]:gap-1'
                                      }`}
                                    >
                                      <dt className="shrink-0 text-[13px] text-[var(--gr-text-muted)]">
                                        {item.label}
                                      </dt>
                                      <dd
                                        className={`gr-v2-mono flex flex-wrap items-center gap-1.5 break-words text-[13px] tabular-nums text-[var(--gr-text)] ${
                                          isNarrow
                                            ? 'text-left'
                                            : 'ml-auto text-right @max-[479px]:ml-0 @max-[479px]:text-left'
                                        }`}
                                      >
                                        {item.before !== undefined && (
                                          <>
                                            <span className="text-[var(--gr-text-muted)] line-through">
                                              {sanitizeAssistantCopy(item.before, {
                                                xray: xrayOpen,
                                              })}
                                            </span>
                                            <ArrowRight
                                              className="size-4 shrink-0 text-[var(--gr-text-muted)]"
                                              strokeWidth={1.5}
                                              aria-hidden
                                            />
                                          </>
                                        )}
                                        <span className="font-medium">
                                          {sanitizeAssistantCopy(item.after, {
                                            xray: xrayOpen,
                                          })}
                                        </span>
                                      </dd>
                                    </div>
                                  ))}
                                </dl>
                              )}

                              {!msg.actionCard.applied && (
                                <footer
                                  className={`flex border-t border-[var(--gr-border)] ${
                                    isNarrow
                                      ? 'flex-col items-stretch gap-2 px-3.5 py-3'
                                      : 'flex-row flex-wrap items-center justify-between gap-2 px-4 py-3 @max-[479px]:flex-col @max-[479px]:items-stretch @max-[479px]:px-3.5'
                                  }`}
                                >
                                  {isDeferred ? (
                                    <span className="text-[13px] text-[var(--gr-text-muted)]">
                                      已暂缓，稍后仍可确认保存
                                    </span>
                                  ) : msg.actionCard.kind === 'plan_review' ? (
                                    <button
                                      type="button"
                                      onClick={onOpenRoutePreview}
                                      className={`inline-flex shrink-0 items-center justify-center rounded-[8px] bg-[var(--gr-text)] px-3.5 py-2 text-[13px] font-medium text-[var(--gr-bg)] transition-opacity hover:opacity-90 active:scale-[0.98] ${
                                        isNarrow ? 'w-full' : '@max-[479px]:w-full'
                                      }`}
                                    >
                                      在路线图上预览差异
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={confirming !== null}
                                      onClick={() => void handleConfirmCard(msg.id, msg.actionCard!)}
                                      className={`inline-flex shrink-0 items-center justify-center rounded-[8px] bg-[var(--gr-text)] px-3.5 py-2 text-[13px] font-medium text-[var(--gr-bg)] transition-opacity hover:opacity-90 active:scale-[0.98] disabled:opacity-45 ${
                                        isNarrow ? 'w-full' : '@max-[479px]:w-full'
                                      }`}
                                    >
                                      {confirming === msg.id ? '正在保存…' : '确认保存'}
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDeferredActionIds((prev) => {
                                        const next = new Set(prev);
                                        if (next.has(msg.id)) next.delete(msg.id);
                                        else next.add(msg.id);
                                        return next;
                                      })
                                    }
                                    className={`inline-flex shrink-0 items-center justify-center rounded-[8px] border border-[var(--gr-border-strong)] bg-transparent px-3.5 py-2 text-[13px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text)] active:scale-[0.98] ${
                                      isNarrow ? 'w-full' : '@max-[479px]:w-full'
                                    }`}
                                  >
                                    {isDeferred ? '恢复确认' : '暂缓'}
                                  </button>
                                </footer>
                              )}
                            </section>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}

                {/* 思考过程幽灵折叠条 + 参考记忆细行 + 去重后的单层中性微卡 */}
                {(hasWhiteboxPanel || genUiItems.length > 0) && (
                  <div className="min-w-0 space-y-3" data-testid="copilot-whitebox-stream">
                    {hasWhiteboxPanel && (
                      <div className="min-w-0 space-y-1.5">
                        <ThoughtChainCapsule
                          controlSteps={effectiveWhiteboxState.controlSteps}
                          latestSolverTelemetry={effectiveWhiteboxState.latestSolverTelemetry}
                          latestCriticEval={effectiveWhiteboxState.latestCriticEval}
                          latestGuardrailEval={effectiveWhiteboxState.latestGuardrailEval}
                          compact={compact || isNarrow}
                          xray={xrayOpen}
                        />
                        <MemoryRecallBadges
                          recalls={effectiveWhiteboxState.memoryRecalls}
                          compact={compact || isNarrow}
                          xray={xrayOpen}
                        />
                      </div>
                    )}
                    {genUiItems.map((card) => (
                      <GenUiCardRenderer
                        key={card.id}
                        cardType={card.cardType}
                        title={card.title}
                        data={card.data}
                        xray={xrayOpen}
                        narrow={isNarrow}
                        onAction={handleGenUiAction}
                      />
                    ))}
                    {lastGenUiNotice && (
                      <p role="status" className="break-words text-[13px] text-[var(--gr-text-muted)]">
                        {lastGenUiNotice}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {cleanStreamingText !== null && (
              <article className="mt-6 min-w-0 space-y-2" aria-live="polite" data-streaming="true">
                <div className="break-words whitespace-pre-wrap text-[14.5px] leading-[1.65] text-[var(--gr-text)]">
                  {cleanStreamingText}
                  <span
                    aria-hidden
                    className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse rounded-sm bg-[var(--gr-text-secondary)] align-[-2px]"
                  />
                </div>
              </article>
            )}

            {replying && (
              <div
                role="status"
                className="mt-4 flex items-center gap-2 text-[13px] text-[var(--gr-text-muted)]"
              >
                <span className="size-1.5 animate-pulse rounded-full bg-[var(--gr-text-secondary)]" />
                正在思考…
              </div>
            )}
          </div>
        </div>

        {/* 引擎盖协议透视抽屉（监听 `document.documentElement.dataset.xray === 'true'` 或顶栏按钮开启） */}
        <AnimatePresence initial={false}>
          {xrayOpen && (
            <motion.section
              key="copilot-xray-drawer"
              data-testid="copilot-xray-drawer"
              aria-label="AG-UI / A2UI 实时协议帧透视"
              initial={reduceMotion ? { opacity: 1 } : { opacity: 0, height: 0 }}
              animate={reduceMotion ? { opacity: 1 } : { opacity: 1, height: 'auto' }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
              transition={
                reduceMotion ? { duration: 0 } : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }
              }
              className="shrink-0 overflow-hidden border-t border-[var(--gr-border-strong)] bg-[var(--gr-surface)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gr-border)] px-3.5 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Braces
                    className="size-4 shrink-0 text-[var(--gr-text-secondary)]"
                    strokeWidth={1.5}
                    aria-hidden
                  />
                  <span className="truncate text-[13px] font-semibold text-[var(--gr-text)]">
                    AG-UI / A2UI 实时协议帧
                  </span>
                  <span className="gr-v2-mono shrink-0 text-[13px] tabular-nums text-[var(--gr-text-muted)]">
                    {protocolFrames.length} frames
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={protocolFrames.length === 0}
                    onClick={() => void handleCopyProtocolFrames()}
                    className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--gr-border)] px-2.5 py-1 text-[13px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)] disabled:opacity-45"
                  >
                    {copiedFrames ? (
                      <>
                        <Check className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
                        已复制 JSON
                      </>
                    ) : (
                      <>
                        <Copy className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
                        复制 JSON
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setManualXray(false)}
                    aria-label="关闭协议透视抽屉"
                    className="rounded-[8px] p-1 text-[var(--gr-text-muted)] transition-colors hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text)]"
                  >
                    <X className="size-4" strokeWidth={1.5} aria-hidden />
                  </button>
                </div>
              </div>

              {/* 底层遥测摘要条：CP-SAT / optimismRatio / Critic / Guardrail */}
              {(effectiveWhiteboxState.latestSolverTelemetry ||
                effectiveWhiteboxState.latestCriticEval ||
                effectiveWhiteboxState.latestGuardrailEval) && (
                <div className="gr-v2-mono flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--gr-border)] px-3.5 py-2 text-[13px] tabular-nums text-[var(--gr-text-muted)]">
                  {effectiveWhiteboxState.latestSolverTelemetry && (
                    <span>
                      CP-SAT={effectiveWhiteboxState.latestSolverTelemetry.solverStatus} (
                      {effectiveWhiteboxState.latestSolverTelemetry.solveTimeMs}ms)
                    </span>
                  )}
                  {effectiveWhiteboxState.latestCriticEval && (
                    <span>
                      Critic={effectiveWhiteboxState.latestCriticEval.overallScore}/
                      {effectiveWhiteboxState.latestCriticEval.passScore}
                    </span>
                  )}
                  {effectiveWhiteboxState.latestGuardrailEval && (
                    <span>
                      Guardrail={effectiveWhiteboxState.latestGuardrailEval.overall}
                    </span>
                  )}
                </div>
              )}

              <div className="gr-v2-scroll max-h-56 overflow-y-auto divide-y divide-[var(--gr-border)] px-3.5">
                {protocolFrames.length === 0 ? (
                  <div className="py-4 text-[13px] leading-[1.6] text-[var(--gr-text-muted)]">
                    暂未捕获到协议帧。发送消息或触发下方快捷操作，即可实时查看 EventType.CUSTOM
                    （goalroute.*）原始 JSON 载荷。
                  </div>
                ) : (
                  protocolFrames.map((frame) => (
                    <div key={frame.id} className="space-y-1.5 py-2.5">
                      <div className="gr-v2-mono flex flex-wrap items-center justify-between gap-2 text-[13px] tabular-nums">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="text-[var(--gr-text-muted)]">
                            #{String(frame.seq).padStart(2, '0')}
                          </span>
                          <span className="font-semibold text-[var(--gr-text)]">
                            {frame.protocol}
                          </span>
                          <span className="truncate text-[var(--gr-accent-ink)]">{frame.name}</span>
                        </div>
                        <span className="shrink-0 text-[var(--gr-text-muted)]">
                          {frame.timestamp}
                        </span>
                      </div>
                      <p className="gr-v2-mono break-words text-[13px] text-[var(--gr-text-secondary)]">
                        {frame.summary}
                      </p>
                      <pre className="gr-v2-mono max-w-full overflow-x-auto whitespace-pre-wrap break-all border-l border-[var(--gr-border)] pl-2.5 text-[13px] leading-[1.55] text-[var(--gr-text-muted)]">
                        {JSON.stringify(
                          {
                            type: frame.type,
                            name: frame.name,
                            value: frame.value,
                          },
                          null,
                          2,
                        )}
                      </pre>
                    </div>
                  ))
                )}
              </div>
            </motion.section>
          )}
        </AnimatePresence>

        {/* 克制单层输入舱：清晰人话快捷入口 + 雾白发送键，380px 自动换行 0 溢出 */}
        <div
          className={`shrink-0 ${
            isNarrow || compact ? 'px-3.5 pb-3.5 pt-2' : 'px-5 pb-5 pt-2 sm:px-10'
          }`}
        >
          <div className={`mx-auto min-w-0 space-y-2 ${isNarrow || compact ? 'max-w-full' : 'max-w-[700px]'}`}>
            {!replying &&
              !loading &&
              messageCount > 0 &&
              session?.messages[messageCount - 1]?.role === 'user' && (
                <div
                  role="status"
                  className="flex flex-wrap items-center justify-between gap-2 border-l-2 border-[var(--gr-warning)] py-1 pl-3 text-[13px] text-[var(--gr-text-secondary)]"
                >
                  <span>上一条消息还没有收到回复。</span>
                  <button
                    type="button"
                    onClick={() => void onRetryReply()}
                    className="font-medium text-[var(--gr-text)] hover:underline"
                  >
                    重新请求回复
                  </button>
                </div>
              )}

            <div className="overflow-hidden rounded-[12px] border border-[var(--gr-border-strong)] bg-[var(--gr-surface)] transition-colors focus-within:border-[var(--gr-text-muted)]">
              {attachedTask && (
                <div className="flex items-center justify-between gap-2 border-b border-[var(--gr-border)] px-3.5 py-2 text-[13px]">
                  <span className="min-w-0 truncate text-[var(--gr-text-muted)]">
                    围绕任务：
                    <strong className="font-medium text-[var(--gr-text)]">
                      {sanitizeAssistantCopy(attachedTask.title, { xray: xrayOpen })}
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={onClearAttachedTask}
                    aria-label="取消关联任务"
                    className="shrink-0 rounded-[6px] p-1 text-[var(--gr-text-muted)] transition-colors hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text)]"
                  >
                    <X className="size-4" strokeWidth={1.5} aria-hidden />
                  </button>
                </div>
              )}

              <div className="px-3.5 pt-3 pb-1.5">
                <textarea
                  rows={1}
                  value={draft}
                  disabled={loading}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    e.target.style.height = 'auto';
                    e.target.style.height = `${Math.min(e.target.scrollHeight, 112)}px`;
                  }}
                  onKeyDown={(e) => {
                    if (
                      e.key === 'Enter' &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing &&
                      e.nativeEvent.keyCode !== 229
                    ) {
                      e.preventDefault();
                      void sendPrompt(draft, true);
                    }
                  }}
                  placeholder={
                    isNarrow || compact
                      ? '问点什么，或让我帮你理一下排期…'
                      : '说说你想推进的目标或需要调整的安排…'
                  }
                  className="block max-h-28 w-full resize-none bg-transparent text-[14.5px] leading-[1.65] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] outline-none disabled:opacity-60"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 pb-2.5 pt-1">
                <div
                  role="toolbar"
                  aria-label="快捷指令"
                  className="flex min-w-0 flex-wrap items-center gap-1"
                >
                  <button
                    type="button"
                    aria-pressed={activeScenario === 'capacity_tune'}
                    onClick={() => emitWhiteboxScenario('capacity_tune')}
                    className={`inline-flex items-center gap-1.5 rounded-[8px] px-2.5 py-1 text-[13px] transition-colors ${
                      activeScenario === 'capacity_tune'
                        ? 'bg-[var(--gr-surface-subtle)] font-medium text-[var(--gr-text)]'
                        : 'text-[var(--gr-text-muted)] hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text-secondary)]'
                    }`}
                  >
                    <SlidersHorizontal className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
                    每周投入
                  </button>
                  <button
                    type="button"
                    aria-pressed={activeScenario === 'friction_break'}
                    onClick={() => emitWhiteboxScenario('friction_break')}
                    className={`inline-flex items-center gap-1.5 rounded-[8px] px-2.5 py-1 text-[13px] transition-colors ${
                      activeScenario === 'friction_break'
                        ? 'bg-[var(--gr-surface-subtle)] font-medium text-[var(--gr-text)]'
                        : 'text-[var(--gr-text-muted)] hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text-secondary)]'
                    }`}
                  >
                    <Zap className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
                    5 分钟起步
                  </button>
                  <button
                    type="button"
                    aria-pressed={activeScenario === 'approval_diff'}
                    onClick={() => emitWhiteboxScenario('approval_diff')}
                    className={`inline-flex items-center gap-1.5 rounded-[8px] px-2.5 py-1 text-[13px] transition-colors ${
                      activeScenario === 'approval_diff'
                        ? 'bg-[var(--gr-surface-subtle)] font-medium text-[var(--gr-text)]'
                        : 'text-[var(--gr-text-muted)] hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text-secondary)]'
                    }`}
                  >
                    <Sparkles className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
                    排期微调
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => void sendPrompt(draft, true)}
                  disabled={!draft.trim() || sending || replying || loading}
                  aria-label="发送消息"
                  className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--gr-text)] text-[var(--gr-bg)] transition-opacity hover:opacity-90 active:scale-[0.96] disabled:opacity-35"
                >
                  <ArrowUp className="size-4" strokeWidth={1.5} aria-hidden />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </NarrowContainerContext.Provider>
  );
}
