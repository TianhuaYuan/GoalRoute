import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dayjs from 'dayjs';
import {
  Bot,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  Lock,
  MessageSquare,
  QrCode,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  User,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { toast } from 'sonner';
import {
  getWeChatStatus,
  requestWeChatBindCode,
  sendWeChatSimulation,
  type WeChatActionCard,
  type WeChatBindCodeDto,
  type WeChatMessageDto,
  type WeChatMode,
  type WeChatSimulateReplyDto,
  type WeChatStatusDto,
} from './api';

export interface WeChatAgentDrawerProps {
  goalId?: string | null;
  onProposalConfirmed?: (proposalId: string) => void;
}

interface ChatBubbleItem extends WeChatMessageDto {
  intent?: WeChatSimulateReplyDto['intent'];
}

const QUICK_COMMANDS: ReadonlyArray<{ label: string; text: string }> = [
  {
    label: '今天只学了30分钟，把后面两天顺延',
    text: '今天只学了30分钟，把后面两天顺延',
  },
  {
    label: '把卡住的任务拆成5分钟微步',
    text: '把卡住的任务拆成5分钟微步',
  },
  {
    label: '看看我本周还有哪些快到期任务',
    text: '看看我本周还有哪些快到期任务',
  },
];

const INTENT_LABELS: Record<WeChatSimulateReplyDto['intent'], string> = {
  plan_adjust: '排期调整提案',
  confirm_proposal: '提案确认回执',
  friction_break: '5 分钟微步提案',
  status_query: '进度状态查询',
};

function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, totalSeconds);
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatMessageTime(iso: string): string {
  const parsed = dayjs(iso);
  if (!parsed.isValid()) return '';
  return parsed.format('HH:mm');
}

function isFinderCell(row: number, col: number, size: number): boolean | null {
  const inTopLeft = row < 7 && col < 7;
  const inTopRight = row < 7 && col >= size - 7;
  const inBottomLeft = row >= size - 7 && col < 7;

  if (!inTopLeft && !inTopRight && !inBottomLeft) {
    const inQuietTL = row <= 7 && col <= 7;
    const inQuietTR = row <= 7 && col >= size - 8;
    const inQuietBL = row >= size - 8 && col <= 7;
    if (inQuietTL || inQuietTR || inQuietBL) return false;
    return null;
  }

  const localR = inBottomLeft ? row - (size - 7) : row;
  const localC = inTopRight ? col - (size - 7) : col;
  if (localR === 0 || localR === 6 || localC === 0 || localC === 6) return true;
  if (localR >= 2 && localR <= 4 && localC >= 2 && localC <= 4) return true;
  return false;
}

function generateQrMatrix(seed: string): boolean[][] {
  const size = 21;
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  const matrix: boolean[][] = [];
  for (let r = 0; r < size; r += 1) {
    const row: boolean[] = [];
    for (let c = 0; c < size; c += 1) {
      const finder = isFinderCell(r, c, size);
      if (finder !== null) {
        row.push(finder);
        continue;
      }
      if (r === 6 || c === 6) {
        row.push((r + c) % 2 === 0);
        continue;
      }
      hash ^= (r * 31 + c * 17) & 0xff;
      hash = Math.imul(hash, 16777619);
      row.push(((hash >>> 24) & 1) === 1);
    }
    matrix.push(row);
  }
  return matrix;
}

function SimulatedQrCode({ payload }: { payload: string }) {
  const matrix = useMemo(() => generateQrMatrix(payload), [payload]);
  const size = matrix.length;
  const padding = 2;
  const viewSize = size + padding * 2;

  return (
    <div
      className="relative flex h-[132px] w-[132px] shrink-0 items-center justify-center rounded-[10px] border p-2"
      style={{
        backgroundColor: 'var(--gr-surface)',
        borderColor: 'var(--gr-border-strong)',
        boxShadow: 'var(--gr-shadow-card)',
      }}
    >
      <svg
        viewBox={`0 0 ${viewSize} ${viewSize}`}
        role="img"
        aria-label="微信 iLink 扫码绑定二维码"
        className="h-full w-full"
        shapeRendering="crispEdges"
      >
        <rect
          x={0}
          y={0}
          width={viewSize}
          height={viewSize}
          fill="var(--gr-surface)"
        />
        {matrix.map((row, rIdx) =>
          row.map((filled, cIdx) =>
            filled ? (
              <rect
                key={`${rIdx}-${cIdx}`}
                x={cIdx + padding}
                y={rIdx + padding}
                width={1}
                height={1}
                fill="var(--gr-text)"
              />
            ) : null,
          ),
        )}
      </svg>
    </div>
  );
}

