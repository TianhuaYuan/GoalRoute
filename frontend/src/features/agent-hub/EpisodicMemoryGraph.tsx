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
  Clock,
  Eye,
  GitBranch,
  Lightbulb,
  Maximize2,
  Network,
  Plus,
  RefreshCw,
  Repeat,
  Shield,
  ShieldCheck,
  Sliders,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  createMemoryEvent,
  deleteMemoryEvent,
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

const SURFACE_CARD_CLASS =
  'rounded-[14px] border border-[var(--gr-border)] bg-[var(--bg-surface)] shadow-[var(--gr-shadow-card)] hover:border-[var(--gr-border-strong)] transition-colors';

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
    colorVar: 'var(--gr-cyan)',
    bgVar: 'var(--gr-cyan-soft)',
    borderVar: 'var(--gr-cyan-border)',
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

const NODE_WIDTH = 244;
const COL_GAP = 80;
const ROW_GAP = 26;
const CANVAS_PAD_X = 48;
const CANVAS_PAD_Y = 38;

export interface MemoryNodeLayoutBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

function estimateNodeHeight(memory: MemoryNodeDto): number {
  const charsPerLine = 18;
  const contentLines = Math.min(
    2,
    Math.max(1, Math.ceil((memory.content?.trim().length || 1) / charsPerLine)),
  );
  const tagRowHeight = memory.tags.length > 0 ? 18 : 0;
  return Math.max(114, 76 + contentLines * 17 + tagRowHeight);
}

/**
 * 确定性分层防碰撞自动排布：
 * 1) 按记忆类别顺序聚合，避免语义混乱；
 * 2) 按内容行数与标签动态估算节点高度；
 * 3) 黄金平衡列分配 + 交错纵向相位（降低水平边重叠）；
 * 4) 列内防碰撞扫描，确保任意筛选/增删节点均不重叠、不拥挤、不贴边。
 */
