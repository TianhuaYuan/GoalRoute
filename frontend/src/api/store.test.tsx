import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiStoreProvider } from './store';
import { clearConfirmationKeys } from '../confirmation-keys';
import { useDemoStore, type StoreApi } from '../store';
import { DemoSessionProvider } from '../session';
import type { ProposalDiff } from '../types';
import type { ProposalDto } from './adapter';

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | null;
}

type Handler = (call: Call) => Response | Promise<Response>;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let recordedCalls: Call[] = [];

function installFetch(routes: { method: string; pattern: RegExp; handler: Handler }[]): void {
  recordedCalls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const call: Call = {
        url: String(input),
        method: init?.method ?? 'GET',
        headers: (init?.headers as Record<string, string>) ?? {},
        body: typeof init?.body === 'string' ? init.body : null,
      };
      recordedCalls.push(call);
      const route = routes.find((item) => item.method === call.method && item.pattern.test(call.url));
      if (!route) {
        return json({ error: { code: 'NOT_STUBBED', message: `${call.method} ${call.url}` } }, 500);
      }
      return route.handler(call);
    }),
  );
}

const goalDto = {
  goalId: 'g1',
  title: '八周 Python',
  description: null,
  category: '学习',
  priority: '中',
  dueDate: '2026-12-31',
  weeklyAvailableMinutes: 240,
  completionCriteria: '能独立写脚本',
  sourceVersion: 'sv-1',
  createdAt: '2026-11-04T00:00:00Z',
};

const stageDto = { stageId: 's1', goalId: 'g1', title: '阶段一', order: 1 };

const taskDto = {
  taskId: 't1',
  goalId: 'g1',
  stageId: 's1',
  parentTaskId: null,
  title: '写第一个脚本',
  status: 'TODO',
  dueDate: '2026-11-10',
  priority: '中',
  plannedMinutes: 60,
  completionCriteria: '能运行',
};

const logDto = {
  logId: 'l1',
  taskId: 't1',
  goalId: 'g1',
  actualMinutes: 30,
  content: '写完了',
  blockedReason: null,
  recordedAt: '2026-11-04T00:00:00Z',
  createdAt: '2026-11-04T00:00:00Z',
};

const createTaskDiff: ProposalDiff = {
  operation: 'CREATE',
  entityType: 'TASK',
  targetId: null,
  localRef: 'new-task-1',
  before: null,
  after: { title: '读文档', dueDate: '2026-11-10', plannedMinutes: 30 },
  fieldChanges: [],
  reason: '初始计划',
};

const keepDiff: ProposalDiff = {
  operation: 'KEEP',
  entityType: 'TASK',
  targetId: 't1',
  localRef: null,
  before: { title: '写第一个脚本' },
  after: null,
  fieldChanges: [],
  reason: '保留',
};

function proposalDto(overrides: Partial<ProposalDto> = {}): ProposalDto {
  return {
    proposalId: 'p1',
    attemptId: 'a1',
    goalId: 'g1',
    mode: 'INITIAL',
    status: 'PENDING_REVIEW',
    proposalRevision: 1,
    sourceVersion: 'sv-1',
    sourceCapturedAt: '2026-11-04T00:00:00Z',
    summary: '先跑通最小脚本',
    diffs: [createTaskDiff],
    isStale: false,
    createdAt: '2026-11-04T00:00:00Z',
    updatedAt: '2026-11-04T01:00:00Z',
    confirmation: null,
    ...overrides,
  };
}

const attemptDto = {
  attemptId: 'a1',
  goalId: 'g1',
  clientRequestId: 'c1',
  mode: 'INITIAL',
  status: 'PENDING_REVIEW',
  proposalId: 'p1',
  startedAt: '2026-11-04T00:00:00Z',
  deadlineAt: '2026-11-04T00:05:00Z',
  finishedAt: '2026-11-04T00:00:10Z',
  failure: null,
};

