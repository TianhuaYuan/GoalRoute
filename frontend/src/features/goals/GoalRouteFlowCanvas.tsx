import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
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
  Flag,
  GitBranch,
  Lock,
  MessageSquare,
  Play,
  Plus,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type { TaskStatus } from '../../types';
import { addDays, todayISO } from '../../utils/due';
import type { V2GoalSummary, V2ProposalDiffItem, V2ProposalItem, V2TaskItem } from '../workspace/demoData';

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

/**
 * 视口适配留白。@xyflow/react v13 把数字 padding 当作像素值（0.12 会被取整成 0），
 * 必须写成带单位的字符串或逐边对象，否则首尾节点会贴死画布边缘。
 */
const FIT_VIEW_OPTIONS = { padding: { top: 24, right: 32, bottom: 32, left: 32 }, maxZoom: 1.05 };
/** 分支列：第 5 个及之后的任务与 AI 新增支线共用同一列，按行向下堆叠，避免节点相互遮挡 */
const BRANCH_COLUMN_X = 1118;
const BRANCH_ROW_START_Y = 274;
const BRANCH_ROW_GAP = 150;

const SIMULATION_STEPS = [
  '1/4 读取计划快照与历史执行日志…',
  '2/4 检测节点 03 受阻并分析外键依赖耗时…',
  '3/4 校验本周 300 分钟可用预算边界…',
  '4/4 生成 AI 顺延改道分支与新增单测节点',
];

function formatShortDate(iso: string) {
  return iso.slice(5).replace('-', '/');
}

function defaultGhostDueDate() {
  return addDays(todayISO(), 5);
}

import { readCssToken } from '../../shared/styles/themeTokens';

const STATUS_STYLE: Record<TaskStatus, { label: string; color: string; bg: string; border: string }> = {
  COMPLETED: {
    label: '已完成',
    color: 'var(--gr-success)',
    bg: 'var(--gr-success-soft)',
    border: 'var(--gr-success-border)',
  },
  IN_PROGRESS: {
    label: '进行中',
    color: 'var(--gr-accent)',
    bg: 'var(--gr-accent-soft)',
    border: 'var(--gr-info-border)',
  },
  BLOCKED: {
    label: '受阻逾期',
    color: 'var(--gr-danger)',
    bg: 'var(--gr-danger-soft)',
    border: 'var(--gr-danger-border)',
  },
  TODO: {
    label: '待推进',
    color: 'var(--gr-text-secondary)',
    bg: 'var(--gr-surface-subtle)',
    border: 'var(--gr-border)',
  },
};

