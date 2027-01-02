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
  const studioEl = el.closest('.gb-studio');
  const gbTheme = studioEl?.getAttribute('data-gb-theme');
  const isLight =
    gbTheme === 'light' ||
    (gbTheme === 'auto' &&
      !document.documentElement.classList.contains('dark') &&
      document.documentElement.getAttribute('data-theme') !== 'dark');

  // Return zrender-safe hex/rgba values matching glassbox.css tokens for both Obsidian Dark & Light
  return {
    isLight,
    text: isLight ? '#14151a' : '#f3f5f9',
    textSecondary: isLight ? '#4b505d' : '#a1a8b8',
    border: isLight ? 'rgba(17, 17, 19, 0.14)' : 'rgba(255, 255, 255, 0.14)',
    surface: isLight ? '#ffffff' : '#161923',
    amber: isLight ? '#a16207' : '#fbbf24',
    cyan: isLight ? '#036988' : '#22d3ee',
    emerald: isLight ? '#047857' : '#34d399',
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

  // Observe Obsidian Dark <-> Light theme toggles so ECharts re-renders with crisp contrast
  useEffect(() => {
    const el = radarContainerRef.current;
    if (!el || typeof MutationObserver === 'undefined') return;

    const studio = el.closest('.gb-studio');
    const observer = new MutationObserver(() => {
      setThemeRevision((prev) => prev + 1);
    });

    if (studio) {
      observer.observe(studio, { attributes: true, attributeFilter: ['data-gb-theme', 'class'] });
    }
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    });

    return () => observer.disconnect();
  }, []);

  // ECharts 6 Five-Dimension Quality Radar Chart (jsdom-safe)
  useEffect(() => {
    if (typeof navigator !== 'undefined' && navigator.userAgent.includes('jsdom')) {
      return;
    }
    const container = radarContainerRef.current;
    if (!container) return;

    let chart: echarts.ECharts | null = null;
    let resizeObserver: ResizeObserver | null = null;

    try {
      const palette = readThemePalette(container);
      chart = echarts.init(container, undefined, { renderer: 'canvas' });

      const seriesData: Array<{
        value: number[];
        name: string;
        symbol: string;
        symbolSize: number;
        lineStyle: { color: string; width: number; type?: 'dashed' | 'solid' };
        itemStyle: { color: string };
        areaStyle: { color: string };
      }> = [];

      if (round1) {
        seriesData.push({
          value: toRadarVector(round1.scores),
          name: `Rev #0 驳回 ${round1.overallScore}分`,
          symbol: 'circle',
          symbolSize: 5,
          lineStyle: { color: palette.amber, width: 2, type: 'dashed' },
          itemStyle: { color: palette.amber },
          areaStyle: {
            color: palette.isLight ? 'rgba(217, 119, 6, 0.14)' : 'rgba(245, 158, 11, 0.16)',
          },
        });
      }

      if (round2) {
        seriesData.push({
          value: toRadarVector(round2.scores),
          name: `Rev #1 放行 ${round2.overallScore}分`,
          symbol: 'circle',
          symbolSize: 6,
          lineStyle: { color: palette.cyan, width: 2.5, type: 'solid' },
          itemStyle: { color: palette.emerald },
          areaStyle: {
            color: palette.isLight ? 'rgba(2, 132, 199, 0.22)' : 'rgba(34, 211, 238, 0.26)',
          },
        });
      }

      chart.setOption({
        backgroundColor: 'transparent',
        animationDuration: 520,
        animationDurationUpdate: 420,
        tooltip: {
          trigger: 'item',
          backgroundColor: palette.surface,
          borderColor: palette.border,
          textStyle: { color: palette.text, fontSize: 12 },
        },
        legend: {
          bottom: 2,
          itemWidth: 14,
          itemHeight: 8,
          itemGap: 16,
          textStyle: { color: palette.textSecondary, fontSize: 11 },
        },
        radar: {
          center: ['50%', '46%'],
          radius: '66%',
          splitNumber: 4,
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
            lineStyle: { color: palette.border },
          },
          splitLine: {
            lineStyle: { color: palette.border },
          },
          splitArea: {
            areaStyle: {
              color: palette.isLight
                ? ['rgba(241, 245, 249, 0.55)', 'rgba(226, 232, 240, 0.28)']
                : ['rgba(15, 23, 42, 0.36)', 'rgba(30, 41, 59, 0.22)'],
            },
          },
        },
        series: [
          {
            type: 'radar',
            data: seriesData,
          },
        ],
      });

      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => {
          chart?.resize();
        });
        resizeObserver.observe(container);
      }
    } catch {
      // Gracefully skip canvas rendering in unsupported environments
    }

    return () => {
      resizeObserver?.disconnect();
      chart?.dispose();
    };
  }, [round1, round2, themeRevision]);

  return (
    <section
      aria-label="红蓝对抗审稿庭与五维质量雷达"
      className={cn('gb-card gb-card-sheen p-4 sm:p-5', className)}
    >
      {/* Header Bar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border"
            style={{
              background:
                'color-mix(in oklch, var(--gb-amber, oklch(0.80 0.16 78)) 14%, transparent)',
              borderColor:
                'color-mix(in oklch, var(--gb-amber, oklch(0.80 0.16 78)) 42%, transparent)',
              color: 'var(--gb-amber, oklch(0.80 0.16 78))',
            }}
          >
            <Swords className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3
                className="text-sm font-semibold tracking-tight sm:text-[15px]"
                style={{ color: 'var(--gb-text, oklch(0.95 0.008 255))' }}
              >
                红蓝对抗审稿庭 · Critic Quality Arena
              </h3>
              <span
                className="rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums"
                style={{
                  background: isApproved
                    ? 'color-mix(in oklch, var(--gb-emerald, oklch(0.76 0.16 158)) 16%, transparent)'
                    : 'color-mix(in oklch, var(--gb-amber, oklch(0.80 0.16 78)) 16%, transparent)',
                  border: isApproved
                    ? '1px solid color-mix(in oklch, var(--gb-emerald, oklch(0.76 0.16 158)) 48%, transparent)'
                    : '1px solid color-mix(in oklch, var(--gb-amber, oklch(0.80 0.16 78)) 48%, transparent)',
                  color: isApproved
                    ? 'var(--gb-emerald, oklch(0.76 0.16 158))'
                    : 'var(--gb-amber, oklch(0.80 0.16 78))',
                }}
              >
                PASS ≥ {passThreshold}
              </span>
            </div>
            <p
              className="mt-0.5 text-[11px]"
              style={{ color: 'var(--gb-text-muted, oklch(0.60 0.015 255))' }}
            >
              红方对抗场景攻击暴露隐患 · 蓝方按最小修改建议定向自检修复并抬升五维质量面积
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {round1 && round2 && (
            <div
              className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-xs font-semibold tabular-nums"
              style={{
                background:
                  'color-mix(in oklch, var(--gb-emerald, oklch(0.76 0.16 158)) 12%, var(--gb-surface-subtle, oklch(0.19 0.015 255)))',
                borderColor:
                  'color-mix(in oklch, var(--gb-emerald, oklch(0.76 0.16 158)) 45%, transparent)',
                color: 'var(--gb-emerald, oklch(0.76 0.16 158))',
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
                      'color-mix(in oklch, var(--gb-emerald, oklch(0.76 0.16 158)) 20%, transparent)',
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
              className="gb-shimmer-btn inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-60"
              style={{
                background: 'var(--gb-cyan-soft, oklch(0.80 0.14 205 / 0.13))',
                borderColor:
                  'color-mix(in oklch, var(--gb-cyan, oklch(0.80 0.14 205)) 48%, transparent)',
                color: 'var(--gb-cyan, oklch(0.80 0.14 205))',
              }}
            >
              <Play className="h-3.5 w-3.5" />
              {state.isReplaying ? '红蓝对抗推演中…' : '重演红蓝对抗'}
            </button>
          )}
        </div>
      </div>

      {/* Main 2-Column Arena */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left Column: ECharts 6 Five-Dimension Radar + Accessible Numeric Table */}
        <div
          className="flex flex-col rounded-xl border p-3.5 lg:col-span-5"
          style={{
            background:
              'radial-gradient(circle at 50% 28%, color-mix(in oklch, var(--gb-cyan, oklch(0.79 0.14 205)) 7%, transparent) 0%, var(--gb-surface-subtle, oklch(0.185 0.015 255)) 75%)',
            borderColor: 'var(--gb-border, oklch(0.30 0.018 255 / 0.55))',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <div
                className="text-xs font-semibold tracking-tight"
                style={{ color: 'var(--gb-text, oklch(0.95 0.008 255))' }}
              >
                五维质量雷达图 · ECharts 6
              </div>
              <div
                className="text-[10px]"
                style={{ color: 'var(--gb-text-muted, oklch(0.60 0.015 255))' }}
              >
                虚线琥珀 Rev #0 初稿 vs 实线青绿 Rev #1 自检后
              </div>
            </div>
            {latestRound && (
              <span
                className="rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums"
                style={{
                  background:
                    latestRound.status === 'approve'
                      ? 'color-mix(in oklch, var(--gb-emerald, oklch(0.76 0.16 158)) 16%, transparent)'
                      : 'color-mix(in oklch, var(--gb-amber, oklch(0.80 0.16 78)) 16%, transparent)',
                  color:
                    latestRound.status === 'approve'
                      ? 'var(--gb-emerald, oklch(0.76 0.16 158))'
                      : 'var(--gb-amber, oklch(0.80 0.16 78))',
                }}
              >
                {latestRound.overallScore} / 100
              </span>
            )}
          </div>

          <div
            ref={radarContainerRef}
            role="img"
            aria-label="红蓝审稿五维质量雷达图"
            className="mt-2 h-[300px] min-h-[300px] w-full"
          />

          {/* Accessible Numeric Dimension Breakdown + Score Deltas */}
          <div
            className="mt-2 rounded-lg border p-2.5"
            style={{
              background: 'var(--gb-surface, oklch(0.155 0.014 255))',
              borderColor: 'var(--gb-border, oklch(0.30 0.018 255 / 0.5))',
            }}
          >
            <div className="mb-2 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider">
              <span style={{ color: 'var(--gb-text-muted, oklch(0.60 0.015 255))' }}>
                五维量化跃迁
              </span>
              <span
                className="font-mono tabular-nums"
                style={{ color: 'var(--gb-text-secondary, oklch(0.76 0.014 255))' }}
              >
                {round1 && round2
                  ? `${round1.overallScore} → ${round2.overallScore} (+${round2.overallScore - round1.overallScore}分)`
                  : latestRound
                    ? `Round ${latestRound.round} · ${latestRound.overallScore}分`
                    : '等待评估'}
              </span>
            </div>

            <div className="space-y-2">
              {DIMENSION_META.map((dim) => {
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
                          style={{ color: 'var(--gb-text, oklch(0.94 0.008 255))' }}
                        >
                          {dim.label}
                        </span>
                        <span
                          className="font-mono text-[9.5px]"
                          style={{ color: 'var(--gb-text-muted, oklch(0.56 0.015 255))' }}
                        >
                          {dim.english}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
                        {v1 !== undefined && (
                          <span style={{ color: 'var(--gb-amber, oklch(0.80 0.16 78))' }}>
                            {v1}
                          </span>
                        )}
                        {v2 !== undefined && (
                          <>
                            <span style={{ color: 'var(--gb-text-muted, oklch(0.56 0.015 255))' }}>
                              →
                            </span>
                            <span
                              className="font-semibold"
                              style={{ color: 'var(--gb-cyan, oklch(0.79 0.14 205))' }}
                            >
                              {v2}
                            </span>
                          </>
                        )}
                        {delta !== undefined && (
                          <span
                            className="rounded px-1 py-0.2 text-[10px] font-semibold"
                            style={{
                              background:
                                'color-mix(in oklch, var(--gb-emerald, oklch(0.76 0.16 158)) 15%, transparent)',
                              color: 'var(--gb-emerald, oklch(0.76 0.16 158))',
                            }}
                          >
                            +{delta}
                          </span>
                        )}
                      </div>
                    </div>

                    <div
                      className="relative h-1.5 w-full overflow-hidden rounded-full"
                      style={{
                        background:
                          'color-mix(in oklch, var(--gb-border, oklch(0.32 0.018 255)) 55%, transparent)',
                      }}
                    >
                      {v1 !== undefined && (
                        <div
                          className="absolute inset-y-0 left-0 rounded-full opacity-55"
                          style={{
                            width: `${Math.min(100, v1)}%`,
                            background: 'var(--gb-amber, oklch(0.80 0.16 78))',
                          }}
                        />
                      )}
                      <div
                        className="absolute inset-y-0 left-0 rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.min(100, current)}%`,
                          background:
                            v2 !== undefined
                              ? 'linear-gradient(90deg, var(--gb-cyan, oklch(0.79 0.14 205)), var(--gb-emerald, oklch(0.76 0.16 158)))'
                              : 'var(--gb-amber, oklch(0.80 0.16 78))',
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
                background: 'var(--gb-surface-subtle, oklch(0.185 0.015 255))',
                borderColor: 'var(--gb-border, oklch(0.30 0.018 255 / 0.55))',
              }}
            >
              {rounds.length === 0 ? (
                <span
                  className="px-2.5 py-1 text-xs"
                  style={{ color: 'var(--gb-text-muted, oklch(0.60 0.015 255))' }}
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
                      className="relative inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono text-[11px] font-semibold tabular-nums transition-colors"
                      style={{
                        color: isSelected
                          ? 'var(--gb-text, oklch(0.96 0.008 255))'
                          : 'var(--gb-text-secondary, oklch(0.74 0.015 255))',
                      }}
                    >
                      {isSelected && (
                        <motion.span
                          layoutId="critic-round-pill"
                          className="absolute inset-0 rounded-lg"
                          style={{
                            background: isPass
                              ? 'color-mix(in oklch, var(--gb-emerald, oklch(0.76 0.16 158)) 18%, var(--gb-surface-elevated, oklch(0.22 0.018 255)))'
                              : 'color-mix(in oklch, var(--gb-amber, oklch(0.80 0.16 78)) 18%, var(--gb-surface-elevated, oklch(0.22 0.018 255)))',
                            border: isPass
                              ? '1px solid color-mix(in oklch, var(--gb-emerald, oklch(0.76 0.16 158)) 52%, transparent)'
                              : '1px solid color-mix(in oklch, var(--gb-amber, oklch(0.80 0.16 78)) 52%, transparent)',
                          }}
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        />
                      )}
                      <span className="relative z-10 inline-flex items-center gap-1.5">
                        {isPass ? (
                          <ShieldCheck
                            className="h-3.5 w-3.5"
                            style={{ color: 'var(--gb-emerald, oklch(0.76 0.16 158))' }}
                          />
                        ) : (
                          <Flame
                            className="h-3.5 w-3.5"
                            style={{ color: 'var(--gb-amber, oklch(0.80 0.16 78))' }}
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
                className="font-mono text-[11px] tabular-nums"
                style={{ color: 'var(--gb-text-muted, oklch(0.60 0.015 255))' }}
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
              background: 'var(--gb-surface-subtle, oklch(0.185 0.015 255))',
              borderColor: 'var(--gb-border, oklch(0.30 0.018 255 / 0.55))',
            }}
          >
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                {activeRound?.status === 'approve' ? (
                  <ShieldCheck
                    className="h-4 w-4"
                    style={{ color: 'var(--gb-emerald, oklch(0.76 0.16 158))' }}
                  />
                ) : (
                  <ShieldAlert
                    className="h-4 w-4"
                    style={{ color: 'var(--gb-crimson, oklch(0.66 0.21 24))' }}
                  />
                )}
                <span style={{ color: 'var(--gb-text, oklch(0.95 0.008 255))' }}>
                  {activeRound?.status === 'approve'
                    ? '红方对抗复验记录（已全部闭环）'
                    : '红方场景攻击漏洞（Red-Team Vulnerabilities）'}
                </span>
              </div>
              {activeRound && (
                <span
                  className="rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold uppercase"
                  style={{
                    background:
                      activeRound.status === 'approve'
                        ? 'color-mix(in oklch, var(--gb-emerald, oklch(0.76 0.16 158)) 16%, transparent)'
                        : 'color-mix(in oklch, var(--gb-crimson, oklch(0.66 0.21 24)) 16%, transparent)',
                    color:
                      activeRound.status === 'approve'
                        ? 'var(--gb-emerald, oklch(0.76 0.16 158))'
                        : 'var(--gb-crimson, oklch(0.66 0.21 24))',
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
                          background: 'var(--gb-surface, oklch(0.16 0.015 255))',
                          borderColor: isLowScore
                            ? 'color-mix(in oklch, var(--gb-crimson, oklch(0.66 0.21 24)) 42%, var(--gb-border, oklch(0.30 0.018 255)))'
                            : 'color-mix(in oklch, var(--gb-emerald, oklch(0.76 0.16 158)) 38%, var(--gb-border, oklch(0.30 0.018 255)))',
                          borderLeftWidth: 3,
                          borderLeftColor: isLowScore
                            ? 'var(--gb-crimson, oklch(0.66 0.21 24))'
                            : 'var(--gb-emerald, oklch(0.76 0.16 158))',
                        }}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className="text-xs font-semibold tracking-tight"
                            style={{ color: 'var(--gb-text, oklch(0.95 0.008 255))' }}
                          >
                            {finding.scenario}
                          </span>
                          <span
                            className="rounded-md px-1.5 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums"
                            style={{
                              background: isLowScore
                                ? 'color-mix(in oklch, var(--gb-crimson, oklch(0.66 0.21 24)) 16%, transparent)'
                                : 'color-mix(in oklch, var(--gb-emerald, oklch(0.76 0.16 158)) 16%, transparent)',
                              color: isLowScore
                                ? 'var(--gb-crimson, oklch(0.66 0.21 24))'
                                : 'var(--gb-emerald, oklch(0.76 0.16 158))',
                            }}
                          >
                            {finding.score} / 100
                          </span>
                        </div>

                        <p
                          className="mt-1.5 text-[11.5px] leading-relaxed"
                          style={{ color: 'var(--gb-text-secondary, oklch(0.78 0.014 255))' }}
                        >
                          {finding.vulnerability}
                        </p>

                        <div
                          className="mt-2 flex items-start gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px]"
                          style={{
                            background: isLowScore
                              ? 'color-mix(in oklch, var(--gb-amber, oklch(0.80 0.16 78)) 10%, transparent)'
                              : 'color-mix(in oklch, var(--gb-cyan, oklch(0.79 0.14 205)) 10%, transparent)',
                            borderColor: isLowScore
                              ? 'color-mix(in oklch, var(--gb-amber, oklch(0.80 0.16 78)) 35%, transparent)'
                              : 'color-mix(in oklch, var(--gb-cyan, oklch(0.79 0.14 205)) 32%, transparent)',
                          }}
                        >
                          <Wrench
                            className="mt-0.5 h-3.5 w-3.5 shrink-0"
                            style={{
                              color: isLowScore
                                ? 'var(--gb-amber, oklch(0.80 0.16 78))'
                                : 'var(--gb-cyan, oklch(0.79 0.14 205))',
                            }}
                          />
                          <div className="min-w-0">
                            <span
                              className="mr-1.5 font-mono text-[10px] font-semibold"
                              style={{
                                color: isLowScore
                                  ? 'var(--gb-amber, oklch(0.80 0.16 78))'
                                  : 'var(--gb-cyan, oklch(0.79 0.14 205))',
                              }}
                            >
                              最小修改建议
                            </span>
                            <span
                              style={{ color: 'var(--gb-text, oklch(0.92 0.01 255))' }}
                            >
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
                      borderColor: 'var(--gb-border, oklch(0.32 0.018 255 / 0.5))',
                      color: 'var(--gb-text-muted, oklch(0.60 0.015 255))',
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
              background:
                'linear-gradient(180deg, color-mix(in oklch, var(--gb-cyan, oklch(0.79 0.14 205)) 6%, var(--gb-surface-subtle, oklch(0.185 0.015 255))) 0%, var(--gb-surface-subtle, oklch(0.185 0.015 255)) 100%)',
              borderColor:
                round2?.status === 'approve'
                  ? 'color-mix(in oklch, var(--gb-emerald, oklch(0.76 0.16 158)) 40%, var(--gb-border, oklch(0.30 0.018 255)))'
                  : 'var(--gb-border, oklch(0.30 0.018 255 / 0.55))',
            }}
          >
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <Sparkles
                  className="h-4 w-4"
                  style={{ color: 'var(--gb-cyan, oklch(0.79 0.14 205))' }}
                />
                <span style={{ color: 'var(--gb-text, oklch(0.95 0.008 255))' }}>
                  蓝方修订前后对比（Blue-Team Self-Correction Delta）
                </span>
              </div>
              {round1 && round2 ? (
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums"
                  style={{
                    background:
                      'color-mix(in oklch, var(--gb-emerald, oklch(0.76 0.16 158)) 16%, transparent)',
                    color: 'var(--gb-emerald, oklch(0.76 0.16 158))',
                  }}
                >
                  <CheckCircle2 className="h-3 w-3" />
                  {round1.overallScore} → {round2.overallScore} PASSED
                </span>
              ) : (
                <span
                  className="font-mono text-[10.5px]"
                  style={{ color: 'var(--gb-amber, oklch(0.80 0.16 78))' }}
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
                      background: 'var(--gb-surface, oklch(0.16 0.015 255))',
                      borderColor: 'var(--gb-border, oklch(0.30 0.018 255 / 0.5))',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="text-[11px] font-medium"
                        style={{ color: 'var(--gb-text, oklch(0.93 0.008 255))' }}
                      >
                        {row.metric}
                      </span>
                      <span
                        className="rounded px-1.5 py-0.5 font-mono text-[9.5px]"
                        style={{
                          background:
                            'color-mix(in oklch, var(--gb-cyan, oklch(0.79 0.14 205)) 12%, transparent)',
                          color: 'var(--gb-cyan, oklch(0.79 0.14 205))',
                        }}
                      >
                        {row.fixTag}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
                      <span
                        className="line-through opacity-75"
                        style={{ color: 'var(--gb-crimson, oklch(0.66 0.21 24))' }}
                      >
                        {row.before}
                      </span>
                      <ArrowRight
                        className="h-3 w-3 shrink-0"
                        style={{ color: 'var(--gb-text-muted, oklch(0.58 0.015 255))' }}
                      />
                      <span
                        className="font-semibold"
                        style={{ color: 'var(--gb-emerald, oklch(0.76 0.16 158))' }}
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
                  background: 'var(--gb-surface, oklch(0.16 0.015 255))',
                  borderColor: 'var(--gb-border, oklch(0.30 0.018 255 / 0.5))',
                  color: 'var(--gb-text-secondary, oklch(0.76 0.014 255))',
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
