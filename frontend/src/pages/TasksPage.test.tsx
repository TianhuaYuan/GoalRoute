import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { StoreContext, type OperationResult, type StoreApi } from '../store';
import type { DemoState, Goal, GoalCalendar, Stage, Task } from '../types';
import { TasksPage } from './TasksPage';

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

const stage: Stage = { stageId: 's1', goalId: 'g1', title: '阶段一', order: 1 };

const tasks: Task[] = [
  {
    taskId: 't1',
    goalId: 'g1',
    stageId: 's1',
    parentTaskId: null,
    title: '逾期任务',
    status: 'TODO',
    dueDate: '2026-11-01',
    priority: '中',
    plannedMinutes: 60,
    completionCriteria: '能运行',
  },
  {
    taskId: 't2',
    goalId: 'g1',
    stageId: 's1',
    parentTaskId: null,
    title: '临期任务',
    status: 'TODO',
    dueDate: '2026-11-06',
    priority: '中',
    plannedMinutes: 60,
    completionCriteria: '能运行',
  },
  {
    taskId: 't3',
    goalId: 'g1',
    stageId: 's1',
    parentTaskId: null,
    title: '受阻任务',
    status: 'BLOCKED',
    dueDate: '2026-11-20',
    priority: '中',
    plannedMinutes: 60,
    completionCriteria: '能运行',
  },
];

function calendarFor(events: GoalCalendar['events']): GoalCalendar {
  return {
    goalId: 'g1',
    sourceVersion: 'sv-1',
    timezone: 'Asia/Shanghai',
    timezoneSource: 'default',
    today: '2026-11-04',
    dueSoonDays: 3,
    events,
    weeks: [],
    unscheduledTaskCount: 0,
  };
}

const fullCalendar = calendarFor([
  {
    taskId: 't1',
    stageId: 's1',
    title: '逾期任务',
    status: 'TODO',
    dueDate: '2026-11-01',
    plannedMinutes: 60,
    isCompleted: false,
    isOverdue: true,
    isDueSoon: false,
  },
  {
    taskId: 't2',
    stageId: 's1',
    title: '临期任务',
    status: 'TODO',
    dueDate: '2026-11-06',
    plannedMinutes: 60,
    isCompleted: false,
    isOverdue: false,
    isDueSoon: true,
  },
  {
    taskId: 't3',
    stageId: 's1',
    title: '受阻任务',
    status: 'BLOCKED',
    dueDate: '2026-11-20',
    plannedMinutes: 60,
    isCompleted: false,
    isOverdue: false,
    isDueSoon: false,
  },
]);

const ok = (message = 'ok'): Promise<OperationResult> => Promise.resolve({ ok: true, message });

