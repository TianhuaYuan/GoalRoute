import dayjs from 'dayjs';
import { Check, Monitor, Moon, ShieldCheck, SlidersHorizontal, Sun } from 'lucide-react';
import { useThemeMode, type ThemePreference } from '../../theme';
import type { TaskStatus } from '../../types';
import type { V2GoalSummary, V2ProposalItem, V2TaskItem } from '../workspace/demoData';
import { ModelSettingsPanel } from '../settings/ModelSettingsPanel';
import { PortabilityCenterPanel } from '../portability-guide';

const WEEKDAYS_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

function formatTodayZh(): string {
  const now = dayjs();
  return `${now.format('YYYY年M月D日')} · ${WEEKDAYS_ZH[now.day()]}`;
}

const STATUS_META: Record<TaskStatus, { label: string; color: string; bg: string; dot: string }> = {
  TODO: {
    label: '待办',
    color: 'var(--gr-text-secondary)',
    bg: 'var(--bg-elevated)',
    dot: 'var(--gr-text-muted)',
  },
  IN_PROGRESS: {
    label: '进行中',
    color: 'var(--gr-accent-text)',
    bg: 'var(--gr-accent-soft)',
    dot: 'var(--gr-accent)',
  },
  BLOCKED: {
    label: '受阻',
    color: 'var(--gr-danger)',
    bg: 'var(--gr-danger-soft)',
    dot: 'var(--gr-danger)',
  },
  COMPLETED: {
    label: '已完成',
    color: 'var(--gr-success)',
    bg: 'var(--gr-success-soft)',
    dot: 'var(--gr-success)',
  },
};

function formatShortDate(iso: string) {
  return iso.slice(5).replace('-', '/');
}

interface TodayFocusViewProps {
  tasks: V2TaskItem[];
  goals: V2GoalSummary[];
  proposal: V2ProposalItem;
  selectedTaskId: string | null;
  onSelectTask: (taskId: string) => void;
  onToggleComplete: (taskId: string) => void;
  onOpenRouteProposal: () => void;
}

export function TodayFocusView({
  tasks,
  goals,
  proposal,
  selectedTaskId,
  onSelectTask,
  onToggleComplete,
  onOpenRouteProposal,
}: TodayFocusViewProps) {
  const goalMap = new Map(goals.map((g) => [g.id, g]));
  const attentionTasks = tasks.filter((t) => t.status === 'BLOCKED' || t.dueBadge === 'overdue');
  const activeTasks = tasks.filter((t) => t.status !== 'COMPLETED' && !attentionTasks.includes(t));

  const renderTaskRow = (task: V2TaskItem, showStatus: boolean) => {
    const st = STATUS_META[task.status];
    const isSelected = selectedTaskId === task.id;
    const isCompleted = task.status === 'COMPLETED';
    const isOverdue = task.dueBadge === 'overdue' && !isCompleted;
    return (
      <div
        key={task.id}
        onClick={() => onSelectTask(task.id)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectTask(task.id);
          }
        }}
        className="gr-surface-card flex w-full cursor-pointer items-center justify-between gap-4 rounded-[var(--gr-r-card)] px-5 py-4 text-left"
        style={{
          borderColor: isSelected ? 'var(--gr-accent-border)' : undefined,
        }}
      >
        <div className="flex min-w-0 items-start gap-3">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleComplete(task.id);
            }}
            aria-label={isCompleted ? `标记「${task.title}」为未完成` : `标记「${task.title}」为已完成`}
            className="mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full transition-colors"
            style={{
              backgroundColor: isCompleted ? 'var(--gr-success)' : 'transparent',
              border: `1.5px solid ${st.dot}`,
              color: '#FFFFFF',
            }}
          >
            {isCompleted && <Check className="h-3 w-3 stroke-[3]" />}
          </button>
          <div className="min-w-0">
            <p className="text-[14.5px] font-medium leading-snug text-[var(--gr-text)]">{task.title}</p>
            <p className="gr-v2-nums mt-1 text-[13px] text-[var(--gr-text-muted)]">
              {goalMap.get(task.goalId)?.title} · {formatShortDate(task.dueDate)} 截止 · {task.plannedMinutes} 分钟
            </p>
          </div>
        </div>
        <span
          className="gr-v2-nums shrink-0 rounded-[6px] px-2.5 py-0.5 text-[13px] font-medium"
          style={{
            color: isOverdue ? 'var(--gr-danger)' : st.color,
            backgroundColor: isOverdue ? 'var(--gr-danger-soft)' : st.bg,
          }}
        >
          {isOverdue ? '逾期' : showStatus ? st.label : formatShortDate(task.dueDate)}
        </span>
      </div>
    );
  };

  return (
    <div className="gr-v2-scroll gr-director-pad h-full overflow-y-auto px-5 py-8 sm:px-10">
      <div className="mx-auto max-w-[820px] space-y-7">
        <header className="space-y-1.5">
          <p className="gr-v2-nums text-[13px] text-[var(--gr-text-muted)]">{formatTodayZh()}</p>
          <h1 className="text-[28px] font-[650] leading-[1.2] tracking-[-0.025em] text-[var(--gr-text)]">
            今日聚焦
          </h1>
          <div className="flex flex-wrap items-center gap-3 pt-1 text-[14px] text-[var(--gr-text-secondary)]">
            <span className="gr-v2-nums">
              {attentionTasks.length} 项需处理 · {activeTasks.length} 项推进中
            </span>
            {proposal.status === 'PENDING_REVIEW' && (
              <button
                type="button"
                onClick={onOpenRouteProposal}
                className="rounded-[var(--gr-r-control)] border border-[var(--gr-accent-border)] bg-[var(--gr-accent-soft)] px-3 py-1 text-[13px] font-medium text-[var(--gr-accent-text)] hover:border-[var(--gr-accent)]"
              >
                有 1 份排期调整建议待确认
              </button>
            )}
          </div>
        </header>

        {attentionTasks.length > 0 && (
          <section className="space-y-3">
            <h2 className="px-1 text-[14px] font-semibold text-[var(--gr-danger)]">逾期或受阻</h2>
            <div className="space-y-2.5">{attentionTasks.map((t) => renderTaskRow(t, true))}</div>
          </section>
        )}

        <section className="space-y-3">
          <h2 className="px-1 text-[14px] font-semibold text-[var(--gr-text-secondary)]">今日与近期任务</h2>
          <div className="space-y-2.5">{activeTasks.map((t) => renderTaskRow(t, false))}</div>
        </section>
      </div>
    </div>
  );
}

