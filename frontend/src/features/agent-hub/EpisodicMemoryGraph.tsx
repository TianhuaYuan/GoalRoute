import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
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
  Network,
  Plus,
  RefreshCw,
  Repeat,
  Shield,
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

const OBSIDIAN_CARD_CLASS =
  'rounded-[14px] border border-[var(--gr-border)] bg-[var(--gr-surface)] shadow-[0_1px_2px_rgba(17,17,19,0.04)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_1px_2px_rgba(0,0,0,0.28)] hover:border-[var(--gr-border-strong)] transition-colors';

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
    colorVar: 'var(--gr-accent)',
    bgVar: 'var(--gr-accent-soft)',
    borderVar: 'var(--gr-info-border)',
    Icon: Repeat,
  },
  PREFERENCE: {
    label: '偏好',
    colorVar: 'var(--gr-violet)',
    bgVar: 'var(--gr-violet-soft)',
    borderVar: 'var(--gr-border-strong)',
    Icon: Sliders,
  },
  LESSON: {
    label: '教训',
    colorVar: 'var(--gr-warning)',
    bgVar: 'var(--gr-warning-soft)',
    borderVar: 'var(--gr-warning-border)',
    Icon: Lightbulb,
  },
  FACT: {
    label: '事实',
    colorVar: 'var(--gr-success)',
    bgVar: 'var(--gr-success-soft)',
    borderVar: 'var(--gr-success-border)',
    Icon: BookmarkCheck,
  },
};

const KIND_ORDER: MemoryKind[] = ['HABIT', 'PREFERENCE', 'LESSON', 'FACT'];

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

interface EpisodicNodeData extends Record<string, unknown> {
  memory: MemoryNodeDto;
  selected: boolean;
  onSelect: (memoryId: string) => void;
}

function EpisodicMemoryCustomNode({ data }: NodeProps<Node<EpisodicNodeData>>) {
  const { memory, selected, onSelect } = data;
  const meta = MEMORY_KIND_META[memory.kind];
  const KindIcon = meta.Icon;
  const confidencePct = Math.round(memory.confidence * 100);

  return (
    <div className="relative">
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2.5 !w-2.5 !border-2 !border-[var(--gr-surface)] !bg-[var(--gr-accent)]"
      />
      <button
        type="button"
        onClick={() => onSelect(memory.memoryId)}
        aria-pressed={selected}
        aria-label={`选择${meta.label}记忆：${memory.content}`}
        className="relative w-[238px] cursor-pointer overflow-hidden rounded-[12px] border p-3 text-left transition-all shadow-[0_1px_3px_rgba(17,17,19,0.06)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.07),0_2px_8px_rgba(0,0,0,0.34)]"
        style={{
          backgroundColor: 'var(--gr-surface)',
          borderColor: selected ? meta.colorVar : 'var(--gr-border-strong)',
        }}
      >
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-0 w-[3px]"
          style={{ backgroundColor: meta.colorVar }}
        />
        <div className="flex items-center justify-between gap-2 pl-1">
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
          <span className="gr-v2-mono tabular-nums text-[10px] font-medium text-[var(--gr-text-muted)]">
            {confidencePct}% · 召回 {memory.recallCount}
          </span>
        </div>

        <p className="mt-2 line-clamp-2 pl-1 text-[12px] font-medium leading-snug text-[var(--gr-text)]">
          {memory.content}
        </p>

        <div className="mt-2 flex items-center justify-between gap-1 pl-1 text-[10px] text-[var(--gr-text-muted)]">
          <span className="gr-v2-mono tabular-nums truncate">
            {formatDateCompact(memory.validFrom)} → {formatDateCompact(memory.validTo)}
          </span>
          {memory.tags.length > 0 && (
            <span className="truncate rounded-[6px] bg-[var(--gr-surface-subtle)] px-1.5 py-0.5 text-[var(--gr-text-secondary)]">
              #{memory.tags[0]}
            </span>
          )}
        </div>
      </button>
      <Handle
        type="source"
        position={Position.Right}
        className="!h-2.5 !w-2.5 !border-2 !border-[var(--gr-surface)] !bg-[var(--gr-accent)]"
      />
    </div>
  );
}

