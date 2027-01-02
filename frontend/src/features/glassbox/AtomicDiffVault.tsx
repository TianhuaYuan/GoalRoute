import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { clsx, type ClassValue } from 'clsx';
import dayjs from 'dayjs';
import { AnimatePresence, motion } from 'motion/react';
import { twMerge } from 'tailwind-merge';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  FileCheck2,
  Fingerprint,
  GitMerge,
  History,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  Minus,
  Pencil,
  Plus,
  RotateCcw,
  ScanSearch,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Wrench,
  X,
} from 'lucide-react';
import {
  GlassboxConflictError,
  GlassboxValidationError,
  confirmProposal,
  generateUuidV4,
  getDefaultDemoProposal,
  getRebasePreview,
} from './api';
import type {
  ChangeCommandInput,
  ConfirmProposalResponse,
  DiffOperation,
  GlassboxProposalDto,
  GuardrailCheckItem,
  ProposalViolation,
  RebaseConflictItem,
  RebasePreviewResponse,
} from './types';

function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export interface AtomicDiffVaultProps {
  proposal?: GlassboxProposalDto | null;
  goalId?: string;
  demoMode?: boolean;
  xray?: boolean;
  onConfirmed?: (response: ConfirmProposalResponse) => void;
  onProposalUpdated?: (proposal: GlassboxProposalDto) => void;
  onNavigateTab?: (tab: 'chronosim' | 'timeline') => void;
  className?: string;
}

type DiffFilterTab = 'ALL' | 'ADD' | 'UPDATE' | 'REMOVE' | 'KEEP';
type RebaseChoice = 'current' | 'proposal';

const FALLBACK_GUARDRAILS: GuardrailCheckItem[] = [
  {
    id: 'schema_contract',
    label: '字段格式与状态校验',
    tier: 'L0',
    status: 'pass',
    message: '全部任务字段、日期格式与状态均符合规范。',
  },
  {
    id: 'no_delete_guard',
    label: '禁删保护红线',
    tier: 'L3',
    status: 'pass',
    message: '不包含任何删除指令，历史任务与记录完整保留。',
  },
  {
    id: 'completed_lock',
    label: '已完成任务强锁',
    tier: 'L3',
    status: 'pass',
    message: '所有已完成任务均锁定为保持状态，不会被改写。',
  },
  {
    id: 'dag_acyclic_depth',
    label: '依赖无环与层级约束',
    tier: 'L2',
    status: 'pass',
    message: '任务前后依赖无循环冲突，层级深度满足限制。',
  },
  {
    id: 'q1_weekly_capacity',
    label: '每周容量负荷校核',
    tier: 'L1',
    status: 'pass',
    message: '每周规划投入处于可用时长预算安全范围内。',
  },
  {
    id: 'prompt_injection_guard',
    label: '越权与指令安全隔离',
    tier: 'L2',
    status: 'pass',
    message: '所有变更严格限定在当前目标范围内，无异常指令。',
  },
];

const DIFF_TABS: Array<{ key: DiffFilterTab; label: string }> = [
  { key: 'ALL', label: '全部' },
  { key: 'ADD', label: '新增' },
  { key: 'UPDATE', label: '调整' },
  { key: 'REMOVE', label: '移除' },
  { key: 'KEEP', label: '保持' },
];

function getOperationMeta(op: DiffOperation): {
  label: string;
  badgeClass: string;
  Icon: typeof Plus;
} {
  switch (op) {
    case 'ADD':
      return {
        label: '新增',
        badgeClass:
          'border-[color-mix(in_oklab,var(--gb-emerald)_36%,transparent)] bg-[var(--gb-emerald-soft)] text-[var(--gb-emerald)]',
        Icon: Plus,
      };
    case 'UPDATE':
      return {
        label: '调整',
        badgeClass:
          'border-[color-mix(in_oklab,var(--gb-amber)_38%,transparent)] bg-[var(--gb-amber-soft)] text-[var(--gb-amber)]',
        Icon: Pencil,
      };
    case 'REMOVE':
      return {
        label: '移除',
        badgeClass:
          'border-[color-mix(in_oklab,var(--gb-crimson)_44%,transparent)] bg-[var(--gb-crimson-soft)] text-[var(--gb-crimson)]',
        Icon: Minus,
      };
    case 'KEEP':
    default:
      return {
        label: '保持',
        badgeClass:
          'border-[var(--gb-border)] bg-[var(--gb-surface-subtle)] text-[var(--gb-text-secondary)]',
        Icon: Check,
      };
  }
}

function getProposalStatusLabel(status: GlassboxProposalDto['status']): {
  label: string;
  toneClass: string;
} {
  switch (status) {
    case 'APPLIED':
      return {
        label: '已应用',
        toneClass:
          'border-[color-mix(in_oklab,var(--gb-emerald)_36%,transparent)] bg-[var(--gb-emerald-soft)] text-[var(--gb-emerald)]',
      };
    case 'REJECTED':
      return {
        label: '已拒绝',
        toneClass:
          'border-[color-mix(in_oklab,var(--gb-crimson)_38%,transparent)] bg-[var(--gb-crimson-soft)] text-[var(--gb-crimson)]',
      };
    case 'PENDING_REVIEW':
    default:
      return {
        label: '待确认',
        toneClass:
          'border-[var(--gb-border-strong)] bg-[var(--gb-surface-subtle)] text-[var(--gb-text-secondary)]',
      };
  }
}

function isConflict409Error(
  err: unknown,
): err is GlassboxConflictError | { status: number; message?: string; code?: string } {
  if (err instanceof GlassboxConflictError) return true;
  if (typeof err === 'object' && err !== null && 'status' in err) {
    return (err as { status?: unknown }).status === 409;
  }
  return false;
}

function applyViolationsToGuardrails(
  baseChecks: GuardrailCheckItem[],
  violations: ProposalViolation[],
  fallbackMessage: string,
): GuardrailCheckItem[] {
  const checks = (
    baseChecks.length > 0 ? baseChecks : FALLBACK_GUARDRAILS
  ).map((c) => ({ ...c }));

  if (violations.length === 0) {
    return checks.map((c) =>
      c.id === 'schema_contract'
        ? { ...c, status: 'blocked' as const, message: fallbackMessage }
        : c,
    );
  }

  for (const v of violations) {
    const codeUpper = v.code.toUpperCase();
    const msgLower = v.message.toLowerCase();
    let targetId = 'schema_contract';

    if (
      codeUpper.includes('OPERATION_NOT_SUPPORTED') ||
      msgLower.includes('delete')
    ) {
      targetId = 'no_delete_guard';
    } else if (
      codeUpper.includes('COMPLETED_TASK_MUST_KEEP') ||
      msgLower.includes('completed')
    ) {
      targetId = 'completed_lock';
    } else if (
      msgLower.includes('weeklyavailableminutes') ||
      msgLower.includes('week starting') ||
      codeUpper.includes('CAPACITY')
    ) {
      targetId = 'q1_weekly_capacity';
    } else if (
      msgLower.includes('cycle') ||
      msgLower.includes('depth') ||
      msgLower.includes('subtask')
    ) {
      targetId = 'dag_acyclic_depth';
    }

    const idx = checks.findIndex((c) => c.id === targetId);
    if (idx >= 0) {
      checks[idx] = {
        ...checks[idx],
        status: 'blocked',
        message: `${v.code}：${v.message}`,
      };
    }
  }
  return checks;
}

function fireConfirmConfetti(): void {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
  if (/jsdom/i.test(navigator.userAgent)) return;
  try {
    void confetti({
      particleCount: 36,
      spread: 52,
      origin: { y: 0.72 },
      colors: ['#22d3ee', '#34d399', '#a78bfa', '#e4e4e7'],
      disableForReducedMotion: true,
    });
  } catch {
    // Ignore canvas errors in headless/test environments
  }
}

function cloneProposal(src: GlassboxProposalDto): GlassboxProposalDto {
  return {
    ...src,
    diffs: src.diffs.map((item) => ({
      ...item,
      fieldChanges: item.fieldChanges.map((fc) => ({ ...fc })),
    })),
    guardrails: {
      ...src.guardrails,
      checks: src.guardrails.checks.map((c) => ({ ...c })),
    },
    rawCommands: src.rawCommands
      ? src.rawCommands.map((cmd) => ({
          ...cmd,
          after: cmd.after ? { ...cmd.after } : null,
        }))
      : undefined,
  };
}

