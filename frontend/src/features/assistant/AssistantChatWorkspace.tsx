import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowUp, MessageSquare, X } from 'lucide-react';
import type {
  V2ChatSession,
  V2GoalSummary,
  V2InlineActionCard,
  V2TaskItem,
} from '../workspace/v2DemoData';

interface AssistantChatWorkspaceProps {
  /** 当前会话；接口构建下可能还没有任何会话 */
  session: V2ChatSession | null;
  sessions: V2ChatSession[];
  goals: V2GoalSummary[];
  attachedTask: V2TaskItem | null;
  /** 当前登录账号的显示名，用于问候语 */
  userLabel: string;
  loading: boolean;
  /** 正在等待助手回复；此时输入框可用但发送按钮暂不可点 */
  replying: boolean;
  /** 流式回复中的实时文本；为空时不显示 */
  streamingText?: string | null;
  onSelectSession: (sessionId: string) => void;
  onNewSession: () => void;
  onClearAttachedTask: () => void;
  /** 返回 false 表示消息没有发出，输入框保留原内容 */
  onSendMessage: (content: string) => Promise<boolean> | boolean | void;
  onConfirmInlineAction: (messageId: string, card: V2InlineActionCard) => Promise<void> | void;
  onRetryReply: () => Promise<void> | void;
  onOpenRoutePreview: () => void;
}

const EMPTY_STARTERS = [
  '看看我有哪些任务快到期了',
  '把当前目标里受阻的任务梳理一下',
  '帮我为当前目标起草一份排期方案',
];

