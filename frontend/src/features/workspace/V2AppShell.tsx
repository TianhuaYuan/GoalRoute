import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import {
  CalendarCheck2,
  FolderKanban,
  Menu,
  MessageSquare,
  Moon,
  Plus,
  Settings,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import { createAppQueryClient } from '../../shared/api/queryClient';
import { IS_API } from '../../data/source';
import { useDemoSession } from '../../session';
import { useThemeMode } from '../../theme';
import '../../shared/styles/tokens-v2.css';
import { TaskExecutionDrawer } from '../execution/TaskExecutionDrawer';
import { emptyProposalFor } from '../goals/v2Mappers';
import { GoalCreateDialog } from '../goals/GoalCreateDialog';
import { LivingRouteView, type GoalSubTab } from '../goals/LivingRouteView';
import { SettingsV2View, TodayFocusView } from '../goals/V2SecondaryViews';
import { AssistantChatWorkspace } from '../assistant/AssistantChatWorkspace';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../../components/ui/tooltip';
import { CommandPaletteV2 } from './CommandPaletteV2';
import { useApiV2Store } from './useApiV2Store';
import { useDemoV2Store } from './useDemoV2Store';
import type { V2TaskItem } from './v2DemoData';
import type { V2WorkspaceStore } from './v2Store';

type M3Nav = 'goal' | 'today' | 'chat' | 'settings';

const PRIMARY_ACTION_CLASS =
  'rounded-[var(--gr-r-md)] bg-[var(--gr-accent)] px-4 py-2 text-[13px] font-medium text-[var(--gr-on-accent)] shadow-[var(--gr-shadow-control)] transition-colors duration-[var(--gr-duration-fast)] ease-[var(--gr-ease-breath)] hover:bg-[var(--gr-accent-hover)]';

/** 路由入口：构建期常量决定数据源。演示构建使用内存数据，接口构建访问真实后端。 */
export function V2WorkspacePreview() {
  return IS_API ? <ApiV2Workspace /> : <DemoV2Workspace />;
}

export function DemoV2Workspace() {
  const store = useDemoV2Store();
  return <V2WorkspaceShell store={store} />;
}

export function ApiV2Workspace() {
  const queryClient = useMemo(() => createAppQueryClient(), []);
  return (
    <QueryClientProvider client={queryClient}>
      <ApiV2WorkspaceInner />
    </QueryClientProvider>
  );
}

function ApiV2WorkspaceInner() {
  const store = useApiV2Store();
  return <V2WorkspaceShell store={store} />;
}

/** 数据源读取失败或还没有目标时的居中提示；下一步动作由调用方给出。 */
function WorkspaceMessage({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex h-full items-center justify-center px-6 py-8">
      <div className="gr-v2-card w-full max-w-[420px] rounded-2xl p-6 text-center sm:p-8" role="status">
        <h2 className="text-[16px] font-semibold text-[var(--m3-on-surface)]">{title}</h2>
        {description && (
          <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--m3-on-surface-variant)]">{description}</p>
        )}
        {children && <div className="mt-5 flex justify-center">{children}</div>}
      </div>
    </div>
  );
}

