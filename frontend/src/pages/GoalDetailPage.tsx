import {
  Alert,
  App,
  Button,
  DatePicker,
  Flex,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Table,
  Tag,
  Typography,
} from 'antd';
import type { TableColumnsType } from 'antd';
import type { Dayjs } from 'dayjs';
import dayjs from 'dayjs';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { DelayedSkeleton } from '../components/DelayedSkeleton';
import { GoalProgressSummary } from '../components/GoalProgressSummary';
import { PageContainer } from '../components/PageContainer';
import { TASK_STATUS_LABEL } from '../labels';
import { stagesForGoal, tasksForGoal } from '../mock/engine';
import { useDemoStore } from '../store';
import type { GoalAuditItem, GoalAudits, GoalStats, PriorityLabel, Task, TaskStatus } from '../types';
import { formatMinutes, relativeDueLabel } from '../utils/format';

const AUDIT_ENTITY_LABEL: Record<string, string> = {
  GOAL: '目标',
  STAGE: '阶段',
  TASK: '任务',
  EXECUTION_LOG: '执行记录',
};

function auditValue(value: unknown): string {
  if (value === null || value === undefined) return '空';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function describeAuditChange(item: GoalAuditItem): string {
  const before = item.beforeSnapshot ?? {};
  const after = item.afterSnapshot ?? {};
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  const changed = keys.filter(
    (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
  );
  if (changed.length === 0) return '无字段差异';
  return changed
    .map((key) => `${key}: ${auditValue(before[key])} → ${auditValue(after[key])}`)
    .join('；');
}

function auditStamp(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? value
    : parsed.toLocaleString('zh-CN', { hour12: false });
}

interface EditFormShape {
  title: string;
  category: string;
  priority: PriorityLabel;
  dueDate: Dayjs;
  weeklyAvailableMinutes: number;
  completionCriteria: string;
}

type TaskDue = 'overdue' | 'completed' | 'open' | 'unscheduled';
type StageState = 'empty' | 'complete' | 'overdue' | 'active' | 'idle';

const STATUS_CLASS: Record<TaskStatus, string> = {
  TODO: 'todo',
  IN_PROGRESS: 'progress',
  BLOCKED: 'blocked',
  COMPLETED: 'done',
};

const DUE_RANK: Record<TaskDue, number> = { overdue: 0, open: 1, unscheduled: 2, completed: 3 };

const DUE_CLASS: Record<TaskDue, string> = {
  overdue: 'sink',
  open: 'open',
  unscheduled: 'unscheduled',
  completed: 'settled',
};

function dueStateOf(task: Task, today: Dayjs): TaskDue {
  if (task.status === 'COMPLETED') return 'completed';
  if (!task.dueDate) return 'unscheduled';
  const due = dayjs(task.dueDate, 'YYYY-MM-DD');
  return due.isValid() && due.startOf('day').isBefore(today) ? 'overdue' : 'open';
}

function stageStateOf(rows: { task: Task; due: TaskDue }[]): StageState {
  if (rows.length === 0) return 'empty';
  if (rows.every((row) => row.due === 'completed')) return 'complete';
  if (rows.some((row) => row.due === 'overdue')) return 'overdue';
  if (rows.some((row) => row.task.status === 'IN_PROGRESS')) return 'active';
  return 'idle';
}

export function GoalDetailPage() {
  const { goalId = '' } = useParams();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const { state, loading, mode, getStats, getAudits, updateGoal } = useDemoStore();
  const real = mode === 'api';
  const goal = state.goals.find((item) => item.goalId === goalId);
  const goalVersion = goal?.sourceVersion;
  const [stats, setStats] = useState<GoalStats | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsReloadKey, setStatsReloadKey] = useState(0);
  const [audits, setAudits] = useState<GoalAudits | null>(null);
  const [auditsError, setAuditsError] = useState<string | null>(null);
  const [auditsLoading, setAuditsLoading] = useState(false);
  const [auditsReloadKey, setAuditsReloadKey] = useState(0);
  const [editOpen, setEditOpen] = useState(false);
  const [form] = Form.useForm<EditFormShape>();

  useEffect(() => {
    if (!goalId) return;
    let cancelled = false;
    setStatsError(null);
    setStatsLoading(true);
    getStats(goalId)
      .then((data) => {
        if (cancelled) return;
        setStats(data);
        setStatsLoading(false);
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        setStats(null);
        setStatsError(caught instanceof Error ? caught.message : String(caught));
        setStatsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [goalId, getStats, statsReloadKey]);

  useEffect(() => {
    if (!goalId || !goalVersion) return;
    let cancelled = false;
    setAuditsError(null);
    setAuditsLoading(true);
    getAudits(goalId)
      .then((data) => {
        if (cancelled) return;
        setAudits(data);
        setAuditsLoading(false);
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        setAudits(null);
        setAuditsError(caught instanceof Error ? caught.message : String(caught));
        setAuditsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [goalId, goalVersion, getAudits, auditsReloadKey]);

  if (loading) {
    return (
      <PageContainer title="正在读取目标" breadcrumb={[{ title: '目标列表' }]}>
        <DelayedSkeleton active label="正在读取目标详情" rows={5} />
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

  const stages = stagesForGoal(state.stages, goal.goalId);
  const tasks = tasksForGoal(state.tasks, state.stages, goal.goalId);
  const logs = state.logs.filter((log) => log.goalId === goal.goalId);
  const today = dayjs().startOf('day');
  const spineNodes = stages.map((stage) => {
    const rows = tasks
      .filter((task) => task.stageId === stage.stageId)
      .map((task) => ({ task, due: dueStateOf(task, today) }))
      .sort(
        (a, b) =>
          DUE_RANK[a.due] - DUE_RANK[b.due] ||
          (a.task.dueDate ?? '9999-99-99').localeCompare(b.task.dueDate ?? '9999-99-99') ||
          a.task.title.localeCompare(b.task.title),
      );
    return {
      stage,
      rows,
      state: stageStateOf(rows),
      plannedMinutes: rows.reduce((sum, row) => sum + row.task.plannedMinutes, 0),
    };
  });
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
    { label: '任务看板', to: `/goals/${goal.goalId}/board` },
    { label: '执行记录', to: `/goals/${goal.goalId}/execution` },
    { label: '方案预览', to: `/goals/${goal.goalId}/planning` },
    { label: '日历联动', to: `/goals/${goal.goalId}/calendar` },
  ].filter((item) => item.to !== primary.to);

  const openEdit = () => {
    form.setFieldsValue({
      title: goal.title,
      category: goal.category,
      priority: goal.priority,
      dueDate: goal.dueDate ? dayjs(goal.dueDate, 'YYYY-MM-DD') : undefined,
      weeklyAvailableMinutes: goal.weeklyAvailableMinutes,
      completionCriteria: goal.completionCriteria,
    });
    setEditOpen(true);
  };

  const auditColumns: TableColumnsType<GoalAuditItem> = [
    { title: '时间', dataIndex: 'createdAt', width: 170, render: (value: string) => auditStamp(value) },
    {
      title: '对象',
      dataIndex: 'entityType',
      width: 90,
      render: (value: string) => AUDIT_ENTITY_LABEL[value] ?? value,
    },
    {
      title: '操作',
      dataIndex: 'operation',
      width: 100,
      render: (value: string) => <Tag color="blue">{value}</Tag>,
    },
    { title: '变更', key: 'change', render: (_, item) => describeAuditChange(item) },
    {
      title: '关联',
      key: 'link',
      width: 180,
      render: (_, item) => (
        <Typography.Text type="secondary">
          {item.proposalId ?? item.confirmationId ?? '—'}
        </Typography.Text>
      ),
    },
  ];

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
      <GoalProgressSummary
        goal={goal}
        tasks={tasks}
        logs={logs}
        stats={stats}
        statsError={statsError}
        statsLoading={statsLoading}
        onRetryStats={() => setStatsReloadKey((value) => value + 1)}
      />
      {pending ? (
        <Alert
          className="detail-notice"
          type="warning"
          showIcon
          message="方案预览里有待审建议，尚未生效"
          description="摘要与历史只统计已确认的阶段和任务；待审建议不会出现在下面的数字里。"
        />
      ) : (
        <p className="detail-inline-note">
          进度摘要、任务列表、日历与任务详情读取同一份已确认数据。
        </p>
      )}
      <section className="detail-spine" aria-label="时间脊柱">
        <div className="detail-spine__head">
          <h2 className="detail-section__title">时间脊柱</h2>
          <p className="detail-spine__note">
            阶段是节点，任务挂在节点上。逾期任务下沉并标红，完成的任务收拢变轻；左侧时间轴随滚动吸附，方便对照计划位置与实际位置。
          </p>
        </div>
        {spineNodes.length === 0 ? (
          <div className="detail-spine__empty">
            <p className="detail-spine__empty-title">还没有已确认的阶段和任务。</p>
            <Button type="primary" onClick={() => navigate(`/goals/${goal.goalId}/planning`)}>
              去生成方案
            </Button>
            <p className="detail-inline-note">方案确认后，阶段会作为节点按顺序出现在这里。</p>
          </div>
        ) : (
          <ol className="spine">
            {spineNodes.map((node, index) => (
              <li
                key={node.stage.stageId}
                className="spine__node"
                data-testid="spine-node"
                data-state={node.state}
              >
                <div className="spine__axis" aria-hidden="true">
                  <span className="spine__dot" />
                </div>
                <div className="spine__body">
                  <p className="spine__meta">
                    阶段 {index + 1} · {node.rows.length} 项任务 · {formatMinutes(node.plannedMinutes)}
                  </p>
                  <h3 className="spine__stage">{node.stage.title}</h3>
                  {node.rows.length === 0 ? (
                    <p className="spine__task-empty">这个阶段还没有任务。</p>
                  ) : (
                    <ul className="spine__tasks">
                      {node.rows.map(({ task, due }) => {
                        const relative = relativeDueLabel(task.dueDate, today);
                        return (
                          <li key={task.taskId} data-testid="spine-task" data-due={due}>
                            <Link
                              className={`spine__task spine__task--${DUE_CLASS[due]}`}
                              to={`/goals/${goal.goalId}/tasks`}
                              aria-label={`任务：${task.title}，${TASK_STATUS_LABEL[task.status]}，${relative}`}
                              title={task.dueDate ? `期限 ${task.dueDate}，${relative}` : '未排期'}
                            >
                              <span
                                className={`spine__status spine__status--${STATUS_CLASS[task.status]}`}
                              />
                              <span className="spine__task-title">{task.title}</span>
                              <span className="spine__task-meta">
                                {relative} · {task.priority} · {formatMinutes(task.plannedMinutes)}
                              </span>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
      <section className="detail-facts-section" aria-label="目标事实">
        <dl className="detail-facts">
          <div className="detail-fact">
            <dt>归属</dt>
            <dd>{goal.ownerLabel}</dd>
          </div>
          <div className="detail-fact">
            <dt>分类</dt>
            <dd>{goal.category}</dd>
          </div>
          <div className="detail-fact">
            <dt>{real ? '优先级' : '优先级（演示）'}</dt>
            <dd>{goal.priority}</dd>
          </div>
          <div className="detail-fact">
            <dt>截止日</dt>
            <dd>{goal.dueDate || '未设置'}</dd>
          </div>
          <div className="detail-fact">
            <dt>每周可投入</dt>
            <dd>{goal.weeklyAvailableMinutes} 分钟</dd>
          </div>
          <div className="detail-fact">
            <dt>完成标准</dt>
            <dd>{goal.completionCriteria}</dd>
          </div>
        </dl>
      </section>
      <Flex gap={8} wrap className="detail-actions">
        <Button onClick={openEdit}>编辑目标</Button>
        {secondary.map((item) => (
          <Button key={item.to} onClick={() => navigate(item.to)}>
            {item.label}
          </Button>
        ))}
      </Flex>
      <section className="detail-history" aria-label="变更历史">
        <h2 className="detail-section__title">变更历史</h2>
        {auditsError ? (
          <div className="detail-error-line" role="alert">
            <span>变更历史读取失败：{auditsError}</span>
            <Button type="link" size="small" onClick={() => setAuditsReloadKey((value) => value + 1)}>
              重试
            </Button>
          </div>
        ) : null}
        {auditsLoading && !audits && !auditsError ? (
          <div className="detail-history-skeleton" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
        ) : null}
        {audits && audits.items.length > 0 ? (
          <>
            <Table
              className="dash-table detail-history-table"
              rowKey="auditId"
              size="small"
              pagination={false}
              columns={auditColumns}
              dataSource={audits.items}
            />
            <ol className="detail-timeline">
              {audits.items.map((item) => (
                <li key={item.auditId}>
                  <p className="detail-timeline__meta">
                    {auditStamp(item.createdAt)} · {AUDIT_ENTITY_LABEL[item.entityType] ?? item.entityType} ·{' '}
                    {item.operation}
                  </p>
                  <p className="detail-timeline__change">{describeAuditChange(item)}</p>
                </li>
              ))}
            </ol>
          </>
        ) : audits ? (
          <p className="detail-inline-note">
            {real
              ? '还没有确认或变更记录。'
              : '演示模式不持久化审计记录；接入 api 模式后可查看确认与变更历史。'}
          </p>
        ) : null}
        <p className="dash-note">审计为 append-only；这里只读展示，不提供删除或改写。</p>
      </section>
      <Modal
        open={editOpen}
        title="编辑目标"
        okText="保存"
        onCancel={() => setEditOpen(false)}
        onOk={() => form.submit()}
        destroyOnHidden
      >
        <Form<EditFormShape>
          form={form}
          layout="vertical"
          onFinish={(values) => {
            void (async () => {
              const result = await updateGoal(goal.goalId, {
                title: values.title.trim(),
                category: values.category.trim(),
                priority: values.priority,
                dueDate: values.dueDate.format('YYYY-MM-DD'),
                weeklyAvailableMinutes: values.weeklyAvailableMinutes,
                completionCriteria: values.completionCriteria.trim(),
              });
              if (result.ok) {
                message.success(result.message);
                setEditOpen(false);
              } else {
                message.error(result.message);
              }
            })();
          }}
        >
          <Form.Item
            label="标题"
            name="title"
            rules={[{ required: true, whitespace: true, message: '请填写标题' }]}
          >
            <Input />
          </Form.Item>
          <Form.Item
            label="分类"
            name="category"
            rules={[{ required: true, whitespace: true, message: '请填写分类' }]}
          >
            <Input />
          </Form.Item>
          <Form.Item
            label={real ? '优先级' : '优先级（演示）'}
            name="priority"
            rules={[{ required: true, message: '请选择优先级' }]}
          >
            <Select
              options={[
                { value: '高', label: real ? '高' : '高（演示）' },
                { value: '中', label: real ? '中' : '中（演示）' },
                { value: '低', label: real ? '低' : '低（演示）' },
              ]}
            />
          </Form.Item>
          <Form.Item
            label="截止日"
            name="dueDate"
            rules={[{ required: true, message: '请选择截止日' }]}
          >
            <DatePicker style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item
            label="每周可投入时间（分钟）"
            name="weeklyAvailableMinutes"
            rules={[{ required: true, message: '请填写每周可投入分钟' }]}
          >
            <InputNumber min={0} step={30} precision={0} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item
            label="完成标准"
            name="completionCriteria"
            rules={[{ required: true, whitespace: true, message: '请填写完成标准' }]}
          >
            <Input.TextArea rows={3} />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  );
}
