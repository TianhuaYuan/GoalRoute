import * as echarts from 'echarts';
import {
  Check,
  CheckCircle2,
  CircleDot,
  Compass,
  Flame,
  Moon,
  MoonStar,
  Sparkles,
  Sun,
  Waves,
  Zap,
} from 'lucide-react';
import {
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { cn } from '../../lib/utils';
import './dailyCheckin.css';
import {
  ENERGY_LEVEL_LABELS,
  MOOD_META,
  MOOD_ORDER,
  fetchDailyCheckins,
  submitDailyCheckin,
} from './journalApi';
import { buildMoodEfficiencyChartOption } from './journalChartOption';
import type {
  CheckinPeriod,
  DailyCheckinRecord,
  DailyCheckinSummary,
  DailyCheckinWidgetProps,
  EnergyLevel,
  JournalThemeMode,
  MoodState,
} from './journalTypes';

const ENERGY_LEVELS: readonly EnergyLevel[] = [1, 2, 3, 4, 5] as const;

const SLOT_INTENSITIES: Record<EnergyLevel, string> = {
  1: '0.72',
  2: '0.8',
  3: '0.87',
  4: '0.94',
  5: '1',
};

function isJsdomEnvironment(): boolean {
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
}

function detectDocumentTheme(el?: HTMLElement | null): JournalThemeMode {
  if (typeof document === 'undefined') return 'dark';
  const ancestorTheme = el?.closest('[data-theme]')?.getAttribute('data-theme');
  if (ancestorTheme === 'light') return 'light';
  if (ancestorTheme === 'dark') return 'dark';
  const root = document.documentElement;
  const body = document.body;
  if (
    root.getAttribute('data-theme') === 'light' ||
    root.classList.contains('light') ||
    body?.getAttribute('data-theme') === 'light' ||
    body?.classList.contains('light')
  ) {
    return 'light';
  }
  return 'dark';
}

function detectDefaultPeriod(): CheckinPeriod {
  const hour = new Date().getHours();
  return hour >= 17 || hour < 5 ? 'evening' : 'morning';
}

function renderMoodIcon(mood: MoodState) {
  const iconProps = {
    size: 16,
    strokeWidth: 1.5,
    className: 'gr-checkin-mood-icon',
    'aria-hidden': true as const,
  };
  switch (mood) {
    case 'calm':
      return <CircleDot {...iconProps} />;
    case 'energized':
      return <Zap {...iconProps} />;
    case 'tired':
      return <Moon {...iconProps} />;
    case 'anxious':
      return <Waves {...iconProps} />;
    case 'breakthrough':
      return <Sparkles {...iconProps} />;
  }
}

export function DailyCheckinWidget({
  compact = false,
  className,
  defaultPeriod,
  onCheckinSaved,
  theme,
}: DailyCheckinWidgetProps) {
  const rootRef = useRef<HTMLElement | null>(null);
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const chartInstanceRef = useRef<echarts.ECharts | null>(null);
  const energySlotRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const moodButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const isComposingRef = useRef<boolean>(false);
  const isSelfSubmittingRef = useRef<boolean>(false);
  const lastSelfCheckinIdRef = useRef<string | null>(null);

  const moodLabelId = useId();
  const energyLabelId = useId();

  const [domTheme, setDomTheme] = useState<JournalThemeMode>(() => detectDocumentTheme());
  const resolvedTheme: JournalThemeMode = theme ?? domTheme;

  const [period, setPeriod] = useState<CheckinPeriod>(() => defaultPeriod ?? detectDefaultPeriod());
  const [selectedMood, setSelectedMood] = useState<MoodState>('calm');
  const [energyLevel, setEnergyLevel] = useState<EnergyLevel>(4);
  const [hoveredEnergy, setHoveredEnergy] = useState<EnergyLevel | null>(null);
  const [note, setNote] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [summary, setSummary] = useState<DailyCheckinSummary | null>(null);
  const [justSaved, setJustSaved] = useState<DailyCheckinRecord | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const isJsdom = isJsdomEnvironment();

  // 同步宿主 html / body 的 data-theme 与 class 变化，保证主题切换时图表即时重绘
  useEffect(() => {
    if (theme || typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
      return undefined;
    }
    const syncTheme = () => setDomTheme(detectDocumentTheme(rootRef.current));
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'class'],
    });
    if (document.body) {
      observer.observe(document.body, {
        attributes: true,
        attributeFilter: ['data-theme', 'class'],
      });
    }
    return () => observer.disconnect();
  }, [theme]);

  // 拉取近 14 天打卡记录与效率基线，并监听跨实例打卡事件实现同屏实时联动
  useEffect(() => {
    let active = true;

    const loadSummary = () => {
      fetchDailyCheckins()
        .then((result) => {
          if (!active) return;
          setSummary(result);
        })
        .catch(() => {
          if (!active) return;
          setSubmitError('状态记录暂时未能载入，稍后可重试。');
        });
    };

    loadSummary();

    const handleDataMutated = (event: Event) => {
      const detail = (event as CustomEvent<{ type?: string; checkinId?: string }>).detail;
      if (detail?.type !== 'daily-checkin-created') return;
      if (
        isSelfSubmittingRef.current ||
        (detail.checkinId && detail.checkinId === lastSelfCheckinIdRef.current)
      ) {
        return;
      }
      loadSummary();
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('goalroute:data-mutated', handleDataMutated);
    }

    return () => {
      active = false;
      if (typeof window !== 'undefined') {
        window.removeEventListener('goalroute:data-mutated', handleDataMutated);
      }
    };
  }, []);

  const hasSummary = summary !== null;

  // 初始化与释放 ECharts 实例 + ResizeObserver 响应紧凑/宽屏尺寸变化
  useEffect(() => {
    if (isJsdom || typeof window === 'undefined' || !hasSummary) {
      return undefined;
    }
    const container = chartContainerRef.current;
    if (!container) return undefined;

    if (!chartInstanceRef.current) {
      chartInstanceRef.current = echarts.init(container, undefined, { renderer: 'canvas' });
    }

    const handleResize = () => {
      chartInstanceRef.current?.resize();
    };

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(handleResize);
      resizeObserver.observe(container);
    }
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      resizeObserver?.disconnect();
      chartInstanceRef.current?.dispose();
      chartInstanceRef.current = null;
    };
  }, [hasSummary, isJsdom]);

  // 随 moodStats、主题与紧凑态更新 ECharts 配置（通过 RAF 确保 CSS 变量已完成切换）
  useEffect(() => {
    if (isJsdom || !summary || !chartInstanceRef.current) return undefined;

    const applyOption = () => {
      const chart = chartInstanceRef.current;
      if (!chart) return;
      const reducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const option = buildMoodEfficiencyChartOption(summary.moodStats, resolvedTheme, {
        compact,
        reducedMotion,
        scopeElement: rootRef.current,
      });
      chart.setOption(option, { notMerge: true });
      chart.resize();
    };

    const rafId = window.requestAnimationFrame(applyOption);
    return () => window.cancelAnimationFrame(rafId);
  }, [compact, isJsdom, resolvedTheme, summary]);

  const displayEnergy = hoveredEnergy ?? energyLevel;
  const activeMoodMeta = MOOD_META[selectedMood];
  const headingText = period === 'morning' ? '晨间起步 · 状态打卡' : '晚间沉淀 · 状态打卡';
  const inputPlaceholder = compact
    ? period === 'morning'
      ? '写一句此刻状态或下一步…'
      : '记一句今天收尾的感受…'
    : period === 'morning'
      ? '写一句今天起步的想法，例如：先把主线难点拆成两步'
      : '记一句今天收尾的感受，例如：顺着节奏推完关键一节';

  const handleMoodKeyDown = useCallback((event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex = index;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      nextIndex = (index + 1) % MOOD_ORDER.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      nextIndex = (index - 1 + MOOD_ORDER.length) % MOOD_ORDER.length;
    } else {
      return;
    }
    const nextMood = MOOD_ORDER[nextIndex];
    setSelectedMood(nextMood);
    moodButtonRefs.current[nextIndex]?.focus();
  }, []);

  const handleEnergyKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, level: EnergyLevel) => {
      let nextLevel: EnergyLevel | null = null;
      if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
        event.preventDefault();
        nextLevel = Math.min(5, level + 1) as EnergyLevel;
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
        event.preventDefault();
        nextLevel = Math.max(1, level - 1) as EnergyLevel;
      } else if (event.key === 'Home') {
        event.preventDefault();
        nextLevel = 1;
      } else if (event.key === 'End') {
        event.preventDefault();
        nextLevel = 5;
      }
      if (nextLevel !== null) {
        setEnergyLevel(nextLevel);
        setHoveredEnergy(null);
        energySlotRefs.current[nextLevel - 1]?.focus();
      }
    },
    [],
  );

  const performSubmit = useCallback(async () => {
    if (submitting) return;
    setSubmitting(true);
    isSelfSubmittingRef.current = true;
    setSubmitError(null);

    try {
      const result = await submitDailyCheckin({
        mood: selectedMood,
        energyLevel,
        period,
        note,
      });
      lastSelfCheckinIdRef.current = result.record.id;
      setSummary(result.summary);
      setJustSaved(result.record);
      setNote('');
      onCheckinSaved?.(result.record);
    } catch {
      setSubmitError('这次记录未能保存，请稍后再试。');
    } finally {
      isSelfSubmittingRef.current = false;
      setSubmitting(false);
    }
  }, [energyLevel, note, onCheckinSaved, period, selectedMood, submitting]);

  const handleFormSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (isComposingRef.current) return;
      void performSubmit();
    },
    [performSubmit],
  );

  const handleInputKeyDown = useCallback((event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      const nativeEvent = event.nativeEvent as globalThis.KeyboardEvent;
      if (isComposingRef.current || nativeEvent.isComposing || nativeEvent.keyCode === 229) {
        event.preventDefault();
      }
    }
  }, []);

  const moodStats = useMemo(() => summary?.moodStats ?? [], [summary]);
  const totalSamples = summary?.checkins.length ?? 0;
  const streakDays = summary?.streakDays ?? 0;

  return (
    <section
      ref={rootRef}
      className={cn('gr-checkin-card', compact && 'gr-checkin-card--compact', className)}
      data-theme={theme}
      data-compact={compact ? 'true' : 'false'}
      aria-label="晨晚状态打卡与情绪效率关联"
    >
      <header className="gr-checkin-header">
        <div className="gr-checkin-title-group">
          <h3 className="gr-checkin-title">{headingText}</h3>
          {!compact && (
            <p className="gr-checkin-subtitle">
              15 秒记下当下状态，观察情绪与深度专注的真实关联
            </p>
          )}
        </div>

        <div className="gr-checkin-header-controls">
          <div className="gr-checkin-period-group" role="group" aria-label="切换晨间或晚间打卡">
            <button
              type="button"
              className="gr-checkin-period-btn"
              aria-pressed={period === 'morning'}
              onClick={() => setPeriod('morning')}
            >
              <Sun size={14} strokeWidth={1.6} aria-hidden="true" />
              <span>晨间</span>
            </button>
            <button
              type="button"
              className="gr-checkin-period-btn"
              aria-pressed={period === 'evening'}
              onClick={() => setPeriod('evening')}
            >
              <MoonStar size={14} strokeWidth={1.6} aria-hidden="true" />
              <span>晚间</span>
            </button>
          </div>

          <span className="gr-checkin-streak" data-testid="checkin-streak">
            <Flame size={14} strokeWidth={1.6} className="gr-checkin-streak-icon" aria-hidden="true" />
            <span>已连续记录 {streakDays} 天</span>
          </span>
        </div>
      </header>

      <form className="gr-checkin-form" onSubmit={handleFormSubmit} noValidate>
        {/* 5 种极简几何微图标状态选择 */}
        <div className="gr-checkin-section">
          <div className="gr-checkin-section-head">
            <span className="gr-checkin-label" id={moodLabelId}>
              此刻状态
            </span>
            {!compact && <span className="gr-checkin-cue">{activeMoodMeta.shortCue}</span>}
          </div>

          <div
            className="gr-checkin-mood-grid"
            role="radiogroup"
            aria-labelledby={moodLabelId}
          >
            {MOOD_ORDER.map((mood, index) => {
              const meta = MOOD_META[mood];
              const isSelected = selectedMood === mood;
              const pillStyle = {
                '--mood-tone': meta.toneToken,
                '--mood-soft': meta.softToken,
                '--mood-border': meta.borderToken,
              } as CSSProperties;

              return (
                <button
                  key={mood}
                  ref={(el) => {
                    moodButtonRefs.current[index] = el;
                  }}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  tabIndex={isSelected ? 0 : -1}
                  className="gr-checkin-mood-btn"
                  style={pillStyle}
                  onClick={() => setSelectedMood(mood)}
                  onKeyDown={(e) => handleMoodKeyDown(e, index)}
                >
                  {renderMoodIcon(mood)}
                  <span>{meta.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 5 格琥珀暖金 / 焦糖陶土精力能量槽 */}
        <div className="gr-checkin-section">
          <div className="gr-checkin-section-head">
            <span className="gr-checkin-label" id={energyLabelId}>
              精力能量
            </span>
            <span className="gr-checkin-energy-readout" data-testid="checkin-energy-readout">
              {displayEnergy} / 5 格 · {ENERGY_LEVEL_LABELS[displayEnergy]}
            </span>
          </div>

          <div
            className="gr-checkin-energy-bar"
            role="radiogroup"
            aria-labelledby={energyLabelId}
            onMouseLeave={() => setHoveredEnergy(null)}
          >
            {ENERGY_LEVELS.map((level) => {
              const isLit = level <= displayEnergy;
              const isPeak = level === displayEnergy;
              const isPreview = hoveredEnergy !== null && level <= hoveredEnergy;
              const isChecked = level === energyLevel;
              const slotStyle = {
                '--slot-intensity': SLOT_INTENSITIES[level],
              } as CSSProperties;

              return (
                <button
                  key={level}
                  ref={(el) => {
                    energySlotRefs.current[level - 1] = el;
                  }}
                  type="button"
                  role="radio"
                  aria-checked={isChecked}
                  aria-label={`精力 ${level} 格 · ${ENERGY_LEVEL_LABELS[level]}`}
                  tabIndex={isChecked ? 0 : -1}
                  className="gr-checkin-energy-slot"
                  data-active={isLit ? 'true' : 'false'}
                  data-peak={isPeak ? 'true' : 'false'}
                  data-preview={isPreview ? 'true' : 'false'}
                  style={slotStyle}
                  onMouseEnter={() => setHoveredEnergy(level)}
                  onClick={() => {
                    setEnergyLevel(level);
                    setHoveredEnergy(null);
                  }}
                  onKeyDown={(e) => handleEnergyKeyDown(e, level)}
                >
                  <span className="gr-checkin-energy-pill" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>

        {/* 1 行自然中文输入框 + 「记下此刻」主按钮 */}
        <div className="gr-checkin-input-row">
          <input
            type="text"
            className="gr-checkin-input"
            value={note}
            maxLength={140}
            aria-label="一句话记下此刻状态"
            placeholder={inputPlaceholder}
            onChange={(event) => setNote(event.target.value)}
            onCompositionStart={() => {
              isComposingRef.current = true;
            }}
            onCompositionEnd={() => {
              isComposingRef.current = false;
            }}
            onKeyDown={handleInputKeyDown}
          />
          <button
            type="submit"
            className="gr-checkin-submit"
            disabled={submitting}
            aria-busy={submitting}
          >
            <Check size={15} strokeWidth={2} aria-hidden="true" />
            <span>{submitting ? '记录中...' : '记下此刻'}</span>
          </button>
        </div>

        {justSaved && (
          <div className="gr-checkin-feedback" role="status" aria-live="polite">
            <span className="gr-checkin-feedback-main">
              <CheckCircle2
                size={15}
                strokeWidth={1.75}
                className="gr-checkin-feedback-icon"
                aria-hidden="true"
              />
              <span>
                已记下此刻：{MOOD_META[justSaved.mood].label} · {justSaved.energyLevel} / 5 格
                {justSaved.note ? `，「${justSaved.note}」` : ''}
              </span>
            </span>
            <span className="gr-checkin-feedback-meta">关联图已更新</span>
          </div>
        )}

        {submitError && (
          <div className="gr-checkin-cue" role="alert">
            {submitError}
          </div>
        )}
      </form>

      {/* 下方 ECharts 情绪-效率关联横向胶囊条图 + 1 句温柔个人精力建议 */}
      <div className="gr-checkin-analytics">
        <div className="gr-checkin-analytics-head">
          <div className="gr-checkin-analytics-title-wrap">
            <h4 className="gr-checkin-analytics-title">情绪与效率关联</h4>
            {!compact && totalSamples > 0 && (
              <span className="gr-checkin-analytics-count">
                近 14 天 · 共 {totalSamples} 次记录
              </span>
            )}
          </div>

          <div className="gr-checkin-legend" aria-hidden="true">
            <span className="gr-checkin-legend-item">
              <span className="gr-checkin-legend-swatch gr-checkin-legend-swatch--focus" />
              <span>平均专注</span>
            </span>
            <span className="gr-checkin-legend-item">
              <span className="gr-checkin-legend-swatch gr-checkin-legend-swatch--rate" />
              <span>完成率</span>
            </span>
          </div>
        </div>

        {isJsdom ? (
          <ul
            className="gr-checkin-chart-fallback"
            data-testid="mood-efficiency-summary"
            aria-label="不同情绪状态下的专注时长与任务完成率"
          >
            {moodStats.map((stat) => (
              <li key={stat.mood} className="gr-checkin-chart-fallback-row">
                <span className="gr-checkin-chart-fallback-label">{stat.label}</span>
                <span>
                  平均专注 {stat.avgFocusMinutes} 分钟 · 完成率 {stat.completionRate}%
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <>
            <div
              ref={chartContainerRef}
              className="gr-checkin-chart-box"
              role="img"
              aria-label="五种情绪状态下的平均专注时长与任务完成率对比图"
            />
            <ul className="gr-checkin-sr-only" aria-label="情绪效率数据摘要">
              {moodStats.map((stat) => (
                <li key={stat.mood}>
                  {stat.label}：平均专注 {stat.avgFocusMinutes} 分钟，任务完成率{' '}
                  {stat.completionRate}%
                </li>
              ))}
            </ul>
          </>
        )}

        {summary && (
          <div className="gr-checkin-insight" data-testid="checkin-energy-insight">
            <Compass
              size={16}
              strokeWidth={1.5}
              className="gr-checkin-insight-icon"
              aria-hidden="true"
            />
            <p className="gr-checkin-insight-text">{summary.insightText}</p>
          </div>
        )}
      </div>
    </section>
  );
}
