import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronRight,
  FileDiff,
  PanelRightOpen,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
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

const QUICK_PROMPTS = [
  '帮我看看本周哪些任务有逾期风险？',
  '把今天完成的 45 分钟进展记一笔',
  '重新安排这周剩余任务，别超 300 分钟',
];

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
  const boundGoal = goals.find((g) => g.id === session.goalId) ?? null;

  const submit = () => {
    const clean = draft.trim();
    if (!clean) return;
    onSendMessage(clean);
    setDraft('');
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--v2-bg-canvas)]">
      {/* Slim editorial top context bar */}
      <div className="flex h-[52px] shrink-0 items-center justify-between gap-3 border-b border-[var(--v2-border)] px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <Target className="h-4 w-4 shrink-0 text-[var(--v2-accent)]" />
          <label htmlFor="v2-goal-scope" className="sr-only">
            当前对话关联目标
          </label>
          <select
            id="v2-goal-scope"
            value={session.goalId ?? ''}
            onChange={(e) => onBindGoal(e.target.value || null)}
            className="max-w-[240px] truncate rounded-lg bg-transparent py-1 pr-2 text-[13px] font-medium text-[var(--v2-text-primary)] outline-none hover:bg-[var(--v2-bg-subtle)] sm:max-w-[360px]"
          >
            <option value="">通用助手（跨目标只读观察）</option>
            {goals.map((goal) => (
              <option key={goal.id} value={goal.id}>
                {goal.title}
              </option>
            ))}
          </select>
          {boundGoal && (
            <span className="gr-v2-nums hidden rounded-md bg-[var(--v2-bg-subtle)] px-2 py-0.5 text-[11px] text-[var(--v2-text-secondary)] sm:inline">
              {boundGoal.sourceVersion}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleCanvas}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--v2-border)] bg-[var(--v2-bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--v2-text-secondary)] transition-colors hover:border-[var(--v2-border-strong)] hover:text-[var(--v2-text-primary)]"
        >
          <PanelRightOpen className="h-3.5 w-3.5 text-[var(--v2-accent)]" />
          <span>{canvasOpen ? '收起画布' : '打开方案画布'}</span>
        </button>
      </div>

      {/* Centered Claude-style reading stream */}
      <div className="gr-v2-scroll flex-1 overflow-y-auto px-4 py-6 sm:px-6">
        <div className="mx-auto max-w-[740px] space-y-6">
          {session.messages.length === 0 ? (
            <div className="py-16 text-center">
              <h1 className="gr-v2-serif text-3xl font-normal tracking-tight text-[var(--v2-text-primary)]">
                今天想推进哪个目标？
              </h1>
              <p className="mt-2.5 text-sm text-[var(--v2-text-secondary)]">
                我会基于你的真实计划与执行记录给出可核对的建议；所有修改都经你确认后再写入。
              </p>
            </div>
          ) : (
            session.messages.map((msg) => (
              <article key={msg.id} className={msg.role === 'user' ? 'flex justify-end' : 'space-y-3'}>
                {msg.role === 'user' ? (
                  <div className="max-w-[85%] rounded-2xl bg-[var(--v2-bg-subtle)] px-4 py-3 text-[14.5px] leading-relaxed text-[var(--v2-text-primary)]">
                    {msg.content}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {/* Subtle tool-trace chips */}
                    {msg.toolTrace && msg.toolTrace.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-[var(--v2-text-muted)]">
                        <Sparkles className="h-3.5 w-3.5 text-[var(--v2-accent)]" />
                        <span>已调用只读工具：</span>
                        {msg.toolTrace.map((tool) => (
                          <span
                            key={tool}
                            className="rounded-md bg-[var(--v2-bg-subtle)] px-2 py-0.5 text-[var(--v2-text-secondary)]"
                          >
                            {tool}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Assistant prose rendered via Markdown directly on warm paper */}
                    <div className="space-y-2.5 text-[15px] leading-[1.72] text-[var(--v2-text-primary)] [&_code]:rounded [&_code]:bg-[var(--v2-bg-subtle)] [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:text-[13px] [&_ol]:list-decimal [&_ol]:space-y-1 [&_ol]:pl-5 [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                    </div>

                    {/* Inline Structured Confirmation / Plan Review Card */}
                    {msg.actionCard && (
                      <div
                        className="rounded-2xl border border-[var(--v2-border)] bg-[var(--v2-bg-surface)] p-4"
                        style={{ boxShadow: 'var(--v2-shadow-card)' }}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              {msg.actionCard.kind === 'plan_review' ? (
                                <FileDiff className="h-4 w-4 text-[var(--v2-accent)]" />
                              ) : (
                                <CheckCircle2 className="h-4 w-4 text-[var(--v2-accent)]" />
                              )}
                              <h3 className="text-[14px] font-semibold text-[var(--v2-text-primary)]">
                                {msg.actionCard.title}
                              </h3>
                            </div>
                            <p className="mt-1 text-xs text-[var(--v2-text-secondary)]">{msg.actionCard.subtitle}</p>
                          </div>
                          {msg.actionCard.applied && (
                            <span className="gr-v2-nums inline-flex items-center gap-1 rounded-full bg-[var(--v2-success-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--v2-success)]">
                              <Check className="h-3 w-3" />
                              已写入 {msg.actionCard.appliedVersion ?? ''}
                            </span>
                          )}
                        </div>

                        <dl className="mt-3 space-y-1.5 border-t border-[var(--v2-border)] pt-3 text-xs">
                          {msg.actionCard.fields.map((field) => (
                            <div key={field.label} className="flex flex-wrap items-baseline gap-2">
                              <dt className="w-16 shrink-0 text-[var(--v2-text-muted)]">{field.label}</dt>
                              <dd className="flex flex-wrap items-center gap-1.5 text-[var(--v2-text-primary)]">
                                {field.before && (
                                  <span className="text-[var(--v2-text-muted)] line-through">{field.before}</span>
                                )}
                                <span className="font-medium">{field.after}</span>
                              </dd>
                            </div>
                          ))}
                        </dl>

                        {!msg.actionCard.applied && (
                          <div className="mt-3.5 flex items-center justify-end gap-2">
                            {msg.actionCard.kind === 'plan_review' ? (
                              <button
                                type="button"
                                onClick={() => onOpenProposalCanvas(msg.actionCard!.targetId)}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--v2-accent)] px-3.5 py-2 text-xs font-medium text-[var(--v2-accent-fg)] transition-colors hover:bg-[var(--v2-accent-hover)]"
                              >
                                在右侧画布审阅方案
                                <ChevronRight className="h-3.5 w-3.5" />
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onConfirmInlineAction(msg.id, msg.actionCard!)}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--v2-accent)] px-3.5 py-2 text-xs font-medium text-[var(--v2-accent-fg)] transition-colors hover:bg-[var(--v2-accent-hover)]"
                              >
                                <Check className="h-3.5 w-3.5" />
                                确认并保存记录
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </article>
            ))
          )}
        </div>
      </div>

      {/* Bottom Floating Warm Paper Composer */}
      <div className="shrink-0 px-4 pb-4 pt-2 sm:px-6">
        <div className="mx-auto max-w-[740px]">
          {attachedTask && (
            <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-[var(--v2-border)] bg-[var(--v2-bg-subtle)] px-3 py-1.5 text-xs">
              <span className="truncate text-[var(--v2-text-secondary)]">
                关联任务：<strong className="font-medium text-[var(--v2-text-primary)]">{attachedTask.title}</strong>
              </span>
              <button
                type="button"
                onClick={onClearAttachedTask}
                aria-label="取消关联任务"
                className="rounded p-0.5 text-[var(--v2-text-muted)] hover:text-[var(--v2-text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div
            className="rounded-2xl border border-[var(--v2-border-strong)] bg-[var(--v2-bg-surface)] p-3 transition-colors focus-within:border-[var(--v2-accent)]"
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
              placeholder="说说当前进展、受阻点，或让我起草一份阶段调整方案…（Enter 发送，Shift+Enter 换行）"
              className="w-full resize-none bg-transparent text-[14.5px] leading-relaxed text-[var(--v2-text-primary)] placeholder:text-[var(--v2-text-muted)] outline-none"
            />
            <div className="mt-2 flex items-center justify-between gap-2">
              <div className="hidden flex-wrap gap-1.5 sm:flex">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setDraft(q)}
                    className="rounded-lg bg-[var(--v2-bg-subtle)] px-2.5 py-1 text-[11.5px] text-[var(--v2-text-secondary)] transition-colors hover:bg-[var(--v2-bg-hover)] hover:text-[var(--v2-text-primary)]"
                  >
                    {q}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-[var(--v2-text-muted)] sm:hidden">
                Enter 发送 · 确认后落库
              </span>
              <button
                type="button"
                onClick={submit}
                disabled={!draft.trim()}
                aria-label="发送消息"
                className="ml-auto inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--v2-accent)] text-[var(--v2-accent-fg)] transition-colors hover:bg-[var(--v2-accent-hover)] disabled:opacity-45"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
            </div>
          </div>
          <p className="mt-2 text-center text-[11px] text-[var(--v2-text-muted)]">
            智能体仅只读业务状态并提出待审方案，所有写入均需经你确认并由后端校验落库。
          </p>
        </div>
      </div>
    </div>
  );
}
