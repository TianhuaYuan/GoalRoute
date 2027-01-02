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

const DISSOLVE_DURATION_MS = 260;
const NODE_HEIGHT = 52;
const NODE_GAP = 10;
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
      fullTooltip: `${specId} · ${linkedItems[0]?.descriptor ?? ''}`.trim(),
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

  // 1. Prefer real task titles captured from goal simulation variants
  let resolvedName: string | null = taskTitleMap?.[specId]?.trim() || null;

  // 2. Fallback to clean built-in demo catalog titles (for demo task_1..task_8)
  if (!resolvedName) {
    resolvedName = resolveKnownDemoTaskTitle(specId);
  }

  // 3. Fallback to strict positional 1-to-1 quoted title match in descriptor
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

  const compactId = truncateMiddle(specId, 9, 4);
  const displayTitle = resolvedName
    ? resolvedName
    : specId.startsWith('task_') || specId.startsWith('task-')
      ? `任务 ${compactId}`
      : compactId;

  return {
    specId,
    displayTitle,
    subtitle: resolvedName
      ? `涉及 ${linkedAssumptions.length} 项约束`
      : `关联 ${linkedAssumptions.length} 项约束`,
    fullTooltip: resolvedName
      ? `${resolvedName} (${specId})`
      : `${specId}${linkedItems[0]?.descriptor ? ` · ${linkedItems[0].descriptor}` : ''}`,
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
  const svgHeight = Math.max(leftStackH, rightStackH, 114);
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
      const path = `M 2 ${ly} C 58 ${ly}, 82 ${ry}, 138 ${ry}`;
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
        ? '已验证为最小不可满足集合（删去任意一条即可恢复可行）'
        : '当前冲突集合可进一步收缩',
    ];
  }, [musSteps, conflict.coreSize, conflict.minimal]);

  return (
    <motion.section
      data-testid="conflict-mus-xray"
      aria-label="冲突透视：为什么排不下"
      animate={
        isDissolving
          ? { opacity: 0.16, scale: 0.985 }
          : { opacity: 1, scale: 1 }
      }
      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      className={cn('rounded-xl border p-5 sm:p-6', className)}
      style={{
        backgroundColor: 'var(--gb-surface)',
        borderColor:
          'color-mix(in oklch, var(--gb-crimson) 28%, var(--gb-border))',
      }}
    >
      {/* 1. Calm Human Heading & Summary */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <AlertTriangle
              className="h-4 w-4 shrink-0"
              style={{ color: 'var(--gb-crimson)' }}
            />
            <h3
              className="text-[15px] font-semibold tracking-tight"
              style={{ color: 'var(--gb-text)' }}
            >
              冲突透视：为什么排不下
            </h3>
            <span
              className="gb-nums inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium"
              style={{
                backgroundColor: 'var(--gb-crimson-soft)',
                borderColor:
                  'color-mix(in oklch, var(--gb-crimson) 32%, transparent)',
                color: 'var(--gb-crimson)',
              }}
            >
              {conflict.coreSize} 项约束冲突
            </span>
            {relaxedCoreCount > 0 && (
              <span
                className="gb-nums inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: 'var(--gb-emerald-soft)',
                  borderColor:
                    'color-mix(in oklch, var(--gb-emerald) 32%, transparent)',
                  color: 'var(--gb-emerald)',
                }}
              >
                已放宽 {relaxedCoreCount}/{conflict.involves.length}
              </span>
            )}
          </div>
          <p
            className="mt-1.5 text-[13px] leading-relaxed"
            style={{ color: 'var(--gb-text-secondary)' }}
          >
            {conflict.summary}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {busy && (
            <span
              className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs"
              style={{
                backgroundColor: 'var(--gb-surface-subtle)',
                borderColor: 'var(--gb-border)',
                color: 'var(--gb-text-secondary)',
              }}
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>{isDissolving ? '正在解套重排…' : '正在重算…'}</span>
            </span>
          )}

          {relaxedAssumptions.length > 0 && onResetRelaxations && (
            <button
              type="button"
              onClick={onResetRelaxations}
              disabled={busy}
              className="gb-btn-ghost px-3 py-1.5 text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>恢复原始约束</span>
            </button>
          )}
        </div>
      </div>

      {/* 2. Easter Egg ②: Two-Column Breathing Crimson Causal Graph */}
      <div
        className="mt-5 border-t pt-5"
        style={{ borderColor: 'var(--gb-border)' }}
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span
            className="text-xs font-medium"
            style={{ color: 'var(--gb-text-secondary)' }}
          >
            冲突因果连线（悬停任意任务或约束可聚焦对应红线）
          </span>
          <div className="flex items-center gap-4 text-[11px]">
            <span
              className="inline-flex items-center gap-1.5"
              style={{ color: 'var(--gb-text-muted)' }}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: 'var(--gb-causal-stroke)' }}
              />
              冲突路径
            </span>
            <span
              className="inline-flex items-center gap-1.5"
              style={{ color: 'var(--gb-text-muted)' }}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: 'var(--gb-emerald)' }}
              />
              已放宽
            </span>
          </div>
        </div>

        {/* Column Titles */}
        <div className="mb-2 grid grid-cols-[minmax(0,1fr)_72px_minmax(0,1fr)] items-center sm:grid-cols-[minmax(0,1fr)_116px_minmax(0,1fr)]">
          <span
            className="text-[11px] font-medium"
            style={{ color: 'var(--gb-text-muted)' }}
          >
            涉及任务（{graph.taskNodes.length}）
          </span>
          <span className="sr-only">因果连线</span>
          <span
            className="text-right text-[11px] font-medium"
            style={{ color: 'var(--gb-text-muted)' }}
          >
            触发约束（{graph.constraintNodes.length}）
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
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="grid grid-cols-[minmax(0,1fr)_72px_minmax(0,1fr)] items-center sm:grid-cols-[minmax(0,1fr)_116px_minmax(0,1fr)]"
            style={{ minHeight: `${graph.svgHeight}px` }}
          >
            {/* Left Column: Task Nodes */}
            <div className="flex flex-col justify-center gap-[10px]">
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
                    className="flex h-[52px] w-full cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 text-left transition-all duration-150"
                    style={{
                      backgroundColor: isFocused
                        ? 'var(--gb-surface-elevated)'
                        : 'var(--gb-surface-subtle)',
                      borderColor: !hasLiveClash
                        ? 'color-mix(in oklch, var(--gb-emerald) 38%, var(--gb-border))'
                        : isFocused
                          ? 'color-mix(in oklch, var(--gb-crimson) 62%, var(--gb-border))'
                          : 'var(--gb-border)',
                      opacity: isDimmed ? 0.42 : 1,
                    }}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <NodeIcon
                        className="h-4 w-4 shrink-0"
                        style={{
                          color: hasLiveClash
                            ? 'var(--gb-crimson)'
                            : 'var(--gb-emerald)',
                        }}
                      />
                      <div className="min-w-0">
                        <div
                          className="truncate text-xs font-medium leading-tight"
                          style={{ color: 'var(--gb-text)' }}
                        >
                          {node.displayTitle}
                        </div>
                        <div
                          className="gb-nums mt-0.5 truncate text-[10px]"
                          style={{ color: 'var(--gb-text-muted)' }}
                        >
                          {node.subtitle}
                        </div>
                      </div>
                    </div>

                    <span
                      className="gb-nums shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium"
                      style={{
                        backgroundColor: hasLiveClash
                          ? 'var(--gb-crimson-soft)'
                          : 'var(--gb-emerald-soft)',
                        color: hasLiveClash
                          ? 'var(--gb-crimson)'
                          : 'var(--gb-emerald)',
                      }}
                    >
                      {hasLiveClash ? `${node.activeConflictCount} 处` : '已解'}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Center Bridge: Breathing Crimson Causal Bezier Lines */}
            <div
              className="relative flex items-center justify-center"
              style={{ height: `${graph.svgHeight}px` }}
            >
              <svg
                role="img"
                aria-label="任务与约束冲突因果连线图"
                viewBox={`0 0 140 ${graph.svgHeight}`}
                preserveAspectRatio="none"
                className="h-full w-full overflow-visible select-none"
              >
                {graph.edges.map((edge, idx) => {
                  const isFocused =
                    hoveredSpecId === edge.specId ||
                    hoveredAssumptionId === edge.assumptionId;
                  const isDimmed = hasActiveHover && !isFocused;

                  return (
                    <g key={edge.id}>
                      {/* Subtle Base Rail */}
                      <path
                        d={edge.path}
                        fill="none"
                        stroke={
                          edge.isRelaxed
                            ? 'var(--gb-emerald-soft)'
                            : 'var(--gb-causal-rail)'
                        }
                        strokeWidth={isFocused ? 5 : 2.8}
                        strokeOpacity={isDimmed ? 0.12 : 1}
                      />

                      {/* Flowing Breathing Crimson Path (or Calm Emerald when Relaxed) */}
                      {edge.isRelaxed ? (
                        <path
                          d={edge.path}
                          fill="none"
                          stroke="var(--gb-emerald)"
                          strokeWidth={isFocused ? 1.8 : 1.3}
                          strokeDasharray="3 4"
                          strokeOpacity={isDimmed ? 0.16 : 0.65}
                        />
                      ) : (
                        <path
                          d={edge.path}
                          data-causal-edge={edge.id}
                          className={
                            !IS_JSDOM && !isDimmed
                              ? 'gb-causal-line'
                              : undefined
                          }
                          fill="none"
                          stroke="var(--gb-causal-stroke)"
                          strokeWidth={isFocused ? 2.2 : 1.5}
                          strokeDasharray="6 6"
                          strokeLinecap="round"
                          style={
                            isDimmed
                              ? { opacity: 0.14 }
                              : isFocused
                                ? { opacity: 0.98 }
                                : undefined
                          }
                        />
                      )}

                      {/* Soft Traveling Light Pulse along Active Crimson Line */}
                      {!IS_JSDOM &&
                        !edge.isRelaxed &&
                        !isDimmed &&
                        !isDissolving && (
                          <circle
                            r={isFocused ? 3.2 : 2.3}
                            fill="var(--gb-causal-stroke)"
                            className="gb-causal-glow"
                          >
                            <animateMotion
                              dur={isFocused ? '1.35s' : '2.3s'}
                              begin={`${(idx % 4) * 0.35}s`}
                              repeatCount="indefinite"
                              path={edge.path}
                            />
                          </circle>
                        )}
                    </g>
                  );
                })}

                {/* Gentle Breathing Glow Endpoints (Left & Right Anchors) */}
                {graph.leftYList.map((cy, idx) => {
                  const node = graph.taskNodes[idx];
                  if (!node) return null;
                  const isFocused =
                    hoveredSpecId === node.specId ||
                    (hoveredAssumptionId !== null &&
                      node.linkedAssumptions.includes(hoveredAssumptionId));
                  const isDimmed = hasActiveHover && !isFocused;
                  const live = node.activeConflictCount > 0;
                  return (
                    <circle
                      key={`l-dot-${node.specId}`}
                      cx={2}
                      cy={cy}
                      r={isFocused ? 3.6 : 2.8}
                      fill={
                        live ? 'var(--gb-causal-stroke)' : 'var(--gb-emerald)'
                      }
                      className={
                        !IS_JSDOM && live && !isDimmed
                          ? 'gb-causal-glow'
                          : undefined
                      }
                      opacity={isDimmed ? 0.2 : 0.95}
                    />
                  );
                })}

                {graph.rightYList.map((cy, idx) => {
                  const node = graph.constraintNodes[idx];
                  if (!node) return null;
                  const isFocused =
                    hoveredAssumptionId === node.item.assumptionId ||
                    (hoveredSpecId !== null &&
                      node.item.specIds.includes(hoveredSpecId));
                  const isDimmed = hasActiveHover && !isFocused;
                  const live = !node.isRelaxed;
                  return (
                    <circle
                      key={`r-dot-${node.item.assumptionId}`}
                      cx={138}
                      cy={cy}
                      r={isFocused ? 3.6 : 2.8}
                      fill={
                        live ? 'var(--gb-causal-stroke)' : 'var(--gb-emerald)'
                      }
                      className={
                        !IS_JSDOM && live && !isDimmed
                          ? 'gb-causal-glow'
                          : undefined
                      }
                      opacity={isDimmed ? 0.2 : 0.95}
                    />
                  );
                })}
              </svg>
            </div>

            {/* Right Column: Time Limit / Dependency Constraint Nodes */}
            <div className="flex flex-col justify-center gap-[10px]">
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
                    className="flex h-[52px] w-full cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 text-left transition-all duration-150 disabled:cursor-not-allowed"
                    style={{
                      backgroundColor: isFocused
                        ? 'var(--gb-surface-elevated)'
                        : 'var(--gb-surface-subtle)',
                      borderColor: node.isRelaxed
                        ? 'color-mix(in oklch, var(--gb-emerald) 40%, var(--gb-border))'
                        : isFocused
                          ? 'color-mix(in oklch, var(--gb-crimson) 62%, var(--gb-border))'
                          : 'var(--gb-border)',
                      opacity: isDimmed ? 0.42 : 1,
                    }}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <GroupIcon
                        className="h-4 w-4 shrink-0"
                        style={{
                          color: node.isRelaxed
                            ? 'var(--gb-emerald)'
                            : 'var(--gb-crimson)',
                        }}
                      />
                      <div className="min-w-0">
                        <div
                          className="truncate text-xs font-medium leading-tight"
                          style={{ color: 'var(--gb-text)' }}
                        >
                          {node.meta.label}
                        </div>
                        <div
                          className="mt-0.5 truncate text-[10px]"
                          style={{ color: 'var(--gb-text-muted)' }}
                        >
                          {node.item.relaxLabel}
                        </div>
                      </div>
                    </div>

                    <span
                      className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium"
                      style={{
                        backgroundColor: node.isRelaxed
                          ? 'var(--gb-emerald-soft)'
                          : 'var(--gb-crimson-soft)',
                        color: node.isRelaxed
                          ? 'var(--gb-emerald)'
                          : 'var(--gb-crimson)',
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

      {/* 3. Per-Constraint Gentle Relaxation Toggles (Flat Hairline Divider List) */}
      <div
        className="mt-5 border-t pt-5"
        style={{ borderColor: 'var(--gb-border)' }}
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span
            className="text-xs font-medium"
            style={{ color: 'var(--gb-text-secondary)' }}
          >
            按条微调放宽
          </span>
          <span
            className="text-[11px]"
            style={{ color: 'var(--gb-text-muted)' }}
          >
            打开任意开关后将立即重新试算排期
          </span>
        </div>

        <div
          className="divide-y rounded-lg border"
          style={{
            borderColor: 'var(--gb-border)',
            backgroundColor: 'var(--gb-surface-subtle)',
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
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors"
                style={{
                  borderColor: 'var(--gb-border)',
                  backgroundColor: isHighlighted
                    ? 'var(--gb-surface-hover)'
                    : 'transparent',
                }}
              >
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  <GroupIcon
                    className="mt-0.5 h-4 w-4 shrink-0"
                    style={{
                      color: isRelaxed
                        ? 'var(--gb-emerald)'
                        : 'var(--gb-text-muted)',
                    }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="text-xs font-medium"
                        style={{ color: 'var(--gb-text)' }}
                      >
                        {meta.label}
                      </span>
                      {xray && (
                        <span
                          title={item.assumptionId}
                          className="gb-nums max-w-[200px] truncate rounded border px-1.5 py-0.5 text-[10px]"
                          style={{
                            borderColor: 'var(--gb-border)',
                            color: 'var(--gb-text-muted)',
                          }}
                        >
                          {formatCompactAssumptionId(item.assumptionId)}
                        </span>
                      )}
                    </div>
                    <p
                      className="mt-0.5 text-xs leading-relaxed"
                      style={{ color: 'var(--gb-text-secondary)' }}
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
                  className="inline-flex shrink-0 cursor-pointer items-center gap-2.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                  style={{
                    backgroundColor: isRelaxed
                      ? 'var(--gb-emerald-soft)'
                      : 'var(--gb-surface)',
                    borderColor: isRelaxed
                      ? 'color-mix(in oklch, var(--gb-emerald) 38%, transparent)'
                      : 'var(--gb-border)',
                    color: isRelaxed
                      ? 'var(--gb-emerald)'
                      : 'var(--gb-text-secondary)',
                  }}
                >
                  <span className="max-w-[180px] truncate text-left">
                    {item.relaxLabel}
                  </span>
                  <span
                    aria-hidden="true"
                    className="relative inline-flex h-4 w-7 shrink-0 items-center rounded-full p-0.5 transition-colors"
                    style={{
                      backgroundColor: isRelaxed
                        ? 'var(--gb-emerald)'
                        : 'var(--gb-border-strong)',
                    }}
                  >
                    <span
                      className={cn(
                        'inline-block h-3 w-3 rounded-full bg-white transition-transform',
                        isRelaxed ? 'translate-x-3' : 'translate-x-0',
                      )}
                    />
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* 4. One-Click Counterfactual Unblock Cards (Mist-White CTA) */}
      {conflict.counterfactuals.length > 0 && (
        <div
          className="mt-5 border-t pt-5"
          style={{ borderColor: 'var(--gb-border)' }}
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h4
              className="text-xs font-medium"
              style={{ color: 'var(--gb-text-secondary)' }}
            >
              推荐解套方案
            </h4>
            <span
              className="text-[11px]"
              style={{ color: 'var(--gb-text-muted)' }}
            >
              选择一项最小调整，冲突红线将自动消解并恢复排期
            </span>
          </div>

          <div
            className="grid gap-3"
            style={{
              gridTemplateColumns:
                conflict.counterfactuals.length === 1
                  ? 'minmax(0, 1fr)'
                  : 'repeat(auto-fit, minmax(210px, 1fr))',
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
                  className="flex flex-col justify-between rounded-xl border p-4 transition-colors"
                  style={{
                    backgroundColor: 'var(--gb-surface-subtle)',
                    borderColor: isApplied
                      ? 'color-mix(in oklch, var(--gb-emerald) 44%, var(--gb-border))'
                      : 'var(--gb-border)',
                  }}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className="gb-nums inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-[11px] font-medium"
                          style={{
                            borderColor: 'var(--gb-border-strong)',
                            backgroundColor: 'var(--gb-surface)',
                            color: 'var(--gb-text-secondary)',
                          }}
                        >
                          {letter}
                        </span>
                        <span
                          className="text-[13px] font-semibold leading-snug tracking-tight"
                          style={{ color: 'var(--gb-text)' }}
                        >
                          {cf.label}
                        </span>
                      </div>
                      <span
                        className="gb-nums shrink-0 text-[11px]"
                        style={{ color: 'var(--gb-text-muted)' }}
                      >
                        放宽 {cf.relaxedAssumptions.length} 项
                      </span>
                    </div>

                    <p
                      className="mt-2.5 text-xs leading-relaxed"
                      style={{ color: 'var(--gb-text-secondary)' }}
                    >
                      {cf.summary}
                    </p>

                    {/* Raw assumption IDs ONLY revealed in X-Ray mode */}
                    {xray && visibleAssumptions.length > 0 && (
                      <div className="mt-3 flex flex-wrap items-center gap-1">
                        {visibleAssumptions.map((aid) => (
                          <span
                            key={aid}
                            title={aid}
                            className="gb-nums max-w-[156px] truncate rounded border px-1.5 py-0.5 text-[10px]"
                            style={{
                              backgroundColor: 'var(--gb-surface)',
                              borderColor: 'var(--gb-border)',
                              color: 'var(--gb-text-muted)',
                            }}
                          >
                            {formatCompactAssumptionId(aid)}
                          </span>
                        ))}
                        {hiddenCount > 0 && (
                          <span
                            title={cf.relaxedAssumptions.join('\n')}
                            className="gb-nums rounded border px-1.5 py-0.5 text-[10px]"
                            style={{
                              borderColor: 'var(--gb-border)',
                              color: 'var(--gb-text-secondary)',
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
                    className="gb-btn-mist mt-4 w-full px-3 py-2 text-xs"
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
            <div className="gb-xray-panel mt-5 p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className="font-medium"
                  style={{ color: 'var(--gb-text)' }}
                >
                  MUS 最小不可满足核证明步
                </span>
                <span style={{ color: 'var(--gb-text-muted)' }}>
                  coreSize={conflict.coreSize} · minimal=
                  {String(conflict.minimal)}
                </span>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                {resolvedMusSteps.map((step, idx) => (
                  <span
                    key={`${idx}-${step}`}
                    className="inline-flex items-center gap-1.5"
                  >
                    <span
                      className="rounded border px-2 py-0.5 text-[11px]"
                      style={{
                        borderColor: 'var(--gb-border)',
                        backgroundColor: 'var(--gb-surface)',
                        color: 'var(--gb-text-secondary)',
                      }}
                    >
                      {step}
                    </span>
                    {idx < resolvedMusSteps.length - 1 && (
                      <ArrowRight
                        className="h-3 w-3 shrink-0"
                        style={{ color: 'var(--gb-text-muted)' }}
                      />
                    )}
                  </span>
                ))}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <span
                  className="text-[11px]"
                  style={{ color: 'var(--gb-text-muted)' }}
                >
                  assumptionIds:
                </span>
                {conflict.involves.map((item) => (
                  <span
                    key={`xray-aid-${item.assumptionId}`}
                    title={item.assumptionId}
                    className="max-w-[210px] truncate rounded border px-1.5 py-0.5 text-[10px]"
                    style={{
                      borderColor: 'var(--gb-border)',
                      backgroundColor: 'var(--gb-surface)',
                      color: 'var(--gb-text-secondary)',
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
