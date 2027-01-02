import dayjs from 'dayjs';

const BASE_URL = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1'
).replace(/\/$/, '');

const CSRF_HEADER = 'X-XSRF-TOKEN';
const CSRF_COOKIE_CANDIDATES = ['gr_csrf', 'XSRF-TOKEN'] as const;
const FALLBACK_HTTP_STATUSES = new Set([401, 404, 501, 503]);

// ---------------------------------------------------------------------------
// Locked Public Types (Contract §6.3, §7.2, §7.3)
// ---------------------------------------------------------------------------

export type PatScope = 'all' | 'mcp' | 'mobile_shortcut' | 'calendar_ics';

export type ExternalMcpStatus = 'UNKNOWN' | 'CONNECTED' | 'DEGRADED' | 'ERROR';

export interface ExternalMcpToolDto {
  name: string;
  description: string;
  inputSchema?: Record<string, unknown>;
}

export interface ExternalMcpServerDto {
  serverId: string;
  name: string;
  endpointUrl: string;
  authHeaderName: string | null;
  hasAuthToken: boolean;
  enabled: boolean;
  cachedTools: ExternalMcpToolDto[];
  lastStatus: ExternalMcpStatus;
  lastCheckedAt: string | null;
}

export interface CreateExternalMcpServerPayload {
  name: string;
  endpointUrl: string;
  authHeaderName?: string | null;
  authToken?: string | null;
  enabled?: boolean;
}

export interface UpdateExternalMcpServerPayload {
  name?: string;
  endpointUrl?: string;
  authHeaderName?: string | null;
  authToken?: string | null;
  enabled?: boolean;
}

export interface DiscoverMcpServerResultDto {
  serverId: string;
  status: ExternalMcpStatus;
  latencyMs: number;
  tools: ExternalMcpToolDto[];
  note: string;
}

export interface CallMcpServerToolResultDto {
  serverId: string;
  toolName: string;
  ok: boolean;
  latencyMs: number;
  result: unknown;
  error?: string | null;
}

export interface PersonalAccessTokenDto {
  tokenId: string;
  name: string;
  scope: PatScope;
  tokenPrefix: string;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface CreatePersonalAccessTokenPayload {
  name: string;
  scope: PatScope;
}

export interface CreatedPersonalAccessTokenDto extends PersonalAccessTokenDto {
  plainToken: string;
}

export interface MobileQuickCapturePayload {
  text: string;
  source?: 'ios_shortcut' | 'android' | 'mobile_web';
  goalId?: string | null;
  plainToken?: string | null;
}

export interface MobileQuickCaptureParsedTask {
  title: string;
  plannedMinutes?: number;
  priority?: string;
  dueHint?: string | null;
}

export interface MobileQuickCaptureResultDto {
  captured: boolean;
  recordId: string;
  summary: string;
  parsedTasks: MobileQuickCaptureParsedTask[];
}

export interface OpenMcpResult<T> {
  data: T;
  source: 'api' | 'demo';
  notice?: string;
}

// ---------------------------------------------------------------------------
// Live Endpoint Resolution (P1-10 Fix) & Cross-Module Event Dispatch
// ---------------------------------------------------------------------------

function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '[::1]';
}

export function resolveLiveMcpEndpoint(path = '/mcp'): string {
  const trimmed = (path ?? '/mcp').trim() || '/mcp';
  const liveOrigin =
    typeof window !== 'undefined' &&
    window.location?.origin &&
    window.location.origin !== 'null'
      ? window.location.origin.replace(/\/$/, '')
      : 'http://localhost:8080';

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const live = new URL(liveOrigin);
      if (
        parsed.hostname === live.hostname ||
        (isLoopbackHost(parsed.hostname) && isLoopbackHost(live.hostname))
      ) {
        return `${liveOrigin}${parsed.pathname}${parsed.search}`;
      }
      return trimmed;
    } catch {
      return `${liveOrigin}/mcp`;
    }
  }

  const normalizedPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return `${liveOrigin}${normalizedPath}`;
}

