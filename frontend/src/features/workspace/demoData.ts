import type { TaskStatus } from '../../types';
import { addDays, todayISO } from '../../utils/due';

const DEMO_TODAY = todayISO();

function shortSlash(iso: string): string {
  return iso.slice(5).replace('-', '/');
}

function shortDash(iso: string): string {
  return iso.slice(5);
}

const DEMO_GOAL_1_DUE = addDays(DEMO_TODAY, 78);
const DEMO_GOAL_2_DUE = addDays(DEMO_TODAY, 65);
const DEMO_TASK_1_DUE = DEMO_TODAY;
const DEMO_TASK_2_DUE = addDays(DEMO_TODAY, -2);
const DEMO_TASK_3_DUE = addDays(DEMO_TODAY, 2);
const DEMO_TASK_4_DUE = addDays(DEMO_TODAY, -6);
const DEMO_TASK_5_DUE = DEMO_TODAY;
const DEMO_DIFF_1_DUE = addDays(DEMO_TODAY, 3);
const DEMO_DIFF_2_DUE = addDays(DEMO_TODAY, 5);
const DEMO_DIFF_3_DUE = addDays(DEMO_TODAY, 6);
const DEMO_PROPOSAL_ID = `prop-${DEMO_TODAY.replace(/-/g, '')}-01`;
const DEMO_WEEK_LABEL = `本周（${shortSlash(addDays(DEMO_TODAY, 1))} – ${shortSlash(addDays(DEMO_TODAY, 8))}）`;

export type V2NavSection = 'chat' | 'today' | 'goals' | 'settings';

export type V2CanvasArtifact =
  | { kind: 'none' }
  | { kind: 'proposal'; proposalId: string }
  | { kind: 'task'; taskId: string };

export interface V2GoalSummary {
  id: string;
  title: string;
  category: string;
  dueDate: string;
  weeklyCapacityMinutes: number;
  sourceVersion: string;
  completedTasks: number;
  totalTasks: number;
}

export interface V2TaskItem {
  id: string;
  goalId: string;
  stageTitle: string;
  title: string;
  status: TaskStatus;
  dueDate: string;
  dueBadge?: 'overdue' | 'today' | 'soon' | 'normal';
  plannedMinutes: number;
  actualMinutes: number;
  completionCriteria: string;
}

export interface V2ExecutionLogItem {
  id: string;
  taskId: string;
  actualMinutes: number;
  outcome: '完成内容' | '受阻原因';
  note: string;
  recordedAt: string;
  /** 真实接口：服务端记录时间的原始值（带时区的 ISO 串），用于按周、按日汇总 */
  recordedAtIso?: string;
  editableWithin24h: boolean;
}

export interface V2ProposalDiffItem {
  id: string;
  operation: 'CREATE' | 'UPDATE' | 'KEEP';
  entityLabel: string;
  title: string;
  targetTaskId?: string;
  stageTitle?: string;
  newDueDate?: string;
  beforeSummary?: string;
  afterSummary: string;
  reason: string;
  plannedMinutes: number;
  removable?: boolean;
}

export interface V2ProposalItem {
  id: string;
  goalId: string;
  revision: number;
  sourceVersion: string;
  status: 'PENDING_REVIEW' | 'APPLIED' | 'REJECTED';
  summary: string;
  weekLabel: string;
  weeklyPlannedMinutes: number;
  weeklyCapacityMinutes: number;
  providerLabel: string;
  diffs: V2ProposalDiffItem[];
  /** 真实接口：方案生成后目标已被改动，确认会被拒绝，需要重新生成 */
  isStale?: boolean;
}

export interface V2InlineActionCard {
  id: string;
  kind: 'task_status' | 'plan_review' | 'execution_log';
  title: string;
  subtitle: string;
  targetId: string;
  fields: Array<{ label: string; before?: string; after: string }>;
  applied?: boolean;
  appliedVersion?: string;
}

export interface V2ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  toolTrace?: string[];
  actionCard?: V2InlineActionCard;
}

export interface V2ChatSession {
  id: string;
  title: string;
  goalId: string | null;
  updatedLabel: string;
  messages: V2ChatMessage[];
}

export const INITIAL_V2_GOALS: V2GoalSummary[] = [
  {
    id: 'goal-python-fastapi',
    title: '三个月掌握 Python 与 FastAPI 工程实战',
    category: '技术学习',
    dueDate: DEMO_GOAL_1_DUE,
    weeklyCapacityMinutes: 300,
    sourceVersion: 'sv-7',
    completedTasks: 3,
    totalTasks: 7,
  },
  {
    id: 'goal-thesis-polish',
    title: '完成毕业设计论文定稿与答辩演练',
    category: '个人项目',
    dueDate: DEMO_GOAL_2_DUE,
    weeklyCapacityMinutes: 240,
    sourceVersion: 'sv-4',
    completedTasks: 2,
    totalTasks: 5,
  },
];