/* ---------------- Custom Glassmorphic React Flow Nodes ---------------- */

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
        backgroundColor: 'var(--gr-surface-subtle)',
        border: `1px dashed ${data.accent ?? 'var(--gr-border-strong)'}`,
      }}
    >
      <div className="flex items-center justify-between px-4 py-2.5">
        <span className="text-[12px] font-semibold tracking-wide text-[var(--m3-on-surface-variant)]">
          {data.label}
        </span>
        <span className="gr-v2-mono text-[10.5px] font-medium text-[var(--m3-on-surface-muted)]">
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
  const r = 17;
  const c = 2 * Math.PI * r;
  return (
    <div
      className="gr-v2-card relative w-[240px] overflow-hidden rounded-2xl p-4"
      style={{ borderColor: 'var(--m3-hairline-strong)' }}
    >
      <div className="absolute inset-x-0 top-0 h-[3px]" style={{ background: 'var(--gr-accent)' }} />
      <div className="flex items-center justify-between gap-2">
        <span className="rounded-full bg-[var(--m3-primary-container)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--m3-on-primary-container)]">
          目标起点 · {data.category}
        </span>
        <div className="relative h-11 w-11 shrink-0">
          <svg className="h-11 w-11 -rotate-90" viewBox="0 0 42 42" aria-hidden="true">
            <circle cx="21" cy="21" r={r} fill="none" stroke="var(--m3-surface-container)" strokeWidth="3.5" />
            <circle
              cx="21"
              cy="21"
              r={r}
              fill="none"
              stroke="var(--m3-primary)"
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeDasharray={c}
              strokeDashoffset={c * (1 - pct / 100)}
            />
          </svg>
          <span className="gr-v2-mono absolute inset-0 flex items-center justify-center text-[10px] font-bold text-[var(--m3-on-surface)]">
            {pct}%
          </span>
        </div>
      </div>
      <p className="mt-2 text-[14px] font-semibold leading-snug text-[var(--m3-on-surface)]">{data.title}</p>
      <div className="gr-v2-nums mt-3 flex items-center justify-between text-[11.5px] text-[var(--m3-on-surface-muted)]">
        <span>
          进度 {data.completed}/{data.total} 项
        </span>
        <span>
          负荷 {data.weeklyPlanned}/{data.weeklyCap} 分钟
        </span>
      </div>
      <Handle
        type="source"
        position={Position.Right}
        className="!h-2.5 !w-2.5 !border-2 !border-[var(--m3-card)] !bg-[var(--m3-primary)]"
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
  const showDiff = Boolean(ghostUpdate && mode !== 'before');
  const progressPct = Math.min(100, Math.round((task.actualMinutes / Math.max(1, task.plannedMinutes)) * 100));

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
      className={`gr-v2-card relative w-[256px] cursor-pointer overflow-hidden rounded-2xl p-3.5 text-left ${
        showDiff ? 'gr-v2-glow-pulse' : ''
      }`}
      style={{
        borderColor: selected
          ? 'var(--m3-primary)'
          : showDiff
            ? 'var(--m3-ghost-border)'
            : st.border,
      }}
    >
      {showDiff && (
        <div className="absolute inset-x-0 top-0 h-[3px]" style={{ background: 'var(--gr-accent)' }} />
      )}

      <Handle
        type="target"
        position={Position.Left}
        className="!h-2.5 !w-2.5 !border-2 !border-[var(--m3-card)] !bg-[var(--m3-primary)]"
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
            className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition-colors"
            style={{
              backgroundColor: isCompleted ? 'var(--gr-success)' : 'transparent',
              border: `1.5px solid ${st.color}`,
              color: 'var(--gr-on-accent)',
            }}
          >
            {isCompleted && <Check className="h-2.5 w-2.5 stroke-[3]" />}
          </button>
          <span className="gr-v2-mono text-[11px] font-semibold text-[var(--m3-on-surface-muted)]">{code}</span>
        </div>

        <span
          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
          style={{ color: st.color, backgroundColor: st.bg }}
        >
          {isCompleted && <Lock className="h-2.5 w-2.5" />}
          {st.label}
        </span>
      </div>

      <p className="mt-2 line-clamp-2 text-[13.5px] font-semibold leading-snug text-[var(--m3-on-surface)]">
        {task.title}
      </p>

      {showDiff && ghostUpdate ? (
        <div
          className="gr-v2-nums mt-2.5 flex items-center justify-between rounded-xl px-2.5 py-1.5 text-[11px] font-medium"
          style={{ backgroundColor: 'var(--m3-primary-container)', color: 'var(--m3-on-primary-container)' }}
        >
          <span className="inline-flex items-center gap-1">
            {/* 「改道对比」同时展示原截止日与新截止日；「新路线」只保留调整后的结果 */}
            {mode === 'compare' && (
              <>
                <span className="opacity-65 line-through">{formatShortDate(task.dueDate)}</span>
                <ArrowRight className="h-3 w-3" />
              </>
            )}
            <span>{formatShortDate(ghostUpdate.newDueDate ?? task.dueDate)}</span>
          </span>
          <span>{ghostUpdate.plannedMinutes} 分钟</span>
        </div>
      ) : (
        <div className="mt-2.5 space-y-1.5">
          <div className="gr-v2-nums flex items-center justify-between text-[11px] text-[var(--m3-on-surface-muted)]">
            <span>{formatShortDate(task.dueDate)} 截止</span>
            <span>
              {task.actualMinutes} / {task.plannedMinutes} 分钟
            </span>
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--m3-surface-container)]">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${isCompleted ? 100 : progressPct}%`,
                backgroundColor: isCompleted ? 'var(--m3-success)' : st.color,
              }}
            />
          </div>
        </div>
      )}

      <Handle
        type="source"
        position={Position.Right}
        className="!h-2.5 !w-2.5 !border-2 !border-[var(--m3-card)] !bg-[var(--m3-primary)]"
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
      className="relative w-[256px] overflow-hidden rounded-[var(--gr-r-lg)] p-3.5"
      style={{
        backgroundColor: 'var(--gr-accent-soft)',
        border: '1.5px dashed var(--gr-accent)',
      }}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2.5 !w-2.5 !border-2 !border-[var(--m3-card)] !bg-[var(--m3-primary)]"
      />
      <div className="flex items-center justify-between gap-2">
        <span
          className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold text-[var(--gr-on-accent)]"
          style={{ background: 'var(--gr-accent)' }}
        >
          <Sparkles className="h-2.5 w-2.5" />
          AI 新增支线
        </span>
        <button
          type="button"
          onClick={() => onRemove(diff.id)}
          aria-label="移除新增建议任务"
          className="rounded-md p-1 text-[var(--m3-on-surface-muted)] transition-colors hover:bg-[var(--m3-danger-container)] hover:text-[var(--m3-danger)]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <p className="mt-2 line-clamp-2 text-[13.5px] font-semibold leading-snug text-[var(--m3-on-surface)]">
        {diff.title}
      </p>
      <p className="gr-v2-nums mt-2 text-[11px] font-medium text-[var(--m3-primary)]">
        新增建议 · {formatShortDate(diff.newDueDate ?? defaultGhostDueDate())} · {diff.plannedMinutes} 分钟
      </p>
      <Handle
        type="source"
        position={Position.Right}
        className="!h-2.5 !w-2.5 !border-2 !border-[var(--m3-card)] !bg-[var(--m3-primary)]"
      />
    </div>
  );
}