export function dispatchDataMutated(): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') {
    return;
  }
  try {
    window.dispatchEvent(new CustomEvent('goalroute:data-mutated'));
  } catch {
    // Ignore in restricted environments
  }
}

// ---------------------------------------------------------------------------
// HTTP, CSRF & Normalization Layer
// ---------------------------------------------------------------------------

class OpenMcpHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'OpenMcpHttpError';
    this.status = status;
  }
}

function isMockMode(): boolean {
  const envMode = import.meta.env.VITE_DATA_SOURCE as string | undefined;
  if (envMode === 'mock') return true;
  if (envMode === 'api') return false;
  return typeof __DATA_SOURCE__ !== 'undefined' && __DATA_SOURCE__ === 'mock';
}

function readCookie(name: string): string | null {
  if (typeof document === 'undefined' || !document.cookie) return null;
  const prefix = `${name}=`;
  for (const part of document.cookie.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      const value = trimmed.slice(prefix.length).trim();
      return value ? decodeURIComponent(value) : null;
    }
  }
  return null;
}

function readCsrfCookie(): string | null {
  for (const cookieName of CSRF_COOKIE_CANDIDATES) {
    const token = readCookie(cookieName);
    if (token) return token;
  }
  return null;
}

async function ensureCsrfToken(): Promise<string | null> {
  const existing = readCsrfCookie();
  if (existing) return existing;
  try {
    await fetch(`${BASE_URL}/auth/csrf`, {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
  } catch {
    return null;
  }
  return readCsrfCookie();
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
}

async function requestJson<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...options.headers,
  };

  if (method !== 'GET') {
    const csrfToken = await ensureCsrfToken();
    if (csrfToken) {
      headers[CSRF_HEADER] = csrfToken;
    }
  }

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    credentials: 'include',
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const rawText = await response.text();
  let parsed: unknown = null;
  try {
    parsed = rawText ? JSON.parse(rawText) : null;
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    const envelope = parsed as { error?: { message?: string }; detail?: string } | null;
    const message =
      envelope?.error?.message ??
      (typeof envelope?.detail === 'string' ? envelope.detail : null) ??
      (rawText || response.statusText || `HTTP ${response.status}`);
    throw new OpenMcpHttpError(response.status, message);
  }

  return parsed as T;
}

function shouldFallbackToDemo(error: unknown): boolean {
  if (error instanceof OpenMcpHttpError) {
    return FALLBACK_HTTP_STATUSES.has(error.status);
  }
  return true;
}

function fallbackNotice(error: unknown): string {
  if (error instanceof OpenMcpHttpError) {
    if (error.status === 401) {
      return '当前会话尚未登录，已切换本地演示模式';
    }
    return `服务暂未就绪（HTTP ${error.status}），已切换本地演示模式`;
  }
  return '当前处于本地演示模式，所有配置与试调均可正常体验';
}

async function callWithDemoFallback<T>(
  apiCall: () => Promise<T>,
  demoFallback: () => T,
): Promise<OpenMcpResult<T>> {
  if (isMockMode()) {
    return {
      data: demoFallback(),
      source: 'demo',
      notice: '当前处于本地演示模式',
    };
  }
  try {
    const data = await apiCall();
    return { data, source: 'api' };
  } catch (error) {
    if (shouldFallbackToDemo(error)) {
      return {
        data: demoFallback(),
        source: 'demo',
        notice: fallbackNotice(error),
      };
    }
    throw error;
  }
}

export function validateHttpEndpointUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('请输入外部 MCP 服务地址（支持 http:// 或 https://）');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('服务地址格式不正确，请填写完整的 http:// 或 https:// URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('仅支持 http:// 或 https:// 协议的外部 MCP 服务地址');
  }
  return trimmed;
}

function normalizePatScope(raw: unknown): PatScope {
  if (
    raw === 'all' ||
    raw === 'mcp' ||
    raw === 'mobile_shortcut' ||
    raw === 'calendar_ics'
  ) {
    return raw;
  }
  return 'all';
}

