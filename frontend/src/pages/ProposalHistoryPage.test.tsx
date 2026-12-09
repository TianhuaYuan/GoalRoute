import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { StoreContext, type OperationResult, type StoreApi } from '../store';
import type { DemoState, Goal, MockProposal } from '../types';
import { expectThreeBeats } from '../test/narrative';
import { ProposalHistoryPage } from './ProposalHistoryPage';

const mocks = vi.hoisted(() => ({ getAttemptTrace: vi.fn() }));

vi.mock('../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/client')>();
  return { ...actual, getAttemptTrace: mocks.getAttemptTrace };
});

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

function proposal(overrides: Partial<MockProposal> = {}): MockProposal {
  return {
    proposalId: 'p1',
    attemptId: 'a1',
    goalId: 'g1',
    mode: 'INITIAL',
    status: 'PENDING_REVIEW',
    proposalRevision: 1,
    sourceVersion: 'sv-1',
    sourceCapturedAt: '2026-11-01T00:00:00Z',
    summary: '先打基础，再做小项目。',
    diffs: [],
    commands: [],
    draftSummary: '先打基础，再做小项目。',
    draftCommands: [],
    draftDirty: false,
    structureError: null,
    messages: [],
    localNotice: null,
    createdAt: '2026-11-02T10:00:00Z',
    updatedAt: '2026-11-02T10:00:00Z',
    ...overrides,
  };
}

const ok = (message = 'ok'): Promise<OperationResult> => Promise.resolve({ ok: true, message });

function makeStore(state: DemoState, extra: Partial<StoreApi> = {}): StoreApi {
  return {
    mode: 'api',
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
      <MemoryRouter initialEntries={['/goals/g1/proposals']}>
        <Routes>
          <Route path="/goals/:goalId/proposals" element={<ProposalHistoryPage />} />
        </Routes>
      </MemoryRouter>
    </StoreContext.Provider>,
  );
}

const baseState: DemoState = { goals: [goal], stages: [], tasks: [], logs: [], proposals: [] };

