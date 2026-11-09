import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { EmptyState } from './EmptyState';

afterEach(() => cleanup());

describe('EmptyState', () => {
  it('默认空态按 status 语义播报，并有标题、说明与动作', () => {
    render(
      <EmptyState
        title="还没有已确认的任务"
        description="先确认一版方案。"
        actions={<button type="button">去方案预览</button>}
      />,
    );
    const region = screen.getByRole('status');
    expect(region.getAttribute('data-variant')).toBe('no-data');
    expect(screen.getByRole('heading', { level: 2, name: '还没有已确认的任务' })).toBeTruthy();
    expect(screen.getByText('先确认一版方案。')).toBeTruthy();
    expect(screen.getByRole('button', { name: '去方案预览' })).toBeTruthy();
  });

  it('错误态用 alert 语义，且不做入场淡入', () => {
    render(<EmptyState variant="error" title="统计读取失败" />);
    const region = screen.getByRole('alert');
    expect(region.getAttribute('data-variant')).toBe('error');
    expect(region.className).not.toContain('gr-rise-in');
  });

  it('无结果态与空态共用同一骨架', () => {
    render(<EmptyState variant="no-result" title="没有符合筛选的目标" />);
    expect(screen.getByRole('status').getAttribute('data-variant')).toBe('no-result');
  });

  it('补上结果句后露出现状、动作、结果三段', () => {
    render(
      <EmptyState
        title="还没有已确认的任务"
        description="去方案预览确认初始计划。"
        result="确认后，任务会出现在这张表里。"
        actions={<button type="button">去方案预览</button>}
      />,
    );
    const region = screen.getByRole('status');
    expect(region.getAttribute('data-narrative')).toBe('three-beat');
    expect(region.querySelector('[data-beat="situation"]')?.textContent).toBe('还没有已确认的任务');
    expect(region.querySelector('[data-beat="action"]')?.textContent).toBe('去方案预览确认初始计划。');
    expect(region.querySelector('[data-beat="result"]')?.textContent).toBe('确认后，任务会出现在这张表里。');
    expect(screen.getByRole('button', { name: '去方案预览' })).toBeTruthy();
  });
});
