import dayjs from 'dayjs';
import { INITIAL_EASINESS, schedule, type ReviewCard, type ReviewGrade } from '../learning/sm2';

const BASE_URL = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1').replace(/\/$/, '');
const ROOT_URL = BASE_URL.replace(/\/api\/v1$/i, '');
const CSRF_COOKIE = 'XSRF-TOKEN';
const CSRF_HEADER = 'X-XSRF-TOKEN';

export interface AgentHubResult<T> {
  data: T;
  source: 'api' | 'demo';
  notice?: string;
}

// ---------------------------------------------------------------------------
// 认知孪生 & 主动巡检 & 5 分钟微步
// ---------------------------------------------------------------------------

export interface CategoryCalibration {
  category: string;
  optimismRatio: number;
  sampleCount: number;
}

export interface EnergyCurvePoint {
  hour: number;
  score: number;
  completedCount: number;
}

export interface FrictionCandidate {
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
  byCategory: CategoryCalibration[];
  energyCurve24h: EnergyCurvePoint[];
  goldenWindows: string[];
  frictionCandidates: FrictionCandidate[];
}

export type PatrolRuleCode =
  | 'STALE_GOAL'
  | 'DEADLINE_RISK'
  | 'BLOCKED_CASCADE'
  | 'CROSS_GOAL_OVERLOAD'
  | 'CHRONIC_DEFERRAL';

export interface PatrolAlertDto {
  alertId: string;
  goalId: string | null;
  ruleCode: PatrolRuleCode;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  summary: string;
  suggestedAction: {
    type: 'open_simulator' | 'friction_break' | 'plan_review';
    payload: Record<string, unknown>;
  };
  status: 'OPEN' | 'DISMISSED' | 'RESOLVED';
  createdAt: string;
}

export interface PatrolAlertsResponseDto {
  generatedAt: string;
  ranTick: boolean;
  items: PatrolAlertDto[];
}

export interface FrictionBreakStep {
  title: string;
  plannedMinutes: number;
  completionCriteria: string;
}

export interface FrictionBreakResultDto {
  taskId: string;
  goalId: string;
  diagnosis: string;
  microSteps: FrictionBreakStep[];
  proposalId: string | null;
}

// ---------------------------------------------------------------------------
// 可审计情景记忆图谱
// ---------------------------------------------------------------------------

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
}

export interface MemoryEdgeDto {
  source: string;
  target: string;
  relation: 'same_tag' | 'supersedes';
}

export interface MemoryGraphDto {
  nodes: MemoryNodeDto[];
  edges: MemoryEdgeDto[];
  drift: {
    status: 'healthy' | 'watch';
    avgRecallConfidence: number;
  };
}

export interface CreateMemoryEventPayload {
  kind: MemoryKind;
  content: string;
  tags: string[];
  goalId?: string | null;
  confidence?: number;
}

// ---------------------------------------------------------------------------
// 微信 Personal Agent
// ---------------------------------------------------------------------------

export type WeChatMode = 'SIMULATOR' | 'ILINK';
export type WeChatBindStatus = 'UNBOUND' | 'WAITING_SCAN' | 'BOUND';

export interface WeChatActionCard {
  title: string;
  summary: string;
  confirmPhrase: string;
}

export interface WeChatMessageDto {
  id: string;
  direction: 'in' | 'out';
  text: string;
  proposalId: string | null;
  actionCard?: WeChatActionCard | null;
  confirmed?: boolean;
  createdAt: string;
}

export interface WeChatStatusDto {
  mode: WeChatMode;
  status: WeChatBindStatus;
  displayName: string;
  qrUrl: string | null;
  lastActiveAt: string | null;
  recentMessages: WeChatMessageDto[];
}

export interface WeChatBindCodeDto {
  status: 'WAITING_SCAN' | 'BOUND';
  mode: WeChatMode;
  qrPayload: string;
  expiresInSec: number;
  note: string;
}

export interface WeChatSimulateReplyDto {
  replyText: string;
  intent: 'plan_adjust' | 'confirm_proposal' | 'friction_break' | 'status_query';
  proposalId: string | null;
  actionCard: WeChatActionCard | null;
  confirmed: boolean;
}

// ---------------------------------------------------------------------------
// 外部现实遥测雷达（GRTP-v1 安全暂存箱）
// ---------------------------------------------------------------------------

export type TelemetrySource = 'github' | 'leetcode' | 'anki' | 'wakatime' | 'mcp' | 'webhook';
export type TelemetryStatus = 'PENDING' | 'CONFIRMED' | 'DISMISSED';

export interface PendingTelemetryDto {
  recordId: string;
  source: TelemetrySource;
  goalId: string | null;
  taskId: string | null;
  title: string;
  summary: string;
  observedMinutes: number;
  status: TelemetryStatus;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// SM-2 防遗忘每日复习
// ---------------------------------------------------------------------------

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
}

export interface DueReviewCardsDto {
  dueCount: number;
  items: ReviewCardDto[];
}

export interface ReviewGradeResultDto {
  cardId: string;
  easinessFactor: number;
  intervalDays: number;
  repetitions: number;
  nextDueDate: string;
}

// ---------------------------------------------------------------------------
// 夜间复盘整理（Sleep-Time Compute）与个人方法卡（§6.2）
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

export interface DreamConsolidateResultDto {
  durationMs: number;
  optimismRatio: number | null;
  consolidatedMemories: number;
  supersededMemories: number;
  morningBrief: string;
  distilledSkills: PersonalSkillDto[];
}

export interface UpdatePersonalSkillPayload {
  enabled?: boolean;
  title?: string;
  triggerCondition?: string;
  strategy?: string;
  markdownBody?: string;
}

// ---------------------------------------------------------------------------
// 原生对外双协议：MCP Server + A2A Agent Card + 主动心跳推微信（§6.3）
// ---------------------------------------------------------------------------

export interface A2aAgentCardDto {
  name: string;
  version: string;
  protocol: string;
  mcpEndpoint: string;
  capabilities: string[];
  skills: Array<{ id?: string; name: string; description: string }>;
}

export interface McpToolSchemaDto {
  name: string;
  description: string;
  mode?: 'read' | 'proposal';
  inputSchema?: Record<string, unknown>;
}

export interface McpClientSnippetsDto {
  cursor: string;
  claudeDesktop: string;
  openClaw: string;
  [key: string]: string;
}

export interface McpManifestDto {
  serverName: string;
  version: string;
  protocolVersion: string;
  mcpEndpoint: string;
  a2aCardUrl: string;
  status: 'ready' | 'offline' | 'demo';
  tools: McpToolSchemaDto[];
  clientSnippets: McpClientSnippetsDto;
}

export interface McpJsonRpcResponseDto {
  jsonrpc: '2.0';
  id: string | number;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export interface HeartbeatDispatchResultDto {
  dispatched: boolean;
  alertCount: number;
  wechatMessage: WeChatMessageDto;
  brief: string;
}

// ---------------------------------------------------------------------------
// 轻量请求层（CSRF + 404/501/503/网络异常自动平滑降级演示态）
// ---------------------------------------------------------------------------

class AgentHubHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'AgentHubHttpError';
    this.status = status;
  }
}

const FALLBACK_HTTP_STATUSES = new Set([401, 404, 501, 503]);

const KNOWN_TELEMETRY_SOURCES: ReadonlySet<TelemetrySource> = new Set([
  'github',
  'leetcode',
  'anki',
  'wakatime',
  'mcp',
  'webhook',
]);

function normalizeOptionalId(value?: string | null): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeMemoryNode(raw: Partial<MemoryNodeDto>): MemoryNodeDto {
  return {
    memoryId: String(raw.memoryId ?? ''),
    goalId: raw.goalId ?? null,
    kind: raw.kind ?? 'FACT',
    content: String(raw.content ?? ''),
    tags: Array.isArray(raw.tags) ? raw.tags.map((t) => String(t)) : [],
    confidence: typeof raw.confidence === 'number' && !Number.isNaN(raw.confidence) ? raw.confidence : 0.8,
    validFrom: raw.validFrom ? String(raw.validFrom) : new Date().toISOString(),
    validTo: raw.validTo ?? null,
    recallCount: typeof raw.recallCount === 'number' && !Number.isNaN(raw.recallCount) ? raw.recallCount : 0,
  };
}

function normalizeMemoryGraph(raw: Partial<MemoryGraphDto> | null | undefined): MemoryGraphDto {
  const nodes = Array.isArray(raw?.nodes) ? raw.nodes.map(normalizeMemoryNode) : [];
  const edges = Array.isArray(raw?.edges)
    ? raw.edges.map((edge) => ({
        source: String(edge.source ?? ''),
        target: String(edge.target ?? ''),
        relation: edge.relation === 'supersedes' ? ('supersedes' as const) : ('same_tag' as const),
      }))
    : [];
  const fallbackAvg =
    nodes.length === 0
      ? 1
      : Math.round((nodes.reduce((sum, node) => sum + node.confidence, 0) / nodes.length) * 100) / 100;
  const avgRecallConfidence =
    typeof raw?.drift?.avgRecallConfidence === 'number' && !Number.isNaN(raw.drift.avgRecallConfidence)
      ? raw.drift.avgRecallConfidence
      : fallbackAvg;
  const status = raw?.drift?.status === 'watch' ? 'watch' : 'healthy';

  return {
    nodes,
    edges,
    drift: {
      status,
      avgRecallConfidence,
    },
  };
}

function normalizeCognitiveProfile(raw: Partial<CognitiveProfileDto> | null | undefined): CognitiveProfileDto {
  const sampleCount =
    typeof raw?.sampleCount === 'number' && !Number.isNaN(raw.sampleCount)
      ? Math.max(0, Math.floor(raw.sampleCount))
      : 0;
  const rawOptimismRatio =
    typeof raw?.optimismRatio === 'number' && !Number.isNaN(raw.optimismRatio)
      ? raw.optimismRatio
      : 1;
  return {
    sampleCount,
    confidence:
      sampleCount === 0
        ? 'low'
        : raw?.confidence === 'high' || raw?.confidence === 'medium'
          ? raw.confidence
          : 'low',
    optimismRatio: rawOptimismRatio,
    completionRate30d:
      typeof raw?.completionRate30d === 'number' && !Number.isNaN(raw.completionRate30d) ? raw.completionRate30d : 0,
    deferralRateOver90m:
      typeof raw?.deferralRateOver90m === 'number' && !Number.isNaN(raw.deferralRateOver90m)
        ? raw.deferralRateOver90m
        : 0,
    byCategory: Array.isArray(raw?.byCategory) ? raw.byCategory : [],
    energyCurve24h: Array.isArray(raw?.energyCurve24h) ? raw.energyCurve24h : [],
    goldenWindows: Array.isArray(raw?.goldenWindows) ? raw.goldenWindows : [],
    frictionCandidates: Array.isArray(raw?.frictionCandidates) ? raw.frictionCandidates : [],
  };
}

