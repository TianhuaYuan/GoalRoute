import { cleanup, render, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GoalDetailDto, ProposalDto } from '../../api/adapter';
import * as api from '../../api/client';
import { createAppQueryClient } from '../../shared/api/queryClient';
import { useApiWorkspaceStore } from './useApiWorkspaceStore';
import type { V2WorkspaceStore } from './workspaceStore';

vi.mock('../../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/client')>();
  return {
    ...actual,
    listGoals: vi.fn(),
    getGoal: vi.fn(),
    listExecutionLogs: vi.fn(),
    getGoalCalendar: vi.fn(),
    listGoalProposals: vi.fn(),
    updateTaskStatus: vi.fn(),
    createExecutionLog: vi.fn(),
    confirmProposal: vi.fn(),
    rejectProposal: vi.fn(),
    updateProposal: vi.fn(),
    createAttempt: vi.fn(),
    getProposal: vi.fn(),
    createGoal: vi.fn(),
  };
});

const detail: GoalDetailDto = {
  goal: {
    goalId: 'g1',
    title: '八周 Python 基础',
    description: null,
    category: '学习',
    priority: '中',
    dueDate: '2027-02-01',
    weeklyAvailableMinutes: 300,
    completionCriteria: '完成',
    sourceVersion: 'sv-1',
    createdAt: '2026-12-01T10:00:00+08:00',
  },
  stages: [{ stageId: 's1', goalId: 'g1', title: '适应期', order: 1 }],
  tasks: [
    {
      taskId: 't1',
      goalId: 'g1',
      stageId: 's1',
      parentTaskId: null,
      title: '待办任务',
      status: 'TODO',
      dueDate: '2026-12-10',
      priority: '中',
      plannedMinutes: 60,
      completionCriteria: '完成',
    },
  ],
};

const proposal: ProposalDto = {
  proposalId: 'p1',
  attemptId: 'a1',
  goalId: 'g1',
  mode: 'ADJUSTMENT',
  status: 'PENDING_REVIEW',
  proposalRevision: 1,
  sourceVersion: 'sv-1',
  sourceCapturedAt: '',
  summary: '服务端摘要',
  isStale: false,
  createdAt: '',
  updatedAt: '',
  confirmation: null,
  diffs: [
    { operation: 'KEEP', entityType: 'TASK', targetId: 't1', localRef: null, before: { title: '待办任务' }, after: { title: '待办任务' }, fieldChanges: [], reason: null },
    {
      operation: 'CREATE',
      entityType: 'TASK',
      targetId: null,
      localRef: 'new-task-1',
      before: null,
      after: { title: '新任务', dueDate: '2026-12-20', plannedMinutes: 60 },
      fieldChanges: [],
      reason: '新增',
    },
    {
      operation: 'UPDATE',
      entityType: 'TASK',
      targetId: 't1',
      localRef: null,
      before: { title: '待办任务', dueDate: '2026-12-10' },
      after: { title: '待办任务', dueDate: '2026-12-16' },
      fieldChanges: [],
      reason: '顺延',
    },
  ],
};

let store: V2WorkspaceStore | null = null;

function Harness() {
  store = useApiWorkspaceStore();
  return null;
}

async function renderStore() {
  const client = createAppQueryClient();
  const view = render(
    <QueryClientProvider client={client}>
      <Harness />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(store?.loading).toBe(false));
  return view;
}

function mockHappyPath() {
  vi.mocked(api.listGoals).mockResolvedValue([detail.goal]);
  vi.mocked(api.getGoal).mockResolvedValue(detail);
  vi.mocked(api.listExecutionLogs).mockResolvedValue({
    items: [
      {
        logId: 'l1',
        taskId: 't1',
        goalId: 'g1',
        actualMinutes: 25,
        content: '推进',
        blockedReason: null,
        recordedAt: '2026-12-13T10:00:00+08:00',
        createdAt: '2026-12-12T10:00:00+08:00',
      },
    ],
  });
  vi.mocked(api.getGoalCalendar).mockResolvedValue({
    goalId: 'g1',
    sourceVersion: 'sv-1',
    timezone: 'Asia/Shanghai',
    timezoneSource: 'default',
    today: '2026-12-13',
    dueSoonDays: 3,
    events: [],
    weeks: [{ weekStart: '2026-12-07', weekEnd: '2026-12-13', plannedMinutes: 120, capacityMinutes: 300, loadRate: 0.4 }],
    unscheduledTaskCount: 0,
  });
  vi.mocked(api.listGoalProposals).mockResolvedValue([proposal]);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockHappyPath();
});

