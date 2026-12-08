import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { StoreContext, type OperationResult, type StoreApi } from '../store';
import type { DemoState, Goal, GoalStats } from '../types';
import { expectThreeBeats } from '../test/narrative';
import { DashboardPage } from './DashboardPage';

vi.mock('echarts/core', () => ({
  use: () => {},
  init: () => ({
    setOption: () => {},
    resize: () => {},
    dispose: () => {},
  }),
}));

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

const goalA: Goal = {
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

const goalB: Goal = {
  ...goalA,
  goalId: 'g2',
  title: '算法复习',
};

const statsA: GoalStats = {
  goalId: 'g1',
  sourceVersion: 'sv-2',
  totalTasks: 4,
  completedTasks: 1,
  completionRate: 0.25,
  statusCounts: { TODO: 2, IN_PROGRESS: 1, BLOCKED: 0, COMPLETED: 1 },
  overdueTasks: 1,
  plannedMinutes: 240,
  actualMinutes: 60,
  plannedActualDifference: -180,
};

const statsB: GoalStats = {
  goalId: 'g2',
  sourceVersion: 'sv-3',
  totalTasks: 2,
  completedTasks: 2,
  completionRate: 1,
  statusCounts: { TODO: 0, IN_PROGRESS: 0, BLOCKED: 0, COMPLETED: 2 },
  overdueTasks: 0,
  plannedMinutes: 120,
  actualMinutes: 150,
  plannedActualDifference: 30,
};

const ok = (message = 'ok'): Promise<OperationResult> => Promise.resolve({ ok: true, message });

const state: DemoState = { goals: [goalA, goalB], stages: [], tasks: [], logs: [], proposals: [] };

function makeStore(getStats: StoreApi['getStats']): StoreApi {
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
    getStats,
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
    getAudits: async () => ({ goalId: 'g1', sourceVersion: 'sv-2', items: [] }),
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
  };
}

function pageElement(store: StoreApi) {
  return (
    <StoreContext.Provider value={store}>
      <MemoryRouter initialEntries={['/dashboard']}>
        <DashboardPage />
      </MemoryRouter>
    </StoreContext.Provider>
  );
}

function renderPage(store: StoreApi) {
  return render(pageElement(store));
}