function normalizePatrolAlertsResponse(
  raw: Partial<PatrolAlertsResponseDto> | null | undefined,
): PatrolAlertsResponseDto {
  const items = Array.isArray(raw?.items)
    ? raw.items.map((item) => ({
        ...item,
        goalId: item.goalId ?? null,
        suggestedAction: {
          type: item.suggestedAction?.type ?? 'plan_review',
          payload:
            item.suggestedAction?.payload && typeof item.suggestedAction.payload === 'object'
              ? item.suggestedAction.payload
              : {},
        },
        status: item.status ?? 'OPEN',
        createdAt: item.createdAt ? String(item.createdAt) : new Date().toISOString(),
      }))
    : [];
  return {
    generatedAt: raw?.generatedAt ? String(raw.generatedAt) : new Date().toISOString(),
    ranTick: Boolean(raw?.ranTick),
    items,
  };
}

function normalizeWeChatStatus(raw: Partial<WeChatStatusDto> | null | undefined): WeChatStatusDto {
  const rawMessages = Array.isArray(raw?.recentMessages) ? raw.recentMessages : [];
  const confirmedProposals = new Set<string>();
  for (const msg of rawMessages) {
    if (msg.proposalId && (msg.confirmed || (msg.direction === 'out' && /已通过 Confirm Apply|已确认|原子落库/.test(msg.text ?? '')))) {
      confirmedProposals.add(msg.proposalId);
    }
  }
  const recentMessages: WeChatMessageDto[] = rawMessages.map((msg, idx) => ({
    id: msg.id ? String(msg.id) : `wx_msg_${idx}`,
    direction: msg.direction === 'in' ? 'in' : 'out',
    text: String(msg.text ?? ''),
    proposalId: msg.proposalId ?? null,
    actionCard: msg.actionCard ?? null,
    confirmed: Boolean(msg.confirmed || (msg.proposalId && confirmedProposals.has(msg.proposalId))),
    createdAt: msg.createdAt ? String(msg.createdAt) : new Date().toISOString(),
  }));

  return {
    mode: raw?.mode === 'ILINK' ? 'ILINK' : 'SIMULATOR',
    status: raw?.status === 'BOUND' || raw?.status === 'WAITING_SCAN' ? raw.status : 'UNBOUND',
    displayName: raw?.displayName && raw.displayName.trim() ? raw.displayName : 'GoalRoute 个人助手 · 微信通道',
    qrUrl: raw?.qrUrl ?? null,
    lastActiveAt: raw?.lastActiveAt ? String(raw.lastActiveAt) : null,
    recentMessages,
  };
}

function normalizeWeChatBindCode(raw: Partial<WeChatBindCodeDto> | null | undefined): WeChatBindCodeDto {
  return {
    status: raw?.status === 'WAITING_SCAN' ? 'WAITING_SCAN' : 'BOUND',
    mode: raw?.mode === 'ILINK' ? 'ILINK' : 'SIMULATOR',
    qrPayload: raw?.qrPayload ? String(raw.qrPayload) : '',
    expiresInSec: typeof raw?.expiresInSec === 'number' && !Number.isNaN(raw.expiresInSec) ? raw.expiresInSec : 180,
    note: raw?.note ? String(raw.note) : '',
  };
}

function normalizeWeChatSimulateReply(
  raw: Partial<WeChatSimulateReplyDto> | null | undefined,
): WeChatSimulateReplyDto {
  return {
    replyText: String(raw?.replyText ?? ''),
    intent:
      raw?.intent === 'confirm_proposal' ||
      raw?.intent === 'friction_break' ||
      raw?.intent === 'status_query'
        ? raw.intent
        : 'plan_adjust',
    proposalId: raw?.proposalId ?? null,
    actionCard: raw?.actionCard ?? null,
    confirmed: Boolean(raw?.confirmed),
  };
}

function normalizeTelemetryRecord(raw: Partial<PendingTelemetryDto>): PendingTelemetryDto {
  const rawSource = String(raw.source ?? 'webhook').toLowerCase() as TelemetrySource;
  const source: TelemetrySource = KNOWN_TELEMETRY_SOURCES.has(rawSource) ? rawSource : 'webhook';
  return {
    recordId: String(raw.recordId ?? ''),
    source,
    goalId: raw.goalId ?? null,
    taskId: raw.taskId ?? null,
    title: String(raw.title ?? '外部遥测事件'),
    summary: String(raw.summary ?? ''),
    observedMinutes:
      typeof raw.observedMinutes === 'number' && !Number.isNaN(raw.observedMinutes)
        ? Math.max(0, raw.observedMinutes)
        : 0,
    status: raw.status === 'CONFIRMED' || raw.status === 'DISMISSED' ? raw.status : 'PENDING',
    createdAt: raw.createdAt ? String(raw.createdAt) : new Date().toISOString(),
  };
}

function normalizeReviewCard(raw: Partial<ReviewCardDto>): ReviewCardDto {
  return {
    cardId: String(raw.cardId ?? ''),
    goalId: raw.goalId ?? null,
    taskId: raw.taskId ?? null,
    front: String(raw.front ?? ''),
    back: String(raw.back ?? ''),
    easinessFactor:
      typeof raw.easinessFactor === 'number' && !Number.isNaN(raw.easinessFactor)
        ? raw.easinessFactor
        : INITIAL_EASINESS,
    intervalDays:
      typeof raw.intervalDays === 'number' && !Number.isNaN(raw.intervalDays) ? raw.intervalDays : 1,
    repetitions:
      typeof raw.repetitions === 'number' && !Number.isNaN(raw.repetitions) ? raw.repetitions : 0,
    dueDate: raw.dueDate ? String(raw.dueDate) : dayjs().format('YYYY-MM-DD'),
  };
}

function normalizeDueReviewCards(raw: Partial<DueReviewCardsDto> | null | undefined): DueReviewCardsDto {
  const items = Array.isArray(raw?.items) ? raw.items.map(normalizeReviewCard) : [];
  return {
    dueCount: typeof raw?.dueCount === 'number' && !Number.isNaN(raw.dueCount) ? raw.dueCount : items.length,
    items,
  };
}

function buildSkillMarkdown(skill: {
  slug: string;
  title: string;
  triggerCondition: string;
  strategy: string;
  confidence: number;
  sourceLogCount: number;
}): string {
  return [
    '---',
    `name: ${skill.slug}`,
    `description: ${skill.title}`,
    `trigger: ${skill.triggerCondition}`,
    `confidence: ${skill.confidence.toFixed(2)}`,
    `source_logs: ${skill.sourceLogCount}`,
    '---',
    '',
    `# ${skill.title}`,
    '',
    '## 什么时候生效',
    skill.triggerCondition,
    '',
    '## 具体怎么做',
    skill.strategy,
    '',
  ].join('\n');
}

function normalizePersonalSkill(raw: Partial<PersonalSkillDto>): PersonalSkillDto {
  const slug = raw.slug ? String(raw.slug) : `skill-${String(raw.skillId ?? 'custom')}`;
  const title = String(raw.title ?? '未命名个人方法');
  const triggerCondition = String(raw.triggerCondition ?? '在相似任务情境下触发');
  const strategy = String(raw.strategy ?? '');
  const confidence =
    typeof raw.confidence === 'number' && !Number.isNaN(raw.confidence)
      ? Math.max(0, Math.min(1, raw.confidence))
      : 0.82;
  const sourceLogCount =
    typeof raw.sourceLogCount === 'number' && !Number.isNaN(raw.sourceLogCount)
      ? Math.max(0, Math.floor(raw.sourceLogCount))
      : 0;
  const markdownBody =
    typeof raw.markdownBody === 'string' && raw.markdownBody.trim().length > 0
      ? raw.markdownBody
      : buildSkillMarkdown({
          slug,
          title,
          triggerCondition,
          strategy,
          confidence,
          sourceLogCount,
        });

  return {
    skillId: String(raw.skillId ?? ''),
    slug,
    title,
    triggerCondition,
    strategy,
    markdownBody,
    enabled: raw.enabled !== false,
    confidence,
    sourceLogCount,
    updatedAt: raw.updatedAt ? String(raw.updatedAt) : new Date().toISOString(),
  };
}

function normalizeDreamConsolidateResult(
  raw: Partial<DreamConsolidateResultDto> | null | undefined,
): DreamConsolidateResultDto {
  const rawRatio = raw?.optimismRatio;
  const optimismRatio =
    typeof rawRatio === 'number' && !Number.isNaN(rawRatio) ? rawRatio : null;
  return {
    durationMs:
      typeof raw?.durationMs === 'number' && !Number.isNaN(raw.durationMs)
        ? Math.max(0, Math.round(raw.durationMs))
        : 0,
    optimismRatio,
    consolidatedMemories:
      typeof raw?.consolidatedMemories === 'number' && !Number.isNaN(raw.consolidatedMemories)
        ? Math.max(0, Math.floor(raw.consolidatedMemories))
        : 0,
    supersededMemories:
      typeof raw?.supersededMemories === 'number' && !Number.isNaN(raw.supersededMemories)
        ? Math.max(0, Math.floor(raw.supersededMemories))
        : 0,
    morningBrief: String(raw?.morningBrief ?? ''),
    distilledSkills: Array.isArray(raw?.distilledSkills)
      ? raw.distilledSkills.map(normalizePersonalSkill)
      : [],
  };
}

function resolveDefaultMcpOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null') {
    return window.location.origin;
  }
  return 'http://localhost:8000';
}

function buildDefaultClientSnippets(mcpEndpoint = '/mcp'): McpClientSnippetsDto {
  const fullUrl = mcpEndpoint.startsWith('http')
    ? mcpEndpoint
    : `${resolveDefaultMcpOrigin()}${mcpEndpoint.startsWith('/') ? mcpEndpoint : `/${mcpEndpoint}`}`;

  return {
    cursor: JSON.stringify(
      {
        mcpServers: {
          goalroute: {
            url: fullUrl,
            headers: {
              'X-MCP-Token': '<YOUR_GOALROUTE_MCP_TOKEN>',
            },
          },
        },
      },
      null,
      2,
    ),
    claudeDesktop: JSON.stringify(
      {
        mcpServers: {
          goalroute: {
            command: 'npx',
            args: [
              '-y',
              'mcp-remote',
              fullUrl,
              '--header',
              'X-MCP-Token:<YOUR_GOALROUTE_MCP_TOKEN>',
            ],
          },
        },
      },
      null,
      2,
    ),
    openClaw: JSON.stringify(
      {
        agent: 'goalroute',
        protocol: 'mcp-streamable-http',
        endpoint: fullUrl,
        discoveryCard: `${resolveDefaultMcpOrigin()}/.well-known/agent.json`,
        authHeader: 'X-MCP-Token',
      },
      null,
      2,
    ),
  };
}

