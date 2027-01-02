import '@xyflow/react/dist/style.css';
import './architectureMap.css';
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
  type Edge,
  type EdgeProps,
  type EdgeTypes,
  type Node,
  type NodeProps,
  type NodeTypes,
} from '@xyflow/react';
import {
  Activity,
  ArrowUpRight,
  BookOpen,
  Brain,
  Cpu,
  Database,
  FileCheck2,
  FileCode2,
  Gauge,
  Headphones,
  History,
  Layers,
  Lock,
  Maximize2,
  MessageCircle,
  MessageSquareQuote,
  Network,
  Radar,
  RefreshCw,
  Scale,
  ShieldAlert,
  Sparkles,
  Tag,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactElement,
  type RefObject,
} from 'react';
import { ARCH_EDGES, ARCH_LAYERS, ARCH_NODES } from './architectureData';
import type { DefenseNavigateHandler, DefenseThemeMode } from './defenseScripts';

type LayerFilter = 'all' | 1 | 2 | 3 | 4;
type LayerAccent = 'cyan' | 'ai' | 'emerald' | 'amber';
type EdgeKind = 'primary' | 'feedback' | 'guard';

export interface ArchitectureLiveMapProps {
  theme?: DefenseThemeMode;
  onNavigate?: DefenseNavigateHandler;
  healthEndpoint?: string;
}

interface HealthProbeState {
  status: 'probing' | 'live' | 'offline-ready';
  latencyMs: number | null;
  checkedAt: string | null;
  summary: string;
  detail: string;
  modeLabel: string;
}

interface ArchNodeRenderData extends Record<string, unknown> {
  id: string;
  layer: 1 | 2 | 3 | 4;
  accent: LayerAccent;
  title: string;
  subtitle: string;
  badge: string;
  highlightMetric: string;
  isSelected: boolean;
  isDimmed: boolean;
  onSelect: (id: string) => void;
}

interface ArchEdgeRenderData extends Record<string, unknown> {
  kind: EdgeKind;
  label?: string;
  showLabel: boolean;
  isHighlighted: boolean;
  isDimmed: boolean;
  isHorizontal: boolean;
}

const IS_JSDOM =
  typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);

const ARCH_FIT_OPTIONS = {
  padding: '3%',
  minZoom: 0.45,
  maxZoom: 1.2,
} as const;

const NODE_WIDTH = 244;
const NODE_HEIGHT = 116;

const OFFLINE_READY_SUMMARY = '本地演示就绪 · 可离线完整答辩';
const OFFLINE_READY_DETAIL = '当前为本地离线演示模式，核心演播与架构检视均可完整运行。';

const LAYER_ACCENT_BY_NUMBER: Record<1 | 2 | 3 | 4, LayerAccent> = {
  1: 'cyan',
  2: 'ai',
  3: 'emerald',
  4: 'amber',
};

const NODE_ICONS: Record<string, ComponentType<{ className?: string; strokeWidth?: number }>> = {
  'arch-l1-multimodal': Sparkles,
  'arch-l1-telemetry': Radar,
  'arch-l1-channels': MessageCircle,
  'arch-l2-cpsat': Cpu,
  'arch-l2-mus': ShieldAlert,
  'arch-l2-critic': Scale,
  'arch-l2-notebook': Headphones,
  'arch-l3-cognitive': Brain,
  'arch-l3-memory': Database,
  'arch-l3-mcp': Network,
  'arch-l4-proposal': FileCheck2,
  'arch-l4-cas': Lock,
  'arch-l4-isolation': History,
  'arch-l4-frontend': Layers,
};

function resolveDocumentTheme(): DefenseThemeMode {
  if (typeof document === 'undefined') return 'dark';
  const root = document.documentElement;
  const attr = root.getAttribute('data-theme');
  if (attr === 'light') return 'light';
  if (attr === 'dark') return 'dark';
  if (root.classList.contains('light')) return 'light';
  return 'dark';
}

