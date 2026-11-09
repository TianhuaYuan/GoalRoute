import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { StoreContext, type OperationResult, type StoreApi } from '../store';
import type { DemoState, Goal, MockProposal } from '../types';
import { expectThreeBeats } from '../test/narrative';
import { PlanningPage } from './PlanningPage';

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

const pendingProposal: MockProposal = {
  proposalId: 'p1',
  goalId: 'g1',
  mode: 'INITIAL',
  status: 'PENDING_REVIEW',
  proposalRevision: 1,
  sourceVersion: 'sv-1',
  sourceCapturedAt: '2026-11-04T02:00:00Z',
  summary: '初始计划：3 个任务',
  diffs: [],
  commands: [],
  draftSummary: '',
  draftCommands: [],
  draftDirty: false,
  structureError: null,
  messages: [],
  localNotice: null,
  createdAt: '2026-11-04T02:00:00Z',
  updatedAt: '2026-11-04T02:00:00Z',
};

const taskDraft = {
  title: '循环练习',
  stageRef: 's1',
  parentTaskRef: null,
  status: 'TODO' as const,
  dueDate: '2026-11-20',
  priority: '中' as const,
  plannedMinutes: 60,
  completionCriteria: '能独立写 for 循环',
};

const pendingProposalWithDiff: MockProposal = {
  ...pendingProposal,
  summary: '调整计划：把循环练习往后挪两天。',
  diffs: [
    {
      operation: 'UPDATE',
      entityType: 'TASK',
      targetId: 't1',
      localRef: null,
      before: { ...taskDraft },
      after: { ...taskDraft, dueDate: '2026-11-22' },
      fieldChanges: [{ path: 'dueDate', before: '2026-11-20', after: '2026-11-22' }],
      reason: '节奏调整',
    },
  ],
  commands: [{ operation: 'UPDATE', entityType: 'TASK', targetId: 't1', after: { ...taskDraft, dueDate: '2026-11-22' }, reason: '节奏调整' }],
  draftCommands: [
    { operation: 'UPDATE', entityType: 'TASK', targetId: 't1', after: { ...taskDraft, dueDate: '2026-11-22' }, reason: '节奏调整' },
  ],
  messages: [{ id: 'm1', text: '按已确认任务生成调整建议。' }],
};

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

function pageElement(store: StoreApi, goalId = 'g1') {
  return (
    <StoreContext.Provider value={store}>
      <MemoryRouter initialEntries={[`/goals/${goalId}/planning`]}>
        <Routes>
          <Route path="/goals/:goalId/planning" element={<PlanningPage />} />
        </Routes>
      </MemoryRouter>
    </StoreContext.Provider>
  );
}

function renderPage(store: StoreApi, goalId = 'g1') {
  return render(pageElement(store, goalId));
}

