import { Card, Progress, Tag, Typography } from 'antd';
import type { ExecutionLog, Goal, GoalStats, Task } from '../types';

interface GoalProgressSummaryProps {
  goal: Goal;
  tasks: Task[];
  logs: ExecutionLog[];
  /** 后端 `/goals/{goalId}/stats` 的 U-12 口径；未到达前先用同一份本地数据兜底。 */
  stats?: GoalStats | null;
}

export function GoalProgressSummary({ goal, tasks, logs, stats }: GoalProgressSummaryProps) {
  const completed = stats?.completedTasks ?? tasks.filter((task) => task.status === 'COMPLETED').length;
  const planned = stats?.plannedMinutes ?? tasks.reduce((sum, task) => sum + task.plannedMinutes, 0);
  const actual = stats?.actualMinutes ?? logs.reduce((sum, log) => sum + log.actualMinutes, 0);
  const total = stats?.totalTasks ?? tasks.length;
  const completionRate = stats?.completionRate ?? (total === 0 ? null : completed / total);
  const percent = completionRate === null ? 0 : Math.round(completionRate * 100);
  const difference = stats?.plannedActualDifference ?? null;
  const overdue = stats?.overdueTasks ?? 0;

  return (
    <Card>
      <Typography.Title level={4} style={{ marginTop: 0 }}>
        进度摘要
      </Typography.Title>
      <Typography.Paragraph type="secondary" style={{ marginBottom: 8 }}>
        {stats ? `U-12 口径，读取 /goals/${goal.goalId}/stats（来源版本 ${stats.sourceVersion}）。` : 'U-12 口径，正在读取统计接口…'}
        只统计本目标已确认的任务与执行记录，待审建议不计入。
      </Typography.Paragraph>
      {total === 0 ? (
        <Typography.Paragraph style={{ marginBottom: 0 }}>还没有已确认的任务。</Typography.Paragraph>
      ) : (
        <>
          <Progress percent={percent} />
          <Typography.Paragraph style={{ marginBottom: 8 }}>
            已确认任务 {total} 项，其中已完成 {completed} 项。完成率{' '}
            {completionRate === null ? '—（无任务）' : `${percent}%`}。预计投入合计 {planned} 分钟，执行记录合计{' '}
            {actual} 分钟
            {difference === null ? '；尚无执行记录，计划与实际差为 —。' : `；计划与实际差 ${difference} 分钟。`}
          </Typography.Paragraph>
          <Tag color={overdue > 0 ? 'red' : 'default'}>逾期任务 {overdue} 项</Tag>
          <Tag>每周可投入 {goal.weeklyAvailableMinutes} 分钟</Tag>
        </>
      )}
    </Card>
  );
}
