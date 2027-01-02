import { GoalRouteLogo, LivingEnergyOrb } from '../../components/brand';
import { IS_API } from '../../data/source';
import { emitDataMutated } from '../../shared/events/dataBus';
import { AgentHomeCanvas } from '../agent-home';
import {
  AgentHubPanel,
  AgentRoutinesPanel,
  CognitiveTwinPanel,
  DreamSkillsPanel,
  EpisodicMemoryGraph,
  OpenMcpConsoleView,
  Sm2ReviewHub,
  TelemetryRadarInbox,
  WeChatChannelView,
  type AgentHubTab as F3AgentHubTab,
} from '../agent-hub';
import { ChinaConnectorsHub } from '../china-connectors';
import { DocVaultStudio } from '../doc-vault';
import { GlassboxStudioPanel, type GlassboxStudioTab } from '../glassbox';
import { KnowledgeDojoPanel } from '../knowledge-studio';
import {
  registerAgentHomeStageSlot,
  registerAgentHubSlot,
  registerChinaConnectorsSlot,
  registerDocVaultSlot,
  registerGlassboxStudioSlot,
  registerKnowledgeDojoSlot,
  type AgentHomeStageSlotProps,
  type AgentHubSlotProps,
  type AgentHubTab,
  type ChinaConnectorsSlotProps,
  type DocVaultSlotProps,
  type GlassboxStudioSlotProps,
  type GlassboxStudioView,
  type KnowledgeDojoSlotProps,
} from './slotRegistry';

function mapStudioViewToTab(view?: GlassboxStudioView): GlassboxStudioTab {
  switch (view) {
    case 'topology':
      return 'topology';
    case 'timeline':
      return 'timeline';
    case 'diff':
      return 'diff';
    case 'mus':
    case 'sandbox':
    default:
      return 'chronosim';
  }
}

function mapAgentHubTab(tab?: AgentHubTab): F3AgentHubTab {
  switch (tab) {
    case 'memory':
      return 'memory';
    case 'skills':
      return 'skills';
    case 'wechat':
      return 'wechat';
    case 'telemetry':
      return 'telemetry';
    case 'sm2':
      return 'review';
    case 'mcp':
      return 'mcp';
    case 'cognitive':
    default:
      return 'twin';
  }
}

