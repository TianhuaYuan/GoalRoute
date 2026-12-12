import { useMemo, useState } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  CalendarCheck2,
  Compass,
  Menu,
  MessageSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import { createAppQueryClient } from '../../shared/api/queryClient';
import '../../shared/styles/tokens-v2.css';
import type { TaskStatus } from '../../types';
import { AssistantChatWorkspace } from '../assistant/AssistantChatWorkspace';
import { TaskExecutionDrawer } from '../execution/TaskExecutionDrawer';
import { GoalsSpaceView, SettingsV2View, TodayFocusView } from '../goals/V2SecondaryViews';
import { ProposalCanvas } from '../planning/ProposalCanvas';
import {
  INITIAL_V2_GOALS,
  INITIAL_V2_LOGS,
  INITIAL_V2_PROPOSAL,
  INITIAL_V2_SESSIONS,
  INITIAL_V2_TASKS,
  type V2CanvasArtifact,
  type V2InlineActionCard,
  type V2NavSection,
  type V2TaskItem,
} from './v2DemoData';

const NAV_ITEMS: Array<{ id: V2NavSection; label: string; icon: typeof MessageSquare }> = [
  { id: 'chat', label: '助手对话', icon: MessageSquare },
  { id: 'today', label: '今日焦点', icon: CalendarCheck2 },
  { id: 'goals', label: '目标空间', icon: Compass },
  { id: 'settings', label: '模型与设置', icon: Settings },
];

