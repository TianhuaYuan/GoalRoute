import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { MetricAnchor } from './MetricAnchor';

afterEach(() => cleanup());

describe('MetricAnchor', () => {
  it('结论、指标名、数字与事实按同一结构渲染', () => {
    render(
      <MetricAnchor
        label="逾期任务"
        labelId="anchor-label"
        value={3}
        valueTestId="anchor-value"
        conclusion="先处理逾期。"
        facts={[{ label: '完成率', value: '42%' }]}
        meter={{ percent: 42, label: '整体完成率 42%', role: 'img' }}
      />,
    );
    expect(screen.getByText('先处理逾期。')).toBeTruthy();
    expect(screen.getByText('逾期任务')).toBeTruthy();
    expect(screen.getByTestId('anchor-value').textContent).toBe('3');
    expect(screen.getByText('完成率')).toBeTruthy();
    expect(screen.getByText('42%')).toBeTruthy();
    expect(screen.getByRole('img', { name: '整体完成率 42%' })).toBeTruthy();
  });

  it('危险档使用砖红色条与数字，仍不加阴影', () => {
    render(<MetricAnchor label="逾期任务" value={2} tone="danger" />);
    const anchor = screen.getByText('逾期任务').closest('section');
    expect(anchor?.className).toContain('gr-anchor--danger');
  });

  it('读取中只显示骨架，不显示旧数字', () => {
    render(<MetricAnchor label="完成率" value="42%" loading valueTestId="anchor-value" />);
    expect(screen.queryByTestId('anchor-value')).toBeNull();
    expect(screen.getByRole('region', { name: '完成率' })).toBeTruthy();
  });

  it('进度条按 progressbar 语义暴露当前值', () => {
    render(
      <MetricAnchor
        label="完成率"
        value="40%"
        meter={{ percent: 40, label: '完成率', role: 'progressbar' }}
      />,
    );
    const bar = screen.getByRole('progressbar', { name: '完成率' });
    expect(bar.getAttribute('aria-valuenow')).toBe('40');
    expect(bar.getAttribute('aria-valuemax')).toBe('100');
  });
});
