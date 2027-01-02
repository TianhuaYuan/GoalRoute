// Renders the items produced by chatState's reducer. Adapted from the message list in
// huynguyengl99/pydantic-ai-ws-agent (MIT), web/src/App.tsx, extended for GoalRoute 2.0
// whitebox copilot stream: prompt-kit style ThoughtChainCapsule, MemoryRecallBadges,
// and GenUiCardRenderer.
import { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Brain,
  ChevronDown,
  Cpu,
  Gauge,
  Loader2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { ChatItem, ChatState } from './chatState';
import { ApprovalCard, ToolCallCard } from './Cards';
import { GenUiCardRenderer, type GenUiActionPayload } from './GenerativeCards';
import type {
  ControlStepKey,
  ControlStepPayload,
  ControlStepStatus,
  CriticEvalPayload,
  GuardrailEvalPayload,
  MemoryRecallPayload,
  SolverTelemetryPayload,
} from './wsClient';

const PIPELINE_STEPS: Array<{ key: ControlStepKey; defaultLabel: string }> = [
  { key: 'snapshot_read', defaultLabel: '快照读取' },
  { key: 'memory_calibrate', defaultLabel: '记忆校准' },
  { key: 'llm_draft', defaultLabel: '方案草案' },
  { key: 'cpsat_solve', defaultLabel: 'CP-SAT 求解' },
  { key: 'critic_arena', defaultLabel: '红蓝对抗审稿' },
  { key: 'proposal_stage', defaultLabel: '提案暂存' },
];

const STEP_STATUS_META: Record<
  ControlStepStatus,
  { label: string; color: string; bg: string; border: string; dot: string }
> = {
  running: {
    label: '运行中',
    color: 'var(--gr-accent-ink)',
    bg: 'var(--gr-accent-soft)',
    border: 'var(--gr-info-border)',
    dot: 'var(--gr-accent)',
  },
  passed: {
    label: '通过',
    color: 'var(--gr-success)',
    bg: 'var(--gr-success-soft)',
    border: 'var(--gr-success-border)',
    dot: 'var(--gr-success)',
  },
  revised: {
    label: '已修订',
    color: 'var(--gr-violet)',
    bg: 'var(--gr-violet-soft)',
    border: 'var(--gr-violet-border, var(--gr-border-strong))',
    dot: 'var(--gr-violet)',
  },
  fallback: {
    label: '降级',
    color: 'var(--gr-warning)',
    bg: 'var(--gr-warning-soft)',
    border: 'var(--gr-warning-border)',
    dot: 'var(--gr-warning)',
  },
  blocked: {
    label: '已拦截',
    color: 'var(--gr-danger)',
    bg: 'var(--gr-danger-soft)',
    border: 'var(--gr-danger-border)',
    dot: 'var(--gr-danger)',
  },
};

const MEMORY_KIND_LABELS: Record<string, string> = {
  PREFERENCE: '偏好',
  HABIT: '习惯',
  LESSON: '复盘教训',
  FACT: '事实',
};

export interface ThoughtChainCapsuleProps {
  controlSteps: ControlStepPayload[];
  latestSolverTelemetry?: SolverTelemetryPayload | null;
  latestCriticEval?: CriticEvalPayload | null;
  latestGuardrailEval?: GuardrailEvalPayload | null;
  defaultExpanded?: boolean;
  compact?: boolean;
}

/**
 * 曜石质感可折叠「思维链与求解过程胶囊」（参考 prompt-kit Chain of Thought）
 * 单行折叠胶囊 + 展开后左侧 1px 竖线轨道与 6px 状态点呈现 6 步控制流、耗时 ms、
 * CP-SAT 求解遥测、红蓝审稿评分与护栏红绿灯。
 */
export function ThoughtChainCapsule({
  controlSteps,
  latestSolverTelemetry = null,
  latestCriticEval = null,
  latestGuardrailEval = null,
  defaultExpanded = false,
  compact = false,
}: ThoughtChainCapsuleProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const reduceMotion = useReducedMotion();

  const stepMap = new Map<ControlStepKey, ControlStepPayload>(
    controlSteps.map((step) => [step.stepKey, step]),
  );
  const completedCount = controlSteps.filter(
    (step) => step.status === 'passed' || step.status === 'revised' || step.status === 'fallback',
  ).length;
  const runningStep = controlSteps.find((step) => step.status === 'running');
  const blockedStep = controlSteps.find((step) => step.status === 'blocked');
  const totalDurationMs = controlSteps.reduce((sum, step) => sum + (step.durationMs ?? 0), 0);

  const hasContent =
    controlSteps.length > 0 ||
    latestSolverTelemetry !== null ||
    latestCriticEval !== null ||
    latestGuardrailEval !== null;

  if (!hasContent) return null;

  const guardrailColor =
    latestGuardrailEval?.overall === 'blocked'
      ? 'var(--gr-danger)'
      : latestGuardrailEval?.overall === 'warn'
        ? 'var(--gr-warning)'
        : 'var(--gr-success)';
  const guardrailBg =
    latestGuardrailEval?.overall === 'blocked'
      ? 'var(--gr-danger-soft)'
      : latestGuardrailEval?.overall === 'warn'
        ? 'var(--gr-warning-soft)'
        : 'var(--gr-success-soft)';
  const guardrailBorder =
    latestGuardrailEval?.overall === 'blocked'
      ? 'var(--gr-danger-border)'
      : latestGuardrailEval?.overall === 'warn'
        ? 'var(--gr-warning-border)'
        : 'var(--gr-success-border)';
  const guardrailLabel =
    latestGuardrailEval?.overall === 'blocked'
      ? '护栏拦截'
      : latestGuardrailEval?.overall === 'warn'
        ? '护栏提醒'
        : '护栏通过';

  return (
    <section
      aria-label="思维链与求解过程"
      className="w-full min-w-0 overflow-hidden rounded-[14px] border border-[var(--gr-border)] bg-[var(--gr-surface)] text-[var(--gr-text)] shadow-[var(--gr-shadow-card)] transition-colors hover:border-[var(--gr-border-strong)]"
      style={{
        borderColor: blockedStep ? 'var(--gr-danger-border)' : undefined,
      }}
    >
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
        className={`flex w-full items-center justify-between gap-2 text-left transition-colors hover:bg-[var(--gr-surface-subtle)] ${
          compact ? 'px-3 py-2' : 'px-3.5 py-2.5'
        }`}
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-[8px] border border-[var(--gr-info-border)] bg-[var(--gr-accent-soft)] text-[var(--gr-accent-ink)]">
            {runningStep ? (
              <Loader2 className="size-3 animate-spin" aria-hidden />
            ) : (
              <Cpu className="size-3" aria-hidden />
            )}
          </span>
          <span className="text-[12.5px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
            思维链与求解过程
          </span>
          <span className="gr-v2-mono rounded-[6px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--gr-text-secondary)]">
            {completedCount}/{PIPELINE_STEPS.length} 步
          </span>
          {totalDurationMs > 0 && (
            <span className="gr-v2-mono text-[10px] text-[var(--gr-text-muted)]">
              {totalDurationMs}ms
            </span>
          )}
          {latestSolverTelemetry && (
            <span
              className="gr-v2-mono rounded-[6px] border px-1.5 py-0.5 text-[10px] font-medium"
              style={{
                backgroundColor:
                  latestSolverTelemetry.solverStatus === 'INFEASIBLE'
                    ? 'var(--gr-danger-soft)'
                    : 'var(--gr-success-soft)',
                borderColor:
                  latestSolverTelemetry.solverStatus === 'INFEASIBLE'
                    ? 'var(--gr-danger-border)'
                    : 'var(--gr-success-border)',
                color:
                  latestSolverTelemetry.solverStatus === 'INFEASIBLE'
                    ? 'var(--gr-danger)'
                    : 'var(--gr-success)',
              }}
            >
              CP-SAT {latestSolverTelemetry.solverStatus} · {latestSolverTelemetry.solveTimeMs}ms
            </span>
          )}
          {latestCriticEval && (
            <span
              className="gr-v2-mono rounded-[6px] border px-1.5 py-0.5 text-[10px] font-medium"
              style={{
                backgroundColor:
                  latestCriticEval.status === 'approve'
                    ? 'var(--gr-violet-soft)'
                    : 'var(--gr-warning-soft)',
                borderColor:
                  latestCriticEval.status === 'approve'
                    ? 'var(--gr-violet-border, var(--gr-border-strong))'
                    : 'var(--gr-warning-border)',
                color:
                  latestCriticEval.status === 'approve'
                    ? 'var(--gr-violet)'
                    : 'var(--gr-warning)',
              }}
            >
              审稿 {latestCriticEval.overallScore}/{latestCriticEval.passScore}
            </span>
          )}
          {latestGuardrailEval && (
            <span
              className="rounded-[6px] border px-1.5 py-0.5 text-[10px] font-medium"
              style={{
                backgroundColor: guardrailBg,
                borderColor: guardrailBorder,
                color: guardrailColor,
              }}
            >
              {guardrailLabel}
            </span>
          )}
        </div>
        <ChevronDown
          className={`size-4 shrink-0 text-[var(--gr-text-muted)] transition-transform duration-150 ${
            expanded ? 'rotate-180' : ''
          }`}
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
              reduceMotion ? { duration: 0 } : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }
            }
            className="overflow-hidden border-t border-[var(--gr-border)]"
          >
            <div className={compact ? 'space-y-2.5 p-3' : 'space-y-3 p-3.5'}>
              {/* prompt-kit 风格：左侧 1px 细竖线 + 6px 状态点，零厚重方框堆叠 */}
              <ol
                className="ml-2 space-y-2 border-l border-[var(--gr-border)] pl-3.5"
                aria-label="六步神经符号控制流"
              >
                {PIPELINE_STEPS.map((slot, index) => {
                  const arrived = stepMap.get(slot.key);
                  const meta = arrived ? STEP_STATUS_META[arrived.status] : null;
                  return (
                    <li
                      key={slot.key}
                      className="relative flex items-center justify-between gap-2 text-xs"
                    >
                      <span
                        aria-hidden
                        className={`absolute -left-[18px] size-1.5 rounded-full ${
                          arrived?.status === 'running' ? 'animate-pulse' : ''
                        }`}
                        style={{
                          backgroundColor: meta ? meta.dot : 'var(--gr-border-strong)',
                        }}
                      />
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="gr-v2-mono text-[10px] text-[var(--gr-text-muted)]">
                          0{index + 1}
                        </span>
                        <span
                          className={`truncate text-[12px] font-medium ${
                            arrived ? 'text-[var(--gr-text)]' : 'text-[var(--gr-text-muted)]'
                          }`}
                        >
                          {arrived?.label ?? slot.defaultLabel}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {arrived?.durationMs !== undefined && (
                          <span className="gr-v2-mono text-[10px] text-[var(--gr-text-muted)]">
                            {arrived.durationMs}ms
                          </span>
                        )}
                        <span
                          className="rounded-[6px] border px-1.5 py-0.5 text-[10px] font-medium"
                          style={
                            meta
                              ? {
                                  backgroundColor: meta.bg,
                                  borderColor: meta.border,
                                  color: meta.color,
                                }
                              : {
                                  backgroundColor: 'var(--gr-surface-subtle)',
                                  borderColor: 'var(--gr-border)',
                                  color: 'var(--gr-text-muted)',
                                }
                          }
                        >
                          {meta ? meta.label : '待执行'}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ol>

              {latestSolverTelemetry && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--gr-border)] pt-2.5 text-[11px]">
                  <span className="font-medium text-[var(--gr-text-secondary)]">CP-SAT 求解遥测</span>
                  <span className="gr-v2-mono gr-nums text-[var(--gr-text)]">
                    {latestSolverTelemetry.solverStatus} · {latestSolverTelemetry.solveTimeMs}ms · Gap{' '}
                    {(latestSolverTelemetry.optimalityGap * 100).toFixed(1)}% ·{' '}
                    {latestSolverTelemetry.variantsCount} 方案
                  </span>
                </div>
              )}

              {latestCriticEval && (
                <div className="space-y-1.5 border-t border-[var(--gr-border)] pt-2.5 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 font-medium text-[var(--gr-text-secondary)]">
                      <Sparkles className="size-3 text-[var(--gr-violet)]" aria-hidden />
                      红蓝对抗审稿（第 {latestCriticEval.round}/{latestCriticEval.maxRounds} 轮）
                    </span>
                    <span className="gr-v2-mono gr-nums font-semibold text-[var(--gr-text)]">
                      {latestCriticEval.overallScore} / {latestCriticEval.passScore} ·{' '}
                      {latestCriticEval.status === 'approve' ? '准予暂存' : '退回修订'}
                    </span>
                  </div>
                  <div className="gr-v2-mono gr-nums grid grid-cols-5 gap-1 text-center text-[10px]">
                    {(
                      [
                        ['可行', latestCriticEval.scores.feasibility],
                        ['容量', latestCriticEval.scores.capacity],
                        ['清晰', latestCriticEval.scores.clarity],
                        ['依赖', latestCriticEval.scores.dependency],
                        ['现实', latestCriticEval.scores.realism],
                      ] as const
                    ).map(([dim, val]) => (
                      <div
                        key={dim}
                        className="rounded-[8px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] py-1"
                      >
                        <div className="text-[var(--gr-text-muted)]">{dim}</div>
                        <div className="font-semibold text-[var(--gr-text)]">{val}</div>
                      </div>
                    ))}
                  </div>
                  {latestCriticEval.findings[0] && (
                    <p className="text-[11px] leading-relaxed text-[var(--gr-text-secondary)]">
                      焦点漏洞：{latestCriticEval.findings[0].vulnerability} →{' '}
                      <span className="text-[var(--gr-text)]">
                        {latestCriticEval.findings[0].minimumChange}
                      </span>
                    </p>
                  )}
                </div>
              )}

              {latestGuardrailEval && latestGuardrailEval.checks.length > 0 && (
                <div className="space-y-1.5 border-t border-[var(--gr-border)] pt-2.5 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 font-medium text-[var(--gr-text-secondary)]">
                      <ShieldCheck className="size-3" style={{ color: guardrailColor }} aria-hidden />
                      护栏矩阵校验
                    </span>
                    <span className="font-medium" style={{ color: guardrailColor }}>
                      {guardrailLabel}
                    </span>
                  </div>
                  <ul className="ml-1 space-y-1 border-l border-[var(--gr-border)] pl-2.5">
                    {latestGuardrailEval.checks.map((check) => {
                      const checkColor =
                        check.status === 'blocked'
                          ? 'var(--gr-danger)'
                          : check.status === 'warn'
                            ? 'var(--gr-warning)'
                            : 'var(--gr-success)';
                      return (
                        <li key={check.id} className="flex items-start justify-between gap-2">
                          <span className="min-w-0 text-[var(--gr-text)]">
                            <span
                              className="gr-v2-mono mr-1.5 font-semibold"
                              style={{ color: checkColor }}
                            >
                              [{check.tier}]
                            </span>
                            {check.label}
                          </span>
                          <span className="shrink-0 text-[10px] text-[var(--gr-text-muted)]">
                            {check.message}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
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
}

/**
 * 记忆召回溯源徽章条
 * 紧凑曜石胶囊展示召回条数与个人乐观系数 optimismRatio，点击展开逐条溯源（kind / memoryId / content）。
 */
export function MemoryRecallBadges({
  recalls,
  defaultExpanded = false,
  compact = false,
}: MemoryRecallBadgesProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const reduceMotion = useReducedMotion();

  if (recalls.length === 0) return null;

  const dedupedItems = new Map<string, { memoryId: string; kind: string; content: string }>();
  let latestOptimismRatio: number | undefined;
  for (const recall of recalls) {
    if (typeof recall.optimismRatio === 'number') {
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

  return (
    <section
      aria-label="记忆召回溯源"
      className="w-full min-w-0 overflow-hidden rounded-[10px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] text-[var(--gr-text)] shadow-[var(--gr-specular-top)] transition-colors hover:border-[var(--gr-border-strong)]"
    >
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
        className={`flex w-full items-center justify-between gap-2 text-left transition-colors hover:bg-[var(--gr-surface-hover)] ${
          compact ? 'px-3 py-1.5' : 'px-3 py-2'
        }`}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span
            className="inline-flex size-5 shrink-0 items-center justify-center rounded-[6px]"
            style={{ backgroundColor: 'var(--gr-violet-soft)', color: 'var(--gr-violet)' }}
          >
            <Brain className="size-3" aria-hidden />
          </span>
          <span className="text-[12px] font-medium text-[var(--gr-text)]">
            已召回 <strong className="gr-v2-mono">{totalCount}</strong> 条情景记忆
          </span>
          {latestOptimismRatio !== undefined && (
            <span
              className="gr-v2-mono inline-flex items-center gap-1 rounded-[6px] border px-1.5 py-0.5 text-[10px] font-medium"
              style={{
                backgroundColor: 'var(--gr-violet-soft)',
                borderColor: 'var(--gr-violet-border, var(--gr-border))',
                color: 'var(--gr-violet)',
              }}
            >
              <Gauge className="size-2.5" aria-hidden />
              乐观系数 {latestOptimismRatio.toFixed(2)}×
            </span>
          )}
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-[var(--gr-text-muted)]">
          <span>{expanded ? '收起溯源' : '查看溯源'}</span>
          <ChevronDown
            className={`size-3.5 transition-transform duration-150 ${expanded ? 'rotate-180' : ''}`}
            aria-hidden
          />
        </span>
      </button>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            key="memory-recall-list"
            initial={reduceMotion ? { opacity: 1 } : { opacity: 0, height: 0 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, height: 'auto' }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
            transition={
              reduceMotion ? { duration: 0 } : { duration: 0.16, ease: [0.22, 1, 0.36, 1] }
            }
            className="overflow-hidden border-t border-[var(--gr-border)] bg-[var(--gr-surface)]"
          >
            <ul className="space-y-2 p-2.5">
              {items.map((item) => (
                <li
                  key={item.memoryId}
                  className="border-l-2 pl-2.5 text-xs"
                  style={{ borderLeftColor: 'var(--gr-violet)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="rounded-[6px] px-1.5 py-0.5 text-[10px] font-semibold"
                      style={{
                        backgroundColor: 'var(--gr-violet-soft)',
                        color: 'var(--gr-violet)',
                      }}
                    >
                      {MEMORY_KIND_LABELS[item.kind.toUpperCase()] ?? item.kind}
                    </span>
                    <span className="gr-v2-mono text-[10px] text-[var(--gr-text-muted)]">
                      {item.memoryId}
                    </span>
                  </div>
                  <p className="mt-1 text-[12px] leading-relaxed text-[var(--gr-text-secondary)]">
                    {item.content}
                  </p>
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
  onDecide,
  onGenUiAction,
}: {
  item: ChatItem;
  onDecide?: (id: string, approved: boolean) => void;
  onGenUiAction?: (payload: GenUiActionPayload) => void;
}) {
  switch (item.kind) {
    case 'user':
      return (
        <div className="flex justify-end">
          <div className="max-w-[80%] rounded-2xl border border-[var(--gr-info-border,var(--gr-border))] bg-[var(--gr-accent-soft,var(--m3-primary-container))] px-3 py-2 text-sm text-[var(--gr-text,var(--m3-on-surface))] whitespace-pre-wrap">
            {item.text}
          </div>
        </div>
      );
    case 'assistant':
      return (
        <p className="text-sm text-[var(--gr-text,var(--m3-on-surface))] whitespace-pre-wrap" data-streaming={item.streaming || undefined}>
          {item.text}
          {item.streaming && (
            <span
              aria-label="正在输入"
              className="ml-0.5 inline-block h-3 w-1.5 animate-pulse bg-[var(--gr-accent,var(--m3-primary))]"
            />
          )}
        </p>
      );
    case 'tool':
      return <ToolCallCard item={item} />;
    case 'approval':
      return <ApprovalCard item={item} onDecide={(approved) => onDecide?.(item.id, approved)} />;
    case 'error':
      return (
        <p
          role="alert"
          className="rounded-md border border-[var(--gr-danger-border,var(--m3-danger))] bg-[var(--gr-danger-soft,transparent)] px-3 py-2 text-sm text-[var(--gr-danger,var(--m3-danger))]"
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
}

export function ChatStreamView({
  state,
  onDecide,
  onGenUiAction,
  showWhitebox = true,
  compact = false,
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
    <div className="aui flex flex-col gap-3" aria-live="polite">
      {hasWhitebox && (
        <div className="flex flex-col gap-2">
          <ThoughtChainCapsule
            controlSteps={controlSteps}
            latestSolverTelemetry={state.latestSolverTelemetry ?? null}
            latestCriticEval={state.latestCriticEval ?? null}
            latestGuardrailEval={state.latestGuardrailEval ?? null}
            compact={compact}
          />
          <MemoryRecallBadges recalls={memoryRecalls} compact={compact} />
        </div>
      )}
      {state.items.map((item) => (
        <Item
          key={item.id}
          item={item}
          onDecide={onDecide}
          onGenUiAction={onGenUiAction}
        />
      ))}
    </div>
  );
}
