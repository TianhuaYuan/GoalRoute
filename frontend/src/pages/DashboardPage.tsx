import dayjs from 'dayjs';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { DelayedSkeleton } from '../components/DelayedSkeleton';
import { EmptyState } from '../components/EmptyState';
import { PageContainer } from '../components/PageContainer';
import { StatusDot, statusTone } from '../components/StatusTag';
import { Alert } from '../components/ui/alert';
import { BorderBeam } from '../components/ui/border-beam';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { NumberTicker } from '../components/ui/number-ticker';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table';
import { useDemoStore } from '../store';
import { relativeDueLabel } from '../utils/format';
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

/** 当前站：第一个还有未完成任务的阶段序号；全部完成返回 null。 */
function currentStageNo(goalId: string, stages: { stageId: string; goalId: string; order: number }[], tasks: { stageId: string; status: TaskStatus }[]): number | null {
  const own = stages.filter((stage) => stage.goalId === goalId).sort((a, b) => a.order - b.order);
  const firstOpen = own.find((stage) =>
    tasks.some((task) => task.stageId === stage.stageId && task.status !== 'COMPLETED'),
  );
  return firstOpen ? firstOpen.order : null;
}

export function DashboardPage() {
  const { state, loading, mode, getStats } = useDemoStore();
  const real = mode === 'api';
  const reduce = useReducedMotion();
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

  const completion = totals.completionRate === null ? null : percentOf(totals.completionRate);
  const overdueFirst = totals.overdueTasks > 0;
  const anchorValue = overdueFirst ? totals.overdueTasks : totals.totalTasks;
  const anchorLabel = overdueFirst ? '逾期任务' : '已确认任务';
  const conclusion = overdueFirst
    ? `${totals.totalTasks} 个已确认任务中 ${totals.completedTasks} 个完成，${totals.overdueTasks} 个逾期，先处理逾期再推进其余任务。`
    : `${totals.totalTasks} 个已确认任务中 ${totals.completedTasks} 个完成，无逾期。`;

  /** 当前推进：先看逾期，再看完成率最低，最后按目标顺序。 */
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
    share: totals.totalTasks === 0 ? 0 : row.stats.totalTasks / totals.totalTasks,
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

  const kpis: { label: string; value?: number; text?: string; hint: string }[] = [
    {
      label: '总进度',
      text: completion === null ? '—' : `${completion}%`,
      hint: `${totals.completedTasks} / ${totals.totalTasks} 已完成`,
    },
    { label: '逾期', value: totals.overdueTasks, hint: overdueFirst ? '先处理' : '无' },
    {
      label: '本周投入',
      text: weekMinutes === 0 ? '0 分钟' : `${weekMinutes} 分钟`,
      hint: `${weekLogs.length} 条记录`,
    },
    { label: '已确认任务', value: totals.totalTasks, hint: `${rows.length} 个目标` },
  ];

  return (
    <PageContainer
      title="统计"
      summary="先看四个关键数值判断全局，再看各目标完成率；目标明细表放在最后，供核对。"
      breadcrumb={[{ title: <Link to="/goals">目标列表</Link> }, { title: '统计' }]}
      extra={headerActions}
    >
      {loading || statsLoading ? (
        <DelayedSkeleton active label="正在读取各目标统计" rows={4} />
      ) : statsError ? (
        <Alert
          tone="error"
          title="统计读取失败"
          description={`${statsError}。点「重试」再读各目标统计。`}
          result="读成功后，总进度、逾期、本周投入和各目标明细会重新出现；这次不用本地数字代替，失败时表格与推进带先不显示。"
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
          result="确认初始计划后再回到这里，会看到完成率、逾期和投入。"
          actions={
            <Button asChild>
              <Link to="/goals/new">新建目标</Link>
            </Button>
          }
        />
      ) : totals.totalTasks === 0 ? (
        <EmptyState
          title="还没有已确认任务"
          description="到目标列表打开一个目标，在方案预览里确认初始计划。"
          result="确认后，这里会显示完成率、逾期、本周投入和各目标明细。"
          actions={
            <Button asChild>
              <Link to="/goals">去目标列表</Link>
            </Button>
          }
        />
      ) : (
        <div className="flex flex-col gap-12">
          {/* 主视觉：总进度占两列、独占 28/36 + 600，是全页唯一锚点；
              其余三项一列、20/28 + 500。层级靠位置与留白，不靠继续放大。 */}
          <div className="grid grid-cols-1 border-y border-[var(--gr-hairline)] py-6 sm:grid-cols-5">
            {kpis.map((item, index) => (
              <div
                key={item.label}
                className={
                  index === 0
                    ? 'pb-5 sm:col-span-2 sm:pb-0 sm:pr-6'
                    : 'border-t border-[var(--gr-hairline)] pt-4 sm:border-t-0 sm:border-l sm:px-6 sm:pt-0'
                }
              >
                <p className="gr-label m-0">{item.label}</p>
                <p
                  className={
                    index === 0
                      ? 'gr-metric m-0 mt-1'
                      : 'm-0 mt-1 text-xl leading-7 font-medium tabular-nums'
                  }
                >
                  {item.text ?? <NumberTicker value={item.value ?? 0} />}
                </p>
                <p className="m-0 mt-1 text-xs text-[var(--gr-muted)] tabular-nums">{item.hint}</p>
              </div>
            ))}
          </div>

          {/* 当前推进：全站唯一一处 BorderBeam，只在有逾期或未完成时出现 */}
          {focus ? (
            <Card className="relative gap-0 overflow-hidden rounded-xl border-[var(--gr-hairline)] bg-[var(--gr-surface)] py-0 shadow-none">
              {!reduce && totals.completedTasks < totals.totalTasks ? (
                <BorderBeam
                  size={140}
                  duration={9}
                  borderWidth={1}
                  colorFrom="var(--gr-accent)"
                  colorTo="var(--gr-accent)"
                  className="motion-reduce:hidden"
                />
              ) : null}
              <div className="grid gap-6 p-5 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] sm:gap-8">
                <div className="min-w-0">
                  <p className="gr-label m-0">当前推进</p>
                  <Link
                    to={`/goals/${focus.goal.goalId}`}
                    className="mt-1 inline-flex min-h-7 items-center text-xl leading-7 font-semibold text-[var(--gr-ink)] decoration-[var(--gr-accent)] decoration-1 underline-offset-4 transition-colors duration-150 hover:text-[var(--gr-accent)] hover:underline"
                  >
                    {focus.goal.title}
                  </Link>
                  <p className="m-0 mt-1 text-xs text-[var(--gr-muted)] tabular-nums">
                    {focus.goal.category} · 截止 {focus.goal.dueDate || '未设置'} · 每周{' '}
                    {focus.goal.weeklyAvailableMinutes} 分钟
                  </p>
                  <p className="gr-measure m-0 mt-4 text-sm leading-[1.6] text-[var(--gr-slate)]">
                    {conclusion}
                  </p>
                  <div className="mt-5 flex flex-wrap items-end gap-x-8 gap-y-3">
                    <div>
                      <p className="gr-label m-0">{anchorLabel}</p>
                      <p
                        data-testid="dash-anchor-value"
                        className={`m-0 mt-1 text-xl leading-7 font-medium tabular-nums ${
                          overdueFirst ? 'text-[var(--gr-brick)]' : 'text-[var(--gr-ink)]'
                        }`}
                      >
                        {anchorValue}
                      </p>
                    </div>
                    <div>
                      <p className="gr-label m-0">已完成 / 总任务</p>
                      <p className="m-0 mt-1 font-mono text-sm font-medium text-[var(--gr-ink)] tabular-nums">
                        {`${totals.completedTasks} / ${totals.totalTasks}`}
                      </p>
                      <p className="m-0 mt-1 text-xs text-[var(--gr-muted)]">全部目标合计</p>
                    </div>
                    <div>
                      <p className="gr-label m-0">当前第几站</p>
                      <p className="m-0 mt-1 font-mono text-sm font-medium text-[var(--gr-ink)] tabular-nums">
                        {focusStage === null ? '—' : `第 ${focusStage} 站`}
                      </p>
                    </div>
                    <div>
                      <p className="gr-label m-0">3 天内到期</p>
                      <p className="m-0 mt-1 font-mono text-sm font-medium text-[var(--gr-ink)] tabular-nums">
                        {focusDueSoon} 项
                      </p>
                    </div>
                  </div>
                </div>
                <div className="min-w-0 border-t border-[var(--gr-hairline)] pt-5 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-8">
                  <p className="gr-label m-0">本目标完成率</p>
                  <p className="m-0 mt-1 text-xl leading-7 font-medium tabular-nums">
                    {percentOf(focus.stats.completionRate)}%
                  </p>
                  <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3">
                    <div>
                      <dt className="gr-label">逾期</dt>
                      <dd className="m-0 mt-1 font-mono text-sm font-medium tabular-nums">
                        {focus.stats.overdueTasks} 项
                      </dd>
                    </div>
                    <div>
                      <dt className="gr-label">任务</dt>
                      <dd className="m-0 mt-1 font-mono text-sm font-medium tabular-nums">
                        {`${focus.stats.completedTasks} / ${focus.stats.totalTasks} 项`}
                      </dd>
                    </div>
                    <div>
                      <dt className="gr-label">计划分钟</dt>
                      <dd className="m-0 mt-1 font-mono text-sm font-medium tabular-nums">
                        {focus.stats.plannedMinutes}
                      </dd>
                    </div>
                    <div>
                      <dt className="gr-label">实际分钟</dt>
                      <dd className="m-0 mt-1 font-mono text-sm font-medium tabular-nums">
                        {focus.stats.actualMinutes}
                      </dd>
                    </div>
                  </dl>
                  <Button asChild size="sm" variant="link" className="mt-4 h-auto px-0 text-xs">
                    <Link to={`/goals/${focus.goal.goalId}`}>打开目标详情</Link>
                  </Button>
                </div>
              </div>
            </Card>
          ) : null}

          {/* 推进带：首屏视觉焦点，宽度按任务量分配，填充按完成率 */}
          <section aria-labelledby="dash-band-title">
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
              <h2
                id="dash-band-title"
                className="m-0 text-lg leading-6 font-semibold text-[var(--gr-ink)]"
              >
                各目标完成率
              </h2>
              <p className="m-0 font-mono text-xs text-[var(--gr-muted)] tabular-nums">
                整体 {completion ?? 0}% · {totals.completedTasks} / {totals.totalTasks} 项
              </p>
            </div>
            <div role="img" aria-label={chartLabel} className="select-none">
              <div className="flex h-11 w-full overflow-hidden rounded-[3px] border border-[var(--gr-hairline)] bg-[var(--gr-canvas)]">
                {bands.map((band) => (
                  <div
                    key={band.goal.goalId}
                    className="relative h-full border-r border-[var(--gr-hairline)] last:border-r-0"
                    style={{ width: `${band.share * 100}%` }}
                  >
                    <div
                      className={`h-full transition-[width] duration-200 ease-out ${
                        band.stats.overdueTasks > 0
                          ? 'bg-[var(--gr-accent)]'
                          : 'bg-[var(--gr-accent)]/80'
                      }`}
                      style={{ width: `${band.percent}%` }}
                    />
                    {band.stats.overdueTasks > 0 ? (
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-0 bottom-0 h-[3px] bg-[var(--gr-brick)]"
                      />
                    ) : null}
                  </div>
                ))}
              </div>
              <div className="mt-2 flex w-full">
                {bands.map((band) => (
                  <div
                    key={band.goal.goalId}
                    className="flex min-w-0 flex-col gap-0.5 pr-3 last:pr-0"
                    style={{ width: `${band.share * 100}%` }}
                  >
                    <span className="truncate text-xs text-[var(--gr-ink)]">{band.goal.title}</span>
                    <span className="font-mono text-xs text-[var(--gr-muted)] tabular-nums">
                      {band.percent}%
                      {band.stats.overdueTasks > 0 ? ` · 逾期 ${band.stats.overdueTasks}` : ''}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section aria-labelledby="dash-detail-title">
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
              <h2
                id="dash-detail-title"
                className="m-0 text-lg leading-6 font-semibold text-[var(--gr-ink)]"
              >
                目标明细
              </h2>
              <p className="m-0 text-xs text-[var(--gr-muted)]">
                计划与实际差（合计）
                <span className="ml-1.5 font-mono text-xs text-[var(--gr-ink)] tabular-nums">
                  {minutes(totals.plannedActualDifference)}
                </span>
              </p>
            </div>
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="h-9 pl-0 text-xs font-medium text-[var(--gr-muted)]">
                    目标
                  </TableHead>
                  <TableHead className="h-9 text-right text-xs font-medium text-[var(--gr-muted)]">
                    任务
                  </TableHead>
                  <TableHead className="h-9 text-xs font-medium text-[var(--gr-muted)]">
                    完成率
                  </TableHead>
                  <TableHead className="h-9 text-right text-xs font-medium text-[var(--gr-muted)]">
                    逾期
                  </TableHead>
                  <TableHead className="h-9 text-right text-xs font-medium text-[var(--gr-muted)]">
                    预计
                  </TableHead>
                  <TableHead className="h-9 text-right text-xs font-medium text-[var(--gr-muted)]">
                    实际
                  </TableHead>
                  <TableHead className="h-9 pr-0 text-right text-xs font-medium text-[var(--gr-muted)]">
                    差
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row, index) => (
                  <motion.tr
                    key={row.goal.goalId}
                    data-slot="table-row"
                    initial={reduce ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.18,
                      delay: reduce ? 0 : index * 0.04,
                      ease: [0.2, 0, 0, 1],
                    }}
                    className="group border-b border-[var(--gr-hairline)] transition-colors duration-[80ms] last:border-b-0 hover:bg-[var(--hover)] hover:shadow-[inset_2px_0_0_0_var(--gr-accent)]"
                  >
                    <TableCell className="py-3 pl-2">
                      <Link
                        to={`/goals/${row.goal.goalId}`}
                        className="inline-flex min-h-6 items-center text-sm font-medium text-[var(--gr-ink)] underline-offset-4 decoration-[var(--gr-accent)] group-hover:underline"
                      >
                        {row.goal.title}
                      </Link>
                    </TableCell>
                    <TableCell className="py-3 text-right font-mono text-sm text-[var(--gr-slate)] tabular-nums">
                      {`${row.stats.completedTasks} / ${row.stats.totalTasks}`}
                    </TableCell>
                    <TableCell className="py-3">
                      <div className="flex items-center gap-2">
                        <span className="h-1 w-20 overflow-hidden rounded-[2px] bg-[var(--gr-hairline)]">
                          <span
                            className="block h-full bg-[var(--gr-accent)]"
                            style={{ width: `${percentOf(row.stats.completionRate)}%` }}
                          />
                        </span>
                        <span className="font-mono text-xs text-[var(--gr-slate)] tabular-nums">
                          {percentOf(row.stats.completionRate)}%
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="py-3 text-right">
                      {row.stats.overdueTasks > 0 ? (
                        <span className="inline-flex items-center gap-1.5 font-mono text-xs text-[var(--gr-brick)] tabular-nums">
                          <StatusDot tone="overdue" />
                          {row.stats.overdueTasks} 项
                        </span>
                      ) : (
                        <span className="font-mono text-xs text-[var(--gr-muted)]">—</span>
                      )}
                    </TableCell>
                    <TableCell className="py-3 text-right font-mono text-sm text-[var(--gr-slate)] tabular-nums">
                      {row.stats.plannedMinutes}
                    </TableCell>
                    <TableCell className="py-3 text-right font-mono text-sm text-[var(--gr-slate)] tabular-nums">
                      {row.stats.actualMinutes}
                    </TableCell>
                    <TableCell className="py-3 pr-2 text-right font-mono text-sm text-[var(--gr-ink)] tabular-nums">
                      {minutes(row.stats.plannedActualDifference)}
                    </TableCell>
                  </motion.tr>
                ))}
              </TableBody>
            </Table>
          </section>

          <section aria-labelledby="dash-status-title">
            <h2
              id="dash-status-title"
              className="m-0 mb-4 text-lg leading-6 font-semibold text-[var(--gr-ink)]"
            >
              状态分布
            </h2>
            <ul className="m-0 flex flex-wrap gap-x-8 gap-y-3 p-0 list-none">
              {STATUS_ORDER.map((status) => (
                <li key={status} className="flex items-baseline gap-2 text-sm text-[var(--gr-slate)]">
                  <StatusDot tone={statusTone(status)} />
                  {STATUS_SHORT[status]}
                  <span className="font-mono font-medium text-[var(--gr-ink)] tabular-nums">
                    {totals.statusCounts[status]}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          {/* 辅：最近 3 条任务，放在明细表之后，不与四个关键数值抢注意力 */}
          <section aria-label="最近 3 条任务" className="border-t border-[var(--gr-hairline)] pt-6">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="m-0 text-sm font-semibold text-[var(--gr-ink)]">最近 3 条任务</h2>
              <Link
                to="/goals"
                className="inline-flex min-h-6 items-center text-xs text-[var(--gr-muted)] underline-offset-4 hover:text-[var(--gr-accent)] hover:underline"
              >
                全部任务
              </Link>
            </div>
            {recentTasks.length === 0 ? (
              <p className="mt-2 mb-0 text-sm text-[var(--gr-muted)]">还没有已确认任务。</p>
            ) : (
              <ul className="m-0 mt-1 list-none divide-y divide-[var(--gr-hairline)] border-b border-[var(--gr-hairline)] p-0">
                {recentTasks.map((task) => {
                  const due = relativeDueLabel(task.dueDate, dayjs());
                  const overdue = due.startsWith('逾期');
                  return (
                    <li
                      key={task.taskId}
                      className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 py-2.5"
                    >
                      <Link
                        to={`/goals/${task.goalId}/tasks`}
                        className="inline-flex min-h-6 min-w-0 items-center truncate text-sm font-medium text-[var(--gr-ink)] underline-offset-4 hover:text-[var(--gr-accent)] hover:underline"
                      >
                        {task.title}
                      </Link>
                      <span className="truncate text-xs text-[var(--gr-muted)]">
                        {goalTitles.get(task.goalId) ?? '未知目标'}
                      </span>
                      <span
                        className={`ml-auto shrink-0 font-mono text-xs tabular-nums ${
                          overdue ? 'text-[var(--gr-brick)]' : 'text-[var(--gr-muted)]'
                        }`}
                      >
                        {due}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <p className="gr-measure m-0 border-t border-[var(--gr-hairline)] pt-4 text-xs leading-[1.6] text-[var(--gr-muted)]">
            任务与投入来自同一份已确认数据，统计口径与后端一致；读取失败不会用本地数字补造。
            计划与实际差只统计有执行记录的目标。
            {!real ? <span className="sr-only">演示模式</span> : null}
          </p>
        </div>
      )}
    </PageContainer>
  );
}
