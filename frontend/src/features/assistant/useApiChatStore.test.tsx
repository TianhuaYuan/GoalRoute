import { cleanup, render, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentSessionDetailDto, AgentSessionDto } from '../../api/adapter';
import * as api from '../../api/client';
import { createAppQueryClient } from '../../shared/api/queryClient';
import type { V2WorkspaceStore } from '../workspace/workspaceStore';
import { useApiWorkspaceStore } from '../workspace/useApiWorkspaceStore';

vi.mock('../../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/client')>();
  return {
    ...actual,
    listGoals: vi.fn(),
    getGoal: vi.fn(),
    listExecutionLogs: vi.fn(),
    getGoalCalendar: vi.fn(),
    listGoalProposals: vi.fn(),
    listAgentSessions: vi.fn(),
    getAgentSession: vi.fn(),
    createAgentSession: vi.fn(),
    appendAgentMessage: vi.fn(),
    replyToAgentMessage: vi.fn(),
    updateTaskStatus: vi.fn(),
    createExecutionLog: vi.fn(),
    updateGoal: vi.fn(),
    updateAssistantPreferences: vi.fn(),
  };
});

const goal = {
  goalId: 'g1',
  title: '八周 Python 基础',
  description: null,
  category: '学习',
  priority: '中',
  dueDate: '2027-02-01',
  weeklyAvailableMinutes: 300,
  completionCriteria: '完成',
  sourceVersion: 'sv-4',
  createdAt: '2026-12-01T10:00:00+08:00',
};
const task = {
  taskId: 't1',
  goalId: 'g1',
  stageId: 's1',
  parentTaskId: null,
  title: '跑 5 公里',
  status: 'TODO',
  dueDate: '2026-12-20',
  priority: '中',
  plannedMinutes: 60,
  completionCriteria: '完成',
};

const session: AgentSessionDto = {
  sessionId: 'sess-1',
  goalId: 'g1',
  title: '梳理受阻任务',
  status: 'ACTIVE',
  startedAt: '2026-12-13T20:00:00+08:00',
  lastActivityAt: '2026-12-13T20:05:00+08:00',
  createdAt: '2026-12-13T20:00:00+08:00',
};

let detail: AgentSessionDetailDto;
let store: V2WorkspaceStore | null = null;

function Harness() {
  store = useApiWorkspaceStore();
  return null;
}

async function renderStore() {
  const client = createAppQueryClient();
  const view = render(
    <QueryClientProvider client={client}>
      <Harness />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(store?.chatLoading).toBe(false));
  return view;
}

const userMessage = { messageId: 'u1', sessionId: 'sess-1', role: 'USER' as const, content: '把跑 5 公里标为进行中', sequenceNo: 1, payload: null, createdAt: '2026-12-13T20:04:00+08:00' };
const actionMessage = {
  messageId: 'a1',
  sessionId: 'sess-1',
  role: 'ASSISTANT' as const,
  content: '我准备了一项变更，确认后才会保存。',
  sequenceNo: 2,
  payload: {
    generatedByServer: true,
    action: { type: 'task_status', taskId: 't1', title: '跑 5 公里', before: 'TODO', after: 'IN_PROGRESS', sourceVersion: 'sv-4' },
  },
  createdAt: '2026-12-13T20:05:00+08:00',
};

beforeEach(() => {
  vi.clearAllMocks();
  detail = { ...session, messages: [userMessage, actionMessage] };
  vi.mocked(api.listGoals).mockResolvedValue([goal]);
  vi.mocked(api.getGoal).mockResolvedValue({ goal, stages: [{ stageId: 's1', goalId: 'g1', title: '适应期', order: 1 }], tasks: [task] });
  vi.mocked(api.listExecutionLogs).mockResolvedValue({ items: [] });
  vi.mocked(api.getGoalCalendar).mockResolvedValue({
    goalId: 'g1', sourceVersion: 'sv-4', timezone: 'Asia/Shanghai', timezoneSource: 'default', today: '2026-12-13', dueSoonDays: 3,
    events: [], weeks: [], unscheduledTaskCount: 0,
  });
  vi.mocked(api.listGoalProposals).mockResolvedValue([]);
  vi.mocked(api.listAgentSessions).mockResolvedValue({ items: [session], total: 1, limit: 20, offset: 0 });
  vi.mocked(api.getAgentSession).mockImplementation(async () => detail);
});

afterEach(() => {
  cleanup();
  store = null;
});

