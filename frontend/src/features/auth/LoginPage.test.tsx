import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../../data/source', () => ({ DATA_SOURCE: 'mock', IS_API: false }));

import { DemoSessionProvider } from '../../session';
import { LoginPage } from './LoginPage';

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
});

afterEach(() => {
  cleanup();
  sessionStorage.removeItem('goalroute.demo.entered');
});

function Destination() {
  const location = useLocation();
  return (
    <div>
      {location.pathname}
      {location.search}
      {location.hash} {location.state?.handoffIntent}
    </div>
  );
}

function renderPage(from?: object) {
  return render(
    <DemoSessionProvider>
      <MemoryRouter initialEntries={[{ pathname: '/login', state: from ? { from } : undefined }]}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/" element={<div>主工作台占位</div>} />
          <Route path="/goals/:goalId/sessions" element={<Destination />} />
        </Routes>
      </MemoryRouter>
    </DemoSessionProvider>,
  );
}

describe('LoginPage（mock 模式）', () => {
  it('进入后返回原来源路径并保留查询参数与状态', async () => {
    renderPage({
      pathname: '/goals/g1/sessions',
      search: '?session=s1',
      hash: '#latest',
      state: { handoffIntent: '讨论任务' },
    });
    fireEvent.click(screen.getByRole('button', { name: '进入演示' }));
    expect(await screen.findByText('/goals/g1/sessions?session=s1#latest 讨论任务')).toBeTruthy();
  });

  it('不跳转到外部地址', async () => {
    renderPage({ pathname: '//example.com' });
    fireEvent.click(screen.getByRole('button', { name: '进入演示' }));
    expect(await screen.findByText('主工作台占位')).toBeTruthy();
  });

  it('展示演示入口，点击后进入主工作台并记录会话标记', async () => {
    renderPage();

    expect(await screen.findByText(/不需要账号或密码/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '进入演示' }));

    expect(await screen.findByText('主工作台占位')).toBeTruthy();
    expect(sessionStorage.getItem('goalroute.demo.entered')).toBe('1');
  });

  it('已进入演示时可返回工作台或离开演示，离开后回到进入按钮', async () => {
    sessionStorage.setItem('goalroute.demo.entered', '1');
    renderPage();

    expect(await screen.findByRole('button', { name: '进入工作台' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '离开演示' }));

    await waitFor(() => expect(screen.queryByRole('button', { name: '进入演示' })).toBeTruthy());
    expect(sessionStorage.getItem('goalroute.demo.entered')).toBeNull();
  });

  it('渲染极简单画布居中登录卡，移除旧 3 节点广告与全大写英文眉毛标，并保留主题切换', () => {
    renderPage();

    const card = screen.getByRole('region', { name: 'GoalRoute' });
    expect(card.className).toContain('gr-login-card');
    expect(screen.getByText('GoalRoute')).toBeTruthy();
    expect(screen.queryByText('CP-SAT 帕累托求解')).toBeNull();
    expect(screen.queryByText('Ghost Diff 先审后写确认')).toBeNull();
    expect(screen.queryByText(/YOUR GOAL COMPANION/i)).toBeNull();
    expect(screen.queryByText(/LOCAL MOCK WORKSPACE/i)).toBeNull();
    expect(screen.getByRole('button', { name: /切换至.*模式/ })).toBeTruthy();
    expect(document.title).toBe('进入演示 · GoalRoute');
  });
});
