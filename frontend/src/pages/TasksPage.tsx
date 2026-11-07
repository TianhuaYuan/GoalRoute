import {
  Alert,
  App,
  Button,
  DatePicker,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Typography,
} from 'antd';
import type { TableColumnsType } from 'antd';
import dayjs from 'dayjs';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { DataTable } from '../components/DataTable';
import { DelayedSkeleton } from '../components/DelayedSkeleton';
import { EmptyState } from '../components/EmptyState';
import { PageContainer } from '../components/PageContainer';
import { PriorityTag, StatusTag } from '../components/StatusTag';
import { TaskViewSwitch, useRestoreTaskViewScroll } from '../components/TaskViewSwitch';
import { TASK_STATUS_LABEL } from '../labels';
import { stagesForGoal, tasksForGoal } from '../mock/engine';
import { useDemoStore } from '../store';
import type { GoalCalendar, PriorityLabel, Task, TaskEditInput, TaskStatus } from '../types';

const STATUS_OPTIONS: TaskStatus[] = ['TODO', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED'];
const PRIORITY_OPTIONS: PriorityLabel[] = ['高', '中', '低'];

export function TasksPage() {
  const { goalId = '' } = useParams();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const { state, setTaskStatus, updateTask, mode, loading, getCalendar } = useDemoStore();
  const real = mode === 'api';
  const goal = state.goals.find((item) => item.goalId === goalId);
  const [calendar, setCalendar] = useState<GoalCalendar | null>(null);
  const [calendarError, setCalendarError] = useState<string | null>(null);
  const [calendarAttempt, setCalendarAttempt] = useState(0);
  const [editing, setEditing] = useState<Task | null>(null);
  const [editDueDate, setEditDueDate] = useState<string | null>(null);
  const [editPriority, setEditPriority] = useState<PriorityLabel>('中');
  const [editPlannedMinutes, setEditPlannedMinutes] = useState(0);
  const [editCompletionCriteria, setEditCompletionCriteria] = useState('');
  const [saving, setSaving] = useState(false);

  useRestoreTaskViewScroll(goalId);

  const openEdit = (task: Task) => {
    setEditing(task);
    setEditDueDate(task.dueDate);
    setEditPriority(task.priority);
    setEditPlannedMinutes(task.plannedMinutes);
    setEditCompletionCriteria(task.completionCriteria);
  };

  const closeEdit = () => {
    if (saving) return;
    setEditing(null);
  };

  const saveEdit = async () => {
    if (!editing) return;
    const criteria = editCompletionCriteria.trim();
    if (criteria === '') {
      message.error('完成条件不能为空。');
      return;
    }
    const input: TaskEditInput = {};
    if (editDueDate !== editing.dueDate) input.dueDate = editDueDate;
    if (editPriority !== editing.priority) input.priority = editPriority;
    if (editPlannedMinutes !== editing.plannedMinutes) input.plannedMinutes = editPlannedMinutes;
    if (criteria !== editing.completionCriteria) input.completionCriteria = criteria;
    if (Object.keys(input).length === 0) {
      message.info('没有需要保存的变化。');
      setEditing(null);
      return;
    }
    setSaving(true);
    const result = await updateTask(editing.taskId, input);
    setSaving(false);
    if (result.ok) {
      message.success(result.message);
      setEditing(null);
    } else {
      message.error(result.message);
    }
  };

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
  }, [goalId, getCalendar, calendarAttempt]);

  if (loading) {
    return (
      <PageContainer title="正在读取任务" breadcrumb={[{ title: '目标列表' }]}>
        <DelayedSkeleton active label="正在读取任务" rows={6} variant="table" />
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
      width: 140,
      ellipsis: { showTitle: true },
      render: (stageId: string) => stageTitle.get(stageId) ?? stageId,
    },
    { title: '任务', dataIndex: 'title', ellipsis: { showTitle: true } },
    {
      title: '状态',
      dataIndex: 'status',
      width: 122,
      render: (status: TaskStatus, task) => (
        <Select
          value={status}
          style={{ width: 108 }}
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
    { title: '期限', dataIndex: 'dueDate', width: 96, render: (value: string | null) => value ?? '无' },
    {
      title: '优先级',
      dataIndex: 'priority',
      width: 80,
      render: (value: PriorityLabel) => <PriorityTag priority={value} />,
    },
    { title: '预计分钟', dataIndex: 'plannedMinutes', width: 84 },
    { title: '完成条件', dataIndex: 'completionCriteria', width: 150, ellipsis: { showTitle: true } },
    {
      title: '提醒',
      key: 'reminder',
      width: 112,
      render: (_, task) => {
        const event = calendarEvent.get(task.taskId);
        // 逾期、临期、受阻可以同时成立：三个信号分别展示，不互相覆盖。
        if (event?.isOverdue || event?.isDueSoon || task.status === 'BLOCKED') {
          return (
            <Space size={4} wrap>
              {event?.isOverdue ? <StatusTag tone="overdue" /> : null}
              {event?.isDueSoon ? <StatusTag tone="due-soon" /> : null}
              {task.status === 'BLOCKED' ? <StatusTag tone="blocked" /> : null}
            </Space>
          );
        }
        return <Typography.Text type="secondary">—</Typography.Text>;
      },
    },
    {
      title: '操作',
      key: 'action',
      width: 112,
      fixed: 'right',
      render: (_, task) => (
        <div className="gr-table-actions">
          <Button type="link" size="small" onClick={() => openEdit(task)}>
            编辑
          </Button>
          <Button
            type="link"
            size="small"
            onClick={() => navigate(`/goals/${goal.goalId}/execution?taskId=${task.taskId}`)}
          >
            记一笔
          </Button>
        </div>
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
        <Space size={12}>
          <TaskViewSwitch goalId={goal.goalId} current="list" />
          <Button
            type="primary"
            onClick={() => navigate(`/goals/${goal.goalId}/execution`)}
            disabled={tasks.length === 0}
          >
            记录执行
          </Button>
        </Space>
      }
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        title={
          real
            ? '任务来自正式接口；状态修改会写入本地开发库并推进目标来源版本。'
            : '任务列表、看板与日历共用同一份已确认任务；看板按状态分列，可直接拖拽或点行尾状态流转。'
        }
        description={
          real
            ? '本页只显示已确认的阶段和任务。状态变更与字段编辑都按同一来源版本校验；版本过期返回 409 SOURCE_VERSION_CONFLICT，非法值返回 422 INVALID_REQUEST，每次变更都会写入审计。'
            : '本页只显示已确认的阶段和任务，待审方案里的新增或修改不会出现在表中。演示模式下字段编辑同样只改这一份已确认任务。'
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
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          title={`提醒读取失败：${calendarError}`}
          description="任务表仍按已确认任务显示，不补造提醒标记。"
          action={
            <Button size="small" onClick={() => setCalendarAttempt((attempt) => attempt + 1)}>
              重试
            </Button>
          }
        />
      ) : null}
      {tasks.length === 0 ? (
        <EmptyState
          title="还没有已确认的任务"
          description={
            real
              ? '若方案预览中有待审建议，需要先确认应用。'
              : '若方案预览中有待审建议，需要先做原型模拟确认。'
          }
          actions={
            <Button type="primary" onClick={() => navigate(`/goals/${goal.goalId}/planning`)}>
              去方案预览
            </Button>
          }
        />
      ) : (
        <DataTable<Task>
          rowKey="taskId"
          columns={columns}
          dataSource={tasks}
          scroll={{ x: 1100 }}
          tableLayout="fixed"
          pagination={false}
        />
      )}
      <Modal
        title={editing ? `编辑任务：${editing.title}` : '编辑任务'}
        open={editing !== null}
        okText="保存"
        cancelText="取消"
        confirmLoading={saving}
        onOk={() => void saveEdit()}
        onCancel={closeEdit}
        destroyOnHidden
      >
        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          <div>
            <Typography.Text type="secondary">期限</Typography.Text>
            <DatePicker
              style={{ width: '100%' }}
              aria-label="期限"
              value={editDueDate ? dayjs(editDueDate) : null}
              onChange={(value) => setEditDueDate(value ? value.format('YYYY-MM-DD') : null)}
            />
          </div>
          <div>
            <Typography.Text type="secondary">优先级</Typography.Text>
            <Select<PriorityLabel>
              style={{ width: '100%' }}
              aria-label="优先级"
              value={editPriority}
              options={PRIORITY_OPTIONS.map((item) => ({ value: item, label: item }))}
              onChange={(value) => setEditPriority(value)}
            />
          </div>
          <div>
            <Typography.Text type="secondary">预计分钟</Typography.Text>
            <InputNumber
              style={{ width: '100%' }}
              aria-label="预计分钟"
              min={0}
              value={editPlannedMinutes}
              onChange={(value) => setEditPlannedMinutes(value ?? 0)}
            />
          </div>
          <div>
            <Typography.Text type="secondary">完成条件</Typography.Text>
            <Input.TextArea
              aria-label="完成条件"
              rows={3}
              maxLength={2000}
              value={editCompletionCriteria}
              onChange={(event) => setEditCompletionCriteria(event.target.value)}
            />
          </div>
          <Typography.Text type="secondary">
            保存时会按目标来源版本校验；只提交发生变化的字段，变更会写入审计。
          </Typography.Text>
        </Space>
      </Modal>
    </PageContainer>
  );
}
