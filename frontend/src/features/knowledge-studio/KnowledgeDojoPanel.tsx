import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  FileText,
  Headphones,
  Loader2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import './knowledgeStudio.css';
import {
  DEFAULT_DOJO_GOALS,
  SAMPLE_REFERENCE_NOTES,
  synthesizeDojoStudio,
} from './api';
import { ConceptMapCanvas } from './ConceptMapCanvas';
import { FeynmanQuizCard } from './FeynmanQuizCard';
import { GroundedAskCard } from './GroundedAskCard';
import { PodcastPlayerCard } from './PodcastPlayerCard';
import type {
  DojoGoalOption,
  DojoStyleMode,
  DojoSynthesizeResponse,
  KnowledgeDojoPanelProps,
  PodcastJumpRequest,
} from './types';

function formatTotalDuration(totalSec: number): string {
  const safe = Math.max(0, Math.round(totalSec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) return `${secs} 秒`;
  return secs === 0 ? `${mins} 分钟` : `${mins} 分 ${secs} 秒`;
}

function StudioSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="正在整理伴学图谱与双人播客"
      className="grid grid-cols-1 gap-5 lg:grid-cols-12"
    >
      <div className="flex flex-col gap-5 lg:col-span-7">
        <div
          className="rounded-[var(--gr-r-card)] border p-5"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--gr-border)',
          }}
        >
          <div className="flex items-center justify-between gap-3">
            <div
              className="h-5 w-40 animate-pulse rounded-[6px]"
              style={{ backgroundColor: 'var(--bg-elevated)' }}
            />
            <div
              className="h-5 w-24 animate-pulse rounded-[6px]"
              style={{ backgroundColor: 'var(--bg-elevated)' }}
            />
          </div>
          <div className="mt-5 grid grid-cols-2 gap-4">
            {[0, 1, 2, 3].map((slot) => (
              <div
                key={slot}
                className="h-28 animate-pulse rounded-[var(--gr-r-card)]"
                style={{ backgroundColor: 'var(--bg-elevated)' }}
              />
            ))}
          </div>
        </div>

        <div
          className="rounded-[var(--gr-r-card)] border p-5"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--gr-border)',
          }}
        >
          <div
            className="h-5 w-36 animate-pulse rounded-[6px]"
            style={{ backgroundColor: 'var(--bg-elevated)' }}
          />
          <div
            className="mt-4 h-12 w-full animate-pulse rounded-[var(--gr-r-control)]"
            style={{ backgroundColor: 'var(--bg-elevated)' }}
          />
          <div
            className="mt-3 h-20 w-full animate-pulse rounded-[var(--gr-r-control)]"
            style={{ backgroundColor: 'var(--bg-elevated)' }}
          />
        </div>
      </div>

      <div className="flex flex-col gap-5 lg:col-span-5">
        <div
          className="rounded-[var(--gr-r-card)] border p-5"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--gr-border)',
          }}
        >
          <div
            className="h-5 w-36 animate-pulse rounded-[6px]"
            style={{ backgroundColor: 'var(--bg-elevated)' }}
          />
          <div
            className="mt-4 h-24 w-full animate-pulse rounded-[var(--gr-r-card)]"
            style={{ backgroundColor: 'var(--bg-elevated)' }}
          />
          <div className="mt-4 space-y-3">
            {[0, 1, 2].map((line) => (
              <div
                key={line}
                className="h-16 animate-pulse rounded-[var(--gr-r-control)]"
                style={{ backgroundColor: 'var(--bg-elevated)' }}
              />
            ))}
          </div>
        </div>

        <div
          className="rounded-[var(--gr-r-card)] border p-5"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--gr-border)',
          }}
        >
          <div
            className="h-5 w-32 animate-pulse rounded-[6px]"
            style={{ backgroundColor: 'var(--bg-elevated)' }}
          />
          <div
            className="mt-4 h-28 w-full animate-pulse rounded-[var(--gr-r-control)]"
            style={{ backgroundColor: 'var(--bg-elevated)' }}
          />
        </div>
      </div>
    </div>
  );
}

