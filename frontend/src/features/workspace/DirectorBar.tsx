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
import { emitDataMutated } from '../../shared/events/dataBus';
import { GR_REDUCED_FADE, GR_SPRINGS } from '../../shared/motion/motionTokens';
import { ObsidianAiButton } from '../../shared/motion/Primitives';
import type { GoalSubTab } from '../goals/LivingRouteView';
import type {
  AgentHubTab,
  ConnectTab,
  GlassboxStudioView,
  MemoryTab,
  PlanTab,
} from './slotRegistry';
import type { WorkspaceSpace } from './WorkspaceShell';

export interface DirectorNavigationTarget {
  space: WorkspaceSpace;
  planTab?: PlanTab;
  memoryTab?: MemoryTab;
  connectTab?: ConnectTab;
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
    label: '个人助手与今日焦点',
    shortLabel: '个人助手',
    cue: '今日首要行动焦点、一句话自然语言速记与主动巡检提醒',
    target: { space: 'home' },
  },
  {
    step: 2,
    code: '02',
    label: '计划与执行 · 路线与日程',
    shortLabel: '路线日程',
    cue: '活态路线星图、变更预览与跨目标全局日程统一周负荷联动',
    target: { space: 'plan', planTab: 'route', subTab: 'graph' },
    subActions: [
      { label: '全局日程', target: { space: 'plan', planTab: 'route', subTab: 'calendar' } },
      { label: '排期时间轴', target: { space: 'plan', planTab: 'route', subTab: 'timeline' } },
    ],
  },
  {
    step: 3,
    code: '03',
    label: '计划与执行 · 推演与变更',
    shortLabel: '推演变更',
    cue: '稳健均衡冲刺三套排期试算、冲突诊断、规划轨迹与安全确认应用',
    target: { space: 'plan', planTab: 'simulate', studioView: 'sandbox' },
    subActions: [
      { label: '冲突诊断', target: { space: 'plan', planTab: 'simulate', studioView: 'mus' } },
      { label: '规划轨迹', target: { space: 'plan', planTab: 'simulate', studioView: 'topology' } },
      {
        label: '联动 AI 副驾',
        target: { space: 'plan', planTab: 'simulate', studioView: 'topology', openCopilot: true },
      },
    ],
  },
  {
    step: 4,
    code: '04',
    label: '计划与执行 · 伴学与播客',
    shortLabel: '伴学播客',
    cue: '知识学习路线图谱、双人伴学播客预览与心流专注舱复盘闭环',
    target: { space: 'plan', planTab: 'dojo' },
    subActions: [
      { label: '专注与复盘', target: { space: 'plan', planTab: 'focus' } },
    ],
  },
  {
    step: 5,
    code: '05',
    label: '记忆与技能 · 认知与方法卡',
    shortLabel: '记忆技能',
    cue: '真实耗时校准、长期记忆脉络与夜间整理沉淀的个人方法卡',
    target: { space: 'memory', memoryTab: 'cognitive', agentHubTab: 'cognitive' },
    subActions: [
      { label: '方法卡与例行', target: { space: 'memory', memoryTab: 'skills', agentHubTab: 'skills' } },
    ],
  },
  {
    step: 6,
    code: '06',
    label: '多端连接 · 微信、外部 AI 与导入',
    shortLabel: '多端连接',
    cue: '微信与手机推送、开放协议连接外部 AI 以及课程与文档无痛导入',
    target: { space: 'connect', connectTab: 'wechat', agentHubTab: 'wechat' },
    subActions: [
      { label: '开放 MCP 与外部 AI', target: { space: 'connect', connectTab: 'mcp', agentHubTab: 'mcp' } },
      { label: '导入与同步', target: { space: 'connect', connectTab: 'import', agentHubTab: 'telemetry' } },
    ],
  },
] as const;

