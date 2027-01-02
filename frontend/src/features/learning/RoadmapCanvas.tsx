// Copied from dhruvdankhara/roadmap-ai (README 声明 MIT，仓库无 LICENSE 文件)，src/Canvas.tsx，然后按 GoalRoute 适配。
/**
 * 学习路线 DAG 画布：起点 → 主话题 → 学习步骤圆节点，顶部采用正常文档流图例栏（零遮挡），
 * 默认聚焦起点与首个主话题区域并严格保证初始缩放 >= 0.85x，底部中文无 title 缩放控件避免英文提示与裁切。
 */
import {
  Background,
  BackgroundVariant,
  MarkerType,
  Panel,
  ReactFlow,
  useReactFlow,
  type Edge,
  type Node,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Crosshair, Maximize2, Minus, Plus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Subtopic } from './roadmapTypes';
import {
  RoadmapAnnotationNode,
  RoadmapCircleNode,
  RoadmapMainNode,
  RoadmapStartNode,
} from './RoadmapNodes';

const NODE_TYPES = {
  start: RoadmapStartNode,
  main: RoadmapMainNode,
  annotation: RoadmapAnnotationNode,
  circle: RoadmapCircleNode,
};

const FOCUS_FIT_OPTIONS = {
  padding: { top: 64, right: 44, bottom: 56, left: 44 },
  minZoom: 0.86,
  maxZoom: 0.9,
};

const OVERVIEW_FIT_OPTIONS = {
  padding: { top: 36, right: 36, bottom: 68, left: 36 },
  minZoom: 0.55,
  maxZoom: 0.95,
};

