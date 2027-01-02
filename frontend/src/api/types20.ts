import type { DiffOperation, TaskStatus } from '../types';
import type { StageDto, TaskDto } from './adapter';

/**
 * GoalRoute 2.0 前后端共享契约类型定义（Wave 1 + Wave 2 + AG-UI 白盒自定义事件）。
 * 所有字段均严格采用 camelCase，与 `docs/design/20-GoalRoute2.0共享契约.md` 一一对应。
 */

// ---------------------------------------------------------------------------
// 3.1 时间坍缩沙盘（Pareto） + MUS 冲突 X-Ray
// ---------------------------------------------------------------------------

export type ReasoningDepth = 'fast' | 'balanced' | 'deep';

export interface ParetoSimulateRequest {
  weeklyAvailableMinutes?: number;
  deadlineShiftDays?: number;
  dailyCapMinutes?: number;
  applyCognitiveCalibration?: boolean;
  relaxedAssumptions?: string[];
  reasoningDepth?: ReasoningDepth;
}

export interface ChallengerFindingDto {
  round: number;
  scenario: string;
  issue: string;
  fix: string;
}

export interface ConstraintProofDto {
  rule: string;
  status: 'verified' | 'relaxed' | 'violated' | (string & {});
  checkedCount: number;
}

export interface VerificationTraceDto {
  depth: ReasoningDepth;
  roundsRun: number;
  scoreProgression: number[];
  challengerFindings: ChallengerFindingDto[];
  constraintProofs: ConstraintProofDto[];
  musSteps: string[];
}

export type ParetoLoadLevel = 'normal' | 'warning' | 'overload';

export interface ParetoWeeklyLoadDto {
  weekStart: string;
  plannedMinutes: number;
  capacityMinutes: number;
  ratio: number;
  level: ParetoLoadLevel;
}

export interface BindingConstraintDto {
  id: string;
  family: string;
  label: string;
}

export interface MusAssumptionDto {
  assumptionId: string;
  group: string;
  descriptor: string;
  specIds: string[];
  relaxLabel: string;
}

export interface MusCounterfactualDto {
  key: string;
  label: string;
  summary: string;
  relaxedAssumptions: string[];
}

export interface MusConflictSetDto {
  summary: string;
  minimal: boolean;
  coreSize: number;
  involves: MusAssumptionDto[];
  counterfactuals: MusCounterfactualDto[];
}

export interface ParetoTaskDiffDto {
  taskId: string;
  stageId: string;
  title: string;
  status: TaskStatus;
  oldDueDate: string | null;
  newDueDate: string | null;
  oldMinutes: number;
  newMinutes: number;
  operation: DiffOperation;
  lockedKeep: boolean;
}

export interface ParetoVariantDto {
  key: string;
  label: string;
  summary: string;
  estimatedFinishDate: string;
  peakWeeklyMinutes: number;
  bufferDays: number;
  riskScore: number;
  changedTaskCount: number;
  tasks: ParetoTaskDiffDto[];
}

export type SolverStatus = 'OPTIMAL' | 'FEASIBLE' | 'INFEASIBLE';

export interface ParetoSimulateResponseDto {
  goalId: string;
  sourceVersion: string;
  solverStatus: SolverStatus;
  solveTimeMs: number;
  optimalityGap: number;
  weeklyCapacityMinutes: number;
  calibrationApplied: boolean;
  optimismRatio: number;
  weeklyLoad: ParetoWeeklyLoadDto[];
  bindingConstraints: BindingConstraintDto[];
  conflict: MusConflictSetDto | null;
  variants: ParetoVariantDto[];
  verificationTrace?: VerificationTraceDto;
}

export interface CreateProposalFromSimulationRequest {
  sourceVersion: string;
  variantKey: string;
  summary: string;
  tasks: ParetoTaskDiffDto[];
}

// ---------------------------------------------------------------------------
// 3.2 跨目标全局整合日历（FullCalendar 7 数据源）
// ---------------------------------------------------------------------------

export interface GlobalCalendarGoalDto {
  goalId: string;
  title: string;
  category: string;
  colorToken: string;
}

export type GlobalCalendarDueBadge =
  | 'overdue'
  | 'today'
  | 'due_soon'
  | 'normal'
  | 'completed'
  | (string & {});

