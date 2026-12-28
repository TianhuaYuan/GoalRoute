import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { DemoSessionProvider } from '../../session';
import { GoalRouteFlowCanvas } from '../goals/GoalRouteFlowCanvas';
import { INITIAL_V2_PROPOSAL } from './v2DemoData';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { DemoV2Workspace } from './V2AppShell';

// 单测环境固定为接口数据源；这里验证的是演示构建的交互叙事，所以直接挂载演示数据源。
const renderWorkspace = () =>
  render(
    <MemoryRouter>
      <DemoSessionProvider>
        <DemoV2Workspace />
      </DemoSessionProvider>
    </MemoryRouter>,
  );

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

afterEach(() => {
  cleanup();
});

describe('V2WorkspacePreview (React Flow + ECharts + Motion + cmdk Flagship)', () => {
  it('shows a pending initial plan on a goal without tasks instead of the empty state', () => {
    const goal = {
      id: 'goal-empty',
      title: '空目标',
      category: '学习',
      dueDate: '2027-03-31',
      weeklyCapacityMinutes: 240,
      sourceVersion: 'sv-1',
      completedTasks: 0,
      totalTasks: 0,
    };
    const pending = {
      ...INITIAL_V2_PROPOSAL,
      goalId: goal.id,
      diffs: INITIAL_V2_PROPOSAL.diffs.filter((diff) => diff.operation === 'CREATE'),
    };
    const noop = () => {};
    render(
      <GoalRouteFlowCanvas
        goal={goal}
        tasks={[]}
        proposal={pending}
        dark
        selectedTaskId={null}
        onSelectTask={noop}
        onToggleComplete={noop}
        onRemoveGhostDiff={noop}
        onConfirmProposal={noop}
        onRejectProposal={noop}
      />,
    );
    expect(screen.queryByText('这个目标还没有排期任务')).toBeNull();
    expect(document.querySelectorAll('.react-flow__node[data-id^="ghost-"]')).toHaveLength(1);
    expect(document.querySelector('.react-flow__node[data-id="goal-destination"]')).not.toBeNull();
  });

  it('renders React Flow route graph, applies AI proposal atomically, and supports undo', () => {
    renderWorkspace();

    expect(screen.getByLabelText('交互式路线星图画布')).toBeTruthy();
    expect(screen.getAllByText('应用变更').length).toBeGreaterThan(0);

    fireEvent.click(screen.getAllByText('应用变更')[0]);
    expect(screen.getByText('已应用排期调整，已完成任务保持不变')).toBeTruthy();

    fireEvent.click(screen.getByText('撤销'));
    expect(screen.getAllByText('应用变更').length).toBeGreaterThan(0);
  });

  it('switches cleanly between 路线星图, 排期时间轴 (with quick-add), and 效能复盘', () => {
    renderWorkspace();

    fireEvent.click(screen.getByText('排期时间轴'));
    expect(screen.getByLabelText('目标路线时间轴')).toBeTruthy();

    fireEvent.click(screen.getByText('添加任务'));
    const input = screen.getByPlaceholderText('输入新任务标题，按回车添加到时间轴…');
    fireEvent.change(input, { target: { value: '补充接口超时重试用例' } });
    fireEvent.click(screen.getByText('添加'));
    expect(screen.getAllByText('补充接口超时重试用例').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByText('效能复盘'));
    expect(screen.getByText('每周计划与实际投入趋势')).toBeTruthy();
    expect(screen.getByText('任务状态分布')).toBeTruthy();
  });

  it('opens cmdk command palette with Cmd+K and floating task drawer with 1-click logging', () => {
    renderWorkspace();

    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(screen.getByPlaceholderText('搜索目标、切换视图或执行快捷命令…')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });

    fireEvent.click(screen.getAllByText('梳理 Alembic 迁移可逆性脚本并验证降级路径')[0]);
    fireEvent.click(screen.getByText('记录 30 分钟'));
    expect(screen.getByText(/推进 30 分钟/)).toBeTruthy();
  });

  it('keeps the applied banner and weekly load scoped to their own goal', () => {
    renderWorkspace();

    fireEvent.click(screen.getAllByText('应用变更')[0]);
    expect(screen.getByText('已应用排期调整，已完成任务保持不变')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /完成毕业设计论文定稿与答辩演练/ }));
    expect(screen.queryByText('已应用排期调整，已完成任务保持不变')).toBeNull();
    expect(screen.getByText('负荷 60/240 分钟')).toBeTruthy();
    expect(screen.queryByText('负荷 270/240 分钟')).toBeNull();
  });

  it('shows an actionable empty state for a goal that has no tasks yet', () => {
    renderWorkspace();

    fireEvent.click(screen.getByRole('button', { name: '新建目标' }));
    const input = screen.getByPlaceholderText('输入新目标名称后回车…');
    fireEvent.change(input, { target: { value: '备考雅思 7 分' } });
    fireEvent.submit(input.closest('form') as HTMLFormElement);

    expect(screen.getByText('这个目标还没有排期任务')).toBeTruthy();
    expect(screen.queryByLabelText('交互式路线星图画布')).toBeNull();
    expect(screen.queryByText('当前路线已锁定同步 · 全部不变量守护中')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '添加第一个任务' }));
    expect(screen.getByPlaceholderText('输入新任务标题，按回车添加到时间轴…')).toBeTruthy();
  });

  it('stacks tasks beyond the fourth and the ghost branch on separate rows', () => {
    renderWorkspace();

    fireEvent.click(screen.getByText('排期时间轴'));
    fireEvent.click(screen.getByText('添加任务'));
    fireEvent.change(screen.getByPlaceholderText('输入新任务标题，按回车添加到时间轴…'), {
      target: { value: '补充接口超时重试用例' },
    });
    fireEvent.click(screen.getByText('添加'));
    fireEvent.click(screen.getByText('路线星图'));

    const canvas = screen.getByLabelText('交互式路线星图画布');
    const ghost = canvas.querySelector<HTMLElement>('.react-flow__node[data-id="ghost-diff-2"]');
    const extraTask = canvas.querySelector<HTMLElement>('.react-flow__node[data-id^="task-manual-"]');
    expect(ghost).not.toBeNull();
    expect(extraTask).not.toBeNull();
    expect(ghost?.style.transform).not.toBe(extraTask?.style.transform);
  });
});
