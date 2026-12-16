// Copied from dhruvdankhara/roadmap-ai (README 声明 MIT，仓库无 LICENSE 文件)，src/Canvas.tsx，然后按 GoalRoute 适配。
/**
 * 学习路线 DAG 画布：起点 → 主话题 → 学习步骤圆节点，带图例。
 * 适配点：reactflow v12 → @xyflow/react v13；节点类型用 RoadmapNodes 中的 GoalRoute 版本；
 * 图例与配色改为主题 token + 中文；画布高度由父容器决定（不再 h-screen）。
 */
import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  Panel,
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

interface RoadmapCanvasProps {
  nodes: Node[];
  edges: Edge[];
  dark: boolean;
  onSubtopicClick: (subtopic: Subtopic) => void;
}

export function RoadmapCanvas({ nodes, edges, dark, onSubtopicClick }: RoadmapCanvasProps) {
  const nodesWithClick = useMemo(
    () => nodes.map((node) => (node.type === 'circle' ? { ...node, data: { ...node.data, onSubtopicClick } } : node)),
    [nodes, onSubtopicClick],
  );

  const onInit = (instance: ReactFlowInstance<Node, Edge>) => {
    // 与上游一致：画布就绪后把起点与标题纳入视口
    instance.fitView({
      nodes: [{ id: '0' }, { id: 'anotation-node' }],
      duration: 800,
      padding: 0.25,
    });
  };

  return (
    <div className="relative h-full w-full" aria-label="学习路线图画布">
      <ReactFlow
        nodes={nodesWithClick}
        edges={edges}
        nodeTypes={NODE_TYPES}
        attributionPosition="bottom-left"
        minZoom={0.1}
        maxZoom={2}
        panOnScroll
        fitView
        fitViewOptions={{ padding: { top: 24, right: 32, bottom: 32, left: 32 }, maxZoom: 1 }}
        defaultEdgeOptions={{
          style: { strokeWidth: 12, stroke: 'var(--m3-primary)' },
          markerEnd: { type: MarkerType.ArrowClosed, color: 'var(--m3-primary)', width: 15, height: 15 },
        }}
        proOptions={{ hideAttribution: true }}
        onInit={onInit}
      >
        <Controls showInteractive={false} />
        <Background variant={BackgroundVariant.Lines} bgColor="transparent" gap={24} size={1} color={dark ? 'rgba(148, 163, 184, 0.18)' : 'rgba(37, 99, 235, 0.16)'} />

        <Panel position="top-right" className="gr-v2-card rounded-xl p-4">
          <h3 className="mb-2 text-sm font-semibold text-[var(--m3-on-surface)]">图例</h3>
          <div className="space-y-1 text-xs text-[var(--m3-on-surface-variant)]">
            <div className="flex items-center gap-2">
              <div className="h-3 w-3 rounded-full" style={{ backgroundColor: 'var(--m3-success)' }} />
              <span>起点</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="h-3 w-3 rounded" style={{ backgroundColor: 'var(--m3-primary)' }} />
              <span>主话题</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="h-3 w-3 rounded-full" style={{ backgroundColor: 'var(--m3-primary-container)', border: '1px solid var(--m3-primary)' }} />
              <span>学习步骤</span>
            </div>
          </div>
        </Panel>
      </ReactFlow>
    </div>
  );
}
