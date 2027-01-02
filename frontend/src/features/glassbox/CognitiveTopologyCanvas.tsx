import '@xyflow/react/dist/style.css';
import {
  Background,
  BackgroundVariant,
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  getBezierPath,
  getSmoothStepPath,
  type Edge,
  type EdgeProps,
  type EdgeTypes,
  type Node,
  type NodeProps,
  type NodeTypes,
} from '@xyflow/react';
import { clsx, type ClassValue } from 'clsx';
import {
  Activity,
  Brain,
  Check,
  CheckCircle2,
  Clock3,
  Copy,
  Cpu,
  Database,
  FileCheck2,
  GitBranch,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { memo, useCallback, useMemo, useState, type ComponentType } from 'react';
import { twMerge } from 'tailwind-merge';
import {
  COGNITIVE_STEP_ORDER,
  type GlassboxEventState,
  type GlassboxNodeState,
} from './glassboxEventReducer';
import type { ControlStepKey, ControlStepStatus } from './types';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export interface CognitiveTopologyCanvasProps {
  state: GlassboxEventState;
  selectedStepKey?: ControlStepKey | null;
  onSelectStep?: (stepKey: ControlStepKey) => void;
  className?: string;
}

interface CognitiveNodeData extends Record<string, unknown> {
  stepKey: ControlStepKey;
  order: number;
  label: string;
  subtitle: string;
  status: ControlStepStatus;
  durationMs?: number;
  revisionCount: number;
  metricBadge?: string;
  isSelected: boolean;
  onSelect: (stepKey: ControlStepKey) => void;
}

interface TelemetryEdgeData extends Record<string, unknown> {
  active: boolean;
  completed: boolean;
  isFeedback?: boolean;
  label?: string;
  revisionCount?: number;
}

const STEP_ICONS: Record<ControlStepKey, ComponentType<{ className?: string }>> = {
  snapshot_read: Database,
  memory_calibrate: Brain,
  llm_draft: Sparkles,
  cpsat_solve: Cpu,
  critic_arena: ShieldAlert,
  proposal_stage: FileCheck2,
};

const STATUS_META: Record<
  ControlStepStatus,
  {
    label: string;
    accentColor: string;
    badgeBg: string;
    badgeBorder: string;
    ringShadow: string;
  }
> = {
  idle: {
    label: '待命',
    accentColor: 'var(--gb-text-muted, oklch(0.56 0.014 255))',
    badgeBg: 'var(--gb-surface-subtle, oklch(0.175 0.010 265))',
    badgeBorder: 'var(--gb-border, rgba(255, 255, 255, 0.08))',
    ringShadow: 'var(--gb-shadow-card)',
  },
  running: {
    label: '推演中',
    accentColor: 'var(--gb-cyan, oklch(0.80 0.14 205))',
    badgeBg: 'var(--gb-cyan-soft, oklch(0.80 0.14 205 / 0.13))',
    badgeBorder: 'color-mix(in oklch, var(--gb-cyan, oklch(0.80 0.14 205)) 48%, transparent)',
    ringShadow: 'var(--gb-shadow-glow-cyan)',
  },
  passed: {
    label: '已通过',
    accentColor: 'var(--gb-emerald, oklch(0.78 0.15 162))',
    badgeBg: 'var(--gb-emerald-soft, oklch(0.78 0.15 162 / 0.13))',
    badgeBorder: 'color-mix(in oklch, var(--gb-emerald, oklch(0.78 0.15 162)) 34%, transparent)',
    ringShadow: 'var(--gb-shadow-card)',
  },
  revised: {
    label: '驳回修订',
    accentColor: 'var(--gb-amber, oklch(0.82 0.16 78))',
    badgeBg: 'var(--gb-amber-soft, oklch(0.82 0.16 78 / 0.14))',
    badgeBorder: 'color-mix(in oklch, var(--gb-amber, oklch(0.82 0.16 78)) 48%, transparent)',
    ringShadow: 'var(--gb-shadow-glow-amber)',
  },
  fallback: {
    label: '降级回退',
    accentColor: 'var(--gb-amber, oklch(0.82 0.16 78))',
    badgeBg: 'var(--gb-amber-soft, oklch(0.82 0.16 78 / 0.14))',
    badgeBorder: 'color-mix(in oklch, var(--gb-amber, oklch(0.82 0.16 78)) 46%, transparent)',
    ringShadow: 'var(--gb-shadow-glow-amber)',
  },
  blocked: {
    label: '已拦截',
    accentColor: 'var(--gb-crimson, oklch(0.68 0.20 22))',
    badgeBg: 'var(--gb-crimson-soft, oklch(0.68 0.20 22 / 0.14))',
    badgeBorder: 'color-mix(in oklch, var(--gb-crimson, oklch(0.68 0.20 22)) 52%, transparent)',
    ringShadow: 'var(--gb-shadow-glow-crimson)',
  },
};

const NODE_POSITIONS: Record<ControlStepKey, { x: number; y: number }> = {
  snapshot_read: { x: 16, y: 20 },
  memory_calibrate: { x: 266, y: 20 },
  llm_draft: { x: 516, y: 20 },
  cpsat_solve: { x: 516, y: 230 },
  critic_arena: { x: 266, y: 230 },
  proposal_stage: { x: 16, y: 230 },
};

const HANDLE_STYLE = {
  width: 8,
  height: 8,
  border: '1.5px solid var(--gb-border-strong, oklch(0.45 0.02 255))',
  background: 'var(--gb-surface-elevated, oklch(0.22 0.02 255))',
};

const CognitiveStageNode = memo(function CognitiveStageNode(props: NodeProps) {
  const data = props.data as unknown as CognitiveNodeData;
  const Icon = STEP_ICONS[data.stepKey];
  const meta = STATUS_META[data.status];
  const isRunning = data.status === 'running';
  const isRevised = data.status === 'revised';

  const handleClick = useCallback(() => {
    data.onSelect(data.stepKey);
  }, [data]);

  return (
    <div
      className={cn(
        'gb-card gb-card-sheen relative w-[212px] !rounded-xl transition-all duration-200',
        isRunning && 'gb-border-beam',
        data.isSelected && 'scale-[1.015]',
      )}
      style={{
        backgroundColor: 'var(--gb-surface-elevated, oklch(0.195 0.012 265))',
        border: data.isSelected
          ? `1.5px solid ${meta.accentColor}`
          : data.status === 'passed'
            ? '1px solid color-mix(in oklch, var(--gb-emerald, oklch(0.78 0.15 162)) 30%, var(--gb-border, rgba(255, 255, 255, 0.08)))'
            : '1px solid var(--gb-border, rgba(255, 255, 255, 0.08))',
        boxShadow: meta.ringShadow,
      }}
    >
      {isRunning && (
        <span
          aria-hidden="true"
          className="gb-pulse-ring pointer-events-none absolute -inset-[2px] rounded-[13px]"
        />
      )}

      {/* Handles tailored to the 3x2 serpentine loop + central amber feedback arc */}
      {data.stepKey === 'snapshot_read' && (
        <Handle id="out-right" type="source" position={Position.Right} style={HANDLE_STYLE} />
      )}
      {data.stepKey === 'memory_calibrate' && (
        <>
          <Handle id="in-left" type="target" position={Position.Left} style={HANDLE_STYLE} />
          <Handle id="out-right" type="source" position={Position.Right} style={HANDLE_STYLE} />
        </>
      )}
      {data.stepKey === 'llm_draft' && (
        <>
          <Handle id="in-left" type="target" position={Position.Left} style={HANDLE_STYLE} />
          <Handle
            id="revise-in"
            type="target"
            position={Position.Bottom}
            style={{
              ...HANDLE_STYLE,
              left: '26%',
              borderColor: 'var(--gb-amber, oklch(0.80 0.16 78))',
            }}
          />
          <Handle
            id="out-bottom"
            type="source"
            position={Position.Bottom}
            style={{ ...HANDLE_STYLE, left: '72%' }}
          />
        </>
      )}
      {data.stepKey === 'cpsat_solve' && (
        <>
          <Handle
            id="in-top"
            type="target"
            position={Position.Top}
            style={{ ...HANDLE_STYLE, left: '72%' }}
          />
          <Handle id="out-left" type="source" position={Position.Left} style={HANDLE_STYLE} />
        </>
      )}
      {data.stepKey === 'critic_arena' && (
        <>
          <Handle id="in-right" type="target" position={Position.Right} style={HANDLE_STYLE} />
          <Handle
            id="revise-out"
            type="source"
            position={Position.Top}
            style={{
              ...HANDLE_STYLE,
              left: '64%',
              borderColor: 'var(--gb-amber, oklch(0.80 0.16 78))',
            }}
          />
          <Handle id="out-left" type="source" position={Position.Left} style={HANDLE_STYLE} />
        </>
      )}
      {data.stepKey === 'proposal_stage' && (
        <Handle id="in-right" type="target" position={Position.Right} style={HANDLE_STYLE} />
      )}

      <button
        type="button"
        onClick={handleClick}
        data-testid={`topology-node-${data.stepKey}`}
        aria-pressed={data.isSelected}
        className="w-full cursor-pointer rounded-xl px-3.5 py-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border"
              style={{
                background: meta.badgeBg,
                borderColor: meta.badgeBorder,
                color: meta.accentColor,
              }}
            >
              <Icon className="h-3.5 w-3.5" />
            </span>
            <span
              className="font-mono text-[10px] font-semibold tracking-wider tabular-nums"
              style={{ color: 'var(--gb-text-muted, oklch(0.60 0.015 255))' }}
            >
              0{data.order}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {data.revisionCount > 0 && (
              <span
                className="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums"
                style={{
                  background: 'color-mix(in oklch, var(--gb-amber, oklch(0.80 0.16 78)) 16%, transparent)',
                  color: 'var(--gb-amber, oklch(0.80 0.16 78))',
                  border: '1px solid color-mix(in oklch, var(--gb-amber, oklch(0.80 0.16 78)) 40%, transparent)',
                }}
              >
                Rev #{data.revisionCount}
              </span>
            )}
            <span
              className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium"
              style={{
                background: meta.badgeBg,
                border: `1px solid ${meta.badgeBorder}`,
                color: meta.accentColor,
              }}
            >
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  (isRunning || isRevised) && 'animate-pulse',
                )}
                style={{ backgroundColor: meta.accentColor }}
              />
              {meta.label}
            </span>
          </div>
        </div>

        <div className="mt-2.5">
          <div
            className="truncate text-[13px] font-semibold tracking-tight"
            style={{ color: 'var(--gb-text, oklch(0.95 0.008 255))' }}
          >
            {data.label}
          </div>
          <div
            className="mt-0.5 truncate text-[10px]"
            style={{ color: 'var(--gb-text-muted, oklch(0.60 0.015 255))' }}
          >
            {data.subtitle}
          </div>
        </div>

        <div
          className="mt-2.5 flex items-center justify-between gap-2 border-t pt-2"
          style={{ borderColor: 'var(--gb-border, oklch(0.30 0.018 255 / 0.45))' }}
        >
          <span
            className="truncate font-mono text-[10px] tabular-nums"
            style={{ color: 'var(--gb-text-secondary, oklch(0.75 0.014 255))' }}
          >
            {data.metricBadge ?? data.stepKey}
          </span>
          {typeof data.durationMs === 'number' ? (
            <span
              className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums"
              style={{
                background:
                  'color-mix(in oklch, var(--gb-surface-subtle, oklch(0.20 0.015 255)) 90%, transparent)',
                border: '1px solid var(--gb-border, oklch(0.30 0.018 255 / 0.5))',
                color:
                  data.status === 'passed'
                    ? 'var(--gb-emerald, oklch(0.76 0.16 158))'
                    : 'var(--gb-text-secondary, oklch(0.76 0.015 255))',
              }}
            >
              {data.durationMs}ms
            </span>
          ) : (
            <span
              className="shrink-0 font-mono text-[10px] tabular-nums"
              style={{ color: 'var(--gb-text-muted, oklch(0.56 0.015 255))' }}
            >
              —
            </span>
          )}
        </div>
      </button>
    </div>
  );
});

