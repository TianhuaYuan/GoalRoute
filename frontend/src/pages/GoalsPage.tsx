import dayjs, { type Dayjs } from 'dayjs';
import { Settings2 } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { DelayedSkeleton } from '../components/DelayedSkeleton';
import { EmptyState } from '../components/EmptyState';
import { PageContainer } from '../components/PageContainer';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { Input } from '../components/ui/input';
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
import type { ExecutionLog, Goal, GoalStats, Task } from '../types';
import { formatMinutes, relativeDueLabel } from '../utils/format';

type Segment = 'all' | 'active' | 'done';

const SEGMENT_LABEL: Record<Segment, string> = {
  all: '全部',
  active: '进行中',
  done: '已完成',
};

function percentOf(rate: number | null): number {
  return rate === null ? 0 : Math.round(rate * 100);
}

function weekStart(today = dayjs()): Dayjs {
  const offset = (today.day() + 6) % 7;
  return today.subtract(offset, 'day').startOf('day');
}

interface Row {
  goal: Goal;
  stats: GoalStats | null;
  overdue: number;
  dueSoon: number;
  nextTask: Task | null;
}

export function GoalsPage() {
  const navigate = useNavigate();
  const { state, reset, seedDemoData, resetDemoData, mode, loading, error, getStats } =
    useDemoStore();
  const real = mode === 'api';
  const reduce = useReducedMotion();
  const [keyword, setKeyword] = useState('');
  const [segment, setSegment] = useState<Segment>('all');
  const [resetOpen, setResetOpen] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [notice, setNotice] = useState('');
  const [byGoal, setByGoal] = useState<Record<string, GoalStats>>({});

  const goalIds = useMemo(() => state.goals.map((goal) => goal.goalId), [state.goals]);
  const goalIdsKey = goalIds.join('|');

  useEffect(() => {
    if (goalIds.length === 0) {
      setByGoal({});
      return;
    }
    let cancelled = false;
    void Promise.all(goalIds.map(async (goalId) => [goalId, await getStats(goalId)] as const))
      .then((entries) => {
        if (!cancelled) setByGoal(Object.fromEntries(entries));
      })
      .catch(() => {
        if (!cancelled) setByGoal({});
      });
    return () => {
      cancelled = true;
    };
  }, [goalIdsKey, getStats, goalIds]);

  const rows = useMemo<Row[]>(
    () =>
      state.goals.map((goal) => {
        const stats = byGoal[goal.goalId] ?? null;
        const ownTasks = state.tasks.filter((task) => task.goalId === goal.goalId);
        const nextTask =
          ownTasks
            .filter((task) => task.status !== 'COMPLETED')
            .sort((a, b) =>
              (a.dueDate ?? '9999-99-99').localeCompare(b.dueDate ?? '9999-99-99'),
            )
            .at(0) ?? null;
        const dueSoon = ownTasks.filter((task) => {
          if (task.status === 'COMPLETED' || !task.dueDate) return false;
          const days = dayjs(task.dueDate).diff(dayjs().startOf('day'), 'day');
          return days >= 0 && days <= 3;
        }).length;
        return { goal, stats, overdue: stats?.overdueTasks ?? 0, dueSoon, nextTask };
      }),
    [state.goals, state.tasks, byGoal],
  );

  const totals = useMemo(() => {
    const totalTasks = rows.reduce((sum, row) => sum + (row.stats?.totalTasks ?? 0), 0);
    const completedTasks = rows.reduce((sum, row) => sum + (row.stats?.completedTasks ?? 0), 0);
    const overdueTasks = rows.reduce((sum, row) => sum + (row.stats?.overdueTasks ?? 0), 0);
    const dueSoonTasks = rows.reduce((sum, row) => sum + row.dueSoon, 0);
    const activeGoals = rows.filter(
      (row) => row.stats !== null && row.stats.completedTasks < row.stats.totalTasks,
    ).length;
    const start = weekStart();
    const weekLogs = state.logs.filter((log) => !dayjs(log.recordedAt).isBefore(start));
    const weekActual = weekLogs.reduce((sum, log) => sum + log.actualMinutes, 0);
    const weekPlanned = state.tasks
      .filter((task) => task.dueDate && dayjs(task.dueDate).isAfter(start))
      .reduce((sum, task) => sum + task.plannedMinutes, 0);
    return {
      activeGoals,
      totalTasks,
      completedTasks,
      overdueTasks,
      dueSoonTasks,
      weekActual,
      weekPlanned,
      completionRate: totalTasks === 0 ? null : completedTasks / totalTasks,
    };
  }, [rows, state.logs, state.tasks]);

  const data = rows.filter((row) => {
    const matchesKeyword = row.goal.title.includes(keyword.trim());
    const completed = row.stats !== null && row.stats.totalTasks > 0 && row.stats.completedTasks === row.stats.totalTasks;
    const matchesSegment =
      segment === 'all' || (segment === 'active' ? !completed : completed);
    return matchesKeyword && matchesSegment;
  });

  const recentLogs = useMemo(
    () =>
      [...state.logs]
        .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))
        .slice(0, 3),
    [state.logs],
  );

  function taskTitleOf(log: ExecutionLog): string {
    return state.tasks.find((task) => task.taskId === log.taskId)?.title ?? log.taskId;
  }

  async function handleSeed() {
    setSeeding(true);
    try {
      const result = await seedDemoData();
      setNotice(result.message);
    } finally {
      setSeeding(false);
    }
  }

  async function handleResetDemo() {
    setResetOpen(false);
    setClearing(true);
    try {
      const result = await resetDemoData();
      setNotice(result.message);
    } finally {
      setClearing(false);
    }
  }

  const kpis: { label: string; value: number; suffix?: string; hint: string }[] = [
    {
      label: '进行中目标',
      value: totals.activeGoals,
      hint: `共 ${rows.length} 个目标`,
    },
    {
      label: '整体完成率',
      value: percentOf(totals.completionRate),
      suffix: '%',
      hint: `${totals.completedTasks} / ${totals.totalTasks} 项任务`,
    },
    {
      label: '逾期任务',
      value: totals.overdueTasks,
      hint: totals.dueSoonTasks > 0 ? `${totals.dueSoonTasks} 项 3 天内到期` : '暂无临期',
    },
    {
      label: '本周投入',
      value: totals.weekActual,
      suffix: ' 分钟',
      hint: `计划 ${formatMinutes(totals.weekPlanned)}`,
    },
  ];

  return (
    <PageContainer
      title="目标"
      extra={
        <Button onClick={() => navigate('/goals/new')}>新建目标</Button>
      }
    >
      {error ? (
        <EmptyState
          variant="error"
          title="目标读取失败"
          description={`${error}。检查后端服务与网络后重试。`}
          actions={
            <Button variant="outline" onClick={() => void reset()}>
              重试
            </Button>
          }
        />
      ) : loading ? (
        <DelayedSkeleton active label="正在读取目标" rows={5} variant="table" />
      ) : state.goals.length === 0 ? (
        <EmptyState
          title="还没有目标"
          description="先创建第一个目标；也可以用一份演示数据快速了解目标 → 阶段 → 任务。"
          actions={
            <>
              <Button onClick={() => navigate('/goals/new')}>新建目标</Button>
              <Button variant="outline" onClick={() => void handleSeed()} disabled={seeding}>
                填充演示数据
              </Button>
            </>
          }
        />
      ) : (
        <>
          {/* KPI：四格，只靠 1px 分隔线分层 */}
          <div className="mb-8 grid grid-cols-2 border-y border-[var(--gr-hairline)] sm:grid-cols-4">
            {kpis.map((item, index) => (
              <div
                key={item.label}
                className={`py-4 ${index === 0 ? 'pr-4' : 'px-4'} ${index === 3 ? 'pl-4 pr-0' : ''}`}
              >
                <p className="m-0 text-xs text-[var(--gr-muted)]">{item.label}</p>
                <p className="m-0 mt-1.5 font-mono text-2xl leading-none font-semibold text-[var(--gr-ink)] tabular-nums">
                  <NumberTicker value={item.value} />
                  {item.suffix ?? ''}
                </p>
                <p className="m-0 mt-1 truncate text-xs text-[var(--gr-muted)] tabular-nums">
                  {item.hint}
                </p>
              </div>
            ))}
          </div>

          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1">
              {(['all', 'active', 'done'] as Segment[]).map((key) => (
                <Button
                  key={key}
                  size="sm"
                  variant={segment === key ? 'secondary' : 'ghost'}
                  className="h-8"
                  onClick={() => setSegment(key)}
                >
                  {SEGMENT_LABEL[key]}
                </Button>
              ))}
              <span className="ml-1 font-mono text-xs text-[var(--gr-muted)] tabular-nums">
                {data.length}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Input
                value={keyword}
                placeholder="按标题筛选"
                onChange={(event) => setKeyword(event.target.value)}
                className="h-8 w-[240px]"
              />
              {keyword || segment !== 'all' ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8"
                  onClick={() => {
                    setKeyword('');
                    setSegment('all');
                  }}
                >
                  清空筛选
                </Button>
              ) : null}
            </div>
          </div>

          {data.length === 0 ? (
            <EmptyState
              variant="no-result"
              title="没有符合筛选的目标"
              description="当前关键词或状态没有匹配项；清空筛选可看到全部目标。"
              actions={
                <Button
                  variant="outline"
                  onClick={() => {
                    setKeyword('');
                    setSegment('all');
                  }}
                >
                  清空筛选
                </Button>
              }
            />
          ) : (
            <div className="overflow-hidden rounded-lg border border-[var(--gr-hairline)] bg-[var(--gr-surface)]">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="h-9 pl-4 text-xs font-medium text-[var(--gr-muted)]">
                      目标
                    </TableHead>
                    <TableHead className="h-9 text-xs font-medium text-[var(--gr-muted)]">
                      状态
                    </TableHead>
                    <TableHead className="h-9 text-xs font-medium text-[var(--gr-muted)]">
                      下一里程碑
                    </TableHead>
                    <TableHead className="h-9 text-right text-xs font-medium text-[var(--gr-muted)]">
                      截止日
                    </TableHead>
                    <TableHead className="h-9 pr-4 text-right text-xs font-medium text-[var(--gr-muted)]">
                      投入 / 计划
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.map((row, index) => {
                    const percent = percentOf(row.stats?.completionRate ?? null);
                    const completed =
                      row.stats !== null &&
                      row.stats.totalTasks > 0 &&
                      row.stats.completedTasks === row.stats.totalTasks;
                    return (
                      <motion.tr
                        key={row.goal.goalId}
                        data-slot="table-row"
                        initial={reduce ? false : { opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{
                          duration: 0.18,
                          delay: reduce ? 0 : index * 0.04,
                          ease: [0.2, 0, 0, 1],
                        }}
                        className="group h-11 border-b border-[var(--gr-hairline)] transition-colors duration-[80ms] last:border-b-0 hover:bg-[var(--hover)] hover:shadow-[inset_2px_0_0_0_var(--gr-accent)]"
                      >
                        <TableCell className="py-1.5 pl-4">
                          <div className="flex min-w-0 flex-col gap-1">
                            <Link
                              to={`/goals/${row.goal.goalId}`}
                              className="inline-flex min-h-5 w-fit items-center text-sm font-medium text-[var(--gr-ink)] decoration-[var(--gr-accent)] underline-offset-4 group-hover:underline"
                            >
                              {row.goal.title}
                            </Link>
                            <span className="flex items-center gap-2">
                              <span className="h-1 w-[120px] overflow-hidden rounded-[2px] bg-[var(--gr-hairline)]">
                                <span
                                  className="block h-full bg-[var(--gr-accent)]"
                                  style={{ width: `${percent}%` }}
                                />
                              </span>
                              <span className="font-mono text-xs text-[var(--gr-muted)] tabular-nums">
                                {percent}%
                              </span>
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="py-1.5">
                          <span className="flex flex-wrap items-center gap-1.5">
                            {row.overdue > 0 ? (
                              <Badge variant="outline" className="border-[var(--gr-brick)]/40 text-[var(--gr-brick)]">
                                逾期 {row.overdue}
                              </Badge>
                            ) : null}
                            {row.dueSoon > 0 ? (
                              <Badge variant="outline" className="border-[var(--gr-amber)]/40 text-[var(--gr-amber)]">
                                临期 {row.dueSoon}
                              </Badge>
                            ) : null}
                            <Badge variant="secondary" className="text-[var(--gr-slate)]">
                              {completed ? '已完成' : row.stats?.totalTasks === 0 ? '未开始' : '进行中'}
                            </Badge>
                          </span>
                        </TableCell>
                        <TableCell className="py-1.5">
                          {row.nextTask ? (
                            <span className="flex min-w-0 flex-col">
                              <span className="truncate text-sm text-[var(--gr-ink)]">
                                {row.nextTask.title}
                              </span>
                              <span className="text-xs text-[var(--gr-muted)]">
                                {relativeDueLabel(row.nextTask.dueDate)}
                              </span>
                            </span>
                          ) : (
                            <span className="text-xs text-[var(--gr-muted)]">没有待办任务</span>
                          )}
                        </TableCell>
                        <TableCell className="w-[96px] py-1.5 text-right font-mono text-xs text-[var(--gr-slate)] tabular-nums">
                          {row.goal.dueDate || '—'}
                        </TableCell>
                        <TableCell className="w-[96px] py-1.5 pr-4 text-right font-mono text-xs text-[var(--gr-slate)] tabular-nums">
                          {row.stats ? `${row.stats.actualMinutes} / ${row.stats.plannedMinutes}` : '—'}
                        </TableCell>
                      </motion.tr>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}

          {recentLogs.length > 0 ? (
            <section aria-labelledby="recent-title" className="mt-8">
              <h2
                id="recent-title"
                className="m-0 mb-3 text-base font-semibold text-[var(--gr-ink)]"
              >
                最近执行
              </h2>
              <ul className="m-0 list-none divide-y divide-[var(--gr-hairline)] border-t border-[var(--gr-hairline)] p-0">
                {recentLogs.map((log) => (
                  <li key={log.logId} className="flex h-10 items-center justify-between gap-4">
                    <span className="truncate text-sm text-[var(--gr-ink)]">{taskTitleOf(log)}</span>
                    <span className="flex shrink-0 items-center gap-4 font-mono text-xs text-[var(--gr-muted)] tabular-nums">
                      <span>{formatMinutes(log.actualMinutes)}</span>
                      <span>{dayjs(log.recordedAt).format('MM-DD')}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {/* 低权重演示数据入口：默认收起，只留一行「维护」；收起时按钮不在 DOM 的 Tab 序列内 */}
          <footer className="mt-10 border-t border-[var(--gr-hairline)] pt-4">
            <details className="group">
              <summary className="inline-flex list-none cursor-pointer select-none items-center gap-1.5 rounded-md px-1.5 py-1 text-xs text-[var(--gr-muted)] transition-colors hover:text-[var(--gr-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gr-accent)] [&::-webkit-details-marker]:hidden">
                <Settings2 className="size-3.5" aria-hidden="true" />
                维护
              </summary>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {real ? (
                  <Button variant="ghost" size="sm" className="h-7" onClick={() => void reset()}>
                    重新拉取
                  </Button>
                ) : null}
                <Button variant="ghost" size="sm" className="h-7" onClick={() => void handleSeed()} disabled={seeding}>
                  填充演示数据
                </Button>
                <Button variant="ghost" size="sm" className="h-7" onClick={() => void setResetOpen(true)} disabled={clearing}>
                  清空演示数据
                </Button>
                <p role="status" className="m-0 ml-1 text-xs text-[var(--gr-slate)]">
                  {notice}
                </p>
              </div>
            </details>
          </footer>
        </>
      )}

      <Dialog open={resetOpen} onOpenChange={setResetOpen}>
        <DialogContent className="max-w-[420px]">
          <DialogHeader>
            <DialogTitle>清空演示数据</DialogTitle>
            <DialogDescription>
              {real
                ? '只删除标题以「演示 · 」开头的演示目标及其任务、执行记录；你自己创建的目标不受影响。'
                : '只把浏览器里的演示事实与待审方案恢复到初始种子，不请求后端。'}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setResetOpen(false)}>
              取消
            </Button>
            <Button variant="destructive" onClick={() => void handleResetDemo()}>
              清空
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
