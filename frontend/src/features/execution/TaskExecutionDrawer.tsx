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
import { emitDataMutated } from '../../shared/events/dataBus';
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
    activeBg: 'var(--bg-elevated)',
    activeColor: 'var(--gr-text)',
    activeBorder: 'var(--gr-border-strong)',
  },
  {
    value: 'IN_PROGRESS',
    label: '进行中',
    dotColor: 'var(--gr-accent)',
    activeBg: 'var(--gr-accent-soft)',
    activeColor: 'var(--gr-accent-text)',
    activeBorder: 'var(--gr-accent-border)',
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
  const isOverdue = task.dueBadge === 'overdue' && task.status !== 'COMPLETED';
  const isCompleted = task.status === 'COMPLETED' || progressPct >= 100;

  const handleStatusUpdate = (nextStatus: TaskStatus) => {
    onStatusChange(task.id, nextStatus);
    emitDataMutated('task-drawer-status', task.goalId);
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (minutes <= 0) return;
    const clean =
      note.trim() || (outcome === '完成内容' ? `推进 ${minutes} 分钟` : '记录任务受阻情况');
    onAddLog(task.id, minutes, outcome, clean);
    emitDataMutated('task-drawer-log', task.goalId);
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
      emitDataMutated('task-drawer-friction-proposal', task.goalId);
      onFrictionProposalCreated?.(proposalId, task);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '生成待审提案失败，请稍后重试';
      setFrictionError(msg);
    } finally {
      setCreatingProposal(false);
    }
  };

  const handleStartDirectFocus = () => {
    if (onStartFocusTimer) {
      setFocusHint(null);
      onStartFocusTimer({
        taskId: task.id,
        taskTitle: task.title,
        stepTitle: task.title,
        durationSeconds: 300,
      });
      return;
    }
    const hintText = `建议立刻专注 5 分钟推进「${task.title}」，完成后直接在下方记录投入。`;
    setFocusHint(hintText);
    if (typeof toast.info === 'function') {
      toast.info(hintText);
    } else if (typeof toast.success === 'function') {
      toast.success(hintText);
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
      className="relative flex h-full flex-col bg-[var(--bg-surface)] text-[var(--gr-text)]"
      style={{
        borderLeft: '1px solid var(--gr-border-strong)',
        boxShadow: 'var(--gr-shadow-drawer)',
      }}
    >
      {/* Drawer Header + Direct 5-Minute Focus Action */}
      <header
        className="space-y-3 px-6 pb-4 pt-5"
        style={{ borderBottom: '1px solid var(--gr-border)' }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--gr-text-muted)]">
              <Target className="h-4 w-4 shrink-0 text-[var(--gr-accent-text)]" aria-hidden="true" />
              <span className="truncate">
                {goal?.title ? `${goal.title} · ${task.stageTitle}` : task.stageTitle}
              </span>
            </div>
            <h2 className="mt-1.5 text-[18px] font-semibold leading-snug tracking-[-0.02em] text-[var(--gr-text)]">
              {task.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭任务面板"
            className="rounded-[var(--gr-r-control)] p-1.5 text-[var(--gr-text-muted)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Direct Header Action Bar: Instant 5-minute Focus without expanding friction breaker */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleStartDirectFocus}
            className="inline-flex h-9 items-center gap-1.5 rounded-[var(--gr-r-control)] px-3.5 text-[13.5px] font-semibold transition-opacity hover:opacity-90"
            style={{
              backgroundColor: 'var(--gr-cta-bg)',
              color: 'var(--gr-cta-fg)',
            }}
          >
            <Play className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>立刻专注 5 分钟</span>
          </button>

          {isOverdue && (
            <span
              className="inline-flex items-center gap-1 rounded-[var(--gr-r-control)] border px-2.5 py-1 text-[13px] font-semibold"
              style={{
                backgroundColor: 'var(--gr-danger-soft)',
                borderColor: 'var(--gr-danger-border)',
                color: 'var(--gr-danger)',
              }}
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>逾期</span>
            </span>
          )}
        </div>
      </header>

      <div className="gr-v2-scroll flex-1 space-y-5 overflow-y-auto px-6 py-5">
        {/* 4-Way Status Selector */}
        <div role="group" aria-label="切换任务状态" className="grid grid-cols-4 gap-2">
          {STATUS_OPTIONS.map((opt) => {
            const active = task.status === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => handleStatusUpdate(opt.value)}
                className="inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--gr-r-control)] px-2 text-[13px] font-medium transition-colors"
                style={{
                  backgroundColor: active ? opt.activeBg : 'var(--bg-elevated)',
                  color: active ? opt.activeColor : 'var(--gr-text-secondary)',
                  border: `1px solid ${active ? opt.activeBorder : 'var(--gr-border)'}`,
                }}
              >
                <span
                  aria-hidden="true"
                  className="h-2 w-2 shrink-0 rounded-full"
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
            className="relative space-y-1.5 overflow-hidden rounded-[var(--gr-r-card)] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] p-5 text-[13px]"
          >
            <span
              aria-hidden="true"
              className="absolute bottom-3 left-0 top-3 w-[2.5px] rounded-r-full bg-[var(--gr-warning)]"
            />
            <div className="gr-v2-nums flex flex-wrap items-center gap-1.5 font-semibold text-[var(--gr-text)]">
              <span>建议调整</span>
              <span className="text-[var(--gr-text-muted)] line-through">
                {formatShortDate(task.dueDate)}
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-[var(--gr-text-muted)]" aria-hidden="true" />
              <span>{pendingDiff.newDueDate ? formatShortDate(pendingDiff.newDueDate) : '顺延'}</span>
              <span className="font-normal text-[var(--gr-text-secondary)]">
                · 预计 {pendingDiff.plannedMinutes} 分钟
              </span>
            </div>
            <p className="text-[14px] leading-[1.6] text-[var(--gr-text-secondary)]">{pendingDiff.reason}</p>
          </div>
        )}

        {/* Crisp Metadata Strip + Completion Criteria */}
        <section
          aria-label="任务元信息"
          className="overflow-hidden rounded-[var(--gr-r-card)] border border-[var(--gr-border)] bg-[var(--bg-elevated)]"
        >
          <div
            className="grid grid-cols-3 divide-x divide-[var(--gr-border)]"
            style={{ borderBottom: '1px solid var(--gr-border)' }}
          >
            <div className="px-4 py-3.5">
              <p className="flex items-center gap-1 text-[13px] text-[var(--gr-text-muted)]">
                <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                截止
              </p>
              <p
                className="gr-v2-nums mt-1 text-[14.5px] font-semibold"
                style={{
                  color: isOverdue || isBlocked ? 'var(--gr-danger)' : 'var(--gr-text)',
                }}
              >
                {formatShortDate(task.dueDate)}
              </p>
            </div>
            <div className="px-4 py-3.5">
              <p className="flex items-center gap-1 text-[13px] text-[var(--gr-text-muted)]">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                投入
              </p>
              <p className="gr-v2-nums mt-1 text-[14.5px] font-semibold text-[var(--gr-text)]">
                <SlidingNumber value={task.actualMinutes} />
                <span className="font-normal text-[var(--gr-text-muted)]">
                  /{task.plannedMinutes}m
                </span>
              </p>
            </div>
            <div className="px-4 py-3.5">
              <p className="text-[13px] text-[var(--gr-text-muted)]">完成率</p>
              <p
                className="gr-v2-nums mt-1 text-[14.5px] font-semibold"
                style={{
                  color: isCompleted ? 'var(--gr-success)' : 'var(--gr-text)',
                }}
              >
                <SlidingNumber value={progressPct} suffix="%" />
              </p>
            </div>
          </div>

          <div className="space-y-2.5 p-5">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--gr-border)]">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${progressPct}%`,
                  background: isBlocked
                    ? 'var(--gr-danger)'
                    : isCompleted
                      ? 'var(--gr-success)'
                      : 'var(--gr-accent)',
                }}
              />
            </div>
            <p className="text-[14px] leading-[1.65] text-[var(--gr-text-secondary)]">
              <span className="font-semibold text-[var(--gr-text)]">完成标准：</span>
              {task.completionCriteria}
            </p>
          </div>
        </section>

        {/* Built-in Module: 5-Minute Friction Breaker */}
        <section
          aria-label="5 分钟微步粉碎机"
          className="space-y-3.5 rounded-[var(--gr-r-card)] bg-[var(--bg-elevated)] p-5"
          style={{
            border: `1px solid ${isBlocked ? 'var(--gr-border-strong)' : 'var(--gr-border)'}`,
          }}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Zap
                  className="h-4 w-4 shrink-0 text-[var(--gr-accent-text)]"
                  aria-hidden="true"
                />
                <h3 className="text-[15px] font-semibold tracking-[-0.015em] text-[var(--gr-text)]">
                  受阻？启动 5 分钟微步粉碎机
                </h3>
              </div>
              <p className="mt-1 text-[13px] leading-[1.6] text-[var(--gr-text-secondary)]">
                将高阻力任务拆成首步仅 5 分钟的零门槛微步，核对后可一键生成待审提案。
              </p>
            </div>
            {isBlocked && (
              <span
                className="inline-flex shrink-0 items-center gap-1 rounded-[var(--gr-r-control)] border px-2.5 py-0.5 text-[13px] font-medium"
                style={{
                  backgroundColor: 'var(--gr-danger-soft)',
                  color: 'var(--gr-danger)',
                  borderColor: 'var(--gr-danger-border)',
                }}
              >
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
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
            className="w-full rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-[14px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] outline-none transition-colors focus:border-[var(--gr-border-strong)]"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[13px] text-[var(--gr-text-muted)]">
              只读试算 · 绝不直接改写计划
            </span>
            <button
              type="button"
              disabled={breaking}
              aria-busy={breaking || undefined}
              onClick={handleAnalyzeFriction}
              className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--gr-r-control)] px-3.5 text-[13px] font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55"
              style={{
                backgroundColor: 'var(--gr-cta-bg)',
                color: 'var(--gr-cta-fg)',
              }}
            >
              {breaking ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{breaking ? '拆解微步中…' : '启动 5 分钟微步粉碎机'}</span>
            </button>
          </div>

          {frictionError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-[var(--gr-r-control)] border px-3.5 py-2.5 text-[13px]"
              style={{
                backgroundColor: 'var(--gr-danger-soft)',
                color: 'var(--gr-danger)',
                borderColor: 'var(--gr-danger-border)',
              }}
            >
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{frictionError}</span>
            </div>
          )}

          {focusHint && !frictionResult && (
            <p
              role="status"
              className="rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-[13px] leading-[1.6] text-[var(--gr-text-secondary)]"
            >
              {focusHint}
            </p>
          )}

          <SmoothCollapse open={Boolean(frictionResult)}>
            {frictionResult && (
              <div
                className="mt-1 space-y-3.5 pt-3.5"
                style={{ borderTop: '1px solid var(--gr-border)' }}
              >
                {/* Diagnosis summary */}
                <div
                  className="rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-3.5 py-3 text-[13.5px] leading-[1.6] text-[var(--gr-text)]"
                >
                  <span className="mr-2 text-[13px] font-semibold text-[var(--gr-accent-text)]">
                    卡点分析
                  </span>
                  {frictionResult.diagnosis}
                </div>

                {/* Micro-step thread */}
                <ol aria-label="微步拆解清单" className="relative space-y-3.5 pl-5">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-3 left-[7px] top-3 w-[1px] bg-[var(--gr-border-strong)]"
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
                            backgroundColor: isFirst ? 'var(--gr-accent)' : 'var(--bg-surface)',
                            border: isFirst
                              ? '2px solid var(--gr-accent-border)'
                              : '1.5px solid var(--gr-border-strong)',
                          }}
                        />

                        <div className="space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-[14px] font-medium leading-snug text-[var(--gr-text)]">
                              <span className="gr-v2-mono mr-1.5 text-[13px] text-[var(--gr-text-muted)]">
                                0{idx + 1}
                              </span>
                              {step.title}
                            </p>
                            <span
                              className="gr-v2-nums shrink-0 rounded-[6px] border px-2 py-0.5 text-[13px] font-medium"
                              style={{
                                backgroundColor: 'var(--bg-surface)',
                                color: isFirst ? 'var(--gr-accent-text)' : 'var(--gr-text-secondary)',
                                borderColor: isFirst ? 'var(--gr-accent-border)' : 'var(--gr-border)',
                              }}
                            >
                              {isFirst ? `${step.plannedMinutes}m 起步` : `${step.plannedMinutes}m`}
                            </span>
                          </div>
                          <p className="text-[13px] leading-[1.6] text-[var(--gr-text-muted)]">
                            验收：{step.completionCriteria}
                          </p>
                          <div className="pt-0.5">
                            <button
                              type="button"
                              onClick={() => handleStartMicroStep(step)}
                              className="inline-flex h-8 items-center gap-1.5 rounded-[var(--gr-r-control)] px-3 text-[13px] font-medium transition-opacity hover:opacity-90"
                              style={
                                isFirst
                                  ? {
                                      backgroundColor: 'var(--gr-cta-bg)',
                                      color: 'var(--gr-cta-fg)',
                                    }
                                  : {
                                      backgroundColor: 'var(--bg-surface)',
                                      color: 'var(--gr-text-secondary)',
                                      border: '1px solid var(--gr-border)',
                                    }
                              }
                            >
                              <Play className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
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
                    className="rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-[13px] leading-[1.6] text-[var(--gr-text-secondary)]"
                  >
                    {focusHint}
                  </p>
                )}

                {/* One-click Create Pending Proposal */}
                <div
                  className="flex flex-wrap items-center justify-between gap-2 pt-3"
                  style={{ borderTop: '1px solid var(--gr-border)' }}
                >
                  {createdProposalId ? (
                    <div
                      className="flex w-full items-center justify-between gap-2 rounded-[var(--gr-r-control)] border px-3.5 py-2.5 text-[13px]"
                      style={{
                        backgroundColor: 'var(--gr-success-soft)',
                        borderColor: 'var(--gr-success-border)',
                        color: 'var(--gr-success)',
                      }}
                    >
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>待审提案已创建</span>
                      </span>
                      <code className="gr-v2-mono text-[13px] font-semibold">
                        {createdProposalId}
                      </code>
                    </div>
                  ) : (
                    <>
                      <span className="text-[13px] text-[var(--gr-text-muted)]">
                        保留已完成项 · 审阅后生效
                      </span>
                      <button
                        type="button"
                        disabled={creatingProposal}
                        onClick={handleCreateFrictionProposal}
                        className="inline-flex h-9 items-center gap-1.5 rounded-[var(--gr-r-control)] px-3.5 text-[13px] font-semibold transition-opacity hover:opacity-90 disabled:opacity-50"
                        style={{
                          backgroundColor: 'var(--gr-cta-bg)',
                          color: 'var(--gr-cta-fg)',
                        }}
                      >
                        <FileCheck2 className="h-4 w-4" aria-hidden="true" />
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
          className="space-y-3.5 rounded-[var(--gr-r-card)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[15px] font-semibold text-[var(--gr-text)]">记录本次投入</h3>
            <div
              className="inline-flex rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-canvas)] p-0.5"
            >
              {(['完成内容', '受阻原因'] as const).map((kind) => {
                const selected = outcome === kind;
                return (
                  <button
                    key={kind}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setOutcome(kind)}
                    className="rounded-[6px] px-2.5 py-1 text-[13px] font-medium transition-colors"
                    style={{
                      backgroundColor: selected ? 'var(--bg-surface)' : 'transparent',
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
                  className="gr-v2-nums whitespace-nowrap rounded-[var(--gr-r-control)] py-1.5 text-center text-[13px] font-medium transition-colors"
                  style={{
                    backgroundColor: selected ? 'var(--bg-surface)' : 'var(--bg-canvas)',
                    color: selected ? 'var(--gr-text)' : 'var(--gr-text-secondary)',
                    border: selected
                      ? '1px solid var(--gr-border-strong)'
                      : '1px solid var(--gr-border)',
                  }}
                >
                  {preset}m
                </button>
              );
            })}
            <input
              type="number"
              min={1}
              max={600}
              aria-label="自定义分钟数"
              placeholder="自定"
              value={customMinutes}
              onChange={(e) => {
                setCustomMinutes(e.target.value);
                const parsed = Number(e.target.value);
                if (parsed > 0) setMinutes(parsed);
              }}
              className="gr-v2-nums w-full min-w-0 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-canvas)] px-1.5 py-1.5 text-center text-[13px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] outline-none focus:border-[var(--gr-border-strong)]"
            />
          </div>

          <textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              outcome === '完成内容' ? '可选：补充本次进展备注…' : '可选：补充受阻原因…'
            }
            className="w-full resize-none rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-[14px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] outline-none focus:border-[var(--gr-border-strong)]"
          />

          <div className="flex justify-end">
            <button
              type="submit"
              className="h-9 rounded-[var(--gr-r-control)] px-4 text-[13.5px] font-semibold transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--gr-cta-bg)',
                color: 'var(--gr-cta-fg)',
              }}
            >
              记录 {minutes} 分钟
            </button>
          </div>
        </form>

        {/* Execution History */}
        <section className="space-y-2.5">
          <h3 className="px-1 text-[13.5px] font-semibold text-[var(--gr-text-secondary)]">
            执行历史（{logs.length}）
          </h3>
          {logs.length === 0 ? (
            <p className="px-1 text-[13px] text-[var(--gr-text-muted)]">暂无记录。</p>
          ) : (
            <div className="divide-y divide-[var(--gr-border)] overflow-hidden rounded-[var(--gr-r-card)] border border-[var(--gr-border)] bg-[var(--bg-elevated)]">
              {logs.map((log) => (
                <div key={log.id} className="px-4 py-3.5 text-[13px]">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="font-semibold"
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
                    <span className="text-[13px] text-[var(--gr-text-muted)]">
                      {log.recordedAt}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[14px] leading-[1.6] text-[var(--gr-text)]">{log.note}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {onAskAssistant && (
        <footer
          className="px-6 py-4"
          style={{ borderTop: '1px solid var(--gr-border)' }}
        >
          <button
            type="button"
            onClick={() => onAskAssistant(task)}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] text-[13.5px] font-medium text-[var(--gr-text)] transition-colors hover:border-[var(--gr-border-strong)] hover:bg-[var(--gr-surface-hover)]"
          >
            <MessageSquare className="h-4 w-4 text-[var(--gr-ai)]" aria-hidden="true" />
            <span>带此任务进入规划助手</span>
          </button>
        </footer>
      )}
    </aside>
  );
}
