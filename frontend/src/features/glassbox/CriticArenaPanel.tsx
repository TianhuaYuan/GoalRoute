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
  const studioEl = el.closest('.gb-studio') as HTMLElement | null;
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
      text: '#171717',
      textSecondary: '#666666',
      gridLine: 'rgba(15, 23, 42, 0.08)',
      axisLine: 'rgba(15, 23, 42, 0.12)',
      splitArea: ['rgba(250, 250, 250, 0.65)', 'rgba(244, 244, 245, 0.4)'],
      tooltipBg: '#ffffff',
      tooltipBorder: 'rgba(15, 23, 42, 0.12)',
      amber: '#b45309',
      amberArea: 'rgba(180, 83, 9, 0.10)',
      cyan: '#0369a1',
      emerald: '#047857',
      rev1AreaStart: 'rgba(3, 105, 161, 0.18)',
      rev1AreaEnd: 'rgba(4, 120, 87, 0.12)',
    };
  }

  return {
    isLight: false,
    text: '#f2f4f7',
    textSecondary: '#8a8f98',
    gridLine: 'rgba(255, 255, 255, 0.08)',
    axisLine: 'rgba(255, 255, 255, 0.12)',
    splitArea: ['rgba(255, 255, 255, 0.02)', 'rgba(255, 255, 255, 0.005)'],
    tooltipBg: '#181b22',
    tooltipBorder: 'rgba(255, 255, 255, 0.12)',
    amber: '#e5a93c',
    amberArea: 'rgba(229, 169, 60, 0.12)',
    cyan: '#4cc9e0',
    emerald: '#45c799',
    rev1AreaStart: 'rgba(76, 201, 224, 0.24)',
    rev1AreaEnd: 'rgba(69, 199, 153, 0.14)',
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
        color: 'var(--gb-emerald)',
        bg: 'var(--gb-emerald-soft)',
      };
    case 'relaxed':
      return {
        label: '已放宽',
        color: 'var(--gb-amber)',
        bg: 'var(--gb-amber-soft)',
      };
    case 'violated':
      return {
        label: '已冲突',
        color: 'var(--gb-crimson)',
        bg: 'var(--gb-crimson-soft)',
      };
    default:
      return {
        label: String(status),
        color: 'var(--gb-text-secondary)',
        bg: 'var(--gb-surface-subtle)',
      };
  }
}

