import { Button } from 'antd';
import dayjs from 'dayjs';
import type { Dayjs } from 'dayjs';
import { Link } from 'react-router';
import { TASK_STATUS_LABEL } from '../labels';
import type { Stage, Task, TaskStatus } from '../types';
import { formatMinutes, relativeDueLabel } from '../utils/format';

type TaskDue = 'overdue' | 'completed' | 'open' | 'unscheduled';
type StageState = 'empty' | 'complete' | 'overdue' | 'active' | 'idle';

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

function dueStateOf(task: Task, today: Dayjs): TaskDue {
  if (task.status === 'COMPLETED') return 'completed';
  if (!task.dueDate) return 'unscheduled';
  const due = dayjs(task.dueDate, 'YYYY-MM-DD');
  return due.isValid() && due.startOf('day').isBefore(today) ? 'overdue' : 'open';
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
 * 时间脊柱（docs/design/07-component-specifications.md §3）。
 * 阶段是节点，任务挂在节点上；逾期下沉标红、已完成收拢变轻。
 * 排序与状态都来自同一份已确认任务，不在组件里另造数据。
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
      plannedMinutes: rows.reduce((sum, row) => sum + row.task.plannedMinutes, 0),
    };
  });

  return (
    <section className="detail-spine" aria-label="时间脊柱">
      <div className="detail-spine__head">
        <h2 className="detail-section__title">时间脊柱</h2>
        <p className="detail-spine__note">
          阶段是节点，任务挂在节点上。逾期任务下沉并标红，完成的任务收拢变轻；左侧时间轴随滚动吸附，方便对照计划位置与实际位置。
        </p>
      </div>
      {nodes.length === 0 ? (
        <div className="detail-spine__empty gr-rise-in">
          <p className="detail-spine__empty-title">还没有已确认的阶段和任务。</p>
          <Button type="primary" onClick={onOpenPlanning}>
            去生成方案
          </Button>
          <p className="detail-inline-note">方案确认后，阶段会作为节点按顺序出现在这里。</p>
        </div>
      ) : (
        <ol className="spine">
          {nodes.map((node, index) => (
            <li
              key={node.stage.stageId}
              className="spine__node"
              data-testid="spine-node"
              data-state={node.state}
            >
              <div className="spine__axis" aria-hidden="true">
                <span className="spine__dot" />
              </div>
              <div className="spine__body">
                <p className="spine__meta">
                  阶段 {index + 1} · {node.rows.length} 项任务 · {formatMinutes(node.plannedMinutes)}
                </p>
                <h3 className="spine__stage">{node.stage.title}</h3>
                {node.rows.length === 0 ? (
                  <p className="spine__task-empty">这个阶段还没有任务。</p>
                ) : (
                  <ul className="spine__tasks gr-stagger">
                    {node.rows.map(({ task, due }) => {
                      const relative = relativeDueLabel(task.dueDate, today);
                      return (
                        <li key={task.taskId} data-testid="spine-task" data-due={due}>
                          <Link
                            className={`spine__task spine__task--${DUE_CLASS[due]} gr-interactive`}
                            to={`/goals/${goalId}/tasks`}
                            aria-label={`任务：${task.title}，${TASK_STATUS_LABEL[task.status]}，${relative}`}
                            title={task.dueDate ? `期限 ${task.dueDate}，${relative}` : '未排期'}
                          >
                            <span
                              className={`spine__status spine__status--${STATUS_CLASS[task.status]}`}
                              aria-hidden="true"
                            />
                            <span className="spine__task-title">{task.title}</span>
                            <span className="spine__task-meta">
                              {relative} · {task.priority} · {formatMinutes(task.plannedMinutes)}
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
