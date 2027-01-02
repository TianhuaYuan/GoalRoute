import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Circle,
  Clock,
  Inbox,
  ListChecks,
  Loader2,
  Play,
  ShieldCheck,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useState } from 'react';
import { GR_REDUCED_FADE, GR_SPRINGS } from '../../shared/motion/motionTokens';
import { breakFocusTaskFriction } from './api';
import type {
  FocusTaskItem,
  GuardianAlertItem,
  HomeChecklistLine,
  MissionMicroStepDto,
  RoutineSignalSummary,
  StartFocusPayload,
} from './types';

export interface EnergyDailyDeckProps {
  primaryFocus: FocusTaskItem;
  nextTasks: HomeChecklistLine[];
  alerts: GuardianAlertItem[];
  pendingInboxCount: number;
  pendingInboxSummary: string;
  routines: RoutineSignalSummary;
  onStartFocus?: (task: StartFocusPayload) => void;
  onOpenSandbox?: (goalId?: string | null) => void;
  onOpenCouncil?: (topic: string) => void;
  onOpenInbox?: () => void;
  onOpenRoutines?: () => void;
  onBreakFocusResult?: (steps: MissionMicroStepDto[]) => void;
}

export function EnergyDailyDeck({
  primaryFocus,
  nextTasks,
  alerts,
  pendingInboxCount,
  pendingInboxSummary,
  routines,
  onStartFocus,
  onOpenSandbox,
  onOpenCouncil,
  onOpenInbox,
  onOpenRoutines,
  onBreakFocusResult,
}: EnergyDailyDeckProps) {
  const prefersReduced = useReducedMotion();
  const transition = prefersReduced ? GR_REDUCED_FADE : GR_SPRINGS.snappy;

  // 微步拆解状态（直接在主角卡内展开，零套娃外框）
  const [microSteps, setMicroSteps] = useState<MissionMicroStepDto[]>(
    primaryFocus.microSteps ?? [],
  );
  const [microDiagnosis, setMicroDiagnosis] = useState<string | null>(null);
  const [isBreaking, setIsBreaking] = useState(false);
  const [checkedMicroIdx, setCheckedMicroIdx] = useState<Record<number, boolean>>({});

  // 下方 3 条极简清单行的勾选状态
  const [doneTaskIds, setDoneTaskIds] = useState<Record<string, boolean>>({});

  // 右栏折叠守望：默认仅展开第 1 条最紧急提醒
  const [expandedAlertId, setExpandedAlertId] = useState<string | null>(
    alerts[0]?.alertId ?? null,
  );

  const visibleNextTasks = nextTasks.slice(0, 3);
  const activeExpandedId =
    expandedAlertId && alerts.some((item) => item.alertId === expandedAlertId)
      ? expandedAlertId
      : (alerts[0]?.alertId ?? null);

  const handleBreakIntoMicroSteps = async () => {
    if (isBreaking) return;
    if (microSteps.length > 0) {
      // 再次点击收起，保持界面呼吸感
      setMicroSteps([]);
      setMicroDiagnosis(null);
      return;
    }
    setIsBreaking(true);
    try {
      const result = await breakFocusTaskFriction(
        primaryFocus.taskId,
        `「${primaryFocus.title}」先拆出 5 分钟零阻力起步动作`,
      );
      setMicroSteps(result.microSteps);
      setMicroDiagnosis(result.diagnosis);
      setCheckedMicroIdx({});
      onBreakFocusResult?.(result.microSteps);
    } finally {
      setIsBreaking(false);
    }
  };

  const handleAlertAction = (alert: GuardianAlertItem) => {
    if (alert.actionType === 'open_sandbox') {
      onOpenSandbox?.(alert.goalId);
      return;
    }
    if (alert.actionType === 'open_council') {
      const topic =
        typeof alert.payload?.topic === 'string' ? alert.payload.topic : alert.title;
      onOpenCouncil?.(topic);
      return;
    }
    if (alert.actionType === 'friction_break') {
      void handleBreakIntoMicroSteps();
      return;
    }
    onOpenSandbox?.(alert.goalId);
  };

  return (
    <section aria-label="此刻焦点与助手守望" className="gr-home-deck-container mx-auto w-full">
      <div className="gr-home-deck-grid">
        {/* ==================== 左栏：唯一视觉主角「此刻优先」 ==================== */}
        <div className="min-w-0">
          <article
            aria-label="此刻优先焦点任务"
            className="gr-home-focus-hero relative overflow-hidden rounded-[14px] p-7"
          >
            {/* 顶部语义行：一卡至多一种语义色，窄视口防撞截断 */}
            <div className="relative z-10 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
              <div className="flex min-w-0 items-center gap-2">
                <span className="inline-flex shrink-0 items-center gap-2 text-[13.5px] font-semibold text-[var(--gr-accent-text)]">
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-[var(--gr-accent)]"
                    aria-hidden="true"
                  />
                  <span>此刻优先</span>
                </span>
                <span className="shrink-0 text-[var(--gr-ink-3)]" aria-hidden="true">
                  ·
                </span>
                <span
                  className="min-w-0 truncate text-[13.5px] text-[var(--gr-ink-2)]"
                  title={primaryFocus.goalTitle}
                >
                  {primaryFocus.goalTitle}
                </span>
              </div>

              <span className="shrink-0 whitespace-nowrap tabular-nums text-[13px] text-[var(--gr-ink-3)]">
                预计 {primaryFocus.plannedMinutes} 分钟 · {primaryFocus.dueLabel}
              </span>
            </div>

            {/* 主角标题与一句话推进理由 */}
            <div className="relative z-10 mt-4 space-y-2.5">
              <h2 className="text-[21px] font-semibold leading-[1.38] tracking-[-0.015em] text-[var(--gr-ink-1)]">
                {primaryFocus.title}
              </h2>
              <p className="text-[15px] leading-[1.65] text-[var(--gr-ink-2)]">
                {primaryFocus.reasonHint}
              </p>
            </div>

            {/* 主操作组 */}
            <div className="relative z-10 mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() =>
                  onStartFocus?.({
                    taskId: primaryFocus.taskId,
                    goalId: primaryFocus.goalId,
                    title: primaryFocus.title,
                    plannedMinutes: 5,
                  })
                }
                className="gr-cta-primary inline-flex h-10 cursor-pointer items-center gap-2 px-5 text-[14.5px] font-medium"
              >
                <Play className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                <span>立刻专注 5 分钟</span>
              </button>

              <button
                type="button"
                onClick={() => void handleBreakIntoMicroSteps()}
                disabled={isBreaking}
                aria-expanded={microSteps.length > 0}
                className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-[8px] border border-[var(--gr-border-strong)] bg-transparent px-4 text-[14px] font-medium text-[var(--gr-ink-1)] transition-colors hover:bg-[var(--gr-surface-subtle)] disabled:cursor-wait"
              >
                {isBreaking ? (
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <ListChecks className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                )}
                <span>{microSteps.length > 0 ? '收起微步' : '拆成微步'}</span>
              </button>
            </div>

            {/* 就地展开的 5 分钟微步清单（仅细线分隔，零套娃外框） */}
            <AnimatePresence initial={false}>
              {microSteps.length > 0 && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={transition}
                  className="relative z-10 overflow-hidden"
                >
                  <div className="mt-6 border-t border-[var(--gr-border)] pt-5">
                    {microDiagnosis && (
                      <p className="mb-3 text-[13.5px] leading-[1.6] text-[var(--gr-ink-2)]">
                        {microDiagnosis}
                      </p>
                    )}
                    <ul className="divide-y divide-[var(--gr-border)]">
                      {microSteps.map((step, idx) => {
                        const checked = Boolean(checkedMicroIdx[idx]);
                        return (
                          <li key={`${step.title}-${idx}`} className="py-2.5 first:pt-0 last:pb-0">
                            <button
                              type="button"
                              onClick={() =>
                                setCheckedMicroIdx((prev) => ({ ...prev, [idx]: !prev[idx] }))
                              }
                              className="flex w-full cursor-pointer items-start justify-between gap-3 text-left"
                            >
                              <span className="flex min-w-0 items-start gap-2.5">
                                {checked ? (
                                  <CheckCircle2
                                    className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gr-accent-text)]"
                                    strokeWidth={1.5}
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <Circle
                                    className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gr-ink-3)]"
                                    strokeWidth={1.5}
                                    aria-hidden="true"
                                  />
                                )}
                                <span
                                  className={`text-[14.5px] leading-[1.6] ${
                                    checked
                                      ? 'text-[var(--gr-ink-3)] line-through'
                                      : 'text-[var(--gr-ink-1)]'
                                  }`}
                                >
                                  {step.title}
                                </span>
                              </span>
                              <span className="shrink-0 tabular-nums text-[13px] text-[var(--gr-ink-3)]">
                                {step.plannedMinutes} 分钟
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </article>

          {/* 主角卡下方：仅 3 条极简清单行，零套娃大框 */}
          <div className="mt-6 px-1">
            <div className="mb-2 flex items-center justify-between text-[13px] font-medium text-[var(--gr-ink-3)]">
              <span>接下来顺手推进</span>
              <span className="tabular-nums">共 {visibleNextTasks.length} 项</span>
            </div>

            <ul className="divide-y divide-[var(--gr-border)]" aria-label="后续顺手推进清单">
              {visibleNextTasks.map((item) => {
                const isDone = Boolean(doneTaskIds[item.taskId] ?? item.done);
                return (
                  <li
                    key={item.taskId}
                    className="group flex items-center justify-between gap-3 py-3 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setDoneTaskIds((prev) => ({ ...prev, [item.taskId]: !isDone }))
                      }
                      aria-pressed={isDone}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
                    >
                      {isDone ? (
                        <CheckCircle2
                          className="h-4 w-4 shrink-0 text-[var(--gr-emerald)]"
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                      ) : (
                        <Circle
                          className="h-4 w-4 shrink-0 text-[var(--gr-ink-3)] transition-colors group-hover:text-[var(--gr-ink-1)]"
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                      )}
                      <span
                        className={`truncate text-[14.5px] leading-[1.6] ${
                          isDone
                            ? 'text-[var(--gr-ink-3)] line-through'
                            : 'text-[var(--gr-ink-1)]'
                        }`}
                      >
                        {item.title}
                      </span>
                    </button>

                    <div className="flex shrink-0 items-center gap-3">
                      <span className="tabular-nums text-[13px] text-[var(--gr-ink-3)]">
                        {item.plannedMinutes} 分钟 · {item.dueLabel}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>

        {/* ==================== 右栏：克制折叠式「助手正在守望」 ==================== */}
        <aside aria-label="助手正在守望" className="min-w-0">
          <div className="mb-3.5 flex items-center justify-between px-0.5">
            <div className="inline-flex items-center gap-2 text-[15px] font-semibold text-[var(--gr-ink-1)]">
              <ShieldCheck
                className="h-4 w-4 text-[var(--gr-ink-2)]"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span>助手正在守望</span>
            </div>
            <span className="tabular-nums text-[13px] text-[var(--gr-ink-3)]">
              {alerts.length} 条提醒
            </span>
          </div>

          {/* 折叠提醒列表：默认只展开第 1 条最紧急，其余折叠成清爽单行 */}
          <div className="space-y-2.5">
            {alerts.map((alert) => {
              const isExpanded = alert.alertId === activeExpandedId;
              const dotClass =
                alert.severity === 'critical'
                  ? 'bg-[var(--gr-rose)]'
                  : alert.severity === 'warning'
                    ? 'bg-[var(--gr-amber)]'
                    : 'bg-[var(--gr-ai)]';

              if (isExpanded) {
                return (
                  <div
                    key={alert.alertId}
                    data-alert-expanded="true"
                    className="rounded-[12px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] p-5 shadow-[var(--gr-shadow-card)]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <span
                          className={`mt-2 h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`}
                          aria-hidden="true"
                        />
                        <h3 className="text-[15px] font-medium leading-[1.5] text-[var(--gr-ink-1)]">
                          {alert.title}
                        </h3>
                      </div>
                    </div>

                    <p className="mt-2.5 pl-4 text-[14.5px] leading-[1.65] text-[var(--gr-ink-2)]">
                      {alert.summary}
                    </p>

                    <div className="mt-4 pl-4">
                      <button
                        type="button"
                        onClick={() => handleAlertAction(alert)}
                        className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--gr-surface-subtle)] px-3.5 text-[13.5px] font-medium text-[var(--gr-ink-1)] transition-colors hover:border-[var(--gr-accent-border)] hover:text-[var(--gr-accent-text)]"
                      >
                        <span>{alert.actionLabel}</span>
                        <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              }

              return (
                <button
                  key={alert.alertId}
                  type="button"
                  data-alert-expanded="false"
                  onClick={() => setExpandedAlertId(alert.alertId)}
                  aria-expanded="false"
                  className="flex h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-3.5 text-left transition-colors hover:border-[var(--gr-border-strong)] hover:bg-[var(--gr-surface-subtle)]"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`}
                      aria-hidden="true"
                    />
                    <span className="truncate text-[14px] text-[var(--gr-ink-2)]">
                      {alert.title}
                    </span>
                  </span>
                  <ChevronDown
                    className="h-4 w-4 shrink-0 text-[var(--gr-ink-3)]"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                </button>
              );
            })}
          </div>

          {/* 底部 2 行紧凑信号条：外部收件箱 + 例行守护状态 */}
          <div className="mt-5 divide-y divide-[var(--gr-border)] border-t border-[var(--gr-border)] pt-1">
            <button
              type="button"
              onClick={() => onOpenInbox?.()}
              className="flex w-full cursor-pointer items-center justify-between gap-3 py-3 text-left transition-colors hover:text-[var(--gr-ink-1)]"
              title={pendingInboxSummary}
            >
              <span className="flex min-w-0 items-center gap-2.5 text-[14px] text-[var(--gr-ink-2)]">
                <Inbox className="h-4 w-4 shrink-0 text-[var(--gr-ink-3)]" strokeWidth={1.5} aria-hidden="true" />
                <span className="truncate">外部收件箱</span>
              </span>
              <span className="shrink-0 tabular-nums text-[13.5px] font-medium text-[var(--gr-ink-1)]">
                {pendingInboxCount > 0 ? `${pendingInboxCount} 条待确认` : '已清空'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onOpenRoutines?.()}
              className="flex w-full cursor-pointer items-center justify-between gap-3 py-3 text-left transition-colors hover:text-[var(--gr-ink-1)]"
              title={routines.lastRunLabel}
            >
              <span className="flex min-w-0 items-center gap-2.5 text-[14px] text-[var(--gr-ink-2)]">
                <Clock className="h-4 w-4 shrink-0 text-[var(--gr-ink-3)]" strokeWidth={1.5} aria-hidden="true" />
                <span className="truncate">例行守护</span>
              </span>
              <span className="shrink-0 tabular-nums text-[13.5px] text-[var(--gr-ink-2)]">
                {routines.activeCount}/{routines.totalCount} 运行中 · {routines.nextRoutineLabel}
              </span>
            </button>
          </div>
        </aside>
      </div>
    </section>
  );
}
