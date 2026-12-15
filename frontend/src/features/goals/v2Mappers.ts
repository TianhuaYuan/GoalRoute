import type {
  CalendarWeekDto,
  DiffDto,
  ExecutionLogDto,
  GoalDetailDto,
  GoalDto,
  ProposalDto,
} from '../../api/adapter';
import { toTask } from '../../api/adapter';
import { daysBetween, todayISO } from '../../utils/due';
import { formatMonthDayTime } from '../../utils/format';
import type {
  V2ExecutionLogItem,
  V2GoalSummary,
  V2ProposalDiffItem,
  V2ProposalItem,
  V2TaskItem,
} from '../workspace/v2DemoData';

/**
 * 真实接口 DTO → v2 视图模型。
 * 只做字段搬运与派生（阶段标题、实际投入、临期标记），不臆造后端没有的数据。
 */

const EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;
const DEFAULT_DUE_SOON_DAYS = 3;

const DIFF_LABEL: Record<string, string> = {
  CREATE: '新增任务',
  UPDATE: '任务调整',
  KEEP: '保留不变',
  DELETE: '移除任务',
};

function textField(value: Record<string, unknown> | null, key: string): string {
  return value && typeof value[key] === 'string' ? (value[key] as string) : '';
}

function numberField(value: Record<string, unknown> | null, key: string): number | null {
  return value && typeof value[key] === 'number' ? (value[key] as number) : null;
}

/** 与后端 overdueTasks 同口径：未完成且期限早于今天为逾期，其后 dueSoonDays 天内为临期。 */
function dueBadge(
  dueDate: string | null,
  status: string,
  today: string,
  dueSoonDays: number,
): V2TaskItem['dueBadge'] {
  if (!dueDate || status === 'COMPLETED') return 'normal';
  if (dueDate < today) return 'overdue';
  if (dueDate === today) return 'today';
  return daysBetween(today, dueDate) <= dueSoonDays ? 'soon' : 'normal';
}