function RoadmapViewportControls({
  focusNodeIds,
  focusCenter,
  viewTrigger,
}: {
  focusNodeIds: string[];
  focusCenter: { x: number; y: number };
  viewTrigger: { mode: 'focus' | 'overview'; seq: number };
}) {
  const { fitView, getViewport, setCenter, zoomIn, zoomOut } = useReactFlow();
  const initializedRef = useRef(false);
  const lastSeqRef = useRef(0);

  const applyFocus = useCallback(
    (animate: boolean) => {
      const duration = animate ? 360 : 0;
      try {
        const result = fitView({
          ...(focusNodeIds.length > 0 ? { nodes: focusNodeIds.map((id) => ({ id })) } : {}),
          ...FOCUS_FIT_OPTIONS,
          duration,
        });
        Promise.resolve(result)
          .then(() => {
            const vp = getViewport();
            if (!vp || vp.zoom < 0.85 || vp.zoom > 0.92) {
              void setCenter(focusCenter.x, focusCenter.y, { zoom: 0.88, duration });
            }
          })
          .catch(() => {
            void setCenter(focusCenter.x, focusCenter.y, { zoom: 0.88, duration });
          });
      } catch {
        // jsdom fallback
      }
    },
    [fitView, focusCenter.x, focusCenter.y, focusNodeIds, getViewport, setCenter],
  );

  useEffect(() => {
    const animate = initializedRef.current;
    initializedRef.current = true;
    const frame = window.requestAnimationFrame(() => {
      applyFocus(animate);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [applyFocus]);

  useEffect(() => {
    if (viewTrigger.seq === 0 || viewTrigger.seq === lastSeqRef.current) return;
    lastSeqRef.current = viewTrigger.seq;
    if (viewTrigger.mode === 'overview') {
      try {
        void fitView({ ...OVERVIEW_FIT_OPTIONS, duration: 360 });
      } catch {
        // ignore in jsdom
      }
    } else {
      applyFocus(true);
    }
  }, [applyFocus, fitView, viewTrigger]);

  return (
    <Panel position="bottom-right" className="!m-3">
      <div
        role="group"
        aria-label="画布缩放控制"
        className="inline-flex items-center overflow-hidden rounded-[var(--gr-r-control)] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)]"
        style={{ boxShadow: 'var(--gr-shadow-control)' }}
      >
        <button
          type="button"
          aria-label="放大画布"
          onClick={() => void zoomIn({ duration: 200 })}
          className="inline-flex h-8 w-8 items-center justify-center border-r border-[var(--gr-border)] text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--gr-text)]"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="缩小画布"
          onClick={() => void zoomOut({ duration: 200 })}
          className="inline-flex h-8 w-8 items-center justify-center border-r border-[var(--gr-border)] text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--gr-text)]"
        >
          <Minus className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="适应视图"
          onClick={() => applyFocus(true)}
          className="inline-flex h-8 w-8 items-center justify-center text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--gr-text)]"
        >
          <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </Panel>
  );
}

interface RoadmapCanvasProps {
  nodes: Node[];
  edges: Edge[];
  dark: boolean;
  onSubtopicClick: (subtopic: Subtopic) => void;
}

export function RoadmapCanvas({ nodes, edges, dark: _dark, onSubtopicClick }: RoadmapCanvasProps) {
  const [viewTrigger, setViewTrigger] = useState<{ mode: 'focus' | 'overview'; seq: number }>({
    mode: 'focus',
    seq: 0,
  });

  const nodesWithClick = useMemo(
    () =>
      nodes.map((node) =>
        node.type === 'circle' ? { ...node, data: { ...node.data, onSubtopicClick } } : node,
      ),
    [nodes, onSubtopicClick],
  );

  // 聚焦画布顶标题 + 起点 + 首个主话题及其首步圆节点，保证标题零切顶且初始缩放 >= 0.86x
  const { focusNodeIds, focusCenter } = useMemo(() => {
    const annotationNode = nodes.find((n) => n.type === 'annotation');
    const startNode = nodes.find((n) => n.type === 'start');
    const firstMain = nodes.find((n) => n.type === 'main');
    const firstCircles = firstMain
      ? nodes.filter((n) => n.type === 'circle' && n.id.startsWith(`${firstMain.id}-sub-`)).slice(0, 1)
      : [];
    const picked = [annotationNode, startNode, firstMain, ...firstCircles].filter(
      (n): n is Node => Boolean(n),
    );
    if (picked.length === 0) {
      return { focusNodeIds: [], focusCenter: { x: 120, y: -90 } };
    }
    const cx = picked.reduce((sum, n) => sum + n.position.x + 110, 0) / picked.length;
    const minY = Math.min(...picked.map((n) => n.position.y));
    const maxY = Math.max(...picked.map((n) => n.position.y + 130));
    const cy = (minY + maxY) / 2 - 20;
    return {
      focusNodeIds: picked.map((n) => n.id),
      focusCenter: { x: cx, y: cy },
    };
  }, [nodes]);

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden" aria-label="学习路线图画布">
      {/* 正常文档流顶部图例栏 */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--gr-border)] bg-[var(--bg-surface)] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-3.5 text-[13px] text-[var(--gr-text-secondary)]">
          <span className="font-semibold text-[var(--gr-text)]">图例</span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: 'var(--gr-success)' }}
              aria-hidden="true"
            />
            <span>起点</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-[3px]"
              style={{ backgroundColor: 'var(--gr-accent)' }}
              aria-hidden="true"
            />
            <span>主话题</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{
                backgroundColor: 'var(--gr-accent-soft)',
                border: '1px solid var(--gr-accent)',
              }}
              aria-hidden="true"
            />
            <span>学习步骤</span>
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-0.5 text-[13px]">
            <button
              type="button"
              onClick={() => setViewTrigger((prev) => ({ mode: 'focus', seq: prev.seq + 1 }))}
              className="inline-flex items-center gap-1 rounded-[6px] px-2.5 py-0.5 font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--bg-surface)]"
            >
              <Crosshair className="h-3.5 w-3.5 text-[var(--gr-accent-text)]" aria-hidden="true" />
              <span>聚焦起点</span>
            </button>
            <button
              type="button"
              onClick={() => setViewTrigger((prev) => ({ mode: 'overview', seq: prev.seq + 1 }))}
              className="inline-flex items-center gap-1 rounded-[6px] px-2.5 py-0.5 font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--gr-text)]"
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>全景</span>
            </button>
          </div>
          <span className="hidden text-[13px] text-[var(--gr-text-muted)] xl:inline">
            拖拽平移 · 点击步骤节点查看详情
          </span>
        </div>
      </div>

      {/* 画布主体：默认聚焦起点附近 >= 0.88x，零蚂蚁字、零英文 title */}
      <div className="relative min-h-0 w-full flex-1">
        <ReactFlow
          nodes={nodesWithClick}
          edges={edges}
          nodeTypes={NODE_TYPES}
          defaultViewport={{ x: 240, y: 360, zoom: 0.88 }}
          minZoom={0.55}
          maxZoom={2}
          panOnScroll
          defaultEdgeOptions={{
            style: { strokeWidth: 2, stroke: 'var(--gr-accent)' },
            markerEnd: {
              type: MarkerType.ArrowClosed,
              color: 'var(--gr-accent)',
              width: 15,
              height: 15,
            },
          }}
          proOptions={{ hideAttribution: true }}
        >
          <RoadmapViewportControls
            focusNodeIds={focusNodeIds}
            focusCenter={focusCenter}
            viewTrigger={viewTrigger}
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
