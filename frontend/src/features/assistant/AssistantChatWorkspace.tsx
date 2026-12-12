import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowUp, X } from 'lucide-react';
import type {
  V2ChatSession,
  V2GoalSummary,
  V2InlineActionCard,
  V2TaskItem,
} from '../workspace/v2DemoData';

interface AssistantChatWorkspaceProps {
  session: V2ChatSession;
  sessions: V2ChatSession[];
  goals: V2GoalSummary[];
  attachedTask: V2TaskItem | null;
  onSelectSession: (sessionId: string) => void;
  onClearAttachedTask: () => void;
  onSendMessage: (content: string) => void;
  onConfirmInlineAction: (messageId: string, card: V2InlineActionCard) => void;
  onOpenRoutePreview: () => void;
}

const EMPTY_STARTERS = [
  '帮我从零规划一条 3 个月技术学习路线',
  '本周只能投入 200 分钟，帮我重排受阻站点',
  '复盘最近两周的执行偏差并给出调整建议',
];

export function AssistantChatWorkspace({
  session,
  sessions,
  goals,
  attachedTask,
  onSelectSession,
  onClearAttachedTask,
  onSendMessage,
  onConfirmInlineAction,
  onOpenRoutePreview,
}: AssistantChatWorkspaceProps) {
  const [draft, setDraft] = useState('');
  const boundGoal = goals.find((g) => g.id === session.goalId) ?? null;

  const submit = () => {
    const clean = draft.trim();
    if (!clean) return;
    onSendMessage(clean);
    setDraft('');
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--m3-bg)] text-[var(--m3-on-surface)]">
      {/* Clean Gemini Stream */}
      <div className="gr-v2-scroll flex-1 overflow-y-auto px-5 py-7 sm:px-10">
        <div className="mx-auto max-w-[740px] space-y-6">
          {/* Lightweight Session Switcher so New Plan never loses prior conversations */}
          {sessions.length > 1 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {sessions.slice(0, 4).map((item) => {
                const active = item.id === session.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectSession(item.id)}
                    title={item.title}
                    className="max-w-[220px] shrink-0 truncate rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors"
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

          {session.messages.length === 0 ? (
            <div className="space-y-8 py-16">
              <div>
                <h1 className="text-[32px] font-medium tracking-[-0.02em] text-[var(--m3-primary)]">
                  你好，Tianhua
                </h1>
                <p className="mt-2 text-[22px] font-normal text-[var(--m3-on-surface-muted)]">
                  今天想规划哪条目标路线？
                </p>
              </div>
              <div className="flex flex-wrap gap-2.5">
                {EMPTY_STARTERS.map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    onClick={() => onSendMessage(starter)}
                    className="rounded-2xl bg-[var(--m3-surface-low)] px-4 py-3 text-left text-[13.5px] text-[var(--m3-on-surface)] transition-colors hover:bg-[var(--m3-surface-container)]"
                  >
                    {starter}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            session.messages.map((msg) => (
              <article key={msg.id} className={msg.role === 'user' ? 'flex justify-end' : 'space-y-3'}>
                {msg.role === 'user' ? (
                  <div className="max-w-[82%] rounded-[24px] rounded-tr-md bg-[var(--m3-surface-low)] px-5 py-3 text-[15px] leading-relaxed">
                    {msg.content}
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    <div className="space-y-3 text-[15px] leading-[1.75] text-[var(--m3-on-surface)] [&_code]:rounded-md [&_code]:bg-[var(--m3-surface-low)] [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:text-[13px] [&_ol]:list-decimal [&_ol]:space-y-1.5 [&_ol]:pl-5 [&_strong]:font-semibold">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                    </div>

                    {msg.actionCard && (
                      <div className="gr-v2-card rounded-3xl p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-[14px] font-medium">{msg.actionCard.title}</p>
                            <p className="mt-0.5 text-xs text-[var(--m3-on-surface-variant)]">
                              {msg.actionCard.subtitle}
                            </p>
                          </div>
                          {msg.actionCard.applied ? (
                            <span className="gr-v2-nums rounded-full bg-[var(--m3-success-container)] px-3 py-1 text-xs font-medium text-[var(--m3-success)]">
                              已写入 {msg.actionCard.appliedVersion ?? ''}
                            </span>
                          ) : msg.actionCard.kind === 'plan_review' ? (
                            <button
                              type="button"
                              onClick={onOpenRoutePreview}
                              className="rounded-full bg-[var(--m3-primary)] px-4 py-1.5 text-xs font-medium text-[var(--m3-on-primary)] hover:bg-[var(--m3-primary-hover)]"
                            >
                              在路线图上预览差异
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onConfirmInlineAction(msg.id, msg.actionCard!)}
                              className="rounded-full bg-[var(--m3-primary-container)] px-4 py-1.5 text-xs font-medium text-[var(--m3-on-primary-container)]"
                            >
                              确认保存
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </article>
            ))
          )}
        </div>
      </div>

      {/* Gemini Pill Composer */}
      <div className="shrink-0 px-5 pb-5 pt-2 sm:px-10">
        <div className="mx-auto max-w-[740px]">
          {attachedTask && (
            <div className="mb-2 flex items-center justify-between rounded-full bg-[var(--m3-surface-low)] px-4 py-1.5 text-xs">
              <span className="truncate text-[var(--m3-on-surface-variant)]">
                关联站点：<strong className="font-medium text-[var(--m3-on-surface)]">{attachedTask.title}</strong>
              </span>
              <button type="button" onClick={onClearAttachedTask} aria-label="取消关联站点">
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
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  submit();
                }
              }}
              placeholder="问 GoalRoute 规划新目标或调整现有路线…"
              className="w-full bg-transparent py-1.5 text-[15px] text-[var(--m3-on-surface)] placeholder:text-[var(--m3-on-surface-muted)] outline-none"
            />
            <button
              type="button"
              onClick={submit}
              disabled={!draft.trim()}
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
