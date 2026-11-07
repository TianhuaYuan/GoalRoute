import { Alert, Button } from 'antd';
import type { ExecutionLog, Goal, GoalStats, Task } from '../types';

interface GoalProgressSummaryProps {
  goal: Goal;
  tasks: Task[];
  logs: ExecutionLog[];
  /** 后端 `/goals/{goalId}/stats` 的 U-12 口径；未到达前先用同一份本地数据兜底。 */
  stats?: GoalStats | null;
  statsError?: string | null;
  statsLoading?: boolean;
  onRetryStats?: () => void;
}

/**
 * 目标详情摘要区：5/8 完成率单锚点 + 3/8 三行事实。
 * R1 修订要求不做四张等权指标卡、不包卡片外壳；分区只用号 / 字重 / 色彩与 1px hairline。
 */
export function GoalProgressSummary({
  goal,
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

  return (
    <section className="detail-summary" aria-label="进度摘要" aria-busy={loading}>
      <div className="detail-summary__grid">
        <div className="detail-summary__anchor">
          <p className="dash-anchor__label">完成率</p>
          {loading ? (
            <span className="detail-anchor__skeleton" aria-hidden="true" />
          ) : (
            <p className="dash-anchor__value tabular-nums">
              {completionRate === null ? '—' : `${percent}%`}
            </p>
          )}
          {total === 0 ? (
            <p className="detail-summary__empty">还没有已确认的任务。</p>
          ) : (
            <>
              <div
                className="dash-meter"
                role="progressbar"
                aria-label="完成率"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
              >
                <div className="dash-meter__fill" style={{ width: `${percent}%` }} />
              </div>
              <p className="detail-summary__counts">
                已完成 {completed} / 共 {total} 项
              </p>
            </>
          )}
        </div>
        <div className="detail-summary__side">
          <dl className="detail-side-facts">
            <div className="detail-side-fact">
              <dt>计划分钟</dt>
              <dd className="tabular-nums">{planned} 分钟</dd>
            </div>
            <div className="detail-side-fact">
              <dt>实际分钟</dt>
              <dd className="tabular-nums">{hasLogs ? `${actual} 分钟` : '—'}</dd>
            </div>
            <div className="detail-side-fact">
              <dt>逾期任务</dt>
              <dd className="tabular-nums">{overdue} 项</dd>
            </div>
          </dl>
        </div>
      </div>
      {statsError ? (
        <Alert
          className="detail-summary__alert"
          type="warning"
          showIcon
          message="统计读取失败，显示的是本地计数"
          description={`${statsError}。可重试读取 /goals/${goal.goalId}/stats。`}
          action={
            onRetryStats ? (
              <Button size="small" onClick={onRetryStats}>
                重试
              </Button>
            ) : null
          }
        />
      ) : null}
      <p className="dash-note">
        {stats
          ? `U-12 口径，读取 /goals/${goal.goalId}/stats（来源版本 ${stats.sourceVersion}）。`
          : statsError
            ? 'U-12 口径接口暂不可用，以上为本地已确认任务计数。'
            : 'U-12 口径，正在读取统计接口…'}
        只统计本目标已确认的任务与执行记录，待审建议不计入；每周可投入 {goal.weeklyAvailableMinutes} 分钟。
      </p>
    </section>
  );
}
