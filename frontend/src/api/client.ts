import { IS_API } from '../data/source';
import type {
  AgentMessageCreateDto,
  AgentSessionDetailDto,
  AgentSessionDto,
  AgentSessionListDto,
  AttemptDto,
  CommandPayload,
  ConfirmationDto,
  ConfirmPayload,
  ExecutionLogCorrectDto,
  ExecutionLogCreateDto,
  ExecutionLogListDto,
  GoalCalendarDto,
  GoalDetailDto,
  GoalDto,
  GoalStatsDto,
  PlanningTraceDto,
  ProposalDto,
  ProposalUpdatePayload,
  TaskStatusUpdateDto,
} from './adapter';
import {
  mockBreakTaskFriction,
  mockCallMcpRpc,
  mockConfirmTelemetryRecord,
  mockCreateMemoryEvent,
  mockCreateProposalFromSimulation,
  mockCreateReviewCard,
  mockCreateRollbackProposal,
  mockCreateWechatBindCode,
  mockDeleteMemoryEvent,
  mockDeletePersonalSkill,
  mockDismissPatrolAlert,
  mockDispatchWechatHeartbeat,
  mockGetAgentDiscoveryCard,
  mockGetCognitiveProfile,
  mockGetDueReviewCards,
  mockGetGlobalCalendar,
  mockGetGoalTimeline,
  mockGetGoalTimelineSnapshot,
  mockGetMcpManifest,
  mockGetMemoryGraph,
  mockGetPatrolAlerts,
  mockGetProposalRebasePreview,
  mockGetWechatStatus,
  mockGradeReviewCard,
  mockIngestTelemetry,
  mockListPendingTelemetry,
  mockListPersonalSkills,
  mockRunPatrol,
  mockSimulatePareto,
  mockSimulateTelemetrySample,
  mockSimulateWechatMessage,
  mockTriggerDreamConsolidate,
  mockUpdatePersonalSkill,
} from './mock20';
import type {
  A2AAgentCardDto,
  CognitiveProfileDto,
  ConfirmTelemetryDto,
  ConfirmTelemetryRecordRequest,
  CreateMemoryEventRequest,
  CreateProposalFromSimulationRequest,
  CreateReviewCardRequest,
  DreamConsolidateResponseDto,
  DueReviewCardsResponseDto,
  FrictionBreakRequest,
  FrictionBreakResponseDto,
  GlobalCalendarResponseDto,
  GoalTimelineResponseDto,
  GoalTimelineSnapshotDto,
  GradeReviewCardRequest,
  GradeReviewCardResponseDto,
  HeartbeatDispatchResponseDto,
  McpJsonRpcRequest,
  McpJsonRpcResponse,
  McpManifestDto,
  MemoryGraphResponseDto,
  MemoryNodeDto,
  ParetoSimulateRequest,
  ParetoSimulateResponseDto,
  PatrolAlertDto,
  PatrolAlertsResponseDto,
  PendingTelemetryDto,
  PendingTelemetryListDto,
  PersonalSkillDto,
  PersonalSkillsListDto,
  RebasePreviewResponseDto,
  ReviewCardDto,
  TelemetryIngestRequest,
  TelemetryRecordStatus,
  TelemetrySource,
  UpdatePersonalSkillRequest,
  WechatBindCodeRequest,
  WechatBindCodeResponseDto,
  WechatSimulateRequest,
  WechatSimulateResponseDto,
  WechatStatusDto,
} from './types20';

export * from './types20';

const BASE_URL = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1').replace(/\/$/, '');
const ROOT_URL = BASE_URL.replace(/\/api\/v1$/, '');
const CSRF_COOKIE = 'XSRF-TOKEN';
const CSRF_HEADER = 'X-XSRF-TOKEN';

export interface AuthUserDto {
  userId: string;
  email: string;
  displayName: string;
  timezone: string;
}

