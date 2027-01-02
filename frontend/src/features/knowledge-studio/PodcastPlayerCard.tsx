import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, MouseEvent } from 'react';
import { useReducedMotion } from 'motion/react';
import {
  Headphones,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Subtitles,
  Volume2,
} from 'lucide-react';
import {
  PODCAST_PLAYBACK_RATES,
  createPodcastSpeechEngine,
  type PodcastEngineSnapshot,
  type PodcastSpeechEngine,
} from './speechEngine';
import type {
  PodcastPlaybackRate,
  PodcastPlayerCardProps,
  PodcastTurn,
} from './types';

interface WaveBarSpec {
  id: number;
  idleScale: number;
  durationMs: number;
  delayMs: number;
}

// 26 acoustic waveform bars forming a serene subtle arc at rest and organic voice motion while playing.
const WAVE_BARS: readonly WaveBarSpec[] = [
  { id: 0, idleScale: 0.24, durationMs: 980, delayMs: 0 },
  { id: 1, idleScale: 0.32, durationMs: 1120, delayMs: 90 },
  { id: 2, idleScale: 0.42, durationMs: 900, delayMs: 180 },
  { id: 3, idleScale: 0.36, durationMs: 1240, delayMs: 260 },
  { id: 4, idleScale: 0.54, durationMs: 860, delayMs: 140 },
  { id: 5, idleScale: 0.68, durationMs: 1080, delayMs: 320 },
  { id: 6, idleScale: 0.58, durationMs: 940, delayMs: 420 },
  { id: 7, idleScale: 0.46, durationMs: 1180, delayMs: 60 },
  { id: 8, idleScale: 0.64, durationMs: 880, delayMs: 240 },
  { id: 9, idleScale: 0.8, durationMs: 1040, delayMs: 380 },
  { id: 10, idleScale: 0.72, durationMs: 920, delayMs: 120 },
  { id: 11, idleScale: 0.52, durationMs: 1200, delayMs: 480 },
  { id: 12, idleScale: 0.86, durationMs: 840, delayMs: 200 },
  { id: 13, idleScale: 0.78, durationMs: 1060, delayMs: 340 },
  { id: 14, idleScale: 0.6, durationMs: 960, delayMs: 80 },
  { id: 15, idleScale: 0.74, durationMs: 1140, delayMs: 280 },
  { id: 16, idleScale: 0.66, durationMs: 900, delayMs: 440 },
  { id: 17, idleScale: 0.48, durationMs: 1220, delayMs: 160 },
  { id: 18, idleScale: 0.62, durationMs: 880, delayMs: 360 },
  { id: 19, idleScale: 0.7, durationMs: 1020, delayMs: 220 },
  { id: 20, idleScale: 0.56, durationMs: 940, delayMs: 500 },
  { id: 21, idleScale: 0.44, durationMs: 1160, delayMs: 100 },
  { id: 22, idleScale: 0.5, durationMs: 920, delayMs: 300 },
  { id: 23, idleScale: 0.38, durationMs: 1100, delayMs: 400 },
  { id: 24, idleScale: 0.3, durationMs: 1000, delayMs: 180 },
  { id: 25, idleScale: 0.22, durationMs: 1180, delayMs: 260 },
];

