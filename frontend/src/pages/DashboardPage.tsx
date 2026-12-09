import dayjs from 'dayjs';
import { init, use } from 'echarts/core';
import { BarChart } from 'echarts/charts';
import { GridComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { DelayedSkeleton } from '../components/DelayedSkeleton';
import { EmptyState } from '../components/EmptyState';
import { PageContainer } from '../components/PageContainer';
import { ProgressBar } from '../components/ProgressBar';
import { StatusDot, statusTone } from '../components/StatusTag';
import { Alert } from '../components/ui/alert';
import { Button } from '../components/ui/button';
import { useDemoStore } from '../store';
import { useThemeMode } from '../theme';
import { formatDateCN, formatMinutes, relativeDueLabel } from '../utils/format';
import type { Goal, GoalStats, TaskStatus } from '../types';

const STATUS_ORDER: TaskStatus[] = ['TODO', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED'];
use([BarChart, GridComponent, TooltipComponent, CanvasRenderer]);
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

function recordedDifference(value: number | null): string {
  if (value === null) return '暂无投入记录';
  if (value === 0) return '已记录用时与计划一致';
  return `已记录用时比计划${value > 0 ? '多' : '少'} ${formatMinutes(Math.abs(value))}`;
}

/** 当前站：第一个还有未完成任务的阶段序号；全部完成返回 null。 */
function currentStageNo(
  goalId: string,
  stages: { stageId: string; goalId: string; order: number }[],
  tasks: { stageId: string; status: TaskStatus }[],
): number | null {
  const own = stages.filter((stage) => stage.goalId === goalId).sort((a, b) => a.order - b.order);
  const firstOpen = own.find((stage) =>
    tasks.some((task) => task.stageId === stage.stageId && task.status !== 'COMPLETED'),
  );
  return firstOpen ? firstOpen.order : null;
}

function cssColor(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function GoalComparisonChart({ rows, dark, unit }: { rows: { title: string; value: number }[]; dark: boolean; unit: '%' | ' 分钟' }) {
  const ref = useRef<HTMLDivElement>(null);
  const signature = JSON.stringify(rows);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const chart = init(node);
    const ink = cssColor('--foreground', dark ? '#f2f4f7' : '#0a0a0a');
    const muted = cssColor('--muted-foreground', dark ? '#9198a1' : '#59636e');
    const accent = cssColor('--accent-strong', dark ? '#9aa6ff' : '#3d4ec9');
    const hairline = cssColor('--gr-hairline', dark ? '#2a2f39' : '#d1d9e0');
    const reduce =
      typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    chart.setOption({
      animation: !reduce,
      textStyle: {
        fontFamily: getComputedStyle(node).fontFamily,
      },
      grid: { left: 4, right: 48, top: 8, bottom: 4, containLabel: true },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'none' },
        confine: true,
        valueFormatter: (value: unknown) => `${String(value)}${unit}`,
      },
      xAxis: {
        type: 'value',
        max: unit === '%' ? 100 : undefined,
        axisLabel: { color: muted, fontSize: 12, formatter: `{value}${unit === '%' ? '%' : ''}` },
        splitLine: { lineStyle: { color: hairline } },
        axisLine: { show: false },
        axisTick: { show: false },
      },
      yAxis: {
        type: 'category',
        data: rows.map((row) => row.title),
        inverse: true,
        axisLabel: { color: ink, fontSize: 13, width: 140, overflow: 'truncate' },
        axisLine: { show: false },
        axisTick: { show: false },
      },
      series: [
        {
          type: 'bar',
          data: rows.map((row) => row.value),
          barWidth: 8,
          itemStyle: { color: accent, borderRadius: 2 },
          label: { show: true, position: 'right', formatter: `{c}${unit}`, color: ink, fontSize: 12 },
        },
      ],
    });
    const onResize = () => chart.resize();
    window.addEventListener('resize', onResize);
    const frame = window.requestAnimationFrame(onResize);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', onResize);
      chart.dispose();
    };
    // signature 已覆盖 rows 的内容；rows 身份每次渲染都会变，不能放进依赖。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, dark, unit]);

  const height = Math.max(160, rows.length * 40 + 24);
  return (
    <div
      ref={ref}
      className="w-full"
      style={{ height }}
      role="img"
      aria-label={unit === '%' ? '各目标完成率图' : '各目标已记录用时图'}
    />
  );
}

