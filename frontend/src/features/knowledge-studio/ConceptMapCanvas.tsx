import '@xyflow/react/dist/style.css';
import {
  Background,
  BackgroundVariant,
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  getBezierPath,
  useNodesInitialized,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type EdgeTypes,
  type FitViewOptions,
  type Node,
  type NodeProps,
  type NodeTypes,
} from '@xyflow/react';
import {
  ArrowUpRight,
  FileText,
  Headphones,
  Maximize2,
  Network,
  Volume2,
} from 'lucide-react';
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import type { ConceptMapCanvasProps, DojoConcept } from './types';

const IS_JSDOM =
  typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);

const NODE_WIDTH = 252;
const NODE_HEIGHT = 108;
const GAP_X = 108;
const GAP_Y = 44;

/**
 * @xyflow/react v13 treats bare numbers in padding as pixels (e.g. 0.12 -> 0px).
 * Always pass an explicit per-side pixel object and keep zoom >= 0.97x so
 * scaled 14px titles stay >= 13.5px and 13.5px labels stay >= 13.1px.
 */
const BASE_FIT_VIEW_OPTIONS: FitViewOptions = {
  padding: { top: 24, right: 28, bottom: 24, left: 28 },
  minZoom: 0.97,
  maxZoom: 1.05,
};

const OUTER_LOOP_FIT_VIEW_OPTIONS: FitViewOptions = {
  padding: { top: 24, right: 92, bottom: 24, left: 24 },
  minZoom: 0.97,
  maxZoom: 1.05,
};

const HIDDEN_HANDLE_STYLE = {
  width: 8,
  height: 8,
  opacity: 0,
  border: 0,
  background: 'transparent',
  pointerEvents: 'none' as const,
};

interface MasteryVisual {
  label: string;
  barColor: string;
  textColor: string;
  softBg: string;
  borderColor: string;
}

function getMasteryVisual(mastery: number): MasteryVisual {
  const pct = Math.round(Math.max(0, Math.min(1, mastery)) * 100);
  if (pct >= 80) {
    return {
      label: '掌握扎实',
      barColor: 'var(--gr-emerald)',
      textColor: 'var(--gr-emerald)',
      softBg: 'var(--gr-emerald-soft)',
      borderColor: 'var(--gr-emerald-border)',
    };
  }
  if (pct >= 55) {
    return {
      label: '稳步推进',
      barColor: 'var(--gr-amber)',
      textColor: 'var(--gr-amber)',
      softBg: 'var(--gr-amber-soft)',
      borderColor: 'var(--gr-amber-border)',
    };
  }
  return {
    label: '重点巩固',
    barColor: 'var(--gr-ai)',
    textColor: 'var(--gr-ai-hover)',
    softBg: 'var(--gr-ai-soft)',
    borderColor: 'var(--gr-ai-border)',
  };
}

interface LayoutSlot {
  x: number;
  y: number;
  row: number;
  col: number;
  centerX: number;
  centerY: number;
}

function computeConceptLayout(concepts: DojoConcept[]): Map<string, LayoutSlot> {
  const slots = new Map<string, LayoutSlot>();
  if (concepts.length === 0) return slots;

  const columns = concepts.length > 6 ? 3 : 2;
  const fullRowWidth = columns * NODE_WIDTH + (columns - 1) * GAP_X;
  const totalRows = Math.ceil(concepts.length / columns);

  concepts.forEach((concept, index) => {
    const row = Math.floor(index / columns);
    const col = index % columns;
    const isLastRow = row === totalRows - 1;
    const countInRow = isLastRow ? concepts.length - row * columns : columns;
    const rowWidth = countInRow * NODE_WIDTH + (countInRow - 1) * GAP_X;
    const rowOffsetX = countInRow < columns ? Math.round((fullRowWidth - rowWidth) / 2) : 0;

    const x = rowOffsetX + col * (NODE_WIDTH + GAP_X);
    const y = row * (NODE_HEIGHT + GAP_Y);

    slots.set(concept.id, {
      x,
      y,
      row,
      col,
      centerX: x + NODE_WIDTH / 2,
      centerY: y + NODE_HEIGHT / 2,
    });
  });

  return slots;
}

interface EdgeHandlePair {
  sourceHandle: string;
  targetHandle: string;
  outerLoopSide?: 'left' | 'right';
  isDiagonalSkip?: boolean;
}