/** 后端错误信封 `{error:{code,message,details?,requestId?}}`。 */
export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  readonly requestId: string | undefined;

  constructor(status: number, code: string, message: string, details?: unknown, requestId?: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

function readCookie(name: string): string | null {
  const prefix = `${name}=`;
  for (const part of document.cookie.split('; ')) {
    if (part.startsWith(prefix)) return decodeURIComponent(part.slice(prefix.length));
  }
  return null;
}

async function ensureCsrfToken(): Promise<string | null> {
  const existing = readCookie(CSRF_COOKIE);
  if (existing) return existing;
  await fetch(`${BASE_URL}/auth/csrf`, { credentials: 'include', headers: { Accept: 'application/json' } });
  return readCookie(CSRF_COOKIE);
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  baseUrl?: string;
  skipCsrf?: boolean;
}

function isMockFallbackableError(error: unknown): boolean {
  if (error instanceof HttpError) {
    return error.status === 404 || error.status === 501;
  }
  if (error instanceof TypeError) return true;
  if (error instanceof Error) {
    return /failed to fetch|networkerror|load failed|fetch failed|econnrefused|failed to parse url/i.test(
      error.message,
    );
  }
  return false;
}

/**
 * GoalRoute 2.0 平滑降级包装器：
 * - 非 API 构建（`!IS_API`）直接返回 `mock20` 动态演示数据；
 * - API 构建下若后端尚未合并对应端点返回 `404`/`501` 或网络不可达，平滑回退至 `mock20`；
 * - 其他真实业务/鉴权错误（401/403/409/422/500 等）原样抛出。
 */
async function withMockFallback<T>(call: () => Promise<T>, fallback: () => T): Promise<T> {
  if (!IS_API) return fallback();
  try {
    return await call();
  } catch (error) {
    if (isMockFallbackableError(error)) {
      return fallback();
    }
    throw error;
  }
}

async function request<T>(path: string, options: RequestOptions = {}, _retriedCsrf = false): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json', ...options.headers };
  if (method !== 'GET' && !options.skipCsrf) {
    const token = await ensureCsrfToken();
    if (token) headers[CSRF_HEADER] = token;
  }
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';

  const prefix = options.baseUrl ?? BASE_URL;
  const response = await fetch(`${prefix}${path}`, {
    method,
    headers,
    credentials: 'include',
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  let payload: unknown = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const envelope = payload as { error?: { code?: string; message?: string; details?: unknown; requestId?: string } } | null;
    const errCode = envelope?.error?.code ?? `HTTP_${response.status}`;
    // Self-heal stale/mismatched CSRF cookie once on 403 CSRF_TOKEN_INVALID
    if (
      response.status === 403 &&
      errCode === 'CSRF_TOKEN_INVALID' &&
      method !== 'GET' &&
      !options.skipCsrf &&
      !_retriedCsrf
    ) {
      await fetch(`${BASE_URL}/auth/csrf`, {
        credentials: 'include',
        headers: { Accept: 'application/json' },
      });
      return request<T>(path, options, true);
    }
    throw new HttpError(
      response.status,
      errCode,
      envelope?.error?.message ?? (text || response.statusText),
      envelope?.error?.details,
      envelope?.error?.requestId,
    );
  }

  return payload as T;
}

export function isAuthError(error: unknown): boolean {
  return error instanceof HttpError && error.status === 401;
}

export function messageOf(error: unknown): string {
  if (error instanceof HttpError) {
    // 没有后端错误信封时（例如网关或框架直接返回 5xx），message 可能是原始响应体
    // （JSON / HTML）。这类内容不该上屏：只给状态码与一句中文，避免信息泄漏和中英混排。
    if (/^HTTP_\d+$/.test(error.code)) {
      return `服务返回异常（HTTP ${error.status}），请重试；若持续失败请联系管理员`;
    }
    return `${error.code}：${error.message}`;
  }
  if (error instanceof Error) {
    // 浏览器原生网络错误只给英文「Failed to fetch」：统一换成中文，避免失败态中英混排。
    if (error.name === 'TypeError' || /failed to fetch|networkerror|load failed/i.test(error.message)) {
      return '无法连接后端（网络错误），请确认后端已启动或网络可用后重试';
    }
    return error.message;
  }
  return String(error);
}

export function newIdempotencyKey(): string {
  return globalThis.crypto.randomUUID();
}

export function login(email: string, password: string): Promise<AuthUserDto> {
  return request<AuthUserDto>('/auth/login', { method: 'POST', body: { email, password } });
}

export function register(email: string, password: string, displayName: string): Promise<AuthUserDto> {
  return request<AuthUserDto>('/auth/register', {
    method: 'POST',
    body: { email, password, displayName },
  });
}

export function logout(): Promise<void> {
  return request<void>('/auth/logout', { method: 'POST' });
}

export function me(): Promise<AuthUserDto> {
  return request<AuthUserDto>('/auth/me');
}

export function listGoals(): Promise<GoalDto[]> {
  return request<GoalDto[]>('/goals');
}

export interface GoalDraftDto {
  title: string | null;
  category: string | null;
  priority: '高' | '中' | '低' | null;
  dueDate: string | null;
  weeklyAvailableMinutes: number | null;
  completionCriteria: string | null;
}

export function extractGoalDraft(text: string): Promise<GoalDraftDto> {
  return request<GoalDraftDto>('/assistant/goal-draft', { method: 'POST', body: { text } });
}

export interface AssistantObservations {
  generatedAt: string;
  today: string;
  timezone: string;
  dueSoonDays: number;
  items: Array<{ goalId: string; goalTitle: string; blockedCount: number; overdueCount: number; dueTodayCount: number; dueSoonCount: number }>;
}

export function getAssistantObservations(): Promise<AssistantObservations> {
  return request<AssistantObservations>('/assistant/observations');
}

export interface AssistantPreferences { dueSoonDays: number | null; effectiveDueSoonDays: number }
export function getAssistantPreferences(): Promise<AssistantPreferences> {
  return request<AssistantPreferences>('/assistant/preferences');
}
export function updateAssistantPreferences(dueSoonDays: number | null, expectedDueSoonDays?: number | null): Promise<AssistantPreferences> {
  return request<AssistantPreferences>('/assistant/preferences', { method: 'PUT', body: {
    dueSoonDays, ...(expectedDueSoonDays !== undefined ? { expectedDueSoonDays } : {}),
  } });
}

export function getGoal(goalId: string): Promise<GoalDetailDto> {
  return request<GoalDetailDto>(`/goals/${encodeURIComponent(goalId)}`);
}

export function createGoal(payload: {
  title: string;
  category: string;
  priority: string;
  dueDate: string;
  weeklyAvailableMinutes: number;
  completionCriteria: string;
  sourceMessageId?: string;
}): Promise<GoalDto> {
  return request<GoalDto>('/goals', { method: 'POST', body: payload });
}

export function updateGoal(
  goalId: string,
  payload: {
    sourceVersion: string;
    title?: string;
    description?: string | null;
    category?: string | null;
    priority?: string;
    dueDate?: string | null;
    weeklyAvailableMinutes?: number | null;
    completionCriteria?: string | null;
  },
): Promise<GoalDto> {
  return request<GoalDto>(`/goals/${encodeURIComponent(goalId)}`, {
    method: 'PATCH',
    body: payload,
  });
}

export function createAttempt(
  goalId: string,
  payload: { clientRequestId: string; mode: 'INITIAL' | 'ADJUSTMENT'; intent?: string },
): Promise<AttemptDto> {
  return request<AttemptDto>(`/goals/${encodeURIComponent(goalId)}/planning-attempts`, {
    method: 'POST',
    body: payload,
  });
}

export function findAttempt(goalId: string, clientRequestId: string): Promise<AttemptDto> {
  const query = new URLSearchParams({ clientRequestId });
  return request<AttemptDto>(`/goals/${encodeURIComponent(goalId)}/planning-attempts?${query}`);
}

export function cancelAttempt(goalId: string, attemptId: string): Promise<AttemptDto> {
  return request<AttemptDto>(
    `/goals/${encodeURIComponent(goalId)}/planning-attempts/${encodeURIComponent(attemptId)}/cancel`,
    { method: 'POST' },
  );
}

export function getGoalStats(goalId: string): Promise<GoalStatsDto> {
  return request<GoalStatsDto>(`/goals/${encodeURIComponent(goalId)}/stats`);
}

export interface GoalAuditItemDto {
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

export interface GoalAuditsDto {
  goalId: string;
  sourceVersion: string;
  items: GoalAuditItemDto[];
}

export function getGoalAudits(goalId: string, limit = 20): Promise<GoalAuditsDto> {
  return request<GoalAuditsDto>(
    `/goals/${encodeURIComponent(goalId)}/audits?limit=${limit}`,
  );
}

export function getGoalCalendar(
  goalId: string,
  timezone?: string,
): Promise<GoalCalendarDto> {
  const query = timezone ? `?timezone=${encodeURIComponent(timezone)}` : '';
  return request<GoalCalendarDto>(`/goals/${encodeURIComponent(goalId)}/calendar${query}`);
}

export function listGoalProposals(goalId: string): Promise<ProposalDto[]> {
  return request<ProposalDto[]>(`/goals/${encodeURIComponent(goalId)}/proposals`);
}

export function getProposal(proposalId: string): Promise<ProposalDto> {
  return request<ProposalDto>(`/proposals/${encodeURIComponent(proposalId)}`);
}

export function updateProposal(proposalId: string, payload: ProposalUpdatePayload): Promise<ProposalDto> {
  return request<ProposalDto>(`/proposals/${encodeURIComponent(proposalId)}`, { method: 'PUT', body: payload });
}

export function rejectProposal(
  proposalId: string,
  payload: { proposalRevision: number; reason: string | null },
): Promise<ProposalDto> {
  return request<ProposalDto>(`/proposals/${encodeURIComponent(proposalId)}/reject`, {
    method: 'POST',
    body: payload,
  });
}

export function confirmProposal(
  proposalId: string,
  payload: ConfirmPayload,
  idempotencyKey: string,
): Promise<ConfirmationDto & { telemetry?: ConfirmTelemetryDto | null }> {
  return request<ConfirmationDto & { telemetry?: ConfirmTelemetryDto | null }>(
    `/proposals/${encodeURIComponent(proposalId)}/confirm`,
    {
      method: 'POST',
      body: payload,
      headers: { 'Idempotency-Key': idempotencyKey },
    },
  );
}

export function checkConfirmation(proposalId: string, confirmationId: string): Promise<ConfirmationDto> {
  return request<ConfirmationDto>(`/proposals/${encodeURIComponent(proposalId)}/confirmations/${encodeURIComponent(confirmationId)}`);
}

export function checkConfirmationRequest(proposalId: string, key: string): Promise<ConfirmationDto> {
  return request<ConfirmationDto>(`/proposals/${encodeURIComponent(proposalId)}/confirmation`, {
    headers: { 'Idempotency-Key': key },
  });
}

export interface TaskUpdatePayload {
  sourceVersion: string;
  title?: string;
  status?: string;
  dueDate?: string | null;
  priority?: string;
  plannedMinutes?: number;
  completionCriteria?: string;
}

export function updateTaskStatus(
  taskId: string,
  payload: TaskUpdatePayload,
): Promise<TaskStatusUpdateDto> {
  return request<TaskStatusUpdateDto>(`/tasks/${encodeURIComponent(taskId)}`, {
    method: 'PATCH',
    body: payload,
  });
}

export function listExecutionLogs(taskId: string): Promise<ExecutionLogListDto> {
  return request<ExecutionLogListDto>(`/tasks/${encodeURIComponent(taskId)}/execution-logs`);
}

export function createExecutionLog(
  taskId: string,
  payload: {
    actualMinutes: number;
    content: string;
    blockedReason: string | null;
    recordedAt: string | null;
  },
  idempotencyKey: string,
): Promise<ExecutionLogCreateDto> {
  return request<ExecutionLogCreateDto>(`/tasks/${encodeURIComponent(taskId)}/execution-logs`, {
    method: 'POST',
    body: payload,
    headers: { 'Idempotency-Key': idempotencyKey },
  });
}

export function correctExecutionLog(
  taskId: string,
  logId: string,
  payload: { actualMinutes: number; content: string },
): Promise<ExecutionLogCorrectDto> {
  return request<ExecutionLogCorrectDto>(
    `/tasks/${encodeURIComponent(taskId)}/execution-logs/${encodeURIComponent(logId)}`,
    { method: 'PATCH', body: payload },
  );
}

export interface DemoSeedDto {
  seeded: boolean;
  goalIds: string[];
  goalCount: number;
  taskCount: number;
  logCount: number;
}

export interface DemoResetDto {
  removedGoals: number;
}

/** 演示数据接口只在后端 `DEMO_DATA_ENABLED=true` 且非生产档位时可用。 */
export function seedDemoData(): Promise<DemoSeedDto> {
  return request<DemoSeedDto>('/demo/seed', { method: 'POST' });
}

export function resetDemoData(): Promise<DemoResetDto> {
  return request<DemoResetDto>('/demo/reset', { method: 'POST' });
}

export type { CommandPayload };

/** R5：读取一次生成尝试的只读规划轨迹。 */
export function getAttemptTrace(goalId: string, attemptId: string): Promise<PlanningTraceDto> {
  return request<PlanningTraceDto>(
    `/goals/${encodeURIComponent(goalId)}/planning-attempts/${encodeURIComponent(attemptId)}/trace`,
  );
}

/** R12：会话列表（本人、按最近活动倒序）。 */
export function listAgentSessions(limit = 20, offset = 0, goalId?: string, generalOnly = false, search?: string): Promise<AgentSessionListDto> {
  const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  if (goalId) query.set('goalId', goalId);
  if (generalOnly) query.set('scope', 'general');
  if (search) query.set('search', search);
  return request<AgentSessionListDto>(`/agent-sessions?${query}`);
}

export function renameAgentSession(sessionId: string, title: string): Promise<AgentSessionDto> {
  return request<AgentSessionDto>(`/agent-sessions/${encodeURIComponent(sessionId)}`, { method: 'PATCH', body: { title } });
}

export function createAgentSession(payload: {
  goalId?: string | null;
  title?: string | null;
}, key?: string): Promise<AgentSessionDto> {
  return request<AgentSessionDto>('/agent-sessions', { method: 'POST', body: payload,
    headers: key ? { 'Idempotency-Key': key } : undefined });
}

export function getAgentSession(sessionId: string): Promise<AgentSessionDetailDto> {
  return request<AgentSessionDetailDto>(`/agent-sessions/${encodeURIComponent(sessionId)}`);
}

/** 追加消息：服务端分配 `sequenceNo`，幂等键必须是 UUID。 */
export function appendAgentMessage(
  sessionId: string,
  payload: { role: 'USER' | 'ASSISTANT' | 'TOOL' | 'SYSTEM'; content: string },
  idempotencyKey: string,
): Promise<AgentMessageCreateDto> {
  return request<AgentMessageCreateDto>(`/agent-sessions/${encodeURIComponent(sessionId)}/messages`, {
    method: 'POST',
    body: payload,
    headers: { 'Idempotency-Key': idempotencyKey },
  });
}

export function replyToAgentMessage(sessionId: string, messageId: string): Promise<AgentMessageCreateDto> {
  return request<AgentMessageCreateDto>(`/agent-sessions/${encodeURIComponent(sessionId)}/messages/${encodeURIComponent(messageId)}/reply`, {
    method: 'POST',
  });
}

/** 密钥状态：database/environment 表示可用；undecryptable 需重新填写。 */
export type ModelApiKeyState = 'database' | 'environment' | 'missing' | 'undecryptable';

export interface ModelSettingsSourcesDto {
  provider: string;
  baseUrl: string;
  modelName: string;
  apiKey: string;
  timeoutSeconds: string;
}

export interface ModelSettingsEnvDto {
  provider: string;
  baseUrl: string;
  modelName: string;
  timeoutSeconds: number;
  apiKeyConfigured: boolean;
}

export interface ModelSettingsDto {
  provider: string;
  baseUrl: string;
  modelName: string;
  timeoutSeconds: number;
  apiKeyConfigured: boolean;
  apiKeyState: ModelApiKeyState;
  apiKeyLast4: string | null;
  apiKeySource: string;
  sources: ModelSettingsSourcesDto;
  effective: string;
  fallback: boolean;
  fallbackReason: string | null;
  networkEgress: boolean;
  envDefaults: ModelSettingsEnvDto;
  updatedAt: string | null;
  updatedByUserId: number | null;
}

export interface ModelSettingsUpdatePayload {
  provider: string;
  baseUrl: string;
  modelName: string;
  timeoutSeconds: number;
  /** null = 保持已保存的密钥；空串 = 清除。 */
  apiKey: string | null;
  clearApiKey?: boolean;
}

export interface ConnectionTestPayload {
  provider?: string;
  baseUrl?: string;
  modelName?: string;
  timeoutSeconds?: number;
  /** 留空时复用已保存的密钥。 */
  apiKey?: string | null;
}

export interface ConnectionTestDto {
  ok: boolean;
  reasonCode: string;
  message: string;
  httpStatus: number | null;
  latencyMs: number;
  missingFields: string[] | null;
}

/** 当前生效的模型配置（密钥只回显存在性与末四位）。 */
export function getModelSettings(): Promise<ModelSettingsDto> {
  return request<ModelSettingsDto>('/model-settings');
}

/** 保存后下一次生成立即生效，无需重启后端容器。 */
export function saveModelSettings(
  payload: ModelSettingsUpdatePayload,
): Promise<ModelSettingsDto> {
  return request<ModelSettingsDto>('/model-settings', { method: 'PUT', body: payload });
}

/** 用最小请求验证 Base URL + 密钥 + 模型名可用。 */
export function testModelConnection(payload: ConnectionTestPayload): Promise<ConnectionTestDto> {
  return request<ConnectionTestDto>('/model-settings/test-connection', {
    method: 'POST',
    body: payload,
  });
}

// ---------------------------------------------------------------------------
// GoalRoute 2.0 Wave 1 REST 客户端（8 组端点，支持平滑降级至 mock20）
// ---------------------------------------------------------------------------

/** 3.1 时间坍缩帕累托沙盘与 MUS 冲突 X-Ray 试算（只读零写库）。 */
export function simulatePareto(
  goalId: string,
  payload: ParetoSimulateRequest = {},
): Promise<ParetoSimulateResponseDto> {
  return withMockFallback(
    () =>
      request<ParetoSimulateResponseDto>(
        `/goals/${encodeURIComponent(goalId)}/simulate-pareto`,
        { method: 'POST', body: payload },
      ),
    () => mockSimulatePareto(goalId, payload),
  );
}

/** 3.1 将帕累托或 MUS 解套方案转为标准待审 Proposal（不绕过 Confirm Apply）。 */
export function createProposalFromSimulation(
  goalId: string,
  payload: CreateProposalFromSimulationRequest,
): Promise<ProposalDto> {
  return withMockFallback(
    () =>
      request<ProposalDto>(
        `/goals/${encodeURIComponent(goalId)}/proposals/from-simulation`,
        { method: 'POST', body: payload },
      ),
    () => mockCreateProposalFromSimulation(goalId, payload),
  );
}

/** 3.2 跨目标全局整合日历与多目标周负荷分布。 */
export function getGlobalCalendar(from: string, to: string): Promise<GlobalCalendarResponseDto> {
  const query = new URLSearchParams({ from, to });
  return withMockFallback(
    () => request<GlobalCalendarResponseDto>(`/calendar/global?${query}`),
    () => mockGetGlobalCalendar(from, to),
  );
}

/** 3.3 防拖延 5 分钟微步粉碎机 / 受阻任务一键细化。 */
export function breakTaskFriction(
  taskId: string,
  payload: FrictionBreakRequest = {},
): Promise<FrictionBreakResponseDto> {
  return withMockFallback(
    () =>
      request<FrictionBreakResponseDto>(
        `/tasks/${encodeURIComponent(taskId)}/friction-break`,
        { method: 'POST', body: payload },
      ),
    () => mockBreakTaskFriction(taskId, payload),
  );
}

/** 3.4 获取目标计划演化时光机版本胶片列表。 */
export function getGoalTimeline(goalId: string): Promise<GoalTimelineResponseDto> {
  return withMockFallback(
    () => request<GoalTimelineResponseDto>(`/goals/${encodeURIComponent(goalId)}/timeline`),
    () => mockGetGoalTimeline(goalId),
  );
}

/** 3.4 只读重建目标在指定修订版本的完整计划快照。 */
export function getGoalTimelineSnapshot(
  goalId: string,
  revision: number,
): Promise<GoalTimelineSnapshotDto> {
  return withMockFallback(
    () =>
      request<GoalTimelineSnapshotDto>(
        `/goals/${encodeURIComponent(goalId)}/timeline/${encodeURIComponent(String(revision))}`,
      ),
    () => mockGetGoalTimelineSnapshot(goalId, revision),
  );
}

/** 3.4 生成强制保留期间 COMPLETED 任务的安全回滚待审提案。 */
export function createRollbackProposal(goalId: string, revision: number): Promise<ProposalDto> {
  return withMockFallback(
    () =>
      request<ProposalDto>(
        `/goals/${encodeURIComponent(goalId)}/timeline/${encodeURIComponent(String(revision))}/rollback-proposal`,
        { method: 'POST' },
      ),
    () => mockCreateRollbackProposal(goalId, revision),
  );
}

/** 3.4 发生 409 版本冲突时的三方 Rebase 合并预览。 */
export function getProposalRebasePreview(proposalId: string): Promise<RebasePreviewResponseDto> {
  return withMockFallback(
    () =>
      request<RebasePreviewResponseDto>(
        `/proposals/${encodeURIComponent(proposalId)}/rebase-preview`,
      ),
    () => mockGetProposalRebasePreview(proposalId),
  );
}

/** 3.5 读取个人认知孪生画像（工时乐观系数、24h 能量曲线、摩擦候选）。 */
export function getCognitiveProfile(): Promise<CognitiveProfileDto> {
  return withMockFallback(
    () => request<CognitiveProfileDto>('/assistant/cognitive-profile'),
    () => mockGetCognitiveProfile(),
  );
}

/** 3.5 读取主动巡检提醒列表（默认触发惰性巡检 tick）。 */
export function getPatrolAlerts(tick = true): Promise<PatrolAlertsResponseDto> {
  const query = new URLSearchParams({ tick: String(tick) });
  return withMockFallback(
    () => request<PatrolAlertsResponseDto>(`/assistant/patrol/alerts?${query}`),
    () => mockGetPatrolAlerts(tick),
  );
}

/** 3.5 主动触发一轮全量巡检并返回最新告警。 */
export function runPatrol(): Promise<PatrolAlertsResponseDto> {
  return withMockFallback(
    () => request<PatrolAlertsResponseDto>('/assistant/patrol/run', { method: 'POST' }),
    () => mockRunPatrol(),
  );
}

/** 3.5 忽略指定巡检提醒。 */
export function dismissPatrolAlert(alertId: string): Promise<PatrolAlertDto> {
  return withMockFallback(
    () =>
      request<PatrolAlertDto>(
        `/assistant/patrol/alerts/${encodeURIComponent(alertId)}/dismiss`,
        { method: 'POST' },
      ),
    () => mockDismissPatrolAlert(alertId),
  );
}

/** 3.5 读取可审计情景记忆图谱。 */
export function getMemoryGraph(): Promise<MemoryGraphResponseDto> {
  return withMockFallback(
    () => request<MemoryGraphResponseDto>('/memory/graph'),
    () => mockGetMemoryGraph(),
  );
}

/** 3.5 手动新增一条可审计情景记忆。 */
export function createMemoryEvent(payload: CreateMemoryEventRequest): Promise<MemoryNodeDto> {
  return withMockFallback(
    () => request<MemoryNodeDto>('/memory/events', { method: 'POST', body: payload }),
    () => mockCreateMemoryEvent(payload),
  );
}

/** 3.5 真实物理删除一条情景记忆（服务端返回 204 No Content）。 */
export function deleteMemoryEvent(eventId: string): Promise<void> {
  return withMockFallback(
    () => request<void>(`/memory/events/${encodeURIComponent(eventId)}`, { method: 'DELETE' }),
    () => mockDeleteMemoryEvent(eventId),
  );
}

// ---------------------------------------------------------------------------
// GoalRoute 2.0 Wave 2 REST 客户端（微信通道、GRTP 遥测雷达、SM-2 复习卡）
// ---------------------------------------------------------------------------

/** 5.2 获取个人微信通道绑定状态与近期消息。 */
export function getWechatStatus(): Promise<WechatStatusDto> {
  return withMockFallback(
    () => request<WechatStatusDto>('/channels/wechat/status'),
    () => mockGetWechatStatus(),
  );
}

/** 5.2 生成微信 iLink 绑定码或切换为本地模拟器。 */
export function createWechatBindCode(
  payload: WechatBindCodeRequest,
): Promise<WechatBindCodeResponseDto> {
  return withMockFallback(
    () =>
      request<WechatBindCodeResponseDto>('/channels/wechat/bind-code', {
        method: 'POST',
        body: payload,
      }),
    () => mockCreateWechatBindCode(payload),
  );
}

/** 5.2 通过网页微信模拟器发送一条用户指令。 */
export function simulateWechatMessage(
  payload: WechatSimulateRequest,
): Promise<WechatSimulateResponseDto> {
  return withMockFallback(
    () =>
      request<WechatSimulateResponseDto>('/channels/wechat/simulate', {
        method: 'POST',
        body: payload,
      }),
    () => mockSimulateWechatMessage(payload),
  );
}

/** 5.3 GRTP 外部遥测入站（仅幂等写入暂存箱，绝不直接改计划）。 */
export function ingestTelemetry(payload: TelemetryIngestRequest): Promise<PendingTelemetryDto> {
  return withMockFallback(
    () => request<PendingTelemetryDto>('/telemetry/ingest', { method: 'POST', body: payload }),
    () => mockIngestTelemetry(payload),
  );
}

/** 5.3 答辩/演示一键注入一条外部遥测样本。 */
export function simulateTelemetrySample(
  source: TelemetrySource,
  goalId?: string,
): Promise<PendingTelemetryDto> {
  const body = goalId ? { source, goalId } : { source };
  return withMockFallback(
    () => request<PendingTelemetryDto>('/telemetry/simulate-sample', { method: 'POST', body }),
    () => mockSimulateTelemetrySample(source, goalId),
  );
}

/** 5.3 查询 GRTP 暂存箱中的遥测线索列表。 */
export function listPendingTelemetry(
  status: TelemetryRecordStatus | 'ALL' | (string & {}) = 'PENDING',
): Promise<PendingTelemetryListDto> {
  const query = new URLSearchParams({ status });
  return withMockFallback(
    () => request<PendingTelemetryListDto>(`/telemetry/pending?${query}`),
    () => mockListPendingTelemetry(status),
  );
}

/** 5.3 显式确认转为正式执行日志，或忽略该条暂存遥测。 */
export function confirmTelemetryRecord(
  recordId: string,
  payload: ConfirmTelemetryRecordRequest,
): Promise<PendingTelemetryDto> {
  return withMockFallback(
    () =>
      request<PendingTelemetryDto>(
        `/telemetry/pending/${encodeURIComponent(recordId)}/confirm`,
        { method: 'POST', body: payload },
      ),
    () => mockConfirmTelemetryRecord(recordId, payload),
  );
}

/** 5.4 获取当日到期的 SM-2 防遗忘复习卡。 */
export function getDueReviewCards(goalId?: string): Promise<DueReviewCardsResponseDto> {
  const query = goalId ? `?${new URLSearchParams({ goalId })}` : '';
  return withMockFallback(
    () => request<DueReviewCardsResponseDto>(`/learning/review-cards/due${query}`),
    () => mockGetDueReviewCards(goalId),
  );
}

/** 5.4 新增一张 SM-2 复习卡。 */
export function createReviewCard(payload: CreateReviewCardRequest): Promise<ReviewCardDto> {
  return withMockFallback(
    () => request<ReviewCardDto>('/learning/review-cards', { method: 'POST', body: payload }),
    () => mockCreateReviewCard(payload),
  );
}

/** 5.4 按 0–5 质量分对复习卡打分并计算下一次复习间隔。 */
export function gradeReviewCard(
  cardId: string,
  payload: GradeReviewCardRequest,
): Promise<GradeReviewCardResponseDto> {
  return withMockFallback(
    () =>
      request<GradeReviewCardResponseDto>(
        `/learning/review-cards/${encodeURIComponent(cardId)}/grade`,
        { method: 'POST', body: payload },
      ),
    () => mockGradeReviewCard(cardId, payload),
  );
}

// ---------------------------------------------------------------------------
// GoalRoute 3.0 Round 3 REST & 根路径双协议客户端（夜间复盘、方法卡、MCP/A2A、主动心跳）
// ---------------------------------------------------------------------------

/** 6.2 一键触发夜间复盘整理（Sleep-Time Compute），压缩记忆并提炼个人方法卡。 */
export function triggerDreamConsolidate(): Promise<DreamConsolidateResponseDto> {
  return withMockFallback(
    () =>
      request<DreamConsolidateResponseDto>('/assistant/dream-consolidate', {
        method: 'POST',
      }),
    () => mockTriggerDreamConsolidate(),
  );
}

/** 6.2 获取个人方法卡列表。 */
export function listPersonalSkills(): Promise<PersonalSkillsListDto> {
  return withMockFallback(
    () => request<PersonalSkillsListDto>('/assistant/skills'),
    () => mockListPersonalSkills(),
  );
}

/** 6.2 切换个人方法卡启用状态或编辑内容。 */
export function updatePersonalSkill(
  skillId: string,
  payload: UpdatePersonalSkillRequest,
): Promise<PersonalSkillDto> {
  return withMockFallback(
    () =>
      request<PersonalSkillDto>(`/assistant/skills/${encodeURIComponent(skillId)}`, {
        method: 'PATCH',
        body: payload,
      }),
    () => mockUpdatePersonalSkill(skillId, payload),
  );
}

/** 6.2 删除一张个人方法卡（服务端返回 204 No Content）。 */
export function deletePersonalSkill(skillId: string): Promise<void> {
  return withMockFallback(
    () =>
      request<void>(`/assistant/skills/${encodeURIComponent(skillId)}`, {
        method: 'DELETE',
      }),
    () => mockDeletePersonalSkill(skillId),
  );
}

/** 6.3 获取公开只读 A2A Agent Discovery Card（注意：根路径 `/.well-known/agent.json`，不带 `/api/v1`）。 */
export function getAgentDiscoveryCard(): Promise<A2AAgentCardDto> {
  return withMockFallback(
    async () => {
      const card = await request<A2AAgentCardDto | null>('/.well-known/agent.json', {
        baseUrl: ROOT_URL,
      });
      if (!card || typeof card !== 'object') {
        return mockGetAgentDiscoveryCard();
      }
      return card;
    },
    () => mockGetAgentDiscoveryCard(),
  );
}

/** 6.3 调用标准 JSON-RPC 2.0 MCP Server 根路径端点 `/mcp`（支持会话 Cookie 或可选 `X-MCP-Token`）。 */
export function callMcpRpc(
  payload: McpJsonRpcRequest,
  token?: string,
): Promise<McpJsonRpcResponse> {
  const trimmedToken = token?.trim();
  const headers: Record<string, string> = trimmedToken
    ? { 'X-MCP-Token': trimmedToken }
    : {};
  const rpcBody: McpJsonRpcRequest = {
    jsonrpc: '2.0',
    ...payload,
  };
  return withMockFallback(
    async () => {
      const res = await request<McpJsonRpcResponse | null>('/mcp', {
        method: 'POST',
        baseUrl: ROOT_URL,
        body: rpcBody,
        headers,
        skipCsrf: Boolean(trimmedToken),
      });
      if (!res || typeof res !== 'object') {
        return mockCallMcpRpc(rpcBody);
      }
      return res;
    },
    () => mockCallMcpRpc(rpcBody),
  );
}

/** 6.3 获取已注册 MCP 工具清单与 Cursor / Claude Desktop / OpenClaw 一键配置片段。 */
export function getMcpManifest(): Promise<McpManifestDto> {
  return withMockFallback(
    () => request<McpManifestDto>('/integrations/mcp/manifest'),
    () => mockGetMcpManifest(),
  );
}

/** 6.3 触发一次真实主动巡检心跳并推送至微信模拟器消息流。 */
export function dispatchWechatHeartbeat(): Promise<HeartbeatDispatchResponseDto> {
  return withMockFallback(
    () =>
      request<HeartbeatDispatchResponseDto>('/channels/heartbeat/dispatch', {
        method: 'POST',
      }),
    () => mockDispatchWechatHeartbeat(),
  );
}
