import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dayjs from 'dayjs';
import {
  ArrowRight,
  BellRing,
  Bot,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  MessageSquare,
  QrCode,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  User,
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { toast } from 'sonner';
import {
  dispatchWeChatHeartbeat,
  emitDataMutated,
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
  isWelcome?: boolean;
  isHeartbeat?: boolean;
  heartbeatAlertCount?: number;
}

type OneClickDemoPhase = 'idle' | 'sending_command' | 'card_received' | 'confirming' | 'done';

const ONE_CLICK_DEMO_COMMAND = '今天只学了30分钟，把后面两天顺延';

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

const HEARTBEAT_QUICK_ACTIONS: ReadonlyArray<{ label: string; command: string }> = [
  { label: '顺延后面两天排期', command: '今天只学了30分钟，把后面两天顺延' },
  { label: '拆成 5 分钟起步', command: '把卡住的任务拆成5分钟微步' },
];

const DEMO_STEPS: ReadonlyArray<{ id: 1 | 2 | 3; label: string }> = [
  { id: 1, label: '1. 发送需求' },
  { id: 2, label: '2. 收到建议卡' },
  { id: 3, label: '3. 确认生效' },
];

const INTENT_LABELS: Record<WeChatSimulateReplyDto['intent'], string> = {
  plan_adjust: '排期调整建议',
  confirm_proposal: '确认生效回执',
  friction_break: '5 分钟起步建议',
  status_query: '进度提醒查询',
};

/** 彻底清除可能从接口返回的 Emoji 与研发术语，确保界面 100% 干净自然人话 */
function sanitizeWeChatCopy(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/\uFE0F/g, '')
    .replace(/Confirm Apply/gi, '确认生效')
    .replace(/\bCAS\b/g, '版本校验')
    .replace(/\bULID\b/g, '编号')
    .replace(/离线高保真微信模拟器/g, '网页对话体验')
    .replace(/高保真本地模拟器模式/g, '网页对话体验模式')
    .replace(/本地模拟器/g, '网页对话体验')
    .replace(/Agent\s*中枢/gi, '个人副脑')
    .replace(/实时接口/g, '在线同步')
    .replace(/本地演示/g, '体验模式')
    .replace(/先审后写/g, '确认后生效')
    .replace(/演示\s*[·•]\s*/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function sanitizeDisplayName(raw?: string | null): string {
  const cleaned = sanitizeWeChatCopy(raw ?? '');
  if (!cleaned || /模拟/.test(cleaned)) {
    return 'GoalRoute 微信助手';
  }
  return cleaned;
}

function createWelcomeBubble(): ChatBubbleItem {
  return {
    id: 'wx_welcome_guide',
    direction: 'out',
    text: '你好，我是你的 GoalRoute 微信助手。你可以直接告诉我今天的进度、把后续排期顺延两天，或者把卡住的任务拆成 5 分钟起步；也可以点击上方「一键体验」或「推送一次主动提醒」感受完整的提醒与确认流程。',
    proposalId: null,
    actionCard: null,
    confirmed: false,
    isWelcome: true,
    createdAt: new Date().toISOString(),
  };
}

function readIsLightTheme(): boolean {
  if (typeof document === 'undefined') return false;
  const root = document.documentElement;
  const body = document.body;
  return (
    root.getAttribute('data-theme') === 'light' ||
    root.classList.contains('light') ||
    body?.getAttribute('data-theme') === 'light' ||
    body?.classList.contains('light') === true
  );
}

function useIsLightTheme(): boolean {
  const [isLight, setIsLight] = useState<boolean>(() => readIsLightTheme());

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const sync = () => setIsLight(readIsLightTheme());
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    });
    if (document.body) {
      observer.observe(document.body, {
        attributes: true,
        attributeFilter: ['class', 'data-theme'],
      });
    }
    return () => observer.disconnect();
  }, []);

  return isLight;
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

