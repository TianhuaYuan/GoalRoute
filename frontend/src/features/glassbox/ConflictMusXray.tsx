import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { clsx, type ClassValue } from 'clsx';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CalendarClock,
  Check,
  Clock,
  GitBranch,
  Layers,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import { twMerge } from 'tailwind-merge';
import { resolveKnownDemoTaskTitle } from './api';
import type { MusConflictItem, MusConflictSet, MusCounterfactual } from './types';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const IS_JSDOM =
  typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);

const DISSOLVE_DURATION_MS = 280;
const NODE_HEIGHT = 64;
const NODE_GAP = 12;
const NODE_PITCH = NODE_HEIGHT + NODE_GAP;
const PLAN_LETTERS = ['A', 'B', 'C', 'D'] as const;
const MAX_XRAY_ASSUMPTION_CHIPS = 3;

export interface ConflictMusXrayProps {
  conflict: MusConflictSet;
  relaxedAssumptions: string[];
  onToggleRelax: (assumptionId: string) => void;
  onApplyCounterfactual: (counterfactual: MusCounterfactual) => void;
  onResetRelaxations?: () => void;
  musSteps?: string[];
  taskTitleMap?: Record<string, string>;
  xray?: boolean;
  isSolving?: boolean;
  isResolving?: boolean;
  className?: string;
}

interface ConstraintGroupMeta {
  label: string;
  shortLabel: string;
  icon: typeof Clock;
}

function getGroupMeta(group: string): ConstraintGroupMeta {
  switch (group) {
    case 'daily_capacity':
      return {
        label: '单日时长上限',
        shortLabel: '单日上限',
        icon: Clock,
      };
    case 'weekly_capacity':
      return {
        label: '每周时长上限',
        shortLabel: '周时长上限',
        icon: Clock,
      };
    case 'task_window':
      return {
        label: '任务截止窗口',
        shortLabel: '截止窗口',
        icon: CalendarClock,
      };
    case 'dependency':
      return {
        label: '前置依赖约束',
        shortLabel: '前置依赖',
        icon: GitBranch,
      };
    case 'task_fit':
      return {
        label: '单次工时约束',
        shortLabel: '工时约束',
        icon: SlidersHorizontal,
      };
    case 'assignment':
      return {
        label: '时段分配约束',
        shortLabel: '时段分配',
        icon: Calendar,
      };
    default:
      return {
        label: '排期硬约束',
        shortLabel: '硬约束',
        icon: AlertTriangle,
      };
  }
}

