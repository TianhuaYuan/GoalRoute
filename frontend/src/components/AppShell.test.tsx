import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from './AppShell';
import { rememberGoalChat } from '@/goal-chat-location';

vi.mock('@/session', () => ({ useDemoSession: () => ({ userLabel: 'Test User', leave: vi.fn() }) }));
vi.mock('@/theme', () => ({ useThemeMode: () => ({ dark: false, toggle: vi.fn() }) }));
vi.mock('@/hooks/useGoalAttention', () => ({ useGoalAttention: () => 0 }));
vi.mock('@/store', () => ({
  useDemoStore: () => ({
    mode: 'api',
    loading: false,
    state: { goals: [{ goalId: 'goal-1', title: '学习 Python' }], tasks: [], proposals: [] },
  }),
}));
vi.mock('@/api/client', () => ({ listAgentSessions: vi.fn().mockResolvedValue({ items: [] }) }));

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.restoreAllMocks();
});

function renderShell(path: string) {
  return render(<MemoryRouter initialEntries={[path]}><AppShell /></MemoryRouter>);
}

describe('AppShell', () => {
  it.each([
    ['/assistant', '目标助手'],
    ['/assistant/chat', '通用对话'],
    ['/goals/new', '新建目标'],
    ['/goals', '我的目标'],
    ['/styleguide', '界面样式'],
  ])('sets the title and breadcrumb at %s', async (path, title) => {
    renderShell(path);
    expect(document.title).toBe(`${title} · GoalRoute`);
    expect(within(screen.getByRole('banner')).getByText(title).tagName).toBe('STRONG');
    await screen.findByText('对话会保存在这里');
  });

  it('opens an accessible mobile drawer and closes on query-only navigation', async () => {
    const warn = vi.spyOn(console, 'warn');
    const error = vi.spyOn(console, 'error');
    const { container } = renderShell('/assistant/chat');
    fireEvent.click(screen.getByRole('button', { name: '打开导航菜单' }));

    const drawer = await screen.findByRole('dialog', { name: '导航菜单' });
    const links = within(drawer);
    expect(links.getByText('目标快捷入口')).toBeTruthy();
    expect(links.getByRole('link', { name: '模型配置' }).getAttribute('href')).toBe('/settings/model');
    expect(links.getByRole('link', { name: '新建目标' }).getAttribute('href')).toBe('/goals/new');
    await links.findByText('对话会保存在这里');
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();

    fireEvent.click(links.getByRole('link', { name: '新对话' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(container.querySelector('.studio-new-chat')?.getAttribute('aria-current')).toBe('page');
    expect(container.querySelector('.studio-mobile-new-chat')).toBeNull();
    expect(container.querySelector('.studio-canvas')?.getAttribute('data-chat-route')).toBe('true');
  });

  it('links to both the remembered goal chat and the goal overview in api mode', async () => {
    rememberGoalChat('goal-1', 'session-1');
    renderShell('/assistant');

    expect(screen.getByRole('link', { name: '学习 Python' }).getAttribute('href'))
      .toBe('/goals/goal-1/sessions?session=session-1');
    expect(screen.getByRole('link', { name: '查看目标概览：学习 Python' }).getAttribute('href'))
      .toBe('/goals/goal-1');
    await screen.findByText('对话会保存在这里');
  });
});