function normalizeExternalStatus(raw: unknown): ExternalMcpStatus {
  if (
    raw === 'UNKNOWN' ||
    raw === 'CONNECTED' ||
    raw === 'DEGRADED' ||
    raw === 'ERROR'
  ) {
    return raw;
  }
  return 'UNKNOWN';
}

function normalizeExternalTool(raw: Partial<ExternalMcpToolDto>): ExternalMcpToolDto {
  return {
    name: String(raw.name ?? 'unnamed_tool'),
    description: String(raw.description ?? '外部 MCP 服务提供的可调用工具'),
    ...(raw.inputSchema && typeof raw.inputSchema === 'object'
      ? { inputSchema: raw.inputSchema }
      : {}),
  };
}

function normalizeExternalServer(
  raw: Partial<ExternalMcpServerDto>,
): ExternalMcpServerDto {
  return {
    serverId: String(raw.serverId ?? ''),
    name: String(raw.name ?? '未命名外部服务'),
    endpointUrl: String(raw.endpointUrl ?? ''),
    authHeaderName:
      typeof raw.authHeaderName === 'string' && raw.authHeaderName.trim()
        ? raw.authHeaderName.trim()
        : null,
    hasAuthToken: Boolean(raw.hasAuthToken),
    enabled: raw.enabled !== false,
    cachedTools: Array.isArray(raw.cachedTools)
      ? raw.cachedTools.map(normalizeExternalTool)
      : [],
    lastStatus: normalizeExternalStatus(raw.lastStatus),
    lastCheckedAt: raw.lastCheckedAt ? String(raw.lastCheckedAt) : null,
  };
}

function normalizePat(raw: Partial<PersonalAccessTokenDto>): PersonalAccessTokenDto {
  return {
    tokenId: String(raw.tokenId ?? ''),
    name: String(raw.name ?? '未命名令牌'),
    scope: normalizePatScope(raw.scope),
    tokenPrefix: String(raw.tokenPrefix ?? 'gr_pat_****'),
    lastUsedAt: raw.lastUsedAt ? String(raw.lastUsedAt) : null,
    createdAt: raw.createdAt ? String(raw.createdAt) : new Date().toISOString(),
  };
}

function normalizeParsedTask(raw: unknown): MobileQuickCaptureParsedTask {
  if (typeof raw === 'string') {
    return { title: raw.trim() || '速记待办项' };
  }
  if (raw && typeof raw === 'object') {
    const rec = raw as Record<string, unknown>;
    const title =
      typeof rec.title === 'string' && rec.title.trim()
        ? rec.title.trim()
        : typeof rec.name === 'string' && rec.name.trim()
          ? rec.name.trim()
          : '速记待办项';
    const minutes =
      typeof rec.plannedMinutes === 'number' && !Number.isNaN(rec.plannedMinutes)
        ? Math.max(5, Math.round(rec.plannedMinutes))
        : typeof rec.estimatedMinutes === 'number' && !Number.isNaN(rec.estimatedMinutes)
          ? Math.max(5, Math.round(rec.estimatedMinutes))
          : undefined;
    const priority =
      typeof rec.priority === 'string' && rec.priority.trim()
        ? rec.priority.trim()
        : undefined;
    const dueHint =
      typeof rec.dueHint === 'string' && rec.dueHint.trim()
        ? rec.dueHint.trim()
        : null;
    return {
      title,
      ...(minutes !== undefined ? { plannedMinutes: minutes } : {}),
      ...(priority !== undefined ? { priority } : {}),
      ...(dueHint !== null ? { dueHint } : {}),
    };
  }
  return { title: '速记待办项' };
}

