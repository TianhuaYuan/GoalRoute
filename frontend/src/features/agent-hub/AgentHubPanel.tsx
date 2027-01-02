import {
  useCallback,
  useEffect,
  useId,
  useState,
  type KeyboardEvent,
} from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  BookOpen,
  Cpu,
  Inbox,
  MessageSquareText,
  Network,
  Plug,
  ShieldCheck,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import { CognitiveTwinPanel } from './CognitiveTwinPanel';
import { DreamSkillsPanel } from './DreamSkillsPanel';
import { EpisodicMemoryGraph } from './EpisodicMemoryGraph';
import { McpConnectPanel } from './McpConnectPanel';
import { Sm2ReviewHub } from './Sm2ReviewHub';
import { TelemetryRadarInbox } from './TelemetryRadarInbox';
import { WeChatAgentDrawer } from './WeChatAgentDrawer';

export type AgentHubTab =
  | 'twin'
  | 'skills'
  | 'wechat'
  | 'telemetry'
  | 'mcp'
  | 'memory'
  | 'review';

type PrimaryHubTab = 'twin' | 'skills' | 'wechat' | 'telemetry' | 'mcp';
type TwinSubTab = 'energy' | 'memory';
type TelemetrySubTab = 'inbox' | 'review';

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

interface HubNavItem {
  id: PrimaryHubTab;
  label: string;
  subtitle: string;
  icon: LucideIcon;
}

const HUB_NAV_ITEMS: readonly HubNavItem[] = [
  {
    id: 'twin',
    label: '认知与复盘',
    subtitle: '精力节律、主动提醒与个人记忆图谱',
    icon: Activity,
  },
  {
    id: 'skills',
    label: '个人方法卡',
    subtitle: '从近期执行中自动提炼你的专属高效方法',
    icon: Sparkles,
  },
  {
    id: 'wechat',
    label: '微信助手',
    subtitle: '在微信里汇报进展、收主动提醒与确认调整',
    icon: MessageSquareText,
  },
  {
    id: 'telemetry',
    label: '外部进展与复习',
    subtitle: '外部进展先确认再入账，趁遗忘前巩固知识点',
    icon: Inbox,
  },
  {
    id: 'mcp',
    label: '连接其他 AI',
    subtitle: '让 Cursor、Claude Desktop 等工具安全访问你的目标',
    icon: Plug,
  },
] as const;

function resolveInitialNavigation(tab: AgentHubTab): {
  primary: PrimaryHubTab;
  twinSub: TwinSubTab;
  telemetrySub: TelemetrySubTab;
} {
  switch (tab) {
    case 'memory':
      return { primary: 'twin', twinSub: 'memory', telemetrySub: 'inbox' };
    case 'review':
      return { primary: 'telemetry', twinSub: 'energy', telemetrySub: 'review' };
    case 'skills':
      return { primary: 'skills', twinSub: 'energy', telemetrySub: 'inbox' };
    case 'wechat':
      return { primary: 'wechat', twinSub: 'energy', telemetrySub: 'inbox' };
    case 'telemetry':
      return { primary: 'telemetry', twinSub: 'energy', telemetrySub: 'inbox' };
    case 'mcp':
      return { primary: 'mcp', twinSub: 'energy', telemetrySub: 'inbox' };
    case 'twin':
    default:
      return { primary: 'twin', twinSub: 'energy', telemetrySub: 'inbox' };
  }
}

function readXrayMode(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.dataset.xray === 'true';
}