function pickEdgeHandles(source: LayoutSlot, target: LayoutSlot): EdgeHandlePair {
  if (source.row === target.row) {
    return target.x >= source.x
      ? { sourceHandle: 'source-right', targetHandle: 'target-left' }
      : { sourceHandle: 'source-left', targetHandle: 'target-right' };
  }

  const rowDiff = Math.abs(target.row - source.row);
  if (rowDiff >= 2 && Math.abs(target.x - source.x) < NODE_WIDTH * 0.78) {
    if (source.x >= NODE_WIDTH * 0.65) {
      return {
        sourceHandle: 'source-right',
        targetHandle: 'target-right',
        outerLoopSide: 'right',
      };
    }
    return {
      sourceHandle: 'source-left',
      targetHandle: 'target-left',
      outerLoopSide: 'left',
    };
  }

  if (target.row > source.row) {
    return {
      sourceHandle: 'source-bottom',
      targetHandle: 'target-top',
      isDiagonalSkip: rowDiff >= 2,
    };
  }
  return {
    sourceHandle: 'source-top',
    targetHandle: 'target-bottom',
    isDiagonalSkip: rowDiff >= 2,
  };
}

interface BoxRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function rectsOverlap(a: BoxRect, b: BoxRect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function getHandleAnchor(slot: LayoutSlot, handleId: string): { x: number; y: number } {
  if (handleId.endsWith('top')) return { x: slot.x + NODE_WIDTH / 2, y: slot.y };
  if (handleId.endsWith('bottom')) return { x: slot.x + NODE_WIDTH / 2, y: slot.y + NODE_HEIGHT };
  if (handleId.endsWith('left')) return { x: slot.x, y: slot.y + NODE_HEIGHT / 2 };
  return { x: slot.x + NODE_WIDTH, y: slot.y + NODE_HEIGHT / 2 };
}

function estimateLabelBox(cx: number, cy: number, label: string): BoxRect {
  const halfW = Math.max(28, Math.ceil((label.length * 14 + 22) / 2));
  const halfH = 15;
  return {
    left: cx - halfW,
    right: cx + halfW,
    top: cy - halfH,
    bottom: cy + halfH,
  };
}

const LABEL_NUDGE_CANDIDATES: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [0, -34],
  [0, 34],
  [0, -48],
  [0, 48],
  [40, 0],
  [-40, 0],
  [40, -34],
  [-40, -34],
  [40, 34],
  [-40, 34],
  [0, -64],
  [0, 64],
];

interface ConceptNodeData extends Record<string, unknown> {
  concept: DojoConcept;
  selected: boolean;
  highlighted: boolean;
  podcastPlaying: boolean;
  onSelect: (conceptId: string) => void;
}

type ConceptFlowNode = Node<ConceptNodeData, 'concept'>;

