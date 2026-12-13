import { useRef, useState } from 'react';
import { MoveHorizontal } from 'lucide-react';
import type { V2GoalSummary, V2ProposalItem, V2TaskItem } from '../workspace/v2DemoData';

interface TopographicRouteMapProps {
  goal: V2GoalSummary;
  tasks: V2TaskItem[];
  proposal: V2ProposalItem;
  paceBudgetMinutes: number;
  selectedTaskId: string | null;
  hoveredTaskId: string | null;
  onSelectTask: (taskId: string) => void;
  onHoverTask: (taskId: string | null) => void;
  onConfirmProposal: () => void;
  onRejectProposal: () => void;
}

interface MapNode {
  id: string;
  code: string;
  shortLabel: string;
  subLabel: string;
  x: number;
  y: number;
  kind: 'completed' | 'active' | 'blocked' | 'todo' | 'detour' | 'created';
  taskId?: string;
}

function buildBaselineNodes(tasks: V2TaskItem[]): MapNode[] {
  if (tasks.length <= 1) {
    const only = tasks[0];
    return only
      ? [
          {
            id: only.id,
            code: '01',
            shortLabel: only.title.slice(0, 12),
            subLabel: `${only.dueDate.slice(5)} · ${only.plannedMinutes}m`,
            x: 340,
            y: 146,
            kind: only.status === 'COMPLETED' ? 'completed' : 'active',
            taskId: only.id,
          },
        ]
      : [];
  }

  const completed = tasks.find((t) => t.status === 'COMPLETED') ?? tasks[tasks.length - 1];
  const inProgress = tasks.find((t) => t.status === 'IN_PROGRESS') ?? tasks[0];
  const blocked = tasks.find((t) => t.id === 'task-2') ?? tasks[1];
  const nextTodo = tasks.find((t) => t.id === 'task-3') ?? tasks[2];

  return [
    {
      id: completed.id,
      code: '01',
      shortLabel: 'FastAPI 契约与中间件',
      subLabel: 'LOCKED · 已完成',
      x: 96,
      y: 194,
      kind: 'completed',
      taskId: completed.id,
    },
    {
      id: inProgress.id,
      code: '02',
      shortLabel: 'SQLAlchemy 异步会话',
      subLabel: '进行中 · 45/90m',
      x: 276,
      y: 162,
      kind: 'active',
      taskId: inProgress.id,
    },
    {
      id: blocked.id,
      code: '03',
      shortLabel: 'Alembic 迁移降级',
      subLabel: blocked.status === 'BLOCKED' ? '受阻 · 逾期 -2d' : `${blocked.dueDate.slice(5)} · ${blocked.plannedMinutes}m`,
      x: 472,
      y: 174,
      kind: blocked.status === 'BLOCKED' ? 'blocked' : 'todo',
      taskId: blocked.id,
    },
    {
      id: nextTodo.id,
      code: '04',
      shortLabel: 'Proposal 幂等测试',
      subLabel: `${nextTodo.dueDate.slice(5)} · ${nextTodo.plannedMinutes}m`,
      x: 682,
      y: 152,
      kind: 'todo',
      taskId: nextTodo.id,
    },
  ];
}

function buildDetourNodes(tasks: V2TaskItem[], proposal: V2ProposalItem): MapNode[] {
  const base = buildBaselineNodes(tasks);
  if (base.length < 4) return base;

  const hasGhostCreate = proposal.diffs.some((d) => d.operation === 'CREATE');
  const createdTask = tasks.find((t) => t.id.startsWith('task-created-'));
  const showFifth = hasGhostCreate || Boolean(createdTask);

  const nodes: MapNode[] = [
    base[0],
    base[1],
    {
      ...base[2],
      subLabel: '改道 12.15 · 75m',
      x: 470,
      y: 92,
      kind: 'detour',
    },
  ];

  if (showFifth) {
    nodes.push({
      id: createdTask?.id ?? 'ghost-diff-2',
      code: '+05',
      shortLabel: 'SSE 流式断开单测',
      subLabel: createdTask ? '12.17 · 60m' : '新增预览 · 60m',
      x: 608,
      y: 80,
      kind: createdTask ? 'detour' : 'created',
      taskId: createdTask?.id,
    });
  }

  nodes.push({
    ...base[3],
    subLabel: '顺延 12.18 · 75m',
    x: showFifth ? 736 : 684,
    y: 112,
    kind: 'detour',
  });

  return nodes;
}

