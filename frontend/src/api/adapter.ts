import type {
  ChangeCommand,
  DiffOperation,
  EntityType,
  Goal,
  MockProposal,
  PriorityLabel,
  ProposalDiff,
  ProposalMode,
  ProposalStatus,
  Snapshot,
  Stage,
  Task,
  TaskStatus,
  ExecutionLog,
} from '../types';

/** 后端 DTO 形状（camelCase），与 `backend/app/schemas/proposals.py` 对齐。 */

export interface GoalDto {
  goalId: string;
  title: string;
  description: string | null;
  category: string | null;
  priority: string;
  dueDate: string | null;
  weeklyAvailableMinutes: number | null;
  completionCriteria: string | null;
  sourceVersion: string;
  createdAt: string;
}

export interface StageDto {
  stageId: string;
  goalId: string;
  title: string;
  order: number;
}

export interface TaskDto {
  taskId: string;
  goalId: string;
  stageId: string;
  parentTaskId: string | null;
  title: string;
  status: string;
  dueDate: string | null;
  priority: string;
  plannedMinutes: number;
  completionCriteria: string;
}

export interface GoalDetailDto {
  goal: GoalDto;
  stages: StageDto[];
  tasks: TaskDto[];
}

export interface AttemptDto {
  attemptId: string;
  goalId: string;
  clientRequestId: string;
  mode: ProposalMode;
  status: 'RUNNING' | 'PENDING_REVIEW' | 'FAILED' | 'TIMED_OUT' | 'CANCELLED';
  proposalId: string | null;
  startedAt: string;
  deadlineAt: string;
  finishedAt: string | null;
  failure: { code: string; message: string } | null;
}

export interface DiffDto {
  operation: DiffOperation;
  entityType: EntityType;
  targetId: string | null;
  localRef: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  fieldChanges: { path: string; before: unknown; after: unknown }[];
  reason: string | null;
}

export interface ProposalDto {
  proposalId: string;
  attemptId: string;
  goalId: string;
  mode: ProposalMode;
  status: ProposalStatus;
  proposalRevision: number;
  sourceVersion: string;
  sourceCapturedAt: string;
  summary: string | null;
  diffs: DiffDto[];
  isStale: boolean;
  createdAt: string;
  updatedAt: string;
  confirmation: { confirmationId: string; status: 'APPLIED' | 'RESULT_PENDING_CHECK' } | null;
}

export interface ReadbackStageDto {
  stageId: string;
  title: string;
  order: number;
}

export interface ReadbackTaskDto {
  taskId: string;
  title: string;
  stageRef: string;
  parentTaskRef: string | null;
  status: string;
  dueDate: string | null;
  priority: string;
  plannedMinutes: number;
  completionCriteria: string;
}

export interface ConfirmationDto {
  confirmationId: string;
  proposalId: string;
  status:
    | 'PROCESSING'
    | 'APPLIED'
    | 'RESULT_PENDING_CHECK'
    | 'BUSINESS_FAILED'
    | 'FAILED_ROLLED_BACK'
    | 'INTERRUPTED_UNCERTAIN';
  replayed: boolean;
  appliedAt: string | null;
  sourceVersion: string | null;
  currentVersion: string | null;
  appliedEntities: { entityType: EntityType; operation: 'CREATE' | 'UPDATE'; targetId: string; localRef?: string | null }[] | null;
  savedError: { code: string; message: string; details: Record<string, unknown> | null } | null;
  readback: { goalId: string; stages: ReadbackStageDto[]; tasks: ReadbackTaskDto[] } | null;
  retryAfterSeconds: number | null;
}

export interface CommandPayload {
  operation: DiffOperation;
  entityType: EntityType;
  targetId: string | null;
  localRef: string | null;
  after: Record<string, unknown> | null;
  reason: string | null;
}

export interface ExecutionLogDto {
  logId: string;
  taskId: string;
  goalId: string;
  actualMinutes: number;
  content: string;
  blockedReason: string | null;
  recordedAt: string;
  createdAt: string;
}

export interface ExecutionLogListDto {
  items: ExecutionLogDto[];
}

export interface ExecutionLogCreateDto {
  log: ExecutionLogDto;
  sourceVersion: string;
  replayed: boolean;
}

export interface TaskStatusUpdateDto {
  task: TaskDto;
  sourceVersion: string;
}

export interface ExecutionLogCorrectDto {
  log: ExecutionLogDto;
  sourceVersion: string;
}

export interface GoalStatsDto {
  goalId: string;
  sourceVersion: string;
  totalTasks: number;
  completedTasks: number;
  completionRate: number | null;
  plannedMinutes: number;
  actualMinutes: number;
  plannedActualDifference: number | null;
  overdueTasks: number;
  statusCounts: Record<'TODO' | 'IN_PROGRESS' | 'BLOCKED' | 'COMPLETED', number>;
}