const ConceptNode = memo(function ConceptNode({ data }: NodeProps<ConceptFlowNode>) {
  const { concept, selected, highlighted, podcastPlaying, onSelect } = data;
  const pct = Math.round(Math.max(0, Math.min(1, concept.mastery)) * 100);
  const visual = getMasteryVisual(concept.mastery);
  const isActivelySpeaking = highlighted && podcastPlaying;

  const borderColor = isActivelySpeaking
    ? 'var(--gr-accent)'
    : selected
      ? 'var(--gr-accent-border)'
      : 'var(--gr-border)';

  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={`${concept.label}，${concept.stageTitle}，掌握度 ${pct}%`}
      data-highlighted={isActivelySpeaking ? 'true' : 'false'}
      data-selected={selected ? 'true' : 'false'}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(concept.id);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelect(concept.id);
        }
      }}
      className="ks-concept-node relative flex min-h-[108px] w-[252px] cursor-pointer flex-col justify-between rounded-[var(--gr-r-card)] border px-3 py-2.5 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2"
      style={{
        backgroundColor: selected ? 'var(--bg-elevated)' : 'var(--bg-surface)',
        borderColor,
        boxShadow:
          selected && !isActivelySpeaking
            ? '0 0 0 1.5px var(--gr-accent-border), var(--gr-shadow-card)'
            : 'var(--gr-shadow-card)',
      }}
    >
      {/* Directional Handles (target & source on all four edges for clean non-backtracking routing) */}
      <Handle id="target-top" type="target" position={Position.Top} style={HIDDEN_HANDLE_STYLE} />
      <Handle id="source-top" type="source" position={Position.Top} style={HIDDEN_HANDLE_STYLE} />
      <Handle id="target-bottom" type="target" position={Position.Bottom} style={HIDDEN_HANDLE_STYLE} />
      <Handle id="source-bottom" type="source" position={Position.Bottom} style={HIDDEN_HANDLE_STYLE} />
      <Handle id="target-left" type="target" position={Position.Left} style={HIDDEN_HANDLE_STYLE} />
      <Handle id="source-left" type="source" position={Position.Left} style={HIDDEN_HANDLE_STYLE} />
      <Handle id="target-right" type="target" position={Position.Right} style={HIDDEN_HANDLE_STYLE} />
      <Handle id="source-right" type="source" position={Position.Right} style={HIDDEN_HANDLE_STYLE} />

      {/* Top Meta Row: Stage Title + Active Speaking Pill */}
      <div className="flex items-center justify-between gap-1.5">
        <span
          className="min-w-0 truncate text-[13.5px] font-medium leading-[1.3]"
          style={{ color: 'var(--gr-ink-2)' }}
        >
          {concept.stageTitle}
        </span>

        {isActivelySpeaking ? (
          <span
            className="inline-flex shrink-0 items-center gap-1 rounded-[6px] border px-1.5 py-0.5 text-[13.5px] font-medium leading-none"
            style={{
              backgroundColor: 'var(--gr-accent-soft)',
              borderColor: 'var(--gr-accent-border)',
              color: 'var(--gr-accent-text)',
            }}
          >
            <Volume2
              className="h-4 w-4 shrink-0 animate-pulse"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <span>正在讲解</span>
          </span>
        ) : null}
      </div>

      {/* Concept Title (14px Semibold) */}
      <h3
        className="mt-1 line-clamp-2 text-[14px] font-semibold leading-[1.35]"
        style={{ color: 'var(--gr-ink-1)' }}
      >
        {concept.label}
      </h3>

      {/* Mastery Label + Percentage + Thin Bar */}
      <div className="mt-2 space-y-1.5">
        <div className="gr-nums flex items-center justify-between gap-2 text-[13.5px] leading-[1.25]">
          <span className="font-medium" style={{ color: visual.textColor }}>
            {visual.label}
          </span>
          <span className="font-semibold tabular-nums" style={{ color: 'var(--gr-ink-1)' }}>
            {pct}%
          </span>
        </div>
        <div
          className="h-1.5 w-full overflow-hidden rounded-full"
          style={{ backgroundColor: 'var(--gr-border)' }}
          aria-hidden="true"
        >
          <div
            className="h-full rounded-full transition-[width] duration-300"
            style={{
              width: `${pct}%`,
              backgroundColor: visual.barColor,
            }}
          />
        </div>
      </div>
    </div>
  );
});

interface ConceptEdgeData extends Record<string, unknown> {
  label?: string;
  active: boolean;
  outerLoopSide?: 'left' | 'right';
  isDiagonalSkip?: boolean;
  labelOffsetX?: number;
  labelOffsetY?: number;
}

type ConceptFlowEdge = Edge<ConceptEdgeData, 'conceptEdge'>;

const ConceptEdge = memo(function ConceptEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  data,
}: EdgeProps<ConceptFlowEdge>) {
  const active = Boolean(data?.active);
  const label = data?.label;
  const outerLoopSide = data?.outerLoopSide;
  const isDiagonalSkip = Boolean(data?.isDiagonalSkip);
  const labelOffsetX = data?.labelOffsetX ?? 0;
  const labelOffsetY = data?.labelOffsetY ?? 0;

  let edgePath: string;
  let labelX: number;
  let labelY: number;

  if (outerLoopSide === 'right' || outerLoopSide === 'left') {
    const dir = outerLoopSide === 'right' ? 1 : -1;
    const edgeAnchor =
      outerLoopSide === 'right'
        ? Math.max(sourceX, targetX)
        : Math.min(sourceX, targetX);
    // Keep the outer-loop pill >= 20px clear of intermediate node borders
    const desiredLabelX = edgeAnchor + dir * 56;
    const controlX =
      (desiredLabelX - 0.125 * sourceX - 0.125 * targetX) / 0.75;
    edgePath = `M ${sourceX} ${sourceY} C ${controlX} ${sourceY}, ${controlX} ${targetY}, ${targetX} ${targetY}`;
    labelX = desiredLabelX + labelOffsetX;
    labelY = (sourceY + targetY) / 2 + labelOffsetY;
  } else if (isDiagonalSkip) {
    // Shift skip-row diagonal cubic curve upward so both path & pill clear middle-row horizontal labels
    const dy = targetY - sourceY;
    const c1y = sourceY + dy * 0.11;
    const c2y = sourceY + dy * 0.37;
    edgePath = `M ${sourceX} ${sourceY} C ${sourceX} ${c1y}, ${targetX} ${c2y}, ${targetX} ${targetY}`;
    labelX = (sourceX + targetX) / 2 + labelOffsetX;
    labelY = 0.125 * sourceY + 0.375 * c1y + 0.375 * c2y + 0.125 * targetY + labelOffsetY;
  } else {
    const [path, lx, ly] = getBezierPath({
      sourceX,
      sourceY,
      sourcePosition,
      targetX,
      targetY,
      targetPosition,
      curvature: 0.24,
    });
    edgePath = path;
    labelX = lx + labelOffsetX;
    labelY = ly + labelOffsetY;
  }

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke: active ? 'var(--gr-accent)' : 'var(--gr-ink-3)',
          strokeWidth: active ? 2 : 1.5,
          strokeOpacity: active ? 1 : 0.48,
          transition: 'stroke 180ms ease, stroke-opacity 180ms ease',
        }}
      />
      {label ? (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              pointerEvents: 'none',
              zIndex: active ? 10 : 5,
              backgroundColor: active
                ? 'color-mix(in srgb, var(--gr-accent) 14%, var(--bg-surface))'
                : 'var(--bg-surface)',
              borderColor: active ? 'var(--gr-accent-border)' : 'var(--gr-border-strong)',
              color: active ? 'var(--gr-accent-text)' : 'var(--gr-ink-2)',
            }}
            className="nodrag nopan rounded-[6px] border px-2 py-0.5 text-[13.5px] font-medium leading-[1.3] whitespace-nowrap"
          >
            {label}
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
});

