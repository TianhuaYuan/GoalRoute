import { clsx, type ClassValue } from 'clsx';
import * as echarts from 'echarts';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Layers,
  Play,
  ShieldCheck,
  TrendingUp,
  Wrench,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { twMerge } from 'tailwind-merge';
import {
  REASONING_DEPTH_PROFILES,
  buildDemoVerificationTrace,
  deriveRadarDimensionsForScore,
  type GlassboxEventState,
} from './glassboxEventReducer';
import type {
  ChallengerFinding,
  ConstraintProof,
  CriticDimensions,
  ReasoningDepth,
  VerificationTrace,
} from './types';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const IS_JSDOM =
  typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);

export interface CriticArenaPanelProps {
  state: GlassboxEventState;
  reasoningDepth?: ReasoningDepth;
  onReasoningDepthChange?: (depth: ReasoningDepth) => void;
  verificationTrace?: VerificationTrace | null;
  xray?: boolean;
  onTriggerReplay?: () => void;
  className?: string;
}

const DEPTH_ORDER: readonly ReasoningDepth[] = ['fast', 'balanced', 'deep'] as const;

const DIMENSION_META: ReadonlyArray<{
  key: keyof CriticDimensions;
  label: string;
}> = [
  { key: 'feasibility', label: '可行性' },
  { key: 'capacity', label: '容量匹配' },
  { key: 'clarity', label: '清晰度' },
  { key: 'dependency', label: '依赖合理' },
  { key: 'realism', label: '现实度' },
] as const;

function toRadarVector(scores: CriticDimensions): [number, number, number, number, number] {
  return [
    scores.feasibility,
    scores.capacity,
    scores.clarity,
    scores.dependency,
    scores.realism,
  ];
}

function readThemePalette(el: HTMLElement) {
  const studioEl = el.closest('.gr-gb-studio, .gb-studio') as HTMLElement | null;
  const gbTheme = studioEl?.getAttribute('data-gb-theme');
  const isHostLight =
    typeof document !== 'undefined' &&
    (document.documentElement.getAttribute('data-theme') === 'light' ||
      document.documentElement.classList.contains('light') ||
      Boolean(studioEl?.closest('[data-theme="light"], .light')));

  const isLight =
    gbTheme === 'light' || ((gbTheme === 'auto' || !gbTheme) && isHostLight);

  if (isLight) {
    return {
      isLight: true,
      text: '#181716',
      textSecondary: '#4B4843',
      gridLine: 'rgba(24, 23, 22, 0.08)',
      axisLine: 'rgba(24, 23, 22, 0.16)',
      splitArea: ['rgba(255, 255, 255, 0.72)', 'rgba(246, 243, 238, 0.55)'],
      tooltipBg: '#FFFFFF',
      tooltipBorder: 'rgba(24, 23, 22, 0.16)',
      accent: '#A83D1B',
      accentArea: 'rgba(168, 61, 27, 0.10)',
      ai: '#4338CA',
      emerald: '#046C4E',
      rev1AreaStart: 'rgba(4, 108, 78, 0.20)',
      rev1AreaEnd: 'rgba(4, 108, 78, 0.06)',
    };
  }

  return {
    isLight: false,
    text: '#F4F6FA',
    textSecondary: '#B8C0D0',
    gridLine: 'rgba(226, 232, 240, 0.09)',
    axisLine: 'rgba(226, 232, 240, 0.18)',
    splitArea: ['rgba(28, 33, 48, 0.42)', 'rgba(20, 24, 34, 0.28)'],
    tooltipBg: '#141822',
    tooltipBorder: 'rgba(226, 232, 240, 0.18)',
    accent: '#F5A623',
    accentArea: 'rgba(245, 166, 35, 0.13)',
    ai: '#818CF8',
    emerald: '#34D399',
    rev1AreaStart: 'rgba(52, 211, 153, 0.26)',
    rev1AreaEnd: 'rgba(52, 211, 153, 0.08)',
  };
}

