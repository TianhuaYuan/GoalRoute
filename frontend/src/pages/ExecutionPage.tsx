import { Alert, App, Button, Flex, Spin, Table, Typography } from 'antd';
import type { TableColumnsType } from 'antd';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ExecutionLogForm } from '../components/ExecutionLogForm';
import { PageContainer } from '../components/PageContainer';
import { createId, tasksForGoal } from '../mock/engine';
import { useDemoStore } from '../store';
import type { ExecutionLog } from '../types';

export function ExecutionPage() {
  const { goalId = '' } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { message } = App.useApp();
  const { state, addLog, mode, loading } = useDemoStore();
  const real = mode === 'api';
  const goal = state.goals.find((item) => item.goalId === goalId);
  const taskId = searchParams.get('taskId') ?? undefined;

  if (loading) {
    return (
      <PageContainer title="正在读取目标" breadcrumb={[{ title: '目标列表' }]}>
        <Spin description="正在读取目标" />
      </PageContainer>
    );
  }

  if (!goal) {
    return (
      <PageContainer title="没有这个目标" breadcrumb={[{ title: '目标列表' }]}>
        <Typography.Paragraph>当前演示用户下没有这个目标。</Typography.Paragraph>
      </PageContainer>
    );
  }

  const tasks = tasksForGoal(state.tasks, state.stages, goal.goalId);
  const knownTask = taskId ? tasks.some((task) => task.taskId === taskId) : true;
  const logs = state.logs.filter((log) => log.goalId === goal.goalId);
  const taskTitle = new Map(tasks.map((task) => [task.taskId, task.title]));

  const columns: TableColumnsType<ExecutionLog> = [
    {
      title: '任务',
      dataIndex: 'taskId',
      render: (id: string) => taskTitle.get(id) ?? id,
    },
    { title: '记下的是', dataIndex: 'outcome', width: 120 },
    { title: '内容', dataIndex: 'note' },
    { title: '实际分钟', dataIndex: 'actualMinutes', width: 110 },
    {
      title: '记录时间',
      dataIndex: 'recordedAt',
      width: 180,
      render: (value: string) => (value ? value.replace('T', ' ').slice(0, 16) : '—'),
    },
  ];

  return (
    <PageContainer
      title="执行记录"
      breadcrumb={[
        { title: <Link to="/goals">目标列表</Link> },
        { title: <Link to={`/goals/${goal.goalId}`}>{goal.title}</Link> },
        { title: '执行记录' },
      ]}
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        title={real ? '真实接口模式下执行记录尚未对接' : '记录时间以你填写的为准。系统不验证现实中的学习成果。'}
        description={
          real
            ? '本机后端没有执行记录写入与查询接口；此页只读展示目标与任务，不产生任何写入。'
            : undefined
        }
      />
      {!knownTask ? (
        <Alert type="warning" showIcon style={{ marginBottom: 16 }} title="地址里的 taskId 不是本目标的已确认任务。" />
      ) : null}
      {real ? (
        <Typography.Paragraph type="secondary">执行记录功能在当前接口范围内不可用。</Typography.Paragraph>
      ) : tasks.length === 0 ? (
        <Typography.Paragraph>还没有已确认的任务，暂时不能追加执行记录。</Typography.Paragraph>
      ) : (
        <ExecutionLogForm
          tasks={tasks}
          initialTaskId={knownTask ? taskId : undefined}
          onSubmit={(values) => {
            void addLog({
              logId: createId('log'),
              goalId: goal.goalId,
              taskId: values.taskId,
              actualMinutes: values.actualMinutes,
              outcome: values.outcome,
              note: values.note,
              recordedAt: values.recordedAt,
            }).then((result) => {
              if (result.ok) message.success(result.message);
              else message.error(result.message);
            });
          }}
        />
      )}
      <Typography.Title level={4}>本目标的执行记录</Typography.Title>
      <Table<ExecutionLog>
        rowKey="logId"
        columns={columns}
        dataSource={logs}
        scroll={{ x: 760 }}
        pagination={false}
        locale={{ emptyText: '还没有执行记录' }}
      />
      <Flex gap={8} wrap style={{ marginTop: 16 }}>
        <Button onClick={() => navigate(`/goals/${goal.goalId}/tasks`)}>回到阶段任务</Button>
        <Button onClick={() => navigate(`/goals/${goal.goalId}/calendar`)}>看日历联动</Button>
      </Flex>
    </PageContainer>
  );
}
