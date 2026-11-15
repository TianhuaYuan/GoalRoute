import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { motion, useReducedMotion } from 'motion/react';
import { toast } from 'sonner';
import { Alert } from '../components/ui/alert';
import { Button } from '../components/ui/button';
import { CardSpotlight } from '../components/ui/card-spotlight';
import { InlineTitleEditor } from '../components/InlineTitleEditor';
import { TaskStatusSelect } from '../components/StatusTag';
import { DelayedSkeleton } from '../components/DelayedSkeleton';
import { EmptyState } from '../components/EmptyState';
import { PageContainer } from '../components/PageContainer';
import { TaskViewSwitch, useRestoreTaskViewScroll } from '../components/TaskViewSwitch';
import { TASK_STATUS_LABEL } from '../labels';
import { tasksForGoal } from '../mock/engine';
import { useMediaQuery } from '../lib/useMediaQuery';
import { useDemoStore } from '../store';
import type { Task, TaskStatus } from '../types';
import { formatMinutes, relativeDueLabel } from '../utils/format';

const COLUMNS: TaskStatus[] = ['TODO', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED'];

/** 看板卡副行只要「还剩多久」，把「到期」交给颜色表达。 */
function boardRelative(dueDate: string | null, completed: boolean): string {
  if (completed) return '已完成';
  const raw = relativeDueLabel(dueDate);
  if (raw === '今天到期') return '今天';
  if (raw === '明天到期') return '明天';
  return raw.replace(/ 天后到期$/, ' 天后');
}

interface MoveFailure {
  taskId: string;
  title: string;
  to: TaskStatus;
  message: string;
}

export function BoardPage() {
  const { goalId = '' } = useParams();
  const navigate = useNavigate();
  const { state, loading, error, reset, setTaskStatus, updateTask } = useDemoStore();
  const reduce = useReducedMotion();
  /** <768 四列纵向堆叠（CSS 负责布局），跨列拖拽在触屏上不可用，这里直接关掉。 */
  const stacked = useMediaQuery('(max-width: 767px)');

  /** 乐观更新：先按用户意图移动行，服务端返回失败时删除覆盖、回到原列。 */
  const [overrides, setOverrides] = useState<Record<string, TaskStatus>>({});
  const [savingTaskId, setSavingTaskId] = useState<string | null>(null);
  const [failure, setFailure] = useState<MoveFailure | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<TaskStatus | null>(null);
  const [landedId, setLandedId] = useState<string | null>(null);
  const landedTimer = useRef<number | null>(null);

  useRestoreTaskViewScroll(goalId);

  // 卸载时取消落位计时器，避免测试或切换页面后再更新状态。
  useEffect(
    () => () => {
      if (landedTimer.current !== null) {
        window.clearTimeout(landedTimer.current);
        landedTimer.current = null;
      }
    },
    [],
  );

  // 服务端状态追上乐观值后清掉覆盖，避免下次刷新时用旧意图覆盖真实数据。
  useEffect(() => {
    setOverrides((current) => {
      const next: Record<string, TaskStatus> = {};
      let changed = false;
      for (const [taskId, status] of Object.entries(current)) {
        const server = state.tasks.find((task) => task.taskId === taskId);
        if (!server || server.status !== status) {
          next[taskId] = status;
        } else {
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [state.tasks]);

  const goal = state.goals.find((item) => item.goalId === goalId);

  if (loading) {
    return (
      <PageContainer title="正在读取看板">
        <DelayedSkeleton active label="正在读取任务" rows={4} variant="table" />
      </PageContainer>
    );
  }

  if (error) {
    return (
      <PageContainer title="读取失败">
        <EmptyState
          variant="error"
          title="看板读取失败"
          description="点「重试」再读一次。"
          actions={
            <Button variant="outline" onClick={() => void reset()}>
              重试
            </Button>
          }
        />
      </PageContainer>
    );
  }

  if (!goal) {
    return (
      <PageContainer title="找不到这个目标">
        <EmptyState
          title="找不到这个目标"
          actions={<Button onClick={() => navigate('/goals')}>返回目标列表</Button>}
        />
      </PageContainer>
    );
  }

  const tasks = tasksForGoal(state.tasks, state.stages, goal.goalId);

  const statusOf = (task: Task): TaskStatus => overrides[task.taskId] ?? task.status;

  const byStatus = COLUMNS.reduce<Record<TaskStatus, Task[]>>(
    (groups, status) => {
      groups[status] = tasks.filter((task) => statusOf(task) === status);
      return groups;
    },
    { TODO: [], IN_PROGRESS: [], BLOCKED: [], COMPLETED: [] },
  );

  async function move(task: Task, next: TaskStatus) {
    const from = statusOf(task);
    if (next === from || savingTaskId === task.taskId) return;
    setFailure(null);
    setSavingTaskId(task.taskId);
    setOverrides((current) => ({ ...current, [task.taskId]: next }));

    const result = await setTaskStatus(task.taskId, next);
    setSavingTaskId(null);
    if (result.ok) {
      toast.success(result.message);
      // 落位反馈：行进入新列后 180ms 淡入归位，只做一次，不循环高亮。
      setLandedId(task.taskId);
      if (landedTimer.current !== null) window.clearTimeout(landedTimer.current);
      landedTimer.current = window.setTimeout(() => {
        setLandedId((current) => (current === task.taskId ? null : current));
        landedTimer.current = null;
      }, 240);
      return;
    }
    // 失败回滚：删掉覆盖值，行自动回到原列。
    setOverrides((current) => {
      const copy = { ...current };
      delete copy[task.taskId];
      return copy;
    });
    setFailure({ taskId: task.taskId, title: task.title, to: next, message: result.message });
  }

  function dropOn(status: TaskStatus, taskId: string) {
    const task = tasks.find((item) => item.taskId === taskId);
    if (task) void move(task, status);
  }

  return (
    <PageContainer
      title="看板"
      extra={
        <div className="flex items-center gap-3">
          <TaskViewSwitch goalId={goal.goalId} current="board" />
          <Button
            onClick={() => navigate(`/goals/${goal.goalId}/execution`)}
            disabled={tasks.length === 0}
            title={tasks.length === 0 ? '先添加任务，才能记录执行' : undefined}
          >
            记录执行
          </Button>
        </div>
      }
    >
      {failure ? (
        <div className="board-failure">
          <Alert
            tone="error"
            title={`「${failure.title}」没能改成「${TASK_STATUS_LABEL[failure.to]}」：${failure.message}`}
            action={
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const task = tasks.find((item) => item.taskId === failure.taskId);
                    setFailure(null);
                    if (task) void move(task, failure.to);
                  }}
                >
                  重试
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setFailure(null)}>
                  关闭
                </Button>
              </div>
            }
          />
        </div>
      ) : null}

      {tasks.length === 0 ? (
        <EmptyState
          title="还没有任务"
          actions={
            <Button onClick={() => navigate(`/goals/${goal.goalId}/planning`)}>
              打开方案预览
            </Button>
          }
        />
      ) : (
        <div className="board" role="group" aria-label="任务看板，按状态分列">
          {COLUMNS.map((status) => {
            const columnTasks = byStatus[status];
            const over = dragOver === status;
            return (
              <section
                key={status}
                className={`board__col${over ? ' board__col--over' : ''}`}
                aria-label={`${TASK_STATUS_LABEL[status]}列，共 ${columnTasks.length} 项`}
                onDragOver={
                  stacked
                    ? undefined
                    : (event) => {
                        event.preventDefault();
                        if (dragOver !== status) setDragOver(status);
                      }
                }
                onDragLeave={
                  stacked
                    ? undefined
                    : (event) => {
                        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                          setDragOver((current) => (current === status ? null : current));
                        }
                      }
                }
                onDrop={
                  stacked
                    ? undefined
                    : (event) => {
                        event.preventDefault();
                        setDragOver(null);
                        setDraggingId(null);
                        const taskId = event.dataTransfer?.getData('text/plain') || draggingId;
                        if (taskId) dropOn(status, taskId);
                      }
                }
              >
                <header className="board__col-head">
                  <span className="flex items-baseline gap-2">
                    <h2 className="board__col-title">{TASK_STATUS_LABEL[status]}</h2>
                    <span className="board__count">{columnTasks.length}</span>
                  </span>
                </header>
                {columnTasks.length === 0 ? (
                  <div
                    className="board__empty"
                    style={stacked ? { display: 'none' } : undefined}
                    title="拖到这一列"
                  >
                    <EmptyState
                      size="compact"
                      bordered={false}
                      title={over ? '松手放到这里' : `没有${TASK_STATUS_LABEL[status]}任务`}
                    />
                  </div>
                ) : (
                  <ul className="board__rows">
                    {columnTasks.map((task) => {
                      /* 已完成的任务不再用逾期/临期色提醒，也不显示「逾期」字样 */
                      const relative = boardRelative(task.dueDate, statusOf(task) === 'COMPLETED');
                      const duration = formatMinutes(task.plannedMinutes);
                      const meta = `${relative} · ${duration}`;
                      const dueTone =
                        relative.startsWith('逾期')
                          ? 'board__meta-overdue'
                          : relative === '今天' ||
                              relative === '明天' ||
                              /^[1-3] 天后$/.test(relative)
                            ? 'board__meta-soon'
                            : '';
                      const saving = savingTaskId === task.taskId;
                      return (
                        <motion.li
                          key={task.taskId}
                          layout={!reduce}
                          whileHover={reduce ? undefined : { y: -1 }}
                          initial={false}
                          animate={
                            reduce
                              ? { opacity: 1 }
                              : landedId === task.taskId
                                ? { opacity: [0.55, 1], y: [-4, 0] }
                                : { opacity: 1, y: 0 }
                          }
                          transition={{ duration: reduce ? 0 : 0.18, ease: [0.2, 0, 0, 1] }}
                          className={[
                            'board__row',
                            draggingId === task.taskId ? 'board__row--dragging' : '',
                          ]
                            .filter(Boolean)
                            .join(' ')}
                          data-testid="board-row"
                          data-task-id={task.taskId}
                          data-status={statusOf(task)}
                          aria-busy={saving}
                          draggable={!stacked}
                          onDragStartCapture={
                            stacked
                              ? undefined
                              : (event) => {
                                  setDraggingId(task.taskId);
                                  event.dataTransfer?.setData('text/plain', task.taskId);
                                  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
                                }
                          }
                          onDragEndCapture={
                            stacked
                              ? undefined
                              : () => {
                                  setDraggingId(null);
                                  setDragOver(null);
                                }
                          }
                        >
                          <CardSpotlight
                            className="board__spotlight"
                            contentClassName="board__surface"
                            disabled={!relative.startsWith('逾期')}
                          >
                            <InlineTitleEditor
                              className="board__title"
                              title={task.title}
                              onSave={async (title) => {
                                const result = await updateTask(task.taskId, { title });
                                if (result.ok) toast.success(result.message);
                                else toast.error(result.message);
                                return result;
                              }}
                            />
                            <p className="board__meta" title={meta}>
                              <span className={dueTone || undefined}>{relative}</span> ·{' '}
                              <span className="whitespace-nowrap">{duration}</span>
                            </p>
                            <span className="board__status">
                              <TaskStatusSelect
                                status={statusOf(task)}
                                ariaLabel={`${task.title}的状态`}
                                disabled={saving}
                                options={COLUMNS.map((item) => ({
                                  value: item,
                                  label: TASK_STATUS_LABEL[item],
                                }))}
                                onChange={(next) => void move(task, next)}
                              />
                            </span>
                          </CardSpotlight>
                        </motion.li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
    </PageContainer>
  );
}
