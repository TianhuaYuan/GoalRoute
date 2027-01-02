import { useMemo, useState } from 'react';
import { clsx, type ClassValue } from 'clsx';
import {
  AlertOctagon,
  ArrowRight,
  CalendarClock,
  Clock,
  Crosshair,
  GitBranch,
  Hexagon,
  Loader2,
  Puzzle,
  Radar,
  RotateCcw,
  Sparkles,
  Unlock,
  UserCheck,
  Zap,
} from 'lucide-react';
import { twMerge } from 'tailwind-merge';
import type { MusConflictItem, MusConflictSet, MusCounterfactual } from './types';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const IS_JSDOM =
  typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);

export interface ConflictMusXrayProps {
  conflict: MusConflictSet;
  relaxedAssumptions: string[];
  onToggleRelax: (assumptionId: string) => void;
  onApplyCounterfactual: (counterfactual: MusCounterfactual) => void;
  onResetRelaxations: () => void;
  isSolving?: boolean;
  className?: string;
}

interface ConstraintGroupMeta {
  cnLabel: string;
  shortLabel: string;
  icon: typeof Clock;
  accentVar: string;
  softVar: string;
}

function getGroupMeta(group: string): ConstraintGroupMeta {
  switch (group) {
    case 'daily_capacity':
      return {
        cnLabel: '单日容量上限',
        shortLabel: '单日容量',
        icon: Clock,
        accentVar: 'var(--gb-crimson)',
        softVar: 'var(--gb-crimson-soft)',
      };
    case 'task_window':
      return {
        cnLabel: '任务截止窗口',
        shortLabel: '时间窗口',
        icon: CalendarClock,
        accentVar: 'var(--gb-amber)',
        softVar: 'var(--gb-amber-soft)',
      };
    case 'dependency':
      return {
        cnLabel: '拓扑前置依赖',
        shortLabel: '前置依赖',
        icon: GitBranch,
        accentVar: 'var(--gb-violet)',
        softVar: 'var(--gb-violet-soft)',
      };
    case 'task_fit':
      return {
        cnLabel: '工时槽位适配',
        shortLabel: '工时匹配',
        icon: Puzzle,
        accentVar: 'var(--gb-cyan)',
        softVar: 'var(--gb-cyan-soft)',
      };
    case 'assignment':
      return {
        cnLabel: '任务槽位分配',
        shortLabel: '任务分配',
        icon: UserCheck,
        accentVar: 'var(--gb-cyan)',
        softVar: 'var(--gb-cyan-soft)',
      };
    default:
      return {
        cnLabel: group,
        shortLabel: group,
        icon: AlertOctagon,
        accentVar: 'var(--gb-crimson)',
        softVar: 'var(--gb-crimson-soft)',
      };
  }
}

function formatSpecEntityLabel(specId: string): { kind: string; display: string } {
  if (specId.startsWith('day:')) {
    const raw = specId.slice(4);
    const short = raw.length >= 10 ? raw.slice(5) : raw;
    return { kind: '日期槽', display: short };
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(specId)) {
    return { kind: '日期槽', display: specId.slice(5) };
  }
  if (specId.startsWith('task_') || specId.startsWith('task-')) {
    return { kind: '任务节点', display: specId };
  }
  if (specId.startsWith('stage_') || specId.startsWith('stage-')) {
    return { kind: '阶段节点', display: specId };
  }
  return { kind: '约束实体', display: specId };
}

interface DiagramConstraintNode {
  item: MusConflictItem;
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
  anchorX: number;
  anchorY: number;
  isRelaxed: boolean;
}

interface DiagramEntityNode {
  specId: string;
  kind: string;
  display: string;
  x: number;
  y: number;
  width: number;
  height: number;
  anchorX: number;
  anchorY: number;
  conflictCount: number;
  activeConflictCount: number;
  linkedAssumptions: string[];
}

interface DiagramEdge {
  id: string;
  assumptionId: string;
  specId: string;
  path: string;
  isRelaxed: boolean;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}

interface DependencyArc {
  id: string;
  assumptionId: string;
  fromSpecId: string;
  toSpecId: string;
  path: string;
  isRelaxed: boolean;
}

