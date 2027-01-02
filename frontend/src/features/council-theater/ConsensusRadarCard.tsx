import { useEffect, useMemo, useRef, useState } from 'react';
import * as echarts from 'echarts';
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  FileCheck2,
  Loader2,
  Target,
} from 'lucide-react';
import { convertCouncilToProposal } from './api';
import type {
  CouncilActionType,
  CouncilConsensusDto,
  CouncilRadarDto,
  CouncilTheaterPanelProps,
  CouncilToProposalResponseDto,
} from './types';

export interface ConsensusRadarCardProps {
  goalId: string | null;
  radar: CouncilRadarDto;
  consensus: CouncilConsensusDto;
  sessionId: string;
  dark?: boolean;
  onProposalCreated?: CouncilTheaterPanelProps['onProposalCreated'];
  onReviewProposal?: CouncilTheaterPanelProps['onReviewProposal'];
}

const ACTION_TYPE_LABELS: Record<CouncilActionType, string> = {
  keep: '保留核心',
  defer: '顺延缓冲',
  split_5min: '拆成微步',
  focus_now: '立刻专注',
};

let probeCanvas: HTMLCanvasElement | null = null;

function isJsdomEnvironment(): boolean {
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
}

function readRuntimeToken(
  el: HTMLElement | null,
  tokenName: string,
  fallback: string,
): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return fallback;
  }
  const source = el ?? document.documentElement;
  const localVal = getComputedStyle(source).getPropertyValue(tokenName).trim();
  if (localVal) return localVal;
  const rootVal = getComputedStyle(document.documentElement).getPropertyValue(tokenName).trim();
  return rootVal || fallback;
}

function detectLightTheme(el: HTMLElement | null, darkProp?: boolean): boolean {
  if (typeof darkProp === 'boolean') return !darkProp;
  if (typeof document === 'undefined') return false;
  const scoped = el?.closest('[data-theme]');
  if (scoped) {
    return scoped.getAttribute('data-theme') === 'light';
  }
  const root = document.documentElement;
  return (
    root.getAttribute('data-theme') === 'light' ||
    root.classList.contains('light') ||
    document.body?.getAttribute('data-theme') === 'light' ||
    document.body?.classList.contains('light')
  );
}

function toEChartsColor(cssColor: string, overrideAlpha?: number): string {
  const trimmed = cssColor.trim();
  if (!trimmed || typeof document === 'undefined' || isJsdomEnvironment()) {
    return trimmed;
  }
  try {
    if (!probeCanvas) {
      probeCanvas = document.createElement('canvas');
      probeCanvas.width = 1;
      probeCanvas.height = 1;
    }
    const ctx = probeCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return trimmed;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = trimmed;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    const alpha =
      overrideAlpha !== undefined
        ? Math.max(0, Math.min(1, overrideAlpha))
        : Number((a / 255).toFixed(3));
    if (alpha === 0 && !trimmed.includes('transparent')) return trimmed;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  } catch {
    return trimmed;
  }
}

