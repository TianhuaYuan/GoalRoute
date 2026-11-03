import { DEMO_USER_LABEL } from '../labels';
import type { ChangeCommand, DemoState, Goal, MockProposal } from '../types';
import { buildGenericInitialCommands, recalculateDiffs } from './engine';

const SEEDED_AT = '2026-11-03T09:00:00+08:00';

function pythonCommands(): ChangeCommand[] {
  return [
    {
      operation: 'CREATE',
      entityType: 'STAGE',
      localRef: 'local-stage-1',
      after: { title: '第 1–2 周 · 环境与语法', order: 1 },
      reason: '先跑通环境',
    },
    {
      operation: 'CREATE',
      entityType: 'STAGE',
      localRef: 'local-stage-2',
      after: { title: '第 3–4 周 · 数据结构与函数', order: 2 },
      reason: '把语法用到小数据上',
    },
    {
      operation: 'CREATE',
      entityType: 'STAGE',
      localRef: 'local-stage-3',
      after: { title: '第 5–6 周 · 文件、模块与异常', order: 3 },
      reason: '让脚本能留下结果',
    },
    {
      operation: 'CREATE',
      entityType: 'STAGE',
      localRef: 'local-stage-4',
      after: { title: '第 7–8 周 · 收尾与复盘', order: 4 },
      reason: '对照完成标准收口',
    },
    {
      operation: 'CREATE',
      entityType: 'TASK',
      localRef: 'local-task-1',
      after: {
        title: '安装解释器并运行第一段脚本',
        stageRef: 'local-stage-1',
        parentTaskRef: null,
        status: 'TODO',
        dueDate: '2026-11-10',
        priority: '中',
        plannedMinutes: 90,
        completionCriteria: '本机成功运行一段打印脚本',
      },
      reason: '八周计划的起点',
    },
    {
      operation: 'CREATE',
      entityType: 'TASK',
      localRef: 'local-task-2',
      after: {
        title: '变量、分支与循环',
        stageRef: 'local-stage-1',
        parentTaskRef: null,
        status: 'TODO',
        dueDate: '2026-11-17',
        priority: '高',
        plannedMinutes: 180,
        completionCriteria: '完成练习并写下三处易错点',
      },
      reason: '八周计划',
    },
    {
      operation: 'CREATE',
      entityType: 'TASK',
      localRef: 'local-task-3',
      after: {
        title: '列表、字典与函数',
        stageRef: 'local-stage-2',
        parentTaskRef: null,
        status: 'TODO',
        dueDate: '2026-11-24',
        priority: '高',
        plannedMinutes: 180,
        completionCriteria: '用函数处理一份小数据',
      },
      reason: '八周计划',
    },
    {
      operation: 'CREATE',
      entityType: 'TASK',
      localRef: 'local-task-4',
      after: {
        title: '练习：简易通讯录',
        stageRef: 'local-stage-2',
        parentTaskRef: null,
        status: 'TODO',
        dueDate: '2026-12-01',
        priority: '中',
        plannedMinutes: 150,
        completionCriteria: '能增删查一条联系人',
      },
      reason: '八周计划',
    },
    {
      operation: 'CREATE',
      entityType: 'TASK',
      localRef: 'local-task-5',
      after: {
        title: '读写文本文件',
        stageRef: 'local-stage-3',
        parentTaskRef: null,
        status: 'TODO',
        dueDate: '2026-12-08',
        priority: '中',
        plannedMinutes: 120,
        completionCriteria: '把通讯录保存到文件再读回',
      },
      reason: '八周计划',
    },
    {
      operation: 'CREATE',
      entityType: 'TASK',
      localRef: 'local-task-6',
      after: {
        title: '模块与异常',
        stageRef: 'local-stage-3',
        parentTaskRef: null,
        status: 'TODO',
        dueDate: '2026-12-15',
        priority: '中',
        plannedMinutes: 120,
        completionCriteria: '把读写拆成模块，并处理文件不存在',
      },
      reason: '八周计划',
    },
    {
      operation: 'CREATE',
      entityType: 'TASK',
      localRef: 'local-task-7',
      after: {
        title: '对照完成标准复盘',
        stageRef: 'local-stage-4',
        parentTaskRef: null,
        status: 'TODO',
        dueDate: '2026-12-29',
        priority: '高',
        plannedMinutes: 90,
        completionCriteria: '用自己的话写下完成了什么、哪里卡住',
      },
      reason: '八周计划的收口',
    },
  ];
}

export function initialPlanFor(goal: Goal): { summary: string; commands: ChangeCommand[] } {
  if (goal.goalId === SEEDED_GOAL_ID) {
    return {
      summary: '为「八周 Python 基础」安排四个阶段和七项学习任务。确认前这些任务不会进入正式列表。',
      commands: pythonCommands(),
    };
  }
  return {
    summary: `为「${goal.title}」准备一份初始计划。确认前这些任务不会进入正式列表。`,
    commands: buildGenericInitialCommands(goal),
  };
}

function pendingProposal(goal: Goal, commands: ChangeCommand[]): MockProposal {
  const recalculated = recalculateDiffs(commands, [], []);
  if (!recalculated.ok) {
    throw new Error(recalculated.violations.map((item) => item.message).join('；'));
  }
  const summary = initialPlanFor(goal).summary;
  return {
    proposalId: 'proposal-python-initial',
    goalId: goal.goalId,
    mode: 'INITIAL',
    status: 'PENDING_REVIEW',
    proposalRevision: 1,
    sourceVersion: goal.sourceVersion,
    sourceCapturedAt: SEEDED_AT,
    summary,
    diffs: recalculated.diffs,
    commands,
    draftSummary: summary,
    draftCommands: structuredClone(commands),
    draftDirty: false,
    structureError: null,
    messages: [
      { id: 'msg-python-1', text: '正在生成初始计划（原型模拟）。没有调用模型，也没有写入正式任务。' },
      { id: 'msg-python-2', text: '已给出待审方案。消息结束不等于任务已更新。' },
    ],
    localNotice: null,
    createdAt: SEEDED_AT,
    updatedAt: SEEDED_AT,
  };
}

export const SEEDED_GOAL_ID = 'goal-python-8w';

export function createSeedState(): DemoState {
  const goal: Goal = {
    goalId: SEEDED_GOAL_ID,
    ownerLabel: DEMO_USER_LABEL,
    title: '八周 Python 基础',
    category: '学习',
    priority: '高',
    dueDate: '2026-12-29',
    weeklyAvailableMinutes: 360,
    completionCriteria: '能独立写出一个读写文件的小脚本，并对照完成标准做一次复盘记录。',
    sourceVersion: 'sv-python-1',
    createdAt: SEEDED_AT,
  };
  return {
    goals: [goal],
    stages: [],
    tasks: [],
    logs: [],
    proposals: [pendingProposal(goal, pythonCommands())],
  };
}
