import { Command } from 'cmdk';
import { CalendarDays, GitBranch, LineChart, Plus, Search, Sparkles, SunMoon } from 'lucide-react';
import type { V2GoalSummary } from './v2DemoData';

interface CommandPaletteV2Props {
  open: boolean;
  goals: V2GoalSummary[];
  hasPendingProposal: boolean;
  onClose: () => void;
  onSelectGoal: (goalId: string) => void;
  onSwitchSubTab: (tab: 'graph' | 'timeline' | 'review') => void;
  onToggleTheme: () => void;
  onApplyProposal: () => void;
  onNewChat: () => void;
  /** 是否显示与规划助手对话相关的命令 */
  showChatActions?: boolean;
  /** 是否显示效能复盘命令 */
  showReview?: boolean;
}

export function CommandPaletteV2({
  open,
  goals,
  hasPendingProposal,
  onClose,
  onSelectGoal,
  onSwitchSubTab,
  onToggleTheme,
  onApplyProposal,
  onNewChat,
  showChatActions = true,
  showReview = true,
}: CommandPaletteV2Props) {
  if (!open) return null;

  const run = (fn: () => void) => {
    fn();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[14vh]">
      <button
        type="button"
        aria-label="关闭命令面板"
        onClick={onClose}
        className="fixed inset-0 bg-[var(--gr-overlay)]"
      />
      <Command
        label="全局命令面板"
        className="relative z-10 w-full max-w-[540px] overflow-hidden rounded-[var(--gr-r-2xl)] border border-[var(--gr-border-strong)] bg-[var(--gr-surface)] text-[var(--gr-text)] shadow-[var(--gr-shadow-popover)]"
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--gr-border)] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-[var(--gr-text-muted)]" />
          <Command.Input
            autoFocus
            placeholder="搜索目标、切换视图或执行快捷命令…"
            className="w-full bg-transparent text-[14px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] outline-none"
          />
          <kbd className="gr-v2-mono rounded-[var(--gr-r-xs)] bg-[var(--gr-surface-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--gr-text-muted)]">
            ESC
          </kbd>
        </div>

        <Command.List className="gr-v2-scroll max-h-[320px] overflow-y-auto p-2 text-[13px]">
          <Command.Empty className="py-8 text-center text-xs text-[var(--gr-text-muted)]">
            没有找到匹配的命令
          </Command.Empty>

          <Command.Group heading="快捷操作" className="px-2 py-1 text-[11px] font-medium text-[var(--gr-text-muted)]">
            {hasPendingProposal && (
              <Command.Item
                onSelect={() => run(onApplyProposal)}
                className="mt-1 flex cursor-pointer items-center gap-2.5 rounded-[var(--gr-r-md)] px-3 py-2 text-[var(--gr-text)] aria-selected:bg-[var(--gr-accent-soft)] aria-selected:text-[var(--gr-accent-ink)]"
              >
                <Sparkles className="h-4 w-4 text-[var(--gr-accent)]" />
                <span>应用当前路线调整建议</span>
              </Command.Item>
            )}
            {showChatActions && (
              <Command.Item
                onSelect={() => run(onNewChat)}
                className="mt-1 flex cursor-pointer items-center gap-2.5 rounded-[var(--gr-r-md)] px-3 py-2 text-[var(--gr-text)] aria-selected:bg-[var(--gr-accent-soft)] aria-selected:text-[var(--gr-accent-ink)]"
              >
                <Plus className="h-4 w-4 text-[var(--gr-accent)]" />
                <span>新建规划对话</span>
              </Command.Item>
            )}
            <Command.Item
              onSelect={() => run(onToggleTheme)}
              className="mt-1 flex cursor-pointer items-center gap-2.5 rounded-[var(--gr-r-md)] px-3 py-2 text-[var(--gr-text)] aria-selected:bg-[var(--gr-accent-soft)] aria-selected:text-[var(--gr-accent-ink)]"
            >
              <SunMoon className="h-4 w-4 text-[var(--gr-accent)]" />
              <span>切换浅色 / 深色主题</span>
            </Command.Item>
          </Command.Group>

          <Command.Group heading="切换工作台视图" className="mt-2 px-2 py-1 text-[11px] font-medium text-[var(--gr-text-muted)]">
            <Command.Item
              onSelect={() => run(() => onSwitchSubTab('graph'))}
              className="mt-1 flex cursor-pointer items-center gap-2.5 rounded-[var(--gr-r-md)] px-3 py-2 text-[var(--gr-text)] aria-selected:bg-[var(--gr-accent-soft)]"
            >
              <GitBranch className="h-4 w-4 text-[var(--gr-accent)]" />
              <span>路线星图</span>
            </Command.Item>
            <Command.Item
              onSelect={() => run(() => onSwitchSubTab('timeline'))}
              className="mt-1 flex cursor-pointer items-center gap-2.5 rounded-[var(--gr-r-md)] px-3 py-2 text-[var(--gr-text)] aria-selected:bg-[var(--gr-accent-soft)]"
            >
              <CalendarDays className="h-4 w-4 text-[var(--gr-accent)]" />
              <span>排期时间轴</span>
            </Command.Item>
            {showReview && (
              <Command.Item
                onSelect={() => run(() => onSwitchSubTab('review'))}
                className="mt-1 flex cursor-pointer items-center gap-2.5 rounded-[var(--gr-r-md)] px-3 py-2 text-[var(--gr-text)] aria-selected:bg-[var(--gr-accent-soft)]"
              >
                <LineChart className="h-4 w-4 text-[var(--gr-accent)]" />
                <span>效能复盘</span>
              </Command.Item>
            )}
          </Command.Group>

          <Command.Group heading="切换目标" className="mt-2 px-2 py-1 text-[11px] font-medium text-[var(--gr-text-muted)]">
            {goals.map((g) => (
              <Command.Item
                key={g.id}
                onSelect={() => run(() => onSelectGoal(g.id))}
                className="mt-1 flex cursor-pointer items-center justify-between gap-2 rounded-[var(--gr-r-md)] px-3 py-2 text-[var(--gr-text)] aria-selected:bg-[var(--gr-accent-soft)]"
              >
                <span className="truncate">{g.title}</span>
                <span className="text-[11px] text-[var(--gr-text-muted)]">{g.category}</span>
              </Command.Item>
            ))}
          </Command.Group>
        </Command.List>
      </Command>
    </div>
  );
}