const NODE_TYPES: NodeTypes = {
  concept: ConceptNode,
};

const EDGE_TYPES: EdgeTypes = {
  conceptEdge: ConceptEdge,
};

function useThemeLightFlag(): boolean {
  const [isLight, setIsLight] = useState(() => {
    if (typeof document === 'undefined') return false;
    return (
      document.documentElement.dataset.theme === 'light' ||
      document.documentElement.classList.contains('light')
    );
  });

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const root = document.documentElement;
    const sync = () => {
      setIsLight(root.dataset.theme === 'light' || root.classList.contains('light'));
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ['data-theme', 'class'] });
    return () => observer.disconnect();
  }, []);

  return isLight;
}

interface ViewportControllerProps {
  containerRef: RefObject<HTMLDivElement | null>;
  conceptsKey: string;
  layoutMap: Map<string, LayoutSlot>;
  fitViewOptions: FitViewOptions;
  highlightedConceptId: string | null;
  podcastPlaying: boolean;
  resetCounter: number;
}

const VIEWPORT_SAFE_MARGIN_Y = 12;
const VIEWPORT_SAFE_MARGIN_LEFT = 16;
const VIEWPORT_CONTROLS_WIDTH = 56;
const VIEWPORT_CONTROLS_HEIGHT = 126;