function getConstraintStatusMeta(status: ConstraintProof['status']): {
  label: string;
  color: string;
  bg: string;
} {
  switch (status) {
    case 'verified':
      return {
        label: '已验证',
        color: 'var(--gr-emerald)',
        bg: 'color-mix(in srgb, var(--gr-emerald) 4%, var(--bg-surface))',
      };
    case 'relaxed':
      return {
        label: '已放宽',
        color: 'var(--gr-amber)',
        bg: 'color-mix(in srgb, var(--gr-amber) 4%, var(--bg-surface))',
      };
    case 'violated':
      return {
        label: '已冲突',
        color: 'var(--gr-rose)',
        bg: 'color-mix(in srgb, var(--gr-rose) 4%, var(--bg-surface))',
      };
    default:
      return {
        label: String(status),
        color: 'var(--gr-ink-2)',
        bg: 'var(--bg-elevated)',
      };
  }
}

function ScoreProgressionCurve({ scores }: { scores: number[] }) {
  if (scores.length === 0) return null;

  const width = 320;
  const height = 96;
  const padX = 28;
  const padTop = 24;
  const padBottom = 26;
  const innerW = width - padX * 2;
  const innerH = height - padTop - padBottom;

  const minVal = Math.max(40, Math.min(...scores) - 8);
  const maxVal = Math.min(100, Math.max(...scores) + 5);
  const range = Math.max(10, maxVal - minVal);

  const points = scores.map((score, idx) => {
    const x =
      scores.length === 1
        ? width / 2
        : padX + (idx / (scores.length - 1)) * innerW;
    const y = padTop + (1 - (score - minVal) / range) * innerH;
    return { x, y, score, round: idx + 1 };
  });

  const polylinePoints = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  return (
    <div
      className="rounded-[10px] border px-3.5 py-3"
      style={{
        borderColor: 'var(--gr-border)',
        backgroundColor: 'var(--bg-elevated)',
      }}
    >
      <div className="mb-1.5 flex items-center justify-between text-[13px]">
        <span style={{ color: 'var(--gr-ink-2)' }}>多轮质量跃迁</span>
        <span className="gr-gb-nums font-semibold" style={{ color: 'var(--gr-ink-1)' }}>
          {scores.join(' → ')}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-[96px] w-full"
        role="img"
        aria-label={`评分跃迁曲线：${scores.join(' 到 ')} 分`}
      >
        <line
          x1={padX}
          y1={padTop}
          x2={width - padX}
          y2={padTop}
          stroke="var(--gr-border-strong)"
          strokeDasharray="3 3"
        />
        <line
          x1={padX}
          y1={padTop + innerH}
          x2={width - padX}
          y2={padTop + innerH}
          stroke="var(--gr-border-strong)"
        />
        {points.length > 1 && (
          <polyline
            fill="none"
            stroke="var(--gr-emerald)"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={polylinePoints}
          />
        )}
        {points.map((pt, idx) => {
          const isFinal = idx === points.length - 1;
          return (
            <g key={`score-pt-${pt.round}`}>
              <circle
                cx={pt.x}
                cy={pt.y}
                r={isFinal ? 4.5 : 3.5}
                fill={isFinal ? 'var(--gr-emerald)' : 'var(--bg-surface)'}
                stroke={isFinal ? 'var(--gr-emerald)' : 'var(--gr-accent)'}
                strokeWidth="2"
              />
              <text
                x={pt.x}
                y={pt.y - 9}
                textAnchor="middle"
                fill="var(--gr-ink-1)"
                fontSize="13"
                fontFamily="var(--gr-font-mono)"
                fontWeight={isFinal ? '600' : '500'}
              >
                {pt.score}
              </text>
              <text
                x={pt.x}
                y={height - 5}
                textAnchor="middle"
                fill="var(--gr-ink-2)"
                fontSize="13"
                fontFamily="var(--gr-font-mono)"
              >
                第{pt.round}轮
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function CriticArenaPanel({
  state,
  reasoningDepth,
  onReasoningDepthChange,
  verificationTrace,
  xray = false,
  onTriggerReplay,
  className,
}: CriticArenaPanelProps) {
  const radarContainerRef = useRef<HTMLDivElement>(null);
  const chartInstanceRef = useRef<echarts.ECharts | null>(null);
  const [internalDepth, setInternalDepth] = useState<ReasoningDepth>(
    reasoningDepth ?? 'balanced',
  );
  const [userToggledDepth, setUserToggledDepth] = useState(false);
  const [selectedRoundFilter, setSelectedRoundFilter] = useState<number | 'all'>('all');
  const [themeRevision, setThemeRevision] = useState(0);
  const [isCompactRadar, setIsCompactRadar] = useState(false);

  useEffect(() => {
    if (reasoningDepth !== undefined) {
      setInternalDepth(reasoningDepth);
    }
  }, [reasoningDepth]);

  const activeDepth: ReasoningDepth = reasoningDepth ?? internalDepth;
  const depthProfile = REASONING_DEPTH_PROFILES[activeDepth] ?? REASONING_DEPTH_PROFILES.balanced;

  const handleSelectDepth = (depth: ReasoningDepth) => {
    setInternalDepth(depth);
    setUserToggledDepth(true);
    setSelectedRoundFilter('all');
    onReasoningDepthChange?.(depth);
  };

  // Single Unified Trace & Score Source
  const unified = useMemo(() => {
    if (state.isReplaying) {
      const scores = state.criticRounds.map((r) => r.overallScore);
      const findings: ChallengerFinding[] = state.criticRounds.flatMap((round) =>
        round.findings.map((f) => ({
          round: round.round,
          scenario: f.scenario,
          issue: f.vulnerability,
          fix: f.minimumChange,
        })),
      );
      return {
        depth: activeDepth,
        roundsRun: state.criticRounds.length,
        scoreProgression: scores,
        challengerFindings: findings,
        constraintProofs: verificationTrace?.constraintProofs ?? [],
        musSteps: verificationTrace?.musSteps ?? [],
      };
    }

    if (verificationTrace && verificationTrace.scoreProgression.length > 0) {
      return verificationTrace;
    }

    if (reasoningDepth !== undefined || userToggledDepth) {
      return buildDemoVerificationTrace(activeDepth, state);
    }

    const streamScores = state.criticRounds.map((r) => r.overallScore);
    if (streamScores.length > 0) {
      const fallback = buildDemoVerificationTrace(activeDepth, state);
      const streamFindings: ChallengerFinding[] = state.criticRounds.flatMap((round) =>
        round.findings.map((f) => ({
          round: round.round,
          scenario: f.scenario,
          issue: f.vulnerability,
          fix: f.minimumChange,
        })),
      );
      return {
        depth: activeDepth,
        roundsRun: state.criticRounds.length,
        scoreProgression: streamScores,
        challengerFindings: streamFindings,
        constraintProofs: fallback.constraintProofs,
        musSteps: fallback.musSteps,
      };
    }

    return buildDemoVerificationTrace(activeDepth, state);
  }, [activeDepth, reasoningDepth, state, userToggledDepth, verificationTrace]);

  const scoreProgression = unified.scoreProgression;
  const firstScore = scoreProgression[0];
  const finalScore = scoreProgression[scoreProgression.length - 1];
  const scoreDelta =
    scoreProgression.length > 1 && firstScore !== undefined && finalScore !== undefined
      ? finalScore - firstScore
      : 0;
  const passThreshold = state.latestCritic?.passScore ?? 78;

  const radarDimensions = useMemo(() => {
    const r1Ref = state.criticRounds[0]?.scores;
    const rFinalRef = state.criticRounds[state.criticRounds.length - 1]?.scores;

    if (scoreProgression.length === 0) {
      return { initial: undefined, final: undefined };
    }
    if (scoreProgression.length === 1) {
      return {
        initial: undefined,
        final: deriveRadarDimensionsForScore(finalScore, rFinalRef),
      };
    }
    return {
      initial: deriveRadarDimensionsForScore(firstScore, r1Ref),
      final: deriveRadarDimensionsForScore(finalScore, rFinalRef),
    };
  }, [finalScore, firstScore, scoreProgression.length, state.criticRounds]);

  const findingRounds = useMemo(() => {
    const set = new Set<number>();
    for (const item of unified.challengerFindings) {
      set.add(item.round);
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [unified.challengerFindings]);

  const visibleFindings = useMemo(() => {
    if (selectedRoundFilter === 'all') {
      return unified.challengerFindings;
    }
    const filtered = unified.challengerFindings.filter(
      (item) => item.round === selectedRoundFilter,
    );
    return filtered.length > 0 ? filtered : unified.challengerFindings;
  }, [selectedRoundFilter, unified.challengerFindings]);

  useEffect(() => {
    const el = radarContainerRef.current;
    if (!el || typeof MutationObserver === 'undefined') return;

    const studio = el.closest('.gr-gb-studio, .gb-studio');
    const observer = new MutationObserver(() => {
      setThemeRevision((prev) => prev + 1);
    });

    if (studio) {
      observer.observe(studio, {
        attributes: true,
        attributeFilter: ['data-gb-theme', 'data-theme', 'class'],
      });
    }
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    });

    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (IS_JSDOM) return;
    const container = radarContainerRef.current;
    if (!container) return;

    let resizeObserver: ResizeObserver | null = null;
    let resizeTimer: number | null = null;

    try {
      const instance = echarts.init(container, undefined, { renderer: 'canvas' });
      chartInstanceRef.current = instance;

      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver((entries) => {
          const width = entries[0]?.contentRect.width ?? container.clientWidth;
          if (resizeTimer !== null) window.clearTimeout(resizeTimer);
          resizeTimer = window.setTimeout(() => {
            resizeTimer = null;
            setIsCompactRadar((prev) => {
              const next = width > 0 && width < 380;
              return prev === next ? prev : next;
            });
            chartInstanceRef.current?.resize();
          }, 60);
        });
        resizeObserver.observe(container);
      }
    } catch {
      chartInstanceRef.current = null;
    }

    return () => {
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      resizeObserver?.disconnect();
      chartInstanceRef.current?.dispose();
      chartInstanceRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (IS_JSDOM) return;
    const container = radarContainerRef.current;
    const chart = chartInstanceRef.current;
    if (!container || !chart) return;

    try {
      const palette = readThemePalette(container);
      const finalGradient = new echarts.graphic.LinearGradient(0, 0, 1, 1, [
        { offset: 0, color: palette.rev1AreaStart },
        { offset: 1, color: palette.rev1AreaEnd },
      ]);

      const seriesData: Array<Record<string, unknown>> = [];

      if (radarDimensions.initial && firstScore !== undefined) {
        seriesData.push({
          value: toRadarVector(radarDimensions.initial),
          name: `初稿 ${firstScore} 分`,
          symbol: 'circle',
          symbolSize: 5.5,
          lineStyle: {
            color: palette.accent,
            width: 2,
            type: 'dashed',
          },
          itemStyle: {
            color: palette.accent,
            borderColor: palette.tooltipBg,
            borderWidth: 1.5,
          },
          areaStyle: {
            color: palette.accentArea,
          },
        });
      }

      if (radarDimensions.final && finalScore !== undefined) {
        const finalLabel =
          radarDimensions.initial !== undefined
            ? `修补后 ${finalScore} 分`
            : `快检 ${finalScore} 分`;
        seriesData.push({
          value: toRadarVector(radarDimensions.final),
          name: finalLabel,
          symbol: 'circle',
          symbolSize: 6,
          lineStyle: {
            color: palette.emerald,
            width: 2.4,
            type: 'solid',
          },
          itemStyle: {
            color: palette.emerald,
            borderColor: palette.tooltipBg,
            borderWidth: 1.5,
          },
          areaStyle: {
            color: finalGradient,
          },
        });
      }

      chart.setOption(
        {
          backgroundColor: 'transparent',
          animation: true,
          animationDuration: 520,
          animationDurationUpdate: 380,
          animationEasing: 'cubicOut',
          tooltip: {
            trigger: 'item',
            confine: true,
            backgroundColor: palette.tooltipBg,
            borderColor: palette.tooltipBorder,
            borderWidth: 1,
            padding: [10, 12],
            textStyle: {
              color: palette.text,
              fontSize: 13,
            },
          },
          legend: {
            bottom: 0,
            itemWidth: 14,
            itemHeight: 8,
            itemGap: 16,
            textStyle: {
              color: palette.textSecondary,
              fontSize: 13,
            },
          },
          radar: {
            center: ['50%', '45%'],
            radius: isCompactRadar ? '50%' : '56%',
            splitNumber: 4,
            axisNameGap: 8,
            indicator: DIMENSION_META.map((dim) => ({
              name: dim.label,
              max: 100,
            })),
            axisName: {
              color: palette.text,
              fontSize: 13,
              fontWeight: 500,
            },
            axisLine: { lineStyle: { color: palette.axisLine } },
            splitLine: { lineStyle: { color: palette.gridLine, width: 1 } },
            splitArea: { areaStyle: { color: palette.splitArea } },
          },
          series: [
            {
              type: 'radar',
              data: seriesData,
            },
          ],
        },
        { notMerge: true },
      );
    } catch {
      // Gracefully ignore canvas errors in unsupported environments
    }
  }, [finalScore, firstScore, isCompactRadar, radarDimensions, themeRevision]);

  return (
    <section
      aria-label="多轮自检与推理深度"
      className={cn('space-y-5', className)}
    >
      {/* Header Row: Title + AI Reasoning Depth Switcher + Unified Score Readout */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-3">
            <ShieldCheck className="h-5 w-5 shrink-0 text-[var(--gr-accent)]" />
            <h3
              className="text-[20px] font-semibold tracking-tight"
              style={{ color: 'var(--gr-ink-1)' }}
            >
              多轮自检与质量评估
            </h3>
            {finalScore !== undefined && (
              <span
                className="gr-gb-nums inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 text-[13px] font-semibold"
                style={{
                  backgroundColor:
                    finalScore >= passThreshold
                      ? 'color-mix(in srgb, var(--gr-emerald) 4%, var(--bg-surface))'
                      : 'color-mix(in srgb, var(--gr-amber) 4%, var(--bg-surface))',
                  borderColor:
                    finalScore >= passThreshold
                      ? 'var(--gr-emerald-border)'
                      : 'var(--gr-amber-border)',
                  color:
                    finalScore >= passThreshold
                      ? 'var(--gr-emerald)'
                      : 'var(--gr-amber)',
                }}
                data-testid="critic-headline-score"
              >
                {scoreProgression.length > 1 && firstScore !== undefined ? (
                  <>
                    <TrendingUp className="h-3.5 w-3.5" />
                    <span>
                      {firstScore} → {finalScore} 分
                    </span>
                    {scoreDelta > 0 && <span>(+{scoreDelta})</span>}
                  </>
                ) : (
                  <span>综合 {finalScore} 分</span>
                )}
              </span>
            )}
            {xray && (
              <span
                className="gr-gb-xray-badge gr-gb-nums inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 text-[13px] font-medium"
                data-testid="critic-xray-badge"
              >
                约束证明 {unified.constraintProofs.length} 项 · {unified.roundsRun} 轮
              </span>
            )}
          </div>
          <p
            className="text-[14.5px] leading-[1.65]"
            style={{ color: 'var(--gr-ink-2)' }}
          >
            {depthProfile.summary}
          </p>
        </div>

        {/* AI 思考深度 3-Segment Switcher */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2.5">
            <span className="text-[13px] font-medium" style={{ color: 'var(--gr-ink-2)' }}>
              推演深度
            </span>
            <div
              role="radiogroup"
              aria-label="AI 思考深度"
              className="inline-flex items-center rounded-[10px] border p-1"
              style={{
                borderColor: 'var(--gr-border-strong)',
                backgroundColor: 'var(--bg-elevated)',
              }}
            >
              {DEPTH_ORDER.map((depth) => {
                const profile = REASONING_DEPTH_PROFILES[depth];
                const isActive = activeDepth === depth;
                return (
                  <button
                    key={depth}
                    type="button"
                    role="radio"
                    aria-checked={isActive}
                    onClick={() => handleSelectDepth(depth)}
                    className="relative cursor-pointer rounded-[8px] px-3 py-1 text-[13px] font-medium transition-colors"
                    style={{
                      color: isActive ? 'var(--gr-ink-1)' : 'var(--gr-ink-2)',
                    }}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="gr-gb-depth-active-pill"
                        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                        className="absolute inset-0 rounded-[8px] border"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--gr-accent-border)',
                          boxShadow: 'var(--gr-shadow-control)',
                        }}
                      />
                    )}
                    <span className="relative z-10">{profile.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {onTriggerReplay && (
            <button
              type="button"
              onClick={onTriggerReplay}
              disabled={state.isReplaying}
              className={cn(
                'inline-flex h-9 items-center gap-1.5 rounded-[8px] border px-3.5 text-[13px] font-medium transition-colors',
                state.isReplaying
                  ? 'cursor-not-allowed border-[var(--gr-border)] bg-[var(--bg-elevated)] text-[var(--gr-ink-3)]'
                  : 'cursor-pointer border-[var(--gr-border-strong)] bg-[var(--bg-surface)] text-[var(--gr-ink-1)] hover:bg-[var(--gr-surface-hover)]',
              )}
            >
              <Play className="h-4 w-4" />
              {state.isReplaying ? '推演中…' : '重演自检'}
            </button>
          )}
        </div>
      </div>

      {/* Main 2-Column Flat Hairline Arena */}
      <div
        className="gr-gb-split-arena overflow-hidden rounded-[12px] border"
        style={{
          borderColor: 'var(--gr-border)',
          backgroundColor: 'var(--bg-surface)',
          boxShadow: 'var(--gr-shadow-card)',
        }}
      >
        {/* Left: Score Progression Curve + 5D ECharts Radar + Dimension Breakdown */}
        <div
          className="flex min-w-0 flex-col gap-4 p-5"
          style={{ borderColor: 'var(--gr-border)' }}
        >
          <ScoreProgressionCurve scores={scoreProgression} />

          <div
            className="overflow-hidden rounded-[10px] border p-2"
            style={{
              borderColor: 'var(--gr-border)',
              backgroundColor: 'var(--bg-elevated)',
            }}
          >
            <div
              ref={radarContainerRef}
              role="img"
              aria-label="五维质量评估雷达图"
              className="h-[280px] min-h-[280px] w-full"
            />
          </div>

          {radarDimensions.final && (
            <div className="space-y-2.5 pt-1">
              {DIMENSION_META.map((dim) => {
                const vInit = radarDimensions.initial?.[dim.key];
                const vFinal = radarDimensions.final?.[dim.key] ?? 0;
                const delta = vInit !== undefined ? vFinal - vInit : undefined;
                return (
                  <div
                    key={dim.key}
                    className="flex items-center justify-between gap-3 text-[13px]"
                  >
                    <span className="w-16 shrink-0 font-medium" style={{ color: 'var(--gr-ink-2)' }}>
                      {dim.label}
                    </span>
                    <div className="flex flex-1 items-center gap-3">
                      <div
                        className="h-2 flex-1 overflow-hidden rounded-full"
                        style={{ backgroundColor: 'var(--bg-elevated)' }}
                      >
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${Math.min(100, vFinal)}%`,
                            backgroundColor:
                              vFinal >= passThreshold
                                ? 'var(--gr-emerald)'
                                : 'var(--gr-accent)',
                          }}
                        />
                      </div>
                      <span
                        className="gr-gb-nums w-24 text-right text-[13px] font-medium"
                        style={{ color: 'var(--gr-ink-1)' }}
                      >
                        {vInit !== undefined ? `${vInit}→${vFinal}` : `${vFinal}`}
                        {delta !== undefined && delta > 0 && (
                          <span
                            className="ml-1.5 font-semibold"
                            style={{ color: 'var(--gr-emerald)' }}
                          >
                            +{delta}
                          </span>
                        )}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Challenger Findings & Auto-Fixes */}
        <div className="gr-gb-split-arena-right flex min-w-0 flex-col p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <Wrench className="h-4 w-4 text-[var(--gr-ink-2)]" />
              <span
                className="text-[15px] font-semibold"
                style={{ color: 'var(--gr-ink-1)' }}
              >
                隐患排查与自动修补
              </span>
              <span
                className="gr-gb-nums text-[13px] font-medium"
                style={{ color: 'var(--gr-ink-2)' }}
              >
                已完成 {unified.roundsRun} 轮 · {unified.challengerFindings.length} 项
              </span>
            </div>

            {findingRounds.length > 1 && (
              <div
                role="tablist"
                aria-label="校验轮次切换"
                className="inline-flex flex-wrap items-center gap-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={selectedRoundFilter === 'all'}
                  onClick={() => setSelectedRoundFilter('all')}
                  className="cursor-pointer rounded-md px-2.5 py-1 text-[13px] font-medium transition-colors"
                  style={{
                    backgroundColor:
                      selectedRoundFilter === 'all'
                        ? 'var(--bg-elevated)'
                        : 'transparent',
                    color:
                      selectedRoundFilter === 'all'
                        ? 'var(--gr-ink-1)'
                        : 'var(--gr-ink-2)',
                  }}
                >
                  全部
                </button>
                {findingRounds.map((roundNo) => {
                  const isSelected = selectedRoundFilter === roundNo;
                  return (
                    <button
                      key={`round-tab-${roundNo}`}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      onClick={() => setSelectedRoundFilter(roundNo)}
                      className="gr-gb-nums cursor-pointer rounded-md px-2.5 py-1 text-[13px] font-medium transition-colors"
                      style={{
                        backgroundColor: isSelected
                          ? 'var(--bg-elevated)'
                          : 'transparent',
                        color: isSelected ? 'var(--gr-ink-1)' : 'var(--gr-ink-2)',
                      }}
                    >
                      第 {roundNo} 轮
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={`${unified.depth}-${selectedRoundFilter}-${visibleFindings.length}`}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
              className="divide-y divide-[var(--gr-border)]"
            >
              {visibleFindings.length > 0 ? (
                visibleFindings.map((finding, idx) => (
                  <article
                    key={`${finding.round}-${finding.scenario}-${idx}`}
                    className="space-y-2.5 py-4 first:pt-1 last:pb-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className="text-[15px] font-semibold"
                        style={{ color: 'var(--gr-ink-1)' }}
                      >
                        {finding.scenario}
                      </span>
                      <span
                        className="gr-gb-nums rounded-full border px-2.5 py-0.5 text-[13px] font-medium"
                        style={{
                          borderColor: 'var(--gr-border)',
                          backgroundColor: 'var(--bg-elevated)',
                          color: 'var(--gr-ink-2)',
                        }}
                      >
                        第 {finding.round} 轮
                      </span>
                    </div>

                    <div className="flex items-start gap-2.5 text-[14.5px] leading-[1.65]">
                      <AlertCircle
                        className="mt-1 h-4 w-4 shrink-0"
                        style={{ color: 'var(--gr-accent)' }}
                      />
                      <p style={{ color: 'var(--gr-ink-2)' }}>
                        <span
                          className="mr-1.5 font-semibold"
                          style={{ color: 'var(--gr-ink-1)' }}
                        >
                          发现的问题：
                        </span>
                        {finding.issue}
                      </p>
                    </div>

                    <div className="flex items-start gap-2.5 text-[14.5px] leading-[1.65]">
                      <Check
                        className="mt-1 h-4 w-4 shrink-0"
                        style={{ color: 'var(--gr-emerald)' }}
                      />
                      <p style={{ color: 'var(--gr-ink-2)' }}>
                        <span
                          className="mr-1.5 font-semibold"
                          style={{ color: 'var(--gr-emerald)' }}
                        >
                          已自动修补：
                        </span>
                        {finding.fix}
                      </p>
                    </div>
                  </article>
                ))
              ) : (
                <div
                  className="py-10 text-center text-[14.5px]"
                  style={{ color: 'var(--gr-ink-2)' }}
                >
                  点击「重演自检」查看每一轮的隐患排查与自动修补过程。
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      {/* X-Ray Glass Hood Expansion: 数学约束证明轨迹 */}
      <AnimatePresence>
        {xray && (
          <motion.div
            key="critic-xray-proofs"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div
              className="gr-gb-xray-panel space-y-4 p-4 text-[13px]"
              data-testid="critic-xray-proofs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  className="flex items-center gap-2 font-semibold"
                  style={{ color: 'var(--gr-ai-hover)' }}
                >
                  <Layers className="h-4 w-4" />
                  <span>数学约束证明轨迹</span>
                </div>
                <span className="gr-gb-nums" style={{ color: 'var(--gr-ink-2)' }}>
                  depth={unified.depth} · rounds={unified.roundsRun} · scores=[
                  {scoreProgression.join(', ')}]
                </span>
              </div>

              {unified.constraintProofs.length > 0 && (
                <div className="gr-gb-proofs-grid">
                  {unified.constraintProofs.map((proof) => {
                    const meta = getConstraintStatusMeta(proof.status);
                    return (
                      <div
                        key={proof.rule}
                        className="flex items-center justify-between gap-2.5 rounded-[10px] border px-3.5 py-2.5"
                        style={{
                          borderColor: 'var(--gr-border)',
                          backgroundColor: 'var(--bg-surface)',
                        }}
                      >
                        <div className="min-w-0">
                          <div
                            className="gr-gb-nums truncate text-[13px] font-medium"
                            style={{ color: 'var(--gr-ink-1)' }}
                            title={proof.rule}
                          >
                            {proof.rule}
                          </div>
                          <div
                            className="text-[13px]"
                            style={{ color: 'var(--gr-ink-2)' }}
                          >
                            已核验 {proof.checkedCount} 项
                          </div>
                        </div>
                        <span
                          className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[13px] font-medium"
                          style={{ backgroundColor: meta.bg, color: meta.color }}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {meta.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {unified.musSteps.length > 0 && (
                <div
                  className="border-t pt-3"
                  style={{ borderColor: 'var(--gr-border)' }}
                >
                  <div
                    className="mb-2 text-[13px] font-medium"
                    style={{ color: 'var(--gr-ink-2)' }}
                  >
                    约束收敛步序
                  </div>
                  <ol className="flex flex-wrap items-center gap-2 text-[13px]">
                    {unified.musSteps.map((step, index) => (
                      <li
                        key={`mus-step-${index}`}
                        className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1"
                        style={{
                          borderColor: 'var(--gr-border)',
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--gr-ink-2)',
                        }}
                      >
                        <span className="gr-gb-nums font-semibold" style={{ color: 'var(--gr-ai-hover)' }}>
                          {index + 1}.
                        </span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
