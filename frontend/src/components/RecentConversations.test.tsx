import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RecentConversations, CONVERSATIONS_CHANGED } from './RecentConversations';

const mocks = vi.hoisted(() => ({ list: vi.fn() }));
vi.mock('../api/client', () => ({ listAgentSessions: mocks.list }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('最近对话', () => {
  it('展示并标记当前对话，活动变化后重新读取', async () => {
    mocks.list.mockResolvedValue({ items: [
      { sessionId: 's1', goalId: null, title: '计划讨论' },
      { sessionId: 's2', goalId: 'g1', title: '目标跟进' },
    ] });
    render(<MemoryRouter initialEntries={['/assistant/chat?session=s1']}><RecentConversations /></MemoryRouter>);
    const first = await screen.findByRole('link', { name: '计划讨论' });
    expect(first.getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: '目标跟进' }).getAttribute('href')).toBe('/goals/g1/sessions?session=s2');
    expect(screen.getByRole('link', { name: '全部' }).getAttribute('href')).toBe('/assistant/chat?history=1');
    window.dispatchEvent(new Event(CONVERSATIONS_CHANGED));
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2));
  });
});
