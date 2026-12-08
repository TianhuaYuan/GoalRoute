import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StoreContext, type StoreApi } from '../store';
import type { Goal, Task } from '../types';
import { AssistantHomePage } from './AssistantHomePage';
import { ATTENTION_REFRESH_EVENT } from '../hooks/useGoalAttention';

const mocks = vi.hoisted(() => ({ getAssistantObservations: vi.fn(), extractGoalDraft: vi.fn() }));
vi.mock('../api/client', async (importOriginal) => ({
  ...await importOriginal<typeof import('../api/client')>(), getAssistantObservations: mocks.getAssistantObservations,
  extractGoalDraft: mocks.extractGoalDraft,
}));
afterEach(() => { cleanup(); vi.clearAllMocks(); sessionStorage.clear(); });
const goal = (id: string, title: string): Goal => ({ goalId: id, title, ownerLabel: '', category: '',
  priority: '中', dueDate: '2026-12-31', weeklyAvailableMinutes: 120, completionCriteria: '', sourceVersion: 'sv-1', createdAt: '' });
function renderHome(goals: Goal[], error: string | null = null, tasks: Task[] = [], calendarFails = false) {
  const refresh = vi.fn(async () => {});
  const items = goals.flatMap(item => {
    const matching = tasks.filter(task => task.goalId === item.goalId);
    const blockedCount = matching.filter(task => task.status === 'BLOCKED').length;
    const overdueCount = matching.filter(task => task.status !== 'COMPLETED' && task.dueDate && task.dueDate < '2026-11-04').length;
    return blockedCount || overdueCount ? [{ goalId: item.goalId, goalTitle: item.title, blockedCount, overdueCount }] : [];
  });
  if (calendarFails) mocks.getAssistantObservations.mockRejectedValue(new Error('offline'));
  else mocks.getAssistantObservations.mockResolvedValue({ generatedAt: '', today: '2026-11-04', timezone: 'Asia/Shanghai', items });
  const store = { mode: 'api', loading: false, error, refresh,
    state: { goals, stages: [], tasks, logs: [], proposals: [] } } as unknown as StoreApi;
  function GoalTarget() { const location = useLocation(); return <><div>创建目标</div><p>{location.state?.goalDraft?.title}</p></>; }
  render(<StoreContext.Provider value={store}><MemoryRouter initialEntries={['/assistant']}><Routes>
    <Route path="/assistant" element={<AssistantHomePage />} />
    <Route path="/goals/:goalId/sessions" element={<div>目标对话</div>} />
    <Route path="/goals/new" element={<GoalTarget />} />
  </Routes></MemoryRouter></StoreContext.Provider>);
  return refresh;
}
describe('目标助手入口', () => {
  it('没有目标时提供创建入口', () => {
    renderHome([]);
    fireEvent.click(screen.getByRole('link', { name: '手动创建目标' }));
    expect(screen.getByText('创建目标')).toBeTruthy();
  });
  it('用一句话整理目标并将草稿交给创建页面检查', async () => {
    mocks.extractGoalDraft.mockResolvedValue({ title: '学习 Python', category: null, priority: null,
      dueDate: null, weeklyAvailableMinutes: 240, completionCriteria: null });
    renderHome([]);
    fireEvent.change(screen.getByLabelText('你的目标'), { target: { value: '学习 Python，每周 4 小时' } });
    fireEvent.click(screen.getByRole('button', { name: '整理目标草稿' }));
    expect(await screen.findByText('学习 Python')).toBeTruthy();
    expect(mocks.extractGoalDraft).toHaveBeenCalledWith('学习 Python，每周 4 小时');
  });

  it('整理失败时保留输入并提供手动创建入口', async () => {
    mocks.extractGoalDraft.mockRejectedValueOnce(new Error('模型不可用'));
    renderHome([]);
    fireEvent.change(screen.getByLabelText('你的目标'), { target: { value: '学习 Python' } });
    fireEvent.click(screen.getByRole('button', { name: '整理目标草稿' }));
    expect(await screen.findByText('模型不可用')).toBeTruthy();
    expect((screen.getByLabelText('你的目标') as HTMLTextAreaElement).value).toBe('学习 Python');
    expect(screen.getByRole('link', { name: '手动创建目标' })).toBeTruthy();
  });
  it('只有一个目标时直接打开其对话', () => {
    renderHome([goal('g1', '学习')]);
    expect(screen.getByText('目标对话')).toBeTruthy();
  });
  it('多个目标时由用户选择', () => {
    renderHome([goal('g1', '学习'), goal('g2', '项目')]);
    expect(screen.getByRole('heading', { name: '今天想推进什么？' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /项目/ }).getAttribute('href')).toBe('/goals/g2/sessions');
  });
  it('目标入口继续上次查看的会话', () => {
    sessionStorage.setItem('goalroute.chat.location.g2', 'older-session');
    renderHome([goal('g1', '学习'), goal('g2', '项目')]);
    expect(screen.getByRole('link', { name: /项目.*开始对话/ }).getAttribute('href')).toBe('/goals/g2/sessions?session=older-session');
  });
  it('多个目标时也能用自然语言整理新目标草稿', async () => {
    mocks.extractGoalDraft.mockResolvedValueOnce({ title: '学习绘画', category: null, priority: null,
      dueDate: null, weeklyAvailableMinutes: 120, completionCriteria: null });
    renderHome([goal('g1', '学习'), goal('g2', '项目')]);
    fireEvent.click(screen.getByText('用一句话添加目标'));
    fireEvent.change(screen.getByLabelText('你的目标'), { target: { value: '学习绘画，每周两小时' } });
    fireEvent.click(screen.getByRole('button', { name: '整理目标草稿' }));
    expect(await screen.findByText('学习绘画')).toBeTruthy();
    expect(mocks.extractGoalDraft).toHaveBeenCalledWith('学习绘画，每周两小时');
  });
  it('加载失败时可重试', () => {
    const refresh = renderHome([], '网络中断');
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(refresh).toHaveBeenCalledOnce();
  });
  it('多目标时提示受阻和逾期任务，并链接到对应对话', async () => {
    const task: Task = { taskId: 't1', goalId: 'g1', stageId: 's1', parentTaskId: null,
      title: '练习', status: 'BLOCKED', dueDate: '2026-11-03', priority: '中', plannedMinutes: 30, completionCriteria: '' };
    renderHome([goal('g1', '学习'), goal('g2', '项目')], null, [task,
      { ...task, taskId: 't2', goalId: 'g2', status: 'COMPLETED' }]);
    expect(await screen.findByText('1 项受阻 · 1 项逾期')).toBeTruthy();
    expect(screen.getByRole('link', { name: /学习.*聊聊下一步/ }).getAttribute('href')).toBe('/goals/g1/sessions');
    expect(screen.queryByRole('link', { name: /项目.*聊聊下一步/ })).toBeNull();
  });
  it('观察接口失败时显示重试入口，目标仍可访问', async () => {
    const task: Task = { taskId: 't1', goalId: 'g1', stageId: 's1', parentTaskId: null,
      title: '练习', status: 'BLOCKED', dueDate: '2026-11-03', priority: '中', plannedMinutes: 30, completionCriteria: '' };
    renderHome([goal('g1', '学习'), goal('g2', '项目')], null, [task], true);
    expect(await screen.findByText('关注提示暂不可用')).toBeTruthy();
    expect(screen.getByRole('link', { name: /学习.*开始对话/ })).toBeTruthy();
    expect(screen.queryByText(/1 项受阻/)).toBeNull();
  });
  it('动态刷新后更新提示，读取失败时移除旧数据', async () => {
    const task: Task = { taskId: 't1', goalId: 'g1', stageId: 's1', parentTaskId: null,
      title: '练习', status: 'BLOCKED', dueDate: null, priority: '中', plannedMinutes: 30, completionCriteria: '' };
    renderHome([goal('g1', '学习'), goal('g2', '项目')], null, [task]);
    expect(await screen.findByText('1 项受阻')).toBeTruthy();
    mocks.getAssistantObservations.mockResolvedValueOnce({ generatedAt: '', today: '2026-11-04', timezone: 'Asia/Shanghai', items: [] });
    fireEvent(window, new Event(ATTENTION_REFRESH_EVENT));
    expect(await screen.findByRole('link', { name: /学习.*开始对话/ })).toBeTruthy();
    await vi.waitFor(() => expect(screen.queryByText('1 项受阻')).toBeNull());
    mocks.getAssistantObservations.mockRejectedValueOnce(new Error('offline'));
    fireEvent(window, new Event(ATTENTION_REFRESH_EVENT));
    expect(await screen.findByText('关注提示暂不可用')).toBeTruthy();
    expect(screen.queryByText('1 项受阻')).toBeNull();
  });
  it('按服务端窗口展示今天与近期到期的目标', async () => {
    mocks.getAssistantObservations.mockResolvedValueOnce({ generatedAt: '', today: '2026-11-04', timezone: 'Asia/Shanghai', dueSoonDays: 2,
      items: [{ goalId: 'g1', goalTitle: '学习', blockedCount: 0, overdueCount: 0, dueTodayCount: 1, dueSoonCount: 2 }] });
    renderHome([goal('g1', '学习'), goal('g2', '项目')]);
    expect(await screen.findByText('1 项今天到期 · 2 项未来 2 天到期')).toBeTruthy();
  });
});