describe('useApiWorkspaceStore 的规划助手会话', () => {
  it('读取会话列表并打开最近的一个会话', async () => {
    await renderStore();
    expect(store?.sessions.map((item) => [item.id, item.title, item.goalId])).toEqual([['sess-1', '梳理受阻任务', 'g1']]);
    expect(store?.activeSessionId).toBe('sess-1');
    expect(store?.replyingSessionId).toBeNull();
    expect(api.getAgentSession).toHaveBeenCalledWith('sess-1');
  });

  it('发送消息分两步：先追加用户消息，再对这条消息请求回复；幂等键为 UUID', async () => {
    await renderStore();
    vi.mocked(api.appendAgentMessage).mockResolvedValue({ message: { ...userMessage, messageId: 'u2', sequenceNo: 3 }, replayed: false });
    vi.mocked(api.replyToAgentMessage).mockResolvedValue({ message: { ...actionMessage, messageId: 'a2', sequenceNo: 4 }, replayed: false });
    await store!.sendChat('  帮我把跑 5 公里标为进行中  ');
    const [sessionId, body, key] = vi.mocked(api.appendAgentMessage).mock.calls[0];
    expect([sessionId, body]).toEqual(['sess-1', { role: 'USER', content: '帮我把跑 5 公里标为进行中' }]);
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    expect(vi.mocked(api.replyToAgentMessage).mock.calls[0]).toEqual(['sess-1', 'u2']);
    // 回复后重取会话，卡片的生效状态以服务端为准
    expect(vi.mocked(api.getAgentSession).mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('回复没有生成时保留已发送的状态，最后一条仍是用户消息', async () => {
    await renderStore();
    vi.mocked(api.appendAgentMessage).mockResolvedValue({ message: { ...userMessage, messageId: 'u2', sequenceNo: 3 }, replayed: false });
    vi.mocked(api.replyToAgentMessage).mockRejectedValue(new api.HttpError(502, 'CHAT_PROVIDER_FAILED', '模型暂时不可用'));
    await store!.sendChat('再试一次');
    expect(vi.mocked(api.appendAgentMessage)).toHaveBeenCalledTimes(1);
    expect(store?.replyingSessionId).toBeNull();
    // 重试只重新请求回复，不会重复追加用户消息
    await store!.retryReply();
    expect(vi.mocked(api.replyToAgentMessage).mock.calls.at(-1)).toEqual(['sess-1', 'u1']);
    expect(vi.mocked(api.appendAgentMessage)).toHaveBeenCalledTimes(1);
  });

  it('确认卡片时使用服务端保存的动作数据调用接口，然后刷新目标与会话', async () => {
    await renderStore();
    vi.mocked(api.updateTaskStatus).mockResolvedValue({ task, sourceVersion: 'sv-5' });
    const card = (await import('./chatActions')).parseV2Action(actionMessage)!.card;
    await store!.confirmInlineAction('a1', card);
    expect(vi.mocked(api.updateTaskStatus).mock.calls[0]).toEqual(['t1', { status: 'IN_PROGRESS', sourceVersion: 'sv-4' }]);
    expect(vi.mocked(api.getGoal).mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(vi.mocked(api.getAgentSession).mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('卡片对应的动作已不存在时不调用任何写接口', async () => {
    await renderStore();
    const card = (await import('./chatActions')).parseV2Action(actionMessage)!.card;
    await store!.confirmInlineAction('missing', card);
    expect(vi.mocked(api.updateTaskStatus)).not.toHaveBeenCalled();
    expect(vi.mocked(api.createExecutionLog)).not.toHaveBeenCalled();
  });

  it('没有任何会话时发送消息会先创建会话，不会悄悄丢弃', async () => {
    vi.mocked(api.listAgentSessions).mockResolvedValue({ items: [], total: 0, limit: 20, offset: 0 });
    detail = { ...session, sessionId: 'sess-new', messages: [] };
    vi.mocked(api.getAgentSession).mockImplementation(async () => detail);
    vi.mocked(api.createAgentSession).mockResolvedValue({ ...session, sessionId: 'sess-new', title: null });
    vi.mocked(api.appendAgentMessage).mockResolvedValue({ message: { ...userMessage, messageId: 'u9', sessionId: 'sess-new' }, replayed: false });
    vi.mocked(api.replyToAgentMessage).mockResolvedValue({ message: { ...actionMessage, messageId: 'a9', sessionId: 'sess-new' }, replayed: false });
    const client = createAppQueryClient();
    render(
      <QueryClientProvider client={client}>
        <Harness />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(store?.chatLoading).toBe(false));
    expect(store?.activeSessionId).toBeNull();
    const sent = await store!.sendChat('看看快到期的任务');
    expect(sent).toBe(true);
    expect(vi.mocked(api.createAgentSession).mock.calls[0][0]).toEqual({ goalId: 'g1' });
    expect(vi.mocked(api.appendAgentMessage).mock.calls[0].slice(0, 2)).toEqual(['sess-new', { role: 'USER', content: '看看快到期的任务' }]);
    expect(vi.mocked(api.replyToAgentMessage).mock.calls[0]).toEqual(['sess-new', 'u9']);
  });

  it('创建会话失败时消息不算发出', async () => {
    vi.mocked(api.listAgentSessions).mockResolvedValue({ items: [], total: 0, limit: 20, offset: 0 });
    vi.mocked(api.createAgentSession).mockRejectedValue(new api.HttpError(503, 'UNAVAILABLE', '暂时不可用'));
    const client = createAppQueryClient();
    render(
      <QueryClientProvider client={client}>
        <Harness />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(store?.chatLoading).toBe(false));
    expect(await store!.sendChat('你好')).toBe(false);
    expect(vi.mocked(api.appendAgentMessage)).not.toHaveBeenCalled();
  });

  it('新建对话时绑定当前目标并选中它', async () => {
    await renderStore();
    vi.mocked(api.createAgentSession).mockResolvedValue({ ...session, sessionId: 'sess-2', title: null });
    vi.mocked(api.listAgentSessions).mockResolvedValue({ items: [{ ...session, sessionId: 'sess-2', title: null }, session], total: 2, limit: 20, offset: 0 });
    await store!.newChat();
    expect(vi.mocked(api.createAgentSession).mock.calls[0][0]).toEqual({ goalId: 'g1' });
    await waitFor(() => expect(store?.activeSessionId).toBe('sess-2'));
  });
});
