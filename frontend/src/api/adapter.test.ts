import { describe, expect, it } from 'vitest';
import {
  commandsFromDiffs,
  describeConfirmation,
  toCommandPayload,
  toExecutionLog,
  toGoal,
  toProposal,
  toTask,
  type ConfirmationDto,
  type GoalDto,
  type ProposalDto,
  type TaskDto,
} from './adapter';
import type { ChangeCommand, ProposalDiff } from '../types';

const goalDto: GoalDto = {
  goalId: 'g1',
  title: '八周 Python',
  description: null,
  category: null,
  priority: '未知',
  dueDate: null,
  weeklyAvailableMinutes: null,
  completionCriteria: null,
  sourceVersion: 'sv-1',
  createdAt: '2026-11-04T00:00:00Z',
};

const taskDto: TaskDto = {
  taskId: 't1',
  goalId: 'g1',
  stageId: 's1',
  parentTaskId: null,
  title: '写第一个脚本',
  status: 'WEIRD',
  dueDate: null,
  priority: '高',
  plannedMinutes: 60,
  completionCriteria: '能运行',
};

const createDiff: ProposalDiff = {
  operation: 'CREATE',
  entityType: 'TASK',
  targetId: null,
  localRef: 'new-task-1',
  before: null,
  after: { title: '读文档', dueDate: '2026-11-10', plannedMinutes: 30 },
  fieldChanges: [],
  reason: '初始计划',
};

const proposalDto: ProposalDto = {
  proposalId: 'p1',
  attemptId: 'a1',
  goalId: 'g1',
  mode: 'INITIAL',
  status: 'PENDING_REVIEW',
  proposalRevision: 1,
  sourceVersion: 'sv-1',
  sourceCapturedAt: '2026-11-04T00:00:00Z',
  summary: null,
  diffs: [createDiff],
  isStale: false,
  createdAt: '2026-11-04T00:00:00Z',
  updatedAt: '2026-11-04T00:00:00Z',
  confirmation: null,
};

