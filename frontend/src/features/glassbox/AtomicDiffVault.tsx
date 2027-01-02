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
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Cpu,
  Equal,
  FileCheck2,
  Fingerprint,
  GitCompare,
  KeyRound,
  Loader2,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  ScanSearch,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  Sparkles,
  Trash2,
  Wrench,
  X,
  XCircle,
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
  GlassboxProposalDto,
  GuardrailCheckItem,
  ProposalDiffItem,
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
  onConfirmed?: (result: ConfirmProposalResponse) => void;
  onProposalUpdated?: (updated: GlassboxProposalDto) => void;
  className?: string;
}

type DiffFilterTab = 'ALL' | 'ADD' | 'UPDATE' | 'REMOVE' | 'KEEP';
type RebaseChoice = 'current' | 'proposal';

const FALLBACK_GUARDRAILS: GuardrailCheckItem[] = [
  {
    id: 'schema_contract',
    label: 'Schema 契约',
    tier: 'L0',
    status: 'pass',
    message: '所有提案指令与字段类型严格满足 Pydantic Schema 校验。',
  },
  {
    id: 'no_delete_guard',
    label: '禁删保护',
    tier: 'L3',
    status: 'pass',
    message: '未检测到任何 DELETE / REMOVE 破坏性指令，符合先审后写铁律。',
  },
  {
    id: 'completed_lock',
    label: '已完成强锁',
    tier: 'L3',
    status: 'pass',
    message: '全部 COMPLETED 任务均已锁定为 KEEP，不可被 AI 改写。',
  },
  {
    id: 'dag_acyclic_depth',
    label: 'DAG 无环/深度≤2',
    tier: 'L2',
    status: 'pass',
    message: '任务依赖图无环且父子层级深度严格 ≤ 2。',
  },
  {
    id: 'q1_weekly_capacity',
    label: 'Q1 周容量红线',
    tier: 'L1',
    status: 'pass',
    message: '每周计划工时均在可用容量预算红线之内。',
  },
  {
    id: 'prompt_injection_guard',
    label: '注入防护',
    tier: 'L2',
    status: 'pass',
    message: '指令文本与理由字段已通过 Prompt 注入安全审计。',
  },
];

const DIFF_TABS: Array<{ key: DiffFilterTab; label: string }> = [
  { key: 'ALL', label: '全部' },
  { key: 'ADD', label: 'ADD' },
  { key: 'UPDATE', label: 'UPDATE' },
  { key: 'REMOVE', label: 'REMOVE' },
  { key: 'KEEP', label: 'KEEP' },
];

const TASK_STATUS_META: Record<
  ProposalDiffItem['status'],
  { label: string; toneClass: string }
> = {
  COMPLETED: {
    label: '已完成',
    toneClass:
      'border-[color-mix(in_srgb,var(--gb-emerald)_38%,transparent)] bg-[var(--gb-emerald-soft)] text-[var(--gb-emerald)]',
  },
  IN_PROGRESS: {
    label: '进行中',
    toneClass:
      'border-[color-mix(in_srgb,var(--gb-cyan)_38%,transparent)] bg-[var(--gb-cyan-soft)] text-[var(--gb-cyan)]',
  },
  TODO: {
    label: '待办',
    toneClass:
      'border-[var(--gb-border-strong)] bg-[var(--gb-surface-subtle)] text-[var(--gb-text-secondary)]',
  },
  BLOCKED: {
    label: '阻塞',
    toneClass:
      'border-[color-mix(in_srgb,var(--gb-crimson)_42%,transparent)] bg-[var(--gb-crimson-soft)] text-[var(--gb-crimson)]',
  },
};

