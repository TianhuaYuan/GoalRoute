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
  Maximize2,
  Minus,
  Plus,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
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
import type { ControlStepKey, ControlStepStatus } from './types';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const IS_JSDOM =
  typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);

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
    accentColor: 'var(--gb-text-muted)',
    badgeBg: 'var(--gb-surface-subtle)',
    badgeBorder: 'var(--gb-border)',
    ringShadow: 'var(--gb-shadow-card)',
  },
  running: {
    label: '推演中',
    accentColor: 'var(--gb-cyan)',
    badgeBg: 'var(--gb-cyan-soft)',
    badgeBorder: 'color-mix(in oklch, var(--gb-cyan) 48%, transparent)',
    ringShadow: 'var(--gb-shadow-glow-cyan)',
  },
  passed: {
    label: '已通过',
    accentColor: 'var(--gb-emerald)',
    badgeBg: 'var(--gb-emerald-soft)',
    badgeBorder: 'color-mix(in oklch, var(--gb-emerald) 36%, transparent)',
    ringShadow: 'var(--gb-shadow-card)',
  },
  revised: {
    label: '驳回修订',
    accentColor: 'var(--gb-amber)',
    badgeBg: 'var(--gb-amber-soft)',
    badgeBorder: 'color-mix(in oklch, var(--gb-amber) 48%, transparent)',
    ringShadow: 'var(--gb-shadow-glow-amber)',
  },
  fallback: {
    label: '降级回退',
    accentColor: 'var(--gb-amber)',
    badgeBg: 'var(--gb-amber-soft)',
    badgeBorder: 'color-mix(in oklch, var(--gb-amber) 46%, transparent)',
    ringShadow: 'var(--gb-shadow-glow-amber)',
  },
  blocked: {
    label: '已拦截',
    accentColor: 'var(--gb-crimson)',
    badgeBg: 'var(--gb-crimson-soft)',
    badgeBorder: 'color-mix(in oklch, var(--gb-crimson) 52%, transparent)',
    ringShadow: 'var(--gb-shadow-glow-crimson)',
  },
};

const NODE_POSITIONS: Record<ControlStepKey, { x: number; y: number }> = {
  snapshot_read: { x: 16, y: 20 },
  memory_calibrate: { x: 266, y: 20 },
  llm_draft: { x: 516, y: 20 },
  cpsat_solve: { x: 516, y: 232 },
  critic_arena: { x: 266, y: 232 },
  proposal_stage: { x: 16, y: 232 },
};

const HANDLE_STYLE = {
  width: 8,
  height: 8,
  border: '1.5px solid var(--gb-border-strong)',
  background: 'var(--gb-surface-elevated)',
};

function TopologyViewportAutoFit({
  containerRef,
  fitTrigger,
}: {
  containerRef: RefObject<HTMLDivElement | null>;
  fitTrigger: number;
}) {
  const { fitView } = useReactFlow();

  useEffect(() => {
    if (IS_JSDOM) return;

    const runFit = (duration: number) => {
      try {
        void fitView({ padding: 0.22, maxZoom: 1.04, duration });
      } catch {
        // Ignore transient unmeasured viewport errors
      }
    };

    const rafId = window.requestAnimationFrame(() => runFit(0));
    const settleTimer = window.setTimeout(() => runFit(260), 110);

    let resizeTimer: number | null = null;
    let lastW = 0;
    let lastH = 0;
    let observer: ResizeObserver | null = null;
    const el = containerRef.current;

    if (el && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect;
        if (!rect || rect.width < 40 || rect.height < 40) return;
        if (Math.abs(rect.width - lastW) < 4 && Math.abs(rect.height - lastH) < 4) {
          return;
        }
        lastW = rect.width;
        lastH = rect.height;
        if (resizeTimer !== null) {
          window.clearTimeout(resizeTimer);
        }
        resizeTimer = window.setTimeout(() => runFit(280), 90);
      });
      observer.observe(el);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(settleTimer);
      if (resizeTimer !== null) {
        window.clearTimeout(resizeTimer);
      }
      observer?.disconnect();
    };
  }, [containerRef, fitTrigger, fitView]);

  return null;
}

