import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
  type ReactFlowInstance,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  BookmarkCheck,
  Code2,
  GitBranch,
  Lightbulb,
  Maximize2,
  Network,
  Plus,
  RefreshCw,
  Repeat,
  ShieldCheck,
  Sliders,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  createMemoryEvent,
  deleteMemoryEvent,
  emitDataMutated,
  getMemoryGraph,
  type MemoryEdgeDto,
  type MemoryGraphDto,
  type MemoryKind,
  type MemoryNodeDto,
} from './api';

export interface EpisodicMemoryGraphProps {
  goalId?: string | null;
  onMemoryForgotten?: (memoryId: string) => void;
}

type KindFilter = 'ALL' | MemoryKind;

interface KindVisualMeta {
  label: string;
  colorVar: string;
  bgVar: string;
  borderVar: string;
  Icon: typeof Repeat;
}

const MEMORY_KIND_META: Record<MemoryKind, KindVisualMeta> = {
  HABIT: {
    label: '习惯',
    colorVar: 'var(--gr-accent-text)',
    bgVar: 'var(--gr-accent-soft)',
    borderVar: 'var(--gr-accent-border)',
    Icon: Repeat,
  },
  PREFERENCE: {
    label: '偏好',
    colorVar: 'var(--gr-ai)',
    bgVar: 'var(--gr-ai-soft)',
    borderVar: 'var(--gr-ai-border)',
    Icon: Sliders,
  },
  LESSON: {
    label: '教训',
    colorVar: 'var(--gr-amber)',
    bgVar: 'var(--gr-amber-soft)',
    borderVar: 'var(--gr-amber-border)',
    Icon: Lightbulb,
  },
  FACT: {
    label: '事实',
    colorVar: 'var(--gr-emerald)',
    bgVar: 'var(--gr-emerald-soft)',
    borderVar: 'var(--gr-emerald-border)',
    Icon: BookmarkCheck,
  },
};

const KIND_ORDER: MemoryKind[] = ['HABIT', 'PREFERENCE', 'LESSON', 'FACT'];

const DISSOLVE_PARTICLES: ReadonlyArray<{ x: number; y: number; size: number }> = [
  { x: -34, y: -22, size: 5 },
  { x: 36, y: -26, size: 4 },
  { x: -42, y: 12, size: 4 },
  { x: 44, y: 10, size: 5 },
  { x: -16, y: 30, size: 3 },
  { x: 20, y: 28, size: 4 },
];

const NODE_WIDTH = 264;
const COL_GAP = 84;
const ROW_GAP = 28;
const CANVAS_PAD_X = 48;
const CANVAS_PAD_Y = 40;

export interface MemoryNodeLayoutBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

function readXrayFlag(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.dataset.xray === 'true';
}

function useXrayMode(): boolean {
  const [xray, setXray] = useState<boolean>(readXrayFlag);

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const sync = () => setXray(readXrayFlag());
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-xray'],
    });
    return () => observer.disconnect();
  }, []);

  return xray;
}

function estimateNodeHeight(memory: MemoryNodeDto): number {
  const charsPerLine = 16;
  const contentLines = Math.min(
    2,
    Math.max(1, Math.ceil((memory.content?.trim().length || 1) / charsPerLine)),
  );
  const tagRowHeight = memory.tags.length > 0 ? 22 : 0;
  return Math.max(132, 86 + contentLines * 22 + tagRowHeight);
}

/**
 * 确定性分层防碰撞自动排布：
 * 1) 按记忆类别顺序聚合，保持视觉脉络清晰；
 * 2) 按 13px+ 排版动态估算节点高度；
 * 3) 黄金平衡列分配 + 交错纵向相位（降低水平边重叠）；
 * 4) 列内防碰撞扫描，确保任意筛选/增删节点均不重叠、不拥挤、不贴边。
 */
export function computeMemoryGraphLayout(
  nodes: MemoryNodeDto[],
): Map<string, MemoryNodeLayoutBox> {
  const layout = new Map<string, MemoryNodeLayoutBox>();
  if (nodes.length === 0) return layout;

  const kindRank = new Map<MemoryKind, number>(KIND_ORDER.map((kind, idx) => [kind, idx]));

  const sorted = [...nodes].sort((a, b) => {
    const rankDiff = (kindRank.get(a.kind) ?? 99) - (kindRank.get(b.kind) ?? 99);
    if (rankDiff !== 0) return rankDiff;
    if (b.confidence !== a.confidence) return b.confidence - a.confidence;
    return b.recallCount - a.recallCount;
  });

  const colCount = sorted.length === 1 ? 1 : sorted.length <= 6 ? 2 : 3;
  const columns: Array<{ nextY: number; items: Array<{ node: MemoryNodeDto; height: number }> }> =
    Array.from({ length: colCount }, (_, colIdx) => ({
      nextY: CANVAS_PAD_Y + (colIdx % 2 === 1 ? 24 : 0),
      items: [],
    }));

  const grouped = KIND_ORDER.map((kind) => sorted.filter((n) => n.kind === kind)).filter(
    (group) => group.length > 0,
  );

  for (const group of grouped) {
    let targetColIdx = 0;
    for (let i = 1; i < columns.length; i += 1) {
      if (columns[i].nextY < columns[targetColIdx].nextY) {
        targetColIdx = i;
      }
    }

    for (const node of group) {
      const height = estimateNodeHeight(node);
      if (columns[targetColIdx].items.length >= Math.ceil(sorted.length / colCount) + 1) {
        let lightest = 0;
        for (let i = 1; i < columns.length; i += 1) {
          if (columns[i].nextY < columns[lightest].nextY) {
            lightest = i;
          }
        }
        targetColIdx = lightest;
      }

      const col = columns[targetColIdx];
      col.items.push({ node, height });
      col.nextY += height + ROW_GAP;
    }
  }

  columns.forEach((col, colIdx) => {
    const x = CANVAS_PAD_X + colIdx * (NODE_WIDTH + COL_GAP);
    let cursorY = CANVAS_PAD_Y + (colIdx % 2 === 1 ? 24 : 0);
    for (const { node, height } of col.items) {
      layout.set(node.memoryId, {
        x,
        y: cursorY,
        width: NODE_WIDTH,
        height,
      });
      cursorY += height + ROW_GAP;
    }
  });

  return layout;
}

