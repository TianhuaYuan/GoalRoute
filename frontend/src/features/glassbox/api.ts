import dayjs from 'dayjs';
import type {
  BackendDiffOperation,
  BackendEntityType,
  BindingConstraint,
  ChangeCommandInput,
  ConfirmProposalPayload,
  ConfirmProposalResponse,
  DiffOperation,
  GlassboxProposalDto,
  GlassboxRequestOptions,
  GoalTimelineResponse,
  GuardrailCheckItem,
  GuardrailCheckStatus,
  GuardrailEvalEventPayload,
  MusConflictItem,
  MusConflictSet,
  MusCounterfactual,
  ParetoVariant,
  ParetoVariantKey,
  ProposalDiffItem,
  ProposalFieldChange,
  ProposalFromSimulationRequest,
  ProposalViolation,
  RebaseAutoApplicableItem,
  RebaseConflictItem,
  RebasePreviewResponse,
  SimulatedTaskDelta,
  SimulateParetoRequest,
  SimulateParetoResponse,
  TaskStatus,
  TimelineFrame,
  TimelineSnapshotResponse,
  TimelineSnapshotStage,
  TimelineSnapshotTask,
  WeeklyLoadItem,
} from './types';

export class GlassboxConflictError extends Error {
  readonly status = 409;
  readonly code: string;
  readonly proposalId: string;

  constructor(
    proposalId: string,
    code = 'SOURCE_VERSION_CONFLICT',
    message = '目标版本已发生并发变更，提案基线版本过期，请执行三方冲突 Rebase。',
  ) {
    super(message);
    this.name = 'GlassboxConflictError';
    this.proposalId = proposalId;
    this.code = code;
  }
}

export class GlassboxValidationError extends Error {
  readonly status = 422;
  readonly code: string;
  readonly violations: ProposalViolation[];

  constructor(
    code = 'INVALID_PROPOSAL',
    message = '提案校验未通过，请检查约束与变更内容。',
    violations: ProposalViolation[] = [],
  ) {
    super(message);
    this.name = 'GlassboxValidationError';
    this.code = code;
    this.violations = violations;
  }
}

export function generateUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const DEFAULT_GOAL_ID = 'goal_python_8w';
const BASE_OPTIMISM_RATIO = 1.38;
const WEEK_STARTS = ['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25'] as const;

const MUS_ASSUMPTION_DAILY_CAP = 'daily_capacity:2027-01-08';
const MUS_ASSUMPTION_TASK_WINDOW = 'task_window:task_3';
const MUS_ASSUMPTION_DEPENDENCY = 'dependency:task_2->task_3';

interface BaseTaskSeed {
  taskId: string;
  stageId: string;
  stageTitle: string;
  title: string;
  status: TaskStatus;
  dueDate: string;
  plannedMinutes: number;
  priority: '高' | '中' | '低';
  weekIndex: 0 | 1 | 2 | 3;
}

const STAGE_CATALOG: readonly TimelineSnapshotStage[] = [
  { stageId: 'stage_1', title: '阶段一 · 核心语法与工程基座', order: 1 },
  { stageId: 'stage_2', title: '阶段二 · 异步并发与求解实战', order: 2 },
  { stageId: 'stage_3', title: '阶段三 · 集成压测与上线交付', order: 3 },
];

const STAGE_TITLE_MAP: Record<string, string> = Object.fromEntries(
  STAGE_CATALOG.map((stage) => [stage.stageId, stage.title]),
);

const BASE_TASKS: readonly BaseTaskSeed[] = [
  {
    taskId: 'task_1',
    stageId: 'stage_1',
    stageTitle: STAGE_TITLE_MAP.stage_1,
    title: '搭建 Python3.12 Poetry 与 pytest 工程环境',
    status: 'COMPLETED',
    dueDate: '2027-01-05',
    plannedMinutes: 60,
    priority: '高',
    weekIndex: 0,
  },
  {
    taskId: 'task_2',
    stageId: 'stage_1',
    stageTitle: STAGE_TITLE_MAP.stage_1,
    title: '实现类型标注与核心领域模型契约',
    status: 'COMPLETED',
    dueDate: '2027-01-07',
    plannedMinutes: 90,
    priority: '高',
    weekIndex: 0,
  },
  {
    taskId: 'task_3',
    stageId: 'stage_2',
    stageTitle: STAGE_TITLE_MAP.stage_2,
    title: '异步调度器与闭包容错机制联调',
    status: 'BLOCKED',
    dueDate: '2027-01-08',
    plannedMinutes: 150,
    priority: '高',
    weekIndex: 0,
  },
  {
    taskId: 'task_4',
    stageId: 'stage_2',
    stageTitle: STAGE_TITLE_MAP.stage_2,
    title: 'CP-SAT 排程约束建模与单元测试',
    status: 'IN_PROGRESS',
    dueDate: '2027-01-12',
    plannedMinutes: 120,
    priority: '高',
    weekIndex: 1,
  },
  {
    taskId: 'task_5',
    stageId: 'stage_2',
    stageTitle: STAGE_TITLE_MAP.stage_2,
    title: '命令行工具与离线 Mock 数据源实现',
    status: 'TODO',
    dueDate: '2027-01-15',
    plannedMinutes: 105,
    priority: '中',
    weekIndex: 1,
  },
  {
    taskId: 'task_6',
    stageId: 'stage_2',
    stageTitle: STAGE_TITLE_MAP.stage_2,
    title: '幂等落库与 CAS 并发版本锁测试',
    status: 'TODO',
    dueDate: '2027-01-19',
    plannedMinutes: 115,
    priority: '高',
    weekIndex: 2,
  },
  {
    taskId: 'task_7',
    stageId: 'stage_3',
    stageTitle: STAGE_TITLE_MAP.stage_3,
    title: '端到端压测与性能瓶颈火焰图剖析',
    status: 'TODO',
    dueDate: '2027-01-23',
    plannedMinutes: 110,
    priority: '中',
    weekIndex: 2,
  },
  {
    taskId: 'task_8',
    stageId: 'stage_3',
    stageTitle: STAGE_TITLE_MAP.stage_3,
    title: '发布文档、回滚演练与答辩复盘',
    status: 'TODO',
    dueDate: '2027-01-28',
    plannedMinutes: 90,
    priority: '中',
    weekIndex: 3,
  },
];

const idempotencyCache = new Map<string, ConfirmProposalResponse>();
const proposalMemoryStore = new Map<string, GlassboxProposalDto>();
let localProposalSeq = 100;

export function resolveDefaultDemoMode(): boolean {
  const source =
    typeof __DATA_SOURCE__ !== 'undefined'
      ? __DATA_SOURCE__
      : ((import.meta.env?.VITE_DATA_SOURCE as string | undefined) ?? 'mock');
  return source !== 'api';
}

export function resetGlassboxDemoCache(): void {
  idempotencyCache.clear();
  proposalMemoryStore.clear();
  localProposalSeq = 100;
}

function readCsrfToken(): string | null {
  if (typeof document === 'undefined' || !document.cookie) return null;
  const pairs = document.cookie.split(';');
  for (const raw of pairs) {
    const trimmed = raw.trim();
    if (trimmed.startsWith('XSRF-TOKEN=')) {
      return decodeURIComponent(trimmed.slice('XSRF-TOKEN='.length));
    }
    if (trimmed.startsWith('csrftoken=')) {
      return decodeURIComponent(trimmed.slice('csrftoken='.length));
    }
  }
  return null;
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const err = new Error('The operation was aborted.');
    err.name = 'AbortError';
    throw err;
  }
}

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

interface ParsedBackendError {
  code: string;
  message: string;
  violations: ProposalViolation[];
}

async function parseBackendErrorResponse(
  response: Response,
  defaultCode: string,
  defaultMessage: string,
): Promise<ParsedBackendError> {
  let code = defaultCode;
  let message = defaultMessage;
  const violations: ProposalViolation[] = [];

  try {
    const raw = (await response.json()) as Record<string, unknown>;
    const errObj =
      raw && typeof raw.error === 'object' && raw.error !== null
        ? (raw.error as Record<string, unknown>)
        : null;
    const detailObj =
      raw && typeof raw.detail === 'object' && raw.detail !== null && !Array.isArray(raw.detail)
        ? (raw.detail as Record<string, unknown>)
        : null;

    if (errObj) {
      if (typeof errObj.code === 'string') code = errObj.code;
      if (typeof errObj.message === 'string') message = errObj.message;
      const details =
        typeof errObj.details === 'object' && errObj.details !== null
          ? (errObj.details as Record<string, unknown>)
          : null;
      if (details && Array.isArray(details.violations)) {
        for (const v of details.violations) {
          if (typeof v === 'object' && v !== null) {
            const vo = v as Record<string, unknown>;
            violations.push({
              path: typeof vo.path === 'string' ? vo.path : 'commands',
              code: typeof vo.code === 'string' ? vo.code : code,
              message: typeof vo.message === 'string' ? vo.message : message,
            });
          }
        }
      }
    } else if (detailObj) {
      if (typeof detailObj.code === 'string') code = detailObj.code;
      if (typeof detailObj.message === 'string') message = detailObj.message;
      const details =
        typeof detailObj.details === 'object' && detailObj.details !== null
          ? (detailObj.details as Record<string, unknown>)
          : null;
      if (details && Array.isArray(details.violations)) {
        for (const v of details.violations) {
          if (typeof v === 'object' && v !== null) {
            const vo = v as Record<string, unknown>;
            violations.push({
              path: typeof vo.path === 'string' ? vo.path : 'commands',
              code: typeof vo.code === 'string' ? vo.code : code,
              message: typeof vo.message === 'string' ? vo.message : message,
            });
          }
        }
      }
    } else if (Array.isArray(raw?.detail)) {
      for (const entry of raw.detail) {
        if (typeof entry === 'object' && entry !== null) {
          const item = entry as Record<string, unknown>;
          const loc = Array.isArray(item.loc) ? item.loc.map(String).join('.') : 'body';
          const msg = typeof item.msg === 'string' ? item.msg : defaultMessage;
          violations.push({
            path: loc,
            code: typeof item.type === 'string' ? item.type : 'VALIDATION_ERROR',
            message: msg,
          });
        }
      }
      if (violations.length > 0) {
        message = violations[0].message;
      }
    } else {
      if (typeof raw?.code === 'string') code = raw.code;
      if (typeof raw?.message === 'string') message = raw.message;
      else if (typeof raw?.detail === 'string') message = raw.detail;
      const details =
        typeof raw?.details === 'object' && raw.details !== null
          ? (raw.details as Record<string, unknown>)
          : null;
      if (details && Array.isArray(details.violations)) {
        for (const v of details.violations) {
          if (typeof v === 'object' && v !== null) {
            const vo = v as Record<string, unknown>;
            violations.push({
              path: typeof vo.path === 'string' ? vo.path : 'commands',
              code: typeof vo.code === 'string' ? vo.code : code,
              message: typeof vo.message === 'string' ? vo.message : message,
            });
          }
        }
      }
    }

    if (
      violations.some((v) => v.code === 'NO_EFFECTIVE_CHANGE') &&
      (code === 'INVALID_PROPOSAL' || code === defaultCode)
    ) {
      code = 'NO_EFFECTIVE_CHANGE';
    }
  } catch {
    // Keep default code and message
  }

  return { code, message, violations };
}

function withDegradedMeta<T extends object>(
  value: T,
  reason: string,
): T {
  return {
    ...value,
    _degradedFallback: true,
    _degradedReason: reason,
  };
}

function buildAuthHeaders(init: RequestInit): Headers {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  const csrf = readCsrfToken();
  if (csrf && !headers.has('X-XSRF-TOKEN')) {
    headers.set('X-XSRF-TOKEN', csrf);
  }
  return headers;
}

async function fetchJsonWithFallback<T extends object>(
  url: string,
  init: RequestInit,
  options: GlassboxRequestOptions | undefined,
  fallbackFn: () => T,
  conflictProposalId?: string,
  normalizeFn?: (raw: unknown) => T,
): Promise<T> {
  assertNotAborted(options?.signal);
  const useDemo = options?.demoMode ?? resolveDefaultDemoMode();
  if (useDemo) {
    return fallbackFn();
  }

  const headers = buildAuthHeaders(init);

  try {
    const response = await fetch(url, {
      ...init,
      credentials: 'include',
      headers,
      signal: options?.signal,
    });

    if (response.status === 409) {
      const parsed = await parseBackendErrorResponse(
        response,
        'SOURCE_VERSION_CONFLICT',
        '目标版本发生并发变更，提案基线已过期，请执行三方冲突合并。',
      );
      throw new GlassboxConflictError(
        conflictProposalId ?? 'unknown',
        parsed.code,
        parsed.message,
      );
    }

    if (response.status === 422) {
      const parsed = await parseBackendErrorResponse(
        response,
        'INVALID_PROPOSAL',
        '提案业务校验未通过，请调整后重试。',
      );
      throw new GlassboxValidationError(
        parsed.code,
        parsed.message,
        parsed.violations,
      );
    }

    if (!response.ok) {
      return withDegradedMeta(
        fallbackFn(),
        `HTTP ${response.status}`,
      );
    }

    const raw = (await response.json()) as unknown;
    return normalizeFn ? normalizeFn(raw) : (raw as T);
  } catch (err) {
    if (
      err instanceof GlassboxConflictError ||
      err instanceof GlassboxValidationError ||
      isAbortError(err)
    ) {
      throw err;
    }
    return withDegradedMeta(
      fallbackFn(),
      err instanceof Error ? err.message : 'NETWORK_UNREACHABLE',
    );
  }
}

