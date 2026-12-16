// Adapted from huynguyengl99/pydantic-ai-ws-agent (MIT), web/src/components/ApprovalCard.tsx and
// ToolCallCard.tsx: same props and states, Tailwind classes instead of the demo stylesheet, Chinese copy.
import type { ChatItem } from './chatState';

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

export function ToolCallCard({ item }: { item: Extract<ChatItem, { kind: 'tool' }> }) {
  const { call, status, result } = item;
  return (
    <div
      className={`rounded-lg border border-[var(--m3-hairline)] bg-[var(--m3-surface-low)] text-sm ${
        status === 'awaiting' ? 'border-[var(--m3-warning)]' : ''
      }`}
      data-status={status}
    >
      <div className="flex items-center gap-2 px-3 py-2">
        <span aria-hidden className="font-mono text-[var(--m3-on-surface-muted)]">
          {status === 'running' ? '◌' : status === 'done' ? '●' : status === 'awaiting' ? '◍' : '○'}
        </span>
        <span className="font-mono text-xs">{call.toolCallName}</span>
        <span className="ml-auto text-xs text-[var(--m3-on-surface-muted)]">{STATUS_LABEL[status]}</span>
      </div>
      {call.args && (
        <pre className="overflow-x-auto border-t border-[var(--m3-hairline)] px-3 py-2 font-mono text-xs whitespace-pre-wrap">
          {call.args}
        </pre>
      )}
      {result !== undefined && (
        <pre className="overflow-x-auto border-t border-[var(--m3-hairline)] px-3 py-2 font-mono text-xs whitespace-pre-wrap text-[var(--m3-on-surface-muted)]">
          → {formatResult(result)}
        </pre>
      )}
    </div>
  );
}

export function ApprovalCard({
  item,
  onDecide,
}: {
  item: Extract<ChatItem, { kind: 'approval' }>;
  onDecide: (approved: boolean) => void;
}) {
  return (
    <div
      className={`rounded-lg border bg-[var(--m3-card)] p-3 text-sm ${
        item.resolved ? 'border-[var(--m3-hairline)] opacity-80' : 'border-[var(--m3-warning)]'
      }`}
      role="group"
      aria-label="工具审批"
    >
      <div className="flex items-center gap-2">
        <span className="rounded-sm bg-[var(--m3-warning-container)] px-1.5 py-0.5 text-xs text-[var(--m3-on-surface)]">
          需要审批
        </span>
        <span>
          助手想要执行{item.interrupts.length === 1 ? '一个' : `${item.interrupts.length} 个`}
          需审批的工具
        </span>
      </div>
      <ul className="mt-2 space-y-1">
        {item.interrupts.map((interrupt) => (
          <li key={interrupt.id}>
            <code className="font-mono text-xs break-all">{interrupt.message}</code>
          </li>
        ))}
      </ul>
      {item.resolved === null ? (
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            className="rounded-md bg-[var(--m3-primary)] px-3 py-1 text-xs text-[var(--m3-on-primary)]"
            onClick={() => onDecide(true)}
          >
            允许
          </button>
          <button
            type="button"
            className="rounded-md border border-[var(--m3-hairline-strong)] px-3 py-1 text-xs"
            onClick={() => onDecide(false)}
          >
            拒绝
          </button>
        </div>
      ) : (
        <div className="mt-3 text-xs text-[var(--m3-on-surface-muted)]">
          {item.resolved === 'approved' && '已允许 — 工具已执行'}
          {item.resolved === 'denied' && '已拒绝 — 工具已跳过'}
          {item.resolved === 'remote' && '已在其他会话中处理'}
        </div>
      )}
    </div>
  );
}
