import { useState } from 'react';
import { ArrowRight, X } from 'lucide-react';
import type { TaskStatus } from '../../types';
import type {
  V2ExecutionLogItem,
  V2GoalSummary,
  V2ProposalDiffItem,
  V2TaskItem,
} from '../workspace/v2DemoData';

interface TaskExecutionDrawerProps {
  task: V2TaskItem;
  goal: V2GoalSummary | undefined;
  logs: V2ExecutionLogItem[];
  pendingDiff?: V2ProposalDiffItem | null;
  onClose: () => void;
  onStatusChange: (taskId: string, status: TaskStatus) => void;
  onAddLog: (taskId: string, minutes: number, outcome: '完成内容' | '受阻原因', note: string) => void;
  /** 提供时显示「带此任务进入规划助手」 */
  onAskAssistant?: (task: V2TaskItem) => void;
}

const STATUS_OPTIONS: Array<{ value: TaskStatus; label: string; activeBg: string; activeColor: string }> = [
  {
    value: 'TODO',
    label: '待办',
    activeBg: 'var(--m3-surface-high)',
    activeColor: 'var(--m3-on-surface)',
  },
  {
    value: 'IN_PROGRESS',
    label: '进行中',
    activeBg: 'var(--m3-primary-container)',
    activeColor: 'var(--m3-on-primary-container)',
  },
  {
    value: 'BLOCKED',
    label: '受阻',
    activeBg: 'var(--m3-danger-container)',
    activeColor: 'var(--m3-danger)',
  },
  {
    value: 'COMPLETED',
    label: '已完成',
    activeBg: 'var(--m3-success-container)',
    activeColor: 'var(--m3-success)',
  },
];

const QUICK_MINUTES = [15, 30, 45, 60];

