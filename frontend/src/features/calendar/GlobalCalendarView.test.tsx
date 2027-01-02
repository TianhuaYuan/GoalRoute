import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GlobalCalendarResponseDto } from '../../api/types20';
import { emitDataMutated } from '../../shared/events/dataBus';
import { addDays, todayISO } from '../../utils/due';
import type { V2GoalSummary, V2TaskItem } from '../workspace/demoData';
import { GlobalCalendarView } from './GlobalCalendarView';

const mockGetGlobalCalendar = vi.fn<
  (from: string, to: string) => Promise<GlobalCalendarResponseDto>
>();

vi.mock('../../api/client', () => ({
  getGlobalCalendar: (from: string, to: string) => mockGetGlobalCalendar(from, to),
}));

const TODAY = todayISO();

const SAMPLE_GOALS: V2GoalSummary[] = [
  {
    id: 'goal-1',
    title: '八周 Python 异步实战',
    category: '学习',
    dueDate: addDays(TODAY, 45),
    weeklyCapacityMinutes: 300,
    sourceVersion: 'sv-3',
    completedTasks: 2,
    totalTasks: 5,
  },
  {
    id: 'goal-2',
    title: '毕业论文答辩演练',
    category: '个人项目',
    dueDate: addDays(TODAY, 30),
    weeklyCapacityMinutes: 240,
    sourceVersion: 'sv-2',
    completedTasks: 1,
    totalTasks: 4,
  },
];

const SAMPLE_TASKS: V2TaskItem[] = [
  {
    id: 'task-1',
    goalId: 'goal-1',
    stageTitle: '阶段一',
    title: '完成异步会话并发测试',
    status: 'IN_PROGRESS',
    dueDate: TODAY,
    dueBadge: 'today',
    plannedMinutes: 90,
    actualMinutes: 30,
    completionCriteria: 'pytest 全绿',
  },
  {
    id: 'task-2',
    goalId: 'goal-2',
    stageTitle: '阶段一',
    title: '校对实验对比图表',
    status: 'TODO',
    dueDate: addDays(TODAY, 1),
    dueBadge: 'soon',
    plannedMinutes: 60,
    actualMinutes: 0,
    completionCriteria: '数据无误差',
  },
];

function makeRemotePayload(): GlobalCalendarResponseDto {
  return {
    from: addDays(TODAY, -15),
    to: addDays(TODAY, 15),
    timezone: 'Asia/Shanghai',
    goals: [
      { goalId: 'goal-1', title: '八周 Python 异步实战', category: '学习', colorToken: 'accent' },
      { goalId: 'goal-2', title: '毕业论文答辩演练', category: '个人项目', colorToken: 'violet' },
    ],
    items: [
      {
        taskId: 'task-remote-3',
        goalId: 'goal-1',
        goalTitle: '八周 Python 异步实战',
        goalCategory: '学习',
        stageId: 'stage-2',
        title: '补齐并发冲突回归用例',
        status: 'BLOCKED',
        priority: '高',
        dueDate: addDays(TODAY, 2),
        plannedMinutes: 120,
        actualMinutes: 0,
        dueBadge: 'soon',
      },
    ],
    weeklyPortfolioLoad: [
      {
        weekStart: TODAY,
        totalPlannedMinutes: 460,
        totalCapacityMinutes: 540,
        ratio: 0.85,
        byGoal: { 'goal-1': 300, 'goal-2': 160 },
      },
      {
        weekStart: addDays(TODAY, 7),
        totalPlannedMinutes: 600,
        totalCapacityMinutes: 540,
        ratio: 1.11,
        byGoal: { 'goal-1': 360, 'goal-2': 240 },
      },
    ],
  };
}

