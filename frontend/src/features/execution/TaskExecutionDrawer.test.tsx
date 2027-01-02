import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FrictionBreakRequest, FrictionBreakResponseDto } from '../../api/types20';
import { todayISO } from '../../utils/due';
import type { V2ExecutionLogItem, V2GoalSummary, V2TaskItem } from '../workspace/demoData';
import { TaskExecutionDrawer } from './TaskExecutionDrawer';

const mockBreakTaskFriction = vi.fn<
  (taskId: string, payload: FrictionBreakRequest) => Promise<FrictionBreakResponseDto>
>();
const mockToastSuccess = vi.fn();
const mockToastInfo = vi.fn();

vi.mock('../../api/client', () => ({
  breakTaskFriction: (taskId: string, payload: FrictionBreakRequest) =>
    mockBreakTaskFriction(taskId, payload),
}));

vi.mock('sonner', () => ({
  toast: {
    success: (msg: string) => mockToastSuccess(msg),
    info: (msg: string) => mockToastInfo(msg),
  },
}));

const SAMPLE_GOAL: V2GoalSummary = {
  id: 'goal-1',
  title: '八周 Python 异步实战',
  category: '学习',
  dueDate: todayISO(),
  weeklyCapacityMinutes: 300,
  sourceVersion: 'sv-5',
  completedTasks: 2,
  totalTasks: 6,
};

const SAMPLE_TASK: V2TaskItem = {
  id: 'task-2',
  goalId: 'goal-1',
  stageTitle: '阶段二 · 数据持久化',
  title: '梳理 Alembic 迁移可逆性脚本并验证降级路径',
  status: 'BLOCKED',
  dueDate: todayISO(),
  dueBadge: 'overdue',
  plannedMinutes: 90,
  actualMinutes: 30,
  completionCriteria: 'upgrade head -> downgrade base -> upgrade head 无报错',
};

const SAMPLE_LOGS: V2ExecutionLogItem[] = [
  {
    id: 'log-1',
    taskId: 'task-2',
    actualMinutes: 30,
    outcome: '受阻原因',
    note: '外键删表顺序冲突',
    recordedAt: '昨天 21:00',
    editableWithin24h: true,
  },
];

const MICRO_STEP_RESPONSE: FrictionBreakResponseDto = {
  taskId: 'task-2',
  goalId: 'goal-1',
  diagnosis: '任务体量偏大且存在外键依赖阻塞，建议先用 5 分钟建立最小回滚脚本验证闭环。',
  microSteps: [
    {
      title: '新建最小迁移校验脚本并打印当前 head 版本',
      plannedMinutes: 5,
      completionCriteria: '终端输出当前 Alembic revision ID',
    },
    {
      title: '按外键反向依赖列出 downgrade 删表顺序',
      plannedMinutes: 20,
      completionCriteria: '临时库单步 downgrade -1 成功',
    },
    {
      title: '在测试库完整跑通 upgrade -> downgrade -> upgrade',
      plannedMinutes: 30,
      completionCriteria: 'pytest 迁移可逆性单测全绿',
    },
  ],
  proposalId: null,
};

