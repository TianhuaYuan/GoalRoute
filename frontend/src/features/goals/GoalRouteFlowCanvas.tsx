import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Handle,
  MarkerType,
  MiniMap,
  Panel,
  Position,
  ReactFlow,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  ArrowRight,
  Check,
  Cpu,
  Crosshair,
  Flag,
  GitBranch,
  Lock,
  Maximize2,
  MessageSquare,
  Minus,
  Play,
  Plus,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { emitDataMutated } from '../../shared/events/dataBus';
import { readCssToken } from '../../shared/styles/themeTokens';
import type { TaskStatus } from '../../types';
import { addDays, todayISO } from '../../utils/due';
import type {
  V2GoalSummary,
  V2ProposalDiffItem,
  V2ProposalItem,
  V2TaskItem,
} from '../workspace/demoData';

interface GoalRouteFlowCanvasProps {
  goal: V2GoalSummary;
  tasks: V2TaskItem[];
  proposal: V2ProposalItem;
  dark: boolean;
  selectedTaskId: string | null;
  /** 提供时显示「添加第一个任务」；接口构建的任务只能经方案确认写入，故不提供 */
  onAddFirstTask?: () => void;
  onAskAssistant?: () => void;
  /** 是否显示「推演演示」。它只是演示叙事，不对应真实计算 */
  showSimulation?: boolean;
  /** 阶段分组名与是否准点是否取自真实数据；演示构建使用预设叙事文案 */
  labelsFromData?: boolean;
  onSelectTask: (taskId: string) => void;
  onToggleComplete: (taskId: string) => void;
  onRemoveGhostDiff: (diffId: string) => void;
  onConfirmProposal: () => void;
  onRejectProposal: () => void;
}

type FlowDiffMode = 'before' | 'compare' | 'after';

const FOCUS_FIT_VIEW_OPTIONS = {
  padding: { top: 96, right: 64, bottom: 76, left: 64 },
  minZoom: 0.88,
  maxZoom: 0.93,
};

const OVERVIEW_FIT_VIEW_OPTIONS = {
  padding: { top: 84, right: 40, bottom: 72, left: 40 },
  minZoom: 0.55,
  maxZoom: 1.0,
};

/** 分支列：第 5 个及之后的任务与 AI 新增支线共用同一列，按行向下堆叠，避免节点相互遮挡 */
const BRANCH_COLUMN_X = 1130;
const BRANCH_ROW_START_Y = 290;
const BRANCH_ROW_GAP = 172;

const SIMULATION_STEPS = [
  '1/4 读取计划快照与历史执行日志…',
  '2/4 检测受阻节点并分析依赖耗时…',
  '3/4 校验本周可用预算边界…',
  '4/4 生成顺延改道分支与新增建议节点',
];

function formatShortDate(iso: string) {
  return iso.slice(5).replace('-', '/');
}

function defaultGhostDueDate() {
  return addDays(todayISO(), 5);
}

const STATUS_STYLE: Record<
  TaskStatus,
  { label: string; color: string; bg: string; border: string }
> = {
  COMPLETED: {
    label: '已完成',
    color: 'var(--gr-success)',
    bg: 'var(--gr-success-soft)',
    border: 'var(--gr-success-border)',
  },
  IN_PROGRESS: {
    label: '进行中',
    color: 'var(--gr-accent-text)',
    bg: 'var(--gr-accent-soft)',
    border: 'var(--gr-accent-border)',
  },
  BLOCKED: {
    label: '受阻',
    color: 'var(--gr-danger)',
    bg: 'var(--gr-danger-soft)',
    border: 'var(--gr-danger-border)',
  },
  TODO: {
    label: '待推进',
    color: 'var(--gr-text-secondary)',
    bg: 'var(--bg-elevated)',
    border: 'var(--gr-border)',
  },
};

/* ---------------- Custom Studio React Flow Nodes ---------------- */

type StageGroupData = {
  label: string;
  subtitle: string;
  width: number;
  height: number;
  accent?: string;
};

function StageGroupNode({ data }: NodeProps<Node<StageGroupData>>) {
  return (
    <div
      className="pointer-events-none relative rounded-3xl"
      style={{
        width: data.width,
        height: data.height,
        backgroundColor: 'var(--bg-elevated)',
        border: `1px dashed ${data.accent ?? 'var(--gr-border-strong)'}`,
      }}
    >
      <div className="flex items-center justify-between px-4 py-3">
        <span className="text-[13.5px] font-semibold text-[var(--gr-text-secondary)]">
          {data.label}
        </span>
        <span className="gr-v2-mono text-[13px] font-medium text-[var(--gr-text-muted)]">
          {data.subtitle}
        </span>
      </div>
    </div>
  );
}

type RootNodeData = {
  title: string;
  category: string;
  completed: number;
  total: number;
  weeklyPlanned: number;
  weeklyCap: number;
};

function GoalRootNode({ data }: NodeProps<Node<RootNodeData>>) {
  const pct = data.total > 0 ? Math.round((data.completed / data.total) * 100) : 0;
  const r = 19;
  const c = 2 * Math.PI * r;
  return (
    <div
      className="gr-surface-card relative w-[264px] overflow-hidden rounded-[var(--gr-r-card)] p-4"
      style={{ borderColor: 'var(--gr-border-strong)' }}
    >
      <div
        className="absolute inset-x-0 top-0 h-[2px]"
        style={{ background: 'var(--gr-accent)' }}
      />
      <div className="flex items-center justify-between gap-2">
        <span
          className="rounded-full border px-2.5 py-0.5 text-[13px] font-semibold"
          style={{
            backgroundColor: 'var(--gr-accent-soft)',
            borderColor: 'var(--gr-accent-border)',
            color: 'var(--gr-accent-text)',
          }}
        >
          目标起点 · {data.category}
        </span>
        <div className="relative h-12 w-12 shrink-0">
          <svg className="h-12 w-12 -rotate-90" viewBox="0 0 46 46" aria-hidden="true">
            <circle
              cx="23"
              cy="23"
              r={r}
              fill="none"
              stroke="var(--gr-border-strong)"
              strokeWidth="3.5"
            />
            <circle
              cx="23"
              cy="23"
              r={r}
              fill="none"
              stroke="var(--gr-accent)"
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeDasharray={c}
              strokeDashoffset={c * (1 - pct / 100)}
            />
          </svg>
          <span className="gr-v2-mono absolute inset-0 flex items-center justify-center text-[13px] font-semibold text-[var(--gr-text)]">
            {pct}%
          </span>
        </div>
      </div>
      <p className="mt-2.5 text-[15px] font-semibold leading-snug text-[var(--gr-text)]">
        {data.title}
      </p>
      <div className="gr-v2-nums mt-3 flex items-center justify-between text-[13px] text-[var(--gr-text-muted)]">
        <span>
          进度 {data.completed}/{data.total} 项
        </span>
        <span>
          负荷 {data.weeklyPlanned}/{data.weeklyCap}m
        </span>
      </div>
      <Handle
        type="source"
        position={Position.Right}
        className="!h-2.5 !w-2.5 !border-2 !border-[var(--bg-surface)] !bg-[var(--gr-accent)]"
      />
    </div>
  );
}

