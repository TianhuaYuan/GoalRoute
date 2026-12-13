import { useEffect, useMemo, useState } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  CalendarCheck2,
  FolderKanban,
  Menu,
  MessageSquare,
  Moon,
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
import { LivingRouteView } from '../goals/LivingRouteView';
import { SettingsV2View, TodayFocusView } from '../goals/V2SecondaryViews';
import {
  INITIAL_V2_GOALS,
  INITIAL_V2_LOGS,
  INITIAL_V2_PROPOSAL,
  INITIAL_V2_SESSIONS,
  INITIAL_V2_TASKS,
  type V2GoalSummary,
  type V2InlineActionCard,
  type V2ProposalItem,
  type V2TaskItem,
} from './v2DemoData';

type M3Nav = 'goal' | 'today' | 'chat' | 'settings';

function shiftIsoDate(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 12) - 1, (d || 12) + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function V2WorkspacePreview() {
  const queryClient = useMemo(() => createAppQueryClient(), []);
  const [dark, setDark] = useState(false);
  const [nav, setNav] = useState<M3Nav>('goal');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [addingGoal, setAddingGoal] = useState(false);
  const [newGoalTitle, setNewGoalTitle] = useState('');

  const [goals, setGoals] = useState<V2GoalSummary[]>(INITIAL_V2_GOALS);
  const [activeGoalId, setActiveGoalId] = useState(INITIAL_V2_GOALS[0].id);
  const [tasks, setTasks] = useState<V2TaskItem[]>(INITIAL_V2_TASKS);
  const [logs, setLogs] = useState(INITIAL_V2_LOGS);
  const [proposal, setProposal] = useState<V2ProposalItem>(INITIAL_V2_PROPOSAL);
  const [preApplySnapshot, setPreApplySnapshot] = useState<{
    tasks: V2TaskItem[];
    goals: V2GoalSummary[];
    proposal: V2ProposalItem;
  } | null>(null);

  const [sessions, setSessions] = useState(INITIAL_V2_SESSIONS);
  const [activeSessionId, setActiveSessionId] = useState(INITIAL_V2_SESSIONS[0].id);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [attachedTask, setAttachedTask] = useState<V2TaskItem | null>(null);
  const [copilotReply, setCopilotReply] = useState<string | null>(null);

  // Global Escape key closes right inspector panel cleanly
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && selectedTaskId) {
        setSelectedTaskId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedTaskId]);

  const activeGoal = goals.find((g) => g.id === activeGoalId) ?? goals[0];
  const activeGoalTasks = tasks.filter((t) => t.goalId === activeGoal.id);
  const activeGoalLogs = logs.filter((l) => activeGoalTasks.some((t) => t.id === l.taskId));
  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? sessions[0];
  const selectedTask = selectedTaskId ? tasks.find((t) => t.id === selectedTaskId) ?? null : null;
  const attentionCount = tasks.filter((t) => t.status === 'BLOCKED' || t.dueBadge === 'overdue').length;

  const handleCreateGoal = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newGoalTitle.trim();
    if (!clean) return;
    const id = `goal-${Date.now()}`;
    setGoals((prev) => [
      ...prev,
      {
        id,
        title: clean,
        category: '个人目标',
        dueDate: '2027-03-31',
        weeklyCapacityMinutes: 240,
        sourceVersion: 'sv-1',
        completedTasks: 0,
        totalTasks: 0,
      },
    ]);
    setActiveGoalId(id);
    setNav('goal');
    setNewGoalTitle('');
    setAddingGoal(false);
    setMobileMenuOpen(false);
  };

  const handleNewChat = () => {
    const id = `sess-${Date.now()}`;
    setSessions((prev) => [{ id, title: '新目标规划', goalId: null, updatedLabel: '刚刚', messages: [] }, ...prev]);
    setActiveSessionId(id);
    setNav('chat');
    setMobileMenuOpen(false);
  };

  const handleConfirmProposal = () => {
    setPreApplySnapshot({ tasks, goals, proposal });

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

  const handleUndoProposal = () => {
    if (!preApplySnapshot) return;
    setTasks(preApplySnapshot.tasks);
    setGoals(preApplySnapshot.goals);
    setProposal(preApplySnapshot.proposal);
    setPreApplySnapshot(null);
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

  const handleQuickToggleComplete = (taskId: string) => {
    setTasks((prev) =>
      prev.map((t) =>
        t.id === taskId ? { ...t, status: t.status === 'COMPLETED' ? 'TODO' : 'COMPLETED' } : t,
      ),
    );
  };

  const handleShiftTaskDate = (taskId: string, deltaDays: number) => {
    setTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, dueDate: shiftIsoDate(t.dueDate, deltaDays) } : t)),
    );
  };

  const handleAddTask = (title: string, dueDate: string, plannedMinutes: number) => {
    const newTask: V2TaskItem = {
      id: `task-manual-${Date.now()}`,
      goalId: activeGoal.id,
      stageTitle: activeGoalTasks[activeGoalTasks.length - 1]?.stageTitle ?? '阶段一 · 推进任务',
      title,
      status: 'TODO',
      dueDate,
      dueBadge: 'soon',
      plannedMinutes,
      actualMinutes: 0,
      completionCriteria: '按计划完成并记录执行结果',
    };
    setTasks((prev) => [...prev, newTask]);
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
      `已收到「${text}」。助手会在不改动已完成任务的前提下生成新的排期建议，由你确认后才会生效。`,
    );
  };

  const handleSendChat = (content: string) => {
    const userMsg = { id: `u-${Date.now()}`, role: 'user' as const, content, timestamp: '刚刚' };
    const replyMsg = {
      id: `a-${Date.now() + 1}`,
      role: 'assistant' as const,
      content: '已读取当前目标排期。所有调整都会先在时间轴上生成变更预览，由你确认后再生效。',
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
                  ? { ...m, actionCard: { ...m.actionCard, applied: true, appliedVersion: '已保存' } }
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
        {/* Clean Brand Header */}
        <div className={`flex h-13 items-center ${expanded ? 'justify-between px-3' : 'justify-center'}`}>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => (forceExpanded ? setMobileMenuOpen(false) : setSidebarOpen((v) => !v))}
              aria-label={expanded ? '收起导航栏' : '展开导航栏'}
              className="rounded-lg p-1.5 text-[var(--m3-on-surface-variant)] transition-colors hover:bg-[var(--m3-surface-container)]"
            >
              {forceExpanded ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
            {expanded && (
              <span className="text-[15px] font-semibold tracking-[-0.02em] text-[var(--m3-on-surface)]">
                GoalRoute
              </span>
            )}
          </div>
        </div>

        {/* Clean Workspace Navigation (Zero redundant "+ 新规划" vs "规划助手" clash!) */}
        <nav aria-label="主导航" className="mt-1 space-y-0.5 px-2.5">
          <button
            type="button"
            title="今天"
            onClick={() => {
              setNav('today');
              setMobileMenuOpen(false);
            }}
            className={`flex w-full items-center rounded-lg py-2 text-[13px] font-medium transition-colors ${
              expanded ? 'justify-between px-3' : 'justify-center px-0'
            }`}
            style={{
              backgroundColor: nav === 'today' ? 'var(--m3-primary-container)' : 'transparent',
              color: nav === 'today' ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-variant)',
            }}
          >
            <span className="flex items-center gap-2.5 truncate">
              <CalendarCheck2 className="h-4 w-4 shrink-0" />
              {expanded && <span>今天</span>}
            </span>
            {expanded && attentionCount > 0 && (
              <span className="gr-v2-nums rounded-full bg-[var(--m3-danger-container)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--m3-danger)]">
                {attentionCount}
              </span>
            )}
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              title="规划助手"
              onClick={() => {
                setNav('chat');
                setMobileMenuOpen(false);
              }}
              className={`flex min-w-0 flex-1 items-center rounded-lg py-2 text-[13px] font-medium transition-colors ${
                expanded ? 'gap-2.5 px-3' : 'justify-center px-0'
              }`}
              style={{
                backgroundColor: nav === 'chat' ? 'var(--m3-primary-container)' : 'transparent',
                color: nav === 'chat' ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-variant)',
              }}
            >
              <MessageSquare className="h-4 w-4 shrink-0" />
              {expanded && <span className="truncate">规划助手</span>}
            </button>
            {expanded && (
              <button
                type="button"
                onClick={handleNewChat}
                aria-label="新建规划对话"
                title="新建规划对话"
                className="rounded-lg p-1.5 text-[var(--m3-on-surface-muted)] transition-colors hover:bg-[var(--m3-surface-container)] hover:text-[var(--m3-on-surface)]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            title="设置"
            onClick={() => {
              setNav('settings');
              setMobileMenuOpen(false);
            }}
            className={`flex w-full items-center rounded-lg py-2 text-[13px] font-medium transition-colors ${
              expanded ? 'gap-2.5 px-3' : 'justify-center px-0'
            }`}
            style={{
              backgroundColor: nav === 'settings' ? 'var(--m3-primary-container)' : 'transparent',
              color: nav === 'settings' ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-variant)',
            }}
          >
            <Settings className="h-4 w-4 shrink-0" />
            {expanded && <span>设置</span>}
          </button>
        </nav>

        {/* Goals Section with real inline "+ 新建目标" trigger */}
        <div className="gr-v2-scroll mt-6 flex-1 overflow-y-auto px-2.5">
          {expanded && (
            <div className="flex items-center justify-between px-3 pb-1.5">
              <span className="text-[11.5px] font-medium text-[var(--m3-on-surface-muted)]">我的目标</span>
              <button
                type="button"
                onClick={() => setAddingGoal((v) => !v)}
                aria-label="新建目标"
                title="新建目标"
                className="rounded-md p-0.5 text-[var(--m3-on-surface-muted)] transition-colors hover:bg-[var(--m3-surface-container)] hover:text-[var(--m3-on-surface)]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {expanded && addingGoal && (
            <form onSubmit={handleCreateGoal} className="mb-2 px-1">
              <input
                type="text"
                autoFocus
                value={newGoalTitle}
                onChange={(e) => setNewGoalTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setAddingGoal(false);
                    setNewGoalTitle('');
                  }
                }}
                placeholder="输入新目标名称后回车…"
                className="w-full rounded-lg bg-[var(--m3-card)] px-2.5 py-1.5 text-[12.5px] text-[var(--m3-on-surface)] outline-none"
                style={{ border: '1px solid var(--m3-primary)' }}
              />
            </form>
          )}

          <div className="space-y-1">
            {goals.map((g) => {
              const active = nav === 'goal' && g.id === activeGoal.id;
              const gTasks = tasks.filter((t) => t.goalId === g.id);
              const doneCount = gTasks.filter((t) => t.status === 'COMPLETED').length;
              const hasPending = proposal.status === 'PENDING_REVIEW' && proposal.goalId === g.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  title={g.title}
                  onClick={() => {
                    setActiveGoalId(g.id);
                    setNav('goal');
                    setMobileMenuOpen(false);
                  }}
                  className={`flex w-full items-start rounded-lg py-2 text-left text-[12.5px] transition-colors ${
                    expanded ? 'justify-between gap-2 px-3' : 'justify-center px-0'
                  }`}
                  style={{
                    backgroundColor: active ? 'var(--m3-primary-container)' : 'transparent',
                    color: active ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-variant)',
                    fontWeight: active ? 500 : 400,
                  }}
                >
                  {expanded ? (
                    <>
                      <span className="flex min-w-0 items-start gap-2">
                        <span
                          className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{
                            backgroundColor: hasPending
                              ? 'var(--m3-primary)'
                              : active
                                ? 'var(--m3-on-primary-container)'
                                : 'var(--m3-on-surface-muted)',
                          }}
                        />
                        <span className="line-clamp-2 leading-snug">{g.title}</span>
                      </span>
                      <span className="gr-v2-nums mt-0.5 shrink-0 text-[11px] opacity-70">
                        {doneCount}/{gTasks.length}
                      </span>
                    </>
                  ) : (
                    <FolderKanban className="h-4 w-4" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Quiet Footer */}
        <div
          className={`mt-auto flex items-center py-3 ${expanded ? 'justify-between px-4' : 'justify-center'}`}
          style={{ borderTop: '1px solid var(--m3-hairline)' }}
        >
          {expanded && <span className="text-xs font-medium text-[var(--m3-on-surface-variant)]">Tianhua</span>}
          <button
            type="button"
            onClick={() => setDark((d) => !d)}
            aria-label={dark ? '切换浅色模式' : '切换深色模式'}
            className="rounded-lg p-1.5 text-[var(--m3-on-surface-variant)] transition-colors hover:bg-[var(--m3-surface-container)]"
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
        {/* Desktop Sidebar */}
        <aside
          className={`hidden shrink-0 transition-all duration-200 lg:block ${
            sidebarOpen ? 'w-[244px]' : 'w-[58px]'
          }`}
        >
          {renderSidebar(false)}
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-40 flex lg:hidden">
            <div className="w-[272px] max-w-[82vw]">{renderSidebar(true)}</div>
            <button type="button" aria-label="关闭遮罩" onClick={() => setMobileMenuOpen(false)} className="flex-1 bg-black/35" />
          </div>
        )}

        {/* Main Workspace Canvas (Never squished when right inspector opens!) */}
        <div className="relative flex min-w-0 flex-1 flex-col">
          {/* Mobile Top Bar */}
          <header
            className="flex h-12 shrink-0 items-center justify-between bg-[var(--m3-bg)] px-3 lg:hidden"
            style={{ borderBottom: '1px solid var(--m3-hairline)' }}
          >
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="打开导航菜单"
              className="rounded-lg p-2 text-[var(--m3-on-surface)]"
            >
              <Menu className="h-4 w-4" />
            </button>
            <span className="text-[15px] font-semibold tracking-[-0.02em]">GoalRoute</span>
            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              aria-label="切换主题"
              className="rounded-lg p-2 text-[var(--m3-on-surface-variant)]"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </header>

          <main className="min-h-0 flex-1 overflow-hidden">
            {nav === 'goal' && (
              <LivingRouteView
                goal={activeGoal}
                tasks={activeGoalTasks}
                logs={activeGoalLogs}
                proposal={proposal}
                selectedTaskId={selectedTaskId}
                canUndoApply={Boolean(preApplySnapshot)}
                copilotReply={copilotReply}
                onDismissCopilotReply={() => setCopilotReply(null)}
                onSelectTask={(taskId) => setSelectedTaskId((prev) => (prev === taskId ? null : taskId))}
                onToggleComplete={handleQuickToggleComplete}
                onShiftTaskDate={handleShiftTaskDate}
                onAddTask={handleAddTask}
                onRemoveGhostDiff={handleRemoveGhostDiff}
                onConfirmProposal={handleConfirmProposal}
                onUndoProposal={handleUndoProposal}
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
                onToggleComplete={handleQuickToggleComplete}
                onOpenRouteProposal={() => setNav('goal')}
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
                onOpenRoutePreview={() => setNav('goal')}
              />
            )}
            {nav === 'settings' && <SettingsV2View dark={dark} onToggleDark={() => setDark((d) => !d)} />}
          </main>

          {/* Elevated Floating Inspector Sheet (Google Calendar / Linear pattern — NEVER squishes the timeline!) */}
          {selectedTask && (
            <>
              <button
                type="button"
                aria-label="点击遮罩关闭任务面板"
                onClick={() => setSelectedTaskId(null)}
                className="fixed inset-0 z-30 bg-black/20 backdrop-blur-[1px]"
              />
              <div
                className="fixed inset-y-0 right-0 z-40 w-full max-w-[400px] sm:inset-y-3 sm:right-3 sm:overflow-hidden sm:rounded-2xl"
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

          {/* Mobile Bottom Navigation */}
          <nav
            aria-label="移动端底栏导航"
            className="grid h-15 shrink-0 grid-cols-4 bg-[var(--m3-sidebar)] lg:hidden"
            style={{ borderTop: '1px solid var(--m3-hairline)' }}
          >
            {[
              { id: 'goal' as const, label: '目标', icon: FolderKanban },
              { id: 'today' as const, label: '今天', icon: CalendarCheck2 },
              { id: 'chat' as const, label: '规划助手', icon: MessageSquare },
              { id: 'settings' as const, label: '设置', icon: Settings },
            ].map((item) => {
              const Icon = item.icon;
              const active = nav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setNav(item.id)}
                  className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium"
                  style={{ color: active ? 'var(--m3-primary)' : 'var(--m3-on-surface-variant)' }}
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
