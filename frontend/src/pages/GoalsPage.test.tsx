import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { StoreContext, type OperationResult, type StoreApi } from '../store';
import type { DemoState, Goal, Task } from '../types';
import { GoalsPage } from './GoalsPage';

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

const goals: Goal[] = [
  {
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
  },
  {
    goalId: 'g2',
    ownerLabel: '演示用户',
    title: '个人博客上线',
    category: '项目',
    priority: '高',
    dueDate: '2027-01-31',
    weeklyAvailableMinutes: 180,
    completionCriteria: '域名可访问',
    sourceVersion: 'sv-1',
    createdAt: '2026-11-02T00:00:00Z',
  },
];

const ok = (message = 'ok'): Promise<OperationResult> => Promise.resolve({ ok: true, message });

function makeStore(state: DemoState, extra: Partial<StoreApi> = {}): StoreApi {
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
      <MemoryRouter initialEntries={['/goals']}>
        <Routes>
          <Route path="/goals" element={<GoalsPage />} />
          <Route path="/goals/:goalId" element={<div>目标详情占位</div>} />
        </Routes>
      </MemoryRouter>
    </StoreContext.Provider>,
  );
}

const baseState: DemoState = { goals, stages: [], tasks: [], logs: [], proposals: [] };

describe('GoalsPage', () => {
  it('渲染目标列表，按标题筛选后只保留匹配项', async () => {
    renderPage(makeStore(baseState));

    expect((await screen.findAllByText('八周 Python 基础')).length).toBeGreaterThan(0);
    expect((await screen.findAllByText('个人博客上线')).length).toBeGreaterThan(0);

    fireEvent.change(screen.getByPlaceholderText('按标题筛选'), {
      target: { value: '博客' },
    });

    await waitFor(() => expect(screen.queryByText('八周 Python 基础')).toBeNull());
    expect((screen.getAllByText('个人博客上线').length)).toBeGreaterThan(0);
  });

  it('筛选无结果时显示空态文案', async () => {
    renderPage(makeStore(baseState));
    await screen.findAllByText('八周 Python 基础');

    fireEvent.change(screen.getByPlaceholderText('按标题筛选'), {
      target: { value: '不存在的目标' },
    });

    expect(await screen.findByText('没有符合筛选的目标')).toBeTruthy();
    expect(screen.getByText('清空筛选后再看全部目标。')).toBeTruthy();
    expect(screen.getByText('符合条件的目标会回到这张列表。')).toBeTruthy();
    expect(document.querySelector('[data-narrative="three-beat"]')).toBeTruthy();
  });

  it('点击目标标题进入详情路由', async () => {
    renderPage(makeStore(baseState));
    fireEvent.click((await screen.findAllByText('八周 Python 基础'))[0]);

    expect(await screen.findByText('目标详情占位')).toBeTruthy();
  });

  it('读取失败时只展示错误提示，不渲染空表与筛选无结果文案', async () => {
    renderPage(makeStore(baseState, { error: '后端不可用' }));

    expect(await screen.findByText('目标读取失败')).toBeTruthy();
    expect(screen.getByText('点「重试」再读一次。')).toBeTruthy();
    expect(screen.getByText('读到之后，目标会回到这张列表。')).toBeTruthy();
    expect(screen.queryByText('没有符合筛选的目标')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
    expect(document.querySelector('[data-narrative="three-beat"]')).toBeTruthy();
  });

  it('空账号显示「还没有目标」，与筛选无结果区分', async () => {
    renderPage(makeStore({ ...baseState, goals: [] }));

    expect(await screen.findByText('还没有目标')).toBeTruthy();
    expect(screen.getByText('先新建一个目标，或填入演示数据。')).toBeTruthy();
    expect(screen.getByText('建好之后，目标会出现在这张列表里。')).toBeTruthy();
    expect(screen.queryByText('没有符合筛选的目标')).toBeNull();
    expect(screen.queryByPlaceholderText('按标题筛选')).toBeNull();
    expect(document.querySelector('[data-narrative="three-beat"]')).toBeTruthy();
  });

  it('读取失败后可以点重试重新拉取', async () => {
    const reset = vi.fn(async () => {});
    renderPage(makeStore(baseState, { error: '后端不可用', reset }));

    fireEvent.click(await screen.findByRole('button', { name: /重\s*试/ }));

    await waitFor(() => expect(reset).toHaveBeenCalledTimes(1));
  });

  it('一键填充演示数据会调用 store 并提示结果', async () => {
    const seedDemoData = vi.fn(async () => ({ ok: true, message: '已写入 2 个演示目标。' }));
    renderPage(makeStore(baseState, { seedDemoData }));

    fireEvent.click(await screen.findByRole('button', { name: /填充演示数据/ }));

    await waitFor(() => expect(seedDemoData).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('已写入 2 个演示目标。')).toBeTruthy();
  });

  it('清空演示数据需要先确认，再调用 store', async () => {
    const resetDemoData = vi.fn(async () => ({ ok: true, message: '已清空演示数据。' }));
    renderPage(makeStore(baseState, { resetDemoData }));

    fireEvent.click(await screen.findByRole('button', { name: /清空演示数据/ }));
    expect(await screen.findByRole('dialog')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^清\s*空$/ }));

    await waitFor(() => expect(resetDemoData).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('已清空演示数据。')).toBeTruthy();
  });

  it('「3 天内到期」按上海日界计算，不跟随浏览器本地时区', async () => {
    // 上海 2026-11-15 00:30，UTC 还是 11-14：本地日界会把 11-18 算成「4 天后」而漏计。
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-14T16:30:00Z'));
    try {
      const dueSoonTask: Task = {
        taskId: 't1',
        goalId: 'g1',
        stageId: 's1',
        parentTaskId: null,
        title: '三天后到期',
        status: 'TODO',
        dueDate: '2026-11-18',
        priority: '中',
        plannedMinutes: 60,
        completionCriteria: '能运行',
      };
      renderPage(makeStore({ ...baseState, tasks: [dueSoonTask] }));

      expect(await screen.findByText('3 天内 1 项')).toBeTruthy();
      expect(await screen.findByText('3 天后到期')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });
});