afterEach(() => {
  cleanup();
  store = null;
});

describe('useApiWorkspaceStore（接口构建的数据源）', () => {
  it('读取目标、任务、执行记录与待审方案，并标明各项操作是否可用', async () => {
    await renderStore();
    expect(store?.goals[0]).toMatchObject({ id: 'g1', completedTasks: 0, totalTasks: 1 });
    expect(store?.tasks[0]).toMatchObject({ stageTitle: '适应期', actualMinutes: 25, dueBadge: 'overdue' });
    expect(store?.logs).toHaveLength(1);
    expect(store?.proposal?.diffs.map((diff) => diff.operation)).toEqual(['CREATE', 'UPDATE']);
    expect(store?.proposal?.weeklyPlannedMinutes).toBe(120);
    expect(store?.loadError).toBeNull();
    expect(store?.capabilities).toMatchObject({ quickAddTask: false, chat: true, routePrompt: true });
  });

  it('待办任务标记完成时先进入进行中，并沿用上一步返回的 sourceVersion', async () => {
    await renderStore();
    vi.mocked(api.updateTaskStatus)
      .mockResolvedValueOnce({ task: detail.tasks[0], sourceVersion: 'sv-2' })
      .mockResolvedValueOnce({ task: detail.tasks[0], sourceVersion: 'sv-3' });
    await store!.toggleTaskComplete('t1');
    expect(vi.mocked(api.updateTaskStatus).mock.calls).toEqual([
      ['t1', { sourceVersion: 'sv-1', status: 'IN_PROGRESS' }],
      ['t1', { sourceVersion: 'sv-2', status: 'COMPLETED' }],
    ]);
  });

  it('确认方案时用差异原样重建命令，幂等键为 UUID', async () => {
    await renderStore();
    vi.mocked(api.confirmProposal).mockResolvedValue({
      confirmationId: 'c1',
      proposalId: 'p1',
      status: 'APPLIED',
      replayed: false,
      appliedAt: null,
      sourceVersion: 'sv-1',
      currentVersion: 'sv-2',
      appliedEntities: null,
      savedError: null,
      readback: { goalId: 'g1', stages: [], tasks: [] },
      retryAfterSeconds: null,
    });
    await store!.confirmProposal();
    const [proposalId, payload, key] = vi.mocked(api.confirmProposal).mock.calls[0];
    expect(proposalId).toBe('p1');
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    expect(payload).toMatchObject({ proposalRevision: 1, sourceVersion: 'sv-1', summary: '服务端摘要' });
    expect(payload.commands).toEqual([
      { operation: 'KEEP', entityType: 'TASK', targetId: 't1', localRef: null, after: null, reason: null },
      { operation: 'CREATE', entityType: 'TASK', targetId: null, localRef: 'new-task-1', after: { title: '新任务', dueDate: '2026-12-20', plannedMinutes: 60 }, reason: '新增' },
      { operation: 'UPDATE', entityType: 'TASK', targetId: 't1', localRef: null, after: { title: '待办任务', dueDate: '2026-12-16' }, reason: '顺延' },
    ]);
  });

  it('移除新增建议时提交去掉该命令后的方案，拒绝方案时携带当前版本', async () => {
    await renderStore();
    vi.mocked(api.updateProposal).mockResolvedValue(proposal);
    vi.mocked(api.rejectProposal).mockResolvedValue({ ...proposal, status: 'REJECTED' });
    await store!.removeProposalDiff('p1:1');
    expect(vi.mocked(api.updateProposal).mock.calls[0][1]).toMatchObject({ proposalRevision: 1, summary: '服务端摘要' });
    expect(vi.mocked(api.updateProposal).mock.calls[0][1].commands.map((command) => command.operation)).toEqual(['KEEP', 'UPDATE']);
    await store!.rejectProposal();
    expect(vi.mocked(api.rejectProposal).mock.calls[0]).toEqual(['p1', { proposalRevision: 1, reason: null }]);
  });

  it('记录投入时为每次提交生成新的幂等键，受阻记录带上受阻原因', async () => {
    await renderStore();
    vi.mocked(api.createExecutionLog).mockResolvedValue({ log: {} as never, sourceVersion: 'sv-2', replayed: false });
    await store!.addExecutionLog('t1', 30, '受阻原因', '等待依赖');
    await store!.addExecutionLog('t1', 15, '完成内容', '推进');
    const calls = vi.mocked(api.createExecutionLog).mock.calls;
    expect(calls[0][1]).toEqual({ actualMinutes: 30, content: '等待依赖', blockedReason: '等待依赖', recordedAt: null });
    expect(calls[1][1]).toEqual({ actualMinutes: 15, content: '推进', blockedReason: null, recordedAt: null });
    expect(calls[0][2]).not.toBe(calls[1][2]);
  });

  it('加载失败时给出原因，401 视为登录失效', async () => {
    vi.mocked(api.listGoals).mockRejectedValue(new api.HttpError(401, 'AUTH_REQUIRED', '请先登录'));
    const client = createAppQueryClient();
    render(
      <QueryClientProvider client={client}>
        <Harness />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(store?.loadError).toBe('登录已失效，请重新登录'));
    expect(store?.sessionExpired).toBe(true);
    expect(store?.loading).toBe(false);
  });

  it('创建目标时提交完整字段，成功后返回 true', async () => {
    await renderStore();
    vi.mocked(api.createGoal).mockResolvedValue({ ...detail.goal, goalId: 'g2', title: '新目标' });
    const saved = await store!.createGoal({
      title: ' 新目标 ',
      category: '学习',
      priority: '高',
      dueDate: '2027-03-01',
      weeklyAvailableMinutes: 120,
      completionCriteria: '完成',
    });
    expect(saved).toBe(true);
    expect(vi.mocked(api.createGoal).mock.calls[0][0]).toEqual({
      title: '新目标',
      category: '学习',
      priority: '高',
      dueDate: '2027-03-01',
      weeklyAvailableMinutes: 120,
      completionCriteria: '完成',
    });
  });

  it('创建目标失败时返回 false，不抛出', async () => {
    await renderStore();
    vi.mocked(api.createGoal).mockRejectedValue(new api.HttpError(409, 'CONFLICT', '保存失败'));
    const saved = await store!.createGoal({
      title: 'a',
      category: 'b',
      priority: '中',
      dueDate: '2027-01-01',
      weeklyAvailableMinutes: 60,
      completionCriteria: 'c',
    });
    expect(saved).toBe(false);
  });

  it('效能复盘序列来自日历周汇总与执行记录', async () => {
    await renderStore();
    expect(store?.analytics?.weeks).toEqual([{ label: '12/07', plannedMinutes: 120, actualMinutes: 25 }]);
    // 2026-12-13 是周日，落在下标 6
    expect(store?.analytics?.dailyMinutes).toEqual([0, 0, 0, 0, 0, 0, 25]);
    expect(store?.analytics?.weekWithinCapacity).toBe(true);
    expect(store?.capabilities.review).toBe(true);
  });

  it('泛化 HTTP 503 保留原幂等键以支持对账，明确 CONFIRMATION_FAILED 才释放换新键', async () => {
    await renderStore();
    vi.mocked(api.confirmProposal)
      .mockRejectedValueOnce(new api.HttpError(503, 'HTTP_503', '网关暂不可用'))
      .mockRejectedValueOnce(new api.HttpError(503, 'CONFIRMATION_FAILED', '确认失败已回滚'))
      .mockResolvedValueOnce({
        confirmationId: 'c-1',
        proposalId: 'p1',
        status: 'APPLIED',
        replayed: false,
        appliedAt: '2026-12-13T10:05:00+08:00',
        sourceVersion: 'sv-1',
        currentVersion: 'sv-2',
        appliedEntities: [],
        savedError: null,
        readback: null,
      });
    await store!.confirmProposal();
    await store!.confirmProposal();
    await store!.confirmProposal();
    const keys = vi.mocked(api.confirmProposal).mock.calls.map((call) => call[2]);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[1]);
  });
});