const THEME_MODES: Array<{
  id: ThemePreference;
  label: string;
  desc: string;
  icon: typeof Sun;
}> = [
  { id: 'dark', label: '午夜深色（默认）', desc: '深蓝夜色分层与暖金焦点，专注长时工作', icon: Moon },
  { id: 'light', label: '暖瓷浅色', desc: '柔暖宣纸底色与陶土强调，日间清晰通透', icon: Sun },
  { id: 'system', label: '跟随系统', desc: '自动匹配操作系统深浅色外观偏好', icon: Monitor },
];

export interface SettingsViewProps {
  onReplayOnboarding?: () => void;
  onOpenShortcuts?: () => void;
  onDataMutated?: () => void;
}

export function SettingsView({
  onReplayOnboarding,
  onOpenShortcuts,
  onDataMutated,
}: SettingsViewProps = {}) {
  const { preference, setPreference } = useThemeMode();

  return (
    <div className="gr-v2-scroll gr-director-pad h-full overflow-y-auto px-5 py-8 sm:px-10">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="space-y-1.5">
          <h1 className="text-[28px] font-[650] leading-[1.2] tracking-[-0.025em] text-[var(--gr-text)]">
            模型与设置
          </h1>
          <p className="text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)]">
            管理外观主题、大模型连接预设、默认周预算与排期保护规则。
          </p>
        </header>

        <section className="gr-surface-card space-y-4 rounded-[var(--gr-r-card)] p-5 sm:p-6">
          <div>
            <p className="text-[16px] font-semibold text-[var(--gr-text)]">外观主题</p>
            <p className="mt-1 text-[13px] text-[var(--gr-text-muted)]">
              当前模式：{THEME_MODES.find((item) => item.id === preference)?.label ?? '跟随系统'}
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {THEME_MODES.map((item) => {
              const active = preference === item.id;
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setPreference(item.id)}
                  className="flex items-start gap-3 rounded-[var(--gr-r-control)] border p-3.5 text-left transition-colors duration-[var(--gr-duration-fast)] ease-[var(--gr-ease-breath)]"
                  style={{
                    backgroundColor: active ? 'var(--gr-nav-active)' : 'var(--bg-elevated)',
                    borderColor: active ? 'var(--gr-accent-border)' : 'var(--gr-border)',
                  }}
                >
                  <Icon
                    className="mt-0.5 h-4 w-4 shrink-0"
                    style={{ color: active ? 'var(--gr-accent-text)' : 'var(--gr-text-secondary)' }}
                    strokeWidth={1.5}
                  />
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold text-[var(--gr-text)]">{item.label}</p>
                    <p className="mt-1 text-[13px] leading-[1.5] text-[var(--gr-text-secondary)]">
                      {item.desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <ModelSettingsPanel />

        <PortabilityCenterPanel
          onReplayOnboarding={onReplayOnboarding}
          onOpenShortcuts={onOpenShortcuts}
          onDataMutated={() => onDataMutated?.()}
        />

        <section className="gr-surface-card divide-y divide-[var(--gr-border)] rounded-[var(--gr-r-card)] px-5 sm:px-6">
          <div className="flex items-center justify-between gap-4 py-4">
            <div className="flex items-center gap-2 text-[14.5px] font-medium text-[var(--gr-text)]">
              <SlidersHorizontal className="h-4 w-4 text-[var(--gr-text-secondary)]" strokeWidth={1.5} />
              <span>每周默认可用上限</span>
            </div>
            <span className="gr-v2-nums text-[14.5px] font-semibold text-[var(--gr-text)]">
              300 分钟 / 周
            </span>
          </div>
          <div className="flex items-center justify-between gap-4 py-4">
            <span className="text-[14.5px] font-medium text-[var(--gr-text)]">临期提醒窗口</span>
            <span className="gr-v2-nums text-[14.5px] font-semibold text-[var(--gr-text)]">
              提前 3 天提醒
            </span>
          </div>
        </section>

        <section className="gr-surface-card space-y-2.5 rounded-[var(--gr-r-card)] p-5 sm:p-6">
          <div className="flex items-center gap-2 text-[16px] font-semibold text-[var(--gr-text)]">
            <ShieldCheck className="h-4 w-4 text-[var(--gr-success)]" strokeWidth={1.5} />
            <span>排期保护规则</span>
          </div>
          <p className="text-[14px] leading-[1.65] text-[var(--gr-text-secondary)]">
            所有排期调整与新增任务均先生成变更预览；未经你明确确认应用，绝不会改动当前计划，且永久保留已完成任务与历史执行记录。
          </p>
        </section>
      </div>
    </div>
  );
}