export function computeMemoryGraphLayout(
  nodes: MemoryNodeDto[],
): Map<string, MemoryNodeLayoutBox> {
  const layout = new Map<string, MemoryNodeLayoutBox>();
  if (nodes.length === 0) return layout;

  const kindRank = new Map<MemoryKind, number>(
    KIND_ORDER.map((kind, idx) => [kind, idx]),
  );

  const sorted = [...nodes].sort((a, b) => {
    const rankDiff = (kindRank.get(a.kind) ?? 99) - (kindRank.get(b.kind) ?? 99);
    if (rankDiff !== 0) return rankDiff;
    if (b.confidence !== a.confidence) return b.confidence - a.confidence;
    return b.recallCount - a.recallCount;
  });

  const colCount = sorted.length === 1 ? 1 : sorted.length <= 6 ? 2 : 3;
  const columns: Array<{ nextY: number; items: Array<{ node: MemoryNodeDto; height: number }> }> =
    Array.from({ length: colCount }, (_, colIdx) => ({
      nextY: CANVAS_PAD_Y + (colIdx % 2 === 1 ? 22 : 0),
      items: [],
    }));

  // 先按类别分组，再把每个类别依次放入当前总高度最轻的列，兼顾同类聚合与视觉重心平衡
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
      // 若同类别超过 3 条，超出的节点自动溢出到最轻列，防止单列过长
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

  // 列内最终防碰撞坐标分配
  columns.forEach((col, colIdx) => {
    const x = CANVAS_PAD_X + colIdx * (NODE_WIDTH + COL_GAP);
    let cursorY = CANVAS_PAD_Y + (colIdx % 2 === 1 ? 22 : 0);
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

function formatDateCompact(raw: string | null): string {
  if (!raw) return '持续有效';
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  const yyyy = parsed.getFullYear();
  const mm = String(parsed.getMonth() + 1).padStart(2, '0');
  const dd = String(parsed.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function formatDateTimeFull(raw: string | null): string {
  if (!raw) return '持续有效（未失效）';
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  const yyyy = parsed.getFullYear();
  const mm = String(parsed.getMonth() + 1).padStart(2, '0');
  const dd = String(parsed.getDate()).padStart(2, '0');
  const hh = String(parsed.getHours()).padStart(2, '0');
  const mi = String(parsed.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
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
  onSelect: (memoryId: string) => void;
}

function EpisodicMemoryCustomNode({ data }: NodeProps<Node<EpisodicNodeData>>) {
  const { memory, selected, dissolving, prefersReducedMotion, onSelect } = data;
  const meta = MEMORY_KIND_META[memory.kind] ?? MEMORY_KIND_META.FACT;
  const KindIcon = meta.Icon;
  const confidencePct = Math.round(memory.confidence * 100);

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
        className="!h-2.5 !w-2.5 !border-2 !border-[var(--bg-surface)] !bg-[var(--gr-cyan)]"
      />
      <button
        type="button"
        disabled={dissolving}
        onClick={() => onSelect(memory.memoryId)}
        aria-pressed={selected}
        aria-label={`选择${meta.label}记忆：${memory.content}`}
        className="relative w-[244px] cursor-pointer overflow-hidden rounded-[12px] border p-2.5 text-left transition-all"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: dissolving
            ? 'var(--gr-rose-border)'
            : selected
              ? meta.colorVar
              : 'var(--gr-border-strong)',
          boxShadow: selected
            ? `var(--gr-shadow-control), 0 0 0 1px ${meta.borderVar}`
            : 'var(--gr-shadow-card)',
        }}
      >
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-0 w-[3px]"
          style={{
            backgroundColor: dissolving ? 'var(--gr-rose)' : meta.colorVar,
          }}
        />
        <div className="flex items-center justify-between gap-2 pl-1.5">
          <span
            className="inline-flex items-center gap-1 rounded-[6px] border px-1.5 py-0.5 text-[10px] font-semibold"
            style={{
              color: meta.colorVar,
              backgroundColor: meta.bgVar,
              borderColor: meta.borderVar,
            }}
          >
            <KindIcon className="h-3 w-3" aria-hidden="true" />
            <span>{meta.label}</span>
          </span>
          <span className="gr-v2-mono gr-nums text-[10px] font-medium text-[var(--gr-text-muted)]">
            {confidencePct}% · 召回 {memory.recallCount}
          </span>
        </div>

        <p className="mt-1.5 line-clamp-2 pl-1.5 text-[12px] font-medium leading-snug text-[var(--gr-text)]">
          {memory.content}
        </p>

        <div className="mt-2 flex items-center justify-between gap-1.5 pl-1.5 text-[10px] text-[var(--gr-text-muted)]">
          <span className="gr-v2-mono gr-nums truncate">
            {formatDateCompact(memory.validFrom)} → {formatDateCompact(memory.validTo)}
          </span>
          {memory.tags.length > 0 && (
            <span className="shrink-0 truncate rounded-[6px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[var(--gr-text-secondary)]">
              #{memory.tags[0]}
            </span>
          )}
        </div>
      </button>
      <Handle
        type="source"
        position={Position.Right}
        className="!h-2.5 !w-2.5 !border-2 !border-[var(--bg-surface)] !bg-[var(--gr-cyan)]"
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

  const [graph, setGraph] = useState<MemoryGraphDto | null>(null);
  const [dataSource, setDataSource] = useState<'api' | 'demo'>('api');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [kindFilter, setKindFilter] = useState<KindFilter>('ALL');
  const [selectedMemoryId, setSelectedMemoryId] = useState<string | null>(null);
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
      setDataSource(res.source);
      setSelectedMemoryId((prev) => {
        if (prev && res.data.nodes.some((n) => n.memoryId === prev)) return prev;
        return res.data.nodes[0]?.memoryId ?? null;
      });
      if (isManualRefresh) {
        toast.success(
          res.source === 'api' ? '已刷新实时情景记忆图谱' : '已刷新本地演示记忆图谱',
        );
      }
    } catch (err) {
      if (unmountedRef.current) return;
      setErrorMessage(err instanceof Error ? err.message : '加载情景记忆图谱失败');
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

  // 节点筛选、新增或物理遗忘后在 DOM 测量完成后自动平滑居中适应画布，确保四边留白均匀零贴边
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
        const peerId =
          edge.source === selectedMemory.memoryId ? edge.target : edge.source;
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
          height: 132,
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
    ],
  );

  const flowEdges: Edge[] = useMemo(
    () =>
      filteredEdges.map((edge, idx) => {
        const isSupersedes = edge.relation === 'supersedes';
        const strokeColor = isSupersedes ? 'var(--gr-amber)' : 'var(--gr-cyan)';
        const isConnectedToDissolving =
          dissolvingId !== null &&
          (edge.source === dissolvingId || edge.target === dissolvingId);
        return {
          id: `${edge.source}-${edge.target}-${edge.relation}-${idx}`,
          source: edge.source,
          target: edge.target,
          type: 'smoothstep',
          animated: isSupersedes && !prefersReducedMotion,
          label: isSupersedes ? '演进覆盖' : '同标签',
          labelStyle: {
            fill: 'var(--gr-text)',
            fontSize: 10,
            fontWeight: 500,
          },
          labelBgPadding: [6, 3] as [number, number],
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
            opacity: isConnectedToDissolving ? 0.15 : 0.88,
            transition: 'opacity 240ms ease',
          },
          markerEnd: isSupersedes
            ? {
                type: MarkerType.ArrowClosed,
                color: 'var(--gr-amber)',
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
      setFormError('请输入具体的约束记忆或经验内容');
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
      setDataSource(res.source);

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
      toast.success('已新增约束记忆并同步写入图谱');

      if (res.source === 'api') {
        void getMemoryGraph()
          .then((fresh) => {
            if (unmountedRef.current || fresh.source !== 'api') return;
            setGraph(fresh.data);
          })
          .catch(() => {
            // 后台图谱边与漂移同步失败时保留本地最新节点
          });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '写入记忆失败');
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
      setDataSource(delRes.source);

      // 物理删除成功后，画布节点与审计侧卡同步呈现丝滑消散动效再移除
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
      toast.success('物理删除 · 零墓碑：已永久抹除该记忆，后续上下文不再召回');
      onMemoryForgotten?.(memory.memoryId);

      if (delRes.source === 'api') {
        void getMemoryGraph()
          .then((fresh) => {
            if (unmountedRef.current || fresh.source !== 'api') return;
            setGraph(fresh.data);
          })
          .catch(() => {
            // 后台一致性同步静默兜底
          });
      }
    } catch (err) {
      if (!unmountedRef.current) {
        setDissolvingId(null);
      }
      toast.error(err instanceof Error ? err.message : '物理遗忘执行失败');
    } finally {
      if (!unmountedRef.current) {
        setForgettingId(null);
      }
    }
  };

  if (loading && !graph) {
    return (
      <section aria-label="可审计情景记忆图谱加载中" className="space-y-4">
        <div className={`${SURFACE_CARD_CLASS} h-20 animate-pulse p-4`} />
        <div className="grid gap-4 xl:grid-cols-12">
          <div className={`${SURFACE_CARD_CLASS} h-[410px] animate-pulse xl:col-span-7`} />
          <div className={`${SURFACE_CARD_CLASS} h-[410px] animate-pulse xl:col-span-5`} />
        </div>
      </section>
    );
  }

  if (errorMessage && !graph) {
    return (
      <section
        aria-label="情景记忆图谱加载失败"
        className={`${SURFACE_CARD_CLASS} flex flex-wrap items-center justify-between gap-3 p-5`}
      >
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--gr-danger)]">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            <span>情景记忆图谱暂不可用</span>
          </div>
          <p className="text-[12px] text-[var(--gr-text-secondary)]">{errorMessage}</p>
        </div>
        <button
          type="button"
          onClick={() => void loadGraph(false)}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[12px] font-medium text-[var(--gr-text)] hover:bg-[var(--gr-surface-hover)]"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>重试加载</span>
        </button>
      </section>
    );
  }

  if (!graph) return null;

  const isHealthyDrift = graph.drift.status === 'healthy';
  const avgConfidencePct = Math.round(graph.drift.avgRecallConfidence * 100);
  const isSelectedDissolving = Boolean(
    selectedMemory && dissolvingId === selectedMemory.memoryId,
  );

  return (
    <section aria-label="可审计情景记忆图谱" className="space-y-4">
      {/* Top Bar: Title + Drift Health Gauge + Refresh + Add Button */}
      <div
        className={`${SURFACE_CARD_CLASS} flex flex-wrap items-center justify-between gap-3 px-4 py-3.5`}
      >
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="inline-flex h-7 w-7 items-center justify-center rounded-[8px] border"
              style={{
                backgroundColor: 'var(--gr-ai-soft)',
                borderColor: 'var(--gr-ai-border)',
                color: 'var(--gr-ai)',
              }}
            >
              <Network className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <h2 className="text-[13px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
              可审计情景记忆图谱
            </h2>
            <span className="gr-v2-mono gr-nums rounded-[8px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--gr-text-secondary)]">
              {graph.nodes.length} 条记忆 · {graph.edges.length} 条关联
            </span>
            <span
              className="inline-flex items-center gap-1.5 rounded-[var(--gr-r-full)] border px-2 py-0.5 text-[10.5px] font-medium"
              style={
                dataSource === 'api'
                  ? {
                      backgroundColor: 'var(--gr-emerald-soft)',
                      borderColor: 'var(--gr-emerald-border)',
                      color: 'var(--gr-emerald)',
                    }
                  : {
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--gr-border)',
                      color: 'var(--gr-text-secondary)',
                    }
              }
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{
                  backgroundColor:
                    dataSource === 'api'
                      ? 'var(--gr-emerald)'
                      : 'var(--gr-text-muted)',
                }}
                aria-hidden="true"
              />
              <span>{dataSource === 'api' ? '实时接口' : '本地演示'}</span>
            </span>
          </div>
          <p className="text-[12px] leading-relaxed text-[var(--gr-text-secondary)]">
            拉取式召回可逐条溯源，支持手动写入长期约束或一键物理遗忘（零墓碑）。
          </p>
        </div>

        {/* Drift Health Gauge + Refresh + Add CTA */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex items-center gap-2.5 rounded-[10px] border px-3 py-1.5"
            style={{
              backgroundColor: isHealthyDrift
                ? 'var(--gr-emerald-soft)'
                : 'var(--gr-amber-soft)',
              borderColor: isHealthyDrift
                ? 'var(--gr-emerald-border)'
                : 'var(--gr-amber-border)',
            }}
            aria-label={`漂移健康度：${isHealthyDrift ? '健康' : '观察'}，平均召回置信度 ${avgConfidencePct}%`}
          >
            {isHealthyDrift ? (
              <ShieldCheck
                className="h-4 w-4 shrink-0 text-[var(--gr-emerald)]"
                aria-hidden="true"
              />
            ) : (
              <AlertTriangle
                className="h-4 w-4 shrink-0 text-[var(--gr-amber)]"
                aria-hidden="true"
              />
            )}
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-[11px] font-semibold">
                <span
                  style={{
                    color: isHealthyDrift
                      ? 'var(--gr-emerald)'
                      : 'var(--gr-amber)',
                  }}
                >
                  漂移健康度：{isHealthyDrift ? '健康' : '观察'}
                </span>
                <span className="gr-v2-mono gr-nums text-[var(--gr-text)]">
                  {avgConfidencePct}%
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-[var(--gr-text-secondary)]">
                  平均召回置信度
                </span>
                <div className="h-1.5 w-14 overflow-hidden rounded-full bg-[var(--gr-border)]">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(100, Math.max(0, avgConfidencePct))}%`,
                      backgroundColor: isHealthyDrift
                        ? 'var(--gr-emerald)'
                        : 'var(--gr-amber)',
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          <button
            type="button"
            aria-label="刷新情景记忆图谱"
            disabled={refreshing || loading}
            onClick={() => void loadGraph(true)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--gr-text-secondary)] transition-all hover:border-[var(--gr-border-strong)] hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshing && !prefersReducedMotion ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>刷新</span>
          </button>

          <button
            type="button"
            onClick={() => setShowCreateForm((prev) => !prev)}
            aria-expanded={showCreateForm}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--gr-accent)] px-3 py-1.5 text-[12px] font-semibold text-[var(--gr-on-accent)] shadow-[var(--gr-shadow-control)] transition-all hover:bg-[var(--gr-accent-hover)] active:scale-[0.98]"
          >
            {showCreateForm ? (
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{showCreateForm ? '收起表单' : '新增约束记忆'}</span>
          </button>
        </div>
      </div>

      {/* High-Contrast Segmented Type Filter Rail + Legend + Forgotten Counter */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="inline-flex flex-wrap items-center gap-1 rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-1"
          role="group"
          aria-label="记忆类型筛选"
        >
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
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] px-2.5 py-1 text-[12px] font-medium transition-all active:scale-[0.98] ${
                  active
                    ? 'border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] text-[var(--gr-text)] shadow-[var(--gr-shadow-card)]'
                    : 'border border-transparent text-[var(--gr-ink-2)] hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]'
                }`}
              >
                {meta && (
                  <meta.Icon
                    className="h-3 w-3"
                    style={{ color: meta.colorVar }}
                    aria-hidden="true"
                  />
                )}
                <span>{label}</span>
                <span className="gr-v2-mono gr-nums text-[11px] text-[var(--gr-text-muted)]">
                  {countsByKind[filterKey]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex items-center gap-3 rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-3 py-1.5 text-[11px] text-[var(--gr-text-secondary)]"
            aria-label="记忆关联边图例"
          >
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="inline-block h-0.5 w-4 rounded-full"
                style={{ backgroundColor: 'var(--gr-cyan)' }}
              />
              <span>同标签关联</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="inline-block h-0.5 w-4 border-t-2 border-dashed"
                style={{ borderColor: 'var(--gr-amber)' }}
              />
              <span>演进覆盖</span>
            </span>
          </div>

          <button
            type="button"
            onClick={() => triggerFitView(true)}
            disabled={filteredNodes.length === 0}
            aria-label="自适应居中图谱视图"
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--gr-text-secondary)] shadow-[var(--gr-shadow-card)] transition-all hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Maximize2 className="h-3 w-3" aria-hidden="true" />
            <span>自适应居中</span>
          </button>

          {forgottenCount > 0 && (
            <span
              className="gr-v2-mono gr-nums inline-flex items-center gap-1.5 rounded-[8px] border px-2.5 py-1 text-[11px] font-medium"
              style={{
                color: 'var(--gr-emerald)',
                backgroundColor: 'var(--gr-emerald-soft)',
                borderColor: 'var(--gr-emerald-border)',
              }}
            >
              <Shield className="h-3 w-3" aria-hidden="true" />
              <span>本次已物理抹除 {forgottenCount} 条 · 零墓碑</span>
            </span>
          )}
        </div>
      </div>

      {/* Inline Expandable Form: Manual Constraint Memory Creation */}
      <AnimatePresence initial={false}>
        {showCreateForm && (
          <motion.form
            key="create-memory-form"
            onSubmit={handleCreateMemory}
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
            transition={{ duration: prefersReducedMotion ? 0.01 : 0.18 }}
            className={`${SURFACE_CARD_CLASS} overflow-hidden`}
            aria-label="新增约束记忆表单"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gr-border)] bg-[var(--bg-elevated)] px-4 py-2.5">
              <span className="text-[12px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
                手动新增约束记忆
              </span>
              <div
                className="flex flex-wrap items-center gap-1"
                role="group"
                aria-label="选择记忆类型"
              >
                {KIND_ORDER.map((kind) => {
                  const meta = MEMORY_KIND_META[kind];
                  const active = newKind === kind;
                  return (
                    <button
                      key={kind}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setNewKind(kind)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-[8px] border px-2.5 py-1 text-[11px] font-medium transition-colors"
                      style={{
                        backgroundColor: active ? meta.bgVar : 'var(--bg-surface)',
                        borderColor: active ? meta.borderVar : 'var(--gr-border)',
                        color: active ? meta.colorVar : 'var(--gr-text-secondary)',
                      }}
                    >
                      <meta.Icon className="h-3 w-3" aria-hidden="true" />
                      <span>{meta.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-3 p-4">
              <div className="grid gap-3 md:grid-cols-12">
                <div className="space-y-1 md:col-span-8">
                  <label
                    htmlFor="memory-content-input"
                    className="block text-[11px] font-medium text-[var(--gr-text-secondary)]"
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
                    className="w-full rounded-[10px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-[12px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] focus:border-[var(--gr-cyan-border)] focus:ring-2 focus:ring-[var(--gr-cyan-soft)] focus:outline-none"
                  />
                </div>

                <div className="space-y-1 md:col-span-4">
                  <label
                    htmlFor="memory-tags-input"
                    className="block text-[11px] font-medium text-[var(--gr-text-secondary)]"
                  >
                    关联标签（逗号分隔）
                  </label>
                  <input
                    id="memory-tags-input"
                    type="text"
                    value={newTagsInput}
                    onChange={(e) => setNewTagsInput(e.target.value)}
                    placeholder="精力管理, 排期约束"
                    className="w-full rounded-[10px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-[12px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] focus:border-[var(--gr-cyan-border)] focus:ring-2 focus:ring-[var(--gr-cyan-soft)] focus:outline-none"
                  />
                </div>
              </div>

              {formError && (
                <p className="text-[12px] font-medium text-[var(--gr-danger)]">{formError}</p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {parsedDraftTags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1 rounded-[6px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--gr-text-secondary)]"
                    >
                      <Tag className="h-3 w-3" aria-hidden="true" />
                      <span>{tag}</span>
                    </span>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCreateForm(false)}
                    className="cursor-pointer rounded-[8px] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-3 py-1.5 text-[12px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    disabled={isCreating}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--gr-accent)] px-3.5 py-1.5 text-[12px] font-semibold text-[var(--gr-on-accent)] shadow-[var(--gr-shadow-control)] transition-all hover:bg-[var(--gr-accent-hover)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isCreating ? '写入中...' : '写入记忆图谱'}</span>
                  </button>
                </div>
              </div>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {/* Main Split: Interactive ReactFlow Graph + Auditable Detail Card */}
      <div className="grid gap-4 xl:grid-cols-12">
        {/* Left: Graph Canvas & Accessible Node Index */}
        <div className="space-y-3 xl:col-span-7">
          <div
            className="relative h-[440px] w-full overflow-hidden rounded-[14px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] shadow-[var(--gr-shadow-card)] transition-colors hover:border-[var(--gr-border-strong)] sm:h-[456px]"
            aria-label="情景记忆关系图谱画布"
          >
            {filteredNodes.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center p-6 text-center">
                <Network className="h-8 w-8 text-[var(--gr-text-muted)]" aria-hidden="true" />
                <p className="mt-2 text-[13px] font-medium text-[var(--gr-text)]">
                  当前筛选下暂无记忆节点
                </p>
                <p className="mt-1 text-[12px] text-[var(--gr-text-secondary)]">
                  可切换其他分类或点击「新增约束记忆」写入新的长期规则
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

          {/* Clickable & Keyboard-Accessible Memory List (Syncs with Canvas + Dissolve Animation) */}
          <div className={`${SURFACE_CARD_CLASS} p-4`}>
            <div className="mb-2.5 flex items-center justify-between">
              <span className="text-[12px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
                可审计记忆清单
              </span>
              <span className="text-[11px] text-[var(--gr-text-muted)]">
                支持键盘与点击选中，实时联动右侧审计卡
              </span>
            </div>

            {filteredNodes.length === 0 ? (
              <p className="py-3 text-center text-[12px] text-[var(--gr-text-muted)]">
                暂无匹配记忆条目
              </p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2" role="list" aria-label="记忆节点清单">
                <AnimatePresence mode="popLayout" initial={false}>
                  {filteredNodes.map((node) => {
                    const meta = MEMORY_KIND_META[node.kind] ?? MEMORY_KIND_META.FACT;
                    const isSelected = selectedMemory?.memoryId === node.memoryId;
                    const isItemDissolving = dissolvingId === node.memoryId;

                    return (
                      <motion.button
                        key={node.memoryId}
                        type="button"
                        role="listitem"
                        layout={!prefersReducedMotion}
                        initial={
                          prefersReducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.96 }
                        }
                        animate={
                          isItemDissolving
                            ? prefersReducedMotion
                              ? { opacity: 0 }
                              : { opacity: 0, scale: 0.82, filter: 'blur(7px)' }
                            : { opacity: 1, scale: 1, filter: 'blur(0px)' }
                        }
                        exit={
                          prefersReducedMotion
                            ? { opacity: 0 }
                            : { opacity: 0, scale: 0.78, filter: 'blur(8px)' }
                        }
                        transition={{ duration: prefersReducedMotion ? 0.01 : 0.26 }}
                        aria-pressed={isSelected}
                        disabled={isItemDissolving}
                        onClick={() => handleSelectMemory(node.memoryId)}
                        className="flex cursor-pointer flex-col gap-1.5 rounded-[10px] border p-2.5 text-left transition-colors hover:bg-[var(--gr-surface-hover)]"
                        style={{
                          backgroundColor: isSelected
                            ? 'var(--bg-elevated)'
                            : 'var(--bg-surface)',
                          borderColor: isItemDissolving
                            ? 'var(--gr-rose-border)'
                            : isSelected
                              ? meta.colorVar
                              : 'var(--gr-border)',
                        }}
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span
                            className="inline-flex items-center gap-1 rounded-[6px] px-1.5 py-0.5 text-[10px] font-semibold"
                            style={{
                              color: meta.colorVar,
                              backgroundColor: meta.bgVar,
                            }}
                          >
                            <meta.Icon className="h-3 w-3" aria-hidden="true" />
                            <span>{meta.label}</span>
                          </span>
                          <span className="gr-v2-mono gr-nums text-[10px] text-[var(--gr-text-muted)]">
                            {Math.round(node.confidence * 100)}% · 召回 {node.recallCount} 次
                          </span>
                        </div>
                        <p className="line-clamp-2 text-[12px] font-medium leading-snug text-[var(--gr-text)]">
                          {node.content}
                        </p>
                      </motion.button>
                    );
                  })}
                </AnimatePresence>
              </div>
            )}
          </div>
        </div>

        {/* Right: Auditable Memory Detail Drawer / Side Card */}
        <div className={`${SURFACE_CARD_CLASS} flex flex-col overflow-hidden xl:col-span-5`}>
          <AnimatePresence mode="wait" initial={false}>
            {selectedMemory ? (
              <motion.div
                key={selectedMemory.memoryId}
                data-sidecard-dissolving={isSelectedDissolving ? 'true' : 'false'}
                initial={
                  prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 6, scale: 0.98 }
                }
                animate={
                  isSelectedDissolving
                    ? prefersReducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, scale: 0.9, y: -8, filter: 'blur(7px)' }
                    : { opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }
                }
                exit={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, scale: 0.86, filter: 'blur(8px)' }
                }
                transition={{ duration: prefersReducedMotion ? 0.01 : 0.28 }}
                className="flex h-full flex-col justify-between"
              >
                <div>
                  {/* Anchored Detail Header Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gr-border)] bg-[var(--bg-elevated)] px-4 py-3">
                    <div className="flex items-center gap-2">
                      {(() => {
                        const meta =
                          MEMORY_KIND_META[selectedMemory.kind] ?? MEMORY_KIND_META.FACT;
                        const KindIcon = meta.Icon;
                        return (
                          <span
                            className="inline-flex items-center gap-1 rounded-[8px] border px-2 py-0.5 text-[11px] font-semibold"
                            style={{
                              color: meta.colorVar,
                              backgroundColor: meta.bgVar,
                              borderColor: meta.borderVar,
                            }}
                          >
                            <KindIcon className="h-3 w-3" aria-hidden="true" />
                            <span>{meta.label}记忆</span>
                          </span>
                        );
                      })()}
                      <span className="gr-v2-mono text-[11px] text-[var(--gr-text-muted)]">
                        {selectedMemory.memoryId}
                      </span>
                    </div>

                    <span
                      className="inline-flex items-center gap-1 rounded-[6px] border px-2 py-0.5 text-[10px] font-medium"
                      style={{
                        color: 'var(--gr-rose)',
                        backgroundColor: 'var(--gr-rose-soft)',
                        borderColor: 'var(--gr-rose-border)',
                      }}
                    >
                      {isSelectedDissolving ? (
                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <Shield className="h-3 w-3" aria-hidden="true" />
                      )}
                      <span>
                        {isSelectedDissolving ? '正在物理消散 · 零墓碑' : '物理删除 · 零墓碑'}
                      </span>
                    </span>
                  </div>

                  <div className="space-y-4 p-4">
                    {/* Full Content */}
                    <div className="rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-3.5">
                      <p className="text-[13px] font-medium leading-relaxed text-[var(--gr-text)]">
                        {selectedMemory.content}
                      </p>
                    </div>

                    {/* Audit Metadata Grid */}
                    <dl className="grid grid-cols-2 gap-2.5 text-[12px]">
                      <div className="rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-3">
                        <dt className="flex items-center gap-1 text-[11px] text-[var(--gr-text-muted)]">
                          <ShieldCheck
                            className="h-3 w-3 text-[var(--gr-emerald)]"
                            aria-hidden="true"
                          />
                          <span>置信度</span>
                        </dt>
                        <dd className="gr-v2-mono gr-nums mt-1 text-[18px] font-semibold tracking-tight text-[var(--gr-text)]">
                          {Math.round(selectedMemory.confidence * 100)}%
                        </dd>
                      </div>

                      <div className="rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-3">
                        <dt className="flex items-center gap-1 text-[11px] text-[var(--gr-text-muted)]">
                          <Eye className="h-3 w-3 text-[var(--gr-cyan)]" aria-hidden="true" />
                          <span>累计召回次数</span>
                        </dt>
                        <dd className="gr-v2-mono gr-nums mt-1 text-[18px] font-semibold tracking-tight text-[var(--gr-cyan)]">
                          {selectedMemory.recallCount} 次
                        </dd>
                      </div>

                      <div className="rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-3">
                        <dt className="flex items-center gap-1 text-[11px] text-[var(--gr-text-muted)]">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          <span>有效起始时间</span>
                        </dt>
                        <dd className="gr-v2-mono gr-nums mt-1 text-[11px] font-medium text-[var(--gr-text)]">
                          {formatDateTimeFull(selectedMemory.validFrom)}
                        </dd>
                      </div>

                      <div className="rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-3">
                        <dt className="flex items-center gap-1 text-[11px] text-[var(--gr-text-muted)]">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          <span>有效截止时间</span>
                        </dt>
                        <dd className="gr-v2-mono gr-nums mt-1 text-[11px] font-medium text-[var(--gr-text)]">
                          {formatDateTimeFull(selectedMemory.validTo)}
                        </dd>
                      </div>
                    </dl>

                    {/* Tags */}
                    <div className="space-y-2">
                      <span className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--gr-text-secondary)]">
                        <Tag className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>关联标签</span>
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {selectedMemory.tags.length === 0 ? (
                          <span className="text-[12px] text-[var(--gr-text-muted)]">未标注标签</span>
                        ) : (
                          selectedMemory.tags.map((tag) => (
                            <span
                              key={tag}
                              className="rounded-[8px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--gr-text-secondary)]"
                            >
                              #{tag}
                            </span>
                          ))
                        )}
                      </div>
                    </div>

                    {/* Related Edges */}
                    <div className="space-y-2">
                      <span className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--gr-text-secondary)]">
                        <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>图谱关联边（{relatedEdges.length}）</span>
                      </span>
                      {relatedEdges.length === 0 ? (
                        <p className="text-[12px] text-[var(--gr-text-muted)]">暂无其他关联记忆</p>
                      ) : (
                        <div className="space-y-1.5">
                          {relatedEdges.map(({ edge, peerNode }, idx) => (
                            <button
                              key={`${edge.source}-${edge.target}-${idx}`}
                              type="button"
                              onClick={() => peerNode && handleSelectMemory(peerNode.memoryId)}
                              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-3 py-2 text-left text-[12px] transition-colors hover:border-[var(--gr-border-strong)] hover:bg-[var(--gr-surface-hover)]"
                            >
                              <span className="truncate text-[var(--gr-text)]">
                                {peerNode ? peerNode.content : edge.target}
                              </span>
                              <span
                                className="shrink-0 rounded-[6px] px-1.5 py-0.5 text-[10px] font-medium"
                                style={{
                                  backgroundColor:
                                    edge.relation === 'supersedes'
                                      ? 'var(--gr-amber-soft)'
                                      : 'var(--gr-cyan-soft)',
                                  color:
                                    edge.relation === 'supersedes'
                                      ? 'var(--gr-amber)'
                                      : 'var(--gr-accent-ink)',
                                }}
                              >
                                {edge.relation === 'supersedes' ? '演进覆盖' : '同标签'}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Hard-Delete Action Zone */}
                <div className="p-4 pt-0">
                  <div
                    className="space-y-2.5 rounded-[10px] border p-3.5"
                    style={{
                      backgroundColor: 'var(--gr-rose-soft)',
                      borderColor: 'var(--gr-rose-border)',
                    }}
                  >
                    <div className="space-y-0.5">
                      <p className="text-[12px] font-semibold text-[var(--gr-rose)]">
                        记忆主权 · 物理删除 · 零墓碑
                      </p>
                      <p className="text-[11px] leading-relaxed text-[var(--gr-text-secondary)]">
                        点击遗忘将直接调用真实物理删除接口清除该条情景记忆，不留软删残影，后续规划与对话彻底不再召回。
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleForgetMemory(selectedMemory)}
                      disabled={
                        forgettingId === selectedMemory.memoryId || isSelectedDissolving
                      }
                      className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[8px] px-3.5 py-2 text-[12px] font-semibold shadow-[var(--gr-shadow-control)] transition-all hover:opacity-90 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
                      style={{
                        backgroundColor: 'var(--gr-rose)',
                        color: 'var(--gr-on-accent)',
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {isSelectedDissolving
                          ? '正在物理消散...'
                          : forgettingId === selectedMemory.memoryId
                            ? '正在物理抹除...'
                            : '遗忘这条记忆'}
                      </span>
                    </button>
                  </div>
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
                <ShieldCheck className="h-8 w-8 text-[var(--gr-text-muted)]" aria-hidden="true" />
                <p className="mt-2 text-[13px] font-medium text-[var(--gr-text)]">
                  未选中任何记忆节点
                </p>
                <p className="mt-1 text-[12px] text-[var(--gr-text-secondary)]">
                  在左侧图谱或清单中选择任意记忆查看可审计详情
                </p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}
