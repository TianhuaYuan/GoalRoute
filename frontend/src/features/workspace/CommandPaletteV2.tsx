import { Command } from 'cmdk';
import { CalendarDays, GitBranch, LineChart, Palette, Plus, Search, Sparkles } from 'lucide-react';
import type { V2GoalSummary } from './v2DemoData';

export type V2SkinId = 'aurora' | 'cyber' | 'blueprint' | 'frost';

interface CommandPaletteV2Props {
  open: boolean;
  goals: V2GoalSummary[];
  hasPendingProposal: boolean;
  onClose: () => void;
  onSelectGoal: (goalId: string) => void;
  onSwitchSubTab: (tab: 'graph' | 'timeline' | 'review') => void;
  onSelectSkin: (skin: V2SkinId) => void;
  onApplyProposal: () => void;
  onNewChat: () => void;
  /** 是否显示与规划助手对话相关的命令 */
  showChatActions?: boolean;
  /** 是否显示效能复盘命令 */
  showReview?: boolean;
}

const PALETTE_SKINS: Array<{ id: V2SkinId; label: string; dot: string }> = [
  { id: 'aurora', label: '深空极光', dot: '#3b82f6' },
  { id: 'cyber', label: '赛博量子', dot: '#a855f7' },
  { id: 'blueprint', label: '工程蓝图', dot: '#38bdf8' },
  { id: 'frost', label: '晶透极昼', dot: '#e2e8f0' },
];

export function CommandPaletteV2({
  open,
  goals,
  hasPendingProposal,
  onClose,
  onSelectGoal,
  onSwitchSubTab,
  onSelectSkin,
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
        className="fixed inset-0 bg-black/45 backdrop-blur-xs"
      />
      <Command
        label="全局命令面板"
        className="relative z-10 w-full max-w-[540px] overflow-hidden rounded-2xl bg-[var(--m3-card)] text-[var(--m3-on-surface)] backdrop-blur-2xl"
        style={{ border: '1px solid var(--m3-hairline-strong)', boxShadow: 'var(--m3-shadow-float)' }}
      >
        <div
          className="flex items-center gap-2.5 px-4 py-3"
          style={{ borderBottom: '1px solid var(--m3-hairline)' }}
        >
          <Search className="h-4 w-4 shrink-0 text-[var(--m3-on-surface-muted)]" />
          <Command.Input
            autoFocus
            placeholder="搜索目标、切换视图或执行快捷命令…"
            className="w-full bg-transparent text-[14px] text-[var(--m3-on-surface)] placeholder:text-[var(--m3-on-surface-muted)] outline-none"
          />
          <kbd className="gr-v2-mono rounded bg-[var(--m3-surface-low)] px-1.5 py-0.5 text-[10px] text-[var(--m3-on-surface-muted)]">
            ESC
          </kbd>
        </div>

        <Command.List className="gr-v2-scroll max-h-[320px] overflow-y-auto p-2 text-[13px]">
          <Command.Empty className="py-8 text-center text-xs text-[var(--m3-on-surface-muted)]">
            没有找到匹配的命令
          </Command.Empty>

          <Command.Group heading="快捷操作" className="px-2 py-1 text-[11px] font-medium text-[var(--m3-on-surface-muted)]">
            {hasPendingProposal && (
              <Command.Item
                onSelect={() => run(onApplyProposal)}
                className="mt-1 flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-[var(--m3-on-surface)] aria-selected:bg-[var(--m3-primary-container)] aria-selected:text-[var(--m3-on-primary-container)]"
              >
                <Sparkles className="h-4 w-4 text-[var(--m3-primary)]" />
                <span>应用当前 AI 路线调整建议</span>
              </Command.Item>
            )}
            {showChatActions && (
              <Command.Item
                onSelect={() => run(onNewChat)}
                className="mt-1 flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-[var(--m3-on-surface)] aria-selected:bg-[var(--m3-primary-container)] aria-selected:text-[var(--m3-on-primary-container)]"
              >
                <Plus className="h-4 w-4 text-[var(--m3-primary)]" />
                <span>新建 AI 规划对话</span>
              </Command.Item>
            )}
            {PALETTE_SKINS.map((s) => (
              <Command.Item
                key={s.id}
                onSelect={() => run(() => onSelectSkin(s.id))}
                className="mt-1 flex cursor-pointer items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-[var(--m3-on-surface)] aria-selected:bg-[var(--m3-primary-container)] aria-selected:text-[var(--m3-on-primary-container)]"
              >
                <span className="flex items-center gap-2.5">
                  <Palette className="h-4 w-4 text-[var(--m3-primary)]" />
                  <span>切换皮肤：{s.label}</span>
                </span>
                <span className="h-3 w-3 rounded-full" style={{ backgroundColor: s.dot }} />
              </Command.Item>
            ))}
          </Command.Group>

          <Command.Group heading="切换工作台视图" className="mt-2 px-2 py-1 text-[11px] font-medium text-[var(--m3-on-surface-muted)]">
            <Command.Item
              onSelect={() => run(() => onSwitchSubTab('graph'))}
              className="mt-1 flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-[var(--m3-on-surface)] aria-selected:bg-[var(--m3-primary-container)]"
            >
              <GitBranch className="h-4 w-4 text-[var(--m3-primary)]" />
              <span>路线星图（React Flow）</span>
            </Command.Item>
            <Command.Item
              onSelect={() => run(() => onSwitchSubTab('timeline'))}
              className="mt-1 flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-[var(--m3-on-surface)] aria-selected:bg-[var(--m3-primary-container)]"
            >
              <CalendarDays className="h-4 w-4 text-[var(--m3-primary)]" />
              <span>排期时间轴</span>
            </Command.Item>
            {showReview && (
              <Command.Item
                onSelect={() => run(() => onSwitchSubTab('review'))}
                className="mt-1 flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-[var(--m3-on-surface)] aria-selected:bg-[var(--m3-primary-container)]"
              >
                <LineChart className="h-4 w-4 text-[var(--m3-primary)]" />
                <span>效能复盘（ECharts 6）</span>
              </Command.Item>
            )}
          </Command.Group>

          <Command.Group heading="切换目标" className="mt-2 px-2 py-1 text-[11px] font-medium text-[var(--m3-on-surface-muted)]">
            {goals.map((g) => (
              <Command.Item
                key={g.id}
                onSelect={() => run(() => onSelectGoal(g.id))}
                className="mt-1 flex cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2 text-[var(--m3-on-surface)] aria-selected:bg-[var(--m3-primary-container)]"
              >
                <span className="truncate">{g.title}</span>
                <span className="text-[11px] text-[var(--m3-on-surface-muted)]">{g.category}</span>
              </Command.Item>
            ))}
          </Command.Group>
        </Command.List>
      </Command>
    </div>
  );
}
