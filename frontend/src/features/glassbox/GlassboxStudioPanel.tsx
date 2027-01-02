import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import {
  Activity,
  CheckCircle2,
  Clock,
  Cpu,
  History,
  Layers,
  Monitor,
  Moon,
  Play,
  ShieldCheck,
  Sparkles,
  Square,
  Sun,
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
import { useGlassboxEventStream } from './glassboxEventReducer';
import type {
  ConfirmProposalResponse,
  ControlStepKey,
  GlassboxProposalDto,
  GoalRouteCustomEvent,
  GoalTimelineResponse,
  SimulateParetoResponse,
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
  shortLabel: string;
}

const STUDIO_TABS: readonly TabDescriptor[] = [
  { id: 'topology', label: '🧠 认知拓扑 & 审稿庭', shortLabel: '认知拓扑' },
  { id: 'chronosim', label: '⏱️ 时间坍缩沙盘 & MUS', shortLabel: '沙盘 & MUS' },
  { id: 'diff', label: '🛡️ 原子 Diff 审查库', shortLabel: '原子 Diff' },
  { id: 'timeline', label: '🎞️ 计划时光机', shortLabel: '计划时光机' },
];

export function GlassboxStudioPanel({
  goalId = 'goal_python_8w',
  goalTitle = '八周 Python 异步实战与工程交付',
  demoMode = resolveDefaultDemoMode(),
  defaultTab = 'topology',
  defaultTheme = 'obsidian',
  onThemeChange,
  externalEvents,
  initialProposal,
  onProposalConfirmed,
  className,
}: GlassboxStudioPanelProps) {
  const [activeTab, setActiveTab] = useState<GlassboxStudioTab>(defaultTab);
  const [themeMode, setThemeMode] = useState<GlassboxThemeMode>(defaultTheme);

  useEffect(() => {
    setActiveTab(defaultTab);
  }, [defaultTab]);

  useEffect(() => {
    setThemeMode(defaultTheme);
  }, [defaultTheme]);

  const handleThemeSelect = useCallback(
    (mode: GlassboxThemeMode) => {
      setThemeMode(mode);
      onThemeChange?.(mode);
    },
    [onThemeChange],
  );
  const [selectedStepKey, setSelectedStepKey] = useState<ControlStepKey>('critic_arena');
  const [activeProposal, setActiveProposal] = useState<GlassboxProposalDto>(
    () => initialProposal ?? getDefaultDemoProposal(goalId),
  );
  const [handoffNotice, setHandoffNotice] = useState<HandoffNotice | null>(null);
  const [lastSimulation, setLastSimulation] = useState<SimulateParetoResponse | null>(null);
  const [loadedTimeline, setLoadedTimeline] = useState<GoalTimelineResponse | null>(null);
  const [liveVersion, setLiveVersion] = useState<string>(
    () => initialProposal?.currentGoalVersion ?? initialProposal?.sourceVersion ?? 'sv-5',
  );
  const [lastConfirmation, setLastConfirmation] = useState<ConfirmProposalResponse | null>(null);

  useEffect(() => {
    if (initialProposal) {
      setActiveProposal(initialProposal);
      setLiveVersion(
        initialProposal.currentGoalVersion ?? initialProposal.sourceVersion,
      );
    }
  }, [initialProposal]);

  const handleSimulationChange = useCallback((res: SimulateParetoResponse) => {
    setLastSimulation(res);
    if (res.sourceVersion && !res._degradedFallback) {
      setLiveVersion(res.sourceVersion);
    }
  }, []);

  const handleTimelineLoaded = useCallback((timeline: GoalTimelineResponse) => {
    setLoadedTimeline(timeline);
    if (timeline.currentVersion && !timeline._degradedFallback) {
      setLiveVersion(timeline.currentVersion);
    }
  }, []);

  const {
    state: streamState,
    startDemoReplay,
    stopDemoReplay,
    isReplaying,
    replayStepIndex,
    replayTotalSteps,
  } = useGlassboxEventStream(externalEvents);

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
    if (proposal.currentGoalVersion) {
      setLiveVersion(proposal.currentGoalVersion);
    }
    setHandoffNotice({
      source: 'chronosim',
      proposalId: proposal.proposalId,
      message: `已从时间坍缩沙盘锁定生成待审提案 ${proposal.proposalId}，请审查 6 维确定性护栏并执行原子确认写入。`,
    });
    setActiveTab('diff');
  }, []);

  const handleRollbackProposalCreated = useCallback((proposal: GlassboxProposalDto) => {
    setActiveProposal(proposal);
    if (proposal.currentGoalVersion) {
      setLiveVersion(proposal.currentGoalVersion);
    }
    setHandoffNotice({
      source: 'timeline',
      proposalId: proposal.proposalId,
      message: `已从计划时光机生成安全回滚提案 ${proposal.proposalId}（所有 COMPLETED 已完成任务已强锁 KEEP 保护）。`,
    });
    setActiveTab('diff');
  }, []);

  const handleProposalUpdated = useCallback((updated: GlassboxProposalDto) => {
    setActiveProposal(updated);
    if (updated.currentGoalVersion) {
      setLiveVersion(updated.currentGoalVersion);
    }
  }, []);

  const handleProposalConfirmed = useCallback(
    (response: ConfirmProposalResponse) => {
      setLastConfirmation(response);
      setLiveVersion(response.currentVersion);
      setActiveProposal((prev) => ({
        ...prev,
        status: response.status === 'APPLIED' ? 'APPLIED' : prev.status,
        currentGoalVersion: response.currentVersion,
      }));
      onProposalConfirmed?.(response);
    },
    [onProposalConfirmed],
  );

  const telemetrySummary = useMemo(() => {
    const solverStatus =
      lastSimulation?.solverStatus ?? streamState.solverTelemetry?.solverStatus ?? 'OPTIMAL';
    const solveMs = lastSimulation?.solveTimeMs ?? streamState.solverTelemetry?.solveTimeMs ?? 34;
    const latestCritic = streamState.latestCritic;
    const guardrails = activeProposal.guardrails;
    const passCount = guardrails.checks.filter((c) => c.status === 'pass').length;
    const totalChecks = guardrails.checks.length;
    const changedDiffs = activeProposal.diffs.filter((d) => d.operation !== 'KEEP').length;

    return {
      solverStatus,
      solveMs,
      criticScore: latestCritic ? latestCritic.overallScore : isReplaying ? null : 89,
      criticStatus: latestCritic?.status ?? (isReplaying ? null : 'approve'),
      criticPassScore: latestCritic?.passScore ?? 78,
      criticRounds: streamState.criticRounds.length,
      guardrailOverall: guardrails.overall,
      passCount,
      totalChecks,
      changedDiffs,
    };
  }, [activeProposal, isReplaying, lastSimulation, streamState]);

  const tabBadge = useCallback(
    (tabId: GlassboxStudioTab): { text: string; tone: 'cyan' | 'emerald' | 'amber' | 'crimson' } => {
      switch (tabId) {
        case 'topology':
          return isReplaying
            ? { text: `LIVE ${replayStepIndex}/${replayTotalSteps}`, tone: 'cyan' }
            : {
                text: `R${Math.max(1, telemetrySummary.criticRounds)} · ${telemetrySummary.criticScore ?? 89}分`,
                tone: 'emerald',
              };
        case 'chronosim':
          return telemetrySummary.solverStatus === 'INFEASIBLE'
            ? { text: 'MUS X-RAY', tone: 'crimson' }
            : { text: `${telemetrySummary.solverStatus} ${telemetrySummary.solveMs}ms`, tone: 'cyan' };
        case 'diff':
          if (activeProposal.status === 'APPLIED') {
            return { text: `已落库 ${liveVersion}`, tone: 'emerald' };
          }
          if (telemetrySummary.guardrailOverall === 'blocked') {
            return { text: 'L3 拦截', tone: 'crimson' };
          }
          return { text: `${telemetrySummary.changedDiffs} 项待审`, tone: 'amber' };
        case 'timeline': {
          const frameList = loadedTimeline?.frames;
          if (frameList && frameList.length > 0) {
            const first = frameList[0].sourceVersion;
            const last = frameList[frameList.length - 1].sourceVersion;
            return {
              text: first === last ? first : `${first}..${last}`,
              tone: 'cyan',
            };
          }
          return { text: 'sv-1..sv-6', tone: 'cyan' };
        }
      }
    },
    [
      activeProposal.status,
      isReplaying,
      liveVersion,
      loadedTimeline?.frames,
      replayStepIndex,
      replayTotalSteps,
      telemetrySummary,
    ],
  );

  const badgeToneStyle = (tone: 'cyan' | 'emerald' | 'amber' | 'crimson') => {
    switch (tone) {
      case 'cyan':
        return {
          backgroundColor: 'var(--gb-cyan-soft)',
          color: 'var(--gb-cyan)',
          borderColor: 'color-mix(in oklab, var(--gb-cyan) 32%, transparent)',
        };
      case 'emerald':
        return {
          backgroundColor: 'var(--gb-emerald-soft)',
          color: 'var(--gb-emerald)',
          borderColor: 'color-mix(in oklab, var(--gb-emerald) 32%, transparent)',
        };
      case 'amber':
        return {
          backgroundColor: 'var(--gb-amber-soft)',
          color: 'var(--gb-amber)',
          borderColor: 'color-mix(in oklab, var(--gb-amber) 32%, transparent)',
        };
      case 'crimson':
        return {
          backgroundColor: 'var(--gb-crimson-soft)',
          color: 'var(--gb-crimson)',
          borderColor: 'color-mix(in oklab, var(--gb-crimson) 38%, transparent)',
        };
    }
  };

  return (
    <section
      className={cn(
        'gb-studio gb-dot-grid relative w-full rounded-[16px] border p-4 sm:p-5 lg:p-6 transition-colors duration-200',
        className,
      )}
      style={{
        borderColor: 'var(--gb-border-strong)',
        boxShadow: 'var(--gb-shadow-card)',
      }}
      data-gb-theme={themeMode}
      data-testid="glassbox-studio-root"
      aria-label="GoalRoute 神经符号白盒可视化演播室"
    >
      {/* Top Studio Command Bar */}
      <header
        className="gb-card gb-card-sheen mb-4 flex flex-col gap-4 p-4 sm:p-5"
        style={{ borderColor: 'var(--gb-border-strong)' }}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="gb-eyebrow inline-flex items-center gap-1.5">
                <span
                  className={cn(
                    'inline-block h-2 w-2 rounded-full',
                    isReplaying && 'gb-pulse-ring',
                  )}
                  style={{
                    backgroundColor: isReplaying ? 'var(--gb-cyan)' : 'var(--gb-emerald)',
                  }}
                />
                NEURO-SYMBOLIC GLASSBOX STUDIO
              </span>
              <span
                className="gb-nums inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
                style={{
                  borderColor: 'var(--gb-border)',
                  backgroundColor: 'var(--gb-surface-subtle)',
                  color: 'var(--gb-text-secondary)',
                }}
              >
                <Layers className="h-3 w-3" />
                {goalId}
              </span>
              <span
                className="gb-nums inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold"
                style={badgeToneStyle(lastConfirmation ? 'emerald' : 'cyan')}
              >
                HEAD {liveVersion}
              </span>
              {demoMode ? (
                <span
                  className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
                  style={{
                    borderColor: 'var(--gb-border)',
                    backgroundColor: 'var(--gb-violet-soft)',
                    color: 'var(--gb-violet)',
                  }}
                >
                  <Sparkles className="h-3 w-3" />
                  高保真本地求解引擎
                </span>
              ) : (
                <span
                  className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
                  style={{
                    borderColor:
                      'color-mix(in oklab, var(--gb-emerald) 38%, transparent)',
                    backgroundColor: 'var(--gb-emerald-soft)',
                    color: 'var(--gb-emerald)',
                  }}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: 'var(--gb-emerald)' }}
                  />
                  实时后端引擎 · LIVE API
                </span>
              )}
            </div>

            <h2
              className="truncate text-lg font-semibold tracking-tight sm:text-xl"
              style={{ color: 'var(--gb-text)' }}
            >
              {goalTitle} · 神经符号白盒演播室
            </h2>
            <p className="text-xs sm:text-[13px]" style={{ color: 'var(--gb-text-secondary)' }}>
              全链路透视 LLM 规划草案 × CP-SAT 整数规划求解 × 红蓝 Critic 对抗审稿 × 6 维护栏与单事务 CAS 原子落库
            </p>
          </div>

          {/* Right Global Controls: Replay + Theme Switcher */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleTriggerReplay}
              className={cn(
                'gb-shimmer-btn inline-flex items-center gap-1.5 rounded-[10px] border px-3.5 py-2 text-xs font-semibold tracking-tight transition-all cursor-pointer',
                isReplaying && 'gb-border-beam',
              )}
              style={{
                backgroundColor: isReplaying ? 'var(--gb-amber-soft)' : 'var(--gb-cyan-soft)',
                borderColor: isReplaying ? 'var(--gb-amber)' : 'var(--gb-cyan)',
                color: isReplaying ? 'var(--gb-amber)' : 'var(--gb-cyan)',
              }}
            >
              {isReplaying ? (
                <>
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span>停止重放</span>
                  <span className="gb-nums ml-0.5 opacity-90">
                    {replayStepIndex}/{replayTotalSteps}
                  </span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 fill-current" />
                  <span>⚡ 演示重放</span>
                </>
              )}
            </button>

            <div
              className="inline-flex items-center rounded-[10px] border p-0.5"
              style={{
                borderColor: 'var(--gb-border-strong)',
                backgroundColor: 'var(--gb-surface-subtle)',
              }}
              role="group"
              aria-label="演播室主题切换"
            >
              {(
                [
                  { id: 'obsidian', label: '曜石暗色', Icon: Moon },
                  { id: 'light', label: '明亮浅色', Icon: Sun },
                  { id: 'auto', label: '跟随主站', Icon: Monitor },
                ] as const
              ).map(({ id, label, Icon }) => {
                const active = themeMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleThemeSelect(id)}
                    className="inline-flex items-center gap-1 rounded-[8px] px-2.5 py-1.5 text-[11px] font-medium transition-colors cursor-pointer"
                    style={{
                      backgroundColor: active ? 'var(--gb-surface-elevated)' : 'transparent',
                      color: active ? 'var(--gb-text)' : 'var(--gb-text-muted)',
                      boxShadow: active ? 'inset 0 1px 0 0 var(--gb-specular-top)' : 'none',
                    }}
                  >
                    <Icon className="h-3 w-3" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Compact Telemetry Strip */}
        <div
          className="grid grid-cols-2 gap-2 border-t pt-3 sm:grid-cols-4"
          style={{ borderColor: 'var(--gb-border)' }}
        >
          <button
            type="button"
            onClick={() => setActiveTab('topology')}
            className="flex min-w-0 items-center justify-between gap-2 rounded-[10px] border px-3 py-2 text-left transition-colors cursor-pointer"
            style={{
              borderColor: 'var(--gb-border)',
              backgroundColor: 'var(--gb-surface-subtle)',
            }}
          >
            <div className="min-w-0">
              <div className="gb-eyebrow flex items-center gap-1">
                <Activity className="h-3 w-3" />
                CRITIC 审稿庭
              </div>
              <div
                className="gb-nums mt-0.5 text-sm font-semibold"
                style={{
                  color:
                    telemetrySummary.criticScore === null
                      ? 'var(--gb-cyan)'
                      : telemetrySummary.criticStatus === 'revise'
                        ? 'var(--gb-amber)'
                        : 'var(--gb-emerald)',
                }}
              >
                {telemetrySummary.criticScore === null
                  ? '待审稿'
                  : `${telemetrySummary.criticScore} / ${telemetrySummary.criticPassScore}`}
              </div>
            </div>
            <span className="gb-nums shrink-0 text-[11px]" style={{ color: 'var(--gb-text-muted)' }}>
              {telemetrySummary.criticScore === null
                ? '推演中'
                : telemetrySummary.criticStatus === 'revise'
                  ? `R${Math.max(1, telemetrySummary.criticRounds)} 驳回`
                  : streamState.revisionLoops > 0
                    ? `Rev #${streamState.revisionLoops}`
                    : 'PASS'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('chronosim')}
            className="flex items-center justify-between rounded-[10px] border px-3 py-2 text-left transition-colors cursor-pointer"
            style={{
              borderColor: 'var(--gb-border)',
              backgroundColor: 'var(--gb-surface-subtle)',
            }}
          >
            <div className="min-w-0">
              <div className="gb-eyebrow flex items-center gap-1">
                <Cpu className="h-3 w-3" />
                CP-SAT 求解器
              </div>
              <div
                className="gb-nums mt-0.5 text-sm font-semibold"
                style={{
                  color:
                    telemetrySummary.solverStatus === 'INFEASIBLE'
                      ? 'var(--gb-crimson)'
                      : 'var(--gb-cyan)',
                }}
              >
                {telemetrySummary.solverStatus}
              </div>
            </div>
            <span className="gb-nums text-[11px]" style={{ color: 'var(--gb-text-muted)' }}>
              {telemetrySummary.solveMs}ms
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('diff')}
            className="flex min-w-0 items-center justify-between gap-2 rounded-[10px] border px-3 py-2 text-left transition-colors cursor-pointer"
            style={{
              borderColor: 'var(--gb-border)',
              backgroundColor: 'var(--gb-surface-subtle)',
            }}
          >
            <div className="min-w-0 shrink-0">
              <div className="gb-eyebrow flex items-center gap-1">
                <ShieldCheck className="h-3 w-3" />
                确定性护栏
              </div>
              <div
                className="gb-nums mt-0.5 text-sm font-semibold"
                style={{
                  color:
                    telemetrySummary.guardrailOverall === 'blocked'
                      ? 'var(--gb-crimson)'
                      : telemetrySummary.guardrailOverall === 'warn'
                        ? 'var(--gb-amber)'
                        : 'var(--gb-emerald)',
                }}
              >
                {telemetrySummary.passCount}/{telemetrySummary.totalChecks} PASS
              </div>
            </div>
            <span
              className="gb-nums max-w-[130px] truncate text-[11px]"
              style={{ color: 'var(--gb-text-muted)' }}
              title={activeProposal.proposalId}
            >
              {activeProposal.proposalId}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('timeline')}
            className="flex items-center justify-between rounded-[10px] border px-3 py-2 text-left transition-colors cursor-pointer"
            style={{
              borderColor: 'var(--gb-border)',
              backgroundColor: 'var(--gb-surface-subtle)',
            }}
          >
            <div className="min-w-0">
              <div className="gb-eyebrow flex items-center gap-1">
                <History className="h-3 w-3" />
                审计版本链
              </div>
              <div className="gb-nums mt-0.5 text-sm font-semibold" style={{ color: 'var(--gb-text)' }}>
                {liveVersion}
              </div>
            </div>
            <span className="gb-nums flex items-center gap-1 text-[11px]" style={{ color: 'var(--gb-text-muted)' }}>
              <Clock className="h-3 w-3" />
              {loadedTimeline ? `${loadedTimeline.frames.length} 帧可溯` : '6 帧可溯'}
            </span>
          </button>
        </div>

        {/* 4 Top Navigation Pill Tabs with Motion layoutId Sliding Pill */}
        <LayoutGroup id="gb-studio-tabs">
          <nav
            role="tablist"
            aria-label="白盒演播室引擎切换"
            className="grid grid-cols-1 gap-1.5 rounded-[12px] border p-1.5 sm:grid-cols-2 lg:grid-cols-4"
            style={{
              borderColor: 'var(--gb-border)',
              backgroundColor: 'var(--gb-bg)',
            }}
          >
            {STUDIO_TABS.map((tab) => {
              const isSelected = activeTab === tab.id;
              const badge = tabBadge(tab.id);
              return (
                <button
                  key={tab.id}
                  role="tab"
                  type="button"
                  aria-selected={isSelected}
                  onClick={() => setActiveTab(tab.id)}
                  className="relative flex items-center justify-between gap-2 rounded-[9px] px-3 py-2 text-left text-xs font-medium transition-colors cursor-pointer"
                  style={{
                    color: isSelected ? 'var(--gb-text)' : 'var(--gb-text-secondary)',
                  }}
                >
                  {isSelected && (
                    <motion.span
                      layoutId="gb-active-tab"
                      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                      className="absolute inset-0 rounded-[9px] border"
                      style={{
                        backgroundColor: 'var(--gb-surface-elevated)',
                        borderColor: 'var(--gb-border-strong)',
                        boxShadow: 'inset 0 1px 0 0 var(--gb-specular-top)',
                      }}
                    />
                  )}
                  <span className="relative z-10 truncate font-semibold tracking-tight">
                    {tab.label}
                  </span>
                  <span
                    className="gb-nums relative z-10 shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold"
                    style={badgeToneStyle(badge.tone)}
                  >
                    {badge.text}
                  </span>
                </button>
              );
            })}
          </nav>
        </LayoutGroup>
      </header>

      {/* Cross-Module Proposal Handoff Banner */}
      <AnimatePresence>
        {handoffNotice && (
          <motion.div
            key={handoffNotice.proposalId}
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="mb-4 flex items-center justify-between gap-3 rounded-[12px] border px-4 py-2.5 text-xs"
            style={{
              backgroundColor: 'var(--gb-emerald-soft)',
              borderColor: 'var(--gb-emerald)',
              color: 'var(--gb-text)',
            }}
            role="status"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: 'var(--gb-emerald)' }} />
              <span>{handoffNotice.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setHandoffNotice(null)}
              aria-label="关闭跨模块联动提示"
              className="rounded-md p-1 opacity-75 transition-opacity hover:opacity-100 cursor-pointer"
              style={{ color: 'var(--gb-text)' }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Studio Stage */}
      <main className="min-w-0">
        <AnimatePresence mode="wait">
          {activeTab === 'topology' && (
            <motion.div
              key="tab-topology"
              role="tabpanel"
              aria-label="演播室面板：认知拓扑与红蓝审稿庭"
              initial={{ opacity: 0, y: 5 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-4"
            >
              <CognitiveTopologyCanvas
                state={streamState}
                selectedStepKey={selectedStepKey}
                onSelectStep={setSelectedStepKey}
              />
              <CriticArenaPanel
                state={streamState}
                onTriggerReplay={handleTriggerReplay}
              />
            </motion.div>
          )}

          {activeTab === 'chronosim' && (
            <motion.div
              key="tab-chronosim"
              role="tabpanel"
              aria-label="演播室面板：时间坍缩沙盘与 MUS 冲突诊断"
              initial={{ opacity: 0, y: 5 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            >
              <ChronoSimSandbox
                goalId={goalId}
                demoMode={demoMode}
                onProposalCreated={handleProposalFromChronoSim}
                onSimulationChange={handleSimulationChange}
              />
            </motion.div>
          )}

          {activeTab === 'diff' && (
            <motion.div
              key="tab-diff"
              role="tabpanel"
              aria-label="演播室面板：原子 Diff 审查库"
              initial={{ opacity: 0, y: 5 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            >
              <AtomicDiffVault
                proposal={activeProposal}
                goalId={goalId}
                demoMode={demoMode}
                onProposalUpdated={handleProposalUpdated}
                onConfirmed={handleProposalConfirmed}
              />
            </motion.div>
          )}

          {activeTab === 'timeline' && (
            <motion.div
              key="tab-timeline"
              role="tabpanel"
              aria-label="演播室面板：计划时光机"
              initial={{ opacity: 0, y: 5 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            >
              <AuditTimelineScrubber
                goalId={goalId}
                demoMode={demoMode}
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
