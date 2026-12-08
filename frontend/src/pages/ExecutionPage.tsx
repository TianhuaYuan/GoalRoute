import '../studio-execution.css';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { Alert } from '../components/ui/alert';
import { Button } from '../components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Textarea } from '../components/ui/textarea';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import { DelayedSkeleton } from '../components/DelayedSkeleton';
import { EmptyState } from '../components/EmptyState';
import { ExecutionLogForm } from '../components/ExecutionLogForm';
import { useMediaQuery } from '../lib/useMediaQuery';
import { createId, tasksForGoal } from '../mock/engine';
import { useDemoStore } from '../store';
import { formatMinutes, formatMonthDayTime, formatTimestamp } from '../utils/format';
import type { ExecutionLog } from '../types';
import { goalChatPath } from '../goal-chat-location';

export function ExecutionPage() {
  const { goalId = '' } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { state, addLog, correctLog, loading, error, refresh, mode } = useDemoStore();
  const correctionTrigger = useRef<HTMLButtonElement | null>(null);
  const [editing, setEditing] = useState<ExecutionLog | null>(null);
  const [editMinutes, setEditMinutes] = useState<number>(0);
  const [editNote, setEditNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const goal = state.goals.find((item) => item.goalId === goalId);
  const taskId = searchParams.get('taskId') ?? undefined;
  const narrow = useMediaQuery('(max-width: 767px)');

  // 从任务入口进入后，可直接用键盘填写表单。
  useEffect(() => {
    if (!taskId || loading) return;
    document.getElementById('execution-form')?.scrollIntoView?.({ block: 'start' });
    document.getElementById('execution-task')?.focus({ preventScroll: true });
  }, [taskId, loading]);

  if (loading) {
    return (
      <div className="w-full">
        <DelayedSkeleton active label="正在读取目标" rows={5} variant="table" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="w-full">
        <Alert
          tone="error"
          title="读取失败"
          action={
            <Button size="sm" variant="outline" onClick={() => void refresh()}>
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
          actions={
            <Button asChild>
              <Link to="/goals">返回目标列表</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const tasks = tasksForGoal(state.tasks, state.stages, goal.goalId);
  const knownTask = taskId ? tasks.some((task) => task.taskId === taskId) : true;
  const logs = state.logs.filter(log => log.goalId === goal.goalId)
    .sort((a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt));
  const latestLog = logs[0];
  const totalMinutes = logs.reduce((sum, log) => sum + log.actualMinutes, 0);
  const taskTitle = new Map(tasks.map((task) => [task.taskId, task.title]));
  const canCorrect = (log: ExecutionLog): boolean => {
    const created = Date.parse(log.recordedAt);
    // 记录时间为空时无法判断，交给服务端 24 小时窗口裁决。
    return Number.isNaN(created) || Date.now() - created <= 24 * 60 * 60 * 1000;
  };

  const openCorrection = (log: ExecutionLog, trigger: HTMLButtonElement) => {
    correctionTrigger.current = trigger;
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
    { key: 'outcome', title: '类型', dataIndex: 'outcome', width: 88 },
    { key: 'note', title: '内容', dataIndex: 'note' },
    {
      key: 'minutes',
      title: '用时',
      dataIndex: 'actualMinutes',
      width: 100,
      align: 'right',
      render: (value) => (
        <span className="whitespace-nowrap font-mono tabular-nums">{formatMinutes(Number(value))}</span>
      ),
    },
    {
      key: 'recordedAt',
      title: '时间',
      dataIndex: 'recordedAt',
      width: 160,
      render: (value) =>
        typeof value === 'string' && value ? (
          <span className="whitespace-nowrap tabular-nums">{formatTimestamp(value)}</span>
        ) : (
          '—'
        ),
    },
    {
      key: 'actions',
      title: '',
      width: 76,
      render: (_, log) => (
        <Button
          size="xs"
          variant="outline"
          // 禁用态沿用「显示列」那套描边按钮：30% 输入底 + 常规描边，只把文字降一档；
          // 默认的 disabled:bg-disabled 在深色下是一块浅灰实心，和同页按钮不是一套。
          className="disabled:border-border disabled:bg-input/30"
          disabled={!canCorrect(log)}
          title={canCorrect(log) ? undefined : '超过 24 小时，不能再编辑'}
          onClick={event => openCorrection(log, event.currentTarget)}
        >
          编辑
        </Button>
      ),
    },
  ];

  return (
    <div className="studio-exec studio-journal">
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
      <div className="studio-entry-layout">
        {tasks.length === 0 ? (
          <EmptyState
            title="还没有任务"
            actions={
              <Button onClick={() => navigate(`/goals/${goal.goalId}/planning`)}>打开方案预览</Button>
            }
          />
        ) : (
          <section id="execution-form" className="studio-entry studio-panel" aria-label="记录进展">
            <h2 className="studio-section-title">记录进展</h2>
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
        )}
        <aside className="studio-ledger studio-panel" aria-label="记录摘要">
          <h2 className="studio-section-title">累计投入</h2>
          <p className="studio-total">{formatMinutes(totalMinutes)}</p>
          <p className="studio-caption">已记录 {logs.length} 次</p>
          <section className="execution-recent" aria-label="最近一次记录">
            <span className="execution-recent__label">最近一次记录</span>
            {latestLog ? (
              <span className="execution-recent__body">
                {taskTitle.get(latestLog.taskId) ?? latestLog.taskId} · {latestLog.outcome} ·{' '}
                {formatMinutes(latestLog.actualMinutes)}
                {latestLog.recordedAt ? (
                  <span className="execution-recent__meta">
                    {' '}
                    · {formatMonthDayTime(latestLog.recordedAt)}
                  </span>
                ) : null}
              </span>
            ) : (
              <span className="execution-recent__meta">还没有执行记录</span>
            )}
          </section>
          {logs.length > 0 && <div className="mt-3 flex flex-wrap items-center gap-3">
            <a className="studio-history-link" href="#execution-history">查看全部记录 ↓</a>
            {mode === 'api' && <Button variant="outline" size="sm" asChild>
              <Link to={goalChatPath(goal.goalId)} state={{ handoffSource: 'execution', handoffIntent: '请先查看这个目标近期的执行记录，帮我复盘进展和困难，并建议下一步。' }}>和助手复盘</Link>
            </Button>}
          </div>}
        </aside>
      </div>
      <section id="execution-history" tabIndex={-1} className="studio-history" aria-label="全部记录">
        <h2 className="studio-section-title">全部记录</h2>
        {narrow ? (
          logs.length === 0 ? (
            <EmptyState size="compact" bordered={false} title="还没有执行记录" />
          ) : (
            <ul className="m-0 mt-3 list-none border-t border-[var(--gr-hairline)] p-0">
              {logs.map((log) => (
                <li key={log.logId} className="border-b border-[var(--gr-hairline)] py-3">
                  <div className="flex items-start justify-between gap-3">
                    <p className="m-0 min-w-0 text-sm leading-5 font-medium text-foreground">
                      {taskTitle.get(log.taskId) ?? log.taskId}
                    </p>
                    <Button
                      size="xs"
                      variant="outline"
                      className="shrink-0 disabled:border-border disabled:bg-input/30"
                      disabled={!canCorrect(log)}
                      title={canCorrect(log) ? undefined : '超过 24 小时，不能再编辑'}
                      onClick={event => openCorrection(log, event.currentTarget)}
                    >
                      编辑
                    </Button>
                  </div>
                  <p className="m-0 mt-1 text-sm leading-5 text-foreground">{log.note}</p>
                  <p className="m-0 mt-1 text-xs leading-5 text-muted-foreground">
                    {`${log.outcome} · ${formatMinutes(log.actualMinutes)} · ${log.recordedAt ? formatTimestamp(log.recordedAt) : '—'}`}
                  </p>
                </li>
              ))}
            </ul>
          )
        ) : (
          <DataTable<ExecutionLog>
            rowKey="logId"
            columns={columns}
            dataSource={logs}
            pagination={false}
            locale={{
              emptyText: (
                <div className="mx-auto max-w-[40em] text-left">
                  <EmptyState size="compact" bordered={false} title="还没有执行记录" />
                </div>
              ),
            }}
          />
        )}
      </section>

      <Dialog
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
      >
        <DialogContent className="studio-exec-dialog" onCloseAutoFocus={event => {
          event.preventDefault();
          correctionTrigger.current?.focus();
        }}>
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
    </div>
  );
}