function injectL3Violation(base: GlassboxProposalDto): GlassboxProposalDto {
  const next = cloneProposal(base);
  const completedIdx = next.diffs.findIndex(
    (item) => item.status === 'COMPLETED' || item.lockedKeep,
  );
  let tamperedTitle = '已完成核心任务';

  if (completedIdx >= 0) {
    const target = next.diffs[completedIdx];
    tamperedTitle = target.title;
    next.diffs[completedIdx] = {
      ...target,
      operation: 'UPDATE',
      lockedKeep: false,
      reason: '演练注入：尝试改写已完成任务状态，触发不可变锁定拦截。',
      fieldChanges: [
        ...target.fieldChanges,
        {
          field: 'status',
          label: '任务状态',
          before: '已完成',
          after: '待办',
        },
      ],
    };
  }

  const hasRemove = next.diffs.some((item) => item.operation === 'REMOVE');
  if (!hasRemove) {
    next.diffs.unshift({
      taskId: 'sim_l3_delete_probe',
      stageId: next.diffs[0]?.stageId ?? 'stage_1',
      stageTitle: next.diffs[0]?.stageTitle ?? '阶段一',
      title: '历史任务条目（演练非法移除）',
      status: 'TODO',
      operation: 'REMOVE',
      lockedKeep: false,
      reason: '演练注入：尝试发起移除指令，触发禁删安全规则拦截。',
      fieldChanges: [
        {
          field: 'operation',
          label: '变更类型',
          before: '保持',
          after: '移除',
        },
      ],
      oldMinutes: 60,
      newMinutes: 0,
    });
  }

  const baseChecks =
    next.guardrails.checks.length > 0
      ? next.guardrails.checks
      : FALLBACK_GUARDRAILS.map((c) => ({ ...c }));

  let flaggedAnyL3 = false;
  next.guardrails = {
    overall: 'blocked',
    checks: baseChecks.map((check) => {
      const isCompletedRule =
        check.label.includes('已完成') ||
        check.id.toLowerCase().includes('completed');
      const isDeleteRule =
        check.label.includes('禁删') ||
        check.id.toLowerCase().includes('delete');
      if (isCompletedRule) {
        flaggedAnyL3 = true;
        return {
          ...check,
          tier: 'L3',
          status: 'blocked',
          message: `拦截到试图改写已完成任务「${tamperedTitle}」，已完成锁定保护已阻断提交。`,
        };
      }
      if (isDeleteRule) {
        flaggedAnyL3 = true;
        return {
          ...check,
          tier: 'L3',
          status: 'blocked',
          message: '检测到非法的任务移除指令，禁删保护红线已阻断提交。',
        };
      }
      return check;
    }),
  };

  if (!flaggedAnyL3) {
    next.guardrails.checks = next.guardrails.checks.map((check, idx) =>
      check.tier === 'L3' || idx === 1
        ? {
            ...check,
            tier: 'L3',
            status: 'blocked',
            message: '检测到违规删除或修改已完成任务，已阻断变更提交。',
          }
        : check,
    );
  }

  return next;
}

function repairBlockedProposal(current: GlassboxProposalDto): GlassboxProposalDto {
  const repaired = cloneProposal(current);
  repaired.diffs = repaired.diffs
    .filter((item) => item.taskId !== 'sim_l3_delete_probe')
    .map((item) => {
      if (item.operation === 'REMOVE' || item.status === 'COMPLETED') {
        return {
          ...item,
          operation: 'KEEP',
          lockedKeep: item.status === 'COMPLETED' ? true : item.lockedKeep,
          fieldChanges: [],
          reason:
            item.status === 'COMPLETED'
              ? '已自动恢复已完成任务不可变锁定。'
              : '已自动撤回非法移除指令，恢复保持状态。',
        };
      }
      return item;
    });

  const checks = (
    repaired.guardrails.checks.length > 0
      ? repaired.guardrails.checks
      : FALLBACK_GUARDRAILS
  ).map((check) =>
    check.status === 'blocked'
      ? {
          ...check,
          status: 'pass' as const,
          message: `${check.label}已修复并通过安全校验。`,
        }
      : check,
  );

  const hasWarn = checks.some((c) => c.status === 'warn');
  repaired.guardrails = {
    overall: hasWarn ? 'warn' : 'pass',
    checks,
  };
  return repaired;
}

function conflictKey(conflict: RebaseConflictItem, index: number): string {
  return `${conflict.taskId}::${conflict.field}::${index}`;
}

function formatFieldValue(val: string | number | null): string {
  if (val === null || val === '') return '—';
  return String(val);
}

function formatDeltaDate(dateStr?: string): string {
  if (!dateStr) return '待定';
  return dateStr.length >= 10 ? dateStr.slice(5, 10) : dateStr;
}

function formatConflictFieldLabel(field: string): string {
  switch (field) {
    case 'dueDate':
      return '截止日期';
    case 'plannedMinutes':
      return '计划时长';
    case 'title':
      return '任务标题';
    case 'status':
      return '任务状态';
    case 'priority':
      return '优先级';
    default:
      return field;
  }
}

