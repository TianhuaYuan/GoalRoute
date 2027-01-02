import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ComponentType,
} from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import {
  CheckCircle2,
  Eye,
  FileDiff,
  GitBranch,
  History,
  Play,
  SlidersHorizontal,
  Square,
  X,
} from 'lucide-react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import './glassbox.css';
import {
  GLASSBOX_DATA_MUTATED_EVENT,
  formatHumanVersion,
  getDefaultDemoProposal,
  getGoalLiveMetrics,
  getLatestPendingProposal,
  listGoals,
  resolveDefaultDemoMode,
  stripLegacyDemoPrefix,
} from './api';
import { AtomicDiffVault } from './AtomicDiffVault';
import { AuditTimelineScrubber } from './AuditTimelineScrubber';
import { ChronoSimSandbox } from './ChronoSimSandbox';
import { CognitiveTopologyCanvas } from './CognitiveTopologyCanvas';
import { CriticArenaPanel } from './CriticArenaPanel';
import {
  buildDemoVerificationTrace,
  useGlassboxEventStream,
} from './glassboxEventReducer';
import { useXrayMode } from './useXrayMode';
import type {
  ConfirmProposalResponse,
  ControlStepKey,
  GlassboxProposalDto,
  GoalCapsuleItem,
  GoalLiveMetrics,
  GoalRouteCustomEvent,
  GoalTimelineResponse,
  ReasoningDepth,
  SimulateParetoResponse,
  VerificationTrace,
} from './types';

function cn(...inputs: Array<string | false | null | undefined>): string {
  return twMerge(clsx(inputs));
}

export type GlassboxStudioTab = 'topology' | 'chronosim' | 'diff' | 'timeline';
export type GlassboxThemeMode = 'obsidian' | 'light' | 'auto';

export interface GlassboxStudioPanelProps {
  goalId?: string;
  goalTitle?: string;
  demoMode?: boolean;
  defaultTab?: GlassboxStudioTab;
  defaultTheme?: GlassboxThemeMode;
  onThemeChange?: (mode: GlassboxThemeMode) => void;
  externalEvents?: GoalRouteCustomEvent[];
  initialProposal?: GlassboxProposalDto | null;
  onProposalConfirmed?: (response: ConfirmProposalResponse) => void;
  className?: string;
}

interface HandoffNotice {
  source: 'chronosim' | 'timeline';
  message: string;
  proposalId: string;
}

interface TabDescriptor {
  id: GlassboxStudioTab;
  label: string;
  Icon: ComponentType<{ className?: string }>;
}

const STUDIO_TABS: readonly TabDescriptor[] = [
  { id: 'topology', label: '推演过程', Icon: GitBranch },
  { id: 'chronosim', label: '排期推演沙盘', Icon: SlidersHorizontal },
  { id: 'diff', label: '安全确认单', Icon: FileDiff },
  { id: 'timeline', label: '历史版本时光机', Icon: History },
];

