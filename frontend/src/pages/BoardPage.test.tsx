import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App as AntApp } from 'antd';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { StoreContext, type OperationResult, type StoreApi } from '../store';
import type { DemoState, Goal, Stage, Task } from '../types';
import { BoardPage } from './BoardPage';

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

const stage: Stage = { stageId: 's1', goalId: 'g1', title: '第 1 周', order: 1 };

const tasks: Task[] = [
  {
    taskId: 't1',
    goalId: 'g1',
    stageId: 's1',
    parentTaskId: null,
    title: '待办任务',
    status: 'TODO',
    dueDate: '2026-11-20',
    priority: '高',
    plannedMinutes: 60,
    completionCriteria: '能运行',
  },
  {
    taskId: 't2',
    goalId: 'g1',
    stageId: 's1',
    parentTaskId: null,
    title: '受阻任务',
    status: 'BLOCKED',
    dueDate: '2026-11-21',
    priority: '中',
    plannedMinutes: 90,
    completionCriteria: '能解释',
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
      plannedActualDifference: null,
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

const state: DemoState = { goals: [goal], stages: [stage], tasks, logs: [], proposals: [] };

function renderPage(store: StoreApi) {
  return render(
    <AntApp>
      <StoreContext.Provider value={store}>
        <MemoryRouter initialEntries={['/goals/g1/board']}>
          <Routes>
            <Route path="/goals/:goalId/board" element={<BoardPage />} />
          </Routes>
        </MemoryRouter>
      </StoreContext.Provider>
    </AntApp>,
  );
}

describe('BoardPage', () => {
  it('按状态分列展示同一份已确认任务，并给出各列计数', async () => {
    renderPage(makeStore(state));

    expect(await screen.findByLabelText('待办列，共 1 项')).toBeTruthy();
    expect(screen.getByLabelText('受阻列，共 1 项')).toBeTruthy();
    expect(screen.getByLabelText('进行中列，共 0 项')).toBeTruthy();
    expect(screen.getByLabelText('已完成列，共 0 项')).toBeTruthy();
    expect(screen.getAllByText('待办任务').length).toBeGreaterThan(0);
    expect(screen.getAllByText('受阻任务').length).toBeGreaterThan(0);
    expect(screen.getAllByText('第 1 周').length).toBeGreaterThan(0);
  });

  it('在卡片上改状态会调用 setTaskStatus', async () => {
    const setTaskStatus = vi.fn(async () => ({ ok: true, message: '已更新任务状态。' }));
    renderPage(makeStore(state, { setTaskStatus }));

    await screen.findAllByText('待办任务');
    const select = screen.getAllByLabelText('待办任务的状态')[0];
    fireEvent.mouseDown(select.closest('.ant-select-selector') ?? select);
    fireEvent.click((await screen.findAllByTitle('进行中'))[0]);

    await waitFor(() => expect(setTaskStatus).toHaveBeenCalledWith('t1', 'IN_PROGRESS'));
  });

  it('把卡片拖到另一列会调用 setTaskStatus', async () => {
    const setTaskStatus = vi.fn(async () => ({ ok: true, message: '已更新任务状态。' }));
    renderPage(makeStore(state, { setTaskStatus }));

    const todoCard = (await screen.findAllByText('待办任务'))[0].closest('.ant-card') as HTMLElement;
    fireEvent.dragStart(todoCard, { dataTransfer: { setData: () => {}, effectAllowed: 'move' } });
    fireEvent.dragOver(screen.getByLabelText('进行中列，共 0 项'));
    fireEvent.drop(screen.getByLabelText('进行中列，共 0 项'), {
      dataTransfer: { getData: () => 't1' },
    });

    await waitFor(() => expect(setTaskStatus).toHaveBeenCalledWith('t1', 'IN_PROGRESS'));
  });

  it('没有已确认任务时显示空态并给出去方案预览的入口', async () => {
    renderPage(makeStore({ goals: [goal], stages: [], tasks: [], logs: [], proposals: [] }));

    expect(await screen.findByText(/还没有已确认任务/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /去方案预览/ })).toBeTruthy();
  });
});
