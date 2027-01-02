import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dayjs from 'dayjs';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Cpu,
  Globe,
  KeyRound,
  Loader2,
  Play,
  Plug,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Terminal,
  Trash2,
  Wrench,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { toast } from 'sonner';
import {
  callExternalMcpTool,
  createExternalMcpServer,
  createPersonalAccessToken,
  deleteExternalMcpServer,
  discoverExternalMcpTools,
  emitDataMutated,
  getA2aAgentCard,
  getCanonicalApiOrigin,
  getCanonicalMcpEndpoint,
  getMcpManifest,
  invokeMcpRpc,
  listExternalMcpServers,
  listPersonalAccessTokens,
  revokePersonalAccessToken,
  sendMobileQuickCapture,
  updateExternalMcpServer,
  type A2aAgentCardDto,
  type CallExternalMcpResultDto,
  type DiscoverExternalMcpResultDto,
  type ExternalMcpServerDto,
  type ExternalMcpStatus,
  type ExternalMcpToolDto,
  type McpJsonRpcResponseDto,
  type McpManifestDto,
  type McpToolSchemaDto,
  type MobileQuickCaptureResultDto,
  type PersonalAccessTokenDto,
  type PersonalAccessTokenScope,
} from './api';

export interface McpConnectPanelProps {
  goalId?: string | null;
}

type ClientTabKey = 'cursor' | 'claudeDesktop' | 'cherryStudio' | 'openClaw';

interface ToolHumanMeta {
  title: string;
  description: string;
  mode: 'read' | 'proposal';
}

const TOOL_HUMAN_META: Record<string, ToolHumanMeta> = {
  get_today_focus: {
    title: '查看今日聚焦',
    description: '读取今天最重要的待办、截止提醒与当日剩余可用时间',
    mode: 'read',
  },
  get_cognitive_profile: {
    title: '读取个人时间画像',
    description: '同步你的高效时段与历史耗时规律，避免外部 AI 排期过满',
    mode: 'read',
  },
  list_patrol_alerts: {
    title: '查看风险提醒',
    description: '获取跨目标过载、连续顺延或临近截止的主动提醒',
    mode: 'read',
  },
  simulate_replan: {
    title: '沙盘推演重排',
    description: '试算新的周排期方案，仅生成待确认建议，经你同意才会改动计划',
    mode: 'proposal',
  },
  create_friction_break_proposal: {
    title: '拆解 5 分钟微步',
    description: '把卡住的大任务拆成零阻力起步微步，生成待确认建议等你拍板',
    mode: 'proposal',
  },
};

const DEFAULT_FALLBACK_TOOLS: readonly McpToolSchemaDto[] = [
  {
    name: 'get_today_focus',
    description: TOOL_HUMAN_META.get_today_focus.description,
    mode: 'read',
  },
  {
    name: 'get_cognitive_profile',
    description: TOOL_HUMAN_META.get_cognitive_profile.description,
    mode: 'read',
  },
  {
    name: 'list_patrol_alerts',
    description: TOOL_HUMAN_META.list_patrol_alerts.description,
    mode: 'read',
  },
  {
    name: 'simulate_replan',
    description: TOOL_HUMAN_META.simulate_replan.description,
    mode: 'proposal',
  },
  {
    name: 'create_friction_break_proposal',
    description: TOOL_HUMAN_META.create_friction_break_proposal.description,
    mode: 'proposal',
  },
];

const CLIENT_TABS: ReadonlyArray<{
  key: ClientTabKey;
  label: string;
  fileHint: string;
}> = [
  { key: 'cursor', label: 'Cursor', fileHint: '.cursor/mcp.json' },
  {
    key: 'claudeDesktop',
    label: 'Claude Desktop',
    fileHint: 'claude_desktop_config.json',
  },
  {
    key: 'cherryStudio',
    label: 'Cherry Studio',
    fileHint: 'cherry-studio.mcp.json',
  },
  { key: 'openClaw', label: 'OpenClaw', fileHint: 'openclaw.mcp.json' },
];

const TOKEN_SCOPES: ReadonlyArray<{
  value: PersonalAccessTokenScope;
  label: string;
  desc: string;
}> = [
  { value: 'all', label: '全部能力', desc: 'MCP 工具、手机速记与日历订阅通用' },
  { value: 'mcp', label: 'MCP 工具', desc: '仅限 Cursor、Claude 等 AI 客户端连接' },
  { value: 'mobile_shortcut', label: '手机速记', desc: '仅限 iPhone 快捷指令写入待确认收件箱' },
  { value: 'calendar_ics', label: '日历订阅', desc: '仅限 Apple / Google 日历只读订阅' },
];

const SCOPE_LABELS: Record<PersonalAccessTokenScope, string> = {
  all: '全部能力',
  mcp: 'MCP 工具',
  mobile_shortcut: '手机速记',
  calendar_ics: '日历订阅',
};

const EXTERNAL_STATUS_META: Record<
  ExternalMcpStatus,
  { label: string; tone: 'emerald' | 'amber' | 'rose' | 'neutral' }
> = {
  CONNECTED: { label: '已连通', tone: 'emerald' },
  DEGRADED: { label: '连接降级', tone: 'amber' },
  ERROR: { label: '连接异常', tone: 'rose' },
  UNKNOWN: { label: '待检测', tone: 'neutral' },
};

const TOOLS_LIST_VALUE = '__tools_list__';
const DEFAULT_QUICK_CAPTURE_SAMPLE =
  '今晚 8 点复习动态规划并整理 3 道高频错题，约 45 分钟';

interface RpcCallRecord {
  requestFrame: {
    jsonrpc: '2.0';
    id: string;
    method: 'tools/list' | 'tools/call';
    params?: Record<string, unknown>;
  };
  responseFrame: McpJsonRpcResponseDto;
  durationMs: number;
  source: 'api' | 'demo';
  toolLabel: string;
  invokedAt: string;
}

function readXrayMode(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.dataset.xray === 'true';
}

function useXrayMode(): boolean {
  const [xray, setXray] = useState<boolean>(() => readXrayMode());

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
      return;
    }
    const sync = () => setXray(readXrayMode());
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-xray'],
    });
    return () => observer.disconnect();
  }, []);

  return xray;
}

function buildClientConfigJson(
  client: ClientTabKey,
  mcpEndpoint: string,
  a2aCardUrl: string,
  plainToken: string,
): string {
  if (client === 'claudeDesktop') {
    return JSON.stringify(
      {
        mcpServers: {
          goalroute: {
            command: 'npx',
            args: [
              '-y',
              'mcp-remote',
              mcpEndpoint,
              '--header',
              `Authorization:Bearer ${plainToken}`,
            ],
          },
        },
      },
      null,
      2,
    );
  }
  if (client === 'cherryStudio') {
    return JSON.stringify(
      {
        mcpServers: {
          goalroute: {
            name: 'GoalRoute 个人副脑',
            type: 'streamableHttp',
            baseUrl: mcpEndpoint,
            headers: {
              Authorization: `Bearer ${plainToken}`,
            },
          },
        },
      },
      null,
      2,
    );
  }
  if (client === 'openClaw') {
    return JSON.stringify(
      {
        agent: 'goalroute',
        protocol: 'mcp-streamable-http',
        endpoint: mcpEndpoint,
        discoveryCard: a2aCardUrl,
        headers: {
          Authorization: `Bearer ${plainToken}`,
        },
      },
      null,
      2,
    );
  }
  return JSON.stringify(
    {
      mcpServers: {
        goalroute: {
          url: mcpEndpoint,
          headers: {
            Authorization: `Bearer ${plainToken}`,
          },
        },
      },
    },
    null,
    2,
  );
}

function inferToolMode(tool: McpToolSchemaDto): 'read' | 'proposal' {
  if (tool.mode === 'read' || tool.mode === 'proposal') return tool.mode;
  const known = TOOL_HUMAN_META[tool.name];
  if (known) return known.mode;
  if (/replan|proposal|create|break|update|write/i.test(tool.name)) {
    return 'proposal';
  }
  return 'read';
}

function buildToolArguments(
  toolName: string,
  goalId: string | null,
): Record<string, unknown> {
  if (toolName === 'simulate_replan') {
    return {
      ...(goalId ? { goalId } : {}),
      weeklyAvailableMinutes: 240,
      applyCognitiveCalibration: true,
    };
  }
  if (toolName === 'create_friction_break_proposal') {
    return {
      ...(goalId ? { goalId } : {}),
      reason: '任务偏大，拆出 5 分钟零阻力起步',
    };
  }
  return goalId ? { goalId } : {};
}

function buildDefaultArgsJsonForExternalTool(tool: ExternalMcpToolDto): string {
  const schema = tool.inputSchema;
  if (
    schema &&
    typeof schema === 'object' &&
    schema.properties &&
    typeof schema.properties === 'object'
  ) {
    const template: Record<string, unknown> = {};
    for (const [key, rawProp] of Object.entries(
      schema.properties as Record<string, { type?: string; default?: unknown }>,
    )) {
      if (rawProp && rawProp.default !== undefined) {
        template[key] = rawProp.default;
      } else if (rawProp?.type === 'number' || rawProp?.type === 'integer') {
        template[key] = 5;
      } else if (rawProp?.type === 'boolean') {
        template[key] = true;
      } else {
        template[key] = '';
      }
    }
    return JSON.stringify(template, null, 2);
  }
  return '{}';
}

