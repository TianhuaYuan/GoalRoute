import { GoalRouteLogo, LivingEnergyOrb } from '../../components/brand';
import { IS_API } from '../../data/source';
import { emitDataMutated } from '../../shared/events/dataBus';
import { AgentHomeCanvas } from '../agent-home';
import { AgentHubPanel, type AgentHubTab as F3AgentHubTab } from '../agent-hub';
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
  dark,
  focusSection,
  onOpenStudio,
  onOpenFocus,
  onOpenConnect,
  onOpenAgentHub,
  onSelectTask,
}: AgentHomeStageSlotProps) {
  const activeGoal = goals[0] ?? null;
  return (
    <div className="gr-v2-scroll gr-director-pad h-full overflow-y-auto px-5 py-6 sm:px-8 sm:py-7">
      <div className="@container mx-auto max-w-[1160px]">
        <AgentHomeCanvas
          activeGoalId={activeGoal?.id ?? null}
          weeklyBudgetMinutes={activeGoal?.weeklyCapacityMinutes ?? null}
          dark={dark}
          initialMode={focusSection === 'council' ? 'council' : 'fast'}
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
  const mappedTab = mapAgentHubTab(initialTab);
  return (
    <AgentHubPanel
      key={`${activeGoal?.id ?? 'default-goal'}-${mappedTab}`}
      initialTab={mappedTab}
      goalId={activeGoal?.id ?? null}
      onProposalConfirmed={() => {
        emitDataMutated('slot:agent_hub_proposal', activeGoal?.id);
      }}
      onLogConfirmed={() => {
        emitDataMutated('slot:agent_hub_log', activeGoal?.id);
      }}
      onSuggestedAction={(action) => {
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
      }}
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
