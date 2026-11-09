import dayjs, { type Dayjs } from 'dayjs';
import { useRef } from 'react';
import { Link } from 'react-router';
import { AnimatedBeam } from './ui/animated-beam';
import { Button } from './ui/button';
import { TASK_STATUS_LABEL } from '../labels';
import type { Stage, Task, TaskStatus } from '../types';
import { formatMinutes, relativeDueLabel } from '../utils/format';

type TaskDue = 'overdue' | 'completed' | 'open' | 'unscheduled';
type StageState = 'empty' | 'complete' | 'overdue' | 'active' | 'idle';
type Milestone = 'done' | 'over' | 'due' | 'blocked' | 'progress' | 'todo';

const STATUS_CLASS: Record<TaskStatus, string> = {
  TODO: 'todo',
  IN_PROGRESS: 'progress',
  BLOCKED: 'blocked',
  COMPLETED: 'done',
};

const DUE_RANK: Record<TaskDue, number> = { overdue: 0, open: 1, unscheduled: 2, completed: 3 };

const DUE_CLASS: Record<TaskDue, string> = {
  overdue: 'sink',
  open: 'open',
  unscheduled: 'unscheduled',
  completed: 'settled',
};

const DUE_SOON_DAYS = 3;

function daysUntil(date: string | null, today: Dayjs): number | null {
  if (!date) return null;
  const due = dayjs(date, 'YYYY-MM-DD');
  if (!due.isValid()) return null;
  return due.startOf('day').diff(today, 'day');
}

function dueStateOf(task: Task, today: Dayjs): TaskDue {
  if (task.status === 'COMPLETED') return 'completed';
  if (!task.dueDate) return 'unscheduled';
  const days = daysUntil(task.dueDate, today);
  return days !== null && days < 0 ? 'overdue' : 'open';
}

/**
 * 里程碑形状只回答一个问题：这个任务在路线上的位置是否安全。
 * 逾期是砖红菱形路障，临期是琥珀虚线圆，进行中是主色圆环，完成是实心圆点。
 */
function milestoneOf(task: Task, due: TaskDue, today: Dayjs): Milestone {
  if (due === 'completed') return 'done';
  if (due === 'overdue') return 'over';
  const days = daysUntil(task.dueDate, today);
  if (days !== null && days >= 0 && days <= DUE_SOON_DAYS) return 'due';
  if (task.status === 'BLOCKED') return 'blocked';
  if (task.status === 'IN_PROGRESS') return 'progress';
  return 'todo';
}

function stageStateOf(rows: { task: Task; due: TaskDue }[]): StageState {
  if (rows.length === 0) return 'empty';
  if (rows.every((row) => row.due === 'completed')) return 'complete';
  if (rows.some((row) => row.due === 'overdue')) return 'overdue';
  if (rows.some((row) => row.task.status === 'IN_PROGRESS')) return 'active';
  return 'idle';
}

interface DetailSpineProps {
  goalId: string;
  stages: Stage[];
  tasks: Task[];
  onOpenPlanning: () => void;
}

/**
 * 路线脊柱 —— GoalRoute 的标志性元素。
 *
 * 概念：目标是一条路线。阶段是路线上的站点，任务是站点之间的里程碑；
 * 沿轨道向上延伸的实线是「已经铺好的路面」，比例来自已确认任务的完成数。
 * 它不是装饰：轨道长度 = 完成进度；菱形路障 = 逾期任务；虚线环 = 临期任务；
 * 高亮站点 = 当前正在走的阶段。所有取值都来自同一份已确认任务。
 */
