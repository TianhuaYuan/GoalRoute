import { describe, expect, it } from 'vitest';
import type { GoalDetailDto, GoalDto, ProposalDto } from '../../api/adapter';
import {
  emptyProposalFor,
  toV2DailyMinutes,
  toV2GoalSummaries,
  toV2Logs,
  toV2Proposal,
  toV2Tasks,
  toV2WeekSeries,
} from './v2Mappers';
import type { V2ExecutionLogItem } from '../workspace/v2DemoData';

const TODAY = '2026-12-13';

const goal: GoalDto = {
  goalId: 'g1',
  title: '八周 Python 基础',
  description: null,
  category: null,
  priority: 'HIGH',
  dueDate: '2027-02-01',
  weeklyAvailableMinutes: 240,
  completionCriteria: null,
  sourceVersion: 'sv-1',
  createdAt: '2026-12-01T10:00:00+08:00',
};

const detail: GoalDetailDto = {
  goal,
  stages: [{ stageId: 's1', goalId: 'g1', title: '适应期', order: 1 }],
  tasks: [
    {
      taskId: 't1',
      goalId: 'g1',
      stageId: 's1',
      parentTaskId: null,
      title: '逾期任务',
      status: 'TODO',
      dueDate: '2026-12-10',
      priority: '中',
      plannedMinutes: 60,
      completionCriteria: '完成',
    },
    {
      taskId: 't2',
      goalId: 'g1',
      stageId: 's1',
      parentTaskId: null,
      title: '今天到期',
      status: 'IN_PROGRESS',
      dueDate: TODAY,
      priority: '中',
      plannedMinutes: 45,
      completionCriteria: '完成',
    },
    {
      taskId: 't3',
      goalId: 'g1',
      stageId: 's1',
      parentTaskId: null,
      title: '临期任务',
      status: 'TODO',
      dueDate: '2026-12-15',
      priority: '中',
      plannedMinutes: 30,
      completionCriteria: '完成',
    },
    {
      taskId: 't4',
      goalId: 'g1',
      stageId: 's1',
      parentTaskId: null,
      title: '已完成',
      status: 'COMPLETED',
      dueDate: '2026-12-01',
      priority: '中',
      plannedMinutes: 90,
      completionCriteria: '完成',
    },
  ],
};

const logs = new Map<string, V2ExecutionLogItem[]>([
  ['t2', [{ id: 'l1', taskId: 't2', actualMinutes: 30, outcome: '完成内容', note: 'a', recordedAt: '', editableWithin24h: true }]],
]);

