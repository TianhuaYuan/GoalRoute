export type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'BLOCKED' | 'COMPLETED';

/** 优先级枚举未定稿。Mock 只用这三个演示标签。 */
export type PriorityLabel = '高' | '中' | '低';

export type EntityType = 'STAGE' | 'TASK';
export type DiffOperation = 'CREATE' | 'UPDATE' | 'DELETE' | 'KEEP';
export type ProposalStatus = 'PENDING_REVIEW' | 'APPLIED' | 'REJECTED';
export type ProposalMode = 'INITIAL' | 'ADJUSTMENT';
export type LogOutcome = '完成内容' | '受阻原因';

export interface StageDraft {
  title: string;
  order: number;
}

export interface TaskDraft {
  title: string;
  stageRef: string;
  parentTaskRef: string | null;
  status: TaskStatus;
  dueDate: string | null;
  priority: PriorityLabel;
  plannedMinutes: number;
  completionCriteria: string;
}

export type Snapshot = StageDraft | TaskDraft;

export interface ChangeCommand {
  operation: DiffOperation;
  entityType: EntityType;
  targetId?: string;
  localRef?: string;
  after?: Snapshot;
  reason?: string;
}

export interface FieldChange {
  path: string;
  before: unknown;
  after: unknown;
}

/** 契约 §3.4 的展示字段。原型只消费这份形状，不用未重算的草稿画差异。 */
export interface ProposalDiff {
  operation: DiffOperation;
  entityType: EntityType;
  targetId: string | null;
  localRef: string | null;
  before: Snapshot | null;
  after: Snapshot | null;
  fieldChanges: FieldChange[];
  reason: string | null;
}

/** 新建目标时页面提交的字段（Mock 与真实接口共用）。 */
export interface GoalInput {
  title: string;
  category: string;
  priority: PriorityLabel;
  dueDate: string;
  weeklyAvailableMinutes: number;
  completionCriteria: string;
}

export interface Goal {
  goalId: string;
  ownerLabel: string;
  title: string;
  category: string;
  priority: PriorityLabel;
  dueDate: string;
  weeklyAvailableMinutes: number;
  completionCriteria: string;
  /** 不透明来源令牌。原型只回传和替换，不把它当成正式版本协议。 */
  sourceVersion: string;
  createdAt: string;
}

export interface Stage {
  stageId: string;
  goalId: string;
  title: string;
  order: number;
}

export interface Task {
  taskId: string;
  goalId: string;
  stageId: string;
  parentTaskId: string | null;
  title: string;
  status: TaskStatus;
  dueDate: string | null;
  priority: PriorityLabel;
  plannedMinutes: number;
  completionCriteria: string;
}

/** 字段级任务编辑（D-2026-11-04-36）；服务端按 `sourceVersion` 乐观锁校验。 */
export interface TaskEditInput {
  title?: string;
  dueDate?: string | null;
  priority?: PriorityLabel;
  plannedMinutes?: number;
  completionCriteria?: string;
}

export interface ExecutionLog {
  logId: string;
  goalId: string;
  taskId: string;
  actualMinutes: number;
  outcome: LogOutcome;
  note: string;
  /** 用户填写的记录时间，不是系统核验过的完成时刻。 */
  recordedAt: string;
}

export interface PlanMessage {
  id: string;
  text: string;
}

export interface MockProposal {
  proposalId: string;
  /** 生成该方案的尝试 ID。真实接口模式用它读取规划轨迹。 */
  attemptId?: string;
  goalId: string;
  mode: ProposalMode;
  status: ProposalStatus;
  proposalRevision: number;
  sourceVersion: string;
  sourceCapturedAt: string;
  summary: string;
  diffs: ProposalDiff[];
  /** 最近一次重算成功时提交的命令。 */
  commands: ChangeCommand[];
  draftSummary: string;
  draftCommands: ChangeCommand[];
  draftDirty: boolean;
  structureError: string | null;
  messages: PlanMessage[];
  localNotice: string | null;
  confirmationPending?: boolean;
  confirmationId?: string;
  createdAt: string;
  updatedAt: string;
}

/** U-12 统计口径（`GET /goals/{goalId}/stats`），mock 与 api 共用。 */
export interface GoalStats {
  goalId: string;
  sourceVersion: string;
  totalTasks: number;
  completedTasks: number;
  completionRate: number | null;
  plannedMinutes: number;
  actualMinutes: number;
  plannedActualDifference: number | null;
  overdueTasks: number;
  statusCounts: Record<TaskStatus, number>;
}

export interface GoalCalendarEvent {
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

export interface GoalCalendarWeek {
  weekStart: string;
  weekEnd: string;
  plannedMinutes: number;
  capacityMinutes: number | null;
  loadRate: number | null;
}

/** 只读审计条目（`GET /goals/{goalId}/audits`）。 */
export interface GoalAuditItem {
  auditId: string;
  entityType: string;
  entityId: string;
  operation: string;
  actor: string;
  sourceVersionBefore: string;
  sourceVersionAfter: string;
  reason: string | null;
  beforeSnapshot: Record<string, unknown> | null;
  afterSnapshot: Record<string, unknown> | null;
  proposalId: string | null;
  confirmationId: string | null;
  createdAt: string;
}

export interface GoalAudits {
  goalId: string;
  sourceVersion: string;
  items: GoalAuditItem[];
}

/** 只读日历投影（`GET /goals/{goalId}/calendar`），不产生日历副本。 */
export interface GoalCalendar {
  goalId: string;
  sourceVersion: string;
  timezone: string;
  timezoneSource: 'query' | 'user' | 'default';
  today: string;
  dueSoonDays: number;
  events: GoalCalendarEvent[];
  weeks: GoalCalendarWeek[];
  unscheduledTaskCount: number;
}

export interface DemoState {
  goals: Goal[];
  stages: Stage[];
  tasks: Task[];
  logs: ExecutionLog[];
  proposals: MockProposal[];
}

export interface Violation {
  code: string;
  message: string;
}