function ConceptViewportController({
  containerRef,
  conceptsKey,
  layoutMap,
  fitViewOptions,
  highlightedConceptId,
  podcastPlaying,
  resetCounter,
}: ViewportControllerProps) {
  const { fitView, setCenter, getViewport } = useReactFlow();
  const nodesInitialized = useNodesInitialized();
  const prevHighlightedRef = useRef<string | null>(highlightedConceptId);
  const prevPlayingRef = useRef<boolean>(podcastPlaying);
  const hasFittedKeyRef = useRef<string>('');

  // Fit all nodes cleanly whenever graph concepts change or initialize
  useEffect(() => {
    if (IS_JSDOM || !conceptsKey) return;
    const rafId = window.requestAnimationFrame(() => {
      try {
        void fitView({ ...fitViewOptions, duration: hasFittedKeyRef.current ? 240 : 0 });
        hasFittedKeyRef.current = conceptsKey;
      } catch {
        // Ignore transient unmeasured viewport errors
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [conceptsKey, nodesInitialized, fitView, fitViewOptions]);

  // Explicit zoom reset button trigger
  useEffect(() => {
    if (IS_JSDOM || resetCounter === 0) return;
    try {
      void fitView({ ...fitViewOptions, duration: 280 });
    } catch {
      // Ignore transient errors
    }
  }, [resetCounter, fitView, fitViewOptions]);

  // Smoothly pan ONLY if the actively spoken node falls outside the visible viewport safe zone
  useEffect(() => {
    const highlightChanged = highlightedConceptId !== prevHighlightedRef.current;
    const startedPlaying = podcastPlaying && !prevPlayingRef.current;
    prevHighlightedRef.current = highlightedConceptId;
    prevPlayingRef.current = podcastPlaying;

    if (IS_JSDOM || !highlightedConceptId || !podcastPlaying) return;
    if (!highlightChanged && !startedPlaying) return;

    const slot = layoutMap.get(highlightedConceptId);
    if (!slot) return;

    try {
      const vp = getViewport();
      const rect = containerRef.current?.getBoundingClientRect();
      if (rect && rect.width > 0 && rect.height > 0 && Number.isFinite(vp.zoom)) {
        const screenLeft = slot.x * vp.zoom + vp.x;
        const screenTop = slot.y * vp.zoom + vp.y;
        const screenRight = (slot.x + NODE_WIDTH) * vp.zoom + vp.x;
        const screenBottom = (slot.y + NODE_HEIGHT) * vp.zoom + vp.y;
        const rightMargin =
          screenBottom > rect.height - VIEWPORT_CONTROLS_HEIGHT
            ? VIEWPORT_CONTROLS_WIDTH
            : VIEWPORT_SAFE_MARGIN_LEFT;
        const isFullyVisible =
          screenLeft >= VIEWPORT_SAFE_MARGIN_LEFT &&
          screenTop >= VIEWPORT_SAFE_MARGIN_Y &&
          screenRight <= rect.width - rightMargin &&
          screenBottom <= rect.height - VIEWPORT_SAFE_MARGIN_Y;
        if (isFullyVisible) {
          return;
        }
      }

      const targetZoom = Math.max(Number.isFinite(vp.zoom) ? vp.zoom : 0.97, 0.97);
      void setCenter(slot.centerX, slot.centerY, {
        zoom: targetZoom,
        duration: 360,
      });
    } catch {
      // Ignore transient errors
    }
  }, [highlightedConceptId, podcastPlaying, layoutMap, containerRef, setCenter, getViewport]);

  return null;
}

function ConceptMapCanvasInner({
  concepts,
  edges,
  selectedConceptId,
  highlightedConceptId,
  podcastPlaying = false,
  onSelectConcept,
  onPlayConceptInPodcast,
  conceptTurnIndexMap,
}: ConceptMapCanvasProps) {
  const isLight = useThemeLightFlag();
  const [resetCounter, setResetCounter] = useState(0);
  const canvasShellRef = useRef<HTMLDivElement | null>(null);

  const layoutMap = useMemo(() => computeConceptLayout(concepts), [concepts]);
  const conceptsKey = useMemo(() => concepts.map((item) => item.id).join('|'), [concepts]);

  const conceptLookup = useMemo(() => {
    const map = new Map<string, DojoConcept>();
    for (const item of concepts) {
      map.set(item.id, item);
    }
    return map;
  }, [concepts]);

  const activeConcept = useMemo<DojoConcept | null>(() => {
    if (selectedConceptId && conceptLookup.has(selectedConceptId)) {
      return conceptLookup.get(selectedConceptId) ?? null;
    }
    if (highlightedConceptId && conceptLookup.has(highlightedConceptId)) {
      return conceptLookup.get(highlightedConceptId) ?? null;
    }
    return concepts[0] ?? null;
  }, [selectedConceptId, highlightedConceptId, conceptLookup, concepts]);

  const flowNodes = useMemo<ConceptFlowNode[]>(() => {
    return concepts.map((concept) => {
      const slot = layoutMap.get(concept.id) ?? {
        x: 0,
        y: 0,
        row: 0,
        col: 0,
        centerX: NODE_WIDTH / 2,
        centerY: NODE_HEIGHT / 2,
      };
      return {
        id: concept.id,
        type: 'concept',
        position: { x: slot.x, y: slot.y },
        draggable: false,
        selectable: true,
        data: {
          concept,
          selected: activeConcept?.id === concept.id,
          highlighted: highlightedConceptId === concept.id,
          podcastPlaying,
          onSelect: onSelectConcept,
        },
      };
    });
  }, [concepts, layoutMap, activeConcept?.id, highlightedConceptId, podcastPlaying, onSelectConcept]);

  const flowEdges = useMemo<ConceptFlowEdge[]>(() => {
    const validEdges = edges
      .map((edge, idx) => ({ edge, idx }))
      .filter(({ edge }) => layoutMap.has(edge.source) && layoutMap.has(edge.target));

    const nodeObstacleBoxes: BoxRect[] = Array.from(layoutMap.values()).map((slot) => ({
      left: slot.x - 6,
      top: slot.y - 6,
      right: slot.x + NODE_WIDTH + 6,
      bottom: slot.y + NODE_HEIGHT + 6,
    }));

    const prepared = validEdges.map(({ edge, idx }) => {
      const sourceSlot = layoutMap.get(edge.source)!;
      const targetSlot = layoutMap.get(edge.target)!;
      const handles = pickEdgeHandles(sourceSlot, targetSlot);
      const srcPt = getHandleAnchor(sourceSlot, handles.sourceHandle);
      const tgtPt = getHandleAnchor(targetSlot, handles.targetHandle);

      let baseLabelX = (srcPt.x + tgtPt.x) / 2;
      let baseLabelY = (srcPt.y + tgtPt.y) / 2;
      if (handles.outerLoopSide === 'right' || handles.outerLoopSide === 'left') {
        const dir = handles.outerLoopSide === 'right' ? 1 : -1;
        const edgeAnchor =
          handles.outerLoopSide === 'right'
            ? Math.max(srcPt.x, tgtPt.x)
            : Math.min(srcPt.x, tgtPt.x);
        baseLabelX = edgeAnchor + dir * 56;
      } else if (handles.isDiagonalSkip) {
        const dy = tgtPt.y - srcPt.y;
        const c1y = srcPt.y + dy * 0.11;
        const c2y = srcPt.y + dy * 0.37;
        baseLabelY = 0.125 * srcPt.y + 0.375 * c1y + 0.375 * c2y + 0.125 * tgtPt.y;
      }

      return { edge, idx, handles, baseLabelX, baseLabelY };
    });

    // Place direct short-span labels first so skip-row diagonal labels yield cleanly if needed
    const placementOrder = [...prepared].sort((a, b) => {
      const rankA = a.handles.isDiagonalSkip ? 1 : 0;
      const rankB = b.handles.isDiagonalSkip ? 1 : 0;
      return rankA - rankB || a.idx - b.idx;
    });

    const placedLabelBoxes: BoxRect[] = [];
    const offsetByIdx = new Map<number, { dx: number; dy: number }>();

    for (const item of placementOrder) {
      const label = item.edge.label?.trim();
      if (!label) {
        offsetByIdx.set(item.idx, { dx: 0, dy: 0 });
        continue;
      }

      let chosen = { dx: 0, dy: 0 };
      let chosenBox = estimateLabelBox(item.baseLabelX, item.baseLabelY, label);

      for (const [dx, dy] of LABEL_NUDGE_CANDIDATES) {
        const candidateBox = estimateLabelBox(item.baseLabelX + dx, item.baseLabelY + dy, label);
        const hitsLabel = placedLabelBoxes.some((box) => rectsOverlap(candidateBox, box));
        const hitsNode = nodeObstacleBoxes.some((box) => rectsOverlap(candidateBox, box));
        if (!hitsLabel && !hitsNode) {
          chosen = { dx, dy };
          chosenBox = candidateBox;
          break;
        }
      }

      placedLabelBoxes.push({
        left: chosenBox.left - 4,
        right: chosenBox.right + 4,
        top: chosenBox.top - 4,
        bottom: chosenBox.bottom + 4,
      });
      offsetByIdx.set(item.idx, chosen);
    }

    return prepared.map(({ edge, idx, handles }) => {
      const active =
        (podcastPlaying &&
          (edge.source === highlightedConceptId || edge.target === highlightedConceptId)) ||
        edge.source === activeConcept?.id ||
        edge.target === activeConcept?.id;
      const offset = offsetByIdx.get(idx) ?? { dx: 0, dy: 0 };

      return {
        id: `${edge.source}-${edge.target}-${idx}`,
        type: 'conceptEdge',
        source: edge.source,
        target: edge.target,
        sourceHandle: handles.sourceHandle,
        targetHandle: handles.targetHandle,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 14,
          height: 14,
          color: active ? 'var(--gr-accent)' : 'var(--gr-ink-3)',
        },
        data: {
          label: edge.label,
          active,
          outerLoopSide: handles.outerLoopSide,
          isDiagonalSkip: handles.isDiagonalSkip,
          labelOffsetX: offset.dx,
          labelOffsetY: offset.dy,
        },
      };
    });
  }, [edges, layoutMap, podcastPlaying, highlightedConceptId, activeConcept?.id]);

  const activeFitViewOptions = useMemo<FitViewOptions>(() => {
    const hasRightLoop = flowEdges.some((edge) => edge.data?.outerLoopSide === 'right');
    return hasRightLoop ? OUTER_LOOP_FIT_VIEW_OPTIONS : BASE_FIT_VIEW_OPTIONS;
  }, [flowEdges]);

  const handleResetView = useCallback(() => {
    setResetCounter((count) => count + 1);
  }, []);

  const activeMasteryPct = activeConcept
    ? Math.round(Math.max(0, Math.min(1, activeConcept.mastery)) * 100)
    : 0;
  const activeVisual = activeConcept ? getMasteryVisual(activeConcept.mastery) : null;

  const relatedConcepts = useMemo(() => {
    if (!activeConcept) return [];
    const seen = new Set<string>([activeConcept.id]);
    const list: DojoConcept[] = [];
    for (const relId of activeConcept.relatedIds) {
      if (seen.has(relId)) continue;
      const target = conceptLookup.get(relId);
      if (target) {
        seen.add(relId);
        list.push(target);
      }
    }
    return list;
  }, [activeConcept, conceptLookup]);

  const canPlayInPodcast = Boolean(
    activeConcept &&
      onPlayConceptInPodcast &&
      conceptTurnIndexMap &&
      conceptTurnIndexMap[activeConcept.id] !== undefined,
  );

  const backgroundDotColor = isLight
    ? 'rgba(24, 23, 22, 0.14)'
    : 'rgba(226, 232, 240, 0.14)';

  return (
    <section
      aria-label="概念拓扑图与知识脉络"
      className="gr-surface-card overflow-hidden rounded-[var(--gr-r-card)]"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--gr-border)',
      }}
    >
      {/* Top Bar: Title + Compact Mastery Legend + Reset Zoom */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3.5 sm:px-5"
        style={{ borderColor: 'var(--gr-border)' }}
      >
        <div className="flex items-center gap-2.5">
          <Network
            className="h-4 w-4 shrink-0"
            strokeWidth={1.5}
            style={{ color: 'var(--gr-accent-text)' }}
            aria-hidden="true"
          />
          <h2
            className="text-[16px] font-semibold leading-[1.35]"
            style={{ color: 'var(--gr-ink-1)' }}
          >
            概念拓扑图
          </h2>
          <span
            className="gr-nums text-[13px] font-medium"
            style={{ color: 'var(--gr-ink-3)' }}
          >
            {concepts.length} 节点 · {edges.length} 关联
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Restrained Mastery Legend (>= 13px) */}
          <div
            aria-label="掌握度图例"
            className="hidden flex-wrap items-center gap-3 text-[13px] sm:flex"
            style={{ color: 'var(--gr-ink-2)' }}
          >
            <span className="inline-flex items-center gap-1.5">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: 'var(--gr-emerald)' }}
                aria-hidden="true"
              />
              <span className="gr-nums">扎实 ≥80%</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: 'var(--gr-amber)' }}
                aria-hidden="true"
              />
              <span className="gr-nums">推进 55–79%</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: 'var(--gr-ai)' }}
                aria-hidden="true"
              />
              <span className="gr-nums">待巩固 &lt;55%</span>
            </span>
          </div>

          <button
            type="button"
            onClick={handleResetView}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--gr-r-control)] border px-2.5 py-1.5 text-[13px] font-medium transition-colors"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--gr-border-strong)',
              color: 'var(--gr-ink-1)',
            }}
          >
            <Maximize2 className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            <span>复位视角</span>
          </button>
        </div>
      </div>

      {/* Topology Canvas (h-[430px], >= 0.97x default zoom) */}
      <div
        ref={canvasShellRef}
        className="ks-flow-shell relative h-[430px] w-full"
        style={{ backgroundColor: 'var(--bg-canvas)' }}
      >
        {concepts.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
            <Network
              className="h-4 w-4"
              strokeWidth={1.5}
              style={{ color: 'var(--gr-ink-3)' }}
              aria-hidden="true"
            />
            <p className="text-[14.5px] leading-[1.65]" style={{ color: 'var(--gr-ink-2)' }}>
              当前目标尚未提炼出概念节点，可点击上方「生成伴学与播客」重新构建图谱。
            </p>
          </div>
        ) : (
          <ReactFlow
            nodes={flowNodes}
            edges={flowEdges}
            nodeTypes={NODE_TYPES}
            edgeTypes={EDGE_TYPES}
            fitView={!IS_JSDOM}
            fitViewOptions={activeFitViewOptions}
            minZoom={0.75}
            maxZoom={1.4}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable
            panOnDrag
            zoomOnScroll
            proOptions={{ hideAttribution: true }}
            onNodeClick={(_event, node) => onSelectConcept(node.id)}
          >
            <Background
              variant={BackgroundVariant.Dots}
              gap={20}
              size={1.25}
              color={backgroundDotColor}
            />
            <Controls
              showInteractive={false}
              fitViewOptions={activeFitViewOptions}
              position="bottom-right"
            />
            <ConceptViewportController
              containerRef={canvasShellRef}
              conceptsKey={conceptsKey}
              layoutMap={layoutMap}
              fitViewOptions={activeFitViewOptions}
              highlightedConceptId={highlightedConceptId}
              podcastPlaying={podcastPlaying}
              resetCounter={resetCounter}
            />
          </ReactFlow>
        )}
      </div>

      {/* Seamless Concept Detail Drawer (Flat Hairline Divider — Zero Nested Card Borders) */}
      {activeConcept && activeVisual ? (
        <div
          aria-label="当前选中概念详情"
          className="space-y-4 border-t px-4 py-4 sm:px-5 sm:py-5"
          style={{
            borderColor: 'var(--gr-border)',
            backgroundColor: 'var(--bg-surface)',
          }}
        >
          {/* Concept Header + Podcast Jump Action */}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="rounded-[6px] border px-2 py-0.5 text-[13px] font-medium"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--gr-border)',
                    color: 'var(--gr-ink-2)',
                  }}
                >
                  {activeConcept.stageTitle}
                </span>
                <span
                  className="gr-nums inline-flex items-center gap-1.5 rounded-[6px] border px-2 py-0.5 text-[13px] font-medium"
                  style={{
                    backgroundColor: activeVisual.softBg,
                    borderColor: activeVisual.borderColor,
                    color: activeVisual.textColor,
                  }}
                >
                  <span>{activeVisual.label}</span>
                  <span className="tabular-nums">{activeMasteryPct}%</span>
                </span>
              </div>

              <h3
                className="text-[17px] font-semibold leading-[1.35]"
                style={{ color: 'var(--gr-ink-1)' }}
              >
                {activeConcept.label}
              </h3>
            </div>

            {canPlayInPodcast ? (
              <button
                type="button"
                onClick={() => onPlayConceptInPodcast?.(activeConcept.id)}
                className="inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-[var(--gr-r-control)] border px-3.5 py-2 text-[13.5px] font-medium transition-colors"
                style={{
                  backgroundColor: 'var(--gr-accent-soft)',
                  borderColor: 'var(--gr-accent-border)',
                  color: 'var(--gr-accent-text)',
                }}
              >
                <Headphones className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                <span>听主播讲解此概念</span>
              </button>
            ) : null}
          </div>

          {/* Mastery Progress Bar */}
          <div className="flex items-center gap-3">
            <div
              className="h-1.5 flex-1 overflow-hidden rounded-full"
              style={{ backgroundColor: 'var(--gr-border)' }}
              aria-hidden="true"
            >
              <div
                className="h-full rounded-full transition-[width] duration-300"
                style={{
                  width: `${activeMasteryPct}%`,
                  backgroundColor: activeVisual.barColor,
                }}
              />
            </div>
            <span
              className="gr-nums shrink-0 text-[13px] font-medium tabular-nums"
              style={{ color: 'var(--gr-ink-2)' }}
            >
              当前掌握度 {activeMasteryPct}%
            </span>
          </div>

          {/* Full Concept Explanation */}
          <p
            className="text-[14.5px] leading-[1.65]"
            style={{ color: 'var(--gr-ink-2)' }}
          >
            {activeConcept.summary}
          </p>

          {/* Source Ref Pill + Related Concepts Quick Jump */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
            <div
              className="inline-flex max-w-full items-center gap-2 rounded-[var(--gr-r-control)] border px-3 py-1.5 text-[13px]"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--gr-border)',
                color: 'var(--gr-ink-2)',
              }}
            >
              <FileText
                className="h-4 w-4 shrink-0"
                strokeWidth={1.5}
                style={{ color: 'var(--gr-ink-3)' }}
                aria-hidden="true"
              />
              <span className="truncate font-medium" style={{ color: 'var(--gr-ink-1)' }}>
                原文出处：{activeConcept.sourceRef}
              </span>
            </div>

            {relatedConcepts.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[13px]" style={{ color: 'var(--gr-ink-3)' }}>
                  关联概念
                </span>
                {relatedConcepts.map((rel) => (
                  <button
                    key={rel.id}
                    type="button"
                    onClick={() => onSelectConcept(rel.id)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--gr-r-control)] border px-2.5 py-1 text-[13px] font-medium transition-colors"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--gr-border-strong)',
                      color: 'var(--gr-ink-1)',
                    }}
                  >
                    <span>{rel.label}</span>
                    <ArrowUpRight className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}

export function ConceptMapCanvas(props: ConceptMapCanvasProps) {
  return (
    <ReactFlowProvider>
      <ConceptMapCanvasInner {...props} />
    </ReactFlowProvider>
  );
}