describe('TaskExecutionDrawer', () => {
  beforeEach(() => {
    mockBreakTaskFriction.mockReset();
    mockToastSuccess.mockReset();
    mockToastInfo.mockReset();
    window.scrollTo = vi.fn();
  });

  afterEach(() => {
    cleanup();
  });

  it('preserves status switching, 30-minute logging, assistant handoff, and ADR-0018 hygiene', () => {
    const onStatusChange = vi.fn();
    const onAddLog = vi.fn();
    const onAskAssistant = vi.fn();

    const { container } = render(
      <TaskExecutionDrawer
        task={SAMPLE_TASK}
        goal={SAMPLE_GOAL}
        logs={SAMPLE_LOGS}
        onClose={vi.fn()}
        onStatusChange={onStatusChange}
        onAddLog={onAddLog}
        onAskAssistant={onAskAssistant}
      />,
    );

    expect(container.querySelector('select')).toBeNull();
    expect(container.querySelector('[title]')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '进行中' }));
    expect(onStatusChange).toHaveBeenCalledWith('task-2', 'IN_PROGRESS');

    fireEvent.click(screen.getByRole('button', { name: '记录 30 分钟' }));
    expect(onAddLog).toHaveBeenCalledWith('task-2', 30, '完成内容', '推进 30 分钟');

    fireEvent.click(screen.getByRole('button', { name: /带此任务进入规划助手/ }));
    expect(onAskAssistant).toHaveBeenCalledWith(SAMPLE_TASK);
  });

  it('exposes a direct topbar 「立刻专注 5 分钟」 action that starts the focus timer immediately', () => {
    const onStartFocusTimer = vi.fn();

    render(
      <TaskExecutionDrawer
        task={SAMPLE_TASK}
        goal={SAMPLE_GOAL}
        logs={SAMPLE_LOGS}
        onClose={vi.fn()}
        onStatusChange={vi.fn()}
        onAddLog={vi.fn()}
        onStartFocusTimer={onStartFocusTimer}
      />,
    );

    const directBtn = screen.getByRole('button', { name: '立刻专注 5 分钟' });
    fireEvent.click(directBtn);
    expect(onStartFocusTimer).toHaveBeenCalledWith({
      taskId: 'task-2',
      taskTitle: SAMPLE_TASK.title,
      stepTitle: SAMPLE_TASK.title,
      durationSeconds: 300,
    });
  });

  it('runs the 5-minute friction breaker preview, starts focus timers, and creates a pending proposal', async () => {
    mockBreakTaskFriction
      .mockResolvedValueOnce(MICRO_STEP_RESPONSE)
      .mockResolvedValueOnce({
        ...MICRO_STEP_RESPONSE,
        proposalId: 'prop-friction-99',
      });

    const onFrictionProposalCreated = vi.fn();
    const onStartFocusTimer = vi.fn();

    render(
      <TaskExecutionDrawer
        task={SAMPLE_TASK}
        goal={SAMPLE_GOAL}
        logs={SAMPLE_LOGS}
        onClose={vi.fn()}
        onStatusChange={vi.fn()}
        onAddLog={vi.fn()}
        onFrictionProposalCreated={onFrictionProposalCreated}
        onStartFocusTimer={onStartFocusTimer}
      />,
    );

    const reasonInput = screen.getByLabelText('受阻原因说明');
    fireEvent.change(reasonInput, { target: { value: '外键约束顺序不清楚' } });

    fireEvent.click(screen.getByRole('button', { name: /启动 5 分钟微步粉碎机/ }));

    await waitFor(() => {
      expect(mockBreakTaskFriction).toHaveBeenCalledWith('task-2', {
        reason: '外键约束顺序不清楚',
        createProposal: false,
      });
    });

    expect(await screen.findByText(/任务体量偏大且存在外键依赖阻塞/)).toBeTruthy();
    expect(screen.getByText('新建最小迁移校验脚本并打印当前 head 版本')).toBeTruthy();
    expect(screen.getByText('5m 起步')).toBeTruthy();

    // Start 5-minute focus timer on starter micro-step
    fireEvent.click(screen.getByRole('button', { name: '立刻开始 5 分钟' }));
    expect(onStartFocusTimer).toHaveBeenCalledWith({
      taskId: 'task-2',
      taskTitle: SAMPLE_TASK.title,
      stepTitle: '新建最小迁移校验脚本并打印当前 head 版本',
      durationSeconds: 300,
    });

    // Start focus timer on a subsequent micro-step
    fireEvent.click(screen.getByRole('button', { name: '立刻开始 20 分钟' }));
    expect(onStartFocusTimer).toHaveBeenCalledWith({
      taskId: 'task-2',
      taskTitle: SAMPLE_TASK.title,
      stepTitle: '按外键反向依赖列出 downgrade 删表顺序',
      durationSeconds: 1200,
    });

    // One-click generate pending proposal
    fireEvent.click(screen.getByRole('button', { name: /一键生成待审提案/ }));

    await waitFor(() => {
      expect(mockBreakTaskFriction).toHaveBeenCalledWith('task-2', {
        reason: '外键约束顺序不清楚',
        createProposal: true,
      });
    });

    expect(await screen.findByText('prop-friction-99')).toBeTruthy();
    expect(mockToastSuccess).toHaveBeenCalled();
    expect(onFrictionProposalCreated).toHaveBeenCalledWith('prop-friction-99', SAMPLE_TASK);
  });

  it('shows a graceful hint when starting a micro-step without onStartFocusTimer', async () => {
    mockBreakTaskFriction.mockResolvedValueOnce(MICRO_STEP_RESPONSE);

    render(
      <TaskExecutionDrawer
        task={SAMPLE_TASK}
        goal={SAMPLE_GOAL}
        logs={SAMPLE_LOGS}
        onClose={vi.fn()}
        onStatusChange={vi.fn()}
        onAddLog={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /启动 5 分钟微步粉碎机/ }));
    expect(await screen.findByRole('button', { name: '立刻开始 5 分钟' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '立刻开始 5 分钟' }));
    expect(screen.getByRole('status').textContent).toContain('新建最小迁移校验脚本并打印当前 head 版本');
    expect(mockToastInfo).toHaveBeenCalledTimes(1);
  });
});
