import { useCallback, useEffect, useId, useState, type KeyboardEvent } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  Layers,
  MessageSquareText,
  Network,
  Radar,
  ShieldCheck,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import { CognitiveTwinPanel } from './CognitiveTwinPanel';
import { EpisodicMemoryGraph } from './EpisodicMemoryGraph';
import { WeChatAgentDrawer } from './WeChatAgentDrawer';
import { TelemetryRadarInbox } from './TelemetryRadarInbox';
import { Sm2ReviewHub } from './Sm2ReviewHub';

export type AgentHubTab = 'twin' | 'memory' | 'wechat' | 'telemetry' | 'review';

export interface AgentHubSuggestedAction {
  type: string;
  goalId?: string | null;
  taskId?: string | null;
  payload?: Record<string, unknown>;
}

export interface AgentHubPanelProps {
  initialTab?: AgentHubTab;
  goalId?: string | null;
  calibrationEnabled?: boolean;
  onCalibrationChange?: (enabled: boolean) => void;
  onSuggestedAction?: (action: AgentHubSuggestedAction) => void;
  onProposalConfirmed?: (proposalId: string) => void;
  onLogConfirmed?: (recordId: string) => void;
}

interface HubTabItem {
  id: AgentHubTab;
  label: string;
  subtitle: string;
  icon: LucideIcon;
}

const HUB_TABS: readonly HubTabItem[] = [
  {
    id: 'twin',
    label: '认知孪生 & 巡检',
    subtitle: '24h 精力波形 · 乐观系数校准 · 主动巡检',
    icon: Activity,
  },
  {
    id: 'memory',
    label: '情景记忆图谱',
    subtitle: '可审计个人约束 · 漂移监测 · 物理遗忘',
    icon: Network,
  },
  {
    id: 'wechat',
    label: '个人微信 Agent',
    subtitle: 'iLink 绑定 / 离线模拟器 · 口令审批闭环',
    icon: MessageSquareText,
  },
  {
    id: 'telemetry',
    label: '外部遥测雷达',
    subtitle: 'GRTP-v1 安全暂存 · 人工确认入账',
    icon: Radar,
  },
  {
    id: 'review',
    label: 'SM-2 防遗忘',
    subtitle: '今日到期闪卡 · 0-5 熟练度动态间隔',
    icon: Layers,
  },
] as const;

