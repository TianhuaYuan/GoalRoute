import { Button, Descriptions, Flex, Spin, Typography } from 'antd';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { GoalProgressSummary } from '../components/GoalProgressSummary';
import { PageContainer } from '../components/PageContainer';
import { useDemoStore } from '../store';
import type { GoalStats } from '../types';

export function GoalDetailPage() {
  const { goalId = '' } = useParams();
  const navigate = useNavigate();
  const { state, loading, mode, getStats } = useDemoStore();
  const real = mode === 'api';
  const goal = state.goals.find((item) => item.goalId === goalId);
  const [stats, setStats] = useState<GoalStats | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);

  useEffect(() => {
    if (!goalId) return;
    let cancelled = false;
    setStatsError(null);
    getStats(goalId)
      .then((data) => {
        if (!cancelled) setStats(data);
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setStats(null);
          setStatsError(caught instanceof Error ? caught.message : String(caught));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [goalId, getStats]);

  if (loading) {
    return (
      <PageContainer title="正在读取目标" breadcrumb={[{ title: '目标列表' }]}>
        <Spin description="正在读取目标详情" />
      </PageContainer>
    );
  }

  if (!goal) {
    return (
      <PageContainer title="没有这个目标" breadcrumb={[{ title: '目标列表' }]}>
        <Typography.Paragraph>
          {real ? '当前登录账号下没有这个目标，或目标已被移除。' : '当前演示用户下没有这个目标。'}
        </Typography.Paragraph>
        <Button type="primary" onClick={() => navigate('/goals')}>
          返回目标列表
        </Button>
      </PageContainer>
    );
  }

  const tasks = state.tasks.filter((task) => task.goalId === goal.goalId);
  const logs = state.logs.filter((log) => log.goalId === goal.goalId);
  const pending = state.proposals.some(
    (proposal) => proposal.goalId === goal.goalId && proposal.status === 'PENDING_REVIEW',
  );

  const primary = pending
    ? { label: '查看待审方案', to: `/goals/${goal.goalId}/planning` }
    : tasks.length > 0
      ? { label: '记录执行', to: `/goals/${goal.goalId}/execution` }
      : { label: '查看方案', to: `/goals/${goal.goalId}/planning` };

  const secondary = [
    { label: '阶段任务', to: `/goals/${goal.goalId}/tasks` },
    { label: '执行记录', to: `/goals/${goal.goalId}/execution` },
    { label: '方案预览', to: `/goals/${goal.goalId}/planning` },
    { label: '日历联动', to: `/goals/${goal.goalId}/calendar` },
  ].filter((item) => item.to !== primary.to);

  return (
    <PageContainer
      title={goal.title}
      breadcrumb={[{ title: <Link to="/goals">目标列表</Link> }, { title: goal.title }]}
      extra={
        <Button type="primary" onClick={() => navigate(primary.to)}>
          {primary.label}
        </Button>
      }
    >
      <GoalProgressSummary goal={goal} tasks={tasks} logs={logs} stats={stats} />
      {statsError ? (
        <Typography.Paragraph type="danger" style={{ marginTop: 12 }}>
          统计接口读取失败：{statsError}
        </Typography.Paragraph>
      ) : null}
      <Typography.Paragraph type="secondary" style={{ marginTop: 12 }}>
        {pending
          ? '方案预览里有待审建议。这里的进度摘要不含那些尚未生效的阶段和任务。'
          : '进度摘要、任务列表、日历与任务详情读取同一份已确认数据。'}
      </Typography.Paragraph>
      <Descriptions column={1} style={{ marginTop: 8 }} bordered size="small">
        <Descriptions.Item label="归属">{goal.ownerLabel}</Descriptions.Item>
        <Descriptions.Item label="分类">{goal.category}</Descriptions.Item>
        <Descriptions.Item label={real ? '优先级' : '优先级（演示）'}>{goal.priority}</Descriptions.Item>
        <Descriptions.Item label="截止日">{goal.dueDate || '未设置'}</Descriptions.Item>
        <Descriptions.Item label="每周可投入（分钟）">{goal.weeklyAvailableMinutes}</Descriptions.Item>
        <Descriptions.Item label="完成标准">{goal.completionCriteria}</Descriptions.Item>
      </Descriptions>
      <Flex gap={8} wrap style={{ marginTop: 16 }}>
        {secondary.map((item) => (
          <Button key={item.to} onClick={() => navigate(item.to)}>
            {item.label}
          </Button>
        ))}
      </Flex>
    </PageContainer>
  );
}
