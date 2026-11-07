import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PriorityTag, StatusDot, StatusTag, TaskStatusTag } from './StatusTag';

afterEach(() => cleanup());

describe('StatusTag', () => {
  it('六态都有文字，状态不靠颜色单独表达', () => {
    render(
      <div>
        <StatusTag tone="todo" />
        <StatusTag tone="progress" />
        <StatusTag tone="blocked" />
        <StatusTag tone="done" />
        <StatusTag tone="overdue" />
        <StatusTag tone="due-soon" />
      </div>,
    );
    for (const label of ['待办', '进行中', '受阻', '已完成', '已逾期', '即将到期']) {
      expect(screen.getByText(label)).toBeTruthy();
    }
  });

  it('逾期与临期使用不同的类名，便于在演示数据里区分', () => {
    render(
      <div>
        <StatusTag tone="overdue" />
        <StatusTag tone="due-soon" />
      </div>,
    );
    expect(screen.getByText('已逾期').closest('.gr-status-tag')?.className).toContain(
      'gr-status-tag--overdue',
    );
    expect(screen.getByText('即将到期').closest('.gr-status-tag')?.className).toContain(
      'gr-status-tag--due-soon',
    );
  });

  it('任务状态映射为四态标签', () => {
    render(<TaskStatusTag status="BLOCKED" />);
    expect(screen.getByText('受阻')).toBeTruthy();
  });

  it('优先级使用中性灰阶，不与状态色混用', () => {
    render(
      <div>
        <PriorityTag priority="高" />
        <PriorityTag priority="中" />
        <PriorityTag priority="低" />
      </div>,
    );
    expect(screen.getByText('高').closest('.gr-priority')?.className).toContain('gr-priority--high');
    expect(screen.getByText('中').closest('.gr-priority')?.className).toContain('gr-priority--mid');
    expect(screen.getByText('低').closest('.gr-priority')?.className).toContain('gr-priority--low');
  });

  it('状态圆点在没有文字时可按图片语义朗读', () => {
    render(<StatusDot tone="overdue" label="已逾期" />);
    expect(screen.getByRole('img', { name: '已逾期' })).toBeTruthy();
  });
});
