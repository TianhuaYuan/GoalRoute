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
  createdAt: string;
  updatedAt: string;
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