describe('GlobalCalendarView', () => {
  beforeEach(() => {
    mockGetGlobalCalendar.mockReset();
    mockGetGlobalCalendar.mockResolvedValue(makeRemotePayload());
  });

  afterEach(() => {
    cleanup();
  });

  it('loads global schedule data, renders compact weekly load micro-bar with popover details, and opens drawer on event click', async () => {
    const onSelectTask = vi.fn();

    render(
      <GlobalCalendarView
        goals={SAMPLE_GOALS}
        tasks={SAMPLE_TASKS}
        selectedTaskId={null}
        dark
        onSelectTask={onSelectTask}
      />,
    );

    expect(screen.getByLabelText('全局日程')).toBeTruthy();

    await waitFor(() => {
      expect(mockGetGlobalCalendar).toHaveBeenCalled();
    });

    // Both prop tasks and remote calendar tasks are visible
    expect(await screen.findByTestId('calendar-event-task-1')).toBeTruthy();
    expect(await screen.findByTestId('calendar-event-task-remote-3')).toBeTruthy();

    // Compact inline weekly load button opens detailed weekly breakdown popover
    const loadBtn = screen.getByRole('button', { name: '本周负荷' });
    expect(loadBtn.textContent).toContain('85%');
    fireEvent.click(loadBtn);
    expect(screen.getByRole('region', { name: '各周负荷详情' })).toBeTruthy();
    expect(screen.getByText(/85%/)).toBeTruthy();
    expect(screen.getByText(/111%/)).toBeTruthy();

    // Clicking an event triggers onSelectTask(taskId)
    fireEvent.click(screen.getByTestId('calendar-event-task-1'));
    expect(onSelectTask).toHaveBeenCalledWith('task-1');
  });

  it('filters events by neutral semantic-dot goal pills and switches 月 / 周 / 清单 views cleanly', async () => {
    const onSelectTask = vi.fn();

    render(
      <GlobalCalendarView
        goals={SAMPLE_GOALS}
        tasks={SAMPLE_TASKS}
        selectedTaskId="task-1"
        dark={false}
        onSelectTask={onSelectTask}
      />,
    );

    expect(await screen.findByTestId('calendar-event-task-1')).toBeTruthy();
    expect(await screen.findByTestId('calendar-event-task-2')).toBeTruthy();

    // Filter to goal-2 only
    fireEvent.click(screen.getByRole('button', { name: /毕业论文答辩演练/ }));
    expect(screen.queryByTestId('calendar-event-task-1')).toBeNull();
    expect(screen.getByTestId('calendar-event-task-2')).toBeTruthy();

    // Reset to all goals
    fireEvent.click(screen.getByRole('button', { name: /全部目标/ }));
    expect(await screen.findByTestId('calendar-event-task-1')).toBeTruthy();

    // Switch between 月 / 周 / 清单
    const weekTab = screen.getByRole('tab', { name: '周' });
    fireEvent.click(weekTab);
    expect(weekTab.getAttribute('aria-selected')).toBe('true');

    const listTab = screen.getByRole('tab', { name: '清单' });
    fireEvent.click(listTab);
    expect(listTab.getAttribute('aria-selected')).toBe('true');
  });

  it('refreshes global calendar immediately on dataBus goalroute:data-mutated and prefers authoritative currentWeekSummary', async () => {
    const authoritativePayload = {
      ...makeRemotePayload(),
      currentWeekSummary: {
        weekStart: TODAY,
        plannedMinutes: 405,
        capacityMinutes: 540,
        ratio: 0.75,
        byGoal: { 'goal-1': 245, 'goal-2': 160 },
      },
    } as GlobalCalendarResponseDto;

    mockGetGlobalCalendar.mockResolvedValue(makeRemotePayload());

    render(
      <GlobalCalendarView
        goals={SAMPLE_GOALS}
        tasks={SAMPLE_TASKS}
        selectedTaskId={null}
        dark
        onSelectTask={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(mockGetGlobalCalendar).toHaveBeenCalled();
      expect(screen.getByRole('button', { name: '本周负荷' }).textContent).toContain('85%');
    });

    const callsBeforeMutation = mockGetGlobalCalendar.mock.calls.length;
    mockGetGlobalCalendar.mockResolvedValue(authoritativePayload);
    emitDataMutated('test-mutation', 'goal-1');

    await waitFor(() => {
      expect(mockGetGlobalCalendar.mock.calls.length).toBeGreaterThan(callsBeforeMutation);
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '本周负荷' }).textContent).toContain('75%');
    });
  });
});