export function ConsensusRadarCard({
  goalId,
  radar,
  consensus,
  sessionId,
  dark,
  onProposalCreated,
  onReviewProposal,
}: ConsensusRadarCardProps) {
  const panelRef = useRef<HTMLElement | null>(null);
  const chartHostRef = useRef<HTMLDivElement | null>(null);
  const [themeRevision, setThemeRevision] = useState(0);
  const [checkedIndices, setCheckedIndices] = useState<number[]>(() =>
    consensus.actionItems.map((_, idx) => idx),
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [createdProposal, setCreatedProposal] = useState<CouncilToProposalResponseDto | null>(null);

  // Reset selections and submission state when switching debate sessions
  useEffect(() => {
    setCheckedIndices(consensus.actionItems.map((_, idx) => idx));
    setCreatedProposal(null);
    setErrorMessage(null);
  }, [sessionId, consensus.actionItems]);

  // Observe root / body theme toggles for live dark <-> light radar redraw
  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const bump = () => setThemeRevision((prev) => prev + 1);
    const observer = new MutationObserver(bump);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    });
    if (document.body) {
      observer.observe(document.body, {
        attributes: true,
        attributeFilter: ['class', 'data-theme'],
      });
    }
    const scopedThemeRoot = panelRef.current?.closest('[data-theme]');
    if (scopedThemeRoot && scopedThemeRoot !== document.documentElement && scopedThemeRoot !== document.body) {
      observer.observe(scopedThemeRoot, {
        attributes: true,
        attributeFilter: ['class', 'data-theme'],
      });
    }
    return () => observer.disconnect();
  }, [dark]);

  const normalizedAxes = useMemo(() => {
    const fallbackAxes = ['交付稳健', '精力可持续', '硬约束达标', '创新亮点', '返工风险低'];
    return radar.axes.length >= 3 ? radar.axes : fallbackAxes;
  }, [radar.axes]);

  const normalizedScores = useMemo(() => {
    return normalizedAxes.map((_, idx) => {
      const val = radar.scores[idx];
      return typeof val === 'number' && !Number.isNaN(val) ? Math.round(val) : 82;
    });
  }, [normalizedAxes, radar.scores]);

  const compositeScore = useMemo(() => {
    if (normalizedScores.length === 0) return 0;
    const total = normalizedScores.reduce((sum, s) => sum + s, 0);
    return Math.round(total / normalizedScores.length);
  }, [normalizedScores]);

  // Mount & update ECharts 5-axis consensus radar
  useEffect(() => {
    const host = chartHostRef.current;
    if (!host) return;

    let chart: echarts.ECharts | null = null;
    let resizeObserver: ResizeObserver | null = null;

    const renderOption = (instance: echarts.ECharts) => {
      const isLight = detectLightTheme(host, dark);
      const inkPrimary = toEChartsColor(
        readRuntimeToken(host, '--gr-ink-1', isLight ? '#181716' : '#F4F6FA'),
      );
      const inkSecondary = toEChartsColor(
        readRuntimeToken(host, '--gr-ink-2', isLight ? '#4B4843' : '#B8C0D0'),
      );
      const accentSolid = toEChartsColor(
        readRuntimeToken(host, '--gr-accent', isLight ? '#A83D1B' : '#F5A623'),
      );
      const accentAreaCenter = toEChartsColor(
        readRuntimeToken(host, '--gr-accent', isLight ? '#A83D1B' : '#F5A623'),
        isLight ? 0.05 : 0.07,
      );
      const accentAreaRim = toEChartsColor(
        readRuntimeToken(host, '--gr-accent', isLight ? '#A83D1B' : '#F5A623'),
        isLight ? 0.28 : 0.34,
      );
      const accentShadow = toEChartsColor(
        readRuntimeToken(host, '--gr-accent', isLight ? '#A83D1B' : '#F5A623'),
        isLight ? 0.22 : 0.35,
      );
      const baselineColor = toEChartsColor(
        readRuntimeToken(host, '--gr-ai', isLight ? '#4338CA' : '#818CF8'),
        isLight ? 0.52 : 0.48,
      );
      const gridLine = toEChartsColor(
        readRuntimeToken(
          host,
          '--gr-border-strong',
          isLight ? 'rgba(24, 23, 22, 0.18)' : 'rgba(226, 232, 240, 0.18)',
        ),
        isLight ? 0.18 : 0.16,
      );
      const splitFillA = isLight ? 'rgba(24, 23, 22, 0.025)' : 'rgba(226, 232, 240, 0.025)';
      const splitFillB = 'rgba(0, 0, 0, 0)';
      const surfaceBg = toEChartsColor(
        readRuntimeToken(host, '--bg-surface', isLight ? '#FFFFFF' : '#141822'),
      );
      const borderStrong = toEChartsColor(
        readRuntimeToken(
          host,
          '--gr-border-strong',
          isLight ? 'rgba(24, 23, 22, 0.17)' : 'rgba(226, 232, 240, 0.18)',
        ),
      );

      const hostWidth = host.clientWidth || 340;
      const radius = hostWidth < 310 ? '52%' : hostWidth < 370 ? '58%' : '64%';
      const nameGap = hostWidth < 340 ? 9 : 12;

      instance.setOption({
        animationDuration: 380,
        tooltip: {
          trigger: 'item',
          backgroundColor: surfaceBg,
          borderColor: borderStrong,
          borderWidth: 1,
          textStyle: {
            color: inkPrimary,
            fontSize: 13,
          },
          formatter: () => {
            const rows = normalizedAxes.map(
              (axis, idx) => `${axis}：<strong>${normalizedScores[idx]}</strong> 分`,
            );
            return `<div style="line-height:1.65">${rows.join('<br/>')}</div>`;
          },
        },
        radar: {
          center: ['50%', '52%'],
          radius,
          splitNumber: 4,
          axisNameGap: nameGap,
          indicator: normalizedAxes.map((name) => ({
            name,
            max: 100,
          })),
          axisName: {
            color: inkPrimary,
            fontSize: 13,
            fontWeight: 500,
          },
          splitLine: {
            lineStyle: {
              color: gridLine,
              width: 1,
            },
          },
          splitArea: {
            areaStyle: {
              color: [splitFillA, splitFillB],
            },
          },
          axisLine: {
            lineStyle: {
              color: gridLine,
              width: 1,
            },
          },
        },
        series: [
          {
            name: '圆桌共识评估',
            type: 'radar',
            symbol: 'circle',
            symbolSize: 6,
            data: [
              {
                name: '基线标准',
                value: normalizedAxes.map(() => 75),
                symbol: 'none',
                lineStyle: {
                  color: baselineColor,
                  width: 1.2,
                  type: 'dashed',
                },
                areaStyle: {
                  color: 'transparent',
                },
                silent: true,
              },
              {
                name: '共识方案',
                value: normalizedScores,
                symbolSize: 7,
                itemStyle: {
                  color: accentSolid,
                  borderColor: surfaceBg,
                  borderWidth: 2,
                },
                lineStyle: {
                  color: accentSolid,
                  width: 2.4,
                  shadowBlur: 10,
                  shadowColor: accentShadow,
                },
                areaStyle: {
                  color: {
                    type: 'radial',
                    x: 0.5,
                    y: 0.5,
                    r: 0.58,
                    colorStops: [
                      { offset: 0, color: accentAreaCenter },
                      { offset: 1, color: accentAreaRim },
                    ],
                  },
                },
                emphasis: {
                  lineStyle: {
                    width: 3,
                  },
                },
              },
            ],
          },
        ],
        textStyle: {
          color: inkSecondary,
          fontSize: 13,
        },
      });
    };

    try {
      chart = echarts.init(host);
      renderOption(chart);

      const handleResize = () => {
        if (!chart) return;
        chart.resize();
        renderOption(chart);
      };

      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(handleResize);
        resizeObserver.observe(host);
      } else {
        window.addEventListener('resize', handleResize);
      }

      return () => {
        if (resizeObserver) {
          resizeObserver.disconnect();
        } else {
          window.removeEventListener('resize', handleResize);
        }
        chart?.dispose();
      };
    } catch {
      return () => {
        chart?.dispose();
      };
    }
  }, [normalizedAxes, normalizedScores, dark, themeRevision]);

  const checkedSet = useMemo(() => new Set(checkedIndices), [checkedIndices]);

  const selectedItems = useMemo(
    () => consensus.actionItems.filter((_, idx) => checkedSet.has(idx)),
    [consensus.actionItems, checkedSet],
  );

  const selectedMinutes = useMemo(
    () => selectedItems.reduce((sum, item) => sum + item.minutes, 0),
    [selectedItems],
  );

  const toggleItem = (idx: number) => {
    setCheckedIndices((prev) =>
      prev.includes(idx) ? prev.filter((item) => item !== idx) : [...prev, idx],
    );
    if (createdProposal) {
      setCreatedProposal(null);
    }
    setErrorMessage(null);
  };

  const handleConvert = async () => {
    if (selectedItems.length === 0 || submitting) return;
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const result = await convertCouncilToProposal({
        goalId,
        headline: consensus.headline,
        actionItems: selectedItems,
      });
      setCreatedProposal(result.data);
      onProposalCreated?.({
        proposalId: result.data.proposalId,
        goalId: result.data.goalId,
        headline: result.data.headline,
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : '生成待审变更单失败，请稍后重试');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <aside
      ref={panelRef}
      className="gr-ct-consensus-panel"
      aria-label="共识评估雷达与行动草案"
      data-testid="council-consensus-card"
    >
      <div className="gr-ct-consensus-head">
        <h3 className="gr-ct-consensus-title">
          <Target size={16} strokeWidth={1.5} aria-hidden="true" />
          <span>五维共识评估</span>
        </h3>
        <span className="gr-ct-composite-score">
          <span>综合评估</span>
          <strong className="gr-ct-composite-value">{compositeScore}</strong>
          <span>/ 100</span>
        </span>
      </div>

      {/* ECharts 五维雷达图容器 */}
      <div
        ref={chartHostRef}
        className="gr-ct-radar-box"
        role="img"
        aria-label={`五维共识评估雷达图：${normalizedAxes
          .map((axis, idx) => `${axis}${normalizedScores[idx]}分`)
          .join('，')}`}
        data-testid="council-radar-chart"
      />

      {/* 五维数值紧凑读取条（5 列等宽上下结构，杜绝错读与 4+1 孤行） */}
      <div className="gr-ct-score-strip" data-testid="council-radar-scores">
        {normalizedAxes.map((axis, idx) => (
          <div key={axis} className="gr-ct-score-cell">
            <span className="gr-ct-score-label">{axis}</span>
            <span className="gr-ct-score-num">{normalizedScores[idx]}</span>
          </div>
        ))}
      </div>

      {/* 共识拍板结论 */}
      <div className="gr-ct-verdict">
        <h4 className="gr-ct-verdict-headline" data-testid="council-consensus-headline">
          {consensus.headline}
        </h4>
        <p className="gr-ct-verdict-rationale">{consensus.rationale}</p>
      </div>

      {/* 可勾选共识行动列表 */}
      <div className="gr-ct-actions-section">
        <div className="gr-ct-actions-head">
          <span className="gr-ct-actions-label">共识行动清单</span>
          <span className="gr-ct-actions-summary">
            已勾选 {selectedItems.length} / {consensus.actionItems.length} 项 · 约 {selectedMinutes}{' '}
            分钟
          </span>
        </div>

        <ul className="gr-ct-action-list">
          {consensus.actionItems.map((item, idx) => {
            const isChecked = checkedSet.has(idx);
            return (
              <li key={`${item.title}-${idx}`}>
                <label
                  className="gr-ct-action-row"
                  data-checked={isChecked ? 'true' : 'false'}
                >
                  <input
                    type="checkbox"
                    className="gr-ct-sr-only"
                    checked={isChecked}
                    onChange={() => toggleItem(idx)}
                    aria-label={item.title}
                  />
                  <span
                    className="gr-ct-checkbox"
                    data-checked={isChecked ? 'true' : 'false'}
                    aria-hidden="true"
                  >
                    {isChecked && <Check size={13} strokeWidth={2.2} />}
                  </span>
                  <div className="gr-ct-action-body">
                    <span className="gr-ct-action-title">{item.title}</span>
                    <div className="gr-ct-action-meta">
                      <span className="gr-ct-action-tag" data-type={item.actionType}>
                        {ACTION_TYPE_LABELS[item.actionType]}
                      </span>
                      <span>约 {item.minutes} 分钟</span>
                      {item.deltaDays > 0 && <span>顺延 {item.deltaDays} 天</span>}
                    </div>
                  </div>
                </label>
              </li>
            );
          })}
        </ul>
      </div>

      {errorMessage && (
        <p
          role="alert"
          style={{
            margin: 0,
            fontSize: '13.5px',
            lineHeight: 1.5,
            color: 'var(--gr-danger)',
          }}
        >
          {errorMessage}
        </p>
      )}

      {/* 成功态或主按钮 */}
      {createdProposal ? (
        <div className="gr-ct-success-box" role="status" data-testid="council-proposal-success">
          <div className="gr-ct-success-head">
            <CheckCircle2 size={16} strokeWidth={1.75} aria-hidden="true" />
            <span>已生成待审变更单</span>
          </div>
          <p className="gr-ct-success-desc">
            已将 {selectedItems.length} 项圆桌共识动作整理为待确认草案，审阅确认后才会写入你的日程与任务计划。
          </p>
          <div className="gr-ct-success-actions">
            <button
              type="button"
              className="gr-ct-review-btn"
              onClick={() => onReviewProposal?.(createdProposal.proposalId, createdProposal.goalId)}
            >
              <span>审阅待确认变更</span>
              <ArrowUpRight size={15} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="gr-ct-cta-btn"
          disabled={selectedItems.length === 0 || submitting}
          onClick={() => void handleConvert()}
          data-testid="council-convert-proposal-btn"
        >
          {submitting ? (
            <>
              <Loader2 size={16} strokeWidth={1.75} className="gr-ct-spin" aria-hidden="true" />
              <span>正在整理待审变更单…</span>
            </>
          ) : (
            <>
              <FileCheck2 size={16} strokeWidth={1.65} aria-hidden="true" />
              <span>将圆桌共识转为待审变更单</span>
            </>
          )}
        </button>
      )}
    </aside>
  );
}