export function AtomicDiffVault({
  proposal,
  goalId = 'goal_python_8w',
  demoMode = true,
  xray = false,
  onConfirmed,
  onProposalUpdated,
  onNavigateTab,
  className,
}: AtomicDiffVaultProps) {
  // Strictly avoid calling getDefaultDemoProposal when demoMode === false or proposal is explicitly provided
  const incomingProposal = useMemo<GlassboxProposalDto | null>(() => {
    if (proposal !== undefined) return proposal;
    if (demoMode) return getDefaultDemoProposal(goalId);
    return null;
  }, [demoMode, goalId, proposal]);

  const [workingProposal, setWorkingProposal] =
    useState<GlassboxProposalDto | null>(() =>
      incomingProposal ? cloneProposal(incomingProposal) : null,
    );
  const [preSimulationSnapshot, setPreSimulationSnapshot] =
    useState<GlassboxProposalDto | null>(null);
  const [isL3Simulated, setIsL3Simulated] = useState(false);

  const [activeTab, setActiveTab] = useState<DiffFilterTab>('ALL');
  const [guardrailsExpanded, setGuardrailsExpanded] = useState<boolean>(
    () => xray || incomingProposal?.guardrails.overall === 'blocked',
  );

  const [isConfirming, setIsConfirming] = useState(false);
  const [isReplaying, setIsReplaying] = useState(false);
  const [confirmResult, setConfirmResult] =
    useState<ConfirmProposalResponse | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  const [isLoadingRebase, setIsLoadingRebase] = useState(false);
  const [rebasePreview, setRebasePreview] =
    useState<RebasePreviewResponse | null>(null);
  const [rebaseChoices, setRebaseChoices] = useState<
    Record<string, RebaseChoice>
  >({});
  const [conflictReason, setConflictReason] = useState<string | null>(null);
  const [rebaseNotice, setRebaseNotice] = useState<string | null>(null);

  const lastSubmittedConfirmRef = useRef<{
    proposalId: string;
    sourceVersion: string;
    proposalRevision: number;
    summary: string | null;
    commands?: ChangeCommandInput[];
    idempotencyKey: string;
  } | null>(null);

  const makeProposalSig = (p: GlassboxProposalDto | null): string =>
    p ? `${p.proposalId}:${p.proposalRevision}:${p.sourceVersion}` : '__empty__';

  const lastProposalSigRef = useRef<string>(makeProposalSig(incomingProposal));

  // Sync whenever parent hands in a different proposal / revision / base version
  useEffect(() => {
    const nextSig = makeProposalSig(incomingProposal);
    if (nextSig !== lastProposalSigRef.current) {
      lastProposalSigRef.current = nextSig;
      setWorkingProposal(incomingProposal ? cloneProposal(incomingProposal) : null);
      setPreSimulationSnapshot(null);
      setIsL3Simulated(false);
      setConfirmResult(null);
      setConfirmError(null);
      setRebasePreview(null);
      setRebaseChoices({});
      setConflictReason(null);
      setRebaseNotice(null);
      setActiveTab('ALL');
      setGuardrailsExpanded(
        xray || incomingProposal?.guardrails.overall === 'blocked',
      );
    }
  }, [incomingProposal, xray]);

  const guardrailChecks = useMemo(
    () =>
      workingProposal && workingProposal.guardrails.checks.length > 0
        ? workingProposal.guardrails.checks
        : FALLBACK_GUARDRAILS,
    [workingProposal],
  );

  const blockedChecks = useMemo(
    () => guardrailChecks.filter((c) => c.status === 'blocked'),
    [guardrailChecks],
  );
  const warnChecks = useMemo(
    () => guardrailChecks.filter((c) => c.status === 'warn'),
    [guardrailChecks],
  );
  const passedChecksCount = useMemo(
    () => guardrailChecks.filter((c) => c.status === 'pass').length,
    [guardrailChecks],
  );
  const hasAnyBlock =
    blockedChecks.length > 0 ||
    workingProposal?.guardrails.overall === 'blocked';

  // Auto-expand guardrails drawer whenever blocked or X-Ray mode turns on
  useEffect(() => {
    if (hasAnyBlock || xray) {
      setGuardrailsExpanded(true);
    }
  }, [hasAnyBlock, xray]);

  const diffCounts = useMemo(() => {
    const counts: Record<DiffFilterTab, number> = {
      ALL: workingProposal?.diffs.length ?? 0,
      ADD: 0,
      UPDATE: 0,
      REMOVE: 0,
      KEEP: 0,
    };
    if (!workingProposal) return counts;
    for (const item of workingProposal.diffs) {
      counts[item.operation] += 1;
    }
    return counts;
  }, [workingProposal]);

  const filteredDiffs = useMemo(() => {
    if (!workingProposal) return [];
    if (activeTab === 'ALL') return workingProposal.diffs;
    return workingProposal.diffs.filter((d) => d.operation === activeTab);
  }, [activeTab, workingProposal]);

  const lockedCompletedCount = useMemo(() => {
    if (!workingProposal) return 0;
    return workingProposal.diffs.filter(
      (d) => d.lockedKeep || (d.status === 'COMPLETED' && d.operation === 'KEEP'),
    ).length;
  }, [workingProposal]);

  const netMinutesDelta = useMemo(() => {
    if (!workingProposal) return 0;
    let delta = 0;
    for (const item of workingProposal.diffs) {
      switch (item.operation) {
        case 'ADD':
          delta += item.newMinutes ?? 0;
          break;
        case 'UPDATE':
          if (
            typeof item.newMinutes === 'number' &&
            typeof item.oldMinutes === 'number'
          ) {
            delta += item.newMinutes - item.oldMinutes;
          }
          break;
        case 'REMOVE':
          delta -= item.oldMinutes ?? 0;
          break;
        case 'KEEP':
        default:
          break;
      }
    }
    return delta;
  }, [workingProposal]);

  const handleToggleL3Simulation = useCallback(() => {
    if (!workingProposal) return;
    setConfirmError(null);
    if (!isL3Simulated) {
      setPreSimulationSnapshot(cloneProposal(workingProposal));
      const violated = injectL3Violation(workingProposal);
      setWorkingProposal(violated);
      setIsL3Simulated(true);
      setGuardrailsExpanded(true);
      setActiveTab('ALL');
      onProposalUpdated?.(violated);
    } else {
      const restored = preSimulationSnapshot
        ? cloneProposal(preSimulationSnapshot)
        : repairBlockedProposal(workingProposal);
      setWorkingProposal(restored);
      setPreSimulationSnapshot(null);
      setIsL3Simulated(false);
      onProposalUpdated?.(restored);
    }
  }, [isL3Simulated, onProposalUpdated, preSimulationSnapshot, workingProposal]);

  const handleRepairViolation = useCallback(() => {
    if (!workingProposal) return;
    setConfirmError(null);
    if (isL3Simulated && preSimulationSnapshot) {
      const restored = cloneProposal(preSimulationSnapshot);
      setWorkingProposal(restored);
      setPreSimulationSnapshot(null);
      setIsL3Simulated(false);
      onProposalUpdated?.(restored);
      return;
    }
    const repaired = repairBlockedProposal(workingProposal);
    setWorkingProposal(repaired);
    setIsL3Simulated(false);
    setPreSimulationSnapshot(null);
    onProposalUpdated?.(repaired);
  }, [
    isL3Simulated,
    onProposalUpdated,
    preSimulationSnapshot,
    workingProposal,
  ]);

  const openRebaseDrawer = useCallback(
    async (reasonMessage: string) => {
      if (!workingProposal) return;
      setConflictReason(reasonMessage);
      setIsLoadingRebase(true);
      setRebaseNotice(null);
      try {
        const preview = await getRebasePreview(workingProposal.proposalId, {
          demoMode,
        });
        setRebasePreview(preview);
        const initialChoices: Record<string, RebaseChoice> = {};
        preview.conflicts.forEach((c, idx) => {
          initialChoices[conflictKey(c, idx)] = 'current';
        });
        setRebaseChoices(initialChoices);
      } catch (err) {
        setConfirmError(
          err instanceof Error
            ? `获取版本冲突预览失败：${err.message}`
            : '获取版本冲突预览失败，请稍后重试。',
        );
      } finally {
        setIsLoadingRebase(false);
      }
    },
    [demoMode, workingProposal],
  );

  const executeConfirm = useCallback(
    async (opts?: { simulateConflict409?: boolean }) => {
      if (!workingProposal) return;
      if (hasAnyBlock && !opts?.simulateConflict409) return;
      setConfirmError(null);
      setRebaseNotice(null);
      setIsConfirming(true);
      const idempotencyKey = generateUuidV4();
      const canonicalSummary =
        workingProposal.rawSummary !== undefined
          ? workingProposal.rawSummary
          : workingProposal.summary;
      const canonicalCommands = workingProposal.rawCommands;
      try {
        const res = await confirmProposal(
          workingProposal.proposalId,
          {
            sourceVersion: workingProposal.sourceVersion,
            proposalRevision: workingProposal.proposalRevision,
            idempotencyKey,
            summary: canonicalSummary,
            commands: canonicalCommands,
            simulateConflict409: opts?.simulateConflict409,
          },
          { demoMode },
        );
        lastSubmittedConfirmRef.current = {
          proposalId: workingProposal.proposalId,
          sourceVersion: workingProposal.sourceVersion,
          proposalRevision: workingProposal.proposalRevision,
          summary: canonicalSummary,
          commands: canonicalCommands,
          idempotencyKey: res.idempotencyKey || idempotencyKey,
        };
        setConfirmResult(res);
        setRebasePreview(null);
        setConflictReason(null);

        if (res.status === 'APPLIED') {
          setWorkingProposal((prev) =>
            prev
              ? {
                  ...prev,
                  status: 'APPLIED',
                  isStale: false,
                  currentGoalVersion: res.currentVersion,
                }
              : prev,
          );
          if (!res.replayed) {
            fireConfirmConfetti();
          }
        }
        onConfirmed?.(res);
      } catch (err) {
        if (isConflict409Error(err)) {
          const message =
            err instanceof Error
              ? err.message
              : '计划在确认前已有新的并发修改，请先合并冲突后再提交。';
          await openRebaseDrawer(message);
        } else if (err instanceof GlassboxValidationError) {
          const isNoChange =
            err.code === 'NO_EFFECTIVE_CHANGE' ||
            err.violations.some((v) => v.code === 'NO_EFFECTIVE_CHANGE');
          if (isNoChange) {
            setConfirmError(
              '该提案与当前正式计划内容一致，无需重复提交。',
            );
          } else {
            const nextChecks = applyViolationsToGuardrails(
              workingProposal.guardrails.checks,
              err.violations,
              err.message,
            );
            setWorkingProposal((prev) =>
              prev
                ? {
                    ...prev,
                    guardrails: {
                      overall: 'blocked',
                      checks: nextChecks,
                    },
                  }
                : prev,
            );
            setGuardrailsExpanded(true);
            setConfirmError(
              err.violations[0]?.message
                ? `安全校验未通过：${err.violations[0].message}`
                : `安全校验未通过：${err.message}`,
            );
          }
        } else {
          setConfirmError(
            err instanceof Error
              ? err.message
              : '提交变更失败，请检查网络连接后重试。',
          );
        }
      } finally {
        setIsConfirming(false);
      }
    },
    [demoMode, hasAnyBlock, onConfirmed, openRebaseDrawer, workingProposal],
  );

  const handleReplayConfirm = useCallback(async () => {
    if (!confirmResult || !workingProposal) return;
    setConfirmError(null);
    setIsReplaying(true);
    const prevReq = lastSubmittedConfirmRef.current;
    try {
      const res = await confirmProposal(
        prevReq?.proposalId ?? workingProposal.proposalId,
        {
          sourceVersion: prevReq?.sourceVersion ?? confirmResult.sourceVersion,
          proposalRevision:
            prevReq?.proposalRevision ?? workingProposal.proposalRevision,
          idempotencyKey: prevReq?.idempotencyKey ?? confirmResult.idempotencyKey,
          summary:
            prevReq !== null
              ? prevReq.summary
              : workingProposal.rawSummary !== undefined
                ? workingProposal.rawSummary
                : workingProposal.summary,
          commands: prevReq?.commands ?? workingProposal.rawCommands,
          forceReplay: true,
        },
        { demoMode },
      );
      setConfirmResult(res);
    } catch (err) {
      setConfirmError(
        err instanceof Error ? err.message : '幂等重放校验请求失败。',
      );
    } finally {
      setIsReplaying(false);
    }
  }, [confirmResult, demoMode, workingProposal]);

  const handleSelectRebaseChoice = useCallback(
    (key: string, choice: RebaseChoice) => {
      setRebaseChoices((prev) => ({ ...prev, [key]: choice }));
    },
    [],
  );

  const handleApplyRebaseMerge = useCallback(() => {
    if (!rebasePreview || !workingProposal) return;
    const updated = cloneProposal(workingProposal);
    updated.sourceVersion = rebasePreview.currentVersion;
    updated.currentGoalVersion = rebasePreview.currentVersion;
    updated.isStale = false;
    updated.proposalRevision = workingProposal.proposalRevision + 1;
    updated.status = 'PENDING_REVIEW';

    const conflictMapByTask = new Map<
      string,
      Array<{ conflict: RebaseConflictItem; choice: RebaseChoice }>
    >();
    rebasePreview.conflicts.forEach((conflict, idx) => {
      const choice = rebaseChoices[conflictKey(conflict, idx)] ?? 'current';
      const bucket = conflictMapByTask.get(conflict.taskId) ?? [];
      bucket.push({ conflict, choice });
      conflictMapByTask.set(conflict.taskId, bucket);
    });

    updated.diffs = updated.diffs.map((diff) => {
      const taskConflicts = conflictMapByTask.get(diff.taskId);
      if (!taskConflicts || taskConflicts.length === 0) return diff;

      const nextFieldChanges = [...diff.fieldChanges];
      let nextDueDate = diff.newDueDate;
      let nextMinutes = diff.newMinutes;
      const notes: string[] = [];

      for (const { conflict, choice } of taskConflicts) {
        const chosenVal =
          choice === 'current' ? conflict.currentValue : conflict.proposalValue;
        const fcIdx = nextFieldChanges.findIndex(
          (fc) => fc.field === conflict.field,
        );

        if (choice === 'current') {
          if (fcIdx >= 0) {
            nextFieldChanges[fcIdx] = {
              ...nextFieldChanges[fcIdx],
              before: conflict.currentValue,
              after: conflict.currentValue,
            };
          }
          notes.push(
            `已保留当前版本 ${formatConflictFieldLabel(conflict.field)}=${conflict.currentValue}`,
          );
        } else {
          if (fcIdx >= 0) {
            nextFieldChanges[fcIdx] = {
              ...nextFieldChanges[fcIdx],
              before: conflict.currentValue,
              after: conflict.proposalValue,
            };
          } else {
            nextFieldChanges.push({
              field: conflict.field,
              label: formatConflictFieldLabel(conflict.field),
              before: conflict.currentValue,
              after: conflict.proposalValue,
            });
          }
          notes.push(
            `已采用新提案 ${formatConflictFieldLabel(conflict.field)}=${conflict.proposalValue}`,
          );
        }

        if (conflict.field === 'dueDate') {
          nextDueDate = chosenVal;
        } else if (conflict.field === 'plannedMinutes') {
          const parsed = Number.parseInt(chosenVal, 10);
          if (!Number.isNaN(parsed)) {
            nextMinutes = parsed;
          }
        }
      }

      return {
        ...diff,
        newDueDate: nextDueDate,
        newMinutes: nextMinutes,
        fieldChanges: nextFieldChanges,
        reason: `${diff.reason}（${notes.join('；')}）`,
      };
    });

    if (updated.rawCommands && updated.rawCommands.length > 0) {
      updated.rawCommands = updated.rawCommands.map((cmd) => {
        if (cmd.entityType !== 'TASK' || !cmd.targetId) return cmd;
        const taskConflicts = conflictMapByTask.get(cmd.targetId);
        if (!taskConflicts || taskConflicts.length === 0 || !cmd.after) {
          return cmd;
        }
        const nextAfter = { ...cmd.after };
        for (const { conflict, choice } of taskConflicts) {
          const chosenVal =
            choice === 'current' ? conflict.currentValue : conflict.proposalValue;
          if (conflict.field === 'plannedMinutes') {
            const parsed = Number.parseInt(chosenVal, 10);
            if (!Number.isNaN(parsed)) nextAfter.plannedMinutes = parsed;
          } else if (conflict.field === 'dueDate') {
            nextAfter.dueDate = chosenVal === '—' ? null : chosenVal;
          } else if (conflict.field) {
            nextAfter[conflict.field] = chosenVal === '—' ? null : chosenVal;
          }
        }
        return { ...cmd, after: nextAfter };
      });
    }

    lastProposalSigRef.current = makeProposalSig(updated);
    setWorkingProposal(updated);
    setRebasePreview(null);
    setConflictReason(null);
    setConfirmResult(null);
    setRebaseNotice(
      `已基于 ${rebasePreview.currentVersion} 完成冲突合并（修订 #${updated.proposalRevision}），现在可以确认并应用变更。`,
    );
    onProposalUpdated?.(updated);
  }, [onProposalUpdated, rebaseChoices, rebasePreview, workingProposal]);

  const telemetry = confirmResult?.telemetry ?? null;
  const totalTelemetryMs = telemetry
    ? telemetry.idempotencyMs +
      telemetry.lockAndCasMs +
      telemetry.auditMs +
      telemetry.readbackMs
    : 0;

  const telemetryStages = useMemo(() => {
    const safeTotal = Math.max(totalTelemetryMs, 1);
    const raw = [
      {
        step: '01',
        label: '幂等校验',
        tech: 'Idempotency-Key + SHA-256',
        ms: telemetry?.idempotencyMs ?? null,
        tone: 'cyan' as const,
        Icon: KeyRound,
      },
      {
        step: '02',
        label: '行锁 CAS',
        tech: 'pg_xact_lock + FOR UPDATE',
        ms: telemetry?.lockAndCasMs ?? null,
        tone: 'violet' as const,
        Icon: Lock,
      },
      {
        step: '03',
        label: '审计写入',
        tech: 'goal_audits + revision++',
        ms: telemetry?.auditMs ?? null,
        tone: 'amber' as const,
        Icon: FileCheck2,
      },
      {
        step: '04',
        label: '读回确认',
        tech: 'ADR-0005 Readback',
        ms: telemetry?.readbackMs ?? null,
        tone: 'emerald' as const,
        Icon: ScanSearch,
      },
    ];

    let cursor = 0;
    return raw.map((item) => {
      const msVal = item.ms ?? 0;
      const startMs = cursor;
      cursor += msVal;
      const widthPct = telemetry ? (msVal / safeTotal) * 100 : 25;
      return {
        ...item,
        startMs,
        endMs: cursor,
        widthPct,
        pct: telemetry ? Math.round(widthPct) : 0,
      };
    });
  }, [telemetry, totalTelemetryMs]);

  // Clean, honest empty state when demoMode === false and no real proposal exists yet
  if (!workingProposal) {
    return (
      <section
        aria-label="变更确认"
        className={cn(
          'rounded-2xl border border-[var(--gb-border)] bg-[var(--gb-surface)] p-6 text-[var(--gb-text)]',
          className,
        )}
      >
        <div className="flex flex-col items-center justify-center py-12 text-center">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--gb-border-strong)] bg-[var(--gb-surface-subtle)] text-[var(--gb-text-secondary)]">
            <Layers className="h-4 w-4" />
          </span>
          <h2 className="mt-4 text-base font-semibold tracking-tight text-[var(--gb-text)]">
            暂无待确认的变更提案
          </h2>
          <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[var(--gb-text-secondary)]">
            在排期推演沙盘中锁定满意的方案，或在历史版本时光机中选择要恢复的节点后，具体变更差异将呈现于此供你逐条核验。
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigateTab?.('chronosim')}
              className="gb-btn-mist inline-flex cursor-pointer items-center gap-2 rounded-lg px-4 py-2 text-xs font-medium"
            >
              <SlidersHorizontal className="h-4 w-4" />
              前往排期推演沙盘
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab?.('timeline')}
              className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--gb-border-strong)] bg-transparent px-4 py-2 text-xs font-medium text-[var(--gb-text-secondary)] transition-colors hover:border-[var(--gb-text-muted)] hover:text-[var(--gb-text)]"
            >
              <History className="h-4 w-4" />
              查看历史版本时光机
            </button>
          </div>
        </div>
      </section>
    );
  }

  const liveVersion =
    workingProposal.currentGoalVersion ?? workingProposal.sourceVersion;
  const statusMeta = getProposalStatusLabel(workingProposal.status);
  const showDevControls = demoMode || xray;
  const showMicroscope = Boolean(confirmResult) || xray;

  return (
    <section
      aria-label="变更确认"
      className={cn(
        'flex flex-col gap-6 rounded-2xl border border-[var(--gb-border)] bg-[var(--gb-surface)] p-6 text-[var(--gb-text)]',
        className,
      )}
    >
      {/* Clean Single-Row Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--gb-border)] pb-5">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--gb-text-secondary)]" />
            <h2 className="text-base font-semibold tracking-tight text-[var(--gb-text)]">
              变更确认
            </h2>
            <span
              className={cn(
                'rounded-full border px-2.5 py-0.5 text-[11px] font-medium',
                statusMeta.toneClass,
              )}
            >
              {statusMeta.label}
            </span>
            <span className="gb-nums text-xs text-[var(--gb-text-muted)]">
              基线 {workingProposal.sourceVersion}
              {rebasePreview || liveVersion !== workingProposal.sourceVersion
                ? ` · 当前 ${rebasePreview ? rebasePreview.currentVersion : liveVersion}`
                : ''}
            </span>
            {xray && (
              <span className="gb-nums rounded border border-[var(--gb-border)] bg-[var(--gb-surface-subtle)] px-1.5 py-0.5 text-[11px] text-[var(--gb-text-muted)]">
                #{workingProposal.proposalId} · rev {workingProposal.proposalRevision}
              </span>
            )}
          </div>
          <p className="text-xs leading-relaxed text-[var(--gb-text-secondary)]">
            {workingProposal.summary}
          </p>
        </div>

        {/* Optional Demo / X-Ray Safety Drill Controls */}
        {showDevControls && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleToggleL3Simulation}
              className={cn(
                'inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors',
                isL3Simulated
                  ? 'border-[color-mix(in_oklab,var(--gb-emerald)_42%,transparent)] bg-[var(--gb-emerald-soft)] text-[var(--gb-emerald)]'
                  : 'border-[var(--gb-border-strong)] bg-transparent text-[var(--gb-text-secondary)] hover:border-[var(--gb-text-muted)] hover:text-[var(--gb-text)]',
              )}
            >
              {isL3Simulated ? (
                <>
                  <Wrench className="h-4 w-4" />
                  一键修复拦截
                </>
              ) : (
                <>
                  <ShieldAlert className="h-4 w-4" />
                  演练安全拦截
                </>
              )}
            </button>

            <button
              type="button"
              disabled={isConfirming || isLoadingRebase}
              onClick={() => void executeConfirm({ simulateConflict409: true })}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--gb-border-strong)] bg-transparent px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-[var(--gb-text-secondary)] transition-colors hover:border-[var(--gb-text-muted)] hover:text-[var(--gb-text)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {isLoadingRebase ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <GitMerge className="h-4 w-4" />
              )}
              演练版本冲突
            </button>
          </div>
        )}
      </div>

      {/* Graceful Real-API Degraded Fallback Notice */}
      {!demoMode &&
        (workingProposal._degradedFallback ||
          confirmResult?._degradedFallback ||
          rebasePreview?._degradedFallback) && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color-mix(in_oklab,var(--gb-amber)_38%,transparent)] bg-[var(--gb-amber-soft)] px-4 py-2.5 text-xs text-[var(--gb-amber)]"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                实时接口暂不可达，已优雅回退至演示数据 · 可重试
                {(confirmResult?._degradedReason ??
                  rebasePreview?._degradedReason ??
                  workingProposal._degradedReason)
                  ? `（${confirmResult?._degradedReason ?? rebasePreview?._degradedReason ?? workingProposal._degradedReason}）`
                  : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void executeConfirm()}
              disabled={hasAnyBlock || isConfirming}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[color-mix(in_oklab,var(--gb-amber)_45%,transparent)] bg-[var(--gb-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--gb-amber)] hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              重试提交
            </button>
          </div>
        )}

      {/* 21st.dev Incident Status Single-Row Expandable Guardrail Bar */}
      <div
        className={cn(
          'overflow-hidden rounded-xl border transition-colors',
          hasAnyBlock
            ? 'border-[color-mix(in_oklab,var(--gb-crimson)_45%,transparent)] bg-[var(--gb-crimson-soft)]'
            : warnChecks.length > 0
              ? 'border-[color-mix(in_oklab,var(--gb-amber)_38%,transparent)] bg-[var(--gb-surface-subtle)]'
              : 'border-[var(--gb-border)] bg-[var(--gb-surface-subtle)]',
        )}
      >
        <div className="flex min-h-[44px] flex-wrap items-center justify-between gap-3 px-4 py-2">
          <button
            type="button"
            aria-expanded={guardrailsExpanded}
            aria-controls="gb-guardrail-drawer"
            onClick={() => setGuardrailsExpanded((prev) => !prev)}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left"
          >
            <span
              aria-hidden="true"
              className={cn(
                'h-2 w-2 shrink-0 rounded-full',
                hasAnyBlock
                  ? 'bg-[var(--gb-crimson)]'
                  : warnChecks.length > 0
                    ? 'bg-[var(--gb-amber)]'
                    : 'bg-[var(--gb-emerald)]',
              )}
            />
            {hasAnyBlock ? (
              <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--gb-crimson)]" />
            ) : (
              <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--gb-text-secondary)]" />
            )}
            <span
              className={cn(
                'truncate text-xs font-medium',
                hasAnyBlock
                  ? 'text-[var(--gb-crimson)]'
                  : 'text-[var(--gb-text)]',
              )}
            >
              {hasAnyBlock
                ? `拦截：存在违规变更，无法提交（${blockedChecks.length} 项未通过）`
                : warnChecks.length > 0
                  ? `安全校验已通过（含 ${warnChecks.length} 项周负荷提示）`
                  : `全部 ${guardrailChecks.length} 项安全校验已通过`}
            </span>
          </button>

          <div className="flex shrink-0 items-center gap-2.5">
            {hasAnyBlock && (
              <button
                type="button"
                onClick={handleRepairViolation}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[color-mix(in_oklab,var(--gb-emerald)_42%,transparent)] bg-[var(--gb-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--gb-emerald)] transition-colors hover:border-[var(--gb-emerald)]"
              >
                <Wrench className="h-3.5 w-3.5" />
                一键修复违规
              </button>
            )}

            <button
              type="button"
              onClick={() => setGuardrailsExpanded((prev) => !prev)}
              className="inline-flex cursor-pointer items-center gap-1 text-xs text-[var(--gb-text-secondary)] transition-colors hover:text-[var(--gb-text)]"
            >
              <span className="gb-nums text-[11px] text-[var(--gb-text-muted)]">
                {passedChecksCount}/{guardrailChecks.length}
              </span>
              <span>{guardrailsExpanded ? '收起规则' : '展开规则'}</span>
              <ChevronDown
                className={cn(
                  'h-4 w-4 transition-transform duration-200',
                  guardrailsExpanded && 'rotate-180',
                )}
              />
            </button>
          </div>
        </div>

        {/* Flat Hairline Expandable Drawer (zero nested boxes) */}
        <AnimatePresence initial={false}>
          {guardrailsExpanded && (
            <motion.div
              id="gb-guardrail-drawer"
              key="guardrail-drawer"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden border-t border-[var(--gb-border)] bg-[var(--gb-surface)]"
            >
              <div className="px-4 py-2">
                <ul className="divide-y divide-[var(--gb-border)] border-l border-[var(--gb-border-strong)] pl-4">
                  {guardrailChecks.map((check) => {
                    const isBlocked = check.status === 'blocked';
                    const isWarn = check.status === 'warn';
                    return (
                      <li
                        key={check.id}
                        className="flex min-h-[40px] flex-wrap items-center justify-between gap-2 py-2 text-xs"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          <span
                            aria-hidden="true"
                            className={cn(
                              'h-1.5 w-1.5 shrink-0 rounded-full',
                              isBlocked
                                ? 'bg-[var(--gb-crimson)]'
                                : isWarn
                                  ? 'bg-[var(--gb-amber)]'
                                  : 'bg-[var(--gb-emerald)]',
                            )}
                          />
                          {(xray || isBlocked) && (
                            <span
                              className={cn(
                                'gb-nums shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold',
                                isBlocked
                                  ? 'bg-[var(--gb-crimson-soft)] text-[var(--gb-crimson)]'
                                  : 'bg-[var(--gb-surface-subtle)] text-[var(--gb-text-muted)]',
                              )}
                            >
                              {check.tier}
                            </span>
                          )}
                          <span
                            className={cn(
                              'shrink-0 font-medium',
                              isBlocked
                                ? 'text-[var(--gb-crimson)]'
                                : 'text-[var(--gb-text)]',
                            )}
                          >
                            {check.label}
                          </span>
                          <span className="truncate text-[var(--gb-text-secondary)]">
                            {check.message}
                          </span>
                        </div>
                        <span
                          className={cn(
                            'shrink-0 text-[11px] font-medium',
                            isBlocked
                              ? 'text-[var(--gb-crimson)]'
                              : isWarn
                                ? 'text-[var(--gb-amber)]'
                                : 'text-[var(--gb-emerald)]',
                          )}
                        >
                          {isBlocked ? '已拦截' : isWarn ? '提醒' : '通过'}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* 409 Three-Way Conflict Rebase Drawer (Flat Hairline) */}
      <AnimatePresence initial={false}>
        {(isLoadingRebase || rebasePreview) && (
          <motion.div
            key="rebase-409-drawer"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            aria-label="版本冲突合并"
            className="rounded-xl border border-[color-mix(in_oklab,var(--gb-amber)_42%,transparent)] bg-[var(--gb-surface-subtle)] p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--gb-border)] pb-4">
              <div className="flex items-start gap-2.5">
                <GitMerge className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gb-amber)]" />
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-[var(--gb-text)]">
                      检测到并发修改，请合并冲突
                    </h3>
                    {rebasePreview && (
                      <span className="gb-nums text-xs text-[var(--gb-amber)]">
                        {rebasePreview.baseVersion} → {rebasePreview.currentVersion}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--gb-text-secondary)]">
                    {conflictReason ??
                      '计划在审阅期间发生过其他更新，请逐项决定保留当前版本或采用新提案。'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setRebasePreview(null);
                  setConflictReason(null);
                }}
                aria-label="收起冲突合并面板"
                className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs text-[var(--gb-text-secondary)] transition-colors hover:text-[var(--gb-text)]"
              >
                <X className="h-4 w-4" />
                收起
              </button>
            </div>

            {isLoadingRebase && !rebasePreview ? (
              <div className="flex items-center justify-center gap-2 py-6 text-xs text-[var(--gb-text-secondary)]">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--gb-amber)]" />
                正在加载三方版本差异...
              </div>
            ) : (
              rebasePreview && (
                <div className="mt-4 space-y-4">
                  {rebasePreview.autoApplicable.length > 0 && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--gb-border)] pb-3 text-xs text-[var(--gb-text-secondary)]">
                      <span className="inline-flex items-center gap-1.5 font-medium text-[var(--gb-emerald)]">
                        <Check className="h-4 w-4" />
                        {rebasePreview.autoApplicable.length} 项可自动无冲突合并：
                      </span>
                      {rebasePreview.autoApplicable.map((item) => (
                        <span key={item.taskId}>
                          {item.taskTitle}（{item.summary}）
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[var(--gb-text)]">
                        需手动确认的冲突项（{rebasePreview.conflicts.length} 项）
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const next: Record<string, RebaseChoice> = {};
                            rebasePreview.conflicts.forEach((c, idx) => {
                              next[conflictKey(c, idx)] = 'current';
                            });
                            setRebaseChoices(next);
                          }}
                          className="cursor-pointer rounded-md border border-[var(--gb-border-strong)] px-2.5 py-1 text-[11px] text-[var(--gb-text-secondary)] transition-colors hover:text-[var(--gb-text)]"
                        >
                          全部保留当前版本
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const next: Record<string, RebaseChoice> = {};
                            rebasePreview.conflicts.forEach((c, idx) => {
                              next[conflictKey(c, idx)] = 'proposal';
                            });
                            setRebaseChoices(next);
                          }}
                          className="cursor-pointer rounded-md border border-[var(--gb-border-strong)] px-2.5 py-1 text-[11px] text-[var(--gb-text-secondary)] transition-colors hover:text-[var(--gb-text)]"
                        >
                          全部采用新提案
                        </button>
                      </div>
                    </div>

                    <div className="divide-y divide-[var(--gb-border)] rounded-xl border border-[var(--gb-border)] bg-[var(--gb-surface)]">
                      {rebasePreview.conflicts.map((conflict, idx) => {
                        const key = conflictKey(conflict, idx);
                        const chosen = rebaseChoices[key] ?? 'current';
                        const fieldLabel = formatConflictFieldLabel(conflict.field);

                        return (
                          <div key={key} className="space-y-2.5 p-3.5">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <div className="flex items-center gap-2">
                                <span className="font-medium text-[var(--gb-text)]">
                                  {conflict.taskTitle ?? conflict.taskId}
                                </span>
                                <span className="rounded bg-[var(--gb-surface-subtle)] px-1.5 py-0.5 text-[11px] text-[var(--gb-text-secondary)]">
                                  {fieldLabel}
                                </span>
                                <span className="gb-nums text-[11px] text-[var(--gb-text-muted)]">
                                  原基线：{conflict.baseValue}
                                </span>
                              </div>
                              <span className="text-[11px] text-[var(--gb-text-muted)]">
                                当前选择：
                                <strong className="font-medium text-[var(--gb-text)]">
                                  {chosen === 'current'
                                    ? '保留当前版本'
                                    : '采用新提案'}
                                </strong>
                              </span>
                            </div>

                            <div
                              role="radiogroup"
                              aria-label={`${conflict.taskTitle ?? conflict.taskId} ${fieldLabel} 冲突选择`}
                              className="grid grid-cols-1 gap-2 sm:grid-cols-2"
                            >
                              <button
                                type="button"
                                role="radio"
                                aria-checked={chosen === 'current'}
                                onClick={() =>
                                  handleSelectRebaseChoice(key, 'current')
                                }
                                className={cn(
                                  'flex cursor-pointer items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors',
                                  chosen === 'current'
                                    ? 'border-[var(--gb-cyan)] bg-[var(--gb-cyan-soft)] text-[var(--gb-text)]'
                                    : 'border-[var(--gb-border)] bg-transparent text-[var(--gb-text-secondary)] hover:border-[var(--gb-border-strong)]',
                                )}
                              >
                                <div className="space-y-0.5">
                                  <div className="text-[11px] font-medium text-[var(--gb-text-secondary)]">
                                    保留当前版本（{rebasePreview.currentVersion}）
                                  </div>
                                  <div className="gb-nums font-semibold text-[var(--gb-text)]">
                                    {conflict.currentValue}
                                  </div>
                                </div>
                                {chosen === 'current' && (
                                  <Check className="h-4 w-4 shrink-0 text-[var(--gb-cyan)]" />
                                )}
                              </button>

                              <button
                                type="button"
                                role="radio"
                                aria-checked={chosen === 'proposal'}
                                onClick={() =>
                                  handleSelectRebaseChoice(key, 'proposal')
                                }
                                className={cn(
                                  'flex cursor-pointer items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors',
                                  chosen === 'proposal'
                                    ? 'border-[var(--gb-emerald)] bg-[var(--gb-emerald-soft)] text-[var(--gb-text)]'
                                    : 'border-[var(--gb-border)] bg-transparent text-[var(--gb-text-secondary)] hover:border-[var(--gb-border-strong)]',
                                )}
                              >
                                <div className="space-y-0.5">
                                  <div className="text-[11px] font-medium text-[var(--gb-text-secondary)]">
                                    采用新提案
                                  </div>
                                  <div className="gb-nums font-semibold text-[var(--gb-text)]">
                                    {conflict.proposalValue}
                                  </div>
                                </div>
                                {chosen === 'proposal' && (
                                  <Check className="h-4 w-4 shrink-0 text-[var(--gb-emerald)]" />
                                )}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <span className="gb-nums text-xs text-[var(--gb-text-muted)]">
                      合并后将对齐至 {rebasePreview.currentVersion}（修订 #
                      {workingProposal.proposalRevision + 1}）
                    </span>
                    <button
                      type="button"
                      onClick={handleApplyRebaseMerge}
                      className="gb-btn-mist inline-flex cursor-pointer items-center gap-2 rounded-lg px-4 py-2 text-xs font-medium"
                    >
                      <GitMerge className="h-4 w-4" />
                      应用合并并更新提案
                    </button>
                  </div>
                </div>
              )
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Rebase Success Feedback */}
      {rebaseNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-xl border border-[color-mix(in_oklab,var(--gb-emerald)_38%,transparent)] bg-[var(--gb-emerald-soft)] px-4 py-2.5 text-xs text-[var(--gb-emerald)]"
        >
          <div className="flex items-center gap-2">
            <Check className="h-4 w-4 shrink-0" />
            <span>{rebaseNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setRebaseNotice(null)}
            aria-label="关闭合并提示"
            className="cursor-pointer opacity-75 hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Filter Strip + Compact Stats */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="变更类型筛选"
          className="inline-flex flex-wrap items-center gap-1"
        >
          {DIFF_TABS.map((tab) => {
            const isActive = activeTab === tab.key;
            const count = diffCounts[tab.key];
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.key)}
                className={cn(
                  'relative inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
                  isActive
                    ? 'bg-[var(--gb-surface-elevated)] text-[var(--gb-text)]'
                    : 'text-[var(--gb-text-secondary)] hover:text-[var(--gb-text)]',
                )}
              >
                <span>{tab.label}</span>
                <span className="gb-nums text-[11px] text-[var(--gb-text-muted)]">
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="gb-nums flex flex-wrap items-center gap-4 text-xs text-[var(--gb-text-secondary)]">
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-4 w-4 text-[var(--gb-text-muted)]" />
            {lockedCompletedCount} 项已完成锁定
          </span>
          <span>
            净时长变化 {netMinutesDelta > 0 ? `+${netMinutesDelta}` : netMinutesDelta}{' '}
            分钟
          </span>
        </div>
      </div>

      {/* 44px Compact Comparison Rows (Flat Hairline Divide-Y) */}
      <div className="overflow-hidden rounded-xl border border-[var(--gb-border)]">
        {filteredDiffs.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-[var(--gb-text-muted)]">
            当前筛选分类下暂无变更记录。
          </div>
        ) : (
          <ul
            aria-label="变更明细列表"
            className="divide-y divide-[var(--gb-border)] bg-[var(--gb-surface)]"
          >
            {filteredDiffs.map((diff) => {
              const opMeta = getOperationMeta(diff.operation);
              const OpIcon = opMeta.Icon;
              const isRemove = diff.operation === 'REMOVE';
              const isAdd = diff.operation === 'ADD';
              const isUpdate = diff.operation === 'UPDATE';

              const hasDueFieldChange = diff.fieldChanges.some(
                (fc) => fc.field === 'dueDate',
              );
              const hasMinFieldChange = diff.fieldChanges.some(
                (fc) => fc.field === 'plannedMinutes',
              );

              return (
                <li
                  key={`${diff.taskId}-${diff.operation}`}
                  className={cn(
                    'flex min-h-[44px] flex-col justify-center gap-1.5 px-4 py-2.5 transition-colors hover:bg-[var(--gb-surface-subtle)]',
                    isRemove && 'bg-[var(--gb-crimson-soft)]',
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                    {/* Left: Op Badge + Title + Lock Pill */}
                    <div className="flex min-w-[220px] flex-1 flex-wrap items-center gap-2.5">
                      <span
                        className={cn(
                          'inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium',
                          opMeta.badgeClass,
                        )}
                      >
                        <OpIcon className="h-4 w-4" />
                        {opMeta.label}
                      </span>

                      <span
                        className={cn(
                          'min-w-0 text-sm font-medium text-[var(--gb-text)]',
                          isRemove && 'line-through opacity-75',
                        )}
                        title={diff.title}
                      >
                        {diff.title}
                      </span>

                      {diff.lockedKeep && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--gb-border-strong)] bg-[var(--gb-surface-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--gb-text-secondary)]">
                          <Lock className="h-4 w-4" />
                          已完成锁定
                        </span>
                      )}
                    </div>

                    {/* Right: Inline Old -> New Delta Chips + Stage */}
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {isAdd && diff.newMinutes !== undefined && (
                        <span className="gb-nums rounded-md border border-[color-mix(in_oklab,var(--gb-emerald)_32%,transparent)] bg-[var(--gb-emerald-soft)] px-2 py-0.5 text-[11px] text-[var(--gb-emerald)]">
                          +{diff.newMinutes}m
                        </span>
                      )}
                      {isAdd && diff.newDueDate && (
                        <span className="gb-nums rounded-md border border-[var(--gb-border)] bg-[var(--gb-surface-subtle)] px-2 py-0.5 text-[11px] text-[var(--gb-text-secondary)]">
                          截止 {formatDeltaDate(diff.newDueDate)}
                        </span>
                      )}

                      {diff.fieldChanges.map((fc, fcIdx) => (
                        <span
                          key={`${diff.taskId}-${fc.field}-${fcIdx}`}
                          className="gb-nums inline-flex items-center gap-1.5 rounded-md border border-[var(--gb-border)] bg-[var(--gb-surface-subtle)] px-2 py-0.5 text-[11px]"
                        >
                          <span className="text-[var(--gb-text-muted)]">
                            {fc.label}
                          </span>
                          <span className="text-[var(--gb-text-muted)] line-through">
                            {formatFieldValue(fc.before)}
                          </span>
                          <ArrowRight className="h-3 w-3 text-[var(--gb-text-muted)]" />
                          <span className="font-medium text-[var(--gb-text)]">
                            {formatFieldValue(fc.after)}
                          </span>
                        </span>
                      ))}

                      {isUpdate &&
                        !hasDueFieldChange &&
                        diff.oldDueDate &&
                        diff.newDueDate &&
                        diff.oldDueDate !== diff.newDueDate && (
                          <span className="gb-nums inline-flex items-center gap-1.5 rounded-md border border-[var(--gb-border)] bg-[var(--gb-surface-subtle)] px-2 py-0.5 text-[11px]">
                            <span className="text-[var(--gb-text-muted)] line-through">
                              {formatDeltaDate(diff.oldDueDate)}
                            </span>
                            <ArrowRight className="h-3 w-3 text-[var(--gb-text-muted)]" />
                            <span className="font-medium text-[var(--gb-text)]">
                              {formatDeltaDate(diff.newDueDate)}
                            </span>
                          </span>
                        )}

                      {isUpdate &&
                        !hasMinFieldChange &&
                        diff.oldMinutes !== undefined &&
                        diff.newMinutes !== undefined &&
                        diff.oldMinutes !== diff.newMinutes && (
                          <span className="gb-nums inline-flex items-center gap-1.5 rounded-md border border-[var(--gb-border)] bg-[var(--gb-surface-subtle)] px-2 py-0.5 text-[11px]">
                            <span className="text-[var(--gb-text-muted)] line-through">
                              {diff.oldMinutes}m
                            </span>
                            <ArrowRight className="h-3 w-3 text-[var(--gb-text-muted)]" />
                            <span className="font-medium text-[var(--gb-text)]">
                              {diff.newMinutes}m
                            </span>
                          </span>
                        )}

                      <span className="text-[11px] text-[var(--gb-text-muted)]">
                        {diff.stageTitle}
                      </span>
                    </div>
                  </div>

                  {/* Subtle Reason / Technical ID only when X-Ray open or non-KEEP */}
                  {(xray || (!diff.lockedKeep && diff.operation !== 'KEEP' && diff.reason)) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pl-1 text-[11px] text-[var(--gb-text-muted)]">
                      <span>{diff.reason}</span>
                      {xray && (
                        <span className="gb-nums shrink-0">{diff.taskId}</span>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Confirm Error Banner */}
      {confirmError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-xl border border-[color-mix(in_oklab,var(--gb-crimson)_45%,transparent)] bg-[var(--gb-crimson-soft)] px-4 py-2.5 text-xs text-[var(--gb-crimson)]"
        >
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>{confirmError}</span>
          </div>
          <button
            type="button"
            onClick={() => setConfirmError(null)}
            aria-label="关闭错误提示"
            className="cursor-pointer opacity-75 hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Primary Confirm Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--gb-border)] pt-5">
        <p className="text-xs text-[var(--gb-text-secondary)]">
          {hasAnyBlock
            ? '存在未通过的安全规则，请先修复违规变更后再确认提交。'
            : rebasePreview
              ? '请先在上方完成并发冲突合并，再确认应用变更。'
              : `确认后将一次性更新计划并留存历史版本（创建于 ${dayjs(workingProposal.createdAt).format('MM-DD HH:mm')}）。`}
        </p>

        <button
          type="button"
          disabled={hasAnyBlock || isConfirming || Boolean(rebasePreview)}
          onClick={() => void executeConfirm()}
          className={cn(
            'inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-medium transition-opacity',
            hasAnyBlock || Boolean(rebasePreview)
              ? 'cursor-not-allowed border border-[var(--gb-border-strong)] bg-[var(--gb-surface-subtle)] text-[var(--gb-text-muted)]'
              : 'gb-btn-mist cursor-pointer',
          )}
        >
          {isConfirming ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              正在应用变更...
            </>
          ) : hasAnyBlock ? (
            <>
              <Lock className="h-4 w-4" />
              确认并应用变更
            </>
          ) : (
            <>
              <Check className="h-4 w-4" />
              确认并应用变更
            </>
          )}
        </button>
      </div>

      {/* 4-Stage Transaction Lock Microscope (Revealed on Confirm OR X-Ray Open) */}
      <AnimatePresence initial={false}>
        {showMicroscope && (
          <motion.div
            key={
              confirmResult
                ? `${confirmResult.confirmationId}-${String(confirmResult.replayed)}`
                : 'xray-standby-telemetry'
            }
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            aria-label="4 阶段事务落锁显微镜"
            className={cn(
              'p-5',
              xray
                ? 'gb-xray-panel'
                : 'rounded-xl border border-[var(--gb-border)] bg-[var(--gb-surface-subtle)]',
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--gb-border)] pb-3.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <Activity className="h-4 w-4 shrink-0 text-[var(--gb-text-secondary)]" />
                <h3 className="text-sm font-semibold text-[var(--gb-text)]">
                  事务落锁遥测
                </h3>
                {telemetry ? (
                  <span className="gb-nums inline-flex items-center gap-1 rounded-md border border-[var(--gb-border-strong)] bg-[var(--gb-surface)] px-2 py-0.5 text-xs font-medium text-[var(--gb-text)]">
                    {telemetry.versionBefore}
                    <ArrowRight className="h-3 w-3 text-[var(--gb-text-muted)]" />
                    {telemetry.versionAfter}
                  </span>
                ) : (
                  <span className="gb-nums rounded-md border border-[var(--gb-border)] bg-[var(--gb-surface)] px-2 py-0.5 text-[11px] text-[var(--gb-text-muted)]">
                    待提交 · 基线 {workingProposal.sourceVersion}
                  </span>
                )}

                {confirmResult && telemetry && (
                  <span
                    className={cn(
                      'gb-nums rounded-full border px-2.5 py-0.5 text-[11px] font-medium',
                      confirmResult.replayed || telemetry.replayed
                        ? 'border-[color-mix(in_oklab,var(--gb-cyan)_45%,transparent)] bg-[var(--gb-cyan-soft)] text-[var(--gb-cyan)]'
                        : 'border-[color-mix(in_oklab,var(--gb-emerald)_40%,transparent)] bg-[var(--gb-emerald-soft)] text-[var(--gb-emerald)]',
                    )}
                  >
                    {confirmResult.replayed || telemetry.replayed
                      ? '幂等重放命中 (replayed: true)'
                      : '首次原子写入 (replayed: false)'}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {telemetry && (
                  <span className="gb-nums text-xs font-semibold text-[var(--gb-text)]">
                    总耗时 {totalTelemetryMs} ms
                  </span>
                )}
                {confirmResult && xray && (
                  <button
                    type="button"
                    disabled={isReplaying}
                    onClick={() => void handleReplayConfirm()}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--gb-border-strong)] bg-[var(--gb-surface)] px-2.5 py-1 text-xs font-medium text-[var(--gb-text)] transition-colors hover:border-[var(--gb-cyan)] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {isReplaying ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <RotateCcw className="h-4 w-4" />
                    )}
                    重放幂等校验
                  </button>
                )}
              </div>
            </div>

            {/* Segmented Millisecond Bar */}
            <div className="mt-4">
              <div
                aria-label="4 阶段事务耗时占比条"
                className="gb-telemetry-track h-3"
              >
                {telemetryStages.map((stage) => (
                  <motion.div
                    key={stage.step}
                    data-tone={stage.tone}
                    initial={{ width: 0 }}
                    animate={{
                      width: telemetry
                        ? `${Math.max(stage.widthPct, stage.ms && stage.ms > 0 ? 7 : 3)}%`
                        : '25%',
                    }}
                    transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
                    title={
                      telemetry
                        ? `${stage.label}: ${stage.ms ?? 0} ms`
                        : `${stage.label}: 等待确认提交`
                    }
                    style={{
                      opacity: !telemetry ? 0.32 : stage.ms === 0 ? 0.2 : 1,
                    }}
                    className="gb-telemetry-segment"
                  />
                ))}
              </div>

              {/* 4 Flat Hairline Columns */}
              <div className="mt-4 grid grid-cols-2 divide-y divide-[var(--gb-border)] rounded-lg border border-[var(--gb-border)] bg-[var(--gb-surface)] lg:grid-cols-4 lg:divide-x lg:divide-y-0">
                {telemetryStages.map((stage) => {
                  const StageIcon = stage.Icon;
                  return (
                    <div key={stage.step} className="space-y-1 p-3">
                      <div className="flex items-center justify-between gap-1 text-xs">
                        <span className="inline-flex items-center gap-1.5 font-medium text-[var(--gb-text)]">
                          <StageIcon className="h-4 w-4 shrink-0 text-[var(--gb-text-secondary)]" />
                          {stage.label}
                        </span>
                        <span className="gb-nums text-[11px] text-[var(--gb-text-muted)]">
                          {telemetry
                            ? stage.ms === 0
                              ? 'SKIP'
                              : `${stage.pct}%`
                            : `#${stage.step}`}
                        </span>
                      </div>
                      <div className="gb-nums text-base font-semibold text-[var(--gb-text)]">
                        {telemetry ? `${stage.ms ?? 0} ms` : '— ms'}
                      </div>
                      {xray && (
                        <div className="gb-nums truncate text-[10px] text-[var(--gb-text-muted)]">
                          {stage.tech}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Technical Proof Row in X-Ray Mode */}
            {xray && confirmResult && (
              <div className="gb-nums mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-[var(--gb-border)] pt-3.5 text-[11px] text-[var(--gb-text-secondary)]">
                <span className="inline-flex items-center gap-1.5">
                  <KeyRound className="h-4 w-4 text-[var(--gb-text-muted)]" />
                  Idempotency-Key:
                  <strong className="font-medium text-[var(--gb-text)]">
                    {confirmResult.idempotencyKey}
                  </strong>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Fingerprint className="h-4 w-4 text-[var(--gb-text-muted)]" />
                  Fingerprint:
                  <strong className="font-medium text-[var(--gb-text)]">
                    {confirmResult.fingerprint}
                  </strong>
                </span>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
