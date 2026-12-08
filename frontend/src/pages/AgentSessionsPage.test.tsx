import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { StoreContext, type OperationResult, type StoreApi } from '../store';
import type { DemoState, Goal } from '../types';
import { AgentSessionsPage, GeneralSessionsPage } from './AgentSessionsPage';
import { GoalNewPage } from './GoalNewPage';
import { TodayPage } from './TodayPage';
import { ModelSettingsPage } from './ModelSettingsPage';
import { ATTENTION_REFRESH_EVENT } from '../hooks/useGoalAttention';
import { HttpError } from '../api/client';
import { goalChatPath } from '../goal-chat-location';

const mocks = vi.hoisted(() => ({
  listAgentSessions: vi.fn(),
  getAgentSession: vi.fn(),
  createAgentSession: vi.fn(),
  renameAgentSession: vi.fn(),
  appendAgentMessage: vi.fn(),
  replyToAgentMessage: vi.fn(),
  updateTaskStatus: vi.fn(),
  createExecutionLog: vi.fn(),
  updateGoal: vi.fn(),
  updateAssistantPreferences: vi.fn(),
  getAssistantPreferences: vi.fn(),
  getModelSettings: vi.fn(),
  getAssistantObservations: vi.fn().mockResolvedValue({ generatedAt: '2026-12-01T00:00:00Z', today: '2026-12-01', timezone: 'Asia/Shanghai', dueSoonDays: 3, items: [] }),
}));

vi.mock('../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/client')>();
  return {
    ...actual,
    listAgentSessions: mocks.listAgentSessions,
    getAgentSession: mocks.getAgentSession,
    createAgentSession: mocks.createAgentSession,
    renameAgentSession: mocks.renameAgentSession,
    appendAgentMessage: mocks.appendAgentMessage,
    replyToAgentMessage: mocks.replyToAgentMessage,
    updateTaskStatus: mocks.updateTaskStatus,
    createExecutionLog: mocks.createExecutionLog,
    updateGoal: mocks.updateGoal,
    updateAssistantPreferences: mocks.updateAssistantPreferences,
    getAssistantPreferences: mocks.getAssistantPreferences,
    getModelSettings: mocks.getModelSettings,
    getAssistantObservations: mocks.getAssistantObservations,
  };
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

const ok = (message = 'ok'): Promise<OperationResult> => Promise.resolve({ ok: true, message });

function makeStore(mode: 'mock' | 'api', extra: Partial<StoreApi> = {}): StoreApi {
  const state: DemoState = { goals: [goal], stages: [], tasks: [], logs: [], proposals: [] };
  return {
    mode,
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
      <MemoryRouter initialEntries={['/goals/g1/sessions']}>
        <Routes>
          <Route path="/goals/:goalId/sessions" element={<AgentSessionsPage />} />
          <Route path="/assistant/chat" element={<GeneralSessionsPage />} />
        </Routes>
      </MemoryRouter>
    </StoreContext.Provider>,
  );
}

const session = {
  sessionId: 's1',
  goalId: 'g1',
  title: '八周计划跟进',
  status: 'ACTIVE' as const,
  startedAt: '2026-11-02T10:00:00Z',
  lastActivityAt: '2026-11-02T10:05:00Z',
  createdAt: '2026-11-02T10:00:00Z',
};

