// Copied from llm-agent-x/llm-agent-x (MIT)，mission-control-ui/src/app/components/DAGView.tsx（CustomTaskNode / DAGView）与 StatusBadge.tsx，然后按 GoalRoute 适配。
/**
 * 实时任务 DAG 图：父子关系虚线、任务依赖实线，支持「上下 / 左右」两种布局与 MiniMap。
 * 适配点：reactflow v11 + dagre → @xyflow/react v13 + taskDagLayout 纯函数布局；
 * zinc 写死配色 → 主题 token；状态文案中文化；图标 lucide-react。
 */
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MiniMap,
  Panel,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { CircleCheck, CirclePause, CircleX, Clock, GitBranch, HelpCircle, Lightbulb, LoaderCircle, Network, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { buildTaskDagEdges, getLayoutedElements, type LayoutDirection } from './taskDagLayout';
import type { CurrentQuestion, HumanDirective, TaskDagTask } from './taskDagTypes';

/* ---------------- StatusBadge（上游 StatusBadge.tsx）---------------- */

const STATUS_CONFIG: Record<string, { icon: ReactNode; color: string; label: string }> = {
  pending: { icon: <Clock size={14} />, color: 'var(--m3-on-surface-muted)', label: '待处理' },
  running: { icon: <LoaderCircle size={14} className="animate-spin" />, color: 'var(--m3-primary)', label: '运行中' },
  complete: { icon: <CircleCheck size={14} />, color: 'var(--m3-success)', label: '已完成' },
  failed: { icon: <CircleX size={14} />, color: 'var(--m3-danger)', label: '失败' },
  paused_by_human: { icon: <CirclePause size={14} />, color: 'var(--m3-warning)', label: '已暂停' },
  planning: { icon: <Sparkles size={14} />, color: 'var(--m3-primary)', label: '规划中' },
  proposing: { icon: <Lightbulb size={14} />, color: 'var(--m3-warning)', label: '提案中' },
  waiting_for_children: { icon: <Network size={14} />, color: 'var(--m3-primary)', label: '等待子任务' },
  waiting_for_user_response: { icon: <HelpCircle size={14} />, color: 'var(--m3-warning)', label: '等待用户回答' },
};

export function TaskDagStatusBadge({ status }: { status: string }) {
  const config = STATUS_CONFIG[status] ?? STATUS_CONFIG.pending;
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium"
      style={{ color: config.color, backgroundColor: 'var(--m3-surface-low)' }}
      data-status={status}
    >
      {config.icon}
      <span>{config.label}</span>
    </span>
  );
}

/* ---------------- CustomTaskNode（上游 DAGView.tsx 内联组件）---------------- */

type CustomTaskNodeData = {
  id: string;
  desc: string;
  status: string;
  humanDirective: HumanDirective | null;
  currentQuestion: CurrentQuestion | null;
  tags: string[];
  isHovered: boolean;
  onFocus: (id: string) => void;
  onHover: (id: string | null) => void;
}

function CustomTaskNode({ data, selected }: NodeProps<Node<CustomTaskNodeData>>) {
  const borderColor = data.isHovered ? 'var(--m3-warning)' : selected ? 'var(--m3-primary)' : 'var(--m3-hairline-strong)';
  return (
    <div
      className="gr-v2-card relative w-[250px] rounded-lg border-2 px-4 py-2 transition-colors"
      style={{ borderColor }}
      onMouseEnter={() => data.onHover(data.id)}
      onMouseLeave={() => data.onHover(null)}
    >
      <Handle type="target" position={Position.Top} className="!bg-[var(--m3-on-surface-muted)]" />

      {/* 聚焦按钮：悬停时出现 */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          data.onFocus(data.id);
        }}
        aria-label={`聚焦任务 ${data.id} 及其子任务`}
        className="absolute -right-2 -top-2 rounded-full border-2 p-1.5 opacity-0 transition-opacity hover:opacity-100 group-hover:opacity-100"
        style={{ backgroundColor: 'var(--m3-surface-low)', borderColor: 'var(--m3-card)', color: 'var(--m3-on-surface-variant)' }}
      >
        <GitBranch size={14} />
      </button>

      <div className="mb-1 flex items-center justify-between gap-2">
        <div className="gr-v2-mono max-w-[120px] truncate text-xs text-[var(--m3-on-surface-muted)]">{data.id}</div>
        <TaskDagStatusBadge status={data.status} />
      </div>
      <div className="whitespace-pre-wrap text-sm font-semibold text-[var(--m3-on-surface)]">{data.desc}</div>
      {data.tags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {data.tags.map((tag) => (
            <span key={tag} className="gr-v2-mono rounded bg-[var(--m3-surface-low)] px-1.5 py-0.5 text-[10px] text-[var(--m3-on-surface-variant)]">
              #{tag}
            </span>
          ))}
        </div>
      )}
      {data.humanDirective?.instruction && (
        <div className="mt-2 rounded-md bg-[var(--m3-primary-container)] p-1 text-xs text-[var(--m3-on-primary-container)]">
          人工指令：{data.humanDirective.instruction.slice(0, 50)}…
        </div>
      )}
      {data.currentQuestion?.question && (
        <div className="mt-2 rounded-md bg-[var(--m3-warning-container)] p-1 text-xs text-[var(--m3-on-surface)]">
          提问：{data.currentQuestion.question.slice(0, 50)}…
        </div>
      )}
      <Handle type="source" position={Position.Bottom} className="!bg-[var(--m3-on-surface-muted)]" />
    </div>
  );
}