describe('v2 接口数据映射', () => {
  it('侧栏目标的完成数与总数来自该目标的任务，缺失分类显示为未分类', () => {
    const [summary] = toV2GoalSummaries([goal], new Map([['g1', detail]]));
    expect(summary).toMatchObject({
      id: 'g1',
      category: '未分类',
      weeklyCapacityMinutes: 240,
      completedTasks: 1,
      totalTasks: 4,
    });
    expect(toV2GoalSummaries([goal], new Map())[0]).toMatchObject({ completedTasks: 0, totalTasks: 0 });
  });

  it('任务带阶段标题、实际投入和与后端同口径的临期标记', () => {
    const tasks = toV2Tasks(detail, logs, TODAY, 3);
    expect(tasks.map((task) => [task.stageTitle, task.dueBadge, task.actualMinutes])).toEqual([
      ['适应期', 'overdue', 0],
      ['适应期', 'today', 30],
      ['适应期', 'soon', 0],
      ['适应期', 'normal', 0],
    ]);
  });

  it('受阻记录展示受阻原因，纠错窗口按创建时间计算', () => {
    const now = new Date('2026-12-13T12:00:00+08:00');
    const [blocked, done, expired] = toV2Logs(
      [
        {
          logId: 'b1',
          taskId: 't1',
          goalId: 'g1',
          actualMinutes: 20,
          content: '依赖没有就绪',
          blockedReason: '等待接口联调',
          recordedAt: '2026-12-13T09:00:00+08:00',
          createdAt: '2026-12-13T08:00:00+08:00',
        },
        {
          logId: 'd1',
          taskId: 't1',
          goalId: 'g1',
          actualMinutes: 30,
          content: '完成练习',
          blockedReason: null,
          recordedAt: '2026-12-13T09:00:00+08:00',
          createdAt: '2026-12-13T08:00:00+08:00',
        },
        {
          logId: 'e1',
          taskId: 't1',
          goalId: 'g1',
          actualMinutes: 10,
          content: '旧记录',
          blockedReason: null,
          recordedAt: '2026-12-11T09:00:00+08:00',
          createdAt: '2026-12-11T08:00:00+08:00',
        },
      ],
      now,
    );
    expect(blocked).toMatchObject({ outcome: '受阻原因', note: '等待接口联调', editableWithin24h: true });
    expect(done).toMatchObject({ outcome: '完成内容', note: '完成练习', editableWithin24h: true });
    expect(expired.editableWithin24h).toBe(false);
  });

  it('方案只保留任务级的新增与调整，编号指向原始差异下标', () => {
    const dto: ProposalDto = {
      proposalId: 'p1',
      attemptId: 'a1',
      goalId: 'g1',
      mode: 'ADJUSTMENT',
      status: 'PENDING_REVIEW',
      proposalRevision: 2,
      sourceVersion: 'sv-1',
      sourceCapturedAt: '',
      summary: null,
      isStale: true,
      createdAt: '',
      updatedAt: '',
      confirmation: null,
      diffs: [
        { operation: 'KEEP', entityType: 'STAGE', targetId: 's1', localRef: null, before: { title: '适应期' }, after: { title: '适应期' }, fieldChanges: [], reason: null },
        { operation: 'KEEP', entityType: 'TASK', targetId: 't4', localRef: null, before: { title: '已完成' }, after: { title: '已完成' }, fieldChanges: [], reason: null },
        {
          operation: 'CREATE',
          entityType: 'TASK',
          targetId: null,
          localRef: 'new-task-1',
          before: null,
          after: { title: '新任务', dueDate: '2026-12-20', plannedMinutes: 60 },
          fieldChanges: [],
          reason: '配合改造',
        },
        {
          operation: 'UPDATE',
          entityType: 'TASK',
          targetId: 't1',
          localRef: null,
          before: { title: '逾期任务', dueDate: '2026-12-10', plannedMinutes: 60 },
          after: { title: '逾期任务', dueDate: '2026-12-16', plannedMinutes: 75 },
          fieldChanges: [],
          reason: '顺延',
        },
      ],
    };
    const proposal = toV2Proposal(dto, { weeklyCapacityMinutes: 240, weekPlannedMinutes: 120 });
    expect(proposal.diffs.map((diff) => [diff.id, diff.operation, diff.targetTaskId, diff.removable])).toEqual([
      ['p1:2', 'CREATE', undefined, true],
      ['p1:3', 'UPDATE', 't1', false],
    ]);
    expect(proposal.diffs[1]).toMatchObject({ title: '逾期任务', newDueDate: '2026-12-16', plannedMinutes: 75, reason: '顺延' });
    expect(proposal.diffs[0]).toMatchObject({ entityLabel: '新增任务', newDueDate: '2026-12-20', plannedMinutes: 60 });
    expect(proposal).toMatchObject({ revision: 2, status: 'PENDING_REVIEW', isStale: true, weeklyPlannedMinutes: 120, summary: '' });
  });

  it('空方案对象不带差异，状态不会触发待审界面', () => {
    expect(emptyProposalFor('g1')).toMatchObject({ goalId: 'g1', status: 'REJECTED', diffs: [] });
  });

  it('按周汇总计划与实际投入，未来周的实际投入不画点', () => {
    const weeks = [
      { weekStart: '2026-11-30', weekEnd: '2026-12-06', plannedMinutes: 90, capacityMinutes: 240, loadRate: 0.4 },
      { weekStart: '2026-12-07', weekEnd: '2026-12-13', plannedMinutes: 60, capacityMinutes: 240, loadRate: 0.25 },
      { weekStart: '2026-12-14', weekEnd: '2026-12-20', plannedMinutes: 150, capacityMinutes: 240, loadRate: 0.6 },
    ];
    const logs = [
      { id: 'a', taskId: 't1', actualMinutes: 30, outcome: '完成内容', note: '', recordedAt: '', recordedAtIso: '2026-12-02T10:00:00+08:00', editableWithin24h: false },
      { id: 'b', taskId: 't1', actualMinutes: 45, outcome: '完成内容', note: '', recordedAt: '', recordedAtIso: '2026-12-13T21:09:00+08:00', editableWithin24h: false },
      { id: 'c', taskId: 't1', actualMinutes: 15, outcome: '完成内容', note: '', recordedAt: '', editableWithin24h: false },
    ];
    expect(toV2WeekSeries(weeks, logs, '2026-12-13')).toEqual([
      { label: '11/30', plannedMinutes: 90, actualMinutes: 30 },
      { label: '12/07', plannedMinutes: 60, actualMinutes: 45 },
      { label: '12/14', plannedMinutes: 150, actualMinutes: null },
    ]);
  });

  it('按周一到周日汇总本周每日投入，忽略周外与缺少原始时间的记录', () => {
    const logs = [
      { id: 'a', taskId: 't1', actualMinutes: 20, outcome: '完成内容', note: '', recordedAt: '', recordedAtIso: '2026-12-13T09:00:00+08:00', editableWithin24h: false },
      { id: 'b', taskId: 't1', actualMinutes: 30, outcome: '完成内容', note: '', recordedAt: '', recordedAtIso: '2026-12-13T18:00:00+08:00', editableWithin24h: false },
      { id: 'c', taskId: 't1', actualMinutes: 50, outcome: '完成内容', note: '', recordedAt: '', recordedAtIso: '2026-12-08T18:00:00+08:00', editableWithin24h: false },
      { id: 'd', taskId: 't1', actualMinutes: 99, outcome: '完成内容', note: '', recordedAt: '', recordedAtIso: '2026-12-06T18:00:00+08:00', editableWithin24h: false },
      { id: 'e', taskId: 't1', actualMinutes: 99, outcome: '完成内容', note: '', recordedAt: '', editableWithin24h: false },
    ];
    expect(toV2DailyMinutes(logs, '2026-12-07')).toEqual([0, 50, 0, 0, 0, 0, 50]);
  });
});
