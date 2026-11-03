import { Alert, Button, Table, Tag, Typography } from 'antd';
import 'temporal-polyfill/global';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { PageContainer } from '../components/PageContainer';
import { useDemoStore } from '../store';
import type { GoalCalendar, GoalCalendarWeek } from '../types';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/react/daygrid';
import zhCnLocale from '@fullcalendar/react/locales/zh-cn';
import '@fullcalendar/react/skeleton.css';
import '@fullcalendar/react/themes/classic/theme.css';

const TIMEZONE_SOURCE_LABELS: Record<GoalCalendar['timezoneSource'], string> = {
  query: '查询参数',
  user: '用户设置',
  default: '默认值',
};

export function CalendarPage() {
  const { goalId = '' } = useParams();
  const { state, getCalendar } = useDemoStore();
  const goal = state.goals.find((item) => item.goalId === goalId);
  const [calendar, setCalendar] = useState<GoalCalendar | null>(null);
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

  const events = useMemo(
    () =>
      (calendar?.events ?? []).map((event) => ({
        id: event.taskId,
        title: event.title,
        start: event.dueDate,
        allDay: true,
        backgroundColor: event.isCompleted
          ? '#8c8c8c'
          : event.isOverdue
            ? '#cf1322'
            : event.isDueSoon
              ? '#d46b08'
              : undefined,
        borderColor: 'transparent',
      })),
    [calendar],
  );

  if (!goal) {
    return (
      <PageContainer title="没有这个目标" breadcrumb={[{ title: <Link to="/goals">目标列表</Link> }]}>
        <Typography.Paragraph>当前演示用户下没有这个目标。</Typography.Paragraph>
      </PageContainer>
    );
  }

  return (
    <PageContainer
      title="日历"
      breadcrumb={[
        { title: <Link to="/goals">目标列表</Link> },
        { title: <Link to={`/goals/${goal.goalId}`}>{goal.title}</Link> },
        { title: '日历' },
      ]}
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        title="只读投影。事件来自本目标已确认任务的期限，没有单独的日历副本；待审方案的期限不会出现。"
        description={
          calendar
            ? `时区：${calendar.timezone}（来源：${TIMEZONE_SOURCE_LABELS[calendar.timezoneSource]}）；今天 ${calendar.today}；即将到期阈值 ${calendar.dueSoonDays} 天；无期限任务 ${calendar.unscheduledTaskCount} 条。`
            : loadError
              ? '读取失败，可点下方「重试」。'
              : '正在读取日历投影…'
        }
      />
      {loadError ? (
        <Alert
          type="error"
          showIcon
          role="alert"
          style={{ marginBottom: 16 }}
          title="日历读取失败"
          description={loadError}
          action={
            <Button size="small" onClick={() => setReloadKey((value) => value + 1)}>
              重试
            </Button>
          }
        />
      ) : null}
      <div style={{ marginBottom: 12, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Tag color="default">灰色：已完成</Tag>
        <Tag color="red">红色：已逾期</Tag>
        <Tag color="orange">橙色：即将到期</Tag>
      </div>
      {events.length === 0 ? (
        <Typography.Paragraph>还没有带期限的已确认任务。</Typography.Paragraph>
      ) : null}
      <FullCalendar
        plugins={[dayGridPlugin]}
        initialView="dayGridMonth"
        initialDate={events[0]?.start ?? (goal.dueDate || undefined)}
        height="auto"
        locales={[zhCnLocale]}
        locale="zh-cn"
        events={events}
        headerToolbar={{ left: 'prev,next', center: 'title', right: 'today' }}
      />
      <Typography.Title level={5} style={{ marginTop: 24 }}>
        每周负载（U-12）
      </Typography.Title>
      <Table<GoalCalendarWeek>
        size="small"
        rowKey="weekStart"
        pagination={false}
        dataSource={calendar?.weeks ?? []}
        columns={[
          { title: '周起始（周一）', dataIndex: 'weekStart', width: 160 },
          { title: '周结束', dataIndex: 'weekEnd', width: 160 },
          { title: '未完成计划分钟', dataIndex: 'plannedMinutes', width: 160 },
          {
            title: '每周容量',
            dataIndex: 'capacityMinutes',
            width: 140,
            render: (value: number | null) => value ?? '—',
          },
          {
            title: '负载率',
            dataIndex: 'loadRate',
            render: (value: number | null) => (value === null ? '—（容量未设置）' : `${value}×`),
          },
        ]}
      />
    </PageContainer>
  );
}
