import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from 'react';
import { Link, useSearchParams } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowUpRight,
  BrainCircuit,
  CalendarRange,
  Clapperboard,
  Compass,
  FolderKanban,
  GitBranch,
  Layers,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  Plus,
  Search,
  Settings,
  Sparkles,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  dismissPatrolAlert,
  getCognitiveProfile,
  getPatrolAlerts,
  HttpError,
  seedDemoData,
} from '../../api/client';
import { resetMock20State } from '../../api/mock20';
import type { CognitiveProfileDto, PatrolAlertDto } from '../../api/types20';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../../components/ui/tooltip';
import { IS_API } from '../../data/source';
import { useDemoSession } from '../../session';
import { createAppQueryClient } from '../../shared/api/queryClient';
import { useImeGuard } from '../../shared/hooks/useImeGuard';
import { GR_REDUCED_FADE, GR_SPRINGS } from '../../shared/motion/motionTokens';
import { GlowCard, SlidingNumber, ThemeToggle } from '../../shared/motion/Primitives';
import { useThemeMode } from '../../theme';
import { addDays, todayISO } from '../../utils/due';
import { AssistantChatWorkspace } from '../assistant/AssistantChatWorkspace';
import type { GoalRouteWhiteboxEvent } from '../assistant/agui/wsClient';
import type { GoalRouteCustomEvent } from '../glassbox/types';
import { TaskExecutionDrawer } from '../execution/TaskExecutionDrawer';
import { GoalCreateDialog } from '../goals/GoalCreateDialog';
import { emptyProposalFor } from '../goals/goalMappers';
import { LivingRouteView, type GoalSubTab } from '../goals/LivingRouteView';
import { SettingsView } from '../goals/WorkspaceSecondaryViews';
import { CommandPalette } from './CommandPalette';
import type { V2TaskItem } from './demoData';
import { DirectorBar, type DirectorNavigationTarget } from './DirectorBar';
import {
  getSlotRegistry,
  subscribeSlotRegistry,
  type AgentHubTab,
  type GlassboxStudioView,
} from './slotRegistry';
import { TodayBentoCockpit, type QuickCapturePayload } from './TodayBentoCockpit';
import { useApiWorkspaceStore } from './useApiWorkspaceStore';
import { useDemoWorkspaceStore } from './useDemoWorkspaceStore';
import type { V2WorkspaceStore } from './workspaceStore';

export type WorkspaceSpace = 'today' | 'route' | 'studio' | 'agent-hub' | 'settings';

const VALID_SPACES = new Set<WorkspaceSpace>(['today', 'route', 'studio', 'agent-hub', 'settings']);
const VALID_SUBTABS = new Set<GoalSubTab>(['graph', 'timeline', 'calendar', 'review', 'learning']);

const SPACE_META: Record<WorkspaceSpace, { label: string; subtitle: string }> = {
  today: { label: '今日驾驶舱', subtitle: 'Bento 优先级 · 速记捕获 · 巡检' },
  route: { label: '路线与日历', subtitle: '活态星图 · 时间轴 · 跨目标日历' },
  studio: { label: '目标组合与演播室', subtitle: '多目标总览 · 白盒神经符号演播室' },
  'agent-hub': { label: '个人智能体中枢', subtitle: '认知孪生 · 情景记忆 · 感知通道' },
  settings: { label: '设置', subtitle: '外观主题 · 模型配置 · 排期保护' },
};

const PRIMARY_ACTION_CLASS =
  'rounded-[var(--gr-r-md)] bg-[var(--gr-accent)] px-4 py-2 text-[13px] font-medium text-[var(--gr-on-accent)] shadow-[var(--gr-shadow-control)] transition-colors duration-[var(--gr-duration-fast)] ease-[var(--gr-ease-breath)] hover:bg-[var(--gr-accent-hover)]';

const KEYCAP_CLASS = 'gr-kbd gr-v2-mono text-[10px]';

/** 路由入口：构建期常量决定数据源。演示构建使用内存数据，接口构建访问真实后端。 */
export function WorkspaceApp() {
  return IS_API ? <ApiWorkspace /> : <DemoWorkspace />;
}

export function DemoWorkspace() {
  const store = useDemoWorkspaceStore();
  return <WorkspaceShellInner store={store} />;
}

export function ApiWorkspace() {
  const queryClient = useMemo(() => createAppQueryClient(), []);
  return (
    <QueryClientProvider client={queryClient}>
      <ApiWorkspaceInner />
    </QueryClientProvider>
  );
}

function ApiWorkspaceInner() {
  const store = useApiWorkspaceStore();
  return <WorkspaceShellInner store={store} />;
}

/** 数据源读取失败或还没有目标时的居中提示；下一步动作由调用方给出。 */
function WorkspaceMessage({
  heading,
  description,
  children,
}: {
  heading: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex h-full items-center justify-center px-6 py-8">
      <div className="gr-surface-card w-full max-w-[420px] rounded-2xl p-6 text-center sm:p-8" role="status">
        <h2 className="text-[16px] font-semibold text-[var(--gr-text)]">{heading}</h2>
        {description && (
          <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--gr-text-secondary)]">{description}</p>
        )}
        {children && <div className="mt-5 flex justify-center">{children}</div>}
      </div>
    </div>
  );
}