function useXrayMode(): boolean {
  const [xray, setXray] = useState<boolean>(() => readXrayMode());

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const sync = () => setXray(readXrayMode());
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-xray'],
    });
    return () => observer.disconnect();
  }, []);

  return xray;
}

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
  const xrayMode = useXrayMode();

  const initialNav = resolveInitialNavigation(initialTab);
  const [activeTab, setActiveTab] = useState<PrimaryHubTab>(initialNav.primary);
  const [twinSub, setTwinSub] = useState<TwinSubTab>(initialNav.twinSub);
  const [telemetrySub, setTelemetrySub] = useState<TelemetrySubTab>(
    initialNav.telemetrySub,
  );

  const [internalCalibration, setInternalCalibration] = useState(true);
  const [confirmedProposals, setConfirmedProposals] = useState(0);
  const [confirmedLogs, setConfirmedLogs] = useState(0);
  const [forgottenMemories, setForgottenMemories] = useState(0);

  useEffect(() => {
    const resolved = resolveInitialNavigation(initialTab);
    setActiveTab(resolved.primary);
    if (initialTab === 'memory' || initialTab === 'twin') {
      setTwinSub(resolved.twinSub);
    }
    if (initialTab === 'review' || initialTab === 'telemetry') {
      setTelemetrySub(resolved.telemetrySub);
    }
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
        nextIndex = (index + 1) % HUB_NAV_ITEMS.length;
      } else if (event.key === 'ArrowLeft') {
        nextIndex = (index - 1 + HUB_NAV_ITEMS.length) % HUB_NAV_ITEMS.length;
      } else if (event.key === 'Home') {
        nextIndex = 0;
      } else if (event.key === 'End') {
        nextIndex = HUB_NAV_ITEMS.length - 1;
      }
      if (nextIndex !== null) {
        event.preventDefault();
        const nextTab = HUB_NAV_ITEMS[nextIndex];
        setActiveTab(nextTab.id);
        const button = document.getElementById(`${baseId}-tab-${nextTab.id}`);
        button?.focus();
      }
    },
    [baseId],
  );

  const currentTabMeta =
    HUB_NAV_ITEMS.find((tab) => tab.id === activeTab) ?? HUB_NAV_ITEMS[0];
  const sessionActivityCount =
    confirmedProposals + confirmedLogs + forgottenMemories;

  return (
    <section
      aria-label="个人副脑"
      className="gr-v2 flex min-w-0 flex-col bg-transparent text-[var(--gr-text)]"
    >
      {/* 极简去套娃顶栏：人话主标题 + 单行细线下划线导航 */}
      <header className="shrink-0">
        <div className="flex flex-wrap items-baseline justify-between gap-3 pb-3">
          <div className="flex min-w-0 flex-wrap items-baseline gap-2.5">
            <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-[var(--gr-text)]">
              个人副脑
            </h2>
            <span className="text-[12.5px] text-[var(--gr-text-secondary)]">
              {currentTabMeta.subtitle}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
            <span className="inline-flex items-center gap-1.5 text-[var(--gr-text-secondary)]">
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{
                  backgroundColor: effectiveCalibration
                    ? 'var(--gr-emerald)'
                    : 'var(--gr-text-muted)',
                }}
                aria-hidden="true"
              />
              <span>
                {effectiveCalibration ? '时间校准开启' : '时间校准暂停'}
              </span>
            </span>

            <span className="text-[var(--gr-border-strong)]" aria-hidden="true">
              ·
            </span>

            <span className="inline-flex items-center gap-1 text-[var(--gr-text-secondary)]">
              <ShieldCheck
                className="h-3.5 w-3.5 text-[var(--gr-cyan)]"
                aria-hidden="true"
              />
              <span>先审后写</span>
              {sessionActivityCount > 0 ? (
                <span className="gr-v2-nums font-semibold text-[var(--gr-text)]">
                  · 已审 {sessionActivityCount}
                </span>
              ) : null}
            </span>

            {xrayMode ? (
              <span className="gr-v2-mono inline-flex items-center gap-1 rounded-[var(--gr-r-full)] border border-[var(--gr-cyan-border)] bg-[var(--gr-cyan-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--gr-accent-ink)]">
                <Cpu className="h-3 w-3" aria-hidden="true" />
                <span>X-RAY</span>
              </span>
            ) : null}
          </div>
        </div>

        {/* 单行极简下划线导航（无外包盒套娃） */}
        <nav
          role="tablist"
          aria-label="个人副脑导航"
          className="gr-v2-scroll flex items-center gap-5 overflow-x-auto border-b border-[var(--gr-border)]"
        >
          {HUB_NAV_ITEMS.map((tab, index) => {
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
                className={`relative flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap pb-2.5 pt-1 text-[13px] font-medium transition-colors ${
                  isActive
                    ? 'text-[var(--gr-text)]'
                    : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-text)]'
                }`}
              >
                <Icon
                  className={`h-3.5 w-3.5 shrink-0 ${
                    isActive
                      ? 'text-[var(--gr-text)]'
                      : 'text-[var(--gr-text-muted)]'
                  }`}
                  aria-hidden="true"
                />
                <span>{tab.label}</span>
                {isActive ? (
                  <motion.span
                    layoutId={
                      prefersReducedMotion
                        ? undefined
                        : `${baseId}-active-underline`
                    }
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : { type: 'spring', stiffness: 480, damping: 38 }
                    }
                    className="pointer-events-none absolute inset-x-0 -bottom-px h-[2px] rounded-full bg-[var(--gr-text)]"
                  />
                ) : null}
              </button>
            );
          })}
        </nav>
      </header>

      {/* 模块主体内容：24px 呼吸留白，彻底零套娃 */}
      <div
        id={`${baseId}-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-${activeTab}`}
        className="min-w-0 flex-1 pt-6"
      >
        <motion.div
          key={activeTab}
          initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : { duration: 0.16, ease: [0.22, 1, 0.36, 1] }
          }
        >
          {activeTab === 'twin' ? (
            <div className="space-y-6">
              {/* 极简二选一子切换：精力与习惯 / 记忆图谱 */}
              <div
                role="tablist"
                aria-label="认知与复盘子视图"
                className="inline-flex items-center gap-1 rounded-[9px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-0.5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={twinSub === 'energy'}
                  onClick={() => setTwinSub('energy')}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] border px-3 py-1 text-[12px] font-medium transition-all active:scale-[0.98]"
                  style={{
                    backgroundColor:
                      twinSub === 'energy' ? 'var(--bg-surface)' : 'transparent',
                    borderColor:
                      twinSub === 'energy'
                        ? 'var(--gr-border-strong)'
                        : 'transparent',
                    color:
                      twinSub === 'energy'
                        ? 'var(--gr-text)'
                        : 'var(--gr-ink-2)',
                    boxShadow:
                      twinSub === 'energy' ? 'var(--gr-shadow-card)' : 'none',
                  }}
                >
                  <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>精力与习惯</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={twinSub === 'memory'}
                  onClick={() => setTwinSub('memory')}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] border px-3 py-1 text-[12px] font-medium transition-all active:scale-[0.98]"
                  style={{
                    backgroundColor:
                      twinSub === 'memory' ? 'var(--bg-surface)' : 'transparent',
                    borderColor:
                      twinSub === 'memory'
                        ? 'var(--gr-border-strong)'
                        : 'transparent',
                    color:
                      twinSub === 'memory'
                        ? 'var(--gr-text)'
                        : 'var(--gr-ink-2)',
                    boxShadow:
                      twinSub === 'memory' ? 'var(--gr-shadow-card)' : 'none',
                  }}
                >
                  <Network className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>记忆图谱</span>
                </button>
              </div>

              {twinSub === 'energy' ? (
                <CognitiveTwinPanel
                  goalId={goalId}
                  calibrationEnabled={effectiveCalibration}
                  onCalibrationChange={handleCalibrationChange}
                  onSuggestedAction={onSuggestedAction}
                />
              ) : (
                <EpisodicMemoryGraph
                  goalId={goalId}
                  onMemoryForgotten={handleMemoryForgotten}
                />
              )}
            </div>
          ) : null}

          {activeTab === 'skills' ? <DreamSkillsPanel goalId={goalId} /> : null}

          {activeTab === 'wechat' ? (
            <WeChatAgentDrawer
              goalId={goalId}
              onProposalConfirmed={handleProposalConfirmed}
            />
          ) : null}

          {activeTab === 'telemetry' ? (
            <div className="space-y-6">
              {/* 极简二选一子切换：外部进展收件箱 / 知识复习 */}
              <div
                role="tablist"
                aria-label="外部进展与复习子视图"
                className="inline-flex items-center gap-1 rounded-[9px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-0.5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={telemetrySub === 'inbox'}
                  onClick={() => setTelemetrySub('inbox')}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] border px-3 py-1 text-[12px] font-medium transition-all active:scale-[0.98]"
                  style={{
                    backgroundColor:
                      telemetrySub === 'inbox'
                        ? 'var(--bg-surface)'
                        : 'transparent',
                    borderColor:
                      telemetrySub === 'inbox'
                        ? 'var(--gr-border-strong)'
                        : 'transparent',
                    color:
                      telemetrySub === 'inbox'
                        ? 'var(--gr-text)'
                        : 'var(--gr-ink-2)',
                    boxShadow:
                      telemetrySub === 'inbox'
                        ? 'var(--gr-shadow-card)'
                        : 'none',
                  }}
                >
                  <Inbox className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>外部进展收件箱</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={telemetrySub === 'review'}
                  onClick={() => setTelemetrySub('review')}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] border px-3 py-1 text-[12px] font-medium transition-all active:scale-[0.98]"
                  style={{
                    backgroundColor:
                      telemetrySub === 'review'
                        ? 'var(--bg-surface)'
                        : 'transparent',
                    borderColor:
                      telemetrySub === 'review'
                        ? 'var(--gr-border-strong)'
                        : 'transparent',
                    color:
                      telemetrySub === 'review'
                        ? 'var(--gr-text)'
                        : 'var(--gr-ink-2)',
                    boxShadow:
                      telemetrySub === 'review'
                        ? 'var(--gr-shadow-card)'
                        : 'none',
                  }}
                >
                  <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>知识复习</span>
                </button>
              </div>

              {telemetrySub === 'inbox' ? (
                <TelemetryRadarInbox
                  goalId={goalId}
                  onLogConfirmed={handleLogConfirmed}
                />
              ) : (
                <Sm2ReviewHub goalId={goalId} />
              )}
            </div>
          ) : null}

          {activeTab === 'mcp' ? <McpConnectPanel goalId={goalId} /> : null}
        </motion.div>
      </div>
    </section>
  );
}
