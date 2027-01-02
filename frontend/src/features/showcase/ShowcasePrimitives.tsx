import './showcase.css';

import {
  Activity,
  ArrowRight,
  ChevronDown,
  CornerDownRight,
  Cpu,
  MessageSquare,
  Mic,
  Moon,
  SlidersHorizontal,
  Sparkles,
  Target,
} from 'lucide-react';
import {
  AnimatePresence,
  motion,
  useReducedMotion,
  type Transition,
} from 'motion/react';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import {
  AnimatedTabs,
  BorderBeam,
  NumberTicker,
  SpotlightCard as CraftSpotlightCard,
  type AnimatedTabItem,
  type AnimatedTabsProps,
  type CraftBorderBeamProps,
  type CraftNumberTickerProps,
  type CraftSpotlightCardProps,
} from '@/components/craft';
import { cn } from '@/lib/utils';
import type { LoopNodeGemTone, LoopNodeIconName, LoopNodeItem } from './types';

/* ==================== 1. Re-exported Craft Primitives ==================== */

export {
  AnimatedTabs,
  BorderBeam,
  NumberTicker,
  type AnimatedTabItem,
  type AnimatedTabsProps,
  type CraftBorderBeamProps as BorderBeamProps,
  type CraftNumberTickerProps as NumberTickerProps,
};

/* ==================== 2. SHOWCASE_SPRINGS ==================== */

export const SHOWCASE_SPRINGS = {
  snappy: { type: 'spring', stiffness: 520, damping: 36, mass: 0.8 },
  smooth: { type: 'spring', stiffness: 320, damping: 32, mass: 0.9 },
  popover: { type: 'spring', stiffness: 460, damping: 34, mass: 0.9 },
  number: { type: 'spring', stiffness: 110, damping: 32, mass: 0.9 },
} as const satisfies Record<string, Transition>;

const REDUCED_FADE: Transition = {
  duration: 0.12,
  ease: [0.22, 1, 0.36, 1],
};

/* ==================== 3. SpotlightCard (Craft Bridge) ==================== */

export interface SpotlightCardProps extends CraftSpotlightCardProps {
  beam?: boolean;
  beamTone?: CraftBorderBeamProps['tone'];
}

export function SpotlightCard({
  children,
  beam = false,
  beamTone = 'amber',
  ...rest
}: SpotlightCardProps) {
  return (
    <CraftSpotlightCard {...rest}>
      {beam ? <BorderBeam active tone={beamTone} size={136} duration={7} /> : null}
      {children}
    </CraftSpotlightCard>
  );
}

/* ==================== 4. TextShimmer ==================== */

export interface TextShimmerProps {
  children: string;
  className?: string;
  duration?: number;
  as?: 'span' | 'p' | 'div';
}

const SHIMMER_ELEMENTS = {
  span: motion.span,
  p: motion.p,
  div: motion.div,
} as const;

export function TextShimmer({
  children,
  className,
  duration = 2.8,
  as = 'span',
}: TextShimmerProps) {
  const reduced = useReducedMotion();
  const spread = Math.max(24, Math.min(72, Math.round(children.length * 2.2)));

  if (reduced) {
    const StaticTag = as;
    return (
      <StaticTag className={cn('text-[var(--gr-ink-1)]', className)}>
        {children}
      </StaticTag>
    );
  }

  const MotionTag = SHIMMER_ELEMENTS[as];
  const shimmerStyle = {
    '--gr-sc-spread': `${spread}px`,
  } as CSSProperties;

  return (
    <MotionTag
      style={shimmerStyle}
      initial={{ backgroundPosition: '100% center' }}
      animate={{ backgroundPosition: '0% center' }}
      transition={{
        repeat: Infinity,
        duration,
        ease: 'linear',
        repeatDelay: 0.8,
      }}
      className={cn('gr-sc-text-shimmer', className)}
    >
      {children}
    </MotionTag>
  );
}

/* ==================== 5. VoiceWaveButton ==================== */

export interface VoiceWaveButtonProps {
  recording: boolean;
  disabled?: boolean;
  onToggle: () => void;
  label?: string;
  showWaveform?: boolean;
  audioLevel?: number;
  elapsedLabel?: string;
  className?: string;
}

const WAVE_BAR_COUNT = 44;
const IDLE_BAR_PROFILE = Array.from({ length: WAVE_BAR_COUNT }, (_, idx) => {
  const centerDist = Math.abs((idx + 0.5) / WAVE_BAR_COUNT - 0.5) * 2;
  const bell = Math.max(0, 1 - centerDist * centerDist);
  const ripple = Math.sin(idx * 0.65) * 0.05;
  return Number((0.16 + bell * 0.2 + ripple).toFixed(3));
});

