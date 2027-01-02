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
  useNodesInitialized,
  useReactFlow,
  useUpdateNodeInternals,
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
  verificationTrace?: VerificationTrace | null;
  xray?: boolean;
  className?: string;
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
        accentColor: 'var(--gb-cyan)',
        badgeBg: 'var(--gb-cyan-soft)',
        badgeBorder: 'color-mix(in oklch, var(--gb-cyan) 36%, transparent)',
      };
    case 'passed':
      return {
        label: '已完成',
        accentColor: 'var(--gb-emerald)',
        badgeBg: 'var(--gb-emerald-soft)',
        badgeBorder: 'color-mix(in oklch, var(--gb-emerald) 30%, transparent)',
      };
    case 'revised':
      return {
        label: '自检修订',
        accentColor: 'var(--gb-amber)',
        badgeBg: 'var(--gb-amber-soft)',
        badgeBorder: 'color-mix(in oklch, var(--gb-amber) 36%, transparent)',
      };
    case 'fallback':
      return {
        label: '已回退',
        accentColor: 'var(--gb-amber)',
        badgeBg: 'var(--gb-amber-soft)',
        badgeBorder: 'color-mix(in oklch, var(--gb-amber) 36%, transparent)',
      };
    case 'blocked':
      return {
        label: '已拦截',
        accentColor: 'var(--gb-crimson)',
        badgeBg: 'var(--gb-crimson-soft)',
        badgeBorder: 'color-mix(in oklch, var(--gb-crimson) 40%, transparent)',
      };
    case 'idle':
    default:
      return {
        label: '待开始',
        accentColor: 'var(--gb-text-muted)',
        badgeBg: 'var(--gb-surface-subtle)',
        badgeBorder: 'var(--gb-border)',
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
        color: 'var(--gb-emerald)',
        bg: 'var(--gb-emerald-soft)',
      };
    case 'relaxed':
      return {
        label: '已放宽',
        color: 'var(--gb-amber)',
        bg: 'var(--gb-amber-soft)',
      };
    case 'violated':
      return {
        label: '冲突',
        color: 'var(--gb-crimson)',
        bg: 'var(--gb-crimson-soft)',
      };
    default:
      return {
        label: String(status),
        color: 'var(--gb-text-secondary)',
        bg: 'var(--gb-surface-subtle)',
      };
  }
}

const NODE_POSITIONS: Record<ControlStepKey, { x: number; y: number }> = {
  snapshot_read: { x: 16, y: 20 },
  memory_calibrate: { x: 264, y: 20 },
  llm_draft: { x: 512, y: 20 },
  cpsat_solve: { x: 512, y: 224 },
  critic_arena: { x: 264, y: 224 },
  proposal_stage: { x: 16, y: 224 },
};

const TOPOLOGY_FIT_OPTIONS = {
  padding: 0.28,
  minZoom: 0.45,
  maxZoom: 1.02,
} as const;