async function copyTextToClipboard(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  if (typeof document !== 'undefined') {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    try {
      document.execCommand('copy');
    } finally {
      document.body.removeChild(textarea);
    }
  }
}

function extractHumanSummary(result: unknown): string | null {
  if (!result || typeof result !== 'object') return null;
  const rec = result as Record<string, unknown>;
  if (Array.isArray(rec.tools)) {
    return `已返回 ${rec.tools.length} 项开放能力定义，外部 AI 可直接发现并调用。`;
  }
  if (typeof rec.summary === 'string' && rec.summary.trim()) {
    return rec.summary.trim();
  }
  if (Array.isArray(rec.content) && rec.content.length > 0) {
    const first = rec.content[0] as Record<string, unknown> | undefined;
    if (first && typeof first.text === 'string' && first.text.trim()) {
      const text = first.text.trim();
      return text.length > 140 ? `${text.slice(0, 140)}…` : text;
    }
  }
  if (typeof rec.proposalId === 'string') {
    return `已生成待确认建议 ${rec.proposalId}，经你确认后才会更新当前计划。`;
  }
  return null;
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '尚未记录';
  const parsed = dayjs(iso);
  return parsed.isValid() ? parsed.format('MM/DD HH:mm') : iso;
}

function getStatusPillStyle(tone: 'emerald' | 'amber' | 'rose' | 'neutral') {
  switch (tone) {
    case 'emerald':
      return {
        backgroundColor: 'var(--gr-emerald-soft)',
        borderColor: 'var(--gr-emerald-border)',
        color: 'var(--gr-emerald)',
      };
    case 'amber':
      return {
        backgroundColor: 'var(--gr-amber-soft)',
        borderColor: 'var(--gr-amber-border)',
        color: 'var(--gr-amber)',
      };
    case 'rose':
      return {
        backgroundColor: 'var(--gr-rose-soft)',
        borderColor: 'var(--gr-rose-border)',
        color: 'var(--gr-rose)',
      };
    default:
      return {
        backgroundColor: 'var(--bg-elevated)',
        borderColor: 'var(--gr-border-strong)',
        color: 'var(--gr-text-secondary)',
      };
  }
}

