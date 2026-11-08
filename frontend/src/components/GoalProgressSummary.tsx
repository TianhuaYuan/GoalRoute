import type { ExecutionLog, Goal, GoalStats, Task, TaskStatus } from '../types';
import { Button } from './ui/button';

interface GoalProgressSummaryProps {
  goal: Goal;
  tasks: Task[];
  logs: ExecutionLog[];
  stats?: GoalStats | null;
  statsError?: string | null;
  statsLoading?: boolean;
  onRetryStats?: () => void;
}

const STATUS_ORDER: TaskStatus[] = ['TODO', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED'];
const STATUS_LABEL: Record<TaskStatus, string> = {
  TODO: '待办',
  IN_PROGRESS: '进行中',
  BLOCKED: '受阻',
  COMPLETED: '已完成',
};
const STATUS_FILL: Record<TaskStatus, string> = {
  TODO: 'bg-[var(--gr-status-todo)]',
  IN_PROGRESS: 'bg-[var(--gr-status-in-progress)]',
  BLOCKED: 'bg-[var(--gr-status-blocked)]',
  COMPLETED: 'bg-[var(--gr-status-completed)]',
};

/**
 * 目标详情摘要 band：左侧完成率 + 进度条，右侧三列事实（计划 / 实际 / 逾期）。
 * 数值全部来自 stats（缺失时用同一份本地任务兜底），不做装饰性图表。
 */
export function GoalProgressSummary({
  tasks,
  logs,
  stats,
  statsError,
  statsLoading,
  onRetryStats,
}: GoalProgressSummaryProps) {
  const completed = stats?.completedTasks ?? tasks.filter((task) => task.status === 'COMPLETED').length;
  const planned = stats?.plannedMinutes ?? tasks.reduce((sum, task) => sum + task.plannedMinutes, 0);
  const actual = stats?.actualMinutes ?? logs.reduce((sum, log) => sum + log.actualMinutes, 0);
  const total = stats?.totalTasks ?? tasks.length;
  const completionRate = stats?.completionRate ?? (total === 0 ? null : completed / total);
  const percent = completionRate === null ? 0 : Math.round(completionRate * 100);
  const hasLogs = stats ? stats.plannedActualDifference !== null : logs.length > 0;
  const overdue = stats?.overdueTasks ?? 0;
  const loading = Boolean(statsLoading && !stats);
  const remaining = Math.max(total - completed, 0);

  const counts = STATUS_ORDER.reduce<Record<TaskStatus, number>>(
    (accumulator, status) => {
      accumulator[status] = stats
        ? stats.statusCounts[status]
        : tasks.filter((task) => task.status === status).length;
      return accumulator;
    },
    { TODO: 0, IN_PROGRESS: 0, BLOCKED: 0, COMPLETED: 0 },
  );

  return (
    <section aria-label="进度摘要" aria-busy={loading} className="flex flex-col gap-3">
      <div className="grid gap-6 rounded-lg border border-[var(--gr-hairline)] bg-[var(--gr-surface)] p-6 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] sm:gap-8">
        <div className="min-w-0">
          <p className="m-0 text-xs text-[var(--gr-muted)]">完成率</p>
          <p className="m-0 mt-1 font-mono text-[34px] leading-none font-semibold text-[var(--gr-ink)] tabular-nums">
            {completionRate === null ? '—' : `${percent}%`}
          </p>
          <div
            className="mt-4 h-1.5 w-full overflow-hidden rounded-[2px] bg-[var(--gr-hairline)]"
            role="progressbar"
            aria-valuenow={percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`完成率 ${percent}%`}
          >
            <div
              className="h-full bg-[var(--gr-accent)] transition-[width] duration-200 ease-out"
              style={{ width: `${percent}%` }}
            />
          </div>
          {total === 0 ? (
            <p className="m-0 mt-3 text-sm text-[var(--gr-slate)]">还没有已确认的任务。</p>
          ) : (
            <p className="m-0 mt-3 text-sm text-[var(--gr-slate)] tabular-nums">
              {`已完成 ${completed} / 共 ${total} 项`}
              <span className="mx-2 text-[var(--gr-rule)]">·</span>
              还差 {remaining} 项
            </p>
          )}
          {total > 0 ? (
            <ul className="m-0 mt-3 flex flex-wrap gap-x-4 gap-y-1 p-0 list-none">
              {STATUS_ORDER.map((status) =>
                counts[status] === 0 ? null : (
                  <li
                    key={status}
                    className="flex items-baseline gap-1.5 text-xs text-[var(--gr-slate)]"
                  >
                    <span
                      aria-hidden="true"
                      className={`inline-block size-1.5 translate-y-[-1px] rounded-[1px] ${STATUS_FILL[status]}`}
                    />
                    {STATUS_LABEL[status]}
                    <span className="font-mono font-medium text-[var(--gr-ink)] tabular-nums">
                      {counts[status]}
                    </span>
                  </li>
                ),
              )}
            </ul>
          ) : null}
        </div>

        <dl className="m-0 grid grid-cols-3 self-start border-t border-[var(--gr-hairline)] pt-4 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-8">
          {[
            { label: '计划分钟', value: `${planned}` },
            { label: '实际分钟', value: hasLogs ? `${actual}` : '—' },
            { label: '逾期任务', value: `${overdue}` },
          ].map((fact, index) => (
            <div
              key={fact.label}
              className={`min-w-0 ${index === 0 ? '' : 'border-l border-[var(--gr-hairline)] pl-4'} ${
                index === 2 ? '' : 'pr-2'
              }`}
            >
              <dt className="text-xs text-[var(--gr-muted)]">{fact.label}</dt>
              <dd className="m-0 mt-2 font-mono text-2xl leading-none font-semibold text-[var(--gr-ink)] tabular-nums">
                {fact.value}
              </dd>
            </div>
          ))}
        </dl>
      </div>

      {statsError ? (
        <div role="alert" className="border-l-2 border-l-[var(--gr-amber)] bg-[var(--gr-amber-bg)] px-4 py-3">
          <p className="m-0 text-sm font-medium text-[var(--gr-amber)]">
            统计读取失败，显示的是本地计数
          </p>
          <p className="mt-1 mb-3 text-xs text-[var(--gr-slate)]">{statsError}。</p>
          {onRetryStats ? (
            <Button size="sm" variant="outline" onClick={onRetryStats}>
              重试
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