function ScoreProgressionCurve({ scores }: { scores: number[] }) {
  if (scores.length === 0) return null;

  const width = 280;
  const height = 74;
  const padX = 24;
  const padTop = 18;
  const padBottom = 20;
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
      className="rounded-lg border px-3 py-2.5"
      style={{
        borderColor: 'var(--gb-border)',
        backgroundColor: 'var(--gb-surface-subtle)',
      }}
    >
      <div className="mb-1 flex items-center justify-between text-[11px]">
        <span style={{ color: 'var(--gb-text-muted)' }}>轮次质量跃迁</span>
        <span className="gb-nums font-medium" style={{ color: 'var(--gb-text)' }}>
          {scores.join(' → ')}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-[74px] w-full"
        role="img"
        aria-label={`评分跃迁曲线：${scores.join(' 到 ')} 分`}
      >
        <line
          x1={padX}
          y1={padTop}
          x2={width - padX}
          y2={padTop}
          stroke="var(--gb-border)"
          strokeDasharray="3 3"
        />
        <line
          x1={padX}
          y1={padTop + innerH}
          x2={width - padX}
          y2={padTop + innerH}
          stroke="var(--gb-border)"
        />
        {points.length > 1 && (
          <polyline
            fill="none"
            stroke="var(--gb-emerald)"
            strokeWidth="1.8"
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
                r={isFinal ? 4 : 3}
                fill={isFinal ? 'var(--gb-emerald)' : 'var(--gb-surface)'}
                stroke={isFinal ? 'var(--gb-emerald)' : 'var(--gb-amber)'}
                strokeWidth="1.75"
              />
              <text
                x={pt.x}
                y={pt.y - 7}
                textAnchor="middle"
                fill="var(--gb-text)"
                fontSize="10"
                fontFamily="var(--gb-font-mono)"
                fontWeight={isFinal ? '600' : '500'}
              >
                {pt.score}
              </text>
              <text
                x={pt.x}
                y={height - 4}
                textAnchor="middle"
                fill="var(--gb-text-muted)"
                fontSize="9.5"
                fontFamily="var(--gb-font-mono)"
              >
                R{pt.round}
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
    // 1) During active live replay, strictly reflect live streaming critic rounds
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

    // 2) If an explicit verificationTrace is passed, it is the single source of truth
    if (verificationTrace && verificationTrace.scoreProgression.length > 0) {
      return verificationTrace;
    }

    // 3) If depth is explicitly controlled or selected by user, use depth-aligned trace
    if (reasoningDepth !== undefined || userToggledDepth) {
      return buildDemoVerificationTrace(activeDepth, state);
    }

    // 4) Standalone fallback: derive cleanly from state.criticRounds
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

  // Compute radar vectors anchored strictly to firstScore & finalScore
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

  // Available round tabs from challengerFindings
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

  // Observe host theme & studio data-gb-theme changes so ECharts stays in parity
  useEffect(() => {
    const el = radarContainerRef.current;
    if (!el || typeof MutationObserver === 'undefined') return;

    const studio = el.closest('.gb-studio');
    const observer = new MutationObserver(() => {
      setThemeRevision((prev) => prev + 1);
    });

    if (studio) {
      observer.observe(studio, {
        attributes: true,
        attributeFilter: ['data-gb-theme', 'class'],
      });
    }
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    });

    return () => observer.disconnect();
  }, []);

  // Initialize ECharts instance once + ResizeObserver
  useEffect(() => {
    if (IS_JSDOM) return;
    const container = radarContainerRef.current;
    if (!container) return;

    let resizeObserver: ResizeObserver | null = null;
    let rafId: number | null = null;

    try {
      const instance = echarts.init(container, undefined, { renderer: 'canvas' });
      chartInstanceRef.current = instance;

      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver((entries) => {
          const width = entries[0]?.contentRect.width ?? container.clientWidth;
          setIsCompactRadar(width > 0 && width < 360);
          if (rafId !== null) window.cancelAnimationFrame(rafId);
          rafId = window.requestAnimationFrame(() => {
            chartInstanceRef.current?.resize();
          });
        });
        resizeObserver.observe(container);
      }
    } catch {
      chartInstanceRef.current = null;
    }

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      chartInstanceRef.current?.dispose();
      chartInstanceRef.current = null;
    };
  }, []);

  // Sync ECharts 5D radar cleanly with single-source scores and theme palette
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
          symbolSize: 5,
          lineStyle: {
            color: palette.amber,
            width: 1.75,
            type: 'dashed',
          },
          itemStyle: {
            color: palette.amber,
            borderColor: palette.tooltipBg,
            borderWidth: 1.5,
          },
          areaStyle: {
            color: palette.amberArea,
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
          symbolSize: 5.5,
          lineStyle: {
            color: palette.cyan,
            width: 2.2,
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
            padding: [8, 10],
            textStyle: {
              color: palette.text,
              fontSize: 12,
            },
          },
          legend: {
            bottom: 0,
            itemWidth: 12,
            itemHeight: 8,
            itemGap: 14,
            textStyle: {
              color: palette.textSecondary,
              fontSize: 11,
            },
          },
          radar: {
            center: ['50%', '46%'],
            radius: isCompactRadar ? '48%' : '54%',
            splitNumber: 4,
            axisNameGap: 6,
            indicator: DIMENSION_META.map((dim) => ({
              name: dim.label,
              max: 100,
            })),
            axisName: {
              color: palette.text,
              fontSize: isCompactRadar ? 10.5 : 11,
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
      aria-label="红蓝对抗自检与推理深度"
      className={cn('space-y-5', className)}
    >
      {/* Header Row: Title + AI Reasoning Depth Switcher + Unified Score Readout */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--gb-text-secondary)]" />
            <h3
              className="text-sm font-semibold tracking-tight"
              style={{ color: 'var(--gb-text)' }}
            >
              红蓝对抗自检
            </h3>
            {finalScore !== undefined && (
              <span
                className="gb-nums inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold"
                style={{
                  backgroundColor:
                    finalScore >= passThreshold
                      ? 'var(--gb-emerald-soft)'
                      : 'var(--gb-amber-soft)',
                  color:
                    finalScore >= passThreshold
                      ? 'var(--gb-emerald)'
                      : 'var(--gb-amber)',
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
          </div>
          <p className="text-xs" style={{ color: 'var(--gb-text-muted)' }}>
            {depthProfile.summary}
          </p>
        </div>

        {/* AI 思考深度 3-Segment Switcher */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2">
            <span className="text-xs" style={{ color: 'var(--gb-text-muted)' }}>
              AI 思考深度
            </span>
            <div
              role="radiogroup"
              aria-label="AI 思考深度"
              className="inline-flex items-center rounded-lg border p-0.5"
              style={{
                borderColor: 'var(--gb-border-strong)',
                backgroundColor: 'var(--gb-surface-subtle)',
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
                    className="relative cursor-pointer rounded-md px-3 py-1 text-xs font-medium transition-colors"
                    style={{
                      color: isActive ? 'var(--gb-text)' : 'var(--gb-text-secondary)',
                    }}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="gb-depth-active-pill"
                        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                        className="absolute inset-0 rounded-md border"
                        style={{
                          backgroundColor: 'var(--gb-surface-elevated)',
                          borderColor: 'var(--gb-border-strong)',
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
              className="gb-btn-ghost h-8 px-3 text-xs"
            >
              <Play className="h-4 w-4" />
              {state.isReplaying ? '推演中…' : '重演自检'}
            </button>
          )}
        </div>
      </div>

      {/* Main 2-Column Flat Hairline Arena (Container-Aware Stacking at Narrow Widths) */}
      <div
        className="gb-split-arena overflow-hidden rounded-xl border"
        style={{
          borderColor: 'var(--gb-border)',
          backgroundColor: 'var(--gb-surface)',
        }}
      >
        {/* Left: Score Progression Curve + 5D ECharts Radar + Dimension Breakdown */}
        <div
          className="flex min-w-0 flex-col gap-4 p-5"
          style={{ borderColor: 'var(--gb-border)' }}
        >
          <ScoreProgressionCurve scores={scoreProgression} />

          <div className="gb-radar-shell p-1.5">
            <div
              ref={radarContainerRef}
              role="img"
              aria-label="红蓝审稿五维质量雷达图"
              className="h-[250px] min-h-[250px] w-full"
            />
          </div>

          {radarDimensions.final && (
            <div className="space-y-2 pt-1">
              {DIMENSION_META.map((dim) => {
                const vInit = radarDimensions.initial?.[dim.key];
                const vFinal = radarDimensions.final?.[dim.key] ?? 0;
                const delta = vInit !== undefined ? vFinal - vInit : undefined;
                return (
                  <div
                    key={dim.key}
                    className="flex items-center justify-between gap-3 text-xs"
                  >
                    <span style={{ color: 'var(--gb-text-secondary)' }}>{dim.label}</span>
                    <div className="flex flex-1 items-center gap-2.5">
                      <div
                        className="h-1.5 flex-1 overflow-hidden rounded-full"
                        style={{ backgroundColor: 'var(--gb-track-bg)' }}
                      >
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${Math.min(100, vFinal)}%`,
                            backgroundColor:
                              vFinal >= passThreshold
                                ? 'var(--gb-emerald)'
                                : 'var(--gb-amber)',
                          }}
                        />
                      </div>
                      <span
                        className="gb-nums w-16 text-right text-[11px]"
                        style={{ color: 'var(--gb-text)' }}
                      >
                        {vInit !== undefined ? `${vInit}→${vFinal}` : `${vFinal}`}
                        {delta !== undefined && delta > 0 && (
                          <span
                            className="ml-1"
                            style={{ color: 'var(--gb-emerald)' }}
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

        {/* Right: Challenger 挑刺 → 修补对比 (Flat Divide-Y Hairline List) */}
        <div
          className="gb-split-arena-right flex min-w-0 flex-col p-5"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Wrench className="h-4 w-4 text-[var(--gb-text-secondary)]" />
              <span
                className="text-xs font-semibold"
                style={{ color: 'var(--gb-text)' }}
              >
                挑刺与自动修补记录
              </span>
              <span className="gb-nums text-xs" style={{ color: 'var(--gb-text-muted)' }}>
                {unified.roundsRun} 轮 · {unified.challengerFindings.length} 项
              </span>
            </div>

            {findingRounds.length > 1 && (
              <div
                role="tablist"
                aria-label="审稿轮次切换"
                className="inline-flex items-center gap-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={selectedRoundFilter === 'all'}
                  onClick={() => setSelectedRoundFilter('all')}
                  className="cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium transition-colors"
                  style={{
                    backgroundColor:
                      selectedRoundFilter === 'all'
                        ? 'var(--gb-surface-elevated)'
                        : 'transparent',
                    color:
                      selectedRoundFilter === 'all'
                        ? 'var(--gb-text)'
                        : 'var(--gb-text-muted)',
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
                      className="gb-nums cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium transition-colors"
                      style={{
                        backgroundColor: isSelected
                          ? 'var(--gb-surface-elevated)'
                          : 'transparent',
                        color: isSelected ? 'var(--gb-text)' : 'var(--gb-text-muted)',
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
              className="divide-y divide-[var(--gb-border)]"
              style={{ borderColor: 'var(--gb-border)' }}
            >
              {visibleFindings.length > 0 ? (
                visibleFindings.map((finding, idx) => (
                  <article
                    key={`${finding.round}-${finding.scenario}-${idx}`}
                    className="space-y-2 py-3.5 first:pt-1 last:pb-1"
                    style={{ borderColor: 'var(--gb-border)' }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className="text-[13px] font-medium"
                        style={{ color: 'var(--gb-text)' }}
                      >
                        {finding.scenario}
                      </span>
                      <span
                        className="gb-nums text-[11px]"
                        style={{ color: 'var(--gb-text-muted)' }}
                      >
                        第 {finding.round} 轮
                      </span>
                    </div>

                    <div className="flex items-start gap-2 text-xs leading-relaxed">
                      <AlertCircle
                        className="mt-0.5 h-3.5 w-3.5 shrink-0"
                        style={{ color: 'var(--gb-amber)' }}
                      />
                      <p style={{ color: 'var(--gb-text-secondary)' }}>
                        <span
                          className="mr-1.5 font-medium"
                          style={{ color: 'var(--gb-text)' }}
                        >
                          发现的问题：
                        </span>
                        {finding.issue}
                      </p>
                    </div>

                    <div className="flex items-start gap-2 text-xs leading-relaxed">
                      <Check
                        className="mt-0.5 h-3.5 w-3.5 shrink-0"
                        style={{ color: 'var(--gb-emerald)' }}
                      />
                      <p style={{ color: 'var(--gb-text-secondary)' }}>
                        <span
                          className="mr-1.5 font-medium"
                          style={{ color: 'var(--gb-emerald)' }}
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
                  className="py-10 text-center text-xs"
                  style={{ color: 'var(--gb-text-muted)' }}
                >
                  点击「重放推演」查看每一轮的隐患排查与自动修补过程。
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
              className="gb-xray-panel space-y-4 p-4 text-xs"
              data-testid="critic-xray-proofs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-medium" style={{ color: 'var(--gb-cyan)' }}>
                  <Layers className="h-4 w-4" />
                  <span>数学约束证明轨迹</span>
                </div>
                <span style={{ color: 'var(--gb-text-muted)' }}>
                  depth={unified.depth} · rounds={unified.roundsRun} · scores=[
                  {scoreProgression.join(', ')}]
                </span>
              </div>

              {unified.constraintProofs.length > 0 && (
                <div className="gb-proofs-grid">
                  {unified.constraintProofs.map((proof) => {
                    const meta = getConstraintStatusMeta(proof.status);
                    return (
                      <div
                        key={proof.rule}
                        className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2"
                        style={{
                          borderColor: 'var(--gb-border)',
                          backgroundColor: 'var(--gb-surface)',
                        }}
                      >
                        <div className="min-w-0">
                          <div
                            className="truncate text-[11px] font-medium"
                            style={{ color: 'var(--gb-text)' }}
                            title={proof.rule}
                          >
                            {proof.rule}
                          </div>
                          <div
                            className="text-[10px]"
                            style={{ color: 'var(--gb-text-muted)' }}
                          >
                            已核验 {proof.checkedCount} 项
                          </div>
                        </div>
                        <span
                          className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium"
                          style={{ backgroundColor: meta.bg, color: meta.color }}
                        >
                          <CheckCircle2 className="h-3 w-3" />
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
                  style={{ borderColor: 'var(--gb-border)' }}
                >
                  <div
                    className="mb-1.5 text-[11px]"
                    style={{ color: 'var(--gb-text-muted)' }}
                  >
                    约束收敛步序
                  </div>
                  <ol className="flex flex-wrap items-center gap-2 text-[11px]">
                    {unified.musSteps.map((step, index) => (
                      <li
                        key={`mus-step-${index}`}
                        className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1"
                        style={{
                          borderColor: 'var(--gb-border)',
                          backgroundColor: 'var(--gb-surface)',
                          color: 'var(--gb-text-secondary)',
                        }}
                      >
                        <span style={{ color: 'var(--gb-cyan)' }}>{index + 1}.</span>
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
