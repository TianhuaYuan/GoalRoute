import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import dayjs from 'dayjs';
import {
  ArrowRight,
  BookOpen,
  Brain,
  Calendar,
  CheckCircle2,
  Flame,
  Plus,
  RefreshCw,
  RotateCw,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { toast } from 'sonner';
import {
  formatInterval,
  schedule,
  type ReviewCard,
  type ReviewGrade,
} from '../learning/sm2';
import {
  createReviewCard,
  getDueReviewCards,
  gradeReviewCard,
  type ReviewCardDto,
} from './api';

export interface Sm2ReviewHubProps {
  goalId?: string | null;
}

interface GradeFeedback {
  cardFront: string;
  quality: ReviewGrade;
  qualityLabel: string;
  prevIntervalDays: number;
  nextIntervalDays: number;
  prevEf: number;
  nextEf: number;
  nextDueDate: string;
}

const QUALITY_OPTIONS: ReadonlyArray<{
  quality: ReviewGrade;
  label: string;
  hint: string;
  tone: 'danger' | 'warning' | 'info' | 'success';
}> = [
  { quality: 0, label: '忘了', hint: '完全没有想起', tone: 'danger' },
  { quality: 1, label: '模糊', hint: '见答案才想起', tone: 'danger' },
  { quality: 2, label: '吃力', hint: '勉强回忆易错', tone: 'warning' },
  { quality: 3, label: '困难', hint: '费力但答对了', tone: 'warning' },
  { quality: 4, label: '良好', hint: '略微思考答对', tone: 'info' },
  { quality: 5, label: '轻松', hint: '脱口而出掌握', tone: 'success' },
];

const TONE_STYLES: Record<
  'danger' | 'warning' | 'info' | 'success',
  { bg: string; border: string; fg: string }
> = {
  danger: {
    bg: 'var(--gr-rose-soft)',
    border: 'var(--gr-rose-border)',
    fg: 'var(--gr-rose)',
  },
  warning: {
    bg: 'var(--gr-amber-soft)',
    border: 'var(--gr-amber-border)',
    fg: 'var(--gr-amber)',
  },
  info: {
    bg: 'var(--gr-cyan-soft)',
    border: 'var(--gr-cyan-border)',
    fg: 'var(--gr-accent-ink)',
  },
  success: {
    bg: 'var(--gr-emerald-soft)',
    border: 'var(--gr-emerald-border)',
    fg: 'var(--gr-emerald)',
  },
};

function toSm2Card(card: ReviewCardDto): ReviewCard {
  return {
    id: card.cardId,
    front: card.front,
    back: card.back,
    repetitions: card.repetitions,
    easiness: card.easinessFactor,
    intervalDays: card.intervalDays,
    dueDate: card.dueDate,
    reviews: card.repetitions,
  };
}

function triggerCelebrationConfetti(prefersReducedMotion: boolean | null) {
  if (prefersReducedMotion) return;
  if (typeof window === 'undefined') return;
  const mediaReduce = window.matchMedia?.(
    '(prefers-reduced-motion: reduce)',
  )?.matches;
  if (mediaReduce) return;
  try {
    void confetti({
      particleCount: 56,
      spread: 68,
      origin: { y: 0.65 },
      disableForReducedMotion: true,
    });
  } catch {
    // jsdom 或无 canvas 上下文时静默跳过
  }
}

export function Sm2ReviewHub({ goalId = null }: Sm2ReviewHubProps) {
  const prefersReducedMotion = useReducedMotion();

  const [cards, setCards] = useState<ReviewCardDto[]>([]);
  const [dataSource, setDataSource] = useState<'api' | 'demo'>('demo');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [grading, setGrading] = useState(false);
  const [reviewedCount, setReviewedCount] = useState(0);
  const [sessionScores, setSessionScores] = useState<ReviewGrade[]>([]);
  const [lastFeedback, setLastFeedback] = useState<GradeFeedback | null>(null);

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newFront, setNewFront] = useState('');
  const [newBack, setNewBack] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const unmountedRef = useRef(false);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
    };
  }, []);

  const loadDueCards = useCallback(
    async (isManualRefresh = false) => {
      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setErrorText(null);
      try {
        const res = await getDueReviewCards(goalId);
        if (unmountedRef.current) return;
        setCards(res.data.items ?? []);
        setDataSource(res.source);
        setCurrentIndex(0);
        setFlipped(false);
        setReviewedCount(0);
        setSessionScores([]);
        if (isManualRefresh) {
          toast.success(
            res.source === 'api'
              ? `已刷新实时到期复习卡（共 ${res.data.items?.length ?? 0} 张）`
              : `已刷新本地演示复习卡（共 ${res.data.items?.length ?? 0} 张）`,
          );
        }
      } catch {
        if (unmountedRef.current) return;
        setErrorText('到期复习卡片加载失败，请稍后重试。');
      } finally {
        if (!unmountedRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [goalId],
  );

  useEffect(() => {
    void loadDueCards(false);
  }, [loadDueCards]);

  const currentCard = cards[currentIndex] ?? null;
  const totalCount = cards.length;
  const allCompleted = totalCount > 0 && currentIndex >= totalCount;
  const progressPct =
    totalCount > 0 ? Math.min(100, Math.round((reviewedCount / totalCount) * 100)) : 0;

  const avgScore = useMemo(() => {
    if (sessionScores.length === 0) return '0.0';
    const sum = sessionScores.reduce<number>((acc, s) => acc + s, 0);
    return (sum / sessionScores.length).toFixed(1);
  }, [sessionScores]);

  const intervalPreviews = useMemo(() => {
    if (!currentCard) return {} as Record<ReviewGrade, string>;
    const today = dayjs();
    const sm2Card = toSm2Card(currentCard);
    const result = {} as Record<ReviewGrade, string>;
    for (const opt of QUALITY_OPTIONS) {
      const next = schedule(sm2Card, opt.quality, today);
      result[opt.quality] = formatInterval(next.intervalDays);
    }
    return result;
  }, [currentCard]);

  const handleGrade = useCallback(
    async (quality: ReviewGrade) => {
      if (!currentCard || grading) return;
      setGrading(true);
      const prevIntervalDays = currentCard.intervalDays;
      const prevEf = currentCard.easinessFactor;
      const qualityMeta = QUALITY_OPTIONS.find((q) => q.quality === quality);

      try {
        const res = await gradeReviewCard(currentCard.cardId, quality);
        if (unmountedRef.current) return;
        setDataSource(res.source);
        const graded = res.data;
        const feedback: GradeFeedback = {
          cardFront: currentCard.front,
          quality,
          qualityLabel: qualityMeta?.label ?? String(quality),
          prevIntervalDays,
          nextIntervalDays: graded.intervalDays,
          prevEf,
          nextEf: graded.easinessFactor,
          nextDueDate: graded.nextDueDate,
        };
        setCards((prev) =>
          prev.map((card) =>
            card.cardId === currentCard.cardId
              ? {
                  ...card,
                  easinessFactor: graded.easinessFactor,
                  intervalDays: graded.intervalDays,
                  repetitions: graded.repetitions,
                  dueDate: graded.nextDueDate,
                }
              : card,
          ),
        );
        setLastFeedback(feedback);
        setReviewedCount((n) => n + 1);
        setSessionScores((prev) => [...prev, quality]);
        setFlipped(false);

        const nextIdx = currentIndex + 1;
        setCurrentIndex(nextIdx);

        toast.success(
          `间隔已更新：${formatInterval(prevIntervalDays)} → ${formatInterval(graded.intervalDays)}（下次 ${graded.nextDueDate}）`,
        );

        if (nextIdx >= cards.length) {
          triggerCelebrationConfetti(prefersReducedMotion);
        }
      } catch {
        toast.error('复习评分提交失败，请重试');
      } finally {
        if (!unmountedRef.current) {
          setGrading(false);
        }
      }
    },
    [currentCard, grading, currentIndex, cards.length, prefersReducedMotion],
  );

  const handleCreateCard = async (e: React.FormEvent) => {
    e.preventDefault();
    const front = newFront.trim();
    const back = newBack.trim();
    if (!front || !back) {
      setCreateError('请同时填写正面问题与背面答案解析。');
      return;
    }

    setCreating(true);
    setCreateError(null);
    try {
      const res = await createReviewCard({
        goalId,
        taskId: null,
        front,
        back,
      });
      if (unmountedRef.current) return;
      setDataSource(res.source);
      setCards((prev) => [...prev, res.data]);
      setNewFront('');
      setNewBack('');
      setShowCreateForm(false);
      toast.success('已新增 SM-2 复习卡并加入今日队列');
    } catch {
      setCreateError('创建复习卡失败，请稍后重试。');
    } finally {
      if (!unmountedRef.current) {
        setCreating(false);
      }
    }
  };

  return (
    <section
      aria-label="SM-2 间隔重复防遗忘中心"
      className="flex flex-col gap-4 text-[var(--gr-text)]"
    >
      {/* 顶部进度与操作栏 */}
      <div
        className="rounded-[14px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-4 transition-colors hover:border-[var(--gr-border-strong)]"
        style={{ boxShadow: 'var(--gr-shadow-card)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className="flex h-8 w-8 items-center justify-center rounded-[var(--gr-r-md)] border"
              style={{
                backgroundColor: 'var(--gr-ai-soft)',
                borderColor: 'var(--gr-ai-border)',
                color: 'var(--gr-ai)',
              }}
            >
              <Brain className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[14px] font-semibold tracking-[-0.015em] text-[var(--gr-text)]">
                  SM-2 防遗忘每日复习
                </h3>
                <span
                  className="inline-flex items-center gap-1.5 rounded-[var(--gr-r-full)] border px-2 py-0.5 text-[10.5px] font-medium"
                  style={
                    dataSource === 'api'
                      ? {
                          backgroundColor: 'var(--gr-emerald-soft)',
                          borderColor: 'var(--gr-emerald-border)',
                          color: 'var(--gr-emerald)',
                        }
                      : {
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--gr-border)',
                          color: 'var(--gr-text-secondary)',
                        }
                  }
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{
                      backgroundColor:
                        dataSource === 'api'
                          ? 'var(--gr-emerald)'
                          : 'var(--gr-text-muted)',
                    }}
                    aria-hidden="true"
                  />
                  <span>{dataSource === 'api' ? '实时接口' : '本地演示'}</span>
                </span>
              </div>
              <p className="text-[12px] text-[var(--gr-text-secondary)]">
                SuperMemo SM-2 记忆调度 · 0–5 熟练度动态调整 EF 难度因子与下次间隔
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowCreateForm((v) => !v);
                setCreateError(null);
              }}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--gr-r-md)] border px-3 py-1.5 text-[12.5px] font-medium transition-all active:scale-[0.98]"
              style={{
                backgroundColor: showCreateForm
                  ? 'var(--gr-cyan-soft)'
                  : 'var(--bg-elevated)',
                borderColor: showCreateForm
                  ? 'var(--gr-cyan-border)'
                  : 'var(--gr-border-strong)',
                color: showCreateForm
                  ? 'var(--gr-accent-ink)'
                  : 'var(--gr-text)',
              }}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>新增复习卡</span>
            </button>

            <button
              type="button"
              aria-label="刷新到期复习卡"
              disabled={loading || refreshing}
              onClick={() => void loadDueCards(true)}
              className="inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-[var(--gr-r-md)] border px-2.5 text-[12px] font-medium text-[var(--gr-text-secondary)] transition-all hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--gr-border)',
              }}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${(loading || refreshing) && !prefersReducedMotion ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>刷新</span>
            </button>
          </div>
        </div>

        {/* 进度条 */}
        <div className="mt-3.5 space-y-1.5">
          <div className="flex items-center justify-between text-[12px]">
            <span className="font-medium text-[var(--gr-text-secondary)]">
              今日到期进度
            </span>
            <span className="gr-v2-nums font-medium text-[var(--gr-text)]">
              已完成 {reviewedCount} / {totalCount} 张 · {progressPct}%
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="今日 SM-2 到期复习进度"
            aria-valuenow={progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-2 overflow-hidden rounded-[var(--gr-r-full)] border border-[var(--gr-border)]"
            style={{ backgroundColor: 'var(--bg-elevated)' }}
          >
            <motion.div
              className="h-full rounded-[var(--gr-r-full)]"
              initial={false}
              animate={{ width: `${progressPct}%` }}
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: 0.28, ease: [0.22, 1, 0.36, 1] }
              }
              style={{
                backgroundColor: allCompleted
                  ? 'var(--gr-emerald)'
                  : 'var(--gr-accent)',
              }}
            />
          </div>
        </div>
      </div>

      {/* 内联新增复习卡面板 */}
      <AnimatePresence initial={false}>
        {showCreateForm ? (
          <motion.form
            key="create-review-card-form"
            onSubmit={handleCreateCard}
            initial={
              prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -8 }
            }
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }
            }
            className="rounded-[14px] border border-[var(--gr-cyan-border)] bg-[var(--bg-surface)] p-4"
            style={{ boxShadow: 'var(--gr-shadow-card)' }}
          >
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles
                  className="h-4 w-4 text-[var(--gr-cyan)]"
                  aria-hidden="true"
                />
                <h4 className="text-[13px] font-semibold text-[var(--gr-text)]">
                  新增 SM-2 复习卡片
                </h4>
              </div>
              <button
                type="button"
                aria-label="关闭新增复习卡表单"
                onClick={() => setShowCreateForm(false)}
                className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[var(--gr-r-xs)] text-[var(--gr-text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--gr-text)]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-[12px] font-medium text-[var(--gr-text-secondary)]">
                <span>正面问题</span>
                <textarea
                  rows={3}
                  value={newFront}
                  onChange={(e) => setNewFront(e.target.value)}
                  placeholder="例如：PostgreSQL 事务中为何需要 Advisory Lock 配合 CAS？"
                  className="w-full resize-none rounded-[10px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-[13px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] focus:border-[var(--gr-cyan-border)] focus:outline-none focus:ring-2 focus:ring-[var(--gr-cyan-soft)]"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-[12px] font-medium text-[var(--gr-text-secondary)]">
                <span>背面答案解析</span>
                <textarea
                  rows={3}
                  value={newBack}
                  onChange={(e) => setNewBack(e.target.value)}
                  placeholder="例如：按目标维度串行化并发确认并校对 revision，防止双提交写穿。"
                  className="w-full resize-none rounded-[10px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-[13px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] focus:border-[var(--gr-cyan-border)] focus:outline-none focus:ring-2 focus:ring-[var(--gr-cyan-soft)]"
                />
              </label>
            </div>

            {createError ? (
              <p
                role="alert"
                className="mt-2 text-[12px]"
                style={{ color: 'var(--gr-danger)' }}
              >
                {createError}
              </p>
            ) : null}

            <div className="mt-3 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="cursor-pointer rounded-[var(--gr-r-md)] border px-3 py-1.5 text-[12px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:text-[var(--gr-text)]"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--gr-border)',
                }}
              >
                取消
              </button>
              <button
                type="submit"
                disabled={creating}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--gr-r-md)] px-3.5 py-1.5 text-[12.5px] font-semibold shadow-[var(--gr-shadow-control)] transition-all active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
                style={{
                  backgroundColor: 'var(--gr-accent)',
                  color: 'var(--gr-on-accent)',
                }}
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{creating ? '保存中...' : '保存复习卡'}</span>
              </button>
            </div>
          </motion.form>
        ) : null}
      </AnimatePresence>

      {/* 打分后的下次间隔变化实时反馈条 */}
      <AnimatePresence initial={false}>
        {lastFeedback ? (
          <motion.div
            key={`${lastFeedback.cardFront}-${lastFeedback.nextDueDate}-${reviewedCount}`}
            role="status"
            aria-live="polite"
            initial={
              prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -6 }
            }
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { duration: 0.2, ease: [0.22, 1, 0.36, 1] }
            }
            className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--gr-r-lg)] border px-3.5 py-2.5 text-[12.5px]"
            style={{
              backgroundColor: 'var(--gr-emerald-soft)',
              borderColor: 'var(--gr-emerald-border)',
              color: 'var(--gr-text)',
            }}
          >
            <div className="flex flex-wrap items-center gap-2">
              <CheckCircle2
                className="h-4 w-4 shrink-0"
                style={{ color: 'var(--gr-emerald)' }}
                aria-hidden="true"
              />
              <span className="gr-v2-nums font-medium">
                间隔已更新：{formatInterval(lastFeedback.prevIntervalDays)} →{' '}
                {formatInterval(lastFeedback.nextIntervalDays)} · 下次复习{' '}
                {lastFeedback.nextDueDate} · EF {lastFeedback.prevEf.toFixed(2)}{' '}
                → {lastFeedback.nextEf.toFixed(2)}
              </span>
            </div>
            <span
              className="gr-v2-mono rounded-[var(--gr-r-full)] border px-2 py-0.5 text-[11px] font-medium"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--gr-emerald-border)',
                color: 'var(--gr-emerald)',
              }}
            >
              评分 {lastFeedback.quality} · {lastFeedback.qualityLabel}
            </span>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* 主舞台：错误 / 加载 / 完成欢庆 / 空态 / 卡片复习 */}
      {errorText ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-[var(--gr-r-lg)] border px-4 py-3 text-[13px]"
          style={{
            backgroundColor: 'var(--gr-danger-soft)',
            borderColor: 'var(--gr-danger-border)',
            color: 'var(--gr-danger)',
          }}
        >
          <span>{errorText}</span>
          <button
            type="button"
            onClick={() => void loadDueCards(false)}
            className="cursor-pointer rounded-[var(--gr-r-sm)] border px-2.5 py-1 text-[12px] font-medium"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--gr-danger-border)',
              color: 'var(--gr-text)',
            }}
          >
            重试
          </button>
        </div>
      ) : loading ? (
        <div
          aria-busy="true"
          aria-label="加载到期复习卡"
          className="h-64 animate-pulse rounded-[var(--gr-r-xl)] border"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--gr-border)',
          }}
        />
      ) : totalCount === 0 ? (
        <div
          className="flex flex-col items-center justify-center rounded-[var(--gr-r-xl)] border border-dashed px-6 py-12 text-center"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--gr-border-strong)',
          }}
        >
          <span
            className="flex h-11 w-11 items-center justify-center rounded-[var(--gr-r-lg)] border"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--gr-border)',
              color: 'var(--gr-text-muted)',
            }}
          >
            <BookOpen className="h-5 w-5" aria-hidden="true" />
          </span>
          <p className="mt-3 text-[14px] font-semibold text-[var(--gr-text)]">
            今日暂无到期复习卡片
          </p>
          <p className="mt-1 text-[12.5px] text-[var(--gr-text-secondary)]">
            点击上方「新增复习卡」把关键知识点纳入 SM-2 间隔重复日程。
          </p>
        </div>
      ) : allCompleted ? (
        <motion.div
          initial={
            prefersReducedMotion
              ? { opacity: 1 }
              : { opacity: 0, scale: 0.98 }
          }
          animate={{ opacity: 1, scale: 1 }}
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : { duration: 0.24, ease: [0.22, 1, 0.36, 1] }
          }
          className="flex flex-col items-center justify-center rounded-[var(--gr-r-xl)] border px-6 py-10 text-center"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--gr-emerald-border)',
            boxShadow: 'var(--gr-shadow-card)',
          }}
        >
          <span
            className="flex h-12 w-12 items-center justify-center rounded-[var(--gr-r-xl)] border"
            style={{
              backgroundColor: 'var(--gr-emerald-soft)',
              borderColor: 'var(--gr-emerald-border)',
              color: 'var(--gr-emerald)',
            }}
          >
            <Trophy className="h-6 w-6" aria-hidden="true" />
          </span>
          <h4 className="mt-3.5 text-[16px] font-semibold tracking-[-0.015em] text-[var(--gr-text)]">
            今日到期复习全部完成
          </h4>
          <p className="mt-1 text-[12.5px] text-[var(--gr-text-secondary)]">
            已完成 {reviewedCount} 张记忆卡强化，平均熟练度{' '}
            <span className="gr-v2-nums font-semibold text-[var(--gr-text)]">
              {avgScore} / 5.0
            </span>
            ，所有卡片已按 SM-2 排入下轮复习窗口。
          </p>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => void loadDueCards(true)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--gr-r-md)] border px-3.5 py-2 text-[12.5px] font-medium text-[var(--gr-text)] transition-all hover:bg-[var(--gr-surface-hover)] active:scale-[0.98]"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--gr-border-strong)',
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>重新检查到期卡片</span>
            </button>
            <button
              type="button"
              onClick={() => setShowCreateForm(true)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--gr-r-md)] px-3.5 py-2 text-[12.5px] font-semibold shadow-[var(--gr-shadow-control)] transition-all active:scale-[0.98]"
              style={{
                backgroundColor: 'var(--gr-accent)',
                color: 'var(--gr-on-accent)',
              }}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>再加一张新卡</span>
            </button>
          </div>
        </motion.div>
      ) : currentCard ? (
        <div
          className="rounded-[14px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-5 transition-colors hover:border-[var(--gr-border-strong)]"
          style={{ boxShadow: 'var(--gr-shadow-card)' }}
        >
          {/* 卡片状态指标栏 */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <span className="gr-v2-mono gr-nums text-[11px] font-medium uppercase tracking-[0.05em] text-[var(--gr-text-muted)]">
              CARD {currentIndex + 1} / {totalCount}
            </span>

            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className="gr-v2-nums inline-flex items-center gap-1 rounded-[var(--gr-r-full)] border px-2.5 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--gr-border)',
                  color: 'var(--gr-text-secondary)',
                }}
              >
                <Sparkles className="h-3 w-3 text-[var(--gr-ai)]" aria-hidden="true" />
                <span>EF 难度因子 {currentCard.easinessFactor.toFixed(2)}</span>
              </span>

              <span
                className="gr-v2-nums inline-flex items-center gap-1 rounded-[var(--gr-r-full)] border px-2.5 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--gr-border)',
                  color: 'var(--gr-text-secondary)',
                }}
              >
                <Calendar className="h-3 w-3 text-[var(--gr-cyan)]" aria-hidden="true" />
                <span>当前间隔 {formatInterval(currentCard.intervalDays)}</span>
              </span>

              <span
                className="gr-v2-nums inline-flex items-center gap-1 rounded-[var(--gr-r-full)] border px-2.5 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--gr-border)',
                  color: 'var(--gr-text-secondary)',
                }}
              >
                <Flame className="h-3 w-3 text-[var(--gr-amber)]" aria-hidden="true" />
                <span>连续熟练 {currentCard.repetitions} 次</span>
              </span>
            </div>
          </div>

          {/* 翻卡主舞台 */}
          <AnimatePresence mode="wait" initial={false}>
            {!flipped ? (
              <motion.div
                key={`${currentCard.cardId}-front`}
                initial={
                  prefersReducedMotion
                    ? { opacity: 1 }
                    : { opacity: 0, y: 8, scale: 0.99 }
                }
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, y: -8, scale: 0.99 }
                }
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }
                }
                className="flex min-h-[196px] flex-col items-center justify-between rounded-[var(--gr-r-lg)] border p-6 text-center"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--gr-border-strong)',
                }}
              >
                <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--gr-text-secondary)]">
                  正面问题 · 先主动回忆
                </span>

                <p className="my-5 max-w-2xl whitespace-pre-wrap text-[17px] font-semibold leading-[1.6] tracking-[-0.015em] text-[var(--gr-text)]">
                  {currentCard.front}
                </p>

                <button
                  type="button"
                  onClick={() => setFlipped(true)}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-[var(--gr-r-md)] px-4 py-2 text-[13px] font-semibold transition-all hover:opacity-95 active:scale-[0.98]"
                  style={{
                    backgroundColor: 'var(--gr-accent)',
                    color: 'var(--gr-on-accent)',
                    boxShadow: 'var(--gr-shadow-control)',
                  }}
                >
                  <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>翻转查看答案</span>
                </button>
              </motion.div>
            ) : (
              <motion.div
                key={`${currentCard.cardId}-back`}
                initial={
                  prefersReducedMotion
                    ? { opacity: 1 }
                    : { opacity: 0, y: 8, scale: 0.99 }
                }
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, y: -8, scale: 0.99 }
                }
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }
                }
                className="flex min-h-[196px] flex-col justify-between rounded-[var(--gr-r-lg)] border p-5"
                style={{
                  backgroundColor: 'var(--gr-cyan-soft)',
                  borderColor: 'var(--gr-cyan-border)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="text-[11px] font-semibold uppercase tracking-[0.06em]"
                    style={{ color: 'var(--gr-accent-ink)' }}
                  >
                    背面答案解析
                  </span>
                  <button
                    type="button"
                    onClick={() => setFlipped(false)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--gr-r-xs)] border px-2 py-0.5 text-[11px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:text-[var(--gr-text)]"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--gr-border-strong)',
                    }}
                  >
                    <RotateCw className="h-3 w-3" aria-hidden="true" />
                    <span>翻回正面</span>
                  </button>
                </div>

                <div
                  className="mt-3 rounded-[var(--gr-r-md)] border px-3 py-2 text-[12.5px] text-[var(--gr-text-secondary)]"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--gr-border)',
                  }}
                >
                  <span className="font-medium text-[var(--gr-text)]">
                    原问题：
                  </span>
                  {currentCard.front}
                </div>

                <p className="mt-3.5 whitespace-pre-wrap text-[14.5px] leading-[1.7] text-[var(--gr-text)]">
                  {currentCard.back}
                </p>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 0-5 六档熟练度评分 */}
          <div className="mt-4">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-[var(--gr-text)]">
                0–5 熟练度打分
              </span>
              <span className="text-[11.5px] text-[var(--gr-text-secondary)]">
                {flipped
                  ? '点击对应档位提交评分并立即更新下次复习间隔'
                  : '先点击「翻转查看答案」核对解析后进行打分'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {QUALITY_OPTIONS.map((opt) => {
                const tone = TONE_STYLES[opt.tone];
                const nextIntervalLabel =
                  intervalPreviews[opt.quality] ?? '1 天';
                const isDisabled = !flipped || grading;

                return (
                  <button
                    key={opt.quality}
                    type="button"
                    disabled={isDisabled}
                    onClick={() => void handleGrade(opt.quality)}
                    aria-label={`${opt.quality} ${opt.label}，下次间隔 ${nextIntervalLabel}`}
                    className={`group flex flex-col items-start gap-1 rounded-[10px] border p-2.5 text-left transition-all duration-150 ${
                      isDisabled
                        ? 'cursor-not-allowed'
                        : 'cursor-pointer hover:-translate-y-0.5 active:scale-[0.98]'
                    }`}
                    style={{
                      backgroundColor: flipped
                        ? tone.bg
                        : 'var(--gr-disabled-bg)',
                      borderColor: flipped
                        ? tone.border
                        : 'var(--gr-disabled-border)',
                      boxShadow: flipped ? 'var(--gr-shadow-card)' : 'none',
                    }}
                  >
                    <div className="flex w-full items-center justify-between gap-1">
                      <span
                        className="gr-v2-mono gr-nums inline-flex h-5 w-5 items-center justify-center rounded-[6px] border text-[11.5px] font-bold"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: flipped
                            ? tone.border
                            : 'var(--gr-border)',
                          color: flipped ? tone.fg : 'var(--gr-disabled-fg)',
                        }}
                      >
                        {opt.quality}
                      </span>
                      <span
                        className="text-[12.5px] font-semibold"
                        style={{
                          color: flipped ? tone.fg : 'var(--gr-disabled-fg)',
                        }}
                      >
                        {opt.label}
                      </span>
                    </div>

                    <span
                      className="text-[10.5px] leading-tight"
                      style={{
                        color: flipped
                          ? 'var(--gr-text-secondary)'
                          : 'var(--gr-disabled-fg)',
                      }}
                    >
                      {opt.hint}
                    </span>

                    <span
                      className="gr-v2-nums mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium"
                      style={{
                        color: flipped
                          ? 'var(--gr-text-secondary)'
                          : 'var(--gr-disabled-fg)',
                      }}
                    >
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
                      <span>{nextIntervalLabel}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
