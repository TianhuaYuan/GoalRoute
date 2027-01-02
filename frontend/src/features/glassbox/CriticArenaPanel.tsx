import { clsx, type ClassValue } from 'clsx';
import * as echarts from 'echarts';
import {
  ArrowRight,
  CheckCircle2,
  Flame,
  Play,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Swords,
  TrendingUp,
  Wrench,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { twMerge } from 'tailwind-merge';
import type { GlassboxEventState } from './glassboxEventReducer';
import type { CriticDimensions, CriticEvalEventPayload, CriticFinding } from './types';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const IS_JSDOM =
  typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);

export interface CriticArenaPanelProps {
  state: GlassboxEventState;
  onTriggerReplay?: () => void;
  className?: string;
}

const DIMENSION_META: ReadonlyArray<{
  key: keyof CriticDimensions;
  label: string;
  english: string;
}> = [
  { key: 'feasibility', label: '可行性', english: 'Feasibility' },
  { key: 'capacity', label: '容量', english: 'Capacity' },
  { key: 'clarity', label: '清晰度', english: 'Clarity' },
  { key: 'dependency', label: '依赖', english: 'Dependency' },
  { key: 'realism', label: '现实度', english: 'Realism' },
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

  const isLight = gbTheme === 'light' || (gbTheme === 'auto' && isHostLight);

  // ZRender-safe hex/rgba values calibrated to F1 Obsidian Precision & Alabaster Editorial
  if (isLight) {
    return {
      isLight: true,
      text: '#0f172a',
      textSecondary: '#475569',
      gridLine: 'rgba(15, 23, 42, 0.10)',
      axisLine: 'rgba(15, 23, 42, 0.14)',
      splitArea: ['rgba(248, 250, 252, 0.72)', 'rgba(241, 245, 249, 0.45)'],
      tooltipBg: '#ffffff',
      tooltipBorder: 'rgba(15, 23, 42, 0.14)',
      tooltipShadow: '0 10px 28px -8px rgba(15, 23, 42, 0.18)',
      amber: '#b45309',
      amberArea: 'rgba(180, 83, 9, 0.12)',
      cyan: '#0369a1',
      emerald: '#047857',
      rev1AreaStart: 'rgba(3, 105, 161, 0.25)',
      rev1AreaEnd: 'rgba(4, 120, 87, 0.15)',
      rev1Glow: 'rgba(3, 105, 161, 0.22)',
    };
  }

  return {
    isLight: false,
    text: '#f1f4fa',
    textSecondary: '#a6b0c4',
    gridLine: 'rgba(255, 255, 255, 0.11)',
    axisLine: 'rgba(255, 255, 255, 0.15)',
    splitArea: ['rgba(18, 22, 34, 0.44)', 'rgba(28, 34, 52, 0.24)'],
    tooltipBg: '#181c28',
    tooltipBorder: 'rgba(255, 255, 255, 0.14)',
    tooltipShadow: '0 14px 36px -10px rgba(0, 0, 0, 0.65)',
    amber: '#f5b82e',
    amberArea: 'rgba(245, 184, 46, 0.15)',
    cyan: '#2ad4ee',
    emerald: '#38d39f',
    rev1AreaStart: 'rgba(42, 212, 238, 0.34)',
    rev1AreaEnd: 'rgba(56, 211, 159, 0.18)',
    rev1Glow: 'rgba(42, 212, 238, 0.42)',
  };
}

const BLUE_TEAM_DIFF_POINTS = [
  {
    metric: 'W2 峰值周负载',
    before: '126% (378m / 300m)',
    after: '78% (234m / 300m)',
    fixTag: '拆分 180m → 90m+90m',
  },
  {
    metric: 't2 → t3 关键依赖缓冲',
    before: '0 天（紧贴同日）',
    after: '2 天安全缓冲窗',
    fixTag: '插入 2d 依赖隔离',
  },
  {
    metric: '周四单日排程上限',
    before: '155m（越界 +35m）',
    after: '105m（≤120m 红线）',
    fixTag: '溢出迁至周六上午',
  },
  {
    metric: 'CP-SAT 数学收敛性',
    before: 'FEASIBLE · gap 4.2%',
    after: 'OPTIMAL · gap 0.0%',
    fixTag: '3 套 Pareto 变体就绪',
  },
] as const;