export function GlassboxStudioPanel({
  goalId = 'goal_python_8w',
  goalTitle = '系统架构实战冲刺',
  demoMode = resolveDefaultDemoMode(),
  defaultTab = 'topology',
  defaultTheme,
  externalEvents,
  initialProposal,
  onProposalConfirmed,
  className,
}: GlassboxStudioPanelProps) {
  const [activeTab, setActiveTab] = useState<GlassboxStudioTab>(defaultTab);
  const [activeGoalId, setActiveGoalId] = useState<string>(goalId);
  const [goals, setGoals] = useState<GoalCapsuleItem[]>([]);
  const [goalMetrics, setGoalMetrics] = useState<GoalLiveMetrics | null>(null);
  const [selectedStepKey, setSelectedStepKey] =
    useState<ControlStepKey>('critic_arena');
  const [reasoningDepth, setReasoningDepth] =
    useState<ReasoningDepth>('balanced');
  const [latestSimulation, setLatestSimulation] =
    useState<SimulateParetoResponse | null>(null);
  const [activeProposal, setActiveProposal] =
    useState<GlassboxProposalDto | null>(() => {
      if (initialProposal !== undefined) return initialProposal;
      return demoMode ? getDefaultDemoProposal(goalId) : null;
    });
  const [handoffNotice, setHandoffNotice] = useState<HandoffNotice | null>(
    null,
  );
  const [liveVersion, setLiveVersion] = useState<string | null>(
    () =>
      initialProposal?.currentGoalVersion ??
      initialProposal?.sourceVersion ??
      null,
  );
  const [metricsRefreshTick, setMetricsRefreshTick] = useState<number>(0);
  const [proposalRefreshTick, setProposalRefreshTick] = useState<number>(0);

  const { xray, toggleXray } = useXrayMode();
  const resolvedThemeAttr: GlassboxThemeMode = defaultTheme ?? 'auto';

  useEffect(() => {
    setActiveTab(defaultTab);
  }, [defaultTab]);

  useEffect(() => {
    setActiveGoalId(goalId);
  }, [goalId]);

  // Listen to global data mutation bus to stay 100% synced across all 4 tabs
  // Never overwrite a just-confirmed APPLIED receipt when handling confirm_applied!
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleMutated = (evt: Event) => {
      const detail = (
        evt as CustomEvent<{
          goalId?: string;
          proposalId?: string;
          reason?: string;
        }>
      ).detail;
      setMetricsRefreshTick((n) => n + 1);
      if (detail?.reason === 'confirm_applied') {
        setActiveProposal((prev) => {
          if (
            prev &&
            (!detail.proposalId || prev.proposalId === detail.proposalId)
          ) {
            return { ...prev, status: 'APPLIED' };
          }
          return prev;
        });
        return;
      }
      if (detail?.reason === 'proposal_created_from_sim') {
        return;
      }
      setProposalRefreshTick((n) => n + 1);
    };
    window.addEventListener(GLASSBOX_DATA_MUTATED_EVENT, handleMutated);
    return () => {
      window.removeEventListener(GLASSBOX_DATA_MUTATED_EVENT, handleMutated);
    };
  }, []);

  // Load multi-goal capsule list
  useEffect(() => {
    const controller = new AbortController();
    void listGoals({ demoMode, signal: controller.signal })
      .then((items) => {
        if (!controller.signal.aborted) {
          setGoals(items);
        }
      })
      .catch(() => {
        // Ignore gracefully
      });
    return () => controller.abort();
  }, [demoMode, metricsRefreshTick]);

  // Load real live metrics (completedLockedCount & totalTaskCount) for active goal
  useEffect(() => {
    const controller = new AbortController();
    void getGoalLiveMetrics(activeGoalId, {
      demoMode,
      signal: controller.signal,
    })
      .then((metrics) => {
        if (!controller.signal.aborted) {
          setGoalMetrics(metrics);
          if (metrics.currentRevision) {
            setLiveVersion((prev) => prev ?? `sv-${metrics.currentRevision}`);
          }
        }
      })
      .catch(() => {
        // Ignore gracefully
      });
    return () => controller.abort();
  }, [activeGoalId, demoMode, metricsRefreshTick]);

  // Sync active pending proposal on goal change / external mutation (when uncontrolled)
  useEffect(() => {
    if (initialProposal !== undefined) {
      setActiveProposal(initialProposal);
      setLiveVersion(
        initialProposal?.currentGoalVersion ??
          initialProposal?.sourceVersion ??
          null,
      );
      return;
    }
    const controller = new AbortController();
    void getLatestPendingProposal(activeGoalId, {
      demoMode,
      signal: controller.signal,
    })
      .then((proposal) => {
        if (controller.signal.aborted) return;
        setActiveProposal((prev) => {
          if (
            proposal === null &&
            prev &&
            prev.goalId === activeGoalId &&
            prev.status === 'APPLIED'
          ) {
            return prev;
          }
          return proposal;
        });
        if (proposal) {
          setLiveVersion(
            proposal.currentGoalVersion ?? proposal.sourceVersion ?? null,
          );
        }
      })
      .catch(() => {
        // Ignore gracefully
      });
    return () => controller.abort();
  }, [activeGoalId, demoMode, initialProposal, proposalRefreshTick]);

  const {
    state: streamState,
    startDemoReplay,
    stopDemoReplay,
    isReplaying,
    replayStepIndex,
    replayTotalSteps,
  } = useGlassboxEventStream(externalEvents);

  const handleSelectGoal = useCallback((nextGoalId: string) => {
    setActiveGoalId(nextGoalId);
    setLatestSimulation(null);
    setHandoffNotice(null);
  }, []);

  const handleSimulationChange = useCallback(
    (res: SimulateParetoResponse | null) => {
      setLatestSimulation(res);
      if (res?.sourceVersion && !res._degradedFallback) {
        setLiveVersion(res.sourceVersion);
      }
    },
    [],
  );

  const handleTimelineLoaded = useCallback((timeline: GoalTimelineResponse) => {
    if (timeline.currentVersion && !timeline._degradedFallback) {
      setLiveVersion(timeline.currentVersion);
    }
  }, []);

  const handleTriggerReplay = useCallback(() => {
    setActiveTab('topology');
    if (isReplaying) {
      stopDemoReplay();
    } else {
      startDemoReplay();
    }
  }, [isReplaying, startDemoReplay, stopDemoReplay]);

  const handleProposalFromChronoSim = useCallback(
    (proposal: GlassboxProposalDto) => {
      setActiveProposal(proposal);
      if (proposal.currentGoalVersion ?? proposal.sourceVersion) {
        setLiveVersion(proposal.currentGoalVersion ?? proposal.sourceVersion);
      }
      setHandoffNotice({
        source: 'chronosim',
        proposalId: proposal.proposalId,
        message: '已生成安全确认单，请核对调整明细后确认生效。',
      });
      setActiveTab('diff');
    },
    [],
  );

  const handleRollbackProposalCreated = useCallback(
    (proposal: GlassboxProposalDto) => {
      setActiveProposal(proposal);
      if (proposal.currentGoalVersion ?? proposal.sourceVersion) {
        setLiveVersion(proposal.currentGoalVersion ?? proposal.sourceVersion);
      }
      setHandoffNotice({
        source: 'timeline',
        proposalId: proposal.proposalId,
        message: '已生成安全回滚确认单，已完成进度已自动锁定保留。',
      });
      setActiveTab('diff');
    },
    [],
  );

  const handleProposalUpdated = useCallback((updated: GlassboxProposalDto) => {
    setActiveProposal(updated);
    if (updated.currentGoalVersion ?? updated.sourceVersion) {
      setLiveVersion(updated.currentGoalVersion ?? updated.sourceVersion);
    }
  }, []);

  const handleProposalConfirmed = useCallback(
    (response: ConfirmProposalResponse) => {
      setLiveVersion(response.currentVersion);
      setActiveProposal((prev) =>
        prev
          ? {
              ...prev,
              status: response.status === 'APPLIED' ? 'APPLIED' : prev.status,
              currentGoalVersion: response.currentVersion,
            }
          : prev,
      );
      setMetricsRefreshTick((n) => n + 1);
      onProposalConfirmed?.(response);
    },
    [onProposalConfirmed],
  );

  const handleNavigateTab = useCallback((tab: 'chronosim' | 'timeline') => {
    setActiveTab(tab);
  }, []);

  // Single Unified VerificationTrace Source across Topology & Critic Arena
  const activeTrace: VerificationTrace | null = useMemo(() => {
    if (isReplaying) return null;
    const simTrace = latestSimulation?.verificationTrace;
    if (simTrace && simTrace.depth === reasoningDepth) {
      return simTrace;
    }
    return buildDemoVerificationTrace(reasoningDepth, streamState);
  }, [
    isReplaying,
    latestSimulation?.verificationTrace,
    reasoningDepth,
    streamState,
  ]);

  const activeGoalTitle = useMemo(() => {
    const matched = goals.find((g) => g.goalId === activeGoalId);
    if (matched) return stripLegacyDemoPrefix(matched.title);
    return stripLegacyDemoPrefix(goalTitle);
  }, [goals, activeGoalId, goalTitle]);

  const { resolvedCompletedLockedCount, resolvedTotalTaskCount } = useMemo(() => {
    if (goalMetrics && goalMetrics.goalId === activeGoalId) {
      return {
        resolvedCompletedLockedCount: goalMetrics.completedLockedCount,
        resolvedTotalTaskCount: goalMetrics.totalTaskCount,
      };
    }
    const simTasks = latestSimulation?.variants[0]?.tasks;
    if (simTasks && simTasks.length > 0) {
      return {
        resolvedCompletedLockedCount: simTasks.filter((t) => t.lockedKeep).length,
        resolvedTotalTaskCount: simTasks.length,
      };
    }
    const proposalDiffs = activeProposal?.diffs;
    if (proposalDiffs && proposalDiffs.length > 0) {
      return {
        resolvedCompletedLockedCount: proposalDiffs.filter((d) => d.lockedKeep)
          .length,
        resolvedTotalTaskCount: proposalDiffs.length,
      };
    }
    return {
      resolvedCompletedLockedCount: undefined,
      resolvedTotalTaskCount: undefined,
    };
  }, [goalMetrics, activeGoalId, latestSimulation, activeProposal]);

  const pendingChangeCount = useMemo(() => {
    if (!activeProposal || activeProposal.status !== 'PENDING_REVIEW') return 0;
    return activeProposal.diffs.filter((d) => d.operation !== 'KEEP').length;
  }, [activeProposal]);

  const topologyProps = {
    state: streamState,
    selectedStepKey,
    onSelectStep: setSelectedStepKey,
    verificationTrace: activeTrace,
    simulation: latestSimulation,
    completedLockedCount: resolvedCompletedLockedCount,
    totalTaskCount: resolvedTotalTaskCount,
    xray,
  };

  return (
    <section
      className={cn(
        'gr-gb-studio relative w-full rounded-xl border p-6 transition-colors duration-150',
        className,
      )}
      style={{
        borderColor: 'var(--gr-border)',
        backgroundColor: 'var(--bg-canvas)',
      }}
      data-gb-theme={resolvedThemeAttr}
      data-xray={xray ? 'true' : 'false'}
      data-testid="glassbox-studio-root"
      aria-label="排程推演工作台"
    >
      {/* Clean Editorial Header (28px Page Title, Zero Duplicate Theme Switcher) */}
      <header
        className="flex flex-col gap-5 border-b pb-5"
        style={{ borderColor: 'var(--gr-border)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <h2
              className="truncate text-[28px] font-semibold leading-[1.25] tracking-tight"
              style={{ color: 'var(--gr-ink-1)' }}
            >
              {activeGoalTitle}
            </h2>
            {xray && liveVersion && (
              <span
                data-testid="studio-xray-version-badge"
                className="gr-gb-xray-badge shrink-0"
              >
                {formatHumanVersion(liveVersion)} · {liveVersion}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleTriggerReplay}
              className="gr-gb-btn-ghost h-9 px-3.5 text-[13.5px]"
            >
              {isReplaying ? (
                <>
                  <Square className="h-4 w-4" />
                  <span>停止重放</span>
                  <span className="gr-gb-nums">
                    {replayStepIndex}/{replayTotalSteps}
                  </span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" />
                  <span>重放推演</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={toggleXray}
              aria-pressed={xray}
              data-testid="xray-toggle-btn"
              className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border px-3.5 text-[13.5px] font-medium transition-colors"
              style={{
                borderColor: xray
                  ? 'var(--gr-ai-border)'
                  : 'var(--gr-border-strong)',
                backgroundColor: xray ? 'var(--gr-ai-soft)' : 'transparent',
                color: xray ? 'var(--gr-ai-hover)' : 'var(--gr-ink-2)',
              }}
            >
              <Eye className="h-4 w-4" />
              <span>查看技术内核</span>
              <kbd
                className="gr-gb-nums rounded border px-1.5 py-0.5 text-[13px] leading-none"
                style={{
                  borderColor: xray
                    ? 'var(--gr-ai-border)'
                    : 'var(--gr-border-strong)',
                  color: xray ? 'var(--gr-ai-hover)' : 'var(--gr-ink-2)',
                }}
              >
                ⇧X
              </kbd>
            </button>
          </div>
        </div>

        {/* Calm Segmented Tab Bar */}
        <LayoutGroup id="gb-studio-tabs">
          <nav
            role="tablist"
            aria-label="推演工作台视图切换"
            className="flex flex-wrap items-center gap-1.5"
          >
            {STUDIO_TABS.map(({ id, label, Icon }) => {
              const isSelected = activeTab === id;
              return (
                <button
                  key={id}
                  role="tab"
                  type="button"
                  aria-selected={isSelected}
                  onClick={() => setActiveTab(id)}
                  className="relative inline-flex cursor-pointer items-center gap-2 rounded-lg px-4 py-2 text-[14px] font-medium transition-colors"
                  style={{
                    color: isSelected
                      ? 'var(--gr-ink-1)'
                      : 'var(--gr-ink-2)',
                  }}
                >
                  {isSelected && (
                    <motion.span
                      layoutId="gb-active-tab"
                      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                      className="absolute inset-0 rounded-lg border"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--gr-accent-border)',
                        boxShadow: 'inset 0 -2px 0 0 var(--gr-accent)',
                      }}
                    />
                  )}
                  <Icon className="relative z-10 h-4 w-4" />
                  <span className="relative z-10">{label}</span>
                  {id === 'diff' && pendingChangeCount > 0 && (
                    <span
                      className="gr-gb-nums relative z-10 rounded-full px-2 py-0.5 text-[13px] font-semibold leading-none"
                      style={{
                        backgroundColor: 'var(--gr-accent-soft)',
                        color: 'var(--gr-accent-ink)',
                      }}
                    >
                      {pendingChangeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </LayoutGroup>
      </header>

      {/* Subtle Handoff Status Line */}
      <AnimatePresence>
        {handoffNotice && (
          <motion.div
            key={handoffNotice.proposalId}
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16 }}
            className="mt-5 flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-[14px]"
            style={{
              backgroundColor: 'var(--gr-emerald-soft)',
              borderColor: 'var(--gr-emerald-border)',
              color: 'var(--gr-ink-1)',
            }}
            role="status"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2
                className="h-4 w-4 shrink-0"
                style={{ color: 'var(--gr-emerald)' }}
              />
              <span>{handoffNotice.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setHandoffNotice(null)}
              aria-label="关闭提示"
              className="cursor-pointer rounded p-1 transition-colors hover:bg-[var(--gr-surface-hover)]"
              style={{ color: 'var(--gr-ink-2)' }}
            >
              <X className="h-4 w-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Stage (Generous 24px Spacing) */}
      <main className="min-w-0 pt-6">
        <AnimatePresence mode="wait">
          {activeTab === 'topology' && (
            <motion.div
              key="tab-topology"
              role="tabpanel"
              aria-label="推演过程与多轮自检"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
              className="space-y-6"
            >
              <CognitiveTopologyCanvas {...topologyProps} />
              <div
                className="border-t pt-6"
                style={{ borderColor: 'var(--gr-border)' }}
              >
                <CriticArenaPanel
                  state={streamState}
                  reasoningDepth={reasoningDepth}
                  onReasoningDepthChange={setReasoningDepth}
                  verificationTrace={activeTrace}
                  xray={xray}
                  onTriggerReplay={handleTriggerReplay}
                />
              </div>
            </motion.div>
          )}

          {activeTab === 'chronosim' && (
            <motion.div
              key="tab-chronosim"
              role="tabpanel"
              aria-label="排期推演沙盘"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
            >
              <ChronoSimSandbox
                goalId={activeGoalId}
                goals={goals}
                activeGoalId={activeGoalId}
                onSelectGoal={handleSelectGoal}
                demoMode={demoMode}
                reasoningDepth={reasoningDepth}
                onReasoningDepthChange={setReasoningDepth}
                xray={xray}
                onProposalCreated={handleProposalFromChronoSim}
                onSimulationChange={handleSimulationChange}
              />
            </motion.div>
          )}

          {activeTab === 'diff' && (
            <motion.div
              key="tab-diff"
              role="tabpanel"
              aria-label="安全确认单"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
            >
              <AtomicDiffVault
                proposal={activeProposal}
                goalId={activeGoalId}
                demoMode={demoMode}
                xray={xray}
                onConfirmed={handleProposalConfirmed}
                onProposalUpdated={handleProposalUpdated}
                onNavigateTab={handleNavigateTab}
              />
            </motion.div>
          )}

          {activeTab === 'timeline' && (
            <motion.div
              key="tab-timeline"
              role="tabpanel"
              aria-label="历史版本时光机"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
            >
              <AuditTimelineScrubber
                goalId={activeGoalId}
                demoMode={demoMode}
                xray={xray}
                onRollbackProposalCreated={handleRollbackProposalCreated}
                onTimelineLoaded={handleTimelineLoaded}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </section>
  );
}
