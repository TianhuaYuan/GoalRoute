import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowUp, ChevronDown, ChevronRight, PanelRight, X } from 'lucide-react';
import type {
  V2ChatSession,
  V2GoalSummary,
  V2InlineActionCard,
  V2TaskItem,
} from '../workspace/v2DemoData';

interface AssistantChatWorkspaceProps {
  session: V2ChatSession;
  goals: V2GoalSummary[];
  attachedTask: V2TaskItem | null;
  canvasOpen: boolean;
  onClearAttachedTask: () => void;
  onBindGoal: (goalId: string | null) => void;
  onSendMessage: (content: string) => void;
  onConfirmInlineAction: (messageId: string, card: V2InlineActionCard) => void;
  onOpenProposalCanvas: (proposalId: string) => void;
  onToggleCanvas: () => void;
}

export function AssistantChatWorkspace({
  session,
  goals,
  attachedTask,
  canvasOpen,
  onClearAttachedTask,
  onBindGoal,
  onSendMessage,
  onConfirmInlineAction,
  onOpenProposalCanvas,
  onToggleCanvas,
}: AssistantChatWorkspaceProps) {
  const [draft, setDraft] = useState('');
  const [goalMenuOpen, setGoalMenuOpen] = useState(false);
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});
  const boundGoal = goals.find((g) => g.id === session.goalId) ?? null;

  const submit = () => {
    const clean = draft.trim();
    if (!clean) return;
    onSendMessage(clean);
    setDraft('');
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--v2-bg-canvas)]">
      {/* Whisper-quiet borderless header */}
      <div className="relative flex h-[50px] shrink-0 items-center justify-between gap-3 px-4 sm:px-7">
        <div className="relative min-w-0">
          <button
            type="button"
            onClick={() => setGoalMenuOpen((v) => !v)}
            className="inline-flex max-w-[260px] items-center gap-1.5 rounded-lg px-2 py-1 text-[13.5px] font-medium text-[var(--v2-text-primary)] transition-colors hover:bg-[var(--v2-bg-subtle)] sm:max-w-[380px]"
          >
            <span className="truncate">{boundGoal ? boundGoal.title : '全部目标'}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--v2-text-muted)]" />
          </button>

          {goalMenuOpen && (
            <>
              <button
                type="button"
                aria-label="关闭目标切换菜单"
                onClick={() => setGoalMenuOpen(false)}
                className="fixed inset-0 z-20 cursor-default"
              />
              <div
                className="absolute left-0 top-10 z-30 w-72 rounded-xl bg-[var(--v2-bg-surface)] p-1.5"
                style={{ boxShadow: 'var(--v2-shadow-popover)' }}
              >
                <button
                  type="button"
                  onClick={() => {
                    onBindGoal(null);
                    setGoalMenuOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition-colors hover:bg-[var(--v2-bg-subtle)]"
                  style={{ color: session.goalId === null ? 'var(--v2-accent)' : 'var(--v2-text-primary)' }}
                >
                  <span>全部目标（跨目标只读观察）</span>
                </button>
                {goals.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => {
                      onBindGoal(g.id);
                      setGoalMenuOpen(false);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs transition-colors hover:bg-[var(--v2-bg-subtle)]"
                    style={{ color: session.goalId === g.id ? 'var(--v2-accent)' : 'var(--v2-text-primary)' }}
                  >
                    <span className="truncate">{g.title}</span>
                    <span className="gr-v2-nums shrink-0 text-[11px] text-[var(--v2-text-muted)]">{g.sourceVersion}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleCanvas}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-[var(--v2-text-secondary)] transition-colors hover:bg-[var(--v2-bg-subtle)] hover:text-[var(--v2-text-primary)]"
        >
          <PanelRight className="h-3.5 w-3.5" />
          <span>{canvasOpen ? '隐藏画布' : '方案画布'}</span>
        </button>
      </div>

      {/* Centered Claude Editorial Reading Column */}
      <div className="gr-v2-scroll flex-1 overflow-y-auto px-4 pb-6 pt-4 sm:px-8">
        <div className="mx-auto max-w-[680px] space-y-7">
          {session.messages.length === 0 ? (
            <div className="py-20 text-center">
              <h1 className="gr-v2-serif text-[30px] font-normal tracking-tight text-[var(--v2-text-primary)]">
                今天准备推进什么？
              </h1>
              <p className="mt-2.5 text-[14px] text-[var(--v2-text-secondary)]">
                聊聊当前进度或受阻点，需要调整计划时会在右侧打开可核对方案。
              </p>
            </div>
          ) : (
            session.messages.map((msg) => {
              const traceExpanded = !!expandedTraces[msg.id];
              return (
                <article key={msg.id} className={msg.role === 'user' ? 'flex justify-end' : 'space-y-3.5'}>
                  {msg.role === 'user' ? (
                    <div className="max-w-[82%] rounded-2xl bg-[var(--v2-bg-subtle)] px-4 py-3 text-[15px] leading-[1.65] text-[var(--v2-text-primary)]">
                      {msg.content}
                    </div>
                  ) : (
                    <div className="space-y-3.5">
                      {/* Whisper-quiet collapsible reference trace (NO sparkles, NO pill soup) */}
                      {msg.toolTrace && msg.toolTrace.length > 0 && (
                        <div>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedTraces((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                            }
                            className="inline-flex items-center gap-1 text-xs text-[var(--v2-text-muted)] transition-colors hover:text-[var(--v2-text-secondary)]"
                          >
                            <span>已参考当前计划与近期记录</span>
                            <ChevronRight
                              className={`h-3 w-3 transition-transform ${traceExpanded ? 'rotate-90' : ''}`}
                            />
                          </button>
                          {traceExpanded && (
                            <p className="mt-1 text-xs text-[var(--v2-text-muted)]">
                              {msg.toolTrace.join(' · ')}
                            </p>
                          )}
                        </div>
                      )}

                      {/* Editorial Markdown prose directly on warm paper */}
                      <div className="space-y-3 text-[15.5px] leading-[1.75] text-[var(--v2-text-primary)] [&_code]:rounded [&_code]:bg-[var(--v2-bg-subtle)] [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:text-[13px] [&_ol]:list-decimal [&_ol]:space-y-1.5 [&_ol]:pl-5 [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                      </div>

                      {/* Quiet Inline Action Row — never competes with the Right Canvas primary CTA */}
                      {msg.actionCard && (
                        <div className="rounded-xl border border-[var(--v2-border)] bg-[var(--v2-bg-surface)] px-4 py-3.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[13.5px] font-medium text-[var(--v2-text-primary)]">
                                {msg.actionCard.title}
                              </p>
                              <p className="mt-0.5 text-xs text-[var(--v2-text-secondary)]">
                                {msg.actionCard.subtitle}
                              </p>
                            </div>
                            {msg.actionCard.applied ? (
                              <span className="gr-v2-nums text-xs font-medium text-[var(--v2-success)]">
                                已写入 {msg.actionCard.appliedVersion ?? ''}
                              </span>
                            ) : msg.actionCard.kind === 'plan_review' ? (
                              <button
                                type="button"
                                onClick={() => onOpenProposalCanvas(msg.actionCard!.targetId)}
                                className="rounded-lg border border-[var(--v2-border-strong)] px-3 py-1.5 text-xs font-medium text-[var(--v2-text-primary)] transition-colors hover:bg-[var(--v2-bg-subtle)]"
                              >
                                查看方案 →
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onConfirmInlineAction(msg.id, msg.actionCard!)}
                                className="rounded-lg border border-[var(--v2-border-strong)] px-3 py-1.5 text-xs font-medium text-[var(--v2-text-primary)] transition-colors hover:bg-[var(--v2-bg-subtle)]"
                              >
                                确认保存
                              </button>
                            )}
                          </div>

                          <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 border-t border-[var(--v2-border)] pt-2.5 text-xs text-[var(--v2-text-secondary)]">
                            {msg.actionCard.fields.map((field) => (
                              <span key={field.label}>
                                <span className="text-[var(--v2-text-muted)]">{field.label}：</span>
                                {field.before && (
                                  <span className="mr-1.5 text-[var(--v2-text-muted)] line-through">{field.before}</span>
                                )}
                                <span className="text-[var(--v2-text-primary)]">{field.after}</span>
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      </div>

      {/* Minimal Floating Composer — zero marketing disclaimers or chip walls */}
      <div className="shrink-0 px-4 pb-5 pt-2 sm:px-8">
        <div className="mx-auto max-w-[680px]">
          {attachedTask && (
            <div className="mb-2 flex items-center justify-between gap-2 px-1 text-xs text-[var(--v2-text-secondary)]">
              <span className="truncate">
                关联任务：<strong className="font-medium text-[var(--v2-text-primary)]">{attachedTask.title}</strong>
              </span>
              <button
                type="button"
                onClick={onClearAttachedTask}
                aria-label="取消关联任务"
                className="text-[var(--v2-text-muted)] hover:text-[var(--v2-text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div
            className="flex items-end gap-2 rounded-2xl bg-[var(--v2-bg-surface)] px-4 py-3"
            style={{ boxShadow: 'var(--v2-shadow-composer)' }}
          >
            <textarea
              rows={2}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  submit();
                }
              }}
              placeholder="说说进展、卡点，或让助手起草一份调整方案…"
              className="w-full resize-none bg-transparent text-[14.5px] leading-relaxed text-[var(--v2-text-primary)] placeholder:text-[var(--v2-text-muted)] outline-none"
            />
            <button
              type="button"
              onClick={submit}
              disabled={!draft.trim()}
              aria-label="发送消息"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--v2-accent)] text-[var(--v2-accent-fg)] transition-colors hover:bg-[var(--v2-accent-hover)] disabled:opacity-35"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
