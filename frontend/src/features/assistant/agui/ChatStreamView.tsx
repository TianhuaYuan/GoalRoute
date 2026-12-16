// Renders the items produced by chatState's reducer. Adapted from the message list in
// huynguyengl99/pydantic-ai-ws-agent (MIT), web/src/App.tsx, trimmed to GoalRoute's tokens.
import type { ChatItem, ChatState } from './chatState';
import { ApprovalCard, ToolCallCard } from './Cards';

function Item({ item, onDecide }: { item: ChatItem; onDecide?: (id: string, approved: boolean) => void }) {
  switch (item.kind) {
    case 'user':
      return (
        <div className="flex justify-end">
          <div className="max-w-[80%] rounded-2xl bg-[var(--m3-primary-container)] px-3 py-2 text-sm whitespace-pre-wrap">
            {item.text}
          </div>
        </div>
      );
    case 'assistant':
      return (
        <p className="text-sm whitespace-pre-wrap" data-streaming={item.streaming || undefined}>
          {item.text}
          {item.streaming && <span aria-label="正在输入" className="ml-0.5 inline-block h-3 w-1.5 animate-pulse bg-[var(--m3-primary)]" />}
        </p>
      );
    case 'tool':
      return <ToolCallCard item={item} />;
    case 'approval':
      return <ApprovalCard item={item} onDecide={(approved) => onDecide?.(item.id, approved)} />;
    case 'error':
      return (
        <p role="alert" className="rounded-md border border-[var(--m3-danger)] px-3 py-2 text-sm text-[var(--m3-danger)]">
          {item.detail}
        </p>
      );
  }
}

export function ChatStreamView({
  state,
  onDecide,
}: {
  state: Pick<ChatState, 'items'>;
  onDecide?: (id: string, approved: boolean) => void;
}) {
  return (
    <div className="aui flex flex-col gap-3" aria-live="polite">
      {state.items.map((item) => (
        <Item key={item.id} item={item} onDecide={onDecide} />
      ))}
    </div>
  );
}
