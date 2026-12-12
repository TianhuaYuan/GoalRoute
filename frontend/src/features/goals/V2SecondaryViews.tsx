import { useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Circle,
  Clock,
  FileDiff,
  LayoutList,
  MessageSquare,
  Moon,
  Sun,
} from 'lucide-react';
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
    <div className="gr-v2-scroll h-full overflow-y-auto px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-[780px] space-y-8">
        <header>
          <p className="text-xs font-medium text-[var(--v2-text-muted)]">2026 年 12 月 12 日 · 今日焦点</p>
          <h1 className="gr-v2-serif mt-1.5 text-3xl font-normal tracking-tight">下午好，把最关键的一步先推进</h1>
          <p className="gr-v2-nums mt-2 text-[14px] text-[var(--v2-text-secondary)]">
            {attentionTasks.length} 项需优先处理 · {activeTasks.length} 项进行中/待办 ·{' '}
            {proposal.status === 'PENDING_REVIEW' ? '1 份待审方案' : '当前无待审方案'}
          </p>
        </header>

        {proposal.status === 'PENDING_REVIEW' && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--v2-accent)]/30 bg-[var(--v2-accent-soft)] px-4 py-3">
            <div className="flex items-center gap-2.5 text-[13px]">
              <FileDiff className="h-4 w-4 shrink-0 text-[var(--v2-accent)]" />
              <span>
                有 1 份待审排期调整方案（<span className="gr-v2-nums">{proposal.diffs.length}</span> 项变更）尚未确认
              </span>
            </div>
            <button
              type="button"
              onClick={() => onOpenProposal(proposal.id)}
              className="rounded-xl bg-[var(--v2-accent)] px-3 py-1.5 text-xs font-medium text-[var(--v2-accent-fg)] hover:bg-[var(--v2-accent-hover)]"
            >
              打开右侧审阅
            </button>
          </div>
        )}

        <section className="space-y-2">
          <h2 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--v2-danger)]">
            <AlertCircle className="h-3.5 w-3.5" />
            优先处理（逾期或受阻）
          </h2>
          <div className="divide-y divide-[var(--v2-border)] rounded-2xl border border-[var(--v2-border)] bg-[var(--v2-bg-surface)]">
            {attentionTasks.map((task) => (
              <button
                key={task.id}
                type="button"
                onClick={() => onSelectTask(task.id)}
                className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[var(--v2-bg-canvas)]"
              >
                <div className="min-w-0">
                  <p className="truncate text-[14px] font-medium text-[var(--v2-text-primary)]">{task.title}</p>
                  <p className="mt-0.5 truncate text-xs text-[var(--v2-text-secondary)]">
                    {goalMap.get(task.goalId)?.title} · 截止 {task.dueDate}
                  </p>
                </div>
                <span className="gr-v2-nums shrink-0 rounded-md bg-[var(--v2-danger-soft)] px-2 py-0.5 text-xs font-medium text-[var(--v2-danger)]">
                  {STATUS_META[task.status].label}
                </span>
              </button>
            ))}
          </div>
        </section>

        <section className="space-y-2">
          <h2 className="text-xs font-semibold text-[var(--v2-text-secondary)]">今日与近期推进（点击任意任务右侧 3 秒打卡）</h2>
          <div className="divide-y divide-[var(--v2-border)] rounded-2xl border border-[var(--v2-border)] bg-[var(--v2-bg-surface)]">
            {activeTasks.map((task) => (
              <button
                key={task.id}
                type="button"
                onClick={() => onSelectTask(task.id)}
                className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[var(--v2-bg-canvas)]"
              >
                <div className="flex min-w-0 items-center gap-3">
                  {task.status === 'COMPLETED' ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--v2-success)]" />
                  ) : (
                    <Circle className="h-4 w-4 shrink-0" style={{ color: STATUS_META[task.status].color }} />
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-[14px] font-medium text-[var(--v2-text-primary)]">{task.title}</p>
                    <p className="mt-0.5 truncate text-xs text-[var(--v2-text-secondary)]">
                      {goalMap.get(task.goalId)?.title} · 预计 {task.plannedMinutes} 分钟
                    </p>
                  </div>
                </div>
                <span className="gr-v2-nums shrink-0 text-xs text-[var(--v2-text-secondary)]">{task.dueDate}</span>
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
    <div className="gr-v2-scroll h-full overflow-y-auto px-4 py-7 sm:px-8">
      <div className="mx-auto max-w-[880px] space-y-6">
        {/* Goal selector pills */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {goals.map((g) => {
              const active = g.id === goal?.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setSelectedGoalId(g.id)}
                  className="rounded-xl border px-3.5 py-2 text-[13px] font-medium transition-colors"
                  style={{
                    borderColor: active ? 'var(--v2-accent)' : 'var(--v2-border)',
                    backgroundColor: active ? 'var(--v2-bg-surface)' : 'transparent',
                    color: active ? 'var(--v2-text-primary)' : 'var(--v2-text-secondary)',
                  }}
                >
                  {g.title}
                </button>
              );
            })}
          </div>
          {goal && (
            <button
              type="button"
              onClick={() => onDiscussGoal(goal.id)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--v2-accent)] px-3.5 py-2 text-xs font-medium text-[var(--v2-accent-fg)] hover:bg-[var(--v2-accent-hover)]"
            >
              <MessageSquare className="h-3.5 w-3.5" />
              讨论此目标
            </button>
          )}
        </div>

        {/* Focused 4-Tab Bar (replaces legacy 8-tab sprawl) */}
        <div className="flex flex-wrap items-center gap-1 border-b border-[var(--v2-border)] pb-2">
          {(
            [
              { id: 'list', label: '清单 / 看板', icon: LayoutList },
              { id: 'calendar', label: '周日历', icon: Calendar },
              { id: 'stats', label: '复盘进度', icon: Clock },
              { id: 'proposals', label: '方案记录', icon: FileDiff },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = viewTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setViewTab(tab.id)}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors"
                style={{
                  backgroundColor: active ? 'var(--v2-bg-subtle)' : 'transparent',
                  color: active ? 'var(--v2-text-primary)' : 'var(--v2-text-secondary)',
                }}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {viewTab === 'list' && (
          <div className="divide-y divide-[var(--v2-border)] rounded-2xl border border-[var(--v2-border)] bg-[var(--v2-bg-surface)]">
            {goalTasks.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onSelectTask(t.id)}
                className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-[var(--v2-bg-canvas)]"
              >
                <div className="min-w-0">
                  <p className="truncate text-[14px] font-medium">{t.title}</p>
                  <p className="mt-0.5 text-xs text-[var(--v2-text-secondary)]">
                    {t.stageTitle} · 已投 {t.actualMinutes} / 预计 {t.plannedMinutes} 分
                  </p>
                </div>
                <span className="gr-v2-nums shrink-0 text-xs font-medium" style={{ color: STATUS_META[t.status].color }}>
                  {STATUS_META[t.status].label} · {t.dueDate}
                </span>
              </button>
            ))}
          </div>
        )}

        {viewTab === 'proposals' && (
          <div className="rounded-2xl border border-[var(--v2-border)] bg-[var(--v2-bg-surface)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[14px] font-semibold">rev {proposal.revision} · 第 2 周排期调整方案</p>
                <p className="mt-1 text-xs text-[var(--v2-text-secondary)]">{proposal.summary}</p>
              </div>
              <button
                type="button"
                onClick={() => onOpenProposal(proposal.id)}
                className="rounded-xl bg-[var(--v2-accent)] px-3.5 py-2 text-xs font-medium text-[var(--v2-accent-fg)]"
              >
                在右侧画布查看
              </button>
            </div>
          </div>
        )}

        {(viewTab === 'calendar' || viewTab === 'stats') && (
          <div className="rounded-2xl border border-dashed border-[var(--v2-border-strong)] bg-[var(--v2-bg-surface)] p-8 text-center text-sm text-[var(--v2-text-secondary)]">
            Slice 4 将在此视图内原生接入 {viewTab === 'calendar' ? 'FullCalendar 7 周负载投影' : 'ECharts 6 计划与实际复盘图表'}，复用同一份 TanStack Query 缓存。
          </div>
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
    <div className="gr-v2-scroll h-full overflow-y-auto px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-[640px] space-y-6">
        <header>
          <h1 className="gr-v2-serif text-2xl font-normal">模型与界面偏好</h1>
          <p className="mt-1 text-xs text-[var(--v2-text-secondary)]">
            Slice 5 接入真实 `/api/v1/settings/model` 与 `/api/v1/assistant/preferences`。
          </p>
        </header>

        <div className="flex items-center justify-between rounded-2xl border border-[var(--v2-border)] bg-[var(--v2-bg-surface)] p-4">
          <div>
            <p className="text-[14px] font-medium">暖纸深浅色主题</p>
            <p className="text-xs text-[var(--v2-text-secondary)]">
              当前：{dark ? '暖炭深色（#1A1917）' : 'Claude 经典暖纸浅色（#FAF9F5）'}
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleDark}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--v2-border-strong)] px-3.5 py-2 text-xs font-medium hover:bg-[var(--v2-bg-subtle)]"
          >
            {dark ? <Sun className="h-4 w-4 text-[var(--v2-accent)]" /> : <Moon className="h-4 w-4 text-[var(--v2-accent)]" />}
            切换为{dark ? '浅色' : '深色'}
          </button>
        </div>
      </div>
    </div>
  );
}
