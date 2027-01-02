// 参考 Professional-X/StudyCoach（README 声明 MIT；仓库只有落地页，无闪卡源码），按其「SM-2 五档评分闪卡 + 翻转动画」描述实现，并按 GoalRoute 适配。
/**
 * SM-2 闪卡复习组件：正面 → 翻面看答案 → 四档评分（忘了 / 困难 / 良好 / 简单），
 * 评分前预览下次复习间隔；空格翻面，数字键 1–4 评分。
 * 适配点：调度逻辑复用 sm2.ts（与后端 sm2.py 同算法）；配色用主题 token；文案中文。
 */
import { Check, RotateCcw } from 'lucide-react';
import dayjs from 'dayjs';
import { useCallback, useEffect, useState } from 'react';
import { emitDataMutated } from '../../shared/events/dataBus';
import { REVIEW_BUTTONS, dueCards, previewInterval, type ReviewCard, type ReviewGrade } from './sm2';

interface FlashcardReviewProps {
  cards: ReviewCard[];
  /** 评分后由调用方持久化新状态（后端 /api 记忆接口或本地存储） */
  onGrade: (cardId: string, grade: ReviewGrade) => void;
  /** 复习完成后的回调 */
  onComplete?: () => void;
  title?: string;
}

export function FlashcardReview({ cards, onGrade, onComplete, title = '闪卡复习' }: FlashcardReviewProps) {
  const [due, setDue] = useState<ReviewCard[]>(() => dueCards(cards, dayjs()));
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [doneCount, setDoneCount] = useState(0);

  const current = due[index] ?? null;
  const finished = due.length === 0 || index >= due.length;

  const grade = useCallback(
    (g: ReviewGrade) => {
      if (!current || !flipped) return;
      onGrade(current.id, g);
      emitDataMutated('flashcard-grade');
      setDoneCount((n) => n + 1);
      setFlipped(false);
      setIndex((i) => i + 1);
      if (index + 1 >= due.length) onComplete?.();
    },
    [current, flipped, onGrade, onComplete, index, due.length],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (finished) return;
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        setFlipped((f) => !f);
        return;
      }
      const n = Number(e.key);
      if (n >= 1 && n <= REVIEW_BUTTONS.length) grade(REVIEW_BUTTONS[n - 1].grade);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [finished, grade]);

  const restart = () => {
    setDue(dueCards(cards, dayjs()));
    setIndex(0);
    setDoneCount(0);
    setFlipped(false);
  };

  return (
    <section className="gr-surface-card rounded-[var(--gr-r-card)] p-5" aria-label={title}>
      <header className="mb-3.5 flex items-center justify-between gap-2">
        <h3 className="text-[15.5px] font-semibold text-[var(--gr-text)]">{title}</h3>
        <span className="gr-v2-nums text-[13px] text-[var(--gr-text-muted)]" aria-live="polite">
          {finished ? doneCount : index + 1} / {due.length}
        </span>
      </header>

      {finished ? (
        <div className="py-6 text-center">
          <div
            className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl"
            style={{ backgroundColor: 'var(--gr-success-soft)', color: 'var(--gr-success)' }}
          >
            <Check className="h-5 w-5" />
          </div>
          <p className="mt-3 text-[15px] font-semibold text-[var(--gr-text)]">
            {doneCount > 0 ? '本轮复习完成' : '暂时没有到期卡片'}
          </p>
          <p className="mt-1.5 text-[13.5px] text-[var(--gr-text-secondary)]">
            {doneCount > 0 ? `共复习 ${doneCount} 张，按 SM-2 间隔安排下次复习。` : '到期后会出现在这里。'}
          </p>
          {doneCount > 0 && (
            <button
              type="button"
              onClick={restart}
              className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] px-3.5 text-[13px] font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--bg-elevated)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              再来一轮
            </button>
          )}
        </div>
      ) : current ? (
        <>
          <div
            role="button"
            tabIndex={0}
            aria-label={flipped ? '点击查看正面' : '点击查看答案'}
            onClick={() => setFlipped((f) => !f)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') setFlipped((f) => !f);
            }}
            className="relative min-h-[188px] cursor-pointer rounded-[var(--gr-r-card)] border p-6 text-center transition-colors"
            style={{
              backgroundColor: flipped ? 'var(--gr-accent-soft)' : 'var(--bg-elevated)',
              borderColor: flipped ? 'var(--gr-accent-border)' : 'var(--gr-border)',
            }}
          >
            <span className="text-[13px] font-semibold text-[var(--gr-text-muted)]">
              {flipped ? '答案' : '问题'}
            </span>
            <p className="mt-3 whitespace-pre-wrap text-[18px] font-semibold leading-relaxed text-[var(--gr-text)]">
              {flipped ? current.back : current.front}
            </p>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {!flipped ? (
              <button
                type="button"
                onClick={() => setFlipped(true)}
                className="h-10 rounded-[var(--gr-r-control)] px-5 text-[14px] font-semibold transition-opacity hover:opacity-90"
                style={{ background: 'var(--gr-cta-bg)', color: 'var(--gr-cta-fg)' }}
              >
                显示答案
              </button>
            ) : (
              REVIEW_BUTTONS.map(({ grade: g, label }, i) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => grade(g)}
                  aria-label={`${label}（下次 ${previewInterval(g, current, dayjs())}后复习）`}
                  className="flex flex-col items-center rounded-[var(--gr-r-control)] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 transition-colors hover:bg-[var(--bg-elevated)]"
                >
                  <span className="text-[13.5px] font-semibold text-[var(--gr-text)]">
                    <span className="gr-v2-nums mr-1 text-[var(--gr-text-muted)]">{i + 1}</span>
                    {label}
                  </span>
                  <span className="gr-v2-nums text-[13px] text-[var(--gr-text-muted)]">
                    {previewInterval(g, current, dayjs())}
                  </span>
                </button>
              ))
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}