export interface CalendarEventDto {
  taskId: string;
  stageId: string;
  title: string;
  status: TaskStatus;
  dueDate: string;
  plannedMinutes: number;
  isCompleted: boolean;
  isOverdue: boolean;
  isDueSoon: boolean;
}

export interface CalendarWeekDto {
  weekStart: string;
  weekEnd: string;
  plannedMinutes: number;
  capacityMinutes: number | null;
  loadRate: number | null;
}

export interface GoalCalendarDto {
  goalId: string;
  sourceVersion: string;
  timezone: string;
  timezoneSource: 'query' | 'user' | 'default';
  today: string;
  dueSoonDays: number;
  events: CalendarEventDto[];
  weeks: CalendarWeekDto[];
  unscheduledTaskCount: number;
}

/** R12 会话与消息：与 `backend/app/schemas/agent_sessions.py` 对齐。 */
export type AgentMessageRole = 'USER' | 'ASSISTANT' | 'TOOL' | 'SYSTEM';

export interface AgentSessionDto {
  sessionId: string;
  goalId: string | null;
  title: string | null;
  status: 'ACTIVE' | 'CLOSED';
  startedAt: string;
  lastActivityAt: string;
  createdAt: string;
}

export interface AgentMessageDto {
  messageId: string;
  sessionId: string;
  role: AgentMessageRole;
  content: string;
  sequenceNo: number;
  payload: Record<string, unknown> | null;
  createdAt: string;
}

export interface AgentSessionDetailDto extends AgentSessionDto {
  messages: AgentMessageDto[];
}

export interface AgentSessionListDto {
  items: AgentSessionDto[];
  total: number;
  limit: number;
  offset: number;
}

export interface AgentMessageCreateDto {
  message: AgentMessageDto;
  replayed: boolean;
}

/** R5 规划轨迹：与 `backend/app/schemas/proposals.py` 的 `PlanningTraceOut` 对齐。 */
export interface PlanningTraceStepDto {
  sequence: number;
  step: string;
  status: 'OK' | 'FALLBACK' | 'FAILED';
  provider: string | null;
  durationMs: number;
  detail: Record<string, unknown>;
  recordedAt: string;
}

export interface PlanningTraceDto {
  attemptId: string;
  goalId: string;
  status: AttemptDto['status'];
  provider: string | null;
  mock: boolean;
  fallbackReason: string | null;
  startedAt: string;
  finishedAt: string | null;
  steps: PlanningTraceStepDto[];
}

export interface ProposalUpdatePayload {
  proposalRevision: number;
  summary: string | null;
  commands: CommandPayload[];
}

export interface ConfirmPayload {
  proposalRevision: number;
  sourceVersion: string;
  summary: string | null;
  commands: CommandPayload[];
}

function toPriority(value: string): PriorityLabel {
  if (value === 'HIGH') return '高';
  if (value === 'LOW') return '低';
  return value === '高' || value === '中' || value === '低' ? value : '中';
}

function toStatus(value: string): TaskStatus {
  return value === 'IN_PROGRESS' || value === 'BLOCKED' || value === 'COMPLETED' ? value : 'TODO';
}

export function toGoal(dto: GoalDto): Goal {
  return {
    goalId: dto.goalId,
    ownerLabel: '当前账号',
    title: dto.title,
    category: dto.category ?? '未分类',
    priority: toPriority(dto.priority),
    dueDate: dto.dueDate ?? '',
    weeklyAvailableMinutes: dto.weeklyAvailableMinutes ?? 0,
    completionCriteria: dto.completionCriteria ?? '',
    sourceVersion: dto.sourceVersion,
    createdAt: dto.createdAt,
  };
}

export function toStage(dto: StageDto): Stage {
  return { stageId: dto.stageId, goalId: dto.goalId, title: dto.title, order: dto.order };
}

export function toTask(dto: TaskDto): Task {
  return {
    taskId: dto.taskId,
    goalId: dto.goalId,
    stageId: dto.stageId,
    parentTaskId: dto.parentTaskId,
    title: dto.title,
    status: toStatus(dto.status),
    dueDate: dto.dueDate,
    priority: toPriority(dto.priority),
    plannedMinutes: dto.plannedMinutes,
    completionCriteria: dto.completionCriteria,
  };
}

/**
 * 后端只存 content 与可选 blockedReason；演示页用 outcome 区分两种记录。
 * 有 blockedReason 视为「受阻原因」，否则为「完成内容」。
 */
export function toExecutionLog(dto: ExecutionLogDto): ExecutionLog {
  return {
    logId: dto.logId,
    goalId: dto.goalId,
    taskId: dto.taskId,
    actualMinutes: dto.actualMinutes,
    outcome: dto.blockedReason ? '受阻原因' : '完成内容',
    note: dto.content,
    recordedAt: dto.recordedAt,
  };
}

