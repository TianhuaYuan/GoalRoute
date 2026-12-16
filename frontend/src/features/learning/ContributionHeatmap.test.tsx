import { cleanup, render, screen } from '@testing-library/react';
import dayjs from 'dayjs';
import { afterEach, describe, expect, it } from 'vitest';
import { ContributionHeatmap } from './ContributionHeatmap';

afterEach(() => cleanup());

describe('ContributionHeatmap', () => {
  it('渲染统计标题（有记录天数与总分钟数）与画布容器', () => {
    const today = dayjs().format('YYYY-MM-DD');
    const yesterday = dayjs().subtract(1, 'day').format('YYYY-MM-DD');
    render(
      <ContributionHeatmap
        dark={false}
        entries={[
          { date: today, minutes: 30 },
          { date: today, minutes: 20 },
          { date: yesterday, minutes: 45 },
        ]}
      />,
    );
    expect(screen.getByRole('heading', { name: '学习贡献度' })).toBeTruthy();
    expect(screen.getByText('2 天有记录 · 共 95 分钟')).toBeTruthy();
    expect(screen.getByRole('img', { name: '学习贡献度日历热力图' })).toBeTruthy();
  });

  it('支持自定义标题与单位，无记录时显示 0', () => {
    render(<ContributionHeatmap dark entries={[]} title="复习贡献度" unit="次" />);
    expect(screen.getByRole('heading', { name: '复习贡献度' })).toBeTruthy();
    expect(screen.getByText('0 天有记录 · 共 0 次')).toBeTruthy();
  });
});