const ForwardTelemetryEdge = memo(function ForwardTelemetryEdge(props: EdgeProps) {
  const { id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerEnd } =
    props;
  const data = props.data as unknown as TelemetryEdgeData | undefined;
  const isActive = Boolean(data?.active);
  const isCompleted = Boolean(data?.completed);

  const [edgePath] = getSmoothStepPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    borderRadius: 14,
  });

  const strokeColor = isActive
    ? 'var(--gb-cyan, oklch(0.79 0.14 205))'
    : isCompleted
      ? 'color-mix(in oklch, var(--gb-emerald, oklch(0.76 0.16 158)) 70%, var(--gb-cyan, oklch(0.79 0.14 205)))'
      : 'var(--gb-border-strong, oklch(0.38 0.02 255 / 0.65))';

  return (
    <g>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke: strokeColor,
          strokeWidth: isActive ? 2.4 : isCompleted ? 1.8 : 1.35,
          strokeDasharray: isActive ? '6 4' : undefined,
          opacity: isActive || isCompleted ? 0.95 : 0.45,
        }}
      />
      {(isActive || isCompleted) && (
        <circle
          r={isActive ? 3.5 : 2.3}
          fill={
            isActive
              ? 'var(--gb-cyan, #22d3ee)'
              : 'var(--gb-emerald, #34d399)'
          }
          style={{
            filter: isActive
              ? 'drop-shadow(0 0 6px var(--gb-cyan, #22d3ee))'
              : 'drop-shadow(0 0 3px var(--gb-emerald, #34d399))',
          }}
        >
          <animateMotion
            dur={isActive ? '1.1s' : '2.8s'}
            repeatCount="indefinite"
            path={edgePath}
          />
        </circle>
      )}
    </g>
  );
});