function snapshotText(value: Record<string, unknown> | null): string {
  const dueDate = textField(value, 'dueDate');
  const minutes = numberField(value, 'plannedMinutes');
  return [
    textField(value, 'title'),
    dueDate ? `截止 ${dueDate.slice(5).replace('-', '/')}` : '',
    minutes === null ? '' : `预计 ${minutes} 分钟`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** 侧栏目标摘要；完成数与总数按该目标详情里的任务统计，详情未加载时记为 0。 */
export function toV2GoalSummaries(goals: GoalDto[], details: ReadonlyMap<string, GoalDetailDto>): V2GoalSummary[] {
  return goals.map((goal) => {
    const tasks = details.get(goal.goalId)?.tasks ?? [];
    return {
      id: goal.goalId,
      title: goal.title,
      category: goal.category ?? '未分类',
      dueDate: goal.dueDate ?? '',
      weeklyCapacityMinutes: goal.weeklyAvailableMinutes ?? 0,
      sourceVersion: goal.sourceVersion,
      completedTasks: tasks.filter((task) => task.status === 'COMPLETED').length,
      totalTasks: tasks.length,
    };
  });
}

/** 执行记录：受阻记录展示受阻原因；纠错窗口按服务端创建时间起算 24 小时。 */
export function toV2Logs(items: ExecutionLogDto[], now: Date = new Date()): V2ExecutionLogItem[] {
  return items.map((item) => {
    const createdAt = Date.parse(item.createdAt);
    return {
      id: item.logId,
      taskId: item.taskId,
      actualMinutes: item.actualMinutes,
      outcome: item.blockedReason ? ('受阻原因' as const) : ('完成内容' as const),
      note: item.blockedReason || item.content,
      recordedAt: formatMonthDayTime(item.recordedAt),
      recordedAtIso: item.recordedAt,
      editableWithin24h: Number.isFinite(createdAt) && now.getTime() - createdAt < EDIT_WINDOW_MS,
    };
  });
}

/** 任务视图模型：阶段标题按 stageId 关联，实际投入为该任务全部执行记录之和。 */
export function toV2Tasks(
  detail: GoalDetailDto,
  logsByTask: ReadonlyMap<string, V2ExecutionLogItem[]>,
  today: string = todayISO(),
  dueSoonDays: number = DEFAULT_DUE_SOON_DAYS,
): V2TaskItem[] {
  const stageTitle = new Map(detail.stages.map((stage) => [stage.stageId, stage.title]));
  return detail.tasks.map((task) => ({
    id: task.taskId,
    goalId: task.goalId,
    stageTitle: stageTitle.get(task.stageId) ?? '未分阶段',
    title: task.title,
    status: toTask(task).status,
    dueDate: task.dueDate ?? '',
    dueBadge: dueBadge(task.dueDate, task.status, today, dueSoonDays),
    plannedMinutes: task.plannedMinutes,
    actualMinutes: (logsByTask.get(task.taskId) ?? []).reduce((sum, log) => sum + log.actualMinutes, 0),
    completionCriteria: task.completionCriteria,
  }));
}

export interface V2WeekPoint {
  label: string;
  plannedMinutes: number;
  /** 未来周没有执行记录，不画点 */
  actualMinutes: number | null;
}

function isoDate(value: string | undefined): string | null {
  return value && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null;
}

/** 每周计划与实际投入：计划取日历接口的周汇总，实际按执行记录的服务端时间归入所在周。 */
export function toV2WeekSeries(weeks: CalendarWeekDto[], logs: V2ExecutionLogItem[], today: string): V2WeekPoint[] {
  return weeks.map((week) => {
    const actualMinutes = logs
      .filter((log) => {
        const date = isoDate(log.recordedAtIso);
        return date !== null && date >= week.weekStart && date <= week.weekEnd;
      })
      .reduce((sum, log) => sum + log.actualMinutes, 0);
    return {
      label: week.weekStart.slice(5).replace('-', '/'),
      plannedMinutes: week.plannedMinutes,
      actualMinutes: week.weekStart > today ? null : actualMinutes,
    };
  });
}

/** 本周（周一为起点）每日执行投入，单位分钟，下标 0 为周一。 */
export function toV2DailyMinutes(logs: V2ExecutionLogItem[], weekStart: string): number[] {
  const daily = Array.from({ length: 7 }, () => 0);
  for (const log of logs) {
    const date = isoDate(log.recordedAtIso);
    if (!date) continue;
    const offset = daysBetween(weekStart, date);
    if (offset >= 0 && offset < 7) daily[offset] += log.actualMinutes;
  }
  return daily;
}

/**
 * 方案视图模型：只保留任务级的新增与调整，阶段保留和「保持不变」不算变更。
 * `id` 形如 `{proposalId}:{原始下标}`，移除建议时据此找回对应命令。
 */
export function toV2Proposal(
  dto: ProposalDto,
  options: { weeklyCapacityMinutes: number; weekPlannedMinutes: number },
): V2ProposalItem {
  const diffs: V2ProposalDiffItem[] = [];
  dto.diffs.forEach((diff: DiffDto, index) => {
    // 阶段与「保持不变」不算变更；删除命令后端不接受确认，不展示为可应用项
    if (diff.entityType !== 'TASK' || diff.operation === 'KEEP' || diff.operation === 'DELETE') return;
    const minutes = numberField(diff.after, 'plannedMinutes') ?? numberField(diff.before, 'plannedMinutes') ?? 0;
    diffs.push({
      id: `${dto.proposalId}:${index}`,
      operation: diff.operation,
      entityLabel: DIFF_LABEL[diff.operation] ?? diff.operation,
      title: textField(diff.after, 'title') || textField(diff.before, 'title'),
      targetTaskId: diff.targetId ?? undefined,
      stageTitle: undefined,
      newDueDate: textField(diff.after, 'dueDate') || undefined,
      beforeSummary: snapshotText(diff.before),
      afterSummary: snapshotText(diff.after),
      reason: diff.reason ?? '',
      plannedMinutes: minutes,
      removable: diff.operation === 'CREATE',
    });
  });
  return {
    id: dto.proposalId,
    goalId: dto.goalId,
    revision: dto.proposalRevision,
    sourceVersion: dto.sourceVersion,
    status: dto.status,
    summary: dto.summary ?? '',
    weekLabel: '',
    weeklyPlannedMinutes: options.weekPlannedMinutes,
    weeklyCapacityMinutes: options.weeklyCapacityMinutes,
    providerLabel: '规划助手',
    diffs,
    isStale: dto.isStale,
  };
}

/**
 * 目标下没有方案时使用的空对象：状态为已拒绝、无差异，各视图据此不展示待审界面。
 * 周负荷仍填入真实值（来自日历接口的本周计划），避免显示成 0。
 */
export function emptyProposalFor(
  goalId: string,
  options: { weeklyPlannedMinutes: number; weeklyCapacityMinutes: number } = {
    weeklyPlannedMinutes: 0,
    weeklyCapacityMinutes: 0,
  },
): V2ProposalItem {
  return {
    id: '',
    goalId,
    revision: 0,
    sourceVersion: '',
    status: 'REJECTED',
    summary: '',
    weekLabel: '',
    weeklyPlannedMinutes: options.weeklyPlannedMinutes,
    weeklyCapacityMinutes: options.weeklyCapacityMinutes,
    providerLabel: '',
    diffs: [],
  };
}