function normalizeA2aAgentCard(raw: Partial<A2aAgentCardDto> | null | undefined): A2aAgentCardDto {
  return {
    name: raw?.name ? String(raw.name) : 'GoalRoute Personal Execution OS',
    version: raw?.version ? String(raw.version) : '3.0.0',
    protocol: raw?.protocol ? String(raw.protocol) : 'a2a/1.0',
    mcpEndpoint: raw?.mcpEndpoint ? String(raw.mcpEndpoint) : '/mcp',
    capabilities: Array.isArray(raw?.capabilities) ? raw.capabilities.map((c) => String(c)) : [],
    skills: Array.isArray(raw?.skills)
      ? raw.skills.map((item) => ({
          ...(item.id ? { id: String(item.id) } : {}),
          name: String(item.name ?? ''),
          description: String(item.description ?? ''),
        }))
      : [],
  };
}

function normalizeMcpManifest(raw: Partial<McpManifestDto> | null | undefined): McpManifestDto {
  const mcpEndpoint = raw?.mcpEndpoint ? String(raw.mcpEndpoint) : '/mcp';
  const defaults = buildDefaultClientSnippets(mcpEndpoint);
  const rawSnippets: Partial<McpClientSnippetsDto> =
    raw?.clientSnippets && typeof raw.clientSnippets === 'object' ? raw.clientSnippets : {};
  const extraSnippets: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawSnippets)) {
    if (typeof value === 'string' && value.trim()) {
      extraSnippets[key] = value;
    }
  }
  const clientSnippets: McpClientSnippetsDto = {
    ...defaults,
    ...extraSnippets,
    cursor: typeof rawSnippets.cursor === 'string' && rawSnippets.cursor.trim() ? rawSnippets.cursor : defaults.cursor,
    claudeDesktop:
      typeof rawSnippets.claudeDesktop === 'string' && rawSnippets.claudeDesktop.trim()
        ? rawSnippets.claudeDesktop
        : defaults.claudeDesktop,
    openClaw:
      typeof rawSnippets.openClaw === 'string' && rawSnippets.openClaw.trim()
        ? rawSnippets.openClaw
        : defaults.openClaw,
  };

  const tools: McpToolSchemaDto[] = Array.isArray(raw?.tools)
    ? raw.tools.map((tool) => ({
        name: String(tool.name ?? ''),
        description: String(tool.description ?? ''),
        mode: tool.mode === 'proposal' ? 'proposal' : tool.mode === 'read' ? 'read' : undefined,
        ...(tool.inputSchema && typeof tool.inputSchema === 'object'
          ? { inputSchema: tool.inputSchema }
          : {}),
      }))
    : [];

  return {
    serverName: raw?.serverName ? String(raw.serverName) : 'GoalRoute Personal Execution OS',
    version: raw?.version ? String(raw.version) : '3.0.0',
    protocolVersion: raw?.protocolVersion ? String(raw.protocolVersion) : '2025-03-26',
    mcpEndpoint,
    a2aCardUrl: raw?.a2aCardUrl ? String(raw.a2aCardUrl) : '/.well-known/agent.json',
    status: raw?.status === 'offline' || raw?.status === 'demo' ? raw.status : 'ready',
    tools,
    clientSnippets,
  };
}

function normalizeHeartbeatDispatchResult(
  raw: Partial<HeartbeatDispatchResultDto> | null | undefined,
): HeartbeatDispatchResultDto {
  const rawMsg = raw?.wechatMessage;
  const wechatMessage: WeChatMessageDto = {
    id: rawMsg?.id ? String(rawMsg.id) : `wx_hb_${Date.now()}`,
    direction: rawMsg?.direction === 'in' ? 'in' : 'out',
    text: String(rawMsg?.text ?? raw?.brief ?? '主动巡检已完成，暂无新增高风险项。'),
    proposalId: rawMsg?.proposalId ?? null,
    actionCard: rawMsg?.actionCard ?? null,
    confirmed: Boolean(rawMsg?.confirmed),
    createdAt: rawMsg?.createdAt ? String(rawMsg.createdAt) : new Date().toISOString(),
  };

  return {
    dispatched: raw?.dispatched !== false,
    alertCount:
      typeof raw?.alertCount === 'number' && !Number.isNaN(raw.alertCount)
        ? Math.max(0, Math.floor(raw.alertCount))
        : 0,
    wechatMessage,
    brief: String(raw?.brief ?? wechatMessage.text),
  };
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
  for (const part of document.cookie.split('; ')) {
    if (part.startsWith(prefix)) {
      return decodeURIComponent(part.slice(prefix.length));
    }
  }
  return null;
}

