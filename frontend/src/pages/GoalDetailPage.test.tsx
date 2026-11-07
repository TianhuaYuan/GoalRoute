import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App as AntApp } from 'antd';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { StoreContext, type OperationResult, type StoreApi } from '../store';
import type { DemoState, Goal, GoalAudits, GoalStats } from '../types';
import { GoalDetailPage } from './GoalDetailPage';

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
  sourceVersion: 'sv-2',
  createdAt: '2026-11-01T00:00:00Z',
};

const stats: GoalStats = {
  goalId: 'g1',
  sourceVersion: 'sv-2',
  totalTasks: 0,
  completedTasks: 0,
  completionRate: null,
  statusCounts: { TODO: 0, IN_PROGRESS: 0, BLOCKED: 0, COMPLETED: 0 },
  overdueTasks: 0,
  plannedMinutes: 0,
  actualMinutes: 0,
  plannedActualDifference: 0,
};

const audits: GoalAudits = {
  goalId: 'g1',
  sourceVersion: 'sv-2',
  items: [
    {
      auditId: 'a1',
      entityType: 'GOAL',
      entityId: 'g1',
      operation: 'UPDATE',
      actor: 'USER',
      sourceVersionBefore: 'sv-1',
      sourceVersionAfter: 'sv-2',
      reason: null,
      beforeSnapshot: { title: '旧标题' },
      afterSnapshot: { title: '八周 Python 基础' },
      proposalId: null,
      confirmationId: null,
      createdAt: '2026-11-04T02:00:00Z',
    },
  ],
};

const ok = (message = 'ok'): Promise<OperationResult> => Promise.resolve({ ok: true, message });

function makeStore(
  overrides: Partial<StoreApi>,
  state: DemoState = { goals: [goal], stages: [], tasks: [], logs: [], proposals: [] },
): StoreApi {
  return {
    mode: 'mock',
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
    getStats: async () => stats,
    getCalendar: async () => ({
      goalId: 'g1',
      sourceVersion: 'sv-2',
      timezone: 'Asia/Shanghai',
      timezoneSource: 'default',
      today: '2026-11-04',
      dueSoonDays: 3,
      events: [],
      weeks: [],
      unscheduledTaskCount: 0,
    }),
    getAudits: async () => audits,
    reset: async () => {},
    updateDraft: () => {},
    abandonDraft: () => {},
    omitOneExistingTask: async () => '',
    removeCreateCommand: () => {},
    recalculate: () => ok(),
    confirmShownDiffs: () => ok(),
    rejectPending: () => ok(),
    generateInitial: () => ok(),
    generateAdjustment: () => ok(),
    ...overrides,
  };
}

function renderPage(store: StoreApi, goalId = 'g1') {
  return render(
    <AntApp>
      <StoreContext.Provider value={store}>
        <MemoryRouter initialEntries={[`/goals/${goalId}`]}>
          <Routes>
            <Route path="/goals/:goalId" element={<GoalDetailPage />} />
          </Routes>
        </MemoryRouter>
      </StoreContext.Provider>
    </AntApp>,
  );
}

describe('GoalDetailPage', () => {
  it('展示目标字段与变更历史，并可通过编辑弹窗提交 updateGoal', async () => {
    const updateGoal = vi.fn(async () => ({ ok: true, message: '已保存目标 g1（sourceVersion sv-3）。' }));
    const { container } = renderPage(makeStore({ updateGoal }));

    expect((await screen.findAllByText('八周 Python 基础')).length).toBeGreaterThan(0);
    // 单锚点：完成率数字，不再有四张等权指标卡，也不再包一层 Card。
    expect((await screen.findAllByText('完成率')).length).toBeGreaterThan(0);
    expect(screen.getByText('计划分钟')).toBeTruthy();
    expect(screen.getByText('实际分钟')).toBeTruthy();
    expect(screen.getByText('逾期任务')).toBeTruthy();
    expect(container.querySelector('.ant-card')).toBeNull();
    expect((await screen.findAllByText(/title: 旧标题 → 八周 Python 基础/)).length).toBeGreaterThan(0);
    expect(screen.getByText('变更历史')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '编辑目标' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /保\s*存/ }));

    await waitFor(() => expect(updateGoal).toHaveBeenCalledTimes(1));
    expect(updateGoal.mock.calls[0][0]).toBe('g1');
    expect(updateGoal.mock.calls[0][1]).toMatchObject({
      title: '八周 Python 基础',
      weeklyAvailableMinutes: 240,
      dueDate: '2026-12-31',
    });
  });

  it('统计接口失败时保留本地计数并给出页内重试入口', async () => {
    renderPage(makeStore({ getStats: () => Promise.reject(new Error('stats unavailable')) }));

    expect((await screen.findAllByText('八周 Python 基础')).length).toBeGreaterThan(0);
    expect(
      (await screen.findAllByText(/统计读取失败，显示的是本地计数/)).length,
    ).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /重\s*试/ })).toBeTruthy();
    expect(screen.getByText('计划分钟')).toBeTruthy();
  });

  it('审计读取失败时显示错误，不隐藏目标详情', async () => {
    renderPage(
      makeStore({ getAudits: () => Promise.reject(new Error('audits unavailable')) }),
    );

    expect((await screen.findAllByText('八周 Python 基础')).length).toBeGreaterThan(0);
    expect(
      (await screen.findAllByText(/变更历史读取失败：audits unavailable/)).length,
    ).toBeGreaterThan(0);
  });

  it('目标不存在时显示不可用状态', async () => {
    renderPage(makeStore({}), 'missing');

    expect((await screen.findAllByText('没有这个目标')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: '编辑目标' })).toBeNull();
  });
});