function WorkspaceShellInner({ store }: { store: V2WorkspaceStore }) {
  const { userLabel } = useDemoSession();
  const { dark, toggle: toggleTheme } = useThemeMode();
  const reduced = useReducedMotion();
  const { isImeEvent, onCompositionStart, onCompositionEnd } = useImeGuard();
  const slotRegistry = useSyncExternalStore(subscribeSlotRegistry, getSlotRegistry, getSlotRegistry);
  const [searchParams, setSearchParams] = useSearchParams();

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
    chatWhiteboxEvents,
    chatStreamState,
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

  // URL-synced space, task drawer (?task=...), and right AI copilot split (?copilot=1)
  const rawSpace = searchParams.get('space') as WorkspaceSpace | null;
  const activeSpace: WorkspaceSpace = rawSpace && VALID_SPACES.has(rawSpace) ? rawSpace : 'today';
  const rawTab = searchParams.get('tab') as GoalSubTab | null;
  const [goalSubTab, setGoalSubTabState] = useState<GoalSubTab>(
    rawTab && VALID_SUBTABS.has(rawTab) ? rawTab : 'graph',
  );
  const selectedTaskId = searchParams.get('task');
  const copilotOpen = capabilities.chat && searchParams.get('copilot') === '1';
  const directorOpen = searchParams.get('director') === '1';

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [addingGoal, setAddingGoal] = useState(false);
  const [goalDialogOpen, setGoalDialogOpen] = useState(false);
  const [newGoalTitle, setNewGoalTitle] = useState('');
  const [attachedTask, setAttachedTask] = useState<V2TaskItem | null>(null);
  const [copilotReply, setCopilotReply] = useState<string | null>(null);
  const [sendingPrompt, setSendingPrompt] = useState(false);
  const [studioView, setStudioView] = useState<GlassboxStudioView>('sandbox');
  const [agentHubTab, setAgentHubTab] = useState<AgentHubTab>('cognitive');
  const [whiteboxEvents, setWhiteboxEvents] = useState<GoalRouteCustomEvent[]>([]);

  const handleWhiteboxEvent = useCallback((event: GoalRouteWhiteboxEvent) => {
    setWhiteboxEvents((prev) => [...prev.slice(-59), event as unknown as GoalRouteCustomEvent]);
  }, []);

  const mergedWhiteboxEvents = useMemo<GoalRouteCustomEvent[]>(() => {
    const live = (chatWhiteboxEvents ?? []) as unknown as GoalRouteCustomEvent[];
    if (live.length === 0) return whiteboxEvents;
    if (whiteboxEvents.length === 0) return live;
    return [...live, ...whiteboxEvents].slice(-60);
  }, [chatWhiteboxEvents, whiteboxEvents]);
  const [patrolAlerts, setPatrolAlerts] = useState<PatrolAlertDto[]>([]);
  const [cognitiveProfile, setCognitiveProfile] = useState<CognitiveProfileDto | null>(null);

  const navigateSpace = useCallback(
    (space: WorkspaceSpace) => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        if (space === 'today') next.delete('space');
        else next.set('space', space);
        return next;
      });
      setMobileMenuOpen(false);
    },
    [setSearchParams],
  );

  const setGoalSubTab = useCallback(
    (tab: GoalSubTab) => {
      setGoalSubTabState(tab);
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set('space', 'route');
        next.set('tab', tab);
        return next;
      });
    },
    [setSearchParams],
  );

  const setSelectedTaskId = useCallback(
    (taskId: string | null) => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        if (taskId) next.set('task', taskId);
        else next.delete('task');
        return next;
      });
    },
    [setSearchParams],
  );

  const toggleSelectedTask = useCallback(
    (taskId: string) => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        if (prev.get('task') === taskId) next.delete('task');
        else next.set('task', taskId);
        return next;
      });
    },
    [setSearchParams],
  );

  const setCopilotOpen = useCallback(
    (force?: boolean) => {
      if (!capabilities.chat) return;
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        const willOpen = force ?? prev.get('copilot') !== '1';
        if (willOpen) next.set('copilot', '1');
        else next.delete('copilot');
        return next;
      });
    },
    [capabilities.chat, setSearchParams],
  );

  const setDirectorOpen = useCallback(
    (force?: boolean) => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        const willOpen = force ?? prev.get('director') !== '1';
        if (willOpen) next.set('director', '1');
        else next.delete('director');
        return next;
      });
    },
    [setSearchParams],
  );

  const handleDirectorNavigate = useCallback(
    (target: DirectorNavigationTarget) => {
      if (target.subTab) {
        setGoalSubTabState(target.subTab);
      }
      if (target.studioView) {
        setStudioView(target.studioView);
      }
      if (target.agentHubTab) {
        setAgentHubTab(target.agentHubTab);
      }
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        if (target.space === 'today') next.delete('space');
        else next.set('space', target.space);
        if (target.space === 'route' && target.subTab) {
          next.set('tab', target.subTab);
        }
        if (target.openCopilot && capabilities.chat) {
          next.set('copilot', '1');
        } else if (target.openCopilot === false) {
          next.delete('copilot');
        }
        return next;
      });
      setMobileMenuOpen(false);
    },
    [capabilities.chat, setSearchParams],
  );

  // Sync subTab when ?tab changes via browser history
  useEffect(() => {
    if (rawTab && VALID_SUBTABS.has(rawTab) && rawTab !== goalSubTab) {
      setGoalSubTabState(rawTab);
    }
  }, [rawTab, goalSubTab]);

  // Keep browser tab title synchronized with the active workspace space
  useEffect(() => {
    document.title = `${SPACE_META[activeSpace].label} · GoalRoute 2.0`;
  }, [activeSpace]);

  const refreshCognitiveAndPatrol = useCallback(async () => {
    const [alertsResult, profileResult] = await Promise.allSettled([
      getPatrolAlerts(true),
      getCognitiveProfile(),
    ]);
    if (alertsResult.status === 'fulfilled') {
      setPatrolAlerts(alertsResult.value.items);
    }
    if (profileResult.status === 'fulfilled') {
      setCognitiveProfile(profileResult.value);
    }
  }, []);

  const handleDataSeeded = useCallback(async () => {
    retryLoad();
    await refreshCognitiveAndPatrol();
  }, [refreshCognitiveAndPatrol, retryLoad]);

  const handleSeedDemoData = useCallback(async () => {
    try {
      if (IS_API) {
        const result = await seedDemoData();
        await handleDataSeeded();
        const logPart = result.logCount > 0 ? `、${result.logCount} 条执行日志` : '';
        toast.success(
          `已载入 2.0 演示数据：${result.goalCount} 个目标、${result.taskCount} 项任务${logPart}`,
          { position: 'top-right' },
        );
      } else {
        resetMock20State();
        await handleDataSeeded();
        toast.success('已载入 2.0 演示数据', { position: 'top-right' });
      }
    } catch (error) {
      if (error instanceof HttpError && (error.status === 401 || error.status === 403)) {
        toast.error('载入演示数据失败：当前未登录或会话已过期，请登录后重试', {
          position: 'top-right',
        });
      } else if (error instanceof Error) {
        toast.error(`载入演示数据失败：${error.message}`, { position: 'top-right' });
      } else {
        toast.error('载入演示数据失败，请稍后重试', { position: 'top-right' });
      }
    }
  }, [handleDataSeeded]);

  // Fetch patrol alerts + cognitive profile once for top bar pulse & Bento cockpit
  useEffect(() => {
    let alive = true;
    void getPatrolAlerts(true)
      .then((res) => {
        if (alive) setPatrolAlerts(res.items);
      })
      .catch(() => {
        // 离线或单测环境优雅降级
      });
    void getCognitiveProfile()
      .then((res) => {
        if (alive) setCognitiveProfile(res);
      })
      .catch(() => {
        // 离线或单测环境优雅降级
      });
    return () => {
      alive = false;
    };
  }, []);

  const tasks = allTasks;
  const activeGoal = goals.find((g) => g.id === activeGoalId) ?? goals[0];
  const activeGoalTasks = store.tasks;
  const activeGoalLogs = logs;
  const activeSession = chatSession;
  const selectedTask = selectedTaskId ? tasks.find((t) => t.id === selectedTaskId) ?? null : null;
  const attentionCount = tasks.filter((t) => t.status === 'BLOCKED' || t.dueBadge === 'overdue').length;
  const openAlerts = useMemo(() => patrolAlerts.filter((a) => a.status === 'OPEN'), [patrolAlerts]);
  const proposal = store.proposal ?? emptyProposalFor(activeGoal?.id ?? '');

  const weeklySummary = useMemo(() => {
    const cap = goals.reduce((sum, g) => sum + (g.weeklyCapacityMinutes || 240), 0) || 240;
    const planned = tasks
      .filter((t) => t.status !== 'COMPLETED')
      .reduce((sum, t) => sum + t.plannedMinutes, 0);
    return { cap, planned, pct: Math.min(100, Math.round((planned / cap) * 100)) };
  }, [goals, tasks]);

  // Global Shortcuts: ⌘K Command Palette, ⌘J / ⌘I Copilot Split, ⌘\ Sidebar Rail, Esc Layered Close (IME-guarded)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isImeEvent(e)) return;
      const lower = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && lower === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && (lower === 'j' || lower === 'i')) {
        if (!capabilities.chat) return;
        e.preventDefault();
        setCopilotOpen();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === '\\') {
        e.preventDefault();
        setSidebarOpen((v) => !v);
        return;
      }
      if (e.key === 'Escape') {
        if (cmdOpen) {
          setCmdOpen(false);
        } else if (selectedTaskId) {
          setSelectedTaskId(null);
        } else if (copilotOpen) {
          setCopilotOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [capabilities.chat, cmdOpen, copilotOpen, isImeEvent, selectedTaskId, setCopilotOpen, setSelectedTaskId]);

  const handleDismissAlert = async (alertId: string) => {
    try {
      await dismissPatrolAlert(alertId);
    } catch {
      // 容错本地移除
    }
    setPatrolAlerts((prev) => prev.filter((item) => item.alertId !== alertId));
    toast('已忽略该巡检提醒');
  };

  const handleCreateGoal = async (e: FormEvent) => {
    e.preventDefault();
    if (!newGoalTitle.trim()) return;
    const created = await createGoal({
      title: newGoalTitle,
      category: '个人目标',
      priority: '中',
      dueDate: addDays(todayISO(), 90),
      weeklyAvailableMinutes: 240,
      completionCriteria: '',
    });
    if (!created) return;
    setNewGoalTitle('');
    setAddingGoal(false);
    setMobileMenuOpen(false);
    navigateSpace('route');
    setGoalSubTabState('graph');
  };

  const handleNewChat = async () => {
    await newChat();
    setCopilotOpen(true);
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

  const handleQuickCapture = async (payload: QuickCapturePayload) => {
    if (payload.goalId && payload.goalId !== activeGoalId) {
      setActiveGoalId(payload.goalId);
    }
    if (capabilities.quickAddTask) {
      await handleAddTask(payload.title, payload.dueDate, payload.plannedMinutes);
      return;
    }
    if (capabilities.chat) {
      setCopilotOpen(true);
      await handleSendChat(`请帮我将这项任务纳入排期草案：${payload.rawText}`);
    }
  };

  const handleSendToCopilot = async (text: string, task?: V2TaskItem) => {
    if (task) setAttachedTask(task);
    setCopilotOpen(true);
    if (text.trim()) {
      await handleSendChat(text.trim());
    }
  };

  const openStudioView = (view: GlassboxStudioView, goalId?: string) => {
    if (goalId) setActiveGoalId(goalId);
    setStudioView(view);
    navigateSpace('studio');
  };

  const openAgentHubView = (tab: AgentHubTab) => {
    setAgentHubTab(tab);
    navigateSpace('agent-hub');
  };

  const openAssistant = () => {
    setCopilotOpen(true);
    setMobileMenuOpen(false);
  };

  const GlassboxSlot = slotRegistry.glassboxStudioSlot;
  const AgentHubSlot = slotRegistry.agentHubSlot;
  const displayUserLabel = IS_API ? userLabel.split(' <')[0] : 'Tianhua';

  const renderSidebar = (forceExpanded: boolean) => {
    const expanded = forceExpanded ? true : sidebarOpen;
    const navItems: Array<{
      id: WorkspaceSpace;
      label: string;
      icon: typeof Compass;
      badge?: number;
    }> = [
      { id: 'today', label: '今日驾驶舱', icon: Compass, badge: attentionCount > 0 ? attentionCount : undefined },
      { id: 'route', label: '路线与日历', icon: GitBranch },
      { id: 'studio', label: '目标组合与演播室', icon: Layers },
    ];

    return (
      <div className="flex h-full flex-col border-r border-[var(--gr-border)] bg-[var(--bg-sidebar,var(--gr-sidebar))] text-[var(--gr-text)]">
        {/* Brand + Rail Collapse */}
        <div className={`flex h-12 items-center ${expanded ? 'justify-between px-3.5' : 'justify-center'}`}>
          {expanded && (
            <span className="inline-flex items-center gap-2 text-[14.5px] font-semibold tracking-[-0.02em]">
              <span className="flex h-6 w-6 items-center justify-center rounded-[var(--gr-r-xs)] bg-[var(--gr-accent)] text-[var(--gr-on-accent)] shadow-[var(--gr-shadow-control)]">
                <Sparkles className="h-3.5 w-3.5" />
              </span>
              <span>GoalRoute</span>
              <span className="gr-v2-mono rounded-[4px] border border-[var(--gr-border)] px-1 py-0.5 text-[9.5px] font-medium text-[var(--gr-text-muted)]">
                2.0
              </span>
            </span>
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => (forceExpanded ? setMobileMenuOpen(false) : setSidebarOpen((v) => !v))}
                aria-label={expanded ? '收起导航栏' : '展开导航栏'}
                className="rounded-[var(--gr-r-sm)] p-1.5 text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
              >
                {forceExpanded ? (
                  <X className="h-4 w-4" />
                ) : expanded ? (
                  <PanelLeftClose className="h-4 w-4" />
                ) : (
                  <PanelLeftOpen className="h-4 w-4" />
                )}
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">{expanded ? '收起侧栏 (⌘\\)' : '展开侧栏 (⌘\\)'}</TooltipContent>
          </Tooltip>
        </div>

        {/* Quick Search Trigger */}
        {expanded && (
          <div className="px-3 pb-2">
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              aria-label="打开命令中枢"
              className="flex w-full items-center justify-between gap-2 rounded-[var(--gr-r-md)] border border-[var(--gr-border)] bg-[var(--gr-surface)]/75 px-2.5 py-1.5 text-[12px] text-[var(--gr-text-muted)] transition-colors hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)]"
            >
              <span className="inline-flex items-center gap-2 truncate">
                <Search className="h-3.5 w-3.5 shrink-0" />
                <span>搜索或跳转…</span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-0.5">
                <kbd className={KEYCAP_CLASS}>⌘</kbd>
                <kbd className={KEYCAP_CLASS}>K</kbd>
              </span>
            </button>
          </div>
        )}

        {/* 3 Core Spaces */}
        <nav aria-label="主导航" className="mt-1 space-y-0.5 px-2.5">
          {expanded && (
            <p className="px-2.5 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--gr-text-muted)]">
              工作空间
            </p>
          )}
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeSpace === item.id;
            const btn = (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateSpace(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex w-full items-center rounded-[var(--gr-r-md)] py-2 text-[13px] font-medium transition-colors ${
                  expanded ? 'justify-between px-2.5' : 'justify-center px-0'
                }`}
                style={{
                  backgroundColor: active ? 'var(--gr-accent-soft)' : 'transparent',
                  color: active ? 'var(--gr-text)' : 'var(--gr-text-secondary)',
                }}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-1.5 left-0 top-1.5 w-[2.5px] rounded-r-full bg-[var(--gr-cyan,var(--gr-accent))]"
                  />
                )}
                <span className="flex items-center gap-2.5 truncate">
                  <Icon
                    className="h-4 w-4 shrink-0"
                    style={{ color: active ? 'var(--gr-cyan, var(--gr-accent))' : undefined }}
                  />
                  {expanded && <span className="truncate">{item.label}</span>}
                </span>
                {expanded && item.badge !== undefined && (
                  <span className="gr-v2-nums rounded-[var(--gr-r-xs)] bg-[var(--gr-danger-soft)] px-1.5 py-0.5 text-[10.5px] font-semibold text-[var(--gr-danger)]">
                    {item.badge}
                  </span>
                )}
              </button>
            );
            return expanded ? (
              btn
            ) : (
              <Tooltip key={item.id}>
                <TooltipTrigger asChild>{btn}</TooltipTrigger>
                <TooltipContent side="right">{item.label}</TooltipContent>
              </Tooltip>
            );
          })}
        </nav>

        {/* Active Goals Fast Switcher */}
        <div className="gr-v2-scroll mt-5 flex-1 overflow-y-auto px-2.5">
          {expanded && (
            <div className="flex items-center justify-between px-2.5 pb-1.5">
              <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--gr-text-muted)]">
                我的目标
              </span>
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
                onCompositionStart={onCompositionStart}
                onCompositionEnd={onCompositionEnd}
                onKeyDown={(e) => {
                  if (isImeEvent(e)) return;
                  if (e.key === 'Escape') {
                    setAddingGoal(false);
                    setNewGoalTitle('');
                  }
                }}
                placeholder="输入新目标名称后回车…"
                className="w-full rounded-[var(--gr-r-sm)] border border-[var(--gr-accent)] bg-[var(--gr-surface)] px-2.5 py-1.5 text-[12.5px] text-[var(--gr-text)] outline-none"
              />
            </form>
          )}

          <div className="space-y-0.5">
            {expanded && goals.length === 0 && !addingGoal && (
              <button
                type="button"
                onClick={() =>
                  capabilities.goalCreation === 'inline' ? setAddingGoal(true) : setGoalDialogOpen(true)
                }
                className="flex w-full items-center gap-2 rounded-[var(--gr-r-md)] border border-dashed border-[var(--gr-border)] px-2.5 py-2 text-left text-[12px] text-[var(--gr-text-muted)] transition-colors hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text-secondary)]"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">暂无目标，点击新建</span>
              </button>
            )}
            {goals.map((g) => {
              const active = activeSpace === 'route' && g.id === activeGoal?.id;
              const hasPending = proposal.status === 'PENDING_REVIEW' && proposal.goalId === g.id;
              const goalBtn = (
                <button
                  key={g.id}
                  type="button"
                  aria-label={g.title}
                  onClick={() => {
                    setActiveGoalId(g.id);
                    navigateSpace('route');
                  }}
                  className={`flex w-full items-center rounded-[var(--gr-r-md)] py-2 text-left text-[12.5px] transition-colors ${
                    expanded ? 'justify-between gap-2 px-2.5' : 'justify-center px-0'
                  }`}
                  style={{
                    backgroundColor: active ? 'var(--gr-accent-soft)' : 'transparent',
                    color: active ? 'var(--gr-text)' : 'var(--gr-text-secondary)',
                    fontWeight: active ? 600 : 400,
                  }}
                >
                  {expanded ? (
                    <>
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${hasPending ? 'animate-pulse' : ''}`}
                          style={{
                            backgroundColor: hasPending
                              ? 'var(--gr-warning)'
                              : active
                                ? 'var(--gr-cyan, var(--gr-accent))'
                                : 'var(--gr-text-muted)',
                          }}
                        />
                        <span className="truncate leading-snug">{g.title}</span>
                      </span>
                      <span className="gr-v2-nums shrink-0 text-[11px] text-[var(--gr-text-muted)]">
                        {g.completedTasks}/{g.totalTasks}
                      </span>
                    </>
                  ) : (
                    <FolderKanban className="h-4 w-4" />
                  )}
                </button>
              );

              return expanded ? (
                goalBtn
              ) : (
                <Tooltip key={g.id}>
                  <TooltipTrigger asChild>{goalBtn}</TooltipTrigger>
                  <TooltipContent side="right">{g.title}</TooltipContent>
                </Tooltip>
              );
            })}
          </div>
        </div>

        {/* Bottom Anchor: Weekly Load + Account + Settings */}
        <div className="mt-auto border-t border-[var(--gr-border)] px-2.5 py-3">
          {expanded && (
            <div className="mb-2.5 px-1.5">
              <div className="gr-v2-nums flex items-center justify-between text-[11px] text-[var(--gr-text-muted)]">
                <span>本周负荷</span>
                <span>
                  {weeklySummary.planned}/{weeklySummary.cap}m
                </span>
              </div>
              <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-[var(--gr-surface-subtle)]">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${weeklySummary.pct}%`,
                    backgroundColor:
                      weeklySummary.pct >= 90 ? 'var(--gr-warning)' : 'var(--gr-cyan, var(--gr-accent))',
                  }}
                />
              </div>
            </div>
          )}

          <div className={`flex items-center ${expanded ? 'justify-between px-1' : 'flex-col gap-2'}`}>
            {expanded && (
              <span className="truncate text-[12px] font-medium text-[var(--gr-text-secondary)]">
                {displayUserLabel}
              </span>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => navigateSpace('settings')}
                  aria-label="设置"
                  className="rounded-[var(--gr-r-sm)] p-1.5 text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
                  style={
                    activeSpace === 'settings'
                      ? { backgroundColor: 'var(--gr-accent-soft)', color: 'var(--gr-accent-ink)' }
                      : undefined
                  }
                >
                  <Settings className="h-4 w-4" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">设置</TooltipContent>
            </Tooltip>
          </div>
        </div>
      </div>
    );
  };

  return (
    <TooltipProvider delayDuration={250}>
      <div
        className="gr-v2 flex h-screen w-full overflow-hidden bg-[var(--bg-canvas,var(--gr-bg))] text-[var(--gr-text)]"
        data-v2-theme={dark ? 'dark' : 'light'}
        data-director-open={directorOpen ? 'true' : undefined}
      >
        {/* Left Sidebar (Desktop: 244px <-> 60px Icon Rail) */}
        <aside
          className={`hidden shrink-0 transition-[width] duration-200 lg:block ${
            sidebarOpen ? 'w-[244px]' : 'w-[60px]'
          }`}
        >
          {renderSidebar(false)}
        </aside>

        {/* Mobile Slide-Over Sidebar */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-40 flex lg:hidden">
            <div className="w-[272px] max-w-[82vw]">{renderSidebar(true)}</div>
            <button
              type="button"
              aria-label="关闭遮罩"
              onClick={() => setMobileMenuOpen(false)}
              className="flex-1 bg-[var(--gr-overlay)]"
            />
          </div>
        )}

        {/* Right Stage: Minimal Top Bar + Main Workspace + Persistent 380px Right AI Copilot Split */}
        <div className="gr-ambient-stage relative flex min-w-0 flex-1 flex-col">
          {/* Minimal Ambient Top Bar */}
          <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--gr-border)] bg-[var(--gr-surface)]/70 px-3 backdrop-blur-md sm:px-5">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="打开导航菜单"
                className="rounded-[var(--gr-r-sm)] p-1.5 text-[var(--gr-text)] hover:bg-[var(--gr-surface-hover)] lg:hidden"
              >
                <Menu className="h-4 w-4" />
              </button>
              <span className="truncate text-[13.5px] font-semibold tracking-[-0.015em] text-[var(--gr-text)]">
                {SPACE_META[activeSpace].label}
              </span>
              <span className="hidden text-[12px] text-[var(--gr-text-muted)] md:inline">
                / {activeGoal?.title ?? SPACE_META[activeSpace].subtitle}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              {/* Patrol Pulse Pill */}
              <button
                type="button"
                onClick={() => openAgentHubView('cognitive')}
                aria-label={openAlerts.length > 0 ? `认知巡检：${openAlerts.length} 项待关注` : '认知巡检正常'}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--gr-r-sm)] border border-[var(--gr-border)] bg-[var(--gr-surface)] px-2.5 text-[12px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)]"
              >
                <span className="relative flex h-2 w-2">
                  {openAlerts.length > 0 && (
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--gr-warning)] opacity-75" />
                  )}
                  <span
                    className="relative inline-flex h-2 w-2 rounded-full"
                    style={{
                      backgroundColor: openAlerts.length > 0 ? 'var(--gr-warning)' : 'var(--gr-success)',
                    }}
                  />
                </span>
                <span className="gr-v2-nums hidden sm:inline">
                  {openAlerts.length > 0 ? `巡检 ${openAlerts.length}` : '巡检正常'}
                </span>
              </button>

              {/* Agent Hub Shortcut */}
              <button
                type="button"
                onClick={() => openAgentHubView('cognitive')}
                aria-label="打开 Agent Hub"
                className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--gr-r-sm)] border px-2.5 text-[12px] font-medium transition-colors"
                style={{
                  borderColor:
                    activeSpace === 'agent-hub' ? 'var(--gr-ai, var(--gr-violet))' : 'var(--gr-border)',
                  backgroundColor:
                    activeSpace === 'agent-hub' ? 'var(--gr-violet-soft)' : 'var(--gr-surface)',
                  color:
                    activeSpace === 'agent-hub'
                      ? 'var(--gr-ai, var(--gr-violet))'
                      : 'var(--gr-text-secondary)',
                }}
              >
                <BrainCircuit className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Agent Hub</span>
              </button>

              {/* Director Tour Micro-Capsule */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => setDirectorOpen()}
                    aria-label={directorOpen ? '关闭答辩导览' : '开启答辩导览'}
                    aria-pressed={directorOpen}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--gr-r-sm)] border px-2.5 text-[12px] font-medium transition-colors"
                    style={{
                      borderColor: directorOpen
                        ? 'var(--gr-cyan, var(--gr-accent))'
                        : 'var(--gr-border)',
                      backgroundColor: directorOpen
                        ? 'var(--gr-accent-soft)'
                        : 'var(--gr-surface)',
                      color: directorOpen ? 'var(--gr-text)' : 'var(--gr-text-secondary)',
                      boxShadow: directorOpen
                        ? '0 0 12px -4px var(--gr-cyan-glow, transparent)'
                        : undefined,
                    }}
                  >
                    <Clapperboard
                      className="h-3.5 w-3.5 shrink-0"
                      style={{
                        color: directorOpen ? 'var(--gr-cyan, var(--gr-accent))' : undefined,
                      }}
                    />
                    <span className="hidden sm:inline">导览</span>
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  {directorOpen ? '收起答辩导览控制条' : '开启答辩导览模式（6 步演示）'}
                </TooltipContent>
              </Tooltip>

              {/* Right AI Copilot Split Toggle (⌘J / ⌘I) */}
              {capabilities.chat && (
                <button
                  type="button"
                  onClick={() => setCopilotOpen()}
                  aria-label={copilotOpen ? '收起 AI 副驾分屏' : '展开 AI 副驾分屏'}
                  aria-pressed={copilotOpen}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--gr-r-sm)] border px-2.5 text-[12px] font-medium transition-colors"
                  style={{
                    borderColor: copilotOpen
                      ? 'var(--gr-cyan, var(--gr-accent))'
                      : 'var(--gr-border)',
                    backgroundColor: copilotOpen ? 'var(--gr-accent-soft)' : 'var(--gr-surface)',
                    color: copilotOpen ? 'var(--gr-text)' : 'var(--gr-text-secondary)',
                  }}
                >
                  <PanelRight className="h-3.5 w-3.5 text-[var(--gr-cyan,var(--gr-accent))]" />
                  <span className="hidden sm:inline">AI 副驾</span>
                  <span className="hidden items-center gap-0.5 xl:inline-flex">
                    <kbd className={KEYCAP_CLASS}>⌘</kbd>
                    <kbd className={KEYCAP_CLASS}>J</kbd>
                  </span>
                </button>
              )}

              <span className="hidden h-4 w-px bg-[var(--gr-border)] sm:block" aria-hidden="true" />

              {/* One-Click ThemeToggle (Obsidian Dark <-> Alabaster Light) */}
              <ThemeToggle compact />

              {/* ⌘K Command Hub Capsule */}
              <button
                type="button"
                onClick={() => setCmdOpen(true)}
                aria-label="打开 ⌘K 命令面板"
                className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--gr-r-sm)] border border-[var(--gr-border)] bg-[var(--gr-surface)] px-2 text-[12px] text-[var(--gr-text-secondary)] transition-colors hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)]"
              >
                <Search className="h-3.5 w-3.5" />
                <span className="hidden items-center gap-0.5 sm:inline-flex">
                  <kbd className={KEYCAP_CLASS}>⌘</kbd>
                  <kbd className={KEYCAP_CLASS}>K</kbd>
                </span>
              </button>
            </div>
          </header>

          {/* Split Body: Main Workspace Canvas + Collapsible 380px Right AI Copilot */}
          <div className="flex min-h-0 flex-1 overflow-hidden">
            <main className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
              {loadError && (
                <WorkspaceMessage heading={loadError}>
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
                <div
                  role="status"
                  className="flex h-full items-center justify-center gap-2 text-[13px] text-[var(--gr-text-secondary)]"
                >
                  <Sparkles className="h-4 w-4 animate-spin" />
                  正在读取目标与计划…
                </div>
              )}

              {/* Space 1: Today Bento Cockpit */}
              {!loadError && !loading && activeSpace === 'today' && (
                <TodayBentoCockpit
                  goals={goals}
                  tasks={tasks}
                  proposal={proposal}
                  selectedTaskId={selectedTaskId}
                  dark={dark}
                  canQuickAdd={capabilities.quickAddTask}
                  alerts={patrolAlerts}
                  cognitiveProfile={cognitiveProfile}
                  onDismissAlert={(id) => void handleDismissAlert(id)}
                  onSelectTask={(taskId) => setSelectedTaskId(taskId)}
                  onToggleComplete={handleQuickToggleComplete}
                  onSelectGoal={(goalId) => {
                    setActiveGoalId(goalId);
                    navigateSpace('route');
                  }}
                  onOpenRouteProposal={(goalId) => {
                    if (goalId) setActiveGoalId(goalId);
                    else if (proposal.goalId) setActiveGoalId(proposal.goalId);
                    navigateSpace('route');
                  }}
                  onQuickCapture={(payload) => void handleQuickCapture(payload)}
                  onSendToCopilot={(text, task) => void handleSendToCopilot(text, task)}
                  onOpenStudio={openStudioView}
                  onOpenAgentHub={openAgentHubView}
                  onOpenFrictionBreaker={(task) => setSelectedTaskId(task.id)}
                  onCreateGoal={() =>
                    capabilities.goalCreation === 'inline'
                      ? setAddingGoal(true)
                      : setGoalDialogOpen(true)
                  }
                  onSeedDemoData={() => void handleSeedDemoData()}
                />
              )}

              {/* Space 2: Living Route & Global Calendar */}
              {!loadError && !loading && activeSpace === 'route' && !activeGoal && (
                <WorkspaceMessage
                  heading="还没有目标"
                  description="先创建一个目标，再回到这里查看路线星图、时间轴与全局日历。"
                >
                  <button
                    type="button"
                    onClick={() => setGoalDialogOpen(true)}
                    className={PRIMARY_ACTION_CLASS}
                  >
                    新建第一个目标
                  </button>
                </WorkspaceMessage>
              )}

              {!loadError && !loading && activeSpace === 'route' && activeGoal && (
                <LivingRouteView
                  goal={activeGoal}
                  allGoals={goals}
                  allTasks={tasks}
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
                  onOpenStudio={(view) => openStudioView(view, activeGoal.id)}
                  onSelectTask={toggleSelectedTask}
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

              {/* Space 3: Multi-Goal Portfolio Overview + White-Box Studio Slot */}
              {!loadError && !loading && activeSpace === 'studio' && (
                <div className="gr-v2-scroll gr-director-pad h-full overflow-y-auto px-4 py-6 sm:px-8 sm:py-7">
                  <div className="@container mx-auto max-w-[1180px] space-y-8">
                    {/* Multi-Goal Portfolio Overview */}
                    <section aria-label="多目标组合总览" className="space-y-4">
                      <div className="flex flex-wrap items-end justify-between gap-3">
                        <div className="space-y-1">
                          <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--gr-text-muted)]">
                            PORTFOLIO OVERVIEW
                          </span>
                          <h1 className="text-[24px] font-semibold leading-[1.15] tracking-[-0.025em] text-[var(--gr-text)]">
                            多目标组合与白盒演播室
                          </h1>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setGoalSubTab('calendar')}
                            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--gr-r-md)] border border-[var(--gr-border)] bg-[var(--gr-surface)] px-3 text-[12px] font-medium text-[var(--gr-text-secondary)] hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)]"
                          >
                            <CalendarRange className="h-3.5 w-3.5 text-[var(--gr-cyan,var(--gr-accent))]" />
                            <span>跨目标日历</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setGoalDialogOpen(true)}
                            aria-label="在组合中新建目标"
                            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--gr-r-md)] bg-[var(--gr-accent)] px-3 text-[12px] font-medium text-[var(--gr-on-accent)] hover:bg-[var(--gr-accent-hover)]"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>创建新目标</span>
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3.5 @xl:grid-cols-2 @4xl:grid-cols-3">
                        {goals.map((g) => {
                          const pct =
                            g.totalTasks > 0 ? Math.round((g.completedTasks / g.totalTasks) * 100) : 0;
                          const isCurrent = g.id === activeGoal?.id;
                          return (
                            <GlowCard
                              key={g.id}
                              glow={isCurrent ? 'cyan' : 'none'}
                              interactive
                              onClick={() => setActiveGoalId(g.id)}
                              className="flex flex-col justify-between rounded-[var(--gr-r-xl)] p-5"
                            >
                              <div className="space-y-2.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="rounded-[var(--gr-r-xs)] bg-[var(--gr-accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--gr-accent-ink)]">
                                    {g.category}
                                  </span>
                                  <span className="gr-v2-mono text-[11px] text-[var(--gr-text-muted)]">
                                    {g.sourceVersion}
                                  </span>
                                </div>
                                <h2 className="text-[15px] font-semibold leading-snug text-[var(--gr-text)]">
                                  {g.title}
                                </h2>
                              </div>

                              <div className="mt-4 space-y-2.5">
                                <div className="gr-v2-nums flex items-center justify-between text-[12px]">
                                  <span className="text-[var(--gr-text-muted)]">
                                    {g.completedTasks}/{g.totalTasks} 项 · 上限 {g.weeklyCapacityMinutes}m/周
                                  </span>
                                  <span className="font-semibold text-[var(--gr-text)]">
                                    <SlidingNumber value={pct} suffix="%" />
                                  </span>
                                </div>
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--gr-surface-subtle)]">
                                  <div
                                    className="h-full rounded-full bg-[var(--gr-cyan,var(--gr-accent))]"
                                    style={{ width: `${Math.max(4, pct)}%` }}
                                  />
                                </div>
                                <div className="flex items-center justify-between pt-1">
                                  <span className="gr-v2-nums text-[11.5px] text-[var(--gr-text-muted)]">
                                    截止 {g.dueDate.replace(/-/g, '/')}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setActiveGoalId(g.id);
                                      navigateSpace('route');
                                    }}
                                    className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--gr-accent-ink)] hover:underline"
                                  >
                                    <span>进入路线</span>
                                    <ArrowUpRight className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            </GlowCard>
                          );
                        })}
                      </div>
                    </section>

                    {/* Pluggable Glass-Box Studio Slot (F2) */}
                    <GlassboxSlot
                      activeGoal={activeGoal ?? null}
                      tasks={activeGoalTasks}
                      proposal={proposal}
                      dark={dark}
                      initialView={studioView}
                      whiteboxEvents={mergedWhiteboxEvents}
                      onOpenTask={(taskId) => setSelectedTaskId(taskId)}
                      onProposalCreated={retryLoad}
                    />
                  </div>
                </div>
              )}

              {/* Agent Hub Slot (F3) */}
              {!loadError && !loading && activeSpace === 'agent-hub' && (
                <div className="gr-v2-scroll gr-director-pad h-full overflow-y-auto px-4 py-6 sm:px-8 sm:py-7">
                  <div className="@container mx-auto max-w-[1180px] space-y-6">
                    <AgentHubSlot
                      activeGoal={activeGoal ?? null}
                      goals={goals}
                      dark={dark}
                      initialTab={agentHubTab}
                      onOpenSimulator={(gid) => openStudioView('sandbox', gid)}
                      onOpenTask={(taskId) => setSelectedTaskId(taskId)}
                    />
                  </div>
                </div>
              )}

              {/* Settings */}
              {activeSpace === 'settings' && <SettingsView />}

              {/* Floating Thesis-Defense Director Bar (centered strictly inside <main> stage) */}
              <DirectorBar
                open={directorOpen}
                activeSpace={activeSpace}
                activeSubTab={goalSubTab}
                activeStudioView={studioView}
                activeAgentHubTab={agentHubTab}
                dark={dark}
                onClose={() => setDirectorOpen(false)}
                onNavigate={handleDirectorNavigate}
                onDataSeeded={handleDataSeeded}
              />
            </main>

            {/* Persistent Collapsible 380px Right AI Copilot Split Pane */}
            <AnimatePresence initial={false}>
              {copilotOpen && capabilities.chat && (
                <motion.aside
                  key="copilot-split-pane"
                  aria-label="AI 副驾分屏"
                  initial={reduced ? { opacity: 0 } : { width: 0, opacity: 0 }}
                  animate={reduced ? { opacity: 1 } : { width: 380, opacity: 1 }}
                  exit={reduced ? { opacity: 0 } : { width: 0, opacity: 0 }}
                  transition={reduced ? GR_REDUCED_FADE : GR_SPRINGS.drawer}
                  className="fixed inset-y-0 right-0 z-30 flex w-full max-w-[380px] flex-col overflow-hidden border-l border-[var(--gr-border)] bg-[var(--bg-surface,var(--gr-surface))] shadow-[var(--gr-shadow-popover)] lg:static lg:z-auto lg:shrink-0 lg:shadow-none"
                >
                  <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-[var(--gr-border)] bg-[var(--gr-surface)] px-3.5">
                    <div className="flex items-center gap-2">
                      <Sparkles className="h-3.5 w-3.5 text-[var(--gr-ai,var(--gr-violet))]" />
                      <span className="text-[12.5px] font-semibold text-[var(--gr-text)]">AI 规划副驾</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleNewChat()}
                        aria-label="新建规划对话"
                        className="rounded-[var(--gr-r-xs)] px-2 py-1 text-[11.5px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
                      >
                        + 新对话
                      </button>
                      <button
                        type="button"
                        onClick={() => setCopilotOpen(false)}
                        aria-label="关闭 AI 副驾分屏"
                        className="rounded-[var(--gr-r-xs)] p-1 text-[var(--gr-text-muted)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="min-h-0 flex-1 overflow-hidden">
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
                        navigateSpace('route');
                      }}
                      userLabel={displayUserLabel}
                      loading={chatLoading}
                      replying={activeSession !== null && replyingSessionId === activeSession.id}
                      streamingText={
                        activeSession !== null && replyingSessionId === activeSession.id
                          ? (streamingText ?? null)
                          : null
                      }
                      compact
                      whiteboxEvents={mergedWhiteboxEvents as unknown as GoalRouteWhiteboxEvent[]}
                      streamState={chatStreamState}
                      onWhiteboxEvent={handleWhiteboxEvent}
                      onGenUiAction={({ cardType, data }) => {
                        if (cardType === 'pareto_compare' || cardType === 'capacity_tune') {
                          openStudioView('sandbox', activeGoal?.id);
                        } else if (cardType === 'mus_xray') {
                          openStudioView('mus', activeGoal?.id);
                        } else if (cardType === 'approval_diff') {
                          openStudioView('diff', activeGoal?.id);
                        } else if (cardType === 'friction_break') {
                          const targetTaskId =
                            typeof data?.taskId === 'string' ? data.taskId : selectedTaskId;
                          if (targetTaskId) setSelectedTaskId(targetTaskId);
                        }
                      }}
                    />
                  </div>
                </motion.aside>
              )}
            </AnimatePresence>
          </div>

          {/* URL-Driven Non-Modal Task Execution Drawer (?task=<taskId>) */}
          <AnimatePresence>
            {selectedTask && (
              <>
                <motion.button
                  key="drawer-mobile-backdrop"
                  type="button"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={GR_REDUCED_FADE}
                  aria-label="点击遮罩关闭任务面板"
                  onClick={() => setSelectedTaskId(null)}
                  className="fixed inset-0 z-[44] bg-[var(--gr-overlay)] lg:hidden"
                />
                <motion.div
                  key="drawer-panel"
                  initial={reduced ? { opacity: 0 } : { x: 420, opacity: 0.6 }}
                  animate={reduced ? { opacity: 1 } : { x: 0, opacity: 1 }}
                  exit={reduced ? { opacity: 0 } : { x: 420, opacity: 0 }}
                  transition={reduced ? GR_REDUCED_FADE : GR_SPRINGS.drawer}
                  className="fixed inset-y-0 right-0 z-[45] w-full max-w-[404px] border border-[var(--gr-border-strong)] sm:inset-y-3 sm:right-3 sm:overflow-hidden sm:rounded-[var(--gr-r-xl)]"
                  style={{ boxShadow: 'var(--gr-shadow-drawer)' }}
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
                            setCopilotOpen(true);
                          }
                        : undefined
                    }
                    onFrictionProposalCreated={(_proposalId, task) => {
                      toast.success(`已为「${task.title}」生成微步拆解提案`, {
                        action: {
                          label: '查看路线',
                          onClick: () => {
                            setActiveGoalId(task.goalId);
                            navigateSpace('route');
                          },
                        },
                      });
                      retryLoad();
                    }}
                  />
                </motion.div>
              </>
            )}
          </AnimatePresence>

          {/* Goal Create Dialog */}
          <GoalCreateDialog
            open={goalDialogOpen}
            onClose={() => setGoalDialogOpen(false)}
            onCreate={async (input) => {
              const saved = await createGoal(input);
              if (saved) {
                setGoalSubTabState('graph');
                navigateSpace('route');
              }
              return saved;
            }}
          />

          {/* 3-Tier L3 Glass Command Palette (⌘K + IME Guard) */}
          <CommandPalette
            open={cmdOpen}
            dark={dark}
            showChatActions={capabilities.chat}
            showReview={capabilities.review}
            goals={goals}
            tasks={tasks}
            selectedTask={selectedTask}
            hasPendingProposal={proposal.status === 'PENDING_REVIEW'}
            copilotOpen={copilotOpen}
            directorOpen={directorOpen}
            onClose={() => setCmdOpen(false)}
            onSelectGoal={(id) => {
              setActiveGoalId(id);
              navigateSpace('route');
            }}
            onSelectTask={(taskId) => setSelectedTaskId(taskId)}
            onToggleTaskComplete={handleQuickToggleComplete}
            onAskTaskCopilot={(task) => {
              setAttachedTask(task);
              setSelectedTaskId(null);
              setCopilotOpen(true);
            }}
            onFrictionBreakTask={(task) => setSelectedTaskId(task.id)}
            onSwitchSubTab={(tab) => {
              setGoalSubTab(tab);
            }}
            onNavigateSpace={navigateSpace}
            onOpenStudioView={(view) => openStudioView(view, activeGoal?.id)}
            onOpenAgentHubTab={openAgentHubView}
            onToggleCopilot={() => setCopilotOpen()}
            onToggleDirector={() => setDirectorOpen()}
            onSeedDemoData={() => void handleSeedDemoData()}
            onToggleTheme={toggleTheme}
            onApplyProposal={handleConfirmProposal}
            onNewChat={() => void handleNewChat()}
          />

          {/* Mobile Bottom Navigation */}
          <nav
            aria-label="移动端底栏导航"
            className="grid h-14 shrink-0 auto-cols-fr grid-flow-col border-t border-[var(--gr-border)] bg-[var(--bg-sidebar,var(--gr-sidebar))] lg:hidden"
          >
            {[
              { id: 'today' as const, label: '今日', icon: Compass },
              { id: 'route' as const, label: '路线', icon: GitBranch },
              { id: 'studio' as const, label: '演播室', icon: Layers },
              { id: 'agent-hub' as const, label: '智能体', icon: BrainCircuit },
            ].map((item) => {
              const Icon = item.icon;
              const active = activeSpace === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateSpace(item.id)}
                  className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium"
                  style={{
                    color: active ? 'var(--gr-cyan, var(--gr-accent))' : 'var(--gr-text-secondary)',
                  }}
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
