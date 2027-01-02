export type ControlStepKey =
  | 'snapshot_read'
  | 'memory_calibrate'
  | 'llm_draft'
  | 'cpsat_solve'
  | 'critic_arena'
  | 'proposal_stage';

export type ControlStepStatus =
  | 'idle'
  | 'running'
  | 'passed'
  | 'revised'
  | 'fallback'
  | 'blocked';

export interface ControlStepEventPayload {
  stepKey: ControlStepKey;
  label: string;
  status: Exclude<ControlStepStatus, 'idle'>;
  durationMs?: number;
  detail?: Record<string, unknown>;
}

export interface CriticDimensions {
  feasibility: number;
  capacity: number;
  clarity: number;
  dependency: number;
  realism: number;
}

export interface CriticFinding {
  scenario: string;
  score: number;
  vulnerability: string;
  minimumChange: string;
}

export interface CriticEvalEventPayload {
  round: number;
  maxRounds: number;
  overallScore: number;
  passScore: number;
  status: 'revise' | 'approve';
  scores: CriticDimensions;
  findings: CriticFinding[];
}

export type MusConflictGroup =
  | 'daily_capacity'
  | 'task_window'
  | 'task_fit'
  | 'dependency'
  | 'assignment'
  | (string & {});

export interface MusConflictItem {
  assumptionId: string;
  group: MusConflictGroup;
  descriptor: string;
  specIds: string[];
  relaxLabel: string;
}

export interface MusCounterfactual {
  key: string;
  label: string;
  summary: string;
  relaxedAssumptions: string[];
}

export interface MusConflictSet {
  summary: string;
  minimal: boolean;
  coreSize: number;
  involves: MusConflictItem[];
  counterfactuals: MusCounterfactual[];
}

export interface SolverTelemetryEventPayload {
  solverStatus: 'OPTIMAL' | 'FEASIBLE' | 'INFEASIBLE';
  solveTimeMs: number;
  optimalityGap: number;
  conflict?: MusConflictSet | null;
  variantsCount: number;
}

export type GuardrailTier = 'L0' | 'L1' | 'L2' | 'L3';
export type GuardrailCheckStatus = 'pass' | 'warn' | 'blocked';

export interface GuardrailCheckItem {
  id: string;
  label: string;
  tier: GuardrailTier;
  status: GuardrailCheckStatus;
  message: string;
}

export interface GuardrailEvalEventPayload {
  overall: GuardrailCheckStatus;
  checks: GuardrailCheckItem[];
}

export interface MemoryRecallItem {
  memoryId: string;
  kind: string;
  content: string;
}

export interface MemoryRecallEventPayload {
  memoryIds: string[];
  items: MemoryRecallItem[];
  optimismRatio?: number;
}

export type GenUiCardType =
  | 'capacity_tune'
  | 'pareto_compare'
  | 'mus_xray'
  | 'friction_break'
  | 'approval_diff';

export interface GenUiCardEventPayload {
  cardType: GenUiCardType;
  title: string;
  data: Record<string, unknown>;
}

export type GoalRouteCustomEvent =
  | {
      name: 'goalroute.control_step';
      value: ControlStepEventPayload;
      timestamp?: number;
    }
  | {
      name: 'goalroute.critic_eval';
      value: CriticEvalEventPayload;
      timestamp?: number;
    }
  | {
      name: 'goalroute.solver_telemetry';
      value: SolverTelemetryEventPayload;
      timestamp?: number;
    }
  | {
      name: 'goalroute.guardrail_eval';
      value: GuardrailEvalEventPayload;
      timestamp?: number;
    }
  | {
      name: 'goalroute.memory_recall';
      value: MemoryRecallEventPayload;
      timestamp?: number;
    }
  | {
      name: 'goalroute.gen_ui_card';
      value: GenUiCardEventPayload;
      timestamp?: number;
    };

export interface SimulateParetoRequest {
  weeklyAvailableMinutes: number;
  deadlineShiftDays: number;
  dailyCapMinutes: number;
  applyCognitiveCalibration: boolean;
  relaxedAssumptions: string[];
}

export interface WeeklyLoadItem {
  weekStart: string;
  plannedMinutes: number;
  capacityMinutes: number;
  ratio: number;
  level: 'safe' | 'warning' | 'overload';
}

export interface BindingConstraint {
  id: string;
  family: string;
  label: string;
}

export type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'BLOCKED' | 'COMPLETED';
export type DiffOperation = 'ADD' | 'UPDATE' | 'REMOVE' | 'KEEP';