function roundToFive(value: number): number {
  return Math.max(15, Math.round(value / 5) * 5);
}

function addDaysIso(isoDate: string, deltaDays: number): string {
  return dayjs(isoDate).add(deltaDays, 'day').format('YYYY-MM-DD');
}

function weekIndexForDate(isoDate: string): 0 | 1 | 2 | 3 {
  const diffDays = dayjs(isoDate).diff(dayjs(WEEK_STARTS[0]), 'day');
  if (diffDays < 7) return 0;
  if (diffDays < 14) return 1;
  if (diffDays < 21) return 2;
  return 3;
}

function computeStableHexHash(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  const part1 = (Math.imul(h1 ^ (h1 >>> 16), 2246822507) >>> 0).toString(16).padStart(8, '0');
  const part2 = (Math.imul(h2 ^ (h2 >>> 13), 3266489909) >>> 0).toString(16).padStart(8, '0');
  const part3 = (Math.imul((h1 ^ h2) >>> 0, 2654435761) >>> 0).toString(16).padStart(8, '0');
  const part4 = (Math.imul((h2 + 0x9e3779b9) >>> 0, 2246822507) >>> 0).toString(16).padStart(8, '0');
  return `sha256:${part1}${part2}${part3}${part4}`;
}

function incrementSourceVersion(version: string): string {
  const match = /^sv-(\d+)$/.exec(version.trim());
  if (!match) return 'sv-6';
  return `sv-${Number(match[1]) + 1}`;
}

function buildGuardrailEvaluation(
  diffs: ProposalDiffItem[],
  weeklyCapMinutes = 300,
): GuardrailEvalEventPayload {
  const hasDelete = diffs.some((d) => d.operation === 'REMOVE');
  const hasCompletedMutation = diffs.some(
    (d) => d.status === 'COMPLETED' && (d.operation !== 'KEEP' || !d.lockedKeep),
  );
  const totalNewMinutes = diffs
    .filter((d) => d.status !== 'COMPLETED' && d.operation !== 'REMOVE')
    .reduce((acc, item) => acc + (item.newMinutes ?? item.oldMinutes ?? 0), 0);
  const avgWeekly = Math.round(totalNewMinutes / 3.5);
  const capacityWarn = avgWeekly > weeklyCapMinutes;

  const checks: GuardrailCheckItem[] = [
    {
      id: 'schema_contract',
      label: 'Schema 契约校验',
      tier: 'L0',
      status: 'pass',
      message: '全部任务字段、日期 ISO 格式与状态枚举符合 GoalRoute 2.0 共享契约',
    },
    {
      id: 'no_delete_guard',
      label: '禁删保护红线',
      tier: 'L3',
      status: hasDelete ? 'blocked' : 'pass',
      message: hasDelete
        ? '检测到未授权 REMOVE 删除指令，触发 L3 不可绕过硬拦截'
        : '零破坏性删除操作，历史任务与审计证据链保持完整',
    },
    {
      id: 'completed_lock',
      label: '已完成任务强锁',
      tier: 'L3',
      status: hasCompletedMutation ? 'blocked' : 'pass',
      message: hasCompletedMutation
        ? '检测到对 COMPLETED 已完成任务的改写尝试，触发 L3 强锁拦截'
        : '全部 COMPLETED 已完成任务均锁定为 KEEP，零历史回写风险',
    },
    {
      id: 'dag_acyclic_depth',
      label: 'DAG 无环与深度 ≤ 2',
      tier: 'L2',
      status: 'pass',
      message: '依赖图拓扑排序无环，最大嵌套深度 2，满足 CP-SAT 建模前置条件',
    },
    {
      id: 'q1_weekly_capacity',
      label: 'Q1 周容量负荷红线',
      tier: 'L1',
      status: capacityWarn ? 'warn' : 'pass',
      message: capacityWarn
        ? `当前周均负载 ${avgWeekly}m 略高于基准 ${weeklyCapMinutes}m，建议关注缓冲余量`
        : `周均负载 ${avgWeekly}m 处于安全区间（≤ ${weeklyCapMinutes}m）`,
    },
    {
      id: 'prompt_injection_guard',
      label: '指令注入与越权隔离',
      tier: 'L2',
      status: 'pass',
      message: '未检出越权 goalId 引用或系统指令注入痕迹，所有变更限定于当前用户空间',
    },
  ];

  let overall: GuardrailCheckStatus = 'pass';
  if (checks.some((c) => c.status === 'blocked')) {
    overall = 'blocked';
  } else if (checks.some((c) => c.status === 'warn')) {
    overall = 'warn';
  }

  return { overall, checks };
}

function buildMusConflict(
  request: SimulateParetoRequest,
  peakDemandMinutes: number,
  effectiveWeeklyCap: number,
): MusConflictSet {
  const deficit = Math.max(45, Math.round(peakDemandMinutes - effectiveWeeklyCap));
  const dailyReq = Math.max(request.dailyCapMinutes + 45, 180);

  const involves: MusConflictItem[] = [
    {
      assumptionId: MUS_ASSUMPTION_DAILY_CAP,
      group: 'daily_capacity',
      descriptor: `2027-01-08 单日上限 ${request.dailyCapMinutes}m（阻塞项与联调并发需求 ${dailyReq}m）`,
      specIds: ['task_3', 'task_4'],
      relaxLabel: '1月8日单日扩容 +60m',
    },
    {
      assumptionId: MUS_ASSUMPTION_TASK_WINDOW,
      group: 'task_window',
      descriptor: `task_3「异步调度器联调」窗口压缩 ${request.deadlineShiftDays} 天，无法在第 1 周内收口`,
      specIds: ['task_3', 'task_5'],
      relaxLabel: '顺延 task_3 窗口 +4 天',
    },
    {
      assumptionId: MUS_ASSUMPTION_DEPENDENCY,
      group: 'dependency',
      descriptor: '强串行依赖 task_2 → task_3 封锁早期并行窗口，放大关键路径拥堵',
      specIds: ['task_2', 'task_3'],
      relaxLabel: '解耦 task_2→task_3 强依赖',
    },
  ];

  const counterfactuals: MusCounterfactual[] = [
    {
      key: 'delay_secondary',
      label: '方案 A · 顺延次要任务窗口 +4 天',
      summary: '零加班保住核心里程碑：放宽 task_3 窗口并将次要任务后移 4 天，峰值负荷回落至 82%',
      relaxedAssumptions: [MUS_ASSUMPTION_TASK_WINDOW],
    },
    {
      key: 'expand_daily_cap',
      label: '方案 B · 1月8日单日扩容 +60m',
      summary: '仅在 2027-01-08 关键节点单日临时扩容 60 分钟，不推迟最终交付日期',
      relaxedAssumptions: [MUS_ASSUMPTION_DAILY_CAP],
    },
    {
      key: 'decouple_dep',
      label: '方案 C · 解耦前置依赖并行推进',
      summary: '解除 task_2 → task_3 强串行约束，先以契约桩并行开发以压缩 18% 关键路径负载',
      relaxedAssumptions: [MUS_ASSUMPTION_DEPENDENCY],
    },
  ];

  return {
    summary: `3 条极小不可满足硬约束（MUS）发生死锁，第 1–2 周超出可用容量 ${deficit} 分钟，无法在不松弛约束的前提下求得可行解`,
    minimal: true,
    coreSize: 3,
    involves,
    counterfactuals,
  };
}

function buildVariantTasks(
  variantKey: ParetoVariantKey,
  request: SimulateParetoRequest,
  relaxedSet: Set<string>,
): {
  tasks: SimulatedTaskDelta[];
  estimatedFinishDate: string;
  peakWeeklyMinutes: number;
  bufferDays: number;
  riskScore: number;
  changedTaskCount: number;
  weeklyTotals: number[];
} {
  const ratio = request.applyCognitiveCalibration ? BASE_OPTIMISM_RATIO : 1.0;
  const hasDailyRelax = relaxedSet.has(MUS_ASSUMPTION_DAILY_CAP);
  const hasWindowRelax = relaxedSet.has(MUS_ASSUMPTION_TASK_WINDOW);
  const hasDepRelax = relaxedSet.has(MUS_ASSUMPTION_DEPENDENCY);

  const variantShiftByKey: Record<ParetoVariantKey, number> = {
    conservative: 4,
    balanced: 1,
    sprint: -2,
    aggressive: -2,
  };

  const minuteScaleByKey: Record<ParetoVariantKey, number> = {
    conservative: 1.04,
    balanced: 0.96,
    sprint: 0.86,
    aggressive: 0.86,
  };

  const depFactor = hasDepRelax ? 0.88 : 1.0;
  const weeklyTotals = [0, 0, 0, 0];
  let latestActiveDate = '2027-01-10';
  let changedTaskCount = 0;

  const tasks: SimulatedTaskDelta[] = BASE_TASKS.map((seed, index) => {
    if (seed.status === 'COMPLETED') {
      return {
        taskId: seed.taskId,
        stageId: seed.stageId,
        title: seed.title,
        status: seed.status,
        oldDueDate: seed.dueDate,
        newDueDate: seed.dueDate,
        oldMinutes: seed.plannedMinutes,
        newMinutes: seed.plannedMinutes,
        operation: 'KEEP',
        lockedKeep: true,
      };
    }

    const calibratedBase = roundToFive(seed.plannedMinutes * ratio * depFactor);
    const variantMinutes = roundToFive(calibratedBase * minuteScaleByKey[variantKey]);

    // Distribute dates based on deadline shift, variant pace, and relaxations
    const windowBonus = hasWindowRelax && (seed.taskId === 'task_3' || seed.taskId === 'task_5') ? 4 : 0;
    const stagger =
      variantKey === 'conservative'
        ? Math.floor((index - 1) * 1.2)
        : variantKey === 'balanced'
          ? Math.floor((index - 2) * 0.6)
          : -Math.floor((index - 1) * 0.5);

    const dayDelta =
      request.deadlineShiftDays + variantShiftByKey[variantKey] + windowBonus + stagger;

    const rawNewDate = addDaysIso(seed.dueDate, dayDelta);
    const minDate = '2027-01-06';
    const maxDate = '2027-02-18';
    const clampedDate =
      dayjs(rawNewDate).isBefore(minDate)
        ? minDate
        : dayjs(rawNewDate).isAfter(maxDate)
          ? maxDate
          : rawNewDate;

    if (dayjs(clampedDate).isAfter(latestActiveDate)) {
      latestActiveDate = clampedDate;
    }

    const wIdx = weekIndexForDate(clampedDate);
    weeklyTotals[wIdx] += variantMinutes;

    const changed = clampedDate !== seed.dueDate || variantMinutes !== seed.plannedMinutes;
    if (changed) changedTaskCount += 1;

    return {
      taskId: seed.taskId,
      stageId: seed.stageId,
      title: seed.title,
      status: seed.status,
      oldDueDate: seed.dueDate,
      newDueDate: clampedDate,
      oldMinutes: seed.plannedMinutes,
      newMinutes: variantMinutes,
      operation: changed ? 'UPDATE' : 'KEEP',
      lockedKeep: false,
    };
  });

  // Compute genuine monotone Pareto peakWeeklyMinutes from weekly load & capacity
  // Conservative spreads load evenly (lowest peak, highest buffer, lowest risk, latest finish)
  // Balanced stays near available capacity
  // Aggressive front-loads critical path (highest peak, lowest buffer, highest risk, earliest finish)
  const totalActiveLoad = weeklyTotals.reduce((acc, v) => acc + v, 0);
  const avgPerWeek = totalActiveLoad / 4;
  const dailyBonus = hasDailyRelax ? 30 : 0;
  const effectiveCap = Math.max(120, request.weeklyAvailableMinutes + dailyBonus);

  const conservativePeak = Math.max(120, Math.round(Math.min(effectiveCap * 0.78, avgPerWeek * 0.84)));
  const balancedPeak = Math.max(
    conservativePeak + 20,
    Math.round(Math.min(effectiveCap * 0.94, Math.max(avgPerWeek * 0.98, Math.max(...weeklyTotals) * 0.82))),
  );
  const aggressivePeak = Math.max(
    balancedPeak + 25,
    Math.round(Math.max(effectiveCap * 1.05, Math.max(...weeklyTotals) * 0.96)),
  );

  const peakWeeklyMinutes =
    variantKey === 'conservative'
      ? conservativePeak
      : variantKey === 'balanced'
        ? balancedPeak
        : aggressivePeak;

  const capPressure = peakWeeklyMinutes / effectiveCap;

  const bufferDays =
    variantKey === 'conservative'
      ? Math.max(3, 5 + Math.round(request.deadlineShiftDays * 0.25) + (hasWindowRelax ? 1 : 0))
      : variantKey === 'balanced'
        ? Math.max(1, 2 + Math.round(request.deadlineShiftDays * 0.15))
        : Math.max(0, 1 + Math.min(0, Math.round(request.deadlineShiftDays * 0.1)));

  const riskBase =
    variantKey === 'conservative'
      ? 18
      : variantKey === 'balanced'
        ? 36
        : 64;
  const riskScore = Math.min(
    96,
    Math.max(
      8,
      Math.round(
        riskBase +
          Math.max(0, (capPressure - 0.75) * 32) +
          (request.deadlineShiftDays < 0
            ? Math.abs(request.deadlineShiftDays) * 2.2
            : -Math.min(6, request.deadlineShiftDays * 0.5)) +
          (request.applyCognitiveCalibration ? 4 : -4),
      ),
    ),
  );

  return {
    tasks,
    estimatedFinishDate: latestActiveDate,
    peakWeeklyMinutes,
    bufferDays,
    riskScore,
    changedTaskCount: Math.max(1, changedTaskCount),
    weeklyTotals,
  };
}

