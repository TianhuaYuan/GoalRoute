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
  GLASSBOX_DATA_MUTATED_EVENT,
  GlassboxConflictError,
  GlassboxValidationError,
  confirmProposal,
  emitGlassboxDataMutated,
  formatHumanVersion,
  generateUuidV4,
  getDefaultDemoProposal,
  getLatestPendingProposal,
  getRebasePreview,
  type GlassboxDataMutatedDetail,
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
    message: '全部任务字段、日期格式与状态均符合排期规范。',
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
    label: '已完成进度已锁定',
    tier: 'L3',
    status: 'pass',
    message: '所有已完成任务均已锁定保持原状，不会被改写。',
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
  style: { backgroundColor: string; borderColor: string; color: string };
  Icon: typeof Plus;
} {
  switch (op) {
    case 'ADD':
      return {
        label: '新增',
        style: {
          backgroundColor: 'color-mix(in srgb, var(--gr-emerald) 4%, var(--bg-surface))',
          borderColor: 'var(--gr-emerald-border)',
          color: 'var(--gr-emerald)',
        },
        Icon: Plus,
      };
    case 'UPDATE':
      return {
        label: '调整',
        style: {
          backgroundColor: 'color-mix(in srgb, var(--gr-accent) 4%, var(--bg-surface))',
          borderColor: 'var(--gr-accent-border)',
          color: 'var(--gr-accent)',
        },
        Icon: Pencil,
      };
    case 'REMOVE':
      return {
        label: '移除',
        style: {
          backgroundColor: 'color-mix(in srgb, var(--gr-rose) 4%, var(--bg-surface))',
          borderColor: 'var(--gr-rose-border)',
          color: 'var(--gr-rose)',
        },
        Icon: Minus,
      };
    case 'KEEP':
    default:
      return {
        label: '保持',
        style: {
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--gr-border-strong)',
          color: 'var(--gr-ink-2)',
        },
        Icon: Check,
      };
  }
}