export function AgentHubPanel({
  initialTab = 'twin',
  goalId = null,
  calibrationEnabled,
  onCalibrationChange,
  onSuggestedAction,
  onProposalConfirmed,
  onLogConfirmed,
}: AgentHubPanelProps) {
  const prefersReducedMotion = useReducedMotion();
  const baseId = useId();

  const [activeTab, setActiveTab] = useState<AgentHubTab>(initialTab);
  const [internalCalibration, setInternalCalibration] = useState(true);
  const [confirmedProposals, setConfirmedProposals] = useState(0);
  const [confirmedLogs, setConfirmedLogs] = useState(0);
  const [forgottenMemories, setForgottenMemories] = useState(0);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const effectiveCalibration = calibrationEnabled ?? internalCalibration;

  const handleCalibrationChange = useCallback(
    (enabled: boolean) => {
      if (calibrationEnabled === undefined) {
        setInternalCalibration(enabled);
      }
      onCalibrationChange?.(enabled);
    },
    [calibrationEnabled, onCalibrationChange],
  );

  const handleProposalConfirmed = useCallback(
    (proposalId: string) => {
      setConfirmedProposals((count) => count + 1);
      onProposalConfirmed?.(proposalId);
    },
    [onProposalConfirmed],
  );

  const handleLogConfirmed = useCallback(
    (recordId: string) => {
      setConfirmedLogs((count) => count + 1);
      onLogConfirmed?.(recordId);
    },
    [onLogConfirmed],
  );

  const handleMemoryForgotten = useCallback(() => {
    setForgottenMemories((count) => count + 1);
  }, []);

  const handleTabKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
      let nextIndex: number | null = null;
      if (event.key === 'ArrowRight') {
        nextIndex = (index + 1) % HUB_TABS.length;
      } else if (event.key === 'ArrowLeft') {
        nextIndex = (index - 1 + HUB_TABS.length) % HUB_TABS.length;
      } else if (event.key === 'Home') {
        nextIndex = 0;
      } else if (event.key === 'End') {
        nextIndex = HUB_TABS.length - 1;
      }
      if (nextIndex !== null) {
        event.preventDefault();
        const nextTab = HUB_TABS[nextIndex];
        setActiveTab(nextTab.id);
        const button = document.getElementById(`${baseId}-tab-${nextTab.id}`);
        button?.focus();
      }
    },
    [baseId],
  );

  const currentTabMeta = HUB_TABS.find((tab) => tab.id === activeTab) ?? HUB_TABS[0];
  const sessionActivityCount = confirmedProposals + confirmedLogs + forgottenMemories;

  return (
    <section
      aria-label="Personal Agent 中枢"
      className="gr-v2 flex min-w-0 flex-col rounded-[14px] border border-[var(--gr-border)] bg-[var(--gr-surface)] text-[var(--gr-text)] shadow-[0_1px_2px_rgba(17,17,19,0.04)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_1px_2px_rgba(0,0,0,0.28)]"
    >
      {/* 曜石高密度顶栏 */}
      <header className="shrink-0 rounded-t-[14px] border-b border-[var(--gr-border)] bg-[var(--gr-surface)] px-4 pb-3.5 pt-4 sm:px-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-[6px] border border-[var(--gr-info-border)] bg-[var(--gr-accent-soft)] px-2 py-0.5 text-[11px] font-medium tracking-wide text-[var(--gr-accent-ink)]">
                <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>Personal Agent Hub</span>
              </span>
              <span className="text-[11px] text-[var(--gr-text-muted)]">
                {currentTabMeta.subtitle}
              </span>
            </div>
            <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[var(--gr-text)]">
              个人代理认知与外部感知中枢
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-[8px] border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                effectiveCalibration
                  ? 'border-[var(--gr-success-border)] bg-[var(--gr-success-soft)] text-[var(--gr-success)]'
                  : 'border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] text-[var(--gr-text-secondary)]'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  effectiveCalibration ? 'bg-[var(--gr-success)]' : 'bg-[var(--gr-text-muted)]'
                }`}
                aria-hidden="true"
              />
              <span>{effectiveCalibration ? '乐观系数校准中' : '认知校准已暂停'}</span>
            </span>

            <span className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--gr-text-secondary)]">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[var(--gr-accent)]" aria-hidden="true" />
              <span>先审后写护栏</span>
              {sessionActivityCount > 0 ? (
                <span className="gr-v2-mono ml-0.5 rounded-[6px] bg-[var(--gr-accent-soft)] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[var(--gr-accent-ink)]">
                  已审 {sessionActivityCount}
                </span>
              ) : null}
            </span>
          </div>
        </div>

        {/* 5 模块高密度分段标签栏 */}
        <div
          role="tablist"
          aria-label="Personal Agent 模块切换"
          className="gr-v2-scroll mt-3.5 flex items-center gap-1 overflow-x-auto rounded-[10px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] p-1"
        >
          {HUB_TABS.map((tab, index) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            const tabId = `${baseId}-tab-${tab.id}`;
            const panelId = `${baseId}-panel-${tab.id}`;
            return (
              <button
                key={tab.id}
                id={tabId}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-controls={panelId}
                tabIndex={isActive ? 0 : -1}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
                className={`relative flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-[12px] font-medium whitespace-nowrap transition-colors ${
                  isActive
                    ? 'text-[var(--gr-text)]'
                    : 'text-[var(--gr-text-secondary)] hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]'
                }`}
              >
                {isActive ? (
                  <motion.span
                    layoutId={prefersReducedMotion ? undefined : `${baseId}-active-pill`}
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : { type: 'spring', stiffness: 460, damping: 36 }
                    }
                    className="pointer-events-none absolute inset-0 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--gr-surface)] shadow-xs dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                  />
                ) : null}
                <Icon
                  className={`relative z-10 h-3.5 w-3.5 shrink-0 ${
                    isActive ? 'text-[var(--gr-accent)]' : 'text-[var(--gr-text-muted)]'
                  }`}
                  aria-hidden="true"
                />
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* 模块主体容器：由外层页面容器统一纵向滚动，避免双滚动条与顶部裁剪 */}
      <div
        id={`${baseId}-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-${activeTab}`}
        className="min-w-0 flex-1 rounded-b-[14px] bg-[var(--gr-bg)] p-4 sm:p-5"
      >
        <motion.div
          key={activeTab}
          initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }
          }
        >
          {activeTab === 'twin' ? (
            <CognitiveTwinPanel
              goalId={goalId}
              calibrationEnabled={effectiveCalibration}
              onCalibrationChange={handleCalibrationChange}
              onSuggestedAction={onSuggestedAction}
            />
          ) : null}

          {activeTab === 'memory' ? (
            <EpisodicMemoryGraph
              goalId={goalId}
              onMemoryForgotten={handleMemoryForgotten}
            />
          ) : null}

          {activeTab === 'wechat' ? (
            <WeChatAgentDrawer
              goalId={goalId}
              onProposalConfirmed={handleProposalConfirmed}
            />
          ) : null}

          {activeTab === 'telemetry' ? (
            <TelemetryRadarInbox
              goalId={goalId}
              onLogConfirmed={handleLogConfirmed}
            />
          ) : null}

          {activeTab === 'review' ? <Sm2ReviewHub goalId={goalId} /> : null}
        </motion.div>
      </div>
    </section>
  );
}