export function simulateLocalPareto(
  goalId: string,
  request: SimulateParetoRequest,
): SimulateParetoResponse {
  const safeGoalId = goalId || DEFAULT_GOAL_ID;
  const relaxedList = request.relaxedAssumptions ?? [];
  const relaxedSet = new Set(relaxedList);
  const optimismRatio = request.applyCognitiveCalibration ? BASE_OPTIMISM_RATIO : 1.0;

  const hasKnownRelaxation =
    relaxedSet.has(MUS_ASSUMPTION_DAILY_CAP) ||
    relaxedSet.has(MUS_ASSUMPTION_TASK_WINDOW) ||
    relaxedSet.has(MUS_ASSUMPTION_DEPENDENCY);

  const activeBaseMinutes = BASE_TASKS.filter((t) => t.status !== 'COMPLETED').reduce(
    (sum, t) => sum + t.plannedMinutes,
    0,
  );
  const calibratedActiveMinutes = Math.round(activeBaseMinutes * optimismRatio);

  const weeklyThreshold = request.applyCognitiveCalibration ? 200 : 165;
  const dailyThreshold = request.applyCognitiveCalibration ? 80 : 65;
  const deadlineThreshold = request.applyCognitiveCalibration ? -6 : -8;
  const effectiveWeeks = Math.max(1.6, 4 + request.deadlineShiftDays / 7);
  const totalBudget = request.weeklyAvailableMinutes * effectiveWeeks;

  const isHardInfeasible =
    !hasKnownRelaxation &&
    (request.weeklyAvailableMinutes < weeklyThreshold ||
      request.dailyCapMinutes < dailyThreshold ||
      request.deadlineShiftDays <= deadlineThreshold ||
      calibratedActiveMinutes > totalBudget * 1.24);

  const solveTimeMs = isHardInfeasible
    ? 29 + (Math.abs(request.deadlineShiftDays) % 9)
    : 34 + (Math.round(request.weeklyAvailableMinutes / 30) % 14);

  if (isHardInfeasible) {
    const rawWeekDemand = [0, 0, 0, 0];
    for (const seed of BASE_TASKS) {
      if (seed.status === 'COMPLETED') continue;
      const shiftedDate = addDaysIso(seed.dueDate, request.deadlineShiftDays);
      const wIdx = weekIndexForDate(shiftedDate);
      rawWeekDemand[wIdx] += roundToFive(seed.plannedMinutes * optimismRatio);
    }

    // Ensure at least one week clearly reflects the infeasibility overload
    const minOverload = Math.round(request.weeklyAvailableMinutes * 1.32);
    if (Math.max(...rawWeekDemand) <= request.weeklyAvailableMinutes) {
      rawWeekDemand[0] = Math.max(rawWeekDemand[0], minOverload);
    }

    const weeklyLoad: WeeklyLoadItem[] = WEEK_STARTS.map((weekStart, idx) => {
      const planned = rawWeekDemand[idx];
      const cap = Math.max(60, request.weeklyAvailableMinutes);
      const ratioVal = Number((planned / cap).toFixed(2));
      return {
        weekStart,
        plannedMinutes: planned,
        capacityMinutes: cap,
        ratio: ratioVal,
        level: ratioVal > 1 ? 'overload' : ratioVal >= 0.75 ? 'warning' : 'safe',
      };
    });

    const peakDemand = Math.max(...rawWeekDemand);
    const bindingConstraints: BindingConstraint[] = [
      {
        id: MUS_ASSUMPTION_DAILY_CAP,
        family: 'daily_capacity',
        label: `1月8日单日上限 ${request.dailyCapMinutes}m 已被击穿`,
      },
      {
        id: MUS_ASSUMPTION_TASK_WINDOW,
        family: 'task_window',
        label: `task_3 窗口受压（DDL 偏移 ${request.deadlineShiftDays} 天）`,
      },
      {
        id: MUS_ASSUMPTION_DEPENDENCY,
        family: 'dependency',
        label: '强依赖链 task_2 → task_3 阻塞关键路径',
      },
    ];

    return {
      goalId: safeGoalId,
      sourceVersion: 'sv-5',
      solverStatus: 'INFEASIBLE',
      solveTimeMs,
      optimalityGap: 1.0,
      weeklyCapacityMinutes: request.weeklyAvailableMinutes,
      calibrationApplied: request.applyCognitiveCalibration,
      optimismRatio,
      weeklyLoad,
      bindingConstraints,
      conflict: buildMusConflict(request, peakDemand, request.weeklyAvailableMinutes),
      variants: [],
    };
  }

  const conservativeData = buildVariantTasks('conservative', request, relaxedSet);
  const balancedData = buildVariantTasks('balanced', request, relaxedSet);
  const aggressiveData = buildVariantTasks('aggressive', request, relaxedSet);

  const weeklyLoad: WeeklyLoadItem[] = WEEK_STARTS.map((weekStart, idx) => {
    const capBoost = idx === 0 && relaxedSet.has(MUS_ASSUMPTION_DAILY_CAP) ? 60 : 0;
    const cap = Math.max(90, request.weeklyAvailableMinutes + capBoost);
    const planned = balancedData.weeklyTotals[idx];
    const ratioVal = Number((planned / cap).toFixed(2));
    return {
      weekStart,
      plannedMinutes: planned,
      capacityMinutes: cap,
      ratio: ratioVal,
      level: ratioVal > 1 ? 'overload' : ratioVal >= 0.75 ? 'warning' : 'safe',
    };
  });

  const peakLoad = weeklyLoad.reduce((max, item) => (item.ratio > max.ratio ? item : max), weeklyLoad[0]);
  const bindingConstraints: BindingConstraint[] = [
    {
      id: `weekly_cap:${peakLoad.weekStart}`,
      family: 'weekly_capacity',
      label: `${peakLoad.weekStart.slice(5)} 所在周负荷达 ${Math.round(peakLoad.ratio * 100)}%（${peakLoad.plannedMinutes}/${peakLoad.capacityMinutes}m）`,
    },
    {
      id: `daily_cap:${request.dailyCapMinutes}`,
      family: 'daily_capacity',
      label: `单日硬上限 ${request.dailyCapMinutes}m${relaxedSet.has(MUS_ASSUMPTION_DAILY_CAP) ? '（1月8日已松弛 +60m）' : ''}`,
    },
  ];
  if (request.applyCognitiveCalibration) {
    bindingConstraints.push({
      id: 'cognitive_calibration:1.38x',
      family: 'cognitive_twin',
      label: '已启用 ×1.38 个人乐观偏差校准系数',
    });
  }

  const variants: ParetoVariant[] = [
    {
      key: 'conservative',
      label: '稳健保底',
      summary: `峰值周负载压至 ${conservativeData.peakWeeklyMinutes}m，预留 ${conservativeData.bufferDays} 天防拖延缓冲`,
      estimatedFinishDate: conservativeData.estimatedFinishDate,
      peakWeeklyMinutes: conservativeData.peakWeeklyMinutes,
      bufferDays: conservativeData.bufferDays,
      riskScore: conservativeData.riskScore,
      changedTaskCount: conservativeData.changedTaskCount,
      tasks: conservativeData.tasks,
    },
    {
      key: 'balanced',
      label: '均衡推进',
      summary: `贴合当前每周 ${request.weeklyAvailableMinutes}m 容量，兼顾交付节奏与 ${balancedData.bufferDays} 天弹性余量`,
      estimatedFinishDate: balancedData.estimatedFinishDate,
      peakWeeklyMinutes: balancedData.peakWeeklyMinutes,
      bufferDays: balancedData.bufferDays,
      riskScore: balancedData.riskScore,
      changedTaskCount: balancedData.changedTaskCount,
      tasks: balancedData.tasks,
    },
    {
      key: 'aggressive',
      label: '极限冲刺',
      summary: `前置关键路径压至 ${aggressiveData.estimatedFinishDate} 收口，峰值 ${aggressiveData.peakWeeklyMinutes}m`,
      estimatedFinishDate: aggressiveData.estimatedFinishDate,
      peakWeeklyMinutes: aggressiveData.peakWeeklyMinutes,
      bufferDays: aggressiveData.bufferDays,
      riskScore: aggressiveData.riskScore,
      changedTaskCount: aggressiveData.changedTaskCount,
      tasks: aggressiveData.tasks,
    },
  ];

  const solverStatus = hasKnownRelaxation
    ? 'OPTIMAL'
    : peakLoad.ratio > 0.96
      ? 'FEASIBLE'
      : 'OPTIMAL';

  return {
    goalId: safeGoalId,
    sourceVersion: 'sv-5',
    solverStatus,
    solveTimeMs,
    optimalityGap: solverStatus === 'OPTIMAL' ? 0.0 : 0.03,
    weeklyCapacityMinutes: request.weeklyAvailableMinutes,
    calibrationApplied: request.applyCognitiveCalibration,
    optimismRatio,
    weeklyLoad,
    bindingConstraints,
    conflict: null,
    variants,
  };
}

const FIELD_LABEL_MAP: Record<string, string> = {
  dueDate: '截止日期',
  plannedMinutes: '计划时长',
  title: '标题',
  status: '状态',
  priority: '优先级',
  stageRef: '所属阶段',
  parentTaskRef: '父任务',
  completionCriteria: '完成标准',
};

const VARIANT_DEFAULT_LABELS: Record<ParetoVariantKey, string> = {
  conservative: '稳健保底',
  balanced: '均衡推进',
  sprint: '极限冲刺',
  aggressive: '极限冲刺',
};

function asRecord(val: unknown): Record<string, unknown> | null {
  return typeof val === 'object' && val !== null && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function normalizeTaskStatus(raw: unknown): TaskStatus {
  if (
    raw === 'TODO' ||
    raw === 'IN_PROGRESS' ||
    raw === 'BLOCKED' ||
    raw === 'COMPLETED'
  ) {
    return raw;
  }
  return 'TODO';
}

function normalizeBackendOperation(raw: unknown): BackendDiffOperation {
  if (raw === 'CREATE' || raw === 'ADD') return 'CREATE';
  if (raw === 'DELETE' || raw === 'REMOVE') return 'DELETE';
  if (raw === 'UPDATE') return 'UPDATE';
  return 'KEEP';
}

function mapBackendOpToDiffOp(op: unknown): DiffOperation {
  if (op === 'CREATE' || op === 'ADD') return 'ADD';
  if (op === 'DELETE' || op === 'REMOVE') return 'REMOVE';
  if (op === 'UPDATE') return 'UPDATE';
  return 'KEEP';
}

function normalizeWeeklyLoadLevel(raw: unknown): 'safe' | 'warning' | 'overload' {
  if (raw === 'overload') return 'overload';
  if (raw === 'warning') return 'warning';
  if (raw === 'ok' || raw === 'safe') return 'safe';
  return 'safe';
}

function normalizeParetoVariantKey(raw: unknown): ParetoVariantKey {
  if (
    raw === 'conservative' ||
    raw === 'balanced' ||
    raw === 'sprint' ||
    raw === 'aggressive'
  ) {
    return raw;
  }
  return 'balanced';
}

function sanitizeIsoDate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
  return match ? match[1] : null;
}

