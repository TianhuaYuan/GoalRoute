import { Alert, Empty, Typography, theme } from 'antd';
import * as echarts from 'echarts';
import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { PageContainer } from '../components/PageContainer';
import { TASK_STATUS_LABEL } from '../labels';
import { useDemoStore } from '../store';
import type { TaskStatus } from '../types';

const ORDER: TaskStatus[] = ['TODO', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED'];

export function DashboardPage() {
  const { state } = useDemoStore();
  const { token } = theme.useToken();
  const host = useRef<HTMLDivElement>(null);
  const counts = ORDER.map((status) => state.tasks.filter((task) => task.status === status).length);
  const signature = counts.join(',');

  useEffect(() => {
    if (!host.current) return;
    const chart = echarts.init(host.current);
    const values = signature.split(',').map((item) => Number(item));
    chart.setOption({
      aria: { enabled: true },
      color: [token.colorPrimary],
      tooltip: { trigger: 'axis' },
      grid: { left: 40, right: 16, top: 24, bottom: 32 },
      xAxis: { type: 'category', data: ORDER.map((status) => TASK_STATUS_LABEL[status]) },
      yAxis: { type: 'value', minInterval: 1 },
      series: [{ type: 'bar', data: values, name: '已确认任务' }],
    });
    const onResize = () => chart.resize();
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      chart.dispose();
    };
  }, [signature, token.colorPrimary]);

  return (
    <PageContainer
      title="统计"
      breadcrumb={[{ title: <Link to="/goals">目标列表</Link> }, { title: '统计（原型可后置）' }]}
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        title={state.goals.length > 0 ? '演示占位，公式未批准。' : '还没有已确认任务。'}
        description="柱高只是已确认任务按状态的计数，不是完成率、逾期或每周排期。待审建议不计入。"
      />
      <Typography.Paragraph type="secondary">当前已确认任务共 {state.tasks.length} 项。</Typography.Paragraph>
      <div
        ref={host}
        role="img"
        aria-label={`已确认任务状态分布：${ORDER.map((status, index) => `${TASK_STATUS_LABEL[status]} ${counts[index]} 项`).join('，')}`}
        style={{ width: '100%', height: 320 }}
      />
      {state.tasks.length === 0 ? (
        <Empty description="还没有已确认任务；先在「方案预览」确认任务，或到「阶段任务」查看待办。" />
      ) : null}
    </PageContainer>
  );
}
