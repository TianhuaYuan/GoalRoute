import { useId, useState, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  CalendarRange,
  Check,
  Compass,
  Database,
  FlaskConical,
  History,
  Layers,
  Loader2,
  MessageSquare,
  Mic,
  Moon,
  Plug,
  RefreshCw,
  ShieldCheck,
  Workflow,
  Zap,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  BorderBeam,
  InteractiveLoopDiagram,
  NumberTicker,
  SHOWCASE_SPRINGS,
  SpotlightCard,
  TechHoodDisclosure,
  TextShimmer,
} from './ShowcasePrimitives';
import {
  ExternalAgentBridgePreview,
  NightlyReviewPreview,
  ScheduleSandboxPreview,
  WechatLoopPreview,
} from './ShowcaseMicroPreviews';

export interface ShowcaseLandingPageProps {
  onEnterWorkspace?: () => void;
  onOpenLab?: () => void;
  onLoadDemoData?: () => void | Promise<void>;
  onOpenVoiceCapture?: () => void;
  className?: string;
}

type DemoLoadState = 'idle' | 'loading' | 'loaded';

interface CapabilityCardMeta {
  id: string;
  title: string;
  summary: string;
  metricNote: string;
  icon: typeof CalendarRange;
  renderPreview: () => ReactNode;
}

const CAPABILITY_CARDS: CapabilityCardMeta[] = [
  {
    id: 'schedule-sandbox',
    title: '硬约束排期沙盘',
    summary: '自动识别工时过载与时间碰撞，一键把失控排期压回可持续负载红线。',
    metricNote: '单日重排中位 14ms',
    icon: CalendarRange,
    renderPreview: () => <ScheduleSandboxPreview />,
  },
  {
    id: 'wechat-loop',
    title: '微信双向实时闭环',
    summary: '微信里随口发一句计划变动，系统自动解析重排并回传带差异说明的确认回执。',
    metricNote: '4 端状态实时一致',
    icon: MessageSquare,
    renderPreview: () => <WechatLoopPreview />,
  },
  {
    id: 'nightly-review',
    title: '夜间复盘与方法沉淀',
    summary: '每晚从执行偏差中提炼个人可复用规则，接入记忆复习节律持续反哺次日排期。',
    metricNote: '策略召回留存 94%',
    icon: Moon,
    renderPreview: () => <NightlyReviewPreview />,
  },
  {
    id: 'external-ai',
    title: '外部 AI 协议接入',
    summary: '开放工具协议对接外部客户端，所有写入先经权限作用域与硬护栏审校再落盘。',
    metricNote: '越权指令零穿透',
    icon: Plug,
    renderPreview: () => <ExternalAgentBridgePreview />,
  },
];

const HERO_METRICS = [
  {
    id: 'guardrails',
    value: 6,
    suffix: '/6',
    label: '硬护栏零击穿',
    detail: '过载、误删与注入全拦截',
    icon: ShieldCheck,
  },
  {
    id: 'latency',
    value: 18,
    suffix: 'ms',
    label: '冲突重排求解',
    detail: '单日约束重排中位耗时',
    icon: Zap,
  },
  {
    id: 'channels',
    value: 4,
    suffix: ' 端',
    label: '实时闭环同步',
    detail: '网页、日历、微信与外部 AI',
    icon: RefreshCw,
  },
  {
    id: 'rollback',
    value: 100,
    suffix: '%',
    label: '原子快照可回滚',
    detail: '每次写入可审校与撤销',
    icon: History,
  },
] as const;

const TECH_HOOD_SPECS = [
  {
    label: '约束求解延迟',
    value: 'P50 18ms / P95 34ms',
    detail: '基于 CP-SAT 硬约束求解与 MUS 冲突核定位，40 项单日任务冲突在毫秒级收敛。',
  },
  {
    label: '六项硬护栏拦截率',
    value: '6/6 (100%)',
    detail: '覆盖每日精力上限、已完成状态不可变锁、提示词隔离边界、DAG 拓扑、承诺窗与写入鉴权。',
  },
  {
    label: '记忆与方法召回',
    value: '94.2% 命中',
    detail: '夜间复盘提炼出的个人执行法则写入遗忘曲线复习队列，次日排期自动按场景召回。',
  },
  {
    label: '快照与多端一致性',
    value: '100% 幂等回滚',
    detail: '任意排期修改在写前生成 Before/After 原子差异快照，支持一键无损恢复至历史版本。',
  },
] as const;

