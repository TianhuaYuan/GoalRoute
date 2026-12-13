import { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import type { V2ExecutionLogItem, V2GoalSummary, V2TaskItem } from '../workspace/v2DemoData';

interface ReviewAnalyticsPanelProps {
  goal: V2GoalSummary;
  tasks: V2TaskItem[];
  logs: V2ExecutionLogItem[];
  dark: boolean;
}

export function ReviewAnalyticsPanel({ goal, tasks, logs, dark }: ReviewAnalyticsPanelProps) {
  const trendRef = useRef<HTMLDivElement | null>(null);
  const donutRef = useRef<HTMLDivElement | null>(null);

  const completedCount = tasks.filter((t) => t.status === 'COMPLETED').length;
  const inProgressCount = tasks.filter((t) => t.status === 'IN_PROGRESS').length;
  const blockedCount = tasks.filter((t) => t.status === 'BLOCKED').length;
  const todoCount = tasks.filter((t) => t.status === 'TODO').length;
  const totalPlanned = tasks.reduce((sum, t) => sum + t.plannedMinutes, 0);
  const totalActual = tasks.reduce((sum, t) => sum + t.actualMinutes, 0);
  const completionPct = tasks.length > 0 ? Math.round((completedCount / tasks.length) * 100) : 0;

  useEffect(() => {
    const trendEl = trendRef.current;
    const donutEl = donutRef.current;
    if (!trendEl || !donutEl || typeof window === 'undefined') return;
    // Guard jsdom environment where canvas context is absent
    if (navigator.userAgent.includes('jsdom')) return;

    const textColor = dark ? '#94a3b8' : '#475569';
    const gridColor = dark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.08)';

    const trendChart = echarts.init(trendEl);
    trendChart.setOption({
      animationDuration: 350,
      backgroundColor: 'transparent',
      tooltip: { trigger: 'axis' },
      legend: {
        top: 0,
        right: 0,
        textStyle: { color: textColor, fontSize: 11 },
      },
      grid: { left: 36, right: 16, top: 34, bottom: 26 },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: ['第1周', '第2周', '第3周(预测)', '第4周(预测)'],
        axisLine: { lineStyle: { color: gridColor } },
        axisLabel: { color: textColor, fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        name: '分钟',
        nameTextStyle: { color: textColor, fontSize: 10 },
        splitLine: { lineStyle: { color: gridColor, type: 'dashed' } },
        axisLabel: { color: textColor, fontSize: 11 },
      },
      series: [
        {
          name: '计划投入',
          type: 'line',
          smooth: true,
          symbol: 'circle',
          symbolSize: 7,
          data: [240, 270, 260, 220],
          lineStyle: { width: 2.5, color: '#3b82f6' },
          itemStyle: { color: '#3b82f6' },
          areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: 'rgba(59,130,246,0.32)' },
              { offset: 1, color: 'rgba(59,130,246,0.01)' },
            ]),
          },
        },
        {
          name: '实际投入',
          type: 'line',
          smooth: true,
          symbol: 'circle',
          symbolSize: 7,
          data: [225, totalActual, null, null],
          lineStyle: { width: 2.5, color: '#10b981' },
          itemStyle: { color: '#10b981' },
          areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: 'rgba(16,185,129,0.28)' },
              { offset: 1, color: 'rgba(16,185,129,0.01)' },
            ]),
          },
        },
      ],
    });

    const donutChart = echarts.init(donutEl);
    donutChart.setOption({
      backgroundColor: 'transparent',
      tooltip: { trigger: 'item' },
      series: [
        {
          type: 'pie',
          radius: ['58%', '80%'],
          avoidLabelOverlap: true,
          label: { show: false },
          data: [
            { value: completedCount, name: '已完成', itemStyle: { color: '#10b981' } },
            { value: inProgressCount, name: '进行中', itemStyle: { color: '#3b82f6' } },
            { value: blockedCount, name: '受阻', itemStyle: { color: '#f43f5e' } },
            { value: todoCount, name: '待推进', itemStyle: { color: dark ? '#334155' : '#cbd5e1' } },
          ],
        },
      ],
    });

    const handleResize = () => {
      trendChart.resize();
      donutChart.resize();
    };
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      trendChart.dispose();
      donutChart.dispose();
    };
  }, [blockedCount, completedCount, dark, inProgressCount, todoCount, totalActual]);

  return (
    <div className="gr-v2-scroll flex-1 overflow-y-auto px-5 py-6 sm:px-8">
      <div className="mx-auto max-w-[1060px] space-y-5">
        {/* Bento KPI Strip */}
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="gr-v2-card rounded-2xl p-5">
            <p className="text-xs text-[var(--m3-on-surface-muted)]">路线达成进度</p>
            <p className="gr-v2-nums gr-v2-gradient-text mt-1.5 text-[28px] font-bold">
              {completionPct}%
            </p>
            <p className="gr-v2-nums mt-1 text-xs text-[var(--m3-on-surface-variant)]">
              已完成 {completedCount} / {tasks.length} 项任务
            </p>
          </div>

          <div className="gr-v2-card rounded-2xl p-5">
            <p className="text-xs text-[var(--m3-on-surface-muted)]">累计实际投入 / 计划总量</p>
            <p className="gr-v2-nums mt-1.5 text-[28px] font-bold">
              {totalActual}{' '}
              <span className="text-sm font-normal text-[var(--m3-on-surface-muted)]">/ {totalPlanned} 分钟</span>
            </p>
            <p className="gr-v2-nums mt-1 text-xs text-[var(--m3-on-surface-variant)]">
              执行投入比 {totalPlanned > 0 ? Math.round((totalActual / totalPlanned) * 100) : 0}%
            </p>
          </div>

          <div className="gr-v2-card rounded-2xl p-5">
            <p className="text-xs text-[var(--m3-on-surface-muted)]">每周可用上限</p>
            <p className="gr-v2-nums mt-1.5 text-[28px] font-bold">{goal.weeklyCapacityMinutes} 分钟</p>
            <p className="mt-1 text-xs text-[var(--m3-success)]">当前排期处于健康安全区内</p>
          </div>
        </div>

        {/* Real Apache ECharts 6 Visual Analytics Grid */}
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="gr-v2-card rounded-2xl p-5 lg:col-span-8">
            <h2 className="text-[14px] font-semibold text-[var(--m3-on-surface)]">每周计划与实际投入趋势</h2>
            <p className="mt-0.5 text-xs text-[var(--m3-on-surface-muted)]">
              实时对比各周计划排期与真实执行投入（Apache ECharts 6）
            </p>
            <div ref={trendRef} className="mt-3 h-[220px] w-full" />
          </div>

          <div className="gr-v2-card flex flex-col justify-between rounded-2xl p-5 lg:col-span-4">
            <div>
              <h2 className="text-[14px] font-semibold text-[var(--m3-on-surface)]">任务状态分布</h2>
              <p className="mt-0.5 text-xs text-[var(--m3-on-surface-muted)]">实时统计当前目标全阶段健康度</p>
            </div>
            <div ref={donutRef} className="h-[175px] w-full" />
            <div className="gr-v2-nums grid grid-cols-2 gap-2 text-xs text-[var(--m3-on-surface-variant)]">
              <span>已完成：{completedCount}</span>
              <span>进行中：{inProgressCount}</span>
              <span>受阻：{blockedCount}</span>
              <span>待推进：{todoCount}</span>
            </div>
          </div>
        </div>

        {/* Execution & Blocker Log Feed */}
        <section
          aria-label="近期执行复盘记录"
          className="gr-v2-card overflow-hidden rounded-2xl"
        >
          <div
            className="flex items-center justify-between px-5 py-3 text-[13px] font-semibold"
            style={{ borderBottom: '1px solid var(--m3-hairline)' }}
          >
            <span>近期执行与受阻记录</span>
            <span className="gr-v2-nums text-xs font-normal text-[var(--m3-on-surface-muted)]">
              {logs.length} 条记录
            </span>
          </div>
          <div className="divide-y divide-[var(--m3-hairline)]">
            {logs.length === 0 ? (
              <p className="px-5 py-8 text-center text-xs text-[var(--m3-on-surface-muted)]">
                暂无执行记录，点击路线节点即可快速记录投入时长。
              </p>
            ) : (
              logs.map((log) => {
                const task = tasks.find((t) => t.id === log.taskId);
                return (
                  <div key={log.id} className="flex flex-wrap items-start justify-between gap-2 px-5 py-3.5 text-xs">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="rounded-full px-2.5 py-0.5 font-medium"
                          style={{
                            backgroundColor:
                              log.outcome === '受阻原因' ? 'var(--m3-danger-container)' : 'var(--m3-success-container)',
                            color: log.outcome === '受阻原因' ? 'var(--m3-danger)' : 'var(--m3-success)',
                          }}
                        >
                          {log.outcome} · {log.actualMinutes} 分钟
                        </span>
                        <span className="font-medium text-[var(--m3-on-surface)]">{task?.title ?? '任务'}</span>
                      </div>
                      <p className="text-[var(--m3-on-surface-variant)]">{log.note}</p>
                    </div>
                    <span className="shrink-0 text-[11px] text-[var(--m3-on-surface-muted)]">{log.recordedAt}</span>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