function buildXrayTopology(
  involves: MusConflictItem[],
  relaxedSet: ReadonlySet<string>,
): {
  svgHeight: number;
  constraintNodes: DiagramConstraintNode[];
  entityNodes: DiagramEntityNode[];
  edges: DiagramEdge[];
  dependencyArcs: DependencyArc[];
} {
  const uniqueSpecs: string[] = [];
  const specLinks = new Map<string, string[]>();

  for (const item of involves) {
    const specs = item.specIds.length > 0 ? item.specIds : [item.assumptionId];
    for (const sid of specs) {
      if (!specLinks.has(sid)) {
        uniqueSpecs.push(sid);
        specLinks.set(sid, []);
      }
      specLinks.get(sid)?.push(item.assumptionId);
    }
  }

  const leftCount = Math.max(involves.length, 1);
  const rightCount = Math.max(uniqueSpecs.length, 1);
  const maxRows = Math.max(leftCount, rightCount);
  const rowPitch = 62;
  const topPad = 28;
  const bottomPad = 20;
  const svgHeight = Math.max(210, topPad + bottomPad + maxRows * rowPitch);

  const leftHeight = 46;
  const leftWidth = 186;
  const leftX = 14;
  const leftSpan = svgHeight - topPad - bottomPad;
  const leftStep = leftCount > 1 ? (leftSpan - leftHeight) / (leftCount - 1) : 0;

  const constraintNodes: DiagramConstraintNode[] = involves.map((item, idx) => {
    const y =
      leftCount === 1
        ? topPad + (leftSpan - leftHeight) / 2
        : topPad + idx * leftStep;
    return {
      item,
      index: idx,
      x: leftX,
      y,
      width: leftWidth,
      height: leftHeight,
      anchorX: leftX + leftWidth,
      anchorY: y + leftHeight / 2,
      isRelaxed: relaxedSet.has(item.assumptionId),
    };
  });

  const rightHeight = 44;
  const rightWidth = 148;
  const rightX = 310;
  const rightSpan = svgHeight - topPad - bottomPad;
  const rightStep =
    rightCount > 1 ? (rightSpan - rightHeight) / (rightCount - 1) : 0;

  const entityMap = new Map<string, DiagramEntityNode>();
  const entityNodes: DiagramEntityNode[] = uniqueSpecs.map((specId, idx) => {
    const y =
      rightCount === 1
        ? topPad + (rightSpan - rightHeight) / 2
        : topPad + idx * rightStep;
    const formatted = formatSpecEntityLabel(specId);
    const linked = specLinks.get(specId) ?? [];
    const activeConflictCount = linked.filter((id) => !relaxedSet.has(id)).length;
    const node: DiagramEntityNode = {
      specId,
      kind: formatted.kind,
      display: formatted.display,
      x: rightX,
      y,
      width: rightWidth,
      height: rightHeight,
      anchorX: rightX,
      anchorY: y + rightHeight / 2,
      conflictCount: linked.length,
      activeConflictCount,
      linkedAssumptions: linked,
    };
    entityMap.set(specId, node);
    return node;
  });

  const edges: DiagramEdge[] = [];
  for (const cNode of constraintNodes) {
    const specs =
      cNode.item.specIds.length > 0 ? cNode.item.specIds : [cNode.item.assumptionId];
    for (const sid of specs) {
      const eNode = entityMap.get(sid);
      if (!eNode) continue;
      const dx = (eNode.anchorX - cNode.anchorX) * 0.52;
      const path = `M ${cNode.anchorX} ${cNode.anchorY} C ${cNode.anchorX + dx} ${cNode.anchorY}, ${eNode.anchorX - dx} ${eNode.anchorY}, ${eNode.anchorX} ${eNode.anchorY}`;
      edges.push({
        id: `${cNode.item.assumptionId}::${sid}`,
        assumptionId: cNode.item.assumptionId,
        specId: sid,
        path,
        isRelaxed: cNode.isRelaxed,
        startX: cNode.anchorX,
        startY: cNode.anchorY,
        endX: eNode.anchorX,
        endY: eNode.anchorY,
      });
    }
  }

  const dependencyArcs: DependencyArc[] = [];
  for (const cNode of constraintNodes) {
    if (cNode.item.group !== 'dependency' || cNode.item.specIds.length < 2) {
      continue;
    }
    const [firstId, secondId] = cNode.item.specIds;
    const a = entityMap.get(firstId);
    const b = entityMap.get(secondId);
    if (!a || !b) continue;
    const startX = a.x + a.width;
    const startY = a.anchorY;
    const endX = b.x + b.width;
    const endY = b.anchorY;
    const ctrlX = Math.max(startX, endX) + 28;
    dependencyArcs.push({
      id: `dep::${cNode.item.assumptionId}::${firstId}->${secondId}`,
      assumptionId: cNode.item.assumptionId,
      fromSpecId: firstId,
      toSpecId: secondId,
      path: `M ${startX} ${startY} C ${ctrlX} ${startY}, ${ctrlX} ${endY}, ${endX} ${endY}`,
      isRelaxed: cNode.isRelaxed,
    });
  }

  return { svgHeight, constraintNodes, entityNodes, edges, dependencyArcs };
}

const PLAN_LETTERS = ['A', 'B', 'C', 'D'] as const;
const MAX_VISIBLE_ASSUMPTION_CHIPS = 3;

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
  return `${aid.slice(0, 12)}…${aid.slice(-5)}`;
}

