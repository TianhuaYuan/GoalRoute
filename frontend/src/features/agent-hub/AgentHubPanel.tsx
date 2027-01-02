import {
  useCallback,
  useEffect,
  useId,
  useState,
  type KeyboardEvent,
} from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Clock,
  Cpu,
  MessageSquareText,
  Plug,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import { AgentRoutinesPanel } from './AgentRoutinesPanel';
import { CognitiveTwinPanel } from './CognitiveTwinPanel';
import { DreamSkillsPanel } from './DreamSkillsPanel';
import { EpisodicMemoryGraph } from './EpisodicMemoryGraph';
import { McpConnectPanel } from './McpConnectPanel';
import { Sm2ReviewHub } from './Sm2ReviewHub';
import { TelemetryRadarInbox } from './TelemetryRadarInbox';
import { WeChatAgentDrawer } from './WeChatAgentDrawer';
import type { RunAgentRoutineResultDto } from './api';

export type AgentHubTab =
  | 'twin'
  | 'skills'
  | 'routines'
  | 'wechat'
  | 'mcp'
  | 'telemetry'
  | 'memory'
  | 'review';

export type AgentHubSpace =
  | 'memory_skills'
  | 'routines'
  | 'wechat'
  | 'open_mcp';

export interface AgentHubSuggestedAction {
  type: string;
  goalId?: string | null;
  taskId?: string | null;
  payload?: Record<string, unknown>;
}

export interface MemorySkillsSpaceViewProps {
  goalId?: string | null;
  calibrationEnabled?: boolean;
  onCalibrationChange?: (enabled: boolean) => void;
  onSuggestedAction?: (action: AgentHubSuggestedAction) => void;
  onMemoryForgotten?: () => void;
  focusSection?: 'twin' | 'skills' | 'memory' | 'review';
}

export interface WeChatChannelViewProps {
  goalId?: string | null;
  onProposalConfirmed?: (proposalId: string) => void;
}

export interface OpenMcpConsoleViewProps {
  goalId?: string | null;
  onLogConfirmed?: (recordId: string) => void;
}

export interface AgentHubPanelProps {
  initialTab?: AgentHubTab;
  goalId?: string | null;
  calibrationEnabled?: boolean;
  onCalibrationChange?: (enabled: boolean) => void;
  onSuggestedAction?: (action: AgentHubSuggestedAction) => void;
  onProposalConfirmed?: (proposalId: string) => void;
  onLogConfirmed?: (recordId: string) => void;
  onRoutineRun?: (result: RunAgentRoutineResultDto) => void;
}

interface HubSpaceItem {
  id: AgentHubSpace;
  label: string;
  subtitle: string;
  icon: LucideIcon;
}

const HUB_SPACE_ITEMS: readonly HubSpaceItem[] = [
  {
    id: 'memory_skills',
    label: '记忆与方法',
    subtitle: '精力节律校准、夜间复盘方法卡、情景记忆与每日复习一页贯通',
    icon: Sparkles,
  },
  {
    id: 'routines',
    label: '例行守护',
    subtitle: '按你设定的时间自动巡检、提炼方法与轻声提醒',
    icon: Clock,
  },
  {
    id: 'wechat',
    label: '微信助手',
    subtitle: '在微信对话里汇报进展、接收主动提醒并确认排期调整',
    icon: MessageSquareText,
  },
  {
    id: 'open_mcp',
    label: '开放连接',
    subtitle: '个人访问令牌、双向 MCP 工具、iPhone 速记与外部进展收件箱',
    icon: Plug,
  },
] as const;

function mapLegacyTabToSpace(tab: AgentHubTab): AgentHubSpace {
  switch (tab) {
    case 'routines':
      return 'routines';
    case 'wechat':
      return 'wechat';
    case 'mcp':
    case 'telemetry':
      return 'open_mcp';
    case 'twin':
    case 'skills':
    case 'memory':
    case 'review':
    default:
      return 'memory_skills';
  }
}

function mapLegacyTabToFocusSection(
  tab: AgentHubTab,
): 'twin' | 'skills' | 'memory' | 'review' | undefined {
  if (tab === 'twin' || tab === 'skills' || tab === 'memory' || tab === 'review') {
    return tab;
  }
  return undefined;
}