function formatClockNow(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function renderSourcePath(path: string): ReactElement {
  const segments = path.split('/');
  if (segments.length <= 1) {
    return <span className="arch-source-file">{path}</span>;
  }
  const fileName = segments[segments.length - 1];
  const dirSegments = segments.slice(0, -1);
  return (
    <>
      <span className="arch-source-dir">
        {dirSegments.map((seg, idx) => (
          <Fragment key={`${seg}-${idx}`}>
            {seg}/<wbr />
          </Fragment>
        ))}
      </span>
      <span className="arch-source-file">{fileName}</span>
    </>
  );
}

function getEdgeHandlePair(edgeId: string, sourceLayer: number, targetLayer: number): {
  sourceHandle: string;
  targetHandle: string;
  isHorizontal: boolean;
} {
  if (sourceLayer === targetLayer) {
    return {
      sourceHandle: 'out-right',
      targetHandle: 'in-left',
      isHorizontal: true,
    };
  }
  switch (edgeId) {
    case 'e-l1b-l2b':
    case 'e-l3c-l4c':
      return {
        sourceHandle: 'out-bottom-left',
        targetHandle: 'in-top',
        isHorizontal: false,
      };
    case 'e-l1b-l2c':
    case 'e-l3c-l4d':
      return {
        sourceHandle: 'out-bottom-right',
        targetHandle: 'in-top',
        isHorizontal: false,
      };
    case 'e-l2a-l3a':
      return {
        sourceHandle: 'out-bottom-left',
        targetHandle: 'in-top-left',
        isHorizontal: false,
      };
    case 'e-l3a-l2a-fb':
      return {
        sourceHandle: 'out-top-right',
        targetHandle: 'in-bottom-right',
        isHorizontal: false,
      };
    case 'e-l3b-l2c-fb':
      return {
        sourceHandle: 'out-top-left',
        targetHandle: 'in-bottom-left',
        isHorizontal: false,
      };
    case 'e-l2c-l3b':
      return {
        sourceHandle: 'out-bottom-right',
        targetHandle: 'in-top-right',
        isHorizontal: false,
      };
    default:
      return {
        sourceHandle: 'out-bottom',
        targetHandle: 'in-top',
        isHorizontal: false,
      };
  }
}

function getEdgeStrokeToken(kind: EdgeKind): string {
  switch (kind) {
    case 'feedback':
      return 'var(--arch-edge-feedback)';
    case 'guard':
      return 'var(--arch-edge-guard)';
    case 'primary':
    default:
      return 'var(--arch-edge-primary)';
  }
}

const HANDLE_INVISIBLE_STYLE = {
  width: 4,
  height: 4,
  border: 'none',
  background: 'transparent',
  opacity: 0,
  pointerEvents: 'none' as const,
};

const ArchSystemNode = memo(function ArchSystemNode(props: NodeProps) {
  const data = props.data as unknown as ArchNodeRenderData;
  const Icon = NODE_ICONS[data.id] ?? Layers;

  const handleClick = useCallback(() => {
    data.onSelect(data.id);
  }, [data]);

  return (
    <div
      className="arch-node-card"
      data-layer={data.layer}
      data-accent={data.accent}
      data-selected={data.isSelected ? 'true' : 'false'}
      data-dimmed={data.isDimmed ? 'true' : 'false'}
    >
      {/* Top anchors (fully invisible, zero wireframe rings) */}
      <Handle id="in-top" type="target" position={Position.Top} style={HANDLE_INVISIBLE_STYLE} />
      <Handle
        id="in-top-left"
        type="target"
        position={Position.Top}
        style={{ ...HANDLE_INVISIBLE_STYLE, left: '24%' }}
      />
      <Handle
        id="in-top-right"
        type="target"
        position={Position.Top}
        style={{ ...HANDLE_INVISIBLE_STYLE, left: '78%' }}
      />
      <Handle
        id="out-top-left"
        type="source"
        position={Position.Top}
        style={{ ...HANDLE_INVISIBLE_STYLE, left: '22%' }}
      />
      <Handle
        id="out-top-right"
        type="source"
        position={Position.Top}
        style={{ ...HANDLE_INVISIBLE_STYLE, left: '76%' }}
      />

      {/* Bottom anchors */}
      <Handle
        id="out-bottom"
        type="source"
        position={Position.Bottom}
        style={HANDLE_INVISIBLE_STYLE}
      />
      <Handle
        id="out-bottom-left"
        type="source"
        position={Position.Bottom}
        style={{ ...HANDLE_INVISIBLE_STYLE, left: '26%' }}
      />
      <Handle
        id="out-bottom-right"
        type="source"
        position={Position.Bottom}
        style={{ ...HANDLE_INVISIBLE_STYLE, left: '78%' }}
      />
      <Handle
        id="in-bottom-left"
        type="target"
        position={Position.Bottom}
        style={{ ...HANDLE_INVISIBLE_STYLE, left: '22%' }}
      />
      <Handle
        id="in-bottom-right"
        type="target"
        position={Position.Bottom}
        style={{ ...HANDLE_INVISIBLE_STYLE, left: '82%' }}
      />

      {/* Horizontal anchors */}
      <Handle
        id="in-left"
        type="target"
        position={Position.Left}
        style={HANDLE_INVISIBLE_STYLE}
      />
      <Handle
        id="out-right"
        type="source"
        position={Position.Right}
        style={HANDLE_INVISIBLE_STYLE}
      />

      <button
        type="button"
        onClick={handleClick}
        data-testid={`arch-node-${data.id}`}
        aria-pressed={data.isSelected}
        className="arch-node-button"
      >
        <div className="arch-node-head">
          <span className="arch-node-badge" data-accent={data.accent}>
            <Icon className="h-4 w-4 shrink-0" strokeWidth={1.5} />
            <span>{data.badge}</span>
          </span>
          <span className="arch-node-metric">{data.highlightMetric}</span>
        </div>

        <div className="arch-node-title">{data.title}</div>
        <div className="arch-node-subtitle">{data.subtitle}</div>
      </button>
    </div>
  );
});

const ArchPulseEdge = memo(function ArchPulseEdge(props: EdgeProps) {
  const {
    id,
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    markerEnd,
  } = props;
  const data = props.data as unknown as ArchEdgeRenderData | undefined;
  const kind: EdgeKind = data?.kind ?? 'primary';
  const isHighlighted = Boolean(data?.isHighlighted);
  const isDimmed = Boolean(data?.isDimmed);
  const isHorizontal = Boolean(data?.isHorizontal);
  const showLabel = Boolean(data?.showLabel && data?.label && !isHorizontal);

  const [edgePath, labelX, labelY] =
    kind === 'guard' && isHorizontal
      ? getSmoothStepPath({
          sourceX,
          sourceY,
          targetX,
          targetY,
          sourcePosition,
          targetPosition,
          borderRadius: 8,
        })
      : getBezierPath({
          sourceX,
          sourceY,
          targetX,
          targetY,
          sourcePosition,
          targetPosition,
          curvature: kind === 'feedback' ? 0.32 : 0.26,
        });

  const strokeColor = getEdgeStrokeToken(kind);
  const baseOpacity = isDimmed ? 0.2 : isHighlighted ? 0.96 : 0.7;

  return (
    <g
      className="arch-edge-group"
      data-kind={kind}
      data-highlighted={isHighlighted ? 'true' : 'false'}
    >
      {isHighlighted && !isDimmed && (
        <path
          d={edgePath}
          fill="none"
          stroke={strokeColor}
          strokeWidth={5.5}
          strokeOpacity={0.18}
        />
      )}

      {/* Solid structural track */}
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke: strokeColor,
          strokeWidth: isHighlighted ? 2.1 : 1.5,
          opacity: isDimmed ? 0.16 : isHighlighted ? 0.5 : 0.36,
        }}
      />

      {/* Animated CSS stroke-dashoffset pulse overlay */}
      <path
        d={edgePath}
        fill="none"
        stroke={strokeColor}
        strokeWidth={isHighlighted ? 2.3 : 1.7}
        strokeDasharray={kind === 'feedback' ? '6 6' : kind === 'guard' ? '4 6' : '8 10'}
        strokeLinecap="round"
        opacity={baseOpacity}
        className={
          !IS_JSDOM && !isDimmed
            ? kind === 'feedback'
              ? 'arch-edge-pulse arch-edge-pulse-feedback'
              : 'arch-edge-pulse'
            : undefined
        }
      />

      {/* Flowing telemetry pulse dot on active / non-dimmed edges */}
      {!IS_JSDOM && !isDimmed && (
        <circle r={isHighlighted ? 3.1 : 2.2} fill={strokeColor} className="arch-edge-dot">
          <animateMotion
            dur={isHighlighted ? '1.6s' : kind === 'feedback' ? '2.6s' : '3.1s'}
            repeatCount="indefinite"
            path={edgePath}
          />
        </circle>
      )}

      {showLabel && data?.label && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              pointerEvents: 'none',
              zIndex: isHighlighted ? 30 : 12,
            }}
            className="nodrag nopan"
          >
            <span
              className="arch-edge-label"
              data-kind={kind}
              data-highlighted={isHighlighted ? 'true' : 'false'}
              data-dimmed={isDimmed ? 'true' : 'false'}
            >
              {data.label}
            </span>
          </div>
        </EdgeLabelRenderer>
      )}
    </g>
  );
});