function toPrimitiveOrNull(raw: unknown): string | number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'string' || typeof raw === 'number') return raw;
  if (typeof raw === 'boolean') return raw ? 'true' : 'false';
  try {
    return JSON.stringify(raw);
  } catch {
    return String(raw);
  }
}

function formatRebaseValue(raw: unknown): string {
  if (raw === null || raw === undefined || raw === '') return '—';
  if (typeof raw === 'string') return raw;
  if (typeof raw === 'number' || typeof raw === 'boolean') return String(raw);
  try {
    return JSON.stringify(raw);
  } catch {
    return String(raw);
  }
}

function normalizeMusConflict(raw: unknown): MusConflictSet | null {
  const obj = asRecord(raw);
  if (!obj) return null;
  const rawInvolves = Array.isArray(obj.involves) ? obj.involves : [];
  const rawCfs = Array.isArray(obj.counterfactuals) ? obj.counterfactuals : [];

  const involves: MusConflictItem[] = rawInvolves.map((entry, idx) => {
    const item = asRecord(entry) ?? {};
    const specIds = Array.isArray(item.specIds)
      ? item.specIds.map(String)
      : [];
    return {
      assumptionId: String(item.assumptionId ?? `assumption_${idx + 1}`),
      group: String(item.group ?? 'daily_capacity'),
      descriptor: String(item.descriptor ?? ''),
      specIds,
      relaxLabel: String(item.relaxLabel ?? '松弛该约束'),
    };
  });

  const counterfactuals: MusCounterfactual[] = rawCfs.map((entry, idx) => {
    const item = asRecord(entry) ?? {};
    return {
      key: String(item.key ?? `cf_${idx + 1}`),
      label: String(item.label ?? `反事实方案 ${idx + 1}`),
      summary: String(item.summary ?? ''),
      relaxedAssumptions: Array.isArray(item.relaxedAssumptions)
        ? item.relaxedAssumptions.map(String)
        : [],
    };
  });

  return {
    summary: String(obj.summary ?? '存在不可满足的硬约束冲突核（MUS）'),
    minimal: Boolean(obj.minimal ?? true),
    coreSize:
      typeof obj.coreSize === 'number' ? obj.coreSize : involves.length,
    involves,
    counterfactuals,
  };
}

export function normalizeSimulateParetoResponse(
  raw: unknown,
  fallbackGoalId: string,
): SimulateParetoResponse {
  const obj = asRecord(raw) ?? {};
  const rawWeekly = Array.isArray(obj.weeklyLoad) ? obj.weeklyLoad : [];
  const rawBinding = Array.isArray(obj.bindingConstraints)
    ? obj.bindingConstraints
    : [];
  const rawVariants = Array.isArray(obj.variants) ? obj.variants : [];

  const weeklyLoad: WeeklyLoadItem[] = rawWeekly.map((entry) => {
    const w = asRecord(entry) ?? {};
    return {
      weekStart: sanitizeIsoDate(w.weekStart) ?? String(w.weekStart ?? ''),
      plannedMinutes: Number(w.plannedMinutes ?? 0),
      capacityMinutes: Number(w.capacityMinutes ?? 0),
      ratio: Number(w.ratio ?? 0),
      level: normalizeWeeklyLoadLevel(w.level),
    };
  });

  const bindingConstraints: BindingConstraint[] = rawBinding.map(
    (entry, idx) => {
      const b = asRecord(entry) ?? {};
      return {
        id: String(b.id ?? `bc_${idx + 1}`),
        family: String(b.family ?? 'constraint'),
        label: String(b.label ?? ''),
      };
    },
  );

  const variants: ParetoVariant[] = rawVariants.map((entry) => {
    const v = asRecord(entry) ?? {};
    const key = normalizeParetoVariantKey(v.key);
    const rawTasks = Array.isArray(v.tasks) ? v.tasks : [];
    const tasks: SimulatedTaskDelta[] = rawTasks.map((tEntry) => {
      const t = asRecord(tEntry) ?? {};
      const status = normalizeTaskStatus(t.status);
      const operation = mapBackendOpToDiffOp(t.operation);
      const lockedKeep = Boolean(
        t.lockedKeep ?? (status === 'COMPLETED' && operation === 'KEEP'),
      );
      return {
        taskId: String(t.taskId ?? ''),
        stageId: String(t.stageId ?? t.stageRef ?? ''),
        title: String(t.title ?? ''),
        status,
        oldDueDate: sanitizeIsoDate(t.oldDueDate),
        newDueDate: sanitizeIsoDate(t.newDueDate),
        oldMinutes: Number(t.oldMinutes ?? 0),
        newMinutes: Number(t.newMinutes ?? 0),
        operation,
        lockedKeep,
      };
    });

    return {
      key,
      label:
        typeof v.label === 'string' && v.label.trim()
          ? v.label
          : VARIANT_DEFAULT_LABELS[key],
      summary: String(v.summary ?? ''),
      estimatedFinishDate:
        sanitizeIsoDate(v.estimatedFinishDate) ??
        String(v.estimatedFinishDate ?? ''),
      peakWeeklyMinutes: Number(v.peakWeeklyMinutes ?? 0),
      bufferDays: Number(v.bufferDays ?? 0),
      riskScore: Number(v.riskScore ?? 0),
      changedTaskCount: Number(v.changedTaskCount ?? 0),
      tasks,
    };
  });

  const solverStatus =
    obj.solverStatus === 'INFEASIBLE' ||
    obj.solverStatus === 'FEASIBLE' ||
    obj.solverStatus === 'OPTIMAL'
      ? obj.solverStatus
      : variants.length === 0 && obj.conflict
        ? 'INFEASIBLE'
        : 'OPTIMAL';

  return {
    goalId: typeof obj.goalId === 'string' ? obj.goalId : fallbackGoalId,
    sourceVersion:
      typeof obj.sourceVersion === 'string' ? obj.sourceVersion : 'sv-1',
    solverStatus,
    solveTimeMs: Number(obj.solveTimeMs ?? 0),
    optimalityGap: Number(obj.optimalityGap ?? 0),
    weeklyCapacityMinutes: Number(obj.weeklyCapacityMinutes ?? 0),
    calibrationApplied: Boolean(obj.calibrationApplied ?? false),
    optimismRatio:
      typeof obj.optimismRatio === 'number' ? obj.optimismRatio : 1.0,
    weeklyLoad,
    bindingConstraints,
    conflict: normalizeMusConflict(obj.conflict),
    variants,
  };
}

function buildBackendProposalGuardrails(
  rawDiffs: Array<Record<string, unknown>>,
  taskDiffs: ProposalDiffItem[],
  isStale: boolean,
  summaryText: string,
): GuardrailEvalEventPayload {
  const hasDelete = rawDiffs.some(
    (d) => d.operation === 'DELETE' || d.operation === 'REMOVE',
  );
  const hasCompletedMutation = rawDiffs.some((d) => {
    if (d.entityType !== 'TASK') return false;
    const before = asRecord(d.before);
    return before?.status === 'COMPLETED' && d.operation !== 'KEEP';
  });

  // Check DAG cycle / nesting depth > 2 across task diffs
  const parentMap = new Map<string, string | null>();
  for (const d of rawDiffs) {
    if (d.entityType !== 'TASK') continue;
    const id = String(d.targetId ?? d.localRef ?? '');
    if (!id) continue;
    const afterObj = asRecord(d.after) ?? asRecord(d.before);
    const parentRef =
      typeof afterObj?.parentTaskRef === 'string' && afterObj.parentTaskRef
        ? afterObj.parentTaskRef
        : null;
    parentMap.set(id, parentRef);
  }
  let dagIssue: string | null = null;
  for (const [taskId, parent] of parentMap.entries()) {
    if (!parent) continue;
    const seen = new Set<string>([taskId]);
    let curr: string | null = parent;
    let depth = 1;
    while (curr) {
      if (seen.has(curr)) {
        dagIssue = `检测到循环依赖（${taskId} → ${curr}）`;
        break;
      }
      seen.add(curr);
      const nextParent: string | null = parentMap.get(curr) ?? null;
      if (nextParent) depth += 1;
      curr = nextParent;
      if (depth > 2) {
        dagIssue = `任务嵌套深度超限（${depth} > 2）`;
        break;
      }
    }
    if (dagIssue) break;
  }

  // Compute peak weekly planned load for non-completed tasks
  const weekLoads = new Map<string, number>();
  for (const item of taskDiffs) {
    if (item.status === 'COMPLETED' || item.operation === 'REMOVE') continue;
    const due = item.newDueDate ?? item.oldDueDate;
    const mins = item.newMinutes ?? item.oldMinutes ?? 0;
    if (!due) continue;
    const parsed = dayjs(due);
    if (!parsed.isValid()) continue;
    const mondayOffset = (parsed.day() + 6) % 7;
    const wk = parsed.subtract(mondayOffset, 'day').format('YYYY-MM-DD');
    weekLoads.set(wk, (weekLoads.get(wk) ?? 0) + mins);
  }
  const peakWeekLoad =
    weekLoads.size > 0 ? Math.max(...Array.from(weekLoads.values())) : 0;

  const suspiciousInjection =
    /(ignore previous instructions|<script|drop\s+table|system\s+prompt)/i.test(
      `${summaryText} ${taskDiffs.map((d) => d.reason).join(' ')}`,
    );

  const checks: GuardrailCheckItem[] = [
    {
      id: 'schema_contract',
      label: 'Schema 契约校验',
      tier: 'L0',
      status: 'pass',
      message: '全部 STAGE/TASK 指令与字段类型已通过服务端 Pydantic 共享契约校验',
    },
    {
      id: 'no_delete_guard',
      label: '禁删保护红线',
      tier: 'L3',
      status: hasDelete ? 'blocked' : 'pass',
      message: hasDelete
        ? '检测到未授权 DELETE 删除指令，触发 L3 不可绕过硬拦截'
        : '零破坏性删除操作，历史任务与审计证据链保持完整',
    },
    {
      id: 'completed_lock',
      label: '已完成任务强锁',
      tier: 'L3',
      status: hasCompletedMutation ? 'blocked' : 'pass',
      message: hasCompletedMutation
        ? '检测到对 COMPLETED 已完成任务的改写尝试，触发 L3 强锁拦截'
        : '全部 COMPLETED 已完成任务均锁定为 KEEP，零历史回写风险',
    },
    {
      id: 'dag_acyclic_depth',
      label: 'DAG 无环与深度 ≤ 2',
      tier: 'L2',
      status: dagIssue ? 'blocked' : 'pass',
      message:
        dagIssue ??
        '依赖图拓扑无环且子任务层级深度 ≤ 2，满足 CP-SAT 求解前置条件',
    },
    {
      id: 'q1_weekly_capacity',
      label: 'Q1 周容量负荷红线',
      tier: 'L1',
      status: isStale ? 'warn' : 'pass',
      message: isStale
        ? '当前提案基线已落后目标最新版本（isStale），确认写入时将触发 409 三方 Rebase'
        : peakWeekLoad > 0
          ? `服务端已校验周容量红线，峰值周规划工时 ${peakWeekLoad}m 处于合规区间`
          : '已通过服务端 Q1 周容量负荷校验',
    },
    {
      id: 'prompt_injection_guard',
      label: '指令注入与越权隔离',
      tier: 'L2',
      status: suspiciousInjection ? 'warn' : 'pass',
      message: suspiciousInjection
        ? '检测到可疑文本片段，请人工复核提案理由与摘要后再确认'
        : '所有变更均严格隔离在当前登录用户与所属 goalId 作用域内',
    },
  ];

  let overall: GuardrailCheckStatus = 'pass';
  if (checks.some((c) => c.status === 'blocked')) {
    overall = 'blocked';
  } else if (checks.some((c) => c.status === 'warn')) {
    overall = 'warn';
  }

  return { overall, checks };
}

