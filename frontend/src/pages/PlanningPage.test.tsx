import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App as AntApp } from 'antd';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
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

function renderPage(store: StoreApi, goalId = 'g1') {
  return render(
    <AntApp>
      <StoreContext.Provider value={store}>
        <MemoryRouter initialEntries={[`/goals/${goalId}/planning`]}>
          <Routes>
            <Route path="/goals/:goalId/planning" element={<PlanningPage />} />
          </Routes>
        </MemoryRouter>
      </StoreContext.Provider>
    </AntApp>,
  );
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
    fireEvent.click(screen.getByRole('button', { name: '生成初始计划（原型模拟）' }));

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

  it('目标不存在时显示不可用状态', async () => {
    renderPage(makeStore({ goals: [], stages: [], tasks: [], logs: [], proposals: [] }), 'missing');

    expect((await screen.findAllByText('没有这个目标')).length).toBeGreaterThan(0);
  });
});