const ARCH_NODE_TYPES: NodeTypes = {
  archSystem: ArchSystemNode,
};

const ARCH_EDGE_TYPES: EdgeTypes = {
  archPulse: ArchPulseEdge,
};

function ArchViewportAutoFit({
  containerRef,
  fitTrigger,
}: {
  containerRef: RefObject<HTMLDivElement | null>;
  fitTrigger: number;
}) {
  const { fitView } = useReactFlow();
  const nodesInitialized = useNodesInitialized();

  useEffect(() => {
    if (IS_JSDOM) return;

    const runFit = (duration: number) => {
      try {
        void fitView({ ...ARCH_FIT_OPTIONS, duration });
      } catch {
        // Ignore transient unmeasured viewport frames
      }
    };

    const rafId = window.requestAnimationFrame(() => runFit(0));
    const timer1 = window.setTimeout(() => runFit(180), 120);
    const timer2 = window.setTimeout(() => runFit(180), 320);

    let resizeTimer: number | null = null;
    let lastW = 0;
    let lastH = 0;
    let observer: ResizeObserver | null = null;
    const el = containerRef.current;

    if (el && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect;
        if (!rect || rect.width < 60 || rect.height < 60) return;
        if (Math.abs(rect.width - lastW) < 4 && Math.abs(rect.height - lastH) < 4) {
          return;
        }
        lastW = rect.width;
        lastH = rect.height;
        if (resizeTimer !== null) window.clearTimeout(resizeTimer);
        resizeTimer = window.setTimeout(() => runFit(180), 90);
      });
      observer.observe(el);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timer1);
      window.clearTimeout(timer2);
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      observer?.disconnect();
    };
  }, [containerRef, fitTrigger, fitView, nodesInitialized]);

  return null;
}

