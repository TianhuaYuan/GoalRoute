import { useMemo, useState } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  CalendarCheck2,
  Menu,
  MessageSquare,
  Moon,
  Plus,
  Route as RouteIcon,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import { createAppQueryClient } from '../../shared/api/queryClient';
import '../../shared/styles/tokens-v2.css';
import type { TaskStatus } from '../../types';
import { AssistantChatWorkspace } from '../assistant/AssistantChatWorkspace';
import { TaskExecutionDrawer } from '../execution/TaskExecutionDrawer';
import { LivingRouteView } from '../goals/LivingRouteView';
import { SettingsV2View, TodayFocusView } from '../goals/V2SecondaryViews';
import {
  INITIAL_V2_GOALS,
  INITIAL_V2_LOGS,
  INITIAL_V2_PROPOSAL,
  INITIAL_V2_SESSIONS,
  INITIAL_V2_TASKS,
  type V2InlineActionCard,
  type V2TaskItem,
} from './v2DemoData';

type M3Nav = 'route' | 'today' | 'chat' | 'settings';

const NAV_ITEMS: Array<{ id: M3Nav; label: string; icon: typeof RouteIcon }> = [
  { id: 'route', label: '目标路线', icon: RouteIcon },
  { id: 'today', label: '今天', icon: CalendarCheck2 },
  { id: 'chat', label: '深度对话', icon: MessageSquare },
  { id: 'settings', label: '设置', icon: Settings },
];

