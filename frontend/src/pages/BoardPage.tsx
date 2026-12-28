import '../studio-execution.css';
import { ChevronDown, MessageSquare } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { motion, useReducedMotion } from 'motion/react';
import { toast } from 'sonner';
import { Alert } from '../components/ui/alert';
import { Button } from '../components/ui/button';
import { Select } from '../components/ui/select';
import { InlineTitleEditor } from '../components/InlineTitleEditor';
import { TaskStatusSelect } from '../components/StatusTag';
import { DelayedSkeleton } from '../components/DelayedSkeleton';
import { EmptyState } from '../components/EmptyState';
import { useRestoreTaskViewScroll } from '../components/TaskViewSwitch';
import { TASK_STATUS_LABEL } from '../labels';
import { stagesForGoal, tasksForGoal } from '../mock/engine';
import { useMediaQuery } from '../lib/useMediaQuery';
import { useDemoStore } from '../store';
import { goalChatPath } from '../goal-chat-location';
import { taskDiscussionIntent } from '../task-discussion';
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
  const { state, loading, error, reset, setTaskStatus, updateTask, mode } = useDemoStore();
  const reduce = useReducedMotion();
  /** <768 四列纵向堆叠（CSS 负责布局），跨列拖拽在触屏上不可用，这里直接关掉。 */
  const stacked = useMediaQuery('(max-width: 767px)');

  /** 乐观更新：先按用户意图移动行，服务端返回失败时删除覆盖、回到原列。 */
  const [overrides, setOverrides] = useState<Record<string, TaskStatus>>({});
  const [savingIds, setSavingIds] = useState<string[]>([]);
  const [collapsed, setCollapsed] = useState<TaskStatus[]>([]);
  const restoreTaskFocus = useRef<string | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const [failure, setFailure] = useState<MoveFailure | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<TaskStatus | null>(null);
  const [landedId, setLandedId] = useState<string | null>(null);
  const [selectedStage, setSelectedStage] = useState('');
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

  useEffect(() => {
    const id = restoreTaskFocus.current;
    if (!id || savingIds.includes(id)) return;
    restoreTaskFocus.current = null;
    if (document.activeElement !== document.body) return;
    const row = Array.from(boardRef.current?.querySelectorAll<HTMLElement>('[data-task-id]') ?? [])
      .find(element => element.dataset.taskId === id);
    row?.querySelector<HTMLButtonElement>('[role="combobox"]')?.focus();
  }, [savingIds]);

  const goal = state.goals.find((item) => item.goalId === goalId);

  if (loading) {
    return (
      <div className="w-full">
        <DelayedSkeleton active label="正在读取任务" rows={4} variant="table" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="w-full">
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
      </div>
    );
  }

  if (!goal) {
    return (
      <div className="w-full">
        <EmptyState
          title="找不到这个目标"
          actions={<Button onClick={() => navigate('/goals')}>返回目标列表</Button>}
        />
      </div>
    );
  }

  const tasks = tasksForGoal(state.tasks, state.stages, goal.goalId);
  const stages = stagesForGoal(state.stages, goal.goalId);
  const stageTitle = new Map(stages.map(stage => [stage.stageId, stage.title]));
  const stageFilter = stages.some(stage => stage.stageId === selectedStage) ? selectedStage : '';
  const visibleTasks = stageFilter ? tasks.filter(task => task.stageId === stageFilter) : tasks;

  const statusOf = (task: Task): TaskStatus => overrides[task.taskId] ?? task.status;

  const byStatus = COLUMNS.reduce<Record<TaskStatus, Task[]>>(
    (groups, status) => {
      groups[status] = visibleTasks.filter((task) => statusOf(task) === status);
      return groups;
    },
    { TODO: [], IN_PROGRESS: [], BLOCKED: [], COMPLETED: [] },
  );

  async function move(task: Task, next: TaskStatus) {
    const from = statusOf(task);
    if (next === from || savingIds.includes(task.taskId)) return;
    setFailure(null);
    setSavingIds(ids => [...ids, task.taskId]);
    setCollapsed(current => current.filter(status => status !== next));
    setOverrides((current) => ({ ...current, [task.taskId]: next }));

    const result = await setTaskStatus(task.taskId, next);
    setSavingIds(ids => ids.filter(id => id !== task.taskId));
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
    <div className="studio-exec studio-board">
      {tasks.length > 0 && <header className="studio-head">
        <div><h2>任务看板</h2><p>{visibleTasks.length} 项任务 · {byStatus.IN_PROGRESS.length} 项进行中 · {byStatus.BLOCKED.length} 项受阻</p></div>
        <div className="studio-filter">
          <span>阶段</span>
          <Select
            ariaLabel="阶段"
            size="sm"
            className="min-w-[156px]"
            value={stageFilter}
            options={[
              { value: '', label: '全部阶段' },
              ...stages.map((stage) => ({ value: stage.stageId, label: stage.title })),
            ]}
            onChange={(value) => setSelectedStage(value)}
          />
        </div>
      </header>}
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
        <div ref={boardRef} className="board" role="group" aria-label="任务看板，按状态分列">
          {COLUMNS.map((status) => {
            const columnTasks = byStatus[status];
            const over = dragOver === status;
            const isOpen = !collapsed.includes(status);
            return (
              <section
                key={status}
                className={`board__col${over ? ' board__col--over' : ''}`}
                data-status={status}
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
                  <h3 className="board__col-title">
                    <button type="button" className="studio-lane-toggle"
                      aria-expanded={isOpen} aria-controls={`lane-${status}`}
                      onClick={() => setCollapsed(current => isOpen
                        ? [...current, status] : current.filter(item => item !== status))}>
                      {TASK_STATUS_LABEL[status]}
                      <span className="board__count">{columnTasks.length}</span>
                      <ChevronDown size={16} aria-hidden="true" />
                    </button>
                  </h3>
                </header>
                <div id={`lane-${status}`} hidden={!isOpen}>
                  {columnTasks.length === 0 ? (
                    <div
                      className="board__empty"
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
                        const dueTone =
                          relative.startsWith('逾期')
                            ? 'board__meta-overdue'
                            : relative === '今天' ||
                                relative === '明天' ||
                                /^[1-3] 天后$/.test(relative)
                              ? 'board__meta-soon'
                              : '';
                        const saving = savingIds.includes(task.taskId);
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
                            <div className="board__spotlight board__surface">
                              <span className="studio-card-stage">{stageTitle.get(task.stageId) ?? task.stageId}</span>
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
                              <p className="board__meta">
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
                                  onChange={next => {
                                    restoreTaskFocus.current = task.taskId;
                                    void move(task, next);
                                  }}
                                />
                              </span>
                              {mode === 'api' && <Button className="board__chat" variant="ghost" size="sm"
                                aria-label={`与助手讨论${task.title}`}
                                onClick={() => navigate(goalChatPath(task.goalId), { state: { handoffSource: 'board', handoffIntent: taskDiscussionIntent(task.title) } })}>
                                <MessageSquare aria-hidden="true" />和助手讨论</Button>}
                            </div>
                          </motion.li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
