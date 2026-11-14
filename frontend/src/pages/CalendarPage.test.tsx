import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { StoreContext, type OperationResult, type StoreApi } from '../store';
import type { DemoState, Goal, GoalCalendar } from '../types';
import { CalendarPage } from './CalendarPage';

vi.mock('@fullcalendar/react', () => ({
  default: () => <div data-testid="month-grid" />,
}));
vi.mock('@fullcalendar/react/daygrid', () => ({ default: {} }));
vi.mock('@fullcalendar/react/locales/zh-cn', () => ({ default: {} }));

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

const emptyCalendar: GoalCalendar = {
  goalId: 'g1',
  sourceVersion: 'sv-1',
  timezone: 'Asia/Shanghai',
  timezoneSource: 'default',
  today: '2026-11-09',
  dueSoonDays: 3,
  events: [],
  weeks: [],
  unscheduledTaskCount: 1,
};

const ok = (message = 'ok'): Promise<OperationResult> => Promise.resolve({ ok: true, message });

function makeStore(extra: Partial<StoreApi> = {}, state: DemoState = { goals: [goal], stages: [], tasks: [], logs: [], proposals: [] }): StoreApi {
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
    getCalendar: async () => emptyCalendar,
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

function renderPage(store: StoreApi, goalId = 'g1') {
  return render(
    <StoreContext.Provider value={store}>
      <MemoryRouter initialEntries={[`/goals/${goalId}/calendar`]}>
        <Routes>
          <Route path="/goals/:goalId/calendar" element={<CalendarPage />} />
        </Routes>
      </MemoryRouter>
    </StoreContext.Provider>,
  );
}

describe('CalendarPage', () => {
  it('没有带期限的任务时给出一行空态与去任务入口', async () => {
    renderPage(makeStore());

    expect(await screen.findByText('还没有带期限的任务')).toBeTruthy();
    expect(screen.getByRole('link', { name: /去任务/ })).toBeTruthy();
    expect(screen.queryByText('每周负载（U-12）')).toBeNull();
    expect(document.querySelector('[data-narrative="three-beat"]')).toBeNull();
  });

  it('图例覆盖网格里出现的四种事件颜色', async () => {
    renderPage(makeStore());

    await screen.findByText('还没有带期限的任务');
    for (const label of ['计划中', '已完成', '3 天内到期', '已逾期']) {
      expect(screen.getByText(label)).toBeTruthy();
    }
  });

  it('读取失败时给出重试，并且不补造事件', async () => {
    const getCalendar = vi.fn(async () => emptyCalendar);
    getCalendar.mockRejectedValueOnce(new Error('calendar unavailable'));
    getCalendar.mockResolvedValueOnce(emptyCalendar);
    renderPage(makeStore({ getCalendar }));

    expect(await screen.findByText('日历读取失败')).toBeTruthy();
    expect(screen.queryByText('每周负载')).toBeNull();
    expect(document.querySelector('[data-narrative="three-beat"]')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /重\s*试/ }));
    await waitFor(() => expect(getCalendar).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('还没有带期限的任务')).toBeTruthy();
  });

  it('目标不存在时给出一行空态与返回列表入口', async () => {
    renderPage(makeStore({}, { goals: [], stages: [], tasks: [], logs: [], proposals: [] }), 'missing');

    expect((await screen.findAllByText('找不到这个目标')).length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: /返回目标列表/ })).toBeTruthy();
    expect(document.querySelector('[data-narrative="three-beat"]')).toBeNull();
  });
});
