import { DEMO_USER_LABEL } from '../labels';
import type {
  ChangeCommand,
  DemoState,
  ExecutionLog,
  Goal,
  MockProposal,
  Stage,
  Task,
} from '../types';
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

/** 与演示日期保持同一天：按本机当前日期推导，避免跨天跑测试时逾期/临期漂移。 */
function dayOffset(offsetDays: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function hoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
}

const DEMO_GOAL_ID = 'goal-demo-python';
const DEMO_RUN_GOAL_ID = 'goal-demo-running';

/**
 * 一键填充用的完整演示数据（对应后端 `/demo/seed`）：
 * 两个目标、6 个阶段、12 个任务、4 条执行记录；
 * 含 2 个逾期任务与 3 个 3 天内到期的任务，日历和统计都有内容可看。
 */
export function createDemoState(): DemoState {
  const createdAt = hoursAgo(24 * 8);
  const goals: Goal[] = [
    {
      goalId: DEMO_GOAL_ID,
      ownerLabel: DEMO_USER_LABEL,
      title: '演示 · 八周 Python 基础',
      category: '学习',
      priority: '中',
      dueDate: dayOffset(50),
      weeklyAvailableMinutes: 240,
      completionCriteria: '能独立写脚本并讲清思路',
      sourceVersion: 'sv-demo-python',
      createdAt,
    },
    {
      goalId: DEMO_RUN_GOAL_ID,
      ownerLabel: DEMO_USER_LABEL,
      title: '演示 · 每周三次跑步',
      category: '健康',
      priority: '高',
      dueDate: dayOffset(30),
      weeklyAvailableMinutes: 180,
      completionCriteria: '连续四周每周完成 3 次训练',
      sourceVersion: 'sv-demo-running',
      createdAt,
    },
  ];

  const stages: Stage[] = [
    { stageId: 'stage-demo-p1', goalId: DEMO_GOAL_ID, title: '打基础', order: 1 },
    { stageId: 'stage-demo-p2', goalId: DEMO_GOAL_ID, title: '函数与模块', order: 2 },
    { stageId: 'stage-demo-p3', goalId: DEMO_GOAL_ID, title: '小项目', order: 3 },
    { stageId: 'stage-demo-p4', goalId: DEMO_GOAL_ID, title: '复盘', order: 4 },
    { stageId: 'stage-demo-r1', goalId: DEMO_RUN_GOAL_ID, title: '适应期', order: 1 },
    { stageId: 'stage-demo-r2', goalId: DEMO_RUN_GOAL_ID, title: '稳定期', order: 2 },
  ];

  const tasks: Task[] = [
    {
      taskId: 'task-demo-p1',
      goalId: DEMO_GOAL_ID,
      stageId: 'stage-demo-p1',
      parentTaskId: null,
      title: '装好环境并跑通 Hello World',
      status: 'COMPLETED',
      dueDate: dayOffset(-7),
      priority: '中',
      plannedMinutes: 60,
      completionCriteria: '终端能打印 Hello World',
    },
    {
      taskId: 'task-demo-p2',
      goalId: DEMO_GOAL_ID,
      stageId: 'stage-demo-p1',
      parentTaskId: null,
      title: '掌握变量与循环',
      status: 'COMPLETED',
      dueDate: dayOffset(-4),
      priority: '中',
      plannedMinutes: 90,
      completionCriteria: '能写出 3 个循环小练习',
    },
    {
      taskId: 'task-demo-p3',
      goalId: DEMO_GOAL_ID,
      stageId: 'stage-demo-p1',
      parentTaskId: null,
      title: '写第一个小脚本',
      status: 'IN_PROGRESS',
      dueDate: dayOffset(1),
      priority: '中',
      plannedMinutes: 120,
      completionCriteria: '脚本能读取文件并输出结果',
    },
    {
      taskId: 'task-demo-p4',
      goalId: DEMO_GOAL_ID,
      stageId: 'stage-demo-p2',
      parentTaskId: null,
      title: '拆函数练习',
      status: 'TODO',
      dueDate: dayOffset(-2),
      priority: '中',
      plannedMinutes: 90,
      completionCriteria: '把脚本拆成 4 个函数',
    },
    {
      taskId: 'task-demo-p5',
      goalId: DEMO_GOAL_ID,
      stageId: 'stage-demo-p2',
      parentTaskId: null,
      title: '读标准库文档',
      status: 'TODO',
      dueDate: dayOffset(3),
      priority: '中',
      plannedMinutes: 60,
      completionCriteria: '列出 5 个常用模块',
    },
    {
      taskId: 'task-demo-p6',
      goalId: DEMO_GOAL_ID,
      stageId: 'stage-demo-p3',
      parentTaskId: null,
      title: '命令行记账工具',
      status: 'TODO',
      dueDate: dayOffset(8),
      priority: '中',
      plannedMinutes: 180,
      completionCriteria: '能记录并汇总一周开销',
    },
    {
      taskId: 'task-demo-p7',
      goalId: DEMO_GOAL_ID,
      stageId: 'stage-demo-p3',
      parentTaskId: null,
      title: '给项目加测试',
      status: 'TODO',
      dueDate: dayOffset(12),
      priority: '中',
      plannedMinutes: 90,
      completionCriteria: '至少 6 条测试通过',
    },
    {
      taskId: 'task-demo-p8',
      goalId: DEMO_GOAL_ID,
      stageId: 'stage-demo-p4',
      parentTaskId: null,
      title: '写复盘笔记',
      status: 'TODO',
      dueDate: dayOffset(20),
      priority: '中',
      plannedMinutes: 45,
      completionCriteria: '写清三个卡点与下一步',
    },
    {
      taskId: 'task-demo-r1',
      goalId: DEMO_RUN_GOAL_ID,
      stageId: 'stage-demo-r1',
      parentTaskId: null,
      title: '跑 3 公里 × 2 次',
      status: 'COMPLETED',
      dueDate: dayOffset(-5),
      priority: '高',
      plannedMinutes: 90,
      completionCriteria: '两次都跑完 3 公里',
    },
    {
      taskId: 'task-demo-r2',
      goalId: DEMO_RUN_GOAL_ID,
      stageId: 'stage-demo-r1',
      parentTaskId: null,
      title: '跑一次 5 公里',
      status: 'TODO',
      dueDate: dayOffset(-1),
      priority: '高',
      plannedMinutes: 60,
      completionCriteria: '配速稳定在 7 分以内',
    },
    {
      taskId: 'task-demo-r3',
      goalId: DEMO_RUN_GOAL_ID,
      stageId: 'stage-demo-r1',
      parentTaskId: null,
      title: '力量训练 2 次',
      status: 'IN_PROGRESS',
      dueDate: dayOffset(2),
      priority: '高',
      plannedMinutes: 60,
      completionCriteria: '完成深蹲与核心各 2 组',
    },
    {
      taskId: 'task-demo-r4',
      goalId: DEMO_RUN_GOAL_ID,
      stageId: 'stage-demo-r2',
      parentTaskId: null,
      title: '周末长距离 8 公里',
      status: 'TODO',
      dueDate: dayOffset(6),
      priority: '高',
      plannedMinutes: 90,
      completionCriteria: '中途不停，配速不超过 7 分 30 秒',
    },
  ];

  const logs: ExecutionLog[] = [
    {
      logId: 'log-demo-p1',
      goalId: DEMO_GOAL_ID,
      taskId: 'task-demo-p1',
      actualMinutes: 55,
      outcome: '完成内容',
      note: '装好 Python 与编辑器，跑通 Hello World。',
      recordedAt: hoursAgo(24 * 6),
    },
    {
      logId: 'log-demo-p2',
      goalId: DEMO_GOAL_ID,
      taskId: 'task-demo-p2',
      actualMinutes: 100,
      outcome: '完成内容',
      note: '练了 for/while 与列表推导，完成 3 个小练习。',
      recordedAt: hoursAgo(24 * 3),
    },
    {
      logId: 'log-demo-p3',
      goalId: DEMO_GOAL_ID,
      taskId: 'task-demo-p2',
      actualMinutes: 45,
      outcome: '完成内容',
      note: '又补了一次循环练习，顺手整理了笔记。',
      // 24 小时内，演示「更正」按钮可用。
      recordedAt: hoursAgo(2),
    },
    {
      logId: 'log-demo-r1',
      goalId: DEMO_RUN_GOAL_ID,
      taskId: 'task-demo-r1',
      actualMinutes: 85,
      outcome: '完成内容',
      note: '两次 3 公里都完成，最后一次配速 6 分 40 秒。',
      recordedAt: hoursAgo(24 * 4),
    },
  ];

  return { goals, stages, tasks, logs, proposals: [] };
}
