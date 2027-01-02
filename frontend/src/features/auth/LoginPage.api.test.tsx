import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../data/source', () => ({ DATA_SOURCE: 'api', IS_API: true }));

import { DemoSessionProvider } from '../../session';
import { LoginPage } from './LoginPage';

afterEach(cleanup);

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
});
