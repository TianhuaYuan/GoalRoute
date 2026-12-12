import { Moon, ShieldCheck, SlidersHorizontal, Sun } from 'lucide-react';
import type { TaskStatus } from '../../types';
import type { V2GoalSummary, V2ProposalItem, V2TaskItem } from '../workspace/v2DemoData';

const STATUS_META: Record<TaskStatus, { label: string; color: string; bg: string; dot: string }> = {
  TODO: {
    label: '待办',
    color: 'var(--m3-on-surface-variant)',
    bg: 'var(--m3-surface-container)',
    dot: 'var(--m3-on-surface-muted)',
  },
  IN_PROGRESS: {
    label: '进行中',
    color: 'var(--m3-on-primary-container)',
    bg: 'var(--m3-primary-container)',
    dot: 'var(--m3-primary)',
  },
  BLOCKED: {
    label: '受阻',
    color: 'var(--m3-danger)',
    bg: 'var(--m3-danger-container)',
    dot: 'var(--m3-danger)',
  },
  COMPLETED: {
    label: '已完成',
    color: 'var(--m3-success)',
    bg: 'var(--m3-success-container)',
    dot: 'var(--m3-success)',
  },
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

        {attentionTasks.length > 0 && (
          <section className="space-y-2.5">
            <h2 className="px-1 text-xs font-medium text-[var(--m3-danger)]">逾期或受阻</h2>
            <div className="space-y-2">
              {attentionTasks.map((task) => {
                const st = STATUS_META[task.status];
                const isSelected = selectedTaskId === task.id;
                return (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => onSelectTask(task.id)}
                    className="flex w-full items-center justify-between gap-4 rounded-2xl px-4 py-3.5 text-left transition-colors hover:brightness-[0.98]"
                    style={{
                      backgroundColor: isSelected ? 'var(--m3-primary-container)' : 'var(--m3-surface-low)',
                    }}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        aria-hidden="true"
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: st.dot }}
                      />
                      <div className="min-w-0">
                        <p className="truncate text-[14.5px] font-medium">{task.title}</p>
                        <p className="gr-v2-nums mt-0.5 truncate text-xs text-[var(--m3-on-surface-variant)]">
                          {goalMap.get(task.goalId)?.title} · 截止 {task.dueDate}
                        </p>
                      </div>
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
        )}

        <section className="space-y-2.5">
          <h2 className="px-1 text-xs font-medium text-[var(--m3-on-surface-variant)]">今日与近期站点</h2>
          <div className="space-y-2">
            {activeTasks.map((task) => {
              const st = STATUS_META[task.status];
              const isSelected = selectedTaskId === task.id;
              return (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => onSelectTask(task.id)}
                  className="flex w-full items-center justify-between gap-4 rounded-2xl px-4 py-3.5 text-left transition-colors hover:brightness-[0.98]"
                  style={{
                    backgroundColor: isSelected ? 'var(--m3-primary-container)' : 'var(--m3-surface-low)',
                  }}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      aria-hidden="true"
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: st.dot }}
                    />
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
      <div className="mx-auto max-w-[680px] space-y-5">
        <header className="space-y-1">
          <h1 className="text-[26px] font-medium tracking-[-0.02em]">设置</h1>
          <p className="text-xs text-[var(--m3-on-surface-variant)]">
            管理外观、周容量默认约束与 AI 路线确认护栏（Slice 5 将对接真实设置 API）。
          </p>
        </header>

        <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-[var(--m3-surface-low)] px-5 py-4">
          <div>
            <p className="text-[14.5px] font-medium">深浅色外观</p>
            <p className="mt-0.5 text-xs text-[var(--m3-on-surface-variant)]">
              {dark ? 'Google Gemini 深色（#131314）' : 'Google Material 3 浅色（#FFFFFF / #F0F4F9）'}
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleDark}
            className="inline-flex items-center gap-2 rounded-full bg-[var(--m3-primary-container)] px-4 py-2 text-xs font-medium text-[var(--m3-on-primary-container)] transition-colors hover:brightness-[0.97]"
          >
            {dark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            切换主题
          </button>
        </div>

        <div className="space-y-3 rounded-3xl bg-[var(--m3-surface-low)] px-5 py-4">
          <div className="flex items-center gap-2 text-[14.5px] font-medium">
            <SlidersHorizontal className="h-4 w-4 text-[var(--m3-primary)]" />
            <span>默认路线容量与临期窗口</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl bg-[var(--m3-bg)] px-4 py-3">
              <p className="text-xs text-[var(--m3-on-surface-variant)]">每周默认可用上限</p>
              <p className="gr-v2-nums mt-1 text-[15px] font-medium">300 分钟 / 周</p>
            </div>
            <div className="rounded-2xl bg-[var(--m3-bg)] px-4 py-3">
              <p className="text-xs text-[var(--m3-on-surface-variant)]">临期提醒窗口</p>
              <p className="gr-v2-nums mt-1 text-[15px] font-medium">提前 3 天提醒</p>
            </div>
          </div>
        </div>

        <div className="space-y-2 rounded-3xl bg-[var(--m3-surface-low)] px-5 py-4">
          <div className="flex items-center gap-2 text-[14.5px] font-medium">
            <ShieldCheck className="h-4 w-4 text-[var(--m3-success)]" />
            <span>AI 路线写入护栏（强约束）</span>
          </div>
          <p className="text-xs leading-relaxed text-[var(--m3-on-surface-variant)]">
            AI 的所有路线重排与新增站点均先以「幽灵差异预览」投影在目标路线上；未经你手动点击「确认应用到路线」，绝不修改真实计划，且永久锁定保留已完成站点与历史执行记录。
          </p>
        </div>
      </div>
    </div>
  );
}