function normalizeMobileCaptureResult(
  raw: Partial<MobileQuickCaptureResultDto> | null | undefined,
): MobileQuickCaptureResultDto {
  return {
    captured: raw?.captured !== false,
    recordId: String(raw?.recordId ?? `tel_mob_${Date.now()}`),
    summary: String(raw?.summary ?? '已安全写入收件箱，等待你在工作台确认。'),
    parsedTasks: Array.isArray(raw?.parsedTasks)
      ? raw.parsedTasks.map(normalizeParsedTask)
      : [],
  };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

// ---------------------------------------------------------------------------
// Stateful Local Demo Store (100% Interactive Offline / Preview Mode)
// ---------------------------------------------------------------------------

interface OpenMcpDemoStore {
  seq: number;
  servers: ExternalMcpServerDto[];
  tokens: PersonalAccessTokenDto[];
}

function buildInitialDemoStore(): OpenMcpDemoStore {
  const now = dayjs();
  return {
    seq: 200,
    servers: [
      {
        serverId: 'mcp_srv_modelscope',
        name: 'ModelScope 中文技术文档检索',
        endpointUrl: 'https://mcp.modelscope.cn/mcp/docs-search',
        authHeaderName: 'Authorization',
        hasAuthToken: true,
        enabled: true,
        lastStatus: 'CONNECTED',
        lastCheckedAt: now.subtract(18, 'minute').toISOString(),
        cachedTools: [
          {
            name: 'search_tech_docs',
            description: '检索中文开发文档与 API 示例，返回高相关片段',
            inputSchema: {
              type: 'object',
              properties: {
                query: {
                  type: 'string',
                  description: '要查询的关键词或技术主题',
                },
                topK: {
                  type: 'number',
                  description: '返回结果数量（默认 3）',
                  default: 3,
                },
              },
              required: ['query'],
            },
          },
          {
            name: 'summarize_reference_url',
            description: '读取指定公开技术文章链接并提炼核心要点',
            inputSchema: {
              type: 'object',
              properties: {
                url: {
                  type: 'string',
                  description: '需要提炼的公开网页地址',
                },
              },
              required: ['url'],
            },
          },
        ],
      },
      {
        serverId: 'mcp_srv_local_notes',
        name: '本地笔记与资料库服务',
        endpointUrl: 'http://127.0.0.1:3901/mcp',
        authHeaderName: null,
        hasAuthToken: false,
        enabled: true,
        lastStatus: 'UNKNOWN',
        lastCheckedAt: null,
        cachedTools: [],
      },
    ],
    tokens: [
      {
        tokenId: 'pat_seed_cursor_01',
        name: '书房主力机 · Cursor 连接',
        scope: 'mcp',
        tokenPrefix: 'gr_pat_8c4e29a',
        lastUsedAt: now.subtract(42, 'minute').toISOString(),
        createdAt: now.subtract(3, 'day').toISOString(),
      },
    ],
  };
}

let demoStore: OpenMcpDemoStore = buildInitialDemoStore();

export function resetOpenMcpDemoState(): void {
  demoStore = buildInitialDemoStore();
}

function nextDemoSeq(): number {
  demoStore.seq += 1;
  return demoStore.seq;
}

function generateDemoPlainToken(seq: number): string {
  const seed = `${seq.toString(16).padStart(4, '0')}${Date.now().toString(16)}`;
  const alphabet = '0123456789abcdef';
  let body = seed.replace(/[^0-9a-f]/gi, '').toLowerCase();
  let hash = seq * 2654435761;
  while (body.length < 32) {
    hash = (hash * 1664525 + 1013904223) >>> 0;
    body += alphabet[hash % alphabet.length];
  }
  return `gr_pat_${body.slice(0, 32)}`;
}

function synthesizeDemoToolsForServer(
  server: ExternalMcpServerDto,
): ExternalMcpToolDto[] {
  const fingerprint = `${server.name} ${server.endpointUrl}`.toLowerCase();

  if (/(note|obsidian|siyuan|wiki|笔记|知识|资料)/.test(fingerprint)) {
    return [
      {
        name: 'search_notes',
        description: '按关键词与标签检索个人笔记库中的相关条目',
        inputSchema: {
          type: 'object',
          properties: {
            keyword: { type: 'string', description: '检索关键词' },
            limit: { type: 'number', description: '最大返回条数', default: 5 },
          },
          required: ['keyword'],
        },
      },
      {
        name: 'append_daily_note',
        description: '向今日复盘笔记追加一条结构化进展记录',
        inputSchema: {
          type: 'object',
          properties: {
            heading: { type: 'string', description: '小节标题' },
            content: { type: 'string', description: '记录正文内容' },
          },
          required: ['content'],
        },
      },
    ];
  }

  if (/(github|gitee|git|code|repo|代码)/.test(fingerprint)) {
    return [
      {
        name: 'list_recent_commits',
        description: '查询指定代码仓库最近 7 天的提交记录',
        inputSchema: {
          type: 'object',
          properties: {
            repo: { type: 'string', description: '仓库名称（如 owner/repo）' },
            limit: { type: 'number', description: '返回条数', default: 5 },
          },
          required: ['repo'],
        },
      },
      {
        name: 'inspect_open_issues',
        description: '列出当前待处理的 Issue 与里程碑关联状态',
        inputSchema: {
          type: 'object',
          properties: {
            repo: { type: 'string', description: '仓库名称' },
            state: { type: 'string', description: '状态过滤（open / closed）', default: 'open' },
          },
          required: ['repo'],
        },
      },
    ];
  }

  return [
    {
      name: 'query_workspace_context',
      description: `从「${server.name}」检索当前主题相关的上下文资料`,
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '查询主题或问题' },
          maxItems: { type: 'number', description: '最多返回条数', default: 3 },
        },
        required: ['query'],
      },
    },
    {
      name: 'run_structured_check',
      description: `调用「${server.name}」对输入清单执行规则校验并输出建议`,
      inputSchema: {
        type: 'object',
        properties: {
          topic: { type: 'string', description: '待校验的主题名称' },
          strict: { type: 'boolean', description: '是否启用严格检查', default: false },
        },
        required: ['topic'],
      },
    },
  ];
}

