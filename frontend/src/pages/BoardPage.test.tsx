import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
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
    } as unknown as typeof window.ResizeObserver;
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
    <StoreContext.Provider value={store}>
      <MemoryRouter initialEntries={['/goals/g1/board']}>
        <Routes>
          <Route path="/goals/:goalId/board" element={<BoardPage />} />
        </Routes>
      </MemoryRouter>
    </StoreContext.Provider>,
  );
}

function rowOf(taskTitle: string): HTMLElement {
  const row = screen.getAllByText(taskTitle)[0]?.closest('[data-testid="board-row"]');
  return row as HTMLElement;
}

function dragOnto(taskTitle: string, columnLabel: RegExp) {
  const row = rowOf(taskTitle);
  fireEvent.dragStart(row, { dataTransfer: { setData: () => {}, effectAllowed: 'move' } });
  const column = screen.getByLabelText(columnLabel);
  fireEvent.dragOver(column);
  fireEvent.drop(column, { dataTransfer: { getData: () => row.dataset.taskId ?? '' } });
}

describe('BoardPage', () => {
  it('看板任务可以携带上下文进入目标对话', async () => {
    function ChatTarget() { const location = useLocation(); return <p>{location.state?.handoffIntent}</p>; }
    render(<StoreContext.Provider value={makeStore(state, { mode: 'api' })}><MemoryRouter initialEntries={['/goals/g1/board']}><Routes>
      <Route path="/goals/:goalId/board" element={<BoardPage />} /><Route path="/goals/:goalId/sessions" element={<ChatTarget />} />
    </Routes></MemoryRouter></StoreContext.Provider>);
    fireEvent.click(await screen.findByRole('button', { name: '与助手讨论待办任务' }));
    expect(await screen.findByText(/想讨论任务「待办任务」的下一步/)).toBeTruthy();
  });
  it('收起列仅影响展示，拖入任务后展开目标列', async () => {
    const setTaskStatus = vi.fn(() => ok());
    renderPage(makeStore(state, { setTaskStatus }));
    const toggle = await screen.findByRole('button', { name: '进行中 0' });
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(setTaskStatus).not.toHaveBeenCalled();
    dragOnto('待办任务', /进行中列/);
    await waitFor(() => expect(toggle.getAttribute('aria-expanded')).toBe('true'));
    expect(within(screen.getByLabelText('进行中列，共 1 项')).getByLabelText('待办任务的状态')).toBeTruthy();
    expect(setTaskStatus).toHaveBeenCalledTimes(1);
  });

  it('切换阶段只筛选任务，不修改任务状态', async () => {
    const setTaskStatus = vi.fn();
    const other = { ...stage, stageId: 's2', title: '复盘', order: 2 };
    renderPage(makeStore({ ...state, stages: [stage, other], tasks: [tasks[0], { ...tasks[1], stageId: 's2' }] }, { setTaskStatus }));
    const filter = await screen.findByRole('combobox', { name: '阶段' });
    fireEvent.click(filter);
    fireEvent.click(await screen.findByRole('option', { name: '复盘' }));
    expect(screen.queryByText('待办任务')).toBeNull();
    expect(screen.getByLabelText('受阻列，共 1 项')).toBeTruthy();
    fireEvent.click(filter);
    fireEvent.click(await screen.findByRole('option', { name: '全部阶段' }));
    expect(screen.getByLabelText('待办列，共 1 项')).toBeTruthy();
    expect(setTaskStatus).not.toHaveBeenCalled();
  });
  it('按状态分列展示同一份已确认任务，并给出各列计数', async () => {
    renderPage(makeStore(state));

    expect(await screen.findByLabelText('待办列，共 1 项')).toBeTruthy();
    expect(screen.getByLabelText('受阻列，共 1 项')).toBeTruthy();
    expect(screen.getByLabelText('进行中列，共 0 项')).toBeTruthy();
    expect(screen.getByLabelText('已完成列，共 0 项')).toBeTruthy();
    expect(screen.getAllByText('待办任务').length).toBeGreaterThan(0);
    expect(screen.getAllByText('受阻任务').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/1 小时 30 分/).length).toBeGreaterThan(0);
  });

  it('点行尾状态会调用 setTaskStatus，并即时把行移到新列', async () => {
    const setTaskStatus = vi.fn(async () => ({ ok: true, message: '已更新任务状态。' }));
    renderPage(makeStore(state, { setTaskStatus }));

    const select = await screen.findByLabelText('待办任务的状态');
    fireEvent.click(select);
    fireEvent.click(await screen.findByRole('option', { name: '进行中' }));

    await waitFor(() => expect(setTaskStatus).toHaveBeenCalledWith('t1', 'IN_PROGRESS'));
    await waitFor(() =>
      expect(within(screen.getByLabelText('进行中列，共 1 项')).getByText('待办任务')).toBeTruthy(),
    );
    expect(within(screen.getByLabelText('待办列，共 0 项')).queryByText('待办任务')).toBeNull();
  });

  it('拖拽成功：整行移动到目标列，调用同一个状态变更', async () => {
    const setTaskStatus = vi.fn(async () => ({ ok: true, message: '已更新任务状态。' }));
    renderPage(makeStore(state, { setTaskStatus }));

    await screen.findAllByText('待办任务');
    dragOnto('待办任务', /进行中列/);

    await waitFor(() => expect(setTaskStatus).toHaveBeenCalledWith('t1', 'IN_PROGRESS'));
    await waitFor(() =>
      expect(within(screen.getByLabelText(/进行中列/)).getByText('待办任务')).toBeTruthy(),
    );
  });

  it('拖拽失败：行回滚到原列，页内给出原因与重试入口', async () => {
    const setTaskStatus = vi.fn(async () => ({
      ok: false,
      message: '来源版本已变化，请刷新后再试。',
    }));
    renderPage(makeStore(state, { setTaskStatus }));

    await screen.findAllByText('待办任务');
    dragOnto('待办任务', /进行中列/);

    await waitFor(() => expect(screen.getByText(/没能改成「进行中」/)).toBeTruthy());
    expect(screen.getByText(/来源版本已变化/)).toBeTruthy();
    expect(within(screen.getByLabelText(/待办列/)).getByText('待办任务')).toBeTruthy();
    expect(within(screen.getByLabelText(/进行中列/)).queryByText('待办任务')).toBeNull();

    const retry = screen.getByRole('button', { name: /重\s*试/ });
    fireEvent.click(retry);
    await waitFor(() => expect(setTaskStatus).toHaveBeenCalledTimes(2));
    expect(document.querySelector('[data-narrative="three-beat"]')).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('来源版本已变化');
  });

  it('没有已确认任务时给出一行空态与去方案预览入口', async () => {
    renderPage(makeStore({ goals: [goal], stages: [], tasks: [], logs: [], proposals: [] }));

    expect(await screen.findByText('还没有任务')).toBeTruthy();
    expect(screen.getByRole('button', { name: /打开方案预览/ })).toBeTruthy();
    expect(document.querySelector('[data-narrative="three-beat"]')).toBeNull();
  });

  it('目标不存在时给出一行空态与返回列表入口', async () => {
    renderPage(makeStore({ goals: [], stages: [], tasks: [], logs: [], proposals: [] }));

    expect((await screen.findAllByText('找不到这个目标')).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /返回目标列表/ })).toBeTruthy();
    expect(document.querySelector('[data-narrative="three-beat"]')).toBeNull();
  });

  it('读取失败时给出重试，不与「找不到目标」混为一谈', async () => {
    const reset = vi.fn(async () => {});
    renderPage(
      makeStore({ goals: [], stages: [], tasks: [], logs: [], proposals: [] }, {
        error: '服务返回异常（HTTP 500），请重试；若持续失败请联系管理员',
        reset,
      }),
    );

    expect(await screen.findByText('看板读取失败')).toBeTruthy();
    expect(screen.queryByText('找不到这个目标')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /重\s*试/ }));
    await waitFor(() => expect(reset).toHaveBeenCalledTimes(1));
  });

  it('空列只说一句没有任务，且不渲染原生 title 属性', async () => {
    renderPage(makeStore(state));

    const empties = await screen.findAllByText(/^没有.+任务$/);
    expect(empties.length).toBe(2);
    expect(empties[0].closest('[title]')).toBeNull();
  });

  it('点卡片标题进入编辑，失焦保存走同一个字段更新', async () => {
    const updateTask = vi.fn(async () => ({ ok: true, message: '已保存任务字段。' }));
    renderPage(makeStore(state, { updateTask }));

    fireEvent.click(await screen.findByRole('button', { name: '修改「待办任务」的标题' }));
    const input = screen.getByLabelText('「待办任务」的标题');
    fireEvent.change(input, { target: { value: '改名后的待办任务' } });
    fireEvent.blur(input);

    await waitFor(() =>
      expect(updateTask).toHaveBeenCalledWith('t1', { title: '改名后的待办任务' }),
    );
    await waitFor(() => expect(screen.queryByLabelText('「待办任务」的标题')).toBeNull());
  });
});