describe('DTO → 视图映射', () => {
  it('目标空字段降级为可显示默认值，未知优先级归为中', () => {
    const goal = toGoal(goalDto);
    expect(goal.category).toBe('未分类');
    expect(goal.priority).toBe('中');
    expect(goal.dueDate).toBe('');
    expect(goal.weeklyAvailableMinutes).toBe(0);
    expect(goal.completionCriteria).toBe('');
    expect(goal.ownerLabel).toBe('当前账号');
  });

  it('未知任务状态归为 TODO，无期限任务保留 null', () => {
    const task = toTask(taskDto);
    expect(task.status).toBe('TODO');
    expect(task.dueDate).toBeNull();
    expect(task.priority).toBe('高');
    expect(task.plannedMinutes).toBe(60);
  });

  it('有 blockedReason 的执行记录显示为受阻原因，否则为完成内容', () => {
    const base = {
      logId: 'l1',
      taskId: 't1',
      goalId: 'g1',
      actualMinutes: 20,
      content: '写了两段',
      recordedAt: '2026-11-04T00:00:00Z',
      createdAt: '2026-11-04T00:00:00Z',
    };
    expect(toExecutionLog({ ...base, blockedReason: null }).outcome).toBe('完成内容');
    expect(toExecutionLog({ ...base, blockedReason: '缺资料' }).outcome).toBe('受阻原因');
    expect(toExecutionLog({ ...base, blockedReason: '缺资料' }).note).toBe('写了两段');
  });

  it('方案从 diffs 重建命令：跳过 DELETE，KEEP 不带 after', () => {
    const diffs: ProposalDiff[] = [
      { ...createDiff },
      {
        operation: 'KEEP',
        entityType: 'TASK',
        targetId: 't9',
        localRef: null,
        before: { title: '旧任务' },
        after: { title: '不该使用' },
        fieldChanges: [],
        reason: '保留',
      },
      {
        operation: 'DELETE',
        entityType: 'TASK',
        targetId: 't8',
        localRef: null,
        before: { title: '删掉' },
        after: null,
        fieldChanges: [],
        reason: null,
      },
      {
        operation: 'UPDATE',
        entityType: 'TASK',
        targetId: 't7',
        localRef: null,
        before: { title: '旧' },
        after: { title: '新' },
        fieldChanges: [],
        reason: null,
      },
    ];
    const commands = commandsFromDiffs(diffs);
    expect(commands).toHaveLength(3);
    expect(commands[0]).toMatchObject({ operation: 'CREATE', localRef: 'new-task-1' });
    expect(commands[1]).toMatchObject({ operation: 'KEEP', targetId: 't9' });
    expect(commands[1].after).toBeUndefined();
    expect(commands[2]).toMatchObject({ operation: 'UPDATE', targetId: 't7' });
  });

  it('方案默认摘要、消息和草稿与正式命令相互独立', () => {
    const proposal = toProposal(proposalDto);
    expect(proposal.summary).toBe('（服务端未返回摘要）');
    expect(proposal.draftSummary).toBe(proposal.summary);
    expect(proposal.draftDirty).toBe(false);
    expect(proposal.structureError).toBeNull();
    expect(proposal.messages).toHaveLength(2);
    expect(proposal.draftCommands).not.toBe(proposal.commands);
    expect(proposal.draftCommands[0].after).toEqual(proposal.commands[0].after);
  });

  it('命令回写补齐 null 字段', () => {
    const command: ChangeCommand = {
      operation: 'CREATE',
      entityType: 'STAGE',
      localRef: 'new-stage-1',
      after: { title: '阶段一' },
      reason: '初始计划',
    };
    expect(toCommandPayload(command)).toEqual({
      operation: 'CREATE',
      entityType: 'STAGE',
      targetId: null,
      localRef: 'new-stage-1',
      after: { title: '阶段一' },
      reason: '初始计划',
    });
  });
});

describe('确认结果文案', () => {
  const applied: ConfirmationDto = {
    confirmationId: 'c1',
    proposalId: 'p1',
    status: 'APPLIED',
    replayed: false,
    appliedAt: '2026-11-04T00:00:00Z',
    sourceVersion: 'sv-1',
    currentVersion: 'sv-2',
    appliedEntities: [],
    savedError: null,
    readback: {
      goalId: 'g1',
      stages: [{ stageId: 's1', title: '阶段一', order: 1 }],
      tasks: [
        {
          taskId: 't1',
          title: '读文档',
          stageRef: 's1',
          parentTaskRef: null,
          status: 'TODO',
          dueDate: '2026-11-10',
          priority: '中',
          plannedMinutes: 30,
          completionCriteria: '能运行',
        },
      ],
    },
    retryAfterSeconds: null,
  };

  it('已应用带版本与读回数量', () => {
    const text = describeConfirmation(applied);
    expect(text).toContain('已应用确认：c1');
    expect(text).toContain('来源版本 sv-1 → 当前版本 sv-2');
    expect(text).toContain('读回 1 个阶段 / 1 项任务');
  });

  it('重放与 202 不夸大成已应用', () => {
    expect(describeConfirmation({ ...applied, replayed: true })).toContain('已重放确认');
    const pending = describeConfirmation({
      ...applied,
      status: 'RESULT_PENDING_CHECK',
      readback: null,
    });
    expect(pending).toContain('202 RESULT_PENDING_CHECK');
    expect(pending).toContain('不自动回滚');
  });

  it('失败状态带错误码与消息', () => {
    const text = describeConfirmation({
      ...applied,
      status: 'FAILED_ROLLED_BACK',
      readback: null,
      savedError: { code: 'E_TASK', message: '任务写入失败', details: null },
    });
    expect(text).toContain('FAILED_ROLLED_BACK');
    expect(text).toContain('E_TASK');
    expect(text).toContain('任务写入失败');
  });
});