export interface DirectorBarProps {
  open: boolean;
  activeSpace: WorkspaceSpace;
  activePlanTab?: PlanTab;
  activeMemoryTab?: MemoryTab;
  activeConnectTab?: ConnectTab;
  activeSubTab: GoalSubTab;
  activeStudioView: GlassboxStudioView;
  activeAgentHubTab: AgentHubTab;
  dark: boolean;
  /** 当托管在 BottomDockStack 内时设为 true，交由外层统一控制居中与 z-30 层级 */
  embedded?: boolean;
  onClose: () => void;
  onNavigate: (target: DirectorNavigationTarget) => void;
  /** seedDemoData 成功或 mock 重置后回调，供外壳重新拉取数据 */
  onDataSeeded?: () => Promise<void> | void;
}

const TOTAL_STEP_CODE = String(DIRECTOR_STEPS.length).padStart(2, '0');

function resolveActiveStepIndex(
  activeSpace: WorkspaceSpace,
  activePlanTab: PlanTab,
): number {
  if (activeSpace === 'home') return 0;
  if (activeSpace === 'plan') {
    if (activePlanTab === 'route') return 1;
    if (activePlanTab === 'simulate') return 2;
    if (activePlanTab === 'dojo' || activePlanTab === 'focus') return 3;
    return 1;
  }
  if (activeSpace === 'memory') return 4;
  if (activeSpace === 'connect') return 5;
  return -1;
}

function isSubActionActive(
  target: DirectorNavigationTarget,
  activeSpace: WorkspaceSpace,
  activePlanTab: PlanTab,
  activeMemoryTab: MemoryTab,
  activeConnectTab: ConnectTab,
  activeSubTab: GoalSubTab,
  activeStudioView: GlassboxStudioView,
): boolean {
  if (target.space !== activeSpace) return false;
  if (target.openCopilot) return false;
  if (target.planTab !== undefined && target.planTab !== activePlanTab) return false;
  if (target.memoryTab !== undefined && target.memoryTab !== activeMemoryTab) return false;
  if (target.connectTab !== undefined && target.connectTab !== activeConnectTab) return false;
  if (target.subTab !== undefined && target.subTab !== activeSubTab) return false;
  if (target.studioView !== undefined && target.studioView !== activeStudioView) return false;
  return true;
}

function isPrimaryViewActive(
  step: DirectorStepDef,
  activeSpace: WorkspaceSpace,
  activePlanTab: PlanTab,
  activeMemoryTab: MemoryTab,
  activeConnectTab: ConnectTab,
  activeSubTab: GoalSubTab,
  activeStudioView: GlassboxStudioView,
): boolean {
  const { target } = step;
  if (target.space !== activeSpace) return false;
  if (target.planTab !== undefined && target.planTab !== activePlanTab) return false;
  if (target.memoryTab !== undefined && target.memoryTab !== activeMemoryTab) return false;
  if (target.connectTab !== undefined && target.connectTab !== activeConnectTab) return false;
  if (target.subTab !== undefined && target.subTab !== activeSubTab) return false;
  if (target.studioView !== undefined && target.studioView !== activeStudioView) return false;
  return true;
}