export function DashboardPage() {
  const { state, loading, error, reset, getStats } = useDemoStore();
  const { dark } = useThemeMode();
  const [byGoal, setByGoal] = useState<Record<string, GoalStats>>({});
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [measure, setMeasure] = useState<'completion' | 'minutes'>('completion');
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
    void Promise.all(goalIds.map(async (goalId) => [goalId, await getStats(goalId)] as const))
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

  const completion = totals.completionRate === null ? null : percentOf(totals.completionRate);
  const overdueFirst = totals.overdueTasks > 0;

  const focus = useMemo(() => {
    if (rows.length === 0) return null;
    return [...rows]
      .sort((a, b) => {
        const overdue = b.stats.overdueTasks - a.stats.overdueTasks;
        if (overdue !== 0) return overdue;
        return percentOf(a.stats.completionRate) - percentOf(b.stats.completionRate);
      })
      .at(0)!;
  }, [rows]);

  const focusStage = focus ? currentStageNo(focus.goal.goalId, state.stages, state.tasks) : null;
  const focusDueSoon = focus
    ? state.tasks.filter(
        (task) =>
          task.goalId === focus.goal.goalId &&
          task.status !== 'COMPLETED' &&
          task.dueDate !== null &&
          dayjs(task.dueDate).diff(dayjs().startOf('day'), 'day') >= 0 &&
          dayjs(task.dueDate).diff(dayjs().startOf('day'), 'day') <= 3,
      ).length
    : 0;

  const bands = rows.map((row) => ({
    goal: row.goal,
    stats: row.stats,
    percent: percentOf(row.stats.completionRate),
  }));

  const chartLabel = rows.length
    ? `各目标完成率：${rows
        .map((row) => `${row.goal.title} ${percentOf(row.stats.completionRate)}%`)
        .join('，')}`
    : '还没有可统计的目标';

  const headerActions =
    state.goals.length > 0 ? (
      <>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setReloadKey((value) => value + 1)}
          disabled={statsLoading}
        >
          重新读取
        </Button>
        <Button asChild size="sm">
          <Link to="/goals/new">新建目标</Link>
        </Button>
      </>
    ) : null;

  const weekStart = dayjs().startOf('day').subtract((dayjs().day() + 6) % 7, 'day');
  const weekLogs = state.logs.filter((log) => dayjs(log.recordedAt).isAfter(weekStart));
  const weekMinutes = weekLogs.reduce((sum, log) => sum + log.actualMinutes, 0);

  const goalTitles = new Map(state.goals.map((goal) => [goal.goalId, goal.title]));
  const recentTasks = [...state.tasks]
    .sort((a, b) => {
      if (a.dueDate === b.dueDate) return 0;
      if (a.dueDate === null) return 1;
      if (b.dueDate === null) return -1;
      return a.dueDate.localeCompare(b.dueDate);
    })
    .slice(0, 3);



  return (
    <PageContainer title="统计" extra={headerActions}>
      {error ? (
        <EmptyState
          variant="error"
          title="统计读取失败"
          description="点「重试」再读一次。"
          result="读到之后，完成率和投入会回到这里。"
          actions={
            <Button variant="outline" onClick={() => void reset()}>
              重试
            </Button>
          }
        />
      ) : loading || statsLoading ? (
        <DelayedSkeleton active label="正在读取各目标统计" rows={4} />
      ) : statsError ? (
        <Alert
          tone="error"
          title="统计读取失败"
          description="点「重试」再读一次。"
          result="读到之后，各目标的完成率会回到这里。"
          action={
            <Button size="sm" variant="outline" onClick={() => setReloadKey((value) => value + 1)}>
              重试
            </Button>
          }
        />
      ) : state.goals.length === 0 ? (
        <EmptyState
          title="还没有目标"
          description="先新建一个目标。"
          result="建好并有任务之后，完成率和投入会汇总在这里。"
          actions={
            <Button asChild>
              <Link to="/goals/new">新建目标</Link>
            </Button>
          }
        />
      ) : totals.totalTasks === 0 ? (
        <EmptyState
          title="还没有任务"
          description="去目标列表，为某个目标生成方案。"
          result="确认之后，各目标的完成率会出现在这里。"
          actions={
            <Button asChild>
              <Link to="/goals">去目标列表</Link>
            </Button>
          }
        />
      ) : (
        <div className="atlas-report">
          <dl className="studio-report-totals" aria-label="累计统计">
            <div><dt>整体完成率</dt><dd>{completion ?? 0}%</dd></div>
            <div><dt>已完成任务</dt><dd>{totals.completedTasks}<small> / {totals.totalTasks}</small></dd></div>
            <div><dt>累计记录</dt><dd>{formatMinutes(totals.actualMinutes)}</dd></div>
            <div><dt>逾期任务</dt><dd>{totals.overdueTasks}<small> 项</small></dd></div>
          </dl>
          <section aria-labelledby="dash-band-title" className="atlas-report-chart">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 id="dash-band-title" className="m-0 text-lg font-semibold text-foreground">
                  {measure === 'completion' ? '各目标完成率' : '各目标已记录用时'}
                </h2>
                <p className="m-0 mt-1 text-xs text-muted-foreground tabular-nums">
                  {totals.completedTasks} / {totals.totalTasks} 项已完成
                </p>
              </div>
              <div className="studio-segment" role="group" aria-label="比较指标">
                <Button size="sm" variant="ghost" aria-pressed={measure === 'completion'} onClick={() => setMeasure('completion')}>完成率</Button>
                <Button size="sm" variant="ghost" aria-pressed={measure === 'minutes'} onClick={() => setMeasure('minutes')}>已记录用时</Button>
              </div>
            </div>
            <GoalComparisonChart
              dark={dark} unit={measure === 'completion' ? '%' : ' 分钟'}
              rows={bands.map((band) => ({ title: band.goal.title, value: measure === 'completion' ? band.percent : band.stats.actualMinutes }))}
            />
            {measure === 'minutes' ? <ul aria-label="各目标已记录用时" className="studio-time-list">
              {bands.map((band) => <li key={band.goal.goalId}><Link to={`/goals/${band.goal.goalId}/execution`}>{band.goal.title}</Link><strong>{formatMinutes(band.stats.actualMinutes)}</strong></li>)}
            </ul> : <ul aria-label={chartLabel} className="m-0 mt-4 list-none border-t border-[var(--gr-hairline)] p-0">
              {bands.map((band) => (
                <li key={band.goal.goalId} className="border-b border-[var(--gr-hairline)] py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <Link
                      to={`/goals/${band.goal.goalId}`}
                      className="min-w-0 text-sm font-medium text-foreground hover:underline"
                    >
                      {band.goal.title}
                    </Link>
                    <span className="shrink-0 text-sm font-medium tabular-nums text-foreground">{band.percent}%</span>
                  </div>
                  <div className="mt-2 max-w-[240px]">
                    <ProgressBar
                      size="sm"
                      track="neutral"
                      value={band.percent}
                      label={`${band.goal.title} 完成率 ${band.percent}%`}
                    />
                  </div>
                  <p className="m-0 mt-1 text-xs text-muted-foreground tabular-nums">
                    <span>
                      {band.stats.completedTasks} / {band.stats.totalTasks}
                    </span>
                    <span> 项</span>
                  </p>
                </li>
              ))}
            </ul>}
          </section>

          {focus ? (
            <section className="atlas-report-focus">
              <p className="gr-label m-0">当前推进</p>
              <Link
                to={`/goals/${focus.goal.goalId}`}
                className="mt-1 inline-flex text-lg leading-6 font-semibold text-foreground hover:underline"
              >
                {focus.goal.title}
              </Link>
              <p className="m-0 mt-1 max-w-[40em] text-xs leading-5 text-muted-foreground">
                {focus.goal.category} · 截止 {focus.goal.dueDate ? formatDateCN(focus.goal.dueDate) : '未设置'} · 每周{' '}
                {formatMinutes(focus.goal.weeklyAvailableMinutes)}
                {focusStage === null ? '' : ` · 第 ${focusStage} 阶段`}
                {focusDueSoon > 0 ? ` · 3 天内到期 ${focusDueSoon} 项` : ''}
              </p>
              <div className="mt-4 max-w-md">
                <div className="mb-1.5 flex items-baseline justify-between gap-3">
                  <p className="gr-label m-0">完成进度</p>
                  <p className="m-0 text-sm font-medium tabular-nums text-foreground">
                    {percentOf(focus.stats.completionRate)}%
                  </p>
                </div>
                <ProgressBar
                  track="neutral"
                  value={percentOf(focus.stats.completionRate)}
                  label="当前目标完成进度"
                />
              </div>
              <dl className="m-0 mt-4 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
                <div>
                  <dt className="text-xs text-muted-foreground">逾期</dt>
                  <dd
                    className={`m-0 mt-0.5 text-sm font-medium tabular-nums ${
                      focus.stats.overdueTasks > 0 ? 'text-[var(--gr-danger-fg)]' : 'text-foreground'
                    }`}
                  >
                    {focus.stats.overdueTasks}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">任务</dt>
                  <dd className="m-0 mt-0.5 text-sm font-medium tabular-nums text-foreground">
                    {focus.stats.completedTasks} / {focus.stats.totalTasks}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">计划</dt>
                  <dd className="m-0 mt-0.5 text-sm font-medium text-foreground">
                    {formatMinutes(focus.stats.plannedMinutes)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">已投入</dt>
                  <dd className="m-0 mt-0.5 text-sm font-medium text-foreground">
                    {formatMinutes(focus.stats.actualMinutes)}
                  </dd>
                </div>
              </dl>
            </section>
          ) : null}

          <section aria-labelledby="dash-detail-title">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="dash-detail-title" className="m-0 text-lg font-semibold text-foreground">
                目标明细
              </h2>
              <p className="m-0 text-xs text-muted-foreground">
                全部目标 ·{' '}
                <span className="text-sm font-medium tabular-nums text-foreground">
                  {recordedDifference(totals.plannedActualDifference)}
                </span>
              </p>
            </div>
            <ul className="m-0 list-none border-t border-[var(--gr-hairline)] p-0">
              {rows.map((row) => (
                <li key={row.goal.goalId} className="border-b border-[var(--gr-hairline)] py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <Link
                      to={`/goals/${row.goal.goalId}`}
                      className="min-w-0 text-sm font-medium text-foreground hover:underline"
                    >
                      {row.goal.title}
                    </Link>
                    <span className="shrink-0 text-sm tabular-nums text-foreground">
                      {percentOf(row.stats.completionRate)}%
                    </span>
                  </div>
                  <p className="m-0 mt-1 flex flex-col gap-0.5 text-xs leading-5 text-muted-foreground sm:flex-row sm:flex-wrap sm:gap-x-4">
                    <span>
                      任务{' '}
                      <span className="tabular-nums text-foreground">
                        {row.stats.completedTasks} / {row.stats.totalTasks}
                      </span>
                    </span>
                    <span>
                      逾期{' '}
                      <span
                        className={`tabular-nums ${
                          row.stats.overdueTasks > 0 ? 'text-[var(--gr-danger-fg)]' : 'text-foreground'
                        }`}
                      >
                        {row.stats.overdueTasks > 0 ? `${row.stats.overdueTasks} 项` : '—'}
                      </span>
                    </span>
                    <span>
                      预计时长 <span className="text-foreground">{formatMinutes(row.stats.plannedMinutes)}</span>
                    </span>
                    <span>
                      已投入 <span className="text-foreground">{formatMinutes(row.stats.actualMinutes)}</span>
                    </span>
                    <span>
                      <span className="tabular-nums text-foreground">{recordedDifference(row.stats.plannedActualDifference)}</span>
                    </span>
                  </p>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="dash-status-title" className="flex flex-col gap-3 sm:flex-row sm:items-baseline sm:justify-between">
            <h2 id="dash-status-title" className="m-0 text-lg font-semibold text-foreground">
              状态分布
            </h2>
            <ul className="m-0 flex list-none flex-col gap-1 p-0 sm:flex-row sm:flex-wrap sm:gap-x-6">
              {STATUS_ORDER.map((status) => (
                <li key={status} className="flex items-baseline gap-2 text-sm text-muted-foreground">
                  <StatusDot tone={statusTone(status)} />
                  {STATUS_SHORT[status]}
                  <span className="font-medium tabular-nums text-foreground">{totals.statusCounts[status]}</span>
                </li>
              ))}
            </ul>
            <p className="m-0 text-xs text-muted-foreground">
              本周投入{' '}
              <span className="tabular-nums text-foreground">
                {weekMinutes === 0 ? '0 分' : formatMinutes(weekMinutes)}
              </span>
              {overdueFirst ? ' · 有逾期，先处理当前推进' : ''}
            </p>
          </section>

          {recentTasks.length > 0 ? (
            <section aria-label="最近 3 条任务">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="m-0 text-lg font-semibold text-foreground">最近 3 条任务</h2>
                <Link to="/goals" className="text-xs text-muted-foreground hover:text-foreground hover:underline">
                  全部任务
                </Link>
              </div>
              <ul className="m-0 mt-2 list-none border-t border-[var(--gr-hairline)] p-0">
                {recentTasks.map((task) => {
                  const due = relativeDueLabel(task.dueDate, dayjs());
                  const overdue = due.startsWith('逾期');
                  return (
                    <li
                      key={task.taskId}
                      className="flex flex-col gap-0.5 border-b border-[var(--gr-hairline)] py-2.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3"
                    >
                      <Link
                        to={`/goals/${task.goalId}/tasks`}
                        className="min-w-0 text-sm font-medium text-foreground hover:underline"
                      >
                        {task.title}
                      </Link>
                      <span className="text-xs text-muted-foreground">
                        {goalTitles.get(task.goalId) ?? '未知目标'}
                        <span className={overdue ? ' text-[var(--gr-danger-fg)]' : ''}> · {due}</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
        </div>
      )}
    </PageContainer>
  );
}