function V2WorkspaceShell({ store }: { store: V2WorkspaceStore }) {
  const { userLabel } = useDemoSession();
  const {
    goals,
    allTasks,
    activeGoalId,
    logs,
    sessions,
    chatLoading,
    chatSession,
    canUndoApply,
    loading,
    loadError,
    sessionExpired,
    generating,
    capabilities,
    analytics,
    replyingSessionId,
    streamingText,
    selectGoal: setActiveGoalId,
    selectSession: setActiveSessionId,
    createGoal,
    newChat,
    confirmProposal: handleConfirmProposal,
    rejectProposal: handleRejectProposal,
    undoProposal: handleUndoProposal,
    removeProposalDiff: handleRemoveGhostDiff,
    setTaskStatus: handleStatusChange,
    toggleTaskComplete: handleQuickToggleComplete,
    shiftTaskDate: handleShiftTaskDate,
    addTask: handleAddTask,
    addExecutionLog: handleAddLog,
    sendRoutePrompt,
    sendChat,
    confirmInlineAction: handleConfirmInlineAction,
    retryReply: handleRetryReply,
    startPlanning,
    retryLoad,
  } = store;

  const { dark, toggle: toggleTheme } = useThemeMode();
  const [nav, setNav] = useState<M3Nav>('goal');
  const [goalSubTab, setGoalSubTab] = useState<GoalSubTab>('graph');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [addingGoal, setAddingGoal] = useState(false);
  const [goalDialogOpen, setGoalDialogOpen] = useState(false);
  const [newGoalTitle, setNewGoalTitle] = useState('');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [attachedTask, setAttachedTask] = useState<V2TaskItem | null>(null);
  const [copilotReply, setCopilotReply] = useState<string | null>(null);
  const [sendingPrompt, setSendingPrompt] = useState(false);

  const tasks = allTasks;
  const activeGoal = goals.find((g) => g.id === activeGoalId) ?? goals[0];
  const activeGoalTasks = store.tasks;
  const activeGoalLogs = logs;
  const activeSession = chatSession;
  const selectedTask = selectedTaskId ? tasks.find((t) => t.id === selectedTaskId) ?? null : null;
  const attentionCount = tasks.filter((t) => t.status === 'BLOCKED' || t.dueBadge === 'overdue').length;
  const proposal = store.proposal ?? emptyProposalFor(activeGoal?.id ?? '');

  // Global Keyboard Shortcuts: Cmd/Ctrl+K opens Command Palette, Esc closes Drawer / Palette
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      } else if (e.key === 'Escape' && !e.isComposing) {
        if (cmdOpen) setCmdOpen(false);
        else if (selectedTaskId) setSelectedTaskId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cmdOpen, selectedTaskId]);

  const handleCreateGoal = async (e: FormEvent) => {
    e.preventDefault();
    if (!newGoalTitle.trim()) return;
    const created = await createGoal({
      title: newGoalTitle,
      category: '个人目标',
      priority: '中',
      dueDate: '2027-03-31',
      weeklyAvailableMinutes: 240,
      completionCriteria: '',
    });
    if (!created) return;
    setNewGoalTitle('');
    setAddingGoal(false);
    setMobileMenuOpen(false);
    setNav('goal');
  };

  const handleNewChat = async () => {
    await newChat();
    setNav('chat');
    setMobileMenuOpen(false);
  };

  const handleSendChat = async (content: string) => {
    const sent = await sendChat(content);
    if (sent) setAttachedTask(null);
    return sent;
  };

  const handleSendRoutePrompt = async (text: string) => {
    setSendingPrompt(true);
    try {
      setCopilotReply(await sendRoutePrompt(text));
    } finally {
      setSendingPrompt(false);
    }
  };

  const openAssistant = () => {
    setNav('chat');
    setMobileMenuOpen(false);
  };

  const renderSidebar = (forceExpanded: boolean) => {
    const expanded = forceExpanded ? true : sidebarOpen;
    return (
      <div
        className="flex h-full flex-col border-r border-[var(--gr-border)] bg-[var(--gr-sidebar)] text-[var(--gr-text)]"
      >
        <div className={`flex h-14 items-center ${expanded ? 'justify-between px-3.5' : 'justify-center'}`}>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => (forceExpanded ? setMobileMenuOpen(false) : setSidebarOpen((v) => !v))}
              aria-label={expanded ? '收起导航栏' : '展开导航栏'}
              className="rounded-[var(--gr-r-sm)] p-1.5 text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)]"
            >
              {forceExpanded ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
            {expanded && (
              <span className="inline-flex items-center gap-2 text-[15px] font-semibold tracking-[-0.02em]">
                <span className="flex h-6 w-6 items-center justify-center rounded-[var(--gr-r-xs)] bg-[var(--gr-accent)] text-[var(--gr-on-accent)]">
                  <Sparkles className="h-3.5 w-3.5" />
                </span>
                GoalRoute
              </span>
            )}
          </div>
        </div>

        <nav aria-label="主导航" className="mt-1 space-y-0.5 px-2.5">
          <button
            type="button"
            onClick={() => {
              setNav('today');
              setMobileMenuOpen(false);
            }}
            className={`flex w-full items-center rounded-[var(--gr-r-md)] py-2 text-[13px] font-medium transition-colors ${
              expanded ? 'justify-between px-3' : 'justify-center px-0'
            }`}
            style={{
              backgroundColor: nav === 'today' ? 'var(--gr-accent-soft)' : 'transparent',
              color: nav === 'today' ? 'var(--gr-accent-ink)' : 'var(--gr-text-secondary)',
            }}
          >
            <span className="flex items-center gap-2.5 truncate">
              <CalendarCheck2 className="h-4 w-4 shrink-0" />
              {expanded && <span>今天</span>}
            </span>
            {expanded && attentionCount > 0 && (
              <span className="gr-v2-nums rounded-[var(--gr-r-xs)] bg-[var(--gr-danger-soft)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--gr-danger)]">
                {attentionCount}
              </span>
            )}
          </button>

          {capabilities.chat && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setNav('chat');
                setMobileMenuOpen(false);
              }}
              className={`flex min-w-0 flex-1 items-center rounded-[var(--gr-r-md)] py-2 text-[13px] font-medium transition-colors ${
                expanded ? 'gap-2.5 px-3' : 'justify-center px-0'
              }`}
              style={{
                backgroundColor: nav === 'chat' ? 'var(--gr-accent-soft)' : 'transparent',
                color: nav === 'chat' ? 'var(--gr-accent-ink)' : 'var(--gr-text-secondary)',
              }}
            >
              <MessageSquare className="h-4 w-4 shrink-0" />
              {expanded && <span className="truncate">规划助手</span>}
            </button>
            {expanded && capabilities.chat && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => void handleNewChat()}
                    aria-label="新建规划对话"
                    className="rounded-[var(--gr-r-sm)] p-1.5 text-[var(--gr-text-muted)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="right">新建规划对话</TooltipContent>
              </Tooltip>
            )}
          </div>
          )}

          <button
            type="button"
            onClick={() => {
              setNav('settings');
              setMobileMenuOpen(false);
            }}
            className={`flex w-full items-center rounded-[var(--gr-r-md)] py-2 text-[13px] font-medium transition-colors ${
              expanded ? 'gap-2.5 px-3' : 'justify-center px-0'
            }`}
            style={{
              backgroundColor: nav === 'settings' ? 'var(--gr-accent-soft)' : 'transparent',
              color: nav === 'settings' ? 'var(--gr-accent-ink)' : 'var(--gr-text-secondary)',
            }}
          >
            <Settings className="h-4 w-4 shrink-0" />
            {expanded && <span>设置</span>}
          </button>
        </nav>

        <div className="gr-v2-scroll mt-6 flex-1 overflow-y-auto px-2.5">
          {expanded && (
            <div className="flex items-center justify-between px-3 pb-1.5">
              <span className="text-[11.5px] font-medium text-[var(--gr-text-muted)]">我的目标</span>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() =>
                      capabilities.goalCreation === 'inline' ? setAddingGoal((v) => !v) : setGoalDialogOpen(true)
                    }
                    aria-label="新建目标"
                    className="rounded-[var(--gr-r-xs)] p-0.5 text-[var(--gr-text-muted)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="right">新建目标</TooltipContent>
              </Tooltip>
            </div>
          )}

          {expanded && addingGoal && capabilities.goalCreation === 'inline' && (
            <form onSubmit={handleCreateGoal} className="mb-2 px-1">
              <input
                type="text"
                autoFocus
                value={newGoalTitle}
                onChange={(e) => setNewGoalTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
                    setAddingGoal(false);
                    setNewGoalTitle('');
                  }
                }}
                placeholder="输入新目标名称后回车…"
                className="w-full rounded-[var(--gr-r-sm)] border border-[var(--gr-accent)] bg-[var(--gr-surface)] px-2.5 py-1.5 text-[12.5px] text-[var(--gr-text)] outline-none"
              />
            </form>
          )}

          <div className="space-y-1">
            {goals.map((g) => {
              const active = nav === 'goal' && g.id === activeGoal.id;
              const doneCount = g.completedTasks;
              const gTaskCount = g.totalTasks;
              const hasPending = proposal.status === 'PENDING_REVIEW' && proposal.goalId === g.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  aria-label={g.title}
                  onClick={() => {
                    setActiveGoalId(g.id);
                    setNav('goal');
                    setMobileMenuOpen(false);
                  }}
                  className={`flex w-full items-start rounded-[var(--gr-r-md)] py-2 text-left text-[12.5px] transition-colors ${
                    expanded ? 'justify-between gap-2 px-3' : 'justify-center px-0'
                  }`}
                  style={{
                    backgroundColor: active ? 'var(--gr-accent-soft)' : 'transparent',
                    color: active ? 'var(--gr-accent-ink)' : 'var(--gr-text-secondary)',
                    fontWeight: active ? 600 : 400,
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
                        {doneCount}/{gTaskCount}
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

        <div
          className={`mt-auto border-t border-[var(--gr-border)] py-3 ${expanded ? 'px-3.5' : 'flex justify-center'}`}
        >
          <div className={`flex items-center ${expanded ? 'justify-between' : 'justify-center'}`}>
            {expanded && (
              <span className="truncate text-xs font-medium text-[var(--gr-text-secondary)]">
                {IS_API ? userLabel.split(' <')[0] : 'Tianhua'}
              </span>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={dark ? '切换浅色模式' : '切换深色模式'}
              className="rounded-[var(--gr-r-sm)] p-1.5 text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)]"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <TooltipProvider delayDuration={250}>
      <div
        className="gr-v2 flex h-screen w-full overflow-hidden"
        data-v2-theme={dark ? 'dark' : 'light'}
      >
      <aside
        className={`hidden shrink-0 transition-all duration-200 lg:block ${
          sidebarOpen ? 'w-[248px]' : 'w-[72px]'
        }`}
      >
        {renderSidebar(false)}
      </aside>

      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="w-[272px] max-w-[82vw]">{renderSidebar(true)}</div>
          <button type="button" aria-label="关闭遮罩" onClick={() => setMobileMenuOpen(false)} className="flex-1 bg-[var(--gr-overlay)]" />
        </div>
      )}

      <div className="relative flex min-w-0 flex-1 flex-col">
        <header
          className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--gr-border)] bg-[var(--gr-sidebar)] px-3 lg:hidden"
        >
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="打开导航菜单"
            className="rounded-[var(--gr-r-sm)] p-2 text-[var(--gr-text)]"
          >
            <Menu className="h-4 w-4" />
          </button>
          <span className="text-[15px] font-semibold tracking-[-0.02em]">GoalRoute</span>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="切换主题"
            className="rounded-[var(--gr-r-sm)] p-2 text-[var(--gr-text-secondary)]"
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </header>

        <main className="min-h-0 flex-1 overflow-hidden">
          {loadError && (
            <WorkspaceMessage title={loadError}>
              {sessionExpired ? (
                <Link to="/login" className={PRIMARY_ACTION_CLASS}>
                  重新登录
                </Link>
              ) : (
                <button type="button" onClick={retryLoad} className={PRIMARY_ACTION_CLASS}>
                  重试
                </button>
              )}
            </WorkspaceMessage>
          )}
          {!loadError && loading && (
            <div role="status" className="flex h-full items-center justify-center gap-2 text-[13px] text-[var(--gr-text-secondary)]">
              <Sparkles className="h-4 w-4 animate-spin" />
              正在读取目标与计划…
            </div>
          )}
          {!loadError && !loading && nav === 'goal' && !activeGoal && (
            <WorkspaceMessage title="还没有目标" description="先创建一个目标，再回到这里查看路线与排期。">
              <button type="button" onClick={() => setGoalDialogOpen(true)} className={PRIMARY_ACTION_CLASS}>
                新建第一个目标
              </button>
            </WorkspaceMessage>
          )}
          {!loadError && !loading && nav === 'goal' && activeGoal && (
            <LivingRouteView
              goal={activeGoal}
              tasks={activeGoalTasks}
              logs={activeGoalLogs}
              proposal={proposal}
              dark={dark}
              subTab={goalSubTab}
              onChangeSubTab={setGoalSubTab}
              selectedTaskId={selectedTaskId}
              canUndoApply={canUndoApply}
              sendingPrompt={sendingPrompt || generating}
              copilotReply={sendingPrompt ? '规划助手正在按指令起草调整方案…' : copilotReply}
              onDismissCopilotReply={() => setCopilotReply(null)}
              onOpenCommandPalette={() => setCmdOpen(true)}
              onSelectTask={(taskId) => setSelectedTaskId((prev) => (prev === taskId ? null : taskId))}
              onToggleComplete={handleQuickToggleComplete}
              onShiftTaskDate={handleShiftTaskDate}
              onAddTask={handleAddTask}
              canAddTask={capabilities.quickAddTask}
              onAskAssistant={capabilities.chat ? openAssistant : startPlanning}
              showSimulation={capabilities.simulation}
              labelsFromData={IS_API}
                showReview={capabilities.review}
                analytics={analytics}
              onRemoveGhostDiff={handleRemoveGhostDiff}
              onConfirmProposal={handleConfirmProposal}
              onUndoProposal={() => handleUndoProposal()}
              onRejectProposal={handleRejectProposal}
              onSendRoutePrompt={handleSendRoutePrompt}
            />
          )}
          {!loadError && !loading && nav === 'today' && (
            <TodayFocusView
              tasks={tasks}
              goals={goals}
              proposal={proposal}
              selectedTaskId={selectedTaskId}
              onSelectTask={(taskId) => setSelectedTaskId(taskId)}
              onToggleComplete={handleQuickToggleComplete}
              onOpenRouteProposal={() => {
                // 待确认方案属于哪个目标，就打开哪个目标的路线
                setActiveGoalId(proposal.goalId);
                setNav('goal');
              }}
            />
          )}
          {!loadError && !loading && nav === 'chat' && (
            <AssistantChatWorkspace
              session={activeSession}
              sessions={sessions}
              goals={goals}
              attachedTask={attachedTask}
              onSelectSession={setActiveSessionId}
              onClearAttachedTask={() => setAttachedTask(null)}
              onSendMessage={handleSendChat}
              onConfirmInlineAction={handleConfirmInlineAction}
              onNewSession={() => void handleNewChat()}
              onRetryReply={handleRetryReply}
              onOpenRoutePreview={() => {
                if (activeSession?.goalId) setActiveGoalId(activeSession.goalId);
                setNav('goal');
              }}
              userLabel={IS_API ? userLabel.split(' <')[0] : 'Tianhua'}
              loading={chatLoading}
              replying={activeSession !== null && replyingSessionId === activeSession.id}
              streamingText={activeSession !== null && replyingSessionId === activeSession.id ? (streamingText ?? null) : null}
            />
          )}
          {nav === 'settings' && <SettingsV2View />}
        </main>

        {/* Drawer Backdrop & Panel */}
        <AnimatePresence>
          {selectedTask && (
            <>
              <motion.button
                key="drawer-backdrop"
                type="button"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                aria-label="点击遮罩关闭任务面板"
                onClick={() => setSelectedTaskId(null)}
                className="fixed inset-0 z-30 bg-[var(--gr-overlay)]"
              />
              <motion.div
                key="drawer-panel"
                initial={{ x: 420, opacity: 0.6 }}
                animate={{ x: 0, opacity: 1 }}
                exit={{ x: 420, opacity: 0 }}
                transition={{ duration: 0.24, ease: [0.32, 0.72, 0, 1] }}
                className="fixed inset-y-0 right-0 z-40 w-full max-w-[404px] sm:inset-y-3 sm:right-3 sm:overflow-hidden sm:rounded-[var(--gr-r-xl)]"
                style={{ boxShadow: 'var(--gr-shadow-popover)' }}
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
                  onAskAssistant={
                    capabilities.chat
                      ? (task) => {
                          setAttachedTask(task);
                          setSelectedTaskId(null);
                          setNav('chat');
                        }
                      : undefined
                  }
                />
              </motion.div>
            </>
          )}
        </AnimatePresence>

        {/* Raycast / Vercel cmdk Command Palette (⌘K) */}
        <GoalCreateDialog
          open={goalDialogOpen}
          onClose={() => setGoalDialogOpen(false)}
          onCreate={async (input) => {
    const saved = await createGoal(input);
    if (saved) setGoalSubTab('graph');
    return saved;
  }}
        />

        <CommandPaletteV2
          open={cmdOpen}
          showChatActions={capabilities.chat}
          showReview={capabilities.review}
          goals={goals}
          hasPendingProposal={proposal.status === 'PENDING_REVIEW'}
          onClose={() => setCmdOpen(false)}
          onSelectGoal={(id) => {
            setActiveGoalId(id);
            setNav('goal');
          }}
          onSwitchSubTab={(tab) => {
            setNav('goal');
            setGoalSubTab(tab);
          }}
          onToggleTheme={toggleTheme}
          onApplyProposal={handleConfirmProposal}
          onNewChat={() => void handleNewChat()}
        />

        <nav
          aria-label="移动端底栏导航"
          className="grid h-15 shrink-0 auto-cols-fr grid-flow-col border-t border-[var(--gr-border)] bg-[var(--gr-sidebar)] lg:hidden"
        >
          {[
            { id: 'goal' as const, label: '星图', icon: FolderKanban },
            { id: 'today' as const, label: '今天', icon: CalendarCheck2 },
            { id: 'chat' as const, label: '规划助手', icon: MessageSquare },
            { id: 'settings' as const, label: '设置', icon: Settings },
          ]
            .filter((item) => item.id !== 'chat' || capabilities.chat)
            .map((item) => {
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
    </TooltipProvider>
  );
}
