import {
  CalendarDays,
  CalendarRange,
  Compass,
  Flame,
  RotateCcw,
  SlidersHorizontal,
  SunMedium,
  X,
} from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';
import { cn } from '../../lib/utils';
import {
  DEFAULT_CUSTOM_COUNTDOWN,
  loadCustomCountdown,
  saveCustomCountdown,
} from './api';
import './lifeRpg.css';
import type { CustomCountdownConfig, LifeProgressGridProps } from './types';

const MS_PER_DAY = 86_400_000;
const YEAR_LATTICE_COUNT = 60;
const YEAR_QUARTERS = [0, 1, 2, 3] as const;
const COLS_PER_QUARTER = 3;
const ROWS_PER_COL = 5;

const WINDOW_START_MIN = 8 * 60; // 08:00
const WINDOW_END_MIN = 23 * 60; // 23:00
const WINDOW_SPAN_MIN = WINDOW_END_MIN - WINDOW_START_MIN; // 900 min (15h)
const GOLDEN_START_MIN = 9 * 60 + 30; // 09:30
const GOLDEN_END_MIN = 12 * 60; // 12:00

const SEASONAL_MARKERS = [
  { label: '立春', leftPct: 0, align: 'start' as const },
  { label: '春分', leftPct: 25, align: 'center' as const },
  { label: '夏至', leftPct: 50, align: 'center' as const },
  { label: '秋分', leftPct: 75, align: 'center' as const },
  { label: '岁末', leftPct: 100, align: 'end' as const },
] as const;

const WEEKDAY_HEADERS = ['一', '二', '三', '四', '五', '六', '日'] as const;
const MONTH_SEGMENTS = ['上旬', '中旬', '下旬'] as const;

const RULER_HOUR_MARKERS = [
  { hour: 8, leftPct: 0, align: 'start' as const },
  { hour: 12, leftPct: ((12 - 8) / 15) * 100, align: 'center' as const },
  { hour: 16, leftPct: ((16 - 8) / 15) * 100, align: 'center' as const },
  { hour: 20, leftPct: ((20 - 8) / 15) * 100, align: 'center' as const },
  { hour: 23, leftPct: 100, align: 'end' as const },
] as const;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function padTwo(value: number): string {
  return String(value).padStart(2, '0');
}

function parseLocalDate(isoDate: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(year, month - 1, day, 0, 0, 0, 0);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    return null;
  }
  return parsed;
}

function formatChineseDate(isoDate: string): string {
  const parsed = parseLocalDate(isoDate);
  if (!parsed) return isoDate;
  return `${parsed.getFullYear()} 年 ${parsed.getMonth() + 1} 月 ${parsed.getDate()} 日`;
}

