import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { StoreContext, type OperationResult, type StoreApi } from '../store';
import type { DemoState, Goal } from '../types';
import { AgentSessionsPage } from './AgentSessionsPage';

const mocks = vi.hoisted(() => ({
  listAgentSessions: vi.fn(),
  getAgentSession: vi.fn(),
  createAgentSession: vi.fn(),
  appendAgentMessage: vi.fn(),
}));

vi.mock('../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/client')>();
  return {
    ...actual,
    listAgentSessions: mocks.listAgentSessions,
    getAgentSession: mocks.getAgentSession,
    createAgentSession: mocks.createAgentSession,
    appendAgentMessage: mocks.appendAgentMessage,
  };
});

beforeAll(() => {
  if (!window.matchMedia) {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
  }
  if (!window.ResizeObserver) {
    window.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  }
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const goal: Goal = {
  goalId: 'g1',
  ownerLabel: '演示用户',
  title: '八周 Python 基础',
  category: '学习',
  priority: '中',
  dueDate: '2026-12-31',
  weeklyAvailableMinutes: 240,
  completionCriteria: '能独立写脚本',
  sourceVersion: 'sv-1',
  createdAt: '2026-11-01T00:00:00Z',
};

const ok = (message = 'ok'): Promise<OperationResult> => Promise.resolve({ ok: true, message });

function makeStore(mode: 'mock' | 'api', extra: Partial<StoreApi> = {}): StoreApi {
  const state: DemoState = { goals: [goal], stages: [], tasks: [], logs: [], proposals: [] };
  return {
    mode,
    loading: false,
    error: null,
    state,
    refresh: async () => {},
    createGoal: () => ok(),
    updateGoal: () => ok(),
    setTaskStatus: () => ok(),
    updateTask: () => ok(),
    addLog: () => ok(),
    correctLog: () => ok(),
    getStats: async () => ({
      goalId: 'g1',
      sourceVersion: 'sv-1',
      totalTasks: 0,
      completedTasks: 0,
      completionRate: null,
      statusCounts: { TODO: 0, IN_PROGRESS: 0, BLOCKED: 0, COMPLETED: 0 },
      overdueTasks: 0,
      plannedMinutes: 0,
      actualMinutes: 0,
      plannedActualDifference: 0,
    }),
    getCalendar: async () => ({
      goalId: 'g1',
      sourceVersion: 'sv-1',
      timezone: 'Asia/Shanghai',
      timezoneSource: 'default',
      today: '2026-11-04',
      dueSoonDays: 3,
      events: [],
      weeks: [],
      unscheduledTaskCount: 0,
    }),
    getAudits: async () => ({ goalId: 'g1', sourceVersion: 'sv-1', items: [] }),
    reset: async () => {},
    seedDemoData: () => ok('已写入演示数据'),
    resetDemoData: () => ok('已清空演示数据'),
    updateDraft: () => {},
    abandonDraft: () => {},
    omitOneExistingTask: async () => '',
    removeCreateCommand: () => {},
    recalculate: () => ok(),
    confirmShownDiffs: () => ok(),
    rejectPending: () => ok(),
    generateInitial: () => ok(),
    generateAdjustment: () => ok(),
    ...extra,
  };
}

function renderPage(store: StoreApi) {
  return render(
    <StoreContext.Provider value={store}>
      <MemoryRouter initialEntries={['/goals/g1/sessions']}>
        <Routes>
          <Route path="/goals/:goalId/sessions" element={<AgentSessionsPage />} />
        </Routes>
      </MemoryRouter>
    </StoreContext.Provider>,
  );
}

const session = {
  sessionId: 's1',
  goalId: 'g1',
  title: '八周计划跟进',
  status: 'ACTIVE' as const,
  startedAt: '2026-11-02T10:00:00Z',
  lastActivityAt: '2026-11-02T10:05:00Z',
  createdAt: '2026-11-02T10:00:00Z',
};

describe('AgentSessionsPage', () => {
  it('Mock 数据源下说明不可用，不请求后端', async () => {
    renderPage(makeStore('mock'));

    expect(await screen.findByText('演示模式看不了会话')).toBeTruthy();
    expect(screen.getByText('会话要读后端，切到真实接口后可用。')).toBeTruthy();
    expect(mocks.listAgentSessions).not.toHaveBeenCalled();
  });

  it('列出会话并读取正文', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1, limit: 20, offset: 0 });
    mocks.getAgentSession.mockResolvedValue({
      ...session,
      messages: [
        {
          messageId: 'm1',
          sessionId: 's1',
          role: 'USER',
          content: '这周先把基础语法过完。',
          sequenceNo: 1,
          payload: null,
          createdAt: '2026-11-02T10:01:00Z',
        },
      ],
    });

    renderPage(makeStore('api'));

    expect(await screen.findByText('八周计划跟进')).toBeTruthy();
    expect(await screen.findByText('这周先把基础语法过完。')).toBeTruthy();
    expect(mocks.getAgentSession).toHaveBeenCalledWith('s1');
  });

  it('没有会话时显示一行空态与新建入口', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [], total: 0, limit: 20, offset: 0 });

    renderPage(makeStore('api'));

    expect(await screen.findByText('还没有会话')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: '新建会话' }).length).toBeGreaterThan(0);
  });

  it('追加消息后把服务端返回的消息加进正文', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1, limit: 20, offset: 0 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    mocks.appendAgentMessage.mockResolvedValue({
      message: {
        messageId: 'm2',
        sessionId: 's1',
        role: 'USER',
        content: '下周开始做小项目。',
        sequenceNo: 1,
        payload: null,
        createdAt: '2026-11-02T10:10:00Z',
      },
      replayed: false,
    });

    renderPage(makeStore('api'));

    expect(await screen.findByText('还没有消息')).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText('写下这次要跟进的内容'), {
      target: { value: '下周开始做小项目。' },
    });
    fireEvent.click(screen.getByRole('button', { name: '追加消息' }));

    await waitFor(() => expect(mocks.appendAgentMessage).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('下周开始做小项目。')).toBeTruthy();
    expect(await screen.findByText('已发送第 1 条')).toBeTruthy();
  });

  it('读取失败时给出错误态与重试', async () => {
    mocks.listAgentSessions.mockRejectedValueOnce(new Error('boom'));
    mocks.listAgentSessions.mockResolvedValueOnce({ items: [], total: 0, limit: 20, offset: 0 });

    renderPage(makeStore('api'));

    expect(await screen.findByText('读取会话失败')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /重\s*试/ }));

    await waitFor(() => expect(mocks.listAgentSessions).toHaveBeenCalledTimes(2));
  });
});
