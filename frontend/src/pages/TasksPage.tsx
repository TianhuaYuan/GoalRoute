import '../studio-execution.css';
import { ClockPlus, Info, MessageSquare, Pencil } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import { InlineTitleEditor } from '../components/InlineTitleEditor';
import { Alert } from '../components/ui/alert';
import { Button } from '../components/ui/button';
import { Checkbox } from '../components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Select } from '../components/ui/select';
import { Textarea } from '../components/ui/textarea';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../components/ui/tooltip';
import { DelayedSkeleton } from '../components/DelayedSkeleton';
import { EmptyState } from '../components/EmptyState';
import { PriorityTag, StatusTag, TaskStatusSelect } from '../components/StatusTag';
import { useRestoreTaskViewScroll } from '../components/TaskViewSwitch';
import { TASK_STATUS_LABEL } from '../labels';
import { formatMinutes } from '../utils/format';
import { stagesForGoal, tasksForGoal } from '../mock/engine';
import { useMediaQuery } from '../lib/useMediaQuery';
import { useDemoStore } from '../store';
import { goalChatPath } from '../goal-chat-location';
import { taskDiscussionIntent } from '../task-discussion';
import type { GoalCalendar, PriorityLabel, Task, TaskEditInput, TaskStatus } from '../types';

const STATUS_OPTIONS: TaskStatus[] = ['TODO', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED'];
const PRIORITY_OPTIONS: PriorityLabel[] = ['高', '中', '低'];

/**
 * 行内改期限：点日期进入输入，Enter 保存、Esc 取消。
 * 标题同样走行内编辑（InlineTitleEditor），其余字段仍走编辑弹窗。
 */
function InlineDueDate({
  task,
  onSave,
}: {
  task: Task;
  onSave: (taskId: string, dueDate: string | null) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(task.dueDate ?? '');
  const [busy, setBusy] = useState(false);

  const commit = async () => {
    setBusy(true);
    await onSave(task.taskId, value === '' ? null : value);
    setBusy(false);
    setEditing(false);
  };

  if (!editing) {
    return (
      <button
        type="button"
        className="gr-link whitespace-nowrap tabular-nums"
        aria-label={`修改期限：${task.title}`}
        onClick={() => {
          setValue(task.dueDate ?? '');
          setEditing(true);
        }}
      >
        {task.dueDate ?? '无'}
      </button>
    );
  }

  return (
    <Input
      autoFocus
      type="date"
      value={value}
      disabled={busy}
      aria-label={`${task.title}的期限`}
      className="h-7 w-[132px] text-xs"
      onChange={(event) => setValue(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          void commit();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          setEditing(false);
        }
      }}
      onBlur={() => {
        if (!busy) setEditing(false);
      }}
    />
  );
}

/** 完成条件最多两行，超出部分由原生 title 兜底显示全文；不靠运行时测宽，行高稳定。 */
function CriteriaCell({ text }: { text: string }) {
  return (
    // overflow-wrap:anywhere 兜住无空格长串（token / 哈希）：不加时它会被 line-clamp 横向裁掉，只露一行。
    <span className="line-clamp-2 font-normal text-[var(--gr-slate)] [overflow-wrap:anywhere]">
      {text}
    </span>
  );
}

export function TasksPage() {
  const { goalId = '' } = useParams();
  const navigate = useNavigate();
  const { state, setTaskStatus, updateTask, loading, error, reset, getCalendar, mode } = useDemoStore();
  const goal = state.goals.find((item) => item.goalId === goalId);
  const [calendar, setCalendar] = useState<GoalCalendar | null>(null);
  const [calendarError, setCalendarError] = useState<string | null>(null);
  const [calendarAttempt, setCalendarAttempt] = useState(0);
  const [editing, setEditing] = useState<Task | null>(null);
  const [editDueDate, setEditDueDate] = useState<string | null>(null);
  const [editPriority, setEditPriority] = useState<PriorityLabel>('中');
  const [editPlannedMinutes, setEditPlannedMinutes] = useState(0);
  const [editCompletionCriteria, setEditCompletionCriteria] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [statusFilter, setStatusFilter] = useState('');
  const [query, setQuery] = useState('');
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  /** <1024 换成卡片列表（任务名 + 状态/期限徽标 + 编辑/记一笔）。
      768–1023 的内容区只有 464–720px，十列 972px 在这里仍需盲横滚，卡片比「藏列 + 横滚」更可读。 */
  const compact = useMediaQuery('(max-width: 1023px)');
  /** 关闭编辑浮层后把焦点还给触发按钮（Radix 在程序化打开时默认落到 body）。 */
  const editTriggerRef = useRef<HTMLButtonElement | null>(null);

  useRestoreTaskViewScroll(goalId);

  const openEdit = (task: Task) => {
    setEditing(task);
    setEditDueDate(task.dueDate);
    setEditPriority(task.priority);
    setEditPlannedMinutes(task.plannedMinutes);
    setEditCompletionCriteria(task.completionCriteria);
    setEditError(null);
  };

  const closeEdit = () => {
    if (saving) return;
    setEditing(null);
    setEditError(null);
  };

  const saveEdit = async () => {
    if (!editing) return;
    const criteria = editCompletionCriteria.trim();
    if (criteria === '') {
      setEditError('完成标准不能为空');
      return;
    }
    setEditError(null);
    const input: TaskEditInput = {};
    if (editDueDate !== editing.dueDate) input.dueDate = editDueDate;
    if (editPriority !== editing.priority) input.priority = editPriority;
    if (editPlannedMinutes !== editing.plannedMinutes) input.plannedMinutes = editPlannedMinutes;
    if (criteria !== editing.completionCriteria) input.completionCriteria = criteria;
    if (Object.keys(input).length === 0) {
      toast.info('没有需要保存的变化。');
      setEditing(null);
      return;
    }
    setSaving(true);
    const result = await updateTask(editing.taskId, input);
    setSaving(false);
    if (result.ok) {
      toast.success(result.message);
      setEditing(null);
    } else {
      toast.error(result.message);
    }
  };

  useEffect(() => {
    if (!goalId) return;
    let cancelled = false;
    setCalendar(null);
    setCalendarError(null);
    getCalendar(goalId)
      .then((data) => {
        if (!cancelled) setCalendar(data);
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setCalendar(null);
          setCalendarError(caught instanceof Error ? caught.message : String(caught));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [goalId, getCalendar, calendarAttempt]);

  if (loading) {
    return (
      <div className="w-full">
        <DelayedSkeleton active label="正在读取任务" rows={6} variant="table" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="w-full">
        <EmptyState
          variant="error"
          title="任务读取失败"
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

  const stages = stagesForGoal(state.stages, goal.goalId);
  const tasks = tasksForGoal(state.tasks, state.stages, goal.goalId);
  const keyword = query.trim().toLowerCase();
  const searchedTasks = tasks.filter(task =>
    (!statusFilter || task.status === statusFilter) &&
    (!keyword || task.title.toLowerCase().includes(keyword) ||
      task.completionCriteria.toLowerCase().includes(keyword)),
  );
  const filtered = Boolean(keyword || statusFilter);
  const clearFilters = () => {
    setQuery('');
    setStatusFilter('');
    setSelected([]);
  };
  const renderStatus = (task: Task) => (
    <TaskStatusSelect
      status={task.status}
      ariaLabel={`${task.title}的状态`}
      options={STATUS_OPTIONS.map(value => ({ value, label: TASK_STATUS_LABEL[value] }))}
      onChange={async next => {
        const result = await setTaskStatus(task.taskId, next);
        if (result.ok) toast.success(result.message);
        else toast.error(result.message);
      }}
    />
  );
  const visibleSelection = searchedTasks.filter(task => selected.includes(task.taskId)).map(task => task.taskId);
  /** 批量把选中任务标记为已完成；逐条走同一 PATCH，失败条目回滚由 store 负责。 */
  const bulkComplete = async () => {
    setBulkBusy(true);
    const results = await Promise.all(visibleSelection.map((taskId) => setTaskStatus(taskId, 'COMPLETED')));
    const failed = results.filter((result) => !result.ok).length;
    setBulkBusy(false);
    setSelecting(false);
    setSelected([]);
    if (failed === 0) toast.success(`已把 ${results.length} 个任务标记为已完成。`);
    else toast.error(`${failed} 个任务未更新成功，请刷新后重试。`);
  };
  const bulkAction = visibleSelection.length > 0 && (
    <Button size="sm" variant="outline" disabled={bulkBusy} onClick={() => void bulkComplete()}>
      {bulkBusy ? '正在更新…' : `标记完成（${visibleSelection.length}）`}
    </Button>
  );
  const stageTitle = new Map(stages.map((stage) => [stage.stageId, stage.title]));
  const calendarEvent = new Map((calendar?.events ?? []).map((event) => [event.taskId, event]));
  const overdueCount = tasks.filter((task) => calendarEvent.get(task.taskId)?.isOverdue).length;
  const dueSoonCount = tasks.filter((task) => calendarEvent.get(task.taskId)?.isDueSoon).length;
  const blockedCount = tasks.filter((task) => task.status === 'BLOCKED').length;

  const renderTitle = (task: Task) => (
    <InlineTitleEditor
      title={task.title}
      onSave={async (title) => {
        const result = await updateTask(task.taskId, { title });
        if (result.ok) toast.success(result.message);
        else toast.error(result.message);
        return result;
      }}
    />
  );

  const columns: DataTableColumn<Task>[] = [
    {
      title: '阶段',
      dataIndex: 'stageId',
      // 默认收起：阶段名可从「显示列」打开；首屏先给任务、状态、期限、优先级、完成条件、操作。
      defaultHidden: true,
      width: 76,
      ellipsis: true,
      sortValue: (task) => stageTitle.get(task.stageId) ?? task.stageId,
      render: (stageId) => stageTitle.get(stageId as string) ?? (stageId as string),
    },
    {
      title: '任务',
      dataIndex: 'title',
      // 主列：任务名普遍在 12–16 字，按内容收紧到 172，余量留给完成条件；
      // 172 同时保证 1024 视口下（内容区 718px）七列不触发横向滚动。
      width: 172,
      ellipsis: true,
      sortValue: (task) => task.title,
      render: (_, task) => renderTitle(task),
    },
    {
      title: '状态',
      dataIndex: 'status',
      // 保底列：TaskStatusSelect 最小宽 72px + 左右各 12px 内边距。
      width: 96,
      render: (_, task) => renderStatus(task),
    },
    {
      title: '期限',
      dataIndex: 'dueDate',
      // 保底列：日期文本约 70px，再窄会从连字符处折成两行。
      width: 96,
      render: (_, task) => (
        <InlineDueDate
          task={task}
          onSave={async (taskId, dueDate) => {
            const result = await updateTask(taskId, { dueDate });
            if (result.ok) toast.success(result.message);
            else toast.error(result.message);
          }}
        />
      ),
    },
    {
      title: '优先级',
      dataIndex: 'priority',
      // 72 是「优先级」三字 + 排序箭头的单行下限（60 会折成「优先/级」）。
      width: 72,
      render: (value) => <PriorityTag priority={value as PriorityLabel} />,
    },
    {
      title: '预计时长',
      dataIndex: 'plannedMinutes',
      defaultHidden: true,
      width: 72,
      align: 'right',
      render: (value) => (
        <span className="whitespace-nowrap font-mono tabular-nums">
          {formatMinutes(value as number)}
        </span>
      ),
    },
    {
      title: '完成标准',
      dataIndex: 'completionCriteria',
      // 唯一自适应列：不写死宽，吃掉其余列的剩量；minWidth 是它自己的下限。
      // 硬下限：勾选 32 + 任务 172 + 状态 96 + 期限 96 + 优先级 72 + 操作 76 = 544。
      minWidth: 172,
      // 完成标准是补充信息：常规字重 + 次级色，一行里最重的永远是任务名。
      render: (_, task) => <CriteriaCell text={task.completionCriteria} />,
    },
    {
      title: '状态提示',
      key: 'reminder',
      // 默认收起：逾期/临期仍由表头上方的提醒条承担，低频查看走「显示列」。
      defaultHidden: true,
      width: 94,
      render: (_, task) => {
        const event = calendarEvent.get(task.taskId);
        // 逾期、临期、受阻可以同时成立：三个信号分别展示，不互相覆盖。
        if (event?.isOverdue || event?.isDueSoon || task.status === 'BLOCKED') {
          return (
            <div className="flex flex-wrap gap-1">
              {event?.isOverdue ? <StatusTag tone="overdue" /> : null}
              {event?.isDueSoon ? <StatusTag tone="due-soon" /> : null}
              {task.status === 'BLOCKED' ? <StatusTag tone="blocked" /> : null}
            </div>
          );
        }
        return <span className="text-muted-foreground">—</span>;
      },
    },
    {
      title: '操作',
      key: 'action',
      width: mode === 'api' ? 128 : 76,
      fixed: 'right',
      render: (_, task) => (
        <TooltipProvider delayDuration={200}>
          <div className="flex flex-nowrap items-center gap-2">
            {mode === 'api' && <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon-xs"
              className="gr-hit text-muted-foreground hover:text-foreground" aria-label={`与助手讨论${task.title}`}
              onClick={() => navigate(goalChatPath(task.goalId), { state: { handoffSource: 'task', handoffIntent: taskDiscussionIntent(task.title) } })}>
              <MessageSquare className="size-3.5" aria-hidden="true" /></Button></TooltipTrigger><TooltipContent side="top">和助手讨论</TooltipContent></Tooltip>}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="gr-hit text-muted-foreground hover:text-foreground"
                  aria-label={`编辑${task.title}`}
                  onClick={(event) => {
                    editTriggerRef.current = event.currentTarget;
                    openEdit(task);
                  }}
                >
                  <Pencil className="size-3.5" aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top">编辑任务</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="gr-hit text-muted-foreground hover:text-foreground"
                  aria-label={`为「${task.title}」记录进展`}
                  onClick={() => navigate(`/goals/${goal.goalId}/execution?taskId=${task.taskId}`)}
                >
                  <ClockPlus className="size-3.5" aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top">记录进展</TooltipContent>
            </Tooltip>
          </div>
        </TooltipProvider>
      ),
    },
  ];

  /** 桌面表格与移动卡片共用同一段空态，避免两处口径漂移。 */
  const emptyResult = (
    <EmptyState
      size="compact"
      bordered={false}
      title={filtered ? '没有符合条件的任务' : '还没有任务'}
      actions={
        filtered ? (
          <Button size="sm" variant="outline" onClick={clearFilters}>
            清除筛选
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            onClick={() => navigate(`/goals/${goal.goalId}/planning`)}
          >
            打开方案预览
          </Button>
        )
      }
    />
  );

  return (
    <div className="studio-exec studio-tasks">
      {tasks.length > 0 && (
        <header className="studio-head">
          <div>
            <h2>任务清单</h2>
            <p>{stages.length} 个阶段 · {tasks.length} 项任务</p>
          </div>
          <div className="studio-filter">
            <span>筛选状态</span>
            <Select
              ariaLabel="筛选状态"
              size="sm"
              className="min-w-[156px]"
              value={statusFilter}
              options={[
                { value: '', label: '全部状态' },
                ...STATUS_OPTIONS.map((value) => ({ value, label: TASK_STATUS_LABEL[value] })),
              ]}
              onChange={(value) => {
                setStatusFilter(value);
                setSelected([]);
              }}
            />
          </div>
        </header>
      )}
      {tasks.length > 0 && calendar && overdueCount + dueSoonCount + blockedCount > 0 ? (
        <div className="mb-4">
          <Alert
            tone="warning"
            title={[`${overdueCount} 项逾期`, dueSoonCount > 0 ? `${dueSoonCount} 项 3 天内到期` : null, blockedCount > 0 ? `${blockedCount} 项受阻` : null]
              .filter(Boolean)
              .join(' · ')}
            action={
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="text-muted-foreground"
                      aria-label="提醒口径说明"
                    >
                      <Info className="size-4" aria-hidden="true" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="left" className="max-w-[300px]">
                    只统计本目标已确认的任务与期限；同一任务逾期且受阻时分别计数。
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            }
          />
        </div>
      ) : null}
      {calendarError ? (
        <div className="mb-4">
          <Alert
            tone="warning"
            title="状态提示读取失败"
            action={
              <Button variant="outline" size="sm" onClick={() => setCalendarAttempt((attempt) => attempt + 1)}>
                重试
              </Button>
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
      ) : compact ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索标题或完成标准"
              aria-label="搜索任务"
              className="h-10 flex-1 text-xs"
            />
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
              {`${searchedTasks.length} 条`}
            </span>
            <Button variant="outline" disabled={bulkBusy} aria-pressed={selecting}
              onClick={() => { setSelecting(!selecting); setSelected([]); }}>
              {selecting ? '取消选择' : '选择'}
            </Button>
          </div>
          {selecting && bulkAction}
          {searchedTasks.length === 0 ? (
            emptyResult
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {searchedTasks.map((task) => {
                const event = calendarEvent.get(task.taskId);
                return (
                  <li key={task.taskId} className="studio-task-card" data-testid="task-card">
                    <div className="flex items-start justify-between gap-2">
                      {selecting && (
                        <div className="studio-pick-task">
                          <Checkbox
                            aria-label={`选择${task.title}`}
                            checked={selected.includes(task.taskId)}
                            disabled={bulkBusy}
                            onCheckedChange={(checked) =>
                              setSelected(
                                checked === true
                                  ? [...selected, task.taskId]
                                  : selected.filter((id) => id !== task.taskId),
                              )
                            }
                          />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">{renderTitle(task)}</div>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <TooltipProvider delayDuration={200}>
                          {mode === 'api' && <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon-sm"
                            className="gr-hit text-muted-foreground hover:text-foreground" aria-label={`与助手讨论${task.title}`}
                            onClick={() => navigate(goalChatPath(task.goalId), { state: { handoffSource: 'task', handoffIntent: taskDiscussionIntent(task.title) } })}>
                            <MessageSquare className="size-4" aria-hidden="true" /></Button></TooltipTrigger><TooltipContent side="top">和助手讨论</TooltipContent></Tooltip>}
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                className="gr-hit text-muted-foreground hover:text-foreground"
                                aria-label={`编辑${task.title}`}
                                onClick={(clickEvent) => {
                                  editTriggerRef.current = clickEvent.currentTarget;
                                  openEdit(task);
                                }}
                              >
                                <Pencil className="size-4" aria-hidden="true" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent side="top">编辑任务</TooltipContent>
                          </Tooltip>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                className="gr-hit text-muted-foreground hover:text-foreground"
                                aria-label={`为「${task.title}」记录进展`}
                                onClick={() =>
                                  navigate(`/goals/${goal.goalId}/execution?taskId=${task.taskId}`)
                                }
                              >
                                <ClockPlus className="size-4" aria-hidden="true" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent side="top">记录进展</TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {renderStatus(task)}
                      <span className="text-xs tabular-nums text-muted-foreground">
                        {task.dueDate ?? '无期限'}
                      </span>
                      <PriorityTag priority={task.priority} />
                      {event?.isOverdue ? <StatusTag tone="overdue" /> : null}
                      {event?.isDueSoon ? <StatusTag tone="due-soon" /> : null}
                    </div>
                    <p className="studio-task-criteria">{task.completionCriteria}</p>
                    <p className="m-0 mt-1 text-xs text-muted-foreground">
                      {`${stageTitle.get(task.stageId) ?? task.stageId} · 计划 ${formatMinutes(task.plannedMinutes)}`}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="m-0 text-xs text-[var(--gr-muted)] tabular-nums">
            {`${searchedTasks.length} 项 · 计划 ${formatMinutes(searchedTasks.reduce((sum, task) => sum + task.plannedMinutes, 0))}`}
          </p>
        </div>
      ) : (
        <DataTable<Task>
          rowKey="taskId"
          columns={columns}
          dataSource={searchedTasks}
          search={{ value: query, onChange: value => { setQuery(value); setSelected([]); }, placeholder: '搜索标题或完成标准' }}
          rowSelection={{ selectedRowKeys: visibleSelection, onChange: setSelected, rowLabel: (task) => task.title }}
          toolbar={bulkAction}
          tableLayout="fixed"
          pagination={false}
          footer={
            <p className="m-0 text-xs text-[var(--gr-muted)] tabular-nums">
              {`${searchedTasks.length} 项 · 计划 ${formatMinutes(searchedTasks.reduce((sum, task) => sum + task.plannedMinutes, 0))}`}
            </p>
          }
          locale={{
            emptyText: <div className="mx-auto max-w-[40em] text-left">{emptyResult}</div>,
          }}
        />
      )}

      <Dialog
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) closeEdit();
        }}
      >
        <DialogContent
          className="studio-exec-dialog max-w-[480px]"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            editTriggerRef.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>{editing ? `编辑任务：${editing.title}` : '编辑任务'}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="task-due">期限</Label>
              <Input
                id="task-due"
                type="date"
                aria-label="期限"
                value={editDueDate ?? ''}
                onChange={(event) => setEditDueDate(event.target.value || null)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="task-priority">优先级</Label>
              <Select
                value={editPriority}
                ariaLabel="优先级"
                options={PRIORITY_OPTIONS.map((item) => ({ value: item, label: item }))}
                onChange={(value) => setEditPriority(value as PriorityLabel)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="task-minutes">预计分钟</Label>
              <Input
                id="task-minutes"
                type="number"
                min={0}
                aria-label="预计分钟"
                value={editPlannedMinutes}
                onChange={(event) => setEditPlannedMinutes(Number(event.target.value) || 0)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="task-criteria">完成标准</Label>
              <Textarea
                id="task-criteria"
                aria-label="完成标准"
                rows={3}
                maxLength={2000}
                value={editCompletionCriteria}
                aria-invalid={editError ? true : undefined}
                aria-describedby={editError ? 'task-criteria-error' : undefined}
                onChange={(event) => {
                  setEditCompletionCriteria(event.target.value);
                  if (editError) setEditError(null);
                }}
              />
              {editError ? (
                <p id="task-criteria-error" className="text-sm text-destructive" role="alert">
                  {editError}
                </p>
              ) : null}
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={closeEdit} disabled={saving}>
              取消
            </Button>
            <Button onClick={() => void saveEdit()} disabled={saving}>
              {saving ? '保存中…' : '保存'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