function formatSeedError(error: unknown): string {
  if (error instanceof HttpError) {
    if (error.status === 401 || error.status === 403) {
      return '载入演示数据失败：当前未登录或会话已过期，请登录后重试';
    }
    if (error.status === 404) {
      return '载入演示数据失败：后端未开启演示数据接口';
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
  activePlanTab = 'route',
  activeMemoryTab = 'cognitive',
  activeConnectTab = 'wechat',
  activeSubTab,
  activeStudioView,
  dark,
  embedded = false,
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

  const activeIndex = resolveActiveStepIndex(activeSpace, activePlanTab);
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
        emitDataMutated('director:seed_demo');
        await onDataSeeded?.();
        const logPart = result.logCount > 0 ? `、${result.logCount} 条执行日志` : '';
        const summary = result.seeded
          ? `已载入演示数据：${result.goalCount} 个目标、${result.taskCount} 项任务${logPart}`
          : `演示数据已就绪：${result.goalCount} 个目标、${result.taskCount} 项任务${logPart}`;
        toast.success(summary, { position: 'top-right' });
      } else {
        resetMock20State();
        emitDataMutated('director:seed_demo');
        await onDataSeeded?.();
        toast.success('已载入演示数据', { position: 'top-right' });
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
      activePlanTab,
      activeMemoryTab,
      activeConnectTab,
      activeSubTab,
      activeStudioView,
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
      className={cn(
        'pointer-events-none flex w-full justify-center',
        embedded
          ? 'relative max-w-[min(100%,1080px)]'
          : 'absolute bottom-4 left-1/2 z-30 max-w-[min(calc(100%-32px),1080px)] -translate-x-1/2',
      )}
    >
      <AnimatePresence mode="wait" initial={false}>
        {collapsed ? (
          <motion.div
            key="director-pill"
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.96 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.96 }}
            transition={motionTransition}
            className="gr-glass-float pointer-events-auto relative inline-flex h-11 items-center gap-2 overflow-hidden rounded-full border border-[var(--gr-border-strong)] px-4 text-[var(--gr-text)]"
          >
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              aria-label="展开答辩导览控制条"
              aria-expanded={false}
              className="inline-flex h-8 items-center gap-2 rounded-full pl-0.5 pr-1 text-[13px] font-medium text-[var(--gr-text)] transition-colors hover:opacity-85"
            >
              <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--gr-success)]" aria-hidden="true" />
              <span className="gr-v2-mono whitespace-nowrap font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
                {`答辩导览 · ${stepCounter}`}
              </span>
              {currentStep && (
                <span className="hidden max-w-[140px] truncate text-[13px] font-normal text-[var(--gr-text-secondary)] sm:inline">
                  {currentStep.shortLabel}
                </span>
              )}
              <ChevronUp className="h-4 w-4 shrink-0 text-[var(--gr-text-secondary)]" strokeWidth={1.5} aria-hidden="true" />
            </button>

            <span className="h-4 w-px bg-[var(--gr-border-strong)]" aria-hidden="true" />

            <div className="inline-flex items-center gap-0.5">
              <button
                type="button"
                onClick={handlePrev}
                disabled={!canGoPrev}
                aria-label="上一步"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleNext}
                disabled={!canGoNext}
                aria-label="下一步"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="关闭答辩导览条"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
              >
                <X className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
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
            className="gr-glass-float @container pointer-events-auto relative w-full overflow-hidden rounded-[var(--gr-r-dialog)] border border-[var(--gr-border-strong)] text-[var(--gr-text)]"
          >
            {/* Row 1: Single-row 6-step pills (clean labels, zero wrap at 1440px even with 380px copilot) + controls */}
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-2 px-2.5 py-2 @[730px]:flex-nowrap">
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                <div className="inline-flex shrink-0 items-center gap-1.5">
                  <Clapperboard
                    className="hidden h-4 w-4 shrink-0 text-[var(--gr-accent-text)] @[840px]:inline-block"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <span className="gr-v2-mono rounded-[6px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-1.5 py-0.5 text-[13px] font-semibold leading-none text-[var(--gr-text)]">
                    {stepCounter}
                  </span>
                </div>

                <nav
                  aria-label="答辩导览步骤"
                  className="flex min-w-0 flex-wrap items-center gap-0.5 @[730px]:flex-nowrap"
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
                          'inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-[var(--gr-r-control)] border px-2 text-[13px] transition-colors duration-[var(--gr-duration-fast)] @[900px]:px-2.5',
                          active
                            ? 'border-[var(--gr-accent-border)] bg-[var(--gr-nav-active)] font-medium text-[var(--gr-text)]'
                            : 'border-transparent bg-transparent font-normal text-[var(--gr-text-secondary)] hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text)]',
                        )}
                      >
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
                  className="inline-flex items-center overflow-hidden rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--gr-surface)]"
                >
                  <button
                    type="button"
                    onClick={handlePrev}
                    disabled={!canGoPrev}
                    aria-label="上一步"
                    className="inline-flex h-8 w-7 items-center justify-center text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <ChevronLeft className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                  </button>
                  <span className="h-4 w-px bg-[var(--gr-border)]" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={handleNext}
                    disabled={!canGoNext}
                    aria-label="下一步"
                    className="inline-flex h-8 w-7 items-center justify-center text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <ChevronRight className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                  </button>
                </div>

                <ObsidianAiButton
                  size="sm"
                  className="px-2.5 text-[13px]"
                  loading={seeding}
                  loadingLabel="正在载入…"
                  onClick={() => void handleSeedDemo()}
                  icon={
                    <Database
                      className="hidden size-3.5 shrink-0 text-[var(--gr-text-secondary)] @[840px]:inline-block"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                  }
                >
                  一键载入演示数据
                </ObsidianAiButton>

                <span className="h-4 w-px bg-[var(--gr-border)]" aria-hidden="true" />

                <button
                  type="button"
                  onClick={() => setCollapsed(true)}
                  aria-label="收起为微型药丸"
                  aria-expanded={true}
                  className="inline-flex h-8 w-7 items-center justify-center rounded-[var(--gr-r-control)] text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
                >
                  <ChevronDown className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="关闭答辩导览条"
                  className="inline-flex h-8 w-7 items-center justify-center rounded-[var(--gr-r-control)] text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
                >
                  <X className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Row 2: 1-line defense cue + same-screen sub-view capsules */}
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-[var(--gr-border)] bg-[var(--gr-surface-subtle)]/70 px-3.5 py-2">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <span className="shrink-0 rounded-[6px] border border-[var(--gr-border)] bg-[var(--gr-surface)] px-2 py-0.5 text-[13px] font-medium leading-none text-[var(--gr-text-secondary)]">
                  提词
                </span>
                {currentStep ? (
                  <p className="min-w-0 truncate text-[13px] leading-snug text-[var(--gr-text-secondary)]">
                    <span className="font-medium text-[var(--gr-text)]">{currentStep.label}</span>
                    <span className="mx-1.5 text-[var(--gr-text-muted)]" aria-hidden="true">
                      ·
                    </span>
                    <span>{currentStep.cue}</span>
                  </p>
                ) : (
                  <p className="min-w-0 truncate text-[13px] leading-snug text-[var(--gr-text-secondary)]">
                    当前位于扩展视图，点击上方步骤或「下一步」即可切回四大核心空间主线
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
                      className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--gr-surface)] px-2.5 text-[13px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)]"
                    >
                      <RotateCcw className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                      <span>主视角</span>
                    </button>
                  )}

                  {currentStep.subActions.map((sub) => {
                    const activeSub = isSubActionActive(
                      sub.target,
                      activeSpace,
                      activePlanTab,
                      activeMemoryTab,
                      activeConnectTab,
                      activeSubTab,
                      activeStudioView,
                    );
                    const isCopilotTrigger = Boolean(sub.target.openCopilot);
                    return (
                      <button
                        key={sub.label}
                        type="button"
                        onClick={() => onNavigate(sub.target)}
                        aria-pressed={isCopilotTrigger ? undefined : activeSub}
                        className={cn(
                          'inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-[var(--gr-r-control)] border px-2.5 text-[13px] font-medium transition-colors duration-[var(--gr-duration-fast)]',
                          activeSub
                            ? 'border-[var(--gr-accent-border)] bg-[var(--gr-nav-active)] text-[var(--gr-text)]'
                            : 'border-[var(--gr-border)] bg-[var(--gr-surface)] text-[var(--gr-text-secondary)] hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)]',
                        )}
                      >
                        {isCopilotTrigger && (
                          <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--gr-ai)]" strokeWidth={1.5} aria-hidden="true" />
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
