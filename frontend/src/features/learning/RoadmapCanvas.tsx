// Copied from dhruvdankhara/roadmap-ai (README 声明 MIT，仓库无 LICENSE 文件)，src/Canvas.tsx，然后按 GoalRoute 适配。
/**
 * 学习路线 DAG 画布：起点 → 主话题 → 学习步骤圆节点，顶部采用正常文档流图例栏（零遮挡），
 * 底部水平缩放条配合安全 fitView padding，避免压住画布节点或被底边裁切。
 */
import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  ReactFlow,
  type Edge,
  type Node,
  type ReactFlowInstance,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useMemo } from 'react';
import type { Subtopic } from './roadmapTypes';
import { RoadmapAnnotationNode, RoadmapCircleNode, RoadmapMainNode, RoadmapStartNode } from './RoadmapNodes';

const NODE_TYPES = {
  start: RoadmapStartNode,
  main: RoadmapMainNode,
  annotation: RoadmapAnnotationNode,
  circle: RoadmapCircleNode,
};

const SAFE_FIT_VIEW_OPTIONS = {
  padding: { top: '28px', right: '32px', bottom: '68px', left: '32px' } as const,
  maxZoom: 0.9,
};

interface RoadmapCanvasProps {
  nodes: Node[];
  edges: Edge[];
  dark: boolean;
  onSubtopicClick: (subtopic: Subtopic) => void;
}

export function RoadmapCanvas({ nodes, edges, dark: _dark, onSubtopicClick }: RoadmapCanvasProps) {
  const nodesWithClick = useMemo(
    () => nodes.map((node) => (node.type === 'circle' ? { ...node, data: { ...node.data, onSubtopicClick } } : node)),
    [nodes, onSubtopicClick],
  );

  const onInit = (instance: ReactFlowInstance<Node, Edge>) => {
    instance.fitView({
      ...SAFE_FIT_VIEW_OPTIONS,
      duration: 400,
    });
  };

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden" aria-label="学习路线图画布">
      {/* 正常文档流顶部图例栏：绝不以 absolute 悬浮压住画布节点 */}
      <div
        className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-[var(--bg-surface,var(--gr-surface))] px-3.5 py-2"
        style={{ borderColor: 'var(--gr-border, var(--m3-hairline))' }}
      >
        <div className="flex flex-wrap items-center gap-3 text-[11.5px] text-[var(--m3-on-surface-variant)]">
          <span className="font-medium text-[var(--m3-on-surface)]">图例</span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: 'var(--m3-success)' }}
              aria-hidden="true"
            />
            <span>起点</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-[3px]"
              style={{ backgroundColor: 'var(--m3-primary)' }}
              aria-hidden="true"
            />
            <span>主话题</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{
                backgroundColor: 'var(--m3-primary-container)',
                border: '1px solid var(--m3-primary)',
              }}
              aria-hidden="true"
            />
            <span>学习步骤</span>
          </span>
        </div>
        <span className="hidden text-[11px] text-[var(--m3-on-surface-muted)] sm:inline">
          拖拽平移 · 点击步骤节点查看详情
        </span>
      </div>

      {/* 画布主体：底部预留安全 fitView padding，水平缩放条靠右下避让节点与底边 */}
      <div className="relative min-h-0 w-full flex-1">
        <ReactFlow
          nodes={nodesWithClick}
          edges={edges}
          nodeTypes={NODE_TYPES}
          attributionPosition="bottom-left"
          minZoom={0.15}
          maxZoom={2}
          panOnScroll
          fitView
          fitViewOptions={SAFE_FIT_VIEW_OPTIONS}
          defaultEdgeOptions={{
            style: { strokeWidth: 2, stroke: 'var(--m3-primary)' },
            markerEnd: { type: MarkerType.ArrowClosed, color: 'var(--m3-primary)', width: 15, height: 15 },
          }}
          proOptions={{ hideAttribution: true }}
          onInit={onInit}
        >
          <Controls
            showInteractive={false}
            position="bottom-right"
            orientation="horizontal"
            className="!m-3"
          />
          <Background
            variant={BackgroundVariant.Lines}
            bgColor="transparent"
            gap={24}
            size={1}
            color="var(--gr-border)"
          />
        </ReactFlow>
      </div>
    </div>
  );
}
