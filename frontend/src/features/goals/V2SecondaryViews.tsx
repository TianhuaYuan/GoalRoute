import { Check, ShieldCheck, SlidersHorizontal } from 'lucide-react';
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
        className="gr-v2-card flex w-full cursor-pointer items-center justify-between gap-4 rounded-2xl px-5 py-3.5 text-left"
        style={{
          borderColor: isSelected ? 'var(--m3-primary)' : undefined,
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
            className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition-colors"
            style={{
              backgroundColor: isCompleted ? 'var(--m3-success)' : 'transparent',
              border: `1.5px solid ${st.dot}`,
              color: '#ffffff',
            }}
          >
            {isCompleted && <Check className="h-2.5 w-2.5 stroke-[3]" />}
          </button>
          <div className="min-w-0">
            <p className="text-[14px] font-medium leading-snug text-[var(--m3-on-surface)]">{task.title}</p>
            <p className="gr-v2-nums mt-0.5 text-xs text-[var(--m3-on-surface-muted)]">
              {goalMap.get(task.goalId)?.title} · {formatShortDate(task.dueDate)} 截止 · {task.plannedMinutes} 分钟
            </p>
          </div>
        </div>
        <span
          className="gr-v2-nums shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium"
          style={{ color: st.color, backgroundColor: st.bg }}
        >
          {showStatus ? st.label : formatShortDate(task.dueDate)}
        </span>
      </div>
    );
  };

  return (
    <div className="gr-v2-scroll h-full overflow-y-auto px-5 py-8 sm:px-10">
      <div className="mx-auto max-w-[800px] space-y-7">
        <header className="space-y-1.5">
          <p className="gr-v2-nums text-xs text-[var(--m3-on-surface-muted)]">2026年12月12日 · 周六</p>
          <h1 className="text-[26px] font-semibold tracking-[-0.02em]">今天</h1>
          <div className="flex flex-wrap items-center gap-3 pt-1 text-[13px] text-[var(--m3-on-surface-variant)]">
            <span className="gr-v2-nums">
              {attentionTasks.length} 项需处理 · {activeTasks.length} 项推进中
            </span>
            {proposal.status === 'PENDING_REVIEW' && (
              <button
                type="button"
                onClick={onOpenRouteProposal}
                className="rounded-full bg-[var(--m3-primary-container)] px-3 py-1 text-xs font-medium text-[var(--m3-on-primary-container)]"
              >
                有 1 份排期调整建议待确认
              </button>
            )}
          </div>
        </header>

        {attentionTasks.length > 0 && (
          <section className="space-y-2.5">
            <h2 className="px-1 text-xs font-medium text-[var(--m3-danger)]">逾期或受阻</h2>
            <div className="space-y-2">{attentionTasks.map((t) => renderTaskRow(t, true))}</div>
          </section>
        )}

        <section className="space-y-2.5">
          <h2 className="px-1 text-xs font-medium text-[var(--m3-on-surface-variant)]">今日与近期任务</h2>
          <div className="space-y-2">{activeTasks.map((t) => renderTaskRow(t, false))}</div>
        </section>
      </div>
    </div>
  );
}

interface SettingsV2ViewProps {
  skin: 'aurora' | 'cyber' | 'blueprint' | 'frost';
  onSelectSkin: (skin: 'aurora' | 'cyber' | 'blueprint' | 'frost') => void;
}

const SETTINGS_SKINS: Array<{
  id: 'aurora' | 'cyber' | 'blueprint' | 'frost';
  label: string;
  desc: string;
  dot: string;
}> = [
  { id: 'aurora', label: '深空极光', desc: '深蓝极光玻璃态', dot: '#3b82f6' },
  { id: 'cyber', label: '赛博量子', desc: '紫粉霓虹空间光感', dot: '#a855f7' },
  { id: 'blueprint', label: '工程蓝图', desc: 'CAD 精密网格制图', dot: '#38bdf8' },
  { id: 'frost', label: '晶透极昼', desc: '高透亮色玻璃', dot: '#e2e8f0' },
];

export function SettingsV2View({ skin, onSelectSkin }: SettingsV2ViewProps) {
  return (
    <div className="gr-v2-scroll h-full overflow-y-auto px-5 py-8 sm:px-10">
      <div className="mx-auto max-w-[680px] space-y-5">
        <header className="space-y-1">
          <h1 className="text-[24px] font-semibold tracking-[-0.02em]">设置</h1>
          <p className="text-xs text-[var(--m3-on-surface-muted)]">管理视觉皮肤主题、每周时间预算与规划保护规则。</p>
        </header>

        <div className="gr-v2-card space-y-3 rounded-2xl px-5 py-4">
          <div>
            <p className="text-[14.5px] font-medium">视觉皮肤引擎（4 套预设）</p>
            <p className="mt-0.5 text-xs text-[var(--m3-on-surface-muted)]">
              当前皮肤：{SETTINGS_SKINS.find((s) => s.id === skin)?.label ?? '深空极光'}
            </p>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {SETTINGS_SKINS.map((item) => {
              const active = skin === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectSkin(item.id)}
                  className="flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-left transition-all"
                  style={{
                    backgroundColor: active ? 'var(--m3-primary-container)' : 'var(--m3-sidebar)',
                    border: active ? '1px solid var(--m3-primary)' : '1px solid var(--m3-hairline)',
                  }}
                >
                  <span className="h-4 w-4 shrink-0 rounded-full" style={{ backgroundColor: item.dot }} />
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-[var(--m3-on-surface)]">{item.label}</p>
                    <p className="text-[11px] text-[var(--m3-on-surface-muted)]">{item.desc}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="gr-v2-card space-y-3 rounded-2xl px-5 py-4">
          <div className="flex items-center gap-2 text-[14.5px] font-medium">
            <SlidersHorizontal className="h-4 w-4 text-[var(--m3-primary)]" />
            <span>默认周预算与临期提醒</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-[var(--m3-sidebar)] px-4 py-3" style={{ border: '1px solid var(--m3-hairline)' }}>
              <p className="text-xs text-[var(--m3-on-surface-muted)]">每周默认可用上限</p>
              <p className="gr-v2-nums mt-1 text-[14.5px] font-semibold">300 分钟 / 周</p>
            </div>
            <div className="rounded-xl bg-[var(--m3-sidebar)] px-4 py-3" style={{ border: '1px solid var(--m3-hairline)' }}>
              <p className="text-xs text-[var(--m3-on-surface-muted)]">临期提醒窗口</p>
              <p className="gr-v2-nums mt-1 text-[14.5px] font-semibold">提前 3 天提醒</p>
            </div>
          </div>
        </div>

        <div className="gr-v2-card space-y-2 rounded-2xl px-5 py-4">
          <div className="flex items-center gap-2 text-[14.5px] font-medium">
            <ShieldCheck className="h-4 w-4 text-[var(--m3-success)]" />
            <span>排期保护规则</span>
          </div>
          <p className="text-xs leading-relaxed text-[var(--m3-on-surface-variant)]">
            助手的所有排期调整与新增任务均先在时间轴上生成变更预览；未经你点击「应用变更」，不会改动当前计划，且永久保留已完成任务与历史执行记录。
          </p>
        </div>
      </div>
    </div>
  );
}
