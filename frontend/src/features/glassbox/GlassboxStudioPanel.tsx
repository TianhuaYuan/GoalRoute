import { useCallback, useEffect, useMemo, useState, type ComponentType } from 'react';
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
import { getDefaultDemoProposal, resolveDefaultDemoMode } from './api';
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
  { id: 'diff', label: '变更确认', Icon: FileDiff },
  { id: 'timeline', label: '历史版本时光机', Icon: History },
];

export function GlassboxStudioPanel({
  goalId = 'goal_python_8w',
  goalTitle = '八周工程实战与交付计划',
  demoMode = resolveDefaultDemoMode(),
  defaultTab = 'topology',
  defaultTheme,
  externalEvents,
  initialProposal,
  onProposalConfirmed,
  className,
}: GlassboxStudioPanelProps) {
  const [activeTab, setActiveTab] = useState<GlassboxStudioTab>(defaultTab);
  const [selectedStepKey, setSelectedStepKey] = useState<ControlStepKey>('critic_arena');
  const [reasoningDepth, setReasoningDepth] = useState<ReasoningDepth>('balanced');
  const [latestSimulation, setLatestSimulation] = useState<SimulateParetoResponse | null>(
    null,
  );
  const [activeProposal, setActiveProposal] = useState<GlassboxProposalDto | null>(() => {
    if (initialProposal !== undefined) return initialProposal;
    return demoMode ? getDefaultDemoProposal(goalId) : null;
  });
  const [handoffNotice, setHandoffNotice] = useState<HandoffNotice | null>(null);
  const [liveVersion, setLiveVersion] = useState<string | null>(
    () => initialProposal?.currentGoalVersion ?? initialProposal?.sourceVersion ?? null,
  );

  const { xray, toggleXray } = useXrayMode();

  const resolvedThemeAttr: GlassboxThemeMode = defaultTheme ?? 'auto';

  useEffect(() => {
    setActiveTab(defaultTab);
  }, [defaultTab]);

  useEffect(() => {
    if (initialProposal !== undefined) {
      setActiveProposal(initialProposal);
      setLiveVersion(
        initialProposal?.currentGoalVersion ?? initialProposal?.sourceVersion ?? null,
      );
      return;
    }
    setActiveProposal(demoMode ? getDefaultDemoProposal(goalId) : null);
    setLatestSimulation(null);
  }, [demoMode, goalId, initialProposal]);

  const {
    state: streamState,
    startDemoReplay,
    stopDemoReplay,
    isReplaying,
    replayStepIndex,
    replayTotalSteps,
  } = useGlassboxEventStream(externalEvents);

  const handleSimulationChange = useCallback((res: SimulateParetoResponse | null) => {
    setLatestSimulation(res);
    if (res?.sourceVersion && !res._degradedFallback) {
      setLiveVersion(res.sourceVersion);
    }
  }, []);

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

  const handleProposalFromChronoSim = useCallback((proposal: GlassboxProposalDto) => {
    setActiveProposal(proposal);
    if (proposal.currentGoalVersion ?? proposal.sourceVersion) {
      setLiveVersion(proposal.currentGoalVersion ?? proposal.sourceVersion);
    }
    setHandoffNotice({
      source: 'chronosim',
      proposalId: proposal.proposalId,
      message: '已生成待确认排程变更，请核对调整项后确认写入。',
    });
    setActiveTab('diff');
  }, []);

  const handleRollbackProposalCreated = useCallback((proposal: GlassboxProposalDto) => {
    setActiveProposal(proposal);
    if (proposal.currentGoalVersion ?? proposal.sourceVersion) {
      setLiveVersion(proposal.currentGoalVersion ?? proposal.sourceVersion);
    }
    setHandoffNotice({
      source: 'timeline',
      proposalId: proposal.proposalId,
      message: '已生成安全回滚提案，所有已完成任务均已自动锁定保留。',
    });
    setActiveTab('diff');
  }, []);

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
  }, [isReplaying, latestSimulation?.verificationTrace, reasoningDepth, streamState]);

  const pendingChangeCount = useMemo(() => {
    if (!activeProposal || activeProposal.status !== 'PENDING_REVIEW') return 0;
    return activeProposal.diffs.filter((d) => d.operation !== 'KEEP').length;
  }, [activeProposal]);

  return (
    <section
      className={cn(
        'gb-studio relative w-full rounded-xl border p-6 transition-colors duration-150',
        className,
      )}
      style={{
        borderColor: 'var(--gb-border)',
        backgroundColor: 'var(--gb-bg)',
      }}
      data-gb-theme={resolvedThemeAttr}
      data-xray={xray ? 'true' : 'false'}
      data-testid="glassbox-studio-root"
      aria-label="排程推演工作台"
    >
      {/* Minimal 1-Line Header + Calm Segmented Navigation */}
      <header
        className="flex flex-col gap-5 border-b pb-5"
        style={{ borderColor: 'var(--gb-border)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <h2
              className="truncate text-[16px] font-semibold tracking-tight"
              style={{ color: 'var(--gb-text)' }}
            >
              {goalTitle}
            </h2>
            {xray && liveVersion && (
              <span
                className="gb-nums shrink-0 rounded-md border px-2 py-0.5 text-[11px]"
                style={{
                  borderColor: 'var(--gb-border-strong)',
                  backgroundColor: 'var(--gb-surface)',
                  color: 'var(--gb-text-secondary)',
                }}
              >
                {liveVersion}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleTriggerReplay}
              className="gb-btn-ghost h-8 px-3 text-xs"
            >
              {isReplaying ? (
                <>
                  <Square className="h-4 w-4" />
                  <span>停止重放</span>
                  <span className="gb-nums opacity-80">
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
              className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors"
              style={{
                borderColor: xray
                  ? 'color-mix(in oklch, var(--gb-cyan) 44%, var(--gb-border))'
                  : 'var(--gb-border)',
                backgroundColor: xray ? 'var(--gb-cyan-soft)' : 'transparent',
                color: xray ? 'var(--gb-cyan)' : 'var(--gb-text-secondary)',
              }}
            >
              <Eye className="h-4 w-4" />
              <span>查看技术内核</span>
              <kbd
                className="gb-nums rounded border px-1 py-0.5 text-[10px] leading-none"
                style={{
                  borderColor: xray
                    ? 'color-mix(in oklch, var(--gb-cyan) 36%, transparent)'
                    : 'var(--gb-border-strong)',
                  color: xray ? 'var(--gb-cyan)' : 'var(--gb-text-muted)',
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
            className="flex flex-wrap items-center gap-1"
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
                  className="relative inline-flex cursor-pointer items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors"
                  style={{
                    color: isSelected ? 'var(--gb-text)' : 'var(--gb-text-secondary)',
                  }}
                >
                  {isSelected && (
                    <motion.span
                      layoutId="gb-active-tab"
                      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                      className="absolute inset-0 rounded-lg border"
                      style={{
                        backgroundColor: 'var(--gb-surface-elevated)',
                        borderColor: 'var(--gb-border-strong)',
                      }}
                    />
                  )}
                  <Icon className="relative z-10 h-4 w-4" />
                  <span className="relative z-10">{label}</span>
                  {id === 'diff' && pendingChangeCount > 0 && (
                    <span
                      className="gb-nums relative z-10 rounded-full px-1.5 py-0.5 text-[10px] font-medium leading-none"
                      style={{
                        backgroundColor: 'var(--gb-amber-soft)',
                        color: 'var(--gb-amber)',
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
            className="mt-5 flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-xs"
            style={{
              backgroundColor: 'var(--gb-emerald-soft)',
              borderColor: 'color-mix(in oklch, var(--gb-emerald) 32%, transparent)',
              color: 'var(--gb-text)',
            }}
            role="status"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2
                className="h-4 w-4 shrink-0"
                style={{ color: 'var(--gb-emerald)' }}
              />
              <span>{handoffNotice.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setHandoffNotice(null)}
              aria-label="关闭提示"
              className="cursor-pointer rounded p-1 opacity-70 transition-opacity hover:opacity-100"
              style={{ color: 'var(--gb-text)' }}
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
              aria-label="推演过程与红蓝对抗自检"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
              className="space-y-6"
            >
              <CognitiveTopologyCanvas
                state={streamState}
                selectedStepKey={selectedStepKey}
                onSelectStep={setSelectedStepKey}
                verificationTrace={activeTrace}
                xray={xray}
              />
              <div className="border-t pt-6" style={{ borderColor: 'var(--gb-border)' }}>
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
                goalId={goalId}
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
              aria-label="变更确认"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
            >
              <AtomicDiffVault
                proposal={activeProposal}
                goalId={goalId}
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
                goalId={goalId}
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
