import {
  ArrowRight,
  BookOpen,
  Brain,
  CheckCircle2,
  Circle,
  Compass,
  Loader2,
  MessageCircle,
  Play,
  Sparkles,
  X,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { GR_REDUCED_FADE, GR_SPRINGS } from '../../shared/motion/motionTokens';
import type {
  AgentMissionIntent,
  AgentMissionResponseDto,
  MissionSuggestedActionDto,
  StartFocusPayload,
} from './types';

export interface MissionRunnerCardProps {
  mission: AgentMissionResponseDto | null;
  isRunning: boolean;
  runningInstruction?: string;
  onClose?: () => void;
  onReviewProposal?: (proposalId: string, goalId?: string | null) => void;
  onStartFocus?: (task: StartFocusPayload) => void;
  onOpenSandbox?: (goalId?: string | null) => void;
  onOpenConnect?: () => void;
}

const INTENT_LABEL: Record<AgentMissionIntent, string> = {
  replan: '排期重平衡',
  friction_break: '5 分钟破冰拆解',
  daily_brief: '今日精力简报',
  dream_review: '节奏复盘提炼',
  ecosystem_sync: '外部信号核验',
};

const RUNNING_PLACEHOLDER_STEPS = [
  { key: 'read', label: '读取活跃目标与本周真实负荷' },
  { key: 'memory', label: '召回个人长期习惯与生效方法卡' },
  { key: 'plan', label: '推演可行排期并逐项核验约束' },
];

export function MissionRunnerCard({
  mission,
  isRunning,
  runningInstruction,
  onClose,
  onReviewProposal,
  onStartFocus,
  onOpenSandbox,
  onOpenConnect,
}: MissionRunnerCardProps) {
  const prefersReduced = useReducedMotion();
  const transition = prefersReduced ? GR_REDUCED_FADE : GR_SPRINGS.popover;

  const handleAction = (action: MissionSuggestedActionDto) => {
    const payload = action.payload ?? {};
    const goalId = typeof payload.goalId === 'string' ? payload.goalId : null;
    if (action.type === 'review_proposal') {
      const proposalId =
        typeof payload.proposalId === 'string'
          ? payload.proposalId
          : (mission?.proposalId ?? '');
      if (proposalId) {
        onReviewProposal?.(proposalId, goalId);
      }
      return;
    }
    if (action.type === 'start_5min') {
      const firstMicro = mission?.microSteps[0];
      onStartFocus?.({
        taskId:
          typeof payload.taskId === 'string'
            ? payload.taskId
            : (mission?.missionId ?? 'mission_focus_5m'),
        goalId,
        title: firstMicro?.title ?? mission?.headline ?? '立刻开始 5 分钟专注',
        plannedMinutes:
          typeof payload.plannedMinutes === 'number'
            ? payload.plannedMinutes
            : (firstMicro?.plannedMinutes ?? 5),
      });
      return;
    }
    if (action.type === 'open_sandbox') {
      onOpenSandbox?.(goalId);
      return;
    }
    if (action.type === 'open_connect') {
      onOpenConnect?.();
    }
  };

  const resolvedActions: MissionSuggestedActionDto[] = (() => {
    if (!mission) return [];
    if (mission.suggestedActions.length > 0) return mission.suggestedActions;
    const defaults: MissionSuggestedActionDto[] = [];
    if (mission.proposalId) {
      defaults.push({
        type: 'review_proposal',
        label: '审阅并确认变更',
        payload: { proposalId: mission.proposalId },
      });
    }
    defaults.push({ type: 'start_5min', label: '立刻专注 5 分钟', payload: { plannedMinutes: 5 } });
    defaults.push({ type: 'open_sandbox', label: '进入时间沙盘', payload: {} });
    return defaults;
  })();

  return (
    <motion.section
      layout
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={transition}
      aria-label="自主任务执行轨迹"
      className="gr-home-mission-card mx-auto w-full max-w-[840px] rounded-[16px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] p-6 sm:p-7"
    >
      {isRunning && !mission ? (
        <div className="space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 text-[13px] font-medium text-[var(--gr-accent-text)]">
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} aria-hidden="true" />
                <span>个人助手正在串联推演</span>
              </div>
              <h2 className="text-[18px] font-semibold leading-[1.4] text-[var(--gr-ink-1)]">
                {runningInstruction || '正在整理你的目标上下文与本周精力安排'}
              </h2>
            </div>
          </div>

          <ol className="space-y-3 border-t border-[var(--gr-border)] pt-4">
            {RUNNING_PLACEHOLDER_STEPS.map((step, index) => (
              <li
                key={step.key}
                className="flex items-center gap-3 text-[14.5px] leading-[1.6] text-[var(--gr-ink-2)]"
              >
                {index === 0 ? (
                  <Loader2
                    className="h-4 w-4 shrink-0 animate-spin text-[var(--gr-accent-text)]"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                ) : (
                  <Circle
                    className="h-4 w-4 shrink-0 text-[var(--gr-ink-3)]"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                )}
                <span>{step.label}</span>
              </li>
            ))}
          </ol>
        </div>
      ) : mission ? (
        <div className="space-y-6">
          {/* 顶栏：意图标签 + 总耗时 + 收起 */}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--gr-accent-soft)] px-3 py-1 text-[13px] font-medium text-[var(--gr-accent-text)]">
                  <Sparkles className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  <span>{INTENT_LABEL[mission.intent]}</span>
                </span>
                <span className="tabular-nums text-[13px] text-[var(--gr-ink-3)]">
                  共耗时 {mission.durationMs} 毫秒
                </span>
                {mission.notifiedWechat && (
                  <span className="inline-flex items-center gap-1.5 text-[13px] text-[var(--gr-ink-2)]">
                    <MessageCircle className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                    <span>已同步推送微信</span>
                  </span>
                )}
              </div>

              <h2 className="text-[19px] font-semibold leading-[1.4] text-[var(--gr-ink-1)]">
                {mission.headline}
              </h2>
              <p className="text-[14.5px] leading-[1.65] text-[var(--gr-ink-2)]">
                {mission.summary}
              </p>
            </div>

            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="收起任务执行结果"
                className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-[8px] border border-[var(--gr-border)] px-2.5 text-[13px] font-medium text-[var(--gr-ink-2)] transition-colors hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-ink-1)]"
              >
                <X className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                <span>收起</span>
              </button>
            )}
          </div>

          {/* 步骤执行时间轴 */}
          {mission.steps.length > 0 && (
            <div className="border-t border-[var(--gr-border)] pt-5">
              <div className="mb-3.5 text-[13px] font-medium text-[var(--gr-ink-3)]">
                执行轨迹（{mission.steps.length} 步）
              </div>
              <ol className="relative space-y-3.5">
                {mission.steps.map((step, idx) => {
                  const isLast = idx === mission.steps.length - 1;
                  return (
                    <li key={step.key} className="relative flex items-start gap-3.5">
                      {!isLast && (
                        <span
                          aria-hidden="true"
                          className="absolute left-[7.5px] top-5 bottom-[-16px] w-px bg-[var(--gr-border-strong)]"
                        />
                      )}
                      <span className="relative z-10 mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center bg-[var(--bg-surface)]">
                        {step.status === 'running' ? (
                          <Loader2
                            className="h-4 w-4 animate-spin text-[var(--gr-accent-text)]"
                            strokeWidth={1.5}
                            aria-hidden="true"
                          />
                        ) : (
                          <CheckCircle2
                            className="h-4 w-4 text-[var(--gr-accent-text)]"
                            strokeWidth={1.5}
                            aria-hidden="true"
                          />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="text-[14.5px] font-medium leading-[1.55] text-[var(--gr-ink-1)]">
                            {step.label}
                          </span>
                          <span className="tabular-nums text-[13px] text-[var(--gr-ink-3)]">
                            {step.durationMs} 毫秒
                          </span>
                        </div>
                        {step.detail && (
                          <p className="mt-0.5 text-[13.5px] leading-[1.6] text-[var(--gr-ink-2)]">
                            {step.detail}
                          </p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}

          {/* 召回记忆与生效方法卡 */}
          {(mission.recalledMemories.length > 0 || mission.appliedSkills.length > 0) && (
            <div className="grid gap-4 border-t border-[var(--gr-border)] pt-5 sm:grid-cols-2">
              {mission.recalledMemories.length > 0 && (
                <div className="space-y-2.5">
                  <div className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--gr-ink-3)]">
                    <Brain className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                    <span>召回的个人习惯</span>
                  </div>
                  <ul className="space-y-2">
                    {mission.recalledMemories.map((mem) => (
                      <li
                        key={mem.memoryId}
                        className="border-l-2 border-[var(--gr-accent-border)] pl-3 text-[14px] leading-[1.6] text-[var(--gr-ink-2)]"
                      >
                        {mem.content}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {mission.appliedSkills.length > 0 && (
                <div className="space-y-2.5">
                  <div className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--gr-ink-3)]">
                    <BookOpen className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                    <span>生效的方法卡</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {mission.appliedSkills.map((skill) => (
                      <span
                        key={skill.skillId}
                        className="inline-flex items-center rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--gr-surface-subtle)] px-3 py-1.5 text-[13.5px] font-medium text-[var(--gr-ink-1)]"
                      >
                        {skill.title}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 微步清单（如为破冰拆解） */}
          {mission.microSteps.length > 0 && (
            <div className="space-y-2.5 border-t border-[var(--gr-border)] pt-5">
              <div className="text-[13px] font-medium text-[var(--gr-ink-3)]">
                5 分钟零阻力起步清单
              </div>
              <ol className="divide-y divide-[var(--gr-border)]">
                {mission.microSteps.map((step, idx) => (
                  <li key={`${step.title}-${idx}`} className="flex items-start justify-between gap-4 py-3 first:pt-1 last:pb-0">
                    <div className="flex min-w-0 items-start gap-3">
                      <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--gr-accent-soft)] tabular-nums text-[13px] font-semibold text-[var(--gr-accent-text)]">
                        {idx + 1}
                      </span>
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-[14.5px] font-medium leading-[1.6] text-[var(--gr-ink-1)]">
                          {step.title}
                        </div>
                        {step.completionCriteria && (
                          <div className="text-[13.5px] leading-[1.6] text-[var(--gr-ink-2)]">
                            验收：{step.completionCriteria}
                          </div>
                        )}
                      </div>
                    </div>
                    <span className="shrink-0 tabular-nums text-[13px] font-medium text-[var(--gr-ink-3)]">
                      {step.plannedMinutes} 分钟
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {/* 底部直出主动作栏 */}
          <div className="flex flex-wrap items-center gap-3 border-t border-[var(--gr-border)] pt-5">
            {resolvedActions.map((action, idx) => {
              const isPrimary = idx === 0;
              return (
                <button
                  key={`${action.type}-${idx}`}
                  type="button"
                  onClick={() => handleAction(action)}
                  className={
                    isPrimary
                      ? 'gr-cta-primary inline-flex h-10 cursor-pointer items-center gap-2 px-4 text-[14.5px] font-medium'
                      : 'inline-flex h-10 cursor-pointer items-center gap-2 rounded-[8px] border border-[var(--gr-border-strong)] bg-transparent px-4 text-[14px] font-medium text-[var(--gr-ink-1)] transition-colors hover:bg-[var(--gr-surface-subtle)]'
                  }
                >
                  {action.type === 'start_5min' ? (
                    <Play className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                  ) : action.type === 'open_sandbox' ? (
                    <Compass className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                  ) : (
                    <ArrowRight className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                  )}
                  <span>{action.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </motion.section>
  );
}
