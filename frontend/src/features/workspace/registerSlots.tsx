import { IS_API } from '../../data/source';
import { emitDataMutated } from '../../shared/events/dataBus';
import { AgentHubPanel, type AgentHubTab as F3AgentHubTab } from '../agent-hub';
import { GlassboxStudioPanel, type GlassboxStudioTab } from '../glassbox';
import {
  registerAgentHubSlot,
  registerGlassboxStudioSlot,
  type AgentHubSlotProps,
  type AgentHubTab,
  type GlassboxStudioSlotProps,
  type GlassboxStudioView,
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

let slotsBootstrapped = false;

/** 将 F2（推演与变更工作室）与 F3（记忆、技能与多端连接）真实组件注册进主工作台槽位 */
export function registerGoalRoute20Slots(): void {
  if (slotsBootstrapped) return;
  slotsBootstrapped = true;
  registerGlassboxStudioSlot(MountedGlassboxStudioSlot);
  registerAgentHubSlot(MountedAgentHubSlot);
}