const appliedDto = {
  confirmationId: 'c1',
  proposalId: 'p1',
  status: 'APPLIED',
  replayed: false,
  appliedAt: '2026-11-04T00:00:00Z',
  sourceVersion: 'sv-1',
  currentVersion: 'sv-2',
  appliedEntities: [],
  savedError: null,
  readback: { goalId: 'g1', stages: [stageDto], tasks: [taskDto, { ...taskDto, taskId: 't2' }] },
  retryAfterSeconds: null,
};

function standardRoutes(options: {
  proposals?: ProposalDto[];
  executionLogsStatus?: number;
  statsStatus?: number;
  recalcStatus?: number;
  recalcBody?: unknown;
  attemptFailed?: boolean;
  confirmFailure?: { status: number; code: string; message: string };
}) {
  let applied = false;
  const proposals = options.proposals ?? [];
  return {
    routes: [
      {
        method: 'GET',
        pattern: /\/auth\/me$/,
        handler: () => json({ userId: 'u1', email: 'a@b.c', displayName: 'A', timezone: 'Asia/Shanghai' }),
      },
      {
        method: 'GET',
        pattern: /\/goals$/,
        handler: () => json([{ ...goalDto, sourceVersion: applied ? 'sv-2' : 'sv-1' }]),
      },
      {
        method: 'GET',
        pattern: /\/goals\/g1$/,
        handler: () => {
          const count = applied ? 2 : 1;
          const tasks = Array.from({ length: count }, (_, index) => ({ ...taskDto, taskId: `t${index + 1}` }));
          return json({ goal: { ...goalDto, sourceVersion: applied ? 'sv-2' : 'sv-1' }, stages: [stageDto], tasks });
        },
      },
      { method: 'GET', pattern: /\/goals\/g1\/proposals$/, handler: () => json(proposals) },
      {
        method: 'GET',
        pattern: /\/tasks\/t\d+\/execution-logs$/,
        handler: () =>
          options.executionLogsStatus === 500
            ? json({ error: { code: 'E_LOG', message: '读取失败' } }, 500)
            : json({ items: [logDto] }),
      },
      {
        method: 'POST',
        pattern: /\/goals\/g1\/planning-attempts$/,
        handler: () =>
          options.attemptFailed
            ? json({ ...attemptDto, status: 'FAILED', proposalId: null, failure: { code: 'E_PLAN', message: '计划失败' } })
            : json(attemptDto),
      },
      {
        method: 'GET',
        pattern: /\/proposals\/p1$/,
        handler: () => json(proposalDto({ status: applied ? 'APPLIED' : 'PENDING_REVIEW' })),
      },
      {
        method: 'PUT',
        pattern: /\/proposals\/p1$/,
        handler: () =>
          options.recalcStatus && options.recalcStatus >= 400
            ? json(options.recalcBody, options.recalcStatus)
            : json(proposalDto({ proposalRevision: 2, diffs: [createTaskDiff, { ...createTaskDiff, localRef: 'new-task-2' }] })),
      },
      {
        method: 'POST',
        pattern: /\/proposals\/p1\/confirm$/,
        handler: () => {
          if (options.confirmFailure) {
            return json(
              { error: { code: options.confirmFailure.code, message: options.confirmFailure.message } },
              options.confirmFailure.status,
            );
          }
          applied = true;
          return json(appliedDto);
        },
      },
      { method: 'POST', pattern: /\/proposals\/p1\/reject$/, handler: () => json(proposalDto({ status: 'REJECTED' })) },
      {
        method: 'GET',
        pattern: /\/goals\/g1\/stats$/,
        handler: () =>
          options.statsStatus === 422
            ? json({ error: { code: 'INVALID_TIMEZONE', message: '时区无效' } }, 422)
            : json({
                goalId: 'g1',
                sourceVersion: 'sv-1',
                totalTasks: 1,
                completedTasks: 0,
                completionRate: 0,
                plannedMinutes: 60,
                actualMinutes: 30,
                plannedActualDifference: -30,
                overdueTasks: 0,
                statusCounts: { TODO: 1, IN_PROGRESS: 0, BLOCKED: 0, COMPLETED: 0 },
              }),
      },
      {
        method: 'GET',
        pattern: /\/goals\/g1\/calendar/,
        handler: () =>
          json({
            goalId: 'g1',
            sourceVersion: 'sv-1',
            timezone: 'Asia/Shanghai',
            timezoneSource: 'user',
            today: '2026-11-04',
            dueSoonDays: 3,
            events: [],
            weeks: [],
            unscheduledTaskCount: 0,
          }),
      },
    ],
    isApplied: () => applied,
  };
}