function TopologyLegendControls({ onRecenter }: { onRecenter: () => void }) {
  const { zoomIn, zoomOut, fitView } = useReactFlow();

  const handleFit = useCallback(() => {
    onRecenter();
    if (!IS_JSDOM) {
      try {
        void fitView({ padding: 0.22, maxZoom: 1.04, duration: 260 });
      } catch {
        // Ignore transient viewport errors
      }
    }
  }, [fitView, onRecenter]);

  return (
    <div
      className="inline-flex items-center overflow-hidden rounded-md border"
      style={{
        backgroundColor: 'var(--gb-surface)',
        borderColor: 'var(--gb-border-strong)',
      }}
      role="group"
      aria-label="拓扑画布缩放控制"
    >
      <button
        type="button"
        onClick={() => {
          if (!IS_JSDOM) void zoomOut({ duration: 180 });
        }}
        className="inline-flex cursor-pointer items-center justify-center px-2 py-1 transition-colors hover:opacity-80"
        style={{
          color: 'var(--gb-text-secondary)',
          borderRight: '1px solid var(--gb-border)',
        }}
        aria-label="缩小画布"
        title="缩小画布"
      >
        <Minus className="h-2.5 w-2.5" />
      </button>
      <button
        type="button"
        onClick={() => {
          if (!IS_JSDOM) void zoomIn({ duration: 180 });
        }}
        className="inline-flex cursor-pointer items-center justify-center px-2 py-1 transition-colors hover:opacity-80"
        style={{
          color: 'var(--gb-text-secondary)',
          borderRight: '1px solid var(--gb-border)',
        }}
        aria-label="放大画布"
        title="放大画布"
      >
        <Plus className="h-2.5 w-2.5" />
      </button>
      <button
        type="button"
        onClick={handleFit}
        className="gb-nums inline-flex cursor-pointer items-center gap-1 px-2 py-1 text-[10px] font-medium transition-colors hover:opacity-80"
        style={{ color: 'var(--gb-text-secondary)' }}
        title="自动居中适配拓扑视图"
      >
        <Maximize2 className="h-2.5 w-2.5" />
        居中画布
      </button>
    </div>
  );
}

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
        backgroundColor: 'var(--gb-surface-elevated)',
        border: data.isSelected
          ? `1.5px solid ${meta.accentColor}`
          : data.status === 'passed'
            ? '1px solid color-mix(in oklch, var(--gb-emerald) 32%, var(--gb-border))'
            : '1px solid var(--gb-border-strong)',
        boxShadow: data.isSelected
          ? `0 0 0 2px color-mix(in oklch, ${meta.accentColor} 22%, transparent), ${meta.ringShadow}`
          : meta.ringShadow,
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
              borderColor: 'var(--gb-amber)',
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
              borderColor: 'var(--gb-amber)',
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
        className="w-full cursor-pointer rounded-xl px-3.5 py-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--gb-cyan)]"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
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
              className="gb-nums text-[10px] font-semibold tracking-wider"
              style={{ color: 'var(--gb-text-muted)' }}
            >
              0{data.order}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {data.revisionCount > 0 && (
              <span
                className="gb-nums rounded px-1.5 py-0.5 text-[10px] font-semibold"
                style={{
                  background: 'var(--gb-amber-soft)',
                  color: 'var(--gb-amber)',
                  border: '1px solid color-mix(in oklch, var(--gb-amber) 40%, transparent)',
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
            style={{ color: 'var(--gb-text)' }}
          >
            {data.label}
          </div>
          <div
            className="mt-0.5 truncate text-[10px]"
            style={{ color: 'var(--gb-text-muted)' }}
          >
            {data.subtitle}
          </div>
        </div>

        <div
          className="mt-2.5 flex items-center justify-between gap-2 border-t pt-2"
          style={{ borderColor: 'var(--gb-border)' }}
        >
          <span
            className="gb-nums truncate text-[10px]"
            style={{ color: 'var(--gb-text-secondary)' }}
          >
            {data.metricBadge ?? data.stepKey}
          </span>
          {typeof data.durationMs === 'number' ? (
            <span
              className="gb-nums shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold"
              style={{
                background: 'var(--gb-surface-subtle)',
                border: '1px solid var(--gb-border)',
                color:
                  data.status === 'passed'
                    ? 'var(--gb-emerald)'
                    : 'var(--gb-text-secondary)',
              }}
            >
              {data.durationMs}ms
            </span>
          ) : (
            <span
              className="gb-nums shrink-0 text-[10px]"
              style={{ color: 'var(--gb-text-muted)' }}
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
    ? 'var(--gb-cyan)'
    : isCompleted
      ? 'color-mix(in oklch, var(--gb-emerald) 72%, var(--gb-cyan))'
      : 'var(--gb-border-strong)';

  return (
    <g>
      {/* Quiet precision base rail */}
      <path
        d={edgePath}
        fill="none"
        stroke={strokeColor}
        strokeWidth={isActive ? 4.5 : 3}
        strokeOpacity={isActive ? 0.2 : isCompleted ? 0.14 : 0.1}
      />
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke: strokeColor,
          strokeWidth: isActive ? 2.3 : isCompleted ? 1.85 : 1.35,
          strokeDasharray: isActive ? '6 4' : undefined,
          opacity: isActive || isCompleted ? 0.96 : 0.48,
        }}
      />
      {!IS_JSDOM && (isActive || isCompleted) && (
        <circle
          r={isActive ? 3.5 : 2.3}
          fill={isActive ? 'var(--gb-cyan)' : 'var(--gb-emerald)'}
          style={{
            filter: isActive
              ? 'drop-shadow(0 0 6px var(--gb-cyan))'
              : 'drop-shadow(0 0 3px var(--gb-emerald))',
          }}
        >
          <animateMotion
            dur={isActive ? '1.05s' : '2.7s'}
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
  const gradId = `gb-amber-beam-${id}`;

  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    curvature: 0.42,
  });

  const pillLabel = data?.label ?? `Rev #${Math.max(1, data?.revisionCount ?? 1)} 驳回重排`;

  return (
    <g>
      <defs>
        <linearGradient
          id={gradId}
          gradientUnits="userSpaceOnUse"
          x1={sourceX}
          y1={sourceY}
          x2={targetX}
          y2={targetY}
        >
          <stop offset="0%" stopColor="var(--gb-amber)" stopOpacity="0.95" />
          <stop offset="52%" stopColor="var(--gb-amber)" stopOpacity="1" />
          <stop offset="100%" stopColor="var(--gb-cyan)" stopOpacity="0.9" />
        </linearGradient>
      </defs>

      {/* Quiet base rail + luminous amber halo pulse */}
      <path
        d={edgePath}
        fill="none"
        stroke="var(--gb-amber)"
        strokeWidth={isHot ? 9.5 : isLit ? 6.5 : 3}
        strokeOpacity={isLit ? 0.18 : 0.08}
        className={isLit && !IS_JSDOM ? 'gb-amber-halo-pulse' : undefined}
      />

      {isLit && (
        <path
          d={edgePath}
          fill="none"
          stroke="var(--gb-amber)"
          strokeWidth={isHot ? 4.2 : 3.2}
          strokeOpacity={isHot ? 0.34 : 0.18}
        />
      )}

      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke: isLit ? `url(#${gradId})` : 'var(--gb-border-strong)',
          strokeWidth: isHot ? 2.6 : hasTriggered ? 2.1 : 1.35,
          strokeDasharray: '7 4',
          opacity: isHot ? 1 : hasTriggered ? 0.92 : 0.42,
        }}
        className={isLit && !IS_JSDOM ? 'gb-dash-animated' : undefined}
      />

      {/* Concentric ring anchor nodes on critic_arena -> llm_draft feedback ports */}
      {isLit && (
        <>
          <circle
            cx={sourceX}
            cy={sourceY}
            r={6}
            fill="none"
            stroke="var(--gb-amber)"
            strokeWidth={1.25}
            strokeOpacity={0.45}
          />
          <circle cx={sourceX} cy={sourceY} r={2.8} fill="var(--gb-amber)" />
          <circle
            cx={targetX}
            cy={targetY}
            r={6}
            fill="none"
            stroke="var(--gb-amber)"
            strokeWidth={1.25}
            strokeOpacity={0.45}
          />
          <circle cx={targetX} cy={targetY} r={2.8} fill="var(--gb-amber)" />
        </>
      )}

      {/* Multi-particle animated amber flow */}
      {!IS_JSDOM && isLit && (
        <>
          <circle
            r={isHot ? 4.2 : 3.1}
            fill="var(--gb-amber)"
            style={{ filter: 'drop-shadow(0 0 6px var(--gb-amber))' }}
          >
            <animateMotion
              dur={isHot ? '1.05s' : '2.0s'}
              repeatCount="indefinite"
              path={edgePath}
            />
          </circle>
          <circle
            r={isHot ? 3 : 2.2}
            fill="var(--gb-amber)"
            opacity={0.82}
            style={{ filter: 'drop-shadow(0 0 4px var(--gb-amber))' }}
          >
            <animateMotion
              dur={isHot ? '1.05s' : '2.0s'}
              begin={isHot ? '0.35s' : '0.66s'}
              repeatCount="indefinite"
              path={edgePath}
            />
          </circle>
          <circle
            r={isHot ? 2.1 : 1.6}
            fill="var(--gb-cyan)"
            opacity={0.75}
            style={{ filter: 'drop-shadow(0 0 4px var(--gb-amber))' }}
          >
            <animateMotion
              dur={isHot ? '1.05s' : '2.0s'}
              begin={isHot ? '0.7s' : '1.33s'}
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
              'gb-nums inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10.5px] font-semibold tracking-tight transition-all',
              isHot && 'scale-105',
            )}
            style={{
              backgroundColor: 'var(--gb-surface-elevated)',
              border: isLit
                ? '1.5px solid var(--gb-amber)'
                : '1px solid var(--gb-border-strong)',
              color: isLit ? 'var(--gb-amber)' : 'var(--gb-text-muted)',
              boxShadow: isHot
                ? 'var(--gb-shadow-edge-label-hot)'
                : 'var(--gb-shadow-edge-label)',
            }}
          >
            <RotateCcw className={cn('h-2.5 w-2.5', isHot && 'animate-spin')} />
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
  const [fitTrigger, setFitTrigger] = useState(0);
  const canvasContainerRef = useRef<HTMLDivElement>(null);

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
          width: 15,
          height: 15,
          color: active
            ? 'var(--gb-cyan)'
            : completed
              ? 'var(--gb-emerald)'
              : 'var(--gb-text-muted)',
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
        color:
          feedbackActive || state.revisionLoops > 0
            ? 'var(--gb-amber)'
            : 'var(--gb-text-muted)',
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
        <div className="flex min-w-0 items-center gap-2.5">
          <div
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border"
            style={{
              background: 'var(--gb-cyan-soft)',
              borderColor: 'color-mix(in oklch, var(--gb-cyan) 42%, transparent)',
              color: 'var(--gb-cyan)',
            }}
          >
            <GitBranch className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3
                className="truncate text-sm font-semibold tracking-tight sm:text-[15px]"
                style={{ color: 'var(--gb-text)' }}
              >
                实时认知控制环拓扑 · Live Cognitive DAG
              </h3>
              <span
                className="gb-nums inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider"
                style={{
                  background: state.isReplaying
                    ? 'var(--gb-cyan-soft)'
                    : 'var(--gb-emerald-soft)',
                  border: state.isReplaying
                    ? '1px solid color-mix(in oklch, var(--gb-cyan) 48%, transparent)'
                    : '1px solid color-mix(in oklch, var(--gb-emerald) 40%, transparent)',
                  color: state.isReplaying ? 'var(--gb-cyan)' : 'var(--gb-emerald)',
                }}
              >
                <span
                  className={cn(
                    'h-1.5 w-1.5 rounded-full',
                    state.isReplaying && 'animate-pulse',
                  )}
                  style={{
                    backgroundColor: state.isReplaying
                      ? 'var(--gb-cyan)'
                      : 'var(--gb-emerald)',
                  }}
                />
                {state.isReplaying ? 'LIVE STREAM' : 'CLOSED LOOP'}
              </span>
            </div>
            <p
              className="mt-0.5 text-[11px]"
              style={{ color: 'var(--gb-text-muted)' }}
            >
              点击任意认知节点透视 Input / Output 遥测载荷 · 琥珀回流弧指示红蓝审稿自我修复闭环
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="gb-nums inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px]"
            style={{
              background: 'var(--gb-surface-subtle)',
              borderColor: 'var(--gb-border)',
              color: 'var(--gb-text-secondary)',
            }}
          >
            <CheckCircle2
              className="h-3.5 w-3.5"
              style={{ color: 'var(--gb-emerald)' }}
            />
            <span>
              节点 {completedNodesCount}/{COGNITIVE_STEP_ORDER.length}
            </span>
          </div>

          <div
            className="gb-nums inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px]"
            style={{
              background:
                state.revisionLoops > 0
                  ? 'var(--gb-amber-soft)'
                  : 'var(--gb-surface-subtle)',
              borderColor:
                state.revisionLoops > 0
                  ? 'color-mix(in oklch, var(--gb-amber) 45%, transparent)'
                  : 'var(--gb-border)',
              color:
                state.revisionLoops > 0
                  ? 'var(--gb-amber)'
                  : 'var(--gb-text-secondary)',
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>自检回环 {state.revisionLoops} 次</span>
          </div>

          <div
            className="gb-nums inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px]"
            style={{
              background: 'var(--gb-surface-subtle)',
              borderColor: 'var(--gb-border)',
              color: 'var(--gb-text-secondary)',
            }}
          >
            <Clock3
              className="h-3.5 w-3.5"
              style={{ color: 'var(--gb-cyan)' }}
            />
            <span>总耗时 {state.totalDurationMs}ms</span>
          </div>
        </div>
      </div>

      {/* Main Split: ReactFlow Canvas + Node Telemetry Inspector */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Left: @xyflow/react 13 Topology Viewport + Zero-Overlap Legend & Controls Footer */}
        <div className="xl:col-span-8">
          <ReactFlowProvider>
            <div
              className="gb-canvas-backdrop flex flex-col overflow-hidden rounded-xl border"
              style={{
                borderColor: 'var(--gb-border)',
              }}
            >
            <div ref={canvasContainerRef} className="relative w-full" style={{ height: 392 }}>
              <ReactFlow
                nodes={nodes}
                edges={edges}
                nodeTypes={NODE_TYPES}
                edgeTypes={EDGE_TYPES}
                fitView
                fitViewOptions={{ padding: 0.22, maxZoom: 1.04 }}
                minZoom={0.5}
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
                <TopologyViewportAutoFit
                  containerRef={canvasContainerRef}
                  fitTrigger={fitTrigger}
                />
                <Background
                  variant={BackgroundVariant.Dots}
                  gap={18}
                  size={1.2}
                  color="var(--gb-grid-dot)"
                />
              </ReactFlow>
            </div>

            {/* Slim Unobstructed Legend + Zoom/Center Bar (outside ReactFlow viewport — zero node overlap) */}
            <div
              className="flex flex-wrap items-center justify-between gap-2 border-t px-3.5 py-2 text-[10.5px]"
              style={{
                background: 'var(--gb-surface-subtle)',
                borderColor: 'var(--gb-border)',
                color: 'var(--gb-text-secondary)',
              }}
            >
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: 'var(--gb-cyan)' }}
                  />
                  推演流光
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: 'var(--gb-amber)' }}
                  />
                  Critic 驳回回流
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: 'var(--gb-emerald)' }}
                  />
                  通过锁定
                </span>
              </div>

              <div className="flex items-center gap-2.5">
                <TopologyLegendControls
                  onRecenter={() => setFitTrigger((prev) => prev + 1)}
                />
                <span
                  className="gb-nums hidden text-[10px] 2xl:inline"
                  style={{ color: 'var(--gb-text-muted)' }}
                >
                  AG-UI 6-Event Control Loop
                </span>
              </div>
            </div>
            </div>
          </ReactFlowProvider>
        </div>

        {/* Right: High-Density Node Telemetry Inspector */}
        <aside
          aria-label="节点遥测透视器"
          data-testid="topology-node-inspector"
          className="flex flex-col justify-between rounded-xl border p-3.5 xl:col-span-4"
          style={{
            background: 'var(--gb-surface-subtle)',
            borderColor: 'var(--gb-border)',
            minHeight: 422,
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
                <div className="flex min-w-0 items-center gap-2.5">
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
                      style={{ color: 'var(--gb-text)' }}
                    >
                      节点遥测 · {selectedNode.label}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5">
                      <code
                        className="gb-nums rounded border px-1.5 py-0.5 text-[10px] font-medium"
                        style={{
                          background: 'var(--gb-surface-elevated)',
                          borderColor: 'var(--gb-border)',
                          color: 'var(--gb-cyan)',
                        }}
                      >
                        {selectedNode.stepKey}
                      </code>
                      <span
                        className="gb-nums text-[10px]"
                        style={{ color: 'var(--gb-text-muted)' }}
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
                    background: 'var(--gb-surface)',
                    borderColor: 'var(--gb-border)',
                  }}
                >
                  <div
                    className="text-[9px] font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--gb-text-muted)' }}
                  >
                    耗时
                  </div>
                  <div
                    className="gb-nums mt-0.5 text-xs font-semibold"
                    style={{ color: 'var(--gb-text)' }}
                  >
                    {typeof selectedNode.durationMs === 'number'
                      ? `${selectedNode.durationMs}ms`
                      : '待执行'}
                  </div>
                </div>

                <div
                  className="rounded-lg border px-2.5 py-1.5"
                  style={{
                    background: 'var(--gb-surface)',
                    borderColor: 'var(--gb-border)',
                  }}
                >
                  <div
                    className="text-[9px] font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--gb-text-muted)' }}
                  >
                    修订轮次
                  </div>
                  <div
                    className="gb-nums mt-0.5 text-xs font-semibold"
                    style={{
                      color:
                        selectedNode.revisionCount > 0
                          ? 'var(--gb-amber)'
                          : 'var(--gb-text)',
                    }}
                  >
                    Rev #{selectedNode.revisionCount}
                  </div>
                </div>

                <div
                  className="rounded-lg border px-2.5 py-1.5"
                  style={{
                    background: 'var(--gb-surface)',
                    borderColor: 'var(--gb-border)',
                  }}
                >
                  <div
                    className="text-[9px] font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--gb-text-muted)' }}
                  >
                    事件流
                  </div>
                  <div
                    className="gb-nums mt-0.5 text-xs font-semibold"
                    style={{ color: 'var(--gb-cyan)' }}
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
                    background: 'var(--gb-surface)',
                    borderColor:
                      'color-mix(in oklch, var(--gb-violet) 38%, var(--gb-border))',
                  }}
                >
                  <div className="flex items-center justify-between text-[11px] font-medium">
                    <span style={{ color: 'var(--gb-violet)' }}>
                      情景记忆召回 ({state.memoryRecall.items.length} 条)
                    </span>
                    {state.memoryRecall.optimismRatio !== undefined && (
                      <span
                        className="gb-nums font-semibold"
                        style={{ color: 'var(--gb-amber)' }}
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
                        style={{ color: 'var(--gb-text-secondary)' }}
                      >
                        <span
                          className="gb-nums mr-1 text-[10px] font-semibold"
                          style={{ color: 'var(--gb-cyan)' }}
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
                    background: 'var(--gb-surface)',
                    borderColor:
                      'color-mix(in oklch, var(--gb-emerald) 38%, var(--gb-border))',
                  }}
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span
                      className="inline-flex items-center gap-1 font-semibold"
                      style={{ color: 'var(--gb-emerald)' }}
                    >
                      <Activity className="h-3.5 w-3.5" />
                      OR-Tools {state.solverTelemetry.solverStatus}
                    </span>
                    <span
                      className="gb-nums text-[10px]"
                      style={{ color: 'var(--gb-text-secondary)' }}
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
                    background: 'var(--gb-surface)',
                    borderColor:
                      state.latestCritic.status === 'approve'
                        ? 'color-mix(in oklch, var(--gb-emerald) 38%, var(--gb-border))'
                        : 'color-mix(in oklch, var(--gb-amber) 44%, var(--gb-border))',
                  }}
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span
                      className="font-semibold"
                      style={{ color: 'var(--gb-text)' }}
                    >
                      Round {state.latestCritic.round}/{state.latestCritic.maxRounds} 裁判结论
                    </span>
                    <span
                      className="gb-nums font-semibold"
                      style={{
                        color:
                          state.latestCritic.status === 'approve'
                            ? 'var(--gb-emerald)'
                            : 'var(--gb-amber)',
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
                    background: 'var(--gb-surface)',
                    borderColor:
                      'color-mix(in oklch, var(--gb-emerald) 38%, var(--gb-border))',
                  }}
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span
                      className="inline-flex items-center gap-1 font-semibold"
                      style={{ color: 'var(--gb-emerald)' }}
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      确定性护栏 {state.guardrails.overall.toUpperCase()}
                    </span>
                    <span
                      className="gb-nums text-[10px]"
                      style={{ color: 'var(--gb-text-secondary)' }}
                    >
                      {state.guardrails.checks.filter((c) => c.status === 'pass').length}/
                      {state.guardrails.checks.length} PASS (L0-L3)
                    </span>
                  </div>
                </div>
              )}

              {/* Input / Output JSON Tabs */}
              <div className="mt-3 flex min-h-0 flex-1 flex-col">
                <div className="flex items-center justify-between gap-2">
                  <div
                    role="tablist"
                    aria-label="节点载荷视图"
                    className="inline-flex rounded-lg border p-0.5"
                    style={{
                      background: 'var(--gb-surface)',
                      borderColor: 'var(--gb-border)',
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
                          className="gb-nums relative cursor-pointer rounded-md px-2.5 py-1 text-[10px] font-semibold transition-colors"
                          style={{
                            color: active
                              ? 'var(--gb-text)'
                              : 'var(--gb-text-muted)',
                          }}
                        >
                          {active && (
                            <motion.span
                              layoutId="inspector-json-tab-pill"
                              className="absolute inset-0 rounded-md"
                              style={{
                                background: 'var(--gb-surface-elevated)',
                                border: '1px solid var(--gb-border-strong)',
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
                    className="gb-nums inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-medium transition-colors"
                    style={{
                      background: 'var(--gb-surface)',
                      borderColor: 'var(--gb-border-strong)',
                      color: 'var(--gb-text-secondary)',
                    }}
                  >
                    {copiedTab === inspectorTab ? (
                      <>
                        <Check className="h-3 w-3" style={{ color: 'var(--gb-emerald)' }} />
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
                    background: 'var(--gb-code-bg)',
                    borderColor: 'var(--gb-border)',
                    maxHeight: 168,
                  }}
                >
                  <div
                    className="gb-nums mb-1 flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--gb-text-muted)' }}
                  >
                    <Terminal className="h-3 w-3" />
                    {inspectorTab === 'output' ? 'step.output_preview' : 'step.input_preview'}
                  </div>
                  <pre
                    className="gb-nums whitespace-pre-wrap break-all text-[10.5px] leading-relaxed"
                    style={{ color: 'var(--gb-text-secondary)' }}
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