export function ShowcaseLandingPage({
  onEnterWorkspace,
  onOpenLab,
  onLoadDemoData,
  onOpenVoiceCapture,
  className,
}: ShowcaseLandingPageProps) {
  const [demoState, setDemoState] = useState<DemoLoadState>('idle');
  const [hoveredCardId, setHoveredCardId] = useState<string | null>(null);
  const reducedMotion = useReducedMotion();
  const patternId = useId();
  const beamBlurId = useId();

  const handleLoadDemo = async () => {
    if (demoState === 'loading') return;
    if (!onLoadDemoData) {
      setDemoState('loaded');
      return;
    }
    try {
      setDemoState('loading');
      await onLoadDemoData();
      setDemoState('loaded');
    } catch {
      setDemoState('idle');
    }
  };

  const enterInitial = reducedMotion ? false : { opacity: 0, y: 12 };
  const enterAnimate = { opacity: 1, y: 0 };

  return (
    <div
      data-testid="showcase-landing-page"
      className={cn(
        'gr-sc-root relative w-full overflow-x-clip',
        className,
      )}
    >
      {/* ================================================================
       * SECTION 1: Cinema-Grade 1280x800 Hero
       * ================================================================ */}
      <section className="relative flex min-h-[min(740px,calc(100vh-56px))] flex-col justify-center overflow-hidden">
        {/* Atmospheric Layer: Restrained 35-deg Oblique Beam + Top Dome Glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[660px] overflow-hidden"
        >
          {/* Dual-Mode Calibrated Top Dome Whisper (showcase.css .gr-sc-hero-beam) */}
          <div className="gr-sc-hero-beam h-full w-full" />

          {/* 35-deg Oblique Gaussian Light Beam (Calibrated for Dark & Light) */}
          <svg
            viewBox="0 0 1440 640"
            fill="none"
            preserveAspectRatio="xMidYMin slice"
            className="absolute inset-x-0 top-0 h-[560px] w-full"
          >
            <defs>
              <filter
                id={beamBlurId}
                x="-20%"
                y="-30%"
                width="140%"
                height="160%"
                colorInterpolationFilters="sRGB"
              >
                <feGaussianBlur stdDeviation="110" />
              </filter>
            </defs>
            <g filter={`url(#${beamBlurId})`}>
              <ellipse
                cx="460"
                cy="42"
                rx="410"
                ry="112"
                transform="rotate(-35 460 42)"
                fill="var(--gr-sc-spot-border-mid)"
                opacity="0.95"
              />
              <ellipse
                cx="980"
                cy="24"
                rx="320"
                ry="88"
                transform="rotate(35 980 24)"
                fill="var(--gr-sc-spot-fill)"
                opacity="0.75"
              />
            </g>
          </svg>

          {/* Fading Micro-Dot & Fine-Grid Pattern Mask (Seamless Fade into --bg-canvas) */}
          <svg
            className="absolute inset-0 h-full w-full"
            style={{
              maskImage:
                'radial-gradient(ellipse 72% 58% at 50% 24%, #000 18%, transparent 78%)',
              WebkitMaskImage:
                'radial-gradient(ellipse 72% 58% at 50% 24%, #000 18%, transparent 78%)',
            }}
          >
            <defs>
              <pattern
                id={patternId}
                width="32"
                height="32"
                patternUnits="userSpaceOnUse"
              >
                <path
                  d="M 32 0 L 0 0 0 32"
                  fill="none"
                  stroke="var(--gr-sc-grid-line)"
                  strokeWidth="0.75"
                />
                <circle cx="0" cy="0" r="1" fill="var(--gr-sc-grid-dot)" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill={`url(#${patternId})`} />
          </svg>
        </div>

        {/* Hero Foreground Container (1280x800 Calibrated Spacing) */}
        <div className="relative z-10 mx-auto flex w-full max-w-[960px] flex-col items-center px-6 pt-14 pb-10 text-center sm:pt-16 sm:pb-12">
          {/* Restrained Single Monochrome Status Capsule */}
          <motion.div
            initial={enterInitial}
            animate={enterAnimate}
            transition={{ ...SHOWCASE_SPRINGS.smooth, delay: 0 }}
            className="inline-flex h-7 items-center gap-2 rounded-full border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] px-3 shadow-[var(--gr-specular-top)] backdrop-blur-md"
          >
            <Compass
              className="size-4 shrink-0 text-[var(--gr-ink-2)]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <TextShimmer className="text-xs font-medium tracking-[-0.01em]">
              个人执行控制引擎 · 排期求解与复盘闭环
            </TextShimmer>
          </motion.div>

          {/* Razor-Sharp Monumental Headline */}
          <motion.h1
            initial={enterInitial}
            animate={enterAnimate}
            transition={{ ...SHOWCASE_SPRINGS.smooth, delay: 0.05 }}
            className={cn(
              'gr-sc-hero-title mt-5 font-semibold tracking-[-0.032em]',
              'text-[clamp(40px,4.4vw,56px)] leading-[1.12]',
            )}
          >
            不只是待办，你的个人执行副脑
          </motion.h1>

          {/* Single-Sentence Value Proposition */}
          <motion.p
            initial={enterInitial}
            animate={enterAnimate}
            transition={{ ...SHOWCASE_SPRINGS.smooth, delay: 0.1 }}
            className="mt-5 max-w-[590px] text-[15.5px] leading-[1.68] text-[var(--gr-ink-2)] sm:text-[16px]"
          >
            把模糊的长期目标转化为可落地的每日排期；当突发变动打乱节奏时，在硬护栏内实时重排，并在每晚复盘中持续沉淀你的专属执行方法。
          </motion.p>

          {/* Primary & Secondary Action Controls */}
          <motion.div
            initial={enterInitial}
            animate={enterAnimate}
            transition={{ ...SHOWCASE_SPRINGS.smooth, delay: 0.15 }}
            className="mt-7 flex flex-wrap items-center justify-center gap-3"
          >
            <button
              type="button"
              onClick={onEnterWorkspace}
              className="gr-sc-cta-primary group h-11 rounded-[11px] px-5 text-[14px]"
            >
              <span>进入工作台</span>
              <ArrowRight
                className="size-4 transition-transform duration-150 group-hover:translate-x-0.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              onClick={onOpenLab}
              className="gr-sc-cta-ghost h-11 rounded-[11px] px-5 text-[14px] backdrop-blur-md"
            >
              <FlaskConical
                className="size-4 text-[var(--gr-ink-2)]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>观看正反对比实验</span>
            </button>
          </motion.div>

          {/* Quiet Utility Controls: Demo Seed + Voice Capture */}
          <motion.div
            initial={enterInitial}
            animate={enterAnimate}
            transition={{ ...SHOWCASE_SPRINGS.smooth, delay: 0.19 }}
            className="mt-3.5 flex flex-wrap items-center justify-center gap-2"
          >
            <button
              type="button"
              onClick={handleLoadDemo}
              disabled={demoState === 'loading'}
              aria-live="polite"
              className={cn(
                'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[9px] border border-[var(--gr-border)] bg-transparent px-3 text-xs font-medium text-[var(--gr-ink-2)] transition-all duration-150',
                'hover:border-[var(--gr-border-strong)] hover:bg-[var(--bg-surface)] hover:text-[var(--gr-ink-1)]',
                'disabled:cursor-wait disabled:opacity-75',
              )}
              style={
                demoState === 'loaded'
                  ? {
                      borderColor: 'var(--gr-sc-pass-border)',
                      backgroundColor: 'var(--gr-sc-pass-wash)',
                      color: 'var(--gr-ink-1)',
                    }
                  : undefined
              }
            >
              {demoState === 'loading' ? (
                <Loader2 className="size-4 animate-spin text-[var(--gr-ink-2)]" strokeWidth={1.75} aria-hidden="true" />
              ) : demoState === 'loaded' ? (
                <Check
                  className="size-4"
                  style={{ color: 'var(--gr-sc-pass-ink)' }}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              ) : (
                <Database className="size-4 text-[var(--gr-ink-3)]" strokeWidth={1.75} aria-hidden="true" />
              )}
              <span>
                {demoState === 'loading'
                  ? '正在装填演示数据…'
                  : demoState === 'loaded'
                    ? '演示数据已装填'
                    : '一键装填演示数据'}
              </span>
            </button>

            <span
              className="hidden h-3.5 w-px bg-[var(--gr-border-strong)] sm:inline-block"
              aria-hidden="true"
            />

            <button
              type="button"
              onClick={onOpenVoiceCapture}
              className={cn(
                'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[9px] border border-[var(--gr-border)] bg-transparent px-3 text-xs font-medium text-[var(--gr-ink-2)] transition-all duration-150',
                'hover:border-[var(--gr-border-strong)] hover:bg-[var(--bg-surface)] hover:text-[var(--gr-ink-1)]',
              )}
            >
              <Mic className="size-4 text-[var(--gr-ink-3)]" strokeWidth={1.75} aria-hidden="true" />
              <span>语音倾倒灵感</span>
            </button>
          </motion.div>

          {/* Hero Bottom: 4-Metric Measured Band + Collapsible Tech Hood (Fits Inside 1280x800) */}
          <motion.div
            initial={enterInitial}
            animate={enterAnimate}
            transition={{ ...SHOWCASE_SPRINGS.smooth, delay: 0.24 }}
            className="mt-9 w-full text-left"
          >
            <div className="relative overflow-hidden rounded-[16px] border border-[var(--gr-border)] bg-[var(--bg-surface)] shadow-[var(--gr-specular-top)] backdrop-blur-md">
              <BorderBeam size={140} duration={8} active={hoveredCardId === null} />
              <div className="grid grid-cols-2 divide-x divide-y divide-[var(--gr-border)] md:grid-cols-4 md:divide-y-0">
                {HERO_METRICS.map((metric) => {
                  const Icon = metric.icon;
                  return (
                    <div
                      key={metric.id}
                      className="flex flex-col gap-1 px-4 py-3.5 sm:px-5 sm:py-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[22px] font-semibold tracking-[-0.03em] text-[var(--gr-ink-1)] tabular-nums sm:text-[24px]">
                          <NumberTicker
                            value={metric.value}
                            suffix={metric.suffix}
                          />
                        </span>
                        <Icon
                          className="size-4 shrink-0 text-[var(--gr-ink-3)]"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      </div>
                      <div className="text-[13px] font-medium text-[var(--gr-ink-1)]">
                        {metric.label}
                      </div>
                      <div className="text-[11.5px] leading-snug text-[var(--gr-ink-3)]">
                        {metric.detail}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Collapsible Technical Under-the-Hood Disclosure */}
            <div className="mt-3.5">
              <TechHoodDisclosure
                title="技术引擎盖细节"
                summary="求解耗时、护栏拦截率、记忆召回与快照一致性实测口径"
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {TECH_HOOD_SPECS.map((spec) => (
                    <div
                      key={spec.label}
                      className="rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-canvas)] p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-[var(--gr-ink-1)]">
                          {spec.label}
                        </span>
                        <span className="font-mono text-[11.5px] font-medium text-[var(--gr-ink-2)] tabular-nums">
                          {spec.value}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-[var(--gr-ink-3)]">
                        {spec.detail}
                      </p>
                    </div>
                  ))}
                </div>
              </TechHoodDisclosure>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Hairline Section Divider */}
      <div
        aria-hidden="true"
        className="mx-auto h-px max-w-[1080px] bg-gradient-to-r from-transparent via-[var(--gr-border-strong)] to-transparent"
      />

      {/* ================================================================
       * SECTION 2: Six-Ring Interactive Causal Loop
       * ================================================================ */}
      <section className="mx-auto w-full max-w-[1080px] px-6 py-16 sm:py-20">
        <div className="mb-8 flex flex-col gap-2 sm:mb-10">
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--gr-ink-3)]">
            <Workflow className="size-4" strokeWidth={1.75} aria-hidden="true" />
            <span>系统闭环架构</span>
          </div>
          <h2 className="text-[26px] font-semibold tracking-[-0.026em] text-[var(--gr-ink-1)] sm:text-[30px]">
            六环活体闭环：从目标意图到次日自校准
          </h2>
          <p className="max-w-[640px] text-[14.5px] leading-relaxed text-[var(--gr-ink-2)]">
            悬停或点击任意环节，实时查看上游触发信号、当前控制决策与下游反馈去向。
          </p>
        </div>

        <InteractiveLoopDiagram />
      </section>

      {/* Hairline Section Divider */}
      <div
        aria-hidden="true"
        className="mx-auto h-px max-w-[1080px] bg-gradient-to-r from-transparent via-[var(--gr-border-strong)] to-transparent"
      />

      {/* ================================================================
       * SECTION 3: 2x2 Interactive Spotlight Capability Cards
       * ================================================================ */}
      <section className="mx-auto w-full max-w-[1080px] px-6 py-16 sm:py-20">
        <div className="mb-8 flex flex-col gap-2 sm:mb-10">
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--gr-ink-3)]">
            <Layers className="size-4" strokeWidth={1.75} aria-hidden="true" />
            <span>核心能力实景预览</span>
          </div>
          <h2 className="text-[26px] font-semibold tracking-[-0.026em] text-[var(--gr-ink-1)] sm:text-[30px]">
            四项关键体验，无需跳转即可亲手试推
          </h2>
          <p className="max-w-[640px] text-[14.5px] leading-relaxed text-[var(--gr-ink-2)]">
            每张卡片内置真实可交互微沙盘——切换状态、触发审校，直接感受控制引擎如何守住你的每日执行节奏。
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {CAPABILITY_CARDS.map((card) => {
            const Icon = card.icon;
            const isHovered = hoveredCardId === card.id;
            return (
              <SpotlightCard
                key={card.id}
                data-testid={`capability-card-${card.id}`}
                active={isHovered}
                beam={isHovered}
                onMouseEnter={() => setHoveredCardId(card.id)}
                onMouseLeave={() =>
                  setHoveredCardId((prev) => (prev === card.id ? null : prev))
                }
                className="h-full"
                innerClassName="flex h-full flex-col justify-between gap-5 p-5 sm:p-6"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="inline-flex items-center gap-2">
                      <span className="inline-flex size-8 items-center justify-center rounded-[9px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] text-[var(--gr-ink-1)] shadow-[var(--gr-specular-top)]">
                        <Icon className="size-4" strokeWidth={1.75} aria-hidden="true" />
                      </span>
                      <h3 className="text-[16.5px] font-semibold tracking-[-0.018em] text-[var(--gr-ink-1)]">
                        {card.title}
                      </h3>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-[var(--gr-ink-3)] tabular-nums">
                      {card.metricNote}
                    </span>
                  </div>
                  <p className="text-[13.5px] leading-relaxed text-[var(--gr-ink-2)]">
                    {card.summary}
                  </p>
                </div>

                <div className="mt-auto">{card.renderPreview()}</div>
              </SpotlightCard>
            );
          })}
        </div>

        {/* Quiet Footer Action Bar */}
        <div className="mt-12 flex flex-col items-start justify-between gap-4 rounded-[16px] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-6 py-5 shadow-[var(--gr-specular-top)] sm:flex-row sm:items-center">
          <div className="space-y-1">
            <div className="text-[15px] font-medium text-[var(--gr-ink-1)]">
              准备好亲眼验证控制引擎与普通对话模型的边界了吗？
            </div>
            <div className="text-xs text-[var(--gr-ink-3)]">
              一键跑完 6 项压力对比实验，或直接带着演示数据开启今日执行流。
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onOpenLab}
              className="gr-sc-cta-ghost h-9 rounded-[10px] px-3.5 text-xs"
            >
              <FlaskConical className="size-4 text-[var(--gr-ink-2)]" strokeWidth={1.75} aria-hidden="true" />
              <span>运行对比实验室</span>
            </button>
            <button
              type="button"
              onClick={onEnterWorkspace}
              className="gr-sc-cta-primary group h-9 rounded-[10px] px-4 text-xs"
            >
              <span>立即开启今日排期</span>
              <ArrowRight
                className="size-4 transition-transform duration-150 group-hover:translate-x-0.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