const CriticFeedbackEdge = memo(function CriticFeedbackEdge(props: EdgeProps) {
  const { id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerEnd } =
    props;
  const data = props.data as unknown as TelemetryEdgeData | undefined;
  const isHot = Boolean(data?.active);
  const hasTriggered = Boolean(data?.completed || (data?.revisionCount ?? 0) > 0);

  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    curvature: 0.42,
  });

  const strokeColor =
    isHot || hasTriggered
      ? 'var(--gb-amber, oklch(0.80 0.16 78))'
      : 'var(--gb-border, oklch(0.35 0.02 255 / 0.45))';

  const pillLabel = data?.label ?? `Rev #${Math.max(1, data?.revisionCount ?? 1)} 驳回重排`;

  return (
    <g>
      {(isHot || hasTriggered) && (
        <path
          d={edgePath}
          fill="none"
          stroke="var(--gb-amber, oklch(0.80 0.16 78))"
          strokeWidth={isHot ? 6 : 4}
          strokeOpacity={isHot ? 0.24 : 0.12}
        />
      )}
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke: strokeColor,
          strokeWidth: isHot ? 2.6 : hasTriggered ? 2 : 1.3,
          strokeDasharray: '6 4',
          opacity: isHot ? 1 : hasTriggered ? 0.88 : 0.4,
        }}
      />
      {(isHot || hasTriggered) && (
        <>
          <circle
            r={isHot ? 4 : 3}
            fill="var(--gb-amber, #f59e0b)"
            style={{ filter: 'drop-shadow(0 0 6px var(--gb-amber, #f59e0b))' }}
          >
            <animateMotion
              dur={isHot ? '1.05s' : '2.1s'}
              repeatCount="indefinite"
              path={edgePath}
            />
          </circle>
          <circle
            r={isHot ? 2.8 : 2}
            fill="var(--gb-amber, #fbbf24)"
            opacity={0.78}
            style={{ filter: 'drop-shadow(0 0 4px var(--gb-amber, #f59e0b))' }}
          >
            <animateMotion
              dur={isHot ? '1.05s' : '2.1s'}
              begin={isHot ? '0.52s' : '1.05s'}
              repeatCount="indefinite"
              path={edgePath}
            />
          </circle>
        </>
      )}
      <EdgeLabelRenderer>
        <div
          style={{
            position: 'absolute',
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            pointerEvents: 'none',
            zIndex: 25,
          }}
          className="nodrag nopan"
        >
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold tracking-tight transition-all',
              isHot && 'scale-105',
            )}
            style={{
              backgroundColor: 'var(--gb-surface-elevated, #161923)',
              border:
                isHot || hasTriggered
                  ? '1.5px solid var(--gb-amber, oklch(0.82 0.16 78))'
                  : '1px solid var(--gb-border-strong, rgba(255, 255, 255, 0.16))',
              color:
                isHot || hasTriggered
                  ? 'var(--gb-amber, oklch(0.82 0.16 78))'
                  : 'var(--gb-text-muted, oklch(0.56 0.014 255))',
              boxShadow: isHot
                ? '0 2px 14px rgba(0, 0, 0, 0.55), 0 0 18px color-mix(in oklch, var(--gb-amber, oklch(0.82 0.16 78)) 35%, transparent)'
                : '0 2px 10px rgba(0, 0, 0, 0.42)',
            }}
          >
            <RotateCcw className="h-2.5 w-2.5" />
            {pillLabel}
          </span>
        </div>
      </EdgeLabelRenderer>
    </g>
  );
});

