// Renders the items produced by chatState's reducer. Adapted from the message list in
// huynguyengl99/pydantic-ai-ws-agent (MIT), web/src/App.tsx, rebuilt for GoalRoute 4.0:
// single-line ghost ThoughtChainCapsule, restrained hairline MemoryRecallBadges,
// >=13px CJK typography floor, dual-theme tokens, 380px narrow layout, and plain-language copy.
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { BookOpen, ChevronDown } from 'lucide-react';
import type { ChatItem, ChatState } from './chatState';
import { ApprovalCard, ToolCallCard } from './Cards';
import { GenUiCardRenderer, type GenUiActionPayload } from './GenerativeCards';
import { sanitizeAssistantCopy } from './replySanitizer';
import { useNarrowContainer } from './useNarrowContainer';
import { useXrayMode } from './useXrayMode';
import type {
  ControlStepKey,
  ControlStepPayload,
  ControlStepStatus,
  CriticEvalPayload,
  GuardrailEvalPayload,
  MemoryRecallPayload,
  SolverTelemetryPayload,
} from './wsClient';

const PIPELINE_STEPS: Array<{
  key: ControlStepKey;
  humanLabel: string;
  techLabel: string;
}> = [
  { key: 'snapshot_read', humanLabel: '读取当前计划', techLabel: '快照读取' },
  { key: 'memory_calibrate', humanLabel: '参考你的习惯节奏', techLabel: '记忆校准' },
  { key: 'llm_draft', humanLabel: '起草排期建议', techLabel: '方案草案' },
  { key: 'cpsat_solve', humanLabel: '测算时间排布', techLabel: 'CP-SAT 求解' },
  { key: 'critic_arena', humanLabel: '复核排期风险', techLabel: '红蓝对抗审稿' },
  { key: 'proposal_stage', humanLabel: '整理变更预览', techLabel: '提案暂存' },
];

const JARGON_LABEL_MAP: Record<string, string> = {
  快照读取: '读取当前计划',
  记忆校准: '参考你的习惯节奏',
  方案草案: '起草排期建议',
  'CP-SAT 求解': '测算时间排布',
  红蓝对抗审稿: '复核排期风险',
  提案暂存: '整理变更预览',
};

const STEP_STATUS_META: Record<
  ControlStepStatus,
  { humanLabel: string; techLabel: string; dot: string; tone: string }
> = {
  running: {
    humanLabel: '进行中',
    techLabel: '运行中',
    dot: 'var(--gr-text-secondary)',
    tone: 'var(--gr-text-secondary)',
  },
  passed: {
    humanLabel: '完成',
    techLabel: 'passed',
    dot: 'var(--gr-text-muted)',
    tone: 'var(--gr-text-muted)',
  },
  revised: {
    humanLabel: '已优化',
    techLabel: 'revised',
    dot: 'var(--gr-text-secondary)',
    tone: 'var(--gr-text-secondary)',
  },
  fallback: {
    humanLabel: '已兜底',
    techLabel: 'fallback',
    dot: 'var(--gr-warning)',
    tone: 'var(--gr-warning)',
  },
  blocked: {
    humanLabel: '已拦截',
    techLabel: 'blocked',
    dot: 'var(--gr-danger)',
    tone: 'var(--gr-danger)',
  },
};

const MEMORY_KIND_LABELS: Record<string, string> = {
  PREFERENCE: '偏好',
  HABIT: '习惯',
  LESSON: '复盘',
  FACT: '背景',
};

function formatHumanStepLabel(step: ControlStepPayload): string {
  const mapped = JARGON_LABEL_MAP[step.label];
  if (mapped) return mapped;
  const slot = PIPELINE_STEPS.find((item) => item.key === step.stepKey);
  return step.label.trim() || slot?.humanLabel || '分析排期';
}

export interface ThoughtChainCapsuleProps {
  controlSteps: ControlStepPayload[];
  latestSolverTelemetry?: SolverTelemetryPayload | null;
  latestCriticEval?: CriticEvalPayload | null;
  latestGuardrailEval?: GuardrailEvalPayload | null;
  defaultExpanded?: boolean;
  compact?: boolean;
  /** 可选覆盖透视态；默认自动监听 `document.documentElement.dataset.xray` */
  xray?: boolean;
}

/**
 * Dia 风格单行幽灵折叠思考条：
 * - 默认零底色、零边框，单行 13px 次级字展示「已完成排期分析 · 380ms」（运行中配脉冲微点）；
 * - 展开时不套外框，直接以 1px 细竖脊串起人话步骤与耗时；
 * - 仅在 `data-xray="true"` 引擎盖模式下展开 CP-SAT 求解指标、Critic 五维分与 L0–L3 护栏明细。
 */
