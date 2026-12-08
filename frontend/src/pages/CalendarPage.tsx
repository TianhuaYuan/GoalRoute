import 'temporal-polyfill/global';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Alert } from '../components/ui/alert';
import { Button } from '../components/ui/button';
import { EmptyState } from '../components/EmptyState';
import { DelayedSkeleton } from '../components/DelayedSkeleton';
import { useDemoStore } from '../store';
import type { GoalCalendar, GoalCalendarEvent } from '../types';
import { formatMinutes, formatMonthDay } from '../utils/format';
import FullCalendar from '@fullcalendar/react';
import dayjs from 'dayjs';
import { useMediaQuery } from '../lib/useMediaQuery';
import { TASK_STATUS_LABEL } from '../labels';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../components/ui/dialog';
import dayGridPlugin from '@fullcalendar/react/daygrid';
import zhCnLocale from '@fullcalendar/react/locales/zh-cn';
import '@fullcalendar/react/skeleton.css';
import '@fullcalendar/react/themes/classic/theme.css';
import '../studio-execution.css';
import { goalChatPath } from '../goal-chat-location';
import { taskDiscussionIntent } from '../task-discussion';

/** 日历事件只有四类，颜色全部来自语义 token；图例与事件块共用同一组修饰类。 */
type EventTone = 'normal' | 'done' | 'due-soon' | 'overdue';

const LEGEND: { tone: EventTone; label: string }[] = [
  { tone: 'normal', label: '计划中' },
  { tone: 'done', label: '已完成' },
  { tone: 'due-soon', label: '3 天内到期' },
  { tone: 'overdue', label: '已逾期' },
];

/** 周起止用中文月日，和全站日期写法一致。 */
function formatWeekRange(start: string, end: string): string {
  return `${formatMonthDay(start)} – ${formatMonthDay(end)}`;
}

function toneOf(event: GoalCalendarEvent): EventTone {
  if (event.isCompleted) return 'done';
  if (event.isOverdue) return 'overdue';
  return event.isDueSoon ? 'due-soon' : 'normal';
}

