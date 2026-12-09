import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { StoreContext, type OperationResult, type StoreApi } from '../store';
import type { DemoState, Goal, GoalCalendar } from '../types';
import { expectThreeBeats } from '../test/narrative';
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
          <Route path="/goals/:goalId/sessions" element={<ChatDestination />} />
        </Routes>
      </MemoryRouter>
    </StoreContext.Provider>,
  );
}

function ChatDestination() {
  const { state } = useLocation();
  return <div>{state?.handoffSource}: {state?.handoffIntent}</div>;
}

describe('CalendarPage', () => {
  it('手机议程按月切换，打开详情后按 Esc 回到原任务', async () => {
    const original = window.matchMedia;
    const media = vi.spyOn(window, 'matchMedia').mockImplementation(query => ({
      ...original(query), matches: query === '(max-width: 767px)',
    }));
    const event = {
      taskId: 't1', stageId: 's1', title: '复习循环', status: 'TODO' as const,
      dueDate: '2026-12-31', plannedMinutes: 30, isOverdue: false, isDueSoon: false, isCompleted: false,
    };
    try {
      renderPage(makeStore({ getCalendar: async () => ({
        ...emptyCalendar, today: '2026-12-09', events: [event, { ...event, taskId: 't2', dueDate: '2027-01-01', title: '写复盘' }],
      }) }));
      expect((await screen.findByRole('button', { name: '议程' })).getAttribute('aria-pressed')).toBe('true');
      fireEvent.click(screen.getByRole('button', { name: '下月' }));
      const entry = screen.getByRole('button', { name: /写复盘/ });
      fireEvent.click(entry);
      expect(await screen.findByRole('dialog', { name: '写复盘' })).toBeTruthy();
      expect(screen.getByRole('link', { name: '记录进展' }).getAttribute('href')).toBe('/goals/g1/execution?taskId=t2');
      expect(screen.queryByRole('link', { name: '和助手讨论' })).toBeNull();
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      await waitFor(() => expect(document.activeElement).toBe(entry));
      fireEvent.click(screen.getByRole('button', { name: '今天' }));
      expect(screen.getByRole('button', { name: /复习循环/ })).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: '月历' }));
      expect(screen.getByTestId('month-grid')).toBeTruthy();
      expect(screen.getByRole('heading', { name: '2026 年 12 月' })).toBeTruthy();
    } finally {
      media.mockRestore();
    }
  });

  it('从日程任务进入目标对话时携带任务上下文', async () => {
    const event = {
      taskId: 't1', stageId: 's1', title: '复习循环', status: 'TODO' as const,
      dueDate: '2026-12-31', plannedMinutes: 30, isOverdue: false, isDueSoon: false, isCompleted: false,
    };
    renderPage(makeStore({ mode: 'api', getCalendar: async () => ({ ...emptyCalendar, today: '2026-12-09', events: [event] }) }));
    fireEvent.click(await screen.findByRole('button', { name: '议程' }));
    fireEvent.click(screen.getByRole('button', { name: /复习循环/ }));
    fireEvent.click(await screen.findByRole('link', { name: '和助手讨论' }));
    expect(await screen.findByText(/calendar:.*复习循环/)).toBeTruthy();
  });

  it('默认显示今天所在月份，而非最早任务所在月份', async () => {
    const event = { taskId: 't1', stageId: 's1', title: '旧任务', status: 'COMPLETED' as const,
      dueDate: '2026-10-01', plannedMinutes: 30, isOverdue: false, isDueSoon: false, isCompleted: true };
    renderPage(makeStore({ getCalendar: async () => ({ ...emptyCalendar, events: [event] }) }));
    expect(await screen.findByRole('heading', { name: '2026 年 11 月' })).toBeTruthy();
  });

  it('没有带期限的任务时给出一行空态与去任务入口', async () => {
    renderPage(makeStore());

    expect(await screen.findByText('还没有带期限的任务')).toBeTruthy();
    expect(screen.getByRole('link', { name: /去任务/ })).toBeTruthy();
    expect(screen.queryByText('每周负载（U-12）')).toBeNull();
    expectThreeBeats(document.body);
  });

  it('图例覆盖网格里出现的四种事件颜色', async () => {
    renderPage(makeStore());

    await screen.findByText('还没有带期限的任务');
    for (const label of ['计划中', '已完成', '3 天内到期', '已逾期']) {
      expect(screen.getByText(label)).toBeTruthy();
    }
  });

  it('超出周容量用文字说明，不以满格进度条代替真实负载', async () => {
    const calendar: GoalCalendar = {
      ...emptyCalendar,
      events: [{ taskId: 't1', stageId: 's1', title: '调试脚本', status: 'TODO', dueDate: '2026-11-12', plannedMinutes: 90, isOverdue: false, isDueSoon: true, isCompleted: false }],
      weeks: [{ weekStart: '2026-11-09', weekEnd: '2026-11-15', plannedMinutes: 90, capacityMinutes: 60, loadRate: 1.5 }],
    };
    renderPage(makeStore({ getCalendar: vi.fn(async () => calendar) }));
    expect(await screen.findByText('150% · 超出容量')).toBeTruthy();
    expect(screen.getByText('已排期 1 项 · 未排期 1 项')).toBeTruthy();
  });

  it('读取失败时给出重试，并且不补造事件', async () => {
    const getCalendar = vi.fn(async () => emptyCalendar);
    getCalendar.mockRejectedValueOnce(new Error('calendar unavailable'));
    getCalendar.mockResolvedValueOnce(emptyCalendar);
    renderPage(makeStore({ getCalendar }));

    expect(await screen.findByText('日历读取失败')).toBeTruthy();
    expect(screen.queryByText('每周负载')).toBeNull();
    expectThreeBeats(document.body);

    fireEvent.click(screen.getByRole('button', { name: /重\s*试/ }));
    await waitFor(() => expect(getCalendar).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('还没有带期限的任务')).toBeTruthy();
  });

  it('目标不存在时给出一行空态与返回列表入口', async () => {
    renderPage(makeStore({}, { goals: [], stages: [], tasks: [], logs: [], proposals: [] }), 'missing');

    expect((await screen.findAllByText('找不到这个目标')).length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: /返回目标列表/ })).toBeTruthy();
    expectThreeBeats(document.body);
  });
});