function MountedAgentHomeStageSlot({
  goals,
  tasks,
  dark,
  cognitiveProfile,
  currentWeekSummary,
  focusSection,
  onOpenStudio,
  onOpenFocus,
  onOpenConnect,
  onOpenAgentHub,
  onSelectTask,
}: AgentHomeStageSlotProps) {
  const activeGoal = goals[0] ?? null;
  const goalTitleMap = new Map(goals.map((g) => [g.id, g.title]));
  const incompleteTasks = tasks.filter((t) => t.status !== 'COMPLETED');
  const sortedIncomplete = [...incompleteTasks].sort((a, b) => {
    const score = (t: typeof a) =>
      (t.status === 'BLOCKED' ? 0 : t.dueBadge === 'overdue' ? 1 : t.status === 'IN_PROGRESS' ? 2 : 3) * 100 +
      (t.dueDate ? 0 : 10);
    return score(a) - score(b);
  });
  const topFocus = sortedIncomplete[0] ?? null;
  const nextThree = sortedIncomplete.slice(1, 4);
  const weekPlannedMin = currentWeekSummary?.plannedMinutes ?? 0;
  const weekCapMin = currentWeekSummary?.capacityMinutes ?? (activeGoal?.weeklyCapacityMinutes ?? 300);
  const weekPct =
    currentWeekSummary && currentWeekSummary.capacityMinutes > 0
      ? Math.round((currentWeekSummary.plannedMinutes / currentWeekSummary.capacityMinutes) * 100)
      : 0;
  const realInitialSignals = {
    metrics: {
      weeklyLoadPercent: weekPct,
      weeklyPlannedHours: Number((weekPlannedMin / 60).toFixed(1)),
      weeklyBudgetHours: Number((weekCapMin / 60).toFixed(1)),
      energyLevel: (weekPct > 100 ? 'recovery' : 'peak') as 'peak' | 'steady' | 'recovery',
      energyLabel: weekPct > 100 ? '负荷偏高 · 宜精简' : weekPct >= 75 ? '专注黄金期' : '节奏从容',
      energyWindowHint:
        cognitiveProfile?.goldenWindows?.[0]
          ? `高效时段 ${cognitiveProfile.goldenWindows[0]}`
          : '顺着精力窗口推进关键步骤',
      streakDays: Math.max(0, tasks.filter((t) => t.status === 'COMPLETED').length),
      optimismRatio: cognitiveProfile?.optimismRatio ?? 1.0,
    },
    ...(topFocus
      ? {
          primaryFocus: {
            taskId: topFocus.id,
            goalId: topFocus.goalId,
            goalTitle: goalTitleMap.get(topFocus.goalId) ?? activeGoal?.title ?? '当前目标',
            title: topFocus.title,
            plannedMinutes: topFocus.plannedMinutes,
            dueLabel: topFocus.dueDate ? `截止 ${topFocus.dueDate.slice(5)}` : '近期推进',
            reasonHint:
              topFocus.status === 'BLOCKED'
                ? '该任务当前处于受阻状态，建议先拆出 5 分钟零阻力微步破冰。'
                : topFocus.dueBadge === 'overdue'
                  ? '该任务已临近或超过预期节点，优先推进可立刻释放周负荷压力。'
                  : '与当前目标主线强相关，优先完成可带动后续节点顺畅推进。',
            status: topFocus.status,
          },
        }
      : {
          primaryFocus: {
            taskId: '',
            goalId: activeGoal?.id ?? null,
            goalTitle: activeGoal?.title ?? '开启第一个目标',
            title: goals.length === 0 ? '从左侧「蓝图」或直接向助手描述你的目标' : '当前活跃任务已全部完成，状态极佳',
            plannedMinutes: 15,
            dueLabel: '随时开始',
            reasonHint: '在上方输入一句话指令，助手会自动结合你的可用时间拆解清晰可执行路线。',
            status: 'TODO' as const,
          },
        }),
    nextTasks: nextThree.map((t) => ({
      taskId: t.id,
      goalId: t.goalId,
      goalTitle: goalTitleMap.get(t.goalId) ?? '当前目标',
      title: t.title,
      plannedMinutes: t.plannedMinutes,
      dueLabel: t.dueDate ? t.dueDate.slice(5) : '待排期',
      done: false,
    })),
  };

  return (
    <div className="gr-v2-scroll gr-director-pad h-full overflow-y-auto px-5 py-6 sm:px-8 sm:py-7">
      <div className="@container mx-auto max-w-[1160px]">
        <AgentHomeCanvas
          activeGoalId={activeGoal?.id ?? null}
          weeklyBudgetMinutes={activeGoal?.weeklyCapacityMinutes ?? null}
          dark={dark}
          initialMode={focusSection === 'council' ? 'council' : 'fast'}
          initialSignals={realInitialSignals}
          orbSlot={<LivingEnergyOrb size="lg" state={focusSection === 'council' ? 'thinking' : 'idle'} />}
          onReviewProposal={(_proposalId, goalId) => {
            onOpenStudio?.('diff', goalId ?? activeGoal?.id);
          }}
          onStartFocus={(payload) => {
            if (payload.taskId) onSelectTask(payload.taskId);
            onOpenFocus?.();
          }}
          onOpenSandbox={(goalId) => {
            onOpenStudio?.('sandbox', goalId ?? activeGoal?.id);
          }}
          onOpenConnect={() => onOpenConnect?.('wechat')}
          onOpenInbox={() => onOpenConnect?.('import')}
          onOpenRoutines={() => onOpenAgentHub?.('skills')}
          onMissionComplete={() => {
            emitDataMutated('slot:agent_home_mission', activeGoal?.id);
          }}
        />
      </div>
    </div>
  );
}

function MountedGlassboxStudioSlot({
  activeGoal,
  dark,
  initialView,
  whiteboxEvents,
  onProposalCreated,
}: GlassboxStudioSlotProps) {
  const mappedTab = mapStudioViewToTab(initialView);
  return (
    <GlassboxStudioPanel
      key={`${activeGoal?.id ?? 'default-goal'}-${mappedTab}`}
      goalId={activeGoal?.id}
      goalTitle={activeGoal?.title}
      demoMode={!IS_API}
      defaultTab={mappedTab}
      defaultTheme={dark ? 'obsidian' : 'light'}
      externalEvents={whiteboxEvents}
      onProposalConfirmed={() => {
        emitDataMutated('slot:glassbox', activeGoal?.id);
        onProposalCreated?.();
      }}
    />
  );
}

