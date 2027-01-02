import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  FileCheck2,
  Loader2,
  MessageSquare,
  Play,
  Sparkles,
  Target,
  X,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { breakTaskFriction } from '../../api/client';
import type { FrictionBreakResponseDto } from '../../api/types20';
import { SlidingNumber, SmoothCollapse } from '../../shared/motion/Primitives';
import type { TaskStatus } from '../../types';
import type {
  V2ExecutionLogItem,
  V2GoalSummary,
  V2ProposalDiffItem,
  V2TaskItem,
} from '../workspace/demoData';
import type { FocusTimerSession } from './FocusTimerPill';

export interface TaskExecutionDrawerProps {
  task: V2TaskItem;
  goal: V2GoalSummary | undefined;
  logs: V2ExecutionLogItem[];
  pendingDiff?: V2ProposalDiffItem | null;
  onClose: () => void;
  onStatusChange: (taskId: string, status: TaskStatus) => void;
  onAddLog: (taskId: string, minutes: number, outcome: '完成内容' | '受阻原因', note: string) => void;
  /** 提供时显示「带此任务进入规划助手」 */
  onAskAssistant?: (task: V2TaskItem) => void;
  /** 微步粉碎机一键生成待审提案成功后的回调 */
  onFrictionProposalCreated?: (proposalId: string, task: V2TaskItem) => void;
  /** 启动 5 分钟零阻力呼吸倒计时胶囊 */
  onStartFocusTimer?: (session: FocusTimerSession) => void;
}

const STATUS_OPTIONS: Array<{
  value: TaskStatus;
  label: string;
  dotColor: string;
  activeBg: string;
  activeColor: string;
  activeBorder: string;
}> = [
  {
    value: 'TODO',
    label: '待办',
    dotColor: 'var(--gr-text-muted)',
    activeBg: 'var(--bg-elevated, var(--gr-surface-subtle))',
    activeColor: 'var(--gr-text)',
    activeBorder: 'var(--gr-border-strong)',
  },
  {
    value: 'IN_PROGRESS',
    label: '进行中',
    dotColor: 'var(--gr-cta-bg, var(--gr-text))',
    activeBg: 'var(--gr-surface-hover, var(--bg-elevated))',
    activeColor: 'var(--gr-text)',
    activeBorder: 'var(--gr-border-strong)',
  },
  {
    value: 'BLOCKED',
    label: '受阻',
    dotColor: 'var(--gr-danger)',
    activeBg: 'var(--gr-danger-soft)',
    activeColor: 'var(--gr-danger)',
    activeBorder: 'var(--gr-danger-border)',
  },
  {
    value: 'COMPLETED',
    label: '已完成',
    dotColor: 'var(--gr-success)',
    activeBg: 'var(--gr-success-soft)',
    activeColor: 'var(--gr-success)',
    activeBorder: 'var(--gr-success-border)',
  },
];

const QUICK_MINUTES = [15, 30, 45, 60];