type TaskNodeData = {
  task: V2TaskItem;
  code: string;
  ghostUpdate?: V2ProposalDiffItem;
  mode: FlowDiffMode;
  selected: boolean;
  onSelect: (id: string) => void;
  onToggleComplete: (id: string) => void;
};

function TaskFlowNode({ data }: NodeProps<Node<TaskNodeData>>) {
  const { task, code, ghostUpdate, mode, selected, onSelect, onToggleComplete } = data;
  const st = STATUS_STYLE[task.status];
  const isCompleted = task.status === 'COMPLETED';
  const isOverdue = task.dueBadge === 'overdue' && !isCompleted;
  const showDiff = Boolean(ghostUpdate && mode !== 'before');
  const progressPct = Math.min(
    100,
    Math.round((task.actualMinutes / Math.max(1, task.plannedMinutes)) * 100),
  );

  return (
    <div
      onClick={() => onSelect(task.id)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(task.id);
        }
      }}
      className="gr-surface-card relative w-[278px] cursor-pointer overflow-hidden rounded-[var(--gr-r-card)] p-4 text-left"
      style={{
        borderColor: selected
          ? 'var(--gr-accent)'
          : showDiff
            ? 'var(--gr-ai-border)'
            : isOverdue
              ? 'var(--gr-danger-border)'
              : st.border,
      }}
    >
      {showDiff && (
        <div
          className="absolute inset-x-0 top-0 h-[2.5px]"
          style={{ background: 'var(--gr-ai)' }}
        />
      )}

      <Handle
        type="target"
        position={Position.Left}
        className="!h-2.5 !w-2.5 !border-2 !border-[var(--bg-surface)] !bg-[var(--gr-accent)]"
      />

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleComplete(task.id);
            }}
            aria-label={isCompleted ? `标记「${task.title}」为未完成` : `标记「${task.title}」为已完成`}
            className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full transition-colors"
            style={{
              backgroundColor: isCompleted ? 'var(--gr-success)' : 'transparent',
              border: `1.5px solid ${st.color}`,
              color: '#FFFFFF',
            }}
          >
            {isCompleted && <Check className="h-3 w-3 stroke-[3]" />}
          </button>
          <span className="gr-v2-mono text-[13px] font-semibold text-[var(--gr-text-muted)]">
            {code}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {isOverdue && (
            <span
              className="inline-flex items-center rounded-full border px-2 py-0.5 text-[13px] font-semibold"
              style={{
                color: 'var(--gr-danger)',
                backgroundColor: 'var(--gr-danger-soft)',
                borderColor: 'var(--gr-danger-border)',
              }}
            >
              逾期
            </span>
          )}
          <span
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[13px] font-semibold"
            style={{ color: st.color, backgroundColor: st.bg }}
          >
            {isCompleted && <Lock className="h-3 w-3" />}
            {st.label}
          </span>
        </div>
      </div>

      <p className="mt-2.5 line-clamp-2 text-[14.5px] font-semibold leading-snug text-[var(--gr-text)]">
        {task.title}
      </p>

      {showDiff && ghostUpdate ? (
        <div
          className="gr-v2-nums mt-3 flex items-center justify-between rounded-[var(--gr-r-control)] border px-3 py-1.5 text-[13px] font-medium"
          style={{
            backgroundColor: 'var(--gr-accent-soft)',
            borderColor: 'var(--gr-accent-border)',
            color: 'var(--gr-accent-text)',
          }}
        >
          <span className="inline-flex items-center gap-1.5">
            {mode === 'compare' && (
              <>
                <span className="text-[var(--gr-text-muted)] line-through">
                  {formatShortDate(task.dueDate)}
                </span>
                <ArrowRight className="h-3.5 w-3.5" />
              </>
            )}
            <span>{formatShortDate(ghostUpdate.newDueDate ?? task.dueDate)}</span>
          </span>
          <span>{ghostUpdate.plannedMinutes} 分钟</span>
        </div>
      ) : (
        <div className="mt-3 space-y-1.5">
          <div className="gr-v2-nums flex items-center justify-between text-[13px] text-[var(--gr-text-muted)]">
            <span>{formatShortDate(task.dueDate)} 截止</span>
            <span>
              {task.actualMinutes} / {task.plannedMinutes} 分钟
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${isCompleted ? 100 : progressPct}%`,
                backgroundColor: isCompleted ? 'var(--gr-success)' : st.color,
              }}
            />
          </div>
        </div>
      )}

      <Handle
        type="source"
        position={Position.Right}
        className="!h-2.5 !w-2.5 !border-2 !border-[var(--bg-surface)] !bg-[var(--gr-accent)]"
      />
    </div>
  );
}

type GhostNodeData = {
  diff: V2ProposalDiffItem;
  onRemove: (id: string) => void;
};

function GhostCreateFlowNode({ data }: NodeProps<Node<GhostNodeData>>) {
  const { diff, onRemove } = data;
  return (
    <div
      className="relative w-[278px] overflow-hidden rounded-[var(--gr-r-card)] p-4"
      style={{
        backgroundColor: 'var(--gr-ai-soft)',
        border: '1.5px dashed var(--gr-ai-border)',
      }}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2.5 !w-2.5 !border-2 !border-[var(--bg-surface)] !bg-[var(--gr-ai)]"
      />
      <div className="flex items-center justify-between gap-2">
        <span
          className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[13px] font-semibold text-white"
          style={{ background: 'var(--gr-ai-fill)' }}
        >
          <Sparkles className="h-3 w-3" />
          新增建议支线
        </span>
        <button
          type="button"
          onClick={() => onRemove(diff.id)}
          aria-label="移除新增建议任务"
          className="rounded-md p-1 text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-danger-soft)] hover:text-[var(--gr-danger)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <p className="mt-2.5 line-clamp-2 text-[14.5px] font-semibold leading-snug text-[var(--gr-text)]">
        {diff.title}
      </p>
      <p className="gr-v2-nums mt-2 text-[13px] font-medium text-[var(--gr-ai-text)]">
        新增建议 · {formatShortDate(diff.newDueDate ?? defaultGhostDueDate())} ·{' '}
        {diff.plannedMinutes} 分钟
      </p>
      <Handle
        type="source"
        position={Position.Right}
        className="!h-2.5 !w-2.5 !border-2 !border-[var(--bg-surface)] !bg-[var(--gr-ai)]"
      />
    </div>
  );
}

type DestinationNodeData = {
  dueDate: string;
  onTrack: boolean;
  riskDate?: string;
};

function DestinationNode({ data }: NodeProps<Node<DestinationNodeData>>) {
  return (
    <div
      className="gr-surface-card w-[204px] rounded-[var(--gr-r-card)] p-4 text-center"
      style={{
        borderColor: data.onTrack ? 'var(--gr-success-border)' : 'var(--gr-danger-border)',
      }}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2.5 !w-2.5 !border-2 !border-[var(--bg-surface)] !bg-[var(--gr-success)]"
      />
      <div
        className="mx-auto flex h-10 w-10 items-center justify-center rounded-full"
        style={{
          backgroundColor: data.onTrack ? 'var(--gr-success-soft)' : 'var(--gr-danger-soft)',
          color: data.onTrack ? 'var(--gr-success)' : 'var(--gr-danger)',
        }}
      >
        <Flag className="h-4 w-4" />
      </div>
      <p className="mt-2.5 text-[14.5px] font-semibold text-[var(--gr-text)]">
        {data.onTrack ? '预计准点达成' : '存在延期风险'}
      </p>
      <p
        className="gr-v2-mono mt-1 text-[13px] font-semibold"
        style={{ color: data.onTrack ? 'var(--gr-success)' : 'var(--gr-danger)' }}
      >
        {data.onTrack
          ? data.dueDate.replace(/-/g, '/')
          : data.riskDate
            ? data.riskDate.replace(/-/g, '/')
            : '2027/03/04 (+4天)'}
      </p>
    </div>
  );
}

const NODE_TYPES = {
  stageGroup: StageGroupNode,
  goalRoot: GoalRootNode,
  taskCard: TaskFlowNode,
  ghostCreate: GhostCreateFlowNode,
  destination: DestinationNode,
};

/**
 * 默认聚焦当前推进阶段并保证初始缩放严格 >= 0.85x，彻底消除缩小成蚂蚁字的问题；
 * 同时支持手动在「聚焦推进中 (>=0.88x)」与「全局总览 (>=0.55x)」之间自由切换。
 */
function ViewportFocusController({
  goalId,
  focusNodeIds,
  focusCenter,
  viewTrigger,
}: {
  goalId: string;
  focusNodeIds: string[];
  focusCenter: { x: number; y: number };
  viewTrigger: { mode: 'focus' | 'overview'; seq: number };
}) {
  const { fitView, getViewport, setCenter, zoomIn, zoomOut } = useReactFlow();
  const initializedGoalRef = useRef<string | null>(null);
  const lastSeqRef = useRef<number>(0);

  const applyFocusView = useCallback(
    (animate: boolean) => {
      const desktopCanvasVisible = window.matchMedia?.('(min-width: 768px)')?.matches ?? true;
      if (!desktopCanvasVisible) return;
      const duration = animate ? 360 : 0;
      const targets = focusNodeIds.map((id) => ({ id }));
      try {
        const result = fitView({
          ...(targets.length > 0 ? { nodes: targets } : {}),
          ...FOCUS_FIT_VIEW_OPTIONS,
          duration,
        });
        Promise.resolve(result)
          .then(() => {
            const vp = getViewport();
            if (!vp || vp.zoom < 0.86 || vp.zoom > 0.96) {
              void setCenter(focusCenter.x, focusCenter.y, { zoom: 0.91, duration });
            }
          })
          .catch(() => {
            void setCenter(focusCenter.x, focusCenter.y, { zoom: 0.91, duration });
          });
      } catch {
        // jsdom / fallback
      }
    },
    [fitView, focusCenter.x, focusCenter.y, focusNodeIds, getViewport, setCenter],
  );

  useEffect(() => {
    const isSwitch = initializedGoalRef.current !== null && initializedGoalRef.current !== goalId;
    initializedGoalRef.current = goalId;
    const frame = window.requestAnimationFrame(() => {
      applyFocusView(isSwitch);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [applyFocusView, goalId]);

  useEffect(() => {
    if (viewTrigger.seq === 0 || viewTrigger.seq === lastSeqRef.current) return;
    lastSeqRef.current = viewTrigger.seq;
    if (viewTrigger.mode === 'overview') {
      try {
        void fitView({ ...OVERVIEW_FIT_VIEW_OPTIONS, duration: 360 });
      } catch {
        // ignore in jsdom
      }
    } else {
      applyFocusView(true);
    }
  }, [applyFocusView, fitView, viewTrigger]);

  return (
    <Panel position="bottom-left" className="!m-3">
      <div
        role="group"
        aria-label="星图缩放控制"
        className="flex flex-col overflow-hidden rounded-[var(--gr-r-control)] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)]"
        style={{ boxShadow: 'var(--gr-shadow-control)' }}
      >
        <button
          type="button"
          aria-label="放大画布"
          onClick={() => void zoomIn({ duration: 200 })}
          className="inline-flex h-8 w-8 items-center justify-center border-b border-[var(--gr-border)] text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--gr-text)]"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="缩小画布"
          onClick={() => void zoomOut({ duration: 200 })}
          className="inline-flex h-8 w-8 items-center justify-center border-b border-[var(--gr-border)] text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--gr-text)]"
        >
          <Minus className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="聚焦推进阶段"
          onClick={() => applyFocusView(true)}
          className="inline-flex h-8 w-8 items-center justify-center text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--gr-text)]"
        >
          <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </Panel>
  );
}

/** 目标下还没有任何任务时的空状态 */
function EmptyRouteState({
  onAddFirstTask,
  onAskAssistant,
}: {
  onAddFirstTask?: () => void;
  onAskAssistant?: () => void;
}) {
  return (
    <div className="gr-v2-scroll flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-6 py-8">
      <div className="gr-surface-card w-full max-w-[440px] rounded-[var(--gr-r-card)] p-6 text-center sm:p-8">
        <div
          className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl"
          style={{
            backgroundColor: 'var(--gr-accent-soft)',
            color: 'var(--gr-accent-text)',
          }}
        >
          <GitBranch className="h-5 w-5" />
        </div>
        <h2 className="mt-4 text-[18px] font-semibold text-[var(--gr-text)]">
          这个目标还没有排期任务
        </h2>
        <p className="mt-2 text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)]">
          {onAddFirstTask
            ? '先添加一个任务，或把可用时间告诉规划助手。助手生成的排期方案会先交给你确认，确认前不会改动计划。'
            : '让规划助手起草一份排期方案。方案会先交给你确认，确认前不会改动计划。'}
        </p>
        <div className="mt-6 flex flex-col justify-center gap-2.5 sm:flex-row">
          {onAddFirstTask && (
            <button
              type="button"
              onClick={onAddFirstTask}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-[var(--gr-r-control)] px-4 text-[13.5px] font-semibold transition-opacity hover:opacity-90"
              style={{ background: 'var(--gr-cta-bg)', color: 'var(--gr-cta-fg)' }}
            >
              <Plus className="h-4 w-4" />
              添加第一个任务
            </button>
          )}
          {onAskAssistant && (
            <button
              type="button"
              onClick={onAskAssistant}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-[var(--gr-r-control)] border border-[var(--gr-border-strong)] px-4 text-[13.5px] font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--bg-elevated)]"
            >
              <MessageSquare className="h-4 w-4" />
              请规划助手排期
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function GoalRouteFlowCanvas({
  goal,
  tasks,
  proposal,
  dark,
  selectedTaskId,
  onAddFirstTask,
  onAskAssistant,
  showSimulation,
  labelsFromData,
  onSelectTask,
  onToggleComplete,
  onRemoveGhostDiff,
  onConfirmProposal,
  onRejectProposal,
}: GoalRouteFlowCanvasProps) {
  const [mode, setMode] = useState<FlowDiffMode>('compare');
  const [simStep, setSimStep] = useState<number | null>(null);
  const [viewTrigger, setViewTrigger] = useState<{ mode: 'focus' | 'overview'; seq: number }>({
    mode: 'focus',
    seq: 0,
  });
  const simulationEnabled = showSimulation ?? true;
  const dataLabels = labelsFromData ?? false;

  useEffect(() => {
    if (simStep === null) return undefined;
    if (simStep >= SIMULATION_STEPS.length - 1) {
      setMode('compare');
      const endTimer = window.setTimeout(() => setSimStep(null), 1800);
      return () => window.clearTimeout(endTimer);
    }
    const timer = window.setTimeout(
      () => setSimStep((s) => (s !== null ? s + 1 : null)),
      850,
    );
    return () => window.clearTimeout(timer);
  }, [simStep]);

  const startSimulation = () => {
    setMode('before');
    setSimStep(0);
  };

  const handleToggleComplete = useCallback(
    (taskId: string) => {
      onToggleComplete(taskId);
      emitDataMutated('route-flow-toggle', goal.id);
    },
    [goal.id, onToggleComplete],
  );

  const handleConfirm = useCallback(() => {
    onConfirmProposal();
    emitDataMutated('route-flow-confirm', goal.id);
  }, [goal.id, onConfirmProposal]);

  const proposalOwnsGoal = proposal.goalId === goal.id;
  const showPendingGhost = proposal.status === 'PENDING_REVIEW' && proposalOwnsGoal;
  const ghostCreates = showPendingGhost
    ? proposal.diffs.filter((d) => d.operation === 'CREATE')
    : [];
  const updateMap = useMemo(
    () =>
      new Map<string, V2ProposalDiffItem>(
        showPendingGhost
          ? proposal.diffs.filter((d) => d.operation === 'UPDATE').map((d) => [d.title, d])
          : [],
      ),
    [proposal.diffs, showPendingGhost],
  );

  const orderedTasks = useMemo(
    () =>
      [...tasks].sort((a, b) => {
        const rank = (s: TaskStatus) =>
          s === 'COMPLETED' ? 0 : s === 'IN_PROGRESS' ? 1 : s === 'BLOCKED' ? 2 : 3;
        return rank(a.status) - rank(b.status);
      }),
    [tasks],
  );

  const completedCount = tasks.filter((t) => t.status === 'COMPLETED').length;
  const extraTaskCount = Math.max(0, orderedTasks.length - 4);
  const weeklyPlannedMinutes = proposalOwnsGoal
    ? proposal.weeklyPlannedMinutes
    : tasks.reduce((sum, task) => sum + task.plannedMinutes, 0);
  const loadPct =
    goal.weeklyCapacityMinutes > 0
      ? Math.min(100, Math.round((weeklyPlannedMinutes / goal.weeklyCapacityMinutes) * 100))
      : 0;

  const { nodes, edges, focusNodeIds, focusCenter } = useMemo(() => {
    const builtNodes: Node[] = [];

    if (orderedTasks.length >= 4) {
      const lead = orderedTasks[0];
      const restStages = Array.from(new Set(orderedTasks.slice(1).map((task) => task.stageTitle)));
      builtNodes.push(
        {
          id: 'group-stage-1',
          type: 'stageGroup',
          position: { x: 325, y: 112 },
          draggable: false,
          selectable: false,
          zIndex: -1,
          data: {
            label: dataLabels ? (lead?.stageTitle ?? '任务') : '阶段一 · 契约与基础路由',
            subtitle:
              dataLabels && lead
                ? STATUS_STYLE[lead.status].label
                : dataLabels
                  ? ''
                  : '已锁定里程碑',
            width: 332,
            height: 236,
            accent: 'var(--gr-success-border)',
          },
        },
        {
          id: 'group-stage-2',
          type: 'stageGroup',
          position: { x: 690, y: 0 },
          draggable: false,
          selectable: false,
          zIndex: -1,
          data: {
            label: dataLabels
              ? restStages.length > 0
                ? restStages.join(' · ')
                : '后续任务'
              : '阶段二 · 当前推进与改道推演区',
            subtitle: dataLabels ? `共 ${Math.max(0, orderedTasks.length - 1)} 项任务` : '动态推进区',
            width: 1140,
            height: Math.max(
              472,
              BRANCH_ROW_START_Y + (extraTaskCount + ghostCreates.length) * BRANCH_ROW_GAP,
            ),
            accent: 'var(--gr-info-border)',
          },
        },
      );
    }

    builtNodes.push({
      id: 'goal-root',
      type: 'goalRoot',
      position: { x: 20, y: 162 },
      draggable: true,
      data: {
        title: goal.title,
        category: goal.category,
        completed: completedCount,
        total: tasks.length,
        weeklyPlanned: weeklyPlannedMinutes,
        weeklyCap: goal.weeklyCapacityMinutes,
      },
    });

    const edgeSuccess = readCssToken('--gr-success');
    const edgeAccent = readCssToken('--gr-accent');
    const edgeViolet = readCssToken('--gr-ai');
    const edgeDanger = readCssToken('--gr-danger');
    const edgeLabelBg = readCssToken('--bg-surface');

    const builtEdges: Edge[] = [];
    if (orderedTasks.length === 0) {
      const shown = showPendingGhost && mode !== 'before' ? ghostCreates : [];
      const top = Math.max(0, 140 - ((shown.length - 1) * BRANCH_ROW_GAP) / 2);
      shown.forEach((diff, gIdx) => {
        const ghostId = `ghost-${diff.id}`;
        builtNodes.push({
          id: ghostId,
          type: 'ghostCreate',
          position: { x: 356, y: top + gIdx * BRANCH_ROW_GAP },
          draggable: true,
          data: { diff, onRemove: onRemoveGhostDiff },
        });
        builtEdges.push(
          {
            id: `e-root-${ghostId}`,
            source: 'goal-root',
            target: ghostId,
            animated: true,
            label: '新增建议支线',
            labelStyle: { fill: edgeViolet, fontSize: 13, fontWeight: 600 },
            labelBgStyle: { fill: edgeLabelBg, fillOpacity: 0.96 },
            labelBgPadding: [8, 4],
            labelBgBorderRadius: 6,
            style: { stroke: edgeViolet, strokeWidth: 2.25, strokeDasharray: '6 4' },
            markerEnd: { type: MarkerType.ArrowClosed, color: edgeViolet },
          },
          {
            id: `e-ghost-dest-${ghostId}`,
            source: ghostId,
            target: 'goal-destination',
            animated: true,
            style: { stroke: edgeSuccess, strokeWidth: 2.25 },
            markerEnd: { type: MarkerType.ArrowClosed, color: edgeSuccess },
          },
        );
      });
      const middle =
        shown.length > 0 ? top + 60 + ((shown.length - 1) * BRANCH_ROW_GAP) / 2 : 200;
      builtNodes.push({
        id: 'goal-destination',
        type: 'destination',
        position: { x: 760, y: middle - 36 },
        draggable: true,
        data: {
          dueDate: goal.dueDate,
          onTrack: true,
          riskDate: dataLabels ? goal.dueDate : undefined,
        },
      });
      const ids = ['goal-root', ...shown.slice(0, 1).map((d) => `ghost-${d.id}`)];
      return {
        nodes: builtNodes,
        edges: builtEdges,
        focusNodeIds: ids,
        focusCenter: { x: 380, y: 220 },
      };
    }

    const colPositions = [
      { x: 352, y: 172 },
      { x: 720, y: 172 },
      { x: 1130, y: 58 },
      { x: 1515, y: 172 },
      { x: 1130, y: 290 },
    ];

    orderedTasks.forEach((task, idx) => {
      const pos = colPositions[idx] ?? {
        x: BRANCH_COLUMN_X,
        y: BRANCH_ROW_START_Y + (idx - 4) * BRANCH_ROW_GAP,
      };
      const ghostUpdate = updateMap.get(task.title);
      builtNodes.push({
        id: task.id,
        type: 'taskCard',
        position: pos,
        draggable: true,
        data: {
          task,
          code: `0${idx + 1}`,
          ghostUpdate,
          mode,
          selected: selectedTaskId === task.id,
          onSelect: onSelectTask,
          onToggleComplete: handleToggleComplete,
        },
      });
    });

    if (orderedTasks.length > 0) {
      builtEdges.push({
        id: `e-root-${orderedTasks[0].id}`,
        source: 'goal-root',
        target: orderedTasks[0].id,
        style: { stroke: edgeSuccess, strokeWidth: 2.5 },
        markerEnd: { type: MarkerType.ArrowClosed, color: edgeSuccess },
      });
    }
    if (orderedTasks.length > 1) {
      builtEdges.push({
        id: 'e-0-1',
        source: orderedTasks[0].id,
        target: orderedTasks[1].id,
        animated: true,
        style: { stroke: edgeAccent, strokeWidth: 2.5 },
        markerEnd: { type: MarkerType.ArrowClosed, color: edgeAccent },
      });
    }
    if (orderedTasks.length > 2) {
      const isDetour = showPendingGhost && mode !== 'before';
      const edgeColor = isDetour
        ? edgeViolet
        : orderedTasks[2].status === 'BLOCKED' || orderedTasks[2].dueBadge === 'overdue'
          ? edgeDanger
          : edgeAccent;
      builtEdges.push({
        id: 'e-1-2',
        source: orderedTasks[1].id,
        target: orderedTasks[2].id,
        animated: true,
        label: isDetour
          ? '顺延排障'
          : orderedTasks[2].dueBadge === 'overdue'
            ? '逾期关注'
            : orderedTasks[2].status === 'BLOCKED'
              ? '当前受阻'
              : undefined,
        labelStyle: { fill: edgeColor, fontSize: 13, fontWeight: 600 },
        labelBgStyle: { fill: edgeLabelBg, fillOpacity: 0.96 },
        labelBgPadding: [8, 4],
        labelBgBorderRadius: 6,
        style: { stroke: edgeColor, strokeWidth: 2.5, strokeDasharray: isDetour ? undefined : '5 4' },
        markerEnd: { type: MarkerType.ArrowClosed, color: edgeColor },
      });
    }
    if (orderedTasks.length > 3) {
      builtEdges.push({
        id: 'e-2-3',
        source: orderedTasks[2].id,
        target: orderedTasks[3].id,
        animated: showPendingGhost && mode !== 'before',
        style: { stroke: edgeAccent, strokeWidth: 2.25 },
        markerEnd: { type: MarkerType.ArrowClosed, color: edgeAccent },
      });
    }

    for (let i = 4; i < orderedTasks.length; i++) {
      builtEdges.push({
        id: `e-extra-${i}`,
        source: orderedTasks[1]?.id ?? orderedTasks[0].id,
        target: orderedTasks[i].id,
        animated: true,
        style: { stroke: edgeAccent, strokeWidth: 2 },
        markerEnd: { type: MarkerType.ArrowClosed, color: edgeAccent },
      });
      if (orderedTasks[3]) {
        builtEdges.push({
          id: `e-extra-merge-${i}`,
          source: orderedTasks[i].id,
          target: orderedTasks[3].id,
          style: { stroke: edgeAccent, strokeWidth: 1.75, opacity: 0.7 },
        });
      }
    }

    if (showPendingGhost && mode !== 'before') {
      ghostCreates.forEach((diff, gIdx) => {
        const ghostId = `ghost-${diff.id}`;
        builtNodes.push({
          id: ghostId,
          type: 'ghostCreate',
          position: {
            x: BRANCH_COLUMN_X,
            y: BRANCH_ROW_START_Y + (extraTaskCount + gIdx) * BRANCH_ROW_GAP,
          },
          draggable: true,
          data: { diff, onRemove: onRemoveGhostDiff },
        });
        if (orderedTasks[1]) {
          builtEdges.push({
            id: `e-branch-${ghostId}`,
            source: orderedTasks[1].id,
            target: ghostId,
            animated: true,
            label: '新增建议支线',
            labelStyle: { fill: edgeViolet, fontSize: 13, fontWeight: 600 },
            labelBgStyle: { fill: edgeLabelBg, fillOpacity: 0.96 },
            labelBgPadding: [8, 4],
            labelBgBorderRadius: 6,
            style: { stroke: edgeViolet, strokeWidth: 2.25, strokeDasharray: '6 4' },
            markerEnd: { type: MarkerType.ArrowClosed, color: edgeViolet },
          });
        }
        if (orderedTasks[3]) {
          builtEdges.push({
            id: `e-merge-${ghostId}`,
            source: ghostId,
            target: orderedTasks[3].id,
            animated: true,
            style: { stroke: edgeViolet, strokeWidth: 2, strokeDasharray: '6 4' },
            markerEnd: { type: MarkerType.ArrowClosed, color: edgeViolet },
          });
        }
      });
    }

    const lastTask = orderedTasks[3] ?? orderedTasks[orderedTasks.length - 1];
    const destX = orderedTasks.length >= 4 ? 1870 : 372 + orderedTasks.length * 368;
    builtNodes.push({
      id: 'goal-destination',
      type: 'destination',
      position: { x: destX, y: 174 },
      draggable: true,
      data: {
        dueDate: goal.dueDate,
        onTrack: dataLabels
          ? !orderedTasks.some((task) => task.status === 'BLOCKED' || task.dueBadge === 'overdue')
          : !showPendingGhost || mode !== 'before',
        riskDate: dataLabels ? goal.dueDate : undefined,
      },
    });
    if (lastTask) {
      const ok = !showPendingGhost || mode !== 'before';
      builtEdges.push({
        id: 'e-to-dest',
        source: lastTask.id,
        target: 'goal-destination',
        animated: ok,
        style: { stroke: ok ? edgeSuccess : edgeDanger, strokeWidth: 2.5 },
        markerEnd: { type: MarkerType.ArrowClosed, color: ok ? edgeSuccess : edgeDanger },
      });
    }

    // Compute default active frontier focus (2-3 nodes around first IN_PROGRESS / BLOCKED / TODO node)
    const activeIdx = orderedTasks.findIndex(
      (t) => t.status === 'IN_PROGRESS' || t.status === 'BLOCKED' || t.status === 'TODO',
    );
    const pivotIdx = activeIdx >= 0 ? activeIdx : 0;
    const focusSlice = orderedTasks.slice(
      Math.max(0, pivotIdx),
      Math.min(orderedTasks.length, pivotIdx + 2),
    );
    const computedFocusIds =
      focusSlice.length > 0 ? focusSlice.map((t) => t.id) : ['goal-root'];

    const focusPositions = computedFocusIds
      .map((id) => builtNodes.find((n) => n.id === id)?.position)
      .filter((p): p is { x: number; y: number } => Boolean(p));

    const centerX =
      focusPositions.length > 0
        ? focusPositions.reduce((sum, p) => sum + p.x + 140, 0) / focusPositions.length
        : 600;
    const centerY =
      focusPositions.length > 0
        ? focusPositions.reduce((sum, p) => sum + p.y + 80, 0) / focusPositions.length
        : 220;

    return {
      nodes: builtNodes,
      edges: builtEdges,
      focusNodeIds: computedFocusIds,
      focusCenter: { x: centerX, y: centerY },
    };
  }, [
    completedCount,
    dark,
    dataLabels,
    extraTaskCount,
    ghostCreates,
    goal.category,
    goal.dueDate,
    goal.title,
    goal.weeklyCapacityMinutes,
    handleToggleComplete,
    mode,
    onRemoveGhostDiff,
    onSelectTask,
    orderedTasks,
    selectedTaskId,
    showPendingGhost,
    tasks.length,
    updateMap,
    weeklyPlannedMinutes,
  ]);

  if (orderedTasks.length === 0 && !showPendingGhost) {
    return <EmptyRouteState onAddFirstTask={onAddFirstTask} onAskAssistant={onAskAssistant} />;
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {/* Desktop (>= md): Full-Viewport Interactive React Flow Route Graph (initial zoom >= 0.88x) */}
      <div className="relative hidden min-h-0 flex-1 md:block" aria-label="交互式路线星图画布">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          style={{ background: 'transparent' }}
          defaultViewport={{ x: -Math.max(0, focusCenter.x - 520), y: 40, zoom: 0.92 }}
          minZoom={0.55}
          maxZoom={1.6}
          proOptions={{ hideAttribution: true }}
        >
          <ViewportFocusController
            goalId={goal.id}
            focusNodeIds={focusNodeIds}
            focusCenter={focusCenter}
            viewTrigger={viewTrigger}
          />
          <Background
            variant={BackgroundVariant.Dots}
            bgColor="transparent"
            gap={22}
            size={1.4}
            color="var(--gr-border)"
          />
          <MiniMap
            pannable
            zoomable
            nodeColor={(n) =>
              n.type === 'stageGroup'
                ? 'transparent'
                : n.type === 'ghostCreate'
                  ? 'var(--gr-ai)'
                  : n.type === 'destination'
                    ? 'var(--gr-success)'
                    : 'var(--gr-accent)'
            }
            maskColor="var(--gr-overlay)"
          />

          {/* Top-Center Proposal & Viewport Control Dock */}
          <Panel position="top-center" className="w-full max-w-[940px] px-4 pt-2">
            <div
              className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--gr-r-card)] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] px-4 py-2.5"
              style={{ boxShadow: 'var(--gr-shadow-popover)' }}
            >
              <div className="flex min-w-0 items-center gap-2.5 text-[13px]">
                <span
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--gr-r-control)]"
                  style={{ background: 'var(--gr-cta-bg)', color: 'var(--gr-cta-fg)' }}
                >
                  {simStep !== null ? (
                    <Cpu className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                </span>
                {simStep !== null ? (
                  <span className="gr-v2-mono font-semibold text-[var(--gr-accent-text)]">
                    {SIMULATION_STEPS[simStep]}
                  </span>
                ) : showPendingGhost ? (
                  <span className="font-semibold text-[var(--gr-text)]">
                    路线调优预览 · {proposal.diffs.length} 项变更 · 周负荷{' '}
                    {proposal.weeklyPlannedMinutes}/{goal.weeklyCapacityMinutes} 分钟
                    {proposal.isStale ? ' · 目标已在生成后改动，请重新生成' : ''}
                  </span>
                ) : (
                  <span className="font-semibold text-[var(--gr-success)]">
                    当前路线已同步 · 已完成任务已锁定保护
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Focus / Overview Viewport Controls */}
                <div className="inline-flex rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-0.5 text-[13px]">
                  <button
                    type="button"
                    onClick={() =>
                      setViewTrigger((prev) => ({ mode: 'focus', seq: prev.seq + 1 }))
                    }
                    className="inline-flex items-center gap-1 rounded-[6px] px-2.5 py-1 font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--bg-surface)]"
                  >
                    <Crosshair className="h-3.5 w-3.5 text-[var(--gr-accent-text)]" />
                    <span>聚焦推进</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setViewTrigger((prev) => ({ mode: 'overview', seq: prev.seq + 1 }))
                    }
                    className="inline-flex items-center gap-1 rounded-[6px] px-2.5 py-1 font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--gr-text)]"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                    <span>全景</span>
                  </button>
                </div>

                {showPendingGhost && (
                  <>
                    {simulationEnabled && (
                      <button
                        type="button"
                        onClick={startSimulation}
                        disabled={simStep !== null}
                        className="inline-flex h-8 items-center gap-1.5 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-3 text-[13px] font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--gr-surface-hover)] disabled:opacity-50"
                      >
                        <Play className="h-3.5 w-3.5 text-[var(--gr-accent-text)]" />
                        推演演示
                      </button>
                    )}

                    <div
                      className="inline-flex rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-0.5 text-[13px] font-medium"
                      role="group"
                      aria-label="星图方案切换"
                    >
                      {(
                        [
                          { id: 'before', label: '原计划' },
                          { id: 'compare', label: '改道对比' },
                          { id: 'after', label: '新路线' },
                        ] as const
                      ).map((item) => {
                        const active = mode === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setMode(item.id)}
                            className="whitespace-nowrap rounded-[6px] px-2.5 py-1 transition-all"
                            style={{
                              backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                              color: active ? 'var(--gr-text)' : 'var(--gr-text-secondary)',
                              boxShadow: active ? 'var(--gr-shadow-card)' : 'none',
                            }}
                          >
                            {item.label}
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={onRejectProposal}
                      className="h-8 rounded-[var(--gr-r-control)] px-3 text-[13px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--gr-text)]"
                    >
                      放弃
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirm}
                      className="h-8 rounded-[var(--gr-r-control)] px-3.5 text-[13px] font-semibold transition-opacity hover:opacity-90"
                      style={{ background: 'var(--gr-cta-bg)', color: 'var(--gr-cta-fg)' }}
                    >
                      应用变更
                    </button>
                  </>
                )}
              </div>
            </div>
          </Panel>

          {/* Bottom-Center Live Spatial Telemetry HUD */}
          <Panel position="bottom-center" className="mb-3 hidden lg:block">
            <div
              className="flex items-center gap-4 rounded-[var(--gr-r-card)] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-4 py-2.5 text-[13px]"
              style={{ boxShadow: 'var(--gr-shadow-card)' }}
            >
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[var(--gr-success)]" />
                <span className="font-medium text-[var(--gr-text)]">已完成节点锁定</span>
              </div>
              <span aria-hidden="true" className="h-4 w-[1px] bg-[var(--gr-border)]" />
              <div className="flex items-center gap-2">
                <span className="text-[var(--gr-text-muted)]">周预算负荷</span>
                <div className="h-1.5 w-20 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                  <div
                    className="h-full rounded-full bg-[var(--gr-accent)]"
                    style={{ width: `${loadPct}%` }}
                  />
                </div>
                <span className="gr-v2-mono font-semibold text-[var(--gr-text)]">{loadPct}%</span>
              </div>
            </div>
          </Panel>
        </ReactFlow>
      </div>

      {/* Mobile (< md): Vertical Route Flow */}
      <div className="gr-v2-scroll flex-1 overflow-y-auto px-4 py-4 md:hidden">
        {showPendingGhost && (
          <div className="gr-surface-card mb-4 space-y-3 rounded-[var(--gr-r-card)] p-4">
            <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--gr-text)]">
              <span
                className="flex h-6 w-6 items-center justify-center rounded-[var(--gr-r-xs)]"
                style={{ background: 'var(--gr-cta-bg)', color: 'var(--gr-cta-fg)' }}
              >
                <Sparkles className="h-3.5 w-3.5" />
              </span>
              <span>路线调优预览 · {proposal.diffs.length} 项变更</span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-[var(--gr-r-control)] bg-[var(--bg-elevated)] p-0.5 text-[13px] font-medium">
                {(
                  [
                    { id: 'before', label: '原计划' },
                    { id: 'compare', label: '对比' },
                    { id: 'after', label: '新路线' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setMode(item.id)}
                    className="rounded-[6px] px-2.5 py-1"
                    style={{
                      backgroundColor: mode === item.id ? 'var(--bg-surface)' : 'transparent',
                      color: mode === item.id ? 'var(--gr-text)' : 'var(--gr-text-secondary)',
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onRejectProposal}
                  className="rounded-[var(--gr-r-control)] px-2.5 py-1.5 text-[13px] font-medium text-[var(--gr-text-secondary)]"
                >
                  放弃
                </button>
                <button
                  type="button"
                  onClick={handleConfirm}
                  className="rounded-[var(--gr-r-control)] px-3.5 py-1.5 text-[13px] font-semibold"
                  style={{ background: 'var(--gr-cta-bg)', color: 'var(--gr-cta-fg)' }}
                >
                  应用变更
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="relative space-y-3 pl-5">
          <div
            aria-hidden="true"
            className="absolute bottom-5 left-[7px] top-5 w-[2px] rounded-full"
            style={{ background: 'var(--gr-accent)', opacity: 0.45 }}
          />
          {orderedTasks.map((task) => {
            const st = STATUS_STYLE[task.status];
            const isOverdue = task.dueBadge === 'overdue' && task.status !== 'COMPLETED';
            const ghostUpdate = updateMap.get(task.title);
            const showDiff = Boolean(ghostUpdate && mode !== 'before');
            return (
              <div
                key={task.id}
                onClick={() => onSelectTask(task.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectTask(task.id);
                  }
                }}
                className="gr-surface-card relative rounded-[var(--gr-r-card)] p-4"
                style={{
                  borderColor: showDiff
                    ? 'var(--gr-ai-border)'
                    : isOverdue
                      ? 'var(--gr-danger-border)'
                      : st.border,
                }}
              >
                <span
                  aria-hidden="true"
                  className="absolute -left-[18px] top-5 h-3 w-3 rounded-full border-2 border-[var(--bg-canvas)]"
                  style={{ backgroundColor: st.color }}
                />
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[14.5px] font-semibold leading-snug text-[var(--gr-text)]">
                    {task.title}
                  </p>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {isOverdue && (
                      <span
                        className="rounded-full px-2 py-0.5 text-[13px] font-semibold"
                        style={{
                          color: 'var(--gr-danger)',
                          backgroundColor: 'var(--gr-danger-soft)',
                        }}
                      >
                        逾期
                      </span>
                    )}
                    <span
                      className="rounded-full px-2.5 py-0.5 text-[13px] font-semibold"
                      style={{ color: st.color, backgroundColor: st.bg }}
                    >
                      {st.label}
                    </span>
                  </div>
                </div>
                {showDiff && ghostUpdate ? (
                  <p
                    className="gr-v2-nums mt-2 inline-flex items-center gap-1.5 rounded-[var(--gr-r-control)] px-2.5 py-1 text-[13px] font-medium"
                    style={{
                      backgroundColor: 'var(--gr-accent-soft)',
                      color: 'var(--gr-accent-text)',
                    }}
                  >
                    {mode === 'compare' && (
                      <>
                        <span className="text-[var(--gr-text-muted)] line-through">
                          {formatShortDate(task.dueDate)}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </>
                    )}
                    <span>
                      {formatShortDate(ghostUpdate.newDueDate ?? task.dueDate)} ·{' '}
                      {ghostUpdate.plannedMinutes} 分钟
                    </span>
                  </p>
                ) : (
                  <p className="gr-v2-nums mt-2 text-[13px] text-[var(--gr-text-muted)]">
                    {formatShortDate(task.dueDate)} 截止 · {task.actualMinutes} /{' '}
                    {task.plannedMinutes} 分钟
                  </p>
                )}
              </div>
            );
          })}

          {showPendingGhost &&
            mode !== 'before' &&
            ghostCreates.map((diff) => (
              <div
                key={diff.id}
                className="relative flex items-start justify-between gap-2 rounded-[var(--gr-r-card)] p-4"
                style={{
                  backgroundColor: 'var(--gr-ai-soft)',
                  border: '1.5px dashed var(--gr-ai-border)',
                }}
              >
                <span
                  aria-hidden="true"
                  className="absolute -left-[18px] top-5 flex h-3 w-3 items-center justify-center rounded-full bg-[var(--gr-ai)]"
                />
                <div className="min-w-0">
                  <p className="text-[14.5px] font-semibold leading-snug text-[var(--gr-text)]">
                    {diff.title}
                  </p>
                  <p className="gr-v2-nums mt-1.5 text-[13px] font-medium text-[var(--gr-ai-text)]">
                    新增建议 · {formatShortDate(diff.newDueDate ?? defaultGhostDueDate())} ·{' '}
                    {diff.plannedMinutes} 分钟
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveGhostDiff(diff.id)}
                  aria-label="移除新增建议任务"
                  className="rounded-md p-1 text-[var(--gr-text-secondary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}