const MEMORY_NODE_TYPES = {
  episodicMemory: EpisodicMemoryCustomNode,
};

function computeLayoutPosition(index: number): { x: number; y: number } {
  const col = index % 2;
  const row = Math.floor(index / 2);
  const x = 36 + col * 320;
  const y = 24 + row * 144 + (col === 1 ? 18 : 0);
  return { x, y };
}

export function EpisodicMemoryGraph({
  goalId = null,
  onMemoryForgotten,
}: EpisodicMemoryGraphProps) {
  const prefersReducedMotion = useReducedMotion();

  const [graph, setGraph] = useState<MemoryGraphDto | null>(null);
  const [dataSource, setDataSource] = useState<'api' | 'demo'>('api');
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [kindFilter, setKindFilter] = useState<KindFilter>('ALL');
  const [selectedMemoryId, setSelectedMemoryId] = useState<string | null>(null);
  const [forgettingId, setForgettingId] = useState<string | null>(null);
  const [forgottenCount, setForgottenCount] = useState(0);

  // Add new memory inline form state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newKind, setNewKind] = useState<MemoryKind>('HABIT');
  const [newContent, setNewContent] = useState('');
  const [newTagsInput, setNewTagsInput] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadGraph = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await getMemoryGraph();
      setGraph(res.data);
      setDataSource(res.source);
      setSelectedMemoryId((prev) => {
        if (prev && res.data.nodes.some((n) => n.memoryId === prev)) return prev;
        return res.data.nodes[0]?.memoryId ?? null;
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : '加载情景记忆图谱失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorMessage(null);

    getMemoryGraph()
      .then((res) => {
        if (!active) return;
        setGraph(res.data);
        setDataSource(res.source);
        setSelectedMemoryId((prev) => {
          if (prev && res.data.nodes.some((n) => n.memoryId === prev)) return prev;
          return res.data.nodes[0]?.memoryId ?? null;
        });
      })
      .catch((err) => {
        if (!active) return;
        setErrorMessage(err instanceof Error ? err.message : '加载情景记忆图谱失败');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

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
      filteredNodes.map((memory, index) => ({
        id: memory.memoryId,
        type: 'episodicMemory',
        position: computeLayoutPosition(index),
        data: {
          memory,
          selected: selectedMemory?.memoryId === memory.memoryId,
          onSelect: handleSelectMemory,
        },
      })),
    [filteredNodes, handleSelectMemory, selectedMemory?.memoryId],
  );

  const flowEdges: Edge[] = useMemo(
    () =>
      filteredEdges.map((edge, idx) => {
        const isSupersedes = edge.relation === 'supersedes';
        const strokeColor = isSupersedes ? 'var(--gr-warning)' : 'var(--gr-accent)';
        return {
          id: `${edge.source}-${edge.target}-${edge.relation}-${idx}`,
          source: edge.source,
          target: edge.target,
          type: 'smoothstep',
          animated: isSupersedes && !prefersReducedMotion,
          label: isSupersedes ? '演进覆盖' : '同标签',
          labelStyle: {
            fill: 'var(--gr-text-secondary)',
            fontSize: 10,
            fontWeight: 500,
          },
          labelBgStyle: {
            fill: 'var(--gr-surface)',
            fillOpacity: 0.92,
          },
          style: {
            stroke: strokeColor,
            strokeWidth: isSupersedes ? 2 : 1.4,
            strokeDasharray: isSupersedes ? '6 4' : undefined,
          },
          markerEnd: isSupersedes
            ? {
                type: MarkerType.ArrowClosed,
                color: 'var(--gr-warning)',
                width: 14,
                height: 14,
              }
            : undefined,
        };
      }),
    [filteredEdges, prefersReducedMotion],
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
      toast.success('已新增约束记忆并同步写入图谱');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '写入记忆失败');
    } finally {
      setIsCreating(false);
    }
  };

  const handleForgetMemory = async (memory: MemoryNodeDto) => {
    if (forgettingId) return;
    setForgettingId(memory.memoryId);
    try {
      await deleteMemoryEvent(memory.memoryId);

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
            : 0;

        setSelectedMemoryId(remainingNodes[0]?.memoryId ?? null);

        return {
          nodes: remainingNodes,
          edges: remainingEdges,
          drift: {
            ...prev.drift,
            avgRecallConfidence: nextAvg,
          },
        };
      });

      setForgottenCount((prev) => prev + 1);
      toast.success('已完成物理删除（零墓碑），后续上下文不再召回此记忆');
      onMemoryForgotten?.(memory.memoryId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '物理遗忘执行失败');
    } finally {
      setForgettingId(null);
    }
  };

  if (loading && !graph) {
    return (
      <section aria-label="可审计情景记忆图谱加载中" className="space-y-4">
        <div className={`${OBSIDIAN_CARD_CLASS} h-20 animate-pulse p-4`} />
        <div className="grid gap-4 xl:grid-cols-12">
          <div className={`${OBSIDIAN_CARD_CLASS} h-[410px] animate-pulse xl:col-span-7`} />
          <div className={`${OBSIDIAN_CARD_CLASS} h-[410px] animate-pulse xl:col-span-5`} />
        </div>
      </section>
    );
  }

  if (errorMessage && !graph) {
    return (
      <section
        aria-label="情景记忆图谱加载失败"
        className={`${OBSIDIAN_CARD_CLASS} flex flex-wrap items-center justify-between gap-3 p-5`}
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
          onClick={loadGraph}
          className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--gr-surface-subtle)] px-3 py-1.5 text-[12px] font-medium text-[var(--gr-text)] hover:bg-[var(--gr-surface-hover)]"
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

  return (
    <section aria-label="可审计情景记忆图谱" className="space-y-4">
      {/* Top Bar: Title + Drift Health Gauge + Add Button */}
      <div className={`${OBSIDIAN_CARD_CLASS} flex flex-wrap items-center justify-between gap-3 px-4 py-3.5`}>
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="inline-flex h-7 w-7 items-center justify-center rounded-[8px] border border-[var(--gr-border-strong)]"
              style={{ backgroundColor: 'var(--gr-violet-soft)', color: 'var(--gr-violet)' }}
            >
              <Network className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <h2 className="text-[13px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
              可审计情景记忆图谱
            </h2>
            <span className="gr-v2-mono tabular-nums rounded-[8px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-2 py-0.5 text-[11px] text-[var(--gr-text-secondary)]">
              {graph.nodes.length} 条记忆 · {graph.edges.length} 条关联
            </span>
            <span className="rounded-[8px] border border-[var(--gr-border)] px-2 py-0.5 text-[11px] text-[var(--gr-text-muted)]">
              {dataSource === 'demo' ? '本地图谱演示' : 'PG 双时态存储'}
            </span>
          </div>
          <p className="text-[12px] leading-relaxed text-[var(--gr-text-secondary)]">
            拉取式召回可逐条溯源，支持手动写入长期约束或一键物理遗忘（零墓碑）。
          </p>
        </div>

        {/* Drift Health Gauge + Add CTA */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div
            className="flex items-center gap-2.5 rounded-[10px] border px-3 py-1.5"
            style={{
              backgroundColor: isHealthyDrift ? 'var(--gr-success-soft)' : 'var(--gr-warning-soft)',
              borderColor: isHealthyDrift ? 'var(--gr-success-border)' : 'var(--gr-warning-border)',
            }}
            aria-label={`漂移健康度：${isHealthyDrift ? '健康' : '观察'}，平均召回置信度 ${avgConfidencePct}%`}
          >
            {isHealthyDrift ? (
              <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--gr-success)]" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--gr-warning)]" aria-hidden="true" />
            )}
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-[11px] font-semibold">
                <span
                  style={{
                    color: isHealthyDrift ? 'var(--gr-success)' : 'var(--gr-warning)',
                  }}
                >
                  漂移健康度：{isHealthyDrift ? '健康' : '观察'}
                </span>
                <span className="gr-v2-mono tabular-nums text-[var(--gr-text)]">
                  {avgConfidencePct}%
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-[var(--gr-text-secondary)]">平均召回置信度</span>
                <div className="h-1.5 w-14 overflow-hidden rounded-full bg-[var(--gr-border)]">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(100, Math.max(0, avgConfidencePct))}%`,
                      backgroundColor: isHealthyDrift ? 'var(--gr-success)' : 'var(--gr-warning)',
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowCreateForm((prev) => !prev)}
            aria-expanded={showCreateForm}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--gr-accent)] px-3 py-1.5 text-[12px] font-medium text-[var(--gr-on-accent)] shadow-[var(--gr-shadow-control)] transition-colors hover:bg-[var(--gr-accent-hover)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]"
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

      {/* Raycast-style Segmented Type Filter Rail + Forgotten Counter */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="inline-flex flex-wrap items-center gap-1 rounded-[10px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] p-1"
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
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] px-2.5 py-1 text-[12px] font-medium transition-colors ${
                  active
                    ? 'border border-[var(--gr-border-strong)] bg-[var(--gr-surface)] text-[var(--gr-text)] shadow-xs dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                    : 'border border-transparent text-[var(--gr-text-secondary)] hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]'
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
                <span className="gr-v2-mono tabular-nums text-[11px] text-[var(--gr-text-muted)]">
                  {countsByKind[filterKey]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            className="inline-flex items-center gap-3 rounded-[10px] border border-[var(--gr-border)] bg-[var(--gr-surface)] px-3 py-1.5 text-[11px] text-[var(--gr-text-secondary)]"
            aria-label="记忆关联边图例"
          >
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="inline-block h-0.5 w-4 rounded-full"
                style={{ backgroundColor: 'var(--gr-accent)' }}
              />
              <span>同标签关联</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="inline-block h-0.5 w-4 border-t-2 border-dashed"
                style={{ borderColor: 'var(--gr-warning)' }}
              />
              <span>演进覆盖</span>
            </span>
          </div>

          {forgottenCount > 0 && (
            <span
              className="gr-v2-mono tabular-nums inline-flex items-center gap-1.5 rounded-[8px] border px-2.5 py-1 text-[11px] font-medium"
              style={{
                color: 'var(--gr-success)',
                backgroundColor: 'var(--gr-success-soft)',
                borderColor: 'var(--gr-success-border)',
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
            className={`${OBSIDIAN_CARD_CLASS} overflow-hidden`}
            aria-label="新增约束记忆表单"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gr-border)] bg-[var(--gr-surface-subtle)]/70 px-4 py-2.5">
              <span className="text-[12px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
                手动新增约束记忆
              </span>
              <div className="flex flex-wrap items-center gap-1" role="group" aria-label="选择记忆类型">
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
                        backgroundColor: active ? meta.bgVar : 'var(--gr-surface)',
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
                    className="w-full rounded-[10px] border border-[var(--gr-border-strong)] bg-[var(--gr-surface-subtle)] px-3 py-2 text-[12px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] focus:border-[var(--gr-accent)] focus:ring-2 focus:ring-[var(--gr-accent-soft)] focus:outline-none"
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
                    className="w-full rounded-[10px] border border-[var(--gr-border-strong)] bg-[var(--gr-surface-subtle)] px-3 py-2 text-[12px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] focus:border-[var(--gr-accent)] focus:ring-2 focus:ring-[var(--gr-accent-soft)] focus:outline-none"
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
                      className="inline-flex items-center gap-1 rounded-[6px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-2 py-0.5 text-[11px] text-[var(--gr-text-secondary)]"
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
                    className="cursor-pointer rounded-[8px] border border-[var(--gr-border)] bg-[var(--gr-surface)] px-3 py-1.5 text-[12px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    disabled={isCreating}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--gr-accent)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--gr-on-accent)] shadow-[var(--gr-shadow-control)] transition-colors hover:bg-[var(--gr-accent-hover)] disabled:opacity-60 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]"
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
            className={`${OBSIDIAN_CARD_CLASS} relative h-[430px] w-full overflow-hidden sm:h-[440px]`}
            aria-label="情景记忆关系图谱画布"
          >
            {filteredNodes.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center p-6 text-center">
                <Network className="h-8 w-8 text-[var(--gr-text-muted)]" aria-hidden="true" />
                <p className="mt-2 text-[13px] font-medium text-[var(--gr-text)]">当前筛选下暂无记忆节点</p>
                <p className="mt-1 text-[12px] text-[var(--gr-text-muted)]">
                  可切换其他分类或点击「新增约束记忆」写入新的长期规则
                </p>
              </div>
            ) : (
              <ReactFlow
                nodes={flowNodes}
                edges={flowEdges}
                nodeTypes={MEMORY_NODE_TYPES}
                onNodeClick={(_event, node) => handleSelectMemory(node.id)}
                fitView
                fitViewOptions={{ padding: 0.24, maxZoom: 0.96 }}
                minZoom={0.35}
                maxZoom={1.6}
                proOptions={{ hideAttribution: true }}
              >
                <Background
                  variant={BackgroundVariant.Dots}
                  gap={20}
                  size={1}
                  color="var(--gr-border-strong)"
                />
                <Controls showInteractive={false} position="bottom-right" />
              </ReactFlow>
            )}
          </div>

          {/* Clickable & Keyboard-Accessible Memory List (Syncs with Canvas + Dissolve Animation) */}
          <div className={`${OBSIDIAN_CARD_CLASS} p-4`}>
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
                    const meta = MEMORY_KIND_META[node.kind];
                    const isSelected = selectedMemory?.memoryId === node.memoryId;

                    return (
                      <motion.button
                        key={node.memoryId}
                        type="button"
                        role="listitem"
                        layout={!prefersReducedMotion}
                        initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.96 }}
                        animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
                        exit={
                          prefersReducedMotion
                            ? { opacity: 0 }
                            : { opacity: 0, scale: 0.78, filter: 'blur(8px)' }
                        }
                        transition={{ duration: prefersReducedMotion ? 0.01 : 0.24 }}
                        aria-pressed={isSelected}
                        onClick={() => handleSelectMemory(node.memoryId)}
                        className="flex cursor-pointer flex-col gap-1.5 rounded-[10px] border p-2.5 text-left transition-colors hover:bg-[var(--gr-surface-hover)]"
                        style={{
                          backgroundColor: isSelected
                            ? 'var(--gr-surface-subtle)'
                            : 'var(--gr-surface)',
                          borderColor: isSelected ? meta.colorVar : 'var(--gr-border)',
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
                          <span className="gr-v2-mono tabular-nums text-[10px] text-[var(--gr-text-muted)]">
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
        <div className={`${OBSIDIAN_CARD_CLASS} flex flex-col overflow-hidden xl:col-span-5`}>
          <AnimatePresence mode="wait" initial={false}>
            {selectedMemory ? (
              <motion.div
                key={selectedMemory.memoryId}
                initial={
                  prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 6, scale: 0.98 }
                }
                animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
                exit={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, scale: 0.86, filter: 'blur(8px)' }
                }
                transition={{ duration: prefersReducedMotion ? 0.01 : 0.24 }}
                className="flex h-full flex-col justify-between"
              >
                <div>
                  {/* Anchored Detail Header Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gr-border)] bg-[var(--gr-surface-subtle)]/70 px-4 py-3">
                    <div className="flex items-center gap-2">
                      {(() => {
                        const meta = MEMORY_KIND_META[selectedMemory.kind];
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
                        color: 'var(--gr-danger)',
                        backgroundColor: 'var(--gr-danger-soft)',
                        borderColor: 'var(--gr-danger-border)',
                      }}
                    >
                      <Shield className="h-3 w-3" aria-hidden="true" />
                      <span>物理删除 · 零墓碑</span>
                    </span>
                  </div>

                  <div className="space-y-4 p-4">
                    {/* Full Content */}
                    <div className="rounded-[10px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] p-3.5">
                      <p className="text-[13px] font-medium leading-relaxed text-[var(--gr-text)]">
                        {selectedMemory.content}
                      </p>
                    </div>

                    {/* Audit Metadata Grid */}
                    <dl className="grid grid-cols-2 gap-2.5 text-[12px]">
                      <div className="rounded-[10px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)]/60 p-3">
                        <dt className="flex items-center gap-1 text-[11px] text-[var(--gr-text-muted)]">
                          <ShieldCheck className="h-3 w-3 text-[var(--gr-success)]" aria-hidden="true" />
                          <span>置信度</span>
                        </dt>
                        <dd className="gr-v2-mono tabular-nums mt-1 text-[18px] font-semibold tracking-tight text-[var(--gr-text)]">
                          {Math.round(selectedMemory.confidence * 100)}%
                        </dd>
                      </div>

                      <div className="rounded-[10px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)]/60 p-3">
                        <dt className="flex items-center gap-1 text-[11px] text-[var(--gr-text-muted)]">
                          <Eye className="h-3 w-3 text-[var(--gr-accent)]" aria-hidden="true" />
                          <span>累计召回次数</span>
                        </dt>
                        <dd className="gr-v2-mono tabular-nums mt-1 text-[18px] font-semibold tracking-tight text-[var(--gr-accent)]">
                          {selectedMemory.recallCount} 次
                        </dd>
                      </div>

                      <div className="rounded-[10px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)]/60 p-3">
                        <dt className="flex items-center gap-1 text-[11px] text-[var(--gr-text-muted)]">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          <span>有效起始时间</span>
                        </dt>
                        <dd className="gr-v2-mono tabular-nums mt-1 text-[11px] font-medium text-[var(--gr-text)]">
                          {formatDateTimeFull(selectedMemory.validFrom)}
                        </dd>
                      </div>

                      <div className="rounded-[10px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)]/60 p-3">
                        <dt className="flex items-center gap-1 text-[11px] text-[var(--gr-text-muted)]">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          <span>有效截止时间</span>
                        </dt>
                        <dd className="gr-v2-mono tabular-nums mt-1 text-[11px] font-medium text-[var(--gr-text)]">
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
                              className="rounded-[8px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--gr-text-secondary)]"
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
                              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-[10px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-3 py-2 text-left text-[12px] transition-colors hover:border-[var(--gr-border-strong)] hover:bg-[var(--gr-surface-hover)]"
                            >
                              <span className="truncate text-[var(--gr-text)]">
                                {peerNode ? peerNode.content : edge.target}
                              </span>
                              <span
                                className="shrink-0 rounded-[6px] px-1.5 py-0.5 text-[10px] font-medium"
                                style={{
                                  backgroundColor:
                                    edge.relation === 'supersedes'
                                      ? 'var(--gr-warning-soft)'
                                      : 'var(--gr-accent-soft)',
                                  color:
                                    edge.relation === 'supersedes'
                                      ? 'var(--gr-warning)'
                                      : 'var(--gr-accent)',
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
                      backgroundColor: 'var(--gr-danger-soft)',
                      borderColor: 'var(--gr-danger-border)',
                    }}
                  >
                    <div className="space-y-0.5">
                      <p className="text-[12px] font-semibold text-[var(--gr-danger)]">
                        记忆主权 · 物理删除 · 零墓碑
                      </p>
                      <p className="text-[11px] leading-relaxed text-[var(--gr-text-secondary)]">
                        点击遗忘将直接调用真实物理删除接口清除该条情景记忆，不留软删残影，后续规划与对话彻底不再召回。
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleForgetMemory(selectedMemory)}
                      disabled={forgettingId === selectedMemory.memoryId}
                      className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[8px] px-3.5 py-2 text-[12px] font-semibold text-[var(--gr-on-accent)] shadow-[var(--gr-shadow-control)] transition-opacity hover:opacity-90 disabled:opacity-60 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]"
                      style={{ backgroundColor: 'var(--gr-danger)' }}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {forgettingId === selectedMemory.memoryId ? '正在物理抹除...' : '遗忘这条记忆'}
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
                <p className="mt-2 text-[13px] font-medium text-[var(--gr-text)]">未选中任何记忆节点</p>
                <p className="mt-1 text-[12px] text-[var(--gr-text-muted)]">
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
