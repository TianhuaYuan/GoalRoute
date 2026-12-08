import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as api from '../api/client';
import { StoreContext, type OperationResult, type StoreApi } from '../store';
import type { DemoState, Goal, MockProposal } from '../types';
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
  vi.restoreAllMocks();
  sessionStorage.clear();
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
  it('刷新后可用原请求编号查询上次确认结果', async () => {
    const key = '2dd1a239-4b36-4d82-b471-1513f72d46aa';
    sessionStorage.setItem('goalroute.confirmation-key.p1.1', key);
    const check = vi.spyOn(api, 'checkConfirmationRequest').mockResolvedValue({ confirmationId: 'c1', proposalId: 'p1',
      status: 'PROCESSING', replayed: false, appliedAt: null, sourceVersion: 'sv-1', currentVersion: null,
      appliedEntities: null, savedError: null, readback: null, retryAfterSeconds: 1 });
    const refresh = vi.fn(async () => {});
    renderPage(makeStore({ goals: [goal], stages: [], tasks: [], logs: [], proposals: [pendingProposal] }, { mode: 'api', refresh }));
    fireEvent.click(screen.getByRole('button', { name: '查询上次确认结果' }));
    expect(await screen.findByText('方案正在处理，请稍后刷新页面查看状态。')).toBeTruthy();
    expect(check).toHaveBeenCalledWith('p1', key);
    expect(refresh).toHaveBeenCalled();
  });
  it('待核实方案可重新查询确认结果并刷新工作区', async () => {
    const check = vi.spyOn(api, 'checkConfirmation').mockResolvedValue({ confirmationId: 'c1', proposalId: 'p1',
      status: 'APPLIED', replayed: false, appliedAt: null, sourceVersion: 'sv-1', currentVersion: 'sv-2',
      appliedEntities: [], savedError: null, readback: { goalId: 'g1', stages: [], tasks: [] }, retryAfterSeconds: null });
    const refresh = vi.fn(async () => {});
    const pending = { ...pendingProposal, status: 'APPLIED' as const, confirmationPending: true,
      confirmationId: 'c1', localNotice: '方案已提交，但暂时无法核实结果。' };
    renderPage(makeStore({ goals: [goal], stages: [], tasks: [], logs: [], proposals: [pending] }, { mode: 'api', refresh }));
    expect(screen.getByRole('button', { name: '查看当前任务' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '查看方案历史' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '重新核实结果' }));
    expect(await screen.findByText(/方案已应用/)).toBeTruthy();
    expect(check).toHaveBeenCalledWith('p1', 'c1');
    expect(refresh).toHaveBeenCalled();
  });
  it('刷新后找不到请求时以相同编号和要求重试', async () => {
    sessionStorage.setItem('goalroute.planning.g1', JSON.stringify({ goalId: 'g1', requestId: 'original', kind: 'initial', intent: '每周少一些任务' }));
    vi.spyOn(api, 'findAttempt').mockRejectedValue(new api.HttpError(404, 'RESOURCE_NOT_FOUND', 'missing'));
    const generateInitial = vi.fn(async () => ({ ok: true, message: '已恢复方案' }));
    renderPage(makeStore({ goals: [goal], stages: [], tasks: [], logs: [], proposals: [] }, { mode: 'api', generateInitial }));
    fireEvent.click(screen.getByRole('button', { name: '查询上次生成' }));
    fireEvent.click(await screen.findByRole('button', { name: '使用原请求重试' }));
    await waitFor(() => expect(generateInitial).toHaveBeenCalledWith('g1', '每周少一些任务', 'original'));
    await waitFor(() => expect(sessionStorage.getItem('goalroute.planning.g1')).toBeNull());
  });

  it('刷新后可以取消仍在运行的生成请求', async () => {
    sessionStorage.setItem('goalroute.planning.g1', JSON.stringify({ goalId: 'g1', requestId: 'original', kind: 'initial', intent: '' }));
    const attempt = { attemptId: 'a1', goalId: 'g1', clientRequestId: 'original', mode: 'INITIAL' as const,
      status: 'RUNNING' as const, proposalId: null, startedAt: '', deadlineAt: '', finishedAt: null, failure: null };
    vi.spyOn(api, 'findAttempt').mockResolvedValue(attempt);
    const cancel = vi.spyOn(api, 'cancelAttempt').mockResolvedValue({ ...attempt, status: 'CANCELLED' });
    renderPage(makeStore({ goals: [goal], stages: [], tasks: [], logs: [], proposals: [] }, { mode: 'api' }));
    fireEvent.click(screen.getByRole('button', { name: '取消上次生成' }));
    await waitFor(() => expect(cancel).toHaveBeenCalledWith('g1', 'a1'));
    expect(await screen.findByText(/上次生成已结束：CANCELLED/)).toBeTruthy();
    expect(sessionStorage.getItem('goalroute.planning.g1')).toBeNull();
  });

  it('内置规划方案提示自然语言要求可能未被采用', async () => {
    renderPage(makeStore({ goals: [goal], stages: [], tasks: [], logs: [],
      proposals: [{ ...pendingProposal, summary: 'Planner output via provider=deterministic.' }] }, { mode: 'api' }));
    expect(await screen.findByText('当前方案由内置规划生成')).toBeTruthy();
    expect(screen.getByText(/内置规划不理解本次自然语言要求/)).toBeTruthy();
  });
  it('从对话带入的规划要求可编辑，并传给生成接口', async () => {
    const generateInitial = vi.fn(async () => ({ ok: true, message: '已生成待审方案。' }));
    const store = makeStore({ goals: [goal], stages: [], tasks: [], logs: [], proposals: [] },
      { mode: 'api', generateInitial });
    render(<StoreContext.Provider value={store}>
      <MemoryRouter initialEntries={[{ pathname: '/goals/g1/planning', state: { intent: '这周减少任务', originSessionId: 's1' } }]}>
        <Routes><Route path="/goals/:goalId/planning" element={<PlanningPage />} /></Routes>
      </MemoryRouter>
    </StoreContext.Provider>);
    const field = screen.getByLabelText('本次规划要求（可选）') as HTMLTextAreaElement;
    expect(screen.getByRole('link', { name: '返回原对话' }).getAttribute('href')).toBe('/goals/g1/sessions?session=s1');
    expect(field.value).toBe('这周减少任务');
    fireEvent.change(field, { target: { value: '这周每天只能学习半小时' } });
    fireEvent.click(screen.getByRole('button', { name: '生成初始计划' }));
    await waitFor(() => expect(generateInitial).toHaveBeenCalledWith('g1', '这周每天只能学习半小时', expect.any(String)));
  });

  it('生成中可取消对应尝试，并等待原请求结束', async () => {
    let finish!: (result: OperationResult) => void;
    const generateInitial = vi.fn((_goal: string, _intent?: string, _requestId?: string) =>
      new Promise<OperationResult>(resolve => { finish = resolve; }));
    const attempt = { attemptId: 'a1', goalId: 'g1', clientRequestId: 'request', mode: 'INITIAL' as const,
      status: 'RUNNING' as const, proposalId: null, startedAt: '', deadlineAt: '', finishedAt: null, failure: null };
    const lookup = vi.spyOn(api, 'findAttempt').mockResolvedValue(attempt);
    const cancel = vi.spyOn(api, 'cancelAttempt').mockResolvedValue({ ...attempt, status: 'CANCELLED' });
    renderPage(makeStore({ goals: [goal], stages: [], tasks: [], logs: [], proposals: [] },
      { mode: 'api', generateInitial }));
    fireEvent.click(screen.getByRole('button', { name: '生成初始计划' }));
    const requestId = generateInitial.mock.calls[0][2];
    fireEvent.click(screen.getByRole('button', { name: '取消生成' }));
    await waitFor(() => expect(cancel).toHaveBeenCalledWith('g1', 'a1'));
    expect(lookup).toHaveBeenCalledWith('g1', requestId);
    expect(await screen.findByText('已取消，正在等待当前请求结束。')).toBeTruthy();
    await act(async () => finish({ ok: true, message: '已取消生成，正式任务未改变。' }));
    expect(screen.queryByRole('button', { name: '取消生成' })).toBeNull();
  });

  it('取消时请求尚未建立，提示用户可重试', async () => {
    let finish!: (result: OperationResult) => void;
    const generateInitial = vi.fn(() => new Promise<OperationResult>(resolve => { finish = resolve; }));
    vi.spyOn(api, 'findAttempt').mockRejectedValue(new api.HttpError(404, 'RESOURCE_NOT_FOUND', 'missing'));
    const cancel = vi.spyOn(api, 'cancelAttempt');
    renderPage(makeStore({ goals: [goal], stages: [], tasks: [], logs: [], proposals: [] },
      { mode: 'api', generateInitial }));
    fireEvent.click(screen.getByRole('button', { name: '生成初始计划' }));
    fireEvent.click(screen.getByRole('button', { name: '取消生成' }));
    expect(await screen.findByText(/生成请求仍在建立，请稍后重试取消/)).toBeTruthy();
    expect(cancel).not.toHaveBeenCalled();
    expect((screen.getByRole('button', { name: '取消生成' }) as HTMLButtonElement).disabled).toBe(false);
    await act(async () => finish({ ok: false, message: '测试结束' }));
  });

  it('空起点显示说明，点击生成初始计划会调用 generateInitial', async () => {
    const generateInitial = vi.fn(async () => ({ ok: true, message: '已生成待审方案。' }));
    renderPage(
      makeStore({ goals: [goal], stages: [], tasks: [], logs: [], proposals: [] }, { generateInitial }),
    );

    expect((await screen.findAllByText('没有待确认方案')).length).toBeGreaterThan(0);
    // 保证性说明收进帮助，不再占正文
    expect(screen.queryByText(/原执行记录不会被清掉/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '生成初始计划' }));

    await waitFor(() => expect(generateInitial).toHaveBeenCalledWith('g1'));
  });

  it('存在待确认方案时显示「待确认方案，尚未生效」', async () => {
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
      (await screen.findAllByText('待确认方案，尚未生效')).length,
    ).toBeGreaterThan(0);
  });

  it('读取失败时给出重试入口', async () => {
    const refresh = vi.fn(async () => {});
    renderPage(
      makeStore({ goals: [], stages: [], tasks: [], logs: [], proposals: [] }, { error: '后端不可用', refresh }),
    );

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('读取失败');
    expect(screen.queryByRole('table')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /重\s*试/ }));

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  });

  it('目标不存在时显示不可用状态', async () => {
    renderPage(makeStore({ goals: [], stages: [], tasks: [], logs: [], proposals: [] }), 'missing');

    expect((await screen.findAllByText('找不到这个目标')).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /返回目标列表/ })).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('待审横幅以 role=status 呈现，且不使用 Alert 卡片外壳', async () => {
    const { container } = renderPage(
      makeStore({ goals: [goal], stages: [], tasks: [], logs: [], proposals: [pendingProposalWithDiff] }),
    );

    const statuses = await screen.findAllByRole('status');
    expect(statuses.some((item) => item.textContent?.includes('待确认方案，尚未生效'))).toBe(true);
    expect(screen.getByText('待确认方案，尚未生效').closest('.proposal-banner')).not.toBeNull();
    expect(container.querySelector('.proposal-banner .ant-alert')).toBeNull();
  });

  it('差异区用左右对照阅读呈现，不再堆叠表格', async () => {
    const { container } = renderPage(
      makeStore({ goals: [goal], stages: [], tasks: [], logs: [], proposals: [pendingProposalWithDiff] }),
    );

    expect(await screen.findByRole('heading', { name: '确认后，哪些内容会变？' })).toBeTruthy();
    const before = screen.getByRole('region', { name: '变更前' });
    const after = screen.getByRole('region', { name: '建议变更后' });
    expect(within(before).getByText('期限')).toBeTruthy();
    expect(within(before).getByText('2026-11-20')).toBeTruthy();
    expect(within(after).getByText('2026-11-22')).toBeTruthy();
    expect(screen.getByText('节奏调整')).toBeTruthy();
    expect(container.querySelector('.planning-diff .ant-table')).toBeNull();
    expect(container.querySelector('.diff-connector')).not.toBeNull();
  });

  it('批量新增默认收起，展开可查完成条件且不触发确认', async () => {
    const diffs: MockProposal['diffs'] = ['练习一', '练习二'].map((title, index) => ({
      entityType: 'TASK', operation: 'CREATE', targetId: null, localRef: `new-${index}`, before: null,
      after: { ...taskDraft, title }, reason: '练习语法', fieldChanges: [],
    }));
    const store = makeStore({ goals: [goal], stages: [], tasks: [], logs: [], proposals: [{ ...pendingProposal, diffs }] }, { confirmShownDiffs: vi.fn() });
    const { container } = renderPage(store);
    const list = container.querySelectorAll<HTMLDetailsElement>('.diff-row details');
    expect(list).toHaveLength(2);
    expect(list[0].open).toBe(false);
    fireEvent.click(list[0].querySelector('summary')!);
    expect(list[0].open).toBe(true);
    expect(within(list[0]).getByText(taskDraft.completionCriteria)).toBeTruthy();
    expect(list[1].open).toBe(false);
    expect(store.confirmShownDiffs).not.toHaveBeenCalled();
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

    const before = await screen.findByRole('region', { name: '变更前' });
    const removed = before.querySelector('.diff-column__summary.is-removed');
    expect(removed?.textContent).toContain('临时任务');
    expect(within(screen.getByRole('region', { name: '建议变更后' })).getByText('不再保留')).toBeTruthy();
    expect(screen.getByText(/与目标无关，移出计划/)).toBeTruthy();
  });

  it('新增差异明确标注「原本没有」并用细线连接到建议一侧', async () => {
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

    const before = await screen.findByRole('region', { name: '变更前' });
    expect(within(before).getByText('原本没有')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: '建议变更后' })).getByText(/新增练习/)).toBeTruthy();
    expect(container.querySelector('.diff-connector')).not.toBeNull();
  });

  it('命令编辑区默认折叠，展开后才出现命令字段', async () => {
    renderPage(
      makeStore({ goals: [goal], stages: [], tasks: [], logs: [], proposals: [pendingProposalWithDiff] }),
    );

    const toggle = await screen.findByRole('button', { name: /编辑方案草稿/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByDisplayValue('节奏调整')).toBeNull();

    fireEvent.click(toggle);
    await waitFor(() => expect(screen.getByDisplayValue('节奏调整')).toBeTruthy());
  });

  it('确认按钮关联目标、修订号、变更数量和真实写入范围', () => {
    const confirmShownDiffs = vi.fn();
    renderPage(makeStore(
      { goals: [goal], stages: [], tasks: [], logs: [], proposals: [pendingProposalWithDiff] },
      { mode: 'api', confirmShownDiffs },
    ));
    const button = screen.getByRole('button', { name: '确认应用' });
    const context = document.getElementById(button.getAttribute('aria-describedby')!);
    expect(context?.textContent).toContain('将第 1 版的 1 项变更应用到「八周 Python 基础」');
    expect(context?.textContent).toContain('服务端会重新校验方案');
    expect(confirmShownDiffs).not.toHaveBeenCalled();
  });

  it.each([
    [{ draftDirty: true }, '请先重算'],
    [{ structureError: '任务缺少阶段' }, '结构错误未消除'],
    [{ diffs: [] }, '没有可应用的变更'],
  ] as const)('无法确认时提供原因并阻止调用', (overrides, message) => {
    const confirmShownDiffs = vi.fn();
    const pending = { ...pendingProposalWithDiff, ...overrides } as MockProposal;
    renderPage(makeStore(
      { goals: [goal], stages: [], tasks: [], logs: [], proposals: [pending] }, { confirmShownDiffs },
    ));
    const button = screen.getByRole('button', { name: '确认应用' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    const descriptions = button.getAttribute('aria-describedby')!.split(' ').map(id => document.getElementById(id)?.textContent);
    expect(descriptions.join(' ')).toContain(message);
    fireEvent.click(button);
    expect(confirmShownDiffs).not.toHaveBeenCalled();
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

    fireEvent.click(await screen.findByRole('button', { name: '确认应用' }));

    await waitFor(() => expect(confirmShownDiffs).toHaveBeenCalledWith('p1'));
    const result = await screen.findByText(/已在浏览器内应用差异，未请求后端/);
    expect(result.closest('[role="status"], [role="alert"]')).not.toBeNull();
  });

  it('确认开始后不再显示生成方案时的旧提示', async () => {
    const generateInitial = vi.fn(async () => ({ ok: true, message: '方案已生成，正式任务未改变。' }));
    let finishConfirmation!: (result: OperationResult) => void;
    const confirmShownDiffs = vi.fn(() => new Promise<OperationResult>(resolve => { finishConfirmation = resolve; }));
    const extra = { generateInitial, confirmShownDiffs };
    const base = { goals: [goal], stages: [], tasks: [], logs: [] };
    const { rerender } = renderPage(makeStore({ ...base, proposals: [] }, extra));
    fireEvent.click(screen.getByRole('button', { name: '生成初始计划' }));
    expect(await screen.findByText('方案已生成，正式任务未改变。')).toBeTruthy();
    rerender(pageElement(makeStore({ ...base, proposals: [pendingProposalWithDiff] }, extra)));
    fireEvent.click(screen.getByRole('button', { name: '确认应用' }));
    expect(screen.queryByText('方案已生成，正式任务未改变。')).toBeNull();
    await act(async () => finishConfirmation({ ok: true, message: '方案已应用。' }));
    expect(await screen.findByText('方案已应用。')).toBeTruthy();
  });

  it('读取在 300ms 内完成时不显示骨架屏', async () => {
    const state: DemoState = { goals: [goal], stages: [], tasks: [], logs: [], proposals: [] };
    const { rerender } = renderPage({ ...makeStore(state), loading: true });
    expect(screen.queryByTestId('delayed-skeleton')).toBeNull();

    rerender(pageElement(makeStore(state)));
    expect((await screen.findAllByText('没有待确认方案')).length).toBeGreaterThan(0);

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