export function ThoughtChainCapsule({
  controlSteps,
  latestSolverTelemetry = null,
  latestCriticEval = null,
  latestGuardrailEval = null,
  defaultExpanded = false,
  compact = false,
  xray: xrayProp,
}: ThoughtChainCapsuleProps) {
  const docXray = useXrayMode();
  const xray = xrayProp ?? docXray;
  const { ref, isNarrow } = useNarrowContainer(compact ? true : undefined);
  const [expanded, setExpanded] = useState(defaultExpanded);
  const userToggledRef = useRef(false);
  const reduceMotion = useReducedMotion();

  const stepMap = new Map<ControlStepKey, ControlStepPayload>(
    controlSteps.map((step) => [step.stepKey, step]),
  );
  const completedCount = controlSteps.filter(
    (step) => step.status === 'passed' || step.status === 'revised' || step.status === 'fallback',
  ).length;
  const runningStep = controlSteps.find((step) => step.status === 'running');
  const blockedStep = controlSteps.find((step) => step.status === 'blocked');
  const stepDurationMs = controlSteps.reduce((sum, step) => sum + (step.durationMs ?? 0), 0);
  const totalDurationMs =
    stepDurationMs > 0 ? stepDurationMs : (latestSolverTelemetry?.solveTimeMs ?? 0);

  // 运行完成时，若用户未手动展开则保持/自动收合为单行幽灵条
  const prevRunningRef = useRef(Boolean(runningStep));
  useEffect(() => {
    const isRunningNow = Boolean(runningStep);
    if (prevRunningRef.current && !isRunningNow && !userToggledRef.current) {
      setExpanded(false);
    }
    prevRunningRef.current = isRunningNow;
  }, [runningStep]);

  const hasContent =
    controlSteps.length > 0 ||
    latestSolverTelemetry !== null ||
    latestCriticEval !== null ||
    latestGuardrailEval !== null;

  if (!hasContent) return null;

  const isGuardrailBlocked = latestGuardrailEval?.overall === 'blocked' || Boolean(blockedStep);
  const summaryText = runningStep
    ? `正在${formatHumanStepLabel(runningStep)}…`
    : isGuardrailBlocked
      ? `已拦截高风险变更${totalDurationMs > 0 ? ` · ${totalDurationMs}ms` : ''}`
      : totalDurationMs > 0
        ? `已完成排期分析 · ${totalDurationMs}ms`
        : completedCount > 0
          ? `思考过程 · 已完成 ${completedCount} 步`
          : '思考过程';

  const handleToggle = () => {
    userToggledRef.current = true;
    setExpanded((prev) => !prev);
  };

  return (
    <section
      ref={ref}
      aria-label="思考过程"
      data-narrow={isNarrow ? 'true' : 'false'}
      className="w-full min-w-0"
    >
      <button
        type="button"
        aria-expanded={expanded}
        onClick={handleToggle}
        data-testid="thought-chain-trigger"
        className="group inline-flex max-w-full flex-wrap items-center gap-2 py-1 text-left text-[13px] leading-snug text-[var(--gr-text-muted)] transition-colors hover:text-[var(--gr-text-secondary)]"
      >
        <span
          aria-hidden
          className={`size-1.5 shrink-0 rounded-full ${runningStep ? 'animate-pulse' : ''}`}
          style={{
            backgroundColor: isGuardrailBlocked
              ? 'var(--gr-danger)'
              : runningStep
                ? 'var(--gr-text-secondary)'
                : 'var(--gr-text-muted)',
          }}
        />
        <span className="gr-v2-nums break-words font-normal">{summaryText}</span>
        {xray && latestSolverTelemetry && (
          <span className="gr-v2-mono shrink-0 text-[13px] text-[var(--gr-text-muted)]">
            [{latestSolverTelemetry.solverStatus} · {latestSolverTelemetry.solveTimeMs}ms]
          </span>
        )}
        <ChevronDown
          className={`size-4 shrink-0 text-[var(--gr-text-muted)] transition-transform duration-150 ${
            expanded ? 'rotate-180' : ''
          }`}
          strokeWidth={1.5}
          aria-hidden
        />
      </button>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            key="thought-chain-body"
            initial={reduceMotion ? { opacity: 1 } : { opacity: 0, height: 0 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, height: 'auto' }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
            transition={
              reduceMotion ? { duration: 0 } : { duration: 0.16, ease: [0.22, 1, 0.36, 1] }
            }
            className="overflow-hidden"
          >
            {/* 零外框：1px 细竖脊直接串起人话步骤与可选 X-Ray 底层参数 */}
            <div
              className={`ml-[3px] mt-1.5 border-l border-[var(--gr-border)] pl-3.5 ${
                compact || isNarrow ? 'space-y-2 py-0.5' : 'space-y-2.5 py-1'
              }`}
            >
              <ol className="space-y-2" aria-label="思考步骤明细">
                {PIPELINE_STEPS.map((slot) => {
                  const arrived = stepMap.get(slot.key);
                  const meta = arrived ? STEP_STATUS_META[arrived.status] : null;
                  const displayLabel = arrived
                    ? xray
                      ? `${arrived.label} (${slot.key})`
                      : formatHumanStepLabel(arrived)
                    : xray
                      ? `${slot.techLabel} (${slot.key})`
                      : slot.humanLabel;
                  return (
                    <li
                      key={slot.key}
                      className="relative flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[13px] leading-[1.55]"
                    >
                      <span
                        aria-hidden
                        className={`absolute -left-[17px] top-[9px] size-[5px] rounded-full ${
                          arrived?.status === 'running' ? 'animate-pulse' : ''
                        }`}
                        style={{
                          backgroundColor: meta ? meta.dot : 'var(--gr-border-strong)',
                        }}
                      />
                      <span
                        className={`min-w-0 break-words ${
                          arrived
                            ? 'text-[var(--gr-text-secondary)]'
                            : 'text-[var(--gr-text-muted)]'
                        }`}
                      >
                        {displayLabel}
                      </span>
                      <span className="gr-v2-mono shrink-0 text-[13px] text-[var(--gr-text-muted)]">
                        {arrived?.durationMs !== undefined
                          ? `${arrived.durationMs}ms`
                          : meta
                            ? xray
                              ? meta.techLabel
                              : meta.humanLabel
                            : '待执行'}
                      </span>
                    </li>
                  );
                })}
              </ol>

              {/* 默认视图：1 行克制人话风险与安全提示；不堆砌研发黑话 */}
              {!xray && latestCriticEval?.findings[0] && (
                <p className="break-words border-t border-[var(--gr-border)] pt-2 text-[13px] leading-[1.6] text-[var(--gr-text-muted)]">
                  复核提示：{latestCriticEval.findings[0].vulnerability}；
                  <span className="text-[var(--gr-text-secondary)]">
                    {latestCriticEval.findings[0].minimumChange}
                  </span>
                </p>
              )}

              {!xray && latestGuardrailEval && (
                <p className="break-words text-[13px] leading-[1.6] text-[var(--gr-text-muted)]">
                  {latestGuardrailEval.overall === 'blocked'
                    ? '安全拦截：当前操作触发保护规则，未自动修改计划。'
                    : latestGuardrailEval.overall === 'warn'
                      ? '安全提示：请核对变更前后差异后再确认生效。'
                      : '安全确认：已完成任务保持只读，变更须由你确认后保存。'}
                </p>
              )}

              {/* X-Ray 引擎盖模式：展示 CP-SAT / Critic 五维 / Guardrail L0–L3 原始参数 */}
              {xray && latestSolverTelemetry && (
                <div className="border-t border-[var(--gr-border)] pt-2 text-[13px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[var(--gr-text-muted)]">CP-SAT 求解遥测</span>
                    <span className="gr-v2-mono break-words text-[var(--gr-text-secondary)]">
                      {latestSolverTelemetry.solverStatus} · {latestSolverTelemetry.solveTimeMs}ms ·
                      Gap {(latestSolverTelemetry.optimalityGap * 100).toFixed(1)}% ·{' '}
                      {latestSolverTelemetry.variantsCount} 方案
                    </span>
                  </div>
                </div>
              )}

              {xray && latestCriticEval && (
                <div className="space-y-1 border-t border-[var(--gr-border)] pt-2 text-[13px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[var(--gr-text-muted)]">
                      Critic Arena · R{latestCriticEval.round}/{latestCriticEval.maxRounds}
                    </span>
                    <span className="gr-v2-mono text-[var(--gr-text-secondary)]">
                      {latestCriticEval.overallScore}/{latestCriticEval.passScore} ·{' '}
                      {latestCriticEval.status}
                    </span>
                  </div>
                  <div className="gr-v2-mono flex flex-wrap gap-x-3 gap-y-0.5 text-[13px] text-[var(--gr-text-muted)]">
                    <span>feasibility {latestCriticEval.scores.feasibility}</span>
                    <span>capacity {latestCriticEval.scores.capacity}</span>
                    <span>clarity {latestCriticEval.scores.clarity}</span>
                    <span>dependency {latestCriticEval.scores.dependency}</span>
                    <span>realism {latestCriticEval.scores.realism}</span>
                  </div>
                </div>
              )}

              {xray && latestGuardrailEval && latestGuardrailEval.checks.length > 0 && (
                <ul className="space-y-1.5 border-t border-[var(--gr-border)] pt-2 text-[13px]">
                  {latestGuardrailEval.checks.map((check) => (
                    <li
                      key={check.id}
                      className={`flex gap-2 ${
                        isNarrow ? 'flex-col items-start' : 'flex-wrap items-start justify-between'
                      }`}
                    >
                      <span className="min-w-0 break-words text-[var(--gr-text-secondary)]">
                        <span className="gr-v2-mono mr-1.5 text-[var(--gr-text-muted)]">
                          [{check.tier}]
                        </span>
                        {check.label}
                      </span>
                      <span className="shrink-0 text-[13px] text-[var(--gr-text-muted)]">
                        {check.message}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

export interface MemoryRecallBadgesProps {
  recalls: MemoryRecallPayload[];
  defaultExpanded?: boolean;
  compact?: boolean;
  /** 可选覆盖透视态；默认自动监听 `document.documentElement.dataset.xray` */
  xray?: boolean;
}

/**
 * 极简细行「参考记忆」折叠条：
 * - 零外框、零彩色胶囊，不抢消息主体视觉焦点；
 * - 无真实记忆条目时自动静默（绝不对 0 样本账号虚构记忆或 1.38× 系数）；
 * - 点击展开 1px 细竖线明细；X-Ray 模式下附加显示 memoryId 与 optimismRatio。
 */
export function MemoryRecallBadges({
  recalls,
  defaultExpanded = false,
  compact = false,
  xray: xrayProp,
}: MemoryRecallBadgesProps) {
  const docXray = useXrayMode();
  const xray = xrayProp ?? docXray;
  const [expanded, setExpanded] = useState(defaultExpanded);
  const reduceMotion = useReducedMotion();

  if (recalls.length === 0) return null;

  const dedupedItems = new Map<string, { memoryId: string; kind: string; content: string }>();
  let latestOptimismRatio: number | undefined;
  for (const recall of recalls) {
    if (typeof recall.optimismRatio === 'number' && Number.isFinite(recall.optimismRatio)) {
      latestOptimismRatio = recall.optimismRatio;
    }
    for (const item of recall.items) {
      dedupedItems.set(item.memoryId, item);
    }
  }
  const items = Array.from(dedupedItems.values());
  const totalCount =
    items.length > 0
      ? items.length
      : new Set(recalls.flatMap((recall) => recall.memoryIds)).size;

  if (totalCount === 0) return null;

  return (
    <section aria-label="参考记忆" className="w-full min-w-0">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
        className="inline-flex max-w-full flex-wrap items-center gap-1.5 py-0.5 text-left text-[13px] text-[var(--gr-text-muted)] transition-colors hover:text-[var(--gr-text-secondary)]"
      >
        <BookOpen className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
        <span className="gr-v2-nums">参考记忆 · {totalCount} 条</span>
        {xray && latestOptimismRatio !== undefined && (
          <span className="gr-v2-mono text-[13px] text-[var(--gr-text-muted)]">
            · optimismRatio {latestOptimismRatio.toFixed(2)}×
          </span>
        )}
        <ChevronDown
          className={`size-4 shrink-0 transition-transform duration-150 ${
            expanded ? 'rotate-180' : ''
          }`}
          strokeWidth={1.5}
          aria-hidden
        />
      </button>

      <AnimatePresence initial={false}>
        {expanded && items.length > 0 && (
          <motion.div
            key="memory-recall-list"
            initial={reduceMotion ? { opacity: 1 } : { opacity: 0, height: 0 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, height: 'auto' }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
            transition={
              reduceMotion ? { duration: 0 } : { duration: 0.14, ease: [0.22, 1, 0.36, 1] }
            }
            className="overflow-hidden"
          >
            <ul
              className={`ml-[5px] mt-1 border-l border-[var(--gr-border)] pl-3 ${
                compact ? 'space-y-2 py-0.5' : 'space-y-2.5 py-1'
              }`}
            >
              {items.map((item) => (
                <li key={item.memoryId} className="text-[13px] leading-[1.6]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[13px] font-medium text-[var(--gr-text-secondary)]">
                      {MEMORY_KIND_LABELS[item.kind.toUpperCase()] ?? item.kind}
                    </span>
                    {xray && (
                      <span className="gr-v2-mono text-[13px] text-[var(--gr-text-muted)]">
                        {item.memoryId}
                      </span>
                    )}
                  </div>
                  <p className="break-words text-[var(--gr-text-muted)]">{item.content}</p>
                </li>
              ))}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

function Item({
  item,
  xray,
  onDecide,
  onGenUiAction,
}: {
  item: ChatItem;
  xray?: boolean;
  onDecide?: (id: string, approved: boolean) => void;
  onGenUiAction?: (payload: GenUiActionPayload) => void;
}) {
  switch (item.kind) {
    case 'user':
      return (
        <div className="flex justify-end">
          <div className="max-w-[85%] break-words whitespace-pre-wrap rounded-[12px] bg-[var(--gr-surface-subtle)] px-3.5 py-2.5 text-[14.5px] leading-[1.65] text-[var(--gr-text)]">
            {item.text}
          </div>
        </div>
      );
    case 'assistant': {
      const cleanText = sanitizeAssistantCopy(item.text, { xray });
      return (
        <p
          className="break-words whitespace-pre-wrap text-[14.5px] leading-[1.65] text-[var(--gr-text)]"
          data-streaming={item.streaming || undefined}
        >
          {cleanText}
          {item.streaming && (
            <span
              aria-label="正在输入"
              className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-[var(--gr-text-secondary)]"
            />
          )}
        </p>
      );
    }
    case 'tool':
      return <ToolCallCard item={item} />;
    case 'approval':
      return <ApprovalCard item={item} onDecide={(approved) => onDecide?.(item.id, approved)} />;
    case 'error':
      return (
        <p
          role="alert"
          className="break-words border-l-2 border-[var(--gr-danger)] py-1 pl-3 text-[14.5px] leading-[1.65] text-[var(--gr-danger)]"
        >
          {item.detail}
        </p>
      );
    case 'gen_ui_card':
      return (
        <GenUiCardRenderer
          cardType={item.cardType}
          title={item.title}
          data={item.data}
          xray={xray}
          onAction={onGenUiAction}
        />
      );
  }
}

export type ChatStreamViewState = Pick<ChatState, 'items'> &
  Partial<
    Pick<
      ChatState,
      | 'controlSteps'
      | 'memoryRecalls'
      | 'latestCriticEval'
      | 'latestSolverTelemetry'
      | 'latestGuardrailEval'
    >
  >;

export interface ChatStreamViewProps {
  state: ChatStreamViewState;
  onDecide?: (id: string, approved: boolean) => void;
  onGenUiAction?: (payload: GenUiActionPayload) => void;
  showWhitebox?: boolean;
  compact?: boolean;
  xray?: boolean;
}

export function ChatStreamView({
  state,
  onDecide,
  onGenUiAction,
  showWhitebox = true,
  compact = false,
  xray,
}: ChatStreamViewProps) {
  const controlSteps = state.controlSteps ?? [];
  const memoryRecalls = state.memoryRecalls ?? [];
  const hasWhitebox =
    showWhitebox &&
    (controlSteps.length > 0 ||
      memoryRecalls.length > 0 ||
      Boolean(state.latestCriticEval) ||
      Boolean(state.latestSolverTelemetry) ||
      Boolean(state.latestGuardrailEval));

  return (
    <div className="aui flex min-w-0 flex-col gap-5" aria-live="polite">
      {hasWhitebox && (
        <div className="flex min-w-0 flex-col gap-1.5">
          <ThoughtChainCapsule
            controlSteps={controlSteps}
            latestSolverTelemetry={state.latestSolverTelemetry ?? null}
            latestCriticEval={state.latestCriticEval ?? null}
            latestGuardrailEval={state.latestGuardrailEval ?? null}
            compact={compact}
            xray={xray}
          />
          <MemoryRecallBadges recalls={memoryRecalls} compact={compact} xray={xray} />
        </div>
      )}
      {state.items.map((item) => (
        <Item
          key={item.id}
          item={item}
          xray={xray}
          onDecide={onDecide}
          onGenUiAction={onGenUiAction}
        />
      ))}
    </div>
  );
}
