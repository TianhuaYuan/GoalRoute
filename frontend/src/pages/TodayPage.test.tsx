import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StoreContext, type StoreApi } from '../store';
import type { DemoState, ExecutionLog, Goal, Task } from '../types';
import { addDays, todayISO } from '../utils/due';
import { TodayPage } from './TodayPage';
import { createSeedState } from '../mock/seed';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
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

function task(overrides: Partial<Task> & Pick<Task, 'taskId' | 'title'>): Task {
  return {
    goalId: 'g1',
    stageId: 's1',
    parentTaskId: null,
    status: 'TODO',
    dueDate: null,
    priority: '中',
    plannedMinutes: 30,
    completionCriteria: '产出可运行脚本',
    ...overrides,
  };
}

const today = todayISO();

const state: DemoState = {
  goals: [goal],
  stages: [{ stageId: 's1', goalId: 'g1', title: '阶段一', order: 1 }],
  tasks: [
    task({ taskId: 't-old', title: '逾期最久', dueDate: addDays(today, -5) }),
    task({ taskId: 't-new', title: '逾期一天', dueDate: addDays(today, -1) }),
    task({ taskId: 't-today', title: '今天到期', dueDate: today }),
    task({ taskId: 't-done', title: '已完成不该出现', dueDate: addDays(today, -2), status: 'COMPLETED' }),
    task({ taskId: 't-doing', title: '手上在做', status: 'IN_PROGRESS' }),
  ],
  logs: [],
  proposals: [],
};

function log(overrides: Partial<ExecutionLog> & Pick<ExecutionLog, 'logId'>): ExecutionLog {
  return {
    goalId: 'g1',
    taskId: 't-old',
    actualMinutes: 20,
    outcome: '完成内容',
    note: '推进了一点',
    recordedAt: new Date().toISOString(),
    ...overrides,
  };
}

function makeStore(overrides: Partial<StoreApi> = {}): StoreApi {
  const base = {
    mode: 'demo',
    loading: false,
    error: null,
    state,
    refresh: vi.fn(async () => {}),
    addLog: vi.fn(async () => ({ ok: true, message: '已记 30 分钟' })),
    setTaskStatus: vi.fn(async () => ({ ok: true, message: '已标记完成' })),
    updateTask: vi.fn(async () => ({ ok: true, message: '已更新任务' })),
    seedDemoData: vi.fn(async () => ({ ok: true, message: '已填充' })),
  } as unknown as StoreApi;
  return { ...base, ...overrides };
}

function renderPage(store: StoreApi) {
  return render(
    <StoreContext.Provider value={store}>
      <MemoryRouter initialEntries={['/today']}>
        <Routes>
          <Route path="/today" element={<TodayPage />} />
        </Routes>
      </MemoryRouter>
    </StoreContext.Provider>,
  );
}

function listedTitles() {
  return within(screen.getByRole('region', { name: '今天要做' }))
    .getAllByRole('link')
    .filter((link) => link.getAttribute('href')?.includes('/execution?taskId='))
    .map((link) => link.textContent);
}

/** jsdom 没有 PointerEvent，Radix 的 trigger 读不到 button，这里补一个带 button 的 pointerdown。 */
function openRowMenu(title: string) {
  const row = screen.getByRole('link', { name: title }).closest('li') as HTMLElement;
  const trigger = within(row).getByRole('button', { name: `更多操作：${title}` });
  fireEvent(trigger, new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }));
}