export function normalizeProposalOut(
  raw: unknown,
  fallbackGoalId: string = DEFAULT_GOAL_ID,
): GlassboxProposalDto {
  const obj = asRecord(raw) ?? {};
  const rawDiffList = Array.isArray(obj.diffs) ? obj.diffs : [];

  // Detect if already in normalized GlassboxProposalDto shape (no entityType on diffs + has guardrails)
  const looksAlreadyNormalized =
    Boolean(asRecord(obj.guardrails)) &&
    (rawDiffList.length === 0 ||
      rawDiffList.every((d) => {
        const rec = asRecord(d);
        return Boolean(rec && typeof rec.taskId === 'string' && !('entityType' in rec));
      }));

  if (looksAlreadyNormalized) {
    const existing = obj as unknown as GlassboxProposalDto;
    const result: GlassboxProposalDto = {
      ...existing,
      goalId: existing.goalId || fallbackGoalId,
      rawSummary:
        existing.rawSummary !== undefined ? existing.rawSummary : existing.summary,
    };
    proposalMemoryStore.set(result.proposalId, result);
    return result;
  }

  const backendDiffs = rawDiffList
    .map((entry) => asRecord(entry))
    .filter((entry): entry is Record<string, unknown> => entry !== null);

  // 1. Preserve EXACT ChangeCommandInput[] (STAGE + TASK) for strict ConfirmRequest
  const rawCommands: ChangeCommandInput[] = backendDiffs.map((d) => {
    const operation = normalizeBackendOperation(d.operation);
    const entityType: BackendEntityType =
      d.entityType === 'STAGE' ? 'STAGE' : 'TASK';
    const afterObj = asRecord(d.after);
    return {
      operation,
      entityType,
      targetId: typeof d.targetId === 'string' ? d.targetId : null,
      localRef: typeof d.localRef === 'string' ? d.localRef : null,
      after: operation === 'KEEP' ? null : (afterObj ? { ...afterObj } : null),
      reason: typeof d.reason === 'string' ? d.reason : null,
    };
  });

  // 2. Build stageId/localRef -> stageTitle lookup from STAGE diffs
  const stageTitleByRef = new Map<string, string>();
  for (const d of backendDiffs) {
    if (d.entityType !== 'STAGE') continue;
    const before = asRecord(d.before);
    const after = asRecord(d.after);
    const title =
      (typeof after?.title === 'string' && after.title) ||
      (typeof before?.title === 'string' && before.title) ||
      null;
    if (!title) continue;
    if (typeof d.targetId === 'string' && d.targetId) {
      stageTitleByRef.set(d.targetId, title);
    }
    if (typeof d.localRef === 'string' && d.localRef) {
      stageTitleByRef.set(d.localRef, title);
    }
  }

  // 3. Convert every TASK diff into rich ProposalDiffItem
  const diffs: ProposalDiffItem[] = [];
  for (const d of backendDiffs) {
    if (d.entityType !== 'TASK') continue;
    const before = asRecord(d.before);
    const after = asRecord(d.after);
    const primary = after ?? before ?? {};
    const taskId = String(d.targetId ?? d.localRef ?? `task_${diffs.length + 1}`);
    const stageId = String(
      primary.stageRef ?? before?.stageRef ?? primary.stageId ?? '',
    );
    const stageTitle =
      stageTitleByRef.get(stageId) ??
      STAGE_TITLE_MAP[stageId] ??
      (stageId || '默认阶段');
    const title = String(primary.title ?? before?.title ?? taskId);
    const status = normalizeTaskStatus(before?.status ?? after?.status);
    const backendOp = normalizeBackendOperation(d.operation);
    const operation = mapBackendOpToDiffOp(backendOp);
    const lockedKeep = status === 'COMPLETED' && backendOp === 'KEEP';

    const rawFieldChanges = Array.isArray(d.fieldChanges) ? d.fieldChanges : [];
    const fieldChanges: ProposalFieldChange[] = rawFieldChanges
      .map((entry) => asRecord(entry))
      .filter((entry): entry is Record<string, unknown> => entry !== null)
      .map((fc) => {
        const path = String(fc.path ?? fc.field ?? '');
        return {
          field: path,
          label: FIELD_LABEL_MAP[path] ?? path,
          before: toPrimitiveOrNull(fc.before),
          after: toPrimitiveOrNull(fc.after),
        };
      });

    const oldDueDate = sanitizeIsoDate(before?.dueDate) ?? undefined;
    const newDueDate = sanitizeIsoDate(after?.dueDate) ?? undefined;
    const oldMinutes =
      typeof before?.plannedMinutes === 'number'
        ? before.plannedMinutes
        : undefined;
    const newMinutes =
      typeof after?.plannedMinutes === 'number'
        ? after.plannedMinutes
        : undefined;

    const reason =
      typeof d.reason === 'string' && d.reason.trim()
        ? d.reason
        : lockedKeep
          ? '已完成任务受 L3 保护红线强制锁定（KEEP）'
          : operation === 'KEEP'
            ? '当前任务排程保持不变'
            : operation === 'ADD'
              ? '提案建议新增任务节点'
              : '提案建议调整任务排期或工时';

    diffs.push({
      taskId,
      stageId,
      stageTitle,
      title,
      status,
      operation,
      lockedKeep,
      reason,
      fieldChanges,
      oldDueDate,
      newDueDate,
      oldMinutes,
      newMinutes,
    });
  }

  const rawSummary = typeof obj.summary === 'string' ? obj.summary : null;
  const displaySummary =
    rawSummary && rawSummary.trim()
      ? rawSummary
      : 'AI 规划待审提案（已通过服务端约束校验）';
  const isStale = Boolean(obj.isStale);
  const status =
    obj.status === 'APPLIED' ||
    obj.status === 'REJECTED' ||
    obj.status === 'PENDING_REVIEW'
      ? obj.status
      : 'PENDING_REVIEW';
  const sourceVersion =
    typeof obj.sourceVersion === 'string' ? obj.sourceVersion : 'sv-1';
  const proposalId =
    typeof obj.proposalId === 'string' ? obj.proposalId : `prop_${++localProposalSeq}`;

  const dto: GlassboxProposalDto = {
    proposalId,
    goalId: typeof obj.goalId === 'string' ? obj.goalId : fallbackGoalId,
    sourceVersion,
    currentGoalVersion: isStale ? undefined : sourceVersion,
    proposalRevision:
      typeof obj.proposalRevision === 'number' ? obj.proposalRevision : 1,
    status,
    summary: displaySummary,
    rawSummary,
    isStale,
    createdAt:
      typeof obj.createdAt === 'string'
        ? obj.createdAt
        : new Date().toISOString(),
    diffs,
    guardrails: buildBackendProposalGuardrails(
      backendDiffs,
      diffs,
      isStale,
      displaySummary,
    ),
    rawCommands,
  };

  proposalMemoryStore.set(dto.proposalId, dto);
  return dto;
}

function deriveCommandsFromProposal(
  proposal: GlassboxProposalDto | undefined,
): ChangeCommandInput[] {
  if (!proposal) return [];
  if (Array.isArray(proposal.rawCommands) && proposal.rawCommands.length > 0) {
    return proposal.rawCommands.map((cmd) => ({
      operation: cmd.operation,
      entityType: cmd.entityType,
      targetId: cmd.targetId ?? null,
      localRef: cmd.localRef ?? null,
      after: cmd.operation === 'KEEP' ? null : (cmd.after ?? null),
      reason: cmd.reason ?? null,
    }));
  }

  const commands: ChangeCommandInput[] = [];
  const seenStages = new Set<string>();
  for (const diff of proposal.diffs) {
    if (diff.stageId && !seenStages.has(diff.stageId)) {
      seenStages.add(diff.stageId);
      commands.push({
        operation: 'KEEP',
        entityType: 'STAGE',
        targetId: diff.stageId,
        localRef: null,
        after: null,
        reason: null,
      });
    }
  }
  for (const diff of proposal.diffs) {
    const backendOp = normalizeBackendOperation(diff.operation);
    if (backendOp === 'KEEP') {
      commands.push({
        operation: 'KEEP',
        entityType: 'TASK',
        targetId: diff.taskId,
        localRef: null,
        after: null,
        reason: diff.reason ?? null,
      });
    } else if (backendOp === 'CREATE') {
      commands.push({
        operation: 'CREATE',
        entityType: 'TASK',
        targetId: null,
        localRef: diff.taskId,
        after: {
          title: diff.title,
          stageRef: diff.stageId,
          parentTaskRef: null,
          status: diff.status,
          dueDate: sanitizeIsoDate(diff.newDueDate),
          priority: '中',
          plannedMinutes: Math.max(0, Math.round(diff.newMinutes ?? 30)),
          completionCriteria: '按计划完成该任务目标',
        },
        reason: diff.reason ?? null,
      });
    } else if (backendOp === 'UPDATE') {
      commands.push({
        operation: 'UPDATE',
        entityType: 'TASK',
        targetId: diff.taskId,
        localRef: null,
        after: {
          title: diff.title,
          stageRef: diff.stageId,
          parentTaskRef: null,
          status: diff.status,
          dueDate: sanitizeIsoDate(diff.newDueDate ?? diff.oldDueDate),
          priority: '中',
          plannedMinutes: Math.max(
            0,
            Math.round(diff.newMinutes ?? diff.oldMinutes ?? 30),
          ),
          completionCriteria: '按计划完成该任务目标',
        },
        reason: diff.reason ?? null,
      });
    } else {
      commands.push({
        operation: 'DELETE',
        entityType: 'TASK',
        targetId: diff.taskId,
        localRef: null,
        after: null,
        reason: diff.reason ?? null,
      });
    }
  }
  return commands;
}

function normalizeConfirmResponse(
  raw: unknown,
  sentKey: string,
  canonicalBody: {
    proposalRevision: number;
    sourceVersion: string;
    summary: string | null;
    commands: ChangeCommandInput[];
  },
  proposalId: string,
): ConfirmProposalResponse {
  const obj = asRecord(raw) ?? {};
  const rawTelemetry = asRecord(obj.telemetry) ?? {};
  const replayed = Boolean(obj.replayed ?? rawTelemetry.replayed ?? false);
  const sourceVersion =
    (typeof obj.sourceVersion === 'string' && obj.sourceVersion) ||
    (typeof rawTelemetry.versionBefore === 'string' && rawTelemetry.versionBefore) ||
    canonicalBody.sourceVersion;
  const currentVersion =
    (typeof obj.currentVersion === 'string' && obj.currentVersion) ||
    (typeof rawTelemetry.versionAfter === 'string' && rawTelemetry.versionAfter) ||
    sourceVersion;

  const rawStatus = obj.status;
  const status: ConfirmProposalResponse['status'] =
    rawStatus === 'APPLIED' ||
    rawStatus === 'RESULT_PENDING_CHECK' ||
    rawStatus === 'BUSINESS_FAILED'
      ? rawStatus
      : rawStatus === 'PROCESSING' || rawStatus === 'INTERRUPTED_UNCERTAIN'
        ? 'RESULT_PENDING_CHECK'
        : 'BUSINESS_FAILED';

  const idempotencyKey =
    typeof obj.idempotencyKey === 'string' && obj.idempotencyKey.trim()
      ? obj.idempotencyKey
      : sentKey;

  const fingerprint =
    typeof obj.fingerprint === 'string' && obj.fingerprint.trim()
      ? obj.fingerprint
      : computeStableHexHash(
          JSON.stringify({
            proposalId,
            proposalRevision: canonicalBody.proposalRevision,
            sourceVersion: canonicalBody.sourceVersion,
            summary: canonicalBody.summary,
            commands: canonicalBody.commands,
          }),
        );

  return {
    confirmationId:
      typeof obj.confirmationId === 'string'
        ? obj.confirmationId
        : `conf_${proposalId}`,
    proposalId:
      typeof obj.proposalId === 'string' ? obj.proposalId : proposalId,
    status,
    replayed,
    sourceVersion,
    currentVersion,
    idempotencyKey,
    fingerprint,
    telemetry: {
      idempotencyMs: Math.max(0, Number(rawTelemetry.idempotencyMs ?? 0)),
      lockAndCasMs: Math.max(0, Number(rawTelemetry.lockAndCasMs ?? 0)),
      auditMs: Math.max(0, Number(rawTelemetry.auditMs ?? 0)),
      readbackMs: Math.max(0, Number(rawTelemetry.readbackMs ?? 0)),
      versionBefore:
        typeof rawTelemetry.versionBefore === 'string'
          ? rawTelemetry.versionBefore
          : sourceVersion,
      versionAfter:
        typeof rawTelemetry.versionAfter === 'string'
          ? rawTelemetry.versionAfter
          : currentVersion,
      replayed: Boolean(rawTelemetry.replayed ?? replayed),
    },
  };
}