function parseQuickCaptureDemoText(
  text: string,
): { summary: string; parsedTasks: MobileQuickCaptureParsedTask[] } {
  const cleaned = text.trim();
  const segments = cleaned
    .split(/[，,。；;\n]+|(?:\s*(?:顺便|另外|然后|并且)\s*)/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);

  const rawItems = segments.length > 0 ? segments.slice(0, 3) : [cleaned || '手机速记事项'];

  const parsedTasks: MobileQuickCaptureParsedTask[] = rawItems.map((segment, index) => {
    const minMatch = segment.match(/(\d+)\s*分钟/);
    const hourMatch = segment.match(/(\d+(?:\.\d+)?)\s*小时/);
    const halfHour = /半小时/.test(segment);

    let plannedMinutes = 30;
    if (minMatch) {
      plannedMinutes = Math.max(5, Number(minMatch[1]));
    } else if (hourMatch) {
      plannedMinutes = Math.max(15, Math.round(Number(hourMatch[1]) * 60));
    } else if (halfHour) {
      plannedMinutes = 30;
    }

    const dueHint = /今天|今晚/.test(segment)
      ? '今日建议安排'
      : /明天|明早/.test(segment)
        ? '明日建议安排'
        : /本周|这周/.test(segment)
          ? '本周待排期'
          : null;

    return {
      title: segment,
      plannedMinutes,
      priority: index === 0 ? '优先' : '常规',
      ...(dueHint ? { dueHint } : {}),
    };
  });

  const totalMinutes = parsedTasks.reduce(
    (sum, item) => sum + (item.plannedMinutes ?? 30),
    0,
  );
  const summary = `已拆解为 ${parsedTasks.length} 条行动项草案（预计共 ${totalMinutes} 分钟），已安全暂存到待确认收件箱。`;

  return { summary, parsedTasks };
}

// ---------------------------------------------------------------------------
// 1. External MCP Server Management APIs (§7.2)
// ---------------------------------------------------------------------------

export function listExternalMcpServers(): Promise<
  OpenMcpResult<ExternalMcpServerDto[]>
> {
  return callWithDemoFallback(
    async () => {
      const res = await requestJson<
        { items?: ExternalMcpServerDto[] } | ExternalMcpServerDto[]
      >('/integrations/mcp/servers');
      const items = Array.isArray(res) ? res : res?.items ?? [];
      return items.map(normalizeExternalServer);
    },
    () => clone(demoStore.servers),
  );
}