function shouldShowTimestampDivider(
  current: ChatBubbleItem,
  previous: ChatBubbleItem | undefined,
): boolean {
  if (!previous) return Boolean(current.createdAt);
  const prevTime = dayjs(previous.createdAt);
  const currTime = dayjs(current.createdAt);
  if (!prevTime.isValid() || !currTime.isValid()) return false;
  return Math.abs(currTime.diff(prevTime, 'minute')) >= 3;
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

function BindQrPlate({ payload }: { payload: string }) {
  const matrix = useMemo(() => generateQrMatrix(payload), [payload]);
  const size = matrix.length;
  const padding = 2;
  const viewSize = size + padding * 2;

  return (
    <div
      className="relative flex h-[136px] w-[136px] shrink-0 items-center justify-center rounded-[12px] border bg-white p-2.5"
      style={{
        borderColor: 'var(--gr-border-strong)',
        boxShadow: 'var(--gr-shadow-card)',
      }}
    >
      <svg
        viewBox={`0 0 ${viewSize} ${viewSize}`}
        role="img"
        aria-label="微信扫码绑定二维码"
        className="h-full w-full"
        shapeRendering="crispEdges"
      >
        <rect x={0} y={0} width={viewSize} height={viewSize} fill="#FFFFFF" />
        {matrix.map((row, rIdx) =>
          row.map((filled, cIdx) =>
            filled ? (
              <rect
                key={`${rIdx}-${cIdx}`}
                x={cIdx + padding}
                y={rIdx + padding}
                width={1}
                height={1}
                fill="#111827"
              />
            ) : null,
          ),
        )}
      </svg>
    </div>
  );
}

function getDemoStepState(
  phase: OneClickDemoPhase,
  stepId: 1 | 2 | 3,
): 'idle' | 'active' | 'done' {
  if (phase === 'idle') return 'idle';
  if (phase === 'done') return 'done';
  if (phase === 'sending_command') {
    return stepId === 1 ? 'active' : 'idle';
  }
  if (phase === 'card_received') {
    if (stepId === 1) return 'done';
    if (stepId === 2) return 'active';
    return 'idle';
  }
  if (stepId <= 2) return 'done';
  return 'active';
}

function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function sanitizeCard(card?: WeChatActionCard | null): WeChatActionCard | null {
  if (!card) return null;
  return {
    title: sanitizeWeChatCopy(card.title),
    summary: sanitizeWeChatCopy(card.summary),
    confirmPhrase: sanitizeWeChatCopy(card.confirmPhrase) || '确认执行',
  };
}

export function WeChatAgentDrawer({
  goalId = null,
  onProposalConfirmed,
}: WeChatAgentDrawerProps) {
  const prefersReducedMotion = useReducedMotion();
  const isLightTheme = useIsLightTheme();
  const xrayMode = useXrayMode();

  const [statusData, setStatusData] = useState<WeChatStatusDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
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
  const [heartbeatBusy, setHeartbeatBusy] = useState(false);
  const [demoPhase, setDemoPhase] = useState<OneClickDemoPhase>('idle');

  const localMsgSeq = useRef(0);
  const messageListRef = useRef<HTMLDivElement | null>(null);
  const unmountedRef = useRef(false);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
    };
  }, []);

  const mergeServerMessages = useCallback(
    (incoming: WeChatMessageDto[], existing: ChatBubbleItem[]): ChatBubbleItem[] => {
      const cardByProposal = new Map<string, WeChatActionCard>();
      const intentByProposal = new Map<string, WeChatSimulateReplyDto['intent']>();
      for (const oldMsg of existing) {
        if (oldMsg.proposalId) {
          if (oldMsg.actionCard) cardByProposal.set(oldMsg.proposalId, oldMsg.actionCard);
          if (oldMsg.intent) intentByProposal.set(oldMsg.proposalId, oldMsg.intent);
        }
      }

      if (incoming.length === 0) {
        return existing.length > 0 ? existing : [createWelcomeBubble()];
      }

      return incoming.map((msg) => ({
        ...msg,
        text: sanitizeWeChatCopy(msg.text),
        actionCard: sanitizeCard(
          msg.actionCard ??
            (msg.proposalId && msg.direction === 'out' && !msg.confirmed
              ? (cardByProposal.get(msg.proposalId) ?? null)
              : null),
        ),
        intent: msg.proposalId ? intentByProposal.get(msg.proposalId) : undefined,
      }));
    },
    [],
  );

  const loadInitialStatus = useCallback(
    async (isManualRefresh = false) => {
      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setErrorText(null);
      try {
        const res = await getWeChatStatus();
        if (unmountedRef.current) return;
        setStatusData(res.data);
        setMode(res.data.mode);
        setMessages((prev) =>
          mergeServerMessages(res.data.recentMessages ?? [], prev),
        );
        const alreadyConfirmed: Record<string, boolean> = {};
        for (const msg of res.data.recentMessages ?? []) {
          if (msg.proposalId && msg.confirmed) {
            alreadyConfirmed[msg.proposalId] = true;
          }
        }
        setConfirmedProposalIds((prev) => ({ ...prev, ...alreadyConfirmed }));
        if (isManualRefresh) {
          toast.success('已刷新微信助手对话与连接状态');
        }
      } catch {
        if (unmountedRef.current) return;
        setErrorText('微信助手状态加载失败，请稍后重试。');
      } finally {
        if (!unmountedRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [mergeServerMessages],
  );

  useEffect(() => {
    void loadInitialStatus(false);
  }, [loadInitialStatus]);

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
        if (unmountedRef.current) return;
        setBindCode(res.data);
        setSecondsLeft(Math.max(0, res.data.expiresInSec));
        setStatusData((prev) =>
          prev
            ? {
                ...prev,
                mode: res.data.mode,
                status: res.data.status,
                qrUrl:
                  res.data.mode === 'ILINK' ? (res.data.qrPayload || null) : null,
                lastActiveAt: new Date().toISOString(),
              }
            : {
                mode: res.data.mode,
                status: res.data.status,
                displayName: 'GoalRoute 微信助手',
                qrUrl:
                  res.data.mode === 'ILINK' ? (res.data.qrPayload || null) : null,
                lastActiveAt: new Date().toISOString(),
                recentMessages: [],
              },
        );
        if (notify) {
          toast.success(
            targetMode === 'ILINK'
              ? '已刷新微信扫码绑定二维码'
              : '已切换至网页对话体验',
          );
        }
      } catch {
        toast.error('获取微信绑定二维码失败，请重试');
      } finally {
        if (!unmountedRef.current) {
          setBindingBusy(false);
        }
      }
    },
    [],
  );

  const latestPendingProposalId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (m.proposalId && !m.confirmed && !confirmedProposalIds[m.proposalId]) {
        return m.proposalId;
      }
    }
    return null;
  }, [messages, confirmedProposalIds]);

  const dispatchWeChatMessage = useCallback(
    async (
      rawText: string,
      fallbackPendingId?: string | null,
    ): Promise<WeChatSimulateReplyDto | null> => {
      const trimmed = rawText.trim();
      if (!trimmed) return null;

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

      const res = await sendWeChatSimulation(trimmed, goalId);
      if (unmountedRef.current) return null;

      const reply = res.data;

      localMsgSeq.current += 1;
      const agentMsg: ChatBubbleItem = {
        id: `local_out_${localMsgSeq.current}_${Date.now()}`,
        direction: 'out',
        text: sanitizeWeChatCopy(reply.replyText),
        proposalId: reply.proposalId,
        actionCard: sanitizeCard(reply.actionCard),
        confirmed: reply.confirmed,
        intent: reply.intent,
        createdAt: new Date().toISOString(),
      };

      const resolvedProposalId = reply.confirmed
        ? (reply.proposalId ?? fallbackPendingId ?? latestPendingProposalId)
        : null;

      setMessages((prev) => {
        const updated = resolvedProposalId
          ? prev.map((m) =>
              m.proposalId === resolvedProposalId ? { ...m, confirmed: true } : m,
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
          toast.success('排期调整已确认生效，相关视图已同步刷新');
          onProposalConfirmed?.(resolvedProposalId);
        } else {
          toast.success('调整已确认生效');
        }
        emitDataMutated();
      }

      if (res.source === 'api') {
        void getWeChatStatus()
          .then((statusRes) => {
            if (unmountedRef.current) return;
            setStatusData((prev) =>
              prev
                ? {
                    ...prev,
                    status: statusRes.data.status,
                    displayName: statusRes.data.displayName,
                    lastActiveAt: statusRes.data.lastActiveAt ?? prev.lastActiveAt,
                  }
                : statusRes.data,
            );
          })
          .catch(() => {
            // 静默忽略后台元信息同步异常
          });
      }

      return reply;
    },
    [goalId, latestPendingProposalId, onProposalConfirmed],
  );

  const demoRunning =
    demoPhase === 'sending_command' ||
    demoPhase === 'card_received' ||
    demoPhase === 'confirming';

  const handleSendMessage = useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed || sending || demoRunning) return;

      setSending(true);
      setInputText('');
      try {
        await dispatchWeChatMessage(trimmed);
      } catch {
        toast.error('发送微信消息失败，请重试');
      } finally {
        if (!unmountedRef.current) {
          setSending(false);
        }
      }
    },
    [demoRunning, dispatchWeChatMessage, sending],
  );

  const handleTriggerHeartbeat = useCallback(async () => {
    if (heartbeatBusy || demoRunning || sending) return;
    setHeartbeatBusy(true);
    try {
      const res = await dispatchWeChatHeartbeat();
      if (unmountedRef.current) return;

      localMsgSeq.current += 1;
      const incoming = res.data.wechatMessage;
      const bubbleText =
        sanitizeWeChatCopy(incoming?.text ?? '') ||
        sanitizeWeChatCopy(res.data.brief ?? '') ||
        '今日节奏平稳，暂无新增高风险提醒。';

      const heartbeatMsg: ChatBubbleItem = {
        id: `wx_hb_${localMsgSeq.current}_${Date.now()}`,
        direction: 'out',
        text: bubbleText,
        proposalId: incoming?.proposalId ?? null,
        actionCard: sanitizeCard(incoming?.actionCard),
        confirmed: Boolean(incoming?.confirmed),
        isHeartbeat: true,
        heartbeatAlertCount: res.data.alertCount,
        createdAt: incoming?.createdAt || new Date().toISOString(),
      };

      setMessages((prev) => [...prev, heartbeatMsg]);
      setStatusData((prev) =>
        prev ? { ...prev, lastActiveAt: new Date().toISOString() } : prev,
      );

      toast.success(
        res.data.alertCount > 0
          ? `已推送主动提醒（发现 ${res.data.alertCount} 条需留意事项）`
          : '已推送主动提醒简报至微信对话',
      );
    } catch {
      toast.error('推送主动提醒失败，请稍后重试');
    } finally {
      if (!unmountedRef.current) {
        setHeartbeatBusy(false);
      }
    }
  }, [demoRunning, heartbeatBusy, sending]);

  const handleRunOneClickDemo = useCallback(async () => {
    if (demoRunning || sending || heartbeatBusy) return;

    if (mode !== 'SIMULATOR') {
      setMode('SIMULATOR');
    }

    setSending(true);
    setDemoPhase('sending_command');

    try {
      const firstReply = await dispatchWeChatMessage(ONE_CLICK_DEMO_COMMAND);
      if (unmountedRef.current) return;

      if (!firstReply) {
        setDemoPhase('idle');
        return;
      }

      if (!firstReply.actionCard && !firstReply.proposalId) {
        setDemoPhase('idle');
        toast.info('已完成消息发送体验');
        return;
      }

      setDemoPhase('card_received');
      await delayMs(prefersReducedMotion ? 16 : 420);
      if (unmountedRef.current) return;

      setDemoPhase('confirming');
      const confirmPhrase =
        sanitizeWeChatCopy(firstReply.actionCard?.confirmPhrase ?? '') || '确认执行';
      const confirmReply = await dispatchWeChatMessage(
        confirmPhrase,
        firstReply.proposalId,
      );
      if (unmountedRef.current) return;

      if (confirmReply?.confirmed) {
        setDemoPhase('done');
      } else {
        setDemoPhase('idle');
      }
    } catch {
      if (!unmountedRef.current) {
        setDemoPhase('idle');
        toast.error('一键体验执行失败，请重试');
      }
    } finally {
      if (!unmountedRef.current) {
        setSending(false);
      }
    }
  }, [
    demoRunning,
    dispatchWeChatMessage,
    heartbeatBusy,
    mode,
    prefersReducedMotion,
    sending,
  ]);

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    void handleSendMessage(inputText);
  };

  const displayName = sanitizeDisplayName(statusData?.displayName);
  const qrPayload =
    (bindCode?.qrPayload && bindCode.qrPayload.trim()) ||
    statusData?.qrUrl ||
    'ilink://goalroute.local/bind?nonce=preview';
  const bindNote =
    sanitizeWeChatCopy(bindCode?.note ?? '') ||
    '使用手机微信扫一扫即可完成绑定；若暂未配置个人微信通道，可随时切回「网页对话体验」感受完整沟通与确认流程。';

  const displayedMessages = useMemo(() => {
    if (messages.length > 0) return messages;
    if (loading) return [];
    return [createWelcomeBubble()];
  }, [loading, messages]);

  // Midnight Atelier 暗夜 & Editorial Warm Ivory 暖瓷浅色双模验证配色（均 >= 7:1 对比度）
  const wechatPalette = useMemo(
    () =>
      isLightTheme
        ? {
            canvasBg: '#F3EFE9',
            headerBg: '#FFFFFF',
            userBubbleBg: '#DDF2E5',
            userBubbleBorder: '#A7DFBE',
            userBubbleInk: '#132A1E',
            agentBubbleBg: '#FFFFFF',
            agentBubbleBorder: 'rgba(24, 23, 22, 0.12)',
            agentBubbleShadow: '0 1px 2px rgba(24, 23, 22, 0.05)',
            timePillBg: '#E9E4DC',
            timePillInk: '#4B4843',
            userAvatarBg: '#046C4E',
            userAvatarInk: '#FFFFFF',
          }
        : {
            canvasBg: '#0F1219',
            headerBg: '#141822',
            userBubbleBg: '#174D3B',
            userBubbleBorder: 'rgba(52, 211, 153, 0.36)',
            userBubbleInk: '#F4F6FA',
            agentBubbleBg: '#1C2130',
            agentBubbleBorder: 'rgba(226, 232, 240, 0.16)',
            agentBubbleShadow: '0 1px 2px rgba(0, 0, 0, 0.28)',
            timePillBg: '#141822',
            timePillInk: '#8E99AD',
            userAvatarBg: '#174D3B',
            userAvatarInk: '#F4F6FA',
          },
    [isLightTheme],
  );

  return (
    <section
      aria-label="微信助手"
      className="flex flex-col space-y-5 text-[var(--gr-text)]"
    >
      {/* 清爽平铺顶栏 */}
      <div className="space-y-4 border-b border-[var(--gr-border)] pb-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <MessageSquare
                className="h-4 w-4 shrink-0 text-[var(--gr-emerald)]"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <h3 className="text-[18px] font-semibold tracking-[-0.02em] text-[var(--gr-text)]">
                微信助手
              </h3>
            </div>
            <p className="text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)]">
              像和私人助理发微信一样汇报进度、微调排期或接收主动提醒，每次计划改动都会先发建议卡请你确认。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* 双模式自然人话切换 */}
            <div
              role="tablist"
              aria-label="微信使用方式切换"
              className="inline-flex items-center gap-1 rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'SIMULATOR'}
                disabled={bindingBusy || demoRunning}
                onClick={() => void handleRequestBindCode('SIMULATOR', false)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border px-3 py-1.5 text-[13px] font-medium transition-all active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
                style={{
                  backgroundColor:
                    mode === 'SIMULATOR' ? 'var(--bg-surface)' : 'transparent',
                  borderColor:
                    mode === 'SIMULATOR' ? 'var(--gr-border-strong)' : 'transparent',
                  color:
                    mode === 'SIMULATOR' ? 'var(--gr-text)' : 'var(--gr-text-secondary)',
                  boxShadow:
                    mode === 'SIMULATOR' ? 'var(--gr-shadow-card)' : 'none',
                }}
              >
                <Smartphone className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                <span>网页对话体验</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={mode === 'ILINK'}
                disabled={bindingBusy || demoRunning}
                onClick={() => void handleRequestBindCode('ILINK', false)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border px-3 py-1.5 text-[13px] font-medium transition-all active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
                style={{
                  backgroundColor:
                    mode === 'ILINK' ? 'var(--bg-surface)' : 'transparent',
                  borderColor:
                    mode === 'ILINK' ? 'var(--gr-border-strong)' : 'transparent',
                  color:
                    mode === 'ILINK' ? 'var(--gr-text)' : 'var(--gr-text-secondary)',
                  boxShadow: mode === 'ILINK' ? 'var(--gr-shadow-card)' : 'none',
                }}
              >
                <QrCode className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                <span>微信扫码绑定</span>
              </button>
            </div>

            <button
              type="button"
              aria-label="刷新微信助手状态"
              disabled={refreshing || loading || demoRunning}
              onClick={() => void loadInitialStatus(true)}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] px-3 text-[13px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing && !prefersReducedMotion ? 'animate-spin' : ''}`}
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span>刷新</span>
            </button>
          </div>
        </div>

        {/* 仅扫码绑定模式展开纯白静区二维码 */}
        <AnimatePresence initial={false}>
          {mode === 'ILINK' ? (
            <motion.div
              key="wechat-mode-ilink"
              initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }
              }
              className="flex flex-col gap-4 rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-4 sm:flex-row sm:items-center"
            >
              <BindQrPlate payload={qrPayload} />

              <div className="min-w-0 flex-1 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="inline-flex items-center gap-1.5 rounded-[9999px] border px-2.5 py-0.5 text-[13px] font-medium"
                    style={{
                      backgroundColor: 'var(--gr-emerald-soft)',
                      borderColor: 'var(--gr-emerald-border)',
                      color: 'var(--gr-emerald)',
                    }}
                  >
                    <QrCode className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                    <span>
                      {statusData?.status === 'BOUND'
                        ? '微信已绑定'
                        : '等待手机微信扫码'}
                    </span>
                  </span>

                  <span
                    className="gr-v2-mono gr-nums inline-flex items-center gap-1.5 rounded-[9999px] border px-2.5 py-0.5 text-[13px] font-medium"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--gr-border)',
                      color:
                        secondsLeft > 0 ? 'var(--gr-text)' : 'var(--gr-danger)',
                    }}
                  >
                    <Clock className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                    <span>
                      {secondsLeft > 0
                        ? `有效期 ${formatCountdown(secondsLeft)}`
                        : '二维码已过期'}
                    </span>
                  </span>
                </div>

                <p className="text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)]">
                  {bindNote}
                </p>

                <div className="flex flex-wrap items-center gap-2.5">
                  {xrayMode ? (
                    <code className="gr-v2-mono max-w-full truncate rounded-[7px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[13px] text-[var(--gr-text-muted)]">
                      {qrPayload}
                    </code>
                  ) : null}
                  <button
                    type="button"
                    disabled={bindingBusy}
                    onClick={() => void handleRequestBindCode('ILINK', true)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[13px] font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--gr-surface-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                    <span>刷新二维码</span>
                  </button>
                </div>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>

        {xrayMode ? (
          <div
            data-testid="wechat-xray-bar"
            className="gr-v2-mono flex flex-wrap items-center gap-3 text-[13px] text-[var(--gr-text-muted)]"
          >
            <span>channel={mode}</span>
            <span>status={statusData?.status ?? 'UNBOUND'}</span>
            <span>heartbeat=POST /api/v1/channels/heartbeat/dispatch</span>
          </div>
        ) : null}
      </div>

      {/* 单层个人微信交互对话窗 */}
      <div className="flex flex-col overflow-hidden rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)]">
        {/* 微信顶栏 */}
        <div
          className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--gr-border)] px-4 py-3"
          style={{ backgroundColor: wechatPalette.headerBg }}
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className="flex h-7 w-7 items-center justify-center rounded-[8px] border"
              style={{
                backgroundColor: 'var(--gr-emerald-soft)',
                borderColor: 'var(--gr-emerald-border)',
                color: 'var(--gr-emerald)',
              }}
            >
              <Bot className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            </span>
            <span className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
              {displayName}
            </span>
            <span
              className="inline-flex items-center gap-1.5 rounded-[9999px] border px-2.5 py-0.5 text-[13px] font-medium"
              style={{
                backgroundColor: 'var(--gr-emerald-soft)',
                borderColor: 'var(--gr-emerald-border)',
                color: 'var(--gr-emerald)',
              }}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: 'var(--gr-emerald)' }}
                aria-hidden="true"
              />
              <span>
                {mode === 'SIMULATOR'
                  ? '对话体验就绪'
                  : statusData?.status === 'BOUND'
                    ? '微信已绑定'
                    : '扫码连接模式'}
              </span>
            </span>
            {statusData?.lastActiveAt ? (
              <span className="gr-v2-mono gr-nums hidden text-[13px] text-[var(--gr-text-muted)] sm:inline">
                最近活跃 {formatMessageTime(statusData.lastActiveAt)}
              </span>
            ) : null}
          </div>

          <span className="hidden items-center gap-1.5 text-[13px] font-medium text-[var(--gr-text-secondary)] md:inline-flex">
            <Lock className="h-3.5 w-3.5 text-[var(--gr-emerald)]" strokeWidth={1.5} aria-hidden="true" />
            <span>回复「确认执行」才改动计划</span>
          </span>
        </div>

        {/* 快捷操作栏：一键体验 + 主动提醒 + 3 步状态 */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--gr-border)] bg-[var(--bg-surface)] px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={demoRunning || sending || heartbeatBusy}
              onClick={() => void handleRunOneClickDemo()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--gr-cta-bg)] px-3.5 py-2 text-[13px] font-semibold text-[var(--gr-cta-fg)] transition-colors hover:bg-[var(--gr-cta-bg-hover)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {demoRunning ? (
                <Loader2
                  className={`h-4 w-4 ${!prefersReducedMotion ? 'animate-spin' : ''}`}
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              ) : (
                <Zap className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              )}
              <span>
                {demoRunning
                  ? '正在体验确认闭环...'
                  : '一键体验：发消息 → 收建议卡 → 确认生效'}
              </span>
            </button>

            <button
              type="button"
              disabled={heartbeatBusy || demoRunning || sending}
              onClick={() => void handleTriggerHeartbeat()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2 text-[13px] font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--gr-surface-hover)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {heartbeatBusy ? (
                <Loader2
                  className={`h-4 w-4 ${!prefersReducedMotion ? 'animate-spin' : ''}`}
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              ) : (
                <BellRing className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              )}
              <span>
                {heartbeatBusy ? '正在推送提醒...' : '推送一次主动提醒'}
              </span>
            </button>
          </div>

          {/* 3 步状态指示条 */}
          <ol
            aria-label="一键体验 3 步流程状态"
            className="flex flex-wrap items-center gap-1.5"
          >
            {DEMO_STEPS.map((step, idx) => {
              const state = getDemoStepState(demoPhase, step.id);
              const isDone = state === 'done';
              const isActive = state === 'active';
              return (
                <li key={step.id} className="inline-flex items-center gap-1.5">
                  <span
                    data-step-state={state}
                    className="gr-nums inline-flex items-center gap-1.5 rounded-[9999px] border px-2.5 py-0.5 text-[13px] font-medium transition-colors"
                    style={
                      isDone
                        ? {
                            backgroundColor: 'var(--gr-emerald-soft)',
                            borderColor: 'var(--gr-emerald-border)',
                            color: 'var(--gr-emerald)',
                          }
                        : isActive
                          ? {
                              backgroundColor: 'var(--gr-accent-soft)',
                              borderColor: 'var(--gr-accent-border)',
                              color: 'var(--gr-accent-text)',
                            }
                          : {
                              backgroundColor: 'var(--bg-elevated)',
                              borderColor: 'var(--gr-border)',
                              color: 'var(--gr-text-secondary)',
                            }
                    }
                  >
                    {isDone ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                    ) : isActive ? (
                      <Loader2
                        className={`h-3.5 w-3.5 shrink-0 ${!prefersReducedMotion ? 'animate-spin' : ''}`}
                        strokeWidth={1.5}
                        aria-hidden="true"
                      />
                    ) : (
                      <span
                        className="h-1.5 w-1.5 rounded-full bg-[var(--gr-text-muted)]"
                        aria-hidden="true"
                      />
                    )}
                    <span>{step.label}</span>
                  </span>
                  {idx < DEMO_STEPS.length - 1 ? (
                    <ArrowRight
                      className="h-3.5 w-3.5 text-[var(--gr-text-muted)]"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                  ) : null}
                </li>
              );
            })}
          </ol>
        </div>

        {/* 微信消息流主体 */}
        {errorText ? (
          <div
            role="alert"
            className="m-4 flex items-center justify-between gap-3 rounded-[10px] border px-4 py-3 text-[14px]"
            style={{
              backgroundColor: 'var(--gr-danger-soft)',
              borderColor: 'var(--gr-danger-border)',
              color: 'var(--gr-danger)',
            }}
          >
            <span>{errorText}</span>
            <button
              type="button"
              onClick={() => void loadInitialStatus(false)}
              className="cursor-pointer rounded-[8px] border border-[var(--gr-danger-border)] bg-[var(--bg-surface)] px-3 py-1 text-[13px] font-medium text-[var(--gr-text)]"
            >
              重新加载
            </button>
          </div>
        ) : (
          <div
            ref={messageListRef}
            role="log"
            aria-label="微信助手对话消息流"
            aria-live="polite"
            className="gr-v2-scroll flex h-[380px] flex-col gap-4 overflow-y-auto px-4 py-4"
            style={{ backgroundColor: wechatPalette.canvasBg }}
          >
            {loading && messages.length === 0 ? (
              <div className="space-y-3" aria-busy="true">
                <div
                  className="h-16 w-3/4 animate-pulse rounded-[10px]"
                  style={{ backgroundColor: 'var(--bg-surface)' }}
                />
                <div
                  className="ml-auto h-12 w-1/2 animate-pulse rounded-[10px]"
                  style={{ backgroundColor: 'var(--bg-surface)' }}
                />
              </div>
            ) : (
              <AnimatePresence initial={false}>
                {displayedMessages.map((msg, msgIdx) => {
                  const isUser = msg.direction === 'in';
                  const isConfirmed = Boolean(
                    msg.confirmed ||
                      (msg.proposalId && confirmedProposalIds[msg.proposalId]),
                  );
                  const card: WeChatActionCard | null | undefined =
                    msg.actionCard;
                  const showTimeDivider = shouldShowTimestampDivider(
                    msg,
                    msgIdx > 0 ? displayedMessages[msgIdx - 1] : undefined,
                  );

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
                      className="flex flex-col gap-2.5"
                    >
                      {showTimeDivider ? (
                        <div className="flex justify-center">
                          <span
                            className="gr-v2-mono gr-nums rounded-[6px] px-2.5 py-0.5 text-[13px] font-medium"
                            style={{
                              backgroundColor: wechatPalette.timePillBg,
                              color: wechatPalette.timePillInk,
                            }}
                          >
                            {formatMessageTime(msg.createdAt)}
                          </span>
                        </div>
                      ) : null}

                      <div
                        className={`flex items-start gap-2.5 ${
                          isUser ? 'flex-row-reverse' : 'flex-row'
                        }`}
                      >
                        <span
                          className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] border"
                          style={
                            isUser
                              ? {
                                  backgroundColor: wechatPalette.userAvatarBg,
                                  borderColor: 'transparent',
                                  color: wechatPalette.userAvatarInk,
                                }
                              : {
                                  backgroundColor: 'var(--bg-surface)',
                                  borderColor: 'var(--gr-border-strong)',
                                  color: 'var(--gr-emerald)',
                                }
                          }
                          aria-hidden="true"
                        >
                          {isUser ? (
                            <User className="h-4 w-4" strokeWidth={1.5} />
                          ) : (
                            <Bot className="h-4 w-4" strokeWidth={1.5} />
                          )}
                        </span>

                        <div
                          className={`flex max-w-[84%] flex-col gap-1.5 ${
                            isUser ? 'items-end' : 'items-start'
                          }`}
                        >
                          <div className="relative max-w-full">
                            <span
                              aria-hidden="true"
                              className={`pointer-events-none absolute top-[12px] h-2.5 w-2.5 rotate-45 ${
                                isUser
                                  ? '-right-[5px] border-r border-t'
                                  : '-left-[5px] border-b border-l'
                              }`}
                              style={
                                isUser
                                  ? {
                                      backgroundColor: wechatPalette.userBubbleBg,
                                      borderColor: wechatPalette.userBubbleBorder,
                                    }
                                  : {
                                      backgroundColor: wechatPalette.agentBubbleBg,
                                      borderColor: wechatPalette.agentBubbleBorder,
                                    }
                              }
                            />

                            <div
                              className="relative rounded-[10px] border px-4 py-3 text-[14.5px] leading-[1.65]"
                              style={
                                isUser
                                  ? {
                                      backgroundColor: wechatPalette.userBubbleBg,
                                      borderColor: wechatPalette.userBubbleBorder,
                                      color: wechatPalette.userBubbleInk,
                                    }
                                  : {
                                      backgroundColor: wechatPalette.agentBubbleBg,
                                      borderColor: wechatPalette.agentBubbleBorder,
                                      color: 'var(--gr-text)',
                                      boxShadow: wechatPalette.agentBubbleShadow,
                                    }
                              }
                            >
                              {!isUser && msg.isHeartbeat ? (
                                <div className="mb-2 flex flex-wrap items-center gap-2">
                                  <span
                                    className="inline-flex items-center gap-1 rounded-[9999px] border px-2.5 py-0.5 text-[13px] font-semibold"
                                    style={{
                                      backgroundColor: 'var(--gr-amber-soft)',
                                      borderColor: 'var(--gr-amber-border)',
                                      color: 'var(--gr-amber)',
                                    }}
                                  >
                                    <BellRing
                                      className="h-3.5 w-3.5"
                                      strokeWidth={1.5}
                                      aria-hidden="true"
                                    />
                                    <span>主动提醒</span>
                                  </span>
                                  {typeof msg.heartbeatAlertCount === 'number' ? (
                                    <span className="gr-v2-nums text-[13px] font-medium text-[var(--gr-text-secondary)]">
                                      {msg.heartbeatAlertCount > 0
                                        ? `${msg.heartbeatAlertCount} 条待留意事项`
                                        : '当前节奏平稳'}
                                    </span>
                                  ) : null}
                                </div>
                              ) : null}

                              {!isUser && msg.isWelcome ? (
                                <div className="mb-1.5 flex items-center gap-1.5">
                                  <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--gr-text-secondary)]">
                                    <Sparkles
                                      className="h-3.5 w-3.5 text-[var(--gr-emerald)]"
                                      strokeWidth={1.5}
                                      aria-hidden="true"
                                    />
                                    <span>助手欢迎指引</span>
                                  </span>
                                </div>
                              ) : null}

                              {!isUser && msg.intent ? (
                                <div className="mb-2 flex items-center gap-1.5">
                                  <span className="inline-flex items-center gap-1.5 rounded-[9999px] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[13px] font-medium text-[var(--gr-text-secondary)]">
                                    <span>{INTENT_LABELS[msg.intent]}</span>
                                  </span>
                                </div>
                              ) : null}

                              <p className="whitespace-pre-wrap">{msg.text}</p>

                              {!isUser && msg.isHeartbeat && !card ? (
                                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--gr-border)] pt-2.5">
                                  {HEARTBEAT_QUICK_ACTIONS.map((act) => (
                                    <button
                                      key={act.label}
                                      type="button"
                                      disabled={sending || demoRunning}
                                      onClick={() =>
                                        void handleSendMessage(act.command)
                                      }
                                      className="cursor-pointer rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[13px] font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--gr-surface-hover)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                                    >
                                      {act.label}
                                    </button>
                                  ))}
                                </div>
                              ) : null}

                              {!isUser && card ? (
                                <div
                                  className="mt-3 overflow-hidden rounded-[10px] border"
                                  style={{
                                    backgroundColor: 'var(--bg-surface)',
                                    borderColor: isConfirmed
                                      ? 'var(--gr-emerald-border)'
                                      : 'var(--gr-border-strong)',
                                  }}
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gr-border)] px-3.5 py-2.5">
                                    <div className="flex items-center gap-2">
                                      <ShieldCheck
                                        className="h-4 w-4 shrink-0 text-[var(--gr-emerald)]"
                                        strokeWidth={1.5}
                                        aria-hidden="true"
                                      />
                                      <span className="text-[14.5px] font-semibold text-[var(--gr-text)]">
                                        {card.title}
                                      </span>
                                    </div>
                                    {xrayMode && msg.proposalId ? (
                                      <span className="gr-v2-mono gr-nums text-[13px] text-[var(--gr-text-muted)]">
                                        {msg.proposalId}
                                      </span>
                                    ) : null}
                                  </div>

                                  <div className="space-y-3 px-3.5 py-3">
                                    <p className="text-[14px] leading-[1.65] text-[var(--gr-text-secondary)]">
                                      {card.summary}
                                    </p>

                                    {isConfirmed ? (
                                      <div
                                        className="inline-flex items-center gap-1.5 rounded-[8px] border px-3 py-1.5 text-[13px] font-semibold"
                                        style={{
                                          backgroundColor: 'var(--gr-emerald-soft)',
                                          borderColor: 'var(--gr-emerald-border)',
                                          color: 'var(--gr-emerald)',
                                        }}
                                      >
                                        <CheckCircle2
                                          className="h-4 w-4"
                                          strokeWidth={1.5}
                                          aria-hidden="true"
                                        />
                                        <span>已确认生效</span>
                                      </div>
                                    ) : (
                                      <div className="flex flex-wrap items-center gap-2.5">
                                        <button
                                          type="button"
                                          disabled={sending || demoRunning}
                                          onClick={() =>
                                            void handleSendMessage(
                                              card.confirmPhrase || '确认执行',
                                            )
                                          }
                                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--gr-cta-bg)] px-3.5 py-1.5 text-[13px] font-semibold text-[var(--gr-cta-fg)] transition-colors hover:bg-[var(--gr-cta-bg-hover)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                                        >
                                          <Check
                                            className="h-4 w-4"
                                            strokeWidth={1.75}
                                            aria-hidden="true"
                                          />
                                          <span>
                                            回复「{card.confirmPhrase || '确认执行'}」
                                          </span>
                                        </button>
                                        <span className="text-[13px] text-[var(--gr-text-muted)]">
                                          或手动发送「{card.confirmPhrase || '确认执行'}」
                                        </span>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              ) : null}

                              {!isUser && !card && isConfirmed ? (
                                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                                  <span
                                    className="inline-flex items-center gap-1.5 rounded-[8px] border px-2.5 py-1 text-[13px] font-semibold"
                                    style={{
                                      backgroundColor: 'var(--gr-emerald-soft)',
                                      borderColor: 'var(--gr-emerald-border)',
                                      color: 'var(--gr-emerald)',
                                    }}
                                  >
                                    <CheckCircle2
                                      className="h-4 w-4"
                                      strokeWidth={1.5}
                                      aria-hidden="true"
                                    />
                                    <span>已确认生效</span>
                                  </span>
                                  {xrayMode && msg.proposalId ? (
                                    <span className="gr-v2-mono gr-nums text-[13px] text-[var(--gr-text-muted)]">
                                      建议 {msg.proposalId}
                                    </span>
                                  ) : null}
                                </div>
                              ) : null}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 px-1 text-[13px] text-[var(--gr-text-muted)]">
                            <span className="gr-v2-mono gr-nums">
                              {formatMessageTime(msg.createdAt)}
                            </span>
                            {isUser ? (
                              <span
                                className="inline-flex items-center gap-1"
                                style={{ color: 'var(--gr-emerald)' }}
                              >
                                <CheckCheck
                                  className="h-3.5 w-3.5"
                                  strokeWidth={1.5}
                                  aria-hidden="true"
                                />
                                <span>已读</span>
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            )}
          </div>
        )}

        {/* 快捷指令与输入舱 */}
        <div className="border-t border-[var(--gr-border)] bg-[var(--bg-surface)] p-4">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="text-[13px] font-medium text-[var(--gr-text-muted)]">
              快捷消息：
            </span>
            {QUICK_COMMANDS.map((cmd) => (
              <button
                key={cmd.text}
                type="button"
                disabled={sending || demoRunning}
                onClick={() => void handleSendMessage(cmd.text)}
                className="cursor-pointer rounded-[9999px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-3 py-1 text-[13px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:border-[var(--gr-border-strong)] hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {cmd.label}
              </button>
            ))}
          </div>

          <form
            onSubmit={handleSubmitForm}
            className="flex items-center gap-2 rounded-[10px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] p-1.5 transition-all focus-within:border-[var(--gr-emerald-border)] focus-within:ring-2 focus-within:ring-[var(--gr-emerald-soft)]"
          >
            <input
              type="text"
              value={inputText}
              disabled={sending || demoRunning}
              onChange={(e) => setInputText(e.target.value)}
              aria-label="微信对话输入框"
              placeholder="输入消息，或直接回复「确认执行」让待确认建议生效..."
              className="min-w-0 flex-1 bg-transparent px-3 py-2 text-[14.5px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || demoRunning || !inputText.trim()}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--gr-cta-bg)] px-4 py-2 text-[13.5px] font-semibold text-[var(--gr-cta-fg)] transition-colors hover:bg-[var(--gr-cta-bg-hover)] active:scale-[0.98] disabled:cursor-not-allowed disabled:border disabled:border-[var(--gr-border-strong)] disabled:bg-[var(--bg-surface)] disabled:text-[var(--gr-text-secondary)]"
            >
              <Send className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              <span>{sending ? '发送中...' : '发送'}</span>
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