export function V2WorkspacePreview() {
  const queryClient = useMemo(() => createAppQueryClient(), []);
  const [dark, setDark] = useState(false);
  const [nav, setNav] = useState<V2NavSection>('chat');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [goals, setGoals] = useState(INITIAL_V2_GOALS);
  const [tasks, setTasks] = useState(INITIAL_V2_TASKS);
  const [logs, setLogs] = useState(INITIAL_V2_LOGS);
  const [proposal, setProposal] = useState(INITIAL_V2_PROPOSAL);
  const [sessions, setSessions] = useState(INITIAL_V2_SESSIONS);
  const [activeSessionId, setActiveSessionId] = useState(INITIAL_V2_SESSIONS[0].id);
  const [attachedTask, setAttachedTask] = useState<V2TaskItem | null>(null);
  const [artifact, setArtifact] = useState<V2CanvasArtifact>({
    kind: 'proposal',
    proposalId: INITIAL_V2_PROPOSAL.id,
  });

  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? sessions[0];
  const overdueOrBlockedCount = tasks.filter((t) => t.status === 'BLOCKED' || t.dueBadge === 'overdue').length;

  const handleNewChat = () => {
    const id = `sess-${Date.now()}`;
    setSessions((prev) => [
      { id, title: '新对话', goalId: null, updatedLabel: '刚刚', messages: [] },
      ...prev,
    ]);
    setActiveSessionId(id);
    setNav('chat');
    setMobileMenuOpen(false);
  };

  const handleBindGoal = (goalId: string | null) => {
    setSessions((prev) => prev.map((s) => (s.id === activeSession.id ? { ...s, goalId } : s)));
  };

  const handleSendMessage = (content: string) => {
    const userMsg = { id: `u-${Date.now()}`, role: 'user' as const, content, timestamp: '刚刚' };
    const replyMsg = {
      id: `a-${Date.now() + 1}`,
      role: 'assistant' as const,
      content:
        '已收到你的最新说明，并只读核对了当前目标快照。若涉及计划增删改，我会把结构化变更整理到右侧方案画布供你确认后再落库。',
      timestamp: '刚刚',
      toolTrace: ['读取当前计划', '容量边界校验'],
    };
    setSessions((prev) =>
      prev.map((s) =>
        s.id === activeSession.id
          ? {
              ...s,
              title: s.title === '新对话' ? content.slice(0, 18) : s.title,
              messages: [...s.messages, userMsg, replyMsg],
            }
          : s,
      ),
    );
    setAttachedTask(null);
  };

  const handleConfirmInlineAction = (messageId: string, card: V2InlineActionCard) => {
    setSessions((prev) =>
      prev.map((s) =>
        s.id === activeSession.id
          ? {
              ...s,
              messages: s.messages.map((m) =>
                m.id === messageId && m.actionCard
                  ? { ...m, actionCard: { ...m.actionCard, applied: true, appliedVersion: 'sv-8' } }
                  : m,
              ),
            }
          : s,
      ),
    );
    if (card.kind === 'execution_log') {
      setLogs((prev) => [
        {
          id: `log-${Date.now()}`,
          taskId: card.targetId,
          actualMinutes: 45,
          outcome: '完成内容',
          note: '补齐乐观锁 409 冲突用例与回读断言（经对话确认卡片写入）',
          recordedAt: '刚刚',
          editableWithin24h: true,
        },
        ...prev,
      ]);
      setTasks((prev) =>
        prev.map((t) => (t.id === card.targetId ? { ...t, actualMinutes: t.actualMinutes + 45 } : t)),
      );
    }
  };

  const handleRemoveDiff = (diffId: string) => {
    setProposal((prev) => {
      const target = prev.diffs.find((d) => d.id === diffId);
      const nextDiffs = prev.diffs.filter((d) => d.id !== diffId);
      return {
        ...prev,
        diffs: nextDiffs,
        weeklyPlannedMinutes: Math.max(0, prev.weeklyPlannedMinutes - (target?.plannedMinutes ?? 0)),
      };
    });
  };

  const handleConfirmProposal = () => {
    setProposal((prev) => ({ ...prev, status: 'APPLIED' }));
    setGoals((prev) => prev.map((g) => (g.id === proposal.goalId ? { ...g, sourceVersion: 'sv-8' } : g)));
    setTasks((prev) =>
      prev.map((t) => (t.id === 'task-2' ? { ...t, status: 'TODO', dueDate: '2026-12-15', dueBadge: 'soon' } : t)),
    );
  };

  const handleStatusChange = (taskId: string, status: TaskStatus) => {
    setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, status } : t)));
  };

  const handleAddLog = (taskId: string, minutes: number, outcome: '完成内容' | '受阻原因', note: string) => {
    setLogs((prev) => [
      { id: `log-${Date.now()}`, taskId, actualMinutes: minutes, outcome, note, recordedAt: '刚刚', editableWithin24h: true },
      ...prev,
    ]);
    setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, actualMinutes: t.actualMinutes + minutes } : t)));
  };

  const activeTask = artifact.kind === 'task' ? tasks.find((t) => t.id === artifact.taskId) ?? null : null;

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[var(--v2-bg-sidebar)] text-[var(--v2-text-primary)]">
      {/* Brand header */}
      <div className="flex h-[52px] items-center justify-between px-3.5">
        {!sidebarCollapsed && (
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[var(--v2-accent)] text-xs font-bold text-[var(--v2-accent-fg)]">
              G
            </span>
            <span className="gr-v2-serif text-[16px] font-semibold tracking-tight">GoalRoute</span>
          </div>
        )}
        <button
          type="button"
          onClick={() => setSidebarCollapsed((v) => !v)}
          aria-label={sidebarCollapsed ? '展开侧栏' : '折叠侧栏'}
          className="hidden rounded-lg p-1.5 text-[var(--v2-text-secondary)] hover:bg-[var(--v2-bg-hover)] hover:text-[var(--v2-text-primary)] lg:inline-flex"
        >
          {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="关闭移动导航"
          className="rounded-lg p-1.5 text-[var(--v2-text-secondary)] lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Primary New Chat CTA */}
      <div className="px-3 pb-3">
        <button
          type="button"
          onClick={handleNewChat}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--v2-border-strong)] bg-[var(--v2-bg-surface)] px-3 py-2 text-[13px] font-medium text-[var(--v2-text-primary)] transition-colors hover:bg-[var(--v2-bg-hover)]"
        >
          <Plus className="h-4 w-4 text-[var(--v2-accent)]" />
          {!sidebarCollapsed && <span>新对话</span>}
        </button>
      </div>

      {/* 4 Core Nav Entries */}
      <nav aria-label="主导航" className="space-y-0.5 px-2.5">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = nav === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setNav(item.id);
                setMobileMenuOpen(false);
              }}
              className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-[13.5px] font-medium transition-colors"
              style={{
                backgroundColor: active ? 'var(--v2-bg-hover)' : 'transparent',
                color: active ? 'var(--v2-text-primary)' : 'var(--v2-text-secondary)',
              }}
            >
              <span className="flex items-center gap-2.5 truncate">
                <Icon className="h-4 w-4 shrink-0" style={{ color: active ? 'var(--v2-accent)' : undefined }} />
                {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
              </span>
              {!sidebarCollapsed && item.id === 'today' && overdueOrBlockedCount > 0 && (
                <span className="gr-v2-nums rounded-full bg-[var(--v2-accent-soft)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--v2-accent)]">
                  {overdueOrBlockedCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Recent Conversations (zero horizontal overflow) */}
      {!sidebarCollapsed && (
        <div className="gr-v2-scroll mt-5 flex-1 overflow-x-hidden overflow-y-auto px-2.5">
          <p className="px-2.5 pb-1.5 text-[11px] font-semibold tracking-wide text-[var(--v2-text-muted)]">最近对话</p>
          <div className="space-y-0.5">
            {sessions.map((s) => {
              const active = nav === 'chat' && s.id === activeSession.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setActiveSessionId(s.id);
                    setNav('chat');
                    setMobileMenuOpen(false);
                  }}
                  className="block w-full truncate rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--v2-bg-hover)' : 'transparent',
                    color: active ? 'var(--v2-text-primary)' : 'var(--v2-text-secondary)',
                  }}
                >
                  {s.title}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Footer Theme & Account */}
      <div className="mt-auto border-t border-[var(--v2-border)] p-3">
        <div className="flex items-center justify-between gap-2">
          {!sidebarCollapsed && (
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-[var(--v2-text-primary)]">Tianhua</p>
              <p className="truncate text-[11px] text-[var(--v2-text-muted)]">v2 暖纸样板</p>
            </div>
          )}
          <button
            type="button"
            onClick={() => setDark((d) => !d)}
            aria-label={dark ? '切换浅色模式' : '切换深色模式'}
            className="rounded-lg p-1.5 text-[var(--v2-text-secondary)] hover:bg-[var(--v2-bg-hover)] hover:text-[var(--v2-text-primary)]"
          >
            {dark ? <Sun className="h-4 w-4 text-[var(--v2-accent)]" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <QueryClientProvider client={queryClient}>
      <div
        className="gr-v2 flex h-screen w-full overflow-hidden"
        data-v2-theme={dark ? 'dark' : 'light'}
      >
        {/* Desktop Sidebar */}
        <aside
          className={`hidden shrink-0 border-r border-[var(--v2-border)] transition-all duration-200 lg:block ${
            sidebarCollapsed ? 'w-[64px]' : 'w-[252px]'
          }`}
        >
          {sidebarContent}
        </aside>

        {/* Mobile Drawer Overlay */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-40 flex lg:hidden">
            <div className="w-[268px] max-w-[82vw] border-r border-[var(--v2-border)] shadow-xl">{sidebarContent}</div>
            <button
              type="button"
              aria-label="关闭遮罩"
              onClick={() => setMobileMenuOpen(false)}
              className="flex-1 bg-black/35"
            />
          </div>
        )}

        {/* Main Center + Right Artifact Canvas */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Mobile Top Bar */}
          <header className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--v2-border)] bg-[var(--v2-bg-sidebar)] px-3 lg:hidden">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="打开导航菜单"
              className="rounded-lg p-1.5 text-[var(--v2-text-primary)]"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="gr-v2-serif text-[15px] font-semibold">GoalRoute</span>
            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              aria-label="切换主题"
              className="rounded-lg p-1.5 text-[var(--v2-text-secondary)]"
            >
              {dark ? <Sun className="h-4 w-4 text-[var(--v2-accent)]" /> : <Moon className="h-4 w-4" />}
            </button>
          </header>

          <div className="relative flex min-h-0 flex-1 overflow-hidden">
            {/* Primary Workspace */}
            <main className="min-w-0 flex-1 overflow-hidden">
              {nav === 'chat' && (
                <AssistantChatWorkspace
                  session={activeSession}
                  goals={goals}
                  attachedTask={attachedTask}
                  canvasOpen={artifact.kind !== 'none'}
                  onClearAttachedTask={() => setAttachedTask(null)}
                  onBindGoal={handleBindGoal}
                  onSendMessage={handleSendMessage}
                  onConfirmInlineAction={handleConfirmInlineAction}
                  onOpenProposalCanvas={(proposalId) => setArtifact({ kind: 'proposal', proposalId })}
                  onToggleCanvas={() =>
                    setArtifact((prev) =>
                      prev.kind === 'none' ? { kind: 'proposal', proposalId: proposal.id } : { kind: 'none' },
                    )
                  }
                />
              )}
              {nav === 'today' && (
                <TodayFocusView
                  tasks={tasks}
                  goals={goals}
                  proposal={proposal}
                  onSelectTask={(taskId) => setArtifact({ kind: 'task', taskId })}
                  onOpenProposal={(proposalId) => setArtifact({ kind: 'proposal', proposalId })}
                />
              )}
              {nav === 'goals' && (
                <GoalsSpaceView
                  goals={goals}
                  tasks={tasks}
                  proposal={proposal}
                  onSelectTask={(taskId) => setArtifact({ kind: 'task', taskId })}
                  onOpenProposal={(proposalId) => setArtifact({ kind: 'proposal', proposalId })}
                  onDiscussGoal={(goalId) => {
                    handleBindGoal(goalId);
                    setNav('chat');
                  }}
                />
              )}
              {nav === 'settings' && <SettingsV2View dark={dark} onToggleDark={() => setDark((d) => !d)} />}
            </main>

            {/* Right Artifact Canvas (Split Pane on >=1120px, Slide-Over Sheet on smaller) */}
            {artifact.kind !== 'none' && (
              <div
                className="fixed inset-y-0 right-0 z-30 w-full max-w-[440px] border-l border-[var(--v2-border)] xl:static xl:z-auto xl:w-[440px] xl:shrink-0"
                style={{ boxShadow: 'var(--v2-shadow-sheet)' }}
              >
                {artifact.kind === 'proposal' && (
                  <ProposalCanvas
                    proposal={proposal}
                    onClose={() => setArtifact({ kind: 'none' })}
                    onRemoveDiff={handleRemoveDiff}
                    onConfirm={handleConfirmProposal}
                    onReject={() => setProposal((prev) => ({ ...prev, status: 'REJECTED' }))}
                  />
                )}
                {artifact.kind === 'task' && activeTask && (
                  <TaskExecutionDrawer
                    task={activeTask}
                    goal={goals.find((g) => g.id === activeTask.goalId)}
                    logs={logs.filter((l) => l.taskId === activeTask.id)}
                    onClose={() => setArtifact({ kind: 'none' })}
                    onStatusChange={handleStatusChange}
                    onAddLog={handleAddLog}
                    onAskAssistant={(task) => {
                      setAttachedTask(task);
                      handleBindGoal(task.goalId);
                      setNav('chat');
                      setArtifact({ kind: 'none' });
                    }}
                  />
                )}
              </div>
            )}
          </div>

          {/* Mobile 4-Tab Bottom Bar */}
          <nav
            aria-label="移动端底栏导航"
            className="grid h-14 shrink-0 grid-cols-4 border-t border-[var(--v2-border)] bg-[var(--v2-bg-sidebar)] lg:hidden"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = nav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setNav(item.id)}
                  className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium"
                  style={{ color: active ? 'var(--v2-accent)' : 'var(--v2-text-secondary)' }}
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </div>
    </QueryClientProvider>
  );
}
