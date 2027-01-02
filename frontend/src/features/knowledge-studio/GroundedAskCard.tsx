import {
  BookmarkPlus,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  FileText,
  Layers,
  Loader2,
  MessageSquareQuote,
  ScrollText,
  SendHorizontal,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { askDojoQuestion, saveDojoQuizToSm2 } from './api';
import type {
  DojoAskResponse,
  DojoCitationType,
  DojoConcept,
  GroundedAskCardProps,
} from './types';

interface AskHistoryRecord {
  id: string;
  round: number;
  question: string;
  response: DojoAskResponse;
  savingCard: boolean;
  savedCard: boolean;
  expanded: boolean;
}

interface CitationTypeMeta {
  label: string;
  color: string;
  softBg: string;
  borderColor: string;
  Icon: typeof ClipboardList;
}

const CITATION_TYPE_META: Record<DojoCitationType, CitationTypeMeta> = {
  task: {
    label: '任务出处',
    color: 'var(--gr-cyan-hover)',
    softBg: 'var(--gr-cyan-soft)',
    borderColor: 'var(--gr-cyan-border)',
    Icon: ClipboardList,
  },
  log: {
    label: '执行日志',
    color: 'var(--gr-amber)',
    softBg: 'var(--gr-amber-soft)',
    borderColor: 'var(--gr-amber-border)',
    Icon: ScrollText,
  },
  source: {
    label: '参考资料',
    color: 'var(--gr-ai-hover)',
    softBg: 'var(--gr-ai-soft)',
    borderColor: 'var(--gr-ai-border)',
    Icon: FileText,
  },
};

function buildQuickSuggestions(concepts: DojoConcept[], goalTitle: string): string[] {
  if (concepts.length === 0) {
    const cleanTitle = goalTitle.trim() || '当前学习目标';
    return [
      `围绕「${cleanTitle}」，最关键的底层前提是什么？`,
      `目前最容易混淆的核心概念边界有哪些？`,
      `哪些实战步骤最容易引发隐性失误？`,
    ];
  }

  const sortedByMastery = [...concepts].sort((a, b) => a.mastery - b.mastery);
  const weakest = sortedByMastery[0];
  const first = concepts[0];
  const second = concepts[1] ?? sortedByMastery[1];
  const third =
    concepts.find((item) => item.id !== weakest.id && item.id !== first.id) ??
    concepts[concepts.length - 1];

  const suggestions: string[] = [
    `「${weakest.label}」最容易忽略的前提和排错要点是什么？`,
  ];

  if (second && second.id !== first.id) {
    suggestions.push(`「${first.label}」与「${second.label}」在实际推进中如何配合？`);
  } else {
    suggestions.push(`如何用自己的话复述「${first.label}」的核心机制？`);
  }

  if (third && third.id !== weakest.id) {
    suggestions.push(`结合原文出处，如何验证「${third.label}」已经真正落地？`);
  } else {
    suggestions.push(`围绕「${goalTitle.trim() || first.label}」，本阶段最该复盘哪条依据？`);
  }

  return suggestions.slice(0, 3);
}

export function GroundedAskCard({
  goalId,
  goalTitle,
  sourceText,
  concepts,
  onCardsSaved,
}: GroundedAskCardProps) {
  const [question, setQuestion] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [records, setRecords] = useState<AskHistoryRecord[]>([]);

  const roundRef = useRef(0);
  const unmountedRef = useRef(false);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
    };
  }, []);

  // Reset conversation when switching learning goals
  useEffect(() => {
    setRecords([]);
    setQuestion('');
    setErrorMessage(null);
    roundRef.current = 0;
  }, [goalId]);

  const quickSuggestions = useMemo(
    () => buildQuickSuggestions(concepts, goalTitle),
    [concepts, goalTitle],
  );

  const submitQuestion = useCallback(
    async (rawQuestion: string) => {
      const trimmed = rawQuestion.trim();
      if (!trimmed || submitting) return;

      setSubmitting(true);
      setErrorMessage(null);
      setQuestion('');

      try {
        const res = await askDojoQuestion(
          goalId,
          { question: trimmed, sourceText: sourceText.trim() },
          concepts,
        );
        if (unmountedRef.current) return;

        const nextRound = ++roundRef.current;
        const nextRecord: AskHistoryRecord = {
          id: `ask_${nextRound}_${Date.now()}`,
          round: nextRound,
          question: trimmed,
          response: res.data,
          savingCard: false,
          savedCard: false,
          expanded: true,
        };

        setRecords((prev) => [
          nextRecord,
          ...prev.map((item) => ({ ...item, expanded: false })),
        ]);
      } catch (err) {
        if (unmountedRef.current) return;
        const message = err instanceof Error ? err.message : '检索原文依据失败，请稍后重试';
        setErrorMessage(message);
        setQuestion(trimmed);
        toast.error(message);
      } finally {
        if (!unmountedRef.current) {
          setSubmitting(false);
        }
      }
    },
    [goalId, sourceText, concepts, submitting],
  );

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitQuestion(question);
  };

  const handleToggleExpand = (recordId: string) => {
    setRecords((prev) =>
      prev.map((item) =>
        item.id === recordId ? { ...item, expanded: !item.expanded } : item,
      ),
    );
  };

  const handleSaveFlashcard = async (record: AskHistoryRecord) => {
    if (record.savingCard || record.savedCard) return;

    setRecords((prev) =>
      prev.map((item) => (item.id === record.id ? { ...item, savingCard: true } : item)),
    );

    try {
      const res = await saveDojoQuizToSm2({
        goalId,
        taskId: null,
        cards: [record.response.suggestedFlashcard],
      });
      if (unmountedRef.current) return;

      setRecords((prev) =>
        prev.map((item) =>
          item.id === record.id
            ? { ...item, savingCard: false, savedCard: true }
            : item,
        ),
      );
      toast.success(`已存入 ${res.data.savedCount} 张防遗忘记忆卡`);
      onCardsSaved?.(res.data);
    } catch (err) {
      if (unmountedRef.current) return;
      setRecords((prev) =>
        prev.map((item) => (item.id === record.id ? { ...item, savingCard: false } : item)),
      );
      const message = err instanceof Error ? err.message : '写入记忆卡失败，请稍后重试';
      toast.error(message);
    }
  };

  const hasSourceNotes = sourceText.trim().length > 0;
  const canSubmit = question.trim().length > 0 && !submitting;

  return (
    <section
      aria-label="零幻觉带引用伴学问答"
      className="gr-surface-card overflow-hidden rounded-[var(--gr-r-card)]"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--gr-border)',
      }}
    >
      {/* Header */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3.5 sm:px-5"
        style={{ borderColor: 'var(--gr-border)' }}
      >
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <MessageSquareQuote
              className="h-4 w-4 shrink-0"
              strokeWidth={1.5}
              style={{ color: 'var(--gr-accent-text)' }}
              aria-hidden="true"
            />
            <h2
              className="text-[16px] font-semibold leading-[1.35]"
              style={{ color: 'var(--gr-ink-1)' }}
            >
              原文依据伴学问答
            </h2>
          </div>
          <p className="text-[13.5px] leading-[1.5]" style={{ color: 'var(--gr-ink-2)' }}>
            所有回答严格锚定目标任务、执行日志与粘贴讲义，不凭空补全
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasSourceNotes ? (
            <span
              className="inline-flex items-center gap-1.5 rounded-[6px] border px-2.5 py-1 text-[13px] font-medium"
              style={{
                backgroundColor: 'var(--gr-ai-soft)',
                borderColor: 'var(--gr-ai-border)',
                color: 'var(--gr-ai-hover)',
              }}
            >
              <FileText className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              <span>已纳入参考资料</span>
            </span>
          ) : null}

          {records.length > 0 ? (
            <span
              className="gr-nums rounded-[6px] border px-2.5 py-1 text-[13px] font-medium"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--gr-border)',
                color: 'var(--gr-ink-2)',
              }}
            >
              已沉淀 {records.length} 轮
            </span>
          ) : null}
        </div>
      </div>

      {/* Input Form + 3 Dynamic Follow-Up Suggestion Chips */}
      <div className="space-y-3.5 px-4 py-4 sm:px-5">
        <form onSubmit={handleFormSubmit} className="flex flex-col gap-2.5 sm:flex-row">
          <label htmlFor="ks-grounded-ask-input" className="sr-only">
            输入伴学追问问题
          </label>
          <input
            id="ks-grounded-ask-input"
            type="text"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            disabled={submitting}
            placeholder="输入想核实的原理细节或易错点，系统将逐条附带原文引用…"
            className="h-11 min-w-0 flex-1 rounded-[var(--gr-r-control)] border px-3.5 text-[14.5px] leading-[1.5] outline-none transition-colors placeholder:text-[var(--gr-ink-3)] placeholder:opacity-100 focus-visible:ring-2"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--gr-border-strong)',
              color: 'var(--gr-ink-1)',
            }}
          />
          <button
            type="submit"
            disabled={!canSubmit}
            className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-[var(--gr-r-control)] border px-4 text-[14px] font-medium transition-colors"
            style={
              canSubmit
                ? {
                    backgroundColor: 'var(--gr-cta-bg)',
                    borderColor: 'var(--gr-cta-bg)',
                    color: 'var(--gr-cta-fg)',
                    cursor: 'pointer',
                  }
                : {
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--gr-border-strong)',
                    color: 'var(--gr-ink-2)',
                    cursor: 'not-allowed',
                  }
            }
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <SendHorizontal className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            )}
            <span>{submitting ? '正在检索…' : '提问核实'}</span>
          </button>
        </form>

        {/* Quick Follow-Up Suggestions */}
        <div className="space-y-2">
          <div className="text-[13px] font-medium" style={{ color: 'var(--gr-ink-3)' }}>
            推荐追问（点击直接检索原文）
          </div>
          <div className="flex flex-wrap gap-2">
            {quickSuggestions.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                disabled={submitting}
                onClick={() => void submitQuestion(suggestion)}
                className="cursor-pointer rounded-[var(--gr-r-control)] border px-3 py-1.5 text-left text-[13px] leading-[1.45] transition-colors disabled:cursor-not-allowed"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--gr-border-strong)',
                  color: 'var(--gr-ink-1)',
                }}
              >
                {suggestion}
              </button>
            ))}
          </div>
        </div>

        {/* Inline Error Notice */}
        {errorMessage ? (
          <div
            role="alert"
            className="rounded-[var(--gr-r-control)] border px-3.5 py-2.5 text-[14px] leading-[1.6]"
            style={{
              backgroundColor: 'var(--gr-rose-soft)',
              borderColor: 'var(--gr-rose-border)',
              color: 'var(--gr-ink-1)',
            }}
          >
            {errorMessage}
          </div>
        ) : null}

        {/* Loading Feedback */}
        {submitting ? (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-2.5 rounded-[var(--gr-r-control)] px-3.5 py-3 text-[14px]"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--gr-ink-2)',
            }}
          >
            <Loader2
              className="h-4 w-4 shrink-0 animate-spin"
              strokeWidth={1.5}
              style={{ color: 'var(--gr-accent-text)' }}
              aria-hidden="true"
            />
            <span>正在比对目标任务与参考资料段落，整理带引用回答…</span>
          </div>
        ) : null}
      </div>

      {/* Multi-turn Q&A History (Flat Hairline Sections — Zero Triple-Nested Borders) */}
      {records.length === 0 && !submitting ? (
        <div
          className="border-t px-4 py-4 sm:px-5"
          style={{ borderColor: 'var(--gr-border)' }}
        >
          <p className="text-[14px] leading-[1.65]" style={{ color: 'var(--gr-ink-2)' }}>
            点击上方任一推荐追问，或输入你在听播客、看图谱时的疑惑。每次回答都会列出可验证的原文出处，并生成可直接写入防遗忘队列的记忆卡。
          </p>
        </div>
      ) : null}

      {records.map((record) => {
        const paragraphs = record.response.answer
          .split(/\n+/)
          .map((line) => line.trim())
          .filter(Boolean);

        return (
          <article
            key={record.id}
            aria-label={`第 ${record.round} 轮问答`}
            className="border-t px-4 py-4 sm:px-5"
            style={{ borderColor: 'var(--gr-border)' }}
          >
            {/* Turn Header (Clickable to collapse/expand older turns) */}
            <div className="flex items-start justify-between gap-3">
              <button
                type="button"
                aria-expanded={record.expanded}
                onClick={() => handleToggleExpand(record.id)}
                className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5 text-left"
              >
                <span
                  className="gr-nums mt-0.5 shrink-0 rounded-[6px] px-2 py-0.5 text-[13px] font-medium"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    color: 'var(--gr-ink-2)',
                  }}
                >
                  第 {record.round} 轮
                </span>
                <h3
                  className="min-w-0 flex-1 text-[15px] font-semibold leading-[1.5]"
                  style={{ color: 'var(--gr-ink-1)' }}
                >
                  {record.question}
                </h3>
                <span
                  className="mt-1 shrink-0"
                  style={{ color: 'var(--gr-ink-3)' }}
                  aria-hidden="true"
                >
                  {record.expanded ? (
                    <ChevronUp className="h-4 w-4" strokeWidth={1.5} />
                  ) : (
                    <ChevronDown className="h-4 w-4" strokeWidth={1.5} />
                  )}
                </span>
              </button>
            </div>

            {/* Expanded Answer + Citations + Suggested Flashcard */}
            {record.expanded ? (
              <div className="mt-3.5 space-y-4">
                {/* Answer Body */}
                <div className="space-y-2.5">
                  {paragraphs.map((paragraph, pIndex) => (
                    <p
                      key={pIndex}
                      className="text-[14.5px] leading-[1.65]"
                      style={{ color: 'var(--gr-ink-1)' }}
                    >
                      {paragraph}
                    </p>
                  ))}
                </div>

                {/* Citations List */}
                {record.response.citations.length > 0 ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="text-[13px] font-semibold"
                        style={{ color: 'var(--gr-ink-2)' }}
                      >
                        原文引用出处
                      </span>
                      <span
                        className="gr-nums text-[13px]"
                        style={{ color: 'var(--gr-ink-3)' }}
                      >
                        共 {record.response.citations.length} 条可查依据
                      </span>
                    </div>

                    <ul className="space-y-2">
                      {record.response.citations.map((citation, cIndex) => {
                        const meta = CITATION_TYPE_META[citation.type] ?? CITATION_TYPE_META.task;
                        const TypeIcon = meta.Icon;
                        return (
                          <li
                            key={`${record.id}_cit_${cIndex}`}
                            className="rounded-[var(--gr-r-control)] px-3.5 py-2.5"
                            style={{
                              backgroundColor: 'var(--bg-elevated)',
                              borderLeft: `3px solid ${meta.color}`,
                            }}
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className="inline-flex items-center gap-1 rounded-[6px] border px-2 py-0.5 text-[13px] font-medium"
                                style={{
                                  backgroundColor: meta.softBg,
                                  borderColor: meta.borderColor,
                                  color: meta.color,
                                }}
                              >
                                <TypeIcon
                                  className="h-4 w-4 shrink-0"
                                  strokeWidth={1.5}
                                  aria-hidden="true"
                                />
                                <span>{meta.label}</span>
                              </span>
                              <span
                                className="text-[13.5px] font-medium"
                                style={{ color: 'var(--gr-ink-1)' }}
                              >
                                {citation.label}
                              </span>
                            </div>
                            {citation.excerpt ? (
                              <p
                                className="mt-1.5 text-[13.5px] leading-[1.6]"
                                style={{ color: 'var(--gr-ink-2)' }}
                              >
                                {citation.excerpt}
                              </p>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ) : null}

                {/* Suggested Flashcard Preview + One-Click Save */}
                <div
                  className="space-y-3 rounded-[var(--gr-r-control)] p-3.5"
                  style={{ backgroundColor: 'var(--bg-elevated)' }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2">
                      <Layers
                        className="h-4 w-4 shrink-0"
                        strokeWidth={1.5}
                        style={{ color: 'var(--gr-accent-text)' }}
                        aria-hidden="true"
                      />
                      <span
                        className="text-[13.5px] font-semibold"
                        style={{ color: 'var(--gr-ink-1)' }}
                      >
                        推荐防遗忘记忆卡
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={record.savingCard || record.savedCard}
                      onClick={() => void handleSaveFlashcard(record)}
                      className="inline-flex items-center gap-1.5 rounded-[var(--gr-r-control)] border px-3 py-1.5 text-[13.5px] font-medium transition-colors"
                      style={
                        record.savedCard
                          ? {
                              backgroundColor: 'var(--gr-emerald-soft)',
                              borderColor: 'var(--gr-emerald-border)',
                              color: 'var(--gr-emerald)',
                              cursor: 'default',
                            }
                          : {
                              backgroundColor: 'var(--gr-cta-bg)',
                              borderColor: 'var(--gr-cta-bg)',
                              color: 'var(--gr-cta-fg)',
                              cursor: record.savingCard ? 'wait' : 'pointer',
                            }
                      }
                    >
                      {record.savingCard ? (
                        <Loader2
                          className="h-4 w-4 shrink-0 animate-spin"
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                      ) : record.savedCard ? (
                        <CheckCircle2
                          className="h-4 w-4 shrink-0"
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                      ) : (
                        <BookmarkPlus
                          className="h-4 w-4 shrink-0"
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                      )}
                      <span>
                        {record.savingCard
                          ? '正在写入…'
                          : record.savedCard
                            ? '已存入记忆卡'
                            : '一键存为防遗忘卡片'}
                      </span>
                    </button>
                  </div>

                  <dl className="space-y-2 text-[13.5px] leading-[1.6]">
                    <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-2.5">
                      <dt
                        className="w-16 shrink-0 text-[13px] font-medium"
                        style={{ color: 'var(--gr-ink-3)' }}
                      >
                        正面提问
                      </dt>
                      <dd className="font-medium" style={{ color: 'var(--gr-ink-1)' }}>
                        {record.response.suggestedFlashcard.front}
                      </dd>
                    </div>
                    <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-2.5">
                      <dt
                        className="w-16 shrink-0 text-[13px] font-medium"
                        style={{ color: 'var(--gr-ink-3)' }}
                      >
                        背面精要
                      </dt>
                      <dd style={{ color: 'var(--gr-ink-2)' }}>
                        {record.response.suggestedFlashcard.back}
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>
            ) : (
              <p
                className="mt-1.5 line-clamp-1 text-[13.5px] leading-[1.5]"
                style={{ color: 'var(--gr-ink-2)' }}
              >
                {paragraphs[0] ?? ''}
              </p>
            )}
          </article>
        );
      })}
    </section>
  );
}
