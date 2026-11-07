import { Alert, App, Button, Card, Empty, Flex, Select, Spin, Tag, Typography, theme } from 'antd';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { PageContainer } from '../components/PageContainer';
import { TASK_STATUS_LABEL } from '../labels';
import { stagesForGoal, tasksForGoal } from '../mock/engine';
import { useDemoStore } from '../store';
import type { Task, TaskStatus } from '../types';

const COLUMNS: TaskStatus[] = ['TODO', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED'];

const COLUMN_HINT: Record<TaskStatus, string> = {
  TODO: '尚未开始',
  IN_PROGRESS: '正在推进',
  BLOCKED: '需要处理阻塞',
  COMPLETED: '已记录完成',
};

export function BoardPage() {
  const { goalId = '' } = useParams();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const { state, setTaskStatus, loading } = useDemoStore();
  const { token } = theme.useToken();
  const [savingTaskId, setSavingTaskId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<TaskStatus | null>(null);

  const goal = state.goals.find((item) => item.goalId === goalId);

  if (loading) {
    return (
      <PageContainer title="正在读取看板" breadcrumb={[{ title: '目标列表' }]}>
        <Spin description="正在读取任务" />
      </PageContainer>
    );
  }

  if (!goal) {
    return (
      <PageContainer title="没有这个目标" breadcrumb={[{ title: '目标列表' }]}>
        <Button type="primary" onClick={() => navigate('/goals')}>
          返回目标列表
        </Button>
      </PageContainer>
    );
  }

  const stages = stagesForGoal(state.stages, goal.goalId);
  const tasks = tasksForGoal(state.tasks, state.stages, goal.goalId);
  const stageTitle = new Map(stages.map((stage) => [stage.stageId, stage.title]));
  const byStatus = COLUMNS.reduce<Record<TaskStatus, Task[]>>(
    (groups, status) => {
      groups[status] = tasks.filter((task) => task.status === status);
      return groups;
    },
    { TODO: [], IN_PROGRESS: [], BLOCKED: [], COMPLETED: [] },
  );

  async function move(task: Task, next: TaskStatus) {
    if (next === task.status || savingTaskId === task.taskId) return;
    setSavingTaskId(task.taskId);
    const result = await setTaskStatus(task.taskId, next);
    setSavingTaskId(null);
    if (result.ok) message.success(result.message);
    else message.error(result.message);
  }

  return (
    <PageContainer
      title="任务看板"
      breadcrumb={[
        { title: <Link to="/goals">目标列表</Link> },
        { title: <Link to={`/goals/${goal.goalId}`}>{goal.title}</Link> },
        { title: '任务看板' },
      ]}
      extra={
        <Flex gap={8}>
          <Button onClick={() => navigate(`/goals/${goal.goalId}/tasks`)}>任务列表</Button>
          <Button type="primary" onClick={() => navigate(`/goals/${goal.goalId}/execution`)} disabled={tasks.length === 0}>
            记录执行
          </Button>
        </Flex>
      }
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        title="看板、任务列表与日历读取同一份已确认任务。待审方案不会提前出现在看板。"
        description="把卡片拖到另一列，或直接改卡片上的状态下拉框，都会走同一个状态变更接口；失败时卡片留在原列并提示原因。"
      />

      {tasks.length === 0 ? (
        <Empty description="还没有已确认任务；先在「方案预览」确认初始计划，再来推进看板。">
          <Button type="primary" onClick={() => navigate(`/goals/${goal.goalId}/planning`)}>
            去方案预览
          </Button>
        </Empty>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, minmax(230px, 1fr))',
            gap: 12,
            overflowX: 'auto',
            paddingBottom: 8,
          }}
        >
          {COLUMNS.map((status) => (
            <section
              key={status}
              aria-label={`${TASK_STATUS_LABEL[status]}列，共 ${byStatus[status].length} 项`}
              onDragOver={(event) => {
                event.preventDefault();
                setDragOver(status);
              }}
              onDragLeave={() => setDragOver((current) => (current === status ? null : current))}
              onDrop={(event) => {
                event.preventDefault();
                setDragOver(null);
                const taskId = event.dataTransfer.getData('text/plain');
                const task = tasks.find((item) => item.taskId === taskId);
                if (task) void move(task, status);
              }}
              style={{
                background: dragOver === status ? token.colorPrimaryBg : token.colorFillQuaternary,
                border: `1px solid ${dragOver === status ? token.colorPrimaryBorder : token.colorBorderSecondary}`,
                borderRadius: token.borderRadiusLG,
                padding: 10,
                minHeight: 320,
                transition: 'background-color 120ms ease, border-color 120ms ease',
              }}
            >
              <Flex justify="space-between" align="center" style={{ padding: '2px 4px 10px' }}>
                <Typography.Text strong>{TASK_STATUS_LABEL[status]}</Typography.Text>
                <Tag style={{ marginInlineEnd: 0 }}>{byStatus[status].length}</Tag>
              </Flex>
              <Typography.Text type="secondary" style={{ display: 'block', padding: '0 4px 10px', fontSize: 12 }}>
                {COLUMN_HINT[status]}
              </Typography.Text>
              <Flex vertical gap={8}>
                {byStatus[status].length === 0 ? (
                  <Typography.Text type="secondary" style={{ padding: 8, fontSize: 12 }}>
                    把卡片拖到这里，或从其他列改状态。
                  </Typography.Text>
                ) : null}
                {byStatus[status].map((task) => (
                  <Card
                    key={task.taskId}
                    size="small"
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.setData('text/plain', task.taskId);
                      event.dataTransfer.effectAllowed = 'move';
                    }}
                    style={{
                      cursor: 'grab',
                      borderTop: `3px solid ${
                        status === 'COMPLETED'
                          ? token.colorSuccess
                          : status === 'BLOCKED'
                            ? token.colorError
                            : status === 'IN_PROGRESS'
                              ? token.colorWarning
                              : token.colorPrimary
                      }`,
                    }}
                  >
                    <Typography.Text strong style={{ display: 'block', marginBottom: 6 }}>
                      {task.title}
                    </Typography.Text>
                    <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
                      {stageTitle.get(task.stageId) ?? task.stageId}
                    </Typography.Text>
                    <Flex gap={6} wrap style={{ margin: '8px 0' }}>
                      <Tag>{task.priority}</Tag>
                      <Tag>{task.plannedMinutes} 分钟</Tag>
                      <Tag>{task.dueDate ?? '无期限'}</Tag>
                    </Flex>
                    <Select<TaskStatus>
                      size="small"
                      style={{ width: '100%' }}
                      aria-label={`${task.title}的状态`}
                      value={task.status}
                      loading={savingTaskId === task.taskId}
                      disabled={savingTaskId === task.taskId}
                      options={COLUMNS.map((item) => ({ value: item, label: TASK_STATUS_LABEL[item] }))}
                      onChange={(next) => void move(task, next)}
                    />
                  </Card>
                ))}
              </Flex>
            </section>
          ))}
        </div>
      )}
    </PageContainer>
  );
}
