import {
  AlertCircle,
  CheckCircle2,
  FileText,
  Layers,
  ListChecks,
  Loader2,
  Sparkles,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useState, type FormEvent } from 'react';
import { cn } from '../../lib/utils';
import { ChinaConnectorApiError, clipWebContent } from './api';
import type { UrlClipMode, UrlClipResponse, WebClipperCardProps } from './types';

const CLIP_MODES: ReadonlyArray<{
  id: UrlClipMode;
  label: string;
  actionLabel: string;
  commitLabel: string;
}> = [
  {
    id: 'goal_draft',
    label: '拆解行动计划',
    actionLabel: '提炼行动计划',
    commitLabel: '一键写入行动目标',
  },
  {
    id: 'flashcards',
    label: '提炼 SM-2 记忆卡',
    actionLabel: '提炼 SM-2 记忆卡',
    commitLabel: '一键存入 SM-2 记忆卡',
  },
];

export function WebClipperCard({
  goalId,
  onDataCommitted,
  className,
}: WebClipperCardProps) {
  const prefersReducedMotion = useReducedMotion();
  const [mode, setMode] = useState<UrlClipMode>('goal_draft');
  const [url, setUrl] = useState('');
  const [rawText, setRawText] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [result, setResult] = useState<UrlClipResponse | null>(null);
  const [committedMessage, setCommittedMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const activeModeMeta = CLIP_MODES.find((item) => item.id === mode) ?? CLIP_MODES[0];

  function handleModeChange(nextMode: UrlClipMode) {
    setMode(nextMode);
    setErrorMessage(null);
    setCommittedMessage(null);
  }

  async function handleExtract(event: FormEvent) {
    event.preventDefault();
    const cleanedUrl = url.trim();
    const cleanedText = rawText.trim();
    if (!cleanedUrl && !cleanedText) {
      setErrorMessage('请粘贴公开网页链接，或直接粘贴一段文章正文后再提炼。');
      return;
    }

    setExtracting(true);
    setErrorMessage(null);
    setCommittedMessage(null);
    try {
      const response = await clipWebContent({
        url: cleanedUrl || undefined,
        rawText: cleanedText || undefined,
        mode,
        goalId: null,
      });
      setResult(response);
      if (response.savedCount > 0) {
        const msg = `已自动写入 ${response.savedCount} 张 SM-2 记忆卡到复习队列。`;
        setCommittedMessage(msg);
        onDataCommitted?.(mode, response);
      }
    } catch (error) {
      setErrorMessage(
        error instanceof ChinaConnectorApiError
          ? error.message
          : '网页内容提炼未能完成，请检查链接或改为粘贴正文重试。',
      );
    } finally {
      setExtracting(false);
    }
  }

  async function handleCommit() {
    if (!result) return;

    setCommitting(true);
    setErrorMessage(null);
    try {
      const response = await clipWebContent({
        url: url.trim() || result.sourceUrl || undefined,
        rawText: rawText.trim() || result.summary || undefined,
        mode: result.mode,
        goalId: goalId ?? result.goalId ?? (result.mode === 'flashcards' ? 'default-study-goal' : null),
        createGoal: result.mode === 'goal_draft',
      });
      setResult((prev) => ({
        ...(prev ?? response),
        ...response,
        actionSteps:
          response.actionSteps.length > 0 ? response.actionSteps : (prev?.actionSteps ?? []),
        flashcards:
          response.flashcards.length > 0 ? response.flashcards : (prev?.flashcards ?? []),
      }));
      const writtenCards = response.savedCount || response.flashcards.length || result.flashcards.length;
      setCommittedMessage(
        result.mode === 'flashcards'
          ? `已存入 ${writtenCards} 张 SM-2 记忆卡，已加入今日防遗忘复习队列。`
          : `已写入行动目标「${response.title || result.title}」，全站进度已同步刷新。`,
      );
      onDataCommitted?.(result.mode, response);
    } catch (error) {
      setErrorMessage(
        error instanceof ChinaConnectorApiError
          ? error.message
          : '写入未能完成，请稍后重试。',
      );
    } finally {
      setCommitting(false);
    }
  }

  return (
    <article
      className={cn(
        'rounded-[var(--gr-r-card)] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-6 shadow-[var(--gr-shadow-card)] transition-colors hover:border-[var(--gr-border-strong)]',
        className,
      )}
      aria-label="网页文章与笔记剪藏"
    >
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3.5">
          <span
            className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] text-[var(--gr-ink-1)]"
            aria-hidden="true"
          >
            <FileText className="h-4 w-4" strokeWidth={1.5} />
          </span>
          <div className="min-w-0 space-y-1">
            <h2 className="text-[18px] leading-[1.35] font-semibold tracking-[-0.015em] text-[var(--gr-ink-1)]">
              网页文章与笔记剪藏
            </h2>
            <p className="text-[14.5px] leading-[1.65] text-[var(--gr-ink-2)]">
              贴入网址或文章正文，快速拆出行动步骤或提炼 SM-2 复习记忆卡。
            </p>
          </div>
        </div>
      </header>

      <div className="mt-5 space-y-4">
        <div
          role="tablist"
          aria-label="剪藏提炼模式"
          className="inline-flex h-10 max-w-full items-center gap-1 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-1"
        >
          {CLIP_MODES.map((item) => {
            const active = mode === item.id;
            const Icon = item.id === 'goal_draft' ? ListChecks : Layers;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleModeChange(item.id)}
                className={cn(
                  'relative inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[6px] px-3.5 text-[13.5px] font-medium transition-colors',
                  active
                    ? 'text-[var(--gr-ink-1)]'
                    : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]',
                )}
              >
                {active && (
                  <motion.span
                    layoutId="china-clipper-mode-pill"
                    transition={
                      prefersReducedMotion
                        ? { duration: 0.01 }
                        : { type: 'spring', bounce: 0.16, duration: 0.32 }
                    }
                    className="absolute inset-0 rounded-[6px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] shadow-[var(--gr-shadow-control)]"
                  />
                )}
                <span className="relative z-10 inline-flex items-center gap-1.5">
                  <Icon className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                  <span>{item.label}</span>
                </span>
              </button>
            );
          })}
        </div>

        <form onSubmit={handleExtract} className="space-y-3">
          <input
            type="text"
            inputMode="url"
            aria-label="网页文章网址"
            value={url}
            onChange={(event) => {
              setUrl(event.target.value);
              if (errorMessage) setErrorMessage(null);
            }}
            placeholder="输入公开文章网址（例如 https://...），选填"
            className="h-10 w-full rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-3.5 text-[14.5px] text-[var(--gr-ink-1)] placeholder:text-[var(--gr-ink-3)] transition-colors focus:border-[var(--gr-border-strong)] focus:outline-none"
          />

          <textarea
            rows={4}
            aria-label="文章正文或笔记内容"
            value={rawText}
            onChange={(event) => {
              setRawText(event.target.value);
              if (errorMessage) setErrorMessage(null);
            }}
            placeholder="或直接粘贴文章正文、技术教程要点、课程讲义片段…"
            className="w-full resize-y rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-[14.5px] leading-[1.65] text-[var(--gr-ink-1)] placeholder:text-[var(--gr-ink-3)] transition-colors focus:border-[var(--gr-border-strong)] focus:outline-none"
          />

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-[13px] text-[var(--gr-ink-3)]">
              网址与正文任填一项即可；支持长文自动浓缩要点。
            </span>
            <button
              type="submit"
              disabled={extracting || committing}
              className={cn(
                'inline-flex h-10 cursor-pointer items-center gap-2 rounded-[var(--gr-r-control)] border px-4 text-[14.5px] font-medium transition-colors',
                extracting || committing
                  ? 'cursor-not-allowed border-[var(--gr-border)] bg-[var(--bg-elevated)] text-[var(--gr-ink-2)]'
                  : 'border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] text-[var(--gr-ink-1)] hover:bg-[var(--gr-surface-hover)]',
              )}
            >
              {extracting ? (
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Sparkles className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              )}
              <span>{extracting ? '正在提炼内容…' : activeModeMeta.actionLabel}</span>
            </button>
          </div>
        </form>

        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-[var(--gr-r-control)] border border-[var(--gr-danger-border)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-[13.5px] leading-[1.6] text-[var(--gr-ink-1)]"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gr-danger)]"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <span>{errorMessage}</span>
          </div>
        )}

        {result && (
          <div
            className="space-y-4 border-t border-[var(--gr-border)] pt-5"
            data-testid="web-clipper-result"
          >
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[16px] leading-[1.4] font-semibold text-[var(--gr-ink-1)]">
                  {result.title}
                </h3>
                <span className="text-[13px] font-medium text-[var(--gr-ink-3)]">
                  {result.mode === 'flashcards' ? 'SM-2 复习卡草案' : '行动计划草案'}
                </span>
              </div>
              {result.summary && (
                <p className="text-[14.5px] leading-[1.65] text-[var(--gr-ink-2)]">
                  {result.summary}
                </p>
              )}
            </div>

            {result.mode === 'goal_draft' && result.actionSteps.length > 0 && (
              <ol className="divide-y divide-[var(--gr-border)]" data-testid="clipper-action-steps">
                {result.actionSteps.map((step, index) => (
                  <li
                    key={step.id}
                    className="flex flex-wrap items-baseline justify-between gap-2 py-2.5 first:pt-1 last:pb-1"
                  >
                    <div className="flex items-baseline gap-2.5">
                      <span className="font-mono text-[13px] text-[var(--gr-ink-3)] tabular-nums">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <span className="text-[14.5px] text-[var(--gr-ink-1)]">{step.title}</span>
                    </div>
                    <span className="font-mono text-[13px] text-[var(--gr-ink-2)] tabular-nums">
                      {step.estimatedMinutes} 分钟
                    </span>
                  </li>
                ))}
              </ol>
            )}

            {result.mode === 'flashcards' && result.flashcards.length > 0 && (
              <ul className="divide-y divide-[var(--gr-border)]" data-testid="clipper-flashcards">
                {result.flashcards.map((card, index) => (
                  <li key={card.id} className="space-y-1.5 py-3 first:pt-1 last:pb-1">
                    <div className="flex items-baseline gap-2">
                      <span className="font-mono text-[13px] font-medium text-[var(--gr-accent-text)] tabular-nums">
                        问 {index + 1}
                      </span>
                      <p className="text-[14.5px] font-medium text-[var(--gr-ink-1)]">
                        {card.front}
                      </p>
                    </div>
                    <div className="flex items-baseline gap-2">
                      <span className="font-mono text-[13px] font-medium text-[var(--gr-ink-3)]">
                        答
                      </span>
                      <p className="text-[14px] leading-[1.65] text-[var(--gr-ink-2)]">
                        {card.back}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {committedMessage ? (
              <div
                role="status"
                data-testid="clipper-committed-banner"
                className="flex items-center gap-2.5 rounded-[var(--gr-r-control)] border border-[var(--gr-emerald-border)] bg-[var(--gr-emerald-soft)] px-4 py-3 text-[14px] text-[var(--gr-ink-1)]"
              >
                <CheckCircle2
                  className="h-4 w-4 shrink-0 text-[var(--gr-emerald)]"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span>{committedMessage}</span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="text-[13px] text-[var(--gr-ink-3)] tabular-nums">
                  {result.mode === 'flashcards'
                    ? `共提炼 ${result.flashcards.length} 张记忆卡`
                    : `共拆出 ${result.actionSteps.length} 项行动步骤`}
                </span>
                <button
                  type="button"
                  disabled={committing || extracting}
                  onClick={handleCommit}
                  className={cn(
                    'inline-flex h-10 cursor-pointer items-center gap-2 rounded-[var(--gr-r-control)] px-4 text-[14.5px] font-medium transition-colors',
                    committing || extracting
                      ? 'cursor-not-allowed border border-[var(--gr-border)] bg-[var(--bg-elevated)] text-[var(--gr-ink-2)]'
                      : 'bg-[var(--gr-cta-bg)] text-[var(--gr-cta-fg)] hover:bg-[var(--gr-cta-bg-hover)]',
                  )}
                >
                  {committing ? (
                    <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                  )}
                  <span>
                    {committing
                      ? '正在写入…'
                      : result.mode === 'flashcards'
                        ? '一键存入 SM-2 记忆卡'
                        : '一键写入行动目标'}
                  </span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