export function AssistantChatWorkspace({
  session,
  sessions,
  goals,
  attachedTask,
  userLabel,
  loading,
  replying,
  streamingText = null,
  onSelectSession,
  onNewSession,
  onClearAttachedTask,
  onSendMessage,
  onConfirmInlineAction,
  onRetryReply,
  onOpenRoutePreview,
}: AssistantChatWorkspaceProps) {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const boundGoal = goals.find((g) => g.id === session?.goalId) ?? null;
  const messageCount = session?.messages.length ?? 0;

  // 新消息到达或流式文本更新后滚到最新一条；等待回复时也保持在底部
  useEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messageCount, replying, streamingText, session?.id]);

  const submit = async () => {
    const clean = draft.trim();
    if (!clean || sending || replying) return;
    setSending(true);
    try {
      if ((await onSendMessage(clean)) !== false) setDraft('');
    } finally {
      setSending(false);
    }
  };

  const handleConfirmCard = async (messageId: string, card: V2InlineActionCard) => {
    if (confirming) return;
    setConfirming(messageId);
    try {
      await onConfirmInlineAction(messageId, card);
    } finally {
      setConfirming(null);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--gr-bg)] text-[var(--gr-text)]">
      <div ref={scrollRef} className="gr-v2-scroll flex-1 overflow-y-auto px-5 py-7 sm:px-10">
        <div className="mx-auto max-w-[740px] space-y-6">
          {sessions.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={onNewSession}
                aria-label="新建规划对话"
                className="gr-v2-nums shrink-0 rounded-[var(--gr-r-sm)] px-3 py-1.5 text-xs font-medium text-[var(--gr-accent)] transition-colors hover:bg-[var(--gr-surface-subtle)]"
              >
                + 新对话
              </button>
              {sessions.slice(0, 6).map((item) => {
                const active = item.id === session?.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectSession(item.id)}
                    aria-pressed={active}
                    className="max-w-[220px] shrink-0 truncate rounded-[var(--gr-r-sm)] px-3 py-1.5 text-xs font-medium transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--m3-primary-container)' : 'var(--m3-surface-low)',
                      color: active ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-variant)',
                    }}
                  >
                    {item.title}
                  </button>
                );
              })}
            </div>
          )}

          {boundGoal && (
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--m3-surface-low)] px-4 py-2.5 text-xs">
              <span className="truncate text-[var(--m3-on-surface-variant)]">
                当前讨论路线：<strong className="font-medium text-[var(--m3-on-surface)]">{boundGoal.title}</strong>
              </span>
              <button
                type="button"
                onClick={onOpenRoutePreview}
                className="shrink-0 font-medium text-[var(--m3-primary)] hover:underline"
              >
                回到路线图
              </button>
            </div>
          )}

          {loading && messageCount === 0 ? (
            <div role="status" className="flex items-center justify-center gap-2 py-16 text-[13px] text-[var(--m3-on-surface-variant)]">
              <MessageSquare className="h-4 w-4 animate-pulse" />
              正在读取对话记录…
            </div>
          ) : messageCount === 0 ? (
            <div className="space-y-8 py-16">
              <div>
                <h1 className="text-[32px] font-medium tracking-[-0.02em] text-[var(--m3-primary)]">
                  你好，{userLabel}
                </h1>
                <p className="mt-2 text-[22px] font-normal text-[var(--m3-on-surface-muted)]">
                  {session ? '想和规划助手聊些什么？' : '还没有对话，发一条消息开始。'}
                </p>
                <p className="mt-3 max-w-[560px] text-[13.5px] leading-relaxed text-[var(--m3-on-surface-variant)]">
                  助手可以查看你的目标与任务、记录投入，或为排期起草方案。任何修改都会先出现在对话里，由你确认后才会保存。
                </p>
              </div>
              <div className="flex flex-wrap gap-2.5">
                {EMPTY_STARTERS.map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    disabled={sending || replying}
                    onClick={() => void (async () => {
                      setSending(true);
                      try {
                        await onSendMessage(starter);
                      } finally {
                        setSending(false);
                      }
                    })()}
                    className="rounded-2xl bg-[var(--m3-surface-low)] px-4 py-3 text-left text-[13.5px] text-[var(--m3-on-surface)] transition-colors hover:bg-[var(--m3-surface-container)] disabled:opacity-50"
                  >
                    {starter}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            session?.messages.map((msg) => (
              <article key={msg.id} className={msg.role === 'user' ? 'flex justify-end' : 'space-y-3'}>
                {msg.role === 'user' ? (
                  <div className="max-w-[82%] whitespace-pre-wrap rounded-[24px] rounded-tr-md bg-[var(--m3-surface-low)] px-5 py-3 text-[15px] leading-relaxed">
                    {msg.content}
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    {msg.content.trim() && (
                      <div className="space-y-3 text-[15px] leading-[1.75] text-[var(--m3-on-surface)] [&_code]:rounded-md [&_code]:bg-[var(--m3-surface-low)] [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:text-[13px] [&_ol]:list-decimal [&_ol]:space-y-1.5 [&_ol]:pl-5 [&_strong]:font-semibold">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                      </div>
                    )}

                    {msg.actionCard && (
                      <div
                        className="gr-v2-card rounded-3xl p-4"
                        style={
                          msg.actionCard.applied
                            ? { borderColor: 'var(--m3-success)' }
                            : { borderColor: 'var(--m3-hairline-strong)' }
                        }
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[14px] font-medium">{msg.actionCard.title}</p>
                            {msg.actionCard.subtitle && (
                              <p className="mt-0.5 text-xs text-[var(--m3-on-surface-variant)]">{msg.actionCard.subtitle}</p>
                            )}
                          </div>
                          {msg.actionCard.applied ? (
                            <span className="gr-v2-nums shrink-0 rounded-[var(--gr-r-xs)] bg-[var(--gr-success-soft)] px-2.5 py-1 text-xs font-medium text-[var(--gr-success)]">
                              {msg.actionCard.appliedVersion ?? '已生效'}
                            </span>
                          ) : msg.actionCard.kind === 'plan_review' ? (
                            <button
                              type="button"
                              onClick={onOpenRoutePreview}
                              className="shrink-0 rounded-[var(--gr-r-md)] bg-[var(--gr-accent)] px-3.5 py-1.5 text-xs font-medium text-[var(--gr-on-accent)] hover:bg-[var(--gr-accent-hover)]"
                            >
                              在路线图上预览差异
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={confirming !== null}
                              onClick={() => void handleConfirmCard(msg.id, msg.actionCard!)}
                              className="shrink-0 rounded-[var(--gr-r-md)] bg-[var(--gr-accent-soft)] px-3.5 py-1.5 text-xs font-medium text-[var(--gr-accent-ink)] transition-opacity disabled:opacity-50"
                            >
                              {confirming === msg.id ? '正在保存…' : '确认保存'}
                            </button>
                          )}
                        </div>
                        {/* 变更明细：确认前让用户看清会写入什么 */}
                        {msg.actionCard.fields.length > 0 && (
                          <dl className="mt-3 space-y-1.5 border-t border-[var(--m3-hairline)] pt-3 text-xs">
                            {msg.actionCard.fields.map((item) => (
                              <div key={item.label} className="flex items-start justify-between gap-4">
                                <dt className="shrink-0 text-[var(--m3-on-surface-muted)]">{item.label}</dt>
                                <dd className="min-w-0 text-right text-[var(--m3-on-surface)]">
                                  {item.before !== undefined && (
                                    <span className="gr-v2-nums mr-1.5 text-[var(--m3-on-surface-muted)] line-through">{item.before}</span>
                                  )}
                                  <span className="gr-v2-nums">{item.after}</span>
                                </dd>
                              </div>
                            ))}
                          </dl>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </article>
            ))
          )}

            {streamingText !== null && (
              <article className="space-y-3" aria-live="polite" data-streaming="true">
                <div className="whitespace-pre-wrap text-[15px] leading-[1.75] text-[var(--m3-on-surface)]">
                  {streamingText}
                  <span aria-hidden className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse rounded-sm bg-[var(--m3-primary)] align-[-2px]" />
                </div>
              </article>
            )}
          {replying && (
            <div role="status" className="flex items-center gap-2 text-[13px] text-[var(--m3-on-surface-variant)]">
              <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--m3-primary)]" />
              规划助手正在思考…
            </div>
          )}
        </div>
      </div>

      {/* Gemini Pill Composer */}
      <div className="shrink-0 px-5 pb-5 pt-2 sm:px-10">
        <div className="mx-auto max-w-[740px] space-y-2">
          {/* 回复没有生成时，用户消息已保留，可以直接重试 */}
          {!replying && !loading && messageCount > 0 && session?.messages[messageCount - 1]?.role === 'user' && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-2.5 text-xs text-[var(--m3-on-surface-variant)]"
              style={{ backgroundColor: 'var(--m3-warning-container)' }}
            >
              <span>上一条消息还没有收到回复。</span>
              <button
                type="button"
                onClick={() => void onRetryReply()}
                className="font-medium text-[var(--m3-on-surface)] hover:underline"
              >
                重新请求回复
              </button>
            </div>
          )}
          {attachedTask && (
            <div className="flex items-center justify-between rounded-full bg-[var(--m3-surface-low)] px-4 py-1.5 text-xs">
              <span className="truncate text-[var(--m3-on-surface-variant)]">
                关联任务：<strong className="font-medium text-[var(--m3-on-surface)]">{attachedTask.title}</strong>
              </span>
              <button type="button" onClick={onClearAttachedTask} aria-label="取消关联任务">
                <X className="h-3.5 w-3.5 text-[var(--m3-on-surface-muted)]" />
              </button>
            </div>
          )}
          <div
            className="flex items-center gap-2 rounded-full bg-[var(--m3-card)] py-2 pl-5 pr-2 transition-shadow focus-within:ring-2 focus-within:ring-[var(--m3-primary)]/25"
            style={{ border: '1px solid var(--m3-hairline)', boxShadow: 'var(--m3-shadow-float)' }}
          >
            <input
              type="text"
              value={draft}
              disabled={loading}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229) {
                  e.preventDefault();
                  void submit();
                }
              }}
              placeholder="问 GoalRoute 规划新目标或调整现有路线…"
              className="w-full bg-transparent py-1.5 text-[15px] text-[var(--m3-on-surface)] placeholder:text-[var(--m3-on-surface-muted)] outline-none disabled:opacity-60"
            />
            <button
              type="button"
              onClick={() => void submit()}
              disabled={!draft.trim() || sending || replying || loading}
              aria-label="发送消息"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--m3-primary)] text-[var(--m3-on-primary)] transition-colors hover:bg-[var(--m3-primary-hover)] disabled:opacity-35"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
