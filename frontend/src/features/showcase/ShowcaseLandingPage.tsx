import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  Database,
  FlaskConical,
  History,
  Loader2,
  Mic,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sun,
  Workflow,
  Zap,
} from 'lucide-react';
import { GoalRouteLogo } from '@/components/brand';
import { NumberTicker } from '@/components/craft';
import { cn } from '@/lib/utils';
import { useThemeMode } from '../../theme';
import {
  InteractiveLoopDiagram,
  TechHoodDisclosure,
} from './ShowcasePrimitives';
import { HeroProductStage } from './ShowcaseMicroPreviews';
import type { ShowcaseThemeMode } from './types';

export interface ShowcaseLandingPageProps {
  onEnterWorkspace?: () => void;
  onOpenLab?: () => void;
  onLoadDemoData?: () => void | Promise<void>;
  onOpenVoiceCapture?: () => void;
  className?: string;
}

type DemoLoadState = 'idle' | 'loading' | 'loaded';

function readDocumentThemeMode(): ShowcaseThemeMode {
  if (typeof document === 'undefined') return 'dark';
  const root = document.documentElement;
  if (root.dataset.theme === 'light') return 'light';
  if (root.dataset.theme === 'dark') return 'dark';
  if (root.classList.contains('light') && !root.classList.contains('dark')) return 'light';
  return 'dark';
}

function applyDocumentThemeMode(next: ShowcaseThemeMode) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = next;
  root.classList.toggle('dark', next === 'dark');
  root.classList.toggle('light', next === 'light');
  root.style.colorScheme = next;
}

const NAV_ANCHORS = [
  { id: 'showcase-stage', label: '产品舞台' },
  { id: 'showcase-loop', label: '六环能力' },
  { id: 'showcase-comparison', label: '对比实验' },
] as const;

const HERO_METRICS = [
  {
    id: 'no-overload',
    value: 0,
    suffix: '%',
    title: '绝不过载排期',
    detail: '严守专注红线，超载归零',
    icon: ShieldCheck,
    tone: 'emerald' as const,
  },
  {
    id: 'instant-reschedule',
    value: 18,
    suffix: 'ms',
    title: '18ms 瞬时重排',
    detail: '6 项高压冲突均 ≤ 18ms',
    icon: Zap,
    tone: 'amber' as const,
  },
  {
    id: 'instant-undo',
    value: 100,
    suffix: '%',
    title: '随时一键撤销',
    detail: '改前自动留底，一键复原',
    icon: History,
    tone: 'indigo' as const,
  },
  {
    id: 'all-device-sync',
    value: 5,
    suffix: ' 端',
    title: '全端实时同步',
    detail: '网页、日历与微信即时联动',
    icon: RefreshCw,
    tone: 'blue' as const,
  },
] as const;

const TECH_HOOD_SPECS = [
  {
    label: '单次冲突重排耗时',
    value: '实测均 ≤ 18ms',
    detail: '基于 CP-SAT 线性容量与时间窗约束求解，6 项高压场景单次求解耗时分布在 8–18ms。',
  },
  {
    label: '六项保护规则通过率',
    value: '6/6 (100%)',
    detail: '覆盖每日专注上限、已完成只读保护、高危写入确认、先后依赖顺序、固定日程绕行与一键撤回。',
  },
  {
    label: '复盘规则留存与召回',
    value: '94% 命中率',
    detail: '每晚从真实执行偏差中提炼个人习惯规则，进入间隔重复队列并在次日自动生效。',
  },
  {
    label: '多端变更一致性',
    value: '100% 幂等可撤回',
    detail: '网页、日历、B站课程拆解、微信拍板与外部助手统一走写前留底预览与版本回退机制。',
  },
] as const;

