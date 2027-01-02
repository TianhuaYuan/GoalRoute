import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  FileCheck2,
  MessageSquare,
  Sparkles,
  Target,
  X,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { breakTaskFriction } from '../../api/client';
import type { FrictionBreakResponseDto } from '../../api/types20';
import {
  GlowCard,
  ObsidianAiButton,
  SlidingNumber,
  SmoothCollapse,
} from '../../shared/motion/Primitives';
import type { TaskStatus } from '../../types';
import type {
  V2ExecutionLogItem,
  V2GoalSummary,
  V2ProposalDiffItem,
  V2TaskItem,
} from '../workspace/demoData';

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
    activeBg: 'var(--bg-elevated, var(--m3-surface-high))',
    activeColor: 'var(--gr-text)',
    activeBorder: 'var(--gr-border-strong)',
  },
  {
    value: 'IN_PROGRESS',
    label: '进行中',
    dotColor: 'var(--gr-cyan, var(--gr-accent))',
    activeBg: 'var(--gr-accent-soft)',
    activeColor: 'var(--gr-cyan, var(--gr-accent-ink))',
    activeBorder: 'var(--gr-info-border)',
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

  useEffect(() => {
    setFrictionReason('');
    setFrictionResult(null);
    setCreatedProposalId(null);
    setFrictionError(null);
    setBreaking(false);
    setCreatingProposal(false);
  }, [task.id]);

  const formatShortDate = (iso: string) => iso.slice(5).replace('-', '/');
  const progressPct = Math.min(
    100,
    Math.round((task.actualMinutes / Math.max(1, task.plannedMinutes)) * 100),
  );
  const isBlocked = task.status === 'BLOCKED';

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

  return (
    <aside
      aria-label="任务详情与执行记录"
      className="relative flex h-full flex-col text-[var(--gr-text)]"
      style={{
        backgroundColor: 'var(--bg-surface, var(--m3-card))',
        borderLeft: '1px solid var(--gr-border-strong)',
        boxShadow:
          'var(--gr-specular-top, inset 0 1px 0 oklch(1 0 0 / 0.085)), -12px 0 36px -16px rgba(0, 0, 0, 0.32)',
      }}
    >
      {/* Top 1px subtle semantic highlight bar */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[1px]"
        style={{
          background: isBlocked
            ? 'linear-gradient(90deg, transparent, var(--gr-danger), var(--gr-ai, var(--gr-violet)), transparent)'
            : 'linear-gradient(90deg, transparent, var(--gr-cyan, var(--gr-accent)), var(--gr-ai, var(--gr-violet)), transparent)',
          opacity: 0.75,
        }}
      />

      {/* Drawer Header */}
      <header
        className="flex items-start justify-between gap-3 px-6 pb-4 pt-5"
        style={{ borderBottom: '1px solid var(--gr-border)' }}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.04em] text-[var(--gr-text-muted)]">
            <Target className="h-3 w-3 shrink-0 text-[var(--gr-cyan, var(--gr-accent))]" />
            <span className="truncate">
              {goal?.title ? `${goal.title} · ${task.stageTitle}` : task.stageTitle}
            </span>
          </div>
          <h2 className="mt-1.5 text-[16.5px] font-semibold leading-snug tracking-[-0.025em] text-[var(--gr-text)]">
            {task.title}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭任务面板"
          className="rounded-lg p-1.5 text-[var(--gr-text-muted)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="gr-v2-scroll flex-1 space-y-5 overflow-y-auto px-6 py-5">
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
                className="inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[12px] font-medium transition-all"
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

        {/* AI Pending Adjustment Rationale Card */}
        {pendingDiff && (
          <div
            className="relative space-y-1.5 overflow-hidden rounded-xl p-3.5 text-xs"
            style={{
              backgroundColor: 'var(--m3-ghost-bg)',
              border: '1px solid var(--m3-ghost-border)',
            }}
          >
            <span
              aria-hidden="true"
              className="absolute bottom-2.5 left-0 top-2.5 w-[2.5px] rounded-r-full"
              style={{ background: 'var(--gr-cyan, var(--gr-accent))' }}
            />
            <div className="gr-v2-nums flex items-center gap-1.5 font-semibold text-[var(--m3-on-primary-container)]">
              <span>建议调整</span>
              <span className="opacity-65 line-through">{formatShortDate(task.dueDate)}</span>
              <ArrowRight className="h-3 w-3" />
              <span>{pendingDiff.newDueDate ? formatShortDate(pendingDiff.newDueDate) : '顺延'}</span>
              <span>· 预计 {pendingDiff.plannedMinutes} 分钟</span>
            </div>
            <p className="leading-relaxed text-[var(--gr-text-secondary)]">{pendingDiff.reason}</p>
          </div>
        )}

        {/* Crisp Telemetry Metadata Strip + Completion Criteria */}
        <section
          aria-label="任务元信息"
          className="overflow-hidden rounded-xl"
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
              <p className="flex items-center gap-1 text-[10.5px] uppercase tracking-[0.05em] text-[var(--gr-text-muted)]">
                <Calendar className="h-3 w-3" />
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
              <p className="flex items-center gap-1 text-[10.5px] uppercase tracking-[0.05em] text-[var(--gr-text-muted)]">
                <Clock className="h-3 w-3" />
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
              <p className="text-[10.5px] uppercase tracking-[0.05em] text-[var(--gr-text-muted)]">
                完成率
              </p>
              <p
                className="gr-v2-nums mt-1 text-[13px] font-semibold"
                style={{ color: 'var(--gr-cyan, var(--gr-accent))' }}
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
                    : 'var(--gr-cyan, var(--gr-accent))',
                }}
              />
            </div>
            <p className="leading-relaxed text-[var(--gr-text-secondary)]">
              <span className="font-semibold text-[var(--gr-text)]">完成标准：</span>
              {task.completionCriteria}
            </p>
          </div>
        </section>

        {/* Built-in Module: 5-Minute Friction Breaker (Chain of Thought Style) */}
        <GlowCard
          glow={isBlocked ? 'ai' : 'cyan'}
          className="space-y-3 rounded-2xl p-4"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Zap
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: 'var(--gr-ai, var(--gr-violet))' }}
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
                className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                style={{
                  backgroundColor: 'var(--gr-danger-soft)',
                  color: 'var(--gr-danger)',
                  border: '1px solid var(--gr-danger-border)',
                }}
              >
                <AlertTriangle className="h-2.5 w-2.5" />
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
            className="w-full rounded-xl px-3 py-2 text-[12.5px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] outline-none transition-colors focus-visible:outline-none focus:border-[var(--gr-cyan-border)]"
            style={{
              backgroundColor: 'var(--bg-canvas, var(--gr-bg))',
              border: '1px solid var(--gr-border)',
            }}
          />

          <div className="flex items-center justify-between gap-2">
            <span className="gr-v2-nums text-[11px] text-[var(--gr-text-muted)]">
              只读试算 · 绝不直接改写计划
            </span>
            <ObsidianAiButton
              type="button"
              size="sm"
              loading={breaking}
              loadingLabel="拆解微步中…"
              icon={<Sparkles className="h-3.5 w-3.5" />}
              onClick={handleAnalyzeFriction}
            >
              启动 5 分钟微步粉碎机
            </ObsidianAiButton>
          </div>

          {frictionError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl px-3 py-2 text-[12px]"
              style={{
                backgroundColor: 'var(--gr-danger-soft)',
                color: 'var(--gr-danger)',
                border: '1px solid var(--gr-danger-border)',
              }}
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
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
                  className="rounded-xl px-3 py-2.5 text-[12px] leading-relaxed"
                  style={{
                    backgroundColor: 'var(--gr-violet-soft)',
                    border: '1px solid var(--gr-border)',
                    color: 'var(--gr-text)',
                  }}
                >
                  <span
                    className="mr-1.5 text-[11px] font-semibold uppercase tracking-[0.05em]"
                    style={{ color: 'var(--gr-ai, var(--gr-violet))' }}
                  >
                    AI 诊断
                  </span>
                  {frictionResult.diagnosis}
                </div>

                {/* Chain-of-Thought Vertical 1px Thread + Minimal Step Dots */}
                <ol
                  aria-label="微步拆解清单"
                  className="relative space-y-3 pl-5"
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-3 left-[7px] top-3 w-[1px]"
                    style={{ backgroundColor: 'var(--gr-border-strong)' }}
                  />

                  {frictionResult.microSteps.map((step, idx) => {
                    const isFirst = idx === 0;
                    return (
                      <li key={`${step.title}-${idx}`} className="relative">
                        <span
                          aria-hidden="true"
                          className="absolute -left-[18px] top-1.5 flex h-2.5 w-2.5 items-center justify-center rounded-full"
                          style={{
                            backgroundColor: isFirst
                              ? 'var(--gr-cyan, var(--gr-accent))'
                              : 'var(--bg-elevated, var(--gr-surface-subtle))',
                            border: isFirst
                              ? '2px solid color-mix(in srgb, var(--gr-cyan, var(--gr-accent)) 35%, transparent)'
                              : '1.5px solid var(--gr-border-strong)',
                            boxShadow: isFirst
                              ? '0 0 10px color-mix(in srgb, var(--gr-cyan, var(--gr-accent)) 55%, transparent)'
                              : 'none',
                          }}
                        />

                        <div className="space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-[12.5px] font-medium leading-snug text-[var(--gr-text)]">
                              <span className="gr-v2-mono mr-1.5 text-[11px] text-[var(--gr-text-muted)]">
                                0{idx + 1}
                              </span>
                              {step.title}
                            </p>
                            <span
                              className="gr-v2-nums shrink-0 rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold"
                              style={{
                                backgroundColor: isFirst
                                  ? 'var(--gr-accent-soft)'
                                  : 'var(--bg-elevated, var(--gr-surface-subtle))',
                                color: isFirst
                                  ? 'var(--gr-cyan, var(--gr-accent))'
                                  : 'var(--gr-text-secondary)',
                              }}
                            >
                              {isFirst ? `${step.plannedMinutes}m 起步` : `${step.plannedMinutes}m`}
                            </span>
                          </div>
                          <p className="text-[11.5px] leading-relaxed text-[var(--gr-text-muted)]">
                            验收：{step.completionCriteria}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ol>

                {/* One-click Create Pending Proposal */}
                <div
                  className="flex flex-wrap items-center justify-between gap-2 pt-2.5"
                  style={{ borderTop: '1px solid var(--gr-border)' }}
                >
                  {createdProposalId ? (
                    <div
                      className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-[12px]"
                      style={{
                        backgroundColor: 'var(--gr-success-soft)',
                        border: '1px solid var(--gr-success-border)',
                        color: 'var(--gr-success)',
                      }}
                    >
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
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
                        className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
                        style={{
                          backgroundColor: 'var(--gr-accent)',
                          color: 'var(--gr-on-accent)',
                        }}
                      >
                        <FileCheck2 className="h-3.5 w-3.5" />
                        {creatingProposal ? '生成提案中…' : '一键生成待审提案'}
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
          </SmoothCollapse>
        </GlowCard>

        {/* Quick Execution Log Form */}
        <form
          onSubmit={handleSubmit}
          className="space-y-3 rounded-2xl p-4"
          style={{
            backgroundColor: 'var(--bg-elevated, var(--gr-surface-subtle))',
            border: '1px solid var(--gr-border)',
          }}
        >
          <div className="flex items-center justify-between">
            <h3 className="text-[13px] font-semibold text-[var(--gr-text)]">记录本次投入</h3>
            <div
              className="inline-flex rounded-full p-0.5 text-xs"
              style={{
                backgroundColor: 'var(--bg-canvas, var(--gr-bg))',
                border: '1px solid var(--gr-border)',
              }}
            >
              {(['完成内容', '受阻原因'] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => setOutcome(kind)}
                  className="rounded-full px-3 py-1 text-[11.5px] font-medium transition-colors"
                  style={{
                    backgroundColor:
                      outcome === kind ? 'var(--gr-accent-soft)' : 'transparent',
                    color:
                      outcome === kind
                        ? 'var(--gr-cyan, var(--gr-accent-ink))'
                        : 'var(--gr-text-secondary)',
                  }}
                >
                  {kind}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-5 gap-1.5">
            {QUICK_MINUTES.map((preset) => {
              const selected = !customMinutes && minutes === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setMinutes(preset);
                    setCustomMinutes('');
                  }}
                  className="gr-v2-nums whitespace-nowrap rounded-lg py-1.5 text-center text-[11.5px] font-medium transition-colors"
                  style={{
                    backgroundColor: selected
                      ? 'var(--gr-accent-soft)'
                      : 'var(--bg-canvas, var(--gr-bg))',
                    color: selected
                      ? 'var(--gr-cyan, var(--gr-accent-ink))'
                      : 'var(--gr-text-secondary)',
                    border: selected
                      ? '1px solid var(--gr-info-border)'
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
              className="gr-v2-nums w-full min-w-0 rounded-lg px-1.5 py-1.5 text-center text-[11.5px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] outline-none focus-visible:outline-none focus:border-[var(--gr-cyan-border)]"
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
            className="w-full resize-none rounded-xl px-3.5 py-2.5 text-[13px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] outline-none focus-visible:outline-none focus:border-[var(--gr-cyan-border)]"
            style={{
              backgroundColor: 'var(--bg-canvas, var(--gr-bg))',
              border: '1px solid var(--gr-border)',
            }}
          />

          <div className="flex justify-end">
            <button
              type="submit"
              className="rounded-lg bg-[var(--gr-accent)] px-4 py-1.5 text-xs font-medium text-[var(--gr-on-accent)] transition-colors hover:bg-[var(--gr-accent-hover)]"
            >
              记录 {minutes} 分钟
            </button>
          </div>
        </form>

        {/* Execution History (Flat hairline list — zero box-in-box clutter) */}
        <section className="space-y-2">
          <h3 className="px-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--gr-text-muted)]">
            执行历史（{logs.length}）
          </h3>
          {logs.length === 0 ? (
            <p className="px-1 text-xs text-[var(--gr-text-muted)]">暂无记录。</p>
          ) : (
            <div
              className="divide-y divide-[var(--gr-border)] overflow-hidden rounded-xl"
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
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--gr-surface-hover)]"
            style={{
              backgroundColor: 'var(--bg-elevated, var(--gr-surface-subtle))',
              border: '1px solid var(--gr-border)',
            }}
          >
            <MessageSquare className="h-3.5 w-3.5 text-[var(--gr-cyan, var(--gr-accent))]" />
            带此任务进入规划助手
          </button>
        </footer>
      )}
    </aside>
  );
}
