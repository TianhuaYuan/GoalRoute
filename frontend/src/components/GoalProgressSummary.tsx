import { Card, Progress, Typography } from 'antd';
import type { ExecutionLog, Goal, Task } from '../types';

interface GoalProgressSummaryProps {
  goal: Goal;
  tasks: Task[];
  logs: ExecutionLog[];
}

export function GoalProgressSummary({ goal, tasks, logs }: GoalProgressSummaryProps) {
  const completed = tasks.filter((task) => task.status === 'COMPLETED').length;
  const planned = tasks.reduce((sum, task) => sum + task.plannedMinutes, 0);
  const actual = logs.reduce((sum, log) => sum + log.actualMinutes, 0);
  const percent = tasks.length === 0 ? 0 : Math.round((completed / tasks.length) * 100);

  return (
    <Card>
      <Typography.Title level={4} style={{ marginTop: 0 }}>
        进度摘要
      </Typography.Title>
      <Typography.Paragraph type="secondary" style={{ marginBottom: 8 }}>
        演示占位，公式未批准。这里只读取本目标已确认的任务和执行记录，待审建议不计入。
      </Typography.Paragraph>
      {tasks.length === 0 ? (
        <Typography.Paragraph style={{ marginBottom: 0 }}>还没有已确认的任务。</Typography.Paragraph>
      ) : (
        <>
          <Progress percent={percent} />
          <Typography.Paragraph style={{ marginBottom: 0 }}>
            已确认任务 {tasks.length} 项，其中已完成 {completed} 项。预计投入合计 {planned} 分钟，执行记录合计 {actual}{' '}
            分钟。每周可投入 {goal.weeklyAvailableMinutes} 分钟，这是创建目标时填写的数，不是排期公式。完成项占比只作演示占位。
          </Typography.Paragraph>
        </>
      )}
    </Card>
  );
}
