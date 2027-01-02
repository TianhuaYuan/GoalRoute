import '@xyflow/react/dist/style.css';
import {
  Background,
  BackgroundVariant,
  BaseEdge,
  EdgeLabelRenderer,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  getBezierPath,
  getSmoothStepPath,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type EdgeTypes,
  type Node,
  type NodeProps,
  type NodeTypes,
} from '@xyflow/react';
import { clsx, type ClassValue } from 'clsx';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Cpu,
  Database,
  FileCheck2,
  FileText,
  Gauge,
  GitBranch,
  Maximize2,
  Minus,
  Plus,
  RotateCcw,
  Scale,
  Terminal,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type RefObject,
} from 'react';
import { twMerge } from 'tailwind-merge';
import {
  COGNITIVE_STEP_ORDER,
  type GlassboxEventState,
  type GlassboxNodeState,
} from './glassboxEventReducer';
import type {
  ConstraintProof,
  ControlStepKey,
  ControlStepStatus,
  GlassboxProposalDto,
  SimulateParetoResponse,
  VerificationTrace,
} from './types';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const IS_JSDOM =
  typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);

export interface CognitiveTopologyCanvasProps {
  state: GlassboxEventState;
  selectedStepKey?: ControlStepKey | null;
  onSelectStep?: (stepKey: ControlStepKey) => void;
  completedLockedCount?: number;
  totalTaskCount?: number;
  simulation?: SimulateParetoResponse | null;
  verificationTrace?: VerificationTrace | null;
  proposal?: GlassboxProposalDto | null;
  xray?: boolean;
  className?: string;
}

interface LiveTopologyMetrics {
  completedLockedCount: number;
  totalTaskCount: number | null;
  roundsRun: number;
  solveTimeMs: number | undefined;
  changedTaskCount: number | null;
  latestScore: number | undefined;
  variantsCount: number | undefined;
  solverStatus: 'OPTIMAL' | 'FEASIBLE' | 'INFEASIBLE' | undefined;
  proofCount: number;
  musStepsCount: number;
}

interface CognitiveNodeData extends Record<string, unknown> {
  stepKey: ControlStepKey;
  order: number;
  label: string;
  summary: string;
  status: ControlStepStatus;
  durationMs?: number;
  revisionCount: number;
  xray: boolean;
  xrayBadge?: string;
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
  memory_calibrate: Gauge,
  llm_draft: FileText,
  cpsat_solve: Cpu,
  critic_arena: Scale,
  proposal_stage: FileCheck2,
};

function getStatusMeta(status: ControlStepStatus): {
  label: string;
  accentColor: string;
  badgeBg: string;
  badgeBorder: string;
} {
  switch (status) {
    case 'running':
      return {
        label: '推演中',
        accentColor: 'var(--gr-ai-hover)',
        badgeBg: 'color-mix(in srgb, var(--gr-ai) 5%, var(--bg-surface))',
        badgeBorder: 'var(--gr-ai-border)',
      };
    case 'passed':
      return {
        label: '已完成',
        accentColor: 'var(--gr-emerald)',
        badgeBg: 'color-mix(in srgb, var(--gr-emerald) 4%, var(--bg-surface))',
        badgeBorder: 'var(--gr-emerald-border)',
      };
    case 'revised':
      return {
        label: '自检修订',
        accentColor: 'var(--gr-accent)',
        badgeBg: 'color-mix(in srgb, var(--gr-accent) 4%, var(--bg-surface))',
        badgeBorder: 'var(--gr-accent-border)',
      };
    case 'fallback':
      return {
        label: '已回退',
        accentColor: 'var(--gr-amber)',
        badgeBg: 'color-mix(in srgb, var(--gr-amber) 4%, var(--bg-surface))',
        badgeBorder: 'var(--gr-amber-border)',
      };
    case 'blocked':
      return {
        label: '已拦截',
        accentColor: 'var(--gr-rose)',
        badgeBg: 'color-mix(in srgb, var(--gr-rose) 4%, var(--bg-surface))',
        badgeBorder: 'var(--gr-rose-border)',
      };
    case 'idle':
    default:
      return {
        label: '待开始',
        accentColor: 'var(--gr-ink-2)',
        badgeBg: 'var(--bg-elevated)',
        badgeBorder: 'var(--gr-border)',
      };
  }
}

function formatProofStatus(status: ConstraintProof['status']): {
  label: string;
  color: string;
  bg: string;
} {
  switch (status) {
    case 'verified':
      return {
        label: '已验证',
        color: 'var(--gr-emerald)',
        bg: 'color-mix(in srgb, var(--gr-emerald) 4%, var(--bg-surface))',
      };
    case 'relaxed':
      return {
        label: '已放宽',
        color: 'var(--gr-amber)',
        bg: 'color-mix(in srgb, var(--gr-amber) 4%, var(--bg-surface))',
      };
    case 'violated':
      return {
        label: '冲突',
        color: 'var(--gr-rose)',
        bg: 'color-mix(in srgb, var(--gr-rose) 4%, var(--bg-surface))',
      };
    default:
      return {
        label: String(status),
        color: 'var(--gr-ink-2)',
        bg: 'var(--bg-elevated)',
      };
  }
}

