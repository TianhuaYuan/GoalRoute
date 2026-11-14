import { Info, Pencil, PenLine } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import { InlineTitleEditor } from '../components/InlineTitleEditor';
import { Alert } from '../components/ui/alert';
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
import { Label } from '../components/ui/label';
import { Select } from '../components/ui/select';
import { Textarea } from '../components/ui/textarea';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../components/ui/tooltip';
import { DelayedSkeleton } from '../components/DelayedSkeleton';
import { EmptyState } from '../components/EmptyState';
import { PageContainer } from '../components/PageContainer';
import { PriorityTag, StatusTag, TaskStatusSelect, TaskStatusTag } from '../components/StatusTag';
import { TaskViewSwitch, useRestoreTaskViewScroll } from '../components/TaskViewSwitch';
import { TASK_STATUS_LABEL } from '../labels';
import { stagesForGoal, tasksForGoal } from '../mock/engine';
import { useMediaQuery } from '../lib/useMediaQuery';
import { useDemoStore } from '../store';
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
        onClick={() => {
          setValue(task.dueDate ?? '');
          setEditing(true);
        }}
      >
        <span className="sr-only">{`修改${task.title}的期限：`}</span>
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
    <span className="line-clamp-2 [overflow-wrap:anywhere]" title={text}>
      {text}
    </span>
  );
}

