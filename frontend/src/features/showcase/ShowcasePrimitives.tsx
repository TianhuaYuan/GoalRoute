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
  useInView,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring,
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
  type MouseEvent,
  type ReactNode,
} from 'react';
import { cn } from '@/lib/utils';
import type { LoopNodeIconName, LoopNodeItem } from './types';

/* ==================== 1. SHOWCASE_SPRINGS ==================== */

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

/* ==================== 2. BorderBeam ==================== */

export interface BorderBeamProps {
  size?: number;
  duration?: number;
  delay?: number;
  className?: string;
  active?: boolean;
}

export function BorderBeam({
  size = 136,
  duration = 7,
  delay = 0,
  className,
  active = true,
}: BorderBeamProps) {
  const reduced = useReducedMotion();

  if (!active) {
    return null;
  }

  if (reduced) {
    return (
      <div
        aria-hidden="true"
        data-testid="showcase-border-beam"
        className={cn('gr-sc-border-beam-static', className)}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      data-testid="showcase-border-beam"
      className={cn('gr-sc-border-beam', className)}
    >
      <motion.div
        className="gr-sc-border-beam-runner motion-reduce:hidden"
        style={{
          width: size,
          offsetPath: 'rect(0 auto auto 0 round 16px)',
        }}
        initial={{ offsetDistance: '0%' }}
        animate={{ offsetDistance: ['0%', '100%'] }}
        transition={{
          repeat: Infinity,
          ease: 'linear',
          duration,
          delay,
        }}
      />
    </div>
  );
}

/* ==================== 3. SpotlightCard ==================== */

export interface SpotlightCardProps {
  children: ReactNode;
  className?: string;
  innerClassName?: string;
  active?: boolean;
  beam?: boolean;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
  onClick?: () => void;
  'data-testid'?: string;
}

export function SpotlightCard({
  children,
  className,
  innerClassName,
  active = false,
  beam = false,
  onMouseEnter,
  onMouseLeave,
  onClick,
  'data-testid': dataTestId,
}: SpotlightCardProps) {
  const reduced = useReducedMotion();
  const [hovered, setHovered] = useState(false);

  const mouseX = useMotionValue(-320);
  const mouseY = useMotionValue(-320);

  const springX = useSpring(mouseX, { stiffness: 260, damping: 32, mass: 0.6 });
  const springY = useSpring(mouseY, { stiffness: 260, damping: 32, mass: 0.6 });

  const borderSpotlight = useMotionTemplate`radial-gradient(260px circle at ${springX}px ${springY}px, var(--gr-sc-spot-border-peak), var(--gr-sc-spot-border-mid) 45%, transparent 72%)`;
  const innerSpotlight = useMotionTemplate`radial-gradient(320px circle at ${springX}px ${springY}px, var(--gr-sc-spot-fill), transparent 72%)`;

  const handleMouseMove = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      if (reduced) return;
      const rect = event.currentTarget.getBoundingClientRect();
      mouseX.set(event.clientX - rect.left);
      mouseY.set(event.clientY - rect.top);
    },
    [mouseX, mouseY, reduced],
  );

  const handleMouseEnter = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      if (!reduced) {
        const rect = event.currentTarget.getBoundingClientRect();
        mouseX.set(event.clientX - rect.left);
        mouseY.set(event.clientY - rect.top);
      }
      setHovered(true);
      onMouseEnter?.();
    },
    [mouseX, mouseY, onMouseEnter, reduced],
  );

  const handleMouseLeave = useCallback(() => {
    setHovered(false);
    onMouseLeave?.();
  }, [onMouseLeave]);

  return (
    <div
      data-testid={dataTestId}
      data-active={active ? 'true' : undefined}
      onMouseMove={handleMouseMove}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onClick={onClick}
      className={cn('gr-sc-spotlight-shell', onClick && 'cursor-pointer', className)}
    >
      {!reduced ? (
        <motion.div
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-200',
            hovered ? 'opacity-100' : 'opacity-0',
          )}
          style={{ background: borderSpotlight }}
        />
      ) : null}

      <div className={cn('gr-sc-spotlight-inner', innerClassName)}>
        {!reduced ? (
          <motion.div
            aria-hidden="true"
            className={cn(
              'pointer-events-none absolute inset-0 -z-10 rounded-[inherit] transition-opacity duration-200',
              hovered ? 'opacity-100' : 'opacity-0',
            )}
            style={{ background: innerSpotlight }}
          />
        ) : null}
        {children}
      </div>

      {beam ? <BorderBeam active={beam} /> : null}
    </div>
  );
}

