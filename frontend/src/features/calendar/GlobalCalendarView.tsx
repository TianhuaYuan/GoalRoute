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
  Calendar as CalendarIcon,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  Layers,
  ListTodo,
  RefreshCw,
} from 'lucide-react';
import { getGlobalCalendar } from '../../api/client';
import type {
  GlobalCalendarResponseDto,
  PortfolioWeeklyLoadDto,
} from '../../api/types20';
import { SlidingNumber } from '../../shared/motion/Primitives';
import type { TaskStatus } from '../../types';
import { addDays, todayISO } from '../../utils/due';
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
type GoalColorKey = 'cyan' | 'violet' | 'emerald' | 'amber' | 'rose';

const GOAL_COLOR_ORDER: GoalColorKey[] = ['cyan', 'violet', 'emerald', 'amber', 'rose'];

const GOAL_COLOR_CSS: Record<
  GoalColorKey,
  { bar: string; tint: string; border: string; ink: string }
> = {
  cyan: {
    bar: 'var(--gr-cal-cyan-bar)',
    tint: 'var(--gr-cal-cyan-tint)',
    border: 'var(--gr-cal-cyan-border)',
    ink: 'var(--gr-cal-cyan-ink)',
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

const VIEW_TABS: Array<{ id: CalendarViewType; label: string; icon: typeof CalendarDays }> = [
  { id: 'dayGridMonth', label: '月视图', icon: CalendarDays },
  { id: 'timeGridWeek', label: '周视图', icon: Clock },
  { id: 'listWeek', label: '日程列表', icon: ListTodo },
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
      return 'cyan';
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
  badgeBg: string;
  badgeColor: string;
} {
  if (ratio > 1) {
    return {
      label: '超载',
      barColor: 'var(--gr-danger)',
      badgeBg: 'var(--gr-danger-soft)',
      badgeColor: 'var(--gr-danger)',
    };
  }
  if (ratio >= 0.8) {
    return {
      label: '偏高',
      barColor: 'var(--gr-warning)',
      badgeBg: 'var(--gr-warning-soft)',
      badgeColor: 'var(--gr-warning)',
    };
  }
  return {
    label: '均衡',
    barColor: 'var(--gr-cyan, var(--gr-accent))',
    badgeBg: 'var(--gr-accent-soft)',
    badgeColor: 'var(--gr-cyan, var(--gr-accent))',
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
  const lastFetchedRangeRef = useRef<string>('');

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
  const [selectedGoalIds, setSelectedGoalIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    const rangeKey = `${dateRange.from}|${dateRange.to}`;
    if (lastFetchedRangeRef.current === rangeKey && remoteData !== null) {
      return undefined;
    }
    let cancelled = false;
    lastFetchedRangeRef.current = rangeKey;
    setLoading(true);

    getGlobalCalendar(dateRange.from, dateRange.to)
      .then((res) => {
        if (!cancelled) {
          setRemoteData(res);
        }
      })
      .catch(() => {
        // 离线或后端未就绪时平滑保留本地 props 任务视图
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [dateRange.from, dateRange.to]);

  // 合并目标元数据与确定性语义色条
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

  // 合并后端日程与当前工作区实时 props 任务（确保新增/改期/状态切换即时同步）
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

  // 汇总跨目标周负荷热力带（优先采用 getGlobalCalendar weeklyPortfolioLoad，并叠加本地未入库任务）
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

    // 把仅存在于 props 中的新增/本地任务补齐进周负荷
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

    // 若结果不足 4 周，围绕本周补齐连续 4 周视图，避免空洞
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

  const totalVisiblePlannedMinutes = useMemo(
    () => visibleTasks.reduce((sum, t) => sum + t.plannedMinutes, 0),
    [visibleTasks],
  );

  // 构造 FullCalendar 7 EventInput
  const calendarEvents = useMemo<EventInput[]>(() => {
    const daySlotCounter = new Map<string, number>();

    return visibleTasks.map((task) => {
      const meta = goalMetaById.get(task.goalId);
      const colorKey: GoalColorKey = meta?.colorKey ?? 'cyan';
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
    const colorKey = (info.event.extendedProps.colorKey as GoalColorKey | undefined) ?? 'cyan';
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
              className={`h-3 w-3 shrink-0 ${isTimeGrid && !isCompactTimeGrid ? 'mt-0.5' : ''}`}
              style={{ color: 'var(--gr-success)' }}
            />
          ) : isBlocked ? (
            <AlertTriangle
              aria-hidden="true"
              className={`h-3 w-3 shrink-0 ${isTimeGrid && !isCompactTimeGrid ? 'mt-0.5' : ''}`}
              style={{ color: 'var(--gr-danger)' }}
            />
          ) : (
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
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
            } ${isCompleted ? 'line-through opacity-75' : ''}`}
          >
            {info.event.title}
          </span>
        </div>

        <span
          className={`gr-v2-nums shrink-0 text-[10.5px] font-semibold leading-none ${
            isTimeGrid && !isCompactTimeGrid ? 'mt-0.5' : ''
          }`}
          style={{ color: palette.ink }}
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
      className="gr-v2-nums text-[11px] font-semibold uppercase tracking-[0.06em]"
      style={{
        color: info.isToday ? 'var(--gr-cyan, var(--gr-accent))' : 'var(--gr-text-muted)',
      }}
    >
      {info.text}
    </span>
  );

  return (
    <section
      aria-label="跨目标全局日历"
      data-theme={dark ? 'dark' : 'light'}
      data-color-scheme={dark ? 'dark' : 'light'}
      className="gr-global-calendar gr-v2-scroll gr-director-pad flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-4 py-4 sm:px-6"
    >
      {/* Top Toolbar: Period Navigation + View Switcher */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span
              className="flex h-7 w-7 items-center justify-center rounded-lg"
              style={{
                backgroundColor: 'var(--gr-accent-soft)',
                color: 'var(--gr-cyan, var(--gr-accent))',
                border: '1px solid var(--gr-info-border)',
              }}
            >
              <CalendarIcon className="h-3.5 w-3.5" />
            </span>
            <div>
              <h2 className="gr-v2-nums text-[17px] font-semibold leading-tight tracking-[-0.025em] text-[var(--gr-text)]">
                {periodTitle}
              </h2>
              <p className="text-[11px] uppercase tracking-[0.06em] text-[var(--gr-text-muted)]">
                跨目标整合日程 · 点击事件打开右侧执行抽屉
              </p>
            </div>
          </div>

          <div
            className="inline-flex items-center rounded-lg p-0.5"
            style={{
              backgroundColor: 'var(--bg-elevated, var(--gr-surface-subtle))',
              border: '1px solid var(--gr-border)',
            }}
          >
            <button
              type="button"
              onClick={() => handleNavigate('prev')}
              aria-label="上一周期"
              className="rounded-md p-1.5 text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('today')}
              className="rounded-md px-2.5 py-1 text-[12px] font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--gr-surface-hover)]"
            >
              今天
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('next')}
              aria-label="下一周期"
              className="rounded-md p-1.5 text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {loading && (
            <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--gr-text-muted)]">
              <RefreshCw className="h-3 w-3 animate-spin" />
              同步日程中
            </span>
          )}

          <div
            role="tablist"
            aria-label="日历视图切换"
            className="inline-flex items-center rounded-xl p-0.5"
            style={{
              backgroundColor: 'var(--bg-elevated, var(--gr-surface-subtle))',
              border: '1px solid var(--gr-border)',
            }}
          >
            {VIEW_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeView === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleChangeView(tab.id)}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1 text-[12px] font-medium transition-all"
                  style={{
                    backgroundColor: active
                      ? 'var(--bg-surface, var(--gr-surface))'
                      : 'transparent',
                    color: active ? 'var(--gr-text)' : 'var(--gr-text-secondary)',
                    boxShadow: active ? 'var(--gr-shadow-control)' : 'none',
                  }}
                >
                  <Icon
                    className="h-3.5 w-3.5"
                    style={{
                      color: active ? 'var(--gr-cyan, var(--gr-accent))' : 'currentColor',
                    }}
                  />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Multi-Goal Semantic Color Filter Pills */}
      <div
        role="group"
        aria-label="按目标筛选日历事件"
        className="flex flex-wrap items-center justify-between gap-2"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-pressed={selectedGoalIds.size === 0}
            onClick={() => setSelectedGoalIds(new Set())}
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-medium transition-colors"
            style={{
              backgroundColor:
                selectedGoalIds.size === 0
                  ? 'var(--gr-accent-soft)'
                  : 'var(--bg-surface, var(--gr-surface))',
              color:
                selectedGoalIds.size === 0
                  ? 'var(--gr-cyan, var(--gr-accent))'
                  : 'var(--gr-text-secondary)',
              border:
                selectedGoalIds.size === 0
                  ? '1px solid var(--gr-info-border)'
                  : '1px solid var(--gr-border)',
            }}
          >
            <Layers className="h-3 w-3" />
            <span>全部目标</span>
            <span
              className="gr-v2-nums rounded-full border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-1.5 py-0.5 text-[10.5px] font-semibold"
              style={{
                color:
                  selectedGoalIds.size === 0
                    ? 'var(--gr-text)'
                    : 'var(--gr-text-secondary)',
              }}
            >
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
                className="inline-flex max-w-[240px] items-center gap-2 rounded-full px-2.5 py-1 text-[12px] font-medium transition-all"
                style={{
                  backgroundColor: active
                    ? palette.tint
                    : 'var(--bg-surface, var(--gr-surface))',
                  border: `1px solid ${active ? palette.bar : 'var(--gr-border)'}`,
                  color: muted ? 'var(--gr-text-muted)' : 'var(--gr-text)',
                  opacity: muted ? 0.58 : 1,
                }}
              >
                <span
                  aria-hidden="true"
                  className="h-2.5 w-1 shrink-0 rounded-full"
                  style={{ backgroundColor: palette.bar }}
                />
                <span className="truncate">{goal.title}</span>
                <span
                  className="gr-v2-nums shrink-0 text-[11px] font-semibold"
                  style={{ color: active ? palette.ink : 'var(--gr-text-muted)' }}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="gr-v2-nums flex items-center gap-1.5 text-[11.5px] text-[var(--gr-text-muted)]">
          <span>当前筛选</span>
          <SlidingNumber
            value={visibleTasks.length}
            suffix=" 项"
            className="font-semibold text-[var(--gr-text)]"
          />
          <span>·</span>
          <SlidingNumber
            value={totalVisiblePlannedMinutes}
            suffix=" 分钟"
            className="font-semibold text-[var(--gr-text)]"
          />
        </div>
      </div>

      {/* Weekly Portfolio Load Heatbar Strip */}
      <div
        aria-label="周负荷热力柱"
        className="gr-global-calendar__stage rounded-2xl px-4 py-3"
      >
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Flame
              className="h-3.5 w-3.5"
              style={{ color: 'var(--gr-cyan, var(--gr-accent))' }}
            />
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--gr-text-muted)]">
              周负荷热力柱 · Portfolio Capacity
            </span>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-[var(--gr-text-muted)]">
            <span className="inline-flex items-center gap-1">
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: 'var(--gr-cyan, var(--gr-accent))' }}
              />
              正常 &lt;80%
            </span>
            <span className="inline-flex items-center gap-1">
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: 'var(--gr-warning)' }}
              />
              警戒 80%+
            </span>
            <span className="inline-flex items-center gap-1">
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: 'var(--gr-danger)' }}
              />
              超载 &gt;100%
            </span>
          </div>
        </div>

        <div
          className={`grid gap-2.5 ${
            weeklyLoads.length >= 5
              ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
              : 'grid-cols-2 lg:grid-cols-4'
          }`}
        >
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
                className="group flex flex-col gap-1.5 rounded-xl border border-[var(--gr-border)] bg-[var(--bg-elevated,var(--gr-surface-subtle))] px-3 py-2 text-left transition-colors hover:border-[var(--gr-border-strong)] hover:bg-[var(--gr-surface-hover)]"
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="gr-v2-nums text-[11.5px] font-medium text-[var(--gr-text)]">
                    {formatWeekShort(week.weekStart)}
                  </span>
                  <span
                    className="gr-v2-nums rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold"
                    style={{
                      backgroundColor: tone.badgeBg,
                      color: tone.badgeColor,
                    }}
                  >
                    {pct}%
                  </span>
                </div>

                {/* Segmented Goal Load Track + Semantic Cap Indicator */}
                <div
                  className="relative h-2 w-full overflow-hidden rounded-full"
                  style={{ backgroundColor: 'var(--gr-border)' }}
                >
                  {entries.length > 0 && filteredPlanned > 0 ? (
                    <div
                      className="flex h-full overflow-hidden rounded-full transition-all duration-300"
                      style={{ width: `${fillWidthPct}%` }}
                    >
                      {entries.map(([goalId, mins]) => {
                        const meta = goalMetaById.get(goalId);
                        const colorKey = meta?.colorKey ?? 'cyan';
                        const segPct = (mins / filteredPlanned) * 100;
                        return (
                          <span
                            key={goalId}
                            style={{
                              width: `${segPct}%`,
                              backgroundColor:
                                ratio > 1
                                  ? 'var(--gr-danger)'
                                  : GOAL_COLOR_CSS[colorKey].bar,
                            }}
                          />
                        );
                      })}
                    </div>
                  ) : (
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${fillWidthPct}%`,
                        backgroundColor: tone.barColor,
                      }}
                    />
                  )}
                </div>

                <div className="gr-v2-nums flex items-center justify-between text-[10.5px] text-[var(--gr-text-muted)]">
                  <span>
                    {filteredPlanned} / {week.totalCapacityMinutes}m
                  </span>
                  <span style={{ color: tone.badgeColor }}>{tone.label}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main FullCalendar 7 Stage */}
      <div className="gr-global-calendar__stage gr-global-calendar__calendar-box shrink-0 flex flex-col rounded-2xl p-2 sm:p-3">
        <FullCalendar
          ref={calendarRef}
          plugins={CALENDAR_PLUGINS}
          locale={zhCnLocale}
          initialView={activeView}
          initialDate={initialToday}
          firstDay={1}
          headerToolbar={false}
          height={activeView === 'timeGridWeek' ? 600 : 'auto'}
          expandRows
          dayMaxEvents={3}
          nowIndicator
          allDaySlot
          slotMinTime="07:00:00"
          slotMaxTime="23:00:00"
          scrollTime="08:30:00"
          events={calendarEvents}
          eventClass={() => 'gr-fc-event-host'}
          eventContent={renderEventContent}
          dayCellTopContent={renderDayCellTop}
          dayHeaderContent={renderDayHeader}
          noEventsContent={() => (
            <div className="py-12 text-center text-[13px] text-[var(--gr-text-muted)]">
              当前周期暂无排期任务，可切换目标筛选或点击上方切换月份。
            </div>
          )}
          datesSet={handleDatesSet}
          eventClick={handleEventClick}
        />
      </div>
    </section>
  );
}