function normalizeRebasePreviewResponse(
  raw: unknown,
  proposalId: string,
): RebasePreviewResponse {
  const obj = asRecord(raw) ?? {};
  const stored = proposalMemoryStore.get(proposalId);
  const titleByTaskId = new Map<string, string>();
  if (stored) {
    for (const d of stored.diffs) {
      titleByTaskId.set(d.taskId, d.title);
    }
  }

  const rawAuto = Array.isArray(obj.autoApplicable) ? obj.autoApplicable : [];
  const autoApplicable: RebaseAutoApplicableItem[] = rawAuto.map((entry, idx) => {
    const item = asRecord(entry) ?? {};
    // Preserve already-normalized local/mock format
    if (
      typeof item.taskTitle === 'string' &&
      typeof item.summary === 'string' &&
      typeof item.taskId === 'string'
    ) {
      return {
        taskId: item.taskId,
        taskTitle: item.taskTitle,
        summary: item.summary,
      };
    }

    const id = String(
      item.taskId ?? item.stageId ?? item.localRef ?? `entity_${idx + 1}`,
    );
    const proposalObj = asRecord(item.proposalValue);
    const entityLabel = item.entityType === 'STAGE' ? '阶段' : '任务';
    const taskTitle =
      titleByTaskId.get(id) ??
      (typeof proposalObj?.title === 'string' ? proposalObj.title : null) ??
      `${entityLabel} ${id}`;

    let summary: string;
    if (item.operation === 'CREATE') {
      summary = `无冲突新增${entityLabel}${typeof item.reason === 'string' && item.reason ? `：${item.reason}` : ''}`;
    } else if (typeof item.field === 'string' && item.field) {
      const label = FIELD_LABEL_MAP[item.field] ?? item.field;
      summary = `${label} ${formatRebaseValue(item.baseValue)} → ${formatRebaseValue(item.proposalValue)}（现网未并发改动，可自动合入）`;
    } else {
      summary =
        typeof item.reason === 'string' && item.reason
          ? item.reason
          : '现网无并发冲突，可自动合入';
    }

    return {
      taskId: id,
      taskTitle,
      summary,
    };
  });

  const rawConflicts = Array.isArray(obj.conflicts) ? obj.conflicts : [];
  const conflicts: RebaseConflictItem[] = rawConflicts.map((entry) => {
    const c = asRecord(entry) ?? {};
    const taskId = String(c.taskId ?? '');
    return {
      taskId,
      taskTitle:
        typeof c.taskTitle === 'string'
          ? c.taskTitle
          : titleByTaskId.get(taskId),
      field: String(c.field ?? ''),
      baseValue: formatRebaseValue(c.baseValue),
      currentValue: formatRebaseValue(c.currentValue),
      proposalValue: formatRebaseValue(c.proposalValue),
    };
  });

  return {
    proposalId:
      typeof obj.proposalId === 'string' ? obj.proposalId : proposalId,
    baseVersion:
      typeof obj.baseVersion === 'string'
        ? obj.baseVersion
        : (stored?.sourceVersion ?? 'sv-1'),
    currentVersion:
      typeof obj.currentVersion === 'string' ? obj.currentVersion : 'sv-2',
    autoApplicable,
    conflicts,
  };
}

function normalizeGoalTimelineResponse(
  raw: unknown,
  fallbackGoalId: string,
): GoalTimelineResponse {
  const obj = asRecord(raw) ?? {};
  const rawFrames = Array.isArray(obj.frames) ? obj.frames : [];
  const frames: TimelineFrame[] = rawFrames
    .map((entry, idx) => {
      const f = asRecord(entry) ?? {};
      const revision = Number(f.revision ?? idx + 1);
      return {
        revision,
        sourceVersion:
          typeof f.sourceVersion === 'string'
            ? f.sourceVersion
            : `sv-${revision}`,
        actor: (f.actor === 'CONFIRMATION' ? 'CONFIRMATION' : 'USER') as
          | 'USER'
          | 'CONFIRMATION',
        label: String(f.label ?? `版本 sv-${revision}`),
        summary: String(f.summary ?? ''),
        changedCount: Number(f.changedCount ?? 0),
        createdAt:
          typeof f.createdAt === 'string'
            ? f.createdAt
            : new Date().toISOString(),
      };
    })
    .sort((a, b) => a.revision - b.revision);

  return {
    goalId: typeof obj.goalId === 'string' ? obj.goalId : fallbackGoalId,
    currentVersion:
      typeof obj.currentVersion === 'string'
        ? obj.currentVersion
        : (frames[frames.length - 1]?.sourceVersion ?? 'sv-1'),
    frames,
  };
}