export interface GlobalCalendarItemDto {
  taskId: string;
  goalId: string;
  goalTitle: string;
  goalCategory: string;
  stageId: string;
  title: string;
  status: TaskStatus;
  priority: string;
  dueDate: string;
  plannedMinutes: number;
  actualMinutes: number;
  dueBadge: GlobalCalendarDueBadge;
}

export interface PortfolioWeeklyLoadDto {
  weekStart: string;
  totalPlannedMinutes: number;
  totalCapacityMinutes: number;
  ratio: number;
  byGoal: Record<string, number>;
}

export interface GlobalCalendarResponseDto {
  from: string;
  to: string;
  timezone: string;
  goals: GlobalCalendarGoalDto[];
  items: GlobalCalendarItemDto[];
  weeklyPortfolioLoad: PortfolioWeeklyLoadDto[];
}

// ---------------------------------------------------------------------------
// 3.3 防拖延 5 分钟微步粉碎机 / 受阻一键细化
// ---------------------------------------------------------------------------

export interface FrictionBreakRequest {
  reason?: string | null;
  createProposal?: boolean;
}

export interface FrictionMicroStepDto {
  title: string;
  plannedMinutes: number;
  completionCriteria: string;
}

export interface FrictionBreakResponseDto {
  taskId: string;
  goalId: string;
  diagnosis: string;
  microSteps: FrictionMicroStepDto[];
  proposalId: string | null;
}

// ---------------------------------------------------------------------------
// 3.4 计划时间旅行机 & 三方冲突 Rebase 预览
// ---------------------------------------------------------------------------

export interface TimelineFrameDto {
  revision: number;
  sourceVersion: string;
  actor: 'USER' | 'CONFIRMATION' | (string & {});
  label: string;
  summary: string;
  changedCount: number;
  createdAt: string;
}

export interface GoalTimelineResponseDto {
  goalId: string;
  currentVersion: string;
  frames: TimelineFrameDto[];
}

export interface GoalTimelineSnapshotDto {
  goalId: string;
  revision: number;
  sourceVersion: string;
  stages: StageDto[];
  tasks: TaskDto[];
}

export interface RebaseAutoApplicableItemDto {
  taskId: string;
  title?: string;
  operation?: DiffOperation;
  field?: string;
  summary?: string;
  [key: string]: unknown;
}

export interface RebaseConflictItemDto {
  taskId: string;
  field: string;
  baseValue: unknown;
  currentValue: unknown;
  proposalValue: unknown;
}

export interface RebasePreviewResponseDto {
  proposalId: string;
  baseVersion: string;
  currentVersion: string;
  autoApplicable: RebaseAutoApplicableItemDto[];
  conflicts: RebaseConflictItemDto[];
}

// ---------------------------------------------------------------------------
// 3.5 个人认知孪生画像、惰性主动巡检与可审计情景记忆
// ---------------------------------------------------------------------------

export interface CognitiveCategoryRatioDto {
  category: string;
  optimismRatio: number;
  sampleCount: number;
}

export interface EnergyHourPointDto {
  hour: number;
  score: number;
  completedCount: number;
}

export interface FrictionCandidateDto {
  taskId: string;
  goalId: string;
  title: string;
  plannedMinutes: number;
  deferralCount: number;
  reason: string;
}

export interface CognitiveProfileDto {
  sampleCount: number;
  confidence: 'low' | 'medium' | 'high';
  optimismRatio: number;
  completionRate30d: number;
  deferralRateOver90m: number;
  byCategory: CognitiveCategoryRatioDto[];
  energyCurve24h: EnergyHourPointDto[];
  goldenWindows: string[];
  frictionCandidates: FrictionCandidateDto[];
}

export type PatrolRuleCode =
  | 'STALE_GOAL'
  | 'DEADLINE_RISK'
  | 'BLOCKED_CASCADE'
  | 'CROSS_GOAL_OVERLOAD'
  | 'CHRONIC_DEFERRAL';

export type PatrolSeverity = 'info' | 'warning' | 'critical';
export type PatrolAlertStatus = 'OPEN' | 'DISMISSED' | 'RESOLVED';