export interface SimulatedTaskDelta {
  taskId: string;
  stageId: string;
  title: string;
  status: TaskStatus;
  oldDueDate: string;
  newDueDate: string;
  oldMinutes: number;
  newMinutes: number;
  operation: DiffOperation;
  lockedKeep: boolean;
}

export type ParetoVariantKey = 'conservative' | 'balanced' | 'aggressive';

export interface ParetoVariant {
  key: ParetoVariantKey;
  label: string;
  summary: string;
  estimatedFinishDate: string;
  peakWeeklyMinutes: number;
  bufferDays: number;
  riskScore: number;
  changedTaskCount: number;
  tasks: SimulatedTaskDelta[];
}

export interface SimulateParetoResponse {
  goalId: string;
  sourceVersion: string;
  solverStatus: 'OPTIMAL' | 'FEASIBLE' | 'INFEASIBLE';
  solveTimeMs: number;
  optimalityGap: number;
  weeklyCapacityMinutes: number;
  calibrationApplied: boolean;
  optimismRatio: number;
  weeklyLoad: WeeklyLoadItem[];
  bindingConstraints: BindingConstraint[];
  conflict: MusConflictSet | null;
  variants: ParetoVariant[];
}

export interface ProposalFromSimulationRequest {
  sourceVersion: string;
  variantKey: ParetoVariantKey | string;
  summary: string;
  tasks: SimulatedTaskDelta[];
}

export interface ProposalFieldChange {
  field: string;
  label: string;
  before: string | number | null;
  after: string | number | null;
}

export interface ProposalDiffItem {
  taskId: string;
  stageId: string;
  stageTitle: string;
  title: string;
  status: TaskStatus;
  operation: DiffOperation;
  lockedKeep: boolean;
  reason: string;
  fieldChanges: ProposalFieldChange[];
  oldDueDate?: string;
  newDueDate?: string;
  oldMinutes?: number;
  newMinutes?: number;
}

export interface GlassboxProposalDto {
  proposalId: string;
  goalId: string;
  sourceVersion: string;
  currentGoalVersion?: string;
  proposalRevision: number;
  status: 'PENDING_REVIEW' | 'APPLIED' | 'REJECTED';
  summary: string;
  createdAt: string;
  diffs: ProposalDiffItem[];
  guardrails: GuardrailEvalEventPayload;
}

export interface ConfirmProposalPayload {
  sourceVersion: string;
  proposalRevision: number;
  idempotencyKey: string;
  simulateConflict409?: boolean;
  forceReplay?: boolean;
}

export interface ConfirmTelemetry {
  idempotencyMs: number;
  lockAndCasMs: number;
  auditMs: number;
  readbackMs: number;
  versionBefore: string;
  versionAfter: string;
  replayed: boolean;
}

export interface ConfirmProposalResponse {
  confirmationId: string;
  proposalId: string;
  status: 'APPLIED' | 'RESULT_PENDING_CHECK' | 'BUSINESS_FAILED';
  replayed: boolean;
  sourceVersion: string;
  currentVersion: string;
  idempotencyKey: string;
  fingerprint: string;
  telemetry: ConfirmTelemetry;
}

export interface RebaseConflictItem {
  taskId: string;
  taskTitle?: string;
  field: string;
  baseValue: string;
  currentValue: string;
  proposalValue: string;
}

export interface RebaseAutoApplicableItem {
  taskId: string;
  taskTitle: string;
  summary: string;
}

export interface RebasePreviewResponse {
  proposalId: string;
  baseVersion: string;
  currentVersion: string;
  autoApplicable: RebaseAutoApplicableItem[];
  conflicts: RebaseConflictItem[];
}

export interface TimelineFrame {
  revision: number;
  sourceVersion: string;
  actor: 'USER' | 'CONFIRMATION';
  label: string;
  summary: string;
  changedCount: number;
  createdAt: string;
}

export interface GoalTimelineResponse {
  goalId: string;
  currentVersion: string;
  frames: TimelineFrame[];
}

export interface TimelineSnapshotStage {
  stageId: string;
  title: string;
  order: number;
}

export interface TimelineSnapshotTask {
  taskId: string;
  stageId: string;
  title: string;
  status: TaskStatus;
  dueDate: string;
  plannedMinutes: number;
  priority: string;
}

export interface TimelineSnapshotResponse {
  goalId: string;
  revision: number;
  sourceVersion: string;
  stages: TimelineSnapshotStage[];
  tasks: TimelineSnapshotTask[];
}

export interface GlassboxRequestOptions {
  demoMode?: boolean;
  signal?: AbortSignal;
}
