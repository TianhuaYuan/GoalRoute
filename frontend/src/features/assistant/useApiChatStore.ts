import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import * as api from '../../api/client';
import { queryKeys } from '../../shared/api/queryKeys';
import { parseV2Action, toV2ChatMessages } from './chatActions';
import { initialState, type ChatState } from './agui/chatState';
import { dispatchDataMutated } from './agui/mutationSync';
import { streamReply } from './agui/streamReply';
import type { GoalRouteWhiteboxEvent } from './agui/wsClient';
import type { V2ChatSession, V2InlineActionCard } from '../workspace/demoData';

/**
 * 规划助手会话：列表、详情、新建、发送与请求回复。
 * 发送分两步——先追加用户消息，再对这条消息请求回复；回复是同步调用，耗时等于模型响应时间。
 */

const SESSION_PAGE_SIZE = 20;

function toV2Session(dto: { sessionId: string; goalId: string | null; title: string | null }): V2ChatSession {
  return {
    id: dto.sessionId,
    title: dto.title?.trim() || '新的规划对话',
    goalId: dto.goalId,
    updatedLabel: '',
    messages: [],
  };
}

export interface UseApiChatStoreOptions {
  /** 实时广播经 AG-UI WS 保序交付的 GoalRoute §4 白盒事件（供上层同步至 F2 认知拓扑与审稿雷达） */
  onWhiteboxEvent?: (event: GoalRouteWhiteboxEvent) => void;
  /** 测试环境下默认走 HTTP 兜底以保持单测稳定；显式置 true 时走 WebSocket 流路径 */
  enableWebSocketInTest?: boolean;
}

export interface ApiChatStore {
  sessions: V2ChatSession[];
  activeSessionId: string | null;
  chatLoading: boolean;
  replyingSessionId: string | null;
  /** 流式回复中的实时文本；null 表示当前没有在流式输出 */
  streamingText: string | null;
  /** 本轮 AG-UI WS 流收到的 GoalRoute §4 白盒自定义事件序列（回复结束后保留，直到清理/切会话/新一轮） */
  whiteboxEvents: GoalRouteWhiteboxEvent[];
  /** 本轮 AG-UI WS 流经 chatReducer 实时归约的 ChatState（回复结束后保留，供副驾与 F2 拓扑复用） */
  streamState: ChatState;
  activeSession: V2ChatSession | null;
  selectSession: (sessionId: string) => void;
  clearWhiteboxEvents: () => void;
  newChat: () => Promise<V2ChatSession | null>;
  /** 发送消息；返回 false 表示消息没有发出，调用方不应清空输入框 */
  sendChat: (content: string) => Promise<boolean>;
  retryReply: () => Promise<void>;
  confirmInlineAction: (messageId: string, card: V2InlineActionCard) => Promise<void>;
}