let latest: StoreApi | null = null;

function Probe() {
  latest = useDemoStore();
  return null;
}

async function boot(routes: { method: string; pattern: RegExp; handler: Handler }[]) {
  latest = null;
  installFetch(routes);
  render(
    <DemoSessionProvider>
      <ApiStoreProvider>
        <Probe />
      </ApiStoreProvider>
    </DemoSessionProvider>,
  );
  // 会话 me() 成功后才进入，store 才会真正拉取数据；等首屏目标到位再返回。
  await waitFor(() => {
    expect(latest).not.toBeNull();
    expect(latest?.loading).toBe(false);
    expect(latest?.state.goals).toHaveLength(1);
  });
  return () => {
    if (!latest) throw new Error('store 尚未就绪');
    return latest;
  };
}

beforeEach(() => {
  document.cookie = 'XSRF-TOKEN=csrf-token; path=/';
  // 这些用例都在模拟「已登录过的浏览器」：会话 provider 只有看到这个标记才会发 /auth/me。
  window.localStorage.setItem('goalroute.api.entered', '1');
});

afterEach(() => {
  cleanup();
  clearConfirmationKeys();
  vi.unstubAllGlobals();
  window.localStorage.removeItem('goalroute.api.entered');
});

describe('store 首次加载与降级', () => {
  it('映射目标、阶段、任务与执行记录', async () => {
    const api = await boot(standardRoutes({}).routes);
    expect(api().error).toBeNull();
    expect(api().state.goals).toHaveLength(1);
    expect(api().state.goals[0].title).toBe('八周 Python');
    expect(api().state.tasks).toHaveLength(1);
    expect(api().state.logs).toHaveLength(1);
    expect(api().state.logs[0].outcome).toBe('完成内容');
  });

  it('单个任务执行记录读取失败不整页失败', async () => {
    const api = await boot(standardRoutes({ executionLogsStatus: 500 }).routes);
    expect(api().error).toBeNull();
    expect(api().state.goals).toHaveLength(1);
    expect(api().state.logs).toEqual([]);
  });

  it('统计失败与日历读取互相独立，状态不被清空', async () => {
    const api = await boot(standardRoutes({ statsStatus: 422 }).routes);
    await expect(api().getStats('g1')).rejects.toMatchObject({ code: 'INVALID_TIMEZONE' });
    const calendar = await api().getCalendar('g1');
    expect(calendar.timezone).toBe('Asia/Shanghai');
    expect(api().state.goals).toHaveLength(1);
  });
});