const HANDLE_STYLE = {
  width: 7,
  height: 7,
  border: '1.5px solid var(--gb-border-strong)',
  background: 'var(--gb-surface)',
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
  const nodesInitialized = useNodesInitialized();
  const updateNodeInternals = useUpdateNodeInternals();

  useEffect(() => {
    if (IS_JSDOM) return;

    const runFit = (duration: number) => {
      try {
        void fitView({ ...TOPOLOGY_FIT_OPTIONS, duration });
      } catch {
        // Ignore transient unmeasured viewport errors
      }
    };

    for (const stepKey of COGNITIVE_STEP_ORDER) {
      updateNodeInternals(stepKey);
    }

    const rafId = window.requestAnimationFrame(() => runFit(0));
    const settleTimer1 = window.setTimeout(() => runFit(180), 140);
    const settleTimer2 = window.setTimeout(() => runFit(180), 340);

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
        resizeTimer = window.setTimeout(() => runFit(200), 80);
      });
      observer.observe(el);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(settleTimer1);
      window.clearTimeout(settleTimer2);
      if (resizeTimer !== null) {
        window.clearTimeout(resizeTimer);
      }
      observer?.disconnect();
    };
  }, [containerRef, fitTrigger, fitView, nodesInitialized, updateNodeInternals, xray]);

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
        backgroundColor: 'var(--gb-surface)',
        borderColor: 'var(--gb-border-strong)',
      }}
      role="group"
      aria-label="画布缩放控制"
    >
      <button
        type="button"
        onClick={() => {
          if (!IS_JSDOM) void zoomOut({ duration: 160 });
        }}
        className="inline-flex h-7 w-7 cursor-pointer items-center justify-center transition-colors hover:bg-[var(--gb-surface-hover)]"
        style={{
          color: 'var(--gb-text-secondary)',
          borderRight: '1px solid var(--gb-border)',
        }}
        aria-label="缩小"
        title="缩小"
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => {
          if (!IS_JSDOM) void zoomIn({ duration: 160 });
        }}
        className="inline-flex h-7 w-7 cursor-pointer items-center justify-center transition-colors hover:bg-[var(--gb-surface-hover)]"
        style={{
          color: 'var(--gb-text-secondary)',
          borderRight: '1px solid var(--gb-border)',
        }}
        aria-label="放大"
        title="放大"
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={handleFit}
        className="inline-flex h-7 cursor-pointer items-center gap-1 px-2.5 text-[11px] font-medium transition-colors hover:bg-[var(--gb-surface-hover)]"
        style={{ color: 'var(--gb-text-secondary)' }}
        title="居中显示全部节点"
      >
        <Maximize2 className="h-3 w-3" />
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
        'relative w-[208px] rounded-[10px] transition-colors duration-150',
        isRunning && 'gb-pulse-ring',
      )}
      style={{
        backgroundColor: 'var(--gb-surface)',
        border: data.isSelected
          ? `1.5px solid ${meta.accentColor}`
          : '1px solid var(--gb-border-strong)',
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
            style={{ ...HANDLE_STYLE, left: '26%', borderColor: 'var(--gb-amber)' }}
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
            style={{ ...HANDLE_STYLE, left: '64%', borderColor: 'var(--gb-amber)' }}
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
        className="w-full cursor-pointer rounded-[10px] px-3.5 py-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--gb-cyan)]"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <Icon className="h-4 w-4 shrink-0 text-[var(--gb-text-secondary)]" />
            <span
              className="gb-nums text-[11px] font-medium"
              style={{ color: 'var(--gb-text-muted)' }}
            >
              0{data.order}
            </span>
          </div>

          <span
            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium"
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

        <div className="mt-2">
          <div
            className="truncate text-[13px] font-semibold tracking-tight"
            style={{ color: 'var(--gb-text)' }}
          >
            {data.label}
          </div>
          <div
            className="mt-1 truncate text-[11px]"
            style={{ color: 'var(--gb-text-secondary)' }}
          >
            {data.summary}
          </div>
        </div>

        {data.xray && (
          <div
            className="mt-2.5 flex items-center justify-between gap-2 border-t pt-2"
            style={{ borderColor: 'var(--gb-border)' }}
          >
            <code
              className="gb-nums truncate text-[10px]"
              style={{ color: 'var(--gb-cyan)' }}
            >
              {data.xrayBadge ?? data.stepKey}
            </code>
            <span
              className="gb-nums shrink-0 text-[10px] font-medium"
              style={{ color: 'var(--gb-text-muted)' }}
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
    ? 'var(--gb-cyan)'
    : isCompleted
      ? 'color-mix(in oklch, var(--gb-emerald) 68%, var(--gb-border-strong))'
      : 'var(--gb-border-strong)';

  return (
    <g>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke: strokeColor,
          strokeWidth: isActive ? 2 : isCompleted ? 1.6 : 1.25,
          strokeDasharray: isActive ? '5 4' : undefined,
          opacity: isActive || isCompleted ? 0.92 : 0.5,
        }}
      />
      {!IS_JSDOM && (isActive || isCompleted) && (
        <circle
          r={isActive ? 3 : 2.2}
          fill={isActive ? 'var(--gb-cyan)' : 'var(--gb-emerald)'}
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

  const pillLabel = data?.label ?? '红蓝自检 → 重排修订';

  return (
    <g>
      <path
        d={edgePath}
        fill="none"
        stroke="var(--gb-amber)"
        strokeWidth={isHot ? 7 : isLit ? 5 : 2.5}
        strokeOpacity={isLit ? 0.16 : 0.06}
        className={isLit && !IS_JSDOM ? 'gb-amber-halo-pulse' : undefined}
      />

      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke: isLit ? 'var(--gb-amber)' : 'var(--gb-border-strong)',
          strokeWidth: isHot ? 2.2 : hasTriggered ? 1.8 : 1.25,
          strokeDasharray: '6 4',
          opacity: isHot ? 0.96 : hasTriggered ? 0.88 : 0.45,
        }}
        className={isLit && !IS_JSDOM ? 'gb-dash-animated' : undefined}
      />

      {!IS_JSDOM && isLit && (
        <circle r={isHot ? 3.4 : 2.6} fill="var(--gb-amber)">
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
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10.5px] font-medium"
            style={{
              backgroundColor: 'var(--gb-surface)',
              border: isLit
                ? '1px solid color-mix(in oklch, var(--gb-amber) 48%, var(--gb-border))'
                : '1px solid var(--gb-border-strong)',
              color: isLit ? 'var(--gb-amber)' : 'var(--gb-text-muted)',
              boxShadow: 'var(--gb-shadow-edge-label)',
            }}
          >
            <RotateCcw className="h-3 w-3" />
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
  verificationTrace?: VerificationTrace | null,
): string {
  switch (stepKey) {
    case 'snapshot_read': {
      const locked = node.detail.completedLockedTasks;
      return typeof locked === 'number'
        ? `已锁定 ${locked} 项已完成任务`
        : node.subtitle;
    }
    case 'memory_calibrate': {
      if (state.memoryRecall) {
        return `参考 ${state.memoryRecall.items.length} 条近期习惯校准`;
      }
      return node.subtitle;
    }
    case 'llm_draft': {
      const tasks = node.detail.draftTasks;
      return typeof tasks === 'number' ? `已拟定 ${tasks} 项任务排程` : node.subtitle;
    }
    case 'cpsat_solve': {
      if (state.solverTelemetry) {
        if (state.solverTelemetry.solverStatus === 'INFEASIBLE') {
          return '检测到时间或依赖冲突';
        }
        return `生成 ${state.solverTelemetry.variantsCount} 套可行方案`;
      }
      return node.subtitle;
    }
    case 'critic_arena': {
      const scores = verificationTrace?.scoreProgression;
      if (scores && scores.length > 0 && !state.isReplaying) {
        const finalScore = scores[scores.length - 1];
        return scores.length > 1
          ? `自检后提升至 ${finalScore} 分`
          : `快检评估 ${finalScore} 分`;
      }
      if (state.latestCritic) {
        return state.latestCritic.status === 'approve'
          ? `复验通过，综合 ${state.latestCritic.overallScore} 分`
          : `第 ${state.latestCritic.round} 轮检出 ${state.latestCritic.findings.length} 项待修补`;
      }
      return node.subtitle;
    }
    case 'proposal_stage': {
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
  verificationTrace?: VerificationTrace | null,
): string {
  switch (stepKey) {
    case 'cpsat_solve': {
      const proofCount = verificationTrace?.constraintProofs.length ?? 0;
      return proofCount > 0 ? `cpsat_solve · ${proofCount} proofs` : 'cpsat_solve';
    }
    case 'critic_arena': {
      const rounds = verificationTrace?.roundsRun;
      return rounds ? `critic_arena · ${rounds}r` : 'critic_arena';
    }
    case 'proposal_stage': {
      const steps = verificationTrace?.musSteps.length ?? 0;
      return steps > 0 ? `proposal_stage · ${steps} steps` : 'proposal_stage';
    }
    case 'snapshot_read':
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
  verificationTrace?: VerificationTrace | null,
): string[] {
  switch (stepKey) {
    case 'snapshot_read': {
      const bullets: string[] = ['读取目标当前阶段与任务清单，避免基于过期版本做排程。'];
      if (typeof node.detail.completedLockedTasks === 'number') {
        bullets.push(`已锁定 ${node.detail.completedLockedTasks} 项已完成任务，后续不会改动或删除。`);
      }
      return bullets;
    }
    case 'memory_calibrate': {
      if (state.memoryRecall && state.memoryRecall.items.length > 0) {
        return state.memoryRecall.items.map((item) => item.content);
      }
      return ['结合你过往的实际耗时与专注时段，修正过于乐观的排程预估。'];
    }
    case 'llm_draft': {
      const bullets: string[] = ['根据优先级、目标周期和历史习惯拟定初步任务拆分。'];
      if (Array.isArray(node.detail.appliedFixes)) {
        for (const fix of node.detail.appliedFixes) {
          if (typeof fix === 'string') bullets.push(`修订动作：${fix}`);
        }
      }
      return bullets;
    }
    case 'cpsat_solve': {
      const bullets: string[] = ['核验每周可用时长、单日上限及任务先后依赖，筛除超载方案。'];
      if (typeof node.detail.w2PeakLoadPct === 'string') {
        bullets.push(`修订后峰值周负载回落至 ${node.detail.w2PeakLoadPct}，满足日常专注节奏。`);
      }
      if (state.solverTelemetry) {
        bullets.push(`已输出 ${state.solverTelemetry.variantsCount} 套不同节奏的可行候选方案。`);
      }
      return bullets;
    }
    case 'critic_arena': {
      const scores = verificationTrace?.scoreProgression;
      if (scores && scores.length > 0 && !state.isReplaying) {
        return [
          `共执行 ${verificationTrace.roundsRun} 轮对抗自检，质量评分轨迹：${scores.join(' → ')} 分。`,
          `检出并自动修补 ${verificationTrace.challengerFindings.length} 项排程隐患。`,
        ];
      }
      if (state.latestCritic) {
        return [
          `当前第 ${state.latestCritic.round} 轮自检得分 ${state.latestCritic.overallScore} 分（通过线 ${state.latestCritic.passScore} 分）。`,
          state.latestCritic.status === 'approve'
            ? '所有高风险项均已修补并复验通过。'
            : `发现 ${state.latestCritic.findings.length} 项待优化风险，已退回重排。`,
        ];
      }
      return ['从容量超载、依赖缓冲与单日上限等角度对排程进行自检。'];
    }
    case 'proposal_stage': {
      if (state.guardrails) {
        const passed = state.guardrails.checks.filter((c) => c.status === 'pass').length;
        return [
          `全部 ${passed}/${state.guardrails.checks.length} 项安全规则通过检查。`,
          '变更仅暂存为待确认提案，需你亲自确认后才会写入计划。',
        ];
      }
      return ['汇总全部调整项并生成可审查、可回退的待确认变更。'];
    }
    default:
      return [node.subtitle];
  }
}

export function CognitiveTopologyCanvas({
  state,
  selectedStepKey,
  onSelectStep,
  verificationTrace,
  xray = false,
  className,
}: CognitiveTopologyCanvasProps) {
  const [internalSelected, setInternalSelected] = useState<ControlStepKey>('critic_arena');
  const [inspectorTab, setInspectorTab] = useState<'output' | 'input'>('output');
  const [manualJsonOpen, setManualJsonOpen] = useState<boolean>(false);
  const [copiedTab, setCopiedTab] = useState<'input' | 'output' | null>(null);
  const [fitTrigger, setFitTrigger] = useState(0);
  const canvasContainerRef = useRef<HTMLDivElement>(null);

  const activeSelection: ControlStepKey = selectedStepKey ?? internalSelected;
  const showRawJson = xray || manualJsonOpen;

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
      return {
        id: stepKey,
        type: 'cognitiveStage',
        position: NODE_POSITIONS[stepKey],
        initialWidth: 208,
        initialHeight: xray ? 136 : 104,
        draggable: false,
        selectable: true,
        selected: activeSelection === stepKey,
        data: {
          stepKey,
          order: node.order,
          label: node.label,
          summary: getHumanSummaryForNode(stepKey, node, state, verificationTrace),
          status: node.status,
          durationMs: node.durationMs,
          revisionCount: node.revisionCount,
          xray,
          xrayBadge: getXrayBadgeForNode(stepKey, verificationTrace),
          isSelected: activeSelection === stepKey,
          onSelect: handleSelectStep,
        },
      };
    });
  }, [activeSelection, handleSelectStep, state, verificationTrace, xray]);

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
          width: 14,
          height: 14,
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
        width: 14,
        height: 14,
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
        label: '红蓝自检 → 重排修订',
      },
    };

    return [...forwardEdges, feedbackEdge];
  }, [state.nodes, state.revisionLoops]);

  const humanBullets = useMemo(
    () => getInspectorHumanBullets(activeSelection, selectedNode, state, verificationTrace),
    [activeSelection, selectedNode, state, verificationTrace],
  );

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
    <section aria-label="推演过程拓扑" className={cn('space-y-4', className)}>
      {/* Minimal Flat Section Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <GitBranch className="h-4 w-4 shrink-0 text-[var(--gb-text-secondary)]" />
          <h3
            className="text-sm font-semibold tracking-tight"
            style={{ color: 'var(--gb-text)' }}
          >
            排程推演步骤
          </h3>
          <span className="text-xs" style={{ color: 'var(--gb-text-muted)' }}>
            点击任意步骤查看细节
          </span>
        </div>

        <div
          className="flex flex-wrap items-center gap-3 text-xs"
          style={{ color: 'var(--gb-text-secondary)' }}
        >
          <span className="gb-nums">
            已完成 {completedNodesCount}/{COGNITIVE_STEP_ORDER.length} 步
          </span>
          {state.revisionLoops > 0 && (
            <span style={{ color: 'var(--gb-amber)' }}>
              自检修订 {state.revisionLoops} 轮
            </span>
          )}
          {xray && (
            <span className="gb-nums" style={{ color: 'var(--gb-cyan)' }}>
              总耗时 {state.totalDurationMs}ms
            </span>
          )}
        </div>
      </div>

      {/* Unified Single-Frame Split: ReactFlow Canvas + Flat Side/Inline Inspector */}
      <div
        className="gb-split-topology overflow-hidden rounded-xl border"
        style={{
          borderColor: 'var(--gb-border)',
          backgroundColor: 'var(--gb-surface)',
        }}
      >
        {/* Left: ReactFlow Canvas + Dedicated Bottom-Left Controls Footer */}
        <div className="flex min-w-0 flex-col">
          <ReactFlowProvider>
            <div
              ref={canvasContainerRef}
              className="gb-canvas-backdrop relative w-full overflow-hidden"
              style={{ height: 416 }}
            >
              <ReactFlow
                nodes={nodes}
                edges={edges}
                nodeTypes={NODE_TYPES}
                edgeTypes={EDGE_TYPES}
                fitView
                fitViewOptions={TOPOLOGY_FIT_OPTIONS}
                minZoom={0.45}
                maxZoom={1.35}
                nodesDraggable={false}
                nodesConnectable={false}
                elementsSelectable
                elevateEdgesOnSelect={false}
                panOnDrag
                zoomOnScroll={false}
                onInit={(instance) => {
                  if (!IS_JSDOM) {
                    window.requestAnimationFrame(() => {
                      void instance.fitView({ ...TOPOLOGY_FIT_OPTIONS, duration: 0 });
                    });
                  }
                }}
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
                  gap={22}
                  size={1}
                  color="var(--gb-grid-dot)"
                />
              </ReactFlow>
            </div>

            {/* Dedicated Bottom Bar: Zoom Controls Cleanly Anchored Bottom-Left (Zero Overlap) */}
            <div
              className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-2.5 text-[11px]"
              style={{
                backgroundColor: 'var(--gb-surface)',
                borderColor: 'var(--gb-border)',
                color: 'var(--gb-text-muted)',
              }}
            >
              <TopologyBottomLeftControls
                onRecenter={() => setFitTrigger((prev) => prev + 1)}
              />

              <div className="flex flex-wrap items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: 'var(--gb-cyan)' }}
                  />
                  推演进行
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: 'var(--gb-amber)' }}
                  />
                  自检修订
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: 'var(--gb-emerald)' }}
                  />
                  校验通过
                </span>
              </div>
            </div>
          </ReactFlowProvider>
        </div>

        {/* Right / Bottom Inline Inspector (1px hairline separation, zero nested box frames) */}
        <aside
          aria-label="节点遥测透视器"
          data-testid="topology-node-inspector"
          className="gb-split-topology-aside flex min-w-0 flex-col p-5"
          style={{
            backgroundColor: 'var(--gb-surface)',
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
                  <SelectedIcon className="h-4 w-4 shrink-0 text-[var(--gb-text-secondary)]" />
                  <div className="min-w-0">
                    <div
                      className="truncate text-sm font-semibold tracking-tight"
                      style={{ color: 'var(--gb-text)' }}
                    >
                      0{selectedNode.order} · {selectedNode.label}
                    </div>
                    {xray && (
                      <div className="mt-0.5 flex items-center gap-2 text-[11px]">
                        <code className="gb-nums" style={{ color: 'var(--gb-cyan)' }}>
                          {selectedNode.stepKey}
                        </code>
                        {typeof selectedNode.durationMs === 'number' && (
                          <span className="gb-nums" style={{ color: 'var(--gb-text-muted)' }}>
                            {selectedNode.durationMs}ms
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <span
                  className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium"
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
              <ul className="space-y-2 text-xs leading-relaxed" style={{ color: 'var(--gb-text-secondary)' }}>
                {humanBullets.map((line, index) => (
                  <li key={`${selectedNode.stepKey}-bullet-${index}`} className="flex items-start gap-2">
                    <span
                      className="mt-1.5 h-1 w-1 shrink-0 rounded-full"
                      style={{ backgroundColor: 'var(--gb-text-muted)' }}
                    />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>

              {/* X-Ray Constraint Proofs & MUS Steps Blueprint */}
              {xray && verificationTrace && (
                <div className="gb-xray-panel space-y-2.5 p-3 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span style={{ color: 'var(--gb-cyan)' }}>约束校验轨迹</span>
                    <span style={{ color: 'var(--gb-text-muted)' }}>
                      {verificationTrace.constraintProofs.length} 条规则
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {verificationTrace.constraintProofs.map((proof) => {
                      const tone = formatProofStatus(proof.status);
                      return (
                        <span
                          key={proof.rule}
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px]"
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
                      className="border-t pt-2 text-[10.5px] leading-relaxed"
                      style={{
                        borderColor: 'var(--gb-border)',
                        color: 'var(--gb-text-secondary)',
                      }}
                    >
                      {verificationTrace.musSteps.join(' → ')}
                    </div>
                  )}
                </div>
              )}

              {/* Toggleable Raw JSON Payload (Auto-expanded in X-Ray mode) */}
              <div className="mt-auto border-t pt-3" style={{ borderColor: 'var(--gb-border)' }}>
                {!xray && (
                  <button
                    type="button"
                    onClick={() => setManualJsonOpen((prev) => !prev)}
                    className="inline-flex w-full cursor-pointer items-center justify-between text-xs font-medium transition-colors hover:text-[var(--gb-text)]"
                    style={{ color: 'var(--gb-text-muted)' }}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Terminal className="h-3.5 w-3.5" />
                      查看原始输入输出
                    </span>
                    {manualJsonOpen ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                )}

                {showRawJson && (
                  <div className={cn(!xray && 'mt-2.5')}>
                    <div className="flex items-center justify-between gap-2">
                      <div
                        role="tablist"
                        aria-label="原始载荷切换"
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
                              className="gb-nums cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium transition-colors"
                              style={{
                                backgroundColor: active
                                  ? 'var(--gb-surface-elevated)'
                                  : 'transparent',
                                color: active ? 'var(--gb-text)' : 'var(--gb-text-muted)',
                              }}
                            >
                              {tab === 'output' ? 'Output' : 'Input'}
                            </button>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        onClick={handleCopyJson}
                        className="inline-flex cursor-pointer items-center gap-1 text-[11px] transition-colors hover:text-[var(--gb-text)]"
                        style={{ color: 'var(--gb-text-muted)' }}
                      >
                        {copiedTab === inspectorTab ? (
                          <>
                            <Check className="h-3.5 w-3.5" style={{ color: 'var(--gb-emerald)' }} />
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
                      className="gb-scroll gb-xray-panel mt-2 overflow-auto p-2.5"
                      style={{ maxHeight: 152 }}
                    >
                      <pre
                        className="gb-nums whitespace-pre-wrap break-all text-[10.5px] leading-relaxed"
                        style={{ color: 'var(--gb-text-secondary)' }}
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