const NODE_TYPES = { customTaskNode: CustomTaskNode };

/* ---------------- DAGView ---------------- */

interface TaskDagViewProps {
  tasks: TaskDagTask[];
  selectedTaskId: string | null;
  onSelectTask: (id: string) => void;
  hoveredTaskId: string | null;
  onHoverTask: (id: string | null) => void;
  onFocusTask: (id: string) => void;
  dark: boolean;
}

export function TaskDagView({ tasks, selectedTaskId, onSelectTask, hoveredTaskId, onHoverTask, onFocusTask, dark }: TaskDagViewProps) {
  const [nodes, setNodes, onNodesChange] = useNodesState<Node<CustomTaskNodeData>>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([] as Edge[]);
  const [layoutDirection, setLayoutDirection] = useState<LayoutDirection>('TB');
  const layouted = useRef(false);

  const taskEdges = useMemo(() => buildTaskDagEdges(tasks), [tasks]);

  useEffect(() => {
    if (!tasks) return;
    layouted.current = false;
    setNodes(
      tasks.map((task) => ({
        id: task.id,
        selected: task.id === selectedTaskId,
        position: { x: 0, y: 0 },
        type: 'customTaskNode',
        data: {
          id: task.id,
          desc: task.desc || '',
          status: task.status || '',
          humanDirective: task.humanDirective ?? null,
          currentQuestion: task.currentQuestion ?? null,
          tags: task.tags || [],
          isHovered: task.id === hoveredTaskId,
          onHover: onHoverTask,
          onFocus: onFocusTask,
        },
      })),
    );
    setEdges(taskEdges);
  }, [tasks, selectedTaskId, hoveredTaskId, setNodes, setEdges, onHoverTask, onFocusTask, taskEdges]);

  useEffect(() => {
    if (nodes.length === 0 || layouted.current) return;
    const { nodes: finalNodes } = getLayoutedElements(nodes, edges, layoutDirection);
    setNodes(finalNodes);
    layouted.current = true;
  }, [nodes, edges, layoutDirection, setNodes]);

  const switchDirection = (direction: LayoutDirection) => {
    layouted.current = false;
    setLayoutDirection(direction);
  };

  return (
    <div className="flex h-full min-h-[480px] flex-grow rounded-lg border" style={{ borderColor: 'var(--m3-hairline)' }} aria-label="任务依赖关系图">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        nodeTypes={NODE_TYPES}
        fitView
        fitViewOptions={{ padding: { top: 24, right: 32, bottom: 32, left: 32 } }}
        proOptions={{ hideAttribution: true }}
        selectionOnDrag
        panOnDrag={[1, 2]}
        onNodeClick={(_, node) => onSelectTask(node.id)}
      >
        <MiniMap nodeStrokeWidth={3} zoomable pannable nodeColor={() => 'var(--m3-primary)'} maskColor={dark ? 'rgba(5, 8, 20, 0.72)' : 'rgba(238, 244, 252, 0.72)'} />
        <Controls showInteractive={false} />
        <Background variant={BackgroundVariant.Dots} gap={12} size={1} color={dark ? 'rgba(148, 163, 184, 0.24)' : 'rgba(37, 99, 235, 0.22)'} />
        <Panel position="top-right" className="gr-v2-card rounded-md p-2 shadow-lg">
          <h3 className="mb-2 text-sm font-semibold text-[var(--m3-on-surface)]">布局方向</h3>
          <div className="flex gap-2">
            {(
              [
                { id: 'TB', label: '自上而下' },
                { id: 'LR', label: '从左到右' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => switchDirection(item.id)}
                aria-pressed={layoutDirection === item.id}
                className="rounded-md px-3 py-1 text-xs transition-colors"
                style={{
                  backgroundColor: layoutDirection === item.id ? 'var(--m3-primary)' : 'var(--m3-surface-low)',
                  color: layoutDirection === item.id ? 'var(--m3-on-primary)' : 'var(--m3-on-surface-variant)',
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
        </Panel>
      </ReactFlow>
    </div>
  );
}
