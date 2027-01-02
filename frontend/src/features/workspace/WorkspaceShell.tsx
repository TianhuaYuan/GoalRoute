import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { Popover } from 'radix-ui';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowUpRight,
  Bell,
  BrainCircuit,
  CalendarRange,
  Clapperboard,
  Compass,
  FlaskConical,
  FolderKanban,
  GitBranch,
  Headphones,
  Inbox,
  Layers,
  Menu,
  MessageCircle,
  Mic,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  Plug,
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
  getGlobalCalendar,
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
import {
  emitDataMutated,
  extractCurrentWeekSummary,
  getCurrentWeekRange,
  useDataMutatedListener,
  type CurrentWeekSummary,
} from '../../shared/events/dataBus';
import { useImeGuard } from '../../shared/hooks/useImeGuard';
import { GR_REDUCED_FADE, GR_SPRINGS } from '../../shared/motion/motionTokens';
import { GlowCard, SlidingNumber, ThemeToggle } from '../../shared/motion/Primitives';
import {
  useXRay,
  XRAY_EXIT_LABEL,
  XRAY_TRIGGER_LABEL,
} from '../../shared/xray/XRayContext';
import { XRayOverlay } from '../../shared/xray/XRayOverlay';
import { useThemeMode } from '../../theme';
import { addDays, todayISO } from '../../utils/due';
import { GoalRouteLogo } from '../../components/brand';
import { AssistantChatWorkspace } from '../assistant/AssistantChatWorkspace';
import type { GoalRouteWhiteboxEvent } from '../assistant/agui/wsClient';
import { BlueprintMarketModal, DailyCheckinWidget } from '../blueprints-journal';
import { DefenseStageOverlay } from '../defense-stage';
import type { GoalRouteCustomEvent } from '../glassbox/types';
import { FocusTimerPill, type FocusTimerSession } from '../execution/FocusTimerPill';
import { TaskExecutionDrawer } from '../execution/TaskExecutionDrawer';
import { FocusStationPanel } from '../focus-station';
import { GoalCreateDialog } from '../goals/GoalCreateDialog';
import { emptyProposalFor } from '../goals/goalMappers';
import { LivingRouteView, type GoalSubTab } from '../goals/LivingRouteView';
import { SettingsView } from '../goals/WorkspaceSecondaryViews';
import { LifeRpgPanel } from '../life-rpg';
import { OnboardingTourOverlay, ShortcutAtlasModal } from '../portability-guide';
import { AbComparisonLab, BrainDumpModal } from '../showcase';
import { BottomDockStack } from './BottomDockStack';
import { CommandPalette } from './CommandPalette';
import type { V2TaskItem } from './demoData';
import { DirectorBar, type DirectorNavigationTarget } from './DirectorBar';
import {
  getSlotRegistry,
  subscribeSlotRegistry,
  type AgentHubTab,
  type ConnectTab,
  type GlassboxStudioView,
  type MemoryTab,
  type PlanTab,
} from './slotRegistry';
import { TodayBentoCockpit, type QuickCapturePayload } from './TodayBentoCockpit';
import { useApiWorkspaceStore } from './useApiWorkspaceStore';
import { useDemoWorkspaceStore } from './useDemoWorkspaceStore';
import type { V2WorkspaceStore } from './workspaceStore';

export type WorkspaceSpace = 'home' | 'plan' | 'memory' | 'connect' | 'lab' | 'settings';
export type { ConnectTab, MemoryTab, PlanTab } from './slotRegistry';

const VALID_SUBTABS = new Set<GoalSubTab>(['graph', 'timeline', 'calendar', 'review', 'learning']);
const VALID_PLAN_TABS = new Set<PlanTab>(['route', 'simulate', 'dojo', 'focus']);
const VALID_MEMORY_TABS = new Set<MemoryTab>(['cognitive', 'skills']);
const VALID_CONNECT_TABS = new Set<ConnectTab>(['wechat', 'mcp', 'import']);

export const SPACE_META: Record<WorkspaceSpace, { label: string }> = {
  home: { label: '个人助手' },
  plan: { label: '计划与执行' },
  memory: { label: '记忆与技能' },
  connect: { label: '多端连接' },
  lab: { label: '对比实验室' },
  settings: { label: '模型与设置' },
};

const PLAN_TABS: ReadonlyArray<{ id: PlanTab; label: string; icon: typeof GitBranch }> = [
  { id: 'route', label: '路线与日程', icon: GitBranch },
  { id: 'simulate', label: '推演与变更', icon: Layers },
  { id: 'dojo', label: '伴学与播客', icon: Headphones },
  { id: 'focus', label: '专注与复盘', icon: Timer },
];

const MEMORY_TABS: ReadonlyArray<{ id: MemoryTab; label: string; icon: typeof BrainCircuit }> = [
  { id: 'cognitive', label: '认知与记忆', icon: BrainCircuit },
  { id: 'skills', label: '方法卡与例行', icon: Sparkles },
];

const CONNECT_TABS: ReadonlyArray<{ id: ConnectTab; label: string; icon: typeof MessageCircle }> = [
  { id: 'wechat', label: '微信与手机推送', icon: MessageCircle },
  { id: 'mcp', label: '开放 MCP 与外部 AI', icon: Plug },
  { id: 'import', label: '现实世界导入与同步', icon: Inbox },
];

const PRIMARY_ACTION_CLASS =
  'inline-flex h-10 items-center justify-center rounded-[var(--gr-r-control)] bg-[var(--gr-cta-bg)] px-4 text-[14px] font-medium text-[var(--gr-cta-fg)] transition-colors duration-[var(--gr-duration-fast)] ease-[var(--gr-ease-breath)] hover:bg-[var(--gr-cta-bg-hover)]';

const KEYCAP_CLASS = 'gr-kbd gr-v2-mono text-[13px]';

/** 统一润色演示与巡检文案：消除旧版 2.0 命名与算法黑话，保持 3 秒自解释人话 */
function sanitizePatrolCopy(text: string): string {
  return text
    .replaceAll('帕累托沙盘', '多方案推演')
    .replaceAll('八周 Python 异步实战', '三个月掌握 Python 与 FastAPI 工程实战')
    .replaceAll('完成 GoalRoute 2.0 架构重构与毕业设计答辩', '完成毕业设计论文定稿与答辩演练')
    .replaceAll('GoalRoute 2.0', 'GoalRoute')
    .replaceAll('5 分钟微步粉碎机', '5 分钟微步拆解')
    .replaceAll('完成第 6 章性能基线与消融对比图表', '核对第 6 章性能基线表格与测试证据索引');
}

function sanitizePatrolAlert(alert: PatrolAlertDto): PatrolAlertDto {
  return {
    ...alert,
    title: sanitizePatrolCopy(alert.title),
    summary: sanitizePatrolCopy(alert.summary),
  };
}

interface ResolvedUrlState {
  space: WorkspaceSpace;
  planTab: PlanTab;
  memoryTab: MemoryTab;
  connectTab: ConnectTab;
  urlGoalSubTab: GoalSubTab | null;
}

