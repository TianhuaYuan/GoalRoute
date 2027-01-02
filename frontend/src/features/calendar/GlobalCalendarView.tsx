import { type CSSProperties, type JSX, useEffect, useMemo, useRef, useState } from 'react';
import FullCalendar, {
  type CalendarRef,
  type DatesSetInfo,
  type DayCellInfo,
  type DayHeaderInfo,
  type EventClickInfo,
  type EventDisplayInfo,
  type EventInput,
} from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/react/daygrid';
import timeGridPlugin from '@fullcalendar/react/timegrid';
import listPlugin from '@fullcalendar/react/list';
import interactionPlugin from '@fullcalendar/react/interaction';
import zhCnLocale from '@fullcalendar/react/locales/zh-cn';
import classicThemePlugin from '@fullcalendar/react/themes/classic';
import '@fullcalendar/react/skeleton.css';
import '@fullcalendar/react/themes/classic/theme.css';
import '@fullcalendar/react/themes/classic/palette.css';
import dayjs from 'dayjs';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
} from 'lucide-react';
import { getGlobalCalendar } from '../../api/client';
import type {
  GlobalCalendarResponseDto,
  PortfolioWeeklyLoadDto,
} from '../../api/types20';
import {
  extractCurrentWeekSummary,
  useDataMutatedListener,
} from '../../shared/events/dataBus';
import { SlidingNumber } from '../../shared/motion/Primitives';
import type { TaskStatus } from '../../types';
import { addDays, todayISO } from '../../utils/due';
import { ChinaHolidayStrip } from '../doc-vault';
import type { V2GoalSummary, V2TaskItem } from '../workspace/demoData';
import './globalCalendar.css';

export interface GlobalCalendarViewProps {
  goals: V2GoalSummary[];
  tasks: V2TaskItem[];
  selectedTaskId: string | null;
  dark: boolean;
  onSelectTask: (taskId: string) => void;
}

type CalendarViewType = 'dayGridMonth' | 'timeGridWeek' | 'listWeek';
type GoalColorKey = 'indigo' | 'violet' | 'emerald' | 'amber' | 'rose';

const GOAL_COLOR_ORDER: GoalColorKey[] = ['indigo', 'violet', 'emerald', 'amber', 'rose'];

const GOAL_COLOR_CSS: Record<
  GoalColorKey,
  { bar: string; tint: string; border: string; ink: string }
> = {
  indigo: {
    bar: 'var(--gr-cal-indigo-bar)',
    tint: 'var(--gr-cal-indigo-tint)',
    border: 'var(--gr-cal-indigo-border)',
    ink: 'var(--gr-cal-indigo-ink)',
  },
  violet: {
    bar: 'var(--gr-cal-violet-bar)',
    tint: 'var(--gr-cal-violet-tint)',
    border: 'var(--gr-cal-violet-border)',
    ink: 'var(--gr-cal-violet-ink)',
  },
  emerald: {
    bar: 'var(--gr-cal-emerald-bar)',
    tint: 'var(--gr-cal-emerald-tint)',
    border: 'var(--gr-cal-emerald-border)',
    ink: 'var(--gr-cal-emerald-ink)',
  },
  amber: {
    bar: 'var(--gr-cal-amber-bar)',
    tint: 'var(--gr-cal-amber-tint)',
    border: 'var(--gr-cal-amber-border)',
    ink: 'var(--gr-cal-amber-ink)',
  },
  rose: {
    bar: 'var(--gr-cal-rose-bar)',
    tint: 'var(--gr-cal-rose-tint)',
    border: 'var(--gr-cal-rose-border)',
    ink: 'var(--gr-cal-rose-ink)',
  },
};

const CALENDAR_PLUGINS = [
  classicThemePlugin,
  dayGridPlugin,
  timeGridPlugin,
  listPlugin,
  interactionPlugin,
];

const VIEW_TABS: Array<{ id: CalendarViewType; label: string }> = [
  { id: 'dayGridMonth', label: '月' },
  { id: 'timeGridWeek', label: '周' },
  { id: 'listWeek', label: '清单' },
];

const TIMEGRID_SLOT_START_HOURS = [9.5, 14, 16.5, 19.5, 11, 21];

interface MergedGoalMeta {
  goalId: string;
  title: string;
  category: string;
  weeklyCapacityMinutes: number;
  colorKey: GoalColorKey;
}

