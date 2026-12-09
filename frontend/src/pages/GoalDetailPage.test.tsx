import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import dayjs from 'dayjs';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { StoreContext, type OperationResult, type StoreApi } from '../store';
import type { DemoState, Goal, GoalAudits, GoalStats } from '../types';
import { GoalShell } from '../components/GoalShell';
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

/** 用相对今天的日期构造夹具，测试不会因运行时钟漂移而失效。 */
const dayFromToday = (offset: number) => dayjs().startOf('day').add(offset, 'day').format('YYYY-MM-DD');

const spineState: DemoState = {
  goals: [goal],
  stages: [
    { stageId: 's1', goalId: 'g1', title: '基础语法', order: 1 },
    { stageId: 's2', goalId: 'g1', title: '项目实战', order: 2 },
  ],
  tasks: [
    {
      taskId: 't1',
      goalId: 'g1',
      stageId: 's1',
      parentTaskId: null,
      title: '变量与类型',
      status: 'COMPLETED',
      dueDate: dayFromToday(-6),
      priority: '中',
      plannedMinutes: 90,
      completionCriteria: '能写出类型示例',
    },
    {
      taskId: 't2',
      goalId: 'g1',
      stageId: 's1',
      parentTaskId: null,
      title: '循环练习',
      status: 'COMPLETED',
      dueDate: dayFromToday(-2),
      priority: '高',
      plannedMinutes: 120,
      completionCriteria: '完成 5 道题',
    },
    {
      taskId: 't3',
      goalId: 'g1',
      stageId: 's2',
      parentTaskId: null,
      title: '命令行工具',
      status: 'TODO',
      dueDate: dayFromToday(-3),
      priority: '高',
      plannedMinutes: 60,
      completionCriteria: '能演示参数解析',
    },
    {
      taskId: 't4',
      goalId: 'g1',
      stageId: 's2',
      parentTaskId: null,
      title: 'CLI 入口',
      status: 'IN_PROGRESS',
      dueDate: dayFromToday(4),
      priority: '中',
      plannedMinutes: 45,
      completionCriteria: '命令行可运行',
    },
  ],
  logs: [],
  proposals: [],
};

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