function formatMonthDay(raw: string | null): string | null {
  if (!raw) return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  const mm = String(parsed.getMonth() + 1).padStart(2, '0');
  const dd = String(parsed.getDate()).padStart(2, '0');
  return `${mm}/${dd}`;
}

function formatEffectiveStatus(validFrom: string | null, validTo: string | null): string {
  const fromLabel = formatMonthDay(validFrom);
  const toLabel = formatMonthDay(validTo);
  if (!validTo) {
    return fromLabel ? `持续生效 · 始于 ${fromLabel}` : '持续生效';
  }
  if (fromLabel && toLabel) {
    return `已停用 · ${fromLabel} 至 ${toLabel}`;
  }
  return toLabel ? `已停用 · 止于 ${toLabel}` : '已停用';
}

function formatRecordedTime(raw: string | null): string {
  if (!raw) return '刚刚记下';
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  const now = new Date();
  const mm = String(parsed.getMonth() + 1).padStart(2, '0');
  const dd = String(parsed.getDate()).padStart(2, '0');
  const hh = String(parsed.getHours()).padStart(2, '0');
  const mi = String(parsed.getMinutes()).padStart(2, '0');
  if (parsed.getFullYear() === now.getFullYear()) {
    return `${mm}月${dd}日 ${hh}:${mi}`;
  }
  return `${parsed.getFullYear()}年${mm}月${dd}日 ${hh}:${mi}`;
}

function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

interface EpisodicNodeData extends Record<string, unknown> {
  memory: MemoryNodeDto;
  selected: boolean;
  dissolving: boolean;
  prefersReducedMotion: boolean;
  xrayMode: boolean;
  onSelect: (memoryId: string) => void;
}

function EpisodicMemoryCustomNode({ data }: NodeProps<Node<EpisodicNodeData>>) {
  const { memory, selected, dissolving, prefersReducedMotion, xrayMode, onSelect } = data;
  const meta = MEMORY_KIND_META[memory.kind] ?? MEMORY_KIND_META.FACT;
  const KindIcon = meta.Icon;
  const confidencePct = Math.round(memory.confidence * 100);
  const [previewOpen, setPreviewOpen] = useState(false);
  const hasLongContent = memory.content.trim().length > 26;

  return (
    <motion.div
      data-dissolving={dissolving ? 'true' : 'false'}
      animate={
        dissolving
          ? prefersReducedMotion
            ? { opacity: 0 }
            : { opacity: 0, scale: 0.82, y: -8, filter: 'blur(7px)' }
          : { opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }
      }
      transition={{
        duration: prefersReducedMotion ? 0.01 : 0.28,
        ease: [0.22, 1, 0.36, 1],
      }}
      className="relative"
      onMouseEnter={() => {
        if (hasLongContent) setPreviewOpen(true);
      }}
      onMouseLeave={() => setPreviewOpen(false)}
    >
      {/* 物理消散粒子微光 */}
      {dissolving && !prefersReducedMotion ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
        >
          {DISSOLVE_PARTICLES.map((pt, idx) => (
            <motion.span
              key={idx}
              initial={{ opacity: 0.9, scale: 1, x: 0, y: 0 }}
              animate={{ opacity: 0, scale: 0.2, x: pt.x, y: pt.y }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="absolute rounded-full"
              style={{
                width: pt.size,
                height: pt.size,
                backgroundColor: idx % 2 === 0 ? 'var(--gr-rose)' : meta.colorVar,
              }}
            />
          ))}
        </div>
      ) : null}

      <Handle
        type="target"
        position={Position.Left}
        className="!h-2 !w-2 !border !border-[var(--bg-surface)] !bg-[var(--gr-border-strong)]"
      />
      <button
        type="button"
        disabled={dissolving}
        onClick={() => onSelect(memory.memoryId)}
        onFocus={() => {
          if (hasLongContent) setPreviewOpen(true);
        }}
        onBlur={() => setPreviewOpen(false)}
        aria-pressed={selected}
        aria-label={`选择${meta.label}记忆：${memory.content}`}
        className="relative w-[264px] cursor-pointer overflow-hidden rounded-[12px] border p-3.5 text-left transition-all"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: dissolving
            ? 'var(--gr-rose-border)'
            : selected
              ? meta.colorVar
              : 'var(--gr-border-strong)',
          boxShadow: selected ? `0 0 0 1px ${meta.borderVar}` : 'var(--gr-shadow-card)',
        }}
      >
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-0 w-[3px]"
          style={{
            backgroundColor: dissolving ? 'var(--gr-rose)' : meta.colorVar,
          }}
        />
        <div className="flex items-center justify-between gap-2 pl-2">
          <span
            className="inline-flex items-center gap-1.5 text-[13px] font-semibold"
            style={{ color: meta.colorVar }}
          >
            <KindIcon className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            <span>{meta.label}</span>
          </span>
          <span className="gr-v2-mono gr-nums text-[13px] text-[var(--gr-text-muted)]">
            {xrayMode ? memory.memoryId : `${confidencePct}%`}
          </span>
        </div>

        <p className="mt-2 line-clamp-2 pl-2 text-[13px] font-medium leading-[1.55] text-[var(--gr-text)]">
          {memory.content}
        </p>

        <div className="mt-2.5 flex items-center justify-between gap-2 pl-2 text-[13px] text-[var(--gr-text-muted)]">
          <span className="gr-nums truncate">
            {formatMonthDay(memory.validFrom) ? `${formatMonthDay(memory.validFrom)} 起` : '持续生效'}
          </span>
          {memory.tags.length > 0 ? (
            <span className="shrink-0 truncate text-[var(--gr-text-secondary)]">
              #{memory.tags[0]}
            </span>
          ) : null}
        </div>
      </button>

      {/* Custom Controlled Hover / Focus Popover Card (ZERO native title=) */}
      {previewOpen && !dissolving ? (
        <div
          role="tooltip"
          className="pointer-events-none absolute bottom-full left-0 z-30 mb-2 w-[300px] rounded-[10px] border border-[var(--gr-border-strong)] bg-[var(--bg-overlay)] p-3.5 text-left shadow-[var(--gr-shadow-popover)] backdrop-blur-md"
        >
          <p className="text-[13px] font-medium leading-[1.6] text-[var(--gr-text)]">
            {memory.content}
          </p>
          <p className="gr-nums mt-1.5 text-[13px] text-[var(--gr-text-muted)]">
            {formatEffectiveStatus(memory.validFrom, memory.validTo)}
          </p>
        </div>
      ) : null}

      <Handle
        type="source"
        position={Position.Right}
        className="!h-2 !w-2 !border !border-[var(--bg-surface)] !bg-[var(--gr-border-strong)]"
      />
    </motion.div>
  );
}

