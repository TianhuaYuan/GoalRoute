import { useState } from 'react';
import { CheckCircle2, Circle, Moon, Sun } from 'lucide-react';
import type { TaskStatus } from '../../types';
import type { V2GoalSummary, V2ProposalItem, V2TaskItem } from '../workspace/v2DemoData';

const STATUS_META: Record<TaskStatus, { label: string; color: string }> = {
  TODO: { label: '待办', color: 'var(--v2-text-muted)' },
  IN_PROGRESS: { label: '进行中', color: 'var(--v2-accent)' },
  BLOCKED: { label: '受阻', color: 'var(--v2-danger)' },
  COMPLETED: { label: '已完成', color: 'var(--v2-success)' },
};

interface TodayFocusViewProps {
  tasks: V2TaskItem[];
  goals: V2GoalSummary[];
  proposal: V2ProposalItem;
  onSelectTask: (taskId: string) => void;
  onOpenProposal: (proposalId: string) => void;
}

export function TodayFocusView({
  tasks,
  goals,
  proposal,
  onSelectTask,
  onOpenProposal,
}: TodayFocusViewProps) {
  const goalMap = new Map(goals.map((g) => [g.id, g]));
  const attentionTasks = tasks.filter((t) => t.status === 'BLOCKED' || t.dueBadge === 'overdue');
  const activeTasks = tasks.filter((t) => t.status !== 'COMPLETED' && !attentionTasks.includes(t));

  return (
    <div className="gr-v2-scroll h-full overflow-y-auto px-6 py-10 sm:px-10">
      <div className="mx-auto max-w-[680px] space-y-9">
        <header>
          <p className="gr-v2-nums text-xs text-[var(--v2-text-muted)]">2026 年 12 月 12 日 · 周六</p>
          <h1 className="gr-v2-serif mt-1.5 text-[30px] font-normal tracking-tight">今天</h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13.5px] text-[var(--v2-text-secondary)]">
            <span className="gr-v2-nums">
              {attentionTasks.length} 项需处理 · {activeTasks.length} 项推进中
            </span>
            {proposal.status === 'PENDING_REVIEW' && (
              <>
                <span className="text-[var(--v2-text-muted)]">·</span>
                <button
                  type="button"
                  onClick={() => onOpenProposal(proposal.id)}
                  className="font-medium text-[var(--v2-accent)] hover:underline"
                >
                  1 份待审排期方案 →
                </button>
              </>
            )}
          </div>
        </header>

        {/* Borderless Things-3 style open paper list */}
        <section>
          <h2 className="pb-2 text-xs font-medium text-[var(--v2-danger)]">逾期或受阻</h2>
          <div className="divide-y divide-[var(--v2-border)] border-t border-[var(--v2-border)]">
            {attentionTasks.map((task) => (
              <button
                key={task.id}
                type="button"
                onClick={() => onSelectTask(task.id)}
                className="-mx-3 flex w-[calc(100%+1.5rem)] items-center justify-between gap-4 rounded-lg px-3 py-3.5 text-left transition-colors hover:bg-[var(--v2-bg-subtle)]"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span className="mt-[7px] h-2 w-2 shrink-0 rounded-full bg-[var(--v2-danger)]" />
                  <div className="min-w-0">
                    <p className="truncate text-[14.5px] font-medium text-[var(--v2-text-primary)]">{task.title}</p>
                    <p className="mt-0.5 truncate text-xs text-[var(--v2-text-secondary)]">
                      {goalMap.get(task.goalId)?.title}
                    </p>
                  </div>
                </div>
                <span className="gr-v2-nums shrink-0 text-xs text-[var(--v2-danger)]">
                  {STATUS_META[task.status].label} · {task.dueDate.slice(5)}
                </span>
              </button>
            ))}
          </div>
        </section>

        <section>
          <h2 className="pb-2 text-xs font-medium text-[var(--v2-text-muted)]">待推进</h2>
          <div className="divide-y divide-[var(--v2-border)] border-t border-[var(--v2-border)]">
            {activeTasks.map((task) => (
              <button
                key={task.id}
                type="button"
                onClick={() => onSelectTask(task.id)}
                className="-mx-3 flex w-[calc(100%+1.5rem)] items-center justify-between gap-4 rounded-lg px-3 py-3.5 text-left transition-colors hover:bg-[var(--v2-bg-subtle)]"
              >
                <div className="flex min-w-0 items-start gap-3">
                  {task.status === 'COMPLETED' ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--v2-success)]" />
                  ) : (
                    <Circle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: STATUS_META[task.status].color }} />
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-[14.5px] text-[var(--v2-text-primary)]">{task.title}</p>
                    <p className="gr-v2-nums mt-0.5 truncate text-xs text-[var(--v2-text-muted)]">
                      {goalMap.get(task.goalId)?.title} · 预计 {task.plannedMinutes} 分钟
                    </p>
                  </div>
                </div>
                <span className="gr-v2-nums shrink-0 text-xs text-[var(--v2-text-muted)]">{task.dueDate.slice(5)}</span>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

interface GoalsSpaceViewProps {
  goals: V2GoalSummary[];
  tasks: V2TaskItem[];
  proposal: V2ProposalItem;
  onSelectTask: (taskId: string) => void;
  onOpenProposal: (proposalId: string) => void;
  onDiscussGoal: (goalId: string) => void;
}

export function GoalsSpaceView({
  goals,
  tasks,
  proposal,
  onSelectTask,
  onOpenProposal,
  onDiscussGoal,
}: GoalsSpaceViewProps) {
  const [selectedGoalId, setSelectedGoalId] = useState(goals[0]?.id ?? '');
  const [viewTab, setViewTab] = useState<'list' | 'calendar' | 'stats' | 'proposals'>('list');

  const goal = goals.find((g) => g.id === selectedGoalId) ?? goals[0];
  const goalTasks = tasks.filter((t) => t.goalId === goal?.id);

  return (
    <div className="gr-v2-scroll h-full overflow-y-auto px-6 py-9 sm:px-10">
      <div className="mx-auto max-w-[760px] space-y-7">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap gap-4 text-xs">
              {goals.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setSelectedGoalId(g.id)}
                  className="transition-colors"
                  style={{
                    color: g.id === goal?.id ? 'var(--v2-accent)' : 'var(--v2-text-muted)',
                    fontWeight: g.id === goal?.id ? 500 : 400,
                  }}
                >
                  {g.title}
                </button>
              ))}
            </div>
            <h1 className="gr-v2-serif text-[26px] font-normal tracking-tight">{goal?.title}</h1>
          </div>
          {goal && (
            <button
              type="button"
              onClick={() => onDiscussGoal(goal.id)}
              className="text-xs font-medium text-[var(--v2-accent)] hover:underline"
            >
              讨论此目标 →
            </button>
          )}
        </header>

        <div className="flex items-center gap-5 border-b border-[var(--v2-border)] text-[13px]">
          {(
            [
              { id: 'list', label: '清单' },
              { id: 'calendar', label: '日历' },
              { id: 'stats', label: '复盘' },
              { id: 'proposals', label: '方案记录' },
            ] as const
          ).map((tab) => {
            const active = viewTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setViewTab(tab.id)}
                className="border-b-2 pb-2.5 transition-colors"
                style={{
                  borderColor: active ? 'var(--v2-text-primary)' : 'transparent',
                  color: active ? 'var(--v2-text-primary)' : 'var(--v2-text-muted)',
                  fontWeight: active ? 500 : 400,
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {viewTab === 'list' && (
          <div className="divide-y divide-[var(--v2-border)]">
            {goalTasks.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onSelectTask(t.id)}
                className="-mx-3 flex w-[calc(100%+1.5rem)] items-center justify-between gap-4 rounded-lg px-3 py-3.5 text-left hover:bg-[var(--v2-bg-subtle)]"
              >
                <div className="min-w-0">
                  <p className="truncate text-[14.5px] text-[var(--v2-text-primary)]">{t.title}</p>
                  <p className="gr-v2-nums mt-0.5 text-xs text-[var(--v2-text-muted)]">
                    {t.stageTitle} · {t.actualMinutes}/{t.plannedMinutes} 分钟
                  </p>
                </div>
                <span className="gr-v2-nums shrink-0 text-xs" style={{ color: STATUS_META[t.status].color }}>
                  {STATUS_META[t.status].label} · {t.dueDate.slice(5)}
                </span>
              </button>
            ))}
          </div>
        )}

        {viewTab === 'proposals' && (
          <div className="flex items-center justify-between gap-4 border-b border-[var(--v2-border)] py-4">
            <div>
              <p className="text-[14px] font-medium">rev {proposal.revision} · 第 2 周排期调整</p>
              <p className="mt-0.5 text-xs text-[var(--v2-text-secondary)]">{proposal.summary}</p>
            </div>
            <button
              type="button"
              onClick={() => onOpenProposal(proposal.id)}
              className="shrink-0 text-xs font-medium text-[var(--v2-accent)] hover:underline"
            >
              打开审阅 →
            </button>
          </div>
        )}

        {(viewTab === 'calendar' || viewTab === 'stats') && (
          <p className="py-12 text-center text-sm text-[var(--v2-text-muted)]">
            将在 Slice 4 接入 {viewTab === 'calendar' ? 'FullCalendar 7 周负载日历' : 'ECharts 6 计划与实际统计'}。
          </p>
        )}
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
    <div className="gr-v2-scroll h-full overflow-y-auto px-6 py-10 sm:px-10">
      <div className="mx-auto max-w-[600px] space-y-6">
        <h1 className="gr-v2-serif text-[28px] font-normal">设置</h1>
        <div className="flex items-center justify-between border-y border-[var(--v2-border)] py-4">
          <div>
            <p className="text-[14px] font-medium">外观主题</p>
            <p className="mt-0.5 text-xs text-[var(--v2-text-secondary)]">
              {dark ? '深色暖炭（#191816）' : '浅色暖纸（#FAF9F5）'}
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleDark}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--v2-border-strong)] px-3 py-1.5 text-xs hover:bg-[var(--v2-bg-subtle)]"
          >
            {dark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            切换
          </button>
        </div>
      </div>
    </div>
  );
}