export interface PatrolSuggestedActionDto {
  type: 'open_simulator' | 'friction_break' | 'plan_review';
  payload: Record<string, unknown>;
}

export interface PatrolAlertDto {
  alertId: string;
  goalId: string | null;
  ruleCode: PatrolRuleCode;
  severity: PatrolSeverity;
  title: string;
  summary: string;
  suggestedAction: PatrolSuggestedActionDto;
  status: PatrolAlertStatus;
  createdAt: string;
}

export interface PatrolAlertsResponseDto {
  generatedAt: string;
  ranTick: boolean;
  items: PatrolAlertDto[];
}

export type MemoryKind = 'PREFERENCE' | 'HABIT' | 'LESSON' | 'FACT';

export interface MemoryNodeDto {
  memoryId: string;
  goalId: string | null;
  kind: MemoryKind;
  content: string;
  tags: string[];
  confidence: number;
  validFrom: string;
  validTo: string | null;
  recallCount: number;
  lastRecalledAt?: string | null;
}

export interface MemoryEdgeDto {
  source: string;
  target: string;
  relation: 'same_tag' | 'supersedes';
}

export interface MemoryDriftDto {
  status: 'healthy' | 'watch';
  avgRecallConfidence: number;
}

export interface MemoryGraphResponseDto {
  nodes: MemoryNodeDto[];
  edges: MemoryEdgeDto[];
  drift: MemoryDriftDto;
}

export interface CreateMemoryEventRequest {
  goalId?: string | null;
  kind: MemoryKind;
  content: string;
  tags?: string[];
  confidence?: number;
}

// ---------------------------------------------------------------------------
// 3.6 Confirm Apply 阶段微遥测
// ---------------------------------------------------------------------------

export interface ConfirmTelemetryDto {
  idempotencyMs: number;
  lockAndCasMs: number;
  auditMs: number;
  readbackMs: number;
  versionBefore: string;
  versionAfter: string;
  replayed: boolean;
}

// ---------------------------------------------------------------------------
// 4. AG-UI WebSocket 白盒自定义事件（EventType.CUSTOM）
// ---------------------------------------------------------------------------

export type ControlStepKey =
  | 'snapshot_read'
  | 'memory_calibrate'
  | 'llm_draft'
  | 'cpsat_solve'
  | 'critic_arena'
  | 'proposal_stage';

export type ControlStepStatus = 'running' | 'passed' | 'revised' | 'fallback' | 'blocked';

export interface ControlStepValue {
  stepKey: ControlStepKey;
  label: string;
  status: ControlStepStatus;
  durationMs?: number;
  detail?: Record<string, unknown>;
}

export interface ControlStepEvent {
  type?: 'CUSTOM';
  name: 'goalroute.control_step';
  value: ControlStepValue;
  timestamp?: number;
}

export interface CriticEvalScoresDto {
  feasibility: number;
  capacity: number;
  clarity: number;
  dependency: number;
  realism: number;
}

export interface CriticEvalFindingDto {
  scenario: string;
  score: number;
  vulnerability: string;
  minimumChange: string;
}

export interface CriticEvalValue {
  round: number;
  maxRounds: number;
  overallScore: number;
  passScore: number;
  status: 'revise' | 'approve';
  scores: CriticEvalScoresDto;
  findings: CriticEvalFindingDto[];
}

export interface CriticEvalEvent {
  type?: 'CUSTOM';
  name: 'goalroute.critic_eval';
  value: CriticEvalValue;
  timestamp?: number;
}

export interface SolverTelemetryValue {
  solverStatus: SolverStatus;
  solveTimeMs: number;
  optimalityGap: number;
  conflict?: MusConflictSetDto | null;
  variantsCount: number;
}

export interface SolverTelemetryEvent {
  type?: 'CUSTOM';
  name: 'goalroute.solver_telemetry';
  value: SolverTelemetryValue;
  timestamp?: number;
}

export interface GuardrailCheckDto {
  id: string;
  label: string;
  tier: 'L0' | 'L1' | 'L2' | 'L3';
  status: 'pass' | 'warn' | 'blocked';
  message: string;
}

