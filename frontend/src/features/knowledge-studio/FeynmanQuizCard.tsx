import {
  AlertCircle,
  BookmarkPlus,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Layers,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { saveDojoQuizToSm2 } from './api';
import type { FeynmanQuizCardProps, FeynmanQuizItem } from './types';

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'] as const;

type SaveMode = 'wrong' | 'all';

interface SavedSummary {
  mode: SaveMode;
  count: number;
}

export function FeynmanQuizCard({
  goalId,
  focusTaskId = null,
  quizItems,
  onCardsSaved,
}: FeynmanQuizCardProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [savingMode, setSavingMode] = useState<SaveMode | null>(null);
  const [savedSummary, setSavedSummary] = useState<SavedSummary | null>(null);

  const unmountedRef = useRef(false);
  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
    };
  }, []);

  const quizSignature = useMemo(
    () => `${goalId}::${quizItems.map((item) => item.quizId).join('|')}`,
    [goalId, quizItems],
  );

  useEffect(() => {
    setCurrentIndex(0);
    setAnswers({});
    setSavingMode(null);
    setSavedSummary(null);
  }, [quizSignature]);

  const safeIndex = quizItems.length > 0 ? Math.min(currentIndex, quizItems.length - 1) : 0;
  const currentItem: FeynmanQuizItem | null = quizItems[safeIndex] ?? null;

  const stats = useMemo(() => {
    let answeredCount = 0;
    let correctCount = 0;
    const wrongItems: FeynmanQuizItem[] = [];

    for (const item of quizItems) {
      const chosen = answers[item.quizId];
      if (chosen !== undefined) {
        answeredCount += 1;
        if (chosen === item.answerIndex) {
          correctCount += 1;
        } else {
          wrongItems.push(item);
        }
      }
    }

    return {
      answeredCount,
      correctCount,
      wrongItems,
    };
  }, [quizItems, answers]);

  const selectedOption = currentItem ? answers[currentItem.quizId] : undefined;
  const isAnswered = selectedOption !== undefined;
  const isCorrect =
    currentItem !== null && isAnswered && selectedOption === currentItem.answerIndex;

  const progressPct =
    quizItems.length > 0 ? Math.round((stats.answeredCount / quizItems.length) * 100) : 0;

  const handleSelectOption = (optionIndex: number) => {
    if (!currentItem || answers[currentItem.quizId] !== undefined) return;
    setAnswers((prev) => ({
      ...prev,
      [currentItem.quizId]: optionIndex,
    }));
  };

  const handleResetQuiz = () => {
    setAnswers({});
    setCurrentIndex(0);
    setSavedSummary(null);
  };

  const handleSaveToSm2 = async (mode: SaveMode) => {
    if (savingMode !== null) return;
    const targetItems = mode === 'wrong' ? stats.wrongItems : quizItems;
    if (targetItems.length === 0) return;

    setSavingMode(mode);
    try {
      const res = await saveDojoQuizToSm2({
        goalId,
        taskId: focusTaskId ?? null,
        cards: targetItems.map((item) => ({
          front: item.front,
          back: item.back,
        })),
      });
      if (unmountedRef.current) return;

      setSavedSummary({ mode, count: res.data.savedCount });
      toast.success(
        mode === 'wrong'
          ? `已将 ${res.data.savedCount} 道错题写入 SM-2 记忆卡`
          : `已将全部 ${res.data.savedCount} 道题目写入 SM-2 记忆卡`,
      );
      onCardsSaved?.(res.data);
    } catch (err) {
      if (unmountedRef.current) return;
      const message = err instanceof Error ? err.message : '写入 SM-2 记忆卡失败，请稍后重试';
      toast.error(message);
    } finally {
      if (!unmountedRef.current) {
        setSavingMode(null);
      }
    }
  };

  if (quizItems.length === 0 || !currentItem) {
    return (
      <section
        aria-label="费曼互动抽查卡"
        className="gr-surface-card rounded-[var(--gr-r-card)] p-5"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--gr-border)',
        }}
      >
        <div className="flex items-center gap-2">
          <ClipboardCheck
            className="h-4 w-4 shrink-0"
            strokeWidth={1.5}
            style={{ color: 'var(--gr-accent-text)' }}
            aria-hidden="true"
          />
          <h2 className="text-[16px] font-semibold" style={{ color: 'var(--gr-ink-1)' }}>
            费曼互动抽查
          </h2>
        </div>
        <p className="mt-3 text-[14.5px] leading-[1.65]" style={{ color: 'var(--gr-ink-2)' }}>
          当前目标暂无抽查题目，点击上方「生成伴学与播客」即可生成配套费曼自测题。
        </p>
      </section>
    );
  }

  const wrongCount = stats.wrongItems.length;
  const allAnswered = stats.answeredCount === quizItems.length;

  return (
    <section
      aria-label="费曼互动抽查卡"
      className="gr-surface-card overflow-hidden rounded-[var(--gr-r-card)]"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--gr-border)',
      }}
    >
      {/* Top Progress Bar & Question Switcher */}
      <div
        className="space-y-3 border-b px-4 py-3.5 sm:px-5"
        style={{ borderColor: 'var(--gr-border)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ClipboardCheck
              className="h-4 w-4 shrink-0"
              strokeWidth={1.5}
              style={{ color: 'var(--gr-accent-text)' }}
              aria-hidden="true"
            />
            <h2
              className="text-[16px] font-semibold leading-[1.35]"
              style={{ color: 'var(--gr-ink-1)' }}
            >
              费曼互动抽查
            </h2>
          </div>

          <span
            className="gr-nums rounded-[6px] border px-2.5 py-0.5 text-[13px] font-semibold tabular-nums"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--gr-border)',
              color: 'var(--gr-ink-1)',
            }}
          >
            第 {safeIndex + 1} / {quizItems.length} 题
          </span>
        </div>

        {/* Question Index Pills + Answered / To-Reinforce Stats */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="题目切换">
            {quizItems.map((item, idx) => {
              const active = idx === safeIndex;
              const chosen = answers[item.quizId];
              const itemAnswered = chosen !== undefined;
              const itemCorrect = itemAnswered && chosen === item.answerIndex;

              let bg = 'var(--bg-elevated)';
              let border = 'var(--gr-border)';
              let color = 'var(--gr-ink-2)';

              if (itemAnswered && itemCorrect) {
                bg = 'var(--gr-emerald-soft)';
                border = 'var(--gr-emerald-border)';
                color = 'var(--gr-emerald)';
              } else if (itemAnswered && !itemCorrect) {
                bg = 'var(--gr-rose-soft)';
                border = 'var(--gr-rose-border)';
                color = 'var(--gr-rose)';
              } else if (active) {
                bg = 'var(--gr-accent-soft)';
                border = 'var(--gr-accent-border)';
                color = 'var(--gr-accent-text)';
              }

              return (
                <button
                  key={item.quizId}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-label={`切换到第 ${idx + 1} 题`}
                  onClick={() => setCurrentIndex(idx)}
                  className="gr-nums inline-flex h-7 min-w-[28px] cursor-pointer items-center justify-center rounded-[6px] border px-2 text-[13px] font-semibold tabular-nums transition-colors"
                  style={{
                    backgroundColor: bg,
                    borderColor: active ? 'var(--gr-accent)' : border,
                    color,
                  }}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>

          <div
            className="gr-nums flex flex-wrap items-center gap-3 text-[13px]"
            style={{ color: 'var(--gr-ink-2)' }}
          >
            <span>
              已答 <strong style={{ color: 'var(--gr-ink-1)' }}>{stats.answeredCount}</strong> /{' '}
              {quizItems.length}
            </span>
            <span style={{ color: 'var(--gr-emerald)' }}>答对 {stats.correctCount}</span>
            <span style={{ color: wrongCount > 0 ? 'var(--gr-rose)' : 'var(--gr-ink-2)' }}>
              待巩固 {wrongCount}
            </span>
          </div>
        </div>

        {/* Thin Completion Track */}
        <div
          className="h-1.5 w-full overflow-hidden rounded-full"
          style={{ backgroundColor: 'var(--bg-elevated)' }}
          aria-hidden="true"
        >
          <div
            className="h-full rounded-full transition-[width] duration-300"
            style={{
              width: `${progressPct}%`,
              backgroundColor: 'var(--gr-accent)',
            }}
          />
        </div>
      </div>

      {/* Question Stem & Options */}
      <div className="space-y-4 px-4 py-4 sm:px-5">
        <p
          className="text-[15px] font-medium leading-[1.65]"
          style={{ color: 'var(--gr-ink-1)' }}
        >
          {currentItem.question}
        </p>

        <div className="space-y-2.5" role="radiogroup" aria-label={`第 ${safeIndex + 1} 题选项`}>
          {currentItem.options.map((optionText, optionIdx) => {
            const letter = OPTION_LETTERS[optionIdx] ?? String(optionIdx + 1);
            const isChosen = selectedOption === optionIdx;
            const isRightAnswer = optionIdx === currentItem.answerIndex;

            let bg = 'var(--bg-elevated)';
            let border = 'var(--gr-border-strong)';
            let badgeBg = 'var(--bg-surface)';
            let badgeColor = 'var(--gr-ink-1)';
            let textColor = 'var(--gr-ink-1)';

            if (isAnswered) {
              if (isRightAnswer) {
                bg = 'var(--gr-emerald-soft)';
                border = 'var(--gr-emerald-border)';
                badgeBg = 'var(--gr-emerald)';
                badgeColor = 'var(--bg-canvas)';
                textColor = 'var(--gr-ink-1)';
              } else if (isChosen) {
                bg = 'var(--gr-rose-soft)';
                border = 'var(--gr-rose-border)';
                badgeBg = 'var(--gr-rose)';
                badgeColor = 'var(--bg-canvas)';
                textColor = 'var(--gr-ink-1)';
              } else {
                bg = 'var(--bg-surface)';
                border = 'var(--gr-border)';
                badgeBg = 'var(--bg-elevated)';
                badgeColor = 'var(--gr-ink-2)';
                textColor = 'var(--gr-ink-2)';
              }
            }

            return (
              <button
                key={`${currentItem.quizId}_opt_${optionIdx}`}
                type="button"
                role="radio"
                aria-checked={isChosen}
                disabled={isAnswered}
                onClick={() => handleSelectOption(optionIdx)}
                className="flex w-full items-start gap-3 rounded-[var(--gr-r-control)] border px-3.5 py-3 text-left transition-colors"
                style={{
                  backgroundColor: bg,
                  borderColor: border,
                  color: textColor,
                  cursor: isAnswered ? 'default' : 'pointer',
                }}
              >
                <span
                  className="gr-nums mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-[13px] font-semibold"
                  style={{
                    backgroundColor: badgeBg,
                    color: badgeColor,
                  }}
                >
                  {letter}
                </span>

                <span className="min-w-0 flex-1 text-[14.5px] leading-[1.6]">{optionText}</span>

                {isAnswered && isRightAnswer ? (
                  <CheckCircle2
                    className="mt-1 h-4 w-4 shrink-0"
                    strokeWidth={1.5}
                    style={{ color: 'var(--gr-emerald)' }}
                    aria-hidden="true"
                  />
                ) : null}

                {isAnswered && isChosen && !isRightAnswer ? (
                  <AlertCircle
                    className="mt-1 h-4 w-4 shrink-0"
                    strokeWidth={1.5}
                    style={{ color: 'var(--gr-rose)' }}
                    aria-hidden="true"
                  />
                ) : null}
              </button>
            );
          })}
        </div>

        {/* Instant Explanation & Corresponding Flashcard Preview */}
        {isAnswered ? (
          <div
            aria-live="polite"
            className="space-y-3 rounded-[var(--gr-r-control)] p-4"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderLeft: `3px solid ${isCorrect ? 'var(--gr-emerald)' : 'var(--gr-rose)'}`,
            }}
          >
            <div className="flex items-center gap-2">
              {isCorrect ? (
                <CheckCircle2
                  className="h-4 w-4 shrink-0"
                  strokeWidth={1.5}
                  style={{ color: 'var(--gr-emerald)' }}
                  aria-hidden="true"
                />
              ) : (
                <AlertCircle
                  className="h-4 w-4 shrink-0"
                  strokeWidth={1.5}
                  style={{ color: 'var(--gr-rose)' }}
                  aria-hidden="true"
                />
              )}
              <span
                className="text-[14.5px] font-semibold"
                style={{ color: isCorrect ? 'var(--gr-emerald)' : 'var(--gr-rose)' }}
              >
                {isCorrect
                  ? '回答正确，概念边界掌握到位'
                  : `答偏了，正确选项为 ${OPTION_LETTERS[currentItem.answerIndex] ?? currentItem.answerIndex + 1}`}
              </span>
            </div>

            <p className="text-[14.5px] leading-[1.65]" style={{ color: 'var(--gr-ink-1)' }}>
              {currentItem.explanation}
            </p>

            {/* Corresponding Flashcard Preview */}
            <div
              className="space-y-1.5 border-t pt-3"
              style={{ borderColor: 'var(--gr-border)' }}
            >
              <div className="flex items-center gap-1.5">
                <Layers
                  className="h-4 w-4 shrink-0"
                  strokeWidth={1.5}
                  style={{ color: 'var(--gr-accent-text)' }}
                  aria-hidden="true"
                />
                <span className="text-[13px] font-semibold" style={{ color: 'var(--gr-ink-2)' }}>
                  对应 SM-2 记忆卡预览
                </span>
              </div>
              <p className="text-[13.5px] leading-[1.6]" style={{ color: 'var(--gr-ink-1)' }}>
                <span className="mr-1.5 font-medium" style={{ color: 'var(--gr-ink-3)' }}>
                  正面：
                </span>
                {currentItem.front}
              </p>
              <p className="text-[13.5px] leading-[1.6]" style={{ color: 'var(--gr-ink-2)' }}>
                <span className="mr-1.5 font-medium" style={{ color: 'var(--gr-ink-3)' }}>
                  背面：
                </span>
                {currentItem.back}
              </p>
            </div>
          </div>
        ) : null}
      </div>

      {/* Bottom Action Bar: Navigation + SM-2 Save Actions */}
      <div
        className="space-y-3.5 border-t px-4 py-3.5 sm:px-5"
        style={{ borderColor: 'var(--gr-border)' }}
      >
        {/* Navigation Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safeIndex === 0}
              onClick={() => setCurrentIndex((idx) => Math.max(0, idx - 1))}
              className="inline-flex items-center gap-1 rounded-[var(--gr-r-control)] border px-3 py-1.5 text-[13.5px] font-medium transition-colors"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--gr-border-strong)',
                color: safeIndex === 0 ? 'var(--gr-ink-3)' : 'var(--gr-ink-1)',
                cursor: safeIndex === 0 ? 'not-allowed' : 'pointer',
              }}
            >
              <ChevronLeft className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              <span>上一题</span>
            </button>

            <button
              type="button"
              disabled={safeIndex >= quizItems.length - 1}
              onClick={() => setCurrentIndex((idx) => Math.min(quizItems.length - 1, idx + 1))}
              className="inline-flex items-center gap-1 rounded-[var(--gr-r-control)] border px-3 py-1.5 text-[13.5px] font-medium transition-colors"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--gr-border-strong)',
                color:
                  safeIndex >= quizItems.length - 1 ? 'var(--gr-ink-3)' : 'var(--gr-ink-1)',
                cursor: safeIndex >= quizItems.length - 1 ? 'not-allowed' : 'pointer',
              }}
            >
              <span>下一题</span>
              <ChevronRight className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleResetQuiz}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--gr-r-control)] border px-3 py-1.5 text-[13.5px] font-medium transition-colors"
            style={{
              backgroundColor: 'transparent',
              borderColor: 'var(--gr-border-strong)',
              color: 'var(--gr-ink-2)',
            }}
          >
            <RotateCcw className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            <span>重测</span>
          </button>
        </div>

        {/* SM-2 Persistence Buttons */}
        <div
          className="space-y-2.5 border-t pt-3.5"
          style={{ borderColor: 'var(--gr-border)' }}
        >
          <div className="flex flex-col gap-2 sm:flex-row">
            {/* Save Wrong Answers Button (High-Contrast Friendly Hint When 0 Wrong) */}
            <button
              type="button"
              disabled={wrongCount === 0 || savingMode !== null}
              onClick={() => void handleSaveToSm2('wrong')}
              className="gr-nums inline-flex flex-1 items-center justify-center gap-1.5 rounded-[var(--gr-r-control)] border px-3 py-2 text-[13.5px] font-medium transition-colors"
              style={
                wrongCount > 0
                  ? {
                      backgroundColor: 'var(--gr-rose-soft)',
                      borderColor: 'var(--gr-rose-border)',
                      color: 'var(--gr-rose)',
                      cursor: savingMode !== null ? 'wait' : 'pointer',
                    }
                  : {
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--gr-border-strong)',
                      color: 'var(--gr-ink-2)',
                      cursor: 'not-allowed',
                    }
              }
            >
              {savingMode === 'wrong' ? (
                <Loader2
                  className="h-4 w-4 shrink-0 animate-spin"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              ) : (
                <BookmarkPlus className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              )}
              <span>
                {savingMode === 'wrong'
                  ? '正在写入错题…'
                  : `将错题写入 SM-2 记忆卡（${wrongCount}）`}
              </span>
            </button>

            {/* Save All Questions Button */}
            <button
              type="button"
              disabled={savingMode !== null}
              onClick={() => void handleSaveToSm2('all')}
              className="gr-nums inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[var(--gr-r-control)] border px-3 py-2 text-[13.5px] font-medium transition-colors"
              style={{
                backgroundColor: 'var(--gr-cta-bg)',
                borderColor: 'var(--gr-cta-bg)',
                color: 'var(--gr-cta-fg)',
                cursor: savingMode !== null ? 'wait' : 'pointer',
              }}
            >
              {savingMode === 'all' ? (
                <Loader2
                  className="h-4 w-4 shrink-0 animate-spin"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              ) : (
                <Layers className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              )}
              <span>
                {savingMode === 'all'
                  ? '正在写入全部题目…'
                  : `将全部题目写入 SM-2 记忆卡（${quizItems.length}）`}
              </span>
            </button>
          </div>

          {/* Friendly Status Hint / Saved Confirmation */}
          {savedSummary ? (
            <div
              role="status"
              aria-live="polite"
              className="gr-nums flex items-center gap-2 rounded-[var(--gr-r-control)] border px-3 py-2 text-[13.5px] font-medium"
              style={{
                backgroundColor: 'var(--gr-emerald-soft)',
                borderColor: 'var(--gr-emerald-border)',
                color: 'var(--gr-emerald)',
              }}
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              <span>
                已成功写入 {savedSummary.count} 张 SM-2 记忆卡（
                {savedSummary.mode === 'wrong' ? '错题定向巩固' : '整组知识归档'}），复习计划已同步更新
              </span>
            </div>
          ) : wrongCount === 0 ? (
            <p className="text-[13px] leading-[1.5]" style={{ color: 'var(--gr-ink-2)' }}>
              {allAnswered
                ? '本轮抽查全部答对，暂无错题；可直接点击右侧按钮将整组题目写入长期防遗忘队列。'
                : '当前暂无错题；作答出现偏差时可定向写入错题，或直接沉淀全部题目。'}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