const MEMORY_NODE_TYPES = {
  episodicMemory: EpisodicMemoryCustomNode,
};

export function EpisodicMemoryGraph({
  goalId = null,
  onMemoryForgotten,
}: EpisodicMemoryGraphProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const xrayMode = useXrayMode();

  const [graph, setGraph] = useState<MemoryGraphDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [kindFilter, setKindFilter] = useState<KindFilter>('ALL');
  const [selectedMemoryId, setSelectedMemoryId] = useState<string | null>(null);
  const [hoveredIndexId, setHoveredIndexId] = useState<string | null>(null);
  const [hoveredRelatedId, setHoveredRelatedId] = useState<string | null>(null);
  const [forgettingId, setForgettingId] = useState<string | null>(null);
  const [dissolvingId, setDissolvingId] = useState<string | null>(null);
  const [forgottenCount, setForgottenCount] = useState(0);

  // Add new memory inline form state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newKind, setNewKind] = useState<MemoryKind>('HABIT');
  const [newContent, setNewContent] = useState('');
  const [newTagsInput, setNewTagsInput] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const flowInstanceRef = useRef<ReactFlowInstance<Node<EpisodicNodeData>, Edge> | null>(null);
  const unmountedRef = useRef(false);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
    };
  }, []);

  const loadGraph = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setErrorMessage(null);
    try {
      const res = await getMemoryGraph();
      if (unmountedRef.current) return;
      setGraph(res.data);
      setSelectedMemoryId((prev) => {
        if (prev && res.data.nodes.some((n) => n.memoryId === prev)) return prev;
        return res.data.nodes[0]?.memoryId ?? null;
      });
      if (isManualRefresh) {
        toast.success('已同步最新记忆图谱');
      }
    } catch (err) {
      if (unmountedRef.current) return;
      setErrorMessage(err instanceof Error ? err.message : '加载习惯与偏好记忆失败');
    } finally {
      if (!unmountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadGraph(false);
  }, [loadGraph]);

  const filteredNodes = useMemo(() => {
    if (!graph) return [];
    if (kindFilter === 'ALL') return graph.nodes;
    return graph.nodes.filter((n) => n.kind === kindFilter);
  }, [graph, kindFilter]);

  const visibleNodeIdSet = useMemo(
    () => new Set(filteredNodes.map((n) => n.memoryId)),
    [filteredNodes],
  );

  const filteredEdges = useMemo(() => {
    if (!graph) return [];
    return graph.edges.filter(
      (edge) => visibleNodeIdSet.has(edge.source) && visibleNodeIdSet.has(edge.target),
    );
  }, [graph, visibleNodeIdSet]);

  const layoutBoxes = useMemo(
    () => computeMemoryGraphLayout(filteredNodes),
    [filteredNodes],
  );

  const layoutSignature = useMemo(
    () => `${kindFilter}::${filteredNodes.map((n) => n.memoryId).join(',')}`,
    [filteredNodes, kindFilter],
  );

  const triggerFitView = useCallback(
    (animate = true) => {
      const inst = flowInstanceRef.current;
      if (!inst || typeof inst.fitView !== 'function') return;
      void inst.fitView({
        padding: 0.18,
        maxZoom: 0.94,
        minZoom: 0.35,
        duration: animate && !prefersReducedMotion ? 260 : 0,
      });
    },
    [prefersReducedMotion],
  );

  useEffect(() => {
    if (filteredNodes.length === 0) return;
    const rafId = window.requestAnimationFrame(() => {
      triggerFitView(false);
    });
    const t1 = window.setTimeout(() => {
      triggerFitView(true);
    }, 90);
    const t2 = window.setTimeout(() => {
      triggerFitView(false);
    }, 240);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [filteredNodes.length, layoutSignature, triggerFitView]);

  const selectedMemory = useMemo(() => {
    if (!graph) return null;
    if (selectedMemoryId) {
      const exact = graph.nodes.find((n) => n.memoryId === selectedMemoryId);
      if (exact) return exact;
    }
    return filteredNodes[0] ?? graph.nodes[0] ?? null;
  }, [filteredNodes, graph, selectedMemoryId]);

  const relatedEdges = useMemo(() => {
    if (!graph || !selectedMemory) return [];
    return graph.edges
      .filter(
        (edge) =>
          edge.source === selectedMemory.memoryId || edge.target === selectedMemory.memoryId,
      )
      .map((edge) => {
        const peerId = edge.source === selectedMemory.memoryId ? edge.target : edge.source;
        const peerNode = graph.nodes.find((n) => n.memoryId === peerId) ?? null;
        return { edge, peerNode };
      });
  }, [graph, selectedMemory]);

  const countsByKind = useMemo(() => {
    const counts: Record<KindFilter, number> = {
      ALL: graph?.nodes.length ?? 0,
      HABIT: 0,
      PREFERENCE: 0,
      LESSON: 0,
      FACT: 0,
    };
    if (!graph) return counts;
    for (const node of graph.nodes) {
      counts[node.kind] += 1;
    }
    return counts;
  }, [graph]);

  const handleSelectMemory = useCallback((memoryId: string) => {
    setSelectedMemoryId(memoryId);
  }, []);

  const flowNodes: Node<EpisodicNodeData>[] = useMemo(
    () =>
      filteredNodes.map((memory) => {
        const box = layoutBoxes.get(memory.memoryId) ?? {
          x: CANVAS_PAD_X,
          y: CANVAS_PAD_Y,
          width: NODE_WIDTH,
          height: 140,
        };
        return {
          id: memory.memoryId,
          type: 'episodicMemory',
          position: { x: box.x, y: box.y },
          initialWidth: box.width,
          initialHeight: box.height,
          data: {
            memory,
            selected: selectedMemory?.memoryId === memory.memoryId,
            dissolving: dissolvingId === memory.memoryId,
            prefersReducedMotion,
            xrayMode,
            onSelect: handleSelectMemory,
          },
        };
      }),
    [
      dissolvingId,
      filteredNodes,
      handleSelectMemory,
      layoutBoxes,
      prefersReducedMotion,
      selectedMemory?.memoryId,
      xrayMode,
    ],
  );

  const flowEdges: Edge[] = useMemo(
    () =>
      filteredEdges.map((edge, idx) => {
        const isSupersedes = edge.relation === 'supersedes';
        const strokeColor = isSupersedes ? 'var(--gr-accent)' : 'var(--gr-border-strong)';
        const isConnectedToDissolving =
          dissolvingId !== null &&
          (edge.source === dissolvingId || edge.target === dissolvingId);
        return {
          id: `${edge.source}-${edge.target}-${edge.relation}-${idx}`,
          source: edge.source,
          target: edge.target,
          type: 'smoothstep',
          animated: isSupersedes && !prefersReducedMotion,
          label: isSupersedes ? '更新替代' : '相关',
          labelStyle: {
            fill: 'var(--gr-text)',
            fontSize: 13,
            fontWeight: 500,
          },
          labelBgPadding: [8, 4] as [number, number],
          labelBgBorderRadius: 6,
          labelBgStyle: {
            fill: 'var(--bg-surface)',
            fillOpacity: 0.96,
            stroke: 'var(--gr-border)',
            strokeWidth: 1,
          },
          style: {
            stroke: strokeColor,
            strokeWidth: isSupersedes ? 2 : 1.5,
            strokeDasharray: isSupersedes ? '6 4' : undefined,
            opacity: isConnectedToDissolving ? 0.15 : 0.85,
            transition: 'opacity 240ms ease',
          },
          markerEnd: isSupersedes
            ? {
                type: MarkerType.ArrowClosed,
                color: 'var(--gr-accent)',
                width: 14,
                height: 14,
              }
            : undefined,
        };
      }),
    [dissolvingId, filteredEdges, prefersReducedMotion],
  );

  const parsedDraftTags = useMemo(
    () =>
      Array.from(
        new Set(
          newTagsInput
            .split(/[,，\s]+/)
            .map((t) => t.trim())
            .filter(Boolean),
        ),
      ),
    [newTagsInput],
  );

  const handleCreateMemory = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedContent = newContent.trim();
    if (!trimmedContent) {
      setFormError('请输入一条你想让我记住的习惯或偏好');
      return;
    }

    setFormError(null);
    setIsCreating(true);
    try {
      const res = await createMemoryEvent({
        kind: newKind,
        content: trimmedContent,
        tags: parsedDraftTags,
        goalId,
        confidence: 0.92,
      });
      if (unmountedRef.current) return;
      const createdNode = res.data;

      setGraph((prev) => {
        if (!prev) {
          return {
            nodes: [createdNode],
            edges: [],
            drift: { status: 'healthy', avgRecallConfidence: createdNode.confidence },
          };
        }

        const dedupedNodes = prev.nodes.some((n) => n.memoryId === createdNode.memoryId)
          ? prev.nodes
          : [createdNode, ...prev.nodes];

        const extraEdges: MemoryEdgeDto[] = [];
        for (const existing of prev.nodes) {
          if (existing.memoryId === createdNode.memoryId) continue;
          const sharesTag = existing.tags.some((tag) => createdNode.tags.includes(tag));
          if (sharesTag) {
            extraEdges.push({
              source: createdNode.memoryId,
              target: existing.memoryId,
              relation: 'same_tag',
            });
          }
        }

        const avgConfidence =
          dedupedNodes.length > 0
            ? Number(
                (
                  dedupedNodes.reduce((sum, item) => sum + item.confidence, 0) /
                  dedupedNodes.length
                ).toFixed(2),
              )
            : prev.drift.avgRecallConfidence;

        return {
          nodes: dedupedNodes,
          edges: [...prev.edges, ...extraEdges],
          drift: {
            ...prev.drift,
            avgRecallConfidence: avgConfidence,
          },
        };
      });

      setKindFilter('ALL');
      setSelectedMemoryId(createdNode.memoryId);
      setNewContent('');
      setNewTagsInput('');
      setShowCreateForm(false);
      emitDataMutated();
      toast.success('已记住这条习惯偏好并更新关系图');

      if (res.source === 'api') {
        void getMemoryGraph()
          .then((fresh) => {
            if (unmountedRef.current || fresh.source !== 'api') return;
            setGraph(fresh.data);
          })
          .catch(() => {
            // Retain local state if background refresh fails
          });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存记忆失败');
    } finally {
      if (!unmountedRef.current) {
        setIsCreating(false);
      }
    }
  };

  const handleForgetMemory = async (memory: MemoryNodeDto) => {
    if (forgettingId || dissolvingId) return;
    setForgettingId(memory.memoryId);
    try {
      const delRes = await deleteMemoryEvent(memory.memoryId);
      if (unmountedRef.current) return;

      setDissolvingId(memory.memoryId);
      await delayMs(prefersReducedMotion ? 16 : 300);
      if (unmountedRef.current) return;

      setGraph((prev) => {
        if (!prev) return prev;
        const remainingNodes = prev.nodes.filter((n) => n.memoryId !== memory.memoryId);
        const remainingEdges = prev.edges.filter(
          (edge) => edge.source !== memory.memoryId && edge.target !== memory.memoryId,
        );
        const nextAvg =
          remainingNodes.length > 0
            ? Number(
                (
                  remainingNodes.reduce((sum, item) => sum + item.confidence, 0) /
                  remainingNodes.length
                ).toFixed(2),
              )
            : 1;

        setSelectedMemoryId(remainingNodes[0]?.memoryId ?? null);

        return {
          nodes: remainingNodes,
          edges: remainingEdges,
          drift: {
            status: nextAvg >= 0.78 ? 'healthy' : 'watch',
            avgRecallConfidence: nextAvg,
          },
        };
      });

      setDissolvingId(null);
      setForgottenCount((prev) => prev + 1);
      emitDataMutated();
      toast.success('已彻底遗忘这条记忆，后续规划与对话不会再参考它');
      onMemoryForgotten?.(memory.memoryId);

      if (delRes.source === 'api') {
        void getMemoryGraph()
          .then((fresh) => {
            if (unmountedRef.current || fresh.source !== 'api') return;
            setGraph(fresh.data);
          })
          .catch(() => {
            // Silent background consistency sync
          });
      }
    } catch (err) {
      if (!unmountedRef.current) {
        setDissolvingId(null);
      }
      toast.error(err instanceof Error ? err.message : '删除记忆失败');
    } finally {
      if (!unmountedRef.current) {
        setForgettingId(null);
      }
    }
  };

  if (loading && !graph) {
    return (
      <section aria-label="我记住的习惯与偏好加载中" className="space-y-6">
        <div className="h-14 animate-pulse rounded-[12px] bg-[var(--bg-surface)]" />
        <div className="grid gap-6 border-t border-[var(--gr-border)] pt-6 xl:grid-cols-12">
          <div className="h-[420px] animate-pulse rounded-[12px] bg-[var(--bg-surface)] xl:col-span-7" />
          <div className="h-[420px] animate-pulse rounded-[12px] bg-[var(--bg-surface)] xl:col-span-5" />
        </div>
      </section>
    );
  }

  if (errorMessage && !graph) {
    return (
      <section
        aria-label="我记住的习惯与偏好加载失败"
        className="flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-6"
      >
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[15px] font-semibold text-[var(--gr-danger)]">
            <AlertTriangle className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            <span>记忆图谱暂不可用</span>
          </div>
          <p className="text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)]">
            {errorMessage}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadGraph(false)}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-transparent px-3.5 py-2 text-[13px] font-medium text-[var(--gr-text)] hover:bg-[var(--gr-surface-hover)]"
        >
          <RefreshCw className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          <span>重试加载</span>
        </button>
      </section>
    );
  }

  if (!graph) return null;

  const isHealthyDrift = graph.drift.status === 'healthy';
  const avgConfidencePct = Math.round(graph.drift.avgRecallConfidence * 100);
  const driftRatePct = Math.max(0, 100 - avgConfidencePct);
  const isSelectedDissolving = Boolean(
    selectedMemory && dissolvingId === selectedMemory.memoryId,
  );

  return (
    <section aria-label="我记住的习惯与偏好" className="space-y-6">
      {/* Flat Header Strip */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-[18px] font-semibold tracking-[-0.015em] text-[var(--gr-text)]">
              我记住的习惯与偏好
            </h2>
            <span className="gr-v2-mono gr-nums text-[13px] text-[var(--gr-text-muted)]">
              {graph.nodes.length} 条记忆 · {graph.edges.length} 条关联
            </span>
            <span className="inline-flex items-center gap-1.5 text-[13px] text-[var(--gr-text-muted)]">
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full"
                style={{
                  backgroundColor: isHealthyDrift ? 'var(--gr-emerald)' : 'var(--gr-amber)',
                }}
              />
              <span className="gr-nums">
                {isHealthyDrift ? '记忆稳定' : '建议复查'} · {avgConfidencePct}%
              </span>
            </span>
          </div>
          <p className="text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)]">
            这些是我从你过往记录中记住的节奏与偏好，你可以随时查看、手动补充，或彻底遗忘不再适用的条目。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            aria-label="刷新情景记忆图谱"
            disabled={refreshing || loading}
            onClick={() => void loadGraph(true)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-transparent px-3.5 py-2 text-[13px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw
              className={`h-4 w-4 ${refreshing && !prefersReducedMotion ? 'animate-spin' : ''}`}
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <span>刷新</span>
          </button>

          <button
            type="button"
            onClick={() => setShowCreateForm((prev) => !prev)}
            aria-expanded={showCreateForm}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--gr-cta-bg)] px-4 py-2 text-[13px] font-semibold text-[var(--gr-cta-fg)] transition-opacity hover:opacity-90 active:scale-[0.98]"
          >
            {showCreateForm ? (
              <X className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <Plus className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            )}
            <span>{showCreateForm ? '收起表单' : '新增约束记忆'}</span>
          </button>
        </div>
      </div>

      {/* Single-row Monochrome Filter & Canvas Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--gr-border)] pt-5">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="记忆类型筛选">
          {(['ALL', ...KIND_ORDER] as KindFilter[]).map((filterKey) => {
            const active = kindFilter === filterKey;
            const label = filterKey === 'ALL' ? '全部' : MEMORY_KIND_META[filterKey].label;
            const meta = filterKey === 'ALL' ? null : MEMORY_KIND_META[filterKey];

            return (
              <button
                key={filterKey}
                type="button"
                aria-pressed={active}
                onClick={() => setKindFilter(filterKey)}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border px-3 py-1.5 text-[13px] font-medium transition-colors ${
                  active
                    ? 'border-[var(--gr-border-strong)] bg-[var(--bg-surface)] text-[var(--gr-text)]'
                    : 'border-transparent bg-transparent text-[var(--gr-text-secondary)] hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]'
                }`}
              >
                {meta ? (
                  <meta.Icon
                    className="h-4 w-4"
                    strokeWidth={1.5}
                    style={{ color: active ? meta.colorVar : 'var(--gr-text-muted)' }}
                    aria-hidden="true"
                  />
                ) : null}
                <span>{label}</span>
                <span className="gr-v2-mono gr-nums text-[13px] text-[var(--gr-text-muted)]">
                  {countsByKind[filterKey]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3.5 text-[13px] text-[var(--gr-text-muted)]">
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-block h-0.5 w-4 rounded-full bg-[var(--gr-border-strong)]"
            />
            <span>相关</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[var(--gr-accent)]"
            />
            <span>更新替代</span>
          </span>

          <button
            type="button"
            onClick={() => triggerFitView(true)}
            disabled={filteredNodes.length === 0}
            aria-label="自适应居中图谱视图"
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-transparent px-3 py-1.5 text-[13px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Maximize2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            <span>自适应居中</span>
          </button>

          {forgottenCount > 0 ? (
            <span className="gr-v2-mono gr-nums text-[13px] font-medium text-[var(--gr-emerald)]">
              本次已彻底抹除 {forgottenCount} 条
            </span>
          ) : null}
        </div>
      </div>

      {/* Inline Expandable Form: Manual Constraint Memory Creation */}
      <AnimatePresence initial={false}>
        {showCreateForm ? (
          <motion.form
            key="create-memory-form"
            onSubmit={handleCreateMemory}
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
            transition={{ duration: prefersReducedMotion ? 0.01 : 0.18 }}
            className="rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-6"
            aria-label="新增约束记忆表单"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
              <span className="text-[15px] font-semibold text-[var(--gr-text)]">
                补充一条习惯或偏好
              </span>
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="选择记忆类型">
                {KIND_ORDER.map((kind) => {
                  const meta = MEMORY_KIND_META[kind];
                  const active = newKind === kind;
                  return (
                    <button
                      key={kind}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setNewKind(kind)}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border px-3 py-1.5 text-[13px] font-medium transition-colors"
                      style={{
                        backgroundColor: active ? meta.bgVar : 'transparent',
                        borderColor: active ? meta.borderVar : 'var(--gr-border-strong)',
                        color: active ? meta.colorVar : 'var(--gr-text-secondary)',
                      }}
                    >
                      <meta.Icon className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                      <span>{meta.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-4 border-t border-[var(--gr-border)] pt-4">
              <div className="grid gap-4 md:grid-cols-12">
                <div className="space-y-1.5 md:col-span-8">
                  <label
                    htmlFor="memory-content-input"
                    className="block text-[13px] font-medium text-[var(--gr-text-secondary)]"
                  >
                    记忆内容
                  </label>
                  <input
                    id="memory-content-input"
                    type="text"
                    value={newContent}
                    onChange={(e) => {
                      setNewContent(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    placeholder="例如：周三晚间 21:00 后不排深度算法题，优先安排轻复盘"
                    className="w-full rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-[14.5px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] focus:border-[var(--gr-text)] focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5 md:col-span-4">
                  <label
                    htmlFor="memory-tags-input"
                    className="block text-[13px] font-medium text-[var(--gr-text-secondary)]"
                  >
                    关联标签（逗号分隔）
                  </label>
                  <input
                    id="memory-tags-input"
                    type="text"
                    value={newTagsInput}
                    onChange={(e) => setNewTagsInput(e.target.value)}
                    placeholder="精力管理, 排期约束"
                    className="w-full rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-[14.5px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] focus:border-[var(--gr-text)] focus:outline-none"
                  />
                </div>
              </div>

              {formError ? (
                <p className="text-[13px] font-medium text-[var(--gr-danger)]">{formError}</p>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  {parsedDraftTags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1 text-[13px] text-[var(--gr-text-secondary)]"
                    >
                      <Tag className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                      <span>{tag}</span>
                    </span>
                  ))}
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setShowCreateForm(false)}
                    className="cursor-pointer rounded-[8px] border border-[var(--gr-border-strong)] bg-transparent px-3.5 py-2 text-[13px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    disabled={isCreating}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--gr-cta-bg)] px-4 py-2 text-[13px] font-semibold text-[var(--gr-cta-fg)] transition-opacity hover:opacity-90 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <Plus className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                    <span>{isCreating ? '写入中...' : '写入记忆图谱'}</span>
                  </button>
                </div>
              </div>
            </div>
          </motion.form>
        ) : null}
      </AnimatePresence>

      {/* Main Split: Graph Canvas + Flat Detail Panel (24px gap) */}
      <div className="grid gap-6 xl:grid-cols-12">
        {/* Left: Interactive ReactFlow Canvas + Flat Keyboard-Accessible Index */}
        <div className="space-y-6 xl:col-span-7">
          <div
            className="relative h-[430px] w-full overflow-hidden rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] sm:h-[450px]"
            aria-label="情景记忆关系图谱画布"
          >
            {filteredNodes.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center p-6 text-center">
                <Network className="h-7 w-7 text-[var(--gr-text-muted)]" strokeWidth={1.5} aria-hidden="true" />
                <p className="mt-3 text-[15px] font-medium text-[var(--gr-text)]">
                  当前分类下还没有记录
                </p>
                <p className="mt-1.5 text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)]">
                  可以切换其他分类，或点击「新增约束记忆」补充一条新习惯
                </p>
              </div>
            ) : (
              <ReactFlow
                nodes={flowNodes}
                edges={flowEdges}
                nodeTypes={MEMORY_NODE_TYPES}
                onInit={(instance) => {
                  flowInstanceRef.current = instance;
                  window.requestAnimationFrame(() => {
                    void instance.fitView({
                      padding: 0.18,
                      maxZoom: 0.94,
                      minZoom: 0.35,
                      duration: 0,
                    });
                  });
                }}
                onNodeClick={(_event, node) => handleSelectMemory(node.id)}
                fitView
                fitViewOptions={{ padding: 0.18, maxZoom: 0.94, minZoom: 0.35 }}
                minZoom={0.35}
                maxZoom={1.55}
                proOptions={{ hideAttribution: true }}
              >
                <Background
                  variant={BackgroundVariant.Dots}
                  gap={22}
                  size={1.2}
                  color="var(--gr-border-strong)"
                />
                <Controls showInteractive={false} position="bottom-right" />
              </ReactFlow>
            )}
          </div>

          {/* Flat Hairline-Divided Accessible Memory Index with Custom Hover Preview */}
          <div className="space-y-3 border-t border-[var(--gr-border)] pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[14.5px] font-semibold text-[var(--gr-text)]">
                全部记忆条目
              </span>
              <span className="text-[13px] text-[var(--gr-text-muted)]">
                悬停可看完整内容，点选可在右侧查看详情或彻底忘记
              </span>
            </div>

            {filteredNodes.length === 0 ? (
              <p className="py-2 text-[14.5px] text-[var(--gr-text-muted)]">暂无匹配条目</p>
            ) : (
              <div
                className="divide-y divide-[var(--gr-border)] border-t border-b border-[var(--gr-border)]"
                role="list"
                aria-label="记忆节点清单"
              >
                <AnimatePresence mode="popLayout" initial={false}>
                  {filteredNodes.map((node) => {
                    const meta = MEMORY_KIND_META[node.kind] ?? MEMORY_KIND_META.FACT;
                    const isSelected = selectedMemory?.memoryId === node.memoryId;
                    const isItemDissolving = dissolvingId === node.memoryId;
                    const showPopover =
                      hoveredIndexId === node.memoryId &&
                      node.content.trim().length > 24 &&
                      !isItemDissolving;

                    return (
                      <div key={node.memoryId} className="relative" role="listitem">
                        <motion.button
                          type="button"
                          layout={!prefersReducedMotion}
                          initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0 }}
                          animate={
                            isItemDissolving
                              ? prefersReducedMotion
                                ? { opacity: 0 }
                                : { opacity: 0, scale: 0.94, filter: 'blur(6px)' }
                              : { opacity: 1, scale: 1, filter: 'blur(0px)' }
                          }
                          exit={
                            prefersReducedMotion
                              ? { opacity: 0 }
                              : { opacity: 0, scale: 0.94, filter: 'blur(6px)' }
                          }
                          transition={{ duration: prefersReducedMotion ? 0.01 : 0.22 }}
                          aria-pressed={isSelected}
                          disabled={isItemDissolving}
                          onClick={() => handleSelectMemory(node.memoryId)}
                          onMouseEnter={() => setHoveredIndexId(node.memoryId)}
                          onMouseLeave={() =>
                            setHoveredIndexId((prev) => (prev === node.memoryId ? null : prev))
                          }
                          onFocus={() => setHoveredIndexId(node.memoryId)}
                          onBlur={() =>
                            setHoveredIndexId((prev) => (prev === node.memoryId ? null : prev))
                          }
                          className={`flex w-full cursor-pointer items-center justify-between gap-3 px-3 py-3 text-left transition-colors ${
                            isSelected
                              ? 'bg-[var(--bg-surface)]'
                              : 'bg-transparent hover:bg-[var(--gr-surface-hover)]'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              className="inline-flex shrink-0 items-center gap-1.5 text-[13px] font-semibold"
                              style={{ color: meta.colorVar }}
                            >
                              <meta.Icon className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                              <span>{meta.label}</span>
                            </span>
                            <span className="truncate text-[14.5px] font-medium text-[var(--gr-text)]">
                              {node.content}
                            </span>
                          </div>
                          <span className="gr-v2-mono gr-nums shrink-0 text-[13px] text-[var(--gr-text-muted)]">
                            {Math.round(node.confidence * 100)}%
                          </span>
                        </motion.button>

                        {showPopover ? (
                          <div
                            role="tooltip"
                            className="pointer-events-none absolute bottom-full left-3 z-30 mb-1.5 max-w-[440px] rounded-[10px] border border-[var(--gr-border-strong)] bg-[var(--bg-overlay)] p-3.5 shadow-[var(--gr-shadow-popover)] backdrop-blur-md"
                          >
                            <p className="text-[13px] font-medium leading-[1.6] text-[var(--gr-text)]">
                              {node.content}
                            </p>
                            <p className="gr-nums mt-1.5 text-[13px] text-[var(--gr-text-muted)]">
                              {formatEffectiveStatus(node.validFrom, node.validTo)}
                            </p>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </AnimatePresence>
              </div>
            )}
          </div>
        </div>

        {/* Right: Single-Layer Auditable Detail Surface (only 1 kind accent color per card) */}
        <div className="flex flex-col rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-6 xl:col-span-5">
          <AnimatePresence mode="wait" initial={false}>
            {selectedMemory ? (
              <motion.div
                key={selectedMemory.memoryId}
                data-sidecard-dissolving={isSelectedDissolving ? 'true' : 'false'}
                initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
                animate={
                  isSelectedDissolving
                    ? prefersReducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, scale: 0.94, y: -6, filter: 'blur(6px)' }
                    : { opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }
                }
                exit={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, scale: 0.94, filter: 'blur(6px)' }
                }
                transition={{ duration: prefersReducedMotion ? 0.01 : 0.24 }}
                className="flex h-full flex-col justify-between gap-6"
              >
                <div className="space-y-5">
                  {/* Top meta line */}
                  <div className="flex items-center justify-between gap-2">
                    {(() => {
                      const meta =
                        MEMORY_KIND_META[selectedMemory.kind] ?? MEMORY_KIND_META.FACT;
                      const KindIcon = meta.Icon;
                      return (
                        <span
                          className="inline-flex items-center gap-1.5 text-[13px] font-semibold"
                          style={{ color: meta.colorVar }}
                        >
                          <KindIcon className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                          <span>{meta.label}</span>
                        </span>
                      );
                    })()}
                    <span className="text-[13px] text-[var(--gr-text-muted)]">
                      {isSelectedDissolving ? '正在抹除...' : '随时可彻底忘记'}
                    </span>
                  </div>

                  {/* Full Content */}
                  <p className="text-[15px] font-medium leading-[1.65] text-[var(--gr-text)]">
                    {selectedMemory.content}
                  </p>

                  {/* Hairline-separated typographic stats (monochrome numbers + graceful Chinese effective status) */}
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-4 border-t border-[var(--gr-border)] pt-4">
                    <div>
                      <dt className="text-[13px] text-[var(--gr-text-muted)]">可信度</dt>
                      <dd className="gr-v2-mono gr-nums mt-1 text-[18px] font-semibold text-[var(--gr-text)]">
                        {Math.round(selectedMemory.confidence * 100)}%
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[13px] text-[var(--gr-text-muted)]">被参考次数</dt>
                      <dd className="gr-v2-mono gr-nums mt-1 text-[18px] font-semibold text-[var(--gr-text)]">
                        {selectedMemory.recallCount} 次
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[13px] text-[var(--gr-text-muted)]">记下时间</dt>
                      <dd className="gr-nums mt-1 text-[13px] text-[var(--gr-text-secondary)]">
                        {formatRecordedTime(selectedMemory.validFrom)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[13px] text-[var(--gr-text-muted)]">生效状态</dt>
                      <dd className="gr-nums mt-1 text-[13px] font-medium text-[var(--gr-text-secondary)]">
                        {formatEffectiveStatus(selectedMemory.validFrom, selectedMemory.validTo)}
                      </dd>
                    </div>
                  </dl>

                  {/* Tags */}
                  <div className="space-y-2.5 border-t border-[var(--gr-border)] pt-4">
                    <span className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--gr-text-muted)]">
                      <Tag className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                      <span>标签</span>
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {selectedMemory.tags.length === 0 ? (
                        <span className="text-[13px] text-[var(--gr-text-muted)]">暂无标签</span>
                      ) : (
                        selectedMemory.tags.map((tag) => (
                          <span
                            key={tag}
                            className="rounded-[8px] border border-[var(--gr-border)] px-2.5 py-1 text-[13px] text-[var(--gr-text-secondary)]"
                          >
                            #{tag}
                          </span>
                        ))
                      )}
                    </div>
                  </div>

                  {/* Related Memories with Custom Controlled Hover Preview */}
                  <div className="space-y-2.5 border-t border-[var(--gr-border)] pt-4">
                    <span className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--gr-text-muted)]">
                      <GitBranch className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                      <span>关联记忆（{relatedEdges.length}）</span>
                    </span>
                    {relatedEdges.length === 0 ? (
                      <p className="text-[13px] text-[var(--gr-text-muted)]">暂无其他关联条目</p>
                    ) : (
                      <div className="divide-y divide-[var(--gr-border)]">
                        {relatedEdges.map(({ edge, peerNode }, idx) => {
                          const relKey = `${edge.source}-${edge.target}-${idx}`;
                          const displayText = peerNode ? peerNode.content : edge.target;
                          const showRelPopover =
                            hoveredRelatedId === relKey && displayText.length > 18;
                          return (
                            <div key={relKey} className="relative">
                              <button
                                type="button"
                                onClick={() => peerNode && handleSelectMemory(peerNode.memoryId)}
                                onMouseEnter={() => setHoveredRelatedId(relKey)}
                                onMouseLeave={() =>
                                  setHoveredRelatedId((prev) => (prev === relKey ? null : prev))
                                }
                                onFocus={() => setHoveredRelatedId(relKey)}
                                onBlur={() =>
                                  setHoveredRelatedId((prev) => (prev === relKey ? null : prev))
                                }
                                className="flex w-full cursor-pointer items-center justify-between gap-3 py-2.5 text-left text-[13px] transition-colors hover:text-[var(--gr-accent-text)]"
                              >
                                <span className="truncate text-[var(--gr-text)]">
                                  {displayText}
                                </span>
                                <span className="shrink-0 text-[13px] font-medium text-[var(--gr-text-muted)]">
                                  {edge.relation === 'supersedes' ? '更新替代' : '相关'}
                                </span>
                              </button>

                              {showRelPopover ? (
                                <div
                                  role="tooltip"
                                  className="pointer-events-none absolute bottom-full left-0 z-30 mb-1.5 w-full rounded-[10px] border border-[var(--gr-border-strong)] bg-[var(--bg-overlay)] p-3 shadow-[var(--gr-shadow-popover)] backdrop-blur-md"
                                >
                                  <p className="text-[13px] leading-[1.6] text-[var(--gr-text)]">
                                    {displayText}
                                  </p>
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* Hard-Delete Action Footer */}
                <div className="space-y-3 border-t border-[var(--gr-border)] pt-4">
                  <p className="text-[13px] leading-[1.65] text-[var(--gr-text-secondary)]">
                    彻底删掉后不会留存草稿残影，之后的排期建议和副驾对话都不会再参考这条记录。
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleForgetMemory(selectedMemory)}
                    disabled={forgettingId === selectedMemory.memoryId || isSelectedDissolving}
                    className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[8px] border border-[var(--gr-rose-border)] bg-transparent px-4 py-2 text-[13px] font-semibold text-[var(--gr-rose)] transition-colors hover:bg-[var(--gr-rose-soft)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <Trash2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                    <span>
                      {isSelectedDissolving
                        ? '正在物理消散...'
                        : forgettingId === selectedMemory.memoryId
                          ? '正在删除...'
                          : '遗忘这条记忆'}
                    </span>
                  </button>

                  {xrayMode ? (
                    <div
                      data-xray-panel="memory-telemetry"
                      className="gr-v2-mono gr-nums space-y-1 border-t border-dashed border-[var(--gr-border-strong)] pt-3 text-[13px] text-[var(--gr-text-muted)]"
                    >
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="inline-flex items-center gap-1 font-semibold text-[var(--gr-ai)]">
                          <Code2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                          <span>X-RAY</span>
                        </span>
                        <span>memoryId={selectedMemory.memoryId}</span>
                        <span>goalId={selectedMemory.goalId ?? 'global'}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span>driftStatus={graph.drift.status}</span>
                        <span>avgRecallConfidence={graph.drift.avgRecallConfidence.toFixed(2)}</span>
                        <span>driftRate={driftRatePct}%</span>
                      </div>
                    </div>
                  ) : null}
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="empty-detail"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="flex h-full min-h-[260px] flex-col items-center justify-center p-6 text-center"
              >
                <ShieldCheck className="h-7 w-7 text-[var(--gr-text-muted)]" strokeWidth={1.5} aria-hidden="true" />
                <p className="mt-3 text-[15px] font-medium text-[var(--gr-text)]">
                  暂未选中任何记忆
                </p>
                <p className="mt-1.5 text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)]">
                  点击左侧图谱或列表中的任意条目即可查看详情
                </p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}
