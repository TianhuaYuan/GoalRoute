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
  delete document.documentElement.dataset.theme;
  document.documentElement.classList.remove('dark', 'light');
  document.documentElement.style.colorScheme = '';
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
          <Route path="/showcase" element={<div>产品全览占位</div>} />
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

  it('左栏 3 视角磨砂预览可切换并实时联动 LivingEnergyOrb 状态', async () => {
    renderPage();

    expect(screen.getByText(/把模糊目标与焦虑/)).toBeTruthy();
    const initialOrb = screen.getByRole('img', { name: /智能排期平衡光核/ });
    expect(initialOrb.getAttribute('data-orb-state')).toBe('focused');
    expect(screen.getByText(/5\.5 \/ 6\.0 小时/)).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: '双人播客伴学' }));
    await waitFor(() => {
      expect(
        screen.getByRole('img', { name: /双人播客伴学光核/ }).getAttribute('data-orb-state'),
      ).toBe('thinking');
    });
    expect(screen.getByText(/第 04 期/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '一键记笔记' }));
    expect(screen.getByRole('button', { name: '已记入笔记' })).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: '微信远程拍板' }));
    await waitFor(() => {
      expect(
        screen.getByRole('img', { name: /微信远程拍板光核/ }).getAttribute('data-orb-state'),
      ).toBe('idle');
    });
    expect(screen.getByText(/微信语音转写/)).toBeTruthy();
    expect(screen.getByText(/已实时同步全端日历/)).toBeTruthy();
  });

  it('无 ThemeModeProvider 时点击主题按钮仍可同步 documentElement 深浅主题且无黑话', () => {
    renderPage();

    const toggle = screen.getByRole('button', { name: '切换至浅色模式' });
    expect(toggle.getAttribute('aria-label')).not.toMatch(/Alabaster|Obsidian/i);

    fireEvent.click(toggle);
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.classList.contains('light')).toBe(true);
    expect(document.documentElement.classList.contains('dark')).toBe(false);

    const toggleBack = screen.getByRole('button', { name: '切换至深色模式' });
    fireEvent.click(toggleBack);
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.classList.contains('light')).toBe(false);
  });

  it('右栏顶配逛产品全览链接可跳转至 /showcase', async () => {
    renderPage();

    const showcaseLink = screen.getByRole('link', { name: /逛产品全览/ });
    expect(showcaseLink.getAttribute('href')).toBe('/showcase');

    fireEvent.click(showcaseLink);
    expect(await screen.findByText('产品全览占位')).toBeTruthy();
  });
});