export async function createExternalMcpServer(
  payload: CreateExternalMcpServerPayload,
): Promise<OpenMcpResult<ExternalMcpServerDto>> {
  const name = payload.name.trim();
  if (!name) {
    throw new Error('请输入外部 MCP 服务名称');
  }
  const endpointUrl = validateHttpEndpointUrl(payload.endpointUrl);
  const authHeaderName = payload.authHeaderName?.trim() || null;
  const authToken = payload.authToken?.trim() || null;

  const body: CreateExternalMcpServerPayload = {
    name,
    endpointUrl,
    ...(authHeaderName ? { authHeaderName } : {}),
    ...(authToken ? { authToken } : {}),
    enabled: payload.enabled !== false,
  };

  const result = await callWithDemoFallback(
    async () =>
      normalizeExternalServer(
        await requestJson<ExternalMcpServerDto>('/integrations/mcp/servers', {
          method: 'POST',
          body,
        }),
      ),
    () => {
      const created: ExternalMcpServerDto = {
        serverId: `mcp_srv_${nextDemoSeq()}`,
        name,
        endpointUrl,
        authHeaderName,
        hasAuthToken: Boolean(authToken),
        enabled: payload.enabled !== false,
        cachedTools: [],
        lastStatus: 'UNKNOWN',
        lastCheckedAt: null,
      };
      demoStore.servers.unshift(created);
      return clone(created);
    },
  );

  dispatchDataMutated();
  return result;
}

export async function updateExternalMcpServer(
  serverId: string,
  payload: UpdateExternalMcpServerPayload,
): Promise<OpenMcpResult<ExternalMcpServerDto>> {
  const body: UpdateExternalMcpServerPayload = {};
  if (payload.name !== undefined) {
    const trimmed = payload.name.trim();
    if (!trimmed) throw new Error('服务名称不能为空');
    body.name = trimmed;
  }
  if (payload.endpointUrl !== undefined) {
    body.endpointUrl = validateHttpEndpointUrl(payload.endpointUrl);
  }
  if (payload.authHeaderName !== undefined) {
    body.authHeaderName = payload.authHeaderName?.trim() || null;
  }
  if (payload.authToken !== undefined) {
    body.authToken = payload.authToken?.trim() || null;
  }
  if (payload.enabled !== undefined) {
    body.enabled = Boolean(payload.enabled);
  }

  const result = await callWithDemoFallback(
    async () =>
      normalizeExternalServer(
        await requestJson<ExternalMcpServerDto>(
          `/integrations/mcp/servers/${encodeURIComponent(serverId)}`,
          {
            method: 'PATCH',
            body,
          },
        ),
      ),
    () => {
      const target = demoStore.servers.find((item) => item.serverId === serverId);
      if (!target) {
        throw new Error('未找到对应的外部 MCP 服务');
      }
      if (body.name !== undefined) target.name = body.name;
      if (body.endpointUrl !== undefined) target.endpointUrl = body.endpointUrl;
      if (body.authHeaderName !== undefined) target.authHeaderName = body.authHeaderName;
      if (body.authToken !== undefined) target.hasAuthToken = Boolean(body.authToken);
      if (body.enabled !== undefined) target.enabled = body.enabled;
      return clone(target);
    },
  );

  dispatchDataMutated();
  return result;
}

export async function deleteExternalMcpServer(
  serverId: string,
): Promise<OpenMcpResult<{ deletedId: string }>> {
  const result = await callWithDemoFallback(
    async () => {
      await requestJson<void>(
        `/integrations/mcp/servers/${encodeURIComponent(serverId)}`,
        { method: 'DELETE' },
      );
      return { deletedId: serverId };
    },
    () => {
      demoStore.servers = demoStore.servers.filter(
        (item) => item.serverId !== serverId,
      );
      return { deletedId: serverId };
    },
  );

  dispatchDataMutated();
  return result;
}