export function TaskExecutionDrawer({
  task,
  goal,
  logs,
  pendingDiff,
  onClose,
  onStatusChange,
  onAddLog,
  onAskAssistant,
  onFrictionProposalCreated,
  onStartFocusTimer,
}: TaskExecutionDrawerProps) {
  const [minutes, setMinutes] = useState(30);
  const [customMinutes, setCustomMinutes] = useState('');
  const [outcome, setOutcome] = useState<'完成内容' | '受阻原因'>('完成内容');
  const [note, setNote] = useState('');

  // 5 分钟微步粉碎机状态
  const [frictionReason, setFrictionReason] = useState('');
  const [breaking, setBreaking] = useState(false);
  const [creatingProposal, setCreatingProposal] = useState(false);
  const [frictionResult, setFrictionResult] = useState<FrictionBreakResponseDto | null>(null);
  const [createdProposalId, setCreatedProposalId] = useState<string | null>(null);
  const [frictionError, setFrictionError] = useState<string | null>(null);
  const [focusHint, setFocusHint] = useState<string | null>(null);

  useEffect(() => {
    setFrictionReason('');
    setFrictionResult(null);
    setCreatedProposalId(null);
    setFrictionError(null);
    setFocusHint(null);
    setBreaking(false);
    setCreatingProposal(false);
  }, [task.id]);

  const formatShortDate = (iso: string) => iso.slice(5).replace('-', '/');
  const progressPct = Math.min(
    100,
    Math.round((task.actualMinutes / Math.max(1, task.plannedMinutes)) * 100),
  );
  const isBlocked = task.status === 'BLOCKED';
  const isCompleted = task.status === 'COMPLETED' || progressPct >= 100;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (minutes <= 0) return;
    const clean =
      note.trim() || (outcome === '完成内容' ? `推进 ${minutes} 分钟` : '记录任务受阻情况');
    onAddLog(task.id, minutes, outcome, clean);
    setNote('');
  };

  const handleAnalyzeFriction = async () => {
    setBreaking(true);
    setFrictionError(null);
    setCreatedProposalId(null);
    setFocusHint(null);
    try {
      const res = await breakTaskFriction(task.id, {
        reason: frictionReason.trim() || undefined,
        createProposal: false,
      });
      setFrictionResult(res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '微步拆解暂不可用，请稍后重试';
      setFrictionError(msg);
    } finally {
      setBreaking(false);
    }
  };

  const handleCreateFrictionProposal = async () => {
    setCreatingProposal(true);
    setFrictionError(null);
    try {
      const res = await breakTaskFriction(task.id, {
        reason: frictionReason.trim() || undefined,
        createProposal: true,
      });
      setFrictionResult(res);
      const proposalId = res.proposalId ?? `prop-micro-${task.id}`;
      setCreatedProposalId(proposalId);
      toast.success(`已生成待审微步提案（${proposalId}）`);
      onFrictionProposalCreated?.(proposalId, task);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '生成待审提案失败，请稍后重试';
      setFrictionError(msg);
    } finally {
      setCreatingProposal(false);
    }
  };

  const handleStartMicroStep = (step: FrictionBreakResponseDto['microSteps'][number]) => {
    const durationSeconds = Math.max(60, step.plannedMinutes * 60);
    if (onStartFocusTimer) {
      setFocusHint(null);
      onStartFocusTimer({
        taskId: task.id,
        taskTitle: task.title,
        stepTitle: step.title,
        durationSeconds,
      });
      return;
    }
    const hintText = `建议立刻专注 ${Math.max(1, step.plannedMinutes)} 分钟完成「${step.title}」，完成后直接在下方记录投入。`;
    setFocusHint(hintText);
    if (typeof toast.info === 'function') {
      toast.info(hintText);
    } else if (typeof toast.success === 'function') {
      toast.success(hintText);
    }
  };

  return (
    <aside
      aria-label="任务详情与执行记录"
      className="relative flex h-full flex-col text-[var(--gr-text)]"
      style={{
        backgroundColor: 'var(--bg-surface, var(--m3-card))',
        borderLeft: '1px solid var(--gr-border-strong)',
        boxShadow: 'var(--gr-shadow-drawer)',
      }}
    >
      {/* Drawer Header */}
      <header
        className="flex items-start justify-between gap-3 px-6 pb-4 pt-5"
        style={{ borderBottom: '1px solid var(--gr-border)' }}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--gr-text-muted)]">
            <Target className="h-3.5 w-3.5 shrink-0 text-[var(--gr-text-muted)]" aria-hidden="true" />
            <span className="truncate">
              {goal?.title ? `${goal.title} · ${task.stageTitle}` : task.stageTitle}
            </span>
          </div>
          <h2 className="mt-1.5 text-[16px] font-semibold leading-snug tracking-[-0.02em] text-[var(--gr-text)]">
            {task.title}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭任务面板"
          className="rounded-[8px] p-1.5 text-[var(--gr-text-muted)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </header>

      <div className="gr-v2-scroll flex-1 space-y-4 overflow-y-auto px-6 py-5">
        {/* 4-Way Status Selector */}
        <div role="group" aria-label="切换任务状态" className="grid grid-cols-4 gap-1.5">
          {STATUS_OPTIONS.map((opt) => {
            const active = task.status === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => onStatusChange(task.id, opt.value)}
                className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] px-2 py-1.5 text-[12px] font-medium transition-colors"
                style={{
                  backgroundColor: active
                    ? opt.activeBg
                    : 'var(--bg-elevated, var(--gr-surface-subtle))',
                  color: active ? opt.activeColor : 'var(--gr-text-secondary)',
                  border: `1px solid ${active ? opt.activeBorder : 'var(--gr-border)'}`,
                }}
              >
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: opt.dotColor }}
                />
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Pending Adjustment Rationale Card */}
        {pendingDiff && (
          <div
            className="relative space-y-1.5 overflow-hidden rounded-[12px] p-3.5 text-xs"
            style={{
              backgroundColor: 'var(--bg-elevated, var(--gr-surface-subtle))',
              border: '1px solid var(--gr-border-strong)',
            }}
          >
            <span
              aria-hidden="true"
              className="absolute bottom-2.5 left-0 top-2.5 w-[2px] rounded-r-full"
              style={{ background: 'var(--gr-warning)' }}
            />
            <div className="gr-v2-nums flex items-center gap-1.5 font-semibold text-[var(--gr-text)]">
              <span>建议调整</span>
              <span className="text-[var(--gr-text-muted)] line-through">
                {formatShortDate(task.dueDate)}
              </span>
              <ArrowRight className="h-3 w-3 text-[var(--gr-text-muted)]" aria-hidden="true" />
              <span>{pendingDiff.newDueDate ? formatShortDate(pendingDiff.newDueDate) : '顺延'}</span>
              <span className="font-normal text-[var(--gr-text-secondary)]">
                · 预计 {pendingDiff.plannedMinutes} 分钟
              </span>
            </div>
            <p className="leading-relaxed text-[var(--gr-text-secondary)]">{pendingDiff.reason}</p>
          </div>
        )}

        {/* Crisp Metadata Strip + Completion Criteria */}
        <section
          aria-label="任务元信息"
          className="overflow-hidden rounded-[12px]"
          style={{
            backgroundColor: 'var(--bg-elevated, var(--gr-surface-subtle))',
            border: '1px solid var(--gr-border)',
          }}
        >
          <div
            className="grid grid-cols-3 divide-x divide-[var(--gr-border)] text-xs"
            style={{ borderBottom: '1px solid var(--gr-border)' }}
          >
            <div className="px-3 py-2.5">
              <p className="flex items-center gap-1 text-[11px] text-[var(--gr-text-muted)]">
                <Calendar className="h-3 w-3" aria-hidden="true" />
                截止
              </p>
              <p
                className="gr-v2-nums mt-1 text-[13px] font-semibold"
                style={{
                  color:
                    task.dueBadge === 'overdue' || isBlocked
                      ? 'var(--gr-danger)'
                      : 'var(--gr-text)',
                }}
              >
                {formatShortDate(task.dueDate)}
              </p>
            </div>
            <div className="px-3 py-2.5">
              <p className="flex items-center gap-1 text-[11px] text-[var(--gr-text-muted)]">
                <Clock className="h-3 w-3" aria-hidden="true" />
                投入
              </p>
              <p className="gr-v2-nums mt-1 text-[13px] font-semibold text-[var(--gr-text)]">
                <SlidingNumber value={task.actualMinutes} />
                <span className="font-normal text-[var(--gr-text-muted)]">
                  /{task.plannedMinutes}m
                </span>
              </p>
            </div>
            <div className="px-3 py-2.5">
              <p className="text-[11px] text-[var(--gr-text-muted)]">完成率</p>
              <p
                className="gr-v2-nums mt-1 text-[13px] font-semibold"
                style={{
                  color: isCompleted ? 'var(--gr-success)' : 'var(--gr-text)',
                }}
              >
                <SlidingNumber value={progressPct} suffix="%" />
              </p>
            </div>
          </div>

          <div className="space-y-2 px-3.5 py-3 text-xs">
            <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--gr-border)]">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${progressPct}%`,
                  background: isBlocked
                    ? 'var(--gr-danger)'
                    : isCompleted
                      ? 'var(--gr-success)'
                      : 'var(--gr-cta-bg, var(--gr-text))',
                }}
              />
            </div>
            <p className="leading-relaxed text-[var(--gr-text-secondary)]">
              <span className="font-semibold text-[var(--gr-text)]">完成标准：</span>
              {task.completionCriteria}
            </p>
          </div>
        </section>

        {/* Built-in Module: 5-Minute Friction Breaker */}
        <section
          aria-label="5 分钟微步粉碎机"
          className="space-y-3 rounded-[12px] p-4"
          style={{
            backgroundColor: 'var(--bg-elevated, var(--gr-surface-subtle))',
            border: `1px solid ${isBlocked ? 'var(--gr-border-strong)' : 'var(--gr-border)'}`,
          }}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Zap
                  className="h-3.5 w-3.5 shrink-0 text-[var(--gr-text-secondary)]"
                  aria-hidden="true"
                />
                <h3 className="text-[13px] font-semibold tracking-[-0.015em] text-[var(--gr-text)]">
                  受阻？启动 5 分钟微步粉碎机
                </h3>
              </div>
              <p className="mt-0.5 text-[11.5px] leading-relaxed text-[var(--gr-text-muted)]">
                将高阻力任务拆成首步仅 5 分钟的零门槛微步，核对后可一键生成待审提案。
              </p>
            </div>
            {isBlocked && (
              <span
                className="inline-flex shrink-0 items-center gap-1 rounded-[8px] px-2 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: 'var(--gr-danger-soft)',
                  color: 'var(--gr-danger)',
                  border: '1px solid var(--gr-danger-border)',
                }}
              >
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                受阻建议
              </span>
            )}
          </div>

          <input
            type="text"
            value={frictionReason}
            onChange={(e) => setFrictionReason(e.target.value)}
            aria-label="受阻原因说明"
            placeholder="可选：写下卡住的点（如“迁移降级顺序报错 / 不知从何下手”）…"
            className="w-full rounded-[8px] px-3 py-2 text-[12.5px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] outline-none transition-colors focus:border-[var(--gr-border-strong)]"
            style={{
              backgroundColor: 'var(--bg-surface, var(--gr-surface))',
              border: '1px solid var(--gr-border)',
            }}
          />

          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--gr-text-muted)]">
              只读试算 · 绝不直接改写计划
            </span>
            <button
              type="button"
              disabled={breaking}
              aria-busy={breaking || undefined}
              onClick={handleAnalyzeFriction}
              className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] px-3 text-[12px] font-medium transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55"
              style={{
                backgroundColor: 'var(--gr-cta-bg, var(--gr-accent))',
                color: 'var(--gr-cta-fg, var(--gr-on-accent))',
              }}
            >
              {breaking ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>{breaking ? '拆解微步中…' : '启动 5 分钟微步粉碎机'}</span>
            </button>
          </div>

          {frictionError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-[8px] px-3 py-2 text-[12px]"
              style={{
                backgroundColor: 'var(--gr-danger-soft)',
                color: 'var(--gr-danger)',
                border: '1px solid var(--gr-danger-border)',
              }}
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{frictionError}</span>
            </div>
          )}

          <SmoothCollapse open={Boolean(frictionResult)}>
            {frictionResult && (
              <div
                className="mt-1 space-y-3 pt-3"
                style={{ borderTop: '1px solid var(--gr-border)' }}
              >
                {/* Diagnosis summary */}
                <div
                  className="rounded-[8px] px-3 py-2.5 text-[12px] leading-relaxed"
                  style={{
                    backgroundColor: 'var(--bg-surface, var(--gr-surface))',
                    border: '1px solid var(--gr-border)',
                    color: 'var(--gr-text)',
                  }}
                >
                  <span className="mr-1.5 text-[11px] font-semibold text-[var(--gr-text-secondary)]">
                    卡点分析
                  </span>
                  {frictionResult.diagnosis}
                </div>

                {/* Micro-step thread */}
                <ol aria-label="微步拆解清单" className="relative space-y-3 pl-5">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-3 left-[7px] top-3 w-[1px]"
                    style={{ backgroundColor: 'var(--gr-border-strong)' }}
                  />

                  {frictionResult.microSteps.map((step, idx) => {
                    const isFirst = idx === 0;
                    const startLabel =
                      isFirst || step.plannedMinutes === 5
                        ? '立刻开始 5 分钟'
                        : `立刻开始 ${step.plannedMinutes} 分钟`;
                    return (
                      <li key={`${step.title}-${idx}`} className="relative">
                        <span
                          aria-hidden="true"
                          className="absolute -left-[18px] top-1.5 flex h-2.5 w-2.5 items-center justify-center rounded-full"
                          style={{
                            backgroundColor: isFirst
                              ? 'var(--gr-cta-bg, var(--gr-text))'
                              : 'var(--bg-surface, var(--gr-surface))',
                            border: isFirst
                              ? '2px solid var(--gr-border-strong)'
                              : '1.5px solid var(--gr-border-strong)',
                          }}
                        />

                        <div className="space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-[12.5px] font-medium leading-snug text-[var(--gr-text)]">
                              <span className="gr-v2-mono mr-1.5 text-[11px] text-[var(--gr-text-muted)]">
                                0{idx + 1}
                              </span>
                              {step.title}
                            </p>
                            <span
                              className="gr-v2-nums shrink-0 rounded-[6px] px-1.5 py-0.5 text-[10.5px] font-medium"
                              style={{
                                backgroundColor: 'var(--bg-surface, var(--gr-surface))',
                                color: isFirst ? 'var(--gr-text)' : 'var(--gr-text-secondary)',
                                border: `1px solid ${isFirst ? 'var(--gr-border-strong)' : 'var(--gr-border)'}`,
                              }}
                            >
                              {isFirst ? `${step.plannedMinutes}m 起步` : `${step.plannedMinutes}m`}
                            </span>
                          </div>
                          <p className="text-[11.5px] leading-relaxed text-[var(--gr-text-muted)]">
                            验收：{step.completionCriteria}
                          </p>
                          <div className="pt-0.5">
                            <button
                              type="button"
                              onClick={() => handleStartMicroStep(step)}
                              className="inline-flex h-7 items-center gap-1.5 rounded-[8px] px-2.5 text-[11.5px] font-medium transition-opacity hover:opacity-90"
                              style={
                                isFirst
                                  ? {
                                      backgroundColor: 'var(--gr-cta-bg, var(--gr-accent))',
                                      color: 'var(--gr-cta-fg, var(--gr-on-accent))',
                                    }
                                  : {
                                      backgroundColor: 'var(--bg-surface, var(--gr-surface))',
                                      color: 'var(--gr-text-secondary)',
                                      border: '1px solid var(--gr-border)',
                                    }
                              }
                            >
                              <Play className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span>{startLabel}</span>
                            </button>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ol>

                {focusHint && (
                  <p
                    role="status"
                    className="rounded-[8px] px-3 py-2 text-[11.5px] leading-relaxed text-[var(--gr-text-secondary)]"
                    style={{
                      backgroundColor: 'var(--bg-surface, var(--gr-surface))',
                      border: '1px solid var(--gr-border)',
                    }}
                  >
                    {focusHint}
                  </p>
                )}

                {/* One-click Create Pending Proposal */}
                <div
                  className="flex flex-wrap items-center justify-between gap-2 pt-2.5"
                  style={{ borderTop: '1px solid var(--gr-border)' }}
                >
                  {createdProposalId ? (
                    <div
                      className="flex w-full items-center justify-between gap-2 rounded-[8px] px-3 py-2 text-[12px]"
                      style={{
                        backgroundColor: 'var(--gr-success-soft)',
                        border: '1px solid var(--gr-success-border)',
                        color: 'var(--gr-success)',
                      }}
                    >
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>待审提案已创建</span>
                      </span>
                      <code className="gr-v2-mono text-[11px] font-semibold">
                        {createdProposalId}
                      </code>
                    </div>
                  ) : (
                    <>
                      <span className="text-[11px] text-[var(--gr-text-muted)]">
                        保留已完成项 · 审阅后生效
                      </span>
                      <button
                        type="button"
                        disabled={creatingProposal}
                        onClick={handleCreateFrictionProposal}
                        className="inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-[12px] font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
                        style={{
                          backgroundColor: 'var(--gr-cta-bg, var(--gr-accent))',
                          color: 'var(--gr-cta-fg, var(--gr-on-accent))',
                        }}
                      >
                        <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
                        {creatingProposal ? '生成提案中…' : '一键生成待审提案'}
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
          </SmoothCollapse>
        </section>

        {/* Quick Execution Log Form */}
        <form
          onSubmit={handleSubmit}
          className="space-y-3 rounded-[12px] p-4"
          style={{
            backgroundColor: 'var(--bg-elevated, var(--gr-surface-subtle))',
            border: '1px solid var(--gr-border)',
          }}
        >
          <div className="flex items-center justify-between">
            <h3 className="text-[13px] font-semibold text-[var(--gr-text)]">记录本次投入</h3>
            <div
              className="inline-flex rounded-[8px] p-0.5 text-xs"
              style={{
                backgroundColor: 'var(--bg-canvas, var(--gr-bg))',
                border: '1px solid var(--gr-border)',
              }}
            >
              {(['完成内容', '受阻原因'] as const).map((kind) => {
                const selected = outcome === kind;
                return (
                  <button
                    key={kind}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setOutcome(kind)}
                    className="rounded-[6px] px-2.5 py-1 text-[11.5px] font-medium transition-colors"
                    style={{
                      backgroundColor: selected
                        ? 'var(--bg-surface, var(--gr-surface))'
                        : 'transparent',
                      color: selected ? 'var(--gr-text)' : 'var(--gr-text-secondary)',
                      border: selected
                        ? '1px solid var(--gr-border-strong)'
                        : '1px solid transparent',
                    }}
                  >
                    {kind}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-5 gap-1.5">
            {QUICK_MINUTES.map((preset) => {
              const selected = !customMinutes && minutes === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    setMinutes(preset);
                    setCustomMinutes('');
                  }}
                  className="gr-v2-nums whitespace-nowrap rounded-[8px] py-1.5 text-center text-[11.5px] font-medium transition-colors"
                  style={{
                    backgroundColor: selected
                      ? 'var(--bg-surface, var(--gr-surface))'
                      : 'var(--bg-canvas, var(--gr-bg))',
                    color: selected ? 'var(--gr-text)' : 'var(--gr-text-secondary)',
                    border: selected
                      ? '1px solid var(--gr-border-strong)'
                      : '1px solid var(--gr-border)',
                  }}
                >
                  {preset}分钟
                </button>
              );
            })}
            <input
              type="number"
              min={1}
              max={600}
              aria-label="自定义分钟数"
              placeholder="自定义"
              value={customMinutes}
              onChange={(e) => {
                setCustomMinutes(e.target.value);
                const parsed = Number(e.target.value);
                if (parsed > 0) setMinutes(parsed);
              }}
              className="gr-v2-nums w-full min-w-0 rounded-[8px] px-1.5 py-1.5 text-center text-[11.5px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] outline-none focus:border-[var(--gr-border-strong)]"
              style={{
                backgroundColor: 'var(--bg-canvas, var(--gr-bg))',
                border: '1px solid var(--gr-border)',
              }}
            />
          </div>

          <textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              outcome === '完成内容' ? '可选：补充本次进展备注…' : '可选：补充受阻原因…'
            }
            className="w-full resize-none rounded-[8px] px-3 py-2 text-[13px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] outline-none focus:border-[var(--gr-border-strong)]"
            style={{
              backgroundColor: 'var(--bg-surface, var(--gr-surface))',
              border: '1px solid var(--gr-border)',
            }}
          />

          <div className="flex justify-end">
            <button
              type="submit"
              className="rounded-[8px] px-4 py-1.5 text-xs font-medium transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--gr-cta-bg, var(--gr-accent))',
                color: 'var(--gr-cta-fg, var(--gr-on-accent))',
              }}
            >
              记录 {minutes} 分钟
            </button>
          </div>
        </form>

        {/* Execution History */}
        <section className="space-y-2">
          <h3 className="px-1 text-[12px] font-medium text-[var(--gr-text-muted)]">
            执行历史（{logs.length}）
          </h3>
          {logs.length === 0 ? (
            <p className="px-1 text-xs text-[var(--gr-text-muted)]">暂无记录。</p>
          ) : (
            <div
              className="divide-y divide-[var(--gr-border)] overflow-hidden rounded-[12px]"
              style={{
                backgroundColor: 'var(--bg-elevated, var(--gr-surface-subtle))',
                border: '1px solid var(--gr-border)',
              }}
            >
              {logs.map((log) => (
                <div key={log.id} className="px-3.5 py-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span
                      className="font-medium"
                      style={{
                        color:
                          log.outcome === '受阻原因'
                            ? 'var(--gr-danger)'
                            : 'var(--gr-success)',
                      }}
                    >
                      {log.outcome} ·{' '}
                      <span className="gr-v2-nums">{log.actualMinutes} 分钟</span>
                    </span>
                    <span className="text-[11px] text-[var(--gr-text-muted)]">
                      {log.recordedAt}
                    </span>
                  </div>
                  <p className="mt-1 leading-relaxed text-[var(--gr-text)]">{log.note}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {onAskAssistant && (
        <footer
          className="px-6 py-3.5"
          style={{ borderTop: '1px solid var(--gr-border)' }}
        >
          <button
            type="button"
            onClick={() => onAskAssistant(task)}
            className="inline-flex w-full items-center justify-center gap-2 rounded-[8px] py-2 text-xs font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--gr-surface-hover)]"
            style={{
              backgroundColor: 'var(--bg-elevated, var(--gr-surface-subtle))',
              border: '1px solid var(--gr-border)',
            }}
          >
            <MessageSquare
              className="h-3.5 w-3.5 text-[var(--gr-text-secondary)]"
              aria-hidden="true"
            />
            带此任务进入规划助手
          </button>
        </footer>
      )}
    </aside>
  );
}
