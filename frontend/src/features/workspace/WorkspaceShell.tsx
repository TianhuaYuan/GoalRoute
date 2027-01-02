import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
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
  FlaskConical,
  FolderKanban,
  GitBranch,
  Layers,
  Menu,
  Mic,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  Plus,
  Presentation,
  ScanEye,
  Search,
  Settings,
  Sparkles,
  Timer,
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
import { useXRay } from '../../shared/xray/XRayContext';
import { XRayOverlay } from '../../shared/xray/XRayOverlay';
import { useThemeMode } from '../../theme';
import { addDays, todayISO } from '../../utils/due';
import { AssistantChatWorkspace } from '../assistant/AssistantChatWorkspace';
import type { GoalRouteWhiteboxEvent } from '../assistant/agui/wsClient';
import type { GoalRouteCustomEvent } from '../glassbox/types';
import { FocusTimerPill, type FocusTimerSession } from '../execution/FocusTimerPill';
import { TaskExecutionDrawer } from '../execution/TaskExecutionDrawer';
import { FocusStationPanel } from '../focus-station';
import { GoalCreateDialog } from '../goals/GoalCreateDialog';
import { emptyProposalFor } from '../goals/goalMappers';
import { LivingRouteView, type GoalSubTab } from '../goals/LivingRouteView';
import { SettingsView } from '../goals/WorkspaceSecondaryViews';
import { AbComparisonLab, BrainDumpModal } from '../showcase';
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

export type WorkspaceSpace = 'today' | 'route' | 'studio' | 'focus' | 'agent-hub' | 'lab' | 'settings';

const VALID_SPACES = new Set<WorkspaceSpace>(['today', 'route', 'studio', 'focus', 'agent-hub', 'lab', 'settings']);
const VALID_SUBTABS = new Set<GoalSubTab>(['graph', 'timeline', 'calendar', 'review', 'learning']);

export const SPACE_META: Record<WorkspaceSpace, { label: string }> = {
  today: { label: '今日聚焦' },
  route: { label: '路线与日程' },
  studio: { label: '排期沙盘' },
  focus: { label: '专注与成长' },
  'agent-hub': { label: '个人副脑' },
  lab: { label: '对比实验室' },
  settings: { label: '设置' },
};

