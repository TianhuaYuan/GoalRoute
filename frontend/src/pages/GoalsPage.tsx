import dayjs, { type Dayjs } from 'dayjs';
import { Settings2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { DelayedSkeleton } from '../components/DelayedSkeleton';
import { EmptyState } from '../components/EmptyState';
import { PageContainer } from '../components/PageContainer';
import { ProgressBar } from '../components/ProgressBar';
import { StatusTag } from '../components/StatusTag';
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
import { useDemoStore } from '../store';
import type { ExecutionLog, Goal, GoalStats, Task } from '../types';
import { daysBetween, todayISO } from '../utils/due';
import { formatDateCN, formatMinutes, formatMonthDay, relativeDueLabel } from '../utils/format';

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

  // 「3 天内到期」与「今天」同口径：用上海日历日，不跟随浏览器本地时区，
  // 否则同一条任务在目标页和任务页可能被算进不同的天数。
  const today = todayISO();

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
          const days = daysBetween(today, task.dueDate);
          return days >= 0 && days <= 3;
        }).length;
        return { goal, stats, overdue: stats?.overdueTasks ?? 0, dueSoon, nextTask };
      }),
    [state.goals, state.tasks, byGoal, today],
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

  return (
    <PageContainer
      title="目标"
      meta={
        <span className="tabular-nums">
          {`进行中 ${totals.activeGoals} · 完成率 ${percentOf(totals.completionRate)}% · 逾期 ${totals.overdueTasks} · 本周投入 ${formatMinutes(totals.weekActual)}`}
        </span>
      }
      extra={
        <Button onClick={() => navigate('/goals/new')}>新建目标</Button>
      }
    >
      {error ? (
        <EmptyState
          variant="error"
          title="目标读取失败"
          description="点「重试」再读一次。"
          result="读到之后，目标会回到这张列表。"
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
          description="先新建一个目标，或填入演示数据。"
          result="建好之后，目标会出现在这张列表里。"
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
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--gr-hairline)] pb-3">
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
                aria-label="按标题筛选目标"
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
              description="清空筛选后再看全部目标。"
              result="符合条件的目标会回到这张列表。"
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
            <ul className="m-0 list-none border-t border-[var(--gr-hairline)] p-0">
              {data.map((row) => {
                const percent = percentOf(row.stats?.completionRate ?? null);
                const completed =
                  row.stats !== null &&
                  row.stats.totalTasks > 0 &&
                  row.stats.completedTasks === row.stats.totalTasks;
                return (
                  <li key={row.goal.goalId} className="border-b border-[var(--gr-hairline)]">
                    <Link
                      to={`/goals/${row.goal.goalId}`}
                      className="group flex flex-col gap-2 py-3 hover:bg-hover"
                    >
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <h2 className="m-0 min-w-0 flex-1 truncate text-sm font-medium text-foreground group-hover:underline">
                          {row.goal.title}
                        </h2>
                        <span className="flex flex-wrap items-center gap-1.5">
                          {row.overdue > 0 ? (
                            <StatusTag tone="overdue">逾期 {row.overdue} 项</StatusTag>
                          ) : null}
                          {row.dueSoon > 0 ? (
                            <StatusTag tone="due-soon">3 天内 {row.dueSoon} 项</StatusTag>
                          ) : null}
                          <StatusTag
                            tone={completed ? 'done' : row.stats?.totalTasks === 0 ? 'todo' : 'progress'}
                          >
                            {completed ? '已完成' : row.stats?.totalTasks === 0 ? '未开始' : '进行中'}
                          </StatusTag>
                        </span>
                        <span className="font-mono text-xs tabular-nums text-muted-foreground">{percent}%</span>
                      </div>
                      <ProgressBar
                        size="sm"
                        value={percent}
                        label={`${row.goal.title} 完成率 ${percent}%`}
                      />
                      <p className="m-0 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span>
                          下一步{' '}
                          {row.nextTask ? (
                            <>
                              <span className="text-foreground">{row.nextTask.title}</span>
                              {' '}
                              <span>{relativeDueLabel(row.nextTask.dueDate, dayjs(today))}</span>
                            </>
                          ) : (
                            '没有待办任务'
                          )}
                        </span>
                        <span>截止日 {formatDateCN(row.goal.dueDate)}</span>
                        <span>
                          {row.stats
                            ? `已投入 ${formatMinutes(row.stats.actualMinutes)} / 计划 ${formatMinutes(row.stats.plannedMinutes)}`
                            : '投入 / 计划 —'}
                        </span>
                      </p>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}

          {/* 最近执行：只读流水，用留白与上方目标卡分组，不再用横线切分 */}
          {recentLogs.length > 0 ? (
            <section className="mt-14">
              <h2 className="m-0 text-sm font-medium text-[var(--gr-muted)]">最近记录</h2>
              <ul className="m-0 mt-3 list-none p-0">
                {recentLogs.map((log) => (
                  <li
                    key={log.logId}
                    className="-mx-2 flex h-10 items-center justify-between gap-4 rounded-sm px-2 transition-colors hover:bg-[var(--hover)]"
                  >
                    <span className="truncate text-sm text-[var(--gr-ink)]">{taskTitleOf(log)}</span>
                    <span className="flex shrink-0 items-center gap-4 font-mono text-xs text-[var(--gr-muted)] tabular-nums">
                      <span>{formatMinutes(log.actualMinutes)}</span>
                      <span>{formatMonthDay(log.recordedAt)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {/* 低权重演示数据入口：默认收起，只留一行「维护」；收起时按钮不在 DOM 的 Tab 序列内 */}
          <footer className="mt-8">
            <details className="group">
              <summary className="inline-flex list-none cursor-pointer select-none items-center gap-1.5 rounded-sm px-1.5 py-1 text-xs text-[var(--gr-muted)] transition-colors hover:text-[var(--gr-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gr-accent)] [&::-webkit-details-marker]:hidden">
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