function ArchCanvasToolbar({
  showEdgeLabels,
  onToggleEdgeLabels,
  onRecenter,
}: {
  showEdgeLabels: boolean;
  onToggleEdgeLabels: () => void;
  onRecenter: () => void;
}) {
  const { zoomIn, zoomOut, fitView } = useReactFlow();

  const handleFit = useCallback(() => {
    onRecenter();
    if (!IS_JSDOM) {
      try {
        void fitView({ ...ARCH_FIT_OPTIONS, duration: 220 });
      } catch {
        // Ignore transient viewport errors
      }
    }
  }, [fitView, onRecenter]);

  return (
    <div
      className="arch-canvas-toolbar"
      role="toolbar"
      aria-label="架构画布缩放与显示工具"
    >
      <button
        type="button"
        onClick={() => {
          if (!IS_JSDOM) void zoomOut({ duration: 160 });
        }}
        className="arch-toolbar-btn arch-toolbar-icon-btn"
        aria-label="缩小架构画布"
        title="缩小"
      >
        <ZoomOut className="h-4 w-4" strokeWidth={1.5} />
      </button>

      <button
        type="button"
        onClick={() => {
          if (!IS_JSDOM) void zoomIn({ duration: 160 });
        }}
        className="arch-toolbar-btn arch-toolbar-icon-btn"
        aria-label="放大架构画布"
        title="放大"
      >
        <ZoomIn className="h-4 w-4" strokeWidth={1.5} />
      </button>

      <span className="arch-toolbar-sep" aria-hidden="true" />

      <button
        type="button"
        onClick={handleFit}
        className="arch-toolbar-btn"
        title="自动适配全览四层架构"
      >
        <Maximize2 className="h-4 w-4" strokeWidth={1.5} />
        <span>全览适配</span>
      </button>

      <span className="arch-toolbar-sep" aria-hidden="true" />

      <button
        type="button"
        onClick={onToggleEdgeLabels}
        aria-pressed={showEdgeLabels}
        data-active={showEdgeLabels ? 'true' : 'false'}
        className="arch-toolbar-btn"
        title="切换连线流向标签显示"
      >
        <Tag className="h-4 w-4" strokeWidth={1.5} />
        <span>{showEdgeLabels ? '隐藏连线标签' : '显示连线标签'}</span>
      </button>
    </div>
  );
}