const NODE_TYPES: NodeTypes = {
  cognitiveStage: CognitiveStageNode,
};

const EDGE_TYPES: EdgeTypes = {
  forwardTelemetry: ForwardTelemetryEdge,
  criticFeedback: CriticFeedbackEdge,
};

function getMetricBadgeForNode(
  stepKey: ControlStepKey,
  node: GlassboxNodeState,
  state: GlassboxEventState,
): string {
  switch (stepKey) {
    case 'snapshot_read': {
      const version = node.detail.sourceVersion;
      return typeof version === 'string' ? `版本 ${version}` : '待读取快照';
    }
    case 'memory_calibrate': {
      if (state.memoryRecall) {
        const ratio = state.memoryRecall.optimismRatio
          ? `×${state.memoryRecall.optimismRatio.toFixed(2)}`
          : '';
        return `${state.memoryRecall.items.length} 条记忆 ${ratio}`.trim();
      }
      return '待召回记忆';
    }
    case 'llm_draft': {
      const tasks = node.detail.draftTasks;
      return typeof tasks === 'number' ? `草案 ${tasks} 项任务` : '等待结构化草案';
    }
    case 'cpsat_solve': {
      if (state.solverTelemetry) {
        return `${state.solverTelemetry.solverStatus} · ${state.solverTelemetry.variantsCount} 方案`;
      }
      return 'CP-SAT 待求解';
    }
    case 'critic_arena': {
      if (state.latestCritic) {
        const tag = state.latestCritic.status === 'approve' ? 'PASS' : 'REVISE';
        return `${state.latestCritic.overallScore}/${state.latestCritic.passScore} ${tag}`;
      }
      return '等待红蓝审稿';
    }
    case 'proposal_stage': {
      if (state.guardrails) {
        const passed = state.guardrails.checks.filter((c) => c.status === 'pass').length;
        return `护栏 ${passed}/${state.guardrails.checks.length} · 6 Diff`;
      }
      return '待暂存提案';
    }
  }
}