function getProposalStatusLabel(status: GlassboxProposalDto['status']): {
  label: string;
  style: { backgroundColor: string; borderColor: string; color: string };
} {
  switch (status) {
    case 'APPLIED':
      return {
        label: '已生效',
        style: {
          backgroundColor: 'color-mix(in srgb, var(--gr-emerald) 4%, var(--bg-surface))',
          borderColor: 'var(--gr-emerald-border)',
          color: 'var(--gr-emerald)',
        },
      };
    case 'REJECTED':
      return {
        label: '已拒绝',
        style: {
          backgroundColor: 'color-mix(in srgb, var(--gr-rose) 4%, var(--bg-surface))',
          borderColor: 'var(--gr-rose-border)',
          color: 'var(--gr-rose)',
        },
      };
    case 'PENDING_REVIEW':
    default:
      return {
        label: '待确认',
        style: {
          backgroundColor: 'color-mix(in srgb, var(--gr-accent) 4%, var(--bg-surface))',
          borderColor: 'var(--gr-accent-border)',
          color: 'var(--gr-accent)',
        },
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
        message: v.message,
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
      colors: ['#F5A623', '#34D399', '#818CF8', '#F4F6FA'],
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
      reason: '演练注入：尝试改写已完成任务状态，触发已完成进度锁定拦截。',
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
          message: `拦截到试图改写已完成任务「${tamperedTitle}」，已完成进度锁定已阻断提交。`,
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
              ? '已自动恢复已完成进度锁定。'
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
          message: `${check.label}已修复并通过安全规则。`,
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
  const [autoFetchedProposal, setAutoFetchedProposal] =
    useState<GlassboxProposalDto | null>(() =>
      proposal === undefined && demoMode ? getDefaultDemoProposal(goalId) : null,
    );
  const [isLoadingProposal, setIsLoadingProposal] = useState<boolean>(
    () => proposal == null && !demoMode,
  );
  const [fetchNonce, setFetchNonce] = useState<number>(0);

  const lastConfirmedProposalIdRef = useRef<string | null>(null);

  // P1-5: Auto-load latest PENDING_REVIEW proposal when proposal prop is null/undefined,
  // on mount, on goalId change, AND whenever window receives 'goalroute:data-mutated'
  useEffect(() => {
    if (proposal != null) {
      setIsLoadingProposal(false);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    setIsLoadingProposal(true);

    getLatestPendingProposal(goalId, { demoMode, signal: controller.signal })
      .then((fetched) => {
        if (cancelled) return;
        setAutoFetchedProposal(fetched);
      })
      .catch(() => {
        if (cancelled || controller.signal.aborted) return;
        setAutoFetchedProposal(null);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingProposal(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [demoMode, fetchNonce, goalId, proposal]);

  // Listen to global 'goalroute:data-mutated' event to stay in sync across tabs & views
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleDataMutated = (evt: Event) => {
      const detail = (evt as CustomEvent<GlassboxDataMutatedDetail | undefined>).detail;
      if (detail?.goalId && detail.goalId !== goalId) return;
      if (
        detail?.reason === 'confirm_applied' &&
        detail.proposalId &&
        detail.proposalId === lastConfirmedProposalIdRef.current
      ) {
        return;
      }
      if (proposal == null) {
        setFetchNonce((n) => n + 1);
      }
    };

    window.addEventListener(GLASSBOX_DATA_MUTATED_EVENT, handleDataMutated);
    return () => {
      window.removeEventListener(GLASSBOX_DATA_MUTATED_EVENT, handleDataMutated);
    };
  }, [goalId, proposal]);

  const incomingProposal = useMemo<GlassboxProposalDto | null>(() => {
    if (proposal != null) return proposal;
    return autoFetchedProposal;
  }, [autoFetchedProposal, proposal]);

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
          lastConfirmedProposalIdRef.current = workingProposal.proposalId;
          const appliedProposal: GlassboxProposalDto = {
            ...workingProposal,
            status: 'APPLIED',
            isStale: false,
            currentGoalVersion: res.currentVersion,
          };
          setWorkingProposal(appliedProposal);
          onProposalUpdated?.(appliedProposal);
          emitGlassboxDataMutated({
            goalId: workingProposal.goalId || goalId,
            proposalId: workingProposal.proposalId,
            reason: 'confirm_applied',
          });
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
              '该安全确认单与当前正式计划内容一致，无需重复提交。',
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
                ? `安全规则校验未通过：${err.violations[0].message}`
                : `安全规则校验未通过：${err.message}`,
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
    [demoMode, goalId, hasAnyBlock, onConfirmed, openRebaseDrawer, workingProposal],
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
            `已采用新方案 ${formatConflictFieldLabel(conflict.field)}=${conflict.proposalValue}`,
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
      `已基于 ${formatHumanVersion(rebasePreview.currentVersion)} 完成冲突合并（第 ${updated.proposalRevision} 次修订），现在可以确认并生效。`,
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
        label: '行锁更新',
        tech: 'CAS · pg_xact_lock + FOR UPDATE',
        ms: telemetry?.lockAndCasMs ?? null,
        tone: 'violet' as const,
        Icon: Lock,
      },
      {
        step: '03',
        label: '审计记录',
        tech: 'goal_audits + revision++',
        ms: telemetry?.auditMs ?? null,
        tone: 'amber' as const,
        Icon: FileCheck2,
      },
      {
        step: '04',
        label: '读回核验',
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

  // Subtle loading state while fetching latest pending proposal
  if (!workingProposal && isLoadingProposal) {
    return (
      <section
        aria-label="安全确认单"
        className={cn(
          'rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-6 text-[var(--gr-ink-1)]',
          className,
        )}
        style={{ boxShadow: 'var(--gr-shadow-card)' }}
      >
        <div className="flex items-center justify-center gap-2.5 py-14 text-[14.5px] text-[var(--gr-ink-2)]">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--gr-accent)]" />
          <span>正在加载最新待确认的安全确认单…</span>
        </div>
      </section>
    );
  }

  // Honest empty state when demoMode === false and no real pending proposal exists
  if (!workingProposal) {
    return (
      <section
        aria-label="安全确认单"
        className={cn(
          'rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-6 text-[var(--gr-ink-1)]',
          className,
        )}
        style={{ boxShadow: 'var(--gr-shadow-card)' }}
      >
        <div className="flex flex-col items-center justify-center py-14 text-center">
          <span className="inline-flex h-12 w-12 items-center justify-center rounded-full border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] text-[var(--gr-accent)]">
            <Layers className="h-5 w-5" />
          </span>
          <h2 className="mt-4 text-[20px] font-semibold tracking-tight text-[var(--gr-ink-1)]">
            暂无待确认的安全确认单
          </h2>
          <p className="mt-2 max-w-md text-[14.5px] leading-[1.65] text-[var(--gr-ink-2)]">
            在排期推演沙盘中锁定满意的方案，或在历史版本时光机中选择要恢复的节点后，具体变更差异将呈现于此供你逐条核验。
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigateTab?.('chronosim')}
              className="inline-flex cursor-pointer items-center gap-2 rounded-[8px] bg-[var(--gr-cta-bg)] px-4 py-2.5 text-[14.5px] font-semibold text-[var(--gr-cta-fg)] transition-colors hover:bg-[var(--gr-cta-bg-hover)]"
            >
              <SlidersHorizontal className="h-4 w-4" />
              前往排期推演沙盘
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab?.('timeline')}
              className="inline-flex cursor-pointer items-center gap-2 rounded-[8px] border border-[var(--gr-border-strong)] bg-transparent px-4 py-2.5 text-[14.5px] font-medium text-[var(--gr-ink-1)] transition-colors hover:bg-[var(--gr-surface-hover)]"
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
  const isApplied =
    workingProposal.status === 'APPLIED' || confirmResult?.status === 'APPLIED';
  const statusMeta = getProposalStatusLabel(
    isApplied ? 'APPLIED' : workingProposal.status,
  );
  const showDevControls = demoMode || xray;
  const showMicroscope = Boolean(confirmResult) || xray;

  return (
    <section
      aria-label="安全确认单"
      className={cn(
        'flex flex-col gap-6 rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-6 text-[var(--gr-ink-1)]',
        className,
      )}
      style={{ boxShadow: 'var(--gr-shadow-card)' }}
    >
      {/* Clean Single-Row Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--gr-border)] pb-5">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 shrink-0 text-[var(--gr-accent)]" />
            <h2 className="text-[20px] font-semibold tracking-tight text-[var(--gr-ink-1)]">
              安全确认单
            </h2>
            <span
              className="rounded-full border px-2.5 py-0.5 text-[13px] font-medium"
              style={statusMeta.style}
            >
              {workingProposal.status === 'APPLIED' && confirmResult
                ? `已生效 · ${formatHumanVersion(confirmResult.currentVersion)}`
                : statusMeta.label}
            </span>
            <span className="gr-gb-nums text-[13px] font-medium text-[var(--gr-ink-2)]">
              基线 {formatHumanVersion(workingProposal.sourceVersion)}
              {rebasePreview || liveVersion !== workingProposal.sourceVersion
                ? ` · 当前 ${formatHumanVersion(rebasePreview ? rebasePreview.currentVersion : liveVersion)}`
                : ''}
            </span>
            {xray && (
              <span
                className="gr-gb-xray-badge gr-gb-nums rounded-md px-2.5 py-0.5 text-[13px]"
                data-testid="vault-xray-badge"
              >
                #{workingProposal.proposalId} · {workingProposal.sourceVersion} · rev{' '}
                {workingProposal.proposalRevision}
              </span>
            )}
          </div>
          <p className="text-[14.5px] leading-[1.65] text-[var(--gr-ink-2)]">
            {workingProposal.summary}
          </p>
        </div>

        {/* Optional Demo / X-Ray Safety Drill Controls */}
        {showDevControls && (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleToggleL3Simulation}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border px-3 py-2 text-[13px] font-medium whitespace-nowrap transition-colors"
              style={
                isL3Simulated
                  ? {
                      borderColor: 'var(--gr-emerald-border)',
                      backgroundColor:
                        'color-mix(in srgb, var(--gr-emerald) 10%, var(--bg-surface))',
                      color: 'var(--gr-emerald)',
                    }
                  : {
                      borderColor: 'var(--gr-border-strong)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--gr-ink-1)',
                    }
              }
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
              className={cn(
                'inline-flex items-center gap-1.5 rounded-[8px] border px-3 py-2 text-[13px] font-medium whitespace-nowrap transition-colors',
                isConfirming || isLoadingRebase
                  ? 'cursor-not-allowed border-[var(--gr-border)] bg-[var(--bg-elevated)] text-[var(--gr-ink-3)]'
                  : 'cursor-pointer border-[var(--gr-border-strong)] bg-[var(--bg-surface)] text-[var(--gr-ink-1)] hover:bg-[var(--gr-surface-hover)]',
              )}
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
            className="flex flex-wrap items-center justify-between gap-2.5 rounded-[10px] border px-4 py-3 text-[13px]"
            style={{
              borderColor: 'var(--gr-amber-border)',
              backgroundColor: 'color-mix(in srgb, var(--gr-amber) 10%, var(--bg-surface))',
              color: 'var(--gr-amber)',
            }}
          >
            <div className="flex items-center gap-2 font-medium">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                实时服务暂不可达，已优雅回退至离线预览 · 可重试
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
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-amber-border)] bg-[var(--bg-surface)] px-3 py-1.5 text-[13px] font-medium text-[var(--gr-amber)] hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              重试提交
            </button>
          </div>
        )}

      {/* Single-Row Expandable Guardrail Status Bar */}
      <div
        className="overflow-hidden rounded-[12px] border transition-colors"
        style={{
          borderColor: hasAnyBlock
            ? 'var(--gr-rose-border)'
            : warnChecks.length > 0
              ? 'var(--gr-amber-border)'
              : 'var(--gr-border-strong)',
          backgroundColor: hasAnyBlock
            ? 'color-mix(in srgb, var(--gr-rose) 8%, var(--bg-surface))'
            : 'var(--bg-elevated)',
        }}
      >
        <div className="flex min-h-[50px] flex-wrap items-center justify-between gap-3 px-4 py-2.5">
          <button
            type="button"
            aria-expanded={guardrailsExpanded}
            aria-controls="gr-gb-guardrail-drawer"
            onClick={() => setGuardrailsExpanded((prev) => !prev)}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left"
          >
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{
                backgroundColor: hasAnyBlock
                  ? 'var(--gr-rose)'
                  : warnChecks.length > 0
                    ? 'var(--gr-amber)'
                    : 'var(--gr-emerald)',
              }}
            />
            {hasAnyBlock ? (
              <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--gr-rose)]" />
            ) : (
              <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--gr-emerald)]" />
            )}
            <span
              className="truncate text-[14.5px] font-medium"
              style={{
                color: hasAnyBlock ? 'var(--gr-rose)' : 'var(--gr-ink-1)',
              }}
            >
              {hasAnyBlock
                ? `安全拦截：存在违规变更，无法生效（${blockedChecks.length} 项未通过）`
                : warnChecks.length > 0
                  ? `安全规则已通过（含 ${warnChecks.length} 项周负荷提醒）`
                  : `全部 ${guardrailChecks.length} 项安全规则已通过`}
            </span>
          </button>

          <div className="flex shrink-0 items-center gap-3">
            {hasAnyBlock && (
              <button
                type="button"
                onClick={handleRepairViolation}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-emerald-border)] bg-[var(--bg-surface)] px-3 py-1.5 text-[13px] font-medium text-[var(--gr-emerald)] transition-colors hover:bg-[var(--bg-elevated)]"
              >
                <Wrench className="h-3.5 w-3.5" />
                一键修复违规
              </button>
            )}

            <button
              type="button"
              onClick={() => setGuardrailsExpanded((prev) => !prev)}
              className="inline-flex cursor-pointer items-center gap-1.5 text-[13px] font-medium text-[var(--gr-ink-2)] transition-colors hover:text-[var(--gr-ink-1)]"
            >
              <span className="gr-gb-nums text-[13px] font-medium text-[var(--gr-ink-2)]">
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

        {/* Flat Hairline Expandable Drawer */}
        <AnimatePresence initial={false}>
          {guardrailsExpanded && (
            <motion.div
              id="gr-gb-guardrail-drawer"
              key="guardrail-drawer"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden border-t border-[var(--gr-border)] bg-[var(--bg-surface)]"
            >
              <div className="px-4 py-2.5">
                <ul className="divide-y divide-[var(--gr-border)] border-l-2 border-[var(--gr-border-strong)] pl-4">
                  {guardrailChecks.map((check) => {
                    const isBlocked = check.status === 'blocked';
                    const isWarn = check.status === 'warn';
                    return (
                      <li
                        key={check.id}
                        className="flex min-h-[44px] flex-wrap items-center justify-between gap-2.5 py-2.5 text-[13px]"
                      >
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
                          <span
                            aria-hidden="true"
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{
                              backgroundColor: isBlocked
                                ? 'var(--gr-rose)'
                                : isWarn
                                  ? 'var(--gr-amber)'
                                  : 'var(--gr-emerald)',
                            }}
                          />
                          {(xray || isBlocked) && (
                            <span
                              className="gr-gb-nums shrink-0 rounded px-2 py-0.5 text-[13px] font-semibold"
                              style={{
                                backgroundColor: isBlocked
                                  ? 'color-mix(in srgb, var(--gr-rose) 9%, var(--bg-surface))'
                                  : 'var(--bg-elevated)',
                                color: isBlocked
                                  ? 'var(--gr-rose)'
                                  : 'var(--gr-ink-2)',
                              }}
                            >
                              {check.tier}
                            </span>
                          )}
                          <span
                            className="shrink-0 font-semibold"
                            style={{
                              color: isBlocked
                                ? 'var(--gr-rose)'
                                : 'var(--gr-ink-1)',
                            }}
                          >
                            {check.label}
                          </span>
                          <span className="text-[var(--gr-ink-2)]">
                            {check.message}
                          </span>
                        </div>
                        <span
                          className="shrink-0 text-[13px] font-semibold"
                          style={{
                            color: isBlocked
                              ? 'var(--gr-rose)'
                              : isWarn
                                ? 'var(--gr-amber)'
                                : 'var(--gr-emerald)',
                          }}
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

      {/* 409 Three-Way Conflict Rebase Drawer */}
      <AnimatePresence initial={false}>
        {(isLoadingRebase || rebasePreview) && (
          <motion.div
            key="rebase-409-drawer"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            aria-label="版本冲突合并"
            className="rounded-[12px] border border-[var(--gr-amber-border)] bg-[var(--bg-elevated)] p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--gr-border)] pb-4">
              <div className="flex items-start gap-2.5">
                <GitMerge className="mt-1 h-5 w-5 shrink-0 text-[var(--gr-accent)]" />
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h3 className="text-[16px] font-semibold text-[var(--gr-ink-1)]">
                      检测到并发修改，请合并冲突
                    </h3>
                    {rebasePreview && (
                      <span className="gr-gb-nums text-[13px] font-semibold text-[var(--gr-accent)]">
                        {formatHumanVersion(rebasePreview.baseVersion)} →{' '}
                        {formatHumanVersion(rebasePreview.currentVersion)}
                      </span>
                    )}
                    {xray && rebasePreview && (
                      <span className="gr-gb-xray-badge gr-gb-nums rounded px-2 py-0.5 text-[13px]">
                        {rebasePreview.baseVersion} → {rebasePreview.currentVersion}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[14.5px] leading-[1.65] text-[var(--gr-ink-2)]">
                    {conflictReason ??
                      '计划在审阅期间发生过其他更新，请逐项决定保留当前版本或采用新方案。'}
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
                className="inline-flex cursor-pointer items-center gap-1 rounded-[8px] px-2.5 py-1.5 text-[13px] font-medium text-[var(--gr-ink-2)] transition-colors hover:text-[var(--gr-ink-1)]"
              >
                <X className="h-4 w-4" />
                收起
              </button>
            </div>

            {isLoadingRebase && !rebasePreview ? (
              <div className="flex items-center justify-center gap-2.5 py-6 text-[14.5px] text-[var(--gr-ink-2)]">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--gr-accent)]" />
                正在加载三方版本差异…
              </div>
            ) : (
              rebasePreview && (
                <div className="mt-4 space-y-4">
                  {rebasePreview.autoApplicable.length > 0 && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-[var(--gr-border)] pb-3.5 text-[13px] text-[var(--gr-ink-2)]">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--gr-emerald)]">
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
                      <span className="text-[14.5px] font-semibold text-[var(--gr-ink-1)]">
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
                          className="cursor-pointer rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[13px] font-medium text-[var(--gr-ink-1)] transition-colors hover:bg-[var(--gr-surface-hover)]"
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
                          className="cursor-pointer rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[13px] font-medium text-[var(--gr-ink-1)] transition-colors hover:bg-[var(--gr-surface-hover)]"
                        >
                          全部采用新方案
                        </button>
                      </div>
                    </div>

                    <div className="divide-y divide-[var(--gr-border)] rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)]">
                      {rebasePreview.conflicts.map((conflict, idx) => {
                        const key = conflictKey(conflict, idx);
                        const chosen = rebaseChoices[key] ?? 'current';
                        const fieldLabel = formatConflictFieldLabel(conflict.field);

                        return (
                          <div key={key} className="space-y-3 p-4">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[14.5px] font-semibold text-[var(--gr-ink-1)]">
                                  {conflict.taskTitle ?? conflict.taskId}
                                </span>
                                <span className="rounded bg-[var(--bg-elevated)] px-2 py-0.5 text-[13px] font-medium text-[var(--gr-ink-2)]">
                                  {fieldLabel}
                                </span>
                                <span className="gr-gb-nums text-[13px] text-[var(--gr-ink-3)]">
                                  原基线：{conflict.baseValue}
                                </span>
                              </div>
                              <span className="text-[13px] text-[var(--gr-ink-2)]">
                                当前选择：
                                <strong className="font-semibold text-[var(--gr-ink-1)]">
                                  {chosen === 'current'
                                    ? '保留当前版本'
                                    : '采用新方案'}
                                </strong>
                              </span>
                            </div>

                            <div
                              role="radiogroup"
                              aria-label={`${conflict.taskTitle ?? conflict.taskId} ${fieldLabel} 冲突选择`}
                              className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
                            >
                              <button
                                type="button"
                                role="radio"
                                aria-checked={chosen === 'current'}
                                onClick={() =>
                                  handleSelectRebaseChoice(key, 'current')
                                }
                                className="flex cursor-pointer items-center justify-between rounded-[10px] border px-3.5 py-2.5 text-left transition-colors"
                                style={
                                  chosen === 'current'
                                    ? {
                                        borderColor: 'var(--gr-accent-border)',
                                        backgroundColor:
                                          'color-mix(in srgb, var(--gr-accent) 10%, var(--bg-surface))',
                                        color: 'var(--gr-ink-1)',
                                      }
                                    : {
                                        borderColor: 'var(--gr-border-strong)',
                                        backgroundColor: 'transparent',
                                        color: 'var(--gr-ink-2)',
                                      }
                                }
                              >
                                <div className="space-y-0.5">
                                  <div className="text-[13px] font-medium text-[var(--gr-ink-2)]">
                                    保留当前版本（{formatHumanVersion(rebasePreview.currentVersion)}）
                                  </div>
                                  <div className="gr-gb-nums text-[14.5px] font-semibold text-[var(--gr-ink-1)]">
                                    {conflict.currentValue}
                                  </div>
                                </div>
                                {chosen === 'current' && (
                                  <Check className="h-4 w-4 shrink-0 text-[var(--gr-accent)]" />
                                )}
                              </button>

                              <button
                                type="button"
                                role="radio"
                                aria-checked={chosen === 'proposal'}
                                onClick={() =>
                                  handleSelectRebaseChoice(key, 'proposal')
                                }
                                className="flex cursor-pointer items-center justify-between rounded-[10px] border px-3.5 py-2.5 text-left transition-colors"
                                style={
                                  chosen === 'proposal'
                                    ? {
                                        borderColor: 'var(--gr-emerald-border)',
                                        backgroundColor:
                                          'color-mix(in srgb, var(--gr-emerald) 10%, var(--bg-surface))',
                                        color: 'var(--gr-ink-1)',
                                      }
                                    : {
                                        borderColor: 'var(--gr-border-strong)',
                                        backgroundColor: 'transparent',
                                        color: 'var(--gr-ink-2)',
                                      }
                                }
                              >
                                <div className="space-y-0.5">
                                  <div className="text-[13px] font-medium text-[var(--gr-ink-2)]">
                                    采用新方案
                                  </div>
                                  <div className="gr-gb-nums text-[14.5px] font-semibold text-[var(--gr-ink-1)]">
                                    {conflict.proposalValue}
                                  </div>
                                </div>
                                {chosen === 'proposal' && (
                                  <Check className="h-4 w-4 shrink-0 text-[var(--gr-emerald)]" />
                                )}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <span className="gr-gb-nums text-[13px] text-[var(--gr-ink-2)]">
                      合并后将对齐至 {formatHumanVersion(rebasePreview.currentVersion)}（第{' '}
                      {workingProposal.proposalRevision + 1} 次修订）
                    </span>
                    <button
                      type="button"
                      onClick={handleApplyRebaseMerge}
                      className="inline-flex cursor-pointer items-center gap-2 rounded-[8px] bg-[var(--gr-cta-bg)] px-4 py-2 text-[14px] font-semibold text-[var(--gr-cta-fg)] transition-colors hover:bg-[var(--gr-cta-bg-hover)]"
                    >
                      <GitMerge className="h-4 w-4" />
                      应用合并并更新确认单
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
          className="flex items-center justify-between gap-2 rounded-[10px] border px-4 py-3 text-[13px] font-medium"
          style={{
            borderColor: 'var(--gr-emerald-border)',
            backgroundColor: 'color-mix(in srgb, var(--gr-emerald) 10%, var(--bg-surface))',
            color: 'var(--gr-emerald)',
          }}
        >
          <div className="flex items-center gap-2">
            <Check className="h-4 w-4 shrink-0" />
            <span>{rebaseNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setRebaseNotice(null)}
            aria-label="关闭合并提示"
            className="cursor-pointer rounded p-1 text-[var(--gr-emerald)] hover:bg-[var(--bg-surface)]"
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
          className="inline-flex flex-wrap items-center gap-1 rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-1"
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
                  'relative inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-[13px] font-medium transition-colors',
                  isActive
                    ? 'bg-[var(--bg-surface)] text-[var(--gr-ink-1)] shadow-xs'
                    : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]',
                )}
              >
                <span>{tab.label}</span>
                <span className="gr-gb-nums text-[13px] text-[var(--gr-ink-2)]">
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="gr-gb-nums flex flex-wrap items-center gap-4 text-[13px] font-medium text-[var(--gr-ink-2)]">
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-4 w-4 text-[var(--gr-ink-3)]" />
            已完成进度已锁定 {lockedCompletedCount} 项
          </span>
          <span>
            净时长变化 {netMinutesDelta > 0 ? `+${netMinutesDelta}` : netMinutesDelta}{' '}
            分钟
          </span>
        </div>
      </div>

      {/* >= 48px Breathable Comparison Rows (调整前 -> 调整后) */}
      <div className="overflow-hidden rounded-[12px] border border-[var(--gr-border)]">
        {filteredDiffs.length === 0 ? (
          <div className="px-4 py-10 text-center text-[14.5px] text-[var(--gr-ink-2)]">
            当前筛选分类下暂无变更记录。
          </div>
        ) : (
          <ul
            aria-label="变更明细列表"
            className="divide-y divide-[var(--gr-border)] bg-[var(--bg-surface)]"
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
                  className="flex min-h-[54px] flex-col justify-center gap-2 px-4 py-3 transition-colors hover:bg-[var(--bg-elevated)]"
                  style={
                    isRemove
                      ? {
                          backgroundColor:
                            'color-mix(in srgb, var(--gr-rose) 8%, var(--bg-surface))',
                        }
                      : undefined
                  }
                >
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                    {/* Left: Op Badge + Title + Lock Pill */}
                    <div className="flex min-w-[220px] flex-1 flex-wrap items-center gap-2.5">
                      <span
                        className="inline-flex shrink-0 items-center gap-1 rounded-md border px-2.5 py-0.5 text-[13px] font-medium"
                        style={opMeta.style}
                      >
                        <OpIcon className="h-3.5 w-3.5" />
                        {opMeta.label}
                      </span>

                      <span
                        className={cn(
                          'min-w-0 text-[14.5px] font-medium text-[var(--gr-ink-1)]',
                          isRemove && 'line-through text-[var(--gr-ink-2)]',
                        )}
                        title={diff.title}
                      >
                        {diff.title}
                      </span>

                      {diff.lockedKeep && (
                        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[13px] font-medium text-[var(--gr-ink-2)]">
                          <Lock className="h-3.5 w-3.5" />
                          已完成进度已锁定
                        </span>
                      )}
                    </div>

                    {/* Right: Inline 调整前 -> 调整后 Delta Chips + Stage */}
                    <div className="flex flex-wrap items-center gap-2 text-[13px]">
                      {isAdd && diff.newMinutes !== undefined && (
                        <span
                          className="gr-gb-nums rounded-md border px-2.5 py-0.5 text-[13px] font-medium"
                          style={{
                            borderColor: 'var(--gr-emerald-border)',
                            backgroundColor:
                              'color-mix(in srgb, var(--gr-emerald) 10%, var(--bg-surface))',
                            color: 'var(--gr-emerald)',
                          }}
                        >
                          +{diff.newMinutes} 分钟
                        </span>
                      )}
                      {isAdd && diff.newDueDate && (
                        <span className="gr-gb-nums rounded-md border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[13px] text-[var(--gr-ink-2)]">
                          截止 {formatDeltaDate(diff.newDueDate)}
                        </span>
                      )}

                      {diff.fieldChanges.map((fc, fcIdx) => (
                        <span
                          key={`${diff.taskId}-${fc.field}-${fcIdx}`}
                          className="gr-gb-nums inline-flex items-center gap-1.5 rounded-md border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[13px]"
                        >
                          <span className="text-[var(--gr-ink-2)]">{fc.label}</span>
                          <span className="text-[var(--gr-ink-2)] line-through">
                            {formatFieldValue(fc.before)}
                          </span>
                          <ArrowRight className="h-3.5 w-3.5 text-[var(--gr-accent)]" />
                          <span className="font-semibold text-[var(--gr-ink-1)]">
                            {formatFieldValue(fc.after)}
                          </span>
                        </span>
                      ))}

                      {isUpdate &&
                        !hasDueFieldChange &&
                        diff.oldDueDate &&
                        diff.newDueDate &&
                        diff.oldDueDate !== diff.newDueDate && (
                          <span className="gr-gb-nums inline-flex items-center gap-1.5 rounded-md border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[13px]">
                            <span className="text-[var(--gr-ink-2)] line-through">
                              {formatDeltaDate(diff.oldDueDate)}
                            </span>
                            <ArrowRight className="h-3.5 w-3.5 text-[var(--gr-accent)]" />
                            <span className="font-semibold text-[var(--gr-ink-1)]">
                              {formatDeltaDate(diff.newDueDate)}
                            </span>
                          </span>
                        )}

                      {isUpdate &&
                        !hasMinFieldChange &&
                        diff.oldMinutes !== undefined &&
                        diff.newMinutes !== undefined &&
                        diff.oldMinutes !== diff.newMinutes && (
                          <span className="gr-gb-nums inline-flex items-center gap-1.5 rounded-md border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[13px]">
                            <span className="text-[var(--gr-ink-2)] line-through">
                              {diff.oldMinutes}m
                            </span>
                            <ArrowRight className="h-3.5 w-3.5 text-[var(--gr-accent)]" />
                            <span className="font-semibold text-[var(--gr-ink-1)]">
                              {diff.newMinutes}m
                            </span>
                          </span>
                        )}

                      <span className="text-[13px] text-[var(--gr-ink-2)]">
                        {diff.stageTitle}
                      </span>
                    </div>
                  </div>

                  {/* Subtle Reason / Technical ID only when X-Ray open or non-KEEP */}
                  {(xray || (!diff.lockedKeep && diff.operation !== 'KEEP' && diff.reason)) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pl-1 text-[13px] text-[var(--gr-ink-2)]">
                      <span>{diff.reason}</span>
                      {xray && (
                        <span className="gr-gb-xray-badge gr-gb-nums shrink-0 rounded px-2 py-0.5 text-[13px]">
                          {diff.taskId}
                        </span>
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
          className="flex items-center justify-between gap-2 rounded-[10px] border px-4 py-3 text-[13px] font-medium"
          style={{
            borderColor: 'var(--gr-rose-border)',
            backgroundColor: 'color-mix(in srgb, var(--gr-rose) 9%, var(--bg-surface))',
            color: 'var(--gr-rose)',
          }}
        >
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>{confirmError}</span>
          </div>
          <button
            type="button"
            onClick={() => setConfirmError(null)}
            aria-label="关闭错误提示"
            className="cursor-pointer rounded p-1 text-[var(--gr-rose)] hover:bg-[var(--bg-surface)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Primary Confirm Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--gr-border)] pt-5">
        <p className="text-[14.5px] leading-[1.65] text-[var(--gr-ink-2)]">
          {isApplied
            ? `变更已原子生效并写入 ${formatHumanVersion(confirmResult?.currentVersion ?? liveVersion)}，可在历史版本时光机随时回溯。`
            : hasAnyBlock
              ? '存在未通过的安全规则，请先修复违规变更后再确认生效。'
              : rebasePreview
                ? '请先在上方完成并发冲突合并，再确认生效。'
                : `确认后将一次性更新排期并留存历史版本（创建于 ${dayjs(workingProposal.createdAt).format('MM-DD HH:mm')}）。`}
        </p>

        <div className="flex flex-wrap items-center gap-2.5">
          {isApplied ? (
            <>
              <span
                data-testid="vault-confirmed-pill"
                className="inline-flex items-center gap-2 rounded-[8px] border px-4 py-2.5 text-[14.5px] font-semibold"
                style={{
                  borderColor: 'var(--gr-emerald-border)',
                  backgroundColor:
                    'color-mix(in srgb, var(--gr-emerald) 4%, var(--bg-surface))',
                  color: 'var(--gr-emerald)',
                }}
              >
                <Check className="h-4 w-4" />
                已原子生效 · {formatHumanVersion(confirmResult?.currentVersion ?? liveVersion)}
              </span>
              {onNavigateTab && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('timeline')}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] px-4 py-2.5 text-[14px] font-medium text-[var(--gr-ink-1)] transition-colors hover:bg-[var(--gr-surface-hover)]"
                >
                  <History className="h-4 w-4" />
                  前往历史版本时光机
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              disabled={hasAnyBlock || isConfirming || Boolean(rebasePreview)}
              onClick={() => void executeConfirm()}
              className={cn(
                'inline-flex items-center gap-2 rounded-[8px] px-5 py-2.5 text-[14.5px] font-semibold transition-colors',
                hasAnyBlock || isConfirming || Boolean(rebasePreview)
                  ? 'cursor-not-allowed border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] text-[var(--gr-ink-2)]'
                  : 'cursor-pointer bg-[var(--gr-cta-bg)] text-[var(--gr-cta-fg)] hover:bg-[var(--gr-cta-bg-hover)]',
              )}
            >
              {isConfirming ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  正在生效…
                </>
              ) : hasAnyBlock ? (
                <>
                  <Lock className="h-4 w-4" />
                  确认并生效
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" />
                  确认并生效
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* 4-Stage Transaction Lock Breakdown (Revealed on Confirm OR X-Ray Open) */}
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
            aria-label="4 阶段安全落锁明细"
            className={cn(
              'p-5',
              xray
                ? 'gr-gb-xray-panel'
                : 'rounded-[12px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)]',
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--gr-border)] pb-3.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <Activity className="h-4 w-4 shrink-0 text-[var(--gr-accent)]" />
                <h3 className="text-[16px] font-semibold text-[var(--gr-ink-1)]">
                  4 阶段安全落锁明细
                </h3>
                {telemetry ? (
                  <span className="gr-gb-nums inline-flex items-center gap-1.5 rounded-md border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[13px] font-medium text-[var(--gr-ink-1)]">
                    {formatHumanVersion(telemetry.versionBefore)}
                    <ArrowRight className="h-3.5 w-3.5 text-[var(--gr-accent)]" />
                    {formatHumanVersion(telemetry.versionAfter)}
                  </span>
                ) : (
                  <span className="gr-gb-nums rounded-md border border-[var(--gr-border)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[13px] text-[var(--gr-ink-2)]">
                    待提交 · 基线 {formatHumanVersion(workingProposal.sourceVersion)}
                  </span>
                )}

                {confirmResult && telemetry && (
                  <span
                    className="gr-gb-nums rounded-full border px-2.5 py-0.5 text-[13px] font-medium"
                    style={
                      confirmResult.replayed || telemetry.replayed
                        ? {
                            borderColor: 'var(--gr-ai-border)',
                            backgroundColor:
                              'color-mix(in srgb, var(--gr-ai) 5%, var(--bg-surface))',
                            color: 'var(--gr-ai-hover)',
                          }
                        : {
                            borderColor: 'var(--gr-emerald-border)',
                            backgroundColor:
                              'color-mix(in srgb, var(--gr-emerald) 4%, var(--bg-surface))',
                            color: 'var(--gr-emerald)',
                          }
                    }
                  >
                    {confirmResult.replayed || telemetry.replayed
                      ? xray
                        ? '幂等防重命中 (replayed: true)'
                        : '幂等防重命中'
                      : xray
                        ? '首次原子生效 (replayed: false)'
                        : '首次原子生效'}
                  </span>
                )}

                {xray && telemetry && (
                  <span className="gr-gb-xray-badge gr-gb-nums rounded-md px-2.5 py-0.5 text-[13px]">
                    CAS {telemetry.versionBefore}→{telemetry.versionAfter}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {telemetry && (
                  <span className="gr-gb-nums text-[13px] font-semibold text-[var(--gr-ink-1)]">
                    总耗时 {totalTelemetryMs} ms
                  </span>
                )}
                {confirmResult && xray && (
                  <button
                    type="button"
                    disabled={isReplaying}
                    onClick={() => void handleReplayConfirm()}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[13px] font-medium text-[var(--gr-ink-1)] transition-colors hover:border-[var(--gr-ai)] disabled:cursor-not-allowed"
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
                className="gr-gb-telemetry-track h-3"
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
                      opacity: !telemetry ? 0.35 : stage.ms === 0 ? 0.25 : 1,
                    }}
                    className="gr-gb-telemetry-segment"
                  />
                ))}
              </div>

              {/* 4 Flat Hairline Columns */}
              <div className="mt-4 grid grid-cols-2 divide-y divide-[var(--gr-border)] rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-surface)] lg:grid-cols-4 lg:divide-x lg:divide-y-0">
                {telemetryStages.map((stage) => {
                  const StageIcon = stage.Icon;
                  return (
                    <div key={stage.step} className="space-y-1.5 p-3.5">
                      <div className="flex items-center justify-between gap-1 text-[13px]">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--gr-ink-1)]">
                          <StageIcon className="h-4 w-4 shrink-0 text-[var(--gr-ink-2)]" />
                          {stage.label}
                        </span>
                        <span className="gr-gb-nums text-[13px] text-[var(--gr-ink-2)]">
                          {telemetry
                            ? stage.ms === 0
                              ? '跳过'
                              : `${stage.pct}%`
                            : `#${stage.step}`}
                        </span>
                      </div>
                      <div className="gr-gb-nums text-[16px] font-semibold text-[var(--gr-ink-1)]">
                        {telemetry ? `${stage.ms ?? 0} ms` : '— ms'}
                      </div>
                      {xray && (
                        <div className="gr-gb-nums truncate text-[13px] text-[var(--gr-ink-2)]">
                          {stage.tech}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Technical Proof Row strictly in X-Ray Mode */}
            {xray && confirmResult && (
              <div className="gr-gb-nums mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-[var(--gr-border)] pt-3.5 text-[13px] text-[var(--gr-ink-2)]">
                <span className="inline-flex items-center gap-1.5">
                  <KeyRound className="h-4 w-4 text-[var(--gr-ai)]" />
                  Idempotency-Key:
                  <strong className="font-semibold text-[var(--gr-ink-1)]">
                    {confirmResult.idempotencyKey}
                  </strong>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Fingerprint className="h-4 w-4 text-[var(--gr-ai)]" />
                  Fingerprint:
                  <strong className="font-semibold text-[var(--gr-ink-1)]">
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