function readXrayMode(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.dataset.xray === 'true';
}

function useXrayMode(): boolean {
  const [xray, setXray] = useState<boolean>(() => readXrayMode());

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
      return;
    }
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

/** 独立空间视图 1：记忆与方法（单页 32px 留白 + 1px 细线清爽串联，彻底消灭双层子 Tab） */
export function MemorySkillsSpaceView({
  goalId = null,
  calibrationEnabled,
  onCalibrationChange,
  onSuggestedAction,
  onMemoryForgotten,
  focusSection,
}: MemorySkillsSpaceViewProps) {
  return (
    <div
      data-testid="memory-skills-space-view"
      data-focus-section={focusSection ?? 'twin'}
      className="flex min-w-0 flex-col space-y-8"
    >
      <div data-space-section="twin">
        <CognitiveTwinPanel
          goalId={goalId}
          calibrationEnabled={calibrationEnabled}
          onCalibrationChange={onCalibrationChange}
          onSuggestedAction={onSuggestedAction}
        />
      </div>

      <div
        data-space-section="skills"
        className="border-t border-[var(--gr-border)] pt-8"
      >
        <DreamSkillsPanel goalId={goalId} />
      </div>

      <div
        data-space-section="memory"
        className="border-t border-[var(--gr-border)] pt-8"
      >
        <EpisodicMemoryGraph
          goalId={goalId}
          onMemoryForgotten={onMemoryForgotten}
        />
      </div>

      <div
        data-space-section="review"
        className="border-t border-[var(--gr-border)] pt-8"
      >
        <Sm2ReviewHub goalId={goalId} />
      </div>
    </div>
  );
}

/** 独立空间视图 2：微信助手通道 */
export function WeChatChannelView({
  goalId = null,
  onProposalConfirmed,
}: WeChatChannelViewProps) {
  return (
    <div data-testid="wechat-channel-view" className="min-w-0">
      <WeChatAgentDrawer
        goalId={goalId}
        onProposalConfirmed={onProposalConfirmed}
      />
    </div>
  );
}

/** 独立空间视图 3：双向开放 MCP / PAT / 手机速记 + 外部进展收件箱 */
export function OpenMcpConsoleView({
  goalId = null,
  onLogConfirmed,
}: OpenMcpConsoleViewProps) {
  return (
    <div
      data-testid="open-mcp-console-view"
      className="flex min-w-0 flex-col space-y-8"
    >
      <div data-space-section="mcp">
        <McpConnectPanel goalId={goalId} />
      </div>

      <div
        data-space-section="telemetry"
        className="border-t border-[var(--gr-border)] pt-8"
      >
        <TelemetryRadarInbox
          goalId={goalId}
          onLogConfirmed={onLogConfirmed}
        />
      </div>
    </div>
  );
}