export const INITIAL_V2_TASKS: V2TaskItem[] = [
  {
    id: 'task-1',
    goalId: 'goal-python-fastapi',
    stageTitle: '阶段二 · 数据持久化与事务',
    title: '完成 SQLAlchemy 2.0 异步会话与乐观锁单元测试',
    status: 'IN_PROGRESS',
    dueDate: DEMO_TASK_1_DUE,
    dueBadge: 'today',
    plannedMinutes: 90,
    actualMinutes: 45,
    completionCriteria: '覆盖并发冲突返回 409 与正常提交回读两条用例并全绿',
  },
  {
    id: 'task-2',
    goalId: 'goal-python-fastapi',
    stageTitle: '阶段二 · 数据持久化与事务',
    title: '梳理 Alembic 迁移可逆性脚本并验证降级路径',
    status: 'BLOCKED',
    dueDate: DEMO_TASK_2_DUE,
    dueBadge: 'overdue',
    plannedMinutes: 60,
    actualMinutes: 30,
    completionCriteria: '在临时库完成 upgrade head -> downgrade base -> upgrade head 无报错',
  },
  {
    id: 'task-3',
    goalId: 'goal-python-fastapi',
    stageTitle: '阶段二 · 数据持久化与事务',
    title: '实现 Proposal Confirm Apply 幂等键重放测试',
    status: 'TODO',
    dueDate: DEMO_TASK_3_DUE,
    dueBadge: 'soon',
    plannedMinutes: 75,
    actualMinutes: 0,
    completionCriteria: '相同 Idempotency-Key 二次提交返回原结果且不重复写入',
  },
  {
    id: 'task-4',
    goalId: 'goal-python-fastapi',
    stageTitle: '阶段一 · 契约与基础路由',
    title: '完成 FastAPI 错误信封与 CSRF 中间件接线',
    status: 'COMPLETED',
    dueDate: DEMO_TASK_4_DUE,
    dueBadge: 'normal',
    plannedMinutes: 90,
    actualMinutes: 85,
    completionCriteria: '所有 4xx/5xx 统一输出 error.requestId 且安全负向用例通过',
  },
  {
    id: 'task-5',
    goalId: 'goal-thesis-polish',
    stageTitle: '阶段一 · 章节校对',
    title: '核对第 6 章性能基线表格与测试证据索引',
    status: 'TODO',
    dueDate: DEMO_TASK_5_DUE,
    dueBadge: 'today',
    plannedMinutes: 60,
    actualMinutes: 0,
    completionCriteria: '论文数字与 docs/testing 实测记录逐项一致',
  },
];

export const INITIAL_V2_LOGS: V2ExecutionLogItem[] = [
  {
    id: 'log-1',
    taskId: 'task-1',
    actualMinutes: 45,
    outcome: '完成内容',
    note: '已补齐乐观锁 409 冲突用例，剩下正常回读断言收尾。',
    recordedAt: '今天 14:20',
    editableWithin24h: true,
  },
  {
    id: 'log-2',
    taskId: 'task-2',
    actualMinutes: 30,
    outcome: '受阻原因',
    note: '外键约束降级顺序有依赖冲突，需要调整 downgrade 删表次序。',
    recordedAt: '昨天 21:10',
    editableWithin24h: true,
  },
];

export const INITIAL_V2_PROPOSAL: V2ProposalItem = {
  id: DEMO_PROPOSAL_ID,
  goalId: 'goal-python-fastapi',
  revision: 2,
  sourceVersion: 'sv-7',
  status: 'PENDING_REVIEW',
  summary: '顺延受阻任务并错峰重排，本周计划控制在 270 / 300 分钟以内。',
  weekLabel: DEMO_WEEK_LABEL,
  weeklyPlannedMinutes: 270,
  weeklyCapacityMinutes: 300,
  providerLabel: 'DeepSeek',
  diffs: [
    {
      id: 'diff-1',
      operation: 'UPDATE',
      entityLabel: '任务调整',
      targetTaskId: 'task-2',
      newDueDate: DEMO_DIFF_1_DUE,
      title: '梳理 Alembic 迁移可逆性脚本并验证降级路径',
      beforeSummary: `截止 ${shortDash(DEMO_TASK_2_DUE)}（逾期） · 预计 60 分钟`,
      afterSummary: `截止 ${shortDash(DEMO_DIFF_1_DUE)} · 预计 75 分钟（补充外键删表次序检查）`,
      reason: '原任务因外键依赖受阻，留出 15 分钟排查窗口避免再次逾期',
      plannedMinutes: 75,
    },
    {
      id: 'diff-2',
      operation: 'CREATE',
      entityLabel: '新增任务',
      stageTitle: '阶段二 · 数据持久化与事务',
      newDueDate: DEMO_DIFF_2_DUE,
      title: '编写 SSE 流式响应断开重试与异常信封单测',
      afterSummary: `阶段二 · 截止 ${shortDash(DEMO_DIFF_2_DUE)} · 预计 60 分钟`,
      reason: '配合流式对话改造，确保异常时错误信封与幂等行为一致',
      plannedMinutes: 60,
      removable: true,
    },
    {
      id: 'diff-3',
      operation: 'UPDATE',
      entityLabel: '任务调整',
      targetTaskId: 'task-3',
      newDueDate: DEMO_DIFF_3_DUE,
      title: '实现 Proposal Confirm Apply 幂等键重放测试',
      beforeSummary: `截止 ${shortDash(DEMO_TASK_3_DUE)} · 预计 75 分钟`,
      afterSummary: `截止 ${shortDash(DEMO_DIFF_3_DUE)} · 预计 75 分钟`,
      reason: '错开周中高峰，使本周总负载保持在 300 分钟容量内',
      plannedMinutes: 75,
    },
    {
      id: 'diff-4',
      operation: 'KEEP',
      entityLabel: '保留已完成',
      targetTaskId: 'task-4',
      title: '完成 FastAPI 错误信封与 CSRF 中间件接线',
      afterSummary: '保持 COMPLETED 与全部历史执行记录不变',
      reason: '系统不变量：重排方案永不覆盖已完成任务及执行记录',
      plannedMinutes: 0,
    },
  ],
};

