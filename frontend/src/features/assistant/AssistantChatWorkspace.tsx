import { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ArrowUp,
  MessageSquare,
  ShieldCheck,
  SlidersHorizontal,
  X,
  Zap,
} from 'lucide-react';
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
import type { GoalRouteWhiteboxEvent } from './agui/wsClient';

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

const EMPTY_STARTERS = [
  '看看我有哪些任务快到期了',
  '把当前目标里受阻的任务梳理一下',
  '帮我为当前目标起草一份排期方案',
];

export type CopilotQuickScenario = 'capacity_tune' | 'friction_break' | 'approval_diff';

/**
 * 构造本地高保真白盒事件流（离线 / mock 演示或副驾控制条触发），
 * 严格遵循共享契约 §4 的 6 类 `goalroute.*` 载荷，并经 `onWhiteboxEvent` 向上广播。
 */
export function buildDemoWhiteboxSequence(
  scenario: CopilotQuickScenario,
  context: {
    goal?: V2GoalSummary | null;
    task?: V2TaskItem | null;
  } = {},
): GoalRouteWhiteboxEvent[] {
  const goalTitle = context.goal?.title ?? '三个月掌握 Python 与 FastAPI 工程实战';
  const goalId = context.goal?.id ?? 'goal-python-fastapi';
  const weeklyMinutes = context.goal?.weeklyCapacityMinutes ?? 300;
  const sourceVersion = context.goal?.sourceVersion ?? 'sv-7';
  const taskTitle = context.task?.title ?? '排查异步任务闭包捕获与依赖注入问题';
  const taskId = context.task?.id ?? 'task-closure-debug';

  const baseSteps: GoalRouteWhiteboxEvent[] = [
    {
      name: 'goalroute.control_step',
      value: {
        stepKey: 'snapshot_read',
        label: '快照读取',
        status: 'passed',
        durationMs: 14,
        detail: { sourceVersion, goalId },
      },
    },
    {
      name: 'goalroute.memory_recall',
      value: {
        memoryIds: ['mem-habit-01', 'mem-pref-02', 'mem-lesson-03'],
        optimismRatio: 1.38,
        items: [
          {
            memoryId: 'mem-habit-01',
            kind: 'HABIT',
            content: '历史执行估算平均偏乐观 1.38×，超过 90 分钟的任务顺延率达 62%。',
          },
          {
            memoryId: 'mem-pref-02',
            kind: 'PREFERENCE',
            content: '黄金专注时段集中在 09:00–11:30 与 19:30–21:30，周末保留半天缓冲。',
          },
          {
            memoryId: 'mem-lesson-03',
            kind: 'LESSON',
            content: '遇到受阻编码任务时，先切出 5 分钟可运行最小脚本可显著提升启动率。',
          },
        ],
      },
    },
    {
      name: 'goalroute.control_step',
      value: {
        stepKey: 'memory_calibrate',
        label: '记忆校准',
        status: 'passed',
        durationMs: 22,
        detail: { optimismRatio: 1.38 },
      },
    },
    {
      name: 'goalroute.control_step',
      value: {
        stepKey: 'llm_draft',
        label: '方案草案',
        status: 'passed',
        durationMs: 185,
      },
    },
    {
      name: 'goalroute.solver_telemetry',
      value: {
        solverStatus: 'OPTIMAL',
        solveTimeMs: 38,
        optimalityGap: 0,
        conflict: null,
        variantsCount: 3,
      },
    },
    {
      name: 'goalroute.control_step',
      value: {
        stepKey: 'cpsat_solve',
        label: 'CP-SAT 求解',
        status: 'passed',
        durationMs: 38,
        detail: { solverStatus: 'OPTIMAL', variantsCount: 3 },
      },
    },
    {
      name: 'goalroute.critic_eval',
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
            scenario: '周中加班突发挤占',
            score: 84,
            vulnerability: '第 2 周单日工时接近 120m 上限',
            minimumChange: '已为次要任务增加 2 天顺延缓冲并锁定已完成任务',
          },
        ],
      },
    },
    {
      name: 'goalroute.control_step',
      value: {
        stepKey: 'critic_arena',
        label: '红蓝对抗审稿',
        status: 'revised',
        durationMs: 112,
        detail: { round: 2, overallScore: 88 },
      },
    },
    {
      name: 'goalroute.guardrail_eval',
      value: {
        overall: 'pass',
        checks: [
          {
            id: 'gr-completed-keep',
            label: '已完成任务锁定 KEEP',
            tier: 'L3',
            status: 'pass',
            message: '全部已完成任务保持只读',
          },
          {
            id: 'gr-capacity-bound',
            label: '周容量边界校验',
            tier: 'L1',
            status: 'pass',
            message: '校准后负荷均在可控阈值内',
          },
          {
            id: 'gr-confirm-gate',
            label: '先审后写事务门禁',
            tier: 'L2',
            status: 'pass',
            message: '写入须经 Confirm Apply 单事务落库',
          },
        ],
      },
    },
    {
      name: 'goalroute.control_step',
      value: {
        stepKey: 'proposal_stage',
        label: '提案暂存',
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
        value: {
          cardType: 'capacity_tune',
          title: '周容量沙盘调参',
          data: {
            goalId,
            goalTitle,
            weeklyAvailableMinutes: weeklyMinutes,
            optimismRatio: 1.38,
            calibrationApplied: true,
            weeklyLoads: [
              { label: '第 1 周', plannedMinutes: 210 },
              { label: '第 2 周', plannedMinutes: 270 },
              { label: '第 3 周', plannedMinutes: 240 },
              { label: '第 4 周', plannedMinutes: 180 },
            ],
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
        value: {
          cardType: 'friction_break',
          title: '防拖延 5 分钟微步粉碎',
          data: {
            taskId,
            goalId,
            taskTitle,
            diagnosis: `任务「${taskTitle}」体量偏大且存在阻滞风险，建议拆出 5 分钟零阻力起步步并保留验收闭环。`,
            microSteps: [
              {
                title: '新建最小复现脚本并写出 3 个核心函数签名',
                plannedMinutes: 5,
                completionCriteria: '文件可被正常导入且终端零语法报错',
              },
              {
                title: '补齐核心状态闭包并打印断言结果',
                plannedMinutes: 20,
                completionCriteria: '终端稳定输出 3 组预期断言',
              },
              {
                title: '回填主模块并跑通 1 条自动化单测',
                plannedMinutes: 35,
                completionCriteria: '对应测试用例全部通过',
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
      value: {
        cardType: 'approval_diff',
        title: '排期调整提案 Diff 审批',
        data: {
          proposalId: 'prop-copilot-preview',
          sourceVersion,
          summary: `${goalTitle} · 均衡负荷重排与微步补齐`,
          guardrailTier: 'L2',
          guardrailStatus: 'pass',
          guardrailMessage: '已通过 L0–L3 全量护栏检查，Confirm Apply 单事务原子落库。',
          lockedCompletedCount: context.goal?.completedTasks ?? 3,
          diffs: [
            {
              label: '每周可用容量',
              before: `${weeklyMinutes}m / 周`,
              after: `${Math.min(720, weeklyMinutes + 60)}m / 周`,
              operation: 'UPDATE',
            },
            {
              label: '5 分钟起步微步子任务',
              after: '新建 3 个微步（共 60m）',
              operation: 'CREATE',
            },
            {
              label: '已完成里程碑任务',
              after: '保留原记录与执行日志',
              operation: 'KEEP',
              lockedKeep: true,
            },
          ],
        },
      },
    },
  ];
}

function inferScenarioFromPrompt(content: string): CopilotQuickScenario | null {
  if (/拖延|微步|受阻|卡住|启动/.test(content)) return 'friction_break';
  if (/容量|时长|负荷|周投入|调参/.test(content)) return 'capacity_tune';
  if (/方案|排期|审批|对比|diff/i.test(content)) return 'approval_diff';
  return null;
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
  whiteboxEvents,
  streamState,
  onGenUiAction,
}: AssistantChatWorkspaceProps) {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [activeScenario, setActiveScenario] = useState<CopilotQuickScenario | null>(null);
  const [localWhiteboxEvents, setLocalWhiteboxEvents] = useState<GoalRouteWhiteboxEvent[]>([]);
  const [lastGenUiNotice, setLastGenUiNotice] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const boundGoal = goals.find((g) => g.id === session?.goalId) ?? goals[0] ?? null;
  const messageCount = session?.messages.length ?? 0;

  // 合并外部流状态、外部白盒事件与本地演示白盒事件（避免父级回传或双源并行时重复渲染）
  const effectiveWhiteboxState = useMemo<ChatState>(() => {
    const streamHasWhitebox = Boolean(
      streamState &&
        (streamState.controlSteps.length > 0 ||
          streamState.memoryRecalls.length > 0 ||
          streamState.latestCriticEval !== null ||
          streamState.latestSolverTelemetry !== null ||
          streamState.latestGuardrailEval !== null ||
          streamState.items.some((item) => item.kind === 'gen_ui_card')),
    );
    const base = streamState ?? initialState;
    const applyExternalEvents =
      !streamHasWhitebox && Boolean(whiteboxEvents && whiteboxEvents.length > 0);
    const withExternal = applyExternalEvents
      ? reduceWhiteboxEvents(whiteboxEvents!, base)
      : base;
    if (localWhiteboxEvents.length === 0) return withExternal;
    const reflectedSet = applyExternalEvents ? new Set(whiteboxEvents) : null;
    const unreflectedLocal = reflectedSet
      ? localWhiteboxEvents.filter((event) => !reflectedSet.has(event))
      : localWhiteboxEvents;
    return unreflectedLocal.length > 0
      ? reduceWhiteboxEvents(unreflectedLocal, withExternal)
      : withExternal;
  }, [streamState, whiteboxEvents, localWhiteboxEvents]);

  const genUiItems = useMemo(
    () =>
      effectiveWhiteboxState.items.filter(
        (item): item is Extract<ChatState['items'][number], { kind: 'gen_ui_card' }> =>
          item.kind === 'gen_ui_card',
      ),
    [effectiveWhiteboxState.items],
  );

  const hasWhiteboxPanel =
    effectiveWhiteboxState.controlSteps.length > 0 ||
    effectiveWhiteboxState.memoryRecalls.length > 0 ||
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
    setActiveScenario(scenario);
    setLocalWhiteboxEvents(sequence);
    setLastGenUiNotice(null);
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
          ? `已将 ${mins}m/周 投射至路线图沙盘试算`
          : '已投射容量参数至路线图沙盘试算',
      );
      if (!onGenUiAction) onOpenRoutePreview();
    } else if (payload.action === 'preview_diff') {
      setLastGenUiNotice('已打开路线图 Diff 预览');
      onOpenRoutePreview();
    } else if (payload.action === 'create_micro_step_proposal') {
      setLastGenUiNotice('微步拆解提案已暂存，等待确认执行');
    } else if (payload.action === 'confirm_proposal') {
      setLastGenUiNotice('已提交单事务 Confirm Apply 审批指令');
    } else if (payload.action === 'defer_proposal') {
      setLastGenUiNotice('提案已暂缓，保留于待审列表');
    }
  };

  const submit = async () => {
    const clean = draft.trim();
    if (!clean || sending || replying) return;
    setSending(true);
    try {
      const sent = await onSendMessage(clean);
      if (sent !== false) {
        setDraft('');
        const inferred = inferScenarioFromPrompt(clean);
        if (inferred && !streamState && !(whiteboxEvents && whiteboxEvents.length > 0)) {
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
    } finally {
      setConfirming(null);
    }
  };

  return (
    <div
      data-compact={compact || undefined}
      className="flex h-full min-h-0 flex-col bg-[var(--gr-bg)] text-[var(--gr-text)]"
    >
      <div
        ref={scrollRef}
        className={`gr-v2-scroll flex-1 overflow-y-auto ${
          compact ? 'px-3 py-3.5' : 'px-5 py-7 sm:px-10'
        }`}
      >
        <div className={`mx-auto ${compact ? 'max-w-full space-y-3.5' : 'max-w-[740px] space-y-5'}`}>
          {sessions.length > 0 && (
            <div className="flex items-center gap-1 overflow-x-auto rounded-[10px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] p-1">
              {!compact && (
                <button
                  type="button"
                  onClick={onNewSession}
                  aria-label="新建规划对话"
                  className="gr-v2-nums shrink-0 rounded-[8px] px-2.5 py-1 text-xs font-medium text-[var(--gr-accent-ink)] transition-all hover:bg-[var(--gr-surface-hover)] active:scale-[0.98]"
                >
                  + 新对话
                </button>
              )}
              {sessions.slice(0, 6).map((item) => {
                const active = item.id === session?.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectSession(item.id)}
                    aria-pressed={active}
                    className={`${
                      compact ? 'max-w-[168px]' : 'max-w-[200px]'
                    } shrink-0 truncate rounded-[8px] px-2.5 py-1 text-xs font-medium transition-all active:scale-[0.98] ${
                      active
                        ? 'bg-[var(--gr-surface)] text-[var(--gr-text)] shadow-[var(--gr-shadow-card)]'
                        : 'text-[var(--gr-text-secondary)] hover:text-[var(--gr-text)]'
                    }`}
                  >
                    {item.title}
                  </button>
                );
              })}
            </div>
          )}

          {boundGoal && (
            <div className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-3 py-2 text-xs">
              <span className="truncate text-[var(--gr-text-secondary)]">
                当前讨论路线：
                <strong className="font-medium text-[var(--gr-text)]">{boundGoal.title}</strong>
              </span>
              <button
                type="button"
                onClick={onOpenRoutePreview}
                className="shrink-0 font-medium text-[var(--gr-accent-ink)] hover:underline"
              >
                回到路线图
              </button>
            </div>
          )}

          {loading && messageCount === 0 ? (
            <div
              role="status"
              className="flex items-center justify-center gap-2 py-16 text-[13px] text-[var(--gr-text-secondary)]"
            >
              <MessageSquare className="h-4 w-4 animate-pulse" />
              正在读取对话记录…
            </div>
          ) : messageCount === 0 && !hasWhiteboxPanel && genUiItems.length === 0 ? (
            <div className={compact ? 'space-y-4 py-6' : 'space-y-7 py-14'}>
              <div>
                <h1
                  className={`${
                    compact ? 'text-[20px]' : 'text-[30px]'
                  } font-semibold tracking-[-0.02em] text-[var(--gr-text)]`}
                >
                  你好，{userLabel}
                </h1>
                <p
                  className={`mt-1.5 font-normal text-[var(--gr-text-muted)] ${
                    compact ? 'text-[14px]' : 'text-[20px]'
                  }`}
                >
                  {session ? '想和规划助手聊些什么？' : '还没有对话，发一条消息开始。'}
                </p>
                <p className="mt-2.5 max-w-[560px] text-[12.5px] leading-relaxed text-[var(--gr-text-secondary)]">
                  助手可以查看你的目标与任务、记录投入，或为排期起草方案。任何修改都会先出现在对话里，由你确认后才会保存。
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {EMPTY_STARTERS.map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    disabled={sending || replying}
                    onClick={() =>
                      void (async () => {
                        setSending(true);
                        try {
                          const sent = await onSendMessage(starter);
                          if (sent !== false) {
                            const inferred = inferScenarioFromPrompt(starter);
                            if (
                              inferred &&
                              !streamState &&
                              !(whiteboxEvents && whiteboxEvents.length > 0)
                            ) {
                              emitWhiteboxScenario(inferred);
                            }
                          }
                        } finally {
                          setSending(false);
                        }
                      })()
                    }
                    className={`rounded-full border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] text-left text-[var(--gr-text)] shadow-[var(--gr-specular-top)] transition-all hover:border-[var(--gr-border-strong)] hover:bg-[var(--gr-surface)] active:scale-[0.98] disabled:opacity-50 ${
                      compact ? 'px-3 py-1.5 text-xs' : 'px-3.5 py-2 text-[13px]'
                    }`}
                  >
                    {starter}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className={compact ? 'space-y-3.5' : 'space-y-5'}>
              {session?.messages.map((msg) => (
                <article key={msg.id} className={msg.role === 'user' ? 'flex justify-end' : 'space-y-3'}>
                  {msg.role === 'user' ? (
                    <div
                      className={`max-w-[85%] whitespace-pre-wrap rounded-[14px] rounded-tr-[6px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] leading-relaxed ${
                        compact ? 'px-3.5 py-2 text-[13px]' : 'px-4 py-2.5 text-[14.5px]'
                      }`}
                    >
                      {msg.content}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {msg.content.trim() && (
                        <div
                          className={`space-y-2.5 leading-[1.7] text-[var(--gr-text)] [&_code]:rounded-[6px] [&_code]:bg-[var(--gr-surface-subtle)] [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:text-[12px] [&_ol]:list-decimal [&_ol]:space-y-1.5 [&_ol]:pl-5 [&_strong]:font-semibold ${
                            compact ? 'text-[13px]' : 'text-[14.5px]'
                          }`}
                        >
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                        </div>
                      )}

                      {msg.actionCard && (
                        <div
                          className="overflow-hidden rounded-[14px] border bg-[var(--gr-surface)] shadow-[var(--gr-shadow-card)]"
                          style={
                            msg.actionCard.applied
                              ? { borderColor: 'var(--gr-success-border)' }
                              : { borderColor: 'var(--gr-border-strong)' }
                          }
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-3.5 py-2.5">
                            <div className="min-w-0">
                              <p className="text-[13px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
                                {msg.actionCard.title}
                              </p>
                              {msg.actionCard.subtitle && (
                                <p className="mt-0.5 text-[11px] text-[var(--gr-text-secondary)]">
                                  {msg.actionCard.subtitle}
                                </p>
                              )}
                            </div>
                            {msg.actionCard.applied ? (
                              <span className="gr-v2-nums shrink-0 rounded-[8px] border border-[var(--gr-success-border)] bg-[var(--gr-success-soft)] px-2.5 py-1 text-xs font-medium text-[var(--gr-success)]">
                                {msg.actionCard.appliedVersion ?? '已生效'}
                              </span>
                            ) : msg.actionCard.kind === 'plan_review' ? (
                              <button
                                type="button"
                                onClick={onOpenRoutePreview}
                                className="shrink-0 rounded-[8px] bg-[var(--gr-accent)] px-3 py-1.5 text-xs font-medium text-[var(--gr-on-accent)] shadow-[var(--gr-shadow-control)] transition-all hover:bg-[var(--gr-accent-hover)] active:scale-[0.98]"
                              >
                                在路线图上预览差异
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={confirming !== null}
                                onClick={() => void handleConfirmCard(msg.id, msg.actionCard!)}
                                className="shrink-0 rounded-[8px] border border-[var(--gr-info-border)] bg-[var(--gr-accent-soft)] px-3 py-1.5 text-xs font-medium text-[var(--gr-accent-ink)] transition-all hover:bg-[var(--gr-accent)] hover:text-[var(--gr-on-accent)] active:scale-[0.98] disabled:opacity-50"
                              >
                                {confirming === msg.id ? '正在保存…' : '确认保存'}
                              </button>
                            )}
                          </div>
                          {/* 变更明细：确认前让用户看清会写入什么 */}
                          {msg.actionCard.fields.length > 0 && (
                            <dl className="space-y-1.5 p-3 text-xs">
                              {msg.actionCard.fields.map((item) => (
                                <div key={item.label} className="flex items-start justify-between gap-4">
                                  <dt className="shrink-0 text-[var(--gr-text-muted)]">{item.label}</dt>
                                  <dd className="min-w-0 text-right text-[var(--gr-text)]">
                                    {item.before !== undefined && (
                                      <span className="gr-v2-nums mr-1.5 text-[var(--gr-text-muted)] line-through">
                                        {item.before}
                                      </span>
                                    )}
                                    <span className="gr-v2-nums">{item.after}</span>
                                  </dd>
                                </div>
                              ))}
                            </dl>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              ))}

              {/* GoalRoute 2.0 神经符号白盒思维链、记忆溯源与生成式内嵌微组件 */}
              {(hasWhiteboxPanel || genUiItems.length > 0) && (
                <div className="space-y-2.5" data-testid="copilot-whitebox-stream">
                  {hasWhiteboxPanel && (
                    <>
                      <ThoughtChainCapsule
                        controlSteps={effectiveWhiteboxState.controlSteps}
                        latestSolverTelemetry={effectiveWhiteboxState.latestSolverTelemetry}
                        latestCriticEval={effectiveWhiteboxState.latestCriticEval}
                        latestGuardrailEval={effectiveWhiteboxState.latestGuardrailEval}
                        compact={compact}
                      />
                      <MemoryRecallBadges
                        recalls={effectiveWhiteboxState.memoryRecalls}
                        compact={compact}
                      />
                    </>
                  )}
                  {genUiItems.map((card) => (
                    <GenUiCardRenderer
                      key={card.id}
                      cardType={card.cardType}
                      title={card.title}
                      data={card.data}
                      onAction={handleGenUiAction}
                    />
                  ))}
                  {lastGenUiNotice && (
                    <p
                      role="status"
                      className="rounded-[10px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-3 py-1.5 text-[11px] text-[var(--gr-text-secondary)]"
                    >
                      {lastGenUiNotice}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {streamingText !== null && (
            <article className="space-y-3" aria-live="polite" data-streaming="true">
              <div
                className={`whitespace-pre-wrap leading-[1.7] text-[var(--gr-text)] ${
                  compact ? 'text-[13px]' : 'text-[14.5px]'
                }`}
              >
                {streamingText}
                <span
                  aria-hidden
                  className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse rounded-sm bg-[var(--gr-accent)] align-[-2px]"
                />
              </div>
            </article>
          )}
          {replying && (
            <div role="status" className="flex items-center gap-2 text-[12.5px] text-[var(--gr-text-secondary)]">
              <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--gr-accent)]" />
              规划助手正在思考…
            </div>
          )}
        </div>
      </div>

      {/* kokonutui / Raycast 级双层 AI 输入舱 */}
      <div className={`shrink-0 ${compact ? 'px-3 pb-3 pt-2' : 'px-5 pb-5 pt-2 sm:px-10'}`}>
        <div className={`mx-auto space-y-2 ${compact ? 'max-w-full' : 'max-w-[740px]'}`}>
          {/* 回复没有生成时，用户消息已保留，可以直接重试 */}
          {!replying &&
            !loading &&
            messageCount > 0 &&
            session?.messages[messageCount - 1]?.role === 'user' && (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--gr-warning-border)] px-3 py-2 text-xs text-[var(--gr-text-secondary)]"
                style={{ backgroundColor: 'var(--gr-warning-soft)' }}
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

          <div className="overflow-hidden rounded-[14px] border border-[var(--gr-border-strong)] bg-[var(--gr-surface)] shadow-[var(--gr-shadow-control)] transition-all focus-within:border-[var(--gr-ai-border,var(--gr-cyan-border,var(--gr-accent)))] focus-within:ring-2 focus-within:ring-[var(--gr-ai-soft,var(--gr-accent-soft))]">
            {attachedTask && (
              <div className="flex items-center justify-between gap-2 border-b border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-3 py-1.5 text-[11px]">
                <span className="truncate text-[var(--gr-text-secondary)]">
                  关联任务：
                  <strong className="font-medium text-[var(--gr-text)]">{attachedTask.title}</strong>
                </span>
                <button
                  type="button"
                  onClick={onClearAttachedTask}
                  aria-label="取消关联任务"
                  className="rounded-[6px] p-0.5 text-[var(--gr-text-muted)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
                >
                  <X className="size-3.5" aria-hidden />
                </button>
              </div>
            )}

            <div className="px-3.5 pt-2.5 pb-2">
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
                    void submit();
                  }
                }}
                placeholder={
                  compact
                    ? '让副驾调参、拆解微步或审阅提案…'
                    : '问 GoalRoute 规划新目标或调整现有路线…'
                }
                className={`block max-h-28 w-full resize-none bg-transparent leading-relaxed text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] outline-none disabled:opacity-60 ${
                  compact ? 'text-[13px]' : 'text-[14.5px]'
                }`}
              />
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-2.5 py-1.5">
              <div
                role="toolbar"
                aria-label="副驾神经符号快捷操作"
                className="flex min-w-0 flex-wrap items-center gap-1"
              >
                <button
                  type="button"
                  aria-pressed={activeScenario === 'capacity_tune'}
                  onClick={() => emitWhiteboxScenario('capacity_tune')}
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-all active:scale-[0.97] ${
                    activeScenario === 'capacity_tune'
                      ? 'border-[var(--gr-info-border)] bg-[var(--gr-accent-soft)] text-[var(--gr-accent-ink)]'
                      : 'border-[var(--gr-border)] bg-[var(--gr-surface)]/70 text-[var(--gr-text-secondary)] hover:border-[var(--gr-border-strong)] hover:bg-[var(--gr-surface)] hover:text-[var(--gr-text)]'
                  }`}
                >
                  <SlidersHorizontal className="size-3" aria-hidden />
                  容量调参
                </button>
                <button
                  type="button"
                  aria-pressed={activeScenario === 'friction_break'}
                  onClick={() => emitWhiteboxScenario('friction_break')}
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-all active:scale-[0.97] ${
                    activeScenario === 'friction_break'
                      ? 'border-[var(--gr-warning-border)] bg-[var(--gr-warning-soft)] text-[var(--gr-warning)]'
                      : 'border-[var(--gr-border)] bg-[var(--gr-surface)]/70 text-[var(--gr-text-secondary)] hover:border-[var(--gr-border-strong)] hover:bg-[var(--gr-surface)] hover:text-[var(--gr-text)]'
                  }`}
                >
                  <Zap className="size-3" aria-hidden />
                  5m 微步粉碎
                </button>
                <button
                  type="button"
                  aria-pressed={activeScenario === 'approval_diff'}
                  onClick={() => emitWhiteboxScenario('approval_diff')}
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-all active:scale-[0.97] ${
                    activeScenario === 'approval_diff'
                      ? 'border-[var(--gr-success-border)] bg-[var(--gr-success-soft)] text-[var(--gr-success)]'
                      : 'border-[var(--gr-border)] bg-[var(--gr-surface)]/70 text-[var(--gr-text-secondary)] hover:border-[var(--gr-border-strong)] hover:bg-[var(--gr-surface)] hover:text-[var(--gr-text)]'
                  }`}
                >
                  <ShieldCheck className="size-3" aria-hidden />
                  Diff 审批预演
                </button>
              </div>

              <button
                type="button"
                onClick={() => void submit()}
                disabled={!draft.trim() || sending || replying || loading}
                aria-label="发送消息"
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-[var(--gr-accent)] text-[var(--gr-on-accent)] shadow-[var(--gr-shadow-control)] transition-all hover:bg-[var(--gr-accent-hover)] active:scale-[0.96] disabled:opacity-35"
              >
                <ArrowUp className="size-3.5" aria-hidden />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