interface MergedCalendarTask {
  taskId: string;
  goalId: string;
  goalTitle: string;
  title: string;
  status: TaskStatus;
  dueDate: string;
  plannedMinutes: number;
  actualMinutes: number;
  dueBadge?: string;
}

function mapColorToken(token: string | undefined, fallbackIdx: number): GoalColorKey {
  switch (token) {
    case 'cyan':
    case 'accent':
    case 'indigo':
      return 'indigo';
    case 'violet':
    case 'ai':
    case 'purple':
      return 'violet';
    case 'emerald':
    case 'success':
    case 'green':
      return 'emerald';
    case 'amber':
    case 'warning':
      return 'amber';
    case 'rose':
    case 'danger':
    case 'coral':
      return 'rose';
    default:
      return GOAL_COLOR_ORDER[fallbackIdx % GOAL_COLOR_ORDER.length];
  }
}

function isoMondayOf(isoDate: string): string {
  const parsed = dayjs(isoDate);
  if (!parsed.isValid()) return todayISO();
  const dow = parsed.day();
  const delta = dow === 0 ? -6 : 1 - dow;
  return parsed.add(delta, 'day').format('YYYY-MM-DD');
}

function formatWeekShort(weekStartIso: string): string {
  const start = dayjs(weekStartIso);
  if (!start.isValid()) return weekStartIso;
  const end = start.add(6, 'day');
  return `${start.format('M/D')}–${end.format('M/D')}`;
}

function formatHourMinutes(decimalHours: number): string {
  const totalMin = Math.round(decimalHours * 60);
  const hh = String(Math.floor(totalMin / 60) % 24).padStart(2, '0');
  const mm = String(totalMin % 60).padStart(2, '0');
  return `${hh}:${mm}:00`;
}

function getLoadVisualTone(ratio: number): {
  label: string;
  barColor: string;
  textColor: string;
} {
  if (ratio > 1) {
    return {
      label: '偏满',
      barColor: 'var(--gr-danger)',
      textColor: 'var(--gr-danger)',
    };
  }
  if (ratio >= 0.8) {
    return {
      label: '紧凑',
      barColor: 'var(--gr-warning)',
      textColor: 'var(--gr-warning)',
    };
  }
  return {
    label: '均衡',
    barColor: 'var(--gr-accent)',
    textColor: 'var(--gr-text-secondary)',
  };
}