export const INITIAL_V2_SESSIONS: V2ChatSession[] = [
  {
    id: 'sess-1',
    title: '重排本周受阻的 Alembic 与并发测试任务',
    goalId: 'goal-python-fastapi',
    updatedLabel: '刚刚',
    messages: [
      {
        id: 'm-1',
        role: 'user',
        content: '这周 Alembic 降级测试卡住了，已经逾期两天。帮我把本周剩下来的任务重新排一下，别超过我每周 300 分钟上限，另外刚把乐观锁测试又推进了 45 分钟。',
        timestamp: '17:42',
      },
      {
        id: 'm-2',
        role: 'assistant',
        content:
          '已查看「三个月掌握 Python 与 FastAPI 工程实战」的最新快照（版本 `sv-7`）和近期执行记录。\n\n为了不破坏你已完成的历史任务，我把这两件事拆成两步供你核对：\n1. **记录刚才的 45 分钟投入**：可在下方确认卡片一键落库；\n2. **重排本周受阻与临期任务**：我已起草一份待审方案（4 项变更，总负载 `270 / 300 分钟`），确认前不会修改现有计划。',
        timestamp: '17:42',
        toolTrace: ['读取当前计划 (sv-7)', '读取近期执行记录', '起草执行记录卡片', '准备方案审阅入口'],
        actionCard: {
          id: 'act-log-1',
          kind: 'execution_log',
          title: '待确认：追加执行记录',
          subtitle: '完成 SQLAlchemy 2.0 异步会话与乐观锁单元测试',
          targetId: 'task-1',
          fields: [
            { label: '投入时长', after: '45 分钟' },
            { label: '记录类型', after: '完成内容' },
            { label: '备注说明', after: '补齐乐观锁 409 冲突用例与回读断言' },
          ],
        },
      },
      {
        id: 'm-3',
        role: 'assistant',
        content: '本周调整方案已经准备好，你可以在目标路线图上直接查看变更前后差异、删减新增站点，核对无误后再原子写入。',
        timestamp: '17:43',
        actionCard: {
          id: 'act-plan-1',
          kind: 'plan_review',
          title: '待审调整方案 · rev 2',
          subtitle: '本周负载 270 / 300 分钟 · 2 项调整 · 1 项新增 · 1 项保留已完成',
          targetId: DEMO_PROPOSAL_ID,
          fields: [
            {
              label: '逾期任务',
              before: `${shortDash(DEMO_TASK_2_DUE)}（受阻）`,
              after: `顺延至 ${shortDash(DEMO_DIFF_1_DUE)}（+15 分钟排查）`,
            },
            { label: '容量检查', after: '270 / 300 分钟（符合周容量上限）' },
          ],
        },
      },
    ],
  },
  {
    id: 'sess-2',
    title: '梳理毕业论文第 6 章实验数据核对清单',
    goalId: 'goal-thesis-polish',
    updatedLabel: '昨天',
    messages: [
      {
        id: 'm-201',
        role: 'user',
        content: '帮我看看论文第 6 章还有哪些待办快到期了？',
        timestamp: '昨天 20:15',
      },
      {
        id: 'm-202',
        role: 'assistant',
        content: '当前「完成毕业设计论文定稿与答辩演练」还有 1 项今天到期的任务：**核对第 6 章性能基线表格与测试证据索引**（预计 60 分钟）。需要我现在打开右侧任务抽屉帮你记录进度吗？',
        timestamp: '昨天 20:15',
        toolTrace: ['读取跨目标观察 (dueSoonDays=3)'],
      },
    ],
  },
];