export function LifeProgressGrid({ profile, theme, now }: LifeProgressGridProps) {
  const nowTimestamp = now ? now.getTime() : Date.now();
  const [countdown, setCountdown] = useState<CustomCountdownConfig>(() => loadCustomCountdown());
  const [isEditingCountdown, setIsEditingCountdown] = useState(false);
  const [draftTitle, setDraftTitle] = useState(countdown.title);
  const [draftDate, setDraftDate] = useState(countdown.targetDate);
  const [draftNote, setDraftNote] = useState(countdown.note ?? '');

  // Level & XP metrics
  const xpRatio = clamp(
    profile.nextLevelXp > 0 ? (profile.currentXp / profile.nextLevelXp) * 100 : 0,
    0,
    100,
  );
  const xpRemaining = Math.max(0, profile.nextLevelXp - profile.currentXp);
  const weeklyHours = (profile.weeklyFocusMinutes / 60).toFixed(1);

  // Real-time temporal calculations derived from nowTimestamp
  const metrics = useMemo(() => {
    const currentNow = new Date(nowTimestamp);
    const year = currentNow.getFullYear();
    const month = currentNow.getMonth();
    const dayOfMonth = currentNow.getDate();

    // 1. Year progress
    const startOfYear = new Date(year, 0, 1, 0, 0, 0, 0);
    const startOfNextYear = new Date(year + 1, 0, 1, 0, 0, 0, 0);
    const yearTotalMs = startOfNextYear.getTime() - startOfYear.getTime();
    const yearElapsedMs = clamp(currentNow.getTime() - startOfYear.getTime(), 0, yearTotalMs);
    const yearPercent = (yearElapsedMs / yearTotalMs) * 100;
    const totalDaysInYear = Math.round(yearTotalMs / MS_PER_DAY);
    const todayMidnight = new Date(year, month, dayOfMonth, 0, 0, 0, 0);
    const dayOfYear = clamp(
      Math.round((todayMidnight.getTime() - startOfYear.getTime()) / MS_PER_DAY) + 1,
      1,
      totalDaysInYear,
    );
    const remainingDaysInYear = Math.max(0, totalDaysInYear - dayOfYear);
    const yearActiveCell = clamp(
      Math.floor((yearElapsedMs / yearTotalMs) * YEAR_LATTICE_COUNT),
      0,
      YEAR_LATTICE_COUNT - 1,
    );

    // 2. Month progress & Monday-first calendar alignment
    const startOfMonth = new Date(year, month, 1, 0, 0, 0, 0);
    const startOfNextMonth = new Date(year, month + 1, 1, 0, 0, 0, 0);
    const monthTotalMs = startOfNextMonth.getTime() - startOfMonth.getTime();
    const monthElapsedMs = clamp(currentNow.getTime() - startOfMonth.getTime(), 0, monthTotalMs);
    const monthPercent = (monthElapsedMs / monthTotalMs) * 100;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const remainingDaysInMonth = Math.max(0, daysInMonth - dayOfMonth);
    const monthLeadingSlots = (startOfMonth.getDay() + 6) % 7; // Monday = 0 .. Sunday = 6

    // 3. Today active energy window (08:00 — 23:00)
    const minutesNow = currentNow.getHours() * 60 + currentNow.getMinutes();
    const elapsedWindowMin = clamp(minutesNow - WINDOW_START_MIN, 0, WINDOW_SPAN_MIN);
    const remainingWindowMin = Math.max(0, WINDOW_SPAN_MIN - elapsedWindowMin);
    const dayWindowPercent = (elapsedWindowMin / WINDOW_SPAN_MIN) * 100;
    const goldenLeftPercent = ((GOLDEN_START_MIN - WINDOW_START_MIN) / WINDOW_SPAN_MIN) * 100;
    const goldenWidthPercent = ((GOLDEN_END_MIN - GOLDEN_START_MIN) / WINDOW_SPAN_MIN) * 100;
    const currentTimeLabel = `${padTwo(currentNow.getHours())}:${padTwo(currentNow.getMinutes())}`;

    let windowStatusLabel = '活跃专注时段进行中';
    let remainingWindowText = `余 ${Math.floor(remainingWindowMin / 60)} 小时 ${remainingWindowMin % 60} 分`;
    if (minutesNow < WINDOW_START_MIN) {
      const waitMin = WINDOW_START_MIN - minutesNow;
      windowStatusLabel = '晨间精力窗口待启';
      remainingWindowText = `距开启 ${Math.floor(waitMin / 60)} 小时 ${waitMin % 60} 分`;
    } else if (minutesNow >= GOLDEN_START_MIN && minutesNow <= GOLDEN_END_MIN) {
      windowStatusLabel = '当前处于上午黄金专注段';
    } else if (minutesNow >= WINDOW_END_MIN) {
      windowStatusLabel = '今日活跃窗口已静息';
      remainingWindowText = '今日活跃时段已收束';
    }

    // 4. Custom milestone countdown
    const parsedTarget =
      parseLocalDate(countdown.targetDate) ?? parseLocalDate(DEFAULT_CUSTOM_COUNTDOWN.targetDate)!;
    const diffDays = Math.round((parsedTarget.getTime() - todayMidnight.getTime()) / MS_PER_DAY);
    const remainingWeeks = diffDays > 0 ? Math.max(1, Math.ceil(diffDays / 7)) : 0;

    let countdownPhaseLabel = '稳步筑基';
    if (diffDays <= 0) {
      countdownPhaseLabel = diffDays === 0 ? '今日达阵' : '节点已达成';
    } else if (diffDays <= 21) {
      countdownPhaseLabel = '终段冲刺';
    } else if (diffDays <= 60) {
      countdownPhaseLabel = '中段推进';
    }

    let countdownProgress = 100;
    if (diffDays > 0) {
      const anchorStart =
        parsedTarget.getFullYear() === year
          ? startOfYear
          : new Date(parsedTarget.getTime() - 180 * MS_PER_DAY);
      const totalSpanDays = Math.max(
        1,
        Math.round((parsedTarget.getTime() - anchorStart.getTime()) / MS_PER_DAY),
      );
      const elapsedSpanDays = clamp(totalSpanDays - diffDays, 0, totalSpanDays);
      countdownProgress = clamp((elapsedSpanDays / totalSpanDays) * 100, 3, 98);
    }

    return {
      year,
      monthLabel: `${month + 1} 月`,
      dayOfYear,
      totalDaysInYear,
      remainingDaysInYear,
      yearPercent,
      yearActiveCell,
      dayOfMonth,
      daysInMonth,
      remainingDaysInMonth,
      monthLeadingSlots,
      monthPercent,
      dayWindowPercent,
      goldenLeftPercent,
      goldenWidthPercent,
      currentTimeLabel,
      windowStatusLabel,
      remainingWindowText,
      diffDays,
      remainingWeeks,
      countdownPhaseLabel,
      countdownProgress,
      formattedTargetDate: formatChineseDate(countdown.targetDate),
    };
  }, [nowTimestamp, countdown.targetDate]);

  const openEditor = () => {
    setDraftTitle(countdown.title);
    setDraftDate(countdown.targetDate);
    setDraftNote(countdown.note ?? '');
    setIsEditingCountdown(true);
  };

  const handleSaveCountdown = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const saved = saveCustomCountdown({
      title: draftTitle,
      targetDate: draftDate,
      note: draftNote,
    });
    setCountdown(saved);
    setDraftTitle(saved.title);
    setDraftDate(saved.targetDate);
    setDraftNote(saved.note ?? '');
    setIsEditingCountdown(false);
  };

  const handleResetCountdown = () => {
    const saved = saveCustomCountdown(DEFAULT_CUSTOM_COUNTDOWN);
    setCountdown(saved);
    setDraftTitle(saved.title);
    setDraftDate(saved.targetDate);
    setDraftNote(saved.note ?? '');
    setIsEditingCountdown(false);
  };

  const monthCalendarCells = useMemo(() => {
    const cells: Array<number | null> = [];
    for (let i = 0; i < metrics.monthLeadingSlots; i += 1) {
      cells.push(null);
    }
    for (let day = 1; day <= metrics.daysInMonth; day += 1) {
      cells.push(day);
    }
    return cells;
  }, [metrics.daysInMonth, metrics.monthLeadingSlots]);

  const monthNeedsCompactRows = monthCalendarCells.length > 35;

  return (
    <section
      aria-label="成长等级与时间进度矩阵"
      className="space-y-3.5"
      data-testid="life-progress-grid"
      data-theme-mode={theme}
    >
      {/* Top Level & Momentum Atelier Bar */}
      <div className="lrpg-level-bar px-5 py-3.5 sm:px-6">
        <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
          {/* Identity & Streak */}
          <div className="flex min-w-0 items-center gap-3.5">
            <div
              className="lrpg-level-crest flex h-[52px] w-[52px] shrink-0 flex-col items-center justify-center"
              aria-label={`当前成长等级 Lv.${profile.level}`}
            >
              <span className="text-[18px] leading-none font-semibold tracking-tight text-[var(--gr-accent-text)] tabular-nums">
                Lv.{profile.level}
              </span>
              <span className="mt-1 text-[13px] leading-none font-medium text-[var(--gr-ink-3)]">
                阶位
              </span>
            </div>

            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-[19px] leading-[1.3] font-semibold tracking-tight text-[var(--gr-ink-1)]">
                  {profile.title}
                </h2>
                <span className="lrpg-accent-pill inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[13px] font-medium tabular-nums">
                  <Flame
                    className="h-4 w-4 shrink-0 text-[var(--gr-accent-text)]"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <span>连续节律 {profile.streakDays} 天</span>
                </span>
              </div>
              <p className="text-[13.5px] leading-[1.5] text-[var(--gr-ink-2)]">{profile.motto}</p>
            </div>
          </div>

          {/* Refined XP Progression Rail */}
          <div className="w-full shrink-0 space-y-1.5 lg:w-[360px]">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[13px] font-medium text-[var(--gr-ink-3)]">进阶积淀</span>
              <span className="text-[13.5px] font-semibold text-[var(--gr-ink-1)] tabular-nums">
                {profile.currentXp.toLocaleString('zh-CN')} /{' '}
                {profile.nextLevelXp.toLocaleString('zh-CN')} 经验
              </span>
            </div>

            <div
              className="lrpg-xp-track relative h-2 w-full overflow-hidden rounded-full"
              role="progressbar"
              aria-label="当前等级经验进度"
              aria-valuemin={0}
              aria-valuemax={profile.nextLevelXp}
              aria-valuenow={profile.currentXp}
            >
              <div
                className="lrpg-xp-fill h-full rounded-full"
                style={{ width: `${xpRatio}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[13px] tabular-nums">
              <span className="text-[var(--gr-ink-3)]">
                距 Lv.{profile.level + 1} 还差 {xpRemaining.toLocaleString('zh-CN')} 经验
              </span>
              <span className="text-[var(--gr-ink-2)]">
                本周专注 {weeklyHours} 小时 · 闭环 {profile.completedTasksThisWeek} 项
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 4-Card Life & Milestone Progress Matrix */}
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
        {/* Card A: Annual Progress with 4-Quarter Grouped 60-Cell Horology Lattice */}
        <article
          className="lrpg-card flex flex-col justify-between gap-3 p-4 sm:px-5"
          data-testid="progress-card-year"
        >
          <div className="space-y-2">
            <div className="flex min-h-8 items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Compass
                  className="h-4 w-4 shrink-0 text-[var(--gr-accent-text)]"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <h3 className="text-[15px] font-semibold text-[var(--gr-ink-1)]">
                  {metrics.year} 年度已过
                </h3>
              </div>
              <span className="text-[13px] text-[var(--gr-ink-3)] tabular-nums">
                第 {metrics.dayOfYear} / {metrics.totalDaysInYear} 天
              </span>
            </div>

            <div className="flex items-baseline justify-between gap-3">
              <p className="text-[28px] leading-none font-semibold tracking-tight text-[var(--gr-ink-1)] tabular-nums">
                {metrics.yearPercent.toFixed(2)}%
              </p>
              <span className="text-[13.5px] font-medium text-[var(--gr-ink-2)] tabular-nums">
                余 {metrics.remainingDaysInYear} 天
              </span>
            </div>
          </div>

          {/* 4-Quarter Grouped 60-Cell Micro-Dot Lattice (4 quarters × 3 months × 5 cells) */}
          <div
            className="grid grid-cols-4 divide-x divide-[var(--gr-border)] py-0.5"
            role="img"
            aria-label={`${metrics.year} 年度已过 ${metrics.yearPercent.toFixed(2)}%，按四季十二月划分为 60 格刻度`}
          >
            {YEAR_QUARTERS.map((quarterIdx) => (
              <div
                key={quarterIdx}
                className={cn(
                  'grid grid-cols-3 justify-items-center gap-x-1.5 gap-y-2',
                  quarterIdx === 0 && 'pr-2.5',
                  quarterIdx > 0 && quarterIdx < 3 && 'px-2.5',
                  quarterIdx === 3 && 'pl-2.5',
                )}
              >
                {Array.from({ length: ROWS_PER_COL }, (_, rowIdx) =>
                  Array.from({ length: COLS_PER_QUARTER }, (_, colOffset) => {
                    const monthCol = quarterIdx * COLS_PER_QUARTER + colOffset;
                    const cellIndex = monthCol * ROWS_PER_COL + rowIdx;
                    const state =
                      cellIndex < metrics.yearActiveCell
                        ? 'elapsed'
                        : cellIndex === metrics.yearActiveCell
                          ? 'current'
                          : 'remaining';
                    return (
                      <span
                        key={cellIndex}
                        title={`${monthCol + 1} 月 · 刻度 ${rowIdx + 1}/${ROWS_PER_COL}`}
                        className={cn(
                          'lrpg-dot-cell h-[10px] w-[10px] rounded-full',
                          state === 'elapsed' && 'lrpg-dot-cell--elapsed',
                          state === 'current' && 'lrpg-dot-cell--current',
                          state === 'remaining' && 'lrpg-dot-cell--remaining',
                        )}
                      />
                    );
                  }),
                )}
              </div>
            ))}
          </div>

          {/* Precision Rail + Geometrically Aligned Seasonal Markers */}
          <div className="space-y-1.5 pt-0.5">
            <div className="lrpg-rail-track relative h-[5px] w-full overflow-hidden rounded-full">
              <div
                className="lrpg-xp-fill h-full rounded-full"
                style={{
                  width: `${Math.max(metrics.yearPercent, metrics.yearPercent > 0 ? 1.6 : 0)}%`,
                }}
              />
              <span className="lrpg-rail-tick" style={{ left: '25%' }} aria-hidden="true" />
              <span className="lrpg-rail-tick" style={{ left: '50%' }} aria-hidden="true" />
              <span className="lrpg-rail-tick" style={{ left: '75%' }} aria-hidden="true" />
            </div>
            <div className="relative h-5 w-full text-[13px] text-[var(--gr-ink-3)]">
              {SEASONAL_MARKERS.map((marker) => (
                <span
                  key={marker.label}
                  className={cn(
                    'absolute top-0 leading-5 whitespace-nowrap',
                    marker.align === 'start' && 'left-0',
                    marker.align === 'center' && '-translate-x-1/2',
                    marker.align === 'end' && 'right-0',
                  )}
                  style={marker.align === 'center' ? { left: `${marker.leftPct}%` } : undefined}
                >
                  {marker.label}
                </span>
              ))}
            </div>
          </div>
        </article>

        {/* Card B: Monthly Progress with Centered Swiss Horology Calendar Dot Matrix */}
        <article
          className="lrpg-card flex flex-col justify-between gap-3 p-4 sm:px-5"
          data-testid="progress-card-month"
        >
          <div className="space-y-2">
            <div className="flex min-h-8 items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarDays
                  className="h-4 w-4 shrink-0 text-[var(--gr-accent-text)]"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <h3 className="text-[15px] font-semibold text-[var(--gr-ink-1)]">
                  本月进度
                </h3>
                <span className="text-[13px] text-[var(--gr-ink-3)] tabular-nums">
                  {metrics.monthLabel}
                </span>
              </div>
              <span className="text-[13px] text-[var(--gr-ink-3)] tabular-nums">
                第 {metrics.dayOfMonth} / {metrics.daysInMonth} 日
              </span>
            </div>

            <div className="flex items-baseline justify-between gap-3">
              <p className="text-[28px] leading-none font-semibold tracking-tight text-[var(--gr-ink-1)] tabular-nums">
                {metrics.monthPercent.toFixed(1)}%
              </p>
              <span className="text-[13.5px] font-medium text-[var(--gr-ink-2)] tabular-nums">
                余 {metrics.remainingDaysInMonth} 天
              </span>
            </div>
          </div>

          {/* Centered Swiss Calendar Dot Matrix (Mon..Sun headers + exact day cells) */}
          <div
            className="mx-auto w-full max-w-[400px] space-y-1.5"
            role="img"
            aria-label={`${metrics.monthLabel}已过 ${metrics.dayOfMonth} 日，共 ${metrics.daysInMonth} 日`}
          >
            <div className="grid grid-cols-7 justify-items-center text-[13px] leading-none font-medium text-[var(--gr-ink-3)]">
              {WEEKDAY_HEADERS.map((weekday) => (
                <span key={weekday}>{weekday}</span>
              ))}
            </div>
            <div
              className={cn(
                'grid grid-cols-7 justify-items-center',
                monthNeedsCompactRows ? 'gap-y-1.5' : 'gap-y-2',
              )}
            >
              {monthCalendarCells.map((day, idx) => {
                if (day === null) {
                  return (
                    <span
                      key={`pad-${idx}`}
                      className="flex h-[11px] w-[11px] items-center justify-center"
                      aria-hidden="true"
                    >
                      <span className="h-[3px] w-[3px] rounded-full bg-[var(--gr-border-strong)]" />
                    </span>
                  );
                }
                const state =
                  day < metrics.dayOfMonth
                    ? 'elapsed'
                    : day === metrics.dayOfMonth
                      ? 'current'
                      : 'remaining';
                return (
                  <span
                    key={day}
                    title={`${metrics.monthLabel} ${day} 日`}
                    className={cn(
                      'lrpg-dot-cell h-[11px] w-[11px] rounded-full',
                      state === 'elapsed' && 'lrpg-dot-cell--elapsed',
                      state === 'current' && 'lrpg-dot-cell--current',
                      state === 'remaining' && 'lrpg-dot-cell--remaining',
                    )}
                  />
                );
              })}
            </div>
          </div>

          {/* Month Rail + Geometrically Centered 3-Decade Segments */}
          <div className="space-y-1.5 pt-0.5">
            <div className="lrpg-rail-track relative h-[5px] w-full overflow-hidden rounded-full">
              <div
                className="lrpg-xp-fill h-full rounded-full"
                style={{
                  width: `${Math.max(metrics.monthPercent, metrics.monthPercent > 0 ? 2 : 0)}%`,
                }}
              />
              <span
                className="lrpg-rail-tick lrpg-rail-tick--warm"
                style={{ left: '33.3333%' }}
                aria-hidden="true"
              />
              <span
                className="lrpg-rail-tick lrpg-rail-tick--warm"
                style={{ left: '66.6667%' }}
                aria-hidden="true"
              />
            </div>
            <div className="grid grid-cols-3 text-center text-[13px] leading-5 text-[var(--gr-ink-3)]">
              {MONTH_SEGMENTS.map((label) => (
                <span key={label}>{label}</span>
              ))}
            </div>
          </div>
        </article>

        {/* Card C: Today Active Focus Window (08:00 — 23:00) */}
        <article
          className="lrpg-card flex flex-col justify-between gap-3 p-4 sm:px-5"
          data-testid="progress-card-day-window"
        >
          <div className="space-y-2">
            <div className="flex min-h-8 items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <SunMedium
                  className="h-4 w-4 shrink-0 text-[var(--gr-accent-text)]"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <h3 className="text-[15px] font-semibold text-[var(--gr-ink-1)]">
                  今日精力窗口
                </h3>
              </div>
              <span className="text-[13px] text-[var(--gr-ink-3)] tabular-nums">
                08:00 — 23:00
              </span>
            </div>

            <div className="flex items-baseline justify-between gap-3">
              <p className="text-[28px] leading-none font-semibold tracking-tight text-[var(--gr-ink-1)] tabular-nums">
                {metrics.dayWindowPercent.toFixed(1)}%
              </p>
              <span className="text-[13.5px] font-medium text-[var(--gr-ink-2)] tabular-nums">
                {metrics.remainingWindowText}
              </span>
            </div>
          </div>

          {/* Graduated Ruler with Exact Proportional Axis Labels & Refined Golden Band */}
          <div className="space-y-1.5">
            <div
              className="lrpg-ruler-track relative h-9 w-full rounded-[8px]"
              role="img"
              aria-label={`今日活跃窗口 08:00 至 23:00，当前 ${metrics.currentTimeLabel}，已推进 ${metrics.dayWindowPercent.toFixed(1)}%`}
            >
              {/* Elapsed progress wash */}
              <div
                className="lrpg-ruler-elapsed absolute inset-y-0 left-0 rounded-l-[7px]"
                style={{ width: `${metrics.dayWindowPercent}%` }}
              />

              {/* 09:30 — 12:00 Sleek Golden Focus Sector */}
              <div
                className="lrpg-ruler-golden absolute inset-y-0"
                style={{
                  left: `${metrics.goldenLeftPercent}%`,
                  width: `${metrics.goldenWidthPercent}%`,
                }}
                title="上午黄金专注段 09:30 — 12:00"
              >
                <span className="lrpg-ruler-golden-dot" aria-hidden="true" />
              </div>

              {/* Hourly Graduation Ticks (09:00 .. 22:00) */}
              {Array.from({ length: 14 }, (_, idx) => {
                const hourOffset = idx + 1;
                const leftPct = (hourOffset / 15) * 100;
                const isMajor = (8 + hourOffset) % 4 === 0;
                return (
                  <span
                    key={hourOffset}
                    aria-hidden="true"
                    className={cn(
                      'lrpg-ruler-mark absolute bottom-0 w-px',
                      isMajor ? 'h-3.5 lrpg-ruler-mark--major' : 'h-2',
                    )}
                    style={{ left: `${leftPct}%` }}
                  />
                );
              })}

              {/* Live Current-Time Precision Marker Needle */}
              <div
                className="lrpg-ruler-needle absolute -top-1 -bottom-1"
                style={{ left: `${clamp(metrics.dayWindowPercent, 1.2, 98.8)}%` }}
                aria-hidden="true"
              >
                <span className="lrpg-ruler-needle-cap" />
              </div>
            </div>

            {/* Exact Proportional Axis Labels Aligned Directly Under Major Ticks */}
            <div className="relative h-5 w-full text-[13px] text-[var(--gr-ink-3)] tabular-nums">
              {RULER_HOUR_MARKERS.map((marker) => (
                <span
                  key={marker.hour}
                  className={cn(
                    'absolute top-0 leading-5 whitespace-nowrap',
                    marker.align === 'start' && 'left-0',
                    marker.align === 'center' && '-translate-x-1/2',
                    marker.align === 'end' && 'right-0',
                  )}
                  style={marker.align === 'center' ? { left: `${marker.leftPct}%` } : undefined}
                >
                  {`${padTwo(marker.hour)}:00`}
                </span>
              ))}
            </div>
          </div>

          {/* Golden Zone Legend + Current Status */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--gr-border)] pt-2.5 text-[13px]">
            <span className="inline-flex items-center gap-2 font-medium text-[var(--gr-accent-text)] tabular-nums">
              <span
                className="inline-block h-2 w-2 rounded-full bg-[var(--gr-accent)]"
                aria-hidden="true"
              />
              <span>上午黄金专注段 09:30 — 12:00</span>
            </span>
            <span className="text-[var(--gr-ink-2)] tabular-nums">
              {metrics.windowStatusLabel} · {metrics.currentTimeLabel}
            </span>
          </div>
        </article>

        {/* Card D: Custom Milestone Countdown */}
        <article
          className="lrpg-card flex flex-col justify-between gap-3 p-4 sm:px-5"
          data-testid="progress-card-countdown"
        >
          <div className="space-y-2">
            <div className="flex min-h-8 items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <CalendarRange
                  className="h-4 w-4 shrink-0 text-[var(--gr-accent-text)]"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <h3 className="truncate text-[15px] font-semibold text-[var(--gr-ink-1)]">
                  {countdown.title}
                </h3>
              </div>

              <button
                type="button"
                onClick={() => (isEditingCountdown ? setIsEditingCountdown(false) : openEditor())}
                aria-expanded={isEditingCountdown}
                data-testid="countdown-edit-toggle"
                className="lrpg-btn-ghost inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 px-2.5 text-[13px] font-medium"
              >
                {isEditingCountdown ? (
                  <>
                    <X className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                    <span>收起</span>
                  </>
                ) : (
                  <>
                    <SlidersHorizontal
                      className="h-4 w-4 shrink-0"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                    <span>设置目标日</span>
                  </>
                )}
              </button>
            </div>

            {!isEditingCountdown ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <div className="flex items-baseline gap-1.5 tabular-nums">
                    {metrics.diffDays > 0 ? (
                      <>
                        <span className="text-[14px] font-medium text-[var(--gr-ink-2)]">剩余</span>
                        <span className="text-[28px] leading-none font-semibold tracking-tight text-[var(--gr-ink-1)]">
                          {metrics.diffDays}
                        </span>
                        <span className="text-[14px] font-medium text-[var(--gr-ink-2)]">天</span>
                      </>
                    ) : metrics.diffDays === 0 ? (
                      <span className="text-[28px] leading-none font-semibold text-[var(--gr-accent-text)]">
                        就在今日
                      </span>
                    ) : (
                      <>
                        <span className="text-[14px] font-medium text-[var(--gr-ink-2)]">已过</span>
                        <span className="text-[28px] leading-none font-semibold tracking-tight text-[var(--gr-ink-1)]">
                          {Math.abs(metrics.diffDays)}
                        </span>
                        <span className="text-[14px] font-medium text-[var(--gr-ink-2)]">天</span>
                      </>
                    )}
                  </div>
                  <span className="text-[13px] text-[var(--gr-ink-3)] tabular-nums">
                    目标日 {metrics.formattedTargetDate}
                  </span>
                </div>

                {countdown.note && (
                  <p className="text-[13.5px] leading-[1.5] text-[var(--gr-ink-2)]">
                    {countdown.note}
                  </p>
                )}

                {/* Concise Milestone Cadence Sub-Row */}
                <div className="grid grid-cols-3 divide-x divide-[var(--gr-border)] border-t border-[var(--gr-border)] pt-2 text-[13px]">
                  <div className="pr-3">
                    <span className="block text-[var(--gr-ink-3)]">剩余周数</span>
                    <span className="mt-0.5 block font-semibold text-[var(--gr-ink-1)] tabular-nums">
                      {metrics.diffDays > 0 ? `约 ${metrics.remainingWeeks} 周` : '已收官'}
                    </span>
                  </div>
                  <div className="px-3">
                    <span className="block text-[var(--gr-ink-3)]">当前节拍</span>
                    <span className="mt-0.5 block font-semibold text-[var(--gr-ink-1)] tabular-nums">
                      {weeklyHours} 小时/周
                    </span>
                  </div>
                  <div className="pl-3">
                    <span className="block text-[var(--gr-ink-3)]">阶段状态</span>
                    <span className="mt-0.5 block font-semibold text-[var(--gr-accent-text)]">
                      {metrics.countdownPhaseLabel}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <form
                onSubmit={handleSaveCountdown}
                className="space-y-3 border-t border-[var(--gr-border)] pt-3"
                data-testid="countdown-edit-form"
              >
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <label className="space-y-1">
                    <span className="block text-[13px] font-medium text-[var(--gr-ink-2)]">
                      里程碑名称
                    </span>
                    <input
                      type="text"
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      maxLength={28}
                      required
                      placeholder="例如：毕业答辩倒计时"
                      className="lrpg-input h-9 w-full px-3 text-[13.5px]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[13px] font-medium text-[var(--gr-ink-2)]">
                      目标日期
                    </span>
                    <input
                      type="date"
                      value={draftDate}
                      onChange={(e) => setDraftDate(e.target.value)}
                      required
                      className="lrpg-input h-9 w-full px-3 text-[13.5px] tabular-nums"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="block text-[13px] font-medium text-[var(--gr-ink-2)]">
                    节点备注
                  </span>
                  <input
                    type="text"
                    value={draftNote}
                    onChange={(e) => setDraftNote(e.target.value)}
                    maxLength={60}
                    placeholder="记录核心准备事项或节奏锚点"
                    className="lrpg-input h-9 w-full px-3 text-[13.5px]"
                  />
                </label>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={handleResetCountdown}
                    className="lrpg-btn-ghost inline-flex h-8 cursor-pointer items-center gap-1.5 px-2.5 text-[13px] font-medium"
                  >
                    <RotateCcw className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                    <span>恢复默认</span>
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsEditingCountdown(false)}
                      className="lrpg-btn-ghost inline-flex h-8 cursor-pointer items-center px-3 text-[13px] font-medium"
                    >
                      取消
                    </button>
                    <button
                      type="submit"
                      data-testid="countdown-save-btn"
                      className="lrpg-btn-primary inline-flex h-8 cursor-pointer items-center px-3.5 text-[13px] font-medium"
                    >
                      保存
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>

          {/* Precision Countdown Progress Footer with Quarter Ticks */}
          {!isEditingCountdown && (
            <div className="space-y-1.5 border-t border-[var(--gr-border)] pt-2.5">
              <div className="lrpg-rail-track relative h-[5px] w-full overflow-hidden rounded-full">
                <div
                  className="lrpg-xp-fill h-full rounded-full"
                  style={{ width: `${metrics.countdownProgress}%` }}
                />
                <span className="lrpg-rail-tick" style={{ left: '25%' }} aria-hidden="true" />
                <span className="lrpg-rail-tick" style={{ left: '50%' }} aria-hidden="true" />
                <span className="lrpg-rail-tick" style={{ left: '75%' }} aria-hidden="true" />
              </div>
              <div className="flex items-center justify-between text-[13px] tabular-nums">
                <span className="text-[var(--gr-ink-3)]">关键节点推进刻度</span>
                <span className="font-medium text-[var(--gr-ink-2)]">
                  {Math.round(metrics.countdownProgress)}%
                </span>
              </div>
            </div>
          )}
        </article>
      </div>
    </section>
  );
}
