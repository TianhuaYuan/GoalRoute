import { useMemo, useState } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  CalendarCheck2,
  Compass,
  Menu,
  MessageSquare,
  Moon,
  PanelLeft,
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
  { id: 'chat', label: '对话', icon: MessageSquare },
  { id: 'today', label: '今天', icon: CalendarCheck2 },
  { id: 'goals', label: '目标', icon: Compass },
  { id: 'settings', label: '设置', icon: Settings },
];

export function V2WorkspacePreview() {
  const queryClient = useMemo(() => createAppQueryClient(), []);
  const [dark, setDark] = useState(false);
  const [nav, setNav] = useState<V2NavSection>('chat');
  // Auto-collapse sidebar to a whisper-quiet rail when right artifact canvas is open (Claude.ai breathing pattern)
  const [sidebarOverride, setSidebarOverride] = useState<boolean | null>(null);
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

  const canvasOpen = artifact.kind !== 'none';
  const sidebarCollapsed = sidebarOverride ?? canvasOpen;
  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? sessions[0];
  const attentionCount = tasks.filter((t) => t.status === 'BLOCKED' || t.dueBadge === 'overdue').length;

  const handleNewChat = () => {
    const id = `sess-${Date.now()}`;
    setSessions((prev) => [{ id, title: '新对话', goalId: null, updatedLabel: '刚刚', messages: [] }, ...prev]);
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
      content: '已结合当前计划核对你的说明。涉及排期或任务增删时，我会在右侧画布生成待审变更供你确认后再落库。',
      timestamp: '刚刚',
      toolTrace: ['当前计划', '周容量校验'],
    };
    setSessions((prev) =>
      prev.map((s) =>
        s.id === activeSession.id
          ? { ...s, title: s.title === '新对话' ? content.slice(0, 18) : s.title, messages: [...s.messages, userMsg, replyMsg] }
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
          note: '补齐乐观锁 409 冲突用例与回读断言',
          recordedAt: '刚刚',
          editableWithin24h: true,
        },
        ...prev,
      ]);
      setTasks((prev) => prev.map((t) => (t.id === card.targetId ? { ...t, actualMinutes: t.actualMinutes + 45 } : t)));
    }
  };

  const handleRemoveDiff = (diffId: string) => {
    setProposal((prev) => {
      const target = prev.diffs.find((d) => d.id === diffId);
      return {
        ...prev,
        diffs: prev.diffs.filter((d) => d.id !== diffId),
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

  const renderSidebar = (forceExpanded: boolean) => {
    const collapsed = forceExpanded ? false : sidebarCollapsed;
    return (
      <div className="flex h-full flex-col bg-[var(--v2-bg-sidebar)] text-[var(--v2-text-primary)]">
        {/* Clean wordmark + rail toggle (NO logo badge box) */}
        <div className={`flex h-[50px] items-center ${collapsed ? 'justify-center' : 'justify-between px-4'}`}>
          {!collapsed && <span className="gr-v2-serif text-[17px] font-semibold tracking-tight">GoalRoute</span>}
          {!forceExpanded ? (
            <button
              type="button"
              onClick={() => setSidebarOverride(!collapsed)}
              aria-label={collapsed ? '展开侧栏' : '折叠侧栏'}
              className="rounded-md p-1.5 text-[var(--v2-text-muted)] transition-colors hover:bg-[var(--v2-bg-hover)] hover:text-[var(--v2-text-primary)]"
            >
              <PanelLeft className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="关闭移动导航"
              className="rounded-md p-1.5 text-[var(--v2-text-muted)]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Quiet New Chat item blending into sidebar (NO clunky white box) */}
        <div className="px-2 pb-2">
          <button
            type="button"
            onClick={handleNewChat}
            title="新对话"
            className={`flex w-full items-center rounded-lg py-2 text-[13.5px] font-medium text-[var(--v2-accent)] transition-colors hover:bg-[var(--v2-bg-hover)] ${
              collapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5'
            }`}
          >
            <Plus className="h-4 w-4 shrink-0" />
            {!collapsed && <span>新对话</span>}
          </button>
        </div>

        {/* 4 Core Nav Entries */}
        <nav aria-label="主导航" className="space-y-0.5 px-2">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = nav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                onClick={() => {
                  setNav(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`flex w-full items-center rounded-lg py-2 text-[13.5px] transition-colors ${
                  collapsed ? 'justify-center px-0' : 'justify-between px-2.5'
                }`}
                style={{
                  backgroundColor: active ? 'var(--v2-bg-hover)' : 'transparent',
                  color: active ? 'var(--v2-text-primary)' : 'var(--v2-text-secondary)',
                  fontWeight: active ? 500 : 400,
                }}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="h-4 w-4 shrink-0" />
                  {!collapsed && <span>{item.label}</span>}
                </span>
                {!collapsed && item.id === 'today' && attentionCount > 0 && (
                  <span className="gr-v2-nums text-xs text-[var(--v2-text-muted)]">{attentionCount}</span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Recent Conversations */}
        {!collapsed && (
          <div className="gr-v2-scroll mt-6 flex-1 overflow-x-hidden overflow-y-auto px-2">
            <p className="px-2.5 pb-1.5 text-[11px] text-[var(--v2-text-muted)]">近期对话</p>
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
                    className="block w-full truncate rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors hover:bg-[var(--v2-bg-hover)]"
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

        {/* Quiet Footer */}
        <div className={`mt-auto flex items-center py-3 ${collapsed ? 'justify-center' : 'justify-between px-4'}`}>
          {!collapsed && <span className="truncate text-xs text-[var(--v2-text-secondary)]">Tianhua</span>}
          <button
            type="button"
            onClick={() => setDark((d) => !d)}
            aria-label={dark ? '切换浅色模式' : '切换深色模式'}
            className="rounded-md p-1.5 text-[var(--v2-text-muted)] transition-colors hover:bg-[var(--v2-bg-hover)] hover:text-[var(--v2-text-primary)]"
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </div>
    );
  };

  return (
    <QueryClientProvider client={queryClient}>
      <div className="gr-v2 flex h-screen w-full overflow-hidden" data-v2-theme={dark ? 'dark' : 'light'}>
        {/* Desktop Sidebar (auto-collapses to 56px rail when Right Canvas opens) */}
        <aside
          className={`hidden shrink-0 border-r border-[var(--v2-border)] transition-all duration-200 lg:block ${
            sidebarCollapsed ? 'w-[56px]' : 'w-[236px]'
          }`}
        >
          {renderSidebar(false)}
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-40 flex lg:hidden">
            <div className="w-[260px] max-w-[80vw] border-r border-[var(--v2-border)]">{renderSidebar(true)}</div>
            <button type="button" aria-label="关闭遮罩" onClick={() => setMobileMenuOpen(false)} className="flex-1 bg-black/30" />
          </div>
        )}

        {/* Center + Right Artifact Canvas */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--v2-border)] bg-[var(--v2-bg-canvas)] px-3 lg:hidden">
            <button type="button" onClick={() => setMobileMenuOpen(true)} aria-label="打开导航菜单" className="p-1.5">
              <Menu className="h-5 w-5" />
            </button>
            <span className="gr-v2-serif text-[16px] font-semibold">GoalRoute</span>
            <button type="button" onClick={() => setDark((d) => !d)} aria-label="切换主题" className="p-1.5 text-[var(--v2-text-muted)]">
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </header>

          <div className="relative flex min-h-0 flex-1 overflow-hidden">
            <main className="min-w-0 flex-1 overflow-hidden">
              {nav === 'chat' && (
                <AssistantChatWorkspace
                  session={activeSession}
                  goals={goals}
                  attachedTask={attachedTask}
                  canvasOpen={canvasOpen}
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

            {canvasOpen && (
              <div className="fixed inset-y-0 right-0 z-30 w-full max-w-[460px] border-l border-[var(--v2-border)] xl:static xl:z-auto xl:w-[460px] xl:shrink-0">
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

          <nav
            aria-label="移动端底栏导航"
            className="grid h-13 shrink-0 grid-cols-4 border-t border-[var(--v2-border)] bg-[var(--v2-bg-canvas)] lg:hidden"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = nav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setNav(item.id)}
                  className="flex flex-col items-center justify-center gap-0.5 text-[11px]"
                  style={{ color: active ? 'var(--v2-accent)' : 'var(--v2-text-muted)' }}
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
