import { Alert, App, Button, Select, Spin, Table, Tag, Typography } from 'antd';
import type { TableColumnsType } from 'antd';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { PageContainer } from '../components/PageContainer';
import { TASK_STATUS_LABEL } from '../labels';
import { stagesForGoal, tasksForGoal } from '../mock/engine';
import { useDemoStore } from '../store';
import type { GoalCalendar, Task, TaskStatus } from '../types';

const STATUS_OPTIONS: TaskStatus[] = ['TODO', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED'];

export function TasksPage() {
  const { goalId = '' } = useParams();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const { state, setTaskStatus, mode, loading, getCalendar } = useDemoStore();
  const real = mode === 'api';
  const goal = state.goals.find((item) => item.goalId === goalId);
  const [calendar, setCalendar] = useState<GoalCalendar | null>(null);
  const [calendarError, setCalendarError] = useState<string | null>(null);

  useEffect(() => {
    if (!goalId) return;
    let cancelled = false;
    setCalendar(null);
    setCalendarError(null);
    getCalendar(goalId)
      .then((data) => {
        if (!cancelled) setCalendar(data);
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setCalendar(null);
          setCalendarError(caught instanceof Error ? caught.message : String(caught));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [goalId, getCalendar]);

  if (loading) {
    return (
      <PageContainer title="正在读取任务" breadcrumb={[{ title: '目标列表' }]}>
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
  const calendarEvent = new Map((calendar?.events ?? []).map((event) => [event.taskId, event]));
  const overdueCount = tasks.filter((task) => calendarEvent.get(task.taskId)?.isOverdue).length;
  const dueSoonCount = tasks.filter((task) => calendarEvent.get(task.taskId)?.isDueSoon).length;
  const blockedCount = tasks.filter((task) => task.status === 'BLOCKED').length;

  const columns: TableColumnsType<Task> = [
    {
      title: '阶段',
      dataIndex: 'stageId',
      width: 220,
      render: (stageId: string) => stageTitle.get(stageId) ?? stageId,
    },
    { title: '任务', dataIndex: 'title' },
    {
      title: '状态',
      dataIndex: 'status',
      width: 150,
      render: (status: TaskStatus, task) => (
        <Select
          value={status}
          style={{ width: 120 }}
          aria-label={`${task.title}的状态`}
          options={STATUS_OPTIONS.map((item) => ({ value: item, label: TASK_STATUS_LABEL[item] }))}
          onChange={(next: TaskStatus) => {
            void setTaskStatus(task.taskId, next).then((result) => {
              if (result.ok) message.success(result.message);
              else message.error(result.message);
            });
          }}
        />
      ),
    },
    { title: '期限', dataIndex: 'dueDate', width: 120, render: (value: string | null) => value ?? '无' },
    {
      title: '优先级（演示）',
      dataIndex: 'priority',
      width: 140,
      render: (value: string) => <Tag>{value}</Tag>,
    },
    { title: '预计分钟', dataIndex: 'plannedMinutes', width: 110 },
    { title: '完成条件', dataIndex: 'completionCriteria' },
    {
      title: '提醒',
      key: 'reminder',
      width: 130,
      render: (_, task) => {
        if (task.status === 'BLOCKED') return <Tag color="warning">受阻</Tag>;
        const event = calendarEvent.get(task.taskId);
        if (!event) return <Typography.Text type="secondary">—</Typography.Text>;
        if (event.isOverdue) return <Tag color="error">已逾期</Tag>;
        if (event.isDueSoon) return <Tag color="warning">即将到期</Tag>;
        return <Typography.Text type="secondary">—</Typography.Text>;
      },
    },
    {
      title: '操作',
      key: 'action',
      width: 110,
      render: (_, task) => (
        <Button type="link" onClick={() => navigate(`/goals/${goal.goalId}/execution?taskId=${task.taskId}`)}>
          记一笔
        </Button>
      ),
    },
  ];

  return (
    <PageContainer
      title="阶段任务"
      breadcrumb={[
        { title: <Link to="/goals">目标列表</Link> },
        { title: <Link to={`/goals/${goal.goalId}`}>{goal.title}</Link> },
        { title: '阶段任务' },
      ]}
      extra={
        <Button type="primary" onClick={() => navigate(`/goals/${goal.goalId}/execution`)} disabled={tasks.length === 0}>
          记录执行
        </Button>
      }
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        title={
          real
            ? '任务来自正式接口；状态修改会写入本地开发库并推进目标来源版本。'
            : '任务列表、看板与日历共用同一份已确认任务；看板页安排在 11-13 之后。'
        }
        description={
          real
            ? '本页只显示已确认的阶段和任务。状态变更按已批准矩阵校验；来源版本过期返回 409 SOURCE_VERSION_CONFLICT，非法转换返回 422。'
            : '本页只显示已确认的阶段和任务，待审方案里的新增或修改不会出现在表中。本节点用列表和日历验证同一份任务数据，不额外做看板页。'
        }
      />
      {tasks.length > 0 && calendar && overdueCount + dueSoonCount + blockedCount > 0 ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          title={`提醒：${overdueCount} 项已逾期，${dueSoonCount} 项即将到期（阈值 ${calendar.dueSoonDays} 天），${blockedCount} 项受阻。`}
          description="提醒只来自本目标的已确认任务与期限，不做后台主动推送；同一任务同时逾期和受阻时会在两处分别计入。"
        />
      ) : null}
      {calendarError ? (
        <Typography.Paragraph type="secondary">
          提醒读取失败：{calendarError}（任务表仍按已确认任务显示，不补造提醒标记）。
        </Typography.Paragraph>
      ) : null}
      {tasks.length === 0 ? (
        <Typography.Paragraph>
          {real
            ? '还没有已确认的任务。若方案预览中有待审建议，需要先确认应用。'
            : '还没有已确认的任务。若方案预览中有待审建议，需要先做原型模拟确认。'}
        </Typography.Paragraph>
      ) : null}
      <Table<Task>
        rowKey="taskId"
        columns={columns}
        dataSource={tasks}
        scroll={{ x: 1100 }}
        pagination={false}
        locale={{ emptyText: '还没有已确认的任务' }}
      />
    </PageContainer>
  );
}