/* ==================== 4. NumberTicker ==================== */

export interface NumberTickerProps {
  value: number;
  startValue?: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  className?: string;
}

function formatTickerNumber(raw: number, decimals: number): string {
  const safeDecimals = Math.max(0, Math.min(6, Math.floor(decimals)));
  const factor = 10 ** safeDecimals;
  const rounded = Math.round(raw * factor) / factor;
  const normalized = Object.is(rounded, -0) ? 0 : rounded;
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: safeDecimals,
    maximumFractionDigits: safeDecimals,
  }).format(normalized);
}

function isImmediateRenderEnv(): boolean {
  if (typeof window === 'undefined') return true;
  if (typeof IntersectionObserver === 'undefined') return true;
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return true;
  return false;
}

export function NumberTicker({
  value,
  startValue = 0,
  decimals = 0,
  prefix = '',
  suffix = '',
  className,
}: NumberTickerProps) {
  const reduced = useReducedMotion();
  const safeValue = Number.isFinite(value) ? value : 0;
  const safeStart = Number.isFinite(startValue) ? startValue : 0;
  const immediate = Boolean(reduced) || isImmediateRenderEnv();

  const containerRef = useRef<HTMLSpanElement | null>(null);
  const numberRef = useRef<HTMLSpanElement | null>(null);
  const isInView = useInView(containerRef, { once: true, margin: '-24px' });

  const motionValue = useMotionValue(immediate ? safeValue : safeStart);
  const springValue = useSpring(motionValue, {
    stiffness: SHOWCASE_SPRINGS.number.stiffness,
    damping: SHOWCASE_SPRINGS.number.damping,
    mass: SHOWCASE_SPRINGS.number.mass,
  });

  const formattedTarget = useMemo(
    () => formatTickerNumber(safeValue, decimals),
    [safeValue, decimals],
  );

  useEffect(() => {
    if (immediate) {
      if (numberRef.current) {
        numberRef.current.textContent = formattedTarget;
      }
      return;
    }
    if (isInView) {
      motionValue.set(safeValue);
    }
  }, [formattedTarget, immediate, isInView, motionValue, safeValue]);

  useEffect(() => {
    if (immediate) return;
    const unsubscribe = springValue.on('change', (latest) => {
      if (numberRef.current) {
        numberRef.current.textContent = formatTickerNumber(latest, decimals);
      }
    });
    return unsubscribe;
  }, [decimals, immediate, springValue]);

  const initialDisplay = immediate
    ? formattedTarget
    : formatTickerNumber(safeStart, decimals);

  return (
    <span
      ref={containerRef}
      data-value={safeValue}
      aria-label={`${prefix}${formattedTarget}${suffix}`}
      className={cn('inline-flex items-baseline tabular-nums', className)}
    >
      {prefix ? <span>{prefix}</span> : null}
      <span ref={numberRef}>{initialDisplay}</span>
      {suffix ? <span>{suffix}</span> : null}
    </span>
  );
}

/* ==================== 5. TextShimmer ==================== */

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
      <StaticTag className={cn('text-[var(--gr-ink-2)]', className)}>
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

/* ==================== 6. VoiceWaveButton ==================== */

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

