import { Check, MoreHorizontal, PencilLine } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { DelayedSkeleton } from '../components/DelayedSkeleton';
import { EmptyState } from '../components/EmptyState';
import { PageContainer } from '../components/PageContainer';
import { Button } from '../components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';
import { Input } from '../components/ui/input';
import { createId } from '../mock/engine';
import { useDemoStore } from '../store';
import type { PriorityLabel, Task } from '../types';
import { addDays, daysBetween, isDueTodayTask, isOverdueTask, overdueDays, todayISO } from '../utils/due';

const PRIORITY_RANK: Record<PriorityLabel, number> = { 高: 0, 中: 1, 低: 2 };
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const TODAY_LIMIT = 8;

function byPriority(a: Task, b: Task): number {
  const rank = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
  if (rank !== 0) return rank;
  return a.plannedMinutes - b.plannedMinutes;
}

export function TodayPage() {
  const navigate = useNavigate();
  const { state, loading, error, mode, refresh, addLog, setTaskStatus, updateTask, seedDemoData } =
    useDemoStore();
  const [today, setToday] = useState(() => todayISO());
  const [staleDay, setStaleDay] = useState(false);
  const [panelTaskId, setPanelTaskId] = useState<string | null>(null);
  const [minutes, setMinutes] = useState('');
  const [note, setNote] = useState('');
  const [panelError, setPanelError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const totalMinutesRef = useRef<HTMLInputElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  // 展开行内表单后把焦点送进第一个输入框，键盘用户不用再 Tab 找一遍
  useEffect(() => {
    if (panelTaskId) totalMinutesRef.current?.focus();
  }, [panelTaskId]);

  // 跨天只提示、不重排：正在输入时行不能跳动。定时器等到上海的下一个零点再触发一次。
  useEffect(() => {
    const nextMidnight = new Date(`${addDays(today, 1)}T00:00:00+08:00`).getTime();
    const timer = window.setTimeout(
      () => setStaleDay(todayISO() !== today),
      Math.max(1_000, nextMidnight - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [today]);

  useEffect(() => {
    function check() {
      if (document.visibilityState === 'visible' && todayISO() !== today) setStaleDay(true);
    }
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, [today]);

  const goalTitle = useMemo(() => {
    const map = new Map<string, string>();
    for (const goal of state.goals) map.set(goal.goalId, goal.title);
    return map;
  }, [state.goals]);

  const open = useMemo(() => state.tasks.filter((task) => task.status !== 'COMPLETED'), [state.tasks]);

  const overdue = useMemo(
    () =>
      open
        .filter((task) => isOverdueTask(task, today))
        .sort((a, b) => overdueDays(b, today) - overdueDays(a, today) || byPriority(a, b)),
    [open, today],
  );

  const dueToday = useMemo(
    () => open.filter((task) => isDueTodayTask(task, today)).sort(byPriority),
    [open, today],
  );

  // 进行中但没排期的任务也进今天清单：它已经在手上，不该被日期藏起来
  const inProgress = useMemo(
    () =>
      open
        .filter((task) => task.status === 'IN_PROGRESS' && !task.dueDate)
        .sort(byPriority),
    [open],
  );

  const todayList = useMemo(
    () => [...overdue, ...dueToday, ...inProgress],
    [overdue, dueToday, inProgress],
  );
  const shown = todayList.slice(0, TODAY_LIMIT);
  const rest = todayList.length - shown.length;

  const upcoming = useMemo(() => {
    return [1, 2, 3].map((offset) => {
      const date = addDays(today, offset);
      const items = open
        .filter((task) => task.dueDate === date)
        .sort(byPriority);
      return { date, offset, items };
    });
  }, [open, today]);

  const todayLogs = useMemo(
    () => state.logs.filter((log) => todayISO(new Date(log.recordedAt)) === today),
    [state.logs, today],
  );
  const loggedMinutes = todayLogs.reduce((sum, log) => sum + log.actualMinutes, 0);

  const [, month, day] = today.split('-');
  const weekday = WEEKDAYS[new Date(`${today}T00:00:00Z`).getUTCDay()];
  const dateLabel = `${Number(month)} 月 ${Number(day)} 日 · ${weekday}`;
  const plannedTotal = todayList.reduce((sum, task) => sum + task.plannedMinutes, 0);
  const summary =
    todayList.length === 0
      ? '今天没有安排'
      : `${todayList.length} 件事，约 ${plannedTotal} 分钟${overdue.length > 0 ? `；${overdue.length} 项已逾期` : ''}`;

  function openPanel(task: Task, trigger: HTMLButtonElement | null = null) {
    triggerRef.current = trigger;
    setPanelTaskId(task.taskId);
    setMinutes(String(task.plannedMinutes > 0 ? task.plannedMinutes : 30));
    setNote('');
    setPanelError(null);
  }

  /** 关闭后把焦点还给打开表单的那个按钮，避免焦点掉回 body。 */
  function closePanel() {
    setPanelTaskId(null);
    setPanelError(null);
    triggerRef.current?.focus();
    triggerRef.current = null;
  }

  async function saveLog(task: Task) {
    const value = Number(minutes);
    if (!Number.isFinite(value) || value <= 0) {
      setPanelError('请填写实际分钟');
      return;
    }
    if (note.trim() === '') {
      setPanelError('请写下完成内容');
      return;
    }
    setSaving(true);
    setPanelError(null);
    try {
      const result = await addLog({
        logId: createId('log'),
        goalId: task.goalId,
        taskId: task.taskId,
        actualMinutes: Math.round(value),
        outcome: '完成内容',
        note: note.trim(),
        recordedAt: new Date().toISOString(),
      });
      if (result.ok) {
        setNotice(result.message);
        closePanel();
      } else {
        setPanelError(result.message);
      }
    } finally {
      setSaving(false);
    }
  }

  async function complete(task: Task) {
    const result = await setTaskStatus(task.taskId, 'COMPLETED');
    setNotice(result.message);
  }

  /** 逾期任务挪到今天：清掉逾期标记，同时留在今天的清单里。 */
  async function moveToToday(task: Task) {
    const result = await updateTask(task.taskId, { dueDate: today });
    setNotice(result.message);
  }

  async function markBlocked(task: Task) {
    const result = await setTaskStatus(task.taskId, 'BLOCKED');
    setNotice(result.message);
  }

  if (error && !loading) {
    return (
      <PageContainer title={dateLabel}>
        <EmptyState
          variant="error"
          title="今天读取失败"
          description={`任务没有读出来，这不代表今天没有安排。点「重试」再读一次。${error}`}
          result="读成功后，逾期和今天到期的任务会回到这页。"
          actions={
            <Button variant="outline" onClick={() => void refresh()}>
              重试
            </Button>
          }
        />
      </PageContainer>
    );
  }

  if (loading) {
    return (
      <PageContainer title={dateLabel}>
        <DelayedSkeleton active label="正在读取今天的任务" rows={5} variant="table" />
      </PageContainer>
    );
  }

  if (state.goals.length === 0) {
    return (
      <PageContainer title={dateLabel}>
        <EmptyState
          title="还没有目标"
          description="先新建一个目标，写上期限和每周可投入时间。"
          result="建好之后，逾期和今天到期的任务会自动出现在这里。"
          actions={
            <>
              <Button onClick={() => navigate('/goals/new')}>新建目标</Button>
              {mode === 'mock' ? (
                <Button variant="outline" onClick={() => void seedDemoData()}>
                  填充演示数据
                </Button>
              ) : null}
            </>
          }
        />
      </PageContainer>
    );
  }

  const nothingScheduled = todayList.length === 0 && upcoming.every((day) => day.items.length === 0);

  return (
    <PageContainer
      title={dateLabel}
      extra={
        <>
          <Button variant="outline" size="sm" onClick={() => navigate('/goals')}>
            全部任务
          </Button>
          <Button
            size="sm"
            disabled={open.length === 0}
            title={open.length === 0 ? '今天没有待办任务，先添加任务' : undefined}
            onClick={(event) => {
              const first = shown[0] ?? open[0];
              if (first) openPanel(first, event.currentTarget);
            }}
          >
            <PencilLine aria-hidden="true" />
            记一笔
          </Button>
        </>
      }
    >
      <div className="-mt-2 mb-8 space-y-1 text-sm text-muted-foreground" role="status">
        <p>{summary}</p>
        {todayLogs.length > 0 ? (
          <p>
            今天已记 {todayLogs.length} 条 · {loggedMinutes} 分钟
          </p>
        ) : null}
      </div>

      {staleDay ? (
        <p className="mb-6 text-sm text-[var(--gr-warning-fg)]">
          <button
            type="button"
            className="underline underline-offset-2"
            onClick={() => {
              setToday(todayISO());
              setStaleDay(false);
            }}
          >
            已跨天，点此刷新
          </button>
        </p>
      ) : null}

      {notice ? (
        <p className="mb-6 text-sm text-[var(--gr-muted)]" role="status">
          {notice}
        </p>
      ) : null}

      {nothingScheduled ? (
        <EmptyState
          title="今天没有要做的事"
          description="去目标里给阶段任务加上期限。"
          result="到期的任务会回到今天清单，未来三天也会列出排期。"
          actions={<Button variant="outline" onClick={() => navigate('/goals')}>查看全部目标</Button>}
        />
      ) : (
        <>
          <section aria-labelledby="today-list-title" className="mb-10">
            <h2 id="today-list-title" className="mb-2 text-lg leading-6 font-semibold text-foreground">
              今天要做
            </h2>
            {todayList.length === 0 ? (
              <p className="text-sm text-[var(--gr-muted)]">今天没有到期任务。</p>
            ) : (
              <ul className="m-0 list-none border-t border-[var(--gr-hairline)] p-0">
                {shown.map((task) => {
                  const days = overdueDays(task, today);
                  const overdueTask = isOverdueTask(task, today);
                  return (
                    <li key={task.taskId} className="border-b border-[var(--gr-hairline)]">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
                      <span
                        aria-hidden="true"
                        className={
                          overdueTask
                            ? 'size-1.5 shrink-0 rounded-full bg-[var(--gr-brick)]'
                            : task.status === 'IN_PROGRESS'
                              ? 'size-1.5 shrink-0 rounded-full bg-[var(--gr-accent)]'
                              : 'size-1.5 shrink-0 rounded-full bg-[var(--gr-status-todo)]'
                        }
                      />
                      <Link
                        to={`/goals/${task.goalId}/execution?taskId=${task.taskId}`}
                        className="min-w-0 flex-1 truncate text-sm font-medium text-foreground hover:underline"
                      >
                        {task.title}
                      </Link>
                      <span className="text-2xs text-[var(--gr-muted)]">{goalTitle.get(task.goalId)}</span>
                      <span
                        className={
                          overdueTask
                            ? 'font-mono text-2xs tabular-nums text-[var(--gr-brick)]'
                            : 'font-mono text-2xs tabular-nums text-[var(--gr-muted)]'
                        }
                      >
                        {overdueTask ? `逾期 ${days} 天` : task.dueDate === today ? '今天到期' : '进行中'}
                      </span>
                      <span className="font-mono text-2xs tabular-nums text-[var(--gr-muted)]">
                        {task.plannedMinutes} 分
                      </span>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={(event) => openPanel(task, event.currentTarget)}
                        >
                          记一笔
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => void complete(task)}>
                          <Check aria-hidden="true" />
                          完成
                        </Button>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="sm" aria-label={`更多操作：${task.title}`}>
                              <MoreHorizontal aria-hidden="true" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {task.dueDate === today ? null : (
                              <DropdownMenuItem onSelect={() => void moveToToday(task)}>
                                延期到今天
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem
                              onSelect={() =>
                                navigate(`/goals/${task.goalId}/execution?taskId=${task.taskId}`)
                              }
                            >
                              打开任务
                            </DropdownMenuItem>
                            {task.status === 'BLOCKED' ? null : (
                              <DropdownMenuItem onSelect={() => void markBlocked(task)}>
                                记录受阻
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                      </div>
                      {panelTaskId === task.taskId ? (
                        <div className="w-full border-l-2 border-[var(--gr-accent)] pl-3">
                          <form
                            className="flex flex-col gap-2 py-2"
                            onSubmit={(event) => {
                              event.preventDefault();
                              void saveLog(task);
                            }}
                            onKeyDown={(event) => {
                              if (event.key === 'Escape') {
                                event.preventDefault();
                                closePanel();
                              }
                            }}
                          >
                            <div className="flex items-center gap-2">
                              <label htmlFor={`today-minutes-${task.taskId}`} className="text-2xs text-[var(--gr-muted)]">
                                实际分钟
                              </label>
                              <Input
                                ref={totalMinutesRef}
                                id={`today-minutes-${task.taskId}`}
                                type="number"
                                min={1}
                                value={minutes}
                                onChange={(event) => setMinutes(event.target.value)}
                                className="h-8 w-24"
                                aria-invalid={panelError ? true : undefined}
                                aria-describedby={panelError ? `today-panel-error` : undefined}
                              />
                              <label htmlFor={`today-note-${task.taskId}`} className="text-2xs text-[var(--gr-muted)]">
                                完成内容
                              </label>
                              <Input
                                id={`today-note-${task.taskId}`}
                                value={note}
                                onChange={(event) => setNote(event.target.value)}
                                placeholder="做到哪了"
                                className="h-8 flex-1"
                                aria-invalid={panelError ? true : undefined}
                                aria-describedby={panelError ? `today-panel-error` : undefined}
                              />
                              <Button type="submit" size="sm" disabled={saving}>
                                保存
                              </Button>
                              <Button type="button" variant="ghost" size="sm" onClick={closePanel}>
                                取消
                              </Button>
                            </div>
                            {panelError ? (
                              <p id="today-panel-error" role="alert" className="text-sm text-destructive">
                                {panelError}
                              </p>
                            ) : null}
                          </form>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
            {rest > 0 ? (
              <p className="mt-3 text-sm">
                <Link to="/goals" className="text-[var(--gr-accent)] hover:underline">
                  还有 {rest} 件
                </Link>
              </p>
            ) : null}
          </section>

          <section aria-labelledby="today-upcoming-title">
            <h2 id="today-upcoming-title" className="mb-2 text-lg leading-6 font-semibold text-foreground">
              接下来三天
            </h2>
            {upcoming.every((day) => day.items.length === 0) ? (
              <p className="text-sm text-[var(--gr-muted)]">未来三天没有排期。</p>
            ) : (
              <ul className="m-0 list-none border-t border-[var(--gr-hairline)] p-0">
                {upcoming.map(({ date, offset, items }) => (
                  <li
                    key={date}
                    className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-[var(--gr-hairline)] py-3"
                  >
                    <span className="w-24 shrink-0 font-mono text-2xs tabular-nums text-[var(--gr-muted)]">
                      {offset === 1 ? '明天' : `${daysBetween(today, date)} 天后`} {date.slice(5)}
                    </span>
                    {items.length === 0 ? (
                      <span className="text-sm text-[var(--gr-muted)]">没有排期</span>
                    ) : (
                      <>
                        <span className="text-sm text-foreground">
                          {items.slice(0, 2).map((task) => task.title).join(' · ')}
                        </span>
                        <span className="font-mono text-2xs tabular-nums text-[var(--gr-muted)]">
                          {items.length} 件
                        </span>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </PageContainer>
  );
}