function computeLiveTopologyMetrics(
  state: GlassboxEventState,
  completedLockedCount?: number,
  totalTaskCount?: number,
  simulation?: SimulateParetoResponse | null,
  verificationTrace?: VerificationTrace | null,
  proposal?: GlassboxProposalDto | null,
): LiveTopologyMetrics {
  const simTasks = simulation?.variants?.[0]?.tasks;

  const resolvedLockedCount =
    typeof completedLockedCount === 'number'
      ? completedLockedCount
      : simTasks
        ? simTasks.filter((t) => t.status === 'COMPLETED' || t.lockedKeep).length
        : proposal?.diffs
          ? proposal.diffs.filter((d) => d.status === 'COMPLETED' || d.lockedKeep).length
          : typeof state.nodes.snapshot_read.detail.completedLockedTasks === 'number'
            ? state.nodes.snapshot_read.detail.completedLockedTasks
            : 0;

  const resolvedTotalTasks =
    typeof totalTaskCount === 'number'
      ? totalTaskCount
      : simTasks
        ? simTasks.length
        : proposal?.diffs
          ? proposal.diffs.length
          : typeof state.nodes.llm_draft.detail.draftTasks === 'number'
            ? state.nodes.llm_draft.detail.draftTasks
            : null;

  const resolvedRoundsRun = !state.isReplaying
    ? typeof verificationTrace?.roundsRun === 'number'
      ? verificationTrace.roundsRun
      : state.criticRounds.length
    : state.criticRounds.length;

  const resolvedSolveMs =
    typeof simulation?.solveTimeMs === 'number'
      ? simulation.solveTimeMs
      : typeof state.solverTelemetry?.solveTimeMs === 'number'
        ? state.solverTelemetry.solveTimeMs
        : state.nodes.cpsat_solve.durationMs;

  const preferredVariant =
    simulation?.variants?.find((v) => v.key === 'balanced') ?? simulation?.variants?.[0];

  const resolvedChangedCount = proposal?.diffs
    ? proposal.diffs.filter((d) => d.operation !== 'KEEP').length
    : preferredVariant
      ? preferredVariant.changedTaskCount
      : typeof state.nodes.proposal_stage.detail.diffsStaged === 'number'
        ? state.nodes.proposal_stage.detail.diffsStaged
        : null;

  const scores = verificationTrace?.scoreProgression;
  const latestScore =
    !state.isReplaying && scores && scores.length > 0
      ? scores[scores.length - 1]
      : state.latestCritic?.overallScore;

  const variantsCount =
    simulation?.variants?.length ?? state.solverTelemetry?.variantsCount;

  const solverStatus = simulation?.solverStatus ?? state.solverTelemetry?.solverStatus;

  return {
    completedLockedCount: resolvedLockedCount,
    totalTaskCount: resolvedTotalTasks,
    roundsRun: resolvedRoundsRun,
    solveTimeMs: resolvedSolveMs,
    changedTaskCount: resolvedChangedCount,
    latestScore,
    variantsCount,
    solverStatus,
    proofCount: verificationTrace?.constraintProofs.length ?? 0,
    musStepsCount: verificationTrace?.musSteps.length ?? 0,
  };
}

const NODE_POSITIONS: Record<ControlStepKey, { x: number; y: number }> = {
  snapshot_read: { x: 12, y: 16 },
  memory_calibrate: { x: 266, y: 16 },
  llm_draft: { x: 520, y: 16 },
  cpsat_solve: { x: 520, y: 218 },
  critic_arena: { x: 266, y: 218 },
  proposal_stage: { x: 12, y: 218 },
};

const TOPOLOGY_FIT_OPTIONS = {
  padding: 0.14,
  minZoom: 0.68,
  maxZoom: 1.08,
} as const;

const HANDLE_STYLE = {
  width: 8,
  height: 8,
  border: '1.5px solid var(--gr-border-strong)',
  background: 'var(--bg-surface)',
};

function TopologyViewportAutoFit({
  containerRef,
  fitTrigger,
  xray,
}: {
  containerRef: RefObject<HTMLDivElement | null>;
  fitTrigger: number;
  xray: boolean;
}) {
  const { fitView } = useReactFlow();
  const isFirstRunRef = useRef(true);

  useEffect(() => {
    if (IS_JSDOM) return;

    const runFit = (duration: number) => {
      try {
        void fitView({ ...TOPOLOGY_FIT_OPTIONS, duration });
      } catch {
        // Ignore transient unmeasured viewport errors
      }
    };

    // Defer fitView outside initial ResizeObserver frame on xray/recenter toggles
    let settleTimer: number | null = null;
    if (isFirstRunRef.current) {
      isFirstRunRef.current = false;
      settleTimer = window.setTimeout(() => runFit(0), 120);
    } else {
      settleTimer = window.setTimeout(() => runFit(180), 80);
    }

    let resizeTimer: number | null = null;
    let lastW = 0;
    let lastH = 0;
    let observer: ResizeObserver | null = null;
    const el = containerRef.current;

    if (el && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect;
        if (!rect || rect.width < 40 || rect.height < 40) return;
        const w = Math.round(rect.width);
        const h = Math.round(rect.height);
        if (lastW === 0 && lastH === 0) {
          lastW = w;
          lastH = h;
          return;
        }
        if (Math.abs(w - lastW) < 6 && Math.abs(h - lastH) < 6) {
          return;
        }
        lastW = w;
        lastH = h;
        if (resizeTimer !== null) {
          window.clearTimeout(resizeTimer);
        }
        resizeTimer = window.setTimeout(() => runFit(180), 120);
      });
      observer.observe(el);
    }

    return () => {
      if (settleTimer !== null) {
        window.clearTimeout(settleTimer);
      }
      if (resizeTimer !== null) {
        window.clearTimeout(resizeTimer);
      }
      observer?.disconnect();
    };
  }, [containerRef, fitTrigger, fitView, xray]);

  return null;
}