async function ensureCsrfToken(): Promise<string | null> {
  const existing = readCookie(CSRF_COOKIE);
  if (existing) return existing;
  try {
    await fetch(`${BASE_URL}/auth/csrf`, {
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
  } catch {
    return null;
  }
  return readCookie(CSRF_COOKIE);
}

interface HubRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
}

async function requestJsonAt<T>(
  baseUrl: string,
  path: string,
  options: HubRequestOptions = {},
): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...options.headers,
  };
  if (method !== 'GET') {
    const token = await ensureCsrfToken();
    if (token) headers[CSRF_HEADER] = token;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(`${baseUrl}${path}`, {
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
    const envelope = parsed as { error?: { message?: string } } | null;
    const message = envelope?.error?.message ?? (rawText || response.statusText || `HTTP ${response.status}`);
    throw new AgentHubHttpError(response.status, message);
  }

  return parsed as T;
}

async function requestJson<T>(path: string, options: HubRequestOptions = {}): Promise<T> {
  return requestJsonAt<T>(BASE_URL, path, options);
}

async function requestRootJson<T>(path: string, options: HubRequestOptions = {}): Promise<T> {
  return requestJsonAt<T>(ROOT_URL, path, options);
}

function shouldFallbackToDemo(error: unknown): boolean {
  if (error instanceof AgentHubHttpError) {
    return FALLBACK_HTTP_STATUSES.has(error.status);
  }
  return true;
}

function fallbackNotice(error: unknown): string {
  if (error instanceof AgentHubHttpError) {
    if (error.status === 401) {
      return '未登录或会话已过期（HTTP 401），已切换本地高保真演示态';
    }
    return `接口暂未就绪（HTTP ${error.status}），已切换本地高保真演示态`;
  }
  return '离线演示模式：当前使用本地状态演示数据';
}

async function callWithDemoFallback<T>(
  apiCall: () => Promise<T>,
  demoFallback: () => T,
): Promise<AgentHubResult<T>> {
  if (isMockMode()) {
    return {
      data: demoFallback(),
      source: 'demo',
      notice: '当前处于演示数据源（VITE_DATA_SOURCE=mock）',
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

// ---------------------------------------------------------------------------
// 有状态本地中文演示存储（支持全闭环交互与单测重置）
// ---------------------------------------------------------------------------

interface DemoStore {
  seq: number;
  profile: CognitiveProfileDto;
  patrolAlerts: PatrolAlertDto[];
  patrolGeneratedAt: string;
  patrolExtraAdded: boolean;
  memories: MemoryNodeDto[];
  personalSkills: PersonalSkillDto[];
  dreamRunCount: number;
  wechat: WeChatStatusDto;
  pendingWeChatProposalId: string | null;
  telemetryRecords: PendingTelemetryDto[];
  telemetrySampleCursor: Record<'github' | 'leetcode' | 'anki' | 'wakatime', number>;
  reviewCards: ReviewCardDto[];
}

function createEnergyCurve24h(): EnergyCurvePoint[] {
  const scores = [
    0.16, 0.12, 0.1, 0.09, 0.1, 0.15, 0.28, 0.48, 0.72, 0.91, 0.95, 0.88,
    0.58, 0.44, 0.49, 0.64, 0.71, 0.66, 0.62, 0.84, 0.9, 0.82, 0.54, 0.3,
  ];
  const counts = [
    0, 0, 0, 0, 0, 0, 0, 1, 2, 5, 6, 4,
    1, 1, 1, 2, 3, 2, 1, 4, 5, 3, 1, 0,
  ];
  return scores.map((score, hour) => ({
    hour,
    score,
    completedCount: counts[hour],
  }));
}

function buildInitialDemoStore(): DemoStore {
  const now = dayjs();
  const todayStr = now.format('YYYY-MM-DD');

  return {
    seq: 100,
    profile: {
      sampleCount: 18,
      confidence: 'high',
      optimismRatio: 1.38,
      completionRate30d: 0.78,
      deferralRateOver90m: 0.62,
      byCategory: [
        { category: '编程实战', optimismRatio: 1.44, sampleCount: 9 },
        { category: '论文写作', optimismRatio: 1.35, sampleCount: 5 },
        { category: '算法复习', optimismRatio: 1.18, sampleCount: 4 },
      ],
      energyCurve24h: createEnergyCurve24h(),
      goldenWindows: ['09:00-11:30', '19:30-21:30'],
      frictionCandidates: [
        {
          taskId: 'task_closure_refactor',
          goalId: 'goal_python_8w',
          title: '重构异步任务调度与闭包状态机',
          plannedMinutes: 180,
          deferralCount: 3,
          reason: '单次体量 180 分钟超出舒适阈值，且已连续顺延 3 次',
        },
        {
          taskId: 'task_thesis_eval',
          goalId: 'goal_thesis_v2',
          title: '整理第 4 章对比实验消融表格',
          plannedMinutes: 150,
          deferralCount: 2,
          reason: '前置数据口径分散，启动摩擦力偏高',
        },
      ],
    },
    patrolGeneratedAt: now.toISOString(),
    patrolExtraAdded: false,
    patrolAlerts: [
      {
        alertId: 'alert_overload_1',
        goalId: 'goal_python_8w',
        ruleCode: 'CROSS_GOAL_OVERLOAD',
        severity: 'critical',
        title: '本周多目标总负荷达到容量 118%',
        summary: '「八周 Python 实战」与「毕业设计冲刺」在周三至周五重叠 360 分钟，超出个人每周 240 分钟舒适上限。',
        suggestedAction: {
          type: 'open_simulator',
          payload: { weeklyAvailableMinutes: 240, targetGoalId: 'goal_python_8w' },
        },
        status: 'OPEN',
        createdAt: now.subtract(35, 'minute').toISOString(),
      },
      {
        alertId: 'alert_deferral_2',
        goalId: 'goal_python_8w',
        ruleCode: 'CHRONIC_DEFERRAL',
        severity: 'warning',
        title: '「重构异步任务调度与闭包状态机」已连续顺延 3 次',
        summary: '个人画像显示超过 90 分钟任务顺延率达 62%，建议拆解为 5 分钟零阻力起步微步。',
        suggestedAction: {
          type: 'friction_break',
          payload: { taskId: 'task_closure_refactor', goalId: 'goal_python_8w' },
        },
        status: 'OPEN',
        createdAt: now.subtract(2, 'hour').toISOString(),
      },
      {
        alertId: 'alert_deadline_3',
        goalId: 'goal_python_8w',
        ruleCode: 'DEADLINE_RISK',
        severity: 'info',
        title: '距离里程碑「异步测试全绿」仅剩 4 天',
        summary: '当前完成进度 68%，按 1.38x 个人乐观系数校准后仍有约 55 分钟工时缺口。',
        suggestedAction: {
          type: 'plan_review',
          payload: { goalId: 'goal_python_8w' },
        },
        status: 'OPEN',
        createdAt: now.subtract(5, 'hour').toISOString(),
      },
    ],
    memories: [
      {
        memoryId: 'mem_habit_morning',
        goalId: null,
        kind: 'HABIT',
        content: '工作日上午 09:00-11:30 深度编码专注度最高，优先安排高难架构与求解任务',
        tags: ['精力窗', '深度工作', '编码'],
        confidence: 0.92,
        validFrom: now.subtract(24, 'day').toISOString(),
        validTo: null,
        recallCount: 11,
      },
      {
        memoryId: 'mem_pref_weekend',
        goalId: null,
        kind: 'PREFERENCE',
        content: '周六下午仅安排复盘与轻度复习，不排超过 60 分钟的高压开发任务',
        tags: ['排期偏好', '节奏控制'],
        confidence: 0.88,
        validFrom: now.subtract(18, 'day').toISOString(),
        validTo: null,
        recallCount: 7,
      },
      {
        memoryId: 'mem_lesson_90m',
        goalId: 'goal_python_8w',
        kind: 'LESSON',
        content: '单任务预估超过 90 分钟时顺延率高达 62%，拆分为 25-45 分钟验收切片完成率显著提升',
        tags: ['反拖延', '粒度拆解', '编码'],
        confidence: 0.91,
        validFrom: now.subtract(12, 'day').toISOString(),
        validTo: null,
        recallCount: 9,
      },
      {
        memoryId: 'mem_fact_optimism',
        goalId: 'goal_python_8w',
        kind: 'FACT',
        content: '近 30 天编程实战任务实际耗时平均为预估的 1.44 倍，排期应自动乘以校准系数',
        tags: ['工时校准', '编码'],
        confidence: 0.86,
        validFrom: now.subtract(7, 'day').toISOString(),
        validTo: null,
        recallCount: 6,
      },
      {
        memoryId: 'mem_lesson_evening',
        goalId: null,
        kind: 'LESSON',
        content: '晚间 19:30-21:30 适合代码 Review 与 SM-2 闪卡复习，不宜开启陌生底层排错',
        tags: ['精力窗', '节奏控制', '复习'],
        confidence: 0.83,
        validFrom: now.subtract(5, 'day').toISOString(),
        validTo: null,
        recallCount: 4,
      },
    ],
    dreamRunCount: 0,
    personalSkills: [
      {
        skillId: 'skill_split_90m',
        slug: 'split-over-90m-tasks',
        title: '超过 90 分钟的任务，先拆 5 分钟微步再开工',
        triggerCondition: '单次待办预计时长超过 90 分钟，或已连续顺延 2 次以上时',
        strategy: '先写下 5 分钟内可完成的零阻力起点（建文件 / 列骨架 / 跑通最小示例），再把主体切分为 30–45 分钟可独立验收的小段。',
        markdownBody: buildSkillMarkdown({
          slug: 'split-over-90m-tasks',
          title: '超过 90 分钟的任务，先拆 5 分钟微步再开工',
          triggerCondition: '单次待办预计时长超过 90 分钟，或已连续顺延 2 次以上时',
          strategy: '先写下 5 分钟内可完成的零阻力起点（建文件 / 列骨架 / 跑通最小示例），再把主体切分为 30–45 分钟可独立验收的小段。',
          confidence: 0.92,
          sourceLogCount: 9,
        }),
        enabled: true,
        confidence: 0.92,
        sourceLogCount: 9,
        updatedAt: now.subtract(14, 'hour').toISOString(),
      },
      {
        skillId: 'skill_morning_deep',
        slug: 'morning-golden-deep-work',
        title: '上午 09:00–11:30 专留给高难开发与核心架构',
        triggerCondition: '安排核心代码实现、排错或系统设计类任务时',
        strategy: '优先把最需要专注力的硬骨头放进上午 09:00–11:30，把资料整理、文档润色和轻度复习留到下午或晚间。',
        markdownBody: buildSkillMarkdown({
          slug: 'morning-golden-deep-work',
          title: '上午 09:00–11:30 专留给高难开发与核心架构',
          triggerCondition: '安排核心代码实现、排错或系统设计类任务时',
          strategy: '优先把最需要专注力的硬骨头放进上午 09:00–11:30，把资料整理、文档润色和轻度复习留到下午或晚间。',
          confidence: 0.89,
          sourceLogCount: 11,
        }),
        enabled: true,
        confidence: 0.89,
        sourceLogCount: 11,
        updatedAt: now.subtract(1, 'day').toISOString(),
      },
      {
        skillId: 'skill_buffer_coding',
        slug: 'buffer-coding-estimates',
        title: '编程实战类任务自动多留约四成缓冲时间',
        triggerCondition: '估算编程实战或联调排错任务的完成时间时',
        strategy: '按个人历史实际耗时为参考，在直觉预估上多留约 35%–45% 的调试与验收缓冲，避免连锁挤占第二天日程。',
        markdownBody: buildSkillMarkdown({
          slug: 'buffer-coding-estimates',
          title: '编程实战类任务自动多留约四成缓冲时间',
          triggerCondition: '估算编程实战或联调排错任务的完成时间时',
          strategy: '按个人历史实际耗时为参考，在直觉预估上多留约 35%–45% 的调试与验收缓冲，避免连锁挤占第二天日程。',
          confidence: 0.86,
          sourceLogCount: 6,
        }),
        enabled: true,
        confidence: 0.86,
        sourceLogCount: 6,
        updatedAt: now.subtract(2, 'day').toISOString(),
      },
    ],
    wechat: {
      mode: 'SIMULATOR',
      status: 'BOUND',
      displayName: 'GoalRoute 个人助手 · 演示微信',
      qrUrl: null,
      lastActiveAt: now.subtract(4, 'minute').toISOString(),
      recentMessages: [
        {
          id: 'wx_msg_welcome',
          direction: 'out',
          text: '你好！主动巡检检测到本周多目标负荷达 118%，「重构异步任务调度与闭包状态机」已顺延 3 次。你可以直接发消息让我顺延排期或拆成 5 分钟微步。',
          proposalId: null,
          actionCard: null,
          confirmed: false,
          createdAt: now.subtract(8, 'minute').toISOString(),
        },
      ],
    },
    pendingWeChatProposalId: null,
    telemetryRecords: [
      {
        recordId: 'tel_gh_1',
        source: 'github',
        goalId: 'goal_python_8w',
        taskId: 'task_closure_refactor',
        title: 'GitHub Push · feat: 补齐异步任务调度单测',
        summary: '分支 feat/async-scheduler · 3 files changed（+142 / -18）',
        observedMinutes: 45,
        status: 'PENDING',
        createdAt: now.subtract(18, 'minute').toISOString(),
      },
      {
        recordId: 'tel_lc_2',
        source: 'leetcode',
        goalId: 'goal_algo_sprint',
        taskId: null,
        title: 'LeetCode AC · #146 LRU 缓存机制',
        summary: 'Python3 执行用时 112ms（超过 91.4% 提交），连续打卡第 6 天',
        observedMinutes: 35,
        status: 'PENDING',
        createdAt: now.subtract(52, 'minute').toISOString(),
      },
      {
        recordId: 'tel_wk_3',
        source: 'wakatime',
        goalId: 'goal_python_8w',
        taskId: 'task_closure_refactor',
        title: 'WakaTime 专注编码 · goalroute-backend',
        summary: '活跃编辑 app/services/scheduling 目录，有效键盘编码 52 分钟',
        observedMinutes: 52,
        status: 'PENDING',
        createdAt: now.subtract(95, 'minute').toISOString(),
      },
    ],
    telemetrySampleCursor: {
      github: 0,
      leetcode: 0,
      anki: 0,
      wakatime: 0,
    },
    reviewCards: [
      {
        cardId: 'card_sm2_1',
        goalId: null,
        taskId: 'task_closure_refactor',
        front: 'Python 闭包捕获循环变量的延迟绑定陷阱是什么？如何修复？',
        back: '闭包捕获的是变量引用而非定义瞬间的值，循环结束后所有闭包共享最终值。修复方式：通过默认参数绑定（lambda x=i: x）或使用 functools.partial 固化当前值。',
        easinessFactor: INITIAL_EASINESS,
        intervalDays: 1,
        repetitions: 1,
        dueDate: todayStr,
      },
      {
        cardId: 'card_sm2_2',
        goalId: null,
        taskId: null,
        front: 'CP-SAT 求解返回 INFEASIBLE 时，MUS（最小不可满足子集）有何核心价值？',
        back: 'MUS 能定位导致冲突的最小硬约束集合，避免盲目修改全部排期，并直接支持生成反事实松弛选项（例如单日扩容 +60m 或顺延次要任务）。',
        easinessFactor: INITIAL_EASINESS,
        intervalDays: 1,
        repetitions: 0,
        dueDate: todayStr,
      },
      {
        cardId: 'card_sm2_3',
        goalId: null,
        taskId: null,
        front: 'GoalRoute 的 Confirm Apply 为什么必须同时校验 sourceVersion 与 Idempotency-Key？',
        back: 'sourceVersion 执行乐观锁 CAS 校验以防止覆盖并发更新（冲突返回 409 并支持三方 Rebase）；Idempotency-Key 确保网络重试时仅单事务落库一次。',
        easinessFactor: 2.4,
        intervalDays: 3,
        repetitions: 2,
        dueDate: todayStr,
      },
    ],
  };
}

let demoStore: DemoStore = buildInitialDemoStore();

export function resetAgentHubDemoState(): void {
  demoStore = buildInitialDemoStore();
}

function nextDemoSeq(): number {
  demoStore.seq += 1;
  return demoStore.seq;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function buildMemoryGraphFromNodes(nodes: MemoryNodeDto[]): MemoryGraphDto {
  const edges: MemoryEdgeDto[] = [];
  const edgeKeys = new Set<string>();

  for (let i = 0; i < nodes.length; i += 1) {
    for (let j = i + 1; j < nodes.length; j += 1) {
      const a = nodes[i];
      const b = nodes[j];
      const hasSharedTag = a.tags.some((tag) => b.tags.includes(tag));
      if (hasSharedTag) {
        const key = `${a.memoryId}->${b.memoryId}:same_tag`;
        if (!edgeKeys.has(key)) {
          edgeKeys.add(key);
          edges.push({ source: a.memoryId, target: b.memoryId, relation: 'same_tag' });
        }
      }
    }
  }

  const hasLesson = nodes.some((n) => n.memoryId === 'mem_lesson_90m');
  const hasFact = nodes.some((n) => n.memoryId === 'mem_fact_optimism');
  if (hasLesson && hasFact) {
    edges.push({
      source: 'mem_fact_optimism',
      target: 'mem_lesson_90m',
      relation: 'supersedes',
    });
  }

  const avgRecallConfidence =
    nodes.length === 0
      ? 1
      : Math.round((nodes.reduce((sum, node) => sum + node.confidence, 0) / nodes.length) * 100) / 100;

  return {
    nodes: clone(nodes),
    edges,
    drift: {
      status: avgRecallConfidence >= 0.78 ? 'healthy' : 'watch',
      avgRecallConfidence,
    },
  };
}

const TELEMETRY_SAMPLE_TEMPLATES: Record<
  'github' | 'leetcode' | 'anki' | 'wakatime',
  Array<{ title: string; summary: string; observedMinutes: number }>
> = {
  github: [
    {
      title: 'GitHub Commit · fix: 修复 CP-SAT 边界容量松弛回归',
      summary: '分支 feat/pareto-sim · 2 files changed（+68 / -14），CI 单测全绿',
      observedMinutes: 40,
    },
    {
      title: 'GitHub PR Merged · #48 完善三方冲突 Rebase 预览',
      summary: '合并至 main · 新增 4 条契约集成测试',
      observedMinutes: 55,
    },
  ],
  leetcode: [
    {
      title: 'LeetCode AC · #207 课程表（拓扑排序）',
      summary: 'Kahn BFS 一次通过 · 耗时 32ms，与依赖图调度模型直接相关',
      observedMinutes: 30,
    },
    {
      title: 'LeetCode AC · #322 零钱兑换（动态规划）',
      summary: '空间优化至 O(amount)，复盘状态转移边界',
      observedMinutes: 25,
    },
  ],
  anki: [
    {
      title: 'Anki 牌组完成 · Python 异步与内存模型',
      summary: '今日复习 24 张卡片，正确率 91.7%，平均回忆耗时 4.2 秒',
      observedMinutes: 20,
    },
    {
      title: 'Anki 牌组完成 · 系统设计与分布式事务',
      summary: '今日复习 18 张卡片，重点巩固幂等键与乐观锁策略',
      observedMinutes: 18,
    },
  ],
  wakatime: [
    {
      title: 'WakaTime 深度会话 · frontend/src/features/agent-hub',
      summary: '连续 TypeScript 编码 48 分钟，无长时间切屏打断',
      observedMinutes: 48,
    },
    {
      title: 'WakaTime 深度会话 · docs/thesis 实验分析章节',
      summary: 'Markdown 与图表脚本连续编辑 36 分钟',
      observedMinutes: 36,
    },
  ],
};

// ---------------------------------------------------------------------------
// 1. 认知孪生 & 主动巡检 API
// ---------------------------------------------------------------------------

export function getCognitiveProfile(): Promise<AgentHubResult<CognitiveProfileDto>> {
  return callWithDemoFallback(
    async () => normalizeCognitiveProfile(await requestJson<CognitiveProfileDto>('/assistant/cognitive-profile')),
    () => clone(demoStore.profile),
  );
}

export function getPatrolAlerts(tick = true): Promise<AgentHubResult<PatrolAlertsResponseDto>> {
  const query = `?tick=${tick ? 'true' : 'false'}`;
  return callWithDemoFallback(
    async () => normalizePatrolAlertsResponse(await requestJson<PatrolAlertsResponseDto>(`/assistant/patrol/alerts${query}`)),
    () => ({
      generatedAt: demoStore.patrolGeneratedAt,
      ranTick: tick,
      items: clone(demoStore.patrolAlerts),
    }),
  );
}

export function runPatrolNow(): Promise<AgentHubResult<PatrolAlertsResponseDto>> {
  return callWithDemoFallback(
    async () =>
      normalizePatrolAlertsResponse(
        await requestJson<PatrolAlertsResponseDto>('/assistant/patrol/run', { method: 'POST' }),
      ),
    () => {
      const nowIso = new Date().toISOString();
      demoStore.patrolGeneratedAt = nowIso;
      if (!demoStore.patrolExtraAdded) {
        demoStore.patrolExtraAdded = true;
        demoStore.patrolAlerts.unshift({
          alertId: `alert_stale_${nextDemoSeq()}`,
          goalId: 'goal_english_daily',
          ruleCode: 'STALE_GOAL',
          severity: 'warning',
          title: '「技术英语精读与表达」已连续 5 天无执行记录',
          summary: '主动巡检发现该目标停滞超过阈值，建议今日插入 15 分钟微启动任务恢复连续性。',
          suggestedAction: {
            type: 'plan_review',
            payload: { goalId: 'goal_english_daily' },
          },
          status: 'OPEN',
          createdAt: nowIso,
        });
      }
      return {
        generatedAt: nowIso,
        ranTick: true,
        items: clone(demoStore.patrolAlerts),
      };
    },
  );
}

export function dismissPatrolAlert(
  alertId: string,
): Promise<AgentHubResult<{ alertId: string; status: 'DISMISSED' }>> {
  return callWithDemoFallback(
    () =>
      requestJson<{ alertId: string; status: 'DISMISSED' }>(
        `/assistant/patrol/alerts/${encodeURIComponent(alertId)}/dismiss`,
        { method: 'POST' },
      ),
    () => {
      const found = demoStore.patrolAlerts.find((item) => item.alertId === alertId);
      if (found) {
        found.status = 'DISMISSED';
      }
      return { alertId, status: 'DISMISSED' as const };
    },
  );
}

export function triggerFrictionBreak(
  taskId: string,
  reason: string,
  createProposal = true,
): Promise<AgentHubResult<FrictionBreakResultDto>> {
  return callWithDemoFallback(
    async () => {
      const raw = await requestJson<FrictionBreakResultDto>(
        `/tasks/${encodeURIComponent(taskId)}/friction-break`,
        {
          method: 'POST',
          body: { reason: reason.trim() || null, createProposal },
        },
      );
      return {
        taskId: String(raw?.taskId ?? taskId),
        goalId: String(raw?.goalId ?? ''),
        diagnosis: String(raw?.diagnosis ?? ''),
        microSteps: Array.isArray(raw?.microSteps) ? raw.microSteps : [],
        proposalId: raw?.proposalId ?? null,
      };
    },
    () => {
      const candidate = demoStore.profile.frictionCandidates.find((c) => c.taskId === taskId);
      const goalId = candidate?.goalId ?? 'goal_python_8w';
      const titleHint = candidate?.title ?? '当前受阻任务';
      const proposalId = createProposal ? `prop_fb_${nextDemoSeq()}` : null;
      return {
        taskId,
        goalId,
        diagnosis: `已针对「${titleHint}」（${reason || '启动摩擦力偏高'}）拆解出 5 分钟零阻力起步微步`,
        microSteps: [
          {
            title: '打开对应源码文件并写出 3 个空函数签名与注释占位',
            plannedMinutes: 5,
            completionCriteria: '文件保存且语法检查无报错',
          },
          {
            title: '完成最小可运行路径并打印核心状态输出',
            plannedMinutes: 20,
            completionCriteria: '本地命令行可复现预期输出',
          },
          {
            title: '补充 1 条边界单元测试并回归验证',
            plannedMinutes: 35,
            completionCriteria: '单测套件全部通过',
          },
        ],
        proposalId,
      };
    },
  );
}

// ---------------------------------------------------------------------------
// 2. 可审计情景记忆图谱 API
// ---------------------------------------------------------------------------

export function getMemoryGraph(): Promise<AgentHubResult<MemoryGraphDto>> {
  return callWithDemoFallback(
    async () => normalizeMemoryGraph(await requestJson<MemoryGraphDto>('/memory/graph')),
    () => buildMemoryGraphFromNodes(demoStore.memories),
  );
}

export function createMemoryEvent(
  payload: CreateMemoryEventPayload,
): Promise<AgentHubResult<MemoryNodeDto>> {
  const sanitizedBody: CreateMemoryEventPayload = {
    kind: payload.kind,
    content: payload.content.trim(),
    tags: payload.tags.map((t) => t.trim()).filter(Boolean),
    goalId: normalizeOptionalId(payload.goalId),
    confidence: payload.confidence,
  };
  return callWithDemoFallback(
    async () =>
      normalizeMemoryNode(
        await requestJson<MemoryNodeDto>('/memory/events', {
          method: 'POST',
          body: sanitizedBody,
        }),
      ),
    () => {
      const node: MemoryNodeDto = {
        memoryId: `mem_custom_${nextDemoSeq()}`,
        goalId: sanitizedBody.goalId ?? null,
        kind: sanitizedBody.kind,
        content: sanitizedBody.content,
        tags: sanitizedBody.tags.length > 0 ? [...sanitizedBody.tags] : ['个人约束'],
        confidence: sanitizedBody.confidence ?? 0.88,
        validFrom: new Date().toISOString(),
        validTo: null,
        recallCount: 1,
      };
      demoStore.memories.unshift(node);
      return clone(node);
    },
  );
}

export function deleteMemoryEvent(
  eventId: string,
): Promise<AgentHubResult<{ deletedId: string }>> {
  return callWithDemoFallback(
    async () => {
      const res = await requestJson<{ deletedId?: string } | undefined>(
        `/memory/events/${encodeURIComponent(eventId)}`,
        { method: 'DELETE' },
      );
      return { deletedId: res?.deletedId ?? eventId };
    },
    () => {
      demoStore.memories = demoStore.memories.filter((node) => node.memoryId !== eventId);
      return { deletedId: eventId };
    },
  );
}

// ---------------------------------------------------------------------------
// 3. 个人微信 Personal Agent API
// ---------------------------------------------------------------------------

export function getWeChatStatus(): Promise<AgentHubResult<WeChatStatusDto>> {
  return callWithDemoFallback(
    async () => normalizeWeChatStatus(await requestJson<WeChatStatusDto>('/channels/wechat/status')),
    () => clone(demoStore.wechat),
  );
}

export function requestWeChatBindCode(
  mode: WeChatMode,
): Promise<AgentHubResult<WeChatBindCodeDto>> {
  return callWithDemoFallback(
    async () =>
      normalizeWeChatBindCode(
        await requestJson<WeChatBindCodeDto>('/channels/wechat/bind-code', {
          method: 'POST',
          body: { mode },
        }),
      ),
    () => {
      demoStore.wechat.mode = mode;
      demoStore.wechat.lastActiveAt = new Date().toISOString();
      if (mode === 'ILINK') {
        demoStore.wechat.status = 'WAITING_SCAN';
        const qrPayload = `ilink://goalroute.local/bind?nonce=gr_${nextDemoSeq()}`;
        demoStore.wechat.qrUrl = qrPayload;
        return {
          status: 'WAITING_SCAN' as const,
          mode: 'ILINK' as const,
          qrPayload,
          expiresInSec: 180,
          note: '未检测到本地微信 iLink 凭证，已生成高保真演示绑定二维码；也可随时切换至本地模拟器体验完整闭环。',
        };
      }
      demoStore.wechat.status = 'BOUND';
      demoStore.wechat.qrUrl = null;
      return {
        status: 'BOUND' as const,
        mode: 'SIMULATOR' as const,
        qrPayload: `simulator://goalroute.local/session_${nextDemoSeq()}`,
        expiresInSec: 3600,
        note: '已切换至离线高保真微信模拟器模式，所有指令均走先审后写提案闭环。',
      };
    },
  );
}

export function sendWeChatSimulation(
  text: string,
  goalId?: string | null,
): Promise<AgentHubResult<WeChatSimulateReplyDto>> {
  const sanitizedGoalId = normalizeOptionalId(goalId);
  return callWithDemoFallback(
    async () =>
      normalizeWeChatSimulateReply(
        await requestJson<WeChatSimulateReplyDto>('/channels/wechat/simulate', {
          method: 'POST',
          body: { text, goalId: sanitizedGoalId },
        }),
      ),
    () => {
      const trimmed = text.trim();
      const nowIso = new Date().toISOString();
      demoStore.wechat.lastActiveAt = nowIso;
      demoStore.wechat.recentMessages.push({
        id: `wx_in_${nextDemoSeq()}`,
        direction: 'in',
        text: trimmed,
        proposalId: null,
        actionCard: null,
        confirmed: false,
        createdAt: nowIso,
      });

      const isConfirm =
        /^(确认|确认执行|同意|通过|执行|ok|confirm)$/i.test(trimmed) ||
        trimmed.includes('确认执行');

      let reply: WeChatSimulateReplyDto;

      if (isConfirm) {
        const proposalId = demoStore.pendingWeChatProposalId ?? `prop_wx_confirm_${nextDemoSeq()}`;
        demoStore.pendingWeChatProposalId = null;
        for (const msg of demoStore.wechat.recentMessages) {
          if (msg.proposalId === proposalId) {
            msg.confirmed = true;
          }
        }
        reply = {
          replyText: `已收到确认口令！提案 ${proposalId} 已通过版本锁与护栏校验并原子落库，相关任务排期已同步更新。`,
          intent: 'confirm_proposal',
          proposalId,
          actionCard: null,
          confirmed: true,
        };
      } else if (/(微步|5分钟|5 分钟|拆|卡住|拖延|受阻)/.test(trimmed)) {
        const proposalId = `prop_wx_fb_${nextDemoSeq()}`;
        demoStore.pendingWeChatProposalId = proposalId;
        reply = {
          replyText: '已为卡住的任务生成 5 分钟零阻力起步微步提案（先审后写，确认前不改表）：',
          intent: 'friction_break',
          proposalId,
          actionCard: {
            title: '5 分钟防拖延微步拆分提案',
            summary: '拆为 3 步：5m 空函数骨架 → 20m 最小闭环运行 → 35m 补齐单测。回复「确认执行」即可落库。',
            confirmPhrase: '确认执行',
          },
          confirmed: false,
        };
      } else if (/(快到期|本周|进度|状态|查看|看看|总结)/.test(trimmed)) {
        reply = {
          replyText:
            '本周快到期清单：①「异步测试全绿」距截止 4 天（进度 68%）；②「重构异步任务调度与闭包状态机」已顺延 3 次；③ 跨目标周负荷 118%，建议顺延 1 项次要文档任务。',
          intent: 'status_query',
          proposalId: null,
          actionCard: null,
          confirmed: false,
        };
      } else {
        const proposalId = `prop_wx_plan_${nextDemoSeq()}`;
        demoStore.pendingWeChatProposalId = proposalId;
        reply = {
          replyText:
            '收到！已记录今日有效学习进度，并按 1.38x 个人乐观系数重算后续排期，生成待审变更提案：',
          intent: 'plan_adjust',
          proposalId,
          actionCard: {
            title: '排期顺延与周负荷再平衡提案',
            summary:
              '登记今日学习 30m，将后两天未完成任务平滑顺延 +2 天（已完成任务保持 KEEP 锁定，本周峰值负荷回落至 82%）。',
            confirmPhrase: '确认执行',
          },
          confirmed: false,
        };
      }

      demoStore.wechat.recentMessages.push({
        id: `wx_out_${nextDemoSeq()}`,
        direction: 'out',
        text: reply.replyText,
        proposalId: reply.proposalId,
        actionCard: reply.actionCard,
        confirmed: reply.confirmed,
        createdAt: new Date().toISOString(),
      });

      return clone(reply);
    },
  );
}

// ---------------------------------------------------------------------------
// 4. 外部现实遥测雷达 API（GRTP-v1 安全暂存箱）
// ---------------------------------------------------------------------------

export function getPendingTelemetry(
  status?: TelemetryStatus | 'ALL',
): Promise<AgentHubResult<{ items: PendingTelemetryDto[] }>> {
  const query = status ? `?status=${encodeURIComponent(status)}` : '';
  return callWithDemoFallback(
    async () => {
      const raw = await requestJson<{ items?: PendingTelemetryDto[] }>(`/telemetry/pending${query}`);
      const items = Array.isArray(raw?.items) ? raw.items.map(normalizeTelemetryRecord) : [];
      return { items };
    },
    () => {
      const items =
        status && status !== 'ALL'
          ? demoStore.telemetryRecords.filter((item) => item.status === status)
          : demoStore.telemetryRecords;
      return { items: clone(items) };
    },
  );
}

export function simulateTelemetrySample(
  source: 'github' | 'leetcode' | 'anki' | 'wakatime',
  goalId?: string | null,
): Promise<AgentHubResult<PendingTelemetryDto>> {
  const sanitizedGoalId = normalizeOptionalId(goalId);
  return callWithDemoFallback(
    async () =>
      normalizeTelemetryRecord(
        await requestJson<PendingTelemetryDto>('/telemetry/simulate-sample', {
          method: 'POST',
          body: { source, goalId: sanitizedGoalId },
        }),
      ),
    () => {
      const templates = TELEMETRY_SAMPLE_TEMPLATES[source];
      const cursor = demoStore.telemetrySampleCursor[source];
      const tpl = templates[cursor % templates.length];
      demoStore.telemetrySampleCursor[source] = cursor + 1;

      const record: PendingTelemetryDto = {
        recordId: `tel_${source}_${nextDemoSeq()}`,
        source,
        goalId: goalId ?? 'goal_python_8w',
        taskId: source === 'github' || source === 'wakatime' ? 'task_closure_refactor' : null,
        title: tpl.title,
        summary: tpl.summary,
        observedMinutes: tpl.observedMinutes,
        status: 'PENDING',
        createdAt: new Date().toISOString(),
      };
      demoStore.telemetryRecords.unshift(record);
      return clone(record);
    },
  );
}

export function confirmTelemetryRecord(
  recordId: string,
  payload: { action: 'confirm_log' | 'dismiss'; taskId?: string | null; minutes?: number },
): Promise<AgentHubResult<PendingTelemetryDto>> {
  const sanitizedBody: { action: 'confirm_log' | 'dismiss'; taskId?: string | null; minutes?: number } = {
    action: payload.action,
    taskId: normalizeOptionalId(payload.taskId),
    ...(payload.minutes !== undefined ? { minutes: payload.minutes } : {}),
  };
  return callWithDemoFallback(
    async () =>
      normalizeTelemetryRecord(
        await requestJson<PendingTelemetryDto>(
          `/telemetry/pending/${encodeURIComponent(recordId)}/confirm`,
          {
            method: 'POST',
            body: sanitizedBody,
          },
        ),
      ),
    () => {
      const record = demoStore.telemetryRecords.find((item) => item.recordId === recordId);
      const nextStatus: TelemetryStatus = payload.action === 'confirm_log' ? 'CONFIRMED' : 'DISMISSED';
      if (record) {
        record.status = nextStatus;
        if (payload.taskId !== undefined) record.taskId = payload.taskId;
        if (payload.minutes !== undefined) record.observedMinutes = payload.minutes;
        return clone(record);
      }
      return {
        recordId,
        source: 'webhook',
        goalId: null,
        taskId: payload.taskId ?? null,
        title: '外部遥测事件',
        summary: '已处理遥测记录',
        observedMinutes: payload.minutes ?? 30,
        status: nextStatus,
        createdAt: new Date().toISOString(),
      };
    },
  );
}

// ---------------------------------------------------------------------------
// 5. SM-2 防遗忘复习 API
// ---------------------------------------------------------------------------

export function getDueReviewCards(
  goalId?: string | null,
): Promise<AgentHubResult<DueReviewCardsDto>> {
  const normalizedGoalId = normalizeOptionalId(goalId);
  const query = normalizedGoalId ? `?goalId=${encodeURIComponent(normalizedGoalId)}` : '';
  return callWithDemoFallback(
    async () => normalizeDueReviewCards(await requestJson<DueReviewCardsDto>(`/learning/review-cards/due${query}`)),
    () => {
      const todayStr = dayjs().format('YYYY-MM-DD');
      const items = demoStore.reviewCards.filter((card) => {
        const due = card.dueDate <= todayStr;
        if (!due) return false;
        if (!normalizedGoalId) return true;
        return card.goalId === null || card.goalId === normalizedGoalId;
      });
      return {
        dueCount: items.length,
        items: clone(items),
      };
    },
  );
}

export function createReviewCard(payload: {
  goalId?: string | null;
  taskId?: string | null;
  front: string;
  back: string;
}): Promise<AgentHubResult<ReviewCardDto>> {
  const sanitizedBody = {
    goalId: normalizeOptionalId(payload.goalId),
    taskId: normalizeOptionalId(payload.taskId),
    front: payload.front.trim(),
    back: payload.back.trim(),
  };
  return callWithDemoFallback(
    async () =>
      normalizeReviewCard(
        await requestJson<ReviewCardDto>('/learning/review-cards', {
          method: 'POST',
          body: sanitizedBody,
        }),
      ),
    () => {
      const card: ReviewCardDto = {
        cardId: `card_sm2_${nextDemoSeq()}`,
        goalId: sanitizedBody.goalId,
        taskId: sanitizedBody.taskId,
        front: sanitizedBody.front,
        back: sanitizedBody.back,
        easinessFactor: INITIAL_EASINESS,
        intervalDays: 1,
        repetitions: 0,
        dueDate: dayjs().format('YYYY-MM-DD'),
      };
      demoStore.reviewCards.push(card);
      return clone(card);
    },
  );
}

export function gradeReviewCard(
  cardId: string,
  quality: ReviewGrade,
): Promise<AgentHubResult<ReviewGradeResultDto>> {
  return callWithDemoFallback(
    async () => {
      const raw = await requestJson<ReviewGradeResultDto>(
        `/learning/review-cards/${encodeURIComponent(cardId)}/grade`,
        {
          method: 'POST',
          body: { quality },
        },
      );
      return {
        cardId: String(raw?.cardId ?? cardId),
        easinessFactor:
          typeof raw?.easinessFactor === 'number' && !Number.isNaN(raw.easinessFactor)
            ? raw.easinessFactor
            : INITIAL_EASINESS,
        intervalDays:
          typeof raw?.intervalDays === 'number' && !Number.isNaN(raw.intervalDays)
            ? raw.intervalDays
            : 1,
        repetitions:
          typeof raw?.repetitions === 'number' && !Number.isNaN(raw.repetitions) ? raw.repetitions : 0,
        nextDueDate: raw?.nextDueDate ? String(raw.nextDueDate) : dayjs().add(1, 'day').format('YYYY-MM-DD'),
      };
    },
    () => {
      const today = dayjs();
      const target = demoStore.reviewCards.find((card) => card.cardId === cardId);
      const sm2Input: ReviewCard = {
        id: cardId,
        front: target?.front ?? '',
        back: target?.back ?? '',
        repetitions: target?.repetitions ?? 0,
        easiness: target?.easinessFactor ?? INITIAL_EASINESS,
        intervalDays: target?.intervalDays ?? 1,
        dueDate: target?.dueDate ?? today.format('YYYY-MM-DD'),
        reviews: target?.repetitions ?? 0,
      };
      const updated = schedule(sm2Input, quality, today);
      const nextDueDate = updated.dueDate ?? today.add(updated.intervalDays, 'day').format('YYYY-MM-DD');

      if (target) {
        target.easinessFactor = updated.easiness;
        target.intervalDays = updated.intervalDays;
        target.repetitions = updated.repetitions;
        target.dueDate = nextDueDate;
      }

      return {
        cardId,
        easinessFactor: updated.easiness,
        intervalDays: updated.intervalDays,
        repetitions: updated.repetitions,
        nextDueDate,
      };
    },
  );
}

// ---------------------------------------------------------------------------
// 6. 夜间复盘整理与个人方法卡 API（§6.2）
// ---------------------------------------------------------------------------

export function runDreamConsolidate(): Promise<AgentHubResult<DreamConsolidateResultDto>> {
  return callWithDemoFallback(
    async () =>
      normalizeDreamConsolidateResult(
        await requestJson<DreamConsolidateResultDto>('/assistant/dream-consolidate', {
          method: 'POST',
        }),
      ),
    () => {
      const nowIso = new Date().toISOString();
      demoStore.dreamRunCount += 1;

      const hasEveningSkill = demoStore.personalSkills.some(
        (item) => item.slug === 'evening-light-review-guard',
      );

      if (!hasEveningSkill) {
        const distilled: PersonalSkillDto = {
          skillId: `skill_dream_${nextDemoSeq()}`,
          slug: 'evening-light-review-guard',
          title: '晚间 19:30 后以复盘与巩固为主，不开新坑',
          triggerCondition: '晚间 19:30–21:30 规划学习或开发收尾事项时',
          strategy: '优先安排代码复查、当日笔记整理与间隔复习卡片，把陌生模块排错顺延到次日上午黄金专注窗。',
          markdownBody: buildSkillMarkdown({
            slug: 'evening-light-review-guard',
            title: '晚间 19:30 后以复盘与巩固为主，不开新坑',
            triggerCondition: '晚间 19:30–21:30 规划学习或开发收尾事项时',
            strategy: '优先安排代码复查、当日笔记整理与间隔复习卡片，把陌生模块排错顺延到次日上午黄金专注窗。',
            confidence: 0.87,
            sourceLogCount: 5,
          }),
          enabled: true,
          confidence: 0.87,
          sourceLogCount: 5,
          updatedAt: nowIso,
        };
        demoStore.personalSkills.unshift(distilled);
      } else {
        demoStore.personalSkills = demoStore.personalSkills.map((item, idx) => {
          if (idx !== 0) return item;
          const nextLogs = item.sourceLogCount + 1;
          const nextConfidence = Math.min(0.98, Number((item.confidence + 0.01).toFixed(2)));
          return {
            ...item,
            sourceLogCount: nextLogs,
            confidence: nextConfidence,
            updatedAt: nowIso,
            markdownBody: buildSkillMarkdown({
              slug: item.slug,
              title: item.title,
              triggerCondition: item.triggerCondition,
              strategy: item.strategy,
              confidence: nextConfidence,
              sourceLogCount: nextLogs,
            }),
          };
        });
      }

      const nextOptimism =
        demoStore.profile.sampleCount > 0
          ? Number(Math.max(1.05, demoStore.profile.optimismRatio - 0.02).toFixed(2))
          : null;

      return {
        durationMs: 42 + demoStore.dreamRunCount * 6,
        optimismRatio: nextOptimism,
        consolidatedMemories: Math.max(3, Math.min(demoStore.memories.length, 5)),
        supersededMemories: 1,
        morningBrief:
          '明日晨报：上午 09:00–11:30 建议先推进「重构异步任务调度与闭包状态机」的 5 分钟起步切片；本周跨目标安排偏紧，可将非紧急文档整理平滑后移 1 天，晚间仅保留 20 分钟轻复盘。',
        distilledSkills: clone(demoStore.personalSkills),
      };
    },
  );
}

export function listPersonalSkills(): Promise<AgentHubResult<{ items: PersonalSkillDto[] }>> {
  return callWithDemoFallback(
    async () => {
      const raw = await requestJson<{ items?: PersonalSkillDto[] }>('/assistant/skills');
      const items = Array.isArray(raw?.items) ? raw.items.map(normalizePersonalSkill) : [];
      return { items };
    },
    () => ({
      items: clone(demoStore.personalSkills),
    }),
  );
}

export function updatePersonalSkill(
  skillId: string,
  payload: UpdatePersonalSkillPayload,
): Promise<AgentHubResult<PersonalSkillDto>> {
  const sanitizedPayload: UpdatePersonalSkillPayload = {
    ...(payload.enabled !== undefined ? { enabled: payload.enabled } : {}),
    ...(payload.title !== undefined ? { title: payload.title.trim() } : {}),
    ...(payload.triggerCondition !== undefined
      ? { triggerCondition: payload.triggerCondition.trim() }
      : {}),
    ...(payload.strategy !== undefined ? { strategy: payload.strategy.trim() } : {}),
    ...(payload.markdownBody !== undefined ? { markdownBody: payload.markdownBody } : {}),
  };

  return callWithDemoFallback(
    async () =>
      normalizePersonalSkill(
        await requestJson<PersonalSkillDto>(`/assistant/skills/${encodeURIComponent(skillId)}`, {
          method: 'PATCH',
          body: sanitizedPayload,
        }),
      ),
    () => {
      const nowIso = new Date().toISOString();
      const target = demoStore.personalSkills.find((item) => item.skillId === skillId);
      if (!target) {
        const created = normalizePersonalSkill({
          skillId,
          slug: skillId,
          title: sanitizedPayload.title || '个人方法卡',
          triggerCondition: sanitizedPayload.triggerCondition || '在相似任务场景触发',
          strategy: sanitizedPayload.strategy || '',
          enabled: sanitizedPayload.enabled ?? true,
          markdownBody: sanitizedPayload.markdownBody,
          updatedAt: nowIso,
        });
        demoStore.personalSkills.unshift(created);
        return clone(created);
      }

      if (sanitizedPayload.enabled !== undefined) target.enabled = sanitizedPayload.enabled;
      if (sanitizedPayload.title !== undefined && sanitizedPayload.title.length > 0) {
        target.title = sanitizedPayload.title;
      }
      if (sanitizedPayload.triggerCondition !== undefined) {
        target.triggerCondition = sanitizedPayload.triggerCondition;
      }
      if (sanitizedPayload.strategy !== undefined) {
        target.strategy = sanitizedPayload.strategy;
      }
      target.updatedAt = nowIso;
      target.markdownBody =
        sanitizedPayload.markdownBody !== undefined
          ? sanitizedPayload.markdownBody
          : buildSkillMarkdown({
              slug: target.slug,
              title: target.title,
              triggerCondition: target.triggerCondition,
              strategy: target.strategy,
              confidence: target.confidence,
              sourceLogCount: target.sourceLogCount,
            });

      return clone(target);
    },
  );
}

export function deletePersonalSkill(
  skillId: string,
): Promise<AgentHubResult<{ deletedId: string }>> {
  return callWithDemoFallback(
    async () => {
      const res = await requestJson<{ deletedId?: string } | undefined>(
        `/assistant/skills/${encodeURIComponent(skillId)}`,
        { method: 'DELETE' },
      );
      return { deletedId: res?.deletedId ?? skillId };
    },
    () => {
      demoStore.personalSkills = demoStore.personalSkills.filter((item) => item.skillId !== skillId);
      return { deletedId: skillId };
    },
  );
}

// ---------------------------------------------------------------------------
// 7. 原生对外双协议：MCP Server + A2A Agent Card + 主动心跳推微信 API（§6.3）
// ---------------------------------------------------------------------------

const DEMO_MCP_TOOLS: McpToolSchemaDto[] = [
  {
    name: 'get_today_focus',
    description: '读取今日最值得优先推进的任务列表、剩余可用时长与黄金专注时段',
    mode: 'read',
    inputSchema: {
      type: 'object',
      properties: {
        goalId: { type: 'string', description: '可选，按指定目标过滤' },
      },
    },
  },
  {
    name: 'get_cognitive_profile',
    description: '读取个人 24 小时精力节律、时间预估偏差与历史完成率画像',
    mode: 'read',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_patrol_alerts',
    description: '查看主动巡检检出的跨目标过载、临期与反复顺延提醒',
    mode: 'read',
    inputSchema: {
      type: 'object',
      properties: {
        onlyOpen: { type: 'boolean', default: true },
      },
    },
  },
  {
    name: 'simulate_replan',
    description: '在不修改正式计划的前提下试算重排方案，并生成待你确认的调整提案',
    mode: 'proposal',
    inputSchema: {
      type: 'object',
      properties: {
        goalId: { type: 'string' },
        weeklyAvailableMinutes: { type: 'number', default: 240 },
      },
      required: ['goalId'],
    },
  },
  {
    name: 'create_friction_break_proposal',
    description: '针对反复顺延的大任务生成 5 分钟零阻力起步微步待审提案（先审后写）',
    mode: 'proposal',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string' },
        reason: { type: 'string' },
      },
      required: ['taskId'],
    },
  },
];

function buildDemoA2aAgentCard(): A2aAgentCardDto {
  return {
    name: 'GoalRoute Personal Execution OS',
    version: '3.0.0',
    protocol: 'a2a/1.0',
    mcpEndpoint: '/mcp',
    capabilities: [
      'mcp-jsonrpc-2.0',
      'read-only-context-query',
      'proposal-confirm-apply-guardrail',
      'sleep-time-skill-distillation',
      'proactive-heartbeat-dispatch',
    ],
    skills: [
      {
        id: 'get_today_focus',
        name: '今日聚焦查询',
        description: '读取今日最值得优先推进的任务与黄金专注时段',
      },
      {
        id: 'get_cognitive_profile',
        name: '个人精力与时间画像',
        description: '返回历史预估偏差、完成率与 24 小时精力节律',
      },
      {
        id: 'list_patrol_alerts',
        name: '主动风险与过载提醒',
        description: '拉取跨目标过载、截止临近与反复顺延提醒',
      },
      {
        id: 'simulate_replan',
        name: '排期重算待审提案',
        description: '只读试算重排并生成待确认提案，不绕过审批直接改库',
      },
      {
        id: 'create_friction_break_proposal',
        name: '5 分钟微步起步提案',
        description: '将卡住的大任务拆成零阻力起步微步并进入待审清单',
      },
    ],
  };
}

function buildDemoMcpManifest(): McpManifestDto {
  return {
    serverName: 'GoalRoute Personal Execution OS',
    version: '3.0.0',
    protocolVersion: '2025-03-26',
    mcpEndpoint: '/mcp',
    a2aCardUrl: '/.well-known/agent.json',
    status: 'demo',
    tools: clone(DEMO_MCP_TOOLS),
    clientSnippets: buildDefaultClientSnippets('/mcp'),
  };
}

export function getA2aAgentCard(): Promise<AgentHubResult<A2aAgentCardDto>> {
  return callWithDemoFallback(
    async () => normalizeA2aAgentCard(await requestRootJson<A2aAgentCardDto>('/.well-known/agent.json')),
    () => buildDemoA2aAgentCard(),
  );
}

export function getMcpManifest(): Promise<AgentHubResult<McpManifestDto>> {
  return callWithDemoFallback(
    async () => normalizeMcpManifest(await requestJson<McpManifestDto>('/integrations/mcp/manifest')),
    () => buildDemoMcpManifest(),
  );
}

export function invokeMcpRpc(
  method: 'initialize' | 'tools/list' | 'tools/call',
  params?: Record<string, unknown>,
): Promise<AgentHubResult<McpJsonRpcResponseDto>> {
  const rpcId = `gr_rpc_${nextDemoSeq()}`;
  const rpcPayload: Record<string, unknown> = {
    jsonrpc: '2.0',
    id: rpcId,
    method,
    ...(params !== undefined ? { params } : {}),
  };

  return callWithDemoFallback(
    async () => {
      const raw = await requestRootJson<Partial<McpJsonRpcResponseDto>>('/mcp', {
        method: 'POST',
        body: rpcPayload,
      });
      return {
        jsonrpc: '2.0' as const,
        id: raw?.id ?? rpcId,
        ...(raw?.result !== undefined ? { result: raw.result } : {}),
        ...(raw?.error !== undefined ? { error: raw.error } : {}),
      };
    },
    () => {
      if (method === 'initialize') {
        return {
          jsonrpc: '2.0' as const,
          id: rpcId,
          result: {
            protocolVersion: '2025-03-26',
            serverInfo: {
              name: 'GoalRoute Personal Execution OS',
              version: '3.0.0',
            },
            capabilities: {
              tools: { listChanged: false },
            },
          },
        };
      }

      if (method === 'tools/list') {
        return {
          jsonrpc: '2.0' as const,
          id: rpcId,
          result: {
            tools: clone(DEMO_MCP_TOOLS),
          },
        };
      }

      const toolName = typeof params?.name === 'string' ? params.name : 'get_today_focus';
      const args =
        params?.arguments && typeof params.arguments === 'object'
          ? (params.arguments as Record<string, unknown>)
          : {};

      let structuredContent: Record<string, unknown>;
      let summaryText: string;

      switch (toolName) {
        case 'get_today_focus': {
          const openCount = demoStore.patrolAlerts.filter((a) => a.status === 'OPEN').length;
          structuredContent = {
            date: dayjs().format('YYYY-MM-DD'),
            goldenWindows: clone(demoStore.profile.goldenWindows),
            openAlertCount: openCount,
            focusTasks: [
              {
                taskId: 'task_closure_refactor',
                goalId: String(args.goalId ?? 'goal_python_8w'),
                title: '重构异步任务调度与闭包状态机（建议先做 5 分钟起步）',
                plannedMinutes: 45,
                priority: '高',
              },
              {
                taskId: 'task_async_tests',
                goalId: String(args.goalId ?? 'goal_python_8w'),
                title: '补全异步调度边界测试用例',
                plannedMinutes: 35,
                priority: '中',
              },
            ],
          };
          summaryText = `今日聚焦 2 项核心任务，推荐在 ${demoStore.profile.goldenWindows[0] ?? '09:00-11:30'} 黄金时段优先推进，当前有 ${openCount} 条待留意提醒。`;
          break;
        }
        case 'get_cognitive_profile': {
          structuredContent = clone(demoStore.profile) as unknown as Record<string, unknown>;
          summaryText = `已读取个人画像（样本 ${demoStore.profile.sampleCount} 条，30 天完成率 ${Math.round(demoStore.profile.completionRate30d * 100)}%，黄金专注窗 ${demoStore.profile.goldenWindows.join(' / ')}）。`;
          break;
        }
        case 'list_patrol_alerts': {
          const openItems = demoStore.patrolAlerts.filter((a) => a.status === 'OPEN');
          structuredContent = {
            generatedAt: demoStore.patrolGeneratedAt,
            openCount: openItems.length,
            items: clone(openItems),
          };
          summaryText = `当前检出 ${openItems.length} 条待留意提醒：${openItems[0]?.title ?? '各目标节奏健康'}。`;
          break;
        }
        case 'simulate_replan': {
          const proposalId = `prop_mcp_sim_${nextDemoSeq()}`;
          structuredContent = {
            goalId: String(args.goalId ?? 'goal_python_8w'),
            weeklyAvailableMinutes: Number(args.weeklyAvailableMinutes ?? 240),
            proposalId,
            status: 'PENDING_REVIEW',
            peakLoadAfterRatio: 0.82,
            guardrail: '先审后写 · 仅生成待确认提案，不会静默改写现有计划',
          };
          summaryText = `已试算均衡重排方案并生成待审提案 ${proposalId}（周负荷压至 82%，等待用户在工作台确认落库）。`;
          break;
        }
        case 'create_friction_break_proposal': {
          const proposalId = `prop_mcp_fb_${nextDemoSeq()}`;
          structuredContent = {
            taskId: String(args.taskId ?? 'task_closure_refactor'),
            proposalId,
            status: 'PENDING_REVIEW',
            microSteps: [
              { title: '打开目标文件并列出 3 个核心函数骨架', plannedMinutes: 5 },
              { title: '跑通最小闭环示例并打印结果', plannedMinutes: 20 },
              { title: '补全 1 条关键边界测试', plannedMinutes: 30 },
            ],
            guardrail: '先审后写 · 仅生成待确认提案，不直接修改任务表',
          };
          summaryText = `已拆出 3 条零阻力微步并生成待审提案 ${proposalId}（首步 5 分钟起步，等待用户确认）。`;
          break;
        }
        default: {
          return {
            jsonrpc: '2.0' as const,
            id: rpcId,
            error: {
              code: -32602,
              message: `未找到名为 ${toolName} 的开放工具`,
            },
          };
        }
      }

      return {
        jsonrpc: '2.0' as const,
        id: rpcId,
        result: {
          content: [{ type: 'text', text: summaryText }],
          structuredContent,
          isError: false,
        },
      };
    },
  );
}

export function dispatchWeChatHeartbeat(): Promise<AgentHubResult<HeartbeatDispatchResultDto>> {
  return callWithDemoFallback(
    async () =>
      normalizeHeartbeatDispatchResult(
        await requestJson<HeartbeatDispatchResultDto>('/channels/heartbeat/dispatch', {
          method: 'POST',
        }),
      ),
    () => {
      const nowIso = new Date().toISOString();
      const openAlerts = demoStore.patrolAlerts.filter((a) => a.status === 'OPEN');
      const alertCount = openAlerts.length;
      const topAlert = openAlerts[0];
      const brief =
        alertCount > 0
          ? `主动提醒：当前检测到 ${alertCount} 条需要留意的节奏信号，最紧急的是「${topAlert.title}」。建议先在上午黄金窗推进核心任务，或回复我帮你顺延次要安排。`
          : '主动提醒：刚刚完成一次全目标巡检，各目标进度与时间负荷都在舒适区间内，可以按原计划轻松推进。';

      const proposalId = alertCount > 0 ? `prop_wx_hb_${nextDemoSeq()}` : null;
      if (proposalId) {
        demoStore.pendingWeChatProposalId = proposalId;
      }

      const wechatMessage: WeChatMessageDto = {
        id: `wx_hb_${nextDemoSeq()}`,
        direction: 'out',
        text: brief,
        proposalId,
        actionCard:
          alertCount > 0
            ? {
                title: '主动巡检 · 一键平滑排期建议',
                summary: `${topAlert.summary} 回复「确认执行」即可按安全提案平滑调整。`,
                confirmPhrase: '确认执行',
              }
            : null,
        confirmed: false,
        createdAt: nowIso,
      };

      demoStore.wechat.lastActiveAt = nowIso;
      demoStore.wechat.recentMessages.push(wechatMessage);

      return {
        dispatched: true,
        alertCount,
        wechatMessage: clone(wechatMessage),
        brief,
      };
    },
  );
}