describe('AgentSessionsPage', () => {
  it('新对话的输入和操作满足基本无障碍检查', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [], total: 0 });
    const { container } = render(<StoreContext.Provider value={makeStore('api')}><MemoryRouter initialEntries={['/assistant/chat?new=1']}>
      <Routes><Route path="/assistant/chat" element={<GeneralSessionsPage />} /></Routes>
    </MemoryRouter></StoreContext.Provider>);
    await screen.findByLabelText('你想聊什么？');
    const result = await axe.run(container, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } });
    expect(result.violations.map(item => `${item.id}: ${item.description}`)).toEqual([]);
  });
  it('模型未配置时提前提示，同时允许填写草稿', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [], total: 0 });
    mocks.getModelSettings.mockResolvedValueOnce({ provider: 'mock', baseUrl: '', modelName: '', apiKeyConfigured: false });
    renderPage(makeStore('api'));
    expect(await screen.findByText('聊天回复需要先配置模型服务；你可以先写好草稿。')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('你想聊什么？'), { target: { value: '我的想法' } });
    expect((screen.getByLabelText('你想聊什么？') as HTMLTextAreaElement).value).toBe('我的想法');
  });
  it('配置状态读取失败时不阻止用户输入或误报未配置', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [], total: 0 });
    mocks.getModelSettings.mockRejectedValueOnce(new Error('unavailable'));
    renderPage(makeStore('api'));
    const input = await screen.findByLabelText('你想聊什么？');
    fireEvent.change(input, { target: { value: '先写下想法' } });
    expect((input as HTMLTextAreaElement).value).toBe('先写下想法');
    expect(screen.queryByText('聊天回复需要先配置模型服务；你可以先写好草稿。')).toBeNull();
  });
  it('模型服务名大小写不影响已配置状态判断', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [], total: 0 });
    mocks.getModelSettings.mockResolvedValueOnce({ provider: ' OpenAI ', baseUrl: 'https://example.com', modelName: 'example', apiKeyConfigured: true });
    renderPage(makeStore('api'));
    await screen.findByLabelText('你想聊什么？');
    await waitFor(() => expect(mocks.getModelSettings).toHaveBeenCalled());
    expect(screen.queryByText('聊天回复需要先配置模型服务；你可以先写好草稿。')).toBeNull();
  });
  it('回到页面时刷新模型配置提示', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [], total: 0 });
    mocks.getModelSettings.mockResolvedValueOnce({ provider: 'mock', baseUrl: '', modelName: '', apiKeyConfigured: false })
      .mockResolvedValueOnce({ provider: 'openai', baseUrl: 'https://example.com', modelName: 'example', apiKeyConfigured: true });
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    try {
      renderPage(makeStore('api'));
      expect(await screen.findByText('聊天回复需要先配置模型服务；你可以先写好草稿。')).toBeTruthy();
      fireEvent(document, new Event('visibilitychange'));
      await waitFor(() => expect(screen.queryByText('聊天回复需要先配置模型服务；你可以先写好草稿。')).toBeNull());
    } finally { visibility.mockRestore(); }
  });
  it('空历史视图显示空状态，返回新对话后保留草稿', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [], total: 0 });
    render(<StoreContext.Provider value={makeStore('api')}><MemoryRouter initialEntries={['/assistant/chat?new=1']}>
      <Routes><Route path="/assistant/chat" element={<GeneralSessionsPage />} /></Routes>
    </MemoryRouter></StoreContext.Provider>);
    fireEvent.change(await screen.findByLabelText('你想聊什么？'), { target: { value: '未发送的想法' } });
    fireEvent.click(screen.getByRole('button', { name: '全部会话' }));
    expect(await screen.findByRole('heading', { name: '还没有对话' })).toBeTruthy();
    expect(screen.queryByLabelText('你想聊什么？')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '新建会话' }));
    expect((await screen.findByLabelText('你想聊什么？') as HTMLTextAreaElement).value).toBe('未发送的想法');
  });
  it('打开模型配置再返回时保留新对话草稿和任务建议', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [], total: 0 });
    mocks.getModelSettings.mockImplementation(() => new Promise(() => {}));
    render(<StoreContext.Provider value={makeStore('api')}><MemoryRouter initialEntries={[{ pathname: '/goals/g1/sessions', search: '?new=1',
      state: { handoffSource: 'task', handoffIntent: '讨论任务「练习」' } }]}><Routes>
      <Route path="/goals/:goalId/sessions" element={<AgentSessionsPage />} />
      <Route path="/settings/model" element={<ModelSettingsPage />} />
    </Routes></MemoryRouter></StoreContext.Provider>);
    fireEvent.change(await screen.findByLabelText('你想聊什么？'), { target: { value: '还没发出的内容' } });
    fireEvent.click(screen.getByRole('link', { name: '模型配置' }));
    fireEvent.click(await screen.findByRole('link', { name: '返回原对话' }));
    expect(await screen.findByRole('region', { name: '来自任务列表' })).toBeTruthy();
    expect((await screen.findByLabelText('你想聊什么？') as HTMLTextAreaElement).value).toBe('还没发出的内容');
    expect(mocks.createAgentSession).not.toHaveBeenCalled();
  });
  it('来自今天的任务以可确认的问题展示，不自动发送', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [], total: 0 });
    render(<StoreContext.Provider value={makeStore('api')}><MemoryRouter initialEntries={[{ pathname: '/goals/g1/sessions',
      state: { handoffSource: 'today', handoffIntent: '想讨论任务「练习」的下一步' } }]}><Routes>
      <Route path="/goals/:goalId/sessions" element={<AgentSessionsPage />} /></Routes></MemoryRouter></StoreContext.Provider>);
    expect(await screen.findByRole('region', { name: '来自今天的任务' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '带入输入框' }));
    expect((screen.getByLabelText('你想聊什么？') as HTMLTextAreaElement).value).toContain('练习');
    expect(mocks.createAgentSession).not.toHaveBeenCalled();
  });
  it('从今天进入聊天时保护已有新对话草稿', async () => {
    sessionStorage.setItem('goalroute.chat.draft.new.general', '我原来的草稿');
    mocks.listAgentSessions.mockResolvedValue({ items: [], total: 0 });
    render(<StoreContext.Provider value={makeStore('api')}><MemoryRouter initialEntries={['/today']}><Routes>
      <Route path="/today" element={<TodayPage />} /><Route path="/assistant/chat" element={<GeneralSessionsPage />} />
    </Routes></MemoryRouter></StoreContext.Provider>);
    fireEvent.click(screen.getByRole('link', { name: '和助手安排今天' }));
    expect(await screen.findByText('请根据各目标的到期和受阻情况，帮我梳理今天需要关注什么。')).toBeTruthy();
    expect(await screen.findByText('当前已有草稿，请先处理草稿，或自行复制上面的要求。')).toBeTruthy();
    expect((screen.getByLabelText('你想聊什么？') as HTMLTextAreaElement).value).toBe('我原来的草稿');
    expect((screen.getByRole('button', { name: '带入输入框' }) as HTMLButtonElement).disabled).toBe(true);
    expect(mocks.createAgentSession).not.toHaveBeenCalled();
  });
  it('从今天页面带来的问题由用户选择后填入，不自动发送', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [], total: 0 });
    render(<StoreContext.Provider value={makeStore('api')}><MemoryRouter initialEntries={[{ pathname: '/assistant/chat', search: '?new=1',
      state: { handoffIntent: '帮我安排今天' } }]}><Routes><Route path="/assistant/chat" element={<GeneralSessionsPage />} /></Routes>
    </MemoryRouter></StoreContext.Provider>);
    expect(await screen.findByRole('region', { name: '建议带入的问题' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '带入输入框' }));
    expect((screen.getByLabelText('你想聊什么？') as HTMLTextAreaElement).value).toBe('帮我安排今天');
    expect(mocks.createAgentSession).not.toHaveBeenCalled();
  });
  it('可以关闭建议问题并保留已有草稿', async () => {
    sessionStorage.setItem('goalroute.chat.draft.new.general', '已有草稿');
    mocks.listAgentSessions.mockResolvedValue({ items: [], total: 0 });
    render(<StoreContext.Provider value={makeStore('api')}><MemoryRouter initialEntries={[{ pathname: '/assistant/chat', search: '?new=1',
      state: { handoffIntent: '帮我安排今天' } }]}><Routes><Route path="/assistant/chat" element={<GeneralSessionsPage />} /></Routes>
    </MemoryRouter></StoreContext.Provider>);
    fireEvent.click(await screen.findByRole('button', { name: '暂不带入' }));
    expect(screen.queryByRole('region', { name: '建议带入的问题' })).toBeNull();
    expect((screen.getByLabelText('你想聊什么？') as HTMLTextAreaElement).value).toBe('已有草稿');
    expect(mocks.createAgentSession).not.toHaveBeenCalled();
  });
  it('助手回复的外部链接在新标签打开，应用内链接保持当前页面导航', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [{ messageId: 'a1', sessionId: 's1', role: 'ASSISTANT',
      content: '[参考资料](https://example.com) [应用内页面](/goals)', sequenceNo: 1, payload: null, createdAt: session.createdAt }] });
    renderPage(makeStore('api'));
    const external = await screen.findByRole('link', { name: '参考资料' });
    expect(external.getAttribute('target')).toBe('_blank');
    expect(external.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.getByRole('link', { name: '应用内页面' }).getAttribute('target')).toBeNull();
  });
  it('创建会话期间离开页面不会被迟到的响应带回，草稿可恢复', async () => {
    let finishCreate!: (value: unknown) => void;
    mocks.listAgentSessions.mockResolvedValue({ items: [], total: 0 });
    mocks.createAgentSession.mockReset().mockImplementation(() => new Promise(resolve => { finishCreate = resolve; }));
    function Leave() { const navigate = useNavigate(); return <button onClick={() => navigate('/other')}>离开页面</button>; }
    render(<StoreContext.Provider value={makeStore('api')}><MemoryRouter initialEntries={['/assistant/chat?new=1']}>
      <Leave /><Routes><Route path="/assistant/chat" element={<GeneralSessionsPage />} /><Route path="/other" element={<p>其他页面</p>} /></Routes>
    </MemoryRouter></StoreContext.Provider>);
    fireEvent.change(await screen.findByLabelText('你想聊什么？'), { target: { value: '待发送的想法' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(mocks.createAgentSession).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: '离开页面' }));
    await act(async () => finishCreate({ ...session, goalId: null }));
    expect(screen.getByText('其他页面')).toBeTruthy();
    expect(sessionStorage.getItem('goalroute.chat.draft.new.general')).toBe('待发送的想法');
    expect(sessionStorage.getItem('goalroute.chat.create.general')).toBeTruthy();
    expect(mocks.appendAgentMessage).not.toHaveBeenCalled();
  });
  it('切换范围后忽略旧的加载更多结果', async () => {
    const general = { ...session, goalId: null };
    let finishPage!: (page: unknown) => void;
    mocks.listAgentSessions.mockImplementation((_limit, offset, _goalId, generalOnly) => {
      if (offset) return new Promise(resolve => { finishPage = resolve; });
      return Promise.resolve(generalOnly ? { items: [], total: 0 } : { items: [general], total: 2 });
    });
    mocks.getAgentSession.mockResolvedValue({ ...general, messages: [] });
    function NewChat() { const navigate = useNavigate(); return <button onClick={() => navigate('/assistant/chat?new=1')}>侧栏新对话</button>; }
    render(<StoreContext.Provider value={makeStore('api')}><MemoryRouter initialEntries={['/assistant/chat?history=1']}>
      <NewChat /><Routes><Route path="/assistant/chat" element={<GeneralSessionsPage />} /></Routes>
    </MemoryRouter></StoreContext.Provider>);
    fireEvent.click(await screen.findByRole('button', { name: '加载更多会话' }));
    fireEvent.click(screen.getByRole('button', { name: '侧栏新对话' }));
    await screen.findByLabelText('你想聊什么？');
    await act(async () => finishPage({ items: [{ ...general, sessionId: 'stale', title: '不应出现的旧结果' }], total: 2 }));
    expect(screen.queryByText('不应出现的旧结果')).toBeNull();
  });
  it('重命名对话后更新正文和会话列表', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    mocks.renameAgentSession.mockResolvedValue({ ...session, title: '新的学习计划' });
    renderPage(makeStore('api'));
    fireEvent.click(await screen.findByRole('button', { name: '重命名' }));
    fireEvent.change(screen.getByLabelText('对话标题'), { target: { value: '新的学习计划' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(await screen.findByRole('heading', { name: '新的学习计划' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /新的学习计划/ })).toBeTruthy();
    expect(mocks.renameAgentSession).toHaveBeenCalledWith('s1', '新的学习计划');
  });
  it('重命名支持键盘输入和 Escape 返回入口', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    renderPage(makeStore('api'));
    fireEvent.click(await screen.findByRole('button', { name: '重命名' }));
    const input = screen.getByLabelText('对话标题');
    expect(document.activeElement).toBe(input);
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '重命名' }));
    expect(mocks.renameAgentSession).not.toHaveBeenCalled();
  });
  it('较晚返回的自动标题不会覆盖用户重命名', async () => {
    const untitled = { ...session, title: null };
    let finishTitle!: (value: unknown) => void;
    mocks.listAgentSessions.mockResolvedValue({ items: [untitled], total: 1 });
    mocks.getAgentSession.mockReset().mockResolvedValueOnce({ ...untitled, messages: [] })
      .mockImplementationOnce(() => new Promise(resolve => { finishTitle = resolve; }));
    const message = { messageId: 'u1', sessionId: 's1', role: 'USER', content: '开始学习', sequenceNo: 1, payload: null, createdAt: session.createdAt };
    mocks.appendAgentMessage.mockResolvedValue({ message, replayed: false });
    mocks.replyToAgentMessage.mockResolvedValue({ message: { ...message, messageId: 'a1', role: 'ASSISTANT', content: '好的', sequenceNo: 2 }, replayed: false });
    mocks.renameAgentSession.mockResolvedValue({ ...session, title: '手动标题' });
    renderPage(makeStore('api'));
    fireEvent.change(await screen.findByLabelText('与智能体对话'), { target: { value: '开始学习' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await screen.findByText('好的');
    fireEvent.click(screen.getByRole('button', { name: '重命名' }));
    fireEvent.change(screen.getByLabelText('对话标题'), { target: { value: '手动标题' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await screen.findByRole('heading', { name: '手动标题' });
    finishTitle({ ...session, title: '开始学习', messages: [] });
    await waitFor(() => expect(screen.getByRole('heading', { name: '手动标题' })).toBeTruthy());
  });
  it('打开搜索结果后通过浏览器返回保留搜索词和结果', async () => {
    const general = { ...session, goalId: null };
    mocks.listAgentSessions.mockResolvedValue({ items: [general], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...general, messages: [] });
    function Back() { const navigate = useNavigate(); return <button onClick={() => navigate(-1)}>浏览器返回</button>; }
    render(<StoreContext.Provider value={makeStore('api')}><MemoryRouter initialEntries={['/assistant/chat?history=1']}>
      <Back /><Routes><Route path="/assistant/chat" element={<GeneralSessionsPage />} /></Routes>
    </MemoryRouter></StoreContext.Provider>);
    fireEvent.change(await screen.findByLabelText('搜索对话标题'), { target: { value: 'Python' } });
    fireEvent.click(screen.getByRole('button', { name: '搜索' }));
    fireEvent.click(await screen.findByRole('button', { name: /八周计划跟进/ }));
    await screen.findByLabelText('与智能体对话');
    fireEvent.click(screen.getByRole('button', { name: '浏览器返回' }));
    await waitFor(() => expect((screen.getByLabelText('搜索对话标题') as HTMLInputElement).value).toBe('Python'));
    expect(await screen.findByRole('button', { name: /八周计划跟进/ })).toBeTruthy();
    expect(mocks.listAgentSessions).toHaveBeenCalledWith(20, 0, undefined, false, 'Python');
  });
  it('从目标搜索跨范围会话后返回，恢复搜索结果', async () => {
    const general = { ...session, goalId: null, title: 'Python 通用会话' };
    mocks.listAgentSessions.mockResolvedValue({ items: [general], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...general, messages: [] });
    function Back() { const navigate = useNavigate(); return <button onClick={() => navigate(-1)}>浏览器返回</button>; }
    render(<StoreContext.Provider value={makeStore('api')}><MemoryRouter initialEntries={['/goals/g1/sessions']}>
      <Back /><Routes><Route path="/assistant/chat" element={<GeneralSessionsPage />} />
        <Route path="/goals/:goalId/sessions" element={<AgentSessionsPage />} /></Routes>
    </MemoryRouter></StoreContext.Provider>);
    fireEvent.click(await screen.findByRole('button', { name: '全部会话' }));
    fireEvent.change(await screen.findByLabelText('搜索对话标题'), { target: { value: 'Python' } });
    fireEvent.click(screen.getByRole('button', { name: '搜索' }));
    fireEvent.click(await screen.findByRole('button', { name: /Python 通用会话/ }));
    await screen.findByLabelText('与智能体对话');
    fireEvent.click(screen.getByRole('button', { name: '浏览器返回' }));
    await waitFor(() => expect((screen.getByLabelText('搜索对话标题') as HTMLInputElement).value).toBe('Python'));
    expect(await screen.findByRole('button', { name: /Python 通用会话/ })).toBeTruthy();
  });
  it('全部会话按标题在服务端搜索，并允许清除搜索', async () => {
    mocks.listAgentSessions.mockImplementation(async (_limit, _offset, _goalId, _generalOnly, search) =>
      search ? { items: [], total: 0 } : { items: [session], total: 1 });
    render(<StoreContext.Provider value={makeStore('api')}><MemoryRouter initialEntries={['/assistant/chat?history=1']}>
      <Routes><Route path="/assistant/chat" element={<GeneralSessionsPage />} /></Routes>
    </MemoryRouter></StoreContext.Provider>);
    fireEvent.change(await screen.findByLabelText('搜索对话标题'), { target: { value: '旧计划' } });
    fireEvent.click(screen.getByRole('button', { name: '搜索' }));
    expect(await screen.findByText('没有找到匹配的对话')).toBeTruthy();
    expect(screen.getByText('找到 0 段对话').getAttribute('role')).toBe('status');
    expect(mocks.listAgentSessions).toHaveBeenCalledWith(20, 0, undefined, false, '旧计划');
    fireEvent.click(screen.getByRole('button', { name: '清除搜索' }));
    expect(await screen.findByRole('button', { name: /八周计划跟进/ })).toBeTruthy();
  });
  it('记住当前目标对话，供离开工作区后返回', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    renderPage(makeStore('api'));
    await screen.findByLabelText('与智能体对话');
    await waitFor(() => expect(goalChatPath('g1')).toBe('/goals/g1/sessions?session=s1'));
  });
  it('从全部会话打开目标对话时进入对应目标的上下文', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    function Location() { const location = useLocation(); return <output>{location.pathname}{location.search}</output>; }
    render(<StoreContext.Provider value={makeStore('api')}><MemoryRouter initialEntries={['/assistant/chat?history=1']}>
      <Location /><Routes><Route path="/assistant/chat" element={<GeneralSessionsPage />} />
        <Route path="/goals/:goalId/sessions" element={<AgentSessionsPage />} /></Routes>
    </MemoryRouter></StoreContext.Provider>);
    fireEvent.click(await screen.findByRole('button', { name: /八周计划跟进/ }));
    expect(await screen.findByText('/goals/g1/sessions?session=s1')).toBeTruthy();
    expect(await screen.findByLabelText('与智能体对话')).toBeTruthy();
  });
  it('从目标的全部会话打开通用对话时离开目标上下文', async () => {
    const general = { ...session, sessionId: 'general1', goalId: null, title: '通用会话' };
    mocks.listAgentSessions.mockResolvedValue({ items: [general], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...general, messages: [] });
    function Location() { const location = useLocation(); return <output>{location.pathname}{location.search}</output>; }
    render(<StoreContext.Provider value={makeStore('api')}><MemoryRouter initialEntries={['/goals/g1/sessions']}>
      <Location /><Routes><Route path="/assistant/chat" element={<GeneralSessionsPage />} />
        <Route path="/goals/:goalId/sessions" element={<AgentSessionsPage />} /></Routes>
    </MemoryRouter></StoreContext.Provider>);
    fireEvent.click(await screen.findByRole('button', { name: '全部会话' }));
    fireEvent.click(await screen.findByRole('button', { name: /通用会话/ }));
    expect(await screen.findByText('/assistant/chat?session=general1')).toBeTruthy();
    expect(await screen.findByLabelText('与智能体对话')).toBeTruthy();
  });
  it('全部对话入口读取跨目标会话列表', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [{ ...session, goalId: null }], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, goalId: null, messages: [] });
    render(<StoreContext.Provider value={makeStore('api')}><MemoryRouter initialEntries={['/assistant/chat?history=1']}>
      <Routes><Route path="/assistant/chat" element={<GeneralSessionsPage />} /></Routes>
    </MemoryRouter></StoreContext.Provider>);
    expect(await screen.findByRole('button', { name: /八周计划跟进/ })).toBeTruthy();
    expect(mocks.listAgentSessions).toHaveBeenCalledWith(20, 0, undefined, false);
    expect(screen.getByRole('button', { name: '全部会话' }).getAttribute('aria-pressed')).toBe('true');
  });
  it('新对话入口打开空白输入，不会自动创建会话或覆盖已有会话', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [{ ...session, goalId: null }], total: 1 });
    render(<StoreContext.Provider value={makeStore('api')}><MemoryRouter initialEntries={['/assistant/chat?new=1']}>
      <Routes><Route path="/assistant/chat" element={<GeneralSessionsPage />} /></Routes>
    </MemoryRouter></StoreContext.Provider>);
    expect(await screen.findByLabelText('你想聊什么？')).toBeTruthy();
    expect(mocks.createAgentSession).not.toHaveBeenCalled();
    expect(mocks.getAgentSession).not.toHaveBeenCalled();
  });
  it('草稿创建的目标不可用时不显示失效链接或重新创建入口', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [{ messageId: 'a1', sessionId: 's1', role: 'ASSISTANT',
      content: '请检查草稿。', sequenceNo: 1, createdAt: session.createdAt, payload: { generatedByServer: true,
        createdGoalId: 'g2', actionResult: 'goal_unavailable', action: { type: 'goal_creation', intent: '学习绘画', draft: {
          title: '学习绘画', category: null, priority: null, dueDate: null, weeklyAvailableMinutes: null, completionCriteria: null } } } }] });
    renderPage(makeStore('api'));
    expect(await screen.findByText('此草稿曾创建目标，但目标目前不可用。')).toBeTruthy();
    expect(screen.queryByRole('link', { name: '查看目标' })).toBeNull();
    expect(screen.queryByRole('link', { name: '检查并创建目标' })).toBeNull();
  });
  it('已创建的目标草稿显示结果，避免再次创建', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [{ messageId: 'a1', sessionId: 's1', role: 'ASSISTANT',
      content: '请检查草稿。', sequenceNo: 1, createdAt: session.createdAt, payload: { generatedByServer: true,
        createdGoalId: 'g2', action: { type: 'goal_creation', intent: '学习绘画', draft: { title: '学习绘画', category: null,
          priority: null, dueDate: null, weeklyAvailableMinutes: null, completionCriteria: null } } } }] });
    renderPage(makeStore('api'));
    expect(await screen.findByText('目标已创建。')).toBeTruthy();
    expect(screen.getByRole('link', { name: '查看目标' }).getAttribute('href')).toBe('/goals/g2');
    expect(screen.queryByRole('link', { name: '检查并创建目标' })).toBeNull();
  });
  it('模型只展示同名目标概览时，用户选择后仍可保留原始要求', async () => {
    const general = { ...session, sessionId: 'general1', goalId: null };
    const other = { ...goal, goalId: 'g2', category: '项目' };
    mocks.listAgentSessions.mockImplementation(async (_limit, _offset, goalId) => ({ items: goalId ? [] : [general], total: goalId ? 0 : 1 }));
    mocks.getAgentSession.mockResolvedValue({ ...general, messages: [
      { messageId: 'u1', sessionId: 'general1', role: 'USER', content: '调整学习计划，每周三小时', sequenceNo: 1, createdAt: session.createdAt },
      { messageId: 'a1', sessionId: 'general1', role: 'ASSISTANT', content: '请选择目标。', sequenceNo: 2, createdAt: session.createdAt,
        payload: { generatedByServer: true, usedTools: ['get_goals_overview'], action: null, goalOverview: { generatedAt: session.createdAt,
          items: [goal, other].map(item => ({ goalId: item.goalId, goalTitle: item.title, dueDate: item.dueDate, taskCount: 0, completedCount: 0 })) } } },
    ] });
    render(<StoreContext.Provider value={makeStore('api', { state: { goals: [goal, other], stages: [], tasks: [], logs: [], proposals: [] } })}>
      <MemoryRouter initialEntries={['/assistant/chat']}><Routes><Route path="/assistant/chat" element={<GeneralSessionsPage />} />
        <Route path="/goals/:goalId/sessions" element={<AgentSessionsPage />} /></Routes></MemoryRouter></StoreContext.Provider>);
    expect(await screen.findByText(/分类：项目/)).toBeTruthy();
    expect(screen.getAllByRole('link', { name: '查看目标详情' })[1].getAttribute('href')).toBe('/goals/g2');
    fireEvent.click(screen.getAllByRole('link', { name: '进入目标对话' })[1]);
    expect(await screen.findByText('调整学习计划，每周三小时')).toBeTruthy();
    expect(mocks.appendAgentMessage).not.toHaveBeenCalled();
  });
  it('同名目标由用户选择，保留要求并显示区分信息', async () => {
    const general = { ...session, sessionId: 'general1', goalId: null, title: '通用会话' };
    const other = { ...goal, goalId: 'g2', category: '项目', createdAt: '2026-11-02T10:00:00Z' };
    mocks.listAgentSessions.mockImplementation(async (_limit, _offset, goalId) => ({ items: goalId ? [] : [general], total: goalId ? 0 : 1 }));
    mocks.getAgentSession.mockResolvedValue({ ...general, messages: [{ messageId: 'a1', sessionId: 'general1', role: 'ASSISTANT',
      content: '请选择目标。', sequenceNo: 1, createdAt: session.createdAt, payload: { generatedByServer: true,
        usedTools: ['get_goals_overview'], action: { type: 'goal_choice', goalIds: ['g1', 'g2'], intent: '调整计划' },
        goalOverview: { generatedAt: session.createdAt, items: [goal, other].map(item => ({ goalId: item.goalId, goalTitle: item.title,
          dueDate: item.dueDate, taskCount: 0, completedCount: 0 })) } } }] });
    render(<StoreContext.Provider value={makeStore('api', { state: { goals: [goal, other], stages: [], tasks: [], logs: [], proposals: [] } })}>
      <MemoryRouter initialEntries={['/assistant/chat']}><Routes><Route path="/assistant/chat" element={<GeneralSessionsPage />} />
        <Route path="/goals/:goalId/sessions" element={<AgentSessionsPage />} /></Routes></MemoryRouter></StoreContext.Provider>);
    expect(await screen.findByText('选择要继续的目标')).toBeTruthy();
    expect(screen.getByText(/分类：项目/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('link', { name: '进入目标对话' })[1]);
    expect(await screen.findByText('调整计划')).toBeTruthy();
    expect(mocks.appendAgentMessage).not.toHaveBeenCalled();
  });
  it('首次发送后立即显示回复中的目标切换入口', async () => {
    const general = { ...session, goalId: null };
    mocks.listAgentSessions.mockResolvedValue({ items: [], total: 0 });
    mocks.createAgentSession.mockResolvedValue(general);
    mocks.getAgentSession.mockResolvedValue({ ...general, messages: [] });
    mocks.appendAgentMessage.mockResolvedValue({ message: { messageId: 'u1', sessionId: 's1', role: 'USER',
      content: '调整学习计划', sequenceNo: 1, payload: null, createdAt: session.createdAt }, replayed: false });
    mocks.replyToAgentMessage.mockResolvedValue({ message: { messageId: 'a1', sessionId: 's1', role: 'ASSISTANT',
      content: '请切换目标。', sequenceNo: 2, createdAt: session.createdAt,
      payload: { generatedByServer: true, action: { type: 'goal_handoff', goalId: 'g1', intent: '调整学习计划' } } }, replayed: false });
    render(<StoreContext.Provider value={makeStore('api')}><MemoryRouter initialEntries={['/assistant/chat']}>
      <Routes><Route path="/assistant/chat" element={<GeneralSessionsPage />} /></Routes>
    </MemoryRouter></StoreContext.Provider>);
    fireEvent.change(await screen.findByLabelText('你想聊什么？'), { target: { value: '调整学习计划' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    expect(await screen.findByRole('link', { name: '进入八周 Python 基础的对话' })).toBeTruthy();
  });
  it('通用对话中的目标入口保留要求，切换后由用户带入', async () => {
    const general = { ...session, sessionId: 'general1', goalId: null, title: '通用会话' };
    mocks.listAgentSessions.mockImplementation(async (_limit, _offset, goalId) => ({ items: [goalId ? session : general], total: 1 }));
    mocks.getAgentSession.mockImplementation(async (id: string) => id === 'general1' ? { ...general, messages: [{
      messageId: 'a1', sessionId: id, role: 'ASSISTANT', content: '请在目标对话中继续。', sequenceNo: 1, createdAt: session.createdAt,
      payload: { generatedByServer: true, action: { type: 'goal_handoff', goalId: 'g1', intent: '调整学习计划' } },
    }] } : { ...session, messages: [] });
    render(<StoreContext.Provider value={makeStore('api')}><MemoryRouter initialEntries={['/assistant/chat']}><Routes>
      <Route path="/assistant/chat" element={<GeneralSessionsPage />} />
      <Route path="/goals/:goalId/sessions" element={<AgentSessionsPage />} />
    </Routes></MemoryRouter></StoreContext.Provider>);
    fireEvent.click(await screen.findByRole('link', { name: '进入八周 Python 基础的对话' }));
    expect(await screen.findByText('调整学习计划')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '带入输入框' }));
    expect((await screen.findByLabelText('与智能体对话') as HTMLTextAreaElement).value).toBe('调整学习计划');
    expect(mocks.appendAgentMessage).not.toHaveBeenCalled();
  });
  it('从通用对话带入要求前保护已有草稿', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    sessionStorage.setItem('goalroute.chat.draft.s1', '原有草稿');
    render(<StoreContext.Provider value={makeStore('api')}><MemoryRouter initialEntries={[{ pathname: '/goals/g1/sessions', state: { handoffIntent: '调整学习计划' } }]}>
      <Routes><Route path="/goals/:goalId/sessions" element={<AgentSessionsPage />} /></Routes>
    </MemoryRouter></StoreContext.Provider>);
    expect(await screen.findByText('调整学习计划')).toBeTruthy();
    expect((screen.getByRole('button', { name: '带入输入框' }) as HTMLButtonElement).disabled).toBe(true);
    expect((await screen.findByLabelText('与智能体对话') as HTMLTextAreaElement).value).toBe('原有草稿');
    fireEvent.change(screen.getByLabelText('与智能体对话'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: '带入输入框' }));
    expect((screen.getByLabelText('与智能体对话') as HTMLTextAreaElement).value).toBe('调整学习计划');
    expect(document.activeElement).toBe(screen.getByLabelText('与智能体对话'));
    expect(mocks.appendAgentMessage).not.toHaveBeenCalled();
  });
  it('通用对话主动展示目标动态和具体原因，并链接到对应目标', async () => {
    mocks.getAssistantObservations.mockResolvedValueOnce({ generatedAt: '2026-12-01T00:00:00Z', today: '2026-12-01', timezone: 'Asia/Shanghai', dueSoonDays: 3,
      items: [{ goalId: 'g1', goalTitle: '八周 Python 基础', blockedCount: 1, overdueCount: 2, dueTodayCount: 0, dueSoonCount: 0 }] });
    mocks.listAgentSessions.mockResolvedValue({ items: [], total: 0 });
    render(<StoreContext.Provider value={makeStore('api')}><MemoryRouter initialEntries={['/assistant/chat']}>
      <Routes><Route path="/assistant/chat" element={<GeneralSessionsPage />} /></Routes>
    </MemoryRouter></StoreContext.Provider>);
    const observation = await screen.findByText('1 项受阻 · 2 项逾期');
    const composer = screen.getByRole('textbox', { name: '你想聊什么？' });
    const suggestions = screen.getByLabelText('开始对话的建议');
    expect(composer.compareDocumentPosition(suggestions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(suggestions.compareDocumentPosition(observation) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole('button', { name: '新建会话' })).toBeNull();
    expect(observation).toBeTruthy();
    expect(screen.getByRole('link', { name: /八周 Python 基础.*聊聊下一步/ }).getAttribute('href')).toBe('/goals/g1/sessions');
  });
  it('进入已有会话时优先显示正文，返回列表后仍可重新打开', async () => {
    const general = { ...session, goalId: null };
    mocks.listAgentSessions.mockResolvedValue({ items: [general], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...general, messages: [] });
    const { container } = render(<StoreContext.Provider value={makeStore('api')}><MemoryRouter initialEntries={['/assistant/chat']}>
      <Routes><Route path="/assistant/chat" element={<GeneralSessionsPage />} /></Routes>
    </MemoryRouter></StoreContext.Provider>);
    await screen.findByRole('heading', { name: '八周计划跟进' });
    expect(container.querySelector('.sf-browser')?.getAttribute('data-view')).toBe('detail');
    fireEvent.click(screen.getByRole('button', { name: '返回会话列表' }));
    expect(container.querySelector('.sf-browser')?.getAttribute('data-view')).toBe('list');
    fireEvent.click(screen.getByRole('button', { name: /八周计划跟进/ }));
    expect(container.querySelector('.sf-browser')?.getAttribute('data-view')).toBe('detail');
  });
  it('通用对话无需选定目标即可发送并查看回复', async () => {
    const general = { ...session, goalId: null };
    mocks.listAgentSessions.mockResolvedValue({ items: [], total: 0 });
    mocks.createAgentSession.mockResolvedValue(general);
    mocks.getAgentSession.mockResolvedValue({ ...general, messages: [] });
    mocks.appendAgentMessage.mockResolvedValue({ message: { messageId: 'u1', sessionId: 's1', role: 'USER',
      content: '我的目标怎么样？', sequenceNo: 1, payload: null, createdAt: session.createdAt }, replayed: false });
    mocks.replyToAgentMessage.mockResolvedValue({ message: { messageId: 'a1', sessionId: 's1', role: 'ASSISTANT',
      content: '你有一个目标。', sequenceNo: 2, payload: null, createdAt: session.createdAt }, replayed: false });
    render(<StoreContext.Provider value={makeStore('api')}><MemoryRouter initialEntries={['/assistant/chat']}>
      <Routes><Route path="/assistant/chat" element={<GeneralSessionsPage />} /></Routes>
    </MemoryRouter></StoreContext.Provider>);
    fireEvent.change(await screen.findByLabelText('你想聊什么？'), { target: { value: '我的目标怎么样？' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    expect(await screen.findByText('你有一个目标。')).toBeTruthy();
    expect(mocks.listAgentSessions).toHaveBeenCalledWith(20, 0, undefined, true);
    expect(mocks.createAgentSession).toHaveBeenCalledWith({ goalId: null, title: null }, expect.any(String));
    expect(screen.getByLabelText('与智能体对话')).toBeTruthy();
  });
  it('刷新后恢复未确认的发送，重试沿用原编号并避免重复显示', async () => {
    const message = { messageId: 'u1', sessionId: 's1', role: 'USER', content: '继续学习',
      sequenceNo: 1, payload: null, createdAt: session.createdAt };
    sessionStorage.setItem('goalroute.chat.pending.s1', JSON.stringify({ content: message.content, key: 'original-key' }));
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [message] });
    mocks.appendAgentMessage.mockResolvedValue({ message, replayed: true });
    mocks.replyToAgentMessage.mockResolvedValue({ message: { ...message, messageId: 'a1', role: 'ASSISTANT',
      content: '继续下一项任务', sequenceNo: 2 }, replayed: false });
    renderPage(makeStore('api'));
    expect((await screen.findByRole('textbox') as HTMLTextAreaElement).value).toBe('继续学习');
    fireEvent.click(screen.getByRole('button', { name: '核对并重试发送' }));
    expect(await screen.findByText('继续下一项任务')).toBeTruthy();
    expect(mocks.appendAgentMessage).toHaveBeenCalledWith('s1', { role: 'USER', content: '继续学习' }, 'original-key');
    expect(screen.getAllByText('继续学习')).toHaveLength(1);
    expect(sessionStorage.getItem('goalroute.chat.pending.s1')).toBeNull();
  });

  it('刷新后恢复未发送草稿，发送成功后清除', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    const rendered = renderPage(makeStore('api'));
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: '还没写完的想法' } });
    expect(sessionStorage.getItem('goalroute.chat.draft.s1')).toBe('还没写完的想法');
    rendered.unmount();
    mocks.appendAgentMessage.mockResolvedValue({ message: { messageId: 'u1', sessionId: 's1', role: 'USER',
      content: '还没写完的想法', sequenceNo: 1, payload: null, createdAt: session.createdAt }, replayed: false });
    mocks.replyToAgentMessage.mockResolvedValue({ message: { messageId: 'a1', sessionId: 's1', role: 'ASSISTANT',
      content: '我在。', sequenceNo: 2, payload: null, createdAt: session.createdAt }, replayed: false });
    renderPage(makeStore('api'));
    expect((await screen.findByRole('textbox') as HTMLTextAreaElement).value).toBe('还没写完的想法');
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    expect(await screen.findByText('我在。')).toBeTruthy();
    expect(sessionStorage.getItem('goalroute.chat.draft.s1')).toBeNull();
  });

  it('有未确认发送且草稿不同的时候，先重试原消息并保留新草稿', async () => {
    sessionStorage.setItem('goalroute.chat.pending.s1', JSON.stringify({ content: '原消息', key: 'original-key' }));
    sessionStorage.setItem('goalroute.chat.draft.s1', '后来编辑的草稿');
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    mocks.appendAgentMessage.mockResolvedValue({ message: { messageId: 'u1', sessionId: 's1', role: 'USER',
      content: '原消息', sequenceNo: 1, payload: null, createdAt: session.createdAt }, replayed: true });
    mocks.replyToAgentMessage.mockResolvedValue({ message: { messageId: 'a1', sessionId: 's1', role: 'ASSISTANT',
      content: '收到。', sequenceNo: 2, payload: null, createdAt: session.createdAt }, replayed: false });
    renderPage(makeStore('api'));
    expect((await screen.findByRole('textbox') as HTMLTextAreaElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '核对并重试发送' }));
    expect(await screen.findByText('收到。')).toBeTruthy();
    expect(mocks.appendAgentMessage).toHaveBeenCalledWith('s1', { role: 'USER', content: '原消息' }, 'original-key');
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('后来编辑的草稿');
    expect(sessionStorage.getItem('goalroute.chat.draft.s1')).toBe('后来编辑的草稿');
  });

  it('首次发送被明确拒绝时允许编辑草稿', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    mocks.appendAgentMessage.mockRejectedValueOnce(new HttpError(422, 'INVALID_REQUEST', '内容不符合要求'));
    renderPage(makeStore('api'));
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: '需要修改的内容' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    expect(await screen.findByText(/内容不符合要求/)).toBeTruthy();
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).disabled).toBe(false);
    expect(sessionStorage.getItem('goalroute.chat.pending.s1')).toBeNull();
  });

  it('Mock 数据源下说明不可用，不请求后端', async () => {
    renderPage(makeStore('mock'));

    expect(screen.getByRole('heading', { name: '演示工作区的会话记录' })).toBeTruthy();
    expect(screen.getByRole('link', { name: '查看目标规划' }).getAttribute('href')).toBe('/goals/g1/planning');
    expect(screen.queryByRole('button', { name: '新建会话' })).toBeNull();
    expect(mocks.listAgentSessions).not.toHaveBeenCalled();
  });

  it('列出会话并读取正文', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1, limit: 20, offset: 0 });
    mocks.getAgentSession.mockResolvedValue({
      ...session,
      messages: [
        {
          messageId: 'm1',
          sessionId: 's1',
          role: 'USER',
          content: '这周先把基础语法过完。',
          sequenceNo: 1,
          payload: null,
          createdAt: '2026-11-02T10:01:00Z',
        },
      ],
    });

    renderPage(makeStore('api'));

    expect(await screen.findByText('八周计划跟进')).toBeTruthy();
    expect(await screen.findByText('这周先把基础语法过完。')).toBeTruthy();
    expect(mocks.getAgentSession).toHaveBeenCalledWith('s1');
  });

  it('没有会话时显示一行空态与新建入口', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [], total: 0, limit: 20, offset: 0 });

    renderPage(makeStore('api'));

    expect(await screen.findByText('今天想聊些什么？')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '新建会话' })).toBeNull();
  });

  it('没有会话时显示当前目标动态并允许带着问题开始', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [], total: 0 });
    mocks.createAgentSession.mockResolvedValue(session);
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    const task = { taskId: 't1', goalId: 'g1', stageId: 's1', parentTaskId: null, title: '练习',
      status: 'BLOCKED' as const, dueDate: '2020-01-01', priority: '中' as const,
      plannedMinutes: 30, completionCriteria: '完成' };
    renderPage(makeStore('api', { state: { goals: [goal], stages: [], tasks: [task], logs: [], proposals: [] } }));
    expect(await screen.findByText(/1 项受阻 · 1 项逾期/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '梳理这些任务' }));
    expect((screen.getByLabelText('你想聊什么？') as HTMLTextAreaElement).value).toContain('受阻、逾期和到期');
    expect(mocks.createAgentSession).not.toHaveBeenCalled();
    expect(mocks.appendAgentMessage).not.toHaveBeenCalled();
  });

  it('顶部新建会话先打开输入框，不创建空记录', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    renderPage(makeStore('api'));
    fireEvent.click(await screen.findByRole('button', { name: '新建会话' }));
    const input = await screen.findByLabelText('你想聊什么？');
    await waitFor(() => expect(document.activeElement).toBe(input));
    expect(mocks.createAgentSession).not.toHaveBeenCalled();
  });

  it('首次发送在创建失败后保留输入，重试成功后发送并获得回复', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [], total: 0 });
    mocks.createAgentSession.mockReset().mockRejectedValueOnce(new Error('网络中断')).mockResolvedValueOnce(session);
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    mocks.appendAgentMessage.mockResolvedValue({ message: { messageId: 'u1', sessionId: 's1', role: 'USER',
      content: '我想安排这周的学习', sequenceNo: 1, payload: null, createdAt: session.createdAt }, replayed: false });
    mocks.replyToAgentMessage.mockResolvedValue({ message: { messageId: 'a1', sessionId: 's1', role: 'ASSISTANT',
      content: '我们来安排。', sequenceNo: 2, payload: null, createdAt: session.createdAt }, replayed: false });
    renderPage(makeStore('api'));
    const input = await screen.findByLabelText('你想聊什么？');
    fireEvent.change(input, { target: { value: '我想安排这周的学习' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(mocks.createAgentSession).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByText(/新建会话失败：网络中断/)).toBeTruthy();
    expect((screen.getByLabelText('你想聊什么？') as HTMLTextAreaElement).value).toBe('我想安排这周的学习');
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    expect(await screen.findByText('我们来安排。')).toBeTruthy();
    expect(mocks.createAgentSession.mock.calls[0][1]).toBe(mocks.createAgentSession.mock.calls[1][1]);
    expect(mocks.appendAgentMessage).toHaveBeenCalledTimes(1);
    expect(mocks.appendAgentMessage).toHaveBeenCalledWith('s1', { role: 'USER', content: '我想安排这周的学习' }, expect.any(String));
  });

  it('会话创建编号被明确拒绝后保留输入，重试使用新编号', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [], total: 0 });
    mocks.createAgentSession.mockReset().mockRejectedValueOnce(new HttpError(409, 'IDEMPOTENCY_KEY_REUSED', '请求编号冲突'))
      .mockResolvedValueOnce(session);
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    mocks.appendAgentMessage.mockReset().mockRejectedValue(new Error('网络中断'));
    renderPage(makeStore('api'));
    fireEvent.change(await screen.findByLabelText('你想聊什么？'), { target: { value: '继续学习' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    expect(await screen.findByText(/请求编号冲突/)).toBeTruthy();
    expect(sessionStorage.getItem('goalroute.chat.create.g1')).toBeNull();
    expect((screen.getByLabelText('你想聊什么？') as HTMLTextAreaElement).value).toBe('继续学习');
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await screen.findByRole('button', { name: '核对并重试发送' });
    expect(mocks.createAgentSession.mock.calls[0][1]).not.toBe(mocks.createAgentSession.mock.calls[1][1]);
  });

  it('有首次草稿时切换历史再新建会保留草稿且不创建空会话', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [], total: 0 });
    mocks.createAgentSession.mockResolvedValue(session);
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    renderPage(makeStore('api'));
    fireEvent.change(await screen.findByLabelText('你想聊什么？'), { target: { value: '先记录这个想法' } });
    expect((screen.getByRole('button', { name: '根据当前进度，我接下来应该做什么？' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '全部会话' }));
    fireEvent.click(await screen.findByRole('button', { name: '新建会话' }));
    expect((await screen.findByLabelText('你想聊什么？') as HTMLTextAreaElement).value).toBe('先记录这个想法');
    expect(mocks.createAgentSession).not.toHaveBeenCalled();
    expect(mocks.appendAgentMessage).not.toHaveBeenCalled();
  });

  it('首次消息发送结果未知时保留原请求编号供重试', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [], total: 0 });
    mocks.createAgentSession.mockResolvedValue(session);
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    mocks.appendAgentMessage.mockReset().mockRejectedValueOnce(new Error('网络中断')).mockResolvedValueOnce({ message: {
      messageId: 'u1', sessionId: 's1', role: 'USER', content: '开始学习', sequenceNo: 1, payload: null, createdAt: session.createdAt }, replayed: true });
    mocks.replyToAgentMessage.mockResolvedValue({ message: { messageId: 'a1', sessionId: 's1', role: 'ASSISTANT',
      content: '一起开始。', sequenceNo: 2, payload: null, createdAt: session.createdAt }, replayed: false });
    renderPage(makeStore('api'));
    fireEvent.change(await screen.findByLabelText('你想聊什么？'), { target: { value: '开始学习' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    const retry = await screen.findByRole('button', { name: '核对并重试发送' });
    await waitFor(() => expect((retry as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(retry);
    expect(await screen.findByText('一起开始。')).toBeTruthy();
    expect(mocks.appendAgentMessage.mock.calls[0][2]).toBe(mocks.appendAgentMessage.mock.calls[1][2]);
  });

  it('刷新后恢复已创建的会话并发送草稿，不重复列出会话', async () => {
    const key = '2dd1a239-4b36-4d82-b471-1513f72d46aa';
    sessionStorage.setItem('goalroute.chat.create.g1', key);
    sessionStorage.setItem('goalroute.chat.draft.new.g1', '恢复这条消息');
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.createAgentSession.mockResolvedValue(session);
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    mocks.appendAgentMessage.mockResolvedValue({ message: { messageId: 'u1', sessionId: 's1', role: 'USER',
      content: '恢复这条消息', sequenceNo: 1, payload: null, createdAt: session.createdAt }, replayed: false });
    mocks.replyToAgentMessage.mockResolvedValue({ message: { messageId: 'a1', sessionId: 's1', role: 'ASSISTANT',
      content: '已收到。', sequenceNo: 2, payload: null, createdAt: session.createdAt }, replayed: false });
    renderPage(makeStore('api'));
    fireEvent.click(await screen.findByRole('button', { name: '恢复并发送' }));
    expect(await screen.findByText('已收到。')).toBeTruthy();
    expect(mocks.createAgentSession).toHaveBeenCalledWith({ goalId: 'g1', title: null }, key);
    expect(screen.getAllByRole('button', { name: /八周计划跟进/ })).toHaveLength(1);
    expect(sessionStorage.getItem('goalroute.chat.create.g1')).toBeNull();
  });

  it('从空状态选择问题后填入草稿，发送前不创建会话', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [], total: 0 });
    mocks.createAgentSession.mockResolvedValue(session);
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    renderPage(makeStore('api'));
    fireEvent.click(await screen.findByRole('button', { name: '根据当前进度，我接下来应该做什么？' }));
    expect((screen.getByLabelText('你想聊什么？') as HTMLTextAreaElement).value).toBe('根据当前进度，我接下来应该做什么？');
    expect(document.activeElement).toBe(screen.getByLabelText('你想聊什么？'));
    expect(mocks.createAgentSession).not.toHaveBeenCalled();
    expect(mocks.appendAgentMessage).not.toHaveBeenCalled();
  });

  it('发送建议时创建会话失败，保留草稿并允许重试', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [], total: 0 });
    mocks.createAgentSession.mockReset().mockRejectedValueOnce(new Error('网络中断'));
    renderPage(makeStore('api'));
    fireEvent.click(await screen.findByRole('button', { name: '根据当前进度，我接下来应该做什么？' }));
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    expect(await screen.findByText(/新建会话失败：网络中断/)).toBeTruthy();
    expect((screen.getByLabelText('你想聊什么？') as HTMLTextAreaElement).value).toBe('根据当前进度，我接下来应该做什么？');
    expect((screen.getByRole('button', { name: '发送' }) as HTMLButtonElement).disabled).toBe(false);
    expect(mocks.appendAgentMessage).not.toHaveBeenCalled();
  });

  it('对话建议只填入输入框，由用户决定是否发送', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    renderPage(makeStore('api'));
    fireEvent.click(await screen.findByRole('button', { name: '根据当前进度，我接下来应该做什么？' }));
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('根据当前进度，我接下来应该做什么？');
    expect(document.activeElement).toBe(screen.getByRole('textbox'));
    expect(screen.queryByRole('button', { name: '帮我看看最近的计划是否合理' })).toBeNull();
    expect(mocks.appendAgentMessage).not.toHaveBeenCalled();
  });

  it('只基于当前会话目标提示受阻与逾期，并由用户决定是否发送', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    const task = { taskId: 't1', goalId: 'g1', stageId: 's1', parentTaskId: null, title: '练习',
      status: 'BLOCKED' as const, dueDate: '2020-01-01', priority: '中' as const,
      plannedMinutes: 30, completionCriteria: '完成练习' };
    const state: DemoState = { goals: [goal], stages: [], tasks: [task,
      { ...task, taskId: 't2', status: 'COMPLETED' }, { ...task, taskId: 't3', goalId: 'other' }], logs: [], proposals: [] };
    renderPage(makeStore('api', { state }));
    const blocked = await screen.findByRole('button', { name: /1 项任务处于受阻状态/ });
    expect(await screen.findByRole('button', { name: /1 项未完成任务已逾期/ })).toBeTruthy();
    fireEvent.click(blocked);
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('请结合当前受阻任务，帮我分析下一步。');
    expect(mocks.appendAgentMessage).not.toHaveBeenCalled();
  });

  it('按服务端本地日期提示今天和未来三天到期的未完成任务', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    const task = { taskId: 't1', goalId: 'g1', stageId: 's1', parentTaskId: null, title: '练习',
      status: 'TODO' as const, dueDate: '2026-11-04', priority: '中' as const,
      plannedMinutes: 30, completionCriteria: '完成练习' };
    const state: DemoState = { goals: [goal], stages: [], tasks: [task,
      { ...task, taskId: 't2', dueDate: '2026-11-07' },
      { ...task, taskId: 't3', dueDate: '2026-11-08' },
      { ...task, taskId: 't4', status: 'COMPLETED' },
      { ...task, taskId: 't5', goalId: 'other' }], logs: [], proposals: [] };
    renderPage(makeStore('api', { state }));
    expect(await screen.findByRole('button', { name: /1 项未完成任务今天到期/ })).toBeTruthy();
    const upcoming = screen.getByRole('button', { name: /1 项未完成任务将在未来 3 天到期/ });
    fireEvent.click(upcoming);
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('请帮我梳理未来 3 天到期的任务，并建议如何安排。');
    expect(mocks.appendAgentMessage).not.toHaveBeenCalled();
  });

  it('日历日期读取失败时不显示基于日期的提醒', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    const task = { taskId: 't1', goalId: 'g1', stageId: 's1', parentTaskId: null, title: '练习',
      status: 'TODO' as const, dueDate: '2026-11-04', priority: '中' as const,
      plannedMinutes: 30, completionCriteria: '完成练习' };
    const base = makeStore('api');
    const getCalendar = vi.fn(base.getCalendar).mockRejectedValueOnce(new Error('offline'));
    renderPage(makeStore('api', { getCalendar,
      state: { goals: [goal], stages: [], tasks: [task], logs: [], proposals: [] } }));
    expect(await screen.findByText('到期提醒暂时不可用。')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /今天到期/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /未来 3 天到期/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByRole('button', { name: /今天到期/ })).toBeTruthy();
    expect(screen.queryByText('到期提醒暂时不可用。')).toBeNull();
  });

  it('对话动态刷新后使用新日期，失败时不保留旧日期提示', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    const task = { taskId: 't1', goalId: 'g1', stageId: 's1', parentTaskId: null, title: '练习',
      status: 'TODO' as const, dueDate: '2026-11-04', priority: '中' as const, plannedMinutes: 30, completionCriteria: '' };
    const base = makeStore('api');
    const getCalendar = vi.fn(base.getCalendar);
    renderPage(makeStore('api', { getCalendar, state: { goals: [goal], stages: [], tasks: [task], logs: [], proposals: [] } }));
    expect(await screen.findByRole('button', { name: /今天到期/ })).toBeTruthy();
    const calendar = await base.getCalendar('g1');
    getCalendar.mockResolvedValueOnce({ ...calendar, today: '2026-11-05' });
    fireEvent(window, new Event(ATTENTION_REFRESH_EVENT));
    expect(await screen.findByRole('button', { name: /已逾期/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /今天到期/ })).toBeNull();
    getCalendar.mockRejectedValueOnce(new Error('offline'));
    fireEvent(window, new Event(ATTENTION_REFRESH_EVENT));
    await waitFor(() => expect(screen.queryByRole('button', { name: /已逾期/ })).toBeNull());
  });

  it('日历版本比工作区更新时隐藏旧任务动态并提供刷新', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    const task = { taskId: 't1', goalId: 'g1', stageId: 's1', parentTaskId: null, title: '练习',
      status: 'BLOCKED' as const, dueDate: '2026-11-04', priority: '中' as const, plannedMinutes: 30, completionCriteria: '' };
    const base = makeStore('api');
    const calendar = await base.getCalendar('g1');
    const refresh = vi.fn(async () => {});
    const getCalendar = vi.fn(async () => ({ ...calendar, sourceVersion: 'sv-2' }));
    renderPage(makeStore('api', { refresh, getCalendar,
      state: { goals: [goal], stages: [], tasks: [task], logs: [], proposals: [] } }));
    expect(await screen.findByText('目标数据已变化，刷新后查看最新动态。')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /受阻状态/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /今天到期/ })).toBeNull();
    getCalendar.mockRejectedValueOnce(new Error('offline'));
    fireEvent(window, new Event(ATTENTION_REFRESH_EVENT));
    expect(await screen.findByText('到期提醒暂时不可用。')).toBeTruthy();
    expect(screen.getByText('目标数据已变化，刷新后查看最新动态。')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /受阻状态/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '刷新' }));
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('长对话提供返回输入框的入口并将键盘焦点放入输入框', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: Array.from({ length: 4 }, (_, i) => ({
      messageId: `m${i}`, sessionId: 's1', role: i % 2 ? 'ASSISTANT' : 'USER', content: `消息 ${i}`,
      sequenceNo: i + 1, payload: null, createdAt: session.createdAt,
    })) });
    renderPage(makeStore('api'));
    fireEvent.click(await screen.findByRole('button', { name: '写消息' }));
    expect(document.activeElement).toBe(screen.getByRole('textbox'));
  });

  it('可以复制助手回复原文', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [{ messageId: 'a1', sessionId: 's1',
      role: 'ASSISTANT', content: '**下一步**', sequenceNo: 1, payload: null, createdAt: session.createdAt }] });
    try {
      renderPage(makeStore('api'));
      fireEvent.click(await screen.findByRole('button', { name: '复制回复' }));
      expect(await screen.findByRole('button', { name: '回复已复制' })).toBeTruthy();
      expect(writeText).toHaveBeenCalledWith('**下一步**');
    } finally {
      Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('追加消息后把服务端返回的消息加进正文', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1, limit: 20, offset: 0 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    mocks.appendAgentMessage.mockResolvedValue({
      message: {
        messageId: 'm2',
        sessionId: 's1',
        role: 'USER',
        content: '下周开始做小项目。',
        sequenceNo: 1,
        payload: null,
        createdAt: '2026-11-02T10:10:00Z',
      },
      replayed: false,
    });

    mocks.replyToAgentMessage.mockResolvedValue({ message: {
      messageId: 'r1', sessionId: 's1', role: 'ASSISTANT', content: '可以先拆分任务。',
      sequenceNo: 2, payload: null, createdAt: '2026-11-02T10:11:00Z',
    }, replayed: false });

    renderPage(makeStore('api'));

    expect(await screen.findByText('还没有消息')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('与智能体对话'), {
      target: { value: '下周开始做小项目。' },
    });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));

    await waitFor(() => expect(mocks.appendAgentMessage).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('下周开始做小项目。')).toBeTruthy();
    expect(await screen.findByText('可以先拆分任务。')).toBeTruthy();
    expect(mocks.replyToAgentMessage).toHaveBeenCalledWith('s1', 'm2');
  });

  it('Enter 发送，换行和输入法组合输入不会发送', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    mocks.appendAgentMessage.mockResolvedValue({ message: { messageId: 'u1', sessionId: 's1', role: 'USER',
      content: '继续学习', sequenceNo: 1, payload: null, createdAt: session.createdAt }, replayed: false });
    mocks.replyToAgentMessage.mockResolvedValue({ message: { messageId: 'a1', sessionId: 's1', role: 'ASSISTANT',
      content: '好的。', sequenceNo: 2, payload: null, createdAt: session.createdAt }, replayed: false });
    renderPage(makeStore('api'));
    const input = await screen.findByLabelText('与智能体对话');
    fireEvent.change(input, { target: { value: '继续学习' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
    expect(mocks.appendAgentMessage).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(mocks.appendAgentMessage).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('好的。')).toBeTruthy();
  });

  it('长对话可跳到最新消息而不自动移动阅读位置', async () => {
    const messages = Array.from({ length: 4 }, (_, index) => ({ messageId: `m${index}`, sessionId: 's1',
      role: (index % 2 ? 'ASSISTANT' : 'USER') as 'ASSISTANT' | 'USER', content: `消息 ${index}`,
      sequenceNo: index + 1, payload: null, createdAt: session.createdAt }));
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages });
    const scroll = vi.fn();
    const original = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scroll;
    try {
      renderPage(makeStore('api'));
      const button = await screen.findByRole('button', { name: '最新消息' });
      expect(scroll).not.toHaveBeenCalled();
      fireEvent.click(button);
      expect(scroll).toHaveBeenCalledWith({ block: 'start' });
    } finally { HTMLElement.prototype.scrollIntoView = original; }
  });

  it('触屏设备回车保留换行，发送按钮仍可提交', async () => {
    const matchMedia = vi.spyOn(window, 'matchMedia').mockImplementation(query => ({
      matches: query === '(hover: none) and (pointer: coarse)', media: query, onchange: null,
      addListener: () => {}, removeListener: () => {}, addEventListener: () => {},
      removeEventListener: () => {}, dispatchEvent: () => false,
    }));
    try {
      mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
      mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
      mocks.appendAgentMessage.mockResolvedValue({ message: { messageId: 'u1', sessionId: 's1', role: 'USER',
        content: '第一行', sequenceNo: 1, payload: null, createdAt: session.createdAt }, replayed: false });
      mocks.replyToAgentMessage.mockResolvedValue({ message: { messageId: 'a1', sessionId: 's1', role: 'ASSISTANT',
        content: '收到。', sequenceNo: 2, payload: null, createdAt: session.createdAt }, replayed: false });
      renderPage(makeStore('api'));
      const input = await screen.findByLabelText('与智能体对话');
      fireEvent.change(input, { target: { value: '第一行' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(mocks.appendAgentMessage).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: '发送' }));
      expect(await screen.findByText('收到。')).toBeTruthy();
    } finally { matchMedia.mockRestore(); }
  });

  it('首条消息保存后更新会话标题且不覆盖回复内容', async () => {
    const unnamed = { ...session, title: null };
    mocks.listAgentSessions.mockResolvedValue({ items: [unnamed], total: 1 });
    mocks.getAgentSession.mockReset().mockResolvedValueOnce({ ...unnamed, messages: [] })
      .mockResolvedValueOnce({ ...unnamed, title: '制定学习计划', messages: [] });
    mocks.appendAgentMessage.mockResolvedValue({ message: { messageId: 'u1', sessionId: 's1', role: 'USER',
      content: '制定学习计划', sequenceNo: 1, payload: null, createdAt: session.createdAt }, replayed: false });
    mocks.replyToAgentMessage.mockResolvedValue({ message: { messageId: 'a1', sessionId: 's1', role: 'ASSISTANT',
      content: '我们先看看目标。', sequenceNo: 2, payload: null, createdAt: session.createdAt }, replayed: false });
    renderPage(makeStore('api'));
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: '制定学习计划' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    expect(await screen.findByRole('heading', { name: '制定学习计划' })).toBeTruthy();
    expect(await screen.findByText('我们先看看目标。')).toBeTruthy();
    expect(screen.getByRole('button', { name: /制定学习计划/ })).toBeTruthy();
  });

  it('读取失败时给出错误态与重试', async () => {
    mocks.listAgentSessions.mockRejectedValueOnce(new Error('boom'));
    mocks.listAgentSessions.mockResolvedValueOnce({ items: [], total: 0, limit: 20, offset: 0 });

    renderPage(makeStore('api'));

    expect(await screen.findByText('读取会话失败')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /重\s*试/ }));

    await waitFor(() => expect(mocks.listAgentSessions).toHaveBeenCalledTimes(2));
  });

  it('回复失败时保留用户消息并可重试，不重复发送', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    const userMessage = { messageId: 'u1', sessionId: 's1', role: 'USER', content: '怎样调整？',
      sequenceNo: 1, payload: null, createdAt: '2026-11-02T10:10:00Z' };
    mocks.appendAgentMessage.mockResolvedValue({ message: userMessage, replayed: false });
    mocks.replyToAgentMessage.mockReset().mockRejectedValueOnce(new Error('模型暂不可用'))
      .mockResolvedValueOnce({ message: { ...userMessage, messageId: 'a1', role: 'ASSISTANT',
        content: '可以先减少任务量。', sequenceNo: 2 }, replayed: false });
    renderPage(makeStore('api'));
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: '怎样调整？' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    expect(await screen.findByText('模型暂不可用')).toBeTruthy();
    expect(screen.getByText('怎样调整？')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '重试回复' }));
    expect(await screen.findByText('可以先减少任务量。')).toBeTruthy();
    expect(mocks.appendAgentMessage).toHaveBeenCalledTimes(1);
  });

  it('模型服务不可用时在输入框之前说明原因并提供配置入口', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    mocks.appendAgentMessage.mockResolvedValue({ message: { messageId: 'u1', sessionId: 's1', role: 'USER',
      content: '你好', sequenceNo: 1, payload: null, createdAt: session.createdAt }, replayed: false });
    mocks.replyToAgentMessage.mockRejectedValueOnce(new HttpError(503, 'CHAT_PROVIDER_FAILED', '请先配置模型'));
    renderPage(makeStore('api'));
    fireEvent.change(await screen.findByLabelText('与智能体对话'), { target: { value: '你好' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    const reason = await screen.findByText('请先配置模型');
    const input = screen.getByLabelText('与智能体对话');
    expect(reason.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('link', { name: '检查模型配置' }).getAttribute('href')).toBe('/settings/model');
    expect(screen.getByRole('button', { name: '重试回复' })).toBeTruthy();
  });

  it('回复失败后可选择继续提问', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [{
      messageId: 'u1', sessionId: 's1', role: 'USER', content: '上一条问题', sequenceNo: 1,
      payload: null, createdAt: '2026-11-02T10:10:00Z',
    }] });
    renderPage(makeStore('api'));
    fireEvent.click(await screen.findByRole('button', { name: '暂不重试，继续提问' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '新的问题' } });
    expect((screen.getByRole('button', { name: '发送' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('将助手回复渲染为 Markdown，同时保留用户消息原文', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [
      { messageId: 'u1', sessionId: 's1', role: 'USER', content: '**原文**', sequenceNo: 1, createdAt: session.createdAt },
      { messageId: 'a1', sessionId: 's1', role: 'ASSISTANT', content: '**建议**\n\n- 第一步\n\n| 目标 | 进度 |\n| --- | --- |\n| 学习 | 进行中 |\n\n<script>bad()</script>', sequenceNo: 2, createdAt: session.createdAt },
    ] });
    renderPage(makeStore('api'));
    expect(await screen.findByText('**原文**')).toBeTruthy();
    expect((await screen.findByText('建议')).tagName).toBe('STRONG');
    expect(screen.getByText('第一步').tagName).toBe('LI');
    expect(screen.getByRole('table')).toBeTruthy();
    expect(screen.getByRole('cell', { name: '进行中' })).toBeTruthy();
    expect(screen.queryByText('bad()')).toBeNull();
  });

  it('只展示助手实际使用的已知查询工具', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [{
      messageId: 'a1', sessionId: 's1', role: 'ASSISTANT', content: '这是建议。', sequenceNo: 1,
      createdAt: session.createdAt, payload: { generatedByServer: true, usedTools: ['get_current_plan', 'get_goal_observations', 'unknown', 'get_current_plan'] },
    }] });
    renderPage(makeStore('api'));
    expect(await screen.findByText('已查询：当前阶段与任务、各目标的任务动态')).toBeTruthy();
    expect(screen.queryByText(/unknown/)).toBeNull();
  });

  it('展示查询时的跨目标汇总并提供对应目标对话入口', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [{ messageId: 'a1', sessionId: 's1',
      role: 'ASSISTANT', content: '项目目标有任务受阻。', sequenceNo: 1, createdAt: session.createdAt,
      payload: { generatedByServer: true, usedTools: ['get_goal_observations'], goalObservations: {
        generatedAt: '2026-11-02T10:00:00Z', items: [{ goalId: 'g2', goalTitle: '项目', blockedCount: 1, overdueCount: 2 }],
      } } }] });
    renderPage(makeStore('api', { state: { goals: [goal, { ...goal, goalId: 'g2', title: '项目' }],
      stages: [], tasks: [], logs: [], proposals: [] } }));
    expect(await screen.findByText('项目 · 1 项受阻 · 2 项逾期')).toBeTruthy();
    expect(screen.getByText(/当前状态可能已变化/)).toBeTruthy();
    expect(screen.getByRole('link', { name: '进入目标对话' }).getAttribute('href')).toBe('/goals/g2/sessions');
  });

  it('展示跨目标进度并区分没有任务的目标', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [{ messageId: 'a1', sessionId: 's1',
      role: 'ASSISTANT', content: '这是你的目标。', sequenceNo: 1, createdAt: session.createdAt,
      payload: { generatedByServer: true, usedTools: ['get_goals_overview'], goalOverview: {
        generatedAt: '2026-11-02T10:00:00Z', items: [
          { goalId: 'g1', goalTitle: goal.title, dueDate: '2026-12-31', taskCount: 3, completedCount: 1 },
          { goalId: 'g2', goalTitle: '新目标', dueDate: null, taskCount: 0, completedCount: 0 },
        ],
      } } }] });
    renderPage(makeStore('api', { state: { goals: [goal, { ...goal, goalId: 'g2', title: '新目标' }],
      stages: [], tasks: [], logs: [], proposals: [] } }));
    expect(await screen.findByText('新目标 · 尚无任务')).toBeTruthy();
    expect(screen.getByText('八周 Python 基础 · 已完成 1 / 3 项 · 截止 2026-12-31')).toBeTruthy();
    expect(screen.getAllByRole('link', { name: '进入目标对话' })).toHaveLength(2);
  });

  it('聊天中的新目标草稿进入创建表单，确认前不写入', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [{ messageId: 'a1', sessionId: 's1',
      role: 'ASSISTANT', content: '请检查新目标。', sequenceNo: 1, createdAt: session.createdAt,
      payload: { generatedByServer: true, usedTools: ['prepare_goal_creation'], action: { type: 'goal_creation',
        intent: '新建学习绘画目标，每周两小时', draft: { title: '学习绘画', category: null, priority: null,
          dueDate: null, weeklyAvailableMinutes: 120, completionCriteria: null } } } }] });
    const createGoal = vi.fn(() => ok());
    render(<StoreContext.Provider value={makeStore('api', { createGoal })}><MemoryRouter initialEntries={['/goals/g1/sessions']}>
      <Routes><Route path="/goals/:goalId/sessions" element={<AgentSessionsPage />} />
        <Route path="/goals/new" element={<GoalNewPage />} /></Routes>
    </MemoryRouter></StoreContext.Provider>);
    expect(await screen.findByText('新目标草稿：学习绘画')).toBeTruthy();
    expect(createGoal).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('link', { name: '检查并创建目标' }));
    expect((await screen.findByLabelText('标题') as HTMLInputElement).value).toBe('学习绘画');
    expect((screen.getByLabelText('每周可投入（小时）') as HTMLInputElement).value).toBe('2');
    expect(screen.getByText('查看对话整理的要求')).toBeTruthy();
    expect(createGoal).not.toHaveBeenCalled();
  });

  it('助手提出规划入口时允许用户检查要求，不自动创建方案', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [
      { messageId: 'u1', sessionId: 's1', role: 'USER', content: '下周减少任务', sequenceNo: 1, payload: null, createdAt: session.createdAt },
      { messageId: 'a1', sessionId: 's1', role: 'ASSISTANT', content: '可以先审阅。', sequenceNo: 2,
        payload: { generatedByServer: true, usedTools: ['prepare_plan_review'] }, createdAt: session.createdAt },
    ] });
    const generateInitial = vi.fn(() => ok());
    renderPage(makeStore('api', { generateInitial }));
    const link = await screen.findByRole('link', { name: '检查要求并规划' });
    expect(link.getAttribute('href')).toBe('/goals/g1/planning');
    expect(generateInitial).not.toHaveBeenCalled();
  });

  it('多轮规划要求传递整理后的完整意图，供用户在方案页检查', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [
      { messageId: 'u1', sessionId: 's1', role: 'USER', content: '增加一项复习任务', sequenceNo: 1, payload: null, createdAt: session.createdAt },
      { messageId: 'u2', sessionId: 's1', role: 'USER', content: '下周五之前', sequenceNo: 2, payload: null, createdAt: session.createdAt },
      { messageId: 'a1', sessionId: 's1', role: 'ASSISTANT', content: '请检查要求。', sequenceNo: 3, createdAt: session.createdAt,
        payload: { generatedByServer: true, usedTools: ['prepare_plan_review'],
          action: { type: 'plan_review', intent: '增加一项复习任务，要求下周五之前完成' } } },
    ] });
    function PlanningTarget() { const location = useLocation(); return <p>{location.state?.intent}</p>; }
    render(<StoreContext.Provider value={makeStore('api')}><MemoryRouter initialEntries={['/goals/g1/sessions']}>
      <Routes><Route path="/goals/:goalId/sessions" element={<AgentSessionsPage />} />
        <Route path="/goals/:goalId/planning" element={<PlanningTarget />} /></Routes>
    </MemoryRouter></StoreContext.Provider>);
    expect(await screen.findByText('整理的要求：增加一项复习任务，要求下周五之前完成')).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: '检查要求并规划' }));
    expect(await screen.findByText('增加一项复习任务，要求下周五之前完成')).toBeTruthy();
  });

  it('任务状态草稿展示前后变化，只有确认后才提交生成时的版本', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [{ messageId: 'a1', sessionId: 's1',
      role: 'ASSISTANT', content: '请确认。', sequenceNo: 1, createdAt: session.createdAt,
      payload: { generatedByServer: true, action: { type: 'task_status', taskId: 't1', title: '练习', before: 'TODO', after: 'IN_PROGRESS', sourceVersion: 'sv-1' } } }] });
    mocks.updateTaskStatus.mockResolvedValue({ sourceVersion: 'sv-2' });
    const task = { taskId: 't1', goalId: 'g1', stageId: 'st1', parentTaskId: null, title: '练习',
      status: 'TODO' as const, dueDate: null, priority: '中' as const, plannedMinutes: 30, completionCriteria: '完成' };
    const { container } = renderPage(makeStore('api', { state: { goals: [goal], stages: [], tasks: [task], logs: [], proposals: [] } }));
    expect(await screen.findByText('状态：待办 → 进行中')).toBeTruthy();
    expect(screen.getByRole('region', { name: '任务状态修改' })).toBeTruthy();
    const accessibility = await axe.run(container, { rules: { 'color-contrast': { enabled: false }, 'label-content-name-mismatch': { enabled: false }, region: { enabled: false } } });
    expect(accessibility.violations.map(item => `${item.id}: ${item.description}`)).toEqual([]);
    expect(mocks.updateTaskStatus).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '确认更新任务状态' }));
    await waitFor(() => expect(mocks.updateTaskStatus).toHaveBeenCalledWith('t1', { status: 'IN_PROGRESS', sourceVersion: 'sv-1' }));
    expect(await screen.findByText('任务状态已更新')).toBeTruthy();
    expect(screen.getByRole('region', { name: '任务状态修改' }).textContent).toContain('任务状态已更新');
  });

  it('目标版本变化后不允许确认旧的任务草稿', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [{ messageId: 'a1', sessionId: 's1',
      role: 'ASSISTANT', content: '请确认。', sequenceNo: 1, createdAt: session.createdAt,
      payload: { generatedByServer: true, action: { type: 'task_status', taskId: 't1', title: '练习', before: 'TODO', after: 'IN_PROGRESS', sourceVersion: 'sv-1' } } }] });
    const task = { taskId: 't1', goalId: 'g1', stageId: 'st1', parentTaskId: null, title: '练习',
      status: 'TODO' as const, dueDate: null, priority: '中' as const, plannedMinutes: 30, completionCriteria: '完成' };
    renderPage(makeStore('api', { state: { goals: [{ ...goal, sourceVersion: 'sv-2' }], stages: [], tasks: [task], logs: [], proposals: [] } }));
    expect(await screen.findByText('任务或目标已变化，请重新提出请求。')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '确认更新任务状态' })).toBeNull();
    expect(mocks.updateTaskStatus).not.toHaveBeenCalled();
  });

  it('保存成功但刷新失败时保留成功结果，并允许重试刷新', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [{ messageId: 'a1', sessionId: 's1',
      role: 'ASSISTANT', content: '请确认。', sequenceNo: 1, createdAt: session.createdAt,
      payload: { generatedByServer: true, action: { type: 'task_status', taskId: 't1', title: '练习', before: 'TODO', after: 'IN_PROGRESS', sourceVersion: 'sv-1' } } }] });
    mocks.updateTaskStatus.mockResolvedValue({ sourceVersion: 'sv-2' });
    const task = { taskId: 't1', goalId: 'g1', stageId: 'st1', parentTaskId: null, title: '练习',
      status: 'TODO' as const, dueDate: null, priority: '中' as const, plannedMinutes: 30, completionCriteria: '完成' };
    const refresh = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined);
    renderPage(makeStore('api', { refresh, state: { goals: [goal], stages: [], tasks: [task], logs: [], proposals: [] } }));
    fireEvent.click(await screen.findByRole('button', { name: '确认更新任务状态' }));
    expect(await screen.findByText('任务状态已更新')).toBeTruthy();
    expect(await screen.findByText('数据刷新失败，请重试刷新以查看最新状态。')).toBeTruthy();
    expect(screen.queryByText(/更新失败/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '重试刷新' }));
    await waitFor(() => expect(screen.queryByText('数据刷新失败，请重试刷新以查看最新状态。')).toBeNull());
    expect(mocks.updateTaskStatus).toHaveBeenCalledTimes(1);
  });

  it('已有目标数据刷新失败时保留会话并提示重试', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    const refresh = vi.fn().mockResolvedValue(undefined);
    renderPage(makeStore('api', { error: '网络中断', refresh }));
    expect(await screen.findByRole('heading', { name: '八周计划跟进' })).toBeTruthy();
    expect(screen.getByText(/当前显示的是上次读取的数据：网络中断/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '重试刷新' }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('任务字段修改展示差异并仅在确认后使用原版本提交', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [{ messageId: 'a1', sessionId: 's1',
      role: 'ASSISTANT', content: '请确认任务修改。', sequenceNo: 1, createdAt: session.createdAt,
      payload: { generatedByServer: true, action: { type: 'task_edit', taskId: 't1', title: '练习', field: 'plannedMinutes',
        before: 30, after: 90, sourceVersion: 'sv-1' } } }] });
    mocks.updateTaskStatus.mockResolvedValue({ sourceVersion: 'sv-2' });
    const task = { taskId: 't1', goalId: 'g1', stageId: 'st1', parentTaskId: null, title: '练习',
      status: 'TODO' as const, dueDate: null, priority: '中' as const, plannedMinutes: 30, completionCriteria: '完成' };
    renderPage(makeStore('api', { state: { goals: [goal], stages: [], tasks: [task], logs: [], proposals: [] } }));
    expect(await screen.findByText('当前：30 分钟')).toBeTruthy();
    expect(screen.getByText('修改为：90 分钟')).toBeTruthy();
    expect(mocks.updateTaskStatus).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '确认更新任务' }));
    await waitFor(() => expect(mocks.updateTaskStatus).toHaveBeenCalledWith('t1', { sourceVersion: 'sv-1', plannedMinutes: 90 }));
    expect(await screen.findByText('任务已更新')).toBeTruthy();
  });

  it('确认执行记录后保存，网络中断重试沿用同一幂等编号', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [{ messageId: 'a1', sessionId: 's1',
      role: 'ASSISTANT', content: '请确认记录。', sequenceNo: 1, createdAt: session.createdAt,
      payload: { generatedByServer: true, action: { type: 'execution_log', taskId: 't1', title: '练习',
        actualMinutes: 30, content: '完成第一章', blockedReason: null, idempotencyKey: 'stable-key' } } }] });
    mocks.createExecutionLog.mockReset().mockRejectedValueOnce(new Error('网络中断')).mockResolvedValueOnce({ replayed: true });
    const task = { taskId: 't1', goalId: 'g1', stageId: 'st1', parentTaskId: null, title: '练习',
      status: 'TODO' as const, dueDate: null, priority: '中' as const, plannedMinutes: 30, completionCriteria: '完成' };
    renderPage(makeStore('api', { state: { goals: [goal], stages: [], tasks: [task], logs: [], proposals: [] } }));
    expect(await screen.findByText('完成内容：完成第一章')).toBeTruthy();
    expect(mocks.createExecutionLog).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '确认保存执行记录' }));
    expect(await screen.findByText(/网络中断/)).toBeTruthy();
    expect(screen.getByText('操作未完成')).toBeTruthy();
    expect(screen.queryByText('发送或回复失败')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '确认保存执行记录' }));
    expect(await screen.findByText('执行记录已保存')).toBeTruthy();
    expect(screen.queryByText('操作未完成')).toBeNull();
    expect(mocks.createExecutionLog).toHaveBeenCalledTimes(2);
    expect(mocks.createExecutionLog.mock.calls[0][2]).toBe('stable-key');
    expect(mocks.createExecutionLog.mock.calls[1][2]).toBe('stable-key');
  });

  it('重新打开会话时展示后端回读的操作结果', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [
      { messageId: 'a1', sessionId: 's1', role: 'ASSISTANT', content: '状态建议', sequenceNo: 1, createdAt: session.createdAt,
        payload: { generatedByServer: true, actionResult: 'updated', action: { type: 'task_status', taskId: 't1', title: '练习', before: 'TODO', after: 'IN_PROGRESS', sourceVersion: 'sv-1' } } },
      { messageId: 'a2', sessionId: 's1', role: 'ASSISTANT', content: '记录建议', sequenceNo: 2, createdAt: session.createdAt,
        payload: { generatedByServer: true, actionResult: 'saved', action: { type: 'execution_log', taskId: 't1', title: '练习', actualMinutes: 30, content: '完成', blockedReason: null, idempotencyKey: 'key' } } },
    ] });
    renderPage(makeStore('api'));
    expect(await screen.findByText('任务状态已更新')).toBeTruthy();
    expect(screen.getByText('执行记录已保存')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '确认保存执行记录' })).toBeNull();
  });

  it('目标修改展示新旧值，并在确认后使用草稿版本提交', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [{ messageId: 'a1', sessionId: 's1',
      role: 'ASSISTANT', content: '请确认目标修改。', sequenceNo: 1, createdAt: session.createdAt,
      payload: { generatedByServer: true, action: { type: 'goal_edit', goalId: 'g1', field: 'weeklyAvailableMinutes',
        before: 240, after: 120, sourceVersion: 'sv-1' } } }] });
    mocks.updateGoal.mockResolvedValue({ sourceVersion: 'sv-2' });
    renderPage(makeStore('api'));
    expect(await screen.findByText('当前：240 分钟 / 周')).toBeTruthy();
    expect(screen.getByText('目标：八周 Python 基础')).toBeTruthy();
    expect(screen.getByText('修改为：120 分钟 / 周')).toBeTruthy();
    expect(mocks.updateGoal).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '确认更新目标' }));
    await waitFor(() => expect(mocks.updateGoal).toHaveBeenCalledWith('g1', { sourceVersion: 'sv-1', weeklyAvailableMinutes: 120 }));
    expect(await screen.findByText('目标已更新')).toBeTruthy();
  });

  it('目标版本变化时不执行旧草稿，已回读的修改显示完成', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    const action = { type: 'goal_edit', goalId: 'g1', field: 'weeklyAvailableMinutes', before: 240, after: 120, sourceVersion: 'sv-1' };
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [{ messageId: 'a1', sessionId: 's1',
      role: 'ASSISTANT', content: '草稿', sequenceNo: 1, createdAt: session.createdAt,
      payload: { generatedByServer: true, action } }] });
    const state: DemoState = { goals: [{ ...goal, sourceVersion: 'sv-2' }], stages: [], tasks: [], logs: [], proposals: [] };
    const rendered = renderPage(makeStore('api', { state }));
    expect(await screen.findByText('目标已变化，请重新提出请求。')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '确认更新目标' })).toBeNull();
    expect(mocks.updateGoal).not.toHaveBeenCalled();
    rendered.unmount();
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [{ messageId: 'a1', sessionId: 's1',
      role: 'ASSISTANT', content: '草稿', sequenceNo: 1, createdAt: session.createdAt,
      payload: { generatedByServer: true, actionResult: 'updated', action } }] });
    renderPage(makeStore('api', { state }));
    expect(await screen.findByText('目标已更新')).toBeTruthy();
  });

  it.each([
    ['description', '目标描述', '旧说明', '新的说明'],
    ['category', '目标分类', '学习', '工作'],
    ['priority', '优先级', 'NORMAL', '高'],
  ])('确认目标%s修改后提交并回显结果', async (field, label, before, after) => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [{ messageId: 'a1', sessionId: 's1',
      role: 'ASSISTANT', content: '请确认。', sequenceNo: 1, createdAt: session.createdAt,
      payload: { generatedByServer: true, action: { type: 'goal_edit', goalId: 'g1', field, before, after, sourceVersion: 'sv-1' } } }] });
    mocks.updateGoal.mockResolvedValue({});
    renderPage(makeStore('api'));
    expect(await screen.findByText(`修改${label}`)).toBeTruthy();
    expect(screen.getByText(`修改为：${after}`)).toBeTruthy();
    expect(mocks.updateGoal).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '确认更新目标' }));
    await waitFor(() => expect(mocks.updateGoal).toHaveBeenCalledWith('g1', { sourceVersion: 'sv-1', [field]: after }));
    expect(await screen.findByText('目标已更新')).toBeTruthy();
  });

  it('提醒范围草稿只有确认后才保存，并使用原设置防止覆盖', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    const action = { type: 'reminder_window', before: null, after: 7, defaultDays: 3 };
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [{ messageId: 'a1', sessionId: 's1',
      role: 'ASSISTANT', content: '请确认。', sequenceNo: 1, createdAt: session.createdAt,
      payload: { generatedByServer: true, action } }] });
    mocks.updateAssistantPreferences.mockResolvedValue({ dueSoonDays: 7, effectiveDueSoonDays: 7 });
    const rendered = renderPage(makeStore('api'));
    expect(await screen.findByText('修改为：7 天')).toBeTruthy();
    expect(screen.getByText('当前：系统默认（草稿生成时为 3 天）')).toBeTruthy();
    expect(mocks.updateAssistantPreferences).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '确认更新提醒设置' }));
    await waitFor(() => expect(mocks.updateAssistantPreferences).toHaveBeenCalledWith(7, null));
    expect(await screen.findByText('当前提醒范围已是所选设置')).toBeTruthy();
    rendered.unmount();
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [{ messageId: 'a1', sessionId: 's1',
      role: 'ASSISTANT', content: '请确认。', sequenceNo: 1, createdAt: session.createdAt,
      payload: { generatedByServer: true, action, actionResult: 'current_value_matches' } }] });
    renderPage(makeStore('api'));
    expect(await screen.findByText('当前提醒范围已是所选设置')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '确认更新提醒设置' })).toBeNull();
  });

  it('提醒设置确认后连接中断时，回读匹配值而不重复保存', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [{ messageId: 'a1', sessionId: 's1',
      role: 'ASSISTANT', content: '请确认。', sequenceNo: 1, createdAt: session.createdAt,
      payload: { generatedByServer: true, action: { type: 'reminder_window', before: null, after: 7, defaultDays: 3 } } }] });
    mocks.updateAssistantPreferences.mockReset().mockRejectedValueOnce(new Error('网络中断'));
    mocks.getAssistantPreferences.mockResolvedValue({ dueSoonDays: 7, effectiveDueSoonDays: 7 });
    renderPage(makeStore('api'));
    fireEvent.click(await screen.findByRole('button', { name: '确认更新提醒设置' }));
    expect(await screen.findByText('当前提醒范围已是所选设置')).toBeTruthy();
    expect(mocks.updateAssistantPreferences).toHaveBeenCalledTimes(1);
    expect(mocks.getAssistantPreferences).toHaveBeenCalledTimes(1);
  });

  it('提醒设置被其他操作修改时不显示成功', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [{ messageId: 'a1', sessionId: 's1',
      role: 'ASSISTANT', content: '请确认。', sequenceNo: 1, createdAt: session.createdAt,
      payload: { generatedByServer: true, action: { type: 'reminder_window', before: null, after: 7, defaultDays: 3 } } }] });
    mocks.updateAssistantPreferences.mockReset().mockRejectedValueOnce(new HttpError(409, 'PREFERENCE_CONFLICT', '设置已变化'));
    mocks.getAssistantPreferences.mockResolvedValue({ dueSoonDays: 5, effectiveDueSoonDays: 5 });
    renderPage(makeStore('api'));
    fireEvent.click(await screen.findByRole('button', { name: '确认更新提醒设置' }));
    expect(await screen.findByText(/设置已变化/)).toBeTruthy();
    expect(screen.queryByText('当前提醒范围已是所选设置')).toBeNull();
  });

  it('清除目标截止日期前展示未设置并在确认时发送 null', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [{ messageId: 'a1', sessionId: 's1',
      role: 'ASSISTANT', content: '请确认。', sequenceNo: 1, createdAt: session.createdAt,
      payload: { generatedByServer: true, action: { type: 'goal_edit', goalId: 'g1', field: 'dueDate',
        before: '2026-12-31', after: null, sourceVersion: 'sv-1' } } }] });
    mocks.updateGoal.mockResolvedValue({});
    renderPage(makeStore('api'));
    expect(await screen.findByText('修改为：未设置')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '确认更新目标' }));
    await waitFor(() => expect(mocks.updateGoal).toHaveBeenCalledWith('g1', { sourceVersion: 'sv-1', dueDate: null }));
    expect(await screen.findByText('目标已更新')).toBeTruthy();
  });

  it('未关联目标的会话可以作为通用对话继续使用', async () => {
    const unlinked = { ...session, goalId: null };
    mocks.listAgentSessions.mockImplementation(async (_limit, _offset, goalId) => goalId
      ? { items: [], total: 0 } : { items: [unlinked], total: 1 });
    mocks.getAgentSession.mockResolvedValue({ ...unlinked, messages: [] });
    renderPage(makeStore('api'));
    fireEvent.click(await screen.findByRole('button', { name: '全部会话' }));
    fireEvent.click(await screen.findByRole('button', { name: /八周计划跟进/ }));
    expect(await screen.findByLabelText('与智能体对话')).toBeTruthy();
    expect(screen.getByText(/通用对话.*进行中/)).toBeTruthy();
  });

  it('默认按目标读取会话，切换全部后可查看历史记录', async () => {
    const other = { ...session, sessionId: 's2', goalId: 'g2', title: '其他目标的会话' };
    mocks.listAgentSessions.mockImplementation(async (_limit, _offset, goalId) => goalId
      ? { items: [session], total: 1 } : { items: [other, session], total: 2 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    renderPage(makeStore('api'));
    await screen.findByRole('heading', { name: '八周计划跟进' });
    expect(mocks.listAgentSessions).toHaveBeenCalledWith(20, 0, 'g1', false);
    expect(screen.queryByRole('button', { name: /其他目标的会话/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '全部会话' }));
    expect(await screen.findByRole('button', { name: /其他目标的会话/ })).toBeTruthy();
    expect(mocks.listAgentSessions).toHaveBeenLastCalledWith(20, 0, undefined, false);
  });

  it('从目标进入时默认打开该目标的会话，而不是最近的其他目标会话', async () => {
    const other = { ...session, sessionId: 's2', goalId: 'g2', title: '其他目标的会话' };
    mocks.listAgentSessions.mockResolvedValue({ items: [other, session], total: 2 });
    mocks.getAgentSession.mockResolvedValue({ ...session, messages: [] });
    renderPage(makeStore('api'));
    expect(await screen.findByRole('heading', { name: '八周计划跟进' })).toBeTruthy();
    expect(mocks.getAgentSession).toHaveBeenCalledWith('s1');
    expect(mocks.getAgentSession).not.toHaveBeenCalledWith('s2');
  });

  it('当前列表没有此目标会话时，保留其他会话供主动选择', async () => {
    const other = { ...session, sessionId: 's2', goalId: 'g2', title: '其他目标的会话' };
    mocks.listAgentSessions.mockResolvedValue({ items: [other], total: 1 });
    renderPage(makeStore('api'));
    expect(await screen.findByText(/围绕「八周 Python 基础」聊聊/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /其他目标的会话/ })).toBeTruthy();
    expect(mocks.getAgentSession).not.toHaveBeenCalled();
  });

  it('发送结果未知时切换会话，重试沿用原幂等键', async () => {
    const other = { ...session, sessionId: 's2', title: '另一个会话' };
    mocks.listAgentSessions.mockResolvedValue({ items: [session, other], total: 2 });
    mocks.getAgentSession.mockImplementation(async (id: string) => ({
      ...(id === 's2' ? other : session), messages: [],
    }));
    mocks.appendAgentMessage.mockReset().mockRejectedValueOnce(new Error('网络中断'))
      .mockResolvedValueOnce({ message: { messageId: 'u1', sessionId: 's1', role: 'USER',
        content: '继续学习', sequenceNo: 1, payload: null, createdAt: session.createdAt }, replayed: true });
    mocks.replyToAgentMessage.mockReset().mockResolvedValue({ message: {
      messageId: 'a1', sessionId: 's1', role: 'ASSISTANT', content: '继续下一项任务',
      sequenceNo: 2, payload: null, createdAt: session.createdAt,
    }, replayed: false });
    renderPage(makeStore('api'));
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: '继续学习' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    expect(await screen.findByText('网络中断')).toBeTruthy();
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /另一个会话/ }));
    await screen.findByRole('heading', { name: '另一个会话' });
    fireEvent.click(screen.getByRole('button', { name: /八周计划跟进/ }));
    expect((await screen.findByRole('textbox') as HTMLTextAreaElement).value).toBe('继续学习');
    fireEvent.click(screen.getByRole('button', { name: '核对并重试发送' }));
    expect(await screen.findByText('继续下一项任务')).toBeTruthy();
    expect(mocks.appendAgentMessage.mock.calls[0][2]).toBe(mocks.appendAgentMessage.mock.calls[1][2]);
  });

  it('切换会话和返回列表后保留各自草稿，已关闭的会话只读', async () => {
    const archived = { ...session, sessionId: 's2', title: '结项复盘', status: 'CLOSED' };
    mocks.listAgentSessions.mockResolvedValue({ items: [session, archived], total: 2 });
    mocks.getAgentSession.mockImplementation(async (id: string) => ({
      ...(id === 's2' ? archived : session), messages: [],
    }));
    renderPage(makeStore('api'));
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: '这条属于八周计划' } });
    fireEvent.click(screen.getByRole('button', { name: /结项复盘/ }));
    expect(await screen.findByText('会话已关闭，仅供查阅。')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '返回会话列表' }));
    fireEvent.click(screen.getByRole('button', { name: /八周计划跟进/ }));
    expect((await screen.findByRole('textbox') as HTMLTextAreaElement).value).toBe('这条属于八周计划');
    expect(mocks.appendAgentMessage).not.toHaveBeenCalled();
  });

  it('正文读取失败后重试当前会话，并显示服务端的消息角色', async () => {
    mocks.listAgentSessions.mockResolvedValue({ items: [session], total: 1 });
    mocks.getAgentSession.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({
      ...session, messages: ['SYSTEM', 'USER', 'ASSISTANT', 'TOOL'].map((role, index) => ({
        messageId: String(index), sessionId: 's1', role, content: '记录 ' + index,
        sequenceNo: index + 1, createdAt: session.startedAt,
      })),
    });
    renderPage(makeStore('api'));
    await screen.findByText('读取正文失败');
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    for (const role of ['系统', '用户', '助手', '工具']) expect(await screen.findByText(role)).toBeTruthy();
    expect(mocks.getAgentSession.mock.calls).toEqual([['s1'], ['s1']]);
  });
});
