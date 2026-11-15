import dayjs from 'dayjs';
import { ArrowRight } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { DelayedSkeleton } from '../components/DelayedSkeleton';
import { EmptyState } from '../components/EmptyState';
import { PageContainer } from '../components/PageContainer';
import { ProgressBar } from '../components/ProgressBar';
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
import { formatDateCN, formatMinutes, relativeDueLabel } from '../utils/format';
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
  return value === null ? '—' : `${value > 0 ? '+' : ''}${value} 分`;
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
  const { state, loading, error, reset, getStats } = useDemoStore();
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
      text: weekMinutes === 0 ? '0 分' : formatMinutes(weekMinutes),
      hint: `${weekLogs.length} 次`,
    },
    { label: '任务', value: totals.totalTasks, hint: `${rows.length} 个目标` },
  ];

  /* 页头元信息：与目标详情页头同一条节奏（标题 24 + 元信息一行 20），
     数字全部走 tabular-nums，行内用「·」分隔。 */
  const metaLine =
    !error && !statsError && !loading && !statsLoading && rows.length > 0 ? (
      <>
        <span>{`${rows.length} 个目标`}</span>
        <span aria-hidden="true">·</span>
        <span>{`${totals.totalTasks} 项任务`}</span>
        <span aria-hidden="true">·</span>
        <span>{`已完成 ${totals.completedTasks} 项`}</span>
        <span aria-hidden="true">·</span>
        <span>{`逾期 ${totals.overdueTasks} 项`}</span>
      </>
    ) : null;

  return (
    <PageContainer
      title="统计"
      extra={headerActions}
      meta={metaLine}
    >
      {error ? (
        <EmptyState
          variant="error"
          title="统计读取失败"
          description="点「重试」再读一次。"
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
          action={
            <Button size="sm" variant="outline" onClick={() => setReloadKey((value) => value + 1)}>
              重试
            </Button>
          }
        />
      ) : state.goals.length === 0 ? (
        <EmptyState
          title="还没有目标"
          actions={
            <Button asChild>
              <Link to="/goals/new">新建目标</Link>
            </Button>
          }
        />
      ) : totals.totalTasks === 0 ? (
        <EmptyState
          title="还没有任务"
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
          <div className="grid grid-cols-1 gap-y-6 sm:grid-cols-5 sm:gap-y-0">
            {kpis.map((item, index) => (
              <div
                key={item.label}
                className={index === 0 ? 'pb-1 sm:col-span-2 sm:pr-8' : 'sm:px-8'}
              >
                <p className="gr-label m-0">{item.label}</p>
                <p
                  className={
                    index === 0
                      ? 'gr-metric m-0 mt-1'
                      : `m-0 mt-1 text-xl leading-7 font-medium whitespace-nowrap tabular-nums ${
                          item.label === '逾期' && (item.value ?? 0) > 0
                            ? 'text-[var(--gr-danger-fg)]'
                            : ''
                        }`
                  }
                >
                  {item.text ?? (
                    <NumberTicker
                      value={item.value ?? 0}
                      /* NumberTicker 自带 text-foreground，逾期高亮要显式传进去 */
                      className={
                        item.label === '逾期' && (item.value ?? 0) > 0
                          ? 'text-[var(--gr-danger-fg)]'
                          : undefined
                      }
                    />
                  )}
                </p>
                <p className="m-0 mt-1 text-xs text-[var(--gr-muted)] tabular-nums">{item.hint}</p>
              </div>
            ))}
          </div>

          {/* 当前推进：全站唯一一处 BorderBeam，只在有逾期或未完成时出现 */}
          {focus ? (
            <Card className="gr-card relative gap-0 overflow-hidden rounded-lg py-0">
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
              <div className="grid gap-6 p-5 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
                {/* 左：目标身份 + 进度叙事，一个纵向网格 */}
                <div className="flex min-w-0 flex-col">
                  <p className="gr-label m-0">当前推进</p>
                  <Link
                    to={`/goals/${focus.goal.goalId}`}
                    className="mt-1.5 inline-flex min-h-6 items-center text-lg leading-6 font-semibold text-[var(--gr-ink)] decoration-[var(--gr-accent)] decoration-1 underline-offset-4 transition-colors duration-100 hover:text-[var(--gr-accent)] hover:underline"
                  >
                    {focus.goal.title}
                  </Link>
                  <p className="m-0 mt-1.5 text-xs leading-5 text-[var(--gr-muted)] tabular-nums">
                    {focus.goal.category} · 截止 {focus.goal.dueDate ? formatDateCN(focus.goal.dueDate) : '未设置'} · 每周{' '}
                    {formatMinutes(focus.goal.weeklyAvailableMinutes)}
                  </p>

                  <div className="mt-6">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="gr-label m-0">完成进度</p>
                      <p className="m-0 font-mono text-sm font-medium text-[var(--gr-ink)] tabular-nums">
                        {percentOf(focus.stats.completionRate)}%
                      </p>
                    </div>
                    <ProgressBar
                      className="mt-2.5"
                      track="neutral"
                      value={percentOf(focus.stats.completionRate)}
                      label="当前目标完成进度"
                    />
                  </div>

                  <dl className="mt-6 grid grid-cols-2 gap-x-8 gap-y-4">
                    <div>
                      <dt className="gr-label">当前阶段</dt>
                      <dd className="m-0 mt-1.5 font-mono text-sm font-medium text-[var(--gr-ink)] tabular-nums">
                        {focusStage === null ? '—' : `第 ${focusStage} 阶段`}
                      </dd>
                    </div>
                    <div>
                      <dt className="gr-label">3 天内到期</dt>
                      <dd className="m-0 mt-1.5 font-mono text-sm font-medium text-[var(--gr-ink)] tabular-nums">
                        {focusDueSoon}
                        <span className="ml-1 font-sans text-2xs text-[var(--gr-muted)]">项</span>
                      </dd>
                    </div>
                  </dl>
                </div>
                {/* 右：与左栏同口径的四个数值，标签在上、数值在下 */}
                <div className="flex min-w-0 flex-col justify-between gap-6 sm:pl-8">
                  <dl className="grid grid-cols-2 gap-x-6 gap-y-5">
                    <div>
                      <dt className="gr-label">逾期</dt>
                      <dd
                        className={`m-0 mt-1.5 font-mono text-base leading-6 font-medium tabular-nums ${
                          focus.stats.overdueTasks > 0
                            ? 'text-[var(--gr-danger-fg)]'
                            : 'text-[var(--gr-ink)]'
                        }`}
                      >
                        {focus.stats.overdueTasks}
                        <span className="ml-1 font-sans text-2xs text-[var(--gr-muted)]">项</span>
                      </dd>
                    </div>
                    <div>
                      <dt className="gr-label">任务</dt>
                      <dd className="m-0 mt-1.5 font-mono text-base leading-6 font-medium text-[var(--gr-ink)] tabular-nums">
                        {focus.stats.completedTasks} / {focus.stats.totalTasks}
                        <span className="ml-1 font-sans text-2xs text-[var(--gr-muted)]">项</span>
                      </dd>
                    </div>
                    <div>
                      <dt className="gr-label">计划</dt>
                      <dd className="m-0 mt-1.5 font-mono text-base leading-6 font-medium whitespace-nowrap text-[var(--gr-ink)] tabular-nums">
                        {formatMinutes(focus.stats.plannedMinutes)}
                      </dd>
                    </div>
                    <div>
                      <dt className="gr-label">已投入</dt>
                      <dd className="m-0 mt-1.5 font-mono text-base leading-6 font-medium whitespace-nowrap text-[var(--gr-ink)] tabular-nums">
                        {formatMinutes(focus.stats.actualMinutes)}
                      </dd>
                    </div>
                  </dl>
                  <Button asChild size="sm" variant="outline" className="self-start">
                    <Link to={`/goals/${focus.goal.goalId}`}>
                      打开目标详情
                      <ArrowRight className="size-3.5" aria-hidden />
                    </Link>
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
                className="m-0 text-xl font-semibold text-[var(--gr-ink)]"
              >
                各目标完成率
              </h2>
              <p className="m-0 font-mono text-xs text-[var(--gr-muted)] tabular-nums">
                整体 {completion ?? 0}% · {totals.completedTasks} / {totals.totalTasks} 项
              </p>
            </div>
            <div className="select-none">
              <ul aria-label={chartLabel} className="m-0 grid list-none gap-3 p-0">
                {bands.map((band) => (
                  <li
                    key={band.goal.goalId}
                    className="grid grid-cols-[minmax(120px,220px)_minmax(0,1fr)_48px_128px] items-center gap-x-4"
                  >
                    <span className="truncate text-sm text-[var(--gr-ink)]">{band.goal.title}</span>
                    {/* 进度条只做尺度参照：4px、中性轨道、限宽 240，数值用 16px 600 压在它之上 */}
                    <ProgressBar
                      className="max-w-[240px]"
                      size="sm"
                      track="neutral"
                      value={band.percent}
                      label={`${band.goal.title} 完成率 ${band.percent}%`}
                    />
                    <span className="text-right font-mono text-lg leading-6 font-semibold text-[var(--gr-ink)] tabular-nums">
                      {band.percent}%
                    </span>
                    <span className="text-right font-mono text-xs text-[var(--gr-muted)] tabular-nums">
                      {`${band.stats.completedTasks}/${band.stats.totalTasks} 项`}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          <section aria-labelledby="dash-detail-title">
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
              <h2
                id="dash-detail-title"
                className="m-0 text-xl font-semibold text-[var(--gr-ink)]"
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
                  <TableHead className="pl-0 text-xs font-medium text-[var(--gr-muted)]">
                    目标
                  </TableHead>
                  <TableHead className="text-right text-xs font-medium text-[var(--gr-muted)]">
                    任务
                  </TableHead>
                  <TableHead className="text-xs font-medium text-[var(--gr-muted)]">
                    完成率
                  </TableHead>
                  <TableHead className="text-right text-xs font-medium text-[var(--gr-muted)]">
                    逾期
                  </TableHead>
                  <TableHead className="text-right text-xs font-medium text-[var(--gr-muted)]">
                    预计时长
                  </TableHead>
                  <TableHead className="text-right text-xs font-medium text-[var(--gr-muted)]">
                    已投入
                  </TableHead>
                  <TableHead className="pr-0 text-right text-xs font-medium text-[var(--gr-muted)]">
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
                    className="group border-b border-[var(--gr-hairline)] transition-colors duration-100 last:border-b-0 hover:bg-row-hover hover:shadow-[inset_2px_0_0_0_var(--gr-accent)]"
                  >
                    <TableCell className="py-2.5 pl-2">
                      <Link
                        to={`/goals/${row.goal.goalId}`}
                        className="inline-flex min-h-6 items-center text-sm font-medium text-[var(--gr-ink)] underline-offset-4 decoration-[var(--gr-accent)] group-hover:underline"
                      >
                        {row.goal.title}
                      </Link>
                    </TableCell>
                    <TableCell className="py-2.5 text-right font-mono text-sm text-[var(--gr-slate)] tabular-nums">
                      {`${row.stats.completedTasks} / ${row.stats.totalTasks}`}
                    </TableCell>
                    <TableCell className="py-2.5">
                      <div className="flex items-center gap-2">
                        <ProgressBar
                          className="w-20 shrink-0"
                          size="sm"
                          value={percentOf(row.stats.completionRate)}
                          label={`${row.goal.title} 完成率 ${percentOf(row.stats.completionRate)}%`}
                        />
                        <span className="font-mono text-xs text-[var(--gr-slate)] tabular-nums">
                          {percentOf(row.stats.completionRate)}%
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="py-2.5 text-right">
                      {row.stats.overdueTasks > 0 ? (
                        <span className="font-mono text-xs font-medium text-[var(--gr-danger-fg)] tabular-nums">
                          {row.stats.overdueTasks} 项
                        </span>
                      ) : (
                        <span className="font-mono text-xs text-[var(--gr-muted)]">—</span>
                      )}
                    </TableCell>
                    <TableCell className="py-2.5 text-right font-mono text-sm text-[var(--gr-slate)] tabular-nums">
                      {formatMinutes(row.stats.plannedMinutes)}
                    </TableCell>
                    <TableCell className="py-2.5 text-right font-mono text-sm text-[var(--gr-slate)] tabular-nums">
                      {formatMinutes(row.stats.actualMinutes)}
                    </TableCell>
                    <TableCell className="py-2.5 pr-2 text-right font-mono text-sm text-[var(--gr-ink)] tabular-nums">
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
              className="m-0 mb-4 text-xl font-semibold text-[var(--gr-ink)]"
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
          <section aria-label="最近 3 条任务">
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
              <p className="mt-2 mb-0 text-sm text-[var(--gr-muted)]">还没有任务。</p>
            ) : (
              <ul className="m-0 mt-2 list-none p-0">
                {recentTasks.map((task) => {
                  const due = relativeDueLabel(task.dueDate, dayjs());
                  const overdue = due.startsWith('逾期');
                  return (
                    <li
                      key={task.taskId}
                      className="-mx-2 flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 rounded-sm px-2 py-2.5 transition-colors hover:bg-[var(--hover)]"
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
        </div>
      )}
    </PageContainer>
  );
}
