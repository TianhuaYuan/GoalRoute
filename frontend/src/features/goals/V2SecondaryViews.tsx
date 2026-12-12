import { Check, Moon, Sun } from 'lucide-react';
import type { TaskStatus } from '../../types';
import type { V2GoalSummary, V2ProposalItem, V2TaskItem } from '../workspace/v2DemoData';

const STATUS_META: Record<TaskStatus, { label: string; color: string; bg: string }> = {
  TODO: { label: '待办', color: 'var(--m3-on-surface-variant)', bg: 'var(--m3-surface-container)' },
  IN_PROGRESS: { label: '进行中', color: 'var(--m3-on-primary-container)', bg: 'var(--m3-primary-container)' },
  BLOCKED: { label: '受阻', color: 'var(--m3-danger)', bg: 'var(--m3-danger-container)' },
  COMPLETED: { label: '已完成', color: 'var(--m3-success)', bg: 'var(--m3-success-container)' },
};

interface TodayFocusViewProps {
  tasks: V2TaskItem[];
  goals: V2GoalSummary[];
  proposal: V2ProposalItem;
  selectedTaskId: string | null;
  onSelectTask: (taskId: string) => void;
  onOpenRouteProposal: () => void;
}

export function TodayFocusView({
  tasks,
  goals,
  proposal,
  selectedTaskId,
  onSelectTask,
  onOpenRouteProposal,
}: TodayFocusViewProps) {
  const goalMap = new Map(goals.map((g) => [g.id, g]));
  const attentionTasks = tasks.filter((t) => t.status === 'BLOCKED' || t.dueBadge === 'overdue');
  const activeTasks = tasks.filter((t) => t.status !== 'COMPLETED' && !attentionTasks.includes(t));

  return (
    <div className="gr-v2-scroll h-full overflow-y-auto px-5 py-8 sm:px-10">
      <div className="mx-auto max-w-[780px] space-y-7">
        <header className="space-y-1.5">
          <p className="gr-v2-nums text-xs text-[var(--m3-on-surface-variant)]">2026 年 12 月 12 日 · 周六</p>
          <h1 className="text-[28px] font-medium tracking-[-0.02em]">今天</h1>
          <div className="flex flex-wrap items-center gap-3 pt-1 text-[13.5px] text-[var(--m3-on-surface-variant)]">
            <span className="gr-v2-nums">
              {attentionTasks.length} 项需处理 · {activeTasks.length} 项推进中
            </span>
            {proposal.status === 'PENDING_REVIEW' && (
              <button
                type="button"
                onClick={onOpenRouteProposal}
                className="rounded-full bg-[var(--m3-primary-container)] px-3 py-1 text-xs font-medium text-[var(--m3-on-primary-container)]"
              >
                路线图有 1 份待审变更
              </button>
            )}
          </div>
        </header>

        <section className="space-y-2.5">
          <h2 className="px-1 text-xs font-medium text-[var(--m3-danger)]">逾期或受阻</h2>
          <div className="space-y-2">
            {attentionTasks.map((task) => {
              const st = STATUS_META[task.status];
              return (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => onSelectTask(task.id)}
                  className="flex w-full items-center justify-between gap-4 rounded-2xl px-4 py-3.5 text-left transition-colors"
                  style={{
                    backgroundColor:
                      selectedTaskId === task.id ? 'var(--m3-primary-container)' : 'var(--m3-surface-low)',
                  }}
                >
                  <div className="min-w-0">
                    <p className="truncate text-[14.5px] font-medium">{task.title}</p>
                    <p className="gr-v2-nums mt-0.5 truncate text-xs text-[var(--m3-on-surface-variant)]">
                      {goalMap.get(task.goalId)?.title} · 截止 {task.dueDate}
                    </p>
                  </div>
                  <span
                    className="shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium"
                    style={{ color: st.color, backgroundColor: st.bg }}
                  >
                    {st.label}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="space-y-2.5">
          <h2 className="px-1 text-xs font-medium text-[var(--m3-on-surface-variant)]">今日与近期站点</h2>
          <div className="space-y-2">
            {activeTasks.map((task) => {
              const st = STATUS_META[task.status];
              return (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => onSelectTask(task.id)}
                  className="flex w-full items-center justify-between gap-4 rounded-2xl px-4 py-3.5 text-left transition-colors"
                  style={{
                    backgroundColor:
                      selectedTaskId === task.id ? 'var(--m3-primary-container)' : 'var(--m3-surface-low)',
                  }}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--m3-surface-container)]">
                      {task.status === 'COMPLETED' && <Check className="h-3 w-3 text-[var(--m3-success)]" />}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[14.5px] font-medium">{task.title}</p>
                      <p className="gr-v2-nums mt-0.5 truncate text-xs text-[var(--m3-on-surface-variant)]">
                        {goalMap.get(task.goalId)?.title} · 预计 {task.plannedMinutes} 分钟
                      </p>
                    </div>
                  </div>
                  <span
                    className="gr-v2-nums shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium"
                    style={{ color: st.color, backgroundColor: st.bg }}
                  >
                    {task.dueDate.slice(5)}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}

interface SettingsV2ViewProps {
  dark: boolean;
  onToggleDark: () => void;
}

export function SettingsV2View({ dark, onToggleDark }: SettingsV2ViewProps) {
  return (
    <div className="gr-v2-scroll h-full overflow-y-auto px-5 py-8 sm:px-10">
      <div className="mx-auto max-w-[640px] space-y-5">
        <h1 className="text-[26px] font-medium tracking-[-0.02em]">设置</h1>
        <div className="flex items-center justify-between rounded-3xl bg-[var(--m3-surface-low)] px-5 py-4">
          <div>
            <p className="text-[14.5px] font-medium">深浅色外观</p>
            <p className="mt-0.5 text-xs text-[var(--m3-on-surface-variant)]">
              {dark ? 'Google Gemini 深色（#131314）' : 'Google Material 3 浅色（#FFFFFF / #F0F4F9）'}
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleDark}
            className="inline-flex items-center gap-2 rounded-full bg-[var(--m3-primary-container)] px-4 py-2 text-xs font-medium text-[var(--m3-on-primary-container)]"
          >
            {dark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            切换主题
          </button>
        </div>
      </div>
    </div>
  );
}
