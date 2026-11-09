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
      summary="挑一个目标，看它的进度、逾期与本周投入；新建目标放在右上角，是这页唯一的主动作。"
      extra={
        <Button onClick={() => navigate('/goals/new')}>新建目标</Button>
      }
    >
      {error ? (
        <EmptyState
          variant="error"
          title="目标读取失败"
          description={`${error}。检查后端服务与网络后点「重试」。`}
          result="重试成功后，目标卡片会重新列出来；失败时不显示空表，也不用筛选无结果代替这次失败。"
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
          description="先创建第一个目标，或填充一份演示数据。"
          result="创建或填充之后，这页会列出目标，并可以进入进度与任务。"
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
          {/* 摘要带：统计降为一行事实，权重低于下方目标卡 */}
          <dl className="mb-6 flex flex-wrap items-baseline gap-x-8 gap-y-2 border-y border-[var(--gr-hairline)] py-3">
            {kpis.map((item) => (
              <div key={item.label} className="flex items-baseline gap-2">
                <dt className="gr-micro text-[var(--gr-muted)]">{item.label}</dt>
                <dd className="m-0 flex items-baseline gap-2">
                  <span className="font-mono text-sm font-medium text-[var(--gr-ink)] tabular-nums">
                    <NumberTicker value={item.value} />
                    {item.suffix ?? ''}
                  </span>
                  <span className="hidden text-2xs text-[var(--gr-muted)] tabular-nums sm:inline">
                    {item.hint}
                  </span>
                </dd>
              </div>
            ))}
          </dl>

          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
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
              description="点「清空筛选」，去掉关键词和状态。"
              result="清空后会看到全部目标。"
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
            <motion.ul className="m-0 grid list-none gap-6 p-0 md:grid-cols-2">
              {data.map((row, index) => {
                const percent = percentOf(row.stats?.completionRate ?? null);
                const completed =
                  row.stats !== null &&
                  row.stats.totalTasks > 0 &&
                  row.stats.completedTasks === row.stats.totalTasks;
                return (
                  <motion.li
                    key={row.goal.goalId}
                    initial={reduce ? false : { opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.18,
                      delay: reduce ? 0 : index * 0.04,
                      ease: [0.2, 0, 0, 1],
                    }}
                  >
                    <Link
                      to={`/goals/${row.goal.goalId}`}
                      className="group flex h-full flex-col gap-3 rounded-lg border border-[var(--gr-hairline)] bg-[var(--gr-surface)] p-5 transition-colors hover:bg-[var(--hover)]"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <h2 className="m-0 text-lg leading-6 font-semibold text-[var(--gr-ink)] group-hover:underline group-hover:decoration-[var(--gr-accent)] group-hover:underline-offset-4">
                          {row.goal.title}
                        </h2>
                        <span className="flex shrink-0 items-center gap-1.5">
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
                      </div>

                      <span className="flex items-baseline gap-2">
                        <span className="h-1 flex-1 overflow-hidden rounded-[2px] bg-[var(--gr-hairline)]">
                          <span className="block h-full bg-[var(--gr-accent)]" style={{ width: `${percent}%` }} />
                        </span>
                        <span className="font-mono text-sm font-medium text-[var(--gr-ink)] tabular-nums">
                          {percent}%
                        </span>
                      </span>

                      <div className="flex flex-col gap-1">
                        <span className="gr-micro text-[var(--gr-muted)]">下一里程碑</span>
                        {row.nextTask ? (
                          <>
                            <span className="truncate text-sm font-medium text-[var(--gr-ink)]">
                              {row.nextTask.title}
                            </span>
                            <span className="text-2xs text-[var(--gr-muted)]">
                              {relativeDueLabel(row.nextTask.dueDate)}
                            </span>
                          </>
                        ) : (
                          <span className="text-sm text-[var(--gr-muted)]">没有待办任务</span>
                        )}
                      </div>

                      <dl className="m-0 mt-auto grid grid-cols-3 gap-4 border-t border-[var(--gr-hairline)] pt-3">
                        <div>
                          <dt className="gr-micro text-[var(--gr-muted)]">截止日</dt>
                          <dd className="m-0 mt-1 font-mono text-sm font-medium text-[var(--gr-ink)] tabular-nums">
                            {row.goal.dueDate || '—'}
                          </dd>
                        </div>
                        <div>
                          <dt className="gr-micro text-[var(--gr-muted)]">逾期任务</dt>
                          <dd className="m-0 mt-1 font-mono text-sm font-medium text-[var(--gr-ink)] tabular-nums">
                            {row.overdue}
                          </dd>
                        </div>
                        <div>
                          <dt className="gr-micro text-[var(--gr-muted)]">投入 / 计划</dt>
                          <dd className="m-0 mt-1 font-mono text-sm font-medium text-[var(--gr-ink)] tabular-nums">
                            {row.stats ? `${row.stats.actualMinutes} / ${row.stats.plannedMinutes}` : '—'}
                          </dd>
                        </div>
                      </dl>
                    </Link>
                  </motion.li>
                );
              })}
            </motion.ul>
          )}

          {/* 最近执行降为折叠区：需要时展开，不与目标卡抢注意力 */}
          {recentLogs.length > 0 ? (
            <details className="mt-12 border-t border-[var(--gr-hairline)] pt-4">
              <summary className="inline-flex cursor-pointer list-none select-none items-center gap-1.5 text-sm text-[var(--gr-muted)] transition-colors hover:text-[var(--gr-ink)] [&::-webkit-details-marker]:hidden">
                最近执行 · {recentLogs.length} 条
              </summary>
              <ul className="m-0 mt-3 list-none divide-y divide-[var(--gr-hairline)] border-t border-[var(--gr-hairline)] p-0">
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
            </details>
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
