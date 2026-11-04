import {
  App,
  Button,
  DatePicker,
  Descriptions,
  Flex,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Spin,
  Table,
  Tag,
  Typography,
} from 'antd';
import type { TableColumnsType } from 'antd';
import type { Dayjs } from 'dayjs';
import dayjs from 'dayjs';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { GoalProgressSummary } from '../components/GoalProgressSummary';
import { PageContainer } from '../components/PageContainer';
import { useDemoStore } from '../store';
import type { GoalAuditItem, GoalAudits, GoalStats, PriorityLabel } from '../types';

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
  const [audits, setAudits] = useState<GoalAudits | null>(null);
  const [auditsError, setAuditsError] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [form] = Form.useForm<EditFormShape>();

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

  useEffect(() => {
    if (!goalId || !goalVersion) return;
    let cancelled = false;
    setAuditsError(null);
    getAudits(goalId)
      .then((data) => {
        if (!cancelled) setAudits(data);
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setAudits(null);
          setAuditsError(caught instanceof Error ? caught.message : String(caught));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [goalId, goalVersion, getAudits]);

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
        <Button onClick={openEdit}>编辑目标</Button>
        {secondary.map((item) => (
          <Button key={item.to} onClick={() => navigate(item.to)}>
            {item.label}
          </Button>
        ))}
      </Flex>
      <Typography.Title level={5} style={{ marginTop: 24 }}>
        变更历史
      </Typography.Title>
      {auditsError ? (
        <Typography.Paragraph type="danger">
          变更历史读取失败：{auditsError}
        </Typography.Paragraph>
      ) : null}
      {audits && audits.items.length > 0 ? (
        <Table
          rowKey="auditId"
          size="small"
          pagination={false}
          columns={auditColumns}
          dataSource={audits.items}
        />
      ) : audits ? (
        <Typography.Paragraph type="secondary">
          {real
            ? '还没有确认或变更记录。'
            : '演示模式不持久化审计记录；接入 api 模式后可查看确认与变更历史。'}
        </Typography.Paragraph>
      ) : null}
      <Typography.Paragraph type="secondary">
        审计为 append-only；这里只读展示，不提供删除或改写。
      </Typography.Paragraph>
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