export function AgentHubPanel({
  initialTab = 'twin',
  goalId = null,
  calibrationEnabled,
  onCalibrationChange,
  onSuggestedAction,
  onProposalConfirmed,
  onLogConfirmed,
  onRoutineRun,
}: AgentHubPanelProps) {
  const prefersReducedMotion = useReducedMotion();
  const baseId = useId();
  const xrayMode = useXrayMode();

  const [activeSpace, setActiveSpace] = useState<AgentHubSpace>(() =>
    mapLegacyTabToSpace(initialTab),
  );
  const [internalCalibration, setInternalCalibration] = useState(true);

  useEffect(() => {
    setActiveSpace(mapLegacyTabToSpace(initialTab));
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

  const handleTabKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
      let nextIndex: number | null = null;
      if (event.key === 'ArrowRight') {
        nextIndex = (index + 1) % HUB_SPACE_ITEMS.length;
      } else if (event.key === 'ArrowLeft') {
        nextIndex =
          (index - 1 + HUB_SPACE_ITEMS.length) % HUB_SPACE_ITEMS.length;
      } else if (event.key === 'Home') {
        nextIndex = 0;
      } else if (event.key === 'End') {
        nextIndex = HUB_SPACE_ITEMS.length - 1;
      }
      if (nextIndex !== null) {
        event.preventDefault();
        const nextSpace = HUB_SPACE_ITEMS[nextIndex];
        setActiveSpace(nextSpace.id);
        const button = document.getElementById(`${baseId}-tab-${nextSpace.id}`);
        button?.focus();
      }
    },
    [baseId],
  );

  const currentSpaceMeta =
    HUB_SPACE_ITEMS.find((space) => space.id === activeSpace) ??
    HUB_SPACE_ITEMS[0];

  return (
    <section
      aria-label="个人副脑"
      className="gr-v2 flex min-w-0 flex-col bg-transparent text-[var(--gr-text)]"
    >
      {/* 极简去套娃顶栏：编辑级主标题 + 单层 4 项空间导航（彻底告别双层子 Tab 与研发状态噪音） */}
      <header className="shrink-0 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h2 className="text-[28px] font-semibold leading-[1.2] tracking-[-0.025em] text-[var(--gr-text)]">
              个人副脑
            </h2>
            <p className="text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)]">
              {currentSpaceMeta.subtitle}
            </p>
          </div>

          {xrayMode ? (
            <span className="gr-v2-mono inline-flex items-center gap-1.5 rounded-[9999px] border border-[var(--gr-ai-border)] bg-[var(--gr-ai-soft)] px-3 py-1 text-[13px] font-medium text-[var(--gr-ai)]">
              <Cpu className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              <span>协议透视已开启</span>
            </span>
          ) : null}
        </div>

        {/* 唯一一层空间导航（4 枚清爽下划线项，绝无第二行子 Tab） */}
        <nav
          role="tablist"
          aria-label="个人副脑空间导航"
          className="gr-v2-scroll flex items-center gap-6 overflow-x-auto border-b border-[var(--gr-border)]"
        >
          {HUB_SPACE_ITEMS.map((space, index) => {
            const Icon = space.icon;
            const isActive = activeSpace === space.id;
            const tabId = `${baseId}-tab-${space.id}`;
            const panelId = `${baseId}-panel-${space.id}`;
            return (
              <button
                key={space.id}
                id={tabId}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-controls={panelId}
                tabIndex={isActive ? 0 : -1}
                onClick={() => setActiveSpace(space.id)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
                className={`relative flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap pb-3 pt-1 text-[14.5px] font-medium transition-colors ${
                  isActive
                    ? 'text-[var(--gr-text)]'
                    : 'text-[var(--gr-text-secondary)] hover:text-[var(--gr-text)]'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive
                      ? 'text-[var(--gr-accent-text)]'
                      : 'text-[var(--gr-text-muted)]'
                  }`}
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span>{space.label}</span>
                {isActive ? (
                  <motion.span
                    layoutId={
                      prefersReducedMotion
                        ? undefined
                        : `${baseId}-space-underline`
                    }
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : { type: 'spring', stiffness: 480, damping: 38 }
                    }
                    className="pointer-events-none absolute inset-x-0 -bottom-px h-[2px] rounded-full bg-[var(--gr-accent)]"
                  />
                ) : null}
              </button>
            );
          })}
        </nav>
      </header>

      {/* 主体空间：32px 顶部留白，单层直出 */}
      <div
        id={`${baseId}-panel-${activeSpace}`}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-${activeSpace}`}
        className="min-w-0 flex-1 pt-8"
      >
        <motion.div
          key={activeSpace}
          initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : { duration: 0.16, ease: [0.22, 1, 0.36, 1] }
          }
        >
          {activeSpace === 'memory_skills' ? (
            <MemorySkillsSpaceView
              goalId={goalId}
              calibrationEnabled={effectiveCalibration}
              onCalibrationChange={handleCalibrationChange}
              onSuggestedAction={onSuggestedAction}
              focusSection={mapLegacyTabToFocusSection(initialTab)}
            />
          ) : null}

          {activeSpace === 'routines' ? (
            <AgentRoutinesPanel
              goalId={goalId}
              onRoutineRun={onRoutineRun}
            />
          ) : null}

          {activeSpace === 'wechat' ? (
            <WeChatChannelView
              goalId={goalId}
              onProposalConfirmed={onProposalConfirmed}
            />
          ) : null}

          {activeSpace === 'open_mcp' ? (
            <OpenMcpConsoleView
              goalId={goalId}
              onLogConfirmed={onLogConfirmed}
            />
          ) : null}
        </motion.div>
      </div>
    </section>
  );
}