export interface GuardrailEvalValue {
  overall: 'pass' | 'warn' | 'blocked';
  checks: GuardrailCheckDto[];
}

export interface GuardrailEvalEvent {
  type?: 'CUSTOM';
  name: 'goalroute.guardrail_eval';
  value: GuardrailEvalValue;
  timestamp?: number;
}

export interface MemoryRecallItemDto {
  memoryId: string;
  kind: MemoryKind | (string & {});
  content: string;
}

export interface MemoryRecallValue {
  memoryIds: string[];
  items: MemoryRecallItemDto[];
  optimismRatio?: number;
}

export interface MemoryRecallEvent {
  type?: 'CUSTOM';
  name: 'goalroute.memory_recall';
  value: MemoryRecallValue;
  timestamp?: number;
}

export type GenUiCardType =
  | 'capacity_tune'
  | 'pareto_compare'
  | 'mus_xray'
  | 'friction_break'
  | 'approval_diff';

export interface GenUiCardValue {
  cardType: GenUiCardType;
  title: string;
  data: Record<string, unknown>;
}

export interface GenUiCardEvent {
  type?: 'CUSTOM';
  name: 'goalroute.gen_ui_card';
  value: GenUiCardValue;
  timestamp?: number;
}

export type GoalRouteCustomEvent =
  | ControlStepEvent
  | CriticEvalEvent
  | SolverTelemetryEvent
  | GuardrailEvalEvent
  | MemoryRecallEvent
  | GenUiCardEvent;

// ---------------------------------------------------------------------------
// 5.2 Wave 2 个人微信 Personal Agent 通道（iLink + 网页模拟器）
// ---------------------------------------------------------------------------

export type WechatMode = 'SIMULATOR' | 'ILINK';
export type WechatBindingStatus = 'UNBOUND' | 'WAITING_SCAN' | 'BOUND';

export interface WechatRecentMessageDto {
  id: string;
  direction: 'in' | 'out';
  text: string;
  proposalId: string | null;
  createdAt: string;
}

export type WeChatMessageDto = WechatRecentMessageDto;

export interface WechatStatusDto {
  mode: WechatMode;
  status: WechatBindingStatus;
  displayName: string | null;
  qrUrl: string | null;
  lastActiveAt: string | null;
  recentMessages: WechatRecentMessageDto[];
}

export interface WechatBindCodeRequest {
  mode: WechatMode;
}

export interface WechatBindCodeResponseDto {
  status: 'WAITING_SCAN' | 'BOUND';
  mode: WechatMode;
  qrPayload: string | null;
  expiresInSec: number;
  note: string;
}

export type WechatSimulateIntent =
  | 'plan_adjust'
  | 'confirm_proposal'
  | 'friction_break'
  | 'status_query';

export interface WechatSimulateRequest {
  text: string;
  goalId?: string | null;
}

export interface WechatActionCardDto {
  title: string;
  summary: string;
  confirmPhrase: string;
}

export interface WechatSimulateResponseDto {
  replyText: string;
  intent: WechatSimulateIntent;
  proposalId: string | null;
  actionCard: WechatActionCardDto | null;
  confirmed: boolean;
}

// ---------------------------------------------------------------------------
// 5.3 Wave 2 外部现实遥测雷达（GRTP-v1 安全暂存箱）
// ---------------------------------------------------------------------------

export type TelemetrySource = 'github' | 'leetcode' | 'anki' | 'wakatime' | 'mcp' | 'webhook';
export type TelemetryRecordStatus = 'PENDING' | 'CONFIRMED' | 'DISMISSED';

export interface TelemetryIngestRequest {
  source: TelemetrySource;
  externalEventId: string;
  goalId?: string | null;
  taskId?: string | null;
  title: string;
  summary: string;
  observedMinutes: number;
  payload?: Record<string, unknown>;
}

export interface PendingTelemetryDto {
  recordId: string;
  source: TelemetrySource;
  externalEventId?: string;
  goalId: string | null;
  taskId: string | null;
  title: string;
  summary: string;
  observedMinutes: number;
  status: TelemetryRecordStatus;
  payload?: Record<string, unknown>;
  createdAt: string;
  resolvedAt?: string | null;
  logId?: string | null;
}

