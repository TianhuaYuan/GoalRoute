// Copied from llm-agent-x/llm-agent-x (MIT)，mission-control-ui/src/app/components/DAGView.tsx（CustomTaskNode / DAGView）与 StatusBadge.tsx，然后按 GoalRoute 适配。
/**
 * 实时任务 DAG 图：父子关系虚线、任务依赖实线，支持「上下 / 左右」两种布局与 MiniMap。
 */
import {
  Background,
  BackgroundVariant,
  Handle,
  MiniMap,
  Panel,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  CircleCheck,
  CirclePause,
  CircleX,
  Clock,
  GitBranch,
  HelpCircle,
  Lightbulb,
  LoaderCircle,
  Maximize2,
  Minus,
  Network,
  Plus,
  Sparkles,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { buildTaskDagEdges, getLayoutedElements, type LayoutDirection } from './taskDagLayout';
import type { CurrentQuestion, HumanDirective, TaskDagTask } from './taskDagTypes';

const STATUS_CONFIG: Record<string, { icon: ReactNode; color: string; label: string }> = {
  pending: { icon: <Clock size={14} />, color: 'var(--gr-text-muted)', label: '待处理' },
  running: {
    icon: <LoaderCircle size={14} className="animate-spin" />,
    color: 'var(--gr-accent-text)',
    label: '运行中',
  },
  complete: { icon: <CircleCheck size={14} />, color: 'var(--gr-success)', label: '已完成' },
  failed: { icon: <CircleX size={14} />, color: 'var(--gr-danger)', label: '失败' },
  paused_by_human: { icon: <CirclePause size={14} />, color: 'var(--gr-warning)', label: '已暂停' },
  planning: { icon: <Sparkles size={14} />, color: 'var(--gr-ai-text)', label: '规划中' },
  proposing: { icon: <Lightbulb size={14} />, color: 'var(--gr-warning)', label: '提案中' },
  waiting_for_children: {
    icon: <Network size={14} />,
    color: 'var(--gr-accent-text)',
    label: '等待子任务',
  },
  waiting_for_user_response: {
    icon: <HelpCircle size={14} />,
    color: 'var(--gr-warning)',
    label: '等待用户回答',
  },
};

export function TaskDagStatusBadge({ status }: { status: string }) {
  const config = STATUS_CONFIG[status] ?? STATUS_CONFIG.pending;
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[13px] font-medium"
      style={{ color: config.color }}
      data-status={status}
    >
      {config.icon}
      <span>{config.label}</span>
    </span>
  );
}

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
};

function CustomTaskNode({ data, selected }: NodeProps<Node<CustomTaskNodeData>>) {
  const borderColor = data.isHovered
    ? 'var(--gr-warning)'
    : selected
      ? 'var(--gr-accent)'
      : 'var(--gr-border-strong)';
  return (
    <div
      className="gr-surface-card relative w-[264px] rounded-[var(--gr-r-card)] border-2 px-4 py-3 transition-colors"
      style={{ borderColor }}
      onMouseEnter={() => data.onHover(data.id)}
      onMouseLeave={() => data.onHover(null)}
    >
      <Handle type="target" position={Position.Top} className="!bg-[var(--gr-text-muted)]" />

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          data.onFocus(data.id);
        }}
        aria-label={`聚焦任务 ${data.id} 及其子任务`}
        className="absolute -right-2 -top-2 rounded-full border-2 border-[var(--bg-surface)] bg-[var(--bg-elevated)] p-1.5 text-[var(--gr-text-secondary)] opacity-0 transition-opacity hover:opacity-100 group-hover:opacity-100"
      >
        <GitBranch size={14} />
      </button>

      <div className="mb-1.5 flex items-center justify-between gap-2">
        <div className="gr-v2-mono max-w-[110px] truncate text-[13px] text-[var(--gr-text-muted)]">
          {data.id}
        </div>
        <TaskDagStatusBadge status={data.status} />
      </div>
      <div className="whitespace-pre-wrap text-[14.5px] font-semibold text-[var(--gr-text)]">
        {data.desc}
      </div>
      {data.tags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {data.tags.map((tag) => (
            <span
              key={tag}
              className="gr-v2-mono rounded bg-[var(--bg-elevated)] px-2 py-0.5 text-[13px] text-[var(--gr-text-secondary)]"
            >
              #{tag}
            </span>
          ))}
        </div>
      )}
      {data.humanDirective?.instruction && (
        <div
          className="mt-2 rounded-md p-2 text-[13px]"
          style={{
            backgroundColor: 'var(--gr-accent-soft)',
            color: 'var(--gr-accent-text)',
          }}
        >
          人工指令：{data.humanDirective.instruction.slice(0, 50)}…
        </div>
      )}
      {data.currentQuestion?.question && (
        <div
          className="mt-2 rounded-md p-2 text-[13px] text-[var(--gr-text)]"
          style={{ backgroundColor: 'var(--gr-warning-soft)' }}
        >
          提问：{data.currentQuestion.question.slice(0, 50)}…
        </div>
      )}
      <Handle type="source" position={Position.Bottom} className="!bg-[var(--gr-text-muted)]" />
    </div>
  );
}

const NODE_TYPES = { customTaskNode: CustomTaskNode };

function DagZoomControls() {
  const { zoomIn, zoomOut, fitView } = useReactFlow();
  return (
    <Panel position="bottom-left" className="!m-3">
      <div
        role="group"
        aria-label="任务图缩放控制"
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
          aria-label="适应视图"
          onClick={() => void fitView({ padding: { top: 24, right: 32, bottom: 32, left: 32 }, duration: 240 })}
          className="inline-flex h-8 w-8 items-center justify-center text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--gr-text)]"
        >
          <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </Panel>
  );
}

interface TaskDagViewProps {
  tasks: TaskDagTask[];
  selectedTaskId: string | null;
  onSelectTask: (id: string) => void;
  hoveredTaskId: string | null;
  onHoverTask: (id: string | null) => void;
  onFocusTask: (id: string) => void;
  dark: boolean;
}

export function TaskDagView({
  tasks,
  selectedTaskId,
  onSelectTask,
  hoveredTaskId,
  onHoverTask,
  onFocusTask,
  dark: _dark,
}: TaskDagViewProps) {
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
  }, [
    tasks,
    selectedTaskId,
    hoveredTaskId,
    setNodes,
    setEdges,
    onHoverTask,
    onFocusTask,
    taskEdges,
  ]);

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
    <div
      className="flex h-full min-h-[480px] flex-grow rounded-[var(--gr-r-card)] border border-[var(--gr-border)]"
      aria-label="任务依赖关系图"
    >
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
        <MiniMap
          nodeStrokeWidth={3}
          zoomable
          pannable
          nodeColor={() => 'var(--gr-accent)'}
          maskColor="var(--gr-overlay)"
        />
        <DagZoomControls />
        <Background variant={BackgroundVariant.Dots} gap={12} size={1} color="var(--gr-border)" />
        <Panel
          position="top-right"
          className="gr-surface-card rounded-[var(--gr-r-control)] p-3 shadow-lg"
        >
          <h3 className="mb-2 text-[14px] font-semibold text-[var(--gr-text)]">布局方向</h3>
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
                className="rounded-[var(--gr-r-control)] px-3 py-1 text-[13px] font-medium transition-colors"
                style={{
                  backgroundColor:
                    layoutDirection === item.id ? 'var(--gr-cta-bg)' : 'var(--bg-elevated)',
                  color:
                    layoutDirection === item.id
                      ? 'var(--gr-cta-fg)'
                      : 'var(--gr-text-secondary)',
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
