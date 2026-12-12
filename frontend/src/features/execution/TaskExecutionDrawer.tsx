import { useState } from 'react';
import { Clock, MessageSquare, Plus, X } from 'lucide-react';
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
      aria-label="任务详情与快速记执行抽屉"
      className="flex h-full flex-col bg-[var(--v2-bg-surface)] text-[var(--v2-text-primary)]"
    >
      <header className="flex items-start justify-between gap-3 border-b border-[var(--v2-border)] px-5 py-4">
        <div className="min-w-0">
          <p className="truncate text-xs text-[var(--v2-text-secondary)]">
            {goal?.title ?? '目标'} · {task.stageTitle}
          </p>
          <h2 className="mt-1 text-[15px] font-semibold leading-snug">{task.title}</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭任务抽屉"
          className="rounded-lg p-1.5 text-[var(--v2-text-secondary)] transition-colors hover:bg-[var(--v2-bg-subtle)] hover:text-[var(--v2-text-primary)]"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="gr-v2-scroll flex-1 space-y-5 overflow-y-auto px-5 py-4">
        {/* Status segmented selector */}
        <div>
          <span className="text-xs font-medium text-[var(--v2-text-secondary)]">当前状态</span>
          <div className="mt-2 grid grid-cols-4 gap-1.5 rounded-xl bg-[var(--v2-bg-subtle)] p-1">
            {STATUS_OPTIONS.map((opt) => {
              const active = task.status === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onStatusChange(task.id, opt.value)}
                  className="rounded-lg py-1.5 text-xs font-medium transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--v2-bg-surface)' : 'transparent',
                    color: active ? 'var(--v2-text-primary)' : 'var(--v2-text-secondary)',
                    boxShadow: active ? 'var(--v2-shadow-card)' : 'none',
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Metadata & Criteria */}
        <div className="rounded-xl border border-[var(--v2-border)] bg-[var(--v2-bg-canvas)] p-3.5 text-xs">
          <div className="flex items-center justify-between text-[var(--v2-text-secondary)]">
            <span className="gr-v2-nums">截止日期：{task.dueDate}</span>
            <span className="gr-v2-nums">
              已投入 {task.actualMinutes} / 预计 {task.plannedMinutes} 分钟
            </span>
          </div>
          <p className="mt-2.5 leading-relaxed text-[var(--v2-text-primary)]">
            <span className="font-medium text-[var(--v2-text-secondary)]">完成标准：</span>
            {task.completionCriteria}
          </p>
        </div>

        {/* 3-Second Quick Execution Log Form */}
        <form onSubmit={handleSubmit} className="space-y-3 rounded-xl border border-[var(--v2-border)] p-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-[13px] font-semibold">
              <Clock className="h-3.5 w-3.5 text-[var(--v2-accent)]" />
              3 秒记一笔投入
            </h3>
            <div className="flex gap-1">
              {(['完成内容', '受阻原因'] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => setOutcome(kind)}
                  className="rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors"
                  style={{
                    backgroundColor: outcome === kind ? 'var(--v2-accent-soft)' : 'var(--v2-bg-subtle)',
                    color: outcome === kind ? 'var(--v2-accent)' : 'var(--v2-text-secondary)',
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
                className="gr-v2-nums rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors"
                style={{
                  borderColor: minutes === preset ? 'var(--v2-accent)' : 'var(--v2-border)',
                  backgroundColor: minutes === preset ? 'var(--v2-accent-soft)' : 'transparent',
                  color: minutes === preset ? 'var(--v2-accent)' : 'var(--v2-text-secondary)',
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
              className="gr-v2-nums w-20 rounded-lg border border-[var(--v2-border)] bg-[var(--v2-bg-canvas)] px-2.5 py-1 text-xs text-[var(--v2-text-primary)] outline-none focus:border-[var(--v2-accent)]"
            />
          </div>

          <textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={outcome === '完成内容' ? '记下刚推进的具体产出（以本人记录为准）…' : '记下当前卡点，方便带去问助手调整计划…'}
            className="w-full resize-none rounded-xl border border-[var(--v2-border)] bg-[var(--v2-bg-canvas)] px-3 py-2 text-[13px] text-[var(--v2-text-primary)] placeholder:text-[var(--v2-text-muted)] outline-none focus:border-[var(--v2-accent)]"
          />

          <button
            type="submit"
            disabled={!note.trim()}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--v2-accent)] px-3.5 py-2 text-[13px] font-medium text-[var(--v2-accent-fg)] transition-colors hover:bg-[var(--v2-accent-hover)] disabled:opacity-45"
          >
            <Plus className="h-4 w-4" />
            记录本次投入（{minutes} 分钟）
          </button>
        </form>

        {/* Execution History */}
        <div className="space-y-2.5">
          <h3 className="text-xs font-semibold text-[var(--v2-text-secondary)]">
            历史执行记录（{logs.length} 条）
          </h3>
          {logs.length === 0 ? (
            <p className="text-xs text-[var(--v2-text-muted)]">还没有执行记录，完成推进后可直接在此记一笔。</p>
          ) : (
            logs.map((log) => (
              <div
                key={log.id}
                className="rounded-xl border border-[var(--v2-border)] bg-[var(--v2-bg-canvas)] px-3.5 py-2.5 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span
                    className="font-medium"
                    style={{ color: log.outcome === '受阻原因' ? 'var(--v2-danger)' : 'var(--v2-success)' }}
                  >
                    {log.outcome} · <span className="gr-v2-nums">{log.actualMinutes} 分钟</span>
                  </span>
                  <span className="text-[11px] text-[var(--v2-text-muted)]">{log.recordedAt}</span>
                </div>
                <p className="mt-1 leading-relaxed text-[var(--v2-text-primary)]">{log.note}</p>
              </div>
            ))
          )}
        </div>
      </div>

      <footer className="border-t border-[var(--v2-border)] px-5 py-3">
        <button
          type="button"
          onClick={() => onAskAssistant(task)}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--v2-border-strong)] px-3.5 py-2 text-[13px] font-medium text-[var(--v2-text-primary)] transition-colors hover:bg-[var(--v2-bg-subtle)]"
        >
          <MessageSquare className="h-4 w-4 text-[var(--v2-accent)]" />
          带这条任务去问助手
        </button>
      </footer>
    </aside>
  );
}