/** 兼容旧版 `?space=` 参数（today -> home, route/studio/focus -> plan, agent-hub -> memory） */
function resolveUrlState(
  rawSpace: string | null,
  rawTab: string | null,
  rawView: string | null,
): ResolvedUrlState {
  const viewSubTab = rawView && VALID_SUBTABS.has(rawView as GoalSubTab) ? (rawView as GoalSubTab) : null;
  const tabAsSubTab = rawTab && VALID_SUBTABS.has(rawTab as GoalSubTab) ? (rawTab as GoalSubTab) : null;

  if (!rawSpace || rawSpace === 'home' || rawSpace === 'today') {
    return {
      space: 'home',
      planTab: 'route',
      memoryTab: 'cognitive',
      connectTab: 'wechat',
      urlGoalSubTab: null,
    };
  }
  if (rawSpace === 'route') {
    return {
      space: 'plan',
      planTab: 'route',
      memoryTab: 'cognitive',
      connectTab: 'wechat',
      urlGoalSubTab: viewSubTab ?? tabAsSubTab,
    };
  }
  if (rawSpace === 'studio') {
    return {
      space: 'plan',
      planTab: 'simulate',
      memoryTab: 'cognitive',
      connectTab: 'wechat',
      urlGoalSubTab: null,
    };
  }
  if (rawSpace === 'focus') {
    return {
      space: 'plan',
      planTab: 'focus',
      memoryTab: 'cognitive',
      connectTab: 'wechat',
      urlGoalSubTab: null,
    };
  }
  if (rawSpace === 'plan') {
    const planTab: PlanTab =
      rawTab && VALID_PLAN_TABS.has(rawTab as PlanTab) ? (rawTab as PlanTab) : 'route';
    return {
      space: 'plan',
      planTab,
      memoryTab: 'cognitive',
      connectTab: 'wechat',
      urlGoalSubTab: planTab === 'route' ? (viewSubTab ?? tabAsSubTab) : null,
    };
  }
  if (rawSpace === 'memory' || rawSpace === 'agent-hub') {
    const memoryTab: MemoryTab =
      rawTab && VALID_MEMORY_TABS.has(rawTab as MemoryTab) ? (rawTab as MemoryTab) : 'cognitive';
    return {
      space: 'memory',
      planTab: 'route',
      memoryTab,
      connectTab: 'wechat',
      urlGoalSubTab: null,
    };
  }
  if (rawSpace === 'connect') {
    const connectTab: ConnectTab =
      rawTab && VALID_CONNECT_TABS.has(rawTab as ConnectTab) ? (rawTab as ConnectTab) : 'wechat';
    return {
      space: 'connect',
      planTab: 'route',
      memoryTab: 'cognitive',
      connectTab,
      urlGoalSubTab: null,
    };
  }
  if (rawSpace === 'lab' || rawSpace === 'settings') {
    return {
      space: rawSpace,
      planTab: 'route',
      memoryTab: 'cognitive',
      connectTab: 'wechat',
      urlGoalSubTab: null,
    };
  }
  return {
    space: 'home',
    planTab: 'route',
    memoryTab: 'cognitive',
    connectTab: 'wechat',
    urlGoalSubTab: null,
  };
}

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
        className="gr-surface-card w-full max-w-[420px] rounded-[var(--gr-r-card)] p-6 text-center sm:p-7"
        role="status"
      >
        <h2 className="text-[16px] font-semibold text-[var(--gr-text)]">{heading}</h2>
        {description && (
          <p className="mt-2 text-[14px] leading-[1.65] text-[var(--gr-text-secondary)]">{description}</p>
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
  const navigate = useNavigate();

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

  // URL-synced 4 core spaces + sub-tabs + task drawer + right AI copilot split
  const urlState = useMemo(
    () => resolveUrlState(searchParams.get('space'), searchParams.get('tab'), searchParams.get('view')),
    [searchParams],
  );
  const activeSpace = urlState.space;
  const planTab = urlState.planTab;
  const memoryTab = urlState.memoryTab;
  const connectTab = urlState.connectTab;

  const [goalSubTab, setGoalSubTabState] = useState<GoalSubTab>(urlState.urlGoalSubTab ?? 'graph');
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
  const [blueprintMarketOpen, setBlueprintMarketOpen] = useState(false);
  const [defenseStageOpen, setDefenseStageOpen] = useState(false);
  const [shortcutAtlasOpen, setShortcutAtlasOpen] = useState(false);
  const [onboardingTourOpen, setOnboardingTourOpen] = useState(false);
  const [newGoalTitle, setNewGoalTitle] = useState('');
  const [attachedTask, setAttachedTask] = useState<V2TaskItem | null>(null);
  const [copilotReply, setCopilotReply] = useState<string | null>(null);
  const [sendingPrompt, setSendingPrompt] = useState(false);
  const [studioView, setStudioView] = useState<GlassboxStudioView>('sandbox');
  const [memoryAgentTab, setMemoryAgentTab] = useState<AgentHubTab>('cognitive');
  const [importAgentTab, setImportAgentTab] = useState<AgentHubTab>('telemetry');
  const [homeFocusSection, setHomeFocusSection] = useState<'assistant' | 'council'>('assistant');
  const [whiteboxEvents, setWhiteboxEvents] = useState<GoalRouteCustomEvent[]>([]);
  const [focusSession, setFocusSession] = useState<FocusTimerSession | null>(null);

  const [patrolAlerts, setPatrolAlerts] = useState<PatrolAlertDto[]>([]);
  const [cognitiveProfile, setCognitiveProfile] = useState<CognitiveProfileDto | null>(null);
  const [currentWeekSummary, setCurrentWeekSummary] = useState<CurrentWeekSummary | null>(null);

  const handleWhiteboxEvent = useCallback((event: GoalRouteWhiteboxEvent) => {
    setWhiteboxEvents((prev) => [...prev.slice(-59), event as unknown as GoalRouteCustomEvent]);
  }, []);

  const mergedWhiteboxEvents = useMemo<GoalRouteCustomEvent[]>(() => {
    const live = (chatWhiteboxEvents ?? []) as unknown as GoalRouteCustomEvent[];
    if (live.length === 0) return whiteboxEvents;
    if (whiteboxEvents.length === 0) return live;
    return [...live, ...whiteboxEvents].slice(-60);
  }, [chatWhiteboxEvents, whiteboxEvents]);

  /** P1-11 修复：切换空间时自动清除残留 `&tab=` 与 `&view=`，仅当本次显式传入新 tab 时写入 */
  const navigateSpace = useCallback(
    (space: WorkspaceSpace, explicitTab?: string) => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        if (space === 'home') next.delete('space');
        else next.set('space', space);
        if (explicitTab) {
          next.set('tab', explicitTab);
        } else {
          next.delete('tab');
        }
        next.delete('view');
        return next;
      });
      if (space === 'home') {
        setHomeFocusSection('assistant');
      }
      setMobileMenuOpen(false);
      setPatrolPopoverOpen(false);
    },
    [setSearchParams],
  );

  const selectPlanTab = useCallback(
    (tab: PlanTab) => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set('space', 'plan');
        next.set('tab', tab);
        if (tab !== 'route') next.delete('view');
        return next;
      });
      setMobileMenuOpen(false);
    },
    [setSearchParams],
  );

  const selectMemoryTab = useCallback(
    (tab: MemoryTab) => {
      setMemoryAgentTab(tab === 'skills' ? 'skills' : 'cognitive');
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set('space', 'memory');
        next.set('tab', tab);
        next.delete('view');
        return next;
      });
      setMobileMenuOpen(false);
    },
    [setSearchParams],
  );

  const selectConnectTab = useCallback(
    (tab: ConnectTab) => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set('space', 'connect');
        next.set('tab', tab);
        next.delete('view');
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
        next.set('space', 'plan');
        next.set('tab', 'route');
        next.set('view', tab);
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
        if (target.space === 'memory') setMemoryAgentTab(target.agentHubTab);
        else if (target.space === 'connect' && target.connectTab === 'import') {
          setImportAgentTab(target.agentHubTab);
        }
      }
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        if (target.space === 'home') next.delete('space');
        else next.set('space', target.space);

        const nextTab = target.planTab ?? target.memoryTab ?? target.connectTab;
        if (nextTab) next.set('tab', nextTab);
        else next.delete('tab');

        if (target.space === 'plan' && (target.planTab ?? 'route') === 'route' && target.subTab) {
          next.set('view', target.subTab);
        } else {
          next.delete('view');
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

  // Sync subTab when URL history changes
  useEffect(() => {
    if (urlState.urlGoalSubTab && urlState.urlGoalSubTab !== goalSubTab) {
      setGoalSubTabState(urlState.urlGoalSubTab);
    }
  }, [urlState.urlGoalSubTab, goalSubTab]);

  // Keep memoryAgentTab aligned with URL memoryTab
  useEffect(() => {
    if (activeSpace !== 'memory') return;
    if (memoryTab === 'skills') {
      setMemoryAgentTab('skills');
    } else if (memoryAgentTab === 'skills') {
      setMemoryAgentTab('cognitive');
    }
  }, [activeSpace, memoryTab, memoryAgentTab]);

  // Synchronize document.title across spaces
  useEffect(() => {
    document.title = `${SPACE_META[activeSpace].label} · GoalRoute`;
  }, [activeSpace, loading, goals.length]);

  /** P0-7：统一拉取权威 currentWeekSummary、巡检提醒与认知画像 */
  const refreshGlobalData = useCallback(async () => {
    const { weekStart, weekEnd } = getCurrentWeekRange();
    const [calResult, alertsResult, profileResult] = await Promise.allSettled([
      getGlobalCalendar(weekStart, weekEnd),
      getPatrolAlerts(true),
      getCognitiveProfile(),
    ]);
    if (calResult.status === 'fulfilled') {
      const summary = extractCurrentWeekSummary(calResult.value);
      if (summary) setCurrentWeekSummary(summary);
    }
    if (alertsResult.status === 'fulfilled') {
      setPatrolAlerts(alertsResult.value.items.map(sanitizePatrolAlert));
    }
    if (profileResult.status === 'fulfilled') {
      setCognitiveProfile(profileResult.value);
    }
  }, []);

  useEffect(() => {
    void refreshGlobalData();
  }, [refreshGlobalData]);

  // 监听全站 goalroute:data-mutated 事件：实时刷新本周负荷、巡检提醒与目标数据
  useDataMutatedListener((detail) => {
    void refreshGlobalData();
    if (!detail.source?.startsWith('workspace:')) {
      retryLoad();
    }
  });

  const handleDataSeeded = useCallback(async () => {
    retryLoad();
    await refreshGlobalData();
  }, [refreshGlobalData, retryLoad]);

  const handleSeedDemoData = useCallback(async () => {
    try {
      if (IS_API) {
        const result = await seedDemoData();
        emitDataMutated('shell:seed_demo');
        await handleDataSeeded();
        const logPart = result.logCount > 0 ? `、${result.logCount} 条执行日志` : '';
        toast.success(
          `已载入演示数据：${result.goalCount} 个目标、${result.taskCount} 项任务${logPart}`,
        );
      } else {
        resetMock20State();
        emitDataMutated('shell:seed_demo');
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

  const tasks = allTasks;
  const activeGoal = goals.find((g) => g.id === activeGoalId) ?? goals[0];
  const activeGoalTasks = store.tasks;
  const activeGoalLogs = logs;
  const activeSession = chatSession;
  const selectedTask = selectedTaskId ? tasks.find((t) => t.id === selectedTaskId) ?? null : null;
  const attentionCount = tasks.filter((t) => t.status === 'BLOCKED' || t.dueBadge === 'overdue').length;
  const openAlerts = useMemo(() => patrolAlerts.filter((a) => a.status === 'OPEN'), [patrolAlerts]);
  const proposal = store.proposal ?? emptyProposalFor(activeGoal?.id ?? '');

  // P0-7：优先读取 GET /api/v1/calendar/global 权威 currentWeekSummary，与首页/日历/复盘完全同源
  const weeklySummary = useMemo(() => {
    if (currentWeekSummary) {
      const cap = currentWeekSummary.capacityMinutes || 240;
      const planned = currentWeekSummary.plannedMinutes;
      const ratioPct = Math.round((currentWeekSummary.ratio ?? planned / cap) * 100);
      return { cap, planned, pct: Math.min(100, Math.max(0, ratioPct)), rawPct: ratioPct };
    }
    const cap = goals.reduce((sum, g) => sum + (g.weeklyCapacityMinutes || 240), 0) || 240;
    const planned = tasks
      .filter((t) => t.status !== 'COMPLETED')
      .reduce((sum, t) => sum + t.plannedMinutes, 0);
    const ratioPct = Math.round((planned / cap) * 100);
    return { cap, planned, pct: Math.min(100, Math.max(0, ratioPct)), rawPct: ratioPct };
  }, [currentWeekSummary, goals, tasks]);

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
    emitDataMutated('shell:dismiss_alert');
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
    setGoalSubTabState('graph');
    navigateSpace('plan', 'route');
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
  }, [
    activeGoal,
    capabilities.chat,
    capabilities.quickAddTask,
    handleSendChat,
    sendRoutePrompt,
    setCopilotOpen,
    startPlanning,
  ]);

  const handleFocusCompleteAndLog = useCallback(
    async (taskId: string, elapsedMinutes: number, note: string) => {
      await handleAddLog(taskId, Math.max(1, elapsedMinutes), '完成内容', note);
      setFocusSession(null);
    },
    [handleAddLog],
  );

  const openStudioView = useCallback(
    (view: GlassboxStudioView, goalId?: string) => {
      if (goalId) setActiveGoalId(goalId);
      setStudioView(view);
      navigateSpace('plan', 'simulate');
    },
    [navigateSpace, setActiveGoalId],
  );

  const openAgentHubView = useCallback(
    (tab: AgentHubTab) => {
      if (tab === 'skills') {
        setMemoryAgentTab('skills');
        navigateSpace('memory', 'skills');
        return;
      }
      if (tab === 'cognitive' || tab === 'memory') {
        setMemoryAgentTab(tab);
        navigateSpace('memory', 'cognitive');
        return;
      }
      if (tab === 'wechat') {
        navigateSpace('connect', 'wechat');
        return;
      }
      if (tab === 'mcp') {
        navigateSpace('connect', 'mcp');
        return;
      }
      setImportAgentTab(tab);
      navigateSpace('connect', 'import');
    },
    [navigateSpace],
  );

  const handleOpenCouncil = useCallback(() => {
    setHomeFocusSection('council');
    navigateSpace('home');
    if (!slotRegistry.isAgentHomeStageMounted && capabilities.chat) {
      void handleSendToCopilot(
        `请启动四专家圆桌智囊团（务实架构师、严苛评委、反内耗精力教练、排期精算师），围绕「${activeGoal?.title ?? '本周多目标平衡'}」给出一份两轮交锋后的可执行共识方案。`,
      );
    }
  }, [activeGoal?.title, capabilities.chat, navigateSpace, slotRegistry.isAgentHomeStageMounted]);

  const AgentHomeStageSlot = slotRegistry.agentHomeStageSlot;
  const GlassboxSlot = slotRegistry.glassboxStudioSlot;
  const AgentHubSlot = slotRegistry.agentHubSlot;
  const KnowledgeDojoSlot = slotRegistry.knowledgeDojoSlot;
  const ChinaConnectorsSlot = slotRegistry.chinaConnectorsSlot;
  const DocVaultSlot = slotRegistry.docVaultSlot;
  const displayUserLabel = IS_API ? userLabel.split(' <')[0] : 'Tianhua';

  const currentDirectorAgentHubTab: AgentHubTab =
    activeSpace === 'memory'
      ? memoryAgentTab
      : activeSpace === 'connect'
        ? connectTab === 'wechat'
          ? 'wechat'
          : connectTab === 'mcp'
            ? 'mcp'
            : importAgentTab
        : 'cognitive';

  const renderSidebar = (forceExpanded: boolean) => {
    const expanded = forceExpanded ? true : sidebarOpen;
    const navItems: Array<{
      id: WorkspaceSpace;
      label: string;
      icon: typeof Compass;
      badge?: number;
    }> = [
      { id: 'home', label: '个人助手', icon: Compass, badge: attentionCount > 0 ? attentionCount : undefined },
      { id: 'plan', label: '计划与执行', icon: GitBranch },
      { id: 'memory', label: '记忆与技能', icon: BrainCircuit },
      { id: 'connect', label: '多端连接', icon: Plug },
    ];

    return (
      <div className="flex h-full flex-col border-r border-[var(--gr-border)] bg-[var(--bg-sidebar)] text-[var(--gr-text)]">
        {/* Brand + Rail Collapse */}
        <div className={`flex h-12 shrink-0 items-center ${expanded ? 'justify-between px-3.5' : 'justify-center'}`}>
          {expanded && <GoalRouteLogo variant="lockup" size={24} />}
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
        <div className={`pb-2.5 ${expanded ? 'px-2.5' : 'flex justify-center px-2'}`}>
          {expanded ? (
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              aria-label="打开命令面板"
              className="flex h-9 w-full items-center justify-between gap-2 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-3 text-[13.5px] text-[var(--gr-text-muted)] transition-colors hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)]"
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

        {/* 4 Core Spaces */}
        <nav aria-label="主导航" className="mt-0.5 space-y-1 px-2.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeSpace === item.id;
            const btn = (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateSpace(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex h-10 w-full items-center rounded-[var(--gr-r-control)] text-[14.5px] transition-colors ${
                  expanded ? 'justify-between px-3' : 'justify-center px-0'
                } ${active ? 'font-semibold text-[var(--gr-text)]' : 'font-normal text-[var(--gr-text-secondary)] hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text)]'}`}
                style={{
                  backgroundColor: active ? 'var(--gr-nav-active)' : undefined,
                }}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon
                    className="h-4 w-4 shrink-0"
                    strokeWidth={1.5}
                    style={{ color: active ? 'var(--gr-accent-text)' : 'var(--gr-text-muted)' }}
                  />
                  {expanded && <span className="truncate">{item.label}</span>}
                </span>
                {expanded && item.badge !== undefined && (
                  <span className="gr-v2-nums rounded-[6px] bg-[var(--gr-danger-soft)] px-2 py-0.5 text-[13px] font-medium leading-none text-[var(--gr-danger)]">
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
            <div className="flex items-center justify-between px-2.5 pb-2">
              <span className="text-[13px] font-medium text-[var(--gr-text-muted)]">我的目标</span>
              <div className="flex items-center gap-1">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => setBlueprintMarketOpen(true)}
                      aria-label="精选路线蓝图市场"
                      className="rounded-[6px] px-1.5 py-0.5 text-[13px] font-medium text-[var(--gr-accent-text)] transition-colors hover:bg-[var(--gr-accent-soft)]"
                    >
                      蓝图
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right">从中国精选实战蓝图一键创建</TooltipContent>
                </Tooltip>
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
                      <Plus className="h-4 w-4" strokeWidth={1.5} />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right">新建目标</TooltipContent>
                </Tooltip>
              </div>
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
                className="h-9 w-full rounded-[var(--gr-r-control)] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] px-3 text-[13.5px] text-[var(--gr-text)] outline-none focus:border-[var(--gr-accent-border)]"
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
                className="flex h-9 w-full items-center gap-2 rounded-[var(--gr-r-control)] border border-dashed border-[var(--gr-border)] px-3 text-left text-[13.5px] text-[var(--gr-text-muted)] transition-colors hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text-secondary)]"
              >
                <Plus className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                <span className="truncate">暂无目标，点击新建</span>
              </button>
            )}
            {goals.map((g) => {
              const active = activeSpace === 'plan' && g.id === activeGoal?.id;
              const hasPending = proposal.status === 'PENDING_REVIEW' && proposal.goalId === g.id;
              const goalBtn = (
                <button
                  key={g.id}
                  type="button"
                  aria-label={g.title}
                  onClick={() => {
                    setActiveGoalId(g.id);
                    navigateSpace('plan', 'route');
                  }}
                  className={`flex h-9 w-full items-center rounded-[var(--gr-r-control)] text-left text-[13.5px] transition-colors ${
                    expanded ? 'justify-between gap-2 px-3' : 'justify-center px-0'
                  } ${active ? 'font-medium text-[var(--gr-text)]' : 'font-normal text-[var(--gr-text-secondary)] hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text)]'}`}
                  style={{
                    backgroundColor: active ? 'var(--gr-nav-active)' : undefined,
                  }}
                >
                  {expanded ? (
                    <>
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${hasPending ? 'animate-pulse' : ''}`}
                          style={{
                            backgroundColor: hasPending
                              ? 'var(--gr-warning)'
                              : active
                                ? 'var(--gr-accent)'
                                : 'var(--gr-text-muted)',
                          }}
                        />
                        <span className="truncate leading-snug">{g.title}</span>
                      </span>
                      <span className="gr-v2-nums shrink-0 text-[13px] text-[var(--gr-text-muted)]">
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

        {/* Bottom Area: Unified Weekly Load + 3 Quiet Bottom Anchors + Account/Director Row */}
        <div className="mt-auto space-y-2 border-t border-[var(--gr-border)] px-2.5 py-3">
          {expanded && (
            <div className="px-2 pb-1">
              <div className="gr-v2-nums flex items-center justify-between text-[13px] text-[var(--gr-text-secondary)]">
                <span>本周负荷</span>
                <span>
                  {weeklySummary.planned}/{weeklySummary.cap} 分钟
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--gr-surface-subtle)]">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${weeklySummary.pct}%`,
                    backgroundColor:
                      weeklySummary.rawPct > 100
                        ? 'var(--gr-danger)'
                        : weeklySummary.rawPct >= 85
                          ? 'var(--gr-warning)'
                          : 'var(--gr-accent)',
                  }}
                />
              </div>
            </div>
          )}

          {/* 3 Quiet Bottom Anchors: 对比实验室 / 产品全览 / 模型与设置 */}
          <nav aria-label="辅助入口" className="space-y-0.5">
            {expanded ? (
              <button
                type="button"
                onClick={() => navigateSpace('lab')}
                aria-current={activeSpace === 'lab' ? 'page' : undefined}
                className={`flex h-9 w-full items-center gap-2.5 rounded-[var(--gr-r-control)] px-3 text-[13.5px] transition-colors ${
                  activeSpace === 'lab'
                    ? 'bg-[var(--gr-nav-active)] font-medium text-[var(--gr-text)]'
                    : 'font-normal text-[var(--gr-text-secondary)] hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text)]'
                }`}
              >
                <FlaskConical className="h-4 w-4 shrink-0 text-[var(--gr-text-muted)]" strokeWidth={1.5} />
                <span>对比实验室</span>
              </button>
            ) : (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => navigateSpace('lab')}
                    aria-label="对比实验室"
                    className={`mx-auto flex h-9 w-9 items-center justify-center rounded-[var(--gr-r-control)] transition-colors ${
                      activeSpace === 'lab'
                        ? 'bg-[var(--gr-nav-active)] text-[var(--gr-text)]'
                        : 'text-[var(--gr-text-secondary)] hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text)]'
                    }`}
                  >
                    <FlaskConical className="h-4 w-4" strokeWidth={1.5} />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="right">对比实验室</TooltipContent>
              </Tooltip>
            )}

            {expanded ? (
              <Link
                to="/showcase"
                className="flex h-9 w-full items-center justify-between rounded-[var(--gr-r-control)] px-3 text-[13.5px] font-normal text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text)]"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Presentation className="h-4 w-4 shrink-0 text-[var(--gr-text-muted)]" strokeWidth={1.5} />
                  <span>产品全览</span>
                </span>
                <ArrowUpRight className="h-4 w-4 text-[var(--gr-text-muted)]" strokeWidth={1.5} />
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

            {expanded ? (
              <button
                type="button"
                onClick={() => navigateSpace('settings')}
                aria-current={activeSpace === 'settings' ? 'page' : undefined}
                className={`flex h-9 w-full items-center gap-2.5 rounded-[var(--gr-r-control)] px-3 text-[13.5px] transition-colors ${
                  activeSpace === 'settings'
                    ? 'bg-[var(--gr-nav-active)] font-medium text-[var(--gr-text)]'
                    : 'font-normal text-[var(--gr-text-secondary)] hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text)]'
                }`}
              >
                <Settings className="h-4 w-4 shrink-0 text-[var(--gr-text-muted)]" strokeWidth={1.5} />
                <span>模型与设置</span>
              </button>
            ) : (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => navigateSpace('settings')}
                    aria-label="模型与设置"
                    className={`mx-auto flex h-9 w-9 items-center justify-center rounded-[var(--gr-r-control)] transition-colors ${
                      activeSpace === 'settings'
                        ? 'bg-[var(--gr-nav-active)] text-[var(--gr-text)]'
                        : 'text-[var(--gr-text-secondary)] hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text)]'
                    }`}
                  >
                    <Settings className="h-4 w-4" strokeWidth={1.5} />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="right">模型与设置</TooltipContent>
              </Tooltip>
            )}
          </nav>

          {/* Compact User + Director Tour Row */}
          <div className={`flex items-center border-t border-[var(--gr-border)] pt-2 ${expanded ? 'justify-between px-2' : 'flex-col gap-1.5'}`}>
            {expanded && (
              <span className="truncate text-[13px] font-medium text-[var(--gr-text-secondary)]">
                {displayUserLabel}
              </span>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => setDirectorOpen()}
                  aria-label={directorOpen ? '关闭答辩导览' : '开启答辩导览'}
                  aria-pressed={directorOpen}
                  className={`inline-flex items-center gap-1.5 rounded-[var(--gr-r-control)] px-2 py-1 text-[13px] transition-colors ${
                    directorOpen
                      ? 'bg-[var(--gr-nav-active)] font-medium text-[var(--gr-text)]'
                      : 'text-[var(--gr-text-secondary)] hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]'
                  }`}
                >
                  <Clapperboard className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                  {expanded && <span>导览</span>}
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">{directorOpen ? '关闭答辩导览' : '开启答辩导览'}</TooltipContent>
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

        {/* Right Stage: 48px Top Bar + Space Tab Bar + Main Workspace + Right AI Copilot */}
        <div className="gr-ambient-stage relative flex min-w-0 flex-1 flex-col">
          {/* 48px Minimal Top Bar */}
          <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--gr-border)] bg-[var(--bg-canvas)]/90 px-4 backdrop-blur-md sm:px-5">
            {/* Space Title */}
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="打开导航菜单"
                className="rounded-[var(--gr-r-control)] p-1.5 text-[var(--gr-text)] hover:bg-[var(--gr-surface-hover)] lg:hidden"
              >
                <Menu className="h-4 w-4" strokeWidth={1.5} />
              </button>
              <span className="truncate text-[15px] font-semibold tracking-[-0.015em] text-[var(--gr-text)]">
                {SPACE_META[activeSpace].label}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {/* P0-4: Radix Popover Patrol Bell (Portal to document.body, z-50, collisionPadding=12) */}
              <Popover.Root open={patrolPopoverOpen} onOpenChange={setPatrolPopoverOpen}>
                <Popover.Trigger asChild>
                  <button
                    type="button"
                    aria-label={
                      openAlerts.length > 0 ? `巡检提醒：${openAlerts.length} 项待留意` : '巡检提醒：当前平稳'
                    }
                    className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[var(--gr-r-control)] border px-2.5 text-[13px] font-medium transition-colors ${
                      openAlerts.length > 0
                        ? 'border-[var(--gr-warning-border)] bg-[var(--gr-warning-soft)] text-[var(--gr-warning)] hover:opacity-90'
                        : 'border-[var(--gr-border)] bg-[var(--bg-surface)] text-[var(--gr-text-secondary)] hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)]'
                    }`}
                  >
                    <Bell className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                    {openAlerts.length > 0 && (
                      <span className="gr-v2-nums leading-none font-semibold">
                        {openAlerts.length}
                      </span>
                    )}
                  </button>
                </Popover.Trigger>
                <Popover.Portal>
                  <Popover.Content
                    side="bottom"
                    align="end"
                    sideOffset={8}
                    collisionPadding={12}
                    aria-label="巡检提醒列表"
                    className="gr-glass-float z-50 w-[min(368px,calc(100vw-24px))] rounded-[var(--gr-r-card)] border border-[var(--gr-border-strong)] p-4 text-[var(--gr-text)] outline-none"
                    style={{ boxShadow: 'var(--gr-shadow-popover)' }}
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-[var(--gr-border)] pb-3">
                      <span className="text-[14.5px] font-semibold text-[var(--gr-text)]">
                        {openAlerts.length > 0 ? `待留意提醒（${openAlerts.length}）` : '巡检状态平稳'}
                      </span>
                      <button
                        type="button"
                        onClick={() => openAgentHubView('cognitive')}
                        className="text-[13px] font-medium text-[var(--gr-accent-text)] transition-colors hover:underline"
                      >
                        记忆与技能
                      </button>
                    </div>
                    {openAlerts.length === 0 ? (
                      <p className="py-3.5 text-[13.5px] leading-[1.6] text-[var(--gr-text-secondary)]">
                        当前各目标节奏平稳，暂无逾期或过载风险。
                      </p>
                    ) : (
                      <ul className="gr-v2-scroll mt-3 max-h-[min(360px,60vh)] space-y-2 overflow-y-auto pr-0.5">
                        {openAlerts.map((alert) => (
                          <li
                            key={alert.alertId}
                            className="flex items-start justify-between gap-2.5 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-3"
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <p className="text-[13.5px] font-medium leading-snug text-[var(--gr-text)]">
                                {alert.title}
                              </p>
                              <p className="text-[13px] leading-[1.55] text-[var(--gr-text-secondary)]">
                                {alert.summary}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleDismissAlert(alert.alertId)}
                              aria-label={`忽略提醒：${alert.title}`}
                              className="shrink-0 rounded-[6px] p-1 text-[var(--gr-text-muted)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
                            >
                              <X className="h-4 w-4" strokeWidth={1.5} />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </Popover.Content>
                </Popover.Portal>
              </Popover.Root>

              {/* Voice Brain Dump Trigger */}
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

              {/* Human-Language ⇧X X-Ray Trigger */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={toggleXRay}
                    aria-label={xrayEnabled ? XRAY_EXIT_LABEL : XRAY_TRIGGER_LABEL}
                    aria-pressed={xrayEnabled}
                    className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--gr-r-control)] border px-2.5 text-[13px] font-medium transition-colors ${
                      xrayEnabled
                        ? 'border-[var(--gr-ai-border)] bg-[var(--gr-ai-soft)] text-[var(--gr-text)]'
                        : 'border-[var(--gr-border)] bg-[var(--bg-surface)] text-[var(--gr-text-secondary)] hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)]'
                    }`}
                  >
                    <ScanEye className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                    <span className="hidden md:inline">查看排期依据</span>
                    <span className="hidden items-center gap-0.5 sm:inline-flex">
                      <kbd className={KEYCAP_CLASS}>⇧X</kbd>
                    </span>
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  {xrayEnabled ? XRAY_EXIT_LABEL : XRAY_TRIGGER_LABEL}
                </TooltipContent>
              </Tooltip>

              {/* Right AI Copilot Split Toggle (⌘J) */}
              {capabilities.chat && (
                <button
                  type="button"
                  onClick={() => setCopilotOpen()}
                  aria-label={copilotOpen ? '收起 AI 副驾分屏' : '展开 AI 副驾分屏'}
                  aria-pressed={copilotOpen}
                  className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--gr-r-control)] border px-2.5 text-[13px] font-medium transition-colors ${
                    copilotOpen
                      ? 'border-[var(--gr-accent-border)] bg-[var(--gr-nav-active)] text-[var(--gr-text)]'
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

              {/* ThemeToggle (View Transitions Circular Aperture) */}
              <ThemeToggle compact />
            </div>
          </header>

          {/* Split Body: Main Workspace Canvas + Collapsible 380px Right AI Copilot */}
          <div className="flex min-h-0 flex-1 overflow-hidden">
            <main className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
              {/* Single-row top space switcher for Plan (4 tabs), Memory (2 tabs), Connect (3 tabs) */}
              {!loadError && !loading && activeSpace === 'plan' && (
                <div
                  role="tablist"
                  aria-label="计划与执行子空间"
                  className="gr-v2-scroll flex h-11 shrink-0 items-center gap-1 overflow-x-auto border-b border-[var(--gr-border)] bg-[var(--bg-canvas)]/95 px-4 sm:px-6"
                >
                  {PLAN_TABS.map((item) => {
                    const Icon = item.icon;
                    const active = planTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => selectPlanTab(item.id)}
                        className={`relative inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--gr-r-control)] px-3 text-[13.5px] transition-colors ${
                          active
                            ? 'bg-[var(--gr-nav-active)] font-semibold text-[var(--gr-text)]'
                            : 'font-normal text-[var(--gr-text-secondary)] hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text)]'
                        }`}
                      >
                        <Icon
                          className="h-4 w-4 shrink-0"
                          strokeWidth={1.5}
                          style={{ color: active ? 'var(--gr-accent-text)' : 'var(--gr-text-muted)' }}
                        />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {!loadError && !loading && activeSpace === 'memory' && (
                <div
                  role="tablist"
                  aria-label="记忆与技能子空间"
                  className="gr-v2-scroll flex h-11 shrink-0 items-center gap-1 overflow-x-auto border-b border-[var(--gr-border)] bg-[var(--bg-canvas)]/95 px-4 sm:px-6"
                >
                  {MEMORY_TABS.map((item) => {
                    const Icon = item.icon;
                    const active = memoryTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => selectMemoryTab(item.id)}
                        className={`relative inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--gr-r-control)] px-3 text-[13.5px] transition-colors ${
                          active
                            ? 'bg-[var(--gr-nav-active)] font-semibold text-[var(--gr-text)]'
                            : 'font-normal text-[var(--gr-text-secondary)] hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text)]'
                        }`}
                      >
                        <Icon
                          className="h-4 w-4 shrink-0"
                          strokeWidth={1.5}
                          style={{ color: active ? 'var(--gr-accent-text)' : 'var(--gr-text-muted)' }}
                        />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {!loadError && !loading && activeSpace === 'connect' && (
                <div
                  role="tablist"
                  aria-label="多端连接子空间"
                  className="gr-v2-scroll flex h-11 shrink-0 items-center gap-1 overflow-x-auto border-b border-[var(--gr-border)] bg-[var(--bg-canvas)]/95 px-4 sm:px-6"
                >
                  {CONNECT_TABS.map((item) => {
                    const Icon = item.icon;
                    const active = connectTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => selectConnectTab(item.id)}
                        className={`relative inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--gr-r-control)] px-3 text-[13.5px] transition-colors ${
                          active
                            ? 'bg-[var(--gr-nav-active)] font-semibold text-[var(--gr-text)]'
                            : 'font-normal text-[var(--gr-text-secondary)] hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text)]'
                        }`}
                      >
                        <Icon
                          className="h-4 w-4 shrink-0"
                          strokeWidth={1.5}
                          style={{ color: active ? 'var(--gr-accent-text)' : 'var(--gr-text-muted)' }}
                        />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Active Stage Body */}
              <div className="relative min-h-0 flex-1 overflow-hidden">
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
                    className="flex h-full items-center justify-center gap-2 text-[14px] text-[var(--gr-text-secondary)]"
                  >
                    <Sparkles className="h-4 w-4 animate-spin" strokeWidth={1.5} />
                    正在读取目标与计划…
                  </div>
                )}

                {/* Space 1: 个人助手 (home) — agent-home-stage slot or TodayBentoCockpit fallback */}
                {!loadError && !loading && activeSpace === 'home' && (
                  AgentHomeStageSlot ? (
                    <AgentHomeStageSlot
                      goals={goals}
                      tasks={tasks}
                      proposal={proposal}
                      selectedTaskId={selectedTaskId}
                      dark={dark}
                      canQuickAdd={capabilities.quickAddTask}
                      alerts={patrolAlerts}
                      cognitiveProfile={cognitiveProfile}
                      currentWeekSummary={currentWeekSummary}
                      focusSection={homeFocusSection}
                      onDismissAlert={(id) => void handleDismissAlert(id)}
                      onSelectTask={(taskId) => setSelectedTaskId(taskId)}
                      onToggleComplete={handleQuickToggleComplete}
                      onSelectGoal={(goalId) => {
                        setActiveGoalId(goalId);
                        navigateSpace('plan', 'route');
                      }}
                      onOpenRouteProposal={(goalId) => {
                        if (goalId) setActiveGoalId(goalId);
                        else if (proposal.goalId) setActiveGoalId(proposal.goalId);
                        navigateSpace('plan', 'route');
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
                      onOpenPlan={(tab) => navigateSpace('plan', tab ?? 'route')}
                      onOpenFocus={() => navigateSpace('plan', 'focus')}
                      onOpenConnect={(tab) => navigateSpace('connect', tab ?? 'wechat')}
                    />
                  ) : (
                    <TodayBentoCockpit
                      goals={goals}
                      tasks={tasks}
                      proposal={proposal}
                      selectedTaskId={selectedTaskId}
                      dark={dark}
                      canQuickAdd={capabilities.quickAddTask}
                      alerts={patrolAlerts}
                      cognitiveProfile={cognitiveProfile}
                      currentWeekSummary={currentWeekSummary}
                      onDismissAlert={(id) => void handleDismissAlert(id)}
                      onSelectTask={(taskId) => setSelectedTaskId(taskId)}
                      onToggleComplete={handleQuickToggleComplete}
                      onSelectGoal={(goalId) => {
                        setActiveGoalId(goalId);
                        navigateSpace('plan', 'route');
                      }}
                      onOpenRouteProposal={(goalId) => {
                        if (goalId) setActiveGoalId(goalId);
                        else if (proposal.goalId) setActiveGoalId(proposal.goalId);
                        navigateSpace('plan', 'route');
                      }}
                      onOpenFocus={() => navigateSpace('plan', 'focus')}
                      onOpenPlan={() => navigateSpace('plan', 'route')}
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
                  )
                )}

                {/* Space 2: 计划与执行 (plan) */}
                {!loadError && !loading && activeSpace === 'plan' && planTab === 'route' && !activeGoal && (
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

                {!loadError && !loading && activeSpace === 'plan' && planTab === 'route' && activeGoal && (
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
                    currentWeekSummary={currentWeekSummary}
                    onRemoveGhostDiff={handleRemoveGhostDiff}
                    onConfirmProposal={handleConfirmProposal}
                    onUndoProposal={() => handleUndoProposal()}
                    onRejectProposal={handleRejectProposal}
                    onSendRoutePrompt={handleSendRoutePrompt}
                  />
                )}

                {!loadError && !loading && activeSpace === 'plan' && planTab === 'simulate' && (
                  <div className="gr-v2-scroll gr-director-pad h-full overflow-y-auto px-5 py-6 sm:px-8 sm:py-7">
                    <div className="@container mx-auto max-w-[1160px] space-y-8">
                      <section aria-label="全部目标总览" className="space-y-4">
                        <div className="flex flex-wrap items-end justify-between gap-3">
                          <div className="space-y-1">
                            <h1 className="text-[28px] font-[650] leading-[1.2] tracking-[-0.025em] text-[var(--gr-text)]">
                              推演与变更
                            </h1>
                            <p className="text-[14.5px] leading-[1.6] text-[var(--gr-text-secondary)]">
                              统筹查看所有目标的推进节奏，并在试算方案确认后应用计划。
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setGoalSubTab('calendar')}
                              className="inline-flex h-9 items-center gap-1.5 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-3.5 text-[13.5px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)]"
                            >
                              <CalendarRange className="h-4 w-4" strokeWidth={1.5} />
                              <span>全局日程</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setGoalDialogOpen(true)}
                              aria-label="在推演视图中新建目标"
                              className="inline-flex h-9 items-center gap-1.5 rounded-[var(--gr-r-control)] bg-[var(--gr-cta-bg)] px-3.5 text-[13.5px] font-medium text-[var(--gr-cta-fg)] transition-colors hover:bg-[var(--gr-cta-bg-hover)]"
                            >
                              <Plus className="h-4 w-4" strokeWidth={1.5} />
                              <span>新建目标</span>
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-4 @xl:grid-cols-2 @4xl:grid-cols-3">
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
                                  isCurrent ? 'border-[var(--gr-accent-border)]' : ''
                                }`}
                              >
                                <div className="space-y-2.5">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="rounded-[6px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[13px] font-medium text-[var(--gr-text-secondary)]">
                                      {g.category}
                                    </span>
                                    <span className="gr-v2-nums text-[13px] text-[var(--gr-text-muted)]">
                                      {isCurrent ? '当前选中' : '推进中'}
                                    </span>
                                  </div>
                                  <h2 className="text-[15.5px] font-semibold leading-snug text-[var(--gr-text)]">
                                    {g.title}
                                  </h2>
                                </div>

                                <div className="mt-4 space-y-2.5">
                                  <div className="gr-v2-nums flex items-center justify-between text-[13px]">
                                    <span className="text-[var(--gr-text-secondary)]">
                                      {g.completedTasks}/{g.totalTasks} 项 · 上限 {g.weeklyCapacityMinutes} 分钟/周
                                    </span>
                                    <span className="font-semibold text-[var(--gr-text)]">
                                      <SlidingNumber value={pct} suffix="%" />
                                    </span>
                                  </div>
                                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--gr-surface-subtle)]">
                                    <div
                                      className="h-full rounded-full bg-[var(--gr-accent)]"
                                      style={{ width: `${Math.max(4, pct)}%` }}
                                    />
                                  </div>
                                  <div className="flex items-center justify-between pt-1">
                                    <span className="gr-v2-nums text-[13px] text-[var(--gr-text-muted)]">
                                      截止 {g.dueDate.replace(/-/g, '/')}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setActiveGoalId(g.id);
                                        navigateSpace('plan', 'route');
                                      }}
                                      className="inline-flex items-center gap-1 text-[13px] font-medium text-[var(--gr-accent-text)] hover:underline"
                                    >
                                      <span>进入路线</span>
                                      <ArrowUpRight className="h-4 w-4" strokeWidth={1.5} />
                                    </button>
                                  </div>
                                </div>
                              </GlowCard>
                            );
                          })}
                        </div>
                      </section>

                      {/* Pluggable Schedule Studio Slot (Preserves 100% F2 real slot + WS whitebox stream) */}
                      <GlassboxSlot
                        activeGoal={activeGoal ?? null}
                        tasks={activeGoalTasks}
                        proposal={proposal}
                        dark={dark}
                        initialView={studioView}
                        whiteboxEvents={mergedWhiteboxEvents}
                        onOpenTask={(taskId) => setSelectedTaskId(taskId)}
                        onProposalCreated={() => {
                          emitDataMutated('shell:proposal_created', activeGoal?.id);
                          retryLoad();
                        }}
                      />
                    </div>
                  </div>
                )}

                {!loadError && !loading && activeSpace === 'plan' && planTab === 'dojo' && (
                  <KnowledgeDojoSlot
                    activeGoal={activeGoal ?? null}
                    goals={goals}
                    tasks={activeGoalTasks}
                    dark={dark}
                    onSelectGoal={(gid) => setActiveGoalId(gid)}
                    onOpenTask={(taskId) => setSelectedTaskId(taskId)}
                    onOpenReview={() => openAgentHubView('sm2')}
                    onAskCopilot={(prompt) => void handleSendToCopilot(prompt)}
                  />
                )}

                {!loadError && !loading && activeSpace === 'plan' && planTab === 'focus' && (() => {
                  const defaultFocusTask =
                    (selectedTask && selectedTask.status !== 'COMPLETED' ? selectedTask : null) ??
                    activeGoalTasks.find((t) => t.status !== 'COMPLETED') ??
                    tasks.find((t) => t.status !== 'COMPLETED') ??
                    activeGoalTasks[0];
                  return (
                  <div className="gr-v2-scroll gr-director-pad h-full overflow-y-auto px-5 py-6 sm:px-8 sm:py-7">
                    <div className="@container mx-auto max-w-[1160px] space-y-6">
                      <FocusStationPanel
                        goalId={defaultFocusTask?.goalId ?? activeGoal?.id}
                        goalTitle={
                          goals.find((g) => g.id === defaultFocusTask?.goalId)?.title ??
                          activeGoal?.title
                        }
                        taskId={defaultFocusTask?.id}
                        taskTitle={defaultFocusTask?.title}
                        theme={dark ? 'dark' : 'light'}
                        onSessionLogged={(record) => {
                          const targetId = record.taskId || defaultFocusTask?.id;
                          if (targetId && record.persistedVia !== 'api') {
                            void handleAddLog(
                              targetId,
                              Math.max(1, record.actualMinutes),
                              '完成内容',
                              record.note || '心流专注舱完成记录',
                            );
                          } else {
                            emitDataMutated('focus_station', activeGoal?.id);
                          }
                          retryLoad();
                        }}
                      />

                      <div className="border-t border-[var(--gr-border)] pt-6">
                        <LifeRpgPanel theme={dark ? 'dark' : 'light'} />
                      </div>
                    </div>
                  </div>
                  );
                })()}

                {/* Space 3: 记忆与技能 (memory) */}
                {!loadError && !loading && activeSpace === 'memory' && (
                  <div className="gr-v2-scroll gr-director-pad h-full overflow-y-auto px-5 py-6 sm:px-8 sm:py-7">
                    <div className="@container mx-auto max-w-[1160px] space-y-6">
                      <AgentHubSlot
                        activeGoal={activeGoal ?? null}
                        goals={goals}
                        dark={dark}
                        initialTab={memoryTab === 'skills' ? 'skills' : memoryAgentTab}
                        onOpenSimulator={(gid) => openStudioView('sandbox', gid)}
                        onOpenTask={(taskId) => setSelectedTaskId(taskId)}
                      />

                      {memoryTab === 'cognitive' && (
                        <div className="border-t border-[var(--gr-border)] pt-6">
                          <DailyCheckinWidget
                            theme={dark ? 'dark' : 'light'}
                            onCheckinSaved={() => emitDataMutated('journal:checkin', activeGoal?.id)}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Space 4: 多端连接 (connect) */}
                {!loadError && !loading && activeSpace === 'connect' && (
                  <div className="gr-v2-scroll gr-director-pad h-full overflow-y-auto px-5 py-6 sm:px-8 sm:py-7">
                    <div className="@container mx-auto max-w-[1160px] space-y-8">
                      {connectTab === 'wechat' && (
                        <AgentHubSlot
                          activeGoal={activeGoal ?? null}
                          goals={goals}
                          dark={dark}
                          initialTab="wechat"
                          onOpenSimulator={(gid) => openStudioView('sandbox', gid)}
                          onOpenTask={(taskId) => setSelectedTaskId(taskId)}
                        />
                      )}

                      {connectTab === 'mcp' && (
                        <AgentHubSlot
                          activeGoal={activeGoal ?? null}
                          goals={goals}
                          dark={dark}
                          initialTab="mcp"
                          onOpenSimulator={(gid) => openStudioView('sandbox', gid)}
                          onOpenTask={(taskId) => setSelectedTaskId(taskId)}
                        />
                      )}

                      {connectTab === 'import' && (
                        <>
                          <div className="space-y-1">
                            <h1 className="text-[28px] font-[650] leading-[1.2] tracking-[-0.025em] text-[var(--gr-text)]">
                              现实世界导入与同步
                            </h1>
                            <p className="text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)]">
                              从课程视频、网页资料、本地文档与刷题代码中无痛汇入进展，统一确认后写入计划。
                            </p>
                          </div>

                          <ChinaConnectorsSlot
                            activeGoal={activeGoal ?? null}
                            goals={goals}
                            dark={dark}
                            onOpenWechat={() => selectConnectTab('wechat')}
                            onOpenMcp={() => selectConnectTab('mcp')}
                            onAskCopilot={(prompt) => void handleSendToCopilot(prompt)}
                            onDataMutated={() => emitDataMutated('slot:china_connectors', activeGoal?.id)}
                          />

                          <DocVaultSlot
                            activeGoal={activeGoal ?? null}
                            goals={goals}
                            dark={dark}
                            onAskCopilot={(prompt) => void handleSendToCopilot(prompt)}
                            onDataMutated={() => emitDataMutated('slot:doc_vault', activeGoal?.id)}
                          />

                          <div data-section="import-telemetry" className="border-t border-[var(--gr-border)] pt-6">
                            <AgentHubSlot
                              activeGoal={activeGoal ?? null}
                              goals={goals}
                              dark={dark}
                              initialTab={importAgentTab}
                              onOpenSimulator={(gid) => openStudioView('sandbox', gid)}
                              onOpenTask={(taskId) => setSelectedTaskId(taskId)}
                            />
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {/* Quiet Anchor Space: 对比实验室 (lab) */}
                {!loadError && !loading && activeSpace === 'lab' && (
                  <div className="gr-v2-scroll gr-director-pad h-full overflow-y-auto px-5 py-6 sm:px-8 sm:py-7">
                    <div className="@container mx-auto max-w-[1160px] space-y-6">
                      <AbComparisonLab />
                    </div>
                  </div>
                )}

                {/* Quiet Anchor Space: 模型与设置 (settings) */}
                {activeSpace === 'settings' && (
                  <SettingsView
                    onReplayOnboarding={() => setOnboardingTourOpen(true)}
                    onOpenShortcuts={() => setShortcutAtlasOpen(true)}
                    onDataMutated={() => {
                      emitDataMutated('portability:import', activeGoal?.id);
                      retryLoad();
                    }}
                  />
                )}
              </div>

              {/* P0-2 Unified z-30 BottomDockStack: FocusTimerPill + DirectorBar centered inside <main> */}
              <BottomDockStack
                hasFocusTimer={Boolean(focusSession)}
                hasDirectorBar={directorOpen}
                copilotOpen={copilotOpen}
                focusTimer={
                  <FocusTimerPill
                    embedded
                    session={focusSession}
                    onDismiss={() => setFocusSession(null)}
                    onCompleteAndLog={handleFocusCompleteAndLog}
                  />
                }
                directorBar={
                  <DirectorBar
                    embedded
                    open={directorOpen}
                    activeSpace={activeSpace}
                    activePlanTab={planTab}
                    activeMemoryTab={memoryTab}
                    activeConnectTab={connectTab}
                    activeSubTab={goalSubTab}
                    activeStudioView={studioView}
                    activeAgentHubTab={currentDirectorAgentHubTab}
                    dark={dark}
                    onClose={() => setDirectorOpen(false)}
                    onNavigate={handleDirectorNavigate}
                    onDataSeeded={handleDataSeeded}
                  />
                }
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
                      <Sparkles className="h-4 w-4 text-[var(--gr-ai)]" strokeWidth={1.5} />
                      <span className="text-[14px] font-semibold text-[var(--gr-text)]">AI 规划副驾</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleNewChat()}
                        aria-label="新建规划对话"
                        className="rounded-[var(--gr-r-control)] px-2.5 py-1 text-[13px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
                      >
                        新对话
                      </button>
                      <button
                        type="button"
                        onClick={() => setCopilotOpen(false)}
                        aria-label="关闭 AI 副驾分屏"
                        className="rounded-[var(--gr-r-control)] p-1 text-[var(--gr-text-muted)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
                      >
                        <X className="h-4 w-4" strokeWidth={1.5} />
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
                        navigateSpace('plan', 'route');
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
                            navigateSpace('plan', 'route');
                          },
                        },
                      });
                      emitDataMutated('shell:friction_proposal', task.goalId);
                      retryLoad();
                    }}
                  />
                </motion.div>
              </>
            )}
          </AnimatePresence>

          {/* Under-the-Hood X-Ray Blueprint Overlay (⇧X, top-right non-overlapping) */}
          <XRayOverlay
            activeGoalTitle={activeGoal?.title}
            taskCount={tasks.length}
            pendingProposalCount={proposal.status === 'PENDING_REVIEW' ? 1 : 0}
            patrolCount={openAlerts.length}
            hasDirectorBarOpen={directorOpen}
            copilotOpen={copilotOpen}
            optimismRatio={cognitiveProfile?.optimismRatio}
            sourceVersion={activeGoal?.sourceVersion}
          />

          {/* Goal Create Dialog */}
          <GoalCreateDialog
            open={goalDialogOpen}
            onClose={() => setGoalDialogOpen(false)}
            onCreate={async (input) => {
              const saved = await createGoal(input);
              if (saved) {
                setGoalSubTabState('graph');
                navigateSpace('plan', 'route');
              }
              return saved;
            }}
          />

          {/* Voice & Multi-Goal Brain Dump Modal */}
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

          {/* Curated China Blueprint Market Modal (Window 18) */}
          <BlueprintMarketModal
            open={blueprintMarketOpen}
            onClose={() => setBlueprintMarketOpen(false)}
            onInstalled={(goalId) => {
              setBlueprintMarketOpen(false);
              emitDataMutated('blueprint:installed', goalId);
              if (goalId) setActiveGoalId(goalId);
              retryLoad();
              navigateSpace('plan', 'route');
            }}
          />

          {/* Graduation Defense 3-Min Stage Overlay (⇧D, Window 15 — 100% hidden until triggered) */}
          <DefenseStageOverlay
            open={defenseStageOpen}
            onOpenChange={setDefenseStageOpen}
            theme={dark ? 'dark' : 'light'}
            onNavigate={(space, tab) => {
              if (space === 'showcase') {
                void navigate('/showcase');
                return;
              }
              if (space === 'lab' || space === 'settings') {
                navigateSpace(space);
                return;
              }
              if (space === 'plan') {
                const mappedPlan =
                  tab === 'simulate' || tab === 'sandbox' || tab === 'studio'
                    ? 'simulate'
                    : tab === 'dojo'
                      ? 'dojo'
                      : tab === 'focus'
                        ? 'focus'
                        : 'route';
                navigateSpace('plan', mappedPlan);
                return;
              }
              if (space === 'memory') {
                navigateSpace('memory', tab === 'skills' ? 'skills' : 'cognitive');
                return;
              }
              if (space === 'connect') {
                const mappedConnect =
                  tab === 'mcp' ? 'mcp' : tab === 'import' ? 'import' : 'wechat';
                navigateSpace('connect', mappedConnect);
                return;
              }
              navigateSpace('home');
            }}
          />

          {/* Linear-Grade Keyboard Shortcut Atlas (? key, Window 20) */}
          <ShortcutAtlasModal
            open={shortcutAtlasOpen}
            onOpenChange={setShortcutAtlasOpen}
            enableGlobalHotkey
            onTriggerShortcut={(id) => {
              setShortcutAtlasOpen(false);
              if (id === 'command-palette') setCmdOpen(true);
              else if (id === 'copilot') setCopilotOpen();
              else if (id === 'xray') toggleXRay();
              else if (id === 'defense-stage') setDefenseStageOpen(true);
              else if (id === 'space-home') navigateSpace('home');
              else if (id === 'space-plan') navigateSpace('plan', 'route');
              else if (id === 'space-memory') navigateSpace('memory', 'cognitive');
              else if (id === 'space-connect') navigateSpace('connect', 'wechat');
            }}
          />

          {/* 60-Second Guided Onboarding Tour (Window 20 — triggered on demand) */}
          <OnboardingTourOverlay
            open={onboardingTourOpen}
            onOpenChange={setOnboardingTourOpen}
            autoStart={false}
            onJumpSpace={(spaceId) => {
              if (spaceId === 'home' || spaceId === 'plan' || spaceId === 'memory' || spaceId === 'connect') {
                navigateSpace(spaceId);
              }
            }}
          />

          {/* Command Palette (⌘K + IME Guard + All 4.0 Capabilities) */}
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
              navigateSpace('plan', 'route');
            }}
            onSelectTask={(taskId) => setSelectedTaskId(taskId)}
            onToggleTaskComplete={handleQuickToggleComplete}
            onAskTaskCopilot={(task) => {
              setAttachedTask(task);
              setSelectedTaskId(null);
              setCopilotOpen(true);
            }}
            onFrictionBreakTask={(task) => setSelectedTaskId(task.id)}
            onSwitchSubTab={(tab) => setGoalSubTab(tab)}
            onNavigateSpace={navigateSpace}
            onOpenPlanTab={selectPlanTab}
            onOpenMemoryTab={selectMemoryTab}
            onOpenConnectTab={selectConnectTab}
            onOpenCouncil={handleOpenCouncil}
            onOpenShowcase={() => void navigate('/showcase')}
            onOpenStudioView={(view) => openStudioView(view, activeGoal?.id)}
            onOpenAgentHubTab={openAgentHubView}
            onToggleCopilot={() => setCopilotOpen()}
            onToggleDirector={() => setDirectorOpen()}
            onToggleXRay={toggleXRay}
            onOpenDreamReview={() => selectMemoryTab('skills')}
            onOpenConnectAi={() => selectConnectTab('mcp')}
            onSeedDemoData={() => void handleSeedDemoData()}
            onToggleTheme={toggleTheme}
            onApplyProposal={handleConfirmProposal}
            onNewChat={() => void handleNewChat()}
          />

          {/* Mobile Bottom Navigation (4 Core Spaces, >= 13px Chinese labels) */}
          <nav
            aria-label="移动端底栏导航"
            className="grid h-14 shrink-0 auto-cols-fr grid-flow-col border-t border-[var(--gr-border)] bg-[var(--bg-sidebar)] lg:hidden"
          >
            {[
              { id: 'home' as const, label: '助手', icon: Compass },
              { id: 'plan' as const, label: '计划', icon: GitBranch },
              { id: 'memory' as const, label: '记忆', icon: BrainCircuit },
              { id: 'connect' as const, label: '连接', icon: Plug },
            ].map((item) => {
              const Icon = item.icon;
              const active = activeSpace === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateSpace(item.id)}
                  className="flex flex-col items-center justify-center gap-0.5 text-[13px] font-medium"
                  style={{
                    color: active ? 'var(--gr-accent-text)' : 'var(--gr-text-secondary)',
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
