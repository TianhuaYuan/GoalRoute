import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StoreContext, type StoreApi } from '../store';
import { GoalNewPage } from './GoalNewPage';

afterEach(cleanup);

function setup(state?: unknown) {
  const createGoal = vi.fn().mockResolvedValue({ ok: true, message: '已创建' });
  render(
    <StoreContext.Provider value={{ mode: 'mock', createGoal } as unknown as StoreApi}>
      <MemoryRouter initialEntries={[{ pathname: '/goals/new', state }]}>
        <Routes>
          <Route path="/goals/new" element={<GoalNewPage />} />
          <Route path="/goals" element={<h1>目标列表</h1>} />
          <Route path="/assistant" element={<h1>目标助手</h1>} />
          <Route path="/assistant/chat" element={<h1>通用对话</h1>} />
        </Routes>
      </MemoryRouter>
    </StoreContext.Provider>,
  );
  return createGoal;
}

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe('GoalNewPage', () => {
  it('草稿已创建且内容不同时，引导返回原会话核对并阻止重复提交', async () => {
    const createGoal = setup({ fromAssistant: true, sourceMessageId: 'a1', returnTo: '/assistant/chat?session=s1',
      goalDraft: { title: '完成课程项目', category: '学习', priority: '中', dueDate: '2026-12-31',
        weeklyAvailableMinutes: 240, completionCriteria: '提交项目' } });
    createGoal.mockResolvedValueOnce({ ok: false, message: 'conflict', code: 'DRAFT_ALREADY_USED' } as never);
    fireEvent.click(screen.getByRole('button', { name: '创建目标' }));
    expect(await screen.findByText('该草稿已创建过目标')).toBeTruthy();
    expect((screen.getByRole('button', { name: '创建目标' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('link', { name: '返回对话查看目标' }));
    expect(screen.getByRole('heading', { name: '通用对话' })).toBeTruthy();
    expect(createGoal).toHaveBeenCalledTimes(1);
  });
  it('对话草稿创建成功后回到原会话并传递来源消息', async () => {
    const createGoal = setup({ fromAssistant: true, sourceMessageId: 'a1', returnTo: '/assistant/chat?session=s1',
      goalDraft: { title: '完成课程项目', category: '学习', priority: '中', dueDate: '2026-12-31',
        weeklyAvailableMinutes: 240, completionCriteria: '提交项目' } });
    fireEvent.click(screen.getByRole('button', { name: '创建目标' }));
    expect(await screen.findByRole('heading', { name: '通用对话' })).toBeTruthy();
    expect(createGoal).toHaveBeenCalledWith(expect.objectContaining({ title: '完成课程项目' }), 'a1');
  });
  it('取消对话中的目标草稿时返回原会话，不创建目标', () => {
    const createGoal = setup({ fromAssistant: true, goalDraft: { title: '学习绘画' },
      returnTo: '/assistant/chat?session=s1' });
    expect(screen.getByRole('link', { name: '取消' }).getAttribute('href')).toBe('/assistant/chat?session=s1');
    fireEvent.click(screen.getByRole('link', { name: '取消' }));
    expect(screen.getByRole('heading', { name: '通用对话' })).toBeTruthy();
    expect(createGoal).not.toHaveBeenCalled();
  });
  it('展示助手整理的字段并保留缺失项供用户检查', () => {
    const createGoal = setup({ fromAssistant: true, sourceText: '学习 Python，每周四小时', goalDraft: { title: '学习 Python', category: null, priority: null,
      dueDate: null, weeklyAvailableMinutes: 240, completionCriteria: null } });
    expect((screen.getByLabelText('标题') as HTMLInputElement).value).toBe('学习 Python');
    expect((screen.getByLabelText('每周可投入（小时）') as HTMLInputElement).value).toBe('4');
    expect((screen.getByLabelText('截止日') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('完成标准') as HTMLTextAreaElement).value).toBe('');
    expect(screen.getByText('学习 Python，每周四小时')).toBeTruthy();
    expect(createGoal).not.toHaveBeenCalled();
  });
  it('草稿即时反映六项输入，确认创建时才写入，按分钟提交', async () => {
    const createGoal = setup();
    const preview = within(screen.getByRole('complementary', { name: '草稿预览' }));
    expect(preview.getByText('未命名目标')).toBeTruthy();
    fill('标题', '  完成课程项目  ');
    fill('分类', '毕业设计');
    fireEvent.click(screen.getByRole('radio', { name: '高' }));
    fill('截止日', '2026-12-31');
    fill('每周可投入（小时）', '1.5');
    fill('完成标准', '提交源代码及演示视频');
    for (const value of ['完成课程项目', '毕业设计 · 高优先级', '2026-12-31', '90 分钟', '提交源代码及演示视频']) {
      expect(preview.getByText(value)).toBeTruthy();
    }
    expect(createGoal).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '创建目标' }));
    expect(await screen.findByRole('heading', { name: '目标列表' })).toBeTruthy();
    expect(createGoal.mock.calls).toEqual([[{
      title: '完成课程项目', category: '毕业设计', priority: '高', dueDate: '2026-12-31',
      weeklyAvailableMinutes: 90, completionCriteria: '提交源代码及演示视频',
    }]]);
  });

  it('助手草稿确认创建后回到目标助手', async () => {
    const createGoal = setup({ fromAssistant: true, sourceText: '完成课程项目', goalDraft: { title: '完成课程项目',
      category: '学习', priority: '中', dueDate: '2026-12-31', weeklyAvailableMinutes: 240, completionCriteria: '提交项目' } });
    expect(createGoal).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '创建目标' }));
    expect(await screen.findByRole('heading', { name: '目标助手' })).toBeTruthy();
    expect(createGoal).toHaveBeenCalledTimes(1);
  });

  it('空标题和不合法的日期不写入，校验指向第一个错误字段', () => {
    const createGoal = setup();
    fill('截止日', '2026-02-31');
    fireEvent.click(screen.getByRole('button', { name: '创建目标' }));
    expect(document.activeElement).toBe(screen.getByLabelText('标题'));
    expect(screen.getByLabelText('截止日').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('日期待修正')).toBeTruthy();
    expect(createGoal).not.toHaveBeenCalled();
  });
});
