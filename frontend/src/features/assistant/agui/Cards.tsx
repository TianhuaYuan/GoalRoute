// Adapted from huynguyengl99/pydantic-ai-ws-agent (MIT), web/src/components/ApprovalCard.tsx and
// ToolCallCard.tsx: rebuilt for GoalRoute 4.0 dual-theme tokens, >=13px CJK floor, and 380px narrow stacking.
import { CheckCircle2, Clock, Loader2, XCircle } from 'lucide-react';
import type { ChatItem } from './chatState';
import { dispatchDataMutated } from './mutationSync';
import { useNarrowContainer } from './useNarrowContainer';

const STATUS_LABEL = {
  running: '执行中',
  awaiting: '等待确认',
  done: '完成',
  denied: '已拒绝',
} as const;

function formatResult(result: unknown): string {
  // AG-UI carries tool results as an already-serialised string, so stringifying
  // one again would show it escaped and quoted.
  if (typeof result !== 'string') return JSON.stringify(result);
  try {
    return JSON.stringify(JSON.parse(result));
  } catch {
    return result;
  }
}

export function ToolCallCard({
  item,
  narrow,
}: {
  item: Extract<ChatItem, { kind: 'tool' }>;
  narrow?: boolean;
}) {
  const { call, status, result } = item;
  const { ref, isNarrow } = useNarrowContainer(narrow);

  const StatusIcon =
    status === 'running'
      ? Loader2
      : status === 'done'
        ? CheckCircle2
        : status === 'awaiting'
          ? Clock
          : XCircle;

  return (
    <div
      ref={ref}
      data-status={status}
      data-narrow={isNarrow ? 'true' : 'false'}
      className={`@container w-full min-w-0 overflow-hidden rounded-[12px] border bg-[var(--gr-surface)] text-[14.5px] leading-[1.65] text-[var(--gr-text)] ${
        status === 'awaiting'
          ? 'border-[var(--gr-warning-border)]'
          : 'border-[var(--gr-border)]'
      }`}
    >
      <div
        className={`flex gap-2 px-3.5 py-2.5 ${
          isNarrow
            ? 'flex-col items-start'
            : 'flex-row items-center justify-between @max-[479px]:flex-col @max-[479px]:items-start'
        }`}
      >
        <div className="flex min-w-0 max-w-full items-center gap-2">
          <StatusIcon
            className={`size-4 shrink-0 ${
              status === 'running'
                ? 'animate-spin text-[var(--gr-text-secondary)]'
                : status === 'awaiting'
                  ? 'text-[var(--gr-warning)]'
                  : 'text-[var(--gr-text-muted)]'
            }`}
            strokeWidth={1.5}
            aria-hidden
          />
          <span className="gr-v2-mono min-w-0 break-all text-[13px] font-medium text-[var(--gr-text)]">
            {call.toolCallName}
          </span>
        </div>
        <span
          className={`shrink-0 text-[13px] font-medium ${
            status === 'awaiting' ? 'text-[var(--gr-warning)]' : 'text-[var(--gr-text-muted)]'
          }`}
        >
          {STATUS_LABEL[status]}
        </span>
      </div>
      {call.args && (
        <pre className="gr-v2-mono max-w-full overflow-x-auto border-t border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-3.5 py-2.5 text-[13px] leading-[1.6] whitespace-pre-wrap break-all text-[var(--gr-text-secondary)]">
          {call.args}
        </pre>
      )}
      {result !== undefined && (
        <pre className="gr-v2-mono max-w-full overflow-x-auto border-t border-[var(--gr-border)] px-3.5 py-2.5 text-[13px] leading-[1.6] whitespace-pre-wrap break-all text-[var(--gr-text-muted)]">
          → {formatResult(result)}
        </pre>
      )}
    </div>
  );
}

export function ApprovalCard({
  item,
  onDecide,
  narrow,
}: {
  item: Extract<ChatItem, { kind: 'approval' }>;
  onDecide: (approved: boolean) => void;
  narrow?: boolean;
}) {
  const { ref, isNarrow } = useNarrowContainer(narrow);

  const handleDecision = (approved: boolean) => {
    onDecide(approved);
    if (approved) {
      dispatchDataMutated({ source: 'assistant-approval', action: 'tool_approved' });
    }
  };

  return (
    <div
      ref={ref}
      data-narrow={isNarrow ? 'true' : 'false'}
      className={`@container w-full min-w-0 overflow-hidden rounded-[12px] border p-3.5 text-[14.5px] leading-[1.65] text-[var(--gr-text)] ${
        item.resolved
          ? 'border-[var(--gr-border)] bg-[var(--gr-surface-subtle)]'
          : 'border-[var(--gr-warning-border)] bg-[var(--gr-surface)]'
      }`}
      role="group"
      aria-label="工具审批"
    >
      <div
        className={`flex gap-2 ${
          isNarrow
            ? 'flex-col items-start'
            : 'flex-row flex-wrap items-center @max-[479px]:flex-col @max-[479px]:items-start'
        }`}
      >
        <span className="inline-flex shrink-0 items-center rounded-[6px] border border-[var(--gr-warning-border)] bg-[var(--gr-warning-soft)] px-2 py-0.5 text-[13px] font-medium text-[var(--gr-warning)]">
          需要审批
        </span>
        <span className="min-w-0 break-words text-[14.5px] text-[var(--gr-text)]">
          助手想要执行{item.interrupts.length === 1 ? '一个' : `${item.interrupts.length} 个`}
          需审批的工具
        </span>
      </div>
      <ul className="mt-2.5 space-y-1.5">
        {item.interrupts.map((interrupt) => (
          <li key={interrupt.id} className="min-w-0">
            <code className="gr-v2-mono block break-all rounded-[6px] bg-[var(--gr-surface-subtle)] px-2.5 py-1.5 text-[13px] text-[var(--gr-text-secondary)]">
              {interrupt.message}
            </code>
          </li>
        ))}
      </ul>
      {item.resolved === null ? (
        <div
          className={`mt-3.5 flex gap-2 ${
            isNarrow
              ? 'flex-col items-stretch'
              : 'flex-row items-center @max-[479px]:flex-col @max-[479px]:items-stretch'
          }`}
        >
          <button
            type="button"
            className={`inline-flex items-center justify-center rounded-[8px] bg-[var(--gr-text)] px-3.5 py-2 text-[13px] font-medium text-[var(--gr-bg)] transition-opacity hover:opacity-90 ${
              isNarrow ? 'w-full' : '@max-[479px]:w-full'
            }`}
            onClick={() => handleDecision(true)}
          >
            允许
          </button>
          <button
            type="button"
            className={`inline-flex items-center justify-center rounded-[8px] border border-[var(--gr-border-strong)] bg-transparent px-3.5 py-2 text-[13px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text)] ${
              isNarrow ? 'w-full' : '@max-[479px]:w-full'
            }`}
            onClick={() => handleDecision(false)}
          >
            拒绝
          </button>
        </div>
      ) : (
        <div className="mt-3 text-[13px] text-[var(--gr-text-muted)]">
          {item.resolved === 'approved' && '已允许 — 工具已执行'}
          {item.resolved === 'denied' && '已拒绝 — 工具已跳过'}
          {item.resolved === 'remote' && '已在其他会话中处理'}
        </div>
      )}
    </div>
  );
}