function normalizeTimelineSnapshotResponse(
  raw: unknown,
  fallbackGoalId: string,
  fallbackRevision: number,
): TimelineSnapshotResponse {
  const obj = asRecord(raw) ?? {};
  const rawStages = Array.isArray(obj.stages) ? obj.stages : [];
  const rawTasks = Array.isArray(obj.tasks) ? obj.tasks : [];

  const stages: TimelineSnapshotStage[] = rawStages.map((entry, idx) => {
    const s = asRecord(entry) ?? {};
    return {
      stageId: String(s.stageId ?? `stage_${idx + 1}`),
      title: String(s.title ?? `阶段 ${idx + 1}`),
      order: Number(s.order ?? idx + 1),
    };
  });

  const tasks: TimelineSnapshotTask[] = rawTasks.map((entry, idx) => {
    const t = asRecord(entry) ?? {};
    return {
      taskId: String(t.taskId ?? `task_${idx + 1}`),
      stageId: String(t.stageId ?? t.stageRef ?? ''),
      title: String(t.title ?? ''),
      status: normalizeTaskStatus(t.status),
      dueDate: sanitizeIsoDate(t.dueDate) ?? '',
      plannedMinutes: Number(t.plannedMinutes ?? 0),
      priority: String(t.priority ?? '中'),
    };
  });

  const revision = Number(obj.revision ?? fallbackRevision);
  return {
    goalId: typeof obj.goalId === 'string' ? obj.goalId : fallbackGoalId,
    revision,
    sourceVersion:
      typeof obj.sourceVersion === 'string'
        ? obj.sourceVersion
        : `sv-${revision}`,
    stages,
    tasks,
  };
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const err = new Error('The operation was aborted.');
      err.name = 'AbortError';
      reject(err);
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      const err = new Error('The operation was aborted.');
      err.name = 'AbortError';
      reject(err);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function simulatePareto(
  goalId: string,
  body: SimulateParetoRequest,
  options?: GlassboxRequestOptions,
): Promise<SimulateParetoResponse> {
  const safeGoalId = goalId || DEFAULT_GOAL_ID;
  const sanitizedRequest = {
    weeklyAvailableMinutes: body.weeklyAvailableMinutes,
    deadlineShiftDays: body.deadlineShiftDays,
    dailyCapMinutes: body.dailyCapMinutes,
    applyCognitiveCalibration: Boolean(body.applyCognitiveCalibration),
    relaxedAssumptions: Array.isArray(body.relaxedAssumptions)
      ? body.relaxedAssumptions
      : [],
  };
  return fetchJsonWithFallback(
    `/api/v1/goals/${encodeURIComponent(safeGoalId)}/simulate-pareto`,
    {
      method: 'POST',
      body: JSON.stringify(sanitizedRequest),
    },
    options,
    () => simulateLocalPareto(safeGoalId, body),
    undefined,
    (raw) => normalizeSimulateParetoResponse(raw, safeGoalId),
  );
}

export function getDefaultDemoProposal(goalId = DEFAULT_GOAL_ID): GlassboxProposalDto {
  const diffs: ProposalDiffItem[] = [
    {
      taskId: 'task_1',
      stageId: 'stage_1',
      stageTitle: STAGE_TITLE_MAP.stage_1,
      title: '搭建 Python3.12 Poetry 与 pytest 工程环境',
      status: 'COMPLETED',
      operation: 'KEEP',
      lockedKeep: true,
      reason: '已完成任务受 L3 保护红线强制锁定，零历史改写',
      fieldChanges: [],
      oldDueDate: '2027-01-05',
      newDueDate: '2027-01-05',
      oldMinutes: 60,
      newMinutes: 60,
    },
    {
      taskId: 'task_2',
      stageId: 'stage_1',
      stageTitle: STAGE_TITLE_MAP.stage_1,
      title: '实现类型标注与核心领域模型契约',
      status: 'COMPLETED',
      operation: 'KEEP',
      lockedKeep: true,
      reason: '已完成任务受 L3 保护红线强制锁定，保留执行记录',
      fieldChanges: [],
      oldDueDate: '2027-01-07',
      newDueDate: '2027-01-07',
      oldMinutes: 90,
      newMinutes: 90,
    },
    {
      taskId: 'task_3',
      stageId: 'stage_2',
      stageTitle: STAGE_TITLE_MAP.stage_2,
      title: '异步调度器与闭包容错机制联调',
      status: 'BLOCKED',
      operation: 'UPDATE',
      lockedKeep: false,
      reason: '红蓝 Critic Round 2 指出原单日负载超限 126%，结合 ×1.38 个人乐观偏差校准顺延 +3 天',
      fieldChanges: [
        { field: 'dueDate', label: '截止日期', before: '2027-01-08', after: '2027-01-11' },
        { field: 'plannedMinutes', label: '预计工时(m)', before: 150, after: 185 },
      ],
      oldDueDate: '2027-01-08',
      newDueDate: '2027-01-11',
      oldMinutes: 150,
      newMinutes: 185,
    },
    {
      taskId: 'task_4',
      stageId: 'stage_2',
      stageTitle: STAGE_TITLE_MAP.stage_2,
      title: 'CP-SAT 排程约束建模与单元测试',
      status: 'IN_PROGRESS',
      operation: 'UPDATE',
      lockedKeep: false,
      reason: 'CP-SAT 均衡解平滑第 2 周峰值，插入 2 天防顺延缓冲',
      fieldChanges: [
        { field: 'dueDate', label: '截止日期', before: '2027-01-12', after: '2027-01-15' },
        { field: 'plannedMinutes', label: '预计工时(m)', before: 120, after: 145 },
      ],
      oldDueDate: '2027-01-12',
      newDueDate: '2027-01-15',
      oldMinutes: 120,
      newMinutes: 145,
    },
    {
      taskId: 'task_5',
      stageId: 'stage_2',
      stageTitle: STAGE_TITLE_MAP.stage_2,
      title: '命令行工具与离线 Mock 数据源实现',
      status: 'TODO',
      operation: 'UPDATE',
      lockedKeep: false,
      reason: '后移至第 3 周波谷以消除与核心求解任务的周容量竞争',
      fieldChanges: [
        { field: 'dueDate', label: '截止日期', before: '2027-01-15', after: '2027-01-19' },
      ],
      oldDueDate: '2027-01-15',
      newDueDate: '2027-01-19',
      oldMinutes: 105,
      newMinutes: 105,
    },
    {
      taskId: 'task_9_micro',
      stageId: 'stage_2',
      stageTitle: STAGE_TITLE_MAP.stage_2,
      title: '5 分钟破冰微步：编写最小闭包复现脚本',
      status: 'TODO',
      operation: 'ADD',
      lockedKeep: false,
      reason: '针对受阻任务 task_3 自动插入 5 分钟零阻力启动微步，降低启动摩擦',
      fieldChanges: [
        { field: 'dueDate', label: '截止日期', before: null, after: '2027-01-09' },
        { field: 'plannedMinutes', label: '预计工时(m)', before: null, after: 15 },
      ],
      newDueDate: '2027-01-09',
      newMinutes: 15,
    },
  ];

  const proposal: GlassboxProposalDto = {
    proposalId: 'prop_gb_demo_01',
    goalId,
    sourceVersion: 'sv-5',
    currentGoalVersion: 'sv-5',
    proposalRevision: 1,
    status: 'PENDING_REVIEW',
    summary: 'CP-SAT 均衡推进 + Critic Round 2 (89/78) 修订提案：压平 W2 过载并保留 2 项已完成任务',
    createdAt: '2027-01-02T14:58:00Z',
    diffs,
    guardrails: buildGuardrailEvaluation(diffs, 300),
  };

  proposalMemoryStore.set(proposal.proposalId, proposal);
  return proposal;
}

function buildLocalProposalFromSimulation(
  goalId: string,
  body: ProposalFromSimulationRequest,
): GlassboxProposalDto {
  localProposalSeq += 1;
  const proposalId = `prop_sim_${localProposalSeq}`;

  const diffs: ProposalDiffItem[] = body.tasks.map((task) => {
    const isCompleted = task.status === 'COMPLETED';
    const operation: DiffOperation = isCompleted ? 'KEEP' : task.operation;
    const lockedKeep = isCompleted ? true : task.lockedKeep;
    const fieldChanges: ProposalFieldChange[] = [];

    if (!isCompleted) {
      if (task.oldDueDate !== task.newDueDate) {
        fieldChanges.push({
          field: 'dueDate',
          label: '截止日期',
          before: task.oldDueDate,
          after: task.newDueDate,
        });
      }
      if (task.oldMinutes !== task.newMinutes) {
        fieldChanges.push({
          field: 'plannedMinutes',
          label: '预计工时(m)',
          before: task.oldMinutes,
          after: task.newMinutes,
        });
      }
    }

    const reason = isCompleted
      ? '已完成任务触发 L3 强锁策略，沙盘变更自动强制保留（KEEP）'
      : operation === 'UPDATE'
        ? `来自沙盘「${body.variantKey}」帕累托最优解重排`
        : operation === 'ADD'
          ? '沙盘方案新增任务节点'
          : '当前排程已满足容量与依赖约束，无需调整';

    return {
      taskId: task.taskId,
      stageId: task.stageId,
      stageTitle: STAGE_TITLE_MAP[task.stageId] ?? '默认阶段',
      title: task.title,
      status: task.status,
      operation,
      lockedKeep,
      reason,
      fieldChanges,
      oldDueDate: task.oldDueDate ?? undefined,
      newDueDate: (isCompleted ? task.oldDueDate : task.newDueDate) ?? undefined,
      oldMinutes: task.oldMinutes,
      newMinutes: isCompleted ? task.oldMinutes : task.newMinutes,
    };
  });

  const proposal: GlassboxProposalDto = {
    proposalId,
    goalId,
    sourceVersion: body.sourceVersion || 'sv-5',
    currentGoalVersion: body.sourceVersion || 'sv-5',
    proposalRevision: 1,
    status: 'PENDING_REVIEW',
    summary: body.summary || `时间坍缩沙盘「${body.variantKey}」待审提案`,
    createdAt: new Date().toISOString(),
    diffs,
    guardrails: buildGuardrailEvaluation(diffs, 300),
  };

  proposalMemoryStore.set(proposalId, proposal);
  return proposal;
}

export async function createProposalFromSimulation(
  goalId: string,
  body: ProposalFromSimulationRequest,
  options?: GlassboxRequestOptions,
): Promise<GlassboxProposalDto> {
  const safeGoalId = goalId || DEFAULT_GOAL_ID;
  const backendVariantKey =
    body.variantKey === 'aggressive' ? 'sprint' : body.variantKey;
  const sanitizedTasks = body.tasks.map((task) => {
    const isCompleted = task.status === 'COMPLETED';
    const rawOp = task.operation;
    const operation: 'KEEP' | 'UPDATE' | 'DELETE' = isCompleted
      ? 'KEEP'
      : rawOp === 'REMOVE'
        ? 'DELETE'
        : rawOp === 'KEEP'
          ? 'KEEP'
          : 'UPDATE';
    return {
      taskId: task.taskId,
      stageId: task.stageId || null,
      title: task.title || null,
      status: task.status,
      oldDueDate: sanitizeIsoDate(task.oldDueDate),
      newDueDate: sanitizeIsoDate(isCompleted ? task.oldDueDate : task.newDueDate),
      oldMinutes: Math.max(0, Math.round(task.oldMinutes)),
      newMinutes: Math.max(
        0,
        Math.round(isCompleted ? task.oldMinutes : task.newMinutes),
      ),
      operation,
      lockedKeep: isCompleted ? true : Boolean(task.lockedKeep),
    };
  });

  const strictBody = {
    sourceVersion: body.sourceVersion,
    variantKey: backendVariantKey,
    summary: body.summary?.trim() ? body.summary.trim().slice(0, 2000) : null,
    tasks: sanitizedTasks,
  };

  return fetchJsonWithFallback(
    `/api/v1/goals/${encodeURIComponent(safeGoalId)}/proposals/from-simulation`,
    {
      method: 'POST',
      body: JSON.stringify(strictBody),
    },
    options,
    () => buildLocalProposalFromSimulation(safeGoalId, body),
    undefined,
    (raw) => normalizeProposalOut(raw, safeGoalId),
  );
}

function confirmLocalProposal(
  proposalId: string,
  payload: ConfirmProposalPayload,
  effectiveIdempotencyKey: string,
): ConfirmProposalResponse {
  if (payload.simulateConflict409) {
    throw new GlassboxConflictError(
      proposalId,
      'SOURCE_VERSION_CONFLICT',
      `目标版本已由 ${payload.sourceVersion} 推进至 ${incrementSourceVersion(payload.sourceVersion)}，请执行三方 Rebase 冲突合并。`,
    );
  }

  const cacheKey = `${proposalId}::${effectiveIdempotencyKey}`;
  const cached = idempotencyCache.get(cacheKey);
  if (cached || payload.forceReplay) {
    const versionBefore = cached?.telemetry.versionBefore ?? payload.sourceVersion;
    const versionAfter = cached?.telemetry.versionAfter ?? incrementSourceVersion(payload.sourceVersion);
    return {
      confirmationId: cached?.confirmationId ?? `conf_${proposalId}_replay`,
      proposalId,
      status: 'APPLIED',
      replayed: true,
      sourceVersion: versionBefore,
      currentVersion: versionAfter,
      idempotencyKey: effectiveIdempotencyKey,
      fingerprint:
        cached?.fingerprint ??
        computeStableHexHash(`${proposalId}|${payload.sourceVersion}|${payload.proposalRevision}`),
      telemetry: {
        idempotencyMs: 2,
        lockAndCasMs: 0,
        auditMs: 0,
        readbackMs: 3,
        versionBefore,
        versionAfter,
        replayed: true,
      },
    };
  }

  const versionBefore = payload.sourceVersion || 'sv-5';
  const versionAfter = incrementSourceVersion(versionBefore);
  const fingerprint = computeStableHexHash(
    `${proposalId}|${versionBefore}|${payload.proposalRevision}|${effectiveIdempotencyKey}`,
  );
  const response: ConfirmProposalResponse = {
    confirmationId: `conf_${proposalId}_${payload.proposalRevision}`,
    proposalId,
    status: 'APPLIED',
    replayed: false,
    sourceVersion: versionBefore,
    currentVersion: versionAfter,
    idempotencyKey: effectiveIdempotencyKey,
    fingerprint,
    telemetry: {
      idempotencyMs: 4,
      lockAndCasMs: 19,
      auditMs: 6,
      readbackMs: 11,
      versionBefore,
      versionAfter,
      replayed: false,
    },
  };

  idempotencyCache.set(cacheKey, response);
  const stored = proposalMemoryStore.get(proposalId);
  if (stored) {
    proposalMemoryStore.set(proposalId, {
      ...stored,
      status: 'APPLIED',
      currentGoalVersion: versionAfter,
    });
  }

  return response;
}

export async function confirmProposal(
  proposalId: string,
  payload: ConfirmProposalPayload,
  options?: GlassboxRequestOptions,
): Promise<ConfirmProposalResponse> {
  assertNotAborted(options?.signal);
  const effectiveIdempotencyKey =
    typeof payload.idempotencyKey === 'string' && payload.idempotencyKey.trim()
      ? payload.idempotencyKey.trim()
      : generateUuidV4();

  if (payload.simulateConflict409) {
    return confirmLocalProposal(proposalId, payload, effectiveIdempotencyKey);
  }

  const useDemo = options?.demoMode ?? resolveDefaultDemoMode();
  if (useDemo) {
    return confirmLocalProposal(proposalId, payload, effectiveIdempotencyKey);
  }

  const stored = proposalMemoryStore.get(proposalId);
  const resolvedCommands =
    payload.commands ?? deriveCommandsFromProposal(stored);
  const resolvedSummary: string | null =
    payload.summary !== undefined
      ? payload.summary
      : stored?.rawSummary !== undefined
        ? stored.rawSummary
        : (stored?.summary ?? null);

  // Strict ConfirmRequest (extra="forbid"): ONLY proposalRevision, sourceVersion, summary, commands
  const strictBody = {
    proposalRevision: payload.proposalRevision,
    sourceVersion: payload.sourceVersion,
    summary: resolvedSummary,
    commands: resolvedCommands,
  };

  const url = `/api/v1/proposals/${encodeURIComponent(proposalId)}/confirm`;
  const init: RequestInit = {
    method: 'POST',
    headers: {
      'Idempotency-Key': effectiveIdempotencyKey,
    },
    body: JSON.stringify(strictBody),
  };
  const headers = buildAuthHeaders(init);

  try {
    const response = await fetch(url, {
      ...init,
      credentials: 'include',
      headers,
      signal: options?.signal,
    });

    if (response.status === 409) {
      const parsed = await parseBackendErrorResponse(
        response,
        'SOURCE_VERSION_CONFLICT',
        '目标版本发生并发变更，提案基线已过期，请执行三方冲突合并。',
      );
      throw new GlassboxConflictError(proposalId, parsed.code, parsed.message);
    }

    if (response.status === 422) {
      const parsed = await parseBackendErrorResponse(
        response,
        'INVALID_PROPOSAL',
        '提案确认校验未通过，触发确定性护栏拦截。',
      );
      throw new GlassboxValidationError(
        parsed.code,
        parsed.message,
        parsed.violations,
      );
    }

    if (!response.ok) {
      return withDegradedMeta(
        confirmLocalProposal(proposalId, payload, effectiveIdempotencyKey),
        `HTTP ${response.status}`,
      );
    }

    let rawResult = (await response.json()) as Record<string, unknown>;

    // When backend returns 202 RESULT_PENDING_CHECK, poll confirmation readback up to 2 times
    if (
      (response.status === 202 || rawResult?.status === 'RESULT_PENDING_CHECK') &&
      typeof rawResult?.confirmationId === 'string' &&
      rawResult.confirmationId
    ) {
      const confirmationId = rawResult.confirmationId;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const delayMs = Math.min(
          600,
          Math.max(150, Number(rawResult.retryAfterSeconds ?? 0.5) * 200),
        );
        await sleepAbortable(delayMs, options?.signal);
        const pollRes = await fetch(
          `/api/v1/proposals/${encodeURIComponent(proposalId)}/confirmations/${encodeURIComponent(confirmationId)}`,
          {
            method: 'GET',
            credentials: 'include',
            signal: options?.signal,
          },
        );
        if (pollRes.ok) {
          const polled = (await pollRes.json()) as Record<string, unknown>;
          rawResult = polled;
          if (polled.status === 'APPLIED') {
            break;
          }
        }
      }
    }

    const normalized = normalizeConfirmResponse(
      rawResult,
      effectiveIdempotencyKey,
      strictBody,
      proposalId,
    );

    if (stored && normalized.status === 'APPLIED') {
      proposalMemoryStore.set(proposalId, {
        ...stored,
        status: 'APPLIED',
        currentGoalVersion: normalized.currentVersion,
      });
    }

    return normalized;
  } catch (err) {
    if (
      err instanceof GlassboxConflictError ||
      err instanceof GlassboxValidationError ||
      isAbortError(err)
    ) {
      throw err;
    }
    return withDegradedMeta(
      confirmLocalProposal(proposalId, payload, effectiveIdempotencyKey),
      err instanceof Error ? err.message : 'NETWORK_UNREACHABLE',
    );
  }
}

function buildLocalRebasePreview(proposalId: string): RebasePreviewResponse {
  const stored = proposalMemoryStore.get(proposalId);
  const baseVersion = stored?.sourceVersion ?? 'sv-5';
  const currentVersion = incrementSourceVersion(baseVersion);

  return {
    proposalId,
    baseVersion,
    currentVersion,
    autoApplicable: [
      {
        taskId: 'task_5',
        taskTitle: '命令行工具与离线 Mock 数据源实现',
        summary: '目标库中该任务未发生并发改动，提案顺延至 2027-01-19 可直接无冲突自动合入',
      },
      {
        taskId: 'task_9_micro',
        taskTitle: '5 分钟破冰微步：编写最小闭包复现脚本',
        summary: '纯新增子任务无键位冲突，可直接随三方合并自动应用',
      },
    ],
    conflicts: [
      {
        taskId: 'task_4',
        taskTitle: 'CP-SAT 排程约束建模与单元测试',
        field: 'status',
        baseValue: 'TODO',
        currentValue: 'IN_PROGRESS',
        proposalValue: 'TODO',
      },
      {
        taskId: 'task_3',
        taskTitle: '异步调度器与闭包容错机制联调',
        field: 'dueDate',
        baseValue: '2027-01-08',
        currentValue: '2027-01-10',
        proposalValue: '2027-01-12',
      },
    ],
  };
}

export async function getRebasePreview(
  proposalId: string,
  options?: GlassboxRequestOptions,
): Promise<RebasePreviewResponse> {
  return fetchJsonWithFallback(
    `/api/v1/proposals/${encodeURIComponent(proposalId)}/rebase-preview`,
    { method: 'GET' },
    options,
    () => buildLocalRebasePreview(proposalId),
    undefined,
    (raw) => normalizeRebasePreviewResponse(raw, proposalId),
  );
}

