import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Segmented } from '@/components/ui/segmented';

export type TaskView = 'list' | 'board' | 'calendar';

const VIEWS: { value: TaskView; label: string }[] = [
  { value: 'list', label: '列表' },
  { value: 'board', label: '看板' },
  { value: 'calendar', label: '日历' },
];

function pathFor(view: TaskView, goalId: string): string {
  if (view === 'board') return `/goals/${goalId}/board`;
  if (view === 'calendar') return `/goals/${goalId}/calendar`;
  return `/goals/${goalId}/tasks`;
}

function scrollKey(goalId: string): string {
  return `gr:task-view-scroll:${goalId}`;
}

interface TaskViewSwitchProps {
  goalId: string;
  current: TaskView;
}

/**
 * 三视图切换：把当前 query（筛选条件）带到目标视图，切换前记下滚动位置。
 * 三处共用同一份已确认数据，不在这里保存任何任务副本。
 */
export function TaskViewSwitch({ goalId, current }: TaskViewSwitchProps) {
  const navigate = useNavigate();
  const { search } = useLocation();

  return (
    <Segmented<TaskView>
      ariaLabel="任务视图"
      size="sm"
      value={current}
      options={VIEWS}
      onChange={(value) => {
        if (value === current) return;
        try {
          window.sessionStorage.setItem(scrollKey(goalId), String(window.scrollY));
        } catch {
          // 隐私模式下 sessionStorage 不可用时，筛选条件仍然随 query 保留。
        }
        navigate(`${pathFor(value, goalId)}${search}`);
      }}
    />
  );
}

/** 进入视图后恢复上一次的滚动位置；没有记录时不做任何事。 */
export function useRestoreTaskViewScroll(goalId: string) {
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = window.sessionStorage.getItem(scrollKey(goalId));
      if (saved) window.sessionStorage.removeItem(scrollKey(goalId));
    } catch {
      return;
    }
    if (!saved) return;
    const top = Number(saved);
    if (Number.isFinite(top) && top > 0) {
      try {
        window.scrollTo(0, top);
      } catch {
        // 测试环境未实现 scrollTo 时静默跳过，不影响页面渲染。
      }
    }
  }, [goalId]);
}