export function KnowledgeDojoPanel({
  goalId: controlledGoalId,
  goalTitle: controlledGoalTitle,
  goals,
  focusTaskId = null,
  onGoalChange,
  onCardsSaved,
  className = '',
}: KnowledgeDojoPanelProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());

  const goalOptions = useMemo<DojoGoalOption[]>(() => {
    const base = goals && goals.length > 0 ? [...goals] : [...DEFAULT_DOJO_GOALS];
    if (controlledGoalId && !base.some((item) => item.id === controlledGoalId)) {
      base.unshift({
        id: controlledGoalId,
        title: controlledGoalTitle?.trim() || '当前学习目标',
      });
    }
    return base;
  }, [controlledGoalId, controlledGoalTitle, goals]);

  const [selectedGoalId, setSelectedGoalId] = useState<string>(
    () => controlledGoalId || goalOptions[0]?.id || DEFAULT_DOJO_GOALS[0].id,
  );
  const [styleMode, setStyleMode] = useState<DojoStyleMode>('podcast_duo');
  const [sourceText, setSourceText] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [studio, setStudio] = useState<DojoSynthesizeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [selectedConceptId, setSelectedConceptId] = useState<string | null>(null);
  const [highlightedConceptId, setHighlightedConceptId] = useState<string | null>(null);
  const [podcastPlaying, setPodcastPlaying] = useState(false);
  const [jumpRequest, setJumpRequest] = useState<PodcastJumpRequest | null>(null);

  const requestSeqRef = useRef(0);
  const unmountedRef = useRef(false);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
    };
  }, []);

  useEffect(() => {
    if (controlledGoalId && controlledGoalId !== selectedGoalId) {
      setSelectedGoalId(controlledGoalId);
    }
  }, [controlledGoalId, selectedGoalId]);

  const currentGoalOption = useMemo(
    () => goalOptions.find((item) => item.id === selectedGoalId) ?? goalOptions[0],
    [goalOptions, selectedGoalId],
  );

  const activeGoalTitle = useMemo(() => {
    if (controlledGoalId && controlledGoalId === selectedGoalId && controlledGoalTitle?.trim()) {
      return controlledGoalTitle.trim();
    }
    return currentGoalOption?.title ?? '当前学习目标';
  }, [controlledGoalId, controlledGoalTitle, currentGoalOption?.title, selectedGoalId]);

  const runSynthesize = useCallback(
    async (
      targetGoalId: string,
      targetGoalTitle: string,
      notes: string,
      mode: DojoStyleMode,
      notifyUser: boolean,
    ) => {
      const seq = ++requestSeqRef.current;
      setJumpRequest(null);
      setLoading(true);
      setErrorMessage(null);
      try {
        const res = await synthesizeDojoStudio(
          targetGoalId,
          {
            sourceText: notes.trim(),
            focusTaskId,
            style: mode,
          },
          targetGoalTitle,
        );
        if (unmountedRef.current || seq !== requestSeqRef.current) return;
        setStudio(res.data);
        const firstConcept = res.data.concepts[0]?.id ?? null;
        setSelectedConceptId(firstConcept);
        setHighlightedConceptId(res.data.podcastScript[0]?.conceptId ?? firstConcept);
        setPodcastPlaying(false);
        if (notifyUser) {
          setDrawerOpen(false);
          toast.success(
            notes.trim().length > 0
              ? '已融合参考资料并更新伴学图谱与双人播客'
              : '已生成最新伴学图谱与双人中文播客',
          );
        }
      } catch (err) {
        if (unmountedRef.current || seq !== requestSeqRef.current) return;
        const message = err instanceof Error ? err.message : '生成伴学内容失败，请稍后重试';
        setErrorMessage(message);
        toast.error(message);
      } finally {
        if (!unmountedRef.current && seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [focusTaskId],
  );

  // Initial load & goal switch synthesis
  useEffect(() => {
    void runSynthesize(selectedGoalId, activeGoalTitle, '', styleMode, false);
    // Intentionally triggers on goal change; notes & style are triggered explicitly via button or mode switch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedGoalId]);

  const conceptTurnIndexMap = useMemo<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    if (!studio) return map;
    for (const turn of studio.podcastScript) {
      if (turn.conceptId && map[turn.conceptId] === undefined) {
        map[turn.conceptId] = turn.index;
      }
    }
    return map;
  }, [studio]);

  const totalPodcastSec = useMemo(() => {
    if (!studio) return 0;
    return studio.podcastScript.reduce((sum, turn) => sum + turn.durationSec, 0);
  }, [studio]);

  const sampleNote = useMemo(
    () =>
      SAMPLE_REFERENCE_NOTES[selectedGoalId] ??
      SAMPLE_REFERENCE_NOTES[DEFAULT_DOJO_GOALS[0].id],
    [selectedGoalId],
  );

  const handleGoalSelect = (nextGoalId: string) => {
    setSelectedGoalId(nextGoalId);
    setSourceText('');
    setJumpRequest(null);
    onGoalChange?.(nextGoalId);
  };

  const handleGenerateClick = () => {
    void runSynthesize(selectedGoalId, activeGoalTitle, sourceText, styleMode, true);
  };

  const handleActiveConceptFromPodcast = useCallback((conceptId: string | null) => {
    setHighlightedConceptId(conceptId);
    if (conceptId) {
      setSelectedConceptId(conceptId);
    }
  }, []);

  const handlePlayConceptInPodcast = useCallback(
    (conceptId: string) => {
      const turnIndex = conceptTurnIndexMap[conceptId];
      if (turnIndex === undefined) return;
      setHighlightedConceptId(conceptId);
      setJumpRequest({ turnIndex, nonce: Date.now() });
    },
    [conceptTurnIndexMap],
  );

  const trimmedNotesLength = sourceText.trim().length;

  return (
    <section
      aria-label="伴学图谱与双人语音播客工作室"
      className={`ks-root w-full space-y-5 ${className}`}
    >
      {/* Quiet Editorial Studio Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 space-y-1.5">
          <div className="flex items-center gap-2.5">
            <span
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--gr-r-control)] border"
              style={{
                backgroundColor: 'var(--gr-accent-soft)',
                borderColor: 'var(--gr-accent-border)',
                color: 'var(--gr-accent-text)',
              }}
            >
              <Headphones className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            </span>
            <h1
              className="text-[28px] font-semibold leading-[1.25] tracking-[-0.025em]"
              style={{ color: 'var(--gr-ink-1)' }}
            >
              伴学图谱与语音工作室
            </h1>
          </div>
          <p
            className="text-[14.5px] leading-[1.65]"
            style={{ color: 'var(--gr-ink-2)' }}
          >
            将当前目标路线与讲义笔记沉淀为双人中文导学播客、结构化概念图谱与费曼记忆卡片
          </p>
        </div>

        {studio && !loading ? (
          <div
            className="gr-nums flex flex-wrap items-center gap-2.5 text-[13px]"
            style={{ color: 'var(--gr-ink-2)' }}
          >
            <span
              className="inline-flex items-center gap-1.5 rounded-[var(--gr-r-control)] border px-2.5 py-1"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--gr-border)',
              }}
            >
              <BookOpen className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              <span>{studio.concepts.length} 个核心概念</span>
            </span>
            <span
              className="inline-flex items-center gap-1.5 rounded-[var(--gr-r-control)] border px-2.5 py-1"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--gr-border)',
              }}
            >
              <Headphones className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              <span>约 {formatTotalDuration(totalPodcastSec)}</span>
            </span>
          </div>
        ) : null}
      </div>

      {/* Top Concise Control Bar + Collapsible Reference Material Drawer */}
      <div
        className="gr-surface-card overflow-hidden rounded-[var(--gr-r-card)]"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--gr-border)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
            {/* Goal Selector */}
            <div className="flex min-w-[220px] flex-1 items-center gap-2.5 sm:max-w-[340px]">
              <label
                htmlFor="ks-goal-select"
                className="shrink-0 text-[13.5px] font-medium"
                style={{ color: 'var(--gr-ink-2)' }}
              >
                学习目标
              </label>
              <select
                id="ks-goal-select"
                value={selectedGoalId}
                onChange={(event) => handleGoalSelect(event.target.value)}
                disabled={loading}
                className="h-10 w-full min-w-0 cursor-pointer rounded-[var(--gr-r-control)] border px-3 text-[14px] font-medium outline-none transition-colors focus-visible:ring-2"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--gr-border-strong)',
                  color: 'var(--gr-ink-1)',
                }}
              >
                {goalOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.title}
                  </option>
                ))}
              </select>
            </div>

            {/* Companion Style Mode */}
            <div
              role="group"
              aria-label="导学风格切换"
              className="inline-flex items-center rounded-[var(--gr-r-control)] border p-0.5"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--gr-border)',
              }}
            >
              {(
                [
                  { id: 'podcast_duo', label: '双人播客' },
                  { id: 'feynman_coach', label: '费曼导学' },
                ] as const
              ).map((item) => {
                const active = styleMode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStyleMode(item.id)}
                    className="cursor-pointer rounded-[6px] px-3 py-1.5 text-[13px] font-medium transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                      color: active ? 'var(--gr-ink-1)' : 'var(--gr-ink-2)',
                      boxShadow: active ? 'var(--gr-shadow-control)' : 'none',
                    }}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            {/* Collapsible Reference Drawer Trigger */}
            <button
              type="button"
              aria-expanded={drawerOpen}
              aria-controls="ks-reference-drawer"
              onClick={() => setDrawerOpen((prev) => !prev)}
              className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-[var(--gr-r-control)] border px-3.5 text-[13.5px] font-medium transition-colors"
              style={{
                backgroundColor:
                  drawerOpen || trimmedNotesLength > 0
                    ? 'var(--gr-accent-soft)'
                    : 'var(--bg-elevated)',
                borderColor:
                  drawerOpen || trimmedNotesLength > 0
                    ? 'var(--gr-accent-border)'
                    : 'var(--gr-border-strong)',
                color:
                  drawerOpen || trimmedNotesLength > 0
                    ? 'var(--gr-accent-text)'
                    : 'var(--gr-ink-1)',
              }}
            >
              <FileText className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              <span>粘贴讲义 / 论文 / 笔记参考资料</span>
              {trimmedNotesLength > 0 ? (
                <span className="gr-nums rounded-[6px] px-1.5 py-0.5 text-[13px] font-semibold">
                  {trimmedNotesLength} 字
                </span>
              ) : null}
              {drawerOpen ? (
                <ChevronUp className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              )}
            </button>
          </div>

          {/* Primary Synthesize Button */}
          <button
            type="button"
            onClick={handleGenerateClick}
            disabled={loading}
            className="gr-cta-primary inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2 px-4 text-[14px] font-medium"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <Sparkles className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            )}
            <span>{loading ? '正在整理伴学包…' : '生成伴学与播客'}</span>
          </button>
        </div>

        {/* Collapsible Reference Material Drawer */}
        <AnimatePresence initial={false}>
          {drawerOpen ? (
            <motion.div
              id="ks-reference-drawer"
              initial={prefersReducedMotion ? { opacity: 1 } : { height: 0, opacity: 0 }}
              animate={prefersReducedMotion ? { opacity: 1 } : { height: 'auto', opacity: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
              transition={{ duration: prefersReducedMotion ? 0.01 : 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden border-t"
              style={{ borderColor: 'var(--gr-border)' }}
            >
              <div className="space-y-3 px-4 py-4 sm:px-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="ks-reference-textarea"
                    className="text-[13.5px] font-medium"
                    style={{ color: 'var(--gr-ink-2)' }}
                  >
                    补充讲义、论文节选或课堂笔记后点击「生成伴学与播客」，内容将自动融入图谱节点、播客对话与问答出处
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSourceText(sampleNote.content)}
                      className="cursor-pointer rounded-[var(--gr-r-control)] border px-2.5 py-1 text-[13px] font-medium transition-colors"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--gr-border-strong)',
                        color: 'var(--gr-ink-1)',
                      }}
                    >
                      {sampleNote.label}
                    </button>
                    {trimmedNotesLength > 0 ? (
                      <button
                        type="button"
                        onClick={() => setSourceText('')}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--gr-r-control)] border px-2.5 py-1 text-[13px] font-medium transition-colors"
                        style={{
                          backgroundColor: 'transparent',
                          borderColor: 'var(--gr-border)',
                          color: 'var(--gr-ink-2)',
                        }}
                      >
                        <Trash2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                        <span>清空</span>
                      </button>
                    ) : null}
                  </div>
                </div>

                <textarea
                  id="ks-reference-textarea"
                  rows={4}
                  value={sourceText}
                  onChange={(event) => setSourceText(event.target.value)}
                  placeholder="可粘贴课程讲义、论文关键段落、错题复盘或会议记录……"
                  className="ks-scroll w-full resize-y rounded-[var(--gr-r-control)] border px-3.5 py-2.5 text-[14.5px] leading-[1.65] outline-none transition-colors placeholder:text-[var(--gr-ink-3)] placeholder:opacity-100 focus-visible:ring-2"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--gr-border-strong)',
                    color: 'var(--gr-ink-1)',
                  }}
                />

                <div
                  className="gr-nums flex flex-wrap items-center justify-between gap-2 text-[13px]"
                  style={{ color: 'var(--gr-ink-3)' }}
                >
                  <span>支持纯文本或分点笔记，所有问答引用均优先锚定原文段落</span>
                  <span>已输入 {trimmedNotesLength} 字</span>
                </div>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>

      {/* Error Banner */}
      {errorMessage ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--gr-r-card)] border px-4 py-3 text-[14px]"
          style={{
            backgroundColor: 'var(--gr-rose-soft)',
            borderColor: 'var(--gr-rose-border)',
            color: 'var(--gr-ink-1)',
          }}
        >
          <span>{errorMessage}</span>
          <button
            type="button"
            onClick={handleGenerateClick}
            className="cursor-pointer rounded-[var(--gr-r-control)] border px-3 py-1 text-[13px] font-medium"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--gr-border-strong)',
              color: 'var(--gr-ink-1)',
            }}
          >
            重新生成
          </button>
        </div>
      ) : null}

      {/* Editorial Study Brief */}
      {studio && !loading ? (
        <div
          className="rounded-[var(--gr-r-card)] border px-5 py-3.5"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--gr-border)',
            borderLeftWidth: '3px',
            borderLeftColor: 'var(--gr-accent)',
          }}
        >
          <p
            className="text-[14.5px] leading-[1.65]"
            style={{ color: 'var(--gr-ink-2)' }}
          >
            <span className="mr-2 font-semibold" style={{ color: 'var(--gr-ink-1)' }}>
              本期伴学导览
            </span>
            {studio.studyBrief}
          </p>
        </div>
      ) : null}

      {/* Main Golden Two-Column Workspace */}
      {loading || !studio ? (
        <StudioSkeleton />
      ) : (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
          {/* Left Column (7/12): Concept Topology Canvas + Zero-Hallucination Citation Q&A */}
          <div className="flex min-w-0 flex-col gap-5 lg:col-span-7">
            <ConceptMapCanvas
              concepts={studio.concepts}
              edges={studio.edges}
              selectedConceptId={selectedConceptId}
              highlightedConceptId={highlightedConceptId}
              podcastPlaying={podcastPlaying}
              onSelectConcept={(conceptId) => setSelectedConceptId(conceptId)}
              onPlayConceptInPodcast={handlePlayConceptInPodcast}
              conceptTurnIndexMap={conceptTurnIndexMap}
            />

            <GroundedAskCard
              goalId={studio.goalId}
              goalTitle={studio.goalTitle}
              sourceText={sourceText}
              concepts={studio.concepts}
              onCardsSaved={onCardsSaved}
            />
          </div>

          {/* Right Column (5/12): Dual-Host Chinese Voice Podcast Player + Feynman Quiz */}
          <div className="flex min-w-0 flex-col gap-5 lg:col-span-5">
            <PodcastPlayerCard
              goalTitle={studio.goalTitle}
              script={studio.podcastScript}
              concepts={studio.concepts}
              jumpRequest={jumpRequest}
              onActiveConceptChange={handleActiveConceptFromPodcast}
              onPlayingChange={setPodcastPlaying}
            />

            <FeynmanQuizCard
              goalId={studio.goalId}
              focusTaskId={focusTaskId}
              quizItems={studio.quizItems}
              onCardsSaved={onCardsSaved}
            />
          </div>
        </div>
      )}
    </section>
  );
}
