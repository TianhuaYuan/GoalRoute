import { Alert, App, Button, Flex, Input, Modal, Select, Space, Typography } from 'antd';
import type { TableColumnsType } from 'antd';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { DataTable } from '../components/DataTable';
import { DelayedSkeleton } from '../components/DelayedSkeleton';
import { EmptyState } from '../components/EmptyState';
import { PageContainer } from '../components/PageContainer';
import { PriorityTag } from '../components/StatusTag';
import { TASK_STATUS_LABEL } from '../labels';
import { useDemoStore } from '../store';
import type { Goal, PriorityLabel } from '../types';

export function GoalsPage() {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const { state, reset, seedDemoData, resetDemoData, mode, loading, error } = useDemoStore();
  const real = mode === 'api';
  const [keyword, setKeyword] = useState('');
  const [category, setCategory] = useState<string>('全部');
  const [priority, setPriority] = useState<PriorityLabel | '全部'>('全部');
  const [resetOpen, setResetOpen] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [clearing, setClearing] = useState(false);

  async function handleSeed() {
    setSeeding(true);
    try {
      const result = await seedDemoData();
      if (result.ok) message.success(result.message);
      else message.error(result.message);
    } finally {
      setSeeding(false);
    }
  }

  async function handleResetDemo() {
    setResetOpen(false);
    setClearing(true);
    try {
      const result = await resetDemoData();
      if (result.ok) message.success(result.message);
      else message.error(result.message);
    } finally {
      setClearing(false);
    }
  }

  const categories = useMemo(
    () => ['全部', ...Array.from(new Set(state.goals.map((goal) => goal.category)))],
    [state.goals],
  );

  const data = state.goals.filter((goal) => {
    const matchesKeyword = goal.title.includes(keyword.trim());
    const matchesCategory = category === '全部' || goal.category === category;
    const matchesPriority = priority === '全部' || goal.priority === priority;
    return matchesKeyword && matchesCategory && matchesPriority;
  });

  const columns: TableColumnsType<Goal> = [
    {
      title: '目标',
      dataIndex: 'title',
      render: (title: string, goal) => (
        <Button type="link" className="gr-name-button" onClick={() => navigate(`/goals/${goal.goalId}`)}>
          {title}
        </Button>
      ),
    },
    { title: '分类', dataIndex: 'category', width: 100 },
    {
      title: '优先级（演示）',
      dataIndex: 'priority',
      width: 140,
      render: (value: PriorityLabel) => <PriorityTag priority={value} />,
    },
    { title: '截止日', dataIndex: 'dueDate', width: 120, render: (value: string) => value || '未设置' },
    {
      title: '每周可投入（分钟）',
      dataIndex: 'weeklyAvailableMinutes',
      width: 160,
    },
    {
      title: '已确认任务',
      key: 'tasks',
      width: 120,
      render: (_, goal) => state.tasks.filter((task) => task.goalId === goal.goalId).length,
    },
  ];

  return (
    <PageContainer
      title="目标"
      breadcrumb={[{ title: '目标列表' }]}
      extra={
        <Space wrap>
          {real ? (
            <Button onClick={() => void reset()}>重新拉取</Button>
          ) : null}
          <Button onClick={() => void handleSeed()} loading={seeding}>
            填充演示数据
          </Button>
          <Button danger onClick={() => setResetOpen(true)} loading={clearing}>
            清空演示数据
          </Button>
          <Button type="primary" onClick={() => navigate('/goals/new')}>
            新建目标
          </Button>
        </Space>
      }
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        title={real ? '数据来自本机后端' : '八周学习目标走查'}
        description={
          real
            ? '目标、阶段与任务来自 GET /api/v1/goals 与详情接口；本页计数只含已确认任务。新建目标会真实写入本机开发数据库。'
            : '种子目标「八周 Python 基础」一开始没有已确认任务，方案预览里有一份待审初始计划。建议顺序：详情看进度摘要，方案预览里模拟确认，再到阶段任务和执行记录，然后生成调整建议并再次模拟确认。刷新页面会回到这份种子。任务状态示例：待办、进行中、受阻、已完成。'
        }
      />
      {error ? (
        /* 失败态只留一个错误提示 + 重试：不再渲染过滤器、空表头和「筛选无结果」。 */
        <EmptyState
          variant="error"
          title="目标读取失败"
          description={`${error}。检查后端服务与网络后重试。`}
          actions={
            <Button type="primary" onClick={() => void reset()}>
              重试
            </Button>
          }
        />
      ) : (
        <>
          {state.goals.length > 0 ? (
            <>
              <Flex gap={12} wrap style={{ marginBottom: 16 }}>
                <Input
                  allowClear
                  placeholder="按标题筛选"
                  value={keyword}
                  onChange={(event) => setKeyword(event.target.value)}
                  style={{ width: 220 }}
                />
                <Select
                  value={category}
                  onChange={setCategory}
                  style={{ width: 160 }}
                  options={categories.map((item) => ({ value: item, label: item === '全部' ? '全部分类' : item }))}
                />
                <Select
                  value={priority}
                  onChange={setPriority}
                  style={{ width: 160 }}
                  options={[
                    { value: '全部', label: '全部优先级' },
                    { value: '高', label: '高（演示）' },
                    { value: '中', label: '中（演示）' },
                    { value: '低', label: '低（演示）' },
                  ]}
                />
              </Flex>
              <Typography.Paragraph type="secondary">
                列表计数只包含已确认任务。优先级是演示标签，不是已定稿枚举。示例状态名：{TASK_STATUS_LABEL.TODO} /{' '}
                {TASK_STATUS_LABEL.IN_PROGRESS} / {TASK_STATUS_LABEL.BLOCKED} /{' '}
                {TASK_STATUS_LABEL.COMPLETED}。
              </Typography.Paragraph>
            </>
          ) : null}
          {loading ? (
            <DelayedSkeleton active label="正在读取目标" rows={5} variant="table" />
          ) : state.goals.length === 0 ? (
            <EmptyState
              title="还没有目标"
              description="创建第一个目标；也可以填充演示数据，先看一遍目标 → 阶段 → 任务的完整流程。"
              actions={
                <Space size={8}>
                  <Button type="primary" onClick={() => navigate('/goals/new')}>
                    新建目标
                  </Button>
                  <Button onClick={() => void handleSeed()} loading={seeding}>
                    填充演示数据
                  </Button>
                </Space>
              }
            />
          ) : data.length === 0 ? (
            <EmptyState
              variant="no-result"
              title="没有符合筛选的目标"
              description="当前关键词、分类或优先级没有匹配项；清空筛选可看到全部目标。"
              actions={
                <Button
                  onClick={() => {
                    setKeyword('');
                    setCategory('全部');
                    setPriority('全部');
                  }}
                >
                  清空筛选
                </Button>
              }
            />
          ) : (
            <DataTable<Goal>
              rowKey="goalId"
              columns={columns}
              dataSource={data}
              scroll={{ x: 860 }}
              pagination={{ pageSize: 8, hideOnSinglePage: true }}
            />
          )}
        </>
      )}
      <Modal
        title="清空演示数据"
        open={resetOpen}
        onCancel={() => setResetOpen(false)}
        onOk={() => void handleResetDemo()}
        okText="清空"
        cancelText="取消"
        okButtonProps={{ danger: true }}
      >
        <Typography.Paragraph style={{ marginBottom: 0 }}>
          {real
            ? '只删除标题以「演示 · 」开头的演示目标及其任务、执行记录；你自己创建的目标不受影响。'
            : '这只把浏览器里的演示事实和待审方案恢复到初始种子。没有请求后端。'}
        </Typography.Paragraph>
      </Modal>
    </PageContainer>
  );
}