export function TaskExecutionDrawer({
  task,
  goal,
  logs,
  pendingDiff,
  onClose,
  onStatusChange,
  onAddLog,
  onAskAssistant,
}: TaskExecutionDrawerProps) {
  const [minutes, setMinutes] = useState(30);
  const [customMinutes, setCustomMinutes] = useState('');
  const [outcome, setOutcome] = useState<'完成内容' | '受阻原因'>('完成内容');
  const [note, setNote] = useState('');

  const formatShortDate = (iso: string) => iso.slice(5).replace('-', '/');

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (minutes <= 0) return;
    const clean = note.trim() || (outcome === '完成内容' ? `推进 ${minutes} 分钟` : '记录任务受阻情况');
    onAddLog(task.id, minutes, outcome, clean);
    setNote('');
  };

  return (
    <aside
      aria-label="任务详情与执行记录"
      className="flex h-full flex-col bg-[var(--m3-card)] text-[var(--m3-on-surface)]"
      style={{ borderLeft: '1px solid var(--m3-hairline)' }}
    >
      <header className="flex items-start justify-between gap-3 px-6 pb-4 pt-6">
        <div className="min-w-0">
          <p className="truncate text-[12px] font-medium text-[var(--m3-on-surface-muted)]" title={goal?.title}>
            {task.stageTitle}
          </p>
          <h2 className="mt-1 text-[17px] font-semibold leading-snug tracking-[-0.02em]">{task.title}</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭任务面板"
          className="rounded-full p-1.5 text-[var(--m3-on-surface-muted)] transition-colors hover:bg-[var(--m3-surface-low)] hover:text-[var(--m3-on-surface)]"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="gr-v2-scroll flex-1 space-y-5 overflow-y-auto px-6 pb-6">
        {/* M3 Semantic Pill Status Selector */}
        <div className="flex flex-wrap gap-1.5">
          {STATUS_OPTIONS.map((opt) => {
            const active = task.status === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => onStatusChange(task.id, opt.value)}
                className="rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors"
                style={{
                  backgroundColor: active ? opt.activeBg : 'var(--m3-surface-low)',
                  color: active ? opt.activeColor : 'var(--m3-on-surface-variant)',
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* AI Pending Adjustment Rationale Card (Moved here from main route to keep route ultra-clean!) */}
        {pendingDiff && (
          <div
            className="relative space-y-1.5 overflow-hidden rounded-2xl p-4 text-xs"
            style={{ backgroundColor: 'var(--m3-ghost-bg)', border: '1px solid var(--m3-ghost-border)' }}
          >
            <span
              aria-hidden="true"
              className="absolute bottom-3 left-0 top-3 w-[3px] rounded-r-full"
              style={{ background: 'var(--m3-gemini-rail)' }}
            />
            <div className="gr-v2-nums flex items-center gap-1.5 font-semibold text-[var(--m3-on-primary-container)]">
              <span>建议调整</span>
              <span className="opacity-65 line-through">{formatShortDate(task.dueDate)}</span>
              <ArrowRight className="h-3 w-3" />
              <span>{pendingDiff.newDueDate ? formatShortDate(pendingDiff.newDueDate) : '顺延'}</span>
              <span>· 预计 {pendingDiff.plannedMinutes} 分钟</span>
            </div>
            <p className="leading-relaxed text-[var(--m3-on-surface-variant)]">{pendingDiff.reason}</p>
          </div>
        )}

        {/* Clean Metadata Surface */}
        <div className="space-y-2 rounded-2xl bg-[var(--m3-bg)] p-4 text-xs" style={{ border: '1px solid var(--m3-hairline)' }}>
          <div className="flex items-center justify-between text-[var(--m3-on-surface-muted)]">
            <span className="gr-v2-nums">截止 {formatShortDate(task.dueDate)}</span>
            <span className="gr-v2-nums font-semibold text-[var(--m3-on-surface)]">
              已投入 {task.actualMinutes} / {task.plannedMinutes} 分钟
            </span>
          </div>
          <p className="leading-relaxed text-[var(--m3-on-surface-variant)]">
            <span className="font-semibold text-[var(--m3-on-surface)]">完成标准：</span>
            {task.completionCriteria}
          </p>
        </div>

        {/* Quick Log Form */}
        <form
          onSubmit={handleSubmit}
          className="space-y-3 rounded-2xl bg-[var(--m3-bg)] p-4"
          style={{ border: '1px solid var(--m3-hairline)' }}
        >
          <div className="flex items-center justify-between">
            <h3 className="text-[13px] font-medium">记录本次投入</h3>
            <div className="inline-flex rounded-full bg-[var(--m3-surface-low)] p-0.5 text-xs">
              {(['完成内容', '受阻原因'] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => setOutcome(kind)}
                  className="rounded-full px-3 py-1.5 font-medium transition-colors"
                  style={{
                    backgroundColor: outcome === kind ? 'var(--m3-primary-container)' : 'transparent',
                    color: outcome === kind ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-variant)',
                  }}
                >
                  {kind}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-5 gap-1.5">
            {QUICK_MINUTES.map((preset) => {
              const selected = !customMinutes && minutes === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setMinutes(preset);
                    setCustomMinutes('');
                  }}
                  className="gr-v2-nums whitespace-nowrap rounded-lg py-1.5 text-center text-[11.5px] font-medium transition-colors"
                  style={{
                    backgroundColor: selected ? 'var(--m3-primary-container)' : 'var(--m3-surface-low)',
                    color: selected ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-variant)',
                  }}
                >
                  {preset}分钟
                </button>
              );
            })}
            <input
              type="number"
              min={1}
              max={600}
              aria-label="自定义分钟数"
              placeholder="自定义"
              value={customMinutes}
              onChange={(e) => {
                setCustomMinutes(e.target.value);
                const parsed = Number(e.target.value);
                if (parsed > 0) setMinutes(parsed);
              }}
              className="gr-v2-nums w-full min-w-0 rounded-lg bg-[var(--m3-surface-low)] px-1.5 py-1.5 text-center text-[11.5px] text-[var(--m3-on-surface)] placeholder:text-[var(--m3-on-surface-muted)] outline-none"
            />
          </div>

          <textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={outcome === '完成内容' ? '可选：补充本次进展备注…' : '可选：补充受阻原因…'}
            className="w-full resize-none rounded-xl bg-[var(--m3-surface-low)] px-3.5 py-2.5 text-[13px] text-[var(--m3-on-surface)] placeholder:text-[var(--m3-on-surface-muted)] outline-none"
          />

          <div className="flex justify-end">
            <button
              type="submit"
              className="rounded-lg bg-[var(--m3-primary)] px-4 py-1.5 text-xs font-medium text-[var(--m3-on-primary)] transition-colors hover:bg-[var(--m3-primary-hover)]"
            >
              记录 {minutes} 分钟
            </button>
          </div>
        </form>

        {/* Execution History */}
        <div className="space-y-2">
          <h3 className="px-1 text-xs font-semibold text-[var(--m3-on-surface-muted)]">执行历史（{logs.length}）</h3>
          {logs.length === 0 ? (
            <p className="px-1 text-xs text-[var(--m3-on-surface-muted)]">暂无记录。</p>
          ) : (
            logs.map((log) => (
              <div
                key={log.id}
                className="rounded-2xl bg-[var(--m3-bg)] px-4 py-3 text-xs"
                style={{ border: '1px solid var(--m3-hairline)' }}
              >
                <div className="flex items-center justify-between">
                  <span
                    className="font-medium"
                    style={{ color: log.outcome === '受阻原因' ? 'var(--m3-danger)' : 'var(--m3-success)' }}
                  >
                    {log.outcome} · <span className="gr-v2-nums">{log.actualMinutes} 分钟</span>
                  </span>
                  <span className="text-[11px] text-[var(--m3-on-surface-muted)]">{log.recordedAt}</span>
                </div>
                <p className="mt-1 leading-relaxed text-[var(--m3-on-surface)]">{log.note}</p>
              </div>
            ))
          )}
        </div>
      </div>

      {onAskAssistant && (
        <footer className="px-6 py-4" style={{ borderTop: '1px solid var(--m3-hairline)' }}>
          <button
            type="button"
            onClick={() => onAskAssistant(task)}
            className="w-full rounded-xl bg-[var(--m3-surface-low)] py-2.5 text-xs font-medium text-[var(--m3-on-surface)] transition-colors hover:bg-[var(--m3-surface-container)]"
          >
            带此任务进入规划助手
          </button>
        </footer>
      )}
    </aside>
  );
}