describe('生成与重算', () => {
  it('生成后进入待审，正式任务不变', async () => {
    const api = await boot(standardRoutes({}).routes);
    const result = await api().generateInitial('g1');
    expect(result.ok).toBe(true);
    expect(result.message).toContain('已生成待确认方案 p1（修订 1）');
    expect(result.message).toContain('正式任务未改变');
    await waitFor(() => expect(api().state.proposals).toHaveLength(1));
    expect(api().state.proposals[0].status).toBe('PENDING_REVIEW');
    expect(api().state.proposals[0].draftDirty).toBe(false);
    expect(api().state.tasks).toHaveLength(1);
  });

  it('生成尝试未产出方案时提示失败且不新增方案', async () => {
    const api = await boot(standardRoutes({ attemptFailed: true }).routes);
    const result = await api().generateInitial('g1');
    expect(result.ok).toBe(false);
    expect(result.message).toContain('FAILED');
    expect(result.message).toContain('E_PLAN');
    expect(result.message).toContain('计划失败');
    expect(api().state.proposals).toEqual([]);
  });

  it('编辑草稿标记 dirty，放弃后恢复正式命令', async () => {
    const api = await boot(standardRoutes({}).routes);
    await api().generateInitial('g1');
    await waitFor(() => expect(api().state.proposals).toHaveLength(1));
    const summary = api().state.proposals[0].summary;
    api().updateDraft('p1', { summary: '改过的摘要' });
    await waitFor(() => expect(api().state.proposals[0].draftDirty).toBe(true));
    expect(api().state.proposals[0].draftSummary).toBe('改过的摘要');
    api().abandonDraft('p1');
    await waitFor(() => expect(api().state.proposals[0].draftDirty).toBe(false));
    expect(api().state.proposals[0].draftSummary).toBe(summary);
  });

  it('重算成功后修订递增，差异来自服务端', async () => {
    const api = await boot(standardRoutes({}).routes);
    await api().generateInitial('g1');
    await waitFor(() => expect(api().state.proposals).toHaveLength(1));
    api().updateDraft('p1', { summary: '改过的摘要' });
    const result = await api().recalculate('p1');
    expect(result.ok).toBe(true);
    expect(result.message).toContain('方案修订现为 2');
    await waitFor(() => expect(api().state.proposals[0].proposalRevision).toBe(2));
    expect(api().state.proposals[0].diffs).toHaveLength(2);
    expect(api().state.proposals[0].draftDirty).toBe(false);
  });

  it('重算 422 INVALID_PROPOSAL 写入 structureError 并提示违规项', async () => {
    const api = await boot(
      standardRoutes({
        recalcStatus: 422,
        recalcBody: {
          error: {
            code: 'INVALID_PROPOSAL',
            message: '结构不符合要求',
            details: { violations: [{ code: 'V_AFTER', message: 'KEEP 不能带 after' }] },
          },
        },
      }).routes,
    );
    await api().generateInitial('g1');
    await waitFor(() => expect(api().state.proposals).toHaveLength(1));
    api().updateDraft('p1', { summary: '坏命令' });
    const result = await api().recalculate('p1');
    expect(result.ok).toBe(false);
    expect(result.message).toContain('V_AFTER：KEEP 不能带 after');
    await waitFor(() => expect(api().state.proposals[0].structureError).toContain('V_AFTER'));
  });
});