export function CognitiveTopologyCanvas({
  state,
  selectedStepKey,
  onSelectStep,
  className,
}: CognitiveTopologyCanvasProps) {
  const [internalSelected, setInternalSelected] = useState<ControlStepKey>('critic_arena');
  const [inspectorTab, setInspectorTab] = useState<'output' | 'input'>('output');
  const [copiedTab, setCopiedTab] = useState<'input' | 'output' | null>(null);

  const activeSelection: ControlStepKey = selectedStepKey ?? internalSelected;

  const handleSelectStep = useCallback(
    (stepKey: ControlStepKey) => {
      if (selectedStepKey === undefined) {
        setInternalSelected(stepKey);
      }
      onSelectStep?.(stepKey);
    },
    [onSelectStep, selectedStepKey],
  );

  const selectedNode = state.nodes[activeSelection];
  const selectedStatusMeta = STATUS_META[selectedNode.status];
  const SelectedIcon = STEP_ICONS[activeSelection];

  const completedNodesCount = useMemo(
    () =>
      COGNITIVE_STEP_ORDER.filter((key) => {
        const status = state.nodes[key].status;
        return status === 'passed' || status === 'revised';
      }).length,
    [state.nodes],
  );

  const nodes = useMemo<Node<CognitiveNodeData>[]>(() => {
    return COGNITIVE_STEP_ORDER.map((stepKey) => {
      const node = state.nodes[stepKey];
      return {
        id: stepKey,
        type: 'cognitiveStage',
        position: NODE_POSITIONS[stepKey],
        width: 212,
        height: 118,
        draggable: false,
        selectable: true,
        selected: activeSelection === stepKey,
        data: {
          stepKey,
          order: node.order,
          label: node.label,
          subtitle: node.subtitle,
          status: node.status,
          durationMs: node.durationMs,
          revisionCount: node.revisionCount,
          metricBadge: getMetricBadgeForNode(stepKey, node, state),
          isSelected: activeSelection === stepKey,
          onSelect: handleSelectStep,
        },
      };
    });
  }, [activeSelection, handleSelectStep, state]);

  const edges = useMemo<Edge<TelemetryEdgeData>[]>(() => {
    const isStepDone = (key: ControlStepKey) => {
      const status = state.nodes[key].status;
      return status === 'passed' || status === 'revised';
    };
    const isStepRunning = (key: ControlStepKey) => state.nodes[key].status === 'running';

    const criticRevised = state.nodes.critic_arena.status === 'revised';
    const feedbackActive =
      criticRevised ||
      (state.revisionLoops > 0 &&
        (isStepRunning('llm_draft') || state.nodes.llm_draft.status === 'revised'));

    const forwardSpecs: Array<{
      id: string;
      source: ControlStepKey;
      target: ControlStepKey;
      sourceHandle: string;
      targetHandle: string;
    }> = [
      {
        id: 'e-snapshot-memory',
        source: 'snapshot_read',
        target: 'memory_calibrate',
        sourceHandle: 'out-right',
        targetHandle: 'in-left',
      },
      {
        id: 'e-memory-llm',
        source: 'memory_calibrate',
        target: 'llm_draft',
        sourceHandle: 'out-right',
        targetHandle: 'in-left',
      },
      {
        id: 'e-llm-cpsat',
        source: 'llm_draft',
        target: 'cpsat_solve',
        sourceHandle: 'out-bottom',
        targetHandle: 'in-top',
      },
      {
        id: 'e-cpsat-critic',
        source: 'cpsat_solve',
        target: 'critic_arena',
        sourceHandle: 'out-left',
        targetHandle: 'in-right',
      },
      {
        id: 'e-critic-proposal',
        source: 'critic_arena',
        target: 'proposal_stage',
        sourceHandle: 'out-left',
        targetHandle: 'in-right',
      },
    ];

    const forwardEdges: Edge<TelemetryEdgeData>[] = forwardSpecs.map((spec) => {
      const active = isStepRunning(spec.target) || isStepRunning(spec.source);
      const completed = isStepDone(spec.source) && (isStepDone(spec.target) || isStepRunning(spec.target));
      return {
        id: spec.id,
        type: 'forwardTelemetry',
        source: spec.source,
        target: spec.target,
        sourceHandle: spec.sourceHandle,
        targetHandle: spec.targetHandle,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 15,
          height: 15,
          color: active ? '#22d3ee' : completed ? '#34d399' : '#64748b',
        },
        data: {
          active,
          completed,
        },
      };
    });

    const feedbackEdge: Edge<TelemetryEdgeData> = {
      id: 'e-critic-revise-llm',
      type: 'criticFeedback',
      source: 'critic_arena',
      target: 'llm_draft',
      sourceHandle: 'revise-out',
      targetHandle: 'revise-in',
      markerEnd: {
        type: MarkerType.ArrowClosed,
        width: 16,
        height: 16,
        color: feedbackActive || state.revisionLoops > 0 ? '#f59e0b' : '#64748b',
      },
      data: {
        active: feedbackActive,
        completed: state.revisionLoops > 0,
        isFeedback: true,
        revisionCount: Math.max(1, state.revisionLoops),
        label: `Rev #${Math.max(1, state.revisionLoops)} 驳回重排`,
      },
    };

    return [...forwardEdges, feedbackEdge];
  }, [state.nodes, state.revisionLoops]);

  const activeJsonPayload =
    inspectorTab === 'output' ? selectedNode.outputPreview : selectedNode.inputPreview;
  const formattedJson = useMemo(
    () => JSON.stringify(activeJsonPayload, null, 2),
    [activeJsonPayload],
  );

  const handleCopyJson = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return;
    void navigator.clipboard.writeText(formattedJson).then(() => {
      setCopiedTab(inspectorTab);
      window.setTimeout(() => setCopiedTab(null), 1600);
    });
  }, [formattedJson, inspectorTab]);

  return (
    <section
      aria-label="实时多智能体认知拓扑画布"
      className={cn('gb-card gb-card-sheen p-4 sm:p-5', className)}
    >
      {/* Top Telemetry Strip */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border"
            style={{
              background:
                'color-mix(in oklch, var(--gb-cyan, oklch(0.79 0.14 205)) 14%, transparent)',
              borderColor:
                'color-mix(in oklch, var(--gb-cyan, oklch(0.79 0.14 205)) 42%, transparent)',
              color: 'var(--gb-cyan, oklch(0.79 0.14 205))',
            }}
          >
            <GitBranch className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3
                className="truncate text-sm font-semibold tracking-tight sm:text-[15px]"
                style={{ color: 'var(--gb-text, oklch(0.95 0.008 255))' }}
              >
                实时认知控制环拓扑 · Live Cognitive DAG
              </h3>
              <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider"
                style={{
                  background: state.isReplaying
                    ? 'color-mix(in oklch, var(--gb-cyan, oklch(0.79 0.14 205)) 16%, transparent)'
                    : 'color-mix(in oklch, var(--gb-emerald, oklch(0.76 0.16 158)) 14%, transparent)',
                  border: state.isReplaying
                    ? '1px solid color-mix(in oklch, var(--gb-cyan, oklch(0.79 0.14 205)) 50%, transparent)'
                    : '1px solid color-mix(in oklch, var(--gb-emerald, oklch(0.76 0.16 158)) 40%, transparent)',
                  color: state.isReplaying
                    ? 'var(--gb-cyan, oklch(0.79 0.14 205))'
                    : 'var(--gb-emerald, oklch(0.76 0.16 158))',
                }}
              >
                <span
                  className={cn(
                    'h-1.5 w-1.5 rounded-full',
                    state.isReplaying && 'animate-pulse',
                  )}
                  style={{
                    backgroundColor: state.isReplaying
                      ? 'var(--gb-cyan, oklch(0.79 0.14 205))'
                      : 'var(--gb-emerald, oklch(0.76 0.16 158))',
                  }}
                />
                {state.isReplaying ? 'LIVE STREAM' : 'CLOSED LOOP'}
              </span>
            </div>
            <p
              className="mt-0.5 text-[11px]"
              style={{ color: 'var(--gb-text-muted, oklch(0.60 0.015 255))' }}
            >
              点击任意认知节点透视 Input / Output 遥测载荷 · 琥珀回流弧指示红蓝审稿自我修复闭环
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[11px] tabular-nums"
            style={{
              background: 'var(--gb-surface-subtle, oklch(0.195 0.015 255))',
              borderColor: 'var(--gb-border, oklch(0.30 0.018 255 / 0.55))',
              color: 'var(--gb-text-secondary, oklch(0.78 0.014 255))',
            }}
          >
            <CheckCircle2
              className="h-3.5 w-3.5"
              style={{ color: 'var(--gb-emerald, oklch(0.76 0.16 158))' }}
            />
            <span>
              节点 {completedNodesCount}/{COGNITIVE_STEP_ORDER.length}
            </span>
          </div>

          <div
            className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[11px] tabular-nums"
            style={{
              background:
                state.revisionLoops > 0
                  ? 'color-mix(in oklch, var(--gb-amber, oklch(0.80 0.16 78)) 12%, var(--gb-surface-subtle, oklch(0.195 0.015 255)))'
                  : 'var(--gb-surface-subtle, oklch(0.195 0.015 255))',
              borderColor:
                state.revisionLoops > 0
                  ? 'color-mix(in oklch, var(--gb-amber, oklch(0.80 0.16 78)) 48%, transparent)'
                  : 'var(--gb-border, oklch(0.30 0.018 255 / 0.55))',
              color:
                state.revisionLoops > 0
                  ? 'var(--gb-amber, oklch(0.80 0.16 78))'
                  : 'var(--gb-text-secondary, oklch(0.78 0.014 255))',
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>自检回环 {state.revisionLoops} 次</span>
          </div>

          <div
            className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[11px] tabular-nums"
            style={{
              background: 'var(--gb-surface-subtle, oklch(0.195 0.015 255))',
              borderColor: 'var(--gb-border, oklch(0.30 0.018 255 / 0.55))',
              color: 'var(--gb-text-secondary, oklch(0.78 0.014 255))',
            }}
          >
            <Clock3
              className="h-3.5 w-3.5"
              style={{ color: 'var(--gb-cyan, oklch(0.79 0.14 205))' }}
            />
            <span>总耗时 {state.totalDurationMs}ms</span>
          </div>
        </div>
      </div>

      {/* Main Split: ReactFlow Canvas + Node Telemetry Inspector */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Left: @xyflow/react 13 Topology Viewport + Clean Unobstructed Legend Footer */}
        <div
          className="flex flex-col overflow-hidden rounded-xl border xl:col-span-8"
          style={{
            background:
              'radial-gradient(circle at 60% 45%, color-mix(in oklch, var(--gb-cyan, oklch(0.80 0.14 205)) 7%, transparent) 0%, var(--gb-bg, oklch(0.115 0.008 265)) 72%)',
            borderColor: 'var(--gb-border, rgba(255, 255, 255, 0.08))',
          }}
        >
          <div className="relative w-full" style={{ height: 382 }}>
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={NODE_TYPES}
              edgeTypes={EDGE_TYPES}
              fitView
              fitViewOptions={{ padding: 0.16, maxZoom: 1.06 }}
              minZoom={0.55}
              maxZoom={1.5}
              nodesDraggable={false}
              nodesConnectable={false}
              elementsSelectable
              elevateEdgesOnSelect={false}
              panOnDrag
              zoomOnScroll={false}
              onNodeClick={(_event, node) => {
                handleSelectStep(node.id as ControlStepKey);
              }}
              proOptions={{ hideAttribution: true }}
              aria-label="认知执行拓扑画布"
            >
              <Background
                variant={BackgroundVariant.Dots}
                gap={18}
                size={1.2}
                color="var(--gb-grid-dot, rgba(255, 255, 255, 0.09))"
              />
              <Controls showInteractive={false} position="bottom-right" />
            </ReactFlow>
          </div>

          {/* Slim Unobstructed Legend Bar (outside ReactFlow viewport) */}
          <div
            className="flex flex-wrap items-center justify-between gap-2 border-t px-3.5 py-2 text-[10.5px]"
            style={{
              background: 'var(--gb-surface-subtle, oklch(0.175 0.010 265))',
              borderColor: 'var(--gb-border, rgba(255, 255, 255, 0.08))',
              color: 'var(--gb-text-secondary, oklch(0.74 0.015 255))',
            }}
          >
            <div className="flex flex-wrap items-center gap-3.5">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: 'var(--gb-cyan, oklch(0.80 0.14 205))' }}
                />
                推演流光
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: 'var(--gb-amber, oklch(0.82 0.16 78))' }}
                />
                Critic 驳回回流
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: 'var(--gb-emerald, oklch(0.78 0.15 162))' }}
                />
                通过锁定
              </span>
            </div>
            <span
              className="font-mono text-[10px] tabular-nums"
              style={{ color: 'var(--gb-text-muted, oklch(0.56 0.014 255))' }}
            >
              AG-UI 6-Event Control Loop · 3×2 Serpentine
            </span>
          </div>
        </div>

        {/* Right: High-Density Node Telemetry Inspector */}
        <aside
          aria-label="节点遥测透视器"
          data-testid="topology-node-inspector"
          className="flex flex-col justify-between rounded-xl border p-3.5 xl:col-span-4"
          style={{
            background: 'var(--gb-surface-subtle, oklch(0.175 0.010 265))',
            borderColor: 'var(--gb-border, rgba(255, 255, 255, 0.08))',
            minHeight: 418,
          }}
        >
          <AnimatePresence mode="wait">
            <motion.div
              key={selectedNode.stepKey}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
              className="flex h-full flex-col"
            >
              {/* Inspector Header */}
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border"
                    style={{
                      background: selectedStatusMeta.badgeBg,
                      borderColor: selectedStatusMeta.badgeBorder,
                      color: selectedStatusMeta.accentColor,
                    }}
                  >
                    <SelectedIcon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div
                      className="truncate text-[13px] font-semibold tracking-tight"
                      style={{ color: 'var(--gb-text, oklch(0.95 0.008 255))' }}
                    >
                      节点遥测 · {selectedNode.label}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5">
                      <code
                        className="rounded px-1.5 py-0.5 font-mono text-[10px]"
                        style={{
                          background: 'var(--gb-surface-elevated, oklch(0.22 0.018 255))',
                          color: 'var(--gb-cyan, oklch(0.79 0.14 205))',
                        }}
                      >
                        {selectedNode.stepKey}
                      </code>
                      <span
                        className="text-[10px]"
                        style={{ color: 'var(--gb-text-muted, oklch(0.58 0.015 255))' }}
                      >
                        Stage 0{selectedNode.order}
                      </span>
                    </div>
                  </div>
                </div>

                <span
                  className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                  style={{
                    background: selectedStatusMeta.badgeBg,
                    border: `1px solid ${selectedStatusMeta.badgeBorder}`,
                    color: selectedStatusMeta.accentColor,
                  }}
                >
                  {selectedStatusMeta.label}
                </span>
              </div>

              {/* Telemetry KPI Micro-Grid */}
              <div className="mt-3 grid grid-cols-3 gap-2">
                <div
                  className="rounded-lg border px-2.5 py-1.5"
                  style={{
                    background: 'var(--gb-surface, oklch(0.16 0.015 255))',
                    borderColor: 'var(--gb-border, oklch(0.30 0.018 255 / 0.5))',
                  }}
                >
                  <div
                    className="text-[9px] uppercase tracking-wider"
                    style={{ color: 'var(--gb-text-muted, oklch(0.58 0.015 255))' }}
                  >
                    耗时
                  </div>
                  <div
                    className="mt-0.5 font-mono text-xs font-semibold tabular-nums"
                    style={{ color: 'var(--gb-text, oklch(0.95 0.008 255))' }}
                  >
                    {typeof selectedNode.durationMs === 'number'
                      ? `${selectedNode.durationMs}ms`
                      : '待执行'}
                  </div>
                </div>

                <div
                  className="rounded-lg border px-2.5 py-1.5"
                  style={{
                    background: 'var(--gb-surface, oklch(0.16 0.015 255))',
                    borderColor: 'var(--gb-border, oklch(0.30 0.018 255 / 0.5))',
                  }}
                >
                  <div
                    className="text-[9px] uppercase tracking-wider"
                    style={{ color: 'var(--gb-text-muted, oklch(0.58 0.015 255))' }}
                  >
                    修订轮次
                  </div>
                  <div
                    className="mt-0.5 font-mono text-xs font-semibold tabular-nums"
                    style={{
                      color:
                        selectedNode.revisionCount > 0
                          ? 'var(--gb-amber, oklch(0.80 0.16 78))'
                          : 'var(--gb-text, oklch(0.95 0.008 255))',
                    }}
                  >
                    Rev #{selectedNode.revisionCount}
                  </div>
                </div>

                <div
                  className="rounded-lg border px-2.5 py-1.5"
                  style={{
                    background: 'var(--gb-surface, oklch(0.16 0.015 255))',
                    borderColor: 'var(--gb-border, oklch(0.30 0.018 255 / 0.5))',
                  }}
                >
                  <div
                    className="text-[9px] uppercase tracking-wider"
                    style={{ color: 'var(--gb-text-muted, oklch(0.58 0.015 255))' }}
                  >
                    事件流
                  </div>
                  <div
                    className="mt-0.5 font-mono text-xs font-semibold tabular-nums"
                    style={{ color: 'var(--gb-cyan, oklch(0.79 0.14 205))' }}
                  >
                    {state.eventLog.length} 帧
                  </div>
                </div>
              </div>

              {/* Contextual Live Domain Summary */}
              {activeSelection === 'memory_calibrate' && state.memoryRecall && (
                <div
                  className="mt-3 rounded-lg border p-2.5"
                  style={{
                    background:
                      'color-mix(in oklch, var(--gb-violet, oklch(0.72 0.17 290)) 8%, var(--gb-surface, oklch(0.16 0.015 255)))',
                    borderColor:
                      'color-mix(in oklch, var(--gb-violet, oklch(0.72 0.17 290)) 35%, transparent)',
                  }}
                >
                  <div className="flex items-center justify-between text-[11px] font-medium">
                    <span style={{ color: 'var(--gb-violet, oklch(0.72 0.17 290))' }}>
                      情景记忆召回 ({state.memoryRecall.items.length} 条)
                    </span>
                    {state.memoryRecall.optimismRatio !== undefined && (
                      <span
                        className="font-mono font-semibold tabular-nums"
                        style={{ color: 'var(--gb-amber, oklch(0.80 0.16 78))' }}
                      >
                        乐观偏差 {state.memoryRecall.optimismRatio.toFixed(2)}x
                      </span>
                    )}
                  </div>
                  <ul className="mt-1.5 space-y-1">
                    {state.memoryRecall.items.slice(0, 2).map((item) => (
                      <li
                        key={item.memoryId}
                        className="line-clamp-2 text-[11px] leading-snug"
                        style={{ color: 'var(--gb-text-secondary, oklch(0.78 0.014 255))' }}
                      >
                        <span
                          className="mr-1 font-mono text-[10px]"
                          style={{ color: 'var(--gb-cyan, oklch(0.79 0.14 205))' }}
                        >
                          [{item.kind}]
                        </span>
                        {item.content}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {activeSelection === 'cpsat_solve' && state.solverTelemetry && (
                <div
                  className="mt-3 rounded-lg border p-2.5"
                  style={{
                    background:
                      'color-mix(in oklch, var(--gb-emerald, oklch(0.76 0.16 158)) 8%, var(--gb-surface, oklch(0.16 0.015 255)))',
                    borderColor:
                      'color-mix(in oklch, var(--gb-emerald, oklch(0.76 0.16 158)) 35%, transparent)',
                  }}
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span
                      className="inline-flex items-center gap-1 font-semibold"
                      style={{ color: 'var(--gb-emerald, oklch(0.76 0.16 158))' }}
                    >
                      <Activity className="h-3.5 w-3.5" />
                      OR-Tools {state.solverTelemetry.solverStatus}
                    </span>
                    <span
                      className="font-mono text-[10px] tabular-nums"
                      style={{ color: 'var(--gb-text-secondary, oklch(0.78 0.014 255))' }}
                    >
                      Gap {(state.solverTelemetry.optimalityGap * 100).toFixed(1)}% ·{' '}
                      {state.solverTelemetry.variantsCount} Pareto 变体
                    </span>
                  </div>
                </div>
              )}

              {activeSelection === 'critic_arena' && state.latestCritic && (
                <div
                  className="mt-3 rounded-lg border p-2.5"
                  style={{
                    background:
                      state.latestCritic.status === 'approve'
                        ? 'color-mix(in oklch, var(--gb-emerald, oklch(0.76 0.16 158)) 8%, var(--gb-surface, oklch(0.16 0.015 255)))'
                        : 'color-mix(in oklch, var(--gb-amber, oklch(0.80 0.16 78)) 10%, var(--gb-surface, oklch(0.16 0.015 255)))',
                    borderColor:
                      state.latestCritic.status === 'approve'
                        ? 'color-mix(in oklch, var(--gb-emerald, oklch(0.76 0.16 158)) 36%, transparent)'
                        : 'color-mix(in oklch, var(--gb-amber, oklch(0.80 0.16 78)) 42%, transparent)',
                  }}
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span
                      className="font-semibold"
                      style={{ color: 'var(--gb-text, oklch(0.95 0.008 255))' }}
                    >
                      Round {state.latestCritic.round}/{state.latestCritic.maxRounds} 裁判结论
                    </span>
                    <span
                      className="font-mono font-semibold tabular-nums"
                      style={{
                        color:
                          state.latestCritic.status === 'approve'
                            ? 'var(--gb-emerald, oklch(0.76 0.16 158))'
                            : 'var(--gb-amber, oklch(0.80 0.16 78))',
                      }}
                    >
                      {state.latestCritic.overallScore} / {state.latestCritic.passScore} (
                      {state.latestCritic.status.toUpperCase()})
                    </span>
                  </div>
                </div>
              )}

              {activeSelection === 'proposal_stage' && state.guardrails && (
                <div
                  className="mt-3 rounded-lg border p-2.5"
                  style={{
                    background:
                      'color-mix(in oklch, var(--gb-emerald, oklch(0.76 0.16 158)) 8%, var(--gb-surface, oklch(0.16 0.015 255)))',
                    borderColor:
                      'color-mix(in oklch, var(--gb-emerald, oklch(0.76 0.16 158)) 35%, transparent)',
                  }}
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span
                      className="inline-flex items-center gap-1 font-semibold"
                      style={{ color: 'var(--gb-emerald, oklch(0.76 0.16 158))' }}
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      确定性护栏 {state.guardrails.overall.toUpperCase()}
                    </span>
                    <span
                      className="font-mono text-[10px] tabular-nums"
                      style={{ color: 'var(--gb-text-secondary, oklch(0.78 0.014 255))' }}
                    >
                      {state.guardrails.checks.filter((c) => c.status === 'pass').length}/
                      {state.guardrails.checks.length} PASS (L0-L3)
                    </span>
                  </div>
                </div>
              )}

              {/* Input / Output JSON Tabs */}
              <div className="mt-3 flex flex-1 flex-col min-h-0">
                <div className="flex items-center justify-between gap-2">
                  <div
                    role="tablist"
                    aria-label="节点载荷视图"
                    className="inline-flex rounded-lg border p-0.5"
                    style={{
                      background: 'var(--gb-surface, oklch(0.15 0.014 255))',
                      borderColor: 'var(--gb-border, oklch(0.30 0.018 255 / 0.5))',
                    }}
                  >
                    {(['output', 'input'] as const).map((tab) => {
                      const active = inspectorTab === tab;
                      return (
                        <button
                          key={tab}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setInspectorTab(tab)}
                          className="relative cursor-pointer rounded-md px-2.5 py-1 font-mono text-[10px] font-semibold transition-colors"
                          style={{
                            color: active
                              ? 'var(--gb-text, oklch(0.96 0.008 255))'
                              : 'var(--gb-text-muted, oklch(0.60 0.015 255))',
                          }}
                        >
                          {active && (
                            <motion.span
                              layoutId="inspector-json-tab-pill"
                              className="absolute inset-0 rounded-md"
                              style={{
                                background: 'var(--gb-surface-elevated, oklch(0.24 0.02 255))',
                                border: '1px solid var(--gb-border-strong, oklch(0.38 0.02 255 / 0.6))',
                              }}
                              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                            />
                          )}
                          <span className="relative z-10">
                            {tab === 'output' ? 'Output JSON' : 'Input JSON'}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={handleCopyJson}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 font-mono text-[10px] transition-colors"
                    style={{
                      background: 'var(--gb-surface, oklch(0.16 0.015 255))',
                      borderColor: 'var(--gb-border, oklch(0.30 0.018 255 / 0.5))',
                      color: 'var(--gb-text-secondary, oklch(0.76 0.014 255))',
                    }}
                  >
                    {copiedTab === inspectorTab ? (
                      <>
                        <Check className="h-3 w-3" style={{ color: 'var(--gb-emerald, #34d399)' }} />
                        已复制
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        复制 JSON
                      </>
                    )}
                  </button>
                </div>

                <div
                  className="gb-scroll mt-2 flex-1 overflow-auto rounded-lg border p-2.5"
                  style={{
                    background: 'var(--gb-bg, oklch(0.115 0.008 265))',
                    borderColor: 'var(--gb-border, rgba(255, 255, 255, 0.08))',
                    maxHeight: 165,
                  }}
                >
                  <div
                    className="mb-1 flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-wider"
                    style={{ color: 'var(--gb-text-muted, oklch(0.55 0.015 255))' }}
                  >
                    <Terminal className="h-3 w-3" />
                    {inspectorTab === 'output' ? 'step.output_preview' : 'step.input_preview'}
                  </div>
                  <pre
                    className="whitespace-pre-wrap break-all font-mono text-[10.5px] leading-relaxed"
                    style={{ color: 'var(--gb-text-secondary, oklch(0.82 0.015 255))' }}
                  >
                    {formattedJson}
                  </pre>
                </div>
              </div>
            </motion.div>
          </AnimatePresence>
        </aside>
      </div>
    </section>
  );
}
