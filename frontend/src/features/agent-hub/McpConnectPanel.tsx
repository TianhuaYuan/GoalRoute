import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Cpu,
  Loader2,
  Play,
  Plug,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { toast } from 'sonner';
import {
  getA2aAgentCard,
  getMcpManifest,
  invokeMcpRpc,
  type A2aAgentCardDto,
  type McpJsonRpcResponseDto,
  type McpManifestDto,
  type McpToolSchemaDto,
} from './api';

export interface McpConnectPanelProps {
  goalId?: string | null;
}

type ClientTabKey = 'cursor' | 'claudeDesktop' | 'openClaw';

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
    description: '试算新的周排期方案，仅生成待审提案，经你确认才会改动计划',
    mode: 'proposal',
  },
  create_friction_break_proposal: {
    title: '拆解 5 分钟微步',
    description: '把卡住的大任务拆成零阻力起步微步，生成待审提案等你确认',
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
  { key: 'openClaw', label: 'OpenClaw', fileHint: 'openclaw.mcp.json' },
];

const TOOLS_LIST_VALUE = '__tools_list__';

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
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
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

function formatSnippetValue(raw: unknown, fallbackClient: ClientTabKey): string {
  if (typeof raw === 'string' && raw.trim().length > 0) {
    try {
      const parsed = JSON.parse(raw);
      return JSON.stringify(parsed, null, 2);
    } catch {
      return raw;
    }
  }
  if (raw && typeof raw === 'object') {
    return JSON.stringify(raw, null, 2);
  }
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost:8080';
  if (fallbackClient === 'claudeDesktop') {
    return JSON.stringify(
      {
        mcpServers: {
          goalroute: {
            url: `${origin}/mcp`,
            transport: 'streamable-http',
            headers: {
              'X-MCP-Token': '<your-goalroute-token>',
            },
          },
        },
      },
      null,
      2,
    );
  }
  if (fallbackClient === 'openClaw') {
    return JSON.stringify(
      {
        tools: {
          mcp: {
            goalroute: {
              endpoint: `${origin}/mcp`,
              agentCard: `${origin}/.well-known/agent.json`,
            },
          },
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
          url: `${origin}/mcp`,
          headers: {
            'X-MCP-Token': '<your-goalroute-token>',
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
    return `已生成安全待审提案 ${rec.proposalId}（确认前不会改动现有计划）。`;
  }
  return null;
}

export function McpConnectPanel({ goalId = null }: McpConnectPanelProps) {
  const prefersReducedMotion = useReducedMotion();
  const xrayMode = useXrayMode();

  const [manifest, setManifest] = useState<McpManifestDto | null>(null);
  const [a2aCard, setA2aCard] = useState<A2aAgentCardDto | null>(null);
  const [dataSource, setDataSource] = useState<'api' | 'demo'>('demo');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const [activeClient, setActiveClient] = useState<ClientTabKey>('cursor');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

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

  const loadProtocolMetadata = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setErrorText(null);
    try {
      const [manifestRes, cardRes] = await Promise.all([
        getMcpManifest(),
        getA2aAgentCard(),
      ]);
      if (unmountedRef.current) return;
      setManifest(manifestRes.data);
      setA2aCard(cardRes.data);
      const nextSource =
        manifestRes.source === 'api' && cardRes.source === 'api' ? 'api' : 'demo';
      setDataSource(nextSource);
      if (isManualRefresh) {
        toast.success(
          nextSource === 'api'
            ? '已刷新实时 MCP 与 A2A 连接状态'
            : '已刷新本地演示协议状态',
        );
      }
    } catch {
      if (unmountedRef.current) return;
      setErrorText('开放协议状态加载失败，请稍后重试。');
    } finally {
      if (!unmountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadProtocolMetadata(false);
  }, [loadProtocolMetadata]);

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

  const activeSnippet = useMemo(() => {
    const raw = manifest?.clientSnippets?.[activeClient];
    return formatSnippetValue(raw, activeClient);
  }, [manifest, activeClient]);

  const handleCopySnippet = useCallback(async () => {
    try {
      await copyTextToClipboard(activeSnippet);
      setCopiedKey(activeClient);
      toast.success(`已复制 ${activeClientMeta.label} 配置文件，直接粘贴即可连接`);
      window.setTimeout(() => {
        if (!unmountedRef.current) {
          setCopiedKey((prev) => (prev === activeClient ? null : prev));
        }
      }, 2000);
    } catch {
      toast.error('剪贴板写入失败，请手动选中代码复制');
    }
  }, [activeClient, activeClientMeta.label, activeSnippet]);

  const handleCopyXrayFrames = useCallback(async () => {
    const payload = JSON.stringify(
      {
        rpc: lastCall
          ? { request: lastCall.requestFrame, response: lastCall.responseFrame }
          : null,
        a2aAgentCard: a2aCard,
      },
      null,
      2,
    );
    try {
      await copyTextToClipboard(payload);
      toast.success('已复制 JSON-RPC 2.0 与 A2A 原始载荷');
    } catch {
      toast.error('复制原始协议帧失败');
    }
  }, [a2aCard, lastCall]);

  const handleSimulateMcpCall = useCallback(async () => {
    if (invoking) return;
    setInvoking(true);
    rpcSeqRef.current += 1;
    const reqId = `mcp_live_${rpcSeqRef.current}`;
    const isList = selectedTool === TOOLS_LIST_VALUE;
    const method: 'tools/list' | 'tools/call' = isList ? 'tools/list' : 'tools/call';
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
      setDataSource(res.source);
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
        toast.success(`已完成「${toolLabel}」模拟调用（${durationMs} ms）`);
      }
    } catch {
      toast.error('模拟 MCP 调用失败，请稍后重试');
    } finally {
      if (!unmountedRef.current) {
        setInvoking(false);
      }
    }
  }, [goalId, invoking, selectedTool]);

  const statusReady = manifest?.status === 'ready' || dataSource === 'api';
  const resultHumanSummary = useMemo(
    () => (lastCall ? extractHumanSummary(lastCall.responseFrame.result) : null),
    [lastCall],
  );

  return (
    <section
      aria-label="连接其他 AI 工具"
      className="flex flex-col space-y-6 text-[var(--gr-text)]"
    >
      {/* 区块 1：连接状态与 5 个开放能力（零三层套娃，直接平铺） */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Plug
                className="h-4 w-4 shrink-0 text-[var(--gr-cyan)]"
                aria-hidden="true"
              />
              <h3 className="text-[15px] font-semibold tracking-[-0.015em] text-[var(--gr-text)]">
                让其他 AI 助手也能读写你的目标与日程
              </h3>
              <span
                className="inline-flex items-center gap-1.5 rounded-[var(--gr-r-full)] border px-2 py-0.5 text-[11px] font-medium"
                style={
                  statusReady
                    ? {
                        backgroundColor: 'var(--gr-emerald-soft)',
                        borderColor: 'var(--gr-emerald-border)',
                        color: 'var(--gr-emerald)',
                      }
                    : {
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--gr-border)',
                        color: 'var(--gr-text-secondary)',
                      }
                }
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{
                    backgroundColor: statusReady
                      ? 'var(--gr-emerald)'
                      : 'var(--gr-text-muted)',
                  }}
                  aria-hidden="true"
                />
                <span>
                  {dataSource === 'api'
                    ? 'MCP & A2A 已就绪'
                    : 'MCP & A2A 本地演示就绪'}
                </span>
              </span>
            </div>
            <p className="text-[12.5px] leading-relaxed text-[var(--gr-text-secondary)]">
              原生支持 MCP 与 A2A 开放连接协议。外部助手可以随时读取你的今日聚焦、精力画像与风险提醒；涉及修改计划时，一律先生成待审提案，确认后才生效。
            </p>
          </div>

          <button
            type="button"
            aria-label="刷新连接状态"
            disabled={loading || refreshing}
            onClick={() => void loadProtocolMetadata(true)}
            className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-transparent px-2.5 text-[12px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${(loading || refreshing) && !prefersReducedMotion ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>刷新</span>
          </button>
        </div>

        {errorText ? (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-[10px] border px-3.5 py-2.5 text-[12.5px]"
            style={{
              backgroundColor: 'var(--gr-danger-soft)',
              borderColor: 'var(--gr-danger-border)',
              color: 'var(--gr-danger)',
            }}
          >
            <span>{errorText}</span>
            <button
              type="button"
              onClick={() => void loadProtocolMetadata(false)}
              className="cursor-pointer rounded-[8px] border border-[var(--gr-danger-border)] bg-[var(--bg-surface)] px-2.5 py-1 text-[12px] font-medium text-[var(--gr-text)]"
            >
              重新加载
            </button>
          </div>
        ) : null}

        {/* 5 个开放能力：极简 1px 细线清单 */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12px] font-semibold text-[var(--gr-text)]">
              已开放的 {tools.length} 项能力
            </span>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--gr-text-muted)]">
              <span className="inline-flex items-center gap-1">
                <span
                  className="h-1.5 w-1.5 rounded-full bg-[var(--gr-emerald)]"
                  aria-hidden="true"
                />
                <span>只读查询</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <ShieldCheck
                  className="h-3 w-3 text-[var(--gr-ai)]"
                  aria-hidden="true"
                />
                <span>安全提案 · 先审后写</span>
              </span>
            </div>
          </div>

          <ul
            aria-label="GoalRoute 开放能力列表"
            className="divide-y divide-[var(--gr-border)] border-y border-[var(--gr-border)]"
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
                  className="flex flex-wrap items-start justify-between gap-3 py-3 transition-colors hover:bg-[var(--gr-row-hover)]"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-medium text-[var(--gr-text)]">
                        {humanTitle}
                      </span>
                      {xrayMode ? (
                        <code className="gr-v2-mono rounded-[5px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10.5px] text-[var(--gr-text-muted)]">
                          {tool.name}
                        </code>
                      ) : null}
                    </div>
                    <p className="text-[12px] leading-relaxed text-[var(--gr-text-secondary)]">
                      {humanDesc}
                    </p>
                  </div>

                  <span
                    className="inline-flex shrink-0 items-center gap-1 rounded-[var(--gr-r-full)] border px-2 py-0.5 text-[11px] font-medium"
                    style={
                      isProposal
                        ? {
                            backgroundColor: 'var(--gr-ai-soft)',
                            borderColor: 'var(--gr-ai-border)',
                            color: 'var(--gr-ai)',
                          }
                        : {
                            backgroundColor: 'var(--gr-emerald-soft)',
                            borderColor: 'var(--gr-emerald-border)',
                            color: 'var(--gr-emerald)',
                          }
                    }
                  >
                    {isProposal ? (
                      <>
                        <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                        <span>安全提案 · 先审后写</span>
                      </>
                    ) : (
                      <span>只读查询</span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      {/* 区块 2：一键复制配置 JSON */}
      <div className="space-y-3 border-t border-[var(--gr-border)] pt-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h4 className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
              一键复制客户端配置
            </h4>
            <p className="text-[12px] text-[var(--gr-text-secondary)]">
              选择你正在使用的 AI 工具，复制下面这段 JSON 粘贴到对应配置文件即可接入。
            </p>
          </div>

          {/* 客户端分段切换 */}
          <div
            role="tablist"
            aria-label="选择要接入的 AI 客户端"
            className="inline-flex items-center gap-1 rounded-[9px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-0.5"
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
                  className="cursor-pointer rounded-[7px] border px-2.5 py-1 text-[12px] font-medium transition-all active:scale-[0.98]"
                  style={{
                    backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                    borderColor: active
                      ? 'var(--gr-border-strong)'
                      : 'transparent',
                    color: active ? 'var(--gr-text)' : 'var(--gr-ink-2)',
                    boxShadow: active ? 'var(--gr-shadow-card)' : 'none',
                  }}
                >
                  {client.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 单层净面代码容器 */}
        <div className="overflow-hidden rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-surface)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gr-border)] bg-[var(--bg-elevated)] px-3.5 py-2">
            <div className="flex items-center gap-2 text-[11.5px] text-[var(--gr-text-secondary)]">
              <Code2 className="h-3.5 w-3.5 text-[var(--gr-text-muted)]" aria-hidden="true" />
              <span className="gr-v2-mono">{activeClientMeta.fileHint}</span>
            </div>

            <button
              type="button"
              onClick={() => void handleCopySnippet()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] bg-[var(--gr-text)] px-3 py-1 text-[11.5px] font-semibold text-[var(--gr-bg)] transition-opacity hover:opacity-90 active:scale-[0.98]"
            >
              {copiedKey === activeClient ? (
                <>
                  <Check className="h-3 w-3" aria-hidden="true" />
                  <span>已复制配置</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" aria-hidden="true" />
                  <span>一键复制配置</span>
                </>
              )}
            </button>
          </div>

          <pre className="gr-v2-mono gr-v2-scroll max-h-[220px] overflow-x-auto p-3.5 text-[12px] leading-relaxed text-[var(--gr-text)]">
            <code>{activeSnippet}</code>
          </pre>
        </div>
      </div>

      {/* 区块 3：答辩实时测试台 — 现场模拟外部 AI 发起一次 MCP 调用 */}
      <div className="space-y-4 border-t border-[var(--gr-border)] pt-6">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <Terminal
              className="h-4 w-4 text-[var(--gr-cyan)]"
              aria-hidden="true"
            />
            <h4 className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
              现场模拟外部 AI 发起一次 MCP 调用
            </h4>
          </div>
          <p className="text-[12px] text-[var(--gr-text-secondary)]">
            点选一项开放能力，立即向 GoalRoute 发起真实调用，实时查看响应耗时与返回数据。
          </p>
        </div>

        {/* 能力选择胶囊组（绝不使用原生 select） */}
        <div
          role="radiogroup"
          aria-label="选择要测试的开放能力"
          className="flex flex-wrap items-center gap-1.5"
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
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--gr-r-full)] border px-3 py-1 text-[12px] font-medium transition-all active:scale-[0.98]"
                style={{
                  backgroundColor: selected
                    ? 'var(--bg-surface)'
                    : 'transparent',
                  borderColor: selected
                    ? 'var(--gr-border-strong)'
                    : 'var(--gr-border)',
                  color: selected
                    ? 'var(--gr-text)'
                    : 'var(--gr-text-secondary)',
                  boxShadow: selected ? 'var(--gr-shadow-card)' : 'none',
                }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{
                    backgroundColor: selected
                      ? 'var(--gr-cyan)'
                      : 'var(--gr-text-muted)',
                  }}
                  aria-hidden="true"
                />
                <span>{label}</span>
              </button>
            );
          })}

          <button
            type="button"
            role="radio"
            aria-checked={selectedTool === TOOLS_LIST_VALUE}
            onClick={() => setSelectedTool(TOOLS_LIST_VALUE)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--gr-r-full)] border px-3 py-1 text-[12px] font-medium transition-all active:scale-[0.98]"
            style={{
              backgroundColor:
                selectedTool === TOOLS_LIST_VALUE
                  ? 'var(--bg-surface)'
                  : 'transparent',
              borderColor:
                selectedTool === TOOLS_LIST_VALUE
                  ? 'var(--gr-border-strong)'
                  : 'var(--gr-border)',
              color:
                selectedTool === TOOLS_LIST_VALUE
                  ? 'var(--gr-text)'
                  : 'var(--gr-text-secondary)',
              boxShadow:
                selectedTool === TOOLS_LIST_VALUE
                  ? 'var(--gr-shadow-card)'
                  : 'none',
            }}
          >
            <Sparkles className="h-3 w-3 text-[var(--gr-text-muted)]" aria-hidden="true" />
            <span>列出全部开放能力</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={invoking}
            onClick={() => void handleSimulateMcpCall()}
            className="inline-flex cursor-pointer items-center gap-2 rounded-[9px] bg-[var(--gr-text)] px-4 py-2 text-[12.5px] font-semibold text-[var(--gr-bg)] transition-opacity hover:opacity-90 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-55"
          >
            {invoking ? (
              <Loader2
                className={`h-3.5 w-3.5 ${!prefersReducedMotion ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            ) : (
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>
              {invoking
                ? '正在发起 MCP 调用...'
                : '现场模拟外部 AI 发起一次 MCP 调用'}
            </span>
          </button>

          <span className="gr-v2-mono text-[11.5px] text-[var(--gr-text-muted)]">
            端点：{manifest?.mcpEndpoint ?? '/mcp'}
          </span>
        </div>

        {/* 调用实时返回结果 */}
        <AnimatePresence initial={false}>
          {lastCall ? (
            <motion.div
              key={`${lastCall.requestFrame.id}-${lastCall.invokedAt}`}
              initial={
                prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 6 }
              }
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }
              }
              className="overflow-hidden rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-surface)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gr-border)] bg-[var(--bg-elevated)] px-3.5 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="inline-flex items-center gap-1 rounded-[var(--gr-r-full)] border px-2 py-0.5 text-[11px] font-medium"
                    style={
                      lastCall.responseFrame.error
                        ? {
                            backgroundColor: 'var(--gr-rose-soft)',
                            borderColor: 'var(--gr-rose-border)',
                            color: 'var(--gr-rose)',
                          }
                        : {
                            backgroundColor: 'var(--gr-emerald-soft)',
                            borderColor: 'var(--gr-emerald-border)',
                            color: 'var(--gr-emerald)',
                          }
                    }
                  >
                    <span>
                      {lastCall.responseFrame.error ? '调用失败' : '调用成功'}
                    </span>
                  </span>
                  <span className="text-[12px] font-medium text-[var(--gr-text)]">
                    {lastCall.toolLabel}
                  </span>
                </div>

                <div className="flex items-center gap-2.5 text-[11px] text-[var(--gr-text-secondary)]">
                  <span className="gr-v2-mono gr-nums">
                    耗时 {lastCall.durationMs} ms
                  </span>
                  <span>
                    {lastCall.source === 'api' ? '实时接口' : '本地演示'}
                  </span>
                </div>
              </div>

              {resultHumanSummary ? (
                <div className="border-b border-[var(--gr-border)] px-3.5 py-2.5 text-[12.5px] leading-relaxed text-[var(--gr-text-secondary)]">
                  {resultHumanSummary}
                </div>
              ) : null}

              <pre className="gr-v2-mono gr-v2-scroll max-h-[260px] overflow-auto p-3.5 text-[11.5px] leading-relaxed text-[var(--gr-text)]">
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

      {/* X-Ray 协议透视层（仅当 document.documentElement.dataset.xray === 'true' 时展开） */}
      <AnimatePresence initial={false}>
        {xrayMode ? (
          <motion.div
            key="mcp-xray-panel"
            data-testid="mcp-xray-panel"
            initial={
              prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 6 }
            }
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }
            }
            className="space-y-4 border-t border-dashed border-[var(--gr-cyan-border)] pt-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cpu
                  className="h-4 w-4 text-[var(--gr-cyan)]"
                  aria-hidden="true"
                />
                <span className="gr-v2-mono text-[12px] font-semibold text-[var(--gr-accent-ink)]">
                  X-RAY 协议原始帧 · JSON-RPC 2.0 & A2A Agent Card
                </span>
              </div>

              <button
                type="button"
                onClick={() => void handleCopyXrayFrames()}
                className="inline-flex cursor-pointer items-center gap-1 rounded-[7px] border border-[var(--gr-border-strong)] bg-transparent px-2.5 py-1 text-[11px] font-medium text-[var(--gr-text-secondary)] hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
              >
                <Copy className="h-3 w-3" aria-hidden="true" />
                <span>复制原始载荷</span>
              </button>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="overflow-hidden rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-surface)]">
                <div className="border-b border-[var(--gr-border)] bg-[var(--bg-elevated)] px-3 py-1.5">
                  <span className="gr-v2-mono text-[11px] text-[var(--gr-text-secondary)]">
                    POST {manifest?.mcpEndpoint ?? '/mcp'} · JSON-RPC 2.0 原始帧
                  </span>
                </div>
                <pre className="gr-v2-mono gr-v2-scroll max-h-[240px] overflow-auto p-3 text-[11px] leading-relaxed text-[var(--gr-text)]">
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
                <div className="border-b border-[var(--gr-border)] bg-[var(--bg-elevated)] px-3 py-1.5">
                  <span className="gr-v2-mono text-[11px] text-[var(--gr-text-secondary)]">
                    GET {manifest?.a2aCardUrl ?? '/.well-known/agent.json'} · A2A Agent Card
                  </span>
                </div>
                <pre className="gr-v2-mono gr-v2-scroll max-h-[240px] overflow-auto p-3 text-[11px] leading-relaxed text-[var(--gr-text)]">
                  <code>
                    {JSON.stringify(
                      a2aCard ?? {
                        name: 'GoalRoute Personal Execution OS',
                        version: '3.0.0',
                        protocol: 'a2a/1.0',
                        mcpEndpoint: '/mcp',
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