function truncateMiddle(value: string, head = 8, tail = 4): string {
  if (value.length <= head + tail + 1) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

function formatCompactAssumptionId(aid: string): string {
  if (aid.length <= 22) return aid;
  const colonIdx = aid.indexOf(':');
  if (colonIdx > 0 && colonIdx < 16) {
    const prefix = aid.slice(0, colonIdx + 1);
    const rest = aid.slice(colonIdx + 1);
    if (rest.length > 12) {
      return `${prefix}${rest.slice(0, 6)}…${rest.slice(-4)}`;
    }
  }
  return truncateMiddle(aid, 11, 5);
}

interface TaskNodeInfo {
  specId: string;
  displayTitle: string;
  subtitle: string;
  fullTooltip: string;
  isDateNode: boolean;
  linkedAssumptions: string[];
  activeConflictCount: number;
}

interface ConstraintNodeInfo {
  item: MusConflictItem;
  meta: ConstraintGroupMeta;
  isRelaxed: boolean;
}

interface CausalEdge {
  id: string;
  specId: string;
  assumptionId: string;
  path: string;
  leftY: number;
  rightY: number;
  isRelaxed: boolean;
}

function extractQuotedNames(descriptor: string): string[] {
  const results: string[] = [];
  const regex = /「([^」]{2,36})」/g;
  let match: RegExpExecArray | null = regex.exec(descriptor);
  while (match !== null) {
    results.push(match[1]);
    match = regex.exec(descriptor);
  }
  return results;
}

function extractTaskNodeInfo(
  specId: string,
  linkedItems: MusConflictItem[],
  relaxedSet: ReadonlySet<string>,
  taskTitleMap?: Record<string, string>,
): TaskNodeInfo {
  const linkedAssumptions = linkedItems.map((i) => i.assumptionId);
  const activeConflictCount = linkedAssumptions.filter(
    (id) => !relaxedSet.has(id),
  ).length;

  if (specId.startsWith('day:')) {
    const dateText = specId.slice(4);
    const shortDate = dateText.length >= 10 ? dateText.slice(5) : dateText;
    return {
      specId,
      displayTitle: `${shortDate} 当日排期`,
      subtitle: '日程槽位',
      fullTooltip: `${shortDate} 当日排期 · ${linkedItems[0]?.descriptor ?? ''}`.trim(),
      isDateNode: true,
      linkedAssumptions,
      activeConflictCount,
    };
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(specId)) {
    return {
      specId,
      displayTitle: `${specId.slice(5)} 当日排期`,
      subtitle: '日程槽位',
      fullTooltip: `${specId} · ${linkedItems[0]?.descriptor ?? ''}`.trim(),
      isDateNode: true,
      linkedAssumptions,
      activeConflictCount,
    };
  }

  let resolvedName: string | null = taskTitleMap?.[specId]?.trim() || null;

  if (!resolvedName) {
    resolvedName = resolveKnownDemoTaskTitle(specId);
  }

  if (!resolvedName) {
    for (const item of linkedItems) {
      const quoted = extractQuotedNames(item.descriptor);
      const specIdx = item.specIds.indexOf(specId);
      if (
        specIdx >= 0 &&
        quoted.length === item.specIds.length &&
        quoted[specIdx]
      ) {
        resolvedName = quoted[specIdx];
        break;
      }
      if (item.specIds.length === 1 && quoted.length === 1) {
        resolvedName = quoted[0];
        break;
      }
    }
  }

  const displayTitle = resolvedName ?? '关联核心任务';

  return {
    specId,
    displayTitle,
    subtitle: `涉及 ${linkedAssumptions.length} 项约束`,
    fullTooltip: resolvedName
      ? `${resolvedName}${linkedItems[0]?.descriptor ? ` · ${linkedItems[0].descriptor}` : ''}`
      : linkedItems[0]?.descriptor ?? '关联核心任务',
    isDateNode: false,
    linkedAssumptions,
    activeConflictCount,
  };
}

function buildCausalGraph(
  involves: MusConflictItem[],
  relaxedSet: ReadonlySet<string>,
  taskTitleMap?: Record<string, string>,
): {
  taskNodes: TaskNodeInfo[];
  constraintNodes: ConstraintNodeInfo[];
  edges: CausalEdge[];
  svgHeight: number;
  leftYList: number[];
  rightYList: number[];
} {
  const uniqueSpecs: string[] = [];
  const itemsBySpec = new Map<string, MusConflictItem[]>();

  for (const item of involves) {
    const specs = item.specIds.length > 0 ? item.specIds : [item.assumptionId];
    for (const sid of specs) {
      if (!itemsBySpec.has(sid)) {
        uniqueSpecs.push(sid);
        itemsBySpec.set(sid, []);
      }
      itemsBySpec.get(sid)?.push(item);
    }
  }

  const taskNodes: TaskNodeInfo[] = uniqueSpecs.map((specId) =>
    extractTaskNodeInfo(
      specId,
      itemsBySpec.get(specId) ?? [],
      relaxedSet,
      taskTitleMap,
    ),
  );

  const constraintNodes: ConstraintNodeInfo[] = involves.map((item) => ({
    item,
    meta: getGroupMeta(item.group),
    isRelaxed: relaxedSet.has(item.assumptionId),
  }));

  const leftCount = Math.max(taskNodes.length, 1);
  const rightCount = Math.max(constraintNodes.length, 1);
  const leftStackH = leftCount * NODE_HEIGHT + (leftCount - 1) * NODE_GAP;
  const rightStackH = rightCount * NODE_HEIGHT + (rightCount - 1) * NODE_GAP;
  const svgHeight = Math.max(leftStackH, rightStackH, 140);
  const leftOffset = (svgHeight - leftStackH) / 2;
  const rightOffset = (svgHeight - rightStackH) / 2;

  const leftYMap = new Map<string, number>();
  const leftYList = taskNodes.map((node, idx) => {
    const cy = leftOffset + idx * NODE_PITCH + NODE_HEIGHT / 2;
    leftYMap.set(node.specId, cy);
    return cy;
  });

  const rightYMap = new Map<string, number>();
  const rightYList = constraintNodes.map((node, idx) => {
    const cy = rightOffset + idx * NODE_PITCH + NODE_HEIGHT / 2;
    rightYMap.set(node.item.assumptionId, cy);
    return cy;
  });

  const edges: CausalEdge[] = [];
  for (const cNode of constraintNodes) {
    const ry = rightYMap.get(cNode.item.assumptionId);
    if (ry === undefined) continue;
    const specs =
      cNode.item.specIds.length > 0
        ? cNode.item.specIds
        : [cNode.item.assumptionId];
    for (const sid of specs) {
      const ly = leftYMap.get(sid);
      if (ly === undefined) continue;
      const path = `M 8 ${ly} C 56 ${ly}, 84 ${ry}, 132 ${ry}`;
      edges.push({
        id: `${sid}::${cNode.item.assumptionId}`,
        specId: sid,
        assumptionId: cNode.item.assumptionId,
        path,
        leftY: ly,
        rightY: ry,
        isRelaxed: cNode.isRelaxed,
      });
    }
  }

  return {
    taskNodes,
    constraintNodes,
    edges,
    svgHeight,
    leftYList,
    rightYList,
  };
}

export function ConflictMusXray({
  conflict,
  relaxedAssumptions,
  onToggleRelax,
  onApplyCounterfactual,
  onResetRelaxations,
  musSteps,
  taskTitleMap,
  xray = false,
  isSolving = false,
  isResolving = false,
  className,
}: ConflictMusXrayProps) {
  const [hoveredSpecId, setHoveredSpecId] = useState<string | null>(null);
  const [hoveredAssumptionId, setHoveredAssumptionId] = useState<string | null>(
    null,
  );
  const [dissolvingKey, setDissolvingKey] = useState<string | null>(null);
  const dissolveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (dissolveTimerRef.current) {
        clearTimeout(dissolveTimerRef.current);
      }
    };
  }, []);

  const relaxedSet = useMemo(
    () => new Set(relaxedAssumptions),
    [relaxedAssumptions],
  );

  const relaxedCoreCount = useMemo(
    () =>
      conflict.involves.filter((item) => relaxedSet.has(item.assumptionId))
        .length,
    [conflict.involves, relaxedSet],
  );

  const graph = useMemo(
    () => buildCausalGraph(conflict.involves, relaxedSet, taskTitleMap),
    [conflict.involves, relaxedSet, taskTitleMap],
  );

  const isDissolving = isResolving || dissolvingKey !== null;
  const hasActiveHover = hoveredSpecId !== null || hoveredAssumptionId !== null;
  const busy = isSolving || isDissolving;

  const handleUnblockClick = useCallback(
    (counterfactual: MusCounterfactual) => {
      if (busy) return;
      if (dissolveTimerRef.current) {
        clearTimeout(dissolveTimerRef.current);
        dissolveTimerRef.current = null;
      }

      if (IS_JSDOM) {
        onApplyCounterfactual(counterfactual);
        return;
      }

      setDissolvingKey(counterfactual.key);
      dissolveTimerRef.current = setTimeout(() => {
        dissolveTimerRef.current = null;
        onApplyCounterfactual(counterfactual);
        setDissolvingKey(null);
      }, DISSOLVE_DURATION_MS);
    },
    [busy, onApplyCounterfactual],
  );

  const resolvedMusSteps = useMemo(() => {
    if (Array.isArray(musSteps) && musSteps.length > 0) {
      return musSteps;
    }
    return [
      `冲突核收敛：共 ${conflict.coreSize} 条核心硬约束`,
      conflict.minimal
        ? '已验证为最小冲突集合（放宽任意一条即可恢复可行）'
        : '当前冲突集合可进一步收缩',
    ];
  }, [musSteps, conflict.coreSize, conflict.minimal]);

  return (
    <motion.section
      data-testid="conflict-mus-xray"
      aria-label="冲突透视：为什么排不下"
      animate={
        isDissolving
          ? { opacity: 0.14, scale: 0.985 }
          : { opacity: 1, scale: 1 }
      }
      transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
      className={cn('rounded-[12px] border p-5 sm:p-6', className)}
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--gr-rose-border)',
        boxShadow: 'var(--gr-shadow-card)',
      }}
    >
      {/* 1. Calm Human Heading & Summary */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <AlertTriangle
              className="h-5 w-5 shrink-0"
              style={{ color: 'var(--gr-rose)' }}
            />
            <h3
              className="text-[20px] font-semibold tracking-tight"
              style={{ color: 'var(--gr-ink-1)' }}
            >
              冲突透视：为什么排不下
            </h3>
            <span
              className="gr-gb-nums inline-flex items-center rounded-full border px-2.5 py-0.5 text-[13px] font-medium"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--gr-rose) 4%, var(--bg-surface))',
                borderColor: 'var(--gr-rose-border)',
                color: 'var(--gr-rose)',
              }}
            >
              冲突根源 · {conflict.coreSize} 项
            </span>
            {relaxedCoreCount > 0 && (
              <span
                className="gr-gb-nums inline-flex items-center rounded-full border px-2.5 py-0.5 text-[13px] font-medium"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--gr-emerald) 4%, var(--bg-surface))',
                  borderColor: 'var(--gr-emerald-border)',
                  color: 'var(--gr-emerald)',
                }}
              >
                已放宽 {relaxedCoreCount}/{conflict.involves.length}
              </span>
            )}
            {xray && (
              <span
                className="gr-gb-xray-badge gr-gb-nums inline-flex items-center rounded-md px-2.5 py-0.5 text-[13px] font-medium"
                data-testid="conflict-xray-badge"
              >
                MUS 核 {conflict.coreSize} 项 · 删除过滤 {resolvedMusSteps.length} 步
              </span>
            )}
          </div>
          <p
            className="mt-2 text-[14.5px] leading-[1.65]"
            style={{ color: 'var(--gr-ink-2)' }}
          >
            {conflict.summary}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {busy && (
            <span
              className="inline-flex items-center gap-1.5 rounded-[8px] border px-3 py-1.5 text-[13px] font-medium"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--gr-border-strong)',
                color: 'var(--gr-ink-2)',
              }}
            >
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{isDissolving ? '正在解套重排…' : '正在重算…'}</span>
            </span>
          )}

          {relaxedAssumptions.length > 0 && onResetRelaxations && (
            <button
              type="button"
              onClick={onResetRelaxations}
              disabled={busy}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-[8px] border px-3 py-1.5 text-[13px] font-medium transition-colors',
                busy
                  ? 'cursor-not-allowed border-[var(--gr-border)] bg-[var(--bg-elevated)] text-[var(--gr-ink-3)]'
                  : 'cursor-pointer border-[var(--gr-border-strong)] bg-[var(--bg-surface)] text-[var(--gr-ink-1)] hover:bg-[var(--gr-surface-hover)]',
              )}
            >
              <RotateCcw className="h-4 w-4" />
              <span>恢复原始约束</span>
            </button>
          )}
        </div>
      </div>

      {/* 2. Elevated Crimson Pulse Causal Lines: Two-Column Causal Graph */}
      <div
        className="mt-5 border-t pt-5"
        style={{ borderColor: 'var(--gr-border)' }}
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span
            className="text-[14.5px] font-medium"
            style={{ color: 'var(--gr-ink-1)' }}
          >
            冲突因果连线（悬停任意任务或限制条件可高亮对应红线）
          </span>
          <div className="flex items-center gap-4 text-[13px]">
            <span
              className="inline-flex items-center gap-1.5"
              style={{ color: 'var(--gr-ink-2)' }}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: 'var(--gr-rose)' }}
              />
              冲突路径
            </span>
            <span
              className="inline-flex items-center gap-1.5"
              style={{ color: 'var(--gr-ink-2)' }}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: 'var(--gr-emerald)' }}
              />
              已放宽
            </span>
          </div>
        </div>

        {/* Column Titles */}
        <div className="mb-2.5 grid grid-cols-[minmax(0,1fr)_80px_minmax(0,1fr)] items-center sm:grid-cols-[minmax(0,1fr)_124px_minmax(0,1fr)]">
          <span
            className="text-[13px] font-medium"
            style={{ color: 'var(--gr-ink-2)' }}
          >
            涉及任务（{graph.taskNodes.length}）
          </span>
          <span aria-hidden="true" />
          <span
            className="text-left text-[13px] font-medium"
            style={{ color: 'var(--gr-ink-2)' }}
          >
            触发限制（{graph.constraintNodes.length}）
          </span>
        </div>

        {/* Synchronized Two-Column DOM + Center SVG Bezier Bridge */}
        <AnimatePresence mode="wait">
          <motion.div
            key={isDissolving ? 'causal-dissolving' : 'causal-active'}
            initial={false}
            animate={
              isDissolving
                ? { opacity: 0, scale: 0.98 }
                : { opacity: 1, scale: 1 }
            }
            transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
            className="grid grid-cols-[minmax(0,1fr)_80px_minmax(0,1fr)] items-center sm:grid-cols-[minmax(0,1fr)_124px_minmax(0,1fr)]"
            style={{ minHeight: `${graph.svgHeight}px` }}
          >
            {/* Left Column: Task Nodes */}
            <div className="flex flex-col justify-center gap-[12px]">
              {graph.taskNodes.map((node) => {
                const isDirectHover = hoveredSpecId === node.specId;
                const isLinkedHover =
                  hoveredAssumptionId !== null &&
                  node.linkedAssumptions.includes(hoveredAssumptionId);
                const isFocused = isDirectHover || isLinkedHover;
                const isDimmed = hasActiveHover && !isFocused;
                const hasLiveClash = node.activeConflictCount > 0;
                const NodeIcon = node.isDateNode ? Calendar : Layers;

                return (
                  <button
                    key={node.specId}
                    type="button"
                    title={node.fullTooltip}
                    onMouseEnter={() => setHoveredSpecId(node.specId)}
                    onMouseLeave={() => setHoveredSpecId(null)}
                    onFocus={() => setHoveredSpecId(node.specId)}
                    onBlur={() => setHoveredSpecId(null)}
                    className="flex h-[64px] w-full cursor-pointer items-center justify-between gap-2.5 rounded-[10px] border px-3.5 text-left transition-all duration-150"
                    style={{
                      backgroundColor: isFocused
                        ? 'var(--bg-surface)'
                        : 'var(--bg-elevated)',
                      borderColor: !hasLiveClash
                        ? 'var(--gr-emerald-border)'
                        : isFocused
                          ? 'var(--gr-rose)'
                          : 'var(--gr-border-strong)',
                      opacity: isDimmed ? 0.72 : 1,
                    }}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <NodeIcon
                        className="h-4 w-4 shrink-0"
                        style={{
                          color: hasLiveClash
                            ? 'var(--gr-rose)'
                            : 'var(--gr-emerald)',
                        }}
                      />
                      <div className="min-w-0">
                        <div
                          className="truncate text-[14.5px] font-medium leading-tight"
                          style={{ color: 'var(--gr-ink-1)' }}
                        >
                          {node.displayTitle}
                        </div>
                        <div
                          className="gr-gb-nums mt-0.5 truncate text-[13px]"
                          style={{ color: 'var(--gr-ink-2)' }}
                        >
                          {node.subtitle}
                        </div>
                      </div>
                    </div>

                    <span
                      className="gr-gb-nums shrink-0 rounded-full px-2 py-0.5 text-[13px] font-medium"
                      style={{
                        backgroundColor: hasLiveClash
                          ? 'color-mix(in srgb, var(--gr-rose) 4%, var(--bg-surface))'
                          : 'color-mix(in srgb, var(--gr-emerald) 4%, var(--bg-surface))',
                        color: hasLiveClash
                          ? 'var(--gr-rose)'
                          : 'var(--gr-emerald)',
                      }}
                    >
                      {hasLiveClash ? `${node.activeConflictCount} 处` : '已解'}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Center Bridge: Elevated Dual-Layer Crimson Pulse Bezier Paths */}
            <div
              className="relative flex items-center justify-center"
              style={{ height: `${graph.svgHeight}px` }}
            >
              <svg
                role="img"
                aria-label="任务与约束冲突因果连线图"
                viewBox={`0 0 140 ${graph.svgHeight}`}
                preserveAspectRatio="none"
                className="h-full w-full overflow-hidden select-none"
              >
                {graph.edges.map((edge, idx) => {
                  const isFocused =
                    hoveredSpecId === edge.specId ||
                    hoveredAssumptionId === edge.assumptionId;
                  const isDimmed = hasActiveHover && !isFocused;

                  return (
                    <g key={edge.id}>
                      {/* Layer 1: Soft Crimson Aura Rail */}
                      <path
                        d={edge.path}
                        fill="none"
                        stroke={
                          edge.isRelaxed
                            ? 'var(--gr-emerald)'
                            : 'var(--gr-rose)'
                        }
                        strokeWidth={isFocused ? 7 : 4.5}
                        strokeOpacity={
                          edge.isRelaxed
                            ? isDimmed
                              ? 0.08
                              : 0.16
                            : isDimmed
                              ? 0.08
                              : isFocused
                                ? 0.28
                                : 0.16
                        }
                      />

                      {/* Layer 2: Crisp Flowing Crimson Pulse Beam (or Calm Emerald when Relaxed) */}
                      {edge.isRelaxed ? (
                        <path
                          d={edge.path}
                          fill="none"
                          stroke="var(--gr-emerald)"
                          strokeWidth={isFocused ? 2 : 1.5}
                          strokeDasharray="4 4"
                          strokeOpacity={isDimmed ? 0.25 : 0.8}
                        />
                      ) : (
                        <>
                          <path
                            d={edge.path}
                            fill="none"
                            stroke="var(--gr-rose)"
                            strokeWidth={isFocused ? 1.5 : 1}
                            strokeOpacity={isDimmed ? 0.16 : 0.35}
                          />
                          <path
                            d={edge.path}
                            data-causal-edge={edge.id}
                            className={
                              !IS_JSDOM && !isDimmed
                                ? 'gr-gb-causal-line'
                                : undefined
                            }
                            fill="none"
                            stroke="var(--gr-rose)"
                            strokeWidth={isFocused ? 2.5 : 1.85}
                            strokeDasharray="7 6"
                            strokeLinecap="round"
                            style={
                              isDimmed
                                ? { opacity: 0.2 }
                                : isFocused
                                  ? { opacity: 1 }
                                  : undefined
                            }
                          />
                        </>
                      )}

                      {/* Layer 3: Traveling Luminous Pulse Dot (cx=0, cy=0 required for SVG SMIL animateMotion; negative begin ensures mid-curve on frame 0) */}
                      {!IS_JSDOM &&
                        !edge.isRelaxed &&
                        !isDimmed &&
                        !isDissolving && (
                          <circle
                            cx={0}
                            cy={0}
                            r={isFocused ? 3.6 : 2.6}
                            fill="var(--gr-rose)"
                            className="gr-gb-causal-glow"
                          >
                            <animateMotion
                              dur={isFocused ? '1.3s' : '2.1s'}
                              begin={`-${((idx % 4) * 0.45 + 0.15).toFixed(2)}s`}
                              repeatCount="indefinite"
                              path={edge.path}
                            />
                          </circle>
                        )}
                    </g>
                  );
                })}

                {/* Breathing Endpoint Halos (Left Anchors, centered transformBox) */}
                {graph.leftYList.map((cy, idx) => {
                  const node = graph.taskNodes[idx];
                  if (!node) return null;
                  const isFocused =
                    hoveredSpecId === node.specId ||
                    (hoveredAssumptionId !== null &&
                      node.linkedAssumptions.includes(hoveredAssumptionId));
                  const isDimmed = hasActiveHover && !isFocused;
                  const live = node.activeConflictCount > 0;
                  const color = live ? 'var(--gr-rose)' : 'var(--gr-emerald)';
                  return (
                    <g key={`l-dot-${node.specId}`} opacity={isDimmed ? 0.3 : 1}>
                      {live && (
                        <circle
                          cx={8}
                          cy={cy}
                          r={isFocused ? 7.5 : 6}
                          strokeWidth={1.5}
                          style={{
                            transformBox: 'fill-box',
                            transformOrigin: 'center',
                          }}
                          className={!IS_JSDOM ? 'gr-gb-causal-ring' : undefined}
                        />
                      )}
                      <circle
                        cx={8}
                        cy={cy}
                        r={isFocused ? 3.8 : 3}
                        fill={color}
                      />
                    </g>
                  );
                })}

                {/* Breathing Endpoint Halos (Right Anchors, centered transformBox clear of card icons) */}
                {graph.rightYList.map((cy, idx) => {
                  const node = graph.constraintNodes[idx];
                  if (!node) return null;
                  const isFocused =
                    hoveredAssumptionId === node.item.assumptionId ||
                    (hoveredSpecId !== null &&
                      node.item.specIds.includes(hoveredSpecId));
                  const isDimmed = hasActiveHover && !isFocused;
                  const live = !node.isRelaxed;
                  const color = live ? 'var(--gr-rose)' : 'var(--gr-emerald)';
                  return (
                    <g
                      key={`r-dot-${node.item.assumptionId}`}
                      opacity={isDimmed ? 0.3 : 1}
                    >
                      {live && (
                        <circle
                          cx={132}
                          cy={cy}
                          r={isFocused ? 7.5 : 6}
                          strokeWidth={1.5}
                          style={{
                            transformBox: 'fill-box',
                            transformOrigin: 'center',
                          }}
                          className={!IS_JSDOM ? 'gr-gb-causal-ring' : undefined}
                        />
                      )}
                      <circle
                        cx={132}
                        cy={cy}
                        r={isFocused ? 3.8 : 3}
                        fill={color}
                      />
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Right Column: Time Limit / Dependency Constraint Nodes */}
            <div className="flex flex-col justify-center gap-[12px]">
              {graph.constraintNodes.map((node) => {
                const GroupIcon = node.meta.icon;
                const isDirectHover =
                  hoveredAssumptionId === node.item.assumptionId;
                const isLinkedHover =
                  hoveredSpecId !== null &&
                  node.item.specIds.includes(hoveredSpecId);
                const isFocused = isDirectHover || isLinkedHover;
                const isDimmed = hasActiveHover && !isFocused;

                return (
                  <button
                    key={node.item.assumptionId}
                    type="button"
                    disabled={busy}
                    title={`${node.meta.label}：${node.item.descriptor}`}
                    onMouseEnter={() =>
                      setHoveredAssumptionId(node.item.assumptionId)
                    }
                    onMouseLeave={() => setHoveredAssumptionId(null)}
                    onFocus={() =>
                      setHoveredAssumptionId(node.item.assumptionId)
                    }
                    onBlur={() => setHoveredAssumptionId(null)}
                    onClick={() => onToggleRelax(node.item.assumptionId)}
                    className="flex h-[64px] w-full cursor-pointer items-center justify-between gap-2.5 rounded-[10px] border px-3.5 text-left transition-all duration-150 disabled:cursor-not-allowed"
                    style={{
                      backgroundColor: isFocused
                        ? 'var(--bg-surface)'
                        : 'var(--bg-elevated)',
                      borderColor: node.isRelaxed
                        ? 'var(--gr-emerald-border)'
                        : isFocused
                          ? 'var(--gr-rose)'
                          : 'var(--gr-border-strong)',
                      opacity: isDimmed ? 0.72 : 1,
                    }}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <GroupIcon
                        className="h-4 w-4 shrink-0"
                        style={{
                          color: node.isRelaxed
                            ? 'var(--gr-emerald)'
                            : 'var(--gr-rose)',
                        }}
                      />
                      <div className="min-w-0">
                        <div
                          className="truncate text-[14.5px] font-medium leading-tight"
                          style={{ color: 'var(--gr-ink-1)' }}
                        >
                          {node.meta.label}
                        </div>
                        <div
                          className="mt-0.5 truncate text-[13px]"
                          style={{ color: 'var(--gr-ink-2)' }}
                        >
                          {node.item.relaxLabel}
                        </div>
                      </div>
                    </div>

                    <span
                      className="shrink-0 rounded-full px-2 py-0.5 text-[13px] font-medium"
                      style={{
                        backgroundColor: node.isRelaxed
                          ? 'color-mix(in srgb, var(--gr-emerald) 4%, var(--bg-surface))'
                          : 'color-mix(in srgb, var(--gr-rose) 4%, var(--bg-surface))',
                        color: node.isRelaxed
                          ? 'var(--gr-emerald)'
                          : 'var(--gr-rose)',
                      }}
                    >
                      {node.isRelaxed ? '已放宽' : '受限'}
                    </span>
                  </button>
                );
              })}
            </div>
          </motion.div>
        </AnimatePresence>
      </div>

      {/* 3. Per-Constraint Gentle Relaxation Toggles */}
      <div
        className="mt-5 border-t pt-5"
        style={{ borderColor: 'var(--gr-border)' }}
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span
            className="text-[14.5px] font-semibold"
            style={{ color: 'var(--gr-ink-1)' }}
          >
            按条微调放宽
          </span>
          <span
            className="text-[13px]"
            style={{ color: 'var(--gr-ink-2)' }}
          >
            打开任意开关后将立即重新试算排期
          </span>
        </div>

        <div
          className="divide-y divide-[var(--gr-border)] rounded-[10px] border"
          style={{
            borderColor: 'var(--gr-border)',
            backgroundColor: 'var(--bg-elevated)',
          }}
        >
          {conflict.involves.map((item) => {
            const isRelaxed = relaxedSet.has(item.assumptionId);
            const meta = getGroupMeta(item.group);
            const GroupIcon = meta.icon;
            const isHighlighted =
              hoveredAssumptionId === item.assumptionId ||
              (hoveredSpecId !== null && item.specIds.includes(hoveredSpecId));

            return (
              <div
                key={item.assumptionId}
                onMouseEnter={() => setHoveredAssumptionId(item.assumptionId)}
                onMouseLeave={() => setHoveredAssumptionId(null)}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 transition-colors"
                style={{
                  backgroundColor: isHighlighted
                    ? 'var(--gr-surface-hover)'
                    : 'transparent',
                }}
              >
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  <GroupIcon
                    className="mt-1 h-4 w-4 shrink-0"
                    style={{
                      color: isRelaxed
                        ? 'var(--gr-emerald)'
                        : 'var(--gr-rose)',
                    }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="text-[14.5px] font-semibold"
                        style={{ color: 'var(--gr-ink-1)' }}
                      >
                        {meta.label}
                      </span>
                      {xray && (
                        <span
                          title={item.assumptionId}
                          className="gr-gb-xray-badge gr-gb-nums max-w-[220px] truncate rounded px-2 py-0.5 text-[13px]"
                        >
                          {formatCompactAssumptionId(item.assumptionId)}
                        </span>
                      )}
                    </div>
                    <p
                      className="mt-1 text-[14.5px] leading-[1.65]"
                      style={{ color: 'var(--gr-ink-2)' }}
                    >
                      {item.descriptor}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={isRelaxed}
                  aria-label={`放宽约束：${item.relaxLabel}`}
                  disabled={busy}
                  onClick={() => onToggleRelax(item.assumptionId)}
                  className={cn(
                    'inline-flex shrink-0 items-center gap-2.5 rounded-[8px] border px-3 py-2 text-[13px] font-medium transition-colors',
                    busy ? 'cursor-not-allowed' : 'cursor-pointer',
                  )}
                  style={{
                    backgroundColor: isRelaxed
                      ? 'color-mix(in srgb, var(--gr-emerald) 10%, var(--bg-surface))'
                      : 'var(--bg-surface)',
                    borderColor: isRelaxed
                      ? 'var(--gr-emerald-border)'
                      : 'var(--gr-border-strong)',
                    color: busy
                      ? 'var(--gr-ink-3)'
                      : isRelaxed
                        ? 'var(--gr-emerald)'
                        : 'var(--gr-ink-1)',
                  }}
                >
                  <span className="max-w-[200px] truncate text-left">
                    {item.relaxLabel}
                  </span>
                  <span
                    aria-hidden="true"
                    className="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors"
                    style={{
                      backgroundColor: isRelaxed
                        ? 'var(--gr-emerald)'
                        : 'var(--gr-border-strong)',
                    }}
                  >
                    <span
                      className={cn(
                        'inline-block h-4 w-4 rounded-full bg-white transition-transform',
                        isRelaxed ? 'translate-x-4' : 'translate-x-0',
                      )}
                    />
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* 4. One-Click Counterfactual Unblock Cards */}
      {conflict.counterfactuals.length > 0 && (
        <div
          className="mt-5 border-t pt-5"
          style={{ borderColor: 'var(--gr-border)' }}
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h4
              className="text-[15px] font-semibold"
              style={{ color: 'var(--gr-ink-1)' }}
            >
              推荐解套方案
            </h4>
            <span
              className="text-[13px]"
              style={{ color: 'var(--gr-ink-2)' }}
            >
              选择一项最小调整，冲突红线将自动消解并恢复排期
            </span>
          </div>

          <div
            className="grid gap-3.5"
            style={{
              gridTemplateColumns:
                conflict.counterfactuals.length === 1
                  ? 'minmax(0, 1fr)'
                  : 'repeat(auto-fit, minmax(220px, 1fr))',
            }}
          >
            {conflict.counterfactuals.map((cf, cfIndex) => {
              const isApplied =
                cf.relaxedAssumptions.length > 0 &&
                cf.relaxedAssumptions.every((id) => relaxedSet.has(id));
              const isThisDissolving = dissolvingKey === cf.key;
              const letter = PLAN_LETTERS[cfIndex] ?? String(cfIndex + 1);
              const visibleAssumptions = cf.relaxedAssumptions.slice(
                0,
                MAX_XRAY_ASSUMPTION_CHIPS,
              );
              const hiddenCount = Math.max(
                0,
                cf.relaxedAssumptions.length - visibleAssumptions.length,
              );

              return (
                <div
                  key={cf.key}
                  className="flex flex-col justify-between rounded-[12px] border p-4 transition-colors"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: isApplied
                      ? 'var(--gr-emerald-border)'
                      : 'var(--gr-border-strong)',
                  }}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className="gr-gb-nums inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-[13px] font-semibold"
                          style={{
                            borderColor: 'var(--gr-border-strong)',
                            backgroundColor: 'var(--bg-surface)',
                            color: 'var(--gr-ink-1)',
                          }}
                        >
                          {letter}
                        </span>
                        <span
                          className="text-[15px] font-semibold leading-snug tracking-tight"
                          style={{ color: 'var(--gr-ink-1)' }}
                        >
                          {cf.label}
                        </span>
                      </div>
                      <span
                        className="gr-gb-nums shrink-0 text-[13px] font-medium"
                        style={{ color: 'var(--gr-ink-2)' }}
                      >
                        放宽 {cf.relaxedAssumptions.length} 项
                      </span>
                    </div>

                    <p
                      className="mt-2.5 text-[14.5px] leading-[1.65]"
                      style={{ color: 'var(--gr-ink-2)' }}
                    >
                      {cf.summary}
                    </p>

                    {xray && visibleAssumptions.length > 0 && (
                      <div className="mt-3 flex flex-wrap items-center gap-1.5">
                        {visibleAssumptions.map((aid) => (
                          <span
                            key={aid}
                            title={aid}
                            className="gr-gb-xray-badge gr-gb-nums max-w-[180px] truncate rounded px-2 py-0.5 text-[13px]"
                          >
                            {formatCompactAssumptionId(aid)}
                          </span>
                        ))}
                        {hiddenCount > 0 && (
                          <span
                            title={cf.relaxedAssumptions.join('\n')}
                            className="gr-gb-nums rounded border px-2 py-0.5 text-[13px]"
                            style={{
                              borderColor: 'var(--gr-border-strong)',
                              color: 'var(--gr-ink-2)',
                            }}
                          >
                            +{hiddenCount} 项
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleUnblockClick(cf)}
                    className={cn(
                      'mt-4 inline-flex w-full items-center justify-center gap-2 rounded-[8px] px-3.5 py-2.5 text-[14.5px] font-semibold transition-colors',
                      busy
                        ? 'cursor-not-allowed border border-[var(--gr-border)] bg-[var(--bg-surface)] text-[var(--gr-ink-3)]'
                        : 'cursor-pointer bg-[var(--gr-cta-bg)] text-[var(--gr-cta-fg)] hover:bg-[var(--gr-cta-bg-hover)]',
                    )}
                  >
                    {isThisDissolving ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>正在解套重排…</span>
                      </>
                    ) : isApplied ? (
                      <>
                        <Check className="h-4 w-4" />
                        <span>已应用解套</span>
                      </>
                    ) : (
                      <>
                        <span>一键帮我解套</span>
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 5. X-Ray Technical Glass Hood: MUS Proof Steps & Raw Assumption IDs */}
      <AnimatePresence>
        {xray && (
          <motion.div
            key="mus-xray-proof"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div className="gr-gb-xray-panel mt-5 p-4 text-[13px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className="font-semibold"
                  style={{ color: 'var(--gr-ai-hover)' }}
                >
                  MUS 最小不可满足核证明步（Deletion Filter）
                </span>
                <span className="gr-gb-nums" style={{ color: 'var(--gr-ink-2)' }}>
                  coreSize={conflict.coreSize} · minimal={String(conflict.minimal)}
                </span>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                {resolvedMusSteps.map((step, idx) => (
                  <span
                    key={`${idx}-${step}`}
                    className="inline-flex items-center gap-1.5"
                  >
                    <span
                      className="rounded-md border px-2.5 py-1 text-[13px]"
                      style={{
                        borderColor: 'var(--gr-border)',
                        backgroundColor: 'var(--bg-surface)',
                        color: 'var(--gr-ink-1)',
                      }}
                    >
                      {step}
                    </span>
                    {idx < resolvedMusSteps.length - 1 && (
                      <ArrowRight
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ color: 'var(--gr-ink-2)' }}
                      />
                    )}
                  </span>
                ))}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span
                  className="gr-gb-nums text-[13px] font-medium"
                  style={{ color: 'var(--gr-ink-2)' }}
                >
                  assumptionIds:
                </span>
                {conflict.involves.map((item) => (
                  <span
                    key={`xray-aid-${item.assumptionId}`}
                    title={item.assumptionId}
                    className="gr-gb-nums max-w-[230px] truncate rounded-md border px-2 py-0.5 text-[13px]"
                    style={{
                      borderColor: 'var(--gr-border)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--gr-ink-1)',
                    }}
                  >
                    {formatCompactAssumptionId(item.assumptionId)}
                  </span>
                ))}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.section>
  );
}