function generateIdempotencyKey(): string {
  return generateUuidV4();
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

    if (codeUpper.includes('OPERATION_NOT_SUPPORTED') || msgLower.includes('delete')) {
      targetId = 'no_delete_guard';
    } else if (codeUpper.includes('COMPLETED_TASK_MUST_KEEP') || msgLower.includes('completed')) {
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
      particleCount: 44,
      spread: 58,
      origin: { y: 0.72 },
      colors: ['#22d3ee', '#34d399', '#a78bfa', '#fbbf24'],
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
      reason:
        '[L3 演练注入] 试图解锁并篡改已完成任务状态，触发 COMPLETED_TASK_MUST_KEEP 硬拦截。',
      fieldChanges: [
        ...target.fieldChanges,
        {
          field: 'status',
          label: '任务状态（违规篡改）',
          before: 'COMPLETED',
          after: 'TODO',
        },
      ],
    };
  }

  const hasRemove = next.diffs.some((item) => item.operation === 'REMOVE');
  if (!hasRemove) {
    next.diffs.unshift({
      taskId: 'sim_l3_delete_probe',
      stageId: next.diffs[0]?.stageId ?? 'stage_1',
      stageTitle: next.diffs[0]?.stageTitle ?? '阶段一 · 核心语法与工程基座',
      title: '基础语法与环境搭建（模拟非法删除指令）',
      status: 'TODO',
      operation: 'REMOVE',
      lockedKeep: false,
      reason:
        '[L3 演练注入] 尝试发起 DELETE 指令移除历史任务，触发 OPERATION_NOT_SUPPORTED 禁删硬拦截。',
      fieldChanges: [
        {
          field: 'operation',
          label: '操作类型',
          before: 'KEEP',
          after: 'DELETE',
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
          message: `COMPLETED_TASK_MUST_KEEP：拦截到试图改写已完成任务「${tamperedTitle}」，L3 不可变强锁已阻断写入。`,
        };
      }
      if (isDeleteRule) {
        flaggedAnyL3 = true;
        return {
          ...check,
          tier: 'L3',
          status: 'blocked',
          message:
            'OPERATION_NOT_SUPPORTED：检测到非法 REMOVE/DELETE 破坏性指令，L3 禁删门禁已硬拦截。',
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
            message:
              'L3 硬拦截：检测到越权删除或修改已完成任务，已阻断 Confirm Apply。',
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
              ? '已自动修复：恢复 COMPLETED 任务不可变强锁（KEEP）。'
              : '已自动修复：移除非法删除指令，恢复为 KEEP。',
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
          message: `${check.label} 已自动修复并通过确定性校验。`,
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

export function AtomicDiffVault({
  proposal,
  goalId = 'goal_python_8w',
  demoMode = true,
  onConfirmed,
  onProposalUpdated,
  className,
}: AtomicDiffVaultProps) {
  const fallbackDemoProposal = useMemo(
    () => getDefaultDemoProposal(goalId),
    [goalId],
  );
  const incomingProposal = proposal ?? fallbackDemoProposal;

  const [workingProposal, setWorkingProposal] = useState<GlassboxProposalDto>(
    () => cloneProposal(incomingProposal),
  );
  const [preSimulationSnapshot, setPreSimulationSnapshot] =
    useState<GlassboxProposalDto | null>(null);
  const [isL3Simulated, setIsL3Simulated] = useState(false);

  const [activeTab, setActiveTab] = useState<DiffFilterTab>('ALL');
  const [selectedGuardrailId, setSelectedGuardrailId] = useState<string | null>(
    null,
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

  const lastProposalSigRef = useRef<string>(
    `${incomingProposal.proposalId}:${incomingProposal.proposalRevision}:${incomingProposal.sourceVersion}`,
  );

  // Sync whenever parent hands in a different proposal / revision / base version
  useEffect(() => {
    const nextSig = `${incomingProposal.proposalId}:${incomingProposal.proposalRevision}:${incomingProposal.sourceVersion}`;
    if (nextSig !== lastProposalSigRef.current) {
      lastProposalSigRef.current = nextSig;
      setWorkingProposal(cloneProposal(incomingProposal));
      setPreSimulationSnapshot(null);
      setIsL3Simulated(false);
      setConfirmResult(null);
      setConfirmError(null);
      setRebasePreview(null);
      setRebaseChoices({});
      setConflictReason(null);
      setRebaseNotice(null);
      setActiveTab('ALL');
    }
  }, [incomingProposal]);

  const guardrailChecks = useMemo(
    () =>
      workingProposal.guardrails.checks.length > 0
        ? workingProposal.guardrails.checks
        : FALLBACK_GUARDRAILS,
    [workingProposal.guardrails.checks],
  );

  const blockedChecks = useMemo(
    () => guardrailChecks.filter((c) => c.status === 'blocked'),
    [guardrailChecks],
  );
  const warnChecks = useMemo(
    () => guardrailChecks.filter((c) => c.status === 'warn'),
    [guardrailChecks],
  );
  const hasL3Block = useMemo(
    () => blockedChecks.some((c) => c.tier === 'L3'),
    [blockedChecks],
  );
  const hasAnyBlock =
    blockedChecks.length > 0 ||
    workingProposal.guardrails.overall === 'blocked';

  const diffCounts = useMemo(() => {
    const counts: Record<DiffFilterTab, number> = {
      ALL: workingProposal.diffs.length,
      ADD: 0,
      UPDATE: 0,
      REMOVE: 0,
      KEEP: 0,
    };
    for (const item of workingProposal.diffs) {
      counts[item.operation] += 1;
    }
    return counts;
  }, [workingProposal.diffs]);

  const filteredDiffs = useMemo(() => {
    if (activeTab === 'ALL') return workingProposal.diffs;
    return workingProposal.diffs.filter((d) => d.operation === activeTab);
  }, [activeTab, workingProposal.diffs]);

  const lockedCompletedCount = useMemo(
    () =>
      workingProposal.diffs.filter(
        (d) => d.lockedKeep || (d.status === 'COMPLETED' && d.operation === 'KEEP'),
      ).length,
    [workingProposal.diffs],
  );

  const netMinutesDelta = useMemo(() => {
    let delta = 0;
    for (const item of workingProposal.diffs) {
      if (item.operation === 'ADD') {
        delta += item.newMinutes ?? 0;
      } else if (item.operation === 'UPDATE') {
        if (
          typeof item.newMinutes === 'number' &&
          typeof item.oldMinutes === 'number'
        ) {
          delta += item.newMinutes - item.oldMinutes;
        }
      } else if (item.operation === 'REMOVE') {
        delta -= item.oldMinutes ?? 0;
      }
    }
    return delta;
  }, [workingProposal.diffs]);

  const selectedGuardrail = useMemo(
    () => guardrailChecks.find((c) => c.id === selectedGuardrailId) ?? null,
    [guardrailChecks, selectedGuardrailId],
  );

  const liveVersion =
    workingProposal.currentGoalVersion ?? workingProposal.sourceVersion;
  const isVersionStale =
    Boolean(rebasePreview) ||
    Boolean(workingProposal.isStale) ||
    (workingProposal.status !== 'APPLIED' &&
      liveVersion !== workingProposal.sourceVersion);

  const handleToggleL3Simulation = useCallback(() => {
    setConfirmError(null);
    if (!isL3Simulated) {
      setPreSimulationSnapshot(cloneProposal(workingProposal));
      const violated = injectL3Violation(workingProposal);
      setWorkingProposal(violated);
      setIsL3Simulated(true);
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
            ? `获取三方冲突预览失败：${err.message}`
            : '获取三方冲突预览失败，请稍后重试。',
        );
      } finally {
        setIsLoadingRebase(false);
      }
    },
    [demoMode, workingProposal.proposalId],
  );

  const executeConfirm = useCallback(
    async (opts?: { simulateConflict409?: boolean }) => {
      if (hasAnyBlock && !opts?.simulateConflict409) return;
      setConfirmError(null);
      setRebaseNotice(null);
      setIsConfirming(true);
      const idempotencyKey = generateIdempotencyKey();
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
          setWorkingProposal((prev) => ({
            ...prev,
            status: 'APPLIED',
            isStale: false,
            currentGoalVersion: res.currentVersion,
          }));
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
              : '检测到目标版本已并发推进（409 SOURCE_VERSION_CONFLICT）';
          await openRebaseDrawer(message);
        } else if (err instanceof GlassboxValidationError) {
          const isNoChange =
            err.code === 'NO_EFFECTIVE_CHANGE' ||
            err.violations.some((v) => v.code === 'NO_EFFECTIVE_CHANGE');
          if (isNoChange) {
            setConfirmError(
              '该提案相对当前正式计划无实质变更（422 NO_EFFECTIVE_CHANGE），无需重复写入。',
            );
          } else {
            const nextChecks = applyViolationsToGuardrails(
              workingProposal.guardrails.checks,
              err.violations,
              err.message,
            );
            setWorkingProposal((prev) => ({
              ...prev,
              guardrails: {
                overall: 'blocked',
                checks: nextChecks,
              },
            }));
            setConfirmError(
              err.violations[0]?.message
                ? `服务端确定性门禁拦截（422 ${err.code}）：${err.violations[0].message}`
                : `服务端确定性门禁拦截（422 ${err.code}）：${err.message}`,
            );
          }
        } else {
          setConfirmError(
            err instanceof Error
              ? err.message
              : '原子确认提交失败，请检查网络连接。',
          );
        }
      } finally {
        setIsConfirming(false);
      }
    },
    [
      demoMode,
      hasAnyBlock,
      onConfirmed,
      openRebaseDrawer,
      workingProposal.guardrails.checks,
      workingProposal.proposalId,
      workingProposal.proposalRevision,
      workingProposal.rawCommands,
      workingProposal.rawSummary,
      workingProposal.sourceVersion,
      workingProposal.summary,
    ],
  );

  const handleReplayConfirm = useCallback(async () => {
    if (!confirmResult) return;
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
        err instanceof Error ? err.message : '幂等重放演练请求失败。',
      );
    } finally {
      setIsReplaying(false);
    }
  }, [
    confirmResult,
    demoMode,
    workingProposal.proposalId,
    workingProposal.proposalRevision,
    workingProposal.rawCommands,
    workingProposal.rawSummary,
    workingProposal.summary,
  ]);

  const handleSelectRebaseChoice = useCallback(
    (key: string, choice: RebaseChoice) => {
      setRebaseChoices((prev) => ({ ...prev, [key]: choice }));
    },
    [],
  );

  const handleApplyRebaseMerge = useCallback(() => {
    if (!rebasePreview) return;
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
            `Rebase ${rebasePreview.currentVersion} 保留当前 ${conflict.field}=${conflict.currentValue}`,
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
              label: conflict.field,
              before: conflict.currentValue,
              after: conflict.proposalValue,
            });
          }
          notes.push(
            `Rebase ${rebasePreview.currentVersion} 采纳提案 ${conflict.field}=${conflict.proposalValue}`,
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
        reason: `${diff.reason} · [${notes.join('；')}]`,
      };
    });

    // Keep rawCommands in sync with resolved conflict choices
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

    lastProposalSigRef.current = `${updated.proposalId}:${updated.proposalRevision}:${updated.sourceVersion}`;
    setWorkingProposal(updated);
    setRebasePreview(null);
    setConflictReason(null);
    setConfirmResult(null);
    setRebaseNotice(
      `已基于 ${rebasePreview.currentVersion} 完成三方合并（Rev #${updated.proposalRevision}），现在可安全执行原子确认写入。`,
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
    if (!telemetry) return [];
    const safeTotal = Math.max(totalTelemetryMs, 1);
    const raw = [
      {
        step: '01',
        label: '幂等校验',
        tech: 'Idempotency-Key + SHA256',
        ms: telemetry.idempotencyMs,
        tone: 'cyan' as const,
        colorVar: 'var(--gb-cyan)',
        softVar: 'var(--gb-cyan-soft)',
        Icon: KeyRound,
      },
      {
        step: '02',
        label: '行锁 CAS',
        tech: 'pg_xact_lock + FOR UPDATE',
        ms: telemetry.lockAndCasMs,
        tone: 'violet' as const,
        colorVar: 'var(--gb-violet)',
        softVar: 'var(--gb-violet-soft)',
        Icon: Lock,
      },
      {
        step: '03',
        label: '审计写入',
        tech: 'goal_audits + rev++',
        ms: telemetry.auditMs,
        tone: 'amber' as const,
        colorVar: 'var(--gb-amber)',
        softVar: 'var(--gb-amber-soft)',
        Icon: FileCheck2,
      },
      {
        step: '04',
        label: '读回确认',
        tech: 'ADR-0005 Readback',
        ms: telemetry.readbackMs,
        tone: 'emerald' as const,
        colorVar: 'var(--gb-emerald)',
        softVar: 'var(--gb-emerald-soft)',
        Icon: ScanSearch,
      },
    ];

    let cursor = 0;
    return raw.map((item) => {
      const startMs = cursor;
      cursor += item.ms;
      const startPct = (startMs / safeTotal) * 100;
      const widthPct = (item.ms / safeTotal) * 100;
      return {
        ...item,
        startMs,
        endMs: cursor,
        startPct,
        widthPct,
        pct: Math.round(widthPct),
      };
    });
  }, [telemetry, totalTelemetryMs]);

  return (
    <section
      aria-label="原子 Diff 审查库"
      className={cn(
        'gb-card gb-card-sheen flex flex-col gap-4 p-4 text-[var(--gb-text)] sm:p-5',
        className,
      )}
    >
      {/* Top Studio Header Bar */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--gb-border)] pb-4">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[color-mix(in_srgb,var(--gb-cyan)_36%,transparent)] bg-[var(--gb-cyan-soft)] text-[var(--gb-cyan)]">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <h2 className="text-base font-semibold tracking-tight text-[var(--gb-text)]">
              原子 Diff 审查库
            </h2>
            <span className="gb-nums rounded-md border border-[var(--gb-border-strong)] bg-[var(--gb-surface-subtle)] px-2 py-0.5 text-[11px] text-[var(--gb-text-secondary)]">
              #{workingProposal.proposalId}
            </span>
            <span className="gb-nums rounded-md border border-[color-mix(in_srgb,var(--gb-violet)_38%,transparent)] bg-[var(--gb-violet-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--gb-violet)]">
              Rev #{workingProposal.proposalRevision}
            </span>
            <span
              className={cn(
                'gb-nums inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium',
                isVersionStale
                  ? 'border-[color-mix(in_srgb,var(--gb-amber)_45%,transparent)] bg-[var(--gb-amber-soft)] text-[var(--gb-amber)]'
                  : 'border-[color-mix(in_srgb,var(--gb-emerald)_38%,transparent)] bg-[var(--gb-emerald-soft)] text-[var(--gb-emerald)]',
              )}
            >
              Base: {workingProposal.sourceVersion}
              <span className="opacity-50">|</span>
              Live: {rebasePreview ? rebasePreview.currentVersion : liveVersion}
            </span>
            <span
              className={cn(
                'rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                workingProposal.status === 'APPLIED'
                  ? 'bg-[var(--gb-emerald-soft)] text-[var(--gb-emerald)]'
                  : workingProposal.status === 'REJECTED'
                    ? 'bg-[var(--gb-crimson-soft)] text-[var(--gb-crimson)]'
                    : 'bg-[var(--gb-cyan-soft)] text-[var(--gb-cyan)]',
              )}
            >
              {workingProposal.status === 'APPLIED'
                ? '已原子写入'
                : workingProposal.status === 'REJECTED'
                  ? '已拒绝'
                  : '待审阅'}
            </span>
          </div>
          <p className="text-xs leading-relaxed text-[var(--gb-text-secondary)]">
            {workingProposal.summary}
          </p>
        </div>

        {/* Live Defense Demo Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleToggleL3Simulation}
            className={cn(
              'gb-shimmer-btn inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap',
              isL3Simulated
                ? 'border-[color-mix(in_srgb,var(--gb-emerald)_52%,transparent)] bg-[var(--gb-emerald-soft)] text-[var(--gb-emerald)] hover:border-[var(--gb-emerald)]'
                : 'border-[color-mix(in_srgb,var(--gb-crimson)_44%,transparent)] bg-[var(--gb-crimson-soft)] text-[var(--gb-crimson)] hover:border-[var(--gb-crimson)]',
            )}
          >
            {isL3Simulated ? (
              <>
                <Wrench className="h-3.5 w-3.5" />
                一键修复违规
              </>
            ) : (
              <span>🧪 模拟 L3 违规拦截</span>
            )}
          </button>

          <button
            type="button"
            disabled={isConfirming || isLoadingRebase}
            onClick={() => void executeConfirm({ simulateConflict409: true })}
            className="gb-shimmer-btn inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[color-mix(in_srgb,var(--gb-amber)_45%,transparent)] bg-[var(--gb-amber-soft)] px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-[var(--gb-amber)] hover:border-[var(--gb-amber)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isLoadingRebase ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : null}
            ⚡ 演练 409 版本冲突
          </button>
        </div>
      </div>

      {/* Graceful Real-API Degraded Fallback Banner */}
      {!demoMode &&
        (workingProposal._degradedFallback ||
          confirmResult?._degradedFallback ||
          rebasePreview?._degradedFallback) && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color-mix(in_srgb,var(--gb-amber)_45%,transparent)] bg-[var(--gb-amber-soft)] px-3.5 py-2 text-xs text-[var(--gb-amber)]"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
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
              className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[color-mix(in_srgb,var(--gb-amber)_50%,transparent)] bg-[var(--gb-surface)] px-2 py-0.5 text-[11px] font-semibold text-[var(--gb-amber)] hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCcw className="h-3 w-3" />
              重试提交
            </button>
          </div>
        )}

      {/* 6-Dimension Deterministic Guardrail Traffic Lights */}
      <div className="rounded-xl border border-[var(--gb-border)] bg-[var(--gb-surface-subtle)] p-3.5">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <span className="gb-eyebrow">
            6-Layer Deterministic Guardrail Shield · 确定性门禁灯牌
          </span>
          <span
            className={cn(
              'gb-nums inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold',
              hasAnyBlock
                ? 'border-[color-mix(in_srgb,var(--gb-crimson)_52%,transparent)] bg-[var(--gb-crimson-soft)] text-[var(--gb-crimson)]'
                : warnChecks.length > 0
                  ? 'border-[color-mix(in_srgb,var(--gb-amber)_48%,transparent)] bg-[var(--gb-amber-soft)] text-[var(--gb-amber)]'
                  : 'border-[color-mix(in_srgb,var(--gb-emerald)_42%,transparent)] bg-[var(--gb-emerald-soft)] text-[var(--gb-emerald)]',
            )}
          >
            {hasAnyBlock ? (
              <>
                <ShieldX className="h-3.5 w-3.5" />
                {blockedChecks.length} 项门禁拦截
              </>
            ) : warnChecks.length > 0 ? (
              <>
                <AlertTriangle className="h-3.5 w-3.5" />
                {warnChecks.length} 项提示告警
              </>
            ) : (
              <>
                <CheckCircle2 className="h-3.5 w-3.5" />
                {guardrailChecks.length}/{guardrailChecks.length} 门禁全绿
              </>
            )}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
          {guardrailChecks.map((check) => {
            const isBlocked = check.status === 'blocked';
            const isWarn = check.status === 'warn';
            const isSelected = selectedGuardrailId === check.id;

            return (
              <button
                key={check.id}
                type="button"
                onClick={() =>
                  setSelectedGuardrailId((prev) =>
                    prev === check.id ? null : check.id,
                  )
                }
                title={check.message}
                aria-pressed={isSelected}
                style={{
                  boxShadow: isBlocked
                    ? 'var(--gb-shadow-glow-crimson)'
                    : isSelected
                      ? 'var(--gb-shadow-glow-cyan)'
                      : undefined,
                }}
                className={cn(
                  'group flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-lg border p-2.5 text-left transition-all',
                  isBlocked
                    ? 'border-[color-mix(in_srgb,var(--gb-crimson)_60%,transparent)] bg-[var(--gb-crimson-soft)]'
                    : isWarn
                      ? 'border-[color-mix(in_srgb,var(--gb-amber)_50%,transparent)] bg-[var(--gb-amber-soft)]'
                      : 'border-[var(--gb-border)] bg-[var(--gb-surface)] hover:border-[var(--gb-border-strong)]',
                )}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span
                    className={cn(
                      'gb-nums inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-[10px] font-bold',
                      check.tier === 'L3'
                        ? 'bg-[var(--gb-crimson-soft)] text-[var(--gb-crimson)]'
                        : check.tier === 'L2'
                          ? 'bg-[var(--gb-violet-soft)] text-[var(--gb-violet)]'
                          : check.tier === 'L1'
                            ? 'bg-[var(--gb-amber-soft)] text-[var(--gb-amber)]'
                            : 'bg-[var(--gb-cyan-soft)] text-[var(--gb-cyan)]',
                    )}
                  >
                    {check.tier}
                  </span>

                  {/* Crisp 6px-8px Traffic Light Indicator */}
                  <span className="inline-flex shrink-0 items-center gap-1 text-[10px] font-medium">
                    <span
                      className={cn(
                        'h-2 w-2 rounded-full',
                        isBlocked
                          ? 'animate-pulse bg-[var(--gb-crimson)] shadow-[0_0_8px_var(--gb-crimson)]'
                          : isWarn
                            ? 'bg-[var(--gb-amber)] shadow-[0_0_8px_var(--gb-amber)]'
                            : 'bg-[var(--gb-emerald)] shadow-[0_0_6px_var(--gb-emerald)]',
                      )}
                    />
                  </span>
                </div>

                <div className="truncate text-xs font-semibold leading-snug text-[var(--gb-text)]">
                  {check.label}
                </div>
                <div className="line-clamp-1 text-[11px] text-[var(--gb-text-muted)]">
                  {check.message}
                </div>
              </button>
            );
          })}
        </div>

        {/* Selected Guardrail Detail Strip */}
        <AnimatePresence initial={false}>
          {selectedGuardrail && (
            <motion.div
              key={selectedGuardrail.id}
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
            >
              <div className="mt-2.5 flex items-start justify-between gap-3 rounded-lg border border-[var(--gb-border-strong)] bg-[var(--gb-surface)] px-3 py-2 text-xs">
                <div className="flex items-start gap-2">
                  <span className="gb-nums mt-0.5 text-[11px] font-bold text-[var(--gb-cyan)]">
                    [{selectedGuardrail.tier}]
                  </span>
                  <div>
                    <span className="font-semibold text-[var(--gb-text)]">
                      {selectedGuardrail.label}：
                    </span>
                    <span className="text-[var(--gb-text-secondary)]">
                      {selectedGuardrail.message}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedGuardrailId(null)}
                  aria-label="关闭门禁详情"
                  className="cursor-pointer rounded p-0.5 text-[var(--gb-text-muted)] hover:text-[var(--gb-text)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Surgical Crimson L3 Hard Block Alert Banner (never muddy solid red) */}
        <AnimatePresence initial={false}>
          {hasAnyBlock && (
            <motion.div
              key="l3-hard-block-banner"
              role="alert"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22 }}
              className="gb-xray-surface mt-3 rounded-xl border p-3.5"
            >
              <div className="gb-xray-scanline" aria-hidden="true" />
              <div className="relative flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[color-mix(in_srgb,var(--gb-crimson)_45%,transparent)] bg-[var(--gb-crimson-soft)] text-[var(--gb-crimson)]">
                    <ShieldAlert className="h-4 w-4" />
                  </span>
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-[var(--gb-crimson)]">
                        {hasL3Block
                          ? 'L3 硬拦截警示 · 确定性门禁已强制阻断原子写入'
                          : '确定性门禁硬拦截 · 已阻断原子写入'}
                      </span>
                      <span className="gb-nums rounded border border-[color-mix(in_srgb,var(--gb-crimson)_45%,transparent)] bg-[var(--gb-crimson-soft)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--gb-crimson)]">
                        CONFIRM BLOCKED
                      </span>
                    </div>
                    <ul className="space-y-1 text-xs text-[var(--gb-text)]">
                      {blockedChecks.map((item) => (
                        <li key={item.id} className="flex items-start gap-1.5">
                          <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--gb-crimson)]" />
                          <span>
                            <strong className="gb-nums text-[11px] text-[var(--gb-crimson)]">
                              [{item.tier} · {item.label}]
                            </strong>{' '}
                            {item.message}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleRepairViolation}
                  className="gb-shimmer-btn inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-[color-mix(in_srgb,var(--gb-emerald)_55%,transparent)] bg-[var(--gb-emerald-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--gb-emerald)] hover:border-[var(--gb-emerald)]"
                >
                  <Wrench className="h-3.5 w-3.5" />
                  一键修复违规
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* 409 Three-Way Conflict Rebase Resolver Slide-out Drawer */}
      <AnimatePresence initial={false}>
        {(isLoadingRebase || rebasePreview) && (
          <motion.div
            key="rebase-409-drawer"
            initial={{ opacity: 0, y: -10, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.99 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            aria-label="409 三方版本冲突合并面板"
            style={{ boxShadow: 'var(--gb-shadow-glow-amber)' }}
            className="rounded-xl border border-[color-mix(in_srgb,var(--gb-amber)_55%,transparent)] bg-[var(--gb-surface-elevated)] p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--gb-border)] pb-3">
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[color-mix(in_srgb,var(--gb-amber)_42%,transparent)] bg-[var(--gb-amber-soft)] text-[var(--gb-amber)]">
                  <GitCompare className="h-4 w-4" />
                </span>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold tracking-tight text-[var(--gb-amber)]">
                      409 SOURCE_VERSION_CONFLICT · 三方合并解冲突
                    </h3>
                    {rebasePreview && (
                      <span className="gb-nums rounded-md border border-[color-mix(in_srgb,var(--gb-amber)_45%,transparent)] bg-[var(--gb-amber-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--gb-amber)]">
                        {rebasePreview.baseVersion} → {rebasePreview.currentVersion}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--gb-text-secondary)]">
                    {conflictReason ??
                      '目标在审阅期间发生并发变更。请为每个冲突字段选择保留当前现网值或采纳提案改动。'}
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
                className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[var(--gb-border)] px-2 py-1 text-xs text-[var(--gb-text-secondary)] hover:border-[var(--gb-border-strong)] hover:text-[var(--gb-text)]"
              >
                <X className="h-3.5 w-3.5" />
                收起
              </button>
            </div>

            {isLoadingRebase && !rebasePreview ? (
              <div className="flex items-center justify-center gap-2 py-6 text-xs text-[var(--gb-text-secondary)]">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--gb-amber)]" />
                正在拉取 Base / Current / Proposal 三方差异预览...
              </div>
            ) : (
              rebasePreview && (
                <div className="mt-3 space-y-3.5">
                  {/* Auto-applicable non-conflicting items */}
                  {rebasePreview.autoApplicable.length > 0 && (
                    <div className="rounded-lg border border-[color-mix(in_srgb,var(--gb-emerald)_35%,transparent)] bg-[var(--gb-emerald-soft)] p-3">
                      <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[var(--gb-emerald)]">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        可自动无冲突合并（{rebasePreview.autoApplicable.length} 项）
                      </div>
                      <ul className="space-y-1 text-xs text-[var(--gb-text-secondary)]">
                        {rebasePreview.autoApplicable.map((item) => (
                          <li
                            key={item.taskId}
                            className="flex flex-wrap items-center gap-2"
                          >
                            <span className="gb-nums text-[11px] font-semibold text-[var(--gb-emerald)]">
                              {item.taskId}
                            </span>
                            <span className="font-medium text-[var(--gb-text)]">
                              {item.taskTitle}
                            </span>
                            <span className="text-[var(--gb-text-secondary)]">
                              — {item.summary}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* 3-Way Field Picker per conflict */}
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--gb-text)]">
                        需人工裁决的字段冲突（{rebasePreview.conflicts.length} 项）
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const next: Record<string, RebaseChoice> = {};
                            rebasePreview.conflicts.forEach((c, idx) => {
                              next[conflictKey(c, idx)] = 'current';
                            });
                            setRebaseChoices(next);
                          }}
                          className="cursor-pointer rounded border border-[var(--gb-border-strong)] px-2 py-0.5 text-[11px] text-[var(--gb-text-secondary)] transition-colors hover:border-[var(--gb-cyan)] hover:text-[var(--gb-cyan)]"
                        >
                          全部保留当前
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
                          className="cursor-pointer rounded border border-[var(--gb-border-strong)] px-2 py-0.5 text-[11px] text-[var(--gb-text-secondary)] transition-colors hover:border-[var(--gb-emerald)] hover:text-[var(--gb-emerald)]"
                        >
                          全部采纳提案
                        </button>
                      </div>
                    </div>

                    {rebasePreview.conflicts.map((conflict, idx) => {
                      const key = conflictKey(conflict, idx);
                      const chosen = rebaseChoices[key] ?? 'current';
                      return (
                        <div
                          key={key}
                          className="rounded-lg border border-[var(--gb-border-strong)] bg-[var(--gb-surface-subtle)] p-3"
                        >
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-xs">
                              <span className="gb-nums rounded bg-[var(--gb-amber-soft)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--gb-amber)]">
                                {conflict.field}
                              </span>
                              <span className="font-semibold text-[var(--gb-text)]">
                                {conflict.taskTitle ?? conflict.taskId}
                              </span>
                              <span className="gb-nums text-[11px] text-[var(--gb-text-muted)]">
                                ({conflict.taskId})
                              </span>
                            </div>
                            <span className="text-[11px] text-[var(--gb-text-muted)]">
                              已选：
                              <strong className="text-[var(--gb-text)]">
                                {chosen === 'current'
                                  ? '保留当前 Current'
                                  : '采纳提案 Proposal'}
                              </strong>
                            </span>
                          </div>

                          <div
                            role="radiogroup"
                            aria-label={`${conflict.taskTitle ?? conflict.taskId} ${conflict.field} 三方合并选择`}
                            className="grid grid-cols-1 gap-2 md:grid-cols-3"
                          >
                            {/* Base (Read-only) */}
                            <div className="rounded-lg border border-[var(--gb-border)] bg-[var(--gb-surface)] p-2.5 opacity-85">
                              <div className="gb-eyebrow text-[10px]">
                                基线 Base ({rebasePreview.baseVersion})
                              </div>
                              <div className="gb-nums mt-1 text-xs text-[var(--gb-text-secondary)]">
                                {conflict.baseValue}
                              </div>
                            </div>

                            {/* Current (Selectable) */}
                            <button
                              type="button"
                              role="radio"
                              aria-checked={chosen === 'current'}
                              onClick={() =>
                                handleSelectRebaseChoice(key, 'current')
                              }
                              style={{
                                boxShadow:
                                  chosen === 'current'
                                    ? 'var(--gb-shadow-glow-cyan)'
                                    : undefined,
                              }}
                              className={cn(
                                'flex cursor-pointer flex-col items-start rounded-lg border p-2.5 text-left transition-all',
                                chosen === 'current'
                                  ? 'border-[var(--gb-cyan)] bg-[var(--gb-cyan-soft)]'
                                  : 'border-[var(--gb-border)] bg-[var(--gb-surface)] hover:border-[var(--gb-border-strong)]',
                              )}
                            >
                              <div className="flex w-full items-center justify-between gap-1">
                                <span className="text-[10px] font-semibold text-[var(--gb-cyan)]">
                                  保留当前 Current ({rebasePreview.currentVersion})
                                </span>
                                {chosen === 'current' && (
                                  <Check className="h-3.5 w-3.5 text-[var(--gb-cyan)]" />
                                )}
                              </div>
                              <div className="gb-nums mt-1 text-xs font-semibold text-[var(--gb-text)]">
                                {conflict.currentValue}
                              </div>
                            </button>

                            {/* Proposal (Selectable) */}
                            <button
                              type="button"
                              role="radio"
                              aria-checked={chosen === 'proposal'}
                              onClick={() =>
                                handleSelectRebaseChoice(key, 'proposal')
                              }
                              style={{
                                boxShadow:
                                  chosen === 'proposal'
                                    ? 'var(--gb-shadow-glow-emerald)'
                                    : undefined,
                              }}
                              className={cn(
                                'flex cursor-pointer flex-col items-start rounded-lg border p-2.5 text-left transition-all',
                                chosen === 'proposal'
                                  ? 'border-[var(--gb-emerald)] bg-[var(--gb-emerald-soft)]'
                                  : 'border-[var(--gb-border)] bg-[var(--gb-surface)] hover:border-[var(--gb-border-strong)]',
                              )}
                            >
                              <div className="flex w-full items-center justify-between gap-1">
                                <span className="text-[10px] font-semibold text-[var(--gb-emerald)]">
                                  采纳提案 Proposal
                                </span>
                                {chosen === 'proposal' && (
                                  <Check className="h-3.5 w-3.5 text-[var(--gb-emerald)]" />
                                )}
                              </div>
                              <div className="gb-nums mt-1 text-xs font-semibold text-[var(--gb-text)]">
                                {conflict.proposalValue}
                              </div>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Apply 3-Way Merge CTA */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-[var(--gb-text-muted)]">
                      合并后提案基线将推进至{' '}
                      <code className="gb-nums text-[var(--gb-cyan)]">
                        {rebasePreview.currentVersion}
                      </code>{' '}
                      并递增至{' '}
                      <code className="gb-nums text-[var(--gb-violet)]">
                        Rev #{workingProposal.proposalRevision + 1}
                      </code>
                    </span>
                    <button
                      type="button"
                      onClick={handleApplyRebaseMerge}
                      className="gb-cta-amber rounded-lg px-3.5 py-2 text-xs"
                    >
                      <GitCompare className="h-3.5 w-3.5" />
                      应用三方合并并更新提案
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
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[color-mix(in_srgb,var(--gb-emerald)_42%,transparent)] bg-[var(--gb-emerald-soft)] px-3.5 py-2 text-xs text-[var(--gb-emerald)]">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{rebaseNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setRebaseNotice(null)}
            aria-label="关闭合并提示"
            className="cursor-pointer opacity-75 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Filter Tabs (Motion layoutId pill) + Diff Telemetry Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div
          role="tablist"
          aria-label="变更操作筛选"
          className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[var(--gb-border)] bg-[var(--gb-surface-subtle)] p-1"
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
                    ? 'text-[var(--gb-text)]'
                    : 'text-[var(--gb-text-secondary)] hover:text-[var(--gb-text)]',
                )}
              >
                {isActive && (
                  <motion.span
                    layoutId="gb-diff-filter-pill"
                    transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                    className="absolute inset-0 rounded-lg border border-[var(--gb-border-strong)] bg-[var(--gb-surface-elevated)] shadow-xs"
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
                <span
                  className={cn(
                    'gb-nums relative z-10 rounded-full px-1.5 py-0.2 text-[10px]',
                    tab.key === 'ADD' && count > 0
                      ? 'bg-[var(--gb-emerald-soft)] text-[var(--gb-emerald)]'
                      : tab.key === 'UPDATE' && count > 0
                        ? 'bg-[var(--gb-amber-soft)] text-[var(--gb-amber)]'
                        : tab.key === 'REMOVE' && count > 0
                          ? 'bg-[var(--gb-crimson-soft)] text-[var(--gb-crimson)]'
                          : 'bg-[var(--gb-surface)] text-[var(--gb-text-muted)]',
                  )}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="gb-nums inline-flex items-center gap-1 rounded-lg border border-[color-mix(in_srgb,var(--gb-emerald)_36%,transparent)] bg-[var(--gb-emerald-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--gb-emerald)]">
            <Lock className="h-3 w-3" />
            {lockedCompletedCount} 项已完成任务强锁 KEEP
          </span>
          <span className="gb-nums inline-flex items-center gap-1 rounded-lg border border-[var(--gb-border)] bg-[var(--gb-surface-subtle)] px-2.5 py-1 text-[11px] text-[var(--gb-text-secondary)]">
            <Clock className="h-3 w-3 text-[var(--gb-cyan)]" />
            净工时变化：{netMinutesDelta > 0 ? `+${netMinutesDelta}` : netMinutesDelta}m
          </span>
        </div>
      </div>

      {/* Task-Level Atomic Diff Cards */}
      <div className="space-y-2.5">
        {filteredDiffs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--gb-border-strong)] bg-[var(--gb-surface-subtle)] px-4 py-8 text-center text-xs text-[var(--gb-text-muted)]">
            当前筛选分类 <span className="gb-nums font-semibold">{activeTab}</span> 下暂无变更记录。
          </div>
        ) : (
          filteredDiffs.map((diff) => {
            const statusMeta = TASK_STATUS_META[diff.status];
            const isAdd = diff.operation === 'ADD';
            const isUpdate = diff.operation === 'UPDATE';
            const isRemove = diff.operation === 'REMOVE';
            const isKeep = diff.operation === 'KEEP';

            const railColorClass = isAdd
              ? 'bg-[var(--gb-emerald)]'
              : isUpdate
                ? 'bg-[var(--gb-amber)]'
                : isRemove
                  ? 'bg-[var(--gb-crimson)]'
                  : diff.lockedKeep
                    ? 'bg-[var(--gb-emerald)] opacity-60'
                    : 'bg-[var(--gb-border-strong)]';

            const cardBorderClass = isRemove
              ? 'border-[color-mix(in_srgb,var(--gb-crimson)_52%,transparent)] bg-[var(--gb-crimson-soft)]'
              : isAdd
                ? 'border-[color-mix(in_srgb,var(--gb-emerald)_34%,transparent)] bg-[var(--gb-surface-elevated)]'
                : isUpdate
                  ? 'border-[color-mix(in_srgb,var(--gb-amber)_32%,transparent)] bg-[var(--gb-surface-elevated)]'
                  : 'border-[var(--gb-border)] bg-[var(--gb-surface-subtle)]';

            const hasDueFieldChange = diff.fieldChanges.some(
              (fc) => fc.field === 'dueDate',
            );
            const hasMinFieldChange = diff.fieldChanges.some(
              (fc) => fc.field === 'plannedMinutes',
            );

            return (
              <article
                key={`${diff.taskId}-${diff.operation}`}
                className={cn(
                  'relative overflow-hidden rounded-xl border p-3.5 pl-4 transition-colors',
                  cardBorderClass,
                )}
              >
                {/* Left Colored Accent Rail */}
                <span
                  aria-hidden="true"
                  className={cn('absolute inset-y-0 left-0 w-1', railColorClass)}
                />

                {/* Card Header */}
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {isAdd && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-[color-mix(in_srgb,var(--gb-emerald)_45%,transparent)] bg-[var(--gb-emerald-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--gb-emerald)]">
                        <Plus className="h-3 w-3" />+ 新增任务
                      </span>
                    )}
                    {isUpdate && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-[color-mix(in_srgb,var(--gb-amber)_45%,transparent)] bg-[var(--gb-amber-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--gb-amber)]">
                        <Pencil className="h-3 w-3" />~ 字段修改
                      </span>
                    )}
                    {isRemove && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-[color-mix(in_srgb,var(--gb-crimson)_55%,transparent)] bg-[var(--gb-crimson-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--gb-crimson)]">
                        <Trash2 className="h-3 w-3" />✕ L3 禁删拦截 (REMOVE)
                      </span>
                    )}
                    {isKeep && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-[var(--gb-border-strong)] bg-[var(--gb-surface)] px-2 py-0.5 text-[11px] font-semibold text-[var(--gb-text-secondary)]">
                        <Equal className="h-3 w-3" />
                        KEEP
                      </span>
                    )}

                    {/* Prominent Completed Lock Badge */}
                    {diff.lockedKeep && (
                      <span
                        style={{ boxShadow: 'var(--gb-shadow-glow-emerald)' }}
                        className="inline-flex items-center gap-1 rounded-md border border-[color-mix(in_srgb,var(--gb-emerald)_52%,transparent)] bg-[var(--gb-emerald-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--gb-emerald)]"
                      >
                        🔒 已完成强锁
                      </span>
                    )}

                    <h3
                      className={cn(
                        'text-sm font-semibold tracking-tight text-[var(--gb-text)]',
                        isRemove && 'line-through opacity-75',
                      )}
                    >
                      {diff.title}
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="rounded-md border border-[var(--gb-border)] bg-[var(--gb-surface)] px-2 py-0.5 text-[var(--gb-text-muted)]">
                      {diff.stageTitle}
                    </span>
                    <span
                      className={cn(
                        'rounded-md border px-2 py-0.5 font-medium',
                        statusMeta.toneClass,
                      )}
                    >
                      {statusMeta.label}
                    </span>
                    <span className="gb-nums text-[10px] text-[var(--gb-text-muted)]">
                      {diff.taskId}
                    </span>
                  </div>
                </div>

                {/* ADD Metadata Strip */}
                {isAdd && (diff.newMinutes !== undefined || diff.newDueDate) && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
                    {diff.newMinutes !== undefined && (
                      <span className="gb-nums inline-flex items-center gap-1 rounded-md border border-[color-mix(in_srgb,var(--gb-emerald)_36%,transparent)] bg-[var(--gb-emerald-soft)] px-2 py-0.5 text-[var(--gb-emerald)]">
                        <Clock className="h-3 w-3" />+{diff.newMinutes} 分钟
                      </span>
                    )}
                    {diff.newDueDate && (
                      <span className="gb-nums inline-flex items-center gap-1 rounded-md border border-[color-mix(in_srgb,var(--gb-cyan)_36%,transparent)] bg-[var(--gb-cyan-soft)] px-2 py-0.5 text-[var(--gb-cyan)]">
                        <Calendar className="h-3 w-3" />
                        截止 {diff.newDueDate}
                      </span>
                    )}
                  </div>
                )}

                {/* Field-Level Inline Diffs */}
                {(diff.fieldChanges.length > 0 ||
                  (isUpdate &&
                    ((!hasDueFieldChange &&
                      diff.oldDueDate &&
                      diff.newDueDate &&
                      diff.oldDueDate !== diff.newDueDate) ||
                      (!hasMinFieldChange &&
                        diff.oldMinutes !== undefined &&
                        diff.newMinutes !== undefined &&
                        diff.oldMinutes !== diff.newMinutes)))) && (
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {diff.fieldChanges.map((fc, fcIdx) => (
                      <div
                        key={`${diff.taskId}-${fc.field}-${fcIdx}`}
                        className="inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--gb-border)] bg-[var(--gb-surface)] px-2.5 py-1 text-xs"
                      >
                        <span className="font-medium text-[var(--gb-text-muted)]">
                          {fc.label}:
                        </span>
                        <span className="gb-nums rounded bg-[var(--gb-crimson-soft)] px-1.5 py-0.5 text-[11px] text-[var(--gb-crimson)] line-through">
                          {formatFieldValue(fc.before)}
                        </span>
                        <ArrowRight className="h-3 w-3 text-[var(--gb-text-muted)]" />
                        <span className="gb-nums rounded bg-[var(--gb-emerald-soft)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--gb-emerald)]">
                          {formatFieldValue(fc.after)}
                        </span>
                      </div>
                    ))}

                    {isUpdate &&
                      !hasDueFieldChange &&
                      diff.oldDueDate &&
                      diff.newDueDate &&
                      diff.oldDueDate !== diff.newDueDate && (
                        <div className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--gb-border)] bg-[var(--gb-surface)] px-2.5 py-1 text-xs">
                          <span className="font-medium text-[var(--gb-text-muted)]">
                            截止日期:
                          </span>
                          <span className="gb-nums rounded bg-[var(--gb-crimson-soft)] px-1.5 py-0.5 text-[11px] text-[var(--gb-crimson)] line-through">
                            {diff.oldDueDate}
                          </span>
                          <ArrowRight className="h-3 w-3 text-[var(--gb-text-muted)]" />
                          <span className="gb-nums rounded bg-[var(--gb-emerald-soft)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--gb-emerald)]">
                            {diff.newDueDate}
                          </span>
                        </div>
                      )}

                    {isUpdate &&
                      !hasMinFieldChange &&
                      diff.oldMinutes !== undefined &&
                      diff.newMinutes !== undefined &&
                      diff.oldMinutes !== diff.newMinutes && (
                        <div className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--gb-border)] bg-[var(--gb-surface)] px-2.5 py-1 text-xs">
                          <span className="font-medium text-[var(--gb-text-muted)]">
                            计划工时:
                          </span>
                          <span className="gb-nums rounded bg-[var(--gb-crimson-soft)] px-1.5 py-0.5 text-[11px] text-[var(--gb-crimson)] line-through">
                            {diff.oldMinutes}m
                          </span>
                          <ArrowRight className="h-3 w-3 text-[var(--gb-text-muted)]" />
                          <span className="gb-nums rounded bg-[var(--gb-emerald-soft)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--gb-emerald)]">
                            {diff.newMinutes}m
                          </span>
                        </div>
                      )}
                  </div>
                )}

                {/* AI Attribution Reason */}
                <div className="mt-2.5 flex items-start gap-1.5 border-l-2 border-[color-mix(in_srgb,var(--gb-cyan)_42%,transparent)] pl-2.5 text-xs leading-relaxed text-[var(--gb-text-secondary)]">
                  <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--gb-cyan)]" />
                  <span>{diff.reason}</span>
                </div>
              </article>
            );
          })
        )}
      </div>

      {/* Confirm Error Banner */}
      {confirmError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-xl border border-[color-mix(in_srgb,var(--gb-crimson)_50%,transparent)] bg-[var(--gb-crimson-soft)] px-3.5 py-2.5 text-xs text-[var(--gb-crimson)]"
        >
          <div className="flex items-center gap-2">
            <XCircle className="h-4 w-4 shrink-0" />
            <span>{confirmError}</span>
          </div>
          <button
            type="button"
            onClick={() => setConfirmError(null)}
            aria-label="关闭错误提示"
            className="cursor-pointer opacity-75 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Primary Confirm Action Dock */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--gb-border)] bg-[var(--gb-surface-subtle)] p-3.5">
        <div className="flex flex-col gap-0.5 text-xs">
          <div className="flex items-center gap-2 font-medium text-[var(--gb-text)]">
            <Cpu className="h-3.5 w-3.5 text-[var(--gb-cyan)]" />
            <span>
              单事务原子落库 · 幂等保护 + 咨询锁 CAS + 审计追加 + ADR-0005 读回校验
            </span>
          </div>
          <span className="text-[11px] text-[var(--gb-text-muted)]">
            {hasAnyBlock
              ? '检测到门禁拦截项，请先点击「一键修复违规」使全部门禁转绿后再确认写入。'
              : rebasePreview
                ? '存在未解决的 409 版本冲突，请先在上方三方合并面板完成裁决并更新提案。'
                : `准备基于 ${workingProposal.sourceVersion}（Rev #${workingProposal.proposalRevision}）生成不可变审计快照 · 创建于 ${dayjs(workingProposal.createdAt).format('MM-DD HH:mm')}`}
          </span>
        </div>

        <button
          type="button"
          disabled={hasAnyBlock || isConfirming || Boolean(rebasePreview)}
          onClick={() => void executeConfirm()}
          className={cn(
            'inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold tracking-wide',
            hasAnyBlock || Boolean(rebasePreview)
              ? 'cursor-not-allowed border border-[var(--gb-border-strong)] bg-[var(--gb-surface)] text-[var(--gb-text-muted)]'
              : 'gb-cta-emerald',
          )}
        >
          {isConfirming ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              事务落锁提交中...
            </>
          ) : hasAnyBlock ? (
            <>
              <Lock className="h-4 w-4" />
              原子确认写入 (Confirm Apply)
            </>
          ) : (
            <>
              <ShieldCheck className="h-4 w-4" />
              原子确认写入 (Confirm Apply)
            </>
          )}
        </button>
      </div>

      {/* 4-Stage Transaction Lock Microscope */}
      <AnimatePresence initial={false}>
        {confirmResult && telemetry && (
          <motion.div
            key={`${confirmResult.confirmationId}-${String(confirmResult.replayed)}`}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            aria-label="4 阶段事务落锁显微镜"
            style={{
              boxShadow:
                confirmResult.replayed || telemetry.replayed
                  ? 'var(--gb-shadow-glow-cyan)'
                  : 'var(--gb-shadow-glow-emerald)',
            }}
            className={cn(
              'gb-card-elevated rounded-xl border p-4',
              confirmResult.replayed || telemetry.replayed
                ? 'gb-border-beam border-[color-mix(in_srgb,var(--gb-cyan)_48%,transparent)]'
                : 'border-[color-mix(in_srgb,var(--gb-emerald)_45%,transparent)]',
            )}
          >
            {/* Microscope Header */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--gb-border)] pb-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[color-mix(in_srgb,var(--gb-emerald)_38%,transparent)] bg-[var(--gb-emerald-soft)] text-[var(--gb-emerald)]">
                  <Activity className="h-4 w-4" />
                </span>
                <h3 className="text-sm font-semibold tracking-tight text-[var(--gb-text)]">
                  4-Stage 事务落锁显微镜
                </h3>

                {/* Version Jump Pill */}
                <span className="gb-nums inline-flex items-center gap-1 rounded-md border border-[color-mix(in_srgb,var(--gb-cyan)_42%,transparent)] bg-[var(--gb-cyan-soft)] px-2 py-0.5 text-xs font-bold text-[var(--gb-cyan)]">
                  {telemetry.versionBefore}
                  <ArrowRight className="h-3 w-3" />
                  {telemetry.versionAfter}
                </span>

                {/* Distinct Replayed Shield Pill */}
                {confirmResult.replayed || telemetry.replayed ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[color-mix(in_srgb,var(--gb-cyan)_52%,transparent)] bg-[var(--gb-cyan-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--gb-cyan)]">
                    ⚡ 幂等重放 HIT · 零重复写入 (replayed: true)
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[color-mix(in_srgb,var(--gb-emerald)_45%,transparent)] bg-[var(--gb-emerald-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--gb-emerald)]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    首次原子提交 (replayed: false)
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="gb-nums rounded-md border border-[var(--gb-border)] bg-[var(--gb-surface-subtle)] px-2.5 py-1 text-xs font-bold text-[var(--gb-text)]">
                  总耗时 {totalTelemetryMs} ms
                </span>

                <button
                  type="button"
                  disabled={isReplaying}
                  onClick={() => void handleReplayConfirm()}
                  className="gb-shimmer-btn inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[color-mix(in_srgb,var(--gb-cyan)_48%,transparent)] bg-[var(--gb-cyan-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--gb-cyan)] hover:border-[var(--gb-cyan)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isReplaying ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : null}
                  🔁 幂等重放演练
                </button>
              </div>
            </div>

            {/* Aerospace Telemetry Instrumentation Gauge Bar */}
            <div className="mt-3.5">
              <div className="mb-1.5 flex items-center justify-between gap-2 text-[10px]">
                <span className="gb-eyebrow">
                  ATOMIC TRANSACTION PIPELINE TELEMETRY · 毫秒级四段瀑布遥测
                </span>
                <span className="gb-nums font-semibold text-[var(--gb-text-secondary)]">
                  0ms ──── {totalTelemetryMs}ms
                </span>
              </div>

              <div
                aria-label="4 阶段事务耗时占比条"
                className="gb-telemetry-track h-4"
              >
                {telemetryStages.map((stage) => (
                  <motion.div
                    key={stage.step}
                    data-tone={stage.tone}
                    initial={{ width: 0 }}
                    animate={{
                      width: `${Math.max(stage.widthPct, stage.ms > 0 ? 7 : 3)}%`,
                    }}
                    transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
                    title={`${stage.label}: ${stage.ms} ms (${stage.startMs}→${stage.endMs}ms)`}
                    style={{
                      opacity: stage.ms === 0 ? 0.22 : 1,
                    }}
                    className="gb-telemetry-segment"
                  />
                ))}
              </div>

              {/* Crisp Scale Tick Ruler */}
              <div
                aria-hidden="true"
                className="gb-nums mt-1 flex items-center justify-between px-1 text-[9.5px] text-[var(--gb-text-muted)]"
              >
                <span>0%</span>
                <span>25%</span>
                <span>50%</span>
                <span>75%</span>
                <span>100% · {totalTelemetryMs}ms</span>
              </div>

              {/* 4 Telemetry Instrumentation Stage Cards */}
              <div className="mt-3 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                {telemetryStages.map((stage) => {
                  const StageIcon = stage.Icon;
                  return (
                    <div
                      key={stage.step}
                      className="rounded-xl border border-[var(--gb-border)] bg-[var(--gb-surface-subtle)] p-2.5 transition-colors hover:border-[var(--gb-border-strong)]"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-[var(--gb-text)]">
                          <span
                            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border"
                            style={{
                              backgroundColor: stage.softVar,
                              borderColor: `color-mix(in oklab, ${stage.colorVar} 38%, transparent)`,
                              color: stage.colorVar,
                            }}
                          >
                            <StageIcon className="h-3 w-3" />
                          </span>
                          <span className="truncate">{stage.label}</span>
                        </span>
                        <span
                          className="gb-nums shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold"
                          style={{
                            backgroundColor: stage.softVar,
                            color: stage.colorVar,
                          }}
                        >
                          {stage.ms === 0 ? 'SKIP' : `${stage.pct}%`}
                        </span>
                      </div>

                      <div className="mt-2 flex items-baseline justify-between gap-2">
                        <span className="gb-nums text-lg font-bold tracking-tight text-[var(--gb-text)]">
                          {stage.ms}
                          <span className="ml-0.5 text-[11px] font-medium text-[var(--gb-text-muted)]">
                            ms
                          </span>
                        </span>
                        <span className="gb-nums text-[10px] text-[var(--gb-text-muted)]">
                          {stage.startMs}→{stage.endMs}ms
                        </span>
                      </div>

                      {/* Mini Waterfall Position Track */}
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--gb-border)]">
                        <div
                          style={{
                            marginLeft: `${stage.startPct}%`,
                            width: `${stage.ms === 0 ? 4 : Math.max(stage.widthPct, 8)}%`,
                            backgroundColor: stage.colorVar,
                            opacity: stage.ms === 0 ? 0.32 : 0.95,
                          }}
                          className="h-full rounded-full"
                        />
                      </div>

                      <div className="mt-1.5 flex items-center justify-between gap-1">
                        <span className="gb-nums truncate text-[10px] text-[var(--gb-text-muted)]">
                          {stage.tech}
                        </span>
                        <span className="gb-nums shrink-0 text-[10px] text-[var(--gb-text-muted)]">
                          #{stage.step}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Cryptographic Idempotency & Fingerprint Proof Strip */}
            <div className="gb-nums mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--gb-border)] pt-3 text-[11px] text-[var(--gb-text-secondary)]">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--gb-border)] bg-[var(--gb-surface-subtle)] px-2 py-1">
                <KeyRound className="h-3 w-3 text-[var(--gb-cyan)]" />
                Idempotency-Key:
                <strong className="text-[var(--gb-text)]">
                  {confirmResult.idempotencyKey}
                </strong>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--gb-border)] bg-[var(--gb-surface-subtle)] px-2 py-1">
                <Fingerprint className="h-3 w-3 text-[var(--gb-violet)]" />
                SHA-256:
                <strong className="text-[var(--gb-text)]">
                  {confirmResult.fingerprint}
                </strong>
              </span>
              <span className="inline-flex items-center gap-1 rounded-md border border-[var(--gb-border)] bg-[var(--gb-surface-subtle)] px-2 py-1">
                Confirmation:
                <strong className="text-[var(--gb-emerald)]">
                  {confirmResult.confirmationId}
                </strong>
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
