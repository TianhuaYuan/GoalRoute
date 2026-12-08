import dayjs from 'dayjs';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { StoreContext, type OperationResult, type StoreApi } from '../store';
import type { DemoState, ExecutionLog, Goal, Stage, Task } from '../types';
import { ExecutionPage } from './ExecutionPage';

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

const task: Task = {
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

const HOUR_MS = 60 * 60 * 1000;

/** 记录时间一律相对当前时间构造，避免 CI 日期推进后 24 小时窗口用例漂移。 */
function logAt(offsetMs: number, logId = 'l1'): ExecutionLog {
  return {
    logId,
    goalId: 'g1',
    taskId: 't1',
    actualMinutes: 45,
    outcome: '完成内容',
    note: '完成了变量与循环练习',
    recordedAt: new Date(Date.now() - offsetMs).toISOString(),
  };
}

/** 「最近一次记录」用短格式：11 月 14 日 09:20；表格按完整日期：2026-11-14 09:20。 */
function displayOf(iso: string): string {
  return dayjs(iso).format('M 月 D 日 HH:mm');
}

function tableTimeOf(iso: string): string {
  return dayjs(iso).format('YYYY-MM-DD HH:mm');
}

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
      totalTasks: 1,
      completedTasks: 0,
      completionRate: 0,
      statusCounts: { TODO: 1, IN_PROGRESS: 0, BLOCKED: 0, COMPLETED: 0 },
      overdueTasks: 0,
      plannedMinutes: 60,
      actualMinutes: 0,
      plannedActualDifference: 60,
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

function renderPage(store: StoreApi, query = '') {
  return render(
    <StoreContext.Provider value={store}>
      <MemoryRouter initialEntries={[`/goals/g1/execution${query}`]}>
        <Routes>
          <Route path="/goals/:goalId/execution" element={<ExecutionPage />} />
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

describe('ExecutionPage', () => {
  it('有执行记录时可带着复盘请求进入目标对话', async () => {
    renderPage(makeStore({ goals: [goal], stages: [stage], tasks: [task], logs: [logAt(HOUR_MS)], proposals: [] }, { mode: 'api' }));
    fireEvent.click(screen.getByRole('link', { name: '和助手复盘' }));
    expect(await screen.findByText(/execution:.*近期的执行记录/)).toBeTruthy();
  });

  it('没有记录时不显示复盘入口', () => {
    renderPage(makeStore({ goals: [goal], stages: [stage], tasks: [task], logs: [], proposals: [] }, { mode: 'api' }));
    expect(screen.queryByRole('link', { name: '和助手复盘' })).toBeNull();
  });
  it('带任务进入时预选任务并聚焦，摘要只累计当前目标的日志', async () => {
    const recent = logAt(HOUR_MS);
    renderPage(makeStore({
      goals: [goal], stages: [stage], tasks: [task], proposals: [],
      logs: [recent, logAt(2 * HOUR_MS, 'l2'), { ...recent, logId: 'other', goalId: 'g2' }],
    }), '?taskId=t1');
    const select = await screen.findByRole('combobox', { name: '任务' });
    expect(select.textContent).toContain(task.title);
    expect(document.activeElement).toBe(select);
    const summary = screen.getByRole('complementary', { name: '记录摘要' });
    expect(summary.textContent).toContain('1 小时 30 分');
    expect(summary.textContent).toContain('已记录 2 次');
    const edit = screen.getAllByRole('button', { name: '编辑' })[0];
    fireEvent.click(edit);
    fireEvent.keyDown(await screen.findByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(document.activeElement).toBe(edit));
  });

  it('没有任务时只给空态与入口，不显示追加表单', async () => {
    renderPage(
      makeStore({ goals: [goal], stages: [stage], tasks: [], logs: [], proposals: [] }),
    );

    expect(await screen.findByText('还没有任务')).toBeTruthy();
    expect((await screen.findAllByText('还没有执行记录')).length).toBeGreaterThan(0);
    expect(screen.getByText('最近一次记录')).toBeTruthy();
    expect(screen.getByRole('button', { name: /打开方案预览/ })).toBeTruthy();
    expect(screen.queryByRole('region', { name: '记录进展' })).toBeNull();
    expect(document.querySelector('[data-narrative="three-beat"]')).toBeNull();
  });

  it('渲染执行记录并在更正弹窗提交 correctLog', async () => {
    const correctLog = vi.fn(async () => ({ ok: true, message: '已更正执行记录。' }));
    const recent = logAt(2 * HOUR_MS);
    renderPage(
      makeStore({ goals: [goal], stages: [stage], tasks: [task], logs: [recent], proposals: [] }, { correctLog }),
    );

    expect((await screen.findAllByText('写第一个脚本')).length).toBeGreaterThan(0);
    expect((await screen.findAllByText('完成了变量与循环练习')).length).toBeGreaterThan(0);
    const shown = tableTimeOf(recent.recordedAt);
    expect((await screen.findAllByText(shown)).length).toBeGreaterThan(0);
    expect(screen.getByText('最近一次记录')).toBeTruthy();
    expect(screen.getByText('最近一次记录').parentElement?.textContent).toContain(
      displayOf(recent.recordedAt).slice(5),
    );

    fireEvent.click(screen.getAllByRole('button', { name: /编\s*辑/ })[0]);
    expect(await screen.findByRole('dialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /保\s*存/ }));

    await waitFor(() => expect(correctLog).toHaveBeenCalledTimes(1));
    expect(correctLog.mock.calls[0]).toEqual([
      't1',
      'l1',
      { actualMinutes: 45, content: '完成了变量与循环练习' },
    ]);
    expect(await screen.findByText('已更正执行记录。')).toBeTruthy();
    expect(screen.getAllByText(/已更正执行记录/).length).toBeGreaterThan(0);
  });

  it('超过 24 小时的记录禁止更正，并说明原因', async () => {
    const stale = logAt(25 * HOUR_MS);
    renderPage(
      makeStore({ goals: [goal], stages: [stage], tasks: [task], logs: [stale], proposals: [] }),
    );

    const button = await screen.findByRole('button', { name: /编\s*辑/ });
    expect(button).toHaveProperty('disabled', true);
    expect(button.getAttribute('title')).toBe('超过 24 小时，不能再编辑');

    fireEvent.click(button);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('读取失败时给出重试入口', async () => {
    const refresh = vi.fn(async () => {});
    renderPage(
      makeStore(
        { goals: [], stages: [], tasks: [], logs: [], proposals: [] },
        { error: '后端不可用', refresh },
      ),
    );

    expect((await screen.findAllByText('读取失败')).length).toBeGreaterThan(0);
    expect(document.querySelector('[data-narrative="three-beat"]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /重\s*试/ }));

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  });

  it('空表单提交时字段标 aria-invalid，并用 aria-describedby 指向错误文案', async () => {
    renderPage(
      makeStore({ goals: [goal], stages: [stage], tasks: [task], logs: [], proposals: [] }),
    );

    fireEvent.click(await screen.findByRole('button', { name: /保\s*存/ }));

    const note = screen.getByLabelText('内容');
    expect(note.getAttribute('aria-invalid')).toBe('true');
    const noteErrorId = note.getAttribute('aria-describedby');
    expect(noteErrorId).toBe('execution-note-error');
    expect(document.getElementById(noteErrorId!)?.textContent).toBe('请写下完成内容或受阻原因');

    const minutes = screen.getByLabelText('投入（分钟）');
    expect(minutes.getAttribute('aria-invalid')).toBe('true');
    const minutesErrorId = minutes.getAttribute('aria-describedby');
    expect(document.getElementById(minutesErrorId!)?.textContent).toBe('请填写实际分钟');

    const taskTrigger = screen.getByLabelText('任务');
    expect(taskTrigger.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(taskTrigger.getAttribute('aria-describedby')!)?.textContent).toBe(
      '请选择任务',
    );
  });

  it('填写小数分钟时提示并阻止提交', async () => {
    const addLog = vi.fn();
    renderPage(
      makeStore({ goals: [goal], stages: [stage], tasks: [task], logs: [], proposals: [] }, { addLog }),
      '?taskId=t1',
    );
    fireEvent.change(screen.getByLabelText('内容'), { target: { value: '完成练习' } });
    fireEvent.change(screen.getByLabelText('投入（分钟）'), { target: { value: '1.5' } });
    fireEvent.click(screen.getByRole('button', { name: /保\s*存/ }));
    expect(screen.getByText('请输入非负整数分钟')).toBeTruthy();
    expect(addLog).not.toHaveBeenCalled();
  });

  it('地址里的 taskId 不属于本目标时给出警示', async () => {
    renderPage(
      makeStore({ goals: [goal], stages: [stage], tasks: [task], logs: [], proposals: [] }),
      '?taskId=nope',
    );

    expect(
      await screen.findByText('链接里的任务不存在'),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: /去任务/ })).toBeTruthy();
    expect(document.querySelector('[data-narrative="three-beat"]')).toBeNull();
  });
});