function pageElement(store: StoreApi, goalId = 'g1') {
  return (
    <StoreContext.Provider value={store}>
      <MemoryRouter initialEntries={[`/goals/${goalId}`]}>
        <Routes>
          <Route path="/goals/:goalId" element={<GoalShell />}>
            <Route index element={<GoalDetailPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </StoreContext.Provider>
  );
}

function renderPage(store: StoreApi, goalId = 'g1') {
  return render(pageElement(store, goalId));
}

describe('GoalDetailPage', () => {
  it('从目标工作区返回上次查看的对话', () => {
    sessionStorage.setItem('goalroute.chat.location.g1', 'old-session');
    renderPage(makeStore());
    expect(screen.getByRole('link', { name: '智能体对话' }).getAttribute('href')).toBe('/goals/g1/sessions?session=old-session');
    sessionStorage.removeItem('goalroute.chat.location.g1');
  });
  it('目标对话保留工作区入口和待确认方案', () => {
    const state = { goals: [goal], stages: [], tasks: [], logs: [], proposals: [{ goalId: 'g1', status: 'PENDING_REVIEW' }] } as unknown as DemoState;
    render(<StoreContext.Provider value={makeStore({}, state)}><MemoryRouter initialEntries={['/goals/g1/sessions']}>
      <Routes><Route path="/goals/:goalId" element={<GoalShell />}><Route path="sessions" element={<p>对话内容</p>} /></Route></Routes>
    </MemoryRouter></StoreContext.Provider>);
    expect(screen.getByRole('link', { name: '方案待确认' }).getAttribute('href')).toBe('/goals/g1/planning');
    expect(screen.getByRole('button', { name: '目标工作区' })).toBeTruthy();
    expect(screen.getByText('对话内容')).toBeTruthy();
  });
  it('会话页刷新失败时，目标外框保留子页面以展示已有对话', () => {
    render(<StoreContext.Provider value={makeStore({ error: '网络中断' })}>
      <MemoryRouter initialEntries={['/goals/g1/sessions']}>
        <Routes><Route path="/goals/:goalId" element={<GoalShell />}>
          <Route path="sessions" element={<p>已有对话</p>} />
        </Route></Routes>
      </MemoryRouter>
    </StoreContext.Provider>);
    expect(screen.getByText('已有对话')).toBeTruthy();
    expect(screen.queryByText('目标读取失败')).toBeNull();
  });

  it('展示目标字段与变更历史，并可通过编辑弹窗提交 updateGoal', async () => {
    const updateGoal = vi.fn(async () => ({ ok: true, message: '已保存目标 g1（sourceVersion sv-3）。' }));
    const { container } = renderPage(makeStore({ updateGoal }));

    expect((await screen.findAllByText('八周 Python 基础')).length).toBeGreaterThan(0);
    // 单锚点：完成率数字，不再有四张等权指标卡，也不再包一层 Card。
    expect((await screen.findAllByText('完成率')).length).toBeGreaterThan(0);
    const summary = screen.getByRole('region', { name: '进度摘要' });
    expect(within(summary).getByText('计划')).toBeTruthy();
    expect(within(summary).getByText('已投入')).toBeTruthy();
    expect(within(summary).getByText('逾期')).toBeTruthy();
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
    const summary = screen.getByRole('region', { name: '进度摘要' });
    expect(within(summary).getByText('计划')).toBeTruthy();
    expect(document.querySelector('[data-narrative="three-beat"]')).toBeNull();
  });

  it('审计读取失败时显示错误，不隐藏目标详情', async () => {
    renderPage(
      makeStore({ getAudits: () => Promise.reject(new Error('audits unavailable')) }),
    );

    expect((await screen.findAllByText('八周 Python 基础')).length).toBeGreaterThan(0);
    expect(
      (await screen.findAllByText('变更历史读取失败')).length,
    ).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /重\s*试/ })).toBeTruthy();
    expect(document.querySelector('[data-narrative="three-beat"]')).toBeNull();
  });

  it('目标不存在时显示不可用状态', async () => {
    renderPage(makeStore({}), 'missing');

    expect((await screen.findAllByText('找不到这个目标')).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /返回目标列表/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '编辑目标' })).toBeNull();
    expect(document.querySelector('[data-narrative="three-beat"]')).toBeNull();
  });

  it('路线脊柱按阶段顺序渲染节点：完成阶段收拢、逾期任务下沉', async () => {
    renderPage(makeStore({}, spineState));

    const nodes = (await screen.findAllByTestId('spine-node')) as HTMLElement[];
    expect(nodes).toHaveLength(2);
    expect(nodes[0].querySelector('details')?.open).toBe(false);
    expect(nodes[1].querySelector('details')?.open).toBe(true);
    fireEvent.click(nodes[0].querySelector('summary')!);
    expect(nodes[0].querySelector('details')?.open).toBe(true);
    expect(nodes.map((node) => node.dataset.state)).toEqual(['complete', 'overdue']);
    expect(within(nodes[0]).getByText('基础语法')).toBeTruthy();
    expect(within(nodes[1]).getByText('项目实战')).toBeTruthy();

    // 完成阶段：任务行收拢（settled），不再占用整行高度。
    const settled = within(nodes[0]).getAllByTestId('spine-task');
    expect(settled.every((row) => row.dataset.due === 'completed')).toBe(true);

    // 逾期任务：单独下沉，并在行内给出相对时间与「1 小时 30 分」式时长。
    const overdueRow = within(nodes[1]).getByText('命令行工具').closest('[data-testid="spine-task"]');
    expect(overdueRow?.getAttribute('data-due')).toBe('overdue');
    expect(overdueRow?.querySelector('.spine__task--sink')).toBeTruthy();
    expect(within(nodes[0]).getByText(/1 小时 30 分/)).toBeTruthy();
    expect(within(nodes[1]).getAllByText(/逾期 3 天/).length).toBeGreaterThan(0);
    expect(overdueRow?.querySelector('.spine__status--todo')).toBeTruthy();
  });

  it('路线脊柱的每个任务行可键盘聚焦，并给出精确期限', async () => {
    renderPage(makeStore({}, spineState));

    const row = (await screen.findAllByTestId('spine-task'))[0] as HTMLElement;
    const link = row.querySelector('a') as HTMLAnchorElement;
    expect(link).toBeTruthy();
    expect(link.getAttribute('href')).toBe('/goals/g1/execution?taskId=t1');
    // 可访问名直接用链接内容（标题 + 读屏状态 + 期限），避免 aria-label 与可见文字不一致
    expect(link.getAttribute('aria-label')).toBeNull();
    expect(link.textContent).toMatch(/变量与类型/);
    expect(link.textContent).toMatch(/已完成/);
    expect(link.getAttribute('title')).toContain(dayFromToday(-6));
    expect(link.tabIndex).toBe(0);
    expect(row.dataset.due).toBe('completed');
  });

  it('没有阶段时路线脊柱给出一行空态与生成初始计划入口', async () => {
    renderPage(makeStore({}));

    expect((await screen.findAllByText('八周 Python 基础')).length).toBeGreaterThan(0);
    expect(screen.getByRole('region', { name: '路线' })).toBeTruthy();
    expect(screen.getByText('还没有阶段和任务')).toBeTruthy();
    expect(screen.getByRole('button', { name: /生成初始计划/ })).toBeTruthy();
    expect(document.querySelector('[data-narrative="three-beat"]')).toBeNull();
  });

  it('变更历史为空时说明确认之后会出现记录', async () => {
    renderPage(
      makeStore({
        getAudits: async () => ({ goalId: 'g1', sourceVersion: 'sv-2', items: [] }),
      }),
    );

    expect(await screen.findByText('还没有变更记录')).toBeTruthy();
    expect(screen.getByRole('link', { name: /打开方案预览/ })).toBeTruthy();
    expect(document.querySelector('[data-narrative="three-beat"]')).toBeNull();
  });

  it('读取在 300ms 内完成时不显示骨架屏', async () => {
    const { rerender } = renderPage({ ...makeStore({}), loading: true });
    expect(screen.queryByTestId('delayed-skeleton')).toBeNull();

    rerender(pageElement(makeStore({})));
    expect((await screen.findAllByText('八周 Python 基础')).length).toBeGreaterThan(0);

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 360));
    });
    expect(screen.queryByTestId('delayed-skeleton')).toBeNull();
  });

  it('读取超过 300ms 时显示骨架屏', async () => {
    renderPage({ ...makeStore({}), loading: true });

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 360));
    });
    expect(screen.getByTestId('delayed-skeleton')).toBeTruthy();
  });

  it('窄容器里把当前页签滚进视野，换页后再对齐一次', () => {
    const original = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function () {
      const box = (left: number, right: number) =>
        ({
          left,
          right,
          top: 0,
          bottom: 36,
          width: right - left,
          height: 36,
          x: left,
          y: 0,
          toJSON() {
            return {};
          },
        }) as DOMRect;
      if (this.getAttribute('aria-label') === '目标视图') return box(0, 200);
      if (this.getAttribute('aria-current') === 'page') return box(420, 500);
      return original.call(this);
    };

    try {
      render(
        <StoreContext.Provider value={makeStore({})}>
          <MemoryRouter initialEntries={['/goals/g1/proposals']}>
            <Routes>
              <Route path="/goals/:goalId" element={<GoalShell />}>
                <Route path="proposals" element={<div>历史</div>} />
                <Route path="planning" element={<div>方案</div>} />
              </Route>
            </Routes>
          </MemoryRouter>
        </StoreContext.Provider>,
      );

      const nav = screen.getByRole('navigation', { name: '目标视图' });
      expect(nav.scrollLeft).toBeGreaterThan(200);
      const afterFirst = nav.scrollLeft;

      fireEvent.click(screen.getByRole('link', { name: '方案预览' }));
      expect(screen.getByRole('link', { name: '方案预览' }).getAttribute('aria-current')).toBe('page');
      expect(nav.scrollLeft).toBeGreaterThan(afterFirst);
    } finally {
      HTMLElement.prototype.getBoundingClientRect = original;
    }
  });
});
