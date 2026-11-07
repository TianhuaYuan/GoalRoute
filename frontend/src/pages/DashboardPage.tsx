import { Alert, Button, Flex, Progress, Space, Typography, theme } from 'antd';
import type { TableColumnsType } from 'antd';
import * as echarts from 'echarts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { DataTable } from '../components/DataTable';
import { DelayedSkeleton } from '../components/DelayedSkeleton';
import { EmptyState } from '../components/EmptyState';
import { MetricAnchor } from '../components/MetricAnchor';
import { PageContainer } from '../components/PageContainer';
import { StatusDot, StatusTag, statusTone } from '../components/StatusTag';
import { useDemoStore } from '../store';
import type { Goal, GoalStats, TaskStatus } from '../types';

const STATUS_ORDER: TaskStatus[] = ['TODO', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED'];
const STATUS_SHORT: Record<TaskStatus, string> = {
  TODO: '待办',
  IN_PROGRESS: '进行中',
  BLOCKED: '受阻',
  COMPLETED: '已完成',
};

interface GoalStatRow {
  goal: Goal;
  stats: GoalStats;
}

function percentOf(rate: number | null): number {
  return rate === null ? 0 : Math.round(rate * 100);
}

function minutes(value: number | null): string {
  return value === null ? '—' : `${value}`;
}

export function DashboardPage() {
  const { state, loading, mode, getStats } = useDemoStore();
  const real = mode === 'api';
  const { token } = theme.useToken();
  const host = useRef<HTMLDivElement>(null);
  const [byGoal, setByGoal] = useState<Record<string, GoalStats>>({});
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const goalIds = useMemo(() => state.goals.map((goal) => goal.goalId), [state.goals]);
  const goalIdsKey = goalIds.join('|');

  useEffect(() => {
    if (goalIds.length === 0) {
      setByGoal({});
      setStatsError(null);
      setStatsLoading(false);
      return;
    }
    let cancelled = false;
    setStatsLoading(true);
    setStatsError(null);
    void Promise.all(
      goalIds.map(async (goalId) => [goalId, await getStats(goalId)] as const),
    )
      .then((entries) => {
        if (cancelled) return;
        setByGoal(Object.fromEntries(entries));
        setStatsLoading(false);
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        setStatsError(caught instanceof Error ? caught.message : String(caught));
        setStatsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [goalIdsKey, getStats, reloadKey, goalIds]);

  const rows = useMemo<GoalStatRow[]>(
    () =>
      state.goals
        .map((goal) => ({ goal, stats: byGoal[goal.goalId] }))
        .filter((row): row is GoalStatRow => Boolean(row.stats)),
    [state.goals, byGoal],
  );

  const totals = useMemo(() => {
    const totalTasks = rows.reduce((sum, row) => sum + row.stats.totalTasks, 0);
    const completedTasks = rows.reduce((sum, row) => sum + row.stats.completedTasks, 0);
    const overdueTasks = rows.reduce((sum, row) => sum + row.stats.overdueTasks, 0);
    const plannedMinutes = rows.reduce((sum, row) => sum + row.stats.plannedMinutes, 0);
    const actualMinutes = rows.reduce((sum, row) => sum + row.stats.actualMinutes, 0);
    const hasLogs = rows.some((row) => row.stats.plannedActualDifference !== null);
    return {
      totalTasks,
      completedTasks,
      overdueTasks,
      plannedMinutes,
      actualMinutes,
      completionRate: totalTasks === 0 ? null : completedTasks / totalTasks,
      plannedActualDifference: hasLogs ? actualMinutes - plannedMinutes : null,
      statusCounts: STATUS_ORDER.reduce<Record<TaskStatus, number>>(
        (counts, status) => {
          counts[status] = rows.reduce((sum, row) => sum + row.stats.statusCounts[status], 0);
          return counts;
        },
        { TODO: 0, IN_PROGRESS: 0, BLOCKED: 0, COMPLETED: 0 },
      ),
    };
  }, [rows]);

  const chartSignature = rows.map((row) => `${row.goal.goalId}:${percentOf(row.stats.completionRate)}`).join(',');

  useEffect(() => {
    if (!host.current || rows.length === 0) return;
    const chart = echarts.init(host.current);
    chart.setOption({
      aria: { enabled: true },
      color: [token.colorPrimary],
      tooltip: { trigger: 'axis', valueFormatter: (value: number) => `${value}%` },
      grid: { left: 48, right: 24, top: 24, bottom: 40 },
      xAxis: {
        type: 'category',
        data: rows.map((row) => row.goal.title),
        axisLabel: { interval: 0, overflow: 'truncate', width: 110 },
      },
      yAxis: { type: 'value', min: 0, max: 100, axisLabel: { formatter: '{value}%' } },
      series: [
        {
          type: 'bar',
          data: rows.map((row) => percentOf(row.stats.completionRate)),
          name: '完成率',
          barMaxWidth: 48,
        },
      ],
    });
    const onResize = () => chart.resize();
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      chart.dispose();
    };
  }, [chartSignature, rows, token.colorPrimary]);

  const columns: TableColumnsType<GoalStatRow> = [
    {
      title: '目标',
      key: 'goal',
      render: (_, row) => <Link to={`/goals/${row.goal.goalId}`}>{row.goal.title}</Link>,
    },
    {
      title: '任务',
      key: 'tasks',
      width: 110,
      render: (_, row) => `${row.stats.completedTasks} / ${row.stats.totalTasks}`,
    },
    {
      title: '完成率',
      key: 'rate',
      width: 190,
      render: (_, row) =>
        row.stats.completionRate === null ? (
          <Typography.Text type="secondary">—（无任务）</Typography.Text>
        ) : (
          <Flex align="center" gap={8}>
            <Progress percent={percentOf(row.stats.completionRate)} size="small" style={{ width: 110 }} />
            <Typography.Text>{percentOf(row.stats.completionRate)}%</Typography.Text>
          </Flex>
        ),
    },
    {
      title: '逾期',
      key: 'overdue',
      width: 100,
      render: (_, row) =>
        row.stats.overdueTasks > 0 ? (
          <StatusTag tone="overdue">{`${row.stats.overdueTasks} 项`}</StatusTag>
        ) : (
          <Typography.Text type="secondary">0</Typography.Text>
        ),
    },
    { title: '预计分钟', key: 'planned', width: 100, render: (_, row) => row.stats.plannedMinutes },
    { title: '实际分钟', key: 'actual', width: 100, render: (_, row) => row.stats.actualMinutes },
    {
      title: '计划与实际差',
      key: 'difference',
      width: 130,
      render: (_, row) => minutes(row.stats.plannedActualDifference),
    },
  ];

  const chartLabel = rows.length
    ? `各目标完成率：${rows
        .map((row) => `${row.goal.title} ${percentOf(row.stats.completionRate)}%`)
        .join('，')}`
    : '还没有可统计的目标';

  const overdueFirst = totals.overdueTasks > 0;
  const anchorValue = overdueFirst ? totals.overdueTasks : totals.totalTasks;
  const anchorLabel = overdueFirst ? '逾期任务' : '已确认任务';
  const completion = totals.completionRate === null ? null : percentOf(totals.completionRate);
  const conclusion = overdueFirst
    ? `${totals.totalTasks} 个已确认任务中 ${totals.completedTasks} 个完成，${totals.overdueTasks} 个逾期，先处理逾期再推进其余任务。`
    : `${totals.totalTasks} 个已确认任务中 ${totals.completedTasks} 个完成，无逾期。`;

  return (
    <PageContainer
      title="统计"
      breadcrumb={[{ title: <Link to="/goals">目标列表</Link> }, { title: '统计' }]}
      extra={
        state.goals.length > 0 ? (
          <Space size={8}>
            <Button href="/goals">目标列表</Button>
            <Button onClick={() => setReloadKey((value) => value + 1)} disabled={statsLoading}>
              重新读取
            </Button>
          </Space>
        ) : null
      }
    >
      {loading || statsLoading ? (
        <DelayedSkeleton active label="正在读取各目标统计" rows={4} />
      ) : statsError ? (
        <Alert
          type="error"
          showIcon
          role="alert"
          title="统计读取失败"
          description={`${statsError}（没有用本地数字替代，表格与图表暂不显示。）`}
          action={
            <Button size="small" onClick={() => setReloadKey((value) => value + 1)}>
              重试
            </Button>
          }
        />
      ) : state.goals.length === 0 ? (
        <EmptyState
          title="还没有目标"
          description="先新建一个目标，确认初始计划后再回来统计。"
          actions={
            <Button type="primary" href="/goals/new">
              新建目标
            </Button>
          }
        />
      ) : totals.totalTasks === 0 ? (
        <EmptyState
          title="还没有已确认任务"
          description="目标已存在，但还没有已确认任务；先在「方案预览」确认初始计划。"
        />
      ) : (
        <>
          <MetricAnchor
            label={anchorLabel}
            labelId="dash-anchor-label"
            value={anchorValue}
            valueTestId="dash-anchor-value"
            conclusion={conclusion}
            tone={overdueFirst ? 'danger' : 'default'}
            facts={[
              { label: '完成率', value: completion === null ? '—（无任务）' : `${completion}%` },
              {
                label: '已完成 / 总任务',
                value: `${totals.completedTasks} / ${totals.totalTasks}`,
              },
              {
                label: '计划与实际差（分钟）',
                value: minutes(totals.plannedActualDifference),
                hint: `计划 ${totals.plannedMinutes} / 实际 ${totals.actualMinutes}`,
              },
            ]}
            meter={{
              percent: completion ?? 0,
              label: `整体完成率 ${completion ?? 0}%`,
              role: 'img',
            }}
          />

          <section className="dash-section" aria-labelledby="dash-chart-title">
            <h2 className="dash-section__title" id="dash-chart-title">
              各目标完成率
            </h2>
            <div ref={host} role="img" aria-label={chartLabel} className="dash-chart" />
          </section>

          <section className="dash-section" aria-labelledby="dash-detail-title">
            <h2 className="dash-section__title" id="dash-detail-title">
              目标明细
            </h2>
            <DataTable<GoalStatRow>
              rowKey={(row) => row.goal.goalId}
              size="small"
              columns={columns}
              dataSource={rows}
              pagination={false}
              scroll={{ x: 900 }}
            />
          </section>

          <section className="dash-section" aria-labelledby="dash-status-title">
            <h2 className="dash-section__title" id="dash-status-title">
              状态分布
            </h2>
            <ul className="dash-status">
              {STATUS_ORDER.map((status) => (
                <li key={status}>
                  <StatusDot tone={statusTone(status)} />
                  {STATUS_SHORT[status]}
                  <span className="tabular-nums">{totals.statusCounts[status]}</span>
                </li>
              ))}
            </ul>
          </section>

          <p className="dash-note">
            {real
              ? '数据来源：真实 stats 接口 GET /goals/{goalId}/stats（U-12 口径，逾期按 Asia/Shanghai 日历日计算）。待审建议不计入；读取失败不会用本地数字补造。'
              : '数据来源：演示模式，由浏览器内同一份已确认任务与执行记录按真实接口同口径计算；待审建议不计入。'}
            计划与实际差只统计有执行记录的目标，不另存统计副本。
          </p>
        </>
      )}
    </PageContainer>
  );
}
