import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { Alert } from '../components/ui/alert';
import { Button } from '../components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Textarea } from '../components/ui/textarea';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import { DelayedSkeleton } from '../components/DelayedSkeleton';
import { EmptyState } from '../components/EmptyState';
import { ExecutionLogForm } from '../components/ExecutionLogForm';
import { PageContainer } from '../components/PageContainer';
import { createId, tasksForGoal } from '../mock/engine';
import { useDemoStore } from '../store';
import { formatMinutes, formatMonthDayTime } from '../utils/format';
import type { ExecutionLog } from '../types';

export function ExecutionPage() {
  const { goalId = '' } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { state, addLog, correctLog, loading, error, refresh } = useDemoStore();
  const [editing, setEditing] = useState<ExecutionLog | null>(null);
  const [editMinutes, setEditMinutes] = useState<number>(0);
  const [editNote, setEditNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const goal = state.goals.find((item) => item.goalId === goalId);
  const taskId = searchParams.get('taskId') ?? undefined;

  // 记录表移到首屏后，从任务表「记一笔」带 taskId 进来时把表单滚回视野。
  useEffect(() => {
    if (!taskId || loading) return;
    document.getElementById('execution-form')?.scrollIntoView?.({ block: 'start' });
  }, [taskId, loading]);

  if (loading) {
    return (
      <PageContainer title="正在读取目标" breadcrumb={[{ title: '目标列表' }]}>
        <DelayedSkeleton active label="正在读取目标" rows={5} variant="table" />
      </PageContainer>
    );
  }

  if (error) {
    return (
      <PageContainer title="读取失败" breadcrumb={[{ title: '目标列表' }]}>
        <Alert
          tone="error"
          title="读取失败"
          action={
            <Button size="sm" variant="outline" onClick={() => void refresh()}>
              重试
            </Button>
          }
        />
      </PageContainer>
    );
  }

  if (!goal) {
    return (
      <PageContainer title="找不到这个目标" breadcrumb={[{ title: <Link to="/goals">目标列表</Link> }]}>
        <EmptyState
          title="找不到这个目标"
          actions={
            <Button asChild>
              <Link to="/goals">返回目标列表</Link>
            </Button>
          }
        />
      </PageContainer>
    );
  }

  const tasks = tasksForGoal(state.tasks, state.stages, goal.goalId);
  const knownTask = taskId ? tasks.some((task) => task.taskId === taskId) : true;
  const logs = state.logs.filter((log) => log.goalId === goal.goalId);
  const latestLog = [...logs].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))[0];
  const taskTitle = new Map(tasks.map((task) => [task.taskId, task.title]));
  const canCorrect = (log: ExecutionLog): boolean => {
    const created = Date.parse(log.recordedAt);
    // 记录时间为空时无法判断，交给服务端 24 小时窗口裁决。
    return Number.isNaN(created) || Date.now() - created <= 24 * 60 * 60 * 1000;
  };

  const openCorrection = (log: ExecutionLog) => {
    setEditing(log);
    setEditMinutes(log.actualMinutes);
    setEditNote(log.note);
  };

  const submitCorrection = () => {
    if (!editing) return;
    setSaving(true);
    void correctLog(editing.taskId, editing.logId, {
      actualMinutes: editMinutes,
      content: editNote,
    }).then((outcome) => {
      setSaving(false);
      if (outcome.ok) {
        toast.success(outcome.message);
        setResult(outcome.message);
        setEditing(null);
      } else {
        toast.error(outcome.message);
      }
    });
  };

  const columns: DataTableColumn<ExecutionLog>[] = [
    {
      key: 'task',
      title: '任务',
      dataIndex: 'taskId',
      render: (id) => taskTitle.get(String(id)) ?? String(id),
    },
    { key: 'outcome', title: '类型', dataIndex: 'outcome', width: 120 },
    { key: 'note', title: '内容', dataIndex: 'note' },
    {
      key: 'minutes',
      title: '用时',
      dataIndex: 'actualMinutes',
      width: 110,
      align: 'right',
      render: (value) => (
        <span className="whitespace-nowrap font-mono tabular-nums">{formatMinutes(Number(value))}</span>
      ),
    },
    {
      key: 'recordedAt',
      title: '时间',
      dataIndex: 'recordedAt',
      width: 180,
      render: (value) => (typeof value === 'string' && value ? formatMonthDayTime(value) : '—'),
    },
    {
      key: 'actions',
      title: '',
      width: 100,
      render: (_, log) => (
        <Button
          size="xs"
          variant="outline"
          disabled={!canCorrect(log)}
          title={canCorrect(log) ? undefined : '超过 24 小时，不能再编辑'}
          onClick={() => openCorrection(log)}
        >
          编辑
        </Button>
      ),
    },
  ];

  return (
    <PageContainer
      title="执行记录"
      breadcrumb={[
        { title: <Link to="/goals">目标列表</Link> },
        { title: <Link to={`/goals/${goal.goalId}`}>{goal.title}</Link> },
        { title: '执行记录' },
      ]}
      extra={
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm">
              更多
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-36">
            <DropdownMenuItem onSelect={() => navigate(`/goals/${goal.goalId}/tasks`)}>
              回到任务
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => navigate(`/goals/${goal.goalId}/calendar`)}>
              看日历
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      }
    >
      {!knownTask ? (
        <div className="mb-4">
          <Alert
            tone="warning"
            title="链接里的任务不存在"
            action={
              <Button asChild size="sm" variant="outline">
                <Link to={`/goals/${goal.goalId}/tasks`}>去任务</Link>
              </Button>
            }
          />
        </div>
      ) : null}
      {tasks.length === 0 ? (
        <EmptyState
          title="还没有任务"
          actions={
            <Button onClick={() => navigate(`/goals/${goal.goalId}/planning`)}>打开方案预览</Button>
          }
        />
      ) : null}
      <section className="execution-result-table" aria-label="全部记录">
        <h2 className="execution-section__title">全部记录</h2>
        <section className="execution-recent" aria-label="最近一次记录">
          <p className="execution-recent__label">最近一次记录</p>
          {latestLog ? (
            <p className="execution-recent__body">
              {taskTitle.get(latestLog.taskId) ?? latestLog.taskId} · {latestLog.outcome} ·{' '}
              {formatMinutes(latestLog.actualMinutes)}
              {latestLog.recordedAt ? (
                <span className="execution-recent__meta">
                  {' '}
                  · {formatMonthDayTime(latestLog.recordedAt)}
                </span>
              ) : null}
            </p>
          ) : (
            <div role="status">
              <p className="execution-recent__body">还没有执行记录</p>
            </div>
          )}
        </section>
        <DataTable<ExecutionLog>
          rowKey="logId"
          columns={columns}
          dataSource={logs}
          scroll={{ x: 860 }}
          pagination={false}
          locale={{
            emptyText: (
              <div role="status" className="mx-auto max-w-[40em] text-left">
                <p className="m-0">还没有执行记录</p>
              </div>
            ),
          }}
        />
      </section>
      {tasks.length > 0 ? (
        <section id="execution-form" className="gr-card mt-6 p-5" aria-label="记录一次">
          <h2 className="execution-section__title">记录一次</h2>
          <div className="execution-form">
            <ExecutionLogForm
              tasks={tasks}
              initialTaskId={knownTask ? taskId : undefined}
              onSubmit={(values) => {
                void addLog({
                  logId: createId('log'),
                  goalId: goal.goalId,
                  taskId: values.taskId,
                  actualMinutes: values.actualMinutes,
                  outcome: values.outcome,
                  note: values.note,
                  recordedAt: values.recordedAt,
                }).then((outcome) => {
                  if (outcome.ok) {
                    toast.success(outcome.message);
                    setResult(outcome.message);
                  } else {
                    toast.error(outcome.message);
                  }
                });
              }}
            />
          </div>
          {result ? (
            <p className="execution-result" role="status">
              {result}
            </p>
          ) : null}
        </section>
      ) : null}

      <Dialog
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>编辑执行记录</DialogTitle>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="correct-minutes">实际分钟数</Label>
            <Input
              id="correct-minutes"
              type="number"
              min={0}
              value={editMinutes}
              aria-label="实际分钟数"
              onChange={(event) => setEditMinutes(Number(event.target.value || 0))}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="correct-note">备注</Label>
            <Textarea
              id="correct-note"
              rows={3}
              value={editNote}
              aria-label="备注"
              onChange={(event) => setEditNote(event.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>
              取消
            </Button>
            <Button disabled={saving} onClick={submitCorrection}>
              {saving ? '保存中…' : '保存'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </PageContainer>
  );
}