const WAVE_BAR_COUNT = 48;
const IDLE_BAR_PROFILE = Array.from({ length: WAVE_BAR_COUNT }, (_, idx) => {
  const centerDist = Math.abs((idx + 0.5) / WAVE_BAR_COUNT - 0.5) * 2;
  const bell = Math.max(0, 1 - centerDist * centerDist);
  const ripple = Math.sin(idx * 0.65) * 0.04;
  return Number((0.14 + bell * 0.14 + ripple).toFixed(3));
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
            const amp = Math.min(1, IDLE_BAR_PROFILE[i] * 2.4);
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
          ? Math.max(0.18, Math.min(1, extLevel))
          : 0.56 + 0.24 * Math.sin(elapsed * 3.1) + 0.14 * Math.cos(elapsed * 5.7);

      for (let i = 0; i < WAVE_BAR_COUNT; i += 1) {
        const el = barRefs.current[i];
        if (!el) continue;
        const norm = (i + 0.5) / WAVE_BAR_COUNT;
        const centerWeight = Math.sin(norm * Math.PI);
        const harmonic =
          0.5 +
          0.28 * Math.sin(elapsed * 6.4 - i * 0.42) +
          0.22 * Math.cos(elapsed * 4.2 + i * 0.71);
        const amplitude = Math.max(
          0.12,
          Math.min(1, 0.14 + centerWeight * harmonic * drive * 0.92),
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
              initial={{ scale: 1, opacity: 0.45 }}
              animate={{ scale: [1, 1.55], opacity: [0.45, 0] }}
              transition={{ duration: 1.8, repeat: Infinity, ease: 'easeOut' }}
            />
            <motion.span
              aria-hidden="true"
              className="gr-sc-voice-pulse-ring"
              initial={{ scale: 1, opacity: 0.45 }}
              animate={{ scale: [1, 1.55], opacity: [0.45, 0] }}
              transition={{
                duration: 1.8,
                delay: 0.6,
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
          className={cn(
            'gr-sc-cta-primary relative z-[1] size-12 rounded-full p-0',
          )}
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
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {label || elapsedLabel ? (
            <div className="flex items-center justify-between gap-2 text-[12px] leading-4">
              {label ? (
                <span className="truncate font-medium text-[var(--gr-ink-1)]">
                  {label}
                </span>
              ) : (
                <span />
              )}
              {elapsedLabel ? (
                <span className="shrink-0 font-mono text-[12px] tabular-nums text-[var(--gr-ink-3)]">
                  {elapsedLabel}
                </span>
              ) : null}
            </div>
          ) : null}

          <div
            aria-hidden="true"
            className="gr-sc-voice-wave-mask flex h-10 w-[238px] max-w-full items-center gap-[2px] overflow-hidden"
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
            <span className="text-[13px] font-medium text-[var(--gr-ink-1)]">
              {label}
            </span>
          ) : null}
          {elapsedLabel ? (
            <span className="font-mono text-[12px] tabular-nums text-[var(--gr-ink-3)]">
              {elapsedLabel}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/* ==================== 7. TechHoodDisclosure ==================== */

export interface TechHoodDisclosureProps {
  title?: string;
  summary?: string;
  children: ReactNode;
  defaultOpen?: boolean;
  className?: string;
}

export function TechHoodDisclosure({
  title = '技术引擎盖细节',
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
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span className="text-[13px] font-medium text-[var(--gr-ink-1)]">
            {title}
          </span>
          {summary ? (
            <span className="hidden truncate text-[12px] text-[var(--gr-ink-3)] sm:inline">
              {summary}
            </span>
          ) : null}
        </span>

        <motion.span
          animate={{ rotate: open ? 180 : 0 }}
          transition={reduced ? REDUCED_FADE : SHOWCASE_SPRINGS.snappy}
          className="inline-flex shrink-0 text-[var(--gr-ink-3)]"
          aria-hidden="true"
        >
          <ChevronDown className="size-4" strokeWidth={1.75} />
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
                    height: { type: 'spring', duration: 0.32, bounce: 0 },
                    opacity: { duration: 0.18, ease: [0.22, 1, 0.36, 1] },
                  }
            }
            className="overflow-hidden"
          >
            <div className="border-t border-[var(--gr-border)] bg-[var(--bg-elevated)]/45 px-4 py-3.5 text-[13px] leading-[1.65] text-[var(--gr-ink-2)]">
              {children}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

/* ==================== 8. InteractiveLoopDiagram ==================== */

export const DEFAULT_LOOP_NODES: LoopNodeItem[] = [
  {
    id: 'goal-capture',
    step: '01',
    title: '目标拆解与意图捕获',
    subtitle: '把模糊想法转成带截止与依赖的结构化行动',
    upstreamTrigger: '来自语音倾倒、日常对话，或「06 记忆进化」写回的个人节奏偏好。',
    nodeDecision: '提炼真实目标归属、里程碑颗粒度与前置依赖，自动过滤模糊空泛描述。',
    downstreamEffect: '输出带耗时预估与约束清单的结构化任务图，交由求解引擎排期。',
    techDetail:
      '语义槽位抽取结合情景记忆检索（Episodic Recall），将口语长句拆分为 15–120 分钟可调度行动单元，并显式标注依赖关系与时间偏好。',
    iconName: 'target',
  },
  {
    id: 'constraint-solver',
    step: '02',
    title: '硬约束排期求解',
    subtitle: '在精力上限与固定承诺间毫秒级算出可行日程',
    upstreamTrigger: '接收新拆解任务图、日历已锁定承诺与每日安全专注上限。',
    nodeDecision: '在绝不破坏已完成记录和依赖顺序的前提下，求解零冲突、不过载的排期。',
    downstreamEffect: '生成可审阅的原子差异方案（Diff Preview）并准备向多端同步。',
    techDetail:
      'CP-SAT 硬约束求解器（P95 < 20ms）联合 DAG 拓扑护栏、MUS 最小冲突核归因与原子版本快照，确保每次排期都可验证、可一键回滚。',
    iconName: 'cpu',
  },
  {
    id: 'realtime-sync',
    step: '03',
    title: '微信与日历实时同步',
    subtitle: '多端即时一致，一句微信消息即可触发安全微调',
    upstreamTrigger: '排期方案确认落库，或用户在微信会话与外部日历中提出突发变更。',
    nodeDecision: '双向同步时间块，并对来自微信及外部工具的变更指令执行权限与护栏校验。',
    downstreamEffect: '桌面工作台、日历视图与微信提醒维持同一份实时真相，不丢不乱。',
    techDetail:
      '幂等事件总线驱动多端状态同步，结合微信会话路由与工具调用沙箱边界，阻断提示词注入或越权覆盖操作。',
    iconName: 'message',
  },
  {
    id: 'telemetry-drift',
    step: '04',
    title: '执行遥测与偏航感知',
    subtitle: '安静捕捉超时、拖延与插单，提前给出微调方案',
    upstreamTrigger: '各端执行完成打卡、专注计时回传以及逾期未启动任务信号。',
    nodeDecision: '对比计划曲线与真实推进速度，识别精力透支苗头与局部偏航风险。',
    downstreamEffect: '在连锁延期发生前触发局部安全重排，并将偏差样本送入夜间复盘。',
    techDetail:
      '实时偏差熵（Drift Entropy）监测配合不可变已完成状态锁，只重排未完成窗口，保障历史里程碑 100% 不受误伤。',
    iconName: 'activity',
  },
  {
    id: 'nightly-review',
    step: '05',
    title: '夜间复盘与方法沉淀',
    subtitle: '无需手写长日记，自动提炼可复用的执行法则',
    upstreamTrigger: '当日执行收尾后，汇聚全部完成轨迹、改期原因与偏航快照。',
    nodeDecision: '剥离偶发外部干扰，把反复出现的效率卡点沉淀为简明个人法则。',
    downstreamEffect: '产出精炼复盘卡与方法卡，写入长期记忆并编排周期巩固节律。',
    techDetail:
      '情景记忆向程序记忆自动提纯，结合偏差归因聚类与 SM-2 间隔复习队列，让有效策略长期保留而非阅后即忘。',
    iconName: 'moon',
  },
  {
    id: 'memory-evolution',
    step: '06',
    title: '记忆进化与次日自校准',
    subtitle: '越用越懂你的节律，自动校准估时与负载上限',
    upstreamTrigger: '来自夜间复盘沉淀的个人法则、近期达成率曲线与专注时段分布。',
    nodeDecision: '动态校准不同任务类型的估时系数、黄金精力时段与每日负载红线。',
    downstreamEffect: '将更新后的个人执行画像回灌至「01 目标拆解」，开启下一轮闭环进化。',
    techDetail:
      '在线贝叶斯估时校准更新个人数字孪生参数，将历史误差自动转化为次日排期先验约束，实现闭环自进化。',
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

  if (Math.abs(dx) >= Math.abs(dy)) {
    const goingRight = dx >= 0;
    sx = goingRight ? fromRect.left + fromRect.width : fromRect.left;
    sy = fcy;
    ex = goingRight ? toRect.left : toRect.left + toRect.width;
    ey = tcy;
    const arch = goingRight ? -10 : 10;
    cx = (sx + ex) / 2;
    cy = (sy + ey) / 2 + arch;
  } else {
    const goingDown = dy >= 0;
    sx = fcx;
    sy = goingDown ? fromRect.top + fromRect.height : fromRect.top;
    ex = tcx;
    ey = goingDown ? toRect.top : toRect.top + toRect.height;
    const arch = goingDown ? 10 : -10;
    cx = (sx + ex) / 2 + arch;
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
  const [hasInteracted, setHasInteracted] = useState(false);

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
      setHasInteracted(true);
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
      className={cn('flex flex-col gap-5', className)}
    >
      {/* Diagram Stage: 2x3 Clockwise Ring + SVG Curved Connections */}
      <div
        ref={gridRef}
        onMouseLeave={() => setHoveredId(null)}
        className="relative grid grid-cols-1 items-stretch gap-5 sm:grid-cols-2 lg:auto-rows-fr lg:grid-cols-3 lg:gap-7"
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
                      <stop offset="0%" stopColor="var(--gr-sc-loop-beam-mid)" stopOpacity="0.4" />
                      <stop offset="100%" stopColor="var(--gr-sc-loop-beam-head)" stopOpacity="0.85" />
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
                      duration: isDirectCausal ? 1.6 : 2.8,
                      delay: isDirectCausal ? 0 : edge.fromIndex * 0.35,
                    }}
                  >
                    <stop offset="0%" stopColor="var(--gr-sc-loop-beam-head)" stopOpacity="0" />
                    <stop offset="40%" stopColor="var(--gr-sc-loop-beam-mid)" stopOpacity="0.6" />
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
                    strokeWidth={isDirectCausal ? 2 : 1.35}
                    strokeLinecap="round"
                    opacity={isDirectCausal ? 0.95 : 0.48}
                  />
                  <circle
                    cx={edge.ex}
                    cy={edge.ey}
                    r={isDirectCausal ? 3 : 2}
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
          const isActive = index === activeIndex;
          const isUpstream = index === upstreamIndex;
          const isDownstream = index === downstreamIndex;
          const isDimmed =
            hasInteracted && !isActive && !isUpstream && !isDownstream;

          const roleHint = isActive
            ? '当前焦点'
            : isUpstream
              ? '上游输入'
              : isDownstream
                ? '下游流向'
                : null;

          const gridPosClass =
            CLOCKWISE_GRID_POSITIONS[index] ?? undefined;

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
              data-dimmed={isDimmed ? 'true' : 'false'}
              onFocus={() => {
                setHasInteracted(true);
                setHoveredId(node.id);
              }}
              onBlur={() => setHoveredId(null)}
              onKeyDown={(event) => handleCardKeyDown(event, node)}
              className={cn(
                'gr-sc-loop-node-wrap relative z-[1] h-full rounded-[16px] outline-none focus-visible:ring-2 focus-visible:ring-[var(--gr-ink-1)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)]',
                gridPosClass,
              )}
            >
              <SpotlightCard
                active={isActive}
                beam={isActive}
                onMouseEnter={() => {
                  setHasInteracted(true);
                  setHoveredId(node.id);
                }}
                onClick={() => handleSelect(node)}
                className="h-full"
                innerClassName="flex h-full flex-col gap-3 p-5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="gr-sc-loop-step-badge"
                      data-active={isActive ? 'true' : 'false'}
                    >
                      {node.step}
                    </span>
                    <Icon
                      className={cn(
                        'size-4 shrink-0 transition-colors duration-150',
                        isActive
                          ? 'text-[var(--gr-ink-1)]'
                          : 'text-[var(--gr-ink-2)]',
                      )}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </div>

                  {roleHint ? (
                    <span
                      className={cn(
                        'text-[11px] font-medium transition-colors duration-150',
                        isActive
                          ? 'text-[var(--gr-ink-1)]'
                          : 'text-[var(--gr-ink-3)]',
                      )}
                    >
                      {roleHint}
                    </span>
                  ) : null}
                </div>

                <div className="flex flex-col gap-1">
                  <h3 className="text-[15px] font-medium leading-[1.35] tracking-[-0.01em] text-[var(--gr-ink-1)]">
                    {node.title}
                  </h3>
                  <p className="text-[13px] leading-[1.55] text-[var(--gr-ink-2)]">
                    {node.subtitle}
                  </p>
                </div>
              </SpotlightCard>
            </div>
          );
        })}
      </div>

      {/* Dynamic Causal Strip: Upstream -> Current Decision -> Downstream */}
      <div
        data-testid="loop-causal-panel"
        className="rounded-[16px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-5 shadow-[var(--gr-specular-top)]"
      >
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gr-border)] pb-3">
          <div className="flex items-center gap-2">
            <span className="gr-sc-loop-step-badge" data-active="true">
              {activeNode.step}
            </span>
            <span className="text-[14px] font-medium text-[var(--gr-ink-1)]">
              {activeNode.title}
            </span>
          </div>
          <span className="font-mono text-[12px] tabular-nums text-[var(--gr-ink-3)]">
            {upstreamNode.step} → {activeNode.step} → {downstreamNode.step}
          </span>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={activeNode.id}
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
            transition={reduced ? REDUCED_FADE : SHOWCASE_SPRINGS.snappy}
            className="grid grid-cols-1 gap-3.5 md:grid-cols-3"
          >
            <div className="flex flex-col gap-1.5 rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-elevated)]/45 p-3.5">
              <div className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--gr-ink-2)]">
                <CornerDownRight
                  className="size-4 shrink-0 text-[var(--gr-ink-3)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>上游触发</span>
                <span className="ml-auto font-mono text-[11px] tabular-nums text-[var(--gr-ink-3)]">
                  来自 {upstreamNode.step}
                </span>
              </div>
              <p className="text-[13px] leading-[1.6] text-[var(--gr-ink-2)]">
                {activeNode.upstreamTrigger}
              </p>
            </div>

            <div className="flex flex-col gap-1.5 rounded-[12px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)]/85 p-3.5 shadow-[var(--gr-specular-top)]">
              <div className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--gr-ink-1)]">
                <Cpu
                  className="size-4 shrink-0 text-[var(--gr-ink-1)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>本环决策</span>
                <span className="ml-auto font-mono text-[11px] tabular-nums text-[var(--gr-ink-2)]">
                  当前 {activeNode.step}
                </span>
              </div>
              <p className="text-[13px] leading-[1.6] text-[var(--gr-ink-1)]">
                {activeNode.nodeDecision}
              </p>
            </div>

            <div className="flex flex-col gap-1.5 rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-elevated)]/45 p-3.5">
              <div className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--gr-ink-2)]">
                <ArrowRight
                  className="size-4 shrink-0 text-[var(--gr-ink-3)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>下游反馈</span>
                <span className="ml-auto font-mono text-[11px] tabular-nums text-[var(--gr-ink-3)]">
                  流向 {downstreamNode.step}
                </span>
              </div>
              <p className="text-[13px] leading-[1.6] text-[var(--gr-ink-2)]">
                {activeNode.downstreamEffect}
              </p>
            </div>
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Technical Under-the-Hood Disclosure */}
      <TechHoodDisclosure
        title="技术引擎盖细节"
        summary={`${activeNode.step} ${activeNode.title}`}
      >
        <p className="text-[13px] leading-[1.65] text-[var(--gr-ink-2)]">
          {activeNode.techDetail}
        </p>
      </TechHoodDisclosure>
    </div>
  );
}

/* ==================== 9. Aggregate Export ==================== */

export const ShowcasePrimitives = {
  SHOWCASE_SPRINGS,
  SpotlightCard,
  BorderBeam,
  NumberTicker,
  TextShimmer,
  VoiceWaveButton,
  InteractiveLoopDiagram,
  TechHoodDisclosure,
} as const;
