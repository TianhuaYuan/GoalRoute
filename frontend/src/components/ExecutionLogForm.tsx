import { Button, DatePicker, Form, Input, InputNumber, Radio, Select } from 'antd';
import dayjs from 'dayjs';
import type { Dayjs } from 'dayjs';
import { useEffect } from 'react';
import { TASK_STATUS_LABEL } from '../labels';
import type { LogOutcome, Task } from '../types';

export interface ExecutionLogValues {
  taskId: string;
  actualMinutes: number;
  outcome: LogOutcome;
  note: string;
  recordedAt: string;
}

interface ExecutionLogFormProps {
  tasks: Task[];
  initialTaskId?: string;
  onSubmit: (values: ExecutionLogValues) => void;
}

interface FormShape {
  taskId: string;
  actualMinutes: number;
  outcome: LogOutcome;
  note: string;
  recordedAt: Dayjs | undefined;
}

export function ExecutionLogForm({ tasks, initialTaskId, onSubmit }: ExecutionLogFormProps) {
  const [form] = Form.useForm<FormShape>();

  useEffect(() => {
    if (initialTaskId && tasks.some((task) => task.taskId === initialTaskId)) {
      form.setFieldValue('taskId', initialTaskId);
    }
  }, [form, initialTaskId, tasks]);

  return (
    <Form<FormShape>
      form={form}
      layout="vertical"
      requiredMark
      initialValues={{ outcome: '完成内容' satisfies LogOutcome }}
      onFinish={(values) => {
        onSubmit({
          taskId: values.taskId,
          actualMinutes: values.actualMinutes,
          outcome: values.outcome,
          note: values.note.trim(),
          // 留空时用本地当前时间；真实接口模式下服务端时间仍是正式记录时间。
          recordedAt: (values.recordedAt ?? dayjs()).format('YYYY-MM-DDTHH:mm:ss'),
        });
        form.resetFields(['actualMinutes', 'note', 'recordedAt']);
        form.setFieldValue('outcome', values.outcome);
        form.setFieldValue('taskId', values.taskId);
      }}
    >
      <Form.Item
        label="任务"
        name="taskId"
        rules={[{ required: true, message: '请选择任务' }]}
        extra={initialTaskId ? '地址中的 taskId 已尝试预选。' : undefined}
      >
        <Select
          placeholder="选择已确认的任务"
          options={tasks.map((task) => ({
            value: task.taskId,
            label: `${task.title}（${TASK_STATUS_LABEL[task.status]}）`,
          }))}
        />
      </Form.Item>
      <Form.Item label="这次记下的是" name="outcome" rules={[{ required: true, message: '请选择' }]}>
        <Radio.Group>
          <Radio value="完成内容">完成内容</Radio>
          <Radio value="受阻原因">受阻原因</Radio>
        </Radio.Group>
      </Form.Item>
      <Form.Item
        label="内容"
        name="note"
        rules={[{ required: true, whitespace: true, message: '请写下完成内容或受阻原因' }]}
      >
        <Input.TextArea rows={4} placeholder="写下你实际做了什么，或卡在哪里" />
      </Form.Item>
      <Form.Item
        label="实际分钟"
        name="actualMinutes"
        extra="非负整数。0 表示这次明确没有投入，不是未知。"
        rules={[{ required: true, message: '请填写实际分钟' }]}
      >
        <InputNumber min={0} step={1} precision={0} style={{ width: '100%' }} />
      </Form.Item>
      <Form.Item
        label="记录时间"
        name="recordedAt"
        extra="可留空，留空时用当前时间。真实接口模式下本时间只作参考，服务端记录时间为准。系统不验证现实中的学习成果。"
      >
        <DatePicker showTime format="YYYY-MM-DD HH:mm" style={{ width: '100%' }} placeholder="留空则用当前时间" />
      </Form.Item>
      <Button type="primary" htmlType="submit" disabled={tasks.length === 0}>
        保存执行记录
      </Button>
    </Form>
  );
}