export function TopographicRouteMap({
  goal,
  tasks,
  proposal,
  paceBudgetMinutes,
  selectedTaskId,
  hoveredTaskId,
  onSelectTask,
  onHoverTask,
  onConfirmProposal,
  onRejectProposal,
}: TopographicRouteMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [splitPct, setSplitPct] = useState(44);
  const [dragging, setDragging] = useState(false);

  const showPendingGhost = proposal.status === 'PENDING_REVIEW' && proposal.goalId === goal.id;
  const isApplied = proposal.status === 'APPLIED' && proposal.goalId === goal.id;
  const isPrimaryGoal = goal.id === 'goal-python-fastapi';

  const baselineNodes = buildBaselineNodes(tasks);
  const detourNodes = buildDetourNodes(tasks, proposal);
  const effectivePlanned = showPendingGhost ? proposal.weeklyPlannedMinutes : Math.min(270, proposal.weeklyPlannedMinutes);
  const paceOverloaded = effectivePlanned > paceBudgetMinutes;
  const etaShiftDays = paceOverloaded ? Math.ceil((effectivePlanned - paceBudgetMinutes) / 35) : 0;

  const updateSplitFromClientX = (clientX: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const raw = ((clientX - rect.left) / rect.width) * 100;
    setSplitPct(Math.max(12, Math.min(88, Math.round(raw))));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!showPendingGhost) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    updateSplitFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    updateSplitFromClientX(e.clientX);
  };

  const handlePointerUp = () => {
    setDragging(false);
  };

  const splitSvgX = (splitPct / 100) * 920;

  const renderNode = (node: MapNode, mode: 'baseline' | 'detour') => {
    const isSelected = Boolean(node.taskId && selectedTaskId === node.taskId);
    const isHovered = Boolean(node.taskId && hoveredTaskId === node.taskId);
    const interactive = Boolean(node.taskId);

    const fill =
      node.kind === 'completed'
        ? 'var(--m3-success)'
        : node.kind === 'active'
          ? 'var(--m3-signal)'
          : node.kind === 'blocked'
            ? 'var(--m3-danger)'
            : node.kind === 'detour' || node.kind === 'created'
              ? 'var(--m3-primary)'
              : 'var(--m3-card)';

    const stroke =
      node.kind === 'todo' ? 'var(--m3-on-surface-variant)' : 'var(--m3-card)';

    const labelBelow = node.y > 140;
    const labelY = labelBelow ? node.y + 27 : node.y - 24;
    const subY = labelBelow ? node.y + 42 : node.y - 10;

    return (
      <g
        key={`${mode}-${node.id}`}
        onClick={() => node.taskId && onSelectTask(node.taskId)}
        onMouseEnter={() => node.taskId && onHoverTask(node.taskId)}
        onMouseLeave={() => onHoverTask(null)}
        style={{ cursor: interactive ? 'pointer' : 'default' }}
        role={interactive ? 'button' : undefined}
        aria-label={interactive ? `${node.code} ${node.shortLabel}` : undefined}
      >
        {/* Active / Selected Reticle Halo */}
        {(isSelected || isHovered || node.kind === 'active' || node.kind === 'blocked') && (
          <circle
            cx={node.x}
            cy={node.y}
            r={isSelected || isHovered ? 18 : 14}
            fill="none"
            stroke={node.kind === 'blocked' ? 'var(--m3-danger)' : node.kind === 'active' ? 'var(--m3-signal)' : 'var(--m3-primary)'}
            strokeWidth={isSelected || isHovered ? 1.5 : 1}
            strokeDasharray={node.kind === 'blocked' ? '3 3' : undefined}
            opacity={isSelected || isHovered ? 0.9 : 0.45}
          />
        )}

        {/* Geometric Station Marker (Diamond for ghost-new / blocked, Circle for standard) */}
        {node.kind === 'created' ? (
          <rect
            x={node.x - 7.5}
            y={node.y - 7.5}
            width={15}
            height={15}
            rx={3}
            transform={`rotate(45 ${node.x} ${node.y})`}
            fill={fill}
            stroke="var(--m3-card)"
            strokeWidth={2}
          />
        ) : (
          <circle
            cx={node.x}
            cy={node.y}
            r={node.kind === 'active' || node.kind === 'blocked' ? 8.5 : 7}
            fill={fill}
            stroke={stroke}
            strokeWidth={2}
          />
        )}

        {/* Station Code & Crisp Editorial Label */}
        <text
          x={node.x}
          y={labelY}
          textAnchor="middle"
          fill="var(--m3-on-surface)"
          fontSize="11.5"
          fontWeight="600"
          style={{ fontFamily: 'var(--m3-font-sans)' }}
        >
          {node.code} {node.shortLabel}
        </text>
        <text
          x={node.x}
          y={subY}
          textAnchor="middle"
          fill={
            node.kind === 'blocked'
              ? 'var(--m3-danger)'
              : node.kind === 'detour' || node.kind === 'created'
                ? 'var(--m3-primary)'
                : node.kind === 'completed'
                  ? 'var(--m3-success)'
                  : 'var(--m3-on-surface-muted)'
          }
          fontSize="10"
          fontWeight="500"
          style={{ fontFamily: 'var(--m3-font-mono)' }}
        >
          {node.subLabel}
        </text>
      </g>
    );
  };

  return (
    <section
      aria-label="精密地形领航图"
      className="gr-v2-card relative overflow-hidden rounded-[22px]"
    >
      {/* Instrument Top Telemetry Strip */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-[11.5px]"
        style={{ borderBottom: '1px solid var(--m3-hairline)' }}
      >
        <div className="gr-v2-mono flex flex-wrap items-center gap-3 text-[var(--m3-on-surface-muted)]">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--m3-on-surface)]">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: showPendingGhost ? 'var(--m3-primary)' : 'var(--m3-success)' }}
            />
            ROUTE TELEMETRY
          </span>
          <span>SNAPSHOT {goal.sourceVersion.toUpperCase()}</span>
          <span className="hidden sm:inline">
            ETA{' '}
            <strong
              className="font-semibold"
              style={{ color: paceOverloaded ? 'var(--m3-signal)' : 'var(--m3-on-surface)' }}
            >
              {paceOverloaded ? `顺延 +${etaShiftDays}天` : goal.dueDate.replace(/-/g, '.')}
            </strong>
          </span>
        </div>

        {/* Parallel-Future Split Curtain Controls */}
        {showPendingGhost ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <div
              className="inline-flex rounded-full bg-[var(--m3-surface-low)] p-0.5 text-[11px] font-medium"
              style={{ border: '1px solid var(--m3-hairline)' }}
            >
              {[
                { label: '原计划', pct: 86 },
                { label: '分屏对比', pct: 44 },
                { label: 'AI 改道', pct: 14 },
              ].map((preset) => {
                const active = Math.abs(splitPct - preset.pct) < 8;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setSplitPct(preset.pct)}
                    className="rounded-full px-2.5 py-0.5 transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--m3-card)' : 'transparent',
                      color: active ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-muted)',
                    }}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onRejectProposal}
              className="rounded-full px-2.5 py-1 text-[11.5px] font-medium text-[var(--m3-on-surface-variant)] transition-colors hover:bg-[var(--m3-surface-low)]"
            >
              放弃预览
            </button>
            <button
              type="button"
              onClick={onConfirmProposal}
              className="rounded-full bg-[var(--m3-primary)] px-3.5 py-1 text-[11.5px] font-semibold text-[var(--m3-on-primary)] transition-colors hover:bg-[var(--m3-primary-hover)]"
            >
              确认应用到路线
            </button>
          </div>
        ) : (
          <span className="gr-v2-mono rounded-full bg-[var(--m3-success-container)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--m3-success)]">
            {isApplied ? 'DETOUR LOCKED · ON TRACK' : 'ACTIVE ROUTE · ON TRACK'}
          </span>
        )}
      </div>

      {/* Interactive 2D Topographic SVG Stage + Draggable Split Curtain */}
      <div className="gr-v2-scroll overflow-x-auto">
        <div
          ref={containerRef}
          className="gr-v2-topo-bg relative min-w-[620px] select-none overflow-hidden px-3 py-1 sm:min-w-0 sm:px-4"
          style={{ touchAction: 'none' }}
        >
          <svg
            viewBox="0 0 920 264"
            className="block h-auto w-full max-h-[240px]"
            role="img"
            aria-label="目标推进地形航图与平行未来对比"
          >
          <defs>
            <clipPath id="gr-clip-left">
              <rect x="0" y="0" width={showPendingGhost ? splitSvgX : isApplied ? 0 : 920} height="272" />
            </clipPath>
            <clipPath id="gr-clip-right">
              <rect
                x={showPendingGhost ? splitSvgX : isApplied ? 0 : 920}
                y="0"
                width={showPendingGhost ? 920 - splitSvgX : isApplied ? 920 : 0}
                height="272"
              />
            </clipPath>
          </defs>

          {/* Swiss Topographic Contour Terrain (Organic Elevation Lines) */}
          <g fill="none" stroke="var(--m3-map-contour)" strokeWidth="1">
            <ellipse cx="105" cy="196" rx="110" ry="62" />
            <ellipse cx="105" cy="196" rx="70" ry="38" />
            <ellipse cx="838" cy="88" rx="115" ry="68" />
            <ellipse cx="838" cy="88" rx="72" ry="42" />
            <path d="M 0 245 Q 240 218 460 232 T 920 205" strokeDasharray="2 6" />
          </g>

          {/* Red Topographic Friction Ridge (Obstacle Terrain around Blocked Station) */}
          {isPrimaryGoal && (
            <g
              fill="none"
              stroke="var(--m3-signal)"
              opacity={isApplied ? 0.22 : 1}
              style={{ transition: 'opacity 300ms ease' }}
            >
              <ellipse cx="472" cy="176" rx="94" ry="50" strokeWidth="1" opacity="0.14" />
              <ellipse cx="472" cy="176" rx="68" ry="36" strokeWidth="1" opacity="0.24" />
              <ellipse cx="472" cy="176" rx="44" ry="23" strokeWidth="1.25" opacity="0.38" />
              <ellipse
                cx="472"
                cy="176"
                rx="24"
                ry="12"
                fill="var(--m3-signal-soft)"
                strokeWidth="1.25"
                opacity="0.7"
              />
              <text
                x="472"
                y="236"
                textAnchor="middle"
                fill="var(--m3-signal)"
                fontSize="9.5"
                fontWeight="600"
                opacity="0.85"
                style={{ fontFamily: 'var(--m3-font-mono)' }}
              >
                {isApplied ? 'FRICTION BYPASSED' : 'FRICTION RIDGE · 逾期受阻区'}
              </text>
            </g>
          )}

          {/* Bottom Coordinate Scale Ticks */}
          <g
            fill="var(--m3-on-surface-muted)"
            fontSize="9.5"
            opacity="0.7"
            style={{ fontFamily: 'var(--m3-font-mono)' }}
          >
            <text x="96" y="255" textAnchor="middle">W01 · 12.06</text>
            <text x="276" y="255" textAnchor="middle">W02 · 12.12</text>
            <text x="472" y="255" textAnchor="middle">W02 · 12.15</text>
            <text x="682" y="255" textAnchor="middle">W03 · 12.18</text>
            <text x="850" y="255" textAnchor="middle">TARGET · 02.28</text>
          </g>

          {/* REALITY A (LEFT): Baseline Current Route colliding with Friction Ridge */}
          {isPrimaryGoal && (
            <g clipPath="url(#gr-clip-left)">
              {/* Locked Emerald Completed Leg */}
              <path
                d="M 96 194 C 165 186, 212 170, 276 162"
                fill="none"
                stroke="var(--m3-success)"
                strokeWidth="3"
                strokeLinecap="round"
              />
              {/* Baseline Collision Path into Red Ridge */}
              <path
                d="M 276 162 C 350 154, 405 174, 472 174 C 545 174, 610 158, 682 152 C 745 147, 795 142, 850 136"
                fill="none"
                stroke="var(--m3-signal)"
                strokeWidth="2.25"
                strokeDasharray="6 5"
                strokeLinecap="round"
              />
              {/* Delayed Destination Flag */}
              <g>
                <circle cx="850" cy="136" r="5" fill="var(--m3-signal)" />
                <text
                  x="850"
                  y="119"
                  textAnchor="middle"
                  fill="var(--m3-signal)"
                  fontSize="10.5"
                  fontWeight="600"
                  style={{ fontFamily: 'var(--m3-font-mono)' }}
                >
                  ETA 03.04 (+4d)
                </text>
              </g>
              {baselineNodes.map((n) => renderNode(n, 'baseline'))}
            </g>
          )}

          {/* REALITY B (RIGHT): AI Cartographic Cobalt Detour Arc bypassing the Red Ridge */}
          {isPrimaryGoal && (
            <g clipPath="url(#gr-clip-right)">
              {/* Ghosted Baseline Reference beneath Detour */}
              <path
                d="M 276 162 C 350 154, 405 174, 472 174 C 545 174, 610 158, 682 152"
                fill="none"
                stroke="var(--m3-on-surface-muted)"
                strokeWidth="1.25"
                strokeDasharray="3 5"
                opacity="0.35"
              />
              {/* Locked Emerald Completed Leg (Invariant: Identical across both realities!) */}
              <path
                d="M 96 194 C 165 186, 212 170, 276 162"
                fill="none"
                stroke="var(--m3-success)"
                strokeWidth="3"
                strokeLinecap="round"
              />
              {/* Soft Luminous Under-Glow of Detour Arc */}
              <path
                d="M 276 162 C 345 148, 392 92, 470 92 C 526 92, 558 80, 608 80 C 662 80, 692 112, 736 112 C 782 112, 815 92, 852 84"
                fill="none"
                stroke="var(--m3-primary)"
                strokeWidth="10"
                strokeLinecap="round"
                opacity="0.14"
              />
              {/* Razor-Sharp Cartographic Cobalt Detour Path */}
              <path
                d="M 276 162 C 345 148, 392 92, 470 92 C 526 92, 558 80, 608 80 C 662 80, 692 112, 736 112 C 782 112, 815 92, 852 84"
                fill="none"
                stroke="var(--m3-primary)"
                strokeWidth="2.75"
                strokeLinecap="round"
              />
              {/* Vertical Bypass Whisker connecting Detour Node to Ridge below */}
              <line
                x1="470"
                y1="103"
                x2="470"
                y2="164"
                stroke="var(--m3-primary)"
                strokeWidth="1"
                strokeDasharray="2 3"
                opacity="0.55"
              />
              {/* On-Track Destination Beacon */}
              <g>
                <circle cx="852" cy="84" r="11" fill="var(--m3-primary)" opacity="0.16" />
                <circle cx="852" cy="84" r="5.5" fill="var(--m3-primary)" stroke="var(--m3-card)" strokeWidth="2" />
                <text
                  x="852"
                  y="62"
                  textAnchor="middle"
                  fill="var(--m3-primary)"
                  fontSize="10.5"
                  fontWeight="700"
                  style={{ fontFamily: 'var(--m3-font-mono)' }}
                >
                  ETA 02.28 · 准点
                </text>
              </g>
              {detourNodes.map((n) => renderNode(n, 'detour'))}
            </g>
          )}

          {/* Fallback clean single-goal track for Goal 2 */}
          {!isPrimaryGoal && (
            <g>
              <path
                d="M 110 182 C 240 162, 460 128, 820 100"
                fill="none"
                stroke="var(--m3-primary)"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              {baselineNodes.map((n) => renderNode(n, 'baseline'))}
            </g>
          )}
        </svg>

        {/* DRAGGABLE PARALLEL-FUTURE SPLIT CURTAIN OVERLAY */}
        {showPendingGhost && isPrimaryGoal && (
          <div
            role="slider"
            aria-label="拖动对比原计划与 AI 改道方案"
            aria-valuemin={12}
            aria-valuemax={88}
            aria-valuenow={splitPct}
            tabIndex={0}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') setSplitPct((v) => Math.max(12, v - 6));
              if (e.key === 'ArrowRight') setSplitPct((v) => Math.min(88, v + 6));
            }}
            className="group absolute bottom-0 top-0 z-10 w-8 -translate-x-1/2 cursor-ew-resize"
            style={{ left: `${splitPct}%` }}
          >
            {/* Luminous Vertical Scanner Line */}
            <div
              className="mx-auto h-full w-[1.5px]"
              style={{
                background: 'linear-gradient(180deg, transparent 0%, var(--m3-primary) 16%, var(--m3-primary) 84%, transparent 100%)',
              }}
            />

            {/* Top Left / Right Reality Pill Flags */}
            <span
              className="pointer-events-none absolute right-6 top-2.5 hidden whitespace-nowrap rounded-full bg-[var(--m3-card)]/95 px-2.5 py-0.5 text-[10.5px] font-semibold text-[var(--m3-signal)] backdrop-blur-sm sm:inline-block"
              style={{ border: '1px solid var(--m3-hairline)', boxShadow: 'var(--m3-shadow-card)' }}
            >
              原计划 · 拥堵
            </span>
            <span
              className="pointer-events-none absolute left-6 top-2.5 hidden whitespace-nowrap rounded-full bg-[var(--m3-card)]/95 px-2.5 py-0.5 text-[10.5px] font-semibold text-[var(--m3-primary)] backdrop-blur-sm sm:inline-block"
              style={{ border: '1px solid var(--m3-hairline)', boxShadow: 'var(--m3-shadow-card)' }}
            >
              AI 改道 · 绕障准点
            </span>

            {/* Tactile Knurled Handle */}
            <div
              className="absolute left-1/2 top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-[var(--m3-card)] text-[var(--m3-primary)] transition-transform group-hover:scale-110"
              style={{
                border: '1.5px solid var(--m3-primary)',
                boxShadow: 'var(--m3-shadow-float)',
              }}
            >
              <MoveHorizontal className="h-4 w-4" />
            </div>
          </div>
        )}
        </div>
      </div>
    </section>
  );
}