export function VoiceWaveButton({
  recording,
  disabled = false,
  onToggle,
  label,
  showWaveform = true,
  audioLevel,
  elapsedLabel,
  className,
}: VoiceWaveButtonProps) {
  const reduced = useReducedMotion();
  const barRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const audioLevelRef = useRef<number | undefined>(audioLevel);
  audioLevelRef.current = audioLevel;

  useEffect(() => {
    if (!showWaveform) return;

    const resetToIdle = () => {
      for (let i = 0; i < WAVE_BAR_COUNT; i += 1) {
        const el = barRefs.current[i];
        if (el) {
          el.style.transform = `scaleY(${IDLE_BAR_PROFILE[i]})`;
        }
      }
    };

    if (!recording || reduced || typeof requestAnimationFrame === 'undefined') {
      if (recording && reduced) {
        for (let i = 0; i < WAVE_BAR_COUNT; i += 1) {
          const el = barRefs.current[i];
          if (el) {
            const amp = Math.min(1, IDLE_BAR_PROFILE[i] * 2.2);
            el.style.transform = `scaleY(${amp.toFixed(3)})`;
          }
        }
      } else {
        resetToIdle();
      }
      return;
    }

    let rafId = 0;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = (now - startTime) * 0.001;
      const extLevel = audioLevelRef.current;
      const drive =
        typeof extLevel === 'number' && Number.isFinite(extLevel)
          ? Math.max(0.24, Math.min(1, extLevel))
          : 0.6 + 0.24 * Math.sin(elapsed * 3.1) + 0.14 * Math.cos(elapsed * 5.7);

      for (let i = 0; i < WAVE_BAR_COUNT; i += 1) {
        const el = barRefs.current[i];
        if (!el) continue;
        const norm = (i + 0.5) / WAVE_BAR_COUNT;
        const centerWeight = Math.sin(norm * Math.PI);
        const harmonic =
          0.52 +
          0.26 * Math.sin(elapsed * 6.8 - i * 0.44) +
          0.22 * Math.cos(elapsed * 4.4 + i * 0.72);
        const amplitude = Math.max(
          0.14,
          Math.min(1, 0.16 + centerWeight * harmonic * drive * 0.94),
        );
        el.style.transform = `scaleY(${amplitude.toFixed(3)})`;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      resetToIdle();
    };
  }, [recording, reduced, showWaveform]);

  const accessibleLabel = label ?? (recording ? '停止语音录制' : '开始语音录制');

  return (
    <div className={cn('inline-flex items-center gap-3.5', className)}>
      <div className="relative inline-flex shrink-0 items-center justify-center">
        {recording && !reduced ? (
          <>
            <motion.span
              aria-hidden="true"
              className="gr-sc-voice-pulse-ring"
              initial={{ scale: 1, opacity: 0.55 }}
              animate={{ scale: [1, 1.58], opacity: [0.55, 0] }}
              transition={{ duration: 1.7, repeat: Infinity, ease: 'easeOut' }}
            />
            <motion.span
              aria-hidden="true"
              className="gr-sc-voice-pulse-ring"
              initial={{ scale: 1, opacity: 0.55 }}
              animate={{ scale: [1, 1.58], opacity: [0.55, 0] }}
              transition={{
                duration: 1.7,
                delay: 0.55,
                repeat: Infinity,
                ease: 'easeOut',
              }}
            />
          </>
        ) : null}

        <button
          type="button"
          disabled={disabled}
          onClick={onToggle}
          aria-label={accessibleLabel}
          aria-pressed={recording}
          data-recording={recording ? 'true' : 'false'}
          className="gr-sc-cta-primary relative z-[1] size-12 rounded-full p-0"
        >
          <span className="relative block size-5">
            <span
              className="gr-sc-voice-icon-layer"
              data-visible={recording ? 'false' : 'true'}
              aria-hidden={recording}
            >
              <Mic className="size-4" strokeWidth={1.75} />
            </span>
            <span
              className="gr-sc-voice-icon-layer"
              data-visible={recording ? 'true' : 'false'}
              aria-hidden={!recording}
            >
              <span className="gr-sc-voice-stop-square" />
            </span>
          </span>
        </button>
      </div>

      {showWaveform ? (
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          {label || elapsedLabel ? (
            <div className="flex items-center justify-between gap-2 text-[13px] leading-[18px]">
              {label ? (
                <span className="truncate font-medium text-[var(--gr-ink-1)]">
                  {label}
                </span>
              ) : (
                <span />
              )}
              {elapsedLabel ? (
                <span
                  className="shrink-0 font-mono text-[13px] tabular-nums"
                  style={{ color: 'var(--gr-sc-ink-muted)' }}
                >
                  {elapsedLabel}
                </span>
              ) : null}
            </div>
          ) : null}

          <div
            aria-hidden="true"
            className="gr-sc-voice-wave-mask flex h-9 w-[236px] max-w-full items-center gap-[2px] overflow-hidden"
          >
            {IDLE_BAR_PROFILE.map((idleScale, index) => (
              <span
                key={index}
                ref={(node) => {
                  barRefs.current[index] = node;
                }}
                data-recording={recording ? 'true' : 'false'}
                className="gr-sc-voice-bar shrink-0"
                style={{ transform: `scaleY(${idleScale})` }}
              />
            ))}
          </div>
        </div>
      ) : label || elapsedLabel ? (
        <div className="flex flex-col gap-0.5">
          {label ? (
            <span className="text-[13.5px] font-medium text-[var(--gr-ink-1)]">
              {label}
            </span>
          ) : null}
          {elapsedLabel ? (
            <span
              className="font-mono text-[13px] tabular-nums"
              style={{ color: 'var(--gr-sc-ink-muted)' }}
            >
              {elapsedLabel}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/* ==================== 6. TechHoodDisclosure ==================== */

export interface TechHoodDisclosureProps {
  title?: string;
  summary?: string;
  children: ReactNode;
  defaultOpen?: boolean;
  className?: string;
}

export function TechHoodDisclosure({
  title = '展开技术明细',
  summary,
  children,
  defaultOpen = false,
  className,
}: TechHoodDisclosureProps) {
  const [open, setOpen] = useState(defaultOpen);
  const reduced = useReducedMotion();
  const panelId = useId();

  return (
    <div className={cn('gr-sc-disclosure', className)}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((prev) => !prev)}
        className="gr-sc-disclosure-trigger"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <SlidersHorizontal
            className="size-4 shrink-0 text-[var(--gr-ink-2)]"
            strokeWidth={1.6}
            aria-hidden="true"
          />
          <span className="text-[14px] font-medium text-[var(--gr-ink-1)]">
            {title}
          </span>
          {summary ? (
            <span
              className="hidden truncate text-[13px] sm:inline"
              style={{ color: 'var(--gr-sc-ink-muted)' }}
            >
              {summary}
            </span>
          ) : null}
        </span>

        <motion.span
          animate={{ rotate: open ? 180 : 0 }}
          transition={reduced ? REDUCED_FADE : SHOWCASE_SPRINGS.snappy}
          className="inline-flex shrink-0 text-[var(--gr-ink-2)]"
          aria-hidden="true"
        >
          <ChevronDown className="size-4" strokeWidth={1.6} />
        </motion.span>
      </button>

      <AnimatePresence initial={false}>
        {open ? (
          <motion.div
            id={panelId}
            key="disclosure-body"
            initial={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
            animate={reduced ? { opacity: 1 } : { height: 'auto', opacity: 1 }}
            exit={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={
              reduced
                ? REDUCED_FADE
                : {
                    height: { type: 'spring', duration: 0.3, bounce: 0 },
                    opacity: { duration: 0.18, ease: [0.22, 1, 0.36, 1] },
                  }
            }
            className="overflow-hidden"
          >
            <div className="border-t border-[var(--gr-border)] bg-[var(--bg-elevated)]/45 px-4 py-4 text-[13.5px] leading-[1.65] text-[var(--gr-ink-2)]">
              {children}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

/* ==================== 7. InteractiveLoopDiagram (6-Ring Gem Cards) ==================== */

const GEM_TONE_SEQUENCE: readonly LoopNodeGemTone[] = [
  'amber',
  'indigo',
  'emerald',
  'blue',
  'rose',
  'gold',
];

export const DEFAULT_LOOP_NODES: LoopNodeItem[] = [
  {
    id: 'goal-capture',
    step: '01',
    stageLabel: '意图拆解',
    title: '目标拆解与灵感捕获',
    subtitle: '把脑海里模糊的长期想法，拆成带截止时间与先后顺序的清晰行动。',
    takeaway: '支持语音随口倾倒，自动归类到对应目标',
    gemTone: 'amber',
    upstreamTrigger: '来自语音倾倒、日常对话，或「06 习惯进化」写回的个人节奏偏好。',
    nodeDecision: '提炼真实目标归属、里程碑颗粒度与前后依赖，自动过滤空泛描述。',
    downstreamEffect: '输出带时长预估与时间约束的清晰任务清单，交由排期引擎求解。',
    techDetail:
      '语义槽位抽取结合情景记忆检索，将口语长句拆分为 15–120 分钟可调度行动单元，并显式标注依赖关系与时间偏好。',
    iconName: 'target',
  },
  {
    id: 'constraint-solver',
    step: '02',
    stageLabel: '瞬时排期',
    title: '防过载智能排期',
    subtitle: '在每日专注上限与固定日程之间，18ms 内算出不透支、不撞车的稳妥日程。',
    takeaway: '单次冲突重排 ≤ 18ms，已完成进度绝不误改',
    gemTone: 'indigo',
    upstreamTrigger: '接收新拆解任务清单、已锁定固定日程与每日安全专注上限。',
    nodeDecision: '在绝不破坏已完成记录和先后顺序的前提下，算出零冲突、不过载的排期。',
    downstreamEffect: '生成清晰的前后对比变更预览，确认后立即向全端同步。',
    techDetail:
      '底层使用 CP-SAT 约束求解器（6 项典型压测单次求解均 ≤ 18ms）联合 DAG 拓扑校验、MUS 冲突核归因与写前版本留底，支持一键无损撤销。',
    iconName: 'cpu',
  },
  {
    id: 'realtime-sync',
    step: '03',
    stageLabel: '多端协同',
    title: 'B站、微信与多端联动',
    subtitle: '网页、日历、B站网课与微信保持同一份进度，路上发一句微信就能稳妥改期。',
    takeaway: '5 端状态即时一致，改期回执秒级回传',
    gemTone: 'emerald',
    upstreamTrigger: '排期确认保存，或在微信聊天、B站网课及外部日历中触发临时变动。',
    nodeDecision: '实时双向同步时间块，并对来自微信与外部工具的改动先校验再放行。',
    downstreamEffect: '所有终端始终看到同一份最新安排，不错过关键会议也不怕漏改。',
    techDetail:
      '幂等事件通道驱动多端同步，结合微信远程拍板路由与高危写入隔离门禁，杜绝非授权覆盖与异常指令穿透。',
    iconName: 'message',
  },
  {
    id: 'telemetry-drift',
    step: '04',
    stageLabel: '温和护航',
    title: '进度跟进与风险预警',
    subtitle: '安静觉察超时、拖延与临时插单，在连锁延期发生前提前准备好替代方案。',
    takeaway: '提前发现偏航苗头，从容化解突发加塞',
    gemTone: 'blue',
    upstreamTrigger: '各端任务完成打卡、专注计时回传以及临近截止尚未启动的信号。',
    nodeDecision: '对比原计划与真实推进速度，识别精力透支苗头与局部延误风险。',
    downstreamEffect: '在影响明天之前触发轻量重排，并将偏差记录送入夜间复盘。',
    techDetail:
      '实时偏差监测配合已完成状态只读锁，仅对未完成时段做局部重排，确保已达成里程碑 100% 稳固保留。',
    iconName: 'activity',
  },
  {
    id: 'nightly-review',
    step: '05',
    stageLabel: '自动沉淀',
    title: '夜间复盘与播客伴学',
    subtitle: '无需手写长篇复盘，每晚自动提炼个人执行心得，还能生成双人伴学播客。',
    takeaway: '好方法反复巩固，通勤散步也能听懂复盘',
    gemTone: 'rose',
    upstreamTrigger: '当日执行收尾后，汇聚全部完成轨迹、改期原因与核心笔记材料。',
    nodeDecision: '剥离偶发干扰，把反复出现的效率卡点沉淀为简明可复用的个人方法。',
    downstreamEffect: '产出复盘卡片与双人伴学音频要点，进入周期复习节奏长期巩固。',
    techDetail:
      '情景记录自动提纯为可复用执行规则，结合间隔重复复习队列与中文双人伴学音频脚本生成，避免复盘阅后即忘。',
    iconName: 'moon',
  },
  {
    id: 'memory-evolution',
    step: '06',
    stageLabel: '越用越懂',
    title: '个人习惯持续进化',
    subtitle: '越用越贴合你的真实状态，自动校准任务估时偏好与每日黄金专注窗口。',
    takeaway: '次日排期自动吸收历史经验，无需反复调教',
    gemTone: 'gold',
    upstreamTrigger: '来自夜间复盘沉淀的个人规则、近期完成曲线与专注时段分布。',
    nodeDecision: '动态微调不同类型任务的耗时系数、最佳专注时段与每日舒适负载线。',
    downstreamEffect: '将更新后的个人画像回灌至「01 目标拆解」，开启下一轮闭环进化。',
    techDetail:
      '在线贝叶斯估时校准持续更新个人数字画像参数，将历史耗时误差自动转化为次日排期的先验建议。',
    iconName: 'sparkles',
  },
];

const LOOP_ICONS: Record<LoopNodeIconName, typeof Target> = {
  target: Target,
  cpu: Cpu,
  message: MessageSquare,
  activity: Activity,
  moon: Moon,
  sparkles: Sparkles,
};

const CLOCKWISE_GRID_POSITIONS = [
  'lg:col-start-1 lg:row-start-1',
  'lg:col-start-2 lg:row-start-1',
  'lg:col-start-3 lg:row-start-1',
  'lg:col-start-3 lg:row-start-2',
  'lg:col-start-2 lg:row-start-2',
  'lg:col-start-1 lg:row-start-2',
] as const;

interface LoopEdgeGeometry {
  fromIndex: number;
  toIndex: number;
  d: string;
  sx: number;
  sy: number;
  ex: number;
  ey: number;
}

function buildLoopEdge(
  fromRect: { left: number; top: number; width: number; height: number },
  toRect: { left: number; top: number; width: number; height: number },
  fromIndex: number,
  toIndex: number,
): LoopEdgeGeometry {
  const fcx = fromRect.left + fromRect.width / 2;
  const fcy = fromRect.top + fromRect.height / 2;
  const tcx = toRect.left + toRect.width / 2;
  const tcy = toRect.top + toRect.height / 2;
  const dx = tcx - fcx;
  const dy = tcy - fcy;

  let sx = fcx;
  let sy = fcy;
  let ex = tcx;
  let ey = tcy;
  let cx = (sx + ex) / 2;
  let cy = (sy + ey) / 2;

  const pad = 2;

  if (Math.abs(dx) >= Math.abs(dy)) {
    const goingRight = dx >= 0;
    sx = goingRight ? fromRect.left + fromRect.width + pad : fromRect.left - pad;
    sy = fcy;
    ex = goingRight ? toRect.left - pad : toRect.left + toRect.width + pad;
    ey = tcy;
    cx = (sx + ex) / 2;
    cy = (sy + ey) / 2;
  } else {
    const goingDown = dy >= 0;
    sx = fcx;
    sy = goingDown ? fromRect.top + fromRect.height + pad : fromRect.top - pad;
    ex = tcx;
    ey = goingDown ? toRect.top - pad : toRect.top + toRect.height + pad;
    cx = (sx + ex) / 2;
    cy = (sy + ey) / 2;
  }

  return {
    fromIndex,
    toIndex,
    d: `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`,
    sx,
    sy,
    ex,
    ey,
  };
}

export interface InteractiveLoopDiagramProps {
  nodes?: LoopNodeItem[];
  activeNodeId?: string;
  onSelectNode?: (node: LoopNodeItem) => void;
  className?: string;
}

export function InteractiveLoopDiagram({
  nodes = DEFAULT_LOOP_NODES,
  activeNodeId,
  onSelectNode,
  className,
}: InteractiveLoopDiagramProps) {
  const safeNodes = nodes.length > 0 ? nodes : DEFAULT_LOOP_NODES;
  const reduced = useReducedMotion();
  const svgUid = useId().replace(/:/g, '');

  const [internalSelectedId, setInternalSelectedId] = useState<string>(
    activeNodeId ?? safeNodes[0].id,
  );
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const gridRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [svgSize, setSvgSize] = useState({ width: 0, height: 0 });
  const [edges, setEdges] = useState<LoopEdgeGeometry[]>([]);

  useEffect(() => {
    if (activeNodeId) {
      setInternalSelectedId(activeNodeId);
    }
  }, [activeNodeId]);

  const selectedId = activeNodeId ?? internalSelectedId;
  const displayId = hoveredId ?? selectedId;

  const activeIndex = useMemo(() => {
    const idx = safeNodes.findIndex((item) => item.id === displayId);
    return idx >= 0 ? idx : 0;
  }, [displayId, safeNodes]);

  const total = safeNodes.length;
  const upstreamIndex = (activeIndex - 1 + total) % total;
  const downstreamIndex = (activeIndex + 1) % total;

  const activeNode = safeNodes[activeIndex];
  const upstreamNode = safeNodes[upstreamIndex];
  const downstreamNode = safeNodes[downstreamIndex];

  const recomputeEdges = useCallback(() => {
    const container = gridRef.current;
    if (!container) return;

    const width = container.offsetWidth;
    const height = container.offsetHeight;
    if (width <= 0 || height <= 0) {
      setSvgSize({ width: 0, height: 0 });
      setEdges([]);
      return;
    }

    const containerRect = container.getBoundingClientRect();
    const rects = safeNodes.map((_, index) => {
      const el = cardRefs.current[index];
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return {
        left: rect.left - containerRect.left,
        top: rect.top - containerRect.top,
        width: rect.width,
        height: rect.height,
      };
    });

    const computed: LoopEdgeGeometry[] = [];
    for (let i = 0; i < safeNodes.length; i += 1) {
      const next = (i + 1) % safeNodes.length;
      const fromRect = rects[i];
      const toRect = rects[next];
      if (fromRect && toRect && fromRect.width > 0 && toRect.width > 0) {
        computed.push(buildLoopEdge(fromRect, toRect, i, next));
      }
    }

    setSvgSize({ width, height });
    setEdges(computed);
  }, [safeNodes]);

  useLayoutEffect(() => {
    recomputeEdges();
    const container = gridRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(() => {
      recomputeEdges();
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [recomputeEdges]);

  const handleSelect = useCallback(
    (node: LoopNodeItem) => {
      setInternalSelectedId(node.id);
      onSelectNode?.(node);
    },
    [onSelectNode],
  );

  const handleCardKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>, node: LoopNodeItem) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        handleSelect(node);
      }
    },
    [handleSelect],
  );

  return (
    <div
      data-testid="interactive-loop-diagram"
      className={cn('flex flex-col gap-6', className)}
    >
      {/* 3x2 Clockwise Gem Capability Grid + Dynamic Causal SVG Connectors */}
      <div
        ref={gridRef}
        onMouseLeave={() => setHoveredId(null)}
        className="relative grid grid-cols-1 items-stretch gap-5 sm:grid-cols-2 lg:auto-rows-fr lg:grid-cols-3 lg:gap-6"
      >
        {svgSize.width > 0 && svgSize.height > 0 && edges.length > 0 ? (
          <svg
            aria-hidden="true"
            width={svgSize.width}
            height={svgSize.height}
            viewBox={`0 0 ${svgSize.width} ${svgSize.height}`}
            className="pointer-events-none absolute inset-0 hidden overflow-visible lg:block"
          >
            <defs>
              {edges.map((edge) => {
                const isDirectCausal =
                  edge.toIndex === activeIndex || edge.fromIndex === activeIndex;
                const dx = edge.ex - edge.sx;
                const dy = edge.ey - edge.sy;
                const gradId = `gr-sc-loop-grad-${svgUid}-${edge.fromIndex}-${edge.toIndex}`;

                if (reduced) {
                  return (
                    <linearGradient
                      key={gradId}
                      id={gradId}
                      gradientUnits="userSpaceOnUse"
                      x1={edge.sx}
                      y1={edge.sy}
                      x2={edge.ex}
                      y2={edge.ey}
                    >
                      <stop offset="0%" stopColor="var(--gr-sc-loop-beam-mid)" stopOpacity="0.45" />
                      <stop offset="100%" stopColor="var(--gr-sc-loop-beam-head)" stopOpacity="0.9" />
                    </linearGradient>
                  );
                }

                return (
                  <motion.linearGradient
                    key={`${gradId}-${isDirectCausal ? 'fast' : 'base'}`}
                    id={gradId}
                    gradientUnits="userSpaceOnUse"
                    initial={{
                      x1: edge.sx - dx * 0.45,
                      y1: edge.sy - dy * 0.45,
                      x2: edge.sx,
                      y2: edge.sy,
                    }}
                    animate={{
                      x1: [edge.sx - dx * 0.45, edge.ex],
                      y1: [edge.sy - dy * 0.45, edge.ey],
                      x2: [edge.sx, edge.ex + dx * 0.45],
                      y2: [edge.sy, edge.ey + dy * 0.45],
                    }}
                    transition={{
                      repeat: Infinity,
                      ease: 'linear',
                      duration: isDirectCausal ? 1.55 : 2.8,
                      delay: isDirectCausal ? 0 : edge.fromIndex * 0.35,
                    }}
                  >
                    <stop offset="0%" stopColor="var(--gr-sc-loop-beam-head)" stopOpacity="0" />
                    <stop offset="40%" stopColor="var(--gr-sc-loop-beam-mid)" stopOpacity="0.65" />
                    <stop offset="60%" stopColor="var(--gr-sc-loop-beam-head)" stopOpacity="1" />
                    <stop offset="100%" stopColor="var(--gr-sc-loop-beam-head)" stopOpacity="0" />
                  </motion.linearGradient>
                );
              })}
            </defs>

            {edges.map((edge) => {
              const isDirectCausal =
                edge.toIndex === activeIndex || edge.fromIndex === activeIndex;
              const gradId = `gr-sc-loop-grad-${svgUid}-${edge.fromIndex}-${edge.toIndex}`;

              return (
                <g key={`edge-${edge.fromIndex}-${edge.toIndex}`}>
                  <path
                    d={edge.d}
                    fill="none"
                    stroke={
                      isDirectCausal
                        ? 'var(--gr-sc-loop-rail-active)'
                        : 'var(--gr-sc-loop-rail)'
                    }
                    strokeWidth={isDirectCausal ? 2 : 1.25}
                    strokeLinecap="round"
                  />
                  <path
                    d={edge.d}
                    fill="none"
                    stroke={`url(#${gradId})`}
                    strokeWidth={isDirectCausal ? 2.2 : 1.4}
                    strokeLinecap="round"
                    opacity={isDirectCausal ? 0.96 : 0.48}
                  />
                  <circle
                    cx={edge.ex}
                    cy={edge.ey}
                    r={isDirectCausal ? 3.2 : 2.1}
                    fill={
                      isDirectCausal
                        ? 'var(--gr-sc-loop-beam-head)'
                        : 'var(--gr-sc-loop-rail-active)'
                    }
                  />
                </g>
              );
            })}
          </svg>
        ) : null}

        {safeNodes.map((node, index) => {
          const Icon = LOOP_ICONS[node.iconName] ?? Target;
          const gemTone = node.gemTone ?? GEM_TONE_SEQUENCE[index % GEM_TONE_SEQUENCE.length];
          const isActive = index === activeIndex;
          const isUpstream = index === upstreamIndex;
          const isDownstream = index === downstreamIndex;

          const roleBadge = isActive
            ? `${node.step} · 当前环节`
            : isUpstream
              ? `${node.step} · 上游输入`
              : isDownstream
                ? `${node.step} · 下游流向`
                : `${node.step} · ${node.stageLabel ?? '核心环节'}`;

          const gridPosClass = CLOCKWISE_GRID_POSITIONS[index] ?? undefined;

          return (
            <div
              key={node.id}
              ref={(el) => {
                cardRefs.current[index] = el;
              }}
              role="button"
              tabIndex={0}
              aria-pressed={isActive}
              data-testid={`loop-node-${node.id}`}
              onFocus={() => setHoveredId(node.id)}
              onBlur={() => setHoveredId(null)}
              onKeyDown={(event) => handleCardKeyDown(event, node)}
              className={cn(
                'relative z-[1] h-full rounded-[14px] outline-none focus-visible:ring-2 focus-visible:ring-[var(--gr-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)]',
                gridPosClass,
              )}
            >
              <SpotlightCard
                active={isActive}
                beam={isActive}
                beamTone="amber"
                onMouseEnter={() => setHoveredId(node.id)}
                onClick={() => handleSelect(node)}
                className="h-full rounded-[14px]"
                innerClassName="flex h-full flex-col justify-between gap-4 p-6"
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <span
                      className="gr-sc-gem-icon"
                      data-tone={gemTone}
                      aria-hidden="true"
                    >
                      <Icon className="size-[18px]" strokeWidth={1.6} />
                    </span>

                    <span
                      className="inline-flex items-center rounded-full border px-2.5 py-0.5 text-[13px] font-medium tabular-nums transition-colors duration-150"
                      style={
                        isActive
                          ? {
                              backgroundColor: 'var(--gr-accent-soft)',
                              borderColor: 'var(--gr-accent-border)',
                              color: 'var(--gr-sc-accent-ink)',
                            }
                          : {
                              backgroundColor: 'var(--bg-elevated)',
                              borderColor: 'var(--gr-border)',
                              color: 'var(--gr-ink-2)',
                            }
                      }
                    >
                      {roleBadge}
                    </span>
                  </div>

                  <div className="space-y-2">
                    <h3 className="text-[16.5px] font-semibold leading-[1.35] tracking-[-0.015em] text-[var(--gr-ink-1)]">
                      {node.title}
                    </h3>
                    <p className="text-[14.5px] leading-[1.65] text-[var(--gr-ink-2)]">
                      {node.subtitle}
                    </p>
                  </div>
                </div>

                {node.takeaway ? (
                  <div
                    className="border-t border-[var(--gr-border)] pt-3 text-[13px] leading-[1.5]"
                    style={{ color: 'var(--gr-sc-ink-muted)' }}
                  >
                    {node.takeaway}
                  </div>
                ) : null}
              </SpotlightCard>
            </div>
          );
        })}
      </div>

      {/* Dynamic Causal Strip: Upstream -> Current Decision -> Downstream */}
      <div
        data-testid="loop-causal-panel"
        className="rounded-[14px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-5 shadow-[var(--gr-specular-top)]"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gr-border)] pb-3">
          <div className="flex items-center gap-2.5">
            <span className="gr-sc-loop-step-badge" data-active="true">
              {activeNode.step}
            </span>
            <span className="text-[15px] font-semibold text-[var(--gr-ink-1)]">
              {activeNode.title}
            </span>
          </div>
          <span
            className="font-mono text-[13px] tabular-nums"
            style={{ color: 'var(--gr-sc-ink-muted)' }}
          >
            闭环流转：{upstreamNode.step} → {activeNode.step} → {downstreamNode.step}
          </span>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={activeNode.id}
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 5 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
            transition={reduced ? REDUCED_FADE : SHOWCASE_SPRINGS.snappy}
            className="grid grid-cols-1 gap-4 md:grid-cols-3"
          >
            <div className="flex flex-col gap-2 rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-elevated)]/60 p-4">
              <div className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--gr-ink-2)]">
                <CornerDownRight
                  className="size-4 shrink-0"
                  style={{ color: 'var(--gr-sc-ink-muted)' }}
                  strokeWidth={1.6}
                  aria-hidden="true"
                />
                <span>上游触发</span>
                <span
                  className="ml-auto font-mono text-[13px] tabular-nums"
                  style={{ color: 'var(--gr-sc-ink-muted)' }}
                >
                  来自 {upstreamNode.step}
                </span>
              </div>
              <p className="text-[14px] leading-[1.65] text-[var(--gr-ink-2)]">
                {activeNode.upstreamTrigger}
              </p>
            </div>

            <div
              className="flex flex-col gap-2 rounded-[12px] border p-4 shadow-[var(--gr-specular-top)]"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--gr-accent-border)',
              }}
            >
              <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--gr-ink-1)]">
                <Cpu
                  className="size-4 shrink-0"
                  style={{ color: 'var(--gr-sc-accent-ink)' }}
                  strokeWidth={1.6}
                  aria-hidden="true"
                />
                <span>本环决策</span>
                <span
                  className="ml-auto font-mono text-[13px] tabular-nums"
                  style={{ color: 'var(--gr-sc-accent-ink)' }}
                >
                  当前 {activeNode.step}
                </span>
              </div>
              <p className="text-[14px] leading-[1.65] text-[var(--gr-ink-1)]">
                {activeNode.nodeDecision}
              </p>
            </div>

            <div className="flex flex-col gap-2 rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-elevated)]/60 p-4">
              <div className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--gr-ink-2)]">
                <ArrowRight
                  className="size-4 shrink-0"
                  style={{ color: 'var(--gr-sc-ink-muted)' }}
                  strokeWidth={1.6}
                  aria-hidden="true"
                />
                <span>下游反馈</span>
                <span
                  className="ml-auto font-mono text-[13px] tabular-nums"
                  style={{ color: 'var(--gr-sc-ink-muted)' }}
                >
                  流向 {downstreamNode.step}
                </span>
              </div>
              <p className="text-[14px] leading-[1.65] text-[var(--gr-ink-2)]">
                {activeNode.downstreamEffect}
              </p>
            </div>
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Collapsible Technical Detail Disclosure */}
      <TechHoodDisclosure
        title="展开技术明细"
        summary={`${activeNode.step} ${activeNode.title}`}
      >
        <p className="text-[14px] leading-[1.65] text-[var(--gr-ink-2)]">
          {activeNode.techDetail}
        </p>
      </TechHoodDisclosure>
    </div>
  );
}

/* ==================== 8. Aggregate Export ==================== */

export const ShowcasePrimitives = {
  SHOWCASE_SPRINGS,
  SpotlightCard,
  BorderBeam,
  NumberTicker,
  AnimatedTabs,
  TextShimmer,
  VoiceWaveButton,
  InteractiveLoopDiagram,
  TechHoodDisclosure,
} as const;