export function ArchitectureLiveMap({
  theme,
  onNavigate,
  healthEndpoint = '/api/v1/health',
}: ArchitectureLiveMapProps): ReactElement {
  const [domTheme, setDomTheme] = useState<DefenseThemeMode>(() => resolveDocumentTheme());
  const [activeLayer, setActiveLayer] = useState<LayerFilter>('all');
  const [selectedNodeId, setSelectedNodeId] = useState<string>('arch-l2-cpsat');
  const [showEdgeLabels, setShowEdgeLabels] = useState<boolean>(true);
  const [fitTrigger, setFitTrigger] = useState<number>(0);
  const [health, setHealth] = useState<HealthProbeState>({
    status: 'probing',
    latencyMs: null,
    checkedAt: null,
    summary: '正在探测服务状态',
    detail: '正在向系统健康接口发起实时探测，超时自动切换本地离线演播模式。',
    modeLabel: '探测中',
  });

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const probeSeqRef = useRef<number>(0);

  // Sync with document theme when theme prop is omitted
  useEffect(() => {
    if (theme) return;
    setDomTheme(resolveDocumentTheme());
    if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') {
      return;
    }
    const observer = new MutationObserver(() => {
      setDomTheme(resolveDocumentTheme());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'class'],
    });
    return () => observer.disconnect();
  }, [theme]);

  const resolvedTheme: DefenseThemeMode = theme ?? domTheme;

  const runHealthProbe = useCallback(async () => {
    const currentSeq = ++probeSeqRef.current;
    setHealth((prev) => ({
      ...prev,
      status: 'probing',
      summary: '正在探测服务状态',
      modeLabel: '探测中',
    }));

    if (typeof fetch !== 'function') {
      setHealth({
        status: 'offline-ready',
        latencyMs: null,
        checkedAt: formatClockNow(),
        summary: OFFLINE_READY_SUMMARY,
        detail: OFFLINE_READY_DETAIL,
        modeLabel: '本地离线就绪',
      });
      return;
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId =
      controller !== null ? window.setTimeout(() => controller.abort(), 2400) : null;
    const started = typeof performance !== 'undefined' ? performance.now() : Date.now();

    try {
      const response = await fetch(healthEndpoint, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller?.signal,
      });
      const elapsed = Math.max(
        1,
        Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - started),
      );
      if (currentSeq !== probeSeqRef.current) return;

      if (!response.ok) {
        setHealth({
          status: 'offline-ready',
          latencyMs: null,
          checkedAt: formatClockNow(),
          summary: OFFLINE_READY_SUMMARY,
          detail: OFFLINE_READY_DETAIL,
          modeLabel: '本地离线就绪',
        });
        return;
      }

      const contentType = response.headers?.get?.('content-type') ?? '';
      if (contentType && !contentType.toLowerCase().includes('json')) {
        setHealth({
          status: 'offline-ready',
          latencyMs: null,
          checkedAt: formatClockNow(),
          summary: OFFLINE_READY_SUMMARY,
          detail: OFFLINE_READY_DETAIL,
          modeLabel: '本地离线就绪',
        });
        return;
      }

      const payload = (await response.json()) as { status?: unknown } | null;
      if (currentSeq !== probeSeqRef.current) return;

      if (payload && typeof payload === 'object' && typeof payload.status === 'string') {
        setHealth({
          status: 'live',
          latencyMs: elapsed,
          checkedAt: formatClockNow(),
          summary: `后端服务在线 · ${elapsed}ms`,
          detail: `探针 ${healthEndpoint} 响应正常（status: ${payload.status}），实时求解与事务引擎在线待命。`,
          modeLabel: '后端在线直连',
        });
      } else {
        setHealth({
          status: 'offline-ready',
          latencyMs: null,
          checkedAt: formatClockNow(),
          summary: OFFLINE_READY_SUMMARY,
          detail: OFFLINE_READY_DETAIL,
          modeLabel: '本地离线就绪',
        });
      }
    } catch {
      if (currentSeq !== probeSeqRef.current) return;
      setHealth({
        status: 'offline-ready',
        latencyMs: null,
        checkedAt: formatClockNow(),
        summary: OFFLINE_READY_SUMMARY,
        detail: OFFLINE_READY_DETAIL,
        modeLabel: '本地离线就绪',
      });
    } finally {
      if (timeoutId !== null) window.clearTimeout(timeoutId);
    }
  }, [healthEndpoint]);

  useEffect(() => {
    void runHealthProbe();
  }, [runHealthProbe]);

  const nodeById = useMemo(() => {
    const map = new Map<string, (typeof ARCH_NODES)[number]>();
    for (const node of ARCH_NODES) {
      map.set(node.id, node);
    }
    return map;
  }, []);

  const selectedNode = useMemo(
    () => nodeById.get(selectedNodeId) ?? ARCH_NODES[0],
    [nodeById, selectedNodeId],
  );

  const selectedLayerMeta = useMemo(
    () => ARCH_LAYERS.find((l) => l.layer === selectedNode.layer) ?? ARCH_LAYERS[0],
    [selectedNode.layer],
  );

  const activeLayerMeta = useMemo(
    () => (activeLayer === 'all' ? null : ARCH_LAYERS.find((l) => l.layer === activeLayer) ?? null),
    [activeLayer],
  );

  const layerCounts = useMemo(() => {
    const counts: Record<1 | 2 | 3 | 4, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
    for (const n of ARCH_NODES) counts[n.layer] += 1;
    return counts;
  }, []);

  const handleSelectNode = useCallback((id: string) => {
    setSelectedNodeId(id);
  }, []);

  const handleSelectLayer = useCallback(
    (nextLayer: LayerFilter) => {
      setActiveLayer(nextLayer);
      if (nextLayer !== 'all') {
        const current = nodeById.get(selectedNodeId);
        if (!current || current.layer !== nextLayer) {
          const firstInLayer = ARCH_NODES.find((item) => item.layer === nextLayer);
          if (firstInLayer) setSelectedNodeId(firstInLayer.id);
        }
      }
    },
    [nodeById, selectedNodeId],
  );

  const flowNodes = useMemo<Node<ArchNodeRenderData>[]>(() => {
    return ARCH_NODES.map((spec) => {
      const accent = LAYER_ACCENT_BY_NUMBER[spec.layer];
      const isSelected = spec.id === selectedNode.id;
      const isDimmed = activeLayer !== 'all' && spec.layer !== activeLayer;
      return {
        id: spec.id,
        type: 'archSystem',
        position: spec.position,
        initialWidth: NODE_WIDTH,
        initialHeight: NODE_HEIGHT,
        draggable: false,
        selectable: true,
        selected: isSelected,
        data: {
          id: spec.id,
          layer: spec.layer,
          accent,
          title: spec.title,
          subtitle: spec.subtitle,
          badge: spec.badge,
          highlightMetric: spec.metrics[0]?.value ?? '',
          isSelected,
          isDimmed,
          onSelect: handleSelectNode,
        },
      };
    });
  }, [activeLayer, handleSelectNode, selectedNode.id]);

  const flowEdges = useMemo<Edge<ArchEdgeRenderData>[]>(() => {
    return ARCH_EDGES.map((spec) => {
      const sourceNode = nodeById.get(spec.source);
      const targetNode = nodeById.get(spec.target);
      const sourceLayer = sourceNode?.layer ?? 1;
      const targetLayer = targetNode?.layer ?? 2;
      const { sourceHandle, targetHandle, isHorizontal } = getEdgeHandlePair(
        spec.id,
        sourceLayer,
        targetLayer,
      );

      const touchesSelected =
        spec.source === selectedNode.id || spec.target === selectedNode.id;
      const touchesActiveLayer =
        activeLayer === 'all' ||
        sourceLayer === activeLayer ||
        targetLayer === activeLayer;
      const isDimmed = !touchesActiveLayer;
      const strokeColor = getEdgeStrokeToken(spec.kind);

      return {
        id: spec.id,
        type: 'archPulse',
        source: spec.source,
        target: spec.target,
        sourceHandle,
        targetHandle,
        label: spec.label,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: isHorizontal ? 13 : 15,
          height: isHorizontal ? 13 : 15,
          color: strokeColor,
        },
        data: {
          kind: spec.kind,
          label: spec.label,
          showLabel: showEdgeLabels,
          isHighlighted: touchesSelected && !isDimmed,
          isDimmed,
          isHorizontal,
        },
      };
    });
  }, [activeLayer, nodeById, selectedNode.id, showEdgeLabels]);

  const SelectedNodeIcon = NODE_ICONS[selectedNode.id] ?? Layers;

  return (
    <section
      className="arch-map-root"
      data-arch-theme={resolvedTheme}
      data-theme={resolvedTheme}
      aria-label="四层神经符号与个人智能体活体系统架构图"
    >
      {/* Top Control Band: 4-Layer Filter Capsules + Live Health Probe */}
      <div className="arch-topbar">
        <div className="arch-layer-filters" role="tablist" aria-label="四层系统架构筛选">
          <button
            type="button"
            role="tab"
            aria-selected={activeLayer === 'all'}
            data-active={activeLayer === 'all' ? 'true' : 'false'}
            className="arch-filter-pill"
            onClick={() => handleSelectLayer('all')}
          >
            <Layers className="h-4 w-4 shrink-0" strokeWidth={1.5} />
            <span>全部四层</span>
            <span className="arch-pill-count">{ARCH_NODES.length}</span>
          </button>

          {ARCH_LAYERS.map((layer) => {
            const active = activeLayer === layer.layer;
            const shortLabel =
              layer.layer === 1
                ? 'L1 感知'
                : layer.layer === 2
                  ? 'L2 推理'
                  : layer.layer === 3
                    ? 'L3 记忆'
                    : 'L4 安全';
            return (
              <button
                key={layer.code}
                type="button"
                role="tab"
                aria-selected={active}
                data-active={active ? 'true' : 'false'}
                data-accent={layer.accent}
                className="arch-filter-pill"
                onClick={() => handleSelectLayer(layer.layer)}
              >
                <span className="arch-layer-dot" data-accent={layer.accent} aria-hidden="true" />
                <span>{shortLabel}</span>
                <span className="arch-pill-count">{layerCounts[layer.layer]}</span>
              </button>
            );
          })}
        </div>

        <div className="arch-health-cluster" role="status" aria-live="polite">
          <div
            className="arch-health-pill"
            data-state={health.status}
            data-testid="arch-health-status"
          >
            <span className="arch-health-dot" data-state={health.status} aria-hidden="true" />
            <Activity className="h-4 w-4 shrink-0" strokeWidth={1.5} />
            <span className="arch-health-text">{health.summary}</span>
          </div>

          <button
            type="button"
            onClick={() => void runHealthProbe()}
            disabled={health.status === 'probing'}
            data-testid="arch-health-reprobe"
            className="arch-reprobe-btn"
          >
            <RefreshCw
              className={`h-4 w-4 shrink-0 ${health.status === 'probing' ? 'arch-spin' : ''}`}
              strokeWidth={1.5}
            />
            <span>重新探测</span>
          </button>
        </div>
      </div>

      {/* Main Split Frame: Left Live ReactFlow Architecture Canvas + Right Thesis Inspector Drawer */}
      <div className="arch-stage-grid">
        <div className="arch-canvas-shell">
          <div className="arch-canvas-strip">
            <div className="arch-strip-desc">
              {activeLayerMeta ? (
                <>
                  <span className="arch-strip-code" data-accent={activeLayerMeta.accent}>
                    {activeLayerMeta.code}
                  </span>
                  <span className="arch-strip-title">{activeLayerMeta.title}</span>
                  <span className="arch-strip-sep" aria-hidden="true">
                    ·
                  </span>
                  <span className="arch-strip-sub">{activeLayerMeta.subtitle}</span>
                </>
              ) : (
                <span className="arch-strip-sub">
                  点击任意架构节点，右侧实时联动开题报告模块、关键源码路径与评委应答要点
                </span>
              )}
            </div>
          </div>

          <ReactFlowProvider>
            <div ref={canvasRef} className="arch-canvas-viewport">
              <ReactFlow
                nodes={flowNodes}
                edges={flowEdges}
                nodeTypes={ARCH_NODE_TYPES}
                edgeTypes={ARCH_EDGE_TYPES}
                fitView
                fitViewOptions={ARCH_FIT_OPTIONS}
                minZoom={0.45}
                maxZoom={1.5}
                nodesDraggable={false}
                nodesConnectable={false}
                elementsSelectable
                panOnDrag
                zoomOnScroll
                onInit={(instance) => {
                  if (!IS_JSDOM) {
                    window.requestAnimationFrame(() => {
                      void instance.fitView({ ...ARCH_FIT_OPTIONS, duration: 0 });
                    });
                  }
                }}
                onNodeClick={(_event, node) => {
                  handleSelectNode(node.id);
                }}
                proOptions={{ hideAttribution: true }}
                aria-label="四层活体系统架构画布"
              >
                <ArchViewportAutoFit containerRef={canvasRef} fitTrigger={fitTrigger} />
                <Background
                  variant={BackgroundVariant.Dots}
                  gap={24}
                  size={1.2}
                  color={
                    resolvedTheme === 'dark'
                      ? 'rgba(226, 232, 240, 0.14)'
                      : 'rgba(24, 23, 22, 0.14)'
                  }
                />
              </ReactFlow>
            </div>

            {/* Dedicated Bottom Bar: Toolbar Left + Edge Legend Right (Zero Overlap With L4 Nodes) */}
            <div className="arch-canvas-footer">
              <ArchCanvasToolbar
                showEdgeLabels={showEdgeLabels}
                onToggleEdgeLabels={() => setShowEdgeLabels((prev) => !prev)}
                onRecenter={() => setFitTrigger((prev) => prev + 1)}
              />

              <div className="arch-edge-legend" aria-label="连线语义图例">
                <span className="arch-legend-item">
                  <span className="arch-legend-line" data-kind="primary" aria-hidden="true" />
                  主数据流
                </span>
                <span className="arch-legend-item">
                  <span className="arch-legend-line" data-kind="feedback" aria-hidden="true" />
                  记忆反哺闭环
                </span>
                <span className="arch-legend-item">
                  <span className="arch-legend-line" data-kind="guard" aria-hidden="true" />
                  安全守卫链
                </span>
              </div>
            </div>
          </ReactFlowProvider>
        </div>

        {/* Right Live Inspector Drawer */}
        <aside
          className="arch-inspector"
          aria-label="架构节点开题映射与源码抽屉"
          data-testid="arch-node-inspector"
        >
          <div className="arch-inspector-scroll">
            {/* Selected Node Header */}
            <header className="arch-inspector-header">
              <div className="arch-inspector-layer-row">
                <span className="arch-inspector-layer-pill" data-accent={selectedLayerMeta.accent}>
                  <SelectedNodeIcon className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                  <span>
                    {selectedLayerMeta.code} · {selectedLayerMeta.title}
                  </span>
                </span>
              </div>

              <h3 className="arch-inspector-title" data-testid="arch-inspector-title">
                {selectedNode.title}
              </h3>
              <p className="arch-inspector-subtitle">{selectedNode.subtitle}</p>
            </header>

            {/* Thesis Module Mapping */}
            <div className="arch-inspector-section">
              <div className="arch-section-heading">
                <BookOpen className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                <span>对应开题报告模块</span>
              </div>
              <p className="arch-thesis-text" data-testid="arch-inspector-thesis">
                {selectedNode.thesisModule}
              </p>
            </div>

            {/* Quantitative Core Metrics (Compact 3-Column Single Row) */}
            <div className="arch-inspector-section">
              <div className="arch-section-heading">
                <Gauge className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                <span>核心技术指标</span>
              </div>
              <div className="arch-metrics-grid">
                {selectedNode.metrics.map((item) => (
                  <div key={`${selectedNode.id}-${item.label}`} className="arch-metric-tile">
                    <div className="arch-metric-value">{item.value}</div>
                    <div className="arch-metric-label">{item.label}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Judge Defense Talking Point */}
            <div className="arch-inspector-section">
              <div className="arch-section-heading">
                <MessageSquareQuote className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                <span>评委追问应答要点</span>
              </div>
              <blockquote
                className="arch-defense-quote"
                data-accent={selectedLayerMeta.accent}
                data-testid="arch-inspector-note"
              >
                {selectedNode.defenseNote}
              </blockquote>
            </div>

            {/* Verified Source Paths */}
            <div className="arch-inspector-section">
              <div className="arch-section-heading">
                <FileCode2 className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                <span>关键源码模块路径</span>
              </div>
              <ul className="arch-source-list">
                {selectedNode.sourcePaths.map((path) => (
                  <li key={path} className="arch-source-item">
                    <code>{renderSourcePath(path)}</code>
                  </li>
                ))}
              </ul>
            </div>

            {/* Live Health Probe Detail Strip */}
            <div className="arch-inspector-section">
              <div className="arch-section-heading">
                <Activity className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                <span>实时健康探针明细</span>
              </div>
              <div className="arch-probe-detail" data-state={health.status}>
                <div className="arch-probe-row">
                  <code className="arch-probe-endpoint">{healthEndpoint}</code>
                  <span className="arch-probe-latency">
                    {health.status === 'live' && health.latencyMs !== null
                      ? `${health.latencyMs}ms`
                      : health.modeLabel}
                  </span>
                </div>
                <p className="arch-probe-desc">{health.detail}</p>
                {health.checkedAt && (
                  <div className="arch-probe-meta">
                    最近探测：{health.checkedAt} · 模式：{health.modeLabel}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Sticky Live Navigation CTA */}
          <div className="arch-inspector-footer">
            <button
              type="button"
              className="arch-navigate-cta"
              data-testid="arch-navigate-button"
              onClick={() => onNavigate?.(selectedNode.targetSpace, selectedNode.targetTab)}
            >
              <span>{selectedNode.targetLabel}</span>
              <ArrowUpRight className="h-4 w-4 shrink-0" strokeWidth={1.5} />
            </button>
          </div>
        </aside>
      </div>
    </section>
  );
}