describe('确认与拒绝', () => {
  it('草稿未重算时拒绝确认，且不发确认请求', async () => {
    const api = await boot(standardRoutes({}).routes);
    await api().generateInitial('g1');
    await waitFor(() => expect(api().state.proposals).toHaveLength(1));
    api().updateDraft('p1', { summary: '草稿' });
    const result = await api().confirmShownDiffs('p1');
    expect(result.ok).toBe(false);
    expect(result.message).toContain('尚未重算');
    expect(recordedCalls.some((call) => /\/confirm$/.test(call.url))).toBe(false);
  });

  it('没有可应用变更时拒绝确认，且不发确认请求', async () => {
    const api = await boot(standardRoutes({ proposals: [proposalDto({ proposalId: 'p2', diffs: [keepDiff] })] }).routes);
    const result = await api().confirmShownDiffs('p2');
    expect(result.ok).toBe(false);
    expect(result.message).toContain('没有可应用的变更');
    expect(recordedCalls.some((call) => /\/confirm$/.test(call.url))).toBe(false);
  });

  it('确认成功写入 APPLIED 提示并刷新任务', async () => {
    const suite = standardRoutes({});
    const api = await boot(suite.routes);
    await api().generateInitial('g1');
    await waitFor(() => expect(api().state.proposals).toHaveLength(1));
    const result = await api().confirmShownDiffs('p1');
    expect(result.ok).toBe(true);
    expect(result.message).toContain('方案已应用');
    expect(result.message).toContain('1 个阶段、2 项任务');
    expect(suite.isApplied()).toBe(true);
    await waitFor(() => expect(api().state.proposals[0].status).toBe('APPLIED'));
    expect(api().state.proposals[0].localNotice).toContain('方案已应用');
    await waitFor(() => expect(api().state.tasks).toHaveLength(2));
    const confirmCall = recordedCalls.find((call) => /\/confirm$/.test(call.url));
    expect(confirmCall?.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('恢复页面时复用此前保存在当前标签页的确认编号', async () => {
    const originalKey = '2dd1a239-4b36-4d82-b471-1513f72d46aa';
    sessionStorage.setItem('goalroute.confirmation-key.p1.1', originalKey);
    const api = await boot(standardRoutes({}).routes);
    await api().generateInitial('g1');
    await waitFor(() => expect(api().state.proposals).toHaveLength(1));
    await api().confirmShownDiffs('p1');
    const confirmCall = recordedCalls.find(call => /\/confirm$/.test(call.url));
    expect(confirmCall?.headers['Idempotency-Key']).toBe(originalKey);
  });

  it('确认失败保留待审状态并写入失败提示', async () => {
    const api = await boot(
      standardRoutes({ confirmFailure: { status: 409, code: 'PROPOSAL_ALREADY_APPLIED', message: '已应用' } }).routes,
    );
    await api().generateInitial('g1');
    await waitFor(() => expect(api().state.proposals).toHaveLength(1));
    const result = await api().confirmShownDiffs('p1');
    expect(result.ok).toBe(false);
    expect(result.message).toContain('PROPOSAL_ALREADY_APPLIED');
    expect(api().state.proposals[0].status).toBe('PENDING_REVIEW');
    await waitFor(() => expect(api().state.proposals[0].localNotice).toContain('确认未成功'));
  });

  it('拒绝后状态为 REJECTED，正式任务保持原样', async () => {
    const api = await boot(standardRoutes({}).routes);
    await api().generateInitial('g1');
    await waitFor(() => expect(api().state.proposals).toHaveLength(1));
    const result = await api().rejectPending('p1');
    expect(result.ok).toBe(true);
    expect(result.message).toBe('已放弃，尚未生效。正式任务保持原样。');
    await waitFor(() => expect(api().state.proposals[0].status).toBe('REJECTED'));
    expect(api().state.tasks).toHaveLength(1);
  });
});

describe('行内改标题', () => {
  const patchTitle = (handler: Handler) => ({
    method: 'PATCH',
    pattern: /\/tasks\/t1$/,
    handler,
  });

  it('保存成功：只发 title + sourceVersion，并用返回体更新本地状态', async () => {
    const api = await boot([
      patchTitle(() => json({ task: { ...taskDto, title: '改名后的脚本' }, sourceVersion: 'sv-2' })),
      ...standardRoutes({}).routes,
    ]);

    const result = await api().updateTask('t1', { title: '改名后的脚本' });
    expect(result.ok).toBe(true);
    await waitFor(() => expect(api().state.tasks[0].title).toBe('改名后的脚本'));
    expect(api().state.goals[0].sourceVersion).toBe('sv-2');

    const patch = recordedCalls.find((call) => call.method === 'PATCH');
    expect(JSON.parse(patch?.body ?? '{}')).toEqual({
      sourceVersion: 'sv-1',
      title: '改名后的脚本',
    });
  });

  it('空标题被拒：不发请求，数据不变', async () => {
    const api = await boot(standardRoutes({}).routes);

    const result = await api().updateTask('t1', { title: '   ' });
    expect(result.ok).toBe(false);
    expect(result.message).toBe('标题不能为空。');
    expect(recordedCalls.some((call) => call.method === 'PATCH')).toBe(false);
    expect(api().state.tasks[0].title).toBe('写第一个脚本');
  });

  it('409 SOURCE_VERSION_CONFLICT：回滚原标题并自动重新拉取目标', async () => {
    const routes = [
      patchTitle(() =>
        json({ error: { code: 'SOURCE_VERSION_CONFLICT', message: '来源版本已变化' } }, 409),
      ),
      ...standardRoutes({}).routes,
    ];
    const api = await boot(routes);
    const goalReads = () =>
      recordedCalls.filter((call) => call.method === 'GET' && /\/goals\/g1$/.test(call.url)).length;
    const before = goalReads();

    const result = await api().updateTask('t1', { title: '改名后的脚本' });
    expect(result.ok).toBe(false);
    expect(result.message).toBe('版本已变化，请刷新。');
    await waitFor(() => expect(goalReads()).toBe(before + 1));
    await waitFor(() => expect(api().state.tasks[0].title).toBe('写第一个脚本'));
  });
});