export function DetailSpine({ goalId, stages, tasks, onOpenPlanning }: DetailSpineProps) {
  const today = dayjs().startOf('day');
  const nodes = stages.map((stage) => {
    const rows = tasks
      .filter((task) => task.stageId === stage.stageId)
      .map((task) => ({ task, due: dueStateOf(task, today) }))
      .sort(
        (a, b) =>
          DUE_RANK[a.due] - DUE_RANK[b.due] ||
          (a.task.dueDate ?? '9999-99-99').localeCompare(b.task.dueDate ?? '9999-99-99') ||
          a.task.title.localeCompare(b.task.title),
      );
    return {
      stage,
      rows,
      state: stageStateOf(rows),
      doneCount: rows.filter((row) => row.due === 'completed').length,
      overdueCount: rows.filter((row) => row.due === 'overdue').length,
      plannedMinutes: rows.reduce((sum, row) => sum + row.task.plannedMinutes, 0),
    };
  });

  const totalTasks = tasks.length;
  const completedCount = tasks.filter((task) => task.status === 'COMPLETED').length;
  const overdueCount = tasks.filter((task) => dueStateOf(task, today) === 'overdue').length;
  const dueSoonCount = tasks.filter(
    (task) => milestoneOf(task, dueStateOf(task, today), today) === 'due',
  ).length;
  const progressPct = totalTasks === 0 ? 0 : Math.round((completedCount / totalTasks) * 100);
  const currentIndex = nodes.findIndex((node) => node.state !== 'complete' && node.rows.length > 0);
  const spineRef = useRef<HTMLOListElement>(null);
  // 每个站点一个稳定的 ref 对象：AnimatedBeam 在 effect 里读 ref.current，
  // 若每次渲染新建 { current } 副本，effect 只能读到 null。
  const dotRefs = useRef<Array<{ current: HTMLSpanElement | null }>>([]);
  const dotRefAt = (index: number) => {
    dotRefs.current[index] ??= { current: null };
    return dotRefs.current[index];
  };

  return (
    <section className="detail-spine" aria-label="路线脊柱">
      <div className="detail-spine__head">
        <h2 className="detail-section__title">路线脊柱</h2>
      </div>
      {nodes.length === 0 ? (
        <div className="detail-spine__empty gr-rise-in" data-narrative="three-beat" role="status">
          <p className="detail-spine__empty-title" data-beat="situation">
            还没有已确认的阶段和任务。
          </p>
          <p className="m-0 mb-3 max-w-[40em] text-sm leading-[1.6] text-[var(--gr-slate)]" data-beat="action">
            去方案预览生成初始计划。
          </p>
          <Button onClick={onOpenPlanning}>去生成方案</Button>
          <p className="m-0 mt-3 max-w-[40em] text-2xs leading-4 text-[var(--gr-muted)]" data-beat="result">
            方案确认后，阶段会作为站点按顺序出现在这条路线上。
          </p>
        </div>
      ) : (
        <>
          <div className="route-head">
            <p className="route-head__line">
              <span className="route-head__progress">
                已铺 {completedCount} / {totalTasks}
              </span>
              {currentIndex >= 0 ? (
                <span className="route-head__current">当前 第 {currentIndex + 1} 站</span>
              ) : (
                <span className="route-head__current">路线已走完</span>
              )}
              {overdueCount > 0 ? (
                <span className="route-head__flag route-head__flag--over">逾期 {overdueCount}</span>
              ) : null}
              {dueSoonCount > 0 ? (
                <span className="route-head__flag route-head__flag--due">临期 {dueSoonCount}</span>
              ) : null}
            </p>
            <ul className="route-legend" aria-label="里程碑标记含义">
              <li>
                <span className="route-legend__mark route-legend__mark--done" aria-hidden="true" />
                已完成
              </li>
              <li>
                <span className="route-legend__mark route-legend__mark--progress" aria-hidden="true" />
                进行中
              </li>
              <li>
                <span className="route-legend__mark route-legend__mark--due" aria-hidden="true" />
                临期
              </li>
              <li>
                <span className="route-legend__mark route-legend__mark--over" aria-hidden="true" />
                逾期
              </li>
              <li>
                <span className="route-legend__mark route-legend__mark--todo" aria-hidden="true" />
                待办
              </li>
            </ul>
          </div>
          <ol className="spine" aria-label={`路线进度 ${progressPct}%`} ref={spineRef}>
            {currentIndex > 0 ? (
              <AnimatedBeam
                containerRef={spineRef}
                fromRef={dotRefAt(currentIndex - 1)}
                toRef={dotRefAt(currentIndex)}
                className="spine__beam"
                duration={2.4}
              />
            ) : null}
            {nodes.map((node, index) => {
              const current = index === currentIndex;
              const walked = node.state === 'complete';
              return (
                <li
                  key={node.stage.stageId}
                  className="spine__node"
                  data-testid="spine-node"
                  data-state={node.state}
                  data-current={current ? 'true' : undefined}
                  data-walked={walked ? 'true' : undefined}
                  data-last={index === nodes.length - 1 ? 'true' : undefined}
                >
                  <div className="spine__axis" aria-hidden="true">
                    <span className="spine__rail" />
                    <span className="spine__dot" ref={dotRefAt(index)}>
                      <span className="spine__dot-core" />
                    </span>
                  </div>
                  <div className="spine__body">
                    <h3 className="spine__stage">{node.stage.title}</h3>
                    <p className="spine__meta">
                      站点 {String(index + 1).padStart(2, '0')} · {node.rows.length} 项 · 已完成{' '}
                      {node.doneCount}/{node.rows.length} · {formatMinutes(node.plannedMinutes)}
                      {node.overdueCount > 0 ? ` · 逾期 ${node.overdueCount}` : ''}
                      {current ? ' · 当前站' : ''}
                    </p>
                    {node.rows.length === 0 ? (
                      <p className="spine__task-empty">这个站点还没有任务。</p>
                    ) : (
                      <ul className="spine__tasks gr-stagger">
                        {node.rows.map(({ task, due }) => {
                          const relative = relativeDueLabel(task.dueDate, today);
                          const milestone = milestoneOf(task, due, today);
                          const dueText = due === 'completed' ? '已完成' : relative;
                          return (
                            <li key={task.taskId} data-testid="spine-task" data-due={due}>
                              <Link
                                className={`spine__task spine__task--${DUE_CLASS[due]} gr-interactive`}
                                to={`/goals/${goalId}/tasks`}
                                aria-label={`任务：${task.title}，${TASK_STATUS_LABEL[task.status]}，${dueText}`}
                                title={task.dueDate ? `期限 ${task.dueDate}，${dueText}` : '未排期'}
                              >
                                <span
                                  className={`spine__status spine__status--${STATUS_CLASS[task.status]} spine__milestone spine__milestone--${milestone}`}
                                  aria-hidden="true"
                                />
                                <span className="spine__task-title">
                                  <span className="spine__task-name">{task.title}</span>
                                  <span className="spine__task-dur">{formatMinutes(task.plannedMinutes)}</span>
                                </span>
                                <span
                                  className={`spine__task-meta${due === 'overdue' ? ' spine__task-meta--over' : ''}`}
                                >
                                  {dueText}
                                </span>
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </section>
  );
}