function formatClockTime(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatRateLabel(rate: PodcastPlaybackRate): string {
  return `${Number.isInteger(rate) ? rate.toFixed(1) : rate}×`;
}

function formatSpeakerMeta(turn: PodcastTurn): {
  initial: string;
  displayName: string;
  shortName: string;
  roleLabel: string;
} {
  const raw = turn.speakerName?.trim() ?? '';
  if (turn.speaker === 'host_a') {
    if (!raw || raw.startsWith('林深')) {
      return {
        initial: '林',
        displayName: '林深 · 主讲',
        shortName: '林深',
        roleLabel: '主讲',
      };
    }
    const shortName = raw.split(/[（(·\s]/)[0] || raw;
    return {
      initial: shortName.charAt(0) || '林',
      displayName: raw,
      shortName,
      roleLabel: '主讲',
    };
  }

  if (!raw || raw.startsWith('苏澄')) {
    return {
      initial: '苏',
      displayName: '苏澄 · 追问',
      shortName: '苏澄',
      roleLabel: '追问',
    };
  }
  const shortName = raw.split(/[（(·\s]/)[0] || raw;
  return {
    initial: shortName.charAt(0) || '苏',
    displayName: raw,
    shortName,
    roleLabel: '追问',
  };
}

function computeInitialTotalDuration(script: PodcastTurn[]): number {
  return script.reduce(
    (sum, turn) =>
      sum +
      (typeof turn.durationSec === 'number' && Number.isFinite(turn.durationSec) && turn.durationSec > 0
        ? turn.durationSec
        : 10),
    0,
  );
}

function createPlaceholderSnapshot(script: PodcastTurn[]): PodcastEngineSnapshot {
  const firstTurn = script[0] ?? null;
  return {
    status: 'idle',
    playing: false,
    paused: false,
    mode: 'speech',
    activeIndex: 0,
    turnProgress: 0,
    elapsedSec: 0,
    totalDurationSec: computeInitialTotalDuration(script),
    rate: 1.0,
    activeSpeaker: firstTurn?.speaker ?? null,
    activeConceptId: firstTurn?.conceptId ?? null,
    voicesReady: false,
    voiceSummary: {
      hostA: null,
      hostB: null,
      distinctVoices: false,
    },
  };
}

export function PodcastPlayerCard({
  goalTitle,
  script,
  concepts,
  jumpRequest,
  onActiveConceptChange,
  onPlayingChange,
}: PodcastPlayerCardProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());

  const [snapshot, setSnapshot] = useState<PodcastEngineSnapshot>(() =>
    createPlaceholderSnapshot(script),
  );

  const engineRef = useRef<PodcastSpeechEngine | null>(null);
  const scriptRef = useRef<PodcastTurn[]>(script);
  const onActiveConceptChangeRef = useRef(onActiveConceptChange);
  const onPlayingChangeRef = useRef(onPlayingChange);
  const lastPlayingRef = useRef<boolean>(false);
  const lastJumpNonceRef = useRef<number | null>(null);
  const hasAutoScrolledOnceRef = useRef(false);
  const lastScrolledIndexRef = useRef<number>(-1);

  const transcriptListRef = useRef<HTMLDivElement | null>(null);
  const turnButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  onActiveConceptChangeRef.current = onActiveConceptChange;
  onPlayingChangeRef.current = onPlayingChange;

  const conceptMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const concept of concepts) {
      map.set(concept.id, concept.label);
    }
    return map;
  }, [concepts]);

  const turnTimeline = useMemo(() => {
    let cursor = 0;
    const total = Math.max(1, computeInitialTotalDuration(script));
    return script.map((turn) => {
      const dur =
        typeof turn.durationSec === 'number' && Number.isFinite(turn.durationSec) && turn.durationSec > 0
          ? turn.durationSec
          : 10;
      const startSec = cursor;
      cursor += dur;
      return {
        startSec,
        endSec: cursor,
        startRatio: startSec / total,
      };
    });
  }, [script]);

  // Mount / unmount speech engine safely under React 19 StrictMode
  useEffect(() => {
    const engine = createPodcastSpeechEngine({
      script: scriptRef.current,
      onTurnChange: (_idx, turn) => {
        onActiveConceptChangeRef.current(turn?.conceptId ?? null);
      },
    });
    engineRef.current = engine;

    const initial = engine.getSnapshot();
    setSnapshot(initial);
    lastPlayingRef.current = initial.playing;

    const unsubscribe = engine.subscribe((next) => {
      setSnapshot(next);
      if (next.playing !== lastPlayingRef.current) {
        lastPlayingRef.current = next.playing;
        onPlayingChangeRef.current?.(next.playing);
      }
    });

    return () => {
      unsubscribe();
      engine.dispose();
      engineRef.current = null;
      if (lastPlayingRef.current) {
        lastPlayingRef.current = false;
        onPlayingChangeRef.current?.(false);
      }
    };
  }, []);

  // Synchronize engine when script changes (goal switch / regenerate)
  useEffect(() => {
    const changed = scriptRef.current !== script;
    scriptRef.current = script;
    if (changed && engineRef.current) {
      hasAutoScrolledOnceRef.current = false;
      lastScrolledIndexRef.current = -1;
      engineRef.current.setScript(script);
    }
  }, [script]);

  // Respond to external jump requests from the ConceptMapCanvas
  useEffect(() => {
    if (!jumpRequest || script.length === 0) return;
    if (lastJumpNonceRef.current === jumpRequest.nonce) return;
    lastJumpNonceRef.current = jumpRequest.nonce;

    const byTurnIndex = script.findIndex((item) => item.index === jumpRequest.turnIndex);
    const targetIdx =
      byTurnIndex >= 0
        ? byTurnIndex
        : Math.max(0, Math.min(script.length - 1, jumpRequest.turnIndex));

    engineRef.current?.jumpTo(targetIdx, true);
  }, [jumpRequest, script]);

  // Smoothly align the active transcript bubble to the upper-golden reading zone inside the inner container
  // (preserves a glimpse of prior context without clipping the active bubble at the bottom of 900px viewports).
  useEffect(() => {
    if (script.length === 0) return;
    if (!hasAutoScrolledOnceRef.current) {
      if (!snapshot.playing && snapshot.activeIndex === 0) {
        return;
      }
      hasAutoScrolledOnceRef.current = true;
    }

    if (lastScrolledIndexRef.current === snapshot.activeIndex) {
      return;
    }
    lastScrolledIndexRef.current = snapshot.activeIndex;

    const container = transcriptListRef.current;
    const activeButton = turnButtonRefs.current[snapshot.activeIndex];
    if (!container || !activeButton) return;

    const containerRect = container.getBoundingClientRect();
    const itemRect = activeButton.getBoundingClientRect();
    const relativeTop = itemRect.top - containerRect.top + container.scrollTop;
    const availableSpace = Math.max(0, container.clientHeight - activeButton.clientHeight);
    const upperLeadOffset = Math.min(36, availableSpace, Math.max(16, availableSpace * 0.2));
    const targetTop = Math.max(0, relativeTop - upperLeadOffset);

    if (typeof container.scrollTo === 'function') {
      container.scrollTo({
        top: targetTop,
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
      });
    } else {
      container.scrollTop = targetTop;
    }
  }, [snapshot.activeIndex, snapshot.playing, script.length, prefersReducedMotion]);

  const handleTogglePlay = useCallback(() => {
    engineRef.current?.togglePlayPause();
  }, []);

  const handlePrev = useCallback(() => {
    engineRef.current?.prev();
  }, []);

  const handleNext = useCallback(() => {
    engineRef.current?.next();
  }, []);

  const handleRateSelect = useCallback((nextRate: PodcastPlaybackRate) => {
    engineRef.current?.setRate(nextRate);
  }, []);

  const handleTurnClick = useCallback((idx: number) => {
    lastScrolledIndexRef.current = -1;
    engineRef.current?.jumpTo(idx, true);
  }, []);

  const handleProgressSeek = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      if (script.length === 0 || turnTimeline.length === 0) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
      const targetSec = ratio * snapshot.totalDurationSec;
      const foundIdx = turnTimeline.findIndex((seg) => targetSec <= seg.endSec);
      const targetIdx = foundIdx >= 0 ? foundIdx : script.length - 1;
      lastScrolledIndexRef.current = -1;
      engineRef.current?.jumpTo(targetIdx, true);
    },
    [script.length, snapshot.totalDurationSec, turnTimeline],
  );

  const handleProgressKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (script.length === 0) return;
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        engineRef.current?.next();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        engineRef.current?.prev();
      } else if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        engineRef.current?.togglePlayPause();
      }
    },
    [script.length],
  );

  const hasScript = script.length > 0;
  const activeTurn = hasScript ? script[snapshot.activeIndex] ?? script[0] : null;
  const activeSpeakerKey = activeTurn?.speaker ?? 'host_a';
  const activeSpeakerMeta = activeTurn ? formatSpeakerMeta(activeTurn) : null;
  const activeConceptLabel = activeTurn?.conceptId
    ? conceptMap.get(activeTurn.conceptId) ?? null
    : null;

  const progressPercent =
    snapshot.totalDurationSec > 0
      ? Math.max(0, Math.min(100, (snapshot.elapsedSec / snapshot.totalDurationSec) * 100))
      : 0;

  const speakerWaveColor =
    activeSpeakerKey === 'host_b' ? 'var(--gr-ai)' : 'var(--gr-accent)';

  const statusBadge = useMemo(() => {
    if (snapshot.playing) {
      if (snapshot.mode === 'speech') {
        return {
          label: '双声线朗读',
          bg: 'var(--gr-accent-soft)',
          border: 'var(--gr-accent-border)',
          color: 'var(--gr-accent-text)',
          icon: 'speech' as const,
        };
      }
      return {
        label: '字幕演播',
        bg: 'var(--gr-ai-soft)',
        border: 'var(--gr-ai-border)',
        color: 'var(--gr-ink-1)',
        icon: 'subtitle' as const,
      };
    }
    if (snapshot.paused) {
      return {
        label: '已暂停',
        bg: 'var(--bg-elevated)',
        border: 'var(--gr-border-strong)',
        color: 'var(--gr-ink-2)',
        icon: 'idle' as const,
      };
    }
    if (snapshot.status === 'ended') {
      return {
        label: '已播完',
        bg: 'var(--gr-emerald-soft)',
        border: 'var(--gr-emerald-border)',
        color: 'var(--gr-ink-1)',
        icon: 'idle' as const,
      };
    }
    return {
      label: '待播放',
      bg: 'var(--bg-elevated)',
      border: 'var(--gr-border)',
      color: 'var(--gr-ink-2)',
      icon: 'idle' as const,
    };
  }, [snapshot.mode, snapshot.paused, snapshot.playing, snapshot.status]);

  return (
    <article
      aria-label={`双人语音播客：${goalTitle}`}
      className="gr-surface-card overflow-hidden rounded-[var(--gr-r-card)]"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--gr-border)',
      }}
    >
      {/* Top Info Header */}
      <div className="space-y-2.5 px-5 pt-5 pb-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--gr-r-control)] border"
              style={{
                backgroundColor:
                  activeSpeakerKey === 'host_b' && snapshot.playing
                    ? 'var(--gr-ai-soft)'
                    : 'var(--gr-accent-soft)',
                borderColor:
                  activeSpeakerKey === 'host_b' && snapshot.playing
                    ? 'var(--gr-ai-border)'
                    : 'var(--gr-accent-border)',
                color:
                  activeSpeakerKey === 'host_b' && snapshot.playing
                    ? 'var(--gr-ink-1)'
                    : 'var(--gr-accent-text)',
              }}
            >
              <Headphones className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                className="truncate text-[17px] font-semibold leading-[1.3] tracking-[-0.015em]"
                style={{ color: 'var(--gr-ink-1)' }}
              >
                双人语音播客
              </h2>
              <p
                className="gr-nums truncate text-[13px] leading-[1.4]"
                style={{ color: 'var(--gr-ink-2)' }}
              >
                总时长 {formatClockTime(snapshot.totalDurationSec)} · {script.length} 段对谈
              </p>
            </div>
          </div>

          <span
            data-testid="podcast-status-pill"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-[var(--gr-r-full)] border px-2.5 py-1 text-[13px] font-medium"
            style={{
              backgroundColor: statusBadge.bg,
              borderColor: statusBadge.border,
              color: statusBadge.color,
            }}
          >
            {statusBadge.icon === 'speech' ? (
              <Volume2 className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            ) : statusBadge.icon === 'subtitle' ? (
              <Subtitles className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: 'var(--gr-ink-3)' }}
              />
            )}
            <span>{statusBadge.label}</span>
          </span>
        </div>

        {/* Focused Concept Context Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
          <div className="flex min-w-0 items-center gap-2">
            <span className="shrink-0" style={{ color: 'var(--gr-ink-3)' }}>
              当前聚焦
            </span>
            <span
              className="truncate rounded-[6px] border px-2 py-0.5 text-[13px] font-medium"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--gr-border)',
                color: 'var(--gr-ink-1)',
              }}
            >
              {activeConceptLabel ?? goalTitle}
            </span>
          </div>

          {hasScript ? (
            <span
              className="gr-nums shrink-0 text-[13px]"
              style={{ color: 'var(--gr-ink-2)' }}
            >
              第 {snapshot.activeIndex + 1} / {script.length} 句
            </span>
          ) : null}
        </div>
      </div>

      {/* Acoustic Deck: Waveform + Progress Scrubber + Playback Controls */}
      <div
        className="mx-5 rounded-[var(--gr-r-control)] border p-4"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--gr-border)',
        }}
      >
        {/* Live Speaker Caption + 26-Bar Waveform Visualizer */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 text-[13px]">
            <div className="flex min-w-0 items-center gap-2">
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: speakerWaveColor }}
              />
              <span
                className="truncate font-medium"
                style={{ color: 'var(--gr-ink-1)' }}
              >
                {!hasScript
                  ? '暂无可播报文稿'
                  : snapshot.playing && activeSpeakerMeta
                    ? `${activeSpeakerMeta.shortName}正在${activeSpeakerMeta.roleLabel}`
                    : activeSpeakerMeta
                      ? `下一段：${activeSpeakerMeta.displayName}`
                      : '准备就绪'}
              </span>
            </div>

            <span
              className="gr-nums shrink-0 text-[13px]"
              style={{ color: 'var(--gr-ink-2)' }}
            >
              {formatClockTime(snapshot.elapsedSec)} / {formatClockTime(snapshot.totalDurationSec)}
            </span>
          </div>

          {/* 26-Bar Dynamic Acoustic Waveform */}
          <div
            aria-hidden="true"
            className="flex h-10 items-end justify-between gap-[3px] px-1"
          >
            {WAVE_BARS.map((bar) => {
              const barStyle: CSSProperties & {
                '--ks-wave-dur': string;
                '--ks-wave-delay': string;
              } = {
                height: '100%',
                backgroundColor: speakerWaveColor,
                opacity: snapshot.playing ? 0.92 : 0.42,
                transform: `scaleY(${bar.idleScale})`,
                '--ks-wave-dur': `${bar.durationMs}ms`,
                '--ks-wave-delay': `${bar.delayMs}ms`,
              };

              return (
                <span
                  key={bar.id}
                  data-playing={snapshot.playing ? 'true' : 'false'}
                  className="ks-wave-bar block flex-1 rounded-full"
                  style={barStyle}
                />
              );
            })}
          </div>

          {/* Clickable Scrubber Progress Track */}
          <div
            role="slider"
            tabIndex={hasScript ? 0 : -1}
            aria-label="播客播放进度"
            aria-valuemin={0}
            aria-valuemax={Math.round(snapshot.totalDurationSec)}
            aria-valuenow={Math.round(snapshot.elapsedSec)}
            aria-valuetext={`${formatClockTime(snapshot.elapsedSec)} / ${formatClockTime(snapshot.totalDurationSec)}`}
            onClick={handleProgressSeek}
            onKeyDown={handleProgressKeyDown}
            className="group relative flex h-5 cursor-pointer items-center outline-none focus-visible:ring-2"
          >
            <div
              className="relative h-1.5 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: 'var(--gr-border-strong)' }}
            >
              {/* Segment tick dividers */}
              {turnTimeline.slice(1).map((seg, idx) => (
                <span
                  key={idx}
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 bottom-0 w-px"
                  style={{
                    left: `${seg.startRatio * 100}%`,
                    backgroundColor: 'var(--bg-elevated)',
                    opacity: 0.75,
                  }}
                />
              ))}

              {/* Active progress fill */}
              <div
                className="h-full rounded-full transition-[width] duration-150"
                style={{
                  width: `${progressPercent}%`,
                  backgroundColor: speakerWaveColor,
                }}
              />
            </div>

            {/* Scrubber thumb */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 rounded-full border-2 transition-transform group-hover:scale-110"
              style={{
                left: `${progressPercent}%`,
                backgroundColor: 'var(--bg-surface)',
                borderColor: speakerWaveColor,
              }}
            />
          </div>
        </div>

        {/* Transport Controls + 4-Step Playback Speed */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="上一句"
              onClick={handlePrev}
              disabled={!hasScript || snapshot.activeIndex <= 0}
              className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-[var(--gr-r-control)] border transition-colors disabled:cursor-not-allowed disabled:opacity-45"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--gr-border-strong)',
                color: 'var(--gr-ink-1)',
              }}
            >
              <SkipBack className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            </button>

            <button
              type="button"
              aria-label={snapshot.playing ? '暂停播客' : '播放播客'}
              onClick={handleTogglePlay}
              disabled={!hasScript}
              className="gr-cta-primary inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-full px-4 text-[14px] font-medium"
              style={{
                backgroundColor: hasScript ? 'var(--gr-cta-bg)' : 'var(--bg-elevated)',
                color: hasScript ? 'var(--gr-cta-fg)' : 'var(--gr-ink-3)',
              }}
            >
              {snapshot.playing ? (
                <Pause className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              )}
              <span>{snapshot.playing ? '暂停' : snapshot.paused ? '继续' : '播放'}</span>
            </button>

            <button
              type="button"
              aria-label="下一句"
              onClick={handleNext}
              disabled={!hasScript || snapshot.activeIndex >= script.length - 1}
              className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-[var(--gr-r-control)] border transition-colors disabled:cursor-not-allowed disabled:opacity-45"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--gr-border-strong)',
                color: 'var(--gr-ink-1)',
              }}
            >
              <SkipForward className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>

          {/* 4-Speed Segmented Control */}
          <div
            role="group"
            aria-label="播放倍速切换"
            className="inline-flex items-center rounded-[var(--gr-r-control)] border p-0.5"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--gr-border)',
            }}
          >
            {PODCAST_PLAYBACK_RATES.map((speed) => {
              const active = snapshot.rate === speed;
              return (
                <button
                  key={speed}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleRateSelect(speed)}
                  className="gr-nums cursor-pointer rounded-[6px] px-2 py-1 text-[13px] font-medium transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--gr-accent-soft)' : 'transparent',
                    color: active ? 'var(--gr-accent-text)' : 'var(--gr-ink-2)',
                  }}
                >
                  {formatRateLabel(speed)}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Synchronized Scrolling Dialogue Transcript */}
      <div className="px-5 pt-4 pb-5">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[13px]">
          <span style={{ color: 'var(--gr-ink-2)' }}>
            同步对谈文稿 · 点击任意台词立即跳转朗读
          </span>
          <div className="flex items-center gap-3" style={{ color: 'var(--gr-ink-2)' }}>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: 'var(--gr-accent)' }}
              />
              <span>林深</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: 'var(--gr-ai)' }}
              />
              <span>苏澄</span>
            </span>
          </div>
        </div>

        {!hasScript ? (
          <div
            className="rounded-[var(--gr-r-control)] border px-4 py-8 text-center text-[14.5px] leading-[1.65]"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--gr-border)',
              color: 'var(--gr-ink-2)',
            }}
          >
            暂无可播报的双人对谈脚本，点击上方「生成伴学与播客」即可生成导学文稿。
          </div>
        ) : (
          <div
            ref={transcriptListRef}
            data-testid="podcast-transcript-list"
            className="ks-scroll max-h-[380px] space-y-2.5 overflow-y-auto pr-1"
          >
            {script.map((turn, idx) => {
              const isActive = idx === snapshot.activeIndex;
              const isHostA = turn.speaker === 'host_a';
              const meta = formatSpeakerMeta(turn);
              const conceptLabel = turn.conceptId ? conceptMap.get(turn.conceptId) : null;

              return (
                <button
                  key={`${turn.index}-${idx}`}
                  ref={(node) => {
                    turnButtonRefs.current[idx] = node;
                  }}
                  type="button"
                  data-turn-index={turn.index}
                  data-active={isActive ? 'true' : 'false'}
                  aria-current={isActive ? 'true' : undefined}
                  onClick={() => handleTurnClick(idx)}
                  className={`group flex w-full cursor-pointer items-start gap-3 rounded-[var(--gr-r-control)] border px-3.5 py-3 text-left transition-colors outline-none focus-visible:ring-2 ${
                    isActive ? '' : 'bg-transparent hover:bg-[var(--gr-row-hover)]'
                  }`}
                  style={{
                    backgroundColor: isActive ? 'var(--gr-accent-soft)' : undefined,
                    borderColor: isActive ? 'var(--gr-accent-border)' : 'var(--gr-border)',
                    borderLeftWidth: '3px',
                    borderLeftColor: isActive ? 'var(--gr-accent)' : 'transparent',
                  }}
                >
                  {/* Single-Character Speaker Avatar Badge (Zero Emoji) */}
                  <span
                    aria-hidden="true"
                    className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--gr-r-control)] border text-[13px] font-semibold"
                    style={
                      isHostA
                        ? {
                            backgroundColor: isActive
                              ? 'var(--bg-surface)'
                              : 'var(--gr-accent-soft)',
                            borderColor: isActive
                              ? 'var(--gr-accent)'
                              : 'var(--gr-accent-border)',
                            color: 'var(--gr-accent-text)',
                          }
                        : {
                            backgroundColor: isActive
                              ? 'var(--bg-surface)'
                              : 'var(--gr-ai-soft)',
                            borderColor: isActive
                              ? 'var(--gr-ai)'
                              : 'var(--gr-ai-border)',
                            color: 'var(--gr-ink-1)',
                          }
                    }
                  >
                    {meta.initial}
                  </span>

                  {/* Speaker Meta + Dialogue Body */}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span
                          className="text-[13.5px] font-semibold leading-[1.35]"
                          style={{ color: 'var(--gr-ink-1)' }}
                        >
                          {meta.displayName}
                        </span>
                        {conceptLabel ? (
                          <span
                            className="max-w-full truncate rounded-[6px] border px-2 py-0.5 text-[13px] leading-[1.3]"
                            style={{
                              backgroundColor: isActive
                                ? 'var(--bg-surface)'
                                : 'var(--bg-elevated)',
                              borderColor: 'var(--gr-border)',
                              color: 'var(--gr-ink-2)',
                            }}
                          >
                            {conceptLabel}
                          </span>
                        ) : null}
                      </div>

                      <span
                        className="gr-nums shrink-0 text-[13px] leading-[1.3]"
                        style={{ color: 'var(--gr-ink-2)' }}
                      >
                        {Math.max(1, Math.round(turn.durationSec))} 秒
                      </span>
                    </div>

                    <p
                      className="text-[14.5px] leading-[1.65]"
                      style={{
                        color: isActive ? 'var(--gr-ink-1)' : 'var(--gr-ink-2)',
                      }}
                    >
                      {turn.text}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </article>
  );
}