function SchedulePanel({ calendar, canChat }: { calendar: GoalCalendar; canChat: boolean }) {
  const compact = useMediaQuery('(max-width: 767px)');
  const [view, setView] = useState<'month' | 'agenda' | null>(null);
  const agenda = view ? view === 'agenda' : compact;
  const [month, setMonth] = useState(() => calendar.today.slice(0, 7));
  const [selected, setSelected] = useState<GoalCalendarEvent | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const openEvent = (event: GoalCalendarEvent, element: HTMLElement) => {
    trigger.current = element;
    setSelected(event);
  };
  const events = useMemo(() => calendar.events.map(event => ({
    id: event.taskId, title: event.title, start: event.dueDate, allDay: true,
    className: `gr-cal-event gr-cal-event--${toneOf(event)}`,
  })), [calendar.events]);
  const days = useMemo(() => {
    const result = new Map<string, GoalCalendarEvent[]>();
    for (const event of calendar.events) {
      if (!event.dueDate.startsWith(month)) continue;
      const items = result.get(event.dueDate) ?? [];
      items.push(event);
      result.set(event.dueDate, items);
    }
    return [...result].sort(([a], [b]) => a.localeCompare(b));
  }, [calendar.events, month]);
  const shiftMonth = (offset: number) => {
    setMonth(current => dayjs(current + '-01').add(offset, 'month').format('YYYY-MM'));
  };

  return (
    <section className="studio-panel studio-month" aria-label="任务日程">
      <header className="studio-month-head">
        <h3 className="studio-section-title" aria-live="polite">{dayjs(month + '-01').format('YYYY 年 M 月')}</h3>
        <div className="studio-segments" role="group" aria-label="日程视图">
          <button type="button" aria-pressed={!agenda} onClick={() => setView('month')}>月历</button>
          <button type="button" aria-pressed={agenda} onClick={() => setView('agenda')}>议程</button>
        </div>
      </header>
      <div className="studio-month-nav" role="group" aria-label="选择月份">
        <Button variant="outline" size="sm" onClick={() => shiftMonth(-1)}>上月</Button>
        <Button variant="ghost" size="sm" onClick={() => setMonth(calendar.today.slice(0, 7))}>今天</Button>
        <Button variant="outline" size="sm" onClick={() => shiftMonth(1)}>下月</Button>
      </div>
      {agenda ? (
        <div className="studio-agenda">
          {days.length === 0 && <p role="status">本月没有到期任务</p>}
          {days.map(([date, items]) => (
            <section key={date} aria-label={date}>
              <h4><time dateTime={date}>{formatMonthDay(date)}</time></h4>
              <ul>{items.map(event => (
                <li key={event.taskId}>
                  <button type="button" onClick={e => openEvent(event, e.currentTarget)}>
                    <strong>{event.title}</strong>
                    <span>{LEGEND.find(item => item.tone === toneOf(event))?.label} · {formatMinutes(event.plannedMinutes)}</span>
                  </button>
                </li>
              ))}</ul>
            </section>
          ))}
        </div>
      ) : (
        <div className="gr-calendar">
          <FullCalendar
            key={month}
            plugins={[dayGridPlugin]}
            initialView="dayGridMonth"
            initialDate={month + '-01'}
            now={calendar.today}
            locales={[zhCnLocale]}
            locale="zh-cn"
            height="auto"
            events={events}
            dayCellClass={day => day.isOther ? 'gr-cal-outside' : ''}
            eventInteractive
            eventContent={arg => <div className="gr-cal-event__title">{arg.event.title}</div>}
            eventDidMount={info => info.el.setAttribute('title', info.event.title)}
            eventClick={info => {
              const event = calendar.events.find(item => item.taskId === info.event.id);
              if (event) openEvent(event, info.el);
            }}
            headerToolbar={false}
          />
        </div>
      )}
      <Dialog open={selected !== null} onOpenChange={open => { if (!open) setSelected(null); }}>
        <DialogContent className="studio-exec-dialog" onCloseAutoFocus={event => {
          event.preventDefault();
          trigger.current?.focus();
        }}>
          <DialogHeader>
            <DialogTitle>{selected?.title}</DialogTitle>
            {selected && <DialogDescription>
              {TASK_STATUS_LABEL[selected.status]} · {selected.dueDate} 到期 · 预计 {formatMinutes(selected.plannedMinutes)}
            </DialogDescription>}
          </DialogHeader>
          {selected && <Button asChild><Link to={`/goals/${calendar.goalId}/execution?taskId=${selected.taskId}`}>记录进展</Link></Button>}
          {selected && canChat && <Button variant="outline" asChild><Link to={goalChatPath(calendar.goalId)} state={{ handoffSource: 'calendar', handoffIntent: taskDiscussionIntent(selected.title) }}>和助手讨论</Link></Button>}
        </DialogContent>
      </Dialog>
    </section>
  );
}