export async function discoverExternalMcpServer(
  serverId: string,
): Promise<OpenMcpResult<DiscoverMcpServerResultDto>> {
  const result = await callWithDemoFallback(
    async () => {
      const raw = await requestJson<Partial<DiscoverMcpServerResultDto>>(
        `/integrations/mcp/servers/${encodeURIComponent(serverId)}/discover`,
        { method: 'POST' },
      );
      return {
        serverId: String(raw?.serverId ?? serverId),
        status: normalizeExternalStatus(raw?.status ?? 'CONNECTED'),
        latencyMs:
          typeof raw?.latencyMs === 'number' && !Number.isNaN(raw.latencyMs)
            ? Math.max(1, Math.round(raw.latencyMs))
            : 45,
        tools: Array.isArray(raw?.tools)
          ? raw.tools.map(normalizeExternalTool)
          : [],
        note: String(raw?.note ?? '已完成工具清单发现'),
      };
    },
    () => {
      const target = demoStore.servers.find((item) => item.serverId === serverId);
      if (!target) {
        throw new Error('未找到对应的外部 MCP 服务');
      }
      const tools =
        target.cachedTools.length > 0
          ? target.cachedTools
          : synthesizeDemoToolsForServer(target);
      const nowIso = new Date().toISOString();
      target.cachedTools = clone(tools);
      target.lastStatus = 'CONNECTED';
      target.lastCheckedAt = nowIso;
      return {
        serverId: target.serverId,
        status: 'CONNECTED' as const,
        latencyMs: 68 + (demoStore.seq % 35),
        tools: clone(tools),
        note: `已连通「${target.name}」，共发现 ${tools.length} 项可调用工具。`,
      };
    },
  );

  dispatchDataMutated();
  return result;
}

export async function callExternalMcpServerTool(
  serverId: string,
  toolName: string,
  argumentsObj: Record<string, unknown> = {},
): Promise<OpenMcpResult<CallMcpServerToolResultDto>> {
  const startedAt =
    typeof performance !== 'undefined' ? performance.now() : Date.now();

  const result = await callWithDemoFallback(
    async () => {
      const raw = await requestJson<Record<string, unknown>>(
        `/integrations/mcp/servers/${encodeURIComponent(serverId)}/call`,
        {
          method: 'POST',
          body: {
            toolName,
            arguments: argumentsObj,
          },
        },
      );
      const elapsed = Math.max(
        1,
        Math.round(
          (typeof performance !== 'undefined' ? performance.now() : Date.now()) -
            startedAt,
        ),
      );
      const latencyMs =
        typeof raw?.latencyMs === 'number' && !Number.isNaN(raw.latencyMs)
          ? Math.max(1, Math.round(raw.latencyMs))
          : elapsed;
      const hasExplicitOk = typeof raw?.ok === 'boolean';
      const isError = Boolean(raw?.isError) || (hasExplicitOk && raw.ok === false);

      return {
        serverId: typeof raw?.serverId === 'string' ? raw.serverId : serverId,
        toolName: typeof raw?.toolName === 'string' ? raw.toolName : toolName,
        ok: !isError,
        latencyMs,
        result: raw?.result !== undefined ? raw.result : raw,
        error:
          typeof raw?.error === 'string'
            ? raw.error
            : isError
              ? '外部工具执行返回错误'
              : null,
      };
    },
    () => {
      const target = demoStore.servers.find((item) => item.serverId === serverId);
      const serverName = target?.name ?? '外部 MCP 服务';
      const latencyMs = 54 + (nextDemoSeq() % 48);
      return {
        serverId,
        toolName,
        ok: true,
        latencyMs,
        result: {
          server: serverName,
          tool: toolName,
          receivedArguments: argumentsObj,
          summary: `「${serverName}」已响应工具 ${toolName} 的试调请求，返回 2 条结构化参考结果。`,
          items: [
            {
              title: `${toolName} 命中结果 #1`,
              relevance: 0.94,
              snippet: '已结合传入参数完成检索，可直接作为当前目标的参考输入。',
            },
            {
              title: `${toolName} 命中结果 #2`,
              relevance: 0.87,
              snippet: '建议拆分为 25–40 分钟可验证小步，并保留缓冲时段。',
            },
          ],
          checkedAt: new Date().toISOString(),
        },
        error: null,
      };
    },
  );

  if (result.data.ok) {
    dispatchDataMutated();
  }
  return result;
}