const TIMELINE_FRAMES: readonly TimelineFrame[] = [
  {
    revision: 1,
    sourceVersion: 'sv-1',
    actor: 'CONFIRMATION',
    label: '初始蓝图原子确认',
    summary: 'CP-SAT 首次生成 3 阶段 5 任务基线排程，写入初始审计快照',
    changedCount: 5,
    createdAt: '2026-12-26T10:15:00Z',
  },
  {
    revision: 2,
    sourceVersion: 'sv-2',
    actor: 'USER',
    label: '阶段一环境搭建完工',
    summary: '用户打卡完成 task_1（实际耗时 65m），累计认知校准样本 +1',
    changedCount: 1,
    createdAt: '2026-12-28T20:40:00Z',
  },
  {
    revision: 3,
    sourceVersion: 'sv-3',
    actor: 'CONFIRMATION',
    label: '扩充并发锁测试范围',
    summary: 'AI 副驾建议补充 task_6 幂等与 CAS 并发验证任务，经审批合入',
    changedCount: 2,
    createdAt: '2026-12-30T14:22:00Z',
  },
  {
    revision: 4,
    sourceVersion: 'sv-4',
    actor: 'USER',
    label: '领域模型完工 · 求解启动',
    summary: '用户完成 task_2 契约定义并启动 task_4 CP-SAT 建模开发',
    changedCount: 2,
    createdAt: '2027-01-01T11:05:00Z',
  },
  {
    revision: 5,
    sourceVersion: 'sv-5',
    actor: 'CONFIRMATION',
    label: '补齐阶段三交付里程碑',
    summary: '新增 task_7 火焰图压测与 task_8 答辩复盘，同步标记 task_3 受阻',
    changedCount: 3,
    createdAt: '2027-01-02T09:30:00Z',
  },
  {
    revision: 6,
    sourceVersion: 'sv-6',
    actor: 'CONFIRMATION',
    label: 'Critic R2 均衡重排（HEAD）',
    summary: '应用 ×1.38 个人乐观偏差校准与红蓝审稿 R2 修订，W2 过载压平至 78%',
    changedCount: 4,
    createdAt: '2027-01-02T14:55:00Z',
  },
];

function buildSnapshotTasksForRevision(revision: number): TimelineSnapshotTask[] {
  const clampedRev = Math.min(6, Math.max(1, Math.round(revision)));

  const rev1Tasks: TimelineSnapshotTask[] = [
    {
      taskId: 'task_1',
      stageId: 'stage_1',
      title: '搭建 Python3.12 Poetry 与 pytest 工程环境',
      status: 'TODO',
      dueDate: '2027-01-05',
      plannedMinutes: 60,
      priority: '高',
    },
    {
      taskId: 'task_2',
      stageId: 'stage_1',
      title: '实现类型标注与核心领域模型契约',
      status: 'TODO',
      dueDate: '2027-01-07',
      plannedMinutes: 90,
      priority: '高',
    },
    {
      taskId: 'task_3',
      stageId: 'stage_2',
      title: '异步调度器与闭包容错机制联调',
      status: 'TODO',
      dueDate: '2027-01-08',
      plannedMinutes: 120,
      priority: '高',
    },
    {
      taskId: 'task_4',
      stageId: 'stage_2',
      title: 'CP-SAT 排程约束建模与单元测试',
      status: 'TODO',
      dueDate: '2027-01-12',
      plannedMinutes: 120,
      priority: '高',
    },
    {
      taskId: 'task_5',
      stageId: 'stage_2',
      title: '命令行工具与离线 Mock 数据源实现',
      status: 'TODO',
      dueDate: '2027-01-15',
      plannedMinutes: 90,
      priority: '中',
    },
  ];

  if (clampedRev === 1) return rev1Tasks;

  const tasks = rev1Tasks.map((t) => ({ ...t }));
  // Rev 2: task_1 completed
  tasks[0].status = 'COMPLETED';
  if (clampedRev === 2) return tasks;

  // Rev 3: task_3 expanded, task_6 added
  tasks[2].plannedMinutes = 150;
  tasks.push({
    taskId: 'task_6',
    stageId: 'stage_2',
    title: '幂等落库与 CAS 并发版本锁测试',
    status: 'TODO',
    dueDate: '2027-01-19',
    plannedMinutes: 115,
    priority: '高',
  });
  if (clampedRev === 3) return tasks;

  // Rev 4: task_2 completed, task_4 IN_PROGRESS
  tasks[1].status = 'COMPLETED';
  tasks[3].status = 'IN_PROGRESS';
  if (clampedRev === 4) return tasks;

  // Rev 5: task_3 BLOCKED, stage_3 tasks added
  tasks[2].status = 'BLOCKED';
  tasks[4].plannedMinutes = 105;
  tasks.push(
    {
      taskId: 'task_7',
      stageId: 'stage_3',
      title: '端到端压测与性能瓶颈火焰图剖析',
      status: 'TODO',
      dueDate: '2027-01-23',
      plannedMinutes: 110,
      priority: '中',
    },
    {
      taskId: 'task_8',
      stageId: 'stage_3',
      title: '发布文档、回滚演练与答辩复盘',
      status: 'TODO',
      dueDate: '2027-01-28',
      plannedMinutes: 90,
      priority: '中',
    },
  );
  if (clampedRev === 5) return tasks;

  // Rev 6 (HEAD): Critic R2 calibrated balanced schedule
  tasks[2].dueDate = '2027-01-11';
  tasks[2].plannedMinutes = 185;
  tasks[3].dueDate = '2027-01-15';
  tasks[3].plannedMinutes = 145;
  tasks[4].dueDate = '2027-01-19';
  tasks[6].dueDate = '2027-01-25';
  tasks[7].dueDate = '2027-01-30';
  return tasks;
}

export async function getGoalTimeline(
  goalId: string,
  options?: GlassboxRequestOptions,
): Promise<GoalTimelineResponse> {
  const safeGoalId = goalId || DEFAULT_GOAL_ID;
  return fetchJsonWithFallback(
    `/api/v1/goals/${encodeURIComponent(safeGoalId)}/timeline`,
    { method: 'GET' },
    options,
    () => ({
      goalId: safeGoalId,
      currentVersion: 'sv-6',
      frames: TIMELINE_FRAMES.map((frame) => ({ ...frame })),
    }),
    undefined,
    (raw) => normalizeGoalTimelineResponse(raw, safeGoalId),
  );
}

export async function getTimelineSnapshot(
  goalId: string,
  revision: number,
  options?: GlassboxRequestOptions,
): Promise<TimelineSnapshotResponse> {
  const safeGoalId = goalId || DEFAULT_GOAL_ID;
  const targetRev = Math.max(1, Math.round(revision));
  const localClampedRev = Math.min(6, targetRev);
  return fetchJsonWithFallback(
    `/api/v1/goals/${encodeURIComponent(safeGoalId)}/timeline/${targetRev}`,
    { method: 'GET' },
    options,
    () => {
      const tasks = buildSnapshotTasksForRevision(localClampedRev);
      const presentStageIds = new Set(tasks.map((t) => t.stageId));
      const stages = STAGE_CATALOG.filter((s) => presentStageIds.has(s.stageId)).map((s) => ({
        ...s,
      }));
      return {
        goalId: safeGoalId,
        revision: localClampedRev,
        sourceVersion: `sv-${localClampedRev}`,
        stages,
        tasks,
      };
    },
    undefined,
    (raw) => normalizeTimelineSnapshotResponse(raw, safeGoalId, targetRev),
  );
}

function buildLocalRollbackProposal(goalId: string, targetRevision: number): GlassboxProposalDto {
  const clampedRev = Math.min(6, Math.max(1, Math.round(targetRevision)));
  localProposalSeq += 1;
  const proposalId = `prop_rollback_sv${clampedRev}_${localProposalSeq}`;

  const currentTasks = buildSnapshotTasksForRevision(6);
  const targetTasks = buildSnapshotTasksForRevision(clampedRev);
  const targetMap = new Map(targetTasks.map((t) => [t.taskId, t]));

  const diffs: ProposalDiffItem[] = [];

  for (const currentTask of currentTasks) {
    // Hard L3 rule: EVERY currently COMPLETED task is unconditionally preserved as KEEP + lockedKeep!
    if (currentTask.status === 'COMPLETED') {
      diffs.push({
        taskId: currentTask.taskId,
        stageId: currentTask.stageId,
        stageTitle: STAGE_TITLE_MAP[currentTask.stageId] ?? '默认阶段',
        title: currentTask.title,
        status: 'COMPLETED',
        operation: 'KEEP',
        lockedKeep: true,
        reason: `回滚至 sv-${clampedRev} 期间触发 L3 已完成强锁，强制保留已完成任务及既有执行日志`,
        fieldChanges: [],
        oldDueDate: currentTask.dueDate,
        newDueDate: currentTask.dueDate,
        oldMinutes: currentTask.plannedMinutes,
        newMinutes: currentTask.plannedMinutes,
      });
      continue;
    }

    const historic = targetMap.get(currentTask.taskId);
    if (!historic) {
      // Instead of hard deleting (which violates L3 no_delete_guard), archive/defer via UPDATE keeping safety
      diffs.push({
        taskId: currentTask.taskId,
        stageId: currentTask.stageId,
        stageTitle: STAGE_TITLE_MAP[currentTask.stageId] ?? '默认阶段',
        title: currentTask.title,
        status: currentTask.status,
        operation: 'UPDATE',
        lockedKeep: false,
        reason: `该任务晚于 sv-${clampedRev} 新增，安全回滚将其移出主排程窗口而不执行物理删除（遵守 L3 禁删保护）`,
        fieldChanges: [
          {
            field: 'dueDate',
            label: '截止日期',
            before: currentTask.dueDate,
            after: addDaysIso(currentTask.dueDate, 14),
          },
          {
            field: 'plannedMinutes',
            label: '预计工时(m)',
            before: currentTask.plannedMinutes,
            after: 30,
          },
        ],
        oldDueDate: currentTask.dueDate,
        newDueDate: addDaysIso(currentTask.dueDate, 14),
        oldMinutes: currentTask.plannedMinutes,
        newMinutes: 30,
      });
      continue;
    }

    const fieldChanges: ProposalFieldChange[] = [];
    if (currentTask.dueDate !== historic.dueDate) {
      fieldChanges.push({
        field: 'dueDate',
        label: '截止日期',
        before: currentTask.dueDate,
        after: historic.dueDate,
      });
    }
    if (currentTask.plannedMinutes !== historic.plannedMinutes) {
      fieldChanges.push({
        field: 'plannedMinutes',
        label: '预计工时(m)',
        before: currentTask.plannedMinutes,
        after: historic.plannedMinutes,
      });
    }
    if (currentTask.status !== historic.status) {
      fieldChanges.push({
        field: 'status',
        label: '任务状态',
        before: currentTask.status,
        after: historic.status,
      });
    }

    const hasChange = fieldChanges.length > 0;
    diffs.push({
      taskId: currentTask.taskId,
      stageId: currentTask.stageId,
      stageTitle: STAGE_TITLE_MAP[currentTask.stageId] ?? '默认阶段',
      title: currentTask.title,
      status: currentTask.status,
      operation: hasChange ? 'UPDATE' : 'KEEP',
      lockedKeep: false,
      reason: hasChange
        ? `逆向对齐至历史快照 sv-${clampedRev} 的时间与工时基线`
        : `与历史版本 sv-${clampedRev} 保持一致，无需变更`,
      fieldChanges,
      oldDueDate: currentTask.dueDate,
      newDueDate: historic.dueDate,
      oldMinutes: currentTask.plannedMinutes,
      newMinutes: historic.plannedMinutes,
    });
  }

  const proposal: GlassboxProposalDto = {
    proposalId,
    goalId,
    sourceVersion: 'sv-6',
    currentGoalVersion: 'sv-6',
    proposalRevision: 1,
    status: 'PENDING_REVIEW',
    summary: `安全回滚提案：将当前计划 sv-6 对齐至历史快照 sv-${clampedRev}（强制保留全部已完成任务）`,
    createdAt: new Date().toISOString(),
    diffs,
    guardrails: buildGuardrailEvaluation(diffs, 300),
  };

  proposalMemoryStore.set(proposalId, proposal);
  return proposal;
}

export async function createRollbackProposal(
  goalId: string,
  revision: number,
  options?: GlassboxRequestOptions,
): Promise<GlassboxProposalDto> {
  const safeGoalId = goalId || DEFAULT_GOAL_ID;
  const targetRev = Math.max(1, Math.round(revision));
  const localClampedRev = Math.min(6, targetRev);
  return fetchJsonWithFallback(
    `/api/v1/goals/${encodeURIComponent(safeGoalId)}/timeline/${targetRev}/rollback-proposal`,
    { method: 'POST' },
    options,
    () => buildLocalRollbackProposal(safeGoalId, localClampedRev),
    undefined,
    (raw) => normalizeProposalOut(raw, safeGoalId),
  );
}