export function CalendarPage() {
  const { goalId = '' } = useParams();
  const { state, loading, error, reset, getCalendar, mode } = useDemoStore();
  const goal = state.goals.find((item) => item.goalId === goalId);
  const [data, setCalendar] = useState<GoalCalendar | null>(null);
  const calendar = data?.goalId === goalId ? data : null;
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    if (!goalId) return;
    let cancelled = false;
    setLoadError(null);
    getCalendar(goalId)
      .then((data) => {
        if (!cancelled) setCalendar(data);
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setCalendar(null);
          setLoadError(caught instanceof Error ? caught.message : String(caught));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [goalId, getCalendar, reloadKey]);

  if (error) {
    return (
      <div className="w-full">
        <EmptyState
          variant="error"
          title="目标读取失败"
          description="点「重试」再读一次。"
          actions={
            <Button variant="outline" onClick={() => void reset()}>
              重试
            </Button>
          }
        />
      </div>
    );
  }

  if (loading) return <DelayedSkeleton active label="正在读取目标" rows={4} />;

  if (!goal) {
    return (
      <div className="w-full">
        <EmptyState
          title="找不到这个目标"
          description="返回目标列表，打开仍然存在的目标。"
          result="打开之后，可以在日历里看它的期限。"
          actions={
            <Button asChild>
              <Link to="/goals">返回目标列表</Link>
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="studio-exec studio-calendar">
      {loadError ? (
        <div className="mb-4">
          <Alert
            tone="error"
            title="日历读取失败"
            description="点「重试」再读一次。"
            result="读到之后，月历和每周负载会回到这里。"
            action={
              <Button size="sm" variant="outline" onClick={() => setReloadKey((value) => value + 1)}>
                重试
              </Button>
            }
          />
        </div>
      ) : null}
      {!calendar && !loadError && <DelayedSkeleton active label="正在读取日历排期" rows={4} />}
      {calendar && <header className="studio-head">
        <div><h2>任务排期</h2><p>已排期 {calendar.events.length} 项 · 未排期 {calendar.unscheduledTaskCount} 项</p></div>
        {calendar.unscheduledTaskCount > 0 && <Button variant="outline" size="sm" asChild><Link to={`/goals/${goal.goalId}/tasks`}>查看任务列表</Link></Button>}
      </header>}
      {calendar && <div className="gr-calendar-legend" aria-label="日历图例">
        {LEGEND.map((item) => (
          <span key={item.tone} className={`gr-cal-legend__item gr-cal-legend__item--${item.tone}`}>
            <span className="gr-cal-legend__swatch" aria-hidden="true" />
            {item.label}
          </span>
        ))}
      </div>}
      {calendar && calendar.events.length === 0 ? (
        <EmptyState
          title="还没有带期限的任务"
          description="去任务列表，给任务写上期限。"
          result="有期限之后，任务会出现在月历上，每周负载也会算出来。"
          actions={
            <Button asChild>
              <Link to={`/goals/${goal.goalId}/tasks`}>去任务</Link>
            </Button>
          }
        />
      ) : null}
      {calendar && calendar.events.length > 0 && <div className="studio-schedule">
        <SchedulePanel key={calendar.goalId} calendar={calendar} canChat={mode === 'api'} />
        <section className="studio-panel studio-load" aria-label="每周负载">
          <h2 className="mb-2 text-lg font-semibold text-foreground">每周负载</h2>
          <p className="mb-3 text-xs text-muted-foreground">按任务期限，将预计用时与每周可投入时间对照。</p>
          {calendar.weeks.length === 0 ? (
            <EmptyState
              title="还没有周负载"
              description="给未完成的任务写上期限。"
              result="有期限之后，每周的待完成、容量和负载会列在这里。"
              actions={
                <Button asChild>
                  <Link to={`/goals/${goal.goalId}/tasks`}>去任务</Link>
                </Button>
              }
            />
          ) : (
            <ul className="m-0 list-none border-t border-[var(--gr-hairline)] p-0">
              {calendar.weeks.map((week) => (
                <li key={week.weekStart} className="border-b border-[var(--gr-hairline)] py-3">
                  <p className="m-0 text-sm font-medium text-foreground">{formatWeekRange(week.weekStart, week.weekEnd)}</p>
                  {week.loadRate != null && <div className="studio-load-track" aria-hidden="true" data-over={week.loadRate > 1}><i style={{ width: `${Math.max(0, Math.min(1, week.loadRate)) * 100}%` }} /></div>}
                  <p className="m-0 mt-1 flex flex-col gap-0.5 text-xs leading-5 text-muted-foreground sm:flex-row sm:flex-wrap sm:gap-x-4">
                    <span>
                      待完成{' '}
                      <span className="tabular-nums text-foreground">
                        {typeof week.plannedMinutes === 'number' ? formatMinutes(week.plannedMinutes) : '—'}
                      </span>
                    </span>
                    <span>
                      容量{' '}
                      <span className="tabular-nums text-foreground">
                        {typeof week.capacityMinutes === 'number' ? formatMinutes(week.capacityMinutes) : '—'}
                      </span>
                    </span>
                    <span>
                      负载{' '}
                      <span className="tabular-nums text-foreground">
                        {typeof week.loadRate === 'number' ? `${Math.round(week.loadRate * 100)}%${week.loadRate > 1 ? ' · 超出容量' : ''}` : '—'}
                      </span>
                    </span>
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>}
    </div>
  );
}