function makeStore(
  getCalendar: (goalId: string) => Promise<GoalCalendar>,
  state: DemoState,
  extra: Partial<StoreApi> = {},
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
    getStats: async () => ({
      goalId: 'g1',
      sourceVersion: 'sv-1',
      totalTasks: 0,
      completedTasks: 0,
      completionRate: 0,
      statusCounts: { TODO: 0, IN_PROGRESS: 0, BLOCKED: 0, COMPLETED: 0 },
      overdueTasks: 0,
      plannedMinutes: 0,
      actualMinutes: 0,
      plannedActualDifference: 0,
    }),
    getCalendar,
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

function pageElement(store: StoreApi) {
  return (
    <StoreContext.Provider value={store}>
      <MemoryRouter initialEntries={['/goals/g1/tasks']}>
        <Routes>
          <Route path="/goals/:goalId/tasks" element={<TasksPage />} />
        </Routes>
      </MemoryRouter>
    </StoreContext.Provider>
  );
}

function renderPage(store: StoreApi) {
  return render(pageElement(store));
}

describe('TasksPage 到期提醒', () => {
  it('从任务列表进入目标对话时携带任务上下文', async () => {
    const state: DemoState = { goals: [goal], stages: [stage], tasks, logs: [], proposals: [] };
    function ChatTarget() { const location = useLocation(); return <p>{location.state?.handoffIntent}</p>; }
    render(<StoreContext.Provider value={makeStore(async () => fullCalendar, state, { mode: 'api' })}>
      <MemoryRouter initialEntries={['/goals/g1/tasks']}><Routes>
        <Route path="/goals/:goalId/tasks" element={<TasksPage />} /><Route path="/goals/:goalId/sessions" element={<ChatTarget />} />
      </Routes></MemoryRouter></StoreContext.Provider>);
    fireEvent.click(await screen.findByRole('button', { name: '与助手讨论逾期任务' }));
    expect(await screen.findByText(/想讨论任务「逾期任务」的下一步/)).toBeTruthy();
  });
  it('窄屏可组合筛选、清空条件并在任务卡更改状态', async () => {
    const original = window.matchMedia;
    const media = vi.spyOn(window, 'matchMedia').mockImplementation(query => ({
      ...original(query), matches: query === '(max-width: 1023px)',
    }));
    const setTaskStatus = vi.fn(() => ok());
    try {
      renderPage(makeStore(async () => fullCalendar, {
        goals: [goal], stages: [stage], tasks, logs: [], proposals: [],
      }, { setTaskStatus }));
      fireEvent.click(await screen.findByRole('combobox', { name: '筛选状态' }));
      fireEvent.click(await screen.findByRole('option', { name: '受阻' }));
      expect(screen.getAllByTestId('task-card')).toHaveLength(1);
      fireEvent.change(screen.getByLabelText('搜索任务'), { target: { value: '不存在' } });
      fireEvent.click(screen.getByRole('button', { name: '清除筛选' }));
      expect(screen.getAllByTestId('task-card')).toHaveLength(3);
      expect(setTaskStatus).not.toHaveBeenCalled();
      fireEvent.click(screen.getByLabelText('受阻任务的状态'));
      fireEvent.click(await screen.findByRole('option', { name: '进行中' }));
      expect(setTaskStatus).toHaveBeenCalledWith('t3', 'IN_PROGRESS');
      fireEvent.click(screen.getByRole('button', { name: '选择' }));
      fireEvent.click(screen.getByRole('checkbox', { name: '选择临期任务' }));
      fireEvent.click(screen.getByRole('button', { name: '标记完成（1）' }));
      await waitFor(() => expect(setTaskStatus).toHaveBeenCalledWith('t2', 'COMPLETED'));
      expect(setTaskStatus).toHaveBeenCalledTimes(2);
    } finally {
      media.mockRestore();
    }
  });

  it('按日历投影在提醒条给出汇总，明细列默认收在「显示列」', async () => {
    renderPage(
      makeStore(async () => fullCalendar, { goals: [goal], stages: [stage], tasks, logs: [], proposals: [] }),
    );

    expect((await screen.findAllByText('逾期任务')).length).toBeGreaterThan(0);
    expect(
      await screen.findByText('1 项逾期 · 1 项 3 天内到期 · 1 项受阻'),
    ).toBeTruthy();
    // 提醒列默认收起：首屏只留任务、状态、期限、优先级、完成标准、操作 6 列。
    expect(screen.queryByText('逾期')).toBeNull();
    expect(screen.queryByText('3 天内到期')).toBeNull();
  });

  it('日历失败时只提示提醒读取失败，不用本地猜测补标记', async () => {
    renderPage(
      makeStore(
        () => Promise.reject(new Error('calendar unavailable')),
        { goals: [goal], stages: [stage], tasks, logs: [], proposals: [] },
      ),
    );

    expect((await screen.findAllByText('逾期任务')).length).toBeGreaterThan(0);
    expect((await screen.findAllByText('状态提示读取失败')).length).toBeGreaterThan(0);
    expect(document.querySelector('[data-narrative="three-beat"]')).toBeNull();
    expect(screen.queryByText('逾期')).toBeNull();
    expect(screen.queryByText('3 天内到期')).toBeNull();
  });

  it('日历失败时可以重试并恢复提醒', async () => {
    const getCalendar = vi.fn(async (_goalId: string) => fullCalendar);
    getCalendar.mockRejectedValueOnce(new Error('calendar unavailable'));
    getCalendar.mockResolvedValueOnce(fullCalendar);
    renderPage(
      makeStore(getCalendar, { goals: [goal], stages: [stage], tasks, logs: [], proposals: [] }),
    );

    expect(
      (await screen.findAllByText('状态提示读取失败')).length,
    ).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: /重\s*试/ }));

    await waitFor(() => expect(getCalendar).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('1 项逾期 · 1 项 3 天内到期 · 1 项受阻')).toBeTruthy();
  });

  it('没有已确认任务时显示空态，且不出提醒汇总', async () => {
    renderPage(makeStore(async () => calendarFor([]), { goals: [goal], stages: [], tasks: [], logs: [], proposals: [] }));

    expect(await screen.findByText('还没有任务')).toBeTruthy();
    expect(screen.getByRole('button', { name: /打开方案预览/ })).toBeTruthy();
    expect(screen.queryByText(/项逾期/)).toBeNull();
    expect(document.querySelector('[data-narrative="three-beat"]')).toBeNull();
  });

  it('修改任务状态会调用 setTaskStatus，并带上任务与目标', async () => {
    const setTaskStatus = vi.fn(async () => ({ ok: true, message: '已更新演示事实中的任务状态。' }));
    renderPage(
      makeStore(async () => fullCalendar, { goals: [goal], stages: [stage], tasks, logs: [], proposals: [] }, {
        setTaskStatus,
      }),
    );

    await screen.findAllByText('逾期任务');
    const select = screen.getAllByLabelText('逾期任务的状态')[0];
    fireEvent.click(select);
    fireEvent.click(await screen.findByRole('option', { name: '进行中' }));

    await waitFor(() => expect(setTaskStatus).toHaveBeenCalledWith('t1', 'IN_PROGRESS'));
  });

  it('从编辑入口提交字段级更新，只提交发生变化的字段', async () => {
    const updateTask = vi.fn(async () => ({ ok: true, message: '已保存任务字段。' }));
    renderPage(
      makeStore(async () => fullCalendar, { goals: [goal], stages: [stage], tasks, logs: [], proposals: [] }, {
        updateTask,
      }),
    );

    await screen.findAllByText('逾期任务');
    fireEvent.click(screen.getAllByRole('button', { name: /编\s*辑/ })[0]);

    const due = (await screen.findByLabelText('期限')) as HTMLInputElement;
    fireEvent.change(due, { target: { value: '2026-11-20' } });

    const priority = screen.getByLabelText('优先级');
    fireEvent.click(priority);
    fireEvent.click(await screen.findByRole('option', { name: '高' }));
    fireEvent.change(screen.getByLabelText('预计分钟') as HTMLInputElement, {
      target: { value: '90' },
    });
    fireEvent.change(screen.getByLabelText('完成标准') as HTMLTextAreaElement, {
      target: { value: '能独立运行' },
    });

    fireEvent.click(screen.getByRole('button', { name: /保\s*存/ }));

    await waitFor(() =>
      expect(updateTask).toHaveBeenCalledWith(
        't1',
        expect.objectContaining({
          dueDate: '2026-11-20',
          priority: '高',
          plannedMinutes: 90,
          completionCriteria: '能独立运行',
        }),
      ),
    );
  });

  it('读取在 300ms 内完成时不显示骨架屏', async () => {
    const state: DemoState = { goals: [goal], stages: [stage], tasks, logs: [], proposals: [] };
    const { rerender } = renderPage({
      ...makeStore(async () => fullCalendar, state),
      loading: true,
    });
    expect(screen.queryByTestId('delayed-skeleton')).toBeNull();

    rerender(pageElement(makeStore(async () => fullCalendar, state)));
    expect((await screen.findAllByText('逾期任务')).length).toBeGreaterThan(0);

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 360));
    });
    expect(screen.queryByTestId('delayed-skeleton')).toBeNull();
  });

  it('读取超过 300ms 时显示骨架屏', async () => {
    const state: DemoState = { goals: [goal], stages: [stage], tasks, logs: [], proposals: [] };
    renderPage({ ...makeStore(async () => fullCalendar, state), loading: true });

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 360));
    });
    expect(screen.getByTestId('delayed-skeleton')).toBeTruthy();
  });
});