export function ConflictMusXray({
  conflict,
  relaxedAssumptions,
  onToggleRelax,
  onApplyCounterfactual,
  onResetRelaxations,
  isSolving = false,
  className,
}: ConflictMusXrayProps) {
  const [hoveredAssumptionId, setHoveredAssumptionId] = useState<string | null>(null);
  const [hoveredSpecId, setHoveredSpecId] = useState<string | null>(null);

  const relaxedSet = useMemo(() => new Set(relaxedAssumptions), [relaxedAssumptions]);

  const relaxedCoreCount = useMemo(
    () =>
      conflict.involves.filter((item) => relaxedSet.has(item.assumptionId)).length,
    [conflict.involves, relaxedSet],
  );

  const topology = useMemo(
    () => buildXrayTopology(conflict.involves, relaxedSet),
    [conflict.involves, relaxedSet],
  );

  const hasActiveHover = hoveredAssumptionId !== null || hoveredSpecId !== null;
  const activeSpotlightLabel = hoveredAssumptionId ?? hoveredSpecId;

  return (
    <section
      data-testid="conflict-mus-xray"
      aria-label="MUS 最小冲突核 X-Ray 诊断仪"
      className={cn(
        'gb-xray-surface rounded-[14px] border p-4 transition-colors sm:p-5',
        className,
      )}
    >
      {/* Subtle Surgical X-Ray Scanline */}
      {!IS_JSDOM && <div aria-hidden="true" className="gb-xray-scanline" />}

      {/* Header Telemetry Bar */}
      <div
        className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b pb-3.5"
        style={{
          borderColor:
            'color-mix(in oklch, var(--gb-crimson) 24%, var(--gb-border))',
        }}
      >
        <div className="flex flex-wrap items-center gap-2.5">
          {/* INFEASIBLE pulsing core badge */}
          <span
            className={cn(
              'gb-nums inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold tracking-wider uppercase',
              !IS_JSDOM && 'gb-mus-core-pulse',
            )}
            style={{
              backgroundColor: 'var(--gb-crimson-soft)',
              borderColor: 'color-mix(in oklch, var(--gb-crimson) 50%, transparent)',
              color: 'var(--gb-crimson)',
            }}
          >
            <span className="relative flex h-2 w-2">
              <span
                className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-75"
                style={{ backgroundColor: 'var(--gb-crimson)' }}
              />
              <span
                className="relative inline-flex h-2 w-2 rounded-full"
                style={{ backgroundColor: 'var(--gb-crimson)' }}
              />
            </span>
            <Radar className="h-3.5 w-3.5" />
            <span>INFEASIBLE · X-RAY 冲突剖析</span>
          </span>

          {/* MUS Proven Minimal Badge */}
          <span
            className="gb-nums inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium"
            style={{
              backgroundColor: 'var(--gb-surface-elevated)',
              borderColor:
                'color-mix(in oklch, var(--gb-crimson) 32%, var(--gb-border-strong))',
              color: 'var(--gb-text)',
            }}
          >
            <Hexagon
              className="h-3.5 w-3.5"
              style={{ color: 'var(--gb-crimson)' }}
            />
            <span>
              {conflict.minimal
                ? `MUS Proven Minimal · Core Size ${conflict.coreSize}`
                : `UNSAT Core · Core Size ${conflict.coreSize}`}
            </span>
          </span>

          <span
            className="gb-nums text-[11px]"
            style={{ color: 'var(--gb-text-muted)' }}
          >
            已松弛 {relaxedCoreCount}/{conflict.involves.length}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {isSolving && (
            <span
              className="gb-nums inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium"
              style={{
                backgroundColor: 'var(--gb-cyan-soft)',
                borderColor: 'color-mix(in oklch, var(--gb-cyan) 38%, transparent)',
                color: 'var(--gb-cyan)',
              }}
            >
              <Loader2 className="h-3 w-3 animate-spin" />
              CP-SAT 重算中…
            </span>
          )}

          {relaxedAssumptions.length > 0 && (
            <button
              type="button"
              onClick={onResetRelaxations}
              disabled={isSolving}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-all hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              style={{
                backgroundColor: 'var(--gb-surface-elevated)',
                borderColor: 'var(--gb-border-strong)',
                color: 'var(--gb-text)',
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>恢复原始硬约束</span>
            </button>
          )}
        </div>
      </div>

      {/* Conflict Summary Callout */}
      <div
        className="relative z-10 mt-3.5 flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5"
        style={{
          backgroundColor: 'var(--gb-surface)',
          borderColor:
            'color-mix(in oklch, var(--gb-crimson) 34%, var(--gb-border))',
          boxShadow: 'var(--gb-shadow-card)',
        }}
      >
        <AlertOctagon
          className="mt-0.5 h-4 w-4 shrink-0"
          style={{ color: 'var(--gb-crimson)' }}
        />
        <div className="min-w-0 flex-1">
          <p
            className="text-sm font-semibold leading-snug tracking-tight"
            style={{ color: 'var(--gb-text)' }}
          >
            {conflict.summary}
          </p>
          <p
            className="mt-1 text-xs leading-relaxed"
            style={{ color: 'var(--gb-text-secondary)' }}
          >
            基于 CP-SAT UNSAT Core + Deletion-Filter 收缩定位最小冲突核：以下任意一条硬约束临时松弛即可打破死锁并立即重算可行解。
          </p>
        </div>
      </div>

      {/* Two-Column Diagnostic Core */}
      <div className="relative z-10 mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Interactive SVG Crimson Laser Conflict Graph */}
        <div
          className="gb-dot-grid flex flex-col rounded-xl border p-3.5 lg:col-span-5"
          style={{
            backgroundColor: 'var(--gb-surface)',
            borderColor: 'var(--gb-border-strong)',
            boxShadow: 'var(--gb-shadow-card)',
          }}
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="gb-eyebrow">冲突核拓扑图 · MUS LASER GRAPH</span>
            <div className="gb-nums flex items-center gap-2.5 text-[10px]">
              {activeSpotlightLabel ? (
                <span
                  className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-semibold"
                  style={{
                    backgroundColor: 'var(--gb-crimson-soft)',
                    borderColor: 'color-mix(in oklch, var(--gb-crimson) 42%, transparent)',
                    color: 'var(--gb-crimson)',
                  }}
                >
                  <Crosshair className="h-2.5 w-2.5" />
                  <span className="max-w-[120px] truncate">{activeSpotlightLabel}</span>
                </span>
              ) : (
                <>
                  <span
                    className="inline-flex items-center gap-1"
                    style={{ color: 'var(--gb-crimson)' }}
                  >
                    <span
                      className="inline-block h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: 'var(--gb-crimson)' }}
                    />
                    激光死锁
                  </span>
                  <span
                    className="inline-flex items-center gap-1"
                    style={{ color: 'var(--gb-emerald)' }}
                  >
                    <span
                      className="inline-block h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: 'var(--gb-emerald)' }}
                    />
                    已松弛
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-1 items-center justify-center overflow-hidden">
            <svg
              role="img"
              aria-label="MUS 最小冲突核关系图"
              viewBox={`0 0 492 ${topology.svgHeight}`}
              className="h-auto w-full max-w-full select-none"
            >
              <defs>
                <linearGradient id="mus-laser-grad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="var(--gb-crimson)" stopOpacity="0.95" />
                  <stop offset="50%" stopColor="var(--gb-amber)" stopOpacity="0.9" />
                  <stop offset="100%" stopColor="var(--gb-crimson)" stopOpacity="1" />
                </linearGradient>
                <marker
                  id="mus-arrow-crimson"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--gb-crimson)" />
                </marker>
                <marker
                  id="mus-arrow-emerald"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--gb-emerald)" />
                </marker>
              </defs>

              <text
                x="16"
                y="15"
                fontSize="10"
                fontWeight="600"
                fontFamily="var(--gb-font-mono, monospace)"
                fill="var(--gb-text-muted)"
              >
                CONFLICT ASSUMPTIONS ({conflict.involves.length})
              </text>
              <text
                x="312"
                y="15"
                fontSize="10"
                fontWeight="600"
                fontFamily="var(--gb-font-mono, monospace)"
                fill="var(--gb-text-muted)"
              >
                INVOLVED SPEC IDS ({topology.entityNodes.length})
              </text>

              {/* Surgical Crimson Focus Laser Paths + Quiet Base Rail + Photon Pulses */}
              {topology.edges.map((edge, edgeIdx) => {
                const isFocused =
                  hoveredAssumptionId === edge.assumptionId ||
                  hoveredSpecId === edge.specId;
                const dim = hasActiveHover && !isFocused;
                const strokeColor = edge.isRelaxed
                  ? 'var(--gb-emerald)'
                  : isFocused
                    ? 'url(#mus-laser-grad)'
                    : 'var(--gb-crimson)';

                return (
                  <g key={edge.id}>
                    {/* Quiet precision base rail */}
                    <path
                      d={edge.path}
                      fill="none"
                      stroke={edge.isRelaxed ? 'var(--gb-emerald)' : 'var(--gb-crimson)'}
                      strokeWidth={isFocused ? 7 : 4}
                      strokeOpacity={dim ? 0.05 : isFocused ? 0.24 : edge.isRelaxed ? 0.12 : 0.16}
                    />
                    {/* Animated crimson laser core */}
                    <path
                      d={edge.path}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={isFocused ? 2.6 : 1.75}
                      strokeOpacity={dim ? 0.16 : edge.isRelaxed ? 0.58 : 0.94}
                      strokeDasharray={edge.isRelaxed ? '4 4' : '7 5'}
                      className={
                        !edge.isRelaxed && !dim && !IS_JSDOM
                          ? 'gb-mus-laser'
                          : undefined
                      }
                    />
                    {/* Traveling surgical crimson photon along active laser beam */}
                    {!IS_JSDOM && !edge.isRelaxed && !dim && (
                      <circle
                        r={isFocused ? 3.5 : 2.4}
                        fill="var(--gb-crimson)"
                        opacity={isFocused ? 1 : 0.85}
                      >
                        <animateMotion
                          dur={isFocused ? '1.05s' : '1.9s'}
                          begin={`${(edgeIdx % 4) * 0.28}s`}
                          repeatCount="indefinite"
                          path={edge.path}
                        />
                      </circle>
                    )}
                  </g>
                );
              })}

              {/* Dependency Arcs between entities */}
              {topology.dependencyArcs.map((arc) => {
                const isFocused =
                  hoveredAssumptionId === arc.assumptionId ||
                  hoveredSpecId === arc.fromSpecId ||
                  hoveredSpecId === arc.toSpecId;
                const dim = hasActiveHover && !isFocused;
                return (
                  <g key={arc.id}>
                    <path
                      d={arc.path}
                      fill="none"
                      stroke={arc.isRelaxed ? 'var(--gb-emerald)' : 'var(--gb-crimson)'}
                      strokeWidth={isFocused ? 5.5 : 3.5}
                      strokeOpacity={dim ? 0.05 : 0.18}
                    />
                    <path
                      d={arc.path}
                      fill="none"
                      stroke={arc.isRelaxed ? 'var(--gb-emerald)' : 'var(--gb-crimson)'}
                      strokeWidth={isFocused ? 2.3 : 1.65}
                      strokeOpacity={dim ? 0.16 : 0.92}
                      strokeDasharray="4 3"
                      className={
                        !arc.isRelaxed && !dim && !IS_JSDOM ? 'gb-mus-laser' : undefined
                      }
                      markerEnd={
                        arc.isRelaxed
                          ? 'url(#mus-arrow-emerald)'
                          : 'url(#mus-arrow-crimson)'
                      }
                    />
                  </g>
                );
              })}

              {/* Left Column: Constraint Assumption Nodes */}
              {topology.constraintNodes.map((node) => {
                const meta = getGroupMeta(node.item.group);
                const isHovered = hoveredAssumptionId === node.item.assumptionId;
                const isLinkedToSpec =
                  hoveredSpecId !== null && node.item.specIds.includes(hoveredSpecId);
                const isHighlighted = isHovered || isLinkedToSpec;
                const isDimmed = hasActiveHover && !isHighlighted;
                const strokeColor = node.isRelaxed
                  ? 'var(--gb-emerald)'
                  : isHighlighted
                    ? 'var(--gb-crimson)'
                    : 'color-mix(in oklch, var(--gb-crimson) 52%, var(--gb-border-strong))';

                const compactId =
                  node.item.assumptionId.length > 22
                    ? `${node.item.assumptionId.slice(0, 21)}…`
                    : node.item.assumptionId;

                return (
                  <g
                    key={node.item.assumptionId}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredAssumptionId(node.item.assumptionId)}
                    onMouseLeave={() => setHoveredAssumptionId(null)}
                    onClick={() => {
                      if (!isSolving) {
                        onToggleRelax(node.item.assumptionId);
                      }
                    }}
                  >
                    {/* Pulsing focus halo on spotlighted active constraint */}
                    {!node.isRelaxed && isHighlighted && (
                      <rect
                        x={node.x - 3}
                        y={node.y - 3}
                        width={node.width + 6}
                        height={node.height + 6}
                        rx={10}
                        fill="none"
                        stroke="var(--gb-crimson)"
                        strokeWidth={1.5}
                        strokeOpacity={0.42}
                      />
                    )}
                    <rect
                      x={node.x}
                      y={node.y}
                      width={node.width}
                      height={node.height}
                      rx={8}
                      fill="var(--gb-surface-elevated)"
                      stroke={strokeColor}
                      strokeWidth={isHighlighted ? 2 : 1.25}
                      strokeDasharray={node.isRelaxed ? '4 3' : undefined}
                      opacity={isDimmed ? 0.36 : node.isRelaxed ? 0.8 : 1}
                    />
                    <text
                      x={node.x + 10}
                      y={node.y + 18}
                      fontSize="11"
                      fontWeight="600"
                      fill={node.isRelaxed ? 'var(--gb-emerald)' : 'var(--gb-text)'}
                      opacity={isDimmed ? 0.45 : 1}
                    >
                      #{node.index + 1} {meta.shortLabel}
                    </text>
                    <text
                      x={node.x + 10}
                      y={node.y + 34}
                      fontSize="10"
                      fontFamily="var(--gb-font-mono, monospace)"
                      fill="var(--gb-text-muted)"
                      opacity={isDimmed ? 0.45 : 1}
                    >
                      {compactId}
                    </text>
                    {/* Concentric anchor port */}
                    <circle
                      cx={node.anchorX}
                      cy={node.anchorY}
                      r={6}
                      fill="none"
                      stroke={node.isRelaxed ? 'var(--gb-emerald)' : 'var(--gb-crimson)'}
                      strokeWidth={1}
                      strokeOpacity={isDimmed ? 0.15 : isHighlighted ? 0.6 : 0.32}
                    />
                    <circle
                      cx={node.anchorX}
                      cy={node.anchorY}
                      r={3.2}
                      fill={node.isRelaxed ? 'var(--gb-emerald)' : 'var(--gb-crimson)'}
                      opacity={isDimmed ? 0.3 : 1}
                    />
                  </g>
                );
              })}

              {/* Right Column: Involved Spec IDs */}
              {topology.entityNodes.map((node) => {
                const isHovered = hoveredSpecId === node.specId;
                const isLinkedToAssumption =
                  hoveredAssumptionId !== null &&
                  node.linkedAssumptions.includes(hoveredAssumptionId);
                const isHighlighted = isHovered || isLinkedToAssumption;
                const isDimmed = hasActiveHover && !isHighlighted;
                const hasLiveConflict = node.activeConflictCount > 0;
                const isHotBottleneck = hasLiveConflict && node.activeConflictCount >= 2;
                const strokeColor = !hasLiveConflict
                  ? 'var(--gb-emerald)'
                  : isHighlighted
                    ? 'var(--gb-crimson)'
                    : 'color-mix(in oklch, var(--gb-crimson) 44%, var(--gb-border-strong))';

                const compactDisplay =
                  node.display.length > 16
                    ? `${node.display.slice(0, 15)}…`
                    : node.display;

                return (
                  <g
                    key={node.specId}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredSpecId(node.specId)}
                    onMouseLeave={() => setHoveredSpecId(null)}
                  >
                    {hasLiveConflict && (isHighlighted || isHotBottleneck) && !isDimmed && (
                      <rect
                        x={node.x - 3}
                        y={node.y - 3}
                        width={node.width + 6}
                        height={node.height + 6}
                        rx={10}
                        fill="none"
                        stroke="var(--gb-crimson)"
                        strokeWidth={isHighlighted ? 1.6 : 1.1}
                        strokeOpacity={isHighlighted ? 0.48 : 0.26}
                      />
                    )}
                    <rect
                      x={node.x}
                      y={node.y}
                      width={node.width}
                      height={node.height}
                      rx={8}
                      fill="var(--gb-surface-elevated)"
                      stroke={strokeColor}
                      strokeWidth={isHighlighted ? 2 : 1.25}
                      opacity={isDimmed ? 0.36 : 1}
                    />
                    <circle
                      cx={node.anchorX}
                      cy={node.anchorY}
                      r={6}
                      fill="none"
                      stroke={hasLiveConflict ? 'var(--gb-crimson)' : 'var(--gb-emerald)'}
                      strokeWidth={1}
                      strokeOpacity={isDimmed ? 0.15 : isHighlighted ? 0.6 : 0.32}
                    />
                    <circle
                      cx={node.anchorX}
                      cy={node.anchorY}
                      r={3.2}
                      fill={hasLiveConflict ? 'var(--gb-crimson)' : 'var(--gb-emerald)'}
                      opacity={isDimmed ? 0.3 : 1}
                    />
                    <text
                      x={node.x + 12}
                      y={node.y + 18}
                      fontSize="10"
                      fill="var(--gb-text-muted)"
                      opacity={isDimmed ? 0.45 : 1}
                    >
                      {node.kind} · ×{node.conflictCount}
                    </text>
                    <text
                      x={node.x + 12}
                      y={node.y + 33}
                      fontSize="11"
                      fontWeight="600"
                      fontFamily="var(--gb-font-mono, monospace)"
                      fill="var(--gb-text)"
                      opacity={isDimmed ? 0.45 : 1}
                    >
                      {compactDisplay}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <p
            className="mt-2 text-[11px]"
            style={{ color: 'var(--gb-text-muted)' }}
          >
            悬停任意约束卡片或节点可激光聚焦猩红死锁路径，点击节点或开关即时松弛。
          </p>
        </div>

        {/* Right: Per-Constraint One-Click Relaxation Toggles */}
        <div className="flex flex-col gap-2.5 lg:col-span-7">
          <div className="flex items-center justify-between">
            <span className="gb-eyebrow">最小不可满足约束集 · 一键临时松弛</span>
            <span
              className="gb-nums text-[11px]"
              style={{ color: 'var(--gb-text-muted)' }}
            >
              切换开关立即触发 CP-SAT 重算
            </span>
          </div>

          <div className="flex flex-col gap-2.5">
            {conflict.involves.map((item, idx) => {
              const isRelaxed = relaxedSet.has(item.assumptionId);
              const meta = getGroupMeta(item.group);
              const GroupIcon = meta.icon;
              const isHighlighted =
                hoveredAssumptionId === item.assumptionId ||
                (hoveredSpecId !== null && item.specIds.includes(hoveredSpecId));
              const isDimmed = hasActiveHover && !isHighlighted;

              return (
                <div
                  key={item.assumptionId}
                  onMouseEnter={() => setHoveredAssumptionId(item.assumptionId)}
                  onMouseLeave={() => setHoveredAssumptionId(null)}
                  className="gb-card-elevated rounded-xl p-3.5 transition-all duration-150"
                  style={{
                    borderColor: isRelaxed
                      ? 'color-mix(in oklch, var(--gb-emerald) 48%, transparent)'
                      : isHighlighted
                        ? 'color-mix(in oklch, var(--gb-crimson) 68%, transparent)'
                        : 'var(--gb-border-strong)',
                    boxShadow: isHighlighted && !isRelaxed
                      ? 'var(--gb-shadow-glow-crimson)'
                      : 'var(--gb-shadow-card)',
                    opacity: isDimmed ? 0.64 : 1,
                  }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="gb-nums inline-flex h-5 min-w-5 items-center justify-center rounded-md px-1.5 text-[11px] font-semibold"
                          style={{
                            backgroundColor: isRelaxed
                              ? 'var(--gb-emerald-soft)'
                              : 'var(--gb-crimson-soft)',
                            color: isRelaxed
                              ? 'var(--gb-emerald)'
                              : 'var(--gb-crimson)',
                          }}
                        >
                          #{idx + 1}
                        </span>

                        <span
                          className="gb-nums inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium"
                          style={{
                            backgroundColor: meta.softVar,
                            borderColor: `color-mix(in oklch, ${meta.accentVar} 34%, transparent)`,
                            color: meta.accentVar,
                          }}
                        >
                          <GroupIcon className="h-3 w-3" />
                          <span>{meta.cnLabel}</span>
                          <span className="opacity-75">· {item.group}</span>
                        </span>

                        {isRelaxed && (
                          <span
                            className="gb-nums inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                            style={{
                              backgroundColor: 'var(--gb-emerald-soft)',
                              color: 'var(--gb-emerald)',
                            }}
                          >
                            <Unlock className="h-2.5 w-2.5" />
                            已松弛
                          </span>
                        )}
                      </div>

                      <p
                        className="mt-2 text-sm font-medium leading-snug"
                        style={{ color: 'var(--gb-text)' }}
                      >
                        {item.descriptor}
                      </p>

                      {item.specIds.length > 0 && (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <span
                            className="gb-nums text-[10px] uppercase"
                            style={{ color: 'var(--gb-text-muted)' }}
                          >
                            涉及实体:
                          </span>
                          {item.specIds.map((specId) => (
                            <span
                              key={specId}
                              onMouseEnter={() => setHoveredSpecId(specId)}
                              onMouseLeave={() => setHoveredSpecId(null)}
                              className="gb-nums cursor-pointer rounded-md border px-1.5 py-0.5 text-[11px] transition-colors"
                              style={{
                                backgroundColor:
                                  hoveredSpecId === specId
                                    ? 'var(--gb-crimson-soft)'
                                    : 'var(--gb-surface-subtle)',
                                borderColor:
                                  hoveredSpecId === specId
                                    ? 'color-mix(in oklch, var(--gb-crimson) 52%, transparent)'
                                    : 'var(--gb-border)',
                                color:
                                  hoveredSpecId === specId
                                    ? 'var(--gb-crimson)'
                                    : 'var(--gb-text-secondary)',
                              }}
                            >
                              {specId}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Accessible Switch Toggle */}
                    <button
                      type="button"
                      role="switch"
                      aria-checked={isRelaxed}
                      aria-label={`松弛约束：${item.relaxLabel}`}
                      disabled={isSolving}
                      onClick={() => onToggleRelax(item.assumptionId)}
                      className="inline-flex shrink-0 cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-xs font-medium transition-all disabled:cursor-not-allowed disabled:opacity-55"
                      style={{
                        backgroundColor: isRelaxed
                          ? 'var(--gb-emerald-soft)'
                          : 'var(--gb-surface-subtle)',
                        borderColor: isRelaxed
                          ? 'color-mix(in oklch, var(--gb-emerald) 48%, transparent)'
                          : 'var(--gb-border-strong)',
                        color: isRelaxed ? 'var(--gb-emerald)' : 'var(--gb-text)',
                      }}
                    >
                      <span className="max-w-[196px] truncate text-left">
                        {item.relaxLabel}
                      </span>
                      <span
                        aria-hidden="true"
                        className="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors"
                        style={{
                          backgroundColor: isRelaxed
                            ? 'var(--gb-emerald)'
                            : 'color-mix(in oklch, var(--gb-crimson) 42%, var(--gb-border-strong))',
                        }}
                      >
                        <span
                          className={cn(
                            'inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform',
                            isRelaxed ? 'translate-x-4' : 'translate-x-0',
                          )}
                        />
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Counterfactual Unblock Bento Cards (方案 A / B / C) */}
      {conflict.counterfactuals.length > 0 && (
        <div
          className="relative z-10 mt-5 border-t pt-4"
          style={{
            borderColor:
              'color-mix(in oklch, var(--gb-crimson) 20%, var(--gb-border))',
          }}
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles
                className="h-4 w-4"
                style={{ color: 'var(--gb-emerald)' }}
              />
              <h4
                className="text-xs font-semibold tracking-tight"
                style={{ color: 'var(--gb-text)' }}
              >
                反事实解套方案（Counterfactual Unblock）
              </h4>
            </div>
            <span
              className="gb-nums text-[11px]"
              style={{ color: 'var(--gb-text-muted)' }}
            >
              最小松弛路径 · 毫秒级从 INFEASIBLE 恢复 OPTIMAL
            </span>
          </div>

          <div
            className={cn(
              'grid grid-cols-1 gap-3',
              conflict.counterfactuals.length === 2
                ? 'md:grid-cols-2'
                : conflict.counterfactuals.length >= 3
                  ? 'md:grid-cols-3'
                  : 'md:grid-cols-1',
            )}
          >
            {conflict.counterfactuals.map((cf, cfIndex) => {
              const isApplied =
                cf.relaxedAssumptions.length > 0 &&
                cf.relaxedAssumptions.every((id) => relaxedSet.has(id));
              const letter = PLAN_LETTERS[cfIndex] ?? String(cfIndex + 1);
              const visibleAssumptions = cf.relaxedAssumptions.slice(
                0,
                MAX_VISIBLE_ASSUMPTION_CHIPS,
              );
              const hiddenCount = Math.max(
                0,
                cf.relaxedAssumptions.length - visibleAssumptions.length,
              );

              return (
                <div
                  key={cf.key}
                  className="gb-card-elevated gb-card-sheen flex flex-col justify-between rounded-xl p-4 transition-all"
                  style={{
                    borderColor: isApplied
                      ? 'color-mix(in oklch, var(--gb-emerald) 52%, transparent)'
                      : 'var(--gb-border-strong)',
                  }}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className="gb-nums inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-[10.5px] font-bold"
                          style={{
                            backgroundColor: isApplied
                              ? 'var(--gb-emerald-soft)'
                              : 'var(--gb-cyan-soft)',
                            borderColor: isApplied
                              ? 'color-mix(in oklch, var(--gb-emerald) 40%, transparent)'
                              : 'color-mix(in oklch, var(--gb-cyan) 40%, transparent)',
                            color: isApplied ? 'var(--gb-emerald)' : 'var(--gb-cyan)',
                          }}
                        >
                          {letter}
                        </span>
                        <span
                          className="text-sm font-semibold leading-snug tracking-tight"
                          style={{ color: 'var(--gb-text)' }}
                        >
                          {cf.label}
                        </span>
                      </div>
                      <span
                        className="gb-nums shrink-0 rounded-full border px-2 py-0.5 text-[10px]"
                        style={{
                          backgroundColor: 'var(--gb-surface-subtle)',
                          borderColor: 'var(--gb-border)',
                          color: 'var(--gb-text-secondary)',
                        }}
                      >
                        松弛 {cf.relaxedAssumptions.length} 项
                      </span>
                    </div>

                    {/* Before -> After Delta Pill */}
                    <div
                      className="gb-nums mt-2.5 inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[10px] font-semibold"
                      style={{
                        backgroundColor: 'var(--gb-surface-subtle)',
                        borderColor: 'var(--gb-border)',
                      }}
                    >
                      <span style={{ color: 'var(--gb-crimson)' }}>INFEASIBLE</span>
                      <ArrowRight
                        className="h-2.5 w-2.5"
                        style={{ color: 'var(--gb-text-muted)' }}
                      />
                      <span style={{ color: 'var(--gb-emerald)' }}>OPTIMAL</span>
                    </div>

                    <p
                      className="mt-2.5 text-xs leading-relaxed"
                      style={{ color: 'var(--gb-text-secondary)' }}
                    >
                      {cf.summary}
                    </p>

                    {visibleAssumptions.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-1">
                        {visibleAssumptions.map((aid) => (
                          <span
                            key={aid}
                            title={aid}
                            className="gb-nums max-w-[168px] truncate rounded border px-1.5 py-0.5 text-[10px]"
                            style={{
                              backgroundColor: 'var(--gb-surface-subtle)',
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
                            className="gb-nums rounded border px-1.5 py-0.5 text-[10px] font-semibold"
                            style={{
                              backgroundColor: 'var(--gb-cyan-soft)',
                              borderColor:
                                'color-mix(in oklch, var(--gb-cyan) 34%, transparent)',
                              color: 'var(--gb-cyan)',
                            }}
                          >
                            +{hiddenCount} 项约束
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={isSolving}
                    onClick={() => onApplyCounterfactual(cf)}
                    className={cn(
                      'mt-3.5 w-full rounded-lg px-3 py-2 text-xs',
                      isApplied ? 'gb-cta-emerald' : 'gb-cta-primary',
                    )}
                  >
                    <Zap className="h-3.5 w-3.5" />
                    <span>{isApplied ? '已应用该解套方案' : '一键解套'}</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