function toSnapshot(value: Record<string, unknown> | null): Snapshot | null {
  return value === null ? null : (value as unknown as Snapshot);
}

export function toDiff(dto: DiffDto): ProposalDiff {
  return {
    operation: dto.operation,
    entityType: dto.entityType,
    targetId: dto.targetId,
    localRef: dto.localRef,
    before: toSnapshot(dto.before),
    after: toSnapshot(dto.after),
    fieldChanges: dto.fieldChanges,
    reason: dto.reason,
  };
}

/**
 * 后端 `ProposalOut` 只返回 diffs，不返回 commands；待审编辑与确认都需要
 * 完整命令，所以这里从已展示的差异重建命令列表。KEEP 按契约 §3.4 不能带 after。
 */
export function commandsFromDiffs(diffs: ProposalDiff[]): ChangeCommand[] {
  const commands: ChangeCommand[] = [];
  for (const diff of diffs) {
    if (diff.operation === 'DELETE') continue;
    const reason = diff.reason ?? undefined;
    if (diff.operation === 'KEEP') {
      if (diff.targetId) commands.push({ operation: 'KEEP', entityType: diff.entityType, targetId: diff.targetId, reason });
      continue;
    }
    if (diff.operation === 'CREATE') {
      if (diff.localRef && diff.after) {
        commands.push({
          operation: 'CREATE',
          entityType: diff.entityType,
          localRef: diff.localRef,
          after: diff.after,
          reason,
        });
      }
      continue;
    }
    if (diff.targetId && diff.after) {
      const command: ChangeCommand = {
        operation: 'UPDATE',
        entityType: diff.entityType,
        targetId: diff.targetId,
        after: diff.after,
        reason,
      };
      commands.push(command);
    }
  }
  return commands;
}

export function toProposal(dto: ProposalDto): MockProposal {
  const diffs = dto.diffs.map(toDiff);
  const commands = commandsFromDiffs(diffs);
  const summary = dto.summary ?? '（服务端未返回摘要）';
  return {
    proposalId: dto.proposalId,
    attemptId: dto.attemptId,
    goalId: dto.goalId,
    mode: dto.mode,
    status: dto.status,
    proposalRevision: dto.proposalRevision,
    sourceVersion: dto.sourceVersion,
    sourceCapturedAt: dto.sourceCapturedAt,
    summary,
    diffs,
    commands,
    draftSummary: summary,
    draftCommands: structuredClone(commands),
    draftDirty: false,
    structureError: null,
    messages: [
      {
        id: `${dto.proposalId}-msg-1`,
        text: '这是服务端保存的方案版本。',
      },
      { id: `${dto.proposalId}-msg-2`, text: '生成方案不会更新任务。只有确认应用后，计划才会改变。' },
    ],
    localNotice: dto.confirmation?.status === 'RESULT_PENDING_CHECK'
      ? '方案已提交，但暂时无法核实结果。请重新核实结果，暂勿重复提交。' : null,
    confirmationPending: dto.confirmation?.status === 'RESULT_PENDING_CHECK',
    confirmationId: dto.confirmation?.confirmationId,
    createdAt: dto.createdAt,
    updatedAt: dto.updatedAt,
  };
}

export function toCommandPayload(command: ChangeCommand): CommandPayload {
  return {
    operation: command.operation,
    entityType: command.entityType,
    targetId: command.targetId ?? null,
    localRef: command.localRef ?? null,
    after: command.after ? (command.after as unknown as Record<string, unknown>) : null,
    reason: command.reason ?? null,
  };
}

/** 确认结果的一句话摘要，用于页面提示；不夸大未证明的部分。 */
export function describeConfirmation(dto: ConfirmationDto): string {
  if (dto.status === 'APPLIED') {
    const stages = dto.readback?.stages.length ?? 0;
    const tasks = dto.readback?.tasks.length ?? 0;
    return `${dto.replayed ? '这份方案此前已应用' : '方案已应用'}。当前计划包含 ${stages} 个阶段、${tasks} 项任务。`;
  }
  if (dto.status === 'RESULT_PENDING_CHECK') {
    return '方案已提交，但暂时无法核实结果。请重新核实结果，暂勿重复提交。';
  }
  if (dto.status === 'PROCESSING') return '方案正在处理，请稍后刷新页面查看状态。';
  if (dto.status === 'INTERRUPTED_UNCERTAIN') return '方案处理被中断，暂时无法确认是否生效。请刷新页面查看方案状态，暂勿重复提交。';
  return `方案未能应用，计划未发生变化。${dto.savedError?.message ? `原因：${dto.savedError.message}` : '请检查方案后重试。'}`;
}
