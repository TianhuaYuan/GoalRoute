import { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import type { V2ExecutionLogItem, V2GoalSummary, V2TaskItem } from '../workspace/v2DemoData';
import type { V2Analytics } from '../workspace/v2Store';

interface ReviewAnalyticsPanelProps {
  goal: V2GoalSummary;
  tasks: V2TaskItem[];
  logs: V2ExecutionLogItem[];
  dark: boolean;
  /** 真实数据序列；缺省时沿用演示序列 */
  analytics?: V2Analytics | null;
}

export function ReviewAnalyticsPanel({ goal, tasks, logs, dark, analytics = null }: ReviewAnalyticsPanelProps) {
  const trendRef = useRef<HTMLDivElement | null>(null);
  const radarRef = useRef<HTMLDivElement | null>(null);
  const activityRef = useRef<HTMLDivElement | null>(null);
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
    const radarEl = radarRef.current;
    const activityEl = activityRef.current;
    const donutEl = donutRef.current;
      if (!trendEl || !activityEl || !donutEl || typeof window === 'undefined') return;
      if (navigator.userAgent.includes('jsdom')) return;

      const textColor = dark ? '#94a3b8' : '#475569';
      const gridColor = dark ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.08)';
      const plannedSeries = analytics
        ? analytics.weeks.map((week) => week.plannedMinutes)
        : [240, 270, 260, 220];
      const actualSeries = analytics
        ? analytics.weeks.map((week) => week.actualMinutes)
        : [225, totalActual, null, null];
      const weekLabels = analytics
        ? analytics.weeks.map((week) => week.label)
        : ['第1周', '第2周', '第3周(预测)', '第4周(预测)'];
      const dailySeries = analytics ? analytics.dailyMinutes : [45, 60, 30, 0, 30, 45, 0];

    const trendChart = echarts.init(trendEl);
    trendChart.setOption({
      animationDuration: 350,
      backgroundColor: 'transparent',
      tooltip: { trigger: 'axis' },
      legend: { top: 0, right: 0, textStyle: { color: textColor, fontSize: 11 } },
      grid: { left: 36, right: 16, top: 32, bottom: 24 },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: weekLabels,
        axisLine: { lineStyle: { color: gridColor } },
        axisLabel: { color: textColor, fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: gridColor, type: 'dashed' } },
        axisLabel: { color: textColor, fontSize: 11 },
      },
      series: [
        {
          name: '计划投入',
          type: 'line',
          smooth: true,
          symbolSize: 7,
          data: plannedSeries,
          lineStyle: { width: 2.5, color: '#60a5fa' },
          itemStyle: { color: '#60a5fa' },
          areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: 'rgba(96,165,250,0.36)' },
              { offset: 1, color: 'rgba(96,165,250,0.01)' },
            ]),
          },
        },
        {
          name: '实际投入',
          type: 'line',
          smooth: true,
          symbolSize: 7,
          data: actualSeries,
          lineStyle: { width: 2.5, color: '#34d399' },
          itemStyle: { color: '#34d399' },
          areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: 'rgba(52,211,153,0.32)' },
              { offset: 1, color: 'rgba(52,211,153,0.01)' },
            ]),
          },
        },
      ],
    });

    // 雷达图没有真实数据来源，仅在演示序列下展示
    const radarChart = radarEl ? echarts.init(radarEl) : null;
    radarChart?.setOption({
      animationDuration: 350,
      backgroundColor: 'transparent',
      radar: {
        radius: '64%',
        indicator: [
          { name: '进度达成', max: 100 },
          { name: '专注投入', max: 100 },
          { name: '抗阻恢复', max: 100 },
          { name: '预算契合', max: 100 },
          { name: '节奏稳定', max: 100 },
        ],
        axisName: { color: textColor, fontSize: 11 },
        splitArea: { areaStyle: { color: ['transparent', dark ? 'rgba(148,163,184,0.04)' : 'rgba(37,99,235,0.03)'] } },
        splitLine: { lineStyle: { color: gridColor } },
        axisLine: { lineStyle: { color: gridColor } },
      },
      series: [
        {
          type: 'radar',
          data: [
            {
              value: [Math.max(55, completionPct + 40), 78, blockedCount > 0 ? 64 : 92, 90, 84],
              name: '目标健康度',
              symbolSize: 6,
              lineStyle: { width: 2, color: '#8b5cf6' },
              itemStyle: { color: '#8b5cf6' },
              areaStyle: { color: 'rgba(139,92,246,0.28)' },
            },
          ],
        },
      ],
    });

    const activityChart = echarts.init(activityEl);
    activityChart.setOption({
      animationDuration: 350,
      backgroundColor: 'transparent',
      tooltip: { trigger: 'axis' },
      grid: { left: 32, right: 12, top: 14, bottom: 22 },
      xAxis: {
        type: 'category',
        data: ['周一', '周二', '周三', '周四', '周五', '周六', '周日'],
        axisLine: { lineStyle: { color: gridColor } },
        axisLabel: { color: textColor, fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: gridColor, type: 'dashed' } },
        axisLabel: { color: textColor, fontSize: 10 },
      },
      series: [
        {
          type: 'bar',
          barWidth: '46%',
          data: dailySeries,
          itemStyle: {
            borderRadius: [6, 6, 0, 0],
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: '#38bdf8' },
              { offset: 1, color: '#3b82f6' },
            ]),
          },
        },
      ],
    });

    const donutChart = echarts.init(donutEl);
    donutChart.setOption({
      animationDuration: 350,
      backgroundColor: 'transparent',
      tooltip: { trigger: 'item' },
      series: [
        {
          type: 'pie',
          radius: ['58%', '82%'],
          label: { show: false },
          data: [
            { value: completedCount, name: '已完成', itemStyle: { color: '#34d399' } },
            { value: inProgressCount, name: '进行中', itemStyle: { color: '#60a5fa' } },
            { value: blockedCount, name: '受阻', itemStyle: { color: '#fb7185' } },
            { value: todoCount, name: '待推进', itemStyle: { color: dark ? '#334155' : '#cbd5e1' } },
          ],
        },
      ],
    });

    const handleResize = () => {
      trendChart.resize();
      radarChart?.resize();
      activityChart.resize();
      donutChart.resize();
    };
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      trendChart.dispose();
      radarChart?.dispose();
      activityChart.dispose();
      donutChart.dispose();
    };
  }, [analytics, blockedCount, completedCount, completionPct, dark, inProgressCount, todoCount, totalActual]);

  return (
    <div className="gr-v2-scroll flex-1 overflow-y-auto px-5 py-6 sm:px-8">
      <div className="mx-auto max-w-[1120px] space-y-5">
        {/* Bento KPI Strip */}
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="gr-v2-card rounded-2xl p-5">
            <p className="text-xs text-[var(--m3-on-surface-muted)]">路线达成进度</p>
            <p className="gr-v2-nums gr-v2-gradient-text mt-1.5 text-[28px] font-bold">{completionPct}%</p>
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
            <p
              className="mt-1 text-xs"
              style={{
                color:
                  analytics && analytics.weekWithinCapacity === false
                    ? 'var(--m3-danger)'
                    : 'var(--m3-success)',
              }}
            >
              {!analytics
                ? '当前排期处于健康安全区内'
                : analytics.weekWithinCapacity === null
                  ? '本周没有排期数据'
                  : analytics.weekWithinCapacity
                    ? '本周计划在可用时间内'
                    : '本周计划超出可用时间'}
            </p>
          </div>
        </div>

        {/* 4-Chart Apache ECharts 6 Analytics Cockpit */}
        <div className="grid gap-5 lg:grid-cols-12">
          <div className={`gr-v2-card rounded-2xl p-5 ${analytics ? 'lg:col-span-12' : 'lg:col-span-7'}`}>
            <h2 className="text-[14px] font-semibold text-[var(--m3-on-surface)]">每周计划与实际投入趋势</h2>
            <p className="mt-0.5 text-xs text-[var(--m3-on-surface-muted)]">
              {analytics
                ? `各周计划取自排期，实际投入按执行记录归周，合计 ${actualTotalOf(analytics)} 分钟`
                : '实时对比各周计划排期与真实执行投入（Apache ECharts 6）'}
            </p>
            <div ref={trendRef} className="mt-2 h-[200px] w-full" />
          </div>

          {!analytics && (
          <div className="gr-v2-card rounded-2xl p-5 lg:col-span-5">
            <h2 className="text-[14px] font-semibold text-[var(--m3-on-surface)]">目标推进五维评估雷达</h2>
            <p className="mt-0.5 text-xs text-[var(--m3-on-surface-muted)]">综合进度、专注、抗阻、预算与节奏</p>
            <div ref={radarRef} className="mt-2 h-[200px] w-full" />
          </div>
          )}

          <div className="gr-v2-card rounded-2xl p-5 lg:col-span-7">
            <h2 className="text-[14px] font-semibold text-[var(--m3-on-surface)]">本周每日执行投入分布</h2>
            <p className="mt-0.5 text-xs text-[var(--m3-on-surface-muted)]">
              {analytics
                ? `单位：分钟 · 本周执行记录合计 ${analytics.dailyMinutes.reduce((sum, value) => sum + value, 0)} 分钟`
                : '单位：分钟 · 真实记录按日聚合'}
            </p>
            <div ref={activityRef} className="mt-2 h-[175px] w-full" />
          </div>

          <div className="gr-v2-card flex flex-col justify-between rounded-2xl p-5 lg:col-span-5">
            <div>
              <h2 className="text-[14px] font-semibold text-[var(--m3-on-surface)]">任务状态分布</h2>
              <p className="mt-0.5 text-xs text-[var(--m3-on-surface-muted)]">当前目标全阶段健康度</p>
            </div>
            <div className="flex items-center gap-4">
              <div ref={donutRef} className="h-[150px] w-[150px] shrink-0" />
              <div className="gr-v2-nums space-y-2 text-xs text-[var(--m3-on-surface-variant)]">
                {[
                  { label: '已完成', count: completedCount, color: '#34d399' },
                  { label: '进行中', count: inProgressCount, color: '#60a5fa' },
                  { label: '受阻', count: blockedCount, color: '#fb7185' },
                  { label: '待推进', count: todoCount, color: dark ? '#475569' : '#cbd5e1' },
                ].map((item) => (
                  <p key={item.label} className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: item.color }}
                    />
                    <span>
                      {item.label}：{item.count}
                    </span>
                  </p>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Execution Log Feed */}
        <section aria-label="近期执行复盘记录" className="gr-v2-card overflow-hidden rounded-2xl">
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
            {logs.map((log) => {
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
            })}
          </div>
        </section>
      </div>
    </div>
  );
}

function actualTotalOf(analytics: V2Analytics): number {
  return analytics.weeks.reduce((sum, week) => sum + (week.actualMinutes ?? 0), 0);
}