export function CriticArenaPanel({
  state,
  onTriggerReplay,
  className,
}: CriticArenaPanelProps) {
  const radarContainerRef = useRef<HTMLDivElement>(null);
  const chartInstanceRef = useRef<echarts.ECharts | null>(null);
  const [selectedRoundNumber, setSelectedRoundNumber] = useState<number | null>(null);
  const [themeRevision, setThemeRevision] = useState(0);

  const rounds = state.criticRounds;
  const round1: CriticEvalEventPayload | undefined = rounds[0];
  const round2: CriticEvalEventPayload | undefined = rounds[1];
  const latestRound = state.latestCritic ?? rounds[rounds.length - 1];

  const activeRound: CriticEvalEventPayload | undefined = useMemo(() => {
    if (rounds.length === 0) return undefined;
    if (state.isReplaying && latestRound) {
      return latestRound;
    }
    if (selectedRoundNumber !== null) {
      const matched = rounds.find((item) => item.round === selectedRoundNumber);
      if (matched) return matched;
    }
    // Default to the first revised round so Red-Team attack cards are immediately inspectable
    return rounds.find((item) => item.status === 'revise') ?? latestRound;
  }, [latestRound, rounds, selectedRoundNumber, state.isReplaying]);

  const scoreDelta =
    round1 && round2 ? round2.overallScore - round1.overallScore : undefined;
  const passThreshold = latestRound?.passScore ?? 78;
  const isApproved = latestRound?.status === 'approve';

  // Observe Obsidian Dark <-> Alabaster Light toggles so ECharts re-styles with zero stale colors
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

  // Initialize ECharts 6 once + bind ResizeObserver (smooth live polygon updates without flicker)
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
        resizeObserver = new ResizeObserver(() => {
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

  // Update ECharts 6 Five-Dimension Quality Radar options smoothly on data or theme change
  useEffect(() => {
    if (IS_JSDOM) return;
    const container = radarContainerRef.current;
    const chart = chartInstanceRef.current;
    if (!container || !chart) return;

    try {
      const palette = readThemePalette(container);
      const rev1Gradient = new echarts.graphic.LinearGradient(0, 0, 1, 1, [
        { offset: 0, color: palette.rev1AreaStart },
        { offset: 1, color: palette.rev1AreaEnd },
      ]);

      const seriesData: Array<Record<string, unknown>> = [];

      if (round1) {
        seriesData.push({
          value: toRadarVector(round1.scores),
          name: `Rev #0 驳回 ${round1.overallScore}分`,
          symbol: 'circle',
          symbolSize: 5.5,
          lineStyle: {
            color: palette.amber,
            width: 2,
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

      if (round2) {
        seriesData.push({
          value: toRadarVector(round2.scores),
          name: `Rev #1 放行 ${round2.overallScore}分`,
          symbol: 'circle',
          symbolSize: 6.5,
          lineStyle: {
            color: palette.cyan,
            width: 2.6,
            type: 'solid',
            shadowBlur: palette.isLight ? 8 : 14,
            shadowColor: palette.rev1Glow,
          },
          itemStyle: {
            color: palette.emerald,
            borderColor: palette.tooltipBg,
            borderWidth: 1.5,
          },
          areaStyle: {
            color: rev1Gradient,
          },
        });
      }

      chart.setOption(
        {
          backgroundColor: 'transparent',
          animation: true,
          animationDuration: 750,
          animationDurationUpdate: 520,
          animationEasing: 'cubicOut',
          animationEasingUpdate: 'cubicOut',
          tooltip: {
            trigger: 'item',
            confine: true,
            backgroundColor: palette.tooltipBg,
            borderColor: palette.tooltipBorder,
            borderWidth: 1,
            padding: [10, 12],
            extraCssText: `border-radius: 10px; box-shadow: ${palette.tooltipShadow};`,
            textStyle: {
              color: palette.text,
              fontSize: 12,
            },
            formatter: (params: { name?: string; value?: number[]; color?: string }) => {
              const vals = Array.isArray(params.value) ? params.value : [];
              const header = `<div style="font-weight:600;margin-bottom:6px;display:flex;align-items:center;gap:6px;color:${palette.text}">
                <span style="display:inline-block;width:8px;height:8px;border-radius:999px;background:${params.color ?? palette.cyan}"></span>
                <span>${params.name ?? ''}</span>
              </div>`;
              const rows = DIMENSION_META.map((dim, idx) => {
                const score = vals[idx] ?? 0;
                const r1Val = round1?.scores[dim.key];
                const isR2Series = Boolean(round2 && params.name?.includes('Rev #1'));
                const deltaHtml =
                  isR2Series && typeof r1Val === 'number'
                    ? `<span style="color:${palette.emerald};font-weight:600;margin-left:6px">+${score - r1Val}</span>`
                    : '';
                return `<div style="display:flex;justify-content:space-between;gap:16px;font-size:11.5px;line-height:1.65">
                  <span style="color:${palette.textSecondary}">${dim.label}</span>
                  <span style="font-family:var(--gb-font-mono,monospace);font-variant-numeric:tabular-nums;font-weight:600;color:${palette.text}">${score}${deltaHtml}</span>
                </div>`;
              }).join('');
              return header + rows;
            },
          },
          legend: {
            bottom: 2,
            itemWidth: 14,
            itemHeight: 8,
            itemGap: 16,
            textStyle: {
              color: palette.textSecondary,
              fontSize: 11,
              fontWeight: 500,
            },
          },
          radar: {
            center: ['50%', '46%'],
            radius: '61%',
            splitNumber: 4,
            axisNameGap: 10,
            indicator: DIMENSION_META.map((dim) => ({
              name: dim.label,
              max: 100,
            })),
            axisName: {
              color: palette.text,
              fontSize: 11.5,
              fontWeight: 600,
            },
            axisLine: {
              lineStyle: { color: palette.axisLine },
            },
            splitLine: {
              lineStyle: { color: palette.gridLine, width: 1 },
            },
            splitArea: {
              areaStyle: {
                color: palette.splitArea,
              },
            },
          },
          series: [
            {
              type: 'radar',
              emphasis: {
                lineStyle: { width: 3 },
              },
              data: seriesData,
            },
          ],
        },
        { notMerge: true },
      );
    } catch {
      // Gracefully ignore canvas errors in unsupported environments
    }
  }, [round1, round2, themeRevision]);

  return (
    <section
      aria-label="红蓝对抗审稿庭与五维质量雷达"
      className={cn('gb-card gb-card-sheen p-4 sm:p-5', className)}
    >
      {/* Header Bar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border"
            style={{
              background: 'var(--gb-amber-soft)',
              borderColor: 'color-mix(in oklch, var(--gb-amber) 42%, transparent)',
              color: 'var(--gb-amber)',
            }}
          >
            <Swords className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3
                className="text-sm font-semibold tracking-tight sm:text-[15px]"
                style={{ color: 'var(--gb-text)' }}
              >
                红蓝对抗审稿庭 · Critic Quality Arena
              </h3>
              <span
                className="gb-nums rounded-full px-2 py-0.5 text-[10px] font-semibold"
                style={{
                  background: isApproved
                    ? 'var(--gb-emerald-soft)'
                    : 'var(--gb-amber-soft)',
                  border: isApproved
                    ? '1px solid color-mix(in oklch, var(--gb-emerald) 44%, transparent)'
                    : '1px solid color-mix(in oklch, var(--gb-amber) 44%, transparent)',
                  color: isApproved ? 'var(--gb-emerald)' : 'var(--gb-amber)',
                }}
              >
                PASS ≥ {passThreshold}
              </span>
            </div>
            <p
              className="mt-0.5 text-[11px]"
              style={{ color: 'var(--gb-text-muted)' }}
            >
              红方对抗场景攻击暴露隐患 · 蓝方按最小修改建议定向自检修复并抬升五维质量面积
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {round1 && round2 && (
            <div
              className="gb-nums inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold"
              style={{
                background: 'var(--gb-emerald-soft)',
                borderColor: 'color-mix(in oklch, var(--gb-emerald) 42%, transparent)',
                color: 'var(--gb-emerald)',
              }}
            >
              <TrendingUp className="h-3.5 w-3.5" />
              <span>
                {round1.overallScore} → {round2.overallScore}
              </span>
              {scoreDelta !== undefined && (
                <span
                  className="rounded px-1.5 py-0.5 text-[10px]"
                  style={{
                    background:
                      'color-mix(in oklch, var(--gb-emerald) 18%, var(--gb-surface))',
                  }}
                >
                  +{scoreDelta}分
                </span>
              )}
            </div>
          )}

          {onTriggerReplay && (
            <button
              type="button"
              onClick={onTriggerReplay}
              disabled={state.isReplaying}
              className="gb-cta-primary rounded-lg px-3 py-1.5 text-xs"
            >
              <Play className="h-3.5 w-3.5" />
              {state.isReplaying ? '红蓝对抗推演中…' : '重演红蓝对抗'}
            </button>
          )}
        </div>
      </div>

      {/* Main 2-Column Arena */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left Column: ECharts 6 Five-Dimension Radar + Animated Dimension Jump Bars */}
        <div
          className="flex flex-col rounded-xl border p-3.5 lg:col-span-5"
          style={{
            background: 'var(--gb-surface-subtle)',
            borderColor: 'var(--gb-border)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <div
                className="text-xs font-semibold tracking-tight"
                style={{ color: 'var(--gb-text)' }}
              >
                五维质量雷达图 · ECharts 6
              </div>
              <div
                className="text-[10px]"
                style={{ color: 'var(--gb-text-muted)' }}
              >
                虚线琥珀 Rev #0 初稿 vs 实线青绿 Rev #1 自检后
              </div>
            </div>
            {latestRound && (
              <span
                className="gb-nums rounded-md border px-2 py-0.5 text-[11px] font-semibold"
                style={{
                  background:
                    latestRound.status === 'approve'
                      ? 'var(--gb-emerald-soft)'
                      : 'var(--gb-amber-soft)',
                  borderColor:
                    latestRound.status === 'approve'
                      ? 'color-mix(in oklch, var(--gb-emerald) 38%, transparent)'
                      : 'color-mix(in oklch, var(--gb-amber) 38%, transparent)',
                  color:
                    latestRound.status === 'approve'
                      ? 'var(--gb-emerald)'
                      : 'var(--gb-amber)',
                }}
              >
                {latestRound.overallScore} / 100
              </span>
            )}
          </div>

          {/* Subtle Radial Telemetry Shell around ECharts 6 Radar */}
          <div className="gb-radar-shell mt-2.5 p-1">
            <div
              ref={radarContainerRef}
              role="img"
              aria-label="红蓝审稿五维质量雷达图"
              className="h-[296px] min-h-[296px] w-full"
            />
          </div>

          {/* Accessible Numeric Dimension Breakdown + Animated Score Deltas */}
          <div
            className="mt-2.5 rounded-lg border p-2.5"
            style={{
              background: 'var(--gb-surface)',
              borderColor: 'var(--gb-border)',
            }}
          >
            <div className="mb-2 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider">
              <span style={{ color: 'var(--gb-text-muted)' }}>五维量化跃迁</span>
              <span
                className="gb-nums"
                style={{ color: 'var(--gb-text-secondary)' }}
              >
                {round1 && round2
                  ? `${round1.overallScore} → ${round2.overallScore} (+${round2.overallScore - round1.overallScore}分)`
                  : latestRound
                    ? `Round ${latestRound.round} · ${latestRound.overallScore}分`
                    : '等待评估'}
              </span>
            </div>

            <div className="space-y-2.5">
              {DIMENSION_META.map((dim, idx) => {
                const v1 = round1?.scores[dim.key];
                const v2 = round2?.scores[dim.key];
                const delta = v1 !== undefined && v2 !== undefined ? v2 - v1 : undefined;
                const current = v2 ?? v1 ?? 0;

                return (
                  <div key={dim.key} className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="font-medium"
                          style={{ color: 'var(--gb-text)' }}
                        >
                          {dim.label}
                        </span>
                        <span
                          className="gb-nums text-[9.5px]"
                          style={{ color: 'var(--gb-text-muted)' }}
                        >
                          {dim.english}
                        </span>
                      </div>
                      <div className="gb-nums flex items-center gap-1.5 text-[11px]">
                        {v1 !== undefined && (
                          <span style={{ color: 'var(--gb-amber)' }}>{v1}</span>
                        )}
                        {v2 !== undefined && (
                          <>
                            <span style={{ color: 'var(--gb-text-muted)' }}>→</span>
                            <span
                              className="font-semibold"
                              style={{ color: 'var(--gb-cyan)' }}
                            >
                              {v2}
                            </span>
                          </>
                        )}
                        {delta !== undefined && (
                          <span
                            className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                            style={{
                              background: 'var(--gb-emerald-soft)',
                              color: 'var(--gb-emerald)',
                            }}
                          >
                            +{delta}
                          </span>
                        )}
                      </div>
                    </div>

                    <div
                      className="relative h-2 w-full overflow-hidden rounded-full border"
                      style={{
                        background: 'var(--gb-track-bg)',
                        borderColor: 'var(--gb-border)',
                      }}
                    >
                      {v1 !== undefined && (
                        <motion.div
                          initial={IS_JSDOM ? false : { width: 0 }}
                          animate={{ width: `${Math.min(100, v1)}%` }}
                          transition={{
                            duration: 0.45,
                            delay: idx * 0.04,
                            ease: [0.22, 1, 0.36, 1],
                          }}
                          className="absolute inset-y-0 left-0 rounded-full opacity-45"
                          style={{ background: 'var(--gb-amber)' }}
                        />
                      )}
                      <motion.div
                        initial={IS_JSDOM ? false : { width: `${Math.min(100, v1 ?? 0)}%` }}
                        animate={{ width: `${Math.min(100, current)}%` }}
                        transition={{
                          duration: 0.65,
                          delay: 0.08 + idx * 0.05,
                          ease: [0.22, 1, 0.36, 1],
                        }}
                        className="absolute inset-y-0 left-0 rounded-full"
                        style={{
                          background:
                            v2 !== undefined
                              ? 'linear-gradient(90deg, var(--gb-cyan), var(--gb-emerald))'
                              : 'var(--gb-amber)',
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Column: Red-Blue Adversarial Arena */}
        <div className="flex flex-col gap-3.5 lg:col-span-7">
          {/* Round Switcher Pills */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="tablist"
              aria-label="审稿轮次切换"
              className="inline-flex flex-wrap items-center gap-1.5 rounded-xl border p-1"
              style={{
                background: 'var(--gb-surface-subtle)',
                borderColor: 'var(--gb-border)',
              }}
            >
              {rounds.length === 0 ? (
                <span
                  className="px-2.5 py-1 text-xs"
                  style={{ color: 'var(--gb-text-muted)' }}
                >
                  等待 Critic 审稿事件…
                </span>
              ) : (
                rounds.map((round) => {
                  const isSelected = activeRound?.round === round.round;
                  const isPass = round.status === 'approve';
                  return (
                    <button
                      key={round.round}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      onClick={() => setSelectedRoundNumber(round.round)}
                      className="gb-nums relative inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold transition-colors"
                      style={{
                        color: isSelected
                          ? 'var(--gb-text)'
                          : 'var(--gb-text-secondary)',
                      }}
                    >
                      {isSelected && (
                        <motion.span
                          layoutId="critic-round-pill"
                          className="absolute inset-0 rounded-lg"
                          style={{
                            background: 'var(--gb-surface-elevated)',
                            border: isPass
                              ? '1px solid color-mix(in oklch, var(--gb-emerald) 52%, transparent)'
                              : '1px solid color-mix(in oklch, var(--gb-amber) 52%, transparent)',
                            boxShadow: 'inset 0 1px 0 0 var(--gb-specular-top)',
                          }}
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        />
                      )}
                      <span className="relative z-10 inline-flex items-center gap-1.5">
                        {isPass ? (
                          <ShieldCheck
                            className="h-3.5 w-3.5"
                            style={{ color: 'var(--gb-emerald)' }}
                          />
                        ) : (
                          <Flame
                            className="h-3.5 w-3.5"
                            style={{ color: 'var(--gb-amber)' }}
                          />
                        )}
                        Round {round.round} · {isPass ? '放行' : '驳回'} {round.overallScore}分
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            {activeRound && (
              <span
                className="gb-nums text-[11px]"
                style={{ color: 'var(--gb-text-muted)' }}
              >
                {activeRound.status === 'revise'
                  ? `检出 ${activeRound.findings.length} 项高危漏洞 · 触发 Rev #1 重排`
                  : `${activeRound.findings.length} 项复验全部闭环`}
              </span>
            )}
          </div>

          {/* Red-Team Attack Cards */}
          <div
            className="rounded-xl border p-3.5"
            style={{
              background: 'var(--gb-surface-subtle)',
              borderColor: 'var(--gb-border)',
            }}
          >
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                {activeRound?.status === 'approve' ? (
                  <ShieldCheck
                    className="h-4 w-4"
                    style={{ color: 'var(--gb-emerald)' }}
                  />
                ) : (
                  <ShieldAlert
                    className="h-4 w-4"
                    style={{ color: 'var(--gb-crimson)' }}
                  />
                )}
                <span style={{ color: 'var(--gb-text)' }}>
                  {activeRound?.status === 'approve'
                    ? '红方对抗复验记录（已全部闭环）'
                    : '红方场景攻击漏洞（Red-Team Vulnerabilities）'}
                </span>
              </div>
              {activeRound && (
                <span
                  className="gb-nums rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase"
                  style={{
                    background:
                      activeRound.status === 'approve'
                        ? 'var(--gb-emerald-soft)'
                        : 'var(--gb-crimson-soft)',
                    borderColor:
                      activeRound.status === 'approve'
                        ? 'color-mix(in oklch, var(--gb-emerald) 38%, transparent)'
                        : 'color-mix(in oklch, var(--gb-crimson) 38%, transparent)',
                    color:
                      activeRound.status === 'approve'
                        ? 'var(--gb-emerald)'
                        : 'var(--gb-crimson)',
                  }}
                >
                  {activeRound.status === 'approve' ? 'VERIFIED' : 'ATTACK FINDINGS'}
                </span>
              )}
            </div>

            <AnimatePresence mode="wait">
              <motion.div
                key={activeRound ? `round-${activeRound.round}` : 'empty'}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18 }}
                className="space-y-2.5"
              >
                {activeRound && activeRound.findings.length > 0 ? (
                  activeRound.findings.map((finding: CriticFinding, idx: number) => {
                    const isLowScore = finding.score < passThreshold;
                    return (
                      <article
                        key={`${activeRound.round}-${finding.scenario}-${idx}`}
                        className="rounded-lg border p-3 transition-colors"
                        style={{
                          background: 'var(--gb-surface)',
                          borderColor: isLowScore
                            ? 'color-mix(in oklch, var(--gb-crimson) 38%, var(--gb-border))'
                            : 'color-mix(in oklch, var(--gb-emerald) 38%, var(--gb-border))',
                          borderLeftWidth: 3,
                          borderLeftColor: isLowScore
                            ? 'var(--gb-crimson)'
                            : 'var(--gb-emerald)',
                          boxShadow: 'var(--gb-shadow-card)',
                        }}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className="text-xs font-semibold tracking-tight"
                            style={{ color: 'var(--gb-text)' }}
                          >
                            {finding.scenario}
                          </span>
                          <span
                            className="gb-nums rounded-md border px-1.5 py-0.5 text-[10.5px] font-semibold"
                            style={{
                              background: isLowScore
                                ? 'var(--gb-crimson-soft)'
                                : 'var(--gb-emerald-soft)',
                              borderColor: isLowScore
                                ? 'color-mix(in oklch, var(--gb-crimson) 36%, transparent)'
                                : 'color-mix(in oklch, var(--gb-emerald) 36%, transparent)',
                              color: isLowScore
                                ? 'var(--gb-crimson)'
                                : 'var(--gb-emerald)',
                            }}
                          >
                            {finding.score} / 100
                          </span>
                        </div>

                        <p
                          className="mt-1.5 text-[11.5px] leading-relaxed"
                          style={{ color: 'var(--gb-text-secondary)' }}
                        >
                          {finding.vulnerability}
                        </p>

                        <div
                          className="mt-2 flex items-start gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px]"
                          style={{
                            background: isLowScore
                              ? 'var(--gb-amber-soft)'
                              : 'var(--gb-cyan-soft)',
                            borderColor: isLowScore
                              ? 'color-mix(in oklch, var(--gb-amber) 34%, transparent)'
                              : 'color-mix(in oklch, var(--gb-cyan) 32%, transparent)',
                          }}
                        >
                          <Wrench
                            className="mt-0.5 h-3.5 w-3.5 shrink-0"
                            style={{
                              color: isLowScore ? 'var(--gb-amber)' : 'var(--gb-cyan)',
                            }}
                          />
                          <div className="min-w-0">
                            <span
                              className="gb-nums mr-1.5 text-[10px] font-semibold"
                              style={{
                                color: isLowScore ? 'var(--gb-amber)' : 'var(--gb-cyan)',
                              }}
                            >
                              最小修改建议
                            </span>
                            <span style={{ color: 'var(--gb-text)' }}>
                              {finding.minimumChange}
                            </span>
                          </div>
                        </div>
                      </article>
                    );
                  })
                ) : (
                  <div
                    className="rounded-lg border border-dashed py-6 text-center text-xs"
                    style={{
                      borderColor: 'var(--gb-border-strong)',
                      color: 'var(--gb-text-muted)',
                    }}
                  >
                    点击“重演红蓝对抗”或发起规划，查看实时红方攻击与最小修改建议。
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Blue-Team Revision Before/After Comparison */}
          <div
            className="rounded-xl border p-3.5"
            style={{
              background: 'var(--gb-surface-subtle)',
              borderColor:
                round2?.status === 'approve'
                  ? 'color-mix(in oklch, var(--gb-emerald) 38%, var(--gb-border))'
                  : 'var(--gb-border)',
            }}
          >
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <Sparkles
                  className="h-4 w-4"
                  style={{ color: 'var(--gb-cyan)' }}
                />
                <span style={{ color: 'var(--gb-text)' }}>
                  蓝方修订前后对比（Blue-Team Self-Correction Delta）
                </span>
              </div>
              {round1 && round2 ? (
                <span
                  className="gb-nums inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold"
                  style={{
                    background: 'var(--gb-emerald-soft)',
                    borderColor: 'color-mix(in oklch, var(--gb-emerald) 38%, transparent)',
                    color: 'var(--gb-emerald)',
                  }}
                >
                  <CheckCircle2 className="h-3 w-3" />
                  {round1.overallScore} → {round2.overallScore} PASSED
                </span>
              ) : (
                <span
                  className="gb-nums text-[10.5px]"
                  style={{ color: 'var(--gb-amber)' }}
                >
                  {round1 ? '蓝方正在根据最小修改建议生成 Rev #1…' : '等待首轮审稿完成'}
                </span>
              )}
            </div>

            {round1 && round2 ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {BLUE_TEAM_DIFF_POINTS.map((row) => (
                  <div
                    key={row.metric}
                    className="rounded-lg border p-2.5"
                    style={{
                      background: 'var(--gb-surface)',
                      borderColor: 'var(--gb-border)',
                      boxShadow: 'var(--gb-shadow-card)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="text-[11px] font-semibold"
                        style={{ color: 'var(--gb-text)' }}
                      >
                        {row.metric}
                      </span>
                      <span
                        className="gb-nums rounded border px-1.5 py-0.5 text-[9.5px] font-medium"
                        style={{
                          background: 'var(--gb-cyan-soft)',
                          borderColor: 'color-mix(in oklch, var(--gb-cyan) 30%, transparent)',
                          color: 'var(--gb-cyan)',
                        }}
                      >
                        {row.fixTag}
                      </span>
                    </div>
                    <div className="gb-nums mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span
                        className="line-through opacity-80"
                        style={{ color: 'var(--gb-crimson)' }}
                      >
                        {row.before}
                      </span>
                      <ArrowRight
                        className="h-3 w-3 shrink-0"
                        style={{ color: 'var(--gb-text-muted)' }}
                      />
                      <span
                        className="font-semibold"
                        style={{ color: 'var(--gb-emerald)' }}
                      >
                        {row.after}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div
                className="rounded-lg border px-3 py-2.5 text-[11.5px]"
                style={{
                  background: 'var(--gb-surface)',
                  borderColor: 'var(--gb-border)',
                  color: 'var(--gb-text-secondary)',
                }}
              >
                {round1
                  ? '红方已驳回 Rev #0 草案，蓝方 Planner 正在应用拆分与 2d 依赖缓冲修订并重新求解 CP-SAT…'
                  : '启动演示重放即可实时观摩红方攻击与蓝方自检修正前后量化对比。'}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