describe('DashboardPage 真实统计', () => {
  it('当前推进卡按同一口径展示进度与四个数值', async () => {
    renderPage(makeStore(async (goalId) => (goalId === 'g1' ? statsA : statsB)));

    await screen.findByText('各目标完成率');
    expect(screen.getByText('当前推进')).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: '当前目标完成进度' })).toBeTruthy();
    for (const label of ['逾期', '任务', '计划', '已投入']) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    expect(screen.queryByText('目标数')).toBeNull();
  });

  it('把 stats 聚合成总量、每目标完成率与计划/实际差', async () => {
    renderPage(
      makeStore(async (goalId) => (goalId === 'g1' ? statsA : statsB)),
    );

    await screen.findByText('各目标完成率');
    expect(screen.getAllByText('50%').length).toBeGreaterThan(0);
    expect(screen.getAllByText('25%').length).toBeGreaterThan(0);
    expect(screen.getAllByText('100%').length).toBeGreaterThan(0);
    expect(screen.getAllByText('1 / 4').length).toBeGreaterThan(0);
    expect(screen.getAllByText('2 / 2').length).toBeGreaterThan(0);
    expect(screen.getByText('已记录用时比计划少 2 小时 30 分')).toBeTruthy();
    // 完成率列表不再整体包成一张 img：每条进度条各自带名称与数值，列表名承担汇总。
    expect(screen.getByRole('list', { name: /各目标完成率：八周 Python 基础 25%，算法复习 100%/ })).toBeTruthy();
    expect(screen.getAllByRole('progressbar').length).toBeGreaterThanOrEqual(2);
  });

  it('切换到已记录用时后展示真实分钟和每个目标的记录入口', async () => {
    renderPage(makeStore(async (goalId) => goalId === 'g1' ? statsA : statsB));
    fireEvent.click(await screen.findByRole('button', { name: '已记录用时' }));
    const list = screen.getByRole('list', { name: '各目标已记录用时' });
    expect(list.querySelector('a[href="/goals/g2/execution"]')?.parentElement?.textContent).toContain('2 小时 30 分');
    fireEvent.click(screen.getByRole('button', { name: '完成率' }));
    expect(screen.getByRole('heading', { name: '各目标完成率' })).toBeTruthy();
  });

  it('统计失败时显示错误并给出重试，不用本地数字替代', async () => {
    let attempt = 0;
    const getStats = vi.fn(async (goalId: string) => {
      attempt += 1;
      if (attempt === 1) throw new Error('stats unavailable');
      return goalId === 'g1' ? statsA : statsB;
    });
    renderPage(makeStore(getStats));

    expect((await screen.findAllByText('统计读取失败')).length).toBeGreaterThan(0);
    expect(screen.queryByText('各目标完成率')).toBeNull();
    expectThreeBeats(document.body);

    fireEvent.click(screen.getByRole('button', { name: /重\s*试/ }));

    await waitFor(() => expect(screen.getByText('各目标完成率')).toBeTruthy());
    expect(getStats).toHaveBeenCalledTimes(4);
  });

  it('目标整体读取失败时显示错误，不伪装成「还没有目标」', async () => {
    const reset = vi.fn(async () => {});
    renderPage({
      ...makeStore(async () => statsA),
      state: { goals: [], stages: [], tasks: [], logs: [], proposals: [] },
      error: '服务返回异常（HTTP 500），请重试；若持续失败请联系管理员',
      reset,
    });

    expect((await screen.findAllByText('统计读取失败')).length).toBeGreaterThan(0);
    expect(screen.queryByText('还没有目标')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /重\s*试/ }));
    await waitFor(() => expect(reset).toHaveBeenCalledTimes(1));
  });

  it('没有目标时显示空态，不请求统计', async () => {
    const getStats = vi.fn(async () => statsA);
    renderPage(
      { ...makeStore(getStats), state: { goals: [], stages: [], tasks: [], logs: [], proposals: [] } },
    );

    expect(await screen.findByText(/还没有目标/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /新建目标/ })).toBeTruthy();
    expectThreeBeats(document.body);
    expect(getStats).not.toHaveBeenCalled();
  });

  it('有目标但没有已确认任务时给出一行空态与去目标列表入口', async () => {
    const emptyStats = {
      ...statsA,
      totalTasks: 0,
      completedTasks: 0,
      completionRate: null,
      overdueTasks: 0,
      statusCounts: { TODO: 0, IN_PROGRESS: 0, BLOCKED: 0, COMPLETED: 0 },
    };
    renderPage({
      ...makeStore(async () => emptyStats),
      state: { goals: [goalA], stages: [], tasks: [], logs: [], proposals: [] },
    });

    expect(await screen.findByText('还没有任务')).toBeTruthy();
    expect(screen.getByRole('link', { name: /去目标列表/ })).toBeTruthy();
    expectThreeBeats(document.body);
  });

  it('读取在 300ms 内完成时不显示骨架屏', async () => {
    const { rerender } = renderPage({ ...makeStore(async () => statsA), loading: true });
    expect(screen.queryByTestId('delayed-skeleton')).toBeNull();

    rerender(pageElement(makeStore(async (goalId) => (goalId === 'g1' ? statsA : statsB))));
    expect(await screen.findByText('各目标完成率')).toBeTruthy();

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 360));
    });
    expect(screen.queryByTestId('delayed-skeleton')).toBeNull();
  });

  it('读取超过 300ms 时显示骨架屏', async () => {
    renderPage({ ...makeStore(async () => statsA), loading: true });

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 360));
    });
    expect(screen.getByTestId('delayed-skeleton')).toBeTruthy();
  });
});