function TopologyBottomLeftControls({ onRecenter }: { onRecenter: () => void }) {
  const { zoomIn, zoomOut, fitView } = useReactFlow();

  const handleFit = useCallback(() => {
    onRecenter();
    if (!IS_JSDOM) {
      try {
        void fitView({ ...TOPOLOGY_FIT_OPTIONS, duration: 200 });
      } catch {
        // Ignore transient viewport errors
      }
    }
  }, [fitView, onRecenter]);

  return (
    <div
      className="inline-flex items-center overflow-hidden rounded-lg border"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--gr-border-strong)',
      }}
      role="group"
      aria-label="画布缩放控制"
    >
      <button
        type="button"
        onClick={() => {
          if (!IS_JSDOM) void zoomOut({ duration: 160 });
        }}
        className="inline-flex h-8 w-8 cursor-pointer items-center justify-center transition-colors hover:bg-[var(--gr-surface-hover)]"
        style={{
          color: 'var(--gr-ink-2)',
          borderRight: '1px solid var(--gr-border)',
        }}
        aria-label="缩小"
        title="缩小"
      >
        <Minus className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={() => {
          if (!IS_JSDOM) void zoomIn({ duration: 160 });
        }}
        className="inline-flex h-8 w-8 cursor-pointer items-center justify-center transition-colors hover:bg-[var(--gr-surface-hover)]"
        style={{
          color: 'var(--gr-ink-2)',
          borderRight: '1px solid var(--gr-border)',
        }}
        aria-label="放大"
        title="放大"
      >
        <Plus className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={handleFit}
        className="inline-flex h-8 cursor-pointer items-center gap-1.5 px-3 text-[13px] font-medium transition-colors hover:bg-[var(--gr-surface-hover)]"
        style={{ color: 'var(--gr-ink-2)' }}
        title="居中显示全部节点"
      >
        <Maximize2 className="h-3.5 w-3.5" />
        居中
      </button>
    </div>
  );
}