export function ShowcaseLandingPage({
  onEnterWorkspace,
  onOpenLab,
  onLoadDemoData,
  onOpenVoiceCapture,
  className,
}: ShowcaseLandingPageProps) {
  const themeCtx = useThemeMode();
  const [themeMode, setThemeMode] = useState<ShowcaseThemeMode>(readDocumentThemeMode);
  const [demoState, setDemoState] = useState<DemoLoadState>('idle');

  // 双向同步 ThemeModeProvider 与 document.documentElement（无 Provider 时亦生效）
  useEffect(() => {
    setThemeMode(readDocumentThemeMode());
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const observer = new MutationObserver(() => {
      setThemeMode(readDocumentThemeMode());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'class'],
    });
    return () => observer.disconnect();
  }, [themeCtx.mode]);

  const handleToggleTheme = useCallback(() => {
    const current = readDocumentThemeMode();
    const next: ShowcaseThemeMode = current === 'dark' ? 'light' : 'dark';
    themeCtx.toggle();
    applyDocumentThemeMode(next);
    setThemeMode(next);
  }, [themeCtx]);

  const handleAnchorClick = useCallback((sectionId: string) => {
    if (typeof document === 'undefined') return;
    const el = document.getElementById(sectionId);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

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

  const isDark = themeMode === 'dark';

  return (
    <div
      data-testid="showcase-landing-page"
      className={cn('gr-sc-root relative min-h-screen w-full overflow-x-clip', className)}
    >
      {/* ================================================================
       * FLOATING FROSTED BRAND NAVBAR (Raycast Paradigm + Seamless Top Mask)
       * ================================================================ */}
      <div className="gr-sc-nav-sticky-wrap w-full">
        <div className="mx-auto w-full max-w-[1180px] px-4">
          <header
            aria-label="产品全览导航栏"
            className="gr-sc-nav-glass flex h-[56px] items-center justify-between gap-3 rounded-[14px] px-4"
          >
            <a
              href="#showcase-stage"
              onClick={(e) => {
                e.preventDefault();
                handleAnchorClick('showcase-stage');
              }}
              className="inline-flex shrink-0 items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gr-accent)]"
            >
              <GoalRouteLogo variant="lockup" size={28} />
            </a>

            <nav
              aria-label="页面快速锚点"
              className="hidden items-center gap-1 md:flex"
            >
              {NAV_ANCHORS.map((anchor) => (
                <a
                  key={anchor.id}
                  href={`#${anchor.id}`}
                  onClick={(e) => {
                    e.preventDefault();
                    handleAnchorClick(anchor.id);
                  }}
                  className="rounded-[8px] px-3 py-1.5 text-[14px] font-medium text-[var(--gr-ink-2)] transition-colors hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-ink-1)]"
                >
                  {anchor.label}
                </a>
              ))}
            </nav>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={handleToggleTheme}
                aria-label={isDark ? '切换为浅色主题' : '切换为深色主题'}
                data-testid="showcase-theme-toggle"
                className="gr-sc-cta-ghost h-9 rounded-[9px] px-3 text-[13.5px]"
              >
                {isDark ? (
                  <Sun className="size-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
                ) : (
                  <Moon className="size-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
                )}
                <span>{isDark ? '浅色' : '深色'}</span>
              </button>

              <button
                type="button"
                onClick={onEnterWorkspace}
                className="gr-sc-cta-ghost hidden h-9 rounded-[9px] px-3.5 text-[13.5px] sm:inline-flex"
              >
                <span>登录</span>
              </button>

              <button
                type="button"
                onClick={onEnterWorkspace}
                data-testid="nav-enter-workspace"
                className="gr-sc-cta-primary h-9 rounded-[9px] px-3.5 text-[13.5px]"
              >
                <span>进入工作台</span>
              </button>
            </div>
          </header>
        </div>
      </div>

      {/* ================================================================
       * SECTION 1: Instant-Bright 0.5s Hero + Dual-Layer 5-Scene Product Stage
       * ================================================================ */}
      <section className="relative overflow-hidden">
        {/* Restrained Warm Amber & Indigo Silk Horizon Glow + Feathered Micro-Dots */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[620px] overflow-hidden"
        >
          <div className="gr-sc-hero-beam h-full w-full" />
          <div className="gr-sc-hero-dots absolute inset-0 h-full w-full" />
        </div>

        <div className="relative z-10 mx-auto flex w-full max-w-[1140px] flex-col items-center px-4 pt-10 pb-10 text-center sm:px-6 sm:pt-11 sm:pb-12">
          {/* Monumental High-Contrast H1: Immediate opacity: 1 (Zero Dim First-Paint) */}
          <h1 className="gr-sc-hero-title max-w-[920px] text-[clamp(36px,4.2vw,54px)] font-semibold leading-[1.12] tracking-[-0.03em]">
            不只是待办，<span className="gr-sc-hero-accent">你的个人执行副脑</span>
          </h1>

          {/* Clear 16px Human Value Proposition */}
          <p className="mt-4 max-w-[640px] text-[16px] leading-[1.65] text-[var(--gr-ink-2)]">
            把模糊的长期目标与日程焦虑，拆解为今天笃定的第一步；突发变动 18ms 内稳妥重排，每晚把经验沉淀成越用越顺手的个人节奏。
          </p>

          {/* Action Row: Primary CTA + 2 Secondary Controls + Quiet Demo Seed Link */}
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={onEnterWorkspace}
              data-testid="hero-enter-workspace"
              className="gr-sc-cta-primary group h-11 rounded-[10px] px-5 text-[14.5px]"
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
              data-testid="hero-open-lab"
              className="gr-sc-cta-ghost h-11 rounded-[10px] px-4 text-[14px]"
            >
              <FlaskConical
                className="size-4 text-[var(--gr-ink-2)]"
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <span>对比实验</span>
            </button>

            <button
              type="button"
              onClick={onOpenVoiceCapture}
              data-testid="hero-voice-capture"
              className="gr-sc-cta-ghost h-11 rounded-[10px] px-4 text-[14px]"
            >
              <Mic
                className="size-4 text-[var(--gr-ink-2)]"
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <span>语音倾倒灵感</span>
            </button>

            <span
              className="hidden h-5 w-px bg-[var(--gr-border-strong)] sm:inline-block"
              aria-hidden="true"
            />

            <button
              type="button"
              onClick={handleLoadDemo}
              disabled={demoState === 'loading'}
              aria-live="polite"
              data-testid="hero-load-demo"
              className={cn(
                'inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-[9px] border border-transparent px-3 text-[13.5px] font-medium text-[var(--gr-ink-2)] transition-colors duration-150',
                'hover:border-[var(--gr-border)] hover:bg-[var(--bg-surface)] hover:text-[var(--gr-ink-1)]',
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
                <Loader2 className="size-4 animate-spin" strokeWidth={1.6} aria-hidden="true" />
              ) : demoState === 'loaded' ? (
                <Check
                  className="size-4"
                  style={{ color: 'var(--gr-sc-pass-ink)' }}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              ) : (
                <Database
                  className="size-4 text-[var(--gr-ink-2)]"
                  strokeWidth={1.6}
                  aria-hidden="true"
                />
              )}
              <span>
                {demoState === 'loading'
                  ? '正在载入演示数据…'
                  : demoState === 'loaded'
                    ? '演示数据已就绪'
                    : '载入演示数据'}
              </span>
            </button>
          </div>

          {/* Above-the-Fold Dual-Layer Frosted Glass 5-Scene Interactive Product Stage */}
          <div className="relative mt-7 w-full">
            <div
              aria-hidden="true"
              className="gr-sc-stage-horizon pointer-events-none absolute -top-4 inset-x-10 h-24 rounded-full"
            />
            <HeroProductStage className="relative z-10" />
          </div>

          {/* Immediately Following: 4 Human-Language Measured Metric Cards (NumberTicker) */}
          <div
            data-testid="hero-metrics-band"
            className="mt-6 grid w-full grid-cols-1 gap-4 text-left sm:grid-cols-2 lg:grid-cols-4"
          >
            {HERO_METRICS.map((metric) => {
              const Icon = metric.icon;
              return (
                <div
                  key={metric.id}
                  className="flex flex-col gap-1.5 rounded-[14px] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-5 py-4 shadow-[var(--gr-specular-top)]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[30px] font-semibold leading-[1.15] tracking-[-0.03em] text-[var(--gr-ink-1)] tabular-nums">
                      <NumberTicker value={metric.value} suffix={metric.suffix} />
                    </span>
                    <span
                      className="gr-sc-gem-icon"
                      data-tone={metric.tone}
                      aria-hidden="true"
                    >
                      <Icon className="size-[18px]" strokeWidth={1.6} />
                    </span>
                  </div>
                  <div className="mt-1 text-[14.5px] font-semibold text-[var(--gr-ink-1)]">
                    {metric.title}
                  </div>
                  <div
                    className="text-[13px] leading-[1.5]"
                    style={{ color: 'var(--gr-sc-ink-muted)' }}
                  >
                    {metric.detail}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Collapsible Technical Detail Disclosure */}
          <div className="mt-4 w-full text-left">
            <TechHoodDisclosure
              title="展开技术明细"
              summary="查看实测耗时、保护规则、复盘召回与多端一致性口径"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {TECH_HOOD_SPECS.map((spec) => (
                  <div
                    key={spec.label}
                    className="rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-canvas)] p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13.5px] font-semibold text-[var(--gr-ink-1)]">
                        {spec.label}
                      </span>
                      <span
                        className="font-mono text-[13px] font-medium tabular-nums"
                        style={{ color: 'var(--gr-sc-accent-ink)' }}
                      >
                        {spec.value}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[13px] leading-[1.6] text-[var(--gr-ink-2)]">
                      {spec.detail}
                    </p>
                  </div>
                ))}
              </div>
            </TechHoodDisclosure>
          </div>
        </div>
      </section>

      {/* Hairline Divider */}
      <div
        aria-hidden="true"
        className="mx-auto h-px max-w-[1140px] bg-gradient-to-r from-transparent via-[var(--gr-border-strong)] to-transparent"
      />

      {/* ================================================================
       * SECTION 2: Six-Ring Interactive Gem Capability Cards
       * ================================================================ */}
      <section
        id="showcase-loop"
        className="mx-auto w-full max-w-[1140px] scroll-mt-20 px-4 py-14 sm:px-6 sm:py-16"
      >
        <div className="mb-8 flex flex-col gap-2">
          <div
            className="inline-flex items-center gap-2 text-[13.5px] font-medium"
            style={{ color: 'var(--gr-sc-accent-ink)' }}
          >
            <Workflow className="size-4" strokeWidth={1.6} aria-hidden="true" />
            <span>六环闭环能力</span>
          </div>
          <h2 className="text-[28px] font-semibold tracking-[-0.025em] text-[var(--gr-ink-1)] sm:text-[32px]">
            从说出想法到越用越顺手，六个环节首尾相扣
          </h2>
          <p className="max-w-[660px] text-[15px] leading-[1.65] text-[var(--gr-ink-2)]">
            悬停或点击任意一张能力卡片，实时点亮上下游因果流转，查看每一步如何接力守住你的专注节奏。
          </p>
        </div>

        <InteractiveLoopDiagram />
      </section>

      {/* Hairline Divider */}
      <div
        aria-hidden="true"
        className="mx-auto h-px max-w-[1140px] bg-gradient-to-r from-transparent via-[var(--gr-border-strong)] to-transparent"
      />

      {/* ================================================================
       * SECTION 3: Comparison Lab & Action Closing Stage
       * ================================================================ */}
      <section
        id="showcase-comparison"
        className="mx-auto w-full max-w-[1140px] scroll-mt-20 px-4 py-14 sm:px-6 sm:py-16"
      >
        <div className="rounded-[18px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-6 shadow-[var(--gr-specular-top)] sm:p-8">
          <div className="flex flex-col items-start justify-between gap-6 lg:flex-row lg:items-center">
            <div className="max-w-[640px] space-y-2.5">
              <div
                className="inline-flex items-center gap-2 text-[13.5px] font-medium"
                style={{ color: 'var(--gr-sc-accent-ink)' }}
              >
                <FlaskConical className="size-4" strokeWidth={1.6} aria-hidden="true" />
                <span>眼见为实的对比实验</span>
              </div>
              <h2 className="text-[24px] font-semibold tracking-[-0.02em] text-[var(--gr-ink-1)] sm:text-[28px]">
                亲手验证普通对话助手与 GoalRoute 约束引擎的分水岭
              </h2>
              <p className="text-[14.5px] leading-[1.65] text-[var(--gr-ink-2)]">
                用同一套 6 项常见高压排期场景现场跑一遍：看它如何挡下超载、保住已完成进度、识别异常清空指令，并在 18ms 内算出稳妥方案。
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onOpenLab}
                className="gr-sc-cta-ghost h-11 rounded-[10px] px-4 text-[14px]"
              >
                <FlaskConical className="size-4" strokeWidth={1.6} aria-hidden="true" />
                <span>打开完整对比实验</span>
              </button>

              <button
                type="button"
                onClick={onEnterWorkspace}
                className="gr-sc-cta-primary group h-11 rounded-[10px] px-5 text-[14.5px]"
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
        </div>
      </section>
    </div>
  );
}
