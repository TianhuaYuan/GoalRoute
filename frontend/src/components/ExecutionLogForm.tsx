import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Select } from './ui/select';
import { Textarea } from './ui/textarea';
import { TASK_STATUS_LABEL } from '../labels';
import type { LogOutcome, Task } from '../types';

export interface ExecutionLogValues {
  taskId: string;
  actualMinutes: number;
  outcome: LogOutcome;
  note: string;
  recordedAt: string;
}

interface ExecutionLogFormProps {
  tasks: Task[];
  initialTaskId?: string;
  onSubmit: (values: ExecutionLogValues) => void;
}

function localStamp(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(
    now.getMinutes(),
  )}:${pad(now.getSeconds())}`;
}

export function ExecutionLogForm({ tasks, initialTaskId, onSubmit }: ExecutionLogFormProps) {
  const [taskId, setTaskId] = useState(initialTaskId ?? '');
  const [outcome, setOutcome] = useState<LogOutcome>('完成内容');
  const [note, setNote] = useState('');
  const [minutes, setMinutes] = useState('');
  const [recordedAt, setRecordedAt] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialTaskId && tasks.some((task) => task.taskId === initialTaskId)) {
      setTaskId(initialTaskId);
    }
  }, [initialTaskId, tasks]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!taskId) return setError('请选择任务');
    if (!note.trim()) return setError('请写下完成内容或受阻原因');
    if (minutes.trim() === '' || Number(minutes) < 0) return setError('请填写实际分钟');
    setError(null);
    onSubmit({
      taskId,
      actualMinutes: Number(minutes),
      outcome,
      note: note.trim(),
      // 留空时用本地当前时间；真实接口模式下服务端时间仍是正式记录时间。
      recordedAt: recordedAt ? `${recordedAt.length === 16 ? `${recordedAt}:00` : recordedAt}` : localStamp(),
    });
    setMinutes('');
    setNote('');
    setRecordedAt('');
  };

  return (
    <form className="grid max-w-[640px] gap-6" onSubmit={submit} noValidate>
      <div className="grid gap-2">
        <Label htmlFor="execution-task">任务</Label>
        <Select
          value={taskId}
          ariaLabel="任务"
          placeholder="选择已确认的任务"
          onChange={setTaskId}
          options={tasks.map((task) => ({
            value: task.taskId,
            label: `${task.title}（${TASK_STATUS_LABEL[task.status]}）`,
          }))}
        />
        {initialTaskId ? (
          <p className="text-xs text-muted-foreground">地址中的 taskId 已尝试预选。</p>
        ) : null}
      </div>

      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm leading-5 font-medium">这次记下的是</legend>
        <div className="flex flex-wrap gap-4">
          {(['完成内容', '受阻原因'] as LogOutcome[]).map((item) => (
            <label className="inline-flex items-center gap-2 text-sm" key={item}>
              <input
                type="radio"
                name="execution-outcome"
                value={item}
                checked={outcome === item}
                onChange={() => setOutcome(item)}
                className="size-3.5 accent-[var(--gr-accent)]"
              />
              {item}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-2">
        <Label htmlFor="execution-note">内容</Label>
        <Textarea
          id="execution-note"
          rows={4}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="写下你实际做了什么，或卡在哪里"
        />
      </div>

      <div className="grid gap-2">
        <Label htmlFor="execution-minutes">实际分钟</Label>
        <Input
          id="execution-minutes"
          type="number"
          min={0}
          step={1}
          value={minutes}
          onChange={(event) => setMinutes(event.target.value)}
          aria-label="实际分钟"
        />
        <p className="m-0 max-w-[40em] text-xs leading-[1.6] text-muted-foreground">
          非负整数。0 表示这次明确没有投入，不是未知。
        </p>
      </div>

      <div className="grid gap-2">
        <Label htmlFor="execution-recorded-at">记录时间</Label>
        <Input
          id="execution-recorded-at"
          type="datetime-local"
          value={recordedAt}
          onChange={(event) => setRecordedAt(event.target.value)}
          aria-label="记录时间"
        />
        <p className="m-0 max-w-[40em] text-xs leading-[1.6] text-muted-foreground">
          可留空，留空时用当前时间。真实接口模式下本时间只作参考，服务端记录时间为准。系统不验证现实中的学习成果。
        </p>
      </div>

      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      <div>
        <Button type="submit" disabled={tasks.length === 0}>
          保存执行记录
        </Button>
      </div>
    </form>
  );
}