describe('ProposalHistoryPage', () => {
  it('没有方案时显示一行空态，并指向生成入口', async () => {
    renderPage(makeStore(baseState));

    expect(await screen.findByText('还没有方案')).toBeTruthy();
    expect(screen.getByRole('link', { name: '生成方案' })).toBeTruthy();
    expectThreeBeats(document.body);
  });

  it('按新到旧列出方案，并显示状态与修订号', async () => {
    renderPage(
      makeStore({
        ...baseState,
        proposals: [
          proposal(),
          proposal({
            proposalId: 'p2',
            status: 'APPLIED',
            proposalRevision: 3,
            createdAt: '2026-11-03T10:00:00Z',
            summary: '已确认的方案。',
          }),
        ],
      }),
    );

    expect(await screen.findByText('共 2 份方案')).toBeTruthy();
    expect(screen.getAllByText('待确认').length).toBeGreaterThan(0);
    expect(screen.getAllByText('已应用').length).toBeGreaterThan(0);
    const rows = within(screen.getByRole('region', { name: '方案列表' })).getAllByRole('button');
    expect(rows[0].textContent).toContain('已确认的方案。');
    expect(rows[0].getAttribute('aria-current')).toBe('true');
    expect(screen.getByRole('heading', { name: /初始规划方案 · 第 3 版/ })).toBeTruthy();
    fireEvent.click(rows[1]);
    expect(rows[1].getAttribute('aria-current')).toBe('true');
    expect(screen.getByRole('heading', { name: /初始规划方案 · 第 1 版/ })).toBeTruthy();
  });

  it('展开后显示摘要，点「读取规划轨迹」会带上目标与尝试 ID', async () => {
    mocks.getAttemptTrace.mockResolvedValue({
      attemptId: 'a1',
      goalId: 'g1',
      status: 'PENDING_REVIEW',
      provider: 'mock',
      mock: true,
      fallbackReason: null,
      startedAt: '2026-11-02T10:00:00Z',
      finishedAt: '2026-11-02T10:00:05Z',
      steps: [
        {
          sequence: 1,
          step: 'snapshot',
          status: 'OK',
          provider: 'mock',
          durationMs: 3,
          detail: {},
          recordedAt: '2026-11-02T10:00:01Z',
        },
        {
          sequence: 2,
          step: 'TOOL_CALL',
          status: 'OK',
          provider: 'openai',
          durationMs: 2,
          detail: { tool: 'get_weekly_load' },
          recordedAt: '2026-11-02T10:00:02Z',
        },
      ],
    });
    renderPage(makeStore({ ...baseState, proposals: [proposal()] }));

    fireEvent.click(await screen.findByRole('button', { name: /先打基础/ }));
    expect(within(screen.getByRole('region', { name: '所选方案' })).getByText('先打基础，再做小项目。')).toBeTruthy();
    expect(screen.getByText('没有改动')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '读取规划轨迹' }));

    await waitFor(() => expect(mocks.getAttemptTrace).toHaveBeenCalledWith('g1', 'a1'));
    expect(await screen.findByText('snapshot')).toBeTruthy();
    expect(screen.getByText('检查每周负载')).toBeTruthy();
  });

  it('Mock 数据源不展示轨迹按钮，也不编造轨迹', async () => {
    renderPage(makeStore({ ...baseState, proposals: [proposal()] }, { mode: 'mock' }));

    fireEvent.click(await screen.findByRole('button', { name: /先打基础/ }));

    expect(screen.queryByRole('button', { name: '读取规划轨迹' })).toBeNull();
    expect(screen.getByRole('region', { name: '规划轨迹' })).toBeTruthy();
    expect(screen.queryByText('这次尝试没有留下轨迹步骤。')).toBeNull();
  });

  it('在当前目标内查找方案，过滤同步更新详情，空结果可以清除', () => {
    renderPage(makeStore({ ...baseState, proposals: [
      proposal(),
      proposal({ proposalId: 'p2', status: 'REJECTED', summary: '减少每周练习' }),
      proposal({ proposalId: 'other', goalId: 'g2', summary: '另一目标' }),
    ] }));
    const search = screen.getByRole('searchbox', { name: '查找方案' });
    fireEvent.change(search, { target: { value: '已放弃' } });
    const detail = screen.getByRole('region', { name: '所选方案' });
    expect(within(detail).getByText('减少每周练习')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '确认应用' })).toBeNull();
    fireEvent.change(search, { target: { value: '另一目标' } });
    expect(screen.getByText('找到 0 份方案')).toBeTruthy();
    expect(screen.queryByRole('region', { name: '所选方案' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '清除搜索' }));
    expect(screen.getByText('共 2 份方案')).toBeTruthy();
  });

  it('历史使用当时的字段快照，缺少尝试 ID 时说明轨迹不可查', () => {
    const stageDiff = {
      operation: 'UPDATE', entityType: 'STAGE', targetId: 's1', localRef: null,
      before: { title: '旧阶段', order: 1 }, after: { title: '建议的阶段名', order: 1 },
      fieldChanges: [{ path: 'title', before: '旧阶段', after: '建议的阶段名' }], reason: null,
    } as const;
    renderPage(makeStore({ ...baseState,
      stages: [{ goalId: goal.goalId, stageId: 's1', title: '后来改过的阶段名', order: 1 }],
      proposals: [proposal({ attemptId: undefined, diffs: [{ ...stageDiff, fieldChanges: [...stageDiff.fieldChanges] }] })],
    }));
    expect(screen.queryByText('后来改过的阶段名')).toBeNull();
    expect(within(screen.getByRole('region', { name: '方案生成时' })).getByText('旧阶段')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: '当时的建议' })).getByText('建议的阶段名')).toBeTruthy();
    expect(screen.getByText('这份方案没有关联的规划尝试。')).toBeTruthy();
    expect(mocks.getAttemptTrace).not.toHaveBeenCalled();
  });

  it('读取失败时给出错误态与重试，不渲染方案列表', async () => {
    const refresh = vi.fn(async () => {});
    renderPage(makeStore(baseState, { error: '后端不可用', refresh }));

    expect((await screen.findAllByText('读取失败')).length).toBeGreaterThan(0);
    expect(screen.queryByText(/共 \d+ 份方案/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /重\s*试/ }));
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  });
});
