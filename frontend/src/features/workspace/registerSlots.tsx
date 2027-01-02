import { IS_API } from '../../data/source';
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
  return (
    <GlassboxStudioPanel
      key={activeGoal?.id ?? 'default-goal'}
      goalId={activeGoal?.id}
      goalTitle={activeGoal?.title}
      demoMode={!IS_API}
      defaultTab={mapStudioViewToTab(initialView)}
      defaultTheme={dark ? 'obsidian' : 'light'}
      externalEvents={whiteboxEvents}
      onProposalConfirmed={() => onProposalCreated?.()}
    />
  );
}

function MountedAgentHubSlot({
  activeGoal,
  initialTab,
  onOpenSimulator,
  onOpenTask,
}: AgentHubSlotProps) {
  return (
    <AgentHubPanel
      initialTab={mapAgentHubTab(initialTab)}
      goalId={activeGoal?.id ?? null}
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

/** 将 F2（白盒演播室）与 F3（Personal Agent Hub）真实组件注册进主工作台槽位 */
export function registerGoalRoute20Slots(): void {
  if (slotsBootstrapped) return;
  slotsBootstrapped = true;
  registerGlassboxStudioSlot(MountedGlassboxStudioSlot);
  registerAgentHubSlot(MountedAgentHubSlot);
}
