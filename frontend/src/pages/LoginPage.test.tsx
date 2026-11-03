import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App as AntApp } from 'antd';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../data/source', () => ({ DATA_SOURCE: 'mock' }));

import { DemoSessionProvider } from '../session';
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

function renderPage() {
  return render(
    <AntApp>
      <DemoSessionProvider>
        <MemoryRouter initialEntries={['/login']}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/goals" element={<div>目标列表占位</div>} />
          </Routes>
        </MemoryRouter>
      </DemoSessionProvider>
    </AntApp>,
  );
}

describe('LoginPage（mock 模式）', () => {
  it('展示演示入口，点击进入演示后跳转目标列表并记录会话标记', async () => {
    renderPage();

    expect(await screen.findByText(/这是原型的演示入口/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '进入演示' }));

    expect(await screen.findByText('目标列表占位')).toBeTruthy();
    expect(sessionStorage.getItem('goalroute.demo.entered')).toBe('1');
  });

  it('已进入演示时显示前往目标与离开演示，离开后回到进入按钮', async () => {
    sessionStorage.setItem('goalroute.demo.entered', '1');
    renderPage();

    expect(await screen.findByRole('button', { name: '前往目标' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '离开演示' }));

    await waitFor(() =>
      expect(screen.queryByRole('button', { name: '进入演示' })).toBeTruthy(),
    );
    expect(sessionStorage.getItem('goalroute.demo.entered')).toBeNull();
  });
});