export interface PendingTelemetryListDto {
  items: PendingTelemetryDto[];
}

export interface ConfirmTelemetryRecordRequest {
  action: 'confirm_log' | 'dismiss';
  taskId?: string | null;
  minutes?: number;
}

// ---------------------------------------------------------------------------
// 5.4 Wave 2 SM-2 防遗忘每日复习持久化
// ---------------------------------------------------------------------------

export type Sm2Quality = 0 | 1 | 2 | 3 | 4 | 5;

export interface ReviewCardDto {
  cardId: string;
  goalId: string | null;
  taskId: string | null;
  front: string;
  back: string;
  easinessFactor: number;
  intervalDays: number;
  repetitions: number;
  dueDate: string;
  lastReviewedAt?: string | null;
}

export interface DueReviewCardsResponseDto {
  dueCount: number;
  items: ReviewCardDto[];
}

export interface CreateReviewCardRequest {
  goalId?: string | null;
  taskId?: string | null;
  front: string;
  back: string;
}

export interface GradeReviewCardRequest {
  quality: Sm2Quality;
}

export interface GradeReviewCardResponseDto {
  cardId: string;
  easinessFactor: number;
  intervalDays: number;
  repetitions: number;
  nextDueDate: string;
}

// ---------------------------------------------------------------------------
// 6.2 Round 3 夜间复盘整理（Sleep-Time Compute）与个人方法卡
// ---------------------------------------------------------------------------

export interface PersonalSkillDto {
  skillId: string;
  slug: string;
  title: string;
  triggerCondition: string;
  strategy: string;
  markdownBody: string;
  enabled: boolean;
  confidence: number;
  sourceLogCount: number;
  updatedAt: string;
}

export interface PersonalSkillsListDto {
  items: PersonalSkillDto[];
}

export interface UpdatePersonalSkillRequest {
  enabled?: boolean;
  title?: string;
  triggerCondition?: string;
  strategy?: string;
  markdownBody?: string;
}

export interface DreamConsolidateResponseDto {
  durationMs: number;
  optimismRatio: number;
  consolidatedMemories: number;
  supersededMemories: number;
  morningBrief: string;
  distilledSkills: PersonalSkillDto[];
}

// ---------------------------------------------------------------------------
// 6.3 Round 3 原生对外双协议：MCP Server + A2A Agent Card + 主动心跳推微信
// ---------------------------------------------------------------------------

export interface A2AAgentSkillDto {
  id: string;
  name: string;
  description: string;
  tags?: string[];
  readOnly?: boolean;
}

export interface A2AAgentCardDto {
  name: string;
  description?: string;
  version: string;
  protocol: string;
  url?: string;
  mcpEndpoint: string;
  capabilities: string[];
  skills: A2AAgentSkillDto[];
  authentication?: {
    schemes: string[];
  };
}

export interface McpJsonRpcRequest {
  jsonrpc?: '2.0';
  id: string | number;
  method: 'initialize' | 'tools/list' | 'tools/call' | (string & {});
  params?: Record<string, unknown>;
}

export interface McpJsonRpcErrorDto {
  code: number;
  message: string;
  data?: unknown;
}

export interface McpJsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: Record<string, unknown>;
  error?: McpJsonRpcErrorDto;
}

export interface McpToolSummaryDto {
  name: string;
  description: string;
  access: 'read' | 'proposal_only';
  requiresConfirmApply: boolean;
  inputSchema?: Record<string, unknown>;
}

export interface McpClientSnippetDto {
  client: 'cursor' | 'claude_desktop' | 'openclaw' | (string & {});
  label: string;
  format: 'json' | 'yaml' | 'shell' | (string & {});
  snippet: string;
  note?: string;
}

export interface McpManifestDto {
  serverName: string;
  version: string;
  protocolVersion: string;
  mcpEndpoint: string;
  agentCardEndpoint: string;
  authModes: string[];
  status: 'ready' | 'degraded' | (string & {});
  tools: McpToolSummaryDto[];
  clientSnippets: McpClientSnippetDto[];
}

export interface HeartbeatDispatchResponseDto {
  dispatched: boolean;
  alertCount: number;
  wechatMessage: WechatRecentMessageDto;
  brief: string;
}