export function GlobalCalendarView({
  goals,
  tasks,
  selectedTaskId,
  dark,
  onSelectTask,
}: GlobalCalendarViewProps): JSX.Element {
  const calendarRef = useRef<CalendarRef>(null);
  const loadPopoverRef = useRef<HTMLDivElement>(null);
  const lastFetchedKeyRef = useRef<string>('');

  const initialToday = useMemo(() => todayISO(), []);
  const initialRange = useMemo(() => {
    const base = dayjs(initialToday);
    return {
      from: base.startOf('month').format('YYYY-MM-DD'),
      to: base.endOf('month').format('YYYY-MM-DD'),
    };
  }, [initialToday]);

  const [activeView, setActiveView] = useState<CalendarViewType>('dayGridMonth');
  const [dateRange, setDateRange] = useState<{ from: string; to: string }>(initialRange);
  const [periodTitle, setPeriodTitle] = useState<string>(() =>
    dayjs(initialToday).format('YYYY年M月'),
  );
  const [remoteData, setRemoteData] = useState<GlobalCalendarResponseDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [selectedGoalIds, setSelectedGoalIds] = useState<Set<string>>(() => new Set());
  const [loadPinned, setLoadPinned] = useState(false);
  const [loadHovered, setLoadHovered] = useState(false);
  const loadPopoverOpen = loadPinned || loadHovered;

  useDataMutatedListener(() => {
    setRefreshTick((tick) => tick + 1);
  });

  useEffect(() => {
    if (!loadPopoverOpen) return undefined;
    const onPointerDown = (event: MouseEvent) => {
      if (
        loadPopoverRef.current &&
        !loadPopoverRef.current.contains(event.target as Node)
      ) {
        setLoadPinned(false);
        setLoadHovered(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setLoadPinned(false);
        setLoadHovered(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [loadPopoverOpen]);

  useEffect(() => {
    const fetchKey = `${dateRange.from}|${dateRange.to}|${refreshTick}`;
    if (lastFetchedKeyRef.current === fetchKey && remoteData !== null) {
      return undefined;
    }
    let cancelled = false;
    lastFetchedKeyRef.current = fetchKey;
    setLoading(true);

    getGlobalCalendar(dateRange.from, dateRange.to)
      .then((res) => {
        if (!cancelled) {
          setRemoteData(res);
        }
      })
      .catch(() => {
        // 离线或后端未就绪时平滑保留本地任务视图
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [dateRange.from, dateRange.to, refreshTick]);

  const mergedGoals = useMemo<MergedGoalMeta[]>(() => {
    const map = new Map<string, MergedGoalMeta>();
    const remoteColorById = new Map(
      (remoteData?.goals ?? []).map((g) => [g.goalId, g.colorToken]),
    );

    goals.forEach((g, idx) => {
      map.set(g.id, {
        goalId: g.id,
        title: g.title,
        category: g.category,
        weeklyCapacityMinutes: g.weeklyCapacityMinutes,
        colorKey: mapColorToken(remoteColorById.get(g.id), idx),
      });
    });

    (remoteData?.goals ?? []).forEach((rg) => {
      if (!map.has(rg.goalId)) {
        map.set(rg.goalId, {
          goalId: rg.goalId,
          title: rg.title,
          category: rg.category,
          weeklyCapacityMinutes: 240,
          colorKey: mapColorToken(rg.colorToken, map.size),
        });
      }
    });

    return Array.from(map.values());
  }, [goals, remoteData?.goals]);

  const goalMetaById = useMemo(
    () => new Map(mergedGoals.map((g) => [g.goalId, g])),
    [mergedGoals],
  );

  const mergedTasks = useMemo<MergedCalendarTask[]>(() => {
    const byId = new Map<string, MergedCalendarTask>();

    (remoteData?.items ?? []).forEach((item) => {
      byId.set(item.taskId, {
        taskId: item.taskId,
        goalId: item.goalId,
        goalTitle: item.goalTitle,
        title: item.title,
        status: item.status,
        dueDate: item.dueDate,
        plannedMinutes: item.plannedMinutes,
        actualMinutes: item.actualMinutes,
        dueBadge: item.dueBadge,
      });
    });

    tasks.forEach((task) => {
      byId.set(task.id, {
        taskId: task.id,
        goalId: task.goalId,
        goalTitle: goalMetaById.get(task.goalId)?.title ?? '未分类目标',
        title: task.title,
        status: task.status,
        dueDate: task.dueDate,
        plannedMinutes: task.plannedMinutes,
        actualMinutes: task.actualMinutes,
        dueBadge: task.dueBadge,
      });
    });

    return Array.from(byId.values());
  }, [remoteData?.items, tasks, goalMetaById]);

  const taskCountByGoal = useMemo(() => {
    const counts = new Map<string, number>();
    mergedTasks.forEach((t) => {
      counts.set(t.goalId, (counts.get(t.goalId) ?? 0) + 1);
    });
    return counts;
  }, [mergedTasks]);

  const isGoalVisible = (goalId: string) =>
    selectedGoalIds.size === 0 || selectedGoalIds.has(goalId);

  const visibleTasks = useMemo(
    () => mergedTasks.filter((t) => isGoalVisible(t.goalId)),
    [mergedTasks, selectedGoalIds],
  );

  const weeklyLoads = useMemo<PortfolioWeeklyLoadDto[]>(() => {
    const defaultTotalCap = Math.max(
      180,
      mergedGoals.reduce((sum, g) => sum + g.weeklyCapacityMinutes, 0) || 540,
    );
    const remoteTaskIds = new Set((remoteData?.items ?? []).map((i) => i.taskId));
    const weekMap = new Map<string, PortfolioWeeklyLoadDto>();

    (remoteData?.weeklyPortfolioLoad ?? []).forEach((w) => {
      weekMap.set(w.weekStart, {
        weekStart: w.weekStart,
        totalPlannedMinutes: w.totalPlannedMinutes,
        totalCapacityMinutes: w.totalCapacityMinutes || defaultTotalCap,
        ratio: w.ratio,
        byGoal: { ...w.byGoal },
      });
    });

    mergedTasks.forEach((t) => {
      if (remoteTaskIds.has(t.taskId) && weekMap.size > 0) return;
      const monday = isoMondayOf(t.dueDate);
      const existing = weekMap.get(monday) ?? {
        weekStart: monday,
        totalPlannedMinutes: 0,
        totalCapacityMinutes: defaultTotalCap,
        ratio: 0,
        byGoal: {},
      };
      existing.totalPlannedMinutes += t.plannedMinutes;
      existing.byGoal[t.goalId] = (existing.byGoal[t.goalId] ?? 0) + t.plannedMinutes;
      existing.ratio =
        existing.totalCapacityMinutes > 0
          ? Number((existing.totalPlannedMinutes / existing.totalCapacityMinutes).toFixed(2))
          : 0;
      weekMap.set(monday, existing);
    });

    if (weekMap.size === 0) {
      const baseMon = isoMondayOf(initialToday);
      for (let i = 0; i < 4; i++) {
        const ws = addDays(baseMon, i * 7);
        weekMap.set(ws, {
          weekStart: ws,
          totalPlannedMinutes: 0,
          totalCapacityMinutes: defaultTotalCap,
          ratio: 0,
          byGoal: {},
        });
      }
    }

    return Array.from(weekMap.values())
      .sort((a, b) => a.weekStart.localeCompare(b.weekStart))
      .slice(0, 5);
  }, [remoteData?.weeklyPortfolioLoad, remoteData?.items, mergedTasks, mergedGoals, initialToday]);

  const currentWeekSummary = useMemo(() => {
    // P0-7: 优先采用 dataBus.extractCurrentWeekSummary(remoteData) 权威周负荷口径
    const authoritative = extractCurrentWeekSummary(remoteData);
    if (authoritative) {
      if (selectedGoalIds.size === 0) {
        return {
          planned: authoritative.plannedMinutes,
          capacity: authoritative.capacityMinutes,
          ratio: authoritative.ratio,
          pct: Math.round(authoritative.ratio * 100),
        };
      }
      if (authoritative.byGoal) {
        const filteredPlanned = Object.entries(authoritative.byGoal)
          .filter(([goalId, mins]) => mins > 0 && isGoalVisible(goalId))
          .reduce((sum, [, mins]) => sum + mins, 0);
        const ratio =
          authoritative.capacityMinutes > 0
            ? filteredPlanned / authoritative.capacityMinutes
            : 0;
        return {
          planned: filteredPlanned,
          capacity: authoritative.capacityMinutes,
          ratio,
          pct: Math.round(ratio * 100),
        };
      }
    }

    const coversToday = (weekStart: string) => {
      const weekEnd = addDays(weekStart, 6);
      return weekStart <= initialToday && initialToday <= weekEnd;
    };
    const remoteWeekStarts = new Set((remoteData?.weeklyPortfolioLoad ?? []).map((w) => w.weekStart));
    const matched =
      weeklyLoads.find((w) => remoteWeekStarts.has(w.weekStart) && coversToday(w.weekStart)) ??
      weeklyLoads.find((w) => coversToday(w.weekStart)) ??
      weeklyLoads[0];
    if (!matched) {
      return { planned: 0, capacity: 540, ratio: 0, pct: 0 };
    }
    const entries = Object.entries(matched.byGoal).filter(
      ([goalId, mins]) => mins > 0 && isGoalVisible(goalId),
    );
    const planned =
      selectedGoalIds.size === 0
        ? matched.totalPlannedMinutes
        : entries.reduce((sum, [, mins]) => sum + mins, 0);
    const ratio =
      matched.totalCapacityMinutes > 0 ? planned / matched.totalCapacityMinutes : matched.ratio;
    return {
      planned,
      capacity: matched.totalCapacityMinutes,
      ratio,
      pct: Math.round(ratio * 100),
    };
  }, [remoteData, weeklyLoads, initialToday, selectedGoalIds]);

  const totalVisiblePlannedMinutes = useMemo(
    () => visibleTasks.reduce((sum, t) => sum + t.plannedMinutes, 0),
    [visibleTasks],
  );

  const calendarEvents = useMemo<EventInput[]>(() => {
    const daySlotCounter = new Map<string, number>();

    return visibleTasks.map((task) => {
      const meta = goalMetaById.get(task.goalId);
      const colorKey: GoalColorKey = meta?.colorKey ?? 'indigo';
      const slotIndex = daySlotCounter.get(task.dueDate) ?? 0;
      daySlotCounter.set(task.dueDate, slotIndex + 1);

      const isTimeGrid = activeView === 'timeGridWeek';
      if (isTimeGrid) {
        const startHour =
          TIMEGRID_SLOT_START_HOURS[slotIndex % TIMEGRID_SLOT_START_HOURS.length];
        const durationHours = Math.max(0.5, Math.min(3, task.plannedMinutes / 60));
        const endHour = Math.min(23.5, startHour + durationHours);
        return {
          id: task.taskId,
          title: task.title,
          start: `${task.dueDate}T${formatHourMinutes(startHour)}`,
          end: `${task.dueDate}T${formatHourMinutes(endHour)}`,
          allDay: false,
          extendedProps: {
            task,
            colorKey,
          },
        };
      }

      return {
        id: task.taskId,
        title: task.title,
        start: task.dueDate,
        allDay: true,
        extendedProps: {
          task,
          colorKey,
        },
      };
    });
  }, [visibleTasks, goalMetaById, activeView]);

  const handleToggleGoalFilter = (goalId: string) => {
    setSelectedGoalIds((prev) => {
      const next = new Set(prev);
      if (next.size === 0) {
        next.add(goalId);
        return next;
      }
      if (next.has(goalId)) {
        next.delete(goalId);
      } else {
        next.add(goalId);
      }
      return next;
    });
  };

  const handleChangeView = (nextView: CalendarViewType) => {
    setActiveView(nextView);
    calendarRef.current?.getApi().changeView(nextView);
  };

  const handleNavigate = (direction: 'prev' | 'today' | 'next') => {
    const api = calendarRef.current?.getApi();
    if (!api) return;
    if (direction === 'prev') api.prev();
    else if (direction === 'next') api.next();
    else api.today();
  };

  const handleJumpToWeek = (weekStart: string) => {
    calendarRef.current?.getApi().gotoDate(weekStart);
    setLoadPinned(false);
    setLoadHovered(false);
  };

  const handleDatesSet = (info: DatesSetInfo) => {
    const nextFrom = info.startStr.slice(0, 10);
    const nextTo = info.endStr.slice(0, 10);
    if (info.view.title) {
      setPeriodTitle(info.view.title);
    }
    setDateRange((prev) =>
      prev.from === nextFrom && prev.to === nextTo ? prev : { from: nextFrom, to: nextTo },
    );
  };

  const handleEventClick = (info: EventClickInfo) => {
    info.jsEvent.preventDefault();
    const taskId = String(info.event.id);
    if (taskId) {
      onSelectTask(taskId);
    }
  };

  const renderEventContent = (info: EventDisplayInfo) => {
    const task = info.event.extendedProps.task as MergedCalendarTask | undefined;
    const colorKey = (info.event.extendedProps.colorKey as GoalColorKey | undefined) ?? 'indigo';
    const palette = GOAL_COLOR_CSS[colorKey];
    const isSelected = selectedTaskId === info.event.id;
    const isCompleted = task?.status === 'COMPLETED';
    const isBlocked = task?.status === 'BLOCKED';
    const isInProgress = task?.status === 'IN_PROGRESS';
    const isTimeGrid = info.view.type === 'timeGridWeek';
    const isCompactTimeGrid = isTimeGrid && (task?.plannedMinutes ?? 60) <= 60;

    const style = {
      '--event-bar': palette.bar,
      '--event-tint': palette.tint,
      '--event-border': palette.border,
      '--event-ink': palette.ink,
    } as CSSProperties;

    return (
      <div
        data-testid={`calendar-event-${info.event.id}`}
        aria-label={`${task?.goalTitle ?? '目标'} · ${info.event.title} · ${task?.plannedMinutes ?? 0} 分钟`}
        className={`gr-fc-event-pill ${isSelected ? 'gr-fc-event-pill--selected' : ''} ${
          isCompleted ? 'gr-fc-event-pill--completed' : ''
        } ${
          isCompactTimeGrid
            ? 'gr-fc-event-pill--timegrid-compact'
            : isTimeGrid
              ? 'gr-fc-event-pill--timegrid'
              : ''
        }`}
        style={style}
      >
        <div
          className={`flex min-w-0 flex-1 gap-1.5 ${
            isTimeGrid && !isCompactTimeGrid ? 'items-start' : 'items-center'
          }`}
        >
          {isCompleted ? (
            <Check
              aria-hidden="true"
              className={`h-3.5 w-3.5 shrink-0 ${isTimeGrid && !isCompactTimeGrid ? 'mt-0.5' : ''}`}
              style={{ color: 'var(--gr-success)' }}
            />
          ) : isBlocked ? (
            <AlertTriangle
              aria-hidden="true"
              className={`h-3.5 w-3.5 shrink-0 ${isTimeGrid && !isCompactTimeGrid ? 'mt-0.5' : ''}`}
              style={{ color: 'var(--gr-danger)' }}
            />
          ) : (
            <span
              aria-hidden="true"
              className={`h-2 w-2 shrink-0 rounded-full ${
                isTimeGrid && !isCompactTimeGrid ? 'mt-1.5' : ''
              }`}
              style={{
                backgroundColor: isInProgress ? palette.bar : 'var(--gr-text-muted)',
              }}
            />
          )}
          <span
            className={`min-w-0 flex-1 font-medium ${
              isTimeGrid && !isCompactTimeGrid
                ? 'line-clamp-2 whitespace-normal break-words leading-snug'
                : 'truncate'
            } ${isCompleted ? 'text-[var(--gr-text-muted)] line-through' : ''}`}
          >
            {info.event.title}
          </span>
        </div>

        <span
          className={`gr-fc-event-dur gr-v2-nums shrink-0 text-[13px] font-medium leading-none ${
            isTimeGrid && !isCompactTimeGrid ? 'mt-0.5' : ''
          }`}
          style={{ color: 'var(--gr-text-muted)' }}
        >
          {task?.plannedMinutes ?? 30}m
        </span>
      </div>
    );
  };

  const renderDayCellTop = (info: DayCellInfo) => {
    const cleanNum = info.dayNumberText.replace(/日$/, '');
    if (info.isToday) {
      return (
        <span className="gr-fc-today-badge" aria-label={`今天 ${cleanNum}日`}>
          {cleanNum}
        </span>
      );
    }
    return (
      <span className={`gr-fc-day-num ${info.isOther ? 'gr-fc-day-num--other' : ''}`}>
        {info.monthText ? `${info.monthText}${cleanNum}` : cleanNum}
      </span>
    );
  };

  const renderDayHeader = (info: DayHeaderInfo) => (
    <span
      className="gr-v2-nums text-[13px] font-medium"
      style={{
        color: info.isToday ? 'var(--gr-text)' : 'var(--gr-text-secondary)',
      }}
    >
      {info.text}
    </span>
  );

  const currentTone = getLoadVisualTone(currentWeekSummary.ratio);

  return (
    <section
      aria-label="全局日程"
      data-theme={dark ? 'dark' : 'light'}
      data-color-scheme={dark ? 'dark' : 'light'}
      className="gr-global-calendar @container gr-director-pad flex h-full min-h-0 flex-1 flex-col gap-2.5 overflow-hidden px-4 py-2.5 sm:px-5"
    >
      {/* Flattened 2-Row Compact Header */}
      <header className="shrink-0 space-y-2">
        <ChinaHolidayStrip />
        {/* Row 1: Month Title + Nav + Authoritative Weekly Load Micro-Bar + View Switcher */}
        <div className="flex min-h-[42px] flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <h2 className="gr-v2-nums text-[20px] font-[650] leading-none tracking-[-0.02em] text-[var(--gr-text)]">
              {periodTitle}
            </h2>

            <div className="inline-flex h-8 items-center rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-0.5">
              <button
                type="button"
                onClick={() => handleNavigate('prev')}
                aria-label="上一周期"
                className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--gr-text)]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => handleNavigate('today')}
                className="h-7 rounded-[6px] px-2.5 text-[13px] font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--bg-elevated)]"
              >
                今天
              </button>
              <button
                type="button"
                onClick={() => handleNavigate('next')}
                aria-label="下一周期"
                className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--gr-text)]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {loading && (
              <span className="inline-flex items-center gap-1 text-[13px] text-[var(--gr-text-muted)]">
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                <span className="hidden sm:inline">同步中</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {/* Compact Single-Line Weekly Load Micro-Strip + Hover/Click Details Popover */}
            <div
              ref={loadPopoverRef}
              className="relative"
              onMouseEnter={() => setLoadHovered(true)}
              onMouseLeave={() => setLoadHovered(false)}
            >
              <button
                type="button"
                aria-label="本周负荷"
                aria-expanded={loadPopoverOpen}
                onClick={() => {
                  if (loadPinned) {
                    setLoadPinned(false);
                    setLoadHovered(false);
                  } else {
                    setLoadPinned(true);
                  }
                }}
                className="inline-flex h-8 items-center gap-2 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-3 text-[13px] transition-colors hover:border-[var(--gr-border-strong)] hover:bg-[var(--bg-elevated)]"
              >
                <span className="text-[var(--gr-text-secondary)]">本周负荷</span>
                <span className="hidden h-1.5 w-11 overflow-hidden rounded-full bg-[var(--bg-elevated)] sm:inline-block">
                  <span
                    className="block h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.min(100, currentWeekSummary.pct)}%`,
                      backgroundColor: currentTone.barColor,
                    }}
                  />
                </span>
                <SlidingNumber
                  value={currentWeekSummary.pct}
                  suffix="%"
                  className="text-[13px] font-semibold text-[var(--gr-text)]"
                />
                <ChevronDown
                  className={`h-3.5 w-3.5 text-[var(--gr-text-muted)] transition-transform ${
                    loadPopoverOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {loadPopoverOpen && (
                <div
                  role="region"
                  aria-label="各周负荷详情"
                  className="absolute right-0 top-full z-30 mt-1.5 w-[328px] rounded-[var(--gr-r-card)] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] p-4"
                  style={{ boxShadow: 'var(--gr-shadow-popover)' }}
                >
                  <div className="mb-2.5 flex items-center justify-between text-[13px]">
                    <span className="font-semibold text-[var(--gr-text)]">近期各周负荷</span>
                    <span className="text-[var(--gr-text-muted)]">点击某周快速跳转</span>
                  </div>
                  <div className="space-y-2">
                    {weeklyLoads.map((week) => {
                      const entries = Object.entries(week.byGoal).filter(
                        ([goalId, mins]) => mins > 0 && isGoalVisible(goalId),
                      );
                      const filteredPlanned =
                        selectedGoalIds.size === 0
                          ? week.totalPlannedMinutes
                          : entries.reduce((sum, [, mins]) => sum + mins, 0);
                      const ratio =
                        week.totalCapacityMinutes > 0
                          ? filteredPlanned / week.totalCapacityMinutes
                          : week.ratio;
                      const pct = Math.round(ratio * 100);
                      const fillWidthPct = Math.min(100, pct);
                      const tone = getLoadVisualTone(ratio);

                      return (
                        <button
                          key={week.weekStart}
                          type="button"
                          onClick={() => handleJumpToWeek(week.weekStart)}
                          aria-label={`跳转到 ${formatWeekShort(week.weekStart)} 周，计划 ${filteredPlanned} / ${week.totalCapacityMinutes} 分钟`}
                          className="flex w-full flex-col gap-1.5 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-3 py-2.5 text-left transition-colors hover:border-[var(--gr-border-strong)] hover:bg-[var(--gr-surface-hover)]"
                        >
                          <div className="gr-v2-nums flex items-center justify-between text-[13px]">
                            <span className="font-medium text-[var(--gr-text)]">
                              {formatWeekShort(week.weekStart)}
                            </span>
                            <span className="font-semibold" style={{ color: tone.textColor }}>
                              {pct}% · {tone.label}
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--gr-border)]">
                            <div
                              className="h-full rounded-full transition-all duration-300"
                              style={{
                                width: `${fillWidthPct}%`,
                                backgroundColor: tone.barColor,
                              }}
                            />
                          </div>
                          <div className="gr-v2-nums text-[13px] text-[var(--gr-text-muted)]">
                            {filteredPlanned} / {week.totalCapacityMinutes} 分钟
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Minimal Segmented View Switcher: 月 / 周 / 清单 */}
            <div
              role="tablist"
              aria-label="日程视图切换"
              className="inline-flex h-8 items-center rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-0.5"
            >
              {VIEW_TABS.map((tab) => {
                const active = activeView === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleChangeView(tab.id)}
                    className="h-7 whitespace-nowrap rounded-[6px] px-2.5 text-[13px] font-medium transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                      color: active ? 'var(--gr-text)' : 'var(--gr-text-secondary)',
                      border: active ? '1px solid var(--gr-border)' : '1px solid transparent',
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Row 2: Single-Line Horizontally Scrollable Neutral Goal Filter Pills */}
        <div className="flex h-9 items-center justify-between gap-3">
          <div
            role="group"
            aria-label="按目标筛选日程"
            className="gr-cal-filter-scroll flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5 pr-2"
          >
            <button
              type="button"
              aria-pressed={selectedGoalIds.size === 0}
              onClick={() => setSelectedGoalIds(new Set())}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[var(--gr-r-control)] border px-3 text-[13px] font-medium transition-colors"
              style={{
                backgroundColor:
                  selectedGoalIds.size === 0 ? 'var(--bg-elevated)' : 'transparent',
                borderColor:
                  selectedGoalIds.size === 0 ? 'var(--gr-border-strong)' : 'var(--gr-border)',
                color:
                  selectedGoalIds.size === 0 ? 'var(--gr-text)' : 'var(--gr-text-secondary)',
              }}
            >
              <span>全部目标</span>
              <span className="gr-v2-nums text-[13px] text-[var(--gr-text-muted)]">
                {mergedTasks.length}
              </span>
            </button>

            {mergedGoals.map((goal) => {
              const palette = GOAL_COLOR_CSS[goal.colorKey];
              const active = selectedGoalIds.has(goal.goalId);
              const muted = selectedGoalIds.size > 0 && !active;
              const count = taskCountByGoal.get(goal.goalId) ?? 0;

              return (
                <button
                  key={goal.goalId}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleToggleGoalFilter(goal.goalId)}
                  className="inline-flex h-8 max-w-[168px] shrink-0 items-center gap-1.5 rounded-[var(--gr-r-control)] border px-2.5 text-[13px] font-medium transition-colors hover:bg-[var(--bg-elevated)]"
                  style={{
                    backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                    borderColor: active ? 'var(--gr-border-strong)' : 'var(--gr-border)',
                    color: muted ? 'var(--gr-text-muted)' : 'var(--gr-text)',
                  }}
                >
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: palette.bar }}
                  />
                  <span className="min-w-0 truncate">{goal.title}</span>
                  <span className="gr-v2-nums shrink-0 text-[13px] text-[var(--gr-text-muted)]">
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="gr-v2-nums hidden shrink-0 items-center gap-1.5 text-[13px] text-[var(--gr-text-muted)] @[780px]:flex">
            <SlidingNumber
              value={visibleTasks.length}
              suffix=" 项"
              className="font-medium text-[var(--gr-text-secondary)]"
            />
            <span aria-hidden="true">·</span>
            <SlidingNumber
              value={totalVisiblePlannedMinutes}
              suffix=" 分钟"
              className="font-medium text-[var(--gr-text-secondary)]"
            />
          </div>
        </div>
      </header>

      {/* Main Calendar Stage — Flex-Fitted for 4-5 Full Weeks in 780px/900px Viewports */}
      <div className="gr-global-calendar__stage gr-global-calendar__calendar-box flex min-h-[340px] flex-1 flex-col overflow-hidden rounded-[var(--gr-r-card)] p-2">
        <FullCalendar
          ref={calendarRef}
          plugins={CALENDAR_PLUGINS}
          locale={zhCnLocale}
          initialView={activeView}
          initialDate={initialToday}
          firstDay={1}
          fixedWeekCount={false}
          headerToolbar={false}
          height="100%"
          expandRows
          dayMaxEvents={2}
          nowIndicator
          allDaySlot
          slotMinTime="07:00:00"
          slotMaxTime="23:00:00"
          scrollTime="08:30:00"
          events={calendarEvents}
          eventClass={() => 'gr-fc-event-host'}
          eventContent={renderEventContent}
          moreLinkClass={() => 'gr-fc-more-link'}
          moreLinkContent={(arg) => <span className="gr-fc-more-link">{arg.text}</span>}
          dayCellTopContent={renderDayCellTop}
          dayHeaderContent={renderDayHeader}
          noEventsContent={() => (
            <div className="py-12 text-center text-[14px] text-[var(--gr-text-muted)]">
              当前周期暂无排期任务，可切换目标筛选或翻看相邻月份。
            </div>
          )}
          datesSet={handleDatesSet}
          eventClick={handleEventClick}
        />
      </div>
    </section>
  );
}
