import { AlertTriangle, CalendarDays, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { cn } from '../../lib/utils';
import {
  fetchChinaHolidays,
  formatChineseMonthDay,
  formatFriendlyError,
  formatMakeupWorkdayLabel,
} from './api';
import type { ChinaHolidaysResponse, ChinaHolidayStripProps, ChinaHolidayUpcoming } from './types';

function formatRange(item: ChinaHolidayUpcoming): string {
  const start = formatChineseMonthDay(item.startDate);
  const end = formatChineseMonthDay(item.endDate);
  if (start === end) {
    return `${start}（共 ${item.durationDays} 天）`;
  }
  return `${start} – ${end}（共 ${item.durationDays} 天）`;
}

function formatMakeupWorkdays(dates: string[]): string {
  return dates
    .slice(0, 3)
    .map((date) => formatMakeupWorkdayLabel(date))
    .filter((label) => label.length > 0)
    .join('、');
}

function formatCountdownPrefix(name: string): string {
  const trimmed = name.trim();
  if (trimmed.endsWith('假期') || trimmed.endsWith('假')) {
    return `距${trimmed}还有`;
  }
  return `距${trimmed}放假还有`;
}

export function ChinaHolidayStrip({
  year = new Date().getFullYear(),
  referenceDate,
  className,
}: ChinaHolidayStripProps) {
  const [data, setData] = useState<ChinaHolidaysResponse | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadHolidays = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetchChinaHolidays(year, referenceDate);
      setData(response);
      setSelectedIndex(0);
    } catch (err) {
      setError(formatFriendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [year, referenceDate]);

  useEffect(() => {
    void loadHolidays();
  }, [loadHolidays]);

  const upcomingList = data?.upcoming ?? [];
  const activeHoliday = upcomingList[selectedIndex] ?? upcomingList[0] ?? null;

  if (loading && !data) {
    return (
      <section
        aria-label="中国法定节假日与调休提示"
        data-testid="china-holiday-strip"
        className={cn(
          'flex min-h-[54px] items-center justify-between gap-4 rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-5 py-3 shadow-[var(--gr-shadow-card)]',
          className,
        )}
      >
        <div className="flex items-center gap-2.5 text-[13.5px] text-[var(--gr-ink-2)]">
          <CalendarDays className="h-4 w-4 shrink-0 text-[var(--gr-accent-text)]" strokeWidth={1.5} aria-hidden="true" />
          <span>正在核对 {year} 年中国法定节假日与调休排期…</span>
        </div>
      </section>
    );
  }

  if (error && !activeHoliday) {
    return (
      <section
        aria-label="中国法定节假日与调休提示"
        data-testid="china-holiday-strip"
        className={cn(
          'flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-5 py-3 shadow-[var(--gr-shadow-card)]',
          className,
        )}
      >
        <div className="flex items-center gap-2.5 text-[13.5px] text-[var(--gr-ink-2)]">
          <CalendarDays className="h-4 w-4 shrink-0 text-[var(--gr-ink-2)]" strokeWidth={1.5} aria-hidden="true" />
          <span>{error}</span>
        </div>
        <button
          type="button"
          onClick={() => void loadHolidays()}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3 text-[13px] font-medium text-[var(--gr-ink-1)] transition-colors hover:bg-[var(--gr-surface-hover)]"
        >
          <RefreshCw className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
          <span>重新获取</span>
        </button>
      </section>
    );
  }

  if (!activeHoliday) {
    return (
      <section
        aria-label="中国法定节假日与调休提示"
        data-testid="china-holiday-strip"
        className={cn(
          'flex items-center justify-between gap-3 rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-5 py-3 shadow-[var(--gr-shadow-card)]',
          className,
        )}
      >
        <div className="flex items-center gap-2.5 text-[13.5px] text-[var(--gr-ink-2)]">
          <CalendarDays className="h-4 w-4 shrink-0 text-[var(--gr-accent-text)]" strokeWidth={1.5} aria-hidden="true" />
          <span>{data?.year ?? year} 年剩余法定节假日已全部度过，当前排期无调休干扰。</span>
        </div>
      </section>
    );
  }

  const makeupLabels = formatMakeupWorkdays(activeHoliday.adjustedWorkdays);
  const hasMakeupWorkdays = makeupLabels.length > 0;
  const visibleTabs = upcomingList.slice(0, 4);

  return (
    <section
      aria-label="中国法定节假日与调休提示"
      data-testid="china-holiday-strip"
      className={cn(
        'rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-5 py-3 shadow-[var(--gr-shadow-card)]',
        className,
      )}
    >
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:gap-4">
        {/* 左段：近期法定节假日倒计时与放假区间 */}
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap text-[14px] font-semibold text-[var(--gr-ink-1)]">
            <CalendarDays
              className="h-4 w-4 shrink-0 text-[var(--gr-accent-text)]"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            {activeHoliday.isOngoing ? (
              <span>{activeHoliday.name}进行中</span>
            ) : (
              <span>
                {formatCountdownPrefix(activeHoliday.name)}{' '}
                <strong className="tabular-nums text-[var(--gr-accent-text)]">
                  {activeHoliday.daysUntil}
                </strong>{' '}
                天
              </span>
            )}
          </span>

          <span
            className="hidden h-3.5 w-px shrink-0 bg-[var(--gr-border-strong)] sm:inline-block"
            aria-hidden="true"
          />

          <span className="shrink-0 whitespace-nowrap tabular-nums text-[13.5px] text-[var(--gr-ink-2)]">
            {formatRange(activeHoliday)}
          </span>
        </div>

        {/* 中段：调休补班高亮提醒与排期避坑建议 */}
        <div className="min-w-0 flex-1">
          {hasMakeupWorkdays ? (
            <div
              data-testid="holiday-makeup-alert"
              className="flex min-w-0 items-start gap-2 rounded-[8px] border border-[var(--gr-amber-border)] bg-[var(--gr-amber-soft)] px-3 py-1.5 text-[13px] leading-[20px] text-[var(--gr-ink-1)]"
            >
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gr-amber)]"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span className="min-w-0 break-words">
                <strong className="font-semibold text-[var(--gr-amber)]">调休补班</strong>{' '}
                <span className="tabular-nums font-medium">{makeupLabels}</span>
                {activeHoliday.advice && (
                  <>
                    <span className="mx-1.5 text-[var(--gr-ink-2)]">·</span>
                    <span className="text-[var(--gr-ink-1)]">{activeHoliday.advice}</span>
                  </>
                )}
              </span>
            </div>
          ) : (
            <p className="min-w-0 break-words text-[13px] leading-[20px] text-[var(--gr-ink-2)]">
              无需调休补班
              {activeHoliday.advice ? ` · ${activeHoliday.advice}` : ''}
            </p>
          )}
        </div>

        {/* 右段：收拢至同一主行的近期节假日切换 */}
        {visibleTabs.length > 1 && (
          <div
            className="flex shrink-0 items-center gap-1 lg:border-l lg:border-[var(--gr-border)] lg:pl-3.5"
            role="group"
            aria-label="切换近期法定节假日"
          >
            {visibleTabs.map((item, idx) => {
              const isActive = idx === selectedIndex;
              return (
                <button
                  key={`${item.name}-${item.startDate}`}
                  type="button"
                  onClick={() => setSelectedIndex(idx)}
                  aria-pressed={isActive}
                  className={cn(
                    'inline-flex h-7 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-[8px] px-2.5 text-[13px] font-medium transition-colors',
                    isActive
                      ? 'bg-[var(--bg-elevated)] font-semibold text-[var(--gr-ink-1)]'
                      : 'text-[var(--gr-ink-2)] hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-ink-1)]',
                  )}
                >
                  <span>{item.name}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