export function McpConnectPanel({ goalId = null }: McpConnectPanelProps) {
  const prefersReducedMotion = useReducedMotion();
  const xrayMode = useXrayMode();

  const canonicalMcpEndpoint = getCanonicalMcpEndpoint();
  const canonicalOrigin = getCanonicalApiOrigin();
  const quickCaptureEndpoint = `${canonicalOrigin}/api/v1/integrations/mobile/quick-capture`;
  const a2aCardFullUrl = `${canonicalOrigin}/.well-known/agent.json`;

  // 协议与开放能力状态
  const [manifest, setManifest] = useState<McpManifestDto | null>(null);
  const [a2aCard, setA2aCard] = useState<A2aAgentCardDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  // 区块 1：PAT 个人访问令牌 + 4 大 AI 客户端
  const [tokens, setTokens] = useState<PersonalAccessTokenDto[]>([]);
  const [tokenName, setTokenName] = useState('');
  const [tokenScope, setTokenScope] = useState<PersonalAccessTokenScope>('all');
  const [issuingToken, setIssuingToken] = useState(false);
  const [revokingTokenId, setRevokingTokenId] = useState<string | null>(null);
  const [issuedToken, setIssuedToken] = useState<{
    tokenId: string;
    name: string;
    plainToken: string;
  } | null>(null);
  const [activeClient, setActiveClient] = useState<ClientTabKey>('cursor');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // 区块 2：自由外部 MCP 服务管理
  const [externalServers, setExternalServers] = useState<ExternalMcpServerDto[]>([]);
  const [serverName, setServerName] = useState('');
  const [serverUrl, setServerUrl] = useState('');
  const [serverAuthHeader, setServerAuthHeader] = useState('');
  const [serverAuthToken, setServerAuthToken] = useState('');
  const [serverFormError, setServerFormError] = useState<string | null>(null);
  const [addingServer, setAddingServer] = useState(false);
  const [busyServerIds, setBusyServerIds] = useState<Record<string, boolean>>({});
  const [discoverInfoByServer, setDiscoverInfoByServer] = useState<
    Record<string, DiscoverExternalMcpResultDto>
  >({});
  const [expandedToolByServer, setExpandedToolByServer] = useState<
    Record<string, string | null>
  >({});
  const [toolArgsByKey, setToolArgsByKey] = useState<Record<string, string>>({});
  const [toolCallErrorByKey, setToolCallErrorByKey] = useState<
    Record<string, string | null>
  >({});
  const [callingToolKey, setCallingToolKey] = useState<string | null>(null);
  const [toolResultByKey, setToolResultByKey] = useState<
    Record<string, CallExternalMcpResultDto>
  >({});

  // 区块 3：iPhone 快捷指令速记
  const [captureInput, setCaptureInput] = useState(DEFAULT_QUICK_CAPTURE_SAMPLE);
  const [capturing, setCapturing] = useState(false);
  const [captureResult, setCaptureResult] =
    useState<MobileQuickCaptureResultDto | null>(null);

  // 区块 4：本机 MCP 实时试调
  const [selectedTool, setSelectedTool] = useState<string>('get_today_focus');
  const [invoking, setInvoking] = useState(false);
  const [lastCall, setLastCall] = useState<RpcCallRecord | null>(null);

  const rpcSeqRef = useRef(0);
  const unmountedRef = useRef(false);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
    };
  }, []);

  const flashCopied = useCallback((key: string, message: string) => {
    setCopiedKey(key);
    toast.success(message);
    window.setTimeout(() => {
      if (!unmountedRef.current) {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }
    }, 2000);
  }, []);

  const handleCopy = useCallback(
    async (key: string, text: string, successMsg: string) => {
      try {
        await copyTextToClipboard(text);
        flashCopied(key, successMsg);
      } catch {
        toast.error('剪贴板写入失败，请手动选中复制');
      }
    },
    [flashCopied],
  );

  const loadAllConsoleData = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setErrorText(null);
    try {
      const [manifestRes, cardRes, tokensRes, serversRes] = await Promise.all([
        getMcpManifest(),
        getA2aAgentCard(),
        listPersonalAccessTokens(),
        listExternalMcpServers(),
      ]);
      if (unmountedRef.current) return;
      setManifest(manifestRes.data);
      setA2aCard(cardRes.data);
      setTokens(tokensRes.data.items ?? []);
      setExternalServers(serversRes.data.items ?? []);
      if (isManualRefresh) {
        toast.success('已刷新双向连接与令牌状态');
      }
    } catch {
      if (unmountedRef.current) return;
      setErrorText('开放连接控制台加载失败，请稍后重试。');
    } finally {
      if (!unmountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadAllConsoleData(false);
  }, [loadAllConsoleData]);

  const tools = useMemo(() => {
    const rawTools = manifest?.tools;
    if (Array.isArray(rawTools) && rawTools.length > 0) {
      return rawTools;
    }
    return [...DEFAULT_FALLBACK_TOOLS];
  }, [manifest]);

  useEffect(() => {
    if (
      selectedTool !== TOOLS_LIST_VALUE &&
      tools.length > 0 &&
      !tools.some((t) => t.name === selectedTool)
    ) {
      setSelectedTool(tools[0].name);
    }
  }, [selectedTool, tools]);

  const activeClientMeta = useMemo(
    () => CLIENT_TABS.find((t) => t.key === activeClient) ?? CLIENT_TABS[0],
    [activeClient],
  );

  const activeClientSnippet = useMemo(() => {
    if (!issuedToken?.plainToken) return null;
    return buildClientConfigJson(
      activeClient,
      canonicalMcpEndpoint,
      a2aCardFullUrl,
      issuedToken.plainToken,
    );
  }, [activeClient, a2aCardFullUrl, canonicalMcpEndpoint, issuedToken]);

  const quickCaptureBodyJson = useMemo(
    () =>
      JSON.stringify(
        {
          text: captureInput.trim() || DEFAULT_QUICK_CAPTURE_SAMPLE,
          source: 'ios_shortcut',
          ...(goalId ? { goalId } : {}),
        },
        null,
        2,
      ),
    [captureInput, goalId],
  );

  // 签发个人访问令牌（支持表单签发与配置区一键签发）
  const issuePersonalToken = useCallback(
    async (customName?: string, customScope?: PersonalAccessTokenScope) => {
      if (issuingToken) return;
      const resolvedName =
        (customName ?? tokenName).trim() || `${activeClientMeta.label} 专属连接令牌`;
      const resolvedScope = customScope ?? tokenScope;

      setIssuingToken(true);
      try {
        const res = await createPersonalAccessToken({
          name: resolvedName,
          scope: resolvedScope,
        });
        if (unmountedRef.current) return;
        const created = res.data;
        setTokens((prev) => [
          created,
          ...prev.filter((item) => item.tokenId !== created.tokenId),
        ]);
        setIssuedToken({
          tokenId: created.tokenId,
          name: created.name,
          plainToken: created.plainToken,
        });
        setTokenName('');
        emitDataMutated();
        toast.success(`已签发令牌「${created.name}」，并自动填入客户端配置`);
      } catch {
        toast.error('签发专属令牌失败，请稍后重试');
      } finally {
        if (!unmountedRef.current) {
          setIssuingToken(false);
        }
      }
    },
    [activeClientMeta.label, issuingToken, tokenName, tokenScope],
  );

  const handleIssueTokenSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void issuePersonalToken();
  };

  const handleRevokeToken = async (token: PersonalAccessTokenDto) => {
    if (revokingTokenId) return;
    setRevokingTokenId(token.tokenId);
    try {
      await revokePersonalAccessToken(token.tokenId);
      if (unmountedRef.current) return;
      setTokens((prev) => prev.filter((item) => item.tokenId !== token.tokenId));
      setIssuedToken((prev) => (prev?.tokenId === token.tokenId ? null : prev));
      emitDataMutated();
      toast.success(`已吊销令牌「${token.name}」`);
    } catch {
      toast.error('吊销令牌失败，请稍后重试');
    } finally {
      if (!unmountedRef.current) {
        setRevokingTokenId(null);
      }
    }
  };

  // 区块 2：添加 / 开关 / 删除 / 发现工具 / 试调外部 MCP 服务
  const handleAddExternalServer = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = serverName.trim();
    const trimmedUrl = serverUrl.trim();
    if (!trimmedName) {
      setServerFormError('请填写外部 MCP 服务名称。');
      return;
    }
    if (!/^https?:\/\/\S+/i.test(trimmedUrl)) {
      setServerFormError('服务地址必须以 http:// 或 https:// 开头。');
      return;
    }

    setServerFormError(null);
    setAddingServer(true);
    try {
      const res = await createExternalMcpServer({
        name: trimmedName,
        endpointUrl: trimmedUrl,
        authHeaderName: serverAuthHeader.trim() || null,
        authToken: serverAuthToken.trim() || null,
        enabled: true,
      });
      if (unmountedRef.current) return;
      setExternalServers((prev) => [
        res.data,
        ...prev.filter((s) => s.serverId !== res.data.serverId),
      ]);
      setServerName('');
      setServerUrl('');
      setServerAuthHeader('');
      setServerAuthToken('');
      emitDataMutated();
      toast.success(`已添加外部服务「${res.data.name}」`);
    } catch {
      setServerFormError('添加外部 MCP 服务失败，请检查地址后重试。');
    } finally {
      if (!unmountedRef.current) {
        setAddingServer(false);
      }
    }
  };

  const setServerBusy = (serverId: string, busy: boolean) => {
    setBusyServerIds((prev) => {
      if (busy) return { ...prev, [serverId]: true };
      const next = { ...prev };
      delete next[serverId];
      return next;
    });
  };

  const handleToggleExternalServer = async (server: ExternalMcpServerDto) => {
    if (busyServerIds[server.serverId]) return;
    setServerBusy(server.serverId, true);
    try {
      const res = await updateExternalMcpServer(server.serverId, {
        enabled: !server.enabled,
      });
      if (unmountedRef.current) return;
      setExternalServers((prev) =>
        prev.map((s) => (s.serverId === server.serverId ? res.data : s)),
      );
      emitDataMutated();
      toast.success(
        res.data.enabled
          ? `已启用外部服务「${res.data.name}」`
          : `已停用外部服务「${res.data.name}」`,
      );
    } catch {
      toast.error('更新外部服务状态失败');
    } finally {
      if (!unmountedRef.current) {
        setServerBusy(server.serverId, false);
      }
    }
  };

  const handleDeleteExternalServer = async (server: ExternalMcpServerDto) => {
    if (busyServerIds[server.serverId]) return;
    setServerBusy(server.serverId, true);
    try {
      await deleteExternalMcpServer(server.serverId);
      if (unmountedRef.current) return;
      setExternalServers((prev) =>
        prev.filter((s) => s.serverId !== server.serverId),
      );
      emitDataMutated();
      toast.success(`已删除外部服务「${server.name}」`);
    } catch {
      toast.error('删除外部服务失败');
    } finally {
      if (!unmountedRef.current) {
        setServerBusy(server.serverId, false);
      }
    }
  };

  const handleDiscoverTools = async (server: ExternalMcpServerDto) => {
    if (busyServerIds[server.serverId]) return;
    setServerBusy(server.serverId, true);
    try {
      const res = await discoverExternalMcpTools(server.serverId);
      if (unmountedRef.current) return;
      const discovered = res.data;
      setDiscoverInfoByServer((prev) => ({
        ...prev,
        [server.serverId]: discovered,
      }));
      setExternalServers((prev) =>
        prev.map((s) =>
          s.serverId === server.serverId
            ? {
                ...s,
                lastStatus: discovered.status,
                lastCheckedAt: new Date().toISOString(),
                cachedTools: discovered.tools,
              }
            : s,
        ),
      );
      emitDataMutated();
      toast.success(
        `发现 ${discovered.tools.length} 个工具（延迟 ${discovered.latencyMs} ms）`,
      );
    } catch {
      toast.error(`发现「${server.name}」工具列表失败`);
    } finally {
      if (!unmountedRef.current) {
        setServerBusy(server.serverId, false);
      }
    }
  };

  const handleSelectExternalTool = (
    serverId: string,
    tool: ExternalMcpToolDto,
  ) => {
    const key = `${serverId}:${tool.name}`;
    setExpandedToolByServer((prev) => ({
      ...prev,
      [serverId]: prev[serverId] === tool.name ? null : tool.name,
    }));
    setToolArgsByKey((prev) => {
      if (prev[key] !== undefined) return prev;
      return { ...prev, [key]: buildDefaultArgsJsonForExternalTool(tool) };
    });
    setToolCallErrorByKey((prev) => ({ ...prev, [key]: null }));
  };

  const handleCallExternalTool = async (
    server: ExternalMcpServerDto,
    tool: ExternalMcpToolDto,
  ) => {
    const key = `${server.serverId}:${tool.name}`;
    if (callingToolKey === key) return;

    const rawJson = (toolArgsByKey[key] ?? '{}').trim() || '{}';
    let parsedArgs: Record<string, unknown>;
    try {
      const parsed = JSON.parse(rawJson);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setToolCallErrorByKey((prev) => ({
          ...prev,
          [key]: '参数必须是合法的 JSON 对象（例如 {}）。',
        }));
        return;
      }
      parsedArgs = parsed as Record<string, unknown>;
    } catch {
      setToolCallErrorByKey((prev) => ({
        ...prev,
        [key]: 'JSON 语法有误，请检查引号与括号后重试。',
      }));
      return;
    }

    setToolCallErrorByKey((prev) => ({ ...prev, [key]: null }));
    setCallingToolKey(key);
    try {
      const res = await callExternalMcpTool(
        server.serverId,
        tool.name,
        parsedArgs,
      );
      if (unmountedRef.current) return;
      setToolResultByKey((prev) => ({ ...prev, [key]: res.data }));
      if (res.data.ok) {
        toast.success(`工具「${tool.name}」试调完成（${res.data.latencyMs} ms）`);
      } else {
        toast.error(res.data.error || `工具「${tool.name}」返回异常`);
      }
    } catch {
      toast.error(`调用「${tool.name}」失败，请稍后重试`);
    } finally {
      if (!unmountedRef.current) {
        setCallingToolKey(null);
      }
    }
  };

  // 区块 3：在线模拟手机速记
  const handleRunMobileQuickCapture = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = captureInput.trim();
    if (!trimmed || capturing) return;
    setCapturing(true);
    try {
      const res = await sendMobileQuickCapture(
        {
          text: trimmed,
          source: 'ios_shortcut',
          goalId,
        },
        issuedToken?.plainToken ?? null,
      );
      if (unmountedRef.current) return;
      setCaptureResult(res.data);
      emitDataMutated();
      toast.success('已写入待确认收件箱，并自动解析任务建议');
    } catch {
      toast.error('模拟手机速记失败，请稍后重试');
    } finally {
      if (!unmountedRef.current) {
        setCapturing(false);
      }
    }
  };

  // 区块 4：本机 MCP 实时试调
  const handleSimulateMcpCall = useCallback(async () => {
    if (invoking) return;
    setInvoking(true);
    rpcSeqRef.current += 1;
    const reqId = `mcp_live_${rpcSeqRef.current}`;
    const isList = selectedTool === TOOLS_LIST_VALUE;
    const method: 'tools/list' | 'tools/call' = isList
      ? 'tools/list'
      : 'tools/call';
    const params = isList
      ? undefined
      : {
          name: selectedTool,
          arguments: buildToolArguments(selectedTool, goalId),
        };
    const toolLabel = isList
      ? '列出全部开放能力'
      : (TOOL_HUMAN_META[selectedTool]?.title ?? selectedTool);

    const startedAt =
      typeof performance !== 'undefined' ? performance.now() : Date.now();

    try {
      const res = await invokeMcpRpc(method, params);
      if (unmountedRef.current) return;
      const endedAt =
        typeof performance !== 'undefined' ? performance.now() : Date.now();
      const durationMs = Math.max(1, Math.round(endedAt - startedAt));
      setLastCall({
        requestFrame: {
          jsonrpc: '2.0',
          id: reqId,
          method,
          ...(params ? { params } : {}),
        },
        responseFrame: res.data,
        durationMs,
        source: res.source,
        toolLabel,
        invokedAt: new Date().toISOString(),
      });
      if (res.data.error) {
        toast.error(`调用返回错误：${res.data.error.message}`);
      } else {
        toast.success(`已完成「${toolLabel}」试调（${durationMs} ms）`);
      }
    } catch {
      toast.error('试调本机 MCP 能力失败，请稍后重试');
    } finally {
      if (!unmountedRef.current) {
        setInvoking(false);
      }
    }
  }, [goalId, invoking, selectedTool]);

  const handleCopyXrayFrames = useCallback(async () => {
    const payload = JSON.stringify(
      {
        mcpEndpoint: canonicalMcpEndpoint,
        rpc: lastCall
          ? { request: lastCall.requestFrame, response: lastCall.responseFrame }
          : null,
        a2aAgentCard: a2aCard,
      },
      null,
      2,
    );
    await handleCopy(
      'xray-frames',
      payload,
      '已复制 JSON-RPC 2.0 与 A2A 原始载荷',
    );
  }, [a2aCard, canonicalMcpEndpoint, handleCopy, lastCall]);

  const resultHumanSummary = useMemo(
    () => (lastCall ? extractHumanSummary(lastCall.responseFrame.result) : null),
    [lastCall],
  );

  return (
    <section
      aria-label="双向开放 MCP、个人令牌与手机速记控制台"
      className="flex flex-col space-y-8 text-[var(--gr-text)]"
    >
      {/* 顶部总览与真实本机端点 */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <Plug
                className="h-4 w-4 shrink-0 text-[var(--gr-accent-text)]"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <h3 className="text-[18px] font-semibold tracking-[-0.02em] text-[var(--gr-text)]">
                双向开放 MCP、个人令牌与手机速记控制台
              </h3>
            </div>
            <p className="text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)]">
              签发个人访问令牌接入 Cursor、Claude Desktop、Cherry Studio 与 OpenClaw，自由挂载外部 MCP 工具服务，并把 iPhone 快捷指令捕获的灵感送入待确认收件箱。
            </p>
          </div>

          <button
            type="button"
            aria-label="刷新双向连接控制台"
            disabled={loading || refreshing}
            onClick={() => void loadAllConsoleData(true)}
            className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] px-3 text-[13px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw
              className={`h-4 w-4 ${(loading || refreshing) && !prefersReducedMotion ? 'animate-spin' : ''}`}
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <span>刷新</span>
          </button>
        </div>

        {/* 永远含端口的真实对外 MCP 端点 */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-4 py-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <span className="text-[13px] font-medium text-[var(--gr-text-secondary)]">
              本机 MCP 接入端点
            </span>
            <code
              data-testid="canonical-mcp-endpoint"
              className="gr-v2-mono break-all rounded-[6px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[13px] font-medium text-[var(--gr-text)]"
            >
              {canonicalMcpEndpoint}
            </code>
          </div>
          <button
            type="button"
            onClick={() =>
              void handleCopy(
                'canonical-endpoint',
                canonicalMcpEndpoint,
                '已复制本机 MCP 接入端点',
              )
            }
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[13px] font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--gr-surface-hover)] active:scale-[0.98]"
          >
            {copiedKey === 'canonical-endpoint' ? (
              <>
                <Check className="h-3.5 w-3.5 text-[var(--gr-emerald)]" strokeWidth={1.75} aria-hidden="true" />
                <span>已复制端点</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                <span>复制端点</span>
              </>
            )}
          </button>
        </div>

        {errorText ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border px-4 py-3 text-[14px]"
            style={{
              backgroundColor: 'var(--gr-danger-soft)',
              borderColor: 'var(--gr-danger-border)',
              color: 'var(--gr-danger)',
            }}
          >
            <span>{errorText}</span>
            <button
              type="button"
              onClick={() => void loadAllConsoleData(false)}
              className="cursor-pointer rounded-[8px] border border-[var(--gr-danger-border)] bg-[var(--bg-surface)] px-3 py-1 text-[13px] font-medium text-[var(--gr-text)]"
            >
              重新加载
            </button>
          </div>
        ) : null}
      </div>

      {/* =================================================================== */}
      {/* 区块 1：个人访问令牌（gr_pat_...）签发与吊销台 + 4 大 AI 客户端配置 */}
      {/* =================================================================== */}
      <div className="space-y-5 border-t border-[var(--gr-border)] pt-8">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <KeyRound
              className="h-4 w-4 text-[var(--gr-accent-text)]"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <h4 className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--gr-text)]">
              个人访问令牌与 4 大 AI 客户端配置
            </h4>
          </div>
          <p className="text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)]">
            按场景签发独立令牌，随时可一键吊销。签发后系统会自动把真实令牌填入下方 4 大 AI 客户端配置，复制粘贴即可直连。
          </p>
        </div>

        {/* 签发令牌表单 */}
        <form
          onSubmit={handleIssueTokenSubmit}
          aria-label="签发个人访问令牌表单"
          className="space-y-4 rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-5"
        >
          <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
            <label className="flex flex-col gap-1.5 text-[13px] font-medium text-[var(--gr-text-secondary)]">
              <span>令牌名称</span>
              <input
                type="text"
                value={tokenName}
                onChange={(e) => setTokenName(e.target.value)}
                aria-label="令牌名称"
                placeholder="例如：Cursor 个人主力 / iPhone 快捷指令"
                className="h-10 w-full rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3.5 text-[14.5px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] focus:border-[var(--gr-accent-border)] focus:outline-none focus:ring-2 focus:ring-[var(--gr-accent-soft)]"
              />
            </label>

            <button
              type="submit"
              disabled={issuingToken}
              className="inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-[8px] bg-[var(--gr-cta-bg)] px-4 text-[13.5px] font-semibold text-[var(--gr-cta-fg)] transition-colors hover:bg-[var(--gr-cta-bg-hover)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {issuingToken ? (
                <Loader2
                  className={`h-4 w-4 ${!prefersReducedMotion ? 'animate-spin' : ''}`}
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              ) : (
                <KeyRound className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              )}
              <span>{issuingToken ? '签发中...' : '签发专属令牌'}</span>
            </button>
          </div>

          {/* 权限药丸选择组（绝不使用原生 select） */}
          <div className="space-y-2">
            <span className="block text-[13px] font-medium text-[var(--gr-text-secondary)]">
              授权范围
            </span>
            <div
              role="radiogroup"
              aria-label="选择令牌权限范围"
              className="flex flex-wrap items-center gap-2"
            >
              {TOKEN_SCOPES.map((item) => {
                const selected = tokenScope === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setTokenScope(item.value)}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-[9999px] border px-3.5 py-1.5 text-[13px] font-medium transition-colors active:scale-[0.98]"
                    style={{
                      backgroundColor: selected
                        ? 'var(--gr-accent-soft)'
                        : 'var(--bg-elevated)',
                      borderColor: selected
                        ? 'var(--gr-accent-border)'
                        : 'var(--gr-border)',
                      color: selected
                        ? 'var(--gr-accent-text)'
                        : 'var(--gr-text-secondary)',
                    }}
                  >
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
            <p className="text-[13px] text-[var(--gr-text-muted)]">
              {TOKEN_SCOPES.find((s) => s.value === tokenScope)?.desc}
            </p>
          </div>
        </form>

        {/* 一次性明文展示条 */}
        <AnimatePresence initial={false}>
          {issuedToken ? (
            <motion.div
              key={issuedToken.tokenId}
              data-testid="pat-plain-token-banner"
              initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }
              }
              className="space-y-2.5 rounded-[12px] border p-4"
              style={{
                backgroundColor: 'var(--gr-emerald-soft)',
                borderColor: 'var(--gr-emerald-border)',
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--gr-text)]">
                  <ShieldCheck
                    className="h-4 w-4 text-[var(--gr-emerald)]"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>令牌「{issuedToken.name}」已签发（明文仅本次展示）</span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void handleCopy(
                      'pat-plain',
                      issuedToken.plainToken,
                      '已复制个人访问令牌明文',
                    )
                  }
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--gr-cta-bg)] px-3 py-1.5 text-[13px] font-semibold text-[var(--gr-cta-fg)] transition-colors hover:bg-[var(--gr-cta-bg-hover)] active:scale-[0.98]"
                >
                  {copiedKey === 'pat-plain' ? (
                    <>
                      <Check className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      <span>已复制明文</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                      <span>复制明文令牌</span>
                    </>
                  )}
                </button>
              </div>
              <code className="gr-v2-mono block break-all rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[13.5px] font-medium text-[var(--gr-text)]">
                {issuedToken.plainToken}
              </code>
              <p className="text-[13px] text-[var(--gr-text-secondary)]">
                已自动填入下方 4 大 AI 客户端配置与 iPhone 快捷指令请求头，直接复制即可使用。
              </p>
            </motion.div>
          ) : null}
        </AnimatePresence>

        {/* 已签发令牌列表 */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[13.5px] font-semibold text-[var(--gr-text)]">
              已签发令牌清单（{tokens.length}）
            </span>
          </div>

          {tokens.length === 0 ? (
            <div className="rounded-[12px] border border-dashed border-[var(--gr-border-strong)] px-4 py-6 text-center text-[14px] text-[var(--gr-text-secondary)]">
              还没有已签发的个人访问令牌，填写名称后即可生成。
            </div>
          ) : (
            <ul
              aria-label="已签发个人访问令牌列表"
              className="divide-y divide-[var(--gr-border)] rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)]"
            >
              {tokens.map((token) => {
                const revoking = revokingTokenId === token.tokenId;
                return (
                  <li
                    key={token.tokenId}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[14.5px] font-semibold text-[var(--gr-text)]">
                          {token.name}
                        </span>
                        <span className="rounded-[9999px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[13px] font-medium text-[var(--gr-text-secondary)]">
                          {SCOPE_LABELS[token.scope] ?? '全部能力'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-[13px] text-[var(--gr-text-muted)]">
                        <code className="gr-v2-mono text-[13px] text-[var(--gr-text-secondary)]">
                          {token.tokenPrefix}••••
                        </code>
                        <span className="gr-nums">
                          创建于 {formatDateTime(token.createdAt)}
                        </span>
                        {token.lastUsedAt ? (
                          <span className="gr-nums">
                            最近使用 {formatDateTime(token.lastUsedAt)}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={revoking}
                      aria-label={`吊销令牌：${token.name}`}
                      onClick={() => void handleRevokeToken(token)}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-transparent px-3 py-1.5 text-[13px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:border-[var(--gr-rose-border)] hover:bg-[var(--gr-rose-soft)] hover:text-[var(--gr-rose)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                      <span>{revoking ? '吊销中...' : '吊销'}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* 4 大 AI 客户端一键复制配置 */}
        <div className="space-y-3 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <h5 className="text-[15px] font-semibold text-[var(--gr-text)]">
                4 大 AI 客户端一键复制配置
              </h5>
              <p className="text-[13.5px] text-[var(--gr-text-secondary)]">
                选择你使用的客户端，系统将自动填入真实令牌与当前端口地址。
              </p>
            </div>

            <div
              role="tablist"
              aria-label="选择要接入的 AI 客户端"
              className="inline-flex flex-wrap items-center gap-1 rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-1"
            >
              {CLIENT_TABS.map((client) => {
                const active = activeClient === client.key;
                return (
                  <button
                    key={client.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveClient(client.key)}
                    className="cursor-pointer rounded-[8px] border px-3 py-1.5 text-[13px] font-medium transition-all active:scale-[0.98]"
                    style={{
                      backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                      borderColor: active ? 'var(--gr-border-strong)' : 'transparent',
                      color: active ? 'var(--gr-text)' : 'var(--gr-text-secondary)',
                      boxShadow: active ? 'var(--gr-shadow-card)' : 'none',
                    }}
                  >
                    {client.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="overflow-hidden rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gr-border)] bg-[var(--bg-elevated)] px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-2 text-[13px] text-[var(--gr-text-secondary)]">
                <Code2 className="h-4 w-4 text-[var(--gr-text-muted)]" strokeWidth={1.5} aria-hidden="true" />
                <span className="gr-v2-mono">{activeClientMeta.fileHint}</span>
                {issuedToken ? (
                  <span
                    className="rounded-[9999px] border px-2.5 py-0.5 text-[13px] font-medium"
                    style={getStatusPillStyle('emerald')}
                  >
                    已自动填入真实令牌
                  </span>
                ) : null}
              </div>

              {activeClientSnippet ? (
                <button
                  type="button"
                  onClick={() =>
                    void handleCopy(
                      `client-${activeClient}`,
                      activeClientSnippet,
                      `已复制 ${activeClientMeta.label} 配置，直接粘贴即可连接`,
                    )
                  }
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--gr-cta-bg)] px-3.5 py-1.5 text-[13px] font-semibold text-[var(--gr-cta-fg)] transition-colors hover:bg-[var(--gr-cta-bg-hover)] active:scale-[0.98]"
                >
                  {copiedKey === `client-${activeClient}` ? (
                    <>
                      <Check className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      <span>已复制配置</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                      <span>一键复制配置</span>
                    </>
                  )}
                </button>
              ) : null}
            </div>

            {activeClientSnippet ? (
              <pre
                data-testid="mcp-client-config-code"
                className="gr-v2-mono gr-v2-scroll max-h-[260px] overflow-x-auto p-4 text-[13px] leading-[1.65] text-[var(--gr-text)]"
              >
                <code>{activeClientSnippet}</code>
              </pre>
            ) : (
              <div className="flex flex-col items-start justify-between gap-4 p-5 sm:flex-row sm:items-center">
                <div className="space-y-1.5">
                  <p className="text-[14.5px] font-medium leading-[1.65] text-[var(--gr-text)]">
                    签发一枚专属令牌，自动生成可直接粘贴的 {activeClientMeta.label} 配置
                  </p>
                  <p className="text-[13.5px] leading-[1.6] text-[var(--gr-text-secondary)]">
                    已锁定目标地址 <code className="gr-v2-mono text-[13px] text-[var(--gr-text)]">{canonicalMcpEndpoint}</code>，签发后立即写入真实密钥，无需手动替换。
                  </p>
                </div>
                <button
                  type="button"
                  disabled={issuingToken}
                  onClick={() =>
                    void issuePersonalToken(
                      `${activeClientMeta.label} 专属连接令牌`,
                      'all',
                    )
                  }
                  className="inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-[8px] bg-[var(--gr-cta-bg)] px-4 py-2 text-[13.5px] font-semibold text-[var(--gr-cta-fg)] transition-colors hover:bg-[var(--gr-cta-bg-hover)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {issuingToken ? (
                    <Loader2
                      className={`h-4 w-4 ${!prefersReducedMotion ? 'animate-spin' : ''}`}
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                  ) : (
                    <KeyRound className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                  )}
                  <span>一键签发令牌并自动填入配置</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* =================================================================== */}
      {/* 区块 2：自由外部 MCP 服务管理台（连接外部工具）                     */}
      {/* =================================================================== */}
      <div className="space-y-5 border-t border-[var(--gr-border)] pt-8">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Globe
              className="h-4 w-4 text-[var(--gr-ai)]"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <h4 className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--gr-text)]">
              自由外部 MCP 服务管理
            </h4>
          </div>
          <p className="text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)]">
            填写任意外部 MCP 服务地址即可纳入管理，一键拉取该服务暴露的工具清单，并可在当前页面输入参数在线试调。
          </p>
        </div>

        {/* 添加外部 MCP 服务表单 */}
        <form
          onSubmit={handleAddExternalServer}
          aria-label="添加外部 MCP 服务表单"
          className="space-y-4 rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-5"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-[13px] font-medium text-[var(--gr-text-secondary)]">
              <span>服务名称</span>
              <input
                type="text"
                value={serverName}
                onChange={(e) => setServerName(e.target.value)}
                aria-label="外部 MCP 服务名称"
                placeholder="例如：魔搭检索服务 / 本地笔记库"
                className="h-10 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3.5 text-[14.5px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] focus:border-[var(--gr-ai-border)] focus:outline-none focus:ring-2 focus:ring-[var(--gr-ai-soft)]"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-[13px] font-medium text-[var(--gr-text-secondary)]">
              <span>服务地址（http:// 或 https://）</span>
              <input
                type="url"
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
                aria-label="外部 MCP 服务地址"
                placeholder="https://mcp.example.com/mcp"
                className="gr-v2-mono h-10 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3.5 text-[13.5px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] focus:border-[var(--gr-ai-border)] focus:outline-none focus:ring-2 focus:ring-[var(--gr-ai-soft)]"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-[13px] font-medium text-[var(--gr-text-secondary)]">
              <span>认证请求头（选填）</span>
              <input
                type="text"
                value={serverAuthHeader}
                onChange={(e) => setServerAuthHeader(e.target.value)}
                aria-label="可选认证请求头名称"
                placeholder="例如：Authorization 或 X-API-Key"
                className="gr-v2-mono h-10 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3.5 text-[13.5px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] focus:border-[var(--gr-ai-border)] focus:outline-none focus:ring-2 focus:ring-[var(--gr-ai-soft)]"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-[13px] font-medium text-[var(--gr-text-secondary)]">
              <span>访问密钥（选填）</span>
              <input
                type="password"
                value={serverAuthToken}
                onChange={(e) => setServerAuthToken(e.target.value)}
                aria-label="可选访问令牌"
                placeholder="选填，服务端将加密保存"
                className="h-10 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3.5 text-[14.5px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] focus:border-[var(--gr-ai-border)] focus:outline-none focus:ring-2 focus:ring-[var(--gr-ai-soft)]"
              />
            </label>
          </div>

          {serverFormError ? (
            <p role="alert" className="text-[13.5px]" style={{ color: 'var(--gr-danger)' }}>
              {serverFormError}
            </p>
          ) : null}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={addingServer}
              className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-[8px] bg-[var(--gr-cta-bg)] px-4 text-[13.5px] font-semibold text-[var(--gr-cta-fg)] transition-colors hover:bg-[var(--gr-cta-bg-hover)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {addingServer ? (
                <Loader2
                  className={`h-4 w-4 ${!prefersReducedMotion ? 'animate-spin' : ''}`}
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              ) : (
                <Plus className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              )}
              <span>{addingServer ? '添加中...' : '添加服务'}</span>
            </button>
          </div>
        </form>

        {/* 已添加外部 MCP 服务卡片清单 */}
        {externalServers.length === 0 ? (
          <div className="rounded-[12px] border border-dashed border-[var(--gr-border-strong)] px-4 py-7 text-center text-[14px] text-[var(--gr-text-secondary)]">
            还没有添加外部 MCP 服务，填写上方地址即可连接第三方工具。
          </div>
        ) : (
          <div
            aria-label="已添加的外部 MCP 服务列表"
            className="space-y-4"
          >
            {externalServers.map((server) => {
              const busy = Boolean(busyServerIds[server.serverId]);
              const statusMeta =
                EXTERNAL_STATUS_META[server.lastStatus] ?? EXTERNAL_STATUS_META.UNKNOWN;
              const discovery = discoverInfoByServer[server.serverId];
              const expandedToolName = expandedToolByServer[server.serverId] ?? null;
              const cachedTools = server.cachedTools ?? [];

              return (
                <article
                  key={server.serverId}
                  className="space-y-4 rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h5 className="text-[15.5px] font-semibold text-[var(--gr-text)]">
                          {server.name}
                        </h5>
                        <span
                          className="rounded-[9999px] border px-2.5 py-0.5 text-[13px] font-medium"
                          style={getStatusPillStyle(statusMeta.tone)}
                        >
                          {statusMeta.label}
                        </span>
                        {!server.enabled ? (
                          <span className="rounded-[9999px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[13px] font-medium text-[var(--gr-text-muted)]">
                            已停用
                          </span>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-[var(--gr-text-secondary)]">
                        <code className="gr-v2-mono break-all text-[13px] text-[var(--gr-text-secondary)]">
                          {server.endpointUrl}
                        </code>
                        {server.authHeaderName ? (
                          <span className="text-[var(--gr-text-muted)]">
                            · 认证头 {server.authHeaderName}
                          </span>
                        ) : null}
                        {discovery ? (
                          <span className="gr-nums text-[var(--gr-text-muted)]">
                            · 延迟 {discovery.latencyMs} ms
                          </span>
                        ) : server.lastCheckedAt ? (
                          <span className="gr-nums text-[var(--gr-text-muted)]">
                            · 上次检测 {formatDateTime(server.lastCheckedAt)}
                          </span>
                        ) : null}
                      </div>
                      {discovery?.note ? (
                        <p className="text-[13.5px] text-[var(--gr-text-secondary)]">
                          {discovery.note}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {/* 启用/停用开关 */}
                      <button
                        type="button"
                        role="switch"
                        aria-checked={server.enabled}
                        aria-label={`启用或停用 ${server.name}`}
                        disabled={busy}
                        onClick={() => void handleToggleExternalServer(server)}
                        className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-[9999px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3 text-[13px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:text-[var(--gr-text)] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{
                            backgroundColor: server.enabled
                              ? 'var(--gr-emerald)'
                              : 'var(--gr-text-muted)',
                          }}
                          aria-hidden="true"
                        />
                        <span>{server.enabled ? '已启用' : '已停用'}</span>
                      </button>

                      {/* 发现工具 */}
                      <button
                        type="button"
                        disabled={busy || !server.enabled}
                        onClick={() => void handleDiscoverTools(server)}
                        className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3 text-[13px] font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--gr-surface-hover)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {busy ? (
                          <Loader2
                            className={`h-3.5 w-3.5 ${!prefersReducedMotion ? 'animate-spin' : ''}`}
                            strokeWidth={1.5}
                            aria-hidden="true"
                          />
                        ) : (
                          <Search className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                        )}
                        <span>发现工具</span>
                      </button>

                      {/* 删除服务 */}
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={`删除服务：${server.name}`}
                        onClick={() => void handleDeleteExternalServer(server)}
                        className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-[8px] border border-[var(--gr-border)] bg-transparent px-2.5 text-[13px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:border-[var(--gr-rose-border)] hover:bg-[var(--gr-rose-soft)] hover:text-[var(--gr-rose)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                        <span>删除</span>
                      </button>
                    </div>
                  </div>

                  {/* 已发现工具列表与展开试调 */}
                  {cachedTools.length > 0 ? (
                    <div className="space-y-2.5 border-t border-[var(--gr-border)] pt-4">
                      <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--gr-text-secondary)]">
                        <Wrench className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                        <span>已发现 {cachedTools.length} 个工具（点击展开参数试调）</span>
                      </div>

                      <div className="space-y-2">
                        {cachedTools.map((tool) => {
                          const key = `${server.serverId}:${tool.name}`;
                          const isExpanded = expandedToolName === tool.name;
                          const isCalling = callingToolKey === key;
                          const callError = toolCallErrorByKey[key];
                          const callRes = toolResultByKey[key];

                          return (
                            <div
                              key={tool.name}
                              className="overflow-hidden rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-elevated)]"
                            >
                              <button
                                type="button"
                                aria-expanded={isExpanded}
                                onClick={() =>
                                  handleSelectExternalTool(server.serverId, tool)
                                }
                                className="flex w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--gr-surface-hover)]"
                              >
                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <code className="gr-v2-mono text-[13.5px] font-semibold text-[var(--gr-text)]">
                                      {tool.name}
                                    </code>
                                  </div>
                                  {tool.description ? (
                                    <p className="text-[13.5px] leading-[1.55] text-[var(--gr-text-secondary)]">
                                      {tool.description}
                                    </p>
                                  ) : null}
                                </div>
                                {isExpanded ? (
                                  <ChevronDown
                                    className="h-4 w-4 shrink-0 text-[var(--gr-text-muted)]"
                                    strokeWidth={1.5}
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <ChevronRight
                                    className="h-4 w-4 shrink-0 text-[var(--gr-text-muted)]"
                                    strokeWidth={1.5}
                                    aria-hidden="true"
                                  />
                                )}
                              </button>

                              {isExpanded ? (
                                <div className="space-y-3 border-t border-[var(--gr-border)] bg-[var(--bg-surface)] p-4">
                                  <label className="flex flex-col gap-1.5 text-[13px] font-medium text-[var(--gr-text-secondary)]">
                                    <span>调用参数（JSON 对象）</span>
                                    <textarea
                                      rows={3}
                                      value={toolArgsByKey[key] ?? '{}'}
                                      onChange={(e) =>
                                        setToolArgsByKey((prev) => ({
                                          ...prev,
                                          [key]: e.target.value,
                                        }))
                                      }
                                      aria-label={`工具 ${tool.name} 的 JSON 参数`}
                                      className="gr-v2-mono w-full resize-y rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] p-3 text-[13px] leading-[1.6] text-[var(--gr-text)] focus:border-[var(--gr-ai-border)] focus:outline-none focus:ring-2 focus:ring-[var(--gr-ai-soft)]"
                                    />
                                  </label>

                                  {callError ? (
                                    <p
                                      role="alert"
                                      className="text-[13px]"
                                      style={{ color: 'var(--gr-danger)' }}
                                    >
                                      {callError}
                                    </p>
                                  ) : null}

                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[13px] text-[var(--gr-text-muted)]">
                                      通过 GoalRoute 安全代理发起调用
                                    </span>
                                    <button
                                      type="button"
                                      disabled={isCalling}
                                      onClick={() =>
                                        void handleCallExternalTool(server, tool)
                                      }
                                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--gr-cta-bg)] px-3.5 py-1.5 text-[13px] font-semibold text-[var(--gr-cta-fg)] transition-colors hover:bg-[var(--gr-cta-bg-hover)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
                                    >
                                      {isCalling ? (
                                        <Loader2
                                          className={`h-3.5 w-3.5 ${!prefersReducedMotion ? 'animate-spin' : ''}`}
                                          strokeWidth={1.5}
                                          aria-hidden="true"
                                        />
                                      ) : (
                                        <Play className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                                      )}
                                      <span>{isCalling ? '试调中...' : '在线试调'}</span>
                                    </button>
                                  </div>

                                  {callRes ? (
                                    <div className="overflow-hidden rounded-[8px] border border-[var(--gr-border)] bg-[var(--bg-elevated)]">
                                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gr-border)] px-3 py-2 text-[13px]">
                                        <span
                                          className="font-medium"
                                          style={{
                                            color: callRes.ok
                                              ? 'var(--gr-emerald)'
                                              : 'var(--gr-rose)',
                                          }}
                                        >
                                          {callRes.ok ? '试调返回成功' : '试调返回异常'}
                                        </span>
                                        <span className="gr-v2-mono gr-nums text-[var(--gr-text-muted)]">
                                          耗时 {callRes.latencyMs} ms
                                        </span>
                                      </div>
                                      <pre className="gr-v2-mono gr-v2-scroll max-h-[220px] overflow-auto p-3 text-[13px] leading-[1.6] text-[var(--gr-text)]">
                                        <code>
                                          {JSON.stringify(
                                            callRes.ok
                                              ? callRes.result
                                              : { error: callRes.error, result: callRes.result },
                                            null,
                                            2,
                                          )}
                                        </code>
                                      </pre>
                                    </div>
                                  ) : null}
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* =================================================================== */}
      {/* 区块 3：iPhone 快捷指令速记卡                                       */}
      {/* =================================================================== */}
      <div className="space-y-5 border-t border-[var(--gr-border)] pt-8">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Smartphone
              className="h-4 w-4 text-[var(--gr-accent-text)]"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <h4 className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--gr-text)]">
              iPhone 快捷指令手机速记
            </h4>
          </div>
          <p className="text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)]">
            在手机桌面一键语音或文字记下临时任务，系统会自动解析时长并放进待确认收件箱，等你核对后再入账。
          </p>
        </div>

        <div className="space-y-4 rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-5">
          {/* 接口地址与认证请求头 */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-3.5 py-2.5">
              <div className="min-w-0 flex-1 space-y-0.5">
                <span className="block text-[13px] font-medium text-[var(--gr-text-muted)]">
                  POST 速记接口地址
                </span>
                <code
                  data-testid="mobile-quick-capture-url"
                  className="gr-v2-mono block break-all text-[13px] text-[var(--gr-text)]"
                >
                  {quickCaptureEndpoint}
                </code>
              </div>
              <button
                type="button"
                onClick={() =>
                  void handleCopy(
                    'quick-capture-url',
                    quickCaptureEndpoint,
                    '已复制手机速记接口地址',
                  )
                }
                className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[13px] font-medium text-[var(--gr-text)] hover:bg-[var(--gr-surface-hover)]"
              >
                {copiedKey === 'quick-capture-url' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[var(--gr-emerald)]" strokeWidth={1.75} aria-hidden="true" />
                    <span>已复制</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                    <span>复制地址</span>
                  </>
                )}
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-3.5 py-2.5">
              <div className="min-w-0 flex-1 space-y-0.5">
                <span className="block text-[13px] font-medium text-[var(--gr-text-muted)]">
                  请求头 Authorization
                </span>
                {issuedToken ? (
                  <code className="gr-v2-mono block break-all text-[13px] text-[var(--gr-text)]">
                    Bearer {issuedToken.plainToken}
                  </code>
                ) : (
                  <span className="text-[13.5px] text-[var(--gr-text-secondary)]">
                    先签发一枚个人访问令牌，即可自动填入真实 Bearer 请求头
                  </span>
                )}
              </div>

              {issuedToken ? (
                <button
                  type="button"
                  onClick={() =>
                    void handleCopy(
                      'quick-capture-auth',
                      `Bearer ${issuedToken.plainToken}`,
                      '已复制手机速记认证请求头',
                    )
                  }
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[13px] font-medium text-[var(--gr-text)] hover:bg-[var(--gr-surface-hover)]"
                >
                  {copiedKey === 'quick-capture-auth' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[var(--gr-emerald)]" strokeWidth={1.75} aria-hidden="true" />
                      <span>已复制</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                      <span>复制请求头</span>
                    </>
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={issuingToken}
                  onClick={() =>
                    void issuePersonalToken('我的 iPhone 快捷指令', 'mobile_shortcut')
                  }
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--gr-cta-bg)] px-3 py-1.5 text-[13px] font-semibold text-[var(--gr-cta-fg)] hover:bg-[var(--gr-cta-bg-hover)] disabled:opacity-60"
                >
                  <KeyRound className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  <span>签发手机速记令牌</span>
                </button>
              )}
            </div>

            <div className="overflow-hidden rounded-[8px] border border-[var(--gr-border)] bg-[var(--bg-elevated)]">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--gr-border)] px-3.5 py-2">
                <span className="text-[13px] font-medium text-[var(--gr-text-secondary)]">
                  JSON 请求体示例
                </span>
                <button
                  type="button"
                  onClick={() =>
                    void handleCopy(
                      'quick-capture-body',
                      quickCaptureBodyJson,
                      '已复制快捷指令 JSON 请求体',
                    )
                  }
                  className="inline-flex cursor-pointer items-center gap-1 rounded-[6px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] px-2.5 py-1 text-[13px] font-medium text-[var(--gr-text)] hover:bg-[var(--gr-surface-hover)]"
                >
                  {copiedKey === 'quick-capture-body' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[var(--gr-emerald)]" strokeWidth={1.75} aria-hidden="true" />
                      <span>已复制</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                      <span>复制请求体</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="gr-v2-mono overflow-x-auto p-3.5 text-[13px] leading-[1.6] text-[var(--gr-text)]">
                <code>{quickCaptureBodyJson}</code>
              </pre>
            </div>
          </div>

          {/* 在线模拟手机速记表单 */}
          <form
            onSubmit={handleRunMobileQuickCapture}
            className="space-y-3 border-t border-[var(--gr-border)] pt-4"
          >
            <label className="flex flex-col gap-1.5 text-[13px] font-medium text-[var(--gr-text-secondary)]">
              <span>在线模拟手机速记内容</span>
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <input
                  type="text"
                  value={captureInput}
                  onChange={(e) => setCaptureInput(e.target.value)}
                  aria-label="手机速记测试内容"
                  placeholder="输入一句语音或速记文字，例如：明天上午用 45 分钟整理开题提纲"
                  className="h-10 min-w-0 flex-1 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3.5 text-[14.5px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] focus:border-[var(--gr-accent-border)] focus:outline-none focus:ring-2 focus:ring-[var(--gr-accent-soft)]"
                />
                <button
                  type="submit"
                  disabled={capturing || !captureInput.trim()}
                  className="inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[8px] bg-[var(--gr-cta-bg)] px-4 text-[13.5px] font-semibold text-[var(--gr-cta-fg)] transition-colors hover:bg-[var(--gr-cta-bg-hover)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {capturing ? (
                    <Loader2
                      className={`h-4 w-4 ${!prefersReducedMotion ? 'animate-spin' : ''}`}
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                  ) : (
                    <Play className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                  )}
                  <span>{capturing ? '速记发送中...' : '在线模拟手机速记'}</span>
                </button>
              </div>
            </label>

            {captureResult ? (
              <div
                data-testid="mobile-quick-capture-result"
                className="space-y-2.5 rounded-[10px] border p-4"
                style={{
                  backgroundColor: 'var(--gr-emerald-soft)',
                  borderColor: 'var(--gr-emerald-border)',
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[14px] font-semibold text-[var(--gr-text)]">
                    已送入待确认收件箱
                  </span>
                  <code className="gr-v2-mono text-[13px] text-[var(--gr-text-secondary)]">
                    {captureResult.recordId}
                  </code>
                </div>
                <p className="text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)]">
                  {captureResult.summary}
                </p>
                {captureResult.parsedTasks.length > 0 ? (
                  <ul className="space-y-1.5 pt-1">
                    {captureResult.parsedTasks.map((task, idx) => (
                      <li
                        key={`${task.title}-${idx}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-3 py-2 text-[13.5px] text-[var(--gr-text)]"
                      >
                        <span className="font-medium">{task.title}</span>
                        <span className="gr-nums text-[13px] text-[var(--gr-text-secondary)]">
                          {task.plannedMinutes ? `${task.plannedMinutes} 分钟` : '待估算'}
                          {task.dueDate ? ` · ${task.dueDate}` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </form>
        </div>
      </div>

      {/* =================================================================== */}
      {/* 区块 4：本机开放能力清单与实时 MCP 试调                             */}
      {/* =================================================================== */}
      <div className="space-y-5 border-t border-[var(--gr-border)] pt-8">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Terminal
              className="h-4 w-4 text-[var(--gr-accent-text)]"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <h4 className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--gr-text)]">
              GoalRoute 本机开放能力与实时试调
            </h4>
          </div>
          <p className="text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)]">
            外部 AI 连接本机后可调用以下 {tools.length} 项能力；涉及计划修改的调用均仅生成待确认建议，由你决定是否生效。
          </p>
        </div>

        {/* 5 个开放能力：极简 1px 细线清单 */}
        <ul
          aria-label="GoalRoute 开放能力列表"
          className="divide-y divide-[var(--gr-border)] rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)]"
        >
          {tools.map((tool) => {
            const meta = TOOL_HUMAN_META[tool.name];
            const mode = inferToolMode(tool);
            const isProposal = mode === 'proposal';
            const humanTitle = meta?.title ?? tool.name;
            const humanDesc = meta?.description ?? tool.description;

            return (
              <li
                key={tool.name}
                className="flex flex-wrap items-start justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-[var(--gr-row-hover)]"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[14.5px] font-semibold text-[var(--gr-text)]">
                      {humanTitle}
                    </span>
                    {xrayMode ? (
                      <code className="gr-v2-mono rounded-[6px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[13px] text-[var(--gr-text-muted)]">
                        {tool.name}
                      </code>
                    ) : null}
                  </div>
                  <p className="text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)]">
                    {humanDesc}
                  </p>
                </div>

                <span
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-[9999px] border px-3 py-1 text-[13px] font-medium"
                  style={
                    isProposal
                      ? {
                          backgroundColor: 'var(--gr-ai-soft)',
                          borderColor: 'var(--gr-ai-border)',
                          color: 'var(--gr-ai)',
                        }
                      : {
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--gr-border-strong)',
                          color: 'var(--gr-text-secondary)',
                        }
                  }
                >
                  {isProposal ? (
                    <>
                      <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                      <span>需你确认才生效</span>
                    </>
                  ) : (
                    <span>只读查询</span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>

        {/* 能力选择药丸 + 实时调用 */}
        <div className="space-y-3">
          <div
            role="radiogroup"
            aria-label="选择要测试的开放能力"
            className="flex flex-wrap items-center gap-2"
          >
            {tools.map((tool) => {
              const label = TOOL_HUMAN_META[tool.name]?.title ?? tool.name;
              const selected = selectedTool === tool.name;
              return (
                <button
                  key={tool.name}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setSelectedTool(tool.name)}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-[9999px] border px-3.5 py-1.5 text-[13px] font-medium transition-all active:scale-[0.98]"
                  style={{
                    backgroundColor: selected
                      ? 'var(--gr-accent-soft)'
                      : 'var(--bg-surface)',
                    borderColor: selected
                      ? 'var(--gr-accent-border)'
                      : 'var(--gr-border)',
                    color: selected
                      ? 'var(--gr-accent-text)'
                      : 'var(--gr-text-secondary)',
                  }}
                >
                  <span>{label}</span>
                </button>
              );
            })}

            <button
              type="button"
              role="radio"
              aria-checked={selectedTool === TOOLS_LIST_VALUE}
              onClick={() => setSelectedTool(TOOLS_LIST_VALUE)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[9999px] border px-3.5 py-1.5 text-[13px] font-medium transition-all active:scale-[0.98]"
              style={{
                backgroundColor:
                  selectedTool === TOOLS_LIST_VALUE
                    ? 'var(--gr-accent-soft)'
                    : 'var(--bg-surface)',
                borderColor:
                  selectedTool === TOOLS_LIST_VALUE
                    ? 'var(--gr-accent-border)'
                    : 'var(--gr-border)',
                color:
                  selectedTool === TOOLS_LIST_VALUE
                    ? 'var(--gr-accent-text)'
                    : 'var(--gr-text-secondary)',
              }}
            >
              <Sparkles className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              <span>列出全部开放能力</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={invoking}
              onClick={() => void handleSimulateMcpCall()}
              className="inline-flex cursor-pointer items-center gap-2 rounded-[8px] bg-[var(--gr-cta-bg)] px-4 py-2 text-[13.5px] font-semibold text-[var(--gr-cta-fg)] transition-colors hover:bg-[var(--gr-cta-bg-hover)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {invoking ? (
                <Loader2
                  className={`h-4 w-4 ${!prefersReducedMotion ? 'animate-spin' : ''}`}
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              ) : (
                <Play className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              )}
              <span>
                {invoking
                  ? '正在发起 MCP 调用...'
                  : '现场模拟外部 AI 发起一次 MCP 调用'}
              </span>
            </button>

            <span className="gr-v2-mono text-[13px] text-[var(--gr-text-muted)]">
              目标地址：{canonicalMcpEndpoint}
            </span>
          </div>

          {/* 本机调用实时结果 */}
          <AnimatePresence initial={false}>
            {lastCall ? (
              <motion.div
                key={`${lastCall.requestFrame.id}-${lastCall.invokedAt}`}
                initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }
                }
                className="overflow-hidden rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gr-border)] bg-[var(--bg-elevated)] px-4 py-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="rounded-[9999px] border px-2.5 py-0.5 text-[13px] font-medium"
                      style={getStatusPillStyle(
                        lastCall.responseFrame.error ? 'rose' : 'emerald',
                      )}
                    >
                      {lastCall.responseFrame.error ? '调用失败' : '调用成功'}
                    </span>
                    <span className="text-[14px] font-medium text-[var(--gr-text)]">
                      {lastCall.toolLabel}
                    </span>
                  </div>

                  <span className="gr-v2-mono gr-nums text-[13px] text-[var(--gr-text-secondary)]">
                    耗时 {lastCall.durationMs} ms
                  </span>
                </div>

                {resultHumanSummary ? (
                  <div className="border-b border-[var(--gr-border)] px-4 py-3 text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)]">
                    {resultHumanSummary}
                  </div>
                ) : null}

                <pre className="gr-v2-mono gr-v2-scroll max-h-[260px] overflow-auto p-4 text-[13px] leading-[1.6] text-[var(--gr-text)]">
                  <code>
                    {JSON.stringify(
                      lastCall.responseFrame.error ?? lastCall.responseFrame.result,
                      null,
                      2,
                    )}
                  </code>
                </pre>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>
      </div>

      {/* =================================================================== */}
      {/* X-Ray 协议透视层（仅 data-xray="true" 展开）                        */}
      {/* =================================================================== */}
      <AnimatePresence initial={false}>
        {xrayMode ? (
          <motion.div
            key="mcp-xray-panel"
            data-testid="mcp-xray-panel"
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }
            }
            className="space-y-4 border-t border-dashed border-[var(--gr-ai-border)] pt-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cpu className="h-4 w-4 text-[var(--gr-ai)]" strokeWidth={1.5} aria-hidden="true" />
                <span className="gr-v2-mono text-[13.5px] font-semibold text-[var(--gr-ai)]">
                  协议原始帧透视 · JSON-RPC 2.0 & A2A Agent Card
                </span>
              </div>

              <button
                type="button"
                onClick={() => void handleCopyXrayFrames()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] px-3 py-1 text-[13px] font-medium text-[var(--gr-text-secondary)] hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
              >
                <Copy className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                <span>复制原始载荷</span>
              </button>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="overflow-hidden rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-surface)]">
                <div className="border-b border-[var(--gr-border)] bg-[var(--bg-elevated)] px-3.5 py-2">
                  <span className="gr-v2-mono text-[13px] text-[var(--gr-text-secondary)]">
                    POST {canonicalMcpEndpoint} · JSON-RPC 2.0 原始帧
                  </span>
                </div>
                <pre className="gr-v2-mono gr-v2-scroll max-h-[240px] overflow-auto p-3.5 text-[13px] leading-[1.6] text-[var(--gr-text)]">
                  <code>
                    {JSON.stringify(
                      lastCall
                        ? {
                            request: lastCall.requestFrame,
                            response: lastCall.responseFrame,
                          }
                        : {
                            request: {
                              jsonrpc: '2.0',
                              id: 'mcp_preview_1',
                              method:
                                selectedTool === TOOLS_LIST_VALUE
                                  ? 'tools/list'
                                  : 'tools/call',
                              ...(selectedTool === TOOLS_LIST_VALUE
                                ? {}
                                : {
                                    params: {
                                      name: selectedTool,
                                      arguments: buildToolArguments(
                                        selectedTool,
                                        goalId,
                                      ),
                                    },
                                  }),
                            },
                            note: '点击上方按钮即可捕获实时 JSON-RPC 2.0 响应帧',
                          },
                      null,
                      2,
                    )}
                  </code>
                </pre>
              </div>

              <div className="overflow-hidden rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-surface)]">
                <div className="border-b border-[var(--gr-border)] bg-[var(--bg-elevated)] px-3.5 py-2">
                  <span className="gr-v2-mono text-[13px] text-[var(--gr-text-secondary)]">
                    GET {a2aCardFullUrl} · A2A Agent Card
                  </span>
                </div>
                <pre className="gr-v2-mono gr-v2-scroll max-h-[240px] overflow-auto p-3.5 text-[13px] leading-[1.6] text-[var(--gr-text)]">
                  <code>
                    {JSON.stringify(
                      a2aCard ?? {
                        name: 'GoalRoute Personal Execution OS',
                        version: '4.0.0',
                        protocol: 'a2a/1.0',
                        mcpEndpoint: canonicalMcpEndpoint,
                      },
                      null,
                      2,
                    )}
                  </code>
                </pre>
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </section>
  );
}
