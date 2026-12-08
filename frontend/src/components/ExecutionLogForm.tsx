import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Select } from './ui/select';
import { Textarea } from './ui/textarea';
import { TASK_STATUS_LABEL } from '../labels';
import type { LogOutcome, Task } from '../types';
import { DATETIME_PLACEHOLDER, parseDateTimeInput } from '../utils/dateInput';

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
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (initialTaskId && tasks.some((task) => task.taskId === initialTaskId)) {
      setTaskId(initialTaskId);
    }
  }, [initialTaskId, tasks]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!taskId) next.task = '请选择任务';
    if (!note.trim()) next.note = '请写下完成内容或受阻原因';
    if (minutes.trim() === '' || Number(minutes) < 0) next.minutes = '请填写实际分钟';
    else if (!Number.isSafeInteger(Number(minutes))) next.minutes = '请输入非负整数分钟';
    const stamp = parseDateTimeInput(recordedAt);
    if (stamp === null) next.recordedAt = `用 ${DATETIME_PLACEHOLDER}，例如 2026-11-16 09:30`;
    setFieldErrors(next);
    if (Object.keys(next).length > 0) return;
    onSubmit({
      taskId,
      actualMinutes: Number(minutes),
      outcome,
      note: note.trim(),
      // 留空时用本地当前时间；真实接口模式下服务端时间仍是正式记录时间。
      recordedAt: stamp || localStamp(),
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
          id="execution-task"
          value={taskId}
          ariaLabel="任务"
          placeholder="选择任务"
          invalid={Boolean(fieldErrors.task)}
          describedBy={fieldErrors.task ? 'execution-task-error' : undefined}
          onChange={setTaskId}
          options={tasks.map((task) => ({
            value: task.taskId,
            label: `${task.title}（${TASK_STATUS_LABEL[task.status]}）`,
          }))}
        />
        {fieldErrors.task ? (
          <p id="execution-task-error" className="text-sm text-destructive" role="alert">
            {fieldErrors.task}
          </p>
        ) : null}
      </div>

      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm leading-5 font-medium">类型</legend>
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
          aria-invalid={fieldErrors.note ? true : undefined}
          aria-describedby={fieldErrors.note ? 'execution-note-error' : undefined}
          onChange={(event) => setNote(event.target.value)}
          placeholder="写下你实际做了什么，或卡在哪里"
        />
        {fieldErrors.note ? (
          <p id="execution-note-error" className="text-sm text-destructive" role="alert">
            {fieldErrors.note}
          </p>
        ) : null}
      </div>

      <div className="grid gap-2">
        <Label htmlFor="execution-minutes">投入（分钟）</Label>
        <Input
          id="execution-minutes"
          type="number"
          min={0}
          step={1}
          value={minutes}
          aria-invalid={fieldErrors.minutes ? true : undefined}
          aria-describedby={fieldErrors.minutes ? 'execution-minutes-error' : undefined}
          onChange={(event) => setMinutes(event.target.value)}
          aria-label="投入（分钟）"
        />
        <div className="gr-quick-chips" role="group" aria-label="常用投入时长">
          {[15, 30, 45, 60, 90].map((preset) => (
            <button
              key={preset}
              type="button"
              className="gr-quick-chip"
              aria-pressed={minutes === String(preset)}
              onClick={() => setMinutes(String(preset))}
            >
              {preset} 分
            </button>
          ))}
        </div>
        {fieldErrors.minutes ? (
          <p id="execution-minutes-error" className="text-sm text-destructive" role="alert">
            {fieldErrors.minutes}
          </p>
        ) : null}
      </div>

      <div className="grid gap-2">
        <Label htmlFor="execution-recorded-at">记录时间</Label>
        <Input
          id="execution-recorded-at"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          placeholder={DATETIME_PLACEHOLDER}
          value={recordedAt}
          aria-invalid={fieldErrors.recordedAt ? true : undefined}
          aria-describedby={fieldErrors.recordedAt ? 'execution-recorded-at-error' : undefined}
          onChange={(event) => setRecordedAt(event.target.value)}
          aria-label="记录时间"
        />
        {fieldErrors.recordedAt ? (
          <p id="execution-recorded-at-error" className="text-sm text-destructive" role="alert">
            {fieldErrors.recordedAt}
          </p>
        ) : null}
      </div>

      <div>
        <Button type="submit" disabled={tasks.length === 0}>
          保存
        </Button>
      </div>
    </form>
  );
}
