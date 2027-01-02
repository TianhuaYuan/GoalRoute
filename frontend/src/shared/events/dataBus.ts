import { useEffect, useRef } from 'react';

export const DATA_MUTATED_EVENT = 'goalroute:data-mutated';

export interface DataMutatedDetail {
  source?: string;
  goalId?: string;
  at: number;
}

export interface CurrentWeekSummary {
  weekStart: string;
  weekEnd?: string;
  plannedMinutes: number;
  capacityMinutes: number;
  ratio: number;
  byGoal?: Record<string, number>;
}

interface RawCurrentWeekSummary {
  weekStart?: string;
  weekEnd?: string;
  plannedMinutes?: number;
  totalPlannedMinutes?: number;
  capacityMinutes?: number;
  totalCapacityMinutes?: number;
  ratio?: number;
  byGoal?: Record<string, number>;
}

interface RawPortfolioWeeklyLoad {
  weekStart: string;
  weekEnd?: string;
  plannedMinutes?: number;
  totalPlannedMinutes?: number;
  capacityMinutes?: number;
  totalCapacityMinutes?: number;
  ratio?: number;
  byGoal?: Record<string, number>;
}

export interface GlobalCalendarSummarySource {
  currentWeekSummary?: RawCurrentWeekSummary | null;
  weeklyPortfolioLoad?: RawPortfolioWeeklyLoad[] | null;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatLocalIso(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function addDaysToIso(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 1970, (m || 1) - 1, (d || 1) + days));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

/** 计算参考日期所在自然周（周一至周日）的 ISO 日期区间 */
export function getCurrentWeekRange(base: Date = new Date()): {
  weekStart: string;
  weekEnd: string;
  today: string;
} {
  const today = formatLocalIso(base);
  const dayOfWeek = base.getDay(); // 0=Sun .. 6=Sat
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(base.getFullYear(), base.getMonth(), base.getDate() + diffToMonday);
  const weekStart = formatLocalIso(monday);
  const weekEnd = addDaysToIso(weekStart, 6);
  return { weekStart, weekEnd, today };
}

function roundRatio(planned: number, capacity: number, rawRatio?: number): number {
  if (typeof rawRatio === 'number' && Number.isFinite(rawRatio) && rawRatio >= 0) {
    return Math.round(rawRatio * 100) / 100;
  }
  if (capacity <= 0) return 0;
  return Math.round((planned / capacity) * 100) / 100;
}

function normalizeSummary(raw: RawCurrentWeekSummary, fallbackWeekStart: string): CurrentWeekSummary {
  const weekStart = typeof raw.weekStart === 'string' && raw.weekStart.length >= 10
    ? raw.weekStart
    : fallbackWeekStart;
  const weekEnd = typeof raw.weekEnd === 'string' && raw.weekEnd.length >= 10
    ? raw.weekEnd
    : addDaysToIso(weekStart, 6);
  const plannedMinutes = Math.max(
    0,
    Math.round(Number(raw.plannedMinutes ?? raw.totalPlannedMinutes ?? 0) || 0),
  );
  const capacityMinutes = Math.max(
    0,
    Math.round(Number(raw.capacityMinutes ?? raw.totalCapacityMinutes ?? 0) || 0),
  );
  const ratio = roundRatio(plannedMinutes, capacityMinutes, raw.ratio);

  const summary: CurrentWeekSummary = {
    weekStart,
    weekEnd,
    plannedMinutes,
    capacityMinutes,
    ratio,
  };
  if (raw.byGoal && typeof raw.byGoal === 'object') {
    summary.byGoal = { ...raw.byGoal };
  }
  return summary;
}

/** 派发全站统一数据变更事件，通知侧栏、首页、全局日程与复盘同步刷新 */
export function emitDataMutated(source?: string, goalId?: string): void {
  if (typeof window === 'undefined') return;
  const detail: DataMutatedDetail = {
    at: Date.now(),
    ...(source ? { source } : {}),
    ...(goalId ? { goalId } : {}),
  };
  window.dispatchEvent(new CustomEvent<DataMutatedDetail>(DATA_MUTATED_EVENT, { detail }));
}

/** 订阅全站统一数据变更事件；回调通过 ref 持有，无需调用方手动 useCallback */
export function useDataMutatedListener(handler: (detail: DataMutatedDetail) => void): void {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onMutated = (event: Event) => {
      const custom = event as CustomEvent<Partial<DataMutatedDetail> | undefined>;
      const raw = custom.detail;
      const detail: DataMutatedDetail = {
        at: typeof raw?.at === 'number' ? raw.at : Date.now(),
        ...(typeof raw?.source === 'string' ? { source: raw.source } : {}),
        ...(typeof raw?.goalId === 'string' ? { goalId: raw.goalId } : {}),
      };
      handlerRef.current(detail);
    };
    window.addEventListener(DATA_MUTATED_EVENT, onMutated);
    return () => {
      window.removeEventListener(DATA_MUTATED_EVENT, onMutated);
    };
  }, []);
}

/**
 * 从 `GET /api/v1/calendar/global` 响应中提取权威本周负荷摘要：
 * 1. 优先读取响应顶层 `currentWeekSummary`；
 * 2. 无此字段时按本周周一（或覆盖今日的周区间）在 `weeklyPortfolioLoad` 中匹配回退。
 */
export function extractCurrentWeekSummary(
  calendar: GlobalCalendarSummarySource | null | undefined,
  referenceDate: Date = new Date(),
): CurrentWeekSummary | null {
  if (!calendar) return null;
  const { weekStart: currentMonday, today } = getCurrentWeekRange(referenceDate);

  if (calendar.currentWeekSummary) {
    return normalizeSummary(calendar.currentWeekSummary, currentMonday);
  }

  const weeks = calendar.weeklyPortfolioLoad;
  if (!Array.isArray(weeks) || weeks.length === 0) return null;

  const matched =
    weeks.find((entry) => entry.weekStart === currentMonday) ??
    weeks.find((entry) => {
      if (!entry.weekStart) return false;
      const end = entry.weekEnd ?? addDaysToIso(entry.weekStart, 6);
      return entry.weekStart <= today && today <= end;
    });

  if (!matched) return null;
  return normalizeSummary(matched, currentMonday);
}
