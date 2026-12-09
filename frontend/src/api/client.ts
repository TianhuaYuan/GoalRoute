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

const BASE_URL = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1').replace(/\/$/, '');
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
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH';
  body?: unknown;
  headers?: Record<string, string>;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json', ...options.headers };
  if (method !== 'GET') {
    const token = await ensureCsrfToken();
    if (token) headers[CSRF_HEADER] = token;
  }
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';

  const response = await fetch(`${BASE_URL}${path}`, {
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
    throw new HttpError(
      response.status,
      envelope?.error?.code ?? `HTTP_${response.status}`,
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
): Promise<ConfirmationDto> {
  return request<ConfirmationDto>(`/proposals/${encodeURIComponent(proposalId)}/confirm`, {
    method: 'POST',
    body: payload,
    headers: { 'Idempotency-Key': idempotencyKey },
  });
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