export function TasksPage() {
  const { goalId = '' } = useParams();
  const navigate = useNavigate();
  const { state, setTaskStatus, updateTask, mode, loading, getCalendar } = useDemoStore();
  const real = mode === 'api';
  const goal = state.goals.find((item) => item.goalId === goalId);
  const [calendar, setCalendar] = useState<GoalCalendar | null>(null);
  const [calendarError, setCalendarError] = useState<string | null>(null);
  const [calendarAttempt, setCalendarAttempt] = useState(0);
  const [editing, setEditing] = useState<Task | null>(null);
  const [editDueDate, setEditDueDate] = useState<string | null>(null);
  const [editPriority, setEditPriority] = useState<PriorityLabel>('中');
  const [editPlannedMinutes, setEditPlannedMinutes] = useState(0);
  const [editCompletionCriteria, setEditCompletionCriteria] = useState('');
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState('');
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
  };

  const closeEdit = () => {
    if (saving) return;
    setEditing(null);
  };

  const saveEdit = async () => {
    if (!editing) return;
    const criteria = editCompletionCriteria.trim();
    if (criteria === '') {
      toast.error('完成条件不能为空。');
      return;
    }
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
      <PageContainer title="正在读取任务" breadcrumb={[{ title: '目标列表' }]}>
        <DelayedSkeleton active label="正在读取任务" rows={6} variant="table" />
      </PageContainer>
    );
  }

  if (!goal) {
    return (
      <PageContainer title="没有这个目标" breadcrumb={[{ title: <Link to="/goals">目标列表</Link> }]}>
        <EmptyState
          title="当前账号下没有这个目标。"
          description="返回目标列表，改选一个仍在的目标。"
          result="打开之后，这张表只列出该目标已确认的阶段和任务。"
          actions={<Button onClick={() => navigate('/goals')}>返回目标列表</Button>}
        />
      </PageContainer>
    );
  }

  const stages = stagesForGoal(state.stages, goal.goalId);
  const tasks = tasksForGoal(state.tasks, state.stages, goal.goalId);
  const keyword = query.trim().toLowerCase();
  const searchedTasks = keyword
    ? tasks.filter(
        (task) =>
          task.title.toLowerCase().includes(keyword) ||
          task.completionCriteria.toLowerCase().includes(keyword),
      )
    : tasks;
  /** 批量把选中任务标记为已完成；逐条走同一 PATCH，失败条目回滚由 store 负责。 */
  const bulkComplete = async () => {
    setBulkBusy(true);
    const results = await Promise.all(selected.map((taskId) => setTaskStatus(taskId, 'COMPLETED')));
    const failed = results.filter((result) => !result.ok).length;
    setBulkBusy(false);
    setSelected([]);
    if (failed === 0) toast.success(`已把 ${results.length} 个任务标记为已完成。`);
    else toast.error(`${failed} 个任务未更新成功，请刷新后重试。`);
  };
  const stageTitle = new Map(stages.map((stage) => [stage.stageId, stage.title]));
  const calendarEvent = new Map((calendar?.events ?? []).map((event) => [event.taskId, event]));
  const overdueCount = tasks.filter((task) => calendarEvent.get(task.taskId)?.isOverdue).length;
  const dueSoonCount = tasks.filter((task) => calendarEvent.get(task.taskId)?.isDueSoon).length;
  const blockedCount = tasks.filter((task) => task.status === 'BLOCKED').length;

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
      // 主列：任务名普遍在 12–16 字，按内容收紧到 180，余量留给完成条件。
      width: 180,
      ellipsis: true,
      sortValue: (task) => task.title,
      render: (_, task) => (
        <InlineTitleEditor
          title={task.title}
          onSave={async (title) => {
            const result = await updateTask(task.taskId, { title });
            if (result.ok) toast.success(result.message);
            else toast.error(result.message);
            return result;
          }}
        />
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      // 保底列：TaskStatusSelect 最小宽 72px + 左右各 12px 内边距。
      width: 96,
      render: (status, task) => (
        <TaskStatusSelect
          status={status as TaskStatus}
          ariaLabel={`${task.title}的状态`}
          options={STATUS_OPTIONS.map((item) => ({ value: item, label: TASK_STATUS_LABEL[item] }))}
          onChange={(next) => {
            void setTaskStatus(task.taskId, next).then((result) => {
              if (result.ok) toast.success(result.message);
              else toast.error(result.message);
            });
          }}
        />
      ),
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
      width: 60,
      render: (value) => <PriorityTag priority={value as PriorityLabel} />,
    },
    {
      title: '预计分钟',
      dataIndex: 'plannedMinutes',
      defaultHidden: true,
      width: 72,
      align: 'right',
      render: (value) => (
        <span className="font-mono tabular-nums">{value as number}</span>
      ),
    },
    {
      title: '完成条件',
      dataIndex: 'completionCriteria',
      // 唯一自适应列：不写死宽，吃掉其余列的剩量；minWidth 是它自己的下限。
      // 硬下限：勾选 32 + 任务 180 + 状态 96 + 期限 96 + 优先级 60 + 操作 76 = 540。
      minWidth: 172,
      render: (_, task) => <CriteriaCell text={task.completionCriteria} />,
    },
    {
      title: '提醒',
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
      // 图标常显：不再用 opacity-0 预留整列空气；76px 刚好放下两个 24px 图标。
      width: 76,
      fixed: 'right',
      render: (_, task) => (
        <div className="flex flex-nowrap items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon-xs"
            className="gr-hit text-muted-foreground hover:text-foreground"
            aria-label={`编辑${task.title}`}
            title="编辑"
            onClick={(event) => {
              editTriggerRef.current = event.currentTarget;
              openEdit(task);
            }}
          >
            <Pencil className="size-3.5" aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            className="gr-hit text-muted-foreground hover:text-foreground"
            aria-label={`给${task.title}记一笔`}
            title="记一笔"
            onClick={() => navigate(`/goals/${goal.goalId}/execution?taskId=${task.taskId}`)}
          >
            <PenLine className="size-3.5" aria-hidden="true" />
          </Button>
        </div>
      ),
    },
  ];

  /** 桌面表格与移动卡片共用同一段空态文案，避免两处口径漂移。 */
  const emptyResult = (
    <div data-narrative="three-beat" role="status" className="mx-auto max-w-[40em] text-left">
      <p data-beat="situation" className="m-0 text-sm font-medium text-foreground">
        {keyword ? '没有匹配的任务' : '还没有可列出的任务'}
      </p>
      <p data-beat="action" className="m-0 mt-1 text-sm leading-[1.6] text-muted-foreground">
        {keyword ? '点「清空搜索」，或换一个标题、完成条件里的词。' : '回到方案预览确认初始计划。'}
      </p>
      <p data-beat="result" className="m-0 mt-1 text-sm leading-[1.6] text-muted-foreground">
        {keyword ? '清空后，这张表会重新列出全部已确认任务。' : '确认后，已确认任务会回到这张表。'}
      </p>
      {keyword ? (
        <Button className="mt-3" size="sm" variant="outline" onClick={() => setQuery('')}>
          清空搜索
        </Button>
      ) : null}
    </div>
  );

  return (
    <PageContainer
      title="阶段任务"
      breadcrumb={[
        { title: <Link to="/goals">目标列表</Link> },
        { title: <Link to={`/goals/${goal.goalId}`}>{goal.title}</Link> },
        { title: '阶段任务' },
      ]}
      extra={
        <div className="flex items-center gap-3">
          <TaskViewSwitch goalId={goal.goalId} current="list" />
          <Button
            onClick={() => navigate(`/goals/${goal.goalId}/execution`)}
            disabled={tasks.length === 0}
          >
            记录执行
          </Button>
        </div>
      }
    >
      {tasks.length > 0 && calendar && overdueCount + dueSoonCount + blockedCount > 0 ? (
        <div className="mb-4">
          <Alert
            tone="warning"
            title={`提醒：${overdueCount} 项已逾期，${dueSoonCount} 项即将到期（阈值 ${calendar.dueSoonDays} 天），${blockedCount} 项受阻。`}
            description="先处理已逾期，再检查即将到期与受阻。"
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
                    提醒只来自本目标的已确认任务与期限，不做后台主动推送；同一任务同时逾期和受阻时会在两处分别计入。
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
            title={`提醒读取失败：${calendarError}`}
            description="点「重试」再读日历投影。"
            result="读成功后，逾期、临期和受阻会重新标出；在此之前任务表仍按已确认任务显示，不补造提醒标记。"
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
          title="还没有已确认的任务"
          description={
            real
              ? '若方案预览中有待审建议，先确认应用。'
              : '若方案预览中有待审建议，先做原型模拟确认。'
          }
          result="确认之后，已确认任务会出现在这张表里；待审方案里的任务在确认前不会出现。"
          actions={
            <Button onClick={() => navigate(`/goals/${goal.goalId}/planning`)}>
              去方案预览
            </Button>
          }
        />
      ) : compact ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索标题或完成条件"
              aria-label="搜索任务"
              className="h-10 flex-1 text-xs"
            />
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
              {`${searchedTasks.length} 条`}
            </span>
          </div>
          {searchedTasks.length === 0 ? (
            emptyResult
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {searchedTasks.map((task) => {
                const event = calendarEvent.get(task.taskId);
                return (
                  <li key={task.taskId} className="gr-card p-3" data-testid="task-card">
                    <div className="flex items-start justify-between gap-2">
                      <p className="m-0 min-w-0 text-sm leading-[1.45] font-medium text-foreground">
                        {task.title}
                      </p>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="gr-hit text-muted-foreground hover:text-foreground"
                          aria-label={`编辑${task.title}`}
                          title="编辑"
                          onClick={(clickEvent) => {
                            editTriggerRef.current = clickEvent.currentTarget;
                            openEdit(task);
                          }}
                        >
                          <Pencil className="size-4" aria-hidden="true" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="gr-hit text-muted-foreground hover:text-foreground"
                          aria-label={`给${task.title}记一笔`}
                          title="记一笔"
                          onClick={() =>
                            navigate(`/goals/${goal.goalId}/execution?taskId=${task.taskId}`)
                          }
                        >
                          <PenLine className="size-4" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <TaskStatusTag status={task.status} />
                      <span className="text-xs tabular-nums text-muted-foreground">
                        {task.dueDate ?? '无期限'}
                      </span>
                      <PriorityTag priority={task.priority} />
                      {event?.isOverdue ? <StatusTag tone="overdue" /> : null}
                      {event?.isDueSoon ? <StatusTag tone="due-soon" /> : null}
                      {task.status === 'BLOCKED' ? <StatusTag tone="blocked" /> : null}
                    </div>
                    <p className="m-0 mt-1 text-xs text-muted-foreground">
                      {`${stageTitle.get(task.stageId) ?? task.stageId} · 计划 ${task.plannedMinutes} 分钟`}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="m-0 text-xs text-[var(--gr-muted)] tabular-nums">
            {`共 ${searchedTasks.length} 条 · 计划 ${searchedTasks.reduce((sum, task) => sum + task.plannedMinutes, 0)} 分钟`}
          </p>
        </div>
      ) : (
        <DataTable<Task>
          rowKey="taskId"
          columns={columns}
          dataSource={searchedTasks}
          search={{ value: query, onChange: setQuery, placeholder: '搜索标题或完成条件' }}
          rowSelection={{ selectedRowKeys: selected, onChange: setSelected, rowLabel: (task) => task.title }}
          toolbar={
            selected.length > 0 ? (
              <Button size="sm" variant="outline" disabled={bulkBusy} onClick={() => void bulkComplete()}>
                {bulkBusy ? '正在更新…' : `标记完成（${selected.length}）`}
              </Button>
            ) : null
          }
          tableLayout="fixed"
          pagination={false}
          footer={
            <p className="m-0 text-xs text-[var(--gr-muted)] tabular-nums">
              {`共 ${searchedTasks.length} 条 · 计划 ${searchedTasks.reduce((sum, task) => sum + task.plannedMinutes, 0)} 分钟`}
            </p>
          }
          locale={{
            emptyText: emptyResult,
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
          className="max-w-[480px]"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            editTriggerRef.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>{editing ? `编辑任务：${editing.title}` : '编辑任务'}</DialogTitle>
            <DialogDescription>
              保存时会按目标来源版本校验；只提交发生变化的字段，变更会写入审计。
            </DialogDescription>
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
              <Label htmlFor="task-criteria">完成条件</Label>
              <Textarea
                id="task-criteria"
                aria-label="完成条件"
                rows={3}
                maxLength={2000}
                value={editCompletionCriteria}
                onChange={(event) => setEditCompletionCriteria(event.target.value)}
              />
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
    </PageContainer>
  );
}