export function useApiChatStore(
  onDataChanged: () => Promise<unknown>,
  goalId?: string | null,
  options?: UseApiChatStoreOptions,
): ApiChatStore {
  const queryClient = useQueryClient();
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [replyingSessionId, setReplyingSessionId] = useState<string | null>(null);
  const [streamingText, setStreamingText] = useState<string | null>(null);
  const [whiteboxEvents, setWhiteboxEvents] = useState<GoalRouteWhiteboxEvent[]>([]);
  const [streamState, setStreamState] = useState<ChatState>(initialState);

  const onWhiteboxEventRef = useRef(options?.onWhiteboxEvent);
  useEffect(() => {
    onWhiteboxEventRef.current = options?.onWhiteboxEvent;
  }, [options?.onWhiteboxEvent]);

  const enableWebSocketInTest = Boolean(options?.enableWebSocketInTest);
  // 用于隔离并发或已切会话的旧流回调，避免脏事件污染当前白盒状态
  const streamGenerationRef = useRef(0);

  const clearWhiteboxEvents = useCallback(() => {
    streamGenerationRef.current += 1;
    setWhiteboxEvents([]);
    setStreamState(initialState);
  }, []);

  const selectSession = useCallback((sessionId: string) => {
    streamGenerationRef.current += 1;
    setSelectedSessionId(sessionId);
    setWhiteboxEvents([]);
    setStreamState(initialState);
  }, []);

  const listQuery = useQuery({
    queryKey: queryKeys.agentSessions(),
    queryFn: () => api.listAgentSessions(SESSION_PAGE_SIZE, 0),
  });
  const list = listQuery.data?.items ?? [];
  // 列表按最近活动倒序；没有选中项时默认打开最近的一个
  const activeSessionId =
    selectedSessionId && list.some((item) => item.sessionId === selectedSessionId)
      ? selectedSessionId
      : list[0]?.sessionId ?? null;

  const detailQuery = useQuery({
    queryKey: queryKeys.agentSessionDetail(activeSessionId ?? 'none'),
    queryFn: () => api.getAgentSession(activeSessionId ?? ''),
    enabled: activeSessionId !== null,
  });

  const sessions: V2ChatSession[] = list.map((item) => toV2Session(item));
  const activeSession: V2ChatSession | null = activeSessionId
    ? {
        ...(sessions.find((item) => item.id === activeSessionId) ?? toV2Session({ sessionId: activeSessionId, goalId: null, title: null })),
        messages: detailQuery.data ? toV2ChatMessages(detailQuery.data.messages) : [],
      }
    : null;

  /**
   * 请求回复：优先走 AG-UI WebSocket 流式（边生成边显示，并实时归约白盒事件与 ChatState），
   * 仅传输层失败时回退 HTTP；服务端明确返回 RUN_ERROR 时不重复调用模型。
   * 完成后仅清理流文本与回复中标记，保留本轮 whiteboxEvents 与 streamState 供复盘与 F2 拓扑消费。
   */
  const requestReply = async (sessionId: string, messageId: string, content: string) => {
    const runGen = ++streamGenerationRef.current;
    setReplyingSessionId(sessionId);
    setWhiteboxEvents([]);
    setStreamState(initialState);
    try {
      let streamed = '';
      const skipWebSocket = import.meta.env.MODE === 'test' && !enableWebSocketInTest;
      const result = skipWebSocket
        ? ({ outcome: 'transport_error' } as const)
        : await streamReply(sessionId, messageId, content, {
            onDelta: (delta) => {
              if (streamGenerationRef.current !== runGen) return;
              streamed += delta;
              setStreamingText(streamed);
            },
            onWhiteboxEvent: (event) => {
              if (streamGenerationRef.current !== runGen) return;
              setWhiteboxEvents((prev) => [...prev, event]);
              onWhiteboxEventRef.current?.(event);
            },
            onStreamStateChange: (nextState) => {
              if (streamGenerationRef.current !== runGen) return;
              setStreamState(nextState);
            },
          });
      if (result.outcome === 'transport_error') {
        await api.replyToAgentMessage(sessionId, messageId);
      } else if (result.outcome === 'run_error') {
        toast.error(`${result.error}，可点击重试再次请求回复`);
      }
    } catch (caught) {
      const error = caught as { status?: number; code?: string };
      // 模型调用失败时用户消息已保留，可以重试；其余情况只提示
      const retryable = error?.status === 502 || error?.code === 'CHAT_PROVIDER_FAILED';
      toast.error(`${api.messageOf(caught)}${retryable ? '，可点击重试再次请求回复' : ''}`);
    } finally {
      await queryClient.invalidateQueries({ queryKey: queryKeys.agentSessionDetail(sessionId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.agentSessions() });
      setStreamingText(null);
      setReplyingSessionId(null);
    }
  };

  /** 没有会话时先创建一个；返回可用的会话 id，创建失败返回 null。 */
  const ensureSession = async (): Promise<string | null> => {
    if (activeSessionId) return activeSessionId;
    try {
      const created = await api.createAgentSession(goalId ? { goalId } : {});
      setSelectedSessionId(created.sessionId);
      await queryClient.invalidateQueries({ queryKey: queryKeys.agentSessions() });
      return created.sessionId;
    } catch (caught) {
      toast.error(api.messageOf(caught));
      return null;
    }
  };

  return {
    sessions,
    activeSessionId,
    chatLoading: listQuery.isPending || (activeSessionId !== null && detailQuery.isPending),
    replyingSessionId,
    streamingText,
    whiteboxEvents,
    streamState,
    activeSession,
    selectSession,
    clearWhiteboxEvents,
    newChat: async () => {
      try {
        const created = await api.createAgentSession(goalId ? { goalId } : {});
        streamGenerationRef.current += 1;
        setSelectedSessionId(created.sessionId);
        setWhiteboxEvents([]);
        setStreamState(initialState);
        await queryClient.invalidateQueries({ queryKey: queryKeys.agentSessions() });
        return toV2Session(created);
      } catch (caught) {
        toast.error(api.messageOf(caught));
        return null;
      }
    },
    sendChat: async (content: string) => {
      const text = content.trim();
      if (!text) return false;
      try {
        // 首次发送时还没有会话：先创建，避免消息被悄悄丢弃
        const sessionId = await ensureSession();
        if (!sessionId) return false;
        const appended = await api.appendAgentMessage(
          sessionId,
          { role: 'USER', content: text },
          api.newIdempotencyKey(),
        );
        await queryClient.invalidateQueries({ queryKey: queryKeys.agentSessionDetail(sessionId) });
        await requestReply(sessionId, appended.message.messageId, appended.message.content);
        // 用户消息已经保存，即使回复失败也算发送成功
        return true;
      } catch (caught) {
        toast.error(api.messageOf(caught));
        return false;
      }
    },
    retryReply: async () => {
      const detail = detailQuery.data;
      if (!activeSessionId || !detail) return;
      const lastUser = [...detail.messages].reverse().find((message) => message.role === 'USER');
      if (!lastUser) return;
      await requestReply(activeSessionId, lastUser.messageId, lastUser.content);
    },
    confirmInlineAction: async (messageId: string, card: V2InlineActionCard) => {
      const detail = detailQuery.data;
      if (!detail) return;
      const message = detail.messages.find((item) => item.messageId === messageId);
      const parsed = message ? parseV2Action(message) : null;
      // 以服务端保存的动作数据为准，不信任卡片上的文字
      if (!parsed || parsed.card.kind !== card.kind) {
        toast.error('这条变更已经不在有效状态，请让助手重新准备');
        return;
      }
      const { action } = parsed;
      let mutated = false;
      try {
        if (action.type === 'task_status') {
          await api.updateTaskStatus(action.taskId, { status: action.after, sourceVersion: action.sourceVersion });
          toast.success('任务状态已更新');
          mutated = true;
        } else if (action.type === 'task_edit') {
          await api.updateTaskStatus(action.taskId, { sourceVersion: action.sourceVersion, [action.field]: action.after });
          toast.success('任务已更新');
          mutated = true;
        } else if (action.type === 'goal_edit') {
          await api.updateGoal(action.goalId, { sourceVersion: action.sourceVersion, [action.field]: action.after });
          toast.success('目标已更新');
          mutated = true;
        } else if (action.type === 'execution_log') {
          const saved = await api.createExecutionLog(
            action.taskId,
            { actualMinutes: action.actualMinutes, content: action.content, blockedReason: action.blockedReason, recordedAt: null },
            action.idempotencyKey,
          );
          toast.success(saved.replayed ? '这条执行记录此前已保存' : '执行记录已保存');
          mutated = true;
        } else {
          await api.updateAssistantPreferences(action.after, action.before);
          toast.success('提醒范围已更新');
          mutated = true;
        }
      } catch (caught) {
        toast.error(`未能保存这项变更：${api.messageOf(caught)}`);
      }
      if (mutated) {
        dispatchDataMutated({ source: 'assistant-store', action: action.type });
      }
      // 无论成败都重取：失败原因可能是「已经生效」，服务端会据实回填
      await queryClient.invalidateQueries({ queryKey: queryKeys.agentSessionDetail(activeSessionId ?? '') });
      await onDataChanged();
    },
  };
}
