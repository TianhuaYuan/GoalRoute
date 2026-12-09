import { cleanup, render, screen } from '@testing-library/react';
import { lazy, Suspense } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { PageLoadBoundary } from './PageLoadBoundary';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('页面资源加载失败时提供恢复入口', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const BrokenPage = lazy(() => Promise.reject(new Error('network error')));
  render(<MemoryRouter><PageLoadBoundary returnTo="/assistant/chat"><Suspense fallback="加载中"><BrokenPage /></Suspense></PageLoadBoundary></MemoryRouter>);
  expect((await screen.findByRole('alert')).textContent).toContain('页面暂时无法打开');
  expect(screen.getByRole('button', { name: '重新加载' })).toBeTruthy();
  expect(screen.getByRole('link', { name: '返回助手' }).getAttribute('href')).toBe('/assistant/chat');
});