describe('TodayPage', () => {
  it('任务菜单可以带着任务上下文进入目标对话', async () => {
    function ChatTarget() { const location = useLocation(); return <p>{location.state?.handoffIntent}</p>; }
    render(<StoreContext.Provider value={makeStore({ mode: 'api' })}><MemoryRouter initialEntries={['/today']}><Routes>
      <Route path="/today" element={<TodayPage />} /><Route path="/goals/:goalId/sessions" element={<ChatTarget />} />
    </Routes></MemoryRouter></StoreContext.Provider>);
    openRowMenu('逾期最久');
    fireEvent.click(await screen.findByRole('menuitem', { name: '和助手讨论' }));
    expect(await screen.findByText(/想讨论任务「逾期最久」的下一步/)).toBeTruthy();
  });
  it('有待审方案但还没有任务时，首要入口只打开审阅，不代替用户确认', () => {
    const seed = createSeedState();
    const store = makeStore({ state: seed });
    renderPage(store);
    expect(within(screen.getByRole('region', { name: '下一步' })).getByRole('link', { name: '审阅方案' }).getAttribute('href')).toBe(`/goals/${seed.goals[0].goalId}/planning`);
    expect(screen.queryByRole('button', { name: '确认应用' })).toBeNull();
    expect(store.setTaskStatus).not.toHaveBeenCalled();
  });

  it('长清单在当前页面展开，不把用户送去目标目录', () => {
    const tasks = Array.from({ length: 10 }, (_, index) => task({ taskId: String(index), title: `事项 ${index}`, dueDate: today }));
    renderPage(makeStore({ state: { ...state, tasks } }));
    expect(listedTitles()).toHaveLength(8);
    fireEvent.click(screen.getByRole('button', { name: '展开其余 2 项任务' }));
    expect(listedTitles()).toHaveLength(10);
  });
  it('逾期按天数倒序、今天到期随后、进行中无期限最后，且已完成的被排除', () => {
    renderPage(makeStore());

    expect(listedTitles()).toEqual(['逾期最久', '逾期一天', '今天到期', '手上在做']);
    expect(screen.getByText('4 件事，约 120 分钟；2 项已逾期')).toBeTruthy();
    expect(screen.getByText('已逾期')).toBeTruthy();
    expect(screen.getByText('今天到期 / 进行中')).toBeTruthy();
  });

  it('顶部只统计今天的执行记录，跨天的不计入', () => {
    renderPage(
      makeStore({
        state: {
          ...state,
          logs: [
            log({ logId: 'l1', actualMinutes: 20 }),
            log({ logId: 'l2', taskId: 't-today', actualMinutes: 45 }),
            log({ logId: 'l3', recordedAt: addDays(today, -1) + 'T02:00:00Z' }),
          ],
        },
      }),
    );

    const ledger = within(screen.getByRole('region', { name: '今日投入' }));
    expect(ledger.getByText('来自 2 条执行记录')).toBeTruthy();
    expect(ledger.getByText('65').textContent).toBe('65分钟');
  });

  it('接口失败渲染错误态而不是空态', () => {
    renderPage(makeStore({ error: '读取目标失败（500）' }));

    expect(screen.getByText('今天读取失败')).toBeTruthy();
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy();
    expect(screen.queryByText('今天没有到期任务')).toBeNull();
    expect(screen.queryByText('还没有目标')).toBeNull();
  });

  it('零目标是空态但不是错误态', () => {
    renderPage(
      makeStore({
        state: { goals: [], stages: [], tasks: [], logs: [], proposals: [] },
      }),
    );

    expect(screen.getByText('还没有目标')).toBeTruthy();
    expect(screen.getByRole('link', { name: '新建目标' }).getAttribute('href')).toBe('/goals/new');
    expect(screen.queryByText('今天读取失败')).toBeNull();
  });

  it('有目标但没有排期时给出空态文案', () => {
    renderPage(
      makeStore({
        state: { ...state, tasks: [task({ taskId: 't-1', title: '未来任务', dueDate: addDays(today, 9) })] },
      }),
    );

    expect(screen.getByText('今天没有到期任务')).toBeTruthy();
  });

  it('展开行内表单后焦点落在实际分钟，Esc 关闭并把焦点还给「记录进展」', () => {
    renderPage(makeStore());

    const row = screen.getByRole('link', { name: '逾期最久' }).closest('li') as HTMLElement;
    const trigger = within(row).getByRole('button', { name: '记录进展' });
    fireEvent.click(trigger);

    const minutesInput = screen.getByLabelText('实际分钟');
    expect(document.activeElement).toBe(minutesInput);

    fireEvent.keyDown(minutesInput, { key: 'Escape' });
    expect(screen.queryByLabelText('实际分钟')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('行内表单按 Enter 提交，与点保存同一路径', async () => {
    const store = makeStore();
    renderPage(store);

    const row = screen.getByText('逾期一天').closest('li') as HTMLElement;
    expect(within(row).getByRole('link', { name: goal.title }).getAttribute('href')).toBe('/goals/g1');
    fireEvent.click(within(row).getByRole('button', { name: '记录进展' }));

    fireEvent.change(screen.getByLabelText('完成内容'), { target: { value: '跑通脚本' } });
    fireEvent.submit(screen.getByLabelText('实际分钟').closest('form') as HTMLFormElement);

    await waitFor(() => expect(store.addLog).toHaveBeenCalledTimes(1));
    expect(store.addLog).toHaveBeenCalledWith(expect.objectContaining({ taskId: 't-new' }));
    expect(store.setTaskStatus).not.toHaveBeenCalled();
  });

  it('行内记录进展：空内容报错，填好后调用 addLog', async () => {
    const store = makeStore();
    renderPage(store);

    const row = screen.getByRole('link', { name: '逾期最久' }).closest('li');
    expect(row).not.toBeNull();
    fireEvent.click(within(row as HTMLElement).getByRole('button', { name: '记录进展' }));

    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(await screen.findByText('请写下完成内容')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('完成内容'), { target: { value: '跑通了第一个脚本' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => expect(store.addLog).toHaveBeenCalledTimes(1));
    expect(store.addLog).toHaveBeenCalledWith(
      expect.objectContaining({
        taskId: 't-old',
        goalId: 'g1',
        actualMinutes: 30,
        note: '跑通了第一个脚本',
        outcome: '完成内容',
      }),
    );
  });

  it('跨过上海零点后提示已跨天，列表原地不动', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    // 相对 fixture 的 today 构造（台账规则 9：不许改断言，漂移改成相对时间），
    // 15:59:58Z 即上海 23:59:58，任何日历日运行都跨同一天零点。
    vi.setSystemTime(new Date(`${today}T15:59:58Z`));

    renderPage(makeStore());
    expect(listedTitles()).toEqual(['逾期最久', '逾期一天', '今天到期', '手上在做']);
    expect(screen.queryByText('已跨天，点此刷新')).toBeNull();

    act(() => {
      vi.advanceTimersByTime(5_000);
    });

    expect(screen.getByRole('button', { name: '已跨天，点此刷新' })).toBeTruthy();
    expect(listedTitles()).toEqual(['逾期最久', '逾期一天', '今天到期', '手上在做']);
  });

  it('逾期行可以从「⋯」延期到今天', async () => {
    const updateTask = vi.fn(async () => ({ ok: true, message: '已延期到今天' }));
    renderPage(makeStore({ updateTask }));

    openRowMenu('逾期最久');

    fireEvent.click(await screen.findByRole('menuitem', { name: '延期到今天' }));
    await waitFor(() => expect(updateTask).toHaveBeenCalledWith('t-old', { dueDate: today }));
    expect(await screen.findByText('已延期到今天')).toBeTruthy();
  });

  it('今天到期的行没有「延期到今天」，可以由「⋯」记录受阻', async () => {
    const setTaskStatus = vi.fn(async () => ({ ok: true, message: '已标记受阻' }));
    renderPage(makeStore({ setTaskStatus }));

    openRowMenu('今天到期');

    await screen.findByRole('menuitem', { name: '记录受阻' });
    expect(screen.queryByRole('menuitem', { name: '延期到今天' })).toBeNull();

    fireEvent.click(screen.getByRole('menuitem', { name: '记录受阻' }));
    await waitFor(() => expect(setTaskStatus).toHaveBeenCalledWith('t-today', 'BLOCKED'));
  });

  it('已受阻的任务不再显示「记录受阻」（BLOCKED→BLOCKED 会被后端拒绝）', async () => {
    renderPage(
      makeStore({
        state: {
          ...state,
          tasks: [task({ taskId: 't-blocked', title: '等接口', dueDate: today, status: 'BLOCKED' })],
        },
      }),
    );

    openRowMenu('等接口');
    await screen.findByRole('menuitem', { name: '打开任务' });
    expect(screen.queryByRole('menuitem', { name: '记录受阻' })).toBeNull();
  });
});
