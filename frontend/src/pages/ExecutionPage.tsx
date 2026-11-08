import { useState } from 'react';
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
import { ExecutionLogForm } from '../components/ExecutionLogForm';
import { PageContainer } from '../components/PageContainer';
import { createId, tasksForGoal } from '../mock/engine';
import { useDemoStore } from '../store';
import type { ExecutionLog } from '../types';

export function ExecutionPage() {
  const { goalId = '' } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { state, addLog, correctLog, mode, loading, error, refresh } = useDemoStore();
  const [editing, setEditing] = useState<ExecutionLog | null>(null);
  const [editMinutes, setEditMinutes] = useState<number>(0);
  const [editNote, setEditNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const real = mode === 'api';
  const goal = state.goals.find((item) => item.goalId === goalId);
  const taskId = searchParams.get('taskId') ?? undefined;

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
          description={error}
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
      <PageContainer title="没有这个目标" breadcrumb={[{ title: '目标列表' }]}>
        <p className="text-sm text-muted-foreground">当前演示用户下没有这个目标。</p>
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
    { key: 'outcome', title: '记下的是', dataIndex: 'outcome', width: 120 },
    { key: 'note', title: '内容', dataIndex: 'note' },
    { key: 'minutes', title: '实际分钟', dataIndex: 'actualMinutes', width: 110 },
    {
      key: 'recordedAt',
      title: '记录时间',
      dataIndex: 'recordedAt',
      width: 180,
      render: (value) =>
        typeof value === 'string' && value ? value.replace('T', ' ').slice(0, 16) : '—',
    },
    {
      key: 'actions',
      title: '操作',
      width: 100,
      render: (_, log) => (
        <Button
          size="xs"
          variant="outline"
          disabled={!canCorrect(log)}
          title={canCorrect(log) ? undefined : '超过 24 小时，不能再更正'}
          onClick={() => openCorrection(log)}
        >
          更正
        </Button>
      ),
    },
  ];

  return (
    <PageContainer
      title="执行记录"
      summary="这页只完成一件事：给一个已确认任务记下这次投入的时间与产出；其余入口收在「更多」里。"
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
              回到阶段任务
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => navigate(`/goals/${goal.goalId}/calendar`)}>
              看日历联动
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      }
    >
      <details className="mb-4">
        <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 text-xs text-[var(--gr-muted)] transition-colors hover:text-[var(--gr-ink)] [&::-webkit-details-marker]:hidden">
          记录规则与接口约定
        </summary>
        <div className="mt-2 max-w-[40em] rounded-md border border-[var(--gr-hairline)] bg-[var(--gr-muted)]/40 px-3 py-2 text-xs leading-[1.6] text-[var(--gr-slate)]">
          <p className="m-0 font-medium text-[var(--gr-ink)]">
            {real
              ? '执行记录写入本地开发后端；记录时间以服务端为准。'
              : '记录时间以你填写的为准。系统不验证现实中的学习成果。'}
          </p>
          <p className="m-0 mt-1">
            {real
              ? '实际分钟与内容会写入执行记录，并在同一事务推进目标来源版本。记录只新增；创建后 24 小时内仅本人可更正实际分钟数与备注，且写入审计（U-10）；填写的记录时间只作参考，服务端时间才进正式事实。'
              : '创建后 24 小时内仅本人可更正实际分钟数与备注，更正会写入审计。'}
          </p>
        </div>
      </details>
      {!knownTask ? (
        <div className="mb-4">
          <Alert tone="warning" title="地址里的 taskId 不是本目标的已确认任务。" />
        </div>
      ) : null}
      {tasks.length === 0 ? (
        <p className="detail-inline-note">还没有已确认的任务，暂时不能追加执行记录。</p>
      ) : (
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
      )}
      {result ? (
        <p className="execution-result" role="status">
          {result}
        </p>
      ) : null}
      <section className="execution-recent" aria-label="最近一次记录">
        <p className="execution-recent__label">最近一次记录</p>
        {latestLog ? (
          <p className="execution-recent__body">
            {taskTitle.get(latestLog.taskId) ?? latestLog.taskId} · {latestLog.outcome} ·{' '}
            {latestLog.actualMinutes} 分钟
            {latestLog.recordedAt ? (
              <span className="execution-recent__meta">
                {' '}
                · {latestLog.recordedAt.replace('T', ' ').slice(5, 16)}
              </span>
            ) : null}
          </p>
        ) : (
          <p className="execution-recent__body">还没有执行投入记录。</p>
        )}
      </section>
      <section className="execution-result-table" aria-label="本目标的执行记录">
        <h2 className="execution-section__title">本目标的执行记录</h2>
        <DataTable<ExecutionLog>
          rowKey="logId"
          columns={columns}
          dataSource={logs}
          scroll={{ x: 860 }}
          pagination={false}
          locale={{ emptyText: '还没有执行记录' }}
        />
      </section>

      <Dialog
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>更正执行记录</DialogTitle>
            <DialogDescription>
              只能改实际分钟数与备注；越界会被服务端拒绝（24 小时窗口 / 422），每次成功更正写入审计。
            </DialogDescription>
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
              {saving ? '保存中…' : '保存更正'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </PageContainer>
  );
}
