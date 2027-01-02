import { useCallback, useEffect, useRef, useState } from 'react';
import dayjs from 'dayjs';
import * as echarts from 'echarts';
import { getGlobalCalendar } from '../../api/client';
import {
  extractCurrentWeekSummary,
  useDataMutatedListener,
  type CurrentWeekSummary,
} from '../../shared/events/dataBus';
import { getChartPalette, readCssToken } from '../../shared/styles/themeTokens';
import { todayISO } from '../../utils/due';
import type { V2ExecutionLogItem, V2GoalSummary, V2TaskItem } from '../workspace/demoData';
import type { V2Analytics } from '../workspace/workspaceStore';

interface ReviewAnalyticsPanelProps {
  goal: V2GoalSummary;
  tasks: V2TaskItem[];
  logs: V2ExecutionLogItem[];
  dark: boolean;
  /** 真实数据序列；缺省时沿用演示序列 */
  analytics?: V2Analytics | null;
  /** 全站统一本周负荷摘要（与侧栏、首页、全局日程同源） */
  currentWeekSummary?: CurrentWeekSummary | null;
}

export function ReviewAnalyticsPanel({
  goal,
  tasks,
  logs,
  dark,
  analytics = null,
  currentWeekSummary: externalWeekSummary,
}: ReviewAnalyticsPanelProps) {
  const trendRef = useRef<HTMLDivElement | null>(null);
  const radarRef = useRef<HTMLDivElement | null>(null);
  const activityRef = useRef<HTMLDivElement | null>(null);
  const donutRef = useRef<HTMLDivElement | null>(null);
  const [localWeekSummary, setLocalWeekSummary] = useState<CurrentWeekSummary | null>(null);

  const syncWeekSummary = useCallback(() => {
    if (externalWeekSummary !== undefined) return;
    const base = dayjs(todayISO());
    const from = base.startOf('month').format('YYYY-MM-DD');
    const to = base.endOf('month').format('YYYY-MM-DD');
    void getGlobalCalendar(from, to)
      .then((res) => {
        const summary = extractCurrentWeekSummary(res);
        if (summary) setLocalWeekSummary(summary);
      })
      .catch(() => {
        // 离线回退到本目标数据
      });
  }, [externalWeekSummary]);

  useEffect(() => {
    syncWeekSummary();
  }, [syncWeekSummary]);

  useDataMutatedListener(() => {
    syncWeekSummary();
  });

  const activeWeekSummary = externalWeekSummary ?? localWeekSummary;

  const completedCount = tasks.filter((t) => t.status === 'COMPLETED').length;
  const inProgressCount = tasks.filter((t) => t.status === 'IN_PROGRESS').length;
  const blockedCount = tasks.filter((t) => t.status === 'BLOCKED').length;
  const todoCount = tasks.filter((t) => t.status === 'TODO').length;
  const totalPlanned = tasks.reduce((sum, t) => sum + t.plannedMinutes, 0);
  const totalActual = tasks.reduce((sum, t) => sum + t.actualMinutes, 0);
  const completionPct = tasks.length > 0 ? Math.round((completedCount / tasks.length) * 100) : 0;

  const weekPlannedMinutes = activeWeekSummary?.plannedMinutes ?? totalPlanned;
  const weekCapacityMinutes = activeWeekSummary?.capacityMinutes ?? goal.weeklyCapacityMinutes;
  const weekLoadPct =
    activeWeekSummary
      ? Math.round(activeWeekSummary.ratio * 100)
      : weekCapacityMinutes > 0
        ? Math.round((weekPlannedMinutes / weekCapacityMinutes) * 100)
        : 0;
  const isOverCapacity =
    activeWeekSummary !== null
      ? activeWeekSummary.ratio > 1
      : analytics?.weekWithinCapacity === false;

  useEffect(() => {
    const trendEl = trendRef.current;
    const radarEl = radarRef.current;
    const activityEl = activityRef.current;
    const donutEl = donutRef.current;
    if (!trendEl || !activityEl || !donutEl || typeof window === 'undefined') return;
    if (navigator.userAgent.includes('jsdom')) return;

    const palette = getChartPalette();
    const textColor = palette.axis;
    const gridColor = palette.grid;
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
      animationDuration: 200,
      backgroundColor: 'transparent',
      tooltip: { trigger: 'axis' },
      legend: { top: 0, right: 0, textStyle: { color: textColor, fontSize: 13 } },
      grid: { left: 42, right: 16, top: 36, bottom: 26 },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: weekLabels,
        axisLine: { lineStyle: { color: gridColor } },
        axisLabel: { color: textColor, fontSize: 13 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: gridColor, type: 'dashed' } },
        axisLabel: { color: textColor, fontSize: 13 },
      },
      series: [
        {
          name: '计划投入',
          type: 'line',
          smooth: true,
          symbolSize: 7,
          data: plannedSeries,
          lineStyle: { width: 2.5, color: palette.accent },
          itemStyle: { color: palette.accent },
          areaStyle: { color: readCssToken('--gr-accent-soft') },
        },
        {
          name: '实际投入',
          type: 'line',
          smooth: true,
          symbolSize: 7,
          data: actualSeries,
          lineStyle: { width: 2.5, color: palette.success },
          itemStyle: { color: palette.success },
          areaStyle: { color: readCssToken('--gr-success-soft') },
        },
      ],
    });

    const radarChart = radarEl ? echarts.init(radarEl) : null;
    radarChart?.setOption({
      animationDuration: 200,
      backgroundColor: 'transparent',
      radar: {
        radius: '62%',
        indicator: [
          { name: '进度达成', max: 100 },
          { name: '专注投入', max: 100 },
          { name: '抗阻恢复', max: 100 },
          { name: '预算契合', max: 100 },
          { name: '节奏稳定', max: 100 },
        ],
        axisName: { color: textColor, fontSize: 13 },
        splitArea: { areaStyle: { color: ['transparent', readCssToken('--bg-elevated')] } },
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
              lineStyle: { width: 2, color: palette.ai },
              itemStyle: { color: palette.ai },
              areaStyle: { color: readCssToken('--gr-ai-soft') },
            },
          ],
        },
      ],
    });

    const activityChart = echarts.init(activityEl);
    activityChart.setOption({
      animationDuration: 200,
      backgroundColor: 'transparent',
      tooltip: { trigger: 'axis' },
      grid: { left: 38, right: 12, top: 16, bottom: 26 },
      xAxis: {
        type: 'category',
        data: ['周一', '周二', '周三', '周四', '周五', '周六', '周日'],
        axisLine: { lineStyle: { color: gridColor } },
        axisLabel: { color: textColor, fontSize: 13 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: gridColor, type: 'dashed' } },
        axisLabel: { color: textColor, fontSize: 13 },
      },
      series: [
        {
          type: 'bar',
          barWidth: '46%',
          data: dailySeries,
          itemStyle: {
            borderRadius: [6, 6, 0, 0],
            color: palette.accent,
          },
        },
      ],
    });

    const donutChart = echarts.init(donutEl);
    donutChart.setOption({
      animationDuration: 200,
      backgroundColor: 'transparent',
      tooltip: { trigger: 'item' },
      series: [
        {
          type: 'pie',
          radius: ['58%', '82%'],
          label: { show: false },
          data: [
            { value: completedCount, name: '已完成', itemStyle: { color: palette.success } },
            { value: inProgressCount, name: '进行中', itemStyle: { color: palette.accent } },
            { value: blockedCount, name: '受阻', itemStyle: { color: palette.danger } },
            { value: todoCount, name: '待推进', itemStyle: { color: readCssToken('--gr-border-strong') } },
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
  }, [
    analytics,
    blockedCount,
    completedCount,
    completionPct,
    dark,
    inProgressCount,
    todoCount,
    totalActual,
  ]);

  return (
    <div className="gr-v2-scroll flex-1 overflow-y-auto px-5 py-6 sm:px-8">
      <div className="mx-auto max-w-[1120px] space-y-5">
        {/* KPI Summary Strip */}
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="gr-surface-card rounded-[var(--gr-r-card)] p-5">
            <p className="text-[13px] font-medium text-[var(--gr-text-muted)]">路线达成进度</p>
            <p className="gr-v2-nums mt-1.5 text-[28px] font-[650] leading-tight text-[var(--gr-accent-text)]">
              {completionPct}%
            </p>
            <p className="gr-v2-nums mt-1.5 text-[13px] text-[var(--gr-text-secondary)]">
              已完成 {completedCount} / {tasks.length} 项任务
            </p>
          </div>

          <div className="gr-surface-card rounded-[var(--gr-r-card)] p-5">
            <p className="text-[13px] font-medium text-[var(--gr-text-muted)]">
              累计实际投入 / 计划总量
            </p>
            <p className="gr-v2-nums mt-1.5 text-[28px] font-[650] leading-tight text-[var(--gr-text)]">
              {totalActual}{' '}
              <span className="text-[14.5px] font-normal text-[var(--gr-text-muted)]">
                / {totalPlanned} 分钟
              </span>
            </p>
            <p className="gr-v2-nums mt-1.5 text-[13px] text-[var(--gr-text-secondary)]">
              执行投入比 {totalPlanned > 0 ? Math.round((totalActual / totalPlanned) * 100) : 0}%
            </p>
          </div>

          <div className="gr-surface-card rounded-[var(--gr-r-card)] p-5">
            <p className="text-[13px] font-medium text-[var(--gr-text-muted)]">本周全盘负荷</p>
            <p className="gr-v2-nums mt-1.5 text-[28px] font-[650] leading-tight text-[var(--gr-text)]">
              {weekLoadPct}%{' '}
              <span className="text-[14.5px] font-normal text-[var(--gr-text-muted)]">
                {weekPlannedMinutes} / {weekCapacityMinutes} 分钟
              </span>
            </p>
            <p
              className="mt-1.5 text-[13px] font-medium"
              style={{
                color: isOverCapacity ? 'var(--gr-danger)' : 'var(--gr-success)',
              }}
            >
              {isOverCapacity
                ? '本周计划超出可用预算，建议在推演沙盘重排'
                : '本周排期处于健康安全区内'}
            </p>
          </div>
        </div>

        {/* 4-Chart Analytics Cockpit */}
        <div className="grid gap-5 lg:grid-cols-12">
          <div
            className={`gr-surface-card rounded-[var(--gr-r-card)] p-5 sm:p-6 ${
              analytics ? 'lg:col-span-12' : 'lg:col-span-7'
            }`}
          >
            <h2 className="text-[16px] font-semibold text-[var(--gr-text)]">
              每周计划与实际投入趋势
            </h2>
            <p className="mt-1 text-[13px] text-[var(--gr-text-muted)]">
              {analytics
                ? `各周计划取自排期，实际投入按执行记录归周，合计 ${actualTotalOf(analytics)} 分钟`
                : '实时对比各周计划排期与真实执行投入'}
            </p>
            <div ref={trendRef} className="mt-3 h-[210px] w-full" />
          </div>

          {!analytics && (
            <div className="gr-surface-card rounded-[var(--gr-r-card)] p-5 sm:p-6 lg:col-span-5">
              <h2 className="text-[16px] font-semibold text-[var(--gr-text)]">
                目标推进五维评估雷达
              </h2>
              <p className="mt-1 text-[13px] text-[var(--gr-text-muted)]">
                综合进度、专注、抗阻、预算与节奏
              </p>
              <div ref={radarRef} className="mt-3 h-[210px] w-full" />
            </div>
          )}

          <div className="gr-surface-card rounded-[var(--gr-r-card)] p-5 sm:p-6 lg:col-span-7">
            <h2 className="text-[16px] font-semibold text-[var(--gr-text)]">
              本周每日执行投入分布
            </h2>
            <p className="mt-1 text-[13px] text-[var(--gr-text-muted)]">
              {analytics
                ? `单位：分钟 · 本周执行记录合计 ${analytics.dailyMinutes.reduce((sum, value) => sum + value, 0)} 分钟`
                : '单位：分钟 · 真实记录按日聚合'}
            </p>
            <div ref={activityRef} className="mt-3 h-[185px] w-full" />
          </div>

          <div className="gr-surface-card flex flex-col justify-between rounded-[var(--gr-r-card)] p-5 sm:p-6 lg:col-span-5">
            <div>
              <h2 className="text-[16px] font-semibold text-[var(--gr-text)]">任务状态分布</h2>
              <p className="mt-1 text-[13px] text-[var(--gr-text-muted)]">当前目标全阶段健康度</p>
            </div>
            <div className="mt-3 flex items-center gap-5">
              <div ref={donutRef} className="h-[156px] w-[156px] shrink-0" />
              <div className="gr-v2-nums space-y-2.5 text-[13.5px] text-[var(--gr-text-secondary)]">
                {[
                  { label: '已完成', count: completedCount, color: 'var(--gr-success)' },
                  { label: '进行中', count: inProgressCount, color: 'var(--gr-accent)' },
                  { label: '受阻', count: blockedCount, color: 'var(--gr-danger)' },
                  { label: '待推进', count: todoCount, color: 'var(--gr-border-strong)' },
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
        <section
          aria-label="近期执行复盘记录"
          className="gr-surface-card overflow-hidden rounded-[var(--gr-r-card)]"
        >
          <div className="flex items-center justify-between border-b border-[var(--gr-border)] px-5 py-3.5 text-[14.5px] font-semibold text-[var(--gr-text)]">
            <span>近期执行与受阻记录</span>
            <span className="gr-v2-nums text-[13px] font-normal text-[var(--gr-text-muted)]">
              {logs.length} 条记录
            </span>
          </div>
          <div className="divide-y divide-[var(--gr-border)]">
            {logs.map((log) => {
              const task = tasks.find((t) => t.id === log.taskId);
              return (
                <div
                  key={log.id}
                  className="flex flex-wrap items-start justify-between gap-2 px-5 py-4 text-[13.5px]"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="rounded-[var(--gr-r-xs)] px-2.5 py-0.5 text-[13px] font-medium"
                        style={{
                          backgroundColor:
                            log.outcome === '受阻原因'
                              ? 'var(--gr-danger-soft)'
                              : 'var(--gr-success-soft)',
                          color:
                            log.outcome === '受阻原因'
                              ? 'var(--gr-danger)'
                              : 'var(--gr-success)',
                        }}
                      >
                        {log.outcome} · {log.actualMinutes} 分钟
                      </span>
                      <span className="font-semibold text-[var(--gr-text)]">
                        {task?.title ?? '任务'}
                      </span>
                    </div>
                    <p className="text-[14px] leading-[1.6] text-[var(--gr-text-secondary)]">
                      {log.note}
                    </p>
                  </div>
                  <span className="shrink-0 text-[13px] text-[var(--gr-text-muted)]">
                    {log.recordedAt}
                  </span>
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
