import { App, Button, DatePicker, Form, Input, InputNumber, Select } from 'antd';
import type { Dayjs } from 'dayjs';
import { Link, useNavigate } from 'react-router';
import { PageContainer } from '../components/PageContainer';
import { DEMO_USER_LABEL } from '../labels';
import { createId } from '../mock/engine';
import { useDemoStore } from '../mock/store';
import type { PriorityLabel } from '../types';

interface FormShape {
  title: string;
  category: string;
  priority: PriorityLabel;
  dueDate: Dayjs;
  weeklyAvailableMinutes: number;
  completionCriteria: string;
}

export function GoalNewPage() {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const { createGoal } = useDemoStore();
  const [form] = Form.useForm<FormShape>();

  return (
    <PageContainer
      title="新建目标"
      breadcrumb={[{ title: <Link to="/goals">目标列表</Link> }, { title: '新建目标' }]}
    >
      <Form<FormShape>
        form={form}
        layout="vertical"
        style={{ maxWidth: 640 }}
        initialValues={{ category: '学习', priority: '中' satisfies PriorityLabel }}
        onFinish={(values) => {
          const goal = {
            goalId: createId('goal'),
            ownerLabel: DEMO_USER_LABEL,
            title: values.title.trim(),
            category: values.category.trim(),
            priority: values.priority,
            dueDate: values.dueDate.format('YYYY-MM-DD'),
            weeklyAvailableMinutes: values.weeklyAvailableMinutes,
            completionCriteria: values.completionCriteria.trim(),
            sourceVersion: 'sv-1',
            createdAt: values.dueDate.format('YYYY-MM-DD') + 'T00:00:00',
          };
          createGoal(goal);
          message.success('已写入演示目标列表。');
          navigate('/goals');
        }}
      >
        <Form.Item label="标题" name="title" rules={[{ required: true, whitespace: true, message: '请填写标题' }]}>
          <Input placeholder="例如：八周 Python 基础" />
        </Form.Item>
        <Form.Item label="分类" name="category" rules={[{ required: true, whitespace: true, message: '请填写分类' }]}>
          <Input />
        </Form.Item>
        <Form.Item label="优先级（演示）" name="priority" rules={[{ required: true, message: '请选择优先级' }]}>
          <Select
            options={[
              { value: '高', label: '高（演示）' },
              { value: '中', label: '中（演示）' },
              { value: '低', label: '低（演示）' },
            ]}
          />
        </Form.Item>
        <Form.Item label="截止日" name="dueDate" rules={[{ required: true, message: '请选择截止日' }]}>
          <DatePicker style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item
          label="每周可投入时间（分钟）"
          name="weeklyAvailableMinutes"
          extra="非负整数。例如 360 约等于每周 6 小时，这只是换算提示，不是排期公式。"
          rules={[{ required: true, message: '请填写每周可投入分钟' }]}
        >
          <InputNumber min={0} step={30} precision={0} style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item
          label="完成标准"
          name="completionCriteria"
          rules={[{ required: true, whitespace: true, message: '请填写完成标准' }]}
        >
          <Input.TextArea rows={4} placeholder="做到什么程度算完成" />
        </Form.Item>
        <Button type="primary" htmlType="submit">
          创建目标
        </Button>
      </Form>
    </PageContainer>
  );
}
