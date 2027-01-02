import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../../data/source', () => ({ DATA_SOURCE: 'api', IS_API: true }));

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
  delete document.documentElement.dataset.theme;
  document.documentElement.classList.remove('dark', 'light');
  document.documentElement.style.colorScheme = '';
});

function renderPage() {
  return render(
    <DemoSessionProvider>
      <MemoryRouter initialEntries={['/login']}>
        <LoginPage />
      </MemoryRouter>
    </DemoSessionProvider>,
  );
}

describe('LoginPage（api 模式）', () => {
  it('空提交时邮箱标 aria-invalid、错误文案可被 describedby 取到，并把焦点送过去', () => {
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: '登录' }));

    const email = screen.getByLabelText('邮箱');
    expect(email.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(email.getAttribute('aria-describedby')!)?.textContent).toBe('填写邮箱');
    expect(document.activeElement).toBe(email);
  });

  it('只填了邮箱时密码标 aria-invalid 并聚焦，开始改密码后标注撤销', () => {
    renderPage();

    fireEvent.change(screen.getByLabelText('邮箱'), { target: { value: 'demo@goalroute.dev' } });
    fireEvent.click(screen.getByRole('button', { name: '登录' }));

    const password = screen.getByLabelText('密码');
    expect(password.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(password.getAttribute('aria-describedby')!)?.textContent).toBe('填写密码');
    expect(document.activeElement).toBe(password);

    fireEvent.change(password, { target: { value: 'x' } });
    expect(password.getAttribute('aria-invalid')).toBeNull();
    expect(screen.queryByText('填写密码')).toBeNull();
  });

  it('支持密码可见性切换并保持标题与主题切换入口可用', () => {
    renderPage();

    expect(document.title).toBe('登录 · GoalRoute');
    const password = screen.getByLabelText('密码') as HTMLInputElement;
    expect(password.type).toBe('password');

    const toggle = screen.getByRole('button', { name: '显示密码' });
    fireEvent.click(toggle);
    expect(password.type).toBe('text');
    expect(screen.getByRole('button', { name: '隐藏密码' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /切换至.*模式/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /逛产品全览/ }).getAttribute('href')).toBe('/showcase');
  });
});