const PRIMARY_ACTION_CLASS =
  'inline-flex h-9 items-center justify-center rounded-[var(--gr-r-control)] bg-[var(--gr-cta-bg)] px-4 text-[13px] font-medium text-[var(--gr-cta-fg)] transition-colors duration-[var(--gr-duration-fast)] ease-[var(--gr-ease-breath)] hover:bg-[var(--gr-cta-bg-hover)]';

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
      <div
        className="gr-surface-card w-full max-w-[400px] rounded-[var(--gr-r-card)] p-6 text-center sm:p-7"
        role="status"
      >
        <h2 className="text-[15.5px] font-semibold text-[var(--gr-text)]">{heading}</h2>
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
  const { xrayEnabled, toggleXRay } = useXRay();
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
  const [voiceOpen, setVoiceOpen] = useState(() => searchParams.get('voice') === '1');
  const [patrolPopoverOpen, setPatrolPopoverOpen] = useState(false);
  const [addingGoal, setAddingGoal] = useState(false);
  const [goalDialogOpen, setGoalDialogOpen] = useState(false);
  const [newGoalTitle, setNewGoalTitle] = useState('');
  const [attachedTask, setAttachedTask] = useState<V2TaskItem | null>(null);
  const [copilotReply, setCopilotReply] = useState<string | null>(null);
  const [sendingPrompt, setSendingPrompt] = useState(false);
  const [studioView, setStudioView] = useState<GlassboxStudioView>('sandbox');
  const [agentHubTab, setAgentHubTab] = useState<AgentHubTab>('cognitive');
  const [whiteboxEvents, setWhiteboxEvents] = useState<GoalRouteCustomEvent[]>([]);
  const [focusSession, setFocusSession] = useState<FocusTimerSession | null>(null);
  const patrolAnchorRef = useRef<HTMLDivElement | null>(null);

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
      setPatrolPopoverOpen(false);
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

  // Synchronize document.title immediately across loading / empty / active views
  useEffect(() => {
    document.title = `${SPACE_META[activeSpace].label} · GoalRoute`;
  }, [activeSpace, loading, goals.length]);

  // Close patrol popover on outside click
  useEffect(() => {
    if (!patrolPopoverOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (patrolAnchorRef.current && !patrolAnchorRef.current.contains(event.target as Node)) {
        setPatrolPopoverOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [patrolPopoverOpen]);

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
          `已载入演示数据：${result.goalCount} 个目标、${result.taskCount} 项任务${logPart}`,
        );
      } else {
        resetMock20State();
        await handleDataSeeded();
        toast.success('已载入演示数据');
      }
    } catch (error) {
      if (error instanceof HttpError && (error.status === 401 || error.status === 403)) {
        toast.error('载入演示数据失败：当前未登录或会话已过期，请登录后重试');
      } else if (error instanceof Error) {
        toast.error(`载入演示数据失败：${error.message}`);
      } else {
        toast.error('载入演示数据失败，请稍后重试');
      }
    }
  }, [handleDataSeeded]);

  // Fetch patrol alerts + cognitive profile once for top bar dot & Today focus view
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
        } else if (patrolPopoverOpen) {
          setPatrolPopoverOpen(false);
        } else if (selectedTaskId) {
          setSelectedTaskId(null);
        } else if (copilotOpen) {
          setCopilotOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    capabilities.chat,
    cmdOpen,
    copilotOpen,
    isImeEvent,
    patrolPopoverOpen,
    selectedTaskId,
    setCopilotOpen,
    setSelectedTaskId,
  ]);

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
    if (activeSpace !== 'route') {
      navigateSpace('route');
    }
    setGoalSubTabState('graph');
  };

  const handleNewChat = async () => {
    await newChat();
    setCopilotOpen(true);
    setMobileMenuOpen(false);
  };

  const handleSendChat = useCallback(
    async (content: string) => {
      const sent = await sendChat(content);
      if (sent) setAttachedTask(null);
      return sent;
    },
    [sendChat],
  );

  const handleSendRoutePrompt = async (text: string) => {
    setSendingPrompt(true);
    try {
      setCopilotReply(await sendRoutePrompt(text));
    } finally {
      setSendingPrompt(false);
    }
  };

  /**
   * 速记「记入草案」：
   * - 演示模式（quickAddTask）直接写入任务；
   * - 真实 API 模式调用 sendRoutePrompt 生成待审排期草案并 toast 反馈，绝不静默失败或假死。
   */
  const handleQuickCapture = async (payload: QuickCapturePayload): Promise<boolean> => {
    if (payload.goalId && payload.goalId !== activeGoalId) {
      setActiveGoalId(payload.goalId);
    }
    if (capabilities.quickAddTask) {
      await handleAddTask(payload.title, payload.dueDate, payload.plannedMinutes);
      return true;
    }
    if (!activeGoal && !payload.goalId) {
      toast('请先创建一个目标，再将任务记入排期草案');
      setGoalDialogOpen(true);
      return false;
    }
    const promptParts = [
      `新增任务「${payload.title}」`,
      payload.dueDate ? `期望截止 ${payload.dueDate}` : '',
      payload.plannedMinutes ? `预计 ${payload.plannedMinutes} 分钟` : '',
      payload.priority ? `优先级${payload.priority}` : '',
    ].filter(Boolean);
    const routePrompt = `请将以下速记纳入待审排期草案：${promptParts.join('，')}`;
    setSendingPrompt(true);
    try {
      const reply = await sendRoutePrompt(routePrompt);
      if (reply) {
        setCopilotReply(reply);
        toast.success(reply);
        return true;
      }
      toast.error('生成排期草案失败，请稍后重试');
      return false;
    } catch (error) {
      toast.error(
        error instanceof Error ? `生成排期草案失败：${error.message}` : '生成排期草案失败，请稍后重试',
      );
      return false;
    } finally {
      setSendingPrompt(false);
    }
  };

  const handleSendToCopilot = async (text: string, task?: V2TaskItem) => {
    if (task) setAttachedTask(task);
    setCopilotOpen(true);
    if (text.trim()) {
      await handleSendChat(text.trim());
    }
  };

  /**
   * 路线空态点击「请规划助手排期」：
   * 真实触发 startPlanning() 并在支持副驾时顺滑打开右侧副驾展示规划进展，绝不仅弹空白面板。
   */
  const handleStartRoutePlanning = useCallback(async () => {
    if (capabilities.chat) {
      setCopilotOpen(true);
      setMobileMenuOpen(false);
    }
    if (!capabilities.quickAddTask) {
      toast('正在请规划助手起草初始排期方案…');
      await startPlanning();
      return;
    }
    await startPlanning();
    if (activeGoal) {
      const planningText = `请为目标「${activeGoal.title}」起草初始排期方案`;
      if (capabilities.chat) {
        await handleSendChat(planningText);
      }
      const reply = await sendRoutePrompt(planningText);
      if (reply) setCopilotReply(reply);
      toast.success(`已为「${activeGoal.title}」发起初始排期规划`);
    }
  }, [activeGoal, capabilities.chat, capabilities.quickAddTask, handleSendChat, sendRoutePrompt, setCopilotOpen, startPlanning]);

  const handleFocusCompleteAndLog = useCallback(
    async (taskId: string, elapsedMinutes: number, note: string) => {
      await handleAddLog(taskId, Math.max(1, elapsedMinutes), '完成内容', note);
      setFocusSession(null);
    },
    [handleAddLog],
  );

  const openStudioView = (view: GlassboxStudioView, goalId?: string) => {
    if (goalId) setActiveGoalId(goalId);
    setStudioView(view);
    navigateSpace('studio');
  };

  const openAgentHubView = (tab: AgentHubTab) => {
    setAgentHubTab(tab);
    navigateSpace('agent-hub');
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
      { id: 'today', label: '今日聚焦', icon: Compass, badge: attentionCount > 0 ? attentionCount : undefined },
      { id: 'route', label: '路线与日程', icon: GitBranch },
      { id: 'studio', label: '排期沙盘', icon: Layers },
      { id: 'focus', label: '专注与成长', icon: Timer },
      { id: 'agent-hub', label: '个人副脑', icon: BrainCircuit },
      { id: 'lab', label: '对比实验室', icon: FlaskConical },
    ];

    return (
      <div className="flex h-full flex-col border-r border-[var(--gr-border)] bg-[var(--bg-sidebar)] text-[var(--gr-text)]">
        {/* Brand + Rail Collapse */}
        <div className={`flex h-12 shrink-0 items-center ${expanded ? 'justify-between px-3.5' : 'justify-center'}`}>
          {expanded && (
            <span className="inline-flex items-center gap-2 text-[14px] font-semibold tracking-[-0.02em]">
              <span className="flex h-6 w-6 items-center justify-center rounded-[var(--gr-r-control)] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] text-[var(--gr-text)]">
                <Sparkles className="h-3.5 w-3.5" strokeWidth={1.5} />
              </span>
              <span>GoalRoute</span>
            </span>
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => (forceExpanded ? setMobileMenuOpen(false) : setSidebarOpen((v) => !v))}
                aria-label={expanded ? '收起导航栏' : '展开导航栏'}
                className="rounded-[var(--gr-r-control)] p-1.5 text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
              >
                {forceExpanded ? (
                  <X className="h-4 w-4" strokeWidth={1.5} />
                ) : expanded ? (
                  <PanelLeftClose className="h-4 w-4" strokeWidth={1.5} />
                ) : (
                  <PanelLeftOpen className="h-4 w-4" strokeWidth={1.5} />
                )}
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">{expanded ? '收起侧栏 (⌘\\)' : '展开侧栏 (⌘\\)'}</TooltipContent>
          </Tooltip>
        </div>

        {/* Single Global ⌘K Command Trigger (Sidebar Only) */}
        <div className={`pb-2 ${expanded ? 'px-2.5' : 'flex justify-center px-2'}`}>
          {expanded ? (
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              aria-label="打开命令面板"
              className="flex h-9 w-full items-center justify-between gap-2 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-2.5 text-[12.5px] text-[var(--gr-text-muted)] transition-colors hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)]"
            >
              <span className="inline-flex items-center gap-2 truncate">
                <Search className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                <span>搜索或跳转…</span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-0.5">
                <kbd className={KEYCAP_CLASS}>⌘</kbd>
                <kbd className={KEYCAP_CLASS}>K</kbd>
              </span>
            </button>
          ) : (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => setCmdOpen(true)}
                  aria-label="打开命令面板"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-surface)] text-[var(--gr-text-secondary)] transition-colors hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)]"
                >
                  <Search className="h-4 w-4" strokeWidth={1.5} />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">搜索或跳转 (⌘K)</TooltipContent>
            </Tooltip>
          )}
        </div>

        {/* 4 Core Spaces (36px row height, 14px 400/500, 7% neutral active, 8px radius, 16px 1.5px stroke icons) */}
        <nav aria-label="主导航" className="mt-1 space-y-0.5 px-2.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeSpace === item.id;
            const btn = (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateSpace(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex h-9 w-full items-center rounded-[var(--gr-r-control)] text-[14px] transition-colors ${
                  expanded ? 'justify-between px-2.5' : 'justify-center px-0'
                } ${active ? 'font-medium text-[var(--gr-text)]' : 'font-normal text-[var(--gr-text-secondary)] hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text)]'}`}
                style={{
                  backgroundColor: active ? 'var(--gr-nav-active)' : undefined,
                }}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon
                    className="h-4 w-4 shrink-0"
                    strokeWidth={1.5}
                    style={{ color: active ? 'var(--gr-text)' : 'var(--gr-text-muted)' }}
                  />
                  {expanded && <span className="truncate">{item.label}</span>}
                </span>
                {expanded && item.badge !== undefined && (
                  <span className="gr-v2-nums rounded-[6px] bg-[var(--gr-danger-soft)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--gr-danger)]">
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
              <span className="text-[11.5px] font-medium text-[var(--gr-text-muted)]">我的目标</span>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() =>
                      capabilities.goalCreation === 'inline' ? setAddingGoal((v) => !v) : setGoalDialogOpen(true)
                    }
                    aria-label="新建目标"
                    className="rounded-[6px] p-1 text-[var(--gr-text-muted)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={1.5} />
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
                className="h-8 w-full rounded-[var(--gr-r-control)] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] px-2.5 text-[12.5px] text-[var(--gr-text)] outline-none focus:border-[var(--gr-text-secondary)]"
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
                className="flex h-9 w-full items-center gap-2 rounded-[var(--gr-r-control)] border border-dashed border-[var(--gr-border)] px-2.5 text-left text-[12.5px] text-[var(--gr-text-muted)] transition-colors hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text-secondary)]"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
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
                  className={`flex h-9 w-full items-center rounded-[var(--gr-r-control)] text-left text-[13px] transition-colors ${
                    expanded ? 'justify-between gap-2 px-2.5' : 'justify-center px-0'
                  } ${active ? 'font-medium text-[var(--gr-text)]' : 'font-normal text-[var(--gr-text-secondary)] hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text)]'}`}
                  style={{
                    backgroundColor: active ? 'var(--gr-nav-active)' : undefined,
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
                                ? 'var(--gr-text)'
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
                    <FolderKanban className="h-4 w-4" strokeWidth={1.5} />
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

        {/* Bottom Anchor: Weekly Load + Director Tour Toggle + Account + Settings */}
        <div className="mt-auto space-y-2 border-t border-[var(--gr-border)] px-2.5 py-3">
          {expanded && (
            <div className="px-1.5">
              <div className="gr-v2-nums flex items-center justify-between text-[11px] text-[var(--gr-text-muted)]">
                <span>本周负荷</span>
                <span>
                  {weeklySummary.planned}/{weeklySummary.cap}m
                </span>
              </div>
              <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-[var(--gr-surface-subtle)]">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${weeklySummary.pct}%`,
                    backgroundColor:
                      weeklySummary.pct >= 90 ? 'var(--gr-warning)' : 'var(--gr-text-secondary)',
                  }}
                />
              </div>
            </div>
          )}

          {/* Showcase Overview Link */}
          {expanded ? (
            <Link
              to="/showcase"
              className="flex h-9 w-full items-center justify-between rounded-[var(--gr-r-control)] px-2.5 text-[13px] font-normal text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text)]"
            >
              <span className="inline-flex items-center gap-2.5">
                <Presentation className="h-4 w-4 shrink-0 text-[var(--gr-text-muted)]" strokeWidth={1.5} />
                <span>产品全览</span>
              </span>
              <ArrowUpRight className="h-3.5 w-3.5 text-[var(--gr-text-muted)]" strokeWidth={1.5} />
            </Link>
          ) : (
            <Tooltip>
              <TooltipTrigger asChild>
                <Link
                  to="/showcase"
                  aria-label="打开产品全览"
                  className="mx-auto flex h-9 w-9 items-center justify-center rounded-[var(--gr-r-control)] text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text)]"
                >
                  <Presentation className="h-4 w-4" strokeWidth={1.5} />
                </Link>
              </TooltipTrigger>
              <TooltipContent side="right">产品全览</TooltipContent>
            </Tooltip>
          )}

          {/* Director Tour Toggle (Relocated from Top Bar to Sidebar Bottom) */}
          {expanded ? (
            <button
              type="button"
              onClick={() => setDirectorOpen()}
              aria-label={directorOpen ? '关闭答辩导览' : '开启答辩导览'}
              aria-pressed={directorOpen}
              className={`flex h-9 w-full items-center justify-between rounded-[var(--gr-r-control)] px-2.5 text-[13px] transition-colors ${
                directorOpen
                  ? 'bg-[var(--gr-nav-active)] font-medium text-[var(--gr-text)]'
                  : 'font-normal text-[var(--gr-text-secondary)] hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text)]'
              }`}
            >
              <span className="inline-flex items-center gap-2.5">
                <Clapperboard className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                <span>答辩导览</span>
              </span>
              {directorOpen && (
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--gr-success)]" aria-hidden="true" />
              )}
            </button>
          ) : (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => setDirectorOpen()}
                  aria-label={directorOpen ? '关闭答辩导览' : '开启答辩导览'}
                  aria-pressed={directorOpen}
                  className={`flex h-9 w-full items-center justify-center rounded-[var(--gr-r-control)] transition-colors ${
                    directorOpen
                      ? 'bg-[var(--gr-nav-active)] text-[var(--gr-text)]'
                      : 'text-[var(--gr-text-secondary)] hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text)]'
                  }`}
                >
                  <Clapperboard className="h-4 w-4" strokeWidth={1.5} />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">{directorOpen ? '关闭答辩导览' : '开启答辩导览'}</TooltipContent>
            </Tooltip>
          )}

          <div className={`flex items-center ${expanded ? 'justify-between px-1.5' : 'flex-col gap-2'}`}>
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
                  className="rounded-[var(--gr-r-control)] p-1.5 text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
                  style={
                    activeSpace === 'settings'
                      ? { backgroundColor: 'var(--gr-nav-active)', color: 'var(--gr-text)' }
                      : undefined
                  }
                >
                  <Settings className="h-4 w-4" strokeWidth={1.5} />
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
        className="gr-v2 flex h-screen w-full overflow-hidden bg-[var(--bg-canvas)] text-[var(--gr-text)]"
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

        {/* Right Stage: Precision 48px Top Bar (Strictly 5 Items) + Main Workspace + Right AI Copilot */}
        <div className="gr-ambient-stage relative flex min-w-0 flex-1 flex-col">
          {/* 48px Minimal Top Bar: ①Space Title ②Patrol Dot ③⇧X X-Ray ④AI Copilot (⌘J) ⑤ThemeToggle */}
          <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--gr-border)] bg-[var(--bg-canvas)]/90 px-4 backdrop-blur-md sm:px-5">
            {/* ① Space Title (Plain Chinese, zero redundant subtitle) */}
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="打开导航菜单"
                className="rounded-[var(--gr-r-control)] p-1.5 text-[var(--gr-text)] hover:bg-[var(--gr-surface-hover)] lg:hidden"
              >
                <Menu className="h-4 w-4" strokeWidth={1.5} />
              </button>
              <span className="truncate text-[14px] font-medium tracking-[-0.015em] text-[var(--gr-text)]">
                {SPACE_META[activeSpace].label}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {/* ② Patrol Micro-Glow Dot (Hover tooltip / Click lightweight patrol popover) */}
              <div ref={patrolAnchorRef} className="relative">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => setPatrolPopoverOpen((v) => !v)}
                      aria-label={
                        openAlerts.length > 0 ? `巡检提醒：${openAlerts.length} 项待留意` : '巡检正常'
                      }
                      aria-expanded={patrolPopoverOpen}
                      className="inline-flex size-8 shrink-0 items-center justify-center rounded-[var(--gr-r-control)] border border-transparent text-[var(--gr-text-secondary)] transition-colors hover:border-[var(--gr-border)] hover:bg-[var(--bg-surface)]"
                    >
                      <span className="relative flex h-2 w-2">
                        {openAlerts.length > 0 && !reduced && (
                          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--gr-warning)] opacity-60" />
                        )}
                        <span
                          className="relative inline-flex h-2 w-2 rounded-full"
                          style={{
                            backgroundColor:
                              openAlerts.length > 0 ? 'var(--gr-warning)' : 'var(--gr-success)',
                          }}
                        />
                      </span>
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    {openAlerts.length > 0
                      ? `${openAlerts.length} 项待留意巡检提醒`
                      : '巡检正常 · 点击查看'}
                  </TooltipContent>
                </Tooltip>

                {patrolPopoverOpen && (
                  <div
                    role="dialog"
                    aria-label="巡检提醒列表"
                    className="gr-glass-float absolute right-0 top-10 z-50 w-[300px] rounded-[var(--gr-r-card)] p-3"
                  >
                    <div className="flex items-center justify-between border-b border-[var(--gr-border)] pb-2">
                      <span className="text-[12.5px] font-medium text-[var(--gr-text)]">
                        {openAlerts.length > 0 ? `待留意提醒（${openAlerts.length}）` : '巡检状态平稳'}
                      </span>
                      <button
                        type="button"
                        onClick={() => openAgentHubView('cognitive')}
                        className="text-[11.5px] font-medium text-[var(--gr-text-secondary)] hover:text-[var(--gr-text)]"
                      >
                        个人副脑
                      </button>
                    </div>
                    {openAlerts.length === 0 ? (
                      <p className="py-3 text-[12px] text-[var(--gr-text-secondary)]">
                        当前各目标节奏平稳，暂无逾期或过载风险。
                      </p>
                    ) : (
                      <ul className="mt-2 max-h-[220px] space-y-1.5 overflow-y-auto">
                        {openAlerts.slice(0, 4).map((alert) => (
                          <li
                            key={alert.alertId}
                            className="flex items-start justify-between gap-2 rounded-[var(--gr-r-control)] bg-[var(--bg-elevated)] px-2.5 py-2"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-[12px] font-medium text-[var(--gr-text)]">
                                {alert.title}
                              </p>
                              <p className="mt-0.5 line-clamp-2 text-[11px] text-[var(--gr-text-secondary)]">
                                {alert.summary}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleDismissAlert(alert.alertId)}
                              aria-label={`忽略提醒：${alert.title}`}
                              className="shrink-0 rounded-[6px] p-1 text-[var(--gr-text-muted)] hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
                            >
                              <X className="h-3 w-3" strokeWidth={1.5} />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>

              {/* ② Voice Brain Dump Trigger */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => setVoiceOpen(true)}
                    aria-label="打开语音灵感倾倒箱"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-surface)] text-[var(--gr-text-secondary)] transition-colors hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)]"
                  >
                    <Mic className="h-4 w-4" strokeWidth={1.5} />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom">语音灵感倾倒</TooltipContent>
              </Tooltip>

              {/* ③ ⇧X Under-the-Hood X-Ray Toggle */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={toggleXRay}
                    aria-label={xrayEnabled ? '关闭引擎盖透视' : '开启引擎盖透视'}
                    aria-pressed={xrayEnabled}
                    className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--gr-r-control)] border px-2.5 text-[12px] font-medium transition-colors ${
                      xrayEnabled
                        ? 'border-[var(--gr-border-strong)] bg-[var(--gr-nav-active)] text-[var(--gr-text)]'
                        : 'border-[var(--gr-border)] bg-[var(--bg-surface)] text-[var(--gr-text-secondary)] hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)]'
                    }`}
                  >
                    <ScanEye className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                    <span className="hidden items-center gap-0.5 sm:inline-flex">
                      <kbd className={KEYCAP_CLASS}>⇧</kbd>
                      <kbd className={KEYCAP_CLASS}>X</kbd>
                    </span>
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  {xrayEnabled ? '关闭引擎盖透视 (⇧X)' : '开启引擎盖透视 (⇧X)'}
                </TooltipContent>
              </Tooltip>

              {/* ④ Right AI Copilot Split Toggle (⌘J) */}
              {capabilities.chat && (
                <button
                  type="button"
                  onClick={() => setCopilotOpen()}
                  aria-label={copilotOpen ? '收起 AI 副驾分屏' : '展开 AI 副驾分屏'}
                  aria-pressed={copilotOpen}
                  className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--gr-r-control)] border px-2.5 text-[12px] font-medium transition-colors ${
                    copilotOpen
                      ? 'border-[var(--gr-border-strong)] bg-[var(--gr-nav-active)] text-[var(--gr-text)]'
                      : 'border-[var(--gr-border)] bg-[var(--bg-surface)] text-[var(--gr-text-secondary)] hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)]'
                  }`}
                >
                  <PanelRight className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                  <span className="hidden sm:inline">AI 副驾</span>
                  <span className="hidden items-center gap-0.5 xl:inline-flex">
                    <kbd className={KEYCAP_CLASS}>⌘</kbd>
                    <kbd className={KEYCAP_CLASS}>J</kbd>
                  </span>
                </button>
              )}

              {/* ⑤ ThemeToggle (View Transitions Circular Aperture) */}
              <ThemeToggle compact />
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
                  <Sparkles className="h-4 w-4 animate-spin" strokeWidth={1.5} />
                  正在读取目标与计划…
                </div>
              )}

              {/* Space 1: Today Focus */}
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
                  onQuickCapture={handleQuickCapture}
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

              {/* Space 2: Living Route & Global Schedule */}
              {!loadError && !loading && activeSpace === 'route' && !activeGoal && (
                <WorkspaceMessage
                  heading="还没有目标"
                  description="先创建一个目标，再回到这里查看路线星图、时间轴与全局日程。"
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
                  copilotOpen={copilotOpen}
                  copilotReply={sendingPrompt ? '规划助手正在按指令起草调整方案…' : copilotReply}
                  onDismissCopilotReply={() => setCopilotReply(null)}
                  onOpenStudio={(view) => openStudioView(view, activeGoal.id)}
                  onSelectTask={toggleSelectedTask}
                  onToggleComplete={handleQuickToggleComplete}
                  onShiftTaskDate={handleShiftTaskDate}
                  onAddTask={handleAddTask}
                  canAddTask={capabilities.quickAddTask}
                  onAskAssistant={() => void handleStartRoutePlanning()}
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

              {/* Space 3: Multi-Goal Overview + Schedule Sandbox Slot */}
              {!loadError && !loading && activeSpace === 'studio' && (
                <div className="gr-v2-scroll gr-director-pad h-full overflow-y-auto px-4 py-6 sm:px-8 sm:py-7">
                  <div className="@container mx-auto max-w-[1160px] space-y-8">
                    <section aria-label="全部目标总览" className="space-y-4">
                      <div className="flex flex-wrap items-end justify-between gap-3">
                        <div className="space-y-1">
                          <h1 className="text-[22px] font-semibold leading-[1.2] tracking-[-0.025em] text-[var(--gr-text)]">
                            排期沙盘
                          </h1>
                          <p className="text-[13px] text-[var(--gr-text-secondary)]">
                            统筹查看所有目标的推进节奏，并在试算方案确认后应用计划。
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setGoalSubTab('calendar')}
                            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-3 text-[12px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)]"
                          >
                            <CalendarRange className="h-3.5 w-3.5" strokeWidth={1.5} />
                            <span>全局日程</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setGoalDialogOpen(true)}
                            aria-label="在沙盘中新建目标"
                            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--gr-r-control)] bg-[var(--gr-cta-bg)] px-3 text-[12px] font-medium text-[var(--gr-cta-fg)] transition-colors hover:bg-[var(--gr-cta-bg-hover)]"
                          >
                            <Plus className="h-3.5 w-3.5" strokeWidth={1.5} />
                            <span>新建目标</span>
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
                              glow="none"
                              interactive
                              onClick={() => setActiveGoalId(g.id)}
                              className={`flex flex-col justify-between rounded-[var(--gr-r-card)] p-5 ${
                                isCurrent ? 'border-[var(--gr-border-strong)]' : ''
                              }`}
                            >
                              <div className="space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="rounded-[6px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--gr-text-secondary)]">
                                    {g.category}
                                  </span>
                                  <span className="gr-v2-mono text-[11px] text-[var(--gr-text-muted)]">
                                    {g.sourceVersion}
                                  </span>
                                </div>
                                <h2 className="text-[14.5px] font-semibold leading-snug text-[var(--gr-text)]">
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
                                    className="h-full rounded-full bg-[var(--gr-text)]"
                                    style={{ width: `${Math.max(4, pct)}%`, opacity: 0.78 }}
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
                                    className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--gr-text-secondary)] hover:text-[var(--gr-text)]"
                                  >
                                    <span>进入路线</span>
                                    <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                                  </button>
                                </div>
                              </div>
                            </GlowCard>
                          );
                        })}
                      </div>
                    </section>

                    {/* Pluggable Schedule Studio Slot (Preserves 100% 8111ab7 real slot + WS whitebox stream) */}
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

              {/* Space 4: 专注与成长 (F5 Focus Station: 心流专注舱 / 成长年鉴桑基图 / 现实世界连接器) */}
              {!loadError && !loading && activeSpace === 'focus' && (
                <div className="gr-v2-scroll gr-director-pad h-full overflow-y-auto px-4 py-6 sm:px-8 sm:py-7">
                  <div className="@container mx-auto max-w-[1160px] space-y-6">
                    <FocusStationPanel
                      goalId={activeGoal?.id}
                      goalTitle={activeGoal?.title}
                      taskId={selectedTask?.id ?? activeGoalTasks[0]?.id}
                      taskTitle={selectedTask?.title ?? activeGoalTasks[0]?.title}
                      theme={dark ? 'dark' : 'light'}
                      onSessionLogged={(record) => {
                        const targetId = record.taskId || selectedTask?.id || activeGoalTasks[0]?.id;
                        if (targetId && record.persistedVia !== 'api') {
                          void handleAddLog(
                            targetId,
                            Math.max(1, record.actualMinutes),
                            '完成内容',
                            record.note || '心流专注舱完成记录',
                          );
                        }
                        retryLoad();
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Space 5: 个人副脑槽位 */}
              {!loadError && !loading && activeSpace === 'agent-hub' && (
                <div className="gr-v2-scroll gr-director-pad h-full overflow-y-auto px-4 py-6 sm:px-8 sm:py-7">
                  <div className="@container mx-auto max-w-[1160px] space-y-6">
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

              {/* Space 6: 对比实验室 (F4 正反对比实验室) */}
              {!loadError && !loading && activeSpace === 'lab' && (
                <div className="gr-v2-scroll gr-director-pad h-full overflow-y-auto px-4 py-6 sm:px-8 sm:py-7">
                  <div className="@container mx-auto max-w-[1160px] space-y-6">
                    <AbComparisonLab />
                  </div>
                </div>
              )}

              {/* Space 7: Settings */}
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
                  className="fixed inset-y-0 right-0 z-30 flex w-full max-w-[380px] flex-col overflow-hidden border-l border-[var(--gr-border)] bg-[var(--bg-surface)] shadow-[var(--gr-shadow-popover)] lg:static lg:z-auto lg:shrink-0 lg:shadow-none"
                >
                  <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-[var(--gr-border)] bg-[var(--bg-surface)] px-3.5">
                    <div className="flex items-center gap-2">
                      <Sparkles className="h-3.5 w-3.5 text-[var(--gr-text-secondary)]" strokeWidth={1.5} />
                      <span className="text-[13px] font-medium text-[var(--gr-text)]">AI 规划副驾</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleNewChat()}
                        aria-label="新建规划对话"
                        className="rounded-[var(--gr-r-control)] px-2 py-1 text-[11.5px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
                      >
                        + 新对话
                      </button>
                      <button
                        type="button"
                        onClick={() => setCopilotOpen(false)}
                        aria-label="关闭 AI 副驾分屏"
                        className="rounded-[var(--gr-r-control)] p-1 text-[var(--gr-text-muted)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
                      >
                        <X className="h-3.5 w-3.5" strokeWidth={1.5} />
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
                  className="fixed inset-y-0 right-0 z-[45] w-full max-w-[404px] border border-[var(--gr-border-strong)] sm:inset-y-3 sm:right-3 sm:overflow-hidden sm:rounded-[var(--gr-r-dialog)]"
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
                    onStartFocusTimer={(session) => setFocusSession(session)}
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
                      toast.success(`已为「${task.title}」生成微步拆解草案`, {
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

          {/* Easter Egg #4: 5-Minute Zero-Friction Focus Timer Pill */}
          <FocusTimerPill
            session={focusSession}
            onDismiss={() => setFocusSession(null)}
            onCompleteAndLog={handleFocusCompleteAndLog}
          />

          {/* Easter Egg #1: Under-the-Hood X-Ray Overlay (⇧X) */}
          <XRayOverlay
            activeGoalTitle={activeGoal?.title}
            taskCount={tasks.length}
            pendingProposalCount={proposal.status === 'PENDING_REVIEW' ? 1 : 0}
            patrolCount={openAlerts.length}
            hasDirectorBarOpen={directorOpen}
          />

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

          {/* Command Palette (⌘K + IME Guard + Chinese Easter Egg Commands) */}
          {/* Voice & Multi-Goal Brain Dump Modal (F4) */}
          <BrainDumpModal
            open={voiceOpen}
            onClose={() => {
              setVoiceOpen(false);
              if (searchParams.get('voice')) {
                setSearchParams((prev) => {
                  const next = new URLSearchParams(prev);
                  next.delete('voice');
                  return next;
                });
              }
            }}
            onDispatchActions={(actions) => {
              void (async () => {
                for (const act of actions) {
                  const matchedGoal = goals.find(
                    (g) =>
                      g.title.includes(act.goalTitle) ||
                      act.goalTitle.includes(g.title),
                  );
                  await handleQuickCapture({
                    title: act.actionTitle,
                    rawText: act.actionTitle,
                    dueDate: addDays(todayISO(), 2),
                    plannedMinutes: act.estimatedMinutes || 30,
                    priority: '中',
                    goalId: matchedGoal?.id ?? activeGoal?.id ?? null,
                  });
                }
                setVoiceOpen(false);
              })();
            }}
          />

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
            xrayEnabled={xrayEnabled}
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
            onToggleXRay={toggleXRay}
            onOpenDreamReview={() => openAgentHubView('skills')}
            onOpenConnectAi={() => openAgentHubView('mcp')}
            onSeedDemoData={() => void handleSeedDemoData()}
            onToggleTheme={toggleTheme}
            onApplyProposal={handleConfirmProposal}
            onNewChat={() => void handleNewChat()}
          />

          {/* Mobile Bottom Navigation */}
          <nav
            aria-label="移动端底栏导航"
            className="grid h-14 shrink-0 auto-cols-fr grid-flow-col border-t border-[var(--gr-border)] bg-[var(--bg-sidebar)] lg:hidden"
          >
            {[
              { id: 'today' as const, label: '今日', icon: Compass },
              { id: 'route' as const, label: '路线', icon: GitBranch },
              { id: 'studio' as const, label: '沙盘', icon: Layers },
              { id: 'agent-hub' as const, label: '副脑', icon: BrainCircuit },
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
                    color: active ? 'var(--gr-text)' : 'var(--gr-text-muted)',
                  }}
                >
                  <Icon className="h-4 w-4" strokeWidth={1.5} />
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