const CognitiveStageNode = memo(function CognitiveStageNode(props: NodeProps) {
  const data = props.data as unknown as CognitiveNodeData;
  const Icon = STEP_ICONS[data.stepKey];
  const meta = getStatusMeta(data.status);
  const isRunning = data.status === 'running';
  const isRevised = data.status === 'revised';

  const handleClick = useCallback(() => {
    data.onSelect(data.stepKey);
  }, [data]);

  return (
    <div
      className={cn(
        'relative w-[228px] rounded-[12px] transition-colors duration-150',
        data.xray ? 'h-[160px]' : 'h-[116px]',
        isRunning && 'gr-gb-pulse-ring',
      )}
      style={{
        backgroundColor: 'var(--bg-surface)',
        border: data.isSelected
          ? `1.5px solid ${meta.accentColor}`
          : '1px solid var(--gr-border-strong)',
        boxShadow: 'var(--gr-shadow-card)',
      }}
    >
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
            style={{ ...HANDLE_STYLE, left: '26%', borderColor: 'var(--gr-accent)' }}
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
            style={{ ...HANDLE_STYLE, left: '64%', borderColor: 'var(--gr-accent)' }}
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
        className="w-full cursor-pointer rounded-[12px] px-4 py-3.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--gr-accent)]"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <Icon className="h-4 w-4 shrink-0 text-[var(--gr-ink-2)]" />
            <span
              className="gr-gb-nums text-[13px] font-medium"
              style={{ color: 'var(--gr-ink-3)' }}
            >
              0{data.order}
            </span>
          </div>

          <span
            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[13px] font-medium"
            style={{
              backgroundColor: meta.badgeBg,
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

        <div className="mt-2.5">
          <div
            className="truncate text-[14.5px] font-semibold tracking-tight"
            style={{ color: 'var(--gr-ink-1)' }}
          >
            {data.label}
          </div>
          <div
            className="mt-1 truncate text-[13px] leading-[1.45]"
            style={{ color: 'var(--gr-ink-2)' }}
            title={data.summary}
          >
            {data.summary}
          </div>
        </div>

        {data.xray && (
          <div className="mt-2.5 flex items-center justify-between gap-2 pt-2 border-t border-[var(--gr-border)]">
            <span
              className="gr-gb-xray-badge inline-flex max-w-[140px] truncate items-center rounded-md px-2 py-0.5 text-[13px]"
              title={data.xrayBadge ?? data.stepKey}
            >
              {data.xrayBadge ?? data.stepKey}
            </span>
            <span
              className="gr-gb-nums shrink-0 text-[13px] font-medium"
              style={{ color: 'var(--gr-ink-2)' }}
            >
              {typeof data.durationMs === 'number' ? `${data.durationMs}ms` : '—'}
            </span>
          </div>
        )}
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
    borderRadius: 12,
  });

  const strokeColor = isActive
    ? 'var(--gr-ai)'
    : isCompleted
      ? 'color-mix(in srgb, var(--gr-emerald) 72%, var(--gr-border-strong))'
      : 'var(--gr-border-strong)';

  return (
    <g>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke: strokeColor,
          strokeWidth: isActive ? 2.2 : isCompleted ? 1.75 : 1.3,
          strokeDasharray: isActive ? '5 4' : undefined,
          opacity: isActive || isCompleted ? 0.94 : 0.65,
        }}
      />
      {!IS_JSDOM && (isActive || isCompleted) && (
        <circle
          r={isActive ? 3.2 : 2.4}
          fill={isActive ? 'var(--gr-ai)' : 'var(--gr-emerald)'}
        >
          <animateMotion
            dur={isActive ? '1.15s' : '2.8s'}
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
  const isLit = isHot || hasTriggered;

  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    curvature: 0.4,
  });

  const pillLabel = data?.label ?? '自检修订闭环';

  return (
    <g>
      <path
        d={edgePath}
        fill="none"
        stroke="var(--gr-accent)"
        strokeWidth={isHot ? 7 : isLit ? 5 : 2.5}
        strokeOpacity={isLit ? 0.16 : 0.06}
        className={isLit && !IS_JSDOM ? 'gr-gb-causal-glow' : undefined}
      />

      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke: isLit ? 'var(--gr-accent)' : 'var(--gr-border-strong)',
          strokeWidth: isHot ? 2.2 : hasTriggered ? 1.8 : 1.3,
          strokeDasharray: '6 4',
          opacity: isHot ? 0.96 : hasTriggered ? 0.9 : 0.55,
        }}
        className={isLit && !IS_JSDOM ? 'gr-gb-dash-animated' : undefined}
      />

      {!IS_JSDOM && isLit && (
        <circle r={isHot ? 3.5 : 2.8} fill="var(--gr-accent)">
          <animateMotion
            dur={isHot ? '1.1s' : '2.2s'}
            repeatCount="indefinite"
            path={edgePath}
          />
        </circle>
      )}

      <EdgeLabelRenderer>
        <div
          style={{
            position: 'absolute',
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            pointerEvents: 'none',
            zIndex: 20,
          }}
          className="nodrag nopan"
        >
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[13px] font-medium"
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: isLit
                ? '1px solid var(--gr-accent-border)'
                : '1px solid var(--gr-border-strong)',
              color: isLit ? 'var(--gr-accent)' : 'var(--gr-ink-2)',
              boxShadow: 'var(--gr-shadow-control)',
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" />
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

function getHumanSummaryForNode(
  stepKey: ControlStepKey,
  node: GlassboxNodeState,
  state: GlassboxEventState,
  metrics: LiveTopologyMetrics,
  simulation?: SimulateParetoResponse | null,
): string {
  switch (stepKey) {
    case 'snapshot_read': {
      return metrics.totalTaskCount !== null
        ? `共 ${metrics.totalTaskCount} 项 · 已完成进度已锁定 ${metrics.completedLockedCount} 项`
        : `已完成进度已锁定 ${metrics.completedLockedCount} 项`;
    }
    case 'memory_calibrate': {
      if (simulation?.calibrationApplied && typeof simulation.optimismRatio === 'number') {
        return `按历史节奏校准 ×${simulation.optimismRatio.toFixed(2)}`;
      }
      if (state.memoryRecall) {
        return `参考 ${state.memoryRecall.items.length} 条近期习惯校准`;
      }
      return node.subtitle;
    }
    case 'llm_draft': {
      if (metrics.totalTaskCount !== null) {
        return `已拟定 ${metrics.totalTaskCount} 项任务排程`;
      }
      return node.subtitle;
    }
    case 'cpsat_solve': {
      if (metrics.solverStatus === 'INFEASIBLE') {
        return '检测到时间或依赖冲突';
      }
      if (typeof metrics.variantsCount === 'number' && metrics.variantsCount > 0) {
        return `生成 ${metrics.variantsCount} 套可行排期`;
      }
      return node.subtitle;
    }
    case 'critic_arena': {
      if (metrics.roundsRun > 0 && metrics.latestScore !== undefined) {
        return `已完成 ${metrics.roundsRun} 轮校验 · ${metrics.latestScore} 分`;
      }
      if (metrics.roundsRun > 0) {
        return `已完成 ${metrics.roundsRun} 轮校验`;
      }
      return node.subtitle;
    }
    case 'proposal_stage': {
      if (metrics.changedTaskCount !== null) {
        return `待确认调整 ${metrics.changedTaskCount} 项`;
      }
      if (state.guardrails) {
        const passed = state.guardrails.checks.filter((c) => c.status === 'pass').length;
        return `${passed}/${state.guardrails.checks.length} 项安全规则通过`;
      }
      return node.subtitle;
    }
    default:
      return node.subtitle;
  }
}

function getXrayBadgeForNode(
  stepKey: ControlStepKey,
  metrics: LiveTopologyMetrics,
): string {
  switch (stepKey) {
    case 'snapshot_read':
      return `lock=${metrics.completedLockedCount}`;
    case 'cpsat_solve':
      return metrics.proofCount > 0
        ? `proofs=${metrics.proofCount}`
        : 'cpsat_solve';
    case 'critic_arena':
      return `rounds=${metrics.roundsRun}`;
    case 'proposal_stage':
      return metrics.musStepsCount > 0
        ? `steps=${metrics.musStepsCount}`
        : 'proposal_stage';
    case 'memory_calibrate':
    case 'llm_draft':
    default:
      return stepKey;
  }
}

function getInspectorHumanBullets(
  stepKey: ControlStepKey,
  node: GlassboxNodeState,
  state: GlassboxEventState,
  metrics: LiveTopologyMetrics,
  verificationTrace?: VerificationTrace | null,
): string[] {
  switch (stepKey) {
    case 'snapshot_read': {
      const bullets: string[] = ['读取目标当前阶段与任务清单，避免基于过期版本做排程。'];
      bullets.push(
        metrics.totalTaskCount !== null
          ? `共读取 ${metrics.totalTaskCount} 项任务，其中已完成进度已锁定 ${metrics.completedLockedCount} 项，后续不会被改动或删除。`
          : `已完成进度已锁定 ${metrics.completedLockedCount} 项，后续不会被改动或删除。`,
      );
      return bullets;
    }
    case 'memory_calibrate': {
      if (state.memoryRecall && state.memoryRecall.items.length > 0) {
        return state.memoryRecall.items.map((item) => item.content);
      }
      return ['结合你过往的实际耗时与专注时段，修正过于乐观的排程预估。'];
    }
    case 'llm_draft': {
      const bullets: string[] = [
        metrics.totalTaskCount !== null
          ? `基于当前 ${metrics.totalTaskCount} 项任务与优先级拟定初步排程。`
          : '根据优先级、目标周期和历史习惯拟定初步任务拆分。',
      ];
      if (Array.isArray(node.detail.appliedFixes)) {
        for (const fix of node.detail.appliedFixes) {
          if (typeof fix === 'string') bullets.push(`修订动作：${fix}`);
        }
      }
      return bullets;
    }
    case 'cpsat_solve': {
      const bullets: string[] = ['核验每周可用时长、单日上限及任务先后依赖，筛除超载方案。'];
      if (metrics.solverStatus === 'INFEASIBLE') {
        bullets.push('当前参数下存在冲突根源，已生成可一键解套的放宽方案。');
      } else if (typeof metrics.variantsCount === 'number' && metrics.variantsCount > 0) {
        bullets.push(`已输出 ${metrics.variantsCount} 套不同节奏的可行候选方案。`);
      }
      return bullets;
    }
    case 'critic_arena': {
      const scores = verificationTrace?.scoreProgression;
      if (scores && scores.length > 0 && !state.isReplaying) {
        return [
          `已完成 ${metrics.roundsRun} 轮校验，质量评分轨迹：${scores.join(' → ')} 分。`,
          `检出并自动修补 ${verificationTrace.challengerFindings.length} 项排程隐患。`,
        ];
      }
      if (state.latestCritic) {
        return [
          `已完成 ${metrics.roundsRun} 轮校验，当前得分 ${state.latestCritic.overallScore} 分（通过线 ${state.latestCritic.passScore} 分）。`,
          state.latestCritic.status === 'approve'
            ? '所有高风险项均已修补并复验通过。'
            : `发现 ${state.latestCritic.findings.length} 项待优化风险，已退回重排。`,
        ];
      }
      return ['从容量超载、依赖缓冲与单日上限等角度对排程进行多轮自检。'];
    }
    case 'proposal_stage': {
      const bullets: string[] = [];
      if (metrics.changedTaskCount !== null) {
        bullets.push(`本次共整理 ${metrics.changedTaskCount} 项任务调整进入安全确认单。`);
      }
      if (state.guardrails) {
        const passed = state.guardrails.checks.filter((c) => c.status === 'pass').length;
        bullets.push(`全部 ${passed}/${state.guardrails.checks.length} 项安全规则通过检查。`);
      }
      bullets.push('所有变更仅暂存为待确认单，需你确认后才会正式生效。');
      return bullets;
    }
    default:
      return [node.subtitle];
  }
}

export function CognitiveTopologyCanvas({
  state,
  selectedStepKey,
  onSelectStep,
  completedLockedCount,
  totalTaskCount,
  simulation,
  verificationTrace,
  proposal,
  xray = false,
  className,
}: CognitiveTopologyCanvasProps) {
  const [internalSelected, setInternalSelected] = useState<ControlStepKey>('critic_arena');
  const [inspectorTab, setInspectorTab] = useState<'output' | 'input'>('output');
  const [manualJsonOpen, setManualJsonOpen] = useState<boolean>(false);
  const [copiedTab, setCopiedTab] = useState<'input' | 'output' | null>(null);
  const [fitTrigger, setFitTrigger] = useState(0);
  const [isCanvasReady, setIsCanvasReady] = useState<boolean>(IS_JSDOM);
  const canvasContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (IS_JSDOM) return;
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        setIsCanvasReady(true);
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, []);

  const activeSelection: ControlStepKey = selectedStepKey ?? internalSelected;
  const showRawJson = xray || manualJsonOpen;

  const liveMetrics = useMemo(
    () =>
      computeLiveTopologyMetrics(
        state,
        completedLockedCount,
        totalTaskCount,
        simulation,
        verificationTrace,
        proposal,
      ),
    [completedLockedCount, proposal, simulation, state, totalTaskCount, verificationTrace],
  );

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
  const selectedStatusMeta = getStatusMeta(selectedNode.status);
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
      const liveDuration =
        stepKey === 'cpsat_solve' && typeof liveMetrics.solveTimeMs === 'number'
          ? liveMetrics.solveTimeMs
          : node.durationMs;
      const effectiveStatus: ControlStepStatus =
        stepKey === 'cpsat_solve' && liveMetrics.solverStatus === 'INFEASIBLE'
          ? 'blocked'
          : node.status;

      return {
        id: stepKey,
        type: 'cognitiveStage',
        position: NODE_POSITIONS[stepKey],
        initialWidth: 228,
        initialHeight: xray ? 160 : 116,
        draggable: false,
        selectable: true,
        selected: activeSelection === stepKey,
        data: {
          stepKey,
          order: node.order,
          label: node.label,
          summary: getHumanSummaryForNode(stepKey, node, state, liveMetrics, simulation),
          status: effectiveStatus,
          durationMs: liveDuration,
          revisionCount: stepKey === 'critic_arena' ? liveMetrics.roundsRun : node.revisionCount,
          xray,
          xrayBadge: getXrayBadgeForNode(stepKey, liveMetrics),
          isSelected: activeSelection === stepKey,
          onSelect: handleSelectStep,
        },
      };
    });
  }, [activeSelection, handleSelectStep, liveMetrics, simulation, state, xray]);

  const edges = useMemo<Edge<TelemetryEdgeData>[]>(() => {
    const isStepDone = (key: ControlStepKey) => {
      const status = state.nodes[key].status;
      return status === 'passed' || status === 'revised';
    };
    const isStepRunning = (key: ControlStepKey) => state.nodes[key].status === 'running';

    const criticRevised = state.nodes.critic_arena.status === 'revised';
    const hasLoop = liveMetrics.roundsRun > 1 || state.revisionLoops > 0;
    const feedbackActive =
      criticRevised ||
      (hasLoop &&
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
      const completed =
        isStepDone(spec.source) && (isStepDone(spec.target) || isStepRunning(spec.target));
      return {
        id: spec.id,
        type: 'forwardTelemetry',
        source: spec.source,
        target: spec.target,
        sourceHandle: spec.sourceHandle,
        targetHandle: spec.targetHandle,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 14,
          height: 14,
          color: active
            ? 'var(--gr-ai)'
            : completed
              ? 'var(--gr-emerald)'
              : 'var(--gr-ink-3)',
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
        width: 14,
        height: 14,
        color: feedbackActive || hasLoop ? 'var(--gr-accent)' : 'var(--gr-ink-3)',
      },
      data: {
        active: feedbackActive,
        completed: hasLoop,
        isFeedback: true,
        revisionCount: Math.max(1, liveMetrics.roundsRun),
        label:
          liveMetrics.roundsRun > 0
            ? `自检修订 · ${liveMetrics.roundsRun} 轮`
            : '自检修订闭环',
      },
    };

    return [...forwardEdges, feedbackEdge];
  }, [liveMetrics.roundsRun, state.nodes, state.revisionLoops]);

  const humanBullets = useMemo(
    () =>
      getInspectorHumanBullets(
        activeSelection,
        selectedNode,
        state,
        liveMetrics,
        verificationTrace,
      ),
    [activeSelection, liveMetrics, selectedNode, state, verificationTrace],
  );

  const activeJsonPayload = useMemo(() => {
    const base =
      inspectorTab === 'output' ? selectedNode.outputPreview : selectedNode.inputPreview;
    if (inspectorTab === 'output' && activeSelection === 'snapshot_read') {
      return {
        ...base,
        completedLockedCount: liveMetrics.completedLockedCount,
        ...(liveMetrics.totalTaskCount !== null
          ? { totalTaskCount: liveMetrics.totalTaskCount }
          : {}),
      };
    }
    if (inspectorTab === 'output' && activeSelection === 'cpsat_solve' && simulation) {
      return {
        ...base,
        solverStatus: simulation.solverStatus,
        solveTimeMs: simulation.solveTimeMs,
        variantsCount: simulation.variants.length,
        optimalityGap: simulation.optimalityGap,
      };
    }
    if (inspectorTab === 'output' && activeSelection === 'critic_arena') {
      return {
        ...base,
        depth: verificationTrace?.depth ?? 'balanced',
        round: liveMetrics.roundsRun,
        maxRounds: liveMetrics.roundsRun,
        roundsRun: liveMetrics.roundsRun,
        overallScore: liveMetrics.latestScore ?? base.overallScore,
        scoreProgression: verificationTrace?.scoreProgression ?? [],
        ...(verificationTrace?.challengerFindings?.length
          ? { findings: verificationTrace.challengerFindings }
          : {}),
      };
    }
    return base;
  }, [
    activeSelection,
    inspectorTab,
    liveMetrics.completedLockedCount,
    liveMetrics.latestScore,
    liveMetrics.roundsRun,
    liveMetrics.totalTaskCount,
    selectedNode.inputPreview,
    selectedNode.outputPreview,
    simulation,
    verificationTrace?.challengerFindings,
    verificationTrace?.depth,
    verificationTrace?.scoreProgression,
  ]);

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
    <section aria-label="推演过程拓扑" className={cn('space-y-4', className)}>
      {/* Minimal Flat Section Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-baseline gap-2.5">
          <GitBranch className="h-5 w-5 shrink-0 self-center text-[var(--gr-accent)]" />
          <h3
            className="text-[20px] font-semibold tracking-tight"
            style={{ color: 'var(--gr-ink-1)' }}
          >
            排程推演步骤
          </h3>
          <span className="text-[13px]" style={{ color: 'var(--gr-ink-3)' }}>
            点击任意步骤查看细节
          </span>
        </div>

        <div
          className="flex flex-wrap items-center gap-3 text-[13px]"
          style={{ color: 'var(--gr-ink-2)' }}
        >
          <span className="gr-gb-nums font-medium">
            已完成 {completedNodesCount}/{COGNITIVE_STEP_ORDER.length} 步
          </span>
          <span
            className="gr-gb-nums font-medium"
            data-testid="topology-locked-summary"
            style={{ color: 'var(--gr-ink-2)' }}
          >
            已完成进度已锁定 {liveMetrics.completedLockedCount} 项
          </span>
          {liveMetrics.roundsRun > 0 && (
            <span
              className="gr-gb-nums font-medium"
              data-testid="topology-rounds-summary"
              style={{ color: 'var(--gr-accent)' }}
            >
              已完成 {liveMetrics.roundsRun} 轮校验
            </span>
          )}
          {xray && (
            <span
              className="gr-gb-xray-badge gr-gb-nums inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 text-[13px] font-medium"
              data-testid="topology-xray-badge"
            >
              求解 {liveMetrics.solveTimeMs ?? state.totalDurationMs}ms · 规则证明{' '}
              {liveMetrics.proofCount} 项
            </span>
          )}
        </div>
      </div>

      {/* Unified Single-Frame Split: ReactFlow Canvas + Flat Side/Inline Inspector */}
      <div
        className="gr-gb-split-topology overflow-hidden rounded-[12px] border"
        style={{
          borderColor: 'var(--gr-border)',
          backgroundColor: 'var(--bg-surface)',
          boxShadow: 'var(--gr-shadow-card)',
        }}
      >
        {/* Left: ReactFlow Canvas + Dedicated Bottom-Left Controls Footer */}
        <div className="flex min-w-0 flex-col">
          <ReactFlowProvider>
            <div
              ref={canvasContainerRef}
              className="relative w-full overflow-hidden"
              style={{
                height: 428,
                backgroundColor: 'var(--bg-elevated)',
                contain: 'layout style',
              }}
            >
              {isCanvasReady && (
                <ReactFlow
                  nodes={nodes}
                  edges={edges}
                  nodeTypes={NODE_TYPES}
                  edgeTypes={EDGE_TYPES}
                  fitView
                  fitViewOptions={TOPOLOGY_FIT_OPTIONS}
                  minZoom={0.62}
                  maxZoom={1.35}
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
                  aria-label="排程推演步骤画布"
                >
                  <TopologyViewportAutoFit
                    containerRef={canvasContainerRef}
                    fitTrigger={fitTrigger}
                    xray={xray}
                  />
                  <Background
                    variant={BackgroundVariant.Dots}
                    gap={24}
                    size={1.2}
                    color="var(--gr-border-strong)"
                  />
                </ReactFlow>
              )}
            </div>

            {/* Dedicated Bottom Bar: Zoom Controls Cleanly Anchored Bottom-Left (Zero Overlap) */}
            <div
              className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-[13px]"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--gr-border)',
                color: 'var(--gr-ink-2)',
              }}
            >
              <TopologyBottomLeftControls
                onRecenter={() => setFitTrigger((prev) => prev + 1)}
              />

              <div className="flex flex-wrap items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: 'var(--gr-ai)' }}
                  />
                  推演进行
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: 'var(--gr-accent)' }}
                  />
                  自检修订
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: 'var(--gr-emerald)' }}
                  />
                  校验通过
                </span>
              </div>
            </div>
          </ReactFlowProvider>
        </div>

        {/* Right / Bottom Inline Inspector */}
        <aside
          aria-label="节点步骤详情"
          data-testid="topology-node-inspector"
          className="gr-gb-split-topology-aside flex min-w-0 flex-col p-5"
          style={{
            backgroundColor: 'var(--bg-surface)',
          }}
        >
          <AnimatePresence mode="wait">
            <motion.div
              key={selectedNode.stepKey}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
              className="flex h-full flex-col gap-4"
            >
              {/* Selected Step Title */}
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <SelectedIcon className="h-4 w-4 shrink-0 text-[var(--gr-ink-2)]" />
                  <div className="min-w-0">
                    <div
                      className="truncate text-[16px] font-semibold tracking-tight"
                      style={{ color: 'var(--gr-ink-1)' }}
                    >
                      0{selectedNode.order} · {selectedNode.label}
                    </div>
                    {xray && (
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px]">
                        <span className="gr-gb-xray-badge gr-gb-nums rounded px-2 py-0.5 text-[13px]">
                          {selectedNode.stepKey}
                        </span>
                        {typeof selectedNode.durationMs === 'number' && (
                          <span className="gr-gb-nums" style={{ color: 'var(--gr-ink-2)' }}>
                            {selectedNode.stepKey === 'cpsat_solve' &&
                            typeof liveMetrics.solveTimeMs === 'number'
                              ? liveMetrics.solveTimeMs
                              : selectedNode.durationMs}
                            ms
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <span
                  className="shrink-0 rounded-full px-2.5 py-0.5 text-[13px] font-medium"
                  style={{
                    backgroundColor: selectedStatusMeta.badgeBg,
                    border: `1px solid ${selectedStatusMeta.badgeBorder}`,
                    color: selectedStatusMeta.accentColor,
                  }}
                >
                  {selectedStatusMeta.label}
                </span>
              </div>

              {/* Human Summary */}
              <ul
                className="space-y-2.5 text-[14.5px] leading-[1.65]"
                style={{ color: 'var(--gr-ink-2)' }}
              >
                {humanBullets.map((line, index) => (
                  <li
                    key={`${selectedNode.stepKey}-bullet-${index}`}
                    className="flex items-start gap-2.5"
                  >
                    <span
                      className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: 'var(--gr-accent)' }}
                    />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>

              {/* X-Ray Constraint Proofs & Steps Blueprint */}
              {xray && verificationTrace && (
                <div className="gr-gb-xray-panel space-y-2.5 p-3.5 text-[13px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold" style={{ color: 'var(--gr-ai-hover)' }}>
                      约束校验工程蓝图
                    </span>
                    <span style={{ color: 'var(--gr-ink-2)' }}>
                      {verificationTrace.constraintProofs.length} 条规则
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {verificationTrace.constraintProofs.map((proof) => {
                      const tone = formatProofStatus(proof.status);
                      return (
                        <span
                          key={proof.rule}
                          className="gr-nums inline-flex items-center gap-1 rounded px-2 py-0.5 text-[13px] font-medium"
                          style={{ backgroundColor: tone.bg, color: tone.color }}
                        >
                          <span>{proof.rule}</span>
                          <span>×{proof.checkedCount}</span>
                        </span>
                      );
                    })}
                  </div>
                  {verificationTrace.musSteps.length > 0 && (
                    <div
                      className="border-t pt-2.5 text-[13px] leading-[1.55]"
                      style={{
                        borderColor: 'var(--gr-border)',
                        color: 'var(--gr-ink-2)',
                      }}
                    >
                      {verificationTrace.musSteps.join(' → ')}
                    </div>
                  )}
                </div>
              )}

              {/* Toggleable Raw JSON Payload (Auto-expanded in X-Ray mode) */}
              <div className="mt-auto border-t pt-3.5" style={{ borderColor: 'var(--gr-border)' }}>
                {!xray && (
                  <button
                    type="button"
                    onClick={() => setManualJsonOpen((prev) => !prev)}
                    className="inline-flex w-full cursor-pointer items-center justify-between text-[13px] font-medium transition-colors hover:text-[var(--gr-ink-1)]"
                    style={{ color: 'var(--gr-ink-2)' }}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Terminal className="h-4 w-4" />
                      查看步骤明细数据
                    </span>
                    {manualJsonOpen ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </button>
                )}

                {showRawJson && (
                  <div className={cn(!xray && 'mt-2.5')}>
                    <div className="flex items-center justify-between gap-2">
                      <div
                        role="tablist"
                        aria-label="步骤数据视图切换"
                        className="inline-flex items-center gap-1"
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
                              className="cursor-pointer rounded-md px-2.5 py-1 text-[13px] font-medium transition-colors"
                              style={{
                                backgroundColor: active
                                  ? 'var(--bg-elevated)'
                                  : 'transparent',
                                color: active ? 'var(--gr-ink-1)' : 'var(--gr-ink-2)',
                              }}
                            >
                              {tab === 'output'
                                ? xray
                                  ? 'Output'
                                  : '输出结果'
                                : xray
                                  ? 'Input'
                                  : '输入参数'}
                            </button>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        onClick={handleCopyJson}
                        className="inline-flex cursor-pointer items-center gap-1.5 text-[13px] transition-colors hover:text-[var(--gr-ink-1)]"
                        style={{ color: 'var(--gr-ink-2)' }}
                      >
                        {copiedTab === inspectorTab ? (
                          <>
                            <Check
                              className="h-3.5 w-3.5"
                              style={{ color: 'var(--gr-emerald)' }}
                            />
                            已复制
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            复制
                          </>
                        )}
                      </button>
                    </div>

                    <div
                      className="gr-gb-scroll gr-gb-xray-panel mt-2.5 overflow-auto p-3"
                      style={{ maxHeight: 164 }}
                    >
                      <pre
                        className="gr-gb-nums whitespace-pre-wrap break-all text-[13px] leading-[1.55]"
                        style={{ color: 'var(--gr-ink-2)' }}
                      >
                        {formattedJson}
                      </pre>
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          </AnimatePresence>
        </aside>
      </div>
    </section>
  );
}