type DestinationNodeData = {
  dueDate: string;
  onTrack: boolean;
  /** 存在风险时展示的日期；缺省时沿用演示文案 */
  riskDate?: string;
};

function DestinationNode({ data }: NodeProps<Node<DestinationNodeData>>) {
  return (
    <div
      className="gr-v2-card w-[184px] rounded-[var(--gr-r-lg)] p-4 text-center"
      style={{
        borderColor: data.onTrack ? 'var(--gr-success-border)' : 'var(--gr-danger-border)',
      }}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2.5 !w-2.5 !border-2 !border-[var(--m3-card)] !bg-[var(--m3-success)]"
      />
      <div
        className="mx-auto flex h-10 w-10 items-center justify-center rounded-full"
        style={{
          backgroundColor: data.onTrack ? 'var(--m3-success-container)' : 'var(--m3-danger-container)',
          color: data.onTrack ? 'var(--m3-success)' : 'var(--m3-danger)',
        }}
      >
        <Flag className="h-4 w-4" />
      </div>
      <p className="mt-2 text-[13.5px] font-semibold text-[var(--m3-on-surface)]">
        {data.onTrack ? '预计准点达成' : '存在延期风险'}
      </p>
      <p
        className="gr-v2-mono mt-0.5 text-[11.5px] font-semibold"
        style={{ color: data.onTrack ? 'var(--m3-success)' : 'var(--m3-danger)' }}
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
 * 切换目标后按新节点范围重新适配视口。
 * v13 的 fitView 会排队到节点测量完成再执行；这里延后一帧调用，
 * 保证新目标的节点已写入 store，不会按上一个目标的范围计算。
 */
function FitViewOnGoalChange({ goalId }: { goalId: string }) {
  const { fitView } = useReactFlow();
  const fittedGoalId = useRef(goalId);

  useEffect(() => {
    // 首次适配由 <ReactFlow fitView> 完成；窄屏（md 以下）不显示桌面画布，无需适配
    // 测试环境（jsdom）没有 matchMedia，按桌面画布处理
    const desktopCanvasVisible = window.matchMedia?.('(min-width: 768px)')?.matches ?? true;
    if (fittedGoalId.current === goalId || !desktopCanvasVisible) {
      return undefined;
    }
    fittedGoalId.current = goalId;
    const frame = window.requestAnimationFrame(() => {
      void fitView({ ...FIT_VIEW_OPTIONS, duration: 420 });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [fitView, goalId]);

  return null;
}

/** 目标下还没有任何任务时的空状态：给出下一步，而不是展示「路线已锁定」 */
function EmptyRouteState({
  onAddFirstTask,
  onAskAssistant,
}: {
  onAddFirstTask?: () => void;
  onAskAssistant?: () => void;
}) {
  return (
    <div className="gr-v2-scroll flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-6 py-8">
      <div className="gr-v2-card w-full max-w-[420px] rounded-2xl p-6 text-center sm:p-8">
        <div
          className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl"
          style={{
            backgroundColor: 'var(--m3-primary-container)',
            color: 'var(--m3-on-primary-container)',
          }}
        >
          <GitBranch className="h-5 w-5" />
        </div>
        <h2 className="mt-4 text-[16px] font-semibold text-[var(--m3-on-surface)]">这个目标还没有排期任务</h2>
        <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--m3-on-surface-variant)]">
          {onAddFirstTask
            ? '先添加一个任务，或把可用时间告诉规划助手。助手生成的排期方案会先交给你确认，确认前不会改动计划。'
            : '让规划助手起草一份排期方案。方案会先交给你确认，确认前不会改动计划。'}
        </p>
        <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
          {onAddFirstTask && (
            <button
              type="button"
              onClick={onAddFirstTask}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-[13px] font-semibold text-[var(--gr-on-accent)] transition-opacity hover:opacity-90"
              style={{ background: 'var(--gr-accent)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              添加第一个任务
            </button>
          )}
          {onAskAssistant && (
            <button
              type="button"
              onClick={onAskAssistant}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-[13px] font-medium text-[var(--m3-on-surface)] transition-colors hover:bg-[var(--m3-surface-low)]"
              style={{ border: '1px solid var(--m3-hairline)' }}
            >
              <MessageSquare className="h-3.5 w-3.5" />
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
  const simulationEnabled = showSimulation ?? true;
  const dataLabels = labelsFromData ?? false;

  useEffect(() => {
    if (simStep === null) return undefined;
    if (simStep >= SIMULATION_STEPS.length - 1) {
      setMode('compare');
      const endTimer = window.setTimeout(() => setSimStep(null), 1800);
      return () => window.clearTimeout(endTimer);
    }
    const timer = window.setTimeout(() => setSimStep((s) => (s !== null ? s + 1 : null)), 850);
    return () => window.clearTimeout(timer);
  }, [simStep]);

  const startSimulation = () => {
    setMode('before');
    setSimStep(0);
  };

  const proposalOwnsGoal = proposal.goalId === goal.id;
  const showPendingGhost = proposal.status === 'PENDING_REVIEW' && proposalOwnsGoal;
  const ghostCreates = showPendingGhost ? proposal.diffs.filter((d) => d.operation === 'CREATE') : [];
  const updateMap = useMemo(
    () =>
      new Map<string, V2ProposalDiffItem>(
        showPendingGhost ? proposal.diffs.filter((d) => d.operation === 'UPDATE').map((d) => [d.title, d]) : [],
      ),
    [proposal.diffs, showPendingGhost],
  );

  const orderedTasks = useMemo(
    () =>
      [...tasks].sort((a, b) => {
        const rank = (s: TaskStatus) => (s === 'COMPLETED' ? 0 : s === 'IN_PROGRESS' ? 1 : s === 'BLOCKED' ? 2 : 3);
        return rank(a.status) - rank(b.status);
      }),
    [tasks],
  );

  const completedCount = tasks.filter((t) => t.status === 'COMPLETED').length;
  const extraTaskCount = Math.max(0, orderedTasks.length - 4);
  // 周负荷只取当前目标的口径：方案属于本目标时用方案值，否则按本目标任务的计划投入汇总
  const weeklyPlannedMinutes = proposalOwnsGoal
    ? proposal.weeklyPlannedMinutes
    : tasks.reduce((sum, task) => sum + task.plannedMinutes, 0);
  const loadPct =
    goal.weeklyCapacityMinutes > 0
      ? Math.min(100, Math.round((weeklyPlannedMinutes / goal.weeklyCapacityMinutes) * 100))
      : 0;

  const { nodes, edges } = useMemo(() => {
    const builtNodes: Node[] = [];

    // Architectural Stage Subflow Containers (Give the canvas rich spatial framing!)
    if (orderedTasks.length >= 4) {
      const lead = orderedTasks[0];
      const restStages = Array.from(new Set(orderedTasks.slice(1).map((task) => task.stageTitle)));
      builtNodes.push(
        {
          id: 'group-stage-1',
          type: 'stageGroup',
          position: { x: 315, y: 112 },
          draggable: false,
          selectable: false,
          zIndex: -1,
          data: {
            label: dataLabels ? (lead?.stageTitle ?? '任务') : '阶段一 · 契约与基础路由',
            subtitle: dataLabels && lead ? STATUS_STYLE[lead.status].label : dataLabels ? '' : '已锁定里程碑',
            width: 316,
            height: 220,
            accent: 'var(--gr-success-border)',
          },
        },
        {
          id: 'group-stage-2',
          type: 'stageGroup',
          position: { x: 670, y: 0 },
          draggable: false,
          selectable: false,
          zIndex: -1,
          data: {
            label: dataLabels
              ? restStages.length > 0
                ? restStages.join(' · ')
                : '后续任务'
              : '阶段二 · 数据持久化与 AI 改道推演区',
            subtitle: dataLabels ? `共 ${Math.max(0, orderedTasks.length - 1)} 项任务` : '动态改道区',
            width: 1125,
            height: Math.max(446, BRANCH_ROW_START_Y + (extraTaskCount + ghostCreates.length) * BRANCH_ROW_GAP),
            accent: 'var(--gr-info-border)',
          },
        },
      );
    }

    builtNodes.push({
      id: 'goal-root',
      type: 'goalRoot',
      position: { x: 20, y: 155 },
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
    const edgeViolet = readCssToken('--gr-violet');
    const edgeDanger = readCssToken('--gr-danger');
    const edgeLabelBg = readCssToken('--gr-surface');

    const builtEdges: Edge[] = [];
    if (orderedTasks.length === 0) {
      // 全新目标：待审的初始方案就是全部内容，新增任务直接连在起点与终点之间
      const shown = showPendingGhost && mode !== 'before' ? ghostCreates : [];
      const top = Math.max(0, 140 - ((shown.length - 1) * BRANCH_ROW_GAP) / 2);
      shown.forEach((diff, gIdx) => {
        const ghostId = `ghost-${diff.id}`;
        builtNodes.push({
          id: ghostId,
          type: 'ghostCreate',
          position: { x: 345, y: top + gIdx * BRANCH_ROW_GAP },
          draggable: true,
          data: { diff, onRemove: onRemoveGhostDiff },
        });
        builtEdges.push(
          {
            id: `e-root-${ghostId}`,
            source: 'goal-root',
            target: ghostId,
            animated: true,
            label: 'AI 新增支线',
            labelStyle: { fill: edgeViolet, fontSize: 11, fontWeight: 600 },
            labelBgStyle: { fill: edgeLabelBg, fillOpacity: 0.94 },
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
      const middle = shown.length > 0 ? top + 60 + ((shown.length - 1) * BRANCH_ROW_GAP) / 2 : 200;
      builtNodes.push({
        id: 'goal-destination',
        type: 'destination',
        position: { x: 760, y: middle - 36 },
        draggable: true,
        data: {
          dueDate: goal.dueDate,
          // 还没有任务，不存在逾期或受阻
          onTrack: true,
          riskDate: dataLabels ? goal.dueDate : undefined,
        },
      });
      return { nodes: builtNodes, edges: builtEdges };
    }
    const colPositions = [
      { x: 345, y: 162 },
      { x: 700, y: 162 },
      { x: 1118, y: 54 },
      { x: 1495, y: 162 },
      { x: 1118, y: 274 },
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
          onToggleComplete,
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
      const edgeColor = isDetour ? edgeViolet : orderedTasks[2].status === 'BLOCKED' ? edgeDanger : edgeAccent;
      builtEdges.push({
        id: 'e-1-2',
        source: orderedTasks[1].id,
        target: orderedTasks[2].id,
        animated: true,
        label: isDetour ? 'AI 顺延排障' : orderedTasks[2].status === 'BLOCKED' ? '当前受阻' : undefined,
        labelStyle: { fill: edgeColor, fontSize: 11, fontWeight: 600 },
        labelBgStyle: { fill: edgeLabelBg, fillOpacity: 0.94 },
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
          // 新增支线排在分支列所有已有任务之后，不与第 5 个及之后的任务同行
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
            label: 'AI 新增支线',
            labelStyle: { fill: edgeViolet, fontSize: 11, fontWeight: 600 },
            labelBgStyle: { fill: edgeLabelBg, fillOpacity: 0.94 },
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
    const destX = orderedTasks.length >= 4 ? 1850 : 365 + orderedTasks.length * 355;
    builtNodes.push({
      id: 'goal-destination',
      type: 'destination',
      position: { x: destX, y: 165 },
      draggable: true,
      data: {
        dueDate: goal.dueDate,
        // 接口构建按真实任务判断：存在受阻或逾期任务即提示风险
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

    return { nodes: builtNodes, edges: builtEdges };
  }, [
    completedCount,
    dark,
    ghostCreates,
    dataLabels,
    goal.category,
    goal.dueDate,
    goal.title,
    goal.weeklyCapacityMinutes,
    mode,
    onRemoveGhostDiff,
    onSelectTask,
    onToggleComplete,
    orderedTasks,
    weeklyPlannedMinutes,
    selectedTaskId,
    showPendingGhost,
    tasks.length,
    updateMap,
  ]);

  if (orderedTasks.length === 0 && !showPendingGhost) {
    return <EmptyRouteState onAddFirstTask={onAddFirstTask} onAskAssistant={onAskAssistant} />;
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {/* Desktop (>= md): Full-Viewport Interactive React Flow AI Route Graph */}
      <div className="relative hidden min-h-0 flex-1 md:block" aria-label="交互式路线星图画布">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          style={{ background: 'transparent' }}
          fitView
          fitViewOptions={FIT_VIEW_OPTIONS}
          minZoom={0.38}
          maxZoom={1.6}
          proOptions={{ hideAttribution: true }}
        >
          <FitViewOnGoalChange goalId={goal.id} />
          <Background
            variant={BackgroundVariant.Dots}
            bgColor="transparent"
            gap={22}
            size={1.4}
            color="var(--gr-border)"
          />
          <Controls showInteractive={false} />
          <MiniMap
            pannable
            zoomable
            nodeColor={(n) =>
              n.type === 'stageGroup'
                ? 'transparent'
                : n.type === 'ghostCreate'
                  ? 'var(--gr-violet)'
                  : n.type === 'destination'
                    ? 'var(--gr-success)'
                    : 'var(--gr-accent)'
            }
            maskColor="var(--gr-overlay)"
          />

          {/* Top-Center AI Simulation & Proposal Control Dock */}
          <Panel position="top-center" className="w-full max-w-[900px] px-4 pt-2">
            <div
              className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--gr-r-lg)] px-4 py-2.5"
              style={{
                backgroundColor: 'var(--gr-surface)',
                border: '1px solid var(--gr-border-strong)',
                boxShadow: 'var(--gr-shadow-popover)',
              }}
            >
              <div className="flex min-w-0 items-center gap-2.5 text-[12.5px]">
                <span
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[var(--gr-on-accent)]"
                  style={{ background: 'var(--gr-accent)' }}
                >
                  {simStep !== null ? <Cpu className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                </span>
                {simStep !== null ? (
                  <span className="gr-v2-mono font-semibold text-[var(--m3-primary)]">
                    {SIMULATION_STEPS[simStep]}
                  </span>
                ) : showPendingGhost ? (
                  <span className="font-semibold text-[var(--m3-on-surface)]">
                    AI 路线调优预览 · {proposal.diffs.length} 项变更 · 周负荷 {proposal.weeklyPlannedMinutes}/
                    {goal.weeklyCapacityMinutes} 分钟
                    {proposal.isStale ? ' · 目标已在生成后改动，请重新生成' : ''}
                  </span>
                ) : (
                  <span className="font-semibold text-[var(--m3-success)]">
                    当前路线已锁定同步 · 全部不变量守护中
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {showPendingGhost && (
                  <>
                    {simulationEnabled && (
                      <button
                        type="button"
                        onClick={startSimulation}
                        disabled={simStep !== null}
                        className="inline-flex items-center gap-1 rounded-xl bg-[var(--m3-surface-low)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--m3-on-surface)] transition-colors hover:bg-[var(--m3-surface-container)] disabled:opacity-50"
                        style={{ border: '1px solid var(--m3-hairline)' }}
                      >
                        <Play className="h-3 w-3 text-[var(--m3-primary)]" />
                        推演演示
                      </button>
                    )}

                    <div
                      className="inline-flex rounded-xl bg-[var(--m3-surface-low)] p-0.5 text-[12px] font-medium"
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
                            className="whitespace-nowrap rounded-lg px-2.5 py-1 transition-all"
                            style={{
                              backgroundColor: active ? 'var(--m3-card)' : 'transparent',
                              color: active ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-variant)',
                              boxShadow: active ? 'var(--m3-shadow-card)' : 'none',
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
                      className="rounded-xl px-2.5 py-1.5 text-[12px] font-medium text-[var(--m3-on-surface-variant)] transition-colors hover:bg-[var(--m3-surface-low)]"
                    >
                      放弃
                    </button>
                    <button
                      type="button"
                      onClick={onConfirmProposal}
                      className="rounded-xl px-3.5 py-1.5 text-[12px] font-semibold text-[var(--gr-on-accent)] shadow-sm transition-opacity hover:opacity-90"
                      style={{ background: 'var(--gr-accent)' }}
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
              className="flex items-center gap-4 rounded-[var(--gr-r-lg)] px-4 py-2.5 text-[11.5px]"
              style={{
                backgroundColor: 'var(--gr-surface)',
                border: '1px solid var(--gr-border)',
                boxShadow: 'var(--gr-shadow-card)',
              }}
            >
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[var(--gr-success)]" />
                <span className="font-medium text-[var(--gr-text)]">已完成节点锁定</span>
              </div>
              <span aria-hidden="true" className="h-3.5 w-[1px] bg-[var(--gr-border)]" />
              <div className="flex items-center gap-2">
                <span className="text-[var(--gr-text-muted)]">周预算负荷</span>
                <div className="h-1.5 w-20 overflow-hidden rounded-full bg-[var(--gr-surface-subtle)]">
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
          <div
            className="mb-4 space-y-2.5 rounded-[var(--gr-r-lg)] p-3.5"
            style={{
              backgroundColor: 'var(--gr-surface)',
              border: '1px solid var(--gr-border-strong)',
              boxShadow: 'var(--gr-shadow-card)',
            }}
          >
            <div className="flex items-center gap-2 text-[13px] font-semibold">
              <span className="flex h-5 w-5 items-center justify-center rounded-[var(--gr-r-xs)] bg-[var(--gr-accent)] text-[var(--gr-on-accent)]">
                <Sparkles className="h-3 w-3" />
              </span>
              <span>AI 路线调优预览 · {proposal.diffs.length} 项变更</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex rounded-lg bg-[var(--m3-surface-low)] p-0.5 text-[11.5px] font-medium">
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
                    className="rounded-md px-2 py-1"
                    style={{
                      backgroundColor: mode === item.id ? 'var(--m3-card)' : 'transparent',
                      color: mode === item.id ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-variant)',
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onRejectProposal}
                  className="rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--m3-on-surface-variant)]"
                >
                  放弃
                </button>
                <button
                  type="button"
                  onClick={onConfirmProposal}
                  className="rounded-lg px-3 py-1.5 text-[12px] font-semibold text-[var(--gr-on-accent)]"
                  style={{ background: 'var(--gr-accent)' }}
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
            style={{ background: 'var(--gr-accent)', opacity: 0.4 }}
          />
          {orderedTasks.map((task) => {
            const st = STATUS_STYLE[task.status];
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
                className="gr-v2-card relative rounded-2xl p-3.5"
                style={{ borderColor: showDiff ? 'var(--m3-ghost-border)' : st.border }}
              >
                <span
                  aria-hidden="true"
                  className="absolute -left-[18px] top-5 h-3 w-3 rounded-full border-2 border-[var(--m3-bg)]"
                  style={{ backgroundColor: st.color }}
                />
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[13.5px] font-semibold leading-snug text-[var(--m3-on-surface)]">{task.title}</p>
                  <span
                    className="shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                    style={{ color: st.color, backgroundColor: st.bg }}
                  >
                    {st.label}
                  </span>
                </div>
                {showDiff && ghostUpdate ? (
                  <p className="gr-v2-nums mt-2 inline-flex items-center gap-1 rounded-lg bg-[var(--m3-primary-container)] px-2 py-0.5 text-[11px] font-medium text-[var(--m3-on-primary-container)]">
                    {mode === 'compare' && (
                      <>
                        <span className="opacity-65 line-through">{formatShortDate(task.dueDate)}</span>
                        <ArrowRight className="h-3 w-3" />
                      </>
                    )}
                    <span>
                      {formatShortDate(ghostUpdate.newDueDate ?? task.dueDate)} · {ghostUpdate.plannedMinutes} 分钟
                    </span>
                  </p>
                ) : (
                  <p className="gr-v2-nums mt-1.5 text-[11.5px] text-[var(--m3-on-surface-muted)]">
                    {formatShortDate(task.dueDate)} 截止 · {task.actualMinutes} / {task.plannedMinutes} 分钟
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
                className="relative flex items-start justify-between gap-2 rounded-[var(--gr-r-lg)] p-3.5"
                style={{ backgroundColor: 'var(--gr-accent-soft)', border: '1.5px dashed var(--gr-accent)' }}
              >
                <span
                  aria-hidden="true"
                  className="absolute -left-[18px] top-5 flex h-3 w-3 items-center justify-center rounded-full bg-[var(--m3-primary)]"
                />
                <div className="min-w-0">
                  <p className="text-[13.5px] font-semibold leading-snug text-[var(--m3-on-surface)]">{diff.title}</p>
                  <p className="gr-v2-nums mt-1 text-[11px] font-medium text-[var(--m3-primary)]">
                    新增建议 · {formatShortDate(diff.newDueDate ?? defaultGhostDueDate())} · {diff.plannedMinutes} 分钟
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveGhostDiff(diff.id)}
                  aria-label="移除新增建议任务"
                  className="rounded-md p-1 text-[var(--m3-on-surface-muted)]"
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
