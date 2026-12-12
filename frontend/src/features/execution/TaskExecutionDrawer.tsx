import { useState } from 'react';
import { X } from 'lucide-react';
import type { TaskStatus } from '../../types';
import type { V2ExecutionLogItem, V2GoalSummary, V2TaskItem } from '../workspace/v2DemoData';

interface TaskExecutionDrawerProps {
  task: V2TaskItem;
  goal: V2GoalSummary | undefined;
  logs: V2ExecutionLogItem[];
  onClose: () => void;
  onStatusChange: (taskId: string, status: TaskStatus) => void;
  onAddLog: (taskId: string, minutes: number, outcome: '完成内容' | '受阻原因', note: string) => void;
  onAskAssistant: (task: V2TaskItem) => void;
}

const STATUS_OPTIONS: Array<{ value: TaskStatus; label: string }> = [
  { value: 'TODO', label: '待办' },
  { value: 'IN_PROGRESS', label: '进行中' },
  { value: 'BLOCKED', label: '受阻' },
  { value: 'COMPLETED', label: '已完成' },
];

const QUICK_MINUTES = [15, 30, 45, 60];

export function TaskExecutionDrawer({
  task,
  goal,
  logs,
  onClose,
  onStatusChange,
  onAddLog,
  onAskAssistant,
}: TaskExecutionDrawerProps) {
  const [minutes, setMinutes] = useState(30);
  const [outcome, setOutcome] = useState<'完成内容' | '受阻原因'>('完成内容');
  const [note, setNote] = useState('');

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const clean = note.trim();
    if (!clean || minutes <= 0) return;
    onAddLog(task.id, minutes, outcome, clean);
    setNote('');
  };

  return (
    <aside
      aria-label="任务详情与记录投入"
      className="flex h-full flex-col bg-[var(--v2-bg-surface)] text-[var(--v2-text-primary)]"
    >
      <header className="flex items-start justify-between gap-4 border-b border-[var(--v2-border)] px-6 py-4">
        <div className="min-w-0">
          <p className="truncate text-xs text-[var(--v2-text-muted)]">
            {goal?.title ?? '目标'} · {task.stageTitle}
          </p>
          <h2 className="mt-1 text-[16px] font-semibold leading-snug">{task.title}</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭任务抽屉"
          className="rounded-md p-1 text-[var(--v2-text-muted)] transition-colors hover:bg-[var(--v2-bg-subtle)] hover:text-[var(--v2-text-primary)]"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      {/* Continuous sheet separated by hairline dividers */}
      <div className="gr-v2-scroll flex-1 divide-y divide-[var(--v2-border)] overflow-y-auto px-6">
        {/* Status & Metadata */}
        <section className="py-5">
          <div className="flex items-center gap-1 border-b border-[var(--v2-border)] pb-2">
            {STATUS_OPTIONS.map((opt) => {
              const active = task.status === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onStatusChange(task.id, opt.value)}
                  className="rounded-md px-2.5 py-1 text-xs font-medium transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--v2-bg-subtle)' : 'transparent',
                    color: active ? 'var(--v2-text-primary)' : 'var(--v2-text-muted)',
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <dl className="mt-4 space-y-2 text-xs">
            <div className="flex gap-4">
              <dt className="w-16 shrink-0 text-[var(--v2-text-muted)]">期限投入</dt>
              <dd className="gr-v2-nums text-[var(--v2-text-primary)]">
                截止 {task.dueDate} · 已投 {task.actualMinutes} / 预计 {task.plannedMinutes} 分钟
              </dd>
            </div>
            <div className="flex gap-4">
              <dt className="w-16 shrink-0 text-[var(--v2-text-muted)]">完成标准</dt>
              <dd className="leading-relaxed text-[var(--v2-text-secondary)]">{task.completionCriteria}</dd>
            </div>
          </dl>
        </section>

        {/* Quiet inline log form */}
        <form onSubmit={handleSubmit} className="space-y-3 py-5">
          <div className="flex items-center justify-between">
            <h3 className="text-[13px] font-semibold">记录投入</h3>
            <div className="flex items-center gap-2 text-xs">
              {(['完成内容', '受阻原因'] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => setOutcome(kind)}
                  className="transition-colors"
                  style={{
                    color: outcome === kind ? 'var(--v2-accent)' : 'var(--v2-text-muted)',
                    fontWeight: outcome === kind ? 500 : 400,
                  }}
                >
                  {kind}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {QUICK_MINUTES.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setMinutes(preset)}
                className="gr-v2-nums rounded-md px-2.5 py-1 text-xs transition-colors"
                style={{
                  backgroundColor: minutes === preset ? 'var(--v2-bg-subtle)' : 'transparent',
                  color: minutes === preset ? 'var(--v2-text-primary)' : 'var(--v2-text-muted)',
                  fontWeight: minutes === preset ? 500 : 400,
                }}
              >
                {preset} 分
              </button>
            ))}
            <input
              type="number"
              min={1}
              max={600}
              aria-label="自定义分钟数"
              value={minutes}
              onChange={(e) => setMinutes(Math.max(1, Number(e.target.value) || 0))}
              className="gr-v2-nums w-16 rounded-md border border-[var(--v2-border)] bg-transparent px-2 py-1 text-xs text-[var(--v2-text-primary)] outline-none focus:border-[var(--v2-border-strong)]"
            />
          </div>

          <textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={outcome === '完成内容' ? '记下本次具体产出…' : '记下当前受阻点…'}
            className="w-full resize-none rounded-lg border border-[var(--v2-border)] bg-[var(--v2-bg-canvas)] px-3 py-2 text-[13.5px] text-[var(--v2-text-primary)] placeholder:text-[var(--v2-text-muted)] outline-none focus:border-[var(--v2-border-strong)]"
          />

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={!note.trim()}
              className="rounded-lg bg-[var(--v2-accent)] px-3.5 py-1.5 text-xs font-medium text-[var(--v2-accent-fg)] transition-colors hover:bg-[var(--v2-accent-hover)] disabled:opacity-45"
            >
              保存记录（{minutes} 分钟）
            </button>
          </div>
        </form>

        {/* Flat execution history */}
        <section className="py-5">
          <h3 className="text-xs text-[var(--v2-text-muted)]">执行历史（{logs.length}）</h3>
          {logs.length === 0 ? (
            <p className="mt-2 text-xs text-[var(--v2-text-muted)]">暂无执行记录。</p>
          ) : (
            <ul className="mt-3 divide-y divide-[var(--v2-border)]">
              {logs.map((log) => (
                <li key={log.id} className="py-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span style={{ color: log.outcome === '受阻原因' ? 'var(--v2-danger)' : 'var(--v2-text-secondary)' }}>
                      {log.outcome} · <span className="gr-v2-nums">{log.actualMinutes} 分钟</span>
                    </span>
                    <span className="text-[11px] text-[var(--v2-text-muted)]">{log.recordedAt}</span>
                  </div>
                  <p className="mt-1 leading-relaxed text-[var(--v2-text-primary)]">{log.note}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <footer className="border-t border-[var(--v2-border)] px-6 py-3">
        <button
          type="button"
          onClick={() => onAskAssistant(task)}
          className="text-xs font-medium text-[var(--v2-text-secondary)] transition-colors hover:text-[var(--v2-accent)]"
        >
          在对话中讨论此任务 →
        </button>
      </footer>
    </aside>
  );
}
