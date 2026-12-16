import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TaskDagStatusBadge, TaskDagView } from './TaskDagView';
import type { TaskDagTask } from './taskDagTypes';

const tasks: TaskDagTask[] = [
  {
    id: 'task_1',
    desc: '调研竞品',
    status: 'complete',
    deps: [],
    result: '完成',
    humanDirective: null,
    currentQuestion: null,
    tags: ['调研'],
    executionLog: [],
  },
  {
    id: 'task_2',
    desc: '输出方案',
    status: 'waiting_for_user_response',
    deps: ['task_1'],
    result: null,
    humanDirective: { instruction: '只看国内市场' },
    currentQuestion: { question: '预算范围是多少？', details: {} },
    parent: 'task_1',
    tags: [],
    executionLog: [],
  },
];

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

afterEach(() => cleanup());

// React Flow 节点在 jsdom 中测量前是 visibility: hidden，按名称查询会落空，改用 aria-label 精确匹配
function hiddenButton(name: string): HTMLElement {
  const el = screen.queryAllByRole('button', { hidden: true }).find((b) => b.getAttribute('aria-label') === name);
  if (!el) throw new Error(`未找到节点按钮：${name}`);
  return el;
}

describe('TaskDagStatusBadge', () => {
  it('已知状态显示中文文案，未知状态回退为待处理', () => {
    const { rerender } = render(<TaskDagStatusBadge status="running" />);
    expect(screen.getByText('运行中')).toBeTruthy();
    rerender(<TaskDagStatusBadge status="mystery" />);
    expect(screen.getByText('待处理')).toBeTruthy();
  });
});

describe('TaskDagView', () => {
  it('渲染任务节点、状态徽标、人工指令与提问，并支持切换布局方向', () => {
    render(
      <TaskDagView
        tasks={tasks}
        selectedTaskId={null}
        onSelectTask={vi.fn()}
        hoveredTaskId={null}
        onHoverTask={vi.fn()}
        onFocusTask={vi.fn()}
        dark={false}
      />,
    );
    expect(screen.getByLabelText('任务依赖关系图')).toBeTruthy();
    expect(screen.getByText('调研竞品')).toBeTruthy();
    expect(screen.getByText('输出方案')).toBeTruthy();
    expect(screen.getByText('已完成')).toBeTruthy();
    expect(screen.getByText('等待用户回答')).toBeTruthy();
    expect(screen.getByText('人工指令：只看国内市场…')).toBeTruthy();
    expect(screen.getByText('提问：预算范围是多少？…')).toBeTruthy();
    expect(screen.getByText('#调研')).toBeTruthy();
    expect(hiddenButton('聚焦任务 task_2 及其子任务')).toBeTruthy();

    const tb = screen.getByRole('button', { name: '自上而下' });
    const lr = screen.getByRole('button', { name: '从左到右' });
    expect(tb.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(lr);
    expect(lr.getAttribute('aria-pressed')).toBe('true');
    expect(tb.getAttribute('aria-pressed')).toBe('false');
  });

  it('点击节点回调选中任务', () => {
    const onSelect = vi.fn();
    render(
      <TaskDagView tasks={tasks} selectedTaskId={null} onSelectTask={onSelect} hoveredTaskId={null} onHoverTask={vi.fn()} onFocusTask={vi.fn()} dark />,
    );
    fireEvent.click(screen.getByText('调研竞品'));
    expect(onSelect).toHaveBeenCalledWith('task_1');
  });
});
