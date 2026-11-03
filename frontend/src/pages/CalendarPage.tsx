import { Alert, Typography } from 'antd';
import 'temporal-polyfill/global';
import { useMemo } from 'react';
import { Link, useParams } from 'react-router';
import { PageContainer } from '../components/PageContainer';
import { tasksForGoal } from '../mock/engine';
import { useDemoStore } from '../store';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/react/daygrid';
import zhCnLocale from '@fullcalendar/react/locales/zh-cn';
import '@fullcalendar/react/skeleton.css';
import '@fullcalendar/react/themes/classic/theme.css';

export function CalendarPage() {
  const { goalId = '' } = useParams();
  const { state } = useDemoStore();
  const goal = state.goals.find((item) => item.goalId === goalId);
  const tasks = goal ? tasksForGoal(state.tasks, state.stages, goal.goalId) : [];
  const events = useMemo(
    () =>
      tasks
        .filter((task) => task.dueDate)
        .map((task) => ({
          id: task.taskId,
          title: task.title,
          start: task.dueDate ?? undefined,
          allDay: true,
        })),
    [tasks],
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
        { title: '日历（原型可后置）' },
      ]}
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        title="只读薄桩。事件来自本目标已确认任务的期限，没有单独的日历副本。待审方案中的期限不会出现。"
      />
      {events.length === 0 ? <Typography.Paragraph>还没有带期限的已确认任务。</Typography.Paragraph> : null}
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
    </PageContainer>
  );
}