// ---------------------------------------------------------------------------
// 2. Personal Access Token APIs (§7.3)
// ---------------------------------------------------------------------------

export function listPersonalAccessTokens(): Promise<
  OpenMcpResult<PersonalAccessTokenDto[]>
> {
  return callWithDemoFallback(
    async () => {
      const res = await requestJson<
        { items?: PersonalAccessTokenDto[] } | PersonalAccessTokenDto[]
      >('/integrations/tokens');
      const items = Array.isArray(res) ? res : res?.items ?? [];
      return items.map(normalizePat);
    },
    () => clone(demoStore.tokens),
  );
}

export async function createPersonalAccessToken(
  payload: CreatePersonalAccessTokenPayload,
): Promise<OpenMcpResult<CreatedPersonalAccessTokenDto>> {
  const name = payload.name.trim() || '我的个人访问令牌';
  const scope = normalizePatScope(payload.scope);

  const result = await callWithDemoFallback(
    async () => {
      const raw = await requestJson<Partial<CreatedPersonalAccessTokenDto>>(
        '/integrations/tokens',
        {
          method: 'POST',
          body: { name, scope },
        },
      );
      const base = normalizePat(raw);
      return {
        ...base,
        plainToken: String(raw?.plainToken ?? ''),
      };
    },
    () => {
      const seq = nextDemoSeq();
      const plainToken = generateDemoPlainToken(seq);
      const tokenPrefix = plainToken.slice(0, 14);
      const created: PersonalAccessTokenDto = {
        tokenId: `pat_${seq}`,
        name,
        scope,
        tokenPrefix,
        lastUsedAt: null,
        createdAt: new Date().toISOString(),
      };
      demoStore.tokens.unshift(created);
      return {
        ...clone(created),
        plainToken,
      };
    },
  );

  dispatchDataMutated();
  return result;
}

export async function revokePersonalAccessToken(
  tokenId: string,
): Promise<OpenMcpResult<{ revokedId: string }>> {
  const result = await callWithDemoFallback(
    async () => {
      await requestJson<void>(
        `/integrations/tokens/${encodeURIComponent(tokenId)}`,
        { method: 'DELETE' },
      );
      return { revokedId: tokenId };
    },
    () => {
      demoStore.tokens = demoStore.tokens.filter((item) => item.tokenId !== tokenId);
      return { revokedId: tokenId };
    },
  );

  dispatchDataMutated();
  return result;
}

// ---------------------------------------------------------------------------
// 3. Mobile Quick Capture API (§7.3)
// ---------------------------------------------------------------------------

export async function testMobileQuickCapture(
  payload: MobileQuickCapturePayload,
): Promise<OpenMcpResult<MobileQuickCaptureResultDto>> {
  const text = payload.text.trim();
  if (!text) {
    throw new Error('请先输入一段需要测试捕获的语音或文字内容');
  }
  const source = payload.source ?? 'ios_shortcut';
  const goalId = payload.goalId ?? null;
  const plainToken = payload.plainToken?.trim() || null;

  const headers: Record<string, string> = {};
  if (plainToken) {
    headers.Authorization = `Bearer ${plainToken}`;
  }

  const result = await callWithDemoFallback(
    async () =>
      normalizeMobileCaptureResult(
        await requestJson<Partial<MobileQuickCaptureResultDto>>(
          '/integrations/mobile/quick-capture',
          {
            method: 'POST',
            headers,
            body: {
              text,
              source,
              goalId,
            },
          },
        ),
      ),
    () => {
      if (plainToken) {
        const prefix = plainToken.slice(0, 14);
        const matched = demoStore.tokens.find((t) => t.tokenPrefix === prefix);
        if (matched) {
          matched.lastUsedAt = new Date().toISOString();
        }
      }
      const { summary, parsedTasks } = parseQuickCaptureDemoText(text);
      return {
        captured: true,
        recordId: `tel_mob_${nextDemoSeq()}`,
        summary,
        parsedTasks,
      };
    },
  );

  if (result.data.captured) {
    dispatchDataMutated();
  }
  return result;
}
