import 'temporal-polyfill/global';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import dayjs from 'dayjs';
import { Alert } from '../components/ui/alert';
import { Button } from '../components/ui/button';
import { DataTable } from '../components/DataTable';
import { EmptyState } from '../components/EmptyState';
import { PageContainer } from '../components/PageContainer';
import { useDemoStore } from '../store';
import type { GoalCalendar, GoalCalendarWeek } from '../types';
import { formatMinutes } from '../utils/format';
import FullCalendar from '@fullcalendar/react';
import type { CalendarRef } from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/react/daygrid';
import zhCnLocale from '@fullcalendar/react/locales/zh-cn';
import '@fullcalendar/react/skeleton.css';
import '@fullcalendar/react/themes/classic/theme.css';

/** 日历事件只有四类，颜色全部来自语义 token；图例与事件块共用同一组修饰类。 */
type EventTone = 'normal' | 'done' | 'due-soon' | 'overdue';

const LEGEND: { tone: EventTone; label: string }[] = [
  { tone: 'normal', label: '计划中' },
  { tone: 'done', label: '已完成' },
  { tone: 'due-soon', label: '3 天内到期' },
  { tone: 'overdue', label: '已逾期' },
];

/** 一列里同时给出周起止：11/09 – 11/15，比两个完整日期更易扫读。 */
function formatWeekRange(start: string, end: string): string {
  const fmt = (value: string) => (dayjs(value).isValid() ? dayjs(value).format('MM/DD') : '—');
  return `${fmt(start)} – ${fmt(end)}`;
}