describe('PlanningPage', () => {
  it('空起点显示说明，点击生成初始计划会调用 generateInitial', async () => {
    const generateInitial = vi.fn(async () => ({ ok: true, message: '已生成待审方案。' }));
    renderPage(
      makeStore({ goals: [goal], stages: [], tasks: [], logs: [], proposals: [] }, { generateInitial }),
    );

    expect(
      (await screen.findAllByText(/当前没有待审方案，也没有已确认任务/)).length,
    ).toBeGreaterThan(0);
    expectThreeBeats(document.body);
    fireEvent.click(screen.getByRole('button', { name: '生成初始计划' }));

    await waitFor(() => expect(generateInitial).toHaveBeenCalledWith('g1'));
  });

  it('存在待审方案时显示「待审建议，尚未生效」', async () => {
    renderPage(
      makeStore({
        goals: [goal],
        stages: [],
        tasks: [],
        logs: [],
        proposals: [pendingProposal],
      }),
    );

    expect(
      (await screen.findAllByText('待审建议，尚未生效')).length,
    ).toBeGreaterThan(0);
  });

  it('读取失败时给出重试入口', async () => {
    const refresh = vi.fn(async () => {});
    renderPage(
      makeStore({ goals: [], stages: [], tasks: [], logs: [], proposals: [] }, { error: '后端不可用', refresh }),
    );

    expect((await screen.findAllByText('读取失败')).length).toBeGreaterThan(0);
    expectThreeBeats(document.body);
    fireEvent.click(screen.getByRole('button', { name: /重\s*试/ }));

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  });

  it('目标不存在时显示不可用状态', async () => {
    renderPage(makeStore({ goals: [], stages: [], tasks: [], logs: [], proposals: [] }), 'missing');

    expect((await screen.findAllByText('没有这个目标')).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /返回目标列表/ })).toBeTruthy();
    expectThreeBeats(document.body);
  });

  it('待审横幅以 role=status 呈现，且不使用 Alert 卡片外壳', async () => {
    const { container } = renderPage(
      makeStore({ goals: [goal], stages: [], tasks: [], logs: [], proposals: [pendingProposalWithDiff] }),
    );

    const statuses = await screen.findAllByRole('status');
    expect(statuses.some((item) => item.textContent?.includes('待审建议，尚未生效'))).toBe(true);
    expect(screen.getByText('待审建议，尚未生效').closest('.proposal-banner')).not.toBeNull();
    expect(container.querySelector('.proposal-banner .ant-alert')).toBeNull();
  });

  it('差异区用左右对照阅读呈现，不再堆叠表格', async () => {
    const { container } = renderPage(
      makeStore({ goals: [goal], stages: [], tasks: [], logs: [], proposals: [pendingProposalWithDiff] }),
    );

    expect((await screen.findAllByText('演示用服务端差异')).length).toBeGreaterThan(0);
    const before = screen.getByRole('region', { name: '已有计划' });
    const after = screen.getByRole('region', { name: 'AI 建议' });
    expect(within(before).getByText('期限')).toBeTruthy();
    expect(within(before).getByText('2026-11-20')).toBeTruthy();
    expect(within(after).getByText('2026-11-22')).toBeTruthy();
    expect(screen.getByText('节奏调整')).toBeTruthy();
    expect(container.querySelector('.planning-diff .ant-table')).toBeNull();
    expect(container.querySelector('.diff-connector')).not.toBeNull();
  });

  it('删除差异在已有计划一侧加删除线并灰化，右侧写「不再保留」', async () => {
    const deleteDiff: MockProposal = {
      ...pendingProposalWithDiff,
      diffs: [
        {
          operation: 'DELETE',
          entityType: 'TASK',
          targetId: 't2',
          localRef: null,
          before: { ...taskDraft, title: '临时任务' },
          after: null,
          fieldChanges: [],
          reason: '与目标无关，移出计划',
        },
      ],
      commands: [],
      draftCommands: [],
    };
    renderPage(
      makeStore({ goals: [goal], stages: [], tasks: [], logs: [], proposals: [deleteDiff] }),
    );

    const before = await screen.findByRole('region', { name: '已有计划' });
    const removed = before.querySelector('.diff-column__summary.is-removed');
    expect(removed?.textContent).toContain('临时任务');
    expect(within(screen.getByRole('region', { name: 'AI 建议' })).getByText('不再保留')).toBeTruthy();
    expect(screen.getByText(/与目标无关，移出计划/)).toBeTruthy();
  });

  it('新增差异明确标注「原本没有」并用细线连接到 AI 建议', async () => {
    const createDiff: MockProposal = {
      ...pendingProposalWithDiff,
      diffs: [
        {
          operation: 'CREATE',
          entityType: 'TASK',
          targetId: null,
          localRef: 'n1',
          before: null,
          after: { ...taskDraft, title: '新增练习' },
          fieldChanges: [],
          reason: '补齐缺失的练习环节',
        },
      ],
      commands: [],
      draftCommands: [],
    };
    const { container } = renderPage(
      makeStore({ goals: [goal], stages: [], tasks: [], logs: [], proposals: [createDiff] }),
    );

    const before = await screen.findByRole('region', { name: '已有计划' });
    expect(within(before).getByText('原本没有')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'AI 建议' })).getByText(/新增练习/)).toBeTruthy();
    expect(container.querySelector('.diff-connector')).not.toBeNull();
  });

  it('命令编辑区默认折叠，展开后才出现命令字段', async () => {
    renderPage(
      makeStore({ goals: [goal], stages: [], tasks: [], logs: [], proposals: [pendingProposalWithDiff] }),
    );

    const toggle = await screen.findByRole('button', { name: /展开编辑命令/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByDisplayValue('节奏调整')).toBeNull();

    fireEvent.click(toggle);
    await waitFor(() => expect(screen.getByDisplayValue('节奏调整')).toBeTruthy());
  });

  it('确认成功后在页内留下结果，不只依赖自动消失的提示', async () => {
    const confirmShownDiffs = vi.fn(async () => ({
      ok: true,
      message: '演示确认完成：已在浏览器内应用差异，未请求后端。',
    }));
    renderPage(
      makeStore(
        { goals: [goal], stages: [], tasks: [], logs: [], proposals: [pendingProposalWithDiff] },
        { confirmShownDiffs },
      ),
    );

    fireEvent.click(await screen.findByRole('button', { name: '确认并应用' }));

    await waitFor(() => expect(confirmShownDiffs).toHaveBeenCalledWith('p1'));
    const result = await screen.findByText(/已在浏览器内应用差异，未请求后端/);
    expect(result.closest('[role="status"], [role="alert"]')).not.toBeNull();
  });

  it('读取在 300ms 内完成时不显示骨架屏', async () => {
    const state: DemoState = { goals: [goal], stages: [], tasks: [], logs: [], proposals: [] };
    const { rerender } = renderPage({ ...makeStore(state), loading: true });
    expect(screen.queryByTestId('delayed-skeleton')).toBeNull();

    rerender(pageElement(makeStore(state)));
    expect(
      (await screen.findAllByText(/当前没有待审方案，也没有已确认任务/)).length,
    ).toBeGreaterThan(0);

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 360));
    });
    expect(screen.queryByTestId('delayed-skeleton')).toBeNull();
  });

  it('读取超过 300ms 时显示骨架屏', async () => {
    const state: DemoState = { goals: [goal], stages: [], tasks: [], logs: [], proposals: [] };
    renderPage({ ...makeStore(state), loading: true });

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 360));
    });
    expect(screen.getByTestId('delayed-skeleton')).toBeTruthy();
  });
});