export function WeChatAgentDrawer({
  goalId = null,
  onProposalConfirmed,
}: WeChatAgentDrawerProps) {
  const prefersReducedMotion = useReducedMotion();

  const [statusData, setStatusData] = useState<WeChatStatusDto | null>(null);
  const [dataSource, setDataSource] = useState<'api' | 'demo'>('demo');
  const [loading, setLoading] = useState(true);
  const [errorText, setErrorText] = useState<string | null>(null);

  const [mode, setMode] = useState<WeChatMode>('SIMULATOR');
  const [bindCode, setBindCode] = useState<WeChatBindCodeDto | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [bindingBusy, setBindingBusy] = useState(false);

  const [messages, setMessages] = useState<ChatBubbleItem[]>([]);
  const [confirmedProposalIds, setConfirmedProposalIds] = useState<
    Record<string, boolean>
  >({});
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);

  const localMsgSeq = useRef(0);
  const messageListRef = useRef<HTMLDivElement | null>(null);

  const loadInitialStatus = useCallback(async () => {
    setLoading(true);
    setErrorText(null);
    try {
      const res = await getWeChatStatus();
      setStatusData(res.data);
      setDataSource(res.source);
      setMode(res.data.mode);
      setMessages(res.data.recentMessages ?? []);
      const alreadyConfirmed: Record<string, boolean> = {};
      for (const msg of res.data.recentMessages ?? []) {
        if (msg.proposalId && msg.confirmed) {
          alreadyConfirmed[msg.proposalId] = true;
        }
      }
      setConfirmedProposalIds(alreadyConfirmed);
    } catch {
      setErrorText('微信通道状态加载失败，请稍后重试。');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorText(null);
    getWeChatStatus()
      .then((res) => {
        if (!active) return;
        setStatusData(res.data);
        setDataSource(res.source);
        setMode(res.data.mode);
        setMessages(res.data.recentMessages ?? []);
        const alreadyConfirmed: Record<string, boolean> = {};
        for (const msg of res.data.recentMessages ?? []) {
          if (msg.proposalId && msg.confirmed) {
            alreadyConfirmed[msg.proposalId] = true;
          }
        }
        setConfirmedProposalIds(alreadyConfirmed);
      })
      .catch(() => {
        if (!active) return;
        setErrorText('微信通道状态加载失败，请稍后重试。');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (mode !== 'ILINK' || secondsLeft <= 0) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [mode, secondsLeft]);

  useEffect(() => {
    const container = messageListRef.current;
    if (!container) return;
    if (!prefersReducedMotion && typeof container.scrollTo === 'function') {
      container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
    } else {
      container.scrollTop = container.scrollHeight;
    }
  }, [messages.length, prefersReducedMotion]);

  const handleRequestBindCode = useCallback(
    async (targetMode: WeChatMode, notify = true) => {
      setMode(targetMode);
      setBindingBusy(true);
      try {
        const res = await requestWeChatBindCode(targetMode);
        setBindCode(res.data);
        setDataSource(res.source);
        setSecondsLeft(Math.max(0, res.data.expiresInSec));
        setStatusData((prev) =>
          prev
            ? {
                ...prev,
                mode: res.data.mode,
                status: res.data.status,
                qrUrl:
                  res.data.mode === 'ILINK' ? res.data.qrPayload : null,
                lastActiveAt: new Date().toISOString(),
              }
            : {
                mode: res.data.mode,
                status: res.data.status,
                displayName: 'GoalRoute 个人助手 · 演示微信',
                qrUrl:
                  res.data.mode === 'ILINK' ? res.data.qrPayload : null,
                lastActiveAt: new Date().toISOString(),
                recentMessages: [],
              },
        );
        if (notify) {
          toast.success(
            targetMode === 'ILINK'
              ? '已生成微信 iLink 绑定二维码'
              : '已切换至离线高保真微信模拟器',
          );
        }
      } catch {
        toast.error('绑定码请求失败，请重试');
      } finally {
        setBindingBusy(false);
      }
    },
    [],
  );

  const latestPendingProposalId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (
        m.proposalId &&
        !m.confirmed &&
        !confirmedProposalIds[m.proposalId]
      ) {
        return m.proposalId;
      }
    }
    return null;
  }, [messages, confirmedProposalIds]);

  const handleSendMessage = useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed || sending) return;

      setSending(true);
      setInputText('');

      localMsgSeq.current += 1;
      const userMsg: ChatBubbleItem = {
        id: `local_in_${localMsgSeq.current}_${Date.now()}`,
        direction: 'in',
        text: trimmed,
        proposalId: null,
        actionCard: null,
        confirmed: false,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, userMsg]);

      try {
        const res = await sendWeChatSimulation(trimmed, goalId);
        const reply = res.data;
        setDataSource(res.source);

        localMsgSeq.current += 1;
        const agentMsg: ChatBubbleItem = {
          id: `local_out_${localMsgSeq.current}_${Date.now()}`,
          direction: 'out',
          text: reply.replyText,
          proposalId: reply.proposalId,
          actionCard: reply.actionCard,
          confirmed: reply.confirmed,
          intent: reply.intent,
          createdAt: new Date().toISOString(),
        };

        const resolvedProposalId =
          reply.confirmed
            ? (reply.proposalId ?? latestPendingProposalId)
            : null;

        setMessages((prev) => {
          const updated = resolvedProposalId
            ? prev.map((m) =>
                m.proposalId === resolvedProposalId
                  ? { ...m, confirmed: true }
                  : m,
              )
            : prev;
          return [...updated, agentMsg];
        });

        setStatusData((prev) =>
          prev ? { ...prev, lastActiveAt: new Date().toISOString() } : prev,
        );

        if (reply.confirmed) {
          if (resolvedProposalId) {
            setConfirmedProposalIds((prev) => ({
              ...prev,
              [resolvedProposalId]: true,
            }));
            toast.success(`提案 ${resolvedProposalId} 已确认落库`);
            onProposalConfirmed?.(resolvedProposalId);
          } else {
            toast.success('指令已确认落库');
          }
        }
      } catch {
        toast.error('微信指令发送失败，请重试');
      } finally {
        setSending(false);
      }
    },
    [goalId, latestPendingProposalId, onProposalConfirmed, sending],
  );

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    void handleSendMessage(inputText);
  };

  const displayName =
    statusData?.displayName ?? 'GoalRoute 个人助手 · 演示微信';
  const qrPayload =
    bindCode?.qrPayload ??
    statusData?.qrUrl ??
    'ilink://goalroute.local/bind?nonce=preview';
  const bindNote =
    bindCode?.note ??
    '未检测到本地微信 iLink 凭证时，服务端自动降级高保真演示二维码，可随时切回本地模拟器演练审批闭环。';

  return (
    <section
      aria-label="个人微信 Personal Agent 通道"
      className="flex flex-col gap-3.5 text-[var(--gr-text)]"
    >
      {/* 顶部双模式分段切换与绑定控制 */}
      <div
        className="rounded-[14px] border border-[var(--gr-border)] bg-[var(--gr-surface)] p-4 transition-colors hover:border-[var(--gr-border-strong)] dark:shadow-[inset_0_1px_0_var(--gr-focus-rule),var(--gr-shadow-card)]"
        style={{ boxShadow: 'var(--gr-shadow-card)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className="flex h-8 w-8 items-center justify-center rounded-[10px] border"
              style={{
                backgroundColor: 'var(--gr-success-soft)',
                borderColor: 'var(--gr-success-border)',
                color: 'var(--gr-success)',
              }}
            >
              <MessageSquare className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[13.5px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
                  个人微信 Personal Agent 通道
                </h3>
                <span
                  className="rounded-[var(--gr-r-full)] border px-2 py-0.5 text-[10px] font-medium"
                  style={{
                    backgroundColor: 'var(--gr-surface-subtle)',
                    borderColor: 'var(--gr-border)',
                    color: 'var(--gr-text-secondary)',
                  }}
                >
                  {dataSource === 'api' ? '在线网关' : '高保真演示'}
                </span>
              </div>
              <p className="text-[11.5px] text-[var(--gr-text-secondary)]">
                零公网 IP 微信 iLink 长轮询 + 离线高保真模拟器 · 全链路严格执行先审后写
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={bindingBusy}
            onClick={() => void handleRequestBindCode(mode, true)}
            className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-3 py-1.5 text-[12px] font-medium text-[var(--gr-text)] transition-colors hover:border-[var(--gr-border-strong)] hover:bg-[var(--gr-surface-hover)] disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${bindingBusy ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>生成绑定码</span>
          </button>
        </div>

        {/* 双模式 Segmented 切换槽 */}
        <div
          role="tablist"
          aria-label="微信接入模式切换"
          className="mt-3.5 grid grid-cols-1 gap-1 rounded-[10px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] p-1 sm:grid-cols-2"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'SIMULATOR'}
            disabled={bindingBusy}
            onClick={() => void handleRequestBindCode('SIMULATOR', false)}
            className="inline-flex items-center justify-center gap-2 rounded-[8px] px-3 py-2 text-[12.5px] font-medium transition-colors"
            style={{
              backgroundColor:
                mode === 'SIMULATOR' ? 'var(--gr-surface)' : 'transparent',
              color:
                mode === 'SIMULATOR'
                  ? 'var(--gr-text)'
                  : 'var(--gr-text-secondary)',
              boxShadow:
                mode === 'SIMULATOR'
                  ? 'inset 0 1px 0 var(--gr-focus-rule), var(--gr-shadow-card)'
                  : 'none',
            }}
          >
            <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
            <span>离线高保真微信模拟器</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={mode === 'ILINK'}
            disabled={bindingBusy}
            onClick={() => void handleRequestBindCode('ILINK', false)}
            className="inline-flex items-center justify-center gap-2 rounded-[8px] px-3 py-2 text-[12.5px] font-medium transition-colors"
            style={{
              backgroundColor:
                mode === 'ILINK' ? 'var(--gr-surface)' : 'transparent',
              color:
                mode === 'ILINK'
                  ? 'var(--gr-text)'
                  : 'var(--gr-text-secondary)',
              boxShadow:
                mode === 'ILINK'
                  ? 'inset 0 1px 0 var(--gr-focus-rule), var(--gr-shadow-card)'
                  : 'none',
            }}
          >
            <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
            <span>真实微信 iLink 扫码绑定</span>
          </button>
        </div>

        {/* 模式专属状态面板 */}
        <AnimatePresence mode="wait" initial={false}>
          {mode === 'ILINK' ? (
            <motion.div
              key="wechat-mode-ilink"
              initial={
                prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 4 }
              }
              animate={{ opacity: 1, y: 0 }}
              exit={
                prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }
              }
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }
              }
              className="mt-3.5 flex flex-col gap-3.5 rounded-[10px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] p-3.5 sm:flex-row sm:items-center"
            >
              <SimulatedQrCode payload={qrPayload} />

              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="inline-flex items-center gap-1 rounded-[var(--gr-r-full)] border px-2 py-0.5 text-[11px] font-medium"
                    style={{
                      backgroundColor: 'var(--gr-warning-soft)',
                      borderColor: 'var(--gr-warning-border)',
                      color: 'var(--gr-warning)',
                    }}
                  >
                    <QrCode className="h-3 w-3" aria-hidden="true" />
                    <span>
                      {statusData?.status === 'BOUND'
                        ? 'iLink 已绑定'
                        : '等待微信扫码绑定'}
                    </span>
                  </span>

                  <span
                    className="gr-v2-mono inline-flex items-center gap-1 rounded-[var(--gr-r-full)] border px-2 py-0.5 text-[11px] font-medium"
                    style={{
                      backgroundColor: 'var(--gr-surface)',
                      borderColor: 'var(--gr-border)',
                      color:
                        secondsLeft > 0
                          ? 'var(--gr-text)'
                          : 'var(--gr-danger)',
                    }}
                  >
                    <Clock className="h-3 w-3" aria-hidden="true" />
                    <span>
                      {secondsLeft > 0
                        ? `有效期 ${formatCountdown(secondsLeft)}`
                        : '二维码已过期'}
                    </span>
                  </span>
                </div>

                <p className="text-[12px] leading-relaxed text-[var(--gr-text-secondary)]">
                  {bindNote}
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  <code
                    className="gr-v2-mono max-w-full truncate rounded-[8px] border px-2 py-1 text-[11px] text-[var(--gr-text-muted)]"
                    style={{
                      backgroundColor: 'var(--gr-surface)',
                      borderColor: 'var(--gr-border)',
                    }}
                  >
                    {qrPayload}
                  </code>
                  <button
                    type="button"
                    disabled={bindingBusy}
                    onClick={() => void handleRequestBindCode('ILINK', true)}
                    className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--gr-border)] bg-[var(--gr-surface)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--gr-text)] transition-colors hover:border-[var(--gr-border-strong)] hover:bg-[var(--gr-surface-hover)] disabled:opacity-50"
                  >
                    <RefreshCw className="h-3 w-3" aria-hidden="true" />
                    <span>刷新二维码</span>
                  </button>
                </div>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="wechat-mode-simulator"
              initial={
                prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 4 }
              }
              animate={{ opacity: 1, y: 0 }}
              exit={
                prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }
              }
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }
              }
              className="mt-3.5 flex flex-wrap items-center justify-between gap-2.5 rounded-[10px] border px-3.5 py-2.5"
              style={{
                backgroundColor: 'var(--gr-success-soft)',
                borderColor: 'var(--gr-success-border)',
              }}
            >
              <div className="flex items-center gap-2.5">
                <span
                  className="h-2 w-2 rounded-[var(--gr-r-full)]"
                  style={{ backgroundColor: 'var(--gr-success)' }}
                  aria-hidden="true"
                />
                <span
                  className="text-[12.5px] font-semibold"
                  style={{ color: 'var(--gr-success)' }}
                >
                  已绑定在线
                </span>
                <span className="text-[12px] text-[var(--gr-text)]">
                  {displayName}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--gr-text-secondary)]">
                {statusData?.lastActiveAt ? (
                  <span className="gr-v2-mono">
                    最近活跃 {formatMessageTime(statusData.lastActiveAt)}
                  </span>
                ) : null}
                <span
                  className="inline-flex items-center gap-1 rounded-[var(--gr-r-full)] border px-2 py-0.5 font-medium"
                  style={{
                    backgroundColor: 'var(--gr-surface)',
                    borderColor: 'var(--gr-success-border)',
                    color: 'var(--gr-success)',
                  }}
                >
                  <Lock className="h-3 w-3" aria-hidden="true" />
                  <span>先审后写闭环</span>
                </span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* 高保真微信对话窗 */}
      <div
        className="flex flex-col overflow-hidden rounded-[14px] border border-[var(--gr-border)] bg-[var(--gr-surface)] dark:shadow-[inset_0_1px_0_var(--gr-focus-rule),var(--gr-shadow-card)]"
        style={{ boxShadow: 'var(--gr-shadow-card)' }}
      >
        {/* 对话窗顶栏 */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gr-border)] px-4 py-2.5"
          style={{ backgroundColor: 'var(--gr-surface-subtle)' }}
        >
          <div className="flex items-center gap-2">
            <span
              className="flex h-6 w-6 items-center justify-center rounded-[8px]"
              style={{
                backgroundColor: 'var(--gr-accent-soft)',
                color: 'var(--gr-accent)',
              }}
            >
              <Bot className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <span className="text-[13px] font-semibold text-[var(--gr-text)]">
              {displayName}
            </span>
            <span className="text-[11px] text-[var(--gr-text-muted)]">
              · {mode === 'ILINK' ? 'iLink 协议' : '离线模拟器'}
            </span>
          </div>

          <span
            className="inline-flex items-center gap-1 rounded-[var(--gr-r-full)] border px-2 py-0.5 text-[10.5px] font-medium"
            style={{
              backgroundColor: 'var(--gr-surface)',
              borderColor: 'var(--gr-border)',
              color: 'var(--gr-text-secondary)',
            }}
          >
            <ShieldCheck
              className="h-3 w-3 text-[var(--gr-success)]"
              aria-hidden="true"
            />
            <span>回复「确认执行」才落库</span>
          </span>
        </div>

        {/* 消息流主体 */}
        {errorText ? (
          <div
            role="alert"
            className="m-4 flex items-center justify-between gap-3 rounded-[10px] border px-3.5 py-2.5 text-[12.5px]"
            style={{
              backgroundColor: 'var(--gr-danger-soft)',
              borderColor: 'var(--gr-danger-border)',
              color: 'var(--gr-danger)',
            }}
          >
            <span>{errorText}</span>
            <button
              type="button"
              onClick={loadInitialStatus}
              className="rounded-[8px] border px-2.5 py-1 text-[12px] font-medium text-[var(--gr-text)]"
              style={{
                backgroundColor: 'var(--gr-surface)',
                borderColor: 'var(--gr-danger-border)',
              }}
            >
              重新加载
            </button>
          </div>
        ) : (
          <div
            ref={messageListRef}
            role="log"
            aria-label="微信模拟对话消息流"
            aria-live="polite"
            className="gr-v2-scroll flex h-[320px] flex-col gap-3.5 overflow-y-auto px-4 py-4"
            style={{ backgroundColor: 'var(--gr-bg)' }}
          >
            {loading && messages.length === 0 ? (
              <div className="space-y-3" aria-busy="true">
                <div
                  className="h-16 w-3/4 animate-pulse rounded-[12px]"
                  style={{ backgroundColor: 'var(--gr-surface-subtle)' }}
                />
                <div
                  className="ml-auto h-12 w-1/2 animate-pulse rounded-[12px]"
                  style={{ backgroundColor: 'var(--gr-surface-subtle)' }}
                />
              </div>
            ) : (
              <AnimatePresence initial={false}>
                {messages.map((msg) => {
                  const isUser = msg.direction === 'in';
                  const isConfirmed = Boolean(
                    msg.confirmed ||
                      (msg.proposalId && confirmedProposalIds[msg.proposalId]),
                  );
                  const card: WeChatActionCard | null | undefined =
                    msg.actionCard;

                  return (
                    <motion.div
                      key={msg.id}
                      initial={
                        prefersReducedMotion
                          ? { opacity: 1 }
                          : { opacity: 0, y: 6 }
                      }
                      animate={{ opacity: 1, y: 0 }}
                      transition={
                        prefersReducedMotion
                          ? { duration: 0 }
                          : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }
                      }
                      className={`flex items-start gap-2.5 ${
                        isUser ? 'flex-row-reverse' : 'flex-row'
                      }`}
                    >
                      {/* 头像 */}
                      <span
                        className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] border"
                        style={
                          isUser
                            ? {
                                backgroundColor: 'var(--gr-success-soft)',
                                borderColor: 'var(--gr-success-border)',
                                color: 'var(--gr-success)',
                              }
                            : {
                                backgroundColor: 'var(--gr-accent-soft)',
                                borderColor: 'var(--gr-info-border)',
                                color: 'var(--gr-accent)',
                              }
                        }
                        aria-hidden="true"
                      >
                        {isUser ? (
                          <User className="h-3.5 w-3.5" />
                        ) : (
                          <Bot className="h-3.5 w-3.5" />
                        )}
                      </span>

                      {/* 气泡内容区 */}
                      <div
                        className={`flex max-w-[84%] flex-col gap-1 ${
                          isUser ? 'items-end' : 'items-start'
                        }`}
                      >
                        <div
                          className={`w-full rounded-[12px] border px-3.5 py-2.5 text-[13px] leading-relaxed ${
                            isUser ? 'rounded-tr-[4px]' : 'rounded-tl-[4px]'
                          }`}
                          style={
                            isUser
                              ? {
                                  backgroundColor: 'var(--gr-success-soft)',
                                  borderColor: 'var(--gr-success-border)',
                                  color: 'var(--gr-text)',
                                }
                              : {
                                  backgroundColor: 'var(--gr-surface)',
                                  borderColor: 'var(--gr-border)',
                                  color: 'var(--gr-text)',
                                  boxShadow:
                                    'inset 0 1px 0 var(--gr-focus-rule), var(--gr-shadow-card)',
                                }
                          }
                        >
                          {!isUser && msg.intent ? (
                            <div className="mb-1.5 flex items-center gap-1.5">
                              <span
                                className="inline-flex items-center gap-1 rounded-[var(--gr-r-full)] border px-2 py-0.5 text-[10px] font-medium"
                                style={{
                                  backgroundColor: 'var(--gr-surface-subtle)',
                                  borderColor: 'var(--gr-border)',
                                  color: 'var(--gr-text-secondary)',
                                }}
                              >
                                <Sparkles
                                  className="h-2.5 w-2.5 text-[var(--gr-accent)]"
                                  aria-hidden="true"
                                />
                                <span>{INTENT_LABELS[msg.intent]}</span>
                              </span>
                            </div>
                          ) : null}

                          <p className="whitespace-pre-wrap">{msg.text}</p>

                          {/* 结构化审批卡片 */}
                          {!isUser && card ? (
                            <div
                              className="mt-2.5 overflow-hidden rounded-[10px] border"
                              style={{
                                backgroundColor: 'var(--gr-surface-subtle)',
                                borderColor: isConfirmed
                                  ? 'var(--gr-success-border)'
                                  : 'var(--gr-border-strong)',
                              }}
                            >
                              <div
                                className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2"
                                style={{
                                  backgroundColor: 'var(--gr-surface)',
                                  borderColor: 'var(--gr-border)',
                                }}
                              >
                                <div className="flex items-center gap-1.5">
                                  <ShieldCheck
                                    className="h-3.5 w-3.5 shrink-0"
                                    style={{
                                      color: isConfirmed
                                        ? 'var(--gr-success)'
                                        : 'var(--gr-accent)',
                                    }}
                                    aria-hidden="true"
                                  />
                                  <span className="text-[12.5px] font-semibold text-[var(--gr-text)]">
                                    {card.title}
                                  </span>
                                </div>
                                {msg.proposalId ? (
                                  <span className="gr-v2-mono text-[10.5px] text-[var(--gr-text-muted)]">
                                    {msg.proposalId}
                                  </span>
                                ) : null}
                              </div>

                              <div className="space-y-2.5 px-3 py-2.5">
                                <p className="text-[12px] leading-relaxed text-[var(--gr-text-secondary)]">
                                  {card.summary}
                                </p>

                                {isConfirmed ? (
                                  <div
                                    className="inline-flex items-center gap-1.5 rounded-[8px] border px-2.5 py-1 text-[12px] font-semibold"
                                    style={{
                                      backgroundColor: 'var(--gr-success-soft)',
                                      borderColor: 'var(--gr-success-border)',
                                      color: 'var(--gr-success)',
                                    }}
                                  >
                                    <CheckCircle2
                                      className="h-3.5 w-3.5"
                                      aria-hidden="true"
                                    />
                                    <span>已确认落库</span>
                                  </div>
                                ) : (
                                  <div className="flex flex-wrap items-center gap-2">
                                    <button
                                      type="button"
                                      disabled={sending}
                                      onClick={() =>
                                        void handleSendMessage(
                                          card.confirmPhrase || '确认执行',
                                        )
                                      }
                                      className="inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-[12px] font-semibold transition-opacity hover:opacity-95 disabled:opacity-50"
                                      style={{
                                        backgroundColor: 'var(--gr-accent)',
                                        color: 'var(--gr-on-accent)',
                                        boxShadow:
                                          'inset 0 1px 0 var(--gr-focus-rule), var(--gr-shadow-control)',
                                      }}
                                    >
                                      <Check
                                        className="h-3.5 w-3.5"
                                        aria-hidden="true"
                                      />
                                      <span>
                                        回复「{card.confirmPhrase || '确认执行'}」
                                      </span>
                                    </button>
                                    <span className="text-[11px] text-[var(--gr-text-muted)]">
                                      或手动发送「{card.confirmPhrase || '确认执行'}」
                                    </span>
                                  </div>
                                )}
                              </div>
                            </div>
                          ) : null}

                          {/* 纯确认回执徽章 */}
                          {!isUser && !card && isConfirmed ? (
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              <span
                                className="inline-flex items-center gap-1 rounded-[8px] border px-2 py-0.5 text-[11.5px] font-semibold"
                                style={{
                                  backgroundColor: 'var(--gr-success-soft)',
                                  borderColor: 'var(--gr-success-border)',
                                  color: 'var(--gr-success)',
                                }}
                              >
                                <CheckCircle2
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                <span>已确认落库</span>
                              </span>
                              {msg.proposalId ? (
                                <span className="gr-v2-mono text-[11px] text-[var(--gr-text-muted)]">
                                  提案 {msg.proposalId}
                                </span>
                              ) : null}
                            </div>
                          ) : null}
                        </div>

                        {/* 时间轴与已读状态 */}
                        <div className="flex items-center gap-1.5 px-1 text-[10.5px] text-[var(--gr-text-muted)]">
                          <span className="gr-v2-mono">
                            {formatMessageTime(msg.createdAt)}
                          </span>
                          {isUser ? (
                            <span
                              className="inline-flex items-center gap-0.5"
                              style={{ color: 'var(--gr-success)' }}
                            >
                              <CheckCheck
                                className="h-3 w-3"
                                aria-hidden="true"
                              />
                              <span>已读</span>
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            )}
          </div>
        )}

        {/* 快捷测试指令与双层 AI 输入舱 */}
        <div
          className="border-t border-[var(--gr-border)] p-3"
          style={{ backgroundColor: 'var(--gr-surface)' }}
        >
          <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-[var(--gr-text-muted)]">
              快捷指令：
            </span>
            {QUICK_COMMANDS.map((cmd) => (
              <button
                key={cmd.text}
                type="button"
                disabled={sending}
                onClick={() => void handleSendMessage(cmd.text)}
                className="rounded-[8px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:border-[var(--gr-border-strong)] hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] disabled:opacity-50"
              >
                {cmd.label}
              </button>
            ))}
          </div>

          <form
            onSubmit={handleSubmitForm}
            className="flex items-center gap-2 rounded-[14px] border border-[var(--gr-border-strong)] bg-[var(--gr-surface-subtle)] p-1.5 transition-all focus-within:border-[var(--gr-accent)] focus-within:ring-2 focus-within:ring-[var(--gr-accent-soft)]"
          >
            <input
              type="text"
              value={inputText}
              disabled={sending}
              onChange={(e) => setInputText(e.target.value)}
              aria-label="微信模拟消息输入框"
              placeholder="输入消息，或直接回复「确认执行」落库待审提案..."
              className="min-w-0 flex-1 bg-transparent px-2.5 py-1.5 text-[13px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || !inputText.trim()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-[8px] px-3.5 py-1.5 text-[12.5px] font-semibold transition-opacity hover:opacity-95 disabled:opacity-45"
              style={{
                backgroundColor: 'var(--gr-accent)',
                color: 'var(--gr-on-accent)',
                boxShadow:
                  'inset 0 1px 0 var(--gr-focus-rule), var(--gr-shadow-control)',
              }}
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{sending ? '发送中...' : '发送'}</span>
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