export function CalendarPage() {
  const { goalId = '' } = useParams();
  const { state, error, reset, getCalendar } = useDemoStore();
  const goal = state.goals.find((item) => item.goalId === goalId);
  const [calendar, setCalendar] = useState<GoalCalendar | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [monthTitle, setMonthTitle] = useState('');
  const calendarRef = useRef<CalendarRef>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  /** 跨月单元格没有稳定类名，用 data-date 与当前月比对后打标记，样式统一挂在 .gr-cal-outside 上。 */
  const markOutsideDays = (viewStart: Date) => {
    const root = wrapRef.current;
    if (!root) return;
    const monthKey = `${viewStart.getFullYear()}-${String(viewStart.getMonth() + 1).padStart(2, '0')}`;
    root.querySelectorAll<HTMLElement>('[role="cell"][data-date]').forEach((cell) => {
      const date = cell.dataset.date ?? '';
      cell.classList.toggle('gr-cal-outside', date !== '' && date.slice(0, 7) !== monthKey);
    });
  };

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

  const events = useMemo(
    () =>
      (calendar?.events ?? []).map((event) => {
        const tone: EventTone = event.isCompleted
          ? 'done'
          : event.isOverdue
            ? 'overdue'
            : event.isDueSoon
              ? 'due-soon'
              : 'normal';
        return {
          id: event.taskId,
          title: event.title,
          start: event.dueDate,
          allDay: true,
          // 只给修饰类，底色/文字/左侧色条都在 CSS 里按语义 token 取，深浅主题同一套。
          className: `gr-cal-event gr-cal-event--${tone}`,
        };
      }),
    [calendar],
  );

  if (error) {
    return (
      <PageContainer title="读取失败">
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
      </PageContainer>
    );
  }

  if (!goal) {
    return (
      <PageContainer title="找不到这个目标">
        <EmptyState
          title="找不到这个目标"
          actions={
            <Button asChild>
              <Link to="/goals">返回目标列表</Link>
            </Button>
          }
        />
      </PageContainer>
    );
  }

  return (
    <PageContainer
      title="日历"
    >
      {loadError ? (
        <div className="mb-4">
          <Alert
            tone="error"
            title="日历读取失败"
            action={
              <Button size="sm" variant="outline" onClick={() => setReloadKey((value) => value + 1)}>
                重试
              </Button>
            }
          />
        </div>
      ) : null}
      <div className="gr-calendar-legend" aria-label="日历图例">
        {LEGEND.map((item) => (
          <span key={item.tone} className={`gr-cal-legend__item gr-cal-legend__item--${item.tone}`}>
            <span className="gr-cal-legend__swatch" aria-hidden="true" />
            {item.label}
          </span>
        ))}
      </div>
      {calendar && events.length === 0 ? (
        <EmptyState
          title="还没有带期限的任务"
          actions={
            <Button asChild>
              <Link to={`/goals/${goal.goalId}/tasks`}>去任务</Link>
            </Button>
          }
        />
      ) : null}
      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 className="m-0 text-lg leading-6 font-semibold text-foreground">{monthTitle}</h2>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" className="h-10" onClick={() => calendarRef.current?.getApi().prev()}>
            上月
          </Button>
          <Button variant="outline" size="sm" className="h-10" onClick={() => calendarRef.current?.getApi().next()}>
            下月
          </Button>
          <Button variant="ghost" size="sm" className="h-10" onClick={() => calendarRef.current?.getApi().today()}>
            今天
          </Button>
        </div>
      </div>
      <div className="gr-calendar" ref={wrapRef}>
        <FullCalendar
          // 事件是异步载入的；用 key 在数据到达后重挂一次，initialDate 才会落到第一个事件所在的月份。
          key={calendar ? 'loaded' : 'pending'}
          ref={calendarRef}
          plugins={[dayGridPlugin]}
          initialView="dayGridMonth"
          initialDate={events[0]?.start ?? (goal.dueDate || undefined)}
          height="auto"
          locales={[zhCnLocale]}
          locale="zh-cn"
          events={events}
          // FullCalendar 7 的内部类名是压缩后的（fc-XX），样式挂不上去；
          // 这里用自己的节点承接标题，窄屏两行截断才有一致的落点。
          eventContent={(arg) => <div className="gr-cal-event__title">{arg.event.title}</div>}
          eventDidMount={(info) => {
            // 小屏事件块默认两行截断，完整标题挂在 title 上；点事件块可展开/收起（仅 <768 生效）。
            info.el.setAttribute('title', `${info.event.title}（点一下展开或收起）`);
          }}
          eventClick={(info) => {
            info.el.classList.toggle('gr-cal-event--open');
          }}
          datesSet={(arg) => {
            setMonthTitle(arg.view.title);
            // currentStart 是可见区间的起点（月视图会从上一月的周一开始），
            // 主月份要用 getDate() 取到的锚点日期，否则跨月标记会整体错一个月。
            const anchor = calendarRef.current?.getApi().getDate() ?? arg.view.currentStart;
            markOutsideDays(anchor);
            // datesSet 早于部分单元格布局完成，下一帧再补一次，避免跨月标记漏刷。
            requestAnimationFrame(() => markOutsideDays(anchor));
          }}
          headerToolbar={false}
        />
      </div>
      {calendar && events.length > 0 ? (
        <>
          <h2 className="mt-12 mb-3 text-lg leading-6 font-semibold text-foreground">每周负载</h2>
          {calendar.weeks.length === 0 ? (
            <EmptyState
              title="还没有周负载"
              actions={
                <Button asChild>
                  <Link to={`/goals/${goal.goalId}/tasks`}>去任务</Link>
                </Button>
              }
            />
          ) : (
            <DataTable<GoalCalendarWeek>
        size="small"
        rowKey="weekStart"
        pagination={false}
        dataSource={calendar?.weeks ?? []}
        columns={[
          {
            title: '周',
            key: 'week',
            width: 220,
            render: (_value, record) => (
              <span className="whitespace-nowrap font-mono tabular-nums">
                {`${formatWeekRange(record.weekStart, record.weekEnd)}`}
              </span>
            ),
          },
          {
            title: '待完成',
            dataIndex: 'plannedMinutes',
            width: 160,
            align: 'right',
            render: (value) => (
              <span className="whitespace-nowrap font-mono tabular-nums">
                {typeof value === 'number' ? formatMinutes(value) : '—'}
              </span>
            ),
          },
          {
            title: '容量',
            dataIndex: 'capacityMinutes',
            width: 140,
            align: 'right',
            render: (value) => (
              <span className="whitespace-nowrap font-mono tabular-nums">
                {typeof value === 'number' ? formatMinutes(value) : '—'}
              </span>
            ),
          },
          {
            title: '负载',
            dataIndex: 'loadRate',
            align: 'right',
            render: (value) =>
              typeof value === 'number' ? (
                <span className="font-mono tabular-nums">{`${Math.round(value * 100)}%`}</span>
              ) : (
                '—'
              ),
          },
        ]}
            />
          )}
        </>
      ) : null}
    </PageContainer>
  );
}
