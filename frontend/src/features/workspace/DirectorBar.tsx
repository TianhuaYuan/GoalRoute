import { type JSX, useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clapperboard,
  Database,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { HttpError, seedDemoData } from '../../api/client';
import { resetMock20State } from '../../api/mock20';
import { IS_API } from '../../data/source';
import { cn } from '../../lib/utils';
import { GR_REDUCED_FADE, GR_SPRINGS } from '../../shared/motion/motionTokens';
import { ObsidianAiButton } from '../../shared/motion/Primitives';
import type { GoalSubTab } from '../goals/LivingRouteView';
import type { AgentHubTab, GlassboxStudioView } from './slotRegistry';
import type { WorkspaceSpace } from './WorkspaceShell';

export interface DirectorNavigationTarget {
  space: WorkspaceSpace;
  subTab?: GoalSubTab;
  studioView?: GlassboxStudioView;
  agentHubTab?: AgentHubTab;
  openCopilot?: boolean;
}

export interface DirectorStepDef {
  step: number;
  code: string;
  label: string;
  shortLabel: string;
  cue: string;
  target: DirectorNavigationTarget;
  subActions?: Array<{ label: string; target: DirectorNavigationTarget }>;
}

export const DIRECTOR_STEPS: readonly DirectorStepDef[] = [
  {
    step: 1,
    code: '01',
    label: '今日 Bento 速记',
    shortLabel: '今日速记',
    cue: '自然语言速记捕获、北极星优先行动与主动巡检',
    target: { space: 'today' },
  },
  {
    step: 2,
    code: '02',
    label: '路线星图 & 全局日历',
    shortLabel: '路线日历',
    cue: '活态路线星图、Ghost Diff 预览与跨目标日历负荷联动',
    target: { space: 'route', subTab: 'graph' },
    subActions: [
      { label: '全局日历', target: { space: 'route', subTab: 'calendar' } },
      { label: '时间轴', target: { space: 'route', subTab: 'timeline' } },
    ],
  },
  {
    step: 3,
    code: '03',
    label: '白盒拓扑 & 红蓝审稿庭',
    shortLabel: '白盒拓扑',
    cue: 'AG-UI 实时推理拓扑与 FinSight Critic 五维红蓝对抗审稿',
    target: { space: 'studio', studioView: 'topology' },
    subActions: [
      {
        label: '联动 AI 副驾',
        target: { space: 'studio', studioView: 'topology', openCopilot: true },
      },
    ],
  },
  {
    step: 4,
    code: '04',
    label: '沙盘 & MUS X-Ray',
    shortLabel: '沙盘 MUS',
    cue: 'CP-SAT 帕累托三方案试算与 MUS 最小不可行约束核定位松弛',
    target: { space: 'studio', studioView: 'sandbox' },
    subActions: [
      { label: 'MUS 冲突', target: { space: 'studio', studioView: 'mus' } },
    ],
  },
  {
    step: 5,
    code: '05',
    label: '时光机 & Diff 落锁',
    shortLabel: '时光 Diff',
    cue: '计划时光机审计回放、安全回滚提案与四段原子 CAS Diff 落锁',
    target: { space: 'studio', studioView: 'timeline' },
    subActions: [
      { label: 'Diff 审查', target: { space: 'studio', studioView: 'diff' } },
    ],
  },
  {
    step: 6,
    code: '06',
    label: '认知记忆 & 微信/遥测',
    shortLabel: '记忆通道',
    cue: '双时态情景记忆图谱、个人微信口令审批与 GRTP 被动遥测暂存箱',
    target: { space: 'agent-hub', agentHubTab: 'memory' },
    subActions: [
      { label: '微信模拟', target: { space: 'agent-hub', agentHubTab: 'wechat' } },
      { label: '遥测雷达', target: { space: 'agent-hub', agentHubTab: 'telemetry' } },
    ],
  },
] as const;

export interface DirectorBarProps {
  open: boolean;
  activeSpace: WorkspaceSpace;
  activeSubTab: GoalSubTab;
  activeStudioView: GlassboxStudioView;
  activeAgentHubTab: AgentHubTab;
  dark: boolean;
  onClose: () => void;
  onNavigate: (target: DirectorNavigationTarget) => void;
  /** seedDemoData 成功或 mock 重置后回调，供外壳重新拉取数据 */
  onDataSeeded?: () => Promise<void> | void;
}

const TOTAL_STEP_CODE = String(DIRECTOR_STEPS.length).padStart(2, '0');

const TOP_PRISM_HAIRLINE_STYLE = {
  background:
    'linear-gradient(90deg, transparent 4%, var(--gr-cyan-border) 36%, var(--gr-ai-border) 66%, transparent 96%)',
} as const;

function resolveActiveStepIndex(
  activeSpace: WorkspaceSpace,
  activeStudioView: GlassboxStudioView,
): number {
  if (activeSpace === 'today') return 0;
  if (activeSpace === 'route') return 1;
  if (activeSpace === 'studio') {
    if (activeStudioView === 'topology') return 2;
    if (activeStudioView === 'sandbox' || activeStudioView === 'mus') return 3;
    if (activeStudioView === 'timeline' || activeStudioView === 'diff') return 4;
    return 3;
  }
  if (activeSpace === 'agent-hub') return 5;
  return -1;
}

function isSubActionActive(
  target: DirectorNavigationTarget,
  activeSpace: WorkspaceSpace,
  activeSubTab: GoalSubTab,
  activeStudioView: GlassboxStudioView,
  activeAgentHubTab: AgentHubTab,
): boolean {
  if (target.space !== activeSpace) return false;
  if (target.openCopilot) return false;
  if (target.subTab !== undefined) return target.subTab === activeSubTab;
  if (target.studioView !== undefined) return target.studioView === activeStudioView;
  if (target.agentHubTab !== undefined) return target.agentHubTab === activeAgentHubTab;
  return true;
}

function isPrimaryViewActive(
  step: DirectorStepDef,
  activeSpace: WorkspaceSpace,
  activeSubTab: GoalSubTab,
  activeStudioView: GlassboxStudioView,
  activeAgentHubTab: AgentHubTab,
): boolean {
  if (step.target.space !== activeSpace) return false;
  if (step.target.subTab !== undefined) return step.target.subTab === activeSubTab;
  if (step.target.studioView !== undefined) return step.target.studioView === activeStudioView;
  if (step.target.agentHubTab !== undefined) return step.target.agentHubTab === activeAgentHubTab;
  return true;
}

function formatSeedError(error: unknown): string {
  if (error instanceof HttpError) {
    if (error.status === 401 || error.status === 403) {
      return '载入演示数据失败：当前未登录或会话已过期，请登录后重试';
    }
    if (error.status === 404) {
      return '载入演示数据失败：后端未开启演示数据接口（DEMO_DATA_ENABLED）';
    }
    return `载入演示数据失败：${error.message || `后端服务异常（HTTP ${error.status}）`}`;
  }
  if (error instanceof Error) {
    if (/failed to fetch|networkerror|load failed|fetch failed|econnrefused/i.test(error.message)) {
      return '载入演示数据失败：无法连接后端服务，请检查服务运行状态';
    }
    return `载入演示数据失败：${error.message}`;
  }
  return '载入演示数据失败：后端服务异常，请稍后重试';
}

function DirectorBarDock({
  activeSpace,
  activeSubTab,
  activeStudioView,
  activeAgentHubTab,
  dark,
  onClose,
  onNavigate,
  onDataSeeded,
}: Omit<DirectorBarProps, 'open'>): JSX.Element {
  const reduced = useReducedMotion();
  const [collapsed, setCollapsed] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const activeIndex = resolveActiveStepIndex(activeSpace, activeStudioView);
  const currentStep = activeIndex >= 0 ? DIRECTOR_STEPS[activeIndex] : null;
  const stepCounter = currentStep
    ? `${currentStep.code}/${TOTAL_STEP_CODE}`
    : `--/${TOTAL_STEP_CODE}`;

  const canGoPrev = activeIndex > 0;
  const canGoNext = activeIndex < DIRECTOR_STEPS.length - 1;

  const handlePrev = useCallback(() => {
    if (activeIndex <= 0) return;
    onNavigate(DIRECTOR_STEPS[activeIndex - 1].target);
  }, [activeIndex, onNavigate]);

  const handleNext = useCallback(() => {
    if (activeIndex < 0) {
      onNavigate(DIRECTOR_STEPS[0].target);
      return;
    }
    if (activeIndex >= DIRECTOR_STEPS.length - 1) return;
    onNavigate(DIRECTOR_STEPS[activeIndex + 1].target);
  }, [activeIndex, onNavigate]);

  const handleSeedDemo = useCallback(async () => {
    if (seeding) return;
    setSeeding(true);
    try {
      if (IS_API) {
        const result = await seedDemoData();
        await onDataSeeded?.();
        const logPart = result.logCount > 0 ? `、${result.logCount} 条执行日志` : '';
        const summary = result.seeded
          ? `已载入 2.0 演示数据：${result.goalCount} 个目标、${result.taskCount} 项任务${logPart}`
          : `2.0 演示数据已就绪：${result.goalCount} 个目标、${result.taskCount} 项任务${logPart}`;
        toast.success(summary, { position: 'top-right' });
      } else {
        resetMock20State();
        await onDataSeeded?.();
        toast.success('已载入 2.0 演示数据', { position: 'top-right' });
      }
    } catch (error) {
      toast.error(formatSeedError(error), { position: 'top-right' });
    } finally {
      if (mountedRef.current) {
        setSeeding(false);
      }
    }
  }, [onDataSeeded, seeding]);

  const showPrimaryReturn =
    currentStep !== null &&
    Boolean(currentStep.subActions?.some((item) => !item.target.openCopilot)) &&
    !isPrimaryViewActive(
      currentStep,
      activeSpace,
      activeSubTab,
      activeStudioView,
      activeAgentHubTab,
    );

  const motionTransition = reduced ? GR_REDUCED_FADE : GR_SPRINGS.popover;

  return (
    <motion.aside
      aria-label="答辩导览控制条"
      data-director-theme={dark ? 'dark' : 'light'}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 18, scale: 0.97 }}
      animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.97 }}
      transition={motionTransition}
      className="pointer-events-none absolute bottom-4 left-1/2 z-40 flex w-full max-w-[min(calc(100%-32px),1020px)] -translate-x-1/2 justify-center"
    >
      <AnimatePresence mode="wait" initial={false}>
        {collapsed ? (
          <motion.div
            key="director-pill"
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.96 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.96 }}
            transition={motionTransition}
            className={cn(
              'pointer-events-auto relative inline-flex h-10 items-center gap-2 overflow-hidden rounded-full border px-3.5 text-[var(--gr-text)] backdrop-blur-xl',
              dark
                ? 'border-[var(--gr-cyan-border)] bg-[var(--bg-elevated)]/95'
                : 'border-[var(--gr-border-strong)] bg-[var(--bg-surface)]/95',
            )}
            style={{
              boxShadow: dark
                ? 'var(--gr-specular-top), 0 0 0 1px var(--gr-cyan-soft), var(--gr-shadow-popover)'
                : 'var(--gr-specular-top), var(--gr-shadow-popover)',
            }}
          >
            <span
              aria-hidden="true"
              style={TOP_PRISM_HAIRLINE_STYLE}
              className={cn(
                'pointer-events-none absolute inset-x-4 top-0 h-px',
                dark ? 'opacity-95' : 'opacity-70',
              )}
            />

            <button
              type="button"
              onClick={() => setCollapsed(false)}
              aria-label="展开答辩导览控制条"
              aria-expanded={false}
              className="inline-flex h-7 items-center gap-2 rounded-full pl-0.5 pr-1 text-[12px] font-medium text-[var(--gr-text)] transition-colors hover:text-[var(--gr-cyan)]"
            >
              <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                {!reduced && (
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--gr-cyan)] opacity-60" />
                )}
                <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--gr-cyan)]" />
              </span>
              <span className="gr-v2-mono whitespace-nowrap font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
                {`答辩导览 · ${stepCounter}`}
              </span>
              {currentStep && (
                <span
                  className={cn(
                    'hidden max-w-[124px] truncate text-[11.5px] font-medium sm:inline',
                    dark ? 'text-[var(--gr-text)]/90' : 'text-[var(--gr-text-secondary)]',
                  )}
                >
                  {currentStep.shortLabel}
                </span>
              )}
              <ChevronUp
                className={cn(
                  'h-3.5 w-3.5 shrink-0',
                  dark ? 'text-[var(--gr-text)]/90' : 'text-[var(--gr-text-secondary)]',
                )}
                aria-hidden="true"
              />
            </button>

            <span className="h-3.5 w-px bg-[var(--gr-border-strong)]" aria-hidden="true" />

            <div className="inline-flex items-center gap-0.5">
              <button
                type="button"
                onClick={handlePrev}
                disabled={!canGoPrev}
                aria-label="上一步"
                className={cn(
                  'inline-flex h-6 w-6 items-center justify-center rounded-full transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] disabled:cursor-not-allowed disabled:opacity-40',
                  dark ? 'text-[var(--gr-text)]/85' : 'text-[var(--gr-text-secondary)]',
                )}
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleNext}
                disabled={!canGoNext}
                aria-label="下一步"
                className={cn(
                  'inline-flex h-6 w-6 items-center justify-center rounded-full transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] disabled:cursor-not-allowed disabled:opacity-40',
                  dark ? 'text-[var(--gr-text)]/85' : 'text-[var(--gr-text-secondary)]',
                )}
              >
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="关闭答辩导览条"
                className={cn(
                  'inline-flex h-6 w-6 items-center justify-center rounded-full transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]',
                  dark ? 'text-[var(--gr-text)]/85' : 'text-[var(--gr-text-secondary)]',
                )}
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="director-panel"
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.97 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.97 }}
            transition={motionTransition}
            className="gr-glass-float pointer-events-auto relative w-full overflow-hidden rounded-[var(--gr-r-xl)] border border-[var(--gr-border-strong)] text-[var(--gr-text)]"
            style={{ boxShadow: 'var(--gr-specular-top), var(--gr-shadow-popover)' }}
          >
            {/* 1px cyan-to-violet luminous prism zenith hairline */}
            <span
              aria-hidden="true"
              style={TOP_PRISM_HAIRLINE_STYLE}
              className={cn(
                'pointer-events-none absolute inset-x-4 top-0 h-px',
                dark ? 'opacity-95' : 'opacity-70',
              )}
            />

            {/* Row 1: Single-row 6-step numbered pills + Prev/Next + Seed CTA + Collapse/Close */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 lg:flex-nowrap">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <div className="inline-flex shrink-0 items-center gap-1.5">
                  <Clapperboard
                    className="h-3.5 w-3.5 shrink-0 text-[var(--gr-cyan)]"
                    aria-hidden="true"
                  />
                  <span className="gr-v2-mono rounded-[var(--gr-r-xs)] border border-[var(--gr-cyan-border)] bg-[var(--gr-accent-soft)] px-1.5 py-0.5 text-[10.5px] font-semibold leading-none text-[var(--gr-accent-ink)]">
                    {stepCounter}
                  </span>
                </div>

                <nav
                  aria-label="答辩导览步骤"
                  className="gr-v2-scroll flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
                >
                  {DIRECTOR_STEPS.map((item, idx) => {
                    const active = idx === activeIndex;
                    return (
                      <button
                        key={item.code}
                        type="button"
                        onClick={() => onNavigate(item.target)}
                        aria-current={active ? 'step' : undefined}
                        aria-label={`${item.code} ${item.label}`}
                        className={cn(
                          'inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--gr-r-md)] border px-2 text-[12px] font-medium transition-colors duration-[var(--gr-duration-fast)]',
                          active
                            ? 'border-[var(--gr-cyan-border)] bg-[var(--gr-accent-soft)] text-[var(--gr-text)] shadow-[var(--gr-specular-top)]'
                            : 'border-transparent bg-transparent text-[var(--gr-text-secondary)] hover:border-[var(--gr-border)] hover:bg-[var(--gr-surface-hover)]/80 hover:text-[var(--gr-text)]',
                        )}
                      >
                        <span
                          className={cn(
                            'gr-v2-mono text-[10.5px] font-semibold leading-none',
                            active ? 'text-[var(--gr-cyan)]' : 'text-[var(--gr-text-muted)]',
                          )}
                        >
                          {item.code}
                        </span>
                        <span>{item.shortLabel}</span>
                      </button>
                    );
                  })}
                </nav>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <div
                  role="group"
                  aria-label="步骤翻页"
                  className="inline-flex items-center overflow-hidden rounded-[var(--gr-r-sm)] border border-[var(--gr-border)] bg-[var(--gr-surface)]/80"
                >
                  <button
                    type="button"
                    onClick={handlePrev}
                    disabled={!canGoPrev}
                    aria-label="上一步"
                    className="inline-flex h-7 w-7 items-center justify-center text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <span className="h-3.5 w-px bg-[var(--gr-border)]" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={handleNext}
                    disabled={!canGoNext}
                    aria-label="下一步"
                    className="inline-flex h-7 w-7 items-center justify-center text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                <ObsidianAiButton
                  size="sm"
                  loading={seeding}
                  loadingLabel="正在载入…"
                  onClick={() => void handleSeedDemo()}
                  icon={
                    <Database
                      className="size-3.5 shrink-0 text-[var(--gr-cyan)]"
                      aria-hidden="true"
                    />
                  }
                >
                  一键载入 2.0 数据
                </ObsidianAiButton>

                <span className="h-4 w-px bg-[var(--gr-border)]" aria-hidden="true" />

                <button
                  type="button"
                  onClick={() => setCollapsed(true)}
                  aria-label="收起为微型药丸"
                  aria-expanded={true}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--gr-r-sm)] text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
                >
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="关闭答辩导览条"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--gr-r-sm)] text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Row 2: 1-line defense cue + same-screen sub-view capsules */}
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t border-[var(--gr-border)] bg-[var(--gr-surface-subtle)]/55 px-3 py-1.5">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <span className="gr-v2-mono shrink-0 rounded-[4px] border border-[var(--gr-ai-border)] bg-[var(--gr-ai-soft)] px-1.5 py-0.5 text-[10px] font-semibold leading-none text-[var(--gr-ai)]">
                  提词
                </span>
                {currentStep ? (
                  <p className="min-w-0 truncate text-[12px] leading-snug text-[var(--gr-text-secondary)]">
                    <span className="font-semibold text-[var(--gr-text)]">{currentStep.label}</span>
                    <span className="mx-1.5 text-[var(--gr-text-muted)]" aria-hidden="true">
                      ·
                    </span>
                    <span>{currentStep.cue}</span>
                  </p>
                ) : (
                  <p className="min-w-0 truncate text-[12px] leading-snug text-[var(--gr-text-secondary)]">
                    当前位于非导览视图，点击上方步骤或「下一步」即可切回演示主线
                  </p>
                )}
              </div>

              {currentStep?.subActions && currentStep.subActions.length > 0 && (
                <div
                  role="group"
                  aria-label="同屏副视角切换"
                  className="flex shrink-0 flex-wrap items-center gap-1.5"
                >
                  {showPrimaryReturn && (
                    <button
                      type="button"
                      onClick={() => onNavigate(currentStep.target)}
                      aria-label={`返回主视角：${currentStep.label}`}
                      className="inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full border border-[var(--gr-border)] bg-[var(--gr-surface)]/85 px-2 text-[11px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)]"
                    >
                      <RotateCcw className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>主视角</span>
                    </button>
                  )}

                  {currentStep.subActions.map((sub) => {
                    const activeSub = isSubActionActive(
                      sub.target,
                      activeSpace,
                      activeSubTab,
                      activeStudioView,
                      activeAgentHubTab,
                    );
                    const isCopilotTrigger = Boolean(sub.target.openCopilot);
                    return (
                      <button
                        key={sub.label}
                        type="button"
                        onClick={() => onNavigate(sub.target)}
                        aria-pressed={isCopilotTrigger ? undefined : activeSub}
                        className={cn(
                          'inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 text-[11px] font-medium transition-colors duration-[var(--gr-duration-fast)]',
                          activeSub
                            ? 'border-[var(--gr-cyan-border)] bg-[var(--gr-accent-soft)] font-semibold text-[var(--gr-accent-ink)]'
                            : isCopilotTrigger
                              ? 'border-[var(--gr-ai-border)] bg-[var(--gr-ai-soft)] text-[var(--gr-ai)] hover:brightness-110'
                              : 'border-[var(--gr-border)] bg-[var(--gr-surface)]/90 text-[var(--gr-text-secondary)] hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)]',
                        )}
                      >
                        {isCopilotTrigger && (
                          <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
                        )}
                        <span>{sub.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.aside>
  );
}

export function DirectorBar(props: DirectorBarProps): JSX.Element | null {
  return (
    <AnimatePresence>
      {props.open ? <DirectorBarDock key="director-dock" {...props} /> : null}
    </AnimatePresence>
  );
}