export function V2WorkspacePreview() {
  const queryClient = useMemo(() => createAppQueryClient(), []);
  const [dark, setDark] = useState(false);
  const [nav, setNav] = useState<M3Nav>('route');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [goals, setGoals] = useState(INITIAL_V2_GOALS);
  const [activeGoalId, setActiveGoalId] = useState(INITIAL_V2_GOALS[0].id);
  const [tasks, setTasks] = useState(INITIAL_V2_TASKS);
  const [logs, setLogs] = useState(INITIAL_V2_LOGS);
  const [proposal, setProposal] = useState(INITIAL_V2_PROPOSAL);
  const [sessions, setSessions] = useState(INITIAL_V2_SESSIONS);
  const [activeSessionId, setActiveSessionId] = useState(INITIAL_V2_SESSIONS[0].id);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [attachedTask, setAttachedTask] = useState<V2TaskItem | null>(null);
  const [copilotReply, setCopilotReply] = useState<string | null>(null);

  const activeGoal = goals.find((g) => g.id === activeGoalId) ?? goals[0];
  const activeGoalTasks = tasks.filter((t) => t.goalId === activeGoal.id);
  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? sessions[0];
  const selectedTask = selectedTaskId ? tasks.find((t) => t.id === selectedTaskId) ?? null : null;
  const attentionCount = tasks.filter((t) => t.status === 'BLOCKED' || t.dueBadge === 'overdue').length;

  const handleConfirmProposal = () => {
    const updateById = new Map(
      proposal.diffs.filter((d) => d.operation === 'UPDATE' && d.targetTaskId).map((d) => [d.targetTaskId!, d]),
    );
    const createdTasks: V2TaskItem[] = proposal.diffs
      .filter((d) => d.operation === 'CREATE')
      .map((d) => ({
        id: `task-created-${d.id}`,
        goalId: proposal.goalId,
        stageTitle: d.stageTitle ?? '阶段二 · 数据持久化与事务',
        title: d.title,
        status: 'TODO',
        dueDate: d.newDueDate ?? '2026-12-17',
        dueBadge: 'soon',
        plannedMinutes: d.plannedMinutes,
        actualMinutes: 0,
        completionCriteria: d.reason,
      }));

    setProposal((prev) => ({ ...prev, status: 'APPLIED' }));
    setGoals((prev) =>
      prev.map((g) =>
        g.id === proposal.goalId
          ? { ...g, sourceVersion: 'sv-8', totalTasks: g.totalTasks + createdTasks.length }
          : g,
      ),
    );
    setTasks((prev) => {
      const updated = prev.map((t) => {
        const diff = updateById.get(t.id);
        if (!diff) return t;
        return {
          ...t,
          status: t.status === 'BLOCKED' ? 'TODO' : t.status,
          dueDate: diff.newDueDate ?? t.dueDate,
          dueBadge: 'soon' as const,
          plannedMinutes: diff.plannedMinutes || t.plannedMinutes,
        };
      });
      const existingIds = new Set(updated.map((t) => t.id));
      return [...updated, ...createdTasks.filter((ct) => !existingIds.has(ct.id))];
    });
  };

  const handleRemoveGhostDiff = (diffId: string) => {
    setProposal((prev) => {
      const target = prev.diffs.find((d) => d.id === diffId);
      return {
        ...prev,
        diffs: prev.diffs.filter((d) => d.id !== diffId),
        weeklyPlannedMinutes: Math.max(0, prev.weeklyPlannedMinutes - (target?.plannedMinutes ?? 0)),
      };
    });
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

  const handleSendRoutePrompt = (text: string) => {
    setCopilotReply(
      `已收到「${text}」并核对当前路线（${activeGoal.sourceVersion}）。若需要新增或重排站点，将在路线上生成虚线预览供你确认后原子写入。`,
    );
  };

  const handleSendChat = (content: string) => {
    const userMsg = { id: `u-${Date.now()}`, role: 'user' as const, content, timestamp: '刚刚' };
    const replyMsg = {
      id: `a-${Date.now() + 1}`,
      role: 'assistant' as const,
      content: '已读取当前目标路线快照。所有排期变更都会先投影到路线图上做差异预览，经你确认后才会写入。',
      timestamp: '刚刚',
    };
    setSessions((prev) =>
      prev.map((s) => (s.id === activeSession.id ? { ...s, messages: [...s.messages, userMsg, replyMsg] } : s)),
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
      handleAddLog(card.targetId, 45, '完成内容', '补齐乐观锁 409 冲突用例与回读断言');
    }
  };

  const renderSidebar = (forceExpanded: boolean) => {
    const expanded = forceExpanded ? true : sidebarOpen;
    return (
      <div
        className="flex h-full flex-col bg-[var(--m3-sidebar)] text-[var(--m3-on-surface)]"
        style={{ borderRight: '1px solid var(--m3-hairline)' }}
      >
        {/* Gemini-style Hamburger + Refined Wordmark */}
        <div className={`flex h-15 items-center ${expanded ? 'gap-2.5 px-3.5' : 'justify-center'}`}>
          <button
            type="button"
            onClick={() => (forceExpanded ? setMobileMenuOpen(false) : setSidebarOpen((v) => !v))}
            aria-label={expanded ? '收起导航栏' : '展开导航栏'}
            className="rounded-full p-2 text-[var(--m3-on-surface-variant)] transition-colors hover:bg-[var(--m3-surface-container)]"
          >
            {forceExpanded ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
          {expanded && (
            <span className="inline-flex items-center gap-2 text-[16.5px] font-bold tracking-[-0.03em]">
              <svg className="h-4 w-4 shrink-0" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <circle cx="4.5" cy="15.5" r="2.5" fill="var(--m3-success)" />
                <circle cx="15.5" cy="4.5" r="2.5" fill="var(--m3-signal)" />
                <path
                  d="M6.5 14C9.5 12 10.5 8 13.5 6"
                  stroke="var(--m3-primary)"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
              GoalRoute
            </span>
          )}
        </div>

        {/* Elevated White New-Plan Pill Button */}
        <div className={`px-3 pb-4 pt-1 ${expanded ? '' : 'flex justify-center'}`}>
          <button
            type="button"
            onClick={() => {
              const id = `sess-${Date.now()}`;
              setSessions((prev) => [{ id, title: '新目标规划', goalId: null, updatedLabel: '刚刚', messages: [] }, ...prev]);
              setActiveSessionId(id);
              setNav('chat');
              setMobileMenuOpen(false);
            }}
            title="新建规划对话"
            className={`gr-v2-card inline-flex items-center rounded-full text-[13.5px] font-medium text-[var(--m3-on-surface)] ${
              expanded ? 'gap-2.5 px-4 py-2.5' : 'h-10 w-10 justify-center'
            }`}
          >
            <Plus className="h-4 w-4 text-[var(--m3-primary)]" />
            {expanded && <span>新规划</span>}
          </button>
        </div>

        {/* M3 Full-Pill Navigation */}
        <nav aria-label="主导航" className="space-y-1 px-2.5">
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
                className={`flex w-full items-center rounded-full py-2.5 text-[13.5px] font-medium transition-colors ${
                  expanded ? 'justify-between px-4' : 'justify-center px-0'
                }`}
                style={{
                  backgroundColor: active ? 'var(--m3-primary-container)' : 'transparent',
                  color: active ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-variant)',
                }}
              >
                <span className="flex items-center gap-3 truncate">
                  <Icon className="h-[18px] w-[18px] shrink-0" />
                  {expanded && <span>{item.label}</span>}
                </span>
                {expanded && item.id === 'today' && attentionCount > 0 && (
                  <span className="gr-v2-nums text-xs">{attentionCount}</span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Active Goals list directly inside sidebar */}
        {expanded && (
          <div className="gr-v2-scroll mt-6 flex-1 overflow-y-auto px-3">
            <p className="px-3 pb-2 text-[11.5px] font-medium text-[var(--m3-on-surface-muted)]">我的路线</p>
            <div className="space-y-0.5">
              {goals.map((g) => {
                const active = nav === 'route' && g.id === activeGoal.id;
                const gTasks = tasks.filter((t) => t.goalId === g.id);
                const doneCount = gTasks.filter((t) => t.status === 'COMPLETED').length;
                return (
                  <button
                    key={g.id}
                    type="button"
                    title={g.title}
                    onClick={() => {
                      setActiveGoalId(g.id);
                      setNav('route');
                      setMobileMenuOpen(false);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-full px-3.5 py-2 text-left text-[13px] transition-colors hover:bg-[var(--m3-surface-container)]"
                    style={{
                      backgroundColor: active ? 'var(--m3-surface-container)' : 'transparent',
                      color: active ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-variant)',
                      fontWeight: active ? 500 : 400,
                    }}
                  >
                    <span className="truncate">{g.title}</span>
                    <span className="gr-v2-nums shrink-0 text-[11px] text-[var(--m3-on-surface-muted)]">
                      {doneCount}/{gTasks.length}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Quiet Google-style Footer */}
        <div className={`mt-auto flex items-center py-3.5 ${expanded ? 'justify-between px-4' : 'justify-center'}`}>
          {expanded && <span className="text-xs font-medium text-[var(--m3-on-surface-variant)]">Tianhua</span>}
          <button
            type="button"
            onClick={() => setDark((d) => !d)}
            aria-label={dark ? '切换浅色模式' : '切换深色模式'}
            className="rounded-full p-2 text-[var(--m3-on-surface-variant)] transition-colors hover:bg-[var(--m3-surface-container)]"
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
        {/* Desktop Gemini-style Tonal Sidebar */}
        <aside
          className={`hidden shrink-0 transition-all duration-200 lg:block ${
            sidebarOpen ? 'w-[264px]' : 'w-[68px]'
          }`}
        >
          {renderSidebar(false)}
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-40 flex lg:hidden">
            <div className="w-[280px] max-w-[82vw]">{renderSidebar(true)}</div>
            <button type="button" aria-label="关闭遮罩" onClick={() => setMobileMenuOpen(false)} className="flex-1 bg-black/35" />
          </div>
        )}

        {/* Center + Optional Tonal Side Sheet */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Mobile Top Bar */}
          <header className="flex h-13 shrink-0 items-center justify-between bg-[var(--m3-bg)] px-3 lg:hidden">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="打开导航菜单"
              className="rounded-full p-2 text-[var(--m3-on-surface)]"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="text-[17px] font-medium tracking-[-0.02em]">GoalRoute</span>
            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              aria-label="切换主题"
              className="rounded-full p-2 text-[var(--m3-on-surface-variant)]"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </header>

          <div className="relative flex min-h-0 flex-1 overflow-hidden">
            <main className="min-w-0 flex-1 overflow-hidden">
              {nav === 'route' && (
                <LivingRouteView
                  goal={activeGoal}
                  tasks={activeGoalTasks}
                  proposal={proposal}
                  selectedTaskId={selectedTaskId}
                  copilotReply={copilotReply}
                  onDismissCopilotReply={() => setCopilotReply(null)}
                  onSelectTask={(taskId) => setSelectedTaskId((prev) => (prev === taskId ? null : taskId))}
                  onRemoveGhostDiff={handleRemoveGhostDiff}
                  onConfirmProposal={handleConfirmProposal}
                  onRejectProposal={() => setProposal((prev) => ({ ...prev, status: 'REJECTED' }))}
                  onSendRoutePrompt={handleSendRoutePrompt}
                />
              )}
              {nav === 'today' && (
                <TodayFocusView
                  tasks={tasks}
                  goals={goals}
                  proposal={proposal}
                  selectedTaskId={selectedTaskId}
                  onSelectTask={(taskId) => setSelectedTaskId(taskId)}
                  onOpenRouteProposal={() => setNav('route')}
                />
              )}
              {nav === 'chat' && (
                <AssistantChatWorkspace
                  session={activeSession}
                  sessions={sessions}
                  goals={goals}
                  attachedTask={attachedTask}
                  onSelectSession={(id) => setActiveSessionId(id)}
                  onClearAttachedTask={() => setAttachedTask(null)}
                  onSendMessage={handleSendChat}
                  onConfirmInlineAction={handleConfirmInlineAction}
                  onOpenRoutePreview={() => setNav('route')}
                />
              )}
              {nav === 'settings' && <SettingsV2View dark={dark} onToggleDark={() => setDark((d) => !d)} />}
            </main>

            {/* Optional Tonal Task Execution Sheet (with backdrop on non-xl screens + key reset on task switch) */}
            {selectedTask && (
              <>
                <button
                  type="button"
                  aria-label="点击遮罩关闭站点面板"
                  onClick={() => setSelectedTaskId(null)}
                  className="fixed inset-0 z-20 bg-black/30 xl:hidden"
                />
                <div
                  className="fixed inset-y-0 right-0 z-30 w-full max-w-[388px] xl:static xl:z-auto xl:w-[388px] xl:shrink-0"
                  style={{ boxShadow: 'var(--m3-shadow-float)' }}
                >
                  <TaskExecutionDrawer
                    key={selectedTask.id}
                    task={selectedTask}
                    goal={goals.find((g) => g.id === selectedTask.goalId)}
                    logs={logs.filter((l) => l.taskId === selectedTask.id)}
                    pendingDiff={
                      proposal.status === 'PENDING_REVIEW'
                        ? proposal.diffs.find(
                            (d) =>
                              d.operation === 'UPDATE' &&
                              (d.targetTaskId === selectedTask.id || d.title === selectedTask.title),
                          ) ?? null
                        : null
                    }
                    onClose={() => setSelectedTaskId(null)}
                    onStatusChange={handleStatusChange}
                    onAddLog={handleAddLog}
                    onAskAssistant={(task) => {
                      setAttachedTask(task);
                      setSelectedTaskId(null);
                      setNav('chat');
                    }}
                  />
                </div>
              </>
            )}
          </div>

          {/* Google M3 Bottom Navigation Bar with Sky-Blue Active Pill Indicator */}
          <nav
            aria-label="移动端底栏导航"
            className="grid h-16 shrink-0 grid-cols-4 bg-[var(--m3-surface-low)] lg:hidden"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = nav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setNav(item.id)}
                  className="flex flex-col items-center justify-center gap-1 text-[11px] font-medium"
                  style={{ color: active ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-variant)' }}
                >
                  <span
                    className="flex h-7 w-14 items-center justify-center rounded-full transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--m3-primary-container)' : 'transparent',
                      color: active ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-variant)',
                    }}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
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