describe('TasksPage 行内改标题', () => {
  const state: DemoState = { goals: [goal], stages: [stage], tasks, logs: [], proposals: [] };
  const triggerName = '修改「逾期任务」的标题';
  const inputName = '「逾期任务」的标题';

  function renderTasks(updateTask: StoreApi['updateTask']) {
    return renderPage(makeStore(async () => fullCalendar, state, { updateTask }));
  }

  it('双击标题进入编辑，Enter 保存只提交 title', async () => {
    const updateTask = vi.fn(async () => ({ ok: true, message: '已保存任务字段。' }));
    renderTasks(updateTask);

    fireEvent.doubleClick(await screen.findByRole('button', { name: triggerName }));
    const input = screen.getByLabelText(inputName) as HTMLInputElement;
    fireEvent.change(input, { target: { value: '新的逾期任务' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(updateTask).toHaveBeenCalledWith('t1', { title: '新的逾期任务' }));
    await waitFor(() => expect(screen.queryByLabelText(inputName)).toBeNull());
  });

  it('Esc 取消不改值，也不发请求', async () => {
    const updateTask = vi.fn(async () => ({ ok: true, message: '已保存任务字段。' }));
    renderTasks(updateTask);

    fireEvent.doubleClick(await screen.findByRole('button', { name: triggerName }));
    const input = screen.getByLabelText(inputName);
    fireEvent.change(input, { target: { value: '临时标题' } });
    fireEvent.keyDown(input, { key: 'Escape' });

    expect(updateTask).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: triggerName })).toBeTruthy();
    expect(screen.queryByText('临时标题')).toBeNull();
  });

  it('保存失败（409 已由 store 回滚）后回到原标题，不留半截输入', async () => {
    const updateTask = vi.fn(async () => ({ ok: false, message: '版本已变化，请刷新。' }));
    renderTasks(updateTask);

    fireEvent.doubleClick(await screen.findByRole('button', { name: triggerName }));
    const input = screen.getByLabelText(inputName);
    fireEvent.change(input, { target: { value: '被拒绝的标题' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(updateTask).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByLabelText(inputName)).toBeNull());
    expect(screen.getByRole('button', { name: triggerName })).toBeTruthy();
    expect(screen.queryByText('被拒绝的标题')).toBeNull();
  });
});