function MountedAgentHubSlot({
  activeGoal,
  initialTab,
  onOpenSimulator,
  onOpenTask,
}: AgentHubSlotProps) {
  const goalId = activeGoal?.id ?? null;
  const handleSuggestedAction = (action: {
    type: string;
    goalId?: string | null;
    taskId?: string | null;
    payload?: Record<string, unknown>;
  }) => {
    if (action.type === 'open_simulator' || action.type === 'plan_review') {
      onOpenSimulator?.(action.goalId ?? activeGoal?.id);
      return;
    }
    if (action.type === 'friction_break') {
      const taskId =
        action.taskId ??
        (typeof action.payload?.taskId === 'string' ? action.payload.taskId : undefined);
      if (taskId) onOpenTask?.(taskId);
    }
  };

  // Single-row clean space mounting (eliminates duplicate inner 4-tab bar!)
  if (initialTab === 'wechat') {
    return (
      <WeChatChannelView
        goalId={goalId}
        onProposalConfirmed={() => emitDataMutated('slot:wechat_proposal', activeGoal?.id)}
      />
    );
  }
  if (initialTab === 'mcp') {
    return (
      <OpenMcpConsoleView
        goalId={goalId}
        onLogConfirmed={() => emitDataMutated('slot:mcp_log', activeGoal?.id)}
      />
    );
  }
  if (initialTab === 'telemetry') {
    return (
      <TelemetryRadarInbox
        goalId={goalId}
        onLogConfirmed={() => emitDataMutated('slot:telemetry_log', activeGoal?.id)}
      />
    );
  }
  if (initialTab === 'skills') {
    return (
      <div className="flex min-w-0 flex-col space-y-8">
        <AgentRoutinesPanel
          goalId={goalId}
          onRoutineRun={() => emitDataMutated('slot:routine_run', activeGoal?.id)}
        />
        <div className="border-t border-[var(--gr-border)] pt-8">
          <DreamSkillsPanel goalId={goalId} />
        </div>
        <div className="border-t border-[var(--gr-border)] pt-8">
          <Sm2ReviewHub goalId={goalId} />
        </div>
      </div>
    );
  }
  if (initialTab === 'cognitive' || initialTab === 'memory') {
    return (
      <div className="flex min-w-0 flex-col space-y-8">
        <CognitiveTwinPanel
          goalId={goalId}
          onSuggestedAction={handleSuggestedAction}
        />
        <div className="border-t border-[var(--gr-border)] pt-8">
          <EpisodicMemoryGraph goalId={goalId} />
        </div>
      </div>
    );
  }

  const mappedTab = mapAgentHubTab(initialTab);
  return (
    <AgentHubPanel
      key={`${activeGoal?.id ?? 'default-goal'}-${mappedTab}`}
      initialTab={mappedTab}
      goalId={goalId}
      onProposalConfirmed={() => emitDataMutated('slot:agent_hub_proposal', activeGoal?.id)}
      onLogConfirmed={() => emitDataMutated('slot:agent_hub_log', activeGoal?.id)}
      onSuggestedAction={handleSuggestedAction}
    />
  );
}

function MountedKnowledgeDojoSlot({
  activeGoal,
  goals,
  onSelectGoal,
}: KnowledgeDojoSlotProps) {
  return (
    <div className="gr-v2-scroll gr-director-pad h-full overflow-y-auto px-5 py-6 sm:px-8 sm:py-7">
      <div className="@container mx-auto max-w-[1160px]">
        <KnowledgeDojoPanel
          goalId={activeGoal?.id ?? goals[0]?.id ?? null}
          goalTitle={activeGoal?.title ?? goals[0]?.title ?? null}
          goals={goals.map((g) => ({
            id: g.id,
            title: g.title,
            category: g.category,
          }))}
          onGoalChange={(gid) => onSelectGoal?.(gid)}
          onCardsSaved={() => emitDataMutated('slot:knowledge_dojo_sm2', activeGoal?.id)}
        />
      </div>
    </div>
  );
}

function MountedChinaConnectorsSlot({ activeGoal, dark }: ChinaConnectorsSlotProps) {
  return (
    <ChinaConnectorsHub
      goalId={activeGoal?.id}
      theme={dark ? 'dark' : 'light'}
    />
  );
}

function MountedDocVaultSlot({ activeGoal, dark }: DocVaultSlotProps) {
  return (
    <DocVaultStudio
      goalId={activeGoal?.id}
      theme={dark ? 'dark' : 'light'}
    />
  );
}

// Keep brand symbol referenced for tree-shake stability
export { GoalRouteLogo };

let slotsBootstrapped = false;

/** 将 GoalRoute 4.0 全部 6 大旗舰功能槽位无缝注册进极简 4 空间工作台 */
export function registerGoalRoute20Slots(): void {
  if (slotsBootstrapped) return;
  slotsBootstrapped = true;
  registerAgentHomeStageSlot(MountedAgentHomeStageSlot);
  registerGlassboxStudioSlot(MountedGlassboxStudioSlot);
  registerAgentHubSlot(MountedAgentHubSlot);
  registerKnowledgeDojoSlot(MountedKnowledgeDojoSlot);
  registerChinaConnectorsSlot(MountedChinaConnectorsSlot);
  registerDocVaultSlot(MountedDocVaultSlot);
}
